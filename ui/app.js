const ORDER = ['codex', 'claude', 'antigravity'];
const PROVIDER_NAMES = {
  codex: ['ChatGPT / Codex','Codex'],
  claude: ['Claude','Claude'],
  antigravity: ['Antigravity · Gemini','Anti'],
};
const NAMES = Object.fromEntries(ORDER.map(id=>[id,PROVIDER_NAMES[id][0]]));
const SHORT_NAMES = Object.fromEntries(ORDER.map(id=>[id,PROVIDER_NAMES[id][1]]));
const DONUT_COLORS = {
  codex: 'var(--p-codex)',
  claude: 'var(--p-claude)',
  antigravity: 'var(--p-antigravity)',
};

const I18N = {
  en: {
    locale: 'en-US',
    refreshTitle: 'Refresh',
    tabOverview: 'Overview',
    tabActivity: 'Activity',
    tabReport: 'Reports',
    tabSettings: 'Settings',
    actSummary: (n) => `${n} recent session${n === 1 ? '' : 's'} (last 6h)`,
    actEmpty: 'No recent agent sessions found in the last 6 hours.',
    actStatusWorking: 'Working',
    actStatusWaiting: 'Waiting',
    actStatusIdle: 'Idle',
    actStatusCold: 'COLD-RISK',
    actStatusDone: 'Done',
    actStepWorking: 'Working',
    actStepWaiting: 'Waiting for next prompt',
    actStepDone: 'Completed',
    actSubagents: (n) => `▸ ${n} subagent${n === 1 ? '' : 's'}`,
    sPromptTitle: 'Show prompt preview',
    sPromptDesc: 'Show latest prompt snippet in Activity tab',
    sColdMinTitle: 'Cold-risk window',
    sColdMinDesc: 'Idle minutes before COLD-RISK warning (1–1440, default 5)',
    sWarmPctTitle: 'Warm cache ≥',
    sWarmPctDesc: 'Cache hit % for WARM badge (1–100, default 75)',
    sColdPctTitle: 'Cold cache <',
    sColdPctDesc: 'Cache hit % for COLD warning (0–99, default 40)',
    sCtxWarnTitle: 'Context warn ≥',
    sCtxWarnDesc: 'Context usage % warning threshold (10–100, default 80)',
    sLowQuotaTitle: 'Overview color <',
    sLowQuotaDesc: 'Red below this level in Overview only',
    sCacheResetTitle: 'Alert thresholds',
    sCacheResetDesc: 'Reset to defaults (5m / 75% / 40% / 80% / 20%)',
    sCacheResetBtn: 'Reset',
    repRangeErr: 'Select a range between 1 and 366 days.',
    repLoading: 'Reading local usage logs…',
    repLoadErr: 'Could not load report. Check local sources and date range.',
    repKpiTokens: 'Total tokens',
    repKpiCache: 'Cache read',
    repKpiEvents: 'Events',
    repColProvider: 'Provider',
    repColTokens: 'Tokens',
    repColCache: 'Cache',
    repColEvents: 'Events',
    repFoot: ({ from, to, err, dup }) => `${from} → ${to} · Errors: ${err} · Dupes: ${dup} · Cost: —`,
    donut1d: "Today's tokens",
    donut7d: '7-day tokens',
    noReset: 'No reset time',
    desktopUsage: 'Open Claude Desktop → Settings → Usage to check your limits and reset times.',
    desktopReset: 'See reset times in Claude Desktop → Settings → Usage.',
    paceAhead: (d) => `${d} pp under pace`,
    paceBehind: (d) => `${Math.abs(d)} pp over pace`,
    paceEven: 'On pace',
    waitingBg: 'Waiting for background service…',
    waitingFresh: 'Waiting for fresh data from background service…',
    updatedAt: (ts) => `Updated: ${ts}`,
    quotaNoData: (hint) => `Quota: No data · ${hint}`,
    providerQuotaSrc: 'provider quota source',
    saveErr: 'Failed to save settings to disk.',
    saveNote: 'Auto-saved to ~/.config/quota-pulse/settings.json',
    sLangTitle: 'Language',
    sLangDesc: 'Interface language',
    sThemeTitle: 'Theme',
    sThemeDesc: 'Popup and default widget colors',
    sUsageTitle: 'Percentage display',
    sUsageDesc: 'Quota labels in the app, tray, Dock and shared text',
    sResetTitle: 'Reset time format',
    sResetDesc: 'Countdown or local clock time',
    sUnfocusTitle: 'When unfocused',
    sUnfocusDesc: 'Show pinned, collapse bar, or keep last AI',
    sPinnedTitle: 'Pinned providers',
    sPinnedDesc: 'Shown when no AI app is focused',
    sEnabledTitle: 'Enabled providers',
    sEnabledDesc: 'Hide unused providers on dock & popup',
    sSplitTitle: 'Show widgets on both sides',
    sSplitDesc: 'Dock at the top or bottom only. Hold Ctrl and drag to swap the two widgets',
    sPacingTitle: 'Pacing marker (│)',
    sPacingDesc: 'Compare quota left against cycle time',
    sIntervalTitle: 'Refresh interval',
    sIntervalDesc: 'Longer interval reduces background load',
    sAutostartTitle: 'Launch at login',
    sAutostartDesc: 'Enable/disable quota-pulse.service (systemd)',
  },
  vi: {
    locale: 'vi-VN',
    refreshTitle: 'Làm mới',
    tabOverview: 'Tổng quan',
    tabActivity: 'Hoạt động',
    tabReport: 'Báo cáo',
    tabSettings: 'Cài đặt',
    actSummary: (n) => `${n} phiên gần nhất (6 giờ qua)`,
    actEmpty: 'Chưa có phiên agent nào trong 6 giờ qua.',
    actStatusWorking: 'Đang chạy',
    actStatusWaiting: 'Chờ duyệt',
    actStatusIdle: 'Nhàn rỗi',
    actStatusCold: 'COLD-RISK',
    actStatusDone: 'Đã xong',
    actStepWorking: 'Đang xử lý',
    actStepWaiting: 'Đang chờ prompt tiếp theo',
    actStepDone: 'Đã kết thúc',
    actSubagents: (n) => `▸ ${n} subagent`,
    sPromptTitle: 'Hiện trích đoạn prompt',
    sPromptDesc: 'Hiển thị câu prompt gần nhất trong tab Hoạt động',
    sColdMinTitle: 'Ngưỡng nguội cache',
    sColdMinDesc: 'Số phút idle trước khi báo COLD-RISK (1–1440, mặc định 5)',
    sWarmPctTitle: 'Ngưỡng cache ấm ≥',
    sWarmPctDesc: '% cache hit để gắn nhãn WARM (1–100, mặc định 75)',
    sColdPctTitle: 'Ngưỡng cache lạnh <',
    sColdPctDesc: '% cache hit để báo COLD (0–99, mặc định 40)',
    sCtxWarnTitle: 'Cảnh báo Context ≥',
    sCtxWarnDesc: '% đầy context để báo đỏ/cam (10–100, mặc định 80)',
    sLowQuotaTitle: 'Màu Tổng quan <',
    sLowQuotaDesc: 'Chỉ đổi màu đỏ ở mục Tổng quan',
    sCacheResetTitle: 'Mặc định ngưỡng cảnh báo',
    sCacheResetDesc: 'Khôi phục chuẩn (5p / 75% / 40% / 80% / 20%)',
    sCacheResetBtn: 'Mặc định',
    repRangeErr: 'Chọn khoảng từ 1 đến 366 ngày.',
    repLoading: 'Đang đọc báo cáo từ log local…',
    repLoadErr: 'Không đọc được báo cáo. Kiểm tra nguồn local và khoảng ngày.',
    repKpiTokens: 'Tổng token',
    repKpiCache: 'Cache read',
    repKpiEvents: 'Mốc / lượt',
    repColProvider: 'Nguồn',
    repColTokens: 'Token',
    repColCache: 'Cache',
    repColEvents: 'Mốc',
    repFoot: ({ from, to, err, dup }) => `${from} → ${to} · Lỗi: ${err} · Trùng: ${dup} · Chi phí: —`,
    donut1d: 'Token hôm nay',
    donut7d: 'Token 7 ngày',
    noReset: 'Không có mốc reset',
    desktopUsage: 'Mở Claude Desktop → Settings → Usage để xem hạn mức và giờ cấp lại.',
    desktopReset: 'Xem giờ cấp lại trong Claude Desktop → Settings → Usage.',
    paceAhead: (d) => `${d} điểm dư nhịp`,
    paceBehind: (d) => `${Math.abs(d)} điểm vượt nhịp`,
    paceEven: 'Đúng nhịp',
    waitingBg: 'Đang chờ dữ liệu từ tiến trình nền…',
    waitingFresh: 'Đang chờ dữ liệu mới từ service nền…',
    updatedAt: (ts) => `Cập nhật: ${ts}`,
    quotaNoData: (hint) => `Quota: Chưa có dữ liệu · ${hint}`,
    providerQuotaSrc: 'nguồn quota provider',
    saveErr: 'Không lưu được cài đặt vào đĩa.',
    saveNote: 'Lưu tự động vào ~/.config/quota-pulse/settings.json',
    sLangTitle: 'Ngôn ngữ (Language)',
    sLangDesc: 'Ngôn ngữ giao diện',
    sThemeTitle: 'Bộ giao diện (Theme)',
    sThemeDesc: 'Màu popup và màu mặc định của widget',
    sUsageTitle: 'Hiển thị phần trăm',
    sUsageDesc: 'Nhãn quota trong ứng dụng, khay, Dock và văn bản chia sẻ',
    sResetTitle: 'Hiển thị mốc reset',
    sResetDesc: 'Đếm ngược hoặc giờ cụ thể',
    sUnfocusTitle: 'Khi không focus AI',
    sUnfocusDesc: 'Ghim mặc định, thu vạch hoặc giữ gần nhất',
    sPinnedTitle: 'Provider ghim mặc định',
    sPinnedDesc: 'Hiện khi không focus ứng dụng AI nào',
    sEnabledTitle: 'Provider đang bật',
    sEnabledDesc: 'Ẩn bớt provider không dùng trên dock & popup',
    sSplitTitle: 'Hiện widget ở hai bên',
    sSplitDesc: 'Chỉ khi Dock ở trên hoặc dưới. Giữ Ctrl và kéo để đổi chỗ hai widget',
    sPacingTitle: 'Vạch mốc pacing (│)',
    sPacingDesc: 'So mức còn lại với thời gian chu kỳ',
    sIntervalTitle: 'Chu kỳ làm mới',
    sIntervalDesc: 'Giãn nhịp gọi nền nếu muốn nhẹ máy',
    sAutostartTitle: 'Tự chạy khi đăng nhập',
    sAutostartDesc: 'Bật/tắt quota-pulse.service (systemd)',
  },
};

