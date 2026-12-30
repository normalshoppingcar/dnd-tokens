// Pairings stay on this PC. Git only receives the selected image and normal OBR card fields.
import { randomUUID } from "node:crypto";
import { readFileSync,writeFileSync,existsSync,renameSync,mkdirSync,lstatSync,realpathSync,statSync,unlinkSync } from "node:fs";
import { join,posix,relative,isAbsolute,sep,dirname,basename,extname } from "node:path";
import { scan,canon,tokenFolder,imageBytes } from "./scan.mjs";
import { parseCards } from "./build-library.mjs";
import { blobId } from "./git-store.mjs";
import { ensurePreview } from "./webp/preview.mjs";
import { readLabels,labelsOf,updateLabel,labelFields,works } from "./gallery.mjs";
import { rawBase } from "./repository.mjs";

const preferences="手动配图.json";
const rules=JSON.parse(readFileSync(new URL("./token-rules.json",import.meta.url),"utf8"));
export const imageAllowed=pic=>rules.ignoreUntilChanged[pic.target]!==pic.oid;
// "tokens" is the common root. Only directory segments below it carry the category.
export function imageGroup(target) {
  const parts=target.replace(/\\/g,"/").split("/").slice(1,-1);
  for(const part of parts.reverse()) {
    const folder=part.normalize("NFKC").trim().replace(/[ _-]/g,"");
    if (/^(?:portraits?|立绘|原画)图?$/i.test(folder))return "Portraits";
    if (/^(?:tokens?|棋子)图?$/i.test(folder))return "Tokens";
  }
  return "Tokens";
}
const base=rawBase+"tokens/";
const same=(a,b)=>canon(a)===canon(b);
export function readPairings(dir) {
  const p=join(dir,preferences);
  if(!existsSync(p)) return {version:1,manualOnly:true,bindings:[],reserved:[]};
  const prefs=JSON.parse(readFileSync(p,"utf8"));
  if(prefs.version!==1 || !Array.isArray(prefs.bindings)||!Array.isArray(prefs.reserved)||
    typeof prefs.manualOnly!=="boolean"||prefs.bindings.some(x=>!x?.key||!x?.target)||
    prefs.reserved.some(x=>!x?.file||!x?.target))throw Error("请检查本机手动配图记录。");
  return prefs;
}
export function savePairings(dir,prefs) {
  mkdirSync(dir,{recursive:true});
  const p=join(dir,preferences);
  writeFileSync(p+".new",JSON.stringify(prefs,null,2)+"\n",{flush:true});
  renameSync(p+".new",p);
}
export function resolveReservations(local,prefs) {
  const bindings=[...prefs.bindings],reserved=[],issues=[],resolved=[];
  const grouped=new Map();
  for(const item of local.entries) {
    const f=canon(posix.basename(item.rel));
    if(!grouped.has(f))grouped.set(f,[]);
    grouped.get(f).push(item);
  }
  for(const r of prefs.reserved) {
    const hits=grouped.get(canon(r.file))||[];
    if(!hits.length){reserved.push(r);continue;}
    if(hits.length!==1||hits[0].count!==1) {
      reserved.push(r);issues.push(r.file+" · 预留命中了多张卡。请在「手动配图」中选定具体角色。");continue;
    }
    const item=hits[0],key=item.keys[0];
    if(bindings.some(b=>b.key===key)||local.entries.filter(e=>e.keys.includes(key)).length!==1) {
      reserved.push(r);issues.push(r.file+" · 此角色标识重复或已有手动指定，请核对预留。");continue;
    }
    const name=parseCards(item.raw)[0].name;
    bindings.push({key,name,rel:item.rel,target:r.target});
    resolved.push("已匹配预留  "+r.file+" ← "+r.target);
  }
  return {prefs:{...prefs,bindings,reserved},issues,resolved};
}
function currentTarget(m) {
  const url=m.tokenHref?.url || m.tokenUrl || "";
  if(!url.startsWith(base))return "";
  try{return "tokens/"+decodeURIComponent(url.slice(base.length).split(/[?#]/,1)[0]);}catch{return "";}
}
function candidates(local) {
  const rows=[];
  const keys=new Map();
  for (const item of local.entries) {
    for(const [i,m] of parseCards(item.raw).entries()) {
      const key=item.keys[i];
      keys.set(key,(keys.get(key)||0)+1);
      rows.push({key,rel:item.rel,oid:item.oid,name:m.name,eng:m.ENG_name,cr:String(m.cr?.cr??m.cr),
        src:m.source,current:currentTarget(m),other:!!(m.tokenHref?.url||m.tokenUrl)&&!currentTarget(m),
        kind:item.rel.startsWith("自创NPC/")?"NPC":"敌人"});
    }
  }
  return rows.map(x=>({...x,duplicate:keys.get(x.key)!==1}));
}
function pictureFor(local,op) {
  const pic=local.images.find(p=>p.target===op.target&&imageAllowed(p));
  if(!pic||pic.oid!==op.pictureOid)throw Error("图片已移动或有新版本。请刷新列表，重新确认预览。");
  return pic;
}
function importSelected(root,local,file,group="Tokens") {
  if(!["Tokens","Portraits"].includes(group))throw Error("请选择 Token 图或立绘图。");
  if(typeof file!=="string"||!isAbsolute(file)||file.startsWith("\\\\")||!/\.(?:png|webp|jpe?g|gif)$/i.test(file))
    throw Error("请选取本地 PNG、JPEG、WebP 或 GIF 图片。");
  if(file.split(/[\\/]/).some(x=>/^(?:不上传|草稿|备份|private|\..+)$/i.test(x)))throw Error("这是排除目录内的图片，请先将它移出私有或草稿目录。");
  const dir=join(root,...tokenFolder);
  if(!existsSync(dir) && !lstatSync(dirname(dir)).isSymbolicLink() &&
    relative(realpathSync(root),realpathSync(dirname(dir))).split(sep).join("/")===tokenFolder.slice(0,-1).join("/"))mkdirSync(dir);
  if (!existsSync(dir) || lstatSync(dir).isSymbolicLink() || relative(realpathSync(root),realpathSync(dir)).split(sep).join("/")!==tokenFolder.join("/"))
    throw Error("Token 目录不存在或已被重定向。");
  const from=realpathSync(file),inside=relative(realpathSync(dir),from);
  if(!isAbsolute(inside)&&inside.split(sep)[0]!=="..") {
    const selected=local.images.find(x=>same(x.path,from)&&imageAllowed(x));
    if(!selected)throw Error("这张图暂不在公开同步范围内，请检查所在目录和文件完整性。");
    return selected.target;
  }
  if(lstatSync(file).isSymbolicLink())throw Error("请直接选择原始图片。");
  const bytes=imageBytes(from,dirname(from)),oid=blobId(bytes);
  const existing=local.images.find(p=>p.oid===oid&&imageAllowed(p)&&imageGroup(p.target)===group);
  if(existing)return existing.target;
  let dest=dir;
  for(const part of ["手动配图",group]){
    const child=join(dest,part);
    if(!existsSync(child))mkdirSync(child);
    if(lstatSync(child).isSymbolicLink() || !lstatSync(child).isDirectory() ||
       relative(realpathSync(dest),realpathSync(child))!==part)throw Error("手动配图目录不可用。");
    dest=child;
  }
  const ext=extname(from),name=Array.from(basename(from,ext).replace(/^[.~$]+/,"").replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_")).slice(0,60).join("")||"image";
  const target=name+"-"+oid.slice(0,12)+ext.toLowerCase(),p=join(dest,target);
  if(!existsSync(p)) {
    const tmp=join(dest,".import-"+randomUUID()+".tmp");
    try{writeFileSync(tmp,bytes,{flag:"wx",flush:true});renameSync(tmp,p);}finally{if(existsSync(tmp))unlinkSync(tmp);}
  }
  if(blobId(imageBytes(p,dest))!==oid)throw Error("图片导入校验失败。");
  return "tokens/手动配图/"+group+"/"+target;
}

export function changePairing(root,dir,op) {
  const prefs=readPairings(dir),local=scan(root);
  let message="",focus="",dirty=true;
  if (op.action==="assign") {
    const pic=pictureFor(local,op);
    const c=candidates(local).find(row=>row.key===op.key&&row.rel===op.rel);
    if(!c||c.oid!==op.cardOid)throw Error("角色文件已变动，请刷新后重新选择。");
    if(c.duplicate)throw Error("角色的来源和英文名重复，先处理重复卡再配图。");
    prefs.bindings=prefs.bindings.filter(b=>b.key!==c.key);
    prefs.bindings.push({key:c.key,rel:c.rel,name:c.name,target:pic.target});
    prefs.reserved=prefs.reserved.filter(r=>!same(r.target,pic.target));
    message="已指定给「"+c.name+"」，同步成功后会回填头像。";focus=pic.target;
  } else if(op.action==="unlock") {
    if(!prefs.bindings.some(x=>x.key===op.key&&x.target===op.target))throw Error("配图记录已变化，请刷新。");
    prefs.bindings=prefs.bindings.filter(b=>b.key!==op.key);
    message="已解除手动指定，保留当前头像。";focus=op.target;
  } else if(op.action==="reserve") {
    const pic=pictureFor(local,op);
    const raw=String(op.file||"").trim();
    if(!raw||raw.length>150||/^[. ~$/\\]|[\\/:*?"<>|\u0000-\u001f]|[ .]$/.test(raw))throw Error("请填写将来使用的 JSON 文件名，不包含路径。");
    const file=/\.json$/i.test(raw)?raw:raw+".json";
    if(local.entries.some(e=>same(posix.basename(e.rel),file)))throw Error("已找到这个文件。请直接在角色列表中选择。");
    if(prefs.reserved.some(r=>same(r.file,file)&&!same(r.target,pic.target)))throw Error("该文件名已预留给另一张图。请先取消原预留。");
    if(prefs.bindings.some(r=>same(r.target,pic.target)))throw Error("这张图已手动配给现有角色，请先解除指定，或选另一张图。");
    prefs.reserved=prefs.reserved.filter(r=>!same(r.target,pic.target));
    prefs.reserved.push({file,target:pic.target});focus=pic.target;
    message="已预留给 "+file+"，写好单卡 JSON 后会自动配图。";
  } else if(op.action==="cancel") {
    if(!prefs.reserved.some(r=>r.target===op.target&&r.file===op.file))throw Error("预留记录已变化，请刷新。");
    prefs.reserved=prefs.reserved.filter(r=>r.target!==op.target);
    focus=op.target;message="已取消预留。图片仍在图床中。";
  } else if(op.action==="mode") {
    if(typeof op.value!=="boolean")throw Error("缺少配图方式。");
    prefs.manualOnly=op.value;
    message=op.value?"新图将等待手动指定，预留和已有配对仍然生效。":"已恢复按文件名和角色名自动匹配。";
  } else if(op.action==="classify") {
    const pic=pictureFor(local,op);
    updateLabel(dir,pic.target,op);
    focus=pic.target;dirty=false;
    message=op.reset===true?"已恢复按原目录分类。":"已保存本机分类，原文件和链接保持不变。";
  } else if(op.action==="import") {
    if(op.confirmed!==true)throw Error("未确认公开导入。");
    const fields=op.work===undefined?null:labelFields(op);
    if(fields)readLabels(dir);
    focus=importSelected(root,local,op.path,op.group);message="已选中导入的图片。请选择角色或预留给新卡。";
    const reused=local.images.some(pic=>same(pic.target,focus));
    if(!reused && fields && (fields.work!=="待分类"||fields.actor||fields.section||fields.variant))updateLabel(dir,focus,fields);
    if(reused){message="已选中图库里的相同图片，保留已有分类。";dirty=false;}
  } else if(op.action==="catalog") {
    dirty=false;
  } else throw Error("无法识别的配图操作。");
  if(dirty&&op.action!=="import")savePairings(dir,prefs);
  return {prefs,message,focus,dirty,local:op.action==="import"?scan(root):local};
}

export function catalog(local,prefs,dir,stored=[]) {
  const used=new Map(),bound=new Map(prefs.bindings.map(b=>[b.key,b]));
  const state=new Map(stored.map(r=>[canon(r.target),r]));
  const add=(t,name)=>{
    if(!t)return;
    const k=canon(t);
    if(!used.has(k))used.set(k,new Set());
    used.get(k).add(name);
  };
  const cards=candidates(local).map(row=>{
    const lock=bound.get(row.key)?.target||"";
    add(row.current,row.name);add(lock,row.name);
    return {...row,lock};
  });
  const labels=readLabels(dir);
  const pictures=local.images.filter(imageAllowed).map(pic=>{
    const key=canon(pic.target),stored=state.get(key);
    const reserved=prefs.reserved.find(r=>canon(r.target)===key)?.file||"";
    const pinned=prefs.bindings.some(r=>canon(r.target)===key);
    let when=0,preview="";
    try{
      const info=statSync(pic.path);when=Math.round(Math.max(info.birthtimeMs,info.mtimeMs));
      if(/\.webp$/i.test(pic.target))preview=ensurePreview(pic,dir);
    } catch {}
    return {target:pic.target,group:imageGroup(pic.target),...labelsOf(pic.target,labels),oid:pic.oid,path:pic.path,name:posix.basename(pic.target),
      preview,when,reserved,pinned,synced:stored?.oid===pic.oid,used:[...(used.get(key)||[])].join("、")};
  }).sort((a,b)=>b.when-a.when || a.target.localeCompare(b.target));
  const missing=[];
  for(const b of prefs.bindings) {
    if(!cards.some(c=>c.key===b.key)||!pictures.some(p=>same(p.target,b.target)))
      missing.push({...b,action:"unlock",label:b.name+"  ←  "+b.target});
  }
  for(const r of prefs.reserved) if(!pictures.some(p=>same(p.target,r.target)))
    missing.push({...r,action:"cancel",label:r.file+"  ←  "+r.target});
  return {pictures,cards,missing,works,manualOnly:prefs.manualOnly};
}
