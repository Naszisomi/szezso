# Eső/esőillat 3. lépés: a jelkombinációk kereskedési értéke Zsófi szabályával – belépő + legfeljebb 2 tág DCA (1-1-2 egység),
# TP az átlagártól, a 2. DCA alatt valódi stop. Összevetés: ugyanez a kör véletlen időpontokban (naponta egyszer) belépve.
# Csak a t-ig lezárt adat dönt; a pálya az 5m gyertyákon, gyertyán belül pesszimista sorrend (előbb a stop/DCA, aztán a TP).
# Használat: python3 teszt/eso_dca.py [DCA-lépés=0.05] [TP=0.05] [stop a 2. DCA alatt=0.05]
import sys, json, re, numpy as np
sys.path.insert(0, 'teszt'); import kombi
A = float(sys.argv[1]) if len(sys.argv) > 1 else 0.05; TPc = float(sys.argv[2]) if len(sys.argv) > 2 else 0.05; ST = float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
MAXH = 10 * 24
MK = {'valós 2 év': ('data/h24-hype.json', '/tmp/eso/h24.jsonl', 'data/h24-btc.json'), 'tükör': ('data/stressz/h24-tukor.json', '/tmp/eso/tukor.jsonl', 'data/stressz/btc-mirror.json')}
any_ = lambda rx: (lambda s: any(re.search(rx, f) for f in s))
has = lambda *fs: (lambda s: all(f in s for f in fs))
no = lambda rx: (lambda s: not any(re.search(rx, f) for f in s))
RULES_ALL = [
  (+1, 'Zsófi: 1D emelkedő minta + RSI-KDJ + 1W OB', [has('py:RSI-KDJ 15m (alj-oldal)', 'py:heti OB (alj-oldal)'), any_(r'^szerkezet 1D:.* \+ \(')]),
  (+1, 'Zsófi: RSI-KDJ + 1W OB (minta nélkül)', [has('py:RSI-KDJ 15m (alj-oldal)', 'py:heti OB (alj-oldal)')]),
  (+1, 'Zsófi 60 $: nincs medvés voldiv + bikás zászló + Wyckoff reakk + FVG + volumenes visszaugrás (48 h)',
       [no(r'^(1h|4h):voldiv -'), any_(r'zászló.*\+'), any_(r'wy2?:re-akkumuláció'), any_(r'^(1h|4h):FVG-ben \+'), has('R48:py:volumencsúcs kanóccal (alj-oldal)')]),
  (+1, 'Zsófi 60 $, lazábban: bikás zászló + reakk + FVG, nincs medvés voldiv', [no(r'^(1h|4h):voldiv -'), any_(r'zászló.*\+'), any_(r'wy2?:re-akkumuláció'), any_(r'^(1h|4h):FVG-ben \+')]),
  (+1, 'alj: RSI-KDJ + söprés + gyakori ár fölötte + fordított csésze', [has('py:RSI-KDJ 15m (alj-oldal)', 'py:gyakori ár ≥5 % a cél felé (alj-oldal)', 'py:söprés + visszazárás (alj-oldal)', 'szerkezet 4h:Forgatókönyv: fordított csésze, a jobb oldal épül - (forgatókönyv)')]),
  (+1, 'alj: söprés + volumencsúcs kanóccal', [has('py:söprés + visszazárás (alj-oldal)', 'py:volumencsúcs kanóccal (alj-oldal)')]),
  (+1, 'alj: 1h J<0 + 4h J<0', [has('1h:J<0', '4h:J<0')]),
  (+1, 'alj: RSI-div + volumencsúcs kanóccal', [has('py:RSI-divergencia 1h (alj-oldal)', 'py:volumencsúcs kanóccal (alj-oldal)')]),
  (+1, 'csak RSI-KDJ 15m', [has('py:RSI-KDJ 15m (alj-oldal)')]),
  (-1, 'tető: IPA SR flip + 1h J>100 + 4h J 80–100 + RSI-KDJ + gyakori ár alatta', [has('1h:IPA:SR flip +', '1h:J>100', '4h:J 80–100', 'py:RSI-KDJ 15m (tető-oldal)', 'py:gyakori ár ≥5 % a cél felé (tető-oldal)')]),
  (-1, 'tető: Wyckoff A fázis + 4h J>100', [has('1h:wy2:fázis A', '4h:J>100')]),
  (+1, 'lendület: +15 %/24 h + 1h J 80–100', [has('1h:J 80–100', 'py:ellenmozgás ≥15 % / 24 h (tető-oldal)')]),
  (+1, 'rezsim: long, ha 4h EMA50 > EMA200 (naponta egyszer)', [has('4h:EMA50 > EMA200')]),
  (+1, 'rezsim: long, ha 4h EMA50 < EMA200 (naponta egyszer)', [has('4h:EMA50 < EMA200')]),
  (-1, 'rezsim: short, ha 4h EMA50 < EMA200 (naponta egyszer)', [has('4h:EMA50 < EMA200')]),
  (+1, 'rezsim: long, ha 1h Supertrend + és 4h Supertrend +', [has('1h:Supertrend +', '4h:Supertrend +')]),
  (-1, 'rezsim: short, ha 1h Supertrend − és 4h Supertrend −', [has('1h:Supertrend -', '4h:Supertrend -')]),
  (+1, 'VÉLETLEN long (naponta egyszer)', None), (-1, 'VÉLETLEN short (naponta egyszer)', None)]

