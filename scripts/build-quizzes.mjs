import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const QUIZZES_DIR = path.join(ROOT, 'quizzes');
const OG_DIR = path.join(ROOT, 'assets', 'og');

fs.mkdirSync(QUIZZES_DIR, { recursive: true });
fs.mkdirSync(OG_DIR, { recursive: true });

const QUIZZES = [
  {
    id: 'rent-vs-buy',
    slug: 'rent-vs-buy.html',
    title: 'Rent vs. Buy Showdown: 60-Second Financial Quiz',
    shortTitle: 'Rent vs. Buy Showdown',
    kicker: '60-Second Housing Quiz · 7 Questions',
    headline: 'Is Renting Actually Making You Richer?',
    description: 'Stress-test your time horizon, local rent-to-price ratio, down payment cash, and closing costs in 60 seconds to see whether renting or buying wins mathematically.',
    ogTag: '60-SEC HOUSING QUIZ',
    accent: '#d97706',
    calcUrl: '/calculators/rent-vs-buy-calculator.html',
    calcName: 'Rent vs. Buy Calculator',
    highlights: [
      '8%–10% round-trip transaction friction test',
      'True PITI + HOA vs. monthly rent comparison',
      'Opportunity cost of investing your down payment'
    ],
    faq: [
      { q: 'How long do you need to stay for buying to beat renting?', a: 'Because buying and selling typically consumes 8%–10% in closing costs and agent fees, most US markets require a 5-to-7-year horizon to break even.' },
      { q: 'Does this quiz tell me what home price I can afford?', a: 'Yes—your verdict links directly to both the Rent vs. Buy Calculator and the 28/36 Home Affordability Calculator.' }
    ]
  },
  {
    id: 'house-poor',
    slug: 'house-poor.html',
    title: 'Are You House-Poor? 60-Second 28/36 Stress Test',
    shortTitle: 'Are You House-Poor?',
    kicker: '60-Second Affordability Quiz · 7 Questions',
    headline: 'Are You Secretly House-Poor?',
    description: 'Test your front-end housing ratio, back-end DTI, property tax buffer, and post-closing cash reserves in 60 seconds before locking in a 30-year mortgage.',
    ogTag: '28/36 STRESS TEST',
    accent: '#dc2626',
    calcUrl: '/calculators/home-affordability-calculator.html',
    calcName: 'Home Affordability (28/36) Calculator',
    highlights: [
      '28% front-end & 36% back-end DTI check',
      'Year-two property tax & insurance escrow shock test',
      'Post-closing emergency reserve & 401(k) check'
    ],
    faq: [
      { q: 'What is the 28/36 rule for home buying?', a: 'The 28/36 rule recommends keeping total housing costs (PITI + HOA) at or below 28% of gross monthly income, and total debt payments at or below 36%.' },
      { q: 'Why do homeowners feel squeezed in year two?', a: 'Property tax reassessments and homeowners insurance renewals frequently raise monthly escrow payments by $150–$400+ after year one.' }
    ]
  },
  {
    id: 'debt-vs-invest',
    slug: 'debt-vs-invest.html',
    title: 'Pay Off Debt vs. Invest? 60-Second Math Quiz',
    shortTitle: 'Pay Off Debt vs. Invest',
    kicker: '60-Second Debt & Investing Quiz · 7 Questions',
    headline: 'Pay Off Debt or Invest? 80% Get This Wrong',
    description: 'Compare your loan APR against expected market returns, employer 401(k) match, and liquidity cushion in 60 seconds to find your highest-ROI next dollar.',
    ogTag: 'DEBT VS. INVEST QUIZ',
    accent: '#7c3aed',
    calcUrl: '/calculators/debt-elimination-planner.html',
    calcName: 'Debt Elimination Planner',
    highlights: [
      'Guaranteed APR payoff return vs. market compounding',
      '100% employer 401(k) match priority check',
      'Avalanche vs. Snowball payoff speed test'
    ],
    faq: [
      { q: 'When should I pay off debt before investing?', a: 'High-APR debt (typically 7%–8%+ and especially 20%+ credit cards) offers a guaranteed risk-free return when paid off, though you should usually capture any 100% employer 401(k) match first.' },
      { q: 'Which debt payoff method saves the most money?', a: 'Debt Avalanche (highest APR first) saves the most interest mathematically, while Debt Snowball (smallest balance first) builds faster psychological momentum.' }
    ]
  },
  {
    id: '401k-cash',
    slug: '401k-cash.html',
    title: 'Are You Leaving Free 401(k) Cash Behind? 60-Second Quiz',
    shortTitle: 'Leaving 401(k) Cash Behind?',
    kicker: '60-Second Retirement Quiz · 7 Questions',
    headline: 'Are You Leaving Free 401(k) Cash Behind?',
    description: 'Check whether you are capturing 100% of your employer match, optimizing Roth vs. Traditional tax buckets, and using 2026 IRS deferral limits.',
    ogTag: '401(K) MATCH AUDIT',
    accent: '#059669',
    calcUrl: '/calculators/401k-calculator.html',
    calcName: '401(k) Growth & Match Calculator',
    highlights: [
      'Employer match capture & vesting schedule check',
      '2026 $24,500 401(k) & $7,500 IRA limit check',
      'Roth vs. Traditional bracket strategy test'
    ],
    faq: [
      { q: 'What is the 2026 401(k) contribution limit?', a: 'The 2026 IRS employee deferral limit is $24,500, plus catch-up contributions for savers age 50 and older.' },
      { q: 'How much does missing a 401(k) match cost?', a: 'Even a 4%–6% employer match left uncaptured can compound into tens or hundreds of thousands of dollars in lost retirement wealth over 20–30 years.' }
    ]
  },
  {
    id: 'tax-leak',
    slug: 'tax-leak.html',
    title: '2026 Paycheck Tax Leak Finder: 60-Second Quiz',
    shortTitle: '2026 Paycheck Tax Leak Finder',
    kicker: '60-Second Tax & Paycheck Quiz · 7 Questions',
    headline: 'Is Your 2026 Paycheck Leaking Taxes?',
    description: 'Spot over-withholding, missed pre-tax 401(k)/HSA deductions, and 1099 self-employment tax traps in 60 seconds.',
    ogTag: '2026 TAX LEAK QUIZ',
    accent: '#0284c7',
    calcUrl: '/calculators/paycheck-calculator.html',
    calcName: '2026 Paycheck Take-Home Calculator',
    highlights: [
      '2026 standard deduction ($16,100 / $32,200) check',
      'Pre-tax 401(k) & HSA marginal bracket shield',
      '1099 SECA 15.3% & quarterly estimate readiness'
    ],
    faq: [
      { q: 'Is getting a huge tax refund actually bad?', a: 'A large spring refund means you gave the IRS a 0%-interest loan all year instead of keeping that cash working in your monthly budget or HYSA.' },
      { q: 'How can I lower my 2026 taxable income?', a: 'Pre-tax 401(k), Traditional IRA, and HSA contributions reduce your taxable income dollar-for-dollar.' }
    ]
  },
  {
    id: 'emergency-hysa',
    slug: 'emergency-hysa.html',
    title: 'Emergency Fund & HYSA Reality Check: 60-Second Quiz',
    shortTitle: 'Emergency Fund & HYSA Check',
    kicker: '60-Second Savings & Yield Quiz · 7 Questions',
    headline: 'Is Your Emergency Fund Losing Value?',
    description: 'Test your 3–6 month survival runway and see how much guaranteed interest you are losing in a 0.01% checking account vs. a High-Yield Savings Account.',
    ogTag: 'HYSA & RUNWAY QUIZ',
    accent: '#0d9488',
    calcUrl: '/calculators/emergency-fund-calculator.html',
    calcName: 'Emergency Fund Calculator',
    highlights: [
      'Core survival runway (3–6 months) stress test',
      '0.01% big-bank checking vs. 4%+ HYSA yield gap',
      'Liquid cash vs. CD ladder allocation check'
    ],
    faq: [
      { q: 'How many months of expenses should an emergency fund cover?', a: 'Most households target 3–6 months of core essential bills (housing, utilities, groceries, insurance, minimum debts), or 6–12 months for single-income or 1099 earners.' },
      { q: 'Where should I keep my emergency fund?', a: 'Keep it in an FDIC-insured High-Yield Savings Account (HYSA) or short-term Treasury/CD ladder so it stays liquid while beating 0.01% bank checking.' }
    ]
  }
];

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildQuizPageHtml(q) {
  const canonical = `https://finmatrix.cloud/quizzes/${q.slug}`;
  const ogImg = `https://finmatrix.cloud/assets/og/quiz-${q.id}.png`;
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: q.faq.map(item => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a }
    }))
  };

  const STICKY_MAP = {
    'rent-vs-buy': '/assets/images/stickyman-home-mortgage.jpg',
    'house-poor': '/assets/images/stickyman-quiz-house-poor.svg',
    'debt-vs-invest': '/assets/images/stickyman-debt-credit.svg',
    '401k-cash': '/assets/images/stickyman-retirement-wealth.svg',
    'tax-leak': '/assets/images/stickyman-paycheck-tax.jpg',
    'emergency-hysa': '/assets/images/stickyman-quiz-emergency.svg'
  };
  const stickyImg = STICKY_MAP[q.id] || '/assets/images/stickyman-quizzes-hub.jpg';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(q.title)} | Finmatrix</title>
