# Nagy mozgás utáni korrekció (2026-12-05, Zsófi: „amikor a HYPE nagyot mozog, minimum 10 dollárt korrigál”).
# 1h gyertyákból zigzag (fordulás, ha az ár a szélső ponttól legalább R %-ot visszajön); a „nagy mozgás” egy legalább BIG %-os
# zigzag-láb; a korrekció az utána következő ellenirányú láb – dollárban, százalékban és a nagy láb arányában (visszahúzás).
# Használat: python3 teszt/korrekcio.py data/h24-hype.json
import sys, json, numpy as np
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b = np.array(D['b1h'], float); H, L, T = b[:, 2], b[:, 3], b[:, 0]
def zig(R):
    piv = [(0, H[0], 1)]; d = 0; ext = H[0]; ei = 0; up_ext, dn_ext = H[0], L[0]; ui = di = 0
    for i in range(1, len(b)):
        if H[i] > up_ext: up_ext, ui = H[i], i
        if L[i] < dn_ext: dn_ext, di = L[i], i
        if d >= 0 and L[i] <= up_ext * (1 - R) and ui >= piv[-1][0]:
            piv.append((ui, up_ext, 1)); d = -1; dn_ext, di = L[i], i
        elif d <= 0 and H[i] >= dn_ext * (1 + R) and di >= piv[-1][0]:
            piv.append((di, dn_ext, -1)); d = 1; up_ext, ui = H[i], i
    return piv[1:]
import datetime as dt
for R in (0.05,):
    P = zig(R)
    for BIG in (0.15, 0.20, 0.30):
        for kind in ('esés → felpattanás', 'emelkedés → visszahúzás'):
            rows = []
            for k in range(1, len(P) - 1):
                a, z, c = P[k - 1], P[k], P[k + 1]
                mv = (z[1] - a[1]) / a[1]
                if kind.startswith('esés') and mv <= -BIG or kind.startswith('emel') and mv >= BIG:
                    corr = abs(c[1] - z[1]); rows.append((T[z[0]], abs(z[1] - a[1]), corr, corr / z[1], corr / abs(z[1] - a[1]), z[1]))
            if not rows: continue
            r = np.array([x[1:] for x in rows])
            q = lambda j, f: f(r[:, j])
            print(f'nagy mozgás ≥ {int(BIG*100)} % ({kind}), {len(rows)} eset | korrekció $: átlag {r[:,1].mean():.2f}, medián {np.median(r[:,1]):.2f}, min {r[:,1].min():.2f}, max {r[:,1].max():.2f}, 10-es percentilis {np.percentile(r[:,1],10):.2f} | %: átlag {100*r[:,2].mean():.1f}, min {100*r[:,2].min():.1f}, max {100*r[:,2].max():.1f} | a nagy láb arányában: átlag {r[:,3].mean():.2f}, medián {np.median(r[:,3]):.2f}, min {r[:,3].min():.2f}, max {r[:,3].max():.2f} | ≥10 $: {int((r[:,1]>=10).sum())}/{len(rows)}')
            if BIG == 0.20:
                for x in rows: print('   ', dt.datetime.utcfromtimestamp(x[0]/1000).strftime('%Y-%m-%d'), f'láb {x[1]:.2f} $ (vége {x[5]:.2f}) → korrekció {x[2]:.2f} $ ({100*x[3]:.1f} %, {x[4]:.2f}×)')
