const PREFERRED_PROVIDERS = ['claude', 'codex', 'antigravity'];
const VALID_PROVIDERS = new Set(['codex', 'claude', 'antigravity']);
const MIN_WIDTH = 220;
const MAX_WIDTH = 960;
const AUX_MAX_WIDTH = 760;
const EDGE_MARGIN = 14;
const DOCK_GAP = 10;

export const DEFAULT_SETTINGS = Object.freeze({
    schemaVersion: 1,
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
});

export function normalizeSettings(raw = {}) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const theme = ['obsidian', 'warm', 'paper'].includes(s.theme) ? s.theme : DEFAULT_SETTINGS.theme;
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
        theme,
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

export function quotasFromSnapshot(snapshot, now = Date.now(), settings = DEFAULT_SETTINGS) {
    if (snapshot?.schemaVersion !== 1) return new Map();
    const observed = Date.parse(snapshot?.updatedAt ?? '');
    const cfg = normalizeSettings(settings);
    const maxAgeMs = (cfg.refreshIntervalSec * 2 + 60) * 1000;
    const expired = !Number.isFinite(observed) || now - observed > maxAgeMs || observed > now + 30000;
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

export function slotsForDock(monitor, dockBox, options = {}) {
    const workArea = options?.workArea ?? null;
    const areaX = Number.isFinite(workArea?.x) ? workArea.x : monitor.x;
    const areaY = Number.isFinite(workArea?.y) ? workArea.y : monitor.y;
    const areaWidth = Number.isFinite(workArea?.width) && workArea.width > 0 ? workArea.width : monitor.width;
    const areaHeight = Number.isFinite(workArea?.height) && workArea.height > 0 ? workArea.height : monitor.height;
    const areaBottom = areaY + areaHeight;

    const left = areaX + EDGE_MARGIN;
    const right = areaX + areaWidth - EDGE_MARGIN;
    const middle = Math.round((left + right) / 2);
    const dockLeft = dockBox ? Math.min(right, Math.max(left, dockBox.x1 - DOCK_GAP)) : middle - DOCK_GAP;
    const dockRight = dockBox ? Math.max(left, Math.min(right, dockBox.x2 + DOCK_GAP)) : middle + DOCK_GAP;

    const minH = Math.max(44, Math.round(Number.isFinite(options?.minHeight) ? options.minHeight : 44));
    const maxH = Math.max(minH, Math.round(Number.isFinite(options?.maxHeight) ? options.maxHeight : 96));
    const monitorBottom = monitor.y + monitor.height;
    const height = dockBox
        ? Math.max(minH, Math.min(maxH, Math.round(dockBox.y2 - dockBox.y1)))
        : Math.max(minH, 52);

    const dockCenter = dockBox ? (dockBox.y1 + dockBox.y2) / 2 : areaBottom - height / 2 - EDGE_MARGIN;
    const minY = dockBox ? monitor.y : areaY;
    const maxY = dockBox ? monitorBottom - height : areaBottom - height - EDGE_MARGIN;

    return {
        left: {start: left, end: dockLeft},
        right: {start: dockRight, end: right},
        y: Math.max(minY, Math.min(maxY, Math.round(dockCenter - height / 2))),
        height,
        fallbackY: Math.max(areaY + EDGE_MARGIN, Math.round((dockBox?.y1 ?? areaBottom) - DOCK_GAP - height)),
    };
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
    const width = Math.min(preferredWidth, avail);
    if (avail >= MIN_WIDTH) {
        const x = side === 'left' ? Math.max(slot.start, slot.end - width) : slot.start;
        return {x, y: slots.y, width, height: slots.height, side};
    }

    const fallbackWidth = Math.min(420, slots.right.end - slots.left.start);
    const x = side === 'left' ? slots.left.start : slots.right.end - fallbackWidth;
    return {x, y: slots.fallbackY, width: fallbackWidth, height: slots.height, side};
}

export function splitPlacements(slots, quotaSide = 'left', quotaDesiredWidth = MAX_WIDTH) {
    const qSide = quotaSide === 'right' ? 'right' : 'left';
    const aSide = qSide === 'left' ? 'right' : 'left';
    const qAvail = Math.floor(slotWidth(slots[qSide]));
    const aAvail = Math.floor(slotWidth(slots[aSide]));

    const quota = placementForSide(slots, qSide, Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.min(qAvail, quotaDesiredWidth))));
    let aux = null;
    if (aAvail >= 190 && quota.y === slots.y) {
        const w = Math.min(AUX_MAX_WIDTH, aAvail);
        const x = aSide === 'right' ? slots.right.start : Math.max(slots.left.start, slots.left.end - w);
        aux = {x, y: slots.y, width: w, height: slots.height, side: aSide};
    }
    return {quota, aux};
}

