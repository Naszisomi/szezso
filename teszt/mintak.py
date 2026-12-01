# Chartminták felismerése és mérése (1h, 4h, 1D) – a mért elmozdulás (measured move) célárával.
# Használat:  python3 teszt/mintak.py data/h24-hype.json
#
# Felismerés előretekintés nélkül: zigzag-pivotok (k × ATR fordulóval megerősítve) + a futó láb szélsőértéke;
# a minta a kitörő gyertya ZÁRÁSAKOR jön létre. Mindegyik mintát a képeid szerinti geometriával mérjük:
#   belépő = a kitörő gyertya záróára; stop = a minta túloldali utolsó pontja; cél = a minta magassága a kitörési
#   ponttól kivetítve. Kimenet 5m gyertyákon: előbb a cél (siker) vagy a stop (kudarc); ha egyik sem a minta
#   szélességének 3-szorosán belül, a záróáron zár. Eredmény R-ben (1R = a stop távolsága).
# Kontroll: ugyanaz az irány, stop- és céltávolság (ATR-ben) egy véletlen időpontban – ez mutatja, ér-e valamit a minta.
# A medvés (lefelé törő) minták a bikások tükörképei: ugyanaz a kód fut a tükrözött árakon.
import sys, json, math, random, warnings
warnings.filterwarnings("ignore")
import numpy as np, pandas as pd
random.seed(3)
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b5 = np.array(D['b5'], float); T5 = b5[:, 0]; H5 = b5[:, 2]; L5 = b5[:, 3]; C5 = b5[:, 4]; N5 = len(b5)
SPLIT = pd.Timestamp('2025-12-01', tz='UTC').value // 10**6
def agg(ms):
    k = (T5 // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N5]
    return dict(t=T5[st], o=b5[st, 1], h=np.maximum.reduceat(H5, st), l=np.minimum.reduceat(L5, st), c=C5[en - 1], v=np.add.reduceat(b5[:, 5], st), e5=en - 1)
def atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]; tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc)))
    return pd.Series(tr).ewm(alpha=1 / n, adjust=False).mean().values

