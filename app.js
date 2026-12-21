{
const $ = id => document.getElementById(id), O = window.Overpass, DAY = 864e5, KEY = 'overpass-v1';
/* The publish workflow stamps the same build id into this file and index.html. If the offline copy ever hands out the
   page from one version and this code from another, clear the copy and reload once, so styles and code always match. */
const BUILD = '__BUILD__';
if (!window.claude && 'caches' in window) {
  const page = (document.querySelector('meta[name="build"]') || {}).content || '';
  if (page !== BUILD) {
    let again = false; try { again = sessionStorage.getItem('overpass-fix') === BUILD + page; sessionStorage.setItem('overpass-fix', BUILD + page); } catch {}
    if (!again) caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).catch(() => {}).then(() => location.reload());
  }
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GROUPS = [['S1', 'Sentinel\u20111'], ['S2', 'Sentinel\u20112'], ['L8', 'Landsat 8'], ['L9', 'Landsat 9'], ['NI', 'NISAR']];
const PRE = [['n7', '7 days'], ['n14', '14 days'], ['n30', '30 days'], ['p30', 'Past 30']];
const S = { ring: [[56.95, 24.11]], groups: { S1: 1, S2: 1, L8: 1, L9: 1, NI: 1 }, preset: 'n14', from: '', to: '', utc: false, track: null, full: false, sure: false, sel: null, shown: 40 };
let plan = {}, esa = {}, esaAt = 0, all = [], view = [], land = null, places = null, sea = false, downloads = null, range = [0, 0], mid = S.ring[0];

const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const keep = () => ({ ring: S.ring, src: S.src, groups: S.groups, preset: S.preset, from: S.from, to: S.to, utc: S.utc });

/* ---------- time ---------- */
const tzo = () => S.utc ? { timeZone: 'UTC' } : {};
const fmt = (t, o) => new Intl.DateTimeFormat('en-GB', { ...o, ...tzo() }).format(t);
const hm = t => fmt(t, { hour: '2-digit', minute: '2-digit' });
const dayName = t => fmt(t, { weekday: 'short', day: 'numeric', month: 'short' });
const longDay = t => fmt(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const ymd = t => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit', ...tzo() }).formatToParts(t).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
const start = s => { const [y, m, d] = s.split('-').map(Number); return S.utc ? Date.UTC(y, m - 1, d) : +new Date(y, m - 1, d); };
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const iso = t => new Date(t).toISOString().slice(0, 19) + 'Z';

function period() {
  const now = Date.now(), today = ymd(now);
  if (S.preset) {
    const n = +S.preset.slice(1);
    if (S.preset[0] === 'n') { S.from = today; S.to = addDays(today, n); return [now, now + n * DAY]; }
    S.from = addDays(today, -n); S.to = today; return [now - n * DAY, now];
  }
  return [start(S.from), start(addDays(S.to, 1)) - 1];
}

/* ---------- status ---------- */
const inEurope = ([a, b]) => a > 34 && a < 72 && b > -25 && b < 45;
function status(p) {
  const past = p.t < Date.now(), ar = archStatus(p); if (ar) return ar;
  if (p.known && p.mode === 'SM') return ['maybe', 'Strip mode', 'Planned in Stripmap, a narrow 80 km strip inside the swath shown here. It may not reach this place.'];
  if (p.known === true) return ['yes', past ? 'Was planned' : 'Planned', `In ESA’s plan${p.mis === 'S1' ? `: ${{ IW: 'IW, the standard land mode', EW: 'EW, the wide, coarser mode used for sea ice and open water' }[p.mode] || p.mode}, polarisation ${{ DV: 'VV+VH', DH: 'HH+HV', SV: 'VV', SH: 'HH' }[p.pol] || p.pol || 'not given'}` : ''}.`];
  if (p.known === false) return ['no', 'Not planned', 'ESA’s published plan does not include this pass.'];
  if (p.sun !== null && p.sun < 0) return ['no', 'Dark', 'The sun is below the horizon, so optical sensors normally stay off.'];
  if (sea && p.mis !== 'S1') return ['no', 'Unlikely', 'This is open sea. The mission images land, ice and coastal water.'];
  if (p.mis === 'S1') return ['maybe', 'Depends on plan', past ? 'ESA does not switch the radar on for every pass. Check the archive to see if an image exists.' : 'ESA does not switch the radar on for every pass, and its published plan does not reach this date yet.'];
  if (p.extra && !inEurope(mid)) return ['maybe', 'Not every pass', 'Sentinel-2A is an extra satellite now, and outside Europe it does not image on every pass.'];
  if (p.sun !== null && p.sun < 5) return ['maybe', 'Very low sun', 'The sun is under 5° above the horizon. The image may be skipped or very dark.'];
  return ['yes', past ? 'Should exist' : 'Expected', past ? 'The mission images land on every such pass, so an image should be in the archive.' : 'The mission images land on every such pass.'];
}

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: false, worldCopyJump: true, minZoom: 2, maxZoom: 12, maxBoundsViscosity: 1, maxBounds: [[-86, -1e4], [86, 1e4]] }).setView(S.ring[0], 5);
L.control.zoom({ position: 'bottomright' }).addTo(map); map.attributionControl.setPrefix(false).addAttribution('Natural Earth, GeoNames');
const C = { sea: '#0d2b33', land: '#a8394f', coast: '#dd8b9a', bord: '#f0c3cb' };
let vt = null;
const Base = L.GridLayer.extend({ createTile(c) {
  const el = document.createElement('canvas'), r = Math.min(2, devicePixelRatio || 1); el.width = el.height = 256 * r;
  if (!vt) return el;
  const g = el.getContext('2d'), k = 256 * r / 4096, n = 1 << c.z, x = ((c.x % n) + n) % n; g.scale(k, k);
  const path = (name) => { const t = vt[name].getTile(c.z, x, c.y); g.beginPath(); if (t) for (const f of t.features) for (const ring of f.geometry) ring.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); return !!t; };
  if (c.y >= 0 && c.y < n) {
    g.lineJoin = 'round';
    if (path('land')) { g.fillStyle = C.land; g.fill('evenodd'); g.strokeStyle = C.coast; g.lineWidth = .8 * r / k; g.stroke(); }
    if (c.z > 3 && path('rivers')) { g.strokeStyle = C.sea; g.globalAlpha = .55; g.lineWidth = (c.z > 6 ? 1.5 : .8) * r / k; g.stroke(); g.globalAlpha = 1; }
    if (c.z > 2 && path('lakes')) { g.fillStyle = C.sea; g.fill('evenodd'); }
    if (path('borders')) { g.strokeStyle = C.bord; g.globalAlpha = .8; g.lineWidth = 1.1 * r / k; g.setLineDash([5 * r / k, 3 * r / k]); g.stroke(); }
  }
  return el;
} });
const base = new Base({ updateWhenZooming: false }).addTo(map);
for (const [n, z] of [['city', 450], ['sat', 640]]) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = 'none'; }
const swathL = L.layerGroup().addTo(map), aoiL = L.layerGroup().addTo(map), cityL = L.layerGroup().addTo(map);

function cities() {
  cityL.clearLayers(); if (!places) return;
  const me = map.latLngToContainerPoint(S.ring[0]), b = map.getBounds().pad(-.02), z = map.getZoom(), used = [], max = map.getSize().x < 600 ? 16 : 34; let n = 0;
  for (const p of places) {
    if (n >= max || (z < 4 && p[4] < 1500) || (z < 6 && p[4] < 60)) break;
    const lon = p[3] + 360 * Math.round((map.getCenter().lng - p[3]) / 360);
    if (!b.contains([p[2], lon])) continue;
    const q = map.latLngToContainerPoint([p[2], lon]), w = p[0].length * 7.6 + 20;
    if (used.some(u => Math.abs(u.y - q.y) < 20 && q.x < u.x + u.w && u.x < q.x + w)) continue;
    used.push({ x: q.x, y: q.y, w }); n++;
    L.marker([p[2], lon], { pane: 'city', interactive: false, keyboard: false, icon: L.divIcon({ className: 'city', html: esc(p[0]), iconSize: null, iconAnchor: [S.ring.length === 1 && !draft && Math.hypot(q.x - me.x, q.y - me.y) < 15 ? -8 : 3, 8] }) }).addTo(cityL);
  }
}
map.on('moveend', cities);

