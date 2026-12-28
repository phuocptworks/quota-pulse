import assert from 'node:assert/strict';
import {providerForWindow,providersForWidth,slotsForDock,placementForSide,quotasFromSnapshot} from '../extension/model.mjs';
assert.equal(providerForWindow(['antigravity.desktop']), 'antigravity');
assert.equal(providerForWindow(['com.openai.codex']), 'codex');
assert.equal(providerForWindow(['org.gnome.Terminal'], '⠋ claude task'), 'claude');
assert.equal(providerForWindow(['firefox'], 'codex docs'), null);
assert.equal(providerForWindow(['kitty'], 'project codex'), null);
assert.deepEqual(providersForWidth(new Map(), 'antigravity', 120),['claude','codex','antigravity']);
const slots=slotsForDock({x:0,y:0,width:1920,height:1080},{x1:700,x2:1200,y1:1010,y2:1070});
assert(placementForSide(slots,'left').x+placementForSide(slots,'left').width<700);
assert(placementForSide(slots,'right').x>1200);
const fixture={schemaVersion:1,updatedAt:new Date(0).toISOString(),providerQuotas:{codex:{windows:[{percentRemaining:0}]}}};
assert.equal(quotasFromSnapshot(fixture, 1000).get('codex').windows[0].percentRemaining,0);
assert.deepEqual(quotasFromSnapshot(fixture, 180001).get('codex').windows,[]);
assert.deepEqual(quotasFromSnapshot({...fixture,updatedAt:'bad'},1000).get('codex').windows,[]);
const narrow=slotsForDock({x:0,y:0,width:800,height:1080},{x1:40,x2:760,y1:1018,y2:1080});
assert.equal(placementForSide(narrow,'right').width,420);
console.log('12 kiểm tra focus/layout/TTL đạt');

const {focusState,tempRows,sideAtPoint}=await import('../extension/model.mjs');
assert.deepEqual(focusState('codex',null),{lastProvider:'codex',focused:null});
assert.equal(focusState('codex',null,true,'codex').focused,'codex');
assert.equal(focusState('codex','claude').lastProvider,'claude');
assert(tempRows({})[0].includes('No data'));
assert(tempRows({tempMetrics:{cacheHitPercent:0,tokensPerTurn:0,coldRisk:false}})[0].includes('0%'));
assert(tempRows({tempMetrics:{quotaBurnPerHour:{session:1.5}}})[5].includes('1.5 pp/giờ'));
assert.equal(sideAtPoint(slots,100,slots.y),'left');
assert.equal(sideAtPoint(slots,1800,slots.y),'right');
console.log('8 kiểm tra focus/popup/missing/units/drag đạt');

assert.equal(quotasFromSnapshot({...fixture,schemaVersion:2},1000).size,0);
for (const side of ['left','right']) {
 const box=placementForSide(slotsForDock({x:0,y:0,width:1920,height:1080},{x1:700,x2:1220,y1:1018,y2:1080}),side);
 assert(box.y>=0 && box.y+box.height<=1080);
}
assert.deepEqual(quotasFromSnapshot({...fixture,providerQuotas:{codex:{activity:{temp:'warm'},windows:[]}}},180001).get('codex').activity,{});
assert.equal(sideAtPoint(narrow,30,narrow.fallbackY+10),'left');
assert.equal(sideAtPoint(narrow,770,narrow.fallbackY+10),'right');

const {isPopupWindow}=await import('../extension/model.mjs');
assert.equal(isPopupWindow('local.quota.pulse',null),true);
assert.equal(isPopupWindow('local.quota.pulse.desktop',null),true);
assert.equal(isPopupWindow(null,'quota-pulse'),true);
assert.equal(isPopupWindow('firefox.desktop','firefox'),false);
assert.equal(isPopupWindow('org.example.popup','Quota Pulse'),false);
const firefox = focusState('codex',null,false,'codex');
assert.equal(firefox.focused,null);
assert.equal(focusState(firefox.lastProvider,null,true,firefox.focused).focused,null);
assert.equal(focusState('codex',null,true,null,true).focused,'codex');
assert.equal(focusState(null,null,true,null,true).focused,null);
assert.equal(focusState('codex',null,false,null,true).focused,null);
console.log('10 kiểm tra nhận dạng popup và focus hiệu lực đạt');

const {
  DEFAULT_SETTINGS,
  normalizeSettings,
  visibleProviders,
  splitPlacements,
  pacingFraction,
  formatReset,
  formatIdle,
  snapshotIsFresh,
  compactTempLines,
} = await import('../extension/model.mjs');

