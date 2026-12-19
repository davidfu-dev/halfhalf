// Run after pnpm build. Uses a fresh browser context and intercepts every request.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1480, height: 980 }, locale: 'en-US' });
  page.setDefaultTimeout(4000);
  await page.addInitScript(() => {
    localStorage.setItem('hh.ai.key', 'offline-test');
    localStorage.setItem('hh.studio.sources', JSON.stringify(['A', 'B'].map((id) => ({
      id, title: id, markdown: id + ' original', status: 'converted', enabled: true,
    }))));
  });
  let hold;
  await page.route('**/*', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/' || /^\/assets\/[\w.-]+$/.test(path)) {
      const file = new URL('../../web/dist' + (path === '/' ? '/index.html' : path), import.meta.url);
      return route.fulfill({ path: fileURLToPath(file) });
    }
    if (path !== '/api/ai/compress') return route.fulfill({ json: {} });
    const { markdown } = route.request().postDataJSON();
    if (hold) await hold;
    return route.fulfill({ json: {
      summary: { total: 1, compressed: 1, charsBefore: markdown.length, charsAfter: 1 },
      suggestions: [{
        blockId: '1', original: markdown, suggested: markdown[0], range: { start: 0, end: markdown.length },
        safety: { ok: true, atomsPreserved: true, formulaClean: true },
      }],
    } });
  });
  await page.goto('http://localhost/');
  await page.locator('.hh-tile').filter({ hasText: /AI Compress|AI 精简/ }).click();
  const start = page.getByRole('button', { name: /Start Compressing|开始精简/ });
  const apply = page.getByRole('button', { name: /Apply Selected|应用选中/ });
  const select = page.locator('select').filter({ has: page.locator('option[value="A"]') });
  await start.click();
  await apply.waitFor();
  await select.selectOption('B');
  assert.equal(await apply.count(), 0);

  let release;
  hold = new Promise((resolve) => { release = resolve; });
  const pending = page.waitForRequest('**/api/ai/compress');
  await start.click();
  await pending;
  await select.selectOption('A');
  const finished = page.waitForResponse('**/api/ai/compress');
  release();
  await (await finished).finished();
  await page.waitForLoadState('networkidle');
  assert.equal(await apply.count(), 0);

  await start.click();
  await apply.click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('hh.studio.sources'))[0].markdown === 'A\n\n');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hh.studio.sources'))[1].markdown), 'B original');
  console.log('PASS: switch after response, switch during request, apply to original source only');
} finally {
  await browser.close();
}
