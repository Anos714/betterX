# Views for X (Unofficial)

A minimal, zero-dependency Chrome Manifest V3 extension that restores the post view-count pill immediately before the Grok button on X (`x.com` / `twitter.com`), using only view counts X already loads in your browser.

```
Reply · Repost · Like · [bar-chart + view count] · Grok · Bookmark · Share
```

Grok and every native X control remain completely untouched.

> **Unofficial Notice:** This extension is unofficial and is not affiliated with, endorsed by, or sponsored by X Corp.

## Install (Unpacked)

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select the `views-for-x/` folder.
5. Open `https://x.com` or `https://twitter.com`.

No build step or `npm install` is required.

## Architecture & Data Flow

The extension uses three isolated layers and **no background service worker**:

1. **Passive Page Hook (`src/page-hook.js`, MAIN world, `document_start`)**
   - Patches `window.fetch` and `XMLHttpRequest.prototype.open`/`send` with an install guard.
   - Always returns the original `fetch` promise untouched and inspects `response.clone()` asynchronously.
   - Only inspects same-origin JSON responses matching `/i/api/graphql/<queryId>/<operationName>` for an allowlist of tweet-bearing operations.
   - Extracts only numeric view counts (`0..1e12`) from known fields (`legacy.ext_views.count`, `views.count`, `ext_views.count`, `legacy.ext_views_count`, `public_metrics.impression_count`) via an iterative traversal capped at depth 40 and 50,000 visited nodes.
   - Sends changed `[tweetId, count]` batches (max 250 per message, ~80 ms flush) via `window.postMessage` scoped to `location.origin`.
   - Pauses immediately when disabled or when **Passive capture** is turned off.

2. **Content Controller & Cache (`src/content.js`, ISOLATED world, `document_start`)**
   - Validates incoming messages from `page-hook.js` (`event.source === window`, `event.origin === location.origin`, ID regex, safe integer count range).
   - Stores settings in `chrome.storage.sync` (`xv_settings_v1`): `{ enabled: true, passiveCapture: true }`.
   - Stores only `{ [tweetId]: { count, ts } }` in `chrome.storage.local` (`xv_counts_v1`) with a 12-hour TTL, 1,000-entry cap, and ~800 ms debounced writes.
   - **DOM Fallback:** reads visible counts already rendered by X inside `a[href*="/status/<id>/analytics"]` links on tweet detail pages.
   - Skips injection if the action bar already displays a native view/analytics count.

3. **DOM Injection (`src/content.js`, Shadow DOM)**
   - Scans `article[data-testid="tweet"]` elements (skipping nested quote-tweet articles).
   - Finds the action bar containing Reply (`[data-testid="reply"]`) and Like/Unlike (`[data-testid="like"]`, `[data-testid="unlike"]`).
   - Inserts an encapsulated `<span data-xv-host>` with an open Shadow DOM immediately before the Grok button (fallback: before Bookmark, then after Like).
   - Keeps the host `hidden` (zero space reserved) until a real count is available.
   - Matches X's Light, Dim, and Lights Out themes using explicit muted gray (`rgb(113, 118, 123)`) and hover blue (`rgb(29, 155, 240)`).

## Why No Extra X Requests Are Made

The extension has no `fetch`, `XMLHttpRequest`, or background worker making outbound requests. It never calls X APIs, GraphQL endpoints, or any third-party server. If X does not provide a view count for a post in the current session, the pill stays hidden.

## Permissions Justification

- **`storage`**: Persist the two popup toggles (`chrome.storage.sync`) and the local bounded tweet-ID/count cache (`chrome.storage.local`).
- **`activeTab`**: Query the active tab's status (`XV_GET_STATUS`) when you open the popup so it can show **Visible now** and **Cached posts**.
- **Content script hosts (`https://x.com/*`, `https://twitter.com/*`)**: Required so the extension runs only on X. No `<all_urls>`, `host_permissions`, `tabs`, `webRequest`, or `scripting` permissions are requested.

## Privacy

- No servers, no backend, no analytics, no telemetry, no remote fonts/scripts/images.
- Only `{ tweetId, count, timestamp }` is cached locally. No usernames, tweet text, cookies, CSRF tokens, or response bodies are stored or logged.
- Use **Clear cached counts** in the popup at any time to wipe the local cache without resetting your preferences.

## Strict Mode (Passive Capture Off)

If you turn **Passive capture** off in the popup:
- The MAIN-world hook pauses immediately and stops reading GraphQL responses.
- Incoming `COUNTS` messages are ignored by the content script.
- Only view counts already rendered in the DOM (for example, inside `a[href*="/status/<id>/analytics"]` when you open a post) are cached and displayed.

## Limitations & Tradeoffs

- **Passive GraphQL inspection tradeoff:** To restore counts in timelines without making extra requests, `page-hook.js` reads cloned JSON responses from X's own same-origin GraphQL requests. If X removes view counts from timeline payloads or renames operation names, counts will only appear after opening a post (DOM fallback) until the allowlist is updated.
- **Selector changes:** X frequently updates DOM markup and `data-testid` attributes. The extension uses a ranked selector chain for Grok (`[data-testid="grok"]`, `[data-testid*="grok" i]`, `[aria-label*="grok" i]`, `[title*="grok" i]`, `a[href*="/grok" i]`) with Bookmark and Like fallbacks, but future UI changes may still require updates.
- **No live Chrome verification yet:** Automated unit and VM tests are included; see the testing checklist below for manual verification in a logged-in X session.

## Troubleshooting

- **No view counts appear:** Confirm **Show view counts** is enabled in the popup, and refresh the X tab once after installing.
- **Status says "Open x.com to see status.":** The popup only queries tabs where the content script is active (`x.com` / `twitter.com`).
- **Counts disappear after turning Passive capture off:** That is expected—open a post detail page so X renders its analytics link, and the DOM fallback will capture it.
- **Pill missing after Chrome reloads the extension:** Refresh the open X tab so the newly loaded content script attaches cleanly.

## Verification Checklist

Automated checks:
- `node --check src/lib.js src/page-hook.js src/content.js src/popup.js`
- `node --test tests/`
- Validate `manifest.json` as JSON

Manual checks on live `x.com`:
- Verify pill appears immediately before Grok on Home, Profile, Search, Bookmarks/List, and Tweet Detail.
- Verify no duplicate pills after scrolling or SPA route changes.
- Verify pill stays hidden when no count is available.
- Toggle **Show view counts** off/on and verify immediate removal/restoration.
- Toggle **Passive capture** off and verify only opened posts with visible analytics counts populate.
- Click **Clear cached counts** and verify pills hide and stats update.
- Check Light, Dim, and Lights Out themes, hover state, and keyboard focus ring.
- Confirm zero console errors and zero extra network requests triggered by the extension.

## Compliance

- This is an **unofficial** tool and is **not affiliated with X Corp.**
- It does **not** hide, remove, move, disable, or restyle Grok or any native X button.
- It does **not** scrape, automate clicks/typing/posting, bypass logins/paywalls/rate limits, or contact external servers.
- Passive inspection of browser responses and DOM injection may still be affected by X's Terms of Service or UI changes.
- Nothing in this repository is legal advice or a guarantee of compliance.