const vx = (size = 18) => L.divIcon({ className: 'vx', iconSize: [size, size] });
let draft = null, mode = 'point';
function drawAoi() {
  aoiL.clearLayers();
  const R = draft || S.ring, st = { color: '#6fe0d8', weight: 3, fillColor: '#6fe0d8', fillOpacity: .25, interactive: false };
  let shape = null;
  if (R.length > 2) shape = L.polygon(R, st).addTo(aoiL); else if (R.length === 2) shape = L.polyline(R, st).addTo(aoiL);
  if (R.length > 60 || (S.src === 'file' && !draft && R.length > 1)) return;
  R.forEach((p, i) => {
    const m = L.marker(p, { icon: vx(R.length === 1 && !draft ? 22 : 18), draggable: true, title: 'Drag to move' }).addTo(aoiL);
    m.on('drag', e => { R[i] = [e.latlng.lat, e.latlng.lng]; if (shape) shape.setLatLngs(R); });
    m.on('dragend', () => { if (!draft) { S.sel = null; run(); } });
    m.on('click', () => { if (draft && i === 0 && draft.length > 2) finish(); });
  });
}
function setMode(m) {
  mode = m; draft = m === 'area' ? [] : null;
  $('mPoint').setAttribute('aria-pressed', m === 'point'); $('mArea').setAttribute('aria-pressed', m === 'area');
  if (m === 'area') swathL.clearLayers(); else drawSwath();
  tools(); drawAoi();
}
function tools() {
  const d = draft !== null; map.doubleClickZoom[d ? 'disable' : 'enable'](); $('mapbox').classList.toggle('draw', d);
  $('undo').hidden = !d || !draft.length; $('done').hidden = !d || draft.length < 3; $('drawbar').hidden = !d;
  if (d) { const k = 3 - draft.length; $('hint').textContent = !draft.length ? 'Tap the corners of your area.' : k > 0 ? `Tap ${k} more corner${k > 1 ? 's' : ''}.` : 'Add corners, or finish.'; $('toast').hidden = true; }
}
function finish() { const r = draft; draft = null; mode = 'shown'; S.full = false; tools(); setArea(r, false); }
$('mPoint').onclick = () => setMode('point'); $('mArea').onclick = () => setMode('area');
$('undo').onclick = () => { draft.pop(); tools(); drawAoi(); }; $('done').onclick = finish;
map.on('click', e => {
  const p = [e.latlng.lat, e.latlng.lng];
  if (draft) { draft.push(p); tools(); drawAoi(); }
  else if (mode === 'point') setArea([[p[0], O.wrap(p[1])]], false);
});
function setArea(ring, go = true, src = '') {
  S.src = src;
  S.ring = ring; S.sel = null; S.track = null; S.shown = 40; if (ring.length === 1) S.full = false;
  mode = ring.length === 1 ? 'point' : 'shown'; draft = null; tools();
  $('mPoint').setAttribute('aria-pressed', ring.length === 1); $('mArea').setAttribute('aria-pressed', ring.length > 1);
  if (go) ring.length === 1 ? map.setView(ring[0], Math.min(Math.max(map.getZoom(), 5), 7)) : map.fitBounds(L.latLngBounds(ring).pad(.8), { maxZoom: 11 });
  drawAoi(); run(); cities();
}
function drawSwath() {
  swathL.clearLayers(); gtrack = null; trackMarks(); const p = all.find(x => x.key === S.sel); if (!p || draft) return;
  const w = O.swath(p, 230, mid[1]), W = { color: '#fff', interactive: false };
  L.polygon(w.ring, { ...W, weight: 2, fillColor: '#fff', fillOpacity: .24 }).addTo(swathL);
  L.polyline(w.track, { ...W, weight: 1.5, dashArray: '3 7', opacity: .85 }).addTo(swathL);
  gtrack = w.track; gmid = w.ring.slice(0, 29).map((a, i) => { const b = w.ring[57 - i]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }); gname = p.sat; trackMarks();
}

/* The flight-direction arrow and the "Ground track" label both sit on the dashed ground track, placed in screen
   pixels so they stay in view: the arrow a little ahead of the point (or area centre), the label a little behind it. */
let gtrack = null, gmid = null, gname = '', gtMark = null, satMark = null;
function along(P, s) {                                  // point and unit direction at arc length s (px) along a screen polyline
  if (s < 0) return null;
  for (let i = 0, acc = 0; i < P.length - 1; i++) {
    const dx = P[i + 1].x - P[i].x, dy = P[i + 1].y - P[i].y, d = Math.hypot(dx, dy);
    if (d && acc + d >= s) { const f = (s - acc) / d; return { x: P[i].x + dx * f, y: P[i].y + dy * f, tx: dx / d, ty: dy / d, i: f < .5 ? i : i + 1 }; }
    acc += d;
  }
  return null;
}
function nearestS(P, q) {                               // arc length of the point on the polyline closest to q
  let best = 1e18, sBest = 0;
  for (let i = 0, acc = 0; i < P.length - 1; i++) {
    const dx = P[i + 1].x - P[i].x, dy = P[i + 1].y - P[i].y, d2 = dx * dx + dy * dy, d = Math.sqrt(d2);
    const f = d2 ? Math.max(0, Math.min(1, ((q.x - P[i].x) * dx + (q.y - P[i].y) * dy) / d2)) : 0, e = Math.hypot(P[i].x + dx * f - q.x, P[i].y + dy * f - q.y);
    if (e < best) { best = e; sBest = acc + f * d; } acc += d;
  }
  return sBest;
}
function trackMarks() {
  for (const m of [gtMark, satMark]) if (m) m.remove(); gtMark = satMark = null;
  if (!gtrack || !swathL.getLayers().length) return;
  const sz = map.getSize(), P = gtrack.map(g => map.latLngToContainerPoint(g)), me = map.latLngToContainerPoint(mid), s0 = nearestS(P, me);
  const inView = q => q && q.x > 60 && q.x < sz.x - 60 && q.y > 70 && q.y < sz.y - 50;
  const ll = q => map.containerPointToLatLng([q.x, q.y]);
  let a = [130, 220, 320, -130, -220].map(o => along(P, s0 + o)).find(inView), sA = null;
  if (!a) {                                             // the point is far off screen: use the in-view spot nearest the centre
    let best = 1e9; for (let s = 0; s < 2e4; s += 30) { const q = along(P, s); if (!q) break; const e = Math.hypot(q.x - sz.x / 2, q.y - sz.y / 2); if (inView(q) && e < best) { best = e; a = q; sA = s; } }
  }
  if (a) {
    if (sA === null) sA = nearestS(P, a);
    const deg = Math.atan2(a.tx, -a.ty) * 180 / Math.PI; let nx = -a.ty, ny = a.tx;      // a normal to the track on screen
    const c = gmid && gmid[a.i] ? map.latLngToContainerPoint(gmid[a.i]) : null;
    if (c && Math.hypot(c.x - a.x, c.y - a.y) > 10) { if (nx * (c.x - a.x) + ny * (c.y - a.y) > 0) { nx = -nx; ny = -ny; } }   // radar: name away from the imaged strip
    else if (nx < 0) { nx = -nx; ny = -ny; }                                                   // centred swath: name to the right
    const lw = 8.6 * gname.length + 16, lx = a.x + nx * 20 + (nx - 1) * lw / 2, ly = a.y + ny * 20 + (ny - 1) * 12;   // rough label box
    if (lx < 4 || lx + lw > sz.x - 4 || ly < 4 || ly + 24 > sz.y - 4) { nx = -nx; ny = -ny; }                    // would not fit: other side
    satMark = L.marker(ll(a), { pane: 'sat', interactive: false, keyboard: false, icon: L.divIcon({ className: 'sat', iconSize: [0, 0],
      html: `<svg viewBox="-12 -12 24 24" width="24" height="24" style="transform:rotate(${deg.toFixed(1)}deg)" aria-hidden="true"><path d="M0-11 8.5 2.5H3V11H-3V2.5H-8.5Z"/></svg><b style="left:${(nx * 20).toFixed(1)}px;top:${(ny * 20).toFixed(1)}px;transform:translate(${((nx - 1) * 50).toFixed(1)}%,${((ny - 1) * 50).toFixed(1)}%)">${esc(gname)}</b>` }) }).addTo(swathL);
  }
  const g = [-170, -300, -440].map(o => along(P, s0 + o)).concat(a ? [200, 330].map(o => along(P, sA + o)) : [])
    .find(q => inView(q) && Math.hypot(q.x - me.x, q.y - me.y) > 80 && (!a || Math.hypot(q.x - a.x, q.y - a.y) > 140));
  if (!g) return;
  let ang = Math.atan2(g.ty, g.tx) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
  gtMark = L.marker(ll(g), { pane: 'sat', interactive: false, keyboard: false, icon: L.divIcon({ className: 'gt', html: `<span style="transform:translate(-50%,-140%) rotate(${ang.toFixed(1)}deg)">Ground track</span>`, iconSize: [0, 0] }) }).addTo(map);
}
map.on('moveend zoomend', trackMarks);

/* ---------- land test ---------- */
function onLand(lat, lon) {
  if (!land) return true; lon = O.wrap(lon);
  for (const q of land) {
    if (lon < q.b[0] || lon > q.b[2] || lat < q.b[1] || lat > q.b[3]) continue;
    let c = false;
    for (const r of q.r) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], e = r[j]; if ((a[1] > lat) !== (e[1] > lat) && lon < (e[0] - a[0]) * (lat - a[1]) / (e[1] - a[1]) + a[0]) c = !c; }
    if (c) return true;
  }
  return false;
}
function isSea(pts) {                                     // no land within about 20 km of any sample
  const take = pts.length > 14 ? pts.filter((_, i) => i % Math.ceil(pts.length / 14) === 0) : pts;
  return !take.some(([a, b]) => onLand(a, b) || (pts.length < 4 && [0, 1, 2, 3, 4, 5, 6, 7].some(k => onLand(a + .18 * Math.cos(k * Math.PI / 4), b + .18 * Math.sin(k * Math.PI / 4) / Math.max(.1, Math.cos(a * Math.PI / 180))))));
}

