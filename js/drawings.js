// Saját rajzok a charton (1. kör): trendvonal, vízszintes vonal, vízszintes sugár, téglalap, nyíl, törött vonal (nyíllal).
// Rajzolás a TradingView mobil módszerével: eszközválasztás után célkereszt jelenik meg; az ujj húzása a célkeresztet
// mozgatja (eltolva, hogy látszódjon), koppintás rakja le a pontot. A törött vonalat a „Kész” vagy egy dupla koppintás
// (koppintás az utolsó pontra) zárja, a „Mégse” elveti.
// Kijelölés koppintással; a fogópontok és az egész rajz húzható; szín, vastagság, törlés, visszavonás, mágnes (OHLC).
// A rajzok termékenként tárolódnak a tableten, minden idősíkon és számlafülön látszanak.
import { getPref, setPref } from "./store.js";
import { rajzValtozott } from "./rajzkuldes.js";
import { lathato } from "./gyertyara.js";   // (2026-12-26, Zsófi 00:57) a pontok minden idősíkon a gyertyájuk közepén látszanak
import { vonalKep } from "./vonalkep.js";   // (2026-12-26, Zsófi 01:14) hamis átbökés nélkül
import { igazitEgy, igazitMind, gyertyak, idk } from "./igazit-app.js";   // (2026-12-25, Zsófi 22:55–22:57) a pontok a kanóc valódi idejére

export const COLORS = ["#2962FF", "#F23645", "#089981", "#FF9800", "#9C27B0", "#111111", "#FFEB3B", "#787B86"];
const TOOLS = [
  ["select", "✋", "Kijelölés / húzás"], ["trend", "╱", "Trendvonal"], ["hline", "―", "Vízszintes vonal"], ["ray", "⟶", "Vízszintes sugár"],
  ["rect", "▭", "Téglalap"], ["arrow", "↗", "Nyíl"], ["path", "⟋⟍", "Törött vonal nyíllal"],
  ["brush", "✎", "Szabadkézi rajz (húzd az ujjad)"], ["channel", "⫽", "Párhuzamos csatorna (3 pont: vonal két vége, majd a szélesség)"],
  ["fib", "Fib", "Fib retracement (2 pont: honnan – hová)"], ["range", "↕", "Árkülönbség-mérő (2 pont)"],
  ["long", "L▲", "Long pozíció (3 pont: belépő, stop, cél)"], ["short", "S▼", "Short pozíció (3 pont: belépő, stop, cél)"],
];
const NPTS = { trend: 2, hline: 1, ray: 1, rect: 2, arrow: 2, channel: 3, fib: 2, range: 2, long: 3, short: 3 };
const STEP = { channel: ["a vonal eleje", "a vonal vége", "a csatorna szélessége"], fib: ["honnan (0 %)", "hová (100 %)"], range: ["kezdő ár", "záró ár"],
  long: ["belépő", "stop", "cél"], short: ["belépő", "stop", "cél"], trend: ["eleje", "vége"], arrow: ["eleje", "hegye"], rect: ["egyik sarok", "másik sarok"] };
export const FIB_LV = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const BOXLIKE = new Set(["rect", "range", "long", "short"]);
// egy (meghosszabbított) egyenes értéke t-ben
export const lineAt = (a, b, t) => b.t === a.t ? b.p : a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t);
// a pozíció-doboz kimenetele a rajzolás után: melyik ért előbb – cél vagy stop
export function posOutcome(d, bars) {
  const [e, sl, tp] = d.pts, dir = d.type === "long" ? 1 : -1, from = Math.max(e.t, d.at || 0);
  if (!bars) return null;
  let inT = null;
  for (const b of bars) { if (b.t + 1 < from || b.done === false) continue;
    if (inT == null) { if (b.l <= e.p && b.h >= e.p) inT = b.t; else continue; }
    const hitSl = dir > 0 ? b.l <= sl.p : b.h >= sl.p, hitTp = dir > 0 ? b.h >= tp.p : b.l <= tp.p;
    if (hitSl) return { k: "sl", t: b.t }; if (hitTp) return { k: "tp", t: b.t }; }
  return inT == null ? { k: "vár" } : { k: "fut", t: inT };
}
const HIT = 24;                      // érintési tűrés (képpont)

let seq = Date.now();
export const drawState = {
  tool: "select", color: COLORS[0], width: 2, magnet: getPref("draw.magnet", true), visible: getPref("draw.visible", true), locked: getPref("draw.locked", true),
  sel: null, undo: [], listeners: new Set(),
  changed() { for (const f of this.listeners) f(); },
};

