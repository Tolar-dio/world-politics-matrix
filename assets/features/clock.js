/* Where everyone is in their day, what year it is depending on who you ask, and a life picked at random from everyone alive. */
(() => {
  'use strict';
  const W = window.WPM;
  const { esc } = W;
  const $ = (s, r = document) => r.querySelector(s);
  const KEY = 'wpm-lives';
  const zones = () => (window.WPMMany && window.WPMMany.data ? window.WPMMany.data.zones : {});
  const people = () => W.index.entities.filter((e) => e.pop && zones()[e.id]);
  const big = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} billion` : m >= 1 ? `${Math.round(m)} million` : `${Math.round(m * 1000)},000`);

  const fmts = new Map();
  function local(zone, now) {
    if (!fmts.has(zone)) fmts.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
    const p = Object.fromEntries(fmts.get(zone).formatToParts(now).map((x) => [x.type, x.value]));
    return { day: p.weekday, h: +p.hour + +p.minute / 60, text: `${p.hour}:${p.minute}` };
  }

  /* ---------- the sun ---------- */
  // Height of the sun in degrees, good to about a degree: enough to tell day from night.
  function sun(lat, lng, now) {
    const r = Math.PI / 180, n = now / 864e5 + 2440587.5 - 2451545;
    const g = (357.528 + 0.9856003 * n) * r, L = 280.46 + 0.9856474 * n;
    const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, eps = 23.439 * r;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lam)), ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
    const ha = ((280.46062 + 360.98564737 * n + lng) * r) - ra;
    return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) / r;
  }

  let night = false, one = null;
  W.ext.colorOverrides.push((e, col) => {
    if (W.state.mode !== 'politics' || !col || col[0] !== '#') return null;
    if (one) return e.id === one ? '#C79A3B' : W.mix(col, W.isDark() ? '#172027' : '#F6F7F7', 0.8);
    if (!night) return null;
    const s = sun(e.lat, e.lng, Date.now());
    return s > 0 ? '#E3B44F' : s > -12 ? '#8C6F86' : '#26344F';
  });
  const paint = () => { document.body.classList.toggle('path-on', night || !!one); W.refreshPolygons(); };
  const clear = () => { if (night || one) { night = false; one = null; paint(); } };
  W.on('panel', clear); W.on('close', clear); W.on('select', clear); W.on('mode', (m) => { if (m === 'conflict') clear(); });
  const politics = () => { if (W.state.mode !== 'politics') W.setMode('politics', { keepPanel: true }); };

  /* ---------- what year is it ---------- */
  const CALS = [
    { ca: 'islamic-umalqura', id: 'SAU', name: 'Islamic', note: 'Counted from Muhammad\'s move to Medina. A year of twelve moons, so it slips about 11 days a year against the sun. The date can differ by a day from country to country.' },
    { ca: 'ethiopic', id: 'ETH', name: 'Ethiopian', note: 'Thirteen months, and seven or eight years behind most of the world. Everyday life runs on it.' },
    { ca: 'persian', id: 'IRN', name: 'Solar Hijri', note: 'Official in Iran. The year turns at the spring equinox, to the second. Afghanistan used it until the Taliban replaced it in 2022.' },
    { ca: 'buddhist', id: 'THA', name: 'Buddhist', note: 'Counted from the death of the Buddha. Official in Thailand, on banknotes and ID cards alike.' },
    { ca: 'hebrew', id: 'ISR', name: 'Hebrew', note: 'Counted from the creation of the world. It sets the holidays in Israel and for Jews everywhere.' },
    { ca: 'japanese', id: 'JPN', name: 'Japanese era', note: 'The count starts again with each emperor. This era is called Reiwa, beautiful harmony.', era: true },
    { ca: 'roc', id: 'TWN', name: 'Minguo', note: 'Counted from the founding of the Republic of China in 1912. Still on forms and milk cartons in Taiwan.' },
    { ca: 'chinese', id: 'CHN', name: 'Chinese lunar', note: 'Names its years in a cycle of 60. It sets the date of the largest yearly movement of people on Earth, the new year holiday.', cycle: true },
    { ca: 'indian', id: 'IND', name: 'Indian national', note: 'Printed beside the common date in India\'s government gazette. Few people use it day to day.' },
    { ca: 'coptic', id: 'EGY', name: 'Coptic', note: 'Counted from the accession of Diocletian, who killed so many Christians that it is called the Era of the Martyrs.' },
  ];
  // Two calendars browsers don't know. Only the year is given, because the month lengths vary.
  const after = (y, m, d) => { const n = new Date(); return n >= new Date(n.getFullYear(), m - 1, d) ? y + 1 : y; };
  const BYHAND = [
    { id: 'NPL', name: 'Bikram Sambat', year: () => after(new Date().getFullYear() + 56, 4, 14), note: 'Nepal\'s official calendar, 56 to 57 years ahead. The year turns in mid-April.' },
    { id: 'MAR', name: 'Amazigh', year: () => after(new Date().getFullYear() + 949, 1, 14), note: 'Counted from about 950 BC, when a Libyan took the throne of Egypt. Its new year, Yennayer, is now a public holiday in Morocco and Algeria.' },
  ];
  function calDate(c, now) {
    try {
      const f = new Intl.DateTimeFormat(`en-u-ca-${c.ca}`, { timeZone: zones()[c.id] || 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
      if (!f.resolvedOptions().calendar.startsWith(c.ca.split('-')[0])) return null;
      const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
      const year = c.cycle ? (p.yearName || p.relatedYear) : p.year;
      return year ? { year: c.era ? `${p.era} ${year}` : year, date: `${p.day} ${p.month}` } : null;
    } catch (_) { return null; }
  }
  const yearIn = (id) => { const c = CALS.find((x) => x.id === id), d = c && calDate(c, new Date()); return d ? d.year : null; };
  function line() {
    const a = yearIn('ETH'), b = yearIn('SAU'), c = yearIn('THA');
    return a && b && c ? `${a} in Addis Ababa, ${b} in Mecca, ${c} in Bangkok` : 'It depends where you ask';
  }

  const PARTS = [['Asleep, mostly', (h) => h >= 23 || h < 6], ['Waking up', (h) => h >= 6 && h < 8], ['In the middle of the day', (h) => h >= 8 && h < 17], ['Evening', (h) => h >= 17 && h < 23]];
  let tick = null;
  function timeBody() {
    const now = new Date(), all = people().map((e) => ({ e, t: local(zones()[e.id], now) }));
    const days = new Map();
    for (const x of all) if (x.e.kind === 'country') days.set(x.t.day, (days.get(x.t.day) || 0) + 1);
    const lightPop = all.filter((x) => sun(x.e.lat, x.e.lng, now) > 0).reduce((s, x) => s + x.e.pop, 0), total = all.reduce((s, x) => s + x.e.pop, 0);
    const dayLine = [...days.entries()].sort((a, b) => b[1] - a[1]).map(([d, n]) => `${d} in ${n}`).join(' and ');
    return `<p class="snapshot">It is ${esc(dayLine)} countries. Roughly ${big(lightPop)} people are in daylight and ${big(total - lightPop)} in the dark.</p>
      <ul class="day-parts">${PARTS.map(([name, test]) => {
        const l = all.filter((x) => test(x.t.h)).sort((a, b) => b.e.pop - a.e.pop), n = l.reduce((s, x) => s + x.e.pop, 0);
        return `<li><b>${name}</b><span>${n ? big(n) : 'Hardly anyone'}</span><i style="width:${Math.max(1, Math.round((n / total) * 100))}%"></i>${l.length ? `<small>${l.slice(0, 4).map((x) => `<a href="#${x.e.id}">${esc(x.e.flag)} ${esc(x.e.name)}</a> ${x.t.text}`).join(', ')}</small>` : ''}</li>`;
      }).join('')}</ul>
      <p class="num-help">Each country is counted on the clock of its most populous zone and the sun at its centre, so Russia, Brazil and the United States are simplified.</p>`;
  }
  function openTime() {
    politics();
    const now = new Date();
    const rows = CALS.map((c) => ({ ...c, d: calDate(c, now) })).filter((c) => c.d).map((c) => ({ id: c.id, year: c.d.year, date: c.d.date, name: c.name, note: c.note }))
      .concat(BYHAND.map((c) => ({ id: c.id, year: String(c.year()), date: '', name: c.name, note: c.note })));
    W.openPanel({ hash: '#time', title: 'What year is it?', html: `
      ${W.panelTop('What year is it?', 'It depends who you ask')}
      <section><h2>Right now</h2><div id="time-now">${timeBody()}</div></section>
      <section><h2>The same day in ${rows.length} calendars</h2><p class="num-help">The year most of the world writes on its letters was fixed in the sixth century by a monk working out the birth of Christ, probably a few years wrong.</p>
      <ul class="cals">${rows.map((c) => { const e = W.byId.get(c.id); return `<li><p class="cal-year">${esc(c.year)}</p><div><b>${esc(c.name)}${c.date ? `<span>, ${esc(c.date)}</span>` : ''}</b><p>${esc(c.note)}</p><a href="#${e.id}">${esc(e.flag)} ${esc(e.name)}</a></div></li>`; }).join('')}</ul></section>` });
    night = true; one = null; paint();
    clearInterval(tick);
    tick = setInterval(() => { const el = $('#time-now'); if (!el || !night) { clearInterval(tick); return; } el.innerHTML = timeBody(); paint(); }, 60000);
  }

  /* ---------- a life at random ---------- */
  let ind = null;
  const loadInd = async () => { if (!ind) { const x = await fetch('data/indicators.json').then((r) => r.json()).catch(() => null); ind = new Map(((x && x.indicators) || []).map((i) => [i.id, i.values])); } return ind; };
  const val = (k, id) => { const v = ind && ind.get(k); return v && v[id] ? v[id][0] : null; };
  const roll = (pc) => Math.random() * 100 < pc;
  function draw() {
    const all = people();
    let x = Math.random() * all.reduce((s, e) => s + e.pop, 0);
    for (const e of all) { x -= e.pop; if (x <= 0) return e; }
    return all[0];
  }
  function person(e) {
    const g = (k) => val(k, e.id), t = local(zones()[e.id], new Date());
    return { e, t, city: g('urban') == null ? null : roll(g('urban')), net: g('internet') == null ? null : roll(g('internet')), poor: g('poverty') == null ? null : roll(g('poverty')), young: Math.random() < 0.5 };
  }
  const book = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
  function note(e) { const b = book(); b.n = (b.n || 0) + 1; b.r = b.r || {}; b.r[e.group || e.region] = (b.r[e.group || e.region] || 0) + 1; try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (_) { /* storage unavailable */ } }
  const money = (n) => `$${n < 10 ? n.toFixed(2) : Math.round(n)}`;
  const inHundred = (n) => (n < 1 ? 'fewer than 1 in 100' : n > 99 ? 'nearly everyone' : `${Math.round(n)} in 100`);
  const say = (h) => (h < 5 ? 'the middle of the night' : h < 8 ? 'early morning' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night');

  async function openLife() {
    await Promise.all([loadInd(), window.WPMMany.load()]);
    politics();
    const e = draw(), p = person(e), g = (k) => val(k, e.id);
    const d = await fetch(`data/countries/${e.id}.json`).then((r) => r.json()).catch(() => ({}));
    const pp = d.people, pick = (l) => l[Math.floor(Math.random() * l.length)];
    note(e);
    const total = people().reduce((s, x) => s + x.pop, 0), share = total / e.pop, b = book();
    const dem = g('democracy'), rows = [];
    if (p.city != null) rows.push([p.city ? 'You live in a city' : 'You live in the countryside', `So do ${inHundred(p.city ? g('urban') : 100 - g('urban'))} people there`]);
    if (g('median_age')) rows.push([`You are ${p.young ? 'under' : 'over'} ${Math.round(g('median_age'))}`, 'Half the country is']);
    if (p.poor != null) rows.push([p.poor ? 'You live on less than $3 a day' : 'You live on more than $3 a day', `${g('poverty') < 1 ? 'Fewer than 1 in 100' : `${Math.round(g('poverty'))} in 100`} are below that line${g('income') ? `. The person in the middle has ${money(g('income'))} a day` : ''}`]);
    if (p.net != null) rows.push([p.net ? 'You are online' : 'You have never really used the internet', `${inHundred(g('internet'))[0].toUpperCase()}${inHundred(g('internet')).slice(1)} ${g('internet') > 99 ? 'is' : 'are'} online`]);
    if (dem != null) rows.push([dem < 0.3 ? 'You can\'t vote your rulers out' : dem < 0.5 ? 'You vote, and the vote is tilted' : dem < 0.7 ? 'You vote, and it mostly counts' : 'You can vote your rulers out', `Electoral democracy score ${dem.toFixed(2)} of 1`]);
    if (g('life_exp')) rows.push([`A baby born today can expect ${Math.round(g('life_exp'))} years`, 'At today\'s death rates']);
    W.openPanel({ hash: '#lives', title: 'Wake up as someone else', html: `
      ${W.panelTop(`You wake up in ${e.name}`, `${esc(e.flag)} It is ${p.t.text} on ${p.t.day}, ${say(p.t.h)}`)}
      <p class="snapshot">Of everyone alive, ${share < 1.5 ? 'most are' : `one in ${share < 20 ? share.toFixed(0) : Math.round(share).toLocaleString('en')} is`} here with you.</p>
      <p class="life-go"><button type="button" class="btn" data-life>Wake up again</button><button type="button" class="pbtn" data-ten>Live ten lives at once</button></p>
      ${rows.length ? `<ul class="life">${rows.map(([a, c]) => `<li><b>${esc(a)}</b><small>${esc(c)}</small></li>`).join('')}</ul>` : ''}
      ${pp ? W.section('Your day', `<ul class="life"><li><b>On your plate, perhaps</b><small>${pick(pp.eat)}</small></li><li><b>In your ears</b><small>${pick(pp.listen)}</small></li><li><b>Your neighbours are arguing about</b><small>${pick(pp.argue)}</small></li>${pp.say ? `<li><b lang="${esc(pp.say.lang)}">${esc(pp.say.phrases[0][0])}</b><small>${esc(pp.say.phrases[0][1])}, in ${esc(pp.say.name)}</small></li>` : ''}</ul>`) : ''}
      <p class="sov-link"><a class="btn" href="#${e.id}">Read about ${esc(e.name)}</a></p>
      ${b.n > 1 ? `<p class="num-help">You have lived ${b.n} lives here: ${Object.entries(b.r).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${n} in ${k === 'Americas' ? 'the Americas' : k}`).join(', ')}.</p>` : ''}
      <p class="num-help">The country is drawn by population and each line by that country's real shares, one at a time. Real lives don't work that way: the poorest are also likelier to be rural and offline. Figures from the World Bank, UN and V-Dem through Our World in Data. No real person is described.</p>` });
    night = false; one = e.id; paint();
    W.flyToPoint(e.lat, e.lng, e.area > 3e6 ? 1.8 : 1.2);
  }

  async function openTen() {
    await Promise.all([loadInd(), window.WPMMany.load()]);
    const ten = Array.from({ length: 10 }, () => person(draw())).sort((a, b) => a.t.h - b.t.h);
    W.openPanel({ hash: '#lives', title: 'Ten lives at once', html: `
      ${W.panelTop('Ten lives at once', 'Ten people picked at random from everyone alive, by the time on their clocks')}
      <p class="life-go"><button type="button" class="btn" data-ten>Another ten</button><button type="button" class="pbtn" data-life>Wake up as one person</button></p>
      <ul class="ten">${ten.map((p) => `<li><span>${p.t.text}</span><div><a href="#${p.e.id}">${esc(p.e.flag)} ${esc(p.e.name)}</a><small>${[p.city == null ? '' : p.city ? 'City' : 'Countryside', val('median_age', p.e.id) ? `${p.young ? 'under' : 'over'} ${Math.round(val('median_age', p.e.id))}` : '', p.net == null ? '' : p.net ? 'online' : 'offline', p.poor ? 'on under $3 a day' : ''].filter(Boolean).join(', ')}</small></div></li>`).join('')}</ul>
      <p class="num-help">${ten.filter((p) => p.e.region === 'Asia').length} of these ten live in Asia. Over many draws it comes to about six.</p>` });
  }
  document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-life]')) openLife(); else if (ev.target.closest('[data-ten]')) openTen();
  });

  window.WPMClock = { line, sun, calDate, CALS };
  W.ext.routes.push((h) => {
    if (h !== 'time' && h !== 'lives') return false;
    window.WPMMany.load().then(() => (h === 'time' ? openTime() : openLife()));
    return true;
  });
  W.on('ready', () => {
    const go = (h) => () => { location.hash = h; };
    W.addSearch([{ label: 'What year is it? Calendars and clocks', icon: '🕰️', kind: 'See it another way', rank: 0.5, go: go('#time') },
      { label: 'Wake up as someone else', icon: '🎲', kind: 'See it another way', rank: 0.5, go: go('#lives') }]);
  });
})();
