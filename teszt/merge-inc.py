# A tablet „Kiegészítő export” fájljának hozzáfűzése a 2 éves adatsorhoz (data/h24-hype.json).
# Használat:  python3 -I teszt/merge-inc.py <kiegeszites.json> [adatsor.json]
#  1) átfedés-ellenőrzés (5m/1h/4h/1D): záróár- és volumeneltérés a már meglévő gyertyákon
#  2) csak a LEZÁRT új gyertyák kerülnek hozzá (a done=false utolsó kimarad); hézag esetén figyelmeztet
#  3) a BTC gyertyák a data/h24-btc-inc.json-ba, az order flow (a mély könyvvel) a data/of/ mappába napi fájlokként gyűlik
#  4) az új napok terveit a gen-days.mjs-sel kell újragenerálni (a kiírt parancs)
import json, sys, os, datetime as dt
inc = json.load(open(sys.argv[1])); base_f = sys.argv[2] if len(sys.argv) > 2 else 'data/h24-hype.json'
B = json.load(open(base_f)); H = inc['instruments']['HYPE']
f = lambda t: dt.datetime.fromtimestamp(t / 1000, dt.timezone.utc).strftime('%Y-%m-%d %H:%M')
row = lambda b: [b['t'], b['o'], b['h'], b['l'], b['c'], b['v']]
rep = []
for key, name, ms in [('b5', 'bars5', 300000), ('b1h', 'bars1h', 3600000), ('b4h', 'bars4h', 14400000), ('d1', 'daily', 86400000)]:
    old = B[key]; om = {r[0]: r for r in old}; last = old[-1][0]
    new = [b for b in H.get(name, []) if b.get('done', True) is not False]
    ov = [(om[b['t']], b) for b in new if b['t'] in om]
    dc = max((abs(o[4] / b['c'] - 1) for o, b in ov), default=0); vr = sorted(b['v'] / o[5] for o, b in ov if o[5] > 0)
    add = [row(b) for b in new if b['t'] > last]
    # az utolsó régi gyertya lehet csonka volt (a régi export idején még futott) – ha az új lezárt változat megvan, lecseréljük
    if last in {b['t'] for b in new}: old[-1] = row(next(b for b in new if b['t'] == last))
    gap = add and add[0][0] - last != ms
    B[key] = old + add
    rep.append(f"{key}: átfedés {len(ov)} gyertya, legnagyobb záróár-eltérés {dc * 100:.3f} %, volumenarány medián {vr[len(vr) // 2] if vr else float('nan'):.3f}; "
               f"+{len(add)} új ({f(add[0][0]) if add else '–'} – {f(add[-1][0]) if add else '–'}){' – HÉZAG!' if gap else ''}")
B['until'] = B['b5'][-1][0] + 300000
B.setdefault('inc', []).append({'file': os.path.basename(sys.argv[1]), 'exported': inc['exported'], 'merged': dt.datetime.now(dt.timezone.utc).isoformat()})
json.dump(B, open(base_f, 'w'), separators=(',', ':'))
print('\n'.join(rep)); print('az adatsor most:', f(B['b5'][0][0]), '–', f(B['b5'][-1][0]))
# BTC
bt = inc['instruments'].get('BTC')
if bt:
    bf = 'data/h24-btc-inc.json'; X = json.load(open(bf)) if os.path.exists(bf) else {}
    for name in ('bars5', 'bars15', 'bars1h', 'bars4h', 'daily'):
        m = {r[0]: r for r in X.get(name, [])}
        for b in bt.get(name, []):
            if b.get('done', True) is not False: m[b['t']] = row(b)
        X[name] = [m[k] for k in sorted(m)]
    json.dump(X, open(bf, 'w'), separators=(',', ':')); print('BTC:', {k: len(v) for k, v in X.items()})
# order flow napi fájlokba (összefésülve idő szerint)
of = inc.get('orderflow') or {}
os.makedirs('data/of', exist_ok=True)
for inst, arr in of.items():
    days = {}
    for b in arr: days.setdefault(dt.datetime.fromtimestamp(b['t'] / 1000, dt.timezone.utc).strftime('%Y-%m-%d'), []).append(b)
    for d, a in days.items():
        fn = f'data/of/{inst}-{d}.json'; m = {b['t']: b for b in (json.load(open(fn)) if os.path.exists(fn) else [])}
        for b in a: m[b['t']] = b
        json.dump([m[k] for k in sorted(m)], open(fn, 'w'), separators=(',', ':'))
    print('order flow', inst, len(arr), '× 5m,', sum(1 for b in arr if b.get('dw')), 'vödörben mély könyv')
er = (inc.get('derivs') or {}).get('okx', {}).get('errors')
if er: print('OKX derivatív hibák:', er)
d0 = dt.datetime.fromtimestamp((B['b5'][-1][0] - 3 * 86400000) / 1000, dt.timezone.utc).strftime('%Y-%m-%d'); d1 = dt.datetime.fromtimestamp(B['b5'][-1][0] / 1000, dt.timezone.utc).strftime('%Y-%m-%d')
print(f'tervek: node teszt/gen-days.mjs {base_f} {d0} {d1} /tmp/days-inc.json  (majd a days-be fésülni)')
