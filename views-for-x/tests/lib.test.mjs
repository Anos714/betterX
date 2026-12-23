import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const lib = require("../src/lib.js");

test("validateTweetId accepts numeric IDs up to 25 digits and rejects invalid inputs", () => {
  assert.equal(lib.validateTweetId("1234567890123456789"), "1234567890123456789");
  assert.equal(lib.validateTweetId(" 42 "), "42");
  assert.equal(lib.validateTweetId(12345), "12345");
  assert.equal(lib.validateTweetId(""), null);
  assert.equal(lib.validateTweetId("abc"), null);
  assert.equal(lib.validateTweetId("-1"), null);
  assert.equal(lib.validateTweetId("1".repeat(26)), null);
  assert.equal(lib.validateTweetId(12.3), null);
  assert.equal(lib.validateTweetId(null), null);
  assert.equal(lib.validateTweetId(undefined), null);
});

test("sanitizeCount validates integers 0..1e12 including numeric/comma strings", () => {
  assert.equal(lib.sanitizeCount(0), 0);
  assert.equal(lib.sanitizeCount(1234), 1234);
  assert.equal(lib.sanitizeCount(1e12), 1e12);
  assert.equal(lib.sanitizeCount("12345"), 12345);
  assert.equal(lib.sanitizeCount("1,234,567"), 1234567);

  assert.equal(lib.sanitizeCount(-1), null);
  assert.equal(lib.sanitizeCount(1.5), null);
  assert.equal(lib.sanitizeCount(NaN), null);
  assert.equal(lib.sanitizeCount(Infinity), null);
  assert.equal(lib.sanitizeCount(1e12 + 1), null);
  assert.equal(lib.sanitizeCount("12.3"), null);
  assert.equal(lib.sanitizeCount("123abc"), null);
  assert.equal(lib.sanitizeCount(""), null);
  assert.equal(lib.sanitizeCount(true), null);
  assert.equal(lib.sanitizeCount({}), null);
});

test("formatCompactCount handles boundary values cleanly", () => {
  assert.equal(lib.formatCompactCount(0), "0");
  assert.equal(lib.formatCompactCount(999), "999");
  assert.equal(lib.formatCompactCount(1000), "1K");
  assert.equal(lib.formatCompactCount(1500), "1.5K");
  assert.equal(lib.formatCompactCount(999499), "999.5K");
  assert.equal(lib.formatCompactCount(999500), "999.5K");
  assert.equal(lib.formatCompactCount(999949), "999.9K");
  assert.equal(lib.formatCompactCount(999950), "1M");
  assert.equal(lib.formatCompactCount(1e6), "1M");
  assert.equal(lib.formatCompactCount(1.25e9), "1.3B");
  assert.equal(lib.formatCompactCount(1.2e9), "1.2B");
  assert.equal(lib.formatCompactCount(999950000), "1B");
  assert.equal(lib.formatCompactCount(-5), "");
});

test("formatExactCount formats integers with commas", () => {
  assert.equal(lib.formatExactCount(0), "0");
  assert.equal(lib.formatExactCount(999), "999");
  assert.equal(lib.formatExactCount(1234), "1,234");
  assert.equal(lib.formatExactCount(1234567890), "1,234,567,890");
  assert.equal(lib.formatExactCount("invalid"), "");
});

test("parseCompactCount parses valid view labels and rejects garbage", () => {
  assert.equal(lib.parseCompactCount("999"), 999);
  assert.equal(lib.parseCompactCount("1.2K"), 1200);
  assert.equal(lib.parseCompactCount("12.3K Views"), 12300);
  assert.equal(lib.parseCompactCount("1,234"), 1234);
  assert.equal(lib.parseCompactCount("2M"), 2000000);
  assert.equal(lib.parseCompactCount("1.25B views"), 1250000000);
  assert.equal(lib.parseCompactCount("1 view"), 1);

  assert.equal(lib.parseCompactCount("garbage"), null);
  assert.equal(lib.parseCompactCount("-10"), null);
  assert.equal(lib.parseCompactCount("NaN"), null);
  assert.equal(lib.parseCompactCount("Infinity"), null);
  assert.equal(lib.parseCompactCount("999999B"), null);
  assert.equal(lib.parseCompactCount("1.5"), null);
  assert.equal(lib.parseCompactCount(""), null);
  assert.equal(lib.parseCompactCount(null), null);
});

