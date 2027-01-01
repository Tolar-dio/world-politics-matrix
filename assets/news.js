/* World Politics Matrix: the news page. */
(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CAT_LABEL = { military: 'Military', political: 'Political', diplomatic: 'Diplomatic', economic: 'Economic', humanitarian: 'Humanitarian', culture: 'Culture', science: 'Science and nature' };
  const state = { cat: 'all', region: 'all', q: '' };
  let news, loaded = [], byId, conflicts, threads = new Map();
  const CONF = {
    confirmed: ['Confirmed', 'Reported by a wire service (Reuters, AP, AFP or the BBC) or by two independent outlets.'],
    reported: ['Reported', 'Rests on one outlet or on a claim that has not been independently verified. Treat with care.'],
    disputed: ['Disputed', 'Credible sources disagree about what happened. Both sides are given in the summary.'],
  };

  // Stories come a month at a time: this month and last to start with, the rest when asked for.
  async function loadMonth(id) {
    if (!id || loaded.includes(id)) return;
    loaded.push(id);
    const d = await fetch(`data/news/${id}.json`).then((r) => r.json()).catch(() => { loaded = loaded.filter((x) => x !== id); return { items: [] }; });
    news.items = news.items.concat(d.items).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }
  const nextMonth = () => (news.months.find((m) => !loaded.includes(m.id)) || {}).id;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function renderMore() {
    const id = nextMonth(), el = $('#older');
    el.innerHTML = id ? `<button type="button" class="up-more">Show ${MONTHS[+id.slice(5) - 1]} ${id.slice(0, 4)}</button>` : '';
    if (id) el.firstChild.addEventListener('click', async (ev) => { ev.target.disabled = true; await loadMonth(id); render(); });
  }

  function render() {
    renderMore();
    const toks = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = (n) => (n.hay = n.hay || `${n.headline} ${n.summary || ''} ${n.countries.map((c) => (byId.get(c) || {}).name).join(' ')}`.replace(/<[^>]+>/g, '').toLowerCase());
    const items = news.items.filter((n) => (!toks.length || toks.every((t) => hay(n).includes(t))) && (state.cat === 'all' || n.category === state.cat || (state.cat === 'good' && n.good))
      && (state.region === 'all' || n.countries.some((iso) => (byId.get(iso) || {}).group === state.region)));
    if (!items.length) {
      $('#feed').innerHTML = '<p class="feed-empty">Nothing matches that filter yet.</p>';
      return;
    }
    const days = new Map();
    for (const n of items) {
      if (!days.has(n.date)) days.set(n.date, []);
      days.get(n.date).push(n);
    }
    $('#feed').innerHTML = [...days.entries()].map(([date, list]) => `
      <section class="day">
        <h3 class="day-h">${esc(list[0].pretty)}</h3>
        ${list.map((n) => `
          <article class="item" id="${esc(n.id)}">
            <p class="item-meta"><span class="cat cat-${n.category}">${esc(CAT_LABEL[n.category] || n.category)}</span>
              ${n.confidence ? `<span class="conf conf-${n.confidence}" title="${esc(CONF[n.confidence][1])}">${esc(CONF[n.confidence][0])}</span>` : ''}
              ${n.good ? '<span class="conf conf-good" title="A story about something going right">Good news</span>' : ''}
              ${n.countries.map((iso) => byId.get(iso)).filter(Boolean).map((e) => `<a class="ctry" href="./#${e.id}">${esc(e.flag)} ${esc(e.name)}</a>`).join('')}
              ${n.conflict && conflicts.get(n.conflict) ? `<a class="ctry war" href="./#c/${esc(n.conflict)}">${esc(conflicts.get(n.conflict).name)}</a>` : ''}
              ${(n.threads || []).filter((id) => threads.get(id)).slice(0, 2).map((id) => `<a class="ctry thread" href="./#t/${esc(id)}">${esc(threads.get(id).title)}</a>`).join('')}
            </p>
            <h4 class="item-h"><a href="./#n/${esc(n.id)}">${esc(n.headline)}</a></h4>
            ${n.summary ? `<p class="item-sum">${n.summary}</p>` : ''}
            ${n.sources.length ? `<p class="item-src">${n.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join('')}</p>` : ''}
          </article>`).join('')}
      </section>`).join('');
  }

  function renderUpcoming() {
    $('#upcoming').innerHTML = news.upcoming.length ? news.upcoming.map((u) => `
      <li><span class="up-date">${esc(u.pretty)}</span>
        <p>${u.event}</p>
        <p class="up-ctry">${u.countries.map((iso) => byId.get(iso)).filter(Boolean).map((e) => `<a href="./#${e.id}">${esc(e.flag)} ${esc(e.name)}</a>`).join(' ')}</p>
      </li>`).join('') : '<li><p>Nothing scheduled yet.</p></li>';
    // Phones show the calendar above the feed, so keep it short until asked.
    const extra = news.upcoming.length - 3;
    const more = $('#upcoming-more');
    if (more) more.remove();
    if (extra > 0) {
      $('#upcoming').classList.add('is-clipped');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'upcoming-more';
      btn.className = 'up-more';
      btn.textContent = `Show ${extra} more`;
      btn.addEventListener('click', () => { $('#upcoming').classList.remove('is-clipped'); btn.remove(); });
      $('#upcoming').after(btn);
    }
  }

  async function boot() {
    const [n, idx, mil, th] = await Promise.all([
      fetch('data/news.json').then((r) => r.json()),
      fetch('data/index.json').then((r) => r.json()),
      fetch('data/military.json').then((r) => (r.ok ? r.json() : { conflicts: [] })).catch(() => ({ conflicts: [] })),
      fetch('data/threads.json').then((r) => (r.ok ? r.json() : { threads: [] })).catch(() => ({ threads: [] })),
    ]);
    threads = new Map((th.threads || []).map((x) => [x.id, x]));
    news = { ...n, items: [] };
    const want = location.hash.slice(1, 8);
    await Promise.all([...n.months.slice(0, 2).map((m) => m.id), n.months.some((m) => m.id === want) ? want : null].map(loadMonth));
    byId = new Map(idx.entities.map((e) => [e.id, e]));
    conflicts = new Map(mil.conflicts.map((c) => [c.id, c]));
    const latest = news.items[0];
    $('#news-updated').textContent = latest ? `Latest entry: ${latest.pretty}. ${news.months.reduce((a, m) => a + m.n, 0)} stories in the archive.` : 'The first daily update has not run yet.';
    document.querySelectorAll('.news-filters button').forEach((b) => b.addEventListener('click', () => {
      state.cat = b.dataset.cat;
      document.querySelectorAll('.news-filters button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      render();
    }));
    let t = null;
    $('#news-q').addEventListener('input', (ev) => {
      clearTimeout(t);
      t = setTimeout(async () => { state.q = ev.target.value.trim(); if (state.q) await Promise.all(news.months.map((m) => loadMonth(m.id))); render(); }, 220);
    });
    $('#region').addEventListener('change', (ev) => { state.region = ev.target.value; render(); });
    render();
    renderUpcoming();
    if (location.hash) {
      const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (el) { el.classList.add('is-target'); el.scrollIntoView({ block: 'center' }); }
    }
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

  boot().catch((err) => {
    console.error(err);
    $('#feed').innerHTML = '<p class="feed-empty">The news feed failed to load. Reload the page to try again.</p>';
  });
})();
