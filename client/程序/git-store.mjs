// Only Git objects are used. There is no checkout into either watched folder.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { repository, owner, requireInstallation } from "./repository.mjs";

export const ONLINE = repository ? "https://"+owner+"@github.com/"+repository+".git" : "";
export const BUILDER = "tools/build-library.mjs";
export const IMAGE_PATH = /^tokens\/.+\.(?:png|jpe?g|webp|gif)$/i;
export const blobId = bytes => {
  const b = Buffer.from(bytes);
  return createHash("sha1").update("blob " + b.length + "\0").update(b).digest("hex");
};
function gitError(result) {
  const s = String(result.stderr || "");
  if (/authentication|credential|could not read username|not prompt|password|denied|permission|403|not authorized/i.test(s))
    return "GitHub 登录失效或无写入权限。请从托盘菜单重新登录 GitHub。";
  if (/non-fast-forward|fetch first|stale info|rejected|cannot lock ref/i.test(s))
    return "远端分支或缓存刚刚更新，将重新核对后再试。";
  if (result.error?.code === "ENOENT") return "未找到 Git for Windows。";
  if (/unresolvable|resolve host|unable to access|connect|SSL|timed out|TLS|RPC failed|early EOF/i.test(s) || result.error?.code === "ETIMEDOUT")
    return "暂时无法连接 GitHub，将保留本地改动并重试。";
  if (/index\.lock/i.test(s)) return "缓存正被占用，请退出多余的同步窗口再试。";
  return "Git 操作未完成（" + (result.error?.code || result.status || "异常") + "），本地卡片未改动。";
}
const safe = path => typeof path === "string" && !/[\\\0\r\n]/.test(path) &&
  !path.split("/").some(s=>!s || s.startsWith(".") || s.endsWith(".") || s.endsWith(" "));
