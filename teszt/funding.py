# Funding (Hyperliquid, óránként) és a nagy esések/emelkedések: túlzsúfolt long (magas funding) előzi-e meg az esést?
# Használat: python3 teszt/funding.py data/h24-hype.json derivs.json
import sys, json
import numpy as np, pandas as pd
D = json.load(open(sys.argv[1])); F = json.load(open(sys.argv[2]))['hlFunding']
b = np.array(D['b1h'], float); t, o, h, l, c = b[:, 0], b[:, 1], b[:, 2], b[:, 3], b[:, 4]
f = pd.Series({int(x['t'] // 3600000 * 3600000): x['rate'] for x in F}).sort_index()
fr = pd.Series(t.astype(np.int64)).map(f).ffill().values                # óránkénti funding az 1h gyertyákhoz (csak a már ismert)
ann = lambda x: x * 24 * 365 * 100                                     # éves %-ban
s = pd.Series(fr)
feat = {'funding 24h átlag': s.rolling(24, 12).mean(), 'funding 72h átlag': s.rolling(72, 36).mean(), 'funding 7 nap átlag': s.rolling(168, 84).mean()}
fut_min = pd.Series(l[::-1]).rolling(24, 1).min().values[::-1]; fut_min = np.r_[fut_min[1:], np.nan]
fut_max = pd.Series(h[::-1]).rolling(24, 1).max().values[::-1]; fut_max = np.r_[fut_max[1:], np.nan]
f72min = pd.Series(l[::-1]).rolling(72, 1).min().values[::-1]; f72min = np.r_[f72min[1:], np.nan]
y10 = fut_min <= c * 0.90; y15_72 = f72min <= c * 0.85; u10 = fut_max >= c * 1.10
ok = ~np.isnan(fr) & ~np.isnan(fut_min)
half = t < pd.Timestamp('2025-12-01', tz='UTC').value // 10**6
print(f"órák: {ok.sum()}  alap: ≥10 % esés 24h-n belül {np.mean(y10[ok]):.1%}, ≥15 % 72h-n belül {np.mean(y15_72[ok]):.1%}, ≥10 % emelkedés 24h {np.mean(u10[ok]):.1%}")
print(f"funding éves %: medián {ann(np.nanmedian(fr)):.1f}, 90. percentilis {ann(np.nanpercentile(fr, 90)):.1f}, 99. {ann(np.nanpercentile(fr, 99)):.1f}, min {ann(np.nanmin(fr)):.1f}")
rows = []
for nm, x in feat.items():
    x = x.values
    for lab, thr_lo, thr_hi in (('felső 10 %', 90, 100), ('felső 5 %', 95, 100), ('alsó 10 % (negatív)', 0, 10)):
        q_lo, q_hi = np.nanpercentile(x[ok], thr_lo), np.nanpercentile(x[ok], thr_hi)
        m = ok & (x >= q_lo) & (x <= q_hi)
        for hf, hm in (('mind', np.ones_like(m)), ('1. félév', half), ('2. félév', ~half)):
            mm = m & hm; bb = ok & hm
            rows.append(dict(jel=nm, sáv=lab, félév=hf, órák=int(mm.sum()), küszöb_éves=f"{ann(q_lo):.0f}–{ann(q_hi):.0f} %",
                             esés10_24h=np.mean(y10[mm]), alap=np.mean(y10[bb]), szorzó=np.mean(y10[mm]) / np.mean(y10[bb]),
                             esés15_72h_szorzó=np.mean(y15_72[mm]) / np.mean(y15_72[bb]), emelk10_24h_szorzó=np.mean(u10[mm]) / np.mean(u10[bb])))
R = pd.DataFrame(rows); pd.set_option('display.width', 240)
print(R.to_string(index=False, formatters={'esés10_24h': '{:.1%}'.format, 'alap': '{:.1%}'.format, 'szorzó': '{:.2f}×'.format, 'esés15_72h_szorzó': '{:.2f}×'.format, 'emelk10_24h_szorzó': '{:.2f}×'.format}))
# a 2025.10.10-i zuhanás előtt
i = int(np.searchsorted(t, pd.Timestamp('2025-10-10 19:00', tz='UTC').value // 10**6))
pct = lambda v, x: (np.nansum(x[ok] <= v) / ok.sum()) * 100
for nm, x in feat.items(): print(f"10.10. előtt: {nm} = {ann(x.values[i]):.1f} % éves (percentilis: {pct(x.values[i], x.values):.0f}.)")