def detect(h, l, c, v, A, k=2.0):
    """bikás irányú kitörések (a medvés minták a tükrözött sorozaton). Vissza: list of dict(minta, i, stop, cél, szélesség)"""
    n = len(c); out = []; piv = []   # (típus 'H'/'L', index, ár, megerősítés indexe)
    d = 0; ext = h[0]; ei = 0; lo_e = l[0]; li = 0
    used = set()
    vmed = pd.Series(v).rolling(20, 5).median().values
    for i in range(n):
        # zigzag frissítése (a pivot az i. gyertya zárásakor megerősítve)
        if d >= 0:
            if h[i] >= ext: ext, ei = h[i], i
            if ext - l[i] >= k * A[i] and (d == 1 or d == 0): piv.append(('H', ei, ext, i)); d = -1; ext, ei = l[i], i
        if d == -1:
            if l[i] <= ext: ext, ei = l[i], i
            if h[i] - ext >= k * A[i]: piv.append(('L', ei, ext, i)); d = 1; ext, ei = h[i], i
        if len(piv) < 3: continue
        a = A[i]; volx = v[i] >= 1.5 * vmed[i] if not np.isnan(vmed[i]) else False
        P = piv[-6:]
        def emit(name, key, stop, target, width, start):
            if key in used or not (stop < c[i] < target): return
            used.add(key); out.append(dict(minta=name, i=i, stop=stop, cel=target, w=max(width, 3), vol=bool(volx), start=start))
        # ── a futó láb a legutolsó L pivot után felfelé, vagy a legutolsó H után lefelé ──
        tp, ti, tpr, tci = piv[-1]
        if tp == 'L' and len(piv) >= 4:
            # dupla alj / tripla alj / fordított fej-váll: …L1 H1 L2(=utolsó)… és most zárás a nyakvonal (H) fölött
            L2 = piv[-1]; H1 = piv[-2]; L1 = piv[-3]
            hgt = H1[2] - min(L1[2], L2[2])
            if c[i] > H1[2] and c[i - 1] <= H1[2] and hgt >= 2 * a:
                tol = max(0.5 * a, 0.12 * hgt)
                if abs(L1[2] - L2[2]) <= tol:
                    if len(piv) >= 5 and piv[-4][0] == 'H' and piv[-5][0] == 'L' and abs(piv[-5][2] - L1[2]) <= tol and abs(piv[-4][2] - H1[2]) <= tol:
                        emit('tripla alj', ('3', piv[-5][1], L2[1]), min(L1[2], L2[2], piv[-5][2]), H1[2] + hgt, i - piv[-5][1], piv[-5][1])
                    else:
                        emit('dupla alj (W)', ('2', L1[1], L2[1]), min(L1[2], L2[2]), H1[2] + hgt, i - L1[1], L1[1])
                # fordított fej-váll: L0 H0 L1(fej) H1 L2 – a fej mélyebb, a vállak hasonlók, nyakvonal H0–H1
                if len(piv) >= 5:
                    L0, H0 = piv[-5], piv[-4]
                    if L0[0] == 'L' and H0[0] == 'H' and L1[2] < L0[2] and L1[2] < L2[2]:
                        sh = abs(L0[2] - L2[2]); slope = (H1[2] - H0[2]) / max(H1[1] - H0[1], 1); neck = H1[2] + slope * (i - H1[1]); head = neck - L1[2]
                        if sh <= max(0.5 * a, 0.25 * head) and c[i] > neck and c[i - 1] <= H1[2] + slope * (i - 1 - H1[1]) + 1e-12 and head >= 2 * a and min(L0[2], L2[2]) - L1[2] >= 0.3 * a:
                            emit('fordított fej-váll', ('hs', L0[1], L2[1]), L2[2], neck + head, i - L0[1], L0[1])
            # csésze füllel: H0 (bal perem) L1 (csésze alja) H1 (jobb perem) L2 (fül alja), most zárás a peremek fölött
            if len(piv) >= 4:
                H0, Lc, Hr, Lh = piv[-4], piv[-3], piv[-2], piv[-1]
                if H0[0] == 'H':
                    rim = max(H0[2], Hr[2]); depth = rim - Lc[2]; wcup = Hr[1] - H0[1]
                    if depth >= 3 * a and wcup >= 12 and abs(H0[2] - Hr[2]) <= max(a, 0.15 * depth) and 0.2 <= (Lc[1] - H0[1]) / max(wcup, 1) <= 0.8:
                        seg = l[H0[1]:Hr[1] + 1]; round_ok = np.mean(seg <= Lc[2] + 0.3 * depth) >= 0.2      # U alak, nem V
                        hret = (Hr[2] - Lh[2]) / depth; hlen = Lh[1] - Hr[1]
                        if round_ok and 0.1 <= hret <= 0.5 and hlen <= 0.5 * wcup and c[i] > rim and c[i - 1] <= rim:
                            emit('csésze füllel', ('cup', H0[1], Lh[1]), Lh[2], rim + depth, i - H0[1], H0[1])
            # zászló (bikás): erős rúd (≥ 4 ATR legfeljebb 12 gyertya alatt) a H1 csúcsig, majd szűk konszolidáció (L2), kitörés H1 fölé
            Hp, Lf = piv[-2], piv[-1]
            pole_lo = l[max(0, Hp[1] - 12):Hp[1] + 1].min(); pole = Hp[2] - pole_lo
            if pole >= 4 * a and (Hp[2] - Lf[2]) <= 0.5 * pole and (Lf[1] - Hp[1]) <= 25 and c[i] > Hp[2] and c[i - 1] <= Hp[2]:
                emit('bikás zászló', ('flag', Hp[1], Lf[1]), Lf[2], Hp[2] + pole, i - Hp[1] + 12, Hp[1])
        # ── háromszögek, ékek, csatornák: az utolsó 5 megerősített pivot (3 + 2 érintés), egyenesek illesztése ──
        if len(piv) >= 5:
            P5 = piv[-5:]; hs = [p for p in P5 if p[0] == 'H']; ls = [p for p in P5 if p[0] == 'L']
            if len(hs) >= 2 and len(ls) >= 2:
                fit = lambda pts: np.polyfit([p[1] for p in pts], [p[2] for p in pts], 1)
                su, bu = fit(hs); sl, bl = fit(ls)
                dev = max([abs(su * p[1] + bu - p[2]) for p in hs] + [abs(sl * p[1] + bl - p[2]) for p in ls])
                i0 = P5[0][1]; width = i - i0; up_now = su * i + bu; lo_now = sl * i + bl
                hgt0 = (su * i0 + bu) - (sl * i0 + bl)
                if dev <= 0.6 * a and hgt0 >= 2 * a and width >= 10 and up_now > lo_now and c[i] > up_now and c[i - 1] <= su * (i - 1) + bu:
                    flat = lambda s: abs(s * width) < 0.25 * hgt0
                    conv = (up_now - lo_now) < 0.8 * hgt0; par = abs((up_now - lo_now) - hgt0) <= 0.25 * hgt0
                    if flat(su) and sl > 0 and not flat(sl): name = 'emelkedő háromszög (felfelé tör)'
                    elif su < 0 and not flat(su) and flat(sl): name = 'eső háromszög (felfelé tör)'
                    elif su < 0 and sl > 0 and not flat(su) and not flat(sl): name = 'szimmetrikus háromszög (felfelé tör)'
                    elif su < 0 and sl < 0 and conv: name = 'eső ék (felfelé tör)'
                    elif su > 0 and sl > 0 and conv: name = 'emelkedő ék (felfelé tör)'
                    elif flat(su) and flat(sl) and par: name = 'téglalap (felfelé tör)'
                    elif par and su > 0: name = 'emelkedő csatorna (felfelé tör)'
                    elif par and su < 0: name = 'eső csatorna (felfelé tör)'
                    else: name = None
                    if name:
                        stop = max(lo_now, ls[-1][2]) if 'háromszög' in name or 'ék' in name else ls[-1][2]
                        emit(name, ('tri', P5[0][1], P5[-1][1]), min(stop, c[i] - 0.5 * a), c[i] + hgt0, width, i0)
    return out

