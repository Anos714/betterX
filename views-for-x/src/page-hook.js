(function () {
  "use strict";

  const INSTALL_FLAG = "__xViewsForXHookInstalled";
  if (typeof window === "undefined" || window[INSTALL_FLAG]) {
    return;
  }
  try {
    Object.defineProperty(window, INSTALL_FLAG, {
      value: true,
      configurable: false,
      enumerable: false,
      writable: false
    });
  } catch (_) {
    window[INSTALL_FLAG] = true;
  }

  const MESSAGE_TAG = "__xViewsForX";
  const MAX_COUNT = 1e12;
  const MAX_DEPTH = 40;
  const MAX_VISITED = 50000;
  const FLUSH_DELAY_MS = 80;
  const MAX_BATCH_SIZE = 250;
  const MAX_SENT_CACHE = 5000;

  const TWEET_ID_RE = /^\d{1,25}$/;
  const STRICT_INT_STRING_RE = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;
  const GRAPHQL_PATH_RE = /(?:\/i\/api)?\/graphql\/[^/]+\/([A-Za-z0-9_]+)/;
  const TWEET_OP_PATTERN =
    /(?:Timeline|Tweets?|Bookmarks?|Search|Highlights|Articles|Media|Detail|Feed)/i;
  const ALLOWED_ORIGINS = new Set([
    "https://x.com",
    "https://twitter.com",
    "https://api.x.com",
    "https://api.twitter.com"
  ]);

  const ALLOWED_OPERATIONS = new Set([
    "HomeTimeline",
    "HomeLatestTimeline",
    "TweetDetail",
    "TweetResultByRestId",
    "TweetResultsByRestIds",
    "UserTweets",
    "UserTweetsAndReplies",
    "UserMedia",
    "UserHighlightsTweets",
    "UserArticlesTweets",
    "UserOriginals",
    "UserReposts",
    "SearchTimeline",
    "SearchAdaptive",
    "Bookmarks",
    "BookmarkSearchTimeline",
    "Likes",
    "ListLatestTweetsTimeline",
    "ListTweetsTimeline",
    "CommunityTweetsTimeline",
    "CommunityExploreTimeline",
    "CommunityMediaTimeline",
    "NotificationsTimeline",
    "MediaTimeline",
    "GenericTimelineById",
    "ExplorePage",
    "ModeratedTimeline"
  ]);

  const state = {
    enabled: true,
    passiveCapture: true
  };

  const pending = new Map();
  const lastSent = new Map();
  let flushTimer = null;

  function validateTweetId(value) {
    if (typeof value === "string") {
      const trimmed = value.trim();
      return TWEET_ID_RE.test(trimmed) ? trimmed : null;
    }
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
      const asStr = String(value);
      return TWEET_ID_RE.test(asStr) ? asStr : null;
    }
    return null;
  }

  function sanitizeCount(value) {
    if (typeof value === "number") {
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        return null;
      }
      if (value < 0 || value > MAX_COUNT) {
        return null;
      }
      return value;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed || !STRICT_INT_STRING_RE.test(trimmed)) {
        return null;
      }
      const parsed = Number(trimmed.replace(/,/g, ""));
      if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
        return null;
      }
      if (parsed < 0 || parsed > MAX_COUNT) {
        return null;
      }
      return parsed;
    }
    return null;
  }

  function isActive() {
    return state.enabled && state.passiveCapture;
  }

  function extractAllowedOperation(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") {
      return null;
    }
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      if (
        parsed.origin !== window.location.origin &&
        !ALLOWED_ORIGINS.has(parsed.origin)
      ) {
        return null;
      }
      const match = GRAPHQL_PATH_RE.exec(parsed.pathname);
      if (!match) {
        return null;
      }
      const opName = match[1];
      if (ALLOWED_OPERATIONS.has(opName) || TWEET_OP_PATTERN.test(opName)) {
        return opName;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function readViewCountFromObject(obj) {
    const legacy = obj.legacy && typeof obj.legacy === "object" ? obj.legacy : null;
    if (legacy) {
      if (legacy.ext_views && typeof legacy.ext_views === "object") {
        const count = sanitizeCount(legacy.ext_views.count);
        if (count !== null) {
          return count;
        }
      }
      if (legacy.views && typeof legacy.views === "object") {
        const count = sanitizeCount(legacy.views.count);
        if (count !== null) {
          return count;
        }
      }
      if (Object.prototype.hasOwnProperty.call(legacy, "ext_views_count")) {
        const count = sanitizeCount(legacy.ext_views_count);
        if (count !== null) {
          return count;
        }
      }
    }

    if (obj.views && typeof obj.views === "object") {
      const count = sanitizeCount(obj.views.count);
      if (count !== null) {
        return count;
      }
    }

    if (obj.ext_views && typeof obj.ext_views === "object") {
      const count = sanitizeCount(obj.ext_views.count);
      if (count !== null) {
        return count;
      }
    }

    if (obj.public_metrics && typeof obj.public_metrics === "object") {
      const count = sanitizeCount(obj.public_metrics.impression_count);
      if (count !== null) {
        return count;
      }
    }

    return null;
  }

  function extractCountsFromPayload(root) {
    if (!root || typeof root !== "object") {
      return;
    }

    const seen = new WeakSet();
    const stack = [{ node: root, depth: 0 }];
    let visited = 0;

    while (stack.length > 0 && visited < MAX_VISITED) {
      const current = stack.pop();
      const node = current.node;
      const depth = current.depth;

      if (!node || typeof node !== "object" || depth > MAX_DEPTH) {
        continue;
      }
      if (seen.has(node)) {
        continue;
      }
      seen.add(node);
      visited += 1;

      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i -= 1) {
          const item = node[i];
          if (item && typeof item === "object") {
            stack.push({ node: item, depth: depth + 1 });
          }
        }
        continue;
      }

      const legacy = node.legacy && typeof node.legacy === "object" ? node.legacy : null;
      const rawId =
        node.rest_id !== undefined
          ? node.rest_id
          : legacy && legacy.id_str !== undefined
            ? legacy.id_str
            : node.id_str;
      const tweetId = validateTweetId(rawId);

      if (tweetId !== null) {
        const count = readViewCountFromObject(node);
        if (count !== null) {
          queueCount(tweetId, count);
        }
      }

      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i -= 1) {
        const value = node[keys[i]];
        if (value && typeof value === "object") {
          stack.push({ node: value, depth: depth + 1 });
        }
      }
    }
  }

  function queueCount(tweetId, count) {
    if (lastSent.get(tweetId) === count) {
      return;
    }
    pending.set(tweetId, count);
    if (flushTimer === null) {
      flushTimer = window.setTimeout(flushPending, FLUSH_DELAY_MS);
    }
  }

  function flushPending() {
    flushTimer = null;
    if (!isActive() || pending.size === 0) {
      pending.clear();
      return;
    }

    const batch = [];
    const iterator = pending.entries();
    let step = iterator.next();
    while (!step.done && batch.length < MAX_BATCH_SIZE) {
      const tweetId = step.value[0];
      const count = step.value[1];
      pending.delete(tweetId);
      if (lastSent.get(tweetId) !== count) {
        batch.push([tweetId, count]);
        if (lastSent.size >= MAX_SENT_CACHE) {
          lastSent.clear();
        }
        lastSent.set(tweetId, count);
      }
      step = iterator.next();
    }

    if (batch.length > 0) {
      try {
        window.postMessage(
          {
            [MESSAGE_TAG]: true,
            type: "COUNTS",
            entries: batch
          },
          window.location.origin
        );
      } catch (_) {
        // Swallow messaging errors silently.
      }
    }

    if (pending.size > 0 && flushTimer === null) {
      flushTimer = window.setTimeout(flushPending, FLUSH_DELAY_MS);
    }
  }

  function handleConfigMessage(event) {
    if (!event || event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const data = event.data;
    if (!data || typeof data !== "object" || data[MESSAGE_TAG] !== true) {
      return;
    }
    if (data.type !== "CONFIG") {
      return;
    }
    if (typeof data.enabled === "boolean") {
      state.enabled = data.enabled;
    }
    if (typeof data.passiveCapture === "boolean") {
      state.passiveCapture = data.passiveCapture;
    }
    if (!isActive()) {
      pending.clear();
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
    }
  }

  window.addEventListener("message", handleConfigMessage, false);

  function getFetchUrl(input) {
    if (typeof input === "string") {
      return input;
    }
    if (input && typeof input === "object") {
      if (typeof input.url === "string") {
        return input.url;
      }
      if (typeof input.href === "string") {
        return input.href;
      }
    }
    return "";
  }

  function patchFetch() {
    if (typeof window.fetch !== "function") {
      return;
    }
    const originalFetch = window.fetch;
    window.fetch = function patchedFetch(input, init) {
      let opName = null;
      try {
        if (isActive()) {
          opName = extractAllowedOperation(getFetchUrl(input));
        }
      } catch (_) {
        opName = null;
      }

      const fetchPromise = originalFetch.apply(this, arguments);

      if (opName && fetchPromise && typeof fetchPromise.then === "function") {
        fetchPromise.then(
          function onResponse(response) {
            try {
              if (!isActive() || !response || !response.ok) {
                return;
              }
              const contentType = response.headers
                ? response.headers.get("content-type") || ""
                : "";
              if (
                contentType &&
                contentType.toLowerCase().indexOf("json") === -1
              ) {
                return;
              }
              if (typeof response.clone !== "function") {
                return;
              }
              const cloned = response.clone();
              cloned.json().then(
                function onJson(payload) {
                  try {
                    if (isActive()) {
                      extractCountsFromPayload(payload);
                    }
                  } catch (_) {
                    // Swallow parsing/traversal errors.
                  }
                },
                function onJsonError() {
                  // Ignore non-JSON or aborted clones.
                }
              );
            } catch (_) {
              // Swallow hook errors.
            }
          },
          function onFetchError() {
            // Never affect the caller's rejection path.
          }
        );
      }

      return fetchPromise;
    };
  }

  function patchXHR() {
    if (typeof window.XMLHttpRequest !== "function") {
      return;
    }
    const proto = window.XMLHttpRequest.prototype;
    if (!proto || typeof proto.open !== "function" || typeof proto.send !== "function") {
      return;
    }

    const originalOpen = proto.open;
    const originalSend = proto.send;
    const xhrUrls = new WeakMap();

    proto.open = function patchedOpen(method, url) {
      try {
        xhrUrls.set(this, typeof url === "string" ? url : String(url || ""));
      } catch (_) {
        // Ignore.
      }
      return originalOpen.apply(this, arguments);
    };

    proto.send = function patchedSend() {
      try {
        if (isActive()) {
          const rawUrl = xhrUrls.get(this);
          const opName = extractAllowedOperation(rawUrl);
          if (opName && typeof this.addEventListener === "function") {
            const xhr = this;
            xhr.addEventListener(
              "load",
              function onLoad() {
                try {
                  if (!isActive()) {
                    return;
                  }
                  if (xhr.status < 200 || xhr.status >= 300) {
                    return;
                  }
                  const rt = xhr.responseType;
                  if (rt === "json") {
                    if (xhr.response && typeof xhr.response === "object") {
                      extractCountsFromPayload(xhr.response);
                    }
                    return;
                  }
                  if (rt !== "" && rt !== "text") {
                    return;
                  }
                  const text = xhr.responseText;
                  if (typeof text !== "string" || !text) {
                    return;
                  }
                  const payload = JSON.parse(text);
                  extractCountsFromPayload(payload);
                } catch (_) {
                  // Swallow XHR parse errors.
                }
              },
              { once: true }
            );
          }
        }
      } catch (_) {
        // Swallow hook setup errors.
      }
      return originalSend.apply(this, arguments);
    };
  }

  patchFetch();
  patchXHR();
})();
