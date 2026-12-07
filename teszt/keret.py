# Független keret-ellenőrző (2026-12-07, Zsófi: „full hibacsekkolás mindenen” + „a koncentrációt kell javítani”).
# A JS-szimulátortól függetlenül, a dumpból és az árfolyamadatból számol:
#  1. túltöltés: egy kör nyitott mennyisége soha ne legyen nagyobb, mint a terve (lábak egységei × egység) – a +1 % tűrés a kerekítésé
#  2. padló: minden számla tőkéjét (kezdőtőke + lezárt eredmény + nyitott körök a gyertya legrosszabb árán) újraszámolja; ahol 35 % alá
#     esik, megnézi, hogy az ár túlment-e a nyitott körök stresszárán (Zsófi szabályai: long −75 %, de legfeljebb a 25-ös szintig, és
#     legalább −50 %; short kevert: 60 alatt belépő +150 %, fölötte 150, de legalább +100 %). Ha NEM ment túl, az hiba (a keret szivárog).
# Használat: python3 teszt/keret.py <dump.json> <adat.json> [kezdőtőke=51000] [tükör: 1]
import sys, json, collections
dump, data = sys.argv[1], sys.argv[2]; BAL = float(sys.argv[3]) if len(sys.argv) > 3 else 51000.0; MIR = len(sys.argv) > 4 and sys.argv[4] == '1'
T = json.load(open(dump)); D = json.load(open(data)); b5 = D['b5']
C = min(r[3] for r in b5) if MIR else None
L25, S150 = (C / 150, C / 25) if MIR else (25.0, 150.0)
def stress(d, r0):
    if d > 0: return max(r0 * 0.25, min(L25, r0 * 0.5))
    return r0 * 2.5 if r0 < 60 else max(S150, r0 * 2)
out = []
# 1. túltöltés
over = []
for t in T['trades']:
    plan = sum(l['units'] for l in t['legs']) * t['unit']; ev = sorted([(f['t'], 0, f['qty']) for f in t['fills']] + [(e['t'], 1, e['qty']) for e in t['exits']])
    q = mx = 0.0
    for _, k, x in ev: q += x if k == 0 else -x; mx = max(mx, q)
    if mx > plan * 1.01 + 1e-6: over.append((t['id'], t['sub'], round(mx), round(plan), [f['why'] for f in t['fills'] if f['why'] not in ('entry', 'DCA1', 'DCA2', 'DCA3')][:3]))
out.append(f"túltöltés: {len(over)} kör" + (f" – pl. {over[:3]}" if over else ""))
# 2. padló számlánként, órás felbontásban (a gyertya legrosszabb árán)
H = collections.OrderedDict()
for r in b5:
    k = r[0] - r[0] % 3600000
    if k not in H: H[k] = [r[2], r[3]]
    else: H[k][0] = max(H[k][0], r[2]); H[k][1] = min(H[k][1], r[3])
subs = sorted({t['sub'] for t in T['trades'] if t.get('sub')})
evs = collections.defaultdict(list)
for t in T['trades']:
    if not t.get('sub'): continue
    for f in t['fills']: evs[t['sub']].append((f['t'], 0, t, f))
    for e in t['exits']: evs[t['sub']].append((e['t'], 1, t, e))
bad = []; mins = {}
for s in subs:
    E = sorted(evs[s], key=lambda x: (x[0], x[1])); i = 0; real = 0.0; pos = {}; worst = (9, None)
    for k, (hi, lo) in H.items():
        while i < len(E) and E[i][0] < k + 3600000:
            tt, kind, t, x = E[i]; p = pos.setdefault(t['id'], [0.0, 0.0, t])
            if kind == 0: p[1] = (p[0] * p[1] + x['qty'] * x['p']) / (p[0] + x['qty']) if p[0] + x['qty'] > 0 else 0; p[0] += x['qty']; real -= x.get('fee', 0) or 0
            else: real += t['dir'] * (x['p'] - p[1]) * x['qty'] - (x.get('fee', 0) or 0); p[0] -= x['qty']
            i += 1
        unr = sum(t['dir'] * ((lo if t['dir'] > 0 else hi) - a) * q for q, a, t in pos.values() if q > 1e-9)
        eq = BAL + real + unr
        if eq / BAL < worst[0]: worst = (eq / BAL, k, hi, lo, [(t['id'], t['dir'], round(q), round(a, 2), round(stress(t['dir'], t['legs'][0]['p']), 2)) for q, a, t in pos.values() if q > 1e-9])
    mins[s] = worst
    if worst[0] < 0.35 and worst[1]:
        _, k, hi, lo, op = worst
        inside = [o for o in op if (o[1] > 0 and lo > o[4]) or (o[1] < 0 and hi < o[4])]
        if inside: bad.append((s, round(worst[0] * 100), k, inside))
out.append("legkisebb tőke: " + ", ".join(f"{s} {round(w[0] * 100)}%" for s, w in mins.items() if w[1]))
out.append(f"padló alatt a stresszáron BELÜL (keret-szivárgás): {len(bad)}" + (f" – {bad[:2]}" if bad else ""))
print(" | ".join(out))
