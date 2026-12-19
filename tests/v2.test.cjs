'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { endpoints, boundKey, loadModels } = require('../lib/ai.cjs');
const { Provider } = require('../lib/provider.cjs');
const { rankSectors } = require('../lib/sectors.cjs');
const M = require('../desktop/migrate.cjs');
const { defaults } = require('../desktop/store.cjs');
test('AI base, /v1, trailing slash and full completions normalize consistently', () => {
  for (const url of ['https://models.example','https://models.example/','https://models.example/v1','https://models.example/v1/','https://models.example/v1/chat/completions']) {
    assert.deepEqual(endpoints(url), { base:'https://models.example/v1', chat:'https://models.example/v1/chat/completions',models:'https://models.example/v1/models' });
  }
  assert.equal(endpoints('https://models.example/tenant/chat/completions').models,'https://models.example/tenant/models');
  for (const url of ['http://localhost/v1','https://a:b@models.example','https://models.example?a=1','https://fuyao.aicubes.cn/v1']) assert.throws(() => endpoints(url));
});
test('stored AI key cannot move host or tenant or bind legacy address without explicit confirmation', () => {
  const input = 'https://models.example/v1', savedKey = 'TEST_ONLY';
  assert.throws(() => boundKey({ input,savedKey }));
  assert.throws(() => boundKey({ input,savedKey,savedBase:'https://other.example/v1' }));
  assert.throws(() => boundKey({ input:'https://models.example/tenant',savedKey,savedBase:'https://models.example/v1' }));
  assert.equal(boundKey({ input,savedKey,confirmBinding:true }).key,savedKey);
  assert.equal(boundKey({ input,key:'NEW_TEST',savedKey,savedBase:'https://other.example/v1' }).key,'NEW_TEST');
});
test('models GET works before model entry, redirects refused, errors visible without server echo', async () => {
  const config = boundKey({ input:'https://models.example/v1',key:'TEST_ONLY' });
  const transport = async (url, opts) => { assert.equal(url,config.models); assert.equal(opts.method,'GET'); assert.equal(opts.redirect,'error'); assert.equal(opts.headers.Authorization,'Bearer TEST_ONLY'); return { ok:true,json:async()=>({ data:[{id:'z'},{id:'a'},{id:'a'},{}] }) }; };
  assert.deepEqual((await loadModels(config,transport)).models,['a','z']);
  await assert.rejects(loadModels(config,async()=>({ok:false,status:401})),/HTTP 401/);
  await assert.rejects(loadModels(config,async()=>{throw Error('TEST_ONLY');}), e => !e.message.includes('TEST_ONLY') && e.message.includes('重定向'));
  await assert.rejects(loadModels(config,async()=>({ok:true,json:async()=>({data:[]})})),/空模型列表/);
});
test('sector rank batches explicit thscodes and sorts percentage points without scaling or reason groups',async()=>{
  const calls=[];
  const provider={ usage:{requests:0,budget:500},blockUntil:0,request:async(kind,params)=>{
    calls.push({kind,params});
    if(kind==='catalog')return {item:Array.from({length:163},(_,i)=>({thscode:(880000+i)+'.TI',name:'板块'+i}))};
    assert.ok(params.thscodes);return {timestamp:123,item:params.thscodes.split(',').map((thscode,i)=>({thscode,price_change_ratio_pct:i-10,last_price:100}))};
  }};
  const r=await rankSectors(provider,'industry');
  assert.equal(r.covered,163);assert.equal(r.total,163);assert.equal(r.complete,true);assert.equal(r.item[0].price_change_ratio_pct,69);
  assert.deepEqual(calls.filter(x=>x.kind==='indexSnapshot').map(x=>x.params.thscodes.split(',').length),[80,80,3]);
});
test('partial sector failures retain only this refresh coverage and mark incomplete',async()=>{
  let n=0;const p={usage:{requests:0,budget:500},blockUntil:0,request:async(k,p)=>{if(k==='catalog')return {item:Array.from({length:81},(_,i)=>({thscode:(880000+i)+'.TI',name:'板块'+i}))};if(++n===2)throw Error('TEST FAILURE');return {timestamp:123,item:[{thscode:'880000.TI',price_change_ratio_pct:2}]};}};
  const r=await rankSectors(p,'cn_concept',{ item:[{thscode:'old'}] });assert.equal(r.covered,1);assert.equal(r.complete,false);assert.equal(r.errors.length,1);assert.equal(r.item[0].price_change_ratio_pct,2);
});
test('provider deduplicates, caches, enforces explicit index codes and local request budget',async()=>{
  let count=0;const p=new Provider(()=> 'TEST_ONLY',async()=>{count++;return {ok:true,json:async()=>({code:0,data:{item:[]}})};});
  const rows=await Promise.all([p.request('hot',{period:'day'}),p.request('hot',{period:'day'})]);assert.equal(count,1);assert.equal(rows.length,2);
  await p.request('hot',{period:'day'});assert.equal(count,1);assert.equal(p.usage.hits,1);
  await assert.rejects(p.request('indexSnapshot',{}),/thscodes/);p.usage.budget=1;await assert.rejects(p.request('members',{thscode:'880001.TI'}),/预算/);assert.equal(count,1);
});
test('local import copies only compatible state and opaque encrypted bytes, refuses overwrite, never alters old files',()=>{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wole-stock-migrate-'));
  try {
    const old=path.join(root,'old'),dest=path.join(root,'new');fs.mkdirSync(old);fs.mkdirSync(dest);
    const state=defaults();state.watchlist=[{thscode:'600519.SH',name:'TEST_ONLY'}];state.ai={url:'',model:''};
    const raw=JSON.stringify(state);fs.writeFileSync(path.join(old,'workspace.json'),raw);fs.writeFileSync(path.join(old,'secrets.bin'),Buffer.from([1,2,3,4]));fs.writeFileSync(path.join(old,'IGNORE.txt'),'TEST_ONLY');
    let checked=false;const imported=M.importLocal(old,dest,defaults(),bytes=>{checked=true;assert.deepEqual(bytes,Buffer.from([1,2,3,4]));});
    assert.ok(checked);assert.equal(imported.watchlist.length,1);assert.deepEqual(fs.readdirSync(dest).sort(),['secrets.bin','workspace.json']);assert.equal(fs.readFileSync(path.join(old,'workspace.json'),'utf8'),raw);
    assert.throws(()=>M.importLocal(old,dest,defaults(),()=>{}),/拒绝/);assert.equal(M.isEmpty(imported),false);
    const no=path.join(root,'invalid');fs.mkdirSync(no);assert.throws(()=>M.importLocal(old,no,defaults(),()=>{throw Error('DECRYPT_FAIL');}),/DECRYPT_FAIL/);assert.deepEqual(fs.readdirSync(no),[]);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
