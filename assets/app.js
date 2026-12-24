/* World Politics Matrix: globe, search, lenses and country profiles. */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobileMQ = matchMedia('(max-width: 899px)');
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z]/g, '');

  /* ---------- lenses ---------- */
  const TERRITORY_COLOR = () => cssVar('--land');
  const LENSES = {
    system: {
      title: 'System of government',
      key: (e) => e.system,
      items: [
        ['presidential', 'Presidential republic', '#E3A86B'],
        ['semi-presidential', 'Semi-presidential republic', '#E8C76A'],
        ['parliamentary', 'Parliamentary republic', '#8FB98B'],
        ['const-monarchy', 'Constitutional monarchy', '#B7A3CF'],
        ['exec-monarchy', 'Ruling monarchy', '#C77D8E'],
        ['one-party', 'One-party state', '#C9574A'],
        ['military', 'Military-led government', '#8A7B66'],
        ['religious', 'Clerical rule', '#4F8A8B'],
        ['contested', 'Divided or contested authority', '#A3A6A8'],
      ],
      none: ['Not classified yet', '#E4DED0'],
    },
    story: {
      title: 'What is driving each country',
      key: (e) => e.story,
      items: [
        ['war', 'War or armed conflict', '#B9473C'],
        ['election', 'Election or handover of power', '#E0B84F'],
        ['unrest', 'Protest, crackdown or political crisis', '#E08A4F'],
        ['shock', 'Economic or outside shock', '#9C8DB8'],
        ['steady', 'Steadier than most', '#A9BFA0'],
      ],
      none: ['Not tagged', '#E4DED0'],
    },
    tenure: {
      title: 'How long the leader has held power',
      key: (e) => e.tenure,
      items: [
        ['new', '', '#F2E3B6'],
        ['y1-3', '', '#E7BE72'],
        ['y4-10', '', '#D28C4B'],
        ['y11-20', '', '#A5533A'],
        ['y20plus', '', '#6B2D38'],
        ['collective', 'Collective leadership', '#AEB7BC'],
      ],
      none: ['Not recorded', '#E4DED0'],
    },
  };
  // The year comes from the data build, and the steps in the tenure key count back from it
  // (scripts/build.py uses the same ones), so nothing needs editing on 1 January.
  let YEAR = new Date().getFullYear();
  function setYear(y) {
    YEAR = y;
    const label = {
      new: `Took power in ${y - 1} or ${y}`, 'y1-3': `Took power ${y - 4} to ${y - 2}`, 'y4-10': `Took power ${y - 10} to ${y - 5}`,
      'y11-20': `Took power ${y - 20} to ${y - 11}`, y20plus: `Took power before ${y - 20}`,
    };
    for (const item of LENSES.tenure.items) if (label[item[0]]) item[1] = label[item[0]];
  }

  const state = {
    lens: 'system',
    selected: null,
    hovered: null,
    pointer: { x: 0, y: 0 },
    details: new Map(),
    sheet: 'peek',
    mode: 'politics',          // 'politics' | 'conflict'
    layers: { zones: true, lines: true, battles: true, bases: true },
    majorOnly: false,
    hoverMil: null,            // {type: 'conflict'|'battle'|'base', id}
    focus: null,               // selected military object {type, id}
    conflictDetails: new Map(),
  };

  let index, byId, features, world, lensColor;

  /* ---------- extension points: feature scripts in assets/features/ plug in here ---------- */
  const ext = {
    profileSections: [],   // (detail, entity) => html, rendered before Sources
    afterProfile: [],      // (detail, entity) => void, after the profile is in the DOM
    colorOverrides: [],    // (entity, baseColour) => colour | null, applied in order
    arcs: new Map(),       // source -> arcs [{startLat, startLng, endLat, endLng, color, label}]
    rings: new Map(),      // source -> rings [{lat, lng, maxR, speed, color}]
    html: new Map(),       // source -> html markers [{lat, lng, render(d) => element}]
    routes: [],            // (hash) => true if handled
    battleFilter: null,    // (battle) => bool, used by the time machine
    lineSource: null,      // () => [{name, points, conflict}] | null, used by the time machine
    listeners: {},         // event -> [fn]
  };
  const emit = (evt, ...args) => (ext.listeners[evt] || []).forEach((fn) => { try { fn(...args); } catch (err) { console.error(err); } });
  let mil = { conflicts: [], battles: [], bases: [] };
  let news = { items: [], upcoming: [] };
  let conflictById = new Map(), battleById = new Map(), baseById = new Map();
  let zoneFeatures = [];

  /* ---------- colour helpers ---------- */
  function mix(hex, toHex, amt) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(toHex.slice(1), 16);
    const ch = (sh) => Math.round(((a >> sh) & 255) * (1 - amt) + ((b >> sh) & 255) * amt);
    return '#' + ((1 << 24) + (ch(16) << 16) + (ch(8) << 8) + ch(0)).toString(16).slice(1);
  }

  function buildLensColor() {
    const map = new Map();
    for (const [lensName, lens] of Object.entries(LENSES)) {
      const m = new Map(lens.items.map(([k, , c]) => [k, c]));
      map.set(lensName, m);
    }
    return (entity) => {
      if (!entity) return TERRITORY_COLOR();
      if (entity.kind === 'territory') return TERRITORY_COLOR();
      const lens = LENSES[state.lens];
      if (lens.color) return lens.color(entity) || lens.none[1];
      const k = lens.key(entity);
      return (k && map.get(state.lens).get(k)) || lens.none[1];
    };
  }

  function lensLabel(entity) {
    if (!entity) return '';
    if (entity.kind === 'territory') return 'Territory or dependency';
    const lens = LENSES[state.lens];
    if (lens.label) return lens.label(entity);
    const k = lens.key(entity);
    const item = lens.items.find(([key]) => key === k);
    return item ? item[1] : lens.none[0];
  }

  /* ---------- globe ---------- */
  function oceanTexture() {
    const c = document.createElement('canvas');
    c.width = 2048; c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = cssVar('--ocean');
    g.fillRect(0, 0, c.width, c.height);
    const y = (lat) => ((90 - lat) / 180) * c.height;
    const x = (lng) => ((lng + 180) / 360) * c.width;
    g.strokeStyle = 'rgba(255,255,255,0.10)';
    g.lineWidth = 1.4;
    for (let lng = -180; lng <= 180; lng += 15) { g.beginPath(); g.moveTo(x(lng), 0); g.lineTo(x(lng), c.height); g.stroke(); }
    for (let lat = -75; lat <= 75; lat += 15) { g.beginPath(); g.moveTo(0, y(lat)); g.lineTo(c.width, y(lat)); g.stroke(); }
    g.setLineDash([10, 8]);
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    for (const lat of [23.44, -23.44, 66.56, -66.56]) { g.beginPath(); g.moveTo(0, y(lat)); g.lineTo(c.width, y(lat)); g.stroke(); }
    g.setLineDash([]);
    g.strokeStyle = 'rgba(232,199,106,0.55)';
    g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(0, y(0)); g.lineTo(c.width, y(0)); g.stroke();
    return c.toDataURL('image/png');
  }

  function isDark() {
    const forced = document.documentElement.dataset.theme;
    return forced ? forced === 'dark' : darkMQ.matches;
  }

  const WAR_FILL = { 3: '#B9473C', 2: '#E08A4F', 1: '#E8C76A' };
  const WAR_TINT = { 3: '#E7B4A8', 2: '#EDCBA6', 1: '#EEE0B4' };
  const WAR_TINT_DARK = { 3: '#7A3A33', 2: '#7A5236', 1: '#6E6338' };
  const ZONE_FILL = { high: 'rgba(170,52,40,0.5)', medium: 'rgba(214,118,52,0.5)', low: 'rgba(214,170,60,0.5)' };
  const ZONE_EDGE = { high: 'rgba(120,30,24,0.85)', medium: 'rgba(150,72,28,0.8)', low: 'rgba(140,110,30,0.8)' };

  function capColor(f) {
    if (f.properties.zone) {
      const z = f.properties;
      const hot = (state.hoverMil && state.hoverMil.type === 'conflict' && state.hoverMil.id === z.conflict)
        || (state.focus && state.focus.type === 'conflict' && state.focus.id === z.conflict);
      // In focus: stronger than its neighbours, but the map underneath stays readable.
      if (hot) return ZONE_FILL[z.intensity].replace(/[\d.]+\)$/, z.strike ? '0.36)' : '0.62)');
      const fc = focusConflict();
      if (fc && z.conflict !== fc) return ZONE_FILL[z.intensity].replace(/[\d.]+\)$/, '0.1)');
      // Strike campaigns cover wide target areas, not front lines: draw them as a light wash.
      return z.strike ? ZONE_FILL[z.intensity].replace(/[\d.]+\)$/, '0.26)') : ZONE_FILL[z.intensity];
    }
    const id = f.properties.id;
    const e = id && byId.get(id);
    if (id && id === state.selected) return isDark() ? '#F3EBDA' : '#1F2A33';
    let base = state.mode === 'conflict' ? warColor(e) : lensColor(e);
    for (const fn of ext.colorOverrides) { const c = e && fn(e, base); if (c) base = c; }
    if (id && id === state.hovered) return mix(base, '#1F2A33', 0.18);
    return base;
  }

  function warColor(e) {
    if (!e || e.kind === 'territory' || !e.war) return cssVar('--quiet');
    return (isDark() ? WAR_TINT_DARK : WAR_TINT)[e.war] || cssVar('--quiet');
  }

  function altitude(f) {
    if (f.properties.zone) return 0.011 + f.properties.order * 0.0004;
    const id = f.properties.id;
    if (!id) return 0.004;
    if (id === state.selected) return 0.045;
    if (id === state.hovered && state.mode === 'politics') return 0.02;
    return 0.008;
  }

  function refreshPolygons() {
    if (!world) return;
    world.polygonCapColor(capColor).polygonAltitude(altitude).polygonSideColor(world.polygonSideColor());
    // Walk the markers globe.gl holds, not the DOM: new markers aren't attached until the next frame.
    markerEls.forEach((el) => {
      if (!el.classList.contains('micro')) return;
      const e = byId.get(el.dataset.id);
      el.style.background = state.mode === 'conflict' ? warColor(e) : lensColor(e);
      el.classList.toggle('is-selected', el.dataset.id === state.selected);
    });
    const fc = focusConflict();
    markerEls.forEach((el) => {
      if (!el.classList.contains('mk')) return;
      el.classList.toggle('is-selected', !!state.focus && state.focus.type === el.dataset.type && state.focus.id === el.dataset.id);
      el.classList.toggle('dim', !!fc && el.dataset.conflict !== fc);
    });
    world.pathColor(lineColor);
  }

  // The conflict in focus, if any: a conflict, or the conflict a focused battle belongs to.
  function focusConflict() {
    const f = state.focus;
    if (!f) return null;
    if (f.type === 'conflict') return f.id;
    if (f.type === 'battle') { const b = battleById.get(f.id); return b ? b.conflict : null; }
    return null;
  }

  function lineColor(p) {
    const fc = focusConflict();
    if (fc && p.conflict !== fc) return isDark() ? 'rgba(255,225,200,0.25)' : 'rgba(90,20,14,0.22)';
    return isDark() ? '#FFE9CF' : '#1F2A33';
  }

  function applyTheme() {
    if (!world) return;
    world
      .globeImageUrl(oceanTexture())
      .atmosphereColor(isDark() ? '#4f7690' : '#ffffff')
      .polygonSideColor((f) => (f.properties.zone ? 'rgba(0,0,0,0)' : f.properties.id && f.properties.id === state.selected ? cssVar('--brass') : (isDark() ? 'rgba(10,16,20,0.55)' : 'rgba(31,42,51,0.28)')))
      .polygonStrokeColor((f) => (f.properties.zone ? ZONE_EDGE[f.properties.intensity] : isDark() ? 'rgba(10,16,20,0.7)' : 'rgba(31,42,51,0.42)'));
    refreshPolygons();
    drawMeridian();
  }

  function initGlobe(el) {
    world = new Globe(el, { rendererConfig: { antialias: true, alpha: true }, animateIn: !reduceMotion })
      .backgroundColor('rgba(0,0,0,0)')
      .showAtmosphere(true)
      .atmosphereAltitude(0.13)
      .polygonsData(currentFeatures())
      .polygonCapCurvatureResolution(3)
      .showPointerCursor((type, d) => type !== 'polygon' || state.mode === 'politics' || !!(d && d.properties && d.properties.zone))
      .polygonsTransitionDuration(reduceMotion ? 0 : 260)
      .polygonLabel(() => '')
      .onPolygonHover((f) => {
        if (f && f.properties.zone) { setHover(null); setHoverMil({ type: 'conflict', id: f.properties.conflict, zone: f.properties.name }); }
        else { setHoverMil(null); setHover(f && f.properties.id); }
      })
      .onPolygonClick((f) => {
        if (!f) return;
        if (markerClaimed()) return;
        if (f.properties.zone) openConflict(f.properties.conflict, { fromGlobe: true });
        // Country pages belong to Politics mode; in Conflicts a miss near a marker does nothing.
        else if (f.properties.id && state.mode === 'politics') select(f.properties.id);
      })
      .htmlElementsData(htmlData())
      .htmlLat('lat').htmlLng('lng').htmlAltitude((d) => (d.__type === 'micro' ? 0.012 : 0.02))
      .htmlElement(markerFor)
      .pathsData([])
      .pathPoints('points').pathPointLat((p) => p[0]).pathPointLng((p) => p[1])
      .pathColor(lineColor)
      .pathStroke(4)
      .pathPointAlt(0.016)
      .pathDashLength(reduceMotion ? 1 : 0.035).pathDashGap(reduceMotion ? 0 : 0.012)
      .pathDashAnimateTime(reduceMotion ? 0 : 14000)
      .pathTransitionDuration(0)
      .onPathHover((p) => setHoverMil(p ? { type: 'conflict', id: p.conflict, line: p.name } : null))
      .onPathClick((p) => p && !markerClaimed() && openConflict(p.conflict, { fromGlobe: true }))
      .arcsData([])
      .arcStartLat('startLat').arcStartLng('startLng').arcEndLat('endLat').arcEndLng('endLng')
      .arcColor((d) => d.color || '#C8962E')
      .arcStroke((d) => d.stroke || 0.6)
      .arcAltitudeAutoScale((d) => d.scale || 0.4)
      .arcDashLength((d) => (reduceMotion ? 1 : d.dash || 0.5)).arcDashGap((d) => (reduceMotion ? 0 : d.gap ?? 0.2))
      .arcDashAnimateTime((d) => (reduceMotion ? 0 : d.animate ?? 2600))
      .arcsTransitionDuration(0)
      .arcLabel((d) => (d.label ? `<div class="arc-tip">${esc(d.label)}</div>` : ''))
      .onArcClick((d) => { if (d && d.onClick) d.onClick(d); })
      .ringsData([])
      .ringColor((d) => (t) => (d.rgb ? `rgba(${d.rgb},${Math.max(0, 0.7 * (1 - t))})` : `rgba(185,71,60,${Math.max(0, 0.55 * (1 - t))})`))
      .ringMaxRadius('maxR').ringPropagationSpeed('speed').ringRepeatPeriod(2200).ringAltitude(0.0125)
      .htmlElementVisibilityModifier((elem, visible) => { elem.style.visibility = visible ? 'visible' : 'hidden'; })
      .onZoom(() => scheduleMeridian());

    // Brighter, flatter light so the atlas colours read true.
    const lights = world.lights();
    lights.forEach((l) => {
      if (l.type === 'AmbientLight') l.intensity = Math.PI * 0.95;
      if (l.type === 'DirectionalLight') l.intensity = Math.PI * 0.55;
    });

    const controls = world.controls();
    controls.autoRotate = !reduceMotion;
    controls.autoRotateSpeed = 0.35;
    controls.minDistance = 106;
    controls.maxDistance = 900;
    controls.addEventListener('start', () => { controls.autoRotate = false; });
    initZoom();
    initMarkerPicking();

    world.controls().addEventListener('change', () => emit('camera'));
    sizeGlobe();
    applyTheme();
    const startAlt = mobileMQ.matches ? 3.0 : 2.3;
    world.pointOfView({ lat: 18, lng: 12, altitude: startAlt + (reduceMotion ? 0 : 1.2) }, 0);
    world.onGlobeReady(() => {
      $('#loading').hidden = true;
      if (!reduceMotion && !state.selected) world.pointOfView({ altitude: startAlt }, 1800);
    });
  }

  function sizeGlobe() {
    if (!world) return;
    const el = $('#globe');
    world.width(el.clientWidth).height(el.clientHeight);
    scheduleMeridian();
  }

  const markerEls = new Set();
  function htmlData() {
    markerEls.clear();
    const extra = [];
    for (const list of ext.html.values()) for (const d of list) extra.push({ ...d, __type: 'ext' });
    if (state.mode !== 'conflict') return index.entities.filter((e) => e.tiny && e.kind === 'country').map((e) => ({ ...e, __type: 'micro' })).concat(extra);
    const out = [];
    const keep = ext.battleFilter || (() => true);
    if (state.layers.battles) for (const b of mil.battles) if ((!state.majorOnly || b.tier === 'major') && keep(b)) out.push({ ...b, __type: 'battle' });
    if (state.layers.bases) for (const b of mil.bases) out.push({ ...b, __type: 'base' });
    return out.concat(extra);
  }

  const SWORDS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13M2.2 9.6l4.2 4.2M9.6 13.8l4.2-4.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/></svg>';

  const DIAMOND = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5L14.5 8 8 14.5 1.5 8z" fill="rgba(31,42,51,.35)" stroke="#F3D27A" stroke-width="2.2"/></svg>';

  function markerFor(d) {
    const el = d.__type === 'micro' ? microMarker(d) : d.__type === 'ext' ? d.render(d) : militaryMarker(d);
    markerEls.add(el);
    return el;
  }

  function militaryMarker(d) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.type = d.__type;
    b.dataset.id = d.id;
    b.dataset.conflict = d.conflict || '';
    if (d.__type === 'battle') {
      b.className = `mk mk-battle ${d.tier}`;
      b.innerHTML = SWORDS;
      b.setAttribute('aria-label', `${d.name}, ${d.start}`);
    } else {
      const choke = d.kind === 'chokepoint' || d.kind === 'contested-feature';
      b.className = `mk mk-base ${choke ? 'choke' : ''} ${d.tier}`;
      if (choke) b.innerHTML = DIAMOND;
      b.setAttribute('aria-label', d.name);
    }
    if (state.focus && state.focus.type === d.__type && state.focus.id === d.id) b.classList.add('is-selected');
    const fc = focusConflict();
    if (fc && d.conflict !== fc) b.classList.add('dim');
    b.addEventListener('mouseenter', () => setHoverMil({ type: d.__type, id: d.id }));
    b.addEventListener('mouseleave', () => setHoverMil(null));
    // The globe listens for presses on its whole container, so without this a click on a
    // marker also counts as a click on the zone or country underneath it.
    ['pointerdown', 'pointerup', 'pointermove'].forEach((type) => b.addEventListener(type, (ev) => ev.stopPropagation()));
    // Pointer and touch presses are resolved by pickMarker (nearest marker wins);
    // this handler only serves keyboard activation, which reports detail 0.
    b.addEventListener('click', (ev) => { ev.stopPropagation(); if (ev.detail === 0) openMarker(d.__type, d.id); });
    return b;
  }

  function microMarker(e) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'micro';
    b.dataset.id = e.id;
    b.setAttribute('aria-label', e.name);
    b.style.background = lensColor(e);
    b.addEventListener('mouseenter', () => setHover(e.id));
    b.addEventListener('mouseleave', () => setHover(null));
    b.addEventListener('click', (ev) => { ev.stopPropagation(); select(e.id); });
    return b;
  }

  /* ---------- meridian ring (the brass ring of a classroom globe) ---------- */
  let meridianQueued = false;
  function scheduleMeridian() {
    if (meridianQueued) return;
    meridianQueued = true;
    requestAnimationFrame(() => { meridianQueued = false; drawMeridian(); });
  }

  function drawMeridian() {
    const svg = $('#meridian');
    if (!world) return;
    const el = $('#globe');
    const w = el.clientWidth, h = el.clientHeight;
    const pov = world.pointOfView();
    const d = 1 + pov.altitude;
    const fov = (world.camera().fov * Math.PI) / 180;
    const r = ((h / 2) * (1 / Math.sqrt(d * d - 1))) / Math.tan(fov / 2);
    const [ox, oy] = world.globeOffset();
    const cx = w / 2 + ox, cy = h / 2 + oy;
    const ring = r + Math.max(9, r * 0.055);
    if (ring > Math.max(w, h) * 1.3) { svg.innerHTML = ''; return; }
    const brass = cssVar('--brass');
    const tilt = -23.44;
    const ticks = [];
    for (let deg = 0; deg < 360; deg += 5) {
      const long = deg % 30 === 0;
      const a = ((deg + tilt) * Math.PI) / 180;
      const r1 = ring + 2, r2 = ring + (long ? 9 : 5);
      ticks.push(`<line x1="${(cx + r1 * Math.cos(a)).toFixed(1)}" y1="${(cy + r1 * Math.sin(a)).toFixed(1)}" x2="${(cx + r2 * Math.cos(a)).toFixed(1)}" y2="${(cy + r2 * Math.sin(a)).toFixed(1)}" stroke-width="${long ? 1.4 : 0.9}"/>`);
    }
    const axis = ((tilt - 90) * Math.PI) / 180;
    const px = (sign) => (cx + sign * ring * Math.cos(axis)).toFixed(1);
    const py = (sign) => (cy + sign * ring * Math.sin(axis)).toFixed(1);
    svg.innerHTML = `
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${ring.toFixed(1)}" fill="none" stroke="${brass}" stroke-width="3.2" opacity="0.9"/>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(ring - 2.6).toFixed(1)}" fill="none" stroke="${brass}" stroke-width="0.8" opacity="0.5"/>
      <g stroke="${brass}" opacity="0.75">${ticks.join('')}</g>
      <circle cx="${px(1)}" cy="${py(1)}" r="4.2" fill="${brass}"/>
      <circle cx="${px(-1)}" cy="${py(-1)}" r="4.2" fill="${brass}"/>`;
  }

  /* ---------- hover tooltip ---------- */
  const tip = $('#tip');
  function setHover(id) {
    if (state.hovered === id) return;
    state.hovered = id || null;
    refreshPolygons();
    renderTip();
  }

  function setHoverMil(h) {
    const same = (a, b) => (!a && !b) || (a && b && a.type === b.type && a.id === b.id);
    if (same(state.hoverMil, h)) { if (h) { state.hoverMil = h; renderTip(); } return; }
    const touchesZones = (x) => x && x.type === 'conflict';
    const refresh = touchesZones(state.hoverMil) || touchesZones(h);
    state.hoverMil = h;
    if (refresh) refreshPolygons();
    renderTip();
  }

  function milTip(h) {
    if (h.type === 'conflict') {
      const c = conflictById.get(h.id);
      if (!c) return '';
      const where = h.zone ? `<div class="tip-key">${esc(h.zone)}</div>` : h.line ? `<div class="tip-key">${esc(h.line)}</div>` : '';
      return `<div class="tip-name">${esc(c.name)}</div>${where}<div class="tip-key"><span class="swatch" style="background:${WAR_FILL[{ high: 3, medium: 2, low: 1 }[c.intensity]]}"></span>${esc(INTENSITY_LABEL[c.intensity])}, ${esc(STATUS_LABEL[c.status])}</div><div class="tip-snap">${c.summary}</div>`;
    }
    if (h.type === 'battle') {
      const b = battleById.get(h.id);
      if (!b) return '';
      const c = conflictById.get(b.conflict);
      return `<div class="tip-name">${esc(b.name)}</div><div class="tip-key">${esc(dateRange(b.start, b.end))}${b.place ? `. ${esc(b.place)}` : ''}</div><div class="tip-key">${b.tier === 'major' ? 'Major battle' : 'Mid-size engagement'}${c ? ` in ${esc(c.name)}` : ''}</div>`;
    }
    const b = baseById.get(h.id);
    if (!b) return '';
    return `<div class="tip-name">${esc(b.name)}</div><div class="tip-key">${esc(KIND_LABEL[b.kind] || b.kind)}${b.operators.length ? `. ${esc(b.operators.slice(0, 3).join(', '))}` : ''}</div>${b.why ? `<div class="tip-snap">${b.why}</div>` : ''}`;
  }

  function renderTip() {
    if (state.hoverMil && !mobileMQ.matches) {
      const html = milTip(state.hoverMil);
      if (html) { tip.innerHTML = html; tip.hidden = false; placeTip(); return; }
    }
    const e = state.hovered && byId.get(state.hovered);
    if (!e || mobileMQ.matches) { tip.hidden = true; return; }
    const color = state.mode === 'conflict' ? warColor(e) : lensColor(e);
    // In Conflicts mode the country card stays small so it doesn't crowd the markers.
    const snap = state.mode === 'conflict' ? '' : e.kind === 'territory' ? e.note : e.snapshot;
    tip.innerHTML = `
      <div class="tip-name">${esc(e.flag)} ${esc(e.name)}</div>
      <div class="tip-key"><span class="swatch" style="background:${color}"></span>${esc(state.mode === 'conflict' ? warLine(e) : state.lens === 'tenure' && e.kind === 'country' ? tenureLine(e) : lensLabel(e))}</div>
      ${snap ? `<div class="tip-snap">${esc(snap)}</div>` : ''}`;
    tip.hidden = false;
    placeTip();
  }

  function warLine(e) {
    if (!e || e.kind !== 'country') return 'Territory or dependency';
    const list = mil.conflicts.filter((c) => c.countries.includes(e.id));
    if (!list.length) return 'No active armed conflict on its soil';
    return list.slice(0, 2).map((c) => c.name).join('; ') + (list.length > 2 ? ` and ${list.length - 2} more` : '');
  }

  function tenureLine(e) {
    if (e.since == null) return e.leader || 'Collective leadership';
    const yrs = YEAR - e.since;
    return `${e.leader}, since ${e.since}${yrs >= 2 ? ` (${yrs} years)` : ''}`;
  }

  function placeTip() {
    if (tip.hidden) return;
    const pad = 16;
    const { x, y } = state.pointer;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = x + pad, top = y + pad;
    if (left + w > innerWidth - 8) left = x - w - pad;
    if (top + h > innerHeight - 8) top = y - h - pad;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }

  /* ---------- legend + lens ---------- */
  function renderLegend() {
    const lens = LENSES[state.lens];
    if (lens.legend) {
      $('#legend').innerHTML = lens.legend();
      $('#legend-title').textContent = lens.title;
      return;
    }
    const counts = new Map();
    let noneCount = 0;
    for (const e of index.entities) {
      if (e.kind !== 'country') continue;
      const k = lens.key(e);
      if (k && lens.items.some(([key]) => key === k)) counts.set(k, (counts.get(k) || 0) + 1);
      else noneCount += 1;
    }
    const rows = lens.items
      .filter(([k]) => counts.get(k))
      .map(([k, label, color]) => `<li><span class="swatch" style="background:${color}"></span>${esc(label)} <span class="n">${counts.get(k)}</span></li>`);
    if (noneCount) rows.push(`<li><span class="swatch" style="background:${lens.none[1]}"></span>${esc(lens.none[0])} <span class="n">${noneCount}</span></li>`);
    rows.push(`<li><span class="swatch" style="background:${TERRITORY_COLOR()}"></span>Territory or dependency</li>`);
    $('#legend').innerHTML = rows.join('');
    $('#legend-title').textContent = lens.title;
  }

  function setLens(name) {
    if (!LENSES[name]) name = 'system';
    state.lens = name;
    document.querySelectorAll('.lens-switch button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lens === name)));
    emit('lens', name);
    renderLegend();
    refreshPolygons();
    refreshBrowseDots();
    renderTip();
    try { localStorage.setItem('wpm-lens', name); } catch (_) { /* storage unavailable */ }
  }

  /* ---------- search: countries, leaders, capitals, wars, battles, bases, storylines, news, pages ---------- */
  const input = $('#search');
  const results = $('#search-results');
  let matches = [], active = -1, entries = [];
  const words = (t) => String(t).split(/[\s\-,.()'’/]+/).map(norm).filter(Boolean);

  // Feature scripts add their own entries: {label, meta, icon, kind, rank, go, aka}. Lower rank wins ties.
  function addSearch(list) {
    for (const x of list) entries.push({ rank: 0.5, icon: '', aka: [], ...x, n: norm(x.label), w: words(x.label) });
  }

  function buildSearch() {
    addSearch(index.entities.map((e) => ({
      label: e.name, icon: e.flag, kind: e.kind === 'territory' ? 'Territory' : e.subregion || e.region || 'Country',
      rank: e.kind === 'territory' ? 0.35 : 0, aka: [...(e.aka || []), norm(e.id), ...(e.id === 'USA' ? ['us', 'america'] : [])], go: () => select(e.id),
    })));
    addSearch(index.entities.filter((e) => e.kind === 'country' && e.leader).map((e) => ({
      label: e.leader, icon: e.flag, kind: `Leads ${e.name}`, rank: 0.4, go: () => select(e.id),
    })));
    addSearch(mil.conflicts.map((c) => ({ label: c.name, icon: '⚔️', kind: 'Conflict', rank: 0.45, go: () => openConflict(c.id) })));
    addSearch(mil.battles.map((b) => ({ label: b.name, icon: '💥', kind: `Battle, ${fmtDate(b.start)}`, rank: 0.8, go: () => openBattle(b.id) })));
    addSearch(mil.bases.map((b) => ({ label: b.name, icon: '⚓', kind: KIND_LABEL[b.kind] || 'Base', rank: 0.85, go: () => openBase(b.id) })));
    addSearch(news.items.map((n) => ({ label: n.headline, icon: '📰', kind: fmtDate(n.date), rank: 1.4, news: true, go: () => { location.hash = `#n/${n.id}`; } })));
  }

  function runSearch(q) {
    const n = norm(q), toks = words(q);
    if (!n) return [];
    const scored = [];
    entries.forEach((x, i) => {
      if (x.news && n.length < 3) return;
      let s = null;
      if (x.aka.includes(n)) s = 0;
      else if (x.n.startsWith(n)) s = 0;
      else if (toks.every((t) => x.w.some((w) => w.startsWith(t)))) s = 1;
      else if (x.aka.some((a) => (n.length > 2 ? a.startsWith(n) : a === n))) s = 1.2;
      else if (n.length > 3 && !x.news && x.n.includes(n)) s = 2;
      if (s !== null) scored.push([s + x.rank, i, x]);
    });
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let newsLeft = 4;
    return scored.map((x) => x[2]).filter((x) => !x.news || newsLeft-- > 0).slice(0, 10);
  }

  function renderResults() {
    if (!input.value.trim()) { closeResults(); return; }
    results.innerHTML = matches.length ? matches.map((x, i) => `
      <li role="option" id="opt-${i}" data-i="${i}" aria-selected="${i === active}"><span class="flag" aria-hidden="true">${esc(x.icon)}</span><span class="res-label">${esc(x.label)}</span><span class="meta">${esc(x.kind)}</span></li>`).join('')
      : `<li class="empty" role="option" aria-disabled="true">Nothing matches “${esc(input.value.trim())}”. Try a country, a leader, a war or a word from a headline.</li>`;
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', active >= 0 && matches[active] ? `opt-${active}` : '');
  }

  function closeResults() { results.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; }

  function initSearch() {
    buildSearch();
    const openBar = (on) => { document.body.classList.toggle('searching', on); $('#search-btn').setAttribute('aria-expanded', String(on)); };
    $('#search-btn').addEventListener('click', () => { openBar(true); input.focus(); });
    input.addEventListener('input', () => { matches = runSearch(input.value); active = matches.length ? 0 : -1; renderResults(); });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown' && matches.length) { active = (active + 1) % matches.length; renderResults(); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp' && matches.length) { active = (active - 1 + matches.length) % matches.length; renderResults(); ev.preventDefault(); }
      else if (ev.key === 'Enter' && matches[active]) { pick(matches[active]); ev.preventDefault(); }
      else if (ev.key === 'Escape') { if (input.value) { input.value = ''; closeResults(); } else input.blur(); ev.stopPropagation(); }
    });
    input.addEventListener('blur', () => setTimeout(() => { closeResults(); openBar(false); }, 150));
    input.addEventListener('focus', () => { if (input.value.trim()) { matches = runSearch(input.value); renderResults(); } });
    results.addEventListener('mousedown', (ev) => {
      const li = ev.target.closest('li[data-i]');
      if (li) { ev.preventDefault(); pick(matches[+li.dataset.i]); }
    });
    function pick(x) { input.value = ''; closeResults(); input.blur(); x.go(); }
  }

  /* ---------- intro panel ---------- */
  const BROWSE_GROUPS = ['Africa', 'Americas', 'Asia', 'Middle East', 'Europe', 'Oceania'];

  function renderIntro() {
    const c = index.counts;
    const countries = index.entities.filter((e) => e.kind === 'country');
    $('#intro-count').textContent = `${c.countries} countries, ${mil.conflicts.length} conflicts, one map. Rebuilt every day.`;

    // The year at a glance: storyline counts with the biggest examples
    const byPop = (a, b) => (b.pop || 0) - (a.pop || 0);
    $('#glance').innerHTML = LENSES.story.items.map(([key, label, color]) => {
      const list = countries.filter((e) => e.story === key).sort(byPop);
      if (!list.length) return '';
      const eg = list.slice(0, 3).map((e) => `<button type="button" class="link" data-id="${e.id}">${esc(e.name)}</button>`).join(', ');
      return `<li><button type="button" class="glance-row" data-lens="story"><span class="swatch" style="background:${color}"></span><span class="glance-label">${esc(label)}</span><span class="glance-n">${list.length}</span></button><p class="glance-eg">Including ${eg}</p></li>`;
    }).join('');

    // Longest in power
    const longest = countries.filter((e) => e.since != null).sort((a, b) => a.since - b.since || a.name.localeCompare(b.name)).slice(0, 8);
    $('#longest').innerHTML = longest.map((e) =>
      `<li><button type="button" data-id="${e.id}"><span class="lp-year">${e.since}</span><span class="lp-who"><b>${esc(e.leader)}</b><span>${esc(e.flag)} ${esc(e.name)}</span></span></button></li>`).join('');

    const groups = new Map(BROWSE_GROUPS.map((g) => [g, []]));
    for (const e of countries) (groups.get(e.group) || groups.get('Asia')).push(e);
    $('#browse').innerHTML = BROWSE_GROUPS.map((g) => {
      const list = groups.get(g).sort((a, b) => a.name.localeCompare(b.name));
      return `<details><summary>${g} <span>${list.length} countries</span></summary><ul>${list.map((e) =>
        `<li><button type="button" data-id="${e.id}"><span class="dot" style="background:${lensColor(e)}" aria-hidden="true"></span>${esc(e.name)}</button></li>`).join('')}</ul></details>`;
    }).join('');

    $('#intro').addEventListener('click', (ev) => {
      const pick = ev.target.closest('button[data-id]');
      if (pick) { select(pick.dataset.id); return; }
      const row = ev.target.closest('button[data-lens]');
      if (row) setLens(row.dataset.lens);
    });
  }

  function refreshBrowseDots() {
    document.querySelectorAll('#browse button[data-id] .dot').forEach((dot) => {
      const e = byId.get(dot.parentElement.dataset.id);
      dot.style.background = state.mode === 'conflict' ? warColor(e) : lensColor(e);
    });
  }

  /* ---------- profile panel ---------- */
  async function loadDetail(id) {
    if (state.details.has(id)) return state.details.get(id);
    const res = await fetch(`data/countries/${id}.json`);
    if (!res.ok) throw new Error(`Couldn't load ${id}`);
    const d = await res.json();
    state.details.set(id, d);
    return d;
  }

  const CLOSE_ICON = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  function systemLabel(key) {
    const item = LENSES.system.items.find(([k]) => k === key);
    return item ? { label: item[1], color: item[2] } : null;
  }

  function tenureLabel(since) {
    const item = LENSES.tenure.items.find(([k]) => k === bucketFor(since));
    return item ? item[2] : '#AEB7BC';
  }

  function bucketFor(since) {
    if (since == null) return 'collective';
    if (since >= YEAR - 1) return 'new';
    if (since >= YEAR - 4) return 'y1-3';
    if (since >= YEAR - 10) return 'y4-10';
    if (since >= YEAR - 20) return 'y11-20';
    return 'y20plus';
  }

  function renderProfile(d) {
    const f = d.facts || {};
    const sys = systemLabel(d.system);
    const where = [d.subregion || d.region, d.official && d.official !== d.name ? d.official : null].filter(Boolean).join('. ');
    const fact = (label, val, wide) => (val ? `<div${wide ? ' class="wide"' : ''}><dt>${label}</dt><dd>${val}</dd></div>` : '');
    const sec = (title, inner, extra = '') => (inner ? `<section><h2>${title}</h2>${extra}${inner}</section>` : '');
    const paras = (list) => (list && list.length ? list.map((p) => `<p>${p}</p>`).join('') : '');

    let holders = '';
    if (d.holders) holders = `<p>${d.holders}</p>`;
    else if (d.leaders) {
      const L = d.leaders;
      holders = `${L.state ? `<p>${esc(L.state)}</p>` : ''}${L.gov && L.gov !== L.state ? `<p>${esc(L.gov)}</p>` : ''}`;
    }
    const yrs = d.since != null ? YEAR - d.since : null;
    const span = yrs == null ? 'Collective leadership' : yrs < 1 ? `New in ${YEAR}` : yrs === 1 ? `One year in power, since ${d.since}` : `${yrs} years in power, since ${d.since}`;
    const tenure = `<p class="tenure"><span class="swatch" style="background:${tenureLabel(d.since)}"></span>${span}</p>`;
    holders = `<div class="holders">${holders}${tenure}</div>`;

    const status = d.depth === 'full'
      ? `<p class="status">${d.update ? `Updated ${esc(d.update.date)}` : `Full account up to ${esc(d.current_to)}`}</p>`
      : `<p class="status short">Short profile, checked ${esc(d.current_to)}</p>`;

    const update = d.update ? `<div class="update"><p><b>Update, ${esc(d.update.date)}.</b> ${d.update.html}</p></div>` : '';

    const sources = d.sources && d.sources.length
      ? `<ol class="sources">${d.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ol>`
      : '';

    $('#profile').innerHTML = `
      <div class="profile-top">
        <div>
          <span class="profile-flag" aria-hidden="true">${esc(d.flag)}</span>
          <h2 class="profile-name" id="profile-name" tabindex="-1">${esc(d.name)}</h2>
          <p class="profile-where">${esc(where)}</p>
        </div>
        <button class="close" type="button" id="close-btn" aria-label="Close profile">${CLOSE_ICON}</button>
      </div>
      ${d.snapshot ? `<p class="snapshot">${esc(d.snapshot)}</p>` : ''}
      ${status}
      <dl class="facts">
        ${fact('Capital', esc(f.capital))}
        ${fact('Population', esc(f.population))}
        ${fact('Area', esc(f.area))}
        ${fact('Currency', esc(f.currency))}
        ${fact('Languages', esc(f.languages), true)}
        ${fact('Religion', esc(f.religion), true)}
        ${fact('System', sys ? `<span class="system-key"><span class="swatch" style="background:${sys.color}"></span>${esc(sys.label)}</span>${d.system_note ? `. ${esc(d.system_note)}` : ''}` : '', true)}
        ${fact('Who holds power', holders, true)}
      </dl>
      ${d.tags && d.tags.length ? `<ul class="tags" aria-label="Descriptors">${d.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${sec('Where things stand', `${update}<p class="behind" id="behind" hidden></p>${d.update && d.depth === 'full' && d.situation.length ? `<details class="log full-story"><summary>The full story, up to ${esc(d.current_to)}</summary>${paras(d.situation)}</details>` : paras(d.situation)}`)}
      ${d.conflicts && d.conflicts.length ? sec('Armed conflicts', `<ul class="war-rows">${d.conflicts.map((c) => `<li><button type="button" class="war-row" data-conflict="${c.id}"><span class="swatch" style="background:${WAR_FILL[{ high: 3, medium: 2, low: 1 }[c.intensity]]}"></span><span class="war-name">${esc(c.name)}<small>${esc(INTENSITY_LABEL[c.intensity])}</small></span></button></li>`).join('')}</ul>`) : ''}
      ${d.power ? sec('How power works', `<p class="power">${d.power}</p>`) : ''}
      ${sec('Culture', paras(d.culture))}
      ${sec('Society', paras(d.society))}
      ${ext.profileSections.map((fn) => { try { return fn(d, byId.get(d.id)) || ''; } catch (err) { console.error(err); return ''; } }).join('')}
      ${sec('Sources', sources)}`;

    $('#profile').querySelectorAll('section a[href^="http"]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
    $('#close-btn').addEventListener('click', () => closeProfile());
    ext.afterProfile.forEach((fn) => { try { fn(d, byId.get(d.id)); } catch (err) { console.error(err); } });
  }

  function renderTerritory(e) {
    const sov = byId.get(e.sovereign);
    $('#profile').innerHTML = `
      <div class="profile-top">
        <div>
          <span class="profile-flag" aria-hidden="true">${esc(e.flag)}</span>
          <h2 class="profile-name" id="profile-name" tabindex="-1">${esc(e.name)}</h2>
          <p class="profile-where">${sov ? `Territory of ${esc(sov.name)}` : 'Territory'}</p>
        </div>
        <button class="close" type="button" id="close-btn" aria-label="Close profile">${CLOSE_ICON}</button>
      </div>
      <p class="snapshot">${esc(e.note)}</p>
      ${sov ? `<p class="sov-link"><button class="btn" type="button" id="sov-btn">Open ${esc(sov.name)}</button></p>` : ''}`;
    $('#close-btn').addEventListener('click', () => closeProfile());
    const sb = $('#sov-btn');
    if (sb) sb.addEventListener('click', () => select(sov.id));
  }


  /* ---------- conflict mode ---------- */
  const INTENSITY_LABEL = { high: 'High intensity', medium: 'Medium intensity', low: 'Low intensity' };
  const STATUS_LABEL = { active: 'active', 'fragile-ceasefire': 'fragile ceasefire', frozen: 'frozen' };
  const TYPE_LABEL = {
    interstate: 'Interstate war', 'civil-war': 'Civil war', insurgency: 'Insurgency', intercommunal: 'Intercommunal violence',
    criminal: 'Criminal war', 'border-clash': 'Border standoff', 'air-missile-campaign': 'Air and missile campaign',
  };
  const KIND_LABEL = {
    air: 'Air base', naval: 'Naval base', army: 'Army base', joint: 'Joint base', missile: 'Missile site', nuclear: 'Nuclear site',
    'space-intel': 'Space and intelligence site', logistics: 'Logistics hub', chokepoint: 'Chokepoint', 'contested-feature': 'Contested feature',
  };
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function fmtDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
  }

  function dateRange(a, b) {
    if (!b || b === a) return fmtDate(a);
    if (/ongoing/i.test(b)) return `${fmtDate(a)} to now`;
    return `${fmtDate(a)} to ${fmtDate(b)}`;
  }

  function circleFeature(z, c, order) {
    const R = 6371, d = z.r / R, p1 = (z.lat * Math.PI) / 180, l1 = (z.lng * Math.PI) / 180;
    const ring = [];
    for (let i = 0; i <= 48; i += 1) {
      const t = (2 * Math.PI * i) / 48;
      const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
      const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
      ring.push([((((l2 * 180) / Math.PI) + 540) % 360) - 180, (p2 * 180) / Math.PI]);
    }
    return {
      type: 'Feature',
      properties: { zone: true, conflict: c.id, intensity: c.intensity, name: z.name, order, strike: c.type === 'air-missile-campaign' },
      geometry: { type: 'Polygon', coordinates: [ring] },
    };
  }

  function buildZones() {
    zoneFeatures = [];
    let order = 0;
    for (const c of mil.conflicts) for (const z of c.zones) zoneFeatures.push(circleFeature(z, c, (order += 1) % 12));
  }

  function currentFeatures() {
    if (state.mode !== 'conflict' || !state.layers.zones) return features;
    const zones = ext.conflictVisible ? zoneFeatures.filter((f) => ext.conflictVisible(conflictById.get(f.properties.conflict))) : zoneFeatures;
    return features.concat(zones);
  }

  function refreshLayers() {
    if (!world) return;
    world.polygonsData(currentFeatures());
    world.htmlElementsData(htmlData());
    const lines = [];
    if (state.mode === 'conflict' && state.layers.lines) {
      for (const c of mil.conflicts) for (const ln of c.lines) lines.push({ ...ln, conflict: c.id });
    }
    world.pathsData(ext.lineSource && state.mode === 'conflict' && state.layers.lines ? (ext.lineSource() || []) : lines);
    const arcs = [];
    for (const list of ext.arcs.values()) arcs.push(...list);
    world.arcsData(arcs);
    const rings = [];
    for (const list of ext.rings.values()) rings.push(...list);
    if (state.mode === 'conflict' && state.layers.zones && !reduceMotion) {
      for (const c of mil.conflicts) {
        if (c.intensity !== 'high' || c.status !== 'active') continue;
        if (ext.conflictVisible && !ext.conflictVisible(c)) continue;
        for (const z of c.zones.slice(0, 4)) rings.push({ lat: z.lat, lng: z.lng, maxR: Math.min(6, (z.r / 111) * 1.4), speed: Math.max(0.4, (z.r / 111) * 0.9) });
      }
    }
    world.ringsData(rings);
    refreshPolygons();
  }

  function setMode(mode, { keepPanel = false } = {}) {
    if (mode === state.mode) return;
    state.mode = mode;
    document.body.dataset.mode = mode;
    document.querySelectorAll('.mode-switch button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
    $('#politics-controls').hidden = mode !== 'politics';
    $('#war-controls').hidden = mode !== 'conflict';
    if (mode === 'conflict') {
      renderWarLegend();
    }
    refreshLayers();
    refreshBrowseDots();
    emit('mode', mode);
    if (!keepPanel && !state.selected && !state.focus) showIntro();
  }

  function showIntro() {
    $('#profile').hidden = true;
    $('#intro').hidden = state.mode !== 'politics';
    $('#war-intro').hidden = state.mode !== 'conflict';
  }

  function renderWarLegend() {
    const n = { high: 0, medium: 0, low: 0 };
    for (const c of mil.conflicts) n[c.intensity] += 1;
    const majors = mil.battles.filter((b) => b.tier === 'major').length;
    $('#war-legend').innerHTML = `
      <li><span class="swatch zone-swatch" style="background:${WAR_TINT[3]};--z:${ZONE_FILL.high}"></span>High-intensity war <span class="n">${n.high}</span></li>
      <li><span class="swatch zone-swatch" style="background:${WAR_TINT[2]};--z:${ZONE_FILL.medium}"></span>Medium intensity <span class="n">${n.medium}</span></li>
      <li><span class="swatch zone-swatch" style="background:${WAR_TINT[1]};--z:${ZONE_FILL.low}"></span>Low intensity or frozen <span class="n">${n.low}</span></li>
      <li><span class="legend-line"></span>Front or control line</li>
      <li><span class="mk-demo mk-battle major">${SWORDS}</span>Major battle <span class="n">${majors}</span></li>
      <li><span class="mk-demo mk-battle mid">${SWORDS}</span>Mid-size engagement <span class="n">${mil.battles.length - majors}</span></li>
      <li><span class="mk-demo mk-base"></span>Military base <span class="n">${mil.bases.filter((b) => !/chokepoint|contested/.test(b.kind)).length}</span></li>
      <li><span class="mk-demo mk-base choke">${DIAMOND}</span>Chokepoint or contested spot <span class="n">${mil.bases.filter((b) => /chokepoint|contested/.test(b.kind)).length}</span></li>`;
  }

  function initWarControls() {
    document.querySelectorAll('#war-controls input[data-layer]').forEach((box) => {
      box.checked = state.layers[box.dataset.layer];
      box.addEventListener('change', () => { state.layers[box.dataset.layer] = box.checked; refreshLayers(); });
    });
    const major = $('#major-only');
    major.checked = state.majorOnly;
    major.addEventListener('change', () => { state.majorOnly = major.checked; refreshLayers(); });
  }

  const flagsFor = (isoList) => isoList.map((iso) => byId.get(iso)).filter(Boolean)
    .map((e) => `<button type="button" class="flag-chip" data-id="${e.id}" title="${esc(e.name)}">${esc(e.flag)}<span>${esc(e.name)}</span></button>`).join('');

  function renderWarIntro() {
    const c = mil.conflicts;
    const active = c.filter((x) => x.status === 'active').length;
    $('#war-count').textContent = c.length
      ? `${c.length} armed conflicts and flashpoints, ${active} of them active. ${mil.battles.length} battles and strikes from the last 12 months. ${mil.bases.length} bases and chokepoints.`
      : 'Conflict data is loading or not yet published.';
    const groups = [['high', 'High-intensity wars'], ['medium', 'Medium intensity'], ['low', 'Low intensity, frozen or standoffs']];
    $('#war-list').innerHTML = groups.map(([key, title]) => {
      const list = c.filter((x) => x.intensity === key);
      if (!list.length) return '';
      return `<h3 class="war-group">${title}</h3><ul class="war-rows">${list.map((x) => `
        <li><button type="button" class="war-row" data-conflict="${x.id}">
          <span class="swatch" style="background:${WAR_FILL[{ high: 3, medium: 2, low: 1 }[x.intensity]]}"></span>
          <span class="war-name">${esc(x.name)}<small>${esc(TYPE_LABEL[x.type] || x.type)}, ${esc(STATUS_LABEL[x.status])}${x.battles ? `. ${x.battles} battle${x.battles === 1 ? '' : 's'}` : ''}</small></span>
          <span class="war-flags">${x.countries.slice(0, 4).map((iso) => esc((byId.get(iso) || {}).flag || '')).join('')}</span>
        </button></li>`).join('')}</ul>`;
    }).join('');
    const recent = mil.battles.slice(0, 8);
    $('#war-recent').innerHTML = recent.map((b) => `
      <li><button type="button" data-battle="${b.id}"><span class="lp-year lp-date">${esc(fmtDate(b.start).replace(/ \d{4}$/, ''))}</span><span class="lp-who"><b>${esc(b.name)}</b><span>${esc(b.place)}</span></span></button></li>`).join('');
    renderNewsList($('#war-news'), news.items.filter((n) => n.category === 'military').slice(0, 5));
  }

  function renderNewsList(el, items) {
    if (!el) return;
    el.innerHTML = items.length ? items.map((n) => `
      <li><span class="news-date">${esc(fmtDate(n.date).replace(/ \d{4}$/, ''))}</span><a href="#n/${esc(n.id)}">${esc(n.headline)}</a></li>`).join('')
      : '<li class="news-empty">No news yet. The daily update fills this in.</li>';
  }

  async function loadConflict(id) {
    if (state.conflictDetails.has(id)) return state.conflictDetails.get(id);
    const res = await fetch(`data/conflicts/${id}.json`);
    if (!res.ok) throw new Error(`Couldn't load ${id}`);
    const d = await res.json();
    state.conflictDetails.set(id, d);
    return d;
  }

  function showPanel(html, sheet) {
    $('#intro').hidden = true;
    $('#war-intro').hidden = true;
    $('#profile').hidden = false;
    $('#profile').innerHTML = html;
    $('#profile').querySelectorAll('a[href^="http"]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
    const close = $('#close-btn');
    if (close) close.addEventListener('click', () => closeProfile());
    $('#sheet-scroll').scrollTop = 0;
    setSheet(mobileMQ.matches ? sheet || (state.sheet === 'full' ? 'full' : 'open') : 'open');
    const heading = $('#profile-name');
    if (heading && !mobileMQ.matches) heading.focus({ preventScroll: true });
    emit('panel');
  }

  function focusMil(type, id, title) {
    state.selected = null;
    state.focus = { type, id };
    if (state.mode !== 'conflict') setMode('conflict', { keepPanel: true });
    if (world) world.controls().autoRotate = false;
    refreshPolygons();
    const hash = `#${type[0]}/${id}`;
    setHash(hash);
    document.title = `${title}, World Politics Matrix`;
  }

  // closerOnly: centre on the target but never pull the camera back out.
  function flyToPoint(lat, lng, alt, { closerOnly = false } = {}) {
    if (!world) return;
    // Phones show a narrower globe, so pull the camera back in proportion.
    let altitude = alt * (mobileMQ.matches ? 2.2 : 1);
    if (closerOnly) altitude = Math.min(altitude, world.pointOfView().altitude);
    world.pointOfView({ lat, lng, altitude }, reduceMotion ? 0 : 1100);
  }

  function flyToConflict(c, opts = {}) {
    const pts = c.zones.map((z) => [z.lat, z.lng]).concat(...c.lines.map((l) => l.points));
    if (!pts.length) {
      const e = byId.get(c.countries[0]);
      if (e) flyTo(e);
      return;
    }
    const lat = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const lng = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const away = (p) => Math.hypot(p[0] - lat, (p[1] - lng) * Math.cos((lat * Math.PI) / 180));
    const spread = Math.max(0.5, ...pts.map(away), ...c.zones.map((z) => away([z.lat, z.lng]) + z.r / 111));
    // At altitude a, the view spans roughly 27a degrees each way from the centre.
    flyToPoint(lat, lng, Math.min(2.6, Math.max(0.06, spread * 0.06)), opts);
  }

  const panelTop = (title, meta, flag = '') => `
    <div class="profile-top">
      <div>
        ${flag ? `<span class="profile-flag" aria-hidden="true">${flag}</span>` : ''}
        <h2 class="profile-name war-name-h" id="profile-name" tabindex="-1">${esc(title)}</h2>
        <p class="profile-where">${meta}</p>
      </div>
      <button class="close" type="button" id="close-btn" aria-label="Close">${CLOSE_ICON}</button>
    </div>`;

  const sourceList = (list) => (list && list.length
    ? `<ol class="sources">${list.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ol>` : '');

  const section = (title, inner) => (inner ? `<section><h2>${title}</h2>${inner}</section>` : '');
  const pList = (list) => (list && list.length ? list.map((p) => `<p>${p}</p>`).join('') : '');

  async function openConflict(id, { fly = true, fromGlobe = false } = {}) {
    const light = conflictById.get(id);
    if (!light) return;
    focusMil('conflict', id, light.name);
    // Clicked on the map: stay where you are. Picked from a list: frame the whole war.
    if (fly && !fromGlobe) flyToConflict(light);
    showPanel(`<p class="lead-in">Loading ${esc(light.name)}</p>`);
    let d;
    try { d = await loadConflict(id); } catch (err) {
      showPanel(`${panelTop(light.name, '')}<p>Couldn't load this conflict. Check your connection and try again.</p>`);
      return;
    }
    if (!state.focus || state.focus.id !== id) return;
    const chips = [TYPE_LABEL[d.type] || d.type, INTENSITY_LABEL[d.intensity], STATUS_LABEL[d.status], d.started ? `since ${fmtDate(d.started)}` : '', d.checked && d.checked > (d.updated || '') ? `checked ${fmtDate(d.checked)}` : d.updated ? `updated ${fmtDate(d.updated)}` : '']
      .filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('');
    const sides = d.sides.map((sd) => `
      <div class="side">
        <h3>${esc(sd.name)}</h3>
        ${sd.members.length ? `<p><b>Forces.</b> ${esc(sd.members.join(', '))}</p>` : ''}
        ${sd.leaders.length ? `<p><b>Leaders.</b> ${esc(sd.leaders.join('; '))}</p>` : ''}
        ${sd.backers.length ? `<p><b>Backers.</b> ${esc(sd.backers.join('; '))}</p>` : ''}
        ${sd.strength ? `<p><b>Strength.</b> ${sd.strength}</p>` : ''}
      </div>`).join('');
    const battles = d.battles.length ? `<ul class="battle-list">${d.battles.map((b) => `
      <li><button type="button" data-battle="${b.id}"><span class="bl-date">${esc(fmtDate(b.start))}</span><span class="bl-name">${esc(b.name)}<small>${esc(b.place)}</small></span><span class="tier ${b.tier}">${b.tier === 'major' ? 'Major' : 'Mid'}</span></button></li>`).join('')}</ul>` : '';
    const timeline = d.timeline.length ? `<ol class="timeline">${d.timeline.map((t) => `<li><span>${esc(fmtDate(t.date))}</span><p>${t.event}</p></li>`).join('')}</ol>` : '';
    const tech = d.technical.length ? `<ul class="tech">${d.technical.map((t) => `<li>${t}</li>`).join('')}</ul>` : '';
    const toll = [d.casualties ? `<p><b>Casualties.</b> ${d.casualties}</p>` : '', d.displaced ? `<p><b>Displaced.</b> ${d.displaced}</p>` : ''].join('');
    const zones = d.zones.length ? `<ul class="zones">${d.zones.map((z) => `<li><b>${esc(z.name)}.</b> ${z.note}</li>`).join('')}</ul>` : '';
    showPanel(`
      ${panelTop(d.name, `${d.countries.map((iso) => esc((byId.get(iso) || {}).name || iso)).join(', ')}`)}
      <ul class="tags war-chips">${chips}</ul>
      <p class="snapshot">${d.summary}</p>
      <div class="flag-row">${flagsFor(d.countries)}</div>
      ${section('Where it stands', pList(d.situation))}
      ${d.log && d.log.length ? `<details class="log"><summary>Earlier reporting <span>${d.log.length} note${d.log.length === 1 ? '' : 's'}</span></summary>${pList(d.log)}</details>` : ''}
      ${section('Who is fighting', sides)}
      ${section('The last 12 months', pList(d.year))}
      ${section('Battles and strikes', battles)}
      ${section('Technical picture', tech)}
      ${section('The human toll', toll)}
      ${section('Where the fighting is', zones)}
      ${section('Timeline', timeline)}
      ${section('Background', pList(d.background))}
      ${section('What to watch', d.outlook ? `<p>${d.outlook}</p>` : '')}
      ${section('Sources', sourceList(d.sources))}`);
  }

  async function openBattle(id) {
    const light = battleById.get(id);
    if (!light) return;
    focusMil('battle', id, light.name);
    flyToPoint(light.lat, light.lng, 0.3, { closerOnly: true });
    const c = conflictById.get(light.conflict);
    let full = light;
    try {
      const d = await loadConflict(light.conflict);
      full = d.battles.find((b) => b.id === id) || light;
    } catch (_) { /* fall back to light data */ }
    if (!state.focus || state.focus.id !== id) return;
    const nsrc = (full.sources || []).length;
    const facts = [
      ['When', esc(dateRange(full.start, full.end))],
      ['Where', esc(full.place)],
      ['Result', full.outcome],
      ['How sure', nsrc >= 2 ? `${nsrc} independent sources cited` : nsrc === 1 ? 'One source cited. Treat figures with care.' : ''],
    ].filter(([, v]) => v).map(([k, v]) => `<div class="wide"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    showPanel(`
      ${panelTop(full.name, `${full.tier === 'major' ? 'Major battle' : 'Mid-size engagement'}${c ? ` in <button type="button" class="link" data-conflict="${c.id}">${esc(c.name)}</button>` : ''}`)}
      <dl class="facts">${facts}</dl>
      ${full.sides && full.sides.length ? section('Who fought', `<ul class="zones">${full.sides.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`) : ''}
      ${section('Why it matters', full.significance ? `<p>${full.significance}</p>` : '')}
      ${section('Forces and equipment', full.forces ? `<p>${full.forces}</p>` : '')}
      ${section('Losses', full.losses ? `<p>${full.losses}</p>` : '')}
      ${section('Sources', sourceList(full.sources))}
      ${c ? `<p class="sov-link"><button class="btn" type="button" data-conflict="${c.id}">Open ${esc(c.name)}</button></p>` : ''}`);
  }

  function openBase(id) {
    const b = baseById.get(id);
    if (!b) return;
    focusMil('base', id, b.name);
    flyToPoint(b.lat, b.lng, 0.35, { closerOnly: true });
    const host = b.country && byId.get(b.country);
    const facts = [
      ['Type', esc(KIND_LABEL[b.kind] || b.kind)],
      ['Host', host ? `<button type="button" class="link" data-id="${host.id}">${esc(host.flag)} ${esc(host.name)}</button>` : ''],
      ['Operated by', esc(b.operators.join(', '))],
      ['Coordinates', `${b.lat.toFixed(3)}, ${b.lng.toFixed(3)}`],
    ].filter(([, v]) => v).map(([k, v]) => `<div class="wide"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    showPanel(`
      ${panelTop(b.name, `${esc(b.tier === 'critical' ? 'Critical site' : b.tier === 'important' ? 'Important site' : 'Notable site')}`)}
      <dl class="facts">${facts}</dl>
      ${section('Why it matters', b.why ? `<p>${b.why}</p>` : '')}
      ${section('What is there', b.assets ? `<p>${b.assets}</p>` : '')}
      ${section('Recent developments', b.year ? `<p>${b.year}</p>` : '')}
      ${section('Sources', sourceList(b.sources))}`);
  }

  function initPanelLinks() {
    // Delegated clicks for links rendered inside panels and intros
    $('#sheet-scroll').addEventListener('click', (ev) => {
      const conflict = ev.target.closest('[data-conflict]');
      if (conflict) { ev.preventDefault(); openConflict(conflict.dataset.conflict); return; }
      const battle = ev.target.closest('[data-battle]');
      if (battle) { ev.preventDefault(); openBattle(battle.dataset.battle); return; }
      const chip = ev.target.closest('.flag-chip[data-id], #profile .link[data-id]');
      if (chip) { ev.preventDefault(); setMode('politics', { keepPanel: true }); select(chip.dataset.id); }
    });
  }

  // Each page you open is a step in the browser's history, so Back returns to the last one.
  // Steps within a tour or the time machine replace each other instead of piling up.
  function setHash(hash) {
    if (location.hash === hash || (!hash && !location.hash)) return;
    const kind = (x) => (x.match(/^#(tour|today|time)\b/) || [])[1];
    const replace = kind(hash) && kind(hash) === kind(location.hash);
    history[replace ? 'replaceState' : 'pushState'](null, '', hash || location.pathname + location.search);
  }

  function routeFromHash() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (!h) { if (!$('#profile').hidden) closeProfile(); return true; }
    if (h === 'conflicts' && !$('#profile').hidden) closeProfile({ keepHash: true });
    for (const r of ext.routes) { try { if (r(h)) return true; } catch (err) { console.error(err); } }
    if (h === 'conflicts') { setMode('conflict'); return true; }
    const m = h.match(/^([cbm])\/(.+)$/);
    if (m) {
      if (m[1] === 'c' && conflictById.has(m[2])) { if (!state.focus || state.focus.id !== m[2]) openConflict(m[2]); return true; }
      if (m[1] === 'b' && battleById.has(m[2])) { if (!state.focus || state.focus.id !== m[2]) openBattle(m[2]); return true; }
      if (m[1] === 'm' && baseById.has(m[2])) { if (!state.focus || state.focus.id !== m[2]) openBase(m[2]); return true; }
      return false;
    }
    const id = h.toUpperCase();
    if (byId.has(id) && id !== state.selected) { select(id); return true; }
    return false;
  }

  /* ---------- selection ---------- */
  async function select(id, { fly = true } = {}) {
    const e = byId.get(id);
    if (!e) return;
    // Opening a country (search, a link, a #ISO address) always means Politics mode.
    if (state.mode === 'conflict') setMode('politics', { keepPanel: true });
    state.selected = id;
    state.focus = null;
    if (world) world.controls().autoRotate = false;
    refreshPolygons();
    if (fly) flyTo(e);
    setHash(`#${id}`);
    document.title = `${e.name}, World Politics Matrix`;

    $('#intro').hidden = true;
    $('#war-intro').hidden = true;
    $('#profile').hidden = false;
    if (e.kind === 'territory') {
      renderTerritory(e);
    } else {
      $('#profile').innerHTML = `<p class="lead-in">Loading ${esc(e.name)}</p>`;
      try {
        const d = await loadDetail(id);
        if (state.selected !== id) return;
        renderProfile(d);
        emit('select', id, d);
      } catch (err) {
        $('#profile').innerHTML = `<p>Couldn't load the profile for ${esc(e.name)}. Check your connection and pick the country again.</p>`;
      }
    }
    $('#sheet-scroll').scrollTop = 0;
    setSheet(mobileMQ.matches ? (state.sheet === 'full' ? 'full' : 'open') : 'open');
    const heading = $('#profile-name');
    if (heading && !mobileMQ.matches) heading.focus({ preventScroll: true });
  }

  function closeProfile({ keepHash = false } = {}) {
    state.selected = null;
    state.focus = null;
    emit('close');
    refreshPolygons();
    showIntro();
    if (keepHash !== true) setHash('');
    document.title = 'World Politics Matrix';
    setSheet('peek');
  }

  function flyTo(e) {
    if (!world) return;
    const area = e.area || 40000;
    let alt = Math.min(2.4, Math.max(1.1, 0.9 + Math.sqrt(area) / 1400));
    if (mobileMQ.matches) alt += 0.55;
    world.pointOfView({ lat: e.lat, lng: e.lng, altitude: alt }, reduceMotion ? 0 : 1100);
  }

  /* ---------- marker picking: a press opens the marker whose centre is nearest ---------- */
  // Markers in hot spots (Donbas, Gaza, the Red Sea coast) sit a few pixels apart, so
  // hit areas would overlap and the topmost marker would steal the press. Instead, any
  // press over the globe that lands within reach of a marker opens the closest one.
  // Set when a press opens a marker; the globe's own click for the same press (which can
  // arrive a frame or more later) sees it and stands down. Cleared by the next press.
  let claimed = false;
  const markerClaimed = () => { const c = claimed; claimed = false; return c; };

  function openMarker(type, id) {
    if (type === 'battle') openBattle(id); else openBase(id);
  }

  function initMarkerPicking() {
    const el = $('#globe');
    const down = new Map();
    let multi = false;
    el.addEventListener('pointerdown', (ev) => {
      if (!down.size) claimed = false;
      down.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (down.size > 1) multi = true;
    }, true);
    const lift = (ev) => {
      const start = down.get(ev.pointerId);
      down.delete(ev.pointerId);
      const wasMulti = multi;
      if (!down.size) multi = false;
      if (!start || wasMulti || state.mode !== 'conflict') return;
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) return; // a drag, not a press
      const reach = ev.pointerType === 'touch' ? 24 : 14;
      let best = null, bestD = reach;
      el.querySelectorAll('.mk').forEach((m) => {
        if (m.style.visibility === 'hidden') return;
        const r = m.getBoundingClientRect();
        const dist = Math.hypot(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2)) - r.width / 2;
        if (dist < bestD) { bestD = dist; best = m; }
      });
      if (!best) return;
      claimed = true;
      openMarker(best.dataset.type, best.dataset.id);
    };
    el.addEventListener('pointerup', lift, true);
    // A tap is followed by a synthetic click at the same spot. By then the panel has slid up
    // under the finger, so that click would land on a link in it. Cancel it.
    el.addEventListener('touchend', (ev) => { if (claimed) ev.preventDefault(); }, { capture: true, passive: false });
    el.addEventListener('pointercancel', (ev) => { down.delete(ev.pointerId); if (!down.size) multi = false; }, true);
  }

  /* ---------- zoom: every pinch and scroll over the globe zooms the globe ---------- */
  const MIN_ALT = 0.06, MAX_ALT = 8;
  function zoomTo(alt) {
    world.controls().autoRotate = false;
    world.pointOfView({ altitude: Math.min(MAX_ALT, Math.max(MIN_ALT, alt)) }, 0);
  }

  function initZoom() {
    const el = $('#globe');
    // Wheel and trackpad. Scaling altitude (not distance) makes each notch feel the same
    // near the ground as from space. Capture phase, so it also works over markers.
    el.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * 400 : ev.deltaY;
      const k = ev.ctrlKey ? 0.012 : 0.0018; // ctrl + wheel is a trackpad pinch
      zoomTo(world.pointOfView().altitude * Math.exp(Math.max(-250, Math.min(250, dy)) * k));
    }, { capture: true, passive: false });

    // Two-finger pinch, wherever the fingers land (globe, markers, zones). OrbitControls
    // would only see pinches that start on the bare canvas, so it hands them to us.
    world.controls().touches.TWO = -1;
    let pinch = null;
    const span = (ts) => Math.max(1, Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY));
    el.addEventListener('touchstart', (ev) => {
      if (ev.touches.length === 2) pinch = { d: span(ev.touches), alt: world.pointOfView().altitude };
    }, { passive: true });
    el.addEventListener('touchmove', (ev) => {
      if (!pinch || ev.touches.length !== 2) return;
      ev.preventDefault();
      zoomTo(pinch.alt * (pinch.d / span(ev.touches)));
    }, { passive: false });
    const end = (ev) => { if (ev.touches.length < 2) pinch = null; };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }

  // The page itself never zooms: block browser pinch-zoom (Safari gestures, ctrl + wheel).
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((type) => document.addEventListener(type, (ev) => ev.preventDefault(), { passive: false }));
  document.addEventListener('wheel', (ev) => { if (ev.ctrlKey) ev.preventDefault(); }, { passive: false });

  /* ---------- sheet (bottom sheet on phones) ---------- */
  let offsetAnim = null;
  function setSheet(next) {
    state.sheet = next;
    const sheet = $('#sheet');
    sheet.dataset.state = next;
    $('#sheet-handle').setAttribute('aria-label', next === 'full' ? 'Shrink panel' : 'Expand panel');
    if (!world) return;
    const target = mobileMQ.matches && next !== 'peek' ? -Math.round($('#globe').clientHeight * 0.2) : 0;
    const from = world.globeOffset()[1];
    if (offsetAnim) cancelAnimationFrame(offsetAnim);
    if (reduceMotion || from === target) { world.globeOffset([0, target]); scheduleMeridian(); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 320);
      const ease = 1 - Math.pow(1 - k, 3);
      world.globeOffset([0, from + (target - from) * ease]);
      drawMeridian();
      if (k < 1) offsetAnim = requestAnimationFrame(step);
    };
    offsetAnim = requestAnimationFrame(step);
  }

  function initSheet() {
    const handle = $('#sheet-handle');
    let startY = null, moved = false;
    handle.addEventListener('pointerdown', (ev) => { startY = ev.clientY; moved = false; handle.setPointerCapture(ev.pointerId); });
    handle.addEventListener('pointermove', (ev) => { if (startY !== null && Math.abs(ev.clientY - startY) > 8) moved = true; });
    handle.addEventListener('pointerup', (ev) => {
      if (startY === null) return;
      const dy = ev.clientY - startY;
      startY = null;
      const order = ['peek', 'open', 'full'];
      let i = Math.max(0, order.indexOf(state.sheet === 'tour' ? 'open' : state.sheet));
      if (!moved) i = state.sheet === 'full' ? (state.selected ? 1 : 0) : 2;
      else if (dy < -30) i = Math.min(2, i + 1);
      else if (dy > 30) i = Math.max(0, i - 1);
      setSheet(order[i]);
    });
    $('#sheet').addEventListener('click', (ev) => {
      if (mobileMQ.matches && state.sheet === 'peek' && !ev.target.closest('button, a')) setSheet(state.selected ? 'open' : 'full');
    });
  }

  /* ---------- boot ---------- */
  async function boot() {
    const [idx, topo, m, n] = await Promise.all([
      fetch('data/index.json').then((r) => r.json()),
      fetch('data/world.topo.json').then((r) => r.json()),
      fetch('data/military.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('data/news.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    index = idx;
    setYear(idx.year || YEAR);
    if (m) mil = m;
    if (n) news = n;
    conflictById = new Map(mil.conflicts.map((c) => [c.id, c]));
    battleById = new Map(mil.battles.map((b) => [b.id, b]));
    baseById = new Map(mil.bases.map((b) => [b.id, b]));
    byId = new Map(index.entities.map((e) => [e.id, e]));
    lensColor = buildLensColor();
    features = topojson.feature(topo, topo.objects.countries).features;
    buildZones();

    emit('data');
    try { const saved = localStorage.getItem('wpm-lens'); state.savedLens = saved; if (saved && LENSES[saved]) state.lens = saved; } catch (_) { /* storage unavailable */ }

    // Always open in politics mode; only an explicit conflict link (#conflicts, #c/..., #b/..., #m/...) opens conflicts.
    let savedMode = 'politics';
    if (/^#([cbm]\/|conflicts$)/.test(location.hash)) savedMode = 'conflict';

    renderIntro();
    renderWarIntro();
    initSearch();
    initSheet();
    initWarControls();
    initPanelLinks();
    // Phones start with the keys folded, so the globe gets the screen.
    if (mobileMQ.matches) document.querySelectorAll('details.legend').forEach((x) => { x.open = false; });
    initGlobe($('#globe'));
    setLens(state.lens);
    document.querySelectorAll('.mode-switch button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
    document.body.dataset.mode = 'politics';
    if (savedMode === 'conflict') setMode('conflict');

    document.querySelectorAll('.lens-switch button').forEach((b) => b.addEventListener('click', () => setLens(b.dataset.lens)));
    $('#random-war').addEventListener('click', () => {
      const pool = mil.conflicts.filter((c) => c.status === 'active');
      if (pool.length) openConflict(pool[Math.floor(Math.random() * pool.length)].id);
    });
    $('#random-btn').addEventListener('click', () => {
      const pool = index.entities.filter((e) => e.kind === 'country');
      select(pool[Math.floor(Math.random() * pool.length)].id);
    });
    $('#home-link').addEventListener('click', (ev) => { ev.preventDefault(); closeProfile(); });

    new ResizeObserver(sizeGlobe).observe($('#globe'));
    $('#stage').addEventListener('pointermove', (ev) => { state.pointer = { x: ev.clientX, y: ev.clientY }; placeTip(); });
    $('#stage').addEventListener('pointerleave', () => setHover(null));
    darkMQ.addEventListener('change', applyTheme);
    mobileMQ.addEventListener('change', () => setSheet(state.sheet));

    document.addEventListener('keydown', (ev) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (ev.key === '/' && !typing) { ev.preventDefault(); input.focus(); }
      else if (ev.key === 'Escape' && !typing && (state.selected || state.focus)) closeProfile();
    });
    window.addEventListener('hashchange', routeFromHash);
    emit('ready');
    routeFromHash();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // Feature data that arrives after a profile is open re-renders it in place, once.
  let rerenderTimer = null;
  function rerenderProfile() {
    clearTimeout(rerenderTimer);
    rerenderTimer = setTimeout(() => {
      const d = state.selected && state.details.get(state.selected);
      if (!d || $('#profile').hidden) return;
      const top = $('#sheet-scroll').scrollTop;
      renderProfile(d);
      $('#sheet-scroll').scrollTop = top;
    }, 60);
  }

  // Open a panel that belongs to neither a country nor a war (storylines, this week, compare...).
  function openPanel({ hash, title, html, sheet }) {
    state.selected = null;
    state.focus = null;
    refreshPolygons();
    if (hash) setHash(hash);
    document.title = `${title}, World Politics Matrix`;
    showPanel(html, sheet);
  }

  window.WPM = {
    ext, state, LENSES,
    get YEAR() { return YEAR; },
    get world() { return world; }, get index() { return index; }, get byId() { return byId; },
    get mil() { return mil; }, get news() { return news; }, get mobile() { return mobileMQ.matches; },
    get conflictById() { return conflictById; }, addSearch, setHash,
    showTip(html) { tip.innerHTML = html; tip.hidden = false; placeTip(); },
    hideTip() { tip.hidden = true; renderTip(); },
    reduceMotion, esc, norm, mix, cssVar, isDark, fmtDate, dateRange, panelTop, section, sourceList, pList, flagsFor,
    on(evt, fn) { (ext.listeners[evt] = ext.listeners[evt] || []).push(fn); },
    emit, select, closeProfile, openPanel, rerenderProfile, showPanel, flyTo, flyToPoint, setMode, setLens, renderLegend,
    colorOf: (id) => capColor({ properties: { id } }), setSheet, renderNewsList,
    get baseById() { return baseById; }, get battleById() { return battleById; }, openMarker,
    refreshLayers, refreshPolygons, refreshBrowseDots, openConflict, openBattle, loadDetail, renderTip,
    setArcs(source, list) { if (list && list.length) ext.arcs.set(source, list); else ext.arcs.delete(source); refreshLayers(); },
    setRings(source, list) { if (list && list.length) ext.rings.set(source, list); else ext.rings.delete(source); refreshLayers(); },
    setHtml(source, list) { if (list && list.length) ext.html.set(source, list); else ext.html.delete(source); refreshLayers(); },
    registerLens(name, def) { LENSES[name] = { items: [], none: ['No data', cssVar('--quiet') || '#E4DED0'], key: () => null, ...def }; },
  };

  boot().catch((err) => {
    console.error(err);
    const l = $('#loading');
    l.hidden = false;
    l.textContent = 'The map data failed to load. Reload the page to try again.';
  });
})();
