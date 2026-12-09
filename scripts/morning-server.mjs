/**
 * Finmatrix — Private Local-Only Morning Command Center Server
 * Strictly binds to 127.0.0.1:4311 (never exposed to the internet).
 * Powers 1-click Article Generation, 1-Click Tool Creation, Template Sync, and Git Push Deployment.
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { TOOL_BLUEPRINTS } from './create-calculator-tool.mjs';
import {
  openNewsDatabase,
  listSites,
  getSiteById,
  upsertSite,
  deleteSite,
  listSourcesForSite,
  addSourceForSite,
  deleteSourceForSite,
  saveEncryptedCredential,
  getCredentialStatusList,
  deleteEncryptedCredential,
  getNewsOverviewStats,
  listTopicsForSite,
  updateTopicStatus,
  listArticlesForSite,
  upsertNewsArticle,
  listPublishingJobsForSite,
  getAnalyticsDashboardData,
  listTrendOpportunities,
  getTrendOpportunityById,
  updateTrendOpportunityState
} from './news/db.mjs';
import { createCalculatorFromBlueprint } from './create-calculator-tool.mjs';
import { discoverUsFinanceTrends, generateCompanionArticleForTrend } from './news/trends.mjs';
import { runDiscoveryForSite } from './news/discovery.mjs';
import { runDuplicateScanForSite, scoreTopicsForSite } from './news/scoring.mjs';
import { generateDraftFromTopic, sanitizeArticleHtml } from './news/generator.mjs';
import { runQualityValidationForArticle } from './news/quality.mjs';
import { publishApprovedArticle, scheduleArticleForPublishing, saveUploadedArticleImages } from './news/publisher.mjs';
import {
  syncAnalyticsFromGsc,
  submitSitemapToGsc,
  inspectPublishedUrlsInGsc,
  optimizeArticleForGscQuery
} from './news/analytics.mjs';
import {
  runWorkflow1Discovery,
  runWorkflow2Generation,
  runWorkflow3Publishing,
  startAutomationScheduler
} from './news/automation.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = 4311;
const HOST = '127.0.0.1';
const SESSION_TOKEN = crypto.randomBytes(24).toString('hex');
const newsDb = openNewsDatabase();

let isJobRunning = false;

function readLiveDashboardData() {
  try {
    const jsonPath = path.join(ROOT_DIR, 'config', 'morning-dashboard-data.json');
    if (fs.existsSync(jsonPath)) {
      return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    }
  } catch {}
  return { metrics: {}, calculators: [], articles: [], toolkits: [], keywordQueue: [] };
}

function getGitStatus() {
  try {
    const raw = execFileSync('git', ['status', '--short'], { cwd: ROOT_DIR, encoding: 'utf8' });
    return raw.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  } catch {
    return [];
  }
}

function getToolBlueprintsStatus() {
  try {
    const calcsPath = path.join(ROOT_DIR, 'config', 'calculators.json');
    const calcs = JSON.parse(fs.readFileSync(calcsPath, 'utf8'));
    const existing = new Set(calcs.map((c) => c.id));
    return TOOL_BLUEPRINTS.map((bp) => ({
      id: bp.id,
      name: bp.name,
      shortName: bp.shortName,
      category: bp.category,
      badge: bp.badge,
      deployed: existing.has(bp.id)
    }));
  } catch {
    return [];
  }
}

function runCommandAsync(cmd, args) {
  return new Promise((resolve) => {
    const started = Date.now();
    execFile(cmd, args, {
      cwd: ROOT_DIR,
      maxBuffer: 1024 * 1024 * 8,
      windowsHide: true,
      shell: process.platform === 'win32' && cmd === 'npm'
    }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err ? (err.code || 1) : 0,
        durationMs: Date.now() - started,
        output: [stdout, stderr].filter(Boolean).join('\n').trim() || (err ? err.message : 'Done.')
      });
    });
  });
}

function readRequestBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function verifyLocalRequest(req) {
  const token = req.headers['x-fm-token'];
  if (token !== SESSION_TOKEN) return false;
  const origin = req.headers.origin || '';
  if (origin && !origin.startsWith(`http://127.0.0.1:${PORT}`) && !origin.startsWith(`http://localhost:${PORT}`)) {
    return false;
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (urlPath === '/' || urlPath === '/morning-dashboard.html')) {
    const htmlPath = path.join(ROOT_DIR, 'morning-dashboard.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    const bootstrapTag = `<script>window.__FM_LOCAL__ = ${JSON.stringify({ enabled: true, token: SESSION_TOKEN, port: PORT })};</script>`;
    html = html.replace('</head>', `${bootstrapTag}\n</head>`);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(html);
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/status') {
    const data = readLiveDashboardData();
    sendJson(res, 200, {
      ok: true,
      busy: isJobRunning,
      data,
      gitChanges: getGitStatus(),
      toolBlueprints: getToolBlueprintsStatus()
    });
    return;
  }

  // ---- AI News Intelligence REST API (Phase 2: Multi-Site DB, Sources & Vault) ----
  if (urlPath.startsWith('/api/news/')) {
    const urlObj = new URL(req.url, `http://${HOST}:${PORT}`);

    if (req.method === 'GET' && urlPath === '/api/news/bootstrap') {
      const sites = listSites(newsDb);
      const requestedId = Number(urlObj.searchParams.get('siteId')) || (sites[0] ? sites[0].id : 1);
      const activeSite = getSiteById(newsDb, requestedId) || sites[0];
      const activeId = activeSite ? activeSite.id : 1;

      sendJson(res, 200, {
        ok: true,
        sites,
        activeSiteId: activeId,
        activeSite,
        overview: getNewsOverviewStats(newsDb, activeId),
        sources: listSourcesForSite(newsDb, activeId),
        topics: listTopicsForSite(newsDb, activeId),
        articles: listArticlesForSite(newsDb, activeId),
        publishingJobs: listPublishingJobsForSite(newsDb, activeId),
        trends: listTrendOpportunities(newsDb, activeId),
        analytics: getAnalyticsDashboardData(newsDb, activeId),
        credentials: getCredentialStatusList(newsDb, activeId),
        gscConnected: getCredentialStatusList(newsDb, activeId).some((c) => c.provider === 'gsc_service_account')
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/news/analytics') {
      const sites = listSites(newsDb);
      const siteId = Number(urlObj.searchParams.get('siteId')) || (sites[0] ? sites[0].id : 1);
      sendJson(res, 200, {
        ok: true,
        analytics: getAnalyticsDashboardData(newsDb, siteId),
        gscConnected: getCredentialStatusList(newsDb, siteId).some((c) => c.provider === 'gsc_service_account')
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/news/trends') {
      const sites = listSites(newsDb);
      const siteId = Number(urlObj.searchParams.get('siteId')) || (sites[0] ? sites[0].id : 1);
      sendJson(res, 200, {
        ok: true,
        trends: listTrendOpportunities(newsDb, siteId)
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/news/publishing') {
      const sites = listSites(newsDb);
      const siteId = Number(urlObj.searchParams.get('siteId')) || (sites[0] ? sites[0].id : 1);
      sendJson(res, 200, {
        ok: true,
        jobs: listPublishingJobsForSite(newsDb, siteId),
        articles: listArticlesForSite(newsDb, siteId)
      });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/news/articles') {
      const sites = listSites(newsDb);
      const siteId = Number(urlObj.searchParams.get('siteId')) || (sites[0] ? sites[0].id : 1);
      sendJson(res, 200, { ok: true, articles: listArticlesForSite(newsDb, siteId) });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/news/topics') {
      const sites = listSites(newsDb);
      const siteId = Number(urlObj.searchParams.get('siteId')) || (sites[0] ? sites[0].id : 1);
      const topics = listTopicsForSite(newsDb, siteId, {
        status: urlObj.searchParams.get('status') || '',
        category: urlObj.searchParams.get('category') || '',
        window: urlObj.searchParams.get('window') || '',
        search: urlObj.searchParams.get('search') || ''
      });
      sendJson(res, 200, { ok: true, topics });
      return;
    }

    if (!verifyLocalRequest(req)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Invalid local session token or origin.' });
      return;
    }

    try {
      if (req.method === 'POST' && urlPath === '/api/news/sites') {
        const body = await readRequestBody(req);
        const saved = upsertSite(newsDb, body);
        sendJson(res, 200, { ok: true, site: saved, sites: listSites(newsDb) });
        return;
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/news/sites/')) {
        const siteId = Number(urlPath.split('/').pop());
        deleteSite(newsDb, siteId);
        sendJson(res, 200, { ok: true, sites: listSites(newsDb) });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/sources') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const id = addSourceForSite(newsDb, siteId, body);
        sendJson(res, 200, { ok: true, id, sources: listSourcesForSite(newsDb, siteId) });
        return;
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/news/sources/')) {
        const sourceId = Number(urlPath.split('/').pop());
        const siteId = Number(urlObj.searchParams.get('siteId'));
        deleteSourceForSite(newsDb, siteId, sourceId);
        sendJson(res, 200, { ok: true, sources: listSourcesForSite(newsDb, siteId) });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/credentials') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId || 0);
        saveEncryptedCredential(newsDb, {
          siteId,
          provider: body.provider,
          label: body.label || body.provider,
          secretValue: body.secretValue
        });
        sendJson(res, 200, { ok: true, credentials: getCredentialStatusList(newsDb, siteId) });
        return;
      }

      if (req.method === 'DELETE' && urlPath === '/api/news/credentials') {
        const siteId = Number(urlObj.searchParams.get('siteId') || 0);
        const provider = urlObj.searchParams.get('provider') || '';
        deleteEncryptedCredential(newsDb, { siteId, provider });
        sendJson(res, 200, { ok: true, credentials: getCredentialStatusList(newsDb, siteId) });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/discovery/run') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const summary = await runDiscoveryForSite({
          db: newsDb,
          siteId,
          period: body.period || '7d',
          dateFrom: body.dateFrom || '',
          dateTo: body.dateTo || '',
          customQuery: body.customQuery || '',
          verifyDirectUrls: Boolean(body.verifyDirectUrls)
        });
        summary.dedupe = runDuplicateScanForSite({ db: newsDb, siteId });
        sendJson(res, 200, {
          ok: true,
          summary,
          topics: listTopicsForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId),
          sources: listSourcesForSite(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/trends/scan') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const scanRes = await discoverUsFinanceTrends({
          db: newsDb,
          siteId,
          customFocus: String(body.customFocus || '').trim()
        });
        sendJson(res, 200, {
          ok: true,
          ...scanRes,
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/trends/build-tool') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const trendId = Number(body.trendId);
        if (!siteId || !trendId) throw new Error('siteId and trendId required');
        const trend = getTrendOpportunityById(newsDb, siteId, trendId);
        if (!trend) throw new Error(`Trend ${trendId} not found.`);
        const spec = { ...(trend.suggestedTool || {}), ...(body.specOverrides || {}) };
        const built = createCalculatorFromBlueprint(spec, { shouldBuild: true });

        const site = getSiteById(newsDb, siteId);
        if (site) {
          const fullUrl = `${site.websiteUrl.replace(/\/$/, '')}${built.url}`;
          const links = Array.isArray(site.internalLinks) ? [...site.internalLinks] : [];
          if (!links.some((l) => l.url === fullUrl)) {
            links.unshift({ label: built.blueprint.shortName, url: fullUrl });
            upsertSite(newsDb, { ...site, id: siteId, internalLinks: links.slice(0, 16) });
          }
        }

        const updatedTrend = updateTrendOpportunityState(newsDb, siteId, trendId, {
          builtToolId: built.blueprint.id,
          status: 'tool_built'
        });
        sendJson(res, 200, {
          ok: true,
          built,
          trend: updatedTrend,
          trends: listTrendOpportunities(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/trends/generate-article') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const trendId = Number(body.trendId);
        if (!siteId || !trendId) throw new Error('siteId and trendId required');
        const genRes = await generateCompanionArticleForTrend({
          db: newsDb,
          siteId,
          trendId,
          builtToolUrl: body.builtToolUrl || '',
          builtToolName: body.builtToolName || ''
        });
        sendJson(res, 200, {
          ok: true,
          ...genRes,
          articles: listArticlesForSite(newsDb, siteId),
          topics: listTopicsForSite(newsDb, siteId),
          trends: listTrendOpportunities(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/topics/score') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const topicIds = Array.isArray(body.topicIds) ? body.topicIds.map(Number).filter(Boolean) : null;
        const result = await scoreTopicsForSite({
          db: newsDb,
          siteId,
          topicIds
        });
        sendJson(res, 200, {
          ok: true,
          ...result,
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/topics/dedupe') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const dedupe = runDuplicateScanForSite({ db: newsDb, siteId });
        sendJson(res, 200, {
          ok: true,
          dedupe,
          topics: listTopicsForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/topics/status') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const topicId = Number(body.topicId);
        if (!siteId || !topicId) throw new Error('siteId and topicId are required.');
        const topic = updateTopicStatus(newsDb, siteId, topicId, String(body.status || ''));
        sendJson(res, 200, {
          ok: true,
          topic,
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/articles/generate') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const article = await generateDraftFromTopic({
          db: newsDb,
          siteId,
          topicId: body.topicId ? Number(body.topicId) : null,
          existingArticleId: body.existingArticleId ? Number(body.existingArticleId) : null,
          customInstructions: body.customInstructions || '',
          force: Boolean(body.force)
        });
        sendJson(res, 200, {
          ok: true,
          article,
          articles: listArticlesForSite(newsDb, siteId),
          topics: listTopicsForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/articles/upload-images') {
        const body = await readRequestBody(req, 20 * 1024 * 1024);
        const siteId = Number(body.siteId);
        const articleId = Number(body.articleId);
        if (!siteId || !articleId) throw new Error('siteId and articleId are required.');
        const upRes = saveUploadedArticleImages({
          db: newsDb,
          siteId,
          articleId,
          images: Array.isArray(body.images) ? body.images : []
        });
        sendJson(res, 200, {
          ok: true,
          ...upRes,
          articles: listArticlesForSite(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/articles/save') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId || !body.id) throw new Error('siteId and article id are required.');
        const saved = upsertNewsArticle(newsDb, siteId, {
          id: Number(body.id),
          headline: body.headline,
          altHeadline: body.altHeadline,
          slug: body.slug,
          shortDescription: body.shortDescription,
          intro: body.intro,
          bodyHtml: sanitizeArticleHtml(body.bodyHtml || ''),
          backgroundContext: body.backgroundContext,
          whyItMatters: body.whyItMatters,
          audienceImpact: body.audienceImpact,
          keyTakeaways: Array.isArray(body.keyTakeaways)
            ? body.keyTakeaways
            : String(body.keyTakeaways || '').split('\n').map((s) => s.trim()).filter(Boolean),
          seoTitle: body.seoTitle,
          metaDescription: body.metaDescription,
          focusKeyword: body.focusKeyword,
          relatedKeywords: Array.isArray(body.relatedKeywords)
            ? body.relatedKeywords
            : String(body.relatedKeywords || '').split(',').map((s) => s.trim()).filter(Boolean),
          suggestedImagePrompt: body.suggestedImagePrompt,
          sensitivityFlag: body.sensitivityFlag,
          sensitivityNotes: body.sensitivityNotes
        });
        sendJson(res, 200, {
          ok: true,
          article: saved,
          articles: listArticlesForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && (urlPath === '/api/news/articles/validate' || urlPath === '/api/news/articles/approve')) {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const articleId = Number(body.articleId || body.id);
        if (!siteId || !articleId) throw new Error('siteId and articleId are required.');

        if (body.draftEdits && typeof body.draftEdits === 'object') {
          const ed = body.draftEdits;
          upsertNewsArticle(newsDb, siteId, {
            id: articleId,
            headline: ed.headline,
            altHeadline: ed.altHeadline,
            slug: ed.slug,
            shortDescription: ed.shortDescription,
            intro: ed.intro,
            bodyHtml: sanitizeArticleHtml(ed.bodyHtml || ''),
            backgroundContext: ed.backgroundContext,
            whyItMatters: ed.whyItMatters,
            audienceImpact: ed.audienceImpact,
            keyTakeaways: Array.isArray(ed.keyTakeaways)
              ? ed.keyTakeaways
              : String(ed.keyTakeaways || '').split('\n').map((s) => s.trim()).filter(Boolean),
            seoTitle: ed.seoTitle,
            metaDescription: ed.metaDescription,
            focusKeyword: ed.focusKeyword,
            relatedKeywords: Array.isArray(ed.relatedKeywords)
              ? ed.relatedKeywords
              : String(ed.relatedKeywords || '').split(',').map((s) => s.trim()).filter(Boolean),
            suggestedImagePrompt: ed.suggestedImagePrompt
          });
        }

        const isApprove = urlPath === '/api/news/articles/approve';
        const result = runQualityValidationForArticle({
          db: newsDb,
          siteId,
          articleId,
          confirmSensitiveReview: Boolean(body.confirmSensitiveReview),
          approveIfPassed: isApprove
        });

        sendJson(res, 200, {
          ok: true,
          ...result,
          articles: listArticlesForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/publishing/execute') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const articleId = Number(body.articleId);
        if (!siteId || !articleId) throw new Error('siteId and articleId are required.');

        const result = await publishApprovedArticle({
          db: newsDb,
          siteId,
          articleId,
          adapter: body.adapter || null,
          targetStatus: body.targetStatus === 'publish' ? 'publish' : 'draft',
          triggerMode: 'manual',
          allowPublicOverride: Boolean(body.allowPublicOverride)
        });
        sendJson(res, 200, {
          ok: true,
          ...result,
          jobs: listPublishingJobsForSite(newsDb, siteId),
          articles: listArticlesForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/publishing/schedule') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const articleId = Number(body.articleId);
        if (!siteId || !articleId) throw new Error('siteId and articleId are required.');
        const scheduled = scheduleArticleForPublishing({
          db: newsDb,
          siteId,
          articleId,
          scheduledFor: body.scheduledFor || new Date(Date.now() + 3600 * 1000).toISOString(),
          adapter: body.adapter || null
        });
        sendJson(res, 200, {
          ok: true,
          ...scheduled,
          jobs: listPublishingJobsForSite(newsDb, siteId),
          articles: listArticlesForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/automation/run') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const wf = String(body.workflow || 'discovery');
        const results = {};

        if (wf === 'discovery' || wf === 'all') {
          results.discovery = await runWorkflow1Discovery({ db: newsDb, siteId, triggerMode: 'manual' });
        }
        if (wf === 'generation' || wf === 'all') {
          results.generation = await runWorkflow2Generation({ db: newsDb, siteId, triggerMode: 'manual' });
        }
        if (wf === 'publishing' || wf === 'all') {
          results.publishing = await runWorkflow3Publishing({ db: newsDb, siteId, triggerMode: 'manual' });
        }

        sendJson(res, 200, {
          ok: true,
          workflow: wf,
          results,
          topics: listTopicsForSite(newsDb, siteId),
          articles: listArticlesForSite(newsDb, siteId),
          jobs: listPublishingJobsForSite(newsDb, siteId),
          overview: getNewsOverviewStats(newsDb, siteId)
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/analytics/sync') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const syncRes = await syncAnalyticsFromGsc({
          db: newsDb,
          siteId,
          days: Number(body.days) || 28
        });
        sendJson(res, 200, { ok: true, ...syncRes });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/analytics/submit-sitemap') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const subRes = await submitSitemapToGsc({
          db: newsDb,
          siteId,
          sitemapUrl: body.sitemapUrl || null
        });
        sendJson(res, 200, { ok: true, ...subRes });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/analytics/inspect') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        if (!siteId) throw new Error('siteId required');
        const inspRes = await inspectPublishedUrlsInGsc({
          db: newsDb,
          siteId,
          urls: Array.isArray(body.urls) ? body.urls : null,
          limit: Number(body.limit) || 10
        });
        sendJson(res, 200, { ok: true, ...inspRes });
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/news/analytics/optimize-ctr') {
        const body = await readRequestBody(req);
        const siteId = Number(body.siteId);
        const articleId = Number(body.articleId);
        const query = String(body.query || '').trim();
        if (!siteId || !articleId || !query) {
          throw new Error('siteId, articleId, and query are required');
        }
        const optRes = await optimizeArticleForGscQuery({
          db: newsDb,
          siteId,
          articleId,
          query,
          avgPosition: Number(body.avgPosition) || 0,
          impressions: Number(body.impressions) || 0,
          ctr: Number(body.ctr) || 0
        });
        sendJson(res, 200, { ok: true, ...optRes });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Unknown News Intelligence endpoint.' });
    } catch (err) {
      sendJson(res, err.statusCode || 400, {
        ok: false,
        code: err.code || undefined,
        error: err.message,
        validation: err.validation || undefined
      });
    }
    return;
  }

  if (req.method === 'POST' && urlPath.startsWith('/api/')) {
    if (!verifyLocalRequest(req)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Invalid local session token or origin.' });
      return;
    }
    if (isJobRunning) {
      sendJson(res, 409, { ok: false, error: 'Another build or deployment task is currently running. Please wait.' });
      return;
    }

    isJobRunning = true;
    try {
      const body = await readRequestBody(req);

      if (urlPath === '/api/generate-article') {
        const live = readLiveDashboardData();
        let kw = (body.keyword || '').trim();
        let volume = Number(body.volume) || 0;
        let kd = Number.isFinite(Number(body.kd)) ? Number(body.kd) : 15;
        let cluster = (body.cluster || '').trim();

        if (!kw) {
          const next = (live.keywordQueue || [])[0];
          if (!next) {
            sendJson(res, 400, { ok: false, error: 'No unpublished keywords found in queue.' });
            return;
          }
          kw = next.keyword;
          volume = next.volume || 2500;
          kd = next.kd ?? 5;
          cluster = next.topic || 'Personal Finance & Loans';
        }

        const args = [
          '--experimental-strip-types',
          'scripts/ingest-keywords.mjs',
          '--keyword', kw,
          '--volume', String(volume || 2500),
          '--kd', String(kd),
          '--build'
        ];
        if (cluster) args.push('--cluster', cluster);

        const result = await runCommandAsync(process.execPath, args);
        sendJson(res, result.ok ? 200 : 500, {
          ...result,
          keyword: kw,
          data: readLiveDashboardData(),
          gitChanges: getGitStatus()
        });
        return;
      }

      if (urlPath === '/api/generate-tool') {
        const presetId = (body.presetId || 'next').trim();
        const result = await runCommandAsync(process.execPath, [
          'scripts/create-calculator-tool.mjs',
          '--preset', presetId,
          '--build'
        ]);
        sendJson(res, result.ok ? 200 : 500, {
          ...result,
          data: readLiveDashboardData(),
          toolBlueprints: getToolBlueprintsStatus(),
          gitChanges: getGitStatus()
        });
        return;
      }

      if (urlPath === '/api/generate-templates') {
        const pyRes = await runCommandAsync('python', ['scripts/generate-excel-templates.py']);
        const dashRes = await runCommandAsync(process.execPath, ['scripts/build-morning-dashboard.mjs']);
        sendJson(res, pyRes.ok && dashRes.ok ? 200 : 500, {
          ok: pyRes.ok && dashRes.ok,
          durationMs: pyRes.durationMs + dashRes.durationMs,
          output: [pyRes.output, dashRes.output].filter(Boolean).join('\n'),
          data: readLiveDashboardData(),
          gitChanges: getGitStatus()
        });
        return;
      }

      if (urlPath === '/api/sync-build') {
        const result = await runCommandAsync('npm', ['run', 'build']);
        sendJson(res, result.ok ? 200 : 500, {
          ...result,
          data: readLiveDashboardData(),
          gitChanges: getGitStatus()
        });
        return;
      }

      if (urlPath === '/api/git-push') {
        const rawMsg = String(body.commitMessage || 'feat: publish daily Finmatrix growth update').trim();
        const safeMsg = rawMsg.replace(/[\r\n"`$]/g, '').slice(0, 120) || 'feat: publish daily Finmatrix growth update';

        const addRes = await runCommandAsync('git', ['add', '-A']);
        if (!addRes.ok) {
          sendJson(res, 500, { ...addRes, gitChanges: getGitStatus() });
          return;
        }

        const changes = getGitStatus();
        let commitOut = 'No pending local changes to commit.';
        if (changes.length > 0) {
          const commitRes = await runCommandAsync('git', ['commit', '-m', safeMsg]);
          commitOut = commitRes.output;
          if (!commitRes.ok && !/nothing to commit/i.test(commitRes.output)) {
            sendJson(res, 500, { ok: false, output: commitOut, gitChanges: getGitStatus() });
            return;
          }
        }

        const pushRes = await runCommandAsync('git', ['push', 'origin', 'main']);
        let gscSitemap = { attempted: false, skipped: true };
        if (pushRes.ok) {
          const siteId = Number(body.siteId) || listSites(newsDb)[0]?.id || 1;
          try {
            const sub = await submitSitemapToGsc({ db: newsDb, siteId });
            gscSitemap = { attempted: true, ...sub };
          } catch (gscErr) {
            if (gscErr.code === 'MISSING_GSC_CREDENTIALS') {
              gscSitemap = { attempted: false, skipped: true, reason: 'missing_credentials' };
            } else {
              gscSitemap = { attempted: true, submitted: false, error: gscErr.message };
            }
          }
        }
        sendJson(res, pushRes.ok ? 200 : 500, {
          ok: pushRes.ok,
          durationMs: pushRes.durationMs,
          output: [commitOut, pushRes.output].filter(Boolean).join('\n'),
          gitChanges: getGitStatus(),
          gscSitemap
        });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Unknown API endpoint.' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    } finally {
      isJobRunning = false;
    }
    return;
  }

  // Static site preview fallback for articles/, calculators/, downloads/, and site assets
  let decodedPath = '/';
  try { decodedPath = decodeURIComponent(urlPath); } catch { decodedPath = urlPath; }
  const safeRel = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  const forbiddenPrefixes = ['.git', 'config', 'data', 'scripts', 'tests', 'node_modules', '.vault-key'];
  const firstSegment = safeRel.split(/[/\\]/)[0].toLowerCase();
  if (!forbiddenPrefixes.includes(firstSegment) && !safeRel.toLowerCase().endsWith('.db')) {
    let candidate = path.join(ROOT_DIR, safeRel);
    if (candidate.startsWith(ROOT_DIR)) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        candidate = path.join(candidate, 'index.html');
      } else if (!fs.existsSync(candidate) && !path.extname(candidate) && fs.existsSync(`${candidate}.html`)) {
        candidate = `${candidate}.html`;
      }
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const mime = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.webp': 'image/webp',
          '.woff2': 'font/woff2',
          '.pdf': 'application/pdf',
          '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          '.ico': 'image/x-icon'
        }[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime });
        fs.createReadStream(candidate).pipe(res);
        return;
      }
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    const dashUrl = `http://${HOST}:${PORT}/`;
    console.log(`ℹ️ Finmatrix Morning Server is already running on ${dashUrl}. Opening browser...`);
    if (!process.argv.includes('--no-open') && process.platform === 'win32') {
      execFile('cmd.exe', ['/c', 'start', '', dashUrl], { windowsHide: true }, () => process.exit(0));
    } else {
      process.exit(0);
    }
    return;
  }
  console.error('❌ Server error:', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const dashUrl = `http://${HOST}:${PORT}/`;
  console.log(`\n🚀 Finmatrix Private Morning Command Center active at: ${dashUrl}`);
  console.log(`🔒 Bound strictly to ${HOST} (zero external/public access). Press Ctrl+C to stop.\n`);
  startAutomationScheduler({ db: newsDb, intervalMs: 60000 });

  if (!process.argv.includes('--no-open') && process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', dashUrl], { windowsHide: true }, () => {});
  }
});
