// Elliott-hullámszámolás és útvonal (2026-12-15, Zsófi: „ami eleve cikkcakkforma, az tud elliott wave lenni … építsd be, az is útvonalat rajzol,
//  ezt pontosíthatja plö a wyckoff, a napi ict, mind rajz”). CSAK RAJZ ÉS JELZÉS – a kereskedést nem változtatja.
//
// SZABÁLYOK (megsértésük kizárja a számolást – Frost & Prechter):
//  impulzus: a 2. hullám nem megy az 1. kezdete mögé · a 3. túlmegy az 1. végén · a 3. sosem a legrövidebb (1, 3, 5 közül) ·
//            a 4. nem lép az 1. ártartományába (kivétel: diagonális) · az 5. legalább a 4. 70 %-a
//  diagonális (ék): mint az impulzus, de a 4. átfedi az 1-et; a hullámok rövidülnek (szűkülő ék): 1 > 3 > 5 és 2 > 4
//  cikkcakk (A-B-C): B nem megy A kezdete mögé, C túlmegy A végén · lapos (flat): B ≥ A 90 %-a · táguló lapos: B > A
//  szűkülő háromszög (A-B-C-D-E): minden láb rövidebb az előzőnél, a vonalak szűkülnek
// IRÁNYELVEK (pontot adnak, nem zárnak ki): 2. hullám 50–61,8 % · 3. = 1,618 × 1. · 4. 23,6–38,2 % · váltakozás (a 2. és a 4. mélysége
//  eltér) · 5. ≈ 1. vagy 0,618 × (0→3) · cikkcakkban C = A (1,272 / 1,618) · B 50–61,8 % · lapos B ≈ A, C kicsit túl A végén ·
//  a korrekció gyakran a 4. hullám tartományáig ér (38,2–61,8 %) · időarány: a 4. ≈ a 2. ideje, C ≈ A ideje.
// PONTOSÍTÁS: a Wyckoff-fázis (akkumuláció / markup → fel, disztribúció / markdown → le) és a napi ICT-forgatókönyv iránya
//  +2 pontot ad annak a számolásnak, amelynek a következő lába arra mutat.

const atrArr = (B, n = 14) => { const a = []; let s = 0;
  for (let i = 0; i < B.length; i++) { const tr = i ? Math.max(B[i].h - B[i].l, Math.abs(B[i].h - B[i - 1].c), Math.abs(B[i].l - B[i - 1].c)) : B[i].h - B[i].l;
    s = i < n ? s + tr : s; a.push(i < n ? s / (i + 1) : (a[i - 1] * (n - 1) + tr) / n); } return a; };

// ATR-alapú cikkcakk: fordulópont, ha az ár m × ATR-rel visszajön a szélsőtől; a futó szélső (még meg nem erősített) is a végére kerül
export function zigzag(B, m = 3, from = 0) {
  const A = atrArr(B), P = []; let d = 0, ei = from;
  for (let i = from + 1; i < B.length; i++) {
    if (d >= 0 && B[i].h >= B[ei].h && (d > 0 || B[i].h > B[from].h)) { if (d === 0) d = 1; ei = i; continue; }
    if (d <= 0 && B[i].l <= B[ei].l && (d < 0 || B[i].l < B[from].l)) { if (d === 0) d = -1; ei = i; continue; }
    if (d > 0 && B[ei].h - B[i].l >= m * A[i]) { P.push({ i: ei, p: B[ei].h, hi: true }); d = -1; ei = i; }
    else if (d < 0 && B[i].h - B[ei].l >= m * A[i]) { P.push({ i: ei, p: B[ei].l, hi: false }); d = 1; ei = i; } }
  if (d) P.push({ i: ei, p: d > 0 ? B[ei].h : B[ei].l, hi: d > 0, run: true });
  return P; }

const near = (x, t, tol) => Math.abs(x - t) <= tol;
const rt = (a, b, c) => Math.abs((c - b) / (b - a));   // c visszahúzása az a→b lábon

