// Mintafelismerő v2 (a teszt/mintak2.py átültetése az appba; a „Mintakönyv – chartminták felismerése és célárai” szabályai,
// Zsófi kiegészítéseivel). A chart idősíkján, csak lezárt gyertyákon, előretekintés nélkül (megerősített cikcakk-pivotok,
// k = 2 ATR). A medvés minták ugyanez a kód a tükrözött (−ár) sorozaton – minden mintának van inverze.
//  • Dupla/tripla alj (Ádám/Éva alak), fordított fej-váll (ferde nyakvonallal is), csésze füllel, háromszögek, ékek, csatornák,
//    téglalap, táguló formák (megafon, táguló ék), zászló/zászlócska, gyémánt, Turtle Soup, CRT TBS / TWS, Bart Simpson – és az inverzeik.
//  • Belépő: kitörés (zárás a vonalon túl), reteszt (limit a kitört vonal ELŐTT 0,1 ATR-rel), szélről (csatorna/megafon), fül alja.
//  • Cél: a mérési szabály (magasság / rúd / csésze-mélység), a TP mindig a vonal ELŐTT 0,1 ATR-rel (Zsófi: se a belépő, se a
//    zárás nem a pontos vonalon).
//  • Csésze: a fül alja long oldalon a 0,382 / 0,5 / 0,618-as visszahúzódás (mehet a korrekciós Fib-szintig), short oldalon
//    (fordított csésze) csak 0,382 – óvatosan (Zsófi). TP: a fül aljától fel a csésze jobb oldala (a mélység).
//  • Alakuló minták (még nincs kitörés): a vonalak + a mért irány-hajlam (pl. az emelkedő ék nálunk inkább lefelé tör).
//  • Kézifék (a 38-as kiugrás tanulsága): az utolsó lezárt gyertya ≥ 3× medián volumennel ment egy irányba, és nem hagyott rést
//    → ellene ne lépj be.
//  Minden jelzés mellett a 2 éves mérés eredménye (patstats.js); ahol nincs elég eset vagy nincs előny, azt is kiírja.
import { PAT_STATS } from "./patstats.js";

const MIRROR = [["fordított Bart Simpson", "Bart Simpson"], ["fordított fej-váll", "FEJVALL"], ["dupla alj", "dupla tető"], ["tripla alj", "tripla tető"], ["csésze füllel", "fordított csésze"],
  ["kitörés felfelé", "kitörés lefelé"], ["alsó szélről", "felső szélről"], ["bikás zászlócska", "medvés zászlócska"], ["bikás zászló", "medvés zászló"],
  ["emelkedő háromszög", "EH"], ["eső háromszög", "emelkedő háromszög"], ["EH", "eső háromszög"], ["emelkedő ék", "EE"], ["eső ék", "emelkedő ék"], ["EE", "eső ék"],
  ["táguló ék emelkedő", "TEE"], ["táguló ék eső", "táguló ék emelkedő"], ["TEE", "táguló ék eső"],
  ["emelkedő csatorna", "EC"], ["eső csatorna", "emelkedő csatorna"], ["EC", "eső csatorna"], ["fül alja", "fül teteje"], ["FEJVALL", "fej-váll"]];
export const mirrorName = nm => { for (const [a, b] of MIRROR) nm = nm.split(a).join(b); return nm; };
const tfOf = sec => sec <= 900 ? "15m" : sec <= 3600 ? "1h" : sec <= 14400 ? "4h" : "1D";

