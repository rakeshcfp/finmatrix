/**
 * Finmatrix News Intelligence — Phase 7: Modular CMS Publishing Integration
 * Supports WordPress REST API, Finmatrix Static Blog (articles/), and Generic
 * Authenticated REST APIs. Strictly blocks unapproved content, defaults to draft-first
 * publishing unless autoPublish is explicitly enabled, and guarantees idempotent retries.
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  getSiteById,
  getArticleById,
  getTopicById,
  listArticlesForSite,
  upsertNewsArticle,
  getDecryptedCredential,
  getOrCreatePublishingJob,
  updatePublishingJobResult,
  markArticlePublishOutcome,
  updateArticleQualityAndStatus,
  recordAutomationRunStart,
  recordAutomationRunFinish
} from './db.mjs';
import { resolvePublicSourceUrl } from './discovery.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const activePublishArticles = new Set();

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateEditorialCoverSvg({ site, headline, categoryLabel, pubDate }) {
  const safeBrand = escapeHtml(site.brandName || 'Finmatrix');
  const rawCat = String(categoryLabel || 'Personal Finance News').trim().slice(0, 26).toUpperCase();
  const safeCat = escapeHtml(rawCat);
  const words = String(headline || 'Personal Finance Update').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 34 && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
    if (lines.length === 2 && cur.length > 26) break;
  }
  if (cur && lines.length < 3) lines.push(cur);

  const titleTspans = lines.slice(0, 3).map((ln, idx) =>
    `<tspan x="72" dy="${idx === 0 ? 0 : 54}">${escapeHtml(ln)}</tspan>`
  ).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escapeHtml(headline)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#080c10"/>
      <stop offset="60%" stop-color="#0f1923"/>
      <stop offset="100%" stop-color="#092424"/>
    </linearGradient>
    <linearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#00d4aa"/>
      <stop offset="100%" stop-color="#0098ff"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <g stroke="#1b2a38" stroke-width="1" opacity="0.55">
    <line x1="0" y1="126" x2="1200" y2="126"/><line x1="0" y1="252" x2="1200" y2="252"/>
    <line x1="0" y1="378" x2="1200" y2="378"/><line x1="0" y1="504" x2="1200" y2="504"/>
    <line x1="200" y1="0" x2="200" y2="630"/><line x1="400" y1="0" x2="400" y2="630"/>
    <line x1="600" y1="0" x2="600" y2="630"/><line x1="800" y1="0" x2="800" y2="630"/>
    <line x1="1000" y1="0" x2="1000" y2="630"/>
  </g>
  <rect x="48" y="48" width="1104" height="534" rx="22" fill="#0d141c" fill-opacity="0.72" stroke="#1f3547" stroke-width="2"/>
  <path d="M 850 470 L 920 420 L 980 440 L 1060 330 L 1110 290" fill="none" stroke="url(#accentGrad)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="1110" cy="290" r="9" fill="#00d4aa"/>
  <rect x="72" y="88" width="280" height="36" rx="18" fill="#00d4aa" fill-opacity="0.14" stroke="#00d4aa" stroke-opacity="0.5"/>
  <text x="212" y="112" text-anchor="middle" fill="#00d4aa" font-family="system-ui,Segoe UI,sans-serif" font-size="14" font-weight="700" letter-spacing="1">${safeCat}</text>
  <text x="72" y="210" fill="#f1f5f9" font-family="system-ui,Segoe UI,sans-serif" font-size="44" font-weight="800">${titleTspans}</text>
  <line x1="72" y1="450" x2="540" y2="450" stroke="url(#accentGrad)" stroke-width="4" stroke-linecap="round"/>
  <text x="72" y="510" fill="#94a3b8" font-family="system-ui,Segoe UI,sans-serif" font-size="22" font-weight="600">${safeBrand} Plain-English News Brief &#x2022; ${escapeHtml(pubDate)}</text>
</svg>`;
}

function matchRelatedCalculatorCards({ headline = '', slug = '', category = '' }) {
  const hay = `${headline} ${slug} ${category}`.toLowerCase();
  const matches = [];
  const candidates = [
    {
      terms: ['mortgage', 'home', 'house', 'refinance'],
      badge: 'Real Estate',
      title: 'Mortgage & PITI Payment Calculator',
      description: 'Estimate your real monthly payment with taxes, home insurance, PMI, and extra principal.',
      label: 'Open Mortgage Calculator',
      url: '/calculators/mortgage-calculator.html',
      ogFallback: '/assets/og/mortgage-calculator.png'
    },
    {
      terms: ['mortgage', 'home', 'buy', 'rent', 'housing'],
      badge: 'Home Buying',
      title: 'Home Affordability Calculator',
      description: 'See what home price fits comfortably inside your household paycheck and down payment.',
      label: 'Check Home Affordability',
      url: '/calculators/home-affordability-calculator.html',
      ogFallback: '/assets/og/home-affordability-calculator.png'
    },
    {
      terms: ['rent', 'buy', 'homebuyer', 'housing'],
      badge: 'Housing Math',
      title: 'Rent vs. Buy Calculator',
      description: 'Compare the true multi-year cost of renting versus buying at today’s borrowing rates.',
      label: 'Compare Rent vs. Buy',
      url: '/calculators/rent-vs-buy-calculator.html',
      ogFallback: '/assets/og/rent-vs-buy-2025.png'
    },
    {
      terms: ['credit', 'apr', 'debt', 'loan', 'late fee'],
      badge: 'Debt Payoff',
      title: 'Debt Avalanche vs. Snowball Planner',
      description: 'Compare payoff timelines side by side and cut unnecessary credit card interest faster.',
      label: 'Open Debt Planner',
      url: '/calculators/debt-elimination-planner.html',
      ogFallback: '/assets/og/debt-elimination-planner.png'
    },
    {
      terms: ['credit score', 'fico', 'credit card'],
      badge: 'Credit & APR',
      title: 'Credit Card Payoff Calculator',
      description: 'See your debt-free date and total interest savings with higher monthly payments.',
      label: 'Calculate Credit Payoff',
      url: '/calculators/credit-card-payoff-calculator.html',
      ogFallback: '/assets/og/boost-credit-score-30-days.png'
    },
    {
      terms: ['401k', '401(k)', 'ira', 'retirement', 'social security'],
      badge: 'Retirement',
      title: 'Roth vs. Traditional IRA Calculator',
      description: 'Compare tax-free retirement withdrawals against upfront Traditional IRA deductions.',
      label: 'Compare IRA Options',
      url: '/calculators/roth-vs-traditional-ira-calculator.html',
      ogFallback: '/assets/og/roth-ira-vs-401k.png'
    },
    {
      terms: ['savings', 'hysa', 'apy', 'cd', 'fed', 'interest rate'],
      badge: 'Savings & Yield',
      title: 'High-Yield Savings vs. CD Calculator',
      description: 'Check flexible high-yield savings earnings against locked CD rates in seconds.',
      label: 'Compare Savings vs. CD',
      url: '/calculators/hysa-vs-cd-calculator.html',
      ogFallback: '/assets/og/hysa-vs-cd-2025.png'
    },
    {
      terms: ['tax', 'irs', 'paycheck', 'withholding', 'deduction'],
      badge: 'Paycheck & Tax',
      title: 'U.S. Take-Home Paycheck Calculator',
      description: 'Estimate your real paycheck after federal tax, FICA withholding, and pre-tax deductions.',
      label: 'Estimate Take-Home Pay',
      url: '/calculators/paycheck-calculator.html',
      ogFallback: '/assets/og/paycheck-calculator.png'
    }
  ];

  for (const item of candidates) {
    if (matches.length >= 2) break;
    if (item.terms.some((t) => hay.includes(t))) {
      matches.push(item);
    }
  }
  if (!matches.length) {
    matches.push({
      badge: 'Free Tools',
      title: 'Finmatrix Personal Finance Calculators',
      description: 'Run private, client-side mortgage, debt payoff, savings, and U.S. tax calculations anytime.',
      label: 'Explore All Calculators',
      url: '/calculators/',
      ogFallback: '/assets/og/50-30-20-rule-budgeting.png'
    });
  }
  return matches;
}

function withAssetVersion(webPath, overrideDir = null) {
  if (!webPath) return webPath;
  const clean = String(webPath).split('?')[0];
  const abs = overrideDir
    ? path.join(overrideDir, path.basename(clean))
    : path.join(ROOT_DIR, clean.replace(/^\//, ''));
  try {
    const ver = Math.floor(fs.statSync(abs).mtimeMs).toString(36);
    return `${clean}?v=${ver}`;
  } catch {
    return clean;
  }
}

const MAX_UPLOADED_ARTICLE_IMAGES = 3;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function detectImageTypeFromBuffer(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

export function saveUploadedArticleImages({
  db,
  siteId,
  articleId,
  images = [],
  newsImgDir = null
}) {
  const sid = Number(siteId);
  const aid = Number(articleId);
  const article = getArticleById(db, sid, aid);
  if (!article) {
    const err = new Error(`Article ${aid} not found for site ${sid}.`);
    err.statusCode = 404;
    throw err;
  }

  if (!Array.isArray(images)) {
    const err = new Error('images must be an array.');
    err.statusCode = 400;
    throw err;
  }
  if (images.length > MAX_UPLOADED_ARTICLE_IMAGES) {
    const err = new Error(`Maximum ${MAX_UPLOADED_ARTICLE_IMAGES} custom images allowed per article.`);
    err.statusCode = 400;
    throw err;
  }

  const targetDir = newsImgDir || path.join(ROOT_DIR, 'assets', 'news');
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
  const safeSlug = String(article.slug || `article-${article.id}`).replace(/[^a-z0-9-]/gi, '-');

  const staged = [];
  for (let i = 0; i < images.length; i++) {
    const item = images[i] || {};
    const caption = String(item.caption || '').trim().slice(0, 220);

    if (item.existingWebPath && !item.dataUrl) {
      const cleanRel = String(item.existingWebPath).split('?')[0];
      const existingAbs = path.join(ROOT_DIR, cleanRel.replace(/^\//, ''));
      if (fs.existsSync(existingAbs)) {
        const ext = path.extname(existingAbs).replace('.', '').toLowerCase() || 'png';
        staged.push({ buf: fs.readFileSync(existingAbs), ext, caption });
        continue;
      }
    }

    const rawDataUrl = String(item.dataUrl || '').trim();
    const match = rawDataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i);
    if (!match) {
      const err = new Error(`Image #${i + 1} must be a valid PNG, JPG, or WEBP data URL.`);
      err.statusCode = 400;
      throw err;
    }

    const buf = Buffer.from(match[2], 'base64');
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) {
      const err = new Error(`Image #${i + 1} exceeds 5 MB size limit or is empty.`);
      err.statusCode = 400;
      throw err;
    }

    const verifiedExt = detectImageTypeFromBuffer(buf);
    if (!verifiedExt) {
      const err = new Error(`Image #${i + 1} failed binary image signature verification (PNG/JPG/WEBP only).`);
      err.statusCode = 400;
      throw err;
    }

    staged.push({ buf, ext: verifiedExt, caption });
  }

  // Clean previous custom uploads & stale auto SVG for this slug before writing active slots 1..3
  for (const fname of fs.readdirSync(targetDir)) {
    if (fname.startsWith(`${safeSlug}-custom-`)) {
      try { fs.unlinkSync(path.join(targetDir, fname)); } catch {}
    }
  }
  if (staged.length > 0) {
    const autoSvg = path.join(targetDir, `${safeSlug}-hero.svg`);
    if (fs.existsSync(autoSvg)) {
      try { fs.unlinkSync(autoSvg); } catch {}
    }
  }

  const savedImages = [];
  for (let i = 0; i < staged.length; i++) {
    const slot = staged[i];
    const fileName = `${safeSlug}-custom-${i + 1}.${slot.ext}`;
    fs.writeFileSync(path.join(targetDir, fileName), slot.buf);
    savedImages.push({
      webPath: `/assets/news/${fileName}`,
      caption: slot.caption
    });
  }

  const updated = upsertNewsArticle(db, sid, {
    ...article,
    id: article.id,
    qualityChecks: {
      ...(article.qualityChecks || {}),
      uploadedImages: savedImages
    }
  });

  return { article: updated, uploadedImages: savedImages };
}

function resolveArticleVisuals({ site, article, topic, pubDate, writeAssets = false, newsImgDirOverride = null }) {
  const safeSlug = String(article.slug || `article-${article.id}`).replace(/[^a-z0-9-]/gi, '-');
  const categoryLabel = topic?.category || 'Personal Finance';
  const newsImgDir = newsImgDirOverride || path.join(ROOT_DIR, 'assets', 'news');

  const relatedCalcCards = matchRelatedCalculatorCards({
    headline: article.headline,
    slug: safeSlug,
    category: categoryLabel
  });

  // 1. User-uploaded custom images (max 3) always take priority and bypass automatic image rendering
  const rawUploaded = Array.isArray(article.qualityChecks?.uploadedImages)
    ? article.qualityChecks.uploadedImages.slice(0, MAX_UPLOADED_ARTICLE_IMAGES)
    : [];
  const validUploaded = rawUploaded.filter((u) => {
    if (!u?.webPath) return false;
    const fname = path.basename(String(u.webPath).split('?')[0]);
    const checkPath = newsImgDirOverride
      ? path.join(newsImgDirOverride, fname)
      : path.join(ROOT_DIR, String(u.webPath).split('?')[0].replace(/^\//, ''));
    return fs.existsSync(checkPath);
  });

  if (validUploaded.length > 0) {
    return {
      heroWebPath: withAssetVersion(validUploaded[0].webPath, newsImgDirOverride),
      heroCaption: validUploaded[0].caption || '',
      secondaryWebPath: validUploaded[1] ? withAssetVersion(validUploaded[1].webPath, newsImgDirOverride) : null,
      secondaryCaption: validUploaded[1]?.caption || '',
      tertiaryWebPath: validUploaded[2] ? withAssetVersion(validUploaded[2].webPath, newsImgDirOverride) : null,
      tertiaryCaption: validUploaded[2]?.caption || '',
      hasCustomUploads: true,
      relatedCalcCards,
      categoryLabel
    };
  }

  // 2. Fallback: existing PNG/JPG custom files in assets/news/, otherwise auto-render SVG only when no user image was uploaded
  const heroExts = [`${safeSlug}-hero.png`, `${safeSlug}.png`, `${safeSlug}-hero.jpg`, `${safeSlug}.webp`];
  let heroPath = heroExts.map((f) => path.join(newsImgDir, f)).find((p) => fs.existsSync(p));
  let heroWebPath = heroPath ? `/assets/news/${path.basename(heroPath)}` : null;

  if (!heroWebPath) {
    const svgRel = `/assets/news/${safeSlug}-hero.svg`;
    if (writeAssets) {
      if (!fs.existsSync(newsImgDir)) fs.mkdirSync(newsImgDir, { recursive: true });
      fs.writeFileSync(
        path.join(newsImgDir, `${safeSlug}-hero.svg`),
        generateEditorialCoverSvg({ site, headline: article.headline, categoryLabel, pubDate }),
        'utf8'
      );
      heroWebPath = svgRel;
    }
  }

  const secondaryFiles = [`${safeSlug}-budget.png`, `${safeSlug}-budget.jpg`, `${safeSlug}-2.png`, `${safeSlug}-2.jpg`, `${safeSlug}-secondary.png`, `${safeSlug}-secondary.jpg`];
  const secondaryPath = secondaryFiles.map((f) => path.join(newsImgDir, f)).find((p) => fs.existsSync(p));
  const secondaryWebPath = secondaryPath ? `/assets/news/${path.basename(secondaryPath)}` : null;

  if (!heroWebPath && relatedCalcCards.length && relatedCalcCards[0].ogFallback) {
    const ogRel = relatedCalcCards[0].ogFallback.replace(/^\//, '');
    if (fs.existsSync(path.join(ROOT_DIR, ogRel))) {
      heroWebPath = relatedCalcCards[0].ogFallback;
    }
  }

  return {
    heroWebPath: withAssetVersion(heroWebPath || '/assets/og/articles.png', newsImgDirOverride),
    heroCaption: '',
    secondaryWebPath: withAssetVersion(secondaryWebPath, newsImgDirOverride),
    secondaryCaption: '',
    tertiaryWebPath: null,
    tertiaryCaption: '',
    hasCustomUploads: false,
    relatedCalcCards,
    categoryLabel
  };
}

function sanitizeGoogleNewsLinksInHtml(rawHtml, fallbackSourceName = '') {
  return String(rawHtml || '').replace(
    /<a\b([^>]*?)href=(["'])(https?:\/\/news\.google\.com\/rss\/articles\/[^"']+)\2([^>]*)>([\s\S]*?)<\/a>/gi,
    (_, before, quote, gUrl, after, inner) => {
      const plainLabel = inner.replace(/<[^>]+>/g, '').trim() || fallbackSourceName;
      const resolved = resolvePublicSourceUrl(gUrl, plainLabel);
      if (resolved) {
        return `<a${before}href=${quote}${escapeHtml(resolved)}${quote}${after}>${inner}</a>`;
      }
      return `<span>${inner}</span>`;
    }
  );
}

function buildSectionIdsAndToc(rawBodyHtml) {
  const tocItems = [];
  let idx = 0;
  const enhancedHtml = String(rawBodyHtml || '').replace(
    /<section\b([^>]*)>\s*<h2>([\s\S]*?)<\/h2>/gi,
    (_, attrs, h2Inner) => {
      idx += 1;
      const plainTitle = h2Inner.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
      const id = `sec-${idx}-${plainTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
      tocItems.push({ id, text: plainTitle });
      const hasClass = /\bclass\s*=/.test(attrs);
      const nextAttrs = hasClass
        ? attrs.replace(/\bclass=(['"])([^'"]*)\1/, 'class=$1$2 article-section$1')
        : `${attrs} class="article-section"`;
      return `<section id="${id}"${nextAttrs}><h2>${h2Inner}</h2>`;
    }
  );
  return { enhancedHtml, tocItems };
}

function buildStaticNewsArticleHtml({ site, article, topic = null, payload, writeAssets = false, newsImgDir = null }) {
  const pubDate = (article.publishedAt || new Date().toISOString()).slice(0, 10);
  const modDate = (article.updatedAt || article.publishedAt || new Date().toISOString()).slice(0, 10);
  const canonical = payload.canonicalUrl || `${site.websiteUrl.replace(/\/$/, '')}/articles/${article.slug}.html`;
  const visuals = resolveArticleVisuals({ site, article, topic, pubDate, writeAssets, newsImgDirOverride: newsImgDir });
  const domain = site.websiteUrl.replace(/\/$/, '');
  const fullCoverUrl = `${domain}${visuals.heroWebPath}`;

  const wordEstimate = String(article.bodyHtml || '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  const readMins = Math.max(3, Math.ceil(wordEstimate / 190));

  const sanitizedBody = sanitizeGoogleNewsLinksInHtml(
    article.bodyHtml || `<p>${escapeHtml(article.intro)}</p>`,
    topic?.sourceName || ''
  );
  const { enhancedHtml, tocItems } = buildSectionIdsAndToc(sanitizedBody);

  const rawCaption = String(visuals.heroCaption || article.suggestedImagePrompt || '').trim();
  const safeCaption = (!rawCaption || /^https?:\/\//i.test(rawCaption))
    ? `${article.headline} — Plain-English U.S. Personal Finance Illustration`
    : rawCaption;

  const heroFigureHtml = `<figure class="news-figure">
      <img src="${escapeHtml(visuals.heroWebPath)}" alt="${escapeHtml(article.headline)}" loading="eager" />
      <figcaption>${escapeHtml(safeCaption)}</figcaption>
    </figure>`;

  const secondaryFigureHtml = visuals.secondaryWebPath
    ? `<figure class="news-figure">
        <img src="${escapeHtml(visuals.secondaryWebPath)}" alt="${escapeHtml(visuals.secondaryCaption || `Visual breakdown for ${article.headline}`)}" decoding="async" />
        <figcaption>${escapeHtml(visuals.secondaryCaption || 'Practical budgeting & planning takeaways for everyday U.S. households.')}</figcaption>
      </figure>`
    : '';

  const tertiaryFigureHtml = visuals.tertiaryWebPath
    ? `<figure class="news-figure">
        <img src="${escapeHtml(visuals.tertiaryWebPath)}" alt="${escapeHtml(visuals.tertiaryCaption || `Household summary graphic for ${article.headline}`)}" decoding="async" />
        <figcaption>${escapeHtml(visuals.tertiaryCaption || 'Key financial comparison for U.S. readers.')}</figcaption>
      </figure>`
    : '';

  const relatedVisualCardsHtml = visuals.relatedCalcCards.length
    ? `<section id="visual-calculators" class="article-section">
        <h2>Interactive Visual Calculators to Check Your Numbers</h2>
        <div class="news-visual-grid">
          ${visuals.relatedCalcCards.map((c) => `
            <a href="${escapeHtml(c.url)}" class="news-visual-card">
              <div class="news-calc-top">
                <span class="news-calc-badge">${escapeHtml(c.badge)}</span>
                <span class="news-calc-chip">Free Tool</span>
              </div>
              <h3 class="news-calc-title">${escapeHtml(c.title)}</h3>
              <p class="news-calc-desc">${escapeHtml(c.description)}</p>
              <span class="news-calc-cta">${escapeHtml(c.label)} &rarr;</span>
            </a>`).join('')}
        </div>
      </section>`
    : '';

  // Insert hero visual right after the opening lead paragraph and secondary illustration before Background/Why section
  let composedBody = enhancedHtml;
  if (/<\/p>/i.test(composedBody)) {
    composedBody = composedBody.replace(/<\/p>/i, `</p>\n${heroFigureHtml}`);
  } else {
    composedBody = `${heroFigureHtml}\n${composedBody}`;
  }
  if (secondaryFigureHtml) {
    if (/<h2>\s*Background/i.test(composedBody)) {
      composedBody = composedBody.replace(/<section([^>]*)>\s*<h2>(\s*Background)/i, `${secondaryFigureHtml}\n<section$1><h2>$2`);
    } else {
      composedBody += `\n${secondaryFigureHtml}`;
    }
  }
  if (tertiaryFigureHtml) {
    if (/<h2>\s*Key Takeaways/i.test(composedBody)) {
      composedBody = composedBody.replace(/<section([^>]*)>\s*<h2>(\s*Key Takeaways)/i, `${tertiaryFigureHtml}\n<section$1><h2>$2`);
    } else {
      composedBody += `\n${tertiaryFigureHtml}`;
    }
  }
  composedBody += `\n${relatedVisualCardsHtml}`;

  const tocHtml = tocItems.map((item) => `
    <li><a href="#${escapeHtml(item.id)}" class="toc-link">${escapeHtml(item.text)}</a></li>`
  ).join('\n');

  const schemaGraph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${domain}/` },
          { '@type': 'ListItem', position: 2, name: 'Guides', item: `${domain}/articles/` },
          { '@type': 'ListItem', position: 3, name: article.headline, item: canonical }
        ]
      },
      {
        '@type': 'NewsArticle',
        '@id': `${canonical}#article`,
        headline: article.seoTitle || article.headline,
        description: payload.metaDescription,
        image: [fullCoverUrl],
        datePublished: article.publishedAt || new Date().toISOString(),
        dateModified: article.updatedAt || new Date().toISOString(),
        inLanguage: 'en-US',
        mainEntityOfPage: canonical,
        author: {
          '@type': 'Organization',
          name: `${site.brandName} Financial Research Desk`,
          url: domain
        },
        publisher: {
          '@type': 'Organization',
          name: site.brandName,
          url: domain
        },
        citation: (article.sourceCitations || [])
          .map((c) => resolvePublicSourceUrl(c.url, c.sourceName))
          .filter(Boolean)
      }
    ]
  };

  return `<!DOCTYPE html>
<html lang="${escapeHtml(site.preferredLanguage || 'en')}" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">

<title>${escapeHtml(payload.metaTitle)} | ${escapeHtml(site.brandName)}</title>
<meta name="description" content="${escapeHtml(payload.metaDescription)}">
<meta name="keywords" content="${escapeHtml([article.focusKeyword, ...(article.relatedKeywords || [])].filter(Boolean).join(', '))}">
<meta name="author" content="${escapeHtml(site.brandName)} Financial Research Desk">
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">

<link rel="stylesheet" href="/css/style.css?v=20261230_3">
<link rel="stylesheet" href="/css/blog.css?v=20261230_3">

<meta property="og:type" content="article">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta property="og:site_name" content="${escapeHtml(site.brandName)}">
<meta property="og:title" content="${escapeHtml(article.headline)}">
<meta property="og:description" content="${escapeHtml(payload.metaDescription)}">
<meta property="og:image" content="${escapeHtml(fullCoverUrl)}">
<meta property="article:published_time" content="${escapeHtml(article.publishedAt || pubDate)}">
<meta property="article:section" content="${escapeHtml(visuals.categoryLabel)}">

<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(article.headline)}">
<meta name="twitter:description" content="${escapeHtml(payload.metaDescription)}">
<meta name="twitter:image" content="${escapeHtml(fullCoverUrl)}">

<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="theme-color" content="#0d1117">

<script type="application/ld+json">${JSON.stringify(schemaGraph)}</script>
</head>
<body>

<nav>
  <a href="/" class="nav-logo">${escapeHtml(site.brandName)} <span class="nav-logo-badge">PRO</span></a>
  <div class="nav-links">
    <a href="/">🏠 Home</a>
    <a href="/calculators/">🧮 Calculators</a>
    <a href="/articles/" class="active">📖 Articles</a>
    <a href="/downloads/">📥 Free Downloads</a>
    <a href="/about.html">About</a>
    <a href="/contact.html">Contact</a>
    <button class="theme-toggle theme-toggle-btn" onclick="toggleTheme()">☀️ Light Mode</button>
    <a href="/calculators/" class="nav-cta">Explore Tools →</a>
  </div>
  <button class="menu-btn" onclick="toggleMobileMenu()">☰ Menu</button>
</nav>

<div class="blog-page">
  <div class="breadcrumb" style="margin-bottom:24px;">
    <a href="/">Home</a> <span class="sep">/</span>
    <a href="/articles/">Guides</a> <span class="sep">/</span>
    <span>${escapeHtml(article.headline)}</span>
  </div>

  <header class="article-header">
    <span class="article-meta-badge">📰 ${escapeHtml(visuals.categoryLabel)}</span>
    <h1 class="article-title">${escapeHtml(article.headline)}</h1>
    <p class="article-excerpt">${escapeHtml(article.shortDescription || payload.metaDescription)}</p>

    <div class="article-byline">
      <img src="/assets/icons/favicon.svg" alt="${escapeHtml(site.brandName)}" class="author-avatar" />
      <div>
        <strong>${escapeHtml(site.brandName)} Editorial Desk</strong> &bull; <span>Plain-English U.S. Personal Finance</span>
      </div>
      <div>&bull;</div>
      <time datetime="${escapeHtml(pubDate)}">Updated ${escapeHtml(modDate)}</time>
      <div>&bull;</div>
      <span>⏱️ ${readMins} min read</span>
    </div>
  </header>

  <div class="article-grid">
    <aside class="toc-sidebar">
      <div class="toc-title"><span>📑</span> <span>Table of Contents</span></div>
      <ul class="toc-list">
        ${tocHtml}
        <li><a href="#visual-calculators" class="toc-link">Interactive Calculators</a></li>
      </ul>
    </aside>

    <main class="article-content">
      ${composedBody}
    </main>
  </div>
</div>

<footer style="background:var(--bg2);border-top:1px solid var(--border);padding:60px 20px 40px 20px;margin-top:80px;text-align:center;">
  <div style="max-width:1100px;margin:0 auto;">
    <p style="font-family:var(--font-heading);font-size:20px;font-weight:700;color:var(--text);margin-bottom:12px;">${escapeHtml(site.brandName)} Financial Research Desk</p>
    <p style="font-size:14px;color:var(--text-muted);max-width:680px;margin:0 auto 24px auto;line-height:1.6;">
      Free, privacy-first personal finance calculators, debt payoff engines, and plain-English financial guides for everyday Americans.
    </p>
    <div style="display:flex;justify-content:center;gap:20px;flex-wrap:wrap;font-size:13px;color:var(--text-muted);margin-bottom:28px;">
      <a href="/calculators/" style="color:var(--text-muted);text-decoration:none;">Calculators</a>
      <a href="/articles/" style="color:var(--text-muted);text-decoration:none;">Educational Guides</a>
      <a href="/editorial-policy.html" style="color:var(--text-muted);text-decoration:none;">Editorial Policy</a>
      <a href="/privacy-policy.html" style="color:var(--text-muted);text-decoration:none;">Privacy Policy</a>
      <a href="/terms-of-service.html" style="color:var(--text-muted);text-decoration:none;">Terms of Service</a>
      <a href="/disclaimer.html" style="color:var(--text-muted);text-decoration:none;">Financial Disclaimer</a>
      <a href="/contact.html" style="color:var(--text-muted);text-decoration:none;">Contact</a>
    </div>
    <p style="font-size:12px;color:#64748b;">
      &copy; 2026 ${escapeHtml(site.brandName)}. For informational and educational purposes only. Not licensed investment, legal, or tax advice.
    </p>
  </div>
</footer>

<script src="/js/main.js"></script>
<script src="/js/lead-capture.js?v=20261106_v3"></script>
<script>
document.addEventListener('DOMContentLoaded', () => {
  const tocLinks = document.querySelectorAll('.toc-link');
  const sections = document.querySelectorAll('.article-section');
  function onScroll() {
    let currentId = '';
    const scrollPos = window.scrollY + 140;
    sections.forEach((sec) => {
      if (sec.offsetTop <= scrollPos) currentId = sec.getAttribute('id');
    });
    tocLinks.forEach((link) => {
      link.classList.toggle('active', link.getAttribute('href') === '#' + currentId);
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
});
</script>
</body>
</html>
`;
}

function syncNewsCardsIntoArticlesHub(db, siteId) {
  const hubPath = path.join(ROOT_DIR, 'articles', 'index.html');
  if (!fs.existsSync(hubPath)) return;

  const publishedNews = listArticlesForSite(db, siteId).filter((a) => a.status === 'published');
  let hubHtml = fs.readFileSync(hubPath, 'utf8');

  // Remove any previously injected news cards block before re-injecting cleanly
  hubHtml = hubHtml.replace(/<!-- NEWS_INTELLIGENCE_CARDS_START -->[\s\S]*?<!-- NEWS_INTELLIGENCE_CARDS_END -->\s*/g, '');

  if (!publishedNews.length) {
    fs.writeFileSync(hubPath, hubHtml, 'utf8');
    return;
  }

  const cardsHtml = publishedNews.map((a) => {
    const safeSlug = String(a.slug).replace(/[^a-z0-9-]/gi, '-');
    return `<!-- NEWS_INTELLIGENCE_CARDS_START -->
    <article style="background:var(--bg2);border:1px solid var(--border);border-radius:var(--radius);padding:24px;display:flex;flex-direction:column;justify-content:space-between;text-align:left;">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;padding:4px 10px;background:rgba(0,212,170,0.12);color:var(--accent);border-radius:999px;">
            📰 Personal Finance News
          </span>
          <span style="font-size:12px;color:var(--text-muted);">${escapeHtml((a.publishedAt || a.updatedAt || '').slice(0, 10))}</span>
        </div>
        <h2 style="font-family:var(--font-heading);font-size:1.35rem;font-weight:700;color:var(--text);margin-bottom:10px;line-height:1.3;">
          <a href="/articles/${safeSlug}.html" style="color:var(--text);text-decoration:none;">${escapeHtml(a.headline)}</a>
        </h2>
        <p style="font-size:14px;color:var(--text-muted);line-height:1.6;margin-bottom:20px;">
          ${escapeHtml(a.shortDescription || a.metaDescription || '')}
        </p>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding-top:16px;border-top:1px solid var(--border-subtle);font-size:12px;color:var(--text-muted);">
        <span>By Finmatrix Editorial Desk</span>
        <a href="/articles/${safeSlug}.html" style="color:var(--accent);text-decoration:none;font-weight:700;">Read Brief &rarr;</a>
      </div>
    </article><!-- NEWS_INTELLIGENCE_CARDS_END -->`;
  }).join('\n');

  const gridAnchor = '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(320px, 1fr));gap:28px;">';
  if (hubHtml.includes(gridAnchor)) {
    hubHtml = hubHtml.replace(gridAnchor, `${gridAnchor}\n${cardsHtml}`);
    fs.writeFileSync(hubPath, hubHtml, 'utf8');
  }
}

