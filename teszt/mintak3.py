# Minták Zsófi kezelésével: belépő a mintáról (a mintak2.py találatai), 1–2 DCA a következő nyitott (1h/4h/1D) rés szélén
# (≥ 1 × 1h ATR-re; ha nincs, 2 ATR), méret 1-2-5; pozitív stop az átlagár + díj fölé, amint az ár 0,5 ATR-t ment
# a javunkra; dinamikus TP: a mért cél ELŐTT a fele zár, a maradék 1 ATR-es követő stoppal fut tovább; vészstop a 2. DCA
# alatt 1,5 ATR-rel. Kézifék: nincs belépő, ha az utolsó lezárt 1h gyertya ellenünk ment ≥ 3× medián volumennel, és
# nem hagyott rést (a 38-as kiugrás tanulsága). Kontroll: véletlen időpont, ugyanaz az irány és ugyanazok a távolságok ATR-ben.
# Eredmény: nyereség a teljes létra névértékének %-ában (díj 0,1 %/kör levonva), és a legrosszabb nyitott mínusz.
# Használat: python3 teszt/mintak2.py data/h24-hype.json && python3 teszt/mintak3.py data/h24-hype.json
import sys, json, random, warnings
import numpy as np, pandas as pd
warnings.filterwarnings('ignore'); random.seed(33)
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b5 = np.array(D['b5'], float); T5, O5, H5, L5, C5, V5 = b5.T; N5 = len(b5)
SPLIT = pd.Timestamp('2025-12-01', tz='UTC').value // 10**6
def agg(ms):
    k = (T5 // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N5]
    return dict(o=O5[st].copy(), h=np.maximum.reduceat(H5, st), l=np.minimum.reduceat(L5, st), c=C5[en - 1].copy(), v=np.add.reduceat(V5, st), e5=en - 1)
H1 = agg(3600000)
pc = np.r_[H1['c'][0], H1['c'][:-1]]; tr = np.maximum(H1['h'] - H1['l'], np.maximum(abs(H1['h'] - pc), abs(H1['l'] - pc)))
a1 = pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().values; A5 = np.empty(N5); s1 = np.r_[0, H1['e5'][:-1] + 1]
for j in range(len(s1)): A5[s1[j]:H1['e5'][j] + 1] = a1[j - 1] if j else a1[0]
h1_of = np.searchsorted(H1['e5'], np.arange(N5), side='left') - 1          # az utolsó LEZÁRT 1h gyertya
vmed1 = pd.Series(H1['v']).rolling(20, 5).median().values

def gaps(B):
    o, c = B['o'], B['c']; out = []; up = []; dn = []; live = []
    for i in range(1, len(c)):
        cT, cB = max(o[i], c[i]), min(o[i], c[i])
        if c[i] > o[i]:
            if not up or up[-1][0] != i - 1 or cB > up[-1][2]: up = []
            up.append((i, cB, cT)); dn = []
        elif c[i] < o[i]:
            if not dn or dn[-1][0] != i - 1 or cT < dn[-1][1]: dn = []
            dn.append((i, cB, cT)); up = []
        else: up = []; dn = []
        for g in list(live):
            ch = up if g[3] else dn; lo, hi = np.inf, -np.inf
            for (k, l_, h_) in reversed(ch):
                if k <= g[0]: break
                lo = min(lo, l_); hi = max(hi, h_)
                if lo <= g[1] and hi >= g[2]: g[4] = B['e5'][i]; live.remove(g); break
        pT, pB = max(o[i - 1], c[i - 1]), min(o[i - 1], c[i - 1])
        if cB > pT: g = [i, pT, cB, True, None, B['e5'][i]]; out.append(g); live.append(g)
        if cT < pB: g = [i, cT, pB, False, None, B['e5'][i]]; out.append(g); live.append(g)
    return out
G = []
for ms in (3600000, 14400000, 86400000):
    for g in gaps(agg(ms)): G.append((g[5], g[4] if g[4] is not None else N5, g[1], g[2]))
G = np.array(G, float)
gap_new = {}                                                              # 1h gyertyák, amelyek rést hoztak létre
for g in gaps(H1): gap_new[g[0]] = True

def dca_levels(i5, entry, d):
    a = A5[i5]; m = (G[:, 0] <= i5) & (G[:, 1] > i5)
    edges = np.r_[G[m, 2], G[m, 3]]
    cand = np.sort(edges[edges < entry - a])[::-1] if d > 0 else np.sort(edges[edges > entry + a])
    l1 = cand[0] if len(cand) and abs(cand[0] - entry) <= 6 * a else entry - d * 2 * a
    c2 = [x for x in cand if d * (l1 - x) >= a]
    l2 = c2[0] if c2 and abs(c2[0] - l1) <= 6 * a else l1 - d * 2 * a
    return [entry, l1 + d * 0.1 * a, l2 + d * 0.1 * a]                    # a DCA is a vonal ELŐTT
FEE = 0.001
def manage(i5, entry, tgt, d, hz):
    a = A5[i5]; lv = dca_levels(i5, entry, d); units = [1, 2, 5]
    hard = lv[2] - d * 1.5 * a; tgt = tgt
    q = units[0]; cost = units[0] * lv[0]; filled = 1; pos_stop = None; half = False; trail = None; best = entry
    realized = 0.0; full_notional = sum(u * p for u, p in zip(units, lv)); mae = 0.0; open_q = q
    for j in range(i5 + 1, min(N5, i5 + hz)):
        lo, hi = L5[j], H5[j]
        # DCA-k
        while filled < 3 and ((lo <= lv[filled]) if d > 0 else (hi >= lv[filled])):
            q += units[filled]; open_q += units[filled]; cost += units[filled] * lv[filled]; filled += 1
        avg = cost / q
        adverse = (lo if d > 0 else hi); mae = min(mae, d * (adverse - avg) * open_q / full_notional)
        # vészstop
        if (lo <= hard) if d > 0 else (hi >= hard):
            realized += d * (hard - avg) * open_q; open_q = 0; break
        # pozitív stop
        if pos_stop is None and d * ((hi if d > 0 else lo) - avg) >= 0.5 * a: pos_stop = avg * (1 + d * 2 * FEE)
        if pos_stop is not None and not half and ((lo <= pos_stop) if d > 0 else (hi >= pos_stop)):
            realized += d * (pos_stop - avg) * open_q; open_q = 0; break
        # TP (a fele), utána követő stop
        if not half and ((hi >= tgt) if d > 0 else (lo <= tgt)):
            hq = open_q / 2; realized += d * (tgt - avg) * hq; open_q -= hq; half = True; best = tgt
        if half:
            best = max(best, hi) if d > 0 else min(best, lo); trail = best - d * a
            trail = max(trail, pos_stop or -np.inf) if d > 0 else min(trail, pos_stop or np.inf)
            if (lo <= trail) if d > 0 else (hi >= trail):
                realized += d * (trail - avg) * open_q; open_q = 0; break
    else:
        j = min(N5 - 1, i5 + hz - 1); realized += d * (C5[j] - cost / q) * open_q; open_q = 0
    fees = FEE * cost
    return (realized - fees) / full_notional * 100, mae * 100, filled

def handbrake(i5, d):
    k = h1_of[i5]
    if k < 20 or np.isnan(vmed1[k]): return False
    against = (H1['c'][k] < H1['o'][k]) if d > 0 else (H1['c'][k] > H1['o'][k])
    return against and H1['v'][k] >= 3 * vmed1[k] and not gap_new.get(k, False)

df = pd.read_csv('/tmp/mintak2.csv')
df['t_ms'] = pd.to_datetime(df.t).values.astype('datetime64[ms]').astype('int64')   # (a pandas 3 nem ns-ban tárolja – így biztos)
rows = []
HZ = {'15m': 2016, '1h': 2016, '4h': 8640, '1D': 8640}
for _, x in df.iterrows():
    i5 = int(np.searchsorted(T5, x.t_ms)); d = 1 if x.irány == 'long' else -1
    if i5 >= N5 - 10: continue
    hb = handbrake(i5, d)
    pnl, mae, nf = manage(i5, x.belépő_ár, x.célár, d, HZ[x.idősík])
    a = A5[i5]; ta = abs(x.célár - x.belépő_ár) / a; Pc = []
    for _ in range(3):
        j = random.randrange(300, N5 - 9000); Pc.append(manage(j, C5[j], C5[j] + d * ta * A5[j], d, HZ[x.idősík])[0])
    rows.append(dict(minta=x.minta, idősík=x.idősík, belépő=x.belépő, irány=x.irány, t=x.t, ár=x.belépő_ár, cél=x.célár, félév=x.félév, kézifék=hb, eredmény_pct=pnl, mae_pct=mae, lábak=nf, kontroll_pct=np.mean(Pc)))
R = pd.DataFrame(rows); R.to_csv('/tmp/mintak3.csv', index=False)
def summ(g):
    return pd.Series({'n': len(g), 'nyerő': (g.eredmény_pct > 0).mean(), 'átl %': g.eredmény_pct.mean(), 'kontroll %': g.kontroll_pct.mean(),
                      '1. félév': g[g.félév == 1].eredmény_pct.mean(), '2. félév': g[g.félév == 2].eredmény_pct.mean(),
                      'DCA-ig (2+ láb)': (g.lábak >= 2).mean(), 'legrosszabb nyitott %': g.mae_pct.min(), 'átl. legrosszabb %': g.mae_pct.mean()})
ok = R[~R.kézifék]
S = ok.groupby(['minta', 'idősík', 'belépő']).apply(summ).reset_index()
S['stabil'] = np.where((S['1. félév'] > 0) & (S['2. félév'] > 0) & (S['átl %'] > S['kontroll %'] + 0.05) & (S.n >= 15), '✔', '')
S = S[S.n >= 15].sort_values('átl %', ascending=False)
pd.set_option('display.width', 260); pd.set_option('display.max_rows', 300); pd.set_option('display.max_colwidth', 44)
f = '{:+.2f}'.format; p = '{:.0%}'.format
print('A) Zsófi kezelésével (kézifék után), n ≥ 15 – eredmény a teljes létra névértékének %-ában, díj után')
print(S.to_string(index=False, formatters={'nyerő': p, 'DCA-ig (2+ láb)': p, 'átl %': f, 'kontroll %': f, '1. félév': f, '2. félév': f, 'legrosszabb nyitott %': f, 'átl. legrosszabb %': f}))
print('\nB) kézifék: kiszűrt belépők'); print(R.groupby('kézifék').apply(lambda g: pd.Series({'n': len(g), 'átl %': g.eredmény_pct.mean(), 'nyerő': (g.eredmény_pct > 0).mean(), 'legrosszabb %': g.mae_pct.min()})).to_string())
print('\nC) összesen (kézifék után): nyerő {:.0%}, átlag {:+.2f} %, kontroll {:+.2f} %, legrosszabb nyitott {:.1f} %'.format((ok.eredmény_pct > 0).mean(), ok.eredmény_pct.mean(), ok.kontroll_pct.mean(), ok.mae_pct.min()))
