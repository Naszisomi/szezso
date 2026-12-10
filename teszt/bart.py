# Bart Simpson-minta mérése (Zsófi, 2026-12-10; példakép: szezso-allapot/rajzok/2026-12-10/39).
# Alak: hirtelen kilövés (≤ 6 gyertya, ≥ 2 ATR) → keskeny plató (legalább 4 gyertya, legalább kétszer olyan hosszú, mint a kilövés,
# a sávja ≤ 60 % a kilövésnek) → a plató letörése (zárás a plató alja alatt) → cél: a kilövés kiindulópontja. Inverz: zuhanás →
# plató → kitörés felfelé → cél a zuhanás kiindulópontja. Bikás logikával írva (a „fordított Bart”), a medvés változat a tükör.
# Belépő a kitörő gyertya zárásán, stop a plató túloldalán, TP a cél előtt 0,1 ATR-rel. Előretekintés nélkül (csak lezárt gyertyák).
# Használat:  python3 teszt/bart.py data/h24-hype.json   → táblázat + /tmp/bart.csv
import sys, json, random
import numpy as np, pandas as pd
random.seed(21)
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b5 = np.array(D['b5'], float); T5, O5, H5, L5, C5, V5 = b5.T; N5 = len(b5)
SPLIT = pd.Timestamp('2025-12-01', tz='UTC').value // 10**6
KMAX, PMIN, PMAX, SPAN_ATR, FLAT = 6, 4, 80, 2.0, 0.6   # (4 paraméterkészletből; a szigorúbb 5/4/60/3/0,45 alig ad esetet)

def agg(ms):
    k = (T5 // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N5]
    return dict(o=O5[st].copy(), h=np.maximum.reduceat(H5, st), l=np.minimum.reduceat(L5, st), c=C5[en - 1].copy(), v=np.add.reduceat(V5, st), e5=en - 1, t=T5[st])
def atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]; tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc)))
    return pd.Series(tr).ewm(alpha=1 / n, adjust=False).mean().values
TFS = {'5m': agg(300000), '15m': agg(900000), '1h': agg(3600000), '4h': agg(14400000), '1D': agg(86400000)}
for B in TFS.values(): B['a'] = atr(B['h'], B['l'], B['c'])
A5 = TFS['5m']['a']

def outcome(i5, entry, stop, tgt, d, hz):
    r = abs(entry - stop)
    if r <= 0: return None
    for j in range(i5 + 1, min(N5, i5 + hz)):
        if (L5[j] <= stop) if d > 0 else (H5[j] >= stop): return -1.0
        if (H5[j] >= tgt) if d > 0 else (L5[j] <= tgt): return abs(tgt - entry) / r
    j = min(N5 - 1, i5 + hz - 1); return d * (C5[j] - entry) / r

def detect(B, sgn):
    """bikás logika (fordított Bart: zuhanás → plató → kitörés felfelé); sgn = −1 a tükrözött sorozat (a klasszikus Bart)"""
    if sgn > 0: o, h, l, c = B['o'], B['h'], B['l'], B['c']
    else: o, h, l, c = -B['o'], -B['l'], -B['h'], -B['c']
    A = B['a']; n = len(c); out = []; used = set()
    for i in range(30, n):
        a = A[i - 1]
        if not (c[i] > h[i - PMIN:i].max() >= c[i - 1]): continue      # gyors szűrés: kitörés a legrövidebb plató fölé
        for m in range(min(PMAX, i - KMAX - 2), PMIN - 1, -1):          # a leghosszabb plató, ami még teljesül
            p0 = i - m; ph = h[p0:i].max(); pl = l[p0:i].min(); rp = ph - pl
            if not (c[i] > ph): continue                                # a kitörés: az i. zár a plató teteje fölött
            ok = None
            for k in range(1, KMAX + 1):                                # a zuhanás: k gyertya a plató előtt
                s = p0 - k
                if s < 1 or m < 2 * k: break
                org = max(o[s], c[s - 1]); drop = org - ph               # kiindulópont: a zuhanás első gyertyájának nyitója
                if drop >= SPAN_ATR * a and rp <= FLAT * drop and h[s:p0].max() <= org + 0.1 * a and l[s:p0].min() >= pl - 0.25 * drop:
                    ok = (s, k, org, drop); break
            if ok:
                s, k, org, drop = ok
                if s in used: break
                used.add(s); out.append(dict(i=i, s=s, p0=p0, m=m, k=k, entry=c[i], stop=pl - 0.05 * a, cel=org, ph=ph, pl=pl, drop=drop, rp=rp)); break
    return out

rows = []
for tf, B in TFS.items():
    per5 = {'5m': 1, '15m': 3, '1h': 12, '4h': 48, '1D': 288}[tf]
    for sgn in (1, -1):
        for x in detect(B, sgn):
            d = sgn; i5 = int(B['e5'][x['i']]); entry, stop, tgt = sgn * x['entry'], sgn * x['stop'], sgn * x['cel']
            tgt -= d * 0.1 * A5[i5]
            if d * (tgt - entry) <= 0: continue
            hz = int(min(3 * (x['m'] + x['k']), 300) * per5)
            R = outcome(i5, entry, stop, tgt, d, hz)
            if R is None: continue
            rp = {f: outcome(i5, entry, stop, entry + f * (tgt - entry), d, hz) for f in (0.5, 0.75)}
            sa = abs(entry - stop) / A5[i5]; ta = abs(tgt - entry) / A5[i5]; Rc = []
            for _ in range(5):
                j = random.randrange(300, N5 - 3000); e2 = C5[j]
                rc = outcome(j, e2, e2 - d * sa * A5[j], e2 + d * ta * A5[j], d, hz)
                if rc is not None: Rc.append(rc)
            rows.append(dict(idősík=tf, minta='fordított Bart Simpson – kitörés felfelé' if d > 0 else 'Bart Simpson – kitörés lefelé', R=R, R_fél=rp[0.5], R_3n=rp[0.75],
                             kontroll=np.mean(Rc) if Rc else np.nan, R_díj=R - 0.0011 * abs(entry) / abs(entry - stop), cél_R=ta / sa, félév=1 if T5[i5] < SPLIT else 2, plató=x['m'], kilövés=x['k'],
                             t=pd.Timestamp(T5[i5], unit='ms').strftime('%Y-%m-%d %H:%M'), belépő=round(entry, 3), stop=round(stop, 3), cél=round(tgt, 3)))
df = pd.DataFrame(rows); df.to_csv('/tmp/bart.csv', index=False)
def summ(g):
    return pd.Series({'n': len(g), 'cél előbb': (g.R > 0).mean(), 'R teljes': g.R.mean(), 'R ½': g.R_fél.mean(), 'R ¾': g.R_3n.mean(), 'R díj után': g.R_díj.mean(), 'kontroll': g.kontroll.mean(),
                      'R 1. félév': g[g.félév == 1].R.mean(), 'R 2. félév': g[g.félév == 2].R.mean(), 'cél (R)': g.cél_R.median()})
pd.set_option('display.width', 250)
print(df.groupby(['minta', 'idősík']).apply(summ).round(2).to_string())
