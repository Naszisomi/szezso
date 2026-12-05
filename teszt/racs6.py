# Rácsstratégia v6 – körkörös DCA (2026-12-05, Zsófi): egy jel egy „csoportot” indít, amelynek lábai KÖRBE-KÖRBE a következő
#  rácsszámlára kerülnek (R1 → R2 → R3 → R4 → R1 …), lépcsőzetesen mélyebben és nagyobban. Minden láb külön pozíció a saját
#  számláján, saját céllal (rész-TP, lépcsős pozitív stop – a meridián közelében sűrűbben). Erős ellenmozgásnál a LEGROSSZABB
#  helyen lévő láb megy le (tehermentesítés), a felszabadult számlán hullám-belépők (DCA nélkül) nyílnak, és ha a hullámok
#  nyeresége fedezte a tehermentesítés veszteségét, a leadott mennyiség újra beáll (újra-DCA). Meridiános és ultraerős méretezés,
#  napi tartalék ugyanazon a számlán, stink bid számla (A: +10 %, B: DCA-val, +20 %) nagy elmozdulásnál.
# Méretezés számlánként: a számla összes long lába (a kint lévő limitekkel együtt) a W mélypontig a tőke eqUse részén belül maradjon;
#  P['lev1'] = 1: long esetén a számla long-értéke nem nagyobb a tőkéjénél (így 0 $-nál sem likvidálódhat).
# Egyszerűsítések: nincs finanszírozási díj, nincs tömegelés, a gyertyán belüli sorrend pesszimista.
# Használat: python3 teszt/racs6.py data/h24-hype.json [--start ms] [--set kulcs=érték ...]
import sys, json, numpy as np, pandas as pd
sys.path.insert(0, 'teszt'); import kombi
P = dict(cap=102000.0, share=[0.225] * 4, sbShare=0.10, lev=10.0, mm=0.01, taker=0.0005, maker=0.0002,
         legs=[0.0, 0.15, 0.30, 0.45], ladder=[1.0, 1.5, 2.0, 3.0], baseFrac=0.5, crash=0.60, crashS=1.5, eqUse=0.9, lev1=0,
         tp1=0.05, tp1Share=0.6, tp2=0.15, trail=0.05, trailMer=0.025,
         unload=0.20, unloadWin=24, waveTp=0.05, waveFrac=0.5,
         reserve=0.10, sbA=0.10, sbB=0.20, sbBDca=0.15, sbMove=0.30, sbMoveWin=72, sbExt=1.25, sbSurvL=0.5, sbSurvS=1.5,
         mer=1, merF=[0.75, 1.0, 1.15, 1.3, 1.5, 1.75], ultra=1.5, shorts=1, gap=24, step=0.05)
args = sys.argv[1:]; SRC = args[0]; START = 0
for k, a in enumerate(args):
    if a == '--start': START = int(args[k + 1])
    if a == '--set': key, val = args[k + 1].split('=', 1); P[key] = json.loads(val)
D = json.load(open(SRC)); h1, FL, FS = kombi.build(D)
b5 = np.array(D['b5'], float); T5, H5, L5, C5 = b5[:, 0], b5[:, 2], b5[:, 3], b5[:, 4]
T1 = h1.t.values; H1, L1, C1 = h1.h.values, h1.l.values, h1.c.values
def sig(F, d):
    g = lambda k: F[k]
    if d > 0: return {'L1': g('RSI-KDJ 15m') & g('volumencsúcs kanóccal') & g('0,786-on túl'), 'L2': g('napi/heti RSI szélső') & g('gyakori ár ≥5 % a cél felé'),
                      'L3': g('RSI-KDJ 15m') & g('heti OB') & g('korrekciós doboz 0,6–0,7'), 'L4': g('ellenmozgás ≥15 % / 24 h')}
    return {'S1': g('heti OB') & g('korrekciós doboz 0,6–0,7'), 'S2': g('ellenmozgás ≥20 % / 24 h')}
SL, SS = sig(FL, 1), sig(FS, -1)
H60 = pd.Series(H1).rolling(1440, min_periods=200).max().values; L60 = pd.Series(L1).rolling(1440, min_periods=200).min().values
ATH = pd.Series(H1).cummax().values; ATL = pd.Series(L1).cummin().values
def merMul(d, E, k):
    F = P['merF']
    def one(H, L):
        if not (H > L): return 1.0
        r = (H - E) / (H - L) if d > 0 else (E - L) / (H - L)
        return F[5] if r >= 0.886 else F[4] if r >= 0.786 else F[3] if r >= 0.618 else F[2] if r >= 0.5 else F[1] if r >= 0.382 else F[0]
    return 1.0 if np.isnan(H60[k]) else one(ATH[k], ATL[k]) * one(H60[k], L60[k])
