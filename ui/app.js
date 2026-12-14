const ORDER = ['codex', 'claude', 'antigravity'];
const NAMES = { claude: 'CLAUDE', codex: 'CODEX', antigravity: 'ANTIGRAVITY' };
const SHORT_NAMES = { claude: 'Claude', codex: 'Codex', antigravity: 'Anti' };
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
    actStatusWorking: 'WORKING',
    actStatusWaiting: 'WAITING',
    actStatusIdle: 'IDLE',
    actStatusCold: 'COLD-RISK',
    actStatusDone: 'DONE',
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
    repView: 'VIEW',
    repRangeErr: 'Select a range between 1 and 366 days.',
    repLoading: 'Reading local usage logs…',
    repLoadErr: 'Could not load report. Check local sources and date range.',
    repKpiTokens: 'TOTAL TOKENS',
    repKpiCache: 'CACHE READ',
    repKpiEvents: 'EVENTS',
    repColProvider: 'PROVIDER',
    repColTokens: 'TOKENS',
    repColCache: 'CACHE',
    repColEvents: 'EVENTS',
    repFoot: ({ from, to, err, dup }) => `${from} → ${to} · Errors: ${err} · Dupes: ${dup} · Cost: —`,
    donut1d: "TODAY'S TOKENS",
    donut7d: '7-DAY TOKENS',
    donutEvents: 'EVENTS',
    noReset: 'No reset time',
    desktopUsage: 'Open Claude Desktop → Settings → Usage to check your limits and reset times.',
    desktopReset: 'See reset times in Claude Desktop → Settings → Usage.',
    paceAhead: (d) => `+${d}% ahead`,
    paceBehind: (d) => `${d}% behind`,
    paceEven: 'on pace',
    waitingBg: 'Waiting for background service…',
    waitingFresh: 'Waiting for fresh data from background service…',
    updatedAt: (ts) => `Updated: ${ts}`,
    quotaNoData: (hint) => `Quota: No data · ${hint}`,
    providerQuotaSrc: 'provider quota source',
    saveErr: 'Failed to save settings to disk.',
    saveNote: 'Auto-saved to ~/.config/quota-pulse/settings.json',
    sLangTitle: 'Language',
    sLangDesc: 'Interface language for Popup',
    sThemeTitle: 'Theme',
    sThemeDesc: 'Synced across Dock and Popup',
    sUsageTitle: 'Percentage display',
    sUsageDesc: 'Show Remaining (Left) or Used',
    sResetTitle: 'Reset time format',
    sResetDesc: 'Countdown or local clock time',
    sUnfocusTitle: 'When unfocused',
    sUnfocusDesc: 'Show pinned, collapse bar, or keep last AI',
    sPinnedTitle: 'Pinned providers',
    sPinnedDesc: 'Shown when no AI app is focused',
    sEnabledTitle: 'Enabled providers',
    sEnabledDesc: 'Hide unused providers on dock & popup',
    sSplitTitle: 'Split Ubuntu Dock sides',
    sSplitDesc: 'Hold Ctrl and drag to swap the two widgets',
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
    actStatusWorking: 'ĐANG CHẠY',
    actStatusWaiting: 'CHỜ DUYỆT',
    actStatusIdle: 'NHÀN RỖI',
    actStatusCold: 'COLD-RISK',
    actStatusDone: 'ĐÃ XONG',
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
    repView: 'XEM',
    repRangeErr: 'Chọn khoảng từ 1 đến 366 ngày.',
    repLoading: 'Đang đọc báo cáo từ log local…',
    repLoadErr: 'Không đọc được báo cáo. Kiểm tra nguồn local và khoảng ngày.',
    repKpiTokens: 'TỔNG TOKEN',
    repKpiCache: 'CACHE READ',
    repKpiEvents: 'MỐC / LƯỢT',
    repColProvider: 'PROVIDER',
    repColTokens: 'TOKEN',
    repColCache: 'CACHE',
    repColEvents: 'MỐC',
    repFoot: ({ from, to, err, dup }) => `${from} → ${to} · Lỗi: ${err} · Trùng: ${dup} · Chi phí: —`,
    donut1d: 'TOKENS HÔM NAY',
    donut7d: 'TOKENS 7 NGÀY',
    donutEvents: 'MỐC',
    noReset: 'Không có mốc reset',
    desktopUsage: 'Mở Claude Desktop → Settings → Usage để xem hạn mức và giờ cấp lại.',
    desktopReset: 'Xem giờ cấp lại trong Claude Desktop → Settings → Usage.',
    paceAhead: (d) => `+${d}% dư nhịp`,
    paceBehind: (d) => `${d}% vượt nhịp`,
    paceEven: 'đúng nhịp',
    waitingBg: 'Đang chờ dữ liệu từ tiến trình nền…',
    waitingFresh: 'Đang chờ dữ liệu mới từ service nền…',
    updatedAt: (ts) => `Cập nhật: ${ts}`,
    quotaNoData: (hint) => `Quota: Chưa có dữ liệu · ${hint}`,
    providerQuotaSrc: 'nguồn quota provider',
    saveErr: 'Không lưu được cài đặt vào đĩa.',
    saveNote: 'Lưu tự động vào ~/.config/quota-pulse/settings.json',
    sLangTitle: 'Ngôn ngữ (Language)',
    sLangDesc: 'Ngôn ngữ hiển thị cho cửa sổ Popup',
    sThemeTitle: 'Bộ giao diện (Theme)',
    sThemeDesc: 'Đồng bộ giữa thanh Dock và Popup',
    sUsageTitle: 'Hiển thị phần trăm',
    sUsageDesc: 'Còn lại (Left) hoặc Đã dùng (Used)',
    sResetTitle: 'Hiển thị mốc reset',
    sResetDesc: 'Đếm ngược hoặc giờ cụ thể',
    sUnfocusTitle: 'Khi không focus AI',
    sUnfocusDesc: 'Ghim mặc định, thu vạch hoặc giữ gần nhất',
    sPinnedTitle: 'Provider ghim mặc định',
    sPinnedDesc: 'Hiện khi không focus ứng dụng AI nào',
    sEnabledTitle: 'Provider đang bật',
    sEnabledDesc: 'Ẩn bớt provider không dùng trên dock & popup',
    sSplitTitle: 'Chia 2 bên Ubuntu Dock',
    sSplitDesc: 'Giữ Ctrl và kéo để đổi chỗ hai widget',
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
  theme: 'obsidian',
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