async function publishWordPressRest({ db, site, job, payload, keyPath, fetchImpl }) {
  const rawCreds = getDecryptedCredential(db, { siteId: site.id, provider: 'wordpress_credentials', keyPath })
    || getDecryptedCredential(db, { siteId: 0, provider: 'wordpress_credentials', keyPath });
  if (!rawCreds || !rawCreds.includes(':')) {
    const err = new Error('WordPress credentials (username:application_password) not found in Settings & Vault.');
    err.code = 'MISSING_CMS_CREDENTIALS';
    err.statusCode = 400;
    throw err;
  }

  const base = site.websiteUrl.replace(/\/$/, '');
  const endpoint = job.remotePostId
    ? `${base}/wp-json/wp/v2/posts/${encodeURIComponent(job.remotePostId)}`
    : `${base}/wp-json/wp/v2/posts`;

  const authHeader = `Basic ${Buffer.from(rawCreds, 'utf8').toString('base64')}`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': authHeader,
      'X-Idempotency-Key': job.idempotencyKey
    },
    body: JSON.stringify({
      title: payload.title,
      content: payload.html,
      slug: payload.slug,
      status: payload.status,
      excerpt: payload.metaDescription,
      meta: {
        _yoast_wpseo_title: payload.metaTitle,
        _yoast_wpseo_metadesc: payload.metaDescription,
        rank_math_title: payload.metaTitle,
        rank_math_description: payload.metaDescription,
        _finmatrix_canonical_url: payload.canonicalUrl
      }
    }),
    signal: AbortSignal.timeout(15000)
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`WordPress REST HTTP ${res.status}: ${text.slice(0, 220)}`);
  }
  const data = JSON.parse(text);
  return {
    remotePostId: String(data.id || job.remotePostId || ''),
    remoteUrl: String(data.link || payload.canonicalUrl || ''),
    response: { id: data.id, status: data.status, link: data.link }
  };
}

