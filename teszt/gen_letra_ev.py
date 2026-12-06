# Céllétra-események a G1 szimulátorhoz (js/sb.js V.letraTp / V.letraFlt) – előretekintés nélkül használhatóan.
# Minden esemény: t (mikortól ismert: a kitörési / megtörési gyertya zárása), dir, tgt (cél), inv (érvénytelenítés), end (amikor
# eldőlt: a cél vagy az érvénytelenítés első érintése, legfeljebb 14 nap). A szimulátor T időpontban csak t ≤ T < end eseményt lát
# – az 'end' a T-ig lezajlott árfolyamból ismert, tehát nem jövőbelátás.
# Források (a gen_letra_jelek.py futtatása után): /tmp/ek_<név>.json (ék TP1, 1h/4h), /tmp/celletra_<név>.json (zászló/pennant,
# 2. legközelebbi cél, 1h/4h), /tmp/cs_<név>.json (csésze, fül 0,382–0,618, a mélység 50%-a).
# Használat: python3 teszt/gen_letra_ev.py <adat.json> <név> <kimenet.json>
import json, sys, bisect
from collections import defaultdict
src, nev, out = sys.argv[1:4]
b5 = json.load(open(src))['b5']; ts = [b[0] for b in b5]
TFMS = {'15m': 900000, '1h': 3600000, '4h': 14400000}
E = []
for r in json.load(open(f'/tmp/ek_{nev}.json')):
    if r['cel'].startswith('TP1') and r['tf'] in ('1h', '4h'): E.append(dict(t=r['t'] + TFMS[r['tf']], dir=r['d'], tgt=r['tgt'], inv=r['inv'], kind='ék ' + r['tf']))
ev = defaultdict(list)
for r in json.load(open(f'/tmp/celletra_{nev}.json')):
    if r['tf'] in ('1h', '4h'): ev[(r['tf'], r['ev'])].append(r)
for v in ev.values():
    v.sort(key=lambda r: abs(r['tgt'] - r['B']))
    if len(v) >= 2: r = v[1]; E.append(dict(t=r['t'] + r['ms'], dir=-1 if r['irany'] == 'medve' else 1, tgt=r['tgt'], inv=r['inv'], kind='zászló ' + r['tf']))
for r in json.load(open(f'/tmp/cs_{nev}.json')):
    if not r.get('skip') and r['mb'] == '0,382–0,618' and r['cel'].startswith('fül aljától, 50%') and r['tf'] in ('1h', '4h'):
        E.append(dict(t=r['t'] + r['ms'], dir=1, tgt=r['tgt'], inv=r['inv'], kind='csésze ' + r['tf']))
for e in E:
    i = bisect.bisect_left(ts, e['t']); end = e['t'] + 14 * 86400000; d = e['dir']
    while i < len(b5) and b5[i][0] < end:
        h, l = b5[i][2], b5[i][3]
        if (d > 0 and (h >= e['tgt'] or l <= e['inv'])) or (d < 0 and (l <= e['tgt'] or h >= e['inv'])): end = b5[i][0] + 300000; break
        i += 1
    e['end'] = int(end)
E.sort(key=lambda e: e['t'])
json.dump(E, open(out, 'w'))
print(nev, len(E))
