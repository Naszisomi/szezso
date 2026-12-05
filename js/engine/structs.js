// Szerkezet-olvasó (Zsófi, 2026-12-04 – „ugyanazt a szerkezetet egyszerre több mintaként olvasom”):
//  Egy ármozgást nem egyetlen mintaként címkéz, hanem felsorolja az összes lehetséges értelmezését, mindegyiket a saját
//  kulcsszintjével (nyakvonal, perem, vonal), céljával és érvénytelenítő szintjével, több idősíkon (1h, 4h, 1D):
//   • dupla alj / Ádám & Éva (éles első, kerek második alj) • fordított fej-váll ferde nyakvonallal (a nyakvonal irányt ad)
//   • csésze füllel (TP1 = fül alja + a jobb perem és az alj távja, TP2 = fül alja + a bal perem és az alj távja)
//   • inverz Ádám & Éva: söprés a csésze alja alatt, visszazárás • ék / csatorna / háromszög az utolsó csúcsokra és aljakra
//     (a csatorna szélén a vonal-reteszt TP vagy reverse) • zászló / zászlócska (rúd + szűkülő konszolidáció)
//   • Elliott 1–5 (a 4. hullámból az 5. célja; a kész 5 hullám után ABC-korrekció) – ez gyakran egybeesik a fej-vállal.
//  Minden minta bikás logikával van megírva; a medvés változat ugyanez a tükrözött (−ár) sorozaton – minden mintának van inverze.
//  Az idősíkok értelmezései összeadódnak: irány-pontszám (1h 1, 4h 2, 1D 3; kitört minta 1,5×), a legextrémebb cél mindkét
//  irányba, és az egybeeső célok (1 ATR-en belül) – Zsófi: „mindig kell a legextrémebb táv”.
//  Csak lezárt gyertyák, csak megerősített pivotok + a futó szélsőérték: előretekintés nincs (a szimuláció is ezt használja).

// heti gyertyák a napiakból (hétfőtől)
export function aggregateWeek(D) { const out = []; for (const b of D) { const d = new Date(b.t), k = b.t - ((d.getUTCDay() + 6) % 7) * 86400000 - (b.t % 86400000), g = out[out.length - 1];
    if (!g || g.t !== k) out.push({ t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v || 0; } } return out; }
export function aggregate(bars, sec) {
  const out = [], ms = sec * 1000;
  for (const b of bars) { const k = b.t - (b.t % ms), g = out[out.length - 1];
    if (!g || g.t !== k) out.push({ t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0, done: b.done });
    else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v || 0; g.done = b.done; } }
  return out;
}
export function atrW(B, n = 14) {
  const out = new Array(B.length); let a = null;
  for (let i = 0; i < B.length; i++) { const pc = i ? B[i - 1].c : B[0].c, tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - pc), Math.abs(B[i].l - pc)); a = a == null ? tr : a + (tr - a) / n; out[i] = a; }
  return out;
}
// cikcakk-pivotok (k ATR fordulat); c = az a gyertya, amelyen a pivot megerősödött
export function zigPivots(B, A, k = 2) {
  const piv = []; let d = 0, ext = B[0].h, ei = 0, lo = B[0].l, li = 0;
  for (let i = 0; i < B.length; i++) { const h = B[i].h, l = B[i].l;
    if (d >= 0) { if (h >= ext) { ext = h; ei = i; } if (ext - l >= k * A[i]) { piv.push({ hi: true, i: ei, p: ext, c: i }); d = -1; ext = l; ei = i; continue; } }
    if (d <= 0) { if (d === 0 && l <= lo) { lo = l; li = i; }
      if (d === -1 && l <= ext) { ext = l; ei = i; }
      if (d === -1 && h - ext >= k * A[i]) { piv.push({ hi: false, i: ei, p: ext, c: i }); d = 1; ext = h; ei = i; } } }
  return piv;
}
const fit = pts => { const n = pts.length, mx = pts.reduce((a, q) => a + q.i, 0) / n, my = pts.reduce((a, q) => a + q.p, 0) / n; let sxy = 0, sxx = 0;
  for (const q of pts) { sxy += (q.i - mx) * (q.p - my); sxx += (q.i - mx) ** 2; } const s = sxx ? sxy / sxx : 0; return { s, b: my - s * mx, at: x => s * x + my - s * mx }; };

