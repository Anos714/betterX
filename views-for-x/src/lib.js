(function (global) {
  "use strict";

  const MAX_COUNT = 1e12;
  const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
  const CACHE_MAX_ENTRIES = 1000;
  const SETTINGS_KEY = "xv_settings_v1";
  const CACHE_KEY = "xv_counts_v1";
  const MESSAGE_TAG = "__xViewsForX";
  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    passiveCapture: true
  });

  const TWEET_ID_RE = /^\d{1,25}$/;
  const USERNAME_RE = /^[A-Za-z0-9_]{1,15}$/;
  const ABS_STATUS_RE =
    /^https?:\/\/(?:[A-Za-z0-9-]+\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})(?:\/analytics)?(?:[/?#]|$)/i;
  const REL_STATUS_RE =
    /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})(?:\/analytics)?(?:[/?#]|$)/i;
  const ABS_ANALYTICS_RE =
    /^https?:\/\/(?:[A-Za-z0-9-]+\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/analytics(?:[/?#]|$)/i;
  const REL_ANALYTICS_RE =
    /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/analytics(?:[/?#]|$)/i;
  const COMPACT_RE =
    /^\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([KMB])?(?:\s+views?)?\s*$/i;
  const STRICT_INT_STRING_RE = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;

  function validateTweetId(value) {
    if (typeof value !== "string" && typeof value !== "number") {
      return null;
    }
    if (typeof value === "number") {
      if (!Number.isSafeInteger(value) || value < 0) {
        return null;
      }
      const asStr = String(value);
      return TWEET_ID_RE.test(asStr) ? asStr : null;
    }
    const trimmed = value.trim();
    return TWEET_ID_RE.test(trimmed) ? trimmed : null;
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

  function trimTrailingZero(text) {
    return text.endsWith(".0") ? text.slice(0, -2) : text;
  }

  function formatCompactCount(value) {
    const count = sanitizeCount(value);
    if (count === null) {
      return "";
    }
    if (count < 1000) {
      return String(count);
    }
    if (count < 1e6) {
      const scaled = Math.round((count / 1000) * 10) / 10;
      if (scaled >= 1000) {
        return "1M";
      }
      return trimTrailingZero(scaled.toFixed(1)) + "K";
    }
    if (count < 1e9) {
      const scaled = Math.round((count / 1e6) * 10) / 10;
      if (scaled >= 1000) {
        return "1B";
      }
      return trimTrailingZero(scaled.toFixed(1)) + "M";
    }
    const scaled = Math.round((count / 1e9) * 10) / 10;
    return trimTrailingZero(scaled.toFixed(1)) + "B";
  }

  function formatExactCount(value) {
    const count = sanitizeCount(value);
    if (count === null) {
      return "";
    }
    return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function parseCompactCount(text) {
    if (typeof text !== "string") {
      return null;
    }
    const cleaned = text.replace(/\u00a0/g, " ").trim();
    if (!cleaned) {
      return null;
    }
    const match = COMPACT_RE.exec(cleaned);
    if (!match) {
      return null;
    }
    const numPart = match[1].replace(/,/g, "");
    const suffix = match[2] ? match[2].toUpperCase() : "";
    const numeric = Number(numPart);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return null;
    }
    if (!suffix && !Number.isInteger(numeric)) {
      return null;
    }
    let multiplier = 1;
    if (suffix === "K") {
      multiplier = 1e3;
    } else if (suffix === "M") {
      multiplier = 1e6;
    } else if (suffix === "B") {
      multiplier = 1e9;
    }
    const result = Math.round(numeric * multiplier);
    return sanitizeCount(result);
  }

  function extractStatusMetaFromHref(href) {
    if (typeof href !== "string") {
      return null;
    }
    const trimmed = href.trim();
    if (!trimmed) {
      return null;
    }
    const match = ABS_STATUS_RE.exec(trimmed) || REL_STATUS_RE.exec(trimmed);
    if (!match) {
      return null;
    }
    const username = match[1];
    const tweetId = validateTweetId(match[2]);
    if (!tweetId || !USERNAME_RE.test(username)) {
      return null;
    }
    return { username, tweetId };
  }

  function buildAnalyticsHref(username, tweetId, existingHref) {
    const validId = validateTweetId(tweetId);
    if (!validId) {
      return null;
    }
    if (typeof existingHref === "string") {
      const trimmed = existingHref.trim();
      const existingMatch =
        ABS_ANALYTICS_RE.exec(trimmed) || REL_ANALYTICS_RE.exec(trimmed);
      if (existingMatch && existingMatch[2] === validId) {
        return "/" + existingMatch[1] + "/status/" + validId + "/analytics";
      }
    }
    if (typeof username === "string" && USERNAME_RE.test(username.trim())) {
      return "/" + username.trim() + "/status/" + validId + "/analytics";
    }
    return null;
  }

  function clampCache(cacheObj, now, ttlMs, maxEntries) {
    const currentTime =
      typeof now === "number" && Number.isFinite(now) ? now : Date.now();
    const ttl =
      typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs >= 0
        ? ttlMs
        : CACHE_TTL_MS;
    const cap =
      typeof maxEntries === "number" &&
      Number.isInteger(maxEntries) &&
      maxEntries >= 0
        ? maxEntries
        : CACHE_MAX_ENTRIES;

    if (!cacheObj || typeof cacheObj !== "object" || cap === 0) {
      return {};
    }

    const entries = [];
    const keys = Object.keys(cacheObj);
    for (let i = 0; i < keys.length; i += 1) {
      const id = validateTweetId(keys[i]);
      if (!id) {
        continue;
      }
      const record = cacheObj[keys[i]];
      if (!record || typeof record !== "object") {
        continue;
      }
      const count = sanitizeCount(record.count);
      const ts = record.ts;
      if (
        count === null ||
        typeof ts !== "number" ||
        !Number.isFinite(ts) ||
        ts < 0
      ) {
        continue;
      }
      if (currentTime - ts > ttl) {
        continue;
      }
      entries.push([id, { count, ts }]);
    }

    entries.sort(function (a, b) {
      if (b[1].ts !== a[1].ts) {
        return b[1].ts - a[1].ts;
      }
      return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
    });

    const result = {};
    const limit = Math.min(entries.length, cap);
    for (let i = 0; i < limit; i += 1) {
      result[entries[i][0]] = entries[i][1];
    }
    return result;
  }

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== "object") {
      return {
        enabled: DEFAULT_SETTINGS.enabled,
        passiveCapture: DEFAULT_SETTINGS.passiveCapture
      };
    }
    return {
      enabled:
        typeof raw.enabled === "boolean"
          ? raw.enabled
          : DEFAULT_SETTINGS.enabled,
      passiveCapture:
        typeof raw.passiveCapture === "boolean"
          ? raw.passiveCapture
          : DEFAULT_SETTINGS.passiveCapture
    };
  }

  const api = {
    MAX_COUNT,
    CACHE_TTL_MS,
    CACHE_MAX_ENTRIES,
    SETTINGS_KEY,
    CACHE_KEY,
    MESSAGE_TAG,
    DEFAULT_SETTINGS,
    validateTweetId,
    sanitizeCount,
    formatCompactCount,
    formatExactCount,
    parseCompactCount,
    extractStatusMetaFromHref,
    buildAnalyticsHref,
    clampCache,
    normalizeSettings
  };

  if (typeof module === "object" && module && module.exports) {
    module.exports = api;
  }
  if (global && typeof global === "object") {
    global.XViewsLib = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
