# Lélektani határok: árak, ahol az ár többször fordult (kanóc-fordulópontok klaszterei).
# Használat: python3 teszt/hatarok.py hype|btc [tf=4h] [tol=0.004] [k=3]
import json, sys
eszk = sys.argv[1]; tf = sys.argv[2] if len(sys.argv) > 2 else 'b4h'
TOL = float(sys.argv[3]) if len(sys.argv) > 3 else 0.004   # klaszter-szélesség (relatív)
K = int(sys.argv[4]) if len(sys.argv) > 4 else 3           # fordulópont: k gyertya mindkét oldalon
J = json.load(open(f'data/h24-{eszk}.json'))
if tf in J: B = J[tf]
else:  # 4h a 1h-ból (UTC 4 órás blokkok)
    B = []
    for b in J['b1h']:
        k = b[0] // 14400000
        if B and B[-1][6] == k: x = B[-1]; x[2] = max(x[2], b[2]); x[3] = min(x[3], b[3]); x[4] = b[4]
        else: B.append([b[0], b[1], b[2], b[3], b[4], 0, k])
H = [b[2] for b in B]; L = [b[3] for b in B]; n = len(B)
piv = []  # (ár, típus, index)
for i in range(K, n - K):
    if H[i] == max(H[i-K:i+K+1]): piv.append((H[i], 'csúcs', i))
    if L[i] == min(L[i-K:i+K+1]): piv.append((L[i], 'alj', i))
piv.sort()
# mohó klaszterezés: rendezett árak, új klaszter, ha > TOL a klaszter első elemétől
kl = []
for p in piv:
    if kl and p[0] <= kl[-1][0][0] * (1 + TOL): kl[-1].append(p)
    else: kl.append([p])
out = []
for c in kl:
    if len(c) < 3: continue
    ar = sorted(x[0] for x in c)[len(c)//2]
    cs = sum(1 for x in c if x[1] == 'csúcs'); al = len(c) - cs
    out.append(dict(ar=ar, db=len(c), csucs=cs, alj=al, elso=B[min(x[2] for x in c)][0], utolso=B[max(x[2] for x in c)][0]))
json.dump(out, open(f'/tmp/hatar_{eszk}_{tf}.json', 'w'))
print(len(out), 'határ', eszk, tf, 'utolsó ár', B[-1][4])
