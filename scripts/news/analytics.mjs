/**
 * Finmatrix News Intelligence — Phase 8: Google Search Console Analytics Integration
 * Zero external npm dependencies. Uses Node.js built-in crypto RS256 JWT signing to
 * exchange Service Account credentials stored in the local AES-256-GCM vault for real
 * Google Search Console performance telemetry. Never fabricates traffic or rankings.
 */

import crypto from 'crypto';
import {
  getSiteById,
  getArticleById,
  getDecryptedCredential,
  listArticlesForSite,
  listTopicsForSite,
  upsertNewsArticle,
  upsertAnalyticsSnapshots,
  upsertGscUrlInspections,
  upsertGscQueryOpportunities,
  getAnalyticsDashboardData,
  getNewsOverviewStats
} from './db.mjs';
import { generateDraftFromTopic } from './generator.mjs';

const GSC_SCOPE_FULL = 'https://www.googleapis.com/auth/webmasters';

function getGscServiceAccount(db, siteId, keyPath) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site ${sid} not found.`);

  const rawCred = getDecryptedCredential(db, { siteId: sid, provider: 'gsc_service_account', keyPath })
    || getDecryptedCredential(db, { siteId: 0, provider: 'gsc_service_account', keyPath });
  if (!rawCred) {
    const err = new Error('Google Search Console Service Account JSON is not configured in Settings & Vault.');
    err.code = 'MISSING_GSC_CREDENTIALS';
    err.statusCode = 400;
    throw err;
  }

  let saJson;
  try {
    saJson = JSON.parse(rawCred);
  } catch {
    const err = new Error('Stored GSC credential is not valid Service Account JSON.');
    err.code = 'INVALID_GSC_CREDENTIALS';
    err.statusCode = 400;
    throw err;
  }

  const gscProperty = saJson.gsc_site_url || `${site.websiteUrl.replace(/\/$/, '')}/`;
  return { site, saJson, gscProperty };
}

function base64UrlEncode(bufOrStr) {
  const b = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr), 'utf8');
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function createServiceAccountJwt(serviceAccountJson, nowSec = Math.floor(Date.now() / 1000), scope = GSC_SCOPE_FULL) {
  if (!serviceAccountJson?.client_email || !serviceAccountJson?.private_key) {
    throw new Error('Malformed GSC Service Account JSON: client_email and private_key are required.');
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(JSON.stringify({
    iss: serviceAccountJson.client_email,
    scope,
    aud: serviceAccountJson.token_uri || 'https://oauth2.googleapis.com/token',
    exp: nowSec + 3600,
    iat: nowSec
  }));

  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(serviceAccountJson.private_key);
  return `${unsigned}.${base64UrlEncode(signature)}`;
}

export async function fetchGscAccessToken(serviceAccountJson, fetchImpl = globalThis.fetch, scope = GSC_SCOPE_FULL) {
  const assertion = createServiceAccountJwt(serviceAccountJson, Math.floor(Date.now() / 1000), scope);
  const tokenUri = serviceAccountJson.token_uri || 'https://oauth2.googleapis.com/token';

  const res = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    }).toString(),
    signal: AbortSignal.timeout(12000)
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Google OAuth HTTP ${res.status}: ${text.slice(0, 220)}`);
  }
  const data = JSON.parse(text);
  if (!data.access_token) throw new Error('OAuth response did not include access_token.');
  return data.access_token;
}

