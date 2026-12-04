"""Mélypont-elemzés (Zsófi, 2026-12-04): esésekben mely jelek és jelkombinációk jelzik a jó piaci vételi pontot.
Rács: lezárt 1h gyertyák. Esésben: a záró ár legalább DROP-pal a 24 órás csúcs alatt.
Címke (jó vétel): a következő 48 órában az ár legfeljebb ADV-vel megy mélyebbre a zárónál, és legalább UP-pal feljebb jár.
Választás az 1. éven (2025-12-01 előtt), vak ellenőrzés a 2. éven."""
import json, sys, itertools, numpy as np, pandas as pd
ROOT = '/home/claude/szezso/'
import os
DROP, ADV, UP, FWD = float(os.environ.get("DROP",0.08)), float(os.environ.get("ADV",0.03)), float(os.environ.get("UP",0.04)), int(os.environ.get("FWD",48))
SPLIT = 1764547200000  # 2025-12-01
D = json.load(open(ROOT + (sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json')))
B = json.load(open(ROOT + (sys.argv[2] if len(sys.argv) > 2 else 'data/h24-btc.json')))
F = json.load(open('/tmp/hlfund.json'))
h = pd.DataFrame(D['b1h'], columns='t o h l c v'.split()).drop_duplicates('t').sort_values('t').reset_index(drop=True)
h4 = pd.DataFrame(D['b4h'], columns='t o h l c v'.split()).drop_duplicates('t').sort_values('t').reset_index(drop=True)
d1 = pd.DataFrame(D['d1'], columns='t o h l c v'.split()).drop_duplicates('t').sort_values('t').reset_index(drop=True)
bt = pd.DataFrame(B['b1h'], columns='t o h l c v'.split()).drop_duplicates('t').set_index('t')

def rsi(c, n=14):
    d = np.diff(c, prepend=c[0]); up = pd.Series(np.maximum(d, 0)).ewm(alpha=1 / n, adjust=False).mean(); dn = pd.Series(np.maximum(-d, 0)).ewm(alpha=1 / n, adjust=False).mean()
    return (100 - 100 / (1 + up / dn.replace(0, 1e-12))).values
def kdjJ(df, n=9):
    lo = df.l.rolling(n, 1).min(); hi = df.h.rolling(n, 1).max(); rsv = 100 * (df.c - lo) / (hi - lo).replace(0, 1e-12)
    K = rsv.ewm(alpha=1 / 3, adjust=False).mean(); Dd = K.ewm(alpha=1 / 3, adjust=False).mean(); return (3 * K - 2 * Dd).values

c, hi, lo, op, v, t = h.c.values, h.h.values, h.l.values, h.o.values, h.v.values, h.t.values
r1, J1 = rsi(c), kdjJ(h)
h4['r'] = rsi(h4.c.values); h4['J'] = kdjJ(h4)
tr = np.maximum(hi - lo, np.maximum(abs(hi - np.roll(c, 1)), abs(lo - np.roll(c, 1)))); atr = pd.Series(tr).rolling(14, 1).mean().values
vavg = pd.Series(v).rolling(24, 1).mean().shift(1).values
h4close = h4.t.values + 4 * 3600000  # a 4h gyertya zárása
btc_c = bt.c.reindex(t).ffill().values; btc_o = bt.o.reindex(t).ffill().values; btc_h = bt.h.reindex(t).ffill().values
fund = pd.Series({int(k): float(x) for k, x in F.items()}).sort_index()
fz = fund.reindex(t, method='ffill').values

# becsült likvidációs sávok (long): minden 1h gyertyán nyílt pozíció ∝ volumen a záróáron; 10×/25×/50× áttétel (0,5/0,3/0,2 súly),
# likvidáció ≈ P·(1 − 1/L + 0,005). A becslés a megelőző 14 nap gyertyáiból, és a már átlépett sávok kiesnek (a pozíció likvidálódott).
LEV = [(10, .5), (25, .3), (50, .2)]
# minden gyertyára és áttételre: melyik gyertyában lépi át először az ár a likvidációs szintet (14 napon belül), −1 ha nem
FB = {}
for L, w in LEV:
    lp = c * (1 - 1 / L + 0.005); fb = np.full(len(c), -1)
    for j in range(len(c) - 1):
        seg = lo[j + 1:j + 1 + 336]; k = np.nonzero(seg <= lp[j])[0]
        if len(k): fb[j] = j + 1 + k[0]
    FB[L] = fb
NOT = v * c
def liq_density(i):
    j0 = max(0, i - 336); dens = cleared = 0.0
    for L, w in LEV:
        fb = FB[L][j0:i]; nt = NOT[j0:i]
        dens += (nt[fb == i] * w).sum()                       # ebben a gyertyában likvidálódó longok (becslés)
        cleared += (nt[(fb > i - 48) & (fb <= i)] * w).sum()   # az elmúlt 2 napban kisöpört longok
    return dens, cleared

rows = []
for i in range(30 * 24, len(h) - FWD):
    h24 = hi[i - 23:i + 1].max()
    if c[i] > h24 * (1 - DROP): continue
    fl = lo[i + 1:i + 1 + FWD].min(); fh = hi[i + 1:i + 1 + FWD].max()
    good = fl >= c[i] * (1 - ADV) and fh >= c[i] * (1 + UP)
    k4 = np.searchsorted(h4close, t[i] + 3600000, side='right') - 1   # az utolsó lezárt 4h
    g4 = h4.iloc[k4] if k4 >= 1 else None; g4p = h4.iloc[k4 - 1] if k4 >= 1 else None
    kd = np.searchsorted(d1.t.values, t[i] + 3600000, side='right') - 1
    athx = max(d1.h.values[:max(kd, 1)].max(), hi[:i + 1].max()); atlx = min(d1.l.values[:max(kd, 1)].min(), lo[:i + 1].min())
    pos = (c[i] - atlx) / (athx - atlx)
    # utolsó nagy mozgás meridiánja: a 30 napos csúcs és mély közepe
    m30h, m30l = hi[i - 720:i + 1].max(), lo[i - 720:i + 1].min(); pos30 = (c[i] - m30l) / (m30h - m30l)
    f = {}
    f['fordulo_1h'] = c[i] > op[i] and c[i] > hi[i - 1]
    f['kalapacs_1h'] = (min(op[i], c[i]) - lo[i]) >= 0.5 * (hi[i] - lo[i]) and hi[i] > lo[i]
    f['fordulo_4h'] = g4 is not None and g4.c > g4.o and g4.c > g4p.h
    f['rsi1h<30'] = r1[i] < 30; f['J1h<0'] = J1[i] < 0
    f['rsi4h<30'] = g4 is not None and g4.r < 30; f['J4h<0'] = g4 is not None and g4.J < 0
    f['volcsucs_1h'] = v[i] >= 2 * vavg[i] or v[i - 1] >= 2 * vavg[i - 1]
    j = i - 24 + int(np.argmin(lo[i - 24:i - 4])); f['bull_div_1h'] = lo[i] < lo[j] and r1[i] > r1[j] + 3
    for x in (3, 5, 10):
        newlow = lo[i] < lo[i - x * 24:i].min()
        old = ((abs(d1.l.values[max(0, kd - 90):max(0, kd - x)] - lo[i]) / lo[i] < 0.01).any() | (abs(d1.h.values[max(0, kd - 90):max(0, kd - x)] - lo[i]) / lo[i] < 0.01).any()) if kd - x > 0 else False
        f[f'regi_szint_{x}nap'] = bool(newlow and old)
    f['meridian_alatt'] = pos < 0.5; f['meridian_also_negyed'] = pos < 0.25
    f['30n_meridian_alatt'] = pos30 < 0.5; f['30n_also_negyed'] = pos30 < 0.25
    wd = pd.Timestamp(t[i], unit='ms').weekday(); f['hetfo'] = wd == 0; f['kedd'] = wd == 1
    bd = (btc_c[i] / bt.h.reindex(t[i - 23:i + 1]).max() - 1) if True else 0
    f['btc_kevesbe_esett'] = bd > (c[i] / h24 - 1) / 2   # a BTC kevesebb mint fele annyit esett (HYPE-specifikus esés)
    f['btc_fordul_1h'] = btc_c[i] > btc_o[i] and btc_c[i] > btc_h[i - 1] if i > 0 else False
    f['funding_negativ'] = fz[i] < 0
    dens, cleared = liq_density(i)
    rng = (hi[i] - lo[i]) / atr[i - 1] if atr[i - 1] > 0 else 9
    rows.append(dict(t=t[i], good=good, dens=dens, cleared=cleared, rng=rng, upper=(c[i] - lo[i]) / (hi[i] - lo[i] + 1e-12), **f))

df = pd.DataFrame(rows)
# likvidációs jelek: a sávsűrűség a saját 1. éves eloszlásához mérve
q = df[df.t < SPLIT]
d75 = q.dens[q.dens > 0].quantile(0.75) if (q.dens > 0).any() else 1; c75 = q.cleared.quantile(0.75)
df['liq_elnyeles'] = (df.dens >= d75) & (df.rng < 1.2) & (df.upper > 0.5)   # sűrű sávon ment át, nem gyorsult, felül zárt
df['liq_kaszkad'] = (df.dens >= d75) & (df.rng >= 2)
df['liq_kisopert'] = df.cleared >= c75
feats = [k for k in df.columns if k not in ('t', 'good', 'dens', 'cleared', 'rng', 'upper')]
A, Bv = df[df.t < SPLIT], df[df.t >= SPLIT]
print(f"esés-gyertyák: {len(df)} (1. év {len(A)}, 2. év {len(Bv)}) | alap találati arány: 1. év {A.good.mean():.1%}, 2. év {Bv.good.mean():.1%}")
res = []
for k in feats:
    a, b = A[A[k]], Bv[Bv[k]]
    res.append((k, len(a), a.good.mean() if len(a) else np.nan, len(b), b.good.mean() if len(b) else np.nan))
R = pd.DataFrame(res, columns=['jel', 'n1', 'talalat1', 'n2', 'talalat2']).sort_values('talalat1', ascending=False)
print("\nEGYES JELEK (találati arány, ha a jel fennáll):"); print(R.to_string(index=False, float_format=lambda x: f"{x:.1%}"))
# párok: csak az 1. éven legalább 25 esettel
pr = []
for a_, b_ in itertools.combinations(feats, 2):
    m1 = A[a_] & A[b_]
    if m1.sum() < 25: continue
    m2 = Bv[a_] & Bv[b_]
    pr.append((a_ + ' + ' + b_, int(m1.sum()), A.good[m1].mean(), int(m2.sum()), Bv.good[m2].mean() if m2.sum() else np.nan))
P = pd.DataFrame(pr, columns=['kombo', 'n1', 'talalat1', 'n2', 'talalat2']).sort_values('talalat1', ascending=False)
print("\nLEGJOBB PÁROK az 1. év szerint (és a 2. év vakon):"); print(P.head(20).to_string(index=False, float_format=lambda x: f"{x:.1%}"))
df.to_pickle('/home/claude/work/melypont.pkl'); R.to_csv('/home/claude/work/melypont_jelek.csv', index=False); P.to_csv('/home/claude/work/melypont_parok.csv', index=False)
