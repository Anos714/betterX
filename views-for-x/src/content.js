(function () {
  "use strict";

  const lib = globalThis.XViewsLib;
  if (!lib) {
    return;
  }

  const MESSAGE_TAG = lib.MESSAGE_TAG;
  const SETTINGS_KEY = lib.SETTINGS_KEY;
  const CACHE_KEY = lib.CACHE_KEY;
  const CACHE_TTL_MS = lib.CACHE_TTL_MS;
  const CACHE_MAX_ENTRIES = lib.CACHE_MAX_ENTRIES;
  const WRITE_DEBOUNCE_MS = 800;

  const HOST_ATTR = "data-xv-host";
  const TWEET_ID_ATTR = "data-tweet-id";

  const REPLY_SELECTORS = [
    '[data-testid="reply"]',
    '[data-engagement-action="reply"]',
    'button[aria-label*="reply" i]',
    'a[aria-label*="reply" i]',
    '[role="button"][aria-label*="reply" i]',
    'button[aria-label*="replies" i]',
    '[role="button"][aria-label*="replies" i]'
  ];

  const LIKE_SELECTORS = [
    '[data-testid="like"]',
    '[data-testid="unlike"]',
    '[data-engagement-action="like"]',
    'button[aria-label*="like" i]',
    '[role="button"][aria-label*="like" i]'
  ];

  const GROK_SELECTORS = [
    '[data-testid="grok"]',
    '[data-testid*="grok" i]',
    'button:has(svg[data-icon="icon-logo-grok"])',
    '[aria-label*="explain this post" i]',
    '[aria-label*="grok" i]',
    '[title*="grok" i]',
    'a[href*="/grok" i]'
  ];

  const BOOKMARK_SELECTORS = [
    '[data-testid="bookmark"]',
    '[data-testid="removeBookmark"]',
    '[data-engagement-action="bookmark"]',
    'button[aria-label*="bookmark" i]',
    '[role="button"][aria-label*="bookmark" i]'
  ];

  const SHADOW_CSS = [
    ":host {",
    "  display: inline-flex;",
    "  flex: 1 1 0;",
    "  min-width: 0;",
    "  align-items: center;",
    "  color: rgb(113, 118, 123);",
    '  font-family: TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;',
    "  font-size: 13px;",
    "  line-height: 16px;",
    "  font-weight: 400;",
    "  letter-spacing: normal;",
    "  -webkit-font-smoothing: antialiased;",
    "  user-select: none;",
    "}",
    ":host([hidden]) {",
    "  display: none !important;",
    "}",
    ".xv-pill {",
    "  display: inline-flex;",
    "  align-items: center;",
    "  gap: 4px;",
    "  height: 34px;",
    "  padding: 0 8px;",
    "  margin-left: -8px;",
    "  border-radius: 9999px;",
    "  color: inherit;",
    "  background: transparent;",
    "  text-decoration: none;",
    "  cursor: pointer;",
    "  font: inherit;",
    "  white-space: nowrap;",
    "  transition: background-color 140ms ease, color 140ms ease, opacity 120ms ease;",
    "  box-sizing: border-box;",
    "  outline: none;",
    "}",
    ".xv-pill:hover {",
    "  color: rgb(29, 155, 240);",
    "  background-color: rgba(29, 155, 240, 0.1);",
    "}",
    ".xv-pill:active {",
    "  color: rgb(29, 155, 240);",
    "  background-color: rgba(29, 155, 240, 0.2);",
    "}",
    ".xv-pill:focus-visible {",
    "  color: rgb(29, 155, 240);",
    "  outline: 2px solid rgb(29, 155, 240);",
    "  outline-offset: 2px;",
    "}",
    ".xv-icon {",
    "  width: 18.75px;",
    "  height: 18.75px;",
    "  flex: 0 0 auto;",
    "  display: block;",
    "}",
    ".xv-count {",
    "  font-variant-numeric: tabular-nums;",
    "  line-height: 16px;",
    "}",
    ".xv-pill.xv-appear {",
    "  animation: xvFadeIn 120ms ease both;",
    "}",
    "@keyframes xvFadeIn {",
    "  from { opacity: 0; }",
    "  to { opacity: 1; }",
    "}",
    "@media (prefers-reduced-motion: reduce) {",
    "  .xv-pill {",
    "    transition: none;",
    "  }",
    "  .xv-pill.xv-appear {",
    "    animation: none;",
    "  }",
    "}"
  ].join("\n");

  const PILL_MARKUP =
    '<style>' +
    SHADOW_CSS +
    "</style>" +
    '<a class="xv-pill" part="pill" rel="noopener">' +
    '<svg class="xv-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none">' +
    '<path d="M6 20V13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' +
    '<path d="M12 20V9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' +
    '<path d="M18 20V5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' +
    "</svg>" +
    '<span class="xv-count"></span>' +
    "</a>";

  let settings = {
    enabled: lib.DEFAULT_SETTINGS.enabled,
    passiveCapture: lib.DEFAULT_SETTINGS.passiveCapture
  };

  let cache = {};
  let cacheDirty = false;
  let writeTimer = null;

  let barHosts = new WeakMap();
  const hostsByTweetId = new Map();
  const allHosts = new Set();

  let observer = null;
  let pendingRoots = new Set();
  let scanScheduled = false;
  let fullRescanRequested = false;
  let started = false;
  let lastUrl = location.href;
  let stoppedForInvalidContext = false;

  function isContextValid() {
    if (stoppedForInvalidContext) {
      return false;
    }
    try {
      return Boolean(
        typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id
      );
    } catch (_) {
      stoppedForInvalidContext = true;
      return false;
    }
  }

  function handleContextLost() {
    stoppedForInvalidContext = true;
    disconnectObserver();
    if (writeTimer !== null) {
      clearTimeout(writeTimer);
      writeTimer = null;
    }
  }

  function postConfigToPageHook() {
    try {
      window.postMessage(
        {
          [MESSAGE_TAG]: true,
          type: "CONFIG",
          enabled: settings.enabled,
          passiveCapture: settings.passiveCapture
        },
        window.location.origin
      );
    } catch (_) {
      // Ignore postMessage failures.
    }
  }

  function scheduleCacheWrite() {
    if (!isContextValid() || !cacheDirty) {
      return;
    }
    if (writeTimer !== null) {
      return;
    }
    writeTimer = window.setTimeout(function flushCacheWrite() {
      writeTimer = null;
      if (!cacheDirty || !isContextValid()) {
        return;
      }
      cacheDirty = false;
      cache = lib.clampCache(cache, Date.now(), CACHE_TTL_MS, CACHE_MAX_ENTRIES);
      try {
        chrome.storage.local.set({ [CACHE_KEY]: cache }, function () {
          void chrome.runtime?.lastError;
        });
      } catch (_) {
        handleContextLost();
      }
    }, WRITE_DEBOUNCE_MS);
  }

  function recordCount(tweetId, count, ts) {
    const id = lib.validateTweetId(tweetId);
    const validCount = lib.sanitizeCount(count);
    if (!id || validCount === null) {
      return false;
    }
    const timestamp =
      typeof ts === "number" && Number.isFinite(ts) ? ts : Date.now();
    const existing = cache[id];
    if (existing && existing.count === validCount) {
      if (timestamp - existing.ts > 60 * 1000) {
        existing.ts = timestamp;
        cacheDirty = true;
      }
      return false;
    }
    cache[id] = { count: validCount, ts: timestamp };
    cacheDirty = true;
    scheduleCacheWrite();
    updateHostsForTweetId(id);
    return true;
  }

  function getCachedCount(tweetId) {
    const entry = cache[tweetId];
    if (!entry) {
      return null;
    }
    if (Date.now() - entry.ts > CACHE_TTL_MS) {
      delete cache[tweetId];
      cacheDirty = true;
      return null;
    }
    return entry.count;
  }

  function handleWindowMessage(event) {
    if (stoppedForInvalidContext) {
      return;
    }
    if (!event || event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const data = event.data;
    if (!data || typeof data !== "object" || data[MESSAGE_TAG] !== true) {
      return;
    }
    if (data.type !== "COUNTS" || !Array.isArray(data.entries)) {
      return;
    }
    if (!settings.enabled || !settings.passiveCapture) {
      return;
    }

    const now = Date.now();
    const maxLen = Math.min(data.entries.length, 500);
    let recordedAny = false;
    for (let i = 0; i < maxLen; i += 1) {
      const pair = data.entries[i];
      if (!Array.isArray(pair) || pair.length < 2) {
        continue;
      }
      const id = lib.validateTweetId(pair[0]);
      const count = lib.sanitizeCount(pair[1]);
      if (id === null || count === null) {
        continue;
      }
      if (recordCount(id, count, now)) {
        recordedAny = true;
      }
    }
    if (recordedAny && settings.enabled) {
      scheduleScan(null, true);
    }
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) {
      return false;
    }
    if (el.hidden) {
      return false;
    }
    const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (style && (style.display === "none" || style.visibility === "hidden")) {
      return false;
    }
    return true;
  }

  function isNestedTweetArticle(article) {
    let parent = article.parentElement;
    while (parent) {
      if (parent.matches && parent.matches('article[data-testid="tweet"]')) {
        return true;
      }
      parent = parent.parentElement;
    }
    return false;
  }

  function extractTweetMeta(article) {
    const timeLinks = article.querySelectorAll('a[href*="/status/"] time');
    for (let i = 0; i < timeLinks.length; i += 1) {
      const anchor = timeLinks[i].closest('a[href*="/status/"]');
      if (!anchor) {
        continue;
      }
      const meta = lib.extractStatusMetaFromHref(anchor.getAttribute("href") || "");
      if (meta) {
        return meta;
      }
    }

    const fallbackLinks = article.querySelectorAll('a[href*="/status/"]');
    for (let i = 0; i < fallbackLinks.length; i += 1) {
      const meta = lib.extractStatusMetaFromHref(
        fallbackLinks[i].getAttribute("href") || ""
      );
      if (meta) {
        return meta;
      }
    }
    return null;
  }

  function findFirstBySelectors(root, selectors) {
    if (!root || !root.querySelector) {
      return null;
    }
    for (let i = 0; i < selectors.length; i += 1) {
      const el = root.querySelector(selectors[i]);
      if (el) {
        return el;
      }
    }
    return null;
  }

  function findReplyControl(root) {
    return findFirstBySelectors(root, REPLY_SELECTORS);
  }

  function findLikeControl(root) {
    return findFirstBySelectors(root, LIKE_SELECTORS);
  }

  function isTweetActionBar(group) {
    if (!group || group.nodeType !== 1) {
      return false;
    }
    return Boolean(findReplyControl(group) && findLikeControl(group));
  }

  function findActionBar(article) {
    const groups = article.querySelectorAll('[role="group"]');
    for (let i = 0; i < groups.length; i += 1) {
      if (isTweetActionBar(groups[i])) {
        return groups[i];
      }
    }

    const reply = findReplyControl(article);
    const like = findLikeControl(article);
    if (reply && like) {
      let node = reply.parentElement;
      while (node && node !== article) {
        if (node.contains(like)) {
          return node;
        }
        node = node.parentElement;
      }
    }
    return null;
  }

  function findOwnerContainerForBar(bar) {
    const tagged =
      bar.closest &&
      (bar.closest('article[data-testid="tweet"]') || bar.closest("article"));
    if (tagged) {
      return tagged;
    }
    let current = bar.parentElement;
    let steps = 0;
    while (current && current !== document.body && steps < 12) {
      const groups = current.querySelectorAll('[role="group"]');
      let actionBars = 0;
      for (let i = 0; i < groups.length; i += 1) {
        if (isTweetActionBar(groups[i])) {
          actionBars += 1;
          if (actionBars > 1) {
            return null;
          }
        }
      }
      if (current.querySelector('a[href*="/status/"]')) {
        return current;
      }
      current = current.parentElement;
      steps += 1;
    }
    return null;
  }

  function findItemsContainer(bar) {
    const reply = findReplyControl(bar);
    const like = findLikeControl(bar);
    if (!reply || !like) {
      return null;
    }
    let node = reply;
    while (node && node !== bar) {
      const parent = node.parentElement;
      if (parent && parent.contains(like)) {
        return parent;
      }
      node = parent;
    }
    return null;
  }

  function resolveDirectChild(container, el) {
    let current = el;
    while (current && current.parentElement && current.parentElement !== container) {
      current = current.parentElement;
    }
    return current && current.parentElement === container ? current : null;
  }

  function findVisibleBySelectors(root, selectors) {
    for (let i = 0; i < selectors.length; i += 1) {
      const nodes = root.querySelectorAll(selectors[i]);
      for (let j = 0; j < nodes.length; j += 1) {
        if (isElementVisible(nodes[j])) {
          return nodes[j];
        }
      }
    }
    return null;
  }

  function findInsertionPoint(container) {
    const grokEl = findVisibleBySelectors(container, GROK_SELECTORS);
    if (grokEl) {
      const grokItem = resolveDirectChild(container, grokEl);
      if (grokItem) {
        return { ref: grokItem, position: "before" };
      }
    }

    const bookmarkEl = findVisibleBySelectors(container, BOOKMARK_SELECTORS);
    if (bookmarkEl) {
      const bookmarkItem = resolveDirectChild(container, bookmarkEl);
      if (bookmarkItem) {
        return { ref: bookmarkItem, position: "before" };
      }
    }

    const likeEl = findLikeControl(container);
    if (likeEl) {
      const likeItem = resolveDirectChild(container, likeEl);
      if (likeItem) {
        return { ref: likeItem, position: "after" };
      }
    }

    return null;
  }

  function hasNativeViewsInBar(bar, tweetId) {
    const anchors = bar.querySelectorAll('a[href*="/analytics"]');
    for (let i = 0; i < anchors.length; i += 1) {
      const anchor = anchors[i];
      if (anchor.hasAttribute(HOST_ATTR) || anchor.closest("[" + HOST_ATTR + "]")) {
        continue;
      }
      const href = anchor.getAttribute("href") || "";
      const meta = lib.extractStatusMetaFromHref(href);
      if (meta && meta.tweetId === tweetId) {
        const parsed = lib.parseCompactCount(anchor.textContent || "");
        if (parsed !== null) {
          recordCount(tweetId, parsed, Date.now());
          if (isElementVisible(anchor)) {
            const rect = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
            if (!rect || rect.width > 0) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function harvestDomAnalyticsCounts(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const anchors = [];
    if (root && root.nodeType === 1 && root.matches && root.matches('a[href*="/analytics"]')) {
      anchors.push(root);
    }
    const found = scope.querySelectorAll('a[href*="/analytics"]');
    for (let i = 0; i < found.length; i += 1) {
      anchors.push(found[i]);
    }
    for (let i = 0; i < anchors.length; i += 1) {
      const anchor = anchors[i];
      if (anchor.closest("[" + HOST_ATTR + "]")) {
        continue;
      }
      const href = anchor.getAttribute("href") || "";
      if (href.indexOf("/status/") === -1 || href.indexOf("/analytics") === -1) {
        continue;
      }
      const meta = lib.extractStatusMetaFromHref(href);
      if (!meta) {
        continue;
      }
      const text = anchor.textContent || "";
      let parsed = lib.parseCompactCount(text);
      if (parsed === null) {
        const ariaLabel = anchor.getAttribute("aria-label") || "";
        const ariaMatch = /^\s*([\d,.]+\s*[KMB]?)\s+views?\b/i.exec(ariaLabel);
        if (ariaMatch) {
          parsed = lib.parseCompactCount(ariaMatch[1]);
        }
      }
      if (parsed !== null) {
        recordCount(meta.tweetId, parsed, Date.now());
      }
    }
  }

  function trackHost(tweetId, host) {
    allHosts.add(host);
    let set = hostsByTweetId.get(tweetId);
    if (!set) {
      set = new Set();
      hostsByTweetId.set(tweetId, set);
    }
    set.add(host);
  }

  function untrackHost(tweetId, host) {
    allHosts.delete(host);
    const set = hostsByTweetId.get(tweetId);
    if (set) {
      set.delete(host);
      if (set.size === 0) {
        hostsByTweetId.delete(tweetId);
      }
    }
  }

  function createHostElement(meta) {
    const host = document.createElement("span");
    host.setAttribute(HOST_ATTR, "1");
    host.setAttribute(TWEET_ID_ATTR, meta.tweetId);
    host.hidden = true;

    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = PILL_MARKUP;

    const pill = shadow.querySelector(".xv-pill");
    const countEl = shadow.querySelector(".xv-count");

    const analyticsHref = lib.buildAnalyticsHref(meta.username, meta.tweetId);
    if (analyticsHref) {
      pill.setAttribute("href", analyticsHref);
    }

    pill.addEventListener("click", function onPillClick(event) {
      event.stopPropagation();
    });

    host._xvState = {
      tweetId: meta.tweetId,
      username: meta.username,
      pill,
      countEl,
      hasAppeared: false
    };

    return host;
  }

  function applyCountToHost(host) {
    const info = host._xvState;
    if (!info) {
      return;
    }
    const count = getCachedCount(info.tweetId);
    if (count === null || !settings.enabled) {
      host.hidden = true;
      info.countEl.textContent = "";
      info.hasAppeared = false;
      info.pill.classList.remove("xv-appear");
      return;
    }

    const compact = lib.formatCompactCount(count);
    const exact = lib.formatExactCount(count);
    const unit = count === 1 ? "view" : "views";

    info.countEl.textContent = compact;
    info.pill.setAttribute("title", exact + " " + unit);
    info.pill.setAttribute(
      "aria-label",
      exact + " " + unit + ". View post analytics"
    );

    const analyticsHref = lib.buildAnalyticsHref(
      info.username,
      info.tweetId,
      info.pill.getAttribute("href") || undefined
    );
    if (analyticsHref) {
      info.pill.setAttribute("href", analyticsHref);
    }

    host.hidden = false;
    if (!info.hasAppeared) {
      info.hasAppeared = true;
      info.pill.classList.add("xv-appear");
    }
  }

  function updateHostsForTweetId(tweetId) {
    const set = hostsByTweetId.get(tweetId);
    if (!set) {
      return;
    }
    set.forEach(function (host) {
      if (!host.isConnected) {
        untrackHost(tweetId, host);
        return;
      }
      applyCountToHost(host);
    });
  }

  function hideAllHosts() {
    allHosts.forEach(function (host) {
      if (!host.isConnected) {
        const id = host._xvState ? host._xvState.tweetId : "";
        if (id) {
          untrackHost(id, host);
        } else {
          allHosts.delete(host);
        }
        return;
      }
      applyCountToHost(host);
    });
  }

  function removeAllHosts() {
    allHosts.forEach(function (host) {
      if (host.parentNode) {
        host.parentNode.removeChild(host);
      }
    });
    allHosts.clear();
    hostsByTweetId.clear();
    barHosts = new WeakMap();
  }

  function processBarWithMeta(bar, meta) {
    if (!settings.enabled || !bar || !bar.isConnected || !meta) {
      return;
    }

    if (hasNativeViewsInBar(bar, meta.tweetId)) {
      const prevHost = barHosts.get(bar);
      if (prevHost && prevHost.parentNode) {
        prevHost.parentNode.removeChild(prevHost);
        untrackHost(prevHost._xvState.tweetId, prevHost);
        barHosts.delete(bar);
      }
      return;
    }

    const existingHost = barHosts.get(bar);
    if (existingHost && existingHost.isConnected) {
      if (existingHost._xvState.tweetId !== meta.tweetId) {
        untrackHost(existingHost._xvState.tweetId, existingHost);
        existingHost._xvState.tweetId = meta.tweetId;
        existingHost._xvState.username = meta.username;
        existingHost.setAttribute(TWEET_ID_ATTR, meta.tweetId);
        const newHref = lib.buildAnalyticsHref(meta.username, meta.tweetId);
        if (newHref) {
          existingHost._xvState.pill.setAttribute("href", newHref);
        }
        trackHost(meta.tweetId, existingHost);
      }
      applyCountToHost(existingHost);
      return;
    }

    const container = findItemsContainer(bar);
    if (!container) {
      return;
    }

    const insertion = findInsertionPoint(container);
    if (!insertion) {
      return;
    }

    const host = createHostElement(meta);
    if (insertion.position === "before") {
      container.insertBefore(host, insertion.ref);
    } else {
      container.insertBefore(host, insertion.ref.nextSibling);
    }

    barHosts.set(bar, host);
    trackHost(meta.tweetId, host);
    applyCountToHost(host);
  }

  function processArticle(article) {
    if (!settings.enabled || !article || !article.isConnected) {
      return;
    }
    if (isNestedTweetArticle(article)) {
      return;
    }

    const meta = extractTweetMeta(article);
    if (!meta) {
      return;
    }

    const bar = findActionBar(article);
    if (!bar) {
      return;
    }

    processBarWithMeta(bar, meta);
  }

  function processActionBar(bar) {
    if (!settings.enabled || !bar || !bar.isConnected) {
      return;
    }
    if (!isTweetActionBar(bar)) {
      return;
    }
    const owner = findOwnerContainerForBar(bar);
    if (!owner) {
      return;
    }
    if (
      owner.matches &&
      owner.matches('article[data-testid="tweet"]') &&
      isNestedTweetArticle(owner)
    ) {
      return;
    }
    const meta = extractTweetMeta(owner);
    if (!meta) {
      return;
    }
    processBarWithMeta(bar, meta);
  }

  function scanRoot(root) {
    if (!settings.enabled || !root) {
      return;
    }
    harvestDomAnalyticsCounts(root);

    if (root.nodeType === 1 && root.matches) {
      if (root.matches('article[data-testid="tweet"], article')) {
        processArticle(root);
      } else if (root.matches('[role="group"]')) {
        processActionBar(root);
      }
    }
    if (root.querySelectorAll) {
      const articles = root.querySelectorAll(
        'article[data-testid="tweet"], article'
      );
      for (let i = 0; i < articles.length; i += 1) {
        processArticle(articles[i]);
      }
      const groups = root.querySelectorAll('[role="group"]');
      for (let i = 0; i < groups.length; i += 1) {
        processActionBar(groups[i]);
      }
    }
  }

  function cleanupDisconnectedHosts() {
    allHosts.forEach(function (host) {
      if (!host.isConnected) {
        const id = host._xvState ? host._xvState.tweetId : "";
        if (id) {
          untrackHost(id, host);
        } else {
          allHosts.delete(host);
        }
      }
    });
  }

  function flushScanQueue() {
    scanScheduled = false;
    if (!settings.enabled || stoppedForInvalidContext) {
      pendingRoots.clear();
      fullRescanRequested = false;
      return;
    }

    if (location.href !== lastUrl) {
      lastUrl = location.href;
      fullRescanRequested = true;
    }

    if (fullRescanRequested) {
      fullRescanRequested = false;
      pendingRoots.clear();
      scanRoot(document.body || document.documentElement);
      cleanupDisconnectedHosts();
      return;
    }

    const roots = Array.from(pendingRoots);
    pendingRoots.clear();
    for (let i = 0; i < roots.length; i += 1) {
      if (roots[i] && roots[i].isConnected) {
        scanRoot(roots[i]);
      }
    }
    cleanupDisconnectedHosts();
  }

  function scheduleScan(root, isFull) {
    if (!settings.enabled || stoppedForInvalidContext) {
      return;
    }
    if (isFull) {
      fullRescanRequested = true;
    } else if (root) {
      pendingRoots.add(root);
    }
    if (scanScheduled) {
      return;
    }
    scanScheduled = true;
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(flushScanQueue);
    } else {
      window.setTimeout(flushScanQueue, 16);
    }
  }

  function isOwnMutationTarget(node) {
    if (!node || node.nodeType !== 1) {
      return false;
    }
    return node.hasAttribute && node.hasAttribute(HOST_ATTR);
  }

  function connectObserver() {
    if (observer || !document.body || !settings.enabled) {
      return;
    }
    observer = new MutationObserver(function onMutations(mutations) {
      if (!settings.enabled || stoppedForInvalidContext) {
        return;
      }
      for (let i = 0; i < mutations.length; i += 1) {
        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j += 1) {
          const node = added[j];
          if (node.nodeType !== 1 || isOwnMutationTarget(node)) {
            continue;
          }
          if (
            (node.matches &&
              (node.matches('article[data-testid="tweet"], article') ||
                node.matches('[role="group"]') ||
                node.matches('[data-testid="reply"], [aria-label*="reply" i]') ||
                node.matches('a[href*="/analytics"]'))) ||
            (node.querySelector &&
              (node.querySelector('article[data-testid="tweet"], article') ||
                node.querySelector('[role="group"]') ||
                node.querySelector('a[href*="/analytics"]')))
          ) {
            const ownerArticle =
              node.closest &&
              (node.closest('article[data-testid="tweet"]') ||
                node.closest("article"));
            scheduleScan(ownerArticle || node, false);
          }
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function disconnectObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    pendingRoots.clear();
  }

  function countVisibleNow() {
    let visible = 0;
    allHosts.forEach(function (host) {
      if (host.isConnected && !host.hidden) {
        visible += 1;
      }
    });
    return visible;
  }

  function handleRuntimeMessage(message, sender, sendResponse) {
    if (!isContextValid()) {
      return false;
    }
    if (!message || message.type !== "XV_GET_STATUS") {
      return false;
    }
    cache = lib.clampCache(cache, Date.now(), CACHE_TTL_MS, CACHE_MAX_ENTRIES);
    sendResponse({
      ok: true,
      visibleNow: countVisibleNow(),
      cachedCount: Object.keys(cache).length,
      enabled: settings.enabled,
      passiveCapture: settings.passiveCapture
    });
    return true;
  }

  function mergeCacheObjects(baseObj, incomingObj) {
    const merged = {};
    const apply = function (src) {
      if (!src || typeof src !== "object") {
        return;
      }
      const keys = Object.keys(src);
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        const rec = src[k];
        if (!rec || typeof rec !== "object") {
          continue;
        }
        const prev = merged[k];
        if (!prev || rec.ts >= prev.ts) {
          merged[k] = rec;
        }
      }
    };
    apply(baseObj);
    apply(incomingObj);
    return lib.clampCache(merged, Date.now(), CACHE_TTL_MS, CACHE_MAX_ENTRIES);
  }

  function handleStorageChanged(changes, areaName) {
    if (!isContextValid()) {
      return;
    }
    if (areaName === "sync" && changes[SETTINGS_KEY]) {
      const next = lib.normalizeSettings(changes[SETTINGS_KEY].newValue);
      const wasEnabled = settings.enabled;
      settings = next;
      postConfigToPageHook();

      if (!settings.enabled) {
        disconnectObserver();
        removeAllHosts();
      } else if (!wasEnabled) {
        connectObserver();
        scheduleScan(null, true);
      }
    }

    if (areaName === "local" && changes[CACHE_KEY]) {
      if (!changes[CACHE_KEY].newValue) {
        cache = {};
        cacheDirty = false;
        hideAllHosts();
      } else {
        cache = mergeCacheObjects(cache, changes[CACHE_KEY].newValue);
        hideAllHosts();
      }
    }
  }

  function startDomObserver() {
    if (started) {
      return;
    }
    started = true;
    if (settings.enabled) {
      connectObserver();
      scheduleScan(null, true);
    }
    window.addEventListener("popstate", function () {
      scheduleScan(null, true);
    });
    window.addEventListener("hashchange", function () {
      scheduleScan(null, true);
    });
  }

  window.addEventListener("message", handleWindowMessage, false);

  if (isContextValid()) {
    try {
      chrome.storage.onChanged.addListener(handleStorageChanged);
      chrome.runtime.onMessage.addListener(handleRuntimeMessage);
      chrome.storage.sync.get([SETTINGS_KEY], function (syncResult) {
        if (!isContextValid()) {
          return;
        }
        settings = lib.normalizeSettings(syncResult && syncResult[SETTINGS_KEY]);
        postConfigToPageHook();

        chrome.storage.local.get([CACHE_KEY], function (localResult) {
          if (!isContextValid()) {
            return;
          }
          const rawCache = localResult && localResult[CACHE_KEY];
          cache = mergeCacheObjects(rawCache, cache);
          if (started && settings.enabled) {
            scheduleScan(null, true);
          }
        });
      });
    } catch (_) {
      handleContextLost();
    }
  }

  postConfigToPageHook();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startDomObserver, { once: true });
  } else {
    startDomObserver();
  }
})();