function impulse(Q, dir) {   // Q: 6 pont (0..5); vissza: null (szabálysértés) vagy { kind, sc, notes }
  const [p0, p1, p2, p3, p4, p5] = Q.map(q => q.p), L = (a, b) => dir * (b - a);
  const w1 = L(p0, p1), w3 = L(p2, p3), w5 = L(p4, p5);
  if (!(w1 > 0 && L(p1, p2) < 0 && w3 > 0 && L(p3, p4) < 0 && w5 > 0)) return null;
  if (dir * (p2 - p0) <= 0) return null;                    // a 2. nem megy az 1. kezdete mögé
  if (dir * (p3 - p1) <= 0) return null;                    // a 3. túlmegy az 1. végén
  if (dir * (p4 - p2) <= 0) return null;                    // a 4. nem megy a 2. vége (a 3. kezdete) mögé
  if (w3 < w1 && w3 < w5) return null;                      // a 3. sosem a legrövidebb
  if (w5 < 0.7 * Math.abs(L(p3, p4))) return null;          // az 5. legalább a 4. 70 %-a
  let kind = "impulzus", sc = 4; const notes = [];
  if (dir * (p4 - p1) <= 0) {   // a 4. átfedi az 1-et: csak diagonális lehet (szűkülő: 1 > 3 > 5 és 2 > 4; táguló: 1 < 3 < 5 és 2 < 4; vagy közel egyforma lábak)
    const a2 = Math.abs(L(p1, p2)), a4 = Math.abs(L(p3, p4)), eq = Math.max(w1, w3, w5) / Math.min(w1, w3, w5) <= 1.25;
    if (w1 > w3 && w3 > w5 && a2 > a4) { kind = "szűkülő diagonális (ék)"; sc = 3; }
    else if (w1 < w3 && w3 < w5 && a2 < a4) { kind = "táguló diagonális"; sc = 2; }
    else if (eq) { kind = "diagonális (egyforma lábak, a 4. átfedi az 1-et)"; sc = 2; }
    else return null;
    notes.push("a 4. hullám az 1. ártartományában – szabály szerint csak diagonálisban (kezdő: 1. / A hullám, záró: 5. / C hullám)"); }
  const r2 = rt(p0, p1, p2), r4 = rt(p2, p3, p4);
  if (r2 >= 0.5 && r2 <= 0.65) { sc += 2; notes.push("2. hullám 50–61,8 %"); } else if (r2 >= 0.38 && r2 <= 0.79) sc += 1;
  const x3 = w3 / w1; if (near(x3, 1.618, 0.15)) { sc += 2; notes.push("3. = 1,618 × 1."); } else if (x3 >= 1.2) sc += 1;
  if (r4 >= 0.23 && r4 <= 0.5) { sc += r4 <= 0.42 ? 2 : 1; notes.push(`4. hullám ${Math.round(r4 * 100)} %`); }
  if (Math.abs(r2 - r4) >= 0.15) { sc += 1; notes.push("váltakozás"); }
  if (near(w5 / w1, 1, 0.15) || near(w5 / Math.abs(L(p0, p3)), 0.618, 0.08)) { sc += 1; notes.push("5. ≈ 1. / 0,618 × (0→3)"); }
  if (dir * (p5 - p3) < 0) { notes.push("csonka 5. (nem ment túl a 3. végén)"); sc -= 1; }
  return { kind, sc, notes }; }

// a korrekció osztályozása: A-B kész → milyen C várható
function abcTargets(pA0, pA, pB, dir) {   // dir: a korrekció iránya (A iránya)
  const a = Math.abs(pA - pA0), b = Math.abs(pB - pA), r = b / a;
  if (r > 1.05) return { kind: "táguló lapos (expanded flat)", C: [pB + dir * 1.618 * a, pB + dir * 1.272 * a], N: ["C? (1,618 × A)", "C? (1,272 × A)"], r };
  if (r >= 0.9) return { kind: "lapos (flat)", C: [pB + dir * 1.0 * a, pB + dir * 1.272 * a], N: ["C? (= A)", "C? (1,272 × A)"], r };
  return { kind: "cikkcakk (zigzag)", C: [pB + dir * 1.0 * a, pB + dir * 1.618 * a], N: ["C? (= A)", "C? (1,618 × A)"], r }; }

