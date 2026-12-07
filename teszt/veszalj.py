# Aljjelzés-e a vészjelző? (Zsófi, 2026-12-07: „vészfék-jelzésként kezeltük, de voltaképpen aljjelzés lehet” – a dec. 5-i
# piros jelzés egybeesett a napi mélyponttal.) Csak HYPE, csak a gyertyákból mérhető rész: a vészjelző „Sebesség (5 p)” eleme
# (js/vesz.js: az utolsó lezárt 5 perces gyertya |záró − nyitó|-ja a megelőző 24 óra mediánjához: ≥ 4× sárga, ≥ 6× piros).
# A BTC 15 perces eleméhez nincs 5 perces BTC-adatunk; a többi elem (spread, könyv, nyomás, OI, funding) csak élőben van.
# Esemény: a jelzés lefelé gyertyán (alj-jelölt) vagy felfelé gyertyán (tető-jelölt); egy eseménycsoportból (6 órán belül) csak az első.
# Mérés a jelzés gyertyájának zárásától (előretekintés nélkül):
#   fordulás: +10% (ill. −10%) az ellenkező irányba, mielőtt az ár 10%-kal továbbmenne, 7 napon belül
#   mélység: mennyivel ment még tovább a mozgás iránya a fordulás előtt (a következő 72 óra szélső értéke)
#   alj-közelség: a jelzés a 7 napos (±3,5 nap) szélső érték 3%-án belül volt-e
# Kontroll: ugyanannyi véletlen 5 perces gyertya ugyanazzal az iránnyal.
import json, random
import numpy as np
random.seed(9)
b = np.array(json.load(open('data/h24-hype.json'))['b5'], float); T, O, H, L, C = b.T[:5]; n = len(b)
mv = np.abs(C - O); med = np.full(n, np.nan)
W = 288
for i in range(W, n):
    if i % 12 == 0 or i == W: m = np.median(mv[i - W:i]);
    med[i] = m   # a medián óránként frissül (a 288 gyertyás ablak alig változik 5 percenként)
ratio = mv / med
def evt(th):
    out = []; last = {1: -10**9, -1: -10**9}
    for i in range(W, n - 2016):
        if ratio[i] >= th and med[i] > 0:
            d = 1 if C[i] > O[i] else -1
            if i - last[d] >= 72: out.append((i, d)); last[d] = i
    return out
def meas(i, d):
    p = C[i]; rev = None; ext = p
    for j in range(i + 1, min(n, i + 2016)):
        if d < 0:
            ext = min(ext, L[j])
            if L[j] <= p * 0.90: rev = 0; break
            if H[j] >= p * 1.10: rev = 1; break
        else:
            ext = max(ext, H[j])
            if H[j] >= p * 1.10: rev = 0; break
            if L[j] <= p * 0.90: rev = 1; break
    rev = rev or 0
    lo, hi = max(0, i - 1008), min(n, i + 1008)
    near = (L[i] <= L[lo:hi].min() * 1.03) if d < 0 else (H[i] >= H[lo:hi].max() * 0.97)
    deep = (p - L[i + 1:i + 865].min()) / p if d < 0 else (H[i + 1:i + 865].max() - p) / p
    return rev, near, deep
mid = T[n // 2]
for th, nm in ((4, 'sárga (≥4×)'), (6, 'piros (≥6×)'), (10, 'nagyon erős (≥10×)')):
    E = evt(th)
    for d, side in ((-1, 'lefelé → alj-jelölt'), (1, 'felfelé → tető-jelölt')):
        e = [i for i, dd in E if dd == d]
        if not e: continue
        R = [meas(i, d) for i in e]; ctrl = [meas(random.randrange(W, n - 2016), d) for _ in range(max(300, len(e)))]
        f = lambda z, k: np.mean([x[k] for x in z])
        h1 = [meas(i, d) for i in e if T[i] < mid]; h2 = [meas(i, d) for i in e if T[i] >= mid]
        print(f"{nm:20} {side:22} n={len(e):4}  10%-os fordulás {f(R,0):4.0%} (véletlen {f(ctrl,0):4.0%}; félévek {f(h1,0) if h1 else float('nan'):4.0%} / {f(h2,0) if h2 else float('nan'):4.0%})"
              f"  | a 7 napos szélsőnél (3%-on belül) {f(R,1):4.0%} (véletlen {f(ctrl,1):4.0%})  | még ennyit ment tovább 72 ó alatt (medián) {np.median([x[2] for x in R]):.1%} (véletlen {np.median([x[2] for x in ctrl]):.1%})")