/* ---------- compute and render ---------- */
function run() {
  const [a, b] = range = period(); $('from').value = S.from; $('to').value = S.to;
  const bad = !(b > a) ? 'The end date must be after the start date.' : b - a > 400 * DAY ? 'Please choose a period of up to 400 days.' : '';
  $('dmsg').textContent = bad; $('dmsg').hidden = !bad;
  const pts = O.sample(S.ring); sea = isSea(pts); mid = pts[0];
  all = bad ? [] : O.passes(pts, a, b, Object.keys(O.SATS), [plan, esa]);
  save(KEY, keep()); render(); toHash(); live();
}
function filtered() {
  return all.filter(p => S.groups[p.group] && (!S.track || (S.track.mis === p.mis && S.track.n === p.track)) && (!S.full || p.share > .995) && (!S.sure || p.st[0] === 'yes'));
}
const col = g => `--c:var(--${g})`;
const trackWord = p => p.mis === 'L' ? `path ${p.track}, row ${p.row}` : p.mis === 'N' ? `track ${p.track}` : `orbit ${p.track}`;
const modeWord = p => p.mis === 'S1' && p.known ? `, ${p.mode}` : '';
const deg = p => p.ang[1] - p.ang[0] < 1.5 ? `${Math.round((p.ang[0] + p.ang[1]) / 2)}°` : `${p.cross0 ? 0 : Math.round(p.ang[0])}–${Math.round(p.ang[1])}°`;
function nearest() {
  const [a, b] = mid; if (!places) return '';
  let best = null, d = 1e9; const c = Math.cos(a * Math.PI / 180);
  for (const p of places) { const e = Math.hypot(p[2] - a, O.wrap(p[3] - b) * c) * 111; if (e - Math.log(p[4] + 1) * 1.5 < d) { d = e - Math.log(p[4] + 1) * 1.5; best = [p, e]; } }
  return !best || best[1] > 250 ? '' : best[1] < 6 ? best[0][0] : `${Math.round(best[1])} km from ${best[0][0]}`;
}
const coord = ([a, b]) => `${Math.abs(a).toFixed(2)}° ${a < 0 ? 'S' : 'N'}, ${Math.abs(b).toFixed(2)}° ${O.wrap(b) < 0 ? 'W' : 'E'}`;
function ago(ms) { const m = Math.round(Math.abs(ms) / 6e4), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`; }

function heroWx(p) {                                  // one weather phrase for the next pass
  const w = p.wx; if (!w) return '';
  if (!O.MIS[p.mis].sar) return w.cloud == null ? '' : ` Cloud forecast ${Math.round(w.cloud)}%.`;
  return w.temp == null ? '' : ` Forecast ${neg(String(Math.round(w.temp)))} °C, ${w.pr == null || w.pr < 0.05 ? 'dry' : w.pr.toFixed(1) + ' mm of rain or snow'}.`;
}
function hero() {
  const now = Date.now(), up = view.find(p => p.t > now && p.st[0] !== 'no'), n = nearest(), area = S.ring.length > 1;
  $('where').textContent = `${area ? 'Your area' : n || 'Your point'}${area && n ? `, ${n.includes('km') ? '' : 'at '}${n}` : ''} · ${coord(mid)}`;
  if (up) { $('next').textContent = `${dayName(up.t)}, ${hm(up.t)}`; $('until').innerHTML = `${range[0] > now ? 'First' : 'Next'}: <strong>${esc(up.sat)}</strong> in ${ago(up.t - now)}. ${esc(up.st[1])}.${heroWx(up)}`; }
  else if (view.length) { const p = view[view.length - 1]; $('next').textContent = `${view.length} ${view.length === 1 ? 'pass' : 'passes'}`; $('until').innerHTML = `${p.t < now ? 'Latest' : 'Last'}: <strong>${esc(p.sat)}</strong>, ${dayName(p.t)}, ${hm(p.t)}.`; }
  else { $('next').textContent = 'No passes'; $('until').textContent = 'Try a longer period or more satellites.'; }
}
function timeline() {
  const [a, b] = range, days = (b - a) / DAY, W = Math.max(200, $('tl').clientWidth - 172), step = [1, 2, 3, 5, 7, 10, 14, 30, 60, 90].find(s => W * s / days > 50) || 120, pc = t => ((t - a) / (b - a) * 100).toFixed(2);
  let ax = ''; for (let d = ymd(a); ; d = addDays(d, step)) { const t = start(d); if (t > b - (b - a) * .07) break; if (t >= a) ax += `<b style="left:${pc(t)}%">${fmt(t, { day: 'numeric', month: 'short' })}</b>`; }
  const now = Date.now(), nl = now > a && now < b ? `<s class="now" style="left:${pc(now)}%"></s>` : '';
  const first = start(addDays(ymd(a), 1)), off = (first - a) / (b - a) * 100;
  $('tl').classList.toggle('dense', days > 45);
  $('tl').innerHTML = `<div class="axis"><span></span><div>${ax}</div></div>` + GROUPS.map(([g, n]) =>
    `<div class="lane${S.groups[g] ? '' : ' off'}" style="${col(g)}"><button class="mis" data-g="${g}" aria-pressed="${!!S.groups[g]}" aria-label="${n}, ${all.filter(p => p.group === g).length} passes"><i></i>${n}<em>${all.filter(p => p.group === g).length}</em></button><div class="trk">${nl}${view.filter(p => p.group === g).map(p => `<button class="${p.st[0]}${p.key === S.sel ? ' on' : ''}" data-k="${p.key}" style="left:${pc(p.t)}%" aria-label="${esc(p.sat)}, ${dayName(p.t)} ${hm(p.t)}, ${esc(p.st[1])}" title="${esc(p.sat)}, ${dayName(p.t)} ${hm(p.t)}"></button>`).join('')}</div></div>`).join('') +
    `<ul class="key"><li><i></i>Expected or planned</li><li><i class="maybe"></i>Depends on plan</li><li><i class="no"></i>Unlikely or not planned</li></ul>`;
  const tr = $('tl').querySelectorAll('.trk'); if (days <= 45) tr.forEach(t => { t.style.backgroundImage = 'none'; for (let x = off; x < 100; x += 100 / days) { const i = document.createElement('s'); i.style.cssText = `position:absolute;top:0;bottom:0;width:1px;background:var(--line);left:${x}%`; t.prepend(i); } }); else tr.forEach(t => t.style.backgroundImage = 'none');
}
function links(p) {
  const c = mid, la = c[0].toFixed(3), lo = O.wrap(c[1]).toFixed(3), d = iso(p.t).slice(0, 10), A = (h, t) => `<a class="lnk" target="_blank" rel="noopener" href="${esc(h)}">${t}</a>`;
  if (p.t < Date.now()) {
    if (p.mis === 'S2') return A(`https://browser.dataspace.copernicus.eu/?zoom=9&lat=${la}&lng=${lo}&datasetId=S2_L2A_CDAS&fromTime=${d}T00%3A00%3A00.000Z&toTime=${d}T23%3A59%3A59.999Z&layerId=1_TRUE_COLOR&cloudCoverage=100`, 'See it in Copernicus Browser');
    if (p.mis === 'L' && p.arch && p.arch.length) return A(`https://radiantearth.github.io/stac-browser/#/external/earth-search.aws.element84.com/v1/collections/landsat-c2-l2/items/${encodeURIComponent(p.arch[0].id)}`, 'Scene record');
    if (p.mis === 'L') return A(`https://landsatlook.usgs.gov/stac-server/collections/landsat-c2l1/items?bbox=${(la - .02).toFixed(3)},x&limit=10`.replace(/bbox=.*?&/, `bbox=${(lo - .02).toFixed(3)},${(la - .02).toFixed(3)},${(+lo + .02).toFixed(3)},${(+la + .02).toFixed(3)}&`) + `&datetime=${d}T00:00:00Z/${d}T23:59:59Z`, 'USGS scene record (JSON)');
    return A(`https://search.asf.alaska.edu/#/?searchType=Geographic%20Search&dataset=${p.mis === 'N' ? 'NISAR' : 'SENTINEL-1'}&polygon=POINT(${lo}%20${la})&start=${d}T00:00:00Z&end=${d}T23:59:59Z&resultsLoaded=true&zoom=6&center=${lo},${la}`, 'Find it in ASF Vertex');
  }
  if (p.mis === 'S1' || p.mis === 'S2') return '';
  return p.mis === 'N' ? A('https://nisar-docs.asf.alaska.edu/observation-plan/', 'NISAR observation plan') : '';
}
function strip(p) {                                   // where the swath lies relative to the ground track (the dashed line)
  const m = O.MIS[p.mis], b = m.modes[p.mode] || m.modes.IW || Object.values(m.modes)[0], km = x => Math.round(Math.abs(x) * 111.2), w = km(b[1] - b[0]);
  if (!m.sar) return `${w} km wide, centred on the ground track (the dashed line on the map)`;
  const right = m.side > 0, east = right === p.asc;
  return `${km(b[0])}–${km(b[1])} km ${east ? 'east' : 'west'} of the ground track (the dashed line on the map), ${w} km wide. The radar looks to the ${right ? 'right' : 'left'} of its flight path.`;
}
function box(p) {
  const sar = O.MIS[p.mis].sar, cyc = O.MIS[p.mis].days, rep = [];
  O.passes([mid], p.t + DAY / 2, p.t + 2.1 * cyc * DAY, Object.keys(O.SATS).filter(i => O.SATS[i].mis === p.mis), [esa]).forEach(x => { if (x.track === p.track && x.asc === p.asc && x.known !== false && rep.length < 4) rep.push(`${fmt(x.t, { day: 'numeric', month: 'short' })} (${x.id})`); });
  const alt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC' }).format(p.t);
  const rows = [['UTC time', `${alt}, ${iso(p.t).slice(0, 10)}`], ['Direction', `${p.asc ? 'Ascending, heading north' : 'Descending, heading south'}`],
    [p.mis === 'L' ? 'Path and row' : p.mis === 'N' ? 'Track' : 'Relative orbit', p.mis === 'L' ? `${p.track} / ${p.row}` : `${p.track}${p.mis === 'S1' ? `, mode ${p.mode}` : ''}`],
    [sar ? 'Incidence angle' : 'View angle', deg(p) + (sar ? '' : ' from overhead')], ['Imaged strip', strip(p)]];
  if (S.ring.length > 1) rows.push(['Area covered', p.share > .995 ? 'All of it' : `About ${Math.max(1, Math.round(p.share * 100))}%`]);
  if (p.sun !== null) rows.push(['Sun height', `${p.sun.toFixed(0)}°`]);
  if (rep.length) rows.push(['Same track again', rep.join(', ')]);
  rows.push(...wxRows(p)); const an = archNote(p);
  return `<div class="box"><dl>${rows.map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl><p>${esc(p.st[2])}${p.edge < 5 && S.ring.length === 1 ? ' Your point is within 5 km of the swath edge, so it may just miss the image.' : ''}</p>${an ? `<p>${esc(an)}</p>` : ''}${archHtml(p)}${p.wx ? `<p class="arc">Weather from <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>, ${p.t > Date.now() ? 'forecast' : 'model data'} for the ${S.ring.length > 1 ? 'area’s centre' : 'point'}.</p>` : ''}<div class="row">${links(p)}<button class="lnk" data-track="1">Only this ${p.mis === 'L' ? 'path' : 'track'}</button></div></div>`;
}
function list() {
  let day = '', h = '';
  for (const p of view.slice(0, S.shown)) {
    const d = longDay(p.t); if (d !== day) { h += `<h3 class="day">${d}</h3>`; day = d; }
    const on = p.key === S.sel;
    h += `<div class="ps${on ? ' on' : ''}" style="${col(p.group)}" id="r-${p.key}"><button data-k="${p.key}" aria-expanded="${on}"><time>${hm(p.t)}</time><span class="n"><i class="${p.st[0]}"></i>${esc(p.sat)}</span><span class="s ${p.st[0]}">${esc(p.st[1])}</span><span class="m">${p.asc ? 'Ascending' : 'Descending'}, ${trackWord(p)}${modeWord(p)}, ${O.MIS[p.mis].sar ? 'incidence' : 'view'} ${deg(p)}${S.ring.length > 1 ? `, covers ${p.share > .995 ? 'all' : Math.max(1, Math.round(p.share * 100)) + '%'}` : ''}</span>${wxLine(p) ? `<span class="w">${esc(wxLine(p))}</span>` : ''}</button>${on ? box(p) : ''}</div>`;
  }
  if (!view.length && all.length) h = '<p class="empty">No passes match these filters.</p>';
  if (!view.length && !all.length) h = '<p class="empty">Nothing to show for this period.</p>';
  if (view.length > S.shown) h += `<button class="chip more" id="more">Show ${Math.min(80, view.length - S.shown)} more</button>`;
  $('list').innerHTML = h; $('count').textContent = `${view.length} ${view.length === 1 ? 'pass' : 'passes'}`;
}
function render() {
  attach(); for (const p of all) p.st = status(p);
  view = filtered();
  if (!view.some(p => p.key === S.sel)) { const now = Date.now(); S.sel = (view.find(p => p.t > now && p.st[0] !== 'no') || view.find(p => p.st[0] !== 'no') || view[0] || {}).key || null; }
  $('presets').innerHTML = PRE.map(([k, n]) => `<button class="chip" data-p="${k}" aria-pressed="${S.preset === k}">${n}</button>`).join('');
  $('filters').innerHTML = `<button class="chip" data-f="sure" aria-pressed="${S.sure}">Expected only</button>` + (S.ring.length > 1 ? `<button class="chip" data-f="full" aria-pressed="${S.full}">Whole area covered</button>` : '') + (S.track ? `<button class="chip" data-f="track" aria-pressed="true">Only ${S.track.mis === 'L' ? 'path' : 'track'} ${S.track.n} ✕</button>` : '');
  $('tz').textContent = S.utc ? 'UTC' : 'Local'; hero(); timeline(); list(); drawSwath(); mini();
}
function pick(k, scroll) {
  S.sel = k; mini(); const i = view.findIndex(p => p.key === k); if (i >= S.shown) S.shown = i + 10;
  timeline(); list(); drawSwath(); if (map.getZoom() > 7) map.setView(mid, 6);
  if (scroll) { const e = $('r-' + k); e && e.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }
}

