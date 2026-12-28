// Chạy bằng Node với Playwright và Edge. Mọi thao tác lưu chỉ dùng bộ nhớ.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');

const AGENTS = [['claude', 'Claude Code', '~/.claude/settings.json'], ['codex', 'Codex', '~/.codex/hooks.json'],
  ['antigravity', 'Antigravity', '~/.gemini/config/hooks.json']];
const builtin = (...installed) => ({builtin: true, enabled: installed.length > 0,
  agents: AGENTS.map(([id, name, path]) => ({id, name, path, installed: installed.includes(id)}))});

// Hook của app: khung xác nhận, chọn agent, gỡ, lỗi từng agent.
async function builtinPriority(page, language, {priority, readPriority, checked}) {
  const vi = language === 'vi';
  const panel = page.locator('#priority-panel');
  const extra = page.locator('#priority-extra');
  const add = panel.getByRole('button', {name: vi ? 'Thêm hook' : 'Add hook'});
  const cancel = panel.getByRole('button', {name: vi ? 'Hủy' : 'Cancel'});
  const boxes = panel.getByRole('checkbox');
  const calls = () => page.evaluate(() => window.priorityCalls ?? []);
  const focused = locator => locator.evaluate(n => n === document.activeElement);
  const notice = text => page.locator('#feedback').filter({hasText: text}).waitFor();
  await page.evaluate(() => { window.priorityCalls = []; });

  await readPriority(builtin());
  await checked('false');
  assert.equal(await priority.getAttribute('aria-expanded'), 'false');
  assert.equal(await extra.textContent(), '');
  // Mở khung bằng bàn phím: công tắc chưa đổi, chưa ghi gì.
  await priority.press('Enter');
  await panel.waitFor();
  assert.equal(await priority.getAttribute('aria-expanded'), 'true');
  assert.equal(await priority.getAttribute('aria-checked'), 'false');
  assert.equal(await boxes.count(), 3);
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(n => n.checked)), [true, true, true]);
  assert.equal(await focused(boxes.first()), true);
  for (const [, name, path] of AGENTS) {
    assert.match(await panel.textContent(), new RegExp(name));
    await panel.getByText(path, {exact: true}).waitFor();
  }
  await cancel.click();
  await panel.waitFor({state: 'detached'});
  assert.equal(await focused(priority), true);
  assert.equal(await priority.getAttribute('aria-expanded'), 'false');
  await priority.click();
  await page.keyboard.press('Escape');
  await panel.waitFor({state: 'detached'});
  assert.equal(await focused(priority), true);
  await priority.click();
  await priority.click(); // Bấm lại công tắc cũng đóng khung.
  await panel.waitFor({state: 'detached'});
  assert.deepEqual(await calls(), []);

  // Không chọn gì thì không thêm được; lựa chọn giữ nguyên khi trang dựng lại.
  await priority.click();
  for (let i = 0; i < 3; i++) await boxes.nth(i).press('Space');
  assert.equal(await add.isDisabled(), true);
  await boxes.nth(1).press('Space');
  await boxes.nth(2).press('Space');
  assert.equal(await add.isDisabled(), false);
  await page.evaluate(() => renderSettings(false));
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(n => n.checked)), [false, true, true]);

  // Đường dẫn dài vẫn không tràn ngang.
  await page.evaluate(() => { window.mockPriority.agents[0].path = '/srv/' + 'thu-muc-rat-dai'.repeat(12) + '/settings.json'; });
  await page.evaluate(() => checkPriority());
  await fits(page, language, 'panel');
  await readPriority(builtin());
  await add.press('Enter');
  await panel.waitFor({state: 'detached'});
  await checked('true');
  assert.deepEqual(await calls(), [{enabled: true, agents: ['codex', 'antigravity']}]);
  assert.equal(await focused(priority), true);
  assert.equal(await priority.getAttribute('aria-expanded'), null);
  await notice(vi ? 'Đã thêm hook' : 'Hook added');
  const added = await extra.textContent();
  assert.ok(added.includes(vi ? 'Đã thêm hook vào Codex, Antigravity.' : 'Hook added to Codex, Antigravity.'), added);
  assert.ok(added.includes('/hooks'), added);
  await fits(page, language, 'on');

  // Tắt: gỡ ngay, không hỏi lại.
  await priority.click();
  await checked('false');
  assert.equal(await panel.count(), 0);
  assert.equal((await calls()).at(-1).enabled, false);
  assert.equal(await extra.textContent(), '');
  await notice(vi ? 'Đã gỡ hook' : 'Hook removed');
  // Không có Codex thì không nhắc bước tin hook.
  await readPriority(builtin('claude'));
  assert.ok(!(await extra.textContent()).includes('/hooks'));

  // Lỗi từng agent: nêu tên và loại lỗi, công tắc theo trạng thái thật.
  await readPriority(builtin());
  const failure = (agent, reason) => ({agent, name: AGENTS.find(a => a[0] === agent)[1], reason});
  await page.evaluate(list => { window.priorityFailures = list; }, [failure('codex', 'invalid')]);
  await priority.click();
  await add.click();
  await checked('true');
  const invalid = vi ? 'Codex: file cấu hình bị lỗi định dạng nên app giữ nguyên, chưa sửa.' : 'Codex: the config file has a format error, so it was left unchanged.';
  await extra.getByText(invalid).waitFor();
  await notice(invalid);
  assert.ok((await extra.textContent()).includes('Claude Code, Antigravity.'));
  await fits(page, language, 'error');
  // Gỡ lỗi một bên thì công tắc vẫn bật.
  await page.evaluate(list => { window.priorityFailures = list; }, [failure('claude', 'write')]);
  await priority.click();
  await extra.getByText(vi ? 'Claude Code: không lưu được file cấu hình.' : 'Claude Code: could not save the config file.').waitFor();
  await checked('true');
  assert.ok((await extra.textContent()).includes('Claude Code.'));
  assert.equal(await extra.getByText(invalid).count(), 0);
  // Mọi bên đều lỗi khi thêm: công tắc vẫn tắt.
  await readPriority(builtin());
  await page.evaluate(list => { window.priorityFailures = list; }, AGENTS.map(a => failure(a[0], 'changed')));
  await priority.click();
  await add.click();
  await panel.waitFor({state: 'detached'});
  await checked('false');
  await extra.getByText(vi ? 'Codex: chương trình khác đang sửa file cấu hình, hãy thử lại.' : 'Codex: another program is editing the config file, try again.').waitFor();
  await page.evaluate(() => { window.priorityFailures = []; window.priorityFails = true; });
  await priority.click();
  await add.click();
  await notice(vi ? 'Chưa đổi được “Ưu tiên quota dư”' : 'Could not change “Surplus quota first”');
  await checked('false');
  await page.evaluate(() => { window.priorityFails = false; });

  // Hook riêng xuất hiện khi khung đang mở: chuyển sang chế độ cũ.
  await priority.click();
  await panel.waitFor();
  await readPriority({enabled: true, builtin: false, agents: []});
  await panel.waitFor({state: 'detached'});
  await checked('true');
  assert.equal(await extra.textContent(), '');
  assert.equal(await priority.getAttribute('aria-expanded'), null);
}

