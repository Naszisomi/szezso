// Nagy vonalak és formák (2026-12-15, Zsófi: „így látszik, hogy milyen intenzitású trendvonalrengeteggel találkozik az ár, kb hova csekkol
//  vissza …, a mintákból mennyi utal esésre, emelkedésre, milyen timeframeben (minél nagyobb, zömében annál erősebb)” és „régebben a nagyobb
//  trendvonalak kereszteződése időben általában iranyváltásokkal járt együtt”).
// CSAK RAJZ ÉS JELZÉS: a kereskedést nem változtatja.
//  1. vonalak: a 4h / 1D fraktál-csúcsokon és -aljakon át húzott, legalább 3-szor érintett vonalak (az első és az utolsó érintés között
//     legfeljebb egy záró megy át rajta 0,5 ATR-nél jobban; az utolsó érintés után az áttörés is megengedett – a letört vonal visszateszt-szint)
//  2. formák: egy felső és egy alsó vonal párja – ék, háromszög, megafon, csatorna – iránnyal és mért céllal (a forma legszélesebb pontja)
//  3. sűrűség: a vonalak mostani értéke az ár fölött és alatt, csoportosítva
//  4. metszésidők: két nagy vonal kereszteződése (a következő napokra figyelmeztetés)

const atrOf = (B, n = 14) => { const a = new Array(B.length).fill(null); let s = 0;
  for (let i = 1; i < B.length; i++) { const tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - B[i - 1].c), Math.abs(B[i].l - B[i - 1].c));
    if (i <= n) { s += tr; if (i === n) a[i] = s / n; } else a[i] = (a[i - 1] * (n - 1) + tr) / n; }
  for (let i = 0; i < B.length; i++) if (a[i] == null) a[i] = B[i].h - B[i].l; return a; };

// fraktál-pivotok: i a csúcs/alj, ha k gyertyán belül mindkét oldalon a legnagyobb/legkisebb (az utolsó k gyertya még nem lehet pivot)
function pivots(B, k, from) { const H = [], L = [];
  for (let i = Math.max(k, from); i < B.length - k; i++) { let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (B[j].h > B[i].h) hi = false; if (B[j].l < B[i].l) lo = false; }
    if (hi) H.push(i); if (lo) L.push(i); }
  return { H, L }; }

// vonalak egy pivot-sorozatból; side: +1 felső (csúcsok), −1 alsó (aljak)
function linesOf(B, A, P, side, n) {
  const out = [], val = i => side > 0 ? B[i].h : B[i].l;
  for (let x = 0; x < P.length; x++) for (let y = x + 1; y < P.length; y++) {
    const i1 = P[x], i2 = P[y]; if (i2 - i1 < 4) continue;
    const s = (val(i2) - val(i1)) / (i2 - i1), at = i => val(i1) + s * (i - i1);
    // érintés (2026-12-15, Zsófi rajzai alapján lazítva): fraktál-pivot 0,3 ATR-en belül, VAGY bármely gyertya kanóca 0,2 ATR-en belül / 0,3 ATR-rel
    //  túl (kanócérintés) – egymástól legalább 3 gyertyára; legalább 2 pivot és összesen legalább 3 érintés
    let tch = [], bad = 0, pv = 0;
    for (let i = i1; i < n; i++) { const d = side * (val(i) - at(i)), isP = P.includes(i);
      if (isP ? Math.abs(d) <= 0.3 * A[i] : d >= -0.2 * A[i] && d <= 0.3 * A[i]) { if (tch.length && i - tch[tch.length - 1] < 3) { if (isP && !P.includes(tch[tch.length - 1])) { tch[tch.length - 1] = i; pv++; } continue; } tch.push(i); if (isP) pv++; } }
    if (tch.length < 2 || pv < 2) continue;   // (Zsófi, 2026-12-15: „Mindegyik képződőnél 2 érintéssel számoljon”)
    const last = tch[tch.length - 1];
    for (let i = i1; i <= last; i++) if (side * (B[i].c - at(i)) > 0.5 * A[i]) bad++;
    if (bad > (last - i1 > 60 ? 2 : 1)) continue;
    // a pivot legfeljebb 0,5 ATR-rel lóghat ki a két szélső érintés között (különben nem érintő, hanem metsző vonal)
    if (P.some(i => i > i1 && i < last && side * (val(i) - at(i)) > 0.5 * A[i])) continue;
    // csak a mai árhoz közeli, nem régen érintett vonal számít (az utolsó érintés a vizsgált szakasz második felében, a mostani értéke ±15 %-on belül)
    const pNow = val(i1) + s * (n - 1 - i1); if (last < n - 1 - (n - 1 - P[0]) / 2 || !(pNow > 0) || Math.abs(pNow / B[n - 1].c - 1) > 0.15) continue;
    out.push({ side, i1, p1: val(i1), s, tch, last, n: tch.length, span: last - i1 }); }
  // azonos vonalak összevonása: ha két vonal az első és az utolsó érintésnél is 0,4 ATR-en belül van, a több érintésű / hosszabb marad
  out.sort((a, b) => b.n - a.n || b.span - a.span);
  const keep = [];
  for (const l of out) { const at = (q, i) => q.p1 + q.s * (i - q.i1);
    if (keep.some(q => [l.i1, l.last, n - 1].every(i => Math.abs(at(q, i) - at(l, i)) <= 0.4 * A[Math.min(i, n - 1)]))) continue;
    keep.push(l); if (keep.length >= 12) break; }
  return keep; }