// bikás értelmezések egy (esetleg tükrözött) pivotsoron. Q: váltakozó pivotok (az utolsó lehet a futó szélsőérték), px: utolsó záró
function bullReads(Q, i, a, px, add, trend = 0) {
  const n = Q.length; if (n < 3) return;
  const lows = Q.filter(q => !q.hi), highs = Q.filter(q => q.hi);
  // 1) dupla alj / Ádám & Éva
  if (!Q[n - 1].hi && n >= 3) { const L2 = Q[n - 1], H = Q[n - 2], L1 = Q[n - 3], mn = Math.min(L1.p, L2.p), hg = H.p - mn;
    if (hg >= 2 * a && Math.abs(L1.p - L2.p) <= Math.max(0.5 * a, 0.12 * hg)) { const w1 = Math.abs(H.i - L1.i), w2 = Math.max(1, i - H.i);
      add({ name: w2 >= 1.8 * w1 ? "Ádám & Éva" : "Dupla alj", dir: 1, state: px > H.p ? "kitört" : "alakul", trigger: H.p, target: H.p + hg, stop: mn - 0.2 * a,
        lines: [[L1.i, L1.p, L2.i, L2.p], [H.i, H.p, i, H.p]], key: "nyakvonal" }); } }
  if (Q[n - 1].hi && n >= 4) { const L2 = Q[n - 2], H = Q[n - 3], L1 = Q[n - 4], mn = Math.min(L1.p, L2.p), hg = H.p - mn;
    if (!L1.hi && hg >= 2 * a && Math.abs(L1.p - L2.p) <= Math.max(0.5 * a, 0.12 * hg)) { const w1 = Math.abs(H.i - L1.i), w2 = Math.abs(L2.i - H.i);
      add({ name: w2 >= 1.8 * w1 ? "Ádám & Éva" : "Dupla alj", dir: 1, state: px > H.p ? "kitört" : "alakul", trigger: H.p, target: H.p + hg, stop: mn - 0.2 * a,
        lines: [[L1.i, L1.p, L2.i, L2.p], [H.i, H.p, i, H.p]], key: "nyakvonal" }); } }
  // 2) fordított fej-váll (ferde nyakvonal); a nyakvonal iránya maga is jel
  for (const off of [0, 1]) { const e = n - 1 - off; if (e < 4) continue; const L3 = Q[e], H2 = Q[e - 1], L2 = Q[e - 2], H1 = Q[e - 3], L1 = Q[e - 4];
    if (L3.hi || !H2.hi || L2.hi || !H1.hi || L1.hi) continue;
    if (!(L2.p < Math.min(L1.p, L3.p) - 0.5 * a)) continue; const head = Math.min(L1.p, L3.p) - L2.p;
    if (Math.abs(L1.p - L3.p) > Math.max(a, 0.6 * head)) continue;
    const s = (H2.p - H1.p) / Math.max(1, H2.i - H1.i), neck = x => H1.p + s * (x - H1.i), depth = neck(L2.i) - L2.p; if (depth < 2 * a) continue;
    add({ name: "Fordított fej-váll", dir: 1, state: px > neck(i) ? "kitört" : "alakul", trigger: neck(i), target: neck(i) + depth, stop: L3.p - 0.2 * a,
      lines: [[H1.i, H1.p, i, neck(i)], [L1.i, L1.p, L2.i, L2.p], [L2.i, L2.p, L3.i, L3.p]], key: "nyakvonal", ex: L2.p, note: s > 0 ? "emelkedő nyakvonal (erősebb)" : s < 0 ? "eső nyakvonal" : "" }); break; }
  // 3) csésze (+ fül), és a csésze inverz Ádám & Évája (söprés az alj alatt)
  for (let j = n - 4; j >= Math.max(0, n - 10); j--) { const R0 = Q[j]; if (!R0.hi) continue;
    let bot = null, rimR = null, k = -1;
    for (let q = j + 1; q < n; q++) { if (!Q[q].hi && (!bot || Q[q].p < bot.p)) bot = Q[q]; if (Q[q].hi && bot && Q[q].i > bot.i) { rimR = Q[q]; k = q; } }
    if (!bot || !rimR) continue; const depth = Math.min(R0.p, rimR.p) - bot.p; if (depth < 4 * a) continue;
    if (Math.abs(R0.p - rimR.p) > 0.2 * depth) continue;
    const inTrough = Q.slice(j + 1, k).length; if (inTrough < 3) continue;            // kerek alj: legalább 3 pivot a csésze belsejében
    const after = Q.slice(k + 1), hLow = after.filter(q => !q.hi).reduce((m, q) => !m || q.p < m.p ? q : m, null), hb = hLow ? hLow.p : Math.min(px, rimR.p);
    const retr = (rimR.p - hb) / depth;
    if (retr > 0.8) continue;                                                        // visszaesett az aljig: nem csésze (már más szerkezet)
    const nm = hLow && retr >= 0.2 && retr <= 0.65 ? "Csésze füllel" : "Csésze (a fül még nincs meg)";
    add({ name: nm, dir: 1, state: px > rimR.p ? "kitört" : "alakul", trigger: rimR.p, target: hb + (rimR.p - bot.p), target2: hb + (R0.p - bot.p), stop: hb - 0.3 * a,
      lines: [[R0.i, R0.p, bot.i, bot.p], [bot.i, bot.p, rimR.i, rimR.p], [rimR.i, rimR.p, i, rimR.p]], key: "perem", note: hLow ? `fül ${Math.round(retr * 100)} %` : "" });
    // inverz Ádám & Éva: a csésze után egy alj a csésze alja ALÁ söpört, és az ár már újra fölötte
    const sweep = after.find(q => !q.hi && q.p < bot.p - 0.1 * a);
    if (sweep && px > bot.p) add({ name: "Inverz Ádám & Éva (söprés a csésze alja alatt)", dir: 1, state: "kitört", trigger: bot.p, target: rimR.p, target2: rimR.p + depth, stop: sweep.p - 0.2 * a,
      lines: [[bot.i, bot.p, sweep.i, sweep.p], [sweep.i, sweep.p, i, px]], key: "csésze alja" });
    break; }
  // 4) vonalak: ék / csatorna / háromszög az utolsó csúcsokra és aljakra
  const hs = highs.slice(-3), ls = lows.slice(-3);
  if (hs.length >= 2 && ls.length >= 2) { const U = fit(hs), D = fit(ls), i0 = Math.min(hs[0].i, ls[0].i), w0 = U.at(i0) - D.at(i0), w1 = U.at(i) - D.at(i);
    if (w0 > 0 && w1 > 0) { const flat = 0.03 * a, conv = w1 < 0.8 * w0, par = Math.abs(w1 - w0) <= 0.25 * w0, ln = [[i0, U.at(i0), i, U.at(i)], [i0, D.at(i0), i, D.at(i)]];
      if (U.s < -flat && D.s < -flat && conv) add({ name: "Eső ék", dir: 1, state: px > U.at(i) ? "kitört" : "alakul", trigger: U.at(i), target: Math.max(...hs.map(q => q.p)), stop: D.at(i) - 0.3 * a, lines: ln, key: "felső vonal" });
      else if (U.s < -flat && D.s < -flat && par) { if (px > U.at(i)) add({ name: "Eső csatorna – kitörés felfelé", dir: 1, state: "kitört", trigger: U.at(i), target: U.at(i) + w1, stop: U.at(i) - 0.5 * w1, lines: ln, key: "felső vonal" });
        else if (px - D.at(i) <= 0.25 * w1) add({ name: "Eső csatorna – alsó szélről", dir: 1, state: "a vonalon", trigger: D.at(i), target: U.at(i), stop: D.at(i) - 0.3 * w1, lines: ln, key: "alsó vonal (reteszt)" }); }
      else if (U.s > flat && D.s > flat && par && px - D.at(i) <= 0.25 * w1) add({ name: "Emelkedő csatorna – alsó szélről", dir: 1, state: "a vonalon", trigger: D.at(i), target: U.at(i), stop: D.at(i) - 0.3 * w1, lines: ln, key: "alsó vonal (reteszt)" });
      else if (Math.abs(U.s) <= flat && D.s > flat) add({ name: "Emelkedő háromszög", dir: 1, state: px > U.at(i) ? "kitört" : "alakul", trigger: U.at(i), target: U.at(i) + w0, stop: D.at(i) - 0.3 * a, lines: ln, key: "felső vonal" });
      else if (U.s < -flat && D.s > flat && px > U.at(i)) add({ name: "Szimmetrikus háromszög – kitörés felfelé", dir: 1, state: "kitört", trigger: U.at(i), target: U.at(i) + w0, stop: D.at(i), lines: ln, key: "felső vonal" }); } }
  // 5) zászló / zászlócska: rúd (≥ 3 ATR) + utána legalább 2 pivotos konszolidáció (a rúd legfeljebb 0,786-áig), TÖBB rúdhosszal is
  //    (Zsófi: „bear flag ~ smaller pole” – ugyanaz a zászló a teljes és a kisebb rúdhoz mérve is)
  for (let j = n - 3; j >= Math.max(1, n - 8); j--) { const A0 = Q[j - 1], T0 = Q[j]; if (A0.hi || !T0.hi) continue; const pole = T0.p - A0.p; if (pole < 3 * a) continue;
    const cons = Q.slice(j + 1); if (cons.length < 2) continue; const cl = Math.min(...cons.map(q => q.p)), chs = cons.filter(q => q.hi);
    if (T0.p - cl > 0.786 * pole || chs.some(q => q.p > T0.p + 0.3 * a)) continue;
    const cls = cons.filter(q => !q.hi), shrink = chs.length >= 1 && cls.length >= 2 && cls[cls.length - 1].p > cls[0].p, trig = chs.length ? chs[chs.length - 1].p : T0.p;
    add({ name: shrink ? "Bikás zászlócska (szűkülő)" : "Bikás zászló", dir: 1, state: px > trig ? "kitört" : "alakul", trigger: trig, target: trig + pole, stop: cl - 0.2 * a,
      lines: [[A0.i, A0.p, T0.i, T0.p], [T0.i, T0.p, i, trig], [cons[0].i, cl, i, cl]], key: "zászló teteje", note: `rúd ${pole.toFixed(1)} (${Math.round((T0.p - cl) / pole * 100)} % visszahúzás)` }); }
  // 7) tripla alj (lapos támasz, három alj egy szinten)
  if (lows.length >= 3) { const [l1, l2, l3] = lows.slice(-3), mn = Math.min(l1.p, l2.p, l3.p), hh = highs.filter(q => q.i > l1.i && q.i < l3.i), neck = hh.length ? Math.max(...hh.map(q => q.p)) : null;
    if (neck && neck - mn >= 2 * a && Math.max(l1.p, l2.p, l3.p) - mn <= Math.max(0.6 * a, 0.12 * (neck - mn)))
      add({ name: "Tripla alj", dir: 1, state: px > neck ? "kitört" : "alakul", trigger: neck, target: neck + (neck - mn), stop: mn - 0.3 * a, lines: [[l1.i, l1.p, l3.i, l3.p], [l1.i, neck, i, neck]], key: "nyakvonal" }); }
  // 8) táguló formák: eső táguló ék (bikás, cél a forma teteje); bármely táguló formánál az alsó szélről a felső vonalig
  if (hs.length >= 2 && ls.length >= 2) { const U = fit(hs), D = fit(ls), i0 = Math.min(hs[0].i, ls[0].i), w0 = U.at(i0) - D.at(i0), w1 = U.at(i) - D.at(i);
    if (w0 > 0 && w1 > 1.25 * w0) { const ln = [[i0, U.at(i0), i, U.at(i)], [i0, D.at(i0), i, D.at(i)]];
      if (U.s < 0 && D.s < 0) add({ name: "Eső táguló ék", dir: 1, state: px > U.at(i) ? "kitört" : "alakul", trigger: U.at(i), target: Math.max(...hs.map(q => q.p)), stop: D.at(i) - 0.3 * a, lines: ln, key: "felső vonal" });
      if (px - D.at(i) <= 0.25 * w1) add({ name: "Táguló forma – alsó szélről", dir: 1, state: "a vonalon", trigger: D.at(i), target: U.at(i), stop: D.at(i) - 0.25 * w1, lines: ln, key: "alsó vonal (reteszt)" }); } }
  // 9) reakkumuláció (Wyckoff): emelkedés után oldalazó sáv (legalább 4 pivot a sávban); ha volt söprés a sáv alja alá (rugó / spring)
  //    és az ár visszajött, az erősebb. Cél: a sáv teteje + a sáv magassága.
  for (const m of [8, 6, 4]) { if (n < m + 1) continue; const R = Q.slice(n - m), lo = Math.min(...R.filter(q => !q.hi).map(q => q.p)), hi = Math.max(...R.filter(q => q.hi).map(q => q.p)), hgt = hi - lo;
    if (!(hgt > 2 * a)) continue; const prev = Q.slice(0, n - m), pl = prev.filter(q => !q.hi).slice(-3); if (!pl.length) continue;
    // előtte legalább másfél sávnyi emelkedés – VAGY a nagy (1D) folyosó felfelé tart: akkor a sáv a nagy emelkedés része (Zsófi:
    //  „a legnagyobb is reakk valószínűleg”), és a mostani esés a sáv aljára a gyengeség jele (SOW), a fordulót a mostani alj-minták adják
    const base = Math.min(...pl.map(q => q.p)), inTrend = trend > 0; if (lo - base < 1.5 * hgt && !inTrend) continue;
    const lows2 = R.filter(q => !q.hi).sort((x, y) => x.p - y.p), spring = lows2.length >= 2 && lows2[0].p < lows2[1].p - 0.3 * a && lows2[0].i > R[0].i;
    add({ name: (spring ? "Reakkumuláció (rugó megvolt)" : "Reakkumuláció") + (lo - base < 1.5 * hgt ? " a nagy emelkedő folyosóban" : ""), dir: 1, state: px > hi ? "kitört" : "alakul", trigger: hi, target: hi + hgt, stop: (spring ? lows2[0].p : lo) - 0.3 * a, ex: spring ? lows2[0].p : lo,
      lines: [[R[0].i, hi, i, hi], [R[0].i, lo, i, lo]], key: "sáv teteje", note: `sáv ${Math.min(Math.abs(lo), Math.abs(hi)).toFixed(1)}–${Math.max(Math.abs(lo), Math.abs(hi)).toFixed(1)}` }); break; }
  // 10) jövőbe vetített forgatókönyvek (Zsófi: „ha 55,7 alá söpör, abból inverz fej-váll lesz”) – kijelzés és fél súly az
  //   összesítésben, belépőt nem ad: (a) lehetséges fordított fej-váll: bal váll (alj) és nyak (csúcs) megvan, az ár visszaesik a
  //   bal váll felé → ha alá söpör (fej) és visszafordul, a cél a nyak + (nyak − fej); (b) csésze, a jobb oldal épül: bal perem,
  //   alj, az ár már a mélység 38 %-a fölött → a perem, utána fél és teljes mélység
  if (n >= 3) { const LIVE = Q[n - 1], L1 = Q[n - 3], H1 = Q[n - 2];
    if (!LIVE.hi && LIVE.live && !L1.hi && H1.hi && px > L1.p && px < H1.p && px - L1.p <= 0.4 * (H1.p - L1.p) && H1.p - L1.p >= 3 * a) {
      const head = L1.p - Math.max(a, 0.15 * (H1.p - L1.p));
      add({ name: "Forgatókönyv: fordított fej-váll, ha a bal váll alá söpör", dir: 1, state: "forgatókönyv", trigger: L1.p, target: H1.p + (H1.p - head), stop: head - a,
        lines: [[L1.i, L1.p, i, L1.p], [H1.i, H1.p, i, H1.p]], key: "bal váll alja (söprés)", note: `fej ~${Math.abs(head).toFixed(1)}, nyak ${Math.abs(H1.p).toFixed(1)}` }); } }
  for (let j = n - 3; j >= Math.max(0, n - 8); j--) { const R0 = Q[j]; if (!R0.hi) continue; const rest = Q.slice(j + 1); if (rest.length < 2 || rest.some(q => q.hi && q.p > R0.p)) continue;
    const bot = rest.filter(q => !q.hi).reduce((m, q) => !m || q.p < m.p ? q : m, null); if (!bot) continue; const depth = R0.p - bot.p; if (depth < 4 * a) continue;
    if ((px - bot.p) / depth < 0.38 || px >= R0.p) continue;
    add({ name: "Forgatókönyv: csésze, a jobb oldal épül", dir: 1, state: "forgatókönyv", trigger: R0.p, target: R0.p + 0.5 * depth, target2: R0.p + depth, stop: bot.p - 0.3 * a,
      lines: [[R0.i, R0.p, bot.i, bot.p], [bot.i, bot.p, i, px], [R0.i, R0.p, i, R0.p]], key: "bal perem", note: `szélső pont ${Math.abs(bot.p).toFixed(1)}, a jobb oldal ${Math.round((px - bot.p) / depth * 100)} %-nál` }); break; }
  // 11) Wyckoff-akkumuláció eseményekkel (Zsófi sémái, 2026-12-05): esés után SC (eladási csúcspont, a mély), AR (automatikus
  //   rally, az utána következő csúcs = ellenállás), ST (másodlagos teszt az SC közelében) → sáv. C fázis: SPRING = söprés a támasz
  //   alá (legfeljebb a sávmagasság 40 %-áig és 10 %-ig), majd vissza fölé; TESZT = utána magasabb alj a támasz közelében.
  //   D fázis: SOS = zárás az AR fölött, LPS = visszahúzás. Cél: TP1 az AR (a sáv teteje), TP2 az AR + sávmagasság (kitörési táv).
  //   Érvénytelen, ha az ár a spring-határ alá esik (ott már nem akkumuláció, hanem markdown). A tükör: disztribúció (BC, AR, ST, UTAD).
  for (let j = Math.max(1, n - 12); j <= n - 3; j++) { const SC = Q[j]; if (SC.hi) continue;
    const prevH = Q.slice(Math.max(0, j - 4), j).filter(q => q.hi); if (!prevH.length) continue; const top = Math.max(...prevH.map(q => q.p));
    const AR = Q[j + 1]; if (!AR || !AR.hi) continue; const hgt = AR.p - SC.p; if (hgt < 3 * a || top - SC.p < 1.5 * hgt) continue;   // előtte esés (legalább másfél sávnyi)
    const after = Q.slice(j + 2); if (after.length < 2) continue;
    if (after.some(q => q.hi && q.p > AR.p + 0.25 * hgt && q.i < (after.find(x => !x.hi && x.p < SC.p - 0.1 * a) || { i: Infinity }).i)) continue;   // a sáv nem tört ki a spring előtt
    const ST = after.find(q => !q.hi && q.p >= SC.p - 0.5 * a && q.p <= SC.p + 0.2 * hgt); if (!ST) continue;
    const sup = Math.min(SC.p, ST.p), lim = Math.max(sup - 0.4 * hgt, sup * 0.9);
    const sp = after.filter(q => !q.hi && q.i > ST.i && q.p < sup - 0.1 * a).reduce((m, q) => !m || q.p < m.p ? q : m, null);
    if (sp && sp.p < lim) continue;                                                                 // túl mély: nem spring, hanem letörés
    const test = sp ? after.find(q => !q.hi && q.i > sp.i && q.p > sp.p && q.p <= sup + 0.15 * hgt) : null;
    const ev = [`SC ${Math.abs(SC.p).toFixed(1)}`, `AR ${Math.abs(AR.p).toFixed(1)}`, `ST ${Math.abs(ST.p).toFixed(1)}`].concat(sp ? [`spring ${Math.abs(sp.p).toFixed(1)}`] : []).concat(test ? [`teszt ${Math.abs(test.p).toFixed(1)}`] : []);
    const base = { dir: 1, target: AR.p, target2: AR.p + hgt, lines: [[SC.i, AR.p, i, AR.p], [SC.i, sup, i, sup]], note: ev.join(" · "), wy: true };
    if (px > AR.p) add({ ...base, name: "Wyckoff-akkumuláció – SOS (kitörés az AR fölé)", state: "kitört", trigger: AR.p, target: AR.p + hgt, target2: null, stop: AR.p - 0.5 * hgt, key: "AR (ellenállás)" });
    else if (sp && px > sup) add({ ...base, name: test ? "Wyckoff-akkumuláció – spring + teszt megvolt" : "Wyckoff-akkumuláció – spring megvolt", state: "kitört", trigger: sup, stop: sp.p - 0.3 * a, key: "támasz (a spring után vissza fölé)", spring: true });
    else if (px <= sup && px >= lim) add({ ...base, name: "Wyckoff-akkumuláció – spring folyamatban", state: "alakul", trigger: sup, stop: lim, key: "támasz (vissza kell zárnia fölé)" });
    else add({ ...base, name: "Wyckoff-akkumuláció – C fázis jöhet (spring a támasz alá)", state: "forgatókönyv", trigger: sup, stop: lim, key: `támasz; a spring határa ${Math.abs(lim).toFixed(1)}` });
    break; }
  // 6) Elliott 1–5: p0 alj, p1 csúcs, p2 alj, p3 csúcs, p4 alj, (p5 csúcs)
  for (const len of [6, 5]) { if (n < len) continue; const P = Q.slice(n - len); if (P[0].hi) continue;
    const [p0, p1, p2, p3, p4, p5] = P; const w1 = p1.p - p0.p, w3 = p3.p - p2.p;
    if (!(p2.p > p0.p && p3.p > p1.p && p4.p > p1.p && w3 > 0.8 * w1)) continue;
    if (len === 5) add({ name: "Elliott 5. hullám", dir: 1, state: "alakul", trigger: p3.p, target: Math.max(p4.p + w1, p4.p + 0.618 * (p3.p - p0.p)), stop: p1.p, lines: P.map((q, z) => z ? [P[z - 1].i, P[z - 1].p, q.i, q.p] : null).filter(Boolean), key: "4. hullám alja" });
    else { const w5 = p5.p - p4.p; if (w5 < 0.3 * w3 || w3 < Math.min(w1, w5)) continue;
      add({ name: "Elliott 1–5 kész → ABC-korrekció", dir: -1, ex: p5.p, state: px < p4.p ? "kitört" : "alakul", trigger: p4.p, target: p5.p - 0.618 * (p5.p - p0.p), stop: p5.p + 0.3 * a, lines: P.map((q, z) => z ? [P[z - 1].i, P[z - 1].p, q.i, q.p] : null).filter(Boolean), key: "4. hullám alja", note: "gyakran a fej-váll is ez" }); }
    break; }
}

