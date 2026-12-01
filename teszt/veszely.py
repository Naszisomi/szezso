# Veszélyjelzők: mennyire előzik meg a jelek a nagy eséseket (és mennyiszer riasztanak hiába)?
# Használat:  python3 teszt/veszely.py data/h24-hype.json
#
# Minden jel az 1h gyertya ZÁRÁSAKOR keletkezik (előretekintés nélkül), és utána 24 órán át „él”.
# Cél: a következő 24 órában az ár a jelzéskori zárótól legalább 10 % (ill. 15 %) mélyebbre esik.
#  • találati arány = a jel életében hány órában következett ilyen esés (vs. az alapgyakoriság, jel nélkül is)
#  • lefedés = a 2 év ≥ 15 %-os eséseiből (24 órán belül, csúcstól) hánynál volt a jel élő a csúcs és az 5 %-os esés között
#  • riasztás = az órák hány %-ában él a jel (minél több, annál több a hamis riasztás)
# Ugyanez fordítva (nagy emelkedés előtti jelek, short-zsugor) a tükörjelekkel.
import sys, json, math
import numpy as np, pandas as pd
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b5 = np.array(D['b5'], float)
def agg(ms):
    k = (b5[:, 0] // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(b5)]
    return pd.DataFrame({'t': b5[st, 0], 'o': b5[st, 1], 'h': np.maximum.reduceat(b5[:, 2], st), 'l': np.minimum.reduceat(b5[:, 3], st), 'c': b5[en - 1, 4], 'v': np.add.reduceat(b5[:, 5], st)})
h1 = agg(3600000); h4 = agg(14400000)
def rsi(c, n=14):
    d = c.diff().fillna(0); up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean(); dn = (-d).clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, 1e-12))
def kdj(df, n=9):
    hh = df.h.rolling(n, 1).max(); ll = df.l.rolling(n, 1).min(); rsv = 100 * (df.c - ll) / (hh - ll).replace(0, 1e-12)
    K = rsv.ewm(alpha=1 / 3, adjust=False).mean(); Dd = K.ewm(alpha=1 / 3, adjust=False).mean(); return 3 * K - 2 * Dd
n1 = len(h1); c = h1.c.values; h = h1.h.values; l = h1.l.values; v = h1.v.values; o = h1.o.values
# cél: a következő 24 órában a minimum ≤ zárás × (1 − x)
fut_min = pd.Series(l[::-1]).rolling(24, 1).min().values[::-1]; fut_min = np.r_[fut_min[1:], np.nan]
fut_max = pd.Series(h[::-1]).rolling(24, 1).max().values[::-1]; fut_max = np.r_[fut_max[1:], np.nan]
y10 = fut_min <= c * 0.90; y15 = fut_min <= c * 0.85; u10 = fut_max >= c * 1.10
# 4h értékek az 1h-hoz: az utolsó LEZÁRT 4h gyertya
i4 = np.searchsorted(h4.t.values + 14400000, h1.t.values + 3600000, side='right') - 1
def at4(x): x = np.asarray(x, float); r = np.full(n1, np.nan); ok = i4 >= 0; r[ok] = x[i4[ok]]; return r

