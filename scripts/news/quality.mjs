/**
 * Finmatrix News Intelligence — Phase 6: Editorial Approval & Quality Validation
 * Deterministic quality, factual citation, copy-overlap originality, SEO stuffing,
 * HTML safety, and sensitive-topic human review gate prior to CMS publishing.
 */

import { getSiteById, getTopicById, getArticleById, updateArticleQualityAndStatus } from './db.mjs';
import { stripHtmlTags } from './discovery.mjs';

const PLACEHOLDER_PATTERNS = [
  /\[insert[^\]]*\]/i,
  /\b(?:TODO|TBD|FIXME)\b/,
  /\blorem ipsum\b/i,
  /\bYOUR_[A-Z_]+_KEY\b/,
  /https?:\/\/(?:www\.)?example\.com\b/i
];

const AI_FILLER_PHRASES = [
  "in today's fast-paced digital world",
  'in conclusion, it is important to note',
  'delve into the realm',
  'double-edged sword',
  'seamless tapestry',
  'in the ever-evolving landscape',
  'a testament to the',
  'it goes without saying'
];

function normalizeWords(text) {
  return stripHtmlTags(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function computeShingleOverlap(candidateText, sourceText, n = 4) {
  const srcWords = normalizeWords(sourceText);
  const candWords = normalizeWords(candidateText);
  if (srcWords.length < n || candWords.length < n) return 0;

  const srcShingles = new Set();
  for (let i = 0; i <= srcWords.length - n; i++) {
    srcShingles.add(srcWords.slice(i, i + n).join(' '));
  }
  if (!srcShingles.size) return 0;

  let overlapCount = 0;
  const candShingles = new Set();
  for (let i = 0; i <= candWords.length - n; i++) {
    candShingles.add(candWords.slice(i, i + n).join(' '));
  }
  for (const sh of candShingles) {
    if (srcShingles.has(sh)) overlapCount += 1;
  }

  return Number((overlapCount / srcShingles.size).toFixed(3));
}

export function calculateKeywordDensity(text, focusKeyword) {
  const words = normalizeWords(text);
  const kwWords = normalizeWords(focusKeyword);
  if (!words.length || !kwWords.length) return { occurrences: 0, wordCount: words.length, densityPct: 0 };

  const joinedBody = ` ${words.join(' ')} `;
  const phrase = kwWords.join(' ');
  const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
  const matches = joinedBody.match(re) || [];
  const occurrences = matches.length;
  const densityPct = Number((((occurrences * kwWords.length) / words.length) * 100).toFixed(2));
  return { occurrences, wordCount: words.length, densityPct };
}

export function validateArticleQuality(article, { topic = null, site = null, confirmSensitiveReview = false } = {}) {
  const blockers = [];
  const warnings = [];
  const checks = [];
  let score = 100;

  const headline = String(article?.headline || '').trim();
  const slug = String(article?.slug || '').trim();
  const intro = String(article?.intro || '').trim();
  const bodyHtml = String(article?.bodyHtml || '').trim();
  const plainBody = stripHtmlTags(bodyHtml);
  const combinedText = `${intro} ${plainBody}`.trim();
  const words = normalizeWords(combinedText);
  const wordCount = words.length;

  // 1. Source Citations & Attribution
  const citations = Array.isArray(article?.sourceCitations) ? article.sourceCitations : [];
  const validCitations = citations.filter((c) => c && /^https?:\/\//i.test(String(c.url || '')) && String(c.sourceName || '').trim());
  const pubDateNote = topic?.publishedAt ? topic.publishedAt.slice(0, 10) : (citations[0]?.publishedAt || '').slice(0, 10);

  if (!validCitations.length) {
    blockers.push('At least one verified HTTP(S) original source citation is required.');
    checks.push({ key: 'citations', label: 'Source Citations & Attribution', status: 'fail', detail: 'No valid original source link attached.' });
    score -= 25;
  } else if (topic?.verificationLevel === 'rss_snippet' && !confirmSensitiveReview && !(article?.qualityChecks?.verifiedByHuman)) {
    warnings.push(`Primary citation (${validCitations[0].sourceName}) came from an RSS snippet — verify full source before publishing.`);
    checks.push({ key: 'citations', label: 'Source Citations & Attribution', status: 'warn', detail: `${validCitations.length} citation(s)${pubDateNote ? ` (${pubDateNote})` : ''}; RSS snippet source note.` });
    score -= 5;
  } else {
    checks.push({ key: 'citations', label: 'Source Citations & Attribution', status: 'pass', detail: `${validCitations.length} verified citation(s)${pubDateNote ? ` (${pubDateNote})` : ''}.` });
  }

  // 2. Originality vs Source Summary Overlap
  let copyOverlapPct = 0;
  const sourceSummary = String(topic?.mainDevelopment || '').trim();
  if (sourceSummary.length >= 80 && !/^rss headline only/i.test(sourceSummary)) {
    const ratio = computeShingleOverlap(combinedText, sourceSummary, 4);
    copyOverlapPct = Math.round(ratio * 100);
    if (copyOverlapPct >= 45) {
      blockers.push(`High copy overlap (${copyOverlapPct}%) with original source summary. Rewrite in original journalism wording.`);
      checks.push({ key: 'originality', label: 'Originality vs Source Summary', status: 'fail', detail: `${copyOverlapPct}% 4-word shingle overlap exceeds 45% ceiling.` });
      score -= 25;
    } else if (copyOverlapPct >= 25) {
      warnings.push(`Moderate phrasing similarity (${copyOverlapPct}%) with source summary.`);
      checks.push({ key: 'originality', label: 'Originality vs Source Summary', status: 'warn', detail: `${copyOverlapPct}% overlap — review paraphrasing.` });
      score -= 8;
    } else {
      checks.push({ key: 'originality', label: 'Originality vs Source Summary', status: 'pass', detail: `Original prose (${copyOverlapPct}% 4-word overlap).` });
    }
  } else {
    checks.push({ key: 'originality', label: 'Originality vs Source Summary', status: 'pass', detail: 'No verbatim summary copy detected.' });
  }

  // 3. Journalistic Structure & Depth
  const structureIssues = [];
  if (headline.length < 15) structureIssues.push('Headline under 15 chars');
  if (!/^[a-z0-9-]+$/.test(slug)) structureIssues.push('Invalid URL slug format');
  if (intro.length < 30) structureIssues.push('Lead intro under 30 chars');
  if (wordCount < 100) structureIssues.push(`Body too short (${wordCount} words; minimum 100)`);

  if (structureIssues.length) {
    blockers.push(`Incomplete structure: ${structureIssues.join('; ')}.`);
    checks.push({ key: 'structure', label: 'Journalistic Structure & Depth', status: 'fail', detail: structureIssues.join('; ') });
    score -= 20;
  } else if (wordCount < 250) {
    warnings.push(`Article length is brief (${wordCount} words; recommended 300+).`);
    checks.push({ key: 'structure', label: 'Journalistic Structure & Depth', status: 'warn', detail: `${wordCount} words — consider expanding context/impact.` });
    score -= 6;
  } else {
    checks.push({ key: 'structure', label: 'Journalistic Structure & Depth', status: 'pass', detail: `${wordCount} words, clean slug and structured sections.` });
  }

  // 4. SEO Metadata & Keyword Stuffing Check
  const seoTitle = String(article?.seoTitle || '').trim();
  const metaDesc = String(article?.metaDescription || '').trim();
  const focusKw = String(article?.focusKeyword || '').trim();
  const { occurrences, densityPct } = calculateKeywordDensity(plainBody, focusKw);

  if (!seoTitle || !metaDesc || !focusKw) {
    blockers.push('SEO Title, Meta Description, and Focus Keyword are all required before approval.');
    checks.push({ key: 'seo', label: 'SEO Metadata & Anti-Stuffing', status: 'fail', detail: 'Missing required SEO title, meta description, or focus keyword.' });
    score -= 15;
  } else if (densityPct > 3.5 || (occurrences >= 12 && wordCount < 450)) {
    blockers.push(`Keyword stuffing detected: "${focusKw}" appears ${occurrences} times (${densityPct}% density > 3.5%).`);
    checks.push({ key: 'seo', label: 'SEO Metadata & Anti-Stuffing', status: 'fail', detail: `Stuffing flagged (${densityPct}% density, ${occurrences}x).` });
    score -= 20;
  } else {
    const metaNotes = [];
    if (seoTitle.length > 68) metaNotes.push(`SEO title ${seoTitle.length} chars (>68)`);
    if (metaDesc.length < 70 || metaDesc.length > 165) metaNotes.push(`Meta desc ${metaDesc.length} chars (target 70-165)`);
    if (metaNotes.length) {
      warnings.push(metaNotes.join('; '));
      checks.push({ key: 'seo', label: 'SEO Metadata & Anti-Stuffing', status: 'warn', detail: `${densityPct}% keyword density • ${metaNotes.join('; ')}` });
      score -= 4;
    } else {
      checks.push({ key: 'seo', label: 'SEO Metadata & Anti-Stuffing', status: 'pass', detail: `${densityPct}% keyword density (${occurrences}x) • Clean SEO metadata.` });
    }
  }

  // 5. HTML Safety, Placeholders & AI Filler Check
  const unsafeHtml = /<(?:script|iframe|object|embed)\b|javascript:|\son[a-z]+\s*=/i.test(bodyHtml);
  const foundPlaceholders = PLACEHOLDER_PATTERNS.filter((re) => re.test(`${headline} ${bodyHtml} ${seoTitle} ${metaDesc}`));
  const lowerCombined = `${headline} ${combinedText}`.toLowerCase();
  const foundFillers = AI_FILLER_PHRASES.filter((ph) => lowerCombined.includes(ph));

  if (unsafeHtml || foundPlaceholders.length) {
    blockers.push(unsafeHtml ? 'Unsafe HTML markup (<script>/<iframe>/event attribute) detected.' : 'Unresolved placeholder text ([INSERT]/TODO/example.com) detected.');
    checks.push({ key: 'safety', label: 'HTML Safety & No Placeholders', status: 'fail', detail: unsafeHtml ? 'Unsafe HTML tags detected.' : 'Placeholder text present.' });
    score -= 25;
  } else if (foundFillers.length >= 2) {
    blockers.push(`Generic AI filler detected (${foundFillers.slice(0, 3).join(', ')}). Edit for direct journalism.`);
    checks.push({ key: 'safety', label: 'HTML Safety & No Placeholders', status: 'fail', detail: `Multiple filler cliches (${foundFillers.length}).` });
    score -= 10;
  } else if (foundFillers.length === 1) {
    warnings.push(`Generic AI phrase found: "${foundFillers[0]}".`);
    checks.push({ key: 'safety', label: 'HTML Safety & No Placeholders', status: 'warn', detail: `1 generic filler phrase found.` });
    score -= 4;
  } else {
    checks.push({ key: 'safety', label: 'HTML Safety & No Placeholders', status: 'pass', detail: 'Clean HTML, zero placeholders or AI filler cliches.' });
  }

  // 6. Sensitivity Review Sign-off Gate
  const sensFlag = String(article?.sensitivityFlag || 'none');
  const sensitivityBlocked = sensFlag !== 'none' && !confirmSensitiveReview;
  if (sensitivityBlocked) {
    blockers.push(`Sensitive ${sensFlag.toUpperCase()} coverage requires explicit human review confirmation before publishing approval.`);
    checks.push({ key: 'sensitivity', label: 'Sensitive Topic Review Sign-Off', status: 'fail', detail: `Flagged as "${sensFlag}" — human confirmation checkbox required.` });
  } else if (sensFlag !== 'none') {
    checks.push({ key: 'sensitivity', label: 'Sensitive Topic Review Sign-Off', status: 'pass', detail: `Human editorial sign-off confirmed for "${sensFlag}" topic.` });
  } else {
    checks.push({ key: 'sensitivity', label: 'Sensitive Topic Review Sign-Off', status: 'pass', detail: 'Standard sensitivity category.' });
  }

  return {
    passed: blockers.length === 0,
    score: Math.max(0, Math.min(100, score)),
    wordCount,
    keywordDensityPct: densityPct,
    copyOverlapPct,
    sensitivityBlocked,
    blockers,
    warnings,
    checks,
    validatedAt: new Date().toISOString()
  };
}

export function runQualityValidationForArticle({
  db,
  siteId,
  articleId,
  confirmSensitiveReview = false,
  approveIfPassed = false
}) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  const article = getArticleById(db, sid, articleId);
  if (!site || !article) {
    throw new Error(`Article ${articleId} not found for site ${sid}.`);
  }
  const topic = article.topicId ? getTopicById(db, sid, article.topicId) : null;

  const validation = validateArticleQuality(article, { topic, site, confirmSensitiveReview });

  const mergedChecks = {
    ...(article.qualityChecks || {}),
    lastValidation: validation,
    verifiedByHuman: Boolean(confirmSensitiveReview || article.qualityChecks?.verifiedByHuman),
    approvedAt: approveIfPassed && validation.passed ? validation.validatedAt : (article.qualityChecks?.approvedAt || null)
  };

  if (approveIfPassed && !validation.passed) {
    // Persist validation breakdown even on failure so editor sees exact blockers
    updateArticleQualityAndStatus(db, sid, article.id, { qualityChecks: mergedChecks });
    const err = new Error(validation.blockers.join(' '));
    err.code = validation.sensitivityBlocked && validation.blockers.length === 1
      ? 'SENSITIVE_REVIEW_REQUIRED'
      : 'QUALITY_CHECK_FAILED';
    err.statusCode = 400;
    err.validation = validation;
    throw err;
  }

  const nextStatus = approveIfPassed && validation.passed ? 'approved' : null;
  const updatedArticle = updateArticleQualityAndStatus(db, sid, article.id, {
    qualityChecks: mergedChecks,
    status: nextStatus
  });

  return { validation, article: updatedArticle };
}
