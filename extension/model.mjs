const PREFERRED_PROVIDERS = ['claude', 'codex', 'antigravity'];
const VALID_PROVIDERS = new Set(['codex', 'claude', 'antigravity']);
const MIN_WIDTH = 220;
const MAX_WIDTH = 960;
const AUX_MAX_WIDTH = 760;
const EDGE_MARGIN = 14;
const DOCK_GAP = 10;
const WINDOW_GAP = 6;

export const DEFAULT_SETTINGS = Object.freeze({
    schemaVersion: 1,
    language: 'en',
    theme: 'obsidian',
    dockDensity: 'auto',
    dockMonitor: 'primary',
    hoverPreview: true,
    syncDockTheme: false,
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
});

export function normalizeSettings(raw = {}) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const theme = s.appearance==='light' ? 'paper' : ['obsidian', 'warm', 'blue', 'paper'].includes(s.theme) ? s.theme : DEFAULT_SETTINGS.theme;
    const usageDisplay = ['left', 'used'].includes(s.usageDisplay) ? s.usageDisplay : DEFAULT_SETTINGS.usageDisplay;
    const resetDisplay = ['countdown', 'clock'].includes(s.resetDisplay) ? s.resetDisplay : DEFAULT_SETTINGS.resetDisplay;
    const unfocusMode = ['pinned', 'collapse', 'last'].includes(s.unfocusMode) ? s.unfocusMode : DEFAULT_SETTINGS.unfocusMode;
    const quotaSide = ['left', 'right'].includes(s.quotaSide) ? s.quotaSide : DEFAULT_SETTINGS.quotaSide;
    const rightWidgetMode = ['activity', 'temp'].includes(s.rightWidgetMode) ? s.rightWidgetMode : DEFAULT_SETTINGS.rightWidgetMode;
    const refreshIntervalSec = [60, 120, 180].includes(s.refreshIntervalSec) ? s.refreshIntervalSec : DEFAULT_SETTINGS.refreshIntervalSec;

    const cleanList = (list) => {
        if (!Array.isArray(list)) return [];
        const out = [];
        for (const item of list) {
            if (VALID_PROVIDERS.has(item) && !out.includes(item)) out.push(item);
        }
        return out;
    };
    let enabledProviders = cleanList(s.enabledProviders);
    if (!enabledProviders.length) enabledProviders = [...DEFAULT_SETTINGS.enabledProviders];
    let pinnedProviders = cleanList(s.pinnedProviders).filter(id => enabledProviders.includes(id));
    if (!pinnedProviders.length) pinnedProviders = [enabledProviders[0]];

    const rawColdMin = Number(s.coldRiskMinutes);
    const coldRiskMinutes = Number.isFinite(rawColdMin)
        ? Math.min(1440, Math.max(1, Math.round(rawColdMin)))
        : DEFAULT_SETTINGS.coldRiskMinutes;
    const rawWarmPct = Number(s.warmCachePercent);
    const warmCachePercent = Number.isFinite(rawWarmPct)
        ? Math.min(100, Math.max(1, Math.round(rawWarmPct)))
        : DEFAULT_SETTINGS.warmCachePercent;
    const rawColdPct = Number(s.coldCachePercent);
    const coldCachePercent = Number.isFinite(rawColdPct)
        ? Math.min(warmCachePercent - 1, Math.max(0, Math.round(rawColdPct)))
        : Math.min(warmCachePercent - 1, DEFAULT_SETTINGS.coldCachePercent);
    const rawCtxWarn = Number(s.contextWarnPercent);
    const contextWarnPercent = Number.isFinite(rawCtxWarn)
        ? Math.min(100, Math.max(10, Math.round(rawCtxWarn)))
        : DEFAULT_SETTINGS.contextWarnPercent;
    const rawLowQuota = Number(s.lowQuotaPercent);
    const lowQuotaPercent = Number.isFinite(rawLowQuota)
        ? Math.min(90, Math.max(1, Math.round(rawLowQuota)))
        : DEFAULT_SETTINGS.lowQuotaPercent;
    return {
        schemaVersion: 1,
        language: s.language === 'vi' ? 'vi' : 'en',
        theme,
        appearance: s.appearance,
        dockDensity: ['full', 'compact', 'minimal'].includes(s.dockDensity) ? s.dockDensity : 'auto',
        // Bỏ trống khi người dùng chưa chọn, để đổi được mặc định ở bản sau.
        ...(['dock', 'top', 'bottom'].includes(s.sideDock) ? {sideDock: s.sideDock} : {}),
        dockMonitor: s.dockMonitor === 'focus' || (typeof s.dockMonitor === 'string' &&
            /^[1-9]\d{0,2}$/.test(s.dockMonitor) && Number(s.dockMonitor) <= 255) ? s.dockMonitor : 'primary',
        hoverPreview: s.hoverPreview !== false,
        syncDockTheme: s.syncDockTheme === true,
        privacyMode: s.privacyMode === true,
        usageDisplay,
        resetDisplay,
        unfocusMode,
        pinnedProviders,
        enabledProviders,
        splitDock: typeof s.splitDock === 'boolean' ? s.splitDock : DEFAULT_SETTINGS.splitDock,
        quotaSide,
        rightWidgetMode,
        showPacing: typeof s.showPacing === 'boolean' ? s.showPacing : DEFAULT_SETTINGS.showPacing,
        showPromptPreview: typeof s.showPromptPreview === 'boolean' ? s.showPromptPreview : DEFAULT_SETTINGS.showPromptPreview,
        showDockWidget: typeof s.showDockWidget === 'boolean' ? s.showDockWidget : DEFAULT_SETTINGS.showDockWidget,
        coldRiskMinutes,
        warmCachePercent,
        coldCachePercent,
        contextWarnPercent,
        lowQuotaPercent,
        refreshIntervalSec,
        launchAtLogin: typeof s.launchAtLogin === 'boolean' ? s.launchAtLogin : DEFAULT_SETTINGS.launchAtLogin,
    };
}

