'use strict';

// Tách số liệu có thể chia sẻ khỏi nội dung phiên và thông tin tài khoản.
function pulseReading(p, updatedAt, interval, now = Date.now()) {
  const last = p?.activity?.tempMetrics?.quotaTrends?.session?.samples?.at(-1);
  const stamp = p?.quotaSampledAt != null ? Date.parse(p.quotaSampledAt)
    : last ? last[0]*1000 : Date.parse(updatedAt);
  const snapshotAge = now-Date.parse(updatedAt);
  const age = now - stamp;
  const maxAge = p?.quotaSource === 'desktop' ? 1200000 : 480000;
  const limits = ['session','weekly'].map(id => {
    const w = p?.windows?.find(x => x.id === id);
    const rem = w?.percentRemaining;
    if (!Number.isFinite(rem) || rem < 0 || rem > 100) return null;
    const reset = Date.parse(w.resetsAt);
    const info = quotaInsight(p,w,now);
    return {id,rem,reset,expired:w.resetsAt != null && !(reset > now),end:info?.early ? info.end : null};
  });
  const fresh = snapshotAge >= 0 && snapshotAge <= (2*interval+60)*1000 && !p?.stale && !p?.error && age >= 0 && age <= maxAge &&
    limits.every(x => x && !x.expired);
  return {p,stamp,limits,fresh};
}

function pulseExport(rows,forecast) {
  if (!rows.length || rows.some(r => !r.fresh)) return null;
  return rows.map(({id,stamp,limits}) => ({
    provider:id, sampledAt:new Date(stamp).toISOString(),
    windows:limits.map(({id,rem,reset,end}) => ({
      id,percentRemaining:rem,resetsAt:Number.isFinite(reset) ? new Date(reset).toISOString() : null,
      ...(forecast && end ? {estimatedDepletionAt:new Date(end).toISOString()} : {})
    }))
  }));
}

function quotaLabel(remaining, config) {
  if (!Number.isFinite(remaining)) return '—';
  const used = config.usageDisplay === 'used';
  const vi = config.language === 'vi';
  const word = used ? (vi ? 'đã dùng' : 'used') : (vi ? 'còn' : 'left');
  return Number((used ? 100 - remaining : remaining).toFixed(2)) + '% ' + word;
}

