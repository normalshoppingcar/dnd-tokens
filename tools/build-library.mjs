// Node.js 18+. This file is also the trusted, local builder used by the desktop client.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const order = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const sizes = { T:"超小型", S:"小型", M:"中型", L:"大型", H:"巨型", G:"超巨型" };
const rawBase = "https://raw.githubusercontent.com/normalshoppingcar/dnd-tokens/main/";
const works = {
  "DND":"D&D", "Ordeals":"脑叶公司", "Limbus-Company":"边狱公司",
  "Library-of-Ruina":"废墟图书馆", "Lobotomy-Corporation":"脑叶公司", "Arknights":"明日方舟",
  "Devil-May-Cry":"鬼泣", "Delicious-in-Dungeon":"迷宫饭", "Frieren":"葬送的芙莉莲",
  "Jujutsu-Kaisen":"咒术回战"
};
const segment = x => encodeURIComponent(x).replace(/\(/g,"%28").replace(/\)/g,"%29");
const json = body => JSON.stringify(body, null, 2) + "\n";
const label = x => String(x).replace(/[\r\n\t]/g," ").replace(/\\/g,"\\\\")
  .replace(/([|[\]*_])/g,"\\$1").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const cell = x => String(x ?? "").trim();
export const keyOf = m => m.source + "::" + m.ENG_name.toLowerCase().normalize("NFC");

function positive(x) { return typeof x === "number" && Number.isFinite(x) && x >= 0; }
export function normalizeCard(original) {
  if (!original || typeof original !== "object" || Array.isArray(original)) throw Error("角色条目应为对象");
  const m = { ...original };
  if (typeof m.name !== "string" || !m.name.trim()) throw Error("缺少角色名 name");
  m.name = m.name.trim();
  m.ENG_name = typeof m.ENG_name === "string" && m.ENG_name.trim() ? m.ENG_name.trim() : m.name;
  m.source = cell(m.source || "自制").toUpperCase();
  if (!/^[\p{L}\p{N}_-]{1,60}$/u.test(m.source) || m.source === "__PROTO__")
    throw Error("来源 source 格式不正确");
  if (/[\u0000-\u001f]/.test(m.name + m.ENG_name)) throw Error("角色名包含控制字符");
  if (positive(m.ac)) m.ac = [m.ac];
  if (!(Array.isArray(m.ac) && m.ac.length && m.ac.every(a => positive(a) || positive(a?.ac) || cell(a?.special))))
    throw Error("缺少有效的护甲等级 ac");
  if (!positive(m.hp?.average) && !(typeof m.hp?.special === "string" && m.hp.special.trim()))
    throw Error("缺少生命值 hp.average 或 hp.special");
  const cr = m.cr?.cr ?? m.cr;
  if ((typeof cr !== "string" && !positive(cr)) || !cell(cr)) throw Error("缺少挑战等级 cr");
  if (!m.type || !(typeof m.type === "string" || typeof m.type?.type === "string")) throw Error("缺少生物类型 type");
  for (const prop of ["action","trait","bonus","reaction","legendary"]) {
    if (m[prop] != null && !Array.isArray(m[prop])) throw Error(prop + " 应为数组");
  }
  const prefix = sizes[m.size?.[0]];
  if (prefix && typeof m.type === "string" && m.type.startsWith(prefix)) m.type = m.type.slice(prefix.length);
  const url = m.tokenHref?.url || m.tokenUrl;
  if (m.tokenHref != null && !(m.tokenHref.type === "external" && m.tokenHref.url))
    throw Error("头像请用 tokenHref.type = external 和公开的 HTTPS 链接");
  if (url) {
    let u;
    try { u = new URL(url); } catch {}
    if (!u || u.protocol !== "https:" || u.username || u.password || typeof url !== "string" ||
        /[?&](?:token|sig|signature|access_token|key|auth|x-amz-signature)=/i.test(url))
      throw Error("请使用不含登录凭据的公开 HTTPS 头像链接");
  } else m.hasToken = false;
  return m;
}

export function parseCards(raw) {
  let doc;
  try { doc = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.from(raw))); }
  catch { throw Error("JSON 尚未写完，或不是有效的 UTF-8 JSON"); }
  if (!Array.isArray(doc?.monster) || !doc.monster.length) throw Error("缺少非空 monster 数组");
  return doc.monster.map(normalizeCard);
}

