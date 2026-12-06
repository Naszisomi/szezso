# A jelrendszer (G1) hasznos típusainak belépési pillanatai a rácsba (Zsófi, 2026-12-06: „a jelzéses alapút ezzel ötvözni”).
# Csak a belépés ideje és iránya jön át (az első töltés utáni 5m gyertya nyitásakor – nem lát a jövőbe); a méret, DCA, TP a rácsé.
# TP: típusonként a valós 2 év köreinek medián első kilépési távolsága (állandó, típusonként egy szám; 0,5–10 % közé szorítva).
#  (A dump „tp” mezője a legextrémebb célt tartja, az nem a valódi első TP.)
# Használat: python3 teszt/zs_jelek.py <G1 dump> <rács-jelek.jsonl> <kimenet.jsonl>
import sys, json, statistics, collections
USE = ('Gyors esés long', 'V-visszapattanás long', 'RSI-KDJ', 'NY PM', 'CME gap long', 'Csésze', 'Reverse', 'Szerkezet', '1D mintacél',
       'TNY', 'Relatív erő long', 'Sell the first bounce', 'Buy the first dip', 'Likviditás')
ref = json.load(open('/tmp/d_RG1/val_s_2_v.json'))['trades']
tpd = collections.defaultdict(list)
for t in ref:
    if t['exits'] and t['fills']: tpd[t['window']].append(abs(t['exits'][0]['p'] / t['fills'][0]['p'] - 1))
TP = {w: min(0.10, max(0.005, statistics.median(v))) for w, v in tpd.items() if v}
out = [json.loads(l) for l in open(sys.argv[2])]
for t in json.load(open(sys.argv[1]))['trades']:
    if not t['fills'] or not t['window'].startswith(USE): continue
    e = t['fills'][0]['p']; d = t['dir']
    out.append({'t': t['fills'][0]['t'] + 300000, 'name': 'JEL: ' + t['window'], 'dir': d, 'entry': e, 'target': e * (1 + d * TP.get(t['window'], 0.02)), 'stop': None})
out.sort(key=lambda s: s['t'])
open(sys.argv[3], 'w').write(''.join(json.dumps(s, ensure_ascii=False) + '\n' for s in out))
print(len(out), 'jel; TP-távolságok:', {k: round(v * 100, 1) for k, v in sorted(TP.items()) if k.startswith(USE)})