test("extractStatusMetaFromHref extracts username and tweetId safely", () => {
  assert.deepEqual(
    lib.extractStatusMetaFromHref("https://x.com/jack/status/20"),
    { username: "jack", tweetId: "20" }
  );
  assert.deepEqual(
    lib.extractStatusMetaFromHref("https://twitter.com/open_ai/status/1234567890/analytics?foo=1"),
    { username: "open_ai", tweetId: "1234567890" }
  );
  assert.deepEqual(
    lib.extractStatusMetaFromHref("/alice_1/status/987654321"),
    { username: "alice_1", tweetId: "987654321" }
  );
  assert.equal(lib.extractStatusMetaFromHref("https://evil.example/a/status/1"), null);
  assert.equal(lib.extractStatusMetaFromHref("/a/likes/123"), null);
  assert.equal(lib.extractStatusMetaFromHref(""), null);
});

test("buildAnalyticsHref builds safe relative analytics paths", () => {
  assert.equal(
    lib.buildAnalyticsHref("alice", "12345"),
    "/alice/status/12345/analytics"
  );
  assert.equal(
    lib.buildAnalyticsHref("alice", "12345", "https://x.com/bob/status/12345/analytics"),
    "/bob/status/12345/analytics"
  );
  assert.equal(
    lib.buildAnalyticsHref("alice", "12345", "https://evil.example/bob/status/12345/analytics"),
    "/alice/status/12345/analytics"
  );
  assert.equal(lib.buildAnalyticsHref("alice", "bad-id"), null);
  assert.equal(lib.buildAnalyticsHref("", "12345"), null);
});

test("clampCache prunes expired/invalid entries and caps to 1000 newest", () => {
  const now = 1_700_000_000_000;
  const ttl = lib.CACHE_TTL_MS;
  const raw = {
    bad: { count: 10, ts: now },
    "1": { count: -1, ts: now },
    "2": { count: 50, ts: now - ttl - 1 }, // expired
    "3": { count: 75, ts: now - 1000 }
  };
  for (let i = 100; i < 1150; i += 1) {
    raw[String(i)] = { count: i, ts: now - (1150 - i) };
  }

  const pruned = lib.clampCache(raw, now, ttl, lib.CACHE_MAX_ENTRIES);
  const keys = Object.keys(pruned);
  assert.equal(keys.length, 1000);
  assert.equal(pruned["2"], undefined);
  assert.equal(pruned["3"], undefined);
  assert.equal(pruned["1149"].count, 1149);
  assert.equal(pruned["150"].count, 150);
  assert.equal(pruned["149"], undefined);
});

