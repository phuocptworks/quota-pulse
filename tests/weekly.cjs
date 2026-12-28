// Chạy bằng Node với Playwright và Edge. Không đọc lịch sử hay cấu hình thật của người dùng.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  try {
    for (const language of ['en', 'vi']) {
      for (const width of [560, 1100]) {
        const page = await browser.newPage({viewport: {width, height: 820}});
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));

        await page.addInitScript(language => {
          const now = Math.floor(Date.now() / 1000);
          window.mockLastCallNow = now;
          const day = 86400;
          const prefs = {windows: ['antigravity/weekly', 'codex/weekly'], surplus: false, quiet: false, daily: false, dailyAt: 1080,
            quietSchedule: Array.from({length: 7}, () => ({mode: 'hours', start: 1320, end: 420}))};
          window.mockSettings = {language, usageDisplay: 'left'};
          window.mockWeeklyMode = 'normal';
          window.mockAlertPrefs = prefs;

          const normalWeekly = () => ({
            points: [
              ['codex', now - 25 * day, 80],
              ['codex', now - 20 * day, 40],
              ['codex', now - 15 * day, 90],
              ['codex', now - 10 * day, 55],
              ['codex', now - 5 * day, 95],
              ['codex', now - 2 * day, 70],
              ['codex', now - 3600, 65],
              ['claude', now - 12 * day, 60],
              ['claude', now - 7 * day, 98],
              ['claude', now - 3600, 50],
              ['antigravity', now - 4 * day, 85],
              ['antigravity', now - 3600, 82],
            ],
            resets: [
              {provider: 'codex', at: now - 22 * day, early: true},
              {provider: 'codex', at: now - 15 * day, early: true},
              {provider: 'codex', at: now - 5 * day, early: true},
              {provider: 'codex', at: now - 2 * day, early: true},
              {provider: 'claude', at: now - 7 * day, early: false},
            ],
            surplus: [
              {provider: 'antigravity', excess: 41.2, resetsAt: now + 41 * 3600 + 300},
            ],
          });

          window.__TAURI__ = {core: {invoke: async (name, args) => {
            switch (name) {
              case 'get_settings': return window.mockSettings;
              case 'save_settings': return window.mockSettings = args.settings;
              case 'geometry': return [0, 0, false];
              case 'window_layout': return;
              case 'dock_status': return 'unsupported';
              case 'last_call':
                if (window.mockLastCallPending) return new Promise(resolve => { window.resolveLastCall = resolve; });
                if (window.mockLastCallMode === 'error') throw new Error('last_call failed');
                if (window.mockLastCallMode === 'empty') return [];
                if (window.mockLastCallRows) return window.mockLastCallRows;
                return [{provider:'claude',window:'session',remaining:10,reserve:7.5,resetsAt:now+1800},
                  {provider:'claude',window:'weekly',remaining:6,reserve:5,resetsAt:now+43200}];
              case 'priority_status': return null;
              case 'snapshot': return {updatedAt: new Date().toISOString(), providerQuotas: {}};
              case 'quota_history': return [['codex', now - 1800, 75], ['codex', now - 600, 70]];
              case 'weekly_history':
                if (window.mockWeeklyMode === 'error') throw new Error('boom');
                if (window.mockWeeklyMode === 'empty') return {points: [], resets: [], surplus: []};
                return normalWeekly();
              case 'run_report':
                return JSON.stringify({
                  from: '2026-12-18',
                  to: '2026-12-25',
                  providers: [{provider: 'codex', series: [[now - 1800, 12000, 500, 100]], daily: [], tokens: {total: 12000}}],
                });
              case 'alert_preferences': return window.mockAlertPrefs;
              case 'save_alerts': return Object.assign(window.mockAlertPrefs, args.prefs);
              case 'alert_action': return {stored: false};
            }
          }}};
        }, language);

        await page.goto(pathToFileURL(path.resolve(__dirname, '../ui/index.html')).href);
        // Lời nhắc nằm đúng nửa thẻ của hạn mức, kèm giờ reset của chính nó.
        const opened = page.locator('#sources .meter-state');
        const fits = () => page.locator('#sources .meter').evaluateAll(list => list.every(n => n.scrollWidth <= n.clientWidth));
        await opened.first().waitFor({state:'visible'});
        const reset = language === 'vi' ? 'Cấp lại' : 'Reset';
        const placed = await opened.evaluateAll(list => list.map(n => {
          const meter = n.closest('.meter');
          return [meter.closest('.source').id, meter.dataset.window, n.textContent,
            meter.querySelector('.meter-reset').textContent.replace(/\d{2}:\d{2}$/, 'HH:MM')];
        }));
        assert.deepEqual(placed, language === 'vi' ? [
          ['source-claude', 'session', 'Mở xài nốt 10%', reset + ' 30m · HH:MM'],
          ['source-claude', 'weekly', 'Mở xài nốt 6%', reset + ' 12h 0m · HH:MM'],
        ] : [
          ['source-claude', 'session', 'Use up the last 10%', reset + ' 30m · HH:MM'],
          ['source-claude', 'weekly', 'Use up the last 6%', reset + ' 12h 0m · HH:MM'],
        ]);
        assert.equal(await fits(), true);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        // Chế độ riêng tư vẫn cho xem quota công khai, không thêm chi tiết phiên.
        await page.locator('#privacy').click();
        await page.waitForFunction(() => settings.privacyMode === true);
        assert.equal(await opened.count(), 2);
        assert.equal(await fits(), true);
        await page.locator('#privacy').click();
        for (const mode of ['empty','error','normal']) {
          await page.evaluate(async mode => {
            window.mockLastCallMode = mode;
            await refresh(true);
          }, mode);
          await page.waitForFunction(count => document.querySelectorAll('#sources .meter-state').length === count, mode === 'normal' ? 2 : 0);
        }
        // Chỉ hiện nguồn được bật và ẩn dòng ngay khi snapshot lỗi.
        await page.evaluate(() => { settings.enabledProviders = ['codex']; Pulse.render(); });
        assert.equal(await opened.count(), 0);
        await page.evaluate(() => { settings.enabledProviders = ['codex','claude','antigravity']; Pulse.render(); });
        assert.equal(await opened.count(), 2);
        await page.evaluate(() => { Pulse.offline(); Pulse.render(); });
        assert.equal(await opened.count(), 0);
        await page.evaluate(() => refresh(true));
        await opened.first().waitFor({state:'visible'});
        // Làm mới định kỳ không làm nhấp nháy hay ghi lại DOM khi chữ không đổi, và bỏ dòng đã qua reset.
        const stableCheck = await page.evaluate(async () => {
          const root = document.querySelector('#sources');
          const notes = () => [...root.querySelectorAll('.meter-state')].filter(n => n.offsetParent).length;
          let mutations = 0;
          const obs = new MutationObserver(list => { mutations += list.length; });
          obs.observe(root, {childList: true, attributes: true, characterData: true, subtree: true});
          window.mockLastCallPending = true;
          await refresh(true);
          const whilePendingCount = notes();
          window.mockLastCallPending = false;
          window.resolveLastCall([
            {provider:'claude',window:'session',remaining:10,reserve:7.5,resetsAt:window.mockLastCallNow+1800},
            {provider:'claude',window:'weekly',remaining:6,reserve:5,resetsAt:window.mockLastCallNow+43200},
          ]);
          await new Promise(r => setTimeout(r, 20));
          obs.disconnect();
          return {whilePendingCount, mutations};
        });
        assert.equal(stableCheck.whilePendingCount, 2);
        assert.equal(stableCheck.mutations, 0);
        // Dòng có resetsAt đã qua giờ hiện tại bị bỏ ngay cả khi lệnh mới chưa trả về.
        const expiredDropped = await page.evaluate(async () => {
          const now = Math.floor(Date.now() / 1000);
          window.mockLastCallRows = [{provider:'claude',window:'session',remaining:10,reserve:7.5,resetsAt:now+2}];
          await refresh(true);
          await new Promise(r => setTimeout(r, 20));
          const before = document.querySelectorAll('#sources .meter-state').length;
          const realNow = Date.now;
          Date.now = () => realNow() + 5000;
          window.mockLastCallPending = true;
          try {
            await refresh(true);
            const count = document.querySelectorAll('#sources .meter-state').length;
            window.mockLastCallPending = false;
            window.mockLastCallRows = null;
            window.resolveLastCall([]);
            await new Promise(r => setTimeout(r, 20));
            return {before, count};
          } finally {
            Date.now = realNow;
          }
        });
        assert.equal(expiredDropped.before, 1);
        assert.equal(expiredDropped.count, 0);
        await page.evaluate(() => refresh(true));
        await opened.first().waitFor({state:'visible'});
        if (process.env.QP_SHOTS) await page.screenshot({path:path.join(process.env.QP_SHOTS, `opened-${language}-${width}.png`)});
        await page.locator('[data-view=report]').click();

        const root = page.locator('#report-chart');
        const chart = root.locator('svg.chart');
        await chart.waitFor();

        const btn = name => root.locator('.chart-controls button').filter({hasText: new RegExp('^' + name + '$')});
        const sessionLabel = language === 'vi' ? 'Phiên' : 'Session';
        const weeklyLabel = language === 'vi' ? 'Tuần' : 'Weekly';

        // Mặc định ở Token: không có nhóm Phiên/Tuần.
        assert.equal(await btn(weeklyLabel).count(), 0);

        // Chuyển sang Quota: hiện Phiên/Tuần, mặc định Phiên.
        await btn('Quota').click();
        assert.equal(await btn(sessionLabel).getAttribute('aria-pressed'), 'true');
        assert.equal(await btn(weeklyLabel).getAttribute('aria-pressed'), 'false');
        assert.equal(await btn('30D').count(), 0);

        // Chuyển sang Tuần: tự chọn 7D, có 24H/7D/30D.
        await btn(weeklyLabel).click();
        assert.equal(await btn(weeklyLabel).getAttribute('aria-pressed'), 'true');
        assert.equal(await btn('7D').getAttribute('aria-pressed'), 'true');
        assert.equal(await btn('1H').count(), 0);
        assert.equal(await btn('6H').count(), 0);
        assert.equal(await btn('24H').count(), 1);
        assert.equal(await btn('30D').count(), 1);

        // Chọn 30D: đúng 30 cột (aria-valuemax = 29).
        await btn('30D').click();
        assert.equal(await chart.getAttribute('aria-valuemax'), '29');

        // Kiểm tra mốc cấp lại sớm (nét liền) và đúng hạn (nét đứt).
        const marks = chart.locator('line.reset-mark');
        assert.equal(await marks.count(), 5);
        const styles = await marks.evaluateAll(nodes => nodes.map(n => ({
          stroke: n.getAttribute('stroke'),
          dash: n.getAttribute('stroke-dasharray'),
          early: n.classList.contains('early'),
        })));
        assert.equal(styles.filter(s => s.early && !s.dash && s.stroke === 'var(--p-codex)').length, 4);
        assert.equal(styles.filter(s => !s.early && !!s.dash && s.stroke === 'var(--p-claude)').length, 1);

        // Dưới biểu đồ: tối đa 3 mốc sớm gần nhất + dòng quota dư đúng định dạng.
        const resetRows = root.locator('.weekly-row.reset');
        assert.equal(await resetRows.count(), 3);
        const resetTexts = await resetRows.allTextContents();
        const resetPrefix = language === 'vi' ? /^Codex · Cấp lại sớm \d{1,2}\/\d{1,2}\/\d{4}, \d{2}:\d{2}$/ : /^Codex · Early reset [A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}$/;
        for (const text of resetTexts) assert.match(text, resetPrefix);

        const surplusRows = root.locator('.weekly-row.surplus');
        assert.equal(await surplusRows.count(), 1);
        assert.equal(
          await surplusRows.first().textContent(),
          language === 'vi'
            ? 'Anti · Dư 41% · Cấp lại sau 1 ngày 17 giờ'
            : 'Anti · 41% spare · Resets in 1d 17h',
        );

        // Không tràn ngang ở 560 px và 1100 px.
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
        assert.equal(await root.evaluate(n => n.scrollWidth <= n.clientWidth), true);

        if (process.env.QP_SHOTS) {
          await page.screenshot({path: path.join(process.env.QP_SHOTS, `weekly-${language}-${width}.png`)});
        }

        // Lọc nguồn: chọn Codex chỉ thấy mốc Codex và ẩn dòng dư của Anti.
        const select = root.locator('.chart-controls select');
        await select.selectOption('codex');
        assert.equal(await surplusRows.count(), 0);
        assert.equal(await resetRows.count(), 3);
        assert.equal(await marks.count(), 4);

        await select.selectOption('antigravity');
        assert.equal(await surplusRows.count(), 1);
        assert.equal(await resetRows.count(), 0);
        assert.equal(await marks.count(), 0);

        await select.selectOption('all');
        assert.equal(await surplusRows.count(), 1);

        // Kẹp 30D về 7D khi chuyển sang Token rồi quay lại.
        await btn('Token').click();
        assert.equal(await btn(weeklyLabel).count(), 0);
        assert.equal(await btn('30D').count(), 0);
        assert.equal(await btn('7D').getAttribute('aria-pressed'), 'true');
        assert.equal(await btn('1H').count(), 1);

        // Chế độ "đã dùng" áp cho biểu đồ Tuần và kẹp 30D về 7D khi về Phiên.
        await btn('Quota').click();
        await btn(weeklyLabel).click();
        await btn('30D').click();
        await page.evaluate(() => {
          settings.usageDisplay = 'used';
          Desktop.plot();
        });
        assert.match(await root.locator('.chart-key').textContent(), language === 'vi' ? /đã dùng/ : /used/);
        await btn(sessionLabel).click();
        assert.equal(await btn('7D').getAttribute('aria-pressed'), 'true');
        assert.equal(await btn('30D').count(), 0);

        // Lỗi weekly_history chỉ ảnh hưởng chế độ Tuần, Phiên và Token vẫn hoạt động.
        await page.evaluate(async () => {
          window.mockWeeklyMode = 'error';
          await Desktop.history(true);
        });
        assert.equal(await chart.count(), 1); // đang ở Phiên nên vẫn vẽ bình thường
        await btn(weeklyLabel).click();
        await root.getByRole('button', {name: language === 'vi' ? 'Lỗi tải · Thử lại' : 'Loading failed · Retry'}).waitFor();
        await btn('Token').click();
        assert.equal(await chart.count(), 1);

        // Dữ liệu tuần rỗng hiện câu trống sẵn có.
        await btn('Quota').click();
        await page.evaluate(async () => {
          window.mockWeeklyMode = 'empty';
          await Desktop.history(true);
        });
        await root.getByText(language === 'vi' ? 'Chưa có mẫu trong khoảng này' : 'No samples for this period').waitFor();

        // Công tắc cảnh báo dư quota tuần trong Cài đặt -> Cảnh báo (chỉ cần kiểm tra ở width 560).
        if (width === 560) {
          await page.locator('[data-view=settings]').click();
          await page.locator('#settings-nav button').nth(2).click();
          const sw = page.getByRole('switch', {name: language === 'vi' ? 'Dư quota tuần' : 'Weekly surplus'});
          await sw.waitFor();
          assert.equal(await sw.getAttribute('aria-checked'), 'false');
          await sw.click();
          await page.waitForFunction(() => window.mockAlertPrefs.surplus === true);
          assert.equal(await sw.getAttribute('aria-checked'), 'true');
        }

        assert.deepEqual(errors, []);
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
})();
