# Order flow: a mély könyv nagy falai (Zsófi: „látni, hova tesznek be nagy megrendeléseket, azokat ritkán hagyja ki a piac”).
# Minden teljes-könyv pillanatképnél (dwF) a legnagyobb vételi (B) és eladási (A) falak: eléri-e az ár 6 / 24 órán belül,
# összevetve azzal, hogy ugyanekkora távolságra lévő TETSZŐLEGES szintet milyen gyakran ér el (alapgyakoriság, ugyanabból az
# időszakból). Ha eléri: a falnál megfordul-e (legalább 1 %-ot visszapattan, mielőtt 1 %-kal áttörne rajta).
# Használat: python3 -I teszt/falak.py <Adat export (teszthez) .json>
import sys, json, numpy as np
D = json.load(open(sys.argv[1])); B5 = D['instruments']['HYPE']['bars5']
T = np.array([b['t'] for b in B5]); H = np.array([b['h'] for b in B5]); L = np.array([b['l'] for b in B5]); C = np.array([b['c'] for b in B5])
of = D['orderflow']['HYPE-USD_UM_XPERP-310523']
snaps = []
for x in of:
    for s in (x.get('dwF') or []):
        if s.get('full'): snaps.append(s)
snaps.sort(key=lambda s: s['t']); seen = set(); S = []
for s in snaps:   # óránként egy pillanatkép (ne számoljuk sokszor ugyanazt)
    h = s['t'] // 3600000
    if h not in seen: seen.add(h); S.append(s)
def touch(t0, p, hrs, side):
    i0 = np.searchsorted(T, t0); i1 = np.searchsorted(T, t0 + hrs * 3600000)
    if i1 <= i0 + 1 or i1 > len(T): return None
    seg = L[i0:i1] if side < 0 else H[i0:i1]
    k = np.flatnonzero(seg <= p) if side < 0 else np.flatnonzero(seg >= p)
    return None if not len(k) else i0 + k[0]
def bounce(i, p, side, x=0.01):
    # a falnál: előbb jön-e x visszapattanás (side<0: vételi fal, felfelé), mint x áttörés
    for j in range(i, min(len(T), i + 288)):
        if side < 0:
            if H[j] >= p * (1 + x): return True
            if L[j] <= p * (1 - x): return False
        else:
            if L[j] <= p * (1 - x): return True
            if H[j] >= p * (1 + x): return False
    return None
rows = []
for s in S:
    mid = s['mid']
    for side, key in ((-1, 'B'), (1, 'A')):
        W = sorted(s[key], key=lambda w: -w[1])
        for rk, (p, sz) in enumerate(W[:5]):
            dist = abs(p / mid - 1)
            if dist < 0.002: continue
            for hrs in (6, 24):
                i = touch(s['t'], p, hrs, side); r = None
                # alap: ugyanekkora távolság ugyanarra az oldalra, a mintában szereplő MINDEN órából
                rows.append(dict(t=s['t'], side=key, rank=rk, sz=sz, dist=dist, hrs=hrs, hit=i is not None, bounce=bounce(i, p, side) if i is not None else None))
import collections
print(f'pillanatképek (óránként egy): {len(S)}, {len(rows)//2} fal')
for hrs in (6, 24):
    for lo, hi in ((0.002, 0.01), (0.01, 0.02), (0.02, 0.04), (0.04, 0.10)):
        R = [r for r in rows if r['hrs'] == hrs and lo <= r['dist'] < hi]
        if not R: continue
        # alapgyakoriság: ugyanilyen távolságú szint elérése, bármelyik pillanatképből, véletlen szinttel (a fal helyett a tükörképe)
        base = []
        for r in R:
            s0 = next(s for s in S if s['t'] == r['t']); mid = s0['mid']
            for side in (-1, 1):
                p = mid * (1 + side * r['dist']); base.append(touch(r['t'], p, hrs, side) is not None)
        big = [r for r in R if r['rank'] == 0]
        bnc = [r['bounce'] for r in R if r['bounce'] is not None]
        print(f'{hrs:>2} óra, távolság {100*lo:.1f}–{100*hi:.1f} %: {len(R):3d} fal, eléri {100*np.mean([r["hit"] for r in R]):.0f} % (a legnagyobb fal: {100*np.mean([r["hit"] for r in big]) if big else float("nan"):.0f} %, n={len(big)}); bármely ilyen távolságú szint: {100*np.mean(base):.0f} %; ha eléri, 1 %-ot visszapattan előbb, mint 1 %-ot áttör: {100*np.mean(bnc) if bnc else float("nan"):.0f} % (n={len(bnc)})')