assert.equal(normalizeSettings({theme: 'bad', refreshIntervalSec: 999}).theme, 'obsidian');
assert.equal(normalizeSettings({theme: 'paper', refreshIntervalSec: 180}).refreshIntervalSec, 180);
assert.deepEqual(visibleProviders(null, 'claude', {...DEFAULT_SETTINGS, unfocusMode: 'pinned', pinnedProviders: ['codex', 'claude']}), ['codex', 'claude']);
assert.deepEqual(visibleProviders(null, 'claude', {...DEFAULT_SETTINGS, unfocusMode: 'collapse'}), []);
assert.deepEqual(visibleProviders('antigravity', 'claude', DEFAULT_SETTINGS), ['antigravity']);
const sp = splitPlacements(slots, 'left', 400);
assert(sp.quota.side === 'left' && sp.aux && sp.aux.side === 'right');
assert.equal(sp.quota.height, 60);
assert.equal(sp.quota.y, 1010);
// Ubuntu Dock (dash-max-icon-size=48, extend-height=false, 4px bottom margin):
const ubuntuDock = slotsForDock({x: 0, y: 0, width: 1920, height: 1080}, {x1: 600, x2: 1320, y1: 1004, y2: 1076});
assert.equal(ubuntuDock.height, 72);
assert.equal(ubuntuDock.y, 1004);
// GNOME 46, Ubuntu Dock 90. Nền Dock đã nằm bên trong margin trên 1 px, dưới 4 px.
const {dockActorBounds} = await import('../extension/model.mjs');
const background = {
    mapped: true,
    has_allocation: () => true,
    get_transformed_position: () => [510, 1010],
    get_transformed_size: () => [899, 66],
    get_theme_node: () => assert.fail('Không trừ margin khỏi allocation lần nữa'),
};
const visibleBox = dockActorBounds(background);
assert.deepEqual(visibleBox, {x1: 510, x2: 1409, y1: 1010, y2: 1076});
const measured = splitPlacements(slotsForDock({x: 0, y: 0, width: 1920, height: 1080}, visibleBox));
for (const widget of [measured.quota, measured.aux]) {
    assert.equal(widget.y, visibleBox.y1);
    assert.equal(widget.y + widget.height, visibleBox.y2);
}
assert.equal(dockActorBounds(null), null);
assert.equal(dockActorBounds({...background, mapped: false}), null);
assert.equal(dockActorBounds({...background, has_allocation: () => false}), null);
assert.equal(dockActorBounds({...background, get_transformed_size: () => [899, NaN]}), null);
assert.equal(dockActorBounds({...background, get_transformed_size: () => [899, 0]}), null);
assert.deepEqual(dockActorBounds({...background, get_transformed_position: () => [-10.6, 1010.3],
    get_transformed_size: () => [899.4, 65.3]}), {x1: -11, x2: 889, y1: 1010, y2: 1076});
console.log('Đạt kiểm tra vùng nền Dock và căn dọc cả hai widget');
// Ubuntu 24.04, WhiteSur, icon 40 px. Cửa sổ tối đa hóa dừng trước nền Dock 1 px.
const screen = {x: 0, y: 0, width: 1920, height: 1080};
const whiteSur = {x1: 550, x2: 1370, y1: 1005, y2: 1071};
function dockSlots(gap, minHeight = 44) {
    const workArea = {...screen, y: 28, height: whiteSur.y1 - gap - 28};
    return slotsForDock(screen, whiteSur, {workArea, minHeight});
}
for (const gap of [0, 1, 4, 6, 9]) {
    const layout = splitPlacements(dockSlots(gap));
    for (const widget of [layout.quota, layout.aux]) {
        assert.equal(widget.y - (whiteSur.y1 - gap), Math.max(gap, 6));
        assert.equal(widget.y + widget.height / 2, 1038);
    }
}
assert.equal(dockSlots(1, 62).height, 62);
assert.equal(dockSlots(1, 62).y, 1007);
// Khi Dock tự ẩn, cửa sổ có thể phủ cả màn hình.
assert.equal(slotsForDock(screen, whiteSur, {workArea: screen}).height, 66);
const upperScreen = {...screen, y: -1080};
const upperDock = slotsForDock(upperScreen, {...whiteSur, y1: -75, y2: -9},
    {workArea: {...upperScreen, height: 1004}});
assert.equal(upperDock.y, -70);
assert.equal(upperDock.height, 56);
console.log('Đạt kiểm tra khoảng cách với cửa sổ và tâm hai widget');
// No bottom dock fallback keeps default 52px height and 14px bottom edge margin:
const noDock = slotsForDock({x: 0, y: 0, width: 1920, height: 1080}, null);
assert.equal(noDock.height, 52);
assert.equal(noDock.y, 1080 - 52 - 14);
// Left Ubuntu Dock (workArea starts at x=70) must not be overlapped:
const leftDockWorkArea = slotsForDock(
    {x: 0, y: 0, width: 1920, height: 1080},
    null,
    {workArea: {x: 70, y: 32, width: 1850, height: 1048}},
);
assert.equal(leftDockWorkArea.left.start, 84);
assert.equal(leftDockWorkArea.right.end, 1906);
assert.equal(leftDockWorkArea.y, 1080 - 52 - 14);
// Dash-to-Panel at bottom (no dashtodockContainer, workArea stops at y=1032):
const dashToPanel = slotsForDock(
    {x: 0, y: 0, width: 1920, height: 1080},
    null,
    {workArea: {x: 0, y: 0, width: 1920, height: 1032}},
);
assert.equal(dashToPanel.y, 1032 - 52 - 14);
// Content-aware minHeight prevents clipping on tiny docks:
const tinyDock = slotsForDock(
    {x: 0, y: 0, width: 1920, height: 1080},
    {x1: 700, x2: 1220, y1: 1040, y2: 1076},
    {minHeight: 48},
);
assert.equal(tinyDock.height, 48);
assert.equal(tinyDock.y, 1032);
// Adaptive border radius matches dock theme cleanly:
const {adaptiveBorderRadius} = await import('../extension/model.mjs');
assert.equal(adaptiveBorderRadius(24, 72), 18);
assert.equal(adaptiveBorderRadius(24, 52), 15);
assert.equal(adaptiveBorderRadius(10, 72), 10);
assert.equal(adaptiveBorderRadius(0, 72), 0);
assert.equal(adaptiveBorderRadius(null, 72), null);
const t0 = Date.parse('2026-12-08T03:00:00Z');
assert.equal(Math.round(pacingFraction('session', new Date(t0 + 2.5 * 3600 * 1000).toISOString(), 'left', t0)), 50);
assert.equal(formatReset(new Date(t0 + 194 * 60000).toISOString(), 'countdown', t0), '3h14m');
assert.equal(formatIdle(2507), '42m');
const {compactSessionActivity} = await import('../extension/model.mjs');
const mockSessions = [
    {provider: 'codex', title: 'demo-repo', status: 'cold_risk', coldRisk: true, idleSeconds: 600, promptPreview: 'Fix dock spacing', cacheHitPercent: 40, subagentCount: 0},
    {provider: 'claude', title: 'platform', status: 'working', coldRisk: false, idleSeconds: 12, model: 'sonnet-4-6', promptPreview: 'Audit middleware', cacheHitPercent: 92, subagentCount: 2},
];
const liveDock = compactSessionActivity(mockSessions, {...DEFAULT_SETTINGS, showPromptPreview: true});
assert.equal(liveDock.provider, 'claude');
assert.equal(liveDock.working, true);
assert.equal(liveDock.top, 'platform');
assert.equal(liveDock.bot, 'Claude · WORKING · 2/2');
assert.equal(liveDock.session, mockSessions[1]);
assert(!liveDock.bot.includes('Audit middleware'));
const fbDock = compactSessionActivity([], DEFAULT_SETTINGS, 'codex', {activity: {tempMetrics: {idleSeconds: 600}}});
assert(fbDock.top.includes('No recent sessions') && fbDock.count === 0);
assert(fbDock.bot.includes('10m'));
const waiting = {provider: 'codex', status: 'waiting', title: 'quota-pulse'};
const active = {provider: 'codex', title: 'Căn chỉnh widget', status: 'working',
    cacheHitPercent: 98, tokensPerTurn: 62600, tokensPerHour: 425600, contextPercent: 24.2};
