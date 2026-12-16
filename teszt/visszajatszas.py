# Valós visszajátszás (Zsófi, 2026-12-16: „arra nem ártana figyelni, hogy eddig hogyan mozgott a hype, és 2 pályát az alapján
#  felépíteni, itt az 1h gyertyák is számítanak”): a valódi HYPE-adatsor egy szakaszát a mostani árról, SZÁZALÉKBAN, gyertyáról
#  gyertyára (5m, ebből 1h/4h/1D) a mai adatsor végéhez fűzi – minden gyertya, kanóc, visszapattanás és volumen valódi.
#  A BTC ugyanazt az időszakot játssza vissza a saját mostani szintjéről (arányosan, folytonosan).
# Használat: python3 teszt/visszajatszas.py 2024-12-21T22:00 data/stressz/vj-le.json data/stressz/vj-le-btc.json
import sys, json, numpy as np, pandas as pd
src0, dst, dstb = sys.argv[1], sys.argv[2], sys.argv[3]
D = json.load(open('data/h24-hype.json')); Bt = json.load(open('data/h24-btc.json'))
b5 = np.array(D['b5'], float); T0 = pd.Timestamp(src0, tz='UTC').value // 10**6
i0 = int(np.searchsorted(b5[:, 0], T0)); src = b5[i0:].copy(); now, pnow = b5[-1, 0], b5[-1, 4]
k = pnow / src[0, 1]; new = src.copy(); new[:, 0] = now + 300000 + (src[:, 0] - src[0, 0]); new[:, 1:5] *= k
def agg(a, ms):
    kk = (a[:, 0] // ms).astype(np.int64); cut = np.flatnonzero(np.diff(kk)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(a)]
    return np.c_[kk[st] * ms, a[st, 1], np.maximum.reduceat(a[:, 2], st), np.minimum.reduceat(a[:, 3], st), a[en - 1, 4], np.add.reduceat(a[:, 5], st)]
full = np.r_[b5, new]; D['b5'] = full.tolist()
for key, ms in (('b1h', 3600000), ('b4h', 14400000), ('d1', 86400000)): D[key] = agg(full, ms).tolist()
D['forgatokonyv'] = {'valt': 'visszajátszás ' + src0, 'kezd': int(now), 'szorzo': k}
json.dump(D, open(dst, 'w'), separators=(',', ':'))
bb = np.array(Bt['b1h'], float); lastT, lastC = bb[-1, 0], bb[-1, 4]; j0 = int(np.searchsorted(bb[:, 0], T0)); s = bb[j0:].copy()
m = lastC / s[0, 1]; s[:, 0] = lastT + 3600000 + (s[:, 0] - s[0, 0]); s[:, 1:5] *= m
Bt['b1h'] = np.r_[bb, s].tolist(); json.dump(Bt, open(dstb, 'w'), separators=(',', ':'))
f = lambda t: pd.Timestamp(int(t), unit='ms').strftime('%Y-%m-%d')
lo, hi = new[:, 3].argmin(), new[:, 2].argmax()
print(f'kész: {dst} · forrás {src0} ({src[0,1]:.2f}) → szorzó {k:.3f} · {f(new[0,0])}–{f(new[-1,0])} · min {new[lo,3]:.2f} ({f(new[lo,0])}) · max {new[hi,2]:.2f} ({f(new[hi,0])}) · vége {new[-1,4]:.2f}')