const DEFAULT_SETTINGS = {
  schemaVersion: 1,
  language: 'en',
  theme: 'obsidian', appearance:'dark',
  dockDensity: 'auto',
  dockMonitor: 'primary',
  syncDockTheme: false,
  hoverPreview: true,
  privacyMode: false,
  usageDisplay: 'left',
  resetDisplay: 'countdown',
  unfocusMode: 'pinned',
  pinnedProviders: ['codex', 'claude'],
  enabledProviders: ['codex', 'claude', 'antigravity'],
  splitDock: true,
  quotaSide: 'left',
  rightWidgetMode: 'activity',
  showPacing: true,
  showPromptPreview: true,
  showDockWidget: true,
  coldRiskMinutes: 5,
  warmCachePercent: 75,
  coldCachePercent: 40,
  contextWarnPercent: 80,
  lowQuotaPercent: 20,
  refreshIntervalSec: 60,
  launchAtLogin: false,
};

let settings = { ...DEFAULT_SETTINGS };
let latestSnapshot = null;
let focusedProvider = null;
let refreshing = false;
let monitorCount = 1;
let dockStatus = 'unsupported';
let checkingDock = false;
const widgetsAvailable = () => dockStatus === 'active' || dockStatus === 'standalone';

let dockBusy = false;
let dockFeedback = '';

function dockInfo(state) {
  const tr = alertText;
  switch (state) {
    case 'missing':
      return [tr('Extension not installed','Chưa cài tiện ích'),
        tr('Install the bundled copy for your account.', 'Cài bản đi kèm ứng dụng cho tài khoản này.'),
        tr('Install extension','Cài tiện ích')];
    case 'disabled':
      return [tr('Extension is off','Tiện ích đang tắt'),
        tr('You can turn it off again in GNOME Extensions.', 'Có thể tắt lại trong GNOME Extensions.'),
        tr('Enable extension','Bật tiện ích')];
    case 'reload':
      return [tr('Extension installed','Đã cài tiện ích'),
        tr('On X11, press Alt+F2, type r and press Enter. Then check again.',
          'Trên X11, nhấn Alt+F2, gõ r rồi nhấn Enter. Sau đó kiểm tra lại.')];
    case 'relogin':
      return [tr('Extension installed','Đã cài tiện ích'),
        tr('Save your work, then sign out and back in when convenient. You can keep using Quota Pulse until then.',
          'Khi thuận tiện, lưu công việc rồi đăng xuất và đăng nhập lại. Trong lúc chờ, bạn vẫn dùng được Quota Pulse.')];
    case 'incomplete':
      return [tr('Incomplete installation','Thiếu tệp tiện ích'),
        tr('Check the existing extension files or reinstall the .deb package. No files were overwritten.',
          'Kiểm tra thư mục tiện ích hoặc cài lại gói .deb. Ứng dụng không ghi đè tệp cũ.')];
    case 'unknown':
      return [tr('GNOME did not respond','GNOME chưa phản hồi'),
        tr('Check again in a moment.', 'Vui lòng kiểm tra lại sau ít giây.')];
    default:
      return [tr('Widgets unavailable','Widget chưa khả dụng'),
        tr('Check Quota Pulse in GNOME Extensions.', 'Kiểm tra Quota Pulse trong GNOME Extensions.')];
  }
}

function dockDialog(state) {
  if (dockBusy || document.querySelector('#dock-dialog')) return;
  const tr = alertText;
  const install = state === 'missing';
  const [title, hint, action] = dockInfo(state);
  const dialog = el('dialog');
  dialog.id = 'dock-dialog';
  dialog.setAttribute('aria-labelledby','dock-title');
  dialog.setAttribute('aria-describedby','dock-description');
  const heading = el('h2','', action ? action + '?' : title);
  heading.id = 'dock-title';
  const text = el('p','', !action ? hint : install
    ? tr('Quota Pulse will copy its bundled GNOME extension to your user account. It runs in GNOME Shell, reads local quota and session data, and can show session titles. No download or administrator access is needed. You can enable it after GNOME loads it.',
         'Quota Pulse sẽ chép tiện ích GNOME đi kèm vào thư mục cá nhân. Tiện ích chạy trong GNOME Shell, đọc quota và thông tin phiên trên máy, có thể hiện tên phiên. Không cần tải thêm hay cấp quyền quản trị. Bạn có thể bật sau khi GNOME nạp tiện ích.')
    : tr('The extension runs in GNOME Shell. It reads local quota and session data and can show session titles on your desktop. You can turn it off in GNOME Extensions.',
         'Tiện ích chạy trong GNOME Shell, đọc quota và thông tin phiên trên máy, có thể hiện tên phiên trên màn hình. Bạn có thể tắt trong GNOME Extensions.'));
  text.id = 'dock-description';
  const controls = el('div');
  const cancel = el('button','ho-trigger',action ? tr('Not now','Để sau') : tr('Close','Đóng'));
  cancel.onclick = () => dialog.close();
  controls.append(cancel);
  if (action) {
    const confirm = el('button','ho-copy',action);
    controls.append(confirm);
    confirm.onclick = async () => {
      if (dockBusy) return;
      dockBusy = confirm.disabled = cancel.disabled = true;
      confirm.textContent = tr('Working…','Đang xử lý…');
      const result = await window.__TAURI__.core.invoke('setup_dock', {action: install ? 'install' : 'enable'}).catch(() => 'unknown');
      dockBusy = false;
      dialog.close();
      dockFeedback = '';
      if (install && (result === 'install_failed' || result === 'missing')) {
        dockFeedback = tr('Could not install. Check folder permissions and free space.', 'Không cài được. Kiểm tra quyền ghi và dung lượng trống.');
      } else if (result === 'disabled' && !install) {
        dockFeedback = tr('Still off. Check the main switch in GNOME Extensions.', 'Vẫn đang tắt. Kiểm tra công tắc chung trong GNOME Extensions.');
      }
      dockStatus = result === 'install_failed' ? 'missing' : result;
      if (result === 'reload' || result === 'relogin') localStorage.setItem('qp-dock-offer','pending');
      openPreferences.set('dock',true);
      renderSettings(false);
      const warning = document.querySelector('#dock-warning');
      if (warning) warning.style.display = widgetsAvailable() ? '' : 'none';
      if (widgetsAvailable() && settings.showDockWidget) {
        localStorage.setItem('qp-dock-offer','done');
        Desktop.notice(tr('Extension enabled','Đã bật tiện ích'));
      } else {
        alertPane = 'general';
        document.querySelector('button[data-view=settings]').click();
        (document.querySelector('#dock-setup') || document.querySelector('#dock-section > summary'))?.focus();
      }
    };
  }
  dialog.oncancel = e => { if (dockBusy) e.preventDefault(); };
  dialog.onclose = () => dialog.remove();
  dialog.append(heading,text,controls);
  document.body.append(dialog);
  dialog.showModal();
  cancel.focus();
}

