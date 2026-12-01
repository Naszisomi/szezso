# Mintafelismerő v2 – a mintakönyv (Claude Docs: „Mintakönyv – chartminták felismerése és célárai”) szabályai szerint.
# Használat:  python3 teszt/mintak2.py data/h24-hype.json   → /tmp/mintak2.csv + táblázatok
#
# Minden minta bikás változatát írjuk meg; a medvés inverzek ugyanez a kód a tükrözött (−ár) sorozaton.
# Előretekintés nélkül: ATR-alapú cikcakk-pivotok (megerősítve), a jel a gyertya ZÁRÁSAKOR keletkezik.
# Kimenet 5m gyertyákon, R-ben (1R = a stop távolsága); cél előbb = +R, stop előbb = −1, különben a horizont végén a záró.
# Kontroll: véletlen időpont, ugyanaz az irány, ugyanaz a stop- és céltávolság ATR-ben.
# Tényezők minden kereskedésnél: 3 gyertyás volumendivergencia (egyirányú / ellenirányú / nincs), kitörési volumen,
# nyitott 15m/1h/4h rés a célár közelében (± 0,5 × 1h ATR).
import sys, json, math, random, warnings
import numpy as np, pandas as pd
warnings.filterwarnings('ignore'); random.seed(21)
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b5 = np.array(D['b5'], float); T5, O5, H5, L5, C5, V5 = b5.T; N5 = len(b5)
SPLIT = pd.Timestamp('2025-12-01', tz='UTC').value // 10**6

def agg(ms):
    k = (T5 // ms).astype(np.int64); cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N5]
    return dict(o=O5[st].copy(), h=np.maximum.reduceat(H5, st), l=np.minimum.reduceat(L5, st), c=C5[en - 1].copy(), v=np.add.reduceat(V5, st), e5=en - 1, t=T5[st])
def atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]; tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc)))
    return pd.Series(tr).ewm(alpha=1 / n, adjust=False).mean().values
TFS = {'15m': agg(900000), '1h': agg(3600000), '4h': agg(14400000), '1D': agg(86400000)}
for B in TFS.values(): B['a'] = atr(B['h'], B['l'], B['c'])
# 1h ATR minden 5m-hez (a célár körüli rés-tűréshez és a kontrollhoz)
A1 = TFS['1h']; A5 = np.empty(N5); s1 = np.r_[0, A1['e5'][:-1] + 1]
for j in range(len(s1)): A5[s1[j]:A1['e5'][j] + 1] = A1['a'][j - 1] if j else A1['a'][0]

# ── nyitott rések (a motor „Rések” szabálya: két egymást követő test közti űr; azonos irányú testlánc oldja fel) ──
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
GAPS = []
for tf in ('15m', '1h', '4h'):
    for g in gaps(TFS[tf]): GAPS.append((g[5], g[4] if g[4] is not None else N5, g[1], g[2], tf))
GAPS = np.array([(a, b, lo, hi) for a, b, lo, hi, _ in GAPS], float)
def gap_near(i5, price):
    tol = 0.5 * A5[i5]; m = (GAPS[:, 0] <= i5) & (GAPS[:, 1] > i5) & (GAPS[:, 2] - tol <= price) & (GAPS[:, 3] + tol >= price)
    return bool(m.any())

# ── kimenet ──
def outcome(i5, entry, stop, tgt, d, hz, first=False):
    """first=True: a belépő az i5. 5m gyertyán belül töltött – ha ugyanott a stop is elérhető, óvatosan veszteség"""
    r = abs(entry - stop)
    if r <= 0: return None
    if first and ((L5[i5] <= stop) if d > 0 else (H5[i5] >= stop)): return -1.0
    for j in range(i5 + 1, min(N5, i5 + hz)):
        if (L5[j] <= stop) if d > 0 else (H5[j] >= stop): return -1.0
        if (H5[j] >= tgt) if d > 0 else (L5[j] <= tgt): return abs(tgt - entry) / r
    j = min(N5 - 1, i5 + hz - 1); return d * (C5[j] - entry) / r