export function loadDrawings(key) { try { return JSON.parse(localStorage.getItem("szezso.draw." + key)) || []; } catch { return []; } }
function saveDrawings(key, list) { try { localStorage.setItem("szezso.draw." + key, JSON.stringify(list)); } catch {} rajzValtozott(key); }   // (2026-12-18) automatikus küldés a robotoknak
function remember(key) {
  drawState.undo.push({ key, list: JSON.stringify(loadDrawings(key)) });
  if (drawState.undo.length > 50) drawState.undo.shift();
}

// a rajzok jelenet-elemei (a kijelöltnél fogópontokkal)
// a nyíl „teljesült”, ha a rajzolása után az ár elérte a hegyét (felfelé mutatónál a csúcs ≥ hegy, lefelénél az alj ≤ hegy);
// ilyenkor eltűnik a chartról, és a szimuláció is csak addig használja TP-jelöltnek (a rajz megmarad, hitAt jelöli)
export function arrowHitAt(d, bars) {
  const P = d.pts; if (!P || P.length < 2) return null;
  const tip = P[P.length - 1], pre = P[P.length - 2], dir = Math.sign(tip.p - pre.p); if (!dir) return null;
  const from = d.at ?? d.fin ?? P[0].t;
  for (const b of bars) { if (b.t + 1 < from || b.done === false) continue; if (dir > 0 ? b.h >= tip.p : b.l <= tip.p) return b.t; }
  return null;
}
// a meglévő rajzok egyszeri igazítása (Zsófi: „szerintem hathat mindenre. Max átrajzolom.”); az eredeti lista megmarad, a ↶ visszavonja
export function regiekIgazitasa(key, inst) { return igazitMind(key, inst, () => loadDrawings(key), l => saveDrawings(key, l), () => remember(key), n => { drawState.changed(); alertLite(`${n} rajz a kanócok valódi idejére igazítva (↶ visszavonja)`); }).catch(() => null); }
export function markArrowHits(key, bars) {
  if (!bars || !bars.length) return;
  const list = loadDrawings(key); let ch = false;
  for (const d of list) if ((d.type === "arrow" || d.type === "path") && d.hitAt == null) { const h = arrowHitAt(d, bars); if (h != null) { d.hitAt = h; ch = true; } }
  if (ch) saveDrawings(key, list);
}
const GY = new Map(), kep = vonalKep(inst => { let g = GY.get(inst.instId); if (!g) GY.set(inst.instId, g = gyertyak(idk(inst))); return g; }, () => drawState.changed());
export function drawItems(key, extra, bars, sec, inst) {
  if (!drawState.visible) return [];
  if (bars) { const now = Date.now(); if (!drawItems._t || now - drawItems._t > 10000) { drawItems._t = now; try { markArrowHits(key, bars); } catch {} } }
  const list = loadDrawings(key).filter(d => d.hitAt == null || d === extra).concat(extra ? [extra] : []), out = [];
  for (const d of list) {
    const c = d.color, w = d.width || 2, P = lathato(d, bars, sec);
    if (d.type === "trend" && P.length === 2) { const N = d === extra ? P : kep(inst, d, bars, sec);
      out.push(N.length > 2 ? { type: "poly", points: N, color: c, width: w } : { type: "line", t1: P[0].t, p1: P[0].p, t2: P[1].t, p2: P[1].p, color: c, width: w }); }
    else if (d.type === "arrow" && P.length === 2) out.push({ type: "line", t1: P[0].t, p1: P[0].p, t2: P[1].t, p2: P[1].p, color: c, width: w, arrow: true });
    else if (d.type === "hline") out.push({ type: "hline", p: P[0].p, color: c, width: w, text: fmt(P[0].p) });
    else if (d.type === "ray") out.push({ type: "hline", p: P[0].p, t1: P[0].t, color: c, width: w, text: fmt(P[0].p) });
    else if (d.type === "rect" && P.length === 2) out.push({ type: "box", t1: P[0].t, p1: P[0].p, t2: P[1].t, p2: P[1].p, border: c, borderWidth: w, bg: c + "22" });
    else if (d.type === "path" && P.length >= 2) out.push({ type: "poly", points: P, color: c, width: w, arrow: true });
    else if (d.type === "brush" && P.length >= 2) out.push({ type: "poly", points: P, color: c, width: w });
    else if (d.type === "channel" && P.length >= 2) {
      const [a0, b0] = P, off = P[2] ? P[2].p - lineAt(a0, b0, P[2].t) : 0;
      out.push({ type: "line", t1: a0.t, p1: a0.p, t2: b0.t, p2: b0.p, color: c, width: w });
      if (P[2]) { out.push({ type: "line", t1: a0.t, p1: a0.p + off, t2: b0.t, p2: b0.p + off, color: c, width: w });
        out.push({ type: "line", t1: a0.t, p1: a0.p + off / 2, t2: b0.t, p2: b0.p + off / 2, color: c, width: 1, style: "dashed" });
        out.push({ type: "poly", points: [a0, b0, { t: b0.t, p: b0.p + off }, { t: a0.t, p: a0.p + off }, a0], color: c + "00", width: 0, fill: c + "14" }); }
    }
    else if (d.type === "fib" && P.length === 2) {
      const [a0, b0] = P, t1 = Math.min(a0.t, b0.t);
      for (const lv of FIB_LV) { const p = b0.p + (a0.p - b0.p) * lv;
        out.push({ type: "hline", p, t1, color: c, width: lv === 0.5 || lv === 0.618 ? 2 : 1, style: lv === 0 || lv === 1 ? undefined : "dashed", text: `${lv} (${fmt(p)})` }); }
      out.push({ type: "line", t1: a0.t, p1: a0.p, t2: b0.t, p2: b0.p, color: c, width: 1, style: "dotted" });
    }
    else if (d.type === "range" && P.length === 2) {
      const [a0, b0] = P, dp = b0.p - a0.p, t2 = Math.max(b0.t, a0.t + span(bars, 8));
      out.push({ type: "box", t1: a0.t, p1: a0.p, t2, p2: b0.p, border: c, borderWidth: 1, bg: (dp >= 0 ? "#089981" : "#F23645") + "22" });
      out.push({ type: "label", t: (a0.t + t2) / 2, p: b0.p, text: `${dp >= 0 ? "+" : ""}${fmt(dp)} (${dp >= 0 ? "+" : ""}${(100 * dp / a0.p).toFixed(2)} %)`, color: "#fff", bg: dp >= 0 ? "#089981" : "#F23645", align: "center", vAlign: dp >= 0 ? "above" : "below" });
    }
    else if ((d.type === "long" || d.type === "short") && P.length >= 2) {
      const [e, sl] = P, tp = P[2] || null, dir = d.type === "long" ? 1 : -1, t2 = Math.max(...P.map(q => q.t), e.t + span(bars, 20));
      out.push({ type: "box", t1: e.t, p1: e.p, t2, p2: sl.p, border: "#F23645", borderWidth: 1, bg: "#F2364528" });
      if (tp) { out.push({ type: "box", t1: e.t, p1: e.p, t2, p2: tp.p, border: "#089981", borderWidth: 1, bg: "#08998128" });
        const risk = Math.abs(e.p - sl.p), rew = dir * (tp.p - e.p), o = P.length === 3 && d !== extra ? posOutcome(d, bars) : null;
        const st = !o ? "" : o.k === "tp" ? " · ✔ cél teljesült" : o.k === "sl" ? " · ✖ stop" : o.k === "fut" ? " · fut" : " · belépőre vár";
        out.push({ type: "label", t: e.t, p: tp.p, text: `${d.type === "long" ? "LONG" : "SHORT"} cél ${fmt(tp.p)} (${rew >= 0 ? "+" : ""}${fmt(rew)} · ${(100 * rew / e.p).toFixed(2)} %) · R:R ${risk ? (rew / risk).toFixed(2) : "–"}${st}`, color: "#fff", bg: "#089981", align: "left", vAlign: dir > 0 ? "above" : "below" });
        out.push({ type: "label", t: e.t, p: sl.p, text: `stop ${fmt(sl.p)} (−${fmt(risk)} · ${(100 * risk / e.p).toFixed(2)} %)`, color: "#fff", bg: "#F23645", align: "left", vAlign: dir > 0 ? "below" : "above" }); }
      out.push({ type: "line", t1: e.t, p1: e.p, t2, p2: e.p, color: "#787B86", width: 1 });
    }
    if ((drawState.sel && drawState.sel.id === d.id || d === extra) && d.type !== "brush") for (const q of P) out.push({ type: "dot", t: q.t, p: q.p, r: 7, color: c });
    else if (drawState.sel && drawState.sel.id === d.id) for (const q of [P[0], P[P.length - 1]]) out.push({ type: "dot", t: q.t, p: q.p, r: 6, color: c });
  }
  return out;
}
const fmt = p => String(+(+p).toPrecision(6));
// n gyertyányi időtáv (a dobozok minimális szélessége); gyertyák nélkül 6 óra
const span = (bars, n) => bars && bars.length > 2 ? n * (bars[bars.length - 1].t - bars[bars.length - 2].t) : 6 * 3600000;