const DESKTOP_PROVIDERS = new Map(Object.entries({
    'antigravity': 'antigravity',
    'com.google.antigravity': 'antigravity',
    'claude': 'claude',
    'claude-desktop': 'claude',
    'com.anthropic.claude': 'claude',
    'codex': 'codex',
    'codex-desktop': 'codex',
    'com.openai.codex': 'codex',
}));

const TERMINALS = new Set([
    'gnome-terminal', 'org.gnome.terminal', 'org.gnome.console', 'kgx',
    'org.kde.konsole', 'konsole', 'com.mitchellh.ghostty', 'ghostty',
    'kitty', 'org.wezfurlong.wezterm', 'wezterm', 'alacritty', 'xterm',
]);

export function providerForWindow(identifiers, title = '') {
    const ids = identifiers.filter(Boolean).map(id => id.toLowerCase().trim().replace(/\.desktop$/, ''));
    for (const id of ids) {
        const provider = DESKTOP_PROVIDERS.get(id);
        if (provider)
            return provider;
        if (/^chatgpt \(.*\/codex\)$/.test(id))
            return 'codex';
    }

    if (!ids.some(id => TERMINALS.has(id)))
        return null;

    const terminalName = title.match(/^(?:[\s\u2800-\u28ff]*)(claude|codex|antigravity)\b/i)?.[1];
    if (!terminalName)
        return null;

    return terminalName.toLowerCase();
}

export function snapshotIsFresh(snapshot, now = Date.now(), settings = DEFAULT_SETTINGS) {
    if (snapshot?.schemaVersion !== 1) return false;
    const observed = Date.parse(snapshot?.updatedAt ?? '');
    const cfg = normalizeSettings(settings);
    const maxAgeMs = (cfg.refreshIntervalSec * 2 + 60) * 1000;
    return Number.isFinite(observed) && now - observed <= maxAgeMs && observed <= now + 30000;
}

export function quotasFromSnapshot(snapshot, now = Date.now(), settings = DEFAULT_SETTINGS) {
    if (snapshot?.schemaVersion !== 1) return new Map();
    const expired = !snapshotIsFresh(snapshot, now, settings);
    return new Map(Object.entries(snapshot?.providerQuotas ?? {})
        .filter(([id]) => PREFERRED_PROVIDERS.includes(id))
        .map(([id, value]) => [id, expired ? {...value, stale: true, windows: [], activity: {}} : value]));
}

export function providersForWidth(_quotas, _activeProvider, _width) {
    return [...PREFERRED_PROVIDERS];
}

export function visibleProviders(focus, lastProvider, settings = DEFAULT_SETTINGS) {
    const s = normalizeSettings(settings);
    if (focus && s.enabledProviders.includes(focus))
        return [focus];
    if (s.unfocusMode === 'collapse')
        return [];
    if (s.unfocusMode === 'last') {
        if (lastProvider && s.enabledProviders.includes(lastProvider))
            return [lastProvider];
        return [s.enabledProviders[0]];
    }
    return s.pinnedProviders.filter(id => s.enabledProviders.includes(id));
}

export function adaptiveBorderRadius(dockRadius, height) {
    if (!Number.isFinite(dockRadius) || dockRadius < 0) return null;
    if (dockRadius === 0) return 0;
    const cap = Math.min(18, Math.max(6, Math.floor((height || 52) * 0.3)));
    return Math.round(Math.max(6, Math.min(dockRadius, cap)));
}