const FORMS = (us, ls, flatTol) => {   // us, ls: a felső / alsó vonal emelkedése a forma hosszán, ATR-ben
  const f = x => Math.abs(x) < flatTol ? 0 : Math.sign(x);
  return [f(us), f(ls)]; };

// tf: "4h" / "1D" stb. (címkéhez); w: súly az összesítéshez
export function bigShapes(B, barSec, opts = {}) {
  const n = B.length, look = opts.look ?? (barSec >= 86400 ? 120 : 240), k = opts.k ?? (barSec >= 86400 ? 2 : 3);
  if (n < 60) return { lines: [], forms: [], cross: [], dens: null };
  const A = atrOf(B), from = Math.max(0, n - look), { H, L } = pivots(B, k, from);
  const U = linesOf(B, A, H, 1, n), D = linesOf(B, A, L, -1, n);
  // alapvonalak (2026-12-15, Zsófi: „kvázi ez a nagyobb timeframe egyik alapvető trendvonala 2 érintéssel”): két fő fordulópont
  //  (a ±2k gyertyás környezet legnagyobb csúcsa / legkisebb alja) között húzott vonal 2 érintéssel is számít, ha közben záró nem törte át
  for (const [side, arr] of [[1, U], [-1, D]]) { const K = 4 * k, val = i => side > 0 ? B[i].h : B[i].l, M = [];
    for (let i = Math.max(K, from); i < n - k; i++) { let ok = true; for (let j = Math.max(0, i - K); j <= Math.min(n - 1, i + K); j++) if (j !== i && side * (val(j) - val(i)) > 0) { ok = false; break; } if (ok) M.push(i); }
    for (let x = 0; x < M.length; x++) for (let y = x + 1; y < M.length; y++) { const i1 = M[x], i2 = M[y]; if (i2 - i1 < 2 * k) continue;
      const sl = (val(i2) - val(i1)) / (i2 - i1), at = i => val(i1) + sl * (i - i1);
      let bad = 0; for (let i = i1; i <= i2; i++) if (side * (B[i].c - at(i)) > 0.5 * A[i]) bad++; if (bad) continue;
      if (M.some(i => i > i1 && i < i2 && side * (val(i) - at(i)) > 0.3 * A[i])) continue;   // köztes fő fordulópont nem lóghat túl rajta
      const pNow = at(n - 1); if (!(pNow > 0) || Math.abs(pNow / B[n - 1].c - 1) > 0.15 || i2 < n - 1 - (n - 1 - from) / 2) continue;
      if (arr.some(q => [i1, i2, n - 1].every(i => Math.abs(q.p1 + q.s * (i - q.i1) - at(i)) <= 0.4 * A[Math.min(i, n - 1)]))) continue;
      arr.push({ side, i1, p1: val(i1), s: sl, tch: [i1, i2], last: i2, n: 2, span: i2 - i1, base: true }); } }
  const all = [...U, ...D];
  const tAt = i => i < n ? B[i].t : B[n - 1].t + (i - n + 1) * barSec * 1000;
  const at = (q, i) => q.p1 + q.s * (i - q.i1), now = n - 1, P = B[n - 1].c, a = A[n - 1];
  const big = barSec >= 14400, lines = all.map(q => ({ side: q.side, n: q.n, base: !!q.base, third: q.n === 2 ? (big ? "tart" : "áttöri") : null, t1: B[q.i1].t, p1: q.p1, t2: tAt(now), p2: at(q, now), tLast: B[q.last].t,
    broken: q.side > 0 ? P > at(q, now) : P < at(q, now), i1: q.i1, s: q.s, erint: q.tch.map(i => [B[i].t, q.side > 0 ? B[i].h : B[i].l]) }));   // erint: az érintések kanócvégei (átlónyilak, 2027-01-01)
  // formák: felső + alsó vonal, a két vonal érintései legalább a rövidebb felénél átfednek
  const forms = [];
  for (const u of U) for (const d of D) {
    const a0 = Math.max(u.i1, d.i1), a1 = Math.min(u.last, d.last); if (a1 - a0 < 0.5 * Math.min(u.span, d.span) || a1 - a0 < 6) continue;
    const s0 = Math.min(u.i1, d.i1), w0 = at(u, s0) - at(d, s0), w1 = at(u, now) - at(d, now); if (!(w0 > 0) || !(w1 > 0)) continue;
    const len = now - s0, [ut, lt] = FORMS(u.s * len / a, d.s * len / a, 1.5);
    const conv = w1 < 0.75 * w0, div = w1 > 1.33 * w0; let name, dir;
    if (conv) { if (ut < 0 && lt < 0) [name, dir] = ["lefelé szűkülő ék", 1]; else if (ut > 0 && lt > 0) [name, dir] = ["felfelé szűkülő ék", -1];
      else if (ut === 0 && lt > 0) [name, dir] = ["emelkedő háromszög", 1]; else if (ut < 0 && lt === 0) [name, dir] = ["eső háromszög", -1];
      else [name, dir] = ["szimmetrikus háromszög", 0]; }
    else if (div) { if (ut > 0 && lt > 0) [name, dir] = ["felfelé táguló ék", -1]; else if (ut < 0 && lt < 0) [name, dir] = ["lefelé táguló ék", 1];
      else [name, dir] = ["megafon (táguló forma)", 0]; }
    else { if (ut === 0 && lt === 0) [name, dir] = ["téglalap", 0]; else [name, dir] = [ut > 0 ? "emelkedő csatorna" : "eső csatorna", 0]; }
    const hgt = Math.max(w0, w1), up = at(u, now), dn = at(d, now);
    // Zsófi mérési módja: átlók az egymást követő (felső ↔ alsó) érintések között; TP1 = a legkisebb, TP2 = a második legkisebb átló
    const T2 = [...u.tch.map(i => [i, B[i].h]), ...d.tch.map(i => [i, -B[i].l])].sort((x, y) => x[0] - y[0]), dg = [];
    const dgE = [];
    for (let q = 1; q < T2.length; q++) if (Math.sign(T2[q][1]) !== Math.sign(T2[q - 1][1]) && T2[q][0] - T2[q - 1][0] >= 2) { const v = Math.abs(Math.abs(T2[q][1]) - Math.abs(T2[q - 1][1])); dg.push(v); dgE.push({ v, a: [B[T2[q - 1][0]].t, Math.abs(T2[q - 1][1])], b: [B[T2[q][0]].t, Math.abs(T2[q][1])] }); }
    dg.sort((x, y) => x - y); dgE.sort((x, y) => x.v - y.v); const d1 = dg[0] ?? hgt, d2 = dg[1] ?? d1;
    let apex = null; if (u.s !== d.s) { const ix = (d.p1 - d.s * d.i1 - u.p1 + u.s * u.i1) / (u.s - d.s); if (ix > now && ix < now + 3 * len) apex = { t: tAt(Math.round(ix)), p: at(u, ix) }; }
    // kitörés (zóróval) a két vonal utolsó érintése után – a legutóbbi számít; ha az ár azóta visszazárt a formába: „visszatért” (bukott kitörés / visszateszt)
    let bo = null, inside = true;
    for (let i = Math.max(u.last, d.last) + 1; i <= now; i++) { const cu = B[i].c > at(u, i), cd = B[i].c < at(d, i);
      if (inside && (cu || cd)) { bo = { d: cu ? 1 : -1, i, t: B[i].t, p: at(cu ? u : d, i) }; inside = false; } else if (!cu && !cd) inside = true; }
    const state = !bo ? "benne" : (bo.d > 0 ? "kitört felfelé" : "kitört lefelé") + (inside ? `, visszatért a formába – a TP él, amíg az ${bo.d > 0 ? "alsó" : "felső"} vonal záróáron tart` : "");
    const bU = bo && bo.d > 0 ? bo.p : up, bD = bo && bo.d < 0 ? bo.p : dn;
    // (Zsófi, 2026-12-15: „Ha csak átszúr rajta kanóccal, az nem áttörés, viszont a nyilakat ott ki lehet tenni már, mert szándékot jelez”)
    //  kanócos átszúrás: a két vonal utolsó érintése után a legutóbbi gyertya, amelynek kanóca 0,3 ATR-nél jobban túlment a vonalon, de a záró a formán belül maradt
    let probe = null; if (!bo) for (let i = now; i > Math.max(u.last, d.last); i--) {
      if (B[i].h > at(u, i) + 0.3 * A[i] && B[i].c <= at(u, i)) { probe = { d: 1, t: B[i].t, p: at(u, i) }; break; }
      if (B[i].l < at(d, i) - 0.3 * A[i] && B[i].c >= at(d, i)) { probe = { d: -1, t: B[i].t, p: at(d, i) }; break; } }
    // döntési pont (Zsófi, 2026-12-15): a két vonal kereszteződése (csúcspont) ±3 gyertyán belül van, és az ár 0,5 ATR-en belül van tőle –
    //  itt dől el, hogy a letört vonal visszatesztje elutasítással (a kitörés iránya él) vagy visszatöréssel végződik
    let dec = null; if (u.s !== d.s) { const ix = (d.p1 - d.s * d.i1 - u.p1 + u.s * u.i1) / (u.s - d.s), px = at(u, ix);
      if (Math.abs(ix - now) <= 3 && Math.abs(P - px) <= 0.5 * A[now]) dec = { t: tAt(Math.round(ix)), p: px }; }
    forms.push({ name, dir, up, dn, tUp: bU + d2, tDn: bD - d2, tUp1: bU + d1, tDn1: bD - d1, tUpF: bU + hgt, tDnF: bD - hgt, bo, probe, dec, tP1: probe ? probe.p + probe.d * d1 : null, tP2: probe ? probe.p + probe.d * d2 : null, h: hgt, diag: dg, diagE: dgE, t0: B[s0].t, state, apex, nT: u.n + d.n, u: lines[all.indexOf(u)], d: lines[all.indexOf(d)] }); }
  forms.sort((x, y) => y.nT - x.nT);
  // egy vonalpár csak egyszer: a legtöbb érintésű forma marad egy felső vagy alsó vonalra
  // egy vonal legfeljebb két formában szerepelhet (Zsófi rajzán is több forma osztozik egy vonalon)
  const use = new Map(), F = [];
  for (const f of forms) { if ((use.get(f.u) || 0) >= 2 || (use.get(f.d) || 0) >= 2) continue;
    if (F.some(g => g.name === f.name && Math.abs(g.up - f.up) <= a && Math.abs(g.dn - f.dn) <= a)) continue;   /* azonos forma kétszer nem */ use.set(f.u, (use.get(f.u) || 0) + 1); use.set(f.d, (use.get(f.d) || 0) + 1); F.push(f); }
  // metszésidők: bármely két vonal kereszteződése a múlt 3 és a jövő 14 gyertyáján belül (a jövőbe mutató a figyelmeztetés)
  const cross = [];
  for (let x = 0; x < all.length; x++) for (let y = x + 1; y < all.length; y++) { const p = all[x], q = all[y]; if (p.s === q.s) continue;
    const ix = (q.p1 - q.s * q.i1 - p.p1 + p.s * p.i1) / (p.s - q.s); if (ix < now - 3 || ix > now + (opts.ahead ?? 14)) continue;
    const pr = at(p, ix); if (!(pr > 0) || Math.abs(pr / P - 1) > 0.25) continue;
    cross.push({ i: ix, t: tAt(Math.round(ix)), p: pr, n: p.n + q.n }); }
  cross.sort((x, y) => x.t - y.t);
  // sűrűség: a vonalak mostani értéke, csoportosítva (0,5 ATR-en belül egy csoport)
  const vals = lines.map(l => l.p2).filter(v => Math.abs(v / P - 1) < 0.2).sort((x, y) => x - y), grp = [];
  for (const v of vals) { const g = grp[grp.length - 1]; if (g && v - g.hi <= 0.5 * a) { g.hi = v; g.n++; } else grp.push({ lo: v, hi: v, n: 1 }); }
  return { lines, forms: F.slice(0, opts.maxForms ?? 10), cross, dens: { P, above: grp.filter(g => g.lo > P), below: grp.filter(g => g.hi < P) }, atr: a }; }