function wilder(h, l, c, n = 14) {
  const out = new Array(c.length); let a = null;
  for (let i = 0; i < c.length; i++) { const pc = i ? c[i - 1] : c[0], tr = Math.max(h[i] - l[i], Math.abs(h[i] - pc), Math.abs(l[i] - pc)); a = a == null ? tr : a + (tr - a) / n; out[i] = a; }
  return out;
}
function zig(h, l, A, k) {
  const piv = []; let d = 0, ext = h[0], ei = 0, lo = l[0], li = 0;
  for (let i = 0; i < h.length; i++) {
    if (d >= 0) { if (h[i] >= ext) { ext = h[i]; ei = i; } if (ext - l[i] >= k * A[i]) { piv.push(["H", ei, ext, i]); d = -1; ext = l[i]; ei = i; continue; } }
    if (d <= 0) {
      if (d === 0 && l[i] <= lo) { lo = l[i]; li = i; }
      if (d === -1 && l[i] <= ext) { ext = l[i]; ei = i; }
      if (d === -1 && h[i] - ext >= k * A[i]) { piv.push(["L", ei, ext, i]); d = 1; ext = h[i]; ei = i; }
    }
  }
  return piv;
}
function polyfit(xs, ys) { const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; } const s = sxx ? sxy / sxx : 0; return [s, my - s * mx]; }
const median = a => { const s = a.filter(x => isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

// egy (esetleg tükrözött) sorozat bikás logikával; vissza: jelek (tükrözött árakon) + alakuló minták
function detect(o, h, l, c, A) {
  const n = c.length, out = [], forming = [], used = new Set(), piv = zig(h, l, A, 2);
  const add = (name, i, entry, stop, tgt, w, key, kind = "kitörés", extra = {}) => { if (used.has(key) || !(stop < entry && entry < tgt)) return; used.add(key); out.push({ minta: name, i, entry, stop, cel: tgt, w: Math.max(3, w | 0), belepo: kind, ...extra }); };
  const limitFill = (i0, i1, price) => { for (let j = i0 + 1; j < Math.min(n, i1); j++) if (l[j] <= price) return j; return null; };
  // 7) Bart Simpson (Zsófi, 2026-12-10; teszt/bart.py, ugyanez a szabály): hirtelen zuhanás (≤ 6 gyertya, ≥ 2 ATR) → keskeny plató
  //    (≥ 4 gyertya, ≥ 2× a zuhanás hossza, a sávja ≤ 60 % a zuhanásnak) → zárás a plató teteje fölött → cél: a zuhanás kiindulópontja.
  //    Ez a bikás „fordított Bart”; a klasszikus (kilövés → plató → letörés) a tükörből jön.
  for (let i = 30; i < n; i++) {
    const a = A[i - 1]; let h4 = -Infinity; for (let q = i - 4; q < i; q++) h4 = Math.max(h4, h[q]);
    if (!(c[i] > h4 && h4 >= c[i - 1])) continue;
    let ph = -Infinity, pl = Infinity; const mMax = Math.min(80, i - 8);
    const PH = [], PL = []; for (let m = 1; m <= mMax; m++) { ph = Math.max(ph, h[i - m]); pl = Math.min(pl, l[i - m]); PH[m] = ph; PL[m] = pl; }
    for (let m = mMax; m >= 4; m--) {
      const p0 = i - m, top = PH[m], bot = PL[m]; if (!(c[i] > top)) continue;
      let ok = null;
      for (let k = 1; k <= 6; k++) { const s0 = p0 - k; if (s0 < 1 || m < 2 * k) break;
        const org = Math.max(o[s0], c[s0 - 1]), drop = org - top; let hx = -Infinity, lx = Infinity; for (let q = s0; q < p0; q++) { hx = Math.max(hx, h[q]); lx = Math.min(lx, l[q]); }
        if (drop >= 2 * a && top - bot <= 0.6 * drop && hx <= org + 0.1 * a && lx >= bot - 0.25 * drop) { ok = [s0, k, org]; break; } }
      if (ok) { const [s0, k, org] = ok; if (!used.has("bart|" + s0)) add("fordított Bart Simpson – kitörés felfelé", i, c[i], bot - 0.05 * a, org, m + k, "bart|" + s0, "kitörés",
          { lines: [[s0, org, i, org], [p0, top, i, top], [p0, bot, i, bot]] }); break; }
    }
  }
  let pAt = 0;
  for (let i = 2; i < n; i++) {
    while (pAt < piv.length && piv[pAt][3] <= i) pAt++;
    const P = piv.slice(Math.max(0, pAt - 6), pAt); if (P.length < 3) continue;
    const a = A[i], last = P[P.length - 1], N = P.length;
    // 1) dupla / tripla alj, Ádám & Éva, fordított fej-váll
    if (last[0] === "L") {
      const L2 = P[N - 1], H1 = P[N - 2], L1 = P[N - 3], hgt = H1[2] - Math.min(L1[2], L2[2]);
      if (c[i] > H1[2] && c[i - 1] <= H1[2] && hgt >= 2 * a) {
        const tol = Math.max(0.5 * a, 0.12 * hgt);
        const tri = N >= 5 && P[N - 4][0] === "H" && P[N - 5][0] === "L" && Math.abs(P[N - 5][2] - L1[2]) <= tol && Math.abs(P[N - 4][2] - H1[2]) <= tol;
        if (Math.abs(L1[2] - L2[2]) <= tol) {
          const shape = pv => { let k = 0; for (let j = Math.max(0, pv[1] - 10); j < Math.min(n, pv[1] + 11); j++) if (l[j] <= pv[2] + 0.25 * hgt) k++; return k <= 2 ? "Adam" : "Eve"; };
          const [nm, low0, j0] = tri ? ["tripla alj", Math.min(L1[2], L2[2], P[N - 5][2]), P[N - 5][1]] : [`dupla alj – ${shape(L1)} & ${shape(L2)}`, Math.min(L1[2], L2[2]), L1[1]];
          const tg = H1[2] + hgt, key = "2|" + L1[1] + "|" + L2[1];
          add(nm, i, c[i], low0, tg, i - j0, key, "kitörés", { lines: [[L1[1], L1[2], H1[1], H1[2]], [H1[1], H1[2], L2[1], L2[2]], [H1[1], H1[2], i, H1[2]]] });
          const j = limitFill(i, i + Math.max(10, i - j0), H1[2] + 0.1 * a);
          if (j != null) add(nm, j, H1[2] + 0.1 * a, low0, tg, i - j0, key + "r", "reteszt");
        }
      }
      if (N >= 5) {
        const [L0, H0, Lh, H1b, L2b] = P.slice(N - 5);
        if (L0[0] === "L" && H0[0] === "H" && Lh[2] < L0[2] && Lh[2] < L2b[2]) {
          const sl = (H1b[2] - H0[2]) / Math.max(H1b[1] - H0[1], 1), neck = j => H1b[2] + sl * (j - H1b[1]), head = neck(Lh[1]) - Lh[2];
          if (head >= 2 * a && Math.abs(L0[2] - L2b[2]) <= Math.max(0.5 * a, 0.3 * head) && Math.min(L0[2], L2b[2]) - Lh[2] >= 0.3 * a && c[i] > neck(i) && c[i - 1] <= neck(i - 1)) {
            const key = "hs|" + L0[1] + "|" + L2b[1], w = i - L0[1];
            add("fordított fej-váll", i, c[i], L2b[2], neck(i) + head, w, key, "kitörés", { lines: [[L0[1], L0[2], H0[1], H0[2]], [H0[1], H0[2], Lh[1], Lh[2]], [Lh[1], Lh[2], H1b[1], H1b[2]], [H1b[1], H1b[2], L2b[1], L2b[2]], [H0[1], H0[2], i, neck(i)]] });
            for (let j = i + 1; j < Math.min(n, i + Math.max(10, w)); j++) {
              if (l[j] <= neck(j) + 0.1 * a) { add("fordított fej-váll", j, neck(j) + 0.1 * a, L2b[2], neck(j) + head, w, key + "r", "reteszt (nyakvonal)"); break; }
              if (h[j] >= neck(i) + head) break;
            }
          }
        }
      }
    }
    // 2) csésze füllel: H0 (bal perem) Lc (alj) Hr (jobb perem)
    if (last[0] === "H") {
      const [H0, Lc, Hr] = P.slice(N - 3), key = "cup|" + H0[1] + "|" + Hr[1];
      if (!used.has(key) && H0[0] === "H") {
        const rim = Math.max(H0[2], Hr[2]), depth = Hr[2] - Lc[2], wcup = Hr[1] - H0[1];
        let low = 0; for (let j = H0[1]; j <= Hr[1]; j++) if (l[j] <= Lc[2] + 0.3 * depth) low++;
        if (depth >= 3 * a && wcup >= 12 && Math.abs(H0[2] - Hr[2]) <= Math.max(a, 0.15 * depth) && (Lc[1] - H0[1]) / wcup >= 0.2 && (Lc[1] - H0[1]) / wcup <= 0.8 && low / (wcup + 1) >= 0.2) {
          used.add(key);
          const nxt = { 0.382: 0.5, 0.5: 0.618, 0.618: 0.786 }, end = Hr[1] + Math.floor(0.5 * wcup) + 1, lines = [[H0[1], H0[2], Lc[1], Lc[2]], [Lc[1], Lc[2], Hr[1], Hr[2]]];
          if (RIM && Hr[3] < n) out.push({ minta: "csésze füllel – perem (a fül indul)", i: Hr[3], entry: c[Hr[3]], stop: rim + 0.5 * depth, cel: Hr[2] - 0.382 * depth, w: wcup, belepo: "perem", flip: true, lines });
          let filledF = null;
          for (const f of [0.382, 0.5, 0.618]) { const lim = Hr[2] - f * depth + 0.1 * a, stp = Hr[2] - nxt[f] * depth - 0.25 * a, j = limitFill(Hr[3] - 1, end, lim);
            if (j != null) { out.push({ minta: `csésze füllel – fül alja ${f}`, i: j, entry: lim, stop: stp, cel: lim + depth, cel2: lim + (H0[2] - Lc[2]), w: wcup, belepo: "fül alja (Fib)", fib: f, lines }); filledF = f; break; } }
          let broke = false;
          for (let j = Hr[3]; j < Math.min(n, end + 1); j++) {
            let hl = Infinity; for (let q = Hr[1]; q <= j; q++) hl = Math.min(hl, l[q]);
            if ((Hr[2] - hl) / depth > 0.618) break;
            if (c[j] > rim && c[j - 1] <= rim) { out.push({ minta: "csésze füllel – kitörés", i: j, entry: c[j], stop: hl, cel: rim + depth, w: wcup, belepo: "kitörés", lines }); broke = true; break; }
          }
          // alakul: a fül még nem ért le / nem tört ki, és az idő még benne van
          // Zsófi (2026-12-07): a fül bármilyen mély lehet – a táv mindig a csésze mélysége, a fül eddigi legmélyebb pontjától (ultraóvatosan 50 %);
          //  ha a fül a csésze aljáig ér, az inkább Ádám & Éva. Az alakuló csésze ezért a kitöltött fül-zóna után is látszik, amíg nem tört ki.
          let hlo = Infinity, hli = Hr[1]; for (let q = Hr[1]; q < n; q++) if (l[q] < hlo) { hlo = l[q]; hli = q; }
          if (!broke && end >= n - 1 && hlo > Lc[2]) forming.push({ kind: "csésze", i0: H0[1], i1: Hr[1], depth, Hr: Hr[2], lines, hl: { i: hli, p: hlo, tp: hlo + depth, tp50: hlo + 0.5 * depth, f: (Hr[2] - hlo) / depth },
            zones: [0.382, 0.5, 0.618].map(f => ({ f, p: Hr[2] - f * depth + 0.1 * a, tp: Hr[2] - f * depth + 0.1 * a + depth, tp2: Hr[2] - f * depth + 0.1 * a + (H0[2] - Lc[2]) })),
            // a csésze másik két lehetséges forgatókönyve (Zsófi): Ádám & Éva – az alj újratesztje, cél a perem + mélység; zászló / háromszög – kitörés a perem fölött, cél a perem + mélység
            alt: { ae: Lc[2], aeTp: rim + depth, bo: rim, boTp: rim + depth } });
        }
      }
    }
    // 3) háromszög, ék, csatorna, téglalap, táguló forma: az utolsó 5 megerősített pivot
    if (N >= 5) {
      const Q = P.slice(N - 5), hs = Q.filter(p => p[0] === "H"), ls = Q.filter(p => p[0] === "L"), key = "ln|" + Q[0][1] + "|" + Q[4][1];
      if (hs.length >= 2 && ls.length >= 2 && !used.has(key)) {
        const [su, bu] = polyfit(hs.map(p => p[1]), hs.map(p => p[2])), [sl, bl] = polyfit(ls.map(p => p[1]), ls.map(p => p[2]));
        const dev = Math.max(...hs.map(p => Math.abs(su * p[1] + bu - p[2])), ...ls.map(p => Math.abs(sl * p[1] + bl - p[2])));
        const i0 = Q[0][1], i1 = Q[4][1], W = i1 - i0, hg0 = (su * i0 + bu) - (sl * i0 + bl), hg1 = (su * i1 + bu) - (sl * i1 + bl);
        if (dev <= 0.6 * a && Math.min(hg0, hg1) >= 1.5 * a && W >= 10) {
          const flat = s => Math.abs(s * W) < 0.25 * Math.max(hg0, hg1), conv = hg1 < 0.8 * hg0, div = hg1 > 1.25 * hg0, par = !conv && !div;
          let name = null;
          if (div) name = su > 0 && sl < 0 ? "táguló forma (megafon)" : su > 0 && sl > 0 ? "táguló ék emelkedő" : su < 0 && sl < 0 ? "táguló ék eső" : "táguló forma (derékszögű)";
          else if (conv) name = flat(su) && sl > 0 ? "emelkedő háromszög" : flat(sl) && su < 0 ? "eső háromszög" : su < 0 && sl > 0 ? "szimmetrikus háromszög" : su > 0 && sl > 0 ? "emelkedő ék" : su < 0 && sl < 0 ? "eső ék" : null;
          else name = flat(su) && flat(sl) ? "téglalap" : su > 0 ? "emelkedő csatorna" : "eső csatorna";
          if (name) {
            used.add(key); const hmax = Math.max(hg0, hg1); let done = false;
            for (let j = i1 + 1; j < Math.min(n, i1 + 2 * W); j++) {
              const upj = su * j + bu, loj = sl * j + bl;
              if (c[j] < loj) { done = true; break; }
              if (c[j] > upj && c[j - 1] <= su * (j - 1) + bu) {
                let stp = /háromszög| ék/.test(name) ? Math.max(loj, ls[ls.length - 1][2]) : ls[ls.length - 1][2]; stp = Math.min(stp, c[j] - 0.5 * a);
                const ln = [[i0, su * i0 + bu, j, upj], [i0, sl * i0 + bl, j, loj]];
                out.push({ minta: name + " – kitörés felfelé", i: j, entry: c[j], stop: stp, cel: c[j] + hmax, w: W, belepo: "kitörés", lines: ln, piv: Q.map(p => [p[0], p[1], p[2]]) });   // piv: a vonalakat adó érintési pontok (mérésekhez, 2026-12-06)
                for (let q = j + 1; q < Math.min(n, j + Math.max(10, W)); q++) {
                  if (l[q] <= su * q + bu + 0.1 * a) { out.push({ minta: name + " – kitörés felfelé", i: q, entry: su * q + bu + 0.1 * a, stop: stp, cel: su * q + bu + hmax, w: W, belepo: "reteszt", lines: ln }); break; }
                  if (h[q] >= c[j] + hmax) break;
                }
                done = true; break;
              }
            }
            if (par || div) for (let j = i1 + 1; j < Math.min(n, i1 + W); j++) {
              const loj = sl * j + bl, upj = su * j + bu;
              if (c[j] > upj || c[j] < loj - 0.5 * a) break;
              if (l[j] <= loj + 0.1 * a && c[j - 1] > loj + 0.5 * a) { out.push({ minta: name + " – alsó szélről", i: j, entry: loj + 0.1 * a, stop: loj - 0.75 * a, cel: upj - 0.1 * a, w: W, belepo: "szélről", lines: [[i0, su * i0 + bu, j, upj], [i0, sl * i0 + bl, j, loj]] }); break; }
            }
            if (!done && i1 + 2 * W >= n - 1) forming.push({ kind: "vonal", name, i0, su, bu, sl, bl, hmax });
          }
        }
      }
    }
    // 4b) (2026-12-11, Zsófi: „bull flag / pennant nem ismerte fel … törzzsel átlépés”) testalapú zászló / zászlócska – kapcsoló: opts.flag2
    //     rúd ≥ 2 ATR (legfeljebb 12 gyertya alatt), a konszolidáció a rúd ≤ 50 %-át adja vissza (testtel), legalább 3 gyertya;
    //     a felső és az alsó szél a gyertyatestekre illesztett egyenes; zászló: mindkét szél vízszintes/lejt (a rúd ellen),
    //     zászlócska (pennant): a felső lejt, az alsó emelkedik (összetart); belépő: TESTZÁRÁS a felső szél és a konszolidáció legmagasabb teste fölött
    if (FLAG2 && last[0] === "L" && N >= 2) {
      const Hp = P[N - 2], j0 = Math.max(0, Hp[1] - 12); let poleLo = Infinity, argLo = j0;
      for (let q = j0; q <= Hp[1]; q++) if (l[q] < poleLo) { poleLo = l[q]; argLo = q; }
      const pole = Hp[2] - poleLo, key = "flag2|" + Hp[1], k0 = Hp[1] + 1, k1 = i - 1;
      if (!used.has(key) && pole >= 2 * a && k1 - k0 >= 2 && k1 - k0 <= 3 * (Hp[1] - argLo + 1) + 6) {
        const xs = [], th = [], tl = []; let mxB = -Infinity, mnB = Infinity;
        for (let q = k0; q <= k1; q++) { const bh = Math.max(o[q], c[q]), bl = Math.min(o[q], c[q]); xs.push(q); th.push(bh); tl.push(bl); mxB = Math.max(mxB, bh); mnB = Math.min(mnB, bl); }
        const [sH, bH] = polyfit(xs, th), [sL, bL] = polyfit(xs, tl), up = q => sH * q + bH, dn = q => sL * q + bL;
        const flag = sH <= 0.05 * a && sL <= 0.05 * a, pen = sH < 0 && sL > 0;
        if ((flag || pen) && Hp[2] - mnB <= 0.5 * pole && up(i) > dn(i) && c[i] > Math.max(up(i), mxB) && c[i - 1] <= Math.max(up(i - 1), mxB) && c[i] > o[i]) {
          used.add(key); out.push({ minta: pen ? "bikás zászlócska (pennant, test)" : "bikás zászló (test)", i, entry: c[i], stop: Math.min(dn(i), mnB), cel: c[i] + pole, w: i - j0, belepo: "kitörés", lines: [[argLo, poleLo, Hp[1], Hp[2]], [k0, up(k0), i, up(i)], [k0, dn(k0), i, dn(i)]] });
        }
      }
    }
    // 4c) alakuló testalapú zászló / zászlócska (csak az utolsó gyertyán): rúd megvan, a konszolidáció még a széleken belül, nincs kitörés
    if (FLAG2 && i === n - 1 && N >= 2) { const lastH = last[0] === "H" ? last : P[N - 2];
      if (lastH && lastH[0] === "H") { const Hp = lastH, j0 = Math.max(0, Hp[1] - 12); let poleLo = Infinity, argLo = j0;
        for (let q = j0; q <= Hp[1]; q++) if (l[q] < poleLo) { poleLo = l[q]; argLo = q; }
        const pole = Hp[2] - poleLo, k0 = Hp[1] + 1;
        if (pole >= 2 * A[Hp[1]] && i - k0 >= 2 && i - k0 <= 3 * (Hp[1] - argLo + 1) + 6) {
          const xs = [], th = [], tl = []; let mxB = -Infinity, mnB = Infinity;
          for (let q = k0; q <= i; q++) { const bh = Math.max(o[q], c[q]), bl = Math.min(o[q], c[q]); xs.push(q); th.push(bh); tl.push(bl); mxB = Math.max(mxB, bh); mnB = Math.min(mnB, bl); }
          const [sH, bH] = polyfit(xs, th), [sL, bL] = polyfit(xs, tl), ai = A[i], flag = sH <= 0.05 * ai && sL <= 0.05 * ai, pen = sH < 0 && sL > 0;
          if ((flag || pen) && Hp[2] - mnB <= 0.5 * pole && sH * i + bH > sL * i + bL)
            forming.push({ kind: "zászló", pen, i0: argLo, ip: Hp[1], k0, poleLo, top: Hp[2], pole, sH, bH, sL, bL, mxB, mnB });
        } } }
    // 4) zászló / zászlócska
    if (last[0] === "L" && N >= 2) {
      const Lf = P[N - 1], Hp = P[N - 2], j0 = Math.max(0, Hp[1] - 12); let poleLo = Infinity, argLo = j0;
      for (let q = j0; q <= Hp[1]; q++) if (l[q] < poleLo) { poleLo = l[q]; argLo = q; }
      const pole = Hp[2] - poleLo, key = "flag|" + Hp[1];
      if (!used.has(key) && pole >= 4 * a && Hp[2] - Lf[2] <= 0.5 * pole && Lf[1] - Hp[1] <= 3 * (Hp[1] - argLo + 1) + 6 && i - Hp[1] >= 3) {
        const xs = [], ys = []; for (let q = Hp[1]; q <= i; q++) { xs.push(q); ys.push(h[q]); }
        const [s_, b_] = polyfit(xs, ys); let mx = Hp[2]; for (let q = Hp[1] + 1; q < i; q++) mx = Math.max(mx, h[q]);
        if (c[i] > Math.max(s_ * i + b_, mx) && c[i - 1] <= Math.max(s_ * (i - 1) + b_, Hp[2])) {
          used.add(key); out.push({ minta: s_ <= 0 ? "bikás zászló" : "bikás zászlócska", i, entry: c[i], stop: Lf[2], cel: c[i] + pole, w: i - j0, belepo: "kitörés", lines: [[argLo, poleLo, Hp[1], Hp[2]], [Hp[1], s_ * Hp[1] + b_, i, s_ * i + b_]] });
        }
      }
    }
    // 5b) (2026-12-11) alakuló gyémánt (csak az utolsó gyertyán, opts.flag2): 3 csúcs + 3 alj, a középső csúcs a legmagasabb, a középső alj a legalacsonyabb,
    //     még nincs kitörés – a két jobb oldali szél (a csúcsok és az aljak összetartó vonala) a kitörési / érvénytelenítési szint
    if (FLAG2 && i === n - 1 && N >= 6) { const Q = P.slice(N - 6), hs = Q.filter(p => p[0] === "H"), ls = Q.filter(p => p[0] === "L");
      if (hs.length === 3 && ls.length === 3) { const [h1, h2, h3] = hs.map(p => p[2]), [l1, l2, l3] = ls.map(p => p[2]);
        if (h2 > h1 && h2 > h3 && l2 < l1 && l2 < l3 && h2 - l2 >= 3 * A[i]) {
          const sr = (hs[2][2] - hs[1][2]) / Math.max(hs[2][1] - hs[1][1], 1), up = hs[2][2] + sr * (i - hs[2][1]), ss = (ls[2][2] - ls[1][2]) / Math.max(ls[2][1] - ls[1][1], 1), dn = ls[2][2] + ss * (i - ls[2][1]);
          if (c[i] <= up && c[i] >= dn) forming.push({ kind: "gyémánt", Q: Q.map(p => [p[1], p[2]]), up, dn, ht: h2 - l2, i0: Q[0][1] }); } } }
    // 5) gyémánt
    if (N >= 6 && last[0] === "L") {
      const Q = P.slice(N - 6), hs = Q.filter(p => p[0] === "H"), ls = Q.filter(p => p[0] === "L"), key = "dia|" + Q[0][1];
      if (hs.length === 3 && ls.length === 3 && !used.has(key)) {
        const [h1, h2, h3] = hs.map(p => p[2]), [l1, l2, l3] = ls.map(p => p[2]);
        if (h2 > h1 && h2 > h3 && l2 < l1 && l2 < l3 && h2 - l2 >= 3 * a) {
          const sr = (hs[2][2] - hs[1][2]) / Math.max(hs[2][1] - hs[1][1], 1), line = hs[2][2] + sr * (i - hs[2][1]);
          if (c[i] > line && c[i - 1] <= hs[2][2] + sr * (i - 1 - hs[2][1])) { used.add(key); out.push({ minta: "gyémánt – kitörés felfelé", i, entry: c[i], stop: l3, cel: c[i] + (h2 - l2), w: i - Q[0][1], belepo: "kitörés", lines: Q.slice(1).map((p, k) => [Q[k][1], Q[k][2], p[1], p[2]]) }); }
        }
      }
    }
    // 6a) Turtle Soup (Connors–Raschke): új 20 gyertyás mélypont, az előző ≥ 4 gyertyával korábbi; vételi stop a régi mélyponton
    if (i >= 25 && i + 1 < n) {
      let pl = Infinity, pj = i - 20; for (let q = i - 20; q < i; q++) if (l[q] < pl) { pl = l[q]; pj = q; }
      if (l[i] < pl && i - pj >= 4 && !used.has("ts|" + pj) && h[i + 1] >= pl) { used.add("ts|" + pj); const stp = Math.min(l[i], l[i + 1]) - 0.05 * a;
        out.push({ minta: "Turtle Soup (20 gyertya)", i: i + 1, entry: pl, stop: stp, cel: pl + 2 * (pl - stp), w: 20, belepo: "visszatérés", lines: [[pj, pl, i + 1, pl]] }); }
    }
    // 6b) CRT TBS (Model #1): a referenciagyertya alját a következő TESTE söpri, majd zárás az előző csúcs fölött, a tartományba
    const r = i - 2;
    if (r >= 1) {
      const ch = h[r], cl = l[r];
      if (c[r + 1] < cl && c[i] > h[i - 1] && c[i] > cl && c[i] < ch) out.push({ minta: "CRT TBS (test söpör)", i, entry: c[i], stop: Math.min(l[r + 1], l[i]) - 0.05 * a, cel: ch, w: 6, belepo: "Model #1", lines: [[r, ch, i, ch], [r, cl, i, cl]] });
      else if (l[r + 1] < cl && cl <= Math.min(o[r + 1], c[r + 1]) && c[i] > h[i - 1] && cl < c[i] && c[i] < ch) out.push({ minta: "CRT TWS (csak kanóc söpör)", i, entry: c[i], stop: Math.min(l[r + 1], l[i]) - 0.05 * a, cel: ch, w: 6, belepo: "Model #1", lines: [[r, ch, i, ch], [r, cl, i, cl]] });
    }
  }
  return { out, forming };
}

// mért eredmény szövegként (idősík + belépő szerint; ha arra nincs, az összes idősík közül a legtöbb esetű)
export function statText(name, tf, belepo) {
  let s = PAT_STATS[`${name}|${tf}|${belepo}`], tfx = tf;
  if (!s) { let best = null; for (const [k, v] of Object.entries(PAT_STATS)) { const [nm, t2, b2] = k.split("|"); if (nm === name && b2 === belepo && (!best || v[0] > best[1][0])) best = [t2, v]; } if (best) { tfx = best[0]; s = best[1]; } }
  if (!s) return "nincs mérés";
  const [n, R, k, st] = s, sg = x => (x >= 0 ? "+" : "") + x.toFixed(2).replace(".", ",");
  return `mért (${tfx}, n ${n}): ${sg(R)} R díj után, kontroll ${sg(k)}${st ? " ✔ stabil" : R > k + 0.1 ? " (nem stabil)" : " – nincs előny"}`;
}

// a medvés/bikás kitörés mért hajlama az alakuló vonalas mintára (az eredeti név kitörés felfelé / lefelé)
function leanText(name, tf) {
  const up = PAT_STATS[`${name} – kitörés felfelé|${tf}|kitörés`], dn = PAT_STATS[`${name} – kitörés lefelé|${tf}|kitörés`];
  if (!up && !dn) return "";
  const nu = up ? up[0] : 0, nd = dn ? dn[0] : 0;
  return nu + nd >= 10 ? ` · nálunk ${nd > nu * 1.2 ? "inkább lefelé" : nu > nd * 1.2 ? "inkább felfelé" : "kb. egyformán"} tört (${nu} fel / ${nd} le)` : "";
}

let RIM = false;   // kísérlet (Zsófi, 2026-12-03): a csésze jobb pereme – a fül visszahúzása ellenirányú jel (alapból ki)
let FLAG2 = false;
export function patterns2(bars, barSec, keepBars = 150, opts = {}) { RIM = !!opts.rim; FLAG2 = !!opts.flag2;
  const B = bars.filter(b => b.done !== false); const n = B.length; if (n < 60) return { sig: [], forming: [], hb: null, tf: tfOf(barSec) };
  const tf = tfOf(barSec), O = B.map(b => b.o), H = B.map(b => b.h), L = B.map(b => b.l), C = B.map(b => b.c), A = wilder(H, L, C);
  const sig = [], forming = [];
  for (const sgn of [1, -1]) {
    const o = sgn > 0 ? O : O.map(x => -x), h = sgn > 0 ? H : L.map(x => -x), l = sgn > 0 ? L : H.map(x => -x), c = sgn > 0 ? C : C.map(x => -x);
    const r = detect(o, h, l, c, A);
    for (const x of r.out) {
      if (x.i < n - keepBars) continue;
      const name = sgn > 0 ? x.minta : mirrorName(x.minta), a = A[x.i], dd = x.flip ? -sgn : sgn, tgt = sgn * x.cel - dd * 0.1 * a;   // TP a vonal előtt
      // Zsófi: a fordított csésze (short) fülénél csak a 0,382 – óvatosan
      if (sgn < 0 && x.fib && x.fib > 0.382) continue;
      sig.push({ name, dir: dd, t: B[x.i].t, i: x.i, entry: sgn * x.entry, stop: sgn * x.stop, target: tgt, target2: x.cel2 != null ? sgn * x.cel2 - dd * 0.1 * a : null, belepo: x.belepo, stat: statText(name, tf, x.belepo),
        lines: (x.lines || []).map(([i1, p1, i2, p2]) => [B[Math.max(0, i1)].t, sgn * p1, B[Math.min(n - 1, i2)].t, sgn * p2]),
        piv: x.piv ? x.piv.map(([k, i1, p1]) => [k, i1, sgn * p1]) : undefined });
    }
    for (const f of r.forming) {
      if (f.kind === "vonal") { const name = sgn > 0 ? f.name : mirrorName(f.name), j = n - 1;
        // a tükrözött futás ugyanazt a vonalpárt adja – csak egyszer rajzoljuk (az eredeti futásból)
        if (sgn < 0) continue;
        forming.push({ kind: "vonal", name, lean: leanText(name, tf), lines: [[B[f.i0].t, f.su * f.i0 + f.bu, B[j].t, f.su * j + f.bu], [B[f.i0].t, f.sl * f.i0 + f.bl, B[j].t, f.sl * j + f.bl]], hmax: f.hmax }); }
      else if (f.kind === "gyémánt") { if (sgn < 0) continue; const j = n - 1;
        forming.push({ kind: "vonal", name: "gyémánt – alakul", lean: `testzárás ${f.up.toFixed(2)} fölött → long, cél ${(f.up + f.ht).toFixed(2)}; testzárás ${f.dn.toFixed(2)} alatt → short, cél ${(f.dn - f.ht).toFixed(2)}`,
          lines: f.Q.slice(1).map((p, k) => [B[f.Q[k][0]].t, f.Q[k][1], B[p[0]].t, p[1]]).concat([[B[f.Q[5][0]].t, f.Q[5][1], B[j].t, f.Q[5][0] === j ? f.Q[5][1] : (f.Q[5][1])]]) }); }
      else if (f.kind === "zászló") { const nm = (sgn > 0 ? "bikás " : "medvés ") + (f.pen ? "zászlócska (pennant)" : "zászló") + " – alakul", j = n - 1, P_ = x => sgn * x;
        const brk = P_(Math.max(f.sH * j + f.bH, f.mxB)), inv = P_(Math.min(f.sL * j + f.bL, f.mnB)), tgt = brk + sgn * f.pole;
        forming.push({ kind: "vonal", name: nm, flag: { dir: sgn, brk, inv, tgt, pole: f.pole },
          lean: `${sgn > 0 ? "long" : "short"} testzárásra ${brk.toFixed(2)} ${sgn > 0 ? "fölött" : "alatt"} → cél ${tgt.toFixed(2)}; érvénytelen: testzárás ${inv.toFixed(2)} ${sgn > 0 ? "alatt" : "fölött"}`,
          lines: [[B[f.i0].t, P_(f.poleLo), B[f.ip].t, P_(f.top)], [B[f.k0].t, P_(f.sH * f.k0 + f.bH), B[j].t, P_(f.sH * j + f.bH)], [B[f.k0].t, P_(f.sL * f.k0 + f.bL), B[j].t, P_(f.sL * j + f.bL)]] }); }
      else if (f.kind === "csésze") { const name = sgn > 0 ? "csésze füllel (a fül alakul)" : "fordított csésze (a fül alakul)";
        const zones = f.zones.filter(z => sgn > 0 || z.f === 0.382).map(z => ({ f: z.f, p: sgn * z.p, tp: sgn * z.tp - sgn * 0.1 * A[n - 1], tp2: sgn * z.tp2 - sgn * 0.1 * A[n - 1] }));
        const alt = f.alt ? { ae: sgn * f.alt.ae, aeTp: sgn * f.alt.aeTp, bo: sgn * f.alt.bo, boTp: sgn * f.alt.boTp } : null;
        const hl = f.hl ? { t: B[Math.min(n - 1, f.hl.i)].t, p: sgn * f.hl.p, tp: sgn * f.hl.tp, tp50: sgn * f.hl.tp50, f: f.hl.f } : null;
        forming.push({ kind: "csésze", name, dir: sgn, zones, alt, hl, lines: f.lines.map(([i1, p1, i2, p2]) => [B[i1].t, sgn * p1, B[i2].t, sgn * p2]),
          stat: statText(sgn > 0 ? "csésze füllel – fül alja 0.382" : "fordított csésze – fül teteje 0.382", tf, "fül alja (Fib)") }); }
    }
  }
  // kézifék: az utolsó lezárt gyertya ≥ 3× medián (20) volumennel ment, és nem hagyott (test)rést az előzőhöz képest
  let hb = null; const k = n - 1;
  if (k >= 21) { const med = median(B.slice(k - 20, k).map(b => b.v)), b = B[k], p = B[k - 1];
    const gapUp = Math.min(b.o, b.c) > Math.max(p.o, p.c), gapDn = Math.max(b.o, b.c) < Math.min(p.o, p.c);
    if (b.v >= 3 * med && ((b.c > b.o && !gapUp) || (b.c < b.o && !gapDn))) hb = { dir: b.c > b.o ? 1 : -1, t: b.t, x: b.v / med }; }
  sig.sort((x, y) => x.t - y.t);
  return { sig, forming, hb, tf };
}

// rajzréteg: az utolsó jelek (vonalak + címke belépő/stop/cél + mérés), az alakuló minták, a kézifék
export function patterns2Layer(bars, barSec, res, keep = 6) {
  const items = [], B = bars.filter(b => b.done !== false); if (!B.length) return items;
  const lastT = B[B.length - 1].t + barSec * 1000 * 8, f2 = x => x.toFixed(2);
  // a CRT / Turtle Soup nagyon gyakori és a mérés szerint önmagában nincs előnye – csak ott rajzoljuk, ahol ezen az idősíkon van
  // összevonás (Zsófi képei alapján – egy kitörést egyszer rajzol): az azonos irányú, 8 gyertyán belüli, 1 %-on belüli belépőjű vonalas
  //  jelekből csak a legnagyobb mért távolságú marad
  const S0 = res.sig.filter(x => !(/CRT|Turtle/.test(x.name) && !/✔/.test(x.stat))), S1 = [];
  for (const x of S0) { const g = S1.find(y => y.dir === x.dir && Math.abs(y.t - x.t) <= 8 * barSec * 1000 && Math.abs(y.entry / x.entry - 1) < 0.01 && /ék|háromszög|csatorna|zászló|forma/.test(y.name) && /ék|háromszög|csatorna|zászló|forma/.test(x.name));
    if (!g) S1.push(x); else if (Math.abs(x.target - x.entry) > Math.abs(g.target - g.entry)) S1[S1.indexOf(g)] = x; }
  for (const s of S1.slice(-keep)) {
    const col = s.dir > 0 ? "#089981" : "#F23645";
    for (const [t1, p1, t2, p2] of s.lines) items.push({ type: "line", t1, p1, t2, p2, color: col, width: 1.5, style: "solid" });
    items.push({ type: "line", t1: s.t, p1: s.target, t2: lastT, p2: s.target, color: col, width: 1, style: "dashed" });
    if (s.target2 != null) { items.push({ type: "line", t1: s.t, p1: s.target2, t2: lastT, p2: s.target2, color: col, width: 1, style: "dotted" }); items.push({ type: "label", t: lastT, p: s.target2, text: `TP2 ${f2(s.target2)}`, color: col, size: 10, align: "left", vAlign: "middle" }); }
    items.push({ type: "line", t1: s.t, p1: s.stop, t2: lastT, p2: s.stop, color: "#787B86", width: 1, style: "dotted" });
    // Zsófi rajzmódja (2026-12-07, a 15m-es képe alapján): a kitörési ponttól a mért távolság nyílként; a letört szint vízszintesen előre
    //  (visszateszt-szint), és ha az ár alulról/felülről visszateszteli és onnan elfordul, onnan is ugyanakkora nyíl
    if (/ék|háromszög|csatorna|zászló|fej-váll|forma/.test(s.name) && s.lines.length) {
      const dist = s.target - s.entry, span = Math.max(barSec * 4000, Math.min(barSec * 1000 * 24, (s.t - s.lines[0][0]) / 2));
      items.push({ type: "line", t1: s.t, p1: s.entry, t2: s.t + span, p2: s.target, color: col, width: 2, style: "solid", arrow: true });
      if (s.piv && s.piv.length >= 2) { const [, i1, q1] = s.piv[0], [, i2, q2] = s.piv[1], T1 = B[Math.max(0, Math.min(B.length - 1, i1))], T2 = B[Math.max(0, Math.min(B.length - 1, i2))];
        if (T1 && T2) items.push({ type: "line", t1: T1.t, p1: q1, t2: T2.t, p2: q2, color: col, width: 1, style: "dashed", arrow: true }); }   // a mért átló (első nyíl)
      items.push({ type: "line", t1: s.t, p1: s.entry, t2: lastT, p2: s.entry, color: col, width: 1.5, style: "solid" });   // visszateszt-szint
      const k0 = B.findIndex(b => b.t > s.t);
      if (k0 > 0) for (let k = k0 + 1; k < B.length; k++) { const b = B[k], d = s.dir;
        if (d < 0 ? b.h >= s.entry * 0.998 && b.c < s.entry : b.l <= s.entry * 1.002 && b.c > s.entry) {
          items.push({ type: "line", t1: b.t, p1: s.entry, t2: b.t + span, p2: s.entry + dist, color: col, width: 2, style: "solid", arrow: true });
          items.push({ type: "label", t: b.t, p: s.entry, text: `visszateszt → ${f2(s.entry + dist)}`, color: col, size: 10, align: "left", vAlign: d < 0 ? "above" : "below" });
          break; }
        if (d < 0 ? b.l <= s.target : b.h >= s.target) break; } }
    items.push({ type: "label", t: s.t, p: s.dir > 0 ? Math.min(s.entry, s.stop) : Math.max(s.entry, s.stop), text: `${s.name} · ${s.belepo} ${f2(s.entry)} → cél ${f2(s.target)}, stop ${f2(s.stop)} · ${s.stat}`,
      color: col, size: 10, align: "center", vAlign: s.dir > 0 ? "below" : "above" });
  }
  for (const f of res.forming) {
    if (f.kind === "vonal") { for (const [t1, p1, t2, p2] of f.lines) items.push({ type: "line", t1, p1, t2, p2, color: "#9C27B0", width: 1.5, style: "dashed" });
      const [, , t2, p2] = f.lines[0]; items.push({ type: "label", t: t2, p: p2, text: `${f.name} – alakul (még nincs kitörés)${f.lean}`, color: "#9C27B0", size: 10, align: "left", vAlign: "above" }); }
    else { const col = f.dir > 0 ? "#089981" : "#F23645";
      for (const [t1, p1, t2, p2] of f.lines) items.push({ type: "line", t1, p1, t2, p2, color: col, width: 1.5, style: "dashed" });
      const t0 = f.lines[1][2];
      if (f.hl) { const span = Math.max(barSec * 8000, (t0 - f.lines[0][0]) / 3);   // Zsófi: a mélység nyila a fül legmélyebb pontjától, és az 50 %
        items.push({ type: "line", t1: f.hl.t, p1: f.hl.p, t2: f.hl.t + span, p2: f.hl.tp, color: col, width: 2, style: "solid", arrow: true });
        items.push({ type: "label", t: f.hl.t + span, p: f.hl.tp, text: `csésze cél a fül aljától ${f2(f.hl.tp)} (óvatosan ${f2(f.hl.tp50)}) · fül ${f.hl.f.toFixed(2)}${f.hl.f > 0.618 ? " – mély fül" : ""}`, color: col, size: 10, align: "left", vAlign: "middle" });
        items.push({ type: "line", t1: f.hl.t, p1: f.hl.tp50, t2: lastT, p2: f.hl.tp50, color: col, width: 1, style: "dotted" }); }
      for (const z of f.zones) { items.push({ type: "line", t1: t0, p1: z.p, t2: lastT, p2: z.p, color: col, width: 1, style: "dotted" });
        items.push({ type: "label", t: lastT, p: z.p, text: `fül ${z.f} → ${f.dir > 0 ? "long" : "short"} ${f2(z.p)}, TP1 ${f2(z.tp)}${z.tp2 != null ? `, TP2 ${f2(z.tp2)}` : ""}`, color: col, size: 10, align: "left", vAlign: "middle" }); }
      if (f.alt) { const sd = f.dir > 0 ? "long" : "short";
        items.push({ type: "line", t1: t0, p1: f.alt.ae, t2: lastT, p2: f.alt.ae, color: "#2962FF", width: 1, style: "dotted" });
        items.push({ type: "label", t: lastT, p: f.alt.ae, text: `ha Ádám & Éva: ${sd} az aljnál ${f2(f.alt.ae)}, cél ${f2(f.alt.aeTp)}`, color: "#2962FF", size: 10, align: "left", vAlign: "middle" });
        items.push({ type: "label", t: lastT, p: f.alt.bo, text: `ha zászló / háromszög: ${sd} a perem ${f2(f.alt.bo)} kitörésén, cél ${f2(f.alt.boTp)}`, color: "#2962FF", size: 10, align: "left", vAlign: f.dir > 0 ? "above" : "below" }); }
      items.push({ type: "label", t: t0, p: f.lines[1][3], text: `${f.name} · ${f.stat}${f.dir < 0 ? " · short: csak 0,382-ig vagy a gapzárásig" : ""}`, color: col, size: 10, align: "center", vAlign: f.dir > 0 ? "above" : "below" }); }
  }
  if (res.hb) { const b = B[B.length - 1];
    items.push({ type: "label", t: res.hb.t, p: res.hb.dir > 0 ? b.h : b.l, text: `KÉZIFÉK: ${res.hb.x.toFixed(1)}× volumen ${res.hb.dir > 0 ? "fel" : "le"}, rés nélkül – ${res.hb.dir > 0 ? "short" : "long"} most ne`, color: "#FF6D00", size: 12, bold: true, align: "center", vAlign: res.hb.dir > 0 ? "above" : "below" }); }
  return items;
}
