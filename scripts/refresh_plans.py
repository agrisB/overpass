#!/usr/bin/env python3
"""Build plans.csv for the Overpass app from ESA's Sentinel-1/2 acquisition plan KML files.
usage: refresh_plans.py OUT.csv
Rows: sat;start;stop;mode;pol  (epoch seconds, UTC). Rows with mode COVER give the span a plan file covers.
At any moment the newest file covering it wins. Holds the last 40 days and everything planned ahead."""
import re, sys, time, calendar, urllib.request
BASE = 'https://sentinels.copernicus.eu'
PAGES = {'S1': '/copernicus/sentinel-1/acquisition-plans', 'S2': '/copernicus/sentinel-2/acquisition-plans'}
SATS = ('S1C', 'S1D', 'S2A', 'S2B', 'S2C')
# start of relative orbit 1 (epoch s), orbits and days per cycle, as used in the app's engine.js
ORBIT = {'S1C':[1796234379,175,12],'S1D':[1796752792,175,12],'S2A':[1796336767,143,10],'S2B':[1796595967,143,10],'S2C':[1796163965,143,10]}
now = int(time.time())

def get(url):
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'overpass-plan-refresh/1.0'}), timeout=120) as r: return r.read().decode('utf-8', 'replace')
        except Exception as e:
            if k == 2: raise
            time.sleep(5 * (k + 1))
ep = lambda d, t='000000': calendar.timegm(time.strptime(d + t, '%Y%m%d%H%M%S'))
iso = lambda s: calendar.timegm(time.strptime(s.strip()[:19].replace(' ', 'T'), '%Y-%m-%dT%H:%M:%S'))

def files():
    out = {}
    for p in PAGES.values():
        for name, sat, a, b, c, d in re.findall(r'/documents/d/sentinel/((s[12][a-d])_mp_(?:user|acq__kml)_(\d{8})t(\d{6})_(\d{8})t(\d{6})[\w-]*)', get(BASE + p), re.I):
            if sat.upper() in SATS and ep(c, d) > ep(a, b): out[name] = (sat.upper(), ep(a, b), ep(c, d))
    return out

def parse(txt):
    for pm in re.findall(r'<Placemark\b.*?</Placemark>', txt, re.S):
        v = {k: x.strip() for k, x in re.findall(r'<Data name="([^"]+)">\s*<value>(.*?)</value>', pm, re.S)}
        if v.get('Mode') in ('IW', 'EW', 'SM', 'NOBS') and 'ObservationTimeStart' in v:
            yield iso(v['ObservationTimeStart']), iso(v['ObservationTimeStop']), v['Mode'], v.get('Polarisation', ''), int(v.get('OrbitRelative') or 0)

def cut(spans, a, b):                       # remove [a,b] from a list of spans
    r = []
    for x, y in spans:
        if b <= x or a >= y: r.append((x, y)); continue
        if x < a: r.append((x, a))
        if y > b: r.append((b, y))
    return r

def main(out):
    since = now - 40 * 86400
    F = {n: f for n, f in files().items() if f[2] > since}
    print(len(F), 'plan files to read'); rows = []; share = {}
    for s in SATS:
        mine = sorted((f[1], f[2], n) for n, f in F.items() if f[0] == s)[::-1]      # newest start first
        done, hit, tot = [], 0, 0
        for a, b, n in mine:
            free = [(max(a, since), b)]
            for x, y in done: free = cut(free, x, y)
            free = [(x, y) for x, y in free if y - x > 60]
            if not free: continue
            T = sorted(set(parse(get(BASE + '/documents/d/sentinel/' + n))))
            if not T: print('  ! no acquisitions in', n); continue
            t1, n_, d_ = ORBIT[s]; P = d_ * 86400 / n_
            for t in T:                                          # does each take start inside the orbit the app predicts?
                if t[4] and t[0] > now: tot += 1; hit += -90 <= (t[0] - t1 - (t[4] - 1) * P + 600) % (d_ * 86400) - 600 <= P + 90
            for x, y in free:
                rows.append((s, x, y, 'COVER', '')); done.append((x, y))
                rows += [(s, *t[:4]) for t in T if t[0] < y and t[1] > x and (t[0] >= x or x == max(a, since))]
            print('  ', s, n, len(T), 'takes', [time.strftime('%d %b %H:%M', time.gmtime(z)) for p in free for z in p])
        share[s] = hit / tot if tot else 0
    rows = sorted(set(rows), key=lambda r: (r[0], r[3] != 'COVER', r[1]))
    n = {s: sum(r[0] == s and r[3] != 'COVER' for r in rows) for s in SATS}
    last = {s: max((r[2] for r in rows if r[0] == s and r[3] == 'COVER'), default=0) for s in SATS}
    open(out, 'w', encoding='utf-8').write(f'sat;start;stop;mode;pol\nINFO;{now};0;REFRESHED;\n' + '\n'.join(';'.join(map(str, r)) for r in rows) + '\n')
    print('takes', n); print('covered until', {s: time.strftime('%d %b %Y', time.gmtime(t)) for s, t in last.items()})
    print('orbit match', {s: f'{v:.0%}' for s, v in share.items()})
    moved = [s for s, v in share.items() if v < .9]
    if moved: print('ORBIT CHANGED?', moved); print(f'::warning title=Orbit changed?::{", ".join(moved)} no longer start their acquisitions where the app predicts. The orbit model in engine.js needs updating.')
    ok = all(n[s] > 100 and last[s] > now + 86400 for s in ('S1C', 'S1D', 'S2B', 'S2C'))
    print('RESULT', 'OK' if ok else 'INCOMPLETE')
    if not ok: print('::error title=Plans incomplete::ESA returned too few acquisitions or none reaching beyond tomorrow, so nothing was published.')
    return 0 if ok else 1
if __name__ == '__main__': sys.exit(main(sys.argv[1]))
