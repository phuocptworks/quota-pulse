// Tổng quan và màu theo vai trò. Chạy bằng Node với Playwright và Edge, chỉ dùng dữ liệu giả.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');

const mock = config => {
  const H = 3600, D = 86400, now = Math.floor(Date.now() / 1000);
  let settings = {schemaVersion: 1, usageDisplay: 'used', resetDisplay: 'countdown', showPacing: true, dockDensity: 'auto',
    enabledProviders: ['codex', 'claude', 'antigravity'], pinnedProviders: ['codex', 'claude'], ...config};
  const iso = s => new Date(s * 1000).toISOString();
  const trend = (rem, end) => ({samples: [6, 5, 4, 3, 2, 1, 0].map(i => [now - 30 - i * 300, Math.min(100, rem + i)]), ...(end ? {depletesAt: end} : {})});
  const prov = (sess, week, sReset, wReset, idle, end) => ({
    quotaSampledAt: iso(now - 30), quotaSource: 'cli',
    windows: [{id: 'session', percentRemaining: sess, resetsAt: iso(now + sReset)}, {id: 'weekly', percentRemaining: week, resetsAt: iso(now + wReset)}],
    activity: {status: '', tempMetrics: {cacheHitPercent: 91, contextPercent: 42, idleSeconds: idle, tokensPerTurn: 12400,
      quotaBurnPerHour: {session: 18, weekly: 0.4}, quotaTrends: {session: trend(sess, end), weekly: trend(week)}}},
  });
  window.mock = {
    quotas: {
      codex: prov(24, 46, 3 * H, 3.5 * D, 120, now + 80 * 60),
      claude: prov(68, 75, 2.5 * H, 4 * D, 120, now + 8 * H),
      antigravity: prov(81, 19, 2 * H, 11 * H, 840, now + 20 * H),
    },
    lastCall: [{provider: 'antigravity', window: 'weekly', remaining: 19, reserve: 5, resetsAt: now + 11 * H}],
    now, iso, prov,
  };
  window.__TAURI__ = {core: {invoke: async (name, args) => {
    switch (name) {
      case 'get_settings': return settings;
      case 'save_settings': return settings = args.settings;
      case 'geometry': return [0, 0, false];
      case 'dock_status': return 'active';
      case 'monitor_count': return 1;
      case 'priority_status': return null;
      case 'last_call': return window.mock.lastCall;
      case 'snapshot':
        if (window.mock.offline) throw new Error('offline');
        return {updatedAt: new Date().toISOString(), providerQuotas: structuredClone(window.mock.quotas), recentSessions:
          ['working', 'waiting', 'cold_risk', 'completed', 'idle'].map((status, i) => ({id: `codex:1a2b3c4d-0000-4000-8000-00000000000${i}`,
            provider: ['codex', 'claude', 'antigravity'][i % 3], title: 'Session ' + i, model: 'model', status,
            idleSeconds: status === 'cold_risk' ? 480 : 20, cacheHitPercent: 90, promptPreview: 'Prompt', subagentCount: i})),
        };
      case 'quota_history': return [['codex', now - 1800, 75], ['codex', now - 600, 70]];
      case 'weekly_history': return {points: [], resets: [], surplus: []};
      case 'run_report': return JSON.stringify({from: '2026-12-20', to: '2026-12-26', providers: ['codex', 'claude', 'antigravity'].map((provider, i) =>
        config.sparse && (i === 2 || config.sparse === 'all') ? {provider, series: [], daily: [], tokens: null} :
        config.sparse && i === 1 ? {provider, series: [], daily: [], tokens: {total: 0, cacheRead: 0}} :
        ({provider, series: [[now - 7200, 12000 * (i + 1), 500, 100], [now - 1800, 9000, 500, 100]], daily: [], tokens: {total: 1e6 * (i + 1), cacheRead: 5e5}, models: [['model', 1e6]]}))});
      case 'alert_preferences': return {windows: ['codex/weekly'], surplus: true, quiet: true, daily: true, dailyAt: 1080, low: 20, critical: 5, cooldown: 30,
        quietSchedule: Array.from({length: 7}, (_, i) => ({mode: i > 4 ? 'all' : 'hours', start: 1260, end: 480}))};
      case 'alert_action': return {stored: false};
    }
  }}};
};

