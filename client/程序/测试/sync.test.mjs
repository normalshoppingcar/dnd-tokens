// Offline integration tests. Every write is directed to a fresh temporary folder and a local Git remote.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join,dirname,resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync,renameSync,realpathSync,rmSync,unlinkSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { scan } from "../scan.mjs";
import { plan,trusted } from "../plan.mjs";
import { buildLibrary, updateReadme, parseCards } from "../build-library.mjs";
import { GitStore,BUILDER,blobId } from "../git-store.mjs";
import { LibraryClient } from "../watch.mjs";
import { writeLocalAvatars } from "../token-json.mjs";
import { changePairing,readPairings,resolveReservations,catalog,imageGroup } from "../pairing.mjs";
import { parseRepository, rawBase } from "../repository.mjs";

test("发布目标必须是单独的用户名和仓库名", () => {
  assert.equal(parseRepository("\uFEFFdemo-user/Bestiary_2.0\r\n"), "demo-user/Bestiary_2.0");
  for (const bad of ["", "demo", "a/..", "a/.", "a/.git", "-a/b", "a/b.git", "a/b\nc/d", "a/b/c",
    "https://github.com/a/b", "git@github.com:a/b", "a/b?x=y", "a/b#foo", "a/b --help", "a\\b"])
    assert.throws(() => parseRepository(bad));
});

const meta = "# Test\n<!-- obr-cards:start -->\n<!-- obr-cards:end -->\nTail\n";
const example = (n,opts={})=>({name:"样例"+n,ENG_name:"Monster "+n,source:"自制",size:["M"],type:"中型类人",ac:15,hp:{average:25},cr:"2",...opts});
const enc = x=>Buffer.from(JSON.stringify(x,null,2)+"\n");
const card = (...m)=>enc({monster:m});
function put(path,data) { mkdirSync(dirname(path),{recursive:true}); writeFileSync(path,data); }
function make(t) {
  const temp=realpathSync(tmpdir()), home=mkdtempSync(join(temp,"obr-sync-test-"));
  t.after(()=>{
    assert.equal(dirname(realpathSync(home)),temp);
    assert.match(home.slice(temp.length+1),/^obr-sync-test-[a-z0-9]{6}$/i);
    rmSync(home,{recursive:true,force:true,maxRetries:3});
  });
  const root=join(home,"本地 资料"),dir=join(home,"缓存"),repo=join(home,"远端.git");
  const enemy=join(root,"敌人数据","自创敌人"),npc=join(root,"自创NPC");
  const a=join(enemy,"角色json","DND","A (cr2).json"),b=join(npc,"边狱公司","B.json");
  put(a,card(example("A")));put(b,card(example("B")));
  return {root,dir,repo,enemy,npc,a,b,home};
}
function initial(ctx) {
  const s=scan(ctx.root),cards=new Map(s.entries.map(x=>[x.target,x.raw]));
  const lib=buildLibrary(cards), files=new Map([...cards,...lib.files,[BUILDER,trusted()],["README.md",updateReadme(meta,lib.table)]]);
  const f=new Map([...files].map(([k,v])=>[k,Buffer.from(v)]));
  const ids=new Map([...f].map(([k,v])=>[k,blobId(v)]));
  const snapshot={ids,files:f,cards};
  return {snapshot,state:plan(snapshot,s).state};
}
function git(cwd,...args) {
  return execFileSync("git",["-C",cwd,"-c","core.hooksPath="+join(cwd,"no-hooks"),"-c","commit.gpgSign=false",
    "-c","user.name=OBR Test","-c","user.email=offline@example.invalid","-c","core.autocrlf=false",...args],{windowsHide:true}).toString().trim();
}
function seed(ctx) {
  const r=join(ctx.home,"seed");
  mkdirSync(r);mkdirSync(ctx.repo);git(ctx.repo,"init","-q","--bare","-b","main");
  git(r,"init","-q","-b","main");
  const {snapshot}=initial(ctx);
  for (const [p,b] of snapshot.files) put(join(r,p),b);
  put(join(r,"tokens","keep.png"),"KEEP");put(join(r,"notes.txt"),"NO CHANGE");
  git(r,"add",".");git(r,"commit","--quiet","-m","seed");git(r,"push","-q",ctx.repo,"main:main");
}
const repoRead=(ctx,file)=>git(ctx.repo,"show","main:"+file);
const repoCount=(ctx)=>JSON.parse(repoRead(ctx,"search/index.json")).x.length;
function newClient(ctx,events,opts={}) {
  return new LibraryClient({root:ctx.root,dir:ctx.dir,target:ctx.repo,quietMs:140,checkMs:900,retryMs:210,
    notify:e=>{events.push(e);console.log(e.kind,e.text);},...opts});
}
async function until(events,fn) {
  const end=Date.now()+25000;
  while (Date.now()<end) { if (fn()) return; await sleep(65); }
  throw Error(JSON.stringify(events.slice(-2)));
}