const openTemp = new Set();
let donutRange = '1d';
const donutCache = { '1d': null, '7d': null };
let donutLoading = false;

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
  const refBtn = document.querySelector('#refresh');
  if (refBtn) refBtn.title = d.refreshTitle;
  const tabMap = { overview: d.tabOverview, activity: d.tabActivity, report: d.tabReport, settings: d.tabSettings };
  document.querySelectorAll('#top-tabs .top-tab').forEach((btn) => {
    if (tabMap[btn.dataset.view]) btn.textContent = tabMap[btn.dataset.view];
  });
  const repSubmit = document.querySelector('#rep-submit');
  if (repSubmit) repSubmit.textContent = d.repView;
  const note = document.querySelector('#settings-note');
  if (note) note.textContent = d.saveNote;
}

function el(tag, cls, txt) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (txt != null) node.textContent = txt;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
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
  return settings.resetDisplay === 'clock' ? `Reset ${clock} (${cd})` : `Reset ${cd} · ${clock}`;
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

function pacingForecast(windowId, resetsAt, percentRemaining) {
  if (!settings.showPacing || !Number.isFinite(percentRemaining)) return null;
  const remRatio = cycleRemRatio(windowId, resetsAt);
  if (remRatio == null) return null;
  const expectedRem = remRatio * 100;
  const delta = Math.round(percentRemaining - expectedRem);
  if (delta >= 5) return { text: t('paceAhead', delta), cls: 'ahead' };
  if (delta <= -5) return { text: t('paceBehind', delta), cls: 'behind' };
  return { text: t('paceEven'), cls: 'even' };
}

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme || 'obsidian';
}

