# „Eső és esőillat” (2026-12-06, Zsófi: „azt nézd meg, hogy bizonyos jelkombinációk jelen voltak-e bizonyos mozgásnál.
#  Lásd ha esőillat van, akkor esett az eső. Logika.”)
# 1) Eső: a nagy mozgások (esés/emelkedés ≥ X % 24 órán belül; alj és tető, utána ≥ 15 % ellenirányú mozgással).
# 2) Esőillat: a t órában élő jelek (teszt/eso_feat.mjs – a szezso motor; + a kombi.py saját jelei).
# 3) Kombináció: tetszőleges számú tag, lépésenként bővítve (nyaláb-keresés), amíg javít és marad elég eset.
#    Mérőszámok:  pontosság = ha a kombináció jelen volt, utána jött-e az eső (24 órás lefedés-szűréssel, egymásra nem számol);
#                 lefedés   = a mozgások hány %-ánál volt jelen a kombináció a mozgás előtti 24 órában;
#                 alap      = véletlen órában a pontosság (ehhez képest „szorzó”).
# 4) Keresés csak a valós 2 év első felén; ellenőrzés: a második fél, a mélyebb zuhanás második fele és a tükrözött piac (a jelek
#    ott a tükörképen újraszámolva).
# Használat: python3 teszt/eso.py
import json, sys, numpy as np, pandas as pd, collections
sys.path.insert(0, 'teszt')
import kombi

# (a mélyebb zuhanás csak 2025. okt. 10-én, 7 órán át tér el a valóstól – ellenőrzésre nem ad újat, ezért kimarad)
MKT = {'valós 2 év': ('data/h24-hype.json', '/tmp/eso/h24.jsonl', 'data/h24-btc.json'),
       'tükör': ('data/stressz/h24-tukor.json', '/tmp/eso/tukor.jsonl', 'data/stressz/btc-mirror.json')}
GAP, LOOK = 24, 24

