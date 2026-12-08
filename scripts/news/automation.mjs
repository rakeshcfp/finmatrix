/**
 * Finmatrix News Intelligence — Phase 8: Configurable Workflows & Scheduler Engine
 * Orchestrates:
 *   Workflow 1: News Discovery (Fetch -> Normalize -> Deduplicate -> Score)
 *   Workflow 2: Article Generation (Approved Topics -> Drafts -> Quality Checks)
 *   Workflow 3: Publishing (Approved/Due Scheduled Articles -> Safe Draft-First Publish)
 * Enforces concurrency/schedule locks to prevent duplicate executions.
 */

import {
  listSites,
  getSiteById,
  listTopicsForSite,
  listArticlesForSite,
  listDueScheduledJobs,
  getLastAutomationRun,
  recordAutomationRunStart,
  recordAutomationRunFinish
} from './db.mjs';
import { getDecryptedCredential } from './db.mjs';
import { runDiscoveryForSite } from './discovery.mjs';
import { runDuplicateScanForSite, scoreTopicsForSite } from './scoring.mjs';
import { generateDraftFromTopic } from './generator.mjs';
import { runQualityValidationForArticle } from './quality.mjs';
import { publishApprovedArticle } from './publisher.mjs';

const activeWorkflowLocks = new Set();

function hasRecentActiveLock(db, siteId, workflowType, cooldownMinutes = 3) {
  const lockKey = `${siteId}:${workflowType}`;
  if (activeWorkflowLocks.has(lockKey)) return true;
  const last = getLastAutomationRun(db, siteId, workflowType);
  if (last && last.status === 'running') {
    const ageMs = Date.now() - new Date(last.started_at).getTime();
    if (ageMs < cooldownMinutes * 60 * 1000) return true;
  }
  return false;
}

export async function runWorkflow1Discovery({
  db,
  siteId,
  triggerMode = 'manual',
  period = null,
  customQuery = '',
  keyPath,
  fetchImpl = globalThis.fetch,
  now = new Date()
}) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site ${sid} not found.`);

  const lockKey = `${sid}:discovery`;
  if (hasRecentActiveLock(db, sid, 'discovery')) {
    if (triggerMode === 'scheduled') {
      const rid = recordAutomationRunStart(db, sid, 'discovery', 'scheduled');
      recordAutomationRunFinish(db, rid, { status: 'skipped_lock', summary: { reason: 'Concurrent discovery lock active' } });
      return { skippedLock: true };
    }
    const err = new Error('Workflow 1 (Discovery) is already running for this website.');
    err.statusCode = 409;
    throw err;
  }

  activeWorkflowLocks.add(lockKey);
  try {
    const discoverySummary = await runDiscoveryForSite({
      db,
      siteId: sid,
      period: period || site.publishingPreferences?.defaultWindow || '7d',
      customQuery,
      fetchImpl,
      now
    });

    const dedupeSummary = runDuplicateScanForSite({ db, siteId: sid });

    let scoringSummary = { skipped: true, reason: 'No Gemini API key configured in Settings & Vault' };
    const hasKey = Boolean(
      getDecryptedCredential(db, { siteId: sid, provider: 'gemini_api_key', keyPath })
      || getDecryptedCredential(db, { siteId: 0, provider: 'gemini_api_key', keyPath })
    );
    if (hasKey) {
      try {
        scoringSummary = await scoreTopicsForSite({ db, siteId: sid, keyPath, fetchImpl });
      } catch (scoreErr) {
        scoringSummary = { skipped: false, error: scoreErr.message };
      }
    }

    return {
      workflow: 'discovery',
      triggerMode,
      discovery: discoverySummary,
      dedupe: dedupeSummary,
      scoring: {
        scoredCount: scoringSummary.scoredCount || 0,
        skipped: Boolean(scoringSummary.skipped),
        reason: scoringSummary.reason || scoringSummary.error || ''
      }
    };
  } finally {
    activeWorkflowLocks.delete(lockKey);
  }
}

export async function runWorkflow2Generation({
  db,
  siteId,
  triggerMode = 'manual',
  maxArticles = 3,
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  const lockKey = `${sid}:generation`;
  if (hasRecentActiveLock(db, sid, 'generation')) {
    const err = new Error('Workflow 2 (Article Generation) is already running for this website.');
    err.statusCode = 409;
    throw err;
  }

  activeWorkflowLocks.add(lockKey);
  try {
    const approvedTopics = listTopicsForSite(db, sid, { status: 'approved', limit: 50 })
      .filter((t) => !t.matchedArticleId)
      .slice(0, maxArticles);

    const results = [];
    const errors = [];

    for (const topic of approvedTopics) {
      try {
        const draft = await generateDraftFromTopic({
          db,
          siteId: sid,
          topicId: topic.id,
          keyPath,
          fetchImpl
        });
        const qc = runQualityValidationForArticle({
          db,
          siteId: sid,
          articleId: draft.id,
          confirmSensitiveReview: false,
          approveIfPassed: false
        });
        results.push({
          articleId: draft.id,
          headline: draft.headline,
          status: qc.article.status,
          qualityScore: qc.validation.score,
          blockers: qc.validation.blockers
        });
      } catch (err) {
        errors.push({ topicId: topic.id, headline: topic.headline, error: err.message });
      }
    }

    return {
      workflow: 'generation',
      triggerMode,
      selectedCount: approvedTopics.length,
      generatedCount: results.length,
      results,
      errors
    };
  } finally {
    activeWorkflowLocks.delete(lockKey);
  }
}

export async function runWorkflow3Publishing({
  db,
  siteId,
  triggerMode = 'manual',
  keyPath,
  fetchImpl = globalThis.fetch,
  outputDir = null,
  draftsDir = null,
  now = new Date()
}) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site ${sid} not found.`);

  const lockKey = `${sid}:publishing`;
  if (hasRecentActiveLock(db, sid, 'publishing')) {
    const err = new Error('Workflow 3 (Publishing) is already running for this website.');
    err.statusCode = 409;
    throw err;
  }

  activeWorkflowLocks.add(lockKey);
  try {
    const nowIso = now.toISOString();
    const dueScheduledIds = new Set(
      listDueScheduledJobs(db, nowIso)
        .filter((j) => Number(j.site_id) === sid)
        .map((j) => Number(j.article_id))
    );

    const candidateArticles = listArticlesForSite(db, sid).filter((a) => {
      if (a.status === 'approved') return true;
      if (a.status === 'scheduled' && dueScheduledIds.has(a.id)) return true;
      return false;
    });

    const autoEnabled = site.publishingPreferences?.autoPublish === true;
    const targetStatus = autoEnabled ? 'publish' : 'draft';
    const published = [];
    const errors = [];

    for (const art of candidateArticles) {
      try {
        const res = await publishApprovedArticle({
          db,
          siteId: sid,
          articleId: art.id,
          targetStatus,
          triggerMode,
          allowPublicOverride: autoEnabled,
          keyPath,
          fetchImpl,
          outputDir,
          draftsDir
        });
        published.push({
          articleId: art.id,
          status: res.article.status,
          jobStatus: res.job.status,
          targetStatus: res.job.targetStatus,
          skippedDuplicate: res.skippedDuplicate,
          remoteUrl: res.job.remoteUrl
        });
      } catch (err) {
        errors.push({ articleId: art.id, headline: art.headline, error: err.message });
      }
    }

    return {
      workflow: 'publishing',
      triggerMode,
      targetStatus,
      processedCount: published.length,
      published,
      errors
    };
  } finally {
    activeWorkflowLocks.delete(lockKey);
  }
}

