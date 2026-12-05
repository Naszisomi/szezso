# Jelzéskombinációk erőssége (2026-12-05, Zsófi: „neked kellene megnézni, hogy melyik jelzéskombinációk a legerősebbek”).
# Minden 1h záráskor ~15 jel (long; a short ugyanez tükörben). Egy kombináció „jelez”, ha minden tagja él (az esemény-jelek a
# legutóbbi WIN órában történtek, az állapot-jelek most igazak). Egy jelzés után 24 óráig ugyanaz a kombináció nem számít újra.
# Kimenet jelzésenként: eléri-e az ár a +TP %-ot 72 órán belül, mennyi idő alatt, és mekkora közben a legnagyobb ellenmozgás
# (MAE) – ez kell a DCA méretezéséhez. Robusztusság: a két év két felében külön is.
# Használat: python3 teszt/kombi.py data/h24-hype.json [TP=0.05]
import sys, json, itertools, numpy as np, pandas as pd
SRC = sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'
try: TP = float(sys.argv[2])
except (IndexError, ValueError): TP = 0.05
HOR, WIN, GAP = 72, 6, 24
def build(D):
    global b5, h1, m15, d1, w1, N, T, C, Hh, Ll, V, g, r1, rD, rW, OBW, OBD, POC
    b5 = np.array(D['b5'], float)
    def agg(ms):
        k = (b5[:, 0] // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(b5)]
        return pd.DataFrame({'t': k[st] * ms, 'o': b5[st, 1], 'h': np.maximum.reduceat(b5[:, 2], st), 'l': np.minimum.reduceat(b5[:, 3], st), 'c': b5[en - 1, 4], 'v': np.add.reduceat(b5[:, 5], st)})
    h1, m15, d1, w1 = agg(3600000), agg(900000), agg(86400000), None
    def rsi(c, n=14):
        d = c.diff().fillna(0); up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean(); dn = (-d).clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
        return 100 - 100 / (1 + up / dn.replace(0, 1e-12))
    def kdjJ(df, n=9):
        lo = df.l.rolling(n).min(); hi = df.h.rolling(n).max(); rsv = 100 * (df.c - lo) / (hi - lo).replace(0, 1e-12)
        K = rsv.ewm(alpha=1 / 3, adjust=False).mean(); Dd = K.ewm(alpha=1 / 3, adjust=False).mean(); return 3 * K - 2 * Dd
    # heti gyertyák (hétfői kezdet)
    wk = ((d1.t // 86400000 + 3) // 7).astype(np.int64)
    w1 = d1.groupby(wk).agg(t=('t', 'first'), o=('o', 'first'), h=('h', 'max'), l=('l', 'min'), c=('c', 'last'), v=('v', 'sum')).reset_index(drop=True)
    N = len(h1); T = h1.t.values; C = h1.c.values; Hh = h1.h.values; Ll = h1.l.values; V = h1.v.values
    # 15m RSI-KDJ, az órán belül bármikor
    m15['r'] = rsi(m15.c); m15['J'] = kdjJ(m15); m15['hr'] = m15.t // 3600000 * 3600000
    g = m15.groupby('hr').agg(rmin=('r', 'min'), Jmin=('J', 'min'), rmax=('r', 'max'), Jmax=('J', 'max'))
    g = g.reindex(T).ffill()
    r1 = rsi(h1.c).values
    # napi / heti RSI (lezárt gyertyák) az órára
    def htf(df, per):
        r = rsi(df.c).values; end = df.t.values + per; idx = np.searchsorted(end, T + 3600000, side='right') - 1
        return np.where(idx >= 0, r[np.clip(idx, 0, None)], np.nan)
    rD, rW = htf(d1, 86400000), htf(w1, 7 * 86400000)
    # order blokkok (egyszerű): az utolsó ellenirányú gyertya egy olyan mozgás előtt, amely 3 gyertyán belül a csúcsa fölött zár
    def obs(df, per):
        out = []  # (érvényes ettől, alsó, felső, irány)
        o, h, l, c, t = df.o.values, df.h.values, df.l.values, df.c.values, df.t.values
        for k in range(len(df) - 3):
            if c[k] < o[k] and c[k + 1:k + 4].max() > h[k]: out.append((t[k + 3] + per, l[k], h[k], 1))
            if c[k] > o[k] and c[k + 1:k + 4].min() < l[k]: out.append((t[k + 3] + per, l[k], h[k], -1))
        return out
    def near_ob(lst, d):
        f = np.zeros(N, bool)
        for (t0, lo, hi, dd) in lst:
            if dd != d: continue
            i0 = np.searchsorted(T, t0)
            for i in range(i0, N):
                if (d > 0 and C[i] < lo) or (d < 0 and C[i] > hi): break       # áttörve – érvénytelen
                if d > 0 and Ll[i] <= hi * 1.02: f[i] = True
                if d < 0 and Hh[i] >= lo * 0.98: f[i] = True
        return f
    OBW, OBD = obs(w1, 7 * 86400000), obs(d1, 86400000)
    # becsült likvidációs térkép: minden óra volumene a 25×/50×/100× pozíciók likvidációs áraira; egy szint akkor „likvidálódik”, ha az ár eléri
    LEV = (25, 50, 100)
    def liqhits(d):
        import heapq
        hit = np.zeros(N); lv = []   # long-likvidáció (d>0): szintek az ár alatt; max-heap
        for i in range(N):
            x = 0.0
            if d > 0:
                while lv and -lv[0][0] >= Ll[i]: p, vol, t0 = heapq.heappop(lv); x += vol if T[i] - t0 < 30 * 86400000 else 0
            else:
                while lv and lv[0][0] <= Hh[i]: p, vol, t0 = heapq.heappop(lv); x += vol if T[i] - t0 < 30 * 86400000 else 0
            hit[i] = x
            for L in LEV:
                p = C[i] * (1 - d / L); heapq.heappush(lv, (-p if d > 0 else p, V[i] / len(LEV), T[i]))
        s = pd.Series(hit); thr = s.rolling(24 * 60, min_periods=24 * 10).quantile(0.9).values
        return (hit > 0) & (hit >= np.nan_to_num(thr, nan=np.inf))
    # leggyakrabban érintett ár (30 nap, 0,5 %-os sávok) – távolság és irány
    def poc_dir():
        out = np.zeros(N)
        for i in range(24 * 30, N, 1):
            lo = Ll[i - 720:i]; hi = Hh[i - 720:i]; P = C[i]; edges = P * (1.005 ** np.arange(-80, 81))
            cnt = ((lo[:, None] <= edges[None, :]) & (hi[:, None] >= edges[None, :])).sum(0); p = edges[cnt.argmax()]
            out[i] = p / P - 1
        return out
    POC = poc_dir()
    def feats(d):
        s = {}
        ev = lambda x: pd.Series(x).rolling(WIN, min_periods=1).max().values.astype(bool)
        s['RSI-KDJ 15m'] = ev(((g.rmin < 30) & (g.Jmin < 15)).values if d > 0 else ((g.rmax > 70) & (g.Jmax > 85)).values)
        s['1h RSI szélső'] = ev(r1 < 30 if d > 0 else r1 > 70)
        s['napi/heti RSI szélső'] = (rD < 30) | (rW < 35) if d > 0 else (rD > 70) | (rW > 65)
        s['heti OB'] = near_ob(OBW, d); s['napi OB'] = near_ob(OBD, d)
        s['likvidációs zóna söpörve'] = ev(liqhits(d))
        pm = pd.Series(Ll).rolling(48).min().shift(1).values if d > 0 else pd.Series(Hh).rolling(48).max().shift(1).values
        s['söprés + visszazárás'] = ev((Ll < pm) & (C > pm) if d > 0 else (Hh > pm) & (C < pm))
        va = pd.Series(V).rolling(48).mean().shift(1).values; rng = np.maximum(Hh - Ll, 1e-9)
        wick = (np.minimum(h1.o.values, C) - Ll) / rng if d > 0 else (Hh - np.maximum(h1.o.values, C)) / rng
        s['volumencsúcs kanóccal'] = ev((V > 3 * va) & (wick > 0.5))
        lo5 = pd.Series(Ll if d > 0 else -Hh).rolling(5).min().values; prv = pd.Series(Ll if d > 0 else -Hh).shift(12).rolling(36).min().values
        rr = r1 if d > 0 else 100 - r1; rprv = pd.Series(rr).shift(12).rolling(36).min().values
        s['RSI-divergencia 1h'] = ev((lo5 < prv) & (rr > rprv + 3))
        hi24 = pd.Series(Hh).rolling(24).max().values; lo24 = pd.Series(Ll).rolling(24).min().values
        mv = (hi24 - C) / hi24 if d > 0 else (C - lo24) / lo24
        s['ellenmozgás ≥15 % / 24 h'] = mv >= 0.15; s['ellenmozgás ≥20 % / 24 h'] = mv >= 0.20
        # korrekciós doboz: a 60 napos csúcs (long) előtti mélytől mért visszahúzás 0,6–0,7 / 0,786-on túl
        H60 = pd.Series(Hh).rolling(1440).max().values; L60 = pd.Series(Ll).rolling(1440).min().values
        r = (H60 - C) / np.maximum(H60 - L60, 1e-9) if d > 0 else (C - L60) / np.maximum(H60 - L60, 1e-9)
        s['korrekciós doboz 0,6–0,7'] = (r >= 0.6) & (r <= 0.7); s['0,786-on túl'] = r >= 0.786
        s['gyakori ár ≥5 % a cél felé'] = POC >= 0.05 if d > 0 else POC <= -0.05
        return s

    return h1, feats(1), feats(-1)

if __name__ == '__main__':
    D = json.load(open(SRC)); h1, FL, FS = build(D)
    def outcome(d):
        # 72 órán belül eléri-e a +TP-t; a MAE az elérésig (vagy a horizont végéig); 1h gyertyán belül pesszimista sorrend
        hit = np.zeros(N, bool); mae = np.zeros(N); hrs = np.full(N, np.nan)
        for i in range(N - HOR):
            e = C[i]; worst = 0.0
            for k in range(i + 1, i + 1 + HOR):
                adv = (e - Ll[k]) / e if d > 0 else (Hh[k] - e) / e; worst = max(worst, adv)
                fav = (Hh[k] - e) / e if d > 0 else (e - Ll[k]) / e
                if fav >= TP: hit[i] = True; hrs[i] = k - i; break
            mae[i] = worst
        return hit, mae, hrs
    MID = T[len(T) // 2]
    res = []
    for d, nm in ((1, 'LONG'), (-1, 'SHORT')):
        F = FL if d > 0 else FS; hit, mae, hrs = outcome(d); names = list(F)
        valid = np.arange(N) < N - HOR; valid[:24 * 60] = False
        base = hit[valid].mean()
        for k in (1, 2, 3):
            for combo in itertools.combinations(names, k):
                m = valid.copy()
                for c in combo: m &= F[c]
                idx = np.flatnonzero(m); keep = []; last = -10 ** 9
                for i in idx:
                    if i - last >= GAP: keep.append(i); last = i
                keep = np.array(keep, int)
                if len(keep) < 8: continue
                h = hit[keep]; a, b_ = keep[T[keep] < MID], keep[T[keep] >= MID]
                res.append(dict(irány=nm, kombináció=' + '.join(combo), tagok=k, n=len(keep), talalat=h.mean(), alap=base,
                                mae_med=np.median(mae[keep]), mae_p90=np.percentile(mae[keep], 90), mae_max=mae[keep].max(),
                                ora_med=np.nanmedian(hrs[keep]), f1=hit[a].mean() if len(a) >= 3 else np.nan, n1=len(a),
                                f2=hit[b_].mean() if len(b_) >= 3 else np.nan, n2=len(b_)))
    R = pd.DataFrame(res)
    R['mindkét fél'] = np.minimum(R.f1.fillna(0), R.f2.fillna(0))
    R.to_csv('/tmp/kombi.csv', index=False)
    pd.set_option('display.width', 250); pd.set_option('display.max_colwidth', 80)
    for nm in ('LONG', 'SHORT'):
        X = R[(R.irány == nm) & (R.n >= 12) & (R.n1 >= 4) & (R.n2 >= 4)].sort_values(['mindkét fél', 'talalat'], ascending=False)
        print(f'\n=== {nm}  (alap: bármikor belépve {100 * X.alap.iloc[0]:.0f} % éri el a +{TP * 100:.0f} %-ot 72 órán belül)')
        print(X.head(25)[['kombináció', 'n', 'talalat', 'f1', 'f2', 'mae_med', 'mae_p90', 'mae_max', 'ora_med']].to_string(index=False, float_format=lambda v: f'{v:.2f}'))
        print('-- egyedül:')
        print(R[(R.irány == nm) & (R.tagok == 1)].sort_values('talalat', ascending=False)[['kombináció', 'n', 'talalat', 'f1', 'f2', 'mae_med', 'mae_p90', 'mae_max']].to_string(index=False, float_format=lambda v: f'{v:.2f}'))
