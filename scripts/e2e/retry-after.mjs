import assert from "node:assert/strict";
import { DefiLlama, RateLimitError } from "../../dist/index.js";

const start = Date.UTC(2025, 0, 1);
const cases = [
  ["120", 120],
  ["Wed, 01 Jan 2025 00:00:02 GMT", 2],
  ["Tue, 31 Dec 2024 23:59:59 GMT", 0],
  ["Wed Jan  1 00:00:02 2025", 2],
  // RFC 850 years roll back a century only when more than 50 years ahead.
  ["Tuesday, 01-Jan-75 00:00:00 GMT", (Date.UTC(2075, 0, 1) - start) / 1000],
  ["Thursday, 01-Jan-76 00:00:00 GMT", 0],
  ["0", 0],
  ["007", 7],
  ["9007199254740991", Number.MAX_SAFE_INTEGER],
  [undefined, undefined],
  ["", undefined],
  ["invalid", undefined],
  ["-3", undefined],
  ["+3", undefined],
  ["120junk", undefined],
  ["1.5", undefined],
  ["9007199254740992", undefined],
  ["Sat, 29 Feb 2025 00:00:00 GMT", undefined],
  ["Saturday, 29-Feb-25 00:00:00 GMT", undefined],
  ["Sat Feb 29 00:00:00 2025", undefined],
];

const originalFetch = globalThis.fetch;
const originalNow = Date.now;
try {
  Date.now = () => start + 750;
  const client = new DefiLlama();
  for (const [header, expected] of cases) {
    let requests = 0;
    globalThis.fetch = async () => {
      requests++;
      const headers = header === undefined ? {} : { "Retry-After": header };
      return new Response(null, { status: 429, headers });
    };
    await assert.rejects(client.tvl.getProtocols(), (error) => {
      assert.ok(error instanceof RateLimitError);
      assert.equal(error.retryAfter, expected, `Retry-After: ${header}`);
      return true;
    });
    assert.equal(requests, 1, `Unexpected request count for Retry-After: ${header}`);
  }
} finally {
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
}