/* --- Hero Donut Tokens --- */
function renderDonut() {
  const root = document.querySelector('#hero-donut');
  if (!root) return;
  root.replaceChildren();

  const cached = donutCache[donutRange];
  const totals = { codex: 0, claude: 0, antigravity: 0 };
  let totalTok = 0;
  let totalCache = 0;
  let totalEvents = 0;

  if (cached?.data?.providers) {
    for (const p of cached.data.providers) {
      const id = String(p.provider || '').toLowerCase();
      const tok = p.tokens?.total ?? 0;
      const cache = p.tokens?.cacheRead ?? 0;
      const ev = (p.daily ?? []).reduce((acc, d) => acc + (d.events ?? 0), 0);
      if (id in totals) totals[id] += tok;
      totalTok += tok;
      totalCache += cache;
      totalEvents += ev;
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

  const center = el('div', 'donut-center');
  center.append(
    el('span', 'donut-total', cached ? fmtTok(totalTok) : (donutLoading ? '…' : '—')),
    el('span', 'donut-sub', donutRange.toUpperCase()),
  );
  wrap.append(center);
  root.append(wrap);

  const info = el('div', 'hero-info');
  const top = el('div', 'hero-top');
  top.append(el('span', 'hero-title', donutRange === '1d' ? t('donut1d') : t('donut7d')));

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
  top.append(toggle);
  info.append(top);

  const legend = el('div', 'donut-legend');
  for (const id of ORDER) {
    const row = el('div', 'legend-row');
    const left = el('div', 'legend-left');
    left.append(el('span', `dot ${id}`), el('span', '', SHORT_NAMES[id]));
    const val = totals[id];
    const pct = totalTok > 0 ? ` (${Math.round((val / totalTok) * 100)}%)` : '';
    const rightTxt = cached ? (val > 0 ? `${fmtTok(val)}${pct}` : '0') : '—';
    row.append(left, el('span', 'donut-val', rightTxt));
    legend.append(row);
  }
  info.append(legend);

  const cacheRate = totalTok > 0 ? `${Math.round((totalCache / totalTok) * 1000) / 10}%` : '—';
  const meta = el('div', 'hero-meta');
  meta.append(
    el('span', '', `CACHE READ: ${cacheRate}`),
    el('span', '', `${t('donutEvents')}: ${cached ? totalEvents : '—'}`),
  );
  info.append(meta);
  root.append(info);
}

async function loadDonutData(force = false) {
  const key = donutRange;
  const cached = donutCache[key];
  if (!force && cached && Date.now() - cached.ts < 60000) return;

  donutLoading = true;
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
  } catch (_) {
    // Keep previous cache on transient error
  } finally {
    donutLoading = false;
    renderDonut();
  }
}

/* --- Vertical Provider Cards --- */
function buildProviderCard(id, p) {
  const card = el('article', id === focusedProvider ? 'p-card focused' : 'p-card');

  const head = el('div', 'p-head');
  const headLeft = el('div', 'p-head-left');
  headLeft.append(el('span', `dot ${id}`), el('span', 'p-name', NAMES[id]));
  if (id === focusedProvider) headLeft.append(el('span', 'p-focus', 'FOCUS'));
  const srcLabel = p.quotaSource
    ? p.quotaSource.toUpperCase()
    : (id === 'codex' ? 'APP-SERVER' : id === 'antigravity' ? 'CLI.USAGE' : 'LOCAL');
  const sampleMs = Date.parse(p.quotaSampledAt ?? '');
  const sampleTime = Number.isFinite(sampleMs)
    ? new Date(sampleMs).toLocaleTimeString(dict().locale, {hour: '2-digit', minute: '2-digit', hour12: false})
    : '';
  head.append(headLeft, el('span', 'p-src', sampleTime ? `${srcLabel} · ${sampleTime}` : srcLabel));
  card.append(head);

  const body = el('div', 'p-body');
  const windows = (p.windows ?? []).filter((w) => Number.isFinite(w.percentRemaining));
  const act = p.activity ?? {};
  const m = act.tempMetrics ?? {};
  const rates = m.quotaBurnPerHour ?? {};

  if (!windows.length) {
    const srcHint = id === 'antigravity' ? 'CLI agy /usage' : t('providerQuotaSrc');
    body.append(el('div', 'p-empty', t('quotaNoData', p.error || srcHint)));
    if (id === 'claude') body.append(el('div', 'meter-sub', t('desktopUsage')));
  } else {
    if (p.stale && p.error) {
      body.append(el('div', 'p-stale-note', p.error));
    }
    for (const w of windows) {
      const rem = Math.max(0, Math.min(100, w.percentRemaining));
      const usedMode = settings.usageDisplay === 'used';
      const val = Math.round(usedMode ? 100 - rem : rem);
      const lowCrit = Number.isFinite(Number(settings.lowQuotaPercent)) ? Number(settings.lowQuotaPercent) : 20;
      const lowWarn = Math.min(100, lowCrit + 15);
      const sev = rem < lowCrit ? 'crit' : rem < lowWarn ? 'warn' : '';

      const item = el('div', 'meter-item');
      const top = el('div', 'meter-top');
      const topLeft = el('div', 'meter-top-left');
      const wTitle = w.id === 'session' ? '5H' : w.id === 'weekly' ? 'WEEKLY' : w.id.toUpperCase();
      topLeft.append(el('span', 'meter-lbl', `${wTitle} · ${usedMode ? 'USED' : 'LEFT'}`));

      const forecast = pacingForecast(w.id, w.resetsAt, rem);
      if (forecast) topLeft.append(el('span', `pace-tag ${forecast.cls}`, forecast.text));

      top.append(topLeft, el('span', `meter-big ${sev}`, `${val}%`));
      item.append(top);

      const gauge = el('div', 'gauge');
      const fill = el('div', `gauge-fill ${sev}`);
      fill.style.width = `${val}%`;
      gauge.append(fill);

      const pTick = pacingPct(w.id, w.resetsAt);
      if (Number.isFinite(pTick)) {
        const needle = el('span', 'gauge-needle');
        needle.style.left = `${Math.max(1, Math.min(99, pTick))}%`;
        gauge.append(needle);
      }
      item.append(gauge);

      const sub = el('div', 'meter-sub');
      const rateVal = w.id === 'session' ? rates.session : w.id === 'weekly' ? rates.weekly : null;
      const burnTxt = Number.isFinite(rateVal) ? `${Math.round(rateVal * 10) / 10} pp/h` : '';
      sub.append(el('span', '', fmtReset(w.resetsAt)), el('span', '', burnTxt));
      if (p.quotaSource !== 'desktop') item.append(sub);

      body.append(item);
    }
    if (p.quotaSource === 'desktop') body.append(el('div', 'meter-sub', t('desktopReset')));
  }
  card.append(body);

  const isOpen = openTemp.has(id);
  const acc = el('div', isOpen ? 'temp-acc open' : 'temp-acc');
  const coldSecs = (Number(settings.coldRiskMinutes) || 5) * 60;
  const warmPct = Number.isFinite(Number(settings.warmCachePercent)) ? Number(settings.warmCachePercent) : 75;
  const coldPct = Number.isFinite(Number(settings.coldCachePercent)) ? Number(settings.coldCachePercent) : 40;
  const isColdRisk = Number.isFinite(m.idleSeconds) ? m.idleSeconds > coldSecs : m.coldRisk === true;
  let stateLabel = 'READY';
  let stateWarn = false;
  if (isColdRisk) {
    stateLabel = 'COLD-RISK';
    stateWarn = true;
  } else if (Number.isFinite(m.cacheHitPercent)) {
    if (m.cacheHitPercent >= warmPct) stateLabel = 'WARM';
    else if (m.cacheHitPercent < coldPct) {
      stateLabel = 'COLD';
      stateWarn = true;
    } else stateLabel = 'OK';
  } else if (act.temp) {
    stateLabel = String(act.temp).toUpperCase();
  }
  const cacheTxt = Number.isFinite(m.cacheHitPercent) ? `Cache ${Math.round(m.cacheHitPercent * 10) / 10}%` : 'Cache —';
  const idleTxt = `Idle ${fmtIdle(m.idleSeconds)}`;

  const toggleBtn = el('button', 'temp-toggle');
  toggleBtn.type = 'button';
  toggleBtn.append(
    el('span', stateWarn ? 'temp-summary cold' : 'temp-summary', `${stateLabel} · ${cacheTxt} · ${idleTxt}`),
    el('span', 'chev', '⌄'),
  );
  toggleBtn.onclick = () => {
    if (openTemp.has(id)) openTemp.delete(id);
    else openTemp.add(id);
    acc.classList.toggle('open', openTemp.has(id));
  };
  acc.append(toggleBtn);

  const accBody = el('div', 'temp-body');
  const fmtRate = (v) => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '—');
  const grid = el('div', 'readout-grid');
  const ctxWarnPct = Number.isFinite(Number(settings.contextWarnPercent)) ? Number(settings.contextWarnPercent) : 80;
  const ctxHigh = Number.isFinite(m.contextPercent) && m.contextPercent >= ctxWarnPct;
  const cells = [
    ['STATE', stateLabel, stateWarn],
    ['CACHE HIT', Number.isFinite(m.cacheHitPercent) ? `${Math.round(m.cacheHitPercent * 10) / 10}%` : '—', false],
    ['IDLE', fmtIdle(m.idleSeconds), false],
    ['CONTEXT', Number.isFinite(m.contextPercent) ? `${Math.round(m.contextPercent * 10) / 10}%` : '—', ctxHigh],
    ['TOK / TURN', fmtTok(m.tokensPerTurn), false],
    ['BURN PP/H', `${fmtRate(rates.session)} / ${fmtRate(rates.weekly)}`, false],
  ];
  for (const [k, v, accent] of cells) {
    const cell = el('div', 'readout-cell');
    cell.append(el('span', 'r-k', k), el('span', accent ? 'r-v accent' : 'r-v', v));
    grid.append(cell);
  }
  accBody.append(grid);
  acc.append(accBody);
  card.append(acc);

  return card;
}

