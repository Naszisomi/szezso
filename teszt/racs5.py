# Rácsstratégia v5 – prototípus-szimulátor (2026-12-05, Zsófi „szezso – rácsstratégia (terv)” dokumentuma alapján).
# Négy rácsszámla (lépcsők) + egy stink bid számla, erős belépő-kombinációk (teszt/kombi.py jelei), körönként egy tág DCA-láb,
# hullámkiszállás (rész-TP), tehermentesítés 50 %-kal erős ellenmozgásnál, a beragadt rész újra-DCA-ja a hullámok nyereségéből,
# napi tartalék (ugyanazon a számlán), stink bid A (+10 %) és B (DCA-val, +20 %) taktika nagy elmozdulásnál.
# Egyszerűsítések (az első változatban): nincs finanszírozási díj, nincs tömegelés, a gyertyán belüli sorrend pesszimista,
#  a jelek a lezárt 1h gyertyán, a megbízások a következő 5m gyertyáktól.
# Használat: python3 teszt/racs5.py data/h24-hype.json [--start ms] [--json kimenet.json] [--set kulcs=érték ...]
import sys, json, math, numpy as np, pandas as pd
sys.path.insert(0, 'teszt'); import kombi
P = dict(cap=102000.0, share=[0.225, 0.225, 0.225, 0.225], sbShare=0.10, lev=10.0, mm=0.01, taker=0.0005, maker=0.0002,
         ladder=[1.0, 1.5, 2.0, 3.0], baseFrac=0.25, step=0.05, dca=0.25, crash=0.60, eqUse=0.9,
         tp1=0.05, tp1Share=0.6, tp2=0.15, unload=0.20, unloadWin=24, unloadShare=0.5, waveTp=0.05, waveFrac=0.5,
         reserve=0.10, sbA=0.10, sbB=0.20, sbBDca=0.15, sbMove=0.30, sbMoveWin=72, sbExt=1.25, shorts=1, sbSurvL=0.5, sbSurvS=1.5, crashS=1.5, mer=1, merF=[0.75, 1.0, 1.15, 1.3, 1.5, 1.75], ultra=1.5, trail=0.05, trailMer=0.03)
args = sys.argv[1:]; SRC = args[0]; START = 0; OUT = None
for k, a in enumerate(args):
    if a == '--start': START = int(args[k + 1])
    if a == '--json': OUT = args[k + 1]
    if a == '--set': key, val = args[k + 1].split('='); P[key] = json.loads(val)
D = json.load(open(SRC)); h1, FL, FS = kombi.build(D)
b5 = np.array(D['b5'], float); T5, O5, H5, L5, C5 = b5[:, 0], b5[:, 1], b5[:, 2], b5[:, 3], b5[:, 4]
T1 = h1.t.values; H1, L1, C1 = h1.h.values, h1.l.values, h1.c.values
# erős belépők (a kombi.py mérése alapján; a kombinációk ugyanerről az adatról vannak kiválasztva → a valós adaton túl szép lesz)
def sig(F, d):
    g = lambda k: F[k]
    if d > 0:
        S = {'L1 RSI-KDJ + volumencsúcs + 0,786': g('RSI-KDJ 15m') & g('volumencsúcs kanóccal') & g('0,786-on túl'),
             'L2 napi/heti RSI + gyakori ár': g('napi/heti RSI szélső') & g('gyakori ár ≥5 % a cél felé'),
             'L3 RSI-KDJ + heti OB + korr. doboz': g('RSI-KDJ 15m') & g('heti OB') & g('korrekciós doboz 0,6–0,7'),
             'L4 gyors esés (≥15 % / 24 h)': g('ellenmozgás ≥15 % / 24 h')}
    else:
        S = {'S1 heti OB + korr. doboz': g('heti OB') & g('korrekciós doboz 0,6–0,7'),
             'S2 nagy emelkedés (≥20 % / 24 h)': g('ellenmozgás ≥20 % / 24 h')}
    return S
SL, SS = sig(FL, 1), sig(FS, -1)
# 60 napos tartomány (1h) – a stink bid szélső szintjéhez
H60 = pd.Series(H1).rolling(1440, min_periods=200).max().values; L60 = pd.Series(L1).rolling(1440, min_periods=200).min().values
ATH = pd.Series(H1).cummax().values; ATL = pd.Series(L1).cummin().values
def merMul(d, E, k):
    # meridián / fib: a kör irányába mért mélység a teljes (ATH–ATL) és a 60 napos tartományban; lejjebb nagyobb long, kisebb short (és fordítva)
    F = P['merF']
    def one(H, L):
        if not (H > L): return 1.0
        r = (H - E) / (H - L) if d > 0 else (E - L) / (H - L)
        return F[5] if r >= 0.886 else F[4] if r >= 0.786 else F[3] if r >= 0.618 else F[2] if r >= 0.5 else F[1] if r >= 0.382 else F[0]
    return one(ATH[k], ATL[k]) * one(H60[k], L60[k]) if not np.isnan(H60[k]) else 1.0
