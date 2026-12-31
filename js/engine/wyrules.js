// Wyckoff-események SZABÁLY szerint (Zsófi, 2026-12-10: „a szabályokkal is azonosítsa”). A szakanyag (Pruden–Bogomazov,
//  Villahermosa, a küldött sémák) eseménydefiníciói, ATR-hez és a tartomány magasságához mérve – így a fázisok időbeli és ártávbeli
//  torzulása mellett is ugyanazt ismeri fel. Akkumuláció (a disztribúció ugyanez tükrözve):
//   SC   – klimax: volumen ≥ 2× az 50 gyertyás medián, a gyertya ≥ 1,3 ATR, új 50 gyertyás mélypont, előtte esés (30 gyertya alatt ≥ 3 ATR)
//   AR   – az SC utáni 10 gyertya csúcsa → a tartomány teteje (a SC alja a tartomány alja); magasság ≥ 2 ATR
//   ST   – legalább 12 gyertyával később az ár visszatér az aljhoz (alsó 25 %), a SC volumenénél kisebbel (< 0,8×)
//   Spring – az ST után: kanóc / zárás az alj alá (5–60 %-ával a magasságnak), és legfeljebb 3 gyertyán belül zárás vissza a tartományba
//   Test – a Spring után 15 gyertyán belül: magasabb alj az alsó 30 %-ban, a Springnél kisebb volumennel, zöld gyertya
//   SOS  – az ST után zárás a tartomány teteje fölött, ≥ 1,5× volumennel (20 gyertyás medián)
//   LPS  – a SOS után 20 gyertyán belül visszahúzódás a tető közelébe (a tető −35 % / +15 % sávja), kisebb volumennel, zöld gyertya
//   Bukás: zárás az alj alatt a magasság felével → a séma nem akkumuláció volt (vagy 250 gyertya után lejár).
//  Belépők (mérés: teszt/wyrules_meres.mjs): Spring (zárás vissza) és Test → cél a tartomány teteje, stop a Spring alja alatt;
//  SOS és LPS → cél a tető + a magasság, stop a tartomány közepe / az LPS alja alatt. CSAK KIJELZÉS, amíg a mérés nem igazolja.
const NAMES = { 1: { SC: "SC", AR: "AR", ST: "ST", SP: "Spring", TE: "Test", SO: "SOS", LP: "LPS", F: "bukás (nem akkumuláció)" },
  "-1": { SC: "BC", AR: "AR", ST: "ST", SP: "UTAD", TE: "Test", SO: "SOW", LP: "LPSY", F: "bukás (nem disztribúció)" } };
const med = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
function atrArr(B, n = 14) { const out = []; let a = null; for (let i = 0; i < B.length; i++) { const pc = i ? B[i - 1].c : B[0].c, tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - pc), Math.abs(B[i].l - pc)); a = a == null ? tr : a + (tr - a) / n; out.push(a); } return out; }

