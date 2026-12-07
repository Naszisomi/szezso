# a független ellenőrző a csomag mind a tíz dumpjára: chk.sh <dir> <kezdőtőke>
D=$1; B=${2:-51000}; cd /home/claude/szezso
for pair in "valós_18_hó:data/h18-hype.json" "valós_2_év:data/h24-hype.json" "mélyebb_zuhanás_61_:data/stressz/h24-m119.json" "tükrözött_piac:data/stressz/h24-tukor.json" "A_a_rajz:data/stressz/fk-a.json" "B_disztribúció_mosttól:data/stressz/fk-b.json" "B2_re_akkumuláció_mosttól:data/stressz/fk-b2.json" "B_a_SOW_után_friss_tőke_:data/stressz/fk-b.json" "B_az_UT_után_disztribúció:data/stressz/fk-b.json" "B2_az_UT_után_re_akkumuláció:data/stressz/fk-b2.json" "C1R_SOW_38_reakk:data/stressz/fk-c1r.json" "C1D_SOW_38_disztribúció:data/stressz/fk-c1d.json" "C2R_SOW_54_reakk:data/stressz/fk-c2r.json" "C2D_SOW_54_disztribúció:data/stressz/fk-c2d.json"; do
  n=${pair%%:*}; f=${pair#*:}; j=$(ls $D 2>/dev/null | python3 -c "import sys,re; n='$n'; k=[l.strip() for l in sys.stdin if re.sub(r'[^A-Za-z0-9]+','_',l.strip())[:len(re.sub(r'[^A-Za-z0-9]+','_',n))-2]==re.sub(r'[^A-Za-z0-9]+','_',n)[:len(re.sub(r'[^A-Za-z0-9]+','_',n))-2]]; print(k[0] if k else '')")
  [ -z "$j" ] && { echo "$n: nincs dump"; continue; }
  r=$(python3 teszt/ellenor.py $D/$j $f $B 2>&1 | grep -A8 "HIBÁK\|Nincs eltérés" | grep -v "ár a gyertyán kívül" | tr '\n' ' ' | cut -c1-250); echo "$n: $r"
done
