/**
 * Finmatrix — 1-Click Interactive Calculator Generator
 * Generates complete Finmatrix-themed calculators with real math, charts, JSON-LD,
 * registers them in config/calculators.json, and optionally runs `npm run build`.
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const TOOL_BLUEPRINTS = [
  {
    id: 'seller-net-sheet-calculator',
    name: 'Real Estate Seller Net Sheet Calculator',
    shortName: 'Seller Net Sheet',
    category: 'housing',
    icon: '🏡',
    badge: 'KD 28 • 4.5K Vol',
    description: 'Estimate exact net home sale proceeds after agent commissions, remaining mortgage payoff, taxes, and closing costs.',
    keywords: ['seller net sheet calculator', 'home sale proceeds calculator', 'real estate net sheet', 'closing cost seller calculator'],
    summary: 'A Seller Net Sheet estimates your true walk-away profit from selling a property by subtracting your remaining mortgage balance, realtor commissions, transfer taxes, and prorated closing costs from the gross sale price.',
    fields: [
      { id: 'sale-price', label: 'Expected Sale Price ($)', value: 450000, step: 5000 },
      { id: 'mort-bal', label: 'Remaining Mortgage Balance ($)', value: 240000, step: 2500 },
      { id: 'comm-pct', label: 'Total Agent Commission (%)', value: 5.5, step: 0.25 },
      { id: 'close-pct', label: 'Seller Closing & Transfer Costs (%)', value: 2.0, step: 0.25 },
      { id: 'repairs', label: 'Seller Concessions / Repairs ($)', value: 4500, step: 500 }
    ],
    faqQ1: 'What are typical seller closing costs?',
    faqA1: 'In addition to agent commissions (typically 5% to 6% combined), sellers usually pay 1% to 3% in title insurance, transfer taxes, recording fees, and prorated property taxes.',
    faqQ2: 'Does this net sheet include capital gains tax?',
    faqA2: 'Primary residences owned and lived in for at least 2 of the last 5 years qualify for up to $250,000 ($500,000 married filing jointly) in federal capital gains exclusion.',
    computeBody: `
      const price = parseFloat(document.getElementById('sale-price').value) || 0;
      const mort = parseFloat(document.getElementById('mort-bal').value) || 0;
      const commPct = parseFloat(document.getElementById('comm-pct').value) || 0;
      const closePct = parseFloat(document.getElementById('close-pct').value) || 0;
      const repairs = parseFloat(document.getElementById('repairs').value) || 0;

      const commCost = price * (commPct / 100);
      const closeCost = price * (closePct / 100);
      const totalDeductions = mort + commCost + closeCost + repairs;
      const netProceeds = price - totalDeductions;
      const keepPct = price > 0 ? Math.max(0, Math.min(100, (netProceeds / price) * 100)) : 0;

      document.getElementById('res-hero-val').textContent = fmtCurrency(netProceeds);
      document.getElementById('res-hero-sub').textContent = keepPct.toFixed(1) + '% of Gross Sale Price Retained';
      document.getElementById('res-sec-val').textContent = fmtCurrency(commCost + closeCost + repairs);
      document.getElementById('res-sec-sub').textContent = 'Commissions: ' + fmtCurrency(commCost) + ' • Fees/Repairs: ' + fmtCurrency(closeCost + repairs);
      document.getElementById('res-pct').textContent = keepPct.toFixed(0) + '%';
      document.getElementById('res-fill').style.width = keepPct + '%';

      renderDonutChart('tool-chart', [
        { label: 'Net Proceeds', value: Math.max(0, netProceeds), color: '#00d4aa' },
        { label: 'Mortgage Payoff', value: mort, color: '#0098ff' },
        { label: 'Fees & Commission', value: commCost + closeCost + repairs, color: '#ff6b35' }
      ], 'Sale Proceeds Allocation');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Negotiating a **1.0% lower commission** on a **' + fmtCurrency(price) + '** sale adds **' + fmtCurrency(price * 0.01) + '** directly to your walk-away cash.</span></div>' +
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Your total selling friction (commissions + closing + repairs) is **' + fmtCurrency(commCost + closeCost + repairs) + '** (**' + (price > 0 ? (((commCost + closeCost + repairs) / price) * 100).toFixed(1) : '0') + '%** of sale price).</span></div>';
    `
  },
  {
    id: 'savings-goal-calculator',
    name: 'Savings Goal & Monthly Deposit Calculator',
    shortName: 'Savings Goal Planner',
    category: 'savings-investing',
    icon: '🎯',
    badge: 'High-Intent Tool',
    description: 'Determine exactly how much to save each month—and how HYSA compounding shortens your timeline—to hit any target goal.',
    keywords: ['savings goal calculator', 'how much to save per month', 'monthly savings calculator', 'target savings planner'],
    summary: 'Working backward from a specific financial target date lets you calculate the exact monthly contribution required when factoring in high-yield savings APY compounding.',
    fields: [
      { id: 'goal-amt', label: 'Target Savings Goal ($)', value: 30000, step: 1000 },
      { id: 'start-bal', label: 'Initial Deposit ($)', value: 4000, step: 500 },
      { id: 'goal-years', label: 'Time Horizon (Years)', value: 3, step: 0.5 },
      { id: 'apy', label: 'Expected Annual Return / APY (%)', value: 4.5, step: 0.25 }
    ],
    faqQ1: 'How does APY affect my monthly savings requirement?',
    faqA1: 'Higher APY compounding contributes passive monthly interest toward your target, lowering the out-of-pocket cash you must deposit every payday.',
    faqQ2: 'Where should I keep cash for a 1-to-5 year goal?',
    faqA2: 'Short-term goals under 5 years belong in FDIC-insured High-Yield Savings Accounts, CDs, or Treasury bills rather than volatile stocks.',
    computeBody: `
      const target = parseFloat(document.getElementById('goal-amt').value) || 0;
      const pv = parseFloat(document.getElementById('start-bal').value) || 0;
      const years = Math.max(0.25, parseFloat(document.getElementById('goal-years').value) || 1);
      const apy = (parseFloat(document.getElementById('apy').value) || 0) / 100;
      const r = apy / 12;
      const n = Math.round(years * 12);

      const fvPv = r === 0 ? pv : pv * Math.pow(1 + r, n);
      const remaining = Math.max(0, target - fvPv);
      const monthlyReq = r === 0 ? remaining / n : remaining * r / (Math.pow(1 + r, n) - 1);
      const totalContribs = pv + monthlyReq * n;
      const interestEarned = Math.max(0, target - totalContribs);
      const contribPct = target > 0 ? Math.min(100, (totalContribs / target) * 100) : 100;

      document.getElementById('res-hero-val').textContent = fmtCurrency(monthlyReq) + '/mo';
      document.getElementById('res-hero-sub').textContent = 'Required Monthly Deposit for ' + n + ' Months';
      document.getElementById('res-sec-val').textContent = fmtCurrency(interestEarned);
      document.getElementById('res-sec-sub').textContent = 'Free Compound Interest Toward Goal • Cash Put In: ' + fmtCurrency(totalContribs);
      document.getElementById('res-pct').textContent = contribPct.toFixed(0) + '%';
      document.getElementById('res-fill').style.width = contribPct + '%';

      renderDonutChart('tool-chart', [
        { label: 'Starting Cash', value: pv, color: '#0098ff' },
        { label: 'Monthly Deposits', value: Math.max(0, monthlyReq * n), color: '#00d4aa' },
        { label: 'Interest Earned', value: interestEarned, color: '#f59e0b' }
      ], 'Savings Goal Breakdown');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Automating **' + fmtCurrency(monthlyReq / 4.33) + '/week** reaches **' + fmtCurrency(target) + '** in **' + years + ' years**.</span></div>' +
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>At **' + (apy * 100).toFixed(2) + '% APY**, compounding pays for **' + fmtCurrency(interestEarned) + '** of your final goal automatically.</span></div>';
    `
  },
  {
    id: 'apr-vs-apy-calculator',
    name: 'APR vs APY Effective Yield Converter',
    shortName: 'APR vs APY Converter',
    category: 'savings-investing',
    icon: '📊',
    badge: 'Rate Clarity Tool',
    description: 'Convert stated nominal interest rate (APR) to true Annual Percentage Yield (APY) across daily, monthly, quarterly, or annual compounding.',
    keywords: ['apr vs apy calculator', 'effective annual rate converter', 'apy to apr', 'compounding frequency calculator'],
    summary: 'APR reflects the stated base rate without compounding, whereas APY includes intra-year compounding frequency—revealing what you actually earn on savings or truly pay on credit.',
    fields: [
      { id: 'principal', label: 'Deposit or Balance Amount ($)', value: 25000, step: 1000 },
      { id: 'apr', label: 'Nominal Rate / APR (%)', value: 5.0, step: 0.1 },
      { id: 'comp-freq', label: 'Compounding Periods per Year (365 Daily, 12 Monthly)', value: 12, step: 1 },
      { id: 'years', label: 'Holding Period (Years)', value: 5, step: 1 }
    ],
    faqQ1: 'Why is APY always higher than APR when compounded more than once a year?',
    faqA1: 'Because each interest payout earns interest on itself in subsequent periods during the year. Daily compounding yields slightly more than monthly compounding at the same APR.',
    faqQ2: 'Do banks advertise APY on savings and APR on loans?',
    faqA2: 'Yes—banks market APY on savings and CDs because compounding makes the yield look higher, while lenders often quote APR on loans.',
    computeBody: `
      const P = parseFloat(document.getElementById('principal').value) || 0;
      const apr = (parseFloat(document.getElementById('apr').value) || 0) / 100;
      const n = Math.max(1, parseFloat(document.getElementById('comp-freq').value) || 12);
      const yrs = Math.max(1, parseFloat(document.getElementById('years').value) || 1);

      const apy = Math.pow(1 + apr / n, n) - 1;
      const fvCompound = P * Math.pow(1 + apy, yrs);
      const fvSimple = P * (1 + apr * yrs);
      const extraYield = Math.max(0, fvCompound - fvSimple);
      const pctSpread = apr > 0 ? Math.min(100, ((apy - apr) / apr) * 100 * 10) : 0;

      document.getElementById('res-hero-val').textContent = (apy * 100).toFixed(3) + '% APY';
      document.getElementById('res-hero-sub').textContent = 'Effective Annual Yield (' + n + 'x/yr Compounding)';
      document.getElementById('res-sec-val').textContent = fmtCurrency(fvCompound);
      document.getElementById('res-sec-sub').textContent = yrs + '-Yr Ending Value vs Simple Rate (' + fmtCurrency(fvSimple) + ')';
      document.getElementById('res-pct').textContent = '+' + ((apy - apr) * 100).toFixed(3) + '%';
      document.getElementById('res-fill').style.width = Math.max(10, Math.min(100, pctSpread + 20)) + '%';

      renderDonutChart('tool-chart', [
        { label: 'Starting Principal', value: P, color: '#0098ff' },
        { label: 'Base Interest', value: Math.max(0, fvSimple - P), color: '#00d4aa' },
        { label: 'Compounding Bonus', value: extraYield, color: '#f59e0b' }
      ], 'Yield Growth Breakdown');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Compounding **' + n + ' times/year** lifts **' + (apr * 100).toFixed(2) + '% APR** to **' + (apy * 100).toFixed(3) + '% APY**, adding **' + fmtCurrency(extraYield) + '** in pure compounding gains over **' + yrs + ' years**.</span></div>';
    `
  },
  {
    id: 'cd-ladder-calculator',
    name: 'CD Ladder Yield & Maturity Calculator',
    shortName: 'CD Ladder Calculator',
    category: 'savings-investing',
    icon: '🪜',
    badge: 'Low-KD Savings Tool',
    description: 'Plan a multi-rung Certificate of Deposit (CD) ladder to balance high locked-in interest rates with regular liquidity access.',
    keywords: ['cd ladder calculator', 'certificate of deposit calculator', 'cd maturity interest', 'cd rates return'],
    summary: 'A CD ladder splits a lump sum across staggered 1-to-5 year CDs so one rung matures regularly for liquidity while capturing higher long-term APYs.',
    fields: [
      { id: 'total-cap', label: 'Total Capital to Ladder ($)', value: 50000, step: 2500 },
      { id: 'rungs', label: 'Number of Rungs (Years)', value: 4, step: 1 },
      { id: 'avg-apy', label: 'Average Blended CD APY (%)', value: 4.65, step: 0.1 }
    ],
    faqQ1: 'How does a CD ladder beat putting everything into one 5-year CD?',
    faqA1: 'You unlock a slice of cash penalty-free every year while still earning multi-year CD yields across most of your portfolio.',
    faqQ2: 'Are CDs covered by FDIC insurance?',
    faqA2: 'Yes—CDs at FDIC-insured banks are protected up to $250,000 per depositor, per insured bank, per ownership category.',
    computeBody: `
      const cap = parseFloat(document.getElementById('total-cap').value) || 0;
      const rungs = Math.max(1, Math.min(10, parseInt(document.getElementById('rungs').value, 10) || 4));
      const apy = (parseFloat(document.getElementById('avg-apy').value) || 0) / 100;
      const perRung = cap / rungs;
      let totalVal = 0;
      for (let y = 1; y <= rungs; y++) {
        totalVal += perRung * Math.pow(1 + apy, y);
      }
      const totalInt = Math.max(0, totalVal - cap);
      const pctGain = cap > 0 ? (totalInt / cap) * 100 : 0;

      document.getElementById('res-hero-val').textContent = fmtCurrency(perRung) + '/rung';
      document.getElementById('res-hero-sub').textContent = rungs + ' Staggered Maturities (1 to ' + rungs + ' Yrs)';
      document.getElementById('res-sec-val').textContent = fmtCurrency(totalInt);
      document.getElementById('res-sec-sub').textContent = 'Total Interest Across All Rungs • Maturity Sum: ' + fmtCurrency(totalVal);
      document.getElementById('res-pct').textContent = '+' + pctGain.toFixed(1) + '%';
      document.getElementById('res-fill').style.width = Math.min(100, pctGain * 3) + '%';

      renderDonutChart('tool-chart', [
        { label: 'Original Capital', value: cap, color: '#0098ff' },
        { label: 'Locked CD Interest', value: totalInt, color: '#00d4aa' }
      ], 'CD Ladder Maturity Mix');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Each year **' + fmtCurrency(perRung) + '+** unlocks penalty-free, while earning **' + fmtCurrency(totalInt) + '** in cumulative fixed yield.</span></div>';
    `
  }
];

function renderCalculatorHtml(bp) {
  const url = `/calculators/${bp.id}.html`;
  const fullUrl = `https://finmatrix.cloud${url}`;
  const fieldsHtml = bp.fields.map((f) => `
      <div class="field">
        <label for="${f.id}">${f.label}</label>
        <input type="number" id="${f.id}" value="${f.value}" step="${f.step}" oninput="calculateTool()">
      </div>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>${bp.name} | Finmatrix</title>
<meta name="description" content="${bp.description}">
<meta name="keywords" content="${bp.keywords.join(', ')}">
<meta name="author" content="Finmatrix Financial Engineering Research Desk">
<link rel="canonical" href="${fullUrl}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=DM+Sans:wght@300;400;500;600;700&family=Syne:wght@700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=20261022">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="theme-color" content="#0d1117">
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      "@id": "${fullUrl}#app",
      "name": "${bp.name}",
      "url": "${fullUrl}",
      "applicationCategory": "FinanceApplication",
      "operatingSystem": "All",
      "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" }
    },
    {
      "@type": "FAQPage",
      "@id": "${fullUrl}#faq",
      "mainEntity": [
        { "@type": "Question", "name": "${bp.faqQ1}", "acceptedAnswer": { "@type": "Answer", "text": "${bp.faqA1}" } },
        { "@type": "Question", "name": "${bp.faqQ2}", "acceptedAnswer": { "@type": "Answer", "text": "${bp.faqA2}" } }
      ]
    }
  ]
}
</script>
</head>
<body>

<nav>
  <a href="/" class="nav-logo">Finmatrix <span class="nav-logo-badge">PRO</span></a>
  <div class="nav-links">
    <a href="/">🏠 Home</a>
    <a href="/calculators/" class="active">🧮 Calculators</a>
    <a href="/articles/">📖 Articles</a>
    <a href="/downloads/">📥 Free Excel &amp; Downloads</a>
    <a href="/about.html">About</a>
    <a href="/contact.html">Contact</a>
    <button class="theme-toggle theme-toggle-btn" onclick="toggleTheme()">☀️ Light Mode</button>
    <a href="/calculators/" class="nav-cta">Explore Tools →</a>
  </div>
  <button class="menu-btn" onclick="toggleMobileMenu()">☰ Menu</button>
</nav>

<div class="calc-page">
  <div class="breadcrumb">
    <a href="/">Home</a> <span class="sep">/</span> <a href="/calculators/">Calculators</a> <span class="sep">/</span> <span>${bp.shortName}</span>
  </div>

  <div style="margin-bottom:28px;">
    <h1 style="font-family:var(--font-heading);font-size:clamp(1.8rem,4vw,2.4rem);font-weight:800;">${bp.name}</h1>
    <p class="calc-desc" style="color:var(--text-muted);font-size:0.95rem;">${bp.description}</p>
  </div>

  <div class="direct-answer-box" style="background:rgba(0,212,170,0.06);border-left:4px solid var(--accent);padding:16px 20px;border-radius:8px;margin-bottom:24px;font-size:0.95rem;line-height:1.6;color:var(--text);">
    <strong>Direct Summary:</strong> ${bp.summary}
  </div>

  <div class="calc-body">
    <div class="calc-inputs">
      <div class="currency-selector-bar" style="display:flex;align-items:center;gap:6px;margin-bottom:18px;flex-wrap:wrap;background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:10px 14px;">
        <span style="font-size:0.82rem;font-weight:700;color:var(--text-muted);margin-right:4px;">Currency:</span>
        <button type="button" class="curr-btn active" data-curr="USD" onclick="changeCurrency('USD', calculateTool)" style="padding:5px 12px;border-radius:6px;border:1px solid var(--accent);background:var(--accent);color:#000;font-weight:700;font-size:0.8rem;cursor:pointer;">$ USD</button>
        <button type="button" class="curr-btn" data-curr="EUR" onclick="changeCurrency('EUR', calculateTool)" style="padding:5px 12px;border-radius:6px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font-weight:700;font-size:0.8rem;cursor:pointer;">€ EUR</button>
        <button type="button" class="curr-btn" data-curr="GBP" onclick="changeCurrency('GBP', calculateTool)" style="padding:5px 12px;border-radius:6px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font-weight:700;font-size:0.8rem;cursor:pointer;">£ GBP</button>
        <button type="button" class="curr-btn" data-curr="INR" onclick="changeCurrency('INR', calculateTool)" style="padding:5px 12px;border-radius:6px;border:1px solid var(--border);background:var(--bg2);color:var(--text);font-weight:700;font-size:0.8rem;cursor:pointer;">₹ INR</button>
      </div>

      <h3><span>Scenario Inputs</span></h3>
      ${fieldsHtml}
      <button class="calc-btn" onclick="calculateTool()">Update Calculation</button>
    </div>

    <div class="calc-outputs">
      <h3><span>Calculated Results</span></h3>
      <div class="result-item">
        <div class="result-label">Primary Result</div>
        <div class="result-val big" id="res-hero-val">$0</div>
        <div class="result-sub" id="res-hero-sub">—</div>
      </div>
      <div class="result-divider"></div>
      <div class="result-item">
        <div class="result-label">Breakdown Summary</div>
        <div class="result-val" id="res-sec-val">$0</div>
        <div class="result-sub" id="res-sec-sub">—</div>
      </div>
      <div class="result-item">
        <div class="result-label">Ratio Indicator</div>
        <div class="result-val" id="res-pct">0%</div>
        <div class="progress-bar"><div class="progress-fill" id="res-fill" style="width:0%"></div></div>
      </div>
      <div id="tool-chart" style="margin-top:18px;"></div>
    </div>
  </div>

  <div class="ai-advice-box" style="margin-top:26px;">
    <div class="ai-advice-header">✦ Finmatrix Mathematical Insights</div>
    <div id="ai-advice-body"></div>
  </div>

  <div id="social-share-bar-container" style="margin-top:20px;"></div>

  <section id="faq" class="seo-section" style="margin-top:32px;background:var(--bg2);border:1px solid var(--border);border-radius:var(--radius);padding:26px;">
    <h2 style="font-family:var(--font-heading);font-size:1.35rem;margin-bottom:14px;">Frequently Asked Questions</h2>
    <div style="margin-bottom:14px;">
      <h3 style="font-size:1rem;margin-bottom:4px;">${bp.faqQ1}</h3>
      <p style="font-size:0.9rem;color:var(--text-muted);margin:0;">${bp.faqA1}</p>
    </div>
    <div>
      <h3 style="font-size:1rem;margin-bottom:4px;">${bp.faqQ2}</h3>
      <p style="font-size:0.9rem;color:var(--text-muted);margin:0;">${bp.faqA2}</p>
    </div>
  </section>
</div>

<footer>
  <div class="container">
    <div class="footer-bottom">
      <span>© 2026 Finmatrix. All rights reserved.</span>
      <a href="/privacy-policy.html" style="color:var(--text-muted);">Privacy Policy</a>
    </div>
  </div>
</footer>

<script src="/js/main.js"></script>
<script src="/js/charts.js"></script>
<script src="/js/tool-engine.js"></script>
<script src="/js/analytics.js"></script>
<script>
function calculateTool() {
${bp.computeBody}
}
initCurrencySelector(calculateTool);
if (typeof renderSocialShareBar === 'function') {
  renderSocialShareBar('social-share-bar-container', '${bp.name} — Finmatrix', window.location.href);
}
calculateTool();
</script>
</body>
</html>`;
}

export function createToolFromPreset(presetId, shouldBuild = true) {
  const calcsPath = path.join(ROOT_DIR, 'config', 'calculators.json');
  const calcs = JSON.parse(fs.readFileSync(calcsPath, 'utf8'));
  const existingIds = new Set(calcs.map((c) => c.id));

  let bp = null;
  if (presetId && presetId !== 'next') {
    bp = TOOL_BLUEPRINTS.find((b) => b.id === presetId);
  } else {
    bp = TOOL_BLUEPRINTS.find((b) => !existingIds.has(b.id));
  }

  if (!bp) {
    throw new Error(presetId && presetId !== 'next'
      ? `Tool blueprint "${presetId}" not found.`
      : 'All curated tool blueprints have already been deployed!');
  }

  const outHtmlPath = path.join(ROOT_DIR, 'calculators', `${bp.id}.html`);
  fs.writeFileSync(outHtmlPath, renderCalculatorHtml(bp), 'utf8');
  console.log(`[OK] Generated calculator page: calculators/${bp.id}.html`);

  if (!existingIds.has(bp.id)) {
    calcs.push({
      id: bp.id,
      name: bp.name,
      shortName: bp.shortName,
      category: bp.category,
      url: `/calculators/${bp.id}.html`,
      icon: bp.icon,
      badge: bp.badge,
      popular: true,
      description: bp.description,
      keywords: bp.keywords
    });
    fs.writeFileSync(calcsPath, JSON.stringify(calcs, null, 2), 'utf8');
    console.log(`[OK] Registered "${bp.id}" in config/calculators.json (Total: ${calcs.length})`);
  }

  if (shouldBuild) {
    console.log('--- Running npm run build to sync calculator grids, navbars, sitemap & dashboard ---');
    execSync('npm run build', { stdio: 'inherit', cwd: ROOT_DIR });
  }
  return bp;
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirect) {
  const args = process.argv.slice(2);
  const presetIdx = args.indexOf('--preset');
  const preset = presetIdx !== -1 && args[presetIdx + 1] ? args[presetIdx + 1] : 'next';
  const buildFlag = args.includes('--build');
  if (args.includes('--list')) {
    console.log(JSON.stringify(TOOL_BLUEPRINTS.map(({ id, name, category, badge }) => ({ id, name, category, badge })), null, 2));
  } else {
    createToolFromPreset(preset, buildFlag);
  }
}
