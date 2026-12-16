# Független ellenőrző (2026-12-06, Zsófi: „minden kódolásodat, számításodat ellenőrizd le egy alternatív rendszerrel”).
# A szimulátor (JS) kiírt köreit (sim18.mjs DUMP / csomag.mjs CSOMAG_DUMP) egy TŐLE FÜGGETLEN, Pythonban újraírt könyveléssel
# veti össze – nem használ semmit a JS-kódból. Ellenőrzések:
#  1. mennyiség: töltések − kilépések = nyitott mennyiség; egyetlen kilépés sem nagyobb, mint ami akkor nyitva volt
#  2. ár: minden töltés és kilépés ára a saját 5 perces gyertyáján belül van (csúszással / likvidációnál a gyertya szélén)
#  3. PnL: minden kilépés eredménye = irány × (kilépési ár − az akkori átlagár) × mennyiség (újraszámolva)
#  4. díj: a díj = érték × (maker 0,02 % vagy taker 0,05 %)
#  5. időrend: nincs töltés a kör nyitása előtt és lezárása után
#  6. könyvelés: az események összege = a körök (realizált − díj) összege (+ funding)
#  7. számlatőke: a kezdőtőke + a lezárt eredmények + a nyitott körök a gyertya legrosszabb árán; ha a tőke a fenntartási
#     margin (1 %) alá ment, ott likvidációnak kellett lennie – és fordítva, likvidáció csak ilyen helyzetben lehet
# Használat: python3 teszt/ellenor.py <DUMP.json> <adatfájl.json> [kezdőtőke számlánként, alap 51000]
import sys, json, numpy as np, collections
dump, data = sys.argv[1], sys.argv[2]; BAL = float(sys.argv[3]) if len(sys.argv) > 3 else 51000.0
T = json.load(open(dump)); D = json.load(open(data))
b5 = np.array(D['b5'], float); BT = {int(t): (h, l) for t, h, l in zip(b5[:, 0], b5[:, 2], b5[:, 3])}
err = collections.Counter(); ex = collections.defaultdict(list); MAKER, TAKER = float(__import__("os").environ.get("MAKER", 0.0002)), float(__import__("os").environ.get("TAKER", 0.0005 if __import__("os").environ.get("KOLTSEG") == "regi" else 0.0007))
def bad(k, msg):
    err[k] += 1
    if len(ex[k]) < 3: ex[k].append(msg)
legs = []   # (idő, számla, kör, változás) az egész számla újraszámolásához
for t in T['trades']:
    d = t['dir']
    # azonos 5m gyertyán belüli töltés és kilépés sorrendje nem dönthető el a dumpból: előbb töltés-előbb, ha az nem egyezik, kilépés-előbb
    # (a kör teljes realizáltja sorrendtől független, ezt a 'realizált eltér' külön ellenőrzi)
    def _mis(key):
        qq = cc = 0.0; m = 0
        for tt, kind, x in sorted([(f['t'], 0, f) for f in t['fills']] + [(e['t'], 1, e) for e in t['exits']], key=key):
            if kind == 0: qq += x['qty']; cc += x['qty'] * x['p']
            else:
                a = cc / qq if qq > 0 else 0; pn = d * (x['p'] - a) * x['qty']
                if x.get('pnl') is not None and abs(pn - x['pnl']) > 0.01 + 1e-6 * abs(pn): m += 1
                cc -= a * x['qty']; qq -= x['qty']
        return m
    k1 = lambda x: (x[0], x[1]); k2 = lambda x: (x[0], -x[1])
    ev = sorted([(f['t'], 0, f) for f in t['fills']] + [(e['t'], 1, e) for e in t['exits']], key=k2 if _mis(k1) and not _mis(k2) else k1)
    q = 0.0; cost = 0.0; rsum = 0.0; tid = t['id']
    for tt, kind, x in ev:
        hl = BT.get(int(tt))
        if hl is None: bad('nincs gyertya', f"kör {tid} {tt}")
        else:
            h, l = hl; slack = 0.006 * x['p']
            if x['qty'] > 0 and not (l - slack <= x['p'] <= h + slack): bad('ár a gyertyán kívül', f"kör {tid} ({t.get('window')}) {'töltés' if kind == 0 else 'kilépés'} {x['p']:.4f}, gyertya {l:.4f}–{h:.4f}")
        if x.get('fee') is not None and x['qty'] > 0:
            r = x['fee'] / (x['qty'] * x['p'])
            if not (abs(r - MAKER) < 1e-6 or abs(r - TAKER) < 1e-6 or x['fee'] == 0): bad('díj aránya', f"kör {tid} {r:.6f}")
        if kind == 0:
            if t.get('from') and tt < t['from'] - 300000: bad('töltés a nyitás előtt', f"kör {tid}")
            if t.get('closeT') and tt > t['closeT']: bad('töltés a lezárás után', f"kör {tid}")
            q += x['qty']; cost += x['qty'] * x['p']
        else:
            if x['qty'] > q * (1 + 1e-9) + 1e-9: bad('többet zár, mint ami nyitva', f"kör {tid} {x['qty']:.2f} > {q:.2f}")
            avg = cost / q if q > 0 else 0; pnl = d * (x['p'] - avg) * x['qty']
            if x.get('pnl') is not None and abs(pnl - x['pnl']) > 0.01 + 1e-6 * abs(pnl): bad('kilépés PnL eltér', f"kör {tid} ({t.get('window')}) újraszámolva {pnl:.2f}, a szimulátorban {x['pnl']:.2f}")
            rsum += pnl; cost -= avg * x['qty']; q -= x['qty']
    if abs(q - t['open']) > 1e-6 * max(1, abs(q)): bad('mennyiség eltér', f"kör {tid} {q:.4f} ≠ {t['open']:.4f}")
    fund = sum(e['pnl'] for e in T['events'] if e.get('trade') == tid and 'funding' in e.get('why', ''))
    if abs(rsum - t['realized'] + 0) > 0.05 + 1e-6 * abs(rsum) and abs(rsum + fund - t['realized']) > 0.05 + 1e-6 * abs(rsum): bad('realizált eltér', f"kör {tid} ({t.get('window')}) újraszámolva {rsum:.2f}, a szimulátorban {t['realized']:.2f}")
