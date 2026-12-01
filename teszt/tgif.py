# TGIF-szabály: „long a TGIF-szint alól” (bikás héten), short fölüle (medvés héten).
# Belépő: amikor az ár a nap folyamán először x × 1h ATR-rel a TGIF alá (medvés héten fölé) ér; siker: az ár visszaér
# a TGIF-szintig, mielőtt még x × ATR-t esne (szimmetrikus). Kontroll: ugyanez egy vak szinttel, amely a nap nyitásától
# a TGIF-fel azonos oldalon, 0,6–1,4-szeres távolságra van. Használat: python3 teszt/tgif.py data/h24-hype.json
import sys, os, random
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.argv = sys.argv[:2]
from szintek import LV, T, Hh, L, C, ATR, N, SPLIT, O
random.seed(5)
def run(lvl, d, a, z, x):
    ent = lvl - d * x * ATR[a]
    w = np.flatnonzero((L[a + 1:z] <= ent) if d > 0 else (Hh[a + 1:z] >= ent))
    if not len(w): return None
    i = a + 1 + w[0]; tg = lvl; sl = ent - d * x * ATR[i]
    for j in range(i + 1, min(N, i + 576)):
        if (L[j] <= sl) if d > 0 else (Hh[j] >= sl): return (0, T[i] < SPLIT)
        if (Hh[j] >= tg) if d > 0 else (L[j] <= tg): return (1, T[i] < SPLIT)
    return None
for x in (0.5, 1.0):
    for wk, dd in (('bikás hét → long a TGIF alól', 1), ('medvés hét → short a TGIF fölül', -1)):
        R = []; K = []
        for typ, p, a, z, d in LV:
            if typ != 'TGIF szint' or d != dd: continue
            r = run(p, d, a, z, x); R += [r] if r else []
            for _ in range(20):
                pc = C[a] + (p - C[a]) * random.uniform(0.6, 1.4)
                if abs(pc - p) >= 0.25 * ATR[a]: break
            r = run(pc, d, a, z, x); K += [r] if r else []
        R = np.array(R, float); K = np.array(K, float)
        f = lambda A, h=None: (A[:, 0].mean() if h is None else A[A[:, 1] == h, 0].mean())
        print(f'{wk}, {x} ATR: n={len(R)}  siker {f(R):.0%} (1. félév {f(R,1):.0%}, 2. {f(R,0):.0%})  |  vak n={len(K)}  {f(K):.0%} (1. {f(K,1):.0%}, 2. {f(K,0):.0%})')