function renderOverview() {
  const root = document.querySelector('#provider-cards');
  if (!root) return;
  root.replaceChildren();
  if (!latestSnapshot) {
    root.append(el('div', 'empty-box', t('waitingBg')));
    return;
  }

  const enabled = ORDER.filter((id) => settings.enabledProviders.includes(id));
  const list = enabled.length ? enabled : ORDER;
  for (const id of list) {
    const p = latestSnapshot.providerQuotas?.[id] ?? {};
    root.append(buildProviderCard(id, p));
  }
}

function renderAgentIcon(provider, status) {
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
  wrap.append(svg, el('span', `status-dot ${status}`));
  return wrap;
}

function renderActivity() {
  const list = document.querySelector('#activity-list');
  const summary = document.querySelector('#act-summary');
  if (!list) return;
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
      const liveCold = s.idleSeconds > coldSecs;
      if (effStatus === 'idle' && liveCold) effStatus = 'cold_risk';
      else if (effStatus === 'cold_risk' && !liveCold) effStatus = 'idle';
    }
    const card = el('article', `act-card ${effStatus}`);
    card.append(renderAgentIcon(s.provider, effStatus));

    const main = el('div', 'act-main');
    const top = el('div', 'act-top');
    top.append(el('span', 'act-title', s.title), el('span', `act-badge ${effStatus}`, badgeText(effStatus)));
    main.append(top);

    const metaParts = [SHORT_NAMES[s.provider] || s.provider];
    if (s.model) metaParts.push(s.model);
    metaParts.push(s.idleSeconds < 60 ? 'just now' : fmtIdle(s.idleSeconds));
    if (Number.isFinite(s.cacheHitPercent)) {
      metaParts.push(`Cache ${Math.round(s.cacheHitPercent)}%`);
    }
    main.append(el('div', 'act-meta', metaParts.join(' · ')));

    const preview = settings.showPromptPreview && s.promptPreview ? s.promptPreview : stepText(effStatus);
    main.append(el('div', 'act-prompt', preview));

    if (s.subagentCount > 0) {
      main.append(el('div', 'act-sub', t('actSubagents', s.subagentCount)));
    }
    card.append(main);
    list.append(card);
  }
}

