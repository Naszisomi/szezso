# Order flow jelek mérése (2026-12-10): a robot naplójából (robot/data/of-jelek.jsonl) és a nyers 5 perces vödrökből
#  (robot/data/of-<instId>-5m.jsonl). Jelenként: a jel irányában mért hozam +15 perc / +1 óra / +4 óra múlva, és a találati arány.
# Használat (Soma gépén vagy a letöltött fájlokkal): python3 teszt/of_meres.py robot/data
import sys, json, os, glob, collections, statistics as S
d = sys.argv[1] if len(sys.argv) > 1 else "robot/data"
px = {}
for f in glob.glob(os.path.join(d, "of-*-5m.jsonl")):
    inst = os.path.basename(f)[3:-9]; px[inst] = {}
    for l in open(f):
        try: b = json.loads(l); px[inst][b["t"]] = b["c"]
        except Exception: pass
sig = [json.loads(l) for l in open(os.path.join(d, "of-jelek.jsonl"))]
TFMS = {"5m": 300000, "15m": 900000, "1h": 3600000}
agg = collections.defaultdict(lambda: {m: [] for m in (15, 60, 240)})
for e in sig:
    P = px.get(e["inst"], {}); t0 = e["t"] + TFMS[e["tf"]] - 300000      # a jel gyertyájának utolsó 5 perce
    c0 = P.get(t0)
    if not c0: continue
    for m in (15, 60, 240):
        c1 = P.get(t0 + m * 60000)
        if c1: agg[(e["tf"], e["k"])][m].append(e["dir"] * (c1 / c0 - 1) * 100)
print(f"{'idősík · jel':48s} {'n':>4s}  {'+15p átl. / talál.':>20s}  {'+1ó':>18s}  {'+4ó':>18s}")
for k, v in sorted(agg.items(), key=lambda kv: -len(kv[1][60])):
    f = lambda a: f"{S.mean(a):+.2f}% / {100*sum(x>0 for x in a)/len(a):3.0f}%" if a else "–"
    print(f"{k[0]+' · '+k[1]:48s} {len(v[60]):4d}  {f(v[15]):>20s}  {f(v[60]):>18s}  {f(v[240]):>18s}")
