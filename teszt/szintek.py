# Szintmérés: melyik szinttípusnál fordul vissza az ár érintéskor, és melyiknél megy át rajta?
# Használat (a repó gyökeréből):  python3 teszt/szintek.py [data/h24-hype.json] [motor-szintek.json]
#   (Python 3 + numpy + pandas; a motor-szintek.json a gen-days.mjs teljes, nem karcsúsított kimenete)
#
# Módszer (mindenhol ugyanaz, előretekintés nélkül):
#  • Egy szint csak a keletkezése (pl. a gyertya zárása) UTÁN számít; az első érintést mérjük.
#  • Érintés: az 5m gyertya tartománya eléri a szintet; az előző 5m záró melyik oldalon volt → onnan jött az ár.
#    Felülről érkezve a szint támasz (várt irány: fel), alulról ellenállás (le). Ahol a szintnek saját iránya van
#    (pl. bikás OB = támasz), csak az abból az irányból jövő érintés számít.
#  • Kimenet: az érintéstől előbb éri-e el az ár a szinttől k × 1h ATR-re a várt irányba (siker), mint a túloldalra
#    k × ATR-re (kudarc); k = 0,5 és 1. Egy gyertyán belül mindkettő → kudarc (óvatos). 48 órán belül egyik sem → kimarad.
#  • Kontroll: minden valódi szinthez egy „vak” szint UGYANAZON az oldalon (így a trend mindkettőre egyformán hat),
#    az ártól 0,6–1,4-szeres távolságra, a valóditól legalább 0,25 ATR-re, ugyanabban az időablakban. A különbség (valódi − vak) mutatja, ér-e valamit a szint. ✔ = mindkét félévben jobb a vaknál, és a
#    teljes különbség legalább 2 szórásnyi.
import json, sys, math, random, re, warnings
warnings.filterwarnings("ignore")
import numpy as np, pandas as pd
random.seed(7)
F = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith('.json') else 'data/h24-hype.json'
D = json.load(open(F))
b5 = np.array(D['b5'], dtype=float); T, O, Hh, L, C, V = b5.T
N = len(T); M5 = 300000
ny = pd.to_datetime(T, unit='ms', utc=True).tz_convert('America/New_York')
SPLIT = pd.Timestamp('2025-12-01', tz='UTC').value // 10**6        # 1. félév: 2024-12 – 2025-11, 2.: 2025-12 – 2026-11

def agg(ms, key=None):
    """gyertyák 5m-ből: UTC rácson (ms) vagy egy kulcs-sorozat szerint (NY nap/hét…). Vissza: list of (i0, i1, o,h,l,c,v)"""
    k = (T // ms).astype(np.int64) if key is None else key
    cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N]
    return [(a, z, O[a], Hh[a:z].max(), L[a:z].min(), C[z - 1], V[a:z].sum()) for a, z in zip(st, en)]

H1 = agg(3600000); H4 = agg(14400000); DU = agg(86400000)
# 1h ATR(14) minden 5m gyertyához (az utolsó lezárt 1h szerint)
tr = []; pc = None
for a, z, o, h, l, c, v in H1: tr.append(h - l if pc is None else max(h - l, abs(h - pc), abs(l - pc))); pc = c
atr1 = pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().values
ATR = np.empty(N); 
for j, (a, z, *_ ) in enumerate(H1): ATR[a:z] = atr1[j - 1] if j else atr1[0]
def atr_of(bars):
    tr = []; pc = None
    for a, z, o, h, l, c, v in bars: tr.append(h - l if pc is None else max(h - l, abs(h - pc), abs(l - pc))); pc = c
    return pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().values
A4 = atr_of(H4); AD = atr_of(DU)

LV = []   # (típus, ár, aktív-tól index, aktív-ig index, irány 0/+1/-1)
def add(typ, p, i0, i1, d=0):
    if i0 < N - 1 and p > 0 and i1 > i0: LV.append((typ, float(p), int(i0), int(min(i1, N)), d))

# ── nyitóárak ───────────────────────────────────────────────────────────────────────────────────────────────
nyd = (ny.tz_localize(None).normalize()).values.astype('datetime64[D]').astype(np.int64)  # NY naptári nap
mins = ny.hour.values * 60 + ny.minute.values
day_start = np.flatnonzero(np.r_[True, np.diff(nyd) != 0])
for k, a in enumerate(day_start):
    z = day_start[k + 1] if k + 1 < len(day_start) else N
    add('NY napi nyitó (TDO)', O[a], a, z)
    for nm, m in [('TLO 02:30', 150), ('TNY 08:30', 510), ('NYAM 09:30', 570), ('TPM 14:30', 870)]:
        w = np.flatnonzero(mins[a:z] == m)
        if len(w): add(f'Milana nyitó {nm}', O[a + w[0]], a + w[0], z)