/* ---------- phone layout: hide the panel for a full-screen map ---------- */
let bare = !!(load(KEY + '-ui') || {}).bare;
function mini() { const p = all.find(x => x.key === S.sel); $('mini').textContent = p ? `${p.id === 'NI' ? 'NISAR' : p.id}, ${fmt(p.t, Math.abs(p.t - Date.now()) < 6 * DAY ? { weekday: 'short' } : { day: 'numeric', month: 'short' })} ${hm(p.t)}` : ''; }
function setBare(b) {
  bare = b; document.body.classList.toggle('full', b); $('ptog').textContent = b ? 'Show info' : 'Hide info'; $('ptog').setAttribute('aria-expanded', String(!b));
  save(KEY + '-ui', { bare: b });
}
$('ptog').onclick = () => setBare(!bare);
setBare(bare);
map.on('resize', () => { cities(); trackMarks(); });

/* ---------- events ---------- */
$('presets').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { S.preset = b.dataset.p; S.sel = null; S.shown = 40; run(); } };
$('filters').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; const f = b.dataset.f; if (f === 'track') S.track = null; else S[f] = !S[f]; render(); };
$('from').onchange = $('to').onchange = () => { if (!$('from').value || !$('to').value) return; S.preset = null; S.from = $('from').value; S.to = $('to').value; S.sel = null; S.shown = 40; run(); };
$('tz').onclick = () => { S.utc = !S.utc; run(); };
$('tl').onclick = e => { const g = e.target.closest('[data-g]'); if (g) { const k = g.dataset.g; S.groups[k] = S.groups[k] ? 0 : 1; save(KEY, keep()); render(); toHash(); const f = $('tl').querySelector(`[data-g=${k}]`); f && f.focus({ preventScroll: true }); return; } const b = e.target.closest('[data-k]'); if (b) pick(b.dataset.k, true); };
$('list').onclick = e => {
  if (e.target.id === 'more') { S.shown += 80; return list(); }
  if (e.target.closest('[data-track]')) { const p = all.find(x => x.key === S.sel); S.track = { mis: p.mis, n: p.track }; return render(); }
  const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k;
  if (k === S.sel) { b.parentNode.classList.toggle('on'); const x = b.parentNode.querySelector('.box'); if (x) x.hidden = !x.hidden; b.setAttribute('aria-expanded', !x || !x.hidden); } else pick(k, false);
};

