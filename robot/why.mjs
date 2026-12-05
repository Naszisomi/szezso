// „Miért nincs belépő?” (Zsófi, 2026-12-05) – csak kijelzés, a szabályokon nem változtat.
// Ha a rendszer épp nem kér pozíciót és megbízást, a legutóbbi lezárt gyertyákból kiírja, hogy a fő belépő-jelek közül
// melyik mennyire van közel, és melyik feltétel hiányzik. A küszöbök a szimulátor (js/sb.js) küszöbei:
//  - RSI-KDJ + alakzat (v4.2): 15m RSI < 30 és 15m J < 15 (+ egyirányú 1h chartminta – azt a szimuláció dönti el); short: > 70, > 85
//  - szélső jel (EXT_SIG): 15m RSI < 25, 1h RSI < 40, 15m J < 10; short: > 75, > 60, > 90
//  - gyors esés long (v4.54): 1h záráskor a 24 órás csúcstól ≥ 12 % vagy a 48 órástól ≥ 15 % esés
import fs from "fs";
import path from "path";
import { rsi, kdj } from "../js/engine/osc.js";

const f1 = x => x.toFixed(1).replace(".", ","), pct = x => f1(x * 100) + " %";

function load(dir, tf) {
  const fs_ = fs.readdirSync(dir).filter(n => n.startsWith("candles-") && n.endsWith(`-${tf}.json`))
    .map(n => ({ n, m: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.m - a.m);
  if (!fs_.length) return [];
  return JSON.parse(fs.readFileSync(path.join(dir, fs_[0].n), "utf8")).filter(b => b.done !== false);
}

// rész: [név, érték, küszöb, irány (-1: alá kell mennie, +1: fölé)] → teljesült-e, és mennyire van messze (a küszöb arányában)
const part = (nm, v, th, s) => ({ nm, v, th, ok: s < 0 ? v < th : v > th, gap: s < 0 ? (v - th) : (th - v) });

export function whyNot(dir) {
  const b15 = load(dir, "15m"), b1h = load(dir, "1h");
  if (b15.length < 60 || b1h.length < 60) return null;
  const r15 = rsi(b15.map(x => x.c)), J = kdj(b15).J, r1 = rsi(b1h.map(x => x.c));
  const k = b15.length - 1, h = b1h.length - 1, x = b1h[h];
  const hi = n => Math.max(...b1h.slice(Math.max(0, h - n + 1), h + 1).map(y => y.h)), lo = n => Math.min(...b1h.slice(Math.max(0, h - n + 1), h + 1).map(y => y.l));
  const dd24 = 1 - x.c / hi(24), dd48 = 1 - x.c / hi(48), du24 = x.c / lo(24) - 1;
  const sig = [
    { nm: "RSI-KDJ long", p: [part("15m RSI", r15[k], 30, -1), part("15m J", J[k], 15, -1)], note: "+ egyirányú 1h minta" },
    { nm: "szélső jel long", p: [part("15m RSI", r15[k], 25, -1), part("1h RSI", r1[h], 40, -1), part("15m J", J[k], 10, -1)] },
    { nm: "gyors esés long", p: [{ nm: "esés a 24 órás csúcstól", v: dd24 * 100, th: 12, ok: dd24 >= 0.12 || dd48 >= 0.15, gap: Math.min(12 - dd24 * 100, 15 - dd48 * 100), pc: true }], note: "1h záráskor" },
    { nm: "RSI-KDJ short", p: [part("15m RSI", r15[k], 70, 1), part("15m J", J[k], 85, 1)], note: "+ egyirányú 1h minta" },
    { nm: "szélső jel short", p: [part("15m RSI", r15[k], 75, 1), part("1h RSI", r1[h], 60, 1), part("15m J", J[k], 90, 1)] },
  ];
  // a legközelebbi: a hiányzó feltételek összes távolsága a legkisebb (a J skálája nagyobb, ezért negyedelve)
  const score = s => s.p.filter(q => !q.ok).reduce((t, q) => t + Math.max(0, q.gap) / (/J/.test(q.nm) ? 4 : 1), 0);
  const ord = sig.map(s => ({ ...s, sc: score(s) })).sort((a, b) => a.sc - b.sc);
  const show = s => `${s.nm}: ` + s.p.map(q => `${q.nm} ${q.pc ? f1(q.v) + " %" : f1(q.v)} (kell ${q.pc ? "≥ " + q.th + " %" : (/short/.test(s.nm) ? "> " : "< ") + q.th})${q.ok ? " ✓" : ""}`).join(", ") + (s.note ? ` ${s.note}` : "");
  const t = b15[k].t + 900000;
  return {
    t, price: b15[k].c,
    text: `Belépő most nincs. Legközelebb: ${show(ord[0])}; utána: ${show(ord[1])}.`,
    nums: { r15: r15[k], j15: J[k], r1h: r1[h], dd24, dd48, du24 },
  };
}
