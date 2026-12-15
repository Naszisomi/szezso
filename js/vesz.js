// Élő vészjelző (Zsófi, 2026-12-03 – „a rendszerszintű sokk korai jelei”): a rögzített order flow-ból (orderflow.js vödrei) és
// néhány nyilvános OKX-adatból. MÉG NEM MÉRT – csak jelzés és napló, a kereskedést nem változtatja (múltbeli adat híján a 2 éves
// tesztben nem mérhető; a napló alapján pár hét múlva kiértékelhető, és utána dönthetünk arról, hogy pl. szüneteltesse-e a DCA-lábakat).
//  • Spread: az utolsó 5 perc átlagos spreadje a 24 órás medián hányszorosa (≥ 2× sárga, ≥ 3× piros)
//  • A könyv kiszáradása: a vételi / eladási oldal mélysége ±1 %-on belül (teljes könyv) a 24 órás medián arányában (≤ 60 % sárga, ≤ 40 % piros)
//  • Piaci (taker) nyomás: az utolsó 15 percben az eladások / vételek aránya és a volumen a medián hányszorosa
//  • Open interest: 1 óra alatti változás (≥ 3 % esés sárga, ≥ 5 % piros – kényszerlikvidálás / tömeges zárás)
//  • Sebesség: az utolsó 5 perc elmozdulása a medián hányszorosa (≥ 4× sárga, ≥ 6× piros)
//  • BTC: 15 perc alatti elmozdulás (≥ 1,5 % sárga, ≥ 2,5 % piros)
//  • Stabilcoin: USDC/USDT eltérése 1,00-tól (≥ 0,2 % sárga, ≥ 0,4 % piros)
//  • Funding (HYPE-USDT-SWAP, 8 órás ráta): |ráta| ≥ 0,05 % sárga, ≥ 0,1 % piros
// Összesítés: legalább 2 piros → PIROS, 1 piros vagy legalább 2 sárga → SÁRGA, különben ZÖLD. Az állapotváltások a
// szezso.vesz.log kulcsba kerülnek (a mentéssel együtt mentődik), hogy később kiértékelhető legyen.

