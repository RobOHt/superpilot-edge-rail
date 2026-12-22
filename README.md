# Superpilot Edge & AEO Preflight Rail

**Live Workbench:** [https://roboht.github.io/superpilot-edge-rail/](https://roboht.github.io/superpilot-edge-rail/)

An interactive HEAD-vs-Patched reverse-proxy security X-ray, Salesforce B2C Commerce (`plugin_superpilot`) verifier, live storefront delivery and JSON-LD auditor, MCP Proof Reader preflight gate, AEO readiness and `terms_checkStats` lab, 60-case TypeScript/Python SHA-256 parity harness, and read-only stdio MCP server built from a hands-on December 2026 audit of Superpilot Labs' shipping infrastructure.

![Superpilot Edge & AEO Preflight Rail](docs/uat/01-edge-security-xray.png)

## Verified Findings From Live Product & Code Audits (2026-12-22)

Every finding below was reproduced directly against `@superpilot/pages@0.0.1-alpha.5` (npm), `superpilotlabs/plugin_superpilot@71cd8ff` (`0.0.3` on GitHub), Superpilot's remote MCP metadata (`https://www.superpilot.com/mcp`, `llms-full.txt`, M365 agent package), Superpilot's Shopify demo store (`shopify.superpilot.ai`), and live public customer pages (`laurastar.co.uk`, `aliceandolivia.com`).

1. **`@superpilot/pages@0.0.1-alpha.5` SSRF & Origin Escape in `buildProxyUrl` (`src/core.ts`):**
   `new URL(remotePath, 'http://n')` followed by `new URL(parsed.pathname + parsed.search, origin)` can be bypassed whenever dot-segment normalization leaves a leading `//` (for example `/landing/%2e%2e//evil.com/phish?coupon=1`, `/landing/..//evil.com/steal`, `/landing/..\\evil.com/steal`, or `//n//evil.com/steal`). Under Express, Salesforce PWA Kit, or Storefront Next (`app.use('/landing', superpilot.proxy)`), requests resolve to `https://evil.com/...`, forward custom `x-superpilot-secret` headers off-origin, and stream third-party HTML back on the storefront's domain.
2. **`@superpilot/pages@0.0.1-alpha.5` Edge & Runtime Parity Gaps (`src/fetch.ts`, `src/index.ts`, `src/core.ts`, `src/cli/test-proxy.ts`, `README.md`):**
   - `withSuperpilotPages` calls `request.clone()` on every `POST` request with a body (such as `/cart` or `/api/graphql`) before checking `sp.resolveTarget(url)`.
   - `BLOCKED_RESPONSE_HEADERS` omits `content-location` (34 headers vs 39 in `plugin_superpilot`), leaking internal upstream paths.
   - Express defaults to `redirect: 'follow'` (swallowing canonical 301/302 redirects as HTTP 200) and drops query strings on `proxyTo('/sitemap.xml')`, whereas `@superpilot/pages/fetch` uses `redirect: 'manual'` and preserves query strings.
   - `assertHttpsOrigin('https://')` accepts malformed URLs; `test-proxy` documents `SUPERPILOT_REQUEST_TIMEOUT` in `--help` without reading it; README CSP guidance lists `assets.pages.superpilot.net` without `assets.pages.superpilot.ai` (which live Alice + Olivia and Laurastar pages load fonts and images from).
3. **`superpilotlabs/plugin_superpilot@0.0.3` Salesforce B2C Cartridge Bugs (`config.js`, `SiteMap.js`, `RedirectURL.js`, `proxy.js`, `importSitemap.js`):**
   - `data/meta/site-preferences.xml`, `README.md`, and `CHANGELOG.md` define `superpilotSiteMapSuffix` (capital `M`), while `config.js:58` reads `superpilotSitemapSuffix` (lowercase `m`), silently ignoring custom Business Manager values and locking every storefront to `pages`.
   - `config.js` evaluates `Site.getCurrent()` once at top-level module load, leaking Site A's preferences into Site B during multi-site jobs (`importSitemap.js`).
   - `matchesPathPrefix` uses `path.indexOf('/landing') === 0` (matching `/landing-shoes` and `/landing/../admin`), `SiteMap.js` uses `indexOf` (matching `/sitemap-pages.xml.bak`), `proxy.js` concatenates `serviceCredentials.getURL() + path` into double-slash URLs when a credential URL has a trailing slash, and `importSitemap.js:89` omits `{1}` from its registration log format string.
4. **Live Storefront Delivery, JSON-LD & Proof-Reader Observations:**
   - **Laurastar UK (`laurastar.co.uk`):** Live UK `£` pages emit `"priceCurrency": "EUR"` across `ItemList` / `Product` / `Offer` JSON-LD blocks, serve `.md` companions as `Content-Type: text/html;charset=UTF-8` without `X-Robots-Tag: noindex`, and return `Cache-Control: no-cache, no-store, must-revalidate`.
   - **ALICE + OLIVIA (`aliceandolivia.com`):** Featured NYFW 2026 landing page (`/a/landing/what-was-nicole-scherzinger-wearing-at-nyfw-2026`) cites `New York Fashion Week 2025` inside its `FAQPage` JSON-LD answer and omits `Product` / `Offer` JSON-LD.
   - **Morrow Demo Store (`shopify.superpilot.ai`):** `robots.txt` points to `/a/landing/sitemap.xml` (empty `<urlset/>`), homepage and product pages emit zero `application/ld+json` blocks, and split `<span>` headings concatenate in extracted text (`AtMorrow,`, `Madefor mornings,and after.`).
   - **Remote MCP (`www.superpilot.com/mcp`):** All 46 tools match 1:1 across `llms-full.txt` and Microsoft 365 `ai-plugin.json`/`mcp-tools.json`; as `llms-full.txt` notes, Superpilot's Proof Reader is not exposed over MCP, leaving external agents without a deterministic pre-publish check before `artifacts_publish`.

## Verified Unified Patches

Both patches were generated from untouched upstream baselines and verified with `git apply --check`:

- [`patches/superpilot-pages/0001-fix-ssrf-origin-escape-hydrogen-clone-and-parity.patch`](patches/superpilot-pages/0001-fix-ssrf-origin-escape-hydrogen-clone-and-parity.patch) — fixes `buildProxyUrl` origin escape, `assertHttpsOrigin`, `content-location` header blocklist, Hydrogen `withSuperpilotPages` lazy clone, Express redirect/query-string parity, `SUPERPILOT_REQUEST_TIMEOUT`, and dual-host CSP docs.
- [`patches/plugin_superpilot/0001-fix-sitemap-suffix-multisite-config-and-routing.patch`](patches/plugin_superpilot/0001-fix-sitemap-suffix-multisite-config-and-routing.patch) — fixes `superpilotSiteMapSuffix` casing, dynamic multi-site `Site.getCurrent()` getters (Rhino 19.10 compatible), path-prefix/traversal boundaries, exact sitemap matching, trailing-slash credential normalization, and `importSitemap.js` logging.

## Architecture & Scope

- `packages/engine/src/` — Pure Web-API TypeScript verification engine (zero Node builtins; runs identically in browser, Node, and Workers).
- `python/parity_eval.py` — Zero-dependency Python 3 mirror producing bit-for-bit identical canonical JSON and SHA-256 digests across all 60 deterministic evaluation cases in `evals/cases.json`.
- `mcp/server.mjs` — Zero-dependency Node.js stdio MCP server exposing 7 read-only preflight tools (`superpilot_check_proxy_url`, `superpilot_audit_headers`, `superpilot_validate_sfcc_config`, `superpilot_audit_storefront_delivery`, `superpilot_lint_jsonld`, `superpilot_proofread_draft`, `superpilot_score_aeo_readiness`).
- `web/` — Six-tab React 19 + TypeScript + Vite workbench deployed to GitHub Pages.
- **Honest scope boundary:** This rail verifies reverse-proxy security, SFCC cartridge behavior, storefront delivery, JSON-LD, deterministic copy/catalog rules, and `terms_checkStats` rollups. It does not replace Superpilot's internal LLM page writer, DAM image embedding search, or live multi-engine answer-tracking fleet.

## Local Verification & Testing

```bash
npm install
npm run test       # 22 Vitest suites covering all 60 cases, SSRF vectors, SFCC, JSON-LD, Proof Reader, and patches
npm run test:mcp   # End-to-end stdio JSON-RPC test spawning node mcp/server.mjs and calling all 7 tools
npm run parity     # Cross-verifies TypeScript vs zero-dep Python 60/60 exact canonical JSON + SHA-256 parity
npm run build      # TypeScript strict check + Vite production bundle
npm run check:all  # Runs test + test:mcp + parity + build
```

Run the local stdio MCP server directly:

```bash
node mcp/server.mjs
```

## UAT Screenshots (`docs/uat/`)

Every main flow of the live GitHub Pages deployment was exercised end-to-end in Chromium and captured under [`docs/uat/`](docs/uat/):

- `01-edge-security-xray.png` — Live `@superpilot/pages` SSRF & runtime parity X-ray
- `02-sfcc-cartridge.png` — Salesforce B2C `plugin_superpilot` Business Manager simulator
- `03-live-storefront-audit.png` — Live Laurastar UK / ALICE + OLIVIA / Morrow audit & JSON-LD patcher
- `04-mcp-proofreader.png` — MCP Proof Reader preflight gate & `sp-key://` Markdown preview
- `05-aeo-stats-lab.png` — Multi-engine AEO technical readiness & `terms_checkStats` weekly rollup
- `06-parity-patches-mcp.png` — Live 60/60 SHA-256 parity runner, patch viewer, and 7 MCP tools
- `07-mobile-view.png` — Responsive mobile layout verification (`390x844`)