# heti nyitó: vasárnap 18:00 NY (TWO); havi: a hónap első NY napja 00:00
wk = np.flatnonzero((ny.dayofweek.values == 6) & (mins == 18 * 60))
for k, a in enumerate(wk): add('NY heti nyitó (TWO)', O[a], a, wk[k + 1] if k + 1 < len(wk) else N)
mo = [a for k, a in enumerate(day_start) if k == 0 or ny.month[a] != ny.month[day_start[k - 1]]]
for k, a in enumerate(mo): add('havi nyitó (NY)', O[a], a, mo[k + 1] if k + 1 < len(mo) else N)
# UTC nyitók
ud = [a for a, *_ in DU]
for k, a in enumerate(ud): add('UTC napi nyitó', O[a], a, ud[k + 1] if k + 1 < len(ud) else N)
uw = [a for a in ud if pd.Timestamp(T[a], unit='ms').dayofweek == 0]
for k, a in enumerate(uw): add('UTC heti nyitó (hétfő)', O[a], a, uw[k + 1] if k + 1 < len(uw) else N)
# Ázsia teteje/alja (20:00–00:00 NY) – a következő NY napra
for k, a in enumerate(day_start[1:], 1):
    pa = day_start[k - 1]; w = np.flatnonzero(mins[pa:a] >= 20 * 60) + pa
    if len(w): z = day_start[k + 1] if k + 1 < len(day_start) else N; add('Ázsia teteje', Hh[w].max(), a, z); add('Ázsia alja', L[w].min(), a, z)

# ── előző nap/hét/hónap csúcs-alj ────────────────────────────────────────────────────────────────────────────
def prev_hl(starts, name):
    for k in range(1, len(starts)):
        a0, a = starts[k - 1], starts[k]; z = starts[k + 1] if k + 1 < len(starts) else N
        add(f'előző {name} csúcs', Hh[a0:a].max(), a, z, -1); add(f'előző {name} alj', L[a0:a].min(), a, z, 1)
prev_hl(list(day_start), 'NY nap'); prev_hl(list(wk), 'hét'); prev_hl(mo, 'hónap')
# előző 1h / 4h gyertya teteje-alja (a következő 4 gyertyáig)
for bars, nm, span in [(H1, '1h', 4), (H4, '4h', 4)]:
    for j in range(len(bars) - 1):
        a, z, o, h, l, c, v = bars[j]; e = bars[min(j + span, len(bars) - 1)][1]
        add(f'előző {nm} gyertya teteje', h, z, e); add(f'előző {nm} gyertya alja', l, z, e)

# ── pivotpontok (klasszikus) ────────────────────────────────────────────────────────────────────────────────
def pivots(bars, starts, nm, full=True):
    for k in range(len(bars) - 1):
        a, z, o, h, l, c, v = bars[k]; z2 = bars[k + 1][1]
        P = (h + l + c) / 3
        for lab, p in [('P', P), ('R1', 2 * P - l), ('S1', 2 * P - h)] + ([('R2', P + h - l), ('S2', P - h + l)] if full else []):
            add(f'{nm} pivot {lab}', p, z, z2)
pivots(DU, ud, 'napi'); 
WU = agg(0, key=np.searchsorted(np.array(uw), np.arange(N), side='right'))
pivots(WU, uw, 'heti', full=False)

# ── zigzag (4h és 1h) → Fibonacci, swing csúcs/alj, szerepcsere ────────────────────────────────────────────────
def zigzag(bars, atr, m):
    """visszaad: [(típus 'H'/'L', ár, gyertya-index, megerősítés-gyertya-index)]"""
    out = []; d = 0; ext = bars[0][3]; ei = 0
    for j, (a, z, o, h, l, c, v) in enumerate(bars):
        th = m * atr[j]
        if d >= 0:
            if h >= ext: ext, ei = h, j
            elif ext - l >= th and d != -1 or (d == 0 and ext - l >= th):
                out.append(('H', ext, ei, j)); d = -1; ext, ei = l, j; continue
        if d <= 0:
            if d == -1 and l <= ext: ext, ei = l, j
            elif d == -1 and h - ext >= th: out.append(('L', ext, ei, j)); d = 1; ext, ei = h, j
            elif d == 0:
                ext, ei = h, j
    return out
