# 100 gépi belépő képe Zsófi értékeléséhez (2026-12-06: „gyűjts ki nekem akár 100 belépési lehetőséges mintát”).
# Csak a belépés pillanatáig látszik a chart (a kimenetel nem – hogy ne befolyásoljon); a kimenetel a kulcs.json-ban marad.
# Bal: 15m (kb. 40 óra) volumennel, a minta célja és stopja; jobb: 4h (kb. 15 nap) a nyitott 1h/4h résekkel.
# Használat: python3 teszt/zs_kepek.py <adat.json> <rács-dump.json> <kimeneti mappa> [db=100]
import sys, json, random, os, numpy as np
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
SRC, DUMP, OUT = sys.argv[1], sys.argv[2], sys.argv[3]; N = int(sys.argv[4]) if len(sys.argv) > 4 else 100
os.makedirs(OUT, exist_ok=True)
b5 = np.array(json.load(open(SRC))['b5'], float); T5 = b5[:, 0].astype(np.int64)
def agg(ms):
    k = (T5 // ms) * ms; idx = np.flatnonzero(np.r_[True, k[1:] != k[:-1]]); end = np.r_[idx[1:], len(k)]
    return np.array([[k[a], b5[a, 1], b5[a:e, 2].max(), b5[a:e, 3].min(), b5[e - 1, 4], b5[a:e, 5].sum() if b5.shape[1] > 5 else 0] for a, e in zip(idx, end)])
M15, H1, H4 = agg(900000), agg(3600000), agg(14400000)
def gaps_at(t):
    G = []
    for B, ms in ((H1, 3600000), (H4, 14400000)):
        k = np.searchsorted(B[:, 0], t - ms)        # csak a lezárt gyertyák
        for i in range(max(2, k - 400), k):
            if B[i, 3] > B[i - 2, 2]: z = (B[i - 2, 2], B[i, 3], B[i, 0], ms)
            elif B[i, 2] < B[i - 2, 3]: z = (B[i, 2], B[i - 2, 3], B[i, 0], ms)
            else: continue
            j0 = np.searchsorted(T5, B[i, 0] + ms); j1 = np.searchsorted(T5, t)
            if j1 > j0 and (b5[j0:j1, 3].min() <= z[0] and b5[j0:j1, 2].max() >= z[1]): continue   # már kitöltődött
            G.append(z)
    return G
def candles(ax, B, w):
    for x, r in enumerate(B):
        col = '#26a69a' if r[4] >= r[1] else '#ef5350'
        ax.vlines(x, r[3], r[2], color=col, lw=0.8)
        ax.add_patch(plt.Rectangle((x - w / 2, min(r[1], r[4])), w, max(abs(r[4] - r[1]), 1e-9), color=col))
D = json.load(open(DUMP)); TR = [t for t in D['trades'] if t['exits']]
def kat(t):
    w = t['exits'][0]['why']
    if t['ndca'] >= 3 or w.startswith('vész') or w.startswith('LIKV'): return 'rossz'
    if t['ndca'] >= 1: return 'közepes'
    return 'jó'
random.seed(16)
by = {'jó': [], 'közepes': [], 'rossz': []}
for t in TR: by[kat(t)].append(t)
pick = random.sample(by['jó'], min(40, len(by['jó']))) + random.sample(by['közepes'], min(30, len(by['közepes']))) + random.sample(by['rossz'], min(30, len(by['rossz'])))
pick = pick[:N]; random.shuffle(pick)
key = []
for n, t in enumerate(pick, 1):
    te = t['from']; e = t['legs'][0]['p']; d = t['dir']
    k15 = np.searchsorted(M15[:, 0], te - 900000, side='right'); A = M15[max(0, k15 - 160):k15]
    k4 = np.searchsorted(H4[:, 0], te - 14400000, side='right'); B = H4[max(0, k4 - 90):k4]
    fig = plt.figure(figsize=(13, 6.2), dpi=80); gs = fig.add_gridspec(4, 2, width_ratios=[1.35, 1], hspace=0.05)
    ax = fig.add_subplot(gs[:3, 0]); av = fig.add_subplot(gs[3, 0], sharex=ax); a4 = fig.add_subplot(gs[:, 1])
    candles(ax, A, 0.6); av.bar(range(len(A)), A[:, 5], color=['#26a69a' if r[4] >= r[1] else '#ef5350' for r in A], width=0.7)
    x1 = len(A) + 6
    ax.hlines(e, len(A) - 1, x1, color='#2962FF', lw=1.5); ax.annotate(f"belépő {'LONG' if d > 0 else 'SHORT'} {e:.2f}", (x1, e), fontsize=9, color='#2962FF', va='center')
    ax.hlines(t['tp0'], len(A) - 1, x1, color='#2e7d32', lw=1.2, ls='--'); ax.annotate(f"cél {t['tp0']:.2f}", (x1, t['tp0']), fontsize=9, color='#2e7d32', va='center')
    for k, L in enumerate(t['legs'][1:3], 1):
        ax.hlines(L['p'], len(A) - 1, x1, color='#999', lw=0.8, ls=':'); ax.annotate(f"DCA{k} {L['p']:.2f}", (x1, L['p']), fontsize=8, color='#777', va='center')
    lo = min(A[:, 3].min(), t['tp0'], t['legs'][2]['p']); hi = max(A[:, 2].max(), t['tp0'], t['legs'][2]['p'])
    ax.set_ylim(lo - 0.01 * hi, hi * 1.01); ax.set_xlim(-1, x1 + 9); ax.grid(alpha=0.2)
    ax.set_title(f"#{n}  15m · {t['name']}", fontsize=11, loc='left'); plt.setp(ax.get_xticklabels(), visible=False); av.set_yticks([])
    candles(a4, B, 0.6)
    for g in gaps_at(te):
        if B[:, 3].min() * 0.9 <= g[0] <= B[:, 2].max() * 1.1:
            x0 = max(0, np.searchsorted(B[:, 0], g[2]))
            a4.add_patch(plt.Rectangle((x0, g[0]), len(B) + 3 - x0, g[1] - g[0], color='#FFB300' if g[3] == 14400000 else '#90CAF9', alpha=0.35, lw=0))
    a4.hlines(e, 0, len(B) + 3, color='#2962FF', lw=1); a4.set_xlim(-1, len(B) + 4); a4.grid(alpha=0.2)
    a4.set_title('4h · nyitott rések: narancs 4h, kék 1h', fontsize=10, loc='left'); a4.set_xticks([])
    fig.savefig(f"{OUT}/{n:03d}.png", bbox_inches='tight'); plt.close(fig)
    key.append({'n': n, 'id': t['id'], 'from': te, 'name': t['name'], 'dir': d, 'kat': kat(t), 'ndca': t['ndca'], 'exit': t['exits'][0]['why'],
                'eredmény': round(sum(x['pnl'] - x['fee'] for x in t['exits']) - sum(f['fee'] for f in t['fills']), 2)})
json.dump(key, open(f"{OUT}/kulcs.json", 'w'), ensure_ascii=False, indent=0)
print(len(key), 'kép;', {k: sum(1 for x in key if x['kat'] == k) for k in ('jó', 'közepes', 'rossz')})
