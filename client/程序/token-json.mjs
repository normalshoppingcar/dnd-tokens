import { isDeepStrictEqual } from "node:util";
import { lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync } from "node:fs";
import { basename,dirname,join,relative,resolve,sep,isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import { blobId } from "./git-store.mjs";

// Only patch top-level avatar properties of the intended monster, keeping BOM, layout,
// field order, numeric spelling, and all other parts of the user's document intact.
export function patchAvatars(original,urls) {
  const text=original.toString("utf8");
  const parsed=JSON.parse(text.replace(/^\uFEFF/,""));
  const pieces=[...text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s"{}\[\],:]+/gu)];
  const end=new Map(), stack=[];
  const at=i=>pieces[i][0], pos=i=>pieces[i].index;
  for(let i=0;i<pieces.length;i++) {
    if (at(i)==="{"||at(i)==="[") stack.push(i);
    if (at(i)==="}"||at(i)==="]") end.set(stack.pop(),i);
  }
  function members(start) {
    if (at(start)!=="{") throw Error("角色数据应为对象");
    const found=new Map();
    for(let i=start+1;i<end.get(start);) {
      const name=JSON.parse(at(i)),value=i+2;
      if(found.has(name)) throw Error("JSON 包含重名字段，无法安全地改写头像");
      found.set(name,value);
      i=(end.get(value)??value)+2;
    }
    return found;
  }
  const list=members(0).get("monster"), edits=[];
  function replaceAt(start,value) {
    const last=end.get(start)??start;
    edits.push({a:pos(start),b:pos(last)+at(last).length,value:JSON.stringify(value)});
  }
  let n=0;
  for(let i=list+1;i<end.get(list);i=end.get(i)+2,n++) {
    if (!urls.has(n)) continue;
    const url=urls.get(n), row=parsed.monster[n], fields=members(i), insert=[];
    const next={...(typeof row.tokenHref==="object" && row.tokenHref && !Array.isArray(row.tokenHref)?row.tokenHref:{}), type:"external",url};
    if (row.tokenHref?.type==="external" && typeof row.tokenHref.url==="string") {
      replaceAt(members(fields.get("tokenHref")).get("url"),url);
    } else if (fields.has("tokenHref")) replaceAt(fields.get("tokenHref"),next);
    else insert.push('"tokenHref": '+JSON.stringify(next));
    row.tokenHref=next;
    if (fields.has("tokenUrl")) { replaceAt(fields.get("tokenUrl"),url);row.tokenUrl=url; }
    if (fields.has("hasToken")) replaceAt(fields.get("hasToken"),true);
    else insert.push('"hasToken": true');
    row.hasToken=true;
    if (insert.length) {
      const point=pos(i+1), gap=text.slice(pos(i)+1,point);
      const spacer=/\n/.test(gap)?gap:" ";
      edits.push({a:point,b:point,value:insert.join(","+spacer)+","+spacer});
    }
  }
  let output=text;
  for (const {a,b,value} of edits.sort((a,b)=>b.a-a.a)) output=output.slice(0,a)+value+output.slice(b);
  if (!isDeepStrictEqual(JSON.parse(output.replace(/^\uFEFF/,"")),parsed)) throw Error("本地头像回填校验失败");
  return Buffer.from(output);
}

export function writeLocalAvatars(root,cache,writes) {
  const saved=[],skipped=[];
  for(const item of writes) {
    let tmp;
    try {
      const path=resolve(root,item.rel);
      if(!/^(?:自创NPC|敌人数据\/自创敌人)\/.+\.json$/i.test(item.rel) || item.rel.split("/").some(x=>x.startsWith(".")))
        throw Error("位置不在角色目录");
      const check=()=>{
        const stat=lstatSync(path);
        const actual=relative(realpathSync(root),realpathSync(path));
        if (stat.isSymbolicLink()||!stat.isFile()||stat.nlink!==1||isAbsolute(actual)||actual.split(sep).join("/")!==item.rel)
          throw Error("未跟随重定向文件");
        const current=readFileSync(path);
        if (!current.equals(item.before)) throw Error("上传期间文件又有变化，保留最新编辑并重新核对");
      };
      check();
      const bucket=join(cache,"头像回填备份",blobId(item.before));
      mkdirSync(bucket,{recursive:true});
      const copy=join(bucket,basename(item.rel));
      try {writeFileSync(copy,item.before,{flag:"wx",flush:true});}
      catch(e){if(e.code!=="EEXIST"||!readFileSync(copy).equals(item.before))throw e;}
      tmp=join(dirname(path),".obr-"+randomUUID()+".tmp");
      writeFileSync(tmp,item.after,{flag:"wx",flush:true});
      check();
      renameSync(tmp,path);
      tmp=null;
      saved.push(item.rel);
    } catch(e) {
      skipped.push(item.rel+" · "+(e.code?"文件正在使用或不可写，稍后重试":e.message));
    } finally {
      if (tmp) {try{unlinkSync(tmp);}catch{}}
    }
  }
  return {saved,skipped};
}