/* ---------- search and area input ---------- */
/* ---------- reading areas: GeoJSON, KML/KMZ, WKT and shapefiles ---------- */
const ext = n => n.split('.').pop().toLowerCase(), stem = n => n.split('/').pop().replace(/\.[^.]*$/, '').toLowerCase(), utf = d => new TextDecoder().decode(d);
function geoms(t) {                                   // outer rings and points as [x, y] (lon, lat) from GeoJSON, KML or WKT text
  t = t.trim(); const rings = [], pts = []; let m;
  if (t[0] === '{') { const walk = g => { if (!g) return; const c = g.coordinates; if (g.type === 'FeatureCollection') g.features.forEach(walk); else if (g.type === 'Feature') walk(g.geometry); else if (g.type === 'GeometryCollection') g.geometries.forEach(walk); else if (g.type === 'Polygon') rings.push(c[0]); else if (g.type === 'MultiPolygon') c.forEach(p => rings.push(p[0])); else if (g.type === 'Point') pts.push(c); else if (g.type === 'MultiPoint') pts.push(...c); }; walk(JSON.parse(t)); }
  else if (t[0] === '<') { const d = new DOMParser().parseFromString(t, 'text/xml'); for (const c of d.getElementsByTagName('coordinates')) { if (c.closest && c.closest('innerBoundaryIs')) continue; const r = c.textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)); r.length > 2 ? rings.push(r) : pts.push(r[0]); } }
  else if ((m = t.match(/^(?:SRID=\d+;)?\s*POINT\s*Z?\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i))) pts.push([+m[1], +m[2]]);
  else if (/POLYGON/i.test(t)) for (const x of t.matchAll(/\(\s*((?:-?[\d.]+(?:\s+-?[\d.]+)+\s*,?\s*)+)\)/g)) rings.push(x[1].trim().split(/\s*,\s*/).map(s => s.split(/\s+/).map(Number)));
  return { rings, pts };
}
function readShp(u) {                                 // ESRI shapefile geometry: polygons and points
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), rings = [], pts = [], P = [5, 15, 25], Q = [1, 11, 21], M = [8, 18, 28]; let o = 100;
  if (v.byteLength < 100 || v.getInt32(0) !== 9994) throw { msg: 'The .shp file is not a shapefile.' };
  while (o + 12 <= v.byteLength) {
    const len = v.getInt32(o + 4) * 2, c = o + 8; if (c + len > v.byteLength) break; const t = v.getInt32(c, true);
    if (P.includes(t)) {
      const np = v.getInt32(c + 36, true), n = v.getInt32(c + 40, true), p0 = c + 44 + 4 * np;
      for (let k = 0; k < np; k++) { const a = v.getInt32(c + 44 + 4 * k, true), b = k < np - 1 ? v.getInt32(c + 48 + 4 * k, true) : n, r = []; for (let j = a; j < b; j++) r.push([v.getFloat64(p0 + 16 * j, true), v.getFloat64(p0 + 16 * j + 8, true)]); rings.push(r); }
    }
    else if (Q.includes(t)) pts.push([v.getFloat64(c + 4, true), v.getFloat64(c + 12, true)]);
    else if (M.includes(t)) { const n = v.getInt32(c + 36, true); for (let j = 0; j < n; j++) pts.push([v.getFloat64(c + 40 + 16 * j, true), v.getFloat64(c + 48 + 16 * j, true)]); }
    o = c + len;
  }
  return { rings, pts };
}
async function unzip(ab) {                            // the files in a .zip or .kmz that can hold geometry
  const v = new DataView(ab), u = new Uint8Array(ab), out = []; let e = -1;
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw { msg: 'The zip file could not be read.' };
  if (!('DecompressionStream' in window)) throw { msg: 'This browser cannot open zip files. Choose the .shp and .prj files instead.' };
  let o = v.getUint32(e + 16, true);
  for (let k = v.getUint16(e + 10, true); k > 0 && v.getUint32(o, true) === 0x02014b50; k--) {
    const m = v.getUint16(o + 10, true), cs = v.getUint32(o + 20, true), nl = v.getUint16(o + 28, true), lo = v.getUint32(o + 42, true), name = utf(u.subarray(o + 46, o + 46 + nl));
    o += 46 + nl + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
    if (/(^|\/)(__MACOSX|\._)/.test(name) || !['shp', 'prj', 'kml', 'geojson', 'json', 'wkt', 'txt'].includes(ext(name))) continue;
    const s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), d = u.subarray(s, s + cs);
    if (m === 0) out.push({ name, data: d });
    else if (m === 8) out.push({ name, data: new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
  }
  return out;
}
let projLib = null;
const proj = () => projLib || (projLib = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'proj4.js'; s.onload = () => ok(window.proj4); s.onerror = () => { projLib = null; no(); }; document.head.append(s); }));
const isLL = q => Math.abs(q[0]) <= 360 && Math.abs(q[1]) <= 90;
function hull(P) {                                    // convex hull of [x, y] points
  const p = P.map(q => [+q[0], +q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), L = [], U = [];
  for (const q of p) { while (L.length > 1 && x(L[L.length - 2], L[L.length - 1], q) <= 0) L.pop(); L.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (U.length > 1 && x(U[U.length - 2], U[U.length - 1], q) <= 0) U.pop(); U.push(q); }
  return L.slice(0, -1).concat(U.slice(0, -1));
}
function pickArea({ rings, pts }) {                   // the one area to compute for: { ring: [[lat, lon]...], note }
  rings = rings.filter(r => r.length > 2); const all = rings.length ? rings.flat() : pts;
  if (!all.length) throw { msg: 'No polygon or point was found in it.' };
  if (!all.every(q => q && isFinite(q[0]) && isFinite(q[1]) && isLL(q))) throw { msg: 'Its coordinates are not longitude and latitude (WGS 84).' };
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of all) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const n = rings.length || pts.length, near = y1 - y0 < 3 && (x1 - x0) * Math.cos((y0 + y1) / 2 * Math.PI / 180) < 3, what = rings.length ? 'polygons' : 'points';
  if (!rings.length && pts.length === 1) return { ring: [[+pts[0][1], +pts[0][0]]], note: 'a point' };
  if (rings.length === 1) return { ring: clean(rings[0]), note: '1 polygon' };
  if (near && all.length > 2) return { ring: clean(hull(all)), note: `${n} ${what}, so the area is the outline around all of them` };
  if (rings.length) return { ring: clean(big(rings)), note: `${n} polygons too far apart for one outline, so the largest is used` };
  return { ring: [[+pts[0][1], +pts[0][0]]], note: `${n} points too far apart for one outline, so the first is used` };
}
async function loadFiles(list) {
  const items = [];
  for (const f of list) { const e = ext(f.name), d = await f.arrayBuffer(); if (e === 'zip' || e === 'kmz') items.push(...await unzip(d)); else items.push({ name: f.name, data: new Uint8Array(d) }); }
  const shps = items.filter(i => ext(i.name) === 'shp'), prjs = items.filter(i => ext(i.name) === 'prj'), g = { rings: [], pts: [] };
  if (!shps.length) { const t = items.find(i => ['kml', 'geojson', 'json', 'wkt', 'txt'].includes(ext(i.name))) || items[0]; if (!t) throw { msg: 'No polygon or point was found in it.' }; return pickArea(geoms(utf(t.data))); }
  for (const s of shps) {
    const r = readShp(s.data), pr = prjs.find(i => stem(i.name) === stem(s.name)) || (prjs.length === 1 ? prjs[0] : null), wkt = pr ? utf(pr.data).trim() : '';
    if (wkt && !/^GEOGCS/i.test(wkt)) {
      let f; try { const P = (await proj())(wkt, 'EPSG:4326'); f = q => P.forward([q[0], q[1]]); f(r.rings[0]?.[0] || r.pts[0] || [0, 0]); } catch { throw { msg: 'The coordinate system in its .prj file could not be read.' }; }
      r.rings = r.rings.map(x => x.map(f)); r.pts = r.pts.map(f);
    } else if (!wkt && ![...r.rings.flat(), ...r.pts].every(isLL)) throw { msg: 'The shapefile has no .prj file, so its coordinate system is unknown. Choose the .shp and .prj together, or zip them.' };
    g.rings.push(...r.rings); g.pts.push(...r.pts);
  }
  return pickArea(g);
}
let toastT = 0;
function toast(m, ms = 6000) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }
async function useFiles(input, onMap) {
  const fs = [...input.files], names = fs.map(f => f.name).join(', '); input.value = ''; if (!fs.length) return;
  if (onMap) $('hint').textContent = 'Reading the file…';
  try { const r = await loadFiles(fs), m = `Loaded ${names}: ${r.note}.`; setArea(r.ring, true, 'file'); $('amsg').textContent = m; toast(m); }
  catch (e) { const m = `Could not use ${names}. ${(e && e.msg) || 'No polygon or point was found in it.'}`; $('amsg').textContent = m; if (onMap && draft) $('hint').textContent = m; else toast(m, 9000); }
}
const big = rs => { const ar = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)); return rs.sort((a, b) => ar(b) - ar(a))[0]; };
const clean = r => { const o = r.map(p => [+p[1], +p[0]]); if (o.length > 3 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop(); return o; };
const parseArea = t => pickArea(geoms(t)).ring;
let hits = [];
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const country = (() => { let d; try { d = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {} return c => { try { return d.of(c); } catch { return c; } }; })();
function search() {
  const v = $('q').value.trim(), m = v.match(/^(-?\d{1,2}(?:[.,]\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([EW])?$/i); hits = [];
  if (m) { let a = +m[1].replace(',', '.'), b = +m[3].replace(',', '.'); if (/s/i.test(m[2] || '')) a = -a; if (/w/i.test(m[4] || '')) b = -b; if (Math.abs(a) <= 90 && Math.abs(b) <= 180) hits = [[coord([a, b]), 'Go to point', [[a, b]]]]; }
  else if (/^[{<]|^(SRID|POINT|POLYGON|MULTIPOLYGON)/i.test(v)) { try { const r = parseArea(v); hits = [[r.length === 1 ? 'Use this point' : `Use this area, ${r.length} corners`, '', r]]; } catch { hits = [['That geometry could not be read', '', null]]; } }
  else if (v.length > 1 && places) { const n = norm(v), A = [], B = []; for (const p of places) { const x = p[5] || (p[5] = norm(p[0])); if (x.startsWith(n)) A.push(p); else if (B.length < 7 && x.includes(n)) B.push(p); if (A.length > 6) break; } hits = A.concat(B).slice(0, 7).map(p => [p[0], country(p[1]), [[p[2], p[3]]]]); if (!hits.length) hits = [['No town found', 'Try coordinates', null]]; }
  $('hits').hidden = !hits.length; $('hits').innerHTML = hits.map((h, i) => `<li><button data-i="${i}">${esc(h[0])}<span>${esc(h[1])}</span></button></li>`).join('');
}
const go = i => { const h = hits[i]; if (!h || !h[2]) return; $('hits').hidden = true; $('q').value = ''; $('q').blur(); setArea(h[2]); };
$('q').oninput = search; $('q').onfocus = search; $('q').onkeydown = e => { if (e.key === 'Enter') go(0); if (e.key === 'Escape') $('hits').hidden = true; if (e.key === 'ArrowDown') { const b = $('hits').querySelector('button'); b && b.focus(); } };
$('hits').onclick = e => { const b = e.target.closest('[data-i]'); if (b) go(+b.dataset.i); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('.find')) $('hits').hidden = true; });
L.DomEvent.disableClickPropagation(document.querySelector('.find')); L.DomEvent.disableClickPropagation(document.querySelector('.tools')); for (const id of ['drawbar', 'toast']) L.DomEvent.disableClickPropagation($(id));
$('farea').onchange = e => useFiles(e.target, false);
$('farea2').onchange = e => useFiles(e.target, true);

/* ---------- ESA plans ---------- */
function parsePlan(text, file) {
  const d = new DOMParser().parseFromString(text, 'text/xml'), out = {}, title = (d.getElementsByTagName('name')[0] || {}).textContent || '';
  const guess = ((file + ' ' + title).match(/s[12][a-d]/i) || [''])[0].toUpperCase(), T = s => Date.parse(s.trim().replace(' ', 'T').replace(/Z$/, '').slice(0, 23) + 'Z');
  for (const p of d.getElementsByTagName('Placemark')) {
    const v = {}; for (const x of p.getElementsByTagName('Data')) v[x.getAttribute('name')] = x.textContent.trim(); for (const x of p.getElementsByTagName('SimpleData')) v[x.getAttribute('name')] = x.textContent.trim();
    const a = T(v.ObservationTimeStart || ''), b = T(v.ObservationTimeStop || ''), id = (v.SatelliteId || guess).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!a || !b || !O.SATS[id] || /CAL|DARK|VIC/i.test(v.Mode || '')) continue;
    (out[id] = out[id] || { takes: [] }).takes.push([a, b, (v.Mode || '').toUpperCase(), v.Polarisation || '']);
  }
  for (const k in out) { const t = out[k].takes; out[k].cov = [[Math.min(...t.map(x => x[0])), Math.max(...t.map(x => x[1]))]]; }
  return out;
}
function planNote(extra = '') {
  const k = Object.keys(plan), f = t => fmt(t, { day: 'numeric', month: 'short' }), end = i => Math.max(...esa[i].cov.map(c => c[1])); $('clrplan').hidden = !k.length;
  if (esaAt) $('auto').textContent = `Last refreshed ${fmt(esaAt, { day: 'numeric', month: 'long', year: 'numeric' })}. Known until: ${Object.keys(esa).map(i => `${O.SATS[i].name} ${f(end(i))}`).join(', ')}.`;
  $('plans').textContent = extra + (k.length ? 'Your files: ' + k.map(i => `${O.SATS[i].name}, ${f(plan[i].cov[0][0])} to ${f(plan[i].cov[0][1])}`).join('; ') + '.' : '');
}
function readEsa(t) {                                    // plans.csv, made from ESA's KML files
  const out = {}; for (const l of t.split('\n').slice(1)) {
    const [id, a, b, m, pol] = l.split(';'); if (!b) continue;
    if (id === 'INFO') { esaAt = a * 1000; continue; }
    if (!O.SATS[id]) continue; const o = out[id] = out[id] || { cov: [], takes: [] };
    m === 'COVER' ? o.cov.push([a * 1000, b * 1000]) : o.takes.push([a * 1000, b * 1000, m, pol]);
  } return out;
}
$('fplan').onchange = async e => {
  let bad = 0; for (const f of e.target.files) { $('plans').textContent = `Reading ${f.name}…`; try { const r = parsePlan(await f.text(), f.name); if (!Object.keys(r).length) bad++; Object.assign(plan, r); } catch { bad++; } }
  e.target.value = ''; save(KEY + '-plan', plan); planNote(bad ? `${bad} file${bad > 1 ? 's' : ''} held no ESA acquisitions. ` : ''); run();
};
$('clrplan').onclick = () => { plan = {}; save(KEY + '-plan', plan); planNote(); run(); };

/* ---------- fetching newer plans ----------
   ESA's server sends no CORS headers, so a page cannot read its files. On GitHub Pages a GitHub Actions workflow
   (update-plans.yml) rebuilds plans.csv every Monday and when someone presses Run workflow. The page's button opens
   that workflow's page, then polls for the new file. The copy kept as a Claude artifact has no updater: it links here. */
const WEB = !window.claude;
const REPO = (() => { const h = location.hostname, p = location.pathname.split('/')[1]; return h.endsWith('.github.io') ? `${h.split('.')[0]}/${p || h}` : 'agrisB/overpass'; })();
const FLOW = `https://github.com/${REPO}/actions/workflows/update-plans.yml`, SITE = `https://${REPO.split('/')[0].toLowerCase()}.github.io/${REPO.split('/')[1]}/`;
const OLD = 8 * DAY, LATE = 15 * 6e4;
const ask = { at: 0, hush: 0, seen: 0, ...load(KEY + '-ask') };
const put = o => { Object.assign(ask, o); save(KEY + '-ask', ask); };
function fresh() {
  const now = Date.now(), age = now - esaAt, n = Math.floor(age / DAY), run = ask.at && ask.at > esaAt, late = run && now - ask.at > LATE; let t = '', go = '', no = '';
  if (!WEB || !esaAt) t = '';
  else if (run && !late) { t = 'On GitHub, open Run workflow and press the green Run workflow button. The new plans appear here about 3 minutes later.'; go = 'Open GitHub'; no = 'Cancel'; }
  else if (late) { t = 'No new plans have arrived. On GitHub, check whether the workflow ran and if it failed.'; go = 'Open GitHub'; no = 'Dismiss'; }
  else if (ask.at && ask.seen < esaAt) { t = `ESA’s plans are up to date, refreshed at ${hm(esaAt)}.`; no = 'OK'; }
  else if (age > OLD && now > ask.hush) { t = `ESA’s plans here are ${n} days old, so the weekly update may have failed. Update them on GitHub?`; go = 'Update on GitHub'; no = 'Not now'; }
  $('fresh').hidden = !ask.remind || !t; $('ftxt').textContent = t; $('fgo').hidden = !go; $('fgo').textContent = go; $('fno').hidden = !no; $('fno').textContent = no;
  $('fnow').hidden = !WEB; $('fnow').disabled = !!(run && !late); $('fnow').textContent = run && !late ? 'Waiting for GitHub…' : 'Update plans on GitHub';
  $('tremind').hidden = !WEB; $('remind').checked = !!ask.remind; $('fother').hidden = WEB;
  poll(WEB && run && !late);
}
let pollT = 0;
function poll(on) {                                   // after a GitHub run is asked for, look for the new file every 30 s
  if (!on) { clearInterval(pollT); pollT = 0; return; } if (pollT) return;
  pollT = setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    try { const t = await (await fetch('plans.csv?t=' + Date.now(), { cache: 'no-store' })).text(), m = t.match(/\nINFO;(\d+)/);
      if (m && m[1] * 1000 > esaAt) { esa = readEsa(t); for (const i in esa) if (!esa[i].cov.length) delete esa[i]; planNote(); S.sel = null; run(); fresh(); } } catch {}
  }, 3e4);
}
function openFlow() { const a = document.createElement('a'); a.href = FLOW; a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove(); put({ at: Date.now() }); fresh(); }
$('fgo').onclick = $('fnow').onclick = openFlow;
$('remind').onchange = e => { put({ remind: e.target.checked, hush: 0 }); fresh(); };
$('fno').onclick = () => { if (ask.at && ask.at > esaAt) put({ at: 0, hush: Date.now() + DAY }); else if (ask.at && ask.seen < esaAt) put({ at: 0, seen: esaAt }); else put({ hush: Date.now() + DAY }); fresh(); };
$('priv').textContent = WEB ? 'The app keeps your point or area in this browser. To look up weather and archive scenes, it sends their coordinates to Open-Meteo, Earth Search and ASF.' : 'Nothing you draw leaves your browser.';
$('src').hidden = false; $('src').innerHTML = `Code and plan updates: <a href="https://github.com/${esc(REPO)}" target="_blank" rel="noopener">github.com/${esc(REPO)}</a>.`;
$('fother').innerHTML = `This copy is not updated. For plans refreshed every week, use the app at <a href="${esc(SITE)}" target="_blank" rel="noopener">${esc(SITE.replace('https://', '').replace(/\/$/, ''))}</a>.`;
fresh();