// Chạy trong trang: tính tương phản từ màu đã dựng, kể cả nền trong suốt và color-mix.
const audit = () => {
  const ctx = Object.assign(document.createElement('canvas'), {width: 1, height: 1}).getContext('2d', {willReadFrequently: true});
  const cache = new Map();
  const rgba = css => {
    if (!cache.has(css)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      cache.set(css, [r, g, b, a / 255]);
    }
    return cache.get(css);
  };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = c => c.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const backdrop = node => {
    const layers = [];
    for (let n = node; n; n = n.parentElement) {
      const color = rgba(getComputedStyle(n).backgroundColor);
      if (color[3]) layers.push(color);
      if (color[3] === 1) break;
    }
    return layers.reduceRight((under, top) => over(top, under), [255, 255, 255, 1]);
  };
  const bad = [];
  let texts = 0, shapes = 0;
  const name = n => (n.closest('[id]')?.id || '') + ' ' + n.tagName.toLowerCase() + '.' + (n.getAttribute('class') || '');
  const check = (kind, node, color, under, floor) => {
    const got = ratio(over(rgba(color), under), under);
    if (kind === 'chữ') texts++; else shapes++;
    if (got < floor) bad.push(`${kind} ${name(node)} ${got.toFixed(2)}`);
  };
  const shown = n => n.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}) && n.getClientRects().length;
  for (const node of document.querySelectorAll('.whead *, .view.active *, .view.active')) {
    if (!shown(node) || node.closest(':disabled')) continue;
    const style = getComputedStyle(node), under = backdrop(node);
    if ([...node.childNodes].some(c => c.nodeType === 3 && c.data.trim())) {
      check('chữ', node, style.color, under, 4.5);
      if (parseFloat(style.fontSize) < 10) bad.push('cỡ chữ ' + name(node) + ' ' + style.fontSize);
    }
    if (node.matches('input[placeholder], textarea[placeholder]')) check('chữ', node, getComputedStyle(node, '::placeholder').color, under, 4.5);
    if (node.matches('.dot, .gauge-needle')) check('hình', node, style.backgroundColor, backdrop(node.parentElement), 3);
    // Phần đã tô phải tách khỏi rãnh thanh quota.
    if (node.matches('.gauge-fill') && node.offsetWidth) check('hình', node, style.backgroundColor, backdrop(node.parentElement), 3);
    if (node.matches('.segment:not(.uncertain)')) check('hình', node, style.backgroundColor, backdrop(node.parentElement), 3);
    if (node.matches('.chev')) check('hình', node, style.borderRightColor, backdrop(node.parentElement), 3);
    if (node.matches('path, polyline, polygon, circle, line, ellipse') && !node.matches('.donut-track, .grid-line')) {
      const paint = style.stroke === 'none' ? style.fill : style.stroke;
      if (paint !== 'none') check('hình', node, paint, under, 3);
    }
    if (node.matches('.s-seg:not(#settings-nav), .s-multi > .s-opt, .s-num-wrap, select, textarea, input:not([type=checkbox], .s-num), .sample, #to-share, .report-dates button')) {
      check('viền', node, style.borderTopColor, backdrop(node.parentElement), 3);
    }
    if (node.matches('.sw')) check('viền', node, getComputedStyle(node, '::before').borderTopColor, under, 3);
    // Vùng bấm tối thiểu 28 px. Ô nhập nằm trong khung và ô kiểm nằm trong nhãn tính theo phần bao.
    if (node.matches('button, select, summary, textarea, input:not([type=checkbox])')) {
      const box = (node.closest('.s-num-wrap, label') || node).getBoundingClientRect();
      if (box.height < 27.9) bad.push(`vùng bấm ${name(node)} cao ${box.height.toFixed(1)}`);
    }
  }
  return {bad: [...new Set(bad)], texts, shapes};
};

