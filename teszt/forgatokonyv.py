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
# C (Zsófi, 2026-12-07 – „észszerű lefutás”): reakk hanyatlás után. December: a VPOC-ig (~81, a VP 1D POC-ja); január: SOW
#  (C1 mélyebb, 38-ig; C2 sekélyebb, 54); Spring a jan. 27–febr. 3-i Gann-ablakban (súly 11), Test, kitörés 77 fölött (SOS ~90,
#  márc. 20–24), LPS ~78, ST ~108 (ápr. 27–máj. 1). Utána két ág: R = re-akkumuláció (a kék „lehetséges”, 2028-ra 135–150),
#  D = disztribúció a rajz szintjein, a 38–48-as zónáig (43). A fordulók a Gann-ablakokon (js/engine/gann.js).
C_COMMON = lambda low, test: [('2026-12-13', 70.5, ''), ('2026-12-17', 64.0, ''), ('2026-12-23', 81.3, 'VPOC'), ('2027-01-15', 66.0, ''),
    ('2027-01-21', 72.0, ''), ('2027-01-31', low, 'SOW/Spring'), ('2027-02-10', test, 'Test'), ('2027-03-22', 90.0, 'SOS'), ('2027-04-08', 78.0, 'LPS'),
    ('2027-04-29', 108.0, 'ST')]
C_R = [('2027-06-18', 82.0, ''), ('2027-07-26', 118.0, ''), ('2027-09-18', 88.0, 'LPS'), ('2028-02-02', 135.0, ''), ('2028-05-01', 110.0, 'LPS'), ('2028-10-07', 150.0, 'markup')]
C_D = [('2027-06-18', 79.1, ''), ('2027-07-26', 96.1, ''), ('2027-09-18', 59.2, 'SOW'), ('2027-10-16', 76.8, ''), ('2027-11-14', 102.5, ''), ('2027-12-19', 85.3, ''),
    ('2028-01-01', 116.7, 'UT'), ('2028-03-12', 58.9, 'LPSY'), ('2028-04-24', 90.7, 'LPSY'), ('2028-07-25', 47.3, ''), ('2028-09-04', 74.4, 'LPSY'), ('2028-10-07', 43.0, 'markdown')]
if which in ('C1R', 'C1D', 'C2R', 'C2D'):
    W = C_COMMON(38.0, 48.0) if which[1] == '1' else C_COMMON(54.0, 58.0)
    W = W + (C_R if which[2] == 'R' else C_D)
# D9 (Zsófi, 2026-12-16: „futtasd le azzal is, hogy az ár lemegy 9 dollárra, bár nem fog megtörténni”) – két pálya a mostani árról 9 $-ig:
#  D9L = lassú, lépcsős esés fél év alatt (közben visszapattanásokkal), utána gyenge, lassú visszaemelkedés;
#  D9G = gyors összeomlás 6 hét alatt (mint a 2025. áprilisi 9,3 $-os mélypont), utána hosszú oldalazás 9–20 között.
if which == 'D9L': W = [('2026-12-24', 52.0, ''), ('2027-01-12', 58.0, ''), ('2027-02-15', 38.0, ''), ('2027-03-10', 46.0, ''), ('2027-04-20', 22.0, ''),
    ('2027-05-10', 28.0, ''), ('2027-06-15', 9.0, 'mélypont'), ('2027-07-15', 16.0, ''), ('2027-10-01', 12.0, ''), ('2028-03-01', 22.0, ''), ('2028-10-07', 28.0, '')]
if which == 'D9G': W = [('2026-12-20', 48.0, ''), ('2026-12-27', 54.0, ''), ('2027-01-10', 25.0, ''), ('2027-01-15', 31.0, ''), ('2027-01-25', 9.0, 'mélypont'),
    ('2027-02-20', 19.0, ''), ('2027-04-15', 11.0, ''), ('2027-08-01', 20.0, ''), ('2027-12-01', 12.0, ''), ('2028-06-01', 18.0, ''), ('2028-10-07', 15.0, '')]