test("文件筛选、中文路径、非角色数据和隐私边界", t=>{
  const ctx=make(t);
  put(join(ctx.enemy,"攻略.txt"),"private");
  put(join(ctx.enemy,"notes.json"),enc({name:"hidden"}));
  put(join(ctx.npc,"不上传","D.json"),card(example("D")));
  put(join(ctx.npc,"草稿","E.json"),card(example("E")));
  put(join(ctx.npc,"F.bak.json"),card(example("F")));
  put(join(ctx.npc,".temp.json"),card(example("T")));
  put(join(ctx.npc,"拒绝.json"),card(example("N",{dmNotes:"private"})));
  put(join(ctx.npc,"合包.json"),enc({monster:[example("X"),example("Y")],session:"private"}));
  put(join(ctx.npc,"私有.json"),enc({monster:[example("K")],publish:false}));
  put(join(ctx.npc,"临时.json"),"{");
  const local=scan(ctx.root);
  assert.equal(local.count,4);
  assert.equal(local.issues.length,2);
  assert.equal(local.ignored,2);
  assert(local.entries.some(x=>x.target==="cards/npc/Limbus-Company/B.json"));
  assert(local.entries.some(x=>x.target==="cards/enemies/DND/A (cr2).json"));
  assert(!local.entries.some(x=>x.raw.includes("private")));
  const x=parseCards(card(example("X",{ENG_name:null,source:undefined})))[0];
  assert.equal(x.ENG_name,"样例X");assert.equal(x.source,"自制");assert.equal(x.hasToken,false);
  assert.throws(()=>parseCards(card(example("X",{tokenHref:{type:"external",url:"https://example.com/a?token=secret"}}))));
});
test("无变化、换目录、冲突和重复均不覆盖上次线上卡", t=>{
  const ctx=make(t),{snapshot,state}=initial(ctx);
  const run=()=>plan(snapshot,scan(ctx.root),state);
  assert.equal(run().changes.size,0);
  const another=join(ctx.npc,"B.json");
  renameSync(ctx.b,another);assert.equal(run().changes.size,0);
  put(another,card(example("B",{ac:17})));
  const move=run();
  assert.deepEqual(move.published,["cards/npc/Limbus-Company/B.json"]);
  assert(move.changes.has("data/bestiary/bestiary-自制.json"));
  assert(!move.changes.has("search/index.json"));
  put(ctx.b,card(example("B")));assert.equal(run().changes.size,0);assert.equal(run().issues.length,2);
  unlinkSync(ctx.b);
  const path=move.published[0], theirs=card(example("B",{ac:22}));
  snapshot.files.set(path,theirs);snapshot.cards.set(path,theirs);snapshot.ids.set(path,blobId(theirs));
  assert.equal(run().changes.size,0);assert.match(run().issues[0],/GitHub/);
  unlinkSync(another);
  assert.equal(run().changes.size,0);
});
test("在独立 Git 仓库实测新增、批量修改、暂停、离线补传、无删除和重启",async t=>{
  const ctx=make(t);seed(ctx);
  const events=[], client=newClient(ctx,events);
  const last=()=>events.at(-1)?.kind;
  let next;
  t.after(()=>{client.close();next?.close();});
  client.start();
  await until(events,()=>last()==="ok");
  const first=git(ctx.repo,"rev-parse","main");
  assert.equal(repoCount(ctx),2);
  const newPath=join(ctx.npc,"迷宫饭","龙 中文 #1.json");
  put(newPath,"{");
  await until(events,()=>last()==="warning");
  assert.equal(git(ctx.repo,"rev-parse","main"),first);
  put(newPath,card(example("C")));put(ctx.a,card(example("A",{ac:16})));put(ctx.a,card(example("A",{ac:19})));
  await until(events,()=>last()==="ok" && events.at(-1).text.includes("更新 2"));
  assert.equal(repoCount(ctx),3);
  assert.equal(git(ctx.repo,"rev-list","--count","main"),"2");
  assert.equal(JSON.parse(repoRead(ctx,"data/bestiary/bestiary-自制.json")).monster[0].ac[0],19);
  assert.equal(JSON.parse(repoRead(ctx,"cards/enemies/DND/A (cr2).json")).monster[0].ac,19);
  assert.match(repoRead(ctx,"README.md"),/%23/);assert.match(repoRead(ctx,"README.md"),/样例C/);
  assert.equal(repoRead(ctx,"tokens/keep.png"),"KEEP");
  client.command("pause");put(ctx.b,card(example("B",{cr:"7"})));unlinkSync(newPath);
  await sleep(580);assert.equal(git(ctx.repo,"rev-list","--count","main"),"2");
  client.command("resume");await until(events,()=>last()==="ok");
  assert.equal(repoCount(ctx),3);
  assert.equal(JSON.parse(repoRead(ctx,"cards/npc/Limbus-Company/B.json")).monster[0].cr,"7");
  const offline=ctx.repo+".offline";
  assert.equal(dirname(resolve(offline)),ctx.home);assert.equal(dirname(realpathSync(ctx.repo)),ctx.home);
  renameSync(ctx.repo,offline);put(ctx.b,card(example("B",{cr:"8"})));
  await until(events,()=>last()==="error");renameSync(offline,ctx.repo);
  await until(events,()=>last()==="ok");
  assert.equal(JSON.parse(repoRead(ctx,"cards/npc/Limbus-Company/B.json")).monster[0].cr,"8");
  client.close();
  put(ctx.b,card(example("B",{cr:"9"})));
  next=newClient(ctx,events);next.start();
  await until(events,()=>last()==="ok");
  assert.equal(JSON.parse(repoRead(ctx,"cards/npc/Limbus-Company/B.json")).monster[0].cr,"9");
  assert.equal(repoCount(ctx),3);
  assert.equal(repoRead(ctx,"notes.txt"),"NO CHANGE");
});
test("别人先推送时拒绝过期提交，重新读取后保留双方的独立改动",t=>{
  const ctx=make(t);seed(ctx);
  const mirror = new GitStore(join(ctx.dir,"first.git"),ctx.repo);
  const snapshot=mirror.fetch(),state=plan(snapshot,scan(ctx.root)).state;
  put(ctx.a,card(example("A",{cr:"3"})));
  const mine=plan(snapshot,scan(ctx.root),state);
  const other=new GitStore(join(ctx.dir,"second.git"),ctx.repo);
  const fresh=other.fetch();
  const readme=fresh.files.get("README.md").toString()+"\nRemote edit\n";
  const remoteHead=other.publish(fresh,new Map([["README.md",Buffer.from(readme)]]),"remote update");
  assert.throws(()=>mirror.publish(snapshot,mine.changes,"stale local update"));
  assert.equal(git(ctx.repo,"rev-parse","main"),remoteHead);
  assert.equal(JSON.parse(repoRead(ctx,"cards/enemies/DND/A (cr2).json")).monster[0].cr,"2");
  const again=mirror.fetch();
  const merged=plan(again,scan(ctx.root),state);
  assert.equal(merged.issues.length,0);
  mirror.publish(again,merged.changes,"reconciled");
  const final=mirror.fetch();
  assert.match(final.files.get("README.md").toString(),/Remote edit/);
  assert.equal(JSON.parse(final.files.get("cards/enemies/DND/A (cr2).json")).monster[0].cr,"3");
  assert.equal(plan(final,scan(ctx.root),merged.state).changes.size,0);
  assert.equal(repoRead(ctx,"tokens/keep.png"),"KEEP");
  assert.throws(()=>mirror.publish(final,new Map([["notes.txt","touched"]]),"off limits"),/拒绝发布/);
  assert.equal(repoRead(ctx,"notes.txt"),"NO CHANGE");
});

