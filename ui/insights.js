// Đọc cùng dự báo với thông báo nền, không ngoại suy từ một lần giảm quota.
function quotaInsight(provider, limit, now = Date.now()) {
  const reset = Date.parse(limit.resetsAt || '');
  const rem = limit.percentRemaining;
  const trend = provider.activity?.tempMetrics?.quotaTrends?.[limit.id];
  const samples = trend?.samples ?? [];
  const last = samples.at(-1);
  const sampled = last ? last[0] * 1000 : Date.parse(provider.quotaSampledAt || '');
  const maxAge = provider.quotaSource === 'desktop' ? 1200000 : 480000;
  if (provider.stale || provider.error || !Number.isFinite(rem) || rem < 0 || rem > 100 ||
      (limit.resetsAt != null && !(reset > now)) ||
      (Number.isFinite(sampled) && (sampled > now || now - sampled > maxAge)) ||
      (last && last[1] !== rem)) return null;
  const end = trend?.depletesAt * 1000;
  if (trend?.depletesAt != null && !(end > now)) return null;
  const valid = Number.isFinite(end) && end > now && reset > now && rem > 0;
  return {rem, samples, early: valid && end < reset, end: valid ? end : null, reset};
}

function quotaChoice(quotas, ids, threshold, now = Date.now()) {
  const options = [];
  for (const id of ids) {
    const p = quotas?.[id];
    const limits = ['session', 'weekly'].map(key => p?.windows?.find(w => w.id === key));
    const pair = limits.map(w => w && quotaInsight(p, w, now));
    if (!pair.every(Boolean)) continue;
    const floor = Math.min(...pair.map(x => x.rem));
    const risk = floor <= threshold || pair.some(x => x.early);
    options.push({id, floor, risk, session: pair[0].rem, weekly: pair[1].rem});
  }
  if (options.length < 2) return null;
  const safe = options.filter(o => !o.risk).sort((a, b) => b.floor - a.floor || b.session - a.session);
  const risk = options.filter(o => o.risk);
  if (!safe.length) return {risk};
  if (!risk.length && safe[0].floor === safe[1]?.floor) return null;
  return {pick: safe[0], risk};
}

function trendLine(samples, usedMode) {
  if (samples.length < 3 || samples.some(([at, rem], i) =>
    !Number.isFinite(at) || !Number.isFinite(rem) || rem < 0 || rem > 100 ||
    (i > 0 && at <= samples[i - 1][0]))) return null;
  const span = samples.at(-1)[0] - samples[0][0];
  if (span <= 0) return null;
  const values = samples.map(([, rem]) => usedMode ? 100 - rem : rem);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const points = samples.map(([at], i) => {
    const x = 1 + 62 * (at - samples[0][0]) / span;
    const y = max === min ? 8 : 14 - 12 * (values[i] - min) / (max - min);
    return [x.toFixed(1), y.toFixed(1)].join(',');
  });
  return {points: points.join(' '), minutes: Math.round(span / 60), first: values[0], last: values.at(-1)};
}
