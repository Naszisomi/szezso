# Független ellenőrzés a celletra.py teljesülési arányaira: minden rögzített célt újraszámol a nyers 1h gyertyákból
# (saját ciklus, más felbontás): a kitörés gyertyája után HOR × idősík alatt eléri-e a célt, mielőtt az érvénytelenítési
# szintet (a zászló csúcsa) átlépné. Ugyanazon a gyertyán mindkettő → érvénytelenítésnek számít (óvatos).
import json, sys
from collections import defaultdict
e = sys.argv[1]
B = json.load(open(f'data/h24-{e}.json'))['b1h']; R = json.load(open(f'/tmp/celletra_{e}.json'))
ts = [b[0] for b in B]
import bisect
agg = defaultdict(lambda: [0, 0, 0])
for r in R:
    if r['tf'] == '1D': continue
    start = r['t'] + r['ms']; end = r['t'] + r['ms'] * (1 + r['hor'])
    i = bisect.bisect_left(ts, start); hit = 0
    bear = r['irany'] == 'medve'
    while i < len(B) and B[i][0] < end:
        h, l = B[i][2], B[i][3]
        if (bear and h > r['inv']) or (not bear and l < r['inv']): break
        if (bear and l <= r['tgt']) or (not bear and h >= r['tgt']): hit = 1; break
        i += 1
    k = (r['tf'], r['cel']); agg[k][0] += 1; agg[k][1] += hit; agg[k][2] += r['hit']
for k in sorted(agg):
    n, h, h0 = agg[k]; print(f"{k[0]} {k[1]:20} n={n:4}  ellenőrző {h/n:4.0%}  eredeti {h0/n:4.0%}")