// elhagyott alakzatok retesztje (Zsófi: „azokat az alakzatokat teszteli vissza az ár, amit elhagyott”): a korábbi pivot-ablakokra
//  (3 csúcs + 3 alj) illesztett ék / csatorna / háromszög, amelyből az ár zárással (≥ 0,3 ATR) kitört FELFELÉ; ha az ár most
//  visszajött a meghosszabbított felső vonalhoz (0,4 ATR-en belül, fölülről), az a reteszt → bikás, cél a kitörés + a forma szélessége.
//  (A tükrözött futás adja a lefelé elhagyott forma alulról jövő retesztjét – a short.)
function retestReads(PP, C, i, a, px, add, cache = null, tag = "") {
  const seen = [];
  for (let e = PP.length - 4; e >= Math.max(5, PP.length - 30); e--) {
    const W = PP.slice(e - 5, e + 1), hs = W.filter(q => q.hi), ls = W.filter(q => !q.hi); if (hs.length < 3 || ls.length < 3) continue;
    const U = fit(hs), D = fit(ls), i0 = W[0].i, i1 = W[W.length - 1].i, w0 = U.at(i0) - D.at(i0), w1 = U.at(i1) - D.at(i1); if (!(w0 > 2 * a && w1 > 0)) continue;
    const conv = w1 < 0.85 * w0, par = Math.abs(w1 - w0) <= 0.25 * w0; if (!conv && !par) continue;
    const ck = tag + "|" + i0 + "|" + i1; let st = cache ? cache.get(ck) : null; if (!st) { st = { bo: -1, z: i1 + 1, dead: false }; if (cache) cache.set(ck, st); }
    if (st.bo < 0 && !st.dead) { for (; st.z < i - 2 && st.z < i1 + 400; st.z++) { const z = st.z; if (C[z] < D.at(z) - 0.3 * a) { st.dead = true; break; } if (C[z] > U.at(z) + 0.3 * a) { st.bo = z; break; } } }
    const bo = st.bo; if (bo < 0 || bo >= i - 2) continue;
    const lv = U.at(i); if (!(px >= lv - 0.3 * a && px - lv <= 0.4 * a)) continue;
    if (seen.some(x => Math.abs(x - lv) < 0.5 * a)) continue; seen.push(lv);
    const nm = conv ? (U.s < 0 && D.s > 0 ? "háromszög" : "szűkülő ék") : "folyosó";
    add({ name: `Elhagyott ${nm} retesztje (fölülről)`, dir: 1, state: "a vonalon", trigger: lv, target: lv + w0, stop: lv - 0.6 * a,
      lines: [[i0, U.at(i0), i, lv], [i0, D.at(i0), i1, D.at(i1)]], key: "kitört vonal (reteszt)", note: `kitörés ${bo - i1} gyertyával a forma után` });
  }
}

