# Contributing to betterX

Thank you for helping improve **Views for X (Unofficial)**!

## Core Principles

All contributions must respect these non-negotiable rules:

1. **Zero extra requests** — never call X APIs, GraphQL endpoints, or any external server.
2. **No native UI tampering** — never hide, remove, move, disable, or restyle Grok or any native X button.
3. **Never fabricate data** — never display `0` or placeholder counts when the real count is unknown.
4. **Zero runtime dependencies** — keep the extension vanilla JavaScript (ES2020), HTML, and CSS with no build step.
5. **Privacy first** — only cache `{ tweetId, count, ts }` locally. Never log or store usernames, tweet text, cookies, or response bodies.

## Development Workflow

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Load `views-for-x/` unpacked in `chrome://extensions` with **Developer mode** enabled.
3. Make your changes and keep commits focused and meaningful (use Conventional Commits such as `feat:`, `fix:`, `docs:`, `test:`).
4. Verify syntax and tests before opening a pull request:
   ```bash
   cd views-for-x
   node --check src/lib.js src/page-hook.js src/content.js src/popup.js
   node --test tests/
   ```
5. Manually test on `https://x.com` across:
   - Home, Profile, Search, Bookmarks, and Tweet Detail pages
   - Light, Dim, and Lights Out themes
   - Popup toggles (**Show view counts**, **Passive capture**, **Clear cached counts**)
   - Zero console errors and zero extra network requests in DevTools

## Reporting Bugs

Because X updates its DOM and GraphQL operations frequently, the most helpful bug reports include:
- The page where the issue occurs (Home, Profile, Search, Tweet Detail, etc.)
- Popup stats (**Visible now** and **Cached posts**)
- The relevant `[role="group"]` HTML snippet or GraphQL operation name (with personal info removed)

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