S = {}   # jel neve → bool tömb (a jel keletkezése az adott 1h záráskor)
hi30 = pd.Series(h).rolling(720, 1).max().shift(1).values; lo30 = pd.Series(l).rolling(720, 1).min().shift(1).values
# Wyckoff UT/UTAD: az elmúlt 30 nap csúcsa fölé szúr, majd 4 órán belül 1h zárás vissza alá
pierce = h > hi30
S['UT/UTAD (30 napos csúcs fölé szúrás, 4 órán belül visszazárás)'] = np.array([c[i] < hi30[i] and pierce[max(0, i - 4):i + 1].any() for i in range(n1)])
S['Spring (tükör: 30 napos alj alá, visszazárás)'] = np.array([c[i] > lo30[i] and (l[max(0, i - 4):i + 1] < lo30[max(0, i - 4):i + 1]).any() for i in range(n1)])
# BC: 4h volumen ≥ 3× a 30 napos medián, bikás gyertya, az ár a 30 napos csúcs 3 %-án belül
v4m = h4.v.rolling(180, 30).median(); hi30_4 = h4.h.rolling(180, 1).max()
bc = (h4.v >= 3 * v4m) & (h4.c > h4.o) & (h4.c >= hi30_4 * 0.97)
sc = (h4.v >= 3 * v4m) & (h4.c < h4.o) & (h4.c <= h4.l.rolling(180, 1).min() * 1.03)
S['BC – vételi csúcspont (4h)'] = at4(bc) == 1
S['SC – eladási csúcspont (4h, tükör)'] = at4(sc) == 1
# 3 gyertyás medvés volumendivergencia: 3 egymás utáni magasabb csúcs csökkenő volumennel (1h és 4h)
def vdiv(hh, vv, up=True):
    hh = np.asarray(hh); vv = np.asarray(vv); r = np.zeros(len(hh), bool)
    for i in range(2, len(hh)):
        r[i] = (hh[i] > hh[i - 1] > hh[i - 2]) if up else (hh[i] < hh[i - 1] < hh[i - 2]); r[i] &= vv[i] < vv[i - 1] < vv[i - 2]
    return r
S['medvés volumendivergencia, 3 gyertya (1h)'] = vdiv(h, v)
S['medvés volumendivergencia, 3 gyertya (4h)'] = at4(vdiv(h4.h, h4.v)) == 1
S['bikás volumendivergencia, 3 gyertya (1h, tükör)'] = vdiv(l, v, up=False)
# KDJ gyengülés: a 4h J 3 gyertyán át csökken 80 fölül, miközben az ár a 30 napos csúcs 3 %-án belül
J4 = kdj(h4); kd = (J4.shift(3) > 80) & (J4 < J4.shift(1)) & (J4.shift(1) < J4.shift(2)) & (J4.shift(2) < J4.shift(3)) & (h4.c >= hi30_4 * 0.97)
S['KDJ gyengülés a csúcs közelében (4h)'] = at4(kd) == 1
# RSI medvés divergencia (4h): új 20 gyertyás csúcs, de az RSI a korábbi csúcsánál alacsonyabb
R4 = rsi(h4.c); hh20 = h4.h.rolling(20, 1).max().shift(1); rr20 = R4.rolling(20, 1).max().shift(1)
S['RSI medvés divergencia (4h)'] = at4((h4.h > hh20) & (R4 < rr20 - 5)) == 1
# nagy volumenű vörös gyertya több idősíkon: 1h vörös, volumen ≥ 2× a 20 órás medián, és a 4h is vörös, ≥ 1,5×
v1m = pd.Series(v).rolling(20, 5).median().values; v4m20 = h4.v.rolling(20, 5).median()
red4 = at4((h4.c < h4.o) & (h4.v >= 1.5 * v4m20)) == 1
S['nagy volumenű vörös 1h + 4h egyszerre'] = (c < o) & (v >= 2 * v1m) & red4
# szökőgyertya lefelé (Zsófi szabálya tükrözve): két vörös 1h, a 2. teste az 1. ALJA alatt zár
S['szökőgyertya lefelé (1h)'] = np.r_[False, (c[1:] < o[1:]) & (c[:-1] < o[:-1]) & (c[1:] < l[:-1])]
# napi EMA20 alá zárás (trendforduló-jel)
d1 = agg(86400000); e20 = d1.c.ewm(span=20, adjust=False).mean(); idd = np.searchsorted(d1.t.values + 86400000, h1.t.values + 3600000, side='right') - 1
xd = ((d1.c < e20) & (d1.c.shift(1) >= e20.shift(1))).values
S['napi zárás az EMA20 alá (keresztezés)'] = np.array([idd[i] >= 0 and xd[idd[i]] and (i == 0 or idd[i - 1] != idd[i]) for i in range(n1)])
# kombinációk: hány különböző medvés jel élt az elmúlt 24 órában
bear = [k for k in S if not ('tükör' in k) and k not in ('szökőgyertya lefelé (1h)', 'medvés volumendivergencia, 3 gyertya (1h)')]   # a túl gyakori jelek kimaradnak
live = {k: pd.Series(S[k].astype(float)).rolling(24, 1).max().values > 0 for k in S}
cnt = sum(live[k].astype(int) for k in bear)
for m in (2, 3, 4):
    S[f'≥ {m} különböző medvés jel 24 órán belül'] = (cnt >= m) & ~(np.r_[0, cnt[:-1]] >= m)
    live[f'≥ {m} különböző medvés jel 24 órán belül'] = cnt >= m

