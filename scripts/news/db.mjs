/**
 * Finmatrix News Intelligence — Built-in SQLite (node:sqlite) Database & Migrations
 * Zero external npm dependencies. Supports multi-brand/multi-site isolation via site_id.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'url';
import { encryptSecret, decryptSecret, maskSecret } from './vault.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DEFAULT_DB_PATH = path.join(ROOT_DIR, 'data', 'finmatrix-news.db');

const MIGRATIONS = [
  {
    version: 1,
    name: '001_initial_news_intelligence_schema',
    sql: `
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        brand_name TEXT NOT NULL,
        website_url TEXT NOT NULL,
        business_description TEXT DEFAULT '',
        industry_niche TEXT DEFAULT '',
        products_services TEXT DEFAULT '[]',
        ideal_customer_profile TEXT DEFAULT '',
        target_country TEXT DEFAULT 'US',
        target_audience TEXT DEFAULT '',
        preferred_language TEXT DEFAULT 'en',
        relevant_keywords TEXT DEFAULT '[]',
        excluded_topics TEXT DEFAULT '[]',
        excluded_sources TEXT DEFAULT '[]',
        internal_links TEXT DEFAULT '[]',
        publishing_preferences TEXT DEFAULT '{"adapter":"finmatrix_static","autoPublish":false,"defaultStatus":"draft","researchFrequencyHours":24}',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS news_sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK(source_type IN ('google_news_rss', 'rss_feed', 'gov_regulatory', 'company_pr', 'public_web')),
        feed_url TEXT NOT NULL,
        country TEXT DEFAULT 'US',
        language TEXT DEFAULT 'en',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_fetched_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(site_id, feed_url)
      );

      CREATE TABLE IF NOT EXISTS discovered_topics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        source_id INTEGER REFERENCES news_sources(id) ON DELETE SET NULL,
        headline TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        published_at TEXT,
        main_development TEXT DEFAULT '',
        entities_json TEXT DEFAULT '[]',
        audience_relevance TEXT DEFAULT '',
        related_keywords_json TEXT DEFAULT '[]',
        category TEXT DEFAULT 'General',
        opportunity_score REAL DEFAULT 0,
        score_rationale TEXT DEFAULT '',
        search_volume_status TEXT DEFAULT 'Unknown',
        kd_status TEXT DEFAULT 'Unknown',
        status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'approved', 'rejected', 'saved', 'drafted', 'update_suggested')),
        matched_article_id INTEGER,
        research_window TEXT DEFAULT '7d',
        content_hash TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(site_id, canonical_url)
      );

      CREATE TABLE IF NOT EXISTS news_articles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        topic_id INTEGER REFERENCES discovered_topics(id) ON DELETE SET NULL,
        headline TEXT NOT NULL,
        alt_headline TEXT DEFAULT '',
        slug TEXT NOT NULL,
        short_description TEXT DEFAULT '',
        intro TEXT DEFAULT '',
        body_html TEXT DEFAULT '',
        background_context TEXT DEFAULT '',
        why_it_matters TEXT DEFAULT '',
        audience_impact TEXT DEFAULT '',
        key_takeaways_json TEXT DEFAULT '[]',
        internal_links_json TEXT DEFAULT '[]',
        source_citations_json TEXT DEFAULT '[]',
        seo_title TEXT DEFAULT '',
        meta_description TEXT DEFAULT '',
        focus_keyword TEXT DEFAULT '',
        related_keywords_json TEXT DEFAULT '[]',
        suggested_image_prompt TEXT DEFAULT '',
        sensitivity_flag TEXT DEFAULT 'none' CHECK(sensitivity_flag IN ('none', 'financial', 'medical', 'legal', 'regulatory')),
        sensitivity_notes TEXT DEFAULT '',
        quality_checks_json TEXT DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'needs_review', 'approved', 'scheduled', 'published', 'failed')),
        canonical_url TEXT DEFAULT '',
        published_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(site_id, slug)
      );

      CREATE TABLE IF NOT EXISTS publishing_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        article_id INTEGER NOT NULL REFERENCES news_articles(id) ON DELETE CASCADE,
        target_adapter TEXT NOT NULL CHECK(target_adapter IN ('wordpress', 'finmatrix_static', 'generic_rest')),
        target_status TEXT NOT NULL DEFAULT 'draft' CHECK(target_status IN ('draft', 'publish')),
        idempotency_key TEXT NOT NULL UNIQUE,
        remote_post_id TEXT DEFAULT '',
        remote_url TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'failed', 'retrying')),
        attempts INTEGER NOT NULL DEFAULT 0,
        response_json TEXT DEFAULT '{}',
        error_message TEXT DEFAULT '',
        scheduled_for TEXT,
        executed_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        workflow_type TEXT NOT NULL CHECK(workflow_type IN ('discovery', 'generation', 'publishing')),
        trigger_mode TEXT NOT NULL DEFAULT 'manual' CHECK(trigger_mode IN ('manual', 'scheduled')),
        status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'skipped_lock')),
        items_processed INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT DEFAULT '{}',
        error_message TEXT DEFAULT '',
        started_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE TABLE IF NOT EXISTS analytics_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        article_id INTEGER REFERENCES news_articles(id) ON DELETE SET NULL,
        metric_date TEXT NOT NULL,
        page_url TEXT NOT NULL,
        country TEXT DEFAULT 'ALL',
        topic TEXT DEFAULT '',
        clicks INTEGER DEFAULT 0,
        impressions INTEGER DEFAULT 0,
        ctr REAL DEFAULT 0,
        avg_position REAL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'gsc',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS encrypted_credentials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL DEFAULT 0,
        provider TEXT NOT NULL,
        label TEXT DEFAULT '',
        ciphertext TEXT NOT NULL,
        iv TEXT NOT NULL,
        auth_tag TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(site_id, provider)
      );

      CREATE INDEX IF NOT EXISTS idx_topics_site_status ON discovered_topics(site_id, status);
      CREATE INDEX IF NOT EXISTS idx_articles_site_status ON news_articles(site_id, status);
      CREATE INDEX IF NOT EXISTS idx_jobs_site_status ON publishing_jobs(site_id, status);
      CREATE INDEX IF NOT EXISTS idx_runs_site_type ON automation_runs(site_id, workflow_type);
    `
  },
  {
    version: 2,
    name: '002_discovery_verification_columns',
    sql: `
      ALTER TABLE discovered_topics ADD COLUMN source_accessible INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE discovered_topics ADD COLUMN verification_level TEXT NOT NULL DEFAULT 'rss_snippet';
    `
  },
  {
    version: 3,
    name: '003_topic_scoring_and_dedupe_fields',
    sql: `
      ALTER TABLE discovered_topics ADD COLUMN score_breakdown_json TEXT DEFAULT '{}';
      ALTER TABLE discovered_topics ADD COLUMN duplicate_status TEXT DEFAULT 'clear';
      ALTER TABLE discovered_topics ADD COLUMN duplicate_reason TEXT DEFAULT '';
    `
  },
  {
    version: 4,
    name: '004_gsc_inspections_and_query_opportunities',
    sql: `
      CREATE TABLE IF NOT EXISTS gsc_url_inspections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        page_url TEXT NOT NULL,
        verdict TEXT DEFAULT 'UNKNOWN',
        coverage_state TEXT DEFAULT '',
        indexing_state TEXT DEFAULT '',
        google_canonical TEXT DEFAULT '',
        user_canonical TEXT DEFAULT '',
        canonical_mismatch INTEGER NOT NULL DEFAULT 0,
        last_crawl_time TEXT DEFAULT '',
        rich_results_status TEXT DEFAULT 'UNKNOWN',
        issues_json TEXT DEFAULT '[]',
        inspected_at TEXT NOT NULL,
        UNIQUE(site_id, page_url)
      );

      CREATE TABLE IF NOT EXISTS gsc_query_opportunities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        article_id INTEGER REFERENCES news_articles(id) ON DELETE SET NULL,
        metric_date TEXT NOT NULL,
        page_url TEXT NOT NULL,
        query TEXT NOT NULL,
        clicks INTEGER DEFAULT 0,
        impressions INTEGER DEFAULT 0,
        ctr REAL DEFAULT 0,
        avg_position REAL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(site_id, metric_date, page_url, query)
      );
    `
  },
  {
    version: 5,
    name: '005_trend_opportunities',
    sql: `
      CREATE TABLE IF NOT EXISTS trend_opportunities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        signal_source TEXT NOT NULL,
        topic_query TEXT NOT NULL,
        headline TEXT NOT NULL,
        approx_traffic TEXT DEFAULT '',
        spike_count INTEGER DEFAULT 1,
        category TEXT DEFAULT 'Personal Finance',
        source_name TEXT DEFAULT '',
        source_url TEXT DEFAULT '',
        published_at TEXT DEFAULT '',
        autocomplete_queries_json TEXT DEFAULT '[]',
        opportunity_score INTEGER DEFAULT 0,
        roi_reason TEXT DEFAULT '',
        tool_recommended INTEGER NOT NULL DEFAULT 0,
        existing_tool_url TEXT DEFAULT '',
        suggested_tool_json TEXT DEFAULT '{}',
        suggested_article_json TEXT DEFAULT '{}',
        linked_article_id INTEGER REFERENCES news_articles(id) ON DELETE SET NULL,
        built_tool_id TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'new',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(site_id, topic_query)
      );
      CREATE INDEX IF NOT EXISTS idx_trends_site_score ON trend_opportunities(site_id, opportunity_score DESC);
    `
  }
];

function safeJsonParse(raw, fallback) {
  try { return JSON.parse(raw); } catch { return fallback; }
}

function loadFinmatrixSeed() {
  let siteCfg = {};
  let calcs = [];
  try {
    siteCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'site.json'), 'utf8'));
  } catch {}
  try {
    calcs = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'calculators.json'), 'utf8'));
  } catch {}

  const internalLinks = calcs.slice(0, 12).map((c) => ({
    label: c.shortName || c.name,
    url: `${siteCfg.domain || 'https://finmatrix.cloud'}${c.url}`
  }));

  return {
    slug: 'finmatrix',
    brandName: siteCfg.name || 'Finmatrix',
    websiteUrl: siteCfg.domain || 'https://finmatrix.cloud',
    businessDescription: siteCfg.description || 'Free, privacy-first personal finance calculators for US paycheck take-home pay, debt payoff, mortgage amortization, and retirement planning.',
    industryNiche: 'US Personal Finance, Tax Planning, Mortgages, Debt Payoff & Retirement',
    productsServices: calcs.map((c) => c.shortName || c.name).slice(0, 10),
    idealCustomerProfile: 'Everyday U.S. citizens, working individuals and families, renters, homebuyers, 401(k)/IRA savers, and common households paying down credit card or student loan debt.',
    targetCountry: 'US',
    targetAudience: 'Everyday U.S. residents seeking plain-English, non-technical personal finance help for real household decisions',
    preferredLanguage: 'en',
    relevantKeywords: ['401k limits', 'roth ira rules', 'mortgage rates', 'federal reserve rate decision', 'credit card apr', 'high yield savings apy', 'irs tax brackets', 'debt payoff'],
    excludedTopics: ['crypto meme coins', 'penny stock pumps', 'sports betting', 'celebrity gossip'],
    excludedSources: ['myusfinance.com', 'nerdwallet.com', 'bankrate.com', 'investopedia.com'],
    internalLinks,
    publishingPreferences: {
      adapter: 'finmatrix_static',
      autoPublish: false,
      defaultStatus: 'draft',
      researchFrequencyHours: 24,
      defaultWindow: '7d'
    }
  };
}

export function openNewsDatabase(dbPath = DEFAULT_DB_PATH) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  // Run migrations idempotently
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);`);
  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const appliedSet = new Set(appliedRows.map((r) => r.version));

  for (const mig of MIGRATIONS) {
    if (!appliedSet.has(mig.version)) {
      db.exec(mig.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        mig.version,
        mig.name,
        new Date().toISOString()
      );
    }
  }

  // Seed default Finmatrix site profile once
  const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM sites').get().cnt;
  if (existingCount === 0) {
    const seed = loadFinmatrixSeed();
    const now = new Date().toISOString();
    const info = db.prepare(`
      INSERT INTO sites (
        slug, brand_name, website_url, business_description, industry_niche,
        products_services, ideal_customer_profile, target_country, target_audience,
        preferred_language, relevant_keywords, excluded_topics, excluded_sources,
        internal_links, publishing_preferences, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      seed.slug,
      seed.brandName,
      seed.websiteUrl,
      seed.businessDescription,
      seed.industryNiche,
      JSON.stringify(seed.productsServices),
      seed.idealCustomerProfile,
      seed.targetCountry,
      seed.targetAudience,
      seed.preferredLanguage,
      JSON.stringify(seed.relevantKeywords),
      JSON.stringify(seed.excludedTopics),
      JSON.stringify(seed.excludedSources),
      JSON.stringify(seed.internalLinks),
      JSON.stringify(seed.publishingPreferences),
      now,
      now
    );

    const finSiteId = Number(info.lastInsertRowid);
    const defaultSources = [
      ['Google News: US Personal Finance & IRS', 'google_news_rss', 'https://news.google.com/rss/search?q=IRS+OR+401k+OR+mortgage+rates+OR+credit+card+APR&hl=en-US&gl=US&ceid=US:en'],
      ['Federal Reserve Press Releases', 'gov_regulatory', 'https://www.federalreserve.gov/feeds/press_all.xml'],
      ['CFPB Consumer Finance Newsroom', 'gov_regulatory', 'https://www.consumerfinance.gov/about-us/newsroom/feed/']
    ];
    const insertSrc = db.prepare(`
      INSERT INTO news_sources (site_id, name, source_type, feed_url, country, language, enabled, created_at)
      VALUES (?, ?, ?, ?, 'US', 'en', 1, ?)
    `);
    for (const [name, sType, url] of defaultSources) {
      insertSrc.run(finSiteId, name, sType, url, now);
    }
  }

  return db;
}

export function serializeSiteRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    brandName: row.brand_name,
    websiteUrl: row.website_url,
    businessDescription: row.business_description,
    industryNiche: row.industry_niche,
    productsServices: safeJsonParse(row.products_services, []),
    idealCustomerProfile: row.ideal_customer_profile,
    targetCountry: row.target_country,
    targetAudience: row.target_audience,
    preferredLanguage: row.preferred_language,
    relevantKeywords: safeJsonParse(row.relevant_keywords, []),
    excludedTopics: safeJsonParse(row.excluded_topics, []),
    excludedSources: safeJsonParse(row.excluded_sources, []),
    internalLinks: safeJsonParse(row.internal_links, []),
    publishingPreferences: safeJsonParse(row.publishing_preferences, {
      adapter: 'finmatrix_static',
      autoPublish: false,
      defaultStatus: 'draft',
      researchFrequencyHours: 24
    }),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function listSites(db) {
  return db.prepare('SELECT * FROM sites ORDER BY id ASC').all().map(serializeSiteRow);
}

export function getSiteById(db, siteId) {
  const row = db.prepare('SELECT * FROM sites WHERE id = ?').get(Number(siteId));
  return serializeSiteRow(row);
}

export function upsertSite(db, payload) {
  const now = new Date().toISOString();
  const brandName = String(payload.brandName || '').trim();
  const websiteUrl = String(payload.websiteUrl || '').trim();
  if (!brandName || !websiteUrl) {
    throw new Error('Brand name and website URL are required.');
  }

  const rawSlug = payload.slug || brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const safeArray = (v) => Array.isArray(v)
    ? v.map((x) => String(x).trim()).filter(Boolean)
    : String(v || '').split(/[\n,]/).map((x) => x.trim()).filter(Boolean);

  const prefs = {
    adapter: payload.publishingPreferences?.adapter || 'wordpress',
    autoPublish: false, // Automatic public publishing remains disabled by default until explicitly enabled
    defaultStatus: payload.publishingPreferences?.defaultStatus || 'draft',
    researchFrequencyHours: Number(payload.publishingPreferences?.researchFrequencyHours) || 24,
    defaultWindow: payload.publishingPreferences?.defaultWindow || '7d',
    ...(payload.publishingPreferences || {})
  };
  if (payload.publishingPreferences?.autoPublish !== true) {
    prefs.autoPublish = false;
  }

  if (payload.id) {
    db.prepare(`
      UPDATE sites SET
        brand_name = ?, website_url = ?, business_description = ?, industry_niche = ?,
        products_services = ?, ideal_customer_profile = ?, target_country = ?,
        target_audience = ?, preferred_language = ?, relevant_keywords = ?,
        excluded_topics = ?, excluded_sources = ?, internal_links = ?,
        publishing_preferences = ?, updated_at = ?
      WHERE id = ?
    `).run(
      brandName,
      websiteUrl,
      String(payload.businessDescription || ''),
      String(payload.industryNiche || ''),
      JSON.stringify(safeArray(payload.productsServices)),
      String(payload.idealCustomerProfile || ''),
      String(payload.targetCountry || 'US'),
      String(payload.targetAudience || ''),
      String(payload.preferredLanguage || 'en'),
      JSON.stringify(safeArray(payload.relevantKeywords)),
      JSON.stringify(safeArray(payload.excludedTopics)),
      JSON.stringify(safeArray(payload.excludedSources)),
      JSON.stringify(Array.isArray(payload.internalLinks) ? payload.internalLinks : []),
      JSON.stringify(prefs),
      now,
      Number(payload.id)
    );
    return getSiteById(db, Number(payload.id));
  }

  // Ensure unique slug on insert
  let slug = rawSlug || `site-${Date.now()}`;
  const slugConflict = db.prepare('SELECT id FROM sites WHERE slug = ?').get(slug);
  if (slugConflict) slug = `${slug}-${Date.now().toString().slice(-4)}`;

  const info = db.prepare(`
    INSERT INTO sites (
      slug, brand_name, website_url, business_description, industry_niche,
      products_services, ideal_customer_profile, target_country, target_audience,
      preferred_language, relevant_keywords, excluded_topics, excluded_sources,
      internal_links, publishing_preferences, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    slug,
    brandName,
    websiteUrl,
    String(payload.businessDescription || ''),
    String(payload.industryNiche || ''),
    JSON.stringify(safeArray(payload.productsServices)),
    String(payload.idealCustomerProfile || ''),
    String(payload.targetCountry || 'US'),
    String(payload.targetAudience || ''),
    String(payload.preferredLanguage || 'en'),
    JSON.stringify(safeArray(payload.relevantKeywords)),
    JSON.stringify(safeArray(payload.excludedTopics)),
    JSON.stringify(safeArray(payload.excludedSources)),
    JSON.stringify(Array.isArray(payload.internalLinks) ? payload.internalLinks : []),
    JSON.stringify(prefs),
    now,
    now
  );
  return getSiteById(db, Number(info.lastInsertRowid));
}

export function deleteSite(db, siteId) {
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM sites').get().cnt;
  if (count <= 1) {
    throw new Error('Cannot delete the last remaining website profile.');
  }
  db.prepare('DELETE FROM encrypted_credentials WHERE site_id = ?').run(Number(siteId));
  db.prepare('DELETE FROM sites WHERE id = ?').run(Number(siteId));
}

export function listSourcesForSite(db, siteId) {
  return db.prepare('SELECT * FROM news_sources WHERE site_id = ? ORDER BY id ASC').all(Number(siteId)).map((r) => ({
    id: r.id,
    siteId: r.site_id,
    name: r.name,
    sourceType: r.source_type,
    feedUrl: r.feed_url,
    country: r.country,
    language: r.language,
    enabled: Boolean(r.enabled),
    lastFetchedAt: r.last_fetched_at,
    lastError: r.last_error,
    createdAt: r.created_at
  }));
}

export function addSourceForSite(db, siteId, payload) {
  const name = String(payload.name || '').trim();
  const feedUrl = String(payload.feedUrl || '').trim();
  const sourceType = String(payload.sourceType || 'google_news_rss').trim();
  if (!name || !feedUrl) throw new Error('Source name and Feed URL are required.');
  const now = new Date().toISOString();
  const info = db.prepare(`
    INSERT INTO news_sources (site_id, name, source_type, feed_url, country, language, enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(Number(siteId), name, sourceType, feedUrl, String(payload.country || 'US'), String(payload.language || 'en'), now);
  return Number(info.lastInsertRowid);
}

export function deleteSourceForSite(db, siteId, sourceId) {
  db.prepare('DELETE FROM news_sources WHERE id = ? AND site_id = ?').run(Number(sourceId), Number(siteId));
}

export function saveEncryptedCredential(db, { siteId = 0, provider, label = '', secretValue, keyPath }) {
  const prov = String(provider || '').trim();
  if (!prov) throw new Error('Credential provider is required.');
  const enc = encryptSecret(secretValue, keyPath);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO encrypted_credentials (site_id, provider, label, ciphertext, iv, auth_tag, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(site_id, provider) DO UPDATE SET
      label = excluded.label,
      ciphertext = excluded.ciphertext,
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      updated_at = excluded.updated_at
  `).run(Number(siteId || 0), prov, String(label || prov), enc.ciphertext, enc.iv, enc.authTag, now, now);
}

export function getDecryptedCredential(db, { siteId = 0, provider, keyPath }) {
  const row = db.prepare('SELECT * FROM encrypted_credentials WHERE site_id = ? AND provider = ?').get(Number(siteId || 0), String(provider));
  if (!row) return null;
  return decryptSecret(row, keyPath);
}

export function getCredentialStatusList(db, siteId = 0, keyPath) {
  const rows = db.prepare('SELECT * FROM encrypted_credentials WHERE site_id IN (0, ?) ORDER BY site_id ASC, provider ASC').all(Number(siteId || 0));
  return rows.map((r) => {
    let masked = '••••';
    try {
      masked = maskSecret(decryptSecret(r, keyPath));
    } catch {
      masked = '⚠️ Key Error';
    }
    return {
      id: r.id,
      siteId: r.site_id,
      provider: r.provider,
      label: r.label,
      maskedPreview: masked,
      updatedAt: r.updated_at
    };
  });
}

export function deleteEncryptedCredential(db, { siteId = 0, provider }) {
  db.prepare('DELETE FROM encrypted_credentials WHERE site_id = ? AND provider = ?').run(Number(siteId || 0), String(provider));
}

export function getNewsOverviewStats(db, siteId) {
  const sid = Number(siteId);
  const topicsDiscovered = db.prepare('SELECT COUNT(*) AS cnt FROM discovered_topics WHERE site_id = ?').get(sid).cnt;
  const topicsApproved = db.prepare("SELECT COUNT(*) AS cnt FROM discovered_topics WHERE site_id = ? AND status IN ('approved','drafted')").get(sid).cnt;
  const articlesGenerated = db.prepare('SELECT COUNT(*) AS cnt FROM news_articles WHERE site_id = ?').get(sid).cnt;
  const articlesAwaitingReview = db.prepare("SELECT COUNT(*) AS cnt FROM news_articles WHERE site_id = ? AND status IN ('draft','needs_review')").get(sid).cnt;
  const articlesPublished = db.prepare("SELECT COUNT(*) AS cnt FROM news_articles WHERE site_id = ? AND status = 'published'").get(sid).cnt;
  const recentRuns = db.prepare('SELECT * FROM automation_runs WHERE site_id = ? ORDER BY id DESC LIMIT 10').all(sid);
  const schemaVersion = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v || 0;

  return {
    schemaVersion,
    topicsDiscovered,
    topicsApproved,
    articlesGenerated,
    articlesAwaitingReview,
    articlesPublished,
    recentRuns: recentRuns.map((r) => ({
      id: r.id,
      siteId: r.site_id,
      workflowType: r.workflow_type,
      triggerMode: r.trigger_mode,
      status: r.status,
      itemsProcessed: r.items_processed,
      summary: safeJsonParse(r.summary_json, {}),
      errorMessage: r.error_message,
      startedAt: r.started_at,
      finishedAt: r.finished_at
    }))
  };
}

export function serializeTopicRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    siteId: row.site_id,
    sourceId: row.source_id,
    headline: row.headline,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    canonicalUrl: row.canonical_url,
    publishedAt: row.published_at,
    mainDevelopment: row.main_development,
    entities: safeJsonParse(row.entities_json, []),
    audienceRelevance: row.audience_relevance,
    relatedKeywords: safeJsonParse(row.related_keywords_json, []),
    category: row.category,
    opportunityScore: row.opportunity_score,
    scoreRationale: row.score_rationale,
    searchVolumeStatus: row.search_volume_status || 'Unknown',
    kdStatus: row.kd_status || 'Unknown',
    status: row.status,
    matchedArticleId: row.matched_article_id,
    researchWindow: row.research_window,
    contentHash: row.content_hash,
    sourceAccessible: Boolean(row.source_accessible),
    verificationLevel: row.verification_level || 'rss_snippet',
    scoreBreakdown: safeJsonParse(row.score_breakdown_json, {}),
    duplicateStatus: row.duplicate_status || 'clear',
    duplicateReason: row.duplicate_reason || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function listTopicsForSite(db, siteId, { status = '', category = '', window = '', search = '', limit = 150 } = {}) {
  const clauses = ['site_id = ?'];
  const params = [Number(siteId)];

  if (status && status !== 'all') {
    clauses.push('status = ?');
    params.push(String(status));
  }
  if (category && category !== 'all') {
    clauses.push('category = ?');
    params.push(String(category));
  }
  if (window && window !== 'all') {
    clauses.push('research_window = ?');
    params.push(String(window));
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    clauses.push('(headline LIKE ? OR main_development LIKE ? OR source_name LIKE ? OR related_keywords_json LIKE ?)');
    params.push(q, q, q, q);
  }

  params.push(Math.max(1, Math.min(500, Number(limit) || 150)));
  const sql = `
    SELECT * FROM discovered_topics
    WHERE ${clauses.join(' AND ')}
    ORDER BY opportunity_score DESC, COALESCE(published_at, created_at) DESC, id DESC
    LIMIT ?
  `;
  return db.prepare(sql).all(...params).map(serializeTopicRow);
}

export function upsertDiscoveredTopic(db, topic) {
  const now = new Date().toISOString();
  const siteId = Number(topic.siteId);
  const canonicalUrl = String(topic.canonicalUrl || topic.sourceUrl || '').trim();
  if (!siteId || !topic.headline || !canonicalUrl) {
    throw new Error('siteId, headline, and canonicalUrl are required for discovered topic.');
  }

  const existing = db.prepare('SELECT id FROM discovered_topics WHERE site_id = ? AND canonical_url = ?').get(siteId, canonicalUrl);

  if (existing) {
    db.prepare(`
      UPDATE discovered_topics SET
        headline = ?,
        source_name = ?,
        source_url = ?,
        published_at = COALESCE(?, published_at),
        main_development = CASE WHEN length(?) > length(main_development) THEN ? ELSE main_development END,
        entities_json = ?,
        audience_relevance = ?,
        related_keywords_json = ?,
        category = ?,
        research_window = ?,
        content_hash = ?,
        source_accessible = ?,
        verification_level = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      topic.headline,
      topic.sourceName,
      topic.sourceUrl,
      topic.publishedAt || null,
      topic.mainDevelopment || '',
      topic.mainDevelopment || '',
      JSON.stringify(topic.entities || []),
      topic.audienceRelevance || '',
      JSON.stringify(topic.relatedKeywords || []),
      topic.category || 'General',
      topic.researchWindow || '7d',
      topic.contentHash || '',
      topic.sourceAccessible === false ? 0 : 1,
      topic.verificationLevel || 'rss_snippet',
      now,
      existing.id
    );
    return { inserted: false, id: existing.id };
  }

  const info = db.prepare(`
    INSERT INTO discovered_topics (
      site_id, source_id, headline, source_name, source_url, canonical_url,
      published_at, main_development, entities_json, audience_relevance,
      related_keywords_json, category, opportunity_score, score_rationale,
      search_volume_status, kd_status, status, research_window, content_hash,
      source_accessible, verification_level, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', 'Unknown', 'Unknown', 'new', ?, ?, ?, ?, ?, ?)
  `).run(
    siteId,
    topic.sourceId ? Number(topic.sourceId) : null,
    topic.headline,
    topic.sourceName || 'Public Source',
    topic.sourceUrl || canonicalUrl,
    canonicalUrl,
    topic.publishedAt || null,
    topic.mainDevelopment || '',
    JSON.stringify(topic.entities || []),
    topic.audienceRelevance || '',
    JSON.stringify(topic.relatedKeywords || []),
    topic.category || 'General',
    topic.researchWindow || '7d',
    topic.contentHash || '',
    topic.sourceAccessible === false ? 0 : 1,
    topic.verificationLevel || 'rss_snippet',
    now,
    now
  );
  return { inserted: true, id: Number(info.lastInsertRowid) };
}

export function updateTopicStatus(db, siteId, topicId, status) {
  const allowed = new Set(['new', 'approved', 'rejected', 'saved', 'drafted', 'update_suggested']);
  if (!allowed.has(status)) {
    throw new Error(`Invalid topic status: ${status}`);
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE discovered_topics SET status = ?, updated_at = ? WHERE id = ? AND site_id = ?')
    .run(status, now, Number(topicId), Number(siteId));
  const row = db.prepare('SELECT * FROM discovered_topics WHERE id = ? AND site_id = ?').get(Number(topicId), Number(siteId));
  return serializeTopicRow(row);
}

export function updateSourceFetchStatus(db, sourceId, { lastFetchedAt, lastError = '' }) {
  db.prepare('UPDATE news_sources SET last_fetched_at = ?, last_error = ? WHERE id = ?')
    .run(lastFetchedAt || new Date().toISOString(), String(lastError || ''), Number(sourceId));
}

export function recordAutomationRunStart(db, siteId, workflowType, triggerMode = 'manual') {
  const now = new Date().toISOString();
  const info = db.prepare(`
    INSERT INTO automation_runs (site_id, workflow_type, trigger_mode, status, items_processed, summary_json, error_message, started_at)
    VALUES (?, ?, ?, 'running', 0, '{}', '', ?)
  `).run(Number(siteId), workflowType, triggerMode, now);
  return Number(info.lastInsertRowid);
}

export function recordAutomationRunFinish(db, runId, { status = 'completed', itemsProcessed = 0, summary = {}, errorMessage = '' }) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE automation_runs
    SET status = ?, items_processed = ?, summary_json = ?, error_message = ?, finished_at = ?
    WHERE id = ?
  `).run(status, Number(itemsProcessed) || 0, JSON.stringify(summary || {}), String(errorMessage || ''), now, Number(runId));
}

export function serializeArticleRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    siteId: r.site_id,
    topicId: r.topic_id,
    headline: r.headline,
    altHeadline: r.alt_headline,
    slug: r.slug,
    shortDescription: r.short_description,
    intro: r.intro,
    bodyHtml: r.body_html,
    backgroundContext: r.background_context,
    whyItMatters: r.why_it_matters,
    audienceImpact: r.audience_impact,
    keyTakeaways: safeJsonParse(r.key_takeaways_json, []),
    internalLinks: safeJsonParse(r.internal_links_json, []),
    sourceCitations: safeJsonParse(r.source_citations_json, []),
    seoTitle: r.seo_title,
    metaDescription: r.meta_description,
    focusKeyword: r.focus_keyword,
    relatedKeywords: safeJsonParse(r.related_keywords_json, []),
    suggestedImagePrompt: r.suggested_image_prompt,
    sensitivityFlag: r.sensitivity_flag || 'none',
    sensitivityNotes: r.sensitivity_notes || '',
    qualityChecks: safeJsonParse(r.quality_checks_json, {}),
    status: r.status,
    canonicalUrl: r.canonical_url || '',
    publishedAt: r.published_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

export function listArticlesForSite(db, siteId) {
  return db.prepare('SELECT * FROM news_articles WHERE site_id = ? ORDER BY id DESC').all(Number(siteId)).map(serializeArticleRow);
}

export function getArticleById(db, siteId, articleId) {
  const row = db.prepare('SELECT * FROM news_articles WHERE id = ? AND site_id = ?').get(Number(articleId), Number(siteId));
  return serializeArticleRow(row);
}

export function getTopicById(db, siteId, topicId) {
  const row = db.prepare('SELECT * FROM discovered_topics WHERE id = ? AND site_id = ?').get(Number(topicId), Number(siteId));
  return serializeTopicRow(row);
}

export function linkTopicToArticle(db, siteId, topicId, articleId) {
  if (!topicId) return;
  const now = new Date().toISOString();
  db.prepare("UPDATE discovered_topics SET status = 'drafted', matched_article_id = ?, updated_at = ? WHERE id = ? AND site_id = ?")
    .run(Number(articleId), now, Number(topicId), Number(siteId));
}

export function updateArticleQualityAndStatus(db, siteId, articleId, { qualityChecks = null, status = null } = {}) {
  const sid = Number(siteId);
  const aid = Number(articleId);
  const existing = getArticleById(db, sid, aid);
  if (!existing) throw new Error(`Article ${aid} not found for site ${sid}.`);

  const now = new Date().toISOString();
  const sets = ['updated_at = ?'];
  const params = [now];

  if (qualityChecks !== null) {
    sets.push('quality_checks_json = ?');
    params.push(JSON.stringify(qualityChecks));
  }
  if (status) {
    const allowed = new Set(['draft', 'needs_review', 'approved', 'scheduled', 'published', 'failed']);
    if (!allowed.has(status)) throw new Error(`Invalid editorial transition status: ${status}`);
    sets.push('status = ?');
    params.push(status);
  }
  params.push(aid, sid);
  db.prepare(`UPDATE news_articles SET ${sets.join(', ')} WHERE id = ? AND site_id = ?`).run(...params);
  return getArticleById(db, sid, aid);
}

export function serializePublishingJob(r) {
  if (!r) return null;
  return {
    id: r.id,
    siteId: r.site_id,
    articleId: r.article_id,
    targetAdapter: r.target_adapter,
    targetStatus: r.target_status,
    idempotencyKey: r.idempotency_key,
    remotePostId: r.remote_post_id || '',
    remoteUrl: r.remote_url || '',
    status: r.status,
    attempts: r.attempts,
    response: safeJsonParse(r.response_json, {}),
    errorMessage: r.error_message || '',
    scheduledFor: r.scheduled_for || null,
    executedAt: r.executed_at || null,
    createdAt: r.created_at
  };
}

export function listPublishingJobsForSite(db, siteId, limit = 100) {
  const rows = db.prepare(`
    SELECT pj.*, na.headline AS article_headline, na.slug AS article_slug, na.status AS article_status
    FROM publishing_jobs pj
    JOIN news_articles na ON na.id = pj.article_id
    WHERE pj.site_id = ?
    ORDER BY pj.id DESC
    LIMIT ?
  `).all(Number(siteId), Math.max(1, Math.min(300, Number(limit) || 100)));

  return rows.map((r) => ({
    ...serializePublishingJob(r),
    articleHeadline: r.article_headline,
    articleSlug: r.article_slug,
    articleStatus: r.article_status
  }));
}

export function getOrCreatePublishingJob(db, { siteId, articleId, targetAdapter, targetStatus = 'draft', scheduledFor = null }) {
  const sid = Number(siteId);
  const aid = Number(articleId);
  const adapter = String(targetAdapter || 'finmatrix_static');
  const idempotencyKey = crypto
    .createHash('sha256')
    .update(`${sid}:${aid}:${adapter}`)
    .digest('hex')
    .slice(0, 32);

  const existing = db.prepare('SELECT * FROM publishing_jobs WHERE idempotency_key = ?').get(idempotencyKey);
  if (existing) {
    if (scheduledFor !== null || targetStatus !== existing.target_status) {
      db.prepare('UPDATE publishing_jobs SET target_status = ?, scheduled_for = COALESCE(?, scheduled_for) WHERE id = ?')
        .run(targetStatus, scheduledFor, existing.id);
      return serializePublishingJob(db.prepare('SELECT * FROM publishing_jobs WHERE id = ?').get(existing.id));
    }
    return serializePublishingJob(existing);
  }

  const now = new Date().toISOString();
  const info = db.prepare(`
    INSERT INTO publishing_jobs (
      site_id, article_id, target_adapter, target_status, idempotency_key,
      status, attempts, scheduled_for, created_at
    ) VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)
  `).run(sid, aid, adapter, targetStatus, idempotencyKey, scheduledFor || null, now);

  return serializePublishingJob(db.prepare('SELECT * FROM publishing_jobs WHERE id = ?').get(Number(info.lastInsertRowid)));
}

export function updatePublishingJobResult(db, jobId, {
  status,
  targetStatus = null,
  remotePostId = '',
  remoteUrl = '',
  response = {},
  errorMessage = ''
}) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE publishing_jobs
    SET status = ?,
        target_status = COALESCE(?, target_status),
        remote_post_id = CASE WHEN ? != '' THEN ? ELSE remote_post_id END,
        remote_url = CASE WHEN ? != '' THEN ? ELSE remote_url END,
        attempts = attempts + 1,
        response_json = ?,
        error_message = ?,
        executed_at = ?
    WHERE id = ?
  `).run(
    status,
    targetStatus,
    String(remotePostId || ''),
    String(remotePostId || ''),
    String(remoteUrl || ''),
    String(remoteUrl || ''),
    JSON.stringify(response || {}),
    String(errorMessage || ''),
    now,
    Number(jobId)
  );
  return serializePublishingJob(db.prepare('SELECT * FROM publishing_jobs WHERE id = ?').get(Number(jobId)));
}

export function markArticlePublishOutcome(db, siteId, articleId, { articleStatus, canonicalUrl = '', publishedAt = null }) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE news_articles
    SET status = ?,
        canonical_url = CASE WHEN ? != '' THEN ? ELSE canonical_url END,
        published_at = COALESCE(?, published_at),
        updated_at = ?
    WHERE id = ? AND site_id = ?
  `).run(
    articleStatus,
    String(canonicalUrl || ''),
    String(canonicalUrl || ''),
    publishedAt || null,
    now,
    Number(articleId),
    Number(siteId)
  );
  return getArticleById(db, siteId, articleId);
}

export function upsertNewsArticle(db, siteId, payload) {
  const sid = Number(siteId);
  const now = new Date().toISOString();
  const headline = String(payload.headline || '').trim();
  const rawSlug = String(payload.slug || headline)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `article-${Date.now()}`;

  if (!sid || !headline) {
    throw new Error('siteId and headline are required for news article.');
  }

  const sensitivityAllowed = new Set(['none', 'financial', 'medical', 'legal', 'regulatory']);
  const sensitivityFlag = sensitivityAllowed.has(payload.sensitivityFlag) ? payload.sensitivityFlag : 'none';
  const statusAllowed = new Set(['draft', 'needs_review', 'approved', 'scheduled', 'published', 'failed']);
  const defaultStatus = sensitivityFlag !== 'none' ? 'needs_review' : 'draft';
  const status = statusAllowed.has(payload.status) ? payload.status : defaultStatus;

  if (payload.id) {
    const existing = getArticleById(db, sid, payload.id);
    if (!existing) throw new Error(`Article ${payload.id} not found for site ${sid}.`);
    // Ensure slug does not collide with another row
    let slug = rawSlug;
    const conflict = db.prepare('SELECT id FROM news_articles WHERE site_id = ? AND slug = ? AND id != ?').get(sid, slug, existing.id);
    if (conflict) slug = `${slug}-${existing.id}`;

    db.prepare(`
      UPDATE news_articles SET
        headline = ?, alt_headline = ?, slug = ?, short_description = ?, intro = ?,
        body_html = ?, background_context = ?, why_it_matters = ?, audience_impact = ?,
        key_takeaways_json = ?, internal_links_json = ?, source_citations_json = ?,
        seo_title = ?, meta_description = ?, focus_keyword = ?, related_keywords_json = ?,
        suggested_image_prompt = ?, sensitivity_flag = ?, sensitivity_notes = ?,
        quality_checks_json = ?, status = ?, canonical_url = ?, updated_at = ?
      WHERE id = ? AND site_id = ?
    `).run(
      headline,
      String(payload.altHeadline || ''),
      slug,
      String(payload.shortDescription || ''),
      String(payload.intro || ''),
      String(payload.bodyHtml || ''),
      String(payload.backgroundContext || ''),
      String(payload.whyItMatters || ''),
      String(payload.audienceImpact || ''),
      JSON.stringify(Array.isArray(payload.keyTakeaways) ? payload.keyTakeaways : []),
      JSON.stringify(Array.isArray(payload.internalLinks) ? payload.internalLinks : []),
      JSON.stringify(Array.isArray(payload.sourceCitations) ? payload.sourceCitations : existing.sourceCitations),
      String(payload.seoTitle || ''),
      String(payload.metaDescription || ''),
      String(payload.focusKeyword || ''),
      JSON.stringify(Array.isArray(payload.relatedKeywords) ? payload.relatedKeywords : []),
      String(payload.suggestedImagePrompt || ''),
      sensitivityFlag,
      String(payload.sensitivityNotes || ''),
      JSON.stringify(payload.qualityChecks || existing.qualityChecks || {}),
      status,
      String(payload.canonicalUrl || existing.canonicalUrl || ''),
      now,
      existing.id,
      sid
    );
    return getArticleById(db, sid, existing.id);
  }

  let slug = rawSlug;
  const conflict = db.prepare('SELECT id FROM news_articles WHERE site_id = ? AND slug = ?').get(sid, slug);
  if (conflict) slug = `${slug}-${Date.now().toString().slice(-4)}`;

  const info = db.prepare(`
    INSERT INTO news_articles (
      site_id, topic_id, headline, alt_headline, slug, short_description, intro,
      body_html, background_context, why_it_matters, audience_impact,
      key_takeaways_json, internal_links_json, source_citations_json,
      seo_title, meta_description, focus_keyword, related_keywords_json,
      suggested_image_prompt, sensitivity_flag, sensitivity_notes,
      quality_checks_json, status, canonical_url, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sid,
    payload.topicId ? Number(payload.topicId) : null,
    headline,
    String(payload.altHeadline || ''),
    slug,
    String(payload.shortDescription || ''),
    String(payload.intro || ''),
    String(payload.bodyHtml || ''),
    String(payload.backgroundContext || ''),
    String(payload.whyItMatters || ''),
    String(payload.audienceImpact || ''),
    JSON.stringify(Array.isArray(payload.keyTakeaways) ? payload.keyTakeaways : []),
    JSON.stringify(Array.isArray(payload.internalLinks) ? payload.internalLinks : []),
    JSON.stringify(Array.isArray(payload.sourceCitations) ? payload.sourceCitations : []),
    String(payload.seoTitle || ''),
    String(payload.metaDescription || ''),
    String(payload.focusKeyword || ''),
    JSON.stringify(Array.isArray(payload.relatedKeywords) ? payload.relatedKeywords : []),
    String(payload.suggestedImagePrompt || ''),
    sensitivityFlag,
    String(payload.sensitivityNotes || ''),
    JSON.stringify(payload.qualityChecks || {}),
    status,
    String(payload.canonicalUrl || ''),
    now,
    now
  );
  return getArticleById(db, sid, Number(info.lastInsertRowid));
}

export function updateTopicEvaluation(db, siteId, topicId, {
  opportunityScore,
  scoreRationale,
  scoreBreakdown,
  duplicateStatus,
  duplicateReason,
  matchedArticleId = null,
  status = null
}) {
  const now = new Date().toISOString();
  const sets = [
    'opportunity_score = ?',
    'score_rationale = ?',
    'score_breakdown_json = ?',
    'duplicate_status = ?',
    'duplicate_reason = ?',
    'matched_article_id = ?',
    'search_volume_status = ?',
    'kd_status = ?',
    'updated_at = ?'
  ];
  const params = [
    Number(opportunityScore) || 0,
    String(scoreRationale || ''),
    JSON.stringify(scoreBreakdown || {}),
    String(duplicateStatus || 'clear'),
    String(duplicateReason || ''),
    matchedArticleId ? Number(matchedArticleId) : null,
    'Unknown',
    'Unknown',
    now
  ];
  if (status) {
    sets.push('status = ?');
    params.push(String(status));
  }
  params.push(Number(topicId), Number(siteId));
  db.prepare(`UPDATE discovered_topics SET ${sets.join(', ')} WHERE id = ? AND site_id = ?`).run(...params);
  const row = db.prepare('SELECT * FROM discovered_topics WHERE id = ? AND site_id = ?').get(Number(topicId), Number(siteId));
  return serializeTopicRow(row);
}

export function upsertAnalyticsSnapshots(db, siteId, snapshots = []) {
  const sid = Number(siteId);
  const now = new Date().toISOString();
  const delStmt = db.prepare('DELETE FROM analytics_snapshots WHERE site_id = ? AND metric_date = ? AND page_url = ? AND country = ?');
  const insStmt = db.prepare(`
    INSERT INTO analytics_snapshots (
      site_id, article_id, metric_date, page_url, country, topic,
      clicks, impressions, ctr, avg_position, source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let count = 0;
  for (const s of snapshots) {
    const mDate = String(s.metricDate || now.slice(0, 10));
    const pageUrl = String(s.pageUrl || '');
    const country = String(s.country || 'ALL');
    delStmt.run(sid, mDate, pageUrl, country);
    insStmt.run(
      sid,
      s.articleId ? Number(s.articleId) : null,
      mDate,
      pageUrl,
      country,
      String(s.topic || ''),
      Number(s.clicks) || 0,
      Number(s.impressions) || 0,
      Number(s.ctr) || 0,
      Number(s.avgPosition) || 0,
      String(s.source || 'gsc'),
      now
    );
    count += 1;
  }
  return count;
}

export function upsertGscUrlInspections(db, siteId, inspections = []) {
  const sid = Number(siteId);
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO gsc_url_inspections (
      site_id, page_url, verdict, coverage_state, indexing_state,
      google_canonical, user_canonical, canonical_mismatch, last_crawl_time,
      rich_results_status, issues_json, inspected_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(site_id, page_url) DO UPDATE SET
      verdict = excluded.verdict,
      coverage_state = excluded.coverage_state,
      indexing_state = excluded.indexing_state,
      google_canonical = excluded.google_canonical,
      user_canonical = excluded.user_canonical,
      canonical_mismatch = excluded.canonical_mismatch,
      last_crawl_time = excluded.last_crawl_time,
      rich_results_status = excluded.rich_results_status,
      issues_json = excluded.issues_json,
      inspected_at = excluded.inspected_at
  `);

  let count = 0;
  for (const row of inspections) {
    stmt.run(
      sid,
      String(row.pageUrl || ''),
      String(row.verdict || 'UNKNOWN'),
      String(row.coverageState || ''),
      String(row.indexingState || ''),
      String(row.googleCanonical || ''),
      String(row.userCanonical || ''),
      row.canonicalMismatch ? 1 : 0,
      String(row.lastCrawlTime || ''),
      String(row.richResultsStatus || 'UNKNOWN'),
      JSON.stringify(row.issues || []),
      now
    );
    count += 1;
  }
  return count;
}

export function upsertGscQueryOpportunities(db, siteId, items = []) {
  const sid = Number(siteId);
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO gsc_query_opportunities (
      site_id, article_id, metric_date, page_url, query,
      clicks, impressions, ctr, avg_position, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(site_id, metric_date, page_url, query) DO UPDATE SET
      article_id = excluded.article_id,
      clicks = excluded.clicks,
      impressions = excluded.impressions,
      ctr = excluded.ctr,
      avg_position = excluded.avg_position,
      created_at = excluded.created_at
  `);

  let count = 0;
  for (const q of items) {
    stmt.run(
      sid,
      q.articleId ? Number(q.articleId) : null,
      String(q.metricDate || now.slice(0, 10)),
      String(q.pageUrl || ''),
      String(q.query || ''),
      Number(q.clicks) || 0,
      Number(q.impressions) || 0,
      Number(q.ctr) || 0,
      Number(q.avgPosition) || 0,
      now
    );
    count += 1;
  }
  return count;
}

export function getAnalyticsDashboardData(db, siteId) {
  const sid = Number(siteId);
  const articlesPublished = db.prepare("SELECT COUNT(*) AS cnt FROM news_articles WHERE site_id = ? AND status = 'published'").get(sid).cnt;
  const rows = db.prepare('SELECT * FROM analytics_snapshots WHERE site_id = ? ORDER BY clicks DESC, impressions DESC').all(sid);
  const inspRows = db.prepare('SELECT * FROM gsc_url_inspections WHERE site_id = ? ORDER BY canonical_mismatch DESC, inspected_at DESC LIMIT 30').all(sid);
  const qRows = db.prepare(`
    SELECT q.*, na.headline AS article_headline, na.slug AS article_slug
    FROM gsc_query_opportunities q
    LEFT JOIN news_articles na ON na.id = q.article_id
    WHERE q.site_id = ? AND q.avg_position >= 5.0 AND q.avg_position <= 20.0
    ORDER BY q.impressions DESC, q.ctr ASC
    LIMIT 25
  `).all(sid);

  const urlInspections = inspRows.map((r) => ({
    pageUrl: r.page_url,
    verdict: r.verdict,
    coverageState: r.coverage_state,
    indexingState: r.indexing_state,
    googleCanonical: r.google_canonical,
    userCanonical: r.user_canonical,
    canonicalMismatch: Boolean(r.canonical_mismatch),
    lastCrawlTime: r.last_crawl_time,
    richResultsStatus: r.rich_results_status,
    issues: safeJsonParse(r.issues_json, []),
    inspectedAt: r.inspected_at
  }));

  const queryOpportunities = qRows.map((q) => ({
    articleId: q.article_id || null,
    articleHeadline: q.article_headline || '',
    articleSlug: q.article_slug || '',
    metricDate: q.metric_date,
    pageUrl: q.page_url,
    query: q.query,
    clicks: q.clicks,
    impressions: q.impressions,
    ctr: q.ctr,
    avgPosition: q.avg_position
  }));

  if (!rows.length) {
    return {
      hasTelemetry: false,
      articlesPublished,
      clicks: null,
      impressions: null,
      ctr: null,
      avgPosition: null,
      topArticles: [],
      byCountry: [],
      byTopic: [],
      urlInspections,
      queryOpportunities
    };
  }

  // Country = 'ALL' holds page-level breakdown; specific ISO countries hold country breakdown
  const pageRows = rows.filter((r) => r.country === 'ALL');
  const countryRows = rows.filter((r) => r.country !== 'ALL');
  const baseRows = pageRows.length ? pageRows : rows;

  const totalClicks = baseRows.reduce((acc, r) => acc + (r.clicks || 0), 0);
  const totalImpressions = baseRows.reduce((acc, r) => acc + (r.impressions || 0), 0);
  const avgCtr = totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0;
  const posWeighted = baseRows.reduce((acc, r) => acc + ((r.avg_position || 0) * Math.max(1, r.impressions || 1)), 0);
  const posDenom = baseRows.reduce((acc, r) => acc + Math.max(1, r.impressions || 1), 0);
  const avgPosition = posDenom > 0 ? Number((posWeighted / posDenom).toFixed(1)) : 0;

  // Group top pages/articles
  const articleMap = new Map();
  for (const r of pageRows) {
    const key = r.page_url;
    const prev = articleMap.get(key) || { pageUrl: key, topic: r.topic || 'General', clicks: 0, impressions: 0, posSum: 0, count: 0 };
    prev.clicks += r.clicks || 0;
    prev.impressions += r.impressions || 0;
    prev.posSum += r.avg_position || 0;
    prev.count += 1;
    articleMap.set(key, prev);
  }
  const topArticles = Array.from(articleMap.values())
    .map((a) => ({
      pageUrl: a.pageUrl,
      topic: a.topic,
      clicks: a.clicks,
      impressions: a.impressions,
      ctr: a.impressions > 0 ? Number(((a.clicks / a.impressions) * 100).toFixed(2)) : 0,
      avgPosition: Number((a.posSum / a.count).toFixed(1))
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 15);

  const countryMap = new Map();
  for (const r of countryRows) {
    const prev = countryMap.get(r.country) || { country: r.country, clicks: 0, impressions: 0 };
    prev.clicks += r.clicks || 0;
    prev.impressions += r.impressions || 0;
    countryMap.set(r.country, prev);
  }
  const byCountry = Array.from(countryMap.values()).sort((a, b) => b.clicks - a.clicks).slice(0, 15);

  const topicMap = new Map();
  for (const r of pageRows) {
    const tp = r.topic || 'Uncategorized';
    const prev = topicMap.get(tp) || { topic: tp, clicks: 0, impressions: 0 };
    prev.clicks += r.clicks || 0;
    prev.impressions += r.impressions || 0;
    topicMap.set(tp, prev);
  }
  const byTopic = Array.from(topicMap.values()).sort((a, b) => b.clicks - a.clicks).slice(0, 15);

  return {
    hasTelemetry: true,
    articlesPublished,
    clicks: totalClicks,
    impressions: totalImpressions,
    ctr: avgCtr,
    avgPosition,
    topArticles,
    byCountry,
    byTopic,
    urlInspections,
    queryOpportunities
  };
}

export function getLastAutomationRun(db, siteId, workflowType) {
  return db.prepare(`
    SELECT * FROM automation_runs
    WHERE site_id = ? AND workflow_type = ?
    ORDER BY id DESC LIMIT 1
  `).get(Number(siteId), String(workflowType)) || null;
}

export function listDueScheduledJobs(db, nowIso = new Date().toISOString()) {
  return db.prepare(`
    SELECT pj.site_id, pj.article_id, pj.target_adapter, pj.target_status, pj.scheduled_for
    FROM publishing_jobs pj
    JOIN news_articles na ON na.id = pj.article_id
    WHERE na.status = 'scheduled'
      AND pj.status IN ('pending', 'retrying')
      AND pj.scheduled_for IS NOT NULL
      AND pj.scheduled_for <= ?
  `).all(String(nowIso));
}

function serializeTrendRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    siteId: row.site_id,
    signalSource: row.signal_source,
    topicQuery: row.topic_query,
    headline: row.headline,
    approxTraffic: row.approx_traffic || '',
    spikeCount: row.spike_count || 1,
    category: row.category || 'Personal Finance',
    sourceName: row.source_name || '',
    sourceUrl: row.source_url || '',
    publishedAt: row.published_at || '',
    autocompleteQueries: safeJsonParse(row.autocomplete_queries_json, []),
    opportunityScore: row.opportunity_score || 0,
    roiReason: row.roi_reason || '',
    toolRecommended: Boolean(row.tool_recommended),
    existingToolUrl: row.existing_tool_url || '',
    suggestedTool: safeJsonParse(row.suggested_tool_json, {}),
    suggestedArticle: safeJsonParse(row.suggested_article_json, {}),
    linkedArticleId: row.linked_article_id || null,
    builtToolId: row.built_tool_id || '',
    status: row.status || 'new',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function upsertTrendOpportunity(db, siteId, item) {
  const sid = Number(siteId);
  const now = new Date().toISOString();
  const topicQuery = String(item.topicQuery || item.headline || '').trim().toLowerCase().slice(0, 180);
  if (!sid || !topicQuery) throw new Error('siteId and topicQuery are required for trend opportunity.');

  db.prepare(`
    INSERT INTO trend_opportunities (
      site_id, signal_source, topic_query, headline, approx_traffic, spike_count,
      category, source_name, source_url, published_at, autocomplete_queries_json,
      opportunity_score, roi_reason, tool_recommended, existing_tool_url,
      suggested_tool_json, suggested_article_json, linked_article_id, built_tool_id,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(site_id, topic_query) DO UPDATE SET
      signal_source = excluded.signal_source,
      headline = excluded.headline,
      approx_traffic = excluded.approx_traffic,
      spike_count = MAX(trend_opportunities.spike_count, excluded.spike_count),
      category = excluded.category,
      source_name = excluded.source_name,
      source_url = excluded.source_url,
      published_at = COALESCE(NULLIF(excluded.published_at, ''), trend_opportunities.published_at),
      autocomplete_queries_json = excluded.autocomplete_queries_json,
      opportunity_score = excluded.opportunity_score,
      roi_reason = excluded.roi_reason,
      tool_recommended = excluded.tool_recommended,
      existing_tool_url = excluded.existing_tool_url,
      suggested_tool_json = excluded.suggested_tool_json,
      suggested_article_json = excluded.suggested_article_json,
      updated_at = excluded.updated_at
  `).run(
    sid,
    String(item.signalSource || 'news_24h_spike'),
    topicQuery,
    String(item.headline || topicQuery),
    String(item.approxTraffic || ''),
    Math.max(1, Number(item.spikeCount) || 1),
    String(item.category || 'Personal Finance'),
    String(item.sourceName || ''),
    String(item.sourceUrl || ''),
    String(item.publishedAt || ''),
    JSON.stringify(Array.isArray(item.autocompleteQueries) ? item.autocompleteQueries : []),
    Number(item.opportunityScore) || 0,
    String(item.roiReason || ''),
    item.toolRecommended ? 1 : 0,
    String(item.existingToolUrl || ''),
    JSON.stringify(item.suggestedTool || {}),
    JSON.stringify(item.suggestedArticle || {}),
    item.linkedArticleId ? Number(item.linkedArticleId) : null,
    String(item.builtToolId || ''),
    String(item.status || 'new'),
    now,
    now
  );

  const row = db.prepare('SELECT * FROM trend_opportunities WHERE site_id = ? AND topic_query = ?').get(sid, topicQuery);
  return serializeTrendRow(row);
}

export function listTrendOpportunities(db, siteId, { status = '', limit = 30 } = {}) {
  const sid = Number(siteId);
  const args = [sid];
  let where = 'WHERE site_id = ?';
  if (status) {
    where += ' AND status = ?';
    args.push(String(status));
  } else {
    where += " AND status != 'dismissed'";
  }
  args.push(Math.max(1, Math.min(100, Number(limit) || 30)));
  const rows = db.prepare(`SELECT * FROM trend_opportunities ${where} ORDER BY opportunity_score DESC, spike_count DESC, id DESC LIMIT ?`).all(...args);
  return rows.map(serializeTrendRow);
}

export function getTrendOpportunityById(db, siteId, trendId) {
  const row = db.prepare('SELECT * FROM trend_opportunities WHERE id = ? AND site_id = ?').get(Number(trendId), Number(siteId));
  return serializeTrendRow(row);
}

export function updateTrendOpportunityState(db, siteId, trendId, patch = {}) {
  const existing = getTrendOpportunityById(db, siteId, trendId);
  if (!existing) throw new Error(`Trend opportunity ${trendId} not found.`);
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE trend_opportunities
    SET status = COALESCE(?, status),
        linked_article_id = COALESCE(?, linked_article_id),
        built_tool_id = COALESCE(?, built_tool_id),
        updated_at = ?
    WHERE id = ? AND site_id = ?
  `).run(
    patch.status ?? null,
    patch.linkedArticleId ?? null,
    patch.builtToolId ?? null,
    now,
    Number(trendId),
    Number(siteId)
  );
  return getTrendOpportunityById(db, siteId, trendId);
}
