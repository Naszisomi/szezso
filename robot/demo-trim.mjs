// DEMÓ-fiókok „élesre szabása” (demo-trim.cmd): a Trading-számlán CSAK a megadott USDC marad (alap 51 000 – mint az élesben, ahol
//  is csak USDC van), minden más (USD, USDG, BTC, XRP, ETH, …, és a fölös USDC) átmegy Trading → Funding (a Funding nem fedezet).
//  Így a demó megmutatja azt is, elfogadja-e az OKX a csak-USDC fedezetet az USD-ben elszámolt szerződésnél (élesben is ez lesz).
//  Csak demó, csak ez az egy irány; előbb megmutatja, és csak „IGEN” után csinálja. Nyitott pozíció/megbízás mellett kihagyja.
//  A kulcsnak ideiglenesen Transfer jog kell – utána vedd vissza!   Használat: node robot/demo-trim.mjs [USDC célösszeg, alap 51000]
import readline from "readline";
import { loadKeys, hasKeys } from "./keystore.mjs";
import { Okx } from "./okx.mjs";

function ask(q, hidden = false) {
  return new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•");
    rl.question(q, a => { rl.close(); res(a.trim()); }); });
}
const TARGET = +(process.argv[2] || 51000), KEEP = "USDC";
const n = x => (+x).toLocaleString("hu-HU", { maximumFractionDigits: 2 });
if (!(TARGET > 0)) { console.log("Hibás célösszeg."); process.exit(1); }
if (!hasKeys()) { console.log("Nincs elmentett kulcs."); process.exit(1); }
const keys = loadKeys(process.env.SZEZSO_PIN || await ask("PIN: ", true));
const accs = Object.entries(keys).filter(([k]) => k.endsWith(":demo")).map(([k, cred]) => ({ sub: k.replace(":demo", ""), o: new Okx(cred, { demo: true, name: k }) }));
if (!accs.length) { console.log("Nincs DEMÓ kulcs."); process.exit(1); }

async function assets(o) { const [b] = await o.get("/api/v5/account/balance");
  return (b.details || []).map(d => ({ ccy: d.ccy, eq: +d.eq || 0, avail: +(d.availBal || d.cashBal || 0) })).filter(d => d.eq > 0); }
const floor8 = x => Math.floor(x * 1e8) / 1e8, fmtAmt = x => String(+x.toFixed(8));
// mit kell átvezetni: a megtartott USDC fölötti rész és minden más teljes szabad egyenlege
const moves = list => list.map(d => ({ ccy: d.ccy, amt: floor8(d.ccy === KEEP ? Math.min(d.eq - TARGET, d.avail) : d.avail) })).filter(m => m.amt > 0);
async function noOpen(o) {   // óvatosság: nyitott pozíció / megbízás mellett nem vezetünk át
  const p = await o.get("/api/v5/account/positions"), q = await o.get("/api/v5/trade/orders-pending");
  return !(p || []).some(x => +x.pos !== 0) && !(q || []).length; }

console.log(`\nCél: fiókonként a Trading-számlán CSAK ${n(TARGET)} ${KEEP} marad; minden más → Funding.\n`);
const plan = [];
for (const a of accs) {
  try {
    const list = await assets(a.o), free = await noOpen(a.o), mv = moves(list), keep = (list.find(d => d.ccy === KEEP) || {}).eq || 0;
    if (keep < TARGET) console.log(`${a.sub}: FIGYELEM – csak ${n(keep)} ${KEEP} van, a cél ${n(TARGET)}.`);
    if (!free) { console.log(`${a.sub}: KIHAGYVA – van nyitott pozíció vagy megbízás.`); continue; }
    console.log(`${a.sub}: átvezetendő → Funding:` + (mv.length ? "" : " semmi"));
    for (const m of mv) console.log(`     ${m.ccy.padEnd(6)} ${fmtAmt(m.amt)}`);
    if (mv.length) plan.push({ ...a, mv });
  } catch (e) { console.log(`${a.sub}: HIBA az olvasásnál – ${e.message}`); }
}
if (!plan.length) { console.log("\nNincs mit átvezetni."); process.exit(0); }
if ((await ask(`\nVégrehajtsam? Csak demó, Trading → Funding, a fenti lista. Írd be: IGEN  `)).toUpperCase() !== "IGEN") { console.log("Megszakítva – semmi nem változott."); process.exit(0); }

for (const a of plan) {
  for (const m of a.mv) {
    try { await a.o.post("/api/v5/asset/transfer", { ccy: m.ccy, amt: fmtAmt(m.amt), from: "18", to: "6", type: "0" }); console.log(`${a.sub}: ${m.ccy} ${fmtAmt(m.amt)} → Funding  OK`); }
    catch (e) { console.log(`${a.sub}: ${m.ccy} NEM SIKERÜLT – ${e.message}`);
      if (/permission|50120|50110|50114/i.test(e.message)) console.log("   (valószínűleg hiányzik a Transfer jog ennél a demó-kulcsnál)"); }
  }
  try { const left = await assets(a.o); console.log(`${a.sub}: a Trading-számlán maradt: ${left.map(d => `${d.ccy} ${n(d.eq)}`).join(", ") || "semmi"}\n`); } catch {}
}
console.log("\n>>> MOST vedd vissza a Transfer jogot mindkét demó-kulcsnál az OKX-en (Demo Trading API → szerkesztés). <<<");
console.log("Utána a demo-check.cmd mutatja a jogokat (csak „read_only,trade” legyen).");
