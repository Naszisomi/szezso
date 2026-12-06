import sys,json,numpy as np,collections
exec(open('teszt/ut_minta.py').read().split("R = collections")[0].replace("sys.argv[1]","SRCF").replace("sys.argv[2]","EVF"),{**globals(),'SRCF':sys.argv[1],'EVF':sys.argv[2]}) if False else None
SRCF,EVF=sys.argv[1],sys.argv[2]
b5=np.array(json.load(open(SRCF))['b5'],float); T5=b5[:,0].astype(np.int64)
ev=[json.loads(l) for l in open(EVF)]; last={}; E=[]
for e in ev:
    k=(e['tf'],e['name'],e['dir'])
    if k in last and e['t']-last[k]<24*3600000: continue
    last[k]=e['t']; E.append(e)
half_t=ev[len(ev)//2]['t']; MAXB=14*24*12
res=collections.defaultdict(lambda:[[],[]])
for e in E:
    d=e['dir']; c=e['c']; trig,tgt,stop=e['trig'],e['tgt'],e['stop']
    if stop is None or d*(tgt-c)<=0.01*c or d*(c-stop)<=0.002*c or abs(tgt/c-1)>0.4: continue
    j0=np.searchsorted(T5,e['t']); seg=b5[j0:j0+MAXB]
    if len(seg)<MAXB//2: continue
    risk=abs(c-stop); g=e['tf'] if e['tf'] in('1h','4h') else '1D/1W'; part=1 if e['t']<half_t else 2
    # A: tart a célig vagy a stopig (14 nap után piaci záró)
    def hold(s):
        for j in range(len(s)):
            h,l=s[j,2],s[j,3]
            if (d>0 and l<=stop) or (d<0 and h>=stop): return -1.0, j
            if (d>0 and h>=tgt) or (d<0 and l<=tgt): return abs(tgt-c)/risk, j
        return d*(s[-1,4]-c)/risk, len(s)-1
    rA,_=hold(seg)
    # B: ugyanaz, de az első 1h törzszárásnál a vonalon túl kiszáll az 1h záróáron
    rB=None
    for j in range(11,len(seg),12):
        sub=seg[:j+1]; ra,ja=hold(sub)
        if ja<j and (ra==-1.0 or ra>0 and abs(ra-abs(tgt-c)/risk)<1e-9): rB=ra; break
        if d*(seg[j,4]-trig)<0: rB=d*(seg[j,4]-c)/risk; break
    if rB is None: rB=rA
    res[(g,part)][0].append(rA); res[(g,part)][1].append(rB)
for k in sorted(res):
    A,B=res[k]; print(f"{k[0]:6s} {k[1]}. fél  tartva a célig/stopig: {np.mean(A):+.3f} R   kiszállás törzszárásnál: {np.mean(B):+.3f} R   n {len(A)}")
