/**
 * Live Storefront Delivery Auditor (JSON-LD, .md companion, CSP dual-host, sitemaps),
 * MCP Proof Reader Preflight Gate (spKey drafts + rules_get + catalog grounding),
 * and Multi-Engine AEO Readiness & `terms_checkStats` Weekly Rollup Engine.
 */

export interface AuditFinding {
  code: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: 'delivery' | 'jsonld' | 'csp' | 'sitemap' | 'proofreader' | 'a11y';
  message: string;
  fix: string;
}

export interface StorefrontSnapshotInput {
  id: string;
  brand: string;
  platform: 'shopify-app-proxy' | 'sfcc-cartridge' | 'edge-middleware';
  pageUrl: string;
  expectedCurrency: 'GBP' | 'USD' | 'EUR' | 'CAD';
  pageTitle: string;
  visibleCurrencySymbols: string[];
  hasAlternateMarkdownLink: boolean;
  mdCompanionStatus: number;
  mdCompanionContentType: string;
  mdCompanionXRobotsTag: string | null;
  cacheControl: string | null;
  sitemapUrl: string;
  sitemapUrlCount: number;
  assetHostsObserved: string[];
  documentedCspHosts: string[];
  jsonLdBlocks: Array<Record<string, unknown>>;
  headingTextSamples?: string[];
  observedOn?: string;
}

export interface StorefrontAuditResult {
  id: string;
  brand: string;
  pageUrl: string;
  findings: AuditFinding[];
  passedChecks: string[];
  readinessScore: number;
  recommendedCsp: Record<string, string>;
  patchedJsonLdBlocks: Array<Record<string, unknown>>;
}

function extractYears(text: string): number[] {
  const matches = text.match(/\b(202[0-9])\b/g) ?? [];
  return Array.from(new Set(matches.map((m) => parseInt(m, 10)))).sort((a, b) => a - b);
}

function currencySymbolFor(code: string): string {
  switch (code) {
    case 'GBP':
      return '£';
    case 'EUR':
      return '€';
    case 'CAD':
      return 'CA$';
    default:
      return '$';
  }
}

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function patchCurrencies(node: unknown, expectedCurrency: string, mismatched: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) patchCurrencies(item, expectedCurrency, mismatched);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.priceCurrency === 'string' && obj.priceCurrency !== expectedCurrency) {
    mismatched.push(obj.priceCurrency);
    obj.priceCurrency = expectedCurrency;
  }
  for (const key of Object.keys(obj)) {
    patchCurrencies(obj[key], expectedCurrency, mismatched);
  }
}

