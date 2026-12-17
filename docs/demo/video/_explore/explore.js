// סריקה חד-פעמית של כל המסכים: כותרות, לשוניות, כפתורים וצילום מסך
const { chromium } = require(process.env.PW || 'playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = path.join(__dirname, 'shots');
const ROUTES = process.argv.slice(2);
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, locale: 'he-IL' });
  await page.goto(BASE + '/login');
  await page.waitForTimeout(1500);
  await page.click('button[type=submit]');
  await page.waitForURL(u => !u.pathname.startsWith('/login'));
  for (const r of ROUTES) {
    await page.goto(BASE + r);
    await page.waitForTimeout(2200);
    const info = await page.evaluate(() => {
      const main = document.querySelector('main') || document.body;
      const t = s => [...main.querySelectorAll(s)].map(e => e.textContent.trim().replace(/\s+/g, ' ')).filter(Boolean);
      return {
        h: t('h1,h2,h3').slice(0, 25),
        tabs: t('[role=tab], .tab, .tabs button, .segmented button, mat-tab').slice(0, 30),
        buttons: [...new Set(t('button'))].slice(0, 45),
        text: main.innerText.replace(/\n+/g, ' | ').slice(0, 900),
      };
    });
    console.log('\n=====', r, '\nH:', info.h.join(' / '), '\nTABS:', info.tabs.join(' / '), '\nBTN:', info.buttons.join(' / '), '\nTXT:', info.text);
    await page.screenshot({ path: path.join(OUT, r.replace(/\W+/g, '_') + '.png') });
  }
  await browser.close();
})();