// Tiny PNG fixtures live only in this test process. No test writes to the public remote.
const imageA=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+sryQAAAAASUVORK5CYII=","base64");
const imageB=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==","base64");
const urlBase=rawBase+"tokens/";
const pic=(ctx,...parts)=>join(ctx.enemy,"tokens",...parts);
test("仅监听指定图片目录，忽略原始素材包、草稿、伪图和半张图",t=>{
  const ctx=make(t),{snapshot,state}=initial(ctx);
  put(join(ctx.root,"token","A.png"),imageA);
  put(join(ctx.enemy,"A.png"),imageA);
  put(join(ctx.npc,"B.png"),imageA);
  put(pic(ctx,".hidden","A.png"),imageA);
  put(pic(ctx,"不上传","B.png"),imageA);
  put(pic(ctx,"A.tmp.png"),imageA);
  put(pic(ctx,"B.png"),"not-a-png");
  put(pic(ctx,"corrupt.png"),imageA.subarray(0,-5));
  put(pic(ctx,"作品","A (cr2).PNG"),imageA);
  const local=scan(ctx.root);
  assert.equal(local.images.length,1);
  assert.equal(local.issues.length,2);
  const r=plan(snapshot,local,state);
  assert.equal(r.writes.length,1);
  assert.equal(r.uploads.length,1);
  assert.equal(r.writes[0].rel.endsWith("A (cr2).json"),true);
  assert.equal(JSON.parse(r.writes[0].after).monster[0].tokenHref.url,urlBase+encodeURIComponent("作品")+"/A%20%28cr2%29.PNG");
  assert.equal(r.changes.get("tokens/作品/A (cr2).PNG").equals(imageA),true);
});
test("最小改动回填含 BOM 的合包，保留私有元数据且不发布它们", t=>{
  const ctx=make(t),{snapshot,state}=initial(ctx);
  const original=Buffer.from("\uFEFF"+JSON.stringify({
    session:"only-local",monster:[example("C",{tokenHref:{type:"external",url:""},hasToken:false,trait:[{name:"test",entries:["A, } [ { word"]}]}),
    example("D",{tokenHref:{type:"external",url:"https://example.org/d.png"}})]},null,4).replace(/\n/g,"\r\n")+"\r\n");
  const path=join(ctx.npc,"S.json");
  put(path,original);
  put(pic(ctx,"Something","样例C.png"),imageA);
  const r=plan(snapshot,scan(ctx.root),state);
  assert.equal(r.writes.length,1);
  const file=r.writes[0].after.toString();
  assert(file.startsWith("\uFEFF"));assert(file.includes("\r\n"));assert(file.includes("only-local"));
  const doc=JSON.parse(file.slice(1));
  assert.equal(doc.monster[1].tokenHref.url,"https://example.org/d.png");
  assert.equal(doc.monster[0].hasToken,true);
  assert.equal(doc.monster[0].tokenHref.url,urlBase+"Something/"+encodeURIComponent("样例C")+".png");
  assert.equal(file.replace(doc.monster[0].tokenHref.url,"").replace('"hasToken": true','"hasToken": false'),original.toString());
  assert(!r.changes.get("cards/npc/S.json").includes("only-local"));
  assert(readFileSync(path).equals(original));
});
test("同名不误绑，支持英文、中文和 JSON 文件名，不按子字符串匹配", t=>{
  const ctx=make(t),{snapshot,state}=initial(ctx);
  put(join(ctx.npc,"Other.json"),card(example("C",{name:"样例A"})));
  put(pic(ctx,"样例A.png"),imageA);
  let r=plan(snapshot,scan(ctx.root),state);
  assert.equal(r.uploads.length,1);
  assert.equal(r.writes.length,0);
  assert.match(r.issues.join(""),/多名角色/);
  unlinkSync(pic(ctx,"样例A.png"));
  put(pic(ctx,"Monster_B-token-512.png"),imageA);
  put(pic(ctx,"甲","Monster_A.png"),imageA);
  put(pic(ctx,"乙","Monster_A.png"),imageB);
  put(pic(ctx,"Monster.png"),imageA);
  r=plan(snapshot,scan(ctx.root),state);
  assert.equal(r.writes.length,1);
  assert.equal(r.writes[0].rel.endsWith("B.json"),true);
  assert.match(r.issues.join(""),/多张图片/);
});
test("保护远端图片与本地并发编辑，回填会先保存原件", t=>{
  const ctx=make(t),{snapshot,state}=initial(ctx);
  const token=pic(ctx,"B.png");put(token,imageA);
  const local=scan(ctx.root), proposed=plan(snapshot,local,state);
  const different=new Map([["tokens/B.png",blobId(imageB)]]);
  const protectedPlan=plan({...snapshot,tokens:different},local,state);
  assert.equal(protectedPlan.uploads.length,0);
  assert.equal(protectedPlan.writes.length,0);
  assert.match(protectedPlan.issues.join(""),/未覆盖/);
  const original=readFileSync(ctx.b);
  put(ctx.b,card(example("B",{cr:18})));
  const stopped=writeLocalAvatars(ctx.root,ctx.dir,proposed.writes);
  assert.equal(stopped.skipped.length,1);
  assert.equal(JSON.parse(readFileSync(ctx.b)).monster[0].cr,18);
  put(ctx.b,original);
  const written=writeLocalAvatars(ctx.root,ctx.dir,proposed.writes);
  assert.equal(written.saved.length,1);
  assert.equal(JSON.parse(readFileSync(ctx.b)).monster[0].tokenHref.url,urlBase+"B.png");
  assert(readFileSync(join(ctx.dir,"头像回填备份",blobId(original),"B.json")).equals(original));
});

