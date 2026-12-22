// Chạy bằng Node với Playwright và Edge. Mọi thao tác lưu chỉ dùng bộ nhớ.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');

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
        const prefs = {windows: [], quiet: true, daily: true};
        window.__TAURI__ = {core: {invoke: async (name, args) => {
          switch (name) {
            case 'setup_dock':
              (window.setupCalls ??= []).push(args.action);
              return window.mockDock = window.setupResult;
            case 'dock_status': return window.mockDock || 'active';
            case 'get_settings': return {language, unfocusMode: 'pinned'};
            case 'save_settings': return args.settings;
            case 'geometry': return [0, 0, false];
            case 'window_layout': window.requestedWidth = args.width; return;
            case 'alert_preferences': return prefs;
            case 'save_alerts': return Object.assign(prefs, args.prefs);
            case 'alert_action':
              if (language === 'vi') throw new Error('keyring');
              return {stored: false};
            case 'quota_history': return [];
            case 'snapshot': return {updatedAt: new Date().toISOString(), providerQuotas: {}};
          }
        }}};
      }, language);
      await page.setViewportSize({width: 490, height: 680});
      await page.goto(pathToFileURL(path.resolve(__dirname, '../ui/index.html')).href);
      await page.locator('[data-view=settings]').click();
      assert.equal(await page.evaluate(() => window.requestedWidth), language === 'vi' ? 490 : 854);
      await page.evaluate(() => { window.requestedWidth = null; });
      const nav = page.locator('#settings-nav');
      const groups = page.locator('#settings-list details');
      const dock = groups.filter({hasText:'Dock Widgets'});
      await dock.waitFor();
      assert.equal(await groups.count(), 6);
      const pins = page.locator('#settings-list .dependent');
      await pins.waitFor();
      await page.getByRole('button', {name: language === 'vi' ? 'Gần nhất' : 'Last', exact: true}).click();
      await pins.waitFor({state: 'detached'});
      await page.getByRole('button', {name: language === 'vi' ? 'Ghim' : 'Pin', exact: true}).click();
      await pins.waitFor();
      for (const width of [854, 490]) {
        await page.locator('#expand').click();
        await page.waitForFunction(w => window.requestedWidth === w, width);
        await page.setViewportSize({width, height: 680});
        assert.equal(await nav.evaluate(n => getComputedStyle(n).flexDirection), width >= 850 ? 'column' : 'row');
        if (process.env.QP_SHOTS) {
          await dock.evaluate(group => group.scrollIntoView({block:'center'}));
          await page.screenshot({path:path.join(process.env.QP_SHOTS, language + '-' + width + '.png')});
        }
      }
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
      for (const width of [490,854]) {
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
      for (const key of ['quiet', 'daily']) {
        const child = page.locator('[data-requires=' + key + ']');
        await child.waitFor();
        await child.locator('xpath=preceding-sibling::*[1]').getByRole('switch').click();
        await child.waitFor({state: 'hidden'});
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