ACC = ['R1', 'R2', 'R3', 'R4']
cap0 = {a: P['cap'] * s for a, s in zip(ACC, P['share'])}; cap0['SB'] = P['cap'] * P['sbShare']
real = {a: 0.0 for a in cap0}; resv = {a: 0.0 for a in cap0}; dayReal = {a: 0.0 for a in cap0}
legs = []; liqs = []; unloads = []; minEq = {a: (1.0, 0) for a in cap0}; groups = []
class L:
    def __init__(s, **k):
        s.__dict__.update(k); s.qty = 0.0; s.cost = 0.0; s.open = True; s.tp1Done = False; s.be = None; s.realized = 0.0; s.fees = 0.0; s.filled = False
    @property
    def avg(s): return s.cost / s.qty if s.qty > 0 else s.px
def fee(a, x, rate): real[a] -= x * rate; return x * rate
def fill(l, q, px, rate):
    if q <= 0: return
    l.fees += fee(l.acc, q * px, rate); l.cost += q * px; l.qty += q; l.filled = True
def close(l, q, px, rate, why):
    q = min(q, l.qty)
    if q <= 0: return 0.0
    avg = l.avg; pnl = l.d * (px - avg) * q; real[l.acc] += pnl; dayReal[l.acc] += pnl; f = fee(l.acc, q * px, rate); l.fees += f; l.realized += pnl
    l.cost -= avg * q; l.qty -= q
    if l.qty <= 1e-9: l.qty = 0; l.cost = 0; l.open = False; l.why = why
    if l.grp is not None and l.kind in ('láb', 'hullám') and pnl - f > 0: l.grp['wp'] += pnl - f
    return pnl - f
def eqAt(a, pxf):
    e = cap0[a] + real[a]
    for l in legs:
        if l.open and l.acc == a and l.qty > 0: e += l.d * (pxf(l) - l.avg) * l.qty
    return e
def room(a, d, E, W):
    # mennyit bír még a számla: a már nyitott és a kint lévő (még nem töltött) azonos irányú lábak vesztesége a W áron + az új láb
    e = cap0[a] + real[a] - resv[a]; used = 0.0
    for l in legs:
        if l.open and l.acc == a and l.d == d:
            q = l.qty if l.filled else l.plan; p = l.avg if l.filled else l.px; used += max(0.0, d * (p - W)) * q
    per = abs(E - W)
    qmax = max(0.0, (P['eqUse'] * e - used) / per) if per > 0 else 0.0
    if P['lev1'] and d > 0:   # long: a számla long-értéke ≤ tőke → 0 $-nál sem likvidálódhat
        val = sum((l.qty * l.avg if l.filled else l.plan * l.px) for l in legs if l.open and l.acc == a and l.d > 0)
        qmax = min(qmax, max(0.0, (e - val) / E))
    lev = sum((l.qty * l.avg if l.filled else l.plan * l.px) for l in legs if l.open and l.acc == a)
    return min(qmax, max(0.0, (P['lev'] * e - lev) / E))
ptr = 0; lastSig = {}; curDay = None
def nextAcc():
    global ptr
    a = ACC[ptr % 4]; ptr += 1; return a