# ── felismerés egy (esetleg tükrözött) sorozaton ──
def zig(h, l, A, k):
    """megerősített pivotok: (típus, index, ár, megerősítés indexe)"""
    piv = []; d = 0; ext = h[0]; ei = 0; lo = l[0]; li = 0
    for i in range(len(h)):
        if d >= 0:
            if h[i] >= ext: ext, ei = h[i], i
            if ext - l[i] >= k * A[i]: piv.append(('H', ei, ext, i)); d = -1; ext, ei = l[i], i; continue
        if d <= 0:
            if d == 0 and l[i] <= lo: lo, li = l[i], i
            if d == -1 and l[i] <= ext: ext, ei = l[i], i
            if d == -1 and h[i] - ext >= k * A[i]: piv.append(('L', ei, ext, i)); d = 1; ext, ei = h[i], i
    return piv

def fill5(B, j, price, sgn, kind):
    """a j. (idősík-)gyertyán belül az első 5m, ahol a limit (vétel: ár ≤) vagy stop (vétel: ár ≥) teljesül – tükrözött térben"""
    a0 = int(B['e5'][j - 1]) + 1 if j > 0 else 0; a1 = int(B['e5'][j]) + 1
    lo = L5[a0:a1] if sgn > 0 else -H5[a0:a1]; hi = H5[a0:a1] if sgn > 0 else -L5[a0:a1]
    m = np.flatnonzero(lo <= price) if kind == 'limit' else np.flatnonzero(hi >= price)
    return a0 + int(m[0]) if len(m) else None

