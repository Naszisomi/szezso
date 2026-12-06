# 1/b rész – Fordul-e az ár PONT a céllétra céljainál? (Zsófi, 2026-12-06: „a nyíl vége előtt lépek be, mert úgy szokott bejönni”)
# A celletra.py eseményeiből (/tmp/celletra_<eszk>.json) minden célt több távolságban is megvizsgálunk:
#   szint(f) = kitörési pont ∓ f × céltávolság, f = 0,8 … 1,2  (f = 1 a nyíl vége; f < 1 a nyíl vége előtt)
# Az ár eléri-e a szintet (az érvénytelenítés előtt), és ha igen, fordul-e ott: REV-et visszamegy, mielőtt FURTHER-rel
# továbbmenne, 72 órán belül. Ha a pontos célnak jelentősége van, a fordulás f ≈ 1 körül (vagy kicsit előtte) a legerősebb.
# Rang: a célok egy mintán belül távolság szerint sorba rendezve: legközelebbi 1., 2., 3.; a leghosszabb (stink) és a második leghosszabb.
import json, sys, bisect
from collections import defaultdict
e = sys.argv[1]; REV = float(sys.argv[2]) if len(sys.argv) > 2 else 0.015; FURTHER = float(sys.argv[3]) if len(sys.argv) > 3 else 0.015
B = json.load(open(f'data/h24-{e}.json'))['b1h']; ts = [b[0] for b in B]
R = [r for r in json.load(open(f'/tmp/celletra_{e}.json')) if r['tf'] != '1D']
F = [0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.2]
ev = defaultdict(list)
for r in R: ev[(r['tf'], r['ev'])].append(r)
for k, v in ev.items():
    v.sort(key=lambda r: abs(r['tgt'] - r['B']))
    for j, r in enumerate(v):
        rk = []
        if j < 3: rk.append(f'{j + 1}. legközelebbi')
        if j == len(v) - 1 and len(v) >= 3: rk.append('leghosszabb (stink)')
        if j == len(v) - 2 and len(v) >= 4: rk.append('2. leghosszabb')
        r['rang'] = rk

def probe(r, f):
    bear = r['irany'] == 'medve'; d = abs(r['tgt'] - r['B']); lvl = r['B'] - f * d if bear else r['B'] + f * d
    i = bisect.bisect_left(ts, r['t'] + r['ms']); end = r['t'] + r['ms'] * (1 + r['hor'])
    while i < len(B) and B[i][0] < end:
        h, l = B[i][2], B[i][3]
        if (bear and h > r['inv']) or (not bear and l < r['inv']): return None
        if (bear and l <= lvl) or (not bear and h >= lvl):
            for j in range(i, min(len(B), i + 72)):
                h2, l2 = B[j][2], B[j][3]
                if bear:   # medve minta célja lent: ott long fordulás
                    if l2 <= lvl * (1 - FURTHER): return 0
                    if h2 >= lvl * (1 + REV): return 1
                else:
                    if h2 >= lvl * (1 + FURTHER): return 0
                    if l2 <= lvl * (1 - REV): return 1
            return 0
        i += 1
    return None

agg = defaultdict(lambda: defaultdict(lambda: [0, 0, 0]))
for r in R:
    keys = [(r['tf'], 'típus: ' + r['cel'])] + [(r['tf'], 'rang: ' + x) for x in r['rang']]
    for f in F:
        p = probe(r, f)
        for k in keys:
            a = agg[k][f]; a[0] += 1
            if p is not None: a[1] += 1; a[2] += p
print(f'{e}: fordulás = {REV:.1%} vissza, mielőtt {FURTHER:.1%}-kal továbbmenne (72 óra). Cellák: elérte / ebből fordult')
print(f"{'':36}" + ''.join(f'{"f=" + str(f):>14}' for f in F))
for k in sorted(agg):
    row = agg[k]; n = row[1.0][0]
    if n < 15: continue
    print(f'{k[0]} {k[1]:32}' + ''.join(f'{row[f][1] / row[f][0]:5.0%} /{(row[f][2] / row[f][1] if row[f][1] else 0):4.0%}  ' for f in F) + f'  n={n}')
