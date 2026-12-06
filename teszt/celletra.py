# 1. rész – Zsófi céllétrája zászlón / pennanton (2026-12-06).
# Felismerés (előretekintés nélkül): ATR-zigzag pivotok (megerősítve, amikor az ár K*ATR-t visszafordult).
#   Medve zászló/pennant: P0 = a rúd lépcsőjének legnagyobb emelkedése utáni csúcs → P1 rúd alja (a zászló alja) → P2 zászló csúcs → P3 zászló alj, ahol
#   P3 > P1 (emelkedő alsó vonal), P2 < P0, a zászló visszahúzása (P2−P1) ≤ 61,8% a rúdnak (P0−P1), a rúd ≥ POLE*ATR.
#   Kitörés: P3 megerősítése után az első gyertya, amelynek KANÓCA a P1–P3 vonal alá ér, mielőtt az ár P2 fölé menne; kitörési pont = a vonal értéke.
#   Bika ugyanez tükrözve.
# Céllétra (a kitöréstől kivetítve, a nyíl árkülönbsége):
#   'zászló'   : P2 − P1           (a zászló magassága, alj → csúcs)
#   'csúcs–vonal': P2 − vonal(P2)  (a zászló csúcsa a trendvonalig)
#   'lépcső k' : H_k − P1, ahol H_k a rúdon belüli lépcsőzetesen alacsonyabb kanóctetők (P0-tól), k=0 a legmagasabb = stink bid
# Mérés: eléri-e az ár a célt HORIZONT alatt, mielőtt P2 fölé menne (érvénytelenítés).
# Kontroll: véletlen időpont, ugyanaz az irány, ugyanaz a %-os cél- és érvénytelenítési távolság, ugyanaz a horizont.
import json, sys, random
import numpy as np
random.seed(11)
eszk = sys.argv[1] if len(sys.argv) > 1 else 'hype'
K = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0      # zigzag küszöb ATR-ben
POLE = float(sys.argv[3]) if len(sys.argv) > 3 else 4.0   # minimális rúd ATR-ben
import os
SRCF = os.environ.get('SRC') or f'data/h24-{eszk}.json'
D = json.load(open(SRCF))
src = np.array(D['b5'] if 'b5' in D else D['b1h'], float)
T0, O0, H0, L0, C0 = src[:, 0], src[:, 1], src[:, 2], src[:, 3], src[:, 4]

def agg(ms):
    k = (T0 // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(T0)]
    return T0[st], O0[st], np.maximum.reduceat(H0, st), np.minimum.reduceat(L0, st), C0[en - 1]

def atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]; tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc))); a = np.empty(len(tr)); a[0] = tr[0]
    for i in range(1, len(tr)): a[i] = (a[i - 1] * (n - 1) + tr[i]) / n
    return a

def zigzag(TOP, BOT, A):
    """pivotok a transzformált térben: ('c', i, ár, megerősítés) csúcs = TOP max; ('a', ...) alj = BOT min"""
    piv = []; mode = 0; ei = 0; ev = TOP[0]
    for i in range(1, len(TOP)):
        if mode >= 0:                                  # csúcsot keresünk (vagy még nincs irány)
            if TOP[i] >= ev: ei, ev = i, TOP[i]
            if ev - BOT[i] >= K * A[i]: piv.append(('c', ei, ev, i)); mode = -1; ei, ev = i, BOT[i]
        else:
            if BOT[i] <= ev: ei, ev = i, BOT[i]
            if TOP[i] - ev >= K * A[i]: piv.append(('a', ei, ev, i)); mode = 1; ei, ev = i, TOP[i]
    return piv