<meta name="description" content="${esc(q.description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Finmatrix">
<meta property="og:title" content="${esc(q.title)}">
<meta property="og:description" content="${esc(q.description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${ogImg}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(q.title)}">
<meta name="twitter:description" content="${esc(q.description)}">
<meta name="twitter:image" content="${ogImg}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=20261231_1">
<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>
</head>
<body>
<nav>
  <a href="/" class="nav-logo">Finmatrix <span class="nav-logo-badge">PRO</span></a>
  <div class="nav-links">
    <a href="/">🏠 Home</a>
    <a href="/calculators/">🧮 Calculators</a>
    <a href="/quizzes/" class="active">🎯 Quizzes</a>
    <a href="/articles/">📖 Articles</a>
    <a href="/downloads/">📥 Free Downloads</a>
    <a href="/about.html">About</a>
    <a href="/contact.html">Contact</a>
    <button class="theme-toggle theme-toggle-btn" onclick="toggleTheme()">🌙 Dark Mode</button>
    <a href="/calculators/" class="nav-cta">Explore Tools →</a>
  </div>
  <button class="menu-btn" onclick="toggleMobileMenu()">☰ Menu</button>
</nav>

<header class="page-hero page-hero--compact">
  <div class="container">
    <div class="page-hero-split">
      <div class="page-hero-inner">
        <div class="breadcrumb">
          <a href="/">Home</a> <span class="sep">/</span> <a href="/quizzes/">Quizzes</a> <span class="sep">/</span> <span>${esc(q.shortTitle)}</span>
        </div>
        <span class="page-hero-eyebrow">${esc(q.kicker)}</span>
        <h1>${esc(q.headline)}</h1>
        <p class="page-hero-sub">${esc(q.description)}</p>
      </div>
      <div class="stickyman-hero-visual">
        <img src="${stickyImg}" alt="${esc(q.shortTitle)} Stickyman illustration">
      </div>
    </div>
  </div>
