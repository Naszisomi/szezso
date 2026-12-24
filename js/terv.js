// Heti terv (2026-12-15, Zsófi: „Így kell nézni a piacot … összességében” – „De ebből mit tud látni a progi?” – „Igen.”)
// Egy panelben, előre: IDŐ (heti ICT-profil, Gann-napok, gazdasági adatok várható értékkel) + ÁR (az Egyezés-szintek, a nagy
// formák célegyezése, a dinamikus vonalak szintje előre) + BTC-irány → napokra bontott terv, long- és short-zónával.
// Minden tervet elment (naponta egyszer magától, és gombbal), és a régieket kiértékeli: elérte-e az ár a zónát, és onnan merre ment.
// CSAK JELZÉS: a kereskedést nem változtatja.
import { kovetkezo } from "./naptar.js";

const HU = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", weekday: "long", month: "2-digit", day: "2-digit" });
const HUT = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const dayKey = t => new Date(t + 3600000).toISOString().slice(0, 10);   // budapesti nap (téli idő)
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const LS = "szezso.tervek";
const load = () => { try { return JSON.parse(localStorage.getItem(LS) || "[]"); } catch { return []; } };
const store = a => { try { localStorage.setItem(LS, JSON.stringify(a.slice(-300))); } catch {} };

// BTC-irány az 1h gyertyákból: 24 órás változás és a záró az EMA20 fölött/alatt
export function btcDir(bars) {
  if (!bars || bars.length < 30) return null; const n = bars.length, c = bars[n - 1].c, c24 = bars[Math.max(0, n - 25)].c;
  let e = bars[n - 30].c; for (let i = n - 29; i < n; i++) e = e + (bars[i].c - e) * 2 / 21;
  const ch = c / c24 - 1, dir = ch < -0.01 && c < e ? -1 : ch > 0.01 && c > e ? 1 : 0;
  return { dir, ch, txt: `${dir < 0 ? "gyenge" : dir > 0 ? "erős" : "semleges"} (24 óra: ${(ch * 100).toFixed(1)} %, az 1h EMA20 ${c < e ? "alatt" : "fölött"})` };
}

// árzónák: az Egyezés-szintek (≥ 5 tényező) és a nagy formák célegyezése, a dinamikus vonalak mostani szintjével pontozva
function zonesOf(info, P, atr) {
  const Z = [];
  for (const g of info.cf || []) Z.push({ lo: g.p, hi: g.p, sc: g.n, why: [`Egyezés ${g.n} tényező (${(g.codes || []).slice(0, 6).join(", ")})`] });
  const B = info.big;
  if (B) { for (const z of B.zones) Z.push({ lo: z.lo, hi: z.hi, sc: z.n * 2, why: [`célegyezés ${z.n} forma (${z.tfs.join(", ")})`] });
    // (Zsófi, 2026-12-15) 2 érintésű, képződő vonal: a 3. érintésnél a nagyobb idősíkú (4h / 1D) valószínűleg megtart, a kisebb (1h) inkább áttörik
    for (const l of B.lines) Z.push({ lo: l.at[0], hi: l.at[0], sc: l.third === "tart" ? l.w / 2 + 1 : l.third === "áttöri" ? l.w / 4 : l.w / 2,
      why: [`${l.tf} ${l.side > 0 ? "felső" : "alsó"} ${l.base ? "alapvonal" : "vonal"} (${l.n} érintés${l.broken ? ", áttört – visszateszt" : ""}${l.third ? ", 3. érintés: valószínűleg " + l.third : ""})`] }); }
  // Mintakép: a kész minták belépő zónája erős zóna, a TP-k célzónák (Zsófi: „A minták adják meg a belépő, dca, tp zónáját”)
  const TFW = { "1D": 8, "4h": 4, "1h": 2, "15m": 1, "5m": 0.5 };
  for (const { tf, r } of info.mk || []) for (const m of r) { if (!m.done && m.k < m.K - 1) continue; const w = TFW[tf] || 1;
    Z.push({ lo: m.zones.entry[0], hi: m.zones.entry[1], sc: 2 + w, why: [`${tf} ${m.name} belépő zóna (${m.done ? "kész" : "képződik"}, ${Math.round(m.sim * 100)} %)`] });
    for (const [k, p] of m.zones.tp.entries()) Z.push({ lo: p, hi: p, sc: w / 2, why: [`${tf} ${m.name} TP${k + 1}`] }); }
  // Elliott-útvonal céljai (a fő számolás): az útvonal pontjai is zónák
  const E = (info.ew2 || [])[0]; if (E) for (const q of E.path.slice(1)) Z.push({ lo: q.p, hi: q.p, sc: 3, why: [`Elliott ${q.txt}`] });
  Z.sort((a, b) => a.lo - b.lo); const M = [];
  for (const z of Z) { const m = M[M.length - 1]; if (m && z.lo - m.hi <= 0.35 * atr && z.hi - m.lo <= 0.8 * atr && (m.hi < P) === (z.lo < P)) { m.hi = Math.max(m.hi, z.hi); m.sc += z.sc; m.why.push(...z.why); } else M.push({ ...z, why: [...z.why] }); }
  const pick = (arr) => arr.filter(z => z.sc >= 5).slice(0, 3);
  return { above: pick(M.filter(z => z.lo > P).sort((a, b) => a.lo - b.lo)), below: pick(M.filter(z => z.hi < P).sort((a, b) => b.hi - a.hi)) };
}

