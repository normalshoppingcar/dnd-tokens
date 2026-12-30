import {types as baseTypes, fetchCards, fraction, select, pretty, mod, signed, roll, tokenURL} from './data.js';

const ROOT=new URL('./',document.baseURI).href;
const hosted=location.hostname.match(/^([a-z\d-]+)\.github\.io$/i);
const slug=location.pathname.split('/')[1];
const REPO=hosted&&/^[\w.-]+$/.test(slug)?hosted[1]+'/'+slug:'normalshoppingcar/dnd-tokens';
const RAW='https://raw.githubusercontent.com/'+REPO+'/main';
const PAGE='Shopping Cart\'s Bestiary';
const $=id=>document.getElementById(id);
const el=(tag,cls,...children)=>{
  const n=document.createElement(tag);
  n.className=cls;
  n.append(...children);
  return n;
};
const span=(...args)=>el('span',...args);
const paths={
  github:'M12 1.6a10.45 10.45 0 0 0-3.3 20.37c.53.08.71-.23.71-.51v-2c-2.91.64-3.52-1.22-3.52-1.22-.47-1.2-1.16-1.52-1.16-1.52-.95-.65.07-.64.07-.64 1.05.07 1.61 1.08 1.61 1.08.93 1.61 2.45 1.14 3.05.87.1-.67.37-1.13.67-1.39-2.33-.26-4.77-1.16-4.77-5.17 0-1.14.41-2.08 1.08-2.81-.11-.26-.47-1.33.1-2.77 0 0 .88-.28 2.88 1.07a10.25 10.25 0 0 1 5.25 0c1.99-1.35 2.87-1.07 2.87-1.07.58 1.44.21 2.51.1 2.77.68.73 1.09 1.67 1.09 2.81 0 4.01-2.45 4.9-4.78 5.16.37.32.71.96.71 1.94v2.89c0 .28.19.6.72.51A10.45 10.45 0 0 0 12 1.6Z',
  link:'M9 15l6-6m-5-2 2.5-2.5a5 5 0 0 1 7 7L17 14m-3 3-2.5 2.5a5 5 0 0 1-7-7L7 10',
  globe:'M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  search:'M17 10.5a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0ZM15.5 15.5 21 21',
  book:'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2Zm0 0v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1',
  star:'m12 2 3.05 6.44L22 9.5l-5 4.96 1.18 7.04L12 18.18 5.82 21.5 7 14.46 2 9.5l6.95-1.06Z',
  sort:'M7 4v16m-4-4 4 4 4-4m1-11h9m-9 5h6m-6 5h3',
  up:'M7 20V4M3 8l4-4 4 4m1 11h9m-9-5h6m-6-5h3',
  az:'M16 4v16m-4-4 4 4 4-4M3 10l3-7 3 7M4.5 7.5h3M3 14h6l-6 7h6',
  save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  print:'M6 9V3h12v6m-12 8H2V9h20v8h-4M6 14h12v7H6zm12-2h.5',
  shield:'M12 2 3.7 5v6c0 5 3 8.7 8.3 11 5.3-2.3 8.3-6 8.3-11V5L12 2Zm0 4v12',
  heart:'M12 21 3.7 12.6C-2 5.2 7 0 12 6.6 17 0 26 5.2 20.3 12.6Z',
  bolt:'M14 2 4 14h7l-1 8 10-12h-7Z',
  speed:'M3 18c3-6 7-5 9-10l2-5 6 3-2 6 3 5-2 3H4Zm9-10 4 2m-6 1 4 2m-8 2 4 2',
  die:'m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 0v4L3 7l3 9 6 6 6-6 3-9-9-1-6 10h12L12 6',
  close:'m6 6 12 12M6 18 18 6',
  external:'M6 18 18 6M6 6h12v12', back:'m14 5-7 7 7 7'
};
function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class','i '+name);
  p.setAttribute('d',paths[name]);s.append(p);return s;
}
function label(node,txt){node.title=txt;node.setAttribute('aria-label',txt);return node}
function button(cls,txt,handler,...content){
  const btn=label(el('button',cls,...content),txt);
  btn.type='button';btn.addEventListener('click',handler);return btn;
}
function get(key,fallback){try{return JSON.parse(localStorage.getItem('scb:'+key)??'null')??fallback}catch{return fallback}}
function save(key,value){try{localStorage.setItem('scb:'+key,JSON.stringify(value))}catch{}}
let english=get('en',false), mode='high', onlyFav=false, cards=[], shown=[], active=null;
const favorites=new Set([get('stars',[])].flat().filter(x=>typeof x==='string'));
const t=(zh,en)=>english?en:zh;
const languages={str:['力量','STR'],dex:['敏捷','DEX'],con:['体质','CON'],int:['智力','INT'],wis:['感知','WIS'],cha:['魅力','CHA']};
const skills={acrobatics:'杂技','animal handling':'驯兽',arcana:'奥秘',athletics:'运动',deception:'欺瞒',history:'历史',insight:'洞悉',intimidation:'威吓',investigation:'调查',medicine:'医药',nature:'自然',perception:'察觉',performance:'表演',persuasion:'游说',religion:'宗教','sleight of hand':'巧手',stealth:'隐匿',survival:'求生'};
const sizes={T:['超小型','Tiny'],S:['小型','Small'],M:['中型','Medium'],L:['大型','Large'],H:['巨型','Huge'],G:['超巨型','Gargantuan']};
const speedNames={walk:['步行','Walk'],climb:['攀爬','Climb'],swim:['游泳','Swim'],burrow:['掘穴','Burrow'],fly:['飞行','Fly']};
const typeText=x=>english && Object.hasOwn(baseTypes,x) ? baseTypes[x]:x;
let dismiss;
function toast(...content) {
  clearTimeout(dismiss);
  $('toast').replaceChildren(...content);$('toast').hidden=false;
  dismiss=setTimeout(()=>$('toast').hidden=true,4200);
}
function modal(...elements){
  const close=button('plain',t('关闭','Close'),()=>$('modal').close(),icon('close'));
  $('modal-content').replaceChildren(close,...elements);
  if(!$('modal').open)$('modal').showModal();
}
$('modal').onclick=e=>{if(e.target===$('modal'))$('modal').close()};
async function copy(value,message){
  try{await navigator.clipboard.writeText(value);toast(message)}
  catch{const input=el('input','manual');input.readOnly=true;input.value=value;modal(el('h2','',t('复制链接','Copy link')),input);input.select()}
}
function die(expr,caption,context) {
  if(!/^\d{1,3}d\d{1,5}([+-]\d{1,5})?$/i.test(expr))return caption;
  return button('dice',t('投掷 ','Roll ')+expr,()=>{
    const result=roll(expr);
    if(!result)return;
    const detail=result.faces.join(' + ')+(result.extra?' '+signed(result.extra):'');
    toast(icon('die'),span('outcome',el('strong','',context+' · '+expr),span('',detail)),el('b','result',String(result.total)));
  },caption);
}
const tags={h:'命中',actsavefail:'失败',actsavesuccess:'成功',acttrigger:'触发',actresponse:'响应'};
function rich(input,context) {
  const out=document.createDocumentFragment();
  const chunks=String(input).split(/(\{@[^{}]+\}|\*[^*\n]+\*)/g);
  for(const part of chunks) {
    if(part.startsWith('*')&&part.endsWith('*')){out.append(el('strong','rule',part.slice(1,-1)));continue}
    if(!part.startsWith('{@')){out.append(part);continue}
    const [kind,...args]=part.slice(2,-1).split(/\s+/);
    const tag=kind.toLowerCase(),fields=args.join(' ').split('|'),val=fields[0];
    if(Object.hasOwn(tags,tag)){out.append(el('strong','label',tags[tag]+' '));continue}
    if(tag==='actsave'){out.append(el('strong','label',(languages[val]?.[0]||val)+'豁免 '));continue}
    if(tag==='dc'){out.append(el('b','dc','DC '+val));continue}
    if(tag==='hit'){out.append(die('1d20'+signed(val),signed(val),context));continue}
    if(tag==='recharge'){out.append(die('1d6','（充能 '+(Number(val||6)<6?val+'–6':'6')+'）',context));continue}
    if(['dice','damage','d20'].includes(tag)){
      out.append(die(val.replace(/\s/g,''),fields[1]||val,context));continue
    }
    out.append(fields[2]||val);
  }
  return out;
}
function entries(node,items,ctx) {
  for(const item of [items].flat()) {
    if(item==null)continue;
    if(typeof item==='string')node.append(el('p','',rich(item,ctx)));
    else if(typeof item==='object'){
      const group=el('div','entry');
      if(item.name)group.append(el('h4','',rich(item.name,ctx)));
      entries(group,item.entries||item.items||item.entry||item.text||[],item.name||ctx);
      node.append(group);
    }
  }
}
function portrait(m,cls) {
  const img=el('img',''),holder=span('portrait '+cls,icon('die'));
  const src=tokenURL(m,ROOT,RAW);
  if(src){
    img.alt='';img.referrerPolicy='no-referrer';
    img.loading=cls==='mini'?'lazy':'eager';
    img.onload=()=>holder.classList.add('loaded');
    img.onerror=()=>img.remove(); img.src=src;holder.append(img);
  }
  return holder;
}