</header>

<main class="container" style="padding:36px 20px 64px;max-width:960px;">
  <div style="background:var(--bg2);border:1px solid var(--border);border-radius:18px;padding:28px;box-shadow:var(--shadow-sm);">
    <ul style="list-style:none;padding:0;margin:0 0 26px;display:grid;gap:10px;">
      ${q.highlights.map(h => `<li style="padding:12px 16px;background:var(--bg);border:1px solid var(--border);border-radius:10px;font-weight:600;color:var(--text);">✓ ${esc(h)}</li>`).join('\n      ')}
    </ul>

    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
      <a href="/?quest=${esc(q.id)}#quizzes" class="btn-primary" style="display:inline-flex;align-items:center;gap:8px;padding:14px 24px;border-radius:12px;font-weight:800;text-decoration:none;">Start 60-Second Quiz →</a>
      <a href="${esc(q.calcUrl)}" class="btn-secondary" style="display:inline-flex;align-items:center;gap:8px;padding:14px 20px;border-radius:12px;font-weight:700;text-decoration:none;">Open ${esc(q.calcName)}</a>
    </div>
  </div>

  <section style="margin-top:36px;">
    <h2 class="section-heading-stickyman" style="font-size:1.35rem;color:var(--text);margin-bottom:16px;"><img src="/assets/images/stickyman-quiz-emergency.svg" alt="Stickyman FAQ" class="section-heading-stickyman-icon" loading="lazy"><span>Frequently Asked Questions</span></h2>
    <div style="display:grid;gap:12px;">
      ${q.faq.map(f => `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:18px 20px;">
        <h3 style="font-size:1.02rem;margin:0 0 6px;color:var(--text);">${esc(f.q)}</h3>
        <p style="margin:0;color:var(--text-muted);line-height:1.55;">${esc(f.a)}</p>
      </div>`).join('\n      ')}
    </div>
  </section>
</main>

<footer style="background:var(--bg2);border-top:1px solid var(--border);padding:32px 20px;text-align:center;color:var(--text-muted);font-size:0.9rem;">
  <div class="container">
    <p style="margin:0;">Finmatrix · 100% Free Client-Side Financial Calculators &amp; Quizzes · Educational estimates only.</p>
  </div>