async function offerDock() {
  const key = 'qp-dock-offer';
  if (localStorage.getItem(key) === 'done' || document.hidden) return;
  const state = await window.__TAURI__.core.invoke('dock_status').catch(() => 'unknown');
  if (!document.querySelector('#view-overview.active') || document.hidden) return;
  if (state === 'active' || state === 'standalone') localStorage.setItem(key,'done');
  if (!['missing','disabled','reload','relogin'].includes(state)) return;
  const stage = ['reload','relogin'].includes(state) ? 'pending' : state;
  if (localStorage.getItem(key) === stage) return;
  localStorage.setItem(key, stage);
  dockDialog(state);
}

// null: không dùng được tính năng nên không hiện nút.
// builtin=false là hook riêng của máy, chỉ cần đổi công tắc; builtin=true là hook của app.
let quotaPriority = null;
let priorityBusy = false;
let priorityPick = null; // Agent đang chọn trong khung xác nhận, null khi khung đóng.
let priorityErrors = [];
function syncPriority() {
  const sw = document.querySelector('#quota-priority');
  if (!sw || quotaPriority === null) return false;
  sw.classList.toggle('on', quotaPriority.enabled);
  sw.setAttribute('aria-checked', String(quotaPriority.enabled));
  if (quotaPriority.builtin && !quotaPriority.enabled) sw.setAttribute('aria-expanded', String(priorityPick !== null));
  else sw.removeAttribute('aria-expanded');
  if (priorityPick) sw.setAttribute('aria-controls', 'priority-panel');
  else sw.removeAttribute('aria-controls');
  return true;
}
function focusPriority() {
  document.querySelector('#quota-priority')?.focus({preventScroll:true});
}
function closePriorityPanel() {
  priorityPick = null;
  renderPriority();
  focusPriority();
}
function openPriorityPanel() {
  priorityErrors = [];
  priorityPick = new Set(quotaPriority.agents.map(a => a.id));
  renderPriority();
  const panel = document.querySelector('#priority-panel');
  panel?.querySelector('input')?.focus({preventScroll:true});
  panel?.scrollIntoView({block:'nearest'});
}
function priorityError({name, reason}) {
  const why = {
    invalid: alertText('the config file has a format error, so it was left unchanged', 'file cấu hình bị lỗi định dạng nên app giữ nguyên, chưa sửa'),
    write: alertText('could not save the config file', 'không lưu được file cấu hình'),
    changed: alertText('another program is editing the config file, try again', 'chương trình khác đang sửa file cấu hình, hãy thử lại'),
  }[reason] || reason;
  return name + ': ' + why + '.';
}
// Phần dưới dòng công tắc: khung xác nhận, danh sách đã thêm và lỗi. Chỉ dựng lại phần này.
function renderPriority() {
  const extra = document.querySelector('#priority-extra');
  if (!extra || !syncPriority()) return false;
  const tr = alertText;
  extra.replaceChildren();
  const {builtin, enabled, agents} = quotaPriority;
  if (builtin && enabled) {
    const added = agents.filter(a => a.installed);
    extra.append(el('small', '', tr('Hook added to ', 'Đã thêm hook vào ') + added.map(a => a.name).join(', ') + '.'));
    if (added.some(a => a.id === 'codex')) {
      extra.append(el('small', '', tr('Codex runs the hook only after you approve it: open Codex, type /hooks and approve the Quota Pulse hook.',
        'Codex chỉ chạy hook sau khi bạn duyệt: mở Codex, gõ /hooks rồi duyệt hook của Quota Pulse.')));
    }
  }
  if (priorityPick) {
    const panel = el('div', 'prio-panel');
    panel.id = 'priority-panel';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', tr('Add the quota reminder hook', 'Thêm hook nhắc quota'));
    panel.append(el('p', '', tr('Quota Pulse adds one command (a hook) to the config files below. When you send a message, the hook tells the agent which AI has plenty of weekly quota about to expire. It never switches AI for you.',
      'Quota Pulse ghi thêm một lệnh (hook) vào các file cấu hình bên dưới. Khi bạn nhắn tin, hook cho agent biết AI nào còn nhiều quota tuần sắp hết hạn. App không tự đổi AI.')));
    const add = el('button', 'ho-copy', tr('Add hook', 'Thêm hook'));
    add.type = 'button';
    add.disabled = priorityBusy || !priorityPick.size;
    add.onclick = () => applyPriority(true, [...priorityPick]);
    for (const agent of agents) {
      const row = el('label', 'prio-agent');
      const box = el('input');
      box.type = 'checkbox';
      box.value = agent.id;
      box.checked = priorityPick.has(agent.id);
      box.onchange = () => {
        if (box.checked) priorityPick.add(agent.id);
        else priorityPick.delete(agent.id);
        add.disabled = priorityBusy || !priorityPick.size;
      };
      const text = el('span');
      text.append(el('strong', '', agent.name), el('small', '', agent.path));
      row.append(box, text);
      panel.append(row);
    }
    const cancel = el('button', 'ho-trigger', tr('Cancel', 'Hủy'));
    cancel.type = 'button';
    cancel.onclick = closePriorityPanel;
    const actions = el('div', 'prio-actions');
    actions.append(cancel, add);
    panel.append(actions);
    panel.onkeydown = e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closePriorityPanel();
    };
    extra.append(panel);
  }
  for (const failure of priorityErrors) extra.append(el('small', 'error', priorityError(failure)));
  return true;
}
async function readPriority() {
  const next = await window.__TAURI__.core.invoke('priority_status').catch(() => null);
  quotaPriority = typeof next?.enabled === 'boolean' ? next : null;
  // Khung chỉ tồn tại khi hook của app đang tắt.
  if (!quotaPriority?.builtin || quotaPriority.enabled) priorityPick = null;
  else if (priorityPick) priorityPick = new Set(quotaPriority.agents.map(a => a.id).filter(id => priorityPick.has(id)));
}
async function checkPriority() {
  if (priorityBusy || document.hidden || !document.querySelector('#view-settings.active')) return;
  const before = JSON.stringify(quotaPriority);
  const shown = quotaPriority !== null;
  await readPriority();
  if (before === JSON.stringify(quotaPriority) || priorityBusy) return;
  priorityErrors = [];
  if (shown !== (quotaPriority !== null) || !renderPriority()) renderSettings(false);
}
async function applyPriority(enabled, agents) {
  if (priorityBusy) return;
  priorityBusy = true;
  const panel = document.querySelector('#priority-panel');
  panel?.querySelectorAll('button, input').forEach(node => node.disabled = true);
  const failures = await window.__TAURI__.core.invoke('set_priority', {enabled, agents})
    .then(list => list || [], () => null);
  await readPriority();
  priorityBusy = false;
  priorityPick = null;
  priorityErrors = failures || [];
  if (!renderPriority()) renderSettings(false);
  focusPriority();
  if (priorityErrors.length) {
    Desktop.notice(priorityErrors.map(priorityError).join(' '));
  } else if (!failures || quotaPriority?.enabled !== enabled) {
    Desktop.notice(alertText('Could not change “Surplus quota first”', 'Chưa đổi được “Ưu tiên quota dư”'));
  } else if (quotaPriority.builtin) {
    Desktop.notice(enabled ? alertText('Hook added', 'Đã thêm hook') : alertText('Hook removed', 'Đã gỡ hook'));
  }
}
function togglePriority() {
  if (priorityBusy || quotaPriority === null) return;
  // Hook của app: bật phải qua khung xác nhận, chưa đổi công tắc.
  if (quotaPriority.builtin && !quotaPriority.enabled) {
    if (priorityPick) closePriorityPanel();
    else openPriorityPanel();
    return;
  }
  applyPriority(!quotaPriority.enabled);
}