test("端到端 · 同一提交发布图、卡和目录，支持先图后卡、断线重试、同名更换和保留线上副本",async t=>{
  const ctx=make(t);seed(ctx);
  handlePair(ctx,{action:"mode",value:false}); // This test exercises the optional automatic mode.
  const events=[],client=newClient(ctx,events);
  t.after(()=>client.close());
  const ok=()=>events.at(-1)?.kind==="ok";
  const data=path=>JSON.parse(readFileSync(path)).monster[0];
  const count=()=>Number(git(ctx.repo,"rev-list","--count","main"));
  const idle=async()=>{await until(events,()=>ok() && !client.busy);};
  client.start();await idle();assert.equal(count(),1);
  const path=pic(ctx,"ProjectMoon","B.png");
  const down=ctx.repo+".down";
  assert.equal(dirname(resolve(down)),ctx.home);assert.equal(dirname(realpathSync(ctx.repo)),ctx.home);
  renameSync(ctx.repo,down);
  put(path,imageA);
  await until(events,()=>events.at(-1)?.kind==="error");
  assert.equal(data(ctx.b).tokenHref,undefined);
  renameSync(down,ctx.repo);
  await until(events,()=>ok() && data(ctx.b).hasToken===true);
  assert.equal(count(),2);
  const beforeURL=urlBase+"ProjectMoon/B.png";
  assert.equal(data(ctx.b).tokenHref.url,beforeURL);
  assert.equal(repoRead(ctx,"cards/npc/Limbus-Company/B.json"),readFileSync(ctx.b,"utf8").trim());
  assert.equal(git(ctx.repo,"rev-parse","main:tokens/ProjectMoon/B.png"),blobId(imageA));
  assert(repoRead(ctx,"README.md").includes("tokens/ProjectMoon/B.png"));
  assert(repoRead(ctx,"data/bestiary/bestiary-自制.json").includes(beforeURL));
  put(path,imageB);
  await until(events,()=>ok() && data(ctx.b).tokenHref.url!==beforeURL);
  assert.equal(count(),3);
  assert.equal(data(ctx.b).tokenHref.url,beforeURL+"?v="+blobId(imageB).slice(0,12));
  assert.equal(git(ctx.repo,"rev-parse","main:tokens/ProjectMoon/B.png"),blobId(imageB));
  const later=pic(ctx,"later #C.png");
  put(later,imageA);
  await until(events,()=>ok() && events.some(e=>e.detail.includes("等待同名角色卡") && e.detail.includes("later #C")));
  assert.equal(count(),4);
  const newCard=join(ctx.enemy,"角色json","later #C.json");
  put(newCard,card(example("C")));
  await until(events,()=>ok() && data(newCard).tokenHref?.url===urlBase+"later%20%23C.png");
  assert.equal(count(),5);
  assert.equal(repoCount(ctx),3);
  assert(readFileSync(join(ctx.dir,"图床链接.txt"),"utf8").includes(urlBase+"later%20%23C.png"));
  unlinkSync(later);
  client.command("sync");
  await idle();
  assert.equal(count(),5);
  assert.equal(git(ctx.repo,"rev-parse","main:tokens/later #C.png"),blobId(imageA));
  assert.equal(data(newCard).tokenHref.url,urlBase+"later%20%23C.png");
  assert.equal(repoRead(ctx,"tokens/keep.png"),"KEEP");
});

