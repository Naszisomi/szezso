# 1/c rész – Erősebb-e a fordulás a célnál, ha ott rés / RBME / VPOC / lélektani határ is van? (Zsófi, 2026-12-06:
# „a forma az akaratot mutatja”, „ha ugyanott van rés is, pláne nagyobb timeframe-en, elmegy érte az ár”,
# „rés, ob, fvg, rbme, vpoc … az előtt is egy kicsivel, mert sokan pont oda céloznak”)
# Események: celletra.py (zászló/pennant céllétra). Minden célnál, az első érintés pillanatában (előretekintés nélkül) megnézzük,
# van-e a cél ±TOL sávjában:
#   RÉS  – nyitott testrés (két egymás utáni gyertya teste közti űr) 1h / 4h / 1D-n; nyitott, amíg a motor szabálya szerint fel nem oldódik
#          (azonos irányú lezárt test vagy azonos irányú testek megszakítás nélküli lánca fedi le; javítva 2026-12-06, Zsófi). Szín: sárga/lila = két CRT gyertya között.
#   RBME – a New York-i 11:00–13:30 sáv közepe, a sáv végétől az első érintésig (a 870 perces / pénteki késleltetés nélkül)
#   VPOC – az előző napok (NY nap) leggyakoribb ára (5m volumen árszintenként), amíg az ár újra el nem éri („meztelen” POC) – csak HYPE
#   HATÁR – lélektani határ: az érintés előtti 120 napban ≥ 3 fordulópont (1h, ±3 gyertya) esett a ±0,4%-os sávba
# Fordulás: mint a celfordulo.py (1,5% vissza, mielőtt 1,5%-kal továbbmenne, 72 óra), 1h gyertyákon.
import json, sys, bisect, datetime as dt
from collections import defaultdict
import numpy as np
e = sys.argv[1]; TOL = float(sys.argv[2]) if len(sys.argv) > 2 else 0.005
D = json.load(open(f'data/h24-{e}.json')); H1 = D['b1h']; ts = [b[0] for b in H1]
R = [r for r in json.load(open(f'/tmp/celletra_{e}.json')) if r['tf'] != '1D']

def ny(ms):   # New York-i helyi idő (egyszerű DST: márc. 2. vasárnap – nov. 1. vasárnap)
    u = dt.datetime.utcfromtimestamp(ms / 1000); y = u.year
    s = dt.datetime(y, 3, 8 + (6 - dt.date(y, 3, 8).weekday()) % 7, 7); f = dt.datetime(y, 11, 1 + (6 - dt.date(y, 11, 1).weekday()) % 7, 6)
    return u - dt.timedelta(hours=4 if s <= u < f else 5)

# ── rések 1h/4h/1D (a 1h-ból) ──
def agg(ms):
    out = []
    for b in H1:
        k = b[0] // ms
        if out and out[-1][5] == k: x = out[-1]; x[2] = max(x[2], b[2]); x[3] = min(x[3], b[3]); x[4] = b[4]
        else: out.append([b[0], b[1], b[2], b[3], b[4], k])
    return out
GAPS = []   # (lo, hi, nyílt (záráskor ms), feloldva ms vagy inf, tf, sárga/lila, nagy ≥1 ATR)
# a js/engine/gaps.js computeGaps szabálya szerint: a felfelé nyílt rést csak egy későbbi, lezárt, FELFELÉ záró test (vagy
# egymást megszakítás nélkül követő felfelé záró testek lánca) oldja fel, ha teljesen lefedi; a lefelé nyíltat ugyanígy a lefelé zárók;
# ellenkező irányú test vagy doji a láncot megszakítja; legfeljebb 150 nyitott rés; nagy rés: ≥ 1 ATR(14, RMA)
def crtf(x):
    body = abs(x[4] - x[1]); w = (x[2] - x[3]) - body
    return (body > w and x[4] > x[1]), (body > w and x[4] < x[1])
for tf, ms in (('1h', 3600000), ('4h', 14400000), ('1D', 86400000)):
    A = agg(ms); n = len(A)
    tr = [A[0][2] - A[0][3]] + [max(A[i][2] - A[i][3], abs(A[i][2] - A[i - 1][4]), abs(A[i][3] - A[i - 1][4])) for i in range(1, n)]
    at = [float('nan')] * n; sm = 0
    for i in range(n):
        if i < 14: sm += tr[i]; at[i] = sm / 14 if i == 13 else float('nan')
        else: at[i] = (at[i - 1] * 13 + tr[i]) / 14
    op = []; up = []; dn = []
    for i in range(1, n):
        x = A[i]; cT, cB = max(x[1], x[4]), min(x[1], x[4])
        if x[4] > x[1]:
            if not up or up[-1][0] != i - 1 or cB > up[-1][2]: up = []
            up.append((i, cB, cT)); dn = []
        elif x[4] < x[1]:
            if not dn or dn[-1][0] != i - 1 or cT < dn[-1][1]: dn = []
            dn.append((i, cB, cT)); up = []
        else: up = []; dn = []
        for g in op[:]:
            ch = up if g['bull'] else dn; lo, hi = float('inf'), float('-inf')
            for (j, l_, h_) in reversed(ch):
                if j <= g['i']: break
                lo = min(lo, l_); hi = max(hi, h_)
                if lo <= g['bot'] and hi >= g['top']:
                    g['end'] = x[0] + ms; op.remove(g); break
        pv_ = A[i - 1]; pT, pB = max(pv_[1], pv_[4]), min(pv_[1], pv_[4]); pc, cc = crtf(pv_), crtf(x)
        if cB > pT: op.append(dict(i=i, bot=pT, top=cB, bull=True, crt=pc[0] and cc[0], big=at[i] == at[i] and cB - pT >= at[i], t=x[0] + ms, end=float('inf'), tf=tf)); GAPS.append(op[-1])
        if cT < pB: op.append(dict(i=i, bot=cT, top=pB, bull=False, crt=pc[1] and cc[1], big=at[i] == at[i] and pB - cT >= at[i], t=x[0] + ms, end=float('inf'), tf=tf)); GAPS.append(op[-1])
        while len(op) > 150: op.pop(0)
