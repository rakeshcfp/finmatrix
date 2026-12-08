/**
 * Finmatrix News Intelligence — Phase 3: News Discovery & Source Normalization
 * Zero external npm dependencies. Parses RSS 2.0, Atom, Google News RSS, and
 * official/regulatory feeds, normalizes fields, checks timeframes/exclusions,
 * extracts entities/keywords, and persists deduplicated records per site_id.
 */

import crypto from 'crypto';
import {
  getSiteById,
  listSourcesForSite,
  upsertDiscoveredTopic,
  updateSourceFetchStatus,
  recordAutomationRunStart,
  recordAutomationRunFinish
} from './db.mjs';

const activeDiscoverySites = new Set();

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'fbclid', 'gclid', 'msclkid', 'mc_cid', 'mc_eid', 'oc', 'ref', 'guccounter'
]);

const KNOWN_FINANCE_ENTITIES = [
  'IRS', 'Federal Reserve', 'FOMC', 'CFPB', 'FDIC', 'SEC', 'FINRA', 'SSA',
  'Social Security', 'U.S. Treasury', 'Treasury', 'HUD', 'FHFA', 'Fannie Mae',
  'Freddie Mac', 'SBA', 'FTC', 'FICO', 'Medicare', 'Medicaid', 'FAFSA',
  '401(k)', 'Roth IRA', 'Traditional IRA', 'HSA', 'FSA', 'HYSA', 'CD', 'APR', 'APY'
];

const ACRONYM_STOPWORDS = new Set([
  'THE', 'AND', 'FOR', 'WITH', 'FROM', 'THAT', 'THIS', 'YOUR', 'WHAT', 'HOW',
  'WHY', 'ARE', 'WAS', 'NEW', 'NOW', 'ALL', 'RSS', 'XML', 'PDF', 'FAQ', 'UTC',
  'GMT', 'EST', 'EDT', 'PST', 'PDT', 'USA', 'USD', 'INC', 'LLC', 'NEWS'
]);

const CATEGORY_RULES = [
  { category: 'Tax & IRS', terms: ['irs', 'tax bracket', 'tax credit', '1099', 'w-2', 'standard deduction', 'capital gains', 'tax return', 'tax refund', 'withholding'] },
  { category: 'Monetary Policy & Rates', terms: ['federal reserve', 'fomc', 'fed rate', 'interest rate', 'inflation', 'cpi', 'jerome powell', 'rate cut', 'rate hike', 'treasury yield'] },
  { category: 'Retirement & Benefits', terms: ['401k', '401(k)', 'roth ira', 'ira contribution', 'social security', 'ssa', 'cola', 'rmd', 'medicare', 'pension', 'retirement'] },
  { category: 'Housing & Mortgages', terms: ['mortgage', 'homebuyer', 'heloc', 'refinance', 'fannie mae', 'freddie mac', 'fhfa', '30-year fixed', 'housing market', 'escrow'] },
  { category: 'Consumer Credit & Debt', terms: ['credit card', 'apr', 'fico', 'credit score', 'student loan', 'debt payoff', 'charge-off', 'cfpb', 'auto loan', 'bnpl'] },
  { category: 'Banking & Savings', terms: ['hysa', 'high-yield savings', 'apy', 'cd rate', 'fdic', 'hsa', 'emergency fund', 'checking account', 'money market'] }
];

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

export function stripHtmlTags(input) {
  const decoded = decodeHtmlEntities(input);
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    u.hostname = u.hostname.toLowerCase();
    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    u.hash = '';
    return u.toString().replace(/\/$/, u.pathname === '/' ? '/' : '');
  } catch {
    return trimmed;
  }
}

