/**
 * Finmatrix News Intelligence — Phase 4: Duplicate Prevention & Content Memory
 * Compares candidate topics against published articles, newsroom drafts, static
 * site blog articles (for Finmatrix), canonical/source URLs, and previously approved
 * or drafted discovered topics. Supports "update_suggested" when a published article
 * already covers the evergreen entity/topic.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { listArticlesForSite, listTopicsForSite } from './db.mjs';
import { canonicalizeUrl } from './discovery.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'what', 'how',
  'why', 'are', 'was', 'were', 'will', 'can', 'new', 'now', 'all', 'into',
  'about', 'over', 'after', 'before', 'between', 'guide', 'calc', 'calculator',
  'best', 'top', 'here', 'more', 'most', 'you', 'our', 'their', 'they', 'has',
  'have', 'had', 'says', 'said', 'amid', 'over', 'could', 'would', 'should'
]);

const IMPORTANT_SHORT_TOKENS = new Set(['fed', 'irs', 'apr', 'apy', 'ira', 'hsa', 'ssa', 'cpi', 'sec', 'fdic', 'debt', 'tax']);

export function tokenizeForSimilarity(text) {
  const words = String(text || '')
    .toLowerCase()
    .replace(/401\s*\(?\s*k\s*\)?/g, '401k')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => !STOPWORDS.has(w) && (w.length >= 3 || IMPORTANT_SHORT_TOKENS.has(w)));
  return Array.from(new Set(words));
}

export function computeSimilarityScore(textA, textB) {
  const aTokens = tokenizeForSimilarity(textA);
  const bTokens = tokenizeForSimilarity(textB);
  if (!aTokens.length || !bTokens.length) return 0;

  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union > 0 ? shared / union : 0;

  // Give extra weight to containment when one title is shorter than the other
  const containment = shared / Math.min(setA.size, setB.size);
  return Number((0.6 * jaccard + 0.4 * containment).toFixed(3));
}

export function loadStaticFinmatrixArticles(blogTsPath = path.join(ROOT_DIR, 'src', 'data', 'blogArticles.ts')) {
  if (!fs.existsSync(blogTsPath)) return [];
  const raw = fs.readFileSync(blogTsPath, 'utf8');
  const results = [];
  // Parse article blocks inside BLOG_ARTICLES = { "slug": { ... } }
  const blockRegex = /"([a-z0-9-]+)":\s*\{\s*"slug":\s*"([^"]+)",\s*"title":\s*"([^"]+)"[\s\S]*?"primary":\s*"([^"]*)"/g;
  let m;
  while ((m = blockRegex.exec(raw)) !== null) {
    results.push({
      id: null,
      staticBlog: true,
      slug: m[2],
      headline: m[3],
      focusKeyword: m[4],
      canonicalUrl: `https://finmatrix.cloud/articles/${m[2]}.html`,
      sourceCitations: [],
      status: 'published'
    });
  }
  return results;
}

export function checkTopicDuplicates({ db, site, topic, staticArticlesOverride = null }) {
  const existingArticles = [...listArticlesForSite(db, site.id)];
  if (Array.isArray(staticArticlesOverride)) {
    existingArticles.push(...staticArticlesOverride);
  } else if (site.slug === 'finmatrix') {
    existingArticles.push(...loadStaticFinmatrixArticles());
  }

  const candidateUrl = canonicalizeUrl(topic.canonicalUrl || topic.sourceUrl || '');
  const candidateText = `${topic.headline || ''} ${(topic.relatedKeywords || []).join(' ')}`;

  let bestMatch = null;

  // 1. Check existing news_articles & static blog posts
  for (const art of existingArticles) {
    const artCanonical = canonicalizeUrl(art.canonicalUrl || '');
    const citationUrls = (art.sourceCitations || []).map((c) => canonicalizeUrl(c.url || c)).filter(Boolean);
    const exactUrlMatch = Boolean(candidateUrl && (artCanonical === candidateUrl || citationUrls.includes(candidateUrl)));

    const artText = `${art.headline || ''} ${art.focusKeyword || ''}`;
    const sim = exactUrlMatch ? 1.0 : computeSimilarityScore(candidateText, artText);

    if (!bestMatch || sim > bestMatch.similarity) {
      bestMatch = {
        type: 'article',
        articleId: art.id || null,
        headline: art.headline,
        slug: art.slug,
        status: art.status,
        exactUrlMatch,
        similarity: sim
      };
    }
  }

  // 2. Check active/previously drafted or approved topics in memory
  const priorTopics = listTopicsForSite(db, site.id, { limit: 300 }).filter(
    (other) => other.id !== topic.id && ['approved', 'drafted', 'saved'].includes(other.status)
  );
  for (const other of priorTopics) {
    const otherCanonical = canonicalizeUrl(other.canonicalUrl || other.sourceUrl || '');
    const exactUrlMatch = Boolean(candidateUrl && otherCanonical === candidateUrl);
    const sim = exactUrlMatch ? 1.0 : computeSimilarityScore(candidateText, `${other.headline} ${(other.relatedKeywords || []).join(' ')}`);

    if (!bestMatch || sim > bestMatch.similarity) {
      bestMatch = {
        type: 'topic',
        articleId: other.matchedArticleId || null,
        headline: other.headline,
        status: other.status,
        exactUrlMatch,
        similarity: sim
      };
    }
  }

  if (!bestMatch || (!bestMatch.exactUrlMatch && bestMatch.similarity < 0.38)) {
    return {
      duplicateStatus: 'clear',
      duplicateReason: '',
      matchedArticleId: null,
      similarity: bestMatch ? bestMatch.similarity : 0,
      overlapPenalty: 0
    };
  }

  const pct = Math.round(bestMatch.similarity * 100);
  if (bestMatch.type === 'article' && bestMatch.status === 'published' && (bestMatch.exactUrlMatch || bestMatch.similarity >= 0.62)) {
    return {
      duplicateStatus: 'update_suggested',
      duplicateReason: `Matches published article "${bestMatch.headline}" (${pct}% overlap). Update the existing piece if there is a material new development.`,
      matchedArticleId: bestMatch.articleId,
      similarity: bestMatch.similarity,
      overlapPenalty: 25
    };
  }

  if (bestMatch.exactUrlMatch || bestMatch.similarity >= 0.65) {
    return {
      duplicateStatus: 'duplicate_draft',
      duplicateReason: `High overlap (${pct}%) with active ${bestMatch.status} ${bestMatch.type} "${bestMatch.headline}". Avoid generating duplicate coverage.`,
      matchedArticleId: bestMatch.articleId,
      similarity: bestMatch.similarity,
      overlapPenalty: 35
    };
  }

  return {
    duplicateStatus: 'overlap',
    duplicateReason: `Partial overlap (${pct}%) with "${bestMatch.headline}". Focus strictly on net-new updates or fresh facts.`,
    matchedArticleId: bestMatch.articleId,
    similarity: bestMatch.similarity,
    overlapPenalty: 12
  };
}