export function wyRules(bars, opt = {}) {
  const VX = opt.vx || 2, RX = opt.rx || 1.3, MX = opt.mx || 3;   // klimax: volumen ×, gyertya ATR-ben, előtte mozgás ATR-ben (Zsófi: mérve szigorú / lazább)
  const B = bars.filter(b => b.done !== false), N = B.length, A = atrArr(B), V = B.map(b => b.v || 0);
  const ev = [], tr = []; if (N < 80) return { ev, tr, R: null, B, spans: [] };
  const M50 = new Array(N).fill(NaN), M20 = new Array(N).fill(NaN);
  for (let i = 50; i < N; i++) { M50[i] = med(V.slice(i - 50, i)); M20[i] = med(V.slice(i - 20, i)); }
  let R = null;
  const X = d => d > 0 ? { o: i => B[i].o, h: i => B[i].h, l: i => B[i].l, c: i => B[i].c } : { o: i => -B[i].o, h: i => -B[i].l, l: i => -B[i].h, c: i => -B[i].c };
  const push = (i, k, p, extra = {}) => ev.push({ i, t: B[i].t, dir: R.dir, k, e: NAMES[R.dir][k], p: R.dir * p, ...extra });
  const trade = (i, k, entry, stop, tgt) => { if (stop < entry && entry < tgt) tr.push({ i, t: B[i].t, dir: R.dir, k, e: NAMES[R.dir][k], entry: R.dir * entry, stop: R.dir * stop, tgt: R.dir * tgt, start: R.ci }); };
  const spans = []; let RL = null;   // (2026-12-10) a megerősített tartományok időszakai: {dir, from (AR), to} – a Mintakereskedés fázisszűrőjéhez
  const spanEnd = i => { if (RL && RL.ok) spans.push({ dir: RL.dir, from: B[RL.okI].t, to: B[Math.max(i, 0)].t }); };
  for (let i = 60; i < N; i++) {
    if (RL && RL !== R) spanEnd(i); RL = R;
    const a = A[i];
    if (!R) {
      if (!(V[i] >= VX * M50[i] && B[i].h - B[i].l >= RX * a)) continue;
      let lo = Infinity, hi = -Infinity; for (let k = i - 50; k < i; k++) { lo = Math.min(lo, B[k].l); hi = Math.max(hi, B[k].h); }
      const d = B[i].l <= lo && B[i].c < B[i - 30].c - MX * a ? 1 : B[i].h >= hi && B[i].c > B[i - 30].c + MX * a ? -1 : 0;
      if (!d) continue;
      const x = X(d); R = { dir: d, x, ci: i, cv: V[i], bot: x.l(i), top: -Infinity, ai: -1, ok: false };
      push(i, "SC", R.bot); continue;
    }
    const d = R.dir, x = R.x;
    if (!R.ok) {                                   // A fázis: az AR épül (10 gyertya)
      if (x.l(i) < R.bot) { if (i <= R.ci + 3) { R.bot = x.l(i); R.ci = i; R.cv = Math.max(R.cv, V[i]); } else { R = null; continue; } }
      if (x.h(i) > R.top) { R.top = x.h(i); R.ai = i; }
      if (i >= R.ci + 10) { if (R.top - R.bot < 2 * a) { R = null; continue; } R.ok = true; R.okI = i; R.hgt = R.top - R.bot; push(i, "AR", R.top, { at: R.ai }); }
      continue;
    }
    const bot = R.bot, top = R.top, H = R.hgt;
    if (x.c(i) < bot - 0.5 * H) { push(i, "F", x.c(i)); R = null; continue; }
    if (i - R.ci > 250) { R = null; continue; }
    if (!R.so) {
      if (!R.st && i >= R.ci + 12 && x.l(i) <= bot + 0.25 * H && x.l(i) >= bot - 0.05 * H && V[i] < 0.8 * R.cv) { R.st = i; push(i, "ST", x.l(i)); }
      if (R.st && !R.sp && i > R.st + 3) {
        if (x.l(i) < bot - 0.05 * H && x.l(i) >= bot - 0.6 * H) { if (!R.spc) R.spc = { i0: i, low: x.l(i), v: V[i] }; else { R.spc.low = Math.min(R.spc.low, x.l(i)); R.spc.v = Math.max(R.spc.v, V[i]); } }
        if (R.spc && x.c(i) > bot && i - R.spc.i0 <= 3) { R.sp = { i, low: R.spc.low, v: R.spc.v }; push(i, "SP", R.spc.low, { at: R.spc.i0 }); trade(i, "SP", x.c(i), R.spc.low - 0.1 * a, top - 0.1 * a); R.spc = null; }
        else if (R.spc && i - R.spc.i0 > 3) R.spc = null;
      }
      if (R.sp && !R.te && i > R.sp.i && i <= R.sp.i + 15 && x.l(i) <= bot + 0.3 * H && x.l(i) > R.sp.low && V[i] < R.sp.v && x.c(i) > x.o(i)) {
        R.te = i; push(i, "TE", x.l(i)); trade(i, "TE", x.c(i), R.sp.low - 0.1 * a, top - 0.1 * a); }
      if (R.st && x.c(i) > top && V[i] >= 1.5 * M20[i]) { R.so = i; R.sov = V[i]; push(i, "SO", x.c(i)); trade(i, "SO", x.c(i), bot + 0.5 * H, top + H); }
    } else {
      if (i > R.so + 20 || x.c(i) < bot + 0.5 * H) { R = null; continue; }
      if (i > R.so && x.l(i) >= top - 0.35 * H && x.l(i) <= top + 0.15 * H && x.l(i) < x.l(i - 1) && V[i] < R.sov && x.c(i) > x.o(i)) {
        push(i, "LP", x.l(i)); trade(i, "LP", x.c(i), Math.min(x.l(i) - 0.25 * a, top - 0.35 * H - 0.1 * a), top + H); R = null; }
    }
  }
  if (R && R.ok) spans.push({ dir: R.dir, from: B[R.okI].t, to: Infinity });
  const live = R && R.ok ? { dir: R.dir, typ: R.dir > 0 ? "akkumuláció" : "disztribúció", bot: R.dir * R.bot, top: R.dir * R.top, since: B[R.ci].t,
    done: ["ST", "SP", "TE", "SO"].filter(k => R[{ ST: "st", SP: "sp", TE: "te", SO: "so" }[k]] != null).map(k => NAMES[R.dir][k]) } : null;
  return { ev, tr, R: live, B, spans };
}

