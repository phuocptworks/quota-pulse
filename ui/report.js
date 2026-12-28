// Report tab (inline inside Popup)
(function () {
  const form = document.querySelector('#report-form');
  const output = document.querySelector('#report-output');
  if (!form || !output) return;

  const tr = (key, arg) => (window.__qwT ? window.__qwT(key, arg) : key);
  const fmtDate = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const fmtCompact = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));

  const calendar = form.querySelector('#rep-calendar');
  const fields = ['from','to'].map(key => form.querySelector('#rep-' + key));
  const dateAt = iso => new Date(iso + 'T12:00');
  const daysBetween = (a,b) => (Date.parse(b) - Date.parse(a)) / 86400000;
  function recent(days) {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - days + 1);
    return [fmtDate(start), fmtDate(end)];
  }
  let dates = recent(7), active = -1, month;
  const fieldName = i => i ? alertText('To','Đến ngày') : alertText('From','Từ ngày');
  function closeCalendar(focus = false) {
    if (active < 0) return;
    const button = fields[active];
    active = -1;
    calendar.hidden = true;
    button.setAttribute('aria-expanded','false');
    if (focus) button.focus({preventScroll:true});
  }
  function refreshDates() {
    form.querySelector('#report-range').textContent = alertText('Totals by date','Tổng theo ngày');
    fields.forEach((btn,i) => {
      btn.textContent = dateAt(dates[i]).toLocaleDateString(dict().locale, {
        day:'2-digit',month:settings.language==='vi'?'2-digit':'short',year:'numeric'
      });
      btn.title = fieldName(i) + ' · ' + btn.textContent;
      btn.setAttribute('aria-label',btn.title);
    });
    for (const days of [7,30]) {
      const preset = form.querySelector('#rep-'+days+'d');
      const selected = recent(days).every((date,i) => dates[i]===date);
      preset.classList.toggle('on',selected);
      preset.setAttribute('aria-pressed',String(selected));
      preset.title = alertText('Last '+days+' days',days+' ngày qua');
      preset.setAttribute('aria-label',preset.title);
    }
    if (active >= 0) drawCalendar();
  }
  window.refreshReportDates = refreshDates;
  function applyDates(next) {
    closeCalendar(true);
    dates = next;
    refreshDates();
    loadReport();
  }
  function drawCalendar() {
    const year=month.getFullYear(), m=month.getMonth();
    const heading=el('div','calendar-heading');
    const title=month.toLocaleDateString(dict().locale,{month:'long',year:'numeric'});
    const nav = (delta,text) => {
      const button=el('button','',delta<0?'‹':'›');
      button.type='button';
      button.setAttribute('aria-label',text);
      button.onclick=()=>{
        month=new Date(year,m+delta,1,12);
        drawCalendar();
        calendar.querySelectorAll('.calendar-heading button')[delta<0?0:1].focus({preventScroll:true});
      };
      return button;
    };
    heading.append(nav(-1,alertText('Previous month','Tháng trước')),
      el('strong','',fieldName(active)+' · '+title),nav(1,alertText('Next month','Tháng sau')));
    const grid=el('div','calendar-days');
    for (const day of (settings.language==='vi'?'T2 T3 T4 T5 T6 T7 CN':'Mo Tu We Th Fr Sa Su').split(' ')) {
      grid.append(el('span','',day));
    }
    const today=fmtDate(new Date());
    for(let day=1;day<=new Date(year,m+1,0).getDate();day++){
      const date=new Date(year,m,day,12), iso=fmtDate(date);
      const b=el('button','',String(day));
      b.type='button';
      if(day===1)b.style.gridColumnStart=String((date.getDay()+6)%7+1);
      b.setAttribute('aria-label',date.toLocaleDateString(dict().locale,{dateStyle:'long'}));
      b.setAttribute('aria-pressed',String(iso===dates[active]));
      if(iso===today)b.setAttribute('aria-current','date');
      if(iso>=dates[0] && iso<=dates[1])b.classList.add('in-range');
      b.onclick=()=>{
        const next=dates.slice();
        next[active]=iso;
        if(next[0]>next[1])next[1-active]=iso;
        if(daysBetween(...next)>=366){
          Desktop.notice(tr('repRangeErr'));
          return;
        }
        applyDates(next);
      };
      grid.append(b);
    }
    calendar.replaceChildren(heading,grid);
  }
  fields.forEach((btn,i)=>{
    btn.onclick=()=>{
      const closing=active===i;
      closeCalendar();
      if(closing)return;
      active=i;
      month=dateAt(dates[i]);
      month.setDate(1);
      btn.setAttribute('aria-expanded','true');
      calendar.hidden=false;
      drawCalendar();
      calendar.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      calendar.scrollIntoView({block:'nearest'});
    };
  });
  document.addEventListener('click',e=>{
    if(active>=0 && !e.composedPath().includes(calendar) && !fields.includes(e.target))closeCalendar();
  });
  document.addEventListener('keydown',e=>{
    if(active>=0 && e.key==='Escape'){e.preventDefault();e.stopPropagation();closeCalendar(true);}
  },true);

  let lastReport = null;
  function renderReport(r) {
    output.replaceChildren();
    r.providers.sort((a,b)=>ORDER.indexOf(a.provider)-ORDER.indexOf(b.provider));

    const hasData = r.providers.some(p => p.tokens != null);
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
    for (const [k, v] of [[tr('repKpiTokens'), hasData ? fmtCompact(totalTok) : '—'], [tr('repKpiCache'), cacheRate], [tr('repKpiEvents'), hasData ? String(totalEvents) : '—']]) {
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
      const provLabel = SHORT_NAMES[p.provider] || p.provider;
      for (const val of [
        provLabel,
        p.tokens ? fmtCompact(p.tokens.total) : '—',
        p.tokens ? fmtCompact(p.tokens.cacheRead) : '—',
        p.tokens ? String(events) : '—',
      ]) {
        const td = document.createElement('td');
        td.textContent = val;
        trEl.append(td);
      }
      tbody.append(trEl);
    }
    output.append(table);
    if(typeof Desktop!=="undefined")Desktop.analysis(output,r);

    const note = document.createElement('p');
    note.className = 'mono-muted';
    if(r.diagnostics?.readErrors){
      note.textContent=alertText('Read errors','Lỗi đọc')+' · '+r.diagnostics.readErrors;
      output.append(note);
    }
  }

  let reqId = 0;
  async function loadReport(e) {
    const id = ++reqId;
    e?.preventDefault();
    if (!form.reportValidity()) return;
    const [from,to] = dates;
    const span = daysBetween(from,to);
    if (span < 0 || span >= 366) {
      output.innerHTML = `<div class="empty-box">${tr('repRangeErr')}</div>`;
      return;
    }
    lastReport=null;
    const placeholder=document.createElement('div');
    placeholder.className='skeleton';
    placeholder.setAttribute('aria-label',tr('repLoading'));
    placeholder.setAttribute('role','status');
    output.replaceChildren(placeholder);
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

  for(const days of [7,30]){
    form.querySelector('#rep-'+days+'d').onclick=()=>applyDates(recent(days));
  }
  form.addEventListener('submit', loadReport);
  window.__loadQuotaReport = loadReport;
  window.__rerenderQuotaReport = () => { if (lastReport) renderReport(lastReport); };
})();