import { szezonSor } from "./szezon.js";
import { naptarSor } from "./naptar.js";
const BUCKET = 300000, OKX = "https://www.okx.com/api/v5";
const med = a => { const s = a.filter(x => isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const ext = { usdc: null, usdcT: 0, fund: null, fundT: 0, err: null, busy: false };

async function pollExt() {
  if (ext.busy || typeof fetch === "undefined") return; ext.busy = true;
  try {
    if (Date.now() - ext.usdcT > 60000) { const j = await (await fetch(`${OKX}/market/ticker?instId=USDC-USDT`)).json(), d = j && j.data && j.data[0]; if (d) { ext.usdc = +d.last; ext.usdcT = Date.now(); } }
    if (Date.now() - ext.fundT > 300000) { const j = await (await fetch(`${OKX}/public/funding-rate?instId=HYPE-USDT-SWAP`)).json(), d = j && j.data && j.data[0]; if (d) { ext.fund = +d.fundingRate; ext.fundT = Date.now(); } }
    ext.err = null;
  } catch (e) { ext.err = String(e.message || e); }
  ext.busy = false;
}

const lvl = (v, y, r, up = true) => !isFinite(v) ? 0 : up ? (v >= r ? 2 : v >= y ? 1 : 0) : (v <= r ? 2 : v <= y ? 1 : 0);

export function veszState() {
  const F = globalThis.szezsoFlow; pollExt();
  const out = [], now = Date.now();
  if (F && F.bars) {
    const id = F.insts.map(x => x.instId).find(x => x.startsWith("HYPE") && (F.bars.get(x) || []).filter(b => b.n).length > 24);
    const A = id ? F.bars.get(id).filter(b => now - b.t < 86400000 + BUCKET) : [];
    if (A.length > 24 && now - A[A.length - 1].t < 2 * BUCKET) {   // JAVÍTVA 2026-12-06: régi (a felvétel szünete előtti) vödörből nem jelez
      const L = A[A.length - 1], P = A.slice(0, -1);
      const spr = L.bk ? L.spr / L.bk : NaN, sprM = med(P.filter(b => b.bk).map(b => b.spr / b.bk)), rs = spr / sprM;
      out.push({ k: "Spread", v: isFinite(rs) ? `${rs.toFixed(1)}× a mediánhoz` : "–", s: lvl(rs, 2, 3) });
      const W = A.flatMap(b => b.dwF || []).filter(w => w && w.dB); if (W.length > 10) { const w = W[W.length - 1], mB = med(W.map(x => x.dB[0])), mA = med(W.map(x => x.dA[0]));
        const rB = w.dB[0] / mB, rA = w.dA[0] / mA, r = Math.min(rB, rA);
        out.push({ k: "Könyv ±1 %", v: `vétel ${Math.round(rB * 100)} %, eladás ${Math.round(rA * 100)} % (a mediánhoz)`, s: lvl(r, 0.6, 0.4, false) }); }
      // JAVÍTVA 2026-12-06: csak az utolsó 15 perc vödrei (ha a felvétel szünetelt, a „-3. vödör” órákkal korábbi is lehetett)
      const R = A.filter(b => b.t > L.t - 3 * BUCKET), buy = R.reduce((x, b) => x + b.buy, 0), sell = R.reduce((x, b) => x + b.sell, 0), vM = med(P.map(b => b.buy + b.sell)) * 3, vr = (buy + sell) / vM;
      const sh = buy + sell > 0 ? Math.max(buy, sell) / (buy + sell) : 0, pS = vr >= 3 && sh >= 0.7 ? 2 : vr >= 2 && sh >= 0.65 ? 1 : 0;
      out.push({ k: "Piaci nyomás (15 p)", v: `${sell >= buy ? "eladó" : "vevő"} ${Math.round(sh * 100)} %, volumen ${isFinite(vr) ? vr.toFixed(1) : "–"}×`, s: pS });
      const OI = A.filter(b => b.oi); if (OI.length > 12) { const o1 = OI[OI.length - 1].oi[0], o0 = (OI.find(b => b.t >= OI[OI.length - 1].t - 3600000) || OI[0]).oi[0], ch = (o1 - o0) / o0;
        out.push({ k: "Open interest (1 ó)", v: `${(ch * 100).toFixed(1)} %`, s: lvl(-ch, 0.03, 0.05) }); }
      const mv = Math.abs(L.c - L.o), mvM = med(P.map(b => Math.abs(b.c - b.o))), rm = mv / mvM;
      out.push({ k: "Sebesség (5 p)", v: isFinite(rm) ? `${rm.toFixed(1)}× a mediánhoz (${L.c >= L.o ? "+" : "−"}${(mv / L.o * 100).toFixed(2)} %)` : "–", s: lvl(rm, 4, 6) });
    } else out.push({ k: "Order flow", v: "még kevés az élő adat (kb. 2 óra kell)", s: 0 });
    const bid = F.insts.map(x => x.instId).find(x => x.startsWith("BTC")), B = bid ? (F.bars.get(bid) || []).filter(b => b.n) : [];
    // JAVÍTVA 2026-12-06: a BTC 15 perces mozgása csak folytonos felvételből (eddig a felvétel szünete miatt órák/napok mozgását
    //  mutatta 15 percesnek – pl. „−14,26 %” 2026-12-05 13:40-kor); ha a legutóbbi vödör régebbi 10 percnél, nem számol
    const B15 = B.length ? B.filter(b => b.t > B[B.length - 1].t - 3 * BUCKET) : [];
    if (B15.length >= 2 && now - B[B.length - 1].t < 2 * BUCKET) { const b0 = B15[0], b1 = B15[B15.length - 1], ch = (b1.c - b0.o) / b0.o; out.push({ k: "BTC (15 p)", v: `${ch >= 0 ? "+" : ""}${(ch * 100).toFixed(2)} %`, s: lvl(Math.abs(ch), 0.015, 0.025) }); }
  } else out.push({ k: "Order flow", v: "a rögzítő nem fut", s: 0 });
  if (ext.usdc) { const dv = Math.abs(ext.usdc - 1); out.push({ k: "USDC/USDT", v: ext.usdc.toFixed(4), s: lvl(dv, 0.002, 0.004) }); }
  if (ext.fund != null) out.push({ k: "Funding (8 ó)", v: `${(ext.fund * 100).toFixed(4)} %`, s: lvl(Math.abs(ext.fund), 0.0005, 0.001) });
  const red = out.filter(x => x.s === 2).length, yel = out.filter(x => x.s === 1).length, st = red >= 2 ? 2 : red === 1 || yel >= 2 ? 1 : 0;
  logState(st, out);
  return { st, out, err: ext.err };
}

function logState(st, out) {
  try { const k = "szezso.vesz.log", L = JSON.parse(localStorage.getItem(k) || "[]"), last = L[L.length - 1];
    if (!last || last.st !== st) { L.push({ t: Date.now(), st, sig: out.filter(x => x.s).map(x => `${x.k}: ${x.v}`) }); while (L.length > 2000) L.shift(); localStorage.setItem(k, JSON.stringify(L)); } } catch {}
}

export function veszHtml() {
  const { st, out, err } = veszState(), col = ["#089981", "#E0A800", "#F23645"][st], nm = ["ZÖLD", "SÁRGA", "PIROS"][st];
  const dot = s => `<span style="color:${["#089981", "#E0A800", "#F23645"][s]}">●</span>`;
  return `<div class="card" style="border-left:4px solid ${col};padding:6px 10px;margin:6px 0"><b>Vészjelző (élő): <span style="color:${col}">${nm}</span></b>` +
    ` <span class="muted">– még nem mért, csak jelzés; a kereskedést nem változtatja</span><div style="font-size:90%;margin-top:4px">` +
    out.map(x => `${dot(x.s)} ${x.k}: ${x.v}`).join(" · ") + (err ? ` · <span class="muted">hiba: ${err}</span>` : "") + `</div>` +
    // (2026-12-13) szezonális figyelmeztetés (santa rally / újév) – csak jelzés, a színt (zöld/sárga/piros) nem befolyásolja
    (szezonSor() ? `<div style="font-size:90%;margin-top:4px;color:#2962FF">${szezonSor()}</div>` : "") +
    // (2026-12-15) gazdasági naptár: a legközelebbi esemény várható és előző értékével (24 órán belül, 1 órán belül, most)
    (naptarSor() ? `<div style="font-size:90%;margin-top:4px;color:#E65100">${naptarSor()}</div>` : "") + `</div>`;
}
