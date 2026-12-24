/* The front page: today's stories, what changed since you were last here, and the countries you follow. */
(() => {
  'use strict';
  const W = window.WPM, G = window.WPMGuide;
  const { esc } = W;
  const $ = (s, r = document) => r.querySelector(s);
  const KEY = 'wpm-home';
  const local = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = local();
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  let me = { follow: [], seen: null, prev: null };
  try { me = { ...me, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(me)); } catch (_) { /* storage unavailable */ } };
  // `prev` is the last day you came before today, and stays put all day.
  if (me.seen !== today) { me.prev = me.seen; me.seen = today; save(); }

  const sinceYou = (n) => me.prev && n.date > me.prev;
  const span = (d) => {
    const n = Math.round((Date.parse(today) - Date.parse(d)) / 864e5);
    return n <= 1 ? 'yesterday' : n < 7 ? DAYS[new Date(`${d}T12:00`).getDay()] : W.fmtDate(d).replace(/ \d{4}$/, '');
  };

  /* ---------- today ---------- */
  function renderLead() {
    const d = new Date(), newest = W.news.items[0], list = G.leads();
    $('#home-date').textContent = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    if (!list.length) return;
    const stale = Math.round((Date.parse(today) - Date.parse(newest.date)) / 864e5) > 2;
    const [top, ...rest] = list;
    const sum = String(top.summary || '').replace(/<[^>]+>/g, '');
    const first = (sum.match(/^.{60,260}?[.!?](?=\s|$)/) || [sum.slice(0, 220)])[0];
    $('#home-lead').innerHTML = `
      ${stale ? `<p class="num-help">The latest update is from ${esc(W.fmtDate(newest.date))}.</p>` : ''}
      <a class="lead" href="#n/${esc(top.id)}"><span class="lead-flags">${G.flags(top.countries)}</span><b>${esc(top.headline)}</b><span class="lead-sum">${esc(first)}</span></a>
      <p class="home-go"><a class="btn solid" href="#today">Take today's briefing</a><span>${list.length} stops, about ${Math.max(2, Math.round(list.length * 0.5))} minutes</span></p>
      <ul class="lead-list">${rest.map((n) => `<li><a href="#n/${esc(n.id)}"><span class="lead-flags">${G.flags(n.countries, 2)}</span><span>${esc(n.headline)}</span></a></li>`).join('')}</ul>
      <p class="more-link"><a href="news.html">All news</a></p>`;
  }

  async function renderTours() {
    const t = (await G.tours).slice(-1)[0];
    if (t) $('#home-tour').innerHTML = `<a class="tour-card" href="#tour/${esc(t.id)}"><b>${esc(t.title)}</b><span>${esc(t.dek)}</span></a>`;
  }

  /* ---------- since you were last here ---------- */
  async function renderSince() {
    const el = $('#home-since');
    if (!me.prev) { el.innerHTML = ''; return; }
    const fresh = W.news.items.filter(sinceYou);
    if (!fresh.length) { el.innerHTML = ''; return; }
    const bits = [];
    try {
      const days = (await fetch('data/history/index.json').then((r) => r.json())).days || [];
      const day = days.filter((d) => d <= me.prev).pop();
      if (day) {
        const old = await fetch(`data/history/${day}.json`).then((r) => r.json());
        for (const e of W.index.entities) {
          const was = e.kind === 'country' && old.leaders[e.id];
          if (was && was[0] && e.leader && was[0] !== e.leader) bits.push(`<li>New leader in <a href="#${e.id}">${esc(e.flag)} ${esc(e.name)}</a>: ${esc(e.leader)}.</li>`);
        }
        for (const c of W.mil.conflicts) {
          const was = old.conflicts[c.id];
          if (!was) bits.push(`<li>New on the conflict map: <a href="#c/${c.id}">${esc(c.name)}</a>.</li>`);
          else if (was[0] !== c.intensity || was[1] !== c.status) bits.push(`<li><a href="#c/${c.id}">${esc(c.name)}</a> is now ${esc(c.intensity)} intensity, ${esc(c.status.replace('-', ' '))}.</li>`);
        }
      }
    } catch (_) { /* no snapshot: the count alone still helps */ }
    const count = new Map();
    for (const n of fresh) for (const c of n.countries) count.set(c, (count.get(c) || 0) + 1);
    const busy = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => W.byId.get(c)).filter(Boolean);
    el.innerHTML = `<h2 class="intro-h">Since you were here ${esc(span(me.prev))}</h2>
      <ul class="changes brief"><li>${fresh.length} new ${fresh.length === 1 ? 'story' : 'stories'}, most about ${busy.map((e) => `<a href="#${e.id}">${esc(e.name)}</a>`).join(', ')}.</li>${bits.slice(0, 6).join('')}</ul>`;
  }

  /* ---------- following ---------- */
  function renderFollow() {
    const el = $('#home-follow');
    const list = me.follow.map((id) => W.byId.get(id)).filter(Boolean);
    if (!list.length) {
      el.innerHTML = `<h2 class="intro-h">Countries you follow</h2><p class="num-help">None yet. Open a country and press Follow, and its news lands here every day.</p>`;
      return;
    }
    const rows = list.map((e) => {
      const items = W.news.items.filter((n) => n.countries.includes(e.id));
      return { e, n: items[0], fresh: items.filter(sinceYou).length };
    }).sort((a, b) => ((b.n || {}).date || '').localeCompare((a.n || {}).date || ''));
    el.innerHTML = `<h2 class="intro-h">Countries you follow</h2><ul class="follow-list">${rows.map(({ e, n, fresh }) => `<li>
      <a class="follow-c" href="#${e.id}">${esc(e.flag)} ${esc(e.name)}${fresh ? ` <span class="new-n">${fresh} new</span>` : ''}</a>
      ${n ? `<a class="follow-n" href="#n/${esc(n.id)}">${esc(n.headline)} <span>${esc(W.fmtDate(n.date).replace(/ \d{4}$/, ''))}</span></a>` : '<span class="num-help">Nothing in the archive yet.</span>'}</li>`).join('')}</ul>`;
  }

  W.ext.afterProfile.push((d) => {
    const close = $('#close-btn');
    if (!close || $('#follow-btn')) return;
    const on = () => me.follow.includes(d.id);
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'follow-btn'; b.className = 'follow';
    const paint = () => { b.textContent = on() ? 'Following' : 'Follow'; b.setAttribute('aria-pressed', String(on())); };
    b.addEventListener('click', () => { me.follow = on() ? me.follow.filter((x) => x !== d.id) : [d.id, ...me.follow]; save(); paint(); renderFollow(); });
    paint();
    const box = document.createElement('div');
    box.className = 'top-actions';
    close.before(box);
    box.append(b, close);
  });

  /* ---------- a country's own headlines, on its profile ---------- */
  W.ext.profileSections.push((d) => {
    const items = W.news.items.filter((n) => n.countries.includes(d.id));
    if (!items.length) return '';
    return `<section><h2>In the news</h2><ul class="news-mini">${items.slice(0, 5).map(G.row).join('')}</ul>${items.length > 5 ? `<details class="log"><summary>Older stories <span>${items.length - 5}</span></summary><ul class="news-mini">${items.slice(5, 45).map(G.row).join('')}</ul></details>` : ''}</section>`;
  });

  /* ---------- say so when the news has run ahead of the text ---------- */
  W.ext.afterProfile.push((d) => {
    const el = $('#behind');
    const asOf = d.update ? d.update.iso : d.as_of;
    if (!el || !asOf) return;
    const newer = W.news.items.filter((n) => n.date > asOf && n.countries[0] === d.id).length;
    if (newer < 4) return;
    el.innerHTML = `This was written on ${esc(W.fmtDate(asOf))}. ${newer} stories about ${esc(d.name)} have come in since. <button type="button" class="linkish">See them</button>`;
    el.hidden = false;
    $('button', el).addEventListener('click', () => {
      const h = [...document.querySelectorAll('#profile section h2')].find((x) => x.textContent === 'In the news');
      if (h) h.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  });

  /* ---------- wars that rarely lead the news, three a day in turn ---------- */
  function renderQuiet() {
    const el = $('#home-quiet');
    const cut = local(new Date(Date.now() - 14 * 864e5)), n = new Map();
    for (const x of W.news.items) if (x.conflict && x.date >= cut) n.set(x.conflict, (n.get(x.conflict) || 0) + 1);
    const led = new Set(G.leads().map((x) => x.conflict).filter(Boolean));
    const list = W.mil.conflicts.filter((c) => c.status === 'active' && c.intensity !== 'low' && c.now && !led.has(c.id) && (n.get(c.id) || 0) <= 2)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!list.length) { el.innerHTML = ''; return; }
    const start = Math.floor(Date.parse(today) / 864e5) * 3;
    const pick = [...new Set([0, 1, 2].map((i) => list[(start + i) % list.length]))];
    el.innerHTML = `<h2 class="intro-h">Wars that rarely lead the news</h2><ul class="follow-list">${pick.map((c) => `<li>
      <a class="follow-c" href="#c/${esc(c.id)}">${G.flags(c.countries, 2)} ${esc(c.name)}</a>
      <p class="quiet-now">${esc(c.now)}</p></li>`).join('')}</ul>`;
  }

  /* ---------- further down ---------- */
  function renderNext() {
    const up = W.news.upcoming.filter((u) => u.date >= today).slice(0, 6);
    $('#home-next').innerHTML = up.length ? `<h2 class="intro-h">Coming up</h2><ul class="news-mini">${up.map((u) => `<li><span class="news-date">${esc(u.pretty.replace(/ \d{4}$/, ''))}</span><span class="up-line">${u.countries[0] ? `<a href="#${u.countries[0]}" aria-label="${esc((W.byId.get(u.countries[0]) || {}).name || '')}">${G.flags(u.countries, 1)}</a> ` : ''}${u.event}</span></li>`).join('')}</ul>` : '';
  }
  function renderGood() {
    const cut = local(new Date(Date.now() - 14 * 864e5));
    const list = W.news.items.filter((n) => n.good && n.date >= cut).slice(0, 4);
    $('#home-good').innerHTML = list.length ? `<h2 class="intro-h">Going right</h2><ul class="news-mini">${list.map(G.row).join('')}</ul>` : '';
  }

  W.on('ready', () => { renderLead(); renderFollow(); renderNext(); renderGood(); renderQuiet(); renderTours(); renderSince(); });
})();