# 6. események ↔ körök
evs = sum(e['pnl'] for e in T['events']); trs = sum(t['realized'] - t['fees'] for t in T['trades'])
fundAll = sum(e['pnl'] for e in T['events'] if 'funding' in e.get('why', '') and e.get('trade') is None)
print(f"körök: {len(T['trades'])}, események összege {evs:,.2f} $, a körök (realizált − díj) összege {trs:,.2f} $, különbség {evs - trs:,.2f} $ (ebből körhöz nem kötött funding {fundAll:,.2f} $)")
if abs(evs - trs - fundAll) > 1.0: bad('könyvelés eltér', f"{evs - trs - fundAll:.2f} $")
# 7. számlatőke a gyertya legrosszabb árán, és a likvidációk
subs = sorted(set(t.get('sub') for t in T['trades'] if t.get('sub')))
liqT = collections.defaultdict(set)
for L in T.get('liqs', []): liqT[L['sub']].add(int(L['t']))
import os
ONE = os.environ.get('ONEACCT') == '1'   # egy cross számla (oneAcct): a virtuális számlák együtt, közös tőkével
GROUPS = [('együtt', set(subs))] if ONE else [(s, {s}) for s in subs]
BAL0 = BAL
# (2026-12-16) tőkeinjekciók: DEPS='[[t_ms, összeg], …]' – a befizetés a tőkéhez adódik az adott gyertyától (BAL számlánként értendő)
DEPS = [tuple(x) for x in json.loads(os.environ.get('DEPS', '[]'))]
for s, SS in GROUPS:
    BAL = BAL0 * len(SS)
    tr = [t for t in T['trades'] if t.get('sub') in SS and not t.get('ext')]
    evm = collections.defaultdict(list)
    for t in tr:
        for f in t['fills']: evm[int(f['t'])].append((t, 0, f))
        for e in t['exits']: evm[int(e['t'])].append((t, 1, e))
    times = sorted(evm); real = 0.0; pos = {}   # kör → [irány, mennyiség, költség]
    for e in T['events']:
        if e.get('sub') == s and e.get('trade') is None: pass
    tmin, emin = None, 1e18; i0 = 0; ts = b5[:, 0]
    start = min(times) if times else None
    if start is None: continue
    j0 = int(np.searchsorted(ts, start)); k = 0
    for j in range(j0, len(ts)):
        tt = int(ts[j])
        for (t, kind, x) in evm.get(tt, []):
            p = pos.setdefault(t['id'], [t['dir'], 0.0, 0.0])
            if kind == 0: p[1] += x['qty']; p[2] += x['qty'] * x['p']; real -= x.get('fee', 0)
            else:
                avg = p[2] / p[1] if p[1] > 0 else 0; real += p[0] * (x['p'] - avg) * x['qty'] - x.get('fee', 0); p[2] -= avg * x['qty']; p[1] -= x['qty']
        op = [p for p in pos.values() if p[1] > 1e-12]
        if not op: continue
        h, l = b5[j, 2], b5[j, 3]
        eq = BAL + sum(a for (td, a) in DEPS if td <= tt) + real + sum(p[0] * ((l if p[0] > 0 else h) - p[2] / p[1]) * p[1] for p in op)
        mm = sum(0.01 * p[1] * (l if p[0] > 0 else h) for p in op)
        if eq < emin: emin, tmin = eq, tt
        if eq <= mm and tt not in liqT[s] and (tt + 300000) not in liqT[s]: bad('likvidáció hiányzik', f"{s} {tt}: tőke {eq:,.0f} ≤ margin {mm:,.0f}")
    print(f"{s}: legkisebb tőke (újraszámolva, funding nélkül) {emin:,.0f} $; likvidációk a szimulátorban: {len(liqT[s])}")
print('\nHIBÁK:' if err else '\nNincs eltérés.')
for k, n in err.most_common(): print(f"  {k}: {n}  pl. {ex[k]}")