def mirror_name(n):
    rep = [('dupla alj (W)', 'dupla tető (M)'), ('tripla alj', 'tripla tető'), ('fordított fej-váll', 'fej-váll'), ('csésze füllel', 'fordított csésze füllel'),
           ('bikás zászló', 'medvés zászló'), ('felfelé tör', 'lefelé tör'), ('emelkedő háromszög', 'EH'), ('eső háromszög', 'emelkedő háromszög'), ('EH', 'eső háromszög'),
           ('emelkedő ék', 'EE'), ('eső ék', 'emelkedő ék'), ('EE', 'eső ék'), ('emelkedő csatorna', 'EC'), ('eső csatorna', 'emelkedő csatorna'), ('EC', 'eső csatorna')]
    for a, b in rep: n = n.replace(a, b)
    return n

def outcome(i5, entry, stop, tgt, d, horizon5):
    """5m-en: +R a célnál, −1 a stopnál, különben a horizont végén a záró szerint"""
    r = abs(entry - stop)
    for j in range(i5 + 1, min(N5, i5 + horizon5)):
        if (L5[j] <= stop) if d > 0 else (H5[j] >= stop): return -1.0, 0
        if (H5[j] >= tgt) if d > 0 else (L5[j] <= tgt): return abs(tgt - entry) / r, 1
    j = min(N5 - 1, i5 + horizon5 - 1); return d * (C5[j] - entry) / r, None

rows = []; ctrl = {}
for tf, ms, k in (('1h', 3600000, 2.0), ('4h', 14400000, 2.0), ('1D', 86400000, 1.5)):
    B = agg(ms); A = atr(B['h'], B['l'], B['c']); per5 = ms // 300000
    for d, (h, l, c) in ((1, (B['h'], B['l'], B['c'])), (-1, (-B['l'], -B['h'], -B['c']))):
        for x in detect(h, l, c, B['v'], A, k):
            i = x['i']; name = x['minta'] if d > 0 else mirror_name(x['minta'])
            entry = B['c'][i]; stop = x['stop'] * d; tgt = x['cel'] * d
            i5 = B['e5'][i]; hz = int(min(3 * x['w'], 200) * per5)
            R, hit = outcome(i5, entry, stop, tgt, d, hz)
            # kontroll: véletlen időpont, ugyanaz az irány és a stop/cél távolság ATR-ben
            sa = abs(entry - stop) / A[i]; ta = abs(tgt - entry) / A[i]; Rc = []
            for _ in range(5):
                j = random.randrange(50, len(c) - 1); e2 = B['c'][j]; i52 = B['e5'][j]
                Rc.append(outcome(i52, e2, e2 - d * sa * A[j], e2 + d * ta * A[j], d, hz)[0])
            rows.append(dict(idősík=tf, minta=name, irány='long' if d > 0 else 'short', R=R, cél=hit == 1, stop=hit == 0, kontroll_R=float(np.mean(Rc)),
                             RR=ta / sa, vol=x['vol'], félév=1 if T5[i5] < SPLIT else 2, t=pd.Timestamp(T5[i5], unit='ms').strftime('%Y-%m-%d %H:%M')))
df = pd.DataFrame(rows); df.to_csv('/tmp/mintak.csv', index=False)
g = df.groupby(['idősík', 'minta']).agg(n=('R', 'size'), cél_előbb=('cél', 'mean'), stop_előbb=('stop', 'mean'), átl_R=('R', 'mean'), kontroll_R=('kontroll_R', 'mean'),
        cél_táv_R=('RR', 'median'), R_1félév=('R', lambda s: s[df.loc[s.index, 'félév'] == 1].mean()), R_2félév=('R', lambda s: s[df.loc[s.index, 'félév'] == 2].mean()),
        R_volumennel=('R', lambda s: s[df.loc[s.index, 'vol']].mean())).reset_index()
g['előny_R'] = g['átl_R'] - g['kontroll_R']
g['stabil'] = np.where((g.R_1félév > 0) & (g.R_2félév > 0) & (g['előny_R'] > 0) & (g.n >= 15), '✔', '')
g = g.sort_values(['idősík', 'átl_R'], ascending=[True, False])
pd.set_option('display.width', 250); pd.set_option('display.max_rows', 200)
p = '{:.0%}'.format; r = '{:+.2f}'.format
print(g.to_string(index=False, formatters={'cél_előbb': p, 'stop_előbb': p, 'átl_R': r, 'kontroll_R': r, 'R_1félév': r, 'R_2félév': r, 'R_volumennel': r, 'előny_R': r, 'cél_táv_R': '{:.1f}'.format}))
