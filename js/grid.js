// Folyamatos rács-szimuláció (papírkereskedés és a chart terve), a 15 perces gyertyákon végigjátszva.
//
// Szabályok (a megbeszéltek szerint):
//  • Irányonként 6 számla (Fő, Al1–Al5), számlánként egy rács-kereskedés: entry + 3 DCA, 1/1/2/4 egység. Mind cross.
//  • Minden nap az Ázsia végén (00:00 NY) az aznapi terv a rács alapja (Ázsia alja / teteje). Ugyanazon a szinten nem lehet
//    két aktív kereskedés. 6 $-os szabály: ha az Ázsia végi ár legalább 6 $-ra van a legtávolabbi futó entrytől, az a
//    kereskedés az árhoz legközelebbi láncszem, új rács-entry csak azon túl nyílik (a köztes zónát a silver bullet viszi).
//  • Szerepek az egy oldalon nyitott összes kereskedés (minden alszámla, a részben zártak is) entryje szerint:
//      1 fut → swing;  2 vagy több → az árhoz legközelebbi TP1-nél egyben zár (ha már részben zárt, a maradéka
//      az átlagárából újraszámolt TP1-nél), a középsők 60/25/15% + pozitív stop, a legtávolabbi swing.
//  • A részben zárt (stop nélküli) kereskedés DCA-ja is teljesül; a maradék kiegészítése választható:
//      a) az első DCA az eredeti entry + DCA1 méretére egészít ki; b) az eredeti entry méretére;
//      c) a maradék méretével indul; utána mindhárom a szokásos duplázással (minden DCA = a nyitott méret).
//    A swing (a legtávolabbi entry) 60% TP1, 25% TP2, 15% a swing-célnál, stop nélkül, a DCA-i megmaradnak.
//  • TP1 a 15m (legalább 1 $-ra az átlagártól), TP2 az 1h (legalább 2 $; a 15m rés pontosítja), TP3 a 4h;
//    swing-cél: 4h VPOC, 10/10-es golden pocket, POI, az 1D legvastagabb egyezésvonala, minták – legalább 10 $-ra az átlagártól (v2.8), különben átlagár ± 10 $.
//  • Jelzésre zárás (15m gyertyazáráskor, legalább 1 $ nyereségnél, és ha az ár már legalább félúton van a TP felé):
//    a soron következő TP-részlet (a swing-cél kivételével) azonnal zár, ha
//    abandoned baby van, vagy legalább kettő a többiből: RSI 70/30, vastag egyezésvonal, Milana-szint (silver bullet cél),
//    EMA 50/100/200 érintése, fordulóminta (esti/hajnalcsillag, akasztott ember / kalapács, hullócsillag, három varjú /
//    katona, bekebelezés, doji a szélsőértéken).
//  • Napváltáskor: a swing és a nem nyereséges kereskedés bent marad; a nyereséges többi, ha az új Ázsia-határnál rosszabb
//    helyen van, zár; ha jobb helyen, a legfelső az új TP1-ig fut, a többi pozitív stopot kap. A meg nem nyílt megbízások törlődnek.
//  • Méretezés (HYPE): a számla akkor se likvidálódjon, ha az ár 50 $-t esik (long, legfeljebb 0-ig) / emelkedik (short),
//    mind a 4 láb kitelve. Díjak: limit 2 bp, stop és piaci zárás 5 bp.
import { UNITS } from "./engine/tradeutil.js";

export const ACC_NAMES = ["Fő", "Al1", "Al2", "Al3", "Al4"];   // az OKX fő- és első 4 alszámlája; az 5. alszámla az SB (silver bullet + extrém izo)
const DAY = 86400000, MAKER = 0.0002, TAKER = 0.0005;
const CHAIN_CAP = 1;                // a lánc legfeljebb 1 rácsköznyire (HYPE: 3 $) tolhatja a TP1-et
const SHARES = { full: [1, 0, 0, 0], split: [0.6, 0.25, 0.15, 0], swing: [0.6, 0.25, 0, 0.15] };

// a rács helyei egy napi tervből: entry, majd mindig az előző DCA1-e, legalább `gap` lépéssel
//  A DCA-hely ráhúzódik a közeli (HYPE: 1 $-on belüli) erős egyezésvonalra (4h vagy LIQ tényezővel), ha a lépés így is megvan.
export function positions(p, n = 12) {
  const d = p.dir, gap = p.gap || 3, snapD = gap / 3;
  const strong = [...((p.cand && p.cand.h1 && p.cand.h1.cf) || []), ...((p.cand && p.cand.h4 && p.cand.h4.cf) || []), ...((p.cand && p.cand.m15 && p.cand.m15.cf) || [])].filter(strongCf);
  const snap = (x, ref) => {
    const c = strong.filter(g => Math.abs(g.p - x.p) <= snapD && (d > 0 ? g.p <= ref - gap : g.p >= ref + gap)).sort((a, b) => cfRank(b) - cfRank(a))[0];
    return c ? { p: c.p, why: `EGYEZÉS ${c.n} (${c.codes.join("·")})` } : x;
  };
  const pool = p.levels.filter(x => d > 0 ? x.p < p.entry.p : x.p > p.entry.p).sort((a, b) => d * (b.p - a.p));
  const build = entry => {
    const dca = [];
    let ref = entry.p;
    for (const x of pool) { if (dca.length === 3) break; if (d > 0 ? x.p <= ref - gap : x.p >= ref + gap) { const y = snap(x, ref); dca.push(y); ref = y.p; } }
    while (dca.length < 3) { const y = snap({ p: ref - d * gap, why: "min. távolság" }, ref); dca.push(y); ref = y.p; }
    return dca;
  };
  const out = [{ entry: p.entry, dca: build(p.entry) }];
  while (out.length < n) { const entry = out[out.length - 1].dca[0]; out.push({ entry, dca: build(entry) }); }
  return out;
}

