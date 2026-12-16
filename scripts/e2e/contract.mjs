// Offline: stub fetch, assert the exact URL every rwa/rwaPerps method requests.
import assert from "node:assert/strict";
import { DefiLlama } from "../../dist/index.js";

const KEY = "TESTKEY";
const seen = [];
globalThis.fetch = async (url) => {
  seen.push(String(url));
  return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
};
const c = new DefiLlama({ apiKey: KEY });
const P = `https://pro-api.llama.fi/${KEY}`;

const cases = [
  [() => c.rwa.getCurrent(), `${P}/rwa/current`],
  [() => c.rwa.getList(), `${P}/rwa/list`],
  [() => c.rwa.getStats(), `${P}/rwa/stats`],
  [() => c.rwa.getIdMap(), `${P}/rwa/id-map`],
  [() => c.rwa.getAsset("93"), `${P}/rwa/rwa/93`],
  [() => c.rwa.getAssetByCanonicalMarketId("a b"), `${P}/rwa/asset/a%20b`],
  [() => c.rwa.getAssetsByChain("Ethereum"), `${P}/rwa/chain/Ethereum`],
  [() => c.rwa.getChart("93"), `${P}/rwa/chart/93`],
  [() => c.rwa.getChartByName("x"), `${P}/rwa/chart/name/x`],
  [() => c.rwa.getAssetChart("93"), `${P}/rwa/chart/asset/93`],
  [() => c.rwa.getChainChart("Ethereum"), `${P}/rwa/chart/chain/Ethereum`],
  [() => c.rwa.getChainBreakdownChart(), `${P}/rwa/chart/chain-breakdown`],
  [() => c.rwa.getChainBreakdownChart({ key: "activeMcap" }), `${P}/rwa/chart/chain-breakdown?key=activeMcap`],
  [() => c.rwaPerps.getCurrent(), `${P}/rwa-perps/current`],
  [() => c.rwaPerps.getMarket("v:m"), `${P}/rwa-perps/market/v%3Am`],
  [() => c.rwaPerps.getMarketsByVenue("edgex"), `${P}/rwa-perps/venue/edgex`],
  [() => c.rwaPerps.getMarketChart("v:m"), `${P}/rwa-perps/chart/v%3Am`],
  [() => c.rwaPerps.getVenueChart("edgex"), `${P}/rwa-perps/chart/venue/edgex`],
];
let ok = 0;
for (const [fn, want] of cases) {
  seen.length = 0;
  await fn();
  assert.equal(seen[0], want);
  ok++;
}
// Every method: no double slashes, right namespace, never an include* param.
const skip = new Set(["constructor"]);
for (const [name, mod, ns] of [["rwa", c.rwa, "rwa"], ["rwaPerps", c.rwaPerps, "rwa-perps"]]) {
  for (const m of Object.getOwnPropertyNames(Object.getPrototypeOf(mod))) {
    if (skip.has(m) || typeof mod[m] !== "function") continue;
    seen.length = 0;
    try { await mod[m]("x", { key: "openInterest", breakdown: "venue" }); } catch {}
    for (const u of seen) {
      assert.ok(u.startsWith(`${P}/${ns}/`), `${name}.${m}: ${u}`);
      assert.ok(!u.slice(8).includes("//"), `${name}.${m}: double slash ${u}`);
      assert.ok(!/include(Stablecoin|Governance)/.test(u), `${name}.${m}: ${u}`);
    }
    ok++;
  }
}
// Chart rows pass through with explicit nulls intact (types declare these fields nullable).
{
  const row = { timestamp: 1, openInterest: null, volume24h: null, price: null, priceChange24h: null, fundingRate: null, premium: null, cumulativeFunding: null };
  const prev = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([row]), { status: 200, headers: { "content-type": "application/json" } });
  for (const pts of [await c.rwaPerps.getMarketChart("xyz:xyz100"), await c.rwaPerps.getVenueChart("trade[XYZ]"), await c.rwaPerps.getCategoryChart("x")]) {
    assert.deepEqual(pts, [row]);
    assert.equal(pts[0].openInterest, null);
  }
  globalThis.fetch = prev;
  ok++;
}
console.log(`contract: ${ok} checks passed`);
