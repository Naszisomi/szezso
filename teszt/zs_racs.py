# Zsófi kézi rácsa (2026-12-06, az ő leírása szerint):
#  - két mozgó rács (long és short); a belépő egy 15m minta jele (szezso motor, Minták v2), a TP a minta hatótávja;
#  - DCA 1-1-2-4-8 egységgel (40/40/80/160/320 HYPE arányában), a lábak a nagyobb idősík (1h/4h) nyitott réseiben a belépő
#    alatt (long) / fölött (short), egymástól legalább LEPES; ha nincs elég rés, LEPES-enként;
#  - legtöbbször 3 kör oldalanként; ugyanoda (±2 %) 5 napon belül nem lép be újra, csak feljebb/lejjebb;
#  - több kör esetén a legrosszabb helyen lévő minimális haszonnal zár, a többi a rendes TP-ig fut;
#  - fent (4h nagy tartomány felső 30 %) csak short, lent (alsó 30 %) csak long;
#  - újrakezdés: a 60 napos tartomány szélső 10 %-ában, ha az összlebegő pluszban van, mindent kinyom;
#  - vészkijárat (kapcsoló): 4h szökőgyertya a kör ellen (2 egyirányú gyertya, a 2. a z 1. csúcsán/alján túl zár) → az első
#    visszakorrekciós 4h gyertya zárásán az adott oldal köreit zárja;
#  - méret: egy kör teljes létrája (16 egység) a belépő áron legfeljebb F × tőke / 3 (F = 1: a három kör teljes létrája együtt
#    a tőkén belül marad); 4 számla, egyenként a tőke negyede, keresztmargin számlánként, likvidáció 0,5 % fenntartási szintnél.
# Kimenet: összesítő + a kötések (CSV-szerű JSON) a független ellenőrzőhöz (teszt/zs_ellenor.py).
# Használat: python3 teszt/zs_racs.py <adat.json> <jelek.jsonl> <kezdő ms|0> <F> <vész 0/1> [dump.json]
import sys, json, numpy as np
SRC, SIG, START, F, VESZ = sys.argv[1], sys.argv[2], int(sys.argv[3]), float(sys.argv[4]), int(sys.argv[5])
DUMP = sys.argv[6] if len(sys.argv) > 6 else None
import os
BASE = float(os.environ.get('BASE', '0')); ANCHOR = int(os.environ.get('ANCHOR', '0')); NOREP = os.environ.get('NOREP', 'nap5'); PLUS = float(os.environ.get('PLUS', '0')); OPP = float(os.environ.get('OPP', '0.15')); OPPK = [None]   # OPPK: [ár, tiltott irány]
VMIN = 0.06; E0 = 102000.0; NACC = int(os.environ.get('NACC', '4')); MAKER, TAKER = 0.0002, 0.0005; MM = 0.005
UNITS = [1, 1, 2, 4, 8]; LEPES = 0.02; MAXK = 3; NOREP_T = 5 * 86400000; NOREP_P = 0.02
b5 = np.array(json.load(open(SRC))['b5'], float)
T5 = b5[:, 0].astype(np.int64)
def agg(ms):
    k = (T5 // ms) * ms; idx = np.flatnonzero(np.r_[True, k[1:] != k[:-1]]); end = np.r_[idx[1:], len(k)]
    return np.array([[k[a], b5[a, 1], b5[a:e, 2].max(), b5[a:e, 3].min(), b5[e - 1, 4]] for a, e in zip(idx, end)])
H1, H4, D1 = agg(3600000), agg(14400000), agg(86400000)
sigs = [json.loads(l) for l in open(SIG)]; sigs.sort(key=lambda s: s['t'])
if START == 0: START = int(T5[0] + 30 * 86400000)

# rések (FVG) 1h és 4h: bika rés: L[i] > H[i-2] → (H[i-2], L[i]); medve rés: H[i] < L[i-2] → (H[i], L[i-2]); a záródó gyertya után ismert
def gaps(B, ms):
    G = []
    for i in range(2, len(B)):
        if B[i, 3] > B[i - 2, 2]: G.append([B[i, 0] + ms, B[i - 2, 2], B[i, 3]])
        if B[i, 2] < B[i - 2, 3]: G.append([B[i, 0] + ms, B[i, 2], B[i - 2, 3]])
    return G
GAPS = sorted(gaps(H1, 3600000) + gaps(H4, 14400000))
gap_i = 0; open_gaps = []          # [bot, top]
def upd_gaps(t, lo, hi):
    global gap_i
    while gap_i < len(GAPS) and GAPS[gap_i][0] <= t: open_gaps.append(GAPS[gap_i][1:]); gap_i += 1
    # kitöltött: az ár átment rajta teljesen
    open_gaps[:] = [g for g in open_gaps if not (lo <= g[0] and hi >= g[1])]

acc = [{'eq': E0 / NACC, 'liq': 0} for _ in range(NACC)]
trades = []; live = []; recent = []; si = 0
minAcc = [1.0] * NACC; minTot = 1.0; liqN = 0
h4i = 0; h4_last = []; runaway = {1: False, -1: False}
def rng_pos(t, c, days, B, ms):
    k = np.searchsorted(B[:, 0], t - ms) ; a = max(0, k - days)
    if k - a < 5: return 0.5
    lo, hi = B[a:k, 3].min(), B[a:k, 2].max()
    return (c - lo) / (hi - lo) if hi > lo else 0.5

def LACC(tr, k):                                      # a k. láb számlája (rögzítve a kör nyitásakor; kiürült számla kimarad)
    return tr['lacc'][k]
def close(tr, px, t, why, fee):
    q = tr['open']; pnl = tr['dir'] * (px - tr['avg']) * q; f = px * q * fee
    tr['exits'].append({'t': int(t), 'p': px, 'q': q, 'pnl': pnl, 'fee': f, 'why': why}); tr['open'] = 0; tr['closeT'] = int(t)
    for k, L in enumerate(tr['legs']):
        if L['filled']: acc[LACC(tr, k)]['eq'] += tr['dir'] * (px - L['fp']) * L['q'] - px * L['q'] * fee
    live.remove(tr)

j0 = np.searchsorted(T5, START)
for j in range(j0, len(b5)):
    t, o, h, l, c = T5[j], b5[j, 1], b5[j, 2], b5[j, 3], b5[j, 4]
    upd_gaps(t, l, h)
    if NOREP == 'ut20' and recent:
        for r in recent:
            if h > r[3]: r[3] = h
            if l < r[4]: r[4] = l
        if j % 288 == 0: recent[:] = [r for r in recent if t - r[0] < 180 * 86400000]
    # 4h zárás: szökőgyertya-figyelés és vészkijárat
    while h4i < len(H4) and H4[h4i, 0] + 14400000 <= t:
        h4_last.append(H4[h4i]); h4i += 1; h4_last = h4_last[-3:]
        if VESZ and len(h4_last) >= 2:
            a4, b4 = h4_last[-2], h4_last[-1]
            if a4[4] > a4[1] and b4[4] > b4[1] and b4[4] > a4[2]: runaway[-1] = True       # felfelé szökik → a shortok veszélyben
            elif runaway[-1] and b4[4] < b4[1]:
                for tr in [x for x in live if x['dir'] < 0 and b4[4] >= x['avg'] * (1 + VMIN)]: close(tr, o, t, 'vészkijárat (szökőgyertya után az első visszakorrekció)', TAKER)
                runaway[-1] = False
            if a4[4] < a4[1] and b4[4] < b4[1] and b4[4] < a4[3]: runaway[1] = True
            elif runaway[1] and b4[4] > b4[1]:
                for tr in [x for x in live if x['dir'] > 0 and b4[4] <= x['avg'] * (1 - VMIN)]: close(tr, o, t, 'vészkijárat (szökőgyertya után az első visszakorrekció)', TAKER)
                runaway[1] = False
    # 1) DCA-lábak töltése (limit, a láb árán; ha az ár résen átugrott, a nyitóáron)
    for tr in list(live):
        for L in tr['legs']:
            if L['filled'] or L['p'] <= 0: continue
            hit = l <= L['p'] if tr['dir'] > 0 else h >= L['p']
            if hit:
                px = min(L['p'], o) if tr['dir'] > 0 else max(L['p'], o)
                q = L['q']; tr['avg'] = (tr['avg'] * tr['open'] + px * q) / (tr['open'] + q); tr['open'] += q
                f = px * q * MAKER; acc[LACC(tr, tr['legs'].index(L))]['eq'] -= f; L['filled'] = int(t); L['fp'] = px; tr['fees'] += f
                tr['fills'].append({'t': int(t), 'p': px, 'q': q, 'fee': f})
                tr['ndca'] += 1
    # 2) TP: a legrosszabb helyen lévő minimális haszonnal, a többi a rendes TP-n
    for d in (1, -1):
        side = [x for x in live if x['dir'] == d]
        cand_a = [x for x in side if ANCHOR == 1 or x.get('jo')]
        anc = min(cand_a, key=lambda x: d * x['legs'][0]['p']) if (ANCHOR and cand_a) else None
        rest = [x for x in side if x is not anc]
        worst = max(rest, key=lambda x: d * x['avg']) if len(side) >= 2 and rest else None
        for tr in side:
            if tr is anc: continue
            if worst is tr: tp = tr['avg'] * (1 + d * 0.003)
            elif tr['ndca'] == 0: tp = tr['tp0']
            else: tp = tr['avg'] + d * 0.5 * abs(tr['tp0'] - tr['legs'][0]['fp'])
            hit = h >= tp if d > 0 else l <= tp
            if hit: close(tr, max(tp, o) if d > 0 else min(tp, o), t, 'minimális haszon (legrosszabb helyen)' if worst is tr else 'TP', MAKER)
    # 3) újrakezdés a szélen, ha az összlebegő plusz
    if live and int(t) % 3600000 == 0:
        pos = rng_pos(t, c, 60, D1, 86400000)
        if pos <= 0.1 or pos >= 0.9:
            upl = sum(x['dir'] * (c - x['avg']) * x['open'] for x in live)
            if upl > 0:
                for tr in list(live): close(tr, c, t, 'újrakezdés a szélen (összlebegő plusz)', TAKER)
    if PLUS > 0 and live:
        upl = sum(x['dir'] * (c - x['avg']) * x['open'] for x in live)
        if upl >= PLUS * sum(a['eq'] for a in acc):
            net = sum(x['dir'] * x['open'] for x in live)
            for tr in list(live): close(tr, c, t, 'összlebegő plusz – minden zár', TAKER)
            OPPK[0] = (c, -1 if net > 0 else 1)
    # 4) likvidáció számlánként (legrosszabb gyertyán belüli ár)
    for a in range(NACC):
        legs = [(x, L) for x in live for k, L in enumerate(x['legs']) if L['filled'] and LACC(x, k) == a]
        if not legs: minAcc[a] = min(minAcc[a], acc[a]['eq'] / (E0 / NACC)); continue
        upl = sum(x['dir'] * ((l if x['dir'] > 0 else h) - L['fp']) * L['q'] for x, L in legs)
        notional = sum(L['q'] * c for x, L in legs); eq = acc[a]['eq'] + upl
        minAcc[a] = min(minAcc[a], eq / (E0 / NACC))
        if eq <= MM * notional:
            for x in {id(x): x for x, L in legs}.values():
                if x in live: px = l if x['dir'] > 0 else h; close(x, px, t, 'LIKVIDÁCIÓ', TAKER)
            liqN += 1; acc[a]['liq'] += 1
    tot = sum(a['eq'] for a in acc) + sum(x['dir'] * ((l if x['dir'] > 0 else h) - x['avg']) * x['open'] for x in live)
    minTot = min(minTot, tot / E0)
    # 5) új jel (a jel észlelése után az első 5m gyertya nyitóárán)
    while si < len(sigs) and sigs[si]['t'] <= t:
        s = sigs[si]; si += 1
        if s['t'] < START: continue
        d = s['dir']; e = o; R = abs(s['target'] - e)
        if d * (s['target'] - e) < 0.004 * e: continue
        if len([x for x in live if x['dir'] == d]) >= MAXK: continue
        if OPPK[0] and OPPK[0][1] == d:
            if d < 0 and e < OPPK[0][0] * (1 + OPP): continue
            if d > 0 and e > OPPK[0][0] * (1 - OPP): continue
            OPPK[0] = None
        pos4 = rng_pos(t, e, 200, H4, 14400000)
        if d > 0 and pos4 >= 0.7: continue
        if d < 0 and pos4 <= 0.3: continue
        if NOREP == 'nap5' and any(r[1] == d and t - r[0] < NOREP_T and abs(e / r[2] - 1) < NOREP_P for r in recent): continue
        # 'ut20' (Zsófi, 2026-12-06): ugyanoda (±2 %) csak akkor, ha az ár az előző ottani belépő óta legalább 20 %-os utat megtett
        if NOREP == 'ut20' and any(r[1] == d and abs(e / r[2] - 1) < NOREP_P and max(r[3] / r[2] - 1, 1 - r[4] / r[2]) < 0.20 for r in recent): continue
        # DCA-szintek: rések a belépő alatt/fölött, LEPES-nyi minimális távolsággal; hiány esetén LEPES-enként
        lv = []; last = e
        cand = sorted([g[1] for g in open_gaps if g[1] < e] if d > 0 else [g[0] for g in open_gaps if g[0] > e], reverse=(d > 0))
        for p in cand:
            if len(lv) >= 4: break
            if d * (last - p) >= LEPES * last: lv.append(p); last = p
        while len(lv) < 4: last = last * (1 - d * LEPES * (len(lv) + 1)); lv.append(last)
        eq = sum(a['eq'] for a in acc); b = BASE * eq / E0 if BASE > 0 else F * eq / 3 / (16 * e)
        cnt = [sum(1 for x in live if x['acc'] == a) for a in range(NACC)]
        ai = int(np.argmin(cnt))
        if acc[ai]['eq'] <= 0: continue
        okA = [a for a in range(NACC) if acc[a]['eq'] > 0]
        if ai not in okA: continue
        lacc = [okA[(okA.index(ai) + k) % len(okA)] for k in range(5)]
        f = e * b * TAKER; acc[ai]['eq'] -= f   # az 1. láb a kör saját számláján
        tr = {'id': len(trades), 'dir': d, 'name': s['name'], 'acc': ai, 'from': int(t), 'lacc': lacc, 'tp0': s['target'], 'avg': e, 'open': b, 'ndca': 0, 'fees': f,
              'legs': [{'p': e, 'q': b, 'filled': int(t), 'fp': e}] + [{'p': p, 'q': b * u, 'filled': 0} for p, u in zip(lv, UNITS[1:])],
              'fills': [{'t': int(t), 'p': e, 'q': b, 'fee': f}], 'exits': [], 'closeT': None}
        tr['jo'] = bool((d > 0 and rng_pos(t, e, 60, D1, 86400000) <= 0.15) or (d < 0 and rng_pos(t, e, 60, D1, 86400000) >= 0.85))
        trades.append(tr); live.append(tr); recent.append([int(t), d, e, e, e])

# a végén nyitva maradt körök piaci értéken
endc = b5[-1, 4]; upl_end = sum(x['dir'] * (endc - x['avg']) * x['open'] for x in live)
eq_end = sum(a['eq'] for a in acc) + upl_end
cl = [x for x in trades if x['closeT']]
pn = [sum(e['pnl'] - e['fee'] for e in x['exits']) - sum(f['fee'] for f in x['fills']) for x in cl]
win = [p for p in pn if p > 0]; los = [p for p in pn if p <= 0]
print(json.dumps({'nettó': round(eq_end - E0), 'körök': len(trades), 'lezárt': len(cl), 'nyerő %': round(100 * len(win) / max(1, len(pn)), 1),
                  'átl. nyerő': round(np.mean(win)) if win else 0, 'átl. vesztő': round(np.mean(los)) if los else 0,
                  'nyitva a végén': len(live), 'nyitott lebegő': round(upl_end), 'likvidáció': liqN,
                  'legkisebb összes tőke %': round(100 * minTot, 1), 'legkisebb számla %': round(100 * min(minAcc), 1),
                  'DCA-mélység': {k: sum(1 for x in trades if x['ndca'] == k) for k in range(5)},
                  'vészkijárat': sum(1 for x in trades for e in x['exits'] if e['why'].startswith('vész')),
                  'összlebegő-zárás': sum(1 for x in trades for e in x['exits'] if e['why'].startswith('összlebegő')),
                  'újrakezdés': sum(1 for x in trades for e in x['exits'] if e['why'].startswith('újra'))}, ensure_ascii=False))
if DUMP: json.dump({'E0': E0, 'NACC': NACC, 'start': START, 'trades': trades, 'eq_end': eq_end, 'endc': endc}, open(DUMP, 'w'))
