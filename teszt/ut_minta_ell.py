# független újraszámolás (másik kód): 1h gyertyák, ciklus nélküli numpy-keresés helyett egyszerű Python-bejárás
import json,collections
D=json.load(open('data/h24-hype.json'))['b5']
H={}
for r in D:
    t=r[0]//3600000*3600000; g=H.get(t)
    if g is None: H[t]=[r[2],r[3],r[4]]
    else: g[0]=max(g[0],r[2]); g[1]=min(g[1],r[3]); g[2]=r[4]
ts=sorted(H); pos={t:i for i,t in enumerate(ts)}
ev=[json.loads(l) for l in open('/tmp/ut/minta_h24.jsonl')]; last={}; out=collections.defaultdict(lambda:[0,0,0.0])
half=ev[len(ev)//2]['t']
for e in ev:
    k=(e['tf'],e['name'],e['dir'])
    if k in last and e['t']-last[k]<86400000: continue
    last[k]=e['t']
    d,c,tgt,stop=e['dir'],e['c'],e['tgt'],e['stop']
    if stop is None or d*(tgt-c)<=0.01*c or d*(c-stop)<=0.002*c or abs(tgt/c-1)>0.4: continue
    i=pos.get(e['t']); 
    if i is None or i+14*24>=len(ts): continue
    hp=c+0.5*(tgt-c); res=None
    for j in range(i,i+14*24):
        h,l,_=H[ts[j]]
        hitS = l<=stop if d>0 else h>=stop
        hitH = h>=hp if d>0 else l<=hp
        if hitS: res=False; break      # pesszimista: azonos órán a stop előbb
        if hitH: res=True; break
    if res is None: continue
    g=e['tf'] if e['tf'] in('1h','4h') else '1D/1W'; p=1 if e['t']<half else 2
    o=out[(g,p)]; o[0]+=res; o[1]+=1; o[2]+=abs(c-stop)/(abs(hp-c)+abs(c-stop))
for k in sorted(out): o=out[k]; print(k, f"fél hatótáv bejött {100*o[0]/o[1]:.1f} %  távolság szerint {100*o[2]/o[1]:.1f} %  n {o[1]}")