function handlePair(ctx,op) {return changePairing(ctx.root,ctx.dir,op);}
function viewPair(ctx) {
  const {local,prefs}=handlePair(ctx,{action:"catalog"});return catalog(local,prefs,ctx.dir);
}
function assignment(ctx,name,character) {
  const data=viewPair(ctx), p=data.pictures.find(x=>x.name===name), c=data.cards.find(x=>x.eng===character);
  assert(p&&c);return {action:"assign",target:p.target,pictureOid:p.oid,rel:c.rel,key:c.key,cardOid:c.oid};
}
function runPlan(ctx,source,persisted=[]) {
  const local=scan(ctx.root);
  const selection=resolveReservations(local,readPairings(ctx.dir));
  return {selection,plan:plan(source.snapshot,local,source.state,persisted,selection.prefs)};
}
test("手动指定的图优先于同名图，合包只改选定行，可共享、解除和发现失效记录",t=>{
  const ctx=make(t);
  put(ctx.b,card(example("B"),example("C",{tokenHref:{type:"external",url:"https://example.org/original.png"}})));
  const source=initial(ctx);
  put(pic(ctx,"非同名的奇怪图.png"),imageA);put(pic(ctx,"Monster C.png"),imageB);
  const op=assignment(ctx,"非同名的奇怪图.png","Monster C");
  const chosen=handlePair(ctx,op);
  const again=viewPair(ctx);
  assert.equal(again.cards.find(c=>c.eng==="Monster C").lock,op.target);
  assert.equal(again.pictures.find(p=>p.target===op.target).pinned,true);
  let r=runPlan(ctx,source).plan;
  assert.equal(r.writes.length,1);
  const m=JSON.parse(r.writes[0].after).monster;
  assert.equal(m[0].tokenHref,undefined);
  assert.equal(decodeURIComponent(m[1].tokenHref.url),urlBase+"非同名的奇怪图.png");
  handlePair(ctx,assignment(ctx,"非同名的奇怪图.png","Monster A"));
  assert.equal(runPlan(ctx,source).plan.writes.length,2);
  handlePair(ctx,{action:"unlock",key:op.key,target:op.target});
  assert.equal(viewPair(ctx).cards.find(c=>c.eng==="Monster C").lock,"");
  unlinkSync(pic(ctx,"非同名的奇怪图.png"));
  assert.equal(viewPair(ctx).missing.length,1);
  assert.match(runPlan(ctx,source).plan.issues.join(""),/移走/);
  assert.equal(chosen.prefs.bindings[0].name,"样例C");
});
test("预留可跨重启，卡片同名或合包先等用户处理，取消后不强行绑定",t=>{
  const ctx=make(t),source=initial(ctx);
  put(pic(ctx,"随机.png"),imageA);
  const p=viewPair(ctx).pictures[0];
  const reserve={action:"reserve",target:p.target,pictureOid:p.oid,file:"先找图后写卡"};
  handlePair(ctx,reserve);
  assert.equal(readPairings(ctx.dir).reserved[0].file,"先找图后写卡.json");
  assert.equal(viewPair(ctx).pictures[0].reserved,"先找图后写卡.json");
  assert.equal(runPlan(ctx,source).plan.writes.length,0);
  const file=join(ctx.npc,"先找图后写卡.json"),dupe=join(ctx.enemy,"先找图后写卡.json");
  put(file,card(example("XYZ"),example("Z")));
  let r=runPlan(ctx,source);
  assert(r.selection.issues.length);
  assert.equal(r.plan.writes.length,0);
  put(file,card(example("XYZ")));put(dupe,card(example("Z")));
  assert.equal(runPlan(ctx,source).plan.writes.length,0);
  unlinkSync(dupe);
  r=runPlan(ctx,source);
  assert.equal(r.selection.prefs.reserved.length,0);
  assert.equal(r.selection.prefs.bindings[0].key,"自制::monster xyz");
  assert.equal(r.plan.writes.length,1);
  assert.equal(decodeURIComponent(JSON.parse(r.plan.writes[0].after).monster[0].tokenHref.url),urlBase+"随机.png");
  handlePair(ctx,{action:"cancel",file:"先找图后写卡.json",target:p.target});
  assert.equal(runPlan(ctx,source).plan.writes.length,0);
});
test("防止过期界面覆盖刚保存的角色和图片，单图导入需明确确认",t=>{
  const ctx=make(t);
  const outside=join(ctx.home,"素材","像素画像.png");put(outside,imageA);
  const op={action:"import",path:outside};
  assert.throws(()=>handlePair(ctx,op),/未确认/);
  assert.equal(scan(ctx.root).images.length,0);
  const imported=handlePair(ctx,{...op,confirmed:true});
  assert.match(imported.focus,/tokens\/手动配图/);
  assert.equal(handlePair(ctx,{...op,confirmed:true}).focus,imported.focus);
  assert.equal(viewPair(ctx).pictures.length,1);
  assert(readFileSync(outside).equals(imageA));
  const photo=viewPair(ctx).pictures[0],cmd=assignment(ctx,photo.name,"Monster B");
  put(ctx.b,card(example("B",{cr:"19"})));
  assert.throws(()=>handlePair(ctx,cmd),/角色文件已变动/);
  const fresh=assignment(ctx,photo.name,"Monster B");put(photo.path,imageB);
  assert.throws(()=>handlePair(ctx,fresh),/新版本/);
  assert.equal(readPairings(ctx.dir).bindings.length,0);
  const secret=join(ctx.home,"不上传","私图.png");put(secret,imageA);
  assert.throws(()=>handlePair(ctx,{...op,confirmed:true,path:secret}),/排除/);
});
test("先传图时不覆盖后来卡中已有的头像，只手动模式仍会上传图和执行指定",t=>{
  const ctx=make(t),source=initial(ctx);
  handlePair(ctx,{action:"mode",value:false});
  put(pic(ctx,"C.png"),imageA);
  const staged=runPlan(ctx,source).plan;
  assert.equal(staged.uploads.length,1);
  const remote={...source,snapshot:{...source.snapshot,tokens:new Map([["tokens/C.png",blobId(imageA)]])}};
  const file=join(ctx.npc,"C.json"),keep="https://example.org/already.png";
  put(file,card(example("C",{tokenHref:{type:"external",url:keep}})));
  assert.equal(runPlan(ctx,remote,staged.images).plan.writes.length,0);
  put(file,card(example("C")));
  assert.equal(runPlan(ctx,remote,staged.images).plan.writes.length,1);
  handlePair(ctx,{action:"mode",value:true});
  put(pic(ctx,"B.png"),imageB);
  let out=runPlan(ctx,remote,staged.images).plan;
  assert.equal(out.writes.length,0);
  assert.equal(out.uploads.length,1);
  handlePair(ctx,assignment(ctx,"C.png","Monster B"));
  out=runPlan(ctx,remote,staged.images).plan;
  assert.equal(out.writes.length,1);
  assert.equal(JSON.parse(out.writes[0].after).monster[0].tokenHref.url,urlBase+"C.png");
  assert(out.writes[0].rel.endsWith("B.json"));
});