const sessions = [active, waiting, ...Array(8).fill(mockSessions[0])];
const selected = compactSessionActivity(sessions);
assert.equal(selected.top, 'Căn chỉnh widget');
assert.equal(selected.bot, 'Codex · WORKING · 1/10');
const hot = compactTempLines(selected.session);
assert.equal(hot.top, 'HOT CACHE 98% · CTX 24.2%');
assert.equal(hot.bot, 'BURN 62.6k tok/turn · ~425.6k/h');
assert.equal(hot.warn, false);
const other = {...active, title: 'B', cacheHitPercent: 0, tokensPerTurn: 0, tokensPerHour: null, contextPercent: null};
const switched = compactSessionActivity([other, active]);
assert.equal(switched.top, 'B');
assert.equal(compactTempLines(switched.session).top, 'COLD CACHE 0%');
assert.equal(compactTempLines(switched.session).bot, 'BURN 0 tok/turn');
assert.equal(compactSessionActivity([waiting, active]).session, active);
assert.equal(compactSessionActivity([waiting]).bot, 'Codex · WAITING · 1/1');
assert.equal(compactSessionActivity([active, mockSessions[1]], {enabledProviders: ['claude']}).bot, 'Claude · WORKING · 1/1');
assert.equal(compactSessionActivity([{...active, title: 'Codex', promptPreview: 'private'}]).top, 'Untitled session');
assert.equal(compactSessionActivity(null).top, 'No fresh data');
assert.equal(compactTempLines(fbDock.session).bot, 'BURN —');
assert.equal(compactTempLines(compactSessionActivity(null).session).top, 'CACHE —');
assert.equal(compactTempLines(mockSessions[1]).top, 'WARM CACHE 92%');
assert.equal(compactTempLines(mockSessions[0]).state, 'COLD-RISK');
assert.equal(compactTempLines({...active, cacheHitPercent: 40}).top, 'MIXED CACHE 40% · CTX 24.2%');
assert.equal(compactTempLines({...active, cacheHitPercent: 95}).state, 'HOT');
assert.equal(compactTempLines(active, {warmCachePercent: 99}).state, 'OK');
assert.equal(compactTempLines({...active, contextPercent: 82}).warn, true);
assert(!snapshotIsFresh(fixture, 180001));
assert(!snapshotIsFresh({...fixture, updatedAt: new Date(31000).toISOString()}, 0));
assert(snapshotIsFresh(fixture, 1000));
console.log('Đạt kiểm tra tên phiên, trạng thái, cache và Burn theo từng phiên');
const {resolveTempState} = await import('../extension/model.mjs');
const customCfg = normalizeSettings({coldRiskMinutes: 15, warmCachePercent: 80, coldCachePercent: 90, contextWarnPercent: 70, lowQuotaPercent: 25});
assert.equal(customCfg.coldRiskMinutes, 15);
assert.equal(customCfg.warmCachePercent, 80);
assert.equal(customCfg.coldCachePercent, 79);
assert.equal(customCfg.contextWarnPercent, 70);
assert.equal(customCfg.lowQuotaPercent, 25);
assert.equal(resolveTempState({tempMetrics: {idleSeconds: 600, cacheHitPercent: 85}}, customCfg).state, 'WARM');
assert.equal(resolveTempState({tempMetrics: {idleSeconds: 600, cacheHitPercent: 85, contextPercent: 72}}, customCfg).warn, true);
assert.equal(resolveTempState({tempMetrics: {idleSeconds: 600, cacheHitPercent: 30}}, customCfg).state, 'COLD');
assert.equal(resolveTempState({tempMetrics: {idleSeconds: 950, cacheHitPercent: 95}}, customCfg).state, 'COLD-RISK');
const longWindowDock = compactSessionActivity([mockSessions[0]], {...DEFAULT_SETTINGS, coldRiskMinutes: 15});
assert.equal(longWindowDock.status, 'idle');
assert.equal(longWindowDock.warn, false);
const snap230 = {schemaVersion: 1, updatedAt: new Date(t0 - 230_000).toISOString(), providerQuotas: {codex: {stale: false, windows: [{id: 'session', percentRemaining: 70}], activity: {}}}};
const snap430 = {schemaVersion: 1, updatedAt: new Date(t0 - 430_000).toISOString(), providerQuotas: {codex: {stale: false, windows: [{id: 'session', percentRemaining: 70}], activity: {}}}};
const q230 = quotasFromSnapshot(snap230, t0, {...DEFAULT_SETTINGS, refreshIntervalSec: 180});
assert.equal(q230.get('codex').stale, false);
assert.equal(q230.get('codex').windows.length, 1);
const q430 = quotasFromSnapshot(snap430, t0, {...DEFAULT_SETTINGS, refreshIntervalSec: 180});
assert.equal(q430.get('codex').stale, true);
assert.equal(q430.get('codex').windows.length, 0);
console.log('Đạt kiểm tra cài đặt, bố trí, ngưỡng cảnh báo và tuổi dữ liệu');