function attribs(m) {
  const sheet=el('div','abilities');
  const group=(title,...items)=>el('div','attribute',span('attr-label',title),...items.map(v=>typeof v==='string'?span('',v):v));
  sheet.append(group(t('属性','Ability'),t('数值','Score'),t('调整','Mod'),t('豁免','Save')));
  for(const [k,title] of Object.entries(languages)){
    const score=m[k]??10, adj=signed(mod(score)),sv=signed(m.save?.[k]??adj);
    sheet.append(group(t(...title),el('b','',String(score)),
      die('1d20'+adj,adj,t(...title)+t('检定',' check')),die('1d20'+sv,sv,t(...title)+t('豁免',' save'))));
  }
  return sheet;
}
function stats(m){
  const ac=[m.ac].flat()[0], hp=m.hp?.average??m.hp?.special??m.hp??'—', init=Number(m.initiative??mod(m.dex));
  const speed=Object.entries(m.speed||{}).filter(([k])=>Object.hasOwn(speedNames,k)).map(([k,v])=>
    (k==='walk'?'':t(...speedNames[k])+' ')+(v?.number??v)+t(' 尺',' ft')+(k==='fly'&&m.speed.canHover?t('（悬浮）',' (hover)'):''));
  const metric=(glyph,title,value,hint)=>el('div','metric',icon(glyph),el('div','',span('metric-title',title),el('div','number',value,hint?span('hint',hint):'')));
  return el('section','stats',
    metric('shield',t('护甲等级','Armor Class'),String(ac?.ac??ac?.special??ac??'—')),
    metric('heart',t('生命值','Hit Points'),String(hp),m.hp?.formula?die(m.hp.formula,m.hp.formula,t('生命值','HP')):''),
    metric('bolt',t('先攻','Initiative'),die('1d20'+signed(init),signed(init),t('先攻','Initiative')),'('+String(10+init)+')'),
    metric('speed',t('速度','Speed'),speed[0]||String(m.speed??'—'),speed.slice(1).join(', ')));
}
function metadata(m) {
  const node=el('dl','metadata');
  function line(title,value) {
    if(!value)return;
    node.append(el('dt','',title),el('dd','',value));
  }
  const checks=Object.entries(m.skill||{});
  if(checks.length){
    const frag=document.createDocumentFragment();
    checks.forEach(([k,v],i)=>{
      const name=t(skills[k]||k,k[0].toUpperCase()+k.slice(1));
      if(i)frag.append(t('，',', '));
      frag.append(name+' ',die('1d20'+signed(v),signed(v),name));
    });
    line(t('技能','Skills'),frag);
  }
  for(const [k,zh,en] of [['vulnerable','伤害易伤','Vulnerabilities'],['resist','伤害抗性','Resistances'],['immune','伤害免疫','Immunities'],['conditionImmune','状态免疫','Condition immunities'],['gear','装备','Gear']]){
    if(m[k]?.length)line(t(zh,en),rich(pretty(m[k]),zh));
  }
  const senses=[pretty(m.senses),m.passive!=null?t('被动察觉 ','Passive Perception ')+m.passive:''].filter(Boolean);
  line(t('感官','Senses'),senses.join(t('，',', ')));
  line(t('语言','Languages'),pretty(m.languages)||'—');
  return node;
}
function download(m) {
  const a=document.createElement('a');
  const blob=new Blob([JSON.stringify({monster:[m]},null,2)+'\n'],{type:'application/json'});
  const fileURL=URL.createObjectURL(blob);
  a.href=fileURL;a.download=(m.ENG_name||m.name).replace(/[\\/:*?"<>|]+/g,'-')+'.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(fileURL),30000);
}
function star(r) {
  const on=favorites.has(r.key),txt=on?t('取消收藏','Remove bookmark'):t('收藏','Bookmark');
  const btn=button('plain marked',txt,()=>{
    if(on)favorites.delete(r.key);else favorites.add(r.key);
    save('stars',[...favorites]);filter();
    $('card').querySelector('.marked')?.focus({preventScroll:true});
  },icon('star'));
  btn.setAttribute('aria-pressed',String(on));return btn;
}
function render(r) {
  const card=$('card'),m=r.m;card.replaceChildren();
  const title=english?m.ENG_name:m.name,other=english?m.name:m.ENG_name;
  document.title=(title||other)+' · '+PAGE;
  const src=tokenURL(m,ROOT,RAW);
  const pic=portrait(m,'big');
  const media=src?button('view-token',t('查看原图','View token'),()=>{
    const img=el('img','full');img.src=src;img.alt=title||other;img.referrerPolicy='no-referrer';
    const a=el('a','primary',icon('external'),t('打开棋子原图','Open original token'));
    a.href=src;a.target='_blank';a.rel='noreferrer noopener';modal(img,a);
  },pic):pic;
  const classification=pretty(m.type);
  const info=[t(...(sizes[[m.size].flat()[0]]||['','']))+(english?' ':'')+
    (english?classification.replace(r.type,typeText(r.type)):classification),pretty(m.alignment)].filter(Boolean);
  const head=el('div','identity',media,el('div','names',
    el('h2','',title||other),other&&other!==title?el('p','alias',other):'',el('p','taxonomy',info.join('  ·  '))),
    el('div','ribbon',span('','CR'),el('strong','',r.cr)));
  const share=button('plain',t('复制本卡链接','Copy card link'),()=>copy(location.href,t('本卡链接已复制','Card link copied')),icon('link'));
  const print=button('plain',t('打印数据卡','Print stat block'),()=>window.print(),icon('print'));
  const action=button('primary',t('下载 OBR Suite 单卡','Download an OBR Suite card'),()=>download(m),icon('save'),t('下载 JSON','Download JSON'));
  const bar=el('div','bar',el('span','source',icon('book'),m.source),el('div','actions',star(r),share,print,action));
  card.append(head,bar,stats(m),attribs(m),metadata(m));
  const blocks=[['trait','特性','Traits'],['action','动作','Actions'],['bonus','附赠动作','Bonus Actions'],['reaction','反应','Reactions'],['legendary','传奇动作','Legendary Actions'],['mythic','神话动作','Mythic Actions'],['fluff','轶闻','Lore']];
  for(const [k,zh,en] of blocks){
    const list=k==='fluff'?m.fluff?.entries:m[k];
    if(!list?.length)continue;
    const block=el('section','rules '+k,el('h3','',t(zh,en)));
    if(k==='legendary')entries(block,m.legendaryHeader||[],zh);
    entries(block,list,zh);card.append(block);
  }
  const back=button('return',t('返回图鉴','Back to list'),()=>$('catalog').scrollIntoView(),icon('back'),t('返回图鉴','Back to list'));
  card.append(back);
}
function syncURL(push=false){
  const u=new URL(location.href);
  u.hash=active ? encodeURIComponent(active.key) : '';
  if(u.href!==location.href)history[push?'pushState':'replaceState']({},'',u);
}
function fromURL(){
  try{return cards.find(r=>r.key===decodeURIComponent(location.hash.slice(1)))}catch{return null}
}
function displayList() {
  $('count').textContent=t('共 '+shown.length+' 个生物',shown.length+(shown.length===1?' creature':' creatures'));
  $('clear').hidden=!($('query').value||$('kind').value||$('challenge').value||onlyFav);
  $('favorites').setAttribute('aria-pressed',String(onlyFav));
  const scroll=$('list').scrollTop,left=$('list').scrollLeft;
  const rows=shown.map(r=>{
    const m=r.m, title=english?m.ENG_name:m.name;
    const row=button('row',title||m.name,()=>{
      active=r;syncURL(true);render(active);mark();
      const mobile=matchMedia('(max-width: 840px)').matches;
      if(mobile||$('card').getBoundingClientRect().top<0)$('card').scrollIntoView({block:'start'});
      if(mobile)$('card').focus({preventScroll:true});
    },portrait(m,'mini'),el('div','row-name',el('strong','',title||m.name),span('',typeText(r.type),favorites.has(r.key)?icon('star'):'')),
      span('rating','CR '+r.cr));
    row.dataset.key=r.key;
    return row;
  });
  $('list').replaceChildren(...rows);$('list').scrollTop=scroll;$('list').scrollLeft=left;mark();
}
function mark(){
  for(const el of $('list').children)el.setAttribute('aria-current',String(el.dataset.key===active?.key));
}
function filter(wanted,move=false) {
  shown=select(cards,{type:$('kind').value,cr:$('challenge').value,query:$('query').value,order:mode,favorites:onlyFav?favorites:null});
  active=[wanted,active,shown[0]].find(x=>x&&shown.includes(x));
  displayList();
  if(active)render(active);
  else{
    const empty=onlyFav&&!favorites.size;
    document.title=PAGE;
    $('card').replaceChildren(el('div','notice',icon(empty?'star':'search'),el('h2','',empty?t('还没有收藏','No bookmarks yet'):t('没有符合条件的生物','No matching creatures')),
      el('p','',empty?t('点击数据卡上的星形图标，将它收藏在这台设备上。','Mark a card with a star to save it on this device.'):t('试试其他名称，或清除筛选条件。','Try a different name or clear the filters.')),
      button('primary',t('显示全部','Show all'),()=>reset(),t('显示全部','Show all'))));
  }
  syncURL(move);
}
function reset(target) {
  $('kind').value='';$('challenge').value='';$('query').value='';
  onlyFav=false;filter(target);$('list').scrollTo(0,0);
}
function sortLabel(){
  const i=['high','low','az'].indexOf(mode);
  $('sort').replaceChildren(icon(['sort','up','az'][i]));
  label($('sort'),t(['挑战等级从高到低','挑战等级从低到高','英文名 A–Z'][i]+'，点击切换排序',['Descending CR','Ascending CR','A–Z'][i]+'. Click to change order'));
}
function refreshText() {
  $('github').href='https://github.com/'+REPO;
  document.documentElement.lang=t('zh-Hans','en');
  $('library').replaceChildren(icon('link'),t('复制 OBR 库地址','Copy OBR URL'));
  $('github').replaceChildren(icon('github'),'GitHub',icon('external'));
  $('language').replaceChildren(icon('globe'),t('English','中文'));
  $('catalog-heading').replaceChildren(icon('book'),t('生物图鉴','Creature Index'));
  $('favorites').replaceChildren(icon('star'),t('收藏','Saved'));
  label($('favorites'),t('仅显示收藏','Show bookmarks only'));
  $('query').placeholder=t('搜索中英文名或能力…','Search names or abilities…');
  $('query').setAttribute('aria-label',$('query').placeholder);
  $('magnify').replaceChildren(icon('search'));
  $('clear').textContent=t('清除筛选','Clear filters');
  const types=[...new Set(cards.map(r=>r.type))].filter(Boolean).sort();
  const crs=[...new Set(cards.map(r=>r.cr))].sort((a,b)=>fraction(a)-fraction(b));
  for(const [id,all,options,format] of [['kind',t('全部类型','All types'),types,typeText],['challenge',t('全部 CR','All CRs'),crs,c=>'CR '+c]]){
    const prev=$(id).value;
    $(id).replaceChildren(new Option(all,''),...options.map(k=>new Option(format(k),k)));
    $(id).value=prev;$(id).setAttribute('aria-label',all);
  }
  sortLabel();$('note').textContent=t('自制生物与 NPC · 点击骰式即可掷骰','Homebrew creatures & NPCs · Rules in Chinese · Click a dice expression to roll');
}
async function init(){
  refreshText();
  try {
    cards=await fetchCards(async path=>{
      const r=await fetch(new URL(path,ROOT),{cache:'no-cache'});
      if(!r.ok)throw Error(path+' · HTTP '+r.status);
      return r.json();
    });
    if(!cards.length)throw Error('No creatures');
    const requested=fromURL(),hasHash=location.hash.length>1;
    refreshText();filter(requested);
    if(hasHash&&!requested)toast(t('该角色已移除或改名。','That creature has been removed or renamed.'));
    if(requested&&matchMedia('(max-width: 840px)').matches)$('card').scrollIntoView();
  }catch(e){
    console.error(e);
    $('card').replaceChildren(el('div','notice',el('h2','',t('资料库加载失败','Library unavailable')),
      el('p','',t('请检查网络连接或图鉴索引。','Check your connection or the library index.')),
      button('primary','Reload',()=>location.reload(),t('重试','Retry'))));return;
  }
  for(const id of ['query','challenge','kind'])$(id).addEventListener('input',()=>{filter();$('list').scrollTo(0,0)});
  $('clear').onclick=()=>reset();
  $('favorites').onclick=()=>{onlyFav=!onlyFav;filter()};
  $('sort').onclick=()=>{mode=mode==='high'?'low':mode==='low'?'az':'high';sortLabel();filter();$('list').scrollTo(0,0)};
  $('language').onclick=()=>{english=!english;save('en',english);refreshText();filter()};
  window.addEventListener('popstate',()=>{const target=fromURL();reset(target);if(target)$('card').scrollIntoView()});
  document.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||$('modal').open||/INPUT|SELECT/.test(e.target.tagName))return;
    if(e.key==='/'){e.preventDefault();$('query').focus();$('query').select()}
  });
}
$('library').onclick=()=>copy(RAW,t('已复制 OBR Suite 基础 URL','OBR Suite base URL copied'));
init();