function lineFor(m,path) {
  const cr = m.cr?.cr ?? m.cr;
  const parts = path.split("/");
  const work = parts.length > 3 ? (Object.hasOwn(works,parts[2]) ? works[parts[2]] : parts[2]) : (parts[1] === "npc" ? "NPC" : "自创敌人");
  let token = "—";
  const link = m.tokenHref?.url || m.tokenUrl;
  if (link) {
    const url = new URL(link);
    const href = url.href.startsWith(rawBase) ? url.href.slice(rawBase.length) : url.href;
    const text = /\.png$/i.test(url.pathname) ? "PNG" : "头像";
    token = "[" + text + "](" + href.replace(/\(/g,"%28").replace(/\)/g,"%29").replace(/\|/g,"%7C") + ")";
  }
  const [a,b=1] = String(cr).split("/").map(Number);
  return { value:Number.isFinite(a/b) ? a/b : Infinity, name:m.ENG_name,
    line:"| " + label(cr) + " | [" + label(m.name) + "](" + parts.map(segment).join("/") + ") | " + label(work) + " | " + token + " |" };
}

export function buildLibrary(cards) {
  const groups = new Map(), seen = new Map(), rows = [];
  for (const [path,raw] of [...cards].sort(([a],[b])=>order(a,b))) {
    let list;
    try { list = parseCards(raw); } catch(e) { throw Error(path + " · " + e.message); }
    for (const m of list) {
      const key = keyOf(m);
      if (seen.has(key)) throw Error("角色重复 " + key + " · " + seen.get(key) + " / " + path);
      seen.set(key,path);
      if (!groups.has(m.source)) groups.set(m.source,[]);
      groups.get(m.source).push(m);
      rows.push(lineFor(m,path));
    }
  }
  if (!seen.size) throw Error("没有可发布的角色");
  const files = new Map(), index = { x:[], m:{s:{}} }, books = [], bestiary = {};
  for (const code of [...groups.keys()].sort(order)) {
    const entries = groups.get(code).sort((a,b)=>order(a.ENG_name,b.ENG_name));
    const id = 9000 + books.length;
    index.m.s[code] = id;
    books.push({ id:code, source:code, name:code === "自制" ? "自创敌人与 NPC" : code });
    const filename = "bestiary-" + code + ".json";
    bestiary[code] = filename;
    files.set("data/bestiary/" + filename, json({monster:entries}));
    for (const m of entries) {
      const u = [m.ENG_name,code].map(x=>encodeURIComponent(x.trim().toLowerCase())).join("_");
      index.x.push({id:index.x.length+1, c:1, n:m.ENG_name, cn:m.name, s:id, u, p:Number.isInteger(m.page) ? m.page : 0});
    }
  }
  files.set("data/bestiary/index.json",json(bestiary));
  files.set("data/books.json",json({book:books}));
  files.set("data/items-base.json",json({itemProperty:[]}));
  files.set("search/index.json",json(index));
  rows.sort((a,b)=>a.value-b.value || order(a.name,b.name));
  const table = ["| CR | 角色原件 | 作品 | 头像 |","| --- | --- | --- | --- |",...rows.map(x=>x.line)].join("\n");
  return {files, table, count:seen.size};
}
export function updateReadme(current,table) {
  const start = "<!-- obr-cards:start -->", end = "<!-- obr-cards:end -->";
  const a = current.indexOf(start), b = current.indexOf(end);
  if (a === -1 || b < a || current.lastIndexOf(start) !== a || current.lastIndexOf(end) !== b)
    throw Error("README 缺少唯一的角色目录标记，请先核对仓库");
  return current.slice(0,a+start.length) + "\n" + table + "\n" + current.slice(b);
}

function main() {
  const root = fileURLToPath(new URL("../",import.meta.url));
  const cards = new Map(), check = process.argv.includes("--check");
  function visit(dir) {
    for (const item of readdirSync(dir,{withFileTypes:true})) {
      const file = join(dir,item.name);
      if (item.isDirectory()) visit(file);
      else if (item.isFile() && /\.json$/i.test(item.name))
        cards.set(relative(root,file).split(sep).join("/"),readFileSync(file));
    }
  }
  visit(join(root,"cards"));
  const {files,table,count} = buildLibrary(cards);
  files.set("README.md",updateReadme(readFileSync(join(root,"README.md"),"utf8"),table));
  for (const [name,body] of files) {
    const file = join(root,name);
    if (check) {
      if (readFileSync(file,"utf8").replace(/\r\n/g,"\n") !== body.replace(/\r\n/g,"\n")) throw Error("请重新生成 " + name);
    } else {
      mkdirSync(dirname(file),{ recursive:true });
      writeFileSync(file,body,"utf8");
    }
  }
  console.log((check ? "Verified " : "Built ") + count + " cards, including the README catalog.");
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
