// בדיקת הסרטון: פותח אותו בדפדפן ושומר תמונה כל כמה שניות (לבדיקה ויזואלית)
// node frames.js <video.webm> <every-seconds> [from] [to]
const { chromium } = require(process.env.PW || 'playwright');
const path = require('path');
const fs = require('fs');
const [file, every = '10', from = '0', to = '99999'] = process.argv.slice(2);
(async () => {
  const out = path.join(__dirname, 'frames');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const url = 'file:///' + path.resolve(file).replace(/\\/g, '/');
  await page.setContent(`<body style="margin:0;background:#000"><video id="v" src="${url}" muted style="width:1600px;height:900px"></video></body>`);
  // webm של Playwright בלי משך ידוע: מקפיצים לסוף כדי לקבל את האורך
  const dur = await page.evaluate(() => new Promise(res => {
    const v = document.getElementById('v');
    v.addEventListener('loadedmetadata', () => {
      if (isFinite(v.duration)) return res(v.duration);
      v.currentTime = 1e7;
      v.addEventListener('durationchange', () => isFinite(v.duration) && res(v.duration), { once: false });
    });
  }));
  console.log('duration', dur.toFixed(1));
  for (let t = Number(from); t < Math.min(dur, Number(to)); t += Number(every)) {
    await page.evaluate(t => new Promise(res => { const v = document.getElementById('v'); v.onseeked = () => res(); v.currentTime = t; }), t);
    await page.waitForTimeout(80);
    await page.screenshot({ path: path.join(out, `t${String(Math.round(t)).padStart(4, '0')}.jpg`), quality: 60, type: 'jpeg' });
  }
  await browser.close();
})();