// GNOME đã loại CSS margin khỏi allocation. Giữ cả padding và viền của nền Dock.
export function dockActorBounds(actor) {
    if (!actor?.mapped || !actor.has_allocation()) return null;
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
        return null;
    const x1 = Math.round(x);
    const y1 = Math.round(y);
    const x2 = Math.round(x + width);
    const y2 = Math.round(y + height);
    return x2 > x1 && y2 > y1 ? {x1, x2, y1, y2} : null;
}

// Đo từ hộp chứa icon, giữ nguyên khoảng đệm của theme. Trừ phần đã bù
// trước khi tính lại để các lần cấp phát liên tiếp không làm Dock nhảy.
export function topDockInset(monitor, panel, box, applied = 0) {
    if (!panel || !box || panel.y1 !== monitor.y || panel.x2 <= box.x1 || panel.x1 >= box.x2)
        return 0;
    const originalTop = Math.max(monitor.y, box.y1 - applied);
    return Math.max(0, panel.y2 - originalTop);
}

// Khi tự ẩn, Dock trượt ra ngoài theo trục vuông góc với cạnh màn hình.
// Theme có thể làm Dock kéo dài vượt màn hình vài px dọc theo cạnh.
export function dockOnMonitor(box, monitor, edge) {
    if (!box || box.x2 <= monitor.x || box.y2 <= monitor.y ||
        box.x1 >= monitor.x + monitor.width || box.y1 >= monitor.y + monitor.height)
        return false;
    return edge === 'left' || edge === 'right'
        ? box.x1 >= monitor.x - 2 && box.x2 <= monitor.x + monitor.width + 2
        : box.y1 >= monitor.y - 2 && box.y2 <= monitor.y + monitor.height + 2;
}

// Dock trái/phải không có chỗ hai đầu cho chữ nằm ngang, nên luôn dùng một hàng ở đáy.
export function slotsForDock(monitor, dockBox, options = {}) {
    const area = options.workArea ?? monitor;
    const edge = dockBox ? options.edge ?? 'bottom' : 'bottom';
    const start = area.x + EDGE_MARGIN;
    const end = area.x + area.width - EDGE_MARGIN;
    const middle = Math.round((start + end) / 2);
    const first = dockBox?.x1 ?? middle;
    const last = dockBox?.x2 ?? middle;
    const left = {start, end: Math.max(start, Math.min(end, first - DOCK_GAP))};
    const right = {start: Math.min(end, Math.max(start, last + DOCK_GAP)), end};
    const areaEnd = area.y + area.height;

    // Chừa chỗ cho Dock (kể cả khi tự ẩn) và các nút cửa sổ.
    // Meta.Rectangle có thuộc tính không sao chép được bằng spread.
    if (edge === 'left' || edge === 'right' ||
        (edge === 'top' && Math.max(slotWidth(left), slotWidth(right)) < MIN_WIDTH)) {
        const x1 = edge === 'left' ? Math.max(area.x, dockBox.x2) : area.x;
        const x2 = edge === 'right' ? Math.min(area.x + area.width, dockBox.x1) : area.x + area.width;
        const width = Math.min(1100, x2 - x1);
        const x = Math.round((x1 + x2 - width) / 2);
        const row = slotsForDock(monitor, null, {minHeight: options.minHeight,
            workArea: {x, y: area.y, width, height: area.height}});
        if (edge === 'top') {
            row.edge = edge;
            row.y = row.fallbackY = Math.max(area.y, dockBox.y2) + DOCK_GAP;
        }
        return row;
    }

    const near = dockBox?.y1;
    const far = dockBox?.y2;
    const minH = Math.max(44, Math.round(options.minHeight ?? 44));
    const maxH = Math.max(minH, Math.round(options.maxHeight ?? 96));
    const gap = !dockBox ? 0 : edge === 'top' ? area.y - far : near - areaEnd;
    const inset = gap >= 0 ? Math.max(0, WINDOW_GAP - gap) : 0;
    const height = Math.max(minH, Math.min(maxH, dockBox ? far - near - 2 * inset : 52));
    const center = dockBox ? (near + far) / 2 : areaEnd - height / 2 - EDGE_MARGIN;
    const minY = !dockBox ? area.y :
        edge === 'top' ? Math.max(monitor.y, options.panelBottom ?? monitor.y) : monitor.y;
    const maxY = (!dockBox ? areaEnd - EDGE_MARGIN : monitor.y + monitor.height) - height;
    const y = Math.max(minY, Math.min(maxY, Math.round(center - height / 2)));
    const fallbackY = edge === 'top' ? Math.max(area.y, far) + DOCK_GAP :
        Math.max(area.y + EDGE_MARGIN, Math.round((near ?? areaEnd) - DOCK_GAP - height));
    return {edge, left, right, height, y, fallbackY, middle};
}

function slotWidth(slot) {
    return slot.end - slot.start;
}