/* --- Settings --- */
async function persistSettings(patch) {
  settings = { ...settings, ...patch };
  applyTheme();
  applyStaticLabels();
  renderSettings();
  renderDonut();
  renderOverview();
  renderActivity();
  if (patch.language && window.__rerenderQuotaReport) window.__rerenderQuotaReport();
  try {
    settings = await window.__TAURI__.core.invoke('save_settings', { settings });
    applyTheme();
    applyStaticLabels();
    renderSettings();
    renderDonut();
    renderOverview();
    renderActivity();
  } catch (_) {
    document.querySelector('#settings-note').textContent = t('saveErr');
  }
}

function renderSettings() {
  renderAlertNav();
  const list = document.querySelector('#settings-list');
  list.replaceChildren();

  const addSeg = (title, desc, key, options) => {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const seg = el('div', 's-seg');
    for (const [val, lbl] of options) {
      const btn = el('button', settings[key] === val ? 's-opt on' : 's-opt', lbl);
      btn.type = 'button';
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
    sw.onclick = () => persistSettings({ [key]: !settings[key] });
    row.append(left, sw);
    list.append(row);
  };

  const addMulti = (title, desc, key) => {
    const row = el('div', 's-row');
    const left = el('div');
    left.append(el('strong', '', title), el('small', '', desc));
    const seg = el('div', 's-seg');
    for (const id of ORDER) {
      const on = settings[key].includes(id);
      const btn = el('button', on ? 's-opt on' : 's-opt', SHORT_NAMES[id]);
      btn.type = 'button';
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

  addSeg(t('sLangTitle'), t('sLangDesc'), 'language', [['en', 'EN'], ['vi', 'VI']]);
  addSeg(t('sThemeTitle'), t('sThemeDesc'), 'theme', [['obsidian', 'OBS'], ['warm', 'WARM'], ['paper', 'PAPER']]);
  addSeg(t('sUsageTitle'), t('sUsageDesc'), 'usageDisplay', [['left', 'LEFT'], ['used', 'USED']]);
  addSeg(t('sResetTitle'), t('sResetDesc'), 'resetDisplay', [['countdown', '3h14m'], ['clock', '13:28']]);
  addSeg(t('sUnfocusTitle'), t('sUnfocusDesc'), 'unfocusMode', [['pinned', 'PIN'], ['collapse', 'BAR'], ['last', 'LAST']]);
  addMulti(t('sPinnedTitle'), t('sPinnedDesc'), 'pinnedProviders');
  addMulti(t('sEnabledTitle'), t('sEnabledDesc'), 'enabledProviders');
  addSwitch(t('sSplitTitle'), t('sSplitDesc'), 'splitDock');
  addSwitch(t('sPacingTitle'), t('sPacingDesc'), 'showPacing');
  addSwitch(t('sPromptTitle'), t('sPromptDesc'), 'showPromptPreview');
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
  addSeg(t('sIntervalTitle'), t('sIntervalDesc'), 'refreshIntervalSec', [[60, '60s'], [120, '120s'], [180, '180s']]);
  addSwitch(t('sAutostartTitle'), t('sAutostartDesc'), 'launchAtLogin');
}

/* --- Polling & Init --- */
async function refresh(forceDonut = false) {
  if (refreshing || document.hidden) return;
  refreshing = true;
  const status = document.querySelector('#status');
  const live = document.querySelector('#live-stamp');
  try {
    const invoke = window.__TAURI__.core.invoke;
    latestSnapshot = await invoke('snapshot');
    try {
      focusedProvider = await invoke('focused_provider');
    } catch (_) {}
    renderOverview();
    renderActivity();
    loadDonutData(forceDonut);
    const ts = new Date(latestSnapshot.updatedAt).toLocaleTimeString(dict().locale, { hour12: false });
    status.textContent = t('updatedAt', ts);
    live.textContent = `● LIVE ${ts}`;
    document.querySelector('#focus-note').textContent = focusedProvider ? `FOCUS: ${NAMES[focusedProvider]}` : 'ALL PROVIDERS';
  } catch (_) {
    latestSnapshot = null;
    renderOverview();
    renderActivity();
    status.textContent = t('waitingFresh');
    live.textContent = '○ WAITING';
  } finally {
    refreshing = false;
  }
}

async function init() {
  try {
    settings = { ...DEFAULT_SETTINGS, ...(await window.__TAURI__.core.invoke('get_settings')) };
  } catch (_) {}
  applyTheme();
  applyStaticLabels();
  renderSettings();
  renderDonut();

  document.querySelectorAll('#top-tabs .top-tab').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.view;
      document.querySelectorAll('#top-tabs .top-tab').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${target}`));
      document.querySelector('.wbody').scrollTop = 0;
      if (target === 'settings') renderAlertNav();
      if (target === 'report' && window.__loadQuotaReport) window.__loadQuotaReport();
    };
  });

  document.querySelector('#refresh').onclick = () => refresh(true);
  await refresh(true);
  setInterval(() => refresh(false), 2000);
}

init();