// célok egy idősíkon a ref-en túl (profit oldalon), a legközelebbitől
function targets(p, tf, d, ref) {
  const c = p.cand && p.cand[tf];
  if (!c) return [];
  const out = [];
  for (const [bot, top] of c.gaps || []) {
    if (d > 0 ? bot <= ref : top >= ref) continue;
    let x = d > 0 ? bot : top, why = `${tf} rés`;
    if (tf === "h1") {                                  // a 15m rés pontosítja az 1h rést
      for (const [b2, t2] of (p.cand.m15 && p.cand.m15.gaps) || []) if (t2 >= bot && b2 <= top) {
        const y = d > 0 ? b2 : t2;
        if (y >= bot && y <= top && (d > 0 ? y > ref && y < x : y < ref && y > x)) { x = y; why = "1h rés (15m pontosítva)"; }
      }
    }
    out.push({ p: x, why });
  }
  for (const x of c.crt || []) if (d > 0 ? x > ref : x < ref) out.push({ p: x, why: `CRT ${tf}` });
  for (const g of c.cf || []) if (d > 0 ? g.p > ref : g.p < ref) out.push({ p: g.p, why: `EGYEZÉS ${g.n} (${g.codes.join("·")})`, cf: cfRank(g) });
  if (tf === "d1") {
    // swing-célok: a minták mért távja (4h), a VPOC/GP/POI/1D-vonal; ha a közelében (1,5%) rés van, arra igazítva –
    // elsősorban az iránnyal ellentétes résre (longnál a fenti medve-rés), különben bármelyik jelentős résre
    const src = [...((p.cand.h4 && p.cand.h4.pat) || []).filter(x => x.dir === d).map(x => ({ p: x.target, why: "minta: " + x.name })), ...(p.cand.sw || [])];
    const gaps = ["d1", "h4", "h1"].flatMap(k => ((p.cand[k] && p.cand[k].gaps) || []).map(g => ({ bot: g[0], top: g[1], bull: g[2], tf: k })));
    for (const x of src) {
      if (!(d > 0 ? x.p > ref : x.p < ref)) continue;
      const near = gaps.filter(g => Math.abs((d > 0 ? g.bot : g.top) - x.p) <= x.p * 0.015)
        .sort((a, b) => ((d > 0 ? a.bull : !a.bull) - (d > 0 ? b.bull : !b.bull)) || Math.abs((d > 0 ? a.bot : a.top) - x.p) - Math.abs((d > 0 ? b.bot : b.top) - x.p))[0];
      out.push(near ? { p: d > 0 ? near.bot : near.top, why: `${x.why} → ${near.tf} rés`, swing: true } : { ...x, swing: true });
    }
  }
  if (tf === "m15") for (const x of p.levels) if (/^(TLO|TNY|NYAM|TPM|TDO|TAO|TWO)$|^Milana/.test(x.why || "") && (d > 0 ? x.p > ref : x.p < ref)) out.push(x);
  return out.sort((a, b) => d * (a.p - b.p));
}
// egyezésvonal ereje: a 4h és a LIQ tényező különösen erős (fordulópont), utána a tényezők száma
function cfRank(g) { return g.n + (g.codes.includes("4h") ? 3 : 0) + (g.codes.includes("LIQ") ? 3 : 0); }
export function strongCf(g) { return g.n >= 5 && (g.codes.includes("4h") || g.codes.includes("LIQ")); }
function nearest(p, tf, d, from, step) {
  const all = targets(p, tf, d, from);
  if (tf === "d1") { const sw = all.find(x => x.swing); if (sw) return sw; }
  // a legközelebbi cél környékén (≈ 1 ATR) az egyezésvonal nyer (a legerősebb), és a TP 2 tickkel a vonal elé kerül
  const win = Math.max(p.atr || 0, Math.abs(from) * 0.004);
  let t = all[0];
  if (t) {
    const cf = all.filter(x => x.cf && d * (x.p - all[0].p) <= win).sort((a, b) => b.cf - a.cf)[0];
    if (cf) t = { p: cf.p - d * 2 * (p.tick || 0), why: cf.why + " (2 tickkel előtte)" };
  }
  // TP1: ha a minimális távolságon túl van közelebbi vastag egyezésvonal (n ≥ 5, a mai tervből), az ár ott zár
  if (tf === "m15") {
    const lines = p.cfNow || ["m15", "h1", "h4"].flatMap(k => (p.cand && p.cand[k] && p.cand[k].cf) || []).filter(g => g.n >= 5);
    const c = lines.filter(g => d * (g.p - d * 2 * (p.tick || 0) - from) >= 0).sort((a, b) => d * (a.p - b.p))[0];
    if (c && (!t || d * (c.p - d * 2 * (p.tick || 0) - t.p) < 0)) t = { p: c.p - d * 2 * (p.tick || 0), why: `EGYEZÉS ${c.n} (${(c.codes || []).join("·")}) – legközelebbi vastag vonal (2 tickkel előtte)` };
  }
  const l = p.levels.filter(x => d > 0 ? x.p > from : x.p < from).sort((a, b) => d * (a.p - b.p))[0];
  // ha az idősík célja nagyon messze van (> 5%), a közelebbi stratégiai szint a tartalék
  if (t && !(l && d * (t.p - from) > Math.abs(from) * 0.05 && d * (l.p - from) < d * (t.p - from))) return t;
  return l ? { p: l.p, why: l.why + " (tartalék)" } : { p: from + d * step, why: "nincs szint" };
}
// TP1 (15m), TP2 (1h, ≥ minTp2 az átlagártól), TP3 (4h), swing cél (1D)
export function tpSet(p, avg, chain, minTp2) {
  const d = p.dir, g = p.tpGap || Math.abs(avg) * 0.002, step = Math.max(g * 4, Math.abs(avg) * 0.01), m1 = Math.max(g, minTp2 / 2);   // TP1 legalább 1 $ (HYPE)
  const f1 = chain != null ? (d > 0 ? Math.max(avg + m1, chain + g) : Math.min(avg - m1, chain - g)) : avg + d * m1;
  const t1 = nearest(p, "m15", d, f1, step);
  const t2 = nearest(p, "h1", d, d > 0 ? Math.max(t1.p + m1, avg + minTp2) : Math.min(t1.p - m1, avg - minTp2), step);   // TP2 a TP1-től is legalább 1 $
  const sp = Math.max(g, minTp2 / 2);                 // a további TP-k is legalább fél „TP2-távolságra” egymástól
  const t3 = nearest(p, "h4", d, t2.p + d * sp, step);
  // v2.8: a swing-cél a jelöltek (minta, 4h VPOC, 10/10 GP, POI, 1D vastag vonal) közül a legközelebbi, amelyik az átlagártól
  // legalább 10 $-ra (HYPE; máshol 5 × a min. TP2-táv) és a TP3 után van; ha nincs ilyen, átlagár ± 10 $ (a rajzolt nyíl nem swing-cél)
  const swMin = 5 * minTp2, f4 = d > 0 ? Math.max(t3.p + sp, avg + swMin) : Math.min(t3.p - sp, avg - swMin);
  const sw = targets(p, "d1", d, f4).find(x => x.swing && d * (x.p - f4) >= 0);
  const t4 = sw || { p: f4, why: f4 === avg + d * swMin ? `${+swMin.toFixed(2)} $ ármozgás az átlagártól` : `legalább ${+swMin.toFixed(2)} $, a TP3 után`, swing: true };
  return [t1, t2, t3, t4];
}

