/**
 * Finmatrix News Intelligence — Phase 4: AI Topic Selection & Duplicate Prevention
 * Evaluates discovered topics against brand niche, ICP, search intent, qualitative
 * organic traffic opportunity (never fabricating Vol/KD), timeliness, freshness,
 * commercial relevance, source credibility, and content overlap/duplicate memory.
 */

import {
  getSiteById,
  listTopicsForSite,
  updateTopicEvaluation,
  recordAutomationRunStart,
  recordAutomationRunFinish
} from './db.mjs';
import { callGeminiJson } from './gemini.mjs';
import { checkTopicDuplicates } from './dedupe.mjs';

const activeScoringSites = new Set();

const SCORING_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    evaluations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topicId: { type: 'integer' },
          nicheRelevance: { type: 'number' },
          icpRelevance: { type: 'number' },
          searchIntent: {
            type: 'string',
            enum: ['Informational', 'Commercial', 'Transactional', 'Navigational']
          },
          organicTrafficPotential: { type: 'number' },
          timeliness: { type: 'number' },
          newsFreshness: { type: 'number' },
          commercialRelevance: { type: 'number' },
          sourceCredibility: { type: 'number' },
          opportunityScore: { type: 'number' },
          scoreRationale: { type: 'string' },
          recommendedAction: {
            type: 'string',
            enum: ['approve', 'save', 'update_existing', 'reject']
          }
        },
        required: [
          'topicId', 'nicheRelevance', 'icpRelevance', 'searchIntent',
          'organicTrafficPotential', 'timeliness', 'newsFreshness',
          'commercialRelevance', 'sourceCredibility', 'opportunityScore',
          'scoreRationale', 'recommendedAction'
        ]
      }
    }
  },
  required: ['evaluations']
};