// GNOME 46, nền WhiteSur đo ở 1920×1080. Khi đổi cạnh không đổi quotaSide.
const {collapsedPlacement, dockOnMonitor} = await import('../extension/model.mjs');
const edges = {
    top: [{x1: 528, x2: 1391, y1: 32, y2: 98}, {x: 0, y: 107, width: 1920, height: 973}],
    bottom: [whiteSur, {x: 0, y: 28, width: 1920, height: 968}],
    left: [{x1: 12, x2: 78, y1: 115, y2: 994}, {x: 87, y: 28, width: 1833, height: 1052}],
    right: [{x1: 1842, x2: 1908, y1: 115, y2: 994}, {x: 0, y: 28, width: 1833, height: 1052}],
};
for (const edge of ['top', 'bottom']) {
    const [bg, area] = edges[edge];
    for (const [x, y] of [[0, 0], [-1920, 186], [1920, -1080]]) {
        const monitor = {...screen, x, y};
        const box = {x1: x + bg.x1, x2: x + bg.x2, y1: y + bg.y1, y2: y + bg.y2};
        assert(dockOnMonitor(box, monitor, edge));
        for (const fixed of [true, false]) {
            const workArea = fixed ? {...area, x: x + area.x, y: y + area.y} : monitor;
            const layout = slotsForDock(monitor, box, {edge, workArea, panelBottom: y + 28});
            const {quota, aux} = splitPlacements(layout);
            const swapped = splitPlacements(layout, 'right');
            assert.deepEqual(swapped.quota, aux);
            assert.deepEqual(swapped.aux, quota);
            for (const panel of [quota, aux]) {
                assert(panel.x >= x && panel.x + panel.width <= x + screen.width);
                assert.equal(sideAtPoint(layout, panel.x + panel.width / 2, panel.y + panel.height / 2), panel.side);
                assert.equal(panel.y, box.y1);
                assert.equal(panel.height, 66);
            }
            assert.equal(box.x1 - quota.x - quota.width, 10);
            assert.equal(aux.x - box.x2, 10);
            assert.equal(collapsedPlacement(layout, 'left').height, 4);
            assert.equal(placementForSide(layout, 'right').side, 'right');
        }
    }
}
// Dock trái/phải, dài hay ngắn, cố định hay tự ẩn: một thanh ở đáy, không chạm Dock.
const {barPlacement, sideForm, sideProviders, quotaState, isRunning} = await import('../extension/model.mjs');
for (const edge of ['left', 'right']) {
    const [bg, area] = edges[edge];
    for (const [x, y] of [[0, 0], [-1920, 186], [1920, -1080]]) for (const box0 of [bg, {...bg, y1: 28, y2: 1080}]) for (const fixed of [true, false]) {
        const monitor = {...screen, x, y};
        const box = {x1: x + box0.x1, x2: x + box0.x2, y1: y + box0.y1, y2: y + box0.y2};
        const workArea = fixed ? {...area, x: x + area.x, y: y + area.y} : monitor;
        const layout = slotsForDock(monitor, box, {edge, workArea});
        for (const w of [120, 840, 5000]) {
            const bar = barPlacement(layout, w);
            assert(edge === 'left' ? bar.x >= box.x2 : bar.x + bar.width <= box.x1);
            assert(bar.x >= x && bar.x + bar.width <= x + 1920 && bar.y + bar.height <= y + 1080 && bar.width <= 1072);
        }
        const strip = barPlacement(layout, 120, 4);
        assert.equal(strip.y + 4, layout.y + layout.height);
    }
}
for (const [edge, [bg, area]] of Object.entries(edges)) {
    const dx = edge === 'left' ? -60 : edge === 'right' ? 60 : 0;
    const dy = edge === 'top' ? -60 : edge === 'bottom' ? 60 : 0;
    assert(!dockOnMonitor({x1: bg.x1 + dx, x2: bg.x2 + dx, y1: bg.y1 + dy, y2: bg.y2 + dy}, screen, edge));
    if (edge === 'bottom') continue;
    // Meta.Rectangle có thuộc tính trên prototype, không phải thuộc tính riêng.
    const workArea = Object.create(area);
    const full = dx ? {...bg, y1: 28, y2: 1080} : {...bg, x1: 0, x2: 1934};
    assert(dockOnMonitor(full, screen, edge));
    const row = slotsForDock(screen, full, {edge, workArea});
    const {quota, aux} = splitPlacements(row);
    assert(quota.x + quota.width < aux.x);
    for (const panel of [quota, aux]) {
        assert(panel.x >= area.x && panel.y >= area.y);
        assert(panel.x + panel.width <= area.x + area.width);
        assert(panel.y + panel.height <= area.y + area.height);
    }
}
const tinyTop = slotsForDock(screen, {...edges.top[0], y1: 28, y2: 60}, {edge: 'top', panelBottom: 28});
assert.equal(tinyTop.y, 28);
assert.equal(selected.statusLabel, 'WORKING');
console.log('Đạt kiểm tra bốn cạnh, màn hình lệch gốc, kéo đổi đầu, tự ẩn, thu gọn và Dock kéo dài');

