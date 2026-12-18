// (2026-12-18, Zsófi: „Nem lehetne, hogy magától megkapja a robot a rajzot? És nem fél óra múlva? Mire a piac már rég máshol van?” –
//  „Igen, automatikus küldés.”) A HYPE-rajzok minden változás után (3 mp-cel az utolsó módosítás után) automatikusan mennek minden robotnak,
//  amely a Robot fülön hozzáférési kóddal fel van véve (szezso.secret.robots) – PIN nélkül, csak a rajzok, semmi más. Ha egy robot nem
//  érhető el, percenként újrapróbálja (legfeljebb 30-szor). Az eredmény: „szezso.rajzkuldes” (robotnév → idő vagy hibaüzenet).
const RK = "szezso.secret.robots";
let tm = null, retry = 0;
export function rajzValtozott(key) { if (key !== "HYPE") return; retry = 0; clearTimeout(tm); tm = setTimeout(kuld, 3000); }
async function kuld() {
  let rs = [], d = []; try { rs = JSON.parse(localStorage.getItem(RK)) || []; } catch {} try { d = JSON.parse(localStorage.getItem("szezso.draw.HYPE")) || []; } catch {}
  const out = {}; let hiba = false;
  for (const r of rs) { if (!r || !r.url || !r.token) continue;
    try { const x = await fetch(r.url.replace(/\/$/, "") + "/drawings", { method: "POST", headers: { "X-Szezso-Token": r.token }, body: JSON.stringify({ drawings: d.slice(-500) }) });
      if (x.ok) out[r.name] = Date.now(); else { out[r.name] = "hiba " + x.status; hiba = true; } }
    catch (e) { out[r.name] = "nem érhető el"; hiba = true; } }
  try { localStorage.setItem("szezso.rajzkuldes", JSON.stringify(out)); } catch {}
  if (hiba && retry < 30) { retry++; clearTimeout(tm); tm = setTimeout(kuld, 60000); }
}