export function auditStorefrontSnapshot(input: StorefrontSnapshotInput): StorefrontAuditResult {
  const findings: AuditFinding[] = [];
  const passedChecks: string[] = [];

  // 1. Markdown companion delivery parity
  if (input.hasAlternateMarkdownLink) {
    const isMdContentType = /^text\/markdown/i.test(input.mdCompanionContentType);
    const hasNoindex = Boolean(input.mdCompanionXRobotsTag && /noindex/i.test(input.mdCompanionXRobotsTag));
    if (input.mdCompanionStatus !== 200) {
      findings.push({
        code: 'MD_COMPANION_UNREACHABLE',
        severity: 'high',
        category: 'delivery',
        message: `HTML advertises rel="alternate" type="text/markdown" but .md route returned HTTP ${input.mdCompanionStatus}.`,
        fix: 'Verify proxy prefix rules allow .md companion requests through to Superpilot origin.',
      });
    } else {
      if (!isMdContentType) {
        findings.push({
          code: 'MD_WRONG_CONTENT_TYPE',
          severity: 'high',
          category: 'delivery',
          message: `Markdown companion served as "${input.mdCompanionContentType}" instead of text/markdown; charset=utf-8.`,
          fix: 'Upgrade plugin_superpilot to >= 0.0.3 (or apply header forwarding) so Content-Type passes through.',
        });
      } else {
        passedChecks.push('MD_CONTENT_TYPE_OK');
      }

      if (!hasNoindex) {
        findings.push({
          code: 'MD_MISSING_NOINDEX',
          severity: 'high',
          category: 'delivery',
          message: 'Markdown companion is missing X-Robots-Tag: noindex, risking duplicate-content indexation.',
          fix: 'Forward Superpilot X-Robots-Tag header through SFCC/edge proxy (X-Robots-Tag: noindex).',
        });
      } else {
        passedChecks.push('MD_NOINDEX_OK');
      }
    }
  } else {
    findings.push({
      code: 'MD_ALTERNATE_LINK_MISSING',
      severity: 'low',
      category: 'delivery',
      message: 'No <link rel="alternate" type="text/markdown"> tag advertised for LLM/crawler retrieval.',
      fix: 'Emit a relative .md alternate link alongside X-Robots-Tag: noindex on the companion response.',
    });
  }

  // 2. Cacheability check
  if (input.cacheControl && /no-store/i.test(input.cacheControl)) {
    findings.push({
      code: 'PAGE_CACHE_DISABLED',
      severity: 'medium',
      category: 'delivery',
      message: `Landing page returned "${input.cacheControl}" (caching disabled, forcing origin fetches per crawl).`,
      fix: 'Configure superpilotCacheTime (SFCC) or stale-while-revalidate edge caching (e.g., max-age=60).',
    });
  } else if (input.cacheControl) {
    passedChecks.push('EDGE_CACHE_ENABLED');
  }

  // 3. Sitemap check
  if (input.sitemapUrlCount === 0) {
    findings.push({
      code: 'EMPTY_SUPERPILOT_SITEMAP',
      severity: 'high',
      category: 'sitemap',
      message: `Advertised Superpilot sitemap (${input.sitemapUrl}) contains 0 <loc> entries.`,
      fix: 'Publish at least one landing page into the mapped environment or verify the sitemap proxy target.',
    });
  } else {
    passedChecks.push('SITEMAP_POPULATED');
  }

  // 4. CSP Dual-Host check
  const missingCspHosts = input.assetHostsObserved
    .filter((h) => !input.documentedCspHosts.includes(h))
    .sort();
  if (missingCspHosts.length > 0) {
    findings.push({
      code: 'CSP_MISSING_SUPERPILOT_ASSET_HOST',
      severity: 'medium',
      category: 'csp',
      message: `Live page loads assets from ${missingCspHosts.join(', ')}, missing from documented CSP allowlist (${input.documentedCspHosts.join(', ')}).`,
      fix: `Add ${missingCspHosts.join(' and ')} to img-src, script-src, style-src, and font-src.`,
    });
  } else if (input.assetHostsObserved.length > 0) {
    passedChecks.push('CSP_HOSTS_COMPLETE');
  }

  // 5. JSON-LD checks
  const patchedJsonLdBlocks = deepClone(input.jsonLdBlocks);
  if (input.jsonLdBlocks.length === 0) {
    findings.push({
      code: 'JSONLD_MISSING',
      severity: 'high',
      category: 'jsonld',
      message: 'Page emits 0 application/ld+json blocks, weakening entity and offer grounding for AI engines.',
      fix: 'Emit validated Organization, Product/ItemList, and FAQPage JSON-LD synced to catalog metadata.',
    });
  } else {
    passedChecks.push('JSONLD_PRESENT');
    const types = input.jsonLdBlocks.map((b) => String(b['@type'] ?? 'Unknown'));
    const hasProductOrItemList = types.includes('Product') || types.includes('ItemList');
    if (!hasProductOrItemList && types.includes('FAQPage')) {
      findings.push({
        code: 'JSONLD_MISSING_PRODUCT_OFFER',
        severity: 'medium',
        category: 'jsonld',
        message: 'Commerce landing page emits FAQPage/Organization JSON-LD without Product or ItemList Offer schema.',
        fix: 'Add ItemList/Product JSON-LD with canonical SKU, URL, availability, and locale-matched priceCurrency.',
      });
    } else if (hasProductOrItemList) {
      passedChecks.push('JSONLD_PRODUCT_SCHEMA_PRESENT');
    }

    // 5a. Locale-currency consistency
    const mismatchedCurrencies: string[] = [];
    for (const block of patchedJsonLdBlocks) {
      patchCurrencies(block, input.expectedCurrency, mismatchedCurrencies);
    }
    if (mismatchedCurrencies.length > 0) {
      const uniqueWrong = Array.from(new Set(mismatchedCurrencies)).sort();
      const sym = currencySymbolFor(input.expectedCurrency);
      findings.push({
        code: 'JSONLD_CURRENCY_LOCALE_MISMATCH',
        severity: 'high',
        category: 'jsonld',
        message: `JSON-LD Offer emits priceCurrency ${uniqueWrong.join(', ')} (${mismatchedCurrencies.length} offer(s)) on a ${input.expectedCurrency} (${sym}) storefront page.`,
        fix: `Bind Offer.priceCurrency to the storefront locale currency (${input.expectedCurrency}) rather than default catalog currency.`,
      });
    } else {
      passedChecks.push('JSONLD_CURRENCY_MATCHES_LOCALE');
    }

    // 5b. Temporal consistency (URL/title year vs FAQPage / description year)
    const headlineYears = extractYears(`${input.pageUrl} ${input.pageTitle}`);
    if (headlineYears.length > 0) {
      const targetYear = Math.max(...headlineYears);
      const priorYear = targetYear - 1;
      const jsonText = JSON.stringify(input.jsonLdBlocks);
      const priorRegex = new RegExp(`(?:NYFW|Fashion Week|Black Friday|Collection|Spring|Fall|Winter|Summer)\\s+${priorYear}\\b`, 'i');
      if (priorRegex.test(jsonText) && !jsonText.includes(String(targetYear))) {
        findings.push({
          code: 'JSONLD_TEMPORAL_CONTRADICTION',
          severity: 'high',
          category: 'proofreader',
          message: `URL/title targets ${targetYear}, but JSON-LD answer references ${priorYear} with zero mentions of ${targetYear}.`,
          fix: `Add a deterministic Proof Reader temporal check ensuring event years in FAQ/body match canonical URL and title (${targetYear}).`,
        });
        for (const block of patchedJsonLdBlocks) {
          const replaced = JSON.stringify(block).replace(
            new RegExp(`(NYFW|Fashion Week|Black Friday|Collection)\\s+${priorYear}\\b`, 'gi'),
            `$1 ${targetYear}`
          );
          Object.assign(block, JSON.parse(replaced));
        }
      } else {
        passedChecks.push('JSONLD_TEMPORAL_CONSISTENT');
      }
    }
  }

  // 6. Concatenated heading text check (e.g., Morrow "AtMorrow," / "Madefor mornings,and after.")
  const concatHeadings = (input.headingTextSamples ?? []).filter((h) => /[a-z][A-Z]|,[A-Za-z]/.test(h));
  if (concatHeadings.length > 0) {
    findings.push({
      code: 'DOM_HEADING_CONCATENATION',
      severity: 'low',
      category: 'a11y',
      message: `Split <span> headings extract without whitespace for crawlers and screen readers: ${concatHeadings.join(' | ')}.`,
      fix: 'Insert literal spaces between inline heading spans so HTML-to-text extractors keep words separated.',
    });
  }

  const allHosts = Array.from(new Set([...input.documentedCspHosts, ...input.assetHostsObserved])).sort();
  const hostTokens = allHosts.length > 0 ? allHosts.join(' ') : 'assets.pages.superpilot.net assets.pages.superpilot.ai';
  const recommendedCsp: Record<string, string> = {
    'img-src': `'self' data: ${hostTokens}`,
    'script-src': `'self' ${hostTokens}`,
    'style-src': `'self' 'unsafe-inline' ${hostTokens}`,
    'font-src': `'self' ${hostTokens}`,
  };

  let score = 100;
  for (const f of findings) {
    if (f.severity === 'critical') score -= 30;
    else if (f.severity === 'high') score -= 18;
    else if (f.severity === 'medium') score -= 10;
    else score -= 4;
  }
  score = Math.max(0, Math.min(100, score));

  return {
    id: input.id,
    brand: input.brand,
    pageUrl: input.pageUrl,
    findings,
    passedChecks: passedChecks.sort(),
    readinessScore: score,
    recommendedCsp,
    patchedJsonLdBlocks,
  };
}