test("page-hook passively extracts view counts from fetch and XHR GraphQL payloads", async () => {
  const sourcePath = path.join(__dirname, "../src/page-hook.js");
  const code = fs.readFileSync(sourcePath, "utf8");

  const posted = [];
  const messageListeners = [];
  let pendingTimers = [];
  let nextTimerId = 1;

  const mockResponse = {
    ok: true,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/json; charset=utf-8" : null) },
    clone() {
      return {
        async json() {
          return {
            data: {
              home: {
                instructions: [
                  {
                    tweet_results: {
                      result: {
                        __typename: "TweetWithVisibilityResults",
                        tweet: {
                          rest_id: "1001",
                          views: { count: "1,234" },
                          legacy: { favorite_count: 99, reply_count: 5 }
                        }
                      }
                    }
                  },
                  {
                    rest_id: "1002",
                    legacy: { id_str: "1002", ext_views: { count: "5000" } }
                  },
                  {
                    rest_id: "1003",
                    legacy: { id_str: "1003", ext_views_count: 42 }
                  },
                  {
                    rest_id: "1004",
                    public_metrics: { impression_count: 987654 }
                  },
                  {
                    rest_id: "1005",
                    ext_views: { count: "not-a-number" }
                  }
                ]
              }
            }
          };
        }
      };
    }
  };

  class MockXHR {
    constructor() {
      this.listeners = new Map();
      this.status = 200;
      this.responseType = "";
      this.responseText = "";
    }
    open(method, url) {
      this._url = url;
    }
    send() {
      const fn = this.listeners.get("load");
      if (fn) {
        fn();
      }
    }
    addEventListener(type, cb) {
      this.listeners.set(type, cb);
    }
  }

  const sandbox = {
    URL,
    location: { origin: "https://x.com" },
    XMLHttpRequest: MockXHR,
    fetch: async () => mockResponse,
    addEventListener(type, cb) {
      if (type === "message") {
        messageListeners.push(cb);
      }
    },
    postMessage(msg, targetOrigin) {
      posted.push({ msg, targetOrigin });
    },
    setTimeout(fn) {
      const id = nextTimerId++;
      pendingTimers.push({ id, fn });
      return id;
    },
    clearTimeout(id) {
      pendingTimers = pendingTimers.filter((t) => t.id !== id);
    }
  };
  sandbox.window = sandbox;

  const context = vm.createContext(sandbox);
  vm.runInContext(code, context, { filename: "page-hook.js" });
  const vmWindow = vm.runInContext("window", context);

  // Allowlisted fetch operation
  const originalPromise = sandbox.fetch(
    "https://x.com/i/api/graphql/abc123/HomeTimeline?variables={}"
  );
  assert.ok(originalPromise && typeof originalPromise.then === "function");
  await originalPromise;
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  while (pendingTimers.length > 0) {
    const t = pendingTimers.shift();
    t.fn();
  }

  assert.equal(posted.length, 1);
  assert.equal(posted[0].targetOrigin, "https://x.com");
  assert.equal(posted[0].msg.__xViewsForX, true);
  assert.equal(posted[0].msg.type, "COUNTS");
  assert.deepEqual(
    JSON.parse(JSON.stringify(posted[0].msg.entries)),
    [
      ["1001", 1234],
      ["1002", 5000],
      ["1003", 42],
      ["1004", 987654]
    ]
  );

  // Deduplication: re-fetching identical payload should not emit again
  await sandbox.fetch("https://x.com/i/api/graphql/abc123/HomeTimeline");
  await new Promise((r) => setImmediate(r));
  while (pendingTimers.length > 0) {
    const t = pendingTimers.shift();
    t.fn();
  }
  assert.equal(posted.length, 1);

  // Non-allowlisted op should be ignored
  const xhrIgnored = new sandbox.XMLHttpRequest();
  xhrIgnored.responseText = JSON.stringify({
    rest_id: "2001",
    views: { count: "777" }
  });
  xhrIgnored.open("GET", "https://x.com/i/api/graphql/xyz/ViewerSettings");
  xhrIgnored.send();
  while (pendingTimers.length > 0) {
    const t = pendingTimers.shift();
    t.fn();
  }
  assert.equal(posted.length, 1);

  // Allowlisted XHR op extracts counts
  const xhrAllowed = new sandbox.XMLHttpRequest();
  xhrAllowed.responseText = JSON.stringify({
    rest_id: "2002",
    views: { count: "888" }
  });
  xhrAllowed.open("GET", "https://x.com/i/api/graphql/xyz/TweetDetail");
  xhrAllowed.send();
  while (pendingTimers.length > 0) {
    const t = pendingTimers.shift();
    t.fn();
  }
  assert.equal(posted.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(posted[1].msg.entries)), [["2002", 888]]);

  // api.x.com origin without /i/api prefix + responseType "json" + legacy.views.count
  const xhrApiJson = new sandbox.XMLHttpRequest();
  xhrApiJson.responseType = "json";
  xhrApiJson.response = {
    rest_id: "2004",
    legacy: { views: { count: "1,500" } }
  };
  xhrApiJson.open("GET", "https://api.x.com/graphql/xyz/UserTweets");
  xhrApiJson.send();
  while (pendingTimers.length > 0) {
    const t = pendingTimers.shift();
    t.fn();
  }
  assert.equal(posted.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(posted[2].msg.entries)), [["2004", 1500]]);

  // Pause via CONFIG message
  messageListeners.forEach((cb) =>
    cb({
      source: vmWindow,
      origin: "https://x.com",
      data: { __xViewsForX: true, type: "CONFIG", enabled: true, passiveCapture: false }
    })
  );
  const xhrPaused = new sandbox.XMLHttpRequest();
  xhrPaused.responseText = JSON.stringify({
    rest_id: "2003",
    views: { count: "999" }
  });
  xhrPaused.open("GET", "https://x.com/i/api/graphql/xyz/UserTweets");
  xhrPaused.send();
  while (pendingTimers.length > 0) {
    const t = pendingTimers.shift();
    t.fn();
  }
  assert.equal(posted.length, 3);
});