export function ewCounts(B, barSec, opts = {}) {
  const n = B.length; if (n < 50) return { counts: [] };
  const look = opts.look ?? 300, m = opts.m ?? 3, from = Math.max(0, n - look);
  const P = zigzag(B, m, from); if (P.length < 4) return { counts: [], P };
  const ms = barSec * 1000, last = B[n - 1], tOf = i => B[Math.min(i, n - 1)].t, dt = (a, b) => (tOf(b) - tOf(a));
  const bias = opts.bias || 0, out = [];
  const add = c => { if (bias && c.next && Math.sign(c.next) === Math.sign(bias)) { c.sc += 2; c.notes.push(`a ${opts.biasSrc || "Wyckoff / ICT"} iránya megerősíti`); } out.push(c); };
  const lbl = (Q, names) => Q.map((q, k) => ({ t: tOf(q.i), p: q.p, txt: names[k] }));
  // fokok (2026-12-15): a cikkcakk minden fordulópontja nem hullámvég – a belső kilengések átugorhatók. Az összes váltakozó részsorozat
  //  (a mai utolsó ponttal a végén), amelyben minden pont a két szomszédja közti szakasz szélsője, egy lehetséges számolás alapja.
  const N0 = Math.max(0, P.length - 18), SEQ = [];
  const ext = (j, k) => { const hi = P[k].hi; for (let x = j; x <= k; x++) if (P[x].hi === hi && (hi ? P[x].p > P[k].p : P[x].p < P[k].p)) return false; return true; };
  const grow = (seq) => { SEQ.push(seq); if (seq.length >= 9) return; const cur = seq[0];
    for (let j = cur - 1; j >= N0; j--) { if (P[j].hi === P[cur].hi) continue; if (!ext(j, cur)) continue;
      // P[j] a [j, cur] szakasz ellentétes szélsője
      let ok = true; for (let x = j; x <= cur; x++) if (P[x].hi === P[j].hi && (P[j].hi ? P[x].p > P[j].p : P[x].p < P[j].p)) { ok = false; break; }
      if (ok) grow([j, ...seq]); } };
  grow([P.length - 1]);
  // 1) teljes impulzus (+ korrekció 0–3 lábbal)
  for (const S of SEQ) { if (S.length < 6) continue;
    const Q = S.slice(0, 6).map(x => P[x]), dir = Math.sign(Q[1].p - Q[0].p), imp = impulse(Q, dir); if (!imp) continue;
    const rest = S.slice(6).map(x => P[x]), q5 = Q[5], q0 = Q[0], H = Math.abs(q5.p - q0.p), Tw = dt(q0.i, q5.i);
    const names = ["0", "1", "2", "3", "4", "5"], c = { type: `${imp.kind} 1–5`, dir, sc: imp.sc, notes: [...imp.notes], pts: lbl(Q, names), path: [], inval: null };
    const w4 = Q[4].p, cd = -dir;
    if (rest.length === 0) {   // a korrekció még nem indult / az 5. fut
      const A = q5.p + cd * 0.382 * H, Bp = A - cd * 0.5 * Math.abs(A - q5.p), C = Bp + cd * Math.abs(A - q5.p);
      c.path = [{ t: q5.t ?? tOf(q5.i), p: q5.p, txt: "5" }, { t: tOf(q5.i) + Tw * 0.25, p: A, txt: "A?" }, { t: tOf(q5.i) + Tw * 0.4, p: Bp, txt: "B?" }, { t: tOf(q5.i) + Tw * 0.65, p: C, txt: `C? (a 4. hullám tartománya ${w4.toFixed(2)})` }];
      c.type += " – kész, ABC-korrekció várható"; c.inval = { p: q5.p, txt: `ha ${dir > 0 ? "fölé" : "alá"} megy: az 5. még nyúlik` }; c.next = cd; }
    else if (rest.length === 1) { const a = rest[0], A = Math.abs(a.p - q5.p), Bp = a.p - cd * 0.618 * A, Ta = dt(q5.i, a.i);
      c.pts.push({ t: tOf(a.i), p: a.p, txt: "A" }); c.type += " → A";
      c.path = [{ t: tOf(a.i), p: a.p, txt: "A" }, { t: tOf(a.i) + Ta * 0.618, p: Bp, txt: "B? (50–61,8 %)" }, { t: tOf(a.i) + Ta * 1.6, p: Bp + cd * A, txt: "C? (= A)" }];
      c.inval = { p: q5.p, txt: "B nem megy az 5. vége mögé (cikkcakk) – ha igen: táguló lapos" }; c.next = -cd;
      if (a.run) c.notes.push("az A még futhat"); }
    else if (rest.length === 2) { const a = rest[0], b = rest[1], cl = abcTargets(q5.p, a.p, b.p, cd), Ta = dt(q5.i, a.i);
      c.pts.push({ t: tOf(a.i), p: a.p, txt: "A" }, { t: tOf(b.i), p: b.p, txt: "B" }); c.type += ` → A-B, ${cl.kind}`;
      c.path = [{ t: tOf(b.i), p: b.p, txt: "B" }, ...cl.C.map((x, k) => ({ t: tOf(b.i) + Ta * (1 + 0.3 * k), p: x, txt: cl.N[k] }))];
      if (near(cl.r, 0.56, 0.07)) { c.sc += 1; c.notes.push(`B ${Math.round(cl.r * 100)} %`); }
      if (Math.abs(cl.C[0] - w4) <= Math.abs(H) * 0.12) { c.sc += 1; c.notes.push("C = A a 4. hullám tartományában"); }
      c.inval = { p: q0.p, txt: "a korrekció nem mehet az impulzus kezdete mögé (különben más a számolás)" }; c.next = cd;
      if (b.run) c.notes.push("a B még futhat"); }
    else if (rest.length === 3) { const a = rest[0], b = rest[1], cc = rest[2], A = Math.abs(a.p - q5.p), Cl = Math.abs(cc.p - b.p);
      c.pts.push({ t: tOf(a.i), p: a.p, txt: "A" }, { t: tOf(b.i), p: b.p, txt: "B" }, { t: tOf(cc.i), p: cc.p, txt: "C" });
      if (near(Cl / A, 1, 0.12) || near(Cl / A, 1.618, 0.15) || near(Cl / A, 0.618, 0.08)) { c.sc += 2; c.notes.push(`C = ${(Cl / A).toFixed(2)} × A`); }
      if (cc.run) { c.type += " → A-B-C, a C fut"; c.path = [{ t: tOf(cc.i), p: cc.p, txt: "C" }, { t: tOf(cc.i), p: b.p + cd * A, txt: "C? (= A)" }, { t: tOf(cc.i), p: b.p + cd * 1.618 * A, txt: "C? (1,618 × A)" }]; c.next = cd; }
      else { c.type += " → A-B-C kész, új impulzus várható"; const I = Math.abs(q5.p - q0.p);
        c.path = [{ t: tOf(cc.i), p: cc.p, txt: "C" }, { t: tOf(cc.i) + Tw * 0.2, p: cc.p + dir * 0.382 * I, txt: "1?" }, { t: tOf(cc.i) + Tw * 0.3, p: cc.p + dir * 0.382 * I * 0.4, txt: "2?" }, { t: tOf(cc.i) + Tw * 0.6, p: cc.p + dir * 0.382 * I * (0.4 + 1.618), txt: "3? (1,618 × 1.)" }];
        c.next = dir; }
      c.inval = { p: q0.p, txt: "az impulzus kezdete" }; }
    else continue;
    // a korrekció célja nem eshet az impulzus kezdete mögé: az ilyen célt elhagyja, és ha nem marad cél, a számolás gyengébb
    if (c.inval && c.inval.p === q0.p && c.next === cd) { const ok = c.path.filter((q, k) => !k || cd * (q.p - q0.p) < 0);
      if (ok.length < c.path.length) { c.notes.push("a C = A / 1,618 × A cél az impulzus kezdete mögé esne – onnan már más a számolás"); c.sc -= ok.length > 1 ? 1 : 3; c.path = ok.length > 1 ? ok : c.path; } }
    add(c); }
  // 2) futó impulzus: 1-2, 1-2-3, 1-2-3-4 a végén (az utolsó pont a futó szélső lehet)
  for (const S of SEQ) { const k = S.length; if (k < 3 || k > 5) continue; const Q = S.map(x => P[x]), dir = Math.sign(Q[1].p - Q[0].p), L = (a, b) => dir * (b - a);
    if (!(L(Q[0].p, Q[1].p) > 0 && L(Q[1].p, Q[2].p) < 0)) continue; if (dir * (Q[2].p - Q[0].p) <= 0) continue;
    const w1 = L(Q[0].p, Q[1].p), T1 = dt(Q[0].i, Q[1].i), r2 = rt(Q[0].p, Q[1].p, Q[2].p);
    const c = { type: "", dir, sc: 2, notes: [], pts: lbl(Q, ["0", "1", "2", "3", "4"].slice(0, k)), path: [], inval: null };
    if (r2 >= 0.5 && r2 <= 0.65) { c.sc += 2; c.notes.push("2. hullám 50–61,8 %"); } else if (r2 >= 0.38 && r2 <= 0.79) c.sc += 1;
    if (k === 3) { const p3 = Q[2].p + dir * 1.618 * w1;
      c.type = "impulzus 1–2 → a 3. hullám jöhet"; c.next = dir;
      c.path = [{ t: tOf(Q[2].i), p: Q[2].p, txt: "2" }, { t: tOf(Q[2].i) + T1 * 1.618, p: p3, txt: "3? (1,618 × 1.)" }, { t: tOf(Q[2].i) + T1 * 2.3, p: p3 - dir * 0.382 * 1.618 * w1, txt: "4? (38,2 %)" }, { t: tOf(Q[2].i) + T1 * 3.3, p: p3 - dir * 0.382 * 1.618 * w1 + dir * w1, txt: "5? (= 1.)" }];
      c.inval = { p: Q[0].p, txt: "a 2. hullám nem mehet az 1. kezdete mögé" }; }
    else { if (!(L(Q[2].p, Q[3].p) > 0 && dir * (Q[3].p - Q[1].p) > 0)) continue; const w3 = L(Q[2].p, Q[3].p);
      if (near(w3 / w1, 1.618, 0.15)) { c.sc += 2; c.notes.push("3. = 1,618 × 1."); } else if (w3 / w1 >= 1.2) c.sc += 1;
      if (k === 4) { const p4r = Q[3].p - dir * 0.382 * w3, p4 = dir > 0 ? Math.max(p4r, Q[1].p) : Math.min(p4r, Q[1].p);
        c.type = "impulzus 1–2–3 → 4., majd 5. hullám"; c.next = -dir;
        c.path = [{ t: tOf(Q[3].i), p: Q[3].p, txt: "3" }, { t: tOf(Q[3].i) + dt(Q[1].i, Q[2].i), p: p4, txt: "4? (38,2 %, nem lép az 1. tartományába)" }, { t: tOf(Q[3].i) + dt(Q[1].i, Q[2].i) + T1, p: p4 + dir * w1, txt: "5? (= 1.)" }];
        c.inval = { p: Q[1].p, txt: "a 4. hullám nem lép az 1. ártartományába (különben diagonális vagy más számolás)" }; if (Q[3].run) c.notes.push("a 3. még futhat"); }
      else { if (!(L(Q[3].p, Q[4].p) < 0)) continue; if (dir * (Q[4].p - Q[1].p) <= 0) continue; const r4 = rt(Q[2].p, Q[3].p, Q[4].p);
        if (r4 >= 0.23 && r4 <= 0.5) { c.sc += 2; c.notes.push(`4. hullám ${Math.round(r4 * 100)} %`); }
        if (Math.abs(r2 - r4) >= 0.15) { c.sc += 1; c.notes.push("váltakozás"); }
        const t5a = Q[4].p + dir * w1, t5b = Q[4].p + dir * 0.618 * Math.abs(Q[3].p - Q[0].p);
        c.type = "impulzus 1–2–3–4 → az 5. hullám jöhet"; c.next = dir;
        c.path = [{ t: tOf(Q[4].i), p: Q[4].p, txt: "4" }, { t: tOf(Q[4].i) + T1, p: t5a, txt: "5? (= 1.)" }, { t: tOf(Q[4].i) + T1 * 1.3, p: t5b, txt: "5? (0,618 × 0→3)" }];
        c.inval = { p: Q[1].p, txt: "a 4. hullám nem lép az 1. ártartományába" }; if (Q[4].run) c.notes.push("a 4. még futhat"); } }
    add(c); }
  // 3) szűkülő háromszög (A-B-C-D-E): az utolsó 6 pont, minden láb rövidebb; utána kitörés a háromszög előtti irányba, az A láb hosszával
  if (P.length >= 7) { const Q = P.slice(P.length - 6), legs = []; for (let k = 1; k < 6; k++) legs.push(Math.abs(Q[k].p - Q[k - 1].p));
    if (legs.every((x, k) => !k || x < legs[k - 1])) { const pre = Math.sign(Q[0].p - P[P.length - 7].p), E = Q[5];
      add({ type: "szűkülő háromszög A–B–C–D–E → kitörés", dir: pre, sc: 4, notes: ["minden láb rövidebb az előzőnél"], pts: lbl(Q, ["", "A", "B", "C", "D", "E"]),
        path: [{ t: tOf(E.i), p: E.p, txt: "E" }, { t: tOf(E.i) + dt(Q[0].i, Q[1].i), p: E.p + pre * legs[0], txt: "kitörés? (= A láb)" }], inval: { p: Q[4].p, txt: "a D vége" }, next: pre }); } }
  // azonos pontszámnál a hosszabb (több hullámot magyarázó) számolás előrébb
  out.sort((a, b) => b.sc - a.sc || b.pts.length - a.pts.length);
  const seen = new Set(), U = []; for (const c of out) { const k = c.type + c.pts.map(q => q.t).join(","); if (!seen.has(k)) { seen.add(k); U.push(c); } }
  return { counts: U.slice(0, 4), P }; }

