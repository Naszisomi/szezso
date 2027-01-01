import { gyertyaPlusz } from "./gyertya-plusz.js";
// Gyertyaminták – teljes lista Zsófi posztereiről (Nison / Bulkowski definíciók szerint, a 24/7 kriptopiachoz igazítva:
// a „rés” itt testrés – a két gyertyatest nem fedi egymást –, mert a gyertyák közt valódi árrés szinte sosem van).
// Mérés: Bulkowski módszere – a minta akkor teljesül, ha az ár a minta teteje fölött / alja alatt ZÁR (ez az irány);
// a megerősítés (Tradingsim): a minta szinten van (20 gyertyás szélsőérték), a jelgyertya volumene ≥ 1,5× átlag.
// Kimenet: { i (a minta utolsó gyertyája), name, dir (+1 bikás, −1 medvés, 0 semleges), kind ("fordulós" / "folytatásos"),
//            hi, lo (a minta teljes csúcsa/alja), strong (szinten + volumen) }

const body = b => Math.abs(b.c - b.o), rng = b => Math.max(b.h - b.l, 1e-12), up = b => b.c > b.o, dn = b => b.c < b.o;
const upW = b => b.h - Math.max(b.o, b.c), loW = b => Math.min(b.o, b.c) - b.l, top = b => Math.max(b.o, b.c), bot = b => Math.min(b.o, b.c);
const mid = b => (b.o + b.c) / 2;