const {topDockInset} = await import('../extension/model.mjs');
for (const [x, y] of [[1920, 0], [-1920, 186], [0, -1080], [0, 0]]) {
    const monitor = {...screen, x, y};
    const panel = {x1: x, x2: x + 1920, y1: y, y2: y + 28};
    const dock = {x1: x + 556, x2: x + 1363, y1: y, y2: y + 79};
    assert.equal(topDockInset(monitor, panel, dock), 28);
    assert.equal(topDockInset(monitor, panel, {...dock, y1: y + 8}), 20);
    const aligned = {...dock, y1: y + 28, y2: y + 107};
    assert.equal(topDockInset(monitor, panel, aligned), 0);
    assert.equal(topDockInset(monitor, panel, aligned, 28), 28);
    assert.equal(topDockInset(monitor, {...panel, y2: y + 36}, aligned, 28), 36);
    assert.equal(topDockInset(monitor, panel, {...aligned, y1: y + 56}, 28), 0);
    assert.equal(topDockInset(monitor, {...panel, x2: x - 1}, dock), 0);
    assert.equal(topDockInset(monitor, {...panel, y1: y + 1052, y2: y + 1080}, dock), 0);
    assert.equal(topDockInset(monitor, null, dock), 0);
}
console.log('Đạt kiểm tra bù phần Dock trên chồng thanh GNOME và tránh bù hai lần');

// Dạng cho Dock trái/phải và khóa cài đặt mới.
assert.equal(sideForm('bottom', {sideDock: 'top'}), '');
assert.equal(sideForm(undefined, {}), '');
for (const [saved, form] of [[undefined, 'top'], ['top', 'top'], ['dock', 'rings'], ['bottom', 'bottom']])
    assert.equal(sideForm('left', normalizeSettings({sideDock: saved})), form);
assert(!('sideDock' in normalizeSettings({})) && !('sideDock' in normalizeSettings({sideDock: 'x'})));
assert.equal(normalizeSettings({sideDock: 'dock'}).sideDock, 'dock');
const both = normalizeSettings({pinnedProviders: ['codex', 'claude']});
assert.deepEqual(sideProviders('antigravity', 'antigravity', both), ['codex', 'claude']);
assert.deepEqual(sideProviders(null, 'claude', {...both, unfocusMode: 'collapse'}), []);
assert.deepEqual(sideProviders('claude', 'claude', {...both, unfocusMode: 'collapse'}), ['codex', 'claude']);
assert.deepEqual(sideProviders('codex', 'codex', {...both, unfocusMode: 'last'}), ['codex']);

const at = Date.parse('2026-12-27T00:00:00Z');
const iso = h => new Date(at + h * 3600000).toISOString();
const quota = (session, weekly, extra = {}) => ({quotaSampledAt: iso(0), windows: [
    {id: 'weekly', percentRemaining: weekly, resetsAt: iso(30)}, {id: 'session', percentRemaining: session, resetsAt: iso(3)}], ...extra});
const state = (p, alerts) => quotaState('codex', p, both, alerts, at);
assert.equal(state(quota(98, 3)).tight.id, 'weekly');
assert.equal(state(quota(98, 3)).tight.mark, '!');
assert.equal(state(quota(40, 40)).tight.id, 'session');
assert.equal(state(quota(24, 46)).tight.tone, '');
const burn = {activity: {tempMetrics: {quotaTrends: {session: {depletesAt: (at + 3600000) / 1000}}}}};
assert.equal(state(quota(24, 46, burn)).tight.tone, 'qw-pct-warn');
assert.equal(state(quota(24, 46, burn), {forecast: false}).tight.tone, '');
assert.equal(state(quota(24, 46, burn), {dock: false}).tight.tone, '');
assert.equal(state(quota(24, 46, burn), {windows: ['codex/weekly']}).tight.tone, '');
assert.equal(state(quota(3, 46, burn)).tight.tone, 'qw-pct-crit');
assert.equal(state(quota(0, 46, burn)).tight.depletes, null);
for (const bad of [undefined, null, {}, quota(50, 50, {stale: true}), quota(50, 50, {error: 'x'}),
    quota(50, 50, {quotaSampledAt: iso(-1)}), quota(50, 50, {quotaSampledAt: iso(1)}), quota(NaN, 101)])
    assert.equal(state(bad).tight, null);
assert.equal(state({windows: [{id: 'session', percentRemaining: 5, resetsAt: iso(-1)}, {id: 'weekly', percentRemaining: 60}]}).tight.id, 'weekly');
const {spokenQuota} = await import('../extension/model.mjs');
assert.equal(spokenQuota(state(quota(98, 3)), true, both), 'Codex weekly 3% left, running');
assert.equal(spokenQuota(state(quota(24, 46)), false, {...both, language: 'vi', usageDisplay: 'used'}), 'Codex phiên 5 giờ 76% đã dùng');
assert.equal(spokenQuota(state({}), false, both), 'Codex no fresh data');
assert(isRunning('codex', [{provider: 'codex', status: 'working'}]) && !isRunning('codex', null) && !isRunning('claude', [{provider: 'codex', status: 'working'}]));
console.log('Đạt kiểm tra dạng cho Dock trái/phải, hạn mức còn ít nhất, dự báo và dữ liệu cũ');