// rajzoló vezérlő egy chart-panelhez
export class DrawController {
  // panel: ChartPanel (chart, candles, layer, el, key, ds)
  constructor(panel) {
    this.p = panel; this.draft = null; this.drag = null; this.lastTap = 0; this.ptrs = new Set();
    const el = panel.el, opt = { capture: true, passive: false };
    // két ujj (nagyítás) soha nem mozdít rajzot: a második ujjra a húzás visszaáll
    el.addEventListener("pointerdown", e => { this.ptrs.add(e.pointerId); if (this.ptrs.size > 1) { this.abortDrag(); return; } this.down(e); }, opt);
    for (const n of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(n, e => this.ptrs.delete(e.pointerId), { capture: true });
    el.addEventListener("pointermove", e => this.move(e), opt);
    el.addEventListener("pointerup", e => this.up(e), opt);
    el.addEventListener("pointercancel", () => { this.drag = null; this.lockChart(false); }, opt);
    // a touch-eseményeket is el kell nyelni rajzolás közben, különben a chart görget
    const eat = e => { if (this.busy()) { e.stopPropagation(); e.preventDefault(); } };
    for (const n of ["touchstart", "touchmove", "touchend", "mousedown", "mousemove", "mouseup"]) el.addEventListener(n, eat, opt);
  }
  busy() { return drawState.tool !== "select" || !!this.drag || !!this.touch; }
  lockChart(on) { this.p.chart.applyOptions({ handleScroll: !on, handleScale: !on }); }

  // képernyő-koordináta → {t, p}; mágnessel a gyertya OHLC-jére
  toTP(e) {
    const r = this.p.el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const bars = this.p.ds ? this.p.ds.bars : [];
    if (!bars.length) return null;
    const lg = this.p.chart.timeScale().coordinateToLogical(x);
    if (lg == null) return null;
    const last = bars.length - 1, sec = this.p.barSec() * 1000;
    let t;
    if (lg >= last) t = bars[last].t + (lg - last) * sec;
    else if (lg <= 0) t = bars[0].t + lg * sec;
    else { const i = Math.floor(lg), f = lg - i; t = bars[i].t + f * (bars[i + 1].t - bars[i].t); }
    let p = this.p.candles.coordinateToPrice(y);
    if (p == null) return null;
    if (drawState.magnet) {
      const i = Math.round(lg);
      if (i >= 0 && i <= last) {
        const b = bars[i];
        let best = null, bd = 24;
        for (const v of [b.o, b.h, b.l, b.c]) { const dy = Math.abs(this.p.candles.priceToCoordinate(v) - y); if (dy < bd) { bd = dy; best = v; } }
        if (best != null) { p = best; t = b.t; }
      }
    }
    return { t: Math.round(t), p, x, y };
  }
  sx(t) { return this.p.layer.x(t); }
  lat(d) { return lathato(d, this.p.ds ? this.p.ds.bars : null, this.p.barSec()); }
  sy(p) { return this.p.candles.priceToCoordinate(p); }

  // találat: fogópont vagy a rajz teste
  hit(x, y) {
    const list = loadDrawings(this.p.key);
    for (let k = list.length - 1; k >= 0; k--) {
      const d = list[k], L = this.lat(d);
      for (let i = 0; i < d.pts.length && d.type !== "brush"; i++) {
        const px = d.type === "hline" ? x : this.sx(L[i].t), py = this.sy(L[i].p);
        if (px != null && py != null && Math.hypot(px - x, py - y) <= HIT) return { d, i };
      }
      if (this.near(d, x, y)) return { d, i: -1 };
    }
    return null;
  }
  near(d, x, y) {
    const L = this.lat(d), P = L.map(q => [this.sx(q.t), this.sy(q.p)]);
    if (P.some(q => q[0] == null || q[1] == null)) return false;
    if (d.type === "hline") return Math.abs(P[0][1] - y) <= HIT;
    if (d.type === "ray") return Math.abs(P[0][1] - y) <= HIT && x >= P[0][0] - HIT;
    if (BOXLIKE.has(d.type)) {
      const xs = P.map(q => q[0]), ys = P.map(q => q[1]), l = Math.min(...xs), r = Math.max(...xs, l + 40), t = Math.min(...ys), b = Math.max(...ys);
      return x >= l - HIT && x <= r + HIT && y >= t - HIT && y <= b + HIT;
    }
    if (d.type === "fib" && P.length === 2) {
      const l = Math.min(P[0][0], P[1][0]);
      return x >= l - HIT && FIB_LV.some(lv => Math.abs(this.sy(d.pts[1].p + (d.pts[0].p - d.pts[1].p) * lv) - y) <= HIT);
    }
    if (d.type === "channel" && P.length === 3) {
      const off = L[2].p - lineAt(L[0], L[1], L[2].t), Q = L.slice(0, 2).map(q => [this.sx(q.t), this.sy(q.p + off)]);
      if (segDist(x, y, P[0], P[1]) <= HIT || segDist(x, y, Q[0], Q[1]) <= HIT) return true;
      return false;
    }
    for (let i = 1; i < P.length; i++) if (segDist(x, y, P[i - 1], P[i]) <= HIT) return true;
    return false;
  }

  // képpont → {t, p} (mágnessel)
  tpAt(x, y) {
    const r = this.p.el.getBoundingClientRect();
    return this.toTP({ clientX: r.left + x, clientY: r.top + y });
  }
  paneSize() { const r = this.p.el.getBoundingClientRect(); return { w: r.width - 70, h: (this.p.chart.panes ? this.p.chart.panes()[0].getHeight() : r.height * 0.7) }; }

  down(e) {
    const tool = drawState.tool;
    if (tool === "select") {
      const q = this.toTP(e);
      if (!q) return;
      const h = this.hit(q.x, q.y);
      if (!h) { if (drawState.sel) { drawState.sel = null; drawState.changed(); } return; }
      drawState.sel = { key: this.p.key, id: h.d.id };
      // zárolt rajz (alapból mind): kijelölhető (szín, törlés), de nem mozdul – a chart szabadon görgethető, nagyítható
      if (drawState.locked || h.d.locked) { drawState.changed(); return; }
      e.stopPropagation(); e.preventDefault();
      remember(this.p.key);
      this.drag = { id: h.d.id, i: h.i, start: q, orig: JSON.parse(JSON.stringify(h.d.pts)) };
      this.lockChart(true); drawState.changed();
      return;
    }
    // szabadkézi rajz: az ujj alatt rajzol (nincs célkereszt, nincs mágnes)
    if (tool === "brush") {
      e.stopPropagation(); e.preventDefault(); this.lockChart(true);
      const m = drawState.magnet; drawState.magnet = false; const q = this.toTP(e); drawState.magnet = m;
      if (!q) return;
      this.brush = { x: q.x, y: q.y };
      this.draft = { id: "d" + (++seq), type: "brush", color: drawState.color, width: drawState.width, pts: [{ t: q.t, p: q.p }], at: Date.now() };
      this.refresh(); return;
    }
    // rajzolás: a célkereszt mozgatása / koppintás
    e.stopPropagation(); e.preventDefault();
    this.lockChart(true);
    const ps = this.paneSize();
    if (!this.cross) this.cross = { x: ps.w * 0.55, y: ps.h * 0.45 };
    this.touch = { fx: e.clientX, fy: e.clientY, cx: this.cross.x, cy: this.cross.y, moved: false };
    this.showCross();
  }
  move(e) {
    if (this.brush && this.draft) {
      e.stopPropagation(); e.preventDefault();
      const m = drawState.magnet; drawState.magnet = false; const q = this.toTP(e); drawState.magnet = m;
      if (q && Math.hypot(q.x - this.brush.x, q.y - this.brush.y) >= 3) { this.brush = { x: q.x, y: q.y }; this.draft.pts.push({ t: q.t, p: q.p }); this.refresh(); }
      return;
    }
    if (this.touch) {
      e.stopPropagation(); e.preventDefault();
      const dx = e.clientX - this.touch.fx, dy = e.clientY - this.touch.fy;
      if (Math.hypot(dx, dy) > 6) this.touch.moved = true;
      const ps = this.paneSize();
      this.cross = { x: Math.max(0, Math.min(ps.w, this.touch.cx + dx)), y: Math.max(0, Math.min(ps.h, this.touch.cy + dy)) };
      this.showCross();
      return;
    }
    if (!this.drag) return;
    const q = this.toTP(e);
    if (!q) return;
    e.stopPropagation(); e.preventDefault();
    const list = loadDrawings(this.p.key), d = list.find(x => x.id === this.drag.id);
    if (!d) return;
    if (this.drag.i >= 0) d.pts[this.drag.i] = { t: q.t, p: q.p };
    else { const dt = q.t - this.drag.start.t, dp = q.p - this.drag.start.p; d.pts = this.drag.orig.map(o => ({ t: o.t + dt, p: o.p + dp })); }
    saveDrawings(this.p.key, list); drawState.changed();
  }
  abortDrag() {
    if (!this.drag) return;
    const list = loadDrawings(this.p.key), d = list.find(x => x.id === this.drag.id);
    if (d) { d.pts = this.drag.orig; saveDrawings(this.p.key, list); }
    this.drag = null; this.lockChart(false); drawState.changed();
  }
  up(e) {
    if (this.brush) { this.brush = null; e.stopPropagation(); if (this.draft && this.draft.pts.length >= 2) { const d = this.draft; d.pts = thin(d.pts); this.finish(); } else this.cancel(); return; }
    if (this.drag) { const id = this.drag.id; this.drag = null; this.lockChart(false); e.stopPropagation(); this.igazit(loadDrawings(this.p.key).find(x => x.id === id)); return; }
    if (!this.touch) return;
    e.stopPropagation(); e.preventDefault();
    const tap = !this.touch.moved;
    this.touch = null;
    if (tap) this.placePoint();
  }
  // a célkereszt helyére pontot rak
  placePoint() {
    const q = this.cross && this.tpAt(this.cross.x, this.cross.y), tool = drawState.tool;
    if (!q) return;
    const pt = { t: q.t, p: q.p };
    if (!this.draft) {
      this.draft = { id: "d" + (++seq), type: tool, color: drawState.color, width: drawState.width, pts: [pt], at: Date.now() };   // at: mikor rajzolta (a nyilak ettől számítanak)
      if (NPTS[tool] === 1) { this.finish(); return; }
      this.draft.pts.push({ ...pt });                       // előnézet: a következő pont a célkeresztet követi
    } else if (tool === "path") {
      // dupla koppintás (vagy koppintás az utolsó pontra) lezárja a törött vonalat – mint a TradingView-on
      // (a célkereszt csak húzásra mozdul: két koppintás húzás nélkül = ugyanaz a pont)
      const P = this.draft.pts, prev = P[P.length - 2];
      if (P.length >= 3 && prev && prev.t === pt.t && Math.abs(prev.p - pt.p) <= Math.abs(pt.p) * 0.0008) { this.finish(); return; }
      P[P.length - 1] = pt; P.push({ ...pt });
    }
    else { const P = this.draft.pts; P[P.length - 1] = pt; if (P.length >= (NPTS[tool] || 2)) { this.finish(); return; } P.push({ ...pt }); }
    this.showCross();
  }
  // célkereszt (és a vázlat utolsó pontja) kirajzolása
  showCross() {
    const q = this.cross && this.tpAt(this.cross.x, this.cross.y);
    if (q && this.draft) this.draft.pts[this.draft.pts.length - 1] = { t: q.t, p: q.p };
    this.p.crossItems = q ? [
      { type: "hline", p: q.p, color: "#555", width: 1, style: "dashed", text: fmt(q.p) },
      { type: "vline", t: q.t, color: "#555", width: 1, style: "dashed" },
      { type: "dot", t: q.t, p: q.p, r: 5, color: "#111", fill: "#fff" },
    ] : [];
    const st = STEP[drawState.tool], n = this.draft ? this.draft.pts.length - 1 : 0;
    if (q && st && st[n]) this.p.crossItems.push({ type: "label", t: q.t, p: q.p, text: `${n + 1}/${st.length}: ${st[n]} – koppints`, color: "#fff", bg: "#111", align: "left", vAlign: "above" });
    this.refresh();
  }
  cancel() { this.brush = null; this.draft = null; this.cross = null; this.touch = null; this.p.crossItems = []; this.p.drawDraft = null; this.lockChart(false); this.p.drawLayer.refresh(); }
  finish() {
    const d = this.draft;
    this.draft = null; this.cross = null; this.p.crossItems = []; this.p.drawDraft = null; this.lockChart(false);
    if (!d) { drawState.tool = "select"; drawState.changed(); return; }
    if (d.type === "path") { d.pts.pop(); d.pts = d.pts.filter((q, i, a) => i === 0 || q.t !== a[i - 1].t || q.p !== a[i - 1].p); if (d.pts.length < 2) { drawState.tool = "select"; drawState.changed(); return; } }
    delete d.downAt;
    remember(this.p.key);
    const list = loadDrawings(this.p.key); list.push(d); saveDrawings(this.p.key, list);
    drawState.sel = { key: this.p.key, id: d.id }; drawState.tool = "select"; drawState.changed();
    this.igazit(d);
  }
  // a kanócra tett pontok ideje a kanóc valódi (5 perces) ideje lesz, így a vonal minden idősíkon ugyanazt az árat adja; mágnes nélkül nem nyúl hozzá
  igazit(d) { const ds = this.p.ds, key = this.p.key; if (!d || !drawState.magnet || !ds || !ds.inst) return;
    igazitEgy(ds.inst, d, this.p.barSec(), () => loadDrawings(key), l => saveDrawings(key, l), () => drawState.changed()); }
  refresh() { this.p.drawDraft = this.draft; this.p.drawLayer.refresh(); }
}

// a szabadkézi vonal ritkítása (legfeljebb ~300 pont, hogy a tárolás kicsi maradjon)
function thin(P) { if (P.length <= 300) return P; const k = Math.ceil(P.length / 300); return P.filter((q, i) => i % k === 0 || i === P.length - 1); }
function segDist(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

// eszközsor (a fejlécben): eszközök, szín, vastagság, mágnes, törlés, visszavonás, elrejtés, „Kész” a törött vonalhoz
const FORMAK = ["csésze", "csésze füllel", "Éva & Ádám", "Bart", "gyémánt", "háromszög", "pennant", "zászló", "ék", "folyosó", "fej-váll", "W", "M", "harmonikus", "Wyckoff"];
export function buildDrawBar(box, controllers) {
  const s = drawState;
  box.innerHTML = "";
  const btn = (txt, title, on, fn, cls = "") => { const b = document.createElement("button"); b.textContent = txt; b.title = title; b.className = (on ? "on " : "") + cls; b.onclick = fn; box.appendChild(b); return b; };
  for (const [k, ic, title] of TOOLS) btn(ic, title, s.tool === k, () => { for (const c of controllers()) c.cancel(); s.tool = k; s.changed(); });
  if (s.tool !== "select") {
    btn("✓ Kész", "A rajz lezárása", false, () => { for (const c of controllers()) if (c.draft) c.finish(); s.tool = "select"; for (const c of controllers()) c.cancel(); s.changed(); }, "tog");
    btn("✕ Mégse", "A rajzolás elvetése", false, () => { for (const c of controllers()) c.cancel(); s.tool = "select"; s.changed(); }, "tog");
  }
  const sel = s.sel && loadDrawings(s.sel.key).find(d => d.id === s.sel.id);
  const col = document.createElement("span"); col.className = "colors";
  for (const c of COLORS) {
    const b = document.createElement("button"); b.className = "sw" + ((sel ? sel.color : s.color) === c ? " on" : ""); b.style.background = c; b.title = c;
    b.onclick = () => { s.color = c; if (sel) edit(x => x.color = c); s.changed(); };
    col.appendChild(b);
  }
  box.appendChild(col);
  btn("≡" + (sel ? sel.width : s.width), "Vastagság", false, () => { const w = ((sel ? sel.width : s.width) % 4) + 1; s.width = w; if (sel) edit(x => x.width = w); s.changed(); });
  btn(s.locked ? "🔒" : "🔓", s.locked ? "A rajzok zárolva (nem mozdulnak) – koppints a szerkesztéshez" : "A rajzok szerkeszthetők – koppints a zároláshoz", s.locked, () => { s.locked = !s.locked; setPref("draw.locked", s.locked); s.changed(); });
  btn("🧲", "Mágnes (OHLC)", s.magnet, () => { s.magnet = !s.magnet; setPref("draw.magnet", s.magnet); s.changed(); });
  // 🏷 formanév a kijelölt rajzra (Zsófi 2026-12-29 07:33: „Az appban remélem, hogy észrevenném a gombot”): ebből tanul a mintafelismerő; a kereskedést nem érinti
  btn(sel && sel.nev ? "🏷 " + sel.nev : "🏷 Mi ez?", "A kijelölt rajz formájának neve – ebből tanul a mintafelismerő", !!(sel && sel.nev) || s.nevez, () => { if (!sel) { s.nevez = false; alertLite("Előbb koppints a rajzodra, aztán ide."); return; } s.nevez = !s.nevez; s.changed(); }, "tog");
  if (s.nevez && sel) { const bx = document.createElement("div"); bx.className = "drawlist nevek"; const R = [...FORMAK, "más…", ...(sel.nev ? ["név törlése"] : [])];
    for (const n of R) { const b = document.createElement("button"); b.textContent = n; b.className = "tog" + (sel.nev === n ? " on" : ""); b.onclick = () => { let v = n; if (n === "más…") { v = (prompt("Mi ez a forma?") || "").trim().slice(0, 40); if (!v) return; } const now = Date.now(), u = s.nevUt;
        // ha pár percen belül több vonalnak adsz ugyanolyan nevet, azok egy formához tartoznak
        const cs = u && u.v === v && u.key === s.sel.key && now - u.t < 180000 ? u.cs : "f" + now; edit(x => { if (n === "név törlése") { delete x.nev; delete x.nevT; delete x.nevCs; } else { x.nev = v; x.nevT = now; x.nevCs = cs; } }); s.nevUt = n === "név törlése" ? null : { v, key: s.sel.key, t: now, cs }; s.nevez = false; s.changed(); alertLite(n === "név törlése" ? "Név törölve" : `Megjegyezve: ${v}. Ha több vonalból áll, a többire is add rá.`); }; bx.appendChild(b); }
    box.appendChild(bx); }
  btn("🗑", "Kijelölt rajz törlése", false, () => { if (!sel) return; remember(s.sel.key); saveDrawings(s.sel.key, loadDrawings(s.sel.key).filter(d => d.id !== sel.id)); s.sel = null; s.changed(); });
  btn("↶", "Visszavonás", false, () => { const u = s.undo.pop(); if (u) { localStorage.setItem("szezso.draw." + u.key, u.list); s.sel = null; s.changed(); } });
  // „!” – kész a chart: a mostani rajzok ettől a pillanattól számítanak a kereskedésben (nyíl = irány, vízszintes vonal = DCA/TP-jelölt)
  btn("❗", "Kész a chart: a rajzaimat vegye figyelembe (ettől a pillanattól)", false, () => {
    const keys = [...new Set(controllers().map(c => c.p && c.p.key).filter(Boolean))], now = Date.now(); let n = 0;
    for (const k of keys) { const l = loadDrawings(k); for (const d of l) if (!d.fin) { d.fin = now; n++; } saveDrawings(k, l); }
    try { const log = JSON.parse(localStorage.getItem("szezso.draw.fin") || "[]"); log.push({ t: now, n }); localStorage.setItem("szezso.draw.fin", JSON.stringify(log.slice(-500))); } catch {}
    s.changed(); alertLite(n ? `${n} rajz figyelembe véve` : "nincs új rajz");
  }, "tog");
  btn(s.visible ? "👁" : "🚫", "Rajzok mutatása / elrejtése", false, () => { s.visible = !s.visible; setPref("draw.visible", s.visible); s.changed(); });
  btn("📋 Rajzok", "A rajzok listája (törlés innen is)", s.list, () => { s.list = !s.list; s.changed(); });
  if (s.list) {
    const box2 = document.createElement("div"); box2.className = "drawlist";
    const NAME = { trend: "trendvonal", hline: "vízsz. vonal", ray: "sugár", rect: "téglalap", arrow: "nyíl", path: "törött vonal", brush: "szabadkézi", channel: "csatorna", fib: "Fib", range: "árkülönbség", long: "long doboz", short: "short doboz" };
    let any = false;
    for (const key of ["HYPE", "BTC", "BNB"]) for (const d of loadDrawings(key)) {
      any = true;
      const row = document.createElement("div"), on = s.sel && s.sel.id === d.id;
      const at = d.at ?? (/^d\d{12,}$/.test(d.id) ? +d.id.slice(1) : null), ts = x => new Date(x).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      row.innerHTML = `<span style="color:${d.color}">■</span> ${key} · ${d.nev ? "🏷 " + String(d.nev).replace(/[<>&]/g, "") + " · " : ""}${NAME[d.type] || d.type} · ${d.type === "brush" ? d.pts.length + " pont" : d.pts.map(q => fmt(q.p)).join(" → ")}${at ? ` · rajzolva ${ts(at)}` : ""}${d.fin ? ` · lezárva ${ts(d.fin)}` : ""}`;
      row.className = on ? "on" : "";
      row.onclick = () => { s.sel = { key, id: d.id }; s.changed(); };
      const del = document.createElement("button"); del.textContent = "🗑";
      del.onclick = ev => { ev.stopPropagation(); remember(key); saveDrawings(key, loadDrawings(key).filter(x => x.id !== d.id)); if (s.sel && s.sel.id === d.id) s.sel = null; s.changed(); };
      row.appendChild(del); box2.appendChild(row);
    }
    if (!any) box2.textContent = "Nincs rajz.";
    box.appendChild(box2);
  }
  function edit(f) { remember(s.sel.key); const l = loadDrawings(s.sel.key), d = l.find(x => x.id === s.sel.id); if (d) { f(d); saveDrawings(s.sel.key, l); } }
}

// a rajzolt nyilak értelmezése (az elemzésed): az 1. nyíl vége az entry, a többi nyíl vége a DCA-k.
// A nyíl az ár útját mutatja a szintig: lefelé mutató nyíl → long a végénél, felfelé mutató → short.
export function arrowPlans(key, since = 0) {
  const list = loadDrawings(key).filter(d => (d.type === "arrow" || d.type === "path") && d.pts.length >= 2 && +String(d.id).slice(1) >= since);
  const out = { long: [], short: [] };
  for (const d of list) {
    const a = d.pts[d.pts.length - 2], b = d.pts[d.pts.length - 1];
    if (b.p === a.p) continue;
    (b.p < a.p ? out.long : out.short).push({ p: b.p, t: b.t, id: d.id });
  }
  out.long.sort((x, y) => y.p - x.p); out.short.sort((x, y) => x.p - y.p);
  return out;
}

// rövid, nem blokkoló visszajelzés (a böngésző alert-je helyett)
function alertLite(msg) { try { const d = document.createElement("div"); d.textContent = msg; d.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#222;color:#fff;padding:8px 14px;border-radius:8px;z-index:9999;font-size:14px"; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); } catch {} }
