// Chạy với Playwright và Edge, không đọc lịch sử thật của người dùng.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    for (const language of ['vi','en']) for (const width of [560,854]) {
      const page = await browser.newPage({viewport:{width,height:820}});
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(language => {
        window.requests = [];
        window.__TAURI__ = {core:{invoke:async (name,args) => {
          if (name === 'last_call') return [];
          if (name === 'get_settings') return {language};
          if (name === 'quota_history') return [];
          if (name === 'geometry') return [0,0,false];
          if (name === 'snapshot') return {updatedAt:new Date().toISOString(),providerQuotas:{}};
          if (name === 'run_report') {
            window.requests.push(args.args);
            return JSON.stringify({providers:[{provider:'codex',series:[[Math.floor(Date.now()/1000),123456,50,15]],daily:[],tokens:{total:123456}}]});
          }
        }}};
      },language);
      await page.goto(pathToFileURL(path.resolve(__dirname,'../ui/index.html')).href);
      await page.locator('[data-view=report]').click();
      const chart = page.locator('#report-chart svg.chart');
      await chart.waitFor();
      const tip = page.locator('#report-chart .chart-tip');
      const dot = await page.locator('#report-chart ellipse').boundingBox();
      await page.mouse.move(dot.x + dot.width/2,dot.y + dot.height/2);
      await tip.waitFor();
      assert.match((await tip.textContent()).replace(/\D/g,''),/123456/);
      await chart.press('Home');
      assert.equal(await chart.getAttribute('aria-valuenow'),'0');
      await chart.press('ArrowRight');
      assert.equal(await chart.getAttribute('aria-valuenow'),'1');
      const calendar = page.locator('#rep-calendar');
      const before = await page.evaluate(()=>requests.length);
      await page.locator('#rep-from').click();
      await calendar.locator('.calendar-heading button').first().click();
      await calendar.locator('.calendar-days button').nth(1).click();
      await calendar.waitFor({state:'hidden'});
      const calls = await page.evaluate(()=>requests);
      assert.equal(calls.length,before+1);
      assert.match(calls.at(-1)[1],/-02$/);
      await page.locator('#rep-to').click();
      await page.keyboard.press('Escape');
      await calendar.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>requests.length), calls.length);
      await page.locator('#rep-30d').click();
      const range = await page.evaluate(()=>requests.at(-1));
      assert.equal((Date.parse(range[3])-Date.parse(range[1]))/86400000,29);
      assert.ok(await page.locator('#report-form').evaluate(n=>n.offsetHeight<60 && n.scrollWidth<=n.clientWidth));
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally { await browser.close(); }
})();
