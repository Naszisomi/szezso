# Stresszteszt: a 2025.10.10-i zuhanás mélyebb változata. Az esés kezdetétől (P0 = a zuhanás előtti ár) az ár
# P0 − m·(P0 − ár) lesz; az aljtól 6 óra alatt fokozatosan visszaáll a valódi árra. A gyertyák (1h/4h/1D) az 5m-ből újraépítve.
# Használat: python3 teszt/stressz.py data/h24-hype.json 1.19 data/stressz/h24-m119.json   (m = 1,19 → −52 % helyett kb. −62 %)
import sys, json, numpy as np, pandas as pd
src, m, dst = sys.argv[1], float(sys.argv[2]), sys.argv[3]
D = json.load(open(src)); b = np.array(D['b5'], float)
ts = lambda s: pd.Timestamp(s, tz='UTC').value // 10**6
t0 = ts('2025-10-10 20:00'); i0 = int(np.searchsorted(b[:, 0], t0)); P0 = b[i0, 1]
win = b[i0:i0 + 12 * 12]; ib = i0 + int(np.argmin(win[:, 3])); i_end = ib + 72      # az alj + 6 óra
for i in range(i0, i_end + 1):
    w = m if i <= ib else 1 + (m - 1) * (i_end - i) / (i_end - ib)
    for k in (1, 2, 3, 4):
        p = b[i, k]
        if p < P0: b[i, k] = P0 - w * (P0 - p)
print(f"P0 {P0:.2f}, valódi alj {L if (L:=np.array(D['b5'])[i0:i_end, 3].min()) else 0:.2f} ({(L / P0 - 1) * 100:.0f} %), új alj {b[i0:i_end, 3].min():.2f} ({(b[i0:i_end, 3].min() / P0 - 1) * 100:.0f} %)")
D['b5'] = b.tolist()
def rebuild(key, ms):
    arr = D[key]; tt = np.array([x[0] for x in arr]); lo, hi = t0 - t0 % ms, b[i_end, 0] + ms
    for j in np.flatnonzero((tt >= lo) & (tt < hi)):
        s = b[(b[:, 0] >= tt[j]) & (b[:, 0] < tt[j] + ms)]
        if len(s): arr[j][1:5] = [s[0, 1], s[:, 2].max(), s[:, 3].min(), s[-1, 4]]
for key, ms in (('b1h', 3600000), ('b4h', 14400000), ('d1', 86400000)): rebuild(key, ms)
json.dump(D, open(dst, 'w'), separators=(',', ':'))