// összesítés több idősíkra: [{ tf, w, r }] → szöveg és számok
export function bigSummary(rs) {
  let up = 0, dn = 0, wu = 0, wd = 0; const parts = [];
  for (const { tf, w, r } of rs) { if (!r) { parts.push(tf); continue; } const u = r.forms.filter(f => f.dir > 0).length, d = r.forms.filter(f => f.dir < 0).length;
    up += u; dn += d; wu += u * w; wd += d * w; parts.push(`${tf}: ${u} fel / ${d} le / ${r.forms.length - u - d} semleges`); }
  return { up, dn, wu, wd, text: `Nagy formák – ${parts.join(" · ")} · súlyozva (5m×0,5, 15m×1, 1h×2, 4h×4, 1D×8): fel ${wu}, le ${wd}` }; }

// rajzréteg: vonalak, formacímkék, célnyilak, metszésidők, sűrűségcsoportok
export function bigLayer(bars, barSec, rs) {
  const items = []; if (!bars.length) return items; const f2 = x => x.toFixed(2), last = bars[bars.length - 1].t, ext = last + barSec * 1000 * 12;
  const S = bigSummary(rs);
  for (const { tf, r } of rs) { if (!r) continue;
    const wid = tf === "1D" ? 2 : 1.5;
    for (const l of r.lines) if (l.third && Math.abs(l.p2 / bars[bars.length - 1].c - 1) < 0.03) items.push({ type: "label", t: ext, p: l.p2 + (l.p2 - l.p1) * (ext - l.t2) / Math.max(1, l.t2 - l.t1), text: `${tf} ${l.base ? "alapvonal" : "vonal"}, 2 érintés – 3.: valószínűleg ${l.third}`, color: l.side > 0 ? "#E91E63" : "#00897B", size: 10, align: "left", vAlign: "middle" });
    for (const l of r.lines) items.push({ type: "line", t1: l.t1, p1: l.p1, t2: ext, p2: l.p2 + (l.p2 - l.p1) * (ext - l.t2) / Math.max(1, l.t2 - l.t1), color: l.side > 0 ? "#E91E63" : "#00897B", width: wid, style: l.broken ? "dashed" : "solid" });
    for (const f of r.forms.slice(0, 5)) { const col = f.dir > 0 ? "#089981" : f.dir < 0 ? "#F23645" : "#787B86";
      items.push({ type: "label", t: f.t0, p: f.dir < 0 ? f.up : f.dn, text: `${tf} ${f.name} (${f.state}) · TP2 fel ${f2(f.tUp)} / le ${f2(f.tDn)} · teljes magasság: ${f2(f.tUpF)} / ${f2(f.tDnF)}`, color: col, size: 10, align: "left", vAlign: f.dir < 0 ? "above" : "below" });
      if (f.bo) { const d = f.bo.d, from = d > 0 ? f.up : f.dn;
        const t1 = f.bo ? f.bo.t : last, p1 = f.bo ? f.bo.p : from; items.push({ type: "line", t1, p1, t2: Math.max(ext, t1 + barSec * 1000 * 12), p2: d > 0 ? f.tUp : f.tDn, color: col, width: 2, style: "solid", arrow: true }); }
      if (f.dec) items.push({ type: "label", t: f.dec.t, p: f.dec.p, text: `⚑ ${tf} döntési pont ${f2(f.dec.p)}: ${f.name} csúcspontja / vonalkereszteződés${f.bo ? ` – a ${f.bo.d > 0 ? "felfelé" : "lefelé"} kitörés visszatesztje` : ""}`, color: "#FF6D00", size: 11, align: "center", vAlign: "above" });
      if (f.probe) { const pc = f.probe.d > 0 ? "#089981" : "#F23645", t2 = Math.max(ext, f.probe.t + barSec * 1000 * 12);
        items.push({ type: "line", t1: f.probe.t, p1: f.probe.p, t2, p2: f.tP1, color: pc, width: 1.5, style: "dashed", arrow: true });
        items.push({ type: "line", t1: f.probe.t, p1: f.probe.p, t2, p2: f.tP2, color: pc, width: 1.5, style: "dashed", arrow: true });
        items.push({ type: "label", t: t2, p: f.tP2, text: `${tf} ${f.name}: kanócos átszúrás ${f.probe.d > 0 ? "felfelé" : "lefelé"} – szándék, nem áttörés · TP1 ${f2(f.tP1)} / TP2 ${f2(f.tP2)}`, color: pc, size: 10, align: "left", vAlign: f.probe.d > 0 ? "above" : "below" }); }
      if (f.apex) items.push({ type: "label", t: f.apex.t, p: f.apex.p, text: `◆ ${tf} csúcspont`, color: col, size: 10, align: "center", vAlign: "above" }); }
    for (const c of r.cross.filter(c => c.t > last)) items.push({ type: "label", t: c.t, p: c.p, text: `✕ ${tf} vonalkereszteződés`, color: "#FF9800", size: 10, align: "center", vAlign: "below" });
    if (r.dens) for (const g of [...r.dens.above, ...r.dens.below]) if (g.n >= 2) { items.push({ type: "box", t1: last, p1: g.lo - r.atr * 0.1, t2: ext, p2: g.hi + r.atr * 0.1, bg: "rgba(255,152,0,0.15)", border: "rgba(255,152,0,0.6)" }); items.push({ type: "label", t: ext, p: g.hi, text: `${tf}: ${g.n} vonal ${f2(g.lo)}–${f2(g.hi)}`, color: "#FF9800", size: 10, align: "right", vAlign: "above" }); } }
  const CF = bigConfluence(rs, bars[bars.length - 1].c);
  for (const z of CF.zones.slice(0, 6)) { const col = z.d > 0 ? "#089981" : "#F23645";
    items.push({ type: "box", t1: last, p1: z.hi, t2: ext, p2: z.lo, bg: z.d > 0 ? "rgba(8,153,129,0.18)" : "rgba(242,54,69,0.18)", border: col });
    items.push({ type: "label", t: ext, p: z.d > 0 ? z.hi : z.lo, text: `célegyezés ${z.d > 0 ? "fel" : "le"}: ${f2(z.lo)}–${f2(z.hi)} · ${z.n} forma (${z.tfs.join(", ")}), súly ${z.w}`, color: col, size: 10, align: "right", vAlign: z.d > 0 ? "above" : "below" }); }
  const nx = rs.flatMap(({ tf, r }) => (r ? r.cross : []).filter(c => c.t > last).map(c => ({ ...c, tf }))).sort((x, y) => x.t - y.t)[0];
  const hu = t => new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(t);
  items.push({ type: "label", t: last, p: bars[bars.length - 1].h, text: S.text + ` · VEZETŐ IRÁNY: ${CF.lead.d > 0 ? "↑" : CF.lead.d < 0 ? "↓" : "↔"}${CF.lead.src === "áttörés" ? ` (${CF.lead.tf} ${CF.lead.name} ${CF.lead.d > 0 ? "felfelé" : "lefelé"} tört ${hu(CF.lead.t)}, ${f2(CF.lead.p)})` : " (" + CF.lead.src + ")"}` + ` · irány a kitörés / a forma iránya szerint: fel ${CF.dirs.fel} (súly ${CF.dirs.wFel}), le ${CF.dirs.le} (súly ${CF.dirs.wLe})` + (nx ? ` · következő vonalkereszteződés: ${hu(nx.t)} (${nx.tf}, ${f2(nx.p)}) – a 2 éves mérésben csak gyenge, nem biztos fordulójel` : ""), color: "#FF9800", size: 11, align: "right", vAlign: "above" });
  return items; }

