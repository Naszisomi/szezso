# Szint + megerősítés: ér-e többet egy szint, ha az érintés után megerősítő jel is jön?
# Használat (a repó gyökeréből):  python3 teszt/megerosites.py data/h24-hype.json [motor-szintek.json]
#
# Ugyanazok a szintek és vak kontrollok, mint a szintek.py-ban. Az érintés után legfeljebb 2 órát várunk a jelre;
# a belépő a jelző gyertya záróján, a kimenet onnan ± 1 × 1h ATR (melyiket éri el előbb, 48 órán belül, óvatosan).
# Így a „jel + valódi szint” közvetlenül összevethető a „jel + vak szint”-tel és a „jel nélkül” változattal.
import sys, os, math, random
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import szintek as S
from szintek import T, O, Hh, L, C, V, N, ATR, SPLIT, LV, touch
random.seed(11)

def agg_idx(ms):
    k = (T // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1
    st = np.r_[0, cut]; en = np.r_[cut, N]
    return st, en
def rsi(c, n=14):
    d = np.diff(c, prepend=c[0]); up = pd.Series(np.maximum(d, 0)).ewm(alpha=1 / n, adjust=False).mean(); dn = pd.Series(np.maximum(-d, 0)).ewm(alpha=1 / n, adjust=False).mean()
    return (100 - 100 / (1 + up / dn.replace(0, 1e-12))).values
def kdj(h, l, c, n=9):
    hh = pd.Series(h).rolling(n, 1).max().values; ll = pd.Series(l).rolling(n, 1).min().values
    rsv = 100 * (c - ll) / np.maximum(hh - ll, 1e-12); K = np.empty_like(rsv); Dd = np.empty_like(rsv); k = d = 50.0
    for i, x in enumerate(rsv): k = 2 / 3 * k + x / 3; d = 2 / 3 * d + k / 3; K[i] = k; Dd[i] = d
    return 3 * K - 2 * Dd
# 15m gyertyák és indikátorok, minden 5m-hez az utolsó LEZÁRT 15m értéke (előretekintés nélkül)
s15, e15 = agg_idx(900000)
c15 = C[e15 - 1]; h15 = np.array([Hh[a:z].max() for a, z in zip(s15, e15)]); l15 = np.array([L[a:z].min() for a, z in zip(s15, e15)])
o15 = O[s15]; v15 = np.array([V[a:z].sum() for a, z in zip(s15, e15)])
R15 = rsi(c15); J15 = kdj(h15, l15, c15)
k15_of = np.searchsorted(e15, np.arange(N), side='right') - 1           # az 5m gyertya idején utoljára lezárt 15m
s1, e1 = agg_idx(3600000); c1h = C[e1 - 1]
s4, e4 = agg_idx(14400000); c4h = C[e4 - 1]
sD, eD = agg_idx(86400000); cD = C[eD - 1]; ema20 = pd.Series(cD).ewm(span=20, adjust=False).mean().values
d_of = np.searchsorted(eD, np.arange(N), side='right') - 1

def out_from(i, entry, d, k=1.0):
    a = ATR[i] * k; tg = entry + d * a; sl = entry - d * a
    for j in range(i + 1, min(N, i + 576)):
        if (L[j] <= sl) if d > 0 else (Hh[j] >= sl): return 0
        if (Hh[j] >= tg) if d > 0 else (L[j] <= tg): return 1
    return None

def confirms(i, p, d):
    """az i. 5m gyertyán érintett p szint (várt irány d): melyik megerősítés jön 2 órán belül → {név: belépő index}"""
    res = {}; end = min(N - 1, i + 24)
    # 0) jel nélkül: belépő az érintés gyertyájának zárásán
    res['jel nélkül (érintéskor)'] = i
    # 1) 15m RSI / KDJ szélsőség (lezárt 15m), 2 órán belül
    for j in range(i, end):
        k = k15_of[j]
        if k < 0: continue
        if (d > 0 and (R15[k] < 30 or J15[k] < 0)) or (d < 0 and (R15[k] > 70 or J15[k] > 100)):
            res['15m RSI<30 vagy J<0 (short: >70, >100)'] = e15[k] - 1 if e15[k] - 1 >= i else j; break
    # 2) 15m zárás vissza a szint várt oldalára (az érintés utáni első lezárt 15m-ek közül)
    k0 = k15_of[i] + 1
    for k in range(k0, min(len(e15), k0 + 8)):
        if (d > 0 and c15[k] > p) or (d < 0 and c15[k] < p): res['15m zárás vissza a szint fölé/alá'] = e15[k] - 1; break
        if e15[k] - 1 > end: break
    # 3) söprés + visszazárás: a szinten túl ≥ 0,25 ATR, majd 15m zárás vissza 2 órán belül
    swept = False
    for k in range(k0 - 1, min(len(e15), k0 + 8)):
        if k < 0: continue
        if (d > 0 and l15[k] <= p - 0.25 * ATR[i]) or (d < 0 and h15[k] >= p + 0.25 * ATR[i]): swept = True
        if swept and ((d > 0 and c15[k] > p) or (d < 0 and c15[k] < p)) and e15[k] - 1 >= i: res['söprés (≥ 0,25 ATR) + 15m visszazárás'] = e15[k] - 1; break
        if e15[k] - 1 > end: break
    # 4) 1h zárás vissza (az érintés órájának vagy a következőnek a záróján)
    h = np.searchsorted(e1, i, side='right')
    for k in (h, h + 1):
        if k < len(e1) and ((d > 0 and c1h[k] > p) or (d < 0 and c1h[k] < p)): res['1h zárás vissza'] = e1[k] - 1; break
    # 5) 4h zárás vissza (az érintés 4h gyertyájáé)
    q = np.searchsorted(e4, i, side='right')
    if q < len(e4) and ((d > 0 and c4h[q] > p) or (d < 0 and c4h[q] < p)): res['4h zárás vissza'] = e4[q] - 1
    # 6) 15m fordulógyertya: kanóc a várt oldalon ≥ 2 × test, zárás a várt irányba
    for k in range(k0 - 1, min(len(e15), k0 + 8)):
        if k < 0 or e15[k] - 1 < i: continue
        body = abs(c15[k] - o15[k]) + 1e-9
        wick = (min(o15[k], c15[k]) - l15[k]) if d > 0 else (h15[k] - max(o15[k], c15[k]))
        if wick >= 2 * body and ((d > 0 and c15[k] >= o15[k]) or (d < 0 and c15[k] <= o15[k])): res['15m fordulógyertya (kanóc ≥ 2× test)'] = e15[k] - 1; break
        if e15[k] - 1 > end: break
    # 7) 3 gyertyás volumendivergencia (15m): 3 egymás utáni új alj/csúcs csökkenő volumennel, az érintésig
    k = k15_of[i]
    if k >= 3:
        if d > 0 and l15[k] < l15[k - 1] < l15[k - 2] and v15[k] < v15[k - 1] < v15[k - 2]: res['3 gyertyás volumendivergencia (15m)'] = e15[k] - 1 if e15[k] - 1 >= i else i
        if d < 0 and h15[k] > h15[k - 1] > h15[k - 2] and v15[k] < v15[k - 1] < v15[k - 2]: res['3 gyertyás volumendivergencia (15m)'] = e15[k] - 1 if e15[k] - 1 >= i else i
    # 8) napi trend egyirányú: az előző napi zárás az EMA20 felett (long) / alatt (short) – szűrő, belépő érintéskor
    dd = d_of[i]
    if dd >= 1 and ((d > 0 and cD[dd] > ema20[dd]) or (d < 0 and cD[dd] < ema20[dd])): res['napi trend egyirányú (EMA20) – szűrő'] = i
    # 9) kombinációk
    if '1h zárás vissza' in res and '15m RSI<30 vagy J<0 (short: >70, >100)' in res: res['RSI/KDJ + 1h zárás vissza'] = max(res['1h zárás vissza'], res['15m RSI<30 vagy J<0 (short: >70, >100)'])
    if 'söprés (≥ 0,25 ATR) + 15m visszazárás' in res and 'napi trend egyirányú (EMA20) – szűrő' in res: res['söprés + visszazárás + napi trend'] = res['söprés (≥ 0,25 ATR) + 15m visszazárás']
    if '1h zárás vissza' in res and 'napi trend egyirányú (EMA20) – szűrő' in res: res['1h zárás vissza + napi trend'] = res['1h zárás vissza']
    return res

# a szintek csoportjai (a sok apró típus összevonva, hogy legyen elég eset)
def group(t):
    t0 = t.replace('motor: ', '')
    if 'FVG' in t0 and 'iFVG' not in t0: return 'FVG (1h/4h/1D, motor)'
    if 'iFVG' in t0: return 'iFVG'
    if 'order blokk' in t0 or t0 == 'OB' or 'breaker' in t0: return 'order blokk / breaker'
    if 'EGYEZÉS' in t0: return 'EGYEZÉS-vonal'
    if 'Fib' in t0 or 'golden' in t0: return 'Fib / golden pocket'
    if 'pivot' in t0: return 'pivotpont'
    if 'nyitó' in t0 or t0 in ('TDO', 'TWO'): return 'nyitóár (NY/UTC/Milana)'
    if 'előző' in t0 and 'gyertya' in t0: return 'előző 1h/4h gyertya teteje/alja'
    if 'előző' in t0 or t0 in ('PD/PW/PM',): return 'előző nap/hét/hónap csúcs-alj, POC'
    if 'swing' in t0 or 'szerepcsere' in t0: return 'swing / szerepcsere'
    if any(x in t0 for x in ('ASIA', 'Ázsia', 'LNDN', 'NYL', 'NYAM', 'NYPM', 'RTH')): return 'ülés csúcs/alj (Ázsia, London, NY)'
    if t0 == 'rés': return 'rés (motor)'
    return 'egyéb (' + t0[:20] + ')'

def main():
    from collections import defaultdict
    R = defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0, 0, 0]))   # [siker, n, siker 1. félév, n 1., siker 2., n 2.]
    Rc = defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0, 0, 0]))
    def rec(tab, g, name, i, entry, d):
        o = out_from(i, entry, d)
        if o is None: return
        x = tab[g][name]; x[0] += o; x[1] += 1; h = 2 if T[i] < SPLIT else 4; x[h] += o; x[h + 1] += 1
        y = tab['MIND'][name]; y[0] += o; y[1] += 1; y[h] += o; y[h + 1] += 1
    for typ, p, a, z, dreq in LV:
        g = group(typ)
        if g.startswith('egyéb'): continue
        t = touch(p, a, z, dreq)
        if t:
            i, d = t
            for nm, j in confirms(i, p, d).items(): rec(R, g, nm, j, C[j] if nm != 'jel nélkül (érintéskor)' or True else p, d)
        for _ in range(20):
            pc = C[a] + (p - C[a]) * random.uniform(0.6, 1.4)
            if abs(pc - p) >= 0.25 * ATR[a]: break
        t = touch(pc, a, z, dreq)
        if t:
            i, d = t
            for nm, j in confirms(i, pc, d).items(): rec(Rc, g, nm, j, C[j], d)

    pct = lambda a, b: a / b if b else float('nan')
    rows = []
    for g in R:
        for nm, x in R[g].items():
            y = Rc[g][nm]
            if x[1] < 30 or y[1] < 30: continue
            p, q = pct(x[0], x[1]), pct(y[0], y[1]); se = math.sqrt(max(p * (1 - p), .01) / x[1] + max(q * (1 - q), .01) / y[1])
            base = R[g]['jel nélkül (érintéskor)']; pb = pct(base[0], base[1])
            st = '✔' if pct(x[2], x[3]) > pct(y[2], y[3]) and pct(x[4], x[5]) > pct(y[4], y[5]) and (p - q) / se >= 2 else ''
            rows.append(dict(csoport=g, megerősítés=nm, n=x[1], siker=p, vak=q, **{'különbség': p - q, 'z': (p - q) / se, 'jel nélkül': pb, '1. félév': pct(x[2], x[3]), '2. félév': pct(x[4], x[5]), 'stabil': st}))
    df = pd.DataFrame(rows).sort_values(['csoport', 'siker'], ascending=[True, False])
    pd.set_option('display.width', 250); pd.set_option('display.max_rows', 500); pd.set_option('display.max_colwidth', 44)
    f = '{:.0%}'.format
    print(df.to_string(index=False, formatters={'siker': f, 'vak': f, 'jel nélkül': f, '1. félév': f, '2. félév': f, 'különbség': '{:+.1%}'.format, 'z': '{:+.1f}'.format}))
    df.to_csv('/tmp/megerosites.csv', index=False)


if __name__ == '__main__':
    main()