const KNOWN_PUBLISHER_HOME_URLS = {
  'yahoo finance': 'https://finance.yahoo.com/',
  'cnbc': 'https://www.cnbc.com/',
  'reuters': 'https://www.reuters.com/',
  'ap news': 'https://apnews.com/',
  'associated press': 'https://apnews.com/',
  'marketwatch': 'https://www.marketwatch.com/',
  'money': 'https://money.com/',
  'the motley fool': 'https://www.fool.com/',
  'motley fool': 'https://www.fool.com/',
  'nerdwallet': 'https://www.nerdwallet.com/',
  'bankrate': 'https://www.bankrate.com/',
  'forbes': 'https://www.forbes.com/advisor/',
  'forbes advisor': 'https://www.forbes.com/advisor/',
  'investopedia': 'https://www.investopedia.com/',
  'bloomberg': 'https://www.bloomberg.com/',
  'the wall street journal': 'https://www.wsj.com/',
  'wall street journal': 'https://www.wsj.com/',
  'wsj': 'https://www.wsj.com/',
  'barron\'s': 'https://www.barrons.com/',
  'kiplinger': 'https://www.kiplinger.com/',
  'usa today': 'https://www.usatoday.com/money/',
  'cbs news': 'https://www.cbsnews.com/moneywatch/',
  'nbc news': 'https://www.nbcnews.com/business',
  'cnn': 'https://www.cnn.com/business',
  'fox business': 'https://www.foxbusiness.com/',
  'business insider': 'https://www.businessinsider.com/personal-finance',
  'irs': 'https://www.irs.gov/newsroom',
  'irs newsroom': 'https://www.irs.gov/newsroom',
  'cfpb': 'https://www.consumerfinance.gov/',
  'cfpb consumer finance newsroom': 'https://www.consumerfinance.gov/about-us/newsroom/',
  'consumer financial protection bureau': 'https://www.consumerfinance.gov/',
  'federal reserve': 'https://www.federalreserve.gov/',
  'social security administration': 'https://www.ssa.gov/news/',
  'ssa': 'https://www.ssa.gov/news/'
};

export function resolvePublicSourceUrl(rawUrl, sourceName = '') {
  const url = String(rawUrl || '').trim();
  if (url && !/news\.google\.com\/rss\/articles/i.test(url)) {
    return url;
  }
  const key = String(sourceName || '').trim().toLowerCase();
  if (key && KNOWN_PUBLISHER_HOME_URLS[key]) {
    return KNOWN_PUBLISHER_HOME_URLS[key];
  }
  for (const [pubKey, pubUrl] of Object.entries(KNOWN_PUBLISHER_HOME_URLS)) {
    if (key && key.includes(pubKey)) {
      return pubUrl;
    }
  }
  return '';
}