// egy idősík értelmezései az i. lezárt gyertyán (pivotok csak a megerősítettek + a futó szélsőérték)
export function readAt(B, A, piv, i, tf, scale = "", trend = 0, cache = null) {
  const P = []; for (const q of piv) { if (q.c > i) break; P.push(q); } if (P.length < 3) return [];
  const last = P[P.length - 1]; let ext = null; for (let z = last.c; z <= i; z++) { const v = last.hi ? B[z].l : B[z].h; if (!ext || (last.hi ? v < ext.p : v > ext.p)) ext = { hi: !last.hi, i: z, p: v, live: true }; }
  const Q = P.slice(-11); if (ext) Q.push(ext);
  const a = A[i], px = B[i].c, out = [], CL = B.map(b => b.c);
  for (const s of [1, -1]) {
    const M = s > 0 ? Q : Q.map(q => ({ ...q, hi: !q.hi, p: -q.p }));
    const PPm = s > 0 ? P.slice(-40) : P.slice(-40).map(q => ({ ...q, hi: !q.hi, p: -q.p })), Cm = s > 0 ? CL : CL.map(x => -x);
    const addF = h => { const d = h.dir * s, nm = (s > 0 ? h.name : mirrorName(h.name)) + (scale ? " · " + scale : "");
      if (out.some(o => o.name === nm && Math.abs(o.target - s * h.target) <= 0.5 * a)) return;
      // irreális cél ki: egy idősík mintája legfeljebb ennyit mozdíthat (1h 20 %, 4h 40 %, 1D 80 %)
      if (Math.abs(s * h.target / px - 1) > (REACH[tf] || 0.8)) return;
      out.push({ tf, name: nm, dir: d, state: h.state, trigger: s * h.trigger, target: s * h.target, target2: h.target2 != null ? s * h.target2 : null, stop: s * h.stop, key: h.key ? mirrorKey(h.key, s) : "", note: h.note || "",
        ex: h.ex != null ? s * h.ex : null, spring: !!h.spring, wy: !!h.wy, lines: h.lines.map(([i1, p1, i2, p2]) => [B[Math.max(0, i1)].t, s * p1, B[Math.min(B.length - 1, i2)].t, s * p2]) }); };
    bullReads(M, i, a, s * px, addF, trend * s);
    retestReads(PPm, Cm, i, a, s * px, addF, cache, tf + scale + s);
  }
  // a reakkumuláció / redisztribúció fordulóját a vele egy irányú alj- (tető-) minták adják – ezek a jelöltek
  const TURN = /fej-váll|Dupla|Tripla|Csésze|csésze|Ádám/;
  for (const r of out.filter(o => /Reakkumuláció|Redisztribúció/.test(o.name))) { const c = out.filter(o => o !== r && o.dir === r.dir && TURN.test(o.name));
    if (c.length) r.note = (r.note ? r.note + " · " : "") + "forduló-jelölt: " + c.map(o => o.name.replace(" · nagy", "")).join(", "); }
  // Zsófi: „a fej-váll sokszor Elliott-hullám, ahogy a Wyckoff része is” – ha a fej-váll feje egybeesik egy Elliott 5. hullám
  //  végével, illetve egy Wyckoff-sáv rugójával / aljával (0,5 ATR-en belül, azonos irány), az ugyanaz a szerkezet: összekötjük,
  //  és az összesítésben egyszer, de erősebben számít (eg = csoport)
  for (const h of out.filter(o => /fej-váll/i.test(o.name) && o.ex != null)) for (const o of out) { if (o === h || o.ex == null || o.dir !== h.dir || Math.abs(o.ex - h.ex) > 0.5 * a) continue;
    const el = /Elliott/.test(o.name), wy = /Reakkumuláció|Redisztribúció/.test(o.name); if (!el && !wy) continue;
    h.eg = o.eg = h.eg || o.eg || (tf + ":" + h.ex.toFixed(2));
    o.note = (o.note ? o.note + " · " : "") + (el ? "= fej-váll (a fej az 5. hullám vége)" : h.dir > 0 ? "= fordított fej-váll (fej = rugó, jobb váll = LPS)" : "= fej-váll (fej = UTAD, jobb váll = LPSY)");
    h.note = (h.note ? h.note + " · " : "") + (el ? "Elliott-átfedés" : "a Wyckoff-sáv része"); }
  return out;
}
const MN = [["Fordított fej-váll", "Fej-váll"], ["Dupla alj", "Dupla csúcs"], ["Ádám & Éva", "Ádám & Éva (tető)"], ["Csésze füllel", "Fordított csésze füllel"], ["Csésze (a fül még nincs meg)", "Fordított csésze (a fül még nincs meg)"],
  ["Inverz Ádám & Éva (söprés a csésze alja alatt)", "Inverz Ádám & Éva (söprés a fordított csésze teteje fölött)"], ["Eső ék", "Emelkedő ék"], ["Eső csatorna – kitörés felfelé", "Emelkedő csatorna – kitörés lefelé"],
  ["Eső csatorna – alsó szélről", "Emelkedő csatorna – felső szélről"], ["Emelkedő csatorna – alsó szélről", "Eső csatorna – felső szélről"], ["Emelkedő háromszög", "Eső háromszög"],
  ["Szimmetrikus háromszög – kitörés felfelé", "Szimmetrikus háromszög – kitörés lefelé"], ["Bikás zászlócska (szűkülő)", "Medvés zászlócska (szűkülő)"], ["Bikás zászló", "Medvés zászló"], ["Tripla alj", "Tripla csúcs"], ["Eső táguló ék", "Emelkedő táguló ék"], ["Táguló forma – alsó szélről", "Táguló forma – felső szélről"], ["Reakkumuláció (rugó megvolt)", "Redisztribúció (felfelé söprés megvolt)"], ["Reakkumuláció", "Redisztribúció"], ["Reakkumuláció a nagy emelkedő folyosóban", "Redisztribúció a nagy eső folyosóban"], ["Reakkumuláció (rugó megvolt) a nagy emelkedő folyosóban", "Redisztribúció (felfelé söprés megvolt) a nagy eső folyosóban"],
  ["Elliott 5. hullám", "Elliott 5. hullám (lefelé)"], ["Wyckoff-akkumuláció – SOS (kitörés az AR fölé)", "Wyckoff-disztribúció – SOW (letörés az AR alá)"], ["Wyckoff-akkumuláció – spring + teszt megvolt", "Wyckoff-disztribúció – UTAD + teszt megvolt"], ["Wyckoff-akkumuláció – spring megvolt", "Wyckoff-disztribúció – UTAD megvolt"], ["Wyckoff-akkumuláció – spring folyamatban", "Wyckoff-disztribúció – UTAD folyamatban"], ["Wyckoff-akkumuláció – C fázis jöhet (spring a támasz alá)", "Wyckoff-disztribúció – C fázis jöhet (UTAD az ellenállás fölé)"], ["Forgatókönyv: fordított fej-váll, ha a bal váll alá söpör", "Forgatókönyv: fej-váll, ha a bal váll fölé söpör"], ["Forgatókönyv: csésze, a jobb oldal épül", "Forgatókönyv: fordított csésze, a jobb oldal épül"], ["Elhagyott szűkülő ék retesztje (fölülről)", "Elhagyott szűkülő ék retesztje (alulról)"], ["Elhagyott háromszög retesztje (fölülről)", "Elhagyott háromszög retesztje (alulról)"], ["Elhagyott folyosó retesztje (fölülről)", "Elhagyott folyosó retesztje (alulról)"], ["Elliott 1–5 kész → ABC-korrekció", "Elliott 1–5 lefelé kész → ABC-korrekció felfelé"]];
