// שכבת ההדמיה שמוזרקת לכל דף בזמן ההקלטה: כיתוב תחתון, סמן עכבר, טבעת הדגשה וכרטיסי פתיחה/מעבר/סיום.
// הקובץ רץ בתוך הדפדפן (page.addInitScript), ולכן אין בו require.
(() => {
  if (window.__dv) return;
  const css = `
    #dv-cap { position: fixed; z-index: 2147483000; inset-inline: 0; bottom: 0; padding: 14px 34px 18px;
      background: linear-gradient(135deg, rgba(15,23,42,.94), rgba(19,78,74,.94)); color: #fff;
      border-top: 4px solid #2dd4bf; box-shadow: 0 -10px 30px rgba(0,0,0,.25); direction: rtl;
      font-family: 'Heebo', 'Rubik', 'Segoe UI', Arial, sans-serif; transform: translateY(110%);
      transition: transform .45s cubic-bezier(.2,.8,.2,1); pointer-events: none; }
    #dv-cap.on { transform: none; }
    #dv-cap .ch { font-size: 17px; font-weight: 800; color: #5eead4; letter-spacing: .04em; margin-bottom: 2px; }
    #dv-cap .tx { font-size: 31px; font-weight: 800; line-height: 1.3; }
    #dv-cap .tx .num { display: inline-flex; align-items: center; justify-content: center; width: 46px; height: 46px;
      margin-inline-end: 14px; border-radius: 50%; vertical-align: middle; font-size: 28px; font-weight: 900; color: #04201d;
      background: linear-gradient(135deg, #5eead4, #22c7e0); box-shadow: 0 0 18px rgba(94,234,212,.45); }
    #dv-cap .tx.in { animation: dvin .45s cubic-bezier(.2,.8,.2,1) both; }
    @keyframes dvin { from { transform: translateY(14px); opacity: 0; } to { transform: none; opacity: 1; } }
    #dv-cursor { position: fixed; left: 0; top: 0; z-index: 2147483002; pointer-events: none;
      transition: transform .8s cubic-bezier(.45,0,.2,1); transform: translate(70vw, 50vh);
      filter: drop-shadow(0 4px 6px rgba(0,0,0,.35)); }
    #dv-cursor svg { display: block; transition: transform .12s; transform-origin: 4px 2px; }
    #dv-cursor.down svg { transform: scale(.8); }
    #dv-ring { position: fixed; z-index: 2147483001; pointer-events: none; border: 3px solid #f59e0b; border-radius: 12px;
      opacity: 0; transition: opacity .25s, left .35s, top .35s, width .35s, height .35s;
      box-shadow: 0 0 0 6px rgba(245,158,11,.25); }
    #dv-ring.on { opacity: 1; animation: dvpulse 1s infinite; }
    @keyframes dvpulse { 50% { box-shadow: 0 0 0 14px rgba(245,158,11,0); } }
    .dv-ripple { position: fixed; z-index: 2147483001; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      border: 4px solid #0d9488; pointer-events: none; animation: dvrip .7s ease-out forwards; }
    @keyframes dvrip { to { transform: scale(2.6); opacity: 0; } }
    #dv-card { position: fixed; inset: 0; z-index: 2147483003; display: flex; align-items: center; justify-content: center;
      background: radial-gradient(1200px 700px at 70% 20%, #134e4a 0%, #0f172a 60%, #020617 100%); color: #fff;
      direction: rtl; font-family: 'Heebo', 'Rubik', 'Segoe UI', Arial, sans-serif; opacity: 0; pointer-events: none;
      transition: opacity .5s; text-align: center; }
    #dv-card.on { opacity: 1; }
    #dv-card .box { max-width: 1200px; padding: 40px; }
    #dv-card .logo { display: block; margin: 0 auto 30px; height: auto; }
    #dv-card .logo.big { width: 620px; }
    #dv-card .logo.small { width: 360px; margin-bottom: 26px; }
    #dv-card .mcp-title { font-size: 58px; white-space: nowrap; margin-bottom: 34px; }
    #dv-card .mail.mcp-mail { font-size: 44px; margin-top: 30px; }
    #dv-card .logo.mcp { width: 440px; margin-bottom: 18px; }
    #dv-card .mcp-tag { font-size: 40px; font-weight: 800; color: #93c5fd; }
    #dv-card .eyebrow { font-size: 24px; font-weight: 800; color: #5eead4; letter-spacing: .08em; margin-bottom: 14px; }
    #dv-card h1 { font-size: 86px; font-weight: 900; line-height: 1.1; margin: 0 0 18px; }
    #dv-card .sub { font-size: 34px; font-weight: 600; color: #cbd5e1; line-height: 1.45; }
    #dv-card .chips { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; margin-top: 30px; }
    #dv-card .chips span { font-size: 24px; font-weight: 700; padding: 8px 20px; border-radius: 999px;
      background: rgba(45,212,191,.14); border: 1px solid rgba(45,212,191,.4); color: #ccfbf1; }
    #dv-card .lines { margin-top: 26px; display: grid; gap: 14px; }
    #dv-card .lines div { font-size: 32px; font-weight: 700; color: #e2e8f0; }
    #dv-card .mail { display: inline-block; margin-top: 30px; font-size: 52px; font-weight: 900; direction: ltr;
      padding: 16px 44px; border-radius: 22px; background: linear-gradient(135deg, #0d9488, #0891b2);
      box-shadow: 0 20px 60px rgba(13,148,136,.45); }
    #dv-card .box > * { animation: dvin .7s cubic-bezier(.2,.8,.2,1) both; }
    #dv-card .box > *:nth-child(2) { animation-delay: .15s; }
    #dv-card .box > *:nth-child(3) { animation-delay: .3s; }
    #dv-card .box > *:nth-child(4) { animation-delay: .45s; }
    #dv-card .box > *:nth-child(5) { animation-delay: .6s; }
    #dv-card .box > *:nth-child(6) { animation-delay: .75s; }
  `;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function mount() {
    if (document.getElementById('dv-cap')) return;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    document.body.insertAdjacentHTML('beforeend', `
      <div id="dv-cap"><div class="ch"></div><div class="tx"></div></div>
      <div id="dv-ring"></div>
      <div id="dv-card"><div class="box"></div></div>
      <div id="dv-cursor"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M4 2l15 9-6.6 1.6L16 20l-3 1.3-3.4-7.2L4 17z" fill="#fff" stroke="#0f172a" stroke-width="1.4" stroke-linejoin="round"/></svg></div>`);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  // הדפסה ופתיחת חלון הדפסה לא נדרשות בהקלטה
  window.print = () => {};

  const $ = id => document.getElementById(id);
  window.__dv = {
    caption(chapter, text, step) {
      mount();
      const cap = $('dv-cap');
      cap.querySelector('.ch').textContent = chapter || '';
      const tx = cap.querySelector('.tx');
      tx.textContent = text;
      if (step != null) {
        const n = document.createElement('span');
        n.className = 'num'; n.textContent = step;
        tx.prepend(n);
      }
      tx.classList.remove('in'); void tx.offsetWidth; tx.classList.add('in');
      cap.classList.add('on');
    },
    hideCaption() { mount(); $('dv-cap').classList.remove('on'); },
    card(html) { mount(); const c = $('dv-card'); c.querySelector('.box').innerHTML = html; c.classList.add('on'); },
    hideCard() { mount(); $('dv-card').classList.remove('on'); },
    cursor(x, y, instant) {
      mount();
      const c = $('dv-cursor');
      if (instant) { c.style.transition = 'none'; c.style.transform = `translate(${x}px, ${y}px)`; void c.offsetWidth; c.style.transition = ''; }
      else c.style.transform = `translate(${x}px, ${y}px)`;
    },
    ring(r) {
      mount();
      const g = $('dv-ring');
      if (!r) { g.classList.remove('on'); return; }
      Object.assign(g.style, { left: (r.x - 7) + 'px', top: (r.y - 7) + 'px', width: (r.width + 14) + 'px', height: (r.height + 14) + 'px' });
      g.classList.add('on');
    },
    press(x, y, down) {
      mount();
      $('dv-cursor').classList.toggle('down', down);
      if (down) {
        const d = document.createElement('div');
        d.className = 'dv-ripple';
        d.style.left = x + 'px'; d.style.top = y + 'px';
        document.body.appendChild(d);
        setTimeout(() => d.remove(), 800);
      }
    },
    esc,

    // פתיחה: "עד היום" — אקסלים, דפים ופתקים מתערבבים, ואז מסתדרים בשורות ונעלמים ("באנו לעשות סדר")
    mess(opts) {
      mount();
      const c = $('dv-card');
      c.classList.add('on');
      const box = c.querySelector('.box');
      box.innerHTML = '';
      const stage = document.createElement('div');
      stage.className = 'dv-mess';
      c.appendChild(stage);
      const W = innerWidth, H = innerHeight;
      const items = opts.items.map((it, i) => {
        const el = document.createElement('div');
        el.className = 'dv-item dv-' + it.kind;
        if (it.kind === 'xls') el.innerHTML = `<div class="bar">X</div><div class="grid">${'<i></i>'.repeat(12)}</div><div class="name">${esc(it.text)}</div>`;
        else if (it.kind === 'page') el.innerHTML = `<div class="lines">${'<i></i>'.repeat(6)}</div><div class="name">${esc(it.text)}</div>`;
        else el.textContent = it.text;
        const rot = (Math.random() * 40 - 20).toFixed(1);
        const x = 60 + Math.random() * (W - 340), y = 140 + Math.random() * (H - 420);
        el.style.cssText = `left:${x}px;top:${y}px;--r:${rot}deg;--fx:${(Math.random() * 2 - 1) * 900}px;--fy:${-500 - Math.random() * 400}px;animation-delay:${i * 0.22}s`;
        stage.appendChild(el);
        return el;
      });
      const head = document.createElement('div');
      head.className = 'dv-mess-head';
      stage.appendChild(head);
      const show = (t, cls = '') => { head.className = 'dv-mess-head ' + cls; head.textContent = t; void head.offsetWidth; head.classList.add('in'); };
      const T = opts.timeline;
      show(T[0]);
      setTimeout(() => show(T[1]), 2600);
      setTimeout(() => show(T[2]), 4400);
      setTimeout(() => items.forEach(el => el.classList.add('shake')), 5600);
      // סדר: כל הפריטים נכנסים לשורות מסודרות
      setTimeout(() => {
        show(T[3], 'big');
        const cols = 6, cw = 220, ch = 150;
        const x0 = (W - cols * cw) / 2 + 20, y0 = H * 0.42;
        items.forEach((el, i) => {
          el.classList.remove('shake');
          el.classList.add('tidy');
          el.style.left = (x0 + (i % cols) * cw) + 'px';
          el.style.top = (y0 + Math.floor(i / cols) * ch) + 'px';
        });
      }, 7000);
      setTimeout(() => items.forEach((el, i) => { el.style.transitionDelay = (i * 0.04) + 's'; el.classList.add('gone'); }), 9300);
      setTimeout(() => stage.remove(), 10600);
    },
  };

  const messCss = `
    .dv-mess { position: absolute; inset: 0; overflow: hidden; }
    .dv-mess-head { position: absolute; top: 56px; inset-inline: 0; text-align: center; font-size: 54px; font-weight: 900; color: #fff;
      text-shadow: 0 6px 30px rgba(0,0,0,.5); z-index: 5; }
    .dv-mess-head.big { top: 120px; font-size: 92px; color: #5eead4; }
    .dv-mess-head.in { animation: dvin .5s cubic-bezier(.2,.8,.2,1) both; }
    .dv-item { position: absolute; width: 190px; min-height: 120px; border-radius: 8px; box-shadow: 0 14px 34px rgba(0,0,0,.45);
      transform: rotate(var(--r)); animation: dvfly .7s cubic-bezier(.2,.9,.3,1.2) both;
      transition: left .9s cubic-bezier(.2,.8,.2,1), top .9s cubic-bezier(.2,.8,.2,1), transform .9s, opacity .5s; direction: rtl;
      font-family: 'Heebo', 'Segoe UI', Arial, sans-serif; }
    @keyframes dvfly { from { transform: translate(var(--fx), var(--fy)) rotate(calc(var(--r) * 6)); opacity: 0; } to { transform: rotate(var(--r)); opacity: 1; } }
    .dv-item.shake { animation: dvshake .35s infinite; }
    @keyframes dvshake { 0%,100% { transform: rotate(var(--r)) translateX(0); } 25% { transform: rotate(calc(var(--r) + 3deg)) translateX(-5px); } 75% { transform: rotate(calc(var(--r) - 3deg)) translateX(5px); } }
    .dv-item.tidy { animation: none; transform: rotate(0deg) scale(.9); }
    .dv-item.gone { opacity: 0; transform: scale(.4); }
    .dv-note { background: #fde68a; color: #422006; padding: 16px 14px; font-size: 21px; font-weight: 700; line-height: 1.3;
      font-family: 'Segoe Print', 'Comic Sans MS', 'Heebo', cursive; }
    .dv-note.pink { background: #fbcfe8; } .dv-note.blue { background: #bfdbfe; }
    .dv-xls { background: #fff; overflow: hidden; }
    .dv-xls .bar { background: #15803d; color: #fff; font: 900 18px Arial; padding: 4px 10px; text-align: left; }
    .dv-xls .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: #d1d5db; margin: 8px; }
    .dv-xls .grid i { background: #f8fafc; height: 12px; }
    .dv-xls .name, .dv-page .name { font-size: 16px; font-weight: 700; color: #334155; padding: 0 10px 10px; direction: ltr; text-align: center; }
    .dv-page { background: #f8fafc; padding-top: 14px; }
    .dv-page .lines { display: grid; gap: 9px; padding: 0 16px 10px; }
    .dv-page .lines i { height: 4px; background: #cbd5e1; border-radius: 2px; }
    .dv-page .lines i:nth-child(3n) { width: 60%; }
  `;
  const addMessCss = () => { const s = document.createElement('style'); s.textContent = messCss; document.head.appendChild(s); };
  if (document.head) addMessCss(); else document.addEventListener('DOMContentLoaded', addMessCss);
})();
