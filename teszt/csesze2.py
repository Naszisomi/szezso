# 1/f rész – Csésze füllel Zsófi szabálya szerint (2026-12-06), csak HYPE.
# A Minták v2 csészéje a 0,618-nál mélyebb fület eldobja, és Fib-limittel lép be szoros stoppal – Zsófi szerint viszont a fül
# „szinte minden változatban működik”, az aljig lemenő fül Ádám & Éva része (az alj kisöprése, aztán felpattan).
# Felismerés (ATR-zigzag pivotok, megerősítve, előretekintés nélkül):
#   H0 bal perem (csúcs) → Lc csésze alja → Hr jobb perem (csúcs); |H0 − Hr| ≤ 0,15 × mélység; mélység ≥ 3 ATR;
#   lekerekített alj: a csésze gyertyáinak ≥ 20%-a az alsó 30%-ban; az alj a csésze 20–80%-ánál.
#   Fül: Hr után a következő alj (fül alja, hl) és az utána következő alacsonyabb csúcs (lh < Hr).
#   Belépő: az első gyertya, amelynek kanóca lh fölé megy (a fül szerkezete megtörik) – ár: lh.
#   Érvénytelenítés: a fül alja (hl) alá esés.
# Célok a fül aljától: TP1 = hl + (Hr − Lc), TP2 = hl + (H0 − Lc).
# A fül mélysége = (Hr − hl) / (Hr − Lc): ≤ 0,382 / 0,382–0,618 / 0,618–1 / > 1 (az alj alá söpör: Ádám & Éva).
# Kontroll: véletlen időpont, ugyanaz a %-os cél- és érvénytelenítési távolság, ugyanaz a horizont (jelenként 5).
import json, sys, random
import numpy as np
from collections import defaultdict
random.seed(3)
K = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0
import os
D = json.load(open(os.environ.get('SRC') or 'data/h24-hype.json')); src = np.array(D['b5'], float)
T0, O0, H0a, L0a, C0 = src.T[:5]

def agg(ms):
    k = (T0 // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(T0)]
    return T0[st], np.maximum.reduceat(H0a, st), np.minimum.reduceat(L0a, st), C0[en - 1]
def atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]; tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc))); a = np.empty(len(tr)); a[0] = tr[0]
    for i in range(1, len(tr)): a[i] = (a[i - 1] * (n - 1) + tr[i]) / n
    return a
def zigzag(H, L, A):
    piv = []; mode = 0; ei = 0; ev = H[0]
    for i in range(1, len(H)):
        if mode >= 0:
            if H[i] >= ev: ei, ev = i, H[i]
            if ev - L[i] >= K * A[i]: piv.append(('c', ei, ev, i)); mode = -1; ei, ev = i, L[i]
        else:
            if L[i] <= ev: ei, ev = i, L[i]
            if H[i] - ev >= K * A[i]: piv.append(('a', ei, ev, i)); mode = 1; ei, ev = i, H[i]
    return piv

