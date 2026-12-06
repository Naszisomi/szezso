# független ellenőrzés: 4h rések az 1h gyertyákból (nem 5m), saját ciklusokkal; csak a 'fordult' arányt számolja színenként
import json
D=json.load(open('data/h24-hype.json')); H1=D['b1h']
G={}
for b in H1:
  k=b[0]//14400000
  if k in G: g=G[k]; g[2]=max(g[2],b[2]); g[3]=min(g[3],b[3]); g[4]=b[4]
  else: G[k]=[b[0],b[1],b[2],b[3],b[4],0]
# indexek: 1h sorszám a 4h gyertya végén
idx={}; 
for n,b in enumerate(H1): idx[b[0]//14400000]=n
K=sorted(G); B=[G[k] for k in K]; E=[idx[k] for k in K]
def crt(x,up): body=abs(x[4]-x[1]); w=(x[2]-x[3])-body; return body>w and ((x[4]>x[1]) if up else (x[4]<x[1]))
cnt={}
for i in range(15,len(B)-3):
  a,c=B[i-1],B[i]; lo1,hi1=sorted((a[1],a[4])); lo2,hi2=sorted((c[1],c[4]))
  if lo2>hi1: up,lo,hi=1,hi1,lo2
  elif hi2<lo1: up,lo,hi=0,hi2,lo1
  else: continue
  # ATR durván: az előző 14 4h gyertya átlagos tartománya
  atr=sum(x[2]-x[3] for x in B[i-14:i])/14
  if hi-lo<0.02*atr: continue
  col=('sárga' if crt(a,1) and crt(c,1) else 'zöld') if up else ('lila' if crt(a,0) and crt(c,0) else 'piros')
  s=E[i+2]+1; r=None
  for j in range(s,min(len(H1),s+7*24*4)):
    x=H1[j]
    if up and x[3]<=hi:
      r=0
      for m in range(j,min(len(H1),j+168)):
        y=H1[m]
        if y[3]<=lo*0.99: break
        if m>j and y[2]>=hi*1.015: r=1; break
      break
    if not up and x[2]>=lo:
      r=0
      for m in range(j,min(len(H1),j+168)):
        y=H1[m]
        if y[2]>=hi*1.01: break
        if m>j and y[3]<=lo*0.985: r=1; break
      break
  if r is None: continue
  cnt.setdefault(col,[0,0]); cnt[col][0]+=1; cnt[col][1]+=r
for k,v in cnt.items(): print('4h',k,'n',v[0],'fordult %.0f%%'%(100*v[1]/v[0]))
