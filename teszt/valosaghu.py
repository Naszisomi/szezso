# Valósághű mélyesés-pályák (2026-12-16, Zsófi: „hogyan esik le úgy 9 dollárra az ár, hogy közben nem tesztel vissza rendesen, mert
#  ilyen nincs a hypenál … rommá kereskednek mindent” → „Csinálj valósághű pályákat először”).
# A régi D9/D2 pályák (forgatokonyv.py) egy lendületből estek 80–96 %-ot rendes visszateszt nélkül; a valódi HYPE 2 év alatt legfeljebb
#  38 %-ot esett egyhuzamban (utána legalább 38 %-os visszapattanás jött), és kb. kétszer annyi 5 %-os fordulót csinált.
# Itt:
#  1) a nagy pálya HYPE-ritmusú: esés-láb 20–35 % (a csúcstól), utána visszateszt a láb 38–62 %-áig, alacsonyabb csúcs, újabb láb – a
#     célmélypontig; lent bázis (oldalazás visszatesztekkel), majd lassú visszaemelkedés, ugyanilyen lábakkal.
#  2) minden láb gyertyái egy VALÓDI HYPE-szakaszból jönnek, amelynek a SAJÁT elmozdulása közel van a lábéhoz (a belső szerkezet – a
#     visszatesztek, a kanócok, a volumen – valódi), csak egy kis egyenletes korrekció illeszti a végpontokhoz.
#  3) a végén ellenőrzés: leghosszabb esés 38 %-os visszateszt nélkül, 5 %-os fordulók havonta – a valódi HYPE-hoz mérve.
# Használat: python3 teszt/valosaghu.py D9RL data/stressz/fk-d9rl.json data/stressz/fk-d9rl-btc.json
import sys, json, numpy as np, pandas as pd
which, dst, dstb = sys.argv[1], sys.argv[2], sys.argv[3]
D = json.load(open('data/h24-hype.json')); Bt = json.load(open('data/h24-btc.json'))
b5 = np.array(D['b5'], float); N0 = len(b5); lp = np.log(b5[:, 4])
BAR = 300000; DAY = 288
rng = np.random.default_rng({'D9RL': 11, 'D9RG': 12, 'D2RL': 13, 'D2RG': 14}[which])
low = 9.0 if which.startswith('D9') else 2.0
fast = which.endswith('G')
# lábhosszak (napban): lassú – esés 7–12, visszateszt 4–8; gyors – esés 2–4, visszateszt 1–3
dd = (2, 4) if fast else (7, 12); du = (1, 3) if fast else (4, 8)
p0 = b5[-1, 4]; t0 = b5[-1, 0]; END = pd.Timestamp('2028-10-07', tz='UTC').value // 10**6
legs = []   # (ár, napok)
H = p0
while True:
    drop = rng.uniform(0.20, 0.35); L = H * (1 - drop)
    if L <= low * 1.05: legs.append((low, rng.uniform(*dd))); break
    legs.append((L, rng.uniform(*dd)))
    H = L + rng.uniform(0.38, 0.62) * (H - L); legs.append((H, rng.uniform(*du)))
# lent: bázis visszatesztekkel (±15–25 %), aztán lassú visszaemelkedés emelkedő aljakkal, a pálya végéig
P = low; t = t0 + sum(d for _, d in legs) * 86400000
base_end = t + (60 if fast else 45) * 86400000
while t < base_end:
    up = P * rng.uniform(1.15, 1.25); legs.append((up, rng.uniform(3, 7))); P = low * rng.uniform(1.0, 1.08); legs.append((P, rng.uniform(3, 7)))
    t += sum(d for _, d in legs[-2:]) * 86400000
# a visszaemelkedés célja a pálya végére (mint a régi pályáknál: 9 $ → kb. 25 $, 2 $ → kb. 6 $); a visszateszt mélysége ehhez igazodik
#  (38–90 % – oda-vissza kereskedés), így a pálya nem lő el
tgt = 25.0 if low == 9.0 else 6.0; tb = t
while t < END:
    up = P * rng.uniform(1.15, 1.30); d1 = rng.uniform(5, 10); legs.append((up, d1))
    d2 = rng.uniform(4, 9); t2 = t + (d1 + d2) * 86400000; g = low * (tgt / low) ** min(1, (t2 - tb) / (END - tb)) * rng.uniform(0.95, 1.05)
    r = min(0.9, max(0.38, (up - g) / max(1e-9, up - P))); P = up - r * (up - P); legs.append((P, d2)); t = t2
