# Valósághű szerkezet a rajzolt pályákhoz is (2026-12-16, Zsófi: „A reális piacok szerkezete is legyen reális.”).
# A forgatokonyv.py fordulópontjai (Zsófi rajzai: A, B, B2, C1R/C1D/C2R/C2D, UPG/UPL) MARADNAK, de két fordulópont között a mozgás
#  HYPE-ritmusú: esés-láb legfeljebb 20–35 % (utána visszateszt a láb 38–62 %-áig), emelkedés-láb legfeljebb 25–45 % (utána
#  visszahúzódás a láb 38–62 %-áig), és minden láb gyertyái egy VALÓDI HYPE-szakaszból jönnek, amelynek a saját elmozdulása közel van
#  a lábéhoz (a belső oda-vissza mozgás, a kanócok, a volumen valódi). A valódi HYPE 2 év alatt: esés visszateszt nélkül legfeljebb 38 %,
#  emelkedés visszahúzódás nélkül legfeljebb 56 %, 5 %-os fordulók havonta kb. 22.
# Használat: python3 teszt/valosaghu2.py A data/stressz/vh-a.json data/stressz/vh-a-btc.json
import sys, json, numpy as np, pandas as pd
which, dst, dstb = sys.argv[1], sys.argv[2], sys.argv[3]
src = open('teszt/forgatokonyv.py', encoding='utf-8').read().split('rng = np.random.default_rng(7)')[0]
g = {'__name__': 'fk'}; sys.argv = ['fk', which, '/dev/null', '/dev/null']; exec(src, g)
W, D, Bt, b5, ts = g['W'], g['D'], g['Bt'], g['b5'], g['ts']
N0 = len(b5); lp = np.log(b5[:, 4]); BAR = 300000
rng = np.random.default_rng(abs(hash(which)) % 2**32 if False else sum(map(ord, which)) * 7919)
# 1) a fordulópontok közé HYPE-ritmusú lábak
p = b5[-1, 4]; t = b5[-1, 0]; legs = []   # (cél ár, gyertyák száma)
lastDir, lastFrom = 0, p
for d, P, name in W:
    T = ts(d); n = int((T - t) // BAR); sub = []; x = p; dr = 1 if P > x else -1
    # ha a rajz ugyanabba az irányba folytatódik, előbb visszateszt (a fordulópont marad a szélső pont)
    if dr == lastDir and abs(np.log(x / lastFrom)) > 0.15:
        back = x - rng.uniform(0.38, 0.5) * (x - lastFrom); sub.append(back); x = back
    if P < x:
        while x * (1 - 0.35) > P * 1.0:
            L = x * (1 - rng.uniform(0.20, 0.35)); L = max(L, P * 1.02)
            back = L + rng.uniform(0.38, 0.62) * (x - L); sub += [L, back]; x = back
            if L <= P * 1.03: break
    else:
        while x * 1.32 < P:
            U = x * (1 + rng.uniform(0.20, 0.30)); U = min(U, P * 0.98)
            back = U - rng.uniform(0.38, 0.62) * (U - x); sub += [U, back]; x = back
            if U >= P * 0.97: break
    sub.append(P)
    # hosszú lábak (> 7 nap) oda-vissza darabolva: ±6–12 % a két végpont közti egyenes körül, a végpontok közé szorítva (a HYPE „rommá kereskedése”)
    pts0 = [x0 for x0 in [p] + sub]; sub2 = []
    tot = sum(abs(np.log(pts0[k + 1] / pts0[k])) + 0.02 for k in range(len(sub)))
    for k in range(len(sub)):
        a0, a1 = pts0[k], pts0[k + 1]; nk = n * (abs(np.log(a1 / a0)) + 0.02) / tot; m = int(nk // (7 * 288))
        lo, hi = min(a0, a1), max(a0, a1)
        if hi / lo < 1.12: lo, hi = lo * 0.94, hi * 1.06
        for j in range(1, m + 1):
            base = a0 * (a1 / a0) ** (j / (m + 1)); sg = 1 if j % 2 else -1
            sub2.append(float(np.clip(base * (1 + sg * rng.uniform(0.06, 0.12)), lo, hi)))
        sub2.append(a1)
    sub = sub2; lastDir, lastFrom = dr, (pts0[-2] if len(pts0) > 1 else p)
    # idő a lábak között a log-elmozdulás arányában (min. 1 nap / láb, ha belefér)
    pts = [p] + sub; w = np.array([abs(np.log(pts[k + 1] / pts[k])) + 0.02 for k in range(len(sub))]); ns = np.maximum(12, np.floor(n * w / w.sum())).astype(int)
    ns[-1] = max(12, n - ns[:-1].sum())
    legs += list(zip(sub, ns)); p = P; t = T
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
