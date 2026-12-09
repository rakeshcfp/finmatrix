/**
 * Finmatrix News Intelligence — Phase 5: AI News Article Generator
 * Produces original, grounded news drafts using the site's encrypted Gemini key,
 * checks duplicates & source sufficiency before calling the model, enforces verified
 * citations & allowed internal links, flags sensitive topics for review, and sanitizes HTML.
 */

import {
  getSiteById,
  getTopicById,
  getArticleById,
  upsertNewsArticle,
  linkTopicToArticle,
  recordAutomationRunStart,
  recordAutomationRunFinish
} from './db.mjs';
import { callGeminiJson } from './gemini.mjs';
import { checkTopicDuplicates } from './dedupe.mjs';
import { stripHtmlTags, resolvePublicSourceUrl } from './discovery.mjs';

const activeGenerationSites = new Set();

const ARTICLE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    altHeadline: { type: 'string' },
    slug: { type: 'string' },
    shortDescription: { type: 'string' },
    intro: { type: 'string' },
    detailedCoverageHtml: { type: 'string' },
    backgroundContext: { type: 'string' },
    whyItMatters: { type: 'string' },
    audienceImpact: { type: 'string' },
    keyTakeaways: { type: 'array', items: { type: 'string' } },
    selectedInternalUrls: { type: 'array', items: { type: 'string' } },
    seoTitle: { type: 'string' },
    metaDescription: { type: 'string' },
    focusKeyword: { type: 'string' },
    relatedKeywords: { type: 'array', items: { type: 'string' } },
    suggestedFeaturedImage: { type: 'string' },
    sensitivityCategory: {
      type: 'string',
      enum: ['none', 'financial', 'medical', 'legal', 'regulatory']
    },
    sensitivityReason: { type: 'string' }
  },
  required: [
    'headline', 'altHeadline', 'slug', 'shortDescription', 'intro',
    'detailedCoverageHtml', 'backgroundContext', 'whyItMatters', 'audienceImpact',
    'keyTakeaways', 'selectedInternalUrls', 'seoTitle', 'metaDescription',
    'focusKeyword', 'relatedKeywords', 'suggestedFeaturedImage',
    'sensitivityCategory', 'sensitivityReason'
  ]
};

export function sanitizeArticleHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(iframe|object|embed|form|meta|base)[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|meta|base)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/href\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'href="#"')
    .trim();
}

export function detectSensitivity({ headline = '', summary = '', category = '', aiFlag = 'none' }) {
  const hay = `${headline} ${summary} ${category}`.toLowerCase();
  const reasons = [];
  let flag = aiFlag && aiFlag !== 'none' ? aiFlag : 'none';

  if (/\b(fda|medicare|medicaid|hipaa|clinical|medical|health insurance|prescription)\b/i.test(hay)) {
    flag = 'medical';
    reasons.push('References healthcare/Medicare/medical guidance');
  } else if (/\b(lawsuit|court ruling|supreme court|enforcement action|settlement|litigation|statutory)\b/i.test(hay)) {
    flag = 'legal';
    reasons.push('Involves legal ruling, litigation, or enforcement');
  } else if (/\b(irs|federal reserve|fomc|cfpb|sec|finra|fdic|fhfa|treasury|final rule|regulation|regulatory|tax bracket|withholding)\b/i.test(hay)) {
    flag = 'regulatory';
    reasons.push('Covers government/regulatory policy or tax rules');
  } else if (/\b(apr|apy|interest rate|401k|401\(k\)|roth ira|mortgage|credit score|fico|debt payoff|savings|investment)\b/i.test(hay)) {
    if (flag === 'none') flag = 'financial';
    reasons.push('Provides consumer personal-finance or rate coverage');
  }

  return {
    sensitivityFlag: flag,
    sensitivityNotes: reasons.length
      ? `${reasons.join('; ')}. Human editorial verification required before publishing.`
      : ''
  };
}