export function buildGoogleNewsRssUrl({ query, country = 'US', language = 'en' }) {
  const q = String(query || '').trim();
  const gl = String(country || 'US').toUpperCase();
  const lang = String(language || 'en').toLowerCase();
  const hl = gl === 'US' && lang === 'en' ? 'en-US' : `${lang}-${gl}`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(`${gl}:${lang}`)}`;
}

function readTagText(block, tagNames) {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const match = block.match(re);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return '';
}

function readAllTagTexts(block, tagName) {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'gi');
  const results = [];
  let match;
  while ((match = re.exec(block)) !== null) {
    const val = stripHtmlTags(match[1]);
    if (val) results.push(val);
  }
  return results;
}

function readAtomLink(block) {
  const altMatch = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*>/i)
    || block.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["'][^>]*>/i);
  if (altMatch?.[1]) return decodeHtmlEntities(altMatch[1]).trim();
  const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (hrefMatch?.[1]) return decodeHtmlEntities(hrefMatch[1]).trim();
  return decodeHtmlEntities(readTagText(block, ['link'])).trim();
}

export function parseFeedXml(xmlText, sourceMeta = {}) {
  const raw = String(xmlText || '');
  if (!raw.trim()) return [];

  const isAtom = /<feed[\s>]/i.test(raw) && !/<rss[\s>]/i.test(raw);
  const channelTitleRaw = !isAtom
    ? stripHtmlTags(readTagText(raw.split(/<item[\s>]/i)[0] || '', ['title']))
    : stripHtmlTags(readTagText(raw.split(/<entry[\s>]/i)[0] || '', ['title']));

  const itemRegex = isAtom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const items = [];
  let m;

  while ((m = itemRegex.exec(raw)) !== null) {
    const block = m[1];
    const rawTitle = stripHtmlTags(readTagText(block, ['title']));
    const link = isAtom ? readAtomLink(block) : decodeHtmlEntities(readTagText(block, ['link', 'guid'])).trim();
    if (!rawTitle || !link) continue;

    // Extract publisher from <source url="...">Publisher</source> (standard in Google News RSS)
    const srcMatch = block.match(/<source(?:\s+url=["']([^"']+)["'])?[^>]*>([\s\S]*?)<\/source>/i);
    let sourceName = srcMatch?.[2] ? stripHtmlTags(srcMatch[2]) : '';
    const sourceHomeUrl = srcMatch?.[1] ? decodeHtmlEntities(srcMatch[1]).trim() : '';

    if (!sourceName) {
      if (sourceMeta.name && !sourceMeta.name.toLowerCase().startsWith('google news')) {
        sourceName = sourceMeta.name;
      } else if (channelTitleRaw && !channelTitleRaw.toLowerCase().includes('google news')) {
        sourceName = channelTitleRaw;
      } else {
        try {
          sourceName = new URL(link).hostname.replace(/^www\./, '');
        } catch {
          sourceName = sourceMeta.name || 'Public Source';
        }
      }
    }

    // Clean Google News trailing " - Publisher" suffix from headline
    let headline = rawTitle;
    if (sourceName) {
      const suffix = ` - ${sourceName}`;
      if (headline.endsWith(suffix)) {
        headline = headline.slice(0, -suffix.length).trim();
      }
    }

    const rawDate = readTagText(block, ['pubDate', 'published', 'updated', 'dc:date']);
    let publishedAt = null;
    if (rawDate) {
      const d = new Date(decodeHtmlEntities(rawDate));
      if (!Number.isNaN(d.getTime())) {
        publishedAt = d.toISOString();
      }
    }

    const rawSummary = readTagText(block, ['description', 'summary', 'content:encoded', 'content']);
    const mainDevelopment = stripHtmlTags(rawSummary).slice(0, 600);
    const feedCategories = readAllTagTexts(block, 'category');

    items.push({
      headline,
      sourceName,
      sourceHomeUrl,
      sourceUrl: link,
      publishedAt,
      mainDevelopment,
      feedCategories
    });
  }

  return items;
}

export function isWithinResearchPeriod(publishedAtIso, { period = '7d', dateFrom = '', dateTo = '' } = {}, now = new Date()) {
  if (!publishedAtIso) {
    // Allow undated feed items for rolling windows, require explicit date on custom ranges
    return period !== 'custom';
  }
  const ts = new Date(publishedAtIso).getTime();
  if (!Number.isFinite(ts)) return period !== 'custom';

  const nowMs = now.getTime();
  if (period === '24h') {
    return ts >= nowMs - 24 * 60 * 60 * 1000 && ts <= nowMs + 60 * 60 * 1000;
  }
  if (period === '30d') {
    return ts >= nowMs - 30 * 24 * 60 * 60 * 1000 && ts <= nowMs + 60 * 60 * 1000;
  }
  if (period === 'custom') {
    const startMs = dateFrom ? new Date(`${dateFrom}T00:00:00.000Z`).getTime() : 0;
    const endMs = dateTo ? new Date(`${dateTo}T23:59:59.999Z`).getTime() : nowMs;
    return ts >= startMs && ts <= endMs;
  }
  // Default '7d'
  return ts >= nowMs - 7 * 24 * 60 * 60 * 1000 && ts <= nowMs + 60 * 60 * 1000;
}

export function isExcludedItem(item, site) {
  const excludedSources = (site.excludedSources || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean);
  const excludedTopics = (site.excludedTopics || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean);

  const srcName = (item.sourceName || '').toLowerCase();
  const srcUrl = (item.sourceUrl || '').toLowerCase();
  const srcHome = (item.sourceHomeUrl || '').toLowerCase();
  let host = '';
  try {
    host = new URL(item.sourceUrl).hostname.toLowerCase();
  } catch {}

  for (const ex of excludedSources) {
    const cleanEx = ex.replace(/^www\./, '');
    if (srcName.includes(cleanEx) || srcUrl.includes(cleanEx) || srcHome.includes(cleanEx) || host.includes(cleanEx)) {
      return { excluded: true, reason: `excluded_source:${ex}` };
    }
  }

  const hay = `${item.headline || ''} ${item.mainDevelopment || ''}`.toLowerCase();
  for (const exTopic of excludedTopics) {
    if (hay.includes(exTopic)) {
      return { excluded: true, reason: `excluded_topic:${exTopic}` };
    }
  }

  return { excluded: false, reason: '' };
}

export function extractEntities(text) {
  const input = String(text || '');
  const found = new Set();

  for (const known of KNOWN_FINANCE_ENTITIES) {
    const escaped = known.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}(?=\\b|\\s|$)`, 'i').test(input)) {
      found.add(known);
    }
  }

  // Extract uppercase financial/agency acronyms
  const acronyms = input.match(/\b[A-Z]{2,6}\b/g) || [];
  for (const ac of acronyms) {
    if (!ACRONYM_STOPWORDS.has(ac)) found.add(ac);
  }

  // Extract capitalized multi-word proper nouns (organizations/programs)
  const phrases = input.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}\b/g) || [];
  for (const ph of phrases) {
    if (!ph.startsWith('The ') && ph.length <= 40) found.add(ph);
  }

  return Array.from(found).slice(0, 8);
}

