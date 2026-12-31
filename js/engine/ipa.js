import { alak } from "./mandala.js";
// Intézményi price action minták (Zsófi „Institutional Price Action Cheat Sheet”-je alapján), ok-okozati sorrendben:
// a csúcsok/aljak csak a megerősítésük (len gyertya) után számítanak, a belépő a szint visszatesztelése.
//  QM (Quasimodo): H – L – HH – LL (medve); a QML a bal váll (H). Gyors / késői reteszt a QML-en, stop a HH fölött.
//    Folytatásos QM: ha a nagyobb trend (EMA200) is ebbe az irányba mutat.
//  Ignored QM (IQM): a QM-et az ár nem tiszteli (a HH fölé zár) – utána a QML fordított szerepben (támasz) tesztelődik.
//  2R/2S fakeout (MPL-szerű stop hunt): két egyforma csúcs (R R), kanóc/zárás fölé, visszaesés alá → short a R-en.
//  SR flip (fakeout V2): a támasz (S) letörik, visszatesztelés alulról → short az S-en.
//  3 Drive: három egymást követő magasabb csúcs, a 2. visszahúzás alja alá zárás → short.
// Bika változatok tükörképek.
// Mérés (HYPE 2025.05–2026.11, stop/cél, díjjal): egyedül a 15m 2S fakeout (stop hunt egyforma aljak alatt, long) volt
// mindkét félévben pluszos (+0,25 R átlag, 182 eset); a QM-ek, az SR flip és a 3 Drive önmagukban nullszaldó vagy mínusz.
import { atr } from "./gaps.js";
import { ema } from "./osc.js";