</footer>
<script src="/js/main.js"></script>
</body>
</html>
`;
}

function buildIndexHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>60-Second Personal Finance Quizzes &amp; Money Checkup | Finmatrix</title>
<meta name="description" content="Take the 60-second US Money Checkup or 6 focused financial quizzes (Rent vs. Buy, House-Poor, Debt vs. Invest, 401k Match, Tax Leak, Emergency HYSA).">
<link rel="canonical" href="https://finmatrix.cloud/quizzes/">
<meta property="og:type" content="website">
<meta property="og:title" content="60-Second Financial Quizzes | Finmatrix">
<meta property="og:description" content="Discover your #1 financial blind spot and get a personalized 90-day action plan in 60 seconds.">
<meta property="og:image" content="https://finmatrix.cloud/assets/og/quiz-flagship.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=20261231_1">
</head>
<body>
<nav>
  <a href="/" class="nav-logo">Finmatrix <span class="nav-logo-badge">PRO</span></a>
  <div class="nav-links">
    <a href="/">🏠 Home</a>
    <a href="/calculators/">🧮 Calculators</a>
    <a href="/quizzes/" class="active">🎯 Quizzes</a>
    <a href="/articles/">📖 Articles</a>
    <a href="/downloads/">📥 Free Downloads</a>
    <a href="/about.html">About</a>
    <a href="/contact.html">Contact</a>
    <button class="theme-toggle theme-toggle-btn" onclick="toggleTheme()">🌙 Dark Mode</button>
    <a href="/calculators/" class="nav-cta">Explore Tools →</a>
  </div>
  <button class="menu-btn" onclick="toggleMobileMenu()">☰ Menu</button>
</nav>

<header class="page-hero">
  <div class="container">
    <div class="page-hero-split">
      <div class="page-hero-inner">
        <div class="breadcrumb">
          <a href="/">Home</a> <span class="sep">/</span> <span>Quizzes</span>
        </div>
        <span class="page-hero-eyebrow">🎯 60-Second Financial Checkup</span>
        <h1>60-Second Personal Finance <span>Quizzes</span></h1>
        <p class="page-hero-sub">Pick a focused 7-question checkup or take our 10-question Money Checkup to uncover hidden cash leaks and jump straight into the right calculator.</p>
        <div style="margin-top:18px;">
          <a href="/#quizzes" class="btn-primary" style="display:inline-flex;padding:13px 22px;border-radius:12px;font-weight:800;text-decoration:none;">Take 10-Question Money Checkup →</a>
        </div>
      </div>
      <div class="stickyman-hero-visual">
        <img src="/assets/images/stickyman-quizzes-hub.jpg" alt="Finmatrix Stickyman 60-second personal finance quizzes">
      </div>
    </div>
  </div>
</header>

<section>
  <div class="container">
    <div style="margin-bottom:28px;">
      <div class="section-label">Focused Topic Quizzes</div>
      <h2 class="section-title section-heading-stickyman" style="margin-bottom:8px;"><img src="/assets/images/stickyman-quiz-emergency.svg" alt="Stickyman Quizzes" class="section-heading-stickyman-icon" loading="lazy"><span>Choose a 1-Minute Topic Quiz</span></h2>
      <p class="section-sub" style="margin-bottom:0;">7 quick questions per topic — each result links directly to the exact calculator for your numbers.</p>
    </div>
    <div class="cards-grid">
    ${QUIZZES.map(q => {
      const cardImg = ({
        'rent-vs-buy': '/assets/images/stickyman-home-mortgage.jpg',
        'house-poor': '/assets/images/stickyman-quiz-house-poor.svg',
        'debt-vs-invest': '/assets/images/stickyman-debt-credit.svg',
        '401k-cash': '/assets/images/stickyman-retirement-wealth.svg',
        'tax-leak': '/assets/images/stickyman-paycheck-tax.jpg',
        'emergency-hysa': '/assets/images/stickyman-quiz-emergency.svg'
      })[q.id] || '/assets/images/stickyman-quizzes-hub.jpg';
      return `<a href="/quizzes/${q.slug}" class="card">
        <img src="${cardImg}" alt="${esc(q.shortTitle)} Stickyman illustration" class="stickyman-card-banner" loading="lazy" decoding="async">
        <h3>${esc(q.shortTitle)}</h3>
        <p>${esc(q.description)}</p>
        <div class="card-footer">
          <span class="chip">${esc(q.kicker)}</span>
          <span style="color:var(--accent);font-weight:700;">Start Quiz →</span>
        </div>
      </a>`;
    }).join('\n    ')}
    </div>
  </div>
</section>

<footer style="background:var(--bg2);border-top:1px solid var(--border);padding:32px 20px;text-align:center;color:var(--text-muted);font-size:0.9rem;">
  <div class="container">
    <p style="margin:0;">Finmatrix · 100% Free Client-Side Financial Calculators &amp; Quizzes · Educational estimates only.</p>
  </div>
</footer>
<script src="/js/main.js"></script>
</body>
</html>
`;
}