def detect(B, sgn, k=2.0):
    """sgn = +1: eredeti; −1: tükrözött (a medvés minták). Vissza: kereskedések listája (bikás logikával, tükrözött árakon)."""
    if sgn > 0: o, h, l, c = B['o'], B['h'], B['l'], B['c']
    else: o, h, l, c = -B['o'], -B['l'], -B['h'], -B['c']
    v = B['v']; A = B['a']; n = len(c); out = []
    piv = zig(h, l, A, k); conf = np.array([p[3] for p in piv]) if piv else np.array([])
    vmed = pd.Series(v).rolling(20, 5).median().values
    used = set()
    def add(name, i, entry, stop, tgt, w, key, kind='kitörés', extra=None):
        if key in used or not (stop < entry < tgt): return
        used.add(key); out.append(dict(minta=name, i=i, entry=entry, stop=stop, cel=tgt, w=max(int(w), 3), belepo=kind, **(extra or {})))
    def limit_fill(i0, i1, price):                  # limit vétel: az első gyertya, amelyik eléri (i0 után, i1-ig)
        for j in range(i0 + 1, min(n, i1)):
            if l[j] <= price: return j
        return None
    p_at = 0
    for i in range(2, n):
        while p_at < len(piv) and piv[p_at][3] <= i: p_at += 1
        P = piv[:p_at]
        if len(P) < 3: continue
        a = A[i]
        # ── 1) dupla / tripla alj, Adam & Eve, fordított fej-váll, csésze: utolsó pivot alj (L), kitörés felfelé ──
        if P[-1][0] == 'L' and len(P) >= 3:
            L2, H1, L1 = P[-1], P[-2], P[-3]
            hgt = H1[2] - min(L1[2], L2[2])
            if c[i] > H1[2] and c[i - 1] <= H1[2] and hgt >= 2 * a:
                tol = max(0.5 * a, 0.12 * hgt)
                tri = len(P) >= 5 and P[-4][0] == 'H' and P[-5][0] == 'L' and abs(P[-5][2] - L1[2]) <= tol and abs(P[-4][2] - H1[2]) <= tol
                if abs(L1[2] - L2[2]) <= tol:
                    def shape(pv):                  # Adam: hegyes (≤ 2 gyertya a mélypont 25 %-os sávjában), Eve: kerek
                        j0, j1 = max(0, pv[1] - 10), min(n, pv[1] + 11); return 'Adam' if np.sum(l[j0:j1] <= pv[2] + 0.25 * hgt) <= 2 else 'Eve'
                    if tri: nm, low0, j0 = 'tripla alj', min(L1[2], L2[2], P[-5][2]), P[-5][1]
                    else: nm, low0, j0 = f'dupla alj – {shape(L1)} & {shape(L2)}', min(L1[2], L2[2]), L1[1]
                    tg = H1[2] + hgt; key = ('2', L1[1], L2[1])
                    add(nm, i, c[i], low0, tg, i - j0, key)
                    j = limit_fill(i, i + max(10, i - j0), H1[2] + 0.1 * a)        # nyakvonal-reteszt
                    if j is not None: add(nm, j, H1[2] + 0.1 * a, low0, tg, i - j0, key + ('r',), 'reteszt', {'fill': 'limit'})
            # fordított fej-váll: L0 H0 L1(fej) H1 L2, nyakvonal H0–H1 (ferde is lehet)
            if len(P) >= 5:
                L0, H0, Lh, H1b, L2b = P[-5], P[-4], P[-3], P[-2], P[-1]
                if L0[0] == 'L' and H0[0] == 'H' and Lh[2] < L0[2] and Lh[2] < L2b[2]:
                    sl = (H1b[2] - H0[2]) / max(H1b[1] - H0[1], 1); neck = lambda j: H1b[2] + sl * (j - H1b[1])
                    head = neck(Lh[1]) - Lh[2]
                    if head >= 2 * a and abs(L0[2] - L2b[2]) <= max(0.5 * a, 0.3 * head) and min(L0[2], L2b[2]) - Lh[2] >= 0.3 * a \
                       and c[i] > neck(i) and c[i - 1] <= neck(i - 1):
                        tg = neck(i) + head; key = ('hs', L0[1], L2b[1]); w = i - L0[1]
                        add('fordított fej-váll', i, c[i], L2b[2], tg, w, key)
                        for j in range(i + 1, min(n, i + max(10, w))):              # nyakvonal-reteszt
                            if l[j] <= neck(j) + 0.1 * a:
                                add('fordított fej-váll', j, neck(j) + 0.1 * a, L2b[2], neck(j) + head, w, key + ('r',), 'reteszt (nyakvonal)', {'fill': 'limit'})
                                break
                            if h[j] >= tg: break
        # ── 2) csésze füllel: H0 (bal perem) Lc (alj) Hr (jobb perem), a fül most alakul (Hr megerősítve) ──
        if P[-1][0] == 'H' and len(P) >= 3:
            Hr, Lc, H0 = P[-1], P[-2], P[-3]
            key = ('cup', H0[1], Hr[1])
            if key not in used and H0[0] == 'H':
                rim = max(H0[2], Hr[2]); depth = Hr[2] - Lc[2]; wcup = Hr[1] - H0[1]
                if depth >= 3 * a and wcup >= 12 and abs(H0[2] - Hr[2]) <= max(a, 0.15 * depth) and 0.2 <= (Lc[1] - H0[1]) / wcup <= 0.8 \
                   and np.mean(l[H0[1]:Hr[1] + 1] <= Lc[2] + 0.3 * depth) >= 0.2:
                    used.add(key)
                    # fül alja: limit a jobb oldal 0,382 / 0,5 / 0,618-as visszahúzódásán; stop a következő Fib alatt; cél (Zsófi): belépő + jobb oldal magassága
                    nxt = {0.382: 0.5, 0.5: 0.618, 0.618: 0.786}
                    for f in (0.382, 0.5, 0.618):
                        lim = Hr[2] - f * depth + 0.1 * a; stp = Hr[2] - nxt[f] * depth - 0.25 * a   # Zsófi: a belépő se a pontos vonalon, hanem előtte
                        j = limit_fill(Hr[3] - 1, Hr[1] + int(0.5 * wcup) + 1, lim)
                        if j is not None:
                            out.append(dict(minta=f'csésze füllel – fül alja {f}', i=j, entry=lim, stop=stp, cel=lim + depth, w=wcup, belepo='fül alja (Fib)', fill='limit'))
                            break
                    # kitörés a perem fölött (a fülön át): klasszikus cél = perem + mélység
                    for j in range(Hr[3], min(n, Hr[1] + int(0.5 * wcup) + 2)):
                        hl = l[Hr[1]:j + 1].min()
                        if (Hr[2] - hl) / depth > 0.618: break
                        if c[j] > rim and c[j - 1] <= rim:
                            out.append(dict(minta='csésze füllel – kitörés', i=j, entry=c[j], stop=hl, cel=rim + depth, w=wcup, belepo='kitörés'))
                            break
        # ── 3) háromszög, ék, csatorna, téglalap, táguló forma: az utolsó 5 megerősített pivot ──
        if len(P) >= 5:
            Q = P[-5:]; hs = [p for p in Q if p[0] == 'H']; ls = [p for p in Q if p[0] == 'L']
            key = ('ln', Q[0][1], Q[-1][1])
            if len(hs) >= 2 and len(ls) >= 2 and key not in used:
                su, bu = np.polyfit([p[1] for p in hs], [p[2] for p in hs], 1); sl, bl = np.polyfit([p[1] for p in ls], [p[2] for p in ls], 1)
                dev = max([abs(su * p[1] + bu - p[2]) for p in hs] + [abs(sl * p[1] + bl - p[2]) for p in ls])
                i0 = Q[0][1]; i1 = Q[-1][1]; W = i1 - i0
                hg0 = (su * i0 + bu) - (sl * i0 + bl); hg1 = (su * i1 + bu) - (sl * i1 + bl)
                if dev <= 0.6 * a and min(hg0, hg1) >= 1.5 * a and W >= 10:
                    flat = lambda s: abs(s * W) < 0.25 * max(hg0, hg1)
                    conv = hg1 < 0.8 * hg0; div = hg1 > 1.25 * hg0; par = not conv and not div
                    if div: name = 'táguló forma (megafon)' if (su > 0 > sl) else ('táguló ék emelkedő' if su > 0 and sl > 0 else ('táguló ék eső' if su < 0 and sl < 0 else 'táguló forma (derékszögű)'))
                    elif conv:
                        if flat(su) and sl > 0: name = 'emelkedő háromszög'
                        elif flat(sl) and su < 0: name = 'eső háromszög'
                        elif su < 0 < sl: name = 'szimmetrikus háromszög'
                        elif su > 0 and sl > 0: name = 'emelkedő ék'
                        elif su < 0 and sl < 0: name = 'eső ék'
                        else: name = None
                    else: name = 'téglalap' if flat(su) and flat(sl) else ('emelkedő csatorna' if su > 0 else 'eső csatorna')
                    if name:
                        used.add(key); hmax = max(hg0, hg1)
                        # a) kitörés felfelé (a lefelé törést a tükrözött futás adja): cél = legszélesebb magasság; stop = az utolsó alj / a túlsó vonal
                        for j in range(i1 + 1, min(n, i1 + 2 * W)):
                            up_j = su * j + bu; lo_j = sl * j + bl
                            if c[j] < lo_j: break                               # lefelé tört (azt a tükör méri)
                            if c[j] > up_j and c[j - 1] <= su * (j - 1) + bu:
                                stp = max(lo_j, ls[-1][2]) if ('háromszög' in name or ' ék' in name) else ls[-1][2]
                                stp = min(stp, c[j] - 0.5 * a)
                                out.append(dict(minta=name + ' – kitörés felfelé', i=j, entry=c[j], stop=stp, cel=c[j] + hmax, w=W, belepo='kitörés'))
                                # reteszt a kitört vonalon
                                for q in range(j + 1, min(n, j + max(10, W))):
                                    if l[q] <= su * q + bu + 0.1 * a:
                                        out.append(dict(minta=name + ' – kitörés felfelé', i=q, entry=su * q + bu + 0.1 * a, stop=stp, cel=su * q + bu + hmax, w=W, belepo='reteszt', fill='limit'))
                                        break
                                    if h[q] >= c[j] + hmax: break
                                break
                        # b) a szélről a mintán belül (csatorna, téglalap, megafon): long az alsó vonalon, cél a felső vonal
                        if par or div:
                            for j in range(i1 + 1, min(n, i1 + W)):
                                lo_j = sl * j + bl; up_j = su * j + bu
                                if c[j] > up_j or c[j] < lo_j - 0.5 * a: break
                                if l[j] <= lo_j + 0.1 * a and c[j - 1] > lo_j + 0.5 * a:
                                    out.append(dict(minta=name + ' – alsó szélről', i=j, entry=lo_j + 0.1 * a, stop=lo_j - 0.75 * a, cel=up_j - 0.1 * a, w=W, belepo='szélről', fill='limit'))
                                    break
        # ── 4) zászló / zászlócska: rúd ≥ 4 ATR ≤ 12 gyertya alatt a Hp csúcsig, szűk konszolidáció (≤ 50 %), kitörés a zászló felső vonalán ──
        if P[-1][0] == 'L' and len(P) >= 2:
            Lf, Hp = P[-1], P[-2]
            j0 = max(0, Hp[1] - 12); pole_lo = l[j0:Hp[1] + 1].min(); pole = Hp[2] - pole_lo; key = ('flag', Hp[1])
            if key not in used and pole >= 4 * a and Hp[2] - Lf[2] <= 0.5 * pole and Lf[1] - Hp[1] <= 3 * (Hp[1] - int(np.argmin(l[j0:Hp[1] + 1])) - j0 + 1) + 6:
                fh = h[Hp[1]:i + 1]; idx = np.arange(Hp[1], i + 1)
                s_, b_ = np.polyfit(idx[:max(2, len(idx))], fh, 1) if len(idx) >= 3 else (0.0, Hp[2])
                line = s_ * i + b_
                if c[i] > max(line, h[Hp[1] + 1:i].max() if i > Hp[1] + 1 else Hp[2]) and c[i - 1] <= max(s_ * (i - 1) + b_, Hp[2]):
                    used.add(key)
                    # Wyckoff-szerű előzmény: a rúd előtt ≥ 30 gyertyás szűk tartomány (≤ 4 ATR) – közelítés, a motor Wyckoff-rétege nélkül
                    pre = slice(max(0, j0 - 30), j0); wy = (j0 >= 30) and (h[pre].max() - l[pre].min() <= 4 * a)
                    nm = 'bikás zászló' if s_ <= 0 else 'bikás zászlócska'
                    out.append(dict(minta=nm, i=i, entry=c[i], stop=Lf[2], cel=c[i] + pole, w=i - j0, belepo='kitörés', wyckoff=bool(wy)))
        # ── 5) gyémánt: H1 < H2 > H3 és L1 > L2 < L3 (táguló, majd szűkülő), kitörés a jobb oldali (szűkülő) felső vonalon ──
        if len(P) >= 6 and P[-1][0] == 'L':
            Q = P[-6:]; hs = [p for p in Q if p[0] == 'H']; ls = [p for p in Q if p[0] == 'L']
            if len(hs) == 3 and len(ls) == 3:
                (h1, h2, h3), (l1, l2, l3) = [p[2] for p in hs], [p[2] for p in ls]
                key = ('dia', Q[0][1])
                if key not in used and h2 > h1 and h2 > h3 and l2 < l1 and l2 < l3 and (h2 - l2) >= 3 * a:
                    s_r = (hs[2][2] - hs[1][2]) / max(hs[2][1] - hs[1][1], 1); line = hs[2][2] + s_r * (i - hs[2][1])
                    if c[i] > line and c[i - 1] <= hs[2][2] + s_r * (i - 1 - hs[2][1]):
                        used.add(key); out.append(dict(minta='gyémánt – kitörés felfelé', i=i, entry=c[i], stop=l3, cel=c[i] + (h2 - l2), w=i - Q[0][1], belepo='kitörés'))
        # ── 6) TBS / Turtle Soup (long; a short a tükörből) ──
        # a) Turtle Soup (Connors–Raschke): új 20 gyertyás mélypont, az előző 20-as mélypont ≥ 4 gyertyával korábbi; belépő vételi stop az előző mélyponton
        if i >= 25:
            prev = l[i - 20:i]; pl = prev.min(); pj = i - 20 + int(np.argmin(prev))
            if l[i] < pl and i - pj >= 4 and ('ts', pj) not in used and i + 1 < n:
                used.add(('ts', pj))
                a0 = int(B['e5'][i - 1]) + 1; a1 = int(B['e5'][i + 1]) + 1
                lo5 = L5[a0:a1] if sgn > 0 else -H5[a0:a1]; hi5 = H5[a0:a1] if sgn > 0 else -L5[a0:a1]
                m1 = np.flatnonzero(lo5 < pl)
                if len(m1):
                    m2 = np.flatnonzero(hi5[m1[0] + 1:] >= pl)
                    if len(m2):
                        f5 = m1[0] + 1 + m2[0]; lo = lo5[:f5].min(); stp = lo - 0.05 * a   # a töltő 5m gyertya alja már nem számít bele (óvatos)
                        out.append(dict(minta='Turtle Soup (20 gyertya)', i=i, entry=pl, stop=stp, cel=pl + 2 * (pl - stp), w=20, belepo='visszatérés', f5=a0 + f5))
        # b) CRT TBS (Model #1): a referenciagyertya (i−2) alját a következő gyertya TESTE söpri (alatta zár), majd egy gyertya az előző gyertya csúcsa fölé és a tartományba zár
        r = i - 2
        if r >= 1:
            crt_h, crt_l = h[r], l[r]
            if c[r + 1] < crt_l and c[i] > h[i - 1] and c[i] > crt_l and c[i] < crt_h:
                out.append(dict(minta='CRT TBS (test söpör)', i=i, entry=c[i], stop=min(l[r + 1], l[i]) - 0.05 * a, cel=crt_h, w=6, belepo='Model #1'))
            elif l[r + 1] < crt_l <= min(o[r + 1], c[r + 1]) and c[i] > h[i - 1] and crt_l < c[i] < crt_h:
                out.append(dict(minta='CRT TWS (csak kanóc söpör)', i=i, entry=c[i], stop=min(l[r + 1], l[i]) - 0.05 * a, cel=crt_h, w=6, belepo='Model #1'))
    return out

