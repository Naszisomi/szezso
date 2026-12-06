# „Az út” mérése (Zsófi, 2026-12-06). Állomás = ahol több eszköz szintje egy árra esik (tűrés TOL %).
# Eszközcsaládok (Zsófi felsorolása szerint): FIB, RÉS, MINTA, CRT, SMC, ELLIOTT, GANN, + GYAKORI ÁR (VP/POC) és EGYÉB.
# A) Reakció: ha az ár eléri az állomást, előbb fordul-e R %-ot, mint hogy R %-kal áttöri – összevetve egy ugyanolyan
#    távolságú, egyezés nélküli kontrollszinttel.
# B) Út: a legközelebbi erős állomás fölötte és alatta – melyiket éri el előbb (7 napon belül), a távolságból adódó
#    esélyhez képest; és ha a szerkezetolvasó összesített iránya (dir) ezt mondja, gyakrabban jön-e be.
# Használat: python3 teszt/ut.py <adat.json> <ut.jsonl> [TOL=0.3] [R=1.5]
import sys, json, numpy as np, collections
SRC, FJ = sys.argv[1], sys.argv[2]
TOL = float(sys.argv[3]) / 100 if len(sys.argv) > 3 else 0.003
R = float(sys.argv[4]) / 100 if len(sys.argv) > 4 else 0.015
FAM = {'FIB': 'FIB', 'GP': 'FIB', 'OTE': 'FIB', 'GAP': 'RÉS', 'FVG': 'RÉS', 'MINTA': 'MINTA', 'MINTA½': 'MINTA', 'MINTAVONAL': 'MINTA',
       'WY': 'MINTA', 'CRT': 'CRT', 'LIQ': 'SMC', 'PD': 'SMC', 'POI': 'SMC', 'EW': 'ELLIOTT', 'GANN': 'GANN', 'VP': 'GYAKORI', 'GY': 'GYAKORI'}
fam = lambda k: FAM.get(k[:-1] if k.endswith('4') and k[:-1] in FAM else k, 'EGYÉB')
b5 = np.array(json.load(open(SRC))['b5'], float); T5 = b5[:, 0].astype(np.int64)
rows = [json.loads(l) for l in open(FJ)]

def stations(r):
    c = r['c']; pts = [(p, fam(k)) for p, k in r['L'] if p and abs(p / c - 1) < 0.25]
    zs = [(b, t, fam(k)) for b, t, k in r['Z'] if abs(b / c - 1) < 0.25]
    cand = sorted(set([p for p, _ in pts] + [x for b, t, _ in zs for x in (b, t)]))
    st = []
    for x in cand:
        tol = x * TOL; F = {f for p, f in pts if abs(p - x) <= tol} | {f for b, t, f in zs if b - tol <= x <= t + tol}
        if r.get('gann') and abs(x / c - 1) < 0.02: F.add('GANN')
        Z = F - {'EGYÉB'}
        st.append((x, len(Z), F))
    # összevonás: a tűrésen belül a legerősebb marad
    st.sort(); out = []
    for s in st:
        if out and s[0] - out[-1][0] <= s[0] * TOL:
            if s[1] > out[-1][1]: out[-1] = s
        else: out.append(s)
    return out

def first_touch(j0, lvl, up, maxbars):
    seg = b5[j0:j0 + maxbars]
    k = np.flatnonzero(seg[:, 2] >= lvl) if up else np.flatnonzero(seg[:, 3] <= lvl)
    return j0 + k[0] if len(k) else None

def react(j, lvl, up):
    # az érintés után: előbb visszafordul R-rel (up: lvl·(1−R) alá), vagy áttör R-rel (lvl·(1+R) fölé)?  pesszimista: azonos gyertyán áttörés
    seg = b5[j:j + 72 * 12]
    if up: rv = np.flatnonzero(seg[:, 3] <= lvl * (1 - R)); br = np.flatnonzero(seg[:, 2] >= lvl * (1 + R))
    else: rv = np.flatnonzero(seg[:, 2] >= lvl * (1 + R)); br = np.flatnonzero(seg[:, 3] <= lvl * (1 - R))
    a = rv[0] if len(rv) else 10 ** 9; b = br[0] if len(br) else 10 ** 9
    if a == b == 10 ** 9: return None
    return a < b

