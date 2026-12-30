import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve, relative, sep, isAbsolute,extname } from "node:path";
import { createHash } from "node:crypto";
import { keyOf, parseCards } from "./build-library.mjs";
import { blobId,IMAGE_PATH } from "./git-store.mjs";

export const folders = [
  ["enemies","敌人数据","自创敌人"],
  ["npc","自创NPC"]
];
const works = new Map(Object.entries({
  "边狱公司":"Limbus-Company", "废墟图书馆":"Library-of-Ruina", "脑叶公司":"Lobotomy-Corporation",
  "鬼泣":"Devil-May-Cry", "明日方舟":"Arknights", "迷宫饭":"Delicious-in-Dungeon",
  "葬送的芙莉莲":"Frieren", "咒术回战":"Jujutsu-Kaisen"
}));
export const canon = s => s.normalize("NFC").toLowerCase();
const excluded = /^(?:[.~$]|(?:_?(?:草稿|备份|不上传|本地|drafts?|private|backups?|node_modules|__MACOSX))$)/i;
const temporary = /(?:^|[_. -])(?:bak|tmp|temp|backup|private|draft|草稿|备份|不上传)\.json$/i;
export const tokenFolder = ["敌人数据","自创敌人","tokens"];
function imageBytesOk(bytes,ext) {
  if (bytes.length<15) return false;
  if (ext===".png") return bytes.length>=45 && bytes.toString("hex",0,8)==="89504e470d0a1a0a" &&
    bytes.toString("ascii",12,16)==="IHDR" && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0 &&
    bytes.toString("hex",bytes.length-8)==="49454e44ae426082";
  if (ext===".webp") return bytes.length>=24 && bytes.toString("ascii",0,4)==="RIFF" &&
    bytes.toString("ascii",8,12)==="WEBP" && bytes.readUInt32LE(4)+8===bytes.length &&
    ["VP8 ","VP8L","VP8X"].includes(bytes.toString("ascii",12,16));
  if (ext===".jpg" || ext===".jpeg") return bytes[0]===255 && bytes[1]===216 && bytes[2]===255 &&
    bytes[bytes.length-2]===255 && bytes[bytes.length-1]===217;
  return ext===".gif" && ["GIF87a","GIF89a"].includes(bytes.toString("ascii",0,6)) && bytes.at(-1)===0x3b;
}
export function imageBytes(path,dir) {
  const st=lstatSync(path), base=realpathSync(dir), inside=relative(base,realpathSync(path));
  if (st.isSymbolicLink()||!st.isFile()||st.nlink!==1||isAbsolute(inside)||inside.split(sep)[0]===".."||
      lstatSync(dir).isSymbolicLink()) throw Error("跳过图片链接或目录外文件");
  if (st.size>25*1024*1024) throw Error("单张图片大于 25 MB，请先缩小头像");
  const bytes=readFileSync(path);
  if (!imageBytesOk(bytes,extname(path).toLowerCase())) throw Error("图片不完整，或格式与扩展名不符");
  return bytes;
}
export function cardData(bytes) {
  const source = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  checkPrivacy(source.monster);
  let project=Object.keys(source).length!==1;
  // Empty avatar slots in a template are allowed before the corresponding image arrives.
  for(const m of source.monster) {
    if (m && Object.hasOwn(m,"tokenHref") && (m.tokenHref==null || m.tokenHref==="" ||
      (plain(m.tokenHref) && !m.tokenHref.url && !m.tokenHref.path &&
       (m.tokenHref.type==null || m.tokenHref.type==="external")))) {
      delete m.tokenHref; project=true;
    }
  }
  const raw=project?Buffer.from(JSON.stringify({monster:source.monster},null,2)+"\n"):bytes;
  const cards=parseCards(raw),keys=cards.map(keyOf);
  if(new Set(keys).size!==keys.length) throw Error("同一文件内的角色标识重复");
  return {raw,keys,oid:blobId(raw),count:cards.length,original:bytes};
}
const plain = value => value && typeof value === "object" && !Array.isArray(value);
function checkPrivacy(value) {
  if (!value || typeof value !== "object") return;
  for (const [key,v] of Object.entries(value)) {
    if (/^(?:password|passphrase|secret|api[_-]?key|access[_-]?token|authorization|private[_-]?key|(?:dm|gm|private)[_ -]?notes?|主持人备注|私密备注|密码|密钥|__proto__|constructor|prototype)$/i.test(key)
        || (key === "private" && v === true) || (["public","publish"].includes(key) && v === false))
      throw Error("检测到隐私标记或敏感字段，未上传");
    if (typeof v === "string" && /(?:\b(?:gh[pousr]_|github_pat_)[a-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:file:\/\/|[a-z]:\\(?:users|跑团)\\))/i.test(v))
      throw Error("检测到本地路径或疑似凭据，未上传");
    if (v && typeof v === "object") checkPrivacy(v);
  }
}