for bars, atr, nm, m in [(H4, A4, '4h', 3.0), (H1, atr1, '1h', 3.0)]:
    zz = zigzag(bars, atr, m)
    for k in range(1, len(zz)):
        t0, p0, i0, c0 = zz[k - 1]; t1, p1, i1, c1 = zz[k]
        s = bars[c1][1]; e = bars[zz[k + 1][3]][1] if k + 1 < len(zz) else N
        up = t1 == 'H'; rng = p1 - p0
        for f in [0.382, 0.5, 0.618, 0.705, 0.786]: add(f'Fib {f} ({nm} láb)', p1 - rng * f, s, e, 1 if up else -1)
        add(f'golden pocket 0,618–0,65 közepe ({nm} láb)', p1 - rng * 0.634, s, e, 1 if up else -1)
        # swing csúcs ellenállás / alj támasz a megerősítéstől 30 napig, amíg zárás át nem töri; utána szerepcsere
        sw_s = bars[c1][1]; lim = min(N, sw_s + 30 * 288)
        br = None
        for j in range(c1 + 1, len(bars)):
            if bars[j][0] >= lim: break
            if (up and bars[j][5] > p1) or (not up and bars[j][5] < p1): br = j; break
        if br is None: add(f'{nm} swing {"csúcs (ellenállás)" if up else "alj (támasz)"}', p1, sw_s, lim, -1 if up else 1)
        else:
            add(f'{nm} swing {"csúcs (ellenállás)" if up else "alj (támasz)"}', p1, sw_s, bars[br][1], -1 if up else 1)
            add(f'{nm} szerepcsere (áttört swing reteszt)', p1, bars[br][1], min(N, bars[br][1] + 30 * 288), 1 if up else -1)
    # likvidációs szintek a swing pontoktól (a tőkeáttétes pozíciók feltételezett kiesése): elérési arány külön
    if nm == '4h': ZZ4 = zz

# ── FVG, iFVG, első FVG az ülésnyitó után ───────────────────────────────────────────────────────────────────
def fvgs(bars, nm, life):
    for j in range(2, len(bars) - 1):
        a2 = bars[j - 2]; c0 = bars[j]; s = c0[1]; lim = min(N, s + life)
        for bull in (True, False):
            if bull and c0[4] > a2[3]: top, bot = c0[4], a2[3]
            elif not bull and c0[3] < a2[4]: top, bot = a2[4], c0[3]
            else: continue
            # mikor zár túl a túlsó szélén (5m záróval) → iFVG
            seg = C[s:lim]; w = np.flatnonzero(seg < bot) if bull else np.flatnonzero(seg > top)
            inv = s + w[0] if len(w) else lim
            d = 1 if bull else -1
            add(f'{nm} FVG közeli széle', top if bull else bot, s, inv, d)
            add(f'{nm} FVG közepe (CE)', (top + bot) / 2, s, inv, d)
            if inv < lim:
                add(f'{nm} iFVG (átfordult) közeli széle', bot if bull else top, inv, min(N, inv + life), -d)
                add(f'{nm} iFVG közepe', (top + bot) / 2, inv, min(N, inv + life), -d)
fvgs(H1, '1h', 7 * 288); fvgs(H4, '4h', 30 * 288); fvgs(DU, '1D', 60 * 288)
M15 = agg(900000)
m15_start = np.array([a for a, *_ in M15])
for k, a in enumerate(day_start):
    z = day_start[k + 1] if k + 1 < len(day_start) else N
    for nm, m in [('TDO', 0), ('TLO', 150), ('NYAM', 570), ('TPM', 870)]:
        w = np.flatnonzero(mins[a:z] == m)
        if not len(w): continue
        st = a + w[0]; j0 = np.searchsorted(m15_start, st)
        for j in range(j0 + 2, min(j0 + 16, len(M15))):
            a2, c0 = M15[j - 2], M15[j]
            if c0[4] > a2[3]: add(f'első 15m FVG {nm} után', (c0[4] + a2[3]) / 2, c0[1], z); break
            if c0[3] < a2[4]: add(f'első 15m FVG {nm} után', (c0[3] + a2[4]) / 2, c0[1], z); break

