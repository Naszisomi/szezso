# Forgatókönyv-teszt (2026-12-05, Zsófi): a rendszer egy elképzelt JÖVŐBELI pályán – Zsófi heti Wyckoff-disztribúciós rajza
#  (BC 101,6 → AR → ST → SOW → UT → LPSY → markdown, 2028 őszéig). A valódi adatsor (data/h24-hype.json) végéhez hozzáfűzi
#  a pályát 5 perces gyertyákban.
# Hogyan: a fordulópontok között a gyertyák a VALÓDI HYPE 5m-es mozgásából jönnek (egy véletlen, ugyanolyan hosszú szakasz
#  hozamai, a saját irányuk nélkül), és egyenletes sodródás viszi az egyik fordulópontból a következőbe – így a gyertyák
#  „élete” (kanócok, volumen, napszak) valódi, a nagy pálya pedig a rajzé. Szakaszonként 30 próbából az, amelyik a legkevésbé
#  lép túl a két fordulóponton (hogy a rajz csúcsai/aljai maradjanak a szélsők). A BTC a HYPE arányában mozog (BTC-jelek semlegesek).
# Használat: python3 teszt/forgatokonyv.py A data/stressz/fk-a.json data/stressz/fk-a-btc.json   (A = a rajz, B = SOW 25, UT 150)
import sys, json, numpy as np, pandas as pd
which, dst, dstb = sys.argv[1], sys.argv[2], sys.argv[3]
D = json.load(open('data/h24-hype.json')); Bt = json.load(open('data/h24-btc.json'))
b5 = np.array(D['b5'], float)
ts = lambda s: pd.Timestamp(s, tz='UTC').value // 10**6
# a rajz fordulópontjai (a 18:02-es heti képről leolvasva; dátum, ár)
W = [('2026-12-20', 47.9, 'AR'), ('2027-01-01', 73.0, ''), ('2027-02-12', 54.1, ''), ('2027-05-14', 108.2, 'ST'), ('2027-06-04', 79.1, ''),
     ('2027-07-01', 96.1, ''), ('2027-08-27', 59.2, 'SOW'), ('2027-09-25', 76.8, ''), ('2027-10-16', 63.8, ''), ('2027-11-14', 102.5, ''),
     ('2027-12-19', 85.3, ''), ('2028-01-01', 116.7, 'UT'), ('2028-03-12', 58.9, 'LPSY'), ('2028-04-24', 90.7, 'LPSY'), ('2028-07-25', 47.3, ''),
     ('2028-09-04', 74.4, 'LPSY'), ('2028-10-07', 23.9, 'markdown')]
# B2 (Zsófi): ugyanaz, mint a B (SOW 25, UT 150), de az UT-tól RE-AKKUMULÁCIÓ – az UT valójában kitörés (JAC), utána
#  visszateszt a tartomány tetejére (LPS), majd emelkedés; ugyanazokon a dátumokon, mint a disztribúciós ág fordulópontjai
REACC = [('2028-03-12', 110.0, 'LPS'), ('2028-04-24', 170.0, ''), ('2028-07-25', 135.0, 'LPS'), ('2028-09-04', 200.0, ''), ('2028-10-07', 240.0, 'markup')]
if which == 'B2': W = [(d, 25.0 if n == 'SOW' else 150.0 if n == 'UT' else p, n) for d, p, n in W if d <= '2028-01-01'] + REACC
if which == 'B': W = [(d, 25.0 if n == 'SOW' else 150.0 if n == 'UT' else p, n) for d, p, n in W]   # Zsófi: SOW 25, UT 150
rng = np.random.default_rng(7)
lr = np.diff(np.log(b5[:, 4])); N0 = len(b5)
t, p = b5[-1, 0], b5[-1, 4]; out = []
for d, P, name in W:
    T = ts(d); n = int((T - t) // 300000)
    best = None
    for _ in range(30):
        s = int(rng.integers(1, N0 - n - 1)); r = lr[s - 1:s - 1 + n]; r = r - r.mean() + (np.log(P) - np.log(p)) / n
        path = p * np.exp(np.cumsum(r)); hi, lo = max(p, P), min(p, P)
        over = max(0, path.max() / hi - 1) + max(0, 1 - path.min() / lo)
        if best is None or over < best[0]: best = (over, s, path)
    _, s, path = best; src = b5[s:s + n]; prev = p
    for k in range(n):
        c = path[k]; sc = c / src[k, 4]; o = prev
        h = max(src[k, 2] * sc, o, c); l = min(src[k, 3] * sc, o, c)
        out.append([t + (k + 1) * 300000, o, h, l, c, src[k, 5]]); prev = c
    t, p = t + n * 300000, path[-1]
    print(f'{d} {name or "":5s} cél {P:7.2f}  elért {p:7.2f}  (szakasz {n} gyertya)')
new = np.array(out)
def agg(a, ms):
    k = (a[:, 0] // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(a)]
    return np.c_[k[st] * ms, a[st, 1], np.maximum.reduceat(a[:, 2], st), np.minimum.reduceat(a[:, 3], st), a[en - 1, 4], np.add.reduceat(a[:, 5], st)]
full = np.r_[b5, new]
D['b5'] = full.tolist()
for key, ms in (('b1h', 3600000), ('b4h', 14400000), ('d1', 86400000)): D[key] = agg(full, ms).tolist()
D['forgatokonyv'] = {'valt': which, 'kezd': int(b5[-1, 0]), 'pontok': W}
json.dump(D, open(dst, 'w'), separators=(',', ':'))
# BTC: a HYPE arányában
bb = Bt['b1h']; lastT, lastC = bb[-1][0], bb[-1][4]; h1 = agg(new, 3600000); ref = b5[-1, 4]
for x in h1:
    if x[0] > lastT: m = lastC / ref; bb.append([x[0], x[1] * m, x[2] * m, x[3] * m, x[4] * m, x[5]])
json.dump(Bt, open(dstb, 'w'), separators=(',', ':'))
print('kész:', dst, 'kezdet', pd.Timestamp(int(b5[-1, 0]), unit='ms'), 'ár', round(b5[-1, 4], 2))