GAPS = [(g['bot'], g['top'], g['t'], g['end'], g['tf'], g['crt'], g['big']) for g in GAPS]
# ── RBME ──
RB = []; sess = None
for b in H1:
    t = ny(b[0]); m = t.hour * 60 + t.minute
    if 660 <= m < 810:
        if sess is None or sess[0] != t.date(): sess = [t.date(), b[2], b[3], b[0]]
        else: sess[1] = max(sess[1], b[2]); sess[2] = min(sess[2], b[3])
    elif sess is not None and m >= 810 and sess[0] == t.date() and (not RB or RB[-1][2] != sess[0]):
        lvl = (sess[1] + sess[2]) / 2; gone = float('inf')
        for j in range(bisect.bisect_left(ts, b[0]), len(H1)):
            if H1[j][3] <= lvl <= H1[j][2]: gone = H1[j][0]; break
        RB.append((lvl, b[0], sess[0], gone))
# ── VPOC (csak ha van volumen) ──
VP = []
if 'b5' in D:
    b5 = D['b5']; day = None; prof = defaultdict(float)
    def flush():
        if day is None or not prof: return
        poc = max(prof, key=prof.get) * step; t_end = cur_end
        gone = float('inf')
        for j in range(bisect.bisect_left(ts, t_end), len(H1)):
            if H1[j][3] <= poc <= H1[j][2]: gone = H1[j][0]; break
        VP.append((poc, t_end, gone))
    for x in b5:
        if x[5] <= 0: continue
        d_ = ny(x[0]).date()
        if d_ != day: flush(); day = d_; prof = defaultdict(float); step = max(x[4] * 0.001, 1e-9)
        prof[round(x[4] / step)] += x[5]; cur_end = x[0] + 300000
    flush()
# ── fordulópontok a lélektani határhoz ──
PV = []
for i in range(3, len(H1) - 3):
    if H1[i][2] == max(x[2] for x in H1[i - 3:i + 4]): PV.append((H1[i][0] + 3 * 3600000, H1[i][2]))
    if H1[i][3] == min(x[3] for x in H1[i - 3:i + 4]): PV.append((H1[i][0] + 3 * 3600000, H1[i][3]))
PV.sort(); pvt = [p[0] for p in PV]

def feats(lvl, t):
    f = {}
    near = lambda lo, hi: lo * (1 - TOL) <= lvl <= hi * (1 + TOL)
    g = [x for x in GAPS if x[2] <= t < x[3] and near(x[0], x[1])]
    f['rés (bármely)'] = bool(g); f['rés 4h/1D'] = any(x[4] != '1h' for x in g); f['rés sárga/lila'] = any(x[5] for x in g); f['rés nagy (≥1 ATR)'] = any(x[6] for x in g)
    f['RBME'] = any(x[1] <= t < x[3] and abs(x[0] / lvl - 1) <= TOL for x in RB)
    if VP: f['VPOC'] = any(x[1] <= t < x[2] and abs(x[0] / lvl - 1) <= TOL for x in VP)
    k0 = bisect.bisect_left(pvt, t - 120 * 86400000); k1 = bisect.bisect_left(pvt, t)
    f['határ (≥3 forduló)'] = sum(1 for p in PV[k0:k1] if abs(p[1] / lvl - 1) <= 0.004) >= 3
    return f

out = defaultdict(lambda: [0, 0]); tot = [0, 0]
for r in R:
    bear = r['irany'] == 'medve'; lvl = r['tgt']
    i = bisect.bisect_left(ts, r['t'] + r['ms']); end = r['t'] + r['ms'] * (1 + r['hor']); res = None; tt = None
    while i < len(H1) and H1[i][0] < end:
        h, l = H1[i][2], H1[i][3]
        if (bear and h > r['inv']) or (not bear and l < r['inv']): break
        if (bear and l <= lvl) or (not bear and h >= lvl):
            tt = H1[i][0]; res = 0
            for j in range(i, min(len(H1), i + 72)):
                h2, l2 = H1[j][2], H1[j][3]
                if bear:
                    if l2 <= lvl * 0.985: break
                    if h2 >= lvl * 1.015: res = 1; break
                else:
                    if h2 >= lvl * 1.015: break
                    if l2 <= lvl * 0.985: res = 1; break
            break
        i += 1
    if res is None: continue
    tot[0] += 1; tot[1] += res
    F = feats(lvl, tt); nF = sum(F.values())
    for k, v in F.items(): out[(k, v)][0] += 1; out[(k, v)][1] += res
    out[('egybeesések száma', min(nF, 2))][0] += 1; out[('egybeesések száma', min(nF, 2))][1] += res
print(f'{e}: a célt elérő esetek {tot[0]}, ebből fordult {tot[1] / tot[0]:.0%}  (sáv ±{TOL:.1%})')
for k in sorted(out, key=lambda z: (z[0], str(z[1]))):
    n, s = out[k]; print(f'  {k[0]:22} {str(k[1]):6} n={n:4}  fordult {s / n:4.0%}')