// egységnyi (1/1/2/4) rács kockázata dollárban, egységenként: az entrytől `swan` dolláros esés (long, legfeljebb 0-ig)
// vagy emelkedés (short), mind a 4 láb kitelve
export function riskPerUnit(d, legs, swan = 70) {
  const lo = Math.max(0, legs[0].p - swan), hi = legs[0].p + swan;
  let r = 0;
  legs.forEach((l, i) => { r += UNITS[i] * (d > 0 ? l.p - lo : hi - l.p); });
  return r;
}
export function unitFor(eq, d, legs, swan = 70) { return Math.floor(eq / 1.1 / riskPerUnit(d, legs, swan) * 10) / 10; }

// 15m jelzések gyertyánként: RSI(14), EMA 50/100/200, fordulóminták (a záráshoz: bear = a long zárását segíti)
function signals(bars) {
  const n = bars.length, rsi = new Float64Array(n), ema = [50, 100, 200].map(() => new Float64Array(n)), J = new Float64Array(n);
  let K = 50, Dk = 50;
  let g = 0, l = 0;
  for (let i = 0; i < n; i++) {
    const ch = i ? bars[i].c - bars[i - 1].c : 0, up = Math.max(ch, 0), dn = Math.max(-ch, 0);
    if (i <= 14) { g += up / 14; l += dn / 14; } else { g = (g * 13 + up) / 14; l = (l * 13 + dn) / 14; }
    rsi[i] = i < 14 ? 50 : l === 0 ? 100 : 100 - 100 / (1 + g / l);
    [50, 100, 200].forEach((len, k) => { const a = 2 / (len + 1); ema[k][i] = i ? ema[k][i - 1] + a * (bars[i].c - ema[k][i - 1]) : bars[i].c; });
    let hh = -Infinity, ll = Infinity; for (let k = Math.max(0, i - 8); k <= i; k++) { hh = Math.max(hh, bars[k].h); ll = Math.min(ll, bars[k].l); }
    const rsv = hh > ll ? (bars[i].c - ll) / (hh - ll) * 100 : 50; K = (2 * K + rsv) / 3; Dk = (2 * Dk + K) / 3; J[i] = 3 * K - 2 * Dk;
  }
  const body = b => Math.abs(b.c - b.o), rng = b => b.h - b.l || 1e-9, up = b => b.c > b.o;
  const top = b => Math.max(b.o, b.c), bot = b => Math.min(b.o, b.c);
  const pat = new Array(n);
  for (let i = 2; i < n; i++) {
    const c = bars[i], p = bars[i - 1], q = bars[i - 2], out = { bear: [], bull: [] };
    let hi = -Infinity, lo = Infinity; for (let k = Math.max(0, i - 9); k <= i; k++) { hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); }
    const ab = body(p) <= rng(p) * 0.1;
    // abandoned baby: doji, amely testtel elszakad mindkét szomszédjától
    if (up(q) && ab && bot(p) > top(q) && !up(c) && top(c) < bot(p)) out.bear.push("abandoned baby");
    if (!up(q) && ab && top(p) < bot(q) && up(c) && bot(c) > top(p)) out.bull.push("abandoned baby");
    if (up(q) && body(p) <= body(q) * 0.3 && !up(c) && c.c < (q.o + q.c) / 2) out.bear.push("esti csillag");
    if (!up(q) && body(p) <= body(q) * 0.3 && up(c) && c.c > (q.o + q.c) / 2) out.bull.push("hajnalcsillag");
    const loW = bot(c) - c.l, upW = c.h - top(c);
    if (c.h >= hi && loW >= 2 * body(c) && upW <= body(c) * 0.5 && body(c) > 0) out.bear.push("akasztott ember");
    if (c.l <= lo && loW >= 2 * body(c) && upW <= body(c) * 0.5 && body(c) > 0) out.bull.push("kalapács");
    if (c.h >= hi && upW >= 2 * body(c) && loW <= body(c) * 0.5 && body(c) > 0) out.bear.push("hullócsillag");
    if ([q, p, c].every(b => !up(b)) && c.c < p.c && p.c < q.c) out.bear.push("három varjú");
    if ([q, p, c].every(up) && c.c > p.c && p.c > q.c) out.bull.push("három katona");
    if (!up(c) && up(p) && c.o >= p.c && c.c <= p.o && body(c) > body(p)) out.bear.push("medvés bekebelezés");
    if (up(c) && !up(p) && c.o <= p.c && c.c >= p.o && body(c) > body(p)) out.bull.push("bikás bekebelezés");
    if (body(c) <= rng(c) * 0.1 && c.h >= hi) out.bear.push("doji a csúcson");
    if (body(c) <= rng(c) * 0.1 && c.l <= lo) out.bull.push("doji az alján");
    pat[i] = out;
  }
  return { rsi, ema, pat, J };
}