export function placementForSide(slots, side, preferredWidth = MAX_WIDTH) {
    const other = side === 'left' ? 'right' : 'left';
    if (slotWidth(slots[side]) < MIN_WIDTH && slotWidth(slots[other]) >= MIN_WIDTH)
        side = other;

    const slot = slots[side];
    const avail = Math.floor(slotWidth(slot));
    if (avail >= MIN_WIDTH) {
        const width = Math.min(preferredWidth, avail, MAX_WIDTH);
        return {x: side === 'left' ? slot.end - width : slot.start, y: slots.y, width, height: slots.height, side};
    }

    const width = Math.min(420, preferredWidth, Math.max(1, slots.right.end - slots.left.start));
    const x = side === 'left' ? slots.left.start : slots.right.end - width;
    return {x, y: slots.fallbackY, width, height: slots.height, side};
}

export function splitPlacements(slots, quotaSide = 'left', quotaDesiredWidth = MAX_WIDTH) {
    const quota = placementForSide(slots, quotaSide, Math.max(MIN_WIDTH, quotaDesiredWidth));
    const side = quota.side === 'left' ? 'right' : 'left';
    const avail = slotWidth(slots[side]);
    let aux = null;
    if (avail >= 190 && quota.y === slots.y) {
        const width = Math.min(AUX_MAX_WIDTH, avail);
        const x = side === 'left' ? slots.left.end - width : slots.right.start;
        aux = {x, y: slots.y, width, height: slots.height, side};
    }
    return {quota, aux};
}

export function collapsedPlacement(slots, side) {
    const box = placementForSide(slots, side, 120);
    return {...box, height: 4, y: slots.edge === 'top' ? box.y : box.y + box.height - 4};
}

// Một thanh nằm giữa hàng đáy, dùng khi Dock ở cạnh trái hoặc phải.
export function barPlacement(slots, width, height = slots.height) {
    const w = Math.min(Math.ceil(width), slots.right.end - slots.left.start);
    return {x: Math.round(slots.middle - w / 2), y: slots.y + slots.height - height, width: w, height};
}

export function sideAtPoint(slots, x, y) {
    if (y >= slots.fallbackY && y <= slots.fallbackY + slots.height &&
        x >= slots.left.start && x <= slots.right.end)
        return x < slots.middle ? 'left' : 'right';
    if (y < slots.y - 44 || y > slots.y + slots.height + 44)
        return null;
    for (const side of ['left', 'right']) {
        const slot = slots[side];
        if (x >= slot.start && x <= slot.end) return side;
    }
    return null;
}

export function isPopupWindow(appId, wmClass) {
    const app = appId?.toLowerCase().trim().replace(/\.desktop$/, '');
    return app === 'local.quota.pulse' || wmClass?.toLowerCase().trim() === 'quota-pulse';
}

export function focusState(previous, provider, popup = false, effectiveFocus = null, initial = false) {
    return {
        lastProvider: provider ?? previous ?? null,
        focused: popup ? (initial ? previous ?? null : effectiveFocus) : provider,
    };
}

// Dạng cho Dock trái/phải; khả năng chứa vòng được kiểm tra riêng từ allocation.
export function sideForm(edge, settings) {
    if (edge !== 'left' && edge !== 'right') return '';
    if (settings.sideDock === 'dock') return 'rings';
    return settings.sideDock === 'bottom' ? 'bottom' : 'top';
}

// Các hộp cùng hệ tọa độ của dash, tính bằng px vật lý; iconSize là px logic.
// Không dùng chiều cao nhóm vòng làm đầu vào: nhóm không thể tự chiếm chỗ rồi tự đẩy mình ra.
export function dockRingGeometry({background, items = [], showApps = null, iconSize,
    scaleFactor = 1, agentCount, ringsShown = false}) {
    const valid = b => b && [b.x1, b.x2, b.y1, b.y2].every(Number.isFinite)
        && b.x2 > b.x1 && b.y2 > b.y1;
    if (!valid(background) || !Array.isArray(items) || !items.every(valid) ||
        (showApps !== null && !valid(showApps)) || !Number.isFinite(iconSize) || iconSize <= 0 ||
        !Number.isFinite(scaleFactor) || scaleFactor <= 0 || !Number.isInteger(agentCount) || agentCount < 1)
        return null;
    const {x1, x2, y1, y2} = background;
    const occupied = [...items, ...(showApps ? [showApps] : [])]
        .filter(b => b.x1 < x2 && b.x2 > x1 && b.y1 < y2 && b.y2 > y1)
        .map(b => [Math.max(y1, b.y1), Math.min(y2, b.y2)])
        .sort((a, b) => a[0] - b[0]);
    let end = y1;
    let gap = [y1, y1];
    for (const [start, stop] of [...occupied, [y2, y2]]) {
        // Bằng nhau thì lấy khoảng dưới, ổn định khi các icon nằm giữa Dock.
        if (start - end >= gap[1] - gap[0]) gap = [end, start];
        end = Math.max(end, stop);
    }
    const margin = 12 * scaleFactor;
    const spacing = 8 * scaleFactor;
    const codeHeight = 14 * scaleFactor;
    const minimum = 36 * scaleFactor;
    const target = Math.min(x2 - x1, Math.max(36, Math.min(48, iconSize)) * scaleFactor);
    const spare = ringsShown ? 0 : 24 * scaleFactor;
    const available = gap[1] - gap[0] - 2 * margin - spare;
    const heightFor = (size, codes) => agentCount * (size + (codes ? codeHeight : 0))
        + (agentCount - 1) * spacing;
    if (target < minimum || heightFor(minimum, false) > available) return null;
    const showCodes = heightFor(target, true) <= available;
    const ringSize = showCodes ? target : Math.min(target,
        Math.floor((available - (agentCount - 1) * spacing) / agentCount));
    const height = heightFor(ringSize, showCodes);
    return {x: x1 + (x2 - x1 - ringSize) / 2, y: gap[1] - margin - height,
        width: ringSize, height, ringSize, showCodes, codeHeight, spacing};
}