def load(name):
    src, fj, bf = MKT[name]
    D = json.load(open(src)); h1, FL, FS = kombi.build(D)
    T = h1.t.values; idx = {t: i for i, t in enumerate(T)}
    feats = [set() for _ in range(len(T))]
    for l in open(fj):
        r = json.loads(l); i = idx.get(r['t'])
        if i is not None: feats[i].update(r['f'])
    for k, v in FL.items():
        for i in np.flatnonzero(v): feats[i].add('py:' + k + ' (alj-oldal)')
    for k, v in FS.items():
        for i in np.flatnonzero(v): feats[i].add('py:' + k + ' (tető-oldal)')
    C, H, L = h1.c.values, h1.h.values, h1.l.values
    # BTC (az óra előtti lezárt 1h gyertyák) és a HYPE relatív ereje
    B = pd.DataFrame(json.load(open(bf))['b1h'], columns=['t', 'o', 'h', 'l', 'c', 'v'][:len(json.load(open(bf))['b1h'][0])]).set_index('t')['c']
    bc = B.reindex(T - 3600000).ffill().values; bc1 = B.reindex(T - 7200000).ffill().values; bc24 = B.reindex(T - 25 * 3600000).ffill().values
    Cp = np.r_[np.nan, C[:-1]]; Cp24 = np.r_[[np.nan] * 25, C[:-25]]   # a t előtti lezárt záróár (C[i] az i. óra záró ára: a t óra = i+1)
    br24 = bc / bc24 - 1; br1 = bc / bc1 - 1; hr24 = C / np.r_[[np.nan] * 24, C[:-24]] - 1
    btcF = {'BTC 24h ≤ −5 %': br24 <= -0.05, 'BTC 24h ≤ −3 %': (br24 <= -0.03) & (br24 > -0.05), 'BTC 24h ≥ +3 %': (br24 >= 0.03) & (br24 < 0.05), 'BTC 24h ≥ +5 %': br24 >= 0.05,
            'BTC 1h ≤ −1,5 %': br1 <= -0.015, 'BTC 1h ≥ +1,5 %': br1 >= 0.015,
            'HYPE erősebb a BTC-nél (24h ≥ +5 pont)': hr24 - br24 >= 0.05, 'HYPE gyengébb a BTC-nél (24h ≤ −5 pont)': hr24 - br24 <= -0.05}
    for k, v in btcF.items():
        for i in np.flatnonzero(np.nan_to_num(v.astype(float)) > 0): feats[i].add('btc:' + k)
    N = len(T); lab = {}
    fmin = pd.Series(L[::-1]).rolling(24, min_periods=1).min().values[::-1]   # [i, i+23]
    fmax = pd.Series(H[::-1]).rolling(24, min_periods=1).max().values[::-1]
    # az i. óra záróárához képest a következő 24 óra (i+1 … i+24)
    nmin = np.r_[fmin[1:], np.nan]; nmax = np.r_[fmax[1:], np.nan]
    for X in (0.10, 0.15, 0.20):
        lab[f'esés ≥{int(X*100)} % 24 h'] = (nmin <= C * (1 - X))
        lab[f'emelkedés ≥{int(X*100)} % 24 h'] = (nmax >= C * (1 + X))
    # alj / tető: a ±72 órás szélsőérték, utána 72 órán belül ≥ 15 % ellenmozgás; az eső a következő 12 órában jön
    lo72 = pd.Series(L).rolling(145, center=True, min_periods=1).min().values; hi72 = pd.Series(H).rolling(145, center=True, min_periods=1).max().values
    fH72 = pd.Series(H[::-1]).rolling(72, min_periods=1).max().values[::-1]; fL72 = pd.Series(L[::-1]).rolling(72, min_periods=1).min().values[::-1]
    bot = (L == lo72) & (fH72 >= L * 1.15); top = (H == hi72) & (fL72 <= H * 0.85)
    for nm, ev in (('alj (utána ≥15 %)', bot), ('tető (utána ≥15 %)', top)):
        y = np.zeros(N, bool)
        for j in np.flatnonzero(ev): y[max(0, j - 12):j + 1] = True
        lab[nm] = y
    valid = np.ones(N, bool); valid[:500] = False; valid[-73:] = False
    return dict(T=T, feats=feats, lab=lab, valid=valid, N=N)

def occ(M, cond_idx):
    # a kombináció előfordulásai 24 órás szűréssel
    keep = []; last = -10 ** 9
    for i in cond_idx:
        if i - last >= GAP: keep.append(i); last = i
    return np.array(keep, int)

def episodes(y, valid):
    ep = []; i = 0; N = len(y)
    while i < N:
        if y[i] and valid[i]:
            j = i
            while j + 1 < N and y[j + 1]: j += 1
            ep.append((i, j)); i = j + GAP
        else: i += 1
    return ep

def score(M, combo, lab, rng):
    a, b = rng
    has = np.ones(M['N'], bool)
    for f in combo: has &= M['F'][f]
    has &= M['valid']; has[:a] = False; has[b:] = False
    o = occ(M, np.flatnonzero(has))
    y = M['lab'][lab]
    prec = y[o].mean() if len(o) else np.nan
    ep = [e for e in M['ep'][lab] if a <= e[0] < b]
    rec = np.mean([has[max(0, s - LOOK):s + 1].any() for s, _ in ep]) if ep else np.nan
    return len(o), prec, rec, len(ep)

def prep(M):
    allf = collections.Counter(f for s in M['feats'] for f in s)
    M['F'] = {}
    for f, n in allf.items():
        if n < 30: continue
        v = np.zeros(M['N'], bool)
        for i, s in enumerate(M['feats']):
            if f in s: v[i] = True
        M['F'][f] = v
    M['ep'] = {k: episodes(y, M['valid']) for k, y in M['lab'].items()}
    return M