function targetFor(kind,parts) {
  const sections = [...parts];
  if (sections.length>1 && /^角色\s*json$/i.test(sections[0])) sections.shift();
  if (sections.length>1 && works.has(sections[0])) sections[0] = works.get(sections[0]);
  return ["cards",kind,...sections].join("/");
}
export function scan(root) {
  const entries = [], images = [], issues = [], marks = [];
  let ignored = 0;
  const real = realpathSync(root);
  function visit(dir,kind,parts) {
    for (const entry of readdirSync(dir,{withFileTypes:true})) {
      const name = entry.name;
      if (excluded.test(name) || entry.isSymbolicLink()) continue;
      const path = join(dir,name);
      if (entry.isDirectory()) {
        visit(path,kind,[...parts,name]);
        continue;
      }
      if (!entry.isFile()) continue;
      const image = kind==="enemies" && parts[0]==="tokens" && IMAGE_PATH.test("tokens/"+name);
      if (!image && (!/\.json$/i.test(name) || temporary.test(name))) continue;
      if (image && temporary.test(name.slice(0,-extname(name).length)+".json")) continue;
      const rel = relative(root,path).split(sep).join("/");
      let marker = "";
      try {
        if (image) {
          const dir=join(root,...tokenFolder);
          const bytes=imageBytes(path,dir);
          const target=[...parts,name].join("/");
          marker=blobId(bytes);
          images.push({rel,target,path,dir,oid:marker});
          continue;
        }
        const info = lstatSync(path);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink>1) throw Error("未跟随链接文件");
        const inside = relative(real,realpathSync(path));
        if (isAbsolute(inside) || inside.split(sep)[0] === "..") throw Error("位置超出资料目录");
        if (info.size>8*1024*1024) throw Error("文件大于 8 MB，请拆成多个角色文件");
        const bytes = readFileSync(path);
        marker = blobId(bytes);
        let source;
        try { source = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
        catch { throw Error("JSON 不完整或编码错误，已保留上次的线上版本"); }
        if (!plain(source) || !Object.hasOwn(source,"monster")) { ignored++; continue; }
        if (source.private === true || source.publish === false || source.public === false) { ignored++; continue; }
        if (!Array.isArray(source.monster) || !source.monster.length) throw Error("缺少非空 monster 数组");
        const target = targetFor(kind,[...parts,name]);
        entries.push({rel,target,...cardData(bytes)});
      } catch(e) {
        const issue = e.code ? "正在写入或无法读取，稍后会重新检查" : e.message;
        issues.push(rel + " · " + issue);
        marker += issue;
      } finally { marks.push(rel + "\0" + marker); }
    }
  }
  for (const [kind,...pieces] of folders) {
    const dir = resolve(root,...pieces);
    try {
      if (pieces.some((_,i)=>lstatSync(join(root,...pieces.slice(0,i+1))).isSymbolicLink()) ||
          relative(real, realpathSync(dir)).split(sep)[0] === "..") throw Error();
      visit(dir,kind,[]);
    } catch {
      throw Error("无法读取 " + pieces.join("\\") + "，本次未发布。请检查磁盘和目录。");
    }
  }
  entries.sort((a,b)=>a.rel<b.rel?-1:a.rel>b.rel?1:0);
  const signature = createHash("sha256").update(JSON.stringify(marks.sort())).digest("hex");
  images.sort((a,b)=>a.target<b.target?-1:a.target>b.target?1:0);
  return {entries,images,issues,ignored,signature,count:entries.reduce((n,x)=>n+x.count,0)};
}