export function hetiTerv(info, bars, btcBars) {
  if (!info || !bars || !bars.length) return null;
  const P = bars[bars.length - 1].c, now = bars[bars.length - 1].t;
  let atr = 0; for (let i = Math.max(1, bars.length - 14); i < bars.length; i++) atr += Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c)); atr /= Math.min(13, bars.length - 1) || 1;
  const Z = zonesOf(info, P, atr), btc = btcDir(btcBars), W = info.weekRest, ev = kovetkezo(20, now);
  const days = [];
  for (let k = 0; k < 7; k++) { const t = now + k * 86400000, dk = dayKey(t), wd = new Date(t + 3600000).getUTCDay();
    const g = (info.gannWeek || []).find(x => dayKey(x.t + 43200000) === dk), e = ev.filter(x => dayKey(x.t) === dk);
    // a heti profil a hátralévő NY-napokra ad irányt (H–P); a mai nap a profil neve szerint
    let pdir = null; if (W && W.restPath && wd >= 1 && wd <= 5) { const idx = wd - 1 - (W.days || 0); if (idx >= 0 && idx < W.restPath.length) pdir = W.restPath[idx]; }
    days.push({ t, dk, wd, gann: g ? { w: g.w, strong: g.strong, why: g.why } : null, ev: e.map(x => ({ t: x.t, nev: x.nev, r: x.r })), pdir }); }
  const lead = info.big && info.big.lead || null;
  const bias = (W && W.dir) || (info.bias && info.bias.dir) || 0, bdir = (info.big && info.big.dirs) ? Math.sign(info.big.dirs.wFel - info.big.dirs.wLe) : 0;
  const longZ = Z.below[0] || null, shortZ = Z.above[0] || null;
  return { t: now, dk: dayKey(now), P, atr, bias, bdir, week: W && W.top ? { name: W.top.name, p: W.top.p, dir: W.top.dir, text: W.top.text } : null,
    btc, Z, longZ, shortZ, days, lead, ew: (info.ew2 || []).slice(0, 2), mk: info.mk || [], cross: (info.big && info.big.cross) || [], sum: info.big && info.big.sum, wy: info.wy ? { type: info.wy.type, phase: info.wy.phase } : null };
}

// mentés naponta egyszer magától (az első számításkor), gombbal bármikor
export function tervMent(key, T, force = false) {
  if (!T) return false; const a = load();
  if (!force && a.some(x => x.key === key && x.dk === T.dk)) return false;
  a.push({ key, t: T.t, dk: T.dk, P: T.P, atr: T.atr, bias: T.bias, week: T.week, btc: T.btc && T.btc.dir, longZ: T.longZ && { lo: T.longZ.lo, hi: T.longZ.hi, sc: T.longZ.sc }, shortZ: T.shortZ && { lo: T.shortZ.lo, hi: T.shortZ.hi, sc: T.shortZ.sc }, kezi: force });
  store(a); return true; }

