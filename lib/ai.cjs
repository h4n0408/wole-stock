'use strict';
// Service identity includes the path prefix: two tenants on one host do not share keys.
function endpoints(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch { throw Error('请输入有效的 HTTPS AI 服务地址'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash)
    throw Error('AI 地址只允许 HTTPS，不能含凭据、查询参数或片段');
  if (u.hostname === 'fuyao.aicubes.cn') throw Error('行情服务不能作为 AI 地址');
  const prefix = u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  const base = u.origin + (prefix || '/v1');
  return { base, chat: base + '/chat/completions', models: base + '/models' };
}
function boundKey({ input, key, savedKey, savedBase, confirmBinding }) {
  const ep = endpoints(input);
  if (key !== undefined && typeof key !== 'string') throw Error('密钥格式错误');
  const fresh = key?.trim();
  if (fresh) {
    if (fresh.length > 1000 || /[\r\n]/.test(fresh)) throw Error('密钥格式错误');
    return { ...ep, key: fresh };
  }
  if (!savedKey) throw Error('请先输入 AI 密钥');
  if (savedBase !== ep.base && confirmBinding !== true)
    throw Error('服务地址与已存密钥未绑定：请输入新密钥，或明确确认将已有密钥绑定到此服务');
  return { ...ep, key: savedKey };
}
async function loadModels(config, transport = fetch) {
  let r;
  try {
    r = await transport(config.models, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${config.key}`, Accept: 'application/json' } });
  } catch { throw Error('模型列表连接失败、超时或发生重定向（已拒绝）'); }
  if (!r.ok) throw Error(`模型列表 HTTP ${r.status}，请检查地址、密钥和权限`);
  let data;
  try { data = await r.json(); } catch { throw Error('模型列表返回非 JSON'); }
  if (!Array.isArray(data.data)) throw Error('模型列表缺少 OpenAI data 数组');
  const models = [...new Set(data.data.map(x => x?.id).filter(x => typeof x === 'string' && x.length <= 200))].sort();
  if (!models.length) throw Error('该服务返回了空模型列表，可手动输入模型');
  return { models, base: config.base, timestamp: Date.now() };
}
module.exports = { endpoints, boundKey, loadModels };