// Danh sách không đổi theo app đang mở, để các biểu tượng cạnh nó đứng yên.
export function sideProviders(focus, lastProvider, settings) {
    if (settings.unfocusMode === 'last') return visibleProviders(null, lastProvider, settings);
    if (settings.unfocusMode === 'collapse' && !focus) return [];
    return visibleProviders(null, null, {...settings, unfocusMode: 'pinned'});
}

export function pacingFraction(windowId, resetsAt, usageDisplay = 'left', nowMs = Date.now()) {
    const resetMs = Date.parse(resetsAt ?? '');
    if (!Number.isFinite(resetMs) || resetMs <= nowMs) return null;
    const cycleMs = windowId === 'session' ? 5 * 3600 * 1000 : windowId === 'weekly' ? 7 * 24 * 3600 * 1000 : null;
    if (!cycleMs) return null;
    const remainingRatio = Math.max(0, Math.min(1, (resetMs - nowMs) / cycleMs));
    return usageDisplay === 'used' ? (1 - remainingRatio) * 100 : remainingRatio * 100;
}

export function formatReset(resetsAt, mode = 'countdown', nowMs = Date.now(), windowId = null, language = 'en') {
    const resetMs = Date.parse(resetsAt ?? '');
    if (!Number.isFinite(resetMs) || resetMs <= 86400000 || (windowId && resetMs <= nowMs)) return '';
    if (mode === 'clock') {
        const d = new Date(resetMs);
        const clock = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        if (windowId !== 'weekly') return clock;
        if (resetMs - nowMs > (6 * 24 + 23) * 3600000)
            return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${clock}`;
        const days = language === 'vi' ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
            : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        return `${days[d.getDay()]} ${clock}`;
    }
    const totalMin = Math.max(0, Math.ceil((resetMs - nowMs) / 60000));
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `${days}d${hours}h`;
    if (hours > 0) return `${hours}h${mins}m`;
    return `${mins}m`;
}

export function formatIdle(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return 'No data';
    if (seconds < 60) return '<1m';
    const mins = Math.round(seconds / 60);
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h${mins % 60 ? `${mins % 60}m` : ''}`;
    return `${Math.floor(hours / 24)}d`;
}

export function formatCompactTokens(val) {
    if (!Number.isFinite(val)) return '—';
    if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M`;
    if (val >= 1e3) return `${(val / 1e3).toFixed(1)}k`;
    return `${Math.round(val)}`;
}

export function resolveTempState(activity = {}, settings = DEFAULT_SETTINGS) {
    const m = activity?.tempMetrics ?? {};
    const cfg = normalizeSettings(settings);
    const ctxWarn = Number.isFinite(m.contextPercent) && m.contextPercent >= cfg.contextWarnPercent;
    if (m.idleSeconds >= Math.max(3600, cfg.coldRiskMinutes * 120))
        return {state: 'IDLE', warn: false, ctxWarn: false};
    const coldRisk = Number.isFinite(m.idleSeconds)
        ? m.idleSeconds > cfg.coldRiskMinutes * 60
        : m.coldRisk === true;
    if (coldRisk) return {state: 'COLD-RISK', warn: true, ctxWarn};
    if (Number.isFinite(m.cacheHitPercent)) {
        if (m.cacheHitPercent >= Math.max(95, cfg.warmCachePercent)) return {state: 'HOT', warn: ctxWarn, ctxWarn};
        if (m.cacheHitPercent >= cfg.warmCachePercent) return {state: 'WARM', warn: ctxWarn, ctxWarn};
        if (m.cacheHitPercent < cfg.coldCachePercent) return {state: 'COLD', warn: true, ctxWarn};
        return {state: 'OK', warn: ctxWarn, ctxWarn};
    }
    return {
        state: activity?.temp ? String(activity.temp).toUpperCase() : 'READY',
        warn: ctxWarn,
        ctxWarn,
    };
}

function providerName(id) {
    return id === 'claude' ? 'Claude' : id === 'codex' ? 'Codex' : 'Antigravity';
}

function clipText(str, max = 34) {
    const s = String(str ?? '').trim();
    if (s.length <= max) return s;
    return `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function compactSessionActivity(sessions = [], settings = DEFAULT_SETTINGS, fallbackId = 'codex', fallbackProvider = {}) {
    const cfg = normalizeSettings(settings);
    const list = Array.isArray(sessions)
        ? sessions.filter(s => s && cfg.enabledProviders.includes(s.provider))
        : [];
    const vi = cfg.language === 'vi';
    if (sessions === null) {
        return {
            provider: fallbackId, status: 'idle', count: 0, warn: true, working: false,
            top: vi ? 'Thiếu dữ liệu mới' : 'No fresh data',
            bot: vi ? 'Kiểm tra lần cập nhật cuối' : 'Check last update',
        };
    }
    if (!list.length) {
        const idle = fallbackProvider?.activity?.tempMetrics?.idleSeconds;
        return {
            provider: fallbackId, status: 'idle', count: 0, warn: false, working: false,
            top: vi ? 'Chưa có phiên gần đây' : 'No recent sessions',
            bot: Number.isFinite(idle)
                ? [providerName(fallbackId), vi ? `Lần cuối cách đây ${formatIdle(idle)}` : `Last event ${formatIdle(idle)} ago`].join(' · ')
                : providerName(fallbackId),
        };
    }

    const coldSecs = cfg.coldRiskMinutes * 60;
    // Producer xếp phiên đang chạy và mới cập nhật nhất lên đầu.
    const primary = list.find(s => s.status === 'working') ?? list.find(s => s.status === 'waiting') ?? list[0];
    let effectiveStatus = primary.status || 'idle';
    const liveColdRisk = Number.isFinite(primary.idleSeconds)
        ? primary.idleSeconds > coldSecs && primary.idleSeconds < Math.max(3600, coldSecs * 2)
        : primary.coldRisk === true;
    if (effectiveStatus === 'idle' && liveColdRisk) effectiveStatus = 'cold_risk';
    else if (effectiveStatus === 'cold_risk' && !liveColdRisk) effectiveStatus = 'idle';

    const name = providerName(primary.provider);
    const title = clipText(primary.title, 64);
    const top = title && title.toLowerCase() !== name.toLowerCase()
        ? title : (vi ? 'Phiên chưa đặt tên' : 'Untitled session');
    const status = effectiveStatus === 'working' ? 'WORKING'
        : effectiveStatus === 'waiting' ? 'WAITING'
        : effectiveStatus === 'completed' ? 'DONE' : 'IDLE';
    const position = list.indexOf(primary) + 1;
    return {
        provider: primary.provider,
        status: effectiveStatus,
        statusLabel: status,
        top: cfg.privacyMode ? (vi ? 'Phiên riêng tư' : 'Private session') : top,
        bot: `${name} · ${status} · ${position}/${list.length}`,
        warn: effectiveStatus === 'waiting',
        working: effectiveStatus === 'working',
        count: list.length,
        session: primary,
    };
}

// Chỉ dùng mẫu token thuộc phiên mang tên ở bên trái. Quota theo tài khoản
// có thể bao gồm nhiều phiên đồng thời nên không dùng để suy ra Burn của phiên.
export function compactTempLines(session, settings = DEFAULT_SETTINGS) {
    const valid = n => Number.isFinite(n) && n >= 0;
    const percent = n => valid(n) && n <= 100 ? n : null;
    const hit = percent(session?.cacheHitPercent);
    const ctx = percent(session?.contextPercent);
    const metrics = {...session, cacheHitPercent: hit, contextPercent: ctx};
    const {state, warn} = resolveTempState({tempMetrics: metrics}, settings);
    const label = state === 'COLD-RISK' ? 'COLD-RISK'
        : hit === null ? 'CACHE —'
        : state === 'OK' ? 'MIXED CACHE' : `${state} CACHE`;
    const cache = hit === null ? label : `${label} ${Math.round(hit * 10) / 10}%`;
    const context = ctx === null ? '' : ` · CTX ${Math.round(ctx * 10) / 10}%`;
    const turn = valid(session?.tokensPerTurn) ? `${formatCompactTokens(session.tokensPerTurn)} tok/turn` : '—';
    const rate = valid(session?.tokensPerHour) ? ` · ~${formatCompactTokens(session.tokensPerHour)}/h` : '';
    return {top: cache + context, bot: `BURN ${turn}${rate}`, warn, state};
}

export function tempRows(activity = {}) {
    const m = activity.tempMetrics ?? {};
    const n = (value, unit) => Number.isFinite(value) ? `${Math.round(value * 10) / 10}${unit}` : 'No data';
    return [
        `Cold/warm: ${activity.temp ?? 'No data'} · cache ${n(m.cacheHitPercent, '%')}`,
        `Idle: ${n(m.idleSeconds, ' s')} · cold-risk: ${m.coldRisk === true ? 'Có' : m.coldRisk === false ? 'Không' : 'No data'}`,
        `Burn: ${n(m.tokensPerTurn, ' tokens/turn')}`,
        `Burn: ${n(m.tokensPerHour, ' tokens/giờ')}`,
        `Context: ${n(m.contextPercent, '%')}`,
        `Burn quota: ${Object.entries(m.quotaBurnPerHour ?? {}).map(([id, v]) => `${id} ${n(v, ' pp/giờ')}`).join(' · ') || 'No data'}`,
        `Mẫu token: ${n(m.sampleSeconds, ' s')}`,
        `Mẫu quota: ${n(m.quotaSampleSeconds, ' s')}`,
        `Lúc: ${m.observedAt ?? 'No data'}`,
    ];
}

function dockAlertsOn(id, limit, alerts) {
    return alerts?.dock !== false &&
        !(Array.isArray(alerts?.windows) && !alerts.windows.includes(`${id}/${limit.id}`));
}

// Dùng quota còn lại kể cả khi widget đang hiển thị phần trăm đã dùng.
export function quotaTone(id, limit, alerts, fallbackLow = 20) {
    if (!dockAlertsOn(id, limit, alerts)) return '';
    const low = alerts?.low ?? fallbackLow;
    const critical = alerts?.critical ?? Math.min(5, low);
    if (limit.percentRemaining <= critical) return 'qw-pct-crit';
    if (limit.percentRemaining <= low) return 'qw-pct-warn';
    return '';
}

export function widgetMonitor(choice, primary, focused, count) {
    const index = choice === 'focus' ? focused : Number(choice) - 1;
    return Number.isInteger(index) && index >= 0 && index < count ? index : primary;
}

export function densityTiers(choice, height) {
    if (height < 46 || choice === 'minimal') return ['minimal'];
    return choice === 'compact' || (choice === 'auto' && height < 52)
        ? ['compact-reset', 'compact', 'minimal'] : ['full', 'compact-reset', 'compact', 'minimal'];
}

export function dockPalette(color) {
    if (!color || ![color.red, color.green, color.blue, color.alpha]
        .every(v => Number.isFinite(v) && v >= 0 && v <= 255) || !color.alpha) return null;
    const {red, green, blue, alpha} = color;
    const light = red * 0.299 + green * 0.587 + blue * 0.114 >= 145;
    // Giữ chữ đọc được khi nền Dock gần như trong suốt trên ảnh nền sáng.
    const opacity = Math.max(0.78, alpha / 255).toFixed(3);
    return {theme: light ? 'paper' : 'obsidian', background: `rgba(${red}, ${green}, ${blue}, ${opacity})`};
}

export function previewPosition(area, box, edge, width, height) {
    const vertical = edge === 'left' || edge === 'right';
    const x = vertical ? (edge === 'left' ? box.x + box.width + 8 : box.x - width - 8)
        : box.x + (box.width - width) / 2;
    const y = vertical ? box.y + (box.height - height) / 2
        : edge === 'top' ? box.y + box.height + 8 : box.y - height - 8;
    return [Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
        Math.round(Math.max(area.y, Math.min(y, area.y + area.height - height)))];
}

// Tránh báo hết hoặc đầy khi quota thực tế chưa chạm biên.
export function dockPercent(remaining, usageDisplay = 'left') {
    const rem = Math.max(0, Math.min(100, remaining));
    const value = usageDisplay === 'used' ? 100 - rem : rem;
    return value === 0 || value === 100 ? value : Math.max(1, Math.min(99, Math.round(value)));
}

export function dockQuotaLabel(remaining, settings, bare = false) {
    const value = dockPercent(remaining, settings.usageDisplay);
    const word = settings.usageDisplay === 'used' ? (settings.language === 'vi' ? 'đã dùng' : 'used')
        : (settings.language === 'vi' ? 'còn' : 'left');
    return `${value}%${bare ? '' : ' ' + word}`;
}

export function dockWindows(provider) {
    if (provider?.stale || provider?.error) return [];
    return (Array.isArray(provider?.windows) ? provider.windows : [])
        .filter(w => ['session', 'weekly'].includes(w?.id)
            && Number.isFinite(w.percentRemaining) && w.percentRemaining >= 0 && w.percentRemaining <= 100)
        .sort((a, b) => (a.id === 'session' ? 0 : 1) - (b.id === 'session' ? 0 : 1));
}

// Trạng thái chung cho thanh trên, thanh đáy và menu, để cùng một số có cùng màu và ý nghĩa.
// `tight` là hạn mức còn ít nhất; bằng nhau thì lấy phiên 5 giờ.
export function quotaState(id, provider, settings, alerts, now = Date.now()) {
    const sampled = Date.parse(provider?.quotaSampledAt);
    const fresh = provider?.quotaSampledAt == null || (sampled <= now &&
        now - sampled <= (provider.quotaSource === 'desktop' ? 1200000 : 480000));
    const windows = !fresh ? [] : dockWindows(provider)
        .filter(w => !w.resetsAt || Date.parse(w.resetsAt) > now)
        .map(w => {
            const end = provider.activity?.tempMetrics?.quotaTrends?.[w.id]?.depletesAt * 1000;
            const depletes = w.percentRemaining > 0 && end >= now && end < Date.parse(w.resetsAt) ? end : null;
            const tone = quotaTone(id, w, alerts, settings.lowQuotaPercent) ||
                (depletes && alerts?.forecast !== false && dockAlertsOn(id, w, alerts) ? 'qw-pct-warn' : '');
            return {...w, depletes, tone, mark: tone === 'qw-pct-crit' ? '!' : tone ? '▲' : ''};
        });
    const tight = windows.reduce((a, b) => !a || b.percentRemaining < a.percentRemaining ? b : a, null);
    return {id, name: providerName(id), windows, tight};
}

// Câu đọc cho trình đọc màn hình: luôn nêu đủ hạn mức và còn/đã dùng, kể cả khi phần nhìn thấy đã rút gọn.
export function spokenQuota({name, tight}, running, settings) {
    const vi = settings.language === 'vi';
    const quota = tight ? `${tight.id === 'weekly' ? (vi ? 'tuần' : 'weekly') : (vi ? 'phiên 5 giờ' : '5-hour')} ` +
        dockQuotaLabel(tight.percentRemaining, settings) : (vi ? 'chưa có số liệu mới' : 'no fresh data');
    return `${name} ${quota}${running ? (vi ? ', đang chạy' : ', running') : ''}`;
}

export function isRunning(id, sessions) {
    return Array.isArray(sessions) && sessions.some(s => s?.provider === id && s.status === 'working');
}

export function dockCaption(limit, tier, settings, now = Date.now()) {
    const name = limit.id === 'session' ? '5H' : tier === 'full'
        ? (settings.language === 'vi' ? 'Tuần' : 'Week') : 'WK';
    const reset = tier === 'compact' ? ''
        : formatReset(limit.resetsAt, settings.resetDisplay, now, limit.id, settings.language);
    return reset ? `${name} ${reset}` : name;
}

export function quotaLabel(remaining, settings) {
    const vi = settings.language === 'vi';
    const used = settings.usageDisplay === 'used';
    const word = used ? (vi ? 'đã dùng' : 'used') : (vi ? 'còn' : 'left');
    return Number((used ? 100 - remaining : remaining).toFixed(2)) + '% ' + word;
}

export function quotaPreview(ids, quotas, settings, now = Date.now()) {
    const vi = settings.language === 'vi';
    const lines = [];
    for (const id of ids) {
        const p = quotas.get(id);
        const windows = (p?.windows ?? []).filter(w => ['session', 'weekly'].includes(w.id)
            && Number.isFinite(w.percentRemaining) && w.percentRemaining >= 0 && w.percentRemaining <= 100);
        const name = providerName(id);
        if (p?.stale || p?.error || !windows.length) {
            lines.push(name + (vi ? ' · Thiếu dữ liệu mới' : ' · No fresh data'));
            continue;
        }
        for (const w of windows) {
            const kind = w.id === 'session' ? '5h' : vi ? 'Tuần' : 'Week';
            let line = `${name} · ${kind} · ${quotaLabel(w.percentRemaining, settings)}`;
            const reset = Date.parse(w.resetsAt);
            if (reset > now) {
                line += (vi ? ' · Cấp lại sau ' : ' · Reset in ') + formatReset(w.resetsAt, 'countdown', now);
                const end = p.activity?.tempMetrics?.quotaTrends?.[w.id]?.depletesAt * 1000;
                if (end > now && end < reset)
                    line += (vi ? ' · Hết sau ~' : ' · Runs out in ~') + formatReset(new Date(end).toISOString(), 'countdown', now);
                else if (end >= reset)
                    line += vi ? ' · Đủ tới lúc cấp lại' : ' · On track';
            } else {
                line += vi ? ' · Chưa rõ giờ cấp lại' : ' · Reset unknown';
            }
            lines.push(line);
        }
    }
    return lines;
}

export function fitMinimal(box, width) {
    if (!box || box.width <= width) return box;
    const x = box.side === 'left' ? box.x + box.width - width : box.x;
    return {...box, x, width};
}