# gyertyák: valódi szakasz, amelynek a saját elmozdulása közel van a lábéhoz
out = []; p = p0; tt = t0; W = []
for P, days in legs:
    n = max(12, int(days * DAY)); R = np.log(P / p)
    if tt + n * BAR > END: n = int((END - tt) // BAR)
    if n < 12: break
    s0 = np.arange(1, N0 - n - 1); r = lp[s0 + n - 1] - lp[s0 - 1]
    cand = s0[np.argsort(np.abs(r - R))[:40]]; best = None
    for s in cand:
        seg = lp[s:s + n] - lp[s - 1]; corr = (R - seg[-1]) / n; path = seg + corr * np.arange(1, n + 1)
        hi, lo = max(0, R), min(0, R); over = max(0, path.max() - hi) + max(0, lo - path.min())
        sc = over + abs(corr) * n * 2
        if best is None or sc < best[0]: best = (sc, s, path)
    _, s, path = best; src = b5[s:s + n]; prev = p; cl = p * np.exp(path)
    for k in range(n):
        c = cl[k]; m = c / src[k, 4]; o = prev
        out.append([tt + (k + 1) * BAR, o, max(src[k, 2] * m, o, c), min(src[k, 3] * m, o, c), c, src[k, 5]]); prev = c
    tt += n * BAR; p = cl[-1]; W.append((pd.Timestamp(int(tt), unit='ms').strftime('%Y-%m-%d'), round(float(P), 2)))
new = np.array(out)
def agg(a, ms):
    k = (a[:, 0] // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(a)]
    return np.c_[k[st] * ms, a[st, 1], np.maximum.reduceat(a[:, 2], st), np.minimum.reduceat(a[:, 3], st), a[en - 1, 4], np.add.reduceat(a[:, 5], st)]
full = np.r_[b5, new]
D['b5'] = full.tolist()
for key, ms in (('b1h', 3600000), ('b4h', 14400000), ('d1', 86400000)): D[key] = agg(full, ms).tolist()
D['forgatokonyv'] = {'valt': which, 'kezd': int(b5[-1, 0]), 'pontok': W}
json.dump(D, open(dst, 'w'), separators=(',', ':'))
bb = Bt['b1h']; lastT, lastC = bb[-1][0], bb[-1][4]; h1 = agg(new, 3600000); ref = b5[-1, 4]
for x in h1:
    if x[0] > lastT: m = lastC / ref; bb.append([x[0], x[1] * m, x[2] * m, x[3] * m, x[4] * m, x[5]])
json.dump(Bt, open(dstb, 'w'), separators=(',', ':'))
# ellenőrzés (a valódi HYPE-hoz mérve)
def stats(c, t):
    top = low_ = c[0]; best = 0
    for x in c:
        if x > top and low_ == top: top = low_ = x; continue
        low_ = min(low_, x); f = top - low_
        if f > 0 and x - low_ >= 0.382 * f: top = low_ = x; continue
        best = max(best, 1 - low_ / top)
    z = 0; d = 0; ext = c[0]
    for x in c:
        if d >= 0:
            if x > ext: ext = x
            elif x < ext * 0.95: z += 1; d = -1; ext = x
        if d < 0:
            if x < ext: ext = x
            elif x > ext * 1.05: z += 1; d = 1; ext = x
    return best, z / ((t[-1] - t[0]) / 86400000) * 30
h = agg(new, 3600000); b, z = stats(h[:, 4], h[:, 0])
print(f'{which}: {len(legs)} láb, mélypont {new[:, 3].min():.2f} ({pd.Timestamp(int(new[new[:, 3].argmin(), 0]), unit="ms"):%Y-%m-%d}), vége {new[-1, 4]:.2f}')
print(f'  leghosszabb esés 38 %-os visszateszt nélkül: {b * 100:.0f} % · 5 %-os fordulók havonta: {z:.1f}')