export function classifyCategoryAndRelevance({ headline, mainDevelopment, feedCategories = [] }, site) {
  const hay = `${headline} ${mainDevelopment} ${feedCategories.join(' ')}`.toLowerCase();

  let category = 'Industry News';
  for (const rule of CATEGORY_RULES) {
    if (rule.terms.some((t) => hay.includes(t))) {
      category = rule.category;
      break;
    }
  }

  const siteKeywords = (site.relevantKeywords || []).map((k) => String(k).trim()).filter(Boolean);
  const matchedKeywords = siteKeywords.filter((kw) => {
    const tokens = kw.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    return hay.includes(kw.toLowerCase()) || (tokens.length > 0 && tokens.every((w) => hay.includes(w)));
  });

  const relatedKeywords = Array.from(new Set([...matchedKeywords, ...feedCategories.slice(0, 3)])).slice(0, 8);

  const audienceNote = matchedKeywords.length > 0
    ? `Matches site focus (${matchedKeywords.slice(0, 3).join(', ')}) for ${site.targetAudience || site.brandName}`
    : `Public ${category} development relevant to ${site.industryNiche || site.brandName}`;

  return {
    category,
    relatedKeywords,
    audienceRelevance: audienceNote
  };
}

export async function probePublicArticleAccessibility(url, fetchImpl = globalThis.fetch) {
  const u = String(url || '');
  // Google News wrapper links are redirect tokens, not direct article bodies
  if (!u || u.includes('news.google.com/rss/articles')) {
    return { sourceAccessible: true, verificationLevel: 'rss_snippet' };
  }
  try {
    const res = await fetchImpl(u, {
      method: 'GET',
      headers: {
        'User-Agent': 'FinmatrixNewsBot/1.0 (+local-research)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9'
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) {
      return { sourceAccessible: false, verificationLevel: 'inaccessible' };
    }
    const text = await res.text();
    const lower = text.toLowerCase();
    const looksPaywalled = lower.includes('subscribe to read') && lower.includes('paywall');
    if (looksPaywalled) {
      return { sourceAccessible: false, verificationLevel: 'inaccessible' };
    }
    const cleanLen = stripHtmlTags(text).length;
    return cleanLen >= 400
      ? { sourceAccessible: true, verificationLevel: 'verified_public_html' }
      : { sourceAccessible: true, verificationLevel: 'rss_snippet' };
  } catch {
    return { sourceAccessible: false, verificationLevel: 'inaccessible' };
  }
}

export async function runDiscoveryForSite({
  db,
  siteId,
  period = '7d',
  dateFrom = '',
  dateTo = '',
  customQuery = '',
  verifyDirectUrls = false,
  fetchImpl = globalThis.fetch,
  now = new Date()
}) {
  const sid = Number(siteId);
  if (activeDiscoverySites.has(sid)) {
    const err = new Error('News discovery is already running for this website.');
    err.statusCode = 409;
    throw err;
  }

  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site profile ${sid} not found.`);

  activeDiscoverySites.add(sid);
  const runId = recordAutomationRunStart(db, sid, 'discovery', 'manual');

  const summary = {
    period,
    dateFrom: dateFrom || null,
    dateTo: dateTo || null,
    sourcesChecked: 0,
    fetched: 0,
    inserted: 0,
    updated: 0,
    filteredOutOfWindow: 0,
    filteredExcluded: 0,
    sourceErrors: []
  };

  try {
    const configuredSources = listSourcesForSite(db, sid).filter((s) => s.enabled);
    const targets = [...configuredSources];

    if (customQuery && String(customQuery).trim()) {
      targets.unshift({
        id: null,
        siteId: sid,
        name: `Google News Search: ${String(customQuery).trim()}`,
        sourceType: 'google_news_rss',
        feedUrl: buildGoogleNewsRssUrl({
          query: String(customQuery).trim(),
          country: site.targetCountry,
          language: site.preferredLanguage
        })
      });
    }

    for (const source of targets) {
      summary.sourcesChecked += 1;
      try {
        const res = await fetchImpl(source.feedUrl, {
          headers: {
            'User-Agent': 'FinmatrixNewsDiscovery/1.0',
            'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8'
          },
          signal: AbortSignal.timeout(12000)
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const xml = await res.text();
        const parsedItems = parseFeedXml(xml, source);
        summary.fetched += parsedItems.length;

        for (const item of parsedItems) {
          if (!isWithinResearchPeriod(item.publishedAt, { period, dateFrom, dateTo }, now)) {
            summary.filteredOutOfWindow += 1;
            continue;
          }
          if (isExcludedItem(item, site).excluded) {
            summary.filteredExcluded += 1;
            continue;
          }

          const canonicalUrl = canonicalizeUrl(item.sourceUrl);
          const entities = extractEntities(`${item.headline} ${item.mainDevelopment}`);
          const { category, relatedKeywords, audienceRelevance } = classifyCategoryAndRelevance(item, site);

          let verification = { sourceAccessible: true, verificationLevel: 'rss_snippet' };
          if (verifyDirectUrls) {
            verification = await probePublicArticleAccessibility(canonicalUrl, fetchImpl);
          }

          const contentHash = crypto
            .createHash('sha256')
            .update(`${item.headline.toLowerCase()}|${canonicalUrl}`)
            .digest('hex')
            .slice(0, 16);

          const resUpsert = upsertDiscoveredTopic(db, {
            siteId: sid,
            sourceId: source.id,
            headline: item.headline,
            sourceName: item.sourceName,
            sourceUrl: item.sourceUrl,
            canonicalUrl,
            publishedAt: item.publishedAt,
            mainDevelopment: item.mainDevelopment || 'RSS headline only — inspect original source before drafting.',
            entities,
            audienceRelevance,
            relatedKeywords,
            category,
            researchWindow: period,
            contentHash,
            sourceAccessible: verification.sourceAccessible,
            verificationLevel: verification.verificationLevel
          });

          if (resUpsert.inserted) summary.inserted += 1;
          else summary.updated += 1;
        }

        if (source.id) {
          updateSourceFetchStatus(db, source.id, { lastFetchedAt: now.toISOString(), lastError: '' });
        }
      } catch (srcErr) {
        const msg = `${source.name}: ${srcErr.message}`;
        summary.sourceErrors.push(msg);
        if (source.id) {
          updateSourceFetchStatus(db, source.id, { lastFetchedAt: now.toISOString(), lastError: srcErr.message });
        }
      }
    }

    recordAutomationRunFinish(db, runId, {
      status: 'completed',
      itemsProcessed: summary.inserted + summary.updated,
      summary
    });

    return summary;
  } catch (err) {
    recordAutomationRunFinish(db, runId, {
      status: 'failed',
      itemsProcessed: summary.inserted + summary.updated,
      summary,
      errorMessage: err.message
    });
    throw err;
  } finally {
    activeDiscoverySites.delete(sid);
  }
}
