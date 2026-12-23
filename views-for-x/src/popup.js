(function () {
  "use strict";

  const lib = globalThis.XViewsLib;
  const SETTINGS_KEY = lib ? lib.SETTINGS_KEY : "xv_settings_v1";
  const CACHE_KEY = lib ? lib.CACHE_KEY : "xv_counts_v1";
  const CACHE_TTL_MS = lib ? lib.CACHE_TTL_MS : 12 * 60 * 60 * 1000;
  const CACHE_MAX_ENTRIES = lib ? lib.CACHE_MAX_ENTRIES : 1000;

  const PASSIVE_ON_TEXT =
    "Reads view counts X already loads in your browser. No extra requests.";
  const PASSIVE_OFF_TEXT = "Only counts from posts you open will be shown.";

  const toggleEnabled = document.getElementById("toggle-enabled");
  const togglePassive = document.getElementById("toggle-passive");
  const passiveHelper = document.getElementById("passive-helper");
  const statVisible = document.getElementById("stat-visible");
  const statCached = document.getElementById("stat-cached");
  const statusNote = document.getElementById("status-note");
  const clearBtn = document.getElementById("clear-cache");
  const clearFeedback = document.getElementById("clear-feedback");
  const versionEl = document.getElementById("version");

  let feedbackTimer = null;
  let settings = {
    enabled: true,
    passiveCapture: true
  };

  function hasChromeApi() {
    return typeof chrome !== "undefined" && chrome && chrome.storage;
  }

  function normalizeSettings(raw) {
    if (lib && typeof lib.normalizeSettings === "function") {
      return lib.normalizeSettings(raw);
    }
    return {
      enabled: raw && typeof raw.enabled === "boolean" ? raw.enabled : true,
      passiveCapture:
        raw && typeof raw.passiveCapture === "boolean"
          ? raw.passiveCapture
          : true
    };
  }

  function applySettingsToUi() {
    toggleEnabled.checked = settings.enabled;
    togglePassive.checked = settings.passiveCapture;
    passiveHelper.textContent = settings.passiveCapture
      ? PASSIVE_ON_TEXT
      : PASSIVE_OFF_TEXT;
  }

  function saveSettings() {
    if (!hasChromeApi() || !chrome.storage.sync) {
      return;
    }
    try {
      chrome.storage.sync.set({ [SETTINGS_KEY]: settings }, function () {
        void chrome.runtime?.lastError;
      });
    } catch (_) {
      // Ignore storage failures gracefully.
    }
  }

  function formatNumber(n) {
    if (lib && typeof lib.formatExactCount === "function") {
      return lib.formatExactCount(n);
    }
    return String(n);
  }

  function refreshCachedCountFromStorage() {
    if (!hasChromeApi() || !chrome.storage.local) {
      statCached.textContent = "—";
      return;
    }
    try {
      chrome.storage.local.get([CACHE_KEY], function (result) {
        if (chrome.runtime?.lastError) {
          return;
        }
        const raw = result && result[CACHE_KEY];
        const pruned =
          lib && typeof lib.clampCache === "function"
            ? lib.clampCache(raw, Date.now(), CACHE_TTL_MS, CACHE_MAX_ENTRIES)
            : raw && typeof raw === "object"
              ? raw
              : {};
        statCached.textContent = formatNumber(Object.keys(pruned).length);
      });
    } catch (_) {
      statCached.textContent = "—";
    }
  }

  function refreshTabStatus() {
    refreshCachedCountFromStorage();

    if (
      !hasChromeApi() ||
      !chrome.tabs ||
      typeof chrome.tabs.query !== "function"
    ) {
      statVisible.textContent = "—";
      statusNote.hidden = false;
      return;
    }

    try {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (chrome.runtime?.lastError || !tabs || !tabs.length) {
          statVisible.textContent = "—";
          statusNote.hidden = false;
          return;
        }
        const tab = tabs[0];
        if (typeof tab.id !== "number") {
          statVisible.textContent = "—";
          statusNote.hidden = false;
          return;
        }
        try {
          chrome.tabs.sendMessage(
            tab.id,
            { type: "XV_GET_STATUS" },
            function (response) {
              if (chrome.runtime?.lastError || !response || !response.ok) {
                statVisible.textContent = "—";
                statusNote.hidden = false;
                return;
              }
              statusNote.hidden = true;
              statVisible.textContent = formatNumber(response.visibleNow || 0);
              statCached.textContent = formatNumber(response.cachedCount || 0);
            }
          );
        } catch (_) {
          statVisible.textContent = "—";
          statusNote.hidden = false;
        }
      });
    } catch (_) {
      statVisible.textContent = "—";
      statusNote.hidden = false;
    }
  }

  function showClearedFeedback() {
    clearFeedback.textContent = "Cleared";
    if (feedbackTimer !== null) {
      window.clearTimeout(feedbackTimer);
    }
    feedbackTimer = window.setTimeout(function () {
      feedbackTimer = null;
      clearFeedback.textContent = "";
    }, 1800);
  }

  toggleEnabled.addEventListener("change", function () {
    settings.enabled = Boolean(toggleEnabled.checked);
    applySettingsToUi();
    saveSettings();
    window.setTimeout(refreshTabStatus, 120);
  });

  togglePassive.addEventListener("change", function () {
    settings.passiveCapture = Boolean(togglePassive.checked);
    applySettingsToUi();
    saveSettings();
    window.setTimeout(refreshTabStatus, 120);
  });

  clearBtn.addEventListener("click", function () {
    if (!hasChromeApi() || !chrome.storage.local) {
      return;
    }
    try {
      chrome.storage.local.remove(CACHE_KEY, function () {
        if (chrome.runtime?.lastError) {
          return;
        }
        showClearedFeedback();
        refreshTabStatus();
      });
    } catch (_) {
      // Ignore errors gracefully.
    }
  });

  if (
    hasChromeApi() &&
    chrome.runtime &&
    typeof chrome.runtime.getManifest === "function"
  ) {
    try {
      const manifest = chrome.runtime.getManifest();
      if (manifest && manifest.version) {
        versionEl.textContent = "v" + manifest.version;
      }
    } catch (_) {
      // Keep default version label.
    }
  }

  if (hasChromeApi() && chrome.storage.sync) {
    try {
      chrome.storage.sync.get([SETTINGS_KEY], function (result) {
        if (!chrome.runtime?.lastError) {
          settings = normalizeSettings(result && result[SETTINGS_KEY]);
          applySettingsToUi();
        }
        refreshTabStatus();
      });
    } catch (_) {
      applySettingsToUi();
      refreshTabStatus();
    }
  } else {
    applySettingsToUi();
    refreshTabStatus();
  }
})();
