# A minták kezelési szabályainak mérése (Zsófi, 2026-12-06). Bemenet: teszt/ut_minta.mjs kimenete.
# Belépés a minta első megjelenésének óráján (a t-ig lezárt gyertyák alapján, a t óra nyitóárán = előző záróár).
#  1) Fél hatótáv: eléri-e előbb a hatótáv felét, mint a stopot – a távolságból adódó esélyhez (s/(d+s)) képest.
#  2) Teljes cél: ha a fele megvan, eléri-e a teljes célt, mielőtt visszaesne a vonalig – a távolságból adódó esélyhez képest.
#  3) Törzszárás: ha egy 1h gyertya a vonalon túl zár (a mi irányunkkal szemben), mennyivel ritkábban jön be utána a cél.
#  4) Fordítás a célon: a cél elérése után előbb jön-e vissza a hatótáv fele, mint hogy még egy fél hatótávval tovább menjen.
# Használat: python3 teszt/ut_minta.py <adat.json> <minta.jsonl>
import sys, json, numpy as np, collections
b5 = np.array(json.load(open(sys.argv[1]))['b5'], float); T5 = b5[:, 0].astype(np.int64)
ev = [json.loads(l) for l in open(sys.argv[2])]
MAXB = 14 * 24 * 12
last = {}; E = []
for e in ev:
    k = (e['tf'], e['name'], e['dir'])
    if k in last and e['t'] - last[k] < 24 * 3600000: continue
    last[k] = e['t']; E.append(e)
half_t = ev[len(ev) // 2]['t']

def first(seg, cond):
    k = np.flatnonzero(cond(seg)); return k[0] if len(k) else 10 ** 9

R = collections.defaultdict(list)
for e in E:
    d = e['dir']; c = e['c']; trig, tgt, stop = e['trig'], e['tgt'], e['stop']
    if stop is None or d * (tgt - c) <= 0.01 * c or d * (c - stop) <= 0.002 * c or abs(tgt / c - 1) > 0.4: continue
    j0 = np.searchsorted(T5, e['t']); seg = b5[j0:j0 + MAXB]
    if len(seg) < MAXB // 2: continue
    hp = c + 0.5 * (tgt - c)
    reach = (lambda x: (lambda s: s[:, 2] >= x)) if d > 0 else (lambda x: (lambda s: s[:, 3] <= x))
    back = (lambda x: (lambda s: s[:, 3] <= x)) if d > 0 else (lambda x: (lambda s: s[:, 2] >= x))
    a = first(seg, reach(hp)); b = first(seg, back(stop))
    g = e['tf'] if e['tf'] in ('1h', '4h') else '1D/1W'; part = 1 if e['t'] < half_t else 2
    if a == b == 10 ** 9: continue
    imp1 = abs(c - stop) / (abs(hp - c) + abs(c - stop))
    R[('1 fél hatótáv', g, part)].append((a < b, imp1))
    # 3) törzszárás a vonalon túl: 1h zárások (az 5m gyertyák 12-es csoportjainak utolsó záróára) a fél hatótáv előtt
    lim = min(a, b, MAXB)
    cl = seg[11:lim:12, 4] if lim > 11 else np.array([])
    bc = bool(len(cl)) and bool(np.any(d * (cl - trig) < 0))
    ft = first(seg, reach(tgt)); fb = b
    R[('3 cél elérése: törzszárás után' if bc else '3 cél elérése: törzszárás nélkül', g, part)].append((ft < fb, None))
    if a < b:
        s2 = seg[a:]; t2 = first(s2, reach(tgt)); l2 = first(s2, back(trig))
        if not (t2 == l2 == 10 ** 9):
            imp2 = abs(hp - trig) / (abs(tgt - hp) + abs(hp - trig)) if d * (hp - trig) > 0 else None
            R[('2 teljes cél a fél után', g, part)].append((t2 < l2, imp2))
        if t2 < 10 ** 9:
            s3 = s2[t2:t2 + 72 * 12]; rng = abs(tgt - c) * 0.5
            r1 = first(s3, back(tgt - d * rng)); r2 = first(s3, reach(tgt + d * rng))
            if not (r1 == r2 == 10 ** 9): R[('4 fordul a célon', g, part)].append((r1 < r2, 0.5))

for k in sorted(R):
    L = R[k]; hit = np.mean([x[0] for x in L]); imps = [x[1] for x in L if x[1] is not None]
    imp = f'{100*np.mean(imps):5.1f} %' if imps else '   –  '
    print(f'{k[0]:34s} {k[1]:6s} {k[2]}. fél   bejött {100*hit:5.1f} %   távolság szerint {imp}   n {len(L)}')
