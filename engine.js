/* Overpass engine: exact-repeat ground tracks for Sentinel-1, Sentinel-2, Landsat 8/9 and NISAR.
   Every mission flies a controlled repeat orbit, so one fitted reference cycle gives past and future passes.
   lon1 = longitude of the ascending node of track 1; t1 = time of that node crossing (ms, UTC). */
(function (root) {
  const D = Math.PI / 180, TAU = 2 * Math.PI, DAY = 864e5;
  const F = 1 / 298.257223563, E2 = F * (2 - F), RE = 6371, ECC = 0.00115;
  const MIS = {
    S1: { n: 175, days: 12, inc: 98.185, lon1: 0.1368, a: 7071.0, side: 1, modes: { IW: [3.237, 5.626], EW: [1.93, 5.78] }, wide: [1.6, 5.9], sar: true },
    S2: { n: 143, days: 10, inc: 98.57, lon1: 0.9923, a: 7164.3, side: 1, modes: { MSI: [-1.318, 1.340] }, wide: [-1.318, 1.340] },
    L: { n: 233, days: 16, inc: 98.2, lon1: 127.76, a: 7077.7, side: 1, modes: { OLI: [-0.85, 0.85] }, wide: [-0.85, 0.85] },
    N: { n: 173, days: 12, inc: 98.4, lon1: -0.2243, a: 7125.5, side: -1, modes: { SAR: [3.997, 6.272] }, wide: [3.997, 6.272], sar: true }
  };
  for (const k in MIS) { const m = MIS[k]; m.T = m.days * 86400 / m.n; m.cyc = m.days * DAY; m.id = k; }
  // path 1 descending node is at 64.60 W; its ascending node is half an orbit earlier
  MIS.L.lon1 = -64.60 - 180 + 180 * MIS.L.T / 86400;

  const u = s => Date.parse(s + 'Z');
  const tD = u('2026-12-07T00:00:00') + 151191694, tA = tD + 5.00042 * DAY;
  const t2B = u('2026-12-12T00:00:00') + 33640212 - 78 * MIS.S2.T * 1000, t2C = t2B - 5 * DAY - 2940;
  const kL = (() => { for (let k = 0; k < 233; k++) if ((16 * k) % 233 === 186) return k; })();   // path 187
  const t8 = u('2026-12-10T08:50:58.780') - kL * MIS.L.T * 1000, t9 = u('2026-12-02T08:51:00.860') - kL * MIS.L.T * 1000;
  const OPEN = Infinity;
  const SATS = {
    S1A: { mis: 'S1', group: 'S1', name: 'Sentinel-1A', seg: [[u('2014-10-03T00:00:00'), u('2026-06-29T23:59:59'), tA]] },
    S1B: { mis: 'S1', group: 'S1', name: 'Sentinel-1B', seg: [[u('2016-09-26T00:00:00'), u('2021-12-23T06:00:00'), tA + 6 * DAY]] },
    S1C: { mis: 'S1', group: 'S1', name: 'Sentinel-1C', seg: [[u('2025-03-26T00:00:00'), u('2026-06-08T23:59:59'), tD - DAY - 14000], [u('2026-06-24T00:00:00'), OPEN, u('2026-12-07T00:00:00') - 367221352]] },
    S1D: { mis: 'S1', group: 'S1', name: 'Sentinel-1D', seg: [[u('2026-04-17T00:00:00'), OPEN, tD]] },
    S2A: { mis: 'S2', group: 'S2', name: 'Sentinel-2A', seg: [[u('2015-07-04T00:00:00'), u('2025-01-20T23:59:59'), t2C], [u('2025-03-13T00:00:00'), u('2026-01-12T23:59:59'), t2B - 3 * DAY, 1], [u('2026-03-09T00:00:00'), u('2027-12-31T23:59:59'), t2B - 3 * DAY, 1]] },
    S2B: { mis: 'S2', group: 'S2', name: 'Sentinel-2B', seg: [[u('2017-07-01T00:00:00'), OPEN, t2B]] },
    S2C: { mis: 'S2', group: 'S2', name: 'Sentinel-2C', seg: [[u('2025-01-21T00:00:00'), OPEN, t2C]] },
    L8: { mis: 'L', group: 'L8', name: 'Landsat 8', seg: [[u('2013-04-11T00:00:00'), OPEN, t8]] },
    L9: { mis: 'L', group: 'L9', name: 'Landsat 9', seg: [[u('2022-02-10T00:00:00'), OPEN, t9]] },
    NI: { mis: 'N', group: 'NI', name: 'NISAR', seg: [[u('2025-11-01T00:00:00'), OPEN, u('2026-12-01T00:00:00') - 151051141]] }
  };

  const wrap = x => ((x + 540) % 360 + 360) % 360 - 180;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; };
  const vec = (lat, lon) => { const g = Math.atan((1 - E2) * Math.tan(lat * D)), c = Math.cos(g); return [c * Math.cos(lon * D), c * Math.sin(lon * D), Math.sin(g)]; };
  const geo = v => [Math.atan2(v[2], (1 - E2) * Math.hypot(v[0], v[1])) / D, Math.atan2(v[1], v[0]) / D];

  function pos(m, lon0, tau) {                       // sub-satellite unit vector, Earth-fixed
    const th = TAU * tau / m.T, w = th - 2 * ECC * (Math.cos(th) - 1), si = Math.sin(m.inc * D), ci = Math.cos(m.inc * D);
    const z = si * Math.sin(w), x = Math.cos(w), y = ci * Math.sin(w), r = lon0 * D - TAU * tau / 86400, c = Math.cos(r), s = Math.sin(r);
    return [x * c - y * s, x * s + y * c, z];
  }
  const vel = (m, l, t) => { const a = pos(m, l, t - 1), b = pos(m, l, t + 1); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; };
  const along = (m, l, t, q) => dot(vel(m, l, t), q);       // > 0 while the target is still ahead

  function closest(m, l, q, lo, hi) {                       // time of zero-Doppler view of q
    if (!(along(m, l, lo, q) > 0 && along(m, l, hi, q) <= 0)) return null;
    for (let k = 0; k < 22; k++) { const c = (lo + hi) / 2; along(m, l, c, q) > 0 ? lo = c : hi = c; }
    const t = (lo + hi) / 2, p = pos(m, l, t), r = unit(cross(vel(m, l, t), p));
    return { tau: t, psi: Math.atan2(dot(q, r), dot(q, p)) / D * m.side };
  }
  const trackNo = (m, i) => m.id === 'L' ? (16 * i) % 233 + 1 : i + 1;

  /* All legs of one repeat cycle that can see the area. pts: [[lat,lon]...], first one is the centre */
  function legs(mid, pts) {
    const m = MIS[mid], Q = pts.map(p => vec(p[0], p[1])), q = Q[0], out = [], N = 40, dt = m.T / N;
    const rad = Math.max(...Q.map(v => Math.acos(Math.min(1, dot(v, q))))) / D, pad = rad + 0.4;
    for (let i = 0; i < m.n; i++) {
      const l = m.lon1 - i * 360 * m.T / 86400;
      let prev = along(m, l, 0, q);
      for (let k = 1; k <= N; k++) {
        const cur = along(m, l, k * dt, q);
        if (prev > 0 && cur <= 0) {
          const c = closest(m, l, q, (k - 1) * dt, k * dt);
          if (c && Math.abs(c.psi) < 90 && c.psi > m.wide[0] - pad && c.psi < m.wide[1] + pad) {
            const deg = (c.tau / m.T) * 360, asc = deg < 90 || deg > 270;
            if (m.sar || !asc) {
              const win = (rad + 3) / 360 * m.T * 1.3;
              const s = Q.map((v, j) => j ? closest(m, l, v, c.tau - win, c.tau + win) : c);
              if (s.some(x => x && x.psi >= m.wide[0] && x.psi <= m.wide[1])) out.push({ i, l, track: trackNo(m, i), asc, deg, s });
            }
          }
        }
        prev = cur;
      }
    }
    return out;
  }

  const viewZenith = (m, psi) => { const p = Math.abs(psi) * D, k = m.a / RE; return (Math.atan2(Math.sin(p), k - Math.cos(p)) + p) / D; };

  function sunElevation(ms, lat, lon) {
    const d = ms / DAY + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * D, L = 280.459 + 0.98564736 * d;
    const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D, e = 23.439 * D;
    const ra = Math.atan2(Math.cos(e) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(e) * Math.sin(lam));
    const H = (280.46062 + 360.98564737 * d + lon) * D - ra;
    return Math.asin(Math.sin(lat * D) * Math.sin(dec) + Math.cos(lat * D) * Math.cos(dec) * Math.cos(H)) / D;
  }

  function cover(leg, b) {                             // share of sample points in a swath, with angles and edge margin
    let n = 0, t = 0, lo = 99, hi = -99, edge = -1e9;
    for (const x of leg.s) if (x && x.psi >= b[0] && x.psi <= b[1]) {
      n++; t += x.tau; lo = Math.min(lo, x.psi); hi = Math.max(hi, x.psi);
      edge = Math.max(edge, Math.min(x.psi - b[0], b[1] - x.psi));
    }
    return n ? { share: n / leg.s.length, tau: t / n, lo, hi, edge: edge * 111.2 } : null;
  }

  /* plans: list of {S1C:{cov:[[from,to]...],takes:[[start,stop,mode,pol]...]}}, first one that covers the time wins */
  function passes(pts, from, to, ids, plans) {
    const cache = {}, out = [], [lat, lon] = pts[0];
    for (const id of ids) {
      const S = SATS[id], m = MIS[S.mis], L = cache[S.mis] || (cache[S.mis] = legs(S.mis, pts)), PL = (plans || []).map(p => p[id]).filter(Boolean);
      for (const g of S.seg) {
        const a = Math.max(from, g[0]), b = Math.min(to, g[1]);
        if (a > b) continue;
        for (const leg of L) {
          const t0 = g[2] + leg.i * m.T * 1000 + leg.s[0].tau * 1000;
          for (let t = t0 + Math.ceil((a - t0) / m.cyc) * m.cyc; t <= b; t += m.cyc) {
            let mode = m.sar && S.mis === 'S1' ? 'IW' : Object.keys(m.modes)[0], pol = '', known = null;
            const pl = PL.find(q => q.cov.some(c => t >= c[0] && t <= c[1]));
            if (pl) {
              const k = pl.takes.find(x => t >= x[0] - 15e3 && t <= x[1] + 15e3);
              known = !!k;
              if (k && S.mis === 'S1') { mode = k[2]; pol = k[3]; }
            }
            const c = cover(leg, m.modes[mode] || m.modes.EW || m.modes.IW);
            if (!c) continue;
            const tt = t + (c.tau - leg.s[0].tau) * 1000;
            out.push({ id, sat: S.name, group: S.group, mis: S.mis, t: tt, track: leg.track, asc: leg.asc, i: leg.i, tau: c.tau, deg: leg.deg,
              share: c.share, edge: c.edge, mode, pol, known, extra: !!g[3],
              ang: [viewZenith(m, c.lo), viewZenith(m, c.hi)].sort((x, y) => x - y), cross0: c.lo < 0 && c.hi > 0,
              row: m.id === 'L' ? Math.round(60 + (leg.deg - 180) * 248 / 360) : null,
              sun: m.sar ? null : sunElevation(tt, lat, lon), key: id + '-' + Math.round(tt / 6e4) });
          }
        }
      }
    }
    return out.sort((x, y) => x.t - y.t);
  }

  function swath(p, half, lonRef) {                    // outline and centre line around a pass
    const m = MIS[p.mis], l = m.lon1 - p.i * 360 * m.T / 86400, b = m.modes[p.mode] || m.modes.EW || m.modes.IW, A = [], B = [], C = [];
    const un = g => [g[0], lonRef + wrap(g[1] - lonRef)];
    for (let k = -14; k <= 14; k++) {
      const t = p.tau + k / 14 * half, q = pos(m, l, t), r = unit(cross(vel(m, l, t), q));
      const at = s => { const c = Math.cos(s * m.side * D), z = Math.sin(s * m.side * D); return un(geo([q[0] * c + r[0] * z, q[1] * c + r[1] * z, q[2] * c + r[2] * z])); };
      A.push(at(b[0])); B.push(at(b[1])); C.push(at(0));
    }
    return { ring: A.concat(B.reverse()), track: C };
  }

  /* Sample an area: centre first, then a grid of interior points plus vertices. ring: [[lat,lon]...] */
  function sample(ring) {
    if (ring.length === 1) return [ring[0]];
    const la = ring.map(p => p[0]), lo = ring.map(p => p[1]), y0 = Math.min(...la), y1 = Math.max(...la), x0 = Math.min(...lo), x1 = Math.max(...lo);
    const inR = (y, x) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [e, f] = ring[j]; if ((a > y) !== (e > y) && x < (f - b) * (y - a) / (e - a) + b) c = !c; } return c; };
    const g = [], N = 11;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const y = y0 + (i + .5) / N * (y1 - y0), x = x0 + (j + .5) / N * (x1 - x0); if (inR(y, x)) g.push([y, x]); }
    const all = g.length ? g : ring.slice();
    const c = all.reduce((s, p) => [s[0] + p[0] / all.length, s[1] + p[1] / all.length], [0, 0]);
    const first = all.reduce((b, p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < Math.hypot(b[0] - c[0], b[1] - c[1]) ? p : b);
    return [first, ...all.filter(p => p !== first)];
  }

  root.Overpass = { MIS, SATS, passes, legs, swath, sample, sunElevation, wrap };
})(typeof window !== 'undefined' ? window : globalThis);
