import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync, statSync, watch } from "node:fs";
import { dirname,join,resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { scan, folders,tokenFolder } from "./scan.mjs";
import { GitStore,ONLINE,IMAGE_PATH,blobId } from "./git-store.mjs";
import { writeLocalAvatars } from "./token-json.mjs";
import { plan } from "./plan.mjs";
import { changePairing,catalog,readPairings,savePairings,resolveReservations } from "./pairing.mjs";
import { repository, profile, requireInstallation } from "./repository.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here,"../../..");
export const DATA = join(process.env.LOCALAPPDATA || process.env.TEMP || here,"ShoppingCartBestiary",profile);
const stamp = () => new Date().toLocaleString("sv-SE",{hour12:false});
const replace = (p,bytes) => { writeFileSync(p+".new",bytes); renameSync(p+".new",p); };
function readState(dir) {
  const path = join(dir,"state.json");
  if (!existsSync(path)) return {entries:[],images:[]};
  const value = JSON.parse(readFileSync(path,"utf8"));
  if (![1,2].includes(value.version) || !Array.isArray(value.entries) ||
      (value.version===2 && !Array.isArray(value.images))) throw Error("本地同步记录无法读取，停止写入。");
  return {entries:value.entries,images:value.images||[]};
}
function remember(dir,result,sha) {
  replace(join(dir,"state.json"),JSON.stringify({version:2,head:sha,entries:result.state,images:result.images},null,2)+"\n");
}
function writeLinks(dir,links) {
  const list=["OBR 公开图床    "+links.length+" 张本地已同步图片","查找文件名即可复制下一行的网址。","",""];
  for (const pair of links) list.push(pair.target,pair.url,"");
  replace(join(dir,"图床链接.txt"),"\uFEFF"+list.join("\r\n"));
}
export class LibraryClient {
  constructor({root=ROOT,dir=DATA,target=ONLINE,notify=()=>{},quietMs=8000,checkMs=60000,retryMs=30000}) {
    if (target === ONLINE) requireInstallation();
    if (target === ONLINE && (root !== ROOT || dir !== DATA)) throw Error("发布目录与安装目录不匹配。");
    Object.assign(this,{root,dir,target,notify,quietMs,checkMs,retryMs});
    mkdirSync(dir,{recursive:true});
    this.pauseFlag = join(dir,"paused");
    this.paused = existsSync(this.pauseFlag) && readFileSync(this.pauseFlag,"utf8")==="1";
    this.watchers = [];
    this.epoch = 0;
    this.closed = this.busy = false;
    this.failures = 0;
    this.newest = this.last = "";
    this.count = 0;
    this.statusFile = join(dir,"当前状态.txt");
    this.logFile = join(dir,"同步记录.txt");
    this.lastGood = "";
    this.summary = "";
  }
  report(kind,text,extra=[],log=true) {
    if (this.closed) return;
    const when = stamp();
    if (kind==="ok" || kind==="warning") this.lastGood=when;
    const detail = [
      "OBR 自创资料库    " + when,"",text,...extra,"",
      this.lastGood ? "上次完成核对    " + this.lastGood : "",
      this.summary,"","自创敌人    "+join(this.root,"敌人数据","自创敌人"),
      "自创 NPC    "+join(this.root,"自创NPC"),
      "Token 图片    "+join(this.root,...tokenFolder),"",
      "发布目标    "+(this.target===ONLINE ? "github.com/"+repository : "离线测试")+"  ·  main",
      "角色 JSON 和 tokens 内的新图会公开。点击「手动配图」分开选取 Token 图或立绘图。「不上传」子文件夹可存放草稿。"
    ].join("\r\n");
    replace(this.statusFile,"\uFEFF"+detail);
    if (log) {
      if (existsSync(this.logFile) && statSync(this.logFile).size>1024*1024) renameSync(this.logFile,this.logFile+".1");
      if (!existsSync(this.logFile)) writeFileSync(this.logFile,"\uFEFF");
      appendFileSync(this.logFile,when+"  "+text+"\r\n"+extra.map(s=>"    "+s+"\r\n").join(""));
    }
    this.notify({kind,text,detail});
  }
  start() {
    for (const [, ...parts] of folders) {
      try {
        const obs = watch(join(this.root,...parts),{recursive:true},(type,file) => {
          if (!this.paused && (type==="rename" || !file || /\.json$/i.test(file) ||
            IMAGE_PATH.test(String(file).replace(/\\/g,"/")))) this.changed();
        });
        obs.on("error",()=>{obs.close(); this.changed();});
        this.watchers.push(obs);
      } catch { /* Periodic local reconciliation also handles missed events and remounted drives. */ }
    }
    this.audit = setInterval(()=>this.inspect(false),this.checkMs);
    if (this.paused) this.report("pause","已暂停，可从托盘菜单恢复。");
    else this.inspect(true);
  }
  changed() {
    if (this.paused || this.closed) return;
    clearTimeout(this.inputTimer);
    this.inputTimer = setTimeout(()=>this.inspect(false),Math.min(350,this.quietMs/4));
  }
  inspect(force) {
    if (this.paused || this.closed) return;
    if (this.busy) { this.rescan=true; this.force=this.force||force; return; }
    try {
      const local=scan(this.root);
      if (!force && local.signature===this.newest) return;
      this.newest=local.signature;
      this.failures=0;
      clearTimeout(this.timer);
      this.report("wait","正在等文件保存完成，发现 "+local.count+" 张有效角色卡。",[],false);
      this.timer=setTimeout(()=>this.settle(local.signature),this.quietMs);
    } catch(e) { this.problem(e); }
  }
  problem(e) {
    if (this.paused || this.closed) return;
    clearTimeout(this.timer);
    const ms=Math.min(600000,this.retryMs*2**Math.min(this.failures++,5));
    const msg = e.code ? "本地缓存或目录暂时不可用，错误代码 "+e.code : String(e.message).slice(0,350);
    this.report("error",msg,["将在约 "+Math.ceil(ms/1000)+" 秒后重试。"]);
    this.timer=setTimeout(()=>this.inspect(true),ms);
  }
  async settle(expected) {
    if (this.paused || this.closed || this.busy) return;
    const epoch=this.epoch;
    this.busy=true;
    this.rescan=this.force=false;
    try {
      const local=scan(this.root);
      if (local.signature!==expected) { this.rescan=true; this.force=true; return; }
      this.report("work","正在核对本地卡片与 GitHub 资料库。",[],false);
      const git=this.git ||= new GitStore(join(this.dir,"mirror.git"),this.target);
      const saved=readState(this.dir), remote=git.fetch();
      const selection=resolveReservations(local,readPairings(this.dir));
      const result=plan(remote,local,saved.entries,saved.images,selection.prefs);
      result.issues.push(...selection.issues);
      result.notices.push(...selection.resolved);
      // Drain pending UI commands and re-read before allowing any write.
      await delay(80);
      if (this.closed || this.paused || this.epoch!==epoch) return;
      if (scan(this.root).signature!==expected) { this.rescan=true; this.force=true; return; }
      let sha=remote.head;
      if (selection.resolved.length) savePairings(this.dir,selection.prefs);
      const n=result.published.length, photos=result.uploads.length;
      if (result.changes.size) {
        this.report("work","正在发布 "+photos+" 张图片和 "+n+" 份角色文件。",[],false);
        sha=git.publish(remote,result.changes,"同步 "+photos+" 张 Token 图片、"+n+" 份角色文件与 OBR 资料库");
        remember(this.dir,result,sha);
        if (photos || result.writes.length) {
          const check=git.fetch();
          for(const [path,body] of result.changes) {
            if ((check.tokens.get(path)||check.ids.get(path))!==blobId(body))
              throw Error("图床或资料库在提交后有新变动，将重新核对。");
          }
          sha=check.head;
        }
      }
      // Never put a link in a local card until both the remote image and card are confirmed.
      await delay(60);
      if(this.closed || this.paused || this.epoch!==epoch) return;
      const written=writeLocalAvatars(this.root,this.dir,result.writes);
      for (const patch of result.writes) if (written.saved.includes(patch.rel))
        for(const image of patch.pics) image.waiting=false;
      result.issues.push(...written.skipped);
      remember(this.dir,result,sha);
      writeLinks(this.dir,result.links);
      this.failures=0;
      this.last=expected;
      this.summary="本地 "+local.count+" 张卡    线上 "+result.count+" 张卡    图片已同步 "+result.links.length+" 张    提交 "+sha.slice(0,10)+
        "\r\n手动指定 "+selection.prefs.bindings.length+" 张    预留 "+selection.prefs.reserved.length+" 张    "+
        (selection.prefs.manualOnly?"新图仅手动匹配":"按文件名和角色名自动匹配");
      const lines=[...result.uploads.map(path=>"已上传 "+path),...result.published.map(path=>"已发布 "+path),
        ...written.saved.map(path=>"已回填头像 "+path),...result.notices,...result.issues];
      if (local.ignored) lines.push("已排除 "+local.ignored+" 份非角色或标记为私有的 JSON。");
      const prefix=(photos?"已上传 "+photos+" 张图，":"")+(n ? "已更新 "+n+" 份文件，" : "")+
        (written.saved.length?"已回填 "+written.saved.length+" 份，":"");
      const text=prefix+(result.issues.length ? result.issues.length+" 处需要核对。双击查看详情。" :
        "线上 "+result.count+" 张卡，正在监听修改。");
      this.report(result.issues.length?"warning":"ok",text,lines);
      if (written.skipped.length) this.timer=setTimeout(()=>this.inspect(true),this.retryMs);
      if (scan(this.root).signature!==expected) {this.rescan=true;this.force=true;}
    } catch(e) { this.problem(e); }
    finally {
      this.busy=false;
      if (this.rescan) this.inspect(this.force);
    }
  }
  pairingCommand(encoded) {
    let request={},result,dirty=false;
    try {
      if(encoded.length>32768)throw Error("配图请求过长");
      request=JSON.parse(Buffer.from(encoded,"base64").toString("utf8"));
      const state=readState(this.dir);
      const changed=changePairing(this.root,this.dir,request);
      dirty=changed.dirty;
      result={ok:true,...catalog(changed.local,changed.prefs,this.dir,state.images),message:changed.message,
        focus:changed.focus,paused:this.paused};
    } catch(e) {
      result={ok:false,message:e.code?"配图文件暂时不可用，请刷新后重试。":String(e.message).slice(0,250)};
    }
    result.id=request?.id??0;
    this.notify({kind:"pair",text:Buffer.from(JSON.stringify(result),"utf8").toString("base64")});
    if(dirty) {
      this.epoch++;
      if(!this.paused)this.inspect(true);
    }
  }
  command(op) {
    if(this.closed) return;
    if(op.startsWith("pair\t"))return this.pairingCommand(op.slice(5));
    if (op==="quit") return this.close();
    if (op==="pause" || op==="resume") {
      this.paused = op==="pause";
      this.epoch++;
      replace(this.pauseFlag,this.paused?"1":"0");
      clearTimeout(this.timer);
      clearTimeout(this.inputTimer);
      if (this.paused) this.report("pause","已暂停发布，恢复时会重新核对两个目录。");
      else this.inspect(true);
    } else if (op==="sync") this.inspect(true);
  }
  close() {
    this.closed=true;
    clearTimeout(this.timer);
    clearTimeout(this.inputTimer);
    clearInterval(this.audit);
    for (const w of this.watchers) w.close();
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if (process.argv[2]==="--watch" || process.argv[2]==="--check") requireInstallation(process.argv[3]);
  const notify=({kind,text})=>process.stdout.write(kind+"\t"+text.replace(/[\t\r\n]/g," ")+"\n");
  if (process.argv[2]==="--watch") {
    const client=new LibraryClient({notify});
    const commands=createInterface({input:process.stdin,terminal:false});
    commands.on("line",op=>{client.command(op);if (op==="quit") commands.close();});
    commands.on("close",()=>client.close());
    client.start();
  } else if (process.argv[2]==="--check") {
    const git=new GitStore(join(DATA,"mirror.git"));
    const snapshot=git.fetch(), local=scan(ROOT);
    const saved=readState(DATA),selection=resolveReservations(local,readPairings(DATA));
    const result=plan(snapshot,local,saved.entries,saved.images,selection.prefs);
    result.issues.push(...selection.issues);
    git.checkAccess(snapshot.head);
    console.log(JSON.stringify({head:snapshot.head,local:local.count,online:result.count,localImages:local.images.length,
      linkedImages:result.links.length,planned:[...result.changes.keys()],writeBack:result.writes.map(w=>w.rel),issues:result.issues}));
  } else console.log("请双击「资料库同步.exe」运行，或传入 --check 只读核对。");
}
