// Static OBR data. The numeric search IDs change whenever a library is rebuilt.
const norm = x => String(x ?? '').trim().toLowerCase().normalize('NFC');
export const identity = (source, name) => norm(source) + '::' + norm(name);
export const fold = value => norm(value).normalize('NFKD')
  .replace(/[\p{M}\p{P}\p{Z}\s]/gu, '');
export const strings = x => Array.isArray(x) ? x.map(strings).join(' ')
  : x && typeof x === 'object' ? strings(Object.values(x)) : String(x ?? '');
export const pretty = x => !x ? '' : Array.isArray(x) ? x.map(pretty).filter(Boolean).join('、')
  : typeof x !== 'object' ? String(x) : x.name || x.special || x.type || pretty(x.resist || x.immune || x.vulnerable || x.conditionImmune) + (x.note || '');
export const crLabel = m => String(m.cr?.cr ?? m.cr ?? '—');
export function fraction(c) {
  const [a,b=1] = String(c).split('/').map(Number);
  return b > 0 && Number.isFinite(a) ? a/b : -1;
}
export const family = m => pretty(m.type).split(/[（(]/)[0].trim();
export const types={类人生物:'Humanoid',天界生物:'Celestial',构装生物:'Construct',龙类:'Dragon',不死生物:'Undead',野兽:'Beast',邪魔:'Fiend',妖精:'Fey',巨人:'Giant',元素生物:'Elemental',植物:'Plant',软泥怪:'Ooze',怪兽:'Monstrosity',异怪:'Aberration'};
function searchText(value){
  return strings(value).replace(/\{@recharge[^}]*\}/gi,'充能 recharge')
    .replace(/\{@actsave (\w+)\}/gi,(_,k)=>({str:'力量',dex:'敏捷',con:'体质',int:'智力',wis:'感知',cha:'魅力'}[k]||k)+'豁免');
}
export const mod = n => Math.floor((Number(n ?? 10)-10)/2);
export const signed = n => Number(n) >= 0 ? '+' + Number(n) : String(n);
export function combine(search, monsters) {
  if (!Array.isArray(search?.x) || !search?.m?.s) throw Error('Invalid search index');
  const sourceById = new Map(Object.entries(search.m.s).map(([k,v])=>[String(v),k]));
  const index = new Map(search.x.map(x=>[identity(sourceById.get(String(x.s)),x.n),x]));
  const seen = new Set();
  return monsters.map(m => {
    const key = identity(m.source,m.ENG_name || m.name);
    if (seen.has(key)) throw Error('Duplicate identity: '+key);
    seen.add(key);
    const hit = index.get(key);
    const type = family(m), cr = crLabel(m);
    const terms = [hit?.cn,hit?.n,m.name,m.ENG_name,m.source,m.alignment,pretty(m.type),
      types[type],...Object.keys(m.skill||{}), ...['trait','action','bonus','reaction','legendary','legendaryHeader','fluff','senses','languages','resist','immune','conditionImmune'].map(k=>searchText(m[k]))];
    return {key,m,cr,type,number:fraction(cr),terms:fold(terms.join(' ')),indexed:!!hit};
  });
}
export async function fetchCards(read) {
  const [search,manifest] = await Promise.all([read('search/index.json'),read('data/bestiary/index.json')]);
  const files = Object.entries(manifest);
  if (!files.length) throw Error('No bestiary files');
  const chunks = await Promise.all(files.map(async ([code,file])=>{
    if (typeof file !== 'string' || !/^[\p{L}\p{N}_.-]+\.json$/u.test(file)) throw Error('Invalid bestiary path');
    const doc = await read('data/bestiary/'+encodeURIComponent(file));
    if (!Array.isArray(doc.monster)) throw Error('Invalid monster array');
    return doc.monster.map(m=>m.source ? m : {...m,source:code});
  }));
  return combine(search,chunks.flat());
}
export function select(records, {query='',type='',cr='',order='high',favorites=null}) {
  const rating = query.match(/\bcr\s*(\d+(?:\/\d+)?)\b/i);
  const keys = query.replace(rating?.[0]||'',' ').trim().split(/\s+/).map(fold).filter(Boolean);
  return records.filter(r =>
    (!rating || r.cr===rating[1]) &&
    (!favorites || favorites.has(r.key)) && (!type || r.type === type) && (!cr || r.cr === cr)
      && keys.every(k=>r.terms.includes(k)))
    .sort((a,b)=>(order==='az'?0:(a.number-b.number)*(order==='high'?-1:1)) ||
      (a.m.ENG_name||a.key).localeCompare(b.m.ENG_name||b.key, 'en'));
}
// Use the Pages copy for this library. Keep original URLs in OBR downloads.
export function tokenURL(m,root,raw) {
  const url=m.tokenHref?.url || m.tokenUrl;
  if (typeof url !== 'string' || !url) return '';
  try {
    const target = new URL(url,root);
    if (target.username || target.password) return '';
    if (target.href.startsWith(raw+'/tokens/')) return new URL(target.href.slice(raw.length+1),root).href;
    if (target.protocol==='https:' || (target.origin===new URL(root).origin && target.protocol==='http:')) return target.href;
  } catch {}
  return '';
}
export function roll(expression,random=Math.random) {
  const parts = expression.replace(/\s/g,'').match(/^(\d{1,3})d(\d{1,5})([+-]\d{1,5})?$/i);
  if (!parts) return null;
  const [,count,sides] = parts.map(Number);
  const extra = Number(parts[3]||0);
  if (!count || count>200 || !sides) return null;
  const faces=Array.from({length:count},()=>Math.floor(random()*sides)+1);
  return {total:faces.reduce((sum,f)=>sum+f,extra),faces,extra};
}
