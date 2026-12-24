/* The year ahead: open questions, how the pieces push on each other, the ways it could go, and the signs to watch for. */
(() => {
  'use strict';
  const W = window.WPM, G = window.WPMGuide;
  const { esc } = W;
  const $ = (s, r = document) => r.querySelector(s);
  const KEY = 'wpm-outlook';
  const GAIN = '#3E8E7C', LOSE = '#BF4A3D';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  let data = null, open = null, at = -1; // at: the path being looked at, -1 for none yet
  const bets = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
  const saveBets = (b) => { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (_) { /* storage unavailable */ } };
  const byQ = (id) => data.questions.find((q) => q.id === id);
  const base = () => `#${data.year}`;
  const seen = (list) => list.filter((s) => s.seen).length;
  const signsOf = (q) => q.paths.flatMap((p) => p.signs);

  /* On the globe, a chosen path colours who it helps and who it hurts. Everyone else steps back. */
  W.ext.colorOverrides.push((e, col) => {
    if (!open || W.state.mode !== 'politics' || !col || col[0] !== '#') return null;
    const p = open.paths[at];
    if (!p) return open.countries.includes(e.id) ? null : W.mix(col, W.isDark() ? '#172027' : '#F6F7F7', 0.7);
    if (p.gains.includes(e.id)) return GAIN;
    if (p.loses.includes(e.id)) return LOSE;
    return W.mix(col, W.isDark() ? '#172027' : '#F6F7F7', open.countries.includes(e.id) ? 0.45 : 0.8);
  });
  // The map key describes the normal colours, so it steps aside while a path is colouring the map.
  const paint = () => { document.body.classList.toggle('path-on', !!open && at >= 0); W.refreshPolygons(); };
  const clear = () => { if (open) { open = null; paint(); } };
  W.on('panel', clear); W.on('close', clear); W.on('select', clear); W.on('mode', (m) => { if (m === 'conflict') clear(); });

  function fly(q) {
    let x = 0, y = 0, z = 0;
    const pts = q.countries.map((c) => W.byId.get(c)).filter(Boolean);
    for (const p of pts) {
      const la = (p.lat * Math.PI) / 180, lo = (p.lng * Math.PI) / 180;
      x += Math.cos(la) * Math.cos(lo); y += Math.cos(la) * Math.sin(lo); z += Math.sin(la);
    }
    const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, lng = (Math.atan2(y, x) * 180) / Math.PI;
    const far = Math.max(...pts.map((p) => Math.hypot(p.lat - lat, ((((p.lng - lng) + 540) % 360) - 180) * Math.cos((lat * Math.PI) / 180))));
    W.flyToPoint(lat, lng, Math.min(2.4, Math.max(1, far * 0.045)));
  }

  const names = (list) => list.map((c) => W.byId.get(c)).filter(Boolean).map((e) => `<a href="#${e.id}">${esc(e.flag)} ${esc(e.name)}</a>`).join(', ');

  function pathHtml(q) {
    const p = q.paths[at], mine = bets()[q.id];
    return `<div class="path-tabs" role="group" aria-label="Ways it could go">${q.paths.map((x, i) => `<button type="button" data-path="${i}" aria-pressed="${i === at}">${esc(x.name)}<small>${seen(x.signs)} of ${x.signs.length} signs seen</small></button>`).join('')}</div>
      <div class="path-body" aria-live="polite">${!p ? '' : `
        <p>${esc(p.text)}</p>
        ${p.gains.length ? `<p class="path-who"><i style="background:${GAIN}"></i><span><b>Stands to gain:</b> ${names(p.gains)}</span></p>` : ''}
        ${p.loses.length ? `<p class="path-who"><i style="background:${LOSE}"></i><span><b>Stands to lose:</b> ${names(p.loses)}</span></p>` : ''}
        <h3 class="num-h">Signs it is going this way</h3>
        <ul class="signs">${p.signs.map((s) => `<li class="${s.seen ? 'seen' : ''}"><span class="sign-mark" aria-hidden="true"></span><span>${s.open ? `<a href="${esc(s.open)}">${esc(s.text)}</a>` : esc(s.text)}<small>${s.seen ? `Seen ${esc(W.fmtDate(s.seen))}` : 'Not yet'}</small></span></li>`).join('')}</ul>
        <p class="path-bet"><button type="button" class="pbtn" data-bet="${at}" aria-pressed="${mine === p.name}">${mine === p.name ? 'This is your call' : 'I think it goes this way'}</button>${mine && mine !== p.name ? `<small>You picked: ${esc(mine)}</small>` : ''}</p>`}
      </div>`;
  }

  function odds(q) {
    const F = window.WPMForecasts;
    if (!F || !F.data.forecasts.length) return '';
    const list = q.forecasts.map((id) => F.data.forecasts.find((f) => f.id === id)).filter((f) => f && !F.state(f).resolved);
    if (!list.length) return '';
    const pct = (p) => (p == null ? 'n/a' : p < 0.01 ? '<1%' : p > 0.99 ? '>99%' : `${Math.round(p * 100)}%`);
    return W.section('What the markets expect', `<ul class="fc-mini">${list.map((f) => `<li><span class="fc-mini-p">${pct(F.state(f).prob)}</span><span>${esc(f.question)}</span></li>`).join('')}</ul><p class="more-link"><a href="#forecasts">Make your own calls</a></p>`);
  }

  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const datesFor = (set) => W.news.upcoming.filter((u) => u.date >= today() && u.countries.some((c) => set.includes(c)));
  const dateRow = (u) => `<li><span class="news-date">${esc(W.fmtDate(u.date).replace(/ \d{4}$/, ''))}</span><span class="up-line">${u.event}</span></li>`;

  function openQuestion(id) {
    const q = byQ(id), i = data.questions.indexOf(q);
    if (!q) { openAll(); return; }
    const mine = bets()[id];
    // Start on your own call if you made one; otherwise leave the choice open.
    const start = mine ? q.paths.findIndex((p) => p.name === mine) : -1;
    at = start;
    if (W.state.mode !== 'politics') W.setMode('politics', { keepPanel: true });
    const dates = datesFor(q.countries).slice(0, 7), next = data.questions[(i + 1) % data.questions.length];
    W.openPanel({ hash: `${base()}/${id}`, title: q.title, html: `
      <p class="crumb"><a href="${base()}">The year ahead</a></p>
      ${W.panelTop(q.title, `Written ${esc(data.pretty)}`)}
      <div class="flag-row">${W.flagsFor(q.countries)}</div>
      ${q.read.map((p) => `<p class="q-read">${p}</p>`).join('')}
      ${W.section('How the pieces push each other', `<ol class="chain">${q.chain.map((c) => `<li>${c.open ? `<a href="${esc(c.open)}">${esc(c.text)}</a>` : esc(c.text)}</li>`).join('')}</ol>`)}
      <section><h2>Ways it could go</h2><p class="num-help">Scenarios written by this site, not predictions. Choose one to see on the globe who it would help and hurt.</p><div id="q-paths">${pathHtml(q)}</div></section>
      ${odds(q)}
      ${W.section('Where informed people disagree', `<p>${esc(q.dispute)}</p>`)}
      ${dates.length ? W.section('Dates to watch', `<ul class="news-mini">${dates.map(dateRow).join('')}</ul>`) : ''}
      ${q.conflicts.length ? W.section('Wars behind this question', `<ul class="war-rows">${q.conflicts.map((c) => W.conflictById.get(c)).filter(Boolean).map((c) => `<li><button type="button" class="war-row" data-conflict="${c.id}"><span class="swatch" style="background:#B9473C"></span><span class="war-name">${esc(c.name)}</span></button></li>`).join('')}</ul>`) : ''}
      ${q.sources.length ? W.section('Sources', `<ol class="sources">${q.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ol>`) : ''}
      <p class="num-help">Facts without a source here come from the pages they link to.</p>
      <p class="sov-link"><a class="btn" href="${base()}/${next.id}">Next: ${esc(next.title)}</a></p>` });
    open = q; at = start;
    fly(q);
    paint();
  }

  const qRow = (q) => { const all = signsOf(q), mine = bets()[q.id]; return `<li><a href="${base()}/${q.id}"><b>${esc(q.title)}</b><small>${seen(all)} of ${all.length} signs seen${mine ? `. Your call: ${esc(mine)}` : ''}</small></a></li>`; };

  function openAll() {
    const months = new Map();
    for (const u of W.news.upcoming) {
      if (!u.date.startsWith(data.year)) continue;
      const m = MONTHS[+u.date.slice(5, 7) - 1];
      if (!months.has(m)) months.set(m, []);
      months.get(m).push(u);
    }
    const now = today();
    W.openPanel({ hash: base(), title: data.title, html: `
      ${W.panelTop(data.title, `Written ${esc(data.pretty)}`)}
      ${data.lead.map((p, i) => `<p class="${i ? 'q-read' : 'snapshot'}">${p}</p>`).join('')}
      ${W.section('The open questions', `<ul class="q-list">${data.questions.map(qRow).join('')}</ul>`)}
      ${W.section('Four numbers to start from', `<dl class="year-nums">${data.numbers.map((n) => `<div><dt>${esc(n.value)}</dt><dd>${esc(n.label)}<small>${esc(n.note)} <a href="${esc(n.source.url)}" target="_blank" rel="noopener">${esc(n.source.label)}</a></small></dd></div>`).join('')}</dl>`)}
      ${W.section(`The ${data.year} calendar`, `<p class="num-help">What is already fixed, or meant to be. Dates move.</p>${[...months.entries()].map(([m, list]) => `<h3 class="num-h">${m}</h3><ul class="news-mini cal">${list.map((u) => `<li class="${u.date < now ? 'past' : ''}"><span class="news-date">${+u.date.slice(8)}</span><span class="up-line">${u.countries.slice(0, 2).map((c) => W.byId.get(c)).filter(Boolean).map((e) => `<a href="#${e.id}" aria-label="${esc(e.name)}">${esc(e.flag)}</a>`).join(' ')} ${u.event}</span></li>`).join('')}</ul>`).join('')}`)}` });
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-path], [data-bet]');
    if (!t || !open) return;
    const q = open;
    if (t.dataset.path) at = +t.dataset.path;
    else { const b = bets(), n = q.paths[at].name; if (b[q.id] === n) delete b[q.id]; else b[q.id] = n; saveBets(b); renderHome(); }
    const sel = t.dataset.path ? `[data-path="${at}"]` : '[data-bet]';
    $('#q-paths').innerHTML = pathHtml(q);
    $(`#q-paths ${sel}`).focus({ preventScroll: true });
    paint();
  });

  /* ---------- on a country's page ---------- */
  W.ext.profileSections.push((d) => {
    if (!data || !data.questions) return '';
    const qs = data.questions.filter((q) => q.countries.includes(d.id) || q.paths.some((p) => p.gains.includes(d.id) || p.loses.includes(d.id)));
    const dates = datesFor([d.id]).slice(0, 5);
    if (!qs.length && !dates.length) return '';
    const stake = (q) => {
      const g = q.paths.filter((p) => p.gains.includes(d.id)).map((p) => p.name), l = q.paths.filter((p) => p.loses.includes(d.id)).map((p) => p.name);
      return [g.length ? `Better off if: ${g.join("; ")}.` : '', l.length ? `Worse off if: ${l.join("; ")}.` : ''].filter(Boolean).join(' ');
    };
    return `<section><h2>The year ahead</h2>${dates.length ? `<ul class="news-mini">${dates.map(dateRow).join('')}</ul>` : ''}
      ${qs.length ? `<ul class="q-list">${qs.slice(0, 5).map((q) => `<li><a href="${base()}/${q.id}"><b>${esc(q.title)}</b>${stake(q) ? `<small>${esc(stake(q))}</small>` : ''}</a></li>`).join('')}</ul>` : ''}</section>`;
  });

  /* ---------- on the front page: three questions a day, in turn ---------- */
  function renderHome() {
    const el = $('#home-ahead');
    if (!el || !data) return;
    const n = data.questions.length, k = (Math.floor(Date.parse(today()) / 864e5) * 3) % n;
    el.innerHTML = `<h2 class="intro-h">${esc(data.title)}</h2><ul class="q-list">${[0, 1, 2].map((i) => qRow(data.questions[(k + i) % n])).join('')}</ul><p class="more-link"><a href="${base()}">All ${n} questions and the year's calendar</a></p>`;
  }

  let ready = null;
  const load = () => { ready = ready || fetch('data/outlook.json').then((r) => r.json()).then((d) => { data = d; }).catch(() => { ready = null; }); return ready; };
  W.ext.routes.push((h) => {
    const m = h.match(/^(20\d\d)(?:\/([a-z-]+))?$/);
    if (!m) return false;
    load().then(() => { if (data) { if (m[2]) openQuestion(m[2]); else openAll(); } });
    return true;
  });
  W.on('ready', async () => {
    await load();
    if (!data) return;
    renderHome();
    W.addSearch([{ label: data.title, icon: '🔭', kind: 'The year ahead', rank: 0.5, go: () => { location.hash = base(); } },
      ...data.questions.map((q) => ({ label: q.title, icon: '🔭', kind: 'The year ahead', rank: 0.42, go: () => { location.hash = `${base()}/${q.id}`; } }))]);
    W.rerenderProfile();
  });
})();