// idősík-átalakítás (a chart gyertyáiból 4h)
export function resample(bars, ms) { const out = []; let cur = null;
  for (const b of bars) { const k = Math.floor(b.t / ms) * ms; if (!cur || cur.t !== k) { if (cur) out.push(cur); cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 }; }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v || 0; } }
  if (cur) out.push(cur); return out; }

// célegyezés (konfluencia): a formák céljai (TP1, TP2) a kitörés irányában – benne lévő formánál a forma szokásos iránya felé –
//  csoportosítva; egy csoport = a 4h ATR felén belüli célok. Súly: 1h×2, 4h×4, 1D×8.
export function bigConfluence(rs, P) {
  const T = [], ref = (rs.find(x => x.r && x.tf.startsWith("4h")) || rs.find(x => x.r) || {}).r, a = ref ? ref.atr : P * 0.02;
  for (const { tf, w, r } of rs) { if (!r) continue;
    for (const f of r.forms) { const d = f.bo ? f.bo.d : f.dir; if (!d) continue;
      for (const [k, p] of [["TP1", d > 0 ? f.tUp1 : f.tDn1], ["TP2", d > 0 ? f.tUp : f.tDn]]) if (d * (p - P) > 0) T.push({ p, d, w, tf, nm: `${tf} ${f.name} ${k}` }); } }
  T.sort((x, y) => x.p - y.p); const Z = [];
  for (const t of T) { const z = Z[Z.length - 1]; if (z && t.p - z.hi <= 0.5 * a && z.d === t.d) { z.hi = t.p; z.it.push(t); } else Z.push({ lo: t.p, hi: t.p, d: t.d, it: [t] }); }
  for (const z of Z) { z.n = new Set(z.it.map(t => t.nm.replace(/ TP[12]$/, ""))).size; z.w = z.it.reduce((x, t) => x + t.w, 0); z.tfs = [...new Set(z.it.map(t => t.tf))]; }
  const dirs = { fel: 0, le: 0, wFel: 0, wLe: 0 };
  for (const { w, r } of rs) if (r) for (const f of r.forms) { const d = f.bo ? f.bo.d : f.dir; if (d > 0) { dirs.fel++; dirs.wFel += w; } else if (d < 0) { dirs.le++; dirs.wLe += w; } }
  // vezető irány (Zsófi, 2026-12-15: „Amelyiknek a trendvonalát áttöri. Amúgy általánosságban a nagyobb természetesen.”): a legutóbbi záróáras
  //  áttörés iránya (azonos időn – a nagyobb idősík gyertyáján belül – a nagyobb idősíké); ha nincs áttörés, a súlyozott formairány
  let lead = null;
  for (const { tf, w, r } of rs) if (r) for (const f of r.forms) if (f.bo) { const c = { d: f.bo.d, t: f.bo.t, w, tf, name: f.name, p: f.bo.p };
    if (!lead || c.t > lead.t + 3600000 * (lead.w >= c.w ? 0 : 1) || (Math.abs(c.t - lead.t) <= 3600000 && c.w > lead.w)) lead = c; }
  const lead2 = lead ? { ...lead, src: "áttörés" } : { d: Math.sign(dirs.wFel - dirs.wLe), src: "súlyozás (nagyobb idősík)" };
  return { zones: Z.filter(z => z.n >= 2).sort((x, y) => y.w - x.w), dirs, lead: lead2 }; }
