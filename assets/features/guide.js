/* Stories and guided tours: open any news story on the globe, take today's briefing, or travel through a year. */
(() => {
  'use strict';
  const W = window.WPM;
  const { esc } = W;
  const $ = (s, r = document) => r.querySelector(s);
  const CAT = { military: 'Military', political: 'Political', diplomatic: 'Diplomatic', economic: 'Economic', humanitarian: 'Humanitarian', culture: 'Culture', science: 'Science and nature' };
  const CONF = {
    confirmed: ['ok', 'Confirmed', 'A wire service or two independent outlets reported this.'],
    reported: ['rep', 'Reported', 'One outlet, or a claim nobody has independently verified.'],
    disputed: ['dis', 'Disputed', 'Credible sources disagree about what happened.'],
  };
  const flags = (list, n = 4) => list.slice(0, n).map((c) => esc((W.byId.get(c) || {}).flag || '')).join(' ');

  /* ---------- spotlight: the countries a story is about keep their colour, the rest step back ---------- */
  let spot = null;
  W.ext.colorOverrides.push((e, base) => {
    if (!spot || !base || base[0] !== '#') return null;
    return spot.has(e.id) ? null : W.mix(base, W.isDark() ? '#172027' : '#F6F7F7', 0.66);
  });
  function shine(countries, at) {
    spot = countries.length ? new Set(countries) : null;
    W.setRings('spot', at && !W.reduceMotion ? [{ lat: at.lat, lng: at.lng, maxR: 5, speed: 1.6, rgb: '200,150,46' }] : []);
    W.refreshPolygons();
  }
  function dim() { if (spot) { spot = null; W.setRings('spot', []); W.refreshPolygons(); } }
  // Any other page opening ends the spotlight; a story or a stop turns it on again right after.
  W.on('panel', dim); W.on('select', dim); W.on('close', dim); W.on('mode', dim);

  // Where on Earth a story is: the place its country's war is being fought, or else the country itself.
  function placeOf(n) {
    const c = n.conflict && W.conflictById.get(n.conflict);
    const e = n.countries.map((id) => W.byId.get(id)).find((x) => x);
    if (c && c.zones.length) return { lat: c.zones[0].lat, lng: c.zones[0].lng, alt: 1 };
    if (!e) return null;
    return { lat: e.lat, lng: e.lng, alt: Math.min(2, Math.max(0.8, 0.7 + Math.sqrt(e.area || 40000) / 1500)) };
  }

  /* ---------- full stories, fetched a month at a time ---------- */
  const months = new Map();
  async function fullStory(id) {
    const light = W.news.items.find((n) => n.id === id);
    if (light && light.summary !== undefined) return light;
    const m = id.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) return null;
    if (!months.has(m)) months.set(m, fetch(`data/news/${m}.json`).then((r) => r.json()).then((d) => d.items).catch(() => { months.delete(m); return null; }));
    const list = await months.get(m);
    return (list && list.find((n) => n.id === id)) || light || null;
  }

  const row = (n) => `<li><span class="news-date">${esc(W.fmtDate(n.date).replace(/ \d{4}$/, ''))}</span><a href="#n/${esc(n.id)}">${esc(n.headline)}</a></li>`;

  async function openStory(id) {
    const n = await fullStory(id);
    if (!n) {
      W.openPanel({ hash: `#n/${id}`, title: 'Story', html: `${W.panelTop('Story not found', '')}<p class="snapshot">This story isn't in the archive any more, or it didn't load. <a href="news.html">Open the news page</a>.</p>` });
      return;
    }
    const lead = n.countries[0] && W.byId.get(n.countries[0]);
    const more = W.news.items.filter((x) => x.id !== n.id && (n.conflict ? x.conflict === n.conflict : lead && x.countries.includes(lead.id))).slice(0, 5);
    const conf = CONF[n.confidence], c = n.conflict && W.conflictById.get(n.conflict);
    W.openPanel({ hash: `#n/${n.id}`, title: n.headline, html: `
      ${tour ? `<p class="crumb"><a href="${hashOf(tour, at)}">Back to ${esc(tour.short)}</a></p>` : ''}
      <div class="story">
      ${W.panelTop(n.headline, `${esc(W.fmtDate(n.date))}. ${esc(CAT[n.category] || '')}`)}
      ${conf || n.good ? `<p class="story-tags">${conf ? `<span class="tchip ${conf[0]}" title="${esc(conf[2])}">${conf[1]}</span>` : ''}${n.good ? '<span class="tchip ok">Good news</span>' : ''}</p>` : ''}
      ${n.summary ? `<p class="snapshot">${n.summary}</p>` : '<p class="num-help">The full text didn\'t load. Check your connection and open the story again.</p>'}
      ${(n.sources || []).length ? `<p class="story-src">${n.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join('')}</p>` : ''}
      <div class="flag-row">${W.flagsFor(n.countries)}</div>
      ${c ? `<ul class="war-rows story-war"><li><button type="button" class="war-row" data-conflict="${c.id}"><span class="swatch" style="background:#B9473C"></span><span class="war-name">${esc(c.name)}<small>Open the conflict</small></span></button></li></ul>` : ''}
      ${more.length ? W.section(c ? 'More from this war' : `More from ${esc(lead.name)}`, `<ul class="news-mini">${more.map(row).join('')}</ul>`) : ''}
      </div>` });
    const p = placeOf(n);
    if (p) W.flyToPoint(p.lat, p.lng, p.alt);
    shine(n.countries, p);
  }

  /* ---------- the player ---------- */
  let tours = [], tour = null, at = 0, timer = null, playing = false;
  const hashOf = (t, i) => (t.id === 'today' ? `#today/${i + 1}` : `#tour/${t.id}/${i + 1}`);

  function leads() {
    const byId = new Map(W.news.items.map((n) => [n.id, n]));
    const newest = (W.news.items[0] || {}).date;
    const picked = (W.news.leads || []).map((id) => byId.get(id)).filter(Boolean);
    // The daily update ranks the stories. If its list is missing or old, rank them here.
    const fresh = picked.length >= 3 && newest && (Date.parse(newest) - Date.parse(picked.reduce((m, n) => (n.date > m ? n.date : m), ''))) < 1.5 * 864e5;
    if (fresh) return picked;
    const day = 864e5, seen = new Set();
    const score = (n) => ((n.sources || []).length * 1.2) + n.countries.length + (n.confidence === 'confirmed' ? 2 : 0) + (n.good ? 1 : 0)
      + (n.threads || []).length * 1.5 - ((Date.parse(newest) - Date.parse(n.date)) / day) * 1.5;
    return W.news.items.filter((n) => n.summary !== undefined && Date.parse(newest) - Date.parse(n.date) <= 1.5 * day)
      .sort((a, b) => score(b) - score(a))
      .filter((n) => { const k = n.conflict || n.countries[0]; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 7);
  }

  function briefing() {
    const list = leads();
    return { id: 'today', short: 'the briefing', title: "Today's briefing", stops: list.map((n) => {
      const p = placeOf(n) || { lat: 10, lng: 20, alt: 2 };
      const text = String(n.summary || '').replace(/<[^>]+>/g, '');
      // Two or three sentences are enough here; the whole story is one tap away.
      const sents = text.match(/[^.!?]+(?:[.!?](?!\s+[A-Z"'(]|\s*$)[^.!?]*)*[.!?]+["')]*\s*/g) || [text];
      let short = '';
      for (const s of sents) { if (short && (short + s).length > (W.mobile ? 230 : 330)) break; short += s; }
      return { date: W.fmtDate(n.date).replace(/ \d{4}$/, ''), title: n.headline, text: short.trim(), countries: n.countries, lat: p.lat, lng: p.lng, alt: p.alt, open: `#n/${n.id}`, html: true };
    }) };
  }

  function endCard() {
    if (tour.id !== 'today') {
      return `<p class="tour-date">The end</p><h2 class="profile-name tour-title" id="profile-name" tabindex="-1">And then what?</h2>
        <p class="tour-text">Nobody knows how these stories go from here, but people do put odds on them. See what the markets expect, and make your own calls.</p>
        <p class="tour-end"><a class="btn solid" href="#2027">What 2027 turns on</a><a class="btn" href="#forecasts">Forecasts for the year ahead</a><a class="btn" href="#threads">Follow the storylines</a></p>`;
    }
    const up = W.news.upcoming.filter((u) => u.date >= new Date().toISOString().slice(0, 10)).slice(0, 3);
    return `<p class="tour-date">That's the briefing</p><h2 class="profile-name tour-title" id="profile-name" tabindex="-1">What to watch next</h2>
      <ul class="news-mini">${up.map((u) => `<li><span class="news-date">${esc(u.pretty.replace(/ \d{4}$/, ''))}</span><span class="up-line">${flags(u.countries, 2)} ${u.event}</span></li>`).join('')}</ul>
      <p class="tour-end"><a class="btn" href="#week">Everything this week</a></p>`;
  }

  function show(t, i) {
    tour = t;
    at = Math.max(0, Math.min(t.stops.length, i));
    const s = t.stops[at], last = at === t.stops.length;
    if (W.state.mode !== 'politics') W.setMode('politics', { keepPanel: true });
    W.openPanel({ hash: hashOf(t, at), title: t.title, sheet: 'tour', html: `
      <div class="tour" data-tour>
        <div class="tour-head"><span>${esc(t.title)}</span><button class="close" type="button" id="close-btn" aria-label="Leave the tour"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>
        <div class="tour-dots" role="group" aria-label="Stops">${t.stops.map((x, k) => `<button type="button" data-stop="${k}" class="${k < at ? 'done' : k === at ? 'on' : ''}" aria-label="Stop ${k + 1}: ${esc(x.title)}"${k === at ? ' aria-current="step"' : ''}></button>`).join('')}</div>
        <div class="tour-body" aria-live="polite">
          ${last ? endCard() : `<p class="tour-date">${esc(s.date)} <span>${flags(s.countries, 5)}</span></p>
          <h2 class="profile-name tour-title${s.title.length > 60 ? ' long' : ''}" id="profile-name" tabindex="-1">${esc(s.title)}</h2>
          <p class="tour-text">${s.html ? s.text : esc(s.text)}</p>
          ${s.open ? `<p class="tour-more"><a href="${esc(s.open)}">Read more</a></p>` : ''}`}
        </div>
        <div class="tour-nav">
          <button type="button" class="btn" data-step="-1"${at === 0 ? ' disabled' : ''}>Back</button>
          <button type="button" class="tour-play" data-play aria-pressed="${playing}">${playing ? 'Pause' : 'Play by itself'}</button>
          ${last ? '<button type="button" class="btn solid" data-done>Done</button>' : '<button type="button" class="btn solid" data-step="1">Next</button>'}
        </div>
      </div>` });
    if (!last) { W.flyToPoint(s.lat, s.lng, s.alt || 1.15); shine(s.countries, s); }
    clearTimeout(timer);
    if (last) playing = false;
    // Long enough to read at an easy pace, plus the flight.
    if (playing) timer = setTimeout(() => step(1), 4000 + String(s.text + s.title).split(/\s+/).length * 290);
  }
  const step = (d) => { if (tour) show(tour, at + d); };
  const running = () => tour && !!$('[data-tour]') && !$('#profile').hidden;

  document.addEventListener('click', (ev) => {
    if (!running()) return;
    const b = ev.target.closest('[data-step], [data-stop], [data-play], [data-done]');
    if (!b) { if (ev.target.closest('[data-tour] a')) stop(); return; }
    if (b.dataset.done !== undefined) { stop(); tour = null; W.closeProfile(); }
    else if (b.dataset.play !== undefined) { playing = !playing; show(tour, at); }
    else if (b.dataset.stop) show(tour, +b.dataset.stop);
    else step(+b.dataset.step);
  });
  function stop() { playing = false; clearTimeout(timer); }
  W.on('close', () => { stop(); tour = null; });
  W.on('select', stop);
  document.addEventListener('keydown', (ev) => {
    if (!running() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    if (ev.key === 'ArrowRight') { ev.preventDefault(); step(1); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); step(-1); }
  });
  // Swipe the card on a phone.
  let sx = null, sy = 0;
  document.addEventListener('touchstart', (ev) => { sx = running() && ev.target.closest('.tour-body') ? ev.touches[0].clientX : null; sy = ev.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchend', (ev) => {
    if (sx === null) return;
    const dx = ev.changedTouches[0].clientX - sx, dy = ev.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.6) step(dx < 0 ? 1 : -1);
  }, { passive: true });

  /* ---------- addresses ---------- */
  const load = fetch('data/tours.json').then((r) => r.json()).then((d) => { tours = d.tours.map((t) => ({ ...t, short: 'the tour' })); }).catch(() => {});
  W.ext.routes.push((h) => {
    let m = h.match(/^n\/(.+)$/);
    if (m) { stop(); openStory(m[1]); return true; }
    m = h.match(/^today(?:\/(\d+))?$/);
    if (m) { show(briefing(), (+m[1] || 1) - 1); return true; }
    m = h.match(/^tour\/([a-z0-9-]+)(?:\/(\d+))?$/);
    if (m) { load.then(() => { const t = tours.find((x) => x.id === m[1]); if (t) show(t, (+m[2] || 1) - 1); }); return true; }
    return false;
  });

  W.on('ready', () => load.then(() => {
    W.addSearch([{ label: "Today's briefing", icon: '🌍', kind: 'Guided tour', rank: 0.2, go: () => { location.hash = '#today'; } },
      ...tours.map((t) => ({ label: t.title, icon: '🌍', kind: 'Guided tour', rank: 0.3, go: () => { location.hash = `#tour/${t.id}`; } }))]);
  }));

  window.WPMGuide = { leads, get tours() { return load.then(() => tours); }, row, flags };
})();