export function ipaScan(bars, cfg = {}) {
  const N = bars.length, LEN = cfg.len ?? 5, A = atr(bars, 14), E = ema(bars.map(b => b.c), 200), out = [], piv = [];
  const pend = [];                                    // várakozó belépők: { k, dir, lvl, stop, from, exp, ... }
  const add = (o) => pend.push({ ...o, exp: o.from + (cfg.expire ?? 120) });
  for (let j = LEN * 2; j < N; j++) {
    const b = bars[j], a = A[j] || (b.h - b.l);
    if (b.done === false) break;
    // 1) a j-LEN-edik gyertya pivotja most erősödik meg
    const c = j - LEN; let isH = true, isL = true;
    for (let k = c - LEN; k <= c + LEN; k++) { if (k === c || k < 0) continue; if (bars[k].h >= bars[c].h) isH = false; if (bars[k].l <= bars[c].l) isL = false; }
    for (const hi of [true, false]) {
      if (hi ? !isH : !isL) continue;
      const q = { i: c, p: hi ? bars[c].h : bars[c].l, hi, conf: j }, l = piv[piv.length - 1];
      if (l && l.hi === hi) { if (hi ? q.p > l.p : q.p < l.p) piv[piv.length - 1] = q; } else piv.push(q);
      // minták az új pivotnál (a legutóbbi 4–6 pivot sorrendje)
      const P = piv.slice(-6), n = P.length;
      if (n >= 4) {
        const [p1, p2, p3, p4] = P.slice(-4);
        // 3 Drive: csúcs–alj–csúcs–alj–csúcs, növekvő csúcsok és aljak (medve), a 2. alj alatti zárást várjuk
        if (n >= 6) { const [d0, d1, d2, d3, d4, d5] = P;
          if (d5.hi && d1.hi && d3.hi && d1.p < d3.p && d3.p < d5.p && d2.p < d4.p) add({ k: "3 Drive", dir: -1, trig: d4.p, lvl: null, stop: d5.p + 0.2 * a, target: d0.hi ? d2.p : d0.p, from: j, need: "close" });
          if (!d5.hi && !d1.hi && !d3.hi && d1.p > d3.p && d3.p > d5.p && d2.p > d4.p) add({ k: "3 Drive", dir: 1, trig: d4.p, lvl: null, stop: d5.p - 0.2 * a, target: d0.hi ? d0.p : d2.p, from: j, need: "close" }); }
        // QM: H(p1) L(p2) HH(p3) – a LL-t (p2 alá zárást) várjuk; bika: L H LL HH
        if (p3.hi && p1.hi && !p2.hi && p3.p > p1.p) add({ k: "QM", dir: -1, trig: p2.p, lvl: p1.p, stop: p3.p + 0.2 * a, hh: p3.p, from: j, need: "break" });
        if (!p3.hi && !p1.hi && p2.hi && p3.p < p1.p) add({ k: "QM", dir: 1, trig: p2.p, lvl: p1.p, stop: p3.p - 0.2 * a, hh: p3.p, from: j, need: "break" });
        // 2R / 2S: két egyforma csúcs (p2 és p4 a legutóbbi két azonos típusú) – a fölé szúrást és visszaesést várjuk
        if (p4.hi && p2.hi && Math.abs(p4.p - p2.p) <= 0.3 * a) add({ k: "2R fakeout", dir: -1, lvl: Math.max(p2.p, p4.p), stop: null, target: p3.p, from: j, need: "fake" });
        if (!p4.hi && !p2.hi && Math.abs(p4.p - p2.p) <= 0.3 * a) add({ k: "2S fakeout", dir: 1, lvl: Math.min(p2.p, p4.p), stop: null, target: p3.p, from: j, need: "fake" });
        // SR flip: a legutóbbi alj (S) letörésére várunk (medve), illetve a legutóbbi csúcs (R) áttörésére (bika)
        if (!p4.hi) add({ k: "SR flip", dir: -1, trig: p4.p, lvl: p4.p, stop: p3.hi ? p3.p + 0.2 * a : null, from: j, need: "break" });
        if (p4.hi) add({ k: "SR flip", dir: 1, trig: p4.p, lvl: p4.p, stop: !p3.hi ? p3.p - 0.2 * a : null, from: j, need: "break" });
      }
    }
    // 2) a várakozó minták léptetése ezen a gyertyán
    for (let z = pend.length - 1; z >= 0; z--) {
      const x = pend[z], d = x.dir;
      if (j > x.exp) { pend.splice(z, 1); continue; }
      if (x.need === "break") {                       // a trigger szint törése záróárral
        if (d < 0 ? b.c < x.trig - 0.1 * a : b.c > x.trig + 0.1 * a) { x.need = "retest"; x.brk = j; x.ext = d < 0 ? b.l : b.h; if (x.k === "QM") x.cont = d < 0 ? E[j] < E[Math.max(0, j - 50)] : E[j] > E[Math.max(0, j - 50)]; }
        else if (x.k === "QM" && (d < 0 ? b.h > x.hh + 0.2 * a : b.l < x.hh - 0.2 * a)) { pend.splice(z, 1); continue; }
        continue;
      }
      if (x.need === "close") { if (d < 0 ? b.c < x.trig : b.c > x.trig) { out.push({ k: x.k, dir: d, i: j, entry: null, stop: x.stop, target: x.target, mkt: true }); pend.splice(z, 1); } continue; }
      if (x.need === "fake") {                        // szúrás a szint fölé, majd zárás vissza alá
        if (d < 0 ? b.h > x.lvl + 0.2 * a : b.l < x.lvl - 0.2 * a) { x.fx = d < 0 ? Math.max(x.fx ?? -Infinity, b.h) : Math.min(x.fx ?? Infinity, b.l); }
        if (x.fx != null && (d < 0 ? b.c < x.lvl : b.c > x.lvl)) { x.need = "retest"; x.stop = x.fx + d * -0.2 * a; x.brk = j; x.ext = d < 0 ? b.l : b.h; }
        if (x.fx != null && (d < 0 ? b.c > x.fx : b.c < x.fx)) pend.splice(z, 1);
        continue;
      }
      if (x.need === "retest") {
        x.ext = d < 0 ? Math.min(x.ext, b.l) : Math.max(x.ext, b.h);
        if (x.stop != null && (d < 0 ? b.h >= x.stop : b.l <= x.stop)) {
          // a QM-et nem tisztelte az ár → Ignored QM: a QML fordított szerepben
          if (x.k === "QM") add({ k: "IQM", dir: -d, trig: null, lvl: x.lvl, stop: x.ext + d * 0.2 * a, target: null, from: j, need: "retest", ext: d < 0 ? b.h : b.l, brk: j });
          pend.splice(z, 1); continue;
        }
        if (j > x.brk && (d < 0 ? b.h >= x.lvl : b.l <= x.lvl)) {
          const stop = x.stop ?? x.lvl - d * 1.0 * a, target = x.target ?? x.ext;
          const name = x.k === "QM" ? (j - x.brk <= 20 ? "QM gyors reteszt" : "QM késői reteszt") + (x.cont ? " (folytatásos)" : "") : x.k;
          if (d * (target - x.lvl) > 0) out.push({ k: name, dir: d, i: j, entry: x.lvl, stop, target, lvl: x.lvl, from: x.from });
          pend.splice(z, 1);
        }
      }
    }
    // a túl sok várakozó minta ne lassítson
    if (pend.length > 60) pend.splice(0, pend.length - 60);
  }
  return out;
}