test("完整手动配图流程 · 图片先到、跨重启预留、合包指定、同名图保护、解除及备份",async t=>{
  const ctx=make(t);seed(ctx);
  const events=[];
  let nextId=40,app=newClient(ctx,events);
  t.after(()=>app.close());
  const pair=(action,fields={})=>{
    const op={action,...fields,id:++nextId};
    app.command("pair\t"+Buffer.from(JSON.stringify(op)).toString("base64"));
    const e=events.at(-1).kind==="pair"?events.at(-1):events.at(-2);
    assert.equal(e.kind,"pair");
    const reply=JSON.parse(Buffer.from(e.text,"base64").toString("utf8"));
    assert.equal(reply.id,nextId);assert(reply.ok,reply.message);return reply;
  };
  const idle=async()=>await until(events,()=>events.at(-1)?.kind==="ok"&&!app.busy);
  const file=join(ctx.npc,"未来的持剑者.json"),toPack=join(ctx.enemy,"角色json","小队.json");
  const imageFile=pic(ctx,"陌生画师","编号 777.png"),path="tokens/陌生画师/编号 777.png";
  const link=f=>JSON.parse(readFileSync(f)).monster.map(x=>decodeURIComponent(x.tokenHref?.url||""));
  app.start();await idle();
  put(imageFile,imageA);
  await until(events,()=>events.some(e=>e.kind==="ok"&&e.text.includes("上传 1 张图")) && !app.busy);
  assert.equal(git(ctx.repo,"rev-parse","main:"+path),blobId(imageA));
  assert.equal(repoCount(ctx),2);
  app.command("pause");
  let v=pair("catalog");
  const img=v.pictures.find(p=>p.name==="编号 777.png");
  assert(img.synced);assert.equal(img.used,"");
  v=pair("reserve",{target:img.target,pictureOid:img.oid,file:"未来的持剑者"});
  assert(v.paused);assert.equal(v.pictures[0].reserved,"未来的持剑者.json");
  app.close();
  put(file,card(example("New Fang")));
  app=newClient(ctx,events);app.start();assert(app.paused);
  app.command("resume");await idle();
  assert.equal(link(file)[0],urlBase+"陌生画师/编号 777.png");
  assert.equal(repoCount(ctx),3);
  assert.equal(readPairings(ctx.dir).reserved.length,0);
  assert.equal(readPairings(ctx.dir).bindings.length,1);
  assert.equal(repoRead(ctx,"cards/npc/未来的持剑者.json"),readFileSync(file,"utf8").trim());
  const oldPhoto=link(file)[0];
  put(pic(ctx,"未来的持剑者.png"),imageB);
  put(toPack,card(example("Squad X"),example("Squad Y")));
  app.command("sync");await idle();
  assert.equal(link(file)[0],oldPhoto);
  assert.equal(repoCount(ctx),5);
  const selection=assignment(ctx,"编号 777.png","Monster Squad Y");
  pair("assign",selection);
  await idle();
  assert.deepEqual(link(toPack),["",oldPhoto]);
  assert.equal(repoRead(ctx,"cards/enemies/小队.json"),readFileSync(toPack,"utf8").trim());
  assert.match(repoRead(ctx,"data/bestiary/bestiary-自制.json"),/777\.png/);
  put(imageFile,imageB);app.command("sync");await idle();
  assert.equal(link(file)[0],oldPhoto+"?v="+blobId(imageB).slice(0,12));
  assert.deepEqual(link(toPack),["",link(file)[0]]);
  const before=link(toPack)[1];
  pair("unlock",{key:selection.key,target:selection.target});await idle();
  assert.equal(link(toPack)[1],before);
  assert.equal(readPairings(ctx.dir).bindings.length,1);
  assert(!git(ctx.repo,"-c","core.quotePath=false","ls-tree","-r","--name-only","main").includes("手动配图.json"));
  const local=(await import("node:fs")).readdirSync(join(ctx.dir,"头像回填备份"));
  assert(local.length>=4);
});