const Pulse = (() => {
  const $ = id => document.getElementById(id);
  const tr = alertText;

  const paths = {
    activity:'M3 12h5l3-9 4 18 2-9h4',report:'M4 20v-7m8 7V4m8 16V9',
    sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
    moon:'M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z',
    refresh:'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
    settings:'M3 6h4m4 0h10M3 18h10m4 0h4M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    share:'M10 5H4v15h15v-6M10 14 21 3m-7 0h7v7',expand:'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',shrink:'M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7',handover:'M3 7h17l-4-4M21 17H4l4 4'
  };
  function icon(key) {
    const svg = svgEl('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.8,
      'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true});
    svg.append(svgEl('path',{d:paths[key]}));
    return svg;
  }
  function options(id,items) {
    const node = $(id), key = JSON.stringify(items);
    if (node.dataset.items === key) return;
    const previous = node.value;
    node.replaceChildren(...items.map(([value,label]) => new Option(label,value)));
    if (items.some(([v]) => v === previous)) node.value = previous;
    node.dataset.items = key;
  }
  const enabled = () => ORDER.filter(id => settings.enabledProviders.includes(id));
  function labels() {
    const share = tr('Share quota','Chia sẻ quota'), pass = tr('Handoff','Bàn giao');
    const titles = {activity:t('tabActivity'),report:t('tabReport'),settings:t('tabSettings'),
      sun:tr('Switch to light','Chuyển sang nền sáng'),moon:tr('Switch to dark','Chuyển sang nền tối'),refresh:t('refreshTitle'),
    };
    const on = settings.privacyMode;
    const privacy = $('privacy');
    privacy.title = on ? tr('Privacy on · Session details hidden','Đang bật riêng tư · Đã ẩn chi tiết phiên')
      : tr('Privacy off · Hide session details when sharing your screen','Đang tắt riêng tư · Ẩn chi tiết phiên khi chia sẻ màn hình');
    privacy.setAttribute('aria-label',privacy.title);
    const eye = icon('eye');
    if (on) eye.append(svgEl('path',{d:'M3 3L21 21'}));
    privacy.replaceChildren(eye);
    privacy.classList.toggle('private',on);
    $('privacy-banner').hidden = !on;
    $('privacy-state').textContent = tr('Session details hidden','Đã ẩn chi tiết phiên');
    $('privacy-off').textContent = tr('Show details','Hiện lại');
    if (on) $('focus-note').textContent = '';
    for (const b of document.querySelectorAll('[data-icon]')) {
      b.title = titles[b.dataset.icon];
      b.setAttribute('aria-label',b.title);
      b.replaceChildren(icon(b.dataset.icon));
    }
    for (const [key,label] of Object.entries({overview:t('tabOverview'),activity:t('tabActivity'),report:t('tabReport'),handover:pass})) button(key).textContent=label;
    $('to-share').replaceChildren(icon('share'));
    $('to-share').title=tr('Copy quota','Sao chép quota');
    $('to-share').setAttribute('aria-label',$('to-share').title);
    $('to-handoff').textContent=pass;
    $('history-title').textContent=tr('Consumption history','Lịch sử tiêu hao');
    for (const [id,label] of Object.entries({
      'scope-label':tr('Source','Nguồn'),'format-label':tr('Format','Định dạng'),
      'recipient-label':tr('Continue in','Tiếp tục ở đâu?'),'payload-label':tr('Preview','Xem trước'),
      'forecast-label':tr('Include estimated early depletion when available','Kèm dự báo hết sớm nếu có'),
      'copy-quota':tr('Copy quota','Sao chép quota'),'share-transfer':pass,
      'source-label':tr('Source session','Phiên cần bàn giao'),
    })) $(id).textContent = label;
    options('scope',[['all',tr('All sources','Tất cả nguồn')],...enabled().map(id=>[id,NAMES[id]])]);
    options('format',[['text',tr('Message','Tin nhắn')],['json','JSON']]);
    options('recipient',[['chat','ChatGPT Chat'],['work','ChatGPT Work'],['cowork','Claude Cowork'],
      ['local','Antigravity'],['other',tr('Other chat','Chat khác')]]);
  }
  let disconnected = false, source = null, active = 'overview';
  const cache = new Map();
  let opened = [], lastCallRequest = 0;
  // Lời nhắc "Mở xài nốt" còn hiệu lực của một hạn mức, hoặc null.
  function lastCall(provider, id) {
    if (disconnected) return null;
    const w = opened.find(w => w?.provider === provider && w.window === id && w.resetsAt > Date.now()/1000 &&
      Number.isFinite(w.remaining) && w.remaining >= 0 && w.remaining <= 100);
    return w ? {text:Number(w.remaining.toFixed(2))+'%', resetsAt:new Date(w.resetsAt*1000).toISOString()} : null;
  }
  function refreshLastCall() {
    const request = ++lastCallRequest;
    // Giữ lời nhắc cũ tới khi có kết quả mới. `lastCall` tự bỏ mục đã qua giờ reset.
    window.__TAURI__.core.invoke('last_call').then(value => {
      if (request !== lastCallRequest) return;
      opened = Array.isArray(value) ? value : [];
      overview();
    }).catch(() => {
      if (request === lastCallRequest) { opened = []; overview(); }
    });
  }
  function accept(snapshot) {
    if (!snapshot?.providerQuotas || !Number.isFinite(Date.parse(snapshot.updatedAt))) throw Error('snapshot');
    disconnected = false;
    for (const id of enabled()) {
      const r = pulseReading(snapshot.providerQuotas[id],snapshot.updatedAt,settings.refreshIntervalSec);
      if (r.fresh) cache.set(id,r);
    }
    refreshLastCall();
    return snapshot;
  }
  function rows() {
    return enabled().map(id => {
      let r = pulseReading(latestSnapshot?.providerQuotas[id],latestSnapshot?.updatedAt,settings.refreshIntervalSec);
      if (!r.fresh && cache.has(id) && (!r.limits.some(Boolean) || r.p?.error || r.p?.stale)) r = {...cache.get(id),fresh:false};
      if (disconnected) r.fresh = false;
      const deadline = w => w.rem === 0 ? 0 : w.end ?? Infinity;
      const low = r.limits.filter(Boolean).sort((a,b) => deadline(a)-deadline(b) || a.rem-b.rem)[0];
      return {...r,id,low,deadline:r.fresh ? deadline(low) : Infinity,risk:r.fresh && (low.rem <= settings.lowQuotaPercent || !!low.end)};
    }).sort((a,b) => b.risk-a.risk || a.deadline-b.deadline || (a.low?.rem ?? 101)-(b.low?.rem ?? 101));
  }
  const pct = n => quotaLabel(n,settings);
  const period = id => id === 'session' ? tr('Session','Phiên') : tr('Week','Tuần');
  const time = (ms,date) => localTime(ms,date);
  function summary(data) {
    const first = data.find(r=>r.fresh) || data[0], warn = first?.fresh ? null : first;
    const advice = $('advice');
    let headline,detail,state='',level='';
    const today = ms => time(ms,new Date(ms).toDateString()!==new Date().toDateString());
    if (!first) {
      headline = tr('No sources enabled','Chưa bật nguồn');
      detail = tr('Select a source in Settings.','Chọn nguồn trong Cài đặt.');
    } else if (warn) {
      level = 'warn';
      headline = disconnected ? tr('Offline','Mất kết nối') : tr('Incomplete reading','Thiếu dữ liệu mới')+' · '+SHORT_NAMES[warn.id];
      detail = tr('Forecasts and suggestions paused. Refresh to retry.','Tạm dừng dự báo và gợi ý. Bấm Làm mới để thử lại.');
    } else {
      const {low,id,p} = first, limit = p.windows.find(w=>w.id===low.id), note = lastCall(id,low.id);
      headline = SHORT_NAMES[id]+' · '+period(low.id);
      level = !first.risk ? '' : low.rem === 0 ? 'crit' : 'warn';
      if (low.rem === 0) {
        state = tr('Used up','Đã hết');
        detail = tr('Save progress.','Hãy lưu tiến độ.')+(low.reset ? ' '+tr('Reset ','Cấp lại ')+today(low.reset) : '');
      } else if (low.end) {
        state = runwayLabel({...low,early:true});
        detail = tr('Depletion ','Cạn ')+time(low.end)+' · '+tr('Reset ','Cấp lại ')+today(low.reset)+' · '+tr('Wait ','Chờ ')+fmtIdle((low.reset-low.end)/1000);
      } else {
        headline += ' '+pct(low.rem);
        // Quota sắp hết hạn mà chưa vượt nhịp thì nhắc dùng nốt, không cảnh báo.
        const spend = note && meterState(p,limit,note.text);
        if (spend?.cls === 'ok') { level = ''; detail = spend.text+' · '+fmtReset(limit.resetsAt); }
        else detail = first.risk ? tr('Low quota. Save progress.','Sắp hết quota. Hãy lưu tiến độ.') : tr('Lowest remaining limit','Hạn mức còn ít nhất');
      }
    }
    const row = advice.parentElement;
    row.classList.toggle('warn',level==='warn');
    row.classList.toggle('crit',level==='crit');
    const line = el('span','advice-line');
    if (level) {
      const mark = el('span','sym',SYMBOLS[level]);
      mark.setAttribute('aria-hidden','true');
      line.append(mark);
    }
    const title = el('strong','',headline);
    if (state) title.append(' · ',el('em','',state));
    line.append(title,el('span','chev'));
    advice.replaceChildren(line,el('span','advice-detail',detail));
    Desktop.timeline(data);
    const pick = !warn && quotaChoice(latestSnapshot?.providerQuotas,enabled(),settings.lowQuotaPercent)?.pick;
    $('guide').textContent = (pick ? tr('Consider ','Cân nhắc ')+NAMES[pick.id]+' · '+pct(pick.session)+' / '+pct(pick.weekly)+'. ' : '') +
      tr('Work in small batches and save each result. Verify the destination account limits before switching.',
        'Chia nhỏ việc và lưu từng kết quả. Kiểm tra hạn mức tài khoản đích trước khi chuyển.');
  }
  function providers(data) {
    const root = $('sources');
    const cards = data.sort((a,b)=>ORDER.indexOf(a.id)-ORDER.indexOf(b.id)).map(r => {
      const stamp = r.fresh ? r.p.activity?.status || '' : r.low
        ? tr('Last reading ','Lần cuối ')+time(r.stamp,new Date(r.stamp).toDateString()!==new Date().toDateString()) : tr('Unavailable','Thiếu dữ liệu');
      return buildProviderCard(r,id=>lastCall(r.id,id),stamp);
    });
    const ids = cards.map(card=>card.id);
    for (const old of [...root.children]) if (!ids.includes(old.id)) old.remove();
    // Chỉ thay thẻ có nội dung đổi để không nháy và không mất focus.
    cards.forEach((card,i) => {
      const old = $(card.id);
      if (!old) return root.insertBefore(card,root.children[i] ?? null);
      if (old.outerHTML === card.outerHTML) return;
      const focused = old.contains(document.activeElement);
      old.replaceWith(card);
      if (focused) card.querySelector('.card-head').focus({preventScroll:true});
    });
  }
  function share(data) {
    const subset = data.filter(r=>$('scope').value==='all' || $('scope').value===r.id);
    const quotas = pulseExport(subset.filter(r=>r.fresh),$('with-forecast').checked);
    const preview = $('payload');
    const destination = $('recipient').selectedOptions[0].text;
    const local = at => at ? time(Date.parse(at),true) : '—';
    const instruction = tr('Check the account and time. Work in batches and save progress before limits are reached. Estimates may change.',
      'Kiểm tra tài khoản và thời điểm đo. Chia nhỏ việc, lưu tiến độ trước khi hết quota. Dự báo có thể thay đổi.');
    const value = !quotas ? '' : $('format').value==='json'
      ? JSON.stringify({schemaVersion:1,destination,quotas},null,2)
      : [destination+' · Quota Pulse ('+Intl.DateTimeFormat().resolvedOptions().timeZone+')',...quotas.map(q=>NAMES[q.provider]+' · '+local(q.sampledAt)+'\n'+
        q.windows.map(w=>period(w.id)+' '+pct(w.percentRemaining)+tr(', resets ',', cấp lại ')+local(w.resetsAt)+
          (w.estimatedDepletionAt ? tr(', may run out by ',', có thể hết lúc ')+local(w.estimatedDepletionAt) : '')).join('\n')),instruction].join('\n\n');
    if (preview.value !== value) {
      preview.value = value;
      $('copy-state').textContent = '';
    }
    $('char-count').textContent = value.length+tr(' characters',' ký tự');
    $('share-note').textContent = value ? tr('Only quota data. No session titles, prompts or automatic sending.',
      'Chỉ có quota. Không kèm tên phiên, nội dung chat hay tự gửi.') :
      tr('Select a source with fresh data or refresh.','Chọn nguồn có dữ liệu mới hoặc bấm Làm mới.');
    const skipped=subset.filter(r=>!r.fresh).map(r=>SHORT_NAMES[r.id]);
    if(skipped.length)$('share-note').textContent+=tr(' Skipped: ',' Bỏ qua: ')+skipped.join(', ');
    $('copy-quota').disabled = !value;
    return value;
  }
  async function copy() {
    const preview = $('payload'), shown = preview.value;
    if (!shown || share(rows()) !== shown) return;
    if (preview.offsetWidth) {preview.focus();preview.select();}
    try {
      let copied = false;
      const field=preview.offsetWidth?preview:document.createElement('textarea');
      if(field!==preview){
        field.style.cssText='position:fixed;left:-9999px;top:0';
        field.value=shown;document.body.append(field);field.select();
      }
      try { copied = document.execCommand('copy'); } catch {}
      finally { if(field!==preview)field.remove(); }
      if (!copied) await navigator.clipboard.writeText(shown);
      if (preview.value === shown) {
        $('copy-state').textContent = tr('Copied','Đã sao chép');
        localStorage.setItem('qp-reviewed',reviewKey());
        Desktop.notice(tr('Copied · ','Đã sao chép · ')+rows().filter(r=>r.fresh&&($('scope').value==='all'||r.id===$('scope').value)).map(r=>SHORT_NAMES[r.id]).join(', '));
      }
    } catch { sharing();preview.focus();preview.select();$('copy-state').textContent = tr('Press Ctrl+C to copy','Nhấn Ctrl+C để sao chép'); }
  }
  const button = key => document.querySelector('button[data-view="'+key+'"]');
  const sessions = () => (latestSnapshot?.recentSessions ?? []).filter(s=>enabled().includes(s.provider));
  function clearDraft() {
    $('handoff')?.close();
    $('handoff')?.remove();
    source = null;
  }
  function handover(data) {
    if(source && !enabled().includes(source.provider)){clearDraft();options('sessions',[]);}
    const masked=settings.privacyMode&&!revealed;
    $('reveal').hidden=!settings.privacyMode;
    $('reveal').textContent=masked?tr('Show handoff only','Chỉ hiện bản bàn giao'):tr('Hide handoff','Che bản bàn giao');
    for(const id of ['source-field','handoff-host','session-quota']) $(id).hidden=masked;
    if(masked)return;
    if (active !== 'handover') return;
    if (!$('handoff')) Handoff.open(source);
    const list = sessions();
    if (source && !list.some(s=>s.id===source.id)) list.unshift(source);
    options('sessions',[['',tr('Manual brief','Tự nhập')],...list.map((s,i)=>[s.id || '#'+i,
      [SHORT_NAMES[s.provider],Handoff.shortId(s),s.title].filter(Boolean).join(' · ')])]);
    $('sessions').selectedIndex = source ? list.findIndex(s=>s===source || (s.id && s.id===source.id))+1 : 0;
    const r = data.find(r=>r.id===source?.provider);
    $('session-quota').textContent = !r ? '' : r.fresh ?
      r.limits.map(w=>period(w.id)+' '+pct(w.rem)).join(' · ') : tr('Quota unavailable','Thiếu quota mới');
  }
  function transfer(s,destination) {
    if (settings.privacyMode&&!revealed) return button('handover').click();
    if ($('handoff') && (s === source || (s?.id && s.id===source?.id))) {
      if (destination) {
        const target = $('handoff').querySelector('select');
        if (target.value!==destination) { target.value = destination; target.onchange(); }
      }
    } else {
      if ($('handoff')?.dataset.edited && !window.confirm(tr('Discard this draft and change sessions?',
          'Bỏ bản nháp hiện tại để đổi phiên?'))) return handover(rows());
      clearDraft();
      source = s;
      Handoff.open(s,destination);
    }
    button('handover').click();
  }
  function navigate(key) {
    if(key!=='handover')revealed=false;
    active = key;
    for (const b of document.querySelectorAll('button[data-view]')) b.setAttribute('aria-pressed',String(b.dataset.view===key));
    if (key==='handover' && !settings.privacyMode && !$('handoff')) {
      source = sessions()[0] ?? null;
      Handoff.open(source);
    }
    render();
  }
  function overview() {
    const data = rows();
    summary(data);
    providers(data);
    return data;
  }
  function render() {
    for (const id of cache.keys()) if (!enabled().includes(id)) cache.delete(id);
    const data = overview();
    share(data);
    handover(data);
  }
  let revealed=false;
  const fields=['scope','format','recipient','with-forecast'];
  const preferences=()=>fields.map(id=>$(id).type==='checkbox'?$(id).checked:$(id).value);
  const reviewKey=()=>JSON.stringify([preferences(),enabled(),settings.language,settings.usageDisplay]);
  function sharing(){alertPane='sharing';button('settings').click();}
  function quickCopy(){
    if(!share(rows())||localStorage.getItem('qp-reviewed')!==reviewKey())return sharing();
    return copy();
  }
  function init(){
    labels();
    const saved=JSON.parse(localStorage.getItem('qp-share')||'null');
    if(saved) fields.forEach((id,i)=>{
      const n=$(id);
      if(n.type==='checkbox')n.checked=saved[i]===true;
      else if([...n.options].some(o=>o.value===saved[i]))n.value=saved[i];
    });
    $('privacy').onclick=$('privacy-off').onclick=()=>{
      revealed=false;
      persistSettings({privacyMode:!settings.privacyMode});
    };
    $('reveal').onclick=()=>{revealed=!revealed;handover(rows());};
    window.addEventListener('blur',()=>{if(revealed){revealed=false;handover(rows());}});
    $('advice').onclick = () => {
      $('guide').hidden = !$('guide').hidden;
      $('advice').setAttribute('aria-expanded',String(!$('guide').hidden));
      summary(rows());
    };
    $('to-share').onclick = quickCopy;
    $('to-handoff').onclick = () => button('handover').click();
    $('share-transfer').onclick = () => transfer($('handoff') ? source : sessions()[0] ?? null,$('recipient').value);
    $('copy-quota').onclick = copy;
    for (const id of ['scope','format','recipient','with-forecast']) $(id).onchange = () => {localStorage.setItem('qp-share',JSON.stringify(preferences()));share(rows());};
    $('sessions').onchange = () => {
      const key = $('sessions').value;
      transfer(key.startsWith('#') ? sessions()[Number(key.slice(1))] : sessions().find(s=>s.id===key) ?? null);
    };
  }
  return {icon,quickCopy,canShow:()=>!settings.privacyMode||revealed,quota:()=>share(rows()),init,labels,navigate,render,transfer,accept,offline:()=>{disconnected=true;++lastCallRequest;opened=[];}};
})();
