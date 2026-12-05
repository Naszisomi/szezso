# Tükrözött piac (stresszpróba): minden ár p → C / p (logaritmikus tükör: az emelkedésből ugyanakkora arányú esés lesz és
#  fordítva; a csúcs és az alj helyet cserél), a volumen változatlan. C = a legkisebb és a legnagyobb ár szorzata, így a tükrözött
#  piac PONTOSAN ugyanabban az ártartományban mozog (a fix $-os DCA-távolságok miatt ez fontos). Mind a HYPE, mind a BTC tükrözve (a BTC-alapú jelek ott is fordítva jeleznek).
# Használat: python3 teszt/tukor.py data/h24-hype.json data/stressz/h24-tukor.json
#            python3 teszt/tukor.py data/h24-btc.json data/stressz/btc-mirror.json
import sys, json
src, dst = sys.argv[1], sys.argv[2]
D = json.load(open(src))
def mir(arr, C):
    for x in arr: o, h, l, c = x[1:5]; x[1:5] = [C / o, C / l, C / h, C / c]
b = D.get('b5') or D.get('b1h'); C = min(x[3] for x in b) * max(x[2] for x in b)
for k in ('b5', 'b1h', 'b4h', 'd1'):
    if k in D: mir(D[k], C)
json.dump(D, open(dst, 'w'), separators=(',', ':'))
print('tükör kész, C =', round(C, 2))
