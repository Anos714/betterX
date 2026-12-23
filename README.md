<div align="center">

<img src="views-for-x/icons/icon.svg" alt="Views for X" width="72" height="72" />

# betterX — Views for X (Unofficial)

**Post views are back. Right before Grok.**

A lightweight, privacy-first Chrome Manifest V3 extension that restores native post view counts on X (`x.com` / `twitter.com`) using only data your browser already loads — zero extra requests, zero servers, zero tracking.

[![Version](https://img.shields.io/badge/version-1.0.0-1d9bf0?style=flat-square)](views-for-x/manifest.json)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-16181c?style=flat-square)](https://developer.chrome.com/docs/extensions/mv3/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-16181c?style=flat-square)](views-for-x/src/lib.js)
[![License: MIT](https://img.shields.io/badge/license-MIT-16181c?style=flat-square)](LICENSE)

<br />

<img src="launch-assets/views-for-x-cover-1600x900.png" alt="Views for X — Before and After comparison" width="100%" />

</div>

---

## Why betterX?

X moved post view counts behind an extra click in the redesigned action bar. **Views for X** puts a compact, native-looking view-count pill right back where it belongs — immediately before the Grok button — without touching Grok or any native X control:

```text
Reply  ·  Repost  ·  Like  ·  [📊 1.7K]  ·  Grok  ·  Bookmark  ·  Share
```

- **Zero extra requests** — never calls X APIs, GraphQL endpoints, or any external server.
- **100% local & passive** — only observes responses X already fetches in your current browser tab.
- **Native Shadow DOM UI** — matches Light, Dim, and Lights Out themes with crisp hover and focus states.
- **Never fabricates counts** — stays completely hidden (zero space reserved) until a real count exists.
- **Strict Mode** — turn **Passive capture** off anytime to show counts only for posts you open directly.

---

## Demo & Launch Assets

| Asset | File | Spec |
| :--- | :--- | :--- |
| Cover Post Image | [`launch-assets/views-for-x-cover-1600x900.png`](launch-assets/views-for-x-cover-1600x900.png) | `1600 × 900` PNG (16:9) |
| Launch Promo Video | [`launch-assets/views-for-x-launch-1920x1080.mp4`](launch-assets/views-for-x-launch-1920x1080.mp4) | `1920 × 1080` MP4 · 60 fps · H.264 + AAC |

---

## Installation (Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/Anos714/betterX.git
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked**.
5. Select the [`views-for-x/`](views-for-x) directory.
6. Open `https://x.com` or `https://twitter.com` and refresh the tab once.

No `npm install` or build step required.

---

## Architecture

The extension runs in three isolated layers with **no background service worker**:

```text
┌────────────────────────────────────────────────────────────────────┐
│  1. MAIN world — views-for-x/src/page-hook.js (document_start)    │
│     • Passively wraps window.fetch and XMLHttpRequest              │
│     • Filters X GraphQL endpoints (/i/api/graphql & /graphql)      │
│     • Iterative WeakSet traversal (depth ≤ 40, nodes ≤ 50,000)     │
│     • Batches validated [tweetId, count] pairs via postMessage     │
└────────────────────────────────┬───────────────────────────────────┘
                                 │ window.postMessage (origin-checked)
                                 ▼
┌────────────────────────────────────────────────────────────────────┐
│  2. ISOLATED world — views-for-x/src/content.js + src/lib.js      │
│     • Validates tweetId & integer count (0..1e12)                  │
│     • chrome.storage.sync  -> xv_settings_v1 (2 toggles)           │
│     • chrome.storage.local -> xv_counts_v1 (12h TTL, max 1,000)    │
│     • DOM fallback for a[href*="/analytics"] on tweet detail pages │
└────────────────────────────────┬───────────────────────────────────┘
                                 │ open Shadow DOM
                                 ▼
┌────────────────────────────────────────────────────────────────────┐
│  3. UI Injection — <span data-xv-host data-tweet-id="...">         │
│     • Discovers [role="group"] bars across classic & 2026 X DOM    │
│     • Inserts pill immediately before Grok (fallback: Bookmark/Like)│
│     • Supports Light, Dim & Lights Out + prefers-reduced-motion    │
└────────────────────────────────────────────────────────────────────┘
```

### Real 2026 X DOM Selectors Supported

- Action bar: `[role="group"]` containing Reply + Like controls (works even when `data-testid="tweet"` / `data-testid="reply"` are absent).
- Engagement actions: `[data-engagement-action="reply"]`, `[data-engagement-action="like"]`, `[data-engagement-action="bookmark"]`.
- Grok button: `[data-testid="grok"]`, `button:has(svg[data-icon="icon-logo-grok"])`, `[aria-label*="explain this post" i]`, `[aria-label*="grok" i]`.
- Classic fallbacks: `article[data-testid="tweet"]`, `[data-testid="reply"]`, `[data-testid="like"]`, `[data-testid="unlike"]`, `[data-testid="bookmark"]`.

---

## Permissions & Privacy

| Permission / Host | Purpose |
| :--- | :--- |
| `storage` | Saves the two popup toggles (`sync`) and bounded tweet-ID/count cache (`local`). |
| `activeTab` | Queries live status (`Visible now` / `Cached posts`) when the popup is opened. |
| `https://x.com/*`, `https://twitter.com/*` | Restricts content scripts strictly to X. No `<all_urls>`, `tabs`, `webRequest`, or `scripting`. |

- **What is cached locally:** only `{ tweetId, count, ts }` (max 1,000 entries, 12-hour TTL).
- **Never collected or logged:** usernames, tweet text, cookies, CSRF tokens, or response bodies.
- **No external network calls:** zero fonts, scripts, images, analytics, or telemetry.

---

## Project Structure

```text
betterX/
├── views-for-x/                # Chrome MV3 extension (load this folder unpacked)
│   ├── manifest.json
│   ├── src/
│   │   ├── lib.js              # Pure helpers (validation, formatting, cache clamp)
│   │   ├── page-hook.js        # MAIN-world passive fetch/XHR observer
│   │   ├── content.js          # ISOLATED controller, cache & Shadow DOM injector
│   │   ├── popup.html          # Popup UI markup
│   │   ├── popup.css           # Popup styles (light/dark via prefers-color-scheme)
│   │   └── popup.js            # Popup state & status messaging
│   ├── icons/                  # Original SVG + 16/32/48/128 PNG icons
│   ├── tests/
│   │   └── lib.test.mjs        # node:test unit + VM extraction tests
│   └── README.md               # Extension-specific technical documentation
├── launch-assets/              # Cover image, 60fps promo video & generator script
│   ├── views-for-x-cover-1600x900.png
│   ├── views-for-x-launch-1920x1080.mp4
│   └── generate_assets.py
├── CONTRIBUTING.md
├── LICENSE                     # MIT License
└── README.md
```

---

## Running Tests

Requires Node.js 18+ (no external packages needed):

```bash
cd views-for-x
node --check src/lib.js src/page-hook.js src/content.js src/popup.js
node --test tests/
```

---

## Troubleshooting

- **Counts don't appear after install/reload:** Click **Reload** on `chrome://extensions`, then **hard refresh** (`Ctrl+Shift+R`) the X tab.
- **Popup shows "Open x.com to see status.":** Status is only available when the active tab is on `x.com` or `twitter.com`.
- **Counts only appear on opened posts:** Check that **Passive capture** is toggled ON in the popup.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## Disclaimer

This project is **unofficial** and is **not affiliated with, endorsed by, or sponsored by X Corp.** It does not hide, disable, or modify Grok or any native X button, does not scrape or automate actions, and makes no outbound requests. Passive observation of browser responses and DOM injection may still be affected by X UI or policy changes.

---

## Author & Socials

Built by **Rahul Sain**

- X (Twitter): [@RahulSain714](https://x.com/RahulSain714)
- GitHub: [@Anos714](https://github.com/Anos714)

If this saved you an extra click, consider giving the repo a star!

---

## License

Licensed under the [MIT License](LICENSE).
