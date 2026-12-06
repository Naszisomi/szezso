# Eső/esőillat 2. lépés: a „szükséges” illatból (ami szinte minden mozgás előtt ott volt) indulva mely további jelek teszik pontossá.
# Keresés az első félben, ellenőrzés a második félben és a tükörben. Használat: python3 teszt/eso2.py
import sys, numpy as np, pandas as pd
sys.path.insert(0, 'teszt'); import eso
P = {k: eso.prep(eso.load(k)) for k in eso.MKT}; R = P['valós 2 év']; Tk = P['tükör']; half = R['N'] // 2
TR, TE, TT = (500, half), (half, R['N'] - 73), (500, Tk['N'] - 73)
BASES = {'alj (utána ≥15 %)': ['py:RSI-KDJ 15m (alj-oldal)', '1h:J<0', 'py:söprés + visszazárás (alj-oldal)'],
         'tető (utána ≥15 %)': ['py:RSI-KDJ 15m (tető-oldal)', '1h:J>100', 'py:söprés + visszazárás (tető-oldal)', 'py:volumencsúcs kanóccal (tető-oldal)'],
         'emelkedés ≥10 % 24 h': ['py:RSI-KDJ 15m (alj-oldal)', 'py:ellenmozgás ≥15 % / 24 h (tető-oldal)'],
         'esés ≥10 % 24 h': ['py:RSI-KDJ 15m (tető-oldal)', 'py:ellenmozgás ≥15 % / 24 h (alj-oldal)']}
names = [f for f in R['F'] if f in Tk['F']]
rows = []
for lab, bases in BASES.items():
    b1 = R['lab'][lab][R['valid']][:half].mean(); b2 = R['lab'][lab][TE[0]:TE[1]][R['valid'][TE[0]:TE[1]]].mean(); b4 = Tk['lab'][lab][Tk['valid']].mean()
    for base in bases:
        if base not in R['F']: continue
        beam = [((base,),) + eso.score(R, [base], lab, TR)[:3]]; seen = set()
        allc = list(beam)
        for depth in range(2, 9):
            nb = []
            for combo, n0, p0, r0 in beam:
                for f in names:
                    if f in combo: continue
                    c2 = tuple(sorted(combo + (f,)))
                    if c2 in seen: continue
                    seen.add(c2); n, p, r, _ = eso.score(R, list(c2), lab, TR)
                    if n >= 15 and p >= p0 + 0.03: nb.append((c2, n, p, r))
            if not nb: break
            beam = sorted(nb, key=lambda x: -(x[2] * min(1, x[3] * 3 if x[3] == x[3] else 0)))[:30]; allc += beam
        for combo, n, p, r in allc:
            n2, p2, r2, _ = eso.score(R, list(combo), lab, TE); n4, p4, r4, _ = eso.score(Tk, list(combo), lab, TT)
            rows.append(dict(eső=lab, alap=base, kombináció=' & '.join(combo), tag=len(combo), n1=n, p1=p, r1=r, n2=n2, p2=p2, r2=r2, n4=n4, p4=p4, r4=r4, v1=b1, v2=b2, v4=b4))
    print(lab, 'kész', file=sys.stderr)
X = pd.DataFrame(rows).drop_duplicates('kombináció'); X.to_csv('/tmp/eso/eredmeny2.csv', index=False)