export async function fetchGroundedSourceContext(topic, fetchImpl = globalThis.fetch) {
  if (!topic || !topic.headline) {
    const err = new Error('Insufficient source information: topic headline is missing.');
    err.code = 'INSUFFICIENT_SOURCE_INFO';
    err.statusCode = 400;
    throw err;
  }

  if (topic.sourceAccessible === false || topic.verificationLevel === 'inaccessible') {
    const err = new Error('Source is marked inaccessible or paywalled. Cannot generate an article without verifiable source material.');
    err.code = 'INSUFFICIENT_SOURCE_INFO';
    err.statusCode = 400;
    throw err;
  }

  let rawSummary = String(topic.mainDevelopment || '').trim();
  if (/^rss headline only/i.test(rawSummary)) rawSummary = '';

  let extractedPublicText = '';
  const url = String(topic.canonicalUrl || topic.sourceUrl || '');

  // Safely fetch direct public HTML article paragraphs (skip opaque Google News wrapper URLs)
  if (url && /^https?:\/\//i.test(url) && !url.includes('news.google.com/rss/articles')) {
    try {
      const res = await fetchImpl(url, {
        headers: { 'User-Agent': 'FinmatrixNewsResearcher/1.0', 'Accept': 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(6000)
      });
      if (res.ok) {
        const html = await res.text();
        const paragraphs = Array.from(html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
          .map((m) => stripHtmlTags(m[1]))
          .filter((t) => t.length >= 45);
        extractedPublicText = paragraphs.slice(0, 12).join('\n\n').slice(0, 2800);
      }
    } catch {
      // Fallback to stored RSS summary below if sufficient
    }
  }

  const combinedFacts = [rawSummary, extractedPublicText].filter(Boolean).join('\n\n').trim();
  if (combinedFacts.length < 35) {
    const err = new Error('Insufficient verifiable source details to draft a factual news article (summary/extract too short). Verify or attach source details first.');
    err.code = 'INSUFFICIENT_SOURCE_INFO';
    err.statusCode = 400;
    throw err;
  }

  return {
    sourceSummary: rawSummary,
    extractedPublicText,
    verificationNote: extractedPublicText
      ? 'Grounded in fetched public article paragraphs and feed metadata.'
      : 'Grounded in RSS feed summary only; verify full source article before public release.'
  };
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function assembleFullArticleHtml({
  intro,
  detailedCoverageHtml,
  backgroundContext,
  whyItMatters,
  audienceImpact,
  keyTakeaways,
  internalLinks,
  sourceCitations
}) {
  const takeawaysHtml = (keyTakeaways || []).map((k) => `<li>${escapeHtml(k)}</li>`).join('');
  const linksHtml = (internalLinks || [])
    .map((l) => `<li><a href="${escapeHtml(l.url)}">${escapeHtml(l.label)}</a></li>`)
    .join('');
  const citesHtml = (sourceCitations || [])
    .map((c) => {
      const safeUrl = resolvePublicSourceUrl(c.url, c.sourceName);
      const labelHtml = safeUrl
        ? `<a href="${escapeHtml(safeUrl)}" rel="noopener noreferrer" target="_blank">${escapeHtml(c.sourceName)}</a>`
        : `<span>${escapeHtml(c.sourceName)}</span>`;
      return `<li>${labelHtml}${c.publishedAt ? ` (${escapeHtml(c.publishedAt.slice(0, 10))})` : ''}</li>`;
    })
    .join('');

  return sanitizeArticleHtml([
    `<p class="lead">${escapeHtml(intro)}</p>`,
    `<section><h2>Confirmed News Coverage</h2>${detailedCoverageHtml}</section>`,
    backgroundContext ? `<section><h2>Background &amp; Context</h2><p>${escapeHtml(backgroundContext)}</p></section>` : '',
    whyItMatters ? `<section><h2>Why This Development Matters</h2><p>${escapeHtml(whyItMatters)}</p></section>` : '',
    audienceImpact ? `<section><h2>Editorial Analysis: Impact on Readers</h2><p>${escapeHtml(audienceImpact)}</p></section>` : '',
    takeawaysHtml ? `<section><h2>Key Takeaways</h2><ul>${takeawaysHtml}</ul></section>` : '',
    linksHtml ? `<section><h2>Related Tools &amp; Resources</h2><ul>${linksHtml}</ul></section>` : '',
    citesHtml ? `<section><h2>Primary Sources &amp; Attribution</h2><ul>${citesHtml}</ul></section>` : ''
  ].filter(Boolean).join('\n'));
}

export async function generateDraftFromTopic({
  db,
  siteId,
  topicId = null,
  existingArticleId = null,
  customInstructions = '',
  force = false,
  keyPath,
  fetchImpl = globalThis.fetch
}) {
  const sid = Number(siteId);
  if (activeGenerationSites.has(sid)) {
    const err = new Error('Article generation is already in progress for this website.');
    err.statusCode = 409;
    throw err;
  }

  const site = getSiteById(db, sid);
  if (!site) throw new Error(`Site profile ${sid} not found.`);

  const existingArticle = existingArticleId ? getArticleById(db, sid, existingArticleId) : null;
  const resolvedTopicId = topicId ? Number(topicId) : existingArticle?.topicId;
  const topic = resolvedTopicId ? getTopicById(db, sid, resolvedTopicId) : null;

  if (!topic) {
    throw new Error('A valid discovered topic is required to generate an article.');
  }

  // Content memory duplicate check before creating new drafts
  if (!existingArticle && !force) {
    const dup = checkTopicDuplicates({ db, site, topic });
    if (dup.duplicateStatus === 'duplicate_draft') {
      const err = new Error(`Duplicate prevention blocked generation: ${dup.duplicateReason}`);
      err.code = 'DUPLICATE_BLOCKED';
      err.statusCode = 409;
      throw err;
    }
  }

  activeGenerationSites.add(sid);
  const runId = recordAutomationRunStart(db, sid, 'generation', 'manual');

  try {
    const grounded = await fetchGroundedSourceContext(topic, fetchImpl);
    const allowedInternalLinks = Array.isArray(site.internalLinks) ? site.internalLinks : [];

    const systemInstruction = [
      'You are a helpful, clear newsroom journalist writing original news articles for everyday citizens.',
      'AUDIENCE & TONE RULES (CRITICAL):',
      '- Write strictly in plain, easy-to-understand everyday language aimed at common people—NOT Wall Street experts, CPAs, or corporate executives.',
      '- Keep sentences clear, warm, and jargon-free (target roughly an 8th-grade reading level). If a financial or policy term is necessary (like APR, 401(k), escrow, or Fed rate cut), explain it simply in plain words.',
      '- Focus on practical real-life impact for ordinary U.S. households: what changes for paychecks, monthly bills, credit cards, rent/mortgages, savings, or taxes, and simple clear steps common people can take.',
      'STRICT EDITORIAL & FACTUAL RULES:',
      '1) NEVER copy sentences verbatim from source text.',
      '2) NEVER invent quotes, survey numbers, statistics, official names, dates, or announcements not explicitly present in SourceFacts.',
      '3) Explicitly separate confirmed facts/dates/announcements (attributed to the named source) from editorial analysis/context.',
      '4) Avoid keyword stuffing and avoid generic AI hype or filler phrases.',
      '5) Write clean, readable HTML paragraphs (<p>, <h3>, <ul><li>) in detailedCoverageHtml — do NOT include <script> tags.',
      '6) In selectedInternalUrls, choose ONLY URLs verbatim from AllowedInternalLinks that genuinely help the reader. Never invent URLs.',
      '7) Classify sensitivityCategory accurately as regulatory, financial, legal, medical, or none.'
    ].join('\n');

    const userPrompt = JSON.stringify({
      brandProfile: {
        brandName: site.brandName,
        websiteUrl: site.websiteUrl,
        targetCountry: site.targetCountry,
        industryNiche: site.industryNiche,
        targetAudience: site.targetAudience,
        idealCustomerProfile: site.idealCustomerProfile,
        preferredLanguage: site.preferredLanguage
      },
      AllowedInternalLinks: allowedInternalLinks.slice(0, 12),
      SourceFacts: {
        headline: topic.headline,
        sourceName: topic.sourceName,
        sourceUrl: topic.canonicalUrl || topic.sourceUrl,
        publishedAt: topic.publishedAt || 'Date not listed in feed',
        category: topic.category,
        entities: topic.entities,
        relatedKeywords: topic.relatedKeywords,
        feedSummary: grounded.sourceSummary,
        publicArticleExtract: grounded.extractedPublicText,
        verificationNote: grounded.verificationNote
      },
      RegenerationNotes: existingArticle
        ? `Refining existing draft "${existingArticle.headline}". ${customInstructions || ''}`.trim()
        : (customInstructions || '')
    }, null, 2);

    const { modelUsed, parsed } = await callGeminiJson({
      db,
      siteId: sid,
      keyPath,
      systemInstruction,
      userPrompt,
      responseJsonSchema: ARTICLE_RESPONSE_SCHEMA,
      temperature: 0.3,
      fetchImpl
    });

    // Enforce internal link allowlist
    const linkByUrl = new Map(allowedInternalLinks.map((l) => [l.url, l]));
    const verifiedInternalLinks = (Array.isArray(parsed.selectedInternalUrls) ? parsed.selectedInternalUrls : [])
      .map((u) => linkByUrl.get(u))
      .filter(Boolean)
      .slice(0, 4);

    const sourceCitations = [{
      sourceName: topic.sourceName || 'Original Source',
      url: resolvePublicSourceUrl(topic.canonicalUrl || topic.sourceUrl, topic.sourceName) || topic.canonicalUrl || topic.sourceUrl,
      publishedAt: topic.publishedAt || '',
      verificationLevel: topic.verificationLevel || 'rss_snippet'
    }];

    const sensitivity = detectSensitivity({
      headline: parsed.headline,
      summary: `${parsed.shortDescription} ${parsed.backgroundContext}`,
      category: topic.category,
      aiFlag: parsed.sensitivityCategory
    });
    const combinedNotes = [parsed.sensitivityReason, sensitivity.sensitivityNotes].filter(Boolean).join(' — ');

    const bodyHtml = assembleFullArticleHtml({
      intro: parsed.intro,
      detailedCoverageHtml: parsed.detailedCoverageHtml,
      backgroundContext: parsed.backgroundContext,
      whyItMatters: parsed.whyItMatters,
      audienceImpact: parsed.audienceImpact,
      keyTakeaways: parsed.keyTakeaways || [],
      internalLinks: verifiedInternalLinks,
      sourceCitations
    });

    const saved = upsertNewsArticle(db, sid, {
      id: existingArticle?.id || null,
      topicId: topic.id,
      headline: parsed.headline,
      altHeadline: parsed.altHeadline,
      slug: existingArticle?.slug || parsed.slug,
      shortDescription: parsed.shortDescription,
      intro: parsed.intro,
      bodyHtml,
      backgroundContext: parsed.backgroundContext,
      whyItMatters: parsed.whyItMatters,
      audienceImpact: parsed.audienceImpact,
      keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : [],
      internalLinks: verifiedInternalLinks,
      sourceCitations,
      seoTitle: parsed.seoTitle,
      metaDescription: parsed.metaDescription,
      focusKeyword: parsed.focusKeyword,
      relatedKeywords: Array.isArray(parsed.relatedKeywords) ? parsed.relatedKeywords : [],
      suggestedImagePrompt: parsed.suggestedFeaturedImage,
      sensitivityFlag: sensitivity.sensitivityFlag,
      sensitivityNotes: combinedNotes,
      qualityChecks: {
        ...(existingArticle?.qualityChecks || {}),
        groundedSourceVerification: grounded.verificationNote,
        modelUsed,
        generatedAt: new Date().toISOString()
      },
      status: sensitivity.sensitivityFlag !== 'none' ? 'needs_review' : 'draft',
      canonicalUrl: existingArticle?.canonicalUrl || `${site.websiteUrl.replace(/\/$/, '')}/articles/${String(parsed.slug || '').replace(/^\//, '')}.html`
    });

    linkTopicToArticle(db, sid, topic.id, saved.id);

    recordAutomationRunFinish(db, runId, {
      status: 'completed',
      itemsProcessed: 1,
      summary: {
        stage: 'article_generation',
        articleId: saved.id,
        topicId: topic.id,
        modelUsed,
        sensitivityFlag: saved.sensitivityFlag
      }
    });

    return saved;
  } catch (err) {
    recordAutomationRunFinish(db, runId, {
      status: 'failed',
      itemsProcessed: 0,
      summary: { stage: 'article_generation', topicId: topic.id },
      errorMessage: err.message
    });
    throw err;
  } finally {
    activeGenerationSites.delete(sid);
  }
}