const mirrorName = nm => { const m = MN.find(x => x[0] === nm); return m ? m[1] : nm + " (tükör)"; };
const mirrorKey = (k, s) => s > 0 ? k : k.replace("felső", "@").replace("alsó", "felső").replace("@", "alsó").replace("alja", "teteje");

// az idősíkok összesítése
const TFW = { "1h": 1, "4h": 2, "1D": 3, "1W": 4 };
const REACH = { "1h": 0.2, "4h": 0.4, "1D": 0.8, "1W": 1.5 };
export function combine(hyps, px, a) {
  let bull = 0, bear = 0; const up = [], dn = [];
  const grp = new Map();
  for (const h of hyps) { let w = (TFW[h.tf] || 1) * (h.state === "kitört" ? 1.5 : h.state === "forgatókönyv" ? 0.5 : 1);
    if (h.eg) { const g = grp.get(h.eg); if (g) { if (w > g.w) { if (g.d > 0) bull += 1.3 * (w - g.w); else bear += 1.3 * (w - g.w); g.w = w; } (h.dir > 0 ? up : dn).push(h); continue; } grp.set(h.eg, { w, d: h.dir }); w *= 1.3; }
    if (h.dir > 0) { bull += w; up.push(h); } else { bear += w; dn.push(h); } }
  const tg = (arr, d) => arr.flatMap(h => [h.target, h.target2].filter(x => x != null && d * (x - px) > 0));
  const tu = tg(up, 1), td = tg(dn, -1);
  const cluster = (xs) => { const s = xs.slice().sort((x, y) => x - y); let best = null; for (const x of s) { const c = s.filter(y => Math.abs(y - x) <= a); if (!best || c.length > best.n) best = { p: c.reduce((m, y) => m + y, 0) / c.length, n: c.length }; } return best && best.n >= 2 ? best : null; };
  return { bull, bear, dir: bull > bear * 1.3 ? 1 : bear > bull * 1.3 ? -1 : 0, extUp: tu.length ? Math.max(...tu) : null, extDn: td.length ? Math.min(...td) : null,
    nearUp: tu.length ? Math.min(...tu) : null, nearDn: td.length ? Math.max(...td) : null, clUp: cluster(tu), clDn: cluster(td), n: hyps.length };
}

