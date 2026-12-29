'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = __dirname;

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

// In-memory stores (ephemeral container — no persistent DB configured)
const leadsLog = [];
const affiliateClicksLog = [];

const BLOCKED_PREFIXES = [
  '/.git',
  '/.github',
  '/node_modules',
  '/scripts',
  '/data',
  '/workflows',
  '/tests',
  '/src',
  '/server.js',
  '/package.json',
  '/package-lock.json'
];

const BLOCKED_EXTENSIONS = new Set(['.php', '.py', '.bat', '.db', '.env']);

// Netlify _redirects parity
const REDIRECTS = {
  '/articles/avalanche-vs-snowball-debt.html': '/articles/debt-snowball-vs-avalanche-calculator.html',
  '/articles/ultimate-credit-card-debt-elimination-guide.html': '/calculators/credit-card-payoff-calculator.html',
  '/articles/hysa-vs-cd-2025.html': '/calculators/hysa-vs-cd-calculator.html',
  '/articles/rent-vs-buy-2025.html': '/calculators/rent-vs-buy-calculator.html',
  '/articles/roth-ira-vs-401k.html': '/calculators/roth-vs-traditional-ira-calculator.html',
  '/articles/how-to-build-emergency-fund.html': '/calculators/emergency-fund-calculator.html',
  '/articles/50-30-20-rule-budgeting.html': '/calculators/paycheck-calculator.html',
  '/articles/what-is-the-4-percent-rule.html': '/calculators/fire-calculator.html',
  '/articles/boost-credit-score-30-days.html': '/calculators/debt-elimination-planner.html',
  '/articles/investing-50-dollars.html': '/calculators/compound-interest-calculator.html',
  '/articles/side-hustles-1000-month.html': '/calculators/hourly-to-salary-calculator.html'
};

const CATEGORY_FALLBACKS = {
  'balance-transfer': '/calculators/debt-elimination-planner.html',
  debt: '/calculators/debt-elimination-planner.html',
  'credit-card': '/calculators/credit-card-payoff-calculator.html',
  'personal-loan': '/calculators/loan-calculator.html',
  mortgage: '/calculators/payment-calculator.html',
  loans: '/calculators/payment-calculator.html',
  payment: '/calculators/payment-calculator.html',
  hysa: '/calculators/hysa-vs-cd-calculator.html',
  savings: '/calculators/hysa-vs-cd-calculator.html',
  emergency: '/calculators/emergency-fund-calculator.html',
  investing: '/calculators/retirement-calculator.html',
  retirement: '/calculators/retirement-calculator.html',
  ira: '/calculators/roth-vs-traditional-ira-calculator.html',
  '401k': '/calculators/401k-calculator.html',
  tax: '/calculators/paycheck-calculator.html',
  'tax-software': '/calculators/paycheck-calculator.html',
  'student-loan': '/calculators/student-loan-calculator.html'
};

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeRedirectTarget(value) {
  if (typeof value !== 'string' || !value) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  return isValidHttpUrl(value);
}

function sanitizeText(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, 500);
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isOfferLive(globalActive, offer) {
  if (!globalActive || !offer) return false;
  const rawUrl = typeof offer.url === 'string' ? offer.url.trim() : '';
  const active = offer.active !== undefined ? Boolean(offer.active) : true;
  const isPlaceholder =
    !rawUrl || rawUrl.includes('example.com') || rawUrl.includes('REPLACE_ME');
  return active && !isPlaceholder && isValidHttpUrl(rawUrl);
}

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