ACC = ['R1', 'R2', 'R3', 'R4']
cap0 = {a: P['cap'] * s for a, s in zip(ACC, P['share'])}; cap0['SB'] = P['cap'] * P['sbShare']
real = {a: 0.0 for a in cap0}; resv = {a: 0.0 for a in cap0}; dayReal = {a: 0.0 for a in cap0}
rounds = []; closed = []; liqs = []; unloads = []; minEq = {a: (1.0, 0) for a in cap0}; log = []
class R:  # egy kör
    def __init__(s, **k): s.__dict__.update(k); s.qty = 0.0; s.cost = 0.0; s.open = True; s.legs = []; s.tp1Done = False; s.be = None; s.wp = 0.0; s.unloadLoss = 0.0; s.unloadQty = 0.0; s.reDone = False; s.realized = 0.0; s.fees = 0.0
    @property
    def avg(s): return s.cost / s.qty if s.qty > 0 else None
def fee(a, x, rate): real[a] -= x * rate; return x * rate
def fill(r, q, px, rate, why, t):
    if q <= 0: return
    f = fee(r.acc, q * px, rate); r.fees += f; r.cost += q * px; r.qty += q; r.legs.append((t, px, q, why))
def close(r, q, px, rate, why, t):
    q = min(q, r.qty)
    if q <= 0: return 0.0
    avg = r.avg; pnl = r.d * (px - avg) * q; real[r.acc] += pnl; dayReal[r.acc] += pnl; f = fee(r.acc, q * px, rate); r.fees += f; r.realized += pnl
    r.cost -= avg * q; r.qty -= q
    if r.qty <= 1e-9: r.qty = 0; r.cost = 0; r.open = False; r.closeT = t; r.why = why; closed.append(r)
    return pnl - f
def eq(a, px, worst=None):
    e = cap0[a] + real[a]
    for r in rounds:
        if r.open and r.acc == a and r.qty > 0: p = worst(r) if worst else px; e += r.d * (p - r.avg) * r.qty
    return e
def free(a): return not any(r.open and r.acc == a and r.kind == 'rács' for r in rounds)
def sizeQty(a, d, E, mult, k=None, nsig=1):
    # a számla (tartalék nélküli) tőkéjéből: a kör (belépő + egy DCA-láb, egyenlő mennyiséggel) a belépőtől −crash (short: +crash)
    #  mozgást a tőke eqUse-részén belül túlélje; ennek baseFrac × lépcsőszorzója a tényleges méret; 10× tőkeáttétel a felső határ
    e = cap0[a] + real[a] - resv[a]; W = E * (1 - P['crash']) if d > 0 else E * (1 + P['crashS']); Ed = E * (1 - d * P['dca'])
    per = abs(E - W) + abs(Ed - W); qmax = P['eqUse'] * e / per if per > 0 else 0
    f = P['baseFrac'] * mult
    if P['mer'] and k is not None: f *= merMul(d, E, k)
    if nsig >= 2: f *= P['ultra']                       # ultra erős jel: egyszerre több erős kombináció
    q = min(qmax * min(1.0, f), P['lev'] * e / (2 * E)); return max(0.0, q)
