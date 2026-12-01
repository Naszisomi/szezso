# Rések (a motor „Rések” indikátora: két egymást követő gyertya TESTE közötti űr) – kitöltődnek-e, mikor, és mi történik utána?
# Használat:  python3 teszt/resek.py data/h24-hype.json
#  • Idősíkok: 1h, 4h, 1D, 1W (hétfő 00:00 UTC), 1M. A rés a második gyertya zárásakor jön létre.
#  • Érintés: az ár (kanóccal) eléri a rés közeli szélét; teljes kitöltés: eléri a túlsó szélét.
#    Feloldás a motor szabálya szerint: egy későbbi, azonos irányú lezárt test(lánc) teljesen átfedi.
#  • Kontroll: ugyanakkora sáv ugyanakkora távolságra, ugyanazon az oldalon, ugyanabban az időpontban.
#  • „Gyéren lekereskedett”: a rés sávjában az előző 180 napban forgott volumen a környező sávokhoz képest
#    az alsó harmadban van (5m volumenprofil).
#  • Gapzárás után short / long (Zsófi: „a nagy gapzárásokat shortolom”): amikor az ár teljesen kitölt egy
#    ≥ 1 ATR rést, belépő a túlsó szélen a kitöltéssel szemben; ± 1 × 1h ATR, melyik előbb (48 óra).
import sys, json, random
import numpy as np, pandas as pd
random.seed(9)
D = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/h24-hype.json'))
b5 = np.array(D['b5'], float); T5, O5, H5, L5, C5, V5 = b5.T; N5 = len(b5)
SPLIT = pd.Timestamp('2025-12-01', tz='UTC').value // 10**6
def agg_key(k):
    cut = np.flatnonzero(np.diff(k)) + 1; st = np.r_[0, cut]; en = np.r_[cut, N5]
    return dict(o=O5[st], h=np.maximum.reduceat(H5, st), l=np.minimum.reduceat(L5, st), c=C5[en - 1], e5=en - 1, s5=st)