# ── order blokk és breaker (4h, 1D) ────────────────────────────────────────────────────────────────────────
def obs(bars, atr, nm, life):
    for j in range(1, len(bars) - 3):
        a, z, o, h, l, c, v = bars[j]
        nxt = bars[j + 1:j + 4]; mx = max(x[5] for x in nxt); mn = min(x[5] for x in nxt)
        for bull in (True, False):
            if bull and c < o and mx >= h + atr[j]: pass
            elif not bull and c > o and mn <= l - atr[j]: pass
            else: continue
            s = bars[j + 3][1]; lim = min(N, s + life); seg = C[s:lim]
            w = np.flatnonzero(seg < l) if bull else np.flatnonzero(seg > h)
            brk = s + w[0] if len(w) else lim
            d = 1 if bull else -1
            add(f'{nm} order blokk közeli széle', h if bull else l, s, brk, d)
            add(f'{nm} order blokk közepe', (h + l) / 2, s, brk, d)
            if brk < lim: add(f'{nm} breaker block', l if bull else h, brk, min(N, brk + life), -d)
obs(H4, A4, '4h', 30 * 288); obs(DU, AD, '1D', 90 * 288)

# ── TGIF (a hét eddigi tartományának 25 %-os visszahúzódása, hétfő 00:00 NY óta) ────────────────────────────────
mon = [a for a in day_start if ny.dayofweek[a] == 0]
for k, a in enumerate(day_start):
    w0 = [m for m in mon if m <= a]
    if not w0 or w0[-1] == a: continue
    m = w0[-1]; h = Hh[m:a].max(); l = L[m:a].min(); bull = C[a - 1] >= O[m]
    z = day_start[k + 1] if k + 1 < len(day_start) else N
    add('TGIF szint', h - 0.25 * (h - l) if bull else l + 0.25 * (h - l), a, z, 1 if bull else -1)

# ── volumenprofil: előző NY nap és hét POC ───────────────────────────────────────────────────────────────────
def poc(a, z):
    lo, hi = L[a:z].min(), Hh[a:z].max(); n = 100; st = ((hi - lo) / n) or 1e-9; acc = np.zeros(n)
    for i in range(a, z):
        x0 = int((L[i] - lo) / st); x1 = min(n - 1, int((Hh[i] - lo) / st)); acc[max(0, x0):x1 + 1] += V[i] / (x1 - max(0, x0) + 1)
    return lo + (acc.argmax() + 0.5) * st
for k in range(1, len(day_start)):
    a0, a = day_start[k - 1], day_start[k]; z = day_start[k + 1] if k + 1 < len(day_start) else N
    add('előző NY nap POC', poc(a0, a), a, z)
for k in range(1, len(wk)): add('előző hét POC', poc(wk[k - 1], wk[k]), wk[k], wk[k + 1] if k + 1 < len(wk) else N)

