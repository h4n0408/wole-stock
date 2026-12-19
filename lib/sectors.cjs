'use strict';
async function rankSectors(provider, tag, previous = null) {
  if (!['cn_concept', 'industry'].includes(tag)) throw Error('排行只支持概念或行业');
  const catalog = await provider.request('catalog', { tag });
  const names = new Map(catalog.item.filter(x => /^\d{6}\.(TI|SH|SZ)$/.test(x.thscode)).map(x => [x.thscode, x.name]));
  const codes = [...names.keys()];
  const item = [], errors = [], timestamps = [];
  for (let i = 0; i < codes.length; i += 80) {
    const batch = codes.slice(i, i + 80);
    try {
      const data = await provider.request('indexSnapshot', { thscodes: batch.join(',') });
      if (Number.isFinite(data.timestamp)) timestamps.push(data.timestamp);
      for (const q of data.item) {
        if (batch.includes(q.thscode) && Number.isFinite(q.price_change_ratio_pct))
          item.push({ ...q, name: names.get(q.thscode), timestamp: data.timestamp });
      }
    } catch (e) { errors.push({ batch: i / 80 + 1, message: e.message }); if (provider.blockUntil > Date.now() || provider.usage.requests >= provider.usage.budget) break; }
  }
  const unique = [...new Map(item.map(x => [x.thscode, x])).values()].sort((a,b) => b.price_change_ratio_pct - a.price_change_ratio_pct || a.thscode.localeCompare(b.thscode));
  // Never mix a partially refreshed ranking with old quotes.
  return { tag, item: unique, total: codes.length, covered: unique.length, errors, complete: unique.length === codes.length && errors.length === 0, timestamp: timestamps.length ? Math.min(...timestamps) : null, latestTimestamp: timestamps.length ? Math.max(...timestamps) : null, receivedAt: Date.now(), previousAvailable: !!previous };
}
module.exports = { rankSectors };
