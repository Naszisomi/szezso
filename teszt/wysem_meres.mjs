// A Wyckoff-sémakövető (js/engine/wysem.js) mérése önmagában (Zsófi, 2026-12-10: „a Wyckoff külön kategória, nálam rengetegszer
// működött a HYPE-on – a fázisok torzulhatnak időben és árban, de felismerhető”). 2 év HYPE, előretekintés nélkül: minden
// mérési pontban csak az addigi gyertyákat látja (az utolsó 1500 gyertyát), mintha élőben futna.
//  A) a várt következő esemény (ár, irány): eléri-e az ár, mielőtt ugyanakkora távot menne az ellenkező irányba (1:1 → kontroll ~50 %)
//  B) az idő: ha elérte, a vetített időhöz képest mikor (arány)
//  C) a séma iránya (akkumuláció / re-akkumuláció = fel, (re)disztribúció = le): a záró +N gyertya múlva, a véletlen kontrollhoz képest
// Csoportok: idősík, a várt esemény neve, illeszkedés (d), félév. Az egymás utáni mérési pontok átfedhetnek (ugyanaz a helyzet
// többször) – ezért a „helyzetek” száma (a várt esemény ára/neve változásai) is ki van írva.
// Használat: node teszt/wysem_meres.mjs  → /tmp/wysem_meres.json + táblázatok
import fs from "fs";
import { wyckoffSchemaAll } from "../js/engine/wysem.js";
const D = JSON.parse(fs.readFileSync(new URL("../data/h24-hype.json", import.meta.url))), b5 = D.b5;
const SPLIT = Date.parse("2025-12-01");
const rows = [];
for (const [tf, ms, step, fwd] of [["1h", 36e5, 4, 24], ["4h", 144e5, 1, 12], ["1D", 864e5, 1, 7]]) {
  const B = []; for (const r of b5) { const t = r[0] - (r[0] % ms), x = B[B.length - 1];
    if (x && x.t === t) { x.h = Math.max(x.h, r[2]); x.l = Math.min(x.l, r[3]); x.c = r[4]; x.v += r[5]; } else B.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }); }
  B.pop();
  for (let i = 120; i < B.length - 2; i += step) {
    let m; try { m = wyckoffSchemaAll(B.slice(Math.max(0, i - 1500), i + 1), [], ms / 1000); } catch (e) { continue; }
    const p0 = m && m.per.find(x => x.best.tf === tf); if (!p0) continue;
    const c0 = B[i].c, row = { tf, i, t: B[i].t, h: B[i].t < SPLIT ? 1 : 2, grp: p0.best.grp, dir: p0.best.dir, at: p0.best.at, cur: p0.best.cur.e || p0.best.cur.k, d: p0.best.d, sch: p0.best.name };
    // C) iránypróba: a séma iránya, +fwd gyertya
    const j = Math.min(B.length - 1, i + fwd); row.ret = (B[j].c / c0 - 1) * 100; row.dirRet = row.dir * row.ret;
    // A/B) a várt esemény
    if (p0.proj && isFinite(p0.proj.p)) {
      const p = p0.proj.p, up = p > c0, dist = Math.abs(p - c0), opp = up ? c0 - dist : c0 + dist, dt = Math.max(ms, p0.proj.t - B[i].t);
      row.ev = p0.proj.e; row.evk = p0.proj.k; row.p = p; row.pt = p0.proj.t; row.distPct = dist / c0 * 100; row.kOk = (p0.proj.k === "H") === up;   // a vetített ár a várt irányban van-e
      let res = null, tHit = null; const lim = Math.min(B.length, i + 1 + Math.ceil(4 * dt / ms) + 5);
      for (let k = i + 1; k < lim; k++) { const hitT = up ? B[k].h >= p : B[k].l <= p, hitO = up ? B[k].l <= opp : B[k].h >= opp;
        if (hitT && hitO) { res = 0; break; } if (hitT) { res = 1; tHit = B[k].t; break; } if (hitO) { res = 0; break; } }
      row.hit = res; row.tRatio = tHit ? (tHit - B[i].t) / dt : null;
    }
    rows.push(row);
  }
}
fs.writeFileSync("/tmp/wysem_meres.json", JSON.stringify(rows));
// kontroll: véletlen időpontok iránya ugyanazon az idősíkon (a C-hez): az átlagos +fwd hozam és annak abszolútértéke
const pct = x => (100 * x).toFixed(0) + "%", f2 = x => x.toFixed(2);
for (const tf of ["1h", "4h", "1D"]) {
  const R = rows.filter(r => r.tf === tf); if (!R.length) continue;
  const base = R.reduce((s, r) => s + r.ret, 0) / R.length;
  console.log(`\n==== ${tf}  (mérési pont ${R.length}; átlagos hozam a következő szakaszban, irány nélkül: ${f2(base)} %)`);
  const A = R.filter(r => r.hit != null && r.kOk);
  const hs = g => { const n = g.length, w = g.filter(r => r.hit === 1).length, h1 = g.filter(r => r.h === 1), h2 = g.filter(r => r.h === 2);
    const hr = a => a.length ? pct(a.filter(r => r.hit === 1).length / a.length) : "–"; const tr = g.filter(r => r.tRatio != null).map(r => r.tRatio).sort((a, b) => a - b);
    const sit = new Set(g.map(r => r.ev + "|" + Math.round(Math.log(r.distPct + 1) * 10) + "|" + Math.floor(r.t / 864e5 / 3))).size;
    return `n ${String(n).padStart(4)} (~${sit} helyzet)  elérte ${pct(w / (n || 1))}  (félév: ${hr(h1)} / ${hr(h2)})  idő-arány medián ${tr.length ? f2(tr[tr.length >> 1]) : "–"}  táv ${f2(g.reduce((s, r) => s + r.distPct, 0) / (n || 1))} %`; };
  console.log("A) a várt következő esemény árát eléri-e előbb, mint ugyanannyit az ellenkező irányba (kontroll ≈ 50 %)");
  console.log("   mind            " + hs(A));
  for (const [nm, f] of [["jó illeszkedés (d < 0,05)", r => r.d < 0.05], ["közepes (0,05–0,1)", r => r.d >= 0.05 && r.d < 0.1], ["laza (≥ 0,1)", r => r.d >= 0.1]]) console.log("   " + nm.padEnd(26) + hs(A.filter(f)));
  for (const [nm, f] of [["felfelé vár (csúcs)", r => r.evk === "H"], ["lefelé vár (alj)", r => r.evk === "L"]]) console.log("   " + nm.padEnd(26) + hs(A.filter(f)));
  const evs = {}; for (const r of A) (evs[r.ev] = evs[r.ev] || []).push(r);
  for (const [e, g] of Object.entries(evs).sort((a, b) => b[1].length - a[1].length)) if (g.length >= 15) console.log("   esemény: " + e.padEnd(16) + hs(g));
  console.log("C) a séma iránya: az ár a következő szakaszban (a séma irányába mérve, %; kontroll = 0 körül)");
  const cs = g => { const n = g.length, m = g.reduce((s, r) => s + r.dirRet, 0) / (n || 1), w = g.filter(r => r.dirRet > 0).length / (n || 1), h1 = g.filter(r => r.h === 1), h2 = g.filter(r => r.h === 2);
    const mm = a => a.length ? f2(a.reduce((s, r) => s + r.dirRet, 0) / a.length) : "–"; return `n ${String(n).padStart(4)}  átlag ${f2(m)} %  jó irány ${pct(w)}  (félév: ${mm(h1)} / ${mm(h2)})`; };
  for (const g of ["akkumuláció", "re-akkumuláció", "disztribúció", "redisztribúció"]) console.log("   " + g.padEnd(16) + cs(R.filter(r => r.grp === g)));
  console.log("   jó illeszkedés  " + cs(R.filter(r => r.d < 0.05)));
}
