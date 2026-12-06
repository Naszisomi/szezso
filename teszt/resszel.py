# Rés szélén fordul-e az ár? (Zsófi, 2026-12-06: „a zöld és sárga már a felső határánál meglökheti fel az árat;
# a sárga és lila, illetve a nagyobb rések erősebben reagálnak”)
# Rés = két egymást követő gyertya teste közti űr (js/engine/gaps.js szabálya). Szín: fel = zöld (két sárga CRT között sárga),
# le = piros (két lila CRT között lila). CRT gyertya: test > a két kanóc összege. Nagy rés: >= 1 ATR.
# Esemény: az ár a rés KÖZELI szélét először érinti, a nyitás utáni 3. gyertyától, a résen kívülről érkezve.
#   felfelé nyílt rés (alatta van): felülről jön, érinti a felső szélt -> fordulás = +1,5% a szél fölé, mielőtt a rés ALSÓ szélét eléri
#   lefelé nyílt rés (fölötte): alulról jön, érinti az alsó szélt -> fordulás = -1,5% a szél alá, mielőtt a FELSŐ szélt eléri
# Bukás: ha az ár a rés TÚLSÓ szélén TOLF-nél (alap 1%) jobban túlmegy, mielőtt a fordulás megvan.
# Kontroll: ugyanakkora vak sáv, a rés szélétől 1-3 résnyi + 0,5-2 ATR távolságra ugyanazon az oldalon, ugyanígy mérve.
# Útvonal az 5m gyertyákon, legfeljebb 7 nap.
import json, sys, random
import numpy as np
random.seed(7)
eszk = sys.argv[1] if len(sys.argv) > 1 else 'hype'
D = json.load(open(f'data/h24-{eszk}.json'))
if 'b5' in D: b = np.array(D['b5'], float)
else: b = np.array(D['b1h'], float)
T, O, H, L, C = b[:, 0], b[:, 1], b[:, 2], b[:, 3], b[:, 4]; N = len(b)
STEP = int(np.median(np.diff(T)))
HOR = int(7 * 86400000 / STEP); REV = 0.015
TOLF = float(sys.argv[2]) if len(sys.argv) > 2 else 0.01   # a túlsó szélen túl ennyi még belefér (a rések gyakran csak centesek)

def agg(ms):
    k = (T // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N]
    return dict(o=O[st], h=np.maximum.reduceat(H, st), l=np.minimum.reduceat(L, st), c=C[en - 1], e=en - 1)

def atr(B, n=14):
    h, l, c = B['h'], B['l'], B['c']; pc = np.r_[c[0], c[:-1]]
    tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc))); a = np.empty(len(tr)); a[0] = tr[0]
    for i in range(1, len(tr)): a[i] = (a[i - 1] * (n - 1) + tr[i]) / n
    return a

def path(start, edge, other, up):
    """up=True: a rés alatt van, felülről jövünk. Visszaad: 1 fordult, 0 nem (kitöltötte vagy lejárt), None ha nincs érintés."""
    end = min(N, start + HOR * 4)
    for i in range(start, end):
        if up and L[i] <= edge:
            for j in range(i, min(N, i + HOR)):
                if L[j] <= other * (1 - TOLF): return 0
                if H[j] >= edge * (1 + REV) and j > i: return 1
            return 0
        if not up and H[i] >= edge:
            for j in range(i, min(N, i + HOR)):
                if H[j] >= other * (1 + TOLF): return 0
                if L[j] <= edge * (1 - REV) and j > i: return 1
            return 0
    return None

res = {}
for tf, ms in (('1h', 3600000), ('4h', 14400000), ('1D', 86400000)):
    if ms < STEP: continue
    B = agg(ms); A = atr(B)
    bo, bc = B['o'], B['c']; body = abs(bc - bo); wick = B['h'] - B['l'] - body
    crtU = (body > wick) & (bc > bo); crtD = (body > wick) & (bc < bo)
    for i in range(15, len(bo) - 3):
        lo1, hi1 = min(bo[i-1], bc[i-1]), max(bo[i-1], bc[i-1]); lo2, hi2 = min(bo[i], bc[i]), max(bo[i], bc[i])
        if lo2 > hi1: up, g_lo, g_hi = True, hi1, lo2
        elif hi2 < lo1: up, g_lo, g_hi = False, hi2, lo1
        else: continue
        w = g_hi - g_lo
        if w < 0.02 * A[i]: continue
        szin = ('sárga' if crtU[i-1] and crtU[i] else 'zöld') if up else ('lila' if crtD[i-1] and crtD[i] else 'piros')
        nagy = w >= A[i]
        s5 = B['e'][i + 2] + 1   # a 3. gyertya után indul
        # rés alatta (up): a felső szél a közeli; az ár a nyitás után fölötte van
        r = path(s5, g_hi, g_lo, True) if up else path(s5, g_lo, g_hi, False)
        if r is None: continue
        # kontroll: vak sáv ugyanazon az oldalon, távolabb
        sh = w * random.uniform(1, 3) + A[i] * random.uniform(0.5, 2)
        rc = path(s5, g_hi - sh, g_lo - sh, True) if up else path(s5, g_lo + sh, g_hi + sh, False)
        key = (tf, szin, 'nagy' if nagy else 'kicsi')
        res.setdefault(key, []).append((r, rc, int(T[s5] >= np.median(T))))
out = []
for k in sorted(res):
    v = res[k]; n = len(v); f = sum(x[0] for x in v) / n
    cv = [x[1] for x in v if x[1] is not None]; fc = sum(cv) / len(cv) if cv else float('nan')
    h1 = [x[0] for x in v if x[2] == 0]; h2 = [x[0] for x in v if x[2] == 1]
    out.append((k, n, f, fc, sum(h1) / max(1, len(h1)), sum(h2) / max(1, len(h2))))
    print(f"{k[0]:3} {k[1]:6} {k[2]:6} n={n:4}  fordult {f:5.0%}  vak sáv {fc:5.0%}  1.félév {out[-1][4]:4.0%}  2.félév {out[-1][5]:4.0%}")
json.dump([[list(k), n, f, fc, a, b2] for k, n, f, fc, a, b2 in out], open(f'/tmp/resszel_{eszk}.json', 'w'))