export function ewLayer(bars, barSec, res, degName = "") {
  const items = []; if (!res || !res.counts.length) return items; const f2 = x => x.toFixed(2);
  res.counts.slice(0, 2).forEach((c, k) => { const col = k ? "#9E9E9E" : c.dir > 0 ? "#00897B" : "#D81B60", w = k ? 1 : 2;
    for (let j = 1; j < c.pts.length; j++) items.push({ type: "line", t1: c.pts[j - 1].t, p1: c.pts[j - 1].p, t2: c.pts[j].t, p2: c.pts[j].p, color: col, width: w, style: "solid" });
    if (!k) for (const q of c.pts) if (q.txt) items.push({ type: "label", t: q.t, p: q.p, text: q.txt, color: col, size: 12, bold: true, align: "center", vAlign: "middle" });
    for (let j = 1; j < c.path.length; j++) items.push({ type: "line", t1: c.path[j - 1].t, p1: c.path[j - 1].p, t2: c.path[j].t, p2: c.path[j].p, color: col, width: w, style: "dashed", arrow: j === c.path.length - 1 });
    for (const q of c.path.slice(1)) items.push({ type: "label", t: q.t, p: q.p, text: `${k ? "alt. " : ""}${q.txt} ${f2(q.p)}`, color: col, size: 10, align: "left", vAlign: "middle" });
    if (c.inval && !k) { const t0 = c.pts[c.pts.length - 1].t, t1 = c.path.length ? c.path[c.path.length - 1].t : t0 + barSec * 20000;
      items.push({ type: "line", t1: t0, p1: c.inval.p, t2: t1, p2: c.inval.p, color: "#787B86", width: 1, style: "dotted" });
      items.push({ type: "label", t: t1, p: c.inval.p, text: `Elliott érvénytelen: ${f2(c.inval.p)} – ${c.inval.txt}`, color: "#787B86", size: 10, align: "left", vAlign: "middle" }); }
    const P0 = c.pts[0]; items.push({ type: "label", t: P0.t, p: P0.p, text: `${k ? "alternatív" : "Elliott"}${degName ? " (" + degName + ")" : ""}: ${c.type} · pont ${c.sc}${c.notes.length ? " · " + c.notes.join(", ") : ""}`, color: col, size: 10, align: "left", vAlign: c.dir > 0 ? "below" : "above" }); });
  return items; }

// több fok együtt: a cikkcakk érzékenysége (m × ATR) 1,5 / 2 / 3 – a legjobb számolások összesítve
export function ewMulti(B, barSec, opts = {}) {
  const all = [];
  for (const m of opts.ms || [1.5, 2, 3]) { const r = ewCounts(B, barSec, { ...opts, m }); for (const c of r.counts) all.push({ ...c, m }); }
  all.sort((a, b) => b.sc - a.sc || b.pts.length - a.pts.length);
  const seen = new Set(), U = []; for (const c of all) { const k = c.type + c.pts.map(q => q.t).join(","); if (!seen.has(k)) { seen.add(k); U.push(c); } }
  return { counts: U.slice(0, 4) }; }
