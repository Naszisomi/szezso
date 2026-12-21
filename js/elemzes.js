// Elemzés kártya (2026-12-17, Zsófi: „A tegnapi elemzésem általad leírt verzióját kellett volna megkapnia” → „Megépíthetjük most az elemzéskártyákat,
//  a nyíl szabályokat. Amúgy ezt a robotnak is látnia kellett nélkülem.”)
// A kártya: irány, érvénytelenítő szint (1h záró a túloldalon → a kártya kikapcsol), megerősítés, célok (a célnál a kártya irányába nem nyílik új kör –
//  ott visszateszt jön), érvényesség napokban, és opcionális szerkezeti belépők (belépő, DCA-k, TP, stop – kivétel a gépi shortszabályok alól).
// A kártyák a tableten (szezso.elemzes.HYPE) vannak: az app stratégiája azonnal ezekkel számol; a robot a „Küldés a robotnak (PIN)” gombbal kapja meg
//  őket a rajzokkal együtt.
const KEY = "szezso.elemzes.HYPE";
export const loadCards = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const saveCards = l => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {} };
const loadDraw = () => { try { return JSON.parse(localStorage.getItem("szezso.draw.HYPE")) || []; } catch { return []; } };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = v => { const x = parseFloat(String(v || "").replace(",", ".")); return isFinite(x) && x > 0 ? x : null; };
const nums = v => String(v || "").split(/[;\s]+|,(?=\s)|,(?=\d+[.,]\d)/).map(num).filter(x => x != null);
const tm = t => t ? new Date(t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–";
// (2026-12-21 15:28–15:29, Zsófi: „Csináld meg most”) a kártyasor a söprés-belépőt, a módosítást és a dinamikus TP-t is mutatja; a robotnál külön látszik a rajzok és a Claude-kártya átvétele
const cardLine = c => `${c.src === "claude" ? "🗂 <b>Claude-kártya</b> · " : ""}${c.dir > 0 ? '<b style="color:#089981">FEL</b>' : '<b style="color:#F23645">LE</b>'} · rögzítve ${tm(c.at)} · érvénytelen: ${c.dir > 0 ? "zárás" : "zárás"} ${c.dir > 0 ? "<" : ">"} ${esc(c.inval)}`
  + (c.conf ? ` · megerősítés: ${esc(c.conf)}` : "") + (c.targets && c.targets.length ? ` · célok: ${c.targets.map(esc).join(" / ")}` : "") + ` · ${c.days || 3} napig`
  + (c.setups && c.setups.length ? `<br>&nbsp;&nbsp;szerkezeti: ${c.setups.map(u => `${u.upd ? "módosítás a nyitott körön: " : ""}${u.dir > 0 ? "long" : "short"}${u.kind === "kitores" ? " kitörés" : u.kind === "sopres" ? ` söprés után (zóna ${esc(u.zlo || Math.min(u.entry, ...(u.dcas || [])))}–${esc(u.zhi || Math.max(u.entry, ...(u.dcas || [])))}, nem limit)` : ""} ${esc(u.entry)}${u.dcas && u.dcas.length ? ", DCA " + u.dcas.map(esc).join(" / ") : ""}${u.tps && u.tps.length ? ", TP " + u.tps.map(z => esc(z.p) + (z.pct < 100 ? ` (${esc(z.pct)} %)` : "")).join(" / ") : u.tp ? ", TP " + esc(u.tp) : ""}${u.stop ? ", stop " + esc(u.stop) : ""}${u.dyn ? ", érvénytelenedés után dinamikus TP" : ""}${u.dynLeg > 0 ? `, a ${esc(u.dynLeg)}. DCA után dinamikus TP is` : ""}${u.x && u.x !== 1 ? `, méret ${esc(u.x)}×` : ""}`).join("; ")}` : "")
  + (c.note ? `<br>&nbsp;&nbsp;<span class="muted">${esc(c.note)}</span>` : "");
export function elemzesHtml(s, ro) {
  const L = loadCards().slice(-5).reverse(), R = s && s.elemzes;
  const inp = (k, ph, w = 90) => `<input data-el="${k}" placeholder="${ph}" style="width:${w}px">`;
  return `<h3>Elemzés kártya</h3><p class="muted" style="margin:.2em 0">A te elemzésed a robotnak: az irány ellen nem nyit kört, a célnál nem nyit a kártya irányába (ott visszateszt jön),
 és ha az ár 1 órás záróval az érvénytelenítő szint túloldalára kerül, a kártya kikapcsol. A szerkezeti belépő (pl. short a forma célján, DCA a nagyobb formák céljain) kivétel a gépi shortszabályok alól.</p>`
    + (L.length ? `<p style="margin:.2em 0"><b>A tableten:</b></p>${L.map(c => `<p style="margin:.1em 0 .1em .5em">${cardLine(c)}</p>`).join("")}` : `<p class="muted">Még nincs kártya.</p>`)
    + (R ? `<p style="margin:.4em 0"><b>A robotnál:</b> ${R.kartyak && R.kartyak.length ? R.kartyak.length + " kártya" : "nincs kártya"}, ${R.rajzok || 0} rajz${R.at ? ` · rajzok átvéve ${tm(R.at)}` : ""}${R.cAt ? ` · Claude-kártya átvéve ${tm(R.cAt)}` : ""}</p>`
      + (R.kartyak && R.kartyak.length ? R.kartyak.slice().reverse().map(c => `<p style="margin:.1em 0 .1em .5em">${cardLine(c)}</p>`).join("") : "") : "")
    + (ro ? "" : `<div style="border:1px solid #ddd;border-radius:6px;padding:6px;margin:.4em 0">
 <p style="margin:.2em 0">Irány: <select data-el="dir"><option value="1">fel</option><option value="-1">le</option></select>
 · érvénytelen: ${inp("inval", "pl. 59,1")} · megerősítés: ${inp("conf", "pl. 65,2")} · érvényes ${inp("days", "3", 40)} napig</p>
 <p style="margin:.2em 0">Célok: ${inp("targets", "pl. 65,2; 71; 81,4", 200)}</p>
 <p style="margin:.2em 0">Szerkezeti belépő (nem kötelező): <select data-el="sdir"><option value="0">nincs</option><option value="1">long</option><option value="-1">short</option></select>
 <select data-el="kind"><option value="limit">limit (a belépőn)</option><option value="kitores">kitörés (a belépőn át)</option></select>
 belépő ${inp("entry", "pl. 66,5", 70)} DCA-k ${inp("dcas", "pl. 67,3; 68,7", 110)} TP-k ${inp("tp", "pl. 71@60; 72", 110)} stop ${inp("stop", "pl. 69,5", 70)}
 méret <select data-el="x"><option value="1">alap (1×)</option><option value="0.5">fél (0,5×)</option><option value="0.25">negyed (0,25×)</option></select></p>
 <p class="muted" style="margin:.1em 0">TP-k: „ár@százalék”, pontosvesszővel – pl. „71@60; 72”: 71-nél a nyitott rész 60 %-a zár, a maradék 72-nél. A méret: a belépő láb névértéke a számla tőkéjének ennyiszerese (alap 1×).</p>
 <p style="margin:.2em 0">Megjegyzés: ${inp("note", "pl. csésze füllel, Ádám & Éva, bikazászló", 280)}</p>
 <p style="margin:.3em 0"><button data-el-act="save">Kártya mentése</button> <button data-el-act="send">Küldés a robotnak (PIN)</button> <button data-el-act="del">Utolsó kártya törlése</button></p></div>`);
}
export function bindElemzes(el, post) {
  const v = k => { const x = el.querySelector(`[data-el="${k}"]`); return x ? x.value : ""; };
  el.querySelectorAll("[data-el-act]").forEach(b => b.onclick = () => { const a = b.dataset.elAct;
    if (a === "save") { const dir = +v("dir"), inval = num(v("inval"));
      if (!inval) { alert("Az érvénytelenítő szint kell (pl. 59,1) – enélkül a kártya soha nem kapcsolna ki."); return; }
      const c = { id: "e" + Date.now(), at: Date.now(), dir, inval, conf: num(v("conf")), targets: nums(v("targets")), days: num(v("days")) || 3, note: v("note").trim() || null, setups: [] };
      const sd = +v("sdir"); if (sd) { const tps = String(v("tp") || "").split(/[;]+/).map(x => x.trim()).filter(Boolean).map(x => { const [a, b] = x.split("@"); return { p: num(a), pct: num(b) || 100 }; }).filter(z => z.p);
        const u = { dir: sd, kind: v("kind") === "kitores" ? "kitores" : "limit", entry: num(v("entry")), dcas: nums(v("dcas")), tps, tp: tps[0] ? tps[0].p : null, stop: num(v("stop")), x: +v("x") || 1 };
        if (!u.entry) { alert("A szerkezeti belépőhöz a belépő ár kell."); return; } c.setups.push(u); }
      const l = loadCards(); l.push(c); saveCards(l.slice(-50)); alert("Mentve a tableten. A robothoz a „Küldés a robotnak (PIN)” gombbal jut el."); el.dispatchEvent(new Event("elemzes")); }
    else if (a === "del") { const l = loadCards(); if (!l.length) return; if (!confirm("Az utolsó kártya törlése a tabletről?")) return; l.pop(); saveCards(l); el.dispatchEvent(new Event("elemzes")); }
    // (2026-12-18, Zsófi: „Építsd be.”) 17:40/17:43-kor a „szezso robot” appból (ahol nincs rajz) 0 rajz ment a robotoknak, és felülírta a 180-at:
    //  rajz nélkül a gomb nem küld, csak figyelmeztet (a rajzok a „szezso” appban vannak – onnan a „Szinkron most” is eljuttatja őket)
    else if (a === "send") { const l = loadCards(), d = loadDraw();
      if (!d.length) { alert("Ebben az appban nincs egyetlen rajz sem – a küldés NEM indult el (felülírná a robot rajzait).\nA rajzaid a „szezso” appban vannak: ott a Papír fülön a „Szinkron most” juttatja el őket a robotnak."); return; }
      if (!confirm(`${l.length} Elemzés kártya és ${d.length} rajz küldése a robotnak. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/analysis", { pin, cards: l, drawings: d }); } });
}
