/* The same world from more than one place: one event as told by the people around it, and the peoples a map of states hides. */
(() => {
  'use strict';
  const W = window.WPM;
  const { esc } = W;
  const $ = (s, r = document) => r.querySelector(s);
  const LIT = '#C79A3B';

  let data = null, lit = null; // lit: {main: [ISO3], also: [ISO3]} while a telling or a people is open
  const fade = () => (W.isDark() ? '#172027' : '#F6F7F7');
  W.ext.colorOverrides.push((e, col) => {
    if (!lit || W.state.mode !== 'politics' || !col || col[0] !== '#') return null;
    if (lit.main.includes(e.id)) return LIT;
    return W.mix(col, fade(), lit.also.includes(e.id) ? 0.35 : 0.8);
  });
  const paint = () => { document.body.classList.toggle('path-on', !!lit); W.refreshPolygons(); };
  const clear = () => {
    W.setHtml('many', []); W.setRings('many', []);
    if (lit) { lit = null; paint(); }
  };
  W.on('panel', clear); W.on('close', clear); W.on('select', clear); W.on('mode', (m) => { if (m === 'conflict') clear(); });
  const show = (main, also) => { lit = { main, also }; paint(); };
  const politics = () => { if (W.state.mode !== 'politics') W.setMode('politics', { keepPanel: true }); };

  /* A place on the globe you can tap. The chosen one carries its name. */
  function pin(x, on, label, go) {
    return { lat: x.at[0], lng: x.at[1], render: () => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `mpin${on ? ' on' : ''}`;
      b.setAttribute('aria-label', label);
      b.innerHTML = `<i></i>${on ? `<span>${esc(label)}</span>` : ''}`;
      ['pointerdown', 'pointerup', 'pointermove'].forEach((t) => b.addEventListener(t, (ev) => ev.stopPropagation()));
      b.addEventListener('mouseenter', () => { if (!W.mobile) W.showTip(`<b>${esc(label)}</b>`); });
      b.addEventListener('mouseleave', () => W.hideTip());
      b.addEventListener('click', (ev) => { ev.stopPropagation(); W.hideTip(); go(); });
      return b;
    } };
  }
  const ring = (x) => W.setRings('many', W.reduceMotion ? [] : [{ lat: x.at[0], lng: x.at[1], rgb: '199,154,59', maxR: 3, speed: 1 }]);
  const srcLink = (s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`;

  /* ---------- one event, many tellings ---------- */
  let event = null, at = 0;
  function voiceHtml() {
    const t = event.tellings[at], e = W.byId.get(t.country);
    return `<div class="tell-who" role="group" aria-label="Who is telling it">${event.tellings.map((x, i) => `<button type="button" data-tell="${i}" aria-pressed="${i === at}"><span aria-hidden="true">${esc((W.byId.get(x.country) || {}).flag || '')}</span> ${esc(x.who)}</button>`).join('')}</div>
      <div class="tell" aria-live="polite">
        <p class="tell-place">${esc(t.place)}</p>
        ${t.quote ? `<blockquote>“${esc(t.quote)}”</blockquote>` : ''}
        <p>${esc(t.says)}</p>
        <p class="tell-gap"><b>What this leaves out</b>${esc(t.leaves)}</p>
        <p class="num-help">${srcLink(t.source)}${e ? `. More on <a href="#${e.id}">${esc(e.name)}</a>.` : ''}</p>
        <p><button type="button" class="pbtn" data-tell="${(at + 1) % event.tellings.length}" data-next>Hear the next one</button></p>
      </div>`;
  }
  function stand(i, move) {
    at = i;
    const ev = event, t = ev.tellings[i];
    show([t.country], ev.countries);
    W.setHtml('many', ev.tellings.map((x, k) => pin(x, k === i, x.place, () => choose(k))));
    ring(t);
    if (move) W.flyToPoint(t.at[0], t.at[1], W.mobile ? 1.5 : 1.3);
  }
  function choose(i, focus) {
    if (!event) return;
    stand(i, true);
    $('#tell-body').innerHTML = voiceHtml();
    const row = $('.tell-who'), cur = $('[aria-pressed="true"]', row);
    if (row.scrollWidth > row.clientWidth) row.scrollLeft = cur.offsetLeft - row.offsetLeft - 18;
    const b = focus && $(focus);
    if (b) b.focus({ preventScroll: true });
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tell]');
    if (b && event) choose(+b.dataset.tell, b.hasAttribute('data-next') ? '[data-next]' : `.tell-who [data-tell="${b.dataset.tell}"]`);
  });

  function openTelling(id) {
    const x = data.tellings.find((t) => t.id === id);
    if (!x) { openTellings(); return; }
    politics();
    event = x; at = 0;
    const next = data.tellings[(data.tellings.indexOf(x) + 1) % data.tellings.length];
    W.openPanel({ hash: `#tellings/${id}`, title: x.title, html: `
      <p class="crumb"><a href="#tellings">One event, many tellings</a></p>
      ${W.panelTop(x.title, esc(x.pretty))}
      <div class="flag-row">${W.flagsFor(x.countries)}</div>
      ${W.section('What nobody disputes', `<p class="q-read">${esc(x.agreed)}</p>`)}
      <section><h2>Who is telling it</h2><p class="num-help">Words in quotation marks are theirs. The rest is a summary written by this site. Choose someone to see it from where they are.</p><div id="tell-body">${voiceHtml()}</div></section>
      ${W.section('What can\'t be known yet', `<p>${esc(x.unknown)}</p>`)}
      ${W.section('Who is missing', `<p>${esc(x.missing)}</p>`)}
      ${x.open ? `<p class="more-link"><a href="${esc(x.open)}">The background</a></p>` : ''}
      ${next !== x ? `<p class="sov-link"><a class="btn" href="#tellings/${next.id}">Next: ${esc(next.title)}</a></p>` : ''}` });
    event = x;
    stand(0, true);
  }
  const tRow = (x) => `<li><a href="#tellings/${x.id}"><b>${esc(x.title)}</b><small>${esc(x.pretty)}. ${x.tellings.length} tellings</small></a></li>`;
  function openTellings() {
    W.openPanel({ hash: '#tellings', title: 'One event, many tellings', html: `
      ${W.panelTop('One event, many tellings', 'The same day, from every side of it')}
      <p class="snapshot">Most arguments about the world are about what an event was, not whether it happened.</p>
      <p class="q-read">Each of these starts with what nobody disputes. Then the people involved tell it, including someone who had to live through it, and each telling is followed by what it leaves out.</p>
      <ul class="q-list">${data.tellings.map(tRow).join('')}</ul>` });
  }

  /* ---------- peoples the map leaves out ---------- */
  const names = (list) => list.map((c) => W.byId.get(c)).filter(Boolean).map((e) => `<a href="#${e.id}">${esc(e.flag)} ${esc(e.name)}</a>`).join(', ');
  const pins = (id) => data.peoples.map((p) => pin(p, p.id === id, p.name, () => { location.hash = `#peoples/${p.id}`; }));
  function openPeople(id) {
    const p = data.peoples.find((x) => x.id === id);
    if (!p) { openPeoples(); return; }
    politics();
    const next = data.peoples[(data.peoples.indexOf(p) + 1) % data.peoples.length];
    W.openPanel({ hash: `#peoples/${id}`, title: p.name, html: `
      <p class="crumb"><a href="#peoples">Peoples the map leaves out</a></p>
      ${W.panelTop(p.name, p.own ? `They call themselves: ${esc(p.own)}` : esc(p.also))}
      <p class="snapshot">${esc(p.text)}</p>
      <dl class="ppl-facts"><div><dt>How many</dt><dd>${esc(p.number)}</dd></div><div><dt>Language</dt><dd>${esc(p.language)}</dd></div><div><dt>Where</dt><dd>${names(p.countries)}</dd></div></dl>
      ${W.section('What is happening now', `<p class="q-read">${esc(p.now)}</p>`)}
      <p class="num-help">The marker shows one place in their homeland, not its borders. Numbers are estimates, and states often count these peoples low.</p>
      ${W.section('Sources', `<ol class="sources">${p.sources.map((s) => `<li>${srcLink(s)}</li>`).join('')}</ol>`)}
      <p class="sov-link"><a class="btn" href="#peoples/${next.id}">Next: ${esc(next.name)}</a></p>` });
    event = null;
    show(p.countries, []);
    W.setHtml('many', pins(id));
    ring(p);
    W.flyToPoint(p.at[0], p.at[1], 1.3);
  }
  const pRow = (p) => `<li><a href="#peoples/${p.id}"><b>${esc(p.name)}</b><small>${esc(p.number)}</small></a></li>`;
  function openPeoples() {
    politics();
    W.openPanel({ hash: '#peoples', title: 'Peoples the map leaves out', html: `
      ${W.panelTop('Peoples the map leaves out', `${data.peoples.length} of several thousand. Written ${esc(data.pretty)}`)}
      <p class="snapshot">This globe is drawn in states. There are about 200 of those and about 7,000 living languages.</p>
      <p class="q-read">These nations and peoples are older than the borders that cross them. Some want a country, some want their land or their language in school, and some want to be left alone. Languages counted by <a href="https://www.ethnologue.com/insights/how-many-languages" target="_blank" rel="noopener">Ethnologue</a>.</p>
      <ul class="q-list">${data.peoples.map(pRow).join('')}</ul>` });
    event = null;
    W.setHtml('many', pins());
  }

  /* ---------- on a country's page ---------- */
  W.ext.profileSections.push((d) => {
    const list = data && data.tellings.filter((t) => t.countries.includes(d.id) || t.tellings.some((v) => v.country === d.id));
    return list && list.length ? `<section><h2>One event, many tellings</h2><ul class="q-list">${list.slice(0, 4).map(tRow).join('')}</ul></section>` : '';
  });
  W.ext.profileSections.push((d) => {
    const list = data && data.peoples.filter((p) => p.countries.includes(d.id));
    return list && list.length ? `<section><h2>Peoples the map leaves out</h2><ul class="q-list">${list.map(pRow).join('')}</ul></section>` : '';
  });

  /* ---------- on the front page: a different door each day ---------- */
  function renderHome() {
    const el = $('#home-many');
    if (!el || !data) return;
    const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5), t = data.tellings[day % data.tellings.length], p = data.peoples[day % data.peoples.length];
    el.innerHTML = `<h2 class="intro-h">See it another way</h2><ul class="q-list">
      <li><a href="#tellings/${t.id}"><b>${esc(t.title)}</b><small>One event, told from ${t.tellings.length} places</small></a></li>
      <li><a href="#lives"><b>Wake up as someone else</b><small>One person picked at random from everyone alive</small></a></li>
      <li><a href="#time"><b>What year is it?</b><small>${esc(window.WPMClock ? window.WPMClock.line() : 'It depends where you ask')}</small></a></li>
      <li><a href="#peoples/${p.id}"><b>${esc(p.name)}</b><small>A people the map leaves out. ${esc(p.number)}</small></a></li></ul>
      <p class="more-link"><a href="#tellings">All ${data.tellings.length} events</a> <a href="#peoples">All ${data.peoples.length} peoples</a></p>`;
  }

  let ready = null;
  const load = () => { ready = ready || fetch('data/many.json').then((r) => r.json()).then((d) => { data = d; }).catch(() => { ready = null; }); return ready; };
  window.WPMMany = { load, get data() { return data; } };
  W.ext.routes.push((h) => {
    const m = h.match(/^(tellings|peoples)(?:\/([a-z0-9-]+))?$/);
    if (!m) return false;
    load().then(() => {
      if (!data) return;
      if (m[1] === 'tellings') { if (m[2]) openTelling(m[2]); else openTellings(); } else if (m[2]) openPeople(m[2]); else openPeoples();
    });
    return true;
  });
  W.on('ready', async () => {
    await load();
    if (!data) return;
    renderHome();
    const go = (h) => () => { location.hash = h; };
    W.addSearch([{ label: 'One event, many tellings', icon: '👥', kind: 'See it another way', rank: 0.5, go: go('#tellings') },
      { label: 'Peoples the map leaves out', icon: '🪶', kind: 'See it another way', rank: 0.5, go: go('#peoples') },
      ...data.tellings.map((t) => ({ label: t.title, icon: '👥', kind: 'One event, many tellings', rank: 0.45, go: go(`#tellings/${t.id}`) })),
      ...data.peoples.map((p) => ({ label: p.name, icon: '🪶', kind: 'People', rank: 0.3, aka: [], go: go(`#peoples/${p.id}`) }))]);
    W.rerenderProfile();
  });
})();