function clampScore(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function runDuplicateScanForSite({ db, siteId, staticArticlesOverride = null }) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site profile ${sid} not found.`);

  const topics = listTopicsForSite(db, sid, { limit: 200 });
  let updated = 0;
  let duplicatesFound = 0;
  let updatesSuggested = 0;

  for (const t of topics) {
    const dup = checkTopicDuplicates({ db, site, topic: t, staticArticlesOverride });
    if (dup.duplicateStatus !== t.duplicateStatus || dup.duplicateReason !== t.duplicateReason) {
      const nextStatus = dup.duplicateStatus === 'update_suggested' && t.status === 'new'
        ? 'update_suggested'
        : null;
      updateTopicEvaluation(db, sid, t.id, {
        opportunityScore: t.opportunityScore || 0,
        scoreRationale: t.scoreRationale || dup.duplicateReason,
        scoreBreakdown: t.scoreBreakdown || {},
        duplicateStatus: dup.duplicateStatus,
        duplicateReason: dup.duplicateReason,
        matchedArticleId: dup.matchedArticleId,
        status: nextStatus
      });
      updated += 1;
    }
    if (dup.duplicateStatus === 'duplicate_draft') duplicatesFound += 1;
    if (dup.duplicateStatus === 'update_suggested') updatesSuggested += 1;
  }

  return { checked: topics.length, updated, duplicatesFound, updatesSuggested };
}

export async function scoreTopicsForSite({
  db,
  siteId,
  topicIds = null,
  keyPath,
  fetchImpl = globalThis.fetch,
  staticArticlesOverride = null
}) {
  const sid = Number(siteId);
  if (activeScoringSites.has(sid)) {
    const err = new Error('AI topic scoring is already running for this website.');
    err.statusCode = 409;
    throw err;
  }

  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site profile ${sid} not found.`);

  const allTopics = listTopicsForSite(db, sid, { limit: 200 });
  let targets = Array.isArray(topicIds) && topicIds.length
    ? allTopics.filter((t) => topicIds.includes(t.id))
    : allTopics.filter((t) => t.status === 'new' || t.status === 'saved').slice(0, 15);

  if (!targets.length) {
    return {
      scoredCount: 0,
      modelUsed: null,
      duplicatesFound: 0,
      updatesSuggested: 0,
      topics: listTopicsForSite(db, sid)
    };
  }

  activeScoringSites.add(sid);
  const runId = recordAutomationRunStart(db, sid, 'discovery', 'manual');

  try {
    // 1. Pre-compute deterministic duplicate/overlap context for each target topic
    const dupMap = new Map();
    let duplicatesFound = 0;
    let updatesSuggested = 0;

    for (const t of targets) {
      const dup = checkTopicDuplicates({ db, site, topic: t, staticArticlesOverride });
      dupMap.set(t.id, dup);
      if (dup.duplicateStatus === 'duplicate_draft') duplicatesFound += 1;
      if (dup.duplicateStatus === 'update_suggested') updatesSuggested += 1;
    }

    // 2. Evaluate in chunks of up to 8 topics per Gemini call
    const systemInstruction = [
      'You are an editorial strategy & organic SEO analyst evaluating news topics for a specific website.',
      'Score each candidate topic honestly from 0 to 100 across niche relevance, ICP fit, qualitative organic traffic potential, timeliness, freshness, commercial alignment, and source credibility.',
      'AUDIENCE FIT PRIORITY:',
      '- Favor topics that matter to common, everyday consumers and families matching brandProfile.targetAudience & targetCountry.',
      '- Score overly technical institutional finance, commercial banking/Wall Street jargon, or small-business-only corporate minutiae lower if ordinary everyday citizens do not benefit directly.',
      'CRITICAL RULES:',
      '1) NEVER invent or claim numeric monthly search volume or keyword difficulty (KD) metrics. Search Volume and KD remain Unknown.',
      '2) If a topic only provides a brief RSS snippet or comes from a less accessible source, moderate credibility accordingly.',
      '3) If contentOverlapContext shows overlap with an existing published or draft article, explain clearly whether it should be rejected as duplicate or framed strictly as an update to the existing article.',
      '4) Provide a concise, readable 1-2 sentence scoreRationale grounded strictly in the site profile and topic facts.'
    ].join('\n');

    const chunkSize = 8;
    const evalResults = [];
    let lastModelUsed = null;

    for (let i = 0; i < targets.length; i += chunkSize) {
      const chunk = targets.slice(i, i + chunkSize);
      const userPrompt = JSON.stringify({
        brandProfile: {
          brandName: site.brandName,
          websiteUrl: site.websiteUrl,
          businessDescription: site.businessDescription,
          industryNiche: site.industryNiche,
          productsServices: site.productsServices,
          idealCustomerProfile: site.idealCustomerProfile,
          targetAudience: site.targetAudience,
          targetCountry: site.targetCountry,
          relevantKeywords: site.relevantKeywords
        },
        candidateTopics: chunk.map((t) => {
          const dup = dupMap.get(t.id);
          return {
            topicId: t.id,
            headline: t.headline,
            sourceName: t.sourceName,
            publishedAt: t.publishedAt,
            category: t.category,
            verificationLevel: t.verificationLevel,
            mainDevelopment: t.mainDevelopment,
            entities: t.entities,
            relatedKeywords: t.relatedKeywords,
            contentOverlapContext: {
              status: dup.duplicateStatus,
              similarity: dup.similarity,
              note: dup.duplicateReason || 'No existing content overlap detected.'
            }
          };
        })
      }, null, 2);

      const { modelUsed, parsed } = await callGeminiJson({
        db,
        siteId: sid,
        keyPath,
        systemInstruction,
        userPrompt,
        responseJsonSchema: SCORING_RESPONSE_SCHEMA,
        temperature: 0.2,
        fetchImpl
      });

      lastModelUsed = modelUsed;
      const list = Array.isArray(parsed?.evaluations) ? parsed.evaluations : [];
      evalResults.push(...list);
    }

    const byId = new Map(evalResults.map((e) => [Number(e.topicId), e]));
    let scoredCount = 0;

    for (const t of targets) {
      const ev = byId.get(t.id);
      if (!ev) continue;

      const dup = dupMap.get(t.id);
      const niche = clampScore(ev.nicheRelevance);
      const icp = clampScore(ev.icpRelevance);
      const traffic = clampScore(ev.organicTrafficPotential);
      const timeliness = clampScore(ev.timeliness);
      const freshness = clampScore(ev.newsFreshness);
      const commercial = clampScore(ev.commercialRelevance);
      const credibility = clampScore(ev.sourceCredibility);

      // Weighted composite sanity floor/blend adjusted strictly by deterministic overlap penalty
      const weightedBase = Math.round(
        0.22 * niche +
        0.18 * icp +
        0.15 * traffic +
        0.13 * timeliness +
        0.12 * freshness +
        0.10 * commercial +
        0.10 * credibility
      );
      const rawComposite = ev.opportunityScore > 0 ? Math.round(0.5 * clampScore(ev.opportunityScore) + 0.5 * weightedBase) : weightedBase;
      const finalScore = Math.max(0, Math.min(100, rawComposite - (dup.overlapPenalty || 0)));

      let nextStatus = null;
      if (dup.duplicateStatus === 'update_suggested' && t.status === 'new') {
        nextStatus = 'update_suggested';
      }

      const breakdown = {
        nicheRelevance: niche,
        icpRelevance: icp,
        searchIntent: ev.searchIntent || 'Informational',
        organicTrafficPotential: traffic,
        timeliness,
        newsFreshness: freshness,
        commercialRelevance: commercial,
        sourceCredibility: credibility,
        overlapPenalty: dup.overlapPenalty || 0,
        recommendedAction: ev.recommendedAction || 'save',
        modelUsed: lastModelUsed
      };

      const fullRationale = dup.duplicateReason
        ? `${ev.scoreRationale} [Overlap Notice: ${dup.duplicateReason}]`
        : ev.scoreRationale;

      updateTopicEvaluation(db, sid, t.id, {
        opportunityScore: finalScore,
        scoreRationale: fullRationale,
        scoreBreakdown: breakdown,
        duplicateStatus: dup.duplicateStatus,
        duplicateReason: dup.duplicateReason,
        matchedArticleId: dup.matchedArticleId,
        status: nextStatus
      });
      scoredCount += 1;
    }

    const summary = {
      stage: 'ai_scoring',
      scoredCount,
      modelUsed: lastModelUsed,
      duplicatesFound,
      updatesSuggested
    };

    recordAutomationRunFinish(db, runId, {
      status: 'completed',
      itemsProcessed: scoredCount,
      summary
    });

    return {
      ...summary,
      topics: listTopicsForSite(db, sid)
    };
  } catch (err) {
    recordAutomationRunFinish(db, runId, {
      status: 'failed',
      itemsProcessed: 0,
      summary: { stage: 'ai_scoring' },
      errorMessage: err.message
    });
    throw err;
  } finally {
    activeScoringSites.delete(sid);
  }
}
