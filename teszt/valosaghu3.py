# Valósághű szerkezet a rajzolt pályákhoz is (2026-12-16, Zsófi: „A reális piacok szerkezete is legyen reális.”).
# A forgatokonyv.py fordulópontjai (Zsófi rajzai: A, B, B2, C1R/C1D/C2R/C2D, UPG/UPL) MARADNAK, de két fordulópont között a mozgás
#  HYPE-ritmusú: esés-láb legfeljebb 20–35 % (utána visszateszt a láb 38–62 %-áig), emelkedés-láb legfeljebb 25–45 % (utána
#  visszahúzódás a láb 38–62 %-áig), és minden láb gyertyái egy VALÓDI HYPE-szakaszból jönnek, amelynek a saját elmozdulása közel van
#  a lábéhoz (a belső oda-vissza mozgás, a kanócok, a volumen valódi). A valódi HYPE 2 év alatt: esés visszateszt nélkül legfeljebb 38 %,
#  emelkedés visszahúzódás nélkül legfeljebb 56 %, 5 %-os fordulók havonta kb. 22.
# v3 (2026-12-16, Zsófi: „150-ig nem megy fel úgy, hogy a 100-at minimum kétszer ne csekkolná vissza”): KULCSSZINTEK – a valódi múlt nagy
#  (±15 napos) napi csúcsai/aljai (98–97, 77–75, 59,6, 50, 45,8, 38,3, 28,5, 22, 18,4, 12,1, 9,3), a kerek 50-esek (100, 150, 200 …) és a pálya már
#  elért fordulópontjai; ha egy szakasz legalább 5 %-kal átlép egy kulcsszintet, az ár áttöri (+3–8 %), visszateszteli (±1,5 %), újra elmegy, és
#  MÁSODSZOR is visszateszteli, csak utána halad tovább. Minden láb legalább 1,5 nap; ha így a rajz egy fordulópontja nem fér bele az idejébe,
#  később jön (a szint marad, az időpont csúszik).
# Használat: python3 teszt/valosaghu3.py B data/stressz/vk-b.json data/stressz/vk-b-btc.json
import sys, json, numpy as np, pandas as pd
which, dst, dstb = sys.argv[1], sys.argv[2], sys.argv[3]
src = open('teszt/forgatokonyv.py', encoding='utf-8').read().split('rng = np.random.default_rng(7)')[0]
g = {'__name__': 'fk'}; sys.argv = ['fk', which, '/dev/null', '/dev/null']; exec(src, g)
W, D, Bt, b5, ts = g['W'], g['D'], g['Bt'], g['b5'], g['ts']
# 2026-12-16, Zsófi: „150-ről nem lesz markdown 25-ig … szerintem 75-ig tesztel vissza, az egy SOW lesz” (a B eleje – 96 → 25 SOW – „még oké”)
if which == 'B':
    k = [i for i, w in enumerate(W) if w[2] == 'UT'][0]
    W = W[:k + 1] + [('2028-03-12', 75.0, 'SOW'), ('2028-04-24', 98.0, 'LPSY'), ('2028-07-25', 78.0, ''), ('2028-09-04', 97.0, ''), ('2028-10-07', 84.0, '')]
N0 = len(b5); lp = np.log(b5[:, 4]); BAR = 300000
rng = np.random.default_rng(abs(hash(which)) % 2**32 if False else sum(map(ord, which)) * 7919)
# 1) a fordulópontok közé HYPE-ritmusú lábak + a kulcsszintek dupla visszatesztje
KEYS = [97.5, 76.0, 59.6, 50.0, 45.8, 38.3, 28.5, 22.0, 18.4, 12.1, 9.3] + [50.0 * k for k in range(2, 13)]
def merge(ks):
    out = []
    for k in sorted(ks):
        if not out or k > out[-1] * 1.04: out.append(k)
    return out