async function checkDock() {
  if (dockBusy || checkingDock || document.hidden || !document.querySelector('#view-settings.active')) return;
  checkingDock = true;
  try {
    const next = await window.__TAURI__.core.invoke('dock_status').catch(() => 'unknown');
    if (dockBusy || !next || next === dockStatus) return;
    dockFeedback = '';
    dockStatus = next;
    renderSettings(false);
    const warning = document.querySelector('#dock-warning');
    if (warning) warning.style.display = widgetsAvailable() ? '' : 'none';
  } finally {
    checkingDock = false;
  }
}

let donutRange = '1d';
const donutCache = { '1d': null, '7d': null };
const donutLoading = new Set();
const donutRetryAt = new Map();

function dict() {
  return I18N[settings.language === 'vi' ? 'vi' : 'en'];
}

function t(key, arg) {
  const val = dict()[key];
  return typeof val === 'function' ? val(arg) : val;
}
window.__qwT = t;

function applyStaticLabels() {
  const d = dict();
  document.documentElement.lang = settings.language === 'vi' ? 'vi' : 'en';
  Pulse.labels();
  window.refreshReportDates();
  const note = document.querySelector('#settings-note');
  if (note) note.textContent = d.saveNote;
}

function el(tag, cls, txt) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (cls === 'chev') node.setAttribute('aria-hidden','true');
  if (tag === 'button' && cls?.startsWith('s-opt')) node.setAttribute('aria-pressed',String(cls.includes(' on')));
  if (txt != null) node.textContent = txt;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function shortDate(d) {
  if (settings.language === 'vi') return [d.getDate(),d.getMonth()+1,d.getFullYear()].map(n=>String(n).padStart(2,'0')).join('/');
  return d.toLocaleDateString('en-US',{day:'numeric',month:'short'});
}
function localTime(ms, date=false) {
  if (!Number.isFinite(ms)) return '—';
  const d=new Date(ms);
  return (date ? shortDate(d)+', ' : '')+d.toLocaleTimeString(dict().locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
}
function fmtDateLocal(d) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

function fmtIdle(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  if (sec < 60) return '<1m';
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h${m % 60 ? `${m % 60}m` : ''}` : `${Math.floor(h / 24)}d`;
}

function fmtTok(val) {
  if (!Number.isFinite(val)) return '—';
  if (val >= 1e9) return `${(val / 1e9).toFixed(1)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M`;
  if (val >= 1e3) return `${(val / 1e3).toFixed(1)}k`;
  return String(Math.round(val));
}

function fmtReset(resetsAt) {
  const ms = Date.parse(resetsAt ?? '');
  if (!Number.isFinite(ms) || ms <= 86400000) return t('noReset');
  const clock = new Date(ms).toLocaleTimeString(dict().locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const totalMin = Math.max(0, Math.ceil((ms - Date.now()) / 60000));
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  const cd = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
  return alertText('Reset ','Cấp lại ') + (settings.resetDisplay === 'clock' ? `${clock} (${cd})` : `${cd} · ${clock}`);
}

function cycleRemRatio(windowId, resetsAt) {
  const ms = Date.parse(resetsAt ?? '');
  if (!Number.isFinite(ms) || ms <= Date.now()) return null;
  const cycle = windowId === 'session' ? 5 * 3600 * 1000 : windowId === 'weekly' ? 7 * 24 * 3600 * 1000 : null;
  if (!cycle) return null;
  return Math.max(0, Math.min(1, (ms - Date.now()) / cycle));
}

function pacingPct(windowId, resetsAt) {
  if (!settings.showPacing) return null;
  const remRatio = cycleRemRatio(windowId, resetsAt);
  if (remRatio == null) return null;
  return settings.usageDisplay === 'used' ? (1 - remRatio) * 100 : remRatio * 100;
}

// Điểm phần trăm còn lại so với nhịp đều. Âm là đang dùng nhanh hơn nhịp.
function paceDelta(windowId, resetsAt, percentRemaining) {
  const remRatio = cycleRemRatio(windowId, resetsAt);
  return remRatio == null || !Number.isFinite(percentRemaining) ? null : Math.round(percentRemaining - remRatio * 100);
}

function applyTheme() {
  Desktop.theme();
}

/* --- Hero Donut Tokens --- */
function renderDonut() {
  const root = document.querySelector('#hero-donut');
  if (!root) return;
  const refocus = root.contains(document.activeElement);
  root.replaceChildren();

  const cached = donutCache[donutRange];
  const totals = { codex: null, claude: null, antigravity: null };
  let totalTok = null;

  if (cached?.data?.providers) {
    for (const p of cached.data.providers) {
      const id = String(p.provider || '').toLowerCase();
      const tok = p.tokens?.total;
      if (!Number.isFinite(tok)) continue;
      if (!ORDER.includes(id)) continue;
      totals[id] = (totals[id] ?? 0) + tok;
      totalTok = (totalTok ?? 0) + tok;
    }
  }

  const wrap = el('div', 'donut-wrap');
  const svg = svgEl('svg', { class: 'donut-svg', viewBox: '0 0 80 80' });
  const r = 31;
  const C = 2 * Math.PI * r;
  svg.append(svgEl('circle', { class: 'donut-track', cx: 40, cy: 40, r }));

  const activeSlices = ORDER.filter((id) => totals[id] > 0);
  if (totalTok > 0 && activeSlices.length) {
    const gap = activeSlices.length > 1 ? 1.4 : 0;
    let offset = 0;
    for (const id of activeSlices) {
      const frac = totals[id] / totalTok;
      const rawLen = frac * C;
      const segLen = Math.max(1, rawLen - gap);
      svg.append(svgEl('circle', {
        class: 'donut-seg',
        cx: 40,
        cy: 40,
        r,
        stroke: DONUT_COLORS[id],
        'stroke-dasharray': `${segLen.toFixed(2)} ${(C - segLen).toFixed(2)}`,
        'stroke-dashoffset': (-offset).toFixed(2),
      }));
      offset += rawLen;
    }
  }
  wrap.append(svg);

  const totalTxt = cached ? fmtTok(totalTok) : (donutLoading.has(donutRange) ? '…' : '—');
  const center = el('div', 'donut-center');
  center.append(el('span', 'donut-total', totalTxt));
  wrap.append(center);
  document.querySelector('#tokens-title').textContent = donutRange === '1d' ? t('donut1d') : t('donut7d');
  root.append(wrap);

  const info = el('div', 'hero-info');
  const toggle = el('div', 's-seg');
  for (const key of ['1d', '7d']) {
    const btn = el('button', donutRange === key ? 's-opt on' : 's-opt', key.toUpperCase());
    btn.type = 'button';
    btn.onclick = () => {
      if (donutRange === key) return;
      donutRange = key;
      renderDonut();
      loadDonutData(false);
    };
    toggle.append(btn);
  }

  const legend = el('div', 'donut-legend');
  for (const id of ORDER) {
    const row = el('div', 'legend-row');
    const left = el('div', 'legend-left');
    left.append(el('span', `dot ${id}`), el('span', '', SHORT_NAMES[id]));
    const val = totals[id];
    const pct = val != null && totalTok > 0 ? ` (${Math.round((val / totalTok) * 100)}%)` : '';
    const rightTxt = cached ? fmtTok(val) : '—';
    row.title = pct;
    row.append(left, el('span', 'donut-val', rightTxt));
    legend.append(row);
  }
  info.append(legend);

  if (donutRetryAt.has(donutRange)) {
    info.append(el('div', 'hero-meta', cached
      ? alertText('Last saved report · Retry with Refresh', 'Báo cáo cũ · Bấm Làm mới để thử lại')
      : alertText('Report unavailable · Retry with Refresh', 'Thiếu báo cáo · Bấm Làm mới để thử lại')));
  }
  root.append(info, toggle);
  if (refocus) toggle.querySelector('.on').focus({preventScroll: true});
}

async function loadDonutData(force = false) {
  const key = donutRange;
  const cached = donutCache[key];
  if (!force && cached && Date.now() - cached.ts < 60000) return;

  if (donutLoading.has(key) || (!force && Date.now() < (donutRetryAt.get(key) ?? 0))) return;
  donutLoading.add(key);
  renderDonut();
  try {
    const end = new Date();
    const start = new Date();
    if (key === '7d') start.setDate(start.getDate() - 6);
    const raw = await window.__TAURI__.core.invoke('run_report', {
      args: [
        '--from', fmtDateLocal(start),
        '--to', fmtDateLocal(end),
        '--offset', String(-new Date().getTimezoneOffset()),
      ],
    });
    donutCache[key] = { ts: Date.now(), data: JSON.parse(raw) };
    donutRetryAt.delete(key);
  } catch (_) {
    donutRetryAt.set(key, Date.now() + 60000);
  } finally {
    donutLoading.delete(key);
    renderDonut();
  }
}

function runwayLabel(info) {
  if (!info?.end) return '';
  if (!info.early) return alertText('On track until reset', 'Đủ dùng tới lần cấp lại');
  const minutes = Math.max(1, Math.ceil((info.end - Date.now()) / 60000));
  const time = minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
  return alertText('May run out in ~', 'Có thể hết sau ~') + time;
}

// Thống nhất một trạng thái ngắn cho mỗi hạn mức. `sev` tô số và thanh, `cls` tô dòng trạng thái.
// Cảnh báo luôn có ký hiệu và chữ đi kèm. `extra` là dòng phụ, chỉ có khi "Mở xài nốt" trùng với một rủi ro.
function meterState(p, w, note) {
  if (p.stale || p.error) return {sev: '', cls: '', text: ''};
  const spend = note ? alertText('Use up the last ', 'Mở xài nốt ') + note : '';
  if (!Number.isFinite(w.percentRemaining)) return {sev: '', cls: spend ? 'ok' : '', text: spend};
  const rem = Math.max(0, Math.min(100, w.percentRemaining));
  const lowCrit = Number.isFinite(Number(settings.lowQuotaPercent)) ? Number(settings.lowQuotaPercent) : 20;
  const delta = paceDelta(w.id, w.resetsAt, rem);
  const over = delta != null && delta <= -5;
  const insight = quotaInsight(p, w);
  const calm = spend && !over && rem > 0;
  const sev = calm ? '' : rem < lowCrit ? 'crit' : rem < Math.min(100, lowCrit + 15) ? 'warn' : '';
  const risk = text => ({sev, cls: sev === 'crit' ? 'crit' : 'warn', text, extra: spend});
  if (rem === 0) return {sev, cls: 'crit', text: alertText('Used up', 'Đã hết')};
  if (insight?.early) return risk(runwayLabel(insight));
  if (over && settings.showPacing) return risk(t('paceBehind', delta));
  if (calm) return {sev, cls: 'ok', text: spend};
  if (sev) return risk(sev === 'crit' ? alertText('Low quota', 'Sắp hết quota') : alertText('Running low', 'Còn ít quota'));
  if (delta != null && settings.showPacing) {
    return delta >= 5 ? {sev, cls: 'ok', text: t('paceAhead', delta)} : {sev, cls: '', text: t('paceEven')};
  }
  return {sev, cls: '', text: runwayLabel(insight)};
}

const SYMBOLS = {warn: '▲', crit: '!'};
function statusLine(cls, state, text) {
  const node = el('div', state ? `${cls} ${state}` : cls);
  if (SYMBOLS[state]) {
    const mark = el('span', 'sym', SYMBOLS[state]);
    mark.setAttribute('aria-hidden', 'true');
    node.append(mark);
  }
  node.append(el('span', '', text));
  return node;
}

const windowName = id => id === 'session' ? alertText('Session', 'Phiên')
  : id === 'weekly' ? alertText('Week', 'Tuần') : id.toUpperCase();

function quotaRates(p, w) {
  const paused = p.stale || p.error;
  const burn = paused ? null : (p.activity?.tempMetrics?.quotaBurnPerHour ?? {})[w.id];
  // Tính theo phút như giờ đếm ngược. Nếu theo giây, thẻ bị dựng lại mỗi lượt làm mới và nuốt mất cú bấm.
  const hours = Math.ceil((Date.parse(w.resetsAt) - Date.now()) / 60000) / 60;
  const safe = hours > 0 && !paused && Number.isFinite(w.percentRemaining)
    ? Math.floor(Math.max(0, Math.min(100, w.percentRemaining)) / hours * 100) / 100 : null;
  return {burn: Number.isFinite(burn) ? `${Math.round(burn * 10) / 10} pp/h` : '—', safe: safe == null ? '—' : String(safe)};
}

function buildMeter(p, w, note) {
  const paused = p.stale || p.error;
  const known = Number.isFinite(w.percentRemaining);
  const rem = known ? Math.max(0, Math.min(100, w.percentRemaining)) : null;
  const state = meterState(p, w, note?.text);
  const item = el('div', paused ? 'meter paused' : 'meter');
  item.dataset.window = w.id;

  const top = el('div', 'meter-top');
  const big = el('span', state.sev ? `meter-big ${state.sev}` : 'meter-big');
  const label = quotaLabel(rem, settings);
  const split = label.indexOf(' ');
  big.append(el('b', '', split < 0 ? label : label.slice(0, split)));
  if (split > 0) big.append(' ', el('small', '', label.slice(split + 1)));
  top.append(el('span', 'meter-lbl', windowName(w.id)), big);

  const gauge = el('div', 'gauge');
  gauge.title = label;
  const fill = el('div', state.sev ? `gauge-fill ${state.sev}` : 'gauge-fill');
  fill.style.width = (known ? settings.usageDisplay === 'used' ? 100 - rem : rem : 0) + '%';
  gauge.append(fill);
  const tick = paused || !known ? null : pacingPct(w.id, w.resetsAt);
  if (Number.isFinite(tick)) {
    const needle = el('span', 'gauge-needle');
    // Làm tròn để vạch trôi từng giây không khiến thẻ phải dựng lại.
    needle.style.left = `${Math.max(1, Math.min(99, Math.round(tick)))}%`;
    gauge.append(needle);
    gauge.title = label + ' · ' + alertText('Marker: even pace', 'Vạch: nhịp dùng đều');
  }

  const sub = el('div', 'meter-sub');
  const resetsAt = w.resetsAt ?? note?.resetsAt;
  sub.append(el('span', 'meter-reset', paused && !note ? alertText('Last reading', 'Lần đọc cuối')
    : known || resetsAt ? fmtReset(resetsAt) : alertText('No data', 'Chưa có dữ liệu')));
  if (known && !paused) {
    const {burn, safe} = quotaRates(p, w);
    const rates = el('span', 'meter-rates', `Burn ${burn} · Safe Burn ${safe}`);
    rates.title = ratesHint();
    sub.append(rates);
  }
  item.append(top, gauge, sub);
  if (state.text) item.append(statusLine('meter-state', state.cls, state.text));
  if (state.extra || paused && note) item.append(statusLine('meter-state', 'ok', alertText('Use up the last ', 'Mở xài nốt ') + note.text));
  return item;
}

const ratesHint = () => alertText('Percentage points per hour · Safe Burn lasts until reset',
  'Điểm % mỗi giờ · Safe Burn là mức đủ đến lần cấp lại');

function cacheState(p) {
  const act = p.activity ?? {};
  const m = act.tempMetrics ?? {};
  const coldSecs = (Number(settings.coldRiskMinutes) || 5) * 60;
  const warmPct = Number.isFinite(Number(settings.warmCachePercent)) ? Number(settings.warmCachePercent) : 75;
  const coldPct = Number.isFinite(Number(settings.coldCachePercent)) ? Number(settings.coldCachePercent) : 40;
  const isColdRisk = Number.isFinite(m.idleSeconds) ? m.idleSeconds > coldSecs : m.coldRisk === true;
  if (isColdRisk) {
    const warn = !Number.isFinite(m.idleSeconds) || m.idleSeconds < Math.max(3600, coldSecs * 2);
    return {label: warn ? 'COLD-RISK' : alertText('Idle', 'Nghỉ'), warn};
  }
  if (Number.isFinite(m.cacheHitPercent)) {
    if (m.cacheHitPercent >= Math.max(95, warmPct)) return {label: 'HOT', warn: false};
    if (m.cacheHitPercent >= warmPct) return {label: 'WARM', warn: false};
    return m.cacheHitPercent < coldPct ? {label: 'COLD', warn: true} : {label: 'OK', warn: false};
  }
  return {label: act.temp ? String(act.temp).toUpperCase() : 'READY', warn: false};
}

// Phần mở rộng: Burn, Safe Burn, đường 30 phút theo từng hạn mức và chỉ số cache của agent.
function buildDetails(p, windows, cache) {
  const m = p.activity?.tempMetrics ?? {};
  const more = el('div', 'card-more');
  const rates = el('div', 'more-rates');
  for (const w of windows) {
    const col = el('div', 'more-col');
    const {burn, safe} = quotaRates(p, w);
    const row = (key, value) => {
      const line = el('div', 'more-row');
      line.append(el('span', '', key), typeof value === 'string' ? el('b', '', value) : value);
      return line;
    };
    const burnRow = row('Burn', burn), safeRow = row('Safe Burn', safe === '—' ? safe : safe + ' pp/h');
    burnRow.title = safeRow.title = ratesHint();
    burnRow.classList.add('more-burn');
    safeRow.classList.add('more-burn');
    col.append(el('strong', '', windowName(w.id)), burnRow, safeRow);
    const line = trendLine(quotaInsight(p, w)?.samples ?? [], settings.usageDisplay === 'used');
    if (line) {
      const desc = Math.round(line.first) + '% → ' + Math.round(line.last) + '% ' + quotaLabel(0, settings).split(' ').slice(1).join(' ');
      const svg = svgEl('svg', {viewBox: '0 0 64 16', width: 64, height: 16, role: 'img', 'aria-label': desc});
      const title = svgEl('title');
      title.textContent = desc;
      svg.append(title, svgEl('polyline', {points: line.points, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6}));
      col.append(row(line.minutes + alertText(' min', ' phút'), svg));
    }
    rates.append(col);
  }
  const ctxWarnPct = Number.isFinite(Number(settings.contextWarnPercent)) ? Number(settings.contextWarnPercent) : 80;
  const pct = value => Number.isFinite(value) ? `${Math.round(value * 10) / 10}%` : '—';
  const grid = el('div', 'readout-grid');
  for (const [key, value, warn] of [
    [alertText('State', 'Trạng thái'), cache.label, cache.warn],
    ['Cache hit', pct(m.cacheHitPercent), false],
    ['Idle', fmtIdle(m.idleSeconds), false],
    ['Context', pct(m.contextPercent), Number.isFinite(m.contextPercent) && m.contextPercent >= ctxWarnPct],
    ['Tok / turn', fmtTok(m.tokensPerTurn), false],
  ]) {
    const cell = el('div', 'readout-cell');
    cell.append(el('span', 'r-k', key), warn ? statusLine('r-v', 'warn', value) : el('div', 'r-v', value));
    grid.append(cell);
  }
  more.append(rates, grid);
  return more;
}

// `row` là một dòng của Pulse.rows(). `noteFor(window)` trả lời nhắc "Mở xài nốt" còn hiệu lực.
function buildProviderCard(row, noteFor, stamp) {
  const {id, fresh} = row;
  const p = fresh ? row.p : {...row.p, stale: true, activity: {}};
  const card = el('article', 'source ' + id);
  card.id = 'source-' + id;

  const found = (p.windows ?? []).filter(w => Number.isFinite(w.percentRemaining));
  const main = ['session', 'weekly'].map(key => found.find(w => w.id === key) ?? {id: key});
  const windows = [...main, ...found.filter(w => !main.includes(w))];
  const hasData = found.length > 0;
  const cache = cacheState(p);

  const head = el(fresh ? 'button' : 'div', 'card-head');
  const name = el('strong');
  name.append(el('i', 'dot ' + id), el('span', '', NAMES[id]));
  head.append(name);
  if (fresh && cache.warn) {
    const idle = fmtIdle(p.activity?.tempMetrics?.idleSeconds);
    const chip = statusLine('chip', 'warn', cache.label + (idle === '—' ? '' : ' · ' + idle));
    chip.title = alertText('Cache may be cold. Open details for cache and context.', 'Cache có thể đã nguội. Mở chi tiết để xem cache và ngữ cảnh.');
    head.append(chip);
  } else if (!fresh && hasData) head.append(statusLine('chip', 'warn', stamp));
  else if (stamp) head.append(el('small', '', stamp));
  card.append(head);

  const notes = Object.fromEntries(main.map(w => [w.id, noteFor(w.id)]));
  if (!hasData && !Object.values(notes).some(Boolean)) {
    const body = el('div', 'card-empty');
    body.append(el('div', '', t('quotaNoData', p.error || (id === 'antigravity' ? 'CLI agy /usage' : t('providerQuotaSrc')))));
    if (id === 'claude') body.append(el('div', '', t('desktopUsage')));
    card.append(body);
  } else {
    const meters = el('div', 'meters');
    for (const w of windows) meters.append(buildMeter(p, w, notes[w.id]));
    card.append(meters);
    if (p.stale && p.error) card.append(statusLine('card-note', 'warn', p.error));
    if (p.quotaSource === 'desktop') card.append(el('div', 'card-note', t('desktopReset')));
  }

  if (fresh) {
    const key = 'qp-more-' + id;
    const more = buildDetails(p, windows, cache);
    more.id = 'more-' + id;
    more.hidden = localStorage.getItem(key) !== 'open';
    head.type = 'button';
    head.append(el('span', 'chev'));
    head.setAttribute('aria-controls', more.id);
    head.setAttribute('aria-expanded', String(!more.hidden));
    head.title = alertText('Burn, 30-minute trend and cache', 'Burn, diễn biến 30 phút và cache');
    head.onclick = () => {
      more.hidden = !more.hidden;
      head.setAttribute('aria-expanded', String(!more.hidden));
      localStorage.setItem(key, more.hidden ? 'closed' : 'open');
    };
    card.append(more);
  }
  return card;
}

function renderOverview() {
  Pulse.render();
}

function renderAgentIcon(provider) {
  const wrap = el('div', 'agent-icon-wrap');
  const svg = svgEl('svg', { class: `agent-svg ${provider}`, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  if (provider === 'codex') {
    svg.append(
      svgEl('polygon', { points: '12 2 21 7 21 17 12 22 3 17 3 7 12 2' }),
      svgEl('circle', { cx: 12, cy: 12, r: 3 }),
    );
  } else if (provider === 'claude') {
    for (const [x1, y1, x2, y2] of [
      [12, 3, 12, 21],
      [3, 12, 21, 12],
      [5.6, 5.6, 18.4, 18.4],
      [18.4, 5.6, 5.6, 18.4],
    ]) {
      svg.append(svgEl('line', { x1, y1, x2, y2 }));
    }
  } else {
    svg.append(
      svgEl('path', { d: 'M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2Z' }),
    );
  }
  wrap.append(svg);
  return wrap;
}

function renderActivity() {
  const list = document.querySelector('#activity-list');
  const summary = document.querySelector('#act-summary');
  if (!list) return;
  const create = document.querySelector('#ho-new');
  create.hidden = false;
  create.textContent = alertText('New handoff', 'Tạo bàn giao');
  create.onclick = () => Pulse.transfer(null);

  // Giữ thứ tự Tab khi danh sách được cập nhật lúc đang chọn phiên.
  const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.session : null;
  list.replaceChildren();

  const all = latestSnapshot?.recentSessions ?? [];
  const filtered = all.filter((s) => settings.enabledProviders.includes(s.provider));
  if (summary) summary.textContent = t('actSummary', filtered.length);

  if (!filtered.length) {
    list.append(el('div', 'empty-box', t('actEmpty')));
    return;
  }

  const badgeText = (st) => {
    if (st === 'working') return t('actStatusWorking');
    if (st === 'waiting') return t('actStatusWaiting');
    if (st === 'cold_risk') return t('actStatusCold');
    if (st === 'completed') return t('actStatusDone');
    return t('actStatusIdle');
  };
  const stepText = (st) => {
    if (st === 'working') return t('actStepWorking');
    if (st === 'completed') return t('actStepDone');
    return t('actStepWaiting');
  };

  const coldSecs = (Number(settings.coldRiskMinutes) || 5) * 60;
  for (const s of filtered) {
    let effStatus = s.status;
    if (Number.isFinite(s.idleSeconds)) {
      const liveCold = s.idleSeconds > coldSecs && s.idleSeconds < Math.max(3600,coldSecs*2);
      if (effStatus === 'idle' && liveCold) effStatus = 'cold_risk';
      else if (effStatus === 'cold_risk' && !liveCold) effStatus = 'idle';
    }
    const card = el('article', 'act-card');
    card.append(renderAgentIcon(s.provider));

    const main = el('div', 'act-main');
    const top = el('div', 'act-top');
    top.append(el('span', 'act-title', settings.privacyMode ? SHORT_NAMES[s.provider] : s.title), statusLine('act-badge ' + effStatus, effStatus === 'cold_risk' ? 'warn' : '', badgeText(effStatus)));
    main.append(top);

    const metaParts = settings.privacyMode ? [] : [SHORT_NAMES[s.provider] || s.provider];
    if (!settings.privacyMode && Handoff.shortId(s)) metaParts.push(Handoff.shortId(s));
    if (s.model) metaParts.push(s.model);
    metaParts.push(s.idleSeconds < 60 ? alertText('just now', 'vừa xong') : fmtIdle(s.idleSeconds));
    if (Number.isFinite(s.cacheHitPercent)) {
      metaParts.push(`Cache ${Math.round(s.cacheHitPercent)}%`);
    }
    main.append(el('div', 'act-meta', metaParts.join(' · ')));

    const preview = !settings.privacyMode && settings.showPromptPreview && s.promptPreview ? s.promptPreview : stepText(effStatus);
    main.append(el('div', 'act-prompt', preview));

    if (s.subagentCount > 0) {
      main.append(el('div', 'act-sub', t('actSubagents', s.subagentCount)));
    }
    if (!settings.privacyMode) {
      const handoff = el('button', 'ho-trigger', alertText('Handoff', 'Bàn giao'));
      handoff.type = 'button';
      handoff.dataset.session = s.id;
      handoff.setAttribute('aria-label', [handoff.textContent,s.title,Handoff.shortId(s)].filter(Boolean).join(' · '));
      handoff.onclick = () => Pulse.transfer(s);
      top.append(handoff);
    }
    card.append(main);
    list.append(card);
    if (focusedId && focusedId === s.id) main.querySelector('.ho-trigger')?.focus({preventScroll:true});
  }
}

/* --- Settings --- */
// Lưu theo thứ tự, chỉ xác nhận chế độ riêng tư sau khi ghi thành công.
let settingsQueue = Promise.resolve();
let saveFailed = false;
function persistSettings(patch) {
  settingsQueue = settingsQueue.then(async () => {
    try {
      settings = await window.__TAURI__.core.invoke('save_settings', {settings: {...settings, ...patch}});
      saveFailed = false;
    } catch (_) {
      saveFailed = true;
      Desktop.notice(t('saveErr'));
      document.querySelector('#status').textContent = t('saveErr');
    }
    applyTheme();
    applyStaticLabels();
    // Đổi chế độ màu không dựng lại tab Cảnh báo, giữ vị trí cuộn và ô đang nhập.
    renderSettings(!('appearance' in patch));
    renderDonut();
    renderOverview();
    renderActivity();
    if (saveFailed) document.querySelector('#settings-note').textContent = t('saveErr');
    if (patch.language || patch.usageDisplay) {
      Desktop.plot();
      document.querySelector('#handoff')?.dispatchEvent(new Event('quota-preferences'));
    }
    if (patch.language && window.__rerenderQuotaReport) window.__rerenderQuotaReport();
  });
  return settingsQueue;
}

const openPreferences = new Map();

function preferenceGroup(root, key, title, initiallyOpen = true, caption = '') {
  const group = el('details', 'pref-group');
  const summary = el('summary', '', title);
  if (caption) summary.append(el('small', '', caption));
  group.open = openPreferences.get(key) ?? initiallyOpen;
  group.ontoggle = () => {
    if (group.isConnected) openPreferences.set(key, group.open);
  };
  group.append(summary);
  root.append(group);
  return group;
}

function renderSettings(updateNav = true) {
  if (updateNav) renderAlertNav();
  const root = document.querySelector('#settings-list');
  const tr = alertText;
  root.replaceChildren();
  let list;

  const addSeg = (title, desc, key, options, current = settings[key]) => {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const seg = el('div', 's-seg');
    seg.setAttribute('role','group');
    seg.setAttribute('aria-label',title);
    for (const [val, lbl] of options) {
      const btn = el('button', current === val ? 's-opt on' : 's-opt', lbl);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(current === val));
      btn.onclick = () => persistSettings({ [key]: val });
      seg.append(btn);
    }
    row.append(left, seg);
    list.append(row);
  };

  const addSwitch = (title, desc, key) => {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const sw = el('button', settings[key] ? 'sw on' : 'sw');
    sw.type = 'button';
    sw.setAttribute('aria-label', title);
    sw.setAttribute('role','switch');
    sw.setAttribute('aria-checked', String(settings[key]));
    sw.onclick = () => persistSettings({ [key]: !settings[key] });
    row.append(left, sw);
    list.append(row);
  };

  const addMulti = (title, desc, key) => {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const seg = el('div', 's-multi');
    for (const id of ORDER) {
      const on = settings[key].includes(id);
      const btn = el('button', on ? 's-opt on' : 's-opt', SHORT_NAMES[id]);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(on));
      btn.disabled = key === 'pinnedProviders' && !settings.enabledProviders.includes(id);
      btn.onclick = () => {
        const cur = [...settings[key]];
        const next = cur.includes(id) ? (cur.length > 1 ? cur.filter((x) => x !== id) : cur) : [...cur, id];
        persistSettings({ [key]: next });
      };
      seg.append(btn);
    }
    row.append(left, seg);
    list.append(row);
  };

  const addNumber = (title, desc, key, min, max, unit) => {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const wrap = el('div', 's-num-wrap');
    const input = el('input', 's-num');
    input.setAttribute('aria-label',title);
    input.type = 'number';
    input.min = String(min);
    input.max = String(max);
    input.step = '1';
    input.value = String(settings[key]);
    const commit = () => {
      const parsed = Math.round(Number(input.value));
      if (!Number.isFinite(parsed)) {
        input.value = String(settings[key]);
        return;
      }
      const clamped = Math.min(max, Math.max(min, parsed));
      const patch = { [key]: clamped };
      if (key === 'warmCachePercent' && settings.coldCachePercent >= clamped) {
        patch.coldCachePercent = Math.max(0, clamped - 1);
      } else if (key === 'coldCachePercent' && clamped >= settings.warmCachePercent) {
        patch.coldCachePercent = Math.max(0, settings.warmCachePercent - 1);
      }
      input.value = String(patch[key]);
      persistSettings(patch);
    };
    input.onchange = commit;
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
        input.blur();
      }
    };
    wrap.append(input, el('span', 's-unit', unit));
    row.append(left, wrap);
    list.append(row);
  };

  const addSelect = (title, desc, key, choices) => {
    const row = el('label', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const select = el('select', 'dock-select');
    select.setAttribute('aria-label', title);
    for (const [value, text] of choices) select.add(new Option(text, value));
    select.value = settings[key];
    select.onchange = () => persistSettings({[key]: select.value});
    row.append(left, select);
    list.append(row);
  };
  list = preferenceGroup(root, 'quota', tr('Quota display', 'Hiển thị quota'));
  addMulti(tr('Providers','Nguồn theo dõi'), '', 'enabledProviders');
  addSeg(tr('Percentage display','Hiển thị phần trăm'), tr('App, Dock, tray and shared text','Ứng dụng, Dock, khay và nội dung chia sẻ'), 'usageDisplay', [['left', tr('Left','Còn')], ['used', tr('Used','Đã dùng')]]);
  addSeg(tr('Reset time','Giờ cấp lại'), '', 'resetDisplay', [['countdown', '3h14m'], ['clock', '13:28']]);
  addSwitch(tr('Pace marker','Vạch nhịp sử dụng'), '', 'showPacing');
  if (quotaPriority !== null) {
    const title = tr('Surplus quota first','Ưu tiên quota dư');
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', tr('Lets agents know which AI has plenty of weekly quota about to expire','Cho agent biết AI nào còn nhiều quota tuần sắp hết hạn')));
    const sw = el('button', 'sw');
    sw.id = 'quota-priority';
    sw.type = 'button';
    sw.setAttribute('role','switch');
    sw.setAttribute('aria-label', title);
    sw.onclick = togglePriority;
    row.append(left, sw);
    const extra = el('div', 'prio-extra');
    extra.id = 'priority-extra';
    list.append(row, extra);
    renderPriority();
  }

  if (dockStatus !== 'unsupported') {
    list = preferenceGroup(root, 'dock', 'Dock Widgets');
    list.id = 'dock-section';
    const notice = (title, hint) => {
      const row = el('div', 's-row');
      const info = el('div');
      info.append(el('strong', '', title), el('small', '', hint));
      row.append(info);
      list.append(row);
      return row;
    };
    if (!widgetsAvailable()) {
      const [title,hint,action] = dockInfo(dockStatus);
      const row = notice(title, dockFeedback || hint);
      row.setAttribute('role','status');
      const button = el('button',action ? 'ho-copy' : 'ho-trigger',action || tr('Check again','Kiểm tra lại'));
      button.id = 'dock-setup';
      button.onclick = async () => {
        if (action) return dockDialog(dockStatus);
        button.disabled = true;
        await checkDock();
        button.disabled = false;
        if (button.isConnected) Desktop.notice(tr('Status unchanged','Trạng thái chưa thay đổi'));
      };
      row.append(button);
    } else {
      if (!settings.showDockWidget) {
        notice(tr('Widgets hidden','Đang ẩn widget'),
          tr('Turn on Dock Widget in the tray menu.', 'Bật Widget Dock trong menu khay hệ thống.'));
      }
      if (dockStatus === 'standalone') {
        notice(tr('Standalone widgets','Widget độc lập'),
          tr('Enable Ubuntu Dock or Dash to Dock to match its background.',
            'Bật Ubuntu Dock hoặc Dash to Dock để đồng bộ màu nền.'));
      }
      addSeg(tr('When no AI app is active','Khi rời ứng dụng AI'), '', 'unfocusMode',
        [['pinned', tr('Pin','Ghim')], ['collapse', tr('Bar','Thu gọn')], ['last', tr('Last','Gần nhất')]]);
      if (settings.unfocusMode === 'pinned') {
        addMulti(tr('Pinned providers','Nguồn ghim'), '', 'pinnedProviders');
        list.lastElementChild.classList.add('dependent');
      }
      addSeg(tr('Dock on the left or right','Dock ở cạnh trái hoặc phải'),
        tr('In the Dock moves to the top bar when there is no room. Top bar uses the main display.',
          'Trong Dock chuyển lên thanh trên khi hết chỗ. Thanh trên chỉ có ở màn hình chính.'), 'sideDock',
        [['top', tr('Top bar','Thanh trên')], ['bottom', tr('Bottom bar','Thanh dưới')], ['dock', tr('In the Dock','Trong Dock')]],
        settings.sideDock ?? 'top');
      addSelect(tr('Widget density','Mật độ widget'), '', 'dockDensity',
        [['auto', tr('Auto', 'Tự động')], ['full', tr('Full', 'Đầy đủ')], ['compact', tr('Compact', 'Thu gọn')], ['minimal', tr('Minimal', 'Tối giản')]]);
      const screens = [['primary', tr('Primary', 'Màn hình chính')], ['focus', tr('Follow window', 'Theo cửa sổ')]];
      for (let n = 1; n <= monitorCount; n++) screens.push([String(n), tr('Display ', 'Màn hình ') + n]);
      if (!screens.some(([v]) => v === settings.dockMonitor)) screens.push([settings.dockMonitor, tr('Disconnected', 'Đã ngắt kết nối')]);
      addSelect(tr('Display','Màn hình'), '', 'dockMonitor', screens);
      if (dockStatus === 'active') addSwitch(tr('Match Dock background','Dùng màu nền Dock'), '', 'syncDockTheme');
      addSwitch(tr('Hover preview','Xem khi rê chuột'), tr('Show reset time and forecast','Hiện giờ cấp lại và dự báo'), 'hoverPreview');
      addSwitch(t('sSplitTitle'), t('sSplitDesc'), 'splitDock');

    }
  }

  list = preferenceGroup(root, 'appearance', tr('Language & appearance','Ngôn ngữ và giao diện'), false,
    settings.language.toUpperCase() + ' · ' + Desktop.themeName() + ' · ' +
      ({light: tr('Light','Sáng'), system: tr('System','Hệ thống')}[settings.appearance] || tr('Dark','Tối')));
  addSeg(tr('Language','Ngôn ngữ'), '', 'language', [['en', 'EN'], ['vi', 'VI']]);
  addSeg(tr('Appearance','Chế độ màu'),'','appearance',[['dark',tr('Dark','Tối')],['light',tr('Light','Sáng')],['system',tr('System','Hệ thống')]]);
  Desktop.swatches(list);

  list = preferenceGroup(root, 'privacy', tr('Session privacy','Quyền riêng tư của phiên'), false);
  addSwitch(t('sPromptTitle'), t('sPromptDesc'), 'showPromptPreview');
  list = preferenceGroup(root, 'limits', tr('Cache, context & quota thresholds','Ngưỡng cache, ngữ cảnh và quota'), false);
  addNumber(t('sColdMinTitle'), t('sColdMinDesc'), 'coldRiskMinutes', 1, 1440, settings.language === 'vi' ? 'phút' : 'min');
  addNumber(t('sWarmPctTitle'), t('sWarmPctDesc'), 'warmCachePercent', 1, 100, '%');
  addNumber(t('sColdPctTitle'), t('sColdPctDesc'), 'coldCachePercent', 0, 99, '%');
  addNumber(t('sCtxWarnTitle'), t('sCtxWarnDesc'), 'contextWarnPercent', 10, 100, '%');
  addNumber(t('sLowQuotaTitle'), t('sLowQuotaDesc'), 'lowQuotaPercent', 1, 90, '%');
  {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', t('sCacheResetTitle')), el('small', '', t('sCacheResetDesc')));
    const seg = el('div', 's-seg');
    const btn = el('button', 's-opt', t('sCacheResetBtn'));
    btn.type = 'button';
    btn.onclick = () => persistSettings({
      coldRiskMinutes: 5,
      warmCachePercent: 75,
      coldCachePercent: 40,
      contextWarnPercent: 80,
      lowQuotaPercent: 20,
    });
    seg.append(btn);
    row.append(left, seg);
    list.append(row);
  }
  list = preferenceGroup(root, 'system', tr('Startup & refresh','Khởi động và cập nhật'), false, settings.refreshIntervalSec + 's');
  addSwitch(t('sAutostartTitle'), t('sAutostartDesc'), 'launchAtLogin');
  addSeg(t('sIntervalTitle'), t('sIntervalDesc'), 'refreshIntervalSec', [[60, '60s'], [120, '120s'], [180, '180s']]);
}

/* --- Polling & Init --- */
async function refresh(forceDonut = false) {
  if (refreshing || (document.hidden && !forceDonut)) return;
  refreshing = true;
  const status = document.querySelector('#status');
  const live = document.querySelector('#live-stamp');
  try {
    const invoke = window.__TAURI__.core.invoke;
    latestSnapshot = Pulse.accept(await invoke('snapshot'));
    try {
      focusedProvider = await invoke('focused_provider');
    } catch (_) {}
    renderOverview();
    renderActivity();
    loadDonutData(forceDonut);
    if(document.querySelector('#view-report.active,#view-overview.active'))Desktop.history(forceDonut);
    const ts = new Date(latestSnapshot.updatedAt).toLocaleTimeString(dict().locale, { hour12: false });
    status.closest('footer').hidden=!saveFailed;
    status.textContent = saveFailed ? t('saveErr') : t('updatedAt', ts);
    live.textContent = ts;
    document.querySelector('#focus-note').textContent = focusedProvider && !settings.privacyMode ? SHORT_NAMES[focusedProvider] : '';
  } catch (_) {
    status.closest('footer').hidden=false;
    Pulse.offline();
    renderOverview();
    renderActivity();
    status.textContent = saveFailed ? t('saveErr') : t('waitingFresh');
    live.textContent = alertText('Offline','Mất kết nối');
    document.querySelector('#focus-note').textContent = '';
    if (!saveFailed && latestSnapshot) status.textContent = alertText('Last reading','Lần đọc cuối')+' · '+new Date(latestSnapshot.updatedAt).toLocaleTimeString(dict().locale);
  } finally {
    refreshing = false;
  }
}

async function init() {
  try {
    settings = { ...DEFAULT_SETTINGS, ...(await window.__TAURI__.core.invoke('get_settings')) };
  } catch (_) {}
  Desktop.init();
  Pulse.init();
  const privacy = document.querySelector('#privacy');
  privacy.disabled = false;

  applyTheme();
  applyStaticLabels();
  renderSettings();
  renderDonut();

  document.querySelectorAll('button[data-view]').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.view;
      Pulse.navigate(target);
      document.querySelectorAll('button[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${target}`));
      document.querySelector('.wbody').scrollTop = 0;
      if (target === 'settings') {
        renderAlertNav();
        checkDock();
        checkPriority();
        window.__TAURI__.core.invoke('monitor_count').then(count => {
          if (count !== monitorCount && Number.isInteger(count)) {
            monitorCount = count;
            if (alertPane === 'general') renderSettings();
          }
        }).catch(() => {});
      }
      if (target === 'overview') Desktop.history();
      if (target === 'report' && window.__loadQuotaReport) {Desktop.history();window.__loadQuotaReport();}
    };
  });

  document.querySelector('#refresh').onclick = () => refresh(true);
  await refresh(true);
  const action=await window.__TAURI__.core.invoke('initial_action').catch(()=>null);
  if(action === 'offer-dock') offerDock();
  else if(action)window.quickAction(action);
  window.addEventListener('focus', checkDock);
  window.addEventListener('focus', checkPriority);
  document.addEventListener('visibilitychange', checkDock);
  document.addEventListener('visibilitychange', checkPriority);
  document.addEventListener('visibilitychange', () => refresh(false));
  setInterval(() => refresh(false), 2000);
}

init();