half = rows[len(rows) // 2]['t']
A = collections.defaultdict(lambda: [0, 0]); M = collections.defaultdict(lambda: [0, 0]); B = collections.defaultdict(list)
for idx in range(0, len(rows) - 200, 4):
    r = rows[idx]; t = r['t']; c = r['c']; j0 = np.searchsorted(T5, t)
    if j0 + 12 * 24 * 7 >= len(b5): break
    S = stations(r); part = 1 if t < half else 2
    for up in (True, False):
        cand = [s for s in S if (s[0] > c * 1.005 if up else s[0] < c * 0.995) and abs(s[0] / c - 1) < 0.08]
        cand.sort(key=lambda s: abs(s[0] - c))
        if not cand: continue
        for kmin in (2, 3, 4, 5, 6):
            s = next((s for s in cand if s[1] >= kmin), None)
            if s is None: continue
            j = first_touch(j0, s[0], up, 12 * 72)
            M[(part, f'≥{kmin} család')][0] += j is not None; M[(part, f'≥{kmin} család')][1] += 1
            # kontroll a mágneshez: ugyanilyen távolságra, a másik irányban tükrözve nem jó (trend) – ugyanabban az irányban ±30 % távolsággal eltolva
            for fct in (0.7, 1.3):
                cl = c * (1 + fct * (s[0] / c - 1)); jj = first_touch(j0, cl, up, 12 * 72)
                M[(part, f'≥{kmin} kontroll')][0] += 0 if jj is None else 1; M[(part, f'≥{kmin} kontroll')][1] += 1
            if j is None: continue
            res = react(j, s[0], up)
            if res is None: continue
            A[(part, f'≥{kmin} család')][0] += res; A[(part, f'≥{kmin} család')][1] += 1
        # kontroll: ugyanolyan távolságra, de olyan ár, ahol legfeljebb 0 család van (± tűrés)
        d = abs(cand[0][0] / c - 1); ctrl = c * (1 + d) if up else c * (1 - d)
        if True:   # kontroll: ugyanakkora távolság, bármilyen szint (a véletlen ár)
            j = first_touch(j0, ctrl, up, 12 * 72)
            if j is not None:
                res = react(j, ctrl, up)
                if res is not None: A[(part, 'kontroll (véletlen szint)')][0] += res; A[(part, 'kontroll (véletlen szint)')][1] += 1
    # B) út
    for kmin in (3, 4):
        U = sorted([s for s in S if s[0] > c * 1.01 and s[1] >= kmin], key=lambda s: s[0])
        Dn = sorted([s for s in S if s[0] < c * 0.99 and s[1] >= kmin], key=lambda s: -s[0])
        if not U or not Dn: continue
        u, dn = U[0][0], Dn[0][0]
        seg = b5[j0:j0 + 12 * 24 * 7]
        ku = np.flatnonzero(seg[:, 2] >= u); kd = np.flatnonzero(seg[:, 3] <= dn)
        a = ku[0] if len(ku) else 10 ** 9; b = kd[0] if len(kd) else 10 ** 9
        if a == b: continue
        upfirst = a < b; implied = (c - dn) / (u - dn)
        B[(part, kmin, 'mind')].append((upfirst, implied))
        if r['dir']: B[(part, kmin, 'irány szerint')].append((upfirst == (r['dir'] > 0), implied if r['dir'] > 0 else 1 - implied))

print(f'tűrés {TOL*100:.2f} %, reakció-küszöb {R*100:.1f} %')
print('\nA) REAKCIÓ az állomáson: előbb fordul R-rel, mint hogy áttöri')
for k in sorted(A): print(f'  {k[0]}. fél  {k[1]:28s} {100*A[k][0]/A[k][1]:5.1f} %   (n {A[k][1]})')
print('\nC) MÁGNES: eléri-e 72 órán belül (kontroll: 0,7× és 1,3× távolságra, átlaguk ≈ ugyanakkora távolság)')
for k in sorted(M): print(f'  {k[0]}. fél  {k[1]:28s} {100*M[k][0]/M[k][1]:5.1f} %   (n {M[k][1]})')
print('\nB) ÚT: a következő erős állomás (fölötte / alatta) – találat vs. a távolságból adódó esély')
for k in sorted(B):
    L = B[k]; hit = np.mean([x[0] for x in L]); imp = np.mean([x[1] for x in L])
    print(f'  {k[0]}. fél  ≥{k[1]} család  {k[2]:14s} talált {100*hit:5.1f} %   távolság szerint várható {100*imp:5.1f} %   (n {len(L)})')
