#!/bin/bash
# Zsófi rácsa a tíz piacon. Használat: env BASE=80 ANCHOR=2 NOREP=ut20 bash teszt/zs_csomag.sh <név>
cd /home/claude/szezso; N=$1; mkdir -p /tmp/zs/d_$N
NOW=$(python3 -c "import json;print(json.load(open('data/h24-hype.json'))['b5'][-1][0]+300000)")
SOW=$(python3 -c "import datetime as D;print(int(D.datetime(2027,8,28,tzinfo=D.timezone.utc).timestamp()*1000))")
UT=$(python3 -c "import datetime as D;print(int(D.datetime(2028,1,2,tzinfo=D.timezone.utc).timestamp()*1000))")
while IFS='|' read n f s st g; do
  SIGF=/tmp/zs/$s.klassz.jsonl
  if [ "$JEL" = "1" ]; then SIGF=/tmp/zs/$s-$st.komb.jsonl; [ -f $SIGF ] || python3 teszt/zs_jelek.py "/tmp/d_RG1/$g" /tmp/zs/$s.klassz.jsonl $SIGF > /dev/null; fi
  r=$(python3 teszt/zs_racs.py $f $SIGF $st 1 ${VESZ:-0} /tmp/zs/d_$N/$s-$st.json)
  c=$(python3 teszt/zs_ellenor.py $f /tmp/zs/d_$N/$s-$st.json | tail -1)
  echo "$n|$r|$c"
done <<L
valós 18 hó|data/h18-hype.json|h18-hype|0|val_s_18_h_.json
valós 2 év|data/h24-hype.json|h24-hype|0|val_s_2_v.json
mélyebb zuhanás|data/stressz/h24-m119.json|h24-m119|0|m_lyebb_zuhan_s_61_.json
tükör|data/stressz/h24-tukor.json|h24-tukor|0|t_kr_z_tt_piac.json
A: a rajz|data/stressz/fk-a.json|fk-a|$NOW|A_a_rajz.json
B: mosttól|data/stressz/fk-b.json|fk-b|$NOW|B_disztrib_ci_mostt_l.json
B2: mosttól|data/stressz/fk-b2.json|fk-b2|$NOW|B2_re_akkumul_ci_mostt_l.json
B: a SOW után|data/stressz/fk-b.json|fk-b|$SOW|B_a_SOW_ut_n_friss_t_ke_.json
B: az UT után|data/stressz/fk-b.json|fk-b|$UT|B_az_UT_ut_n_disztrib_ci_.json
B2: az UT után|data/stressz/fk-b2.json|fk-b2|$UT|B2_az_UT_ut_n_re_akkumul_ci_.json
L