// Write HTML pages
for (const q of QUIZZES) {
  fs.writeFileSync(path.join(QUIZZES_DIR, q.slug), buildQuizPageHtml(q), 'utf8');
}
fs.writeFileSync(path.join(QUIZZES_DIR, 'index.html'), buildIndexHtml(), 'utf8');
console.log(`Generated ${QUIZZES.length + 1} SEO quiz pages in quizzes/`);

// Generate 1200x630 OG PNG images via headless Chrome
const browserCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const browser = browserCandidates.find(p => fs.existsSync(p));
if (browser) {
  const ogSpecs = [
    {
      filename: 'quiz-flagship.png',
      tag: '60-SECOND MONEY ARCHETYPE QUIZ',
      headline: 'Which Money Archetype Are You?',
      sub: '10 quick questions · Uncover your #1 blind spot & 90-day plan',
      accent: '#f59e0b'
    },
    ...QUIZZES.map(q => ({
      filename: `quiz-${q.id}.png`,
      tag: q.ogTag,
      headline: q.headline,
      sub: q.description.slice(0, 110) + '…',
      accent: q.accent
    }))
  ];

  const tmpDir = path.join(ROOT, '.tmp-og');
  fs.mkdirSync(tmpDir, { recursive: true });
  for (const spec of ogSpecs) {
    const htmlFile = path.join(tmpDir, `${spec.filename}.html`);
    const outFile = path.join(OG_DIR, spec.filename);
    const ogHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
      body{width:1200px;height:630px;background:linear-gradient(135deg,#0b1120 0%,#111827 55%,#1e293b 100%);color:#f8fafc;display:flex;flex-direction:column;justify-content:space-between;padding:56px 64px;position:relative;overflow:hidden;}
      .glow{position:absolute;right:-80px;top:-80px;width:460px;height:460px;border-radius:50%;background:${spec.accent};opacity:0.18;filter:blur(70px);}
      .top{display:flex;justify-content:space-between;align-items:center;position:relative;z-index:2;}
      .brand{display:flex;align-items:center;gap:14px;font-size:28px;font-weight:800;}
      .mark{width:44px;height:44px;border-radius:10px;background:#f59e0b;color:#0b1120;display:flex;align-items:center;justify-content:center;font-weight:900;}
      .pill{background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.2);padding:10px 20px;border-radius:999px;font-size:18px;font-weight:800;letter-spacing:0.06em;color:#fde68a;}
      .mid{position:relative;z-index:2;max-width:980px;}
      h1{font-size:64px;line-height:1.08;font-weight:900;margin-bottom:20px;letter-spacing:-0.02em;}
      p{font-size:26px;line-height:1.4;color:#cbd5e1;}
      .bot{display:flex;justify-content:space-between;align-items:center;position:relative;z-index:2;}
      .cta{background:${spec.accent};color:#ffffff;padding:18px 34px;border-radius:14px;font-size:24px;font-weight:800;}
      .url{font-size:22px;color:#94a3b8;font-weight:600;}
    </style></head><body>
      <div class="glow"></div>
      <div class="top"><div class="brand"><div class="mark">F</div>Finmatrix</div><div class="pill">${esc(spec.tag)}</div></div>
      <div class="mid"><h1>${esc(spec.headline)}</h1><p>${esc(spec.sub)}</p></div>
      <div class="bot"><div class="cta">Take 60-Second Quiz →</div><div class="url">finmatrix.cloud/quizzes</div></div>
    </body></html>`;
    fs.writeFileSync(htmlFile, ogHtml, 'utf8');
    execFileSync(browser, [
      '--headless=new',
      '--disable-gpu',
      '--window-size=1200,630',
      '--hide-scrollbars',
      `--screenshot=${outFile}`,
      `file:///${htmlFile.replace(/\\/g, '/')}`
    ], { stdio: 'ignore' });
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`Generated ${ogSpecs.length} quiz OG images in assets/og/`);
} else {
  console.log('Chrome/Edge not found; skipped OG PNG generation.');
}