// rajzréteg: az aktív (szabály szerinti) tartomány, a megtörtént események és a következő várt esemény
export function wyRulesLayer(bars, barSec, tfLabel = "") {
  const { ev, R, B } = wyRules(bars); const items = []; if (!B.length) return items;
  const f2 = x => (Math.round(x * 100) / 100).toLocaleString("hu-HU"), lastT = B[B.length - 1].t;
  if (R) {
    const col = R.dir > 0 ? "#2E7D32" : "#C62828";
    items.push({ type: "line", t1: R.since, p1: R.top, t2: lastT, p2: R.top, color: col, width: 1, style: "dashed" });
    items.push({ type: "line", t1: R.since, p1: R.bot, t2: lastT, p2: R.bot, color: col, width: 1, style: "dashed" });
    const nxt = R.dir > 0 ? (!R.done.includes("ST") ? "ST" : !R.done.includes("SOS") ? (R.done.includes("Spring") ? (R.done.includes("Test") ? "SOS" : "Test vagy SOS") : "Spring vagy SOS") : "LPS")
      : (!R.done.includes("ST") ? "ST" : !R.done.includes("SOW") ? (R.done.includes("UTAD") ? (R.done.includes("Test") ? "SOW" : "Test vagy SOW") : "UTAD vagy SOW") : "LPSY");
    items.push({ type: "label", t: lastT, p: R.dir > 0 ? R.bot : R.top, text: `Wyckoff (szabály)${tfLabel ? " " + tfLabel : ""}: ${R.typ} ${f2(Math.min(R.bot, R.top))}–${f2(Math.max(R.bot, R.top))}` +
      ` · megvolt: ${R.done.length ? R.done.join(", ") : "SC/BC, AR"} · várt: ${nxt}`, color: col, size: 10, align: "left", vAlign: R.dir > 0 ? "below" : "above" });
  }
  const from = B[Math.max(0, B.length - 300)].t;
  // (2026-12-31) egymás utáni azonos események (pl. öt UTAD egy tetőn) egy címkét kapnak, a szélsőnél, ×n
  const E1 = []; for (const e of ev.filter(e => e.t >= from)) { const u = E1.at(-1); if (u && u.e0 === e.e && e.t - u.t2 <= 8 * barSec * 1000) { u.db++; u.t2 = e.t; if (/UTAD|BC|LPSY|UT/.test(e.e) ? e.p > u.p : e.p < u.p) { u.p = e.p; u.t = e.t; } u.e = `${u.e0} ×${u.db}`; } else E1.push({ ...e, e0: e.e, t2: e.t, db: 1 }); }
  for (const e of E1) items.push({ type: "label", t: e.t, p: e.p, text: e.e, color: e.dir > 0 ? "#2E7D32" : "#C62828", size: 9, align: "center", vAlign: (e.dir > 0) === /SC|ST|Spring|Test|LPS|bukás/.test(e.e) && !/BC/.test(e.e) ? "below" : "above" });
  return items;
}