async function publishGenericRest({ db, site, job, payload, keyPath, fetchImpl }) {
  const rawSecret = getDecryptedCredential(db, { siteId: site.id, provider: 'generic_cms_token', keyPath })
    || getDecryptedCredential(db, { siteId: 0, provider: 'generic_cms_token', keyPath });
  if (!rawSecret) {
    const err = new Error('Generic CMS Bearer token not found in Settings & Vault.');
    err.code = 'MISSING_CMS_CREDENTIALS';
    err.statusCode = 400;
    throw err;
  }

  let token = rawSecret.trim();
  let endpoint = `${site.websiteUrl.replace(/\/$/, '')}/api/articles`;
  if (token.startsWith('{')) {
    try {
      const cfg = JSON.parse(token);
      if (cfg.endpointUrl) endpoint = cfg.endpointUrl;
      if (cfg.token) token = cfg.token;
    } catch {}
  }

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'X-Idempotency-Key': job.idempotencyKey
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Generic CMS HTTP ${res.status}: ${text.slice(0, 220)}`);
  }
  let data = {};
  try { data = JSON.parse(text); } catch {}
  return {
    remotePostId: String(data.id || data.postId || job.remotePostId || payload.slug),
    remoteUrl: String(data.url || data.link || payload.canonicalUrl || ''),
    response: data
  };
}

async function publishFinmatrixStatic({ db, site, article, topic, payload, outputDir = null, draftsDir = null, newsImgDir = null }) {
  const isCustomTestOut = Boolean(outputDir || draftsDir);
  const html = buildStaticNewsArticleHtml({
    site,
    article,
    topic,
    payload,
    writeAssets: !isCustomTestOut && payload.status === 'publish',
    newsImgDir
  });
  const safeSlug = String(article.slug || `article-${article.id}`).replace(/[^a-z0-9-]/gi, '-');

  if (payload.status === 'draft') {
    const dir = draftsDir || path.join(ROOT_DIR, 'data', 'news-drafts', String(site.id));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const draftPath = path.join(dir, `${safeSlug}.html`);
    fs.writeFileSync(draftPath, html, 'utf8');
    return {
      remotePostId: `draft-file:${safeSlug}`,
      remoteUrl: `local://data/news-drafts/${site.id}/${safeSlug}.html`,
      response: { mode: 'draft', filePath: draftPath }
    };
  }

  const pubDir = outputDir || path.join(ROOT_DIR, 'articles');
  if (!fs.existsSync(pubDir)) fs.mkdirSync(pubDir, { recursive: true });
  const filePath = path.join(pubDir, `${safeSlug}.html`);
  fs.writeFileSync(filePath, html, 'utf8');

  const publicUrl = `${site.websiteUrl.replace(/\/$/, '')}/articles/${safeSlug}.html`;
  return {
    remotePostId: `static:${safeSlug}`,
    remoteUrl: publicUrl,
    response: { mode: 'publish', filePath, url: publicUrl }
  };
}