i1 = 0; lastSig = {}; curDay = None
for i in range(len(b5)):
    t = T5[i]
    if t < START: continue
    # napi tartalék: az előző nap realizált nyereségének P['reserve'] része félre (ugyanazon a számlán)
    day = int(t // 86400000)
    if curDay is None: curDay = day
    if day != curDay:
        for a in dayReal:
            if dayReal[a] > 0: resv[a] += P['reserve'] * dayReal[a]
            dayReal[a] = 0.0
        curDay = day
    k1 = np.searchsorted(T1, t - 3600000, side='right') - 1
    # 1) a kint lévő limitek és célok ezen az 5m gyertyán
    for r in [x for x in rounds if x.open]:
        d = r.d; adv = L5[i] if d > 0 else H5[i]; fav = H5[i] if d > 0 else L5[i]
        for lg in r.pend[:]:   # függő lábak (DCA, stink bid limit, újra-DCA)
            if (d > 0 and adv <= lg[0]) or (d < 0 and adv >= lg[0]): fill(r, lg[1], lg[0], P['maker'], lg[2], t); r.pend.remove(lg)
        if r.qty <= 0: continue
        avg = r.avg
        if r.kind == 'rács':
            if not r.tp1Done and d * (fav - avg) / avg >= P['tp1']:
                px = avg * (1 + d * P['tp1']); r.wp += close(r, r.qty * P['tp1Share'], px, P['maker'], 'rész-TP', t); r.tp1Done = True; r.be = avg * (1 + d * 0.003); r.pend = []
            if r.open and r.tp1Done and d * (fav - avg) / avg >= P['tp2']: close(r, r.qty, avg * (1 + d * P['tp2']), P['maker'], 'TP2', t)
            if r.open and r.tp1Done and r.be is not None:
                mid = (H60[min(k1, len(H60) - 1)] + L60[min(k1, len(L60) - 1)]) / 2 if k1 >= 0 else None
                st = P['trailMer'] if mid and abs(fav - mid) / mid < 0.03 else P['trail']
                while d * (fav - r.be) / r.be >= 2 * st: r.be = r.be * (1 + d * st)   # a stop egy lépcsővel feljebb (több pozitív SL)
            elif r.open and r.be and ((d > 0 and adv <= r.be) or (d < 0 and adv >= r.be)): close(r, r.qty, r.be, P['taker'], 'nullszaldó+', t)
        else:
            tp = {'hullám': P['waveTp'], 'stink A': P['sbA'], 'stink B': P['sbB']}[r.kind]
            if d * (fav - avg) / avg >= tp:
                g = close(r, r.qty, avg * (1 + d * tp), P['maker'], r.kind + ' TP', t)
                if r.kind == 'hullám' and r.parent is not None: r.parent.wp += g
    # 2) likvidáció / legkisebb tőke (a gyertya legrosszabb árán)
    for a in cap0:
        mine = [r for r in rounds if r.open and r.acc == a and r.qty > 0]
        if not mine: continue
        e = eq(a, None, lambda r: L5[i] if r.d > 0 else H5[i]); e0 = cap0[a] + real[a]
        if e0 > 0 and e / e0 < minEq[a][0]: minEq[a] = (e / e0, t)
        mmr = sum(P['mm'] * r.qty * C5[i] for r in mine)
        if e <= mmr:
            for r in mine: close(r, r.qty, L5[i] if r.d > 0 else H5[i], P['taker'], 'LIKVIDÁLVA', t)
            for r in rounds:
                if r.acc == a: r.pend = []
            liqs.append((t, a))
    # 3) 1h zárás: jelek, tehermentesítés, újra-DCA, új körök
    if (t + 300000) % 3600000 != 0: continue
    k = np.searchsorted(T1, t - 3300000)
    if k >= len(T1) or T1[k] != t - 3300000: continue
    px = C1[k]
    for r in rounds:   # ki nem töltött stink bid / üres körök lejárnak 7 nap után
        if r.open and r.qty <= 0 and t - r.t0 > 7 * 86400000: r.open = False; r.pend = []
    for r in [x for x in rounds if x.open and x.kind == 'rács' and x.qty > 0]:
        d = r.d; w = max(0, k - P['unloadWin'] + 1)
        ext = H1[w:k + 1].max() if d > 0 else L1[w:k + 1].min(); mv = (ext - px) / ext if d > 0 else (px - ext) / ext
        # tehermentesítés: erős ellenmozgás (≥ unload egy napon belül) → a kör fele le, a DCA-láb törölve
        if not r.unloaded and mv >= P['unload'] and d * (px - r.avg) < 0:
            q = r.qty * P['unloadShare']; g = close(r, q, px, P['taker'], 'tehermentesítés', t); r.unloaded = True; r.unloadLoss = -g; r.unloadQty = q; r.pend = []
            unloads.append((t, r.acc, round(-g)))
        # újra-DCA: ha a hullámok nyeresége fedezte a tehermentesítés veszteségét, a leadott mennyiség visszaveszünk (ha az ár jobb)
        if r.open and r.unloaded and not r.reDone and r.wp >= r.unloadLoss and d * (r.avg - px) > 0:
            fill(r, r.unloadQty, px, P['taker'], 'újra-DCA a hullámnyereségből', t); r.reDone = True
    for d, S in ((1, SL), (-1, SS)):
        if d < 0 and not P['shorts']: continue
        names = [n for n, f in S.items() if f[k]]
        if not names: continue
        if lastSig.get(d, -99) > k - 24: continue      # egy jel után 24 óráig ugyanabba az irányba nem nyit új kört
        lastSig[d] = k
        # hullám-belépő: a tehermentesített körök számláján, DCA nélkül
        for r in [x for x in rounds if x.open and x.kind == 'rács' and x.d == d and x.unloaded]:
            if not any(y.open and y.kind == 'hullám' and y.parent is r for y in rounds):
                h = R(acc=r.acc, d=d, kind='hullám', parent=r, pend=[], unloaded=False, sig=names[0], t0=t); rounds.append(h)
                fill(h, r.unloadQty * P['waveFrac'], px, P['taker'], 'hullám-belépő', t)
        # rács-lépcső: a következő szabad számla, ha az ár a legutóbbi azonos irányú kör belépőjénél legalább step-pel jobb
        live = [x for x in rounds if x.open and x.kind == 'rács' and x.d == d]
        if live and d * (live[-1].legs[0][1] - px) / live[-1].legs[0][1] < P['step']: continue
        acc = next((a for a in ACC if free(a)), None)
        if acc is None: continue
        mult = P['ladder'][min(len(live), len(P['ladder']) - 1)]; q = sizeQty(acc, d, px, mult, k, len(names))
        if q <= 0: continue
        r = R(acc=acc, d=d, kind='rács', parent=None, pend=[], unloaded=False, sig=names[0], t0=t); rounds.append(r)
        fill(r, q, px, P['taker'], 'belépő: ' + ', '.join(names), t)
        r.pend.append((px * (1 - d * P['dca']), q, 'DCA'))
    # stink bid számla: nagy elmozdulás (≥ sbMove sbMoveWin órán belül) → A: szélső limit (1,25-ös kiterjesztés), B: swing DCA-val
    if not any(r.open and r.acc == 'SB' for r in rounds) and k > P['sbMoveWin'] and not np.isnan(H60[k]):
        w = k - P['sbMoveWin']
        for d in (1, -1):
            if d < 0 and not P['shorts']: continue
            ext = H1[w:k + 1].max() if d > 0 else L1[w:k + 1].min(); mv = (ext - px) / ext if d > 0 else (px - ext) / ext
            if mv < P['sbMove']: continue
            e = cap0['SB'] + real['SB']; Rg = H60[k] - L60[k]
            lvl = H60[k] - P['sbExt'] * Rg if d > 0 else L60[k] + P['sbExt'] * Rg
            if d > 0 and (lvl <= 0 or lvl >= px): lvl = px * 0.85
            if d < 0 and lvl <= px: lvl = px * 1.15
            W = lvl * (1 - P['sbSurvL']) if d > 0 else lvl * (1 + P['sbSurvS'])   # a stink bid számla a szélső szinttől még ennyit túléljen (long −50 %, short +150 %)
            qa = 0.5 * P['eqUse'] * e / max(abs(lvl - W), 1e-9) * 0.5
            a_ = R(acc='SB', d=d, kind='stink A', parent=None, pend=[(lvl, qa, 'stink bid A')], unloaded=False, sig='nagy elmozdulás', t0=t); rounds.append(a_)
            Ed = px * (1 - d * P['sbBDca']); Wb = Ed * (1 - P['sbSurvL']) if d > 0 else Ed * (1 + P['sbSurvS']); qb = 0.5 * P['eqUse'] * e / (abs(px - Wb) + abs(Ed - Wb)) * 0.5
            b_ = R(acc='SB', d=d, kind='stink B', parent=None, pend=[(Ed, qb, 'stink B DCA')], unloaded=False, sig='nagy elmozdulás', t0=t); rounds.append(b_)
            fill(b_, qb, px, P['taker'], 'stink B belépő', t); break
# kiértékelés
last = C5[-1]; net = sum(real.values()) + sum(r.d * (last - r.avg) * r.qty for r in rounds if r.open and r.qty > 0)
by = {}
for r in rounds:
    if not r.legs: continue
    k_ = r.kind if r.kind != 'rács' else 'rács: ' + r.sig.split(' ')[0]
    g = by.setdefault(k_, [0, 0.0, 0]); g[0] += 1; pnl = r.realized - r.fees + (r.d * (last - r.avg) * r.qty if r.open and r.qty > 0 else 0); g[1] += pnl; g[2] += pnl < 0
iso = lambda t: pd.Timestamp(int(t), unit='ms').strftime('%Y-%m-%d')
out = dict(net=round(net), liqs=[(iso(t), a) for t, a in liqs], unloads=len(unloads), minEq={a: (int(round(100 * v[0])), iso(v[1]) if v[1] else '') for a, v in minEq.items()},
           reserve=round(sum(resv.values())), types={k_: dict(n=v[0], net=round(v[1]), vesztes=int(v[2])) for k_, v in sorted(by.items())},
           open=sum(1 for r in rounds if r.open and r.qty > 0))
print(json.dumps(out, ensure_ascii=False))
if OUT: json.dump(out, open(OUT, 'w'), ensure_ascii=False)