ts = pd.to_datetime(T5, unit='ms', utc=True)
TF = {'1h': agg_key((T5 // 3600000).astype(np.int64)), '4h': agg_key((T5 // 14400000).astype(np.int64)), '1D': agg_key((T5 // 86400000).astype(np.int64)),
      '1W': agg_key(((T5 // 86400000).astype(np.int64) + 3) // 7), '1M': agg_key((ts.year * 12 + ts.month).values.astype(np.int64))}
# 1h ATR minden 5m-hez
h1 = TF['1h']; pc = np.r_[h1['c'][0], h1['c'][:-1]]; tr = np.maximum(h1['h'] - h1['l'], np.maximum(abs(h1['h'] - pc), abs(h1['l'] - pc)))
a1 = pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().values; ATR5 = np.empty(N5)
for j, (s, e) in enumerate(zip(h1['s5'], h1['e5'])): ATR5[s:e + 1] = a1[j - 1] if j else a1[0]

def gaps(B):
    """a motor computeGaps-ének megfelelője; vissza: minden rés (nyitott és feloldott) a feloldás indexével"""
    o, c = B['o'], B['c']; out = []; up = []; dn = []; live = []
    n = len(c); tr = np.maximum(B['h'] - B['l'], 0); at = pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().values
    for i in range(1, n):
        cT, cB = max(o[i], c[i]), min(o[i], c[i])
        if c[i] > o[i]:
            if not up or up[-1][0] != i - 1 or cB > up[-1][2]: up = []
            up.append((i, cB, cT)); dn = []
        elif c[i] < o[i]:
            if not dn or dn[-1][0] != i - 1 or cT < dn[-1][1]: dn = []
            dn.append((i, cB, cT)); up = []
        else: up = []; dn = []
        for g in list(live):
            ch = up if g['bull'] else dn; lo, hi = np.inf, -np.inf
            for (k, l_, h_) in reversed(ch):
                if k <= g['i']: break
                lo = min(lo, l_); hi = max(hi, h_)
                if lo <= g['bot'] and hi >= g['top']: g['res'] = i; live.remove(g); break
        pT, pB = max(o[i - 1], c[i - 1]), min(o[i - 1], c[i - 1])
        if cB > pT: g = dict(i=i, bot=pT, top=cB, bull=True, big=cB - pT >= at[i], res=None); out.append(g); live.append(g)
        if cT < pB: g = dict(i=i, bot=cT, top=pB, bull=False, big=pB - cT >= at[i], res=None); out.append(g); live.append(g)
    return out

# volumenprofil a „gyér” méréshez: az előző 180 nap 5m forgalma 0,25 %-os ársávokban
def thin(i5, lo, hi):
    a = max(0, i5 - 180 * 288); seg = slice(a, i5)
    mid = (H5[seg] + L5[seg]) / 2; v = V5[seg]
    ref = C5[i5]; w = ref * 0.0025
    def band(x0, x1):
        m = (mid >= x0) & (mid <= x1); return v[m].sum() / max((x1 - x0) / w, 1)
    inside = band(lo, hi); around = [band(lo + k * (hi - lo + w), hi + k * (hi - lo + w)) for k in (-3, -2, -1, 1, 2, 3)]
    return inside <= np.percentile(around + [inside], 34)

def first_touch(i5, p, end):
    if i5 + 1 >= end: return None
    m = np.flatnonzero((L5[i5 + 1:end] <= p) & (H5[i5 + 1:end] >= p)); return None if not len(m) else i5 + 1 + m[0]
def react(i, p, d):
    a = ATR5[i]; tg = p + d * a; sl = p - d * a
    for j in range(i + 1, min(N5, i + 576)):
        if (L5[j] <= sl) if d > 0 else (H5[j] >= sl): return 0
        if (H5[j] >= tg) if d > 0 else (L5[j] <= tg): return 1
    return None
rows = []
for tf, B in TF.items():
    for g in gaps(B):
        i5 = B['e5'][g['i']]; px = C5[i5]; lo, hi = g['bot'], g['top']
        above = lo > px; near = lo if above else hi; far = hi if above else lo
        if lo <= px <= hi: continue                                        # az ár a résben (nem mérhető)
        dist = abs(near - px) / ATR5[i5]; width = (hi - lo)
        # kontroll sáv: ugyanazon az oldalon, 0,6–1,4-szeres távolságra
        f = random.uniform(0.6, 1.4); cn = px + (near - px) * f; cf = cn + (width if above else -width)
        r = dict(idősík=tf, irány='bikás (felette nyílt)' if g['bull'] else 'medvés (lefelé nyílt)', oldal='az ár fölött' if above else 'az ár alatt', nagy=g['big'], táv_ATR=dist,
                 gyér=thin(i5, lo, hi), félév=1 if T5[i5] < SPLIT else 2)
        for lab, H in (('1 nap', 288), ('7 nap', 2016), ('30 nap', 8640)):
            e = min(N5, i5 + H)
            r['érint ' + lab] = first_touch(i5, near, e) is not None; r['kitölt ' + lab] = first_touch(i5, far, e) is not None
            r['vak érint ' + lab] = first_touch(i5, cn, e) is not None; r['vak kitölt ' + lab] = first_touch(i5, cf, e) is not None
        t = first_touch(i5, near, N5); r['érint valaha'] = t is not None
        tf_ = first_touch(i5, far, N5); r['kitölt valaha'] = tf_ is not None
        r['napok a kitöltésig'] = (T5[tf_] - T5[i5]) / 864e5 if tf_ is not None else np.nan
        r['feloldva (motor)'] = g['res'] is not None
        # reakció a teljes kitöltés után (a kitöltés irányával szemben): fölötte lévő rés kitöltése → short
        r['reakció kitöltés után'] = react(tf_, far, -1 if above else 1) if (tf_ is not None) else None
        rows.append(r)
df = pd.DataFrame(rows); df.to_csv('/tmp/resek.csv', index=False)
pd.set_option('display.width', 260); pd.set_option('display.max_rows', 200)
p = lambda s: f'{s.mean():.0%}'
def table(gr):
    out = df.groupby(gr).apply(lambda x: pd.Series({'n': len(x), 'táv ATR (med)': f"{x['táv_ATR'].median():.1f}",
        'érint 7 nap': p(x['érint 7 nap']), 'vak': p(x['vak érint 7 nap']), 'kitölt 7 nap': p(x['kitölt 7 nap']), 'vak ': p(x['vak kitölt 7 nap']),
        'kitölt 30 nap': p(x['kitölt 30 nap']), 'vak  ': p(x['vak kitölt 30 nap']), 'kitölt valaha': p(x['kitölt valaha']),
        'medián nap': f"{x['napok a kitöltésig'].median():.1f}", 'reakció ±1ATR': f"{x['reakció kitöltés után'].dropna().astype(float).mean():.0%} (n={x['reakció kitöltés után'].notna().sum()})"}), include_groups=False)
    print(out.to_string()); print()
print('A) idősík és oldal szerint'); table(['idősík', 'oldal'])
print('B) gyéren lekereskedett terep vs. sűrű (1h, 4h, 1D együtt)'); df2 = df; df = df2[df2.idősík.isin(['1h', '4h', '1D'])]; table(['oldal', 'gyér']); df = df2
print('C) nagy (≥ 1 ATR) rések kitöltése után: ellenirányú belépő (short fölötte, long alatta)'); df = df2[df2.nagy]; table(['idősík', 'oldal']); df = df2
print('D) félévenként (1h–1D, kitöltés 7 napon belül, valódi vs vak)')
for h in (1, 2):
    x = df2[(df2.félév == h) & df2.idősík.isin(['1h', '4h', '1D'])]; print(f"  {h}. félév: n={len(x)}  kitölt {x['kitölt 7 nap'].mean():.0%}  vak {x['vak kitölt 7 nap'].mean():.0%}")
print('\nE) még nyitott (ki nem töltött) rések az utolsó áron:', round(C5[-1], 3))
for tf in ('1D', '1W', '1M'):
    for g in gaps(TF[tf]):
        i5 = TF[tf]['e5'][g['i']]
        if first_touch(i5, g['bot'] if g['bot'] > C5[i5] else g['top'], N5) is None or (g['res'] is None and tf in ('1W', '1M')):
            print(f"  {tf} {'bikás' if g['bull'] else 'medvés'} rés {g['bot']:.3f}–{g['top']:.3f} ({pd.Timestamp(T5[i5], unit='ms').strftime('%Y-%m-%d')}), motor szerint {'nyitott' if g['res'] is None else 'feloldva'}")