def zig(x, P):
    sub = []
    if P < x:
        while x * (1 - 0.35) > P:
            L = max(x * (1 - rng.uniform(0.20, 0.35)), P * 1.02); back = L + rng.uniform(0.38, 0.62) * (x - L); sub += [L, back]; x = back
            if L <= P * 1.03: break
    else:
        while x * 1.32 < P:
            U = min(x * (1 + rng.uniform(0.20, 0.30)), P * 0.98); back = U - rng.uniform(0.38, 0.62) * (U - x); sub += [U, back]; x = back
            if U >= P * 0.97: break
    return sub + [P]
ST = {'bot': b5[-1, 4], 'hi': b5[-1, 4], 'top': b5[-1, 4], 'low': b5[-1, 4]}; MINB = int(1.5 * 288); p = b5[-1, 4]; tt0 = b5[-1, 0]; legs = []; lastDir, lastFrom = 0, p; reached = []; shift = 0
for d, P, name in W:
    T = ts(d) + shift; x = p; dr = 1 if P > x else -1; sub = []
    if dr == lastDir and abs(np.log(x / lastFrom)) > 0.15:
        back = x - rng.uniform(0.38, 0.5) * (x - lastFrom); sub.append(back); x = back
    ks = [k for k in merge(KEYS + reached) if (x * 1.05 < k < P / 1.05 if dr > 0 else P * 1.05 < k < x / 1.05)]
    ks = sorted(ks, reverse=(dr < 0))
    for k in ks:
        sub += zig(x, k); u1, u2 = rng.uniform(0.03, 0.08), rng.uniform(0.04, 0.10)
        sub += [k * (1 + dr * u1), k * (1 + rng.uniform(-0.015, 0.01) * dr), k * (1 + dr * u2), k * (1 + rng.uniform(-0.015, 0.01) * dr)]; x = sub[-1]
    sub += zig(x, P)
    # a kulcsszint-visszatesztek sekélyek – ha így egy irányba túl messzire jutna (fel > 45 %, le > 33 % rendes, 38–62 %-os visszateszt nélkül),
    #  közbe rendes visszateszt kerül (a valódi HYPE: legfeljebb 56 % fel / 38 % le)
    out_ = []
    for q in sub:
        ins = None
        # felfelé futás: BOT (indulás) – HI (csúcs); rendes visszateszt = a futás 38 %-a
        if q < ST['bot'] and ST['hi'] == ST['bot']: ST['bot'] = ST['hi'] = q
        else:
            ST['hi'] = max(ST['hi'], q)
            if ST['hi'] - q >= 0.382 * (ST['hi'] - ST['bot']): ST['bot'] = ST['hi'] = q
            elif ST['hi'] / ST['bot'] > 1.45 and q == ST['hi'] and q != P: ins = q - rng.uniform(0.40, 0.55) * (q - ST['bot'])
        # lefelé futás: TOP – LOW
        if q > ST['top'] and ST['low'] == ST['top']: ST['top'] = ST['low'] = q
        else:
            ST['low'] = min(ST['low'], q)
            if q - ST['low'] >= 0.382 * (ST['top'] - ST['low']): ST['top'] = ST['low'] = q
            elif ST['low'] / ST['top'] < 0.67 and q == ST['low'] and q != P and ins is None: ins = q + rng.uniform(0.40, 0.55) * (ST['top'] - q)
        out_.append(q)
        if ins is not None: out_.append(ins); ST.update(bot=ins, hi=ins, top=ins, low=ins)
    sub = out_
    pts = [p] + sub; w = np.array([abs(np.log(pts[k + 1] / pts[k])) + 0.02 for k in range(len(sub))])
    avail = int((T - (tt0 + sum(n for _, n in legs) * BAR)) // BAR); need = MINB * len(sub)
    if avail < need: shift += (need - avail) * BAR; avail = need
    ns = np.maximum(MINB, np.floor(avail * w / w.sum())).astype(int); ns[-1] = max(MINB, avail - ns[:-1].sum())
    # hosszú lábak (> 7 nap) oda-vissza darabolva (±6–12 %, a végpontok közé szorítva)
    for k in range(len(sub)):
        a0, a1 = pts[k], pts[k + 1]; m = int(ns[k] // (7 * 288)); lo, hi = min(a0, a1), max(a0, a1)
        if hi / lo < 1.12: lo, hi = lo * 0.94, hi * 1.06
        if m == 0: legs.append((a1, int(ns[k]))); continue
        per = int(ns[k] // (m + 1))
        for j in range(1, m + 1):
            base = a0 * (a1 / a0) ** (j / (m + 1)); sg = 1 if j % 2 else -1
            legs.append((float(np.clip(base * (1 + sg * rng.uniform(0.06, 0.12)), lo, hi)), per))
        legs.append((a1, int(ns[k] - per * m)))
    reached.append(P); lastDir, lastFrom = dr, pts[-2]; p = P
END = ts('2028-10-07'); tot = 0; legs2 = []
for P, n in legs:
    if tt0 + (tot + n) * BAR > END: n = int((END - tt0) // BAR) - tot
    if n < 12: break
    legs2.append((P, n)); tot += n
legs = legs2
print('a rajz időpontjai összesen ennyit csúsztak:', round(shift / 86400000, 1), 'nap')
# 2) gyertyák valódi szakaszokból
out = []; p = b5[-1, 4]; tt = b5[-1, 0]
for P, n in legs:
    R = np.log(P / p); s0 = np.arange(1, N0 - n - 1); r = lp[s0 + n - 1] - lp[s0 - 1]
    cand = s0[np.argsort(np.abs(r - R))[:40]]; best = None
    for s in cand:
        seg = lp[s:s + n] - lp[s - 1]; corr = (R - seg[-1]) / n; path = seg + corr * np.arange(1, n + 1)
        hi, lo = max(0, R), min(0, R); over = max(0, path.max() - hi) + max(0, lo - path.min()); sc = over + abs(corr) * n * 2
        if best is None or sc < best[0]: best = (sc, s, path)
    _, s, path = best; sr = b5[s:s + n]; prev = p; cl = p * np.exp(path)
    for k in range(n):
        c = cl[k]; m = c / sr[k, 4]; o = prev
        out.append([tt + (k + 1) * BAR, o, max(sr[k, 2] * m, o, c), min(sr[k, 3] * m, o, c), c, sr[k, 5]]); prev = c
    tt += n * BAR; p = cl[-1]
new = np.array(out)
def agg(a, ms):
    k = (a[:, 0] // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(a)]
    return np.c_[k[st] * ms, a[st, 1], np.maximum.reduceat(a[:, 2], st), np.minimum.reduceat(a[:, 3], st), a[en - 1, 4], np.add.reduceat(a[:, 5], st)]
full = np.r_[b5, new]; D['b5'] = full.tolist()
for key, ms in (('b1h', 3600000), ('b4h', 14400000), ('d1', 86400000)): D[key] = agg(full, ms).tolist()
D['forgatokonyv'] = {'valt': which + ' (valósághű)', 'kezd': int(b5[-1, 0]), 'pontok': W}
json.dump(D, open(dst, 'w'), separators=(',', ':'))
bb = Bt['b1h']; lastT, lastC = bb[-1][0], bb[-1][4]; h1 = agg(new, 3600000); ref = b5[-1, 4]
for x in h1:
    if x[0] > lastT: m = lastC / ref; bb.append([x[0], x[1] * m, x[2] * m, x[3] * m, x[4] * m, x[5]])
json.dump(Bt, open(dstb, 'w'), separators=(',', ':'))
# a fordulópontok tartása
for d, P, name in W:
    T = ts(d); k = np.searchsorted(new[:, 0], T)
    if k < len(new): print(f'  {d} {name or "":9s} rajz {P:7.2f}  pálya {new[min(k, len(new) - 1), 4]:7.2f}')
print(which, 'kész:', len(legs), 'láb')