export async function syncAnalyticsFromGsc({
  db,
  siteId,
  days = 28,
  keyPath,
  fetchImpl = globalThis.fetch,
  now = new Date()
}) {
  const sid = Number(siteId);
  const { site, saJson, gscProperty } = getGscServiceAccount(db, sid, keyPath);

  const accessToken = await fetchGscAccessToken(saJson, fetchImpl);
  const endDate = now.toISOString().slice(0, 10);
  const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscProperty)}/searchAnalytics/query`;

  const queryGsc = async (dimensions, rowLimit = 100) => {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        startDate,
        endDate,
        dimensions,
        rowLimit
      }),
      signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`GSC API HTTP ${res.status}: ${text.slice(0, 220)}`);
    return JSON.parse(text);
  };

  const [pageData, countryData, queryPageData] = await Promise.all([
    queryGsc(['page'], 100),
    queryGsc(['country'], 100),
    queryGsc(['query', 'page'], 250)
  ]);

  const articles = listArticlesForSite(db, sid);
  const topics = listTopicsForSite(db, sid, { limit: 300 });
  const topicById = new Map(topics.map((t) => [t.id, t]));

  const snapshots = [];

  for (const row of pageData.rows || []) {
    const pageUrl = String(row.keys?.[0] || '');
    const matchedArt = articles.find((a) => (a.canonicalUrl && pageUrl.includes(a.slug)) || a.canonicalUrl === pageUrl);
    const topicLabel = matchedArt
      ? (topicById.get(matchedArt.topicId)?.category || matchedArt.focusKeyword || 'News')
      : 'Site Pages';

    snapshots.push({
      articleId: matchedArt?.id || null,
      metricDate: endDate,
      pageUrl,
      country: 'ALL',
      topic: topicLabel,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr ? Number((row.ctr * 100).toFixed(2)) : 0,
      avgPosition: row.position ? Number(row.position.toFixed(1)) : 0,
      source: 'gsc'
    });
  }

  for (const row of countryData.rows || []) {
    const country = String(row.keys?.[0] || 'UNK').toUpperCase();
    snapshots.push({
      articleId: null,
      metricDate: endDate,
      pageUrl: `${site.websiteUrl.replace(/\/$/, '')}/`,
      country,
      topic: 'Country Aggregate',
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr ? Number((row.ctr * 100).toFixed(2)) : 0,
      avgPosition: row.position ? Number(row.position.toFixed(1)) : 0,
      source: 'gsc'
    });
  }

  const queryOpps = [];
  for (const row of queryPageData.rows || []) {
    const query = String(row.keys?.[0] || '').trim();
    const pageUrl = String(row.keys?.[1] || '').trim();
    if (!query || !pageUrl) continue;
    const matchedArt = articles.find((a) => (a.canonicalUrl && pageUrl.includes(a.slug)) || a.canonicalUrl === pageUrl);
    queryOpps.push({
      articleId: matchedArt?.id || null,
      metricDate: endDate,
      pageUrl,
      query,
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.ctr ? Number((row.ctr * 100).toFixed(2)) : 0,
      avgPosition: row.position ? Number(row.position.toFixed(1)) : 0
    });
  }

  const syncedCount = upsertAnalyticsSnapshots(db, sid, snapshots);
  const querySyncedCount = upsertGscQueryOpportunities(db, sid, queryOpps);
  return {
    syncedCount,
    querySyncedCount,
    dateRange: { startDate, endDate },
    analytics: getAnalyticsDashboardData(db, sid)
  };
}

export async function submitSitemapToGsc({
  db,
  siteId,
  sitemapUrl = null,
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  const { site, saJson, gscProperty } = getGscServiceAccount(db, sid, keyPath);
  const targetSitemap = String(sitemapUrl || `${site.websiteUrl.replace(/\/$/, '')}/sitemap.xml`).trim();
  const accessToken = await fetchGscAccessToken(saJson, fetchImpl, GSC_SCOPE_FULL);

  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscProperty)}/sitemaps/${encodeURIComponent(targetSitemap)}`;
  const res = await fetchImpl(endpoint, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Length': '0'
    },
    signal: AbortSignal.timeout(15000)
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GSC Sitemap Submit HTTP ${res.status}: ${text.slice(0, 220)}`);
  }

  return {
    submitted: true,
    gscProperty,
    sitemapUrl: targetSitemap,
    submittedAt: new Date().toISOString()
  };
}

export async function inspectPublishedUrlsInGsc({
  db,
  siteId,
  urls = null,
  limit = 10,
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  const { site, saJson, gscProperty } = getGscServiceAccount(db, sid, keyPath);
  const accessToken = await fetchGscAccessToken(saJson, fetchImpl, GSC_SCOPE_FULL);

  let targetUrls = Array.isArray(urls) ? urls.map((u) => String(u).trim()).filter(Boolean) : [];
  if (!targetUrls.length) {
    const published = listArticlesForSite(db, sid)
      .filter((a) => a.status === 'published' && /^https?:\/\//i.test(String(a.canonicalUrl || '')))
      .slice(0, Math.max(1, Math.min(20, Number(limit) || 10)))
      .map((a) => a.canonicalUrl);
    targetUrls = Array.from(new Set([`${site.websiteUrl.replace(/\/$/, '')}/articles/`, ...published]));
  }

  const endpoint = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
  const results = [];

  for (const inspectionUrl of targetUrls.slice(0, Math.max(1, Math.min(20, Number(limit) || 10)))) {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        inspectionUrl,
        siteUrl: gscProperty,
        languageCode: 'en-US'
      }),
      signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`GSC URL Inspection HTTP ${res.status}: ${text.slice(0, 220)}`);
    }
    const parsed = JSON.parse(text);
    const insp = parsed.inspectionResult || {};
    const idx = insp.indexStatusResult || {};
    const rich = insp.richResultsResult || {};

    const googleCanonical = String(idx.googleCanonical || '');
    const userCanonical = String(idx.userCanonical || '');
    const canonicalMismatch = Boolean(
      googleCanonical && userCanonical && googleCanonical.replace(/\/$/, '') !== userCanonical.replace(/\/$/, '')
    );

    const issues = [];
    for (const item of rich.detectedItems || []) {
      for (const it of item.items || []) {
        for (const iss of it.issues || []) {
          if (iss?.issueMessage) issues.push(`${item.richResultType || 'Schema'}: ${iss.issueMessage}`);
        }
      }
    }
    if (canonicalMismatch) {
      issues.push(`Canonical mismatch (Google chose ${googleCanonical})`);
    }

    results.push({
      pageUrl: inspectionUrl,
      verdict: idx.verdict || 'UNKNOWN',
      coverageState: idx.coverageState || 'No data yet',
      indexingState: idx.indexingState || '',
      googleCanonical,
      userCanonical,
      canonicalMismatch,
      lastCrawlTime: idx.lastCrawlTime || '',
      richResultsStatus: rich.verdict || 'UNKNOWN',
      issues
    });
  }

  const inspectedCount = upsertGscUrlInspections(db, sid, results);
  return {
    inspectedCount,
    results,
    analytics: getAnalyticsDashboardData(db, sid)
  };
}

export async function optimizeArticleForGscQuery({
  db,
  siteId,
  articleId,
  query,
  avgPosition = 0,
  impressions = 0,
  ctr = 0,
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  const aid = Number(articleId);
  const targetQuery = String(query || '').trim();
  if (!sid || !aid || !targetQuery) {
    const err = new Error('siteId, articleId, and target search query are required for CTR optimization.');
    err.statusCode = 400;
    throw err;
  }

  const existing = getArticleById(db, sid, aid);
  if (!existing) {
    const err = new Error(`Article ${aid} not found for site ${sid}.`);
    err.statusCode = 404;
    throw err;
  }

  const previous = {
    headline: existing.headline,
    seoTitle: existing.seoTitle,
    metaDescription: existing.metaDescription,
    intro: existing.intro,
    slug: existing.slug
  };

  const customInstructions = [
    `SEO CTR OPTIMIZATION FROM REAL GOOGLE SEARCH CONSOLE TELEMETRY:`,
    `- Target Search Query: "${targetQuery}"`,
    `- Current Performance: Average Position #${avgPosition || 'Unknown'}, ${impressions} impressions, ${ctr}% CTR.`,
    `- Keep the exact URL slug "${existing.slug}" unchanged so search equity is preserved.`,
    `- Keep ALL confirmed facts, dates, numbers, and source citations accurate without inventing any new claims.`,
    `- Sharpen headline, altHeadline, seoTitle (50-62 chars), metaDescription (135-160 chars), and the opening intro paragraph in plain, everyday U.S. English directly answering "${targetQuery}" so ordinary readers immediately see what changed and want to click.`
  ].join('\n');

  let updated = await generateDraftFromTopic({
    db,
    siteId: sid,
    topicId: existing.topicId,
    existingArticleId: aid,
    customInstructions,
    keyPath,
    fetchImpl
  });

  if (existing.slug && updated.slug !== existing.slug) {
    updated = upsertNewsArticle(db, sid, {
      ...updated,
      id: updated.id,
      slug: existing.slug,
      canonicalUrl: existing.canonicalUrl
    });
  }

  return {
    optimized: true,
    targetQuery,
    avgPosition,
    impressions,
    ctr,
    previous,
    article: updated,
    articles: listArticlesForSite(db, sid),
    overview: getNewsOverviewStats(db, sid)
  };
}
