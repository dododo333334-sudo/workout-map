// 選用 Playwright 與 Chromium。攔截所有請求，僅使用本機檔案與模擬試算表。
const { chromium } = require('playwright');
const { loadGas } = require('./gas-mock');
const assert = require('node:assert/strict');
const path = require('node:path');

async function run(browser, width) {
  const api = loadGas();
  const day = '2026-12-14';
  api.get({});
  const menu = api.sheets['菜單'].data;
  menu.splice(1, menu.length,
    [day,'Day A',1,'器械側平舉',3,'12',15,'kg','',90,''],
    [day,'Day A',2,'Cable 三頭下壓',2,'10',20,'kg','',90,'']);
  api.forgetCache();
  const log = api.sheets['紀錄'].data;
  log[0].push('RIR','實際組間休息（秒）');
  const page = await browser.newPage({
    viewport:{width,height:844}, timezoneId:'Asia/Taipei',
    hasTouch:width < 860, reducedMotion:'reduce', serviceWorkers:'block'
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let offline = false;
  const posts = [];
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === 'http://workout.test') {
      return route.fulfill({path:path.join(__dirname, '..', url.pathname === '/' ? 'index.html' : url.pathname)});
    }
    if (url.hostname !== 'script.google.com' || offline) return route.abort();
    if (req.method() === 'POST') {
      posts.push(...req.postDataJSON().ops);
      return route.fulfill({json:api.post(req.postDataJSON())});
    }
    return route.fulfill({json:api.get(Object.fromEntries(url.searchParams))});
  });
  const at = seconds => page.clock.setFixedTime(new Date(Date.parse(day+'T12:00:00+08:00')+seconds*1000));
  const synced = () => page.locator('#today-sync[data-status="ok"]').waitFor();
  const timer = text => page.waitForFunction(value => {
    const node = document.getElementById('rest-time');
    return node.getClientRects().length && node.textContent === value;
  }, text);
  const click = selector => page.locator(selector).click();
  const done = i => page.locator('.tx-entry:visible .tx-done').nth(i).click();
  const select = i => page.locator(width < 860 ? '.queue-action' : '.tx-expand').nth(i).click();
  const hidden = () => page.locator('#rest').waitFor({state:'hidden'});
  async function preview(name) {
    const box = await page.locator('#rest-next').boundingBox();
    assert.ok(box.height >= 44 && box.y + box.height <= 844);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 390 && process.env.REST_PREVIEW) {
      await page.screenshot({path:path.join(process.env.REST_PREVIEW, name+'.png')});
    }
  }
  await at(0);
  await page.goto('http://workout.test/');
  await synced();
  assert.equal(await page.locator('.tx-rest-meta:visible').first().textContent(), '休息 90 秒');
  await done(0);
  await synced();
  await timer('1:30');
  const next = await page.locator('.tx-set').nth(1).boundingBox();
  assert.ok(next.y + next.height <= (await page.locator('#rest').boundingBox()).y);
  await preview('countdown');
  await click('#rest-plus');
  await timer('1:45');
  await click('#rest-minus');
  await timer('1:30');
  await page.evaluate(() => {
    Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await at(105);
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await timer('+00:15');
  await page.reload();
  await synced();
  await timer('+00:15');
  await preview('overtime');
  await page.locator('#rest-next').focus();
  await page.keyboard.press('Enter');
  await page.evaluate(() => document.getElementById('rest-next').click());
  await synced();
  assert.equal(log[1][13],105);
  assert.equal(posts.filter(o=>o.op==='rest').length,1);
  offline = true;
  await done(1);
  await click('#rest-minus');
  await timer('1:15');
  await at(175);
  await click('#rest-skip');
  await hidden();
  await page.reload();
  await page.locator('#today-sync[data-status="error"]').waitFor();
  offline = false;
  await click('#today-sync');
  await synced();
  assert.equal(log[2][13],70);
  await page.locator('.tx-entry:visible .tx-del').nth(1).click();
  await synced();
  await click('#undo-btn');
  await synced();
  assert.equal(log[2][13],70);
  await done(2);
  await synced();
  await hidden();
  assert.equal(log[3][13],undefined);
  await done(0);
  await timer('1:30');
  await select(0);
  await hidden();
  await synced();
  assert.equal(log[4][13],undefined);
  await select(1);
  await done(0);
  await synced();
  assert.equal(log.length,4);
  await done(0);
  await timer('1:30');
  await done(0);
  await hidden();
  await synced();
  await done(0);
  await at(300);
  await done(1); // 忘記按開始下一組
  await synced();
  await hidden();
  assert.equal(log.length,6);
  assert.deepEqual(log.slice(3).map(row=>row[13]),[undefined,undefined,undefined]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width,'OK');
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/chromium'});
  try {
    for (const width of [390,360,430,1440]) await run(browser,width);
  } finally { await browser.close(); }
})();