// days: [{T, long, short, L?, rev?}] időrendben; bars: 15m gyertyák; cfg: {bal: {Fő: 17000…}, lo, hi, sized, minTp2, gap}
export function simulate(days, bars, cfg, now) {
  const trades = [], events = [], sig = signals(bars), V = cfg.v || {}, NOSW = V.noSwing ?? cfg.noSwing, BEP = cfg.bePlus;
  // pozitív stop: v3.3-tól a díjakat (2 × piaci), a csúszást és BEP $ nyereséget is fedez; előtte nullszaldó
  const posStop = (t, d) => BEP != null ? t.avg + d * (t.avg * 2 * TAKER + 4 * (cfg.tick || 0.001) + BEP) : t.avg * (1 + d * (MAKER + TAKER));      // V: kísérleti változatok (alapból mind ki)
  // kísérlet (V.fixTp): fix céltáv az átlagártól (pl. 7 $), egyben zár; V.beAt: ennyi $ nyereségnél pozitív stop
  const TS = (p, avg, chain, m) => V.fixTp ? [0, 1, 2, 3].map(() => ({ p: avg + p.dir * V.fixTp, why: `fix ${V.fixTp} $ cél` })) : tpSet(p, avg, chain, m);
  const ACCS = V.gridAccs ? ACC_NAMES.slice(0, V.gridAccs) : ACC_NAMES, dead = new Set();   // dead: likvidált számlák (V.gridLiq)   // a rács számlái (kísérlet: kevesebb, ha más típus kap saját számlát)
  const RESCUE = 0.0006;                                                   // mentőöv: átlagár + díjak (≈ nullszaldó, minimális haszon)
  const rsiSig = (i, d, r, j) => d > 0 ? sig.rsi[i] < r && sig.J[i] < j : sig.rsi[i] > 100 - r && sig.J[i] > 100 - j;
  let id = 0;
  const byDir = { 1: [], [-1]: [] };                  // nyitott (vár / aktív / részben / védett) kereskedések irányonként
  const isOpen = t => t.state === "aktív" || t.state === "részben" || t.state === "védett";
  // limit csak akkor teljesül, ha az ár legalább 1 tickkel átüti (érintés nem elég); piaci zárásnál 2 tick csúszás
  const tk = cfg.tick || 0, SLIP = 2 * tk;
  const touch = (b, d, x) => d > 0 ? b.l <= x - tk : b.h >= x + tk, reach = (b, d, x) => d > 0 ? b.h >= x + tk : b.l <= x - tk;
  // számlánkénti realizált eredmény (a méretezés az aktuális egyenlegből számol) és a vészfék
  const accR = {}, curve = [], halts = [];
  const START = ACC_NAMES.reduce((s, a) => s + (cfg.bal ? cfg.bal[a] || 0 : 0), 0) + (cfg.extStart || 0);
  let halted = false;
  const ev = e => { events.push(e); accR[e.acc] = (accR[e.acc] || 0) + e.pnl; };

  const fill = (t, k, b) => {
    const l = t.legs[k], first = t.exits.length && !t.remDca;
    let q = l.units * t.unit;
    if (t.exits.length) {                                // részben zárt kereskedés DCA-ja: a maradékhoz igazítva
      const m = cfg.remMode || "a";
      q = first ? (m === "a" ? Math.max(0, 2 * t.unit - t.open) : m === "b" ? Math.max(0, t.unit - t.open) : t.open) : t.open;
      if (first) t.remDca = true;
      if (q <= 0) q = t.open;
    }
    t.qty += q; t.open += q; t.cost += q * l.p; t.avg = t.cost / t.qty; t.filled = k + 1; t.lastFill = b.t;
    const fee = q * l.p * MAKER;
    t.fees += fee; t.fills.push({ t: b.t, p: l.p, qty: q, why: k ? "DCA" + k : "entry", fee });
    ev({ t: b.t, acc: t.acc, pnl: -fee, trade: t.id, why: (t.dir > 0 ? "long " : "short ") + (k ? "DCA" + k : "entry") + " díj" });
    if (t.state === "vár") t.state = "aktív";
  };
  const exit = (t, qty, px, time, why, fee) => {
    if (fee === TAKER) px -= t.dir * SLIP;
    const q = Math.min(t.open, qty), f = q * px * fee, pnl = t.dir * (px - t.avg) * q;
    t.open -= q; t.fees += f; t.realized += pnl;
    t.exits.push({ t: time, p: px, qty: q, why, pnl, fee: f });
    ev({ t: time, acc: t.acc, pnl: pnl - f, trade: t.id, why: (t.dir > 0 ? "long " : "short ") + why });
    if (t.open <= 1e-9) { t.open = 0; t.state = "lezárva"; t.closeT = time; }
  };

  // szerepek és TP-k az aktív (még semmit nem zárt) kereskedésekre
  const rank = d => {
    // az oldal összes nyitott kereskedése az entry szerint: elöl az árhoz legközelebbi (longnál a legmagasabb entry)
    const all = byDir[d].filter(isOpen).sort((a, b) => d * (b.legs[0].p - a.legs[0].p)), n = all.length;
    const list = all.filter(t => t.state === "aktív" && !t.lock);
    let prev = null;
    list.forEach(t => {
      const k = all.indexOf(t);
      t.role = NOSW ? (k === 0 || n === 1 ? "full" : "split") : n === 1 || k === n - 1 ? "swing" : k === 0 ? "full" : "split";   // v3.2: nincs swing
      // v2.9: a lánc (TP1 az előző TP1-e után) csak akkor köt, ha az előző TP1-e nincs messze ettől a kereskedéstől – egy messze
      // beragadt kereskedés nem tolhatja el a többiek kiszállását
      const own = TS(t.plan, t.avg, null, cfg.minTp2(t.avg, t.plan)), cap = CHAIN_CAP * (t.plan.gap || 3);
      t.tps = prev && d * (prev.tps[0].p - own[0].p) <= cap ? TS(t.plan, t.avg, prev.tps[0].p, cfg.minTp2(t.avg, t.plan)) : own; t.shares = SHARES[t.role];
      prev = t;
    });
    // a részben zárt, árhoz legközelebbi kereskedés (ha több fut): a maradék az átlagárából újraszámolt TP1-nél egyben zár
    const near = all[0];
    if (n >= 2 && near && near.exits.length && near.role !== "full" && near.stop == null) {
      near.role = "full"; near.tps = TS(near.plan, near.avg, null, cfg.minTp2(near.avg, near.plan)); near.tpHit = []; near.shares = SHARES.full;
    }
    for (const t of byDir[d]) if (t.lock && t.state === "aktív") t.tps = TS(t.plan, t.avg, null, cfg.minTp2(t.avg, t.plan));
    for (const t of byDir[d]) if (t.state === "vár") { t.tps = TS(t.plan, t.legs[0].p, null, cfg.minTp2(t.legs[0].p, t.plan)); t.shares = SHARES.split; }
  };

  // új megbízások a nap tervéből a szabad számlákra
  // Számlánként és irányonként 2 kereskedés lehet: egy cross (1. kör: Fő → Al1 → … → Al5) és egy izo (2. kör: ha az Al5
  // cross-a beindult, a létra folytatódik – Fő izo az Al5 belépője utáni szinten, majd Al1 … Al5 izo), mind 3 DCA-val.
  const curPlan = { 1: null, [-1]: null }, curBeyond = { 1: null, [-1]: null };
  // a futó swing-maradékot (TP1/TP2 után) tartó számla nem kap új rács-kereskedést – így nem keveredik a logika
  const swingAccs = () => [1, -1].flatMap(d => byDir[d].filter(t => isOpen(t) && t.role === "swing" && t.exits.length > 0).map(t => t.acc));
  // a lánc vége: a legtávolabbi futó vagy várakozó cross belépő (az újonnan beálló számla ezen túl kap helyet)
  const chainEnd = d => { const xs = byDir[d].filter(t => t.kind !== "izo" && (t.state === "vár" || isOpen(t))).map(t => t.legs[0].p); return xs.length ? (d > 0 ? Math.min(...xs) : Math.max(...xs)) : null; };
  const mkTrade = (p, T, dayT, revised, acc, legs, kind, eq) => {
    const d = p.dir, unit = cfg.sized ? unitFor(eq, d, legs, cfg.swan || 70) : 1;
    const t = { id: ++id, dir: d, acc, day: dayT, from: T, plan: p, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0,
      state: "vár", role: null, tps: null, shares: SHARES.split, tpHit: [], stop: null, stopT: null, lock: false, lastFill: -1,
      fills: [], exits: [], fees: 0, realized: 0, closeT: null, revised: !!revised, kind };
    if (kind === "izo") {
      // izolált margin: a 10× kezdő margin, de legalább a 20 $-os mozgás vesztesége a belépőtől, mind a 4 láb kitelve
      const worst = legs[0].p - d * 20, notional = legs.reduce((a, l) => a + l.units * l.p, 0) * unit;
      t.iso = true; t.window = "izo"; t.margin = Math.max(notional / 10, legs.reduce((a, l) => a + l.units * unit * d * (l.p - worst), 0)) * 1.05;
    }
    trades.push(t); byDir[d].push(t);
    return t;
  };
  const placeIzo = (d, T) => {
    const p = curPlan[d];
    if (halted || !p || V.noIzo) return;
    const al5 = byDir[d].find(t => t.kind !== "izo" && t.acc === ACCS[ACCS.length - 1] && isOpen(t));
    if (!al5) return;
    const busy = new Set([...byDir[d].filter(t => t.kind === "izo").map(t => t.acc), ...swingAccs()]), gap = p.gap || 3;
    const free = ACCS.filter(a => !busy.has(a) && !dead.has(a));
    if (!free.length) return;
    // a létra folytatása: az Al5 belépője utáni szint (az Al5 DCA1-e), onnan mindig az előző DCA1-e
    const ladder = positions({ ...p, entry: { p: al5.legs[1].p, why: "izo: az utolsó cross belépője utáni szint" } }, ACCS.length);
    const taken = byDir[d].filter(t => t.kind === "izo").map(t => t.legs[0].p);
    ladder.forEach((pos, k) => {
      const acc = ACCS[k];
      if (busy.has(acc) || taken.some(x => Math.abs(x - pos.entry.p) < gap / 2)) return;
      const legs = [pos.entry, ...pos.dca].map((l, i) => ({ p: l.p, why: l.why, units: UNITS[i] }));
      const t = mkTrade(p, T, p.T || al5.day, false, acc, legs, "izo", (cfg.bal[acc] || 17000) + (accR[acc] || 0));
      // a mérete ugyanakkora, mint a számla cross kereskedéséé (ha van)
      const cr = byDir[d].find(x => x.kind !== "izo" && x.acc === acc) || al5;
      if (cfg.sized && cr) { t.unit = cr.unit; const worst = legs[0].p - d * 20; t.margin = Math.max(legs.reduce((a, l) => a + l.units * l.p, 0) * t.unit / 10, legs.reduce((a, l) => a + l.units * t.unit * d * (l.p - worst), 0)) * 1.05; }
    });
    rank(d);
  };
  const place = (p, T, dayT, revised, beyond = null) => {
    if (halted) return;
    const d = p.dir, gap = p.gap || 3, open = byDir[d].filter(t => isOpen(t) && t.kind !== "izo");
    curPlan[d] = { ...p, T: dayT };
    const busy = new Set([...byDir[d].filter(t => t.kind !== "izo").map(t => t.acc), ...swingAccs()]);
    const free = ACCS.filter(a => !busy.has(a) && !dead.has(a));
    const occupied = x => open.some(t => Math.abs(t.legs[0].p - x) < gap);
    if (V.ladder) {
      // T2: a DCA is számlánként fut – a szintek sorban: 1. kör az entryk (Fő, Al1, …), 2. kör a DCA1-ek, 3. a DCA2-k, 4. a DCA3-ak
      const lv = positions(p, 40).map(x => x.entry).filter(x => !occupied(x.p) && (beyond == null || d * (beyond - x.p) >= gap));
      const m = free.length;
      if (m && lv.length >= 4 * m) free.slice().forEach((acc, k) => {
        const legs = [0, 1, 2, 3].map(j => ({ p: lv[k + j * m].p, why: j ? `DCA${j} (${j + 1}. kör)` : lv[k].why, units: UNITS[j] }));
        mkTrade(p, T, dayT, revised, acc, legs, "cross", (cfg.bal[acc] || 17000) + (accR[acc] || 0)); free.shift();
      });
    } else
    for (const pos of positions(p)) {
      if (!free.length) break;
      if (occupied(pos.entry.p)) continue;
      if (beyond != null && d * (beyond - pos.entry.p) < gap) continue;          // 6 $-os szabály: csak a futó láncszemen túl
      const legs = [pos.entry, ...pos.dca].map((l, i) => ({ p: l.p, why: l.why, units: UNITS[i] }));
      const acc = free.shift();
      mkTrade(p, T, dayT, revised, acc, legs, "cross", (cfg.bal[acc] || 17000) + (accR[acc] || 0));
    }
    rank(d);
    placeIzo(d, T);
  };

  // napváltás: a megbízások törlése, a nyitott kereskedések kezelése
  const rollover = (day, price, T) => {
    // a mai terv vastag egyezésvonalai: a futó (korábbi napi) kereskedések TP1-e is ezekhez igazodik
    const nowLines = [day.long, day.short].flatMap(p => p && p.cand ? ["m15", "h1", "h4"].flatMap(k => (p.cand[k] && p.cand[k].cf) || []) : []).filter(g => g.n >= 5);
    for (const p of [day.long, day.short]) if (p) p.cfNow = nowLines;
    for (const d of [1, -1]) for (const t of byDir[d]) t.plan = { ...t.plan, cfNow: nowLines };
    for (const d of [1, -1]) {
      const p = d > 0 ? day.long : day.short;
      for (const t of byDir[d]) if (t.state === "vár") { t.state = "lejárt"; t.closeT = T; }
      byDir[d] = byDir[d].filter(t => t.state !== "lejárt");
      const open = byDir[d].filter(isOpen);
      let beyond = null;
      if (open.length && p) {
        const far = open.slice().sort((a, b) => d * (a.legs[0].p - b.legs[0].p))[0];   // a legtávolabbi entry = swing
        const prof = open.filter(t => t !== far && t.role !== "swing" && d * (price - t.avg) > t.avg * (MAKER + TAKER));
        const edge = p.entry.p, better = prof.filter(t => d > 0 ? t.avg < edge : t.avg > edge);
        for (const t of prof) if (!better.includes(t)) exit(t, t.open, price, T, "napváltás (Ázsia vége)", TAKER);
        better.sort((a, b) => d * (b.avg - a.avg));
        better.forEach((t, k) => {
          if (k === 0) { t.plan = p; t.tps = TS(p, t.avg, null, cfg.minTp2(t.avg, t.plan)); t.role = "full"; t.shares = SHARES.full; t.tpHit = []; t.lock = true; }
          else if (t.stop == null) { t.stop = posStop(t, d); t.stopT = T; t.state = "védett"; }
        });
      }
      byDir[d] = byDir[d].filter(isOpen);
      // 6 $-os szabály: ha az ár legalább 6 $-ra van a legtávolabbi futó entrytől, új rács-entry csak azon túl
      const far = byDir[d].slice().sort((a, b) => d * (a.legs[0].p - b.legs[0].p))[0];
      if (far && p && d * (price - far.legs[0].p) >= (cfg.six ?? (p.gap || 3) * 2)) beyond = far.legs[0].p;
      curBeyond[d] = beyond;
      if (p) place(p, T, day.T, false, beyond);
    }
  };

  // zárási jelzések egy gyertyán (a kereskedés irányával szemben): abandoned baby egymagában, a többiből legalább kettő
  const exitSignal = (t, b, i, d) => {
    const pt = sig.pat[i] || { bear: [], bull: [] }, pats = d > 0 ? pt.bear : pt.bull, got = [];
    if (pats.includes("abandoned baby")) return "abandoned baby";
    if (d > 0 ? sig.rsi[i] >= 70 : sig.rsi[i] <= 30) got.push(`RSI ${Math.round(sig.rsi[i])}`);
    const p = t.plan, tol = b.c * 0.001, inBar = x => x >= b.l - tol && x <= b.h + tol && d * (x - t.avg) > 0;
    const cfs = ["m15", "h1", "h4"].flatMap(k => (p.cand && p.cand[k] && p.cand[k].cf) || []).filter(g => g.n >= 6 || strongCf(g));   // vastag vonal
    if (cfs.some(g => inBar(g.p))) got.push("vastag egyezésvonal");
    if (p.levels.some(x => /^(TLO|TNY|NYAM|TPM|TDO|TAO|TWO)$|^Milana/.test(x.why || "") && inBar(x.p))) got.push("Milana-szint");
    if (sig.ema.some(e => inBar(e[i]))) got.push("EMA");
    if (pats.length) got.push(pats[0]);
    return got.length >= 2 ? got.join(" + ") : null;
  };

  let di = 0, pendingRev = null, lastPrice = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    while (di < days.length && b.t >= days[di].T) {
      const day = days[di++];
      rollover(day, lastPrice ?? b.o, day.T);
      pendingRev = day.L && (day.long && day.long.revised || day.short && day.short.revised) ? day : null;
    }
    if (pendingRev && b.t >= pendingRev.L) {           // London utáni frissítés: a meg nem nyílt megbízások cseréje
      for (const d of [1, -1]) {
        const p = d > 0 ? pendingRev.long : pendingRev.short;
        if (!p || !p.revised) continue;
        const waiting = byDir[d].filter(t => t.state === "vár" && t.day === pendingRev.T);
        if (waiting.length !== byDir[d].filter(t => t.day === pendingRev.T).length) continue;   // már indult → marad
        for (const t of waiting) { t.state = "lejárt"; t.closeT = b.t; }
        byDir[d] = byDir[d].filter(t => t.state !== "lejárt");
        place(p, pendingRev.L, pendingRev.T, true);
      }
      pendingRev = null;
    }
    for (const d of [1, -1]) {
      let ch = false;
      for (const t of byDir[d]) {
        if (t.state !== "vár" && t.state !== "aktív" && t.state !== "részben") continue;
        if (t.stop != null) continue;                    // pozitív stoppal védett kereskedés nem DCA-z
        // szűrő: új belépő nem teljesül, amíg friss volumendivergencia tiltja (RSI/KDJ felülírja) – a DCA-kat nem érinti
        if (t.state === "vár" && halted) continue;          // vészfék: új belépő nem teljesül
        if (t.state === "vár" && V.trend && cfg.trend && cfg.trend(b.t) === -d) continue;   // trendszűrő: trend ellen nincs új belépő
        if (t.state === "vár" && cfg.filter && touch(b, d, t.legs[0].p)) {
          const lines = ["m15", "h1", "h4"].flatMap(k => (t.plan.cand && t.plan.cand[k] && t.plan.cand[k].cf) || []).filter(g => g.n >= 5);
          const f = cfg.filter.check(b.t, d, lines);
          if (f) { if (!t.fNote) t.fNote = { t: b.t, why: f.why }; continue; }
        }
        if (V.dcaOnlySig && t.filled >= 1 && t.state !== "vár") {
          // T4b: DCA csak RSI-KDJ jelre (szint nélkül): jelepizódonként egy, legalább V.dcaMin $-ral az előző teljesülésen túl
          const on = rsiSig(i, d, V.dcaR ?? 30, V.dcaJ ?? 10), prev = t.fills[t.fills.length - 1].p;
          if (!on) t.sigEp = false;
          else if (!t.sigEp && t.filled < 4 && t.lastFill !== b.t && d * (prev - b.c) >= (V.dcaMin ?? 1)) {
            t.sigEp = true; t.legs[t.filled] = { ...t.legs[t.filled], p: b.c, why: "DCA RSI-KDJ jelre" }; fill(t, t.filled, b); ch = true;
          }
        } else if (V.dcaSig && t.filled >= 1) {
          // T4: a DCA a szinten túl, 15m RSI-KDJ jelre teljesül (a gyertya záróárán)
          while (t.filled < 4) {
            const l = t.legs[t.filled];
            if (touch(b, d, l.p)) t.armed = true;
            if (!(t.armed && rsiSig(i, d, 30, 0) && d * (l.p - b.c) >= 0)) break;
            t.legs[t.filled] = { ...l, p: b.c, why: (l.why || "") + " · RSI-KDJ jelre" }; t.armed = false; fill(t, t.filled, b); ch = true;
          }
        } else while (t.filled < 4 && touch(b, d, t.legs[t.filled].p)) { fill(t, t.filled, b); ch = true; }
        // T3: kitelt rács (mind a 4 láb) + RSI-jel, legalább egy rácsköznyire a 4. láb után → egy 5. láb, a nyitott méret duplája
        if (V.dca5 && t.filled === 4 && !t.extra && t.kind !== "izo" && rsiSig(i, d, 30, 15) && d * (t.legs[3].p - b.c) >= (t.plan.gap || 3)) {
          const q = t.open; t.extra = true;
          t.legs.push({ p: b.c, why: "DCA4 (RSI-jel, dupla)", units: q / t.unit });
          t.qty += q; t.open += q; t.cost += q * b.c; t.avg = t.cost / t.qty; t.filled = 5; t.lastFill = b.t;
          const fee = q * b.c * MAKER; t.fees += fee; t.fills.push({ t: b.t, p: b.c, qty: q, why: "DCA4 (RSI-jel)", fee });
          ev({ t: b.t, acc: t.acc, pnl: -fee, trade: t.id, why: (t.dir > 0 ? "long " : "short ") + "DCA4 díj" }); ch = true;
        }
      }
      if (ch && byDir[d].some(t => t.kind !== "izo" && t.acc === ACCS[ACCS.length - 1] && t.lastFill === b.t && t.filled === 1)) placeIzo(d, b.t);   // az Al5 cross beindult → izo kör
      if (ch) {
        for (const t of byDir[d]) if (t.lastFill === b.t && t.exits.length && t.stop == null) {   // maradék + DCA: új átlagár, új TP-k
          t.tps = TS(t.plan, t.avg, null, cfg.minTp2(t.avg, t.plan)); t.tpHit = []; t.shares = SHARES[t.role === "full" ? "full" : t.role || "split"];
        }
        rank(d);
      }
      let re = false;
      for (const t of byDir[d]) {
        if (!isOpen(t) || t.lastFill === b.t) continue;
        // TP az átlagárhoz legközelebbi egyezésvonalon / tervszinten (DCA után): egyben zár
        if (V.tpNear && t.filled >= 2) {
          if (t.tpnFor !== t.lastFill) {
            const p = t.plan, m = V.tpMin ?? 0.3;
            const xs = [...["m15", "h1", "h4"].flatMap(k => (p.cand && p.cand[k] && p.cand[k].cf) || []).map(g => g.p), ...(p.cfNow || []).map(g => g.p), ...(p.levels || []).map(x => x.p)];
            const c = xs.filter(x => d * (x - t.avg) >= m).sort((a, b2) => d * (a - b2))[0];
            t.tpn = c ?? null; t.tpnFor = t.lastFill;
          }
          if (t.tpn != null && reach(b, d, t.tpn)) { exit(t, t.open, t.tpn, b.t, "TP: az átlagárhoz legközelebbi szint", MAKER); re = true; continue; }
        }
        // T1 mentőöv: ha mind a 4 láb kitelt, az első lehetőségnél egyben zár, minimális haszonnal
        // vészkijárat (kísérlet): ha a kereskedés nem realizált vesztesége a számla V.hardStop-hányadát meghaladja, piacon zár
        if (V.hardStop && t.dir * (b.c - t.avg) * t.open < -V.hardStop * (cfg.bal[t.acc] || 17000)) { exit(t, t.open, b.c, b.t, `vészkijárat (−${Math.round(V.hardStop * 100)} % a számlán)`, TAKER); re = true; continue; }
        if (V.rescue && t.filled >= 4) { const px = t.avg * (1 + d * RESCUE); if (reach(b, d, px)) { exit(t, t.open, px, b.t, "mentőöv (minden láb kitelt)", MAKER); re = true; continue; } }
        if (V.fixTp) t.shares = SHARES.full;
        for (let k = 0; k < 4; k++) {
          if (V.swingKO && k === 3 && t.role === "swing") continue;       // T5: a swing-maradéknak nincs célja – ellentétes össz-TP üti ki
          if (!t.shares[k] || t.tpHit.includes(k) || !t.tps || !reach(b, d, t.tps[k].p)) continue;
          // a TP-k sorrendben teljesülnek
          if (t.shares.slice(0, k).some((s, j) => s && !t.tpHit.includes(j))) break;
          t.tpHit.push(k); re = true;
          const lastTp = !t.shares.slice(k + 1).some(x => x);
          exit(t, lastTp ? t.open : t.qty * t.shares[k], t.tps[k].p, b.t, "TP" + (k + 1), MAKER);
          if (t.state === "lezárva") break;
          if ((t.role !== "swing" || V.swingKO) && t.stop == null) { t.stop = posStop(t, d); t.stopT = b.t; t.state = "részben"; }
          else if (t.state === "aktív") t.state = "részben";
          // T5: ha egy kereskedés a teljes TP-jével zárt, a szemközti swing-maradékok (pozitív stoppal) piacon zárnak
          if (V.swingKO && t.state === "lezárva") for (const s of byDir[-d]) if (isOpen(s) && s.role === "swing" && s.exits.length && s.stop != null && -d * (b.c - s.avg) > 0) exit(s, s.open, b.c, b.t, "kiütve (szemközti össz-TP)", TAKER);
        }
        // jelzésre zárás a gyertya záróárán: a soron következő TP-részlet
        if (isOpen(t) && t.tps && !V.noSigClose && d * (b.c - t.avg) >= cfg.minTp2(t.avg, t.plan) / 2) {
          const k = [0, 1, 2].find(j => t.shares[j] && !t.tpHit.includes(j));   // a swing-cél (15%) nem zár jelzésre, fut a célig
          const half = k != null && d * (b.c - t.avg) >= 0.5 * d * (t.tps[k].p - t.avg);   // csak ha már félúton van a TP felé
          const why = k == null || !half ? null : exitSignal(t, b, i, d);
          if (why) {
            t.tpHit.push(k); re = true;
            const lastTp = !t.shares.slice(k + 1).some(x => x);
            exit(t, lastTp ? t.open : t.qty * t.shares[k], b.c, b.t, `TP${k + 1} jelzésre (${why})`, TAKER);
            if (isOpen(t) && t.role !== "swing" && t.stop == null) { t.stop = posStop(t, d); t.stopT = b.t; t.state = "részben"; }
            else if (t.state === "aktív") t.state = "részben";
          }
        }
        // pozitív (nullszintű) stop: ha a nem-swing kereskedés legalább 1 $ (fél TP2-táv) nyereségbe ért, nem fordulhat vissza veszteségbe
        if (isOpen(t) && (t.role !== "swing" || V.fixTp) && t.stop == null && d * ((d > 0 ? b.h : b.l) - t.avg) >= (V.beAt ?? cfg.minTp2(t.avg, t.plan) / 2)) {
          t.stop = posStop(t, d); t.stopT = b.t;
        }
        if (isOpen(t) && t.stop != null && b.t > t.stopT && touch(b, d, t.stop)) { exit(t, t.open, t.stop, b.t, "pozitív stop", TAKER); re = true; }
      }
      const before = byDir[d].filter(t => t.kind !== "izo").length;
      byDir[d] = byDir[d].filter(t => t.state === "vár" || isOpen(t));
      if (re) rank(d);
      // napközben felszabadult számla: azonnal beáll a lánc végére (nem vár a másnapi tervig)
      const freed = byDir[d].filter(t => t.kind !== "izo").length < before;
      if (freed && curPlan[d]) place(curPlan[d], b.t, curPlan[d].T, false, chainEnd(d));
    }
    // swing-maradékot tartó számla várakozó rács-megbízásai törlődnek, a helyükre a következő szabad számla áll be
    const sw = new Set(swingAccs());
    for (const d of [1, -1]) {
      if (!byDir[d].some(t => t.state === "vár" && sw.has(t.acc))) continue;
      // a várakozó lánc újraépül a megmaradt számlákkal (a sorrend a következő szabad számlától folytatódik)
      for (const t of byDir[d]) if (t.state === "vár" && t.kind !== "izo") { t.state = "lejárt"; t.closeT = b.t; }
      byDir[d] = byDir[d].filter(t => t.state !== "lejárt");
      if (curPlan[d]) place(curPlan[d], b.t, curPlan[d].T, false, curBeyond[d]);
    }
    lastPrice = b.c;
    // kísérlet: cross margin – ha egy számla tőkéje (kezdő egyenleg + realizált + nem realizált a gyertya legrosszabb árán)
    // elfogy, a tőzsde a számla minden pozícióját likvidálja; a számla ezután nem nyit többet
    if (V.gridLiq) for (const a of ACCS) {
      if (dead.has(a)) continue;
      const open = [...byDir[1], ...byDir[-1]].filter(t => t.acc === a && isOpen(t));
      if (!open.length) continue;
      const eqA = (cfg.bal[a] ?? 17000) + (accR[a] || 0) + open.reduce((x, t) => x + t.dir * ((t.dir > 0 ? b.l : b.h) - t.avg) * t.open, 0);
      if (eqA <= (cfg.bal[a] ?? 17000) * (V.gridMm ?? 0.01)) {
        for (const t of open) exit(t, t.open, t.dir > 0 ? b.l : b.h, b.t, "LIKVIDÁLVA (a számla tőkéje elfogyott)", TAKER);
        for (const d of [1, -1]) for (const t of byDir[d]) if (t.acc === a && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
        dead.add(a);
      }
    }
    // a fiók saját tőkéje a gyertya végén (a másik szimuláció – SB – becsült görbéjével együtt); 20 % esés → vészfék
    let eq = 0; for (const a in accR) eq += accR[a];
    for (const d of [1, -1]) for (const t of byDir[d]) if (isOpen(t)) eq += t.dir * (b.c - t.avg) * t.open;
    curve.push([b.t, eq]);
    const tot = START + eq + (cfg.extEq ? cfg.extEq(b.t) : 0), h = START > 0 && tot < START * (1 - (cfg.halt ?? 0.2));
    if (h !== halted) { halted = h; halts.push({ t: b.t, on: h, eq: tot }); }
  }
  const last = bars.length ? bars[bars.length - 1] : null;
  for (const t of trades) t.unreal = isOpen(t) && last ? t.dir * (last.c - t.avg) * t.open : 0;
  return { trades, events, last, curve, halts };
}