const {quotaTone} = await import('../extension/model.mjs');
const quotaColor = (percentRemaining, opts = {}) => quotaTone('codex', {id:'session', percentRemaining}, opts);
assert.equal(quotaColor(21), '');
assert.equal(quotaColor(20), 'qw-pct-warn');
assert.equal(quotaColor(5), 'qw-pct-crit');
assert.equal(quotaColor(0, {dock:false}), '');
assert.equal(quotaColor(3, {windows:['codex/weekly']}), '');
assert.equal(quotaColor(12, {critical:12,low:30}), 'qw-pct-crit');
console.log('6 kiểm tra màu cảnh báo Dock đạt');

const qp = await import('../extension/model.mjs');
assert.equal(normalizeSettings({dockMonitor: '03'}).dockMonitor, 'primary');
assert.equal(normalizeSettings({dockMonitor: '3'}).dockMonitor, '3');
assert.equal(normalizeSettings({dockDensity: 'large'}).dockDensity, 'auto');
assert.equal(normalizeSettings({}).hoverPreview, true);
assert.equal(qp.widgetMonitor('focus', 1, 0, 3), 0);
assert.equal(qp.widgetMonitor('focus', 1, undefined, 3), 1);
assert.equal(qp.widgetMonitor('3', 1, 0, 3), 2);
assert.equal(qp.widgetMonitor('3', 1, 0, 2), 1);
assert.equal(qp.widgetMonitor('primary', 1, 0, 3), 1);
assert.deepEqual(qp.densityTiers('auto', 48), ['compact-reset','compact','minimal']);
assert.deepEqual(qp.densityTiers('full', 48), ['full','compact-reset','compact','minimal']);
assert.deepEqual(qp.densityTiers('full', 40), ['minimal']);
assert.deepEqual(qp.densityTiers('minimal', 76), ['minimal']);
assert.equal(qp.fitMinimal({x: 0, width: 350, side: 'left'}, 120).x, 230);
assert.equal(qp.fitMinimal({x: 20, width: 350, side: 'right'}, 120).x, 20);
assert.equal(qp.fitMinimal(null, 120), null);
assert.equal(qp.dockPalette({red: 255, green: 255, blue: 255, alpha: 255}).theme, 'paper');
assert.equal(qp.dockPalette({red: 0, green: 0, blue: 0, alpha: 1}).background, 'rgba(0, 0, 0, 0.780)');
assert.equal(qp.dockPalette({red: 0, green: 0, blue: 0, alpha: 0}), null);
assert.equal(compactSessionActivity(mockSessions, {privacyMode: true}).top, 'Private session');
assert.equal(compactSessionActivity(mockSessions, {privacyMode: true}).bot, liveDock.bot);
const area2 = {x: -1920, y: 30, width: 1920, height: 1050};
const anchor = {x: -1910, y: 44, width: 160, height: 70};
assert.deepEqual(qp.previewPosition(area2, anchor, 'left', 400, 60), [-1742, 49]);
assert.deepEqual(qp.previewPosition(area2, anchor, 'top', 400, 60), [-1920, 122]);
assert.deepEqual(qp.previewPosition(area2, anchor, 'bottom', 400, 60), [-1920, 30]);
assert.deepEqual(qp.previewPosition(area2, {...anchor, x:-200}, 'right', 400, 60), [-608, 49]);
console.log('Đạt kiểm tra mật độ, theo màn hình, riêng tư, màu và vị trí xem nhanh');

const {readFileSync} = await import('node:fs');
const {runInNewContext} = await import('node:vm');
const {quotaInsight, quotaChoice, trendLine} = runInNewContext(
    readFileSync(new URL('../ui/insights.js', import.meta.url), 'utf8') + '\n({quotaInsight,quotaChoice,trendLine})');
const testQuota = (session, weekly, end = 7200) => ({
    windows: [session, weekly].map((percentRemaining, i) => ({
        id: i ? 'weekly' : 'session', percentRemaining, resetsAt: new Date(t0 + 3600000).toISOString(),
    })),
    activity: {tempMetrics: {quotaTrends: {session: {
        samples: [[t0/1000-300, session+3], [t0/1000-60, session+1], [t0/1000, session]],
        depletesAt: t0/1000 + end,
    }}}},
});
const good = testQuota(72, 48);
const early = testQuota(90, 81, 1200);
const choose = (p, other = good, ids = ['codex','claude']) =>
    quotaChoice({codex:p, claude:other}, ids, 20, t0);
assert.equal(choose(early).pick.id, 'claude');
assert.equal(choose(testQuota(95, 12)).pick.id, 'claude');
assert.equal(choose(testQuota(51, 53)).pick.id, 'codex');
assert.equal(choose(testQuota(80, 20), early).risk.length, 2);
assert.equal(choose(good), null);
assert.equal(choose(early, good, ['codex']), null);
assert.equal(choose({...early, stale: true}), null);
assert.equal(choose({...early, error: 'failed'}), null);
assert.equal(choose({...early, windows: early.windows.slice(0,1)}), null);
assert.equal(choose(testQuota(90, 81, -10)), null);
assert.equal(quotaInsight(good, good.windows[0], t0 + 481000), null);
assert.equal(quotaInsight(good, {...good.windows[0], resetsAt: null}, t0).end, null);
assert.equal(quotaInsight(good, {...good.windows[0], resetsAt: new Date(t0).toISOString()}, t0), null);
const ramp = quotaInsight(early, early.windows[0], t0);
assert.equal(ramp.early, true);
assert.equal(trendLine(ramp.samples, true).last, 10);
assert.equal(trendLine(ramp.samples, false).minutes, 5);
assert.equal(trendLine(ramp.samples.slice(1), false), null);
assert.equal(trendLine([[0,90],[0,81],[60,50]], false), null);
assert.equal(trendLine([[0,90],[15,90],[60,90]], false).points, '1.0,8.0 16.5,8.0 63.0,8.0');
const hint = p => qp.quotaPreview(['codex'], new Map([['codex',p]]), {language:'vi',usageDisplay:'used'}, t0)[0];
assert.match(hint(early), /10% đã dùng.*Hết sau ~20m/);
assert.match(hint(good), /Đủ tới lúc cấp lại/);
assert.match(hint({...early,stale:true}), /Thiếu dữ liệu mới/);
console.log('Đạt kiểm tra dự báo, khuyến nghị, dữ liệu cũ và đồ thị quota');

