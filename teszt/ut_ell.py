# független újraszámolás: más kód (1h gyertyákból, nem 5m-ből; a jövő 72 óra max/min-jével), FIB és MINTA½ szintekre, felfelé és lefelé
import json, numpy as np, pandas as pd
D=json.load(open('data/h24-hype.json'))['b5']; df=pd.DataFrame(D,columns=['t','o','h','l','c','v'][:len(D[0])])
df['H']=df.t//3600000*3600000; h1=df.groupby('H').agg(h=('h','max'),l=('l','min'))
H=h1.h.values; L=h1.l.values; idx={t:i for i,t in enumerate(h1.index.values)}
fmax=pd.Series(H[::-1]).rolling(72,min_periods=1).max().values[::-1]; fmin=pd.Series(L[::-1]).rolling(72,min_periods=1).min().values[::-1]
rows=[json.loads(l) for l in open('/tmp/ut/h24.jsonl')]
for fam in ('FIB','MINTA½','CRT','LIQ'):
  hit=ctl=n=0
  for r in rows[0:len(rows)-200:4]:
    i=idx.get(r['t']); 
    if i is None: continue
    c=r['c']; ps=[p for p,k in r['L'] if k==fam]+([ (b+t)/2 for b,t,k in r['Z'] if k==fam])
    up=[p for p in ps if c*1.01<p<c*1.08]
    if not up: continue
    p=min(up); n+=1; hit+= fmax[i]>=p
    ctl+= int(fmax[i]>=c*(1+0.7*(p/c-1))) + int(fmax[i]>=c*(1+1.3*(p/c-1)))
  print(fam,'felfelé: eléri', round(100*hit/n,1),'% kontroll',round(50*ctl/n,1),'% n',n)