// a chart-réteg: 1h / 4h / 1D értelmezések a chart gyertyáiból összerakva (+ napi), az összesítő címkével
export function structsNow(bars, barSec, daily) {
  const B = bars.filter(b => b.done !== false); if (B.length < 50) return { hyps: [], sum: null };
  const tfs = [];
  if (barSec <= 3600) tfs.push(["1h", aggregate(B, 3600)]);
  if (barSec <= 14400) tfs.push(["4h", aggregate(B, 14400)]);
  const D = (daily && daily.length > 30 ? daily : aggregate(B, 86400)).filter(b => b.done !== false); tfs.push(["1D", D]);
  const hyps = [];
  // a nagy trend (Zsófi: „ami nagyobb idősíkon alakzat, az a nagy”): a heti és a napi gyertyák pivotjaira húzott csúcs- és
  //  alj-vonal; a háttér-irányt a LEGNAGYOBB idősík folyosója adja (heti, ha van elég adat, különben napi)
  const W = aggregateWeek(D); let trend = 0;
  const chan = (X, k, tf, big) => { if (X.length < 30) return 0; const A = atrW(X), P = zigPivots(X, A, k), hs = P.filter(q => q.hi).slice(-3), ls = P.filter(q => !q.hi).slice(-3);
    if (hs.length < 2 || ls.length < 2) return 0; const U = fit(hs), L = fit(ls), j = X.length - 1, px = X[j].c, tr = U.s > 0 && L.s > 0 ? 1 : U.s < 0 && L.s < 0 ? -1 : 0; if (!tr) return 0;
    const i0 = Math.min(hs[0].i, ls[0].i), w = U.at(j) - L.at(j), below = px < L.at(j), above = px > U.at(j); if (!(w > 0)) return 0;
    hyps.push({ tf, name: (big ? "Nagy " : "") + (tr > 0 ? "emelkedő folyosó" : "eső folyosó"), dir: px < L.at(j) + w / 2 ? 1 : -1, state: below ? "alatta (kiesett, reteszt jöhet)" : above ? "fölötte (kitört)" : "a folyosóban",
      trigger: px, target: below ? L.at(j) : above ? U.at(j) : px < L.at(j) + w / 2 ? U.at(j) : L.at(j), target2: below ? U.at(j) : null, stop: px < L.at(j) + w / 2 ? L.at(j) - 0.1 * w : U.at(j) + 0.1 * w,
      key: "folyosó", note: `alja ${L.at(j).toFixed(1)}, teteje ${U.at(j).toFixed(1)}`, lines: [[X[i0].t, U.at(i0), X[j].t, U.at(j)], [X[i0].t, L.at(i0), X[j].t, L.at(j)]] });
    return tr; };
  const tW = chan(W, 2, "1W", true), tD = chan(D, 5, "1D", !tW); trend = tW || tD;
  for (const [tf, X] of tfs) { if (X.length < 40) continue; const A = atrW(X);
    hyps.push(...readAt(X, A, zigPivots(X, A, 2), X.length - 1, tf, "", trend));
    hyps.push(...readAt(X, A, zigPivots(X, A, 5), X.length - 1, tf, "nagy", trend));   // Zsófi: a nagy, hónapokon átívelő szerkezetek is (folyosó, csésze, reakkumuláció)
  }
  const px = B[B.length - 1].c, a4 = (() => { const X = tfs.find(t => t[0] === "4h"); if (!X) return atrW(D)[D.length - 1]; const A = atrW(X[1]); return A[A.length - 1]; })();
  return { hyps, sum: combine(hyps, px, a4), px };
}
export function structsLayer(bars, barSec, res, keep = 8) {
  const items = []; if (!res || !res.hyps.length) return items; const B = bars.filter(b => b.done !== false), lastT = B[B.length - 1].t + barSec * 1000 * 6, f2 = x => x.toFixed(2);
  const rank = h => (h.state === "kitört" ? 2 : h.state === "a vonalon" ? 1.5 : 1) * (TFW[h.tf] || 1);
  const pick = res.hyps.slice().sort((x, y) => rank(y) - rank(x)).slice(0, keep);
  for (const h of pick) { const col = h.dir > 0 ? "#089981" : "#F23645", st = h.state === "kitört" ? "solid" : "dashed";
    for (const [t1, p1, t2, p2] of h.lines) items.push({ type: "line", t1, p1, t2, p2, color: col, width: TFW[h.tf] >= 2 ? 2 : 1, style: st });
    items.push({ type: "line", t1: h.lines[h.lines.length - 1][2], p1: h.target, t2: lastT, p2: h.target, color: col, width: 1, style: "dotted" });
    items.push({ type: "label", t: lastT, p: h.target, text: `${h.tf} ${h.name} (${h.state}) → ${f2(h.target)}${h.target2 != null ? " / " + f2(h.target2) : ""}${h.note ? "\n" + h.note : ""}`, color: col, size: 10, align: "left", vAlign: "middle", prio: 1 }); }
  const s = res.sum; if (s) { const t = B[B.length - 1].t, hi = Math.max(...B.slice(-80).map(b => b.h));
    items.push({ type: "label", t, p: hi, text: `Szerkezetek (${s.n} értelmezés): bika ${s.bull.toFixed(1)} · medve ${s.bear.toFixed(1)} → ${s.dir > 0 ? "FEL" : s.dir < 0 ? "LE" : "vegyes"}\n` +
      `${s.extUp != null ? `legextrémebb cél ↑ ${f2(s.extUp)}` : ""}${s.extDn != null ? ` · ↓ ${f2(s.extDn)}` : ""}${s.clUp ? ` · egybeesés ↑ ${f2(s.clUp.p)} (${s.clUp.n})` : ""}${s.clDn ? ` · ↓ ${f2(s.clDn.p)} (${s.clDn.n})` : ""}`,
      color: "#2962FF", size: 11, bold: true, align: "right", vAlign: "above", prio: 2 }); }
  return items;
}