assert.equal(resolveTempState({tempMetrics: {idleSeconds: 17 * 3600, coldRisk: true}}).warn, false);
assert.equal(resolveTempState({tempMetrics: {idleSeconds: 17 * 3600, coldRisk: true}}).state, 'IDLE');

assert.deepEqual(qp.densityTiers('compact', 76), ['compact-reset','compact','minimal']);
assert.deepEqual(qp.densityTiers('auto', 52), ['full','compact-reset','compact','minimal']);
for (const [remaining, left, used] of [[0,0,100],[0.3,1,99],[0.5,1,99],[50,50,50],
    [99.5,99,1],[99.7,99,1],[100,100,0]]) {
    for (const [usageDisplay, expected] of [['left',left],['used',used]]) {
        assert.equal(qp.dockPercent(remaining, usageDisplay), expected);
        for (const language of ['en','vi']) {
            const settings = {usageDisplay,language};
            assert.equal(qp.dockQuotaLabel(remaining,settings,true), expected+'%');
            const word = usageDisplay === 'used' ? (language === 'vi' ? 'đã dùng' : 'used') : (language === 'vi' ? 'còn' : 'left');
            assert.equal(qp.dockQuotaLabel(remaining,settings), expected+'% '+word);
        }
    }
}
// Dùng ngày địa phương để kiểm tra thứ không lệ thuộc múi giờ của máy test.
const sunday = new Date(2026,11,27,8,1).getTime();
const saturday = new Date(2026,11,26,8,1).getTime();
for (const language of ['en','vi']) {
    const config = {language,resetDisplay:'clock'};
    const weekly = {id:'weekly',resetsAt:new Date(sunday).toISOString()};
    assert.equal(qp.formatReset(weekly.resetsAt,'clock',saturday,'weekly',language), language === 'vi' ? 'CN 08:01' : 'Sun 08:01');
    for (let day=1; day<=6; day++) {
        const at = new Date(2026,11,27+day,8,1).toISOString();
        assert.match(qp.formatReset(at,'clock',Date.parse(at)-86400000,'weekly',language), language === 'vi' ? new RegExp('^T'+(day+1)+' ') : /^(Mon|Tue|Wed|Thu|Fri|Sat) /);
    }
    assert.equal(qp.formatReset(weekly.resetsAt,'clock',saturday,'session',language), '08:01');
    assert.equal(qp.formatReset(weekly.resetsAt,'clock',sunday-167*3600000,'weekly',language), language === 'vi' ? 'CN 08:01' : 'Sun 08:01');
    assert.equal(qp.formatReset(weekly.resetsAt,'clock',sunday-167*3600000-1,'weekly',language), '27/12 08:01');
    assert.equal(qp.formatReset(weekly.resetsAt,'clock',saturday), '08:01');
    assert.equal(qp.dockCaption(weekly,'compact-reset',config,saturday), language === 'vi' ? 'WK CN 08:01' : 'WK Sun 08:01');
    assert.equal(qp.dockCaption(weekly,'compact',config,saturday), 'WK');
    assert.equal(qp.dockCaption(weekly,'full',config,saturday), language === 'vi' ? 'Tuần CN 08:01' : 'Week Sun 08:01');
    for (const resetsAt of [null,'invalid',new Date(sunday).toISOString(),new Date(sunday-1).toISOString()]) {
        for (const resetDisplay of ['countdown','clock']) {
            assert.equal(qp.dockCaption({...weekly,resetsAt},'compact-reset',{...config,resetDisplay},sunday), 'WK');
            assert.equal(qp.dockCaption({id:'session',resetsAt},'compact-reset',{...config,resetDisplay},sunday), '5H');
        }
    }
    assert.equal(qp.dockCaption({id:'session',resetsAt:new Date(saturday+95*60000).toISOString()},'compact-reset',{language,resetDisplay:'countdown'},saturday), '5H 1h35m');
    assert.equal(qp.dockCaption(weekly,'compact-reset',{language,resetDisplay:'countdown'},sunday-6*86400000-3*3600000), 'WK 6d3h');
}
const reversed = {windows:[{id:'weekly',percentRemaining:19},{id:'other',percentRemaining:40},
    {id:'session',percentRemaining:28},{id:'session',percentRemaining:NaN},{id:'weekly',percentRemaining:101}]};
assert.deepEqual(qp.dockWindows(reversed).map(w=>w.id), ['session','weekly']);
assert.equal(reversed.windows[0].id, 'weekly');
for (const provider of [null,{}, {...reversed,stale:true},{...reversed,error:'failed'}]) assert.deepEqual(qp.dockWindows(provider), []);
assert.equal(qp.quotaLabel(0.3,{language:'en',usageDisplay:'left'}), '0.3% left');
console.log('Đạt kiểm tra tier reset, làm tròn Dock, caption, thứ/ngày, reset quá hạn và thứ tự cửa sổ');

