/**
 * Finmatrix Programmatic SEO Blog Engine
 * Reads strongly-typed articles from src/data/blogArticles.ts
 * Generates high-performance, mobile-responsive HTML pages with Schema.org JSON-LD,
 * Sticky Table of Contents, Lead Capture Embeds, and FAQ accordions.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { BLOG_ARTICLES } from '../src/data/blogArticles.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ARTICLES_DIR = path.join(ROOT_DIR, 'articles');

const siteConfig = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'site.json'), 'utf8'));

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function generateArticleHtml(article) {
  const canonicalUrl = `${siteConfig.domain}/articles/${article.slug}.html`;

  // Build FAQ Accordion HTML
  const faqsHtml = article.faqs.map(faq => `
    <details class="faq-item">
      <summary class="faq-question">
        <div class="faq-question-group">
          <span class="faq-badge">?</span>
          <span>${escapeHtml(faq.question)}</span>
        </div>
        <span class="faq-icon">+</span>
      </summary>
      <div class="faq-answer">
        <p>${escapeHtml(faq.answer)}</p>
      </div>
    </details>
  `).join('\n');

  // Replace FAQ container in content
  let fullContent = article.content.replace(
    '<div class="faq-accordion-container">\n    <!-- Populated automatically from faqs array -->\n  </div>',
    `<div class="faq-accordion-container">\n${faqsHtml}\n  </div>`
  );

  // If replacement didn't match exactly, fallback append
  if (!fullContent.includes('faq-item')) {
    fullContent = fullContent.replace(
      '<div class="faq-accordion-container">',
      `<div class="faq-accordion-container">\n${faqsHtml}`
    );
  }

  // Build ToC Sidebar HTML
  const tocHtml = article.tableOfContents.map(item => `
    <li>
      <a href="#${item.id}" class="toc-link">${escapeHtml(item.text)}</a>
    </li>
  `).join('\n');

  // Schema.org Graph JSON-LD
  const schemaGraph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteConfig.domain}/#website`,
        "url": siteConfig.domain,
        "name": siteConfig.name,
        "publisher": {
          "@id": `${siteConfig.domain}/#organization`
        }
      },
      {
        "@type": "Organization",
        "@id": `${siteConfig.domain}/#organization`,
        "name": siteConfig.organization.name,
        "url": siteConfig.organization.url,
        "logo": siteConfig.organization.logo
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${canonicalUrl}#breadcrumb`,
        "itemListElement": [
          {
            "@type": "ListItem",
            "position": 1,
            "name": "Home",
            "item": `${siteConfig.domain}/`
          },
          {
            "@type": "ListItem",
            "position": 2,
            "name": "Guides",
            "item": `${siteConfig.domain}/articles/`
          },
          {
            "@type": "ListItem",
            "position": 3,
            "name": article.title,
            "item": canonicalUrl
          }
        ]
      },
      {
        "@type": "BlogPosting",
        "@id": `${canonicalUrl}#article`,
        "headline": article.title,
        "description": article.metaDescription,
        "image": `${siteConfig.domain}${article.coverImage}`,
        "datePublished": article.publishedDate,
        "dateModified": article.modifiedDate,
        "inLanguage": "en-US",
        "mainEntityOfPage": canonicalUrl,
        "author": {
          "@type": "Person",
          "name": article.author.name,
          "jobTitle": article.author.role
        },
        "publisher": {
          "@type": "Organization",
          "name": siteConfig.name,
          "logo": {
            "@type": "ImageObject",
            "url": siteConfig.organization.logo
          }
        },
        "keywords": [
          article.targetKeywords.primary,
          ...article.targetKeywords.secondary
        ].join(', ')
      },
      {
        "@type": "FAQPage",
        "@id": `${canonicalUrl}#faq`,
        "mainEntity": article.faqs.map(faq => ({
          "@type": "Question",
          "name": faq.question,
          "acceptedAnswer": {
            "@type": "Answer",
            "text": faq.answer
          }
        }))
      }
    ]
  };

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">

<!-- Primary Meta Tags -->
<title>${escapeHtml(article.title)} | Finmatrix</title>
<meta name="description" content="${escapeHtml(article.metaDescription)}">
<meta name="keywords" content="${escapeHtml([article.targetKeywords.primary, ...article.targetKeywords.secondary].join(', '))}">
<meta name="author" content="${escapeHtml(article.author.name)}">
<link rel="canonical" href="${canonicalUrl}">

<!-- Search Engine Robots Directives -->
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<meta name="googlebot" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">
<meta name="bingbot" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">

<!-- Web Fonts -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">

<!-- Master & Blog Stylesheets -->
<link rel="stylesheet" href="/css/style.css?v=20261230_4">
<link rel="stylesheet" href="/css/blog.css?v=20261230_4">

<!-- Open Graph / Facebook -->
<meta property="og:type" content="article">
<meta property="og:url" content="${canonicalUrl}">
<meta property="og:site_name" content="Finmatrix">
<meta property="og:title" content="${escapeHtml(article.title)}">
<meta property="og:description" content="${escapeHtml(article.metaDescription)}">
<meta property="og:image" content="${siteConfig.domain}${article.coverImage}">
<meta property="article:published_time" content="${article.publishedDate}">
<meta property="article:modified_time" content="${article.modifiedDate}">
<meta property="article:section" content="${escapeHtml(article.category)}">

<!-- Twitter Card -->
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(article.title)}">
<meta name="twitter:description" content="${escapeHtml(article.metaDescription)}">
<meta name="twitter:image" content="${siteConfig.domain}${article.coverImage}">

<!-- Favicon & Touch Icons -->
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="theme-color" content="#0d1117">

<!-- Structured Data JSON-LD (@graph) -->
<script type="application/ld+json">
${JSON.stringify(schemaGraph, null, 2)}
</script>
</head>
<body>

<!-- Global Navigation -->
<nav>
  <a href="/" class="nav-logo">Finmatrix <span class="nav-logo-badge">PRO</span></a>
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

<header class="page-hero page-hero--compact">
  <div class="container">
    <div class="page-hero-inner">
      <div class="breadcrumb">
        <a href="/">Home</a> <span class="sep">/</span>
        <a href="/articles/">Guides</a> <span class="sep">/</span>
        <span>${escapeHtml(article.title)}</span>
      </div>
      <span class="page-hero-eyebrow">📖 ${escapeHtml(article.category)}</span>
      <h1>${escapeHtml(article.title)}</h1>
      <p class="page-hero-sub">${escapeHtml(article.excerpt)}</p>
      <div class="page-hero-meta">
        <img src="${article.author.avatar}" alt="${escapeHtml(article.author.name)}" class="author-avatar" />
        <div><strong>${escapeHtml(article.author.name)}</strong> · <span>${escapeHtml(article.author.role)}</span></div>
        <div>·</div>
        <time datetime="${article.publishedDate}">Updated ${article.modifiedDate}</time>
        <div>·</div>
        <span>⏱️ ${article.readTime}</span>
      </div>
    </div>
  </div>
</header>

<div class="blog-page">

  <!-- Two-Column Grid: Sticky ToC + Main Article Content -->
  <div class="article-grid">
    <aside class="toc-sidebar">
      <div class="toc-title">
        <span>📑</span> <span>Table of Contents</span>
      </div>
      <ul class="toc-list">
        ${tocHtml}
      </ul>
    </aside>

    <main class="article-content">
      ${fullContent}
    </main>
  </div>
</div>

<!-- Global Footer -->
<footer style="background:var(--bg2);border-top:1px solid var(--border);padding:60px 20px 40px 20px;margin-top:80px;text-align:center;">
  <div style="max-width:1100px;margin:0 auto;">
    <p style="font-family:var(--font-heading);font-size:20px;font-weight:700;color:var(--text);margin-bottom:12px;">Finmatrix Financial Research Desk</p>
    <p style="font-size:14px;color:var(--text-muted);max-width:680px;margin:0 auto 24px auto;line-height:1.6;">
      Free, privacy-first personal finance calculators, debt payoff engines, and wealth planning tools. 100% client-side calculation with zero sign-up.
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
      &copy; 2026 Finmatrix. For informational and educational purposes only. Not licensed investment, legal, or tax advice.
    </p>
  </div>
</footer>

<!-- Interactive Scripts -->
<script src="/js/main.js"></script>
<script src="/js/lead-capture.js?v=20261106_v3"></script>
<script>
// 1. Copy Code & Formula Helper
function copyCodeSnippet(button) {
  const wrapper = button.closest('.code-block-wrapper');
  if (!wrapper) return;
  const code = wrapper.querySelector('code');
  if (!code) return;

  navigator.clipboard.writeText(code.innerText.trim()).then(() => {
    const originalText = button.innerText;
    button.innerText = 'Copied!';
    button.style.background = '#00d4aa';
    button.style.color = '#080c10';
    setTimeout(() => {
      button.innerText = originalText;
      button.style.background = '';
      button.style.color = '';
    }, 2000);
  });
}

// 2. Sticky ToC Active Scroll Spy
document.addEventListener('DOMContentLoaded', () => {
  const tocLinks = document.querySelectorAll('.toc-link');
  const sections = document.querySelectorAll('.article-section');

  function onScroll() {
    let currentId = '';
    const scrollPos = window.scrollY + 140;

    sections.forEach(sec => {
      if (sec.offsetTop <= scrollPos) {
        currentId = sec.getAttribute('id');
      }
    });

    tocLinks.forEach(link => {
      link.classList.remove('active');
      if (link.getAttribute('href') === '#' + currentId) {
        link.classList.add('active');
      }
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
});
</script>
</body>
</html>`;
}

function getStickymanForArticleCategory(cat) {
  const c = (cat || '').toLowerCase();
  if (c.includes('debt') || c.includes('credit')) return '/assets/images/stickyman-debt-credit.svg';
  if (c.includes('home') || c.includes('mortgage') || c.includes('rent')) return '/assets/images/stickyman-quiz-house-poor.svg';
  if (c.includes('retire') || c.includes('invest') || c.includes('wealth')) return '/assets/images/stickyman-retirement-wealth.svg';
  if (c.includes('saving') || c.includes('budget') || c.includes('emergency')) return '/assets/images/stickyman-quiz-emergency.svg';
  return '/assets/images/stickyman-articles-hub.svg';
}

function generateArticlesHubHtml(articles) {
  const cardsHtml = Object.values(articles).map(a => {
    const thumb = getStickymanForArticleCategory(a.category);
    return `
    <article class="article-hub-card">
      <a href="/articles/${a.slug}.html" style="display:block;padding:14px 14px 0 14px;">
        <img src="${thumb}" alt="${escapeHtml(a.title)} Stickyman illustration" class="stickyman-card-banner" style="margin-bottom:0;" loading="lazy">
      </a>
      <div class="article-hub-body">
        <div class="article-hub-meta">
          <span class="article-hub-tag">${escapeHtml(a.category)}</span>
          <span class="article-hub-date">⏱️ ${a.readTime}</span>
        </div>
        <h2>
          <a href="/articles/${a.slug}.html">${escapeHtml(a.title)}</a>
        </h2>
        <p>${escapeHtml(a.excerpt)}</p>
      </div>
      <div class="article-hub-footer">
        <span>By ${escapeHtml(a.author.name)}</span>
        <a href="/articles/${a.slug}.html">Read Guide &rarr;</a>
      </div>
    </article>
  `;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Financial Strategy Guides & Research | Finmatrix</title>
<meta name="description" content="Deep-dive personal finance strategy guides, payoff roadmaps, and quantitative research from the Finmatrix Financial Research Desk.">
<link rel="canonical" href="https://finmatrix.cloud/articles/">
<meta name="robots" content="index, follow">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=20261230_4">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
</head>
<body>

<nav>
  <a href="/" class="nav-logo">Finmatrix <span class="nav-logo-badge">PRO</span></a>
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

<div style="max-width:1200px;margin:0 auto;padding:40px 20px 80px 20px;">
  <div class="page-hero-split" style="margin-bottom:44px;background:var(--bg2, #0f2740);border:1px solid var(--border);border-radius:18px;padding:28px 32px;">
    <div>
      <span class="chip green" style="margin-bottom:12px;display:inline-block;">📚 Educational Hub</span>
      <h1 style="font-family:var(--font-heading);font-size:clamp(2rem,4vw,2.6rem);font-weight:800;color:var(--text);margin-bottom:14px;">
        Financial Strategy Guides & Roadmaps
      </h1>
      <p style="font-size:1.05rem;color:var(--text-muted);max-width:620px;margin:0;line-height:1.6;">
        Actionable mathematical guides, debt elimination frameworks, and retirement strategies illustrated with Finmatrix Stickyman.
      </p>
    </div>
    <div class="stickyman-hero-visual">
      <img src="/assets/images/stickyman-articles-hub.svg" alt="Finmatrix Stickyman reading financial strategy guides" />
    </div>
  </div>

  <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(320px, 1fr));gap:28px;">
    ${cardsHtml}
  </div>
</div>

<footer style="background:var(--bg2);border-top:1px solid var(--border);padding:60px 20px 40px 20px;text-align:center;">
  <div style="max-width:1100px;margin:0 auto;">
    <p style="font-family:var(--font-heading);font-size:18px;font-weight:700;color:var(--text);margin-bottom:8px;">Finmatrix Financial Research Desk</p>
    <p style="font-size:13px;color:var(--text-muted);margin-bottom:20px;">&copy; 2026 Finmatrix. All rights reserved.</p>
  </div>
</footer>

<script src="/js/main.js"></script>
</body>
</html>`;
}

// Build Pipeline Execution
console.log('--- Building Programmatic SEO Blog Articles ---');
os_mkdir_p(ARTICLES_DIR);

function os_mkdir_p(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

let count = 0;
for (const [slug, article] of Object.entries(BLOG_ARTICLES)) {
  const filePath = path.join(ARTICLES_DIR, `${slug}.html`);
  const html = generateArticleHtml(article);
  fs.writeFileSync(filePath, html, 'utf8');
  console.log(`[OK] Generated article: articles/${slug}.html (${html.length} bytes)`);
  count++;
}

// Generate Hub (preserving any dynamically published AI News Intelligence cards)
const hubPath = path.join(ARTICLES_DIR, 'index.html');
let existingNewsCards = [];
if (fs.existsSync(hubPath)) {
  const prevHub = fs.readFileSync(hubPath, 'utf8');
  existingNewsCards = prevHub.match(/<!-- NEWS_INTELLIGENCE_CARDS_START -->[\s\S]*?<!-- NEWS_INTELLIGENCE_CARDS_END -->/g) || [];
}
let hubHtml = generateArticlesHubHtml(BLOG_ARTICLES);
if (existingNewsCards.length) {
  const gridAnchor = '<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(320px, 1fr));gap:28px;">';
  if (hubHtml.includes(gridAnchor)) {
    const stickymanNewsCards = existingNewsCards.map(card =>
      card
        .replace(/src="\/assets\/(?:news|images)\/[^"]*(?:tax|guide_tax)[^"]*\.jpg"/gi, 'src="/assets/images/stickyman-calculators-hub.svg"')
        .replace(/src="\/assets\/(?:news|images)\/[^"]*(?:social-security|finance_hero)[^"]*\.jpg"/gi, 'src="/assets/images/stickyman-retirement-wealth.svg"')
        .replace(/src="\/assets\/(?:news|images)\/[^"]*(?:mortgage|housing)[^"]*\.jpg"/gi, 'src="/assets/images/stickyman-quiz-house-poor.svg"')
        .replace(/src="\/assets\/news\/[^"]*"/gi, 'src="/assets/images/stickyman-articles-hub.svg"')
    );
    hubHtml = hubHtml.replace(gridAnchor, `${gridAnchor}\n${stickymanNewsCards.join('\n')}`);
  }
}
fs.writeFileSync(hubPath, hubHtml, 'utf8');
console.log(`[OK] Generated articles hub: articles/index.html (${hubHtml.length} bytes)`);

console.log(`Successfully built ${count} articles and articles hub.`);