// a szimulációnak: lezárt órás gyertyákból (H1) 4h / 1D / 1W, előre kiszámolt pivotokkal; at(T) = a T időpontban LEZÁRT gyertyákig látható
//  értelmezések + összesítés (előretekintés nélkül: csak a T előtt megerősített pivotok, a folyosó is ezekből)
// opt.wy: a Wyckoff-olvasatok (wy) a szimulátornak is – alapból NEM (v4.74-en mérve: 2 év +99k, de stressz −143k, tükör −9k);
//  a grafikon rétege (structsLayer) mindig mutatja őket
export function makeSz(H1, opt = {}) {
  const D = aggregate(H1, 86400), W = aggregateWeek(D), sets = [["1h", H1, 3600], ["4h", aggregate(H1, 14400), 14400], ["1D", D, 86400], ["1W", W, 604800]].map(([tf, X, sec]) => {
    const A = atrW(X); return { tf, X, sec, A, p2: zigPivots(X, A, 2), p5: zigPivots(X, A, 5), cache: new Map(), ends: X.map(b => b.t + sec * 1000) }; });
  const last = (S, T) => { let lo = 0, hi = S.ends.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (S.ends[m] <= T) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
  const trendOf = (S, piv, j) => { const P = piv.filter(q => q.c <= j), hs = P.filter(q => q.hi).slice(-3), ls = P.filter(q => !q.hi).slice(-3); if (hs.length < 2 || ls.length < 2) return 0;
    const U = fit(hs), L = fit(ls); return U.s > 0 && L.s > 0 ? 1 : U.s < 0 && L.s < 0 ? -1 : 0; };
  return { at(T) {
    const SW = sets[3], SD = sets[2], jW = last(SW, T), jD = last(SD, T); const trend = (jW >= 20 ? trendOf(SW, SW.p2, jW) : 0) || (jD >= 30 ? trendOf(SD, SD.p5, jD) : 0);
    const hyps = [];
    for (const S of sets.slice(0, 3)) { const j = last(S, T); if (j < 40) continue;
      hyps.push(...readAt(S.X, S.A, S.p2, j, S.tf, "", trend, S.cache), ...readAt(S.X, S.A, S.p5, j, S.tf, "nagy", trend, S.cache)); }
    const S4 = sets[1], j4 = last(S4, T), px = H1[last(sets[0], T)]?.c;
    if (!opt.wy) for (let q = hyps.length - 1; q >= 0; q--) if (hyps[q].wy) hyps.splice(q, 1);
    return { hyps, sum: px != null ? combine(hyps, px, j4 >= 0 ? S4.A[j4] : 1) : null, trend }; } };
}
