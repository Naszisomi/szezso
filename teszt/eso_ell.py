# Független ellenőrzés az eso.py / eso2.py eredményeire, más úton: a jeleket közvetlenül a jsonl-ből és a kombi.py-ból olvassa,
# az esőt a nyers 5m gyertyákból számolja (nem az 1h-s gördülő ablakból), és kereskedési szemmel is értékel: a jel órájának
# zárásakor belépve 72 órán belül előbb +5 % vagy előbb −5 % jön-e, és mekkora a legnagyobb kedvező / kedvezőtlen mozgás.
import sys, json, numpy as np
sys.path.insert(0, 'teszt'); import kombi
COMBOS = [(+1, 'alj', ['py:RSI-KDJ 15m (alj-oldal)', 'py:gyakori ár ≥5 % a cél felé (alj-oldal)', 'py:söprés + visszazárás (alj-oldal)', 'szerkezet 4h:Forgatókönyv: fordított csésze, a jobb oldal épül - (forgatókönyv)']),
          (+1, 'alj', ['py:söprés + visszazárás (alj-oldal)', 'py:volumencsúcs kanóccal (alj-oldal)']),
          (+1, 'alj', ['1h:J<0', '4h:J<0']),
          (+1, 'alj', ['py:RSI-divergencia 1h (alj-oldal)', 'py:volumencsúcs kanóccal (alj-oldal)']),
          (+1, 'alj', ['1h:RSI 30–40', '4h:J 0–20', '4h:PD diszkont (kicsi)', 'btc:HYPE gyengébb a BTC-nél (24h ≤ −5 pont)', 'py:RSI-KDJ 15m (alj-oldal)', 'py:RSI-divergencia 1h (alj-oldal)']),
          (-1, 'tető', ['1h:IPA:SR flip +', '1h:J>100', '1h:PD prémium (nagy)', '4h:J 80–100', 'py:RSI-KDJ 15m (tető-oldal)', 'py:gyakori ár ≥5 % a cél felé (tető-oldal)']),
          (-1, 'tető', ['1h:IPA:SR flip +', '1h:J>100', '4h:J 80–100', 'py:RSI-KDJ 15m (tető-oldal)', 'py:gyakori ár ≥5 % a cél felé (tető-oldal)']),
          (-1, 'tető', ['1h:wy2:fázis A', '4h:J>100']),
          (+1, 'lendület', ['1h:J 80–100', 'py:ellenmozgás ≥15 % / 24 h (tető-oldal)']),
          (+1, 'lendület', ['1h:J 80–100', '1h:heti profil -', 'py:ellenmozgás ≥15 % / 24 h (tető-oldal)'])]
MK = {'valós 2 év': ('data/h24-hype.json', '/tmp/eso/h24.jsonl', 'data/h24-btc.json'), 'tükör': ('data/stressz/h24-tukor.json', '/tmp/eso/tukor.jsonl', 'data/stressz/btc-mirror.json')}
for mk, (src, fj, bf) in MK.items():
    D = json.load(open(src)); b5 = np.array(D['b5'], float); h1, FL, FS = kombi.build(D); T = h1.t.values
    F = {}
    for l in open(fj):
        r = json.loads(l); F[r['t']] = set(r['f'])
    # BTC-jelek újra, külön kóddal (az óra eleji, lezárt BTC-zárás; a HYPE 24 órás változása a t-ig lezárt órákból)
    B = {int(x[0]): x[4] for x in json.load(open(bf))['b1h']}
    hc = dict(zip(T, h1.c.values))
    def btcset(t):
        s = set(); a, b = B.get(int(t - 3600000)), B.get(int(t - 25 * 3600000)); h0, h24 = hc.get(t), hc.get(t - 24 * 3600000)
        if a and b and h0 and h24:
            if (h0 / h24 - 1) - (a / b - 1) <= -0.05: s.add('btc:HYPE gyengébb a BTC-nél (24h ≤ −5 pont)')
        return s
    half = T[len(T) // 2]
    print(f'\n##### {mk}')
    for d, kind, combo in COMBOS:
        hits = []
        for i, t in enumerate(T[:-73]):
            if i < 500: continue
            s = set(F.get(t, ())) | btcset(t)
            for k, v in FL.items():
                if v[i]: s.add('py:' + k + ' (alj-oldal)')
            for k, v in FS.items():
                if v[i]: s.add('py:' + k + ' (tető-oldal)')
            if all(c in s for c in combo) and (not hits or i - hits[-1] >= 24): hits.append(i)
        res = {'1': [], '2': []}
        for i in hits:
            t_in = T[i] + 3600000; e = h1.c.values[i]            # belépés az i. óra zárásakor
            j0 = np.searchsorted(b5[:, 0], t_in); j1 = np.searchsorted(b5[:, 0], t_in + 72 * 3600000)
            seg = b5[j0:j1]; fav = (seg[:, 2] / e - 1) if d > 0 else (1 - seg[:, 3] / e); adv = (1 - seg[:, 3] / e) if d > 0 else (seg[:, 2] / e - 1)
            kf = np.flatnonzero(fav >= 0.05); ka = np.flatnonzero(adv >= 0.05)
            first = 'nyer' if len(kf) and (not len(ka) or kf[0] < ka[0]) else ('veszt' if len(ka) else 'semmi')
            res['1' if T[i] < half else '2'].append((first, fav.max(), adv.max()))
        def fmt(L):
            if not L: return 'n 0'
            w = sum(x[0] == 'nyer' for x in L); l = sum(x[0] == 'veszt' for x in L)
            return f"n {len(L):3d}  előbb +5 %: {100*w/len(L):3.0f} %  előbb −5 %: {100*l/len(L):3.0f} %  kedvező med {100*np.median([x[1] for x in L]):4.1f} %  kedvezőtlen med {100*np.median([x[2] for x in L]):4.1f} %"
        print(f"[{kind}] {' & '.join(combo)}\n    1. fél: {fmt(res['1'])}\n    2. fél: {fmt(res['2'])}")
