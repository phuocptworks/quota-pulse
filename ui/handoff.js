'use strict';

// Chỉ chia sẻ những trường có trong bản xem trước. Không lấy prompt từ Activity.
const Handoff = (() => {
  const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  function shortId(session) {
    const id = session?.id?.split(':')[1];
    return session?.provider === 'antigravity' && idPattern.test(id) ? id.slice(0,8) : '';
  }
  function matches(session, cp) {
    return session?.provider === 'antigravity' && typeof cp?.sessionId === 'string'
      && idPattern.test(cp.sessionId) && session.id === 'antigravity:' + cp.sessionId
      && Number.isFinite(Date.parse(cp.updatedAt));
  }
  function byId(session, cp, target, portable) {
    return !portable && target === 'local' && !session?.host && matches(session, cp) && cp.canResume === true;
  }
  function clean(value) {
    return String(value || '').replace(/^.*\b(?:ctx_resume|archive_session|DeleteConversation)\s*\(.*$/gim,'')
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi,'[REDACTED]')
      .replace(/\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[\w-]{20,}|github_pat_[\w-]{20,}|xox[abpr]-[\w-]+|sk-[\w-]{12,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g,'[REDACTED]')
      .replace(/\b(?:https?|postgres(?:ql)?|mysql|mongodb|redis):\/\/\S*(?:@|[?&](?:token|sig|signature|key|x-amz-signature|goog-signature)=|\.internal\b|\.corp\b|\.staging\.)\S*/gi,'[REDACTED]')
      .replace(/\b(?:bearer\s+|[\w-]*(?:api[_-]?key|secret|token|password|passwd|credential|authorization|session|auth|private_key)[\w-]*["']?\s*[:=]\s*)[^\n]+/gi,'[REDACTED]')
      .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi,'[REDACTED]')
      .replace(/\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?:\.\d{1,3})?(?:\/\d+)?\b/g,'[REDACTED]')
      .trim();
  }
  // Nhập văn bản thông thường, không phụ thuộc mẫu, bỏ metadata và mã thực thi.
  function parseHandoff(raw) {
    const lines = raw.replace(/^\uFEFF/,'').split(/\r?\n/);
    let fence, title = '', skip = false, front = lines[0]?.trim() === '---';
    const out = [];
    for (const [index,line] of lines.entries()) {
      if (front) {
        if (index && line.trim() === '---') front = false;
        continue;
      }
      const delimiter = line.match(/^\s*(```+|~~~+)/)?.[1];
      if (fence) {
        if (delimiter?.startsWith(fence)) fence = null;
        continue;
      }
      if (delimiter) { fence = delimiter; continue; }
      if (/^#+\s/.test(line)) skip = /^#+\s+(?:diff|cleanup|predecessor|metadata|credentials|secrets)\b/i.test(line);
      if (skip || /^\s*</.test(line) || /\b(?:ctx_resume|archive_session|DeleteConversation|predecessor[_ ]id|QP-ACK-)\b/i.test(line)) continue;
      if (!title && /^#\s/.test(line)) title = line.slice(2);
      else out.push(line);
    }
    const notes = clean(out.join('\n'));
    return notes ? {title:clean(title || notes.split('\n')[0]).slice(0,200),notes} : null;
  }
  function summarize(d,tr) {
    if (!d) return '';
    const lines = [];
    const add = (label,value) => {
      const content = clean(value);
      if (content) lines.push(label+' — '+content);
    };
    add(tr('Recent request','Yêu cầu gần nhất'),d.request);
    add(d.previous ? tr('Earlier reply, unverified','Phản hồi trước yêu cầu này, chưa xác minh')
      : tr('Agent report, unverified','Agent báo, chưa xác minh'), d.response);
    add(tr('In progress, unverified','Đang làm, chưa xác minh'), d.progress);
    if (d.decision && !d.response?.includes(d.decision) && !d.request?.includes(d.decision))
      add(tr('Earlier decision to recheck','Quyết định trước đó cần đối chiếu'),d.decision);
    if (d.blocker && !d.response?.includes(d.blocker) && !d.request?.includes(d.blocker))
      add(tr('Earlier risk to recheck','Rủi ro trước đó cần đối chiếu'),d.blocker);
    add(tr('Files mentioned','Tệp liên quan'),d.files?.join(', '));
    add(tr('Recorded checks','Kiểm tra ghi nhận'),d.checks?.join(', '));
    return lines.length ? [tr('Session excerpts, for reference only','Trích đoạn phiên, chỉ dùng để đối chiếu')+' · '+new Date(d.updatedAt).toLocaleString(tr('en-US','vi-VN'),{dateStyle:tr('medium','short'),timeStyle:'short',hourCycle:'h23'}),...lines].join('\n') : '';
  }
  function receiptMatches(value,code) {
    return !!code && value.trim() === 'QP-ACK-'+code;
  }
  function text({session, cp, local, mission, notes, next, tr, code}) {
    const lines = [tr('Continue','Tiếp tục') + ' — ' + clean(mission)];
    if (local) {
      lines.push('ctx_resume({ sessionId: "' + cp.sessionId + '" })',
        tr('Use this tool only for a different session in the same project. Stop if access or identity cannot be verified.',
          'Chỉ gọi cho phiên khác trong cùng dự án. Nếu thiếu quyền hoặc sai phiên, dừng và báo lại.'));
    } else if (matches(session, cp)) {
      lines.push('agy-dart · ' + new Date(cp.updatedAt).toLocaleString(tr('en-US','vi-VN'),{dateStyle:tr('medium','short'),timeStyle:'short',hourCycle:'h23'}) + ' · ' + cp.files + tr(' files recorded',' tệp được ghi nhận')
        + (cp.hasTest ? ' · test' : '') + (cp.hasBuild ? ' · build' : '')
        + tr(' (results unverified)',' (chưa xác minh kết quả)'));
    }
    if (clean(notes)) lines.push(tr('Context','Bối cảnh') + ' — ' + clean(notes));
    if (clean(next)) lines.push(tr('Next','Bước tiếp') + ' — ' + clean(next));
    lines.push(tr('Verify the sources and current state before continuing. Ask for missing files. Keep the old session. No new permissions.',
      'Đối chiếu nguồn và trạng thái hiện tại trước khi làm tiếp. Nếu thiếu tệp, hãy yêu cầu bổ sung. Giữ phiên cũ. Không mở rộng quyền.'));
    if (code) lines.push(tr('Only after checking the goal, sources and next step, reply on a separate line with',
      'Chỉ sau khi kiểm tra mục tiêu, nguồn và bước tiếp theo, trả lời trên dòng riêng bằng')+' QP-ACK-'+code);
    const result = lines.join('\n');
    return local ? result : result.replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi,'[ID]');
  }
  function open(session,destination) {
    if (!Pulse.canShow() || document.querySelector('#handoff')) return;
    // Chỉ gắn bản dịch vào nhãn tĩnh, giữ nguyên nội dung người dùng đang soạn.
    let labels = new Map();
    const tr = (en,vi) => {
      const text = alertText(en,vi);
      labels?.set(text,[en,vi]);
      return text;
    };
    const dialog = el('dialog','handoff');
    dialog.id = 'handoff';
    dialog.setAttribute('aria-label',tr('Handoff','Bàn giao'));
    dialog.oninput = () => { dialog.dataset.edited = '1'; };
    const body = el('div','ho-body');
    const hint = el('p','ho-hint');
    const target = el('select');
    const anti = session?.provider === 'antigravity';
    const options = [
      ['local',tr('Antigravity · This computer','Antigravity · Máy này')],
      ['chat','ChatGPT Chat'],['work','ChatGPT Work'],['cowork','Claude Cowork'],
      ['other',tr('Other chat or device','Chat hoặc thiết bị khác')],
    ];
    for (const [key,label] of options) target.add(new Option(label,key));
    target.value = destination || (anti ? 'local' : 'other');
    const label = (name,input) => {
      const field = el('label','ho-field',name);
      field.append(input);
      return field;
    };
    const mode = el('b','ho-mode');
    const toggle = el('input');
    toggle.type='checkbox';
    const force = el('label','ho-toggle');
    force.append(toggle,document.createTextNode(tr('Use an independent brief instead','Dùng bản độc lập cho chat không có quyền đọc')));
    const mission = el('input');
    mission.autocomplete = 'off';
    mission.maxLength = 200;
    mission.value = clean(session?.title);
    mission.placeholder = tr('What should the new chat finish?','Chat mới cần hoàn thành việc gì?');
    const notes = el('textarea');
    notes.spellcheck = false;
    notes.maxLength = 8000;
    notes.rows = 3;
    notes.placeholder = tr('Paste a reviewed handoff, or add verified progress, decisions, limits and sources.',
      'Dán handoff đã rà soát hoặc ghi tiến độ, quyết định, giới hạn, nguồn và việc chưa kiểm tra.');
    const next = el('input');
    next.maxLength = 400;
    next.placeholder = tr('First step to verify','Bước đầu tiên cần xác minh');
    const file = el('input');
    file.type = 'file';
    file.hidden = true;
    file.accept = '.md,.markdown,.txt';
    const load = el('button','ho-trigger',tr('Import notes','Nhập ghi chú'));
    load.onclick = () => file.click();
    const fileStatus = el('p','ho-hint');
    fileStatus.setAttribute('role','status');
    file.onchange = async () => {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      const draft = notes.value;
      let parsed;
      try {
        if (selected.size <= 256 * 1024) parsed = parseHandoff(await selected.text());
      } catch {}
      if (!dialog.open) return;
      if (!parsed || !parsed.notes || parsed.notes.length + notes.value.length + 2 > notes.maxLength) {
        fileStatus.textContent = tr('Choose a text or Markdown file (256 KiB, 8,000 characters total).',
          'Chọn tệp văn bản hoặc Markdown (256 KiB, tổng cộng 8.000 ký tự).');
        return;
      }
      if (draft !== notes.value) return;
      if (!mission.value.trim() || (anti && /^Antigravity( · Orca)?$/i.test(mission.value))) mission.value = parsed.title;
      notes.value = [notes.value, parsed.notes].filter(Boolean).join('\n\n');
      fileStatus.textContent = tr('Imported. Review the project, private details and instructions before copying.',
        'Đã nhập. Kiểm tra đúng dự án, dữ liệu riêng tư và chỉ dẫn trước khi sao chép.');
      render();
    };
    const extra = el('details');
    extra.append(el('summary','',tr('Add context or a next step','Bổ sung bối cảnh hoặc bước tiếp theo')),
      load,file,fileStatus,label(tr('Progress and sources','Tiến độ và nguồn'),notes),label(tr('Next action','Làm tiếp'),next));
    const preview = el('textarea','ho-preview');
    preview.readOnly = true;
    preview.rows = 4;
    const warning = el('p','ho-hint',tr('Check for private details. No AI call or automatic transfer. The original session is kept.',
      'Rà lại thông tin riêng tư. Không gọi AI, không tự gửi và không xóa phiên cũ.'));
    const footer = el('div','ho-foot');
    const status = el('span','ho-status');
    status.setAttribute('role','status');
    const copy = el('button','ho-copy',tr('Copy brief','Sao chép brief'));
    const save = el('button','ho-trigger',tr('Save .md','Lưu .md'));
    const saved = el('p','ho-hint');
    saved.setAttribute('role','status');
    const receipt = el('input');
    receipt.autocomplete = 'off';
    receipt.placeholder = 'QP-ACK-…';
    const received = el('p','ho-hint');
    received.setAttribute('role','status');
    const ack = el('details');
    ack.append(el('summary','',tr('Check receipt','Kiểm tra tiếp nhận')),
      label(tr('Paste just the code returned by the new chat','Dán riêng mã chat mới trả về'),receipt),received);
    const generate = () => Array.from(crypto.getRandomValues(new Uint8Array(5)),b=>b.toString(16).padStart(2,'0')).join('');
    let code = generate(), issued = false, draft = null, autoNotes = '', autoNext = '';
    receipt.oninput = () => {
      received.textContent = receiptMatches(receipt.value,code) && issued
        ? tr('Code matches. Check the reply before closing the old session.','Mã khớp. Đối chiếu phản hồi trước khi đóng phiên cũ.')
        : tr('No matching receipt yet. Keep the old session.','Chưa khớp mã. Hãy giữ phiên cũ.');
    };
    const attach=el('input');
    attach.type='checkbox';
    const attachLine=el('label','check-line');
    attachLine.append(attach,tr('Include current quota','Đính kèm quota hiện tại'));
    attach.onchange=()=>{dialog.dataset.edited='1';render();};
    let attached='';
    footer.append(status,copy);
    body.append(label(tr('Continue in','Tiếp tục ở đâu?'),target),mode,hint,force,
      label(tr('Goal','Mục tiêu'),mission),extra,attachLine,label(tr('Preview','Xem trước'),preview),warning,save,saved,ack);
    dialog.append(body,footer);
    document.querySelector('#handoff-host').append(dialog);
    let cp = null, pending = false, busy = false, local = false;
    const eligible = () => (!session || settings.enabledProviders.includes(session.provider));
    const probe = async () => {
      if (!anti || !session.id) return null;
      try {
        const result = await window.__TAURI__.core.invoke('handoff_checkpoint',{id:session.id,reveal:settings.privacyMode&&Pulse.canShow()});
        return matches(session,result) ? result : null;
      } catch { return null; }
    };
    async function collect() {
      if (!session?.id || settings.showPromptPreview === false) return null;
      try { return await window.__TAURI__.core.invoke('handoff_draft',{id:session.id,reveal:settings.privacyMode&&Pulse.canShow()}) || null; }
      catch { return null; }
    }
    function applyDraft(value) {
      draft = value;
      const summary = summarize(value,tr);
      if (notes.value === autoNotes) notes.value = summary;
      const suggested = clean(value?.next) || (value?.progress
        ? tr('Verify the latest progress before resuming. The source session may still be running.',
          'Xác minh tiến độ trước khi tiếp tục. Phiên gốc có thể vẫn đang chạy.')
        : value?.previous
        ? tr('Compare the latest request with the previous answer and identify the remaining work.',
          'Đối chiếu yêu cầu mới với phản hồi trước và xác định phần còn thiếu.')
        : tr('Check the last reported result against the source before continuing.',
          'Kiểm tra kết quả gần nhất với nguồn trước khi tiếp tục.'));
      const untouched = next.value === autoNext;
      autoNotes = summary;
      autoNext = summary ? suggested : '';
      if (untouched) next.value = autoNext;
    }
    function incomplete() {
      return !clean(mission.value) || (!local && !clean(notes.value) && !clean(next.value));
    }
    function render(keepReceipt = false) {
      if (!dialog.open) return;
      if (!eligible()) return dialog.close();
      const possible = byId(session,cp,target.value,false);
      local = possible && !toggle.checked;
      force.hidden = !possible;
      mode.textContent = pending ? tr('Checking checkpoint…','Đang kiểm tra mốc…') : local
        ? tr('Resume by ID · agy-dart','Nối bằng ID · agy-dart') : tr('Independent brief','Bản bàn giao độc lập');
      hint.textContent = local
        ? tr('Local tool and checkpoint found. The new chat must verify access. Quota does not reset.',
          'Đã tìm thấy công cụ và mốc cục bộ. Chat mới cần kiểm tra quyền đọc. Quota không đổi.')
        : target.value === 'local' && anti && !possible
          ? tr('Cannot verify a shared checkpoint. Add the last verified result and the next step.',
            'Chưa xác minh được mốc dùng chung. Hãy bổ sung kết quả đã kiểm tra và bước tiếp.')
          : tr('No automatic access to the original chat. Include the sources the recipient will need.',
            'Chat mới không tự đọc được phiên cũ. Ghi rõ nguồn cần dùng và chia sẻ tệp riêng.');
      if (!local && autoNotes) hint.textContent = tr('Drafted from local excerpts. Review the request, files and claims.',
        'Đã trích từ phiên trên máy. Rà lại yêu cầu, tệp và kết quả agent báo.');
      else if (!local && session && !pending) hint.textContent = tr('No usable local excerpts. Add notes or import a text file.',
        'Không có trích đoạn dùng được. Nhập ghi chú hoặc chọn tệp.');
      if (issued && keepReceipt !== true) {
        code = generate(); issued = false; receipt.value = ''; received.textContent = '';
      }
      ack.hidden = !issued;
      if (keepReceipt !== true) saved.textContent = '';
      preview.value = pending ? '' : text({session,cp,local,mission:mission.value,
        notes:local && notes.value===autoNotes ? '' : notes.value,
        next:local && next.value===autoNext ? '' : next.value,tr,code});
      attached=attach.checked?Pulse.quota():'';
      if(attached)preview.value+='\n\n'+attached;
      const missing = incomplete() || (attach.checked&&!attached);
      save.disabled = copy.disabled = busy || pending || missing;
      status.textContent = attach.checked&&!attached?tr('No fresh quota','Thiếu quota mới'):pending ? '' : !clean(mission.value) ? tr('Add a goal','Điền mục tiêu')
        : missing ? tr('Add progress or a next step','Thêm tiến độ hoặc bước tiếp')
        : preview.value.includes('[REDACTED]') ? tr('Sensitive text hidden','Đã che dữ liệu nhạy cảm')
        : preview.value.length + tr(' characters',' ký tự');
    }
    function resetMode() {
      render();
      extra.open = (!local && !autoNotes) || notes.value!==autoNotes || next.value!==autoNext;
    }
    for (const field of [mission,notes,next]) field.oninput = render;
    target.onchange = () => { toggle.checked = false; resetMode(); };
    toggle.onchange = resetMode;
    copy.onclick = () => deliver(false);
    save.onclick = () => deliver(true);
    async function deliver(toFile) {
      if (busy || copy.disabled || !eligible() || !Pulse.canShow()) return;
      busy = true;
      save.disabled = copy.disabled = true;
      const shown = preview.value;
      try {
        if (cp) {
          const fresh = await probe();
          if (!dialog.open || !eligible()) return;
          if (JSON.stringify(cp) !== JSON.stringify(fresh)) {
            cp = fresh;
            resetMode();
            status.textContent = tr('Checkpoint changed. Review again.','Mốc đã đổi. Xem lại trước khi sao chép.');
            return;
          }
        }
        if (!local && draft) {
          const current = await collect();
          if (!dialog.open || !eligible()) return;
          if (!current || JSON.stringify({...current,updatedAt:null}) !== JSON.stringify({...draft,updatedAt:null})) {
            applyDraft(current);
            resetMode();
            status.textContent = tr('Session changed. Review the draft.','Phiên đã đổi. Rà lại bản nháp.');
            return;
          }
        }
        if (!dialog.open || !eligible() || !Pulse.canShow() || shown !== preview.value) return;
        if(attach.checked&&attached!==Pulse.quota()){
          render();
          status.textContent=tr('Quota changed. Check preview.','Quota đã đổi. Xem lại bản nháp.');
          return;
        }
        if (toFile) {
          const name = await window.__TAURI__.core.invoke('save_brief',{body:shown,reveal:settings.privacyMode&&Pulse.canShow()});
          if (!name) throw Error();
          saved.textContent = '~/.local/share/quota-pulse/handoffs/'+name;
          status.textContent = tr('Markdown saved','Đã lưu Markdown');
          issued = true; ack.hidden = false;
          return;
        }
        preview.focus();
        preview.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch {}
        if (!copied) await navigator.clipboard.writeText(shown);
        issued = true; ack.hidden = false;
        status.textContent = tr('Copied · Paste into the new chat','Đã sao chép · Dán vào chat mới');
      } catch {
        status.textContent = toFile ? tr('Could not save','Không lưu được') : tr('Select preview and press Ctrl+C','Chọn bản xem trước và nhấn Ctrl+C');
      } finally {
        busy = false;
        save.disabled = copy.disabled = pending || incomplete() || (attach.checked&&!attached);
      }
    };
    dialog.onclose = () => dialog.remove();
    const bindings = [];
    for (const node of [dialog,...dialog.querySelectorAll('*')]) {
      for (const name of ['placeholder','aria-label']) {
        const pair = labels.get(node.getAttribute(name));
        if (pair) bindings.push(()=>node.setAttribute(name,alertText(...pair)));
      }
      for (const child of node.childNodes) {
        if (child.nodeType !== Node.TEXT_NODE) continue;
        const pair = labels.get(child.data);
        if (pair) bindings.push(()=>{ child.data = alertText(...pair); });
      }
    }
    labels = null;
    dialog.addEventListener('quota-preferences',()=>{
      for (const update of bindings) update();
      render(true);
    });
    dialog.show();
    pending = !!session;
    resetMode();
    if (session) Promise.all([probe(),collect()]).then(([result,value]) => {
      if (!dialog.open || !eligible()) return;
      applyDraft(value);
      cp = result;
      pending = false;
      resetMode();
    });
  }
  return {open,shortId,byId,clean,text,parseHandoff,summarize,receiptMatches};
})();
