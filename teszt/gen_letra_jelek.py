# A beváltnak mért céllétra-jelek összefésülése a rácsszimulátor (zs_racs.py) jelfájljába – előretekintés nélkül.
#   ék (ekcel.mjs, Minták v2): belépő a kitörési gyertya zárása után, TP = a kisebb átmérő (TP1)
#   zászló / pennant (celletra.py): belépő a kitörési gyertya zárása után, TP = a 2. legközelebbi cél (Zsófi: „a második vagy a harmadik legközelebbi”)
#   csésze (csesze2.py, K=1,5): csak a 0,382–0,618-as fül, belépő a fül megtörése után, TP = a fül alja + a mélység 50%-a
# Használat: python3 teszt/gen_letra_jelek.py <adat.json> <név> <kimenet.jsonl>
import json, sys, os, subprocess
from collections import defaultdict
src, nev, out = sys.argv[1:4]
env = dict(os.environ, SRC=src)   # TF15=1 a környezetben: a 15m ék is (a rácsban rontott, 2026-12-06)
subprocess.run(['python3', 'teszt/celletra.py', nev, '1.5', '3'], env=env, capture_output=True, check=True)
subprocess.run(['node', 'teszt/ekcel.mjs'], env=dict(env, OUT=f'/tmp/ek_{nev}.json'), capture_output=True, check=True)
subprocess.run(['python3', 'teszt/csesze2.py', '1.5'], env=dict(env, OUT=f'/tmp/cs_{nev}.json'), capture_output=True, check=True)
S = []
TFMS = {'15m': 900000, '1h': 3600000, '4h': 14400000}
# zászló / pennant
ev = defaultdict(list)
for r in json.load(open(f'/tmp/celletra_{nev}.json')):
    if r['tf'] in ('1h', '4h'): ev[(r['tf'], r['ev'])].append(r)   # a 15m zászló nem jobb a véletlennél – kimarad
for v in ev.values():
    v.sort(key=lambda r: abs(r['tgt'] - r['B']))
    if len(v) < 2: continue
    r = v[1]; d = -1 if r['irany'] == 'medve' else 1
    S.append(dict(t=r['t'] + r['ms'], name=f"zászló/pennant {r['tf']} – 2. legközelebbi cél", dir=d, target=r['tgt']))
# ék
for r in json.load(open(f'/tmp/ek_{nev}.json')):
    if r['cel'].startswith('TP1'):
        S.append(dict(t=r['t'] + TFMS[r['tf']], name=f"ék {r['tf']} – TP1 kisebb átmérő", dir=r['d'], target=r['tgt']))
# csésze
for r in json.load(open(f'/tmp/cs_{nev}.json')):
    if not r.get('skip') and r['mb'] == '0,382–0,618' and r['cel'].startswith('fül aljától, 50%'):
        S.append(dict(t=r['t'] + r['ms'], name=f"csésze {r['tf']} – fül 0,382–0,618, 50% mélység", dir=1, target=r['tgt']))
S.sort(key=lambda s: s['t'])
with open(out, 'w') as f:
    for s in S: f.write(json.dumps(s, ensure_ascii=False) + '\n')
from collections import Counter
print(nev, len(S), dict(Counter(s['name'].split(' –')[0] for s in S)))
