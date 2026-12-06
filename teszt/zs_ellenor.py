# Független ellenőrző a teszt/zs_racs.py dumpjához (másik kód, más úton számol):
#  1) minden töltés és kilépés ára a saját 5m gyertyáján belül van-e (vagy rés esetén a nyitóáron);
#  2) a kör eredménye lábanként újraszámolva (irány × (kilépő ár − töltési ár) × mennyiség − díjak) = a dump szerinti;
#  3) a végső tőke = kezdő + az összes kör eredménye;
#  4) likvidáció: óránként, számlánként újraszámolja a tőkét (realizált + a legrosszabb órán belüli ár szerinti lebegő),
#     és jelzi, ha valahol ≤ 0 lett volna, miközben a szimulátor nem likvidált.
# Használat: python3 teszt/zs_ellenor.py <adat.json> <dump.json>
import sys, json, numpy as np
b5 = np.array(json.load(open(sys.argv[1]))['b5'], float); T5 = b5[:, 0].astype(np.int64)
D = json.load(open(sys.argv[2])); E0 = D['E0']; NACC = D['NACC']
bad = []
def bar(t):
    j = np.searchsorted(T5, t); return b5[j] if j < len(b5) and T5[j] == t else None
tot = 0.0
for tr in D['trades']:
    d = tr['dir']; legs = [L for L in tr['legs'] if L['filled']]
    for L in legs:
        B = bar(L['filled'])
        if B is None or not (B[3] - 1e-9 <= L['fp'] <= B[2] + 1e-9): bad.append(('töltés a gyertyán kívül', tr['id'], L))
    fees = sum(f['fee'] for f in tr['fills'])
    if abs(sum(L['q'] for L in legs) - sum(f['q'] for f in tr['fills'])) > 1e-9: bad.append(('mennyiség', tr['id']))
    r = -fees
    for ex in tr['exits']:
        B = bar(ex['t'])
        if B is None or not (B[3] - 1e-9 <= ex['p'] <= B[2] + 1e-9): bad.append(('kilépés a gyertyán kívül', tr['id'], ex['p']))
        if ex['t'] < max(L['filled'] for L in legs): bad.append(('kilépés a töltés előtt', tr['id']))
        r += sum(d * (ex['p'] - L['fp']) * L['q'] for L in legs) - ex['fee']
        if abs(ex['pnl'] - sum(d * (ex['p'] - L['fp']) * L['q'] for L in legs)) > 1e-6 * max(1, abs(ex['pnl'])): bad.append(('eredmény eltér', tr['id'], ex['pnl']))
    if not tr['exits']: r += sum(d * (D['endc'] - L['fp']) * L['q'] for L in legs)   # a végén nyitva: piaci értéken
    tot += r
print(f"körök {len(D['trades'])}, újraszámolt eredmény összesen {tot:,.0f} $, végső tőke a dump szerint {D['eq_end'] - E0:,.0f} $")
if abs(tot - (D['eq_end'] - E0)) > 1: bad.append(('végső tőke eltér', tot, D['eq_end'] - E0))
# 4) likvidáció óránként, számlánként
ev = []
for tr in D['trades']:
    for k, L in enumerate(tr['legs']):
        if L['filled']: ev.append((L['filled'], tr['lacc'][k], tr['dir'], L['fp'], L['q'], tr['closeT'] or 10 ** 15, tr['exits'][0]['p'] if tr['exits'] else None, tr['id'], k))
real = np.zeros(NACC) + E0 / NACC; t0 = D['start']
hours = range((t0 // 3600000) * 3600000, int(T5[-1]), 3600000)
# realizált eredmény számlánként a zárás pillanatában; díjak a töltéskor és a záráskor
evc = sorted([(e[5], e) for e in ev if e[6] is not None]); evf = sorted([(e[0], e) for e in ev])
ci = fi = 0; open_legs = {}; viol = 0
fee_of = {(tr['id'], k): (L['fp'] * L['q'] * (0.0005 if k == 0 else 0.0002)) for tr in D['trades'] for k, L in enumerate(tr['legs']) if L['filled']}
exfee = {tr['id']: (tr['exits'][0]['fee'] / tr['exits'][0]['q'] if tr['exits'] and tr['exits'][0]['q'] else 0) for tr in D['trades']}
for hs in hours:
    he = hs + 3600000
    while fi < len(evf) and evf[fi][0] < he:
        e = evf[fi][1]; open_legs[(e[7], e[8])] = e; real[e[1]] -= fee_of[(e[7], e[8])]; fi += 1
    while ci < len(evc) and evc[ci][0] < he:
        e = evc[ci][1]; open_legs.pop((e[7], e[8]), None); real[e[1]] += e[2] * (e[6] - e[3]) * e[4] - e[4] * exfee[e[7]]; ci += 1
    a, b = np.searchsorted(T5, hs), np.searchsorted(T5, he)
    if a >= b: continue
    lo, hi = b5[a:b, 3].min(), b5[a:b, 2].max()
    upl = np.zeros(NACC)
    for e in open_legs.values(): upl[e[1]] += e[2] * ((lo if e[2] > 0 else hi) - e[3]) * e[4]
    if np.any(real + upl <= 0): viol += 1
print('likvidációs ellenőrzés: óra, ahol egy számla tőkéje ≤ 0 lett volna:', viol)
print('Nincs eltérés' if not bad else f'ELTÉRÉS: {len(bad)} – első: {bad[:3]}')