export function candleScan(bars, cfg = {}) {
  const N = bars.length, out = [], from = cfg.from ?? 0;
  const ab = [], av = []; { let sb = 0, sv = 0; for (let i = 0; i < N; i++) { sb += body(bars[i]); sv += bars[i].v || 0; if (i >= 10) sb -= body(bars[i - 10]); if (i >= 20) sv -= bars[i - 20].v || 0; ab.push(sb / Math.min(i + 1, 10)); av.push(sv / Math.min(i + 1, 20)); } }
  const trend = (i, n = 5) => i >= n ? Math.sign(bars[i].c - bars[i - n].c) : 0;            // a minta előtti irány
  for (let i = Math.max(from, 6); i < N; i++) {
    const c = bars[i], p = bars[i - 1], q = bars[i - 2], r = bars[i - 3], s = bars[i - 4];
    if (c.done === false) break;
    const A = ab[i - 1] || body(c) || 1e-9, tall = b => body(b) >= 1.0 * A, small = b => body(b) <= 0.5 * A, doji = b => body(b) <= 0.1 * rng(b);
    const tP = trend(i - 1), tQ = trend(i - 2), tR = trend(i - 3), tS = trend(i - 5);
    const add = (n, name, dir, kind) => { const L = bars.slice(i - n + 1, i + 1), hi = Math.max(...L.map(b => b.h)), lo = Math.min(...L.map(b => b.l));
      let ext = true; for (let k = Math.max(0, i - 20); k <= i; k++) if (dir > 0 ? bars[k].l < lo : dir < 0 ? bars[k].h > hi : false) { ext = false; break; }
      out.push({ i, name, dir, kind, hi, lo, n, strong: ext && (c.v || 0) >= 1.5 * (av[i - 1] || Infinity), lvl: ext, vol: (c.v || 0) >= 1.5 * (av[i - 1] || Infinity) }); };
    const gapUp = (a, b) => bot(b) > top(a), gapDn = (a, b) => top(b) < bot(a);
    // ── egygyertyás ──
    const hamShape = loW(c) >= 2 * body(c) && upW(c) <= 0.15 * rng(c) && body(c) > 0;
    const invShape = upW(c) >= 2 * body(c) && loW(c) <= 0.15 * rng(c) && body(c) > 0;
    if (hamShape && tP < 0) add(1, "Kalapács", 1, "fordulós");
    if (hamShape && tP > 0) add(1, "Akasztott ember", -1, "fordulós");
    if (invShape && tP < 0) add(1, "Fordított kalapács", 1, "fordulós");
    if (invShape && tP > 0) add(1, "Hullócsillag", -1, "fordulós");
    if (doji(c) && loW(c) >= 0.6 * rng(c) && upW(c) <= 0.1 * rng(c)) add(1, "Szitakötő doji", 1, "fordulós");
    if (doji(c) && upW(c) >= 0.6 * rng(c) && loW(c) <= 0.1 * rng(c)) add(1, "Sírkő doji", -1, "fordulós");
    if (body(c) >= 0.9 * rng(c) && tall(c)) add(1, up(c) ? "Bikás marubozu" : "Medvés marubozu", up(c) ? 1 : -1, "folytatásos");
    if (!hamShape && !invShape && Math.max(upW(c), loW(c)) >= 2 / 3 * rng(c)) add(1, loW(c) > upW(c) ? "Pin bar (alsó)" : "Pin bar (felső)", loW(c) > upW(c) ? 1 : -1, "fordulós");
    if (up(c) && tall(c) && loW(c) <= 0.03 * rng(c) && tP < 0) add(1, "Bikás belt hold", 1, "fordulós");
    if (dn(c) && tall(c) && upW(c) <= 0.03 * rng(c) && tP > 0) add(1, "Medvés belt hold", -1, "fordulós");
    // ── kétgyertyás ──
    if (up(c) && dn(p) && c.c >= p.o && c.o <= p.c && body(c) > body(p)) add(2, "Bikás bekebelezés", 1, "fordulós");
    if (dn(c) && up(p) && c.o >= p.c && c.c <= p.o && body(c) > body(p)) add(2, "Medvés bekebelezés", -1, "fordulós");
    if (tall(p) && top(c) < top(p) && bot(c) > bot(p) && body(c) <= 0.5 * body(p)) { const cross = doji(c);
      if (dn(p) && tQ < 0) add(2, cross ? "Bikás harami cross" : "Bikás harami", 1, "fordulós"); if (up(p) && tQ > 0) add(2, cross ? "Medvés harami cross" : "Medvés harami", -1, "fordulós"); }
    if (dn(p) && tall(p) && up(c) && c.o <= p.c && c.c > mid(p) && c.c < p.o && tQ < 0) add(2, "Piercing line", 1, "fordulós");
    if (up(p) && tall(p) && dn(c) && c.o >= p.c && c.c < mid(p) && c.c > p.o && tQ > 0) add(2, "Dark cloud cover", -1, "fordulós");
    if (dn(p) && tall(p) && up(c) && tall(c) && c.o >= p.o) add(2, "Bikás kicker", 1, "fordulós");
    if (up(p) && tall(p) && dn(c) && tall(c) && c.o <= p.o) add(2, "Medvés kicker", -1, "fordulós");
    const tw = 0.05 * Math.max(rng(c), rng(p));
    if (Math.abs(c.l - p.l) <= tw && dn(p) && up(c) && tQ < 0) add(2, "Csipesz alj", 1, "fordulós");
    if (Math.abs(c.h - p.h) <= tw && up(p) && dn(c) && tQ > 0) add(2, "Csipesz csúcs", -1, "fordulós");
    if (dn(p) && tall(p) && up(c) && tall(c) && Math.abs(c.c - p.c) <= 0.1 * A && tQ < 0) add(2, "Bikás meeting lines", 1, "fordulós");
    if (up(p) && tall(p) && dn(c) && tall(c) && Math.abs(c.c - p.c) <= 0.1 * A && tQ > 0) add(2, "Medvés meeting lines", -1, "fordulós");
    if (dn(p) && up(c) && tall(c) && Math.abs(c.o - p.o) <= 0.1 * A && tQ > 0) add(2, "Bikás separating lines", 1, "folytatásos");
    if (up(p) && dn(c) && tall(c) && Math.abs(c.o - p.o) <= 0.1 * A && tQ < 0) add(2, "Medvés separating lines", -1, "folytatásos");
    if (dn(p) && tall(p) && up(c) && small(c) && Math.abs(c.c - p.l) <= 0.1 * A && tQ < 0) add(2, "On-neck", -1, "folytatásos");
    if (dn(p) && tall(p) && up(c) && small(c) && c.c > p.c && c.c - p.c <= 0.15 * body(p) && tQ < 0) add(2, "In-neck", -1, "folytatásos");
    if (dn(p) && tall(p) && up(c) && c.c > p.c + 0.15 * body(p) && c.c < mid(p) && tQ < 0) add(2, "Thrusting", -1, "folytatásos");
    // ── háromgyertyás ──
    if (dn(q) && tall(q) && small(p) && gapDn(q, p) && up(c) && c.c > mid(q)) add(3, doji(p) ? "Hajnali doji csillag" : "Hajnalcsillag", 1, "fordulós");
    if (up(q) && tall(q) && small(p) && gapUp(q, p) && dn(c) && c.c < mid(q)) add(3, doji(p) ? "Esti doji csillag" : "Esti csillag", -1, "fordulós");
    if (dn(q) && doji(p) && p.h < q.l && up(c) && c.l > p.h) add(3, "Bikás abandoned baby", 1, "fordulós");
    if (up(q) && doji(p) && p.l > q.h && dn(c) && c.h < p.l) add(3, "Medvés abandoned baby", -1, "fordulós");
    const sold = [q, p, c].every(b => up(b) && body(b) >= 0.6 * A && upW(b) <= 0.3 * body(b)) && c.c > p.c && p.c > q.c && p.o > q.o && p.o < q.c + 1e-12 && c.o > p.o && c.o <= p.c + 1e-12;
    if (sold) add(3, "Három fehér katona", 1, "fordulós");
    const crows = [q, p, c].every(b => dn(b) && body(b) >= 0.6 * A && loW(b) <= 0.3 * body(b)) && c.c < p.c && p.c < q.c && p.o < q.o && c.o < p.o;
    if (crows) add(3, Math.abs(p.o - q.c) <= 0.05 * A && Math.abs(c.o - p.c) <= 0.05 * A ? "Azonos három varjú" : "Három fekete varjú", -1, "fordulós");
    if (dn(q) && tall(q) && up(p) && top(p) < top(q) && bot(p) > bot(q) && up(c) && c.c > q.o) add(3, "Three inside up", 1, "fordulós");
    if (up(q) && tall(q) && dn(p) && top(p) < top(q) && bot(p) > bot(q) && dn(c) && c.c < q.o) add(3, "Three inside down", -1, "fordulós");
    if (dn(q) && up(p) && p.c >= q.o && p.o <= q.c && body(p) > body(q) && up(c) && c.c > p.c) add(3, "Three outside up", 1, "fordulós");
    if (up(q) && dn(p) && p.o >= q.c && p.c <= q.o && body(p) > body(q) && dn(c) && c.c < p.c) add(3, "Three outside down", -1, "fordulós");
    if (up(r) && up(q) && up(p) && q.c > r.c && p.c > q.c && dn(c) && c.o >= p.c && c.c <= r.o) add(4, "Bikás three-line strike", 1, "folytatásos");
    if (dn(r) && dn(q) && dn(p) && q.c < r.c && p.c < q.c && up(c) && c.o <= p.c && c.c >= r.o) add(4, "Medvés three-line strike", -1, "folytatásos");
    if (up(q) && tall(q) && dn(p) && gapUp(q, p) && dn(c) && c.o > p.o && c.c < p.c && c.c > q.c && tR > 0) add(3, "Upside gap two crows", -1, "fordulós");
    if (up(q) && up(p) && gapUp(q, p) && dn(c) && c.o < top(p) && c.o > bot(p) && c.c < bot(p) && c.c > top(q)) add(3, "Upside tasuki gap", 1, "folytatásos");
    if (dn(q) && dn(p) && gapDn(q, p) && up(c) && c.o > bot(p) && c.o < top(p) && c.c > top(p) && c.c < bot(q)) add(3, "Downside tasuki gap", -1, "folytatásos");
    if (dn(q) && up(p) && p.c > q.c && dn(c) && Math.abs(c.c - q.c) <= 0.05 * A) add(3, "Stick sandwich", 1, "fordulós");
    if (dn(q) && tall(q) && dn(p) && p.l < q.l && bot(p) > bot(q) && up(c) && small(c) && c.c < p.c) add(3, "Unique three river bottom", 1, "fordulós");
    if ([q, p, c].every(dn) && q.l > p.l && p.l > c.l && body(c) < body(p) && body(p) < body(q) && loW(c) > body(c)) add(3, "Három csillag délen", 1, "fordulós");
    if (up(q) && up(p) && tall(q) && tall(p) && up(c) && small(c) && c.o >= p.c - 0.1 * A) add(3, "Deliberation (megfontolás)", -1, "fordulós");
    // ── ötgyertyás ──
    const s5 = bars[i - 4];
    if (up(s5) && tall(s5) && [r, q, p].every(b => small(b) && b.h <= s5.h && b.l >= s5.l) && up(c) && tall(c) && c.c > s5.c) add(5, "Rising three methods", 1, "folytatásos");
    if (dn(s5) && tall(s5) && [r, q, p].every(b => small(b) && b.h <= s5.h && b.l >= s5.l) && dn(c) && tall(c) && c.c < s5.c) add(5, "Falling three methods", -1, "folytatásos");
    if (up(s5) && tall(s5) && gapUp(s5, r) && [r, q, p].every(b => small(b) && b.l >= bot(s5)) && up(c) && c.c > Math.max(r.h, q.h, p.h)) add(5, "Mat hold", 1, "folytatásos");
    if ([s5, r, q].every(dn) && q.c < r.c && r.c < s5.c && dn(p) && upW(p) > body(p) && up(c) && tall(c) && c.o > p.o) add(5, "Ladder bottom", 1, "fordulós");
    if (dn(s5) && tall(s5) && gapDn(s5, r) && [r, q, p].every(b => b.c < b.o || small(b)) && p.c < r.c && up(c) && tall(c) && c.c > top(r) && c.c < bot(s5)) add(5, "Bikás breakaway", 1, "fordulós");
    if (up(s5) && tall(s5) && gapUp(s5, r) && p.c > r.c && dn(c) && tall(c) && c.c < bot(r) && c.c > top(s5)) add(5, "Medvés breakaway", -1, "fordulós");
  }
  return out;
}

