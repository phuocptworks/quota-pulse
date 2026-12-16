// Tùy chọn cảnh báo được lưu riêng để kéo widget không ghi đè thiết lập kênh.
let alertPane = 'general';
let alertRequest = 0;
const alertText = (en, vi) => settings.language === 'vi' ? vi : en;
const alertInvoke = (name, args) => window.__TAURI__.core.invoke(name, args);

function alertResult(message = '', error = false) {
  const output = document.querySelector('#alert-result');
  output.textContent = message;
  output.classList.toggle('error', error);
}

function alertError(code) {
  const tr = alertText;
  return ({
    network: tr('Cannot reach Telegram. Check your network.', 'Không kết nối được Telegram. Kiểm tra mạng.'),
    telegram: tr('Telegram rejected the request. Check your bot and chat.', 'Telegram từ chối yêu cầu. Kiểm tra bot và cuộc trò chuyện.'),
    keyring: tr('Unlock GNOME Keyring or connect a bot.', 'Mở khóa GNOME Keyring hoặc kết nối bot.'),
    invalid: tr('Check the bot token.', 'Kiểm tra token của bot.'),
    private: tr('Enter a private chat ID.', 'Nhập ID cuộc trò chuyện riêng.'),
    desktop: tr('Desktop notifications unavailable.', 'Không gửi được thông báo trên máy.'),
    busy: tr('Busy. Try again shortly.', 'Đang bận. Thử lại sau.'),
    range: tr('Critical must be below Low. Quiet hours must have different start and end times.', 'Mức nguy cấp phải thấp hơn mức cảnh báo. Hai mốc giờ yên lặng phải khác nhau.'),
  })[code] || tr('Cannot read or save alerts. Check file permissions.', 'Không đọc hoặc lưu được cảnh báo. Kiểm tra quyền truy cập file.');
}

function alertButton(title, click, cls = 's-opt') {
  const btn = el('button', cls, title);
  btn.type = 'button';
  btn.onclick = click;
  return btn;
}

function renderAlertNav() {
  const nav = document.querySelector('#settings-nav');
  const tr = alertText;
  const labels = {general: tr('General', 'Chung'), sharing:tr('Sharing','Chia sẻ'), alerts: tr('Alerts', 'Cảnh báo'), history: tr('History', 'Lịch sử')};
  nav.replaceChildren();
  for (const [id, title] of Object.entries(labels)) {
    const selected = id === alertPane;
    const btn = alertButton(title, () => {
      alertPane = id;
      document.querySelector('.wbody').scrollTop = 0;
      renderAlertNav();
    }, selected ? 's-opt on' : 's-opt');
    btn.setAttribute('aria-pressed', selected);
    nav.append(btn);
    document.getElementById(id + '-pane').hidden = !selected;
  }
  const serial = ++alertRequest;
  alertResult();
  if (alertPane === 'general' || alertPane === 'sharing') return;
  const panel = document.getElementById(alertPane + '-pane');
  panel.replaceChildren(el('p', '', tr('Loading…', 'Đang tải…')));
  const load = alertPane === 'alerts' ? renderAlerts : renderAlertHistory;
  load(panel, serial).catch(err => {
    if (serial !== alertRequest) return;
    panel.replaceChildren();
    alertResult(alertError(err), true);
  });
}

async function renderAlertHistory(panel, serial) {
  const items = await alertInvoke('alert_history');
  if (serial !== alertRequest) return;
  panel.replaceChildren();
  const tr = alertText;
  if (!items.length) panel.append(el('p', '', tr('No notifications yet. Send a test from Alerts.', 'Chưa có thông báo. Gửi thử từ mục Cảnh báo.')));
  for (const entry of items) {
    const item = el('article', 'alert-entry');
    const title = el('div', 'alert-inline');
    const when = new Date(entry.at * 1000).toLocaleString(dict().locale, {dateStyle:'short',timeStyle:'short'});
    title.append(el('strong', '', entry.channel === 'telegram' ? 'Telegram' : 'Desktop'), el('span', '', when),
      el('strong', entry.error ? 'error' : 'success', entry.error ? tr('Failed', 'Thất bại') : tr('Sent', 'Đã gửi')));
    item.append(title, el('p', '', entry.text));
    if (entry.error) item.append(el('small', 'error', alertError(entry.error)));
    panel.append(item);
  }
}

