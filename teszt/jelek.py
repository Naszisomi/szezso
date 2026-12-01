# Jelek önmagukban (szint nélkül): minden 15m gyertyazáráskor, ha a jel él, belépő a záróáron, kimenet ± 1 × 1h ATR.
# Összevetés: az összes 15m gyertya ugyanígy (alap), long és short külön. Használat: python3 teszt/jelek.py data/h24-hype.json
import sys, os
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv = sys.argv[:2]
import megerosites as M
from szintek import T, C, ATR, N, SPLIT
k = np.arange(len(M.e15) - 3) + 3; ent = M.e15[k] - 1
sig = {
  'mind (alap)': (np.ones(len(k), bool), np.ones(len(k), bool)),
  '3 gyertyás volumendivergencia (15m)': ((M.l15[k] < M.l15[k-1]) & (M.l15[k-1] < M.l15[k-2]) & (M.v15[k] < M.v15[k-1]) & (M.v15[k-1] < M.v15[k-2]),
                                          (M.h15[k] > M.h15[k-1]) & (M.h15[k-1] > M.h15[k-2]) & (M.v15[k] < M.v15[k-1]) & (M.v15[k-1] < M.v15[k-2])),
  '15m RSI < 30 / > 70': (M.R15[k] < 30, M.R15[k] > 70),
  '15m J < 0 / > 100': (M.J15[k] < 0, M.J15[k] > 100),
  '15m RSI < 30 és J < 15 (a rendszer RSI-KDJ jele)': ((M.R15[k] < 30) & (M.J15[k] < 15), (M.R15[k] > 70) & (M.J15[k] > 85)),
}
dd = M.d_of[ent]; tr_up = np.array([x >= 1 and M.cD[x] > M.ema20[x] for x in dd])
rows = []
for nm, (lo, sh) in sig.items():
    for side, msk, d in (('long', lo, 1), ('short', sh, -1)):
        for filt, fm in (('', np.ones(len(k), bool)), (' + napi trend egyirányú', tr_up if d > 0 else ~tr_up)):
            idx = ent[msk & fm]; o = [M.out_from(i, C[i], d) for i in idx]; ok = [(x, T[i] < SPLIT) for x, i in zip(o, idx) if x is not None]
            if len(ok) < 30: continue
            a = np.array(ok, float); h1 = a[a[:, 1] == 1, 0]; h2 = a[a[:, 1] == 0, 0]
            rows.append({'jel': nm + filt, 'irány': side, 'n': len(a), 'siker': a[:, 0].mean(), '1. félév': h1.mean(), '2. félév': h2.mean()})
df = pd.DataFrame(rows); f = '{:.1%}'.format
pd.set_option('display.width', 200); print(df.to_string(index=False, formatters={'siker': f, '1. félév': f, '2. félév': f}))
