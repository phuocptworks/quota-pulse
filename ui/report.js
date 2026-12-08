// Report tab (inline inside Popup)
(function () {
  const form = document.querySelector('#report-form');
  const output = document.querySelector('#report-output');
  if (!form || !output) return;

  const tr = (key, arg) => (window.__qwT ? window.__qwT(key, arg) : key);
  const fmtDate = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const fmtCompact = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

  function setRange(days) {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - (days - 1));
    form.elements.from.value = fmtDate(start);
    form.elements.to.value = fmtDate(end);
  }
  setRange(7);

  let lastReport = null;
  function renderReport(r) {
    output.replaceChildren();

    let totalTok = 0;
    let totalCache = 0;
    let totalEvents = 0;
    for (const p of r.providers) {
      totalTok += p.tokens?.total ?? 0;
      totalCache += p.tokens?.cacheRead ?? 0;
      totalEvents += p.daily.reduce((acc, d) => acc + (d.events ?? 0), 0);
    }

    const kpi = document.createElement('div');
    kpi.className = 'kpi-grid';
    const cacheRate = totalTok > 0 ? `${Math.round((totalCache / totalTok) * 1000) / 10}%` : '—';
    for (const [k, v] of [[tr('repKpiTokens'), fmtCompact(totalTok)], [tr('repKpiCache'), cacheRate], [tr('repKpiEvents'), String(totalEvents)]]) {
      const cell = document.createElement('div');
      cell.className = 'kpi-cell';
      cell.innerHTML = `<div class="r-k">${k}</div><div class="kpi-num">${v}</div>`;
      kpi.append(cell);
    }
    output.append(kpi);

    const table = document.createElement('table');
    table.className = 'rep-table';
    table.innerHTML = `<thead><tr><th>${tr('repColProvider')}</th><th>${tr('repColTokens')}</th><th>${tr('repColCache')}</th><th>${tr('repColEvents')}</th></tr></thead><tbody></tbody>`;
    const tbody = table.querySelector('tbody');
    for (const p of r.providers) {
      const trEl = document.createElement('tr');
      const events = p.daily.reduce((acc, d) => acc + (d.events ?? 0), 0);
      const provLabel = p.provider === 'antigravity' ? 'ANTI' : p.provider.toUpperCase();
      for (const val of [
        provLabel,
        p.tokens ? fmtCompact(p.tokens.total) : '—',
        p.tokens ? fmtCompact(p.tokens.cacheRead) : '—',
        String(events),
      ]) {
        const td = document.createElement('td');
        td.textContent = val;
        trEl.append(td);
      }
      tbody.append(trEl);
    }
    output.append(table);

    const note = document.createElement('p');
    note.className = 'mono-muted';
    note.textContent = tr('repFoot', {
      from: r.from,
      to: r.to,
      err: r.diagnostics.readErrors,
      dup: r.diagnostics.duplicates,
    });
    output.append(note);
  }

  let reqId = 0;
  async function loadReport(e) {
    const id = ++reqId;
    e?.preventDefault();
    if (!form.reportValidity()) return;
    const from = form.elements.from.value;
    const to = form.elements.to.value;
    const span = (Date.parse(to) - Date.parse(from)) / 86400000;
    if (span < 0 || span >= 366) {
      output.innerHTML = `<div class="empty-box">${tr('repRangeErr')}</div>`;
      return;
    }
    output.innerHTML = `<div class="empty-box">${tr('repLoading')}</div>`;
    try {
      const raw = await window.__TAURI__.core.invoke('run_report', {
        args: ['--from', from, '--to', to, '--offset', String(-new Date().getTimezoneOffset())],
      });
      if (id !== reqId) return;
      lastReport = JSON.parse(raw);
      renderReport(lastReport);
    } catch (_) {
      if (id === reqId)
        output.innerHTML = `<div class="empty-box">${tr('repLoadErr')}</div>`;
    }
  }

  document.querySelector('#rep-7d')?.addEventListener('click', () => { setRange(7); loadReport(); });
  document.querySelector('#rep-30d')?.addEventListener('click', () => { setRange(30); loadReport(); });
  form.addEventListener('submit', loadReport);
  window.__loadQuotaReport = loadReport;
  window.__rerenderQuotaReport = () => { if (lastReport) renderReport(lastReport); };
})();
