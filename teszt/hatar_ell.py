# Független ellenőrzés: egy adott árszinten hány külön "érintés-fordulás" volt.
# Érintés: a gyertya kanóca a szint ±tol-on belül ér, és a záró a szint ugyanazon oldalán marad, ahonnan jött;
# fordulás: a következő 24 gyertyán belül az ár >=1.5%-ot távolodik a szinttől ugyanarra az oldalra. Epizódok közt >=12 gyertya.
import json,sys,random
e=sys.argv[1]; lv=[float(x) for x in sys.argv[2].split(',')]; tol=0.004
B=json.load(open(f'data/h24-{e}.json'))['b1h']
def meres(L):
  db=ford=0; last=-99
  for i in range(1,len(B)-24):
    o,h,l,c=B[i][1:5]
    if i-last<12: continue
    if B[i-1][4]>L and l<=L*(1+tol) and c>L:   # felülről, támasz
      last=i; db+=1
      if max(b[2] for b in B[i+1:i+25])>=L*1.015 and min(b[3] for b in B[i+1:i+25])>L*(1-0.01): ford+=1
    elif B[i-1][4]<L and h>=L*(1-tol) and c<L: # alulról, ellenállás
      last=i; db+=1
      if min(b[3] for b in B[i+1:i+25])<=L*0.985 and max(b[2] for b in B[i+1:i+25])<L*1.01: ford+=1
  return db,ford
for L in lv:
  d,f=meres(L); print(L,'érintés',d,'fordult',f)
random.seed(1); R=[]
for _ in range(40):
  L=random.choice(lv)*random.uniform(0.93,1.07); R.append(meres(L))
print('véletlen szintek átlag: érintés %.1f fordult %.1f arány %.0f%%'%(sum(r[0] for r in R)/40,sum(r[1] for r in R)/40,100*sum(r[1] for r in R)/max(1,sum(r[0] for r in R))))