/* ---------- live data, GitHub version only: shareable links, archive check, weather ----------
   Claude artifacts cannot reach other sites, so all of this is off there (WEB is false). */
const ES = 'https://earth-search.aws.element84.com/v1', ASF = 'https://api.daac.asf.alaska.edu/services/search/param';
const SAT = { 'sentinel-2a': 'S2A', 'sentinel-2b': 'S2B', 'sentinel-2c': 'S2C', 'landsat-8': 'L8', 'landsat-9': 'L9', 'sentinel-1a': 'S1A', 'sentinel-1b': 'S1B', 'sentinel-1c': 'S1C', 'sentinel-1d': 'S1D', nisar: 'NI' };
const LAG = { S1: 3 * DAY, S2: 3 * DAY, L: 21 * DAY, N: 14 * DAY };
const ARC = { key: '', res: {}, state: {} }, WX = { key: '', hours: new Map(), got: new Set(), state: '' };
const ymdU = t => new Date(t).toISOString().slice(0, 10), https = u => typeof u === 'string' && u.startsWith('https://') ? u : '';
function bbox() {
  if (S.ring.length === 1) { const [a, b] = S.ring[0], lo = O.wrap(b); return [lo - 5e-4, a - 5e-4, lo + 5e-4, a + 5e-4].map(x => +x.toFixed(5)); }
  const la = S.ring.map(p => p[0]), lo = S.ring.map(p => O.wrap(p[1]));
  return [Math.min(...lo), Math.min(...la), Math.max(...lo), Math.max(...la)].map(x => +x.toFixed(5));
}
async function fetchArch(m, bb, a, b) {
  if (m === 'S2' || m === 'L') {
    const out = new Map(); let url = `${ES}/search?collections=${m === 'S2' ? 'sentinel-2-l2a' : 'landsat-c2-l2'}&bbox=${bb.join(',')}&datetime=${iso(a)}/${iso(b)}&limit=500&fields=id,properties.datetime,properties.platform,properties.eo:cloud_cover,-assets,-links,-geometry`;
    for (let k = 0; url && k < 12; k++) {
      const j = await (await fetch(url)).json(); if (!Array.isArray(j.features)) throw 0;
      for (const f of j.features) {
        const pr = f.properties || {}, sat = SAT[String(pr.platform).toLowerCase()], id = String(f.id); if (!sat) continue;
        const tile = m === 'S2' ? id.replace(/_\d+_L2A$/, '') : id, o = out.get(tile);
        if (!o || id > o.id) out.set(tile, { sat, t0: Date.parse(pr.datetime), cloud: typeof pr['eo:cloud_cover'] === 'number' ? pr['eo:cloud_cover'] : null, id, tile: m === 'S2' ? id.split('_')[1] : '' });
      }
      url = https(((j.links || []).find(l => l.rel === 'next') || {}).href);
    }
    return Object.assign([...out.values()], { cut: !!url });      // cut: more scenes than were paged through
  }
  const pt = S.ring.length === 1, w = pt ? `POINT(${bb[0] + 5e-4} ${bb[1] + 5e-4})` : `POLYGON((${bb[0]} ${bb[1]},${bb[2]} ${bb[1]},${bb[2]} ${bb[3]},${bb[0]} ${bb[3]},${bb[0]} ${bb[1]}))`;
  const q = m === 'S1' ? 'platform=SENTINEL-1&processingLevel=GRD_HD,GRD_MD,GRD_HS' : 'dataset=NISAR&processingLevel=GCOV,RSLC';
  const j = await (await fetch(`${ASF}?${q}&intersectsWith=${encodeURIComponent(w)}&start=${iso(a)}&end=${iso(b)}&output=jsonlite&maxResults=5000`)).json();
  if (!Array.isArray(j.results)) throw 0;
  const seen = new Set(), br = x => (Array.isArray(x.browse) ? x.browse : []).map(https).filter(Boolean);
  const r = j.results.map(x => ({ sat: m === 'N' ? 'NI' : SAT[String(x.dataset || x.platform).toLowerCase()], t0: Date.parse(x.startTime), t1: Date.parse(x.stopTime), id: String(x.granuleName || ''),
    mode: String(x.beamMode || ''), pol: String(x.polarization || ''), thumb: m === 'N' ? br(x).find(u => /thumbnail/.test(u)) || br(x)[0] : br(x)[0] }))
    .filter(s => s.sat && isFinite(s.t0) && !seen.has(s.sat + s.t0) && seen.add(s.sat + s.t0));
  return Object.assign(r, { cut: j.results.length >= 5000 });
}
async function getWeather(la, lo, a, b) {
  const key = `${la.toFixed(2)},${lo.toFixed(2)}`, now = Date.now(), f0 = now - 92 * DAY, f1 = now + 16 * DAY, base = `latitude=${la.toFixed(3)}&longitude=${O.wrap(lo).toFixed(3)}&hourly=cloud_cover,precipitation,temperature_2m&timezone=GMT`, jobs = [];
  if (WX.key !== key) { WX.key = key; WX.hours = new Map(); WX.got = new Set(); }
  if (b > f0 && a < f1 && !WX.got.has('f')) { WX.got.add('f'); jobs.push(['f', `https://api.open-meteo.com/v1/forecast?${base}&past_days=92&forecast_days=16`]); }
  if (a < f0) { const s = ymdU(Math.max(a - DAY, Date.UTC(1940, 0, 1))), e = ymdU(Math.min(b + DAY, f0 + 3 * DAY)), k = s + e; if (!WX.got.has(k)) { WX.got.add(k); jobs.push([k, `https://archive-api.open-meteo.com/v1/archive?${base}&start_date=${s}&end_date=${e}`]); } }
  await Promise.all(jobs.map(async ([k, u]) => {
    let h; try { h = (await (await fetch(u)).json()).hourly; } catch {} 
    if (!h || !Array.isArray(h.time)) { if (WX.key === key) WX.got.delete(k); throw 0; }   // let a later look try again
    h.time.forEach((t, i) => { const v = [h.cloud_cover[i], h.precipitation[i], h.temperature_2m[i]]; if (v.some(x => typeof x === 'number')) WX.hours.set(Date.parse(t + ':00Z'), v); });
  }));
}
function wxAt(t) {                                    // cloud and temperature at the pass, precipitation over the three hours before it
  const H = 36e5, h0 = Math.floor(t / H) * H, f = (t - h0) / H, a = WX.hours.get(h0), b = WX.hours.get(h0 + H); if (!a || !b) return null;
  const mix = i => typeof a[i] === 'number' && typeof b[i] === 'number' ? a[i] + (b[i] - a[i]) * f : null;
  const e = Math.round(t / H) * H; let pr = 0;                    // the three hours ending at the full hour nearest the pass
  for (let k = 0; k < 3; k++) { const v = WX.hours.get(e - k * H); if (!v || typeof v[1] !== 'number') { pr = null; break; } pr += v[1]; }
  return { cloud: mix(0), pr, temp: mix(2) };
}
function attach() {                                   // join archive scenes and weather onto the passes
  const now = Date.now();
  for (const p of all) {
    p.wx = WEB ? wxAt(p.t) : null; const sc = ARC.res[p.mis];
    p.arch = sc && p.t < now ? sc.filter(s => s.sat === p.id && (s.t1 ? s.t0 - 12e4 <= p.t && p.t <= s.t1 + 12e4 : Math.abs(s.t0 - p.t) < 3e5)) : null;
  }
}
const src = p => p.mis === 'S1' || p.mis === 'N' ? 'the ASF archive' : 'Earth Search';
const unit = (p, n) => p.mis === 'S2' ? (n > 1 ? 'tiles' : 'tile') : n > 1 ? 'scenes' : 'scene';
function clouds(m) { const c = m.map(s => s.cloud).filter(x => typeof x === 'number'); if (!c.length) return ''; const a = Math.round(Math.min(...c)), b = Math.round(Math.max(...c)); return a === b ? `${a}%` : `${a}–${b}%`; }
function archStatus(p) {
  if (!WEB || p.t > Date.now()) return null;
  const s = ARC.state[p.mis], m = p.arch;
  if (m && m.length) { const c = clouds(m); return ['yes', 'In archive', `Found in ${src(p)}: ${m.length} ${unit(p, m.length)}${c ? `, cloud cover ${c}` : ''}.`]; }
  if (s === 'loading') return ['maybe', 'Checking archive', 'Looking for this pass in the archive.'];
  if (s !== 'ok' || (p.mis === 'L' && p.sun !== null && p.sun < 15)) return null;
  if (Date.now() - p.t < LAG[p.mis]) return ['maybe', 'Not in archive yet', 'New scenes can take a few days to appear, Landsat up to about three weeks.'];
  return ['no', 'Not in archive', `No ${p.sat} ${unit(p, 1)} covering this ${S.ring.length > 1 ? 'area' : 'point'} was found in ${src(p)}.`];
}
function archNote(p) {
  if (!WEB) return '';
  const wx = !p.wx && WX.state === 'error' ? ' Weather could not be loaded just now.' : '';
  if (p.t > Date.now()) return wx.trim();
  return (archNote0(p) + wx).trim();
}
function archNote0(p) {
  if (ARC.state[p.mis] === 'error') return 'The archive could not be checked just now.';
  if (ARC.state[p.mis] === 'cut' && !(p.arch && p.arch.length)) return 'The archive check stopped early: this area and period have more scenes than it reads at once. Choose a shorter period to check every pass.';
  if (p.mis === 'L' && ARC.state.L === 'ok' && !(p.arch && p.arch.length) && p.sun !== null && p.sun < 15) return 'Not checked in the archive: USGS makes no Level-2 product when the sun is below about 15°, and only Level-2 can be searched from here.';
  return '';
}
const neg = s => s.replace(/-/g, '−');
function wxLine(p) {
  const w = p.wx; if (!w) return '';
  const c = w.cloud == null ? '' : `cloud ${Math.round(w.cloud)}%`, r = w.pr == null ? '' : w.pr < 0.05 ? 'dry' : `${w.pr.toFixed(1)} mm in 3 h`, t = w.temp == null ? '' : neg(`${Math.round(w.temp)} °C`);
  const parts = (O.MIS[p.mis].sar ? [t, r, c] : [c, r, t]).filter(Boolean);
  return parts.length ? `${p.t > Date.now() ? 'Forecast' : 'Weather'}: ${parts.join(' · ')}` : '';
}
function wxRows(p) {
  const w = p.wx; if (!w) return [];
  const sar = O.MIS[p.mis].sar, f = p.t > Date.now(), no = 'no data';
  const c = [f ? 'Cloud forecast' : 'Cloud cover', w.cloud == null ? no : `${Math.round(w.cloud)}%`];
  const r = ['Rain or snow, 3 h before', w.pr == null ? no : `${w.pr.toFixed(1)} mm${sar && w.pr >= 0.5 ? ', so the surface is likely wet' : ''}`];
  const t = [f ? 'Temperature forecast' : 'Air temperature', w.temp == null ? no : neg(`${w.temp.toFixed(1)} °C`) + (sar && w.temp < 0 ? ', below freezing' : '')];
  return sar ? [t, r, c] : [c, r, t];
}
function archHtml(p) {
  const m = p.arch; if (!m || !m.length) return '';
  const names = m.slice(0, 3).map(s => s.id + (typeof s.cloud === 'number' ? ` (cloud ${Math.round(s.cloud)}%)` : '') + (s.mode ? ` (${s.mode}${s.pol ? ', ' + s.pol : ''})` : '')).join(', ') + (m.length > 3 ? ` and ${m.length - 3} more` : '');
  const th = p.mis === 'S2' ? `${ES}/collections/sentinel-2-l2a/items/${encodeURIComponent(m[0].id)}/thumbnail` : https(m[0].thumb);
  return `<p class="arc">In the archive: ${esc(names)}</p>${th ? `<img class="ql" src="${esc(th)}" alt="Quicklook of ${esc(m[0].id)}" loading="lazy" onerror="this.remove()">` : ''}`;
}
let liveT = 0;
function live() {
  if (!WEB) return; clearTimeout(liveT);
  liveT = setTimeout(() => {
    const [a, b] = range, now = Date.now(), bb = bbox(), [la, lo] = mid;
    getWeather(la, lo, a, b).then(() => { WX.state = 'ok'; render(); }).catch(() => { WX.state = 'error'; render(); });
    if (a >= now) return;
    const key = `${bb}|${ymdU(a)}|${ymdU(Math.min(b, now))}`; if (ARC.key === key) return;
    ARC.key = key; ARC.res = {}; ARC.state = {};
    for (const m of ['S2', 'L', 'S1', 'N']) {
      if (!all.some(p => p.mis === m && p.t < now)) continue; ARC.state[m] = 'loading';
      fetchArch(m, bb, a, Math.min(b, now)).then(r => { if (ARC.key !== key) return; ARC.res[m] = r; ARC.state[m] = r.cut ? 'cut' : 'ok'; render(); })
        .catch(() => { if (ARC.key !== key) return; ARC.state[m] = 'error'; render(); });
    }
    render();
  }, 350);
}
/* shareable links: #p=lat,lon or #a=lat,lon;lat,lon;… plus t=preset or f=from&u=to, s=satellites, utc=1 */
function toHash() {
  if (!WEB) return;
  const R = S.ring.length > 150 ? S.ring.filter((_, i) => i % Math.ceil(S.ring.length / 150) === 0) : S.ring, q = [(R.length === 1 ? 'p=' : 'a=') + R.map(p => `${p[0].toFixed(4)},${O.wrap(p[1]).toFixed(4)}`).join(';')];
  if (S.preset) q.push('t=' + S.preset); else q.push('f=' + S.from, 'u=' + S.to);
  if (GROUPS.some(g => !S.groups[g[0]])) q.push('s=' + GROUPS.filter(g => S.groups[g[0]]).map(g => g[0]).join(','));
  if (S.utc) q.push('utc=1');
  const h = '#' + q.join('&'); if (location.hash !== h) try { history.replaceState(null, '', h); } catch {}
}
function fromHash(h) {
  const m = new URLSearchParams(String(h || '').replace(/^#/, '')), area = m.has('a');
  const pts = (m.get('p') || m.get('a') || '').split(';').map(s => s.split(',').map(Number)).filter(q => q.length === 2 && q.every(isFinite) && Math.abs(q[0]) <= 90 && Math.abs(q[1]) <= 180);
  if (!pts.length || (area && pts.length < 3)) return null;
  const o = { ring: area ? pts : [pts[0]], src: '' }, t = m.get('t'), d = /^\d{4}-\d\d-\d\d$/;
  if (PRE.some(x => x[0] === t)) o.preset = t; else if (d.test(m.get('f')) && d.test(m.get('u'))) { o.preset = null; o.from = m.get('f'); o.to = m.get('u'); }
  if (m.get('s')) { o.groups = {}; for (const g of GROUPS) o.groups[g[0]] = m.get('s').split(',').includes(g[0]) ? 1 : 0; }
  if (m.has('utc')) o.utc = m.get('utc') === '1';
  return o;
}
addEventListener('hashchange', () => { const o = WEB && fromHash(location.hash); if (!o) return; Object.assign(S, o); S.sel = null; S.shown = 40; setArea(S.ring, true, ''); });
$('shr').hidden = !WEB;
$('share').onclick = async e => {
  toHash(); const url = location.href;
  try { if (navigator.share && matchMedia('(pointer:coarse)').matches) return await navigator.share({ title: 'Overpass', text: `Satellite passes: ${$('where').textContent}`, url }); await navigator.clipboard.writeText(url); flash(e.target, 'Link copied'); }
  catch (x) { if (!x || x.name !== 'AbortError') flash(e.target, 'Copy the address bar'); }
};

/* ---------- export ---------- */
const table = sep => [['satellite', 'utc_time', 'status', 'direction', 'track_or_path', 'row', 'mode', 'polarisation', 'angle_min_deg', 'angle_max_deg', 'coverage_pct', 'sun_elevation_deg', 'archive', 'archive_cloud_pct', 'cloud_pct', 'precip_3h_mm', 'temp_c']].concat(view.map(p => [p.sat, iso(p.t), p.st[1], p.asc ? 'ascending' : 'descending', p.track, p.row ?? '', p.mode, p.pol, p.cross0 ? 0 : p.ang[0].toFixed(1), p.ang[1].toFixed(1), Math.round(p.share * 100), p.sun === null ? '' : p.sun.toFixed(1), p.arch ? p.arch.map(s => s.id).join(' ') : '', p.arch ? clouds(p.arch).replace('%', '') : '', p.wx && p.wx.cloud != null ? Math.round(p.wx.cloud) : '', p.wx && p.wx.pr != null ? p.wx.pr.toFixed(1) : '', p.wx && p.wx.temp != null ? p.wx.temp.toFixed(1) : ''])).map(r => r.join(sep)).join('\n');
const flash = (b, t) => { const o = b.dataset.t || (b.dataset.t = b.textContent); b.textContent = t; setTimeout(() => b.textContent = o, 1800); };
$('copy').onclick = async e => { try { await navigator.clipboard.writeText(table('\t')); flash(e.target, 'Copied'); } catch { flash(e.target, 'Copy blocked'); } };
const saveFile = async (b, filename, data) => {
  if (!downloads) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.ics') ? 'text/calendar' : 'text/csv' })); a.download = filename; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2e3); return; }
  try { await downloads.save({ filename, data }); } catch { flash(b, 'Not saved'); } };
if (WEB) $('csv').hidden = $('ics').hidden = false;
$('csv').onclick = e => saveFile(e.target, 'overpasses.csv', table(','));
$('ics').onclick = e => { const f = t => iso(t).replace(/[-:]/g, ''); saveFile(e.target, 'overpasses.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Overpass//EN', ...view.filter(p => p.st[0] !== 'no').flatMap(p => ['BEGIN:VEVENT', `UID:${p.key}@overpass`, `DTSTAMP:${f(Date.now())}`, `DTSTART:${f(p.t)}`, `DTEND:${f(p.t + 3e5)}`, `SUMMARY:${p.sat} pass (${p.st[1].toLowerCase()})`, `DESCRIPTION:${p.asc ? 'Ascending' : 'Descending'}\\, ${trackWord(p).replace(',', '\\,')}`, `GEO:${mid[0].toFixed(4)};${O.wrap(mid[1]).toFixed(4)}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')); };
window.claude?.use?.('downloads').then(d => { downloads = d; $('csv').hidden = $('ics').hidden = !d; }).catch(() => {});

/* ---------- start ---------- */
function boot(h) {
  const hh = WEB && fromHash(location.hash), s = hh ? { ...(load(KEY) || {}), ...hh } : h && h.ring ? h : load(KEY);
  if (s && Array.isArray(s.ring) && s.ring.length) { Object.assign(S, s); S.groups = { S1: 1, S2: 1, L8: 1, L9: 1, NI: 1, ...s.groups }; }
  plan = load(KEY + '-plan') || {}; for (const i in plan) if (!plan[i].cov) delete plan[i]; planNote();
  if (S.ring.length > 1) map.fitBounds(L.latLngBounds(S.ring).pad(.8), { maxZoom: 11 }); else map.setView(S.ring[0], 5);
  mode = S.ring.length === 1 ? 'point' : 'shown'; $('mPoint').setAttribute('aria-pressed', S.ring.length === 1); $('mArea').setAttribute('aria-pressed', S.ring.length > 1);
  drawAoi(); run();
  fetch(WEB ? 'plans.csv?t=' + Math.floor(Date.now() / 6e4) : 'plans.csv', { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').then(t => { esa = readEsa(t); for (const i in esa) if (!esa[i].cov.length) delete esa[i]; planNote(); S.sel = null; run(); fresh(); }).catch(() => {});
  fetch('world.json').then(r => r.json()).then(w => {
    const f = n => topojson.feature(w, w.objects[n]), g = f('land'), o = { maxZoom: 12, indexMaxZoom: 4, tolerance: 3, buffer: 64 };
    vt = {}; for (const n of ['land', 'lakes', 'rivers', 'borders']) vt[n] = geojsonvt(n === 'land' ? g : f(n), o);
    land = []; const add = p => { const b = [999, 999, -999, -999]; for (const [x, y] of p[0]) { if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; } land.push({ b, r: p }); };
    for (const x of g.features || [g]) { const q = x.geometry || x; if (q.type === 'Polygon') add(q.coordinates); else if (q.type === 'MultiPolygon') q.coordinates.forEach(add); else if (q.geometries) q.geometries.forEach(z => z.type === 'Polygon' ? add(z.coordinates) : z.coordinates.forEach(add)); }
    base.redraw(); run();
  }).catch(() => toast('The map outline did not load. Passes still work.', 9000));
  fetch('places.csv').then(r => r.text()).then(t => { places = t.trim().split('\n').slice(1).map(l => { const p = l.split(';'); return [p[0], p[1], +p[2], +p[3], +p[4]]; }); cities(); hero(); }).catch(() => {});
}
setInterval(() => { if (document.visibilityState === 'visible') { hero(); fresh(); } }, 3e4);
let rw = 0; new ResizeObserver(() => { map.invalidateSize({ animate: false }); if (Math.abs($('tl').clientWidth - rw) > 4) { rw = $('tl').clientWidth; if (all.length) timeline(); } }).observe($('mapbox'));
window.claude?.hot?.snapshot?.(() => keep());
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
}
