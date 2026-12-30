// Local gallery metadata. No Git paths, images or monster fields depend on these labels.
import { readFileSync,writeFileSync,existsSync,renameSync,mkdirSync } from "node:fs";
import { posix,join } from "node:path";

const norm=v=>v.normalize("NFKC").toLowerCase().trim();
const flat=v=>norm(v).replace(/[ _.-]/g,"");
const library=new Map();
const known={
  "边狱公司":["Limbus Company","LimbusCompany"],
  "废墟图书馆":["Library of Ruina","LibraryOfRuina"],
  "脑叶公司":["Lobotomy Corporation","LobotomyCorp","Ordeals"],
  "明日方舟":["Arknights"],
  "鬼泣":["Devil May Cry","DMC"],
  "Fate":["FATE","TYPE-MOON","型月"],
  "D&D":["DND","Dungeons and Dragons","龙与地下城"],
  "迷宫饭":["Delicious in Dungeon","Dungeon Meshi"],
  "咒术回战":["Jujutsu Kaisen"],"葬送的芙莉莲":["Frieren"],"Overlord":["Overlord"]
};
export const works=Object.keys(known);
for (const [name,aliases] of Object.entries(known))for(const a of [name,...aliases])library.set(flat(a),name);
const parents=new Set(["projectmoon","手动配图","official","original","tokens","token","portrait","portraits","棋子","棋子图","立绘","立绘图","token图","tokens图","portrait图","portraits图","原画","原画图"]);
const phases={"dawn":"黎明考验","noon":"正午考验","dusk":"黄昏考验","midnight":"午夜考验","white":"白色考验"};
const workIndex=new Map();
function register(work,actor,entries) {
  for(const [file,note] of Object.entries(entries)) workIndex.set(work+"\0"+file,{actor,variant:note});
}
register("边狱公司","老堂吉诃德",{"old-don-quixote":"","old-quixote":""});
register("边狱公司","维吉里乌斯",{"vergilius":"","vergilius-ego-redgaze":"赤色凝视 E.G.O"});
register("废墟图书馆","罗兰",{"roland":"","roland-black-silence":"漆黑噤默"});
register("明日方舟","霜星",{"frostnova":"","frostnova-winters-scar":"冬痕"});
register("明日方舟","爱国者",{"patriot":"","patriot-marching-stance":"行军姿态","patriot-ruination-stance":"毁灭姿态"});
register("鬼泣","但丁",{"dante":"","dante-sdt":"真魔人"});
register("鬼泣","维吉尔",{"vergil":"","vergil-sdt":"真魔人"});
register("Fate","阿尔托莉雅",{"altria-pendragon":"","artoria-pendragon":""});
register("Fate","库·丘林",{"cu-chulainn":""});
register("Fate","吉尔伽美什",{"gilgamesh":""});
register("D&D","布伦戈·“咬斧者”",{"brughor":""});
register("D&D","甘德伦·寻岩者",{"gundren-rockseeker":""});
register("D&D","格罗尔王",{"king-grol":"克拉莫之主"});
register("脑叶公司","天启鸟",{"apocalypse-bird-left-hand":"左手","apocalypse-bird-right-hand":"右手","bigeye":"巨目","longarm":"长臂","smallbeak":"小喙","smallpeak":"小喙"});
register("脑叶公司","疑问",{"doubt":"绿色的黎明"});
register("脑叶公司","开始欢呼吧！",{"cheers-for-the-beginning":"血色的黎明"});
register("脑叶公司","新鲜的食物",{"the-perfect-food":"琥珀色的黎明"});
register("脑叶公司","理解的果实",{"fruit-of-understanding":"紫罗兰的黎明"});
register("脑叶公司","赐予我们爱",{"grant-us-love":""});
register("脑叶公司","理解的过程",{"process-of-understandin":"","process-of-understanding":""});
register("脑叶公司","唾沫大合唱",{"the-harmony-of-skin":""});
register("脑叶公司","清道夫",{"the-sweeper":"","the-sweeper-b":"B","the-sweeper-a":"A","the-sweeper-c":"C","the-sweepers":"群像"});
register("脑叶公司","食物链",{"the-food-chain":""});
register("脑叶公司","巅峰之战",{"the-struggle-at-the-climax":""});
register("脑叶公司","绿色黄昏",{"where-to-reach-structure":"","whereto-reach-structure":""});
register("脑叶公司","终末螺旋",{"helix-of-the-end":""});
register("脑叶公司","永恒的盛宴",{"the-eternal-meal":""});
register("脑叶公司","神明的妄想",{"the-god-delusion-red":"红","the-god-delusion-white":"白","the-god-delusion-black":"黑","the-god-delusion-pale":"苍白"});
register("脑叶公司","收尾人",{"fixer":"群像","the-black-fixer":"黑","the-white-fixer":"白","the-red-fixer":"红","the-pale-fixer":"苍白"});
register("脑叶公司","爪牙",{"the-claw":""});