test("新安装默认手动配图，重启保留选择，显式关闭也能持久化",t=>{
  const ctx=make(t),source=initial(ctx);
  put(pic(ctx,"DND","Tokens","B.png"),imageA);
  assert.equal(viewPair(ctx).manualOnly,true);
  let plan=runPlan(ctx,source).plan;
  assert.equal(plan.uploads.length,1);assert.equal(plan.writes.length,0);
  handlePair(ctx,{action:"mode",value:false});
  assert.equal(readPairings(ctx.dir).manualOnly,false);
  assert.equal(runPlan(ctx,source).plan.writes.length,1);
  handlePair(ctx,{action:"mode",value:true});
  assert.equal(viewPair(ctx).manualOnly,true);
  assert.equal(runPlan(ctx,source).plan.writes.length,0);
});
test("按真正的图片目录分组，嵌套作品、同名图和未分类图片都不会重复",t=>{
  const ctx=make(t);
  for(const p of ["ProjectMoon/LC/Tokens/Ordeals/Dawn/甲.png","DND/Portraits/Original/甲.png","DND/立绘图/乙.png","旧版/头像.png","Fate/Portraits/Token 图/丙.png","Tokens/portraits.png","项目/Portrait/tokens.png"])put(pic(ctx,p),imageA);
  const c=viewPair(ctx),toks=c.pictures.filter(x=>x.group==="Tokens"),portraits=c.pictures.filter(x=>x.group==="Portraits");
  assert.equal(c.pictures.length,7);assert.equal(toks.length,4);assert.equal(portraits.length,3);
  assert.equal(imageGroup("tokens/DND/PORTRAITS/Original/Tokens.webp"),"Portraits");
  assert.equal(imageGroup("tokens/资料/立绘/战斗/老唐.png"),"Portraits");
  assert.equal(imageGroup("tokens/Portrait.png"),"Tokens");
  const select=c.pictures.find(x=>x.target==="tokens/DND/Portraits/Original/甲.png");
  const card=c.cards.find(x=>x.name==="样例A");
  handlePair(ctx,{action:"assign",target:select.target,pictureOid:select.oid,rel:card.rel,key:card.key,cardOid:card.oid});
  const after=viewPair(ctx);
  assert(after.pictures.find(x=>x.target===select.target).pinned);
  assert(!after.pictures.find(x=>x.name==="甲.png"&&x.group==="Tokens").pinned);
});
test("外部单图按选中的分类导入，选择已有文件时依原目录归类",t=>{
  const ctx=make(t),outside=join(ctx.home,"图库","A.png");
  put(outside,imageB);
  const op={action:"import",confirmed:true,path:outside};
  for (const group of ["Portraits","Tokens"]) {
    const target=handlePair(ctx,{...op,group}).focus;
    assert(target.startsWith("tokens/手动配图/"+group+"/"));
    assert.equal(handlePair(ctx,{...op,group}).focus,target);
    assert.equal(imageGroup(target),group);
  }
  const list=viewPair(ctx).pictures;
  assert.equal(list.length,2);
  const portrait=list.find(x=>x.group==="Portraits");
  assert.equal(handlePair(ctx,{...op,path:portrait.path,group:"Tokens"}).focus,portrait.target);
  assert.throws(()=>handlePair(ctx,{...op,group:"../x"}),/请选择/);
  assert.equal(viewPair(ctx).pictures.length,2);
});
test("配图目录按作品、考验、角色和形态分层，类型保持独立",t=>{
  const ctx=make(t);
  const files=[
    "Arknights/Tokens/patriot-marching-stance-token-512.png","明日方舟/Portraits/patriot-ruination-stance.png",
    "ProjectMoon/Lobotomy-Corporation/Tokens/Ordeals/Dawn/the-perfect-food-token-512.png",
    "ProjectMoon/Library-of-Ruina/Portraits/roland-black-silence.png",
    "ProjectMoon/Limbus-Company/Tokens/old-don-quixote-token-512.png",
    "TYPE-MOON/FATE/Tokens/altria-pendragon-token-512.png","DND/Tokens/Original/king-grol-token-512.png",
    "Devil-May-Cry/Tokens/dante-sdt-token-512.png","迷宫饭/立绘图/莱欧斯/用餐.png",
    "新作品/Token 图/女骑士/持盾.png","手动配图/Tokens/随手保存.png","无名图.png"
  ];
  for(const x of files)put(pic(ctx,x),imageA);
  const c=viewPair(ctx);assert.equal(c.pictures.length,files.length);
  const rows=files.map(file=>c.pictures.find(p=>p.target==="tokens/"+file));
  assert.deepEqual(rows.map(p=>p.work),["明日方舟","明日方舟","脑叶公司","废墟图书馆","边狱公司","Fate","D&D","鬼泣","迷宫饭","新作品","待分类","待分类"]);
  assert.equal(rows[0].actor,rows[1].actor);assert.equal(rows[0].actor,"爱国者");
  assert.equal(rows[0].variant,"行军姿态");assert.equal(rows[1].variant,"毁灭姿态");
  assert.equal(rows[0].group,"Tokens");assert.equal(rows[1].group,"Portraits");
  assert.equal(rows[2].section,"黎明考验");assert.match(rows[2].aliases,/完美的食物/);
  assert.equal(rows[3].title,"罗兰 · 漆黑噤默");assert.match(rows[4].aliases,/老唐/);
  assert.equal(rows[7].title,"但丁 · 真魔人");assert.equal(rows[8].title,"莱欧斯 · 用餐");
  assert.equal(rows[8].group,"Portraits");assert.equal(rows[9].title,"女骑士 · 持盾");
  assert(rows.every(p=>!p.custom));assert(c.works.includes("咒术回战"));
});
test("改分类只记在本机，重读后仍有效，不改已预留图片、卡和手动匹配设置",t=>{
  const ctx=make(t);
  const where=pic(ctx,"手动配图","Tokens","未命名.png"),other=pic(ctx,"手动配图","Portraits","未命名.png");
  put(where,imageA);put(other,imageA);
  const p=viewPair(ctx).pictures.find(p=>p.group==="Tokens");
  const op={target:p.target,pictureOid:p.oid};
  handlePair(ctx,{action:"mode",value:true});handlePair(ctx,{action:"reserve",file:"莱欧斯",...op});
  const pref=readPairings(ctx.dir),bytes=readFileSync(ctx.a);
  const change=handlePair(ctx,{action:"classify",...op,work:" Dungeon Meshi ",actor:" 莱欧斯 ",section:"冒险者",variant:"进餐"});
  assert.equal(change.dirty,false);assert.equal(change.focus,p.target);
  const result=viewPair(ctx),current=result.pictures.find(x=>x.target===p.target);
  assert.equal(current.work,"迷宫饭");assert.equal(current.title,"莱欧斯 · 进餐");assert(current.custom);
  assert.equal(current.section,"冒险者");assert.equal(current.reserved,"莱欧斯.json");
  assert.equal(result.pictures.find(x=>x.group==="Portraits").work,"待分类");
  assert.deepEqual(readPairings(ctx.dir),pref);assert(readPairings(ctx.dir).manualOnly);
  assert.deepEqual(readFileSync(where),imageA);assert.deepEqual(readFileSync(ctx.a),bytes);
  assert.throws(()=>handlePair(ctx,{...op,action:"classify",work:"   "}),/作品名/);
  assert.throws(()=>handlePair(ctx,{...op,action:"classify",work:"测试",section:"a\nb"}),/换行/);
  assert.throws(()=>handlePair(ctx,{...op,action:"classify",work:"测试",pictureOid:"stale"}),/新版本/);
  assert.equal(viewPair(ctx).pictures.find(x=>x.target===p.target).work,"迷宫饭");
  assert.equal(handlePair(ctx,{action:"classify",...op,reset:true}).dirty,false);
  const original=viewPair(ctx).pictures.find(x=>x.target===p.target);
  assert.equal(original.work,"待分类");assert(!original.custom);assert.equal(original.reserved,"莱欧斯.json");
});
test("外部选图可同时指定作品和角色，重复导入沿用分类，标签有误不会先复制",t=>{
  const ctx=make(t),path=join(ctx.home,"外部","随手存.png");put(path,imageB);
  const op={action:"import",path,confirmed:true,group:"Portraits",work:"自创世界",actor:"陌生人",variant:"普通"};
  assert.throws(()=>handlePair(ctx,{...op,work:"a".repeat(66)}),/缩短/);
  assert.throws(()=>handlePair(ctx,{...op,confirmed:false}),/未确认/);
  assert.equal(viewPair(ctx).pictures.length,0);
  const first=handlePair(ctx,op),p=viewPair(ctx).pictures[0];
  assert.equal(first.dirty,true);assert.equal(p.work,"自创世界");assert.equal(p.title,"陌生人 · 普通");
  assert.equal(p.group,"Portraits");assert.equal(p.target,first.focus);
  const repeat=handlePair(ctx,{...op,work:"其他作品",actor:"同名"});
  assert.equal(repeat.focus,p.target);assert(!repeat.dirty);
  assert.equal(viewPair(ctx).pictures.length,1);assert.equal(viewPair(ctx).pictures[0].work,"自创世界");
  const token=handlePair(ctx,{...op,group:"Tokens",work:"待分类",actor:"待命",variant:""});
  const local=viewPair(ctx).pictures.find(x=>x.target===token.focus);
  assert.equal(local.title,"待命");assert.equal(local.group,"Tokens");assert.equal(local.work,"待分类");
  assert.deepEqual(readFileSync(path),imageB);
});