async function renderAlerts(panel, serial) {
  const tr = alertText;
  const prefs = await alertInvoke('alert_preferences');
  if (serial !== alertRequest) return;
  panel.replaceChildren();
  let group = preferenceGroup(panel, 'channels', tr('Notification channels','Kênh thông báo'));
  const inline = (...nodes) => {
    const box = el('div', 'alert-inline');
    box.append(...nodes);
    return box;
  };
  function row(label, control, note = '') {
    const box = el('div', 's-row');
    const info = el('div');
    info.append(el('strong', '', label));
    if (note) info.append(el('small', '', note));
    box.append(info, control);
    group.append(box);
    return box;
  }
  async function save(patch) {
    const next = {...prefs, ...patch};
    panel.inert = true;
    try {
      await alertInvoke('save_alerts', {prefs: next});
      Object.assign(prefs, next);
      if (serial === alertRequest) alertResult(tr('Saved', 'Đã lưu'));
      return true;
    } catch (err) {
      if (serial === alertRequest) alertResult(alertError(err), true);
      return false;
    } finally { panel.inert = false; }
  }
  function toggle(label, key) {
    const sw = alertButton('', async () => {
      if (await save({[key]: !prefs[key]})) sync();
    }, 'sw');
    const sync = () => {
      sw.classList.toggle('on', prefs[key]);
      sw.setAttribute('aria-checked', prefs[key]);
      panel.querySelectorAll('[data-requires="' + key + '"]').forEach(e => e.hidden = !prefs[key]);
    };
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-label', label);
    sync();
    return sw;
  }
  function number(label, key, min, max, unit = '%') {
    const input = el('input', 's-num');
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.value = prefs[key];
    input.setAttribute('aria-label', label);
    input.onchange = async () => {
      if (!input.value || !input.reportValidity() || !await save({[key]:Number(input.value)})) input.value = prefs[key];
    };
    const wrap = el('div', 's-num-wrap');
    wrap.append(input, el('span','s-unit',unit));
    row(label, wrap);
  }
  function time(key, label) {
    const input = el('input', 'alert-clock');
    input.type = 'time';
    input.setAttribute('aria-label', label);
    const set = () => input.value = [Math.floor(prefs[key]/60),prefs[key]%60].map(n=>String(n).padStart(2,'0')).join(':');
    set();
    input.onchange = async () => {
      if (input.value) await save({[key]: input.valueAsNumber / 60000});
      set();
    };
    return input;
  }
  async function action(action, data = {}) {
    panel.inert = true;
    alertResult(tr('Working…', 'Đang xử lý…'));
    try {
      await alertInvoke('alert_action', {action, ...data});
      if (serial !== alertRequest) return;
      if (['save','forget'].includes(action)) {
        const ok = await save({telegram:action !== 'forget'});
        if (!ok) return;
        await renderAlerts(panel, serial);
      }
      if (serial === alertRequest) alertResult(['desktop','telegram'].includes(action) ? tr('Test sent', 'Đã gửi thử') :
        action === 'forget' ? tr('Bot removed from Quota Pulse', 'Đã xóa bot khỏi Quota Pulse') : tr('Private chat verified', 'Đã xác minh chat riêng'));
    } catch (err) {
      if (serial === alertRequest) alertResult(alertError(err), true);
    } finally {panel.inert = false;}
  }
  const test = ch => alertButton(tr('Test', 'Gửi thử'), () => action(ch));
  row(tr('Desktop', 'Trên máy'), inline(test('desktop'), toggle(tr('Desktop','Trên máy'),'desktop')));
  const tele = toggle('Telegram','telegram');
  const testTele = test('telegram');
  const teleRow = row('Telegram', inline(testTele, tele), tr('Checking Keyring…','Đang kiểm tra Keyring…'));
  testTele.disabled = tele.disabled = true;
  const bot = el('details', 'bot-options');
  bot.append(el('summary', '', tr('Manage Telegram bot', 'Quản lý bot Telegram')));
  bot.classList.add('dependent');
  group.append(bot);
  const warning = row(tr('Dock warning colors','Màu cảnh báo trên Dock'),toggle(tr('Dock warning colors','Màu cảnh báo trên Dock'),'dock'));
  warning.id = 'dock-warning';
  if (!widgetsAvailable()) warning.style.display = 'none';
  row(tr('Agent finished a turn', 'Agent trả lời xong'), toggle(tr('Finished turn', 'Kết thúc lượt'), 'agentDone'),
    tr('Session counts only. Skipped during quiet hours.', 'Chỉ gửi số phiên. Bỏ qua trong giờ yên lặng.'));
  group = preferenceGroup(panel, 'remaining', tr('Remaining quota', 'Quota còn lại'));
  number(tr('Low', 'Cảnh báo'), 'low', 2, 90);
  number(tr('Critical', 'Nguy cấp'), 'critical', 1, 89);
  for (const [key,label,note] of [
    ['forecast',tr('Predict early depletion','Dự báo hết trước hạn'),tr('Uses at least 5 minutes of usage data.','Cần ít nhất 5 phút dữ liệu sử dụng.')],
    ['exhausted',tr('Quota exhausted','Đã hết quota')],
    ['recovery',tr('Quota restored','Quota được cấp lại'),tr('After a previous warning.','Sau khi đã có cảnh báo.')],
  ]) row(label,toggle(label,key),note);
  group = preferenceGroup(panel, 'watch', tr('Watch by provider','Theo dõi theo nguồn'));
  for (const id of ORDER) {
    const seg = el('div', 's-seg');
    for (const [period,label] of [['session',tr('Session','Phiên')],['weekly',tr('Weekly','Tuần')]]) {
      const key = id + '/' + period;
      const btn = alertButton(label, async () => {
        const windows = prefs.windows.includes(key) ? prefs.windows.filter(k=>k!==key) : [...prefs.windows,key];
        if (await save({windows})) sync();
      });
      const sync = () => {
        btn.classList.toggle('on', prefs.windows.includes(key));
        btn.setAttribute('aria-pressed',prefs.windows.includes(key));
      };
      btn.setAttribute('aria-label', NAMES[id] + ' ' + label);
      btn.disabled = !settings.enabledProviders.includes(id);
      sync();
      seg.append(btn);
    }
    row(NAMES[id],seg,settings.enabledProviders.includes(id) ? '' : tr('Disabled in General','Đã tắt trong mục Chung'));
  }
  group = preferenceGroup(panel, 'delivery', tr('Delivery', 'Lịch gửi'));
  const langs = el('div','s-seg');
  for (const [value,label] of [['auto',tr('App','Theo app')],['en','EN'],['vi','VI']]) {
    const btn = alertButton(label, async()=>{
      if (await save({language:value})) [...langs.children].forEach(b=>{
        b.classList.toggle('on',b===btn);
        b.setAttribute('aria-pressed',String(b===btn));
      });
    },prefs.language===value ? 's-opt on':'s-opt');
    langs.append(btn);
  }
  row(tr('Message language','Ngôn ngữ thông báo'),langs);
  number(tr('Retry failed delivery after','Thử gửi lại sau'), 'cooldown',1,1440,tr('min','phút'));
  const quiet = tr('Quiet hours','Giờ yên lặng');
  row(quiet,toggle(quiet,'quiet'),tr('Applies to both channels in local time.','Áp dụng cho cả hai kênh theo giờ máy.'));
  const hours = row(tr('From – until','Từ – đến'),inline(time('quietStart',tr('From','Từ')),el('span','','–'),time('quietEnd',tr('Until','Đến'))));
  hours.classList.add('dependent');
  hours.dataset.requires = 'quiet';
  hours.hidden = !prefs.quiet;
  const daily = tr('Daily summary','Tổng hợp hằng ngày');
  row(daily,toggle(daily,'daily'));
  const when = row(tr('Send at','Giờ gửi'),time('dailyAt',daily));
  when.classList.add('dependent');
  when.dataset.requires = 'daily';
  when.hidden = !prefs.daily;
  let status;
  try {
    status = await alertInvoke('alert_action', {action:'status'});
  } catch {
    if (serial !== alertRequest) return;
    teleRow.querySelector('small').textContent = alertError('keyring');
    tele.disabled = !prefs.telegram;
    bot.append(alertButton(tr('Retry', 'Thử lại'), renderAlertNav));
    bot.open = true;
    return;
  }
  if (serial !== alertRequest) return;
  const note = teleRow.querySelector('small');
  note.textContent = status.stored ? tr('Saved in GNOME Keyring','Đã lưu trong GNOME Keyring') : tr('Connect a bot or unlock Keyring','Kết nối bot hoặc mở khóa Keyring');
  testTele.disabled = !status.stored;
  tele.disabled = !status.stored && !prefs.telegram;
  bot.open = !status.stored;
  if (status.stored) {
    const remove = alertButton(tr('Forget bot','Xóa liên kết'),()=>{
      remove.replaceWith(inline(alertButton(tr('Confirm removal','Xác nhận xóa'),()=>action('forget')),alertButton(tr('Cancel','Hủy'),()=>renderAlertNav())));
    });
    bot.append(inline(alertButton(tr('Check connection','Kiểm tra kết nối'),()=>action('check')), remove));
  }
  bot.append(el('small','',tr('Use a private chat. Connecting replaces the saved bot and enables Telegram.','Chỉ dùng chat riêng. Kết nối sẽ thay bot đã lưu và bật Telegram.')));
  const field = placeholder => {
    const input = el('input','alert-field');
    input.type = 'password';
    input.autocomplete = 'off';
    input.placeholder = placeholder;
    input.setAttribute('aria-label',placeholder);
    return input;
  };
  const token = field(tr('Bot token','Token của bot'));
  const chat = field(tr('Chat ID','ID cuộc trò chuyện'));
  const connect = alertButton(tr('Connect','Kết nối'),()=>{
    const data = {token:token.value, chat:chat.value};
    token.value = chat.value = '';
    action('save', data);
  });
  bot.append(token,inline(chat,connect));
  bot.ontoggle = () => { if (!bot.open) token.value = chat.value = ''; };
}