export async function runScheduledTick({
  db,
  keyPath,
  fetchImpl = globalThis.fetch,
  outputDir = null,
  draftsDir = null,
  now = new Date()
}) {
  const sites = listSites(db).filter((s) => s.isActive);
  const executed = [];

  for (const site of sites) {
    const prefs = site.publishingPreferences || {};
    if (prefs.automationEnabled === true) {
      const freqHours = Math.max(1, Number(prefs.researchFrequencyHours) || 24);
      const lastDisc = getLastAutomationRun(db, site.id, 'discovery');
      const lastMs = lastDisc?.started_at ? new Date(lastDisc.started_at).getTime() : 0;
      if (now.getTime() - lastMs >= freqHours * 60 * 60 * 1000) {
        try {
          const r1 = await runWorkflow1Discovery({
            db,
            siteId: site.id,
            triggerMode: 'scheduled',
            keyPath,
            fetchImpl,
            now
          });
          executed.push({ siteId: site.id, workflow: 'discovery', result: r1 });
        } catch (err) {
          executed.push({ siteId: site.id, workflow: 'discovery', error: err.message });
        }
      }
    }

    // Check due scheduled publishing jobs even if full periodic automation isn't toggled
    const dueJobs = listDueScheduledJobs(db, now.toISOString()).filter((j) => Number(j.site_id) === site.id);
    if (dueJobs.length) {
      try {
        const r3 = await runWorkflow3Publishing({
          db,
          siteId: site.id,
          triggerMode: 'scheduled',
          keyPath,
          fetchImpl,
          outputDir,
          draftsDir,
          now
        });
        executed.push({ siteId: site.id, workflow: 'publishing', result: r3 });
      } catch (err) {
        executed.push({ siteId: site.id, workflow: 'publishing', error: err.message });
      }
    }
  }

  return executed;
}

export function startAutomationScheduler({ db, intervalMs = 60000 }) {
  const timer = setInterval(() => {
    runScheduledTick({ db }).catch(() => {});
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}
