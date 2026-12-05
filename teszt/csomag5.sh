#!/bin/sh
# A rácsstratégia v5 a tíz piaci változaton (teszt/racs5.py). Használat: sh teszt/csomag5.sh név '{"kulcs":érték}'
N=$1; SET=$2; NOW=$(python3 -c "import json;print(int(json.load(open('data/h24-hype.json'))['b5'][-1][0])+300000)")
SOW=$(python3 -c "import pandas as pd;print(pd.Timestamp('2027-08-28',tz='UTC').value//10**6)"); UT=$(python3 -c "import pandas as pd;print(pd.Timestamp('2028-01-02',tz='UTC').value//10**6)")
ARGS=""; if [ -n "$SET" ]; then for kv in $(python3 -c "import json,sys;d=json.loads(sys.argv[1]);print(' '.join(k+'='+json.dumps(v,separators=(',',':')) for k,v in d.items()))" "$SET"); do ARGS="$ARGS --set $kv"; done; fi
run(){ echo "$1|$(python3 teszt/${SCRIPT:-racs5}.py $2 $3 $ARGS 2>/dev/null | tail -1)"; }
{
run "valós 18 hó" data/h18-hype.json &
run "valós 2 év" data/h24-hype.json &
wait
run "mélyebb zuhanás" data/stressz/h24-m119.json &
run "tükrözött piac" data/stressz/h24-tukor.json &
wait
run "A: a rajz" data/stressz/fk-a.json "--start $NOW" &
run "B: mosttól" data/stressz/fk-b.json "--start $NOW" &
wait
run "B2: mosttól" data/stressz/fk-b2.json "--start $NOW" &
run "B a SOW után" data/stressz/fk-b.json "--start $SOW" &
wait
run "B az UT után" data/stressz/fk-b.json "--start $UT" &
run "B2 az UT után" data/stressz/fk-b2.json "--start $UT" &
wait
} > /tmp/c5_$N.txt
