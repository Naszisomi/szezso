// 8 JELES RENDSZER a robotban (Zsófi 2026-12-27 03:01: „Építsd be.") – alapból KI: amíg nincs PIN-nel bekapcsolva, a robotban semmi nem változik.
//  állapot (S.n8.mod): "ki" · "proba" (papíron fut, a tőzsdére semmi nem megy) · "el" (él) · "kifut" (új kör nem nyílik, a nyitottak a szabályaik szerint zárnak)
//  A döntés a js/nyolc.js-ben van (ugyanaz fut a visszajátszásban). Itt: gyertyák etetése, a tőzsdei töltések átvezetése, a körök átadása a robot szokásos rendelés-egyeztetésének.
import { Jelek, Nyolc, ALAP, JELNEV, M5, DAY } from "../js/nyolc.js";
import { kardSzintek } from "../js/kor-szint.js";
import { FormaFigyelo } from "../js/engine/zsreteg.js";
import { OsszFigyelo, kulsoJel } from "../js/engine/osszecsen.js";
import { egeszKep } from "../js/engine/egeszkep.js";
import { runEngine, ctxInfo } from "../js/engine/index.js";
export const N8ID = 900000;
// Zsófi elfogadott beállítása (2026-12-27 04:08–04:21): rács ki, utolsó DCA ×1,5, legkisebb belépő 10 HYPE, méret ×1,5, 4. DCA ×1 – a Robot fülön PIN-nel átírható
export const N8ALAP = { racs: false, utolso: 1.5, minb: 10, szorzo: 1.5, neg: 1 };
const f3 = x => (+x).toFixed(3), old = d => d > 0 ? "LONG" : "SHORT";
export class NyolcRobot {
  constructor({ base, S, sub, log = () => {}, ment = () => {} }) { this.base = base; this.S = S; this.sub = sub; this.log = log; this.ment = ment; this.J = null; this.R = null; this.tJ = 0; this.kesz = []; }
  get n() { return this.S.n8 || (this.S.n8 = { mod: "ki" }); }
  get fut() { return this.n.mod !== "ki"; }
  get el() { return this.n.mod === "el" || this.n.mod === "kifut"; }
  // a jelek újraépítése a kétéves előzményből + a robot saját gyertyáiból, legfeljebb `ig` nyitású gyertyáig
  epit(b5, ig) { const B = this.base.b5, T0 = B[0][0], sor = x => [x.t, x.o, x.h, x.l, x.c, x.v], veg = B[B.length - 1][0]; this.J = new Jelek({ d1: this.base.d1.filter(x => x[0] < Math.floor(T0 / DAY) * DAY), h4: this.base.b4h.filter(x => x[0] + 144e5 <= T0) }); this.pc = null; this.formaEpit(b5, ig);
    const megy = b => { if (b[0] > ig) return; if (b[0] > ig - 5 * 36e5) this.J.szf = kardSzintek; this.J.be(b); this.pc = b[4]; this.tJ = b[0]; }; for (const b of B) megy(b); for (const x of b5) if (x.t > veg) megy(sor(x)); }
  // vonal → forma → CRT → irány figyelése (Zsófi, 2026-12-28 13:11): csak kiírás és üzenet, a kereskedésbe nem szól bele; hibája nem állíthatja meg a robotot
  formaEpit(b5, ig) { this.F = null; try { const F = new FormaFigyelo(), B = this.base.b5, tol = Math.floor((ig - 120 * DAY) / DAY) * DAY, x5 = x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4] }); for (const x of this.base.d1) if (x[0] < Math.max(tol, B[0][0])) F.nap(x5(x)); const veg = B[B.length - 1][0]; let nap = null; for (const x of B) { if (x[0] > ig) break; if (x[0] >= tol) { if (nap) { F.nap(nap); nap = null; } F.be(x5(x)); continue; } const k = Math.floor(x[0] / DAY) * DAY; if (this.base.d1.length && this.base.d1[this.base.d1.length - 1][0] >= k) continue; if (!nap || nap.t !== k) { if (nap) F.nap(nap); nap = { ...x5(x), t: k }; } else { nap.h = Math.max(nap.h, x[2]); nap.l = Math.min(nap.l, x[3]); nap.c = x[4]; } } for (const x of b5) if (x.t > veg && x.t <= ig) F.be(x); this.F = F; const O = new OsszFigyelo(); O.kepF = egeszKep; O.motor = (b, d) => { const c = runEngine({ bars: b, barSec: 900, daily: d, layers: {}, tick: 0.001, plan: false }).ctx; return kulsoJel(c, ctxInfo(c, b), b, b[b.length - 1].t + 9e5); }; const o0 = ig - 60 * DAY; for (const x of B) if (x[0] >= o0 && x[0] <= ig) O.be({ ...x5(x), v: x[5] }); for (const x of b5) if (x.t > veg && x.t <= ig) O.be(x); this.O = O; } catch (e) { this.log("figyelmeztetés", "formafigyelő: " + e.message); } }
  formaBe(x) { if (!this.F) return; try { this.F.be(x); if (this.O) this.O.be(x); } catch (e) { this.F = null; this.log("figyelmeztetés", "formafigyelő: " + e.message); } }
  // menet közben állítható (PIN): csak az ÚJ körökre hat, a nyitott kör a nyitásakori létráját viszi végig; az utolsó állás megmarad ki- és bekapcsoláskor is
  get beall() { return { ...N8ALAP, ...(this.S.n8b || {}) }; }
  allit(b) { const H = { utolso: [1, 2], minb: [5, 60], szorzo: [0.5, 2], neg: [0, 2] }, uj = {}; for (const [k, v] of Object.entries(b || {})) { if (k === "racs" && typeof v === "boolean") uj.racs = v; else if (H[k] && +v >= H[k][0] && +v <= H[k][1]) uj[k] = +v; else return `${k}: nem megengedett érték (${H[k] ? H[k].join("–") : "ismeretlen beállítás"})`; } if (!Object.keys(uj).length) return "nincs mit állítani"; this.S.n8b = { ...(this.S.n8b || {}), ...uj }; if (this.R) { Object.assign(this.R.o, this.parok()); this.R.kint = null; if ("racs" in uj) this.R.od = uj.racs && this.pc > 0 ? this.R.racsRend(this.pc) : null; } return this.ment(), ""; }
  parok() { const b = this.beall, e0 = this.n.alap || ALAP.e0; return { racs: b.racs, neg: b.neg, utolso: b.utolso, szorzo: b.szorzo, maxb: 200 * b.szorzo, maxl: 3000 * b.szorzo, minb: b.minb * Math.min(1, e0 / ALAP.e0) }; }
  ujMotor(eq, upl) { this.R = new Nyolc({ jelek: this.J, o: { ...ALAP, ...this.parok() }, penz: eq - upl, kerek: 0.1 }); this.R.leb = upl; }
  // mod: "proba" | "el" | "kifut" | "ki"; hiba esetén szöveget ad vissza
  valt(mod, { eq, upl = 0, regi = 0, kartyak = [] }) { const n = this.n; if (mod === n.mod) return "már ebben az állapotban van"; const nyitott = this.R ? this.R.elo().length : (n.motor?.korok || []).filter(k => !k.ures).length;
    if (mod === "kifut") { if (n.mod !== "el") return "csak az élő rendszer futtatható ki"; n.mod = "kifut"; return this.ment(), ""; }
    if (mod === "ki") { if (this.el && nyitott) return `még ${nyitott} köre nyitva van – előbb zárd le őket, vagy válaszd a „kifut” állapotot`; this.S.n8 = { mod: "ki" }; this.R = null; return this.ment(), ""; }
    if (mod === "el" && n.mod === "kifut") { n.mod = "el"; return this.ment(), ""; }
    if (mod === "el" && regi > 0) return `${regi} régi kör van nyitva – előbb azokat zárd le, különben a két rendszer egymásra kereskedne`;
    if (!(eq > 0)) return "nincs friss egyenleg"; this.S.n8 = { mod, tol: Date.now(), alap: eq, papir: mod === "proba" ? { penz: eq } : null, kartyak }; this.R = null; return this.ment(), ""; }
  // fills: a legutóbbi lépés óta teljesült saját megbízások az OKX-ről [{clOrdId, fillSz, ts}]; nemNyit: szünet / vészleállítás / esemény-szünet
  lep({ bars5, price, eq, upl, fills = [], nemNyit = false, zarat = [] }) { if (!this.fut) return null; const n = this.n, b5 = bars5, last = b5[b5.length - 1]; if (!last) return null;
    if (!this.R) { const m = n.motor, ig = m ? m.tJ : last.t; if (!this.J || this.tJ !== ig) this.epit(b5, ig); this.ujMotor(n.papir ? n.papir.penz : eq, n.papir ? 0 : upl); if (m) { this.R.tolt(m); if (n.papir) this.R.penz = n.papir.penz; } this.kesz = n.kesz || []; }
    const R = this.R, J = this.J; J.szf = kardSzintek; R.nap = this.kesz;
    let i0 = b5.length; while (i0 > 0 && b5[i0 - 1].t > this.tJ) i0--; for (const x of b5.slice(i0)) { const b = [x.t, x.o, x.h, x.l, x.c, x.v];
      R.holt = R.elT !== x.t;   // ennek a gyertyának az elején a robot nem futott: nem voltak kint a limitek, így nem is számolunk töltést – csak azt, ami a tőzsdén tényleg teljesült
      R.nemNyit = R.holt || nemNyit || n.mod === "kifut";
      if (this.el) { const by = new Map(); for (const f of fills) if (+f.ts < x.t + M5) by.set(f.clOrdId, (by.get(f.clOrdId) || 0) + +f.fillSz); R.valodi = new Set(Object.entries(n.kiadva || {}).filter(([id, v]) => (by.get(id) || 0) >= v.sz * 0.98 && !v.volt && (v.volt = 1)).map(([, v]) => v.k)); }
      for (const m of zarat) if (m.p > 0 && m.lim && !m.kesz && m.T < x.t + M5) this.reszKonyv(m, Math.max(x.t, m.T), price);   // limiten teljesült részzárás: a saját gyertyájában, a TP előtt
      R.lep(b, this.pc ?? x.o); R.holt = false; J.be(b); this.formaBe(x); this.pc = x.c; this.tJ = x.t; }
    // kézi körzárás (Robot fül, PIN)
    for (const m of zarat) if (!m.kesz) this.reszKonyv(m, last.t, price);
    if (!n.papir) { R.penz = eq - upl; R.leb = upl; } else { n.papir.penz = R.penz; R.leb = R.elo().reduce((s, k) => s + k.lebego(price), 0); }
    R.nemNyit = nemNyit || n.mod === "kifut"; const t = last.t + M5; R.elokeszit(t, price, last.c); this.belepok = R.nemNyit ? (R.kint = {}, []) : R.belepokMerettel(t, price);
    this.kesz = R.nap = [...R.korok.map(k => k.log), ...this.kesz.filter(l => !R.korok.some(k => k.id === l.id)).slice(-60)].sort((a, b) => a.id - b.id); n.kesz = this.kesz; n.motor = { ...JSON.parse(JSON.stringify(R.ment())), tJ: this.tJ };
    const ki = { trades: this.kesz.filter(l => !l.ures).map(l => this.tukor(l)), pend: this.belepok.filter(x => x.q >= 0.1).map(x => ({ tid: `nyh:n8${x.nm}${x.d > 0 ? "l" : "s"}`, dir: x.d, px: +x.p.toFixed(3), qty: x.q, sub: this.sub, n8: true, why: `8 jel ${old(x.d)} – ${JELNEV[x.nm]} belépője ${f3(x.p)}` })) }; this.ment(); return ki; }
  reszKonyv(m, t, price) { const R = this.R; m.kesz = 1; for (const k of [...R.korok]) if (k.d === m.dir && this.t0(k) === m.t0) { const Q0 = k.Q, s0 = k.s, q = m.q > 0 && m.q < Q0 - 0.05 ? m.q : Q0; R.zar(k, Math.max(t, k.t), m.p || price, q, m.lim ? "részzárás limiten" : q < Q0 ? "kézi részzárás" : "kézi zárás"); if (q < Q0) { k.s = s0; k.qe *= k.Q / Q0; } } }
  mindZar(ar) { if (!this.R) return; for (const k of [...this.R.korok]) this.R.zar(k, Math.max(this.tJ, k.t), ar, k.Q, "mindent lezár"); this.n.motor = { ...JSON.parse(JSON.stringify(this.R.ment())), tJ: this.tJ }; this.ment(); }
  // (2026-12-29 12:49, Zsófi: „A mostani long dcaja is 64.5 felett kellene legyen”) a nyitott kör SORON KÖVETKEZŐ DCA-jának áthelyezése (PIN); a méret, a mélyebb DCA-k és a TP szabálya marad. Hiba esetén szöveg, különben ""
  dcaAthelyez({ t0, dir, p, price }) { if (!this.R) return "a 8 jeles rendszer épp indul"; const k = this.R.korok.find(x => !x.ures && x.nm !== "racs" && x.d === dir && this.t0(x) === t0); if (!k) return "ez nem a 8 jeles rendszer nyitott köre";
    if (k.n >= k.lab.length || k.van4) return "ennek a körnek nincs áthelyezhető DCA-ja"; if (!(p > 0) || !(price > 0) || p / price < 0.5 || p / price > 2) return "hibás ár"; if (!(dir * (price - p) > price * 0.003)) return `túl közel van a mostani árhoz (${price}), vagy rossz oldalon`;
    if (!(dir * (k.atl - p) > k.atl * 0.005)) return `nem javítaná az átlagárat (${k.atl.toFixed(3)})`; const kov = k.lab[k.n + 1]; if (kov > 0 && !(dir * (p - kov) > p * 0.005)) return `túl közel van a következő DCA-hoz (${kov.toFixed(3)})`;
    k.lab[k.n] = +p.toFixed(3); this.n.motor = { ...JSON.parse(JSON.stringify(this.R.ment())), tJ: this.tJ }; this.ment(); return ""; }
  // (2026-12-30 07:25, Zsófi: „A maradèk tpje 81.3”) a nyitott kör egész maradékának TP-je egy megadott áron (PIN); p = 0: vissza a jel TP-jére. A DCA-k és a beállított részzárás marad. Hiba esetén szöveg, különben ""
  tpAllit({ t0, dir, p, price }) { if (!this.R) return "a 8 jeles rendszer épp indul"; const k = this.R.korok.find(x => !x.ures && x.nm !== "racs" && x.d === dir && this.t0(x) === t0); if (!k) return "ez nem a 8 jeles rendszer nyitott köre"; if (!(price > 0)) return "nincs friss ár";
    const most = this.R.kiK(k).find(x => x.k === "tp"); if (most && !(dir * (most.p - price) > price * 0.002)) return `az ár (${price}) épp a mostani TP-nél (${most.p.toFixed(3)}) jár`;
    if (p === 0) { if (!k.ktp) return "most is a jel TP-je él"; const r = k.ktp; k.ktp = null; k.ktpR = null; const j = this.R.kiK(k).find(x => x.k === "tp"); if (j && !(dir * (j.p - price) > price * 0.002)) { k.ktp = r; return `a jel TP-jén (${j.p.toFixed(3)}) az ár már túl van – ehhez a „Kör zárása most” kell`; } }
    else { if (!(p > 0) || p / price < 0.5 || p / price > 2) return "hibás ár"; if (!(dir * (p - k.atl) > k.atl * 0.0015)) return `nem lenne nyereséges (átlagár ${k.atl.toFixed(3)}, a díjakkal együtt)`; if (!(dir * (p - price) > price * 0.002)) return `túl közel van a mostani árhoz (${price}), vagy rossz oldalon`; k.ktp = +p.toFixed(3); k.ktpR = null; }
    this.n.motor = { ...JSON.parse(JSON.stringify(this.R.ment())), tJ: this.tJ }; this.ment(); return ""; }
  t0(k) { return (k.log ? k.log.f[0][0] : k.f[0][0]) + (k.id % 997); }
  // egy kör a robot szokásos alakjában (üzenetek, Robot fül, rendelés-egyeztetés)
  tukor(l) { const k = this.R.korok.find(k => k.id === l.id), R = this.R, w = `8 jel: ${JELNEV[l.nm]}`, dij = (p, q) => p * q * 0.0002; let Q = 0, C = 0; const fills = l.f.map(([t, p, q], i) => { Q += q; C += p * q; return { t: t + (i ? 0 : l.id % 997), p, qty: q, why: i ? `DCA${i}` : "belépő", fee: dij(p, q) }; }), exits = l.e.map(([t, p, q, mi, h]) => ({ t, p, qty: q, why: `8 jel: ${mi}`, pnl: h, fee: dij(p, q) }));
    const dca = k ? R.dcaK(k) : [], K = k ? R.kiK(k) : [], tp = K.find(x => x.k === "tp"), st = K.find(x => x.k !== "tp"), n0 = k ? k.n + 1 : fills.length, u = l.f[0][2];
    return { id: N8ID + l.id, n8: true, acc: "SB", sub: this.sub, dir: l.d, window: w, wkey: "n8" + l.id, state: k ? "aktív" : "zárt", from: l.f[0][0], day: l.f[0][0], unit: u, filled: n0, legs: [...Array.from({ length: n0 }, (_, i) => ({ p: fills[i]?.p ?? fills[fills.length - 1].p, units: (fills[i]?.qty ?? 0) / u, why: i ? `DCA${i}` : "belépő" })), ...dca.map(x => ({ p: +x.p.toFixed(3), units: x.q / u, why: `DCA${x.n + 1}` }))],
      qty: Q, cost: C, avg: k ? k.atl : C / Q, open: k ? +k.Q.toFixed(4) : 0, fills, exits, fees: [...fills, ...exits].reduce((s, x) => s + x.fee, 0), realized: exits.reduce((s, x) => s + x.pnl, 0), closeT: k ? null : exits[exits.length - 1]?.t ?? null, tpHit: [], tpLog: [],
      tp: tp ? { p: +tp.p.toFixed(3), why: (tp.kezi ? "kézi TP (PIN)" : tp.iv ? "a tiszta ív célja" : "a jel TP-je") + (k.ktpR && !tp.kezi ? ` – a kézi ${k.ktpR} a DCA-nál lekerült` : "") } : null, tpq: tp ? tp.q : null, stop: st ? +st.p.toFixed(3) : null, stopW: st ? (st.k === "minusz" ? "mínuszos zárás (12 % az utolsó DCA alatt)" : "maradék az átlagnál") : null, why: `${w} – belépő ${f3(l.f[0][1])}` }; }
  // a kiküldött megbízások azonosítói → melyik szint; a töltések ebből kerülnek vissza a körökbe
  kiad(orders, idOf, ctVal) { const m = {}, regi = this.n.kiadva || {}; for (const o of orders) { if (!o.n8 || o.hir || o.stop || o.kind === "P") continue; const id = idOf(o), k = o.kind === "T" ? "T" + (+o.tid - N8ID) : /^nyh/.test(o.tid) ? "E" + o.tid.replace(/^nyh:n8/, "").replace(/l$/, "+").replace(/s$/, "-") : "L" + (+o.tid - N8ID) + ":" + (+o.kind.slice(1) - 1); m[id] = { k, sz: Math.round(o.qty / ctVal), t: Date.now() }; }
    for (const [id, v] of Object.entries(regi)) if (!m[id] && Date.now() - (v.t || 0) < 9e5) m[id] = v; this.n.kiadva = m; }
  allapot(price) { if (!this.fut || !this.R) return { mod: this.n.mod, beall: this.beall }; const R = this.R; return { mod: this.n.mod, beall: this.beall, tol: this.n.tol, penz: +R.penz.toFixed(0), korok: R.elo().map(k => ({ nm: JELNEV[k.nm], d: k.d, q: +k.Q.toFixed(1), a: +k.atl.toFixed(3), n: k.n, leb: +k.lebego(price).toFixed(1) })), belepok: (this.belepok || []).map(x => ({ nm: JELNEV[x.nm], d: x.d, p: +x.p.toFixed(3), q: x.q, ok: x.ok })), zart: this.kesz.filter(l => l.e.length && !R.korok.some(k => k.id === l.id)).length, formak: this.formaAll(price) }; }
  // a nehéz olvasat (kb. negyed–fél másodperc, 15 percenként egyszer) a megbízások UTÁN fut, hogy a limiteket ne késleltesse
  formaFrissit(price) { if (this.O) try { this.O.allapot(); } catch (e) { this.log("figyelmeztetés", "formaolvasat: " + e.message); } return this.formaAll(price); }
  formaAll(price) { if (!this.F) return null; try { return { most: this.F.allapot(price), tor: this.F.tor.slice(-6), ossz: this.O ? this.O.r : [], kep: this.O ? this.O.kep || null : null }; } catch { return null; } }
}