export class GitStore {
  constructor(cache, target = ONLINE) {
    if (target === ONLINE) requireInstallation();
    if (target !== ONLINE && !isAbsolute(target)) throw Error("仅允许指定的 GitHub 仓库或本地测试仓库");
    this.dir = cache;
    this.url = target;
    const roots = [process.env.ProgramFiles, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA,"Programs")];
    this.git = process.platform === "win32" ?
      roots.filter(p=>p && isAbsolute(p)).map(p=>join(p,"Git","cmd","git.exe")).find(p=>existsSync(p)) || "git" : "git";
    this.env = {...process.env, GIT_TERMINAL_PROMPT:"0", GCM_INTERACTIVE:"Never", GIT_NO_REPLACE_OBJECTS:"1",
      GIT_AUTHOR_NAME:"DND Library Sync", GIT_AUTHOR_EMAIL:(owner || "offline")+"@users.noreply.github.com",
      GIT_COMMITTER_NAME:"DND Library Sync", GIT_COMMITTER_EMAIL:(owner || "offline")+"@users.noreply.github.com"};
    for (const key of ["GIT_DIR","GIT_WORK_TREE","GIT_INDEX_FILE","GIT_COMMON_DIR","GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_TRACE","GIT_TRACE_PACKET","GIT_TRACE_CURL","GIT_CURL_VERBOSE"])
      delete this.env[key];
    mkdirSync(cache,{recursive:true});
    if (!existsSync(join(cache,"HEAD"))) this.run(["init","--bare","--quiet","--initial-branch=cache","."]);
    if (this.text(["rev-parse","--is-bare-repository"]) !== "true") throw Error("专用 Git 缓存目录无效");
    if (this.text(["ls-remote","--get-url",target]) !== target) throw Error("Git 地址被重定向，请检查 Git 的 URL 设置");
  }
  run(args, input) {
    const r = spawnSync(this.git,["-c","core.hooksPath=" + join(this.dir,"disabled-hooks"),
      "-c","credential.interactive=never","-c","gc.auto=0","-c","core.autocrlf=false",
      "-c","http.followRedirects=false","-c","commit.gpgsign=false","-c","push.gpgSign=false",
      "-c","push.followTags=false","-c","protocol.ext.allow=never",...args],
      {cwd:this.dir,env:this.env,input,windowsHide:true,timeout:120000,maxBuffer:128*1024*1024});
    if (r.status !== 0) throw Error(args[0] + " · " + gitError(r));
    return r.stdout;
  }
  text(args,input) { return this.run(args,input).toString("utf8").trim(); }
  fetch() {
    this.run(["fetch","--quiet","--no-tags","--depth=8","--no-recurse-submodules",
      "--no-auto-maintenance",this.url,"refs/heads/main:refs/remotes/snapshot/main"]);
    const head = this.text(["rev-parse","--verify","refs/remotes/snapshot/main^{commit}"]);
    const tree = this.run(["ls-tree","-r","-z",head]).toString("utf8");
    const ids = new Map(), tokens = new Map();
    for (const row of tree.split("\0").filter(Boolean)) {
      const split = row.indexOf("\t"), path = row.slice(split+1);
      const [mode,type,oid] = row.slice(0,split).split(" ");
      // Image comparisons need only the Git object ID. Do not load the entire image library into JS.
      if (IMAGE_PATH.test(path)) {
        if (type !== "blob" || mode !== "100644" || !safe(path)) throw Error("拒绝非普通图片文件 " + path);
        tokens.set(path,oid);
        continue;
      }
      if (!/^(?:cards\/.*\.json|README\.md|tools\/build-library\.mjs|data\/bestiary\/[^/]+\.json|data\/(?:books|items-base)\.json|search\/index\.json)$/i.test(path)) continue;
      if (type !== "blob" || mode !== "100644" || !safe(path)) throw Error("远端存在无法安全同步的文件 " + path);
      ids.set(path,oid);
    }
    if (!ids.has("README.md") || !ids.has(BUILDER)) throw Error("目标仓库未初始化，请核对资料库。");
    const bytes = this.run(["cat-file","--batch"],Buffer.from([...ids.values()].join("\n") + "\n"));
    const files = new Map(), cards = new Map();
    let offset = 0;
    for (const [path,oid] of ids) {
      const at = bytes.indexOf(10,offset);
      const [found,kind,n] = bytes.toString("ascii",offset,at).split(" ");
      if (found !== oid || kind !== "blob" || !/^\d+$/.test(n)) throw Error("未能读取远端文件 " + path);
      const raw = bytes.subarray(at+1,at+1+Number(n));
      if (blobId(raw) !== oid) throw Error("下载校验失败 " + path);
      files.set(path,raw);
      if (path.startsWith("cards/")) cards.set(path,raw);
      offset = at + 2 + Number(n);
    }
    return {head,ids,files,cards,tokens};
  }
  checkAccess(head) {
    this.run(["push","--dry-run","--porcelain","--no-verify",this.url,head + ":refs/heads/main"]);
  }
  publish(snapshot,changes,message,setup = false) {
    if (!changes.size) return snapshot.head;
    this.run(["read-tree",snapshot.head]);
    const entries = [];
    for (const [path,raw] of changes) {
      if (!safe(path) || !(/^(?:cards\/(?:enemies|npc)\/.+\.[jJ][sS][oO][nN]|README\.md|data\/bestiary\/[^/]+\.json|data\/(?:books|items-base)\.json|search\/index\.json)$/.test(path) ||
              (setup && path === BUILDER) || (path.startsWith("tokens/") && IMAGE_PATH.test(path)))) throw Error("拒绝发布范围外的文件 " + path);
      const id = this.text(["hash-object","-w","--stdin"],Buffer.from(raw));
      if (id !== blobId(raw)) throw Error("Git 写入校验失败");
      entries.push("100644 " + id + "\t" + path + "\0");
    }
    this.run(["update-index","-z","--index-info"],Buffer.from(entries.join("")));
    const tree = this.text(["write-tree"]);
    const changed = this.run(["diff-tree","-r","--no-renames","--name-only","-z",snapshot.head,tree]).toString("utf8").split("\0").filter(Boolean);
    if (!changed.length) return snapshot.head;
    if (changed.some(f=>!changes.has(f))) throw Error("提交含有计划外文件，已停止上传。");
    const sha = this.text(["commit-tree",tree,"-p",snapshot.head],Buffer.from(message+"\n"));
    // No force, no deletions. A concurrent push must be reconciled on the next read.
    this.run(["push","--porcelain","--no-verify",this.url,sha+":refs/heads/main"]);
    return sha;
  }
}
