import json, numpy as np, pandas as pd, itertools
D = json.load(open("/tmp/mo_raw.json"))
FIL = ["nincs","volumen","trend irányában","trend ellen","nagyobb idősík irányában","söprés után","kulcsszintnél (VSR)","RSI-kimerülés","killzone-időben"]
HZ = [1, 4, 24]
def prep(rows):
    df = pd.DataFrame(rows)
    for k, h in enumerate(HZ): df[f"r{h}"] = df.r.map(lambda a: a[k])
    for f in FIL: df[f] = df.fl.map(lambda a, f=f: f in a)
    return df
R = prep(D["real"]); M = prep(D["mir"])
def st(x):
    x = x.dropna()
    if len(x) < 2: return len(x), np.nan, np.nan
    return len(x), x.mean(), x.mean() / (x.std(ddof=1) / np.sqrt(len(x)))
keep = []; allg = []
Mg = {k: g for k, g in M.groupby(["tf", "g"])}
for (tf, g), G in R.groupby(["tf", "g"]):
    best = None
    for f, h, s in itertools.product(FIL, HZ, (1, -1)):
        sub = G[G[f]]; y1 = sub[sub.y == 1][f"r{h}"] * s
        n1, m1, t1 = st(y1)
        if n1 >= 20 and t1 == t1 and (best is None or t1 > best[3]): best = (f, h, s, t1, m1, n1)
    rec = {"tf": tf, "minta": g, "n": len(G)}
    if best and best[3] >= 2.5:
        f, h, s, t1, m1, n1 = best; sub = G[G[f]]
        n2, m2, t2 = st(sub[sub.y == 2][f"r{h}"] * s)
        mg = Mg.get((tf, g)); nm, mm, tm = st(mg[mg[f]][f"r{h}"] * s) if mg is not None else (0, np.nan, np.nan)
        na, ma, ta = st(sub[f"r{h}"] * s)
        rec.update(szűrő=f, hz=h, irány="fordítva" if s < 0 else "eredeti", n1=n1, bp1=m1, t1=t1, n2=n2, bp2=m2, t2=t2, n_tük=nm, bp_tük=mm, t_tük=tm, n_össz=na, bp_össz=ma)
        rec["marad"] = bool(n2 >= 15 and m2 > 0 and t2 >= 2 and nm >= 20 and mm > 0 and tm >= 2)
    else: rec["marad"] = False
    # második út: az eredeti minta szűrő nélkül (csak a horizont és az irány választás az 1. évben)
    if not rec["marad"]:
        b2 = None
        for h, s in itertools.product(HZ, (1, -1)):
            n1, m1, t1 = st(G[G.y == 1][f"r{h}"] * s)
            if n1 >= 20 and t1 == t1 and (b2 is None or t1 > b2[2]): b2 = (h, s, t1, m1, n1)
        if b2 and b2[2] >= 2.0:
            h, s, t1, m1, n1 = b2; n2, m2, t2 = st(G[G.y == 2][f"r{h}"] * s); mg = Mg.get((tf, g))
            nm, mm, tm = st(mg[f"r{h}"] * s) if mg is not None else (0, np.nan, np.nan); na, ma, ta = st(G[f"r{h}"] * s)
            if n2 >= 15 and m2 > 0 and t2 >= 2 and nm >= 20 and mm > 0 and tm >= 2:
                rec.update(szűrő="nincs (eredeti)", hz=h, irány="fordítva" if s < 0 else "eredeti", n1=n1, bp1=m1, t1=t1, n2=n2, bp2=m2, t2=t2, n_tük=nm, bp_tük=mm, t_tük=tm, n_össz=na, bp_össz=ma, marad=True)
    allg.append(rec)
A = pd.DataFrame(allg); A.to_csv("/home/claude/meres/mintaopt.csv", index=False)
pd.set_option("display.width", 260); pd.set_option("display.max_rows", 400)
print("csoportok:", len(A), " 1. évben jelölt:", A.szűrő.notna().sum(), " marad:", A.marad.sum())
K = A[A.marad].sort_values("t2", ascending=False)
print(K[["tf","minta","szűrő","hz","irány","n_össz","bp_össz","bp1","t1","bp2","t2","bp_tük","t_tük"]].round(1).to_string(index=False))

print("\n--- Turtle / 3 Drive / FVG sorok ---")
print(A[A.minta.str.contains("Turtle|3 Drive|FVG")][["tf","minta","n","szűrő","hz","irány","t1","t2","t_tük","marad"]].round(1).to_string(index=False))