# nagy esések (≥ 15 % 24 órán belül, csúcstól; 48 órán belüli ismétlés egy eset) – csúcs és az 5 %-os esés ideje
ev = []; i = 0
pk = pd.Series(h).rolling(24, 1).max().values
for i in range(n1):
    if l[i] <= pk[i] * 0.85:
        j = i - 23 + int(np.argmax(h[max(0, i - 23):i + 1])) if i >= 23 else int(np.argmax(h[:i + 1]))
        if ev and i - ev[-1][1] < 48: continue
        k5 = j + int(np.argmax(l[j:i + 1] <= h[j] * 0.95))
        ev.append((j, i, k5))
base10 = np.nanmean(y10[:-24]); base15 = np.nanmean(y15[:-24]); baseu = np.nanmean(u10[:-24])
rows = []
for k in S:
    lv = live[k][:-24]; mirror = 'tükör' in k
    yy = u10[:-24] if mirror else y10[:-24]
    p10 = np.nanmean(yy[lv]) if lv.any() else np.nan
    p15 = np.nanmean(y15[:-24][lv]) if (lv.any() and not mirror) else np.nan
    cov = np.mean([live[k][max(0, a - 72):b5_ + 1].any() for a, _, b5_ in ev]) if not mirror else np.nan
    half = h1.t.values[:-24] < pd.Timestamp('2025-12-01', tz='UTC').value // 10**6
    p1 = np.nanmean(yy[lv & half]); p2 = np.nanmean(yy[lv & ~half]); b1 = np.nanmean(yy[half]); b2 = np.nanmean(yy[~half])
    rows.append({'jel': k, 'jelzés (db)': int(S[k].sum()), 'él az órák %-ában': lv.mean(), 'esés ≥10 % 24h-n belül' if not mirror else 'emelkedés ≥10 % (tükör)': p10,
                 'alap': baseu if mirror else base10, 'szorzó': p10 / (baseu if mirror else base10), '1. félév ×': p1 / b1, '2. félév ×': p2 / b2,
                 'esés ≥15 %': p15, 'lefedés (30 nagy esés)': cov})
df = pd.DataFrame(rows)
pd.set_option('display.width', 260); pd.set_option('display.max_colwidth', 62)
f = '{:.1%}'.format; g = '{:.2f}×'.format
print(f'1h gyertyák: {n1}; alapgyakoriság: ≥10 % esés 24 órán belül {base10:.1%}, ≥15 % {base15:.1%}, ≥10 % emelkedés {baseu:.1%}; nagy esések (≥15 %): {len(ev)}')
print(df.to_string(index=False, formatters={'él az órák %-ában': f, 'esés ≥10 % 24h-n belül': f, 'alap': f, 'szorzó': g, '1. félév ×': g, '2. félév ×': g, 'esés ≥15 %': f, 'lefedés (30 nagy esés)': '{:.0%}'.format, 'emelkedés ≥10 % (tükör)': f}, na_rep='–'))