// --- MCP Proof Reader Preflight Gate (bridges Superpilot's documented MCP gap) ---

export interface ProofReaderRule {
  name: string;
  kind: 'ban_phrase' | 'require_term' | 'max_words' | 'prohibit_unverified_claim';
  value: string;
}

export interface CatalogItemTruth {
  sku: string;
  name: string;
  price: number;
  currency: 'GBP' | 'USD' | 'EUR' | 'CAD';
  inStock: boolean;
  verifiedWarrantyYears?: number;
  verifiedFreeShipping?: boolean;
}

export interface DraftNode {
  spKey: string;
  componentType: string;
  text: string;
}

export interface ProofReaderInput {
  slug: string;
  title: string;
  localeCurrency: 'GBP' | 'USD' | 'EUR' | 'CAD';
  nodes: DraftNode[];
  rules: ProofReaderRule[];
  catalog: CatalogItemTruth[];
}

export interface ProofReaderIssue {
  spKey: string;
  rule: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ProofReaderResult {
  canPublish: boolean;
  issueCount: number;
  errorCount: number;
  warningCount: number;
  issues: ProofReaderIssue[];
  markdownPreview: string;
}

export function runProofReaderPreflight(input: ProofReaderInput): ProofReaderResult {
  const issues: ProofReaderIssue[] = [];
  const titleYears = extractYears(`${input.slug} ${input.title}`);
  const expectedYear = titleYears.length > 0 ? Math.max(...titleYears) : null;
  const expectedSym = currencySymbolFor(input.localeCurrency);

  for (const node of input.nodes) {
    const lower = node.text.toLowerCase();

    // Copy rules from `rules_get`
    for (const rule of input.rules) {
      if (rule.kind === 'ban_phrase' && lower.includes(rule.value.toLowerCase())) {
        issues.push({
          spKey: node.spKey,
          rule: `copy/${rule.name}`,
          severity: 'error',
          message: `Contains prohibited phrase "${rule.value}".`,
        });
      } else if (rule.kind === 'max_words') {
        const limit = parseInt(rule.value, 10);
        const words = node.text.trim().split(/\s+/).filter(Boolean).length;
        if (Number.isFinite(limit) && words > limit) {
          issues.push({
            spKey: node.spKey,
            rule: `copy/${rule.name}`,
            severity: 'warning',
            message: `Section has ${words} words, exceeding max_words=${limit}.`,
          });
        }
      } else if (rule.kind === 'prohibit_unverified_claim') {
        if (rule.value === 'free_shipping' && /\bfree\s+(?:express\s+)?shipping\b/i.test(node.text)) {
          const allVerified = input.catalog.length > 0 && input.catalog.every((c) => c.verifiedFreeShipping === true);
          if (!allVerified) {
            issues.push({
              spKey: node.spKey,
              rule: `fact/${rule.name}`,
              severity: 'error',
              message: 'Claims free shipping without verified free-shipping catalog metadata.',
            });
          }
        }
        if (rule.value === 'lifetime_warranty' && /\blifetime\s+warranty\b/i.test(node.text)) {
          issues.push({
            spKey: node.spKey,
            rule: `fact/${rule.name}`,
            severity: 'error',
            message: 'Claims lifetime warranty which is not backed by catalog warranty metadata.',
          });
        }
      }
    }

    // Wrong currency symbol for storefront locale
    if (input.localeCurrency === 'GBP' && /€\s*\d/.test(node.text)) {
      issues.push({
        spKey: node.spKey,
        rule: 'fact/locale-currency',
        severity: 'error',
        message: `Uses € price in a GBP (${expectedSym}) locale draft.`,
      });
    }
    if (input.localeCurrency === 'USD' && /(?:£|€)\s*\d/.test(node.text)) {
      issues.push({
        spKey: node.spKey,
        rule: 'fact/locale-currency',
        severity: 'error',
        message: `Uses non-USD currency symbol in a USD (${expectedSym}) locale draft.`,
      });
    }

    // Catalog price mismatch check when product name + numeric price appear together
    for (const item of input.catalog) {
      if (lower.includes(item.name.toLowerCase())) {
        const priceMatches = Array.from(node.text.matchAll(/(?:£|\$|€)\s*(\d+(?:\.\d{1,2})?)/g));
        for (const m of priceMatches) {
          const found = parseFloat(m[1]);
          if (Math.abs(found - item.price) > 0.01) {
            issues.push({
              spKey: node.spKey,
              rule: 'fact/catalog-price',
              severity: 'error',
              message: `Mentions ${item.name} with price ${m[0]}, but catalog truth for SKU ${item.sku} is ${currencySymbolFor(item.currency)}${item.price}.`,
            });
          }
        }
      }
    }

    // Event year contradiction against slug/title
    if (expectedYear !== null) {
      const priorYear = expectedYear - 1;
      const re = new RegExp(`(?:NYFW|Fashion Week|Black Friday|Collection)\\s+${priorYear}\\b`, 'i');
      if (re.test(node.text)) {
        issues.push({
          spKey: node.spKey,
          rule: 'fact/temporal-consistency',
          severity: 'error',
          message: `Node cites ${priorYear} event while page slug/title targets ${expectedYear}.`,
        });
      }
    }
  }

  // Required brand terms across entire page
  const fullText = input.nodes.map((n) => n.text).join('\n').toLowerCase();
  for (const rule of input.rules) {
    if (rule.kind === 'require_term' && !fullText.includes(rule.value.toLowerCase())) {
      issues.push({
        spKey: 'metaData',
        rule: `copy/${rule.name}`,
        severity: 'warning',
        message: `Required brand term "${rule.value}" does not appear anywhere in the draft.`,
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  const mdLines = [
    '---',
    `title: "${input.title.replace(/"/g, '\\"')}"`,
    `slug: "${input.slug}"`,
    'x_robots_tag: "noindex"',
    '---',
    '',
    ...input.nodes.flatMap((n) => [`[${n.componentType}](sp-key://${n.spKey})`, '', n.text, '']),
  ];

  return {
    canPublish: errorCount === 0,
    issueCount: issues.length,
    errorCount,
    warningCount,
    issues,
    markdownPreview: mdLines.join('\n').trim(),
  };
}

// --- AEO Visibility & `terms_checkStats` Weekly Rollup ---

export interface VisibilityCheckRecord {
  weekStart: string; // YYYY-MM-DD (Monday)
  engine: 'ChatGPT' | 'Claude' | 'Perplexity' | 'Gemini';
  mentioned: boolean;
  cited: boolean;
  retrieved: boolean;
}

export interface TermsCheckStatsInput {
  currentWeekStart: string; // Excluded per Superpilot `terms_checkStats` spec ("leaving out the week in progress")
  checks: VisibilityCheckRecord[];
}

export interface EngineStats {
  engine: 'ChatGPT' | 'Claude' | 'Perplexity' | 'Gemini';
  totalChecks: number;
  mentionRatePct: number;
  citationRatePct: number;
  retrievalRatePct: number;
}

export interface WeeklyCitationPoint {
  weekStart: string;
  totalChecks: number;
  citationRatePct: number;
  mentionRatePct: number;
}

export interface TermsCheckStatsResult {
  excludedInProgressChecks: number;
  completedChecks: number;
  byEngine: EngineStats[];
  weeklySeries: WeeklyCitationPoint[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function computeTermsCheckStats(input: TermsCheckStatsInput): TermsCheckStatsResult {
  const completed = input.checks.filter((c) => c.weekStart < input.currentWeekStart);
  const excludedInProgressChecks = input.checks.length - completed.length;

  const engines: Array<'ChatGPT' | 'Claude' | 'Perplexity' | 'Gemini'> = [
    'ChatGPT',
    'Claude',
    'Perplexity',
    'Gemini',
  ];

  const byEngine: EngineStats[] = engines.map((engine) => {
    const rows = completed.filter((c) => c.engine === engine);
    const total = rows.length;
    if (total === 0) {
      return { engine, totalChecks: 0, mentionRatePct: 0, citationRatePct: 0, retrievalRatePct: 0 };
    }
    return {
      engine,
      totalChecks: total,
      mentionRatePct: round1((rows.filter((r) => r.mentioned).length / total) * 100),
      citationRatePct: round1((rows.filter((r) => r.cited).length / total) * 100),
      retrievalRatePct: round1((rows.filter((r) => r.retrieved).length / total) * 100),
    };
  });

  const weeks = Array.from(new Set(completed.map((c) => c.weekStart))).sort();
  const weeklySeries: WeeklyCitationPoint[] = weeks.map((weekStart) => {
    const rows = completed.filter((c) => c.weekStart === weekStart);
    const total = rows.length;
    return {
      weekStart,
      totalChecks: total,
      citationRatePct: round1((rows.filter((r) => r.cited).length / total) * 100),
      mentionRatePct: round1((rows.filter((r) => r.mentioned).length / total) * 100),
    };
  });

  return {
    excludedInProgressChecks,
    completedChecks: completed.length,
    byEngine,
    weeklySeries,
  };
}

export interface AeoReadinessSignals {
  hasMarkdownCompanionNoindex: boolean;
  hasLocaleMatchedProductJsonLd: boolean;
  hasFaqJsonLdWithoutContradictions: boolean;
  hasPopulatedSitemapInRobots: boolean;
  hasFastEdgeCaching: boolean;
  hasDualHostCspAllowlist: boolean;
}

export interface AeoReadinessScoreResult {
  overallScore: number;
  engineScores: Record<'ChatGPT' | 'Claude' | 'Perplexity' | 'Gemini', number>;
  missingSignals: string[];
}

export function scoreAeoReadiness(signals: AeoReadinessSignals): AeoReadinessScoreResult {
  const weights: Array<[keyof AeoReadinessSignals, string, { ChatGPT: number; Claude: number; Perplexity: number; Gemini: number }]> = [
    ['hasMarkdownCompanionNoindex', 'Markdown companion (.md) with text/markdown + X-Robots-Tag: noindex', { ChatGPT: 22, Claude: 25, Perplexity: 24, Gemini: 16 }],
    ['hasLocaleMatchedProductJsonLd', 'Locale-matched Product / ItemList Offer JSON-LD', { ChatGPT: 24, Claude: 18, Perplexity: 20, Gemini: 28 }],
    ['hasFaqJsonLdWithoutContradictions', 'Fact-verified FAQPage JSON-LD with zero temporal contradictions', { ChatGPT: 20, Claude: 22, Perplexity: 22, Gemini: 20 }],
    ['hasPopulatedSitemapInRobots', 'Populated Superpilot sitemap linked in robots.txt / sitemap_index.xml', { ChatGPT: 16, Claude: 15, Perplexity: 16, Gemini: 18 }],
    ['hasFastEdgeCaching', 'Edge caching enabled (non-no-store Cache-Control / superpilotCacheTime)', { ChatGPT: 10, Claude: 12, Perplexity: 10, Gemini: 10 }],
    ['hasDualHostCspAllowlist', 'CSP allowlists both assets.pages.superpilot.net and assets.pages.superpilot.ai', { ChatGPT: 8, Claude: 8, Perplexity: 8, Gemini: 8 }],
  ];

  const engineScores: Record<'ChatGPT' | 'Claude' | 'Perplexity' | 'Gemini', number> = {
    ChatGPT: 0,
    Claude: 0,
    Perplexity: 0,
    Gemini: 0,
  };
  const missingSignals: string[] = [];

  for (const [key, label, w] of weights) {
    if (signals[key]) {
      engineScores.ChatGPT += w.ChatGPT;
      engineScores.Claude += w.Claude;
      engineScores.Perplexity += w.Perplexity;
      engineScores.Gemini += w.Gemini;
    } else {
      missingSignals.push(label);
    }
  }

  const overallScore = round1(
    (engineScores.ChatGPT + engineScores.Claude + engineScores.Perplexity + engineScores.Gemini) / 4
  );

  return { overallScore, engineScores, missingSignals };
}
