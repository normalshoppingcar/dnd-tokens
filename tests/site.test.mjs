import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { combine, fetchCards, fraction, identity, select, tokenURL, roll } from '../site/data.js';

const read = async path => JSON.parse(await readFile(new URL('../'+path,import.meta.url),'utf8'));
const root='https://example.github.io/some-fork/';
const raw='https://raw.githubusercontent.com/example/some-fork/main';

test('all published records resolve by source and English name',async ()=>{
  const [records,index]=await Promise.all([fetchCards(read),read('search/index.json')]);
  assert.ok(records.length);
  assert.equal(records.length,index.x.length);
  for(const r of records) {
    assert.ok(r.indexed,r.key);
    assert.equal(decodeURIComponent(encodeURIComponent(r.key)),r.key);
    assert.ok(select(records,{query:r.m.ENG_name}).includes(r));
    assert.ok(select(records,{query:r.m.name}).includes(r));
  }
});
test('index numbers can change and names can repeat across sources',()=>{
  const rows=[{s:42,n:'FOX',cn:'赤狐'},{s:55,n:'FOX',cn:'雪狐'}];
  const a={name:'Fox',ENG_name:'Fox',source:'A',cr:'1/2',type:'野兽',action:[{name:'扑击 {@recharge 5}',entries:['{@actsave str}{@dc 14}']} ]};
  const b={...a,source:'B',cr:{cr:'1'},action:[]};
  const records=combine({x:rows,m:{s:{A:42,B:55}}},[b,a]);
  assert.equal(select(records,{query:'赤狐'})[0].m,a);
  assert.equal(select(records,{query:'雪狐'})[0].m,b);
  assert.equal(identity('A','Fox'),identity('a','FOX'));
  assert.throws(()=>combine({x:rows,m:{s:{A:42}}},[a,a]),/Duplicate/);
  assert.deepEqual(select(records,{query:'CR 1/2'}).map(x=>x.m),[a]);
  assert.deepEqual(select(records,{query:'CR 1'}).map(x=>x.m),[b]);
  assert.equal(select(records,{query:'foX 充能 力量豁免'})[0].m,a);
  assert.equal(select(records,{favorites:new Set([identity('B','Fox')]),cr:'1/2'}).length,0);
  assert.equal(select(records,{order:'low'})[0].m,a);
  assert.equal(fraction('1/8'),0.125);
});
test('untrusted manifests cannot fetch other sites or directories',async()=>{
  for(const path of ['../cards.json','https://example.com/records.json','./abc.json','%2e%2e/data.json']){
    await assert.rejects(fetchCards(p=>p.startsWith('data/')?{source:path}:{}),/Invalid bestiary path/);
  }
});
test('local images respect the project path and exports retain their raw URL',()=>{
  const m={tokenHref:{url:raw+'/tokens/test file.png'}};
  assert.equal(tokenURL(m,root,raw),root+'tokens/test%20file.png');
  assert.equal(m.tokenHref.url,raw+'/tokens/test file.png');
  for(const url of ['javascript:alert(1)','data:text/html,hi','http://other.example/token.png','https://user@example.org/img']){
    assert.equal(tokenURL({tokenUrl:url},root,raw),'');
  }
});
test('rolls support unmodified dice, recharge, modifiers and bounded input',()=>{
  assert.deepEqual(roll('1d6',()=>0.5),{faces:[4],total:4,extra:0});
  assert.equal(roll('24d12',()=>0).total,24);
  assert.equal(roll('2d6 + 4',()=>0.999).total,16);
  assert.equal(roll('1d20-1',()=>0).total,0);
  for(const expr of ['-1d2','0d6','10000d20','eval(1)','2d0'])assert.equal(roll(expr),null);
});