// Node.js port of go.php affiliate switchboard
app.get('/go.php', (req, res) => {
  let config = { affiliates_active: false, offers: [] };
  try {
    const raw = fs.readFileSync(path.join(ROOT_DIR, 'config', 'affiliates.json'), 'utf8');
    config = JSON.parse(raw);
  } catch {
    // Fallback to safe defaults if config cannot be read
  }

  const globalActive = Boolean(config.affiliates_active);
  const offers = Array.isArray(config.offers) ? config.offers : [];

  const offerId = sanitizeText(req.query.offer || req.query.to || '');
  const subId = sanitizeText(req.query.subid || req.query.sid || '');

  let destinationUrl = '/calculators/';
  let matchedOffer = null;
  let isAffiliateRedirect = false;

  if (offerId) {
    matchedOffer = offers.find((o) => o && o.id === offerId) || null;

    if (!matchedOffer) {
      const candidates = offers.filter((o) => o && o.category === offerId);
      if (candidates.length > 0) {
        matchedOffer = candidates.find((c) => isOfferLive(globalActive, c)) || candidates[0];
      }
    }

    if (matchedOffer) {
      if (isOfferLive(globalActive, matchedOffer)) {
        const parsed = new URL(matchedOffer.url.trim());
        if (subId) {
          parsed.searchParams.set('subid', subId);
        }
        destinationUrl = parsed.toString();
        isAffiliateRedirect = true;
      } else if (
        matchedOffer.fallback_url &&
        isSafeRedirectTarget(matchedOffer.fallback_url)
      ) {
        destinationUrl = matchedOffer.fallback_url;
      } else if (Object.prototype.hasOwnProperty.call(CATEGORY_FALLBACKS, matchedOffer.category)) {
        destinationUrl = CATEGORY_FALLBACKS[matchedOffer.category];
      }
    } else if (Object.prototype.hasOwnProperty.call(CATEGORY_FALLBACKS, offerId)) {
      destinationUrl = CATEGORY_FALLBACKS[offerId];
    }
  }

  affiliateClicksLog.push({
    timestamp: new Date().toISOString(),
    offerId,
    brand: (matchedOffer && matchedOffer.brand) || 'Unknown',
    status: isAffiliateRedirect ? 'LIVE_AFFILIATE' : 'INTERNAL_FALLBACK',
    destinationUrl,
    subId
  });
  if (affiliateClicksLog.length > 1000) affiliateClicksLog.shift();

  res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  return res.redirect(302, destinationUrl);
});

// Node.js port of subscribe.php lead capture endpoint
app.options('/subscribe.php', (_req, res) => {
  res.sendStatus(204);
});

app.post('/subscribe.php', (req, res) => {
  const input = req.body && typeof req.body === 'object' ? req.body : {};
  const name = sanitizeText(input.name, 'Subscriber') || 'Subscriber';
  const email = sanitizeText(input.email).toLowerCase();
  const phone = sanitizeText(input.phone);
  const resourceId = sanitizeText(input.resource_id, 'general-newsletter');
  const resourceTitle = sanitizeText(input.resource_title, 'Finmatrix Financial Toolkit');
  const rawDownloadUrl = sanitizeText(
    input.download_url || input.excel_url,
    '/downloads/Debt-Snowball-vs-Avalanche-Payoff-Tracker.xlsx'
  );
  const downloadUrl = isSafeRedirectTarget(rawDownloadUrl)
    ? rawDownloadUrl
    : '/downloads/Debt-Snowball-vs-Avalanche-Payoff-Tracker.xlsx';

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  leadsLog.push({
    timestamp: new Date().toISOString(),
    name,
    email,
    phone,
    resourceId,
    resourceTitle,
    downloadUrl,
    sourcePage: sanitizeText(input.source_page),
    utmSource: sanitizeText(input.utm_source, 'organic')
  });
  if (leadsLog.length > 1000) leadsLog.shift();

  return res.json({
    success: true,
    message: `Lead captured successfully! Download unlocked for ${email}`,
    download_url: downloadUrl
  });
});

// Handle Netlify-style form POST fallback from js/main.js
app.post('/', (_req, res) => {
  return res.status(200).json({ success: true });
});

// Enforce redirects from _redirects
app.use((req, res, next) => {
  const target = Object.prototype.hasOwnProperty.call(REDIRECTS, req.path)
    ? REDIRECTS[req.path]
    : null;
  if (target) {
    return res.redirect(301, target);
  }
  return next();
});

// Block access to repository internals, server scripts, and PHP files
app.use((req, res, next) => {
  const reqPath = (req.path || '/').toLowerCase();
  if (
    BLOCKED_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`)) ||
    BLOCKED_EXTENSIONS.has(path.extname(reqPath))
  ) {
    return res.status(404).type('text/plain').send('Not found');
  }
  return next();
});

// Serve static site with UTF-8 headers matching netlify.toml
app.use(
  express.static(ROOT_DIR, {
    extensions: ['html'],
    dotfiles: 'ignore',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.css')) {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
      } else if (filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      }
    }
  })
);

// 404 fallback
app.use((_req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

app.listen(PORT, HOST, () => {
  console.log(`Finmatrix server listening on http://${HOST}:${PORT}`);
});
