#!/bin/bash
# Céllétra-jelek a rácsszimulátorban, a tíz piacon (a zs_csomag.sh mintájára, jelfájl: /tmp/lj/<adat>.letra.jsonl)
cd /home/claude/szezso; N=$1; mkdir -p /tmp/zs/d_$N
NOW=$(python3 -c "import json;print(json.load(open('data/h24-hype.json'))['b5'][-1][0]+300000)")
SOW=$(python3 -c "import datetime as D;print(int(D.datetime(2027,8,28,tzinfo=D.timezone.utc).timestamp()*1000))")
UT=$(python3 -c "import datetime as D;print(int(D.datetime(2028,1,2,tzinfo=D.timezone.utc).timestamp()*1000))")
while IFS='|' read n f s st; do
  r=$(python3 teszt/zs_racs.py $f /tmp/lj/$s.letra.jsonl $st 1 ${VESZ:-0} /tmp/zs/d_$N/$s-$st.json)
  c=$(python3 teszt/zs_ellenor.py $f /tmp/zs/d_$N/$s-$st.json | tail -1)
  echo "$n|$r|$c"
done <<L
valós 18 hó|data/h18-hype.json|h18-hype|0
valós 2 év|data/h24-hype.json|h24-hype|0
mélyebb zuhanás|data/stressz/h24-m119.json|h24-m119|0
tükör|data/stressz/h24-tukor.json|h24-tukor|0
A: a rajz|data/stressz/fk-a.json|fk-a|$NOW
B: mosttól|data/stressz/fk-b.json|fk-b|$NOW
B2: mosttól|data/stressz/fk-b2.json|fk-b2|$NOW
B: a SOW után|data/stressz/fk-b.json|fk-b|$SOW
B: az UT után|data/stressz/fk-b.json|fk-b|$UT
B2: az UT után|data/stressz/fk-b2.json|fk-b2|$UT
L
