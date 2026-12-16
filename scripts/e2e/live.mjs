// Live read-only smoke test. Usage: DEFILLAMA_API_KEY=... node scripts/e2e/live.mjs
import { DefiLlama } from "../../dist/index.js";
const key = process.env.DEFILLAMA_API_KEY;
if (!key) { console.error("set DEFILLAMA_API_KEY"); process.exit(2); }
const c = new DefiLlama({ apiKey: key });
let fail = 0;
const t = async (name, fn) => {
  try { const r = await fn(); console.log("ok  ", name, r ?? ""); return true; }
  catch (e) { fail++; console.log("FAIL", name, "-", e.message); return false; }
};
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const n = (v) => (Array.isArray(v) ? `[${v.length}]` : "");

// RWA spot
const list = await c.rwa.getList();
const slug = list.canonicalMarketIds[0];
const id = String(list.idMap[slug]);
await t(`rwa.getAsset(${id})`, async () => { const a = await c.rwa.getAsset(id); need(String(a.id) === id, `id mismatch ${a.id}`); });
await t(`rwa.getAssetByCanonicalMarketId(${slug})`, () => c.rwa.getAssetByCanonicalMarketId(slug).then(() => ""));
await t("rwa.getCurrent", () => c.rwa.getCurrent().then(n));
await t("rwa.getStats", async () => { const s = await c.rwa.getStats(); const b = Object.values(s.byChain)[0]; need(b?.base, "byChain[*].base missing"); });
await t("rwa.getIdMap", () => c.rwa.getIdMap().then(() => ""));
await t(`rwa.getChart(${id})`, () => c.rwa.getChart(id).then(() => ""));
await t(`rwa.getChartByName(${slug})`, () => c.rwa.getChartByName(slug).then(() => ""));
await t(`rwa.getAssetChart(${id})`, () => c.rwa.getAssetChart(id).then(n));
for (const [m, v] of [["Chain", list.chains[0]], ["Category", list.categories[0]], ["Platform", list.platforms[0]], ["AssetGroup", list.assetGroups[0]]]) {
  await t(`rwa.get${m}Chart(${v})`, () => c.rwa[`get${m}Chart`](v).then(() => ""));
  await t(`rwa.get${m}AssetBreakdownChart(${v})`, () => c.rwa[`get${m}AssetBreakdownChart`](v).then(() => ""));
  await t(`rwa.get${m}BreakdownChart()`, () => c.rwa[`get${m}BreakdownChart`]().then(n));
}
await t(`rwa.getAssetsByChain(${list.chains[0]})`, () => c.rwa.getAssetsByChain(list.chains[0]).then((r) => n(r.data)));
await t(`rwa.getAssetsByCategory(${list.categories[0]})`, () => c.rwa.getAssetsByCategory(list.categories[0]).then((r) => n(r.data)));
await t(`rwa.getAssetsByAssetGroup(${list.assetGroups[0]})`, () => c.rwa.getAssetsByAssetGroup(list.assetGroups[0]).then((r) => n(r.data)));

// RWA perps
const cur = await c.rwaPerps.getCurrent();
const m = cur[0];
console.log("perps markets:", cur.length, "| sample:", m.id);
await t("perps.getList/Stats/IdMap", async () => { await c.rwaPerps.getList(); await c.rwaPerps.getStats(); await c.rwaPerps.getIdMap(); });
await t(`perps.getMarket(${m.id})`, () => c.rwaPerps.getMarket(m.id).then(() => ""));
await t(`perps.getMarketsByContract(${m.contract})`, () => c.rwaPerps.getMarketsByContract(m.contract).then(n));
await t(`perps.getMarketsByVenue(${m.venue})`, () => c.rwaPerps.getMarketsByVenue(m.venue).then(n));
if (m.category?.[0]) await t(`perps.getMarketsByCategory(${m.category[0]})`, () => c.rwaPerps.getMarketsByCategory(m.category[0]).then(n));
if (m.referenceAssetGroup) await t(`perps.getMarketsByAssetGroup(${m.referenceAssetGroup})`, () => c.rwaPerps.getMarketsByAssetGroup(m.referenceAssetGroup).then(n));
await t(`perps.getMarketChart(${m.id})`, () => c.rwaPerps.getMarketChart(m.id).then(n));
await t(`perps.getVenueChart(${m.venue})`, () => c.rwaPerps.getVenueChart(m.venue).then(n));
if (m.category?.[0]) await t(`perps.getCategoryChart(${m.category[0]})`, () => c.rwaPerps.getCategoryChart(m.category[0]).then(n));
await t("perps.getOverviewBreakdownChart", () => c.rwaPerps.getOverviewBreakdownChart({ key: "openInterest", breakdown: "venue" }).then(n));
await t("perps.getContractBreakdownChart", () => c.rwaPerps.getContractBreakdownChart({ key: "volume24h" }).then(n));
await t(`perps.getFundingHistory(${m.id})`, () => c.rwaPerps.getFundingHistory(m.id, { startTime: Math.floor(Date.now() / 1000) - 7 * 86400 }).then(n));

// Type-vs-payload: fields typed non-null must not be null/missing in live data
const typed = ["takerFeeRate","deployerFeeShare","volume7d","volume30d","volumeAllTime","timestamp"];
const bad = {};
for (const mk of cur) for (const f of typed) if (typeof mk[f] !== "number") (bad[f] ??= []).push(mk.id);
for (const [f, ids] of Object.entries(bad)) { fail++; console.log("FAIL type drift:", f, "not a number on", ids.length, "markets e.g.", ids[0]); }
console.log(fail ? `\n${fail} failure(s)` : "\nall ok");
process.exit(fail ? 1 : 0);
