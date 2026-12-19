'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const R=require('../lib/review.cjs'),{Provider,routes}=require('../lib/provider.cjs'),create=require('../desktop/review-actions.cjs'),{defaults}=require('../desktop/store.cjs');
const ts=(d,t='09:30')=>Date.parse(d+'T'+t+':00+08:00');
const date='2026-12-18',code='600519.SH';
const members=[{thscode:'881001.TI',name:'同名',item:[{thscode:code}],receivedAt:1},{thscode:'881002.TI',name:'同名',item:[{thscode:code}],receivedAt:2}];
test('dragon: real constituent intersection, same-name codes separate, reasons ignored, 3-day excluded, CNY exact',()=>{
 const row={thscode:code,name:'甲',range_days:1,net_value:125000000,limit_reason:'伪板块'};
 const a=R.dragonAggregate({[date]:{item:[row,{...row}, {...row,range_days:3,net_value:9e9}, {thscode:'000001.SZ',range_days:1,net_value:5e8,limit_reason:'同名'}]}},members);
 assert.equal(a.item.length,2);for(const r of a.item){assert.equal(r.net,125000000);assert.equal(r.stocks.length,1);}assert.equal(a.excluded.duplicate,1);assert.equal(a.excluded.multiDay,1);assert.equal(a.excluded.unclassified,1);
});
test('dragon: conflicting duplicate excluded, missing value not zero; daily sum reconciles stock contributions',()=>{
 const a=R.dragonAggregate({'2026-12-17':{item:[{thscode:code,range_days:1,net_value:100},{thscode:code,range_days:1,net_value:200}]},[date]:{item:[{thscode:code,range_days:1,net_value:-50},{thscode:'000001.SZ',range_days:1,net_value:null}]}},members);
 assert.equal(a.excluded.conflict,1);assert.equal(a.excluded.missing,1);assert.equal(a.item[0].net,-50);assert.equal(a.item[0].stocks.reduce((s,v)=>s+v.net,0),a.item[0].points.at(-1).net);
});
test('CSV: UTF8 Chinese, tab/semicolon, combined datetime, raw code and lot conversion',()=>{
 const a=R.importMinutes('证券代码;日期时间;收盘价;成交量(手);成交额(元);昨收价\n600519;2026/12/18 09:30;1500;2;300000;1490',code,date,'lots');assert.equal(a[0].volume,200);assert.equal(a[0].date_ms,ts(date));
 const b=R.importMinutes('代码\t日期\t时间\t价格\t成交量\n600519.SH\t20261218\t13:00\t1501\t100',code,date);assert.equal(b[0].close_price,1501);
});
test('CSV: close-session endpoints 11:30 and 15:00 accepted; date column can contain datetime',()=>{const a=R.importMinutes('代码,日期,价格,成交量\n600519.SH,2026-12-18 11:30,1500,100\n600519.SH,2026-12-18 15:00,1501,100',code,date);assert.equal(a.length,2);assert.equal(a[1].date_ms,ts(date,'15:00'));});
test('migration: v3 imports or histories prevent overwriting while an empty read does not',()=>{const {isEmpty}=require('../desktop/migrate.cjs');const a=defaults();a.review3={dragonDays:{},memberships:[],news:{},imports:{},seen:[],reminders:false};assert.equal(isEmpty(a),true);a.review3.imports[code]={[date]:{bars:[]}};assert.equal(isEmpty(a),false);});
test('CSV: reject wrong date/code, weekend, lunch, invalid price, duplicate minute and wrong units',()=>{
 const header='代码,日期,时间,价格,成交量\n';
 for(const row of ['000001.SZ,2026-12-18,09:30,1,1','600519.SH,2026-12-17,09:30,1,1','600519.SH,2026-12-18,12:30,1,1','600519.SH,2026-12-18,09:30,0,1','600519.SH,2026-12-18,09:30,1,-1'])assert.throws(()=>R.importMinutes(header+row,code,date));
 assert.throws(()=>R.importMinutes(header+'600519.SH,2026-12-19,09:30,1,1',code,'2026-12-19'));
 const row='600519.SH,2026-12-18,09:30,1,1';assert.throws(()=>R.importMinutes(header+row+'\n'+row,code,date));
 assert.throws(()=>R.importMinutes('代码,日期,时间,价格,成交量(手)\n'+row,code,date,'shares'));
 assert.throws(()=>R.day('2026-02-30'));
});
test('provider: documented stock_items/items envelopes, cursor strings kept exact, terminal endpoints absent',async()=>{
 const seen=[];const p=new Provider(()=> 'TEST_ONLY',async u=>{seen.push(u);return {ok:true,status:200,json:async()=>({code:0,data:u.pathname.endsWith('dragon-tiger-list')?{trade_date:date,stock_items:[{net_value:100}],hot_money_items:[]}:{items:[{id:'9223372036854775806',publish_time_ms:ts(date)}],offset:'1793592163.347126',has_more:true}})};});
 const a=await p.request('dragon',{date,board_type:'all'});assert.equal(a.item[0].net_value,100);p.last=0;const b=await p.request('stockNews',{thscode:code,offset:'first',size:100});assert.equal(b.offset,'1793592163.347126');assert.equal(b.item[0].id,'9223372036854775806');
 assert.ok(!Object.values(routes).some(v=>/high-frequency|capital-flow|events\/search|prediction/.test(v)));
});
function harness(provider){const store={state:defaults()};let saves=0,notices=0;const a=create({store,provider,save:()=>saves++,notify:()=>notices++,dialog:{},win:()=>null});return {a,store,notices:()=>notices,saves:()=>saves};}
test('sectorRange: batch max10, no cross-period/day mutation, lunch excludes unfinished today',async()=>{
 const oldNow=Date.now;Date.now=()=>ts(date,'12:30');
 try{const requests=[];const h=harness({request:async(k,p)=>{assert.equal(k,'indexHistoryBatch');assert.ok(p.thscodes.split(',').length<=10);requests.push(p);return {item:p.thscodes.split(',').map(thscode=>({thscode,item:Array.from({length:25},(_,i)=>({date_ms:ts('2026-11-24')+i*86400000,open_price:100+i,close_price:100+i,high_price:101+i,low_price:99+i,volume:1000,turnover:100000+i}))}))};}});
 h.store.state.sectors={industry:{item:Array.from({length:21},(_,i)=>({thscode:(881000+i)+'.TI',turnover:100+i}))}};const original=JSON.stringify(h.store.state.sectors);
 await h.a.sectorRange({tag:'industry',days:5,limit:21});const five=JSON.stringify(h.store.state.sectorRanges['industry:5']);await h.a.sectorRange({tag:'industry',days:20,limit:21});assert.equal(JSON.stringify(h.store.state.sectors),original);assert.equal(JSON.stringify(h.store.state.sectorRanges['industry:5']),five);assert.equal(requests.length,6);assert.equal(h.store.state.sectorRanges['industry:5'].item[0].range_end,'2026-12-17');
 }finally{Date.now=oldNow;}
});
test('dragonData missing day preserved as coverage hole, failed date not populated',async()=>{
 const h=harness({blockUntil:0,usage:{requests:0,budget:500},request:async(k,p)=>{if(k==='calendar')return {item:['2026-12-16','2026-12-17',date].map(d=>({date_ms:ts(d)}))};if(p.date==='2026-12-17')throw Error('TEST_ONLY unavailable');return {item:[],trade_date:p.date,receivedAt:Date.now()};}});
 await h.a.dragon({start:'2026-12-16',end:date});const d=await h.a.dragonData({});assert.equal(d.expected,3);assert.equal(d.dates.length,2);assert.equal(d.complete,false);assert.equal(d.query.errors.length,1);assert.equal(h.store.state.review3.dragonDays['2026-12-17'],undefined);
});
test('news cursor forwards unchanged, dedupe and date not sent to endpoint',async()=>{
 const seen=[];const h=harness({request:async(k,p)=>{seen.push(p);return {item:[{id:'9223372036854775806',publish_time_ms:ts(date)}],offset:'1793592163.347126',has_more:true};}});
 await h.a.news({thscode:code,date});await h.a.news({thscode:code,date,more:true});assert.equal(seen[1].offset,'1793592163.347126');assert.equal(seen[0].date,undefined);assert.equal(h.store.state.review3.news[code].item.length,1);
});
test('anomaly reminders dedupe persisted IDs, off/history quiet and flash seq strings',async()=>{
 const oldNow=Date.now;Date.now=()=>ts(date,'14:00');try{
 const requests=[];const h=harness({request:async(k,p)=>{requests.push({k,p});return k==='analysis'?{item:[{analysis_id:'a',tag_name:'异动'}]}:k==='monitor'?{item:[{thscode:code,start_date_ms:ts(date),end_date_ms:null,monitor_type:1}],pagination:{has_next:false}}:{item:[{id:'9223372036854775806',seq:'9223372036854775805',create_time_ms:ts(date),title:'真实格式'}]};}});
 await h.a.anomalies({date});assert.equal(h.notices(),0);await h.a.anomalyToggle({enabled:true});await h.a.anomalies({date});assert.equal(h.notices(),1);await h.a.anomalies({date});assert.equal(h.notices(),1);await h.a.anomalies({date:'2026-12-17',seq:'9223372036854775805'});assert.equal(h.notices(),1);assert.equal(requests.at(-1).p.seq,'9223372036854775805');assert.equal(requests.at(-1).p.tag_id,21111);
 }finally{Date.now=oldNow;}
});
test('minuteData selects latest stored day, first point, lunch versus internal gaps and no historical fabrication',async()=>{
 const h=harness({});h.store.state.samples[code]=[{timestamp:ts('2026-12-17'),last_price:9,volume:1},{timestamp:ts(date,'11:29'),last_price:10,volume:100},{timestamp:ts(date,'13:00'),last_price:11,volume:200},{timestamp:ts(date,'13:03'),last_price:12,volume:300}];
 const d=await h.a.minuteData({thscode:code});assert.equal(d.date,date);assert.equal(d.bars.length,3);assert.equal(d.gaps.reduce((n,g)=>n+g.missingMinutes,0),2);assert.equal((await h.a.minuteData({thscode:code,date:'2026-12-16'})).bars.length,0);
 assert.equal((await h.a.minuteData({thscode:code,date:'2026-12-17'})).bars.length,1);
});