# ── kerek számok (5 $) – naponta frissen ────────────────────────────────────────────────────────────────────
for k, a in enumerate(day_start):
    z = day_start[k + 1] if k + 1 < len(day_start) else N; p = C[a]
    for q in range(int((p * 0.85) // 5) * 5, int(p * 1.15) + 5, 5):
        if q > 0: add('kerek szám (5 $)', q, a, z)

# ── a motor saját szintjei (a napi tervekből, ha meg van adva) ────────────────────────────────────────────────
if len(sys.argv) > 2 and sys.argv[2].endswith('.json'):
    G = json.load(open(sys.argv[2])); tix = T.astype(np.int64)
    for d in G.values():
        for s in ('long', 'short'):
            p = d.get(s)
            if not p or 'levels' not in p: continue
            t0 = p.get('from') or d['T']; a = int(np.searchsorted(tix, t0)); z = int(np.searchsorted(tix, d['T'] + 86400000))
            seen = set()
            for x in p['levels']:
                w = x['why']; m = re.match(r'EGYEZÉS (\d+)', w)
                if m: n = int(m.group(1)); w = 'motor: EGYEZÉS ' + ('5' if n <= 5 else '6–7' if n <= 7 else '8–9' if n <= 9 else '10+')
                else: w = 'motor: ' + re.sub(r'\s*\(.*', '', w)
                key = (w, round(x['p'], 3))
                if key in seen: continue
                seen.add(key); add(w, x['p'], a, z)

# ── mérés ───────────────────────────────────────────────────────────────────────────────────────────────────
HZ = 48 * 12
def outcome(i, p, d, k):
    a = ATR[i] * k; tg = p + d * a; sl = p - d * a
    if (d > 0 and L[i] <= sl) or (d < 0 and Hh[i] >= sl): return 0
    for j in range(i + 1, min(N, i + HZ)):
        hs = (Hh[j] >= tg) if d > 0 else (L[j] <= tg); ls = (L[j] <= sl) if d > 0 else (Hh[j] >= sl)
        if ls: return 0
        if hs: return 1
    return None
def touch(p, a, z, dreq):
    if a + 1 >= z: return None
    hit = np.flatnonzero((L[a + 1:z] <= p) & (Hh[a + 1:z] >= p))
    if not len(hit): return None
    i = a + 1 + hit[0]; side = np.sign(C[i - 1] - p)
    if side == 0: return None
    if dreq and side != dreq: return None
    return i, int(side)
def main():
    from collections import defaultdict
    R = defaultdict(lambda: {'n': 0, 'k05': [0, 0], 'k1': [0, 0], 'h1': [0, 0], 'h2': [0, 0], 'c05': [0, 0], 'c1': [0, 0], 'ch1': [0, 0], 'ch2': [0, 0], 'n_lv': 0, 'dist': [], 'reach': [0, 0], 'creach': [0, 0]})
    for typ, p, a, z, dreq in LV:
        r = R[typ]; r['n_lv'] += 1
        t = touch(p, a, z, dreq)
        if t:
            i, d = t; r['n'] += 1; r['dist'].append(abs(p - C[a]) / max(ATR[a], 1e-9))
            for k, key in [(0.5, 'k05'), (1, 'k1')]:
                o = outcome(i, p, d, k)
                if o is not None:
                    r[key][0] += o; r[key][1] += 1
                    if k == 1: hk = 'h1' if T[i] < SPLIT else 'h2'; r[hk][0] += o; r[hk][1] += 1
        # kontroll: ugyanazon az oldalon, 0,6–1,4-szeres távolságra, a valódi szinttől ≥ 0,25 ATR-re
        for _ in range(20):
            pc = C[a] + (p - C[a]) * random.uniform(0.6, 1.4)
            if abs(pc - p) >= 0.25 * ATR[a]: break
        else: pc = p + (0.25 if p >= C[a] else -0.25) * ATR[a] * random.choice((-1, 1))
        # vonzás: eléri-e az ár 24 órán belül (a valódit és a vakot)
        for q, key in ((p, 'reach'), (pc, 'creach')):
            e = min(z, a + 288); hit = np.flatnonzero((L[a + 1:e] <= q) & (Hh[a + 1:e] >= q)) if a + 1 < e else []
            r[key][0] += 1 if len(hit) else 0; r[key][1] += 1
        t = touch(pc, a, z, dreq)
        if t:
            i, d = t
            for k, key in [(0.5, 'c05'), (1, 'c1')]:
                o = outcome(i, pc, d, k)
                if o is not None:
                    r[key][0] += o; r[key][1] += 1
                    if k == 1: hk = 'ch1' if T[i] < SPLIT else 'ch2'; r[hk][0] += o; r[hk][1] += 1
    pct = lambda x: x[0] / x[1] if x[1] else float('nan')
    rows = []
    for typ, r in R.items():
        if r['k1'][1] < 20: continue
        p1, q1 = pct(r['k1']), pct(r['c1']); se = math.sqrt(max(p1 * (1 - p1), 0.01) / r['k1'][1] + max(q1 * (1 - q1), 0.01) / max(r['c1'][1], 1))
        lift = p1 - q1; okh = pct(r['h1']) > pct(r['ch1']) and pct(r['h2']) > pct(r['ch2'])
        rows.append(dict(típus=typ, szintek=r['n_lv'], érintés=r['n'], **{'siker 0,5 ATR': pct(r['k05']), 'vak 0,5': pct(r['c05']), 'siker 1 ATR': p1, 'vak 1': q1,
                    'különbség 1 ATR': lift, 'z': lift / se if se else 0, '1. félév': pct(r['h1']), '2. félév': pct(r['h2']), 'vak 1. f.': pct(r['ch1']), 'vak 2. f.': pct(r['ch2']),
                    'stabil': '✔' if okh and lift / se >= 2 else ('×' if (pct(r['h1']) < pct(r['ch1']) and pct(r['h2']) < pct(r['ch2']) and lift / se <= -2) else ''),
                    'elér 24h': pct(r['reach']), 'vak elér': pct(r['creach']),
                    'táv. ATR (med)': float(np.median(r['dist'])) if r['dist'] else float('nan')}))
    df = pd.DataFrame(rows).sort_values('különbség 1 ATR', ascending=False)
    pd.set_option('display.width', 250); pd.set_option('display.max_rows', 300); pd.set_option('display.max_colwidth', 48)
    fmt = {c: '{:.0%}'.format for c in df.columns if c.startswith(('siker', 'vak', '1.', '2.', 'elér'))}
    print(df.to_string(index=False, formatters={**fmt, 'különbség 1 ATR': '{:+.1%}'.format, 'z': '{:+.1f}'.format, 'táv. ATR (med)': '{:.1f}'.format}))
    df.to_csv('/tmp/szintek.csv', index=False)


if __name__ == '__main__':
    main()