async function fits(page, language, name) {
  for (const appearance of ['light', 'dark']) {
    await page.evaluate(light => { document.documentElement.dataset.light = String(light); }, appearance === 'light');
    for (const width of [854, 560]) {
      await page.setViewportSize({width, height: 680});
      const over = await page.evaluate(() => ['html', '.wbody', '#priority-extra'].filter(q => {
        const n = document.querySelector(q); return n.scrollWidth > n.clientWidth;
      }));
      assert.deepEqual(over, [], name + ' ' + width);
      if (process.env.QP_SHOTS) {
        await page.locator('#priority-extra').evaluate(n => n.scrollIntoView({block: 'center'}));
        await page.screenshot({path: path.join(process.env.QP_SHOTS, `${language}-${width}-${appearance}-priority-${name}.png`)});
      }
    }
  }
  await page.evaluate(() => { document.documentElement.dataset.light = 'false'; });
  await page.setViewportSize({width: 560, height: 680});
}

(async () => {
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  try {
    for (const language of ['en', 'vi']) {
      const page = await browser.newPage();
      page.setDefaultTimeout(3500);
      await page.addInitScript(language => {
        localStorage.setItem('qp-window', JSON.stringify({width: language === 'vi' ? 845 : 1630, height: 802}));
        localStorage.setItem('qp-compact', JSON.stringify({width: 845, height: 802}));
        localStorage.setItem('qp-full', JSON.stringify({width: 1630, height: 802}));
        const prefs = {windows: [], quiet: true, daily: true, dailyAt: 1080, low: 20, critical: 5, cooldown: 30,
          quietSchedule: Array.from({length: 7}, () => ({mode: 'hours', start: 1320, end: 420}))};
        window.alertSaves = 0;
        window.__TAURI__ = {core: {invoke: async (name, args) => {
          switch (name) {
            case 'setup_dock':
              (window.setupCalls ??= []).push(args.action);
              return window.mockDock = window.setupResult;
            case 'last_call':
              return [];
            case 'priority_status': return structuredClone(window.mockPriority ?? null);
            case 'set_priority': {
              if (window.priorityFails) throw new Error('denied');
              (window.priorityCalls ??= []).push(structuredClone(args));
              const state = window.mockPriority;
              if (!state.builtin) { state.enabled = args.enabled; return []; }
              const failures = window.priorityFailures ?? [];
              for (const agent of state.agents) {
                if (failures.some(f => f.agent === agent.id)) continue;
                agent.installed = args.enabled && (agent.installed || args.agents.includes(agent.id));
              }
              state.enabled = state.agents.some(agent => agent.installed);
              return failures;
            }
            case 'dock_status': return window.mockDock || 'active';
            case 'get_settings': return window.savedSettings ?? {language, unfocusMode: 'pinned'};
            case 'save_settings': return window.savedSettings = structuredClone(args.settings);
            case 'geometry': return [0, 0, false];
            case 'window_layout': window.requestedWidth = args.width; return;
            case 'alert_preferences': return structuredClone(prefs);
            case 'save_alerts': {
              const fail = window.alertsFail;
              if (window.alertsDelay) await new Promise(done => setTimeout(done, window.alertsDelay));
              if (fail) throw 'disk';
              window.alertSaves++;
              window.savedAlerts = structuredClone(args.prefs); return Object.assign(prefs, structuredClone(args.prefs));
            }
            case 'alert_action':
              if (language === 'vi') throw new Error('keyring');
              return {stored: false};
            case 'quota_history': return [];
            case 'snapshot': return {updatedAt: new Date().toISOString(), providerQuotas: {}};
          }
        }}};
      }, language);
      await page.setViewportSize({width: 560, height: 680});
      await page.goto(pathToFileURL(path.resolve(__dirname, '../ui/index.html')).href);
      await page.locator('[data-view=settings]').click();
      assert.equal(await page.evaluate(() => window.requestedWidth), language === 'vi' ? 560 : 854);
      await page.evaluate(() => { window.requestedWidth = null; });
      const nav = page.locator('#settings-nav');
      const groups = page.locator('#settings-list details');
      const dock = groups.filter({hasText:'Dock Widgets'});
      await dock.waitFor();
      assert.equal(await groups.count(), 6);
      const priority = page.locator('#quota-priority');
      assert.equal(await priority.count(), 0);
      const readPriority = state => page.evaluate(async s => { window.mockPriority = s; await checkPriority(); }, state);
      const checked = value => page.waitForFunction(v => document.querySelector('#quota-priority')?.getAttribute('aria-checked') === v, value);
      const external = enabled => ({enabled, builtin: false, agents: []});
      // Hook riêng của máy: bật tắt ngay, không có khung hay dòng phụ.
      await readPriority(external(true));
      await checked('true');
      await priority.click();
      await checked('false');
      assert.equal(await page.evaluate(() => window.mockPriority.enabled), false);
      assert.equal(await priority.getAttribute('aria-expanded'), null);
      assert.equal(await page.locator('#priority-extra').textContent(), '');
      await readPriority(external(true)); // CLI đổi file khi giao diện đang mở.
      await checked('true');
      await page.evaluate(() => { window.priorityFails = true; });
      await priority.click();
      await page.getByText(language === 'vi' ? 'Chưa đổi được “Ưu tiên quota dư”' : 'Could not change “Surplus quota first”').waitFor();
      await checked('true');
      await page.evaluate(() => { window.priorityFails = false; });
      if (process.env.QP_SHOTS) await page.screenshot({path:path.join(process.env.QP_SHOTS, language + '-priority.png')});
      await readPriority(null);
      await priority.waitFor({state:'detached'});
      // Đổi trạng thái hook khi đang mở tab con khác General vẫn cập nhật #quota-priority.
      await nav.locator('button').nth(1).click();
      await readPriority(external(true));
      await nav.locator('button').nth(0).click();
      await checked('true');
      await nav.locator('button').nth(2).click();
      await readPriority(null);
      await nav.locator('button').nth(0).click();
      await priority.waitFor({state:'detached'});

      await builtinPriority(page, language, {priority, readPriority, checked});
      await page.evaluate(() => { window.priorityCalls = []; });
      await readPriority(null);
      await priority.waitFor({state:'detached'});
      await page.setViewportSize({width: 560, height: 680});
      const pins = page.locator('#settings-list .dependent');
      await pins.waitFor();
      await page.getByRole('button', {name: language === 'vi' ? 'Gần nhất' : 'Last', exact: true}).click();
      await pins.waitFor({state: 'detached'});
      await page.getByRole('button', {name: language === 'vi' ? 'Ghim' : 'Pin', exact: true}).click();
      await pins.waitFor();
      for (const width of [854, 560]) {
        await page.locator('#expand').click();
        await page.waitForFunction(w => window.requestedWidth === w, width);
        await page.setViewportSize({width, height: 680});
        assert.equal(await nav.evaluate(n => getComputedStyle(n).flexDirection), width >= 850 ? 'column' : 'row');
        if (process.env.QP_SHOTS) {
          await dock.evaluate(group => group.scrollIntoView({block:'center'}));
          await page.screenshot({path:path.join(process.env.QP_SHOTS, language + '-' + width + '.png')});
        }
      }
      // Chưa chọn thì sáng nút mặc định nhưng không tự ghi khóa.
      const sideDock = dock.getByRole('group', {name: language === 'vi' ? 'Dock ở cạnh trái hoặc phải' : 'Dock on the left or right'});
      const pressed = () => sideDock.locator('[aria-pressed=true]').textContent();
      const [topBar, bottomBar, inDock] = language === 'vi' ? ['Thanh trên', 'Thanh dưới', 'Trong Dock'] : ['Top bar', 'Bottom bar', 'In the Dock'];
      assert.equal(await sideDock.getByRole('button').count(), 3);
      assert.equal(await pressed(), topBar);
      assert.equal(await page.evaluate(() => 'sideDock' in settings), false);
      assert.equal(await page.evaluate(() => 'sideDock' in window.savedSettings), false);
      await sideDock.getByText(inDock, {exact: true}).click();
      await page.waitForFunction(() => settings.sideDock === 'dock');
      assert.equal(await pressed(), inDock);
      // Nạp lại giá trị đã lưu vẫn chọn Trong Dock, không biến thành mặc định.
      await page.evaluate(async () => {
        settings = {...DEFAULT_SETTINGS, ...await window.__TAURI__.core.invoke('get_settings')};
        renderSettings();
      });
      assert.equal(await pressed(), inDock);
      await sideDock.getByText(bottomBar).click();
      await page.waitForFunction(() => settings.sideDock === 'bottom');
      assert.equal(await pressed(), bottomBar);
      await page.evaluate(() => persistSettings({sideDock: 'dock'}));
      await page.waitForFunction(() => settings.sideDock === 'dock');
      assert.equal(await pressed(), inDock);
      // Ba lựa chọn nằm cùng hàng, không bị cắt ở cửa sổ thu gọn, cả hai ngôn ngữ.
      await page.setViewportSize({width: 560, height: 680});
      assert.equal(await sideDock.evaluate(group => {
        const boxes = [...group.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        const row = group.parentElement.getBoundingClientRect();
        return boxes.every(b => Math.abs(b.top - boxes[0].top) < 1 && b.left >= row.left && b.right <= row.right)
          && group.scrollWidth <= group.clientWidth && row.right <= innerWidth;
      }), true);
      const background = dock.getByText(language === 'vi' ? 'Dùng màu nền Dock' : 'Match Dock background');
      await background.waitFor();
      for (const mode of ['standalone','disabled','missing','error','unknown','unsupported','active']) {
        await page.evaluate(async status => { window.mockDock = status; await checkDock(); }, mode);
        assert.equal(await dock.count(), mode === 'unsupported' ? 0 : 1);
        assert.equal(await background.count(), mode === 'active' ? 1 : 0);
        assert.equal(await dock.locator('select').count(), ['active','standalone'].includes(mode) ? 2 : 0);
        if (mode === 'disabled') await dock.getByText(/Extensions/).waitFor();
      }
      const setup = dock.locator('#dock-setup');
      const dialog = page.locator('#dock-dialog');
      const mockState = (state, result) => page.evaluate(async ([state, result]) => {
        window.mockDock = state;
        window.setupResult = result;
        await checkDock();
      }, [state, result]);
      for (const width of [560,854]) {
        await page.setViewportSize({width,height:680});
        for (const state of ['missing','disabled']) {
          await mockState(state, 'active');
          await setup.click();
          await dialog.waitFor();
          assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#dock-dialog button')), true);
          if (process.env.QP_SHOTS) await page.screenshot({path:path.join(process.env.QP_SHOTS, language+'-'+width+'-'+state+'.png')});
          await page.keyboard.press('Escape');
          await dialog.waitFor({state:'detached'});
        }
      }
      assert.equal(await page.evaluate(() => window.setupCalls), undefined);
      for (const [state, result] of [['missing','relogin'],['disabled','disabled'],['disabled','active']]) {
        await mockState(state,result);
        await setup.click();
        await dialog.locator('.ho-copy').click();
        await dialog.waitFor({state:'detached'});
        if (result === 'relogin') await dock.getByText(/sign out|đăng xuất/).waitFor();
        if (result === 'disabled') await dock.getByText(/main switch|công tắc chung/).waitFor();
      }
      assert.deepEqual(await page.evaluate(()=>window.setupCalls),['install','enable','enable']);
      await background.waitFor();
      await page.locator('[data-view=overview]').click();
      await page.evaluate(async () => {window.mockDock='disabled';await offerDock();});
      assert.equal(await dialog.count(),0);
      await page.evaluate(async () => {localStorage.removeItem('qp-dock-offer');await offerDock();});
      await dialog.locator('button').first().click();
      await dialog.waitFor({state:'detached'});
      await page.evaluate(() => offerDock());
      assert.equal(await dialog.count(),0);
      await page.locator('[data-view=settings]').click();
      await nav.locator('button').nth(2).click();
      await page.locator('.bot-options.dependent').waitFor();
      // Lịch yên lặng từng ngày: đổi chế độ, đổi giờ, chép sang ngày khác, lưu lỗi.
      const vi = language === 'vi';
      const week = page.locator('.quiet-week');
      const days = week.locator('.quiet-day');
      assert.equal(await days.count(), 7);
      assert.equal(await days.nth(6).getAttribute('aria-label'), vi ? 'Chủ nhật' : 'Sunday');
      const mode = (day, title) => days.nth(day).getByRole('button', {name: title, exact: true});
      const [offName, hoursName, allName] = vi ? ['Không im','Theo giờ','Cả ngày'] : ['Off','Hours','All day'];
      const schedule = () => page.evaluate(() => window.savedAlerts.quietSchedule.map(d => [d.mode, d.start, d.end]));
      const saved = n => page.waitForFunction(n => window.alertSaves === n, n);
      const saves = () => page.evaluate(() => window.alertSaves);
      let count = await saves();
      await mode(5, allName).press('Enter');
      await saved(++count);
      assert.deepEqual((await schedule())[5], ['all', 1320, 420]);
      assert.equal(await mode(5, allName).getAttribute('aria-pressed'), 'true');
      assert.equal(await days.nth(5).locator('input').first().isVisible(), false);
      assert.equal(await mode(5, allName).evaluate(b => b === document.activeElement), true);
      assert.equal(await page.locator('#alert-result').textContent(), vi ? 'Đã lưu' : 'Saved');
      await mode(6, offName).click();
      await saved(++count);
      assert.equal(await days.nth(6).locator('.quiet-copy').isVisible(), false);
      // Đổi giờ: thứ Hai 19:00 đến 09:00 kết thúc vào thứ Ba.
      const times = days.nth(0).locator('input');
      await times.nth(0).fill('19:00');
      await saved(++count);
      await times.nth(1).fill('09:00');
      await saved(++count);
      assert.deepEqual((await schedule())[0], ['hours', 1140, 540]);
      assert.equal(await times.nth(1).evaluate(n => n === document.activeElement), true);
      assert.equal(await days.nth(0).locator('.quiet-hint').textContent(), vi ? '→ 09:00 T3' : '→ 09:00 Tue');
      // Khoảng trong ngày không có nhãn hôm sau.
      await days.nth(1).locator('input').nth(0).fill('01:00');
      await saved(++count);
      assert.equal(await days.nth(1).locator('.quiet-hint').isVisible(), false);
      // Chỉ mở một khung chép. Ngày đang theo giờ được chọn sẵn, Hủy không lưu.
      const copyName = vi ? 'Chép sang ngày khác' : 'Copy to other days';
      const chooser = week.locator('.quiet-chooser');
      const picks = () => chooser.locator('.s-seg button').evaluateAll(b => b.map(x => x.getAttribute('aria-pressed') === 'true'));
      const copy = day => days.nth(day).locator('.quiet-copy');
      assert.equal(await copy(0).getAttribute('aria-label'), copyName);
      assert.equal(await copy(0).getAttribute('title'), copyName);
      await copy(1).click();
      await copy(0).click();
      assert.equal(await chooser.count(), 1);
      assert.equal(await copy(1).getAttribute('aria-expanded'), 'false');
      assert.deepEqual(await picks(), [true,true,true,true,false,false]);
      await chooser.getByRole('button', {name: vi ? 'Hủy' : 'Cancel'}).click();
      assert.equal(await chooser.count(), 0);
      assert.equal(await copy(0).evaluate(b => b === document.activeElement), true);
      assert.equal(await saves(), count);
      await copy(0).click();
      // Bỏ thứ Ba, thêm Chủ nhật.
      await chooser.getByRole('button', {name: vi ? 'Thứ Ba' : 'Tuesday'}).click();
      await chooser.getByRole('button', {name: vi ? 'Chủ nhật' : 'Sunday'}).click();
      await chooser.getByRole('button', {name: vi ? 'Áp dụng' : 'Apply'}).click();
      await chooser.waitFor({state: 'detached'});
      assert.equal(await saves(), ++count);
      assert.deepEqual(await schedule(), [['hours',1140,540], ['hours',60,420], ['hours',1140,540], ['hours',1140,540],
        ['hours',1140,540], ['all',1320,420], ['hours',1140,540]]);
      assert.equal(await copy(0).evaluate(b => b === document.activeElement), true);
      assert.equal(await mode(6, hoursName).getAttribute('aria-pressed'), 'true');
      assert.equal(await days.nth(6).locator('input').first().inputValue(), '19:00');
      // Lưu lỗi thì giữ giá trị đang hiện và báo lỗi.
      await page.evaluate(() => { window.alertsFail = true; });
      await mode(2, allName).click();
      const failed = vi ? /Không đọc hoặc lưu được/ : /Cannot read or save/;
      await page.locator('#alert-result.error').filter({hasText: failed}).waitFor();
      assert.equal(await mode(2, hoursName).getAttribute('aria-pressed'), 'true');
      assert.equal(await mode(2, allName).getAttribute('aria-pressed'), 'false');
      await times.nth(0).fill('20:00');
      await page.waitForFunction(() => document.querySelector('.quiet-day input').value === '19:00');
      await copy(0).click();
      await chooser.getByRole('button', {name: vi ? 'Áp dụng' : 'Apply'}).click();
      await page.waitForFunction(() => !document.querySelector('#alerts-pane').inert);
      assert.equal(await chooser.count(), 1);
      assert.equal(await saves(), count);
      await page.evaluate(() => { window.alertsFail = false; });
      for (const appearance of ['light', 'dark']) {
        await page.evaluate(light => { document.documentElement.dataset.light = String(light); }, appearance === 'light');
        for (const width of [560,854]) {
          await page.setViewportSize({width,height:680});
          // Mỗi dòng ngày giữ điều khiển trên một hàng, không tràn ngang.
          const spread = await days.evaluateAll(rows => rows.map(row => {
            const mids = [...row.querySelectorAll('button, input')].filter(n => n.offsetParent)
              .map(n => { const r = n.getBoundingClientRect(); return r.top + r.height / 2; });
            return {gap: Math.max(...mids) - Math.min(...mids), over: row.scrollWidth - row.clientWidth};
          }));
          for (const {gap, over} of spread) assert.ok(gap < 4 && over <= 0, JSON.stringify(spread));
          assert.equal(await page.evaluate(() => document.querySelector('.wbody').scrollWidth <= document.querySelector('.wbody').clientWidth), true);
          if (process.env.QP_SHOTS) {
            await week.evaluate(n => n.scrollIntoView({block:'center'}));
            await page.screenshot({path:path.join(process.env.QP_SHOTS, `${language}-${width}-${appearance}-quiet.png`)});
          }
        }
      }
      await chooser.getByRole('button', {name: vi ? 'Hủy' : 'Cancel'}).click();
      // WebKitGTK không phát `change` sau mỗi lần sửa. Chặn `change` của trình duyệt để Edge không che lỗi.
      await page.evaluate(() => document.addEventListener('change', e => {
        if (e.target.type === 'time' && !window.keepChange) e.stopImmediatePropagation();
      }, true));
      const edit = (input, value) => input.evaluate((n, value) => {
        n.focus();
        n.value = value;
        n.dispatchEvent(new Event('input', {bubbles: true}));
      }, value);
      const until = times.nth(1);
      const stored = () => page.evaluate(() => window.savedAlerts.quietSchedule[0].end);
      count = await saves();
      // Chỉ có `input`: tự lưu sau khoảng 800 ms, chưa lưu ngay.
      await edit(until, '08:15');
      await page.waitForTimeout(300);
      assert.equal(await saves(), count);
      assert.equal(await until.inputValue(), '08:15');
      await saved(++count);
      assert.equal(await stored(), 495);
      assert.equal(await until.inputValue(), '08:15');
      // `input` rồi rời ô, không có `change`: lưu đúng một lần, giữ giá trị.
      await edit(until, '08:30');
      await until.evaluate(n => n.blur());
      await page.waitForTimeout(1100);
      assert.equal(await saves(), ++count);
      assert.equal(await stored(), 510);
      assert.equal(await until.inputValue(), '08:30');
      // Có cả `change` và `blur` vẫn chỉ lưu một lần, kể cả khi lượt lưu còn đang chạy.
      await page.evaluate(() => { window.keepChange = true; window.alertsDelay = 200; });
      await edit(until, '08:45');
      await until.evaluate(n => { n.dispatchEvent(new Event('change', {bubbles: true})); n.blur(); });
      await page.waitForTimeout(1200);
      assert.equal(await saves(), ++count);
      assert.equal(await stored(), 525);
      await page.evaluate(() => { window.keepChange = false; });
      // Ô trống khi rời đi thì trả giờ đã lưu, không lưu gì.
      await edit(until, '');
      await until.evaluate(n => n.blur());
      assert.equal(await until.inputValue(), '08:45');
      await page.waitForTimeout(1000);
      assert.equal(await saves(), count);
      // Lượt lưu lỗi không được ghi đè lần sửa mới đang chờ.
      await page.evaluate(() => { window.alertsFail = true; });
      await edit(until, '10:00');
      await until.evaluate(n => n.blur());
      await page.evaluate(() => { window.alertsFail = false; });
      await edit(until, '10:30');
      await page.waitForTimeout(400);
      assert.equal(await until.inputValue(), '10:30');
      await saved(++count);
      assert.equal(await stored(), 630);
      // Lưu lỗi mà không còn gì đang chờ thì trả giờ đã lưu.
      await page.evaluate(() => { window.alertsFail = true; });
      await edit(until, '11:00');
      await page.waitForFunction(() => document.querySelectorAll('.quiet-day input')[1].value === '10:30');
      await page.evaluate(() => { window.alertsFail = false; });
      // Dựng lại trang hoặc đổi mục khi còn đang chờ: vẫn lưu, trang mới hiện giá trị mới.
      // Ô không giữ focus nên không có `blur` khi bị gỡ, giống WebKit.
      await until.evaluate(n => { n.blur(); n.value = '11:15'; n.dispatchEvent(new Event('input', {bubbles: true})); });
      await page.evaluate(() => renderAlertNav());
      await saved(++count);
      assert.equal(await stored(), 675);
      await page.waitForFunction(() => document.querySelectorAll('.quiet-day input')[1]?.value === '11:15');
      await edit(until, '11:30');
      await nav.locator('button').nth(3).click();
      await saved(++count);
      assert.equal(await stored(), 690);
      await nav.locator('button').nth(2).click();
      await page.waitForFunction(() => document.querySelectorAll('.quiet-day input')[1]?.value === '11:30');
      // Bấm Áp dụng khi giờ còn đang chờ thì chép đúng giờ mới.
      await copy(0).click();
      await until.evaluate(n => { n.value = '11:45'; n.dispatchEvent(new Event('input', {bubbles: true})); });
      await chooser.getByRole('button', {name: vi ? 'Áp dụng' : 'Apply'}).evaluate(b => b.click());
      await chooser.waitFor({state: 'detached'});
      count += 2;
      assert.equal(await saves(), count);
      assert.equal(await days.nth(2).locator('input').nth(1).inputValue(), '11:45');
      // Giờ gửi cũng lưu khi chỉ có `input`.
      const sendAt = page.locator('[data-requires=daily] input');
      await edit(sendAt, '17:45');
      await saved(++count);
      assert.equal(await page.evaluate(() => window.savedAlerts.dailyAt), 1065);
      await edit(sendAt, '18:20');
      await sendAt.evaluate(n => n.blur());
      await saved(++count);
      assert.equal(await sendAt.inputValue(), '18:20');
      await page.evaluate(() => { window.alertsDelay = 0; });
      for (const key of ['quiet', 'daily']) {
        const child = page.locator('[data-requires=' + key + ']');
        await child.waitFor();
        const sw = child.locator('xpath=preceding-sibling::*[1]').getByRole('switch');
        await sw.click();
        await child.waitFor({state: 'hidden'});
        assert.equal(await page.evaluate(k => window.savedAlerts[k], key), false);
        assert.equal(await sw.evaluate(b => b === document.activeElement), true);
      }
      // Nút nền sáng, tối trên thanh đầu.
      const theme = page.locator('#theme-toggle');
      const toLight = vi ? 'Chuyển sang nền sáng' : 'Switch to light';
      const toDark = vi ? 'Chuyển sang nền tối' : 'Switch to dark';
      await page.evaluate(() => applyTheme());
      assert.equal(await theme.getAttribute('title'), toLight);
      assert.equal(await theme.evaluate(n => n.nextElementSibling.dataset.view), 'settings');
      // Đổi nền khi đang ở Cảnh báo giữ nguyên tab, không dựng lại.
      await page.getByRole('switch', {name: vi ? 'Lịch yên lặng' : 'Quiet schedule'}).click();
      await week.waitFor();
      await copy(0).click();
      for (const light of ['true', 'false']) {
        await theme.click();
        await page.waitForFunction(v => document.documentElement.dataset.light === v, light);
      }
      assert.equal(await chooser.count(), 1);
      await nav.locator('button').nth(0).click();
      const appearanceSummary = page.locator('#settings-list summary').filter({hasText: vi ? 'Ngôn ngữ và giao diện' : 'Language & appearance'}).locator('small');
      assert.match(await appearanceSummary.textContent(), vi ? /Tối$/ : /Dark$/);
      await theme.click();
      await page.waitForFunction(() => document.documentElement.dataset.light === 'true');
      assert.equal(await theme.getAttribute('title'), toDark);
      assert.equal(await theme.getAttribute('data-icon'), 'moon');
      assert.match(await appearanceSummary.textContent(), vi ? /Sáng$/ : /Light$/);
      await theme.click();
      await page.waitForFunction(() => document.documentElement.dataset.light === 'false');
      assert.equal(await theme.getAttribute('title'), toLight);
      // Không tràn ngang ở hai bề rộng cửa sổ.
      for (const width of [560,854]) {
        await page.setViewportSize({width,height:680});
        for (const view of ['overview','activity','report','handover','settings']) {
          await page.locator(view === 'settings' ? '.whead [data-view=settings]' : `.top-tab[data-view=${view}]`).click();
          const over = await page.evaluate(() => ['html','.whead','.wbody'].filter(q => {
            const n = document.querySelector(q); return n.scrollWidth > n.clientWidth;
          }));
          assert.deepEqual(over, [], view + ' ' + width);
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
