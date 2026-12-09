/**
 * Finmatrix News Intelligence — Highest-ROI US Trends & Breakout Opportunity Engine
 * Zero external npm dependencies.
 * Combines:
 *   1. Google Trends US Daily RSS (`trends.google.com/trending/rss?geo=US`) filtered for US personal finance
 *   2. 24h US Finance Spike Clustering (`when:1d` multi-outlet detection prioritizing IRS/Fed/housing/retirement math)
 *   3. Google US Autocomplete (`suggestqueries.google.com`) for exact high-intent US consumer search demand
 *   4. Existing Google Search Console rising impressions
 * Recommends plain-English articles AND safe parameterized interactive calculators.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getSiteById,
  upsertSite,
  upsertDiscoveredTopic,
  upsertTrendOpportunity,
  listTrendOpportunities,
  getTrendOpportunityById,
  updateTrendOpportunityState,
  listArticlesForSite,
  getAnalyticsDashboardData,
  recordAutomationRunStart,
  recordAutomationRunFinish
} from './db.mjs';
import { parseFeedXml, stripHtmlTags, canonicalizeUrl, classifyCategoryAndRelevance, resolvePublicSourceUrl } from './discovery.mjs';
import { callGeminiJson } from './gemini.mjs';
import { generateDraftFromTopic } from './generator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const PERSONAL_FINANCE_INCLUDE_TERMS = [
  'irs', 'tax', 'taxes', 'deduction', '401k', '401(k)', 'roth', 'ira', 'retirement',
  'social security', 'cola', 'medicare', 'mortgage', 'refinance', 'homebuyer', 'fha',
  'heloc', 'rent', 'housing', 'fed', 'federal reserve', 'interest rate', 'apr', 'apy',
  'credit card', 'credit score', 'fico', 'student loan', 'hysa', 'savings', 'cd rate',
  'fdic', 'paycheck', 'withholding', 'hsa', 'fsa', 'inflation', 'cpi', 'stimulus',
  'tariff', 'child tax credit', 'debt', 'loan', 'bank', 'budget'
];

const HIGH_ROI_RULE_MATH_TERMS = [
  'limit', 'limits', 'bracket', 'brackets', 'deduction', 'cap', 'threshold', 'cola',
  'rate', 'rates', 'mortgage', '401k', '401(k)', 'ira', 'roth', 'tax', 'credit',
  'calculator', 'loan', 'payoff', 'savings', 'apy', 'apr', 'refinance', '2026', '2027',
  'withholding', 'student loan', 'social security', 'fha', 'conforming', 'contribution'
];

const SHORT_TERM_NOISE_TERMS = [
  'premarket', 'stock picks', 'jim cramer', 'earnings call', 'q3 earnings', 'q4 earnings',
  'memecoin', 'crypto rally', 'nasdaq futures', 'dow jumps', 'dow drops', 's&p 500 opens'
];

const ONE_OFF_SPIKE_TERMS = [
  'whistleblower', 'lawsuit', 'settlement', 'fined', 'indicted', 'arrested',
  'shutdown', 'scandal', 'hack', 'outage', 'earnings report'
];

function loadExistingCalculators() {
  try {
    const raw = fs.readFileSync(path.join(ROOT_DIR, 'config', 'calculators.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function matchExistingCalculator(queryOrHeadline, calculators = loadExistingCalculators()) {
  const hay = String(queryOrHeadline || '').toLowerCase();
  let best = null;
  let bestScore = 0;

  for (const calc of calculators) {
    let score = 0;
    const phrases = [calc.shortName, calc.name, ...(Array.isArray(calc.keywords) ? calc.keywords : [])]
      .map((s) => String(s || '').toLowerCase().trim())
      .filter((s) => s.length >= 3);
    for (const ph of phrases) {
      if (hay.includes(ph)) score += ph.split(/\s+/).length * 2;
      else {
        const tokens = ph.split(/\s+/).filter((t) => t.length > 3 && t !== 'calculator');
        const matched = tokens.filter((t) => hay.includes(t)).length;
        if (tokens.length > 0 && matched === tokens.length) score += tokens.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = calc;
    }
  }
  return bestScore >= 2 ? best : null;
}

export function isFinanceRelevantText(text) {
  const low = String(text || '').toLowerCase();
  return PERSONAL_FINANCE_INCLUDE_TERMS.some((t) => low.includes(t));
}

export function parseGoogleTrendsUsXml(xmlText) {
  const raw = String(xmlText || '');
  if (!raw.trim()) return [];
  const items = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m;

  while ((m = itemRe.exec(raw)) !== null) {
    const block = m[1];
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const trafficMatch = block.match(/<ht:approx_traffic\b[^>]*>([\s\S]*?)<\/ht:approx_traffic>/i);
    const pubDateMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);

    const title = stripHtmlTags(titleMatch?.[1] || '');
    const approxTraffic = stripHtmlTags(trafficMatch?.[1] || '');

    const newsMatches = Array.from(block.matchAll(/<ht:news_item\b[^>]*>([\s\S]*?)<\/ht:news_item>/gi));
    const relatedHeadlines = [];
    let firstNewsUrl = '';
    let firstNewsSource = '';
    for (const nm of newsMatches) {
      const nb = nm[1];
      const nt = stripHtmlTags(nb.match(/<ht:news_item_title\b[^>]*>([\s\S]*?)<\/ht:news_item_title>/i)?.[1] || '');
      const nu = stripHtmlTags(nb.match(/<ht:news_item_url\b[^>]*>([\s\S]*?)<\/ht:news_item_url>/i)?.[1] || '');
      const ns = stripHtmlTags(nb.match(/<ht:news_item_source\b[^>]*>([\s\S]*?)<\/ht:news_item_source>/i)?.[1] || '');
      if (nt) relatedHeadlines.push(nt);
      if (!firstNewsUrl && nu) firstNewsUrl = nu;
      if (!firstNewsSource && ns) firstNewsSource = ns;
    }

    const combined = `${title} ${relatedHeadlines.join(' ')}`;
    if (!title || !isFinanceRelevantText(combined)) continue;

    items.push({
      signalSource: 'google_trends_us',
      topicQuery: title,
      headline: relatedHeadlines[0] || `US Trending Search: ${title}`,
      approxTraffic: approxTraffic || 'Trending US',
      spikeCount: Math.max(1, newsMatches.length),
      sourceName: firstNewsSource || 'Google Trends US',
      sourceUrl: firstNewsUrl || 'https://trends.google.com/trending?geo=US',
      publishedAt: pubDateMatch?.[1] ? new Date(pubDateMatch[1]).toISOString() : new Date().toISOString()
    });
  }
  return items;
}

export async function fetchGoogleTrendsUsRss({ fetchImpl = globalThis.fetch } = {}) {
  try {
    const res = await fetchImpl('https://trends.google.com/trending/rss?geo=US', {
      headers: {
        'User-Agent': 'FinmatrixTrendsScanner/1.0',
        'Accept': 'application/rss+xml, application/xml, text/xml'
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseGoogleTrendsUsXml(xml);
  } catch {
    return [];
  }
}

const CLUSTER_STOPWORDS = new Set([
  'with', 'that', 'this', 'from', 'what', 'your', 'into', 'about', 'after', 'over',
  'more', 'than', 'will', 'have', 'says', 'amid', 'year', 'workers', 'qualified', 'plan'
]);

function extractClusterTokens(headline) {
  return new Set(
    String(headline || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !CLUSTER_STOPWORDS.has(w))
  );
}

function tokenJaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function cleanTopicPhrase(rawText, maxWords = 7) {
  const trailingStopwords = new Set([
    'for', 'to', 'in', 'on', 'of', 'the', 'a', 'an', 'and', 'or', 'with', 'by', 'as', 'at', 'from', 'ahead', 'now', 'says'
  ]);
  const words = String(rawText || '')
    .replace(/['":!?]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxWords);
  while (words.length > 2 && trailingStopwords.has(words[words.length - 1].toLowerCase())) {
    words.pop();
  }
  return words.join(' ');
}

function buildCleanToolSlug(rawSlug, fallbackSlug = 'personal-finance-calculator') {
  const cleaned = String(rawSlug || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/(?:-(?:for|to|in|on|of|the|a|an|and|with|by|as|at|from|ahead))+$/i, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  if (!cleaned) return fallbackSlug;
  return cleaned.endsWith('-calculator') || cleaned.endsWith('-estimator') || cleaned.endsWith('-planner')
    ? cleaned
    : `${cleaned}-calculator`;
}

export async function fetch24hFinanceBreakouts({ fetchImpl = globalThis.fetch, customFocus = '' } = {}) {
  const queries = customFocus && customFocus.trim()
    ? [`(${customFocus.trim()}) when:2d`]
    : [
        '("IRS" OR "tax brackets" OR "401k" OR "Roth IRA" OR "standard deduction" OR "Social Security") when:1d',
        '("mortgage rates" OR "FHA" OR "Federal Reserve" OR "credit card APR" OR "student loan" OR "high-yield savings") when:1d'
      ];

  const allItems = [];
  const seenUrls = new Set();
  for (const q of queries) {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    try {
      const res = await fetchImpl(rssUrl, {
        headers: {
          'User-Agent': 'FinmatrixBreakoutScanner/1.0',
          'Accept': 'application/rss+xml, application/xml, text/xml'
        },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) continue;
      const xml = await res.text();
      for (const item of parseFeedXml(xml, { name: 'Google News US 24h' })) {
        const uKey = canonicalizeUrl(item.sourceUrl) || item.headline.toLowerCase();
        if (seenUrls.has(uKey)) continue;
        seenUrls.add(uKey);
        allItems.push(item);
      }
    } catch {
      // Soft-fail single feed query
    }
  }

  // Cluster headlines by token overlap to detect multi-outlet 24h spikes
  const clusters = [];
  for (const it of allItems) {
    const low = `${it.headline} ${it.mainDevelopment}`.toLowerCase();
    if (SHORT_TERM_NOISE_TERMS.some((n) => low.includes(n))) continue;
    const tokens = extractClusterTokens(it.headline);
    if (!tokens.size) continue;

    let match = null;
    for (const c of clusters) {
      if (tokenJaccard(tokens, c.tokens) >= 0.4) {
        match = c;
        break;
      }
    }

    if (!match) {
      clusters.push({
        tokens,
        item: it,
        sources: new Set([it.sourceName])
      });
    } else {
      match.sources.add(it.sourceName);
      if (it.mainDevelopment.length > match.item.mainDevelopment.length) {
        match.item = it;
      }
    }
  }

  return clusters.map((c) => ({
    signalSource: 'news_24h_spike',
    topicQuery: cleanTopicPhrase(c.item.headline, 7),
    headline: c.item.headline,
    approxTraffic: c.sources.size > 1 ? `${c.sources.size} US outlets in 24h` : '24h US Finance Spike',
    spikeCount: c.sources.size,
    sourceName: c.item.sourceName,
    sourceUrl: resolvePublicSourceUrl(c.item.sourceUrl, c.item.sourceName) || canonicalizeUrl(c.item.sourceUrl),
    rawSourceUrl: c.item.sourceUrl,
    publishedAt: c.item.publishedAt || new Date().toISOString(),
    mainDevelopment: c.item.mainDevelopment
  }));
}

export async function fetchGoogleUsAutocomplete(seedQuery, { fetchImpl = globalThis.fetch } = {}) {
  const q = String(seedQuery || '').trim();
  if (!q) return [];
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&gl=us&hl=en&q=${encodeURIComponent(q)}`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': 'FinmatrixAutocomplete/1.0' },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.[1]) ? data[1] : [];
    return list.map((s) => String(s).trim()).filter(Boolean).slice(0, 6);
  } catch {
    return [];
  }
}

function buildCompactSeedForAutocomplete(candidate) {
  const hay = `${candidate.topicQuery} ${candidate.headline}`.toLowerCase();
  const yrMatch = hay.match(/\b(2026|2027)\b/);
  const yr = yrMatch ? yrMatch[1] : '2027';

  if (/\b(401k|401\(k\)|retirement plan limit)\b/.test(hay)) return `${yr} 401k contribution limit`;
  if (/\b(ira|roth)\b/.test(hay)) return `${yr} roth ira income limit`;
  if (/\b(tax bracket|standard deduction|irs)\b/.test(hay)) return `${yr} irs tax brackets`;
  if (/\b(social security|cola)\b/.test(hay)) return `${yr} social security cola`;
  if (/\b(mortgage|fha|conforming|refinance)\b/.test(hay)) return `mortgage rates today calculator`;
  if (/\b(student loan|fafsa|repayment)\b/.test(hay)) return `student loan repayment calculator`;
  if (/\b(credit card|apr|debt)\b/.test(hay)) return `credit card apr payoff calculator`;
  if (/\b(hysa|high-yield savings|cd rate)\b/.test(hay)) return `high yield savings vs cd rates`;

  return String(candidate.topicQuery || '')
    .split(/\s+/)
    .slice(0, 4)
    .join(' ');
}

function computeDeterministicRoi(candidate, existingCalc, autocompleteQueries) {
  const hay = `${candidate.headline} ${candidate.topicQuery} ${autocompleteQueries.join(' ')}`.toLowerCase();
  let score = 58;
  const reasons = [];

  if (candidate.signalSource === 'google_trends_us') {
    score += 22;
    reasons.push(`Active Google Trends US spike (${candidate.approxTraffic || 'trending'})`);
  }
  if (candidate.spikeCount > 1) {
    score += Math.min(18, candidate.spikeCount * 6);
    reasons.push(`Covered by ${candidate.spikeCount} US finance outlets in 24h`);
  }

  const ruleMatches = HIGH_ROI_RULE_MATH_TERMS.filter((t) => hay.includes(t));
  score += Math.min(20, ruleMatches.length * 4);
  if (ruleMatches.length >= 2) {
    reasons.push(`Evergreen rule/limit math (${ruleMatches.slice(0, 3).join(', ')})`);
  }

  if (autocompleteQueries.length >= 2) {
    score += 8;
    reasons.push(`Validated US Google search demand (${autocompleteQueries.length} autocomplete matches)`);
  }

  const isOneOffSpike = ONE_OFF_SPIKE_TERMS.some((t) => hay.includes(t)) || SHORT_TERM_NOISE_TERMS.some((t) => hay.includes(t));
  if (isOneOffSpike) {
    score -= 28;
    reasons.push('Short-term news spike only (low multi-month calculator utility)');
  }

  const shelfLife = (!isOneOffSpike && (ruleMatches.length >= 2 || autocompleteQueries.length >= 2))
    ? 'evergreen_compounder'
    : 'short_term_spike';
  if (shelfLife === 'evergreen_compounder') score += 6;

  if (existingCalc) {
    reasons.push(`Matches existing "${existingCalc.shortName}" calculator`);
  }

  return {
    score: Math.max(15, Math.min(99, score)),
    shelfLife,
    reason: reasons.join(' • ') || 'Timely US consumer personal-finance topic'
  };
}

function pickFallbackBlueprint(candidate, autocompleteQueries) {
  const hay = `${candidate.headline} ${candidate.topicQuery} ${autocompleteQueries.join(' ')}`.toLowerCase();
  const focusTerm = cleanTopicPhrase(autocompleteQueries[0] || candidate.topicQuery || 'personal finance', 6) || 'personal finance';
  const yearMatch = hay.match(/\b(2026|2027)\b/);
  const yr = yearMatch ? yearMatch[1] : '2027';

  let templateType = 'ratio_threshold_budget';
  let category = 'loans';
  let icon = '🧮';
  let title = `${yr} Personal Finance Impact Calculator`;
  let shortName = `${yr} Finance Calculator`;
  let toolSlug = buildCleanToolSlug(focusTerm, `${yr}-personal-finance-calculator`);
  let description = `Free interactive Finmatrix calculator to model ${focusTerm} impacts on monthly cash flow, taxes, and savings for U.S. households.`;
  let summary = `Plug in your real household numbers to see how ${focusTerm} changes your monthly budget, federal taxes, or long-term savings.`;
  let faqQ1 = `How does ${focusTerm} affect everyday U.S. households?`;
  let params = {
    label1: 'Annual Household Income ($)', val1: 85000, step1: 1000,
    label2: 'Monthly Payment or Expense ($)', val2: 1800, step2: 50,
    label3: 'Expected Rate or Policy Change (%)', val3: 4.5, step3: 0.25,
    label4: 'Monthly Savings Target ($)', val4: 500, step4: 50,
    heroLabel: 'Estimated Monthly Cash Impact',
    secLabel: '12-Month Budget Impact'
  };

  if (/\b(401k|401\(k\)|retirement|ira|roth|catch-up)\b/.test(hay)) {
    templateType = 'retirement_cap_growth';
    category = 'savings-investing';
    icon = '🏦';
    title = `${yr} 401(k) & Retirement Limit Calculator`;
    shortName = `${yr} Retirement Limit`;
    toolSlug = `${yr}-401k-retirement-limit-calculator`;
    description = `Free interactive Finmatrix calculator to estimate ${yr} 401(k) contributions, employer matching, tax savings, and retirement growth for U.S. savers.`;
    summary = `Enter your salary, annual contribution amount, and employer match to project how ${yr} retirement contribution limits grow your nest egg and lower your taxes.`;
    faqQ1 = `How do the ${yr} 401(k) and retirement contribution limits help my savings?`;
    params = {
      label1: 'Annual Gross Salary ($)', val1: 90000, step1: 2500,
      label2: 'Your Contribution Limit / Annual Deposit ($)', val2: 24500, step2: 500,
      label3: 'Employer Match (%)', val3: 4.0, step3: 0.5,
      label4: 'Years Until Retirement', val4: 20, step4: 1,
      heroLabel: 'Projected Retirement Nest Egg',
      secLabel: 'Annual Employer Match + Tax Shield'
    };
  } else if (/\b(tax|irs|deduction|bracket|withholding|paycheck)\b/.test(hay)) {
    templateType = 'tax_bracket_impact';
    category = 'income-tax';
    icon = '💵';
    title = `${yr} IRS Tax Bracket & Deduction Estimator`;
    shortName = `${yr} Tax Estimator`;
    toolSlug = `${yr}-irs-tax-bracket-estimator`;
    description = `Free interactive Finmatrix calculator to estimate your ${yr} federal tax brackets, standard deduction, FICA taxes, and take-home pay for U.S. households.`;
    summary = `Plug in your gross income, standard or itemized deduction, and pre-tax 401(k)/HSA contributions to see how ${yr} IRS tax brackets affect your take-home paycheck.`;
    faqQ1 = `How do the ${yr} IRS tax brackets and standard deduction affect everyday U.S. households?`;
    params = {
      label1: 'Annual Taxable Gross Income ($)', val1: 95000, step1: 1000,
      label2: 'Standard or Itemized Deduction ($)', val2: 16100, step2: 100,
      label3: 'Pre-Tax 401(k) / HSA Contributions ($)', val3: 6000, step3: 500,
      label4: 'Effective Federal + FICA Rate (%)', val4: 22.0, step4: 0.5,
      heroLabel: 'Estimated Net Take-Home Pay',
      secLabel: 'Annual Tax Bill & Tax Savings'
    };
  } else if (/\b(mortgage|home|fha|refinance|student loan|auto loan)\b/.test(hay)) {
    templateType = 'loan_amortization_rate';
    category = 'housing';
    icon = '🏠';
    title = `${yr} Monthly Loan Rate Comparison Calculator`;
    shortName = `Rate Impact Estimator`;
    toolSlug = `${yr}-loan-rate-comparison-calculator`;
    description = `Free interactive Finmatrix calculator to compare monthly payments and lifetime interest across ${yr} mortgage and loan interest rates for U.S. borrowers.`;
    summary = `Enter your loan principal, term, and interest rates to compare monthly payments and see how a lower rate saves money over the life of the loan.`;
    faqQ1 = `How much does a lower interest rate save on a ${yr} mortgage or personal loan?`;
    params = {
      label1: 'Loan Principal Amount ($)', val1: 360000, step1: 5000,
      label2: 'Loan Term (Years)', val2: 30, step2: 5,
      label3: 'Current Interest Rate (%)', val3: 6.75, step3: 0.125,
      label4: 'Lower Comparison Rate (%)', val4: 6.0, step4: 0.125,
      heroLabel: 'Estimated Monthly Payment',
      secLabel: 'Monthly & Lifetime Rate Savings'
    };
  } else if (/\b(hysa|savings|cd|apy|treasury)\b/.test(hay)) {
    templateType = 'savings_hysa_cd';
    category = 'savings-investing';
    icon = '📈';
    title = `${yr} High-Yield Savings vs. Benchmark Yield Calculator`;
    shortName = `Yield Growth Estimator`;
    toolSlug = `${yr}-high-yield-savings-calculator`;
    description = `Free interactive Finmatrix calculator to compare ${yr} high-yield savings APYs against standard bank savings accounts for everyday U.S. savers.`;
    summary = `Enter your starting deposit, monthly additions, and target APY to see how much extra compound interest you earn over time.`;
    faqQ1 = `How much more can a ${yr} high-yield savings account earn compared to a traditional bank?`;
    params = {
      label1: 'Initial Deposit ($)', val1: 20000, step1: 500,
      label2: 'Monthly Addition ($)', val2: 400, step2: 50,
      label3: 'High-Yield APY (%)', val3: 4.5, step3: 0.1,
      label4: 'Time Horizon (Years)', val4: 5, step4: 1,
      heroLabel: 'Projected Account Balance',
      secLabel: 'Total Interest Earned'
    };
  } else if (/\b(credit card|apr|debt|balance)\b/.test(hay)) {
    templateType = 'credit_debt_payoff';
    category = 'debt';
    icon = '💳';
    title = `${yr} Credit & APR Payoff Savings Calculator`;
    shortName = `APR Payoff Estimator`;
    toolSlug = `${yr}-credit-card-apr-payoff-calculator`;
    description = `Free interactive Finmatrix calculator to find your debt-free timeline and total interest savings when paying down or refinancing ${yr} high-APR balances.`;
    summary = `Compare your current credit card APR against a lower payoff rate to see how many months and interest dollars you save.`;
    faqQ1 = `How fast can lowering your APR help pay off credit card debt in ${yr}?`;
    params = {
      label1: 'Current Balance ($)', val1: 8500, step1: 250,
      label2: 'Current Card APR (%)', val2: 22.9, step2: 0.5,
      label3: 'Planned Monthly Payment ($)', val3: 325, step3: 25,
      label4: 'Target Lower APR (%)', val4: 12.0, step4: 0.5,
      heroLabel: 'Months Until Debt-Free',
      secLabel: 'Total Interest Saved at Lower Rate'
    };
  }

  const cleanKw = focusTerm && focusTerm !== 'personal finance' ? focusTerm : title.toLowerCase();
  return {
    shouldBuildNewTool: true,
    templateType,
    id: toolSlug,
    name: title,
    shortName,
    category,
    icon,
    badge: `${yr} Breakout Tool`,
    description,
    keywords: [autocompleteQueries[0] || `${cleanKw} calculator`, cleanKw, 'us personal finance calculator'].filter(Boolean),
    summary,
    params,
    faqQ1,
    faqA1: `Changes to tax brackets, IRS limits, interest rates, or borrowing costs directly change monthly cash flow and annual savings—running your exact household numbers shows the real dollar impact.`,
    faqQ2: `Are calculations saved or shared?`,
    faqA2: `No. Every Finmatrix calculator runs 100% locally inside your browser with zero account sign-up.`
  };
}

const TREND_OPPORTUNITY_SCHEMA = {
  type: 'object',
  properties: {
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          roiScore: { type: 'integer' },
          shelfLife: { type: 'string', enum: ['evergreen_compounder', 'short_term_spike'] },
          roiReason: { type: 'string' },
          articleHeadline: { type: 'string' },
          articleAngle: { type: 'string' },
          articleSlug: { type: 'string' },
          focusKeyword: { type: 'string' },
          shouldBuildNewTool: { type: 'boolean' },
          templateType: {
            type: 'string',
            enum: [
              'retirement_cap_growth',
              'tax_bracket_impact',
              'loan_amortization_rate',
              'savings_hysa_cd',
              'credit_debt_payoff',
              'ratio_threshold_budget'
            ]
          },
          toolId: { type: 'string' },
          toolName: { type: 'string' },
          toolShortName: { type: 'string' },
          toolCategory: { type: 'string', enum: ['loans', 'debt', 'income-tax', 'housing', 'savings-investing'] },
          toolDescription: { type: 'string' },
          toolSummary: { type: 'string' },
          faqQ1: { type: 'string' },
          faqA1: { type: 'string' }
        },
        required: [
          'index', 'roiScore', 'shelfLife', 'roiReason', 'articleHeadline', 'articleAngle',
          'articleSlug', 'focusKeyword', 'shouldBuildNewTool', 'templateType',
          'toolId', 'toolName', 'toolShortName', 'toolCategory', 'toolDescription',
          'toolSummary', 'faqQ1', 'faqA1'
        ]
      }
    }
  },
  required: ['recommendations']
};

export async function discoverUsFinanceTrends({
  db,
  siteId,
  customFocus = '',
  includeAutocomplete = true,
  runAiAnalysis = true,
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site ${sid} not found.`);

  const runId = recordAutomationRunStart(db, sid, 'discovery', 'manual');
  try {
    const calculators = loadExistingCalculators();
    const existingArticles = listArticlesForSite(db, sid);
    const analytics = getAnalyticsDashboardData(db, sid);

    const [googleTrendsItems, financeSpikes] = await Promise.all([
      customFocus ? Promise.resolve([]) : fetchGoogleTrendsUsRss({ fetchImpl }),
      fetch24hFinanceBreakouts({ fetchImpl, customFocus })
    ]);

    const gscRisingItems = (analytics.queryOpportunities || []).slice(0, 3).map((q) => ({
      signalSource: 'gsc_rising',
      topicQuery: q.query,
      headline: `GSC Rising Query (${q.impressions} impr, Pos #${q.avgPosition}): ${q.query}`,
      approxTraffic: `GSC Pos #${q.avgPosition} (${q.impressions} impr)`,
      spikeCount: 2,
      sourceName: 'Google Search Console',
      sourceUrl: q.pageUrl,
      publishedAt: q.metricDate
    }));

    const combined = [...googleTrendsItems, ...financeSpikes, ...gscRisingItems];
    // Rank deterministically first so we expand autocomplete on top 10 highest-ROI seeds
    const scoredPre = combined.map((c) => {
      const existingCalc = matchExistingCalculator(`${c.topicQuery} ${c.headline}`, calculators);
      const det = computeDeterministicRoi(c, existingCalc, []);
      const { category } = classifyCategoryAndRelevance({ headline: c.headline, mainDevelopment: c.mainDevelopment || '' }, site);
      return { ...c, existingCalc, preScore: det.score, preReason: det.reason, category };
    }).sort((a, b) => b.preScore - a.preScore).slice(0, 10);

    // Fetch real US Google Autocomplete queries for top 8 candidates
    const enriched = [];
    for (let i = 0; i < scoredPre.length; i++) {
      const c = scoredPre[i];
      const seed = buildCompactSeedForAutocomplete(c);
      const autocompleteQueries = includeAutocomplete && i < 8
        ? await fetchGoogleUsAutocomplete(seed, { fetchImpl })
        : [];
      const det = computeDeterministicRoi(c, c.existingCalc, autocompleteQueries);
      enriched.push({
        ...c,
        autocompleteQueries,
        opportunityScore: det.score,
        shelfLife: det.shelfLife,
        roiReason: det.reason,
        fallbackTool: pickFallbackBlueprint(c, autocompleteQueries)
      });
    }

    // Optional AI ROI + Tool/Article Recommender pass if Gemini is configured
    let aiByIndex = new Map();
    if (runAiAnalysis && enriched.length) {
      try {
        const aiPayload = enriched.slice(0, 6).map((c, idx) => ({
          index: idx,
          headline: c.headline,
          signalSource: c.signalSource,
          approxTraffic: c.approxTraffic,
          autocompleteQueries: c.autocompleteQueries,
          existingToolMatch: c.existingCalc ? { id: c.existingCalc.id, url: c.existingCalc.url, name: c.existingCalc.shortName } : null
        }));
        const aiRes = await callGeminiJson({
          db,
          siteId: sid,
          keyPath,
          temperature: 0.25,
          responseJsonSchema: TREND_OPPORTUNITY_SCHEMA,
          systemInstruction: [
            'You are the Chief Growth Strategist for Finmatrix, a plain-English U.S. personal finance website.',
            'Evaluate these real 24h US breakout finance topics & Google Autocomplete search terms.',
            'Score HIGHEST (85-99) topics about IRS 2026/2027 rules, contribution limits, tax brackets, Social Security COLA, mortgage/loan rates, or recurring calculator math that bring compounding organic search traffic.',
            'Set shelfLife="evergreen_compounder" ONLY if Americans will keep searching this for 6-12+ months; set shelfLife="short_term_spike" AND shouldBuildNewTool=false for one-off news (lawsuits, whistleblower awards, shutdowns, daily market moves).',
            'For each topic: recommend BOTH a plain-English everyday U.S. article headline/slug AND pick the closest Finmatrix math template (`templateType`) + calculator name/ID.',
            'If an existing Finmatrix calculator already covers it closely (`existingToolMatch`), set shouldBuildNewTool=false unless a brand-new 2027/specific calculator clearly fills a gap.'
          ].join('\n'),
          userPrompt: JSON.stringify({ candidates: aiPayload }, null, 2),
          fetchImpl
        });
        for (const rec of aiRes.parsed?.recommendations || []) {
          aiByIndex.set(Number(rec.index), rec);
        }
      } catch {
        // Fallback smoothly to deterministic scoring if Gemini key missing or transient error
      }
    }

    const savedTrends = [];
    for (let idx = 0; idx < enriched.length; idx++) {
      const c = enriched[idx];
      const rec = aiByIndex.get(idx);
      const baseTool = { ...c.fallbackTool };
      if (rec) {
        if (rec.templateType) baseTool.templateType = rec.templateType;
        if (rec.toolId) {
          baseTool.id = String(rec.toolId).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || baseTool.id;
        }
        if (rec.toolName) baseTool.name = rec.toolName;
        if (rec.toolShortName) baseTool.shortName = rec.toolShortName;
        if (rec.toolCategory) baseTool.category = rec.toolCategory;
        if (rec.toolDescription) baseTool.description = rec.toolDescription;
        if (rec.toolSummary) baseTool.summary = rec.toolSummary;
        if (rec.faqQ1) baseTool.faqQ1 = rec.faqQ1;
        if (rec.faqA1) baseTool.faqA1 = rec.faqA1;
        baseTool.shouldBuildNewTool = Boolean(rec.shouldBuildNewTool);
      }

      const shelfLife = rec?.shelfLife || c.shelfLife || 'evergreen_compounder';
      const isSpikeOnly = shelfLife === 'short_term_spike';
      const shouldBuildTool = isSpikeOnly
        ? false
        : (rec ? Boolean(rec.shouldBuildNewTool) : !c.existingCalc);
      const verdictType = (shouldBuildTool && !c.existingCalc)
        ? 'build_tool_and_article'
        : (isSpikeOnly ? 'short_term_news_only' : 'article_with_existing_tool');

      const fallbackSlug = `${buildCleanToolSlug(cleanTopicPhrase(c.topicQuery || c.headline, 6), `${new Date().getFullYear()}-finance-guide`).replace(/-(calculator|estimator|planner)$/i, '')}-guide`;
      const suggestedArticle = {
        headline: rec?.articleHeadline || `${c.headline.replace(/\s+-\s+[^-]+$/, '')}: What Everyday Americans Should Know`,
        angle: rec?.articleAngle || 'Plain-English U.S. household impact and practical next steps.',
        slug: (rec?.articleSlug || fallbackSlug).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, ''),
        focusKeyword: rec?.focusKeyword || c.autocompleteQueries[0] || c.topicQuery,
        shelfLife,
        verdictType
      };

      const dupArticle = existingArticles.find((a) => a.slug === suggestedArticle.slug);
      const persisted = upsertTrendOpportunity(db, sid, {
        signalSource: c.signalSource,
        topicQuery: c.topicQuery,
        headline: c.headline,
        approxTraffic: c.approxTraffic,
        spikeCount: c.spikeCount,
        category: c.category,
        sourceName: c.sourceName,
        sourceUrl: c.sourceUrl,
        publishedAt: c.publishedAt,
        autocompleteQueries: c.autocompleteQueries,
        opportunityScore: rec?.roiScore ?? c.opportunityScore,
        roiReason: rec?.roiReason || c.roiReason,
        toolRecommended: shouldBuildTool,
        existingToolUrl: c.existingCalc?.url || '',
        suggestedTool: { ...baseTool, shouldBuildNewTool: shouldBuildTool },
        suggestedArticle,
        linkedArticleId: dupArticle?.id || null
      });
      savedTrends.push(persisted);
    }

    savedTrends.sort((a, b) => b.opportunityScore - a.opportunityScore);
    recordAutomationRunFinish(db, runId, {
      status: 'completed',
      itemsProcessed: savedTrends.length,
      summary: { stage: 'trends_discovery', count: savedTrends.length }
    });
    return {
      trends: listTrendOpportunities(db, sid, { limit: 30 }),
      scannedCount: savedTrends.length
    };
  } catch (err) {
    recordAutomationRunFinish(db, runId, {
      status: 'failed',
      itemsProcessed: 0,
      summary: { stage: 'trends_discovery' },
      errorMessage: err.message
    });
    throw err;
  }
}

export async function generateCompanionArticleForTrend({
  db,
  siteId,
  trendId,
  builtToolUrl = '',
  builtToolName = '',
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  const trend = getTrendOpportunityById(db, sid, trendId);
  if (!site || !trend) throw new Error(`Trend opportunity ${trendId} not found.`);

  // Ensure the target tool (if newly built) is allowlisted in site.internalLinks for Phase 5 generator
  const toolHref = builtToolUrl || (trend.builtToolId ? `/calculators/${trend.builtToolId}.html` : trend.existingToolUrl);
  const toolLabel = builtToolName || trend.suggestedTool?.shortName || 'Interactive Calculator';
  if (toolHref) {
    const fullToolUrl = toolHref.startsWith('http') ? toolHref : `${site.websiteUrl.replace(/\/$/, '')}${toolHref}`;
    const links = Array.isArray(site.internalLinks) ? [...site.internalLinks] : [];
    if (!links.some((l) => l.url === fullToolUrl)) {
      links.unshift({ label: toolLabel, url: fullToolUrl });
      upsertSite(db, { ...site, id: sid, internalLinks: links.slice(0, 16) });
    }
  }

  // Upsert grounded source topic record so Phase 5 generator & Phase 6 quality checks have real source provenance
  const sourceUrl = trend.sourceUrl && /^https?:\/\//i.test(trend.sourceUrl)
    ? trend.sourceUrl
    : 'https://finance.yahoo.com/';
  const topicRow = upsertDiscoveredTopic(db, {
    siteId: sid,
    headline: trend.headline,
    sourceName: trend.sourceName || 'Public Finance Feed',
    sourceUrl,
    canonicalUrl: sourceUrl,
    publishedAt: trend.publishedAt || new Date().toISOString(),
    category: trend.category || 'Personal Finance',
    mainDevelopment: `${trend.headline}. Real US search demand terms: ${trend.autocompleteQueries.join(', ') || trend.topicQuery}. ${trend.roiReason}`.slice(0, 580),
    relatedKeywords: [trend.suggestedArticle?.focusKeyword, ...trend.autocompleteQueries].filter(Boolean).slice(0, 8),
    status: 'approved',
    sourceAccessible: true,
    verificationLevel: 'rss_snippet'
  });

  const customInstructions = [
    `US TREND BREAKOUT COMPANION ARTICLE (HIGH-ROI PLAIN-ENGLISH):`,
    `- Target US Search Terms: ${[trend.suggestedArticle?.focusKeyword, ...trend.autocompleteQueries].filter(Boolean).join(', ')}`,
    `- Suggested Angle: ${trend.suggestedArticle?.angle || trend.roiReason}`,
    toolHref ? `- MUST include our Finmatrix calculator link in selectedInternalUrls: ${site.websiteUrl.replace(/\/$/, '')}${toolHref.startsWith('/') ? toolHref : `/${toolHref}`}` : ''
  ].filter(Boolean).join('\n');

  const article = await generateDraftFromTopic({
    db,
    siteId: sid,
    topicId: topicRow.id,
    customInstructions,
    force: true,
    keyPath,
    fetchImpl
  });

  const updatedTrend = updateTrendOpportunityState(db, sid, trend.id, {
    linkedArticleId: article.id,
    status: trend.builtToolId ? 'tool_built' : 'article_drafted'
  });

  return { article, trend: updatedTrend };
}
