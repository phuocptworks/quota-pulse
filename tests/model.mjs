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
  compactActivityLines,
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
assert(compactActivityLines('codex', {activity: {tempMetrics: {idleSeconds: 2507, coldRisk: true, cacheHitPercent: 29}}}).top.includes('COLD-RISK'));
assert(compactTempLines({tempMetrics: {cacheHitPercent: 98, tokensPerTurn: 24700}}).bot.includes('24.7k'));
const {compactSessionActivity} = await import('../extension/model.mjs');
const mockSessions = [
    {provider: 'codex', title: 'demo-repo', status: 'cold_risk', coldRisk: true, idleSeconds: 600, promptPreview: 'Fix dock spacing', cacheHitPercent: 40, subagentCount: 0},
    {provider: 'claude', title: 'platform', status: 'working', coldRisk: false, idleSeconds: 12, model: 'sonnet-4-6', promptPreview: 'Audit middleware', cacheHitPercent: 92, subagentCount: 2},
];
const liveDock = compactSessionActivity(mockSessions, {...DEFAULT_SETTINGS, showPromptPreview: true});
assert.equal(liveDock.provider, 'claude');
assert.equal(liveDock.working, true);
assert(liveDock.top.includes('platform') && liveDock.top.includes('WORKING') && liveDock.top.includes('1/2'));
assert(liveDock.bot.includes('Audit middleware') && liveDock.bot.includes('▸2'));
const hiddenPromptDock = compactSessionActivity(mockSessions, {...DEFAULT_SETTINGS, showPromptPreview: false});
assert(!hiddenPromptDock.bot.includes('Audit middleware') && hiddenPromptDock.bot.includes('CACHE 92%'));
const fbDock = compactSessionActivity([], DEFAULT_SETTINGS, 'codex', {activity: {tempMetrics: {idleSeconds: 600, coldRisk: true}}});
assert(fbDock.top.includes('COLD-RISK') && fbDock.count === 0);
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
console.log('31 kiểm tra settings/split-dock/pacing/compact-lines/session-dock/alert-thresholds/ttl đạt');