// The same local assets can have one name on a card and another in the source image.
const synonyms=new Map([
  ["老堂吉诃德","老唐 老堂 老唐吉诃德 唐吉诃德 Don Quixote old Quixote"],
  ["新鲜的食物","完美的食物"],["维吉里乌斯","维吉里尤斯 红色视线 红凝视"],
  ["罗兰","罗朗"],["阿尔托莉雅","阿尔托利亚 Artoria"]
]);
const categoryFile="图片分类.json";
const cleanFile=target=>posix.parse(target).name.replace(/-[0-9a-f]{12}$/i,"")
  .replace(/(?:[._ -]+(?:token|棋子|头像)(?:[._ -]*\d{2,4}(?:x\d{2,4})?)?)$/i,"").replace(/[- ._]+$/,"");
const fileSlug=target=>norm(cleanFile(target)).replace(/[._ -]+/g,"-");
const getWork=entry=>library.get(flat(entry));
function field(value,maxLength=65) {
  const result=String(value??"").trim();
  if(result.length>maxLength || /[\u0000-\u001f]/.test(result))throw Error("请缩短分类名并去掉换行符。");
  return result;
}
function friendly(name) {
  return name.replace(/[-_]+/g," ").replace(/\s+/g," ").trim();
}
export function autoLabels(target) {
  const dirs=target.split("/").slice(1,-1),slug=fileSlug(target);
  let work="",section="",actor="",variant="",start=-1;
  for(const [i,part] of dirs.entries()) {
    const name=getWork(part);
    if(name&&(!work||flat(part)!=="ordeals")) { work=name;start=i; }
  }
  if(!work) {
    const i=dirs.findIndex(part=>!parents.has(flat(part)));
    if(i>=0){work=dirs[i];start=i;}
  }
  if(!work)work="待分类";
  if(work==="脑叶公司")for(const part of dirs){
    const phase=phases[flat(part)];
    if(typeof phase==="string") section=phase;
  }
  const info=workIndex.get(work+"\0"+slug);
  if(info) ({actor,variant}=info);
  else {
    const extra=dirs.slice(start+1).filter(p=>!parents.has(flat(p))&&!getWork(p)&&!Object.hasOwn(phases,flat(p)));
    if(extra.length) {
      actor=extra.at(-1);
      const name=friendly(cleanFile(target));
      if(flat(actor)!==flat(name))variant=name;
    } else if(work!=="待分类")actor=friendly(cleanFile(target));
  }
  const title=[actor,variant].filter(Boolean).join(" · ") || cleanFile(target);
  return {work,section,actor,variant,title};
}
export function readLabels(dir) {
  const file=join(dir,categoryFile);
  if(!existsSync(file))return new Map();
  const doc=JSON.parse(readFileSync(file,"utf8"));
  if(doc.version!==1||!Array.isArray(doc.items))throw Error("本地图片分类记录格式不正确。");
  return new Map(doc.items.map(x=>[norm(x.target),x]));
}
export function labelsOf(target,custom) {
  const inferred=autoLabels(target), own=custom.get(norm(target));
  const aliases=[synonyms.get(inferred.actor),friendly(cleanFile(target)),...(Object.hasOwn(known,inferred.work)?known[inferred.work]:[])].filter(Boolean).join(" ");
  if(!own)return {...inferred,aliases,custom:false};
  const {work,actor,variant,section}=own;
  return {work,actor,variant,section,title:[actor,variant].filter(Boolean).join(" · ")||cleanFile(target),aliases:[aliases,synonyms.get(actor)].filter(Boolean).join(" "),custom:true};
}
export function labelFields(op) {
  const label=field(op.work),work=getWork(label)||label;
  if(!work)throw Error("请填写作品名，或选择「待分类」。");
  return {work,actor:field(op.actor),variant:field(op.variant),section:field(op.section)};
}
export function updateLabel(dir,target,op) {
  const items=readLabels(dir),key=norm(target);
  if(op.reset===true)items.delete(key);
  else items.set(key,{target,...labelFields(op)});
  mkdirSync(dir,{recursive:true});
  const file=join(dir,categoryFile);
  writeFileSync(file+".new",JSON.stringify({version:1,items:[...items.values()]},null,2)+"\n",{flush:true});
  renameSync(file+".new",file);
}
