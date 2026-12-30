import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { canon,cardData,imageBytes } from "./scan.mjs";
import { blobId } from "./git-store.mjs";
import { parseCards } from "./build-library.mjs";
import { patchAvatars } from "./token-json.mjs";
import { imageAllowed,imageGroup } from "./pairing.mjs";

import { rawBase as base } from "./repository.mjs";
const rules=JSON.parse(readFileSync(new URL("./token-rules.json",import.meta.url),"utf8"));
const slug=s=>canon(s.normalize("NFKC")).replace(/[^\p{L}\p{N}]+/gu,"");
const stem=path=>posix.parse(path).name.normalize("NFKC");
const noCR=s=>s.replace(/[\s._-]*\(?\s*cr\s*[\d]+(?:[./_-]\d+)?\s*\)?$/i,"");
const noToken=s=>s.replace(/(?:[\s._-]+(?:tokens?|头像|棋子)(?:[\s._-]*\d{2,4}(?:x\d{2,4})?)?)$/iu,"");
const currentURL=m=>m.tokenHref?.url || m.tokenUrl || "";
function imageUrl(target,oid,versioned) {
  const name=target.split("/").map(x=>encodeURIComponent(x).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase())).join("/");
  return base+name+(versioned?"?v="+oid.slice(0,12):"");
}
function linkedPath(url) {
  if(!url.startsWith(base+"tokens/")) return "";
  try { return decodeURIComponent(url.slice(base.length).split(/[?#]/,1)[0]); } catch {return "";}
}
function slotsFor(local) {
  const slots=[];
  for (const item of local.entries) {
    const cards=parseCards(item.raw);
    for (const [index,m] of cards.entries()) {
      const current=currentURL(m), linked=linkedPath(current);
      const exact=new Set([slug(m.name),slug(m.ENG_name)]), other=new Set();
      if(cards.length===1) {
        const file=posix.basename(item.rel);
        exact.add(slug(stem(file)));other.add(slug(noCR(stem(file))));
        for (const a of rules.aliases[file]||[]) exact.add(slug(a));
      }
      if(linked) other.add(slug(noToken(stem(linked))));
      slots.push({item,index,exact,other,current,linked,m});
    }
  }
  return slots;
}
function matchesFor(path,slots) {
  const text=stem(path), name=slug(text), plain=slug(noToken(text)), simple=slug(noCR(noToken(text)));
  if (!name) return [];
  let best=0, hits=[];
  for (const s of slots) {
    let score=0;
    if (s.linked && canon(s.linked)===canon(path)) score=5;
    else if(s.exact.has(name)) score=4;
    else if(plain && s.exact.has(plain)) score=3;
    else if(s.other.has(plain)) score=2;
    else if(simple && (s.other.has(simple)||s.exact.has(simple))) score=1;
    if(score>best){best=score;hits=[];}
    if(score && score===best)hits.push({slot:s,score});
  }
  return hits;
}

export function prepareImages(snapshot,local,saved=[],prefs={bindings:[],reserved:[],manualOnly:false}) {
  const images=new Map(saved.map(r=>[canon(r.target),{...r}]));
  const remote=new Map(), changes=new Map(), issues=[], notices=[], uploads=[],links=[];
  for(const [path,oid] of snapshot.tokens||[]) {
    const key=canon(path);
    if(remote.has(key)) throw Error("图床出现仅大小写不同的文件名 "+path);
    remote.set(key,{path,oid});
  }
  const slots=slotsFor(local), fits=new Map();
  const bound=new Map(prefs.bindings.map(b=>[b.key,canon(b.target)]));
  const selected=new Set(bound.values()), reserved=new Set(prefs.reserved.map(x=>canon(x.target)));
  const available=new Set();
  const keyFor=s=>s.item.keys[s.index];
  for(const pic of local.images||[]) {
    const key=canon(pic.target), was=images.get(key), there=remote.get(key);
    if (!imageAllowed(pic)) continue;
    const target=there?.path||pic.target;
    const changed=there?.oid!==pic.oid;
    if(changed && (there?.oid!==was?.oid || (!was && there))) {
      issues.push(pic.rel+" · GitHub 上的图片已单独修改或移除，未覆盖。");
      continue;
    }
    if(changed) {
      const b=imageBytes(pic.path,pic.dir);
      if(blobId(b)!==pic.oid) throw Error("图片仍在写入，将重新核对。");
      changes.set(target,b);
      uploads.push(target);
    }
    const versioned=changed?!!there:(was?.versioned===true && was.oid===pic.oid);
    const url=imageUrl(target,pic.oid,versioned);
    const row={target,oid:pic.oid,versioned,waiting:changed||!!was?.waiting};
    images.set(key,row);
    links.push({target,url});
    available.add(key);
    if(selected.has(key)) {
      // A user may deliberately assign one shared image to several characters.
      row.waiting=false;
      for(const s of slots.filter(slot=>bound.get(keyFor(slot))===key)) {
        if(s.current===url && s.m.hasToken!==false && s.m.tokenHref?.type==="external")continue;
        fits.set(s,[{row,url,rank:1000,changed}]);
      }
      continue;
    }
    if(reserved.has(key)) {row.waiting=false;continue;}
    const hits=matchesFor(target,slots);
    if(prefs.manualOnly || key.startsWith("tokens/手动配图/")) {
      // Filename matching is disabled, but a replaced image already in use still gets a fresh URL.
      row.waiting=false;
      for(const s of slots.filter(slot=>!bound.has(keyFor(slot)) && slot.linked && canon(slot.linked)===key)) {
        if(s.current!==url)fits.set(s,[{row,url,rank:900,changed}]);
      }
      if(changed&&!hits.length)notices.push("已上传，可在「手动配图」中指定  "+target);
      continue;
    }
    if(!hits.length) {
      if (changed) notices.push("已上传，等待同名角色卡  "+target);
      continue;
    }
    if(hits.length!==1) {
      if(hits.some(h=>!bound.has(keyFor(h.slot))&&(row.waiting || !h.slot.current)))
        issues.push(target+" · 匹配多名角色，请在「手动配图」中选定具体角色。");
      continue;
    }
    const {slot,score}=hits[0];
    if(bound.has(keyFor(slot))) {
      row.waiting=false;
      if(changed)notices.push("保留手动指定  "+slot.m.name+"，新图已上传");
      continue;
    }
    if(slot.current===url && slot.m.hasToken!==false) { row.waiting=false;continue; }
    if (!changed && row.waiting && slot.current && canon(slot.linked)!==key) {
      row.waiting=false;
      continue;
    }
    if(!row.waiting && slot.current) continue;
    // A dedicated token takes precedence over a source portrait for the same character.
    const portrait=imageGroup(target)==="Portraits";
    if (portrait && slot.current && slot.linked!==target) {
      if(changed) notices.push("已上传立绘，保留现有头像  "+target);
      row.waiting=false;
      continue;
    }
    const rank=(portrait?0:100)+(changed?30:row.waiting?20:0)+score;
    if(!fits.has(slot)) fits.set(slot,[]);
    fits.get(slot).push({row,url,rank,changed});
  }
  for(const b of prefs.bindings) if(!available.has(canon(b.target))||!slots.some(s=>keyFor(s)===b.key))
    issues.push(b.name+" · 手动指定的图片或角色已移走，保留上次头像。请在「手动配图」中处理。");
  for(const r of prefs.reserved) if(!available.has(canon(r.target)))
    issues.push(r.file+" · 预留的图片暂时不在同步目录中。");
  const patches=new Map();
  for(const [s,candidates] of fits) {
    candidates.sort((a,b)=>b.rank-a.rank);
    const winner=candidates[0];
    if (candidates[1]?.rank===winner.rank) {
      issues.push(s.m.name+" · 同时匹配多张图片，请在「手动配图」中选择一张。");
      continue;
    }
    for (const loser of candidates.slice(1)) loser.row.waiting=false;
    if(!patches.has(s.item))patches.set(s.item,new Map());
    patches.get(s.item).set(s.index,winner);
  }
  const entries=local.entries.map(item=>{
    if (!patches.has(item)) return item;
    const selection=patches.get(item);
    const urls=new Map([...selection].map(([k,val])=>[k,val.url]));
    try {
      const after=patchAvatars(item.original,urls);
      const data=cardData(after);
      const write={rel:item.rel,before:item.original,after,pics:[...selection.values()].map(x=>x.row)};
      return {...item,...data,write};
    } catch(e) {
      issues.push(item.rel+" · 不能安全地回填头像，已保留原卡。"+e.message);
      return item;
    }
  });
  return {entries,images:[...images.values()],issues,changes,notices,uploads,links};
}