def mirror(nm):
    rep = [('fordított fej-váll', 'FEJVALL'), ('dupla alj', 'dupla tető'), ('tripla alj', 'tripla tető'), ('csésze füllel', 'fordított csésze'),
           ('kitörés felfelé', 'kitörés lefelé'), ('alsó szélről', 'felső szélről'), ('bikás zászlócska', 'medvés zászlócska'), ('bikás zászló', 'medvés zászló'),
           ('emelkedő háromszög', 'EH'), ('eső háromszög', 'emelkedő háromszög'), ('EH', 'eső háromszög'), ('emelkedő ék', 'EE'), ('eső ék', 'emelkedő ék'), ('EE', 'eső ék'),
           ('táguló ék emelkedő', 'TEE'), ('táguló ék eső', 'táguló ék emelkedő'), ('TEE', 'táguló ék eső'),
           ('emelkedő csatorna', 'EC'), ('eső csatorna', 'emelkedő csatorna'), ('EC', 'eső csatorna'), ('fül alja', 'fül teteje'), ('FEJVALL', 'fej-váll')]
    for a_, b_ in rep: nm = nm.replace(a_, b_)
    return nm

def vdiv(B, i, d):
    """3 gyertyás volumendivergencia az i. gyertyáig: egyirányú (a kereskedés irányába mutat) / ellenirányú / nincs"""
    if i < 3: return 'nincs'
    l, h, v = B['l'], B['h'], B['v']
    bull = l[i] < l[i - 1] < l[i - 2] and v[i] < v[i - 1] < v[i - 2]
    bear = h[i] > h[i - 1] > h[i - 2] and v[i] < v[i - 1] < v[i - 2]
    if (bull and d > 0) or (bear and d < 0): return 'egyirányú'
    if (bull and d < 0) or (bear and d > 0): return 'ellenirányú'
    return 'nincs'