def run(tf, ms, HOR):
    T, O, H, L, C = agg(ms); A = atr(H, L, C); n = len(T)
    out = []
    for s in (1, -1):                                  # 1 = medve (lefelé tör), −1 = bika
        TOP = H if s == 1 else -L; BOT = L if s == 1 else -H; CL = C if s == 1 else -C
        pv = zigzag(TOP, BOT, A)
        for q in range(1, len(pv) - 2):
            b = pv[q]
            if b[0] != 'a': continue
            # a rúd lépcsője visszafelé: amíg a korábbi csúcsok magasabbak a későbbieknél és a korábbi aljak is magasabbak
            stair = []; mxh = -1e18; mnl = b[2]; r = q - 1
            while r >= 1 and pv[r][0] == 'c' and pv[r - 1][0] == 'a':
                h, lo = pv[r], pv[r - 1]
                if h[2] < mxh or lo[2] < mnl: break
                stair.append((h, h[2] - lo[2])); mxh = h[2]; mnl = lo[2]; r -= 2
            if not stair: continue
            # P0 = a lépcső legnagyobb emelkedése utáni csúcs ("a legmagasabb pont, ahonnan emelkedés után esni kezdett")
            a = max(stair, key=lambda x: (x[1], x[0][2]))[0]
            P0, P1 = a[2], b[2]; pole = P0 - P1
            if pole < POLE * A[b[1]]: continue
            steps_piv = [x[0] for x in stair if x[0][1] >= a[1]]
            # ELŐRETEKINTÉS NÉLKÜL (javítva 2026-12-06): a zászló pivotjait sorban vesszük; minden új (megerősített) zászló-alj után
            # csak az addig ismert pivotokból számolunk, és a kitörést a következő pivot megerősítéséig keressük
            cons = []; bo = None
            nxt = pv[q + 1:q + 9]
            for jx, r in enumerate(nxt[1:], start=1):
                if r[2] > P0 or (r[0] == 'a' and r[2] < P1): break
                cons.append(r)
                if r[0] != 'a': continue
                hs_ = [x for x in cons if x[0] == 'c']
                if not hs_: continue
                c = max(hs_, key=lambda x: x[2]); d = r; P2, P3 = c[2], d[2]
                if not (P3 > P1 and (P2 - P1) <= 0.618 * pole): continue
                slope = (P3 - P1) / (d[1] - b[1]); line = lambda i, P1=P1, slope=slope, b1=b[1]: P1 + slope * (i - b1)
                stop_i = nxt[jx + 1][3] if jx + 1 < len(nxt) else n          # a következő pivot megerősítéséig
                for i in range(d[3], min(n, stop_i, d[3] + 3 * (d[1] - b[1]) + 5)):
                    if TOP[i] > P2: break
                    if BOT[i] < line(i): bo = i; break      # kanóccal is kitörés (Zsófi, 2026-12-06)
                if bo is not None: break
            if bo is None: continue
            B = line(bo)
            steps = sorted([(x[1], x[2]) for x in steps_piv], key=lambda z: -z[1])
            tg = [('zászló', P2 - P1), ('csúcs–vonal', P2 - line(c[1]))]
            for k, (_, h) in enumerate(steps): tg.append((f'lépcső {k}' if k < 3 else 'lépcső 3+', h - P1))
            tg[2] = ('stink (legmagasabb)', tg[2][1])
            # mérés
            EVN[0] += 1
            for name, dist in tg:
                if dist <= 0: continue
                tgt = B - dist; inv = P2
                hit = None
                for i in range(bo + 1, min(n, bo + 1 + HOR)):
                    if TOP[i] > inv: hit = 0; break
                    if BOT[i] <= tgt: hit = 1; break
                if hit is None: hit = 0
                # kontroll: véletlen időpont, ugyanaz a %-os távolság (valós térben számolva)
                Bp = B * s; tp = tgt * s; ip = inv * s
                dt = abs(tp / Bp - 1); di = abs(ip / Bp - 1); hc = 0
                j = random.randrange(50, n - HOR - 2); ref = C[j]
                ct = ref * (1 - dt) if s == 1 else ref * (1 + dt); ci = ref * (1 + di) if s == 1 else ref * (1 - di)
                for i in range(j + 1, j + 1 + HOR):
                    if (s == 1 and H[i] > ci) or (s == -1 and L[i] < ci): break
                    if (s == 1 and L[i] <= ct) or (s == -1 and H[i] >= ct): hc = 1; break
                out.append(dict(tf=tf, irany='medve' if s == 1 else 'bika', cel=name, hit=hit, ctrl=hc, dt=dt,
                                ev=EVN[0], t=int(T[bo]), B=Bp, tgt=tp, inv=ip, hor=HOR, ms=ms, felev=int(T[bo] >= T[n // 2])))
    return out

EVN = [0]
R = []
for tf, ms, HOR in ((('15m', 900000, 4 * 24 * 3),) if os.environ.get('TF15') else ()) + (('1h', 3600000, 24 * 7), ('4h', 14400000, 6 * 30), ('1D', 86400000, 90)):
    if ms >= np.median(np.diff(T0)): R += run(tf, ms, HOR)
json.dump(R, open(f'/tmp/celletra_{eszk}.json', 'w'))
from collections import defaultdict
g = defaultdict(list)
for r in R: g[(r['tf'], r['cel'])].append(r)
print(f'{eszk}  zigzag {K} ATR, rúd ≥ {POLE} ATR;  esemény = cél (egy mintából több)')
for k in sorted(g):
    v = g[k]; n = len(v); h = sum(x['hit'] for x in v) / n; c = sum(x['ctrl'] for x in v) / n
    h1 = [x['hit'] for x in v if x['felev'] == 0]; h2 = [x['hit'] for x in v if x['felev'] == 1]
    c1 = [x['ctrl'] for x in v if x['felev'] == 0]; c2 = [x['ctrl'] for x in v if x['felev'] == 1]
    f = lambda z: f'{sum(z)/len(z):4.0%}' if z else '  – '
    print(f"{k[0]:3} {k[1]:20} n={n:3}  teljesül {h:4.0%}  véletlen {c:4.0%}   1.félév {f(h1)}/{f(c1)}  2.félév {f(h2)}/{f(c2)}  medián táv {np.median([x['dt'] for x in v]):.1%}")