import os
RULES = [r for r in RULES_ALL if (os.environ.get('CSAK') or '') in r[1]]
def run_trade(b5, j0, e, d):
    L = [e, e * (1 - d * A), e * (1 - d * 2 * A)]; U = [1, 1, 2]; stop = L[2] * (1 - d * ST)
    q = 1.0; cost = e; filled = 1; end = min(len(b5), j0 + MAXH * 12)
    worst = sum(u * d * (stop - p) for u, p in zip(U, L))           # a teljes kör vesztesége a stopnál (negatív) = −1 R
    for j in range(j0, end):
        h, l = b5[j, 2], b5[j, 3]; adv = l if d > 0 else h; fav = h if d > 0 else l
        while filled < 3 and d * (adv - L[filled]) <= 0: q += U[filled]; cost += U[filled] * L[filled]; filled += 1
        if d * (adv - stop) <= 0 and filled == 3: return (q * d * (stop - cost / q)) / -worst, 'stop', (j - j0) / 12, filled
        tp = cost / q * (1 + d * TPc)
        if d * (fav - tp) >= 0: return (q * d * (tp - cost / q)) / -worst, 'tp', (j - j0) / 12, filled
    p = b5[end - 1, 4]; return (q * d * (p - cost / q)) / -worst, 'idő', (end - j0) / 12, filled

for mk, (src, fj, bf) in MK.items():
    D = json.load(open(src)); b5 = np.array(D['b5'], float); h1, FL, FS = kombi.build(D); T = h1.t.values; C = h1.c.values
    S = {}
    for l in open(fj):
        r = json.loads(l); S[r['t']] = set(r['f'])
    sets = []
    for i, t in enumerate(T):
        s = set(S.get(t, ()))
        for k, v in FL.items():
            if v[i]: s.add('py:' + k + ' (alj-oldal)')
        for k, v in FS.items():
            if v[i]: s.add('py:' + k + ' (tető-oldal)')
        sets.append(s)
    recent = {}
    for i in range(len(T)):          # R48: a jel az elmúlt 48 órában bármikor
        if 'py:volumencsúcs kanóccal (alj-oldal)' in sets[i]:
            for k in range(i, min(len(T), i + 48)): sets[k].add('R48:py:volumencsúcs kanóccal (alj-oldal)')
    half = T[len(T) // 2]
    print(f'\n##### {mk}   (DCA-lépés {A*100:.0f} %, TP az átlagtól {TPc*100:.0f} %, stop a 2. DCA alatt {ST*100:.0f} %; R = a teljes kör vesztesége a stopnál)')
    for d, nm, preds in RULES:
        hits = []
        for i in range(500, len(T) - MAXH - 2):
            ok = (i % 24 == 7) if preds is None else all(p(sets[i]) for p in preds)
            if ok and (not hits or i - hits[-1] >= 24): hits.append(i)
        out = {1: [], 2: []}
        for i in hits:
            j0 = np.searchsorted(b5[:, 0], T[i] + 3600000); r = run_trade(b5, j0, C[i], d); out[1 if T[i] < half else 2].append(r)
        def f(L):
            if not L: return 'n   0'
            R = np.array([x[0] for x in L]); k = lambda w: sum(x[1] == w for x in L)
            return (f"n {len(L):3d}  TP {100*k('tp')/len(L):3.0f} %  stop {100*k('stop')/len(L):3.0f} %  idő {100*k('idő')/len(L):3.0f} %  "
                    f"átl. {R.mean():+.3f} R  össz {R.sum():+5.1f} R  DCA2-ig {100*sum(x[3]==3 for x in L)/len(L):3.0f} %  bent med {np.median([x[2] for x in L]):5.1f} h")
        print(f"{'L' if d > 0 else 'S'} {nm}\n     1. fél: {f(out[1])}\n     2. fél: {f(out[2])}")