for i in range(len(b5)):
    t = T5[i]
    if t < START: continue
    day = int(t // 86400000)
    if curDay is None: curDay = day
    if day != curDay:
        for a in dayReal:
            if dayReal[a] > 0: resv[a] += P['reserve'] * dayReal[a]
            dayReal[a] = 0.0
        curDay = day
    k1 = np.searchsorted(T1, t - 3600000, side='right') - 1
    # 1) limitek, célok, pozitív stopok
    for l in [x for x in legs if x.open]:
        d = l.d; adv = L5[i] if d > 0 else H5[i]; fav = H5[i] if d > 0 else L5[i]
        if not l.filled:
            if (d > 0 and adv <= l.px) or (d < 0 and adv >= l.px):
                q = min(l.plan, room(l.acc, d, l.px, l.W) + l.plan) if True else l.plan; fill(l, q, l.px, P['maker'])
            continue
        avg = l.avg
        if l.kind == 'láb':
            if not l.tp1Done and d * (fav - avg) / avg >= P['tp1']:
                close(l, l.qty * P['tp1Share'], avg * (1 + d * P['tp1']), P['maker'], 'rész-TP'); l.tp1Done = True; l.be = avg * (1 + d * 0.003)
            if l.open and l.tp1Done and d * (fav - avg) / avg >= P['tp2']: close(l, l.qty, avg * (1 + d * P['tp2']), P['maker'], 'TP2')
            if l.open and l.be is not None:
                mid = (H60[k1] + L60[k1]) / 2 if k1 >= 0 and not np.isnan(H60[k1]) else None
                st = P['trailMer'] if mid and abs(fav - mid) / mid < 0.03 else P['trail']
                while d * (fav - l.be) / l.be >= 2 * st: l.be *= (1 + d * st)
                if (d > 0 and adv <= l.be) or (d < 0 and adv >= l.be): close(l, l.qty, l.be, P['taker'], 'pozitív stop')
        else:
            tp = {'hullám': P['waveTp'], 'stink A': P['sbA'], 'stink B': P['sbB']}[l.kind]
            if d * (fav - avg) / avg >= tp: close(l, l.qty, avg * (1 + d * tp), P['maker'], l.kind + ' TP')
    # 2) likvidáció és legkisebb tőke
    for a in cap0:
        mine = [l for l in legs if l.open and l.acc == a and l.qty > 0]
        if not mine: continue
        e = eqAt(a, lambda l: L5[i] if l.d > 0 else H5[i]); e0 = cap0[a] + real[a]
        if e0 > 0 and e / e0 < minEq[a][0]: minEq[a] = (e / e0, t)
        if e <= sum(P['mm'] * l.qty * C5[i] for l in mine):
            for l in mine: close(l, l.qty, L5[i] if l.d > 0 else H5[i], P['taker'], 'LIKVIDÁLVA')
            for l in legs:
                if l.acc == a and l.open and not l.filled: l.open = False
            liqs.append((t, a))
    if (t + 300000) % 3600000 != 0: continue
    k = np.searchsorted(T1, t - 3300000)
    if k >= len(T1) or T1[k] != t - 3300000: continue
    px = C1[k]
    for l in legs:   # ki nem töltött stink bid limitek 7 nap után lejárnak
        if l.open and not l.filled and l.kind.startswith('stink') and t - l.t0 > 7 * 86400000: l.open = False
    # 3) tehermentesítés: erős ellenmozgás → a csoport LEGROSSZABB helyen lévő lába le; újra-DCA a hullámnyereségből
    for G in [g for g in groups if g['open']]:
        d = G['d']; w = max(0, k - P['unloadWin'] + 1)
        ext = H1[w:k + 1].max() if d > 0 else L1[w:k + 1].min(); mv = (ext - px) / ext if d > 0 else (px - ext) / ext
        filled = [l for l in legs if l.open and l.grp is G and l.kind == 'láb' and l.filled and l.qty > 0]
        if not filled and not any(l.open and l.grp is G and l.kind == 'láb' for l in legs): G['open'] = False; continue
        if mv >= P['unload'] and filled and (t - G['lastUnload']) > 24 * 3600000:
            worst = max(filled, key=lambda l: d * (l.avg - px))
            if d * (worst.avg - px) > 0:
                q = worst.qty; g = close(worst, q, px, P['taker'], 'tehermentesítés (legrosszabb láb)'); G['lastUnload'] = t
                G['uLoss'] += -g; G['uQty'].append((worst.acc, q)); unloads.append((t, worst.acc, round(-g)))
                # hullám-belépő a felszabadult számlán, DCA nélkül
                h = L(acc=worst.acc, d=d, kind='hullám', grp=G, px=px, plan=q * P['waveFrac'], W=0, t0=t); legs.append(h); fill(h, h.plan, px, P['taker'])
        if G['uQty'] and G['wp'] >= G['uLoss'] > 0:
            acc, q = G['uQty'].pop(0); G['uLoss'] = 0.0; G['wp'] = 0.0
            r = L(acc=acc, d=d, kind='láb', grp=G, px=px, plan=q, W=G['W'], t0=t); legs.append(r); fill(r, min(q, room(acc, d, px, G['W'])), px, P['taker'])
    # 4) új csoportok erős jelre: a lábak körkörösen a következő számlákra, lépcsőzetesen mélyebben és nagyobban
    for d, S in ((1, SL), (-1, SS)):
        if d < 0 and not P['shorts']: continue
        names = [n for n, f in S.items() if f[k]]
        if not names or lastSig.get(d, -99) > k - P['gap']: continue
        live = [g for g in groups if g['open'] and g['d'] == d]
        if live and d * (live[-1]['E'] - px) / live[-1]['E'] < P['step']: continue
        lastSig[d] = k
        W = px * (1 - P['crash']) if d > 0 else px * (1 + P['crashS']); W = max(W, 0.0)
        mm = merMul(d, px, k) if P['mer'] else 1.0; ult = P['ultra'] if len(names) >= 2 else 1.0
        G = dict(d=d, E=px, W=W, open=True, wp=0.0, uLoss=0.0, uQty=[], lastUnload=-1e18, sig='+'.join(names)); groups.append(G)
        for j, dep in enumerate(P['legs']):
            a = nextAcc(); Ej = px * (1 - d * dep)
            q = room(a, d, Ej, W) * min(1.0, P['baseFrac'] * P['ladder'][min(j, len(P['ladder']) - 1)] * mm * ult)
            if q <= 0: continue
            l = L(acc=a, d=d, kind='láb', grp=G, px=Ej, plan=q, W=W, t0=t); legs.append(l)
            if j == 0: fill(l, q, px, P['taker'])
    # 5) stink bid számla nagy elmozdulásnál
    if not any(l.open and l.acc == 'SB' for l in legs) and k > P['sbMoveWin'] and not np.isnan(H60[k]):
        w = k - P['sbMoveWin']
        for d in (1, -1):
            if d < 0 and not P['shorts']: continue
            ext = H1[w:k + 1].max() if d > 0 else L1[w:k + 1].min(); mv = (ext - px) / ext if d > 0 else (px - ext) / ext
            if mv < P['sbMove']: continue
            e = cap0['SB'] + real['SB']; Rg = H60[k] - L60[k]
            lvl = H60[k] - P['sbExt'] * Rg if d > 0 else L60[k] + P['sbExt'] * Rg
            if d > 0 and (lvl <= 0 or lvl >= px): lvl = px * 0.85
            if d < 0 and lvl <= px: lvl = px * 1.15
            Wa = lvl * (1 - P['sbSurvL']) if d > 0 else lvl * (1 + P['sbSurvS'])
            legs.append(L(acc='SB', d=d, kind='stink A', grp=None, px=lvl, plan=0.25 * P['eqUse'] * e / abs(lvl - Wa), W=Wa, t0=t))
            Ed = px * (1 - d * P['sbBDca']); Wb = Ed * (1 - P['sbSurvL']) if d > 0 else Ed * (1 + P['sbSurvS'])
            qb = 0.25 * P['eqUse'] * e / (abs(px - Wb) + abs(Ed - Wb))
            b0 = L(acc='SB', d=d, kind='stink B', grp=None, px=px, plan=qb, W=Wb, t0=t); legs.append(b0); fill(b0, qb, px, P['taker'])
            legs.append(L(acc='SB', d=d, kind='stink B', grp=None, px=Ed, plan=qb, W=Wb, t0=t)); break
last = C5[-1]; net = sum(real.values()) + sum(l.d * (last - l.avg) * l.qty for l in legs if l.open and l.qty > 0)
by = {}
for l in legs:
    if not l.filled: continue
    key = l.kind if l.kind != 'láb' else 'láb ' + (l.grp['sig'] if l.grp else '')
    pnl = l.realized - l.fees + (l.d * (last - l.avg) * l.qty if l.open and l.qty > 0 else 0)
    g = by.setdefault(key, [0, 0.0, 0]); g[0] += 1; g[1] += pnl; g[2] += int(pnl < 0)
iso = lambda t: pd.Timestamp(int(t), unit='ms').strftime('%Y-%m-%d')
print(json.dumps(dict(net=int(round(net)), liqs=[(iso(t), a) for t, a in liqs], unloads=len(unloads), groups=len(groups),
      minEq={a: (int(round(100 * v[0])), iso(v[1]) if v[1] else '') for a, v in minEq.items()}, reserve=int(round(sum(resv.values()))),
      types={k_: dict(n=v[0], net=int(round(v[1])), vesztes=v[2]) for k_, v in sorted(by.items())},
      open=sum(1 for l in legs if l.open and l.qty > 0)), ensure_ascii=False))