// A HYPE-adaton mért, mindkét félévben pluszos minták (2025.05–2026.11, belépő a minta túloldalán zárásnál, stop a minta
// másik szélén, cél 2R, díjjal). „(fordítva)”: a minta a gyakorlatban az ellenkező irányba fordít (Bulkowski is ezt találta
// pl. a three-line strike-nál). f: mind / szinten / volumen / szint+vol. Sok mintát mértünk, ezért ezek közül néhány véletlen
// is lehet – a kis esetszámúakat óvatosan kell kezelni.
// A régi lista változatlanul megmarad, mert a régi stratégia kódja (sb.js) erre hivatkozik; a rajz már nem ezt használja.
export const CANDLE_GOOD = [{"tf": "15m", "name": "Dark cloud cover", "f": "szint+vol", "n": 48, "R": 0.51, "ok": 58}, {"tf": "1h", "name": "Medvés belt hold", "f": "volumen", "n": 48, "R": 0.45, "ok": 62}, {"tf": "4h", "name": "Bikás belt hold", "f": "mind", "n": 31, "R": 0.4, "ok": 66}, {"tf": "4h", "name": "Bikás marubozu", "f": "mind", "n": 39, "R": 0.32, "ok": 70}, {"tf": "15m", "name": "Hajnalcsillag (fordítva)", "f": "mind", "n": 38, "R": 0.29, "ok": 45}, {"tf": "15m", "name": "Bikás harami cross", "f": "szinten", "n": 33, "R": 0.28, "ok": 35}, {"tf": "15m", "name": "Sírkő doji", "f": "szinten", "n": 41, "R": 0.25, "ok": 76}, {"tf": "1h", "name": "Three inside down", "f": "mind", "n": 67, "R": 0.24, "ok": 76}, {"tf": "1h", "name": "Bikás harami", "f": "szinten", "n": 37, "R": 0.23, "ok": 49}, {"tf": "1h", "name": "Three outside up", "f": "szinten", "n": 38, "R": 0.21, "ok": 67}, {"tf": "1h", "name": "Pin bar (felső)", "f": "mind", "n": 126, "R": 0.2, "ok": 56}, {"tf": "1h", "name": "Medvés marubozu", "f": "volumen", "n": 38, "R": 0.19, "ok": 78}, {"tf": "15m", "name": "Three outside down (fordítva)", "f": "szinten", "n": 68, "R": 0.17, "ok": 23}, {"tf": "1h", "name": "Akasztott ember", "f": "mind", "n": 106, "R": 0.15, "ok": 38}, {"tf": "15m", "name": "Medvés three-line strike", "f": "mind", "n": 34, "R": 0.13, "ok": 31}, {"tf": "15m", "name": "Three outside up", "f": "volumen", "n": 273, "R": 0.12, "ok": 70}, {"tf": "15m", "name": "In-neck (fordítva)", "f": "mind", "n": 124, "R": 0.12, "ok": 36}, {"tf": "15m", "name": "Pin bar (felső) (fordítva)", "f": "volumen", "n": 63, "R": 0.1, "ok": 39}, {"tf": "4h", "name": "Three outside down (fordítva)", "f": "mind", "n": 39, "R": 0.08, "ok": 31}, {"tf": "1h", "name": "Dark cloud cover (fordítva)", "f": "mind", "n": 49, "R": 0.08, "ok": 38}, {"tf": "1h", "name": "Dark cloud cover", "f": "szinten", "n": 42, "R": 0.07, "ok": 58}, {"tf": "1h", "name": "Three outside up", "f": "mind", "n": 303, "R": 0.06, "ok": 71}, {"tf": "15m", "name": "Medvés harami", "f": "szinten", "n": 134, "R": 0.06, "ok": 46}, {"tf": "15m", "name": "Kalapács (fordítva)", "f": "volumen", "n": 110, "R": 0.05, "ok": 29}, {"tf": "15m", "name": "Esti csillag", "f": "mind", "n": 58, "R": 0.03, "ok": 69}, {"tf": "15m", "name": "Pin bar (felső) (fordítva)", "f": "szinten", "n": 48, "R": 0.03, "ok": 33}];
// (2027-01-01 01:30) újramérve két éven, 181 elég esetszámú mintán, a két évet külön: a régi 26-os lista nagy része nem tartotta (a legtöbb 46–52 %). Ez a három maradt, két külön kóddal:
//  15p, 20 gyertyás szélsőn, hosszú kanóc – mi jön előbb, 1,5 átlagos gyertyányi táv jó vagy rossz irányba (véletlen 50 %); db: eltalált / összes a két évben (munka/rajzproba-0101/gyertell.py)
export const CANDLE_KETEV = [{ tf: "15m", name: "Akasztott ember", f: "szinten", jo: 93, n: 155 }, { tf: "15m", name: "Sírkő doji", f: "szinten", jo: 55, n: 87 }, { tf: "15m", name: "Fordított kalapács", f: "szinten", jo: 66, n: 106 }];
const TFN = { 900: "15m", 3600: "1h", 14400: "4h" };
export function candleLayer(bars, barSec, keep = 15) {
  const tf = TFN[barSec]; if (!tf) return [];
  const good = CANDLE_KETEV.filter(x => x.tf === tf), out = [];
  const sig = candleScan(bars, { from: Math.max(0, bars.length - 120) });
  const all = [...sig, ...sig.filter(x => x.dir).map(x => ({ ...x, dir: -x.dir, name: x.name + " (fordítva)" }))];
  for (const s of all) {
    const g = good.find(x => x.name === s.name && (x.f === "mind" || (x.f === "szinten" && s.lvl) || (x.f === "volumen" && s.vol) || (x.f === "szint+vol" && s.strong)));
    if (!g) continue;
    const b = bars[s.i];
    out.push({ type: "label", t: b.t, p: s.dir > 0 ? s.lo : s.hi, text: `${s.dir > 0 ? "▲" : "▼"} ★ ${s.name} (két év: ${g.jo} / ${g.n})`, color: s.dir > 0 ? "#089981" : "#F23645", size: 12, bold: true, align: "center", vAlign: s.dir > 0 ? "below" : "above" });
  }
  // (2026-12-31) Zsófi: „A crt felismeri a gyertyasöpréseket … a gyertyákat (hammer, doji stb), gyertyaszerkezeteket” (12-28 14:11) – a lapjairól való ÖSSZES minta a legutóbbi 60 gyertyán, de csak ott, ahol számít:
  //  20 gyertyás szélsőn (alj / tető); a gyertyán a legerősebb egy, ·S ha a szélsőt söpörte és visszazárt, ·V ha a saját volumene ≥ 1,5× az átlag. A számmal jelöltek a két évben mértek, ezek mérés nélküliek.
  const N = bars.length, fr = Math.max(25, N - 60), av = i => { let s = 0; for (let k = i - 20; k < i; k++) s += bars[k].v || 0; return s / 20; }, van = new Set(out.map(x => x.t)), leg = new Map();
  let P = []; try { P = gyertyaPlusz(bars, fr); } catch (e) { P = []; }
  for (const s of [...sig.filter(x => x.i >= fr), ...P]) { if (!s.dir) continue; const n = s.n || 1, L = bars.slice(s.i - n + 1, s.i + 1), e = bars.slice(Math.max(0, s.i - n - 19), s.i - n + 1), lo = Math.min(...L.map(b => b.l)), hi = Math.max(...L.map(b => b.h)), el = Math.min(...e.map(b => b.l)), eh = Math.max(...e.map(b => b.h)), c = bars[s.i].c;
    if (s.dir > 0 ? lo > el : hi < eh) continue; const sop = s.dir > 0 ? lo < el && c > el : hi > eh && c < eh, vol = Math.max(...L.map(b => b.v || 0)) >= 1.5 * av(s.i), sc = n + (sop ? 2 : 0) + (vol ? 1 : 0), k = s.i + "|" + s.dir, v = leg.get(k); if (!v || sc > v.sc) leg.set(k, { ...s, lo, hi, sop, vol, sc }); }
  const sima = []; for (const s of [...leg.values()].sort((a, b) => a.i - b.i)) { const u = sima.at(-1); if (u && u.dir === s.dir && s.i - u.i <= 2) { if (s.sc > u.sc) sima[sima.length - 1] = s; } else sima.push(s); }
  for (const s of sima) { const b = bars[s.i]; if (van.has(b.t)) continue; out.push({ type: "label", t: b.t, p: s.dir > 0 ? s.lo : s.hi, text: `${s.dir > 0 ? "△" : "▽"} ${s.name}${s.sop ? " ·S" : ""}${s.vol ? " ·V" : ""}`, color: s.dir > 0 ? "#26A69A" : "#EF5350", size: 10, align: "center", vAlign: s.dir > 0 ? "below" : "above", bold: s.sop && s.vol }); }
  return out.slice(-keep - 12);
}
