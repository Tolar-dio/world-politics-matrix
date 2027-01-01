/* Wayfinding: country names on the globe, and jump links inside long profiles. */
(() => {
  'use strict';
  const W = window.WPM;
  const { esc } = W;
  const $ = (s, r = document) => r.querySelector(s);

  /* ---------- names on the globe ---------- */
  // Drawn on one flat canvas over the globe. A name appears once its country is big enough on
  // screen to hold it, so the far view stays quiet and zooming in fills the map.
  let canvas, ctx, on = true, queued = false, list = [];
  try { on = localStorage.getItem('wpm-names') !== 'off'; } catch (_) { /* storage unavailable */ }
  const SHORT = { COD: 'DR Congo', COG: 'Congo', USA: 'United States', GBR: 'Britain', ARE: 'UAE', CAF: 'Central African Rep.', BIH: 'Bosnia', DOM: 'Dominican Rep.', PNG: 'Papua New Guinea' };
  // Some countries' midpoints sit in the wrong place for a name.
  const AT = { USA: [39.5, -98.5], CAN: [58, -105], RUS: [62, 96], NOR: [61.2, 9], CHL: [-31, -71], IDN: [-1.5, 113], MYS: [3.9, 102.2], FRA: [46.8, 2.4], NZL: [-43.5, 171], JPN: [36.3, 138.2], HRV: [45.4, 16.2], VNM: [15.3, 108], GBR: [53, -1.6], PRT: [39.6, -8], ITA: [42.8, 12.6], SOM: [4.5, 45.8], KIR: [1.4, 173] };

  function lum(hex) {
    const v = parseInt(hex.slice(1), 16);
    return (0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
  }

  function draw() {
    queued = false;
    if (!canvas || !W.world) return;
    const el = $('#globe'), w = el.clientWidth, h = el.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!on) return;
    const pov = W.world.pointOfView(), alt = pov.altitude, rad = Math.PI / 180;
    const perUnit = (h / 2) / Math.tan((W.world.camera().fov * rad) / 2) / alt; // pixels per globe radius, near the centre
    const edge = Math.max(0.05, Math.acos(1 / (1 + alt)) - 0.18); // stop short of the horizon
    const sl = Math.sin(pov.lat * rad), cl = Math.cos(pov.lat * rad);
    const war = W.state.mode === 'conflict';
    const boxes = [];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    // The country on screen in the panel is named first, whatever its size.
    const order = W.state.selected ? [...list].sort((a, b) => (b.id === W.state.selected) - (a.id === W.state.selected)) : list;
    for (const c of order) {
      const ang = Math.acos(Math.min(1, c.sin * sl + c.cos * cl * Math.cos((c.lng - pov.lng) * rad)));
      if (ang > edge && c.id !== W.state.selected) continue;
      if (ang > edge + 0.12) continue;
      const r = c.r * perUnit * Math.cos(Math.min(1.2, ang));
      const size = Math.max(10.5, Math.min(17, 8 + r * 0.075));
      const sel = c.id === W.state.selected;
      const wide = c.name.length * size * 0.54;
      if (!sel && (c.tiny ? alt > 0.35 : wide > r * 2.5)) continue;
      const p = W.world.getScreenCoords(c.lat, c.lng, 0.012);
      const small = c.tiny || (sel && wide > r * 2.2);
      const x = p.x, y = p.y + (small ? Math.max(15, r + 11) : 0);
      if (x < -40 || y < -10 || x > w + 40 || y > h + 10) continue;
      const box = [x - wide / 2 - 3, y - size * 0.7, x + wide / 2 + 3, y + size * 0.7];
      if (boxes.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
      boxes.push(box);
      // A name set below a small country sits on its neighbour or the sea, so give it light text and a dark edge.
      const fill = W.colorOf(c.id) || '#cccccc';
      const dark = small || (fill[0] === '#' ? lum(fill) < 0.5 : W.isDark());
      ctx.font = `600 ${size.toFixed(1)}px Archivo, "Helvetica Neue", Arial, sans-serif`;
      ctx.globalAlpha = war ? 0.8 : 1;
      ctx.lineWidth = small ? 3.6 : 2.6;
      ctx.strokeStyle = small ? 'rgba(20,28,34,0.85)' : dark ? 'rgba(20,28,34,0.55)' : 'rgba(255,255,255,0.5)';
      ctx.fillStyle = dark ? '#F4F1E8' : '#1F2A33';
      ctx.strokeText(c.name, x, y);
      ctx.fillText(c.name, x, y);
    }
    ctx.globalAlpha = 1;
  }
  // When the camera jumps instead of gliding, the first pass can still see the old view, so look again once it has settled.
  let settle = null;
  const redraw = () => {
    if (!queued) { queued = true; requestAnimationFrame(draw); }
    clearTimeout(settle);
    settle = setTimeout(() => requestAnimationFrame(draw), 250);
  };

  function setNames(next) {
    on = next;
    try { localStorage.setItem('wpm-names', on ? 'on' : 'off'); } catch (_) { /* storage unavailable */ }
    document.querySelectorAll('[data-names]').forEach((x) => { x.checked = on; });
    redraw();
  }

  W.on('ready', () => {
    const rad = Math.PI / 180;
    list = W.index.entities.filter((e) => e.kind === 'country').map((e) => {
      const [lat, lng] = AT[e.id] || [e.lat, e.lng];
      return { id: e.id, name: SHORT[e.id] || e.name, lat, lng, sin: Math.sin(lat * rad), cos: Math.cos(lat * rad), r: Math.sqrt((e.area || 100) / Math.PI) / 6371, tiny: e.tiny };
    }).sort((a, b) => b.r - a.r);
    canvas = document.createElement('canvas');
    canvas.className = 'names';
    canvas.setAttribute('aria-hidden', 'true');
    $('#globe').after(canvas);
    ctx = canvas.getContext('2d');
    document.querySelectorAll('.legend').forEach((d) => d.insertAdjacentHTML('beforeend', `<label class="names-toggle"><input type="checkbox" data-names${on ? ' checked' : ''}> Country names</label>`));
    document.addEventListener('change', (ev) => { if (ev.target.matches('[data-names]')) setNames(ev.target.checked); });
    ['camera', 'select', 'close', 'panel', 'mode', 'lens'].forEach((e) => W.on(e, redraw));
    new ResizeObserver(redraw).observe($('#globe'));
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(redraw, 50));
    if (document.fonts) document.fonts.ready.then(redraw);
    redraw();
    setTimeout(redraw, 1500);
  });

  /* ---------- jump links in a profile ---------- */
  // Sections come from several scripts; this puts them in reading order, then groups them.
  const ORDER = ['Where things stand', 'In the news', 'The year ahead', 'Armed conflicts', 'Part of these storylines', 'What the markets expect', 'How power works',
    'In its own voice', 'One event, many tellings', 'Peoples the map leaves out', 'Everyday life', 'Culture', 'Society', 'How it got here', 'By the numbers', 'Connections', 'Sources'];
  const JUMPS = [['Now', 'Where things stand'], ['News', 'In the news'], ['Ahead', 'The year ahead'], ['Power', 'How power works'], ['Life', 'Everyday life'], ['Past', 'How it got here'], ['Numbers', 'By the numbers'], ['Ties', 'Connections'], ['Sources', 'Sources']];
  let spy = [];

  W.ext.afterProfile.push(() => {
    const box = $('#profile');
    const secs = [...box.querySelectorAll(':scope > section')];
    const title = (s) => ($('h2', s) || {}).textContent || '';
    const rank = (s) => { const i = ORDER.indexOf(title(s)); return i < 0 ? ORDER.length - 1.5 : i; };
    secs.sort((a, b) => rank(a) - rank(b)).forEach((s) => box.append(s));
    const byTitle = new Map(secs.map((s) => [title(s), s]));
    const found = JUMPS.filter(([, t]) => byTitle.has(t));
    if (found.length < 4) { spy = []; return; }
    const nav = document.createElement('nav');
    nav.className = 'jump';
    nav.setAttribute('aria-label', 'Sections');
    nav.innerHTML = found.map(([label]) => `<button type="button">${esc(label)}</button>`).join('');
    const snap = $('.status', box) || $('.profile-top', box);
    snap.after(nav);
    const buttons = [...nav.children];
    spy = found.map(([, t], i) => ({ el: byTitle.get(t), b: buttons[i] }));
    buttons.forEach((b, i) => b.addEventListener('click', () => {
      const scroll = $('#sheet-scroll');
      scroll.scrollTo({ top: spy[i].el.offsetTop - nav.offsetHeight - 6 + scrollShift(scroll, spy[i].el), behavior: W.reduceMotion ? 'auto' : 'smooth' });
      if (W.mobile && W.state.sheet !== 'full') W.setSheet('full');
    }));
    mark();
  });
  // offsetTop is measured from the nearest positioned ancestor, which may not be the scroller.
  function scrollShift(scroll, el) { return el.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - el.offsetTop; }

  let markQueued = false;
  function mark() {
    markQueued = false;
    if (!spy.length || !spy[0].el.isConnected) return;
    const line = $('#sheet-scroll').getBoundingClientRect().top + 90;
    let cur = null;
    for (const s of spy) if (s.el.getBoundingClientRect().top <= line) cur = s;
    for (const s of spy) {
      const is = s === cur;
      if (s.b.classList.contains('on') !== is) {
        s.b.classList.toggle('on', is);
        if (is) { const nav = s.b.parentElement; nav.scrollLeft = s.b.offsetLeft - nav.clientWidth / 2 + s.b.offsetWidth / 2; }
      }
    }
  }
  document.addEventListener('scroll', (ev) => { if (ev.target.id === 'sheet-scroll' && !markQueued) { markQueued = true; requestAnimationFrame(mark); } }, true);

  /* ---------- pages you can search for ---------- */
  W.on('ready', () => {
    const page = (label, hash, aka) => ({ label, icon: '📖', kind: 'Page', rank: 0.6, aka, go: () => { location.hash = hash; } });
    W.addSearch([page('This week', '#week', []), page('Storylines', '#threads', []), page('Forecasts', '#forecasts', ['odds', 'polymarket', 'predictions']),
      page('Your passport', '#passport', ['stamps']), page('Quiz', '#quiz', ['test']), page('Corrections and how we check', '#corrections', ['mistakes', 'sources']), page('Conflicts map', '#conflicts', ['wars'])]);
    fetch('data/facts.json').then((r) => r.json()).then((f) => W.addSearch(Object.entries(f).filter(([id, x]) => x.capital && W.byId.get(id)).map(([id, x]) => ({
      label: x.capital, icon: W.byId.get(id).flag, kind: `Capital of ${W.byId.get(id).name}`, rank: 0.42, go: () => W.select(id),
    })))).catch(() => {});
  });
})();
