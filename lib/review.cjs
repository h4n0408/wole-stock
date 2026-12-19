'use strict';
const E = require('./engine.cjs');
function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || E.shDate(Date.parse(value+'T00:00:00+08:00')) !== value) throw Error('日期无效');
  return value;
}
// Only one-day records can be added across trading dates. Conflicting duplicates
// are excluded instead of choosing whichever response happened to arrive last.
function dragonAggregate(days, memberships = []) {
  const sectors = new Map(), excluded = { multiDay: 0, missing: 0, conflict: 0, duplicate: 0, unclassified: 0 };
  const dates = Object.keys(days).sort();
  for (const m of memberships) sectors.set(m.thscode,{name:m.name,daily:{},stocks:{},thscode:m.thscode,membershipAt:m.receivedAt});
  for (const date of dates) {
    const groups = new Map();
    for (const r of days[date].item ?? []) {
      if (r.range_days !== 1) { excluded.multiDay++; continue; }
      if (!/^\d{6}\.(SH|SZ|BJ)$/.test(r.thscode) || !Number.isFinite(r.net_value)) { excluded.missing++; continue; }
      const a = groups.get(r.thscode) ?? []; a.push(r); groups.set(r.thscode,a);
    }
    for (const [code, rows] of groups) {
      const r=rows[0];
      if (rows.some(v=>v.net_value!==r.net_value)) { excluded.conflict++; continue; }
      excluded.duplicate += rows.length-1;
      const concepts=[...new Map(memberships.filter(m=>m.item.some(v=>v.thscode===code)).map(m=>[m.thscode,m])).values()];
      if (!concepts.length) { excluded.unclassified++; continue; }
      for (const membership of concepts) {
        const id=membership.thscode;
        const s=sectors.get(id) ?? { name:membership.name,thscode:id,daily:{},stocks:{} };
        s.daily[date]=(s.daily[date]??0)+r.net_value;
        const v=s.stocks[code]??{thscode:code,name:r.name,net:0};v.net+=r.net_value;s.stocks[code]=v;sectors.set(id,s);
      }
    }
  }
  return { dates, excluded, item:[...sectors.values()].map(s=>{let net=0;return {...s,points:dates.map(date=>({date,net:net+=(s.daily[date]??0)})),net:Object.values(s.daily).reduce((a,b)=>a+b,0),stocks:Object.values(s.stocks).sort((a,b)=>b.net-a.net)};}).sort((a,b)=>b.net-a.net), source:'龙虎榜1日榜净买入（元）× 所选板块当前真实成分交集；交叉归属不可跨板块加总；无1日榜不推算3日榜' };
}
function importMinutes(text, code, date, volumeUnit='shares') {
  E.code(code);day(date);
  if (!['shares','lots'].includes(volumeUnit)) throw Error('成交量单位须选择股或手');
  const rows=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(Boolean);
  if(rows.length<2||rows.length>50001)throw Error('CSV须有表头及1–50000行');
  const separator=rows[0].includes('\t')?'\t':rows[0].includes(';')?';':',';
  const split=s=>{const out=[];let field='',quoted=false;for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quoted&&s[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===separator&&!quoted){out.push(field.trim());field='';}else field+=c;}if(quoted)throw Error('CSV引号未闭合');out.push(field.trim());return out;};
  const head=split(rows.shift()).map(h=>h.replace(/（/g,'(').replace(/）/g,')'));
  const find=(keys)=>head.findIndex(h=>keys.includes(h));
  const ci=find(['thscode','代码','股票代码','证券代码']),di=find(['date','日期','交易日期']),ti=find(['time','时间','交易时间']),dti=find(['datetime','日期时间','时间戳']),pi=find(['price','价格','成交价','现价','收盘','收盘价']),vi=find(['volume','成交量','成交量(股)','成交量(手)']);
  const ai=find(['turnover','成交额','成交额(元)']),pc=find(['prev_price','昨收','昨收价']);
  const combined=dti>=0?dti:(di>=0&&ti<0?di:(di<0&&ti>=0?ti:-1));
  if([ci,pi,vi].some(i=>i<0)||(combined<0&&(di<0||ti<0)))throw Error('缺少代码/日期/时间/价格/成交量列；参见示例格式');
  if((head[vi]==='成交量(手)'&&volumeUnit!=='lots')||(head[vi]==='成交量(股)'&&volumeUnit!=='shares'))throw Error('成交量列标题与所选单位不一致');
  const seen=new Set(),bars=[];
  for(let i=0;i<rows.length;i++) {
    const a=split(rows[i]);
    const parts=combined>=0?(a[combined]??'').split(/[ T]/).filter(Boolean):[a[di],a[ti]];
    const d=(parts[0]??'').replace(/\//g,'-').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
    const time=parts[1]??'';day(d);
    let c=(a[ci]??'').toUpperCase();if(/^\d{6}$/.test(c)&&code.startsWith(c+'.'))c=code;
    if(c!==code||d!==date)throw Error(`第${i+2}行代码或日期与所选不符`);
    if(!/^\d{2}:\d{2}(:\d{2})?$/.test(time))throw Error(`第${i+2}行时间格式须HH:mm[:ss]`);
    const t=Date.parse(d+'T'+time+(time.length===5?':00':'')+'+08:00'),p=Number(a[pi]),v=Number(a[vi]);
    if(!Number.isFinite(t)||!(E.session(t)||(new Date(t+8*3600000).getUTCHours()===11&&new Date(t+8*3600000).getUTCMinutes()===30&&new Date(t+8*3600000).getUTCDay()>0&&new Date(t+8*3600000).getUTCDay()<6))||!(p>0)||!Number.isFinite(p)||!a[vi]||!Number.isFinite(v)||v<0)throw Error(`第${i+2}行非交易时段或价格/成交量无效`);
    if(new Date(d+'T12:00:00+08:00').getUTCDay()===0||new Date(d+'T12:00:00+08:00').getUTCDay()===6)throw Error('日期为周末，拒绝导入');
    const minute=Math.floor(t/60000)*60000;
    if(seen.has(minute))throw Error(`第${i+2}行分钟重复；请导出每分钟一行`);seen.add(minute);
    const amount=ai>=0&&a[ai]!==''?Number(a[ai]):null,prev=pc>=0&&a[pc]!==''?Number(a[pc]):null;
    if((amount!==null&&(!Number.isFinite(amount)||amount<0))||(prev!==null&&(!Number.isFinite(prev)||prev<=0)))throw Error(`第${i+2}行成交额或昨收无效`);
    bars.push({date_ms:minute,open_price:p,high_price:p,low_price:p,close_price:p,volume:v*(volumeUnit==='lots'?100:1),turnover:amount,previous_close:prev,imported:true});
  }
  return bars.sort((a,b)=>a.date_ms-b.date_ms);
}
function dedupe(rows,key) { return [...new Map(rows.map(r=>[key(r),r])).values()]; }
function monitorKey(r) {return [r.thscode??'',r.start_date_ms,r.end_date_ms??'',r.monitor_type].join('|');}
module.exports={day,dragonAggregate,importMinutes,dedupe,monitorKey};