export function sideAtPoint(slots, x, y) {
    if (y >= slots.fallbackY && y <= slots.fallbackY + slots.height &&
        x >= slots.left.start && x <= slots.right.end)
        return x < (slots.left.start + slots.right.end) / 2 ? 'left' : 'right';
    if (y < slots.y - 44 || y > slots.y + slots.height + 20)
        return null;

    for (const side of ['left', 'right']) {
        const slot = slots[side];
        if (slotWidth(slot) >= MIN_WIDTH && x >= slot.start && x <= slot.end)
            return side;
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

export function pacingFraction(windowId, resetsAt, usageDisplay = 'left', nowMs = Date.now()) {
    const resetMs = Date.parse(resetsAt ?? '');
    if (!Number.isFinite(resetMs) || resetMs <= nowMs) return null;
    const cycleMs = windowId === 'session' ? 5 * 3600 * 1000 : windowId === 'weekly' ? 7 * 24 * 3600 * 1000 : null;
    if (!cycleMs) return null;
    const remainingRatio = Math.max(0, Math.min(1, (resetMs - nowMs) / cycleMs));
    return usageDisplay === 'used' ? (1 - remainingRatio) * 100 : remainingRatio * 100;
}

export function formatReset(resetsAt, mode = 'countdown', nowMs = Date.now()) {
    const resetMs = Date.parse(resetsAt ?? '');
    if (!Number.isFinite(resetMs) || resetMs <= 86400000) return '';
    if (mode === 'clock') {
        const d = new Date(resetMs);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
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
    const coldRisk = Number.isFinite(m.idleSeconds)
        ? m.idleSeconds > cfg.coldRiskMinutes * 60
        : m.coldRisk === true;
    if (coldRisk) return {state: 'COLD-RISK', warn: true, ctxWarn};
    if (Number.isFinite(m.cacheHitPercent)) {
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

export function compactActivityLines(id, provider = {}, nowMs = Date.now(), settings = DEFAULT_SETTINGS) {
    const label = id === 'claude' ? 'Claude' : id === 'codex' ? 'Codex' : 'Antigravity';
    const act = provider?.activity ?? {};
    const m = act.tempMetrics ?? {};
    const idle = formatIdle(m.idleSeconds);
    const {state, warn: cold} = resolveTempState(act, settings);
    const lastMs = Date.parse(act.lastEventAt ?? '');
    const timeStr = Number.isFinite(lastMs)
        ? new Date(lastMs).toLocaleTimeString('vi-VN', {hour: '2-digit', minute: '2-digit'})
        : 'No data';
    const cache = Number.isFinite(m.cacheHitPercent) ? `CACHE ${Math.round(m.cacheHitPercent)}%` : 'CACHE —';
    const ctx = Number.isFinite(m.contextPercent) ? `CTX ${Math.round(m.contextPercent * 10) / 10}%` : '';
    const top = `${label} · ${state} · ${timeStr}`;
    const bot = [`IDLE ${idle}`, cache, ctx].filter(Boolean).join(' · ');
    return {top, bot, warn: cold};
}

function clipText(str, max = 34) {
    const s = String(str ?? '').trim();
    if (s.length <= max) return s;
    return `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function compactSessionActivity(sessions = [], settings = DEFAULT_SETTINGS, fallbackId = 'codex', fallbackProvider = {}) {
    const enabled = Array.isArray(settings?.enabledProviders) && settings.enabledProviders.length
        ? settings.enabledProviders
        : DEFAULT_SETTINGS.enabledProviders;
    const list = Array.isArray(sessions)
        ? sessions.filter(s => s && enabled.includes(s.provider))
        : [];

    if (!list.length) {
        const fb = compactActivityLines(fallbackId, fallbackProvider, Date.now(), settings);
        return {
            provider: fallbackId,
            status: fb.warn ? 'cold_risk' : 'idle',
            top: fb.top,
            bot: fb.bot,
            warn: fb.warn,
            working: false,
            count: 0,
        };
    }

    const cfg = normalizeSettings(settings);
    const coldSecs = cfg.coldRiskMinutes * 60;
    const primary = list.find(s => s.status === 'working' || s.status === 'waiting') ?? list[0];
    let effectiveStatus = primary.status || 'idle';
    const liveColdRisk = Number.isFinite(primary.idleSeconds)
        ? primary.idleSeconds > coldSecs
        : primary.coldRisk === true;
    if (effectiveStatus === 'idle' && liveColdRisk) effectiveStatus = 'cold_risk';
    else if (effectiveStatus === 'cold_risk' && !liveColdRisk) effectiveStatus = 'idle';

    const stTag = effectiveStatus === 'working' ? 'WORKING'
        : effectiveStatus === 'waiting' ? 'WAITING'
        : effectiveStatus === 'cold_risk' ? 'COLD-RISK'
        : effectiveStatus === 'completed' ? 'DONE'
        : 'IDLE';
    const title = clipText(primary.title || primary.provider, 24);
    const countTag = list.length > 1 ? ` · 1/${list.length}` : '';
    const top = `${title} · ${stTag}${countTag}`;

    const idleStr = Number.isFinite(primary.idleSeconds)
        ? (primary.idleSeconds < 60 ? 'now' : formatIdle(primary.idleSeconds))
        : '—';
    const subTag = primary.subagentCount > 0 ? ` · ▸${primary.subagentCount}` : '';
    const cacheTag = Number.isFinite(primary.cacheHitPercent) ? `CACHE ${Math.round(primary.cacheHitPercent)}%` : '';
    const showPrompt = settings?.showPromptPreview !== false;

    let bot;
    if (showPrompt && primary.promptPreview) {
        bot = `${idleStr} · ${clipText(primary.promptPreview, 34)}${subTag}`;
    } else {
        const prov = primary.provider === 'claude' ? 'Claude' : primary.provider === 'codex' ? 'Codex' : 'Anti';
        const parts = [prov, primary.model ? clipText(primary.model, 16) : '', idleStr, cacheTag].filter(Boolean);
        bot = `${parts.join(' · ')}${subTag}`;
    }

    return {
        provider: primary.provider,
        status: effectiveStatus,
        top,
        bot,
        warn: effectiveStatus === 'cold_risk' || liveColdRisk,
        working: effectiveStatus === 'working',
        count: list.length,
    };
}

export function compactTempLines(activity = {}, settings = DEFAULT_SETTINGS) {
    const m = activity?.tempMetrics ?? {};
    const resolved = resolveTempState(activity, settings);
    const hasAny = Number.isFinite(m.idleSeconds) || Number.isFinite(m.cacheHitPercent) || m.coldRisk === true || Boolean(activity?.temp);
    const state = hasAny ? resolved.state : 'NO DATA';
    const cold = hasAny ? resolved.warn : false;
    const cache = Number.isFinite(m.cacheHitPercent) ? `${Math.round(m.cacheHitPercent)}%` : '—';
    const ctx = Number.isFinite(m.contextPercent) ? `${Math.round(m.contextPercent * 10) / 10}%` : '—';
    const tok = formatCompactTokens(m.tokensPerTurn);
    const rates = m.quotaBurnPerHour ?? {};
    const sBurn = Number.isFinite(rates.session) ? (Math.round(rates.session * 10) / 10) : '—';
    const wBurn = Number.isFinite(rates.weekly) ? (Math.round(rates.weekly * 10) / 10) : '—';
    return {
        top: `${state} · CACHE ${cache} · CTX ${ctx}`,
        bot: `BURN ${sBurn}/${wBurn} PP/H · ${tok}/TURN`,
        warn: cold,
    };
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