const ADAPTER_RUNNERS = {
  wordpress: publishWordPressRest,
  generic_rest: publishGenericRest,
  finmatrix_static: publishFinmatrixStatic
};

export function scheduleArticleForPublishing({ db, siteId, articleId, scheduledFor, adapter = null }) {
  const sid = Number(siteId);
  const site = getSiteById(db, sid);
  const article = getArticleById(db, sid, articleId);
  if (!site || !article) throw new Error(`Article ${articleId} not found.`);

  if (!['approved', 'scheduled', 'failed'].includes(article.status) || !article.qualityChecks?.approvedAt) {
    const err = new Error('Only editorially approved articles can be scheduled for publishing.');
    err.code = 'UNAPPROVED_ARTICLE';
    err.statusCode = 400;
    throw err;
  }

  const targetAdapter = adapter || site.publishingPreferences?.adapter || 'finmatrix_static';
  const targetStatus = site.publishingPreferences?.autoPublish === true ? 'publish' : 'draft';
  const job = getOrCreatePublishingJob(db, {
    siteId: sid,
    articleId: article.id,
    targetAdapter,
    targetStatus,
    scheduledFor: scheduledFor || new Date().toISOString()
  });

  const updatedArticle = updateArticleQualityAndStatus(db, sid, article.id, { status: 'scheduled' });
  return { job, article: updatedArticle };
}

