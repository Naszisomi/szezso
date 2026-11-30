// Likviditási és (becsült) likvidációs térkép – fizetős adat nélkül, a gyertyákból:
//  • Likviditási zsebek: egyenlő csúcsok / aljak (EQH / EQL: legalább 2 pivot 0,15 ATR-en belül), amíg az ár nem söpörte ki őket.
//  • Likvidációs sávok (becslés): minden gyertya forgalmát félig long, félig short nyitásnak vesszük 10×, 25×, 50× és 100×
//    áttéttel; a likvidációs ár long = belépő × (1 − 1/áttét + 0,5 %), short = belépő × (1 + 1/áttét − 0,5 %).
//    Ha azóta az ár átment a sávon, az a pozíció már likvidálódott – kiesik. A megmaradt, legsűrűbb sávok rajzolódnak ki.
//  Ez közelítés: a valódi nyitott pozíciókat (és a tőzsdei likvidációkat) a gyertyákból nem lehet látni.
import { atr } from "./gaps.js";

const LEVS = [10, 25, 50, 100], MMR = 0.005;

export function liquidityPools(bars, len = 5, look = 600) {
  const N = bars.length, A = atr(bars, 14), a = A[N - 1] || 0, from = Math.max(len, N - look), hs = [], ls = [];
  for (let i = from; i < N - len; i++) {
    let H = true, L = true;
    for (let k = i - len; k <= i + len; k++) { if (k === i) continue; if (bars[k].h >= bars[i].h) H = false; if (bars[k].l <= bars[i].l) L = false; }
    if (H) hs.push(i); if (L) ls.push(i);
  }
  const group = (idx, hi) => {
    const out = [];
    for (const i of idx) {
      const p = hi ? bars[i].h : bars[i].l, g = out.find(x => Math.abs(x.p - p) <= 0.15 * a);
      if (g) { g.n++; g.p = hi ? Math.max(g.p, p) : Math.min(g.p, p); g.last = i; } else out.push({ p, n: 1, first: i, last: i, hi });
    }
    // kisöpörve: azóta az ár (kanóccal) túlment rajta
    return out.filter(g => g.n >= 2).filter(g => { for (let k = g.last + 1; k < N; k++) if (hi ? bars[k].h > g.p + 0.05 * a : bars[k].l < g.p - 0.05 * a) return false; return true; });
  };
  return [...group(hs, true), ...group(ls, false)];
}

export function liqBands(bars, look = 1000, step = null) {
  const N = bars.length, from = Math.max(0, N - look), px = bars[N - 1].c, st = step || px * 0.002, m = new Map();
  const sMin = new Array(N + 1).fill(Infinity), sMax = new Array(N + 1).fill(-Infinity);
  for (let k = N - 1; k >= 0; k--) { sMin[k] = Math.min(sMin[k + 1], bars[k].l); sMax[k] = Math.max(sMax[k + 1], bars[k].h); }
  for (let i = from; i < N; i++) {
    const b = bars[i], e = (b.h + b.l + b.c) / 3, v = (b.v || 0) / 2 / LEVS.length;
    for (const lev of LEVS) {
      for (const d of [1, -1]) {
        const lp = d > 0 ? e * (1 - 1 / lev + MMR) : e * (1 + 1 / lev - MMR);
        // likvidálódott már? (az ár azóta elérte)
        if (d > 0 ? sMin[i + 1] <= lp : sMax[i + 1] >= lp) continue;
        const key = Math.round(lp / st), g = m.get(key) || { p: key * st, long: 0, short: 0 };
        if (d > 0) g.long += v; else g.short += v; m.set(key, g);
      }
    }
  }
  return [...m.values()].filter(g => Math.abs(g.p / px - 1) < 0.2);
}

export function liqLayer(bars, cfg = {}) {
  const N = bars.length; if (N < 50) return [];
  const items = [], t0 = bars[Math.max(0, N - 120)].t, t1 = bars[N - 1].t, px = bars[N - 1].c;
  for (const g of liquidityPools(bars)) {
    items.push({ type: "line", t1: bars[g.first].t, p1: g.p, t2: t1, p2: g.p, color: "#7E57C2", width: 1, style: "dotted" });
    items.push({ type: "label", t: t1, p: g.p, text: `${g.hi ? "EQH" : "EQL"} ×${g.n}`, color: "#7E57C2", size: 10, align: "left", vAlign: "middle" });
  }
  const B = liqBands(bars, cfg.look ?? 1000), st = px * 0.002;
  const top = side => B.filter(g => side > 0 ? g.p > px : g.p < px).map(g => ({ ...g, w: side > 0 ? g.short : g.long })).sort((a, b) => b.w - a.w).slice(0, cfg.n ?? 4);
  const all = [...top(1), ...top(-1)], mx = Math.max(1e-9, ...all.map(g => g.w));
  for (const g of all) {
    const up = g.p > px, al = Math.round(20 + 50 * g.w / mx).toString(16).padStart(2, "0");
    items.push({ type: "box", t1: t0, t2: t1, p1: g.p - st / 2, p2: g.p + st / 2, bg: (up ? "#F23645" : "#089981") + al, border: "transparent", borderWidth: 0 });
    items.push({ type: "label", t: t0, p: g.p, text: `likv. ${up ? "short" : "long"} (becsült)`, color: up ? "#F23645" : "#089981", size: 10, align: "right", vAlign: "middle" });
  }
  return items;
}