rows = []
for tf, ms, HOR in (('15m', 900000, 4 * 24 * 7), ('1h', 3600000, 24 * 14), ('4h', 14400000, 6 * 45)):
    T, H, L, C = agg(ms); A = atr(H, L, C); n = len(T); pv = zigzag(H, L, A)
    hp = [x for x in pv if x[0] == 'c']; lp = [x for x in pv if x[0] == 'a']
    used = set()
    for ia, a in enumerate(hp):                       # bal perem
        for c in hp[ia + 1:]:                         # jobb perem
            w = c[1] - a[1]
            if w < 12: continue
            if w > 400: break
            lc_i = a[1] + int(np.argmin(L[a[1]:c[1] + 1])); lc = L[lc_i]; h0, hr = a[2], c[2]
            depth = min(h0, hr) - lc
            if depth < 3 * A[lc_i] or abs(h0 - hr) > 0.15 * depth: continue
            if H[a[1] + 1:c[1]].max(initial=-1e18) > max(h0, hr): continue          # a csészén belül nincs magasabb csúcs
            pos = (lc_i - a[1]) / w
            if not (0.2 <= pos <= 0.8) or np.sum(L[a[1]:c[1] + 1] <= lc + 0.3 * depth) / (w + 1) < 0.2: continue
            if c[1] in used: continue
            # fül: Hr után a pivot-aljak és -csúcsok; a fül alja a legmélyebb alj a megtörésig; megtörés = kanóc a fül utolsó csúcsa fölött
            after = [x for x in pv if x[1] > c[1] and x[3] <= c[3] + 3 * w]
            hl = None; lh = None; k = None
            for x in after:
                if x[0] == 'a':
                    if x[2] < lc - 0.3 * depth: hl = None; break
                    hl = x if hl is None or x[2] < hl[2] else hl; lh = None
                elif hl is not None and x[2] < hr:
                    lh = x
                    for i in range(x[3], min(n, x[3] + w)):
                        if L[i] < hl[2]: break
                        if H[i] > lh[2]: k = i; break
                    if k is not None: break
                elif x[2] >= hr: break
            if k is None: continue
            used.add(c[1]); hl_p = hl[2]; entry = lh[2]; r = (hr - hl_p) / depth
            mb = '≤0,382' if r <= 0.382 else '0,382–0,618' if r <= 0.618 else '0,618–1' if r <= 1 else '>1 (Ádám & Éva söprés)'
            for nm, tgt in (('fül aljától, 50% mélység', hl_p + 0.5 * depth), ('fül aljától, teljes mélység', hl_p + depth), ('peremtől, teljes mélység', max(h0, hr) + depth)):
                if tgt <= entry: rows.append(dict(tf=tf, mb=mb, cel=nm, skip=1)); continue
                hit = 0
                for i in range(k + 1, min(n, k + 1 + HOR)):
                    if L[i] < hl_p: break
                    if H[i] >= tgt: hit = 1; break
                dt, di = tgt / entry - 1, 1 - hl_p / entry; cs = 0
                for _ in range(5):
                    j = random.randrange(50, n - HOR - 2); ref = C[j]
                    for i in range(j + 1, j + 1 + HOR):
                        if L[i] < ref * (1 - di): break
                        if H[i] >= ref * (1 + dt): cs += 1; break
                rows.append(dict(tf=tf, mb=mb, cel=nm, hit=hit, ctrl=cs / 5, dt=dt, di=di, half=int(T[k] >= T[n // 2]), t=int(T[k]), ms=ms, hor=HOR, entry=entry, tgt=tgt, inv=hl_p, skip=0))
            break
json.dump(rows, open(os.environ.get('OUT') or '/tmp/csesze2.json', 'w'))
print('HYPE csésze füllel – Zsófi szabálya: belépő a fül szerkezetének (kanócos) megtörésénél, érvénytelenítés a fül alja alatt')
g = defaultdict(list)
for r in rows:
    if not r['skip']: g[(r['tf'], r['cel'])].append(r); g[('mind', r['cel'] + ' · fül ' + r['mb'])].append(r)
for k in sorted(g):
    v = g[k]
    if len(v) < 5: continue
    h = np.mean([x['hit'] for x in v]); c = np.mean([x['ctrl'] for x in v])
    h1 = [x for x in v if x['half'] == 0]; h2 = [x for x in v if x['half'] == 1]
    f = lambda z, key: f"{np.mean([x[key] for x in z]):4.0%}" if z else '  – '
    print(f"{k[0]:4} {k[1]:48} n={len(v):3}  teljesül {h:4.0%}  véletlen {c:4.0%}  | félévek {f(h1,'hit')}/{f(h1,'ctrl')}  {f(h2,'hit')}/{f(h2,'ctrl')} | medián cél {np.median([x['dt'] for x in v]):.1%}, kockázat {np.median([x['di'] for x in v]):.1%}")