// kiértékelés: a mentés után 48 órán belül elérte-e az ár a zónát, és az érintés után 24 órán belül mennyit ment a zóna irányába
export function tervErtekel(key, bars) {
  const out = [];
  for (const s of load().filter(x => x.key === key && x.t < bars[bars.length - 1].t - 3600000).slice(-14)) {
    const r = { dk: s.dk, P: s.P, kezi: s.kezi };
    for (const [k, z, d] of [["long", s.longZ, 1], ["short", s.shortZ, -1]]) { if (!z) continue;
      const lv = d > 0 ? z.hi : z.lo, w = bars.filter(b => b.t > s.t && b.t <= s.t + 48 * 3600000), i = w.findIndex(b => d > 0 ? b.l <= lv : b.h >= lv);
      if (i < 0) { r[k] = { hit: false }; continue; }
      const aft = bars.filter(b => b.t > w[i].t && b.t <= w[i].t + 24 * 3600000), best = aft.length ? (d > 0 ? Math.max(...aft.map(b => b.h)) - lv : lv - Math.min(...aft.map(b => b.l))) : 0,
        worst = aft.length ? (d > 0 ? lv - Math.min(...aft.map(b => b.l)) : Math.max(...aft.map(b => b.h)) - lv) : 0;
      r[k] = { hit: true, t: w[i].t, best, worst }; }
    out.push(r); }
  return out; }