rows = []
for tf, B in TFS.items():
    per5 = {'15m': 3, '1h': 12, '4h': 48, '1D': 288}[tf]
    vmed = pd.Series(B['v']).rolling(20, 5).median().values
    for sgn in (1, -1):
        for x in detect(B, sgn):
            i = x['i']; d = sgn
            entry, stop, tgt = x['entry'] * sgn, x['stop'] * sgn, x['cel'] * sgn
            i5 = B['e5'][i]; hz = int(min(3 * x['w'], 300) * per5); first = False
            if 'f5' in x: i5 = x['f5']; first = True
            elif x.get('fill'):
                f5 = fill5(B, i, x['entry'], sgn, x['fill'])
                if f5 is None: continue
                i5 = f5; first = True
            name = x['minta'] if sgn > 0 else mirror(x['minta'])
            tgt = tgt - d * 0.1 * A5[i5]                     # Zsófi: a TP soha nem a pontos vonalon, hanem előtte (0,1 × 1h ATR)
            if d * (tgt - entry) <= 0: continue
            R = outcome(i5, entry, stop, tgt, d, hz, first)
            if R is None: continue
            r_part = {f: outcome(i5, entry, stop, entry + f * (tgt - entry), d, hz, first) for f in (0.5, 0.75)}
            a5 = A5[i5]; sa = abs(entry - stop) / a5; ta = abs(tgt - entry) / a5; Rc = []
            for _ in range(5):
                j = random.randrange(300, N5 - 2000); e2 = C5[j]
                rc = outcome(j, e2, e2 - d * sa * A5[j], e2 + d * ta * A5[j], d, hz)
                if rc is not None: Rc.append(rc)
            rows.append(dict(idősík=tf, minta=name, irány='long' if d > 0 else 'short', belépő=x['belepo'], R=R, R_fél_cél=r_part[0.5], R_háromnegyed=r_part[0.75],
                             kontroll_R=float(np.mean(Rc)) if Rc else np.nan, cél_R=ta / sa, voldiv=vdiv(B, i, d), kitörési_vol=bool(B['v'][i] >= 1.5 * vmed[i]) if not np.isnan(vmed[i]) else False,
                             rés_a_célnál=gap_near(i5, tgt), wyckoff=x.get('wyckoff'), félév=1 if T5[i5] < SPLIT else 2,
                             t=pd.Timestamp(T5[i5], unit='ms').strftime('%Y-%m-%d %H:%M'), belépő_ár=round(entry, 3), stop=round(stop, 3), célár=round(tgt, 3)))