# D2 (Zsófi, 2026-12-16: „induljunk ki abból, hogy 2 dollárra is leeshet az ár – közben lesznek kapaszkodók”) – végső próba:
#  D2L = lassú, lépcsős esés 2 $-ig kb. 11 hónap alatt (9 / 16 / 6 / 9 $-os kapaszkodókkal), utána lent 2–6 $ között;
#  D2G = gyors összeomlás 2 $-ig kb. 2,5 hónap alatt, utána lent 2–6 $ között.
if which == 'D2L': W = [('2026-12-24', 52.0, ''), ('2027-01-12', 58.0, ''), ('2027-02-15', 38.0, ''), ('2027-03-10', 46.0, ''), ('2027-04-20', 22.0, ''),
    ('2027-05-10', 28.0, ''), ('2027-06-15', 9.0, ''), ('2027-07-15', 16.0, ''), ('2027-08-30', 6.0, ''), ('2027-09-20', 9.0, ''), ('2027-11-15', 2.0, 'mélypont'),
    ('2028-01-15', 4.5, ''), ('2028-05-01', 3.0, ''), ('2028-10-07', 6.0, '')]
if which == 'D2G': W = [('2026-12-20', 48.0, ''), ('2026-12-27', 54.0, ''), ('2027-01-10', 25.0, ''), ('2027-01-15', 31.0, ''), ('2027-01-25', 9.0, ''),
    ('2027-02-05', 13.0, ''), ('2027-02-20', 2.0, 'mélypont'), ('2027-04-01', 5.0, ''), ('2027-08-01', 3.5, ''), ('2028-02-01', 6.0, ''), ('2028-10-07', 4.0, '')]
# UP (Zsófi, 2026-12-16: „a felfelé kilövésre is gondolni kell … egy ütős reakkumulációval kell számolni … a legerősebb fajta”) –
#  a wysem.js „re-akkumuláció emelkedéssel (legerősebb)” sémája a mostani árra illesztve (támasz 58, ellenállás 72: emelkedő aljak
#  AR 58 → ST 61 → 63,6 → LPS 66,4, csúcsok 72–74, SOS 79, LPS 74,8, markup), utána kilövés 250 $-ig:
#  UPG = gyors (2,5 hónap alatt 250, fent marad), UPL = lassú, lépcsős (2028 nyaráig 250)
RNG = [('2026-12-20', 72.0, 'BC'), ('2027-01-05', 58.0, 'AR'), ('2027-01-20', 73.0, ''), ('2027-02-05', 61.0, 'ST'), ('2027-02-20', 73.4, ''),
    ('2027-03-05', 63.6, ''), ('2027-03-18', 74.1, ''), ('2027-03-30', 66.4, 'LPS'), ('2027-04-10', 79.0, 'SOS'), ('2027-04-18', 74.8, 'LPS')]
if which == 'UPG': W = RNG + [('2027-05-01', 90.0, 'markup'), ('2027-05-20', 130.0, ''), ('2027-05-28', 115.0, ''), ('2027-06-15', 180.0, ''),
    ('2027-06-22', 160.0, ''), ('2027-07-05', 250.0, 'kilövés'), ('2027-07-20', 205.0, ''), ('2028-01-01', 230.0, ''), ('2028-10-07', 260.0, '')]
if which == 'UPL': W = RNG + [('2027-06-01', 95.0, ''), ('2027-06-20', 86.0, ''), ('2027-08-15', 125.0, ''), ('2027-09-05', 110.0, ''),
    ('2027-11-15', 160.0, ''), ('2027-12-10', 140.0, ''), ('2028-03-01', 200.0, ''), ('2028-04-01', 180.0, ''), ('2028-07-01', 250.0, 'kilövés'), ('2028-10-07', 240.0, '')]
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