export async function publishApprovedArticle({
  db,
  siteId,
  articleId,
  adapter = null,
  targetStatus = 'draft',
  triggerMode = 'manual',
  allowPublicOverride = false,
  keyPath,
  fetchImpl = globalThis.fetch,
  outputDir = null,
  draftsDir = null,
  newsImgDir = null
}) {
  const sid = Number(siteId);
  const aid = Number(articleId);
  const lockKey = `${sid}:${aid}`;

  if (activePublishArticles.has(lockKey)) {
    const err = new Error('A publishing job is already running for this article.');
    err.statusCode = 409;
    throw err;
  }

  const site = getSiteById(db, sid);
  const article = getArticleById(db, sid, aid);
  if (!site || !article) throw new Error(`Article ${aid} not found for site ${sid}.`);

  // Non-negotiable gate: NEVER publish unapproved articles
  if (!['approved', 'scheduled', 'failed', 'published'].includes(article.status) || !article.qualityChecks?.approvedAt) {
    const err = new Error('Unapproved content blocked: pass Phase 6 Editorial Quality Check & Approval first.');
    err.code = 'UNAPPROVED_ARTICLE';
    err.statusCode = 400;
    throw err;
  }

  // Enforce automatic public publishing safety default
  const autoEnabled = site.publishingPreferences?.autoPublish === true;
  let resolvedStatus = targetStatus === 'publish' ? 'publish' : 'draft';
  if (resolvedStatus === 'publish' && triggerMode === 'scheduled' && !autoEnabled) {
    resolvedStatus = 'draft';
  } else if (resolvedStatus === 'publish' && !autoEnabled && !allowPublicOverride) {
    const err = new Error('Automatic public publishing is disabled by default for this website. Publish as Draft or enable public publishing explicitly.');
    err.code = 'AUTO_PUBLISH_DISABLED';
    err.statusCode = 403;
    throw err;
  }

  const targetAdapter = adapter || site.publishingPreferences?.adapter || 'finmatrix_static';
  const runner = ADAPTER_RUNNERS[targetAdapter];
  if (!runner) {
    throw new Error(`Unsupported publishing adapter: ${targetAdapter}`);
  }

  activePublishArticles.add(lockKey);
  const job = getOrCreatePublishingJob(db, {
    siteId: sid,
    articleId: aid,
    targetAdapter,
    targetStatus: resolvedStatus
  });

  // Guard against creating duplicate published posts when already succeeded
  if (job.status === 'success' && job.targetStatus === resolvedStatus && job.remotePostId && triggerMode === 'scheduled') {
    activePublishArticles.delete(lockKey);
    return { skippedDuplicate: true, job, article };
  }

  const runId = recordAutomationRunStart(db, sid, 'publishing', triggerMode);
  const topic = article.topicId ? getTopicById(db, sid, article.topicId) : null;

  const payload = {
    title: article.headline,
    html: article.bodyHtml,
    slug: article.slug,
    metaTitle: article.seoTitle || article.headline,
    metaDescription: article.metaDescription || article.shortDescription,
    featuredImage: article.suggestedImagePrompt || '',
    categories: [topic?.category || 'News'].filter(Boolean),
    tags: article.relatedKeywords || [],
    canonicalUrl: article.canonicalUrl || `${site.websiteUrl.replace(/\/$/, '')}/articles/${article.slug}.html`,
    status: resolvedStatus,
    idempotencyKey: job.idempotencyKey,
    existingRemotePostId: job.remotePostId || ''
  };

  try {
    const result = await runner({ db, site, article, topic, job, payload, keyPath, fetchImpl, outputDir, draftsDir, newsImgDir });

    const updatedJob = updatePublishingJobResult(db, job.id, {
      status: 'success',
      targetStatus: resolvedStatus,
      remotePostId: result.remotePostId,
      remoteUrl: result.remoteUrl,
      response: result.response,
      errorMessage: ''
    });

    const nextArticleStatus = resolvedStatus === 'publish' ? 'published' : 'approved';
    const updatedArticle = markArticlePublishOutcome(db, sid, aid, {
      articleStatus: nextArticleStatus,
      canonicalUrl: resolvedStatus === 'publish' ? result.remoteUrl : '',
      publishedAt: resolvedStatus === 'publish' ? new Date().toISOString() : null
    });

    if (targetAdapter === 'finmatrix_static' && resolvedStatus === 'publish' && !outputDir) {
      try {
        syncNewsCardsIntoArticlesHub(db, sid);
        execFileSync(process.execPath, ['scripts/build-sitemap.js'], { cwd: ROOT_DIR, stdio: 'ignore' });
        execFileSync(process.execPath, ['scripts/build-morning-dashboard.mjs'], { cwd: ROOT_DIR, stdio: 'ignore' });
      } catch {}
    }

    recordAutomationRunFinish(db, runId, {
      status: 'completed',
      itemsProcessed: 1,
      summary: {
        stage: 'publishing',
        adapter: targetAdapter,
        targetStatus: resolvedStatus,
        articleId: aid,
        remotePostId: updatedJob.remotePostId,
        remoteUrl: updatedJob.remoteUrl
      }
    });

    return { skippedDuplicate: false, job: updatedJob, article: updatedArticle };
  } catch (err) {
    updatePublishingJobResult(db, job.id, {
      status: 'failed',
      targetStatus: resolvedStatus,
      response: { error: err.message },
      errorMessage: err.message
    });
    updateArticleQualityAndStatus(db, sid, aid, { status: 'failed' });

    recordAutomationRunFinish(db, runId, {
      status: 'failed',
      itemsProcessed: 0,
      summary: { stage: 'publishing', adapter: targetAdapter, articleId: aid },
      errorMessage: err.message
    });
    throw err;
  } finally {
    activePublishArticles.delete(lockKey);
  }
}