export function tervHtml(T, f, evals) {
  if (!T) return `<p class="muted">Heti terv: adatok betöltése…</p>`;
  const ar = d => d > 0 ? "↑" : d < 0 ? "↓" : "↔", cl = d => d > 0 ? "up" : d < 0 ? "dn" : "";
  const zt = z => z ? `<b>${f(z.lo)}${z.hi !== z.lo ? "–" + f(z.hi) : ""}</b> (pont ${Math.round(z.sc)}: ${esc([...new Set(z.why)].slice(0, 4).join(" · "))})` : "–";
  const o = [`<h3>Heti terv – előre, napokra bontva</h3>`];
  o.push(`<p>Ár most <b>${f(T.P)}</b> · heti profil: ${T.week ? `<b class="${cl(T.week.dir)}">${esc(T.week.name)}</b>${T.week.text ? ` (${esc(T.week.text)})` : ` ${Math.round(T.week.p * 100)} %`}` : "–"}` +
    ` · nagy formák iránya: <b class="${cl(T.bdir)}">${ar(T.bdir)}</b> · BTC: <b class="${cl(T.btc && T.btc.dir)}">${T.btc ? esc(T.btc.txt) : "–"}</b>${T.wy ? ` · Wyckoff: ${esc(T.wy.type)} (${esc(T.wy.phase)})` : ""}</p>`);
  if (T.lead) o.push(`<p><b>Vezető irány: <span class="${cl(T.lead.d)}">${ar(T.lead.d)}</span></b> – ${T.lead.src === "áttörés" ? `${esc(T.lead.tf)} ${esc(T.lead.name)} záróval ${T.lead.d > 0 ? "felfelé" : "lefelé"} tört (${esc(HUT.format(T.lead.t))}, ${f(T.lead.p)}); az áttört forma dönt` : "nincs friss áttörés, a nagyobb idősík dönt"}</p>`);
  for (const { tf, r } of (T.mk || [])) for (const m of r.slice(0, 2)) o.push(`<p class="muted"><b>Mintakép ${esc(tf)}:</b> ${esc(m.name)} · ${Math.round(m.sim * 100)} % · ${m.done ? "kész" : `képződik (${m.k}/${m.K})`} · belépő ${f(m.zones.entry[0])}–${f(m.zones.entry[1])} · TP ${m.zones.tp.map(f).join(" / ")} · érvénytelen ${f(m.zones.inval)} · utána: ${esc(m.next)}</p>`);
  for (const [k, e] of (T.ew || []).entries()) o.push(`<p${k ? ' class="muted"' : ""}><b>${k ? "Alternatív Elliott" : "Elliott-útvonal"}</b> (pont ${e.sc}): ${esc(e.type)} · ${e.pts.filter(q => q.txt).map(q => `${esc(q.txt)} ${f(q.p)}`).join(" → ")} ⇒ ${e.path.slice(1).map(q => `${esc(q.txt)} ${f(q.p)}`).join(" → ")}${e.inval ? ` · érvénytelen: ${f(e.inval.p)}` : ""}</p>`);
  o.push(`<p>🟢 <b>Long-zóna</b> (legközelebbi erős támasz): ${zt(T.longZ)}<br>🔴 <b>Short / kilépő zóna</b> (legközelebbi erős ellenállás): ${zt(T.shortZ)}</p>`);
  if (T.Z.below.length > 1 || T.Z.above.length > 1) o.push(`<p class="muted">További zónák – fölötte: ${T.Z.above.slice(1).map(z => f(z.lo) + (z.hi !== z.lo ? "–" + f(z.hi) : "") + ` (${Math.round(z.sc)})`).join(", ") || "–"} · alatta: ${T.Z.below.slice(1).map(z => f(z.lo) + (z.hi !== z.lo ? "–" + f(z.hi) : "") + ` (${Math.round(z.sc)})`).join(", ") || "–"}</p>`);
  o.push(`<table><tr><th>Nap</th><th>Profil</th><th>Gann-idő</th><th>Adatok (várható / előző)</th></tr>`);
  for (const d of T.days) o.push(`<tr><td>${esc(HU.format(d.t))}</td><td class="${cl(d.pdir)}">${d.pdir == null ? "–" : ar(d.pdir)}</td>` +
    `<td>${d.gann ? (d.gann.strong ? `<b>erős (${d.gann.w})</b>` : `${d.gann.w}`) + (d.gann.why && d.gann.why.length ? `<br><span class="muted">${esc(d.gann.why.slice(0, 2).join("; "))}</span>` : "") : "–"}</td>` +
    `<td>${d.ev.map(e => `${esc(HUT.format(e.t).slice(-5))} ${esc(e.nev)}${e.r ? ` (${esc(e.r.varhato ?? "–")} / ${esc(e.r.elozo ?? "–")})` : ""}`).join("<br>") || "–"}</td></tr>`);
  o.push(`</table>`);
  if (T.cross.length) o.push(`<p class="muted">Vonalkereszteződések 72 órán belül: ${T.cross.slice(0, 6).map(c => `${esc(HUT.format(c.t))} (${c.tf}, ${f(c.p)})`).join(" · ")} – a 2 éves mérésben csak gyenge fordulójel</p>`);
  if (T.sum) o.push(`<p class="muted">${esc(T.sum)}</p>`);
  o.push(`<p><button id="tervMent">Terv mentése most</button> <span class="muted">Naponta egyszer magától is ment; a régi terveket lent kiértékeli.</span></p>`);
  if (evals && evals.length) { o.push(`<p><b>Korábbi tervek</b> (48 órán belül elérte-e a zónát; az érintés után 24 órán belül a legjobb / legrosszabb kilengés):</p><ul>`);
    for (const e of evals.slice().reverse()) o.push(`<li>${esc(e.dk)}${e.kezi ? " (kézi)" : ""} · ár ${f(e.P)} · long: ${e.long ? (e.long.hit ? `elérte ${esc(HUT.format(e.long.t))}, +${f(e.long.best)} / −${f(e.long.worst)}` : "nem érte el") : "–"} · short: ${e.short ? (e.short.hit ? `elérte ${esc(HUT.format(e.short.t))}, +${f(e.short.best)} / −${f(e.short.worst)}` : "nem érte el") : "–"}</li>`);
    o.push(`</ul>`); }
  o.push(`<p class="muted">Csak jelzés – a robot és a stratégia a saját szabályai szerint kereskedik.</p>`);
  return o.join("");
}