// Geometry của vòng trong Dock: chỉ hộp icon/nút thật mới chiếm chỗ.
const {dockRingGeometry} = qp;
const rect = (y1, y2, x1 = 0, x2 = 64) => ({x1, x2, y1, y2});
const ringInput = {background: rect(0, 800), items: [rect(12, 76), rect(84, 148)],
    showApps: rect(724, 788), iconSize: 48, scaleFactor: 1, agentCount: 3, ringsShown: true};
const geometry = patch => dockRingGeometry({...ringInput, ...patch});
const bottomApps = geometry({});
assert.equal(bottomApps.y + bottomApps.height, 712);
assert.equal(bottomApps.ringSize, 48);
assert.equal(bottomApps.showCodes, true);
assert.equal(bottomApps.x, 8);
// Show Apps ở trên, ẩn, hoặc ngay sau icon cuối trong vùng cuộn.
assert.equal(geometry({items: [rect(84, 148), rect(156, 220)], showApps: rect(12, 76)}).y
    + bottomApps.height, 788);
assert.equal(geometry({showApps: null}).y + bottomApps.height, 788);
assert.equal(geometry({showApps: rect(156, 220)}).y + bottomApps.height, 788);
// Icon căn giữa: lấy khoảng lớn nhất, bằng nhau thì chọn khoảng dưới.
assert.equal(geometry({items: [rect(350, 450)], showApps: null}).y + bottomApps.height, 788);
const above = geometry({items: [rect(540, 700)], showApps: rect(712, 788)});
assert.equal(above.y + above.height, 528);
assert.equal(geometry({items: [], showApps: null}).y + bottomApps.height, 788);
assert.equal(geometry({items: []}).y + bottomApps.height, 712);
assert.equal(geometry({background: rect(0, 220), items: [rect(12, 76), rect(84, 148)],
    showApps: rect(156, 208)}), null, 'Dock thu ngắn không chứa nổi ba agent');
// Khoảng chồng nhau, icon cuộn một phần/ngoài nền và sai thứ tự không tạo khe giả.
assert.equal(geometry({items: [rect(200, 800), rect(-100, 200)], showApps: null}), null);
assert.deepEqual(geometry({items: [rect(84, 148), rect(-40, 76), rect(900, 960)]}), bottomApps);
assert.equal(geometry({items: [rect(0, 800, 100, 164)], showApps: null}).y + bottomApps.height, 788);
// Icon nhỏ vẫn có vòng 36 px, icon lớn chặn ở 48 px; không được ép nền Dock rộng ra.
for (const [iconSize, expected] of [[24, 36], [32, 36], [48, 48], [64, 48]]) {
    for (const agentCount of [1, 2, 3]) {
        const g = geometry({iconSize, agentCount});
        assert.equal(g.ringSize, expected);
        assert.equal(g.height, agentCount * (expected + 14) + (agentCount - 1) * 8);
        assert(g.y >= 148 + 12 && g.y + g.height <= 724 - 12);
        assert(g.x >= 0 && g.x + g.width <= 64);
    }
}
assert.equal(geometry({background: rect(0, 800, 0, 40)}).ringSize, 40);
assert.equal(geometry({background: rect(0, 800, 0, 35)}), null);
// Thứ tự giảm: bỏ code, giữ cỡ icon, co tới 36, cuối cùng về thanh trên.
for (const agentCount of [1, 2, 3]) {
    const height = size => agentCount * size + (agentCount - 1) * 8 + 24;
    const small = (h, ringsShown = true) => geometry({background: rect(0, h), items: [], showApps: null,
        agentCount, ringsShown});
    assert.equal(small(height(62)).showCodes, true);
    assert.equal(small(height(62) - 1).showCodes, false);
    assert.equal(small(height(48)).ringSize, 48);
    assert.equal(small(height(44)).ringSize, 44);
    assert.equal(small(height(36)).ringSize, 36);
    assert.equal(small(height(36) - 1), null);
    // Đã ở trong Dock thì dùng sát ngưỡng; từ thanh trên cần dư 24 px.
    assert.equal(small(height(36) + 23, false), null);
    assert.equal(small(height(36) + 24, false).ringSize, 36);
    assert.equal(small(height(36) + 24, true).ringSize >= 36, true);
}
const twice = b => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v * 2]));
const doubled = geometry({background: twice(ringInput.background), items: ringInput.items.map(twice),
    showApps: twice(ringInput.showApps), scaleFactor: 2});
for (const key of ['x', 'y', 'width', 'height', 'ringSize', 'codeHeight', 'spacing'])
    assert.equal(doubled[key], bottomApps[key] * 2);
assert.equal(doubled.showCodes, true);
const hidpiSmall = (height, ringsShown) => geometry({background: rect(0, height, 0, 128), items: [],
    showApps: null, scaleFactor: 2, ringsShown});
assert.equal(hidpiSmall(296, true).ringSize, 72);
assert.equal(hidpiSmall(295, true), null);
assert.equal(hidpiSmall(343, false), null);
assert.equal(hidpiSmall(344, false).ringSize, 72);
for (const patch of [{background: null}, {background: rect(0, 0)}, {items: [null]}, {showApps: {}},
    {iconSize: NaN}, {scaleFactor: 0}, {agentCount: 0}, {agentCount: 1.5}]) assert.equal(geometry(patch), null);
for (const sideDock of [undefined, 'top', 'bottom', 'dock']) {
    for (const edge of ['top', 'bottom']) assert.equal(sideForm(edge, {sideDock}), '');
    assert.equal(sideForm('right', {sideDock}), sideDock === 'dock' ? 'rings' : sideDock === 'bottom' ? 'bottom' : 'top');
}
console.log('Đạt geometry vòng trong Dock: Show Apps, căn giữa/cuộn, Dock ngắn, cỡ icon, 1–3 agent, HiDPI và hysteresis');