if __name__ == '__main__':
    P = {k: prep(load(k)) for k in MKT}
    R = P['valós 2 év']; half = R['N'] // 2
    TR, TE = (500, half), (half, R['N'] - 73)
    out = []
    for lab in R['lab']:
        y = R['lab'][lab]; base = y[R['valid']][: half].mean()
        names = [f for f in R['F'] if f in P['tükör']['F']]
        # 1 tagú jelöltek
        cand = []
        for f in names:
            n, p, r, ne = score(R, [f], lab, TR)
            if n >= 20 and p > base * 1.3: cand.append(((f,), n, p, r))
        beam = sorted(cand, key=lambda x: -x[2])[:40]; seen = set(c[0] for c in beam); found = list(beam)
        for depth in range(2, 9):
            nb = []
            for combo, n0, p0, r0 in beam:
                for f in names:
                    if f in combo: continue
                    c2 = tuple(sorted(combo + (f,)))
                    if c2 in seen: continue
                    seen.add(c2)
                    n, p, r, ne = score(R, list(c2), lab, TR)
                    if n >= 20 and p >= p0 + 0.05: nb.append((c2, n, p, r))
            if not nb: break
            beam = sorted(nb, key=lambda x: -x[2])[:40]; found += beam
        for combo, n, p, r in found:
            n2, p2, r2, e2 = score(R, list(combo), lab, TE)
            n4, p4, r4, e4 = score(P['tükör'], list(combo), lab, (500, P['tükör']['N'] - 73))
            b2 = R['lab'][lab][TE[0]:TE[1]][R['valid'][TE[0]:TE[1]]].mean()
            b4 = P['tükör']['lab'][lab][P['tükör']['valid']].mean()
            out.append(dict(eső=lab, kombináció=' & '.join(combo), tag=len(combo), alap=base, n1=n, p1=p, r1=r,
                            n2=n2, p2=p2, r2=r2, alap2=b2, n4=n4, p4=p4, r4=r4, alap4=b4))
        print(lab, 'kész', len(found), file=sys.stderr)
    X = pd.DataFrame(out); X.to_csv('/tmp/eso/eredmeny.csv', index=False)
    # érvényes kombinációk: a második félben és a tükörben is legalább kétszer jobb a véletlennél (n ≥ 8 mindkettőben)
    V = X[(X.n2 >= 8) & (X.n4 >= 8) & (X.p2 >= 2 * X.alap2) & (X.p4 >= 2 * X.alap4) & (X.p1 >= 2 * X.alap)].copy()
    V.to_csv('/tmp/eso/ervenyes.csv', index=False)
    # együttes lefedés a második félben: mohó halmazfedés – hány mozgás előtt volt jelen legalább egy érvényes illat,
    #  és ha bármelyik jelen volt, mennyiszer jött eső
    with open('/tmp/eso/lefedes.txt', 'w') as fo:
        for lab, g in V.groupby('eső', sort=False):
            ep = [e for e in R['ep'][lab] if TE[0] <= e[0] < TE[1]]
            if not ep: continue
            has = {}
            for c in g.kombináció:
                h = np.ones(R['N'], bool)
                for f in c.split(' & '): h &= R['F'][f]
                h &= R['valid']; h[:TE[0]] = False; h[TE[1]:] = False; has[c] = h
            cov = set(); chosen = []
            while True:
                best, bg = None, 0
                for c, h in has.items():
                    gset = {k for k, (s0, _) in enumerate(ep) if h[max(0, s0 - LOOK):s0 + 1].any()} - cov
                    if len(gset) > bg: best, bg = c, len(gset)
                if not best: break
                chosen.append(best); cov |= {k for k, (s0, _) in enumerate(ep) if has[best][max(0, s0 - LOOK):s0 + 1].any()}
                if len(chosen) >= 6: break
            U = np.zeros(R['N'], bool)
            for c in chosen: U |= has[c]
            o = occ(R, np.flatnonzero(U)); y = R['lab'][lab]
            fo.write(f"\n=== {lab}: {len(ep)} mozgás a 2. félben; {len(chosen)} illattal {len(cov)} előtt volt jel ({100*len(cov)/len(ep):.0f} %); "
                     f"ha bármelyik jelen volt: {100*y[o].mean():.0f} % (n {len(o)}), véletlenül {100*g.alap2.iloc[0]:.0f} %\n")
            for c in chosen: fo.write('   · ' + c + '\n')
