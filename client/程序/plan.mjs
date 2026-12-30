import { readFileSync } from "node:fs";
import { keyOf, parseCards, buildLibrary, updateReadme } from "./build-library.mjs";
import { blobId, BUILDER } from "./git-store.mjs";
import { canon } from "./scan.mjs";
import { prepareImages } from "./tokens.mjs";

export const trusted = () => readFileSync(new URL("./build-library.mjs",import.meta.url),"utf8").replace(/\r\n/g,"\n");
export function plan(snapshot,local,previous = [],imageHistory=[],pairings=undefined) {
  const {files,ids} = snapshot;
  if (files.get(BUILDER)?.toString("utf8").replace(/\r\n/g,"\n") !== trusted())
    throw Error("GitHub 的建库脚本版本已变化。为避免生成不兼容的图鉴，已暂停发布，请核对同步程序。");
  const pics=prepareImages(snapshot,local,imageHistory,pairings),writes=[];
  const merged = new Map(snapshot.cards), changes = pics.changes, issues = [...local.issues,...pics.issues];
  const remotePaths = new Map(), owners = new Map(), keyCounts = new Map();
  const state = new Map(previous.map(x=>[canon(x.target),x]));
  const byLocal = new Map(previous.map(x=>[canon(x.rel),x]));
  const priorKeys = new Map(previous.flatMap(x=>x.keys.map(k=>[k,x])));
  for (const [path,raw] of snapshot.cards) {
    if (remotePaths.has(canon(path))) throw Error("仓库中有大小写冲突的路径，请先检查 " + path);
    remotePaths.set(canon(path),path);
    for (const m of parseCards(raw)) {
      const key = keyOf(m);
      if (owners.has(key)) throw Error("仓库中存在重复的角色标识 " + key);
      owners.set(key,path);
    }
  }
  for (const item of pics.entries) for (const key of item.keys) keyCounts.set(key,(keyCounts.get(key)||0)+1);
  const paths = new Map();
  for (const item of pics.entries) {
    const relKey = canon(item.rel);
    const pathsById = new Set(item.keys.map(key=>owners.get(key) ?? priorKeys.get(key)?.target).filter(Boolean));
    const direct = byLocal.get(relKey)?.target || remotePaths.get(canon(item.target)) || state.get(canon(item.target))?.target;
    const target = direct || [...pathsById][0] || item.target;
    const badKey = item.keys.find(key=>keyCounts.get(key)>1);
    if (badKey) {
      issues.push(item.rel + " · 角色重复 " + badKey + "，请移走副本或修改英文名");
      continue;
    }
    if ([...pathsById].some(path=>path!==target)) {
      issues.push(item.rel + " · 角色与其他线上文件重名，请核对来源和英文名");
      continue;
    }
    const bucket = canon(target);
    if (!paths.has(bucket)) paths.set(bucket,[]);
    paths.get(bucket).push({item,target});
  }
  const published = [];
  for (const [bucket,list] of paths) {
    if (list.length>1) {
      issues.push("多个文件指向同一张线上卡，已跳过 " + list.map(x=>x.item.rel).join("、"));
      continue;
    }
    const {item,target} = list[0], base = state.get(bucket);
    const there = ids.get(target);
    const equal = there === item.oid;
    if (!equal && ((there && !base) || (base && base.oid !== there))) {
      issues.push(item.rel + " · GitHub 另有修改或已移除，已保护线上版本。请比对 " + target);
      continue;
    }
    if (!equal && base && canon(base.rel)!==canon(item.rel) &&
        (item.keys.length!==base.keys.length || !item.keys.every(k=>base.keys.includes(k)))) {
      issues.push(item.rel + " · 文件名、角色标识同时变动，无法匹配，请先核对 " + target);
      continue;
    }
    if (!equal) {
      merged.set(target,item.raw);
      changes.set(target,item.raw);
      published.push(target);
    }
    if (item.write) writes.push(item.write);
    state.set(bucket,{rel:item.rel,target,keys:item.keys,oid:item.oid});
  }
  const output = buildLibrary(merged);
  if (published.length) {
    const baseline = buildLibrary(snapshot.cards);
    const readme = files.get("README.md").toString("utf8");
    const compare = new Map([...baseline.files,["README.md",updateReadme(readme,baseline.table)]]);
    output.files.set("README.md",updateReadme(readme,output.table));
    for (const [file,body] of output.files) {
      const old = files.get(file)?.toString("utf8");
      if (old === body) continue;
      if (old !== undefined && old !== compare.get(file))
        throw Error("GitHub 上的 " + file + " 已手动修改。请先核对仓库并重新建库，未覆盖远端数据。");
      changes.set(file,Buffer.from(body));
    }
  }
  return {changes,issues,published,state:[...state.values()],count:output.count,writes,
    images:pics.images,uploads:pics.uploads,links:pics.links,notices:pics.notices};
}
