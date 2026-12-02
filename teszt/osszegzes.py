# A sim18.mjs DUMP-kimeneteinek összegzése: python3 teszt/osszegzes.py base p06 …  (a /tmp/g_<név>.json fájlokból)
import json,sys,datetime as dt
C=dt.datetime(2025,6,8,4,tzinfo=dt.timezone.utc).timestamp()*1000
import os; B=json.load(open(os.environ.get('DATA','/home/claude/szezso/data/h24-hype.json')))['b1h']
f=lambda t: dt.datetime.fromtimestamp(t/1000,dt.timezone.utc).strftime('%Y-%m-%d')
print('változat | nettó | régi 6 hó | 18 hó | legrosszabb nyitott $ | a tőke %-ában (mikor) | likv.')
for n in sys.argv[1:]:
  d=json.load(open(f'/tmp/g_{n}.json'));ev=sorted(d['events'],key=lambda e:e['t']);tr=d['trades']
  net=sum(e['pnl'] for e in ev);old=sum(e['pnl'] for e in ev if e['t']<C)
  j=0;real=0;W=(0,0,0)
  # nyitott kereskedések 1h-nként (gyorsítás: csak a releváns kereskedések)
  act=[]
  for t in tr:
    fs=sorted(t['fills'],key=lambda x:x['t']); t['_s']=fs[0]['t']; t['_e']=t.get('closeT') or 9e18
  tr.sort(key=lambda t:t['_s']); k=0; live=[]
  for b in B:
    te=b[0]+3599999
    while j<len(ev) and ev[j]['t']<=te: real+=ev[j]['pnl']; j+=1
    while k<len(tr) and tr[k]['_s']<=te: live.append(tr[k]); k+=1
    live=[t for t in live if t['_e']>=b[0]]
    u=0
    for t in live:
      fs=[x for x in t['fills'] if x['t']<=te]; q=sum(x['qty'] for x in fs)-sum(x['qty'] for x in t['exits'] if x['t']<b[0])
      if q<=0: continue
      avg=sum(x['qty']*x['p'] for x in fs)/sum(x['qty'] for x in fs); u+=t['dir']*((b[3] if t['dir']>0 else b[2])-avg)*q
    eq=102000+real
    if u/eq<W[1]: W=(u,u/eq,b[0])
  print(f"{n} | {net:+,.0f} | {old:+,.0f} | {net-old:+,.0f} | {W[0]:,.0f} | {W[1]*100:.0f} % ({f(W[2])}) | {len(d['liqs'] or [])}")