export function ipaLayer(bars, sigs, keep = 12) {
  const items = [];
  for (const s of sigs.filter(x => x.k !== "SR flip").slice(-keep)) {      // az SR flip túl gyakori és magában nem ad előnyt – nem rajzoljuk
    const b = bars[s.i], col = s.dir > 0 ? "#089981" : "#F23645";
    if (!b) continue;
    if (s.lvl != null) items.push({ type: "line", t1: bars[Math.max(0, s.from ?? s.i - 10)].t, p1: s.lvl, t2: b.t, p2: s.lvl, color: col, width: 1, style: "dashed" });
    items.push({ type: "label", t: b.t, p: s.dir > 0 ? b.l : b.h, text: s.k, color: col, size: 11, align: "center", vAlign: s.dir > 0 ? "below" : "above", bold: /QM/.test(s.k) });
  }
  return items;
}

// (2026-12-31) A TELJES LAP IKONIKUSAN (Zsófi 12-26 01:28: „Az intézményi minták egy rakat minta a cheatsheeten. Azt is ikonikusan kell nézni.”): a szabályos kereső a lap 22 mintájából 7-et ismer; itt a mostani szakasz ALAKJÁT méri össze a lap minden mintájával
//  (közös mintatár, 12-26). Kezdőpont: az utolsó fordulók; a legjobb egyezés, ha az eltérés ≤ 7,5 %. Mérés (12-26): az alak magában nem ad irányt – ezért csak a nevet és a lap nyilának irányát írja ki.
const LAP = t => /intézményi lap|QML|Quasimodo/.test(t[0]) || t[3].some(x => /intézményi lap/.test(x[1]));
export function ipaIkon(bars) { const Z = bars.filter(b => b.done !== false), n = Z.length, w = 5, K = []; for (let i = n - w - 1; i > Math.max(w, n - 260) && K.length < 10; i--) { let H = true, L = true; for (let u = 1; u <= w; u++) { if (Z[i - u].h > Z[i].h || Z[i + u].h >= Z[i].h) H = false; if (Z[i - u].l < Z[i].l || Z[i + u].l <= Z[i].l) L = false; } if ((H || L) && n - i >= 24) K.push(i); } let b = null; for (const i of K) { const a = alak(Z, Z[i].t, LAP); if (a && a.elt <= 0.075 && (!b || a.elt < b.elt)) b = { ...a, i, t: Z[i].t, p0: Z[i].c }; } return b; }
export function ipaIkonLayer(bars, barSec) { const q = ipaIkon(bars); if (!q) return []; const W = bars.filter(b => b.t >= q.t), h = Math.max(...W.map(b => b.h)), l = Math.min(...W.map(b => b.l)), c = q.d > 0 ? "#089981" : "#F23645", n = [q.nev, ...q.mas.map(x => x[1])].filter(x => /intézményi|QM|Quasi/i.test(x)).map(x => x.replace(/ \(intézményi lap\)/, "")); return [{ type: "box", t1: q.t, t2: bars[bars.length - 1].t, p1: h, p2: l, bg: "rgba(0,0,0,0)", border: c, borderWidth: 1 }, { type: "label", t: q.t, p: h, text: `Intézményi alak: ${[...new Set(n)].slice(0, 2).join(" = ")} · a lap szerint ${q.d > 0 ? "↑" : "↓"} ${/gyémánt/i.test(n.join()) ? " (ez a két gyémánt-változat 61 esetből 43-szor jött be HYPE-on)" : ""} · eltérés ${(100 * q.elt).toFixed(1).replace(".", ",")} %`, color: c, size: 11, align: "left", vAlign: "above", bold: true }]; }