(async () => {
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  const url = pathToFileURL(path.resolve(__dirname, '../ui/index.html')).href;
  const errors = [];
  const open = async (config, width = 560, height = 680) => {
    const page = await browser.newPage({viewport: {width, height}});
    page.setDefaultTimeout(4000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(mock, config);
    await page.goto(url);
    await page.waitForFunction(empty => document.querySelectorAll('#sources .source').length && document.querySelector(empty ? '.donut-total' : '.donut-seg') && document.querySelector(empty ? '#summary-chart .mono-muted' : '#summary-chart svg.chart'), config.sparse === 'all');
    return page;
  };
  const bottoms = page => page.evaluate(() => Object.fromEntries(['#tokens', '#mini-history', '.forecast', '#source-codex', '#source-claude', '#source-antigravity', '#timeline']
    .map(q => [q, document.querySelector(q).getBoundingClientRect().bottom])));
  const overflow = page => page.evaluate(() => ['html', '.whead', '.wbody', '.forecast', '.source', '.meter', '.card-more', '.more-col', '#timeline', '#tokens', '#mini-history']
    .filter(q => [...document.querySelectorAll(q)].some(n => n.scrollWidth > n.clientWidth)));
  try {
    const sparse = await open({language: 'vi', sparse: true});
    assert.equal(await sparse.locator('.legend-row:has(.antigravity) .donut-val').textContent(), '—');
    assert.equal(await sparse.locator('.legend-row:has(.claude) .donut-val').textContent(), '0');
    await sparse.locator('#summary-chart').getByText('Token', {exact: true}).click();
    const chart = sparse.locator('#summary-chart svg.chart');
    assert.match(await chart.getAttribute('aria-valuetext'), /Anti —/);
    assert.equal(await chart.locator('path[stroke="var(--p-antigravity)"]').getAttribute('d'), '');
    await sparse.locator('button[data-view=report]').click();
    const cells = sparse.locator('#report-output tbody tr').filter({hasText: 'Anti'}).locator('td');
    await cells.first().waitFor();
    assert.deepEqual((await cells.allTextContents()).slice(1), ['—', '—', '—']);
    await sparse.close();
    const empty = await open({language: 'vi', sparse: 'all'});
    assert.equal(await empty.locator('.donut-total').textContent(), '—');
    await empty.locator('button[data-view=report]').click();
    await empty.locator('#report-output table').waitFor();
    assert.deepEqual(await empty.locator('#report-output .kpi-num').allTextContents(), ['—', '—', '—']);
    await empty.close();
    // Màn hình đầu: token và lịch sử luôn mở ở trên cùng, dự báo thấy ngay trong 560x680, ba thẻ quota nằm trong 560x878.
    await Promise.all(['en', 'vi'].flatMap(language => ['used', 'left'].map(async usageDisplay => {
      const page = await open({language, usageDisplay});
      for (const resetDisplay of ['countdown', 'clock']) {
        await page.evaluate(v => { settings.resetDisplay = v; Pulse.render(); }, resetDisplay);
        const at = await bottoms(page);
        assert.ok(at['.forecast'] <= 680 && at['#source-antigravity'] <= 878, language + usageDisplay + JSON.stringify(at));
        // Đúng thứ tự đã chốt và không chồng lên nhau.
        assert.deepEqual(Object.values(at), Object.values(at).toSorted((a, b) => a - b));
      }
      assert.equal(await page.locator('.wbody').evaluate(n => n.scrollTop), 0);
      assert.equal(await page.locator('.card-more:visible').count(), 0);
      assert.ok(await page.locator('#hero-donut').isVisible());
      assert.ok(await page.locator('#summary-chart svg.chart').isVisible());
      // Chữ "đã dùng"/"còn" đứng cạnh mọi phần trăm quota.
      const word = {en: {used: 'used', left: 'left'}, vi: {used: 'đã dùng', left: 'còn'}}[language][usageDisplay];
      const numbers = await page.locator('.meter-big').allTextContents();
      assert.equal(numbers.length, 6);
      for (const text of numbers) assert.match(text, new RegExp(`^\\d+% ${word}$`));
      assert.deepEqual(numbers.map(x => parseInt(x)), usageDisplay === 'used' ? [76, 54, 32, 25, 19, 81] : [24, 46, 68, 75, 81, 19]);
      // Dòng phụ (lỗi đọc, lời nhắc trùng rủi ro) vẫn giữ ba thẻ trong màn hình đầu.
      await page.evaluate(async () => {
        const {quotas, now, iso, prov} = window.mock;
        quotas.claude = {...quotas.claude, stale: true, error: 'Claude HTTP 503', quotaSampledAt: iso(now - 1500)};
        quotas.antigravity = prov(81, 12, 7200, 3 * 86400, 840);
        window.mock.lastCall[0].remaining = 12;
        await refresh(true);
      });
      await page.locator('#source-antigravity .meter-state.crit').waitFor();
      const extra = await bottoms(page);
      assert.ok(extra['#source-antigravity'] <= 920, JSON.stringify(extra));
      await page.close();
    })));

    // Không tràn ngang, kể cả khi mở hết chi tiết.
    await Promise.all(['en', 'vi'].map(async language => {
      const page = await open({language});
      for (const width of [360, 560, 854, 1100]) {
        await page.setViewportSize({width, height: 680});
        for (const expanded of [false, true]) {
          await page.evaluate(on => document.querySelectorAll('.card-head').forEach(n => { if ((n.getAttribute('aria-expanded') === 'true') !== on) n.click(); }), expanded);
          await page.waitForTimeout(60);
          assert.deepEqual(await overflow(page), [], `${language} ${width} mở=${expanded}`);
        }
        assert.equal(await page.locator('.meter-rates').first().isVisible(), width >= 850);
        assert.equal(await page.locator('.more-burn').first().isVisible(), width < 850);
        // Phiên và tuần luôn cạnh nhau.
        const [a, b] = await page.locator('#source-codex .meter').evaluateAll(list => list.map(n => n.getBoundingClientRect().top));
        assert.equal(a, b);
      }
      await page.close();
    }));

    // C4: lời nhắc còn hiệu lực và chưa vượt nhịp thì số và thanh không đỏ.
    {
      const page = await open({language: 'en'});
      const week = page.locator('#source-antigravity .meter[data-window=weekly]');
      const look = () => week.evaluate(n => ({number: n.querySelector('.meter-big').className, fill: n.querySelector('.gauge-fill').className,
        same: getComputedStyle(n.querySelector('.meter-big b')).color === getComputedStyle(document.body).color,
        states: [...n.querySelectorAll('.meter-state')].map(s => s.className.replace('meter-state', '').trim() + '|' + s.textContent)}));
      const update = change => page.evaluate(async code => { new Function('m', code)(window.mock); await refresh(true); await new Promise(r => setTimeout(r, 30)); }, change);
      assert.deepEqual(await look(), {number: 'meter-big', fill: 'gauge-fill', same: true, states: ['ok|Use up the last 19%']});
      // Tắt vạch nhịp không làm đỏ trở lại.
      await page.evaluate(() => { settings.showPacing = false; Pulse.render(); });
      assert.equal((await look()).number, 'meter-big');
      await page.evaluate(() => { settings.showPacing = true; Pulse.render(); });
      // Hết lời nhắc: trở lại mức nguy cấp, kèm ký hiệu và chữ.
      await update('m.saved = m.lastCall; m.lastCall = []');
      assert.deepEqual(await look(), {number: 'meter-big crit', fill: 'gauge-fill crit', same: false, states: ['crit|!Low quota']});
      // Có lời nhắc nhưng vượt nhịp: vẫn đỏ, lời nhắc xuống dòng phụ.
      await update('m.lastCall = m.saved; m.quotas.antigravity = m.prov(81, 19, 7200, 3 * 86400, 840)');
      assert.deepEqual(await look(), {number: 'meter-big crit', fill: 'gauge-fill crit', same: false, states: ['crit|!24 pp over pace', 'ok|Use up the last 19%']});
      await update('m.offline = true');
      assert.deepEqual((await look()).states, []);
      assert.match(await page.locator('.forecast.warn #advice').textContent(), /^▲Offline/);
      // Mọi cảnh báo trong Tổng quan có ký hiệu và chữ.
      await update('m.offline = false; m.quotas.claude = m.prov(0, 30, 7200, 3 * 86400, 120)');
      assert.match(await page.locator('.forecast.crit #advice').textContent(), /^!Claude · Session · Used up/);
      const marks = await page.locator('#view-overview :is(.meter-state, .chip, .forecast, .card-note):is(.warn, .crit)').evaluateAll(list =>
        list.map(n => [n.classList.contains('crit') ? '!' : '▲', n.querySelector('.sym')?.textContent, n.textContent.length > 2]));
      assert.ok(marks.length >= 5);
      for (const [want, got, text] of marks) assert.deepEqual([got, text], [want, true]);
      const alone = await page.locator('.meter-big:is(.warn, .crit)').evaluateAll(list => list.filter(n => !n.closest('.meter').querySelector('.meter-state .sym')).length);
      assert.equal(alone, 0);
      await page.close();
    }

    // Phần mở rộng: đóng mặc định, nhớ riêng từng agent, giữ focus khi thẻ được dựng lại.
    {
      const page = await open({language: 'en'});
      const head = page.locator('#source-codex .card-head'), more = page.locator('#source-codex .card-more');
      assert.equal(await head.getAttribute('aria-expanded'), 'false');
      await head.focus();
      await page.keyboard.press('Enter');
      assert.equal(await more.isVisible(), true);
      assert.match(await more.textContent(), /Burn18 pp\/h.*Safe Burn8 pp\/h.*30 min/);
      assert.match(await more.textContent(), /Cache hit91%.*Idle2m.*Context42%/);
      const replaced = await page.evaluate(async () => {
        const before = [...document.querySelectorAll('.source')];
        window.mock.quotas.codex.windows[1].percentRemaining = 45;
        await refresh(true);
        return before.map(n => !n.isConnected);
      });
      // Chỉ thẻ có số mới được dựng lại.
      assert.deepEqual(replaced, [true, false, false]);
      // Vài giây trôi qua mà số liệu không đổi thì giữ nguyên thẻ, để không mất cú bấm hay tooltip.
      const kept = await page.evaluate(async () => {
        const before = [...document.querySelectorAll('.source')], realNow = Date.now;
        try {
          for (const ms of [3000, 6000, 9000]) { Date.now = () => realNow() + ms; await refresh(false); }
          return before.map(n => n.isConnected);
        } finally { Date.now = realNow; }
      });
      assert.deepEqual(kept, [true, true, true]);
      assert.equal(await more.isVisible(), true);
      assert.equal(await head.getAttribute('aria-expanded'), 'true');
      assert.equal(await head.evaluate(n => n === document.activeElement), true);
      assert.equal(await page.locator('.card-more:visible').count(), 1);
      await page.reload();
      await more.waitFor();
      assert.equal(await page.locator('.card-more:visible').count(), 1);
      await head.click();
      assert.equal(await page.evaluate(() => localStorage.getItem('qp-more-codex')), 'closed');
      // Chip cache chỉ hiện khi có rủi ro.
      assert.deepEqual(await page.locator('.chip').allTextContents(), ['▲COLD-RISK · 14m']);
      await page.close();
    }

    // Trạng thái dữ liệu.
    {
      const page = await open({language: 'en'});
      const set = code => page.evaluate(async c => { await new Function('m', 'return (async () => {' + c + '})()')(window.mock); await refresh(true); }, code);
      await set('m.quotas.codex.windows[0].resetsAt = null; delete m.quotas.codex.activity.tempMetrics.quotaTrends.session.depletesAt');
      assert.equal(await page.locator('#source-codex .meter-reset').first().textContent(), 'No reset time');
      await set('m.quotas.codex.stale = true; m.quotas.codex.error = "timeout"');
      const stale = page.locator('#source-codex');
      assert.match(await stale.locator('.chip.warn').textContent(), /^▲Last reading \d{2}:\d{2}$/);
      assert.equal(await stale.locator('.meter-big').first().textContent(), '76% used');
      assert.equal(await stale.locator('.meter-big:is(.warn,.crit), .gauge-needle, .meter-state, button').count(), 0);
      await set('m.quotas.claude = undefined');
      // Mất nguồn giữa chừng thì giữ lần đọc cuối, còn chưa từng có số liệu thì báo thiếu.
      assert.match(await page.locator('#source-claude .chip.warn').textContent(), /Last reading/);
      await page.evaluate(async () => { settings.enabledProviders = ['codex']; Pulse.render(); settings.enabledProviders = ['codex', 'claude', 'antigravity']; await refresh(true); });
      assert.match(await page.locator('#source-claude .card-empty').textContent(), /^Quota: No data/);
      assert.equal(await page.locator('#source-claude button').count(), 0);
      for (const [ids, count] of [[['claude', 'antigravity'], 2], [['antigravity'], 1], [[], 0]]) {
        await page.evaluate(ids => { settings.enabledProviders = ids; Pulse.render(); }, ids);
        assert.deepEqual(await page.locator('.source').evaluateAll(l => l.map(n => n.id.slice(7))), ids);
        assert.equal(await page.locator('.source').count(), count);
      }
      assert.match(await page.locator('#advice').textContent(), /^No sources enabled/);
      assert.equal(await page.locator('#timeline').isVisible(), false);
      await page.close();
    }

    // Màu nhấn chỉ ở tab, nút và lựa chọn. Đặt màu thử rồi tìm mọi nơi dùng nó.
    {
      const page = await open({language: 'en'}, 1100, 820);
      await page.addStyleTag({content: ':root[data-theme][data-theme]{--accent:rgb(1, 254, 3)}*{transition:none!important}'});
      const allowed = '.top-tab.active, #to-share, #to-handoff, #privacy-off, #reveal, #copy-quota, .s-opt.on, .sw.on, .sample[aria-pressed=true], .ho-copy, [data-view=settings]';
      for (const view of ['overview', 'activity', 'report', 'handover', 'settings']) {
        await page.locator(`button[data-view=${view}]`).click();
        await page.mouse.move(2, 400);
        await page.waitForTimeout(80);
        const wrong = await page.evaluate(allowed => {
          const probe = 'rgb(1, 254, 3)', found = [];
          for (const n of document.querySelectorAll('body *')) for (const part of [null, '::before', '::after']) {
            const s = getComputedStyle(n, part);
            if (part && (s.content === 'none' || s.content === 'normal')) continue;
            if ([s.color, s.backgroundColor, s.borderTopColor, s.borderBottomColor, s.fill, s.stroke].includes(probe) && !n.closest(allowed)) found.push(n.tagName + '.' + (n.getAttribute('class') || n.id));
          }
          return [...new Set(found)];
        }, allowed);
        assert.deepEqual(wrong, [], view);
      }
      await page.close();
    }

    // Tương phản, cỡ chữ và vùng bấm trong sáu tổ hợp bộ màu.
    const combos = ['obsidian', 'warm', 'blue'].flatMap(theme => ['dark', 'light'].map(appearance => ({theme, appearance})));
    await Promise.all(combos.map(async combo => {
      const page = await open({language: 'vi', ...combo});
      await page.addStyleTag({content: '*{transition:none!important}'});
      const look = async label => {
        const {bad, texts, shapes} = await page.evaluate(audit);
        assert.ok(texts > 8 && shapes > 5, label);
        assert.deepEqual(bad, [], `${combo.theme} ${combo.appearance} ${label}`);
      };
      await page.evaluate(() => { document.querySelector('#source-codex .card-head').click(); });
      await page.locator('#summary-chart svg.chart').waitFor();
      await look('tổng quan');
      await page.evaluate(async () => {
        const {quotas, now, iso, prov} = window.mock;
        quotas.codex = prov(0, 10, 7200, 86400, 120);
        quotas.claude = {...quotas.claude, stale: true, error: 'Claude HTTP 503', quotaSampledAt: iso(now - 1500)};
        await refresh(true);
      });
      await page.locator('.forecast.crit').waitFor();
      await look('hết quota');
      for (const view of ['activity', 'report', 'handover', 'settings']) {
        await page.locator(`button[data-view=${view}]`).click();
        if (view === 'report') await page.locator('#report-output table').waitFor();
        await page.mouse.move(2, 400);
        await page.waitForTimeout(80);
        await look(view);
      }
      await page.evaluate(() => document.querySelectorAll('#settings-list details').forEach(n => { n.open = true; }));
      await look('cài đặt mở hết');
      for (const i of [1, 2]) {
        await page.locator('#settings-nav button').nth(i).click();
        await page.waitForTimeout(80);
        await look('cài đặt ' + i);
      }
      await page.close();
    }));
    assert.deepEqual(errors, []);
    console.log('Tổng quan: màn hình đầu, tràn ngang, màu, phần mở rộng, trạng thái và tương phản đạt');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