df = pd.DataFrame(rows); df.to_csv('/tmp/mintak2.csv', index=False)

def summary(g):
    return pd.Series({'n': len(g), 'cél előbb': (g.R > 0.0).mean(), 'átl R (teljes cél)': g.R.mean(), 'átl R (½ cél)': g.R_fél_cél.mean(), 'átl R (¾ cél)': g.R_háromnegyed.mean(),
                      'kontroll R': g.kontroll_R.mean(), 'R 1. félév': g[g.félév == 1].R.mean(), 'R 2. félév': g[g.félév == 2].R.mean(), 'cél (R)': g.cél_R.median()})
S = df.groupby(['minta', 'idősík', 'belépő']).apply(summary).reset_index()
S['legjobb TP'] = S[['átl R (teljes cél)', 'átl R (½ cél)', 'átl R (¾ cél)']].idxmax(axis=1).str.replace('átl R ', '')
S['legjobb R'] = S[['átl R (teljes cél)', 'átl R (½ cél)', 'átl R (¾ cél)']].max(axis=1)
S['stabil'] = np.where((S['R 1. félév'] > 0) & (S['R 2. félév'] > 0) & (S['legjobb R'] > S['kontroll R'] + 0.1) & (S.n >= 15), '✔', '')
S = S.sort_values('legjobb R', ascending=False)
pd.set_option('display.width', 280); pd.set_option('display.max_rows', 400); pd.set_option('display.max_colwidth', 46)
r2 = '{:+.2f}'.format
fm = {c: r2 for c in S.columns if 'R' in c and c not in ('cél (R)',)}; fm['cél előbb'] = '{:.0%}'.format; fm['cél (R)'] = '{:.1f}'.format
print('A) mintánként, idősíkonként és belépőnként (n ≥ 8)')
print(S[S.n >= 8].to_string(index=False, formatters=fm)); S.to_csv('/tmp/mintak2_osszes.csv', index=False)
print('\nB) volumendivergencia hatása (minden minta együtt, a teljes célra)')
print(df.groupby('voldiv').apply(lambda g: pd.Series({'n': len(g), 'átl R': g.R.mean(), 'kontroll': g.kontroll_R.mean()})).to_string())
print('\nC) nyitott rés a célár közelében (15m/1h/4h)')
print(df.groupby('rés_a_célnál').apply(lambda g: pd.Series({'n': len(g), 'cél előbb': (g.R > 0).mean(), 'átl R': g.R.mean(), 'kontroll': g.kontroll_R.mean()})).to_string())
print('\nD) kitörési volumen ≥ 1,5× medián')
print(df[df.belépő == 'kitörés'].groupby('kitörési_vol').apply(lambda g: pd.Series({'n': len(g), 'átl R': g.R.mean(), 'kontroll': g.kontroll_R.mean()})).to_string())
print('\nE) zászlók: Wyckoff-szerű tartomány a rúd előtt (közelítés)')
fl = df[df.minta.str.contains('zászló')]
print(fl.groupby(['minta', 'wyckoff']).apply(lambda g: pd.Series({'n': len(g), 'átl R': g.R.mean(), 'kontroll': g.kontroll_R.mean()})).to_string())
print('\nF) irány a felfelé mutató formákból (Zsófi: „ha a háromszög felfelé mutat, kiesik belőle az ár”): kitörések száma')
up = df[df.minta.str.contains('emelkedő háromszög|emelkedő ék') & (df.belépő == 'kitörés')]
print(up.groupby(['minta', 'idősík']).size().unstack(fill_value=0).to_string())
