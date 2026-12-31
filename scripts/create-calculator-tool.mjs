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
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Negotiating a <strong>1.0% lower commission</strong> on a <strong>' + fmtCurrency(price) + '</strong> sale adds <strong>' + fmtCurrency(price * 0.01) + '</strong> directly to your walk-away cash.</span></div>' +
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Your total selling friction (commissions + closing + repairs) is <strong>' + fmtCurrency(commCost + closeCost + repairs) + '</strong> (<strong>' + (price > 0 ? (((commCost + closeCost + repairs) / price) * 100).toFixed(1) : '0') + '%</strong> of sale price).</span></div>';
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
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Automating <strong>' + fmtCurrency(monthlyReq / 4.33) + '/week</strong> reaches <strong>' + fmtCurrency(target) + '</strong> in <strong>' + years + ' years</strong>.</span></div>' +
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>At <strong>' + (apy * 100).toFixed(2) + '% APY</strong>, compounding pays for <strong>' + fmtCurrency(interestEarned) + '</strong> of your final goal automatically.</span></div>';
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
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Compounding <strong>' + n + ' times/year</strong> lifts <strong>' + (apr * 100).toFixed(2) + '% APR</strong> to <strong>' + (apy * 100).toFixed(3) + '% APY</strong>, adding <strong>' + fmtCurrency(extraYield) + '</strong> in pure compounding gains over <strong>' + yrs + ' years</strong>.</span></div>';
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
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Each year <strong>' + fmtCurrency(perRung) + '+</strong> unlocks penalty-free, while earning <strong>' + fmtCurrency(totalInt) + '</strong> in cumulative fixed yield.</span></div>';
    `
  }
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const SAFE_DYNAMIC_CATEGORIES = new Set(['loans', 'debt', 'income-tax', 'housing', 'savings-investing']);

const DYNAMIC_FORMULA_TEMPLATES = {
  retirement_cap_growth: {
    defaultParams: {
      label1: 'Annual Gross Salary ($)', val1: 90000, step1: 2500,
      label2: 'Annual Contribution Amount ($)', val2: 24500, step2: 500,
      label3: 'Employer Match (%)', val3: 4.0, step3: 0.5,
      label4: 'Years Until Retirement', val4: 20, step4: 1
    },
    buildComputeBody: () => `
      const salary = Math.max(0, parseFloat(document.getElementById('f1').value) || 0);
      const contrib = Math.max(0, parseFloat(document.getElementById('f2').value) || 0);
      const matchPct = Math.max(0, parseFloat(document.getElementById('f3').value) || 0) / 100;
      const years = Math.max(1, Math.min(50, parseFloat(document.getElementById('f4').value) || 20));
      const r = 0.07 / 12;
      const n = Math.round(years * 12);
      const annualMatch = salary * matchPct;
      const monthlyTotal = (contrib + annualMatch) / 12;
      const fv = r === 0 ? monthlyTotal * n : monthlyTotal * ((Math.pow(1 + r, n) - 1) / r);
      const principalPutIn = (contrib + annualMatch) * years;
      const taxShield = contrib * 0.22;
      const growthOnly = Math.max(0, fv - principalPutIn);
      const sharePct = fv > 0 ? Math.min(100, (growthOnly / fv) * 100) : 0;

      document.getElementById('res-hero-val').textContent = fmtCurrency(fv);
      document.getElementById('res-hero-sub').textContent = 'Projected Balance in ' + years + ' Yrs (7% Avg Return)';
      document.getElementById('res-sec-val').textContent = fmtCurrency(annualMatch + taxShield);
      document.getElementById('res-sec-sub').textContent = 'Annual Free Employer Match (' + fmtCurrency(annualMatch) + ') + ~22% Tax Deferral (' + fmtCurrency(taxShield) + ')';
      document.getElementById('res-pct').textContent = sharePct.toFixed(0) + '%';
      document.getElementById('res-fill').style.width = sharePct + '%';

      renderDonutChart('tool-chart', [
        { label: 'Your Deposits', value: contrib * years, color: '#0098ff' },
        { label: 'Employer Match', value: annualMatch * years, color: '#00d4aa' },
        { label: 'Compound Growth', value: growthOnly, color: '#f59e0b' }
      ], 'Retirement Nest Egg Mix');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Contributing <strong>' + fmtCurrency(contrib / 12) + '/mo</strong> plus <strong>' + fmtCurrency(annualMatch / 12) + '/mo</strong> match builds <strong>' + fmtCurrency(fv) + '</strong> over <strong>' + years + ' years</strong>.</span></div>' +
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Every extra <strong>$100/month</strong> compounded at 7% adds <strong>' + fmtCurrency(100 * ((Math.pow(1 + r, n) - 1) / r)) + '</strong> by retirement.</span></div>';
    `
  },
  tax_bracket_impact: {
    defaultParams: {
      label1: 'Annual Gross Household Income ($)', val1: 95000, step1: 1000,
      label2: 'Standard or Itemized Deduction ($)', val2: 16100, step2: 100,
      label3: 'Pre-Tax 401(k) / HSA Deposits ($)', val3: 6000, step3: 500,
      label4: 'Estimated Effective Tax Rate (%)', val4: 18.5, step4: 0.5
    },
    buildComputeBody: () => `
      const gross = Math.max(0, parseFloat(document.getElementById('f1').value) || 0);
      const ded = Math.max(0, parseFloat(document.getElementById('f2').value) || 0);
      const pretax = Math.max(0, parseFloat(document.getElementById('f3').value) || 0);
      const effRate = Math.max(0, Math.min(60, parseFloat(document.getElementById('f4').value) || 0)) / 100;
      const taxable = Math.max(0, gross - ded - pretax);
      const estTax = taxable * effRate;
      const fica = Math.min(gross, 184500) * 0.0765;
      const totalTax = estTax + fica;
      const netAnnual = Math.max(0, gross - totalTax - pretax);
      const takeHomePct = gross > 0 ? Math.min(100, (netAnnual / gross) * 100) : 0;

      document.getElementById('res-hero-val').textContent = fmtCurrency(netAnnual / 12) + '/mo';
      document.getElementById('res-hero-sub').textContent = 'Estimated Take-Home Pay (' + fmtCurrency(netAnnual) + '/yr)';
      document.getElementById('res-sec-val').textContent = fmtCurrency(totalTax);
      document.getElementById('res-sec-sub').textContent = 'Taxable Income: ' + fmtCurrency(taxable) + ' • Pre-Tax Shield: ' + fmtCurrency(pretax * effRate);
      document.getElementById('res-pct').textContent = takeHomePct.toFixed(1) + '%';
      document.getElementById('res-fill').style.width = takeHomePct + '%';

      renderDonutChart('tool-chart', [
        { label: 'Net Take-Home', value: netAnnual, color: '#00d4aa' },
        { label: 'Income + FICA Tax', value: totalTax, color: '#ff6b35' },
        { label: 'Pre-Tax Savings', value: pretax, color: '#0098ff' }
      ], 'Annual Paycheck Split');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Deductions and pre-tax contributions shield <strong>' + fmtCurrency(ded + pretax) + '</strong> from income tax, keeping <strong>' + takeHomePct.toFixed(1) + '%</strong> of gross pay in your pocket + savings.</span></div>';
    `
  },
  loan_amortization_rate: {
    defaultParams: {
      label1: 'Loan Principal Amount ($)', val1: 350000, step1: 5000,
      label2: 'Loan Term (Years)', val2: 30, step2: 5,
      label3: 'Current Interest Rate (%)', val3: 6.75, step3: 0.125,
      label4: 'Target / Lower Rate (%)', val4: 6.0, step4: 0.125
    },
    buildComputeBody: () => `
      const P = Math.max(0, parseFloat(document.getElementById('f1').value) || 0);
      const yrs = Math.max(1, Math.min(40, parseFloat(document.getElementById('f2').value) || 30));
      const r1 = Math.max(0, parseFloat(document.getElementById('f3').value) || 0) / 100 / 12;
      const r2 = Math.max(0, parseFloat(document.getElementById('f4').value) || 0) / 100 / 12;
      const n = Math.round(yrs * 12);
      const calcPmt = (r) => r === 0 ? P / n : P * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
      const pmt1 = calcPmt(r1);
      const pmt2 = calcPmt(r2);
      const totalInt1 = Math.max(0, pmt1 * n - P);
      const totalInt2 = Math.max(0, pmt2 * n - P);
      const savingsMonthly = pmt1 - pmt2;
      const savingsTotal = totalInt1 - totalInt2;
      const intShare = (P + totalInt1) > 0 ? Math.min(100, (totalInt1 / (P + totalInt1)) * 100) : 0;

      document.getElementById('res-hero-val').textContent = fmtCurrency(pmt1) + '/mo';
      document.getElementById('res-hero-sub').textContent = 'vs ' + fmtCurrency(pmt2) + '/mo at ' + (r2 * 1200).toFixed(2) + '%';
      document.getElementById('res-sec-val').textContent = fmtCurrency(Math.abs(savingsTotal));
      document.getElementById('res-sec-sub').textContent = (savingsTotal >= 0 ? 'Lifetime Savings: ' : 'Extra Cost: ') + fmtCurrency(Math.abs(savingsMonthly)) + '/mo over ' + yrs + ' yrs';
      document.getElementById('res-pct').textContent = intShare.toFixed(0) + '%';
      document.getElementById('res-fill').style.width = intShare + '%';

      renderDonutChart('tool-chart', [
        { label: 'Loan Principal', value: P, color: '#00d4aa' },
        { label: 'Total Interest Cost', value: totalInt1, color: '#ff6b35' }
      ], 'Principal vs Interest Ratio');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Lowering your rate to <strong>' + (r2 * 1200).toFixed(2) + '%</strong> changes your payment by <strong>' + fmtCurrency(Math.abs(savingsMonthly)) + '/mo</strong> (<strong>' + fmtCurrency(Math.abs(savingsTotal)) + '</strong> total over <strong>' + yrs + ' years</strong>).</span></div>';
    `
  },
  savings_hysa_cd: {
    defaultParams: {
      label1: 'Initial Deposit ($)', val1: 20000, step1: 500,
      label2: 'Monthly Contribution ($)', val2: 400, step2: 50,
      label3: 'Annual Yield / APY (%)', val3: 4.5, step3: 0.1,
      label4: 'Time Horizon (Years)', val4: 5, step4: 1
    },
    buildComputeBody: () => `
      const P = Math.max(0, parseFloat(document.getElementById('f1').value) || 0);
      const m = Math.max(0, parseFloat(document.getElementById('f2').value) || 0);
      const apy = Math.max(0, parseFloat(document.getElementById('f3').value) || 0) / 100;
      const yrs = Math.max(1, Math.min(40, parseFloat(document.getElementById('f4').value) || 5));
      const r = apy / 12;
      const n = Math.round(yrs * 12);
      const fv = r === 0 ? P + m * n : P * Math.pow(1 + r, n) + m * ((Math.pow(1 + r, n) - 1) / r);
      const cashIn = P + m * n;
      const earned = Math.max(0, fv - cashIn);
      const bankCompare = P * Math.pow(1 + 0.0045 / 12, n) + m * ((Math.pow(1 + 0.0045 / 12, n) - 1) / (0.0045 / 12));
      const extraEarned = Math.max(0, fv - bankCompare);
      const yieldPct = fv > 0 ? Math.min(100, (earned / fv) * 100) : 0;

      document.getElementById('res-hero-val').textContent = fmtCurrency(fv);
      document.getElementById('res-hero-sub').textContent = yrs + '-Yr Ending Value at ' + (apy * 100).toFixed(2) + '% APY';
      document.getElementById('res-sec-val').textContent = fmtCurrency(earned);
      document.getElementById('res-sec-sub').textContent = 'Extra Interest vs 0.45% Avg Bank: +' + fmtCurrency(extraEarned);
      document.getElementById('res-pct').textContent = yieldPct.toFixed(1) + '%';
      document.getElementById('res-fill').style.width = yieldPct + '%';

      renderDonutChart('tool-chart', [
        { label: 'Cash Deposited', value: cashIn, color: '#0098ff' },
        { label: 'Interest Earned', value: earned, color: '#00d4aa' }
      ], 'Savings Balance Breakdown');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>At <strong>' + (apy * 100).toFixed(2) + '% APY</strong>, you earn <strong>' + fmtCurrency(extraEarned) + '</strong> more than a typical 0.45% bank checking/savings account over <strong>' + yrs + ' years</strong>.</span></div>';
    `
  },
  credit_debt_payoff: {
    defaultParams: {
      label1: 'Total Debt Balance ($)', val1: 8500, step1: 250,
      label2: 'Current APR (%)', val2: 22.9, step2: 0.5,
      label3: 'Monthly Payment ($)', val3: 325, step3: 25,
      label4: 'Target Lower APR (%)', val4: 11.5, step4: 0.5
    },
    buildComputeBody: () => `
      const bal = Math.max(0, parseFloat(document.getElementById('f1').value) || 0);
      const apr1 = Math.max(0, parseFloat(document.getElementById('f2').value) || 0) / 100 / 12;
      const pmt = Math.max(10, parseFloat(document.getElementById('f3').value) || 10);
      const apr2 = Math.max(0, parseFloat(document.getElementById('f4').value) || 0) / 100 / 12;
      const sim = (r) => {
        if (bal <= 0) return { months: 0, interest: 0 };
        if (r > 0 && pmt <= bal * r) return { months: 999, interest: bal * 2 };
        let b = bal, m = 0, totInt = 0;
        while (b > 0.01 && m < 360) {
          const i = b * r;
          totInt += i;
          b = b + i - pmt;
          m++;
        }
        return { months: m, interest: Math.max(0, totInt) };
      };
      const cur = sim(apr1);
      const alt = sim(apr2);
      const saved = Math.max(0, cur.interest - alt.interest);
      const sharePct = (bal + cur.interest) > 0 ? Math.min(100, (cur.interest / (bal + cur.interest)) * 100) : 0;

      document.getElementById('res-hero-val').textContent = cur.months >= 360 ? 'Payment Too Low' : cur.months + ' Months';
      document.getElementById('res-hero-sub').textContent = (cur.months / 12).toFixed(1) + ' Years Until Debt-Free at ' + (apr1 * 1200).toFixed(1) + '% APR';
      document.getElementById('res-sec-val').textContent = fmtCurrency(cur.interest);
      document.getElementById('res-sec-sub').textContent = 'Total Interest Paid • Refi to ' + (apr2 * 1200).toFixed(1) + '% Saves ' + fmtCurrency(saved);
      document.getElementById('res-pct').textContent = sharePct.toFixed(0) + '%';
      document.getElementById('res-fill').style.width = sharePct + '%';

      renderDonutChart('tool-chart', [
        { label: 'Principal Debt', value: bal, color: '#0098ff' },
        { label: 'Interest Cost', value: cur.interest, color: '#ff6b35' }
      ], 'Debt Payoff Cost Mix');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Paying <strong>' + fmtCurrency(pmt) + '/mo</strong> clears <strong>' + fmtCurrency(bal) + '</strong> in <strong>' + cur.months + ' months</strong>; moving to <strong>' + (apr2 * 1200).toFixed(1) + '% APR</strong> cuts <strong>' + fmtCurrency(saved) + '</strong> in interest charges.</span></div>';
    `
  },
  ratio_threshold_budget: {
    defaultParams: {
      label1: 'Annual Household Income ($)', val1: 85000, step1: 1000,
      label2: 'Monthly Fixed Housing / Obligation ($)', val2: 1950, step2: 50,
      label3: 'Other Monthly Debt / Bills ($)', val3: 450, step3: 25,
      label4: 'Monthly Savings Goal ($)', val4: 550, step4: 50
    },
    buildComputeBody: () => `
      const incomeMo = Math.max(1, (parseFloat(document.getElementById('f1').value) || 0) / 12);
      const housing = Math.max(0, parseFloat(document.getElementById('f2').value) || 0);
      const debts = Math.max(0, parseFloat(document.getElementById('f3').value) || 0);
      const save = Math.max(0, parseFloat(document.getElementById('f4').value) || 0);
      const left = Math.max(0, incomeMo - housing - debts - save);
      const dti = ((housing + debts) / incomeMo) * 100;

      document.getElementById('res-hero-val').textContent = fmtCurrency(left) + '/mo';
      document.getElementById('res-hero-sub').textContent = 'Remaining Monthly Living & Flexible Cash';
      document.getElementById('res-sec-val').textContent = dti.toFixed(1) + '% DTI';
      document.getElementById('res-sec-sub').textContent = dti <= 36 ? 'Healthy Under 36% Standard Lending Benchmark' : 'Above 36% Benchmark — Trim Obligations';
      document.getElementById('res-pct').textContent = Math.min(100, dti).toFixed(0) + '%';
      document.getElementById('res-fill').style.width = Math.min(100, dti) + '%';

      renderDonutChart('tool-chart', [
        { label: 'Housing / Fixed', value: housing, color: '#ff6b35' },
        { label: 'Debt & Bills', value: debts, color: '#f59e0b' },
        { label: 'Savings + Cash Left', value: save + left, color: '#00d4aa' }
      ], 'Monthly Household Allocation');

      document.getElementById('ai-advice-body').innerHTML =
        '<div class="ai-tip"><span class="ai-tip-icon">✦</span><span>Your obligations consume <strong>' + dti.toFixed(1) + '%</strong> of gross monthly income, leaving <strong>' + fmtCurrency(save * 12) + '/yr</strong> in planned savings plus <strong>' + fmtCurrency(left) + '/mo</strong> flexibility.</span></div>';
    `
  }
};

function safeScriptJson(val) {
  return JSON.stringify(String(val || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"'))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
}

export function buildBlueprintFromSpec(spec = {}) {
  const templateType = DYNAMIC_FORMULA_TEMPLATES[spec.templateType] ? spec.templateType : 'ratio_threshold_budget';
  const tpl = DYNAMIC_FORMULA_TEMPLATES[templateType];
  const merged = { ...tpl.defaultParams, ...(spec.params || {}) };

  const slug = String(spec.id || spec.toolId || spec.name || 'custom-finance-calculator')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || `finance-tool-${Date.now()}`;
  const category = SAFE_DYNAMIC_CATEGORIES.has(spec.category) ? spec.category : 'loans';

  const cleanText = (v, fb) => escapeHtml(String(v || fb).replace(/'/g, '’'));
  const fields = [
    { id: 'f1', label: cleanText(merged.label1, 'Amount ($)'), value: Number(merged.val1) || 0, step: Number(merged.step1) || 100 },
    { id: 'f2', label: cleanText(merged.label2, 'Term / Limit'), value: Number(merged.val2) || 0, step: Number(merged.step2) || 10 },
    { id: 'f3', label: cleanText(merged.label3, 'Rate (%)'), value: Number(merged.val3) || 0, step: Number(merged.step3) || 0.25 },
    { id: 'f4', label: cleanText(merged.label4, 'Target'), value: Number(merged.val4) || 0, step: Number(merged.step4) || 1 }
  ];

  return {
    id: slug,
    name: cleanText(spec.name, 'US Personal Finance Calculator'),
    shortName: cleanText(spec.shortName || spec.name, 'Finance Calculator'),
    category,
    icon: String(spec.icon || '🧮').slice(0, 4),
    badge: cleanText(spec.badge, 'Breakout Tool'),
    description: cleanText(spec.description, 'Free interactive personal finance calculator for everyday US households.'),
    keywords: Array.isArray(spec.keywords) ? spec.keywords.map((k) => cleanText(k, '')).filter(Boolean) : ['personal finance calculator'],
    summary: cleanText(spec.summary, 'Enter your real household numbers to see an instant financial breakdown.'),
    fields,
    faqQ1: cleanText(spec.faqQ1, 'How does this calculator work?'),
    faqA1: cleanText(spec.faqA1, 'It calculates your personal finance projection locally inside your browser using transparent formulas.'),
    faqQ2: cleanText(spec.faqQ2, 'Is my data private?'),
    faqA2: cleanText(spec.faqA2, 'Yes—100% of calculations happen client-side in your browser with zero tracking or sign-up.'),
    computeBody: tpl.buildComputeBody()
  };
}

export function createCalculatorFromBlueprint(spec, {
  shouldBuild = true,
  calculatorsDir = null,
  calculatorsJsonPath = null
} = {}) {
  const bp = buildBlueprintFromSpec(spec);
  const targetDir = calculatorsDir || path.join(ROOT_DIR, 'calculators');
  const calcsPath = calculatorsJsonPath || path.join(ROOT_DIR, 'config', 'calculators.json');
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

  const calcs = fs.existsSync(calcsPath) ? JSON.parse(fs.readFileSync(calcsPath, 'utf8')) : [];
  const existingIds = new Set(calcs.map((c) => c.id));

  const outHtmlPath = path.join(targetDir, `${bp.id}.html`);
  fs.writeFileSync(outHtmlPath, renderCalculatorHtml(bp), 'utf8');

  if (!existingIds.has(bp.id)) {
    calcs.push({
      id: bp.id,
      name: spec.name || bp.name,
      shortName: spec.shortName || bp.shortName,
      category: bp.category,
      url: `/calculators/${bp.id}.html`,
      icon: bp.icon,
      badge: spec.badge || bp.badge,
      popular: true,
      description: spec.description || bp.description,
      keywords: Array.isArray(spec.keywords) ? spec.keywords : bp.keywords
    });
    fs.writeFileSync(calcsPath, JSON.stringify(calcs, null, 2), 'utf8');
  }

  if (shouldBuild && !calculatorsDir && !calculatorsJsonPath) {
    execSync('npm run build', { stdio: 'inherit', cwd: ROOT_DIR });
  }
  return { blueprint: bp, filePath: outHtmlPath, url: `/calculators/${bp.id}.html` };
}

function renderCalculatorHtml(bp) {
  const url = `/calculators/${bp.id}.html`;
  const fullUrl = `https://finmatrix.cloud${url}`;
  const cleanJsonText = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${fullUrl}#app`,
        name: cleanJsonText(bp.name),
        url: fullUrl,
        applicationCategory: 'FinanceApplication',
        operatingSystem: 'All',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
      },
      {
        '@type': 'FAQPage',
        '@id': `${fullUrl}#faq`,
        mainEntity: [
          { '@type': 'Question', name: cleanJsonText(bp.faqQ1), acceptedAnswer: { '@type': 'Answer', text: cleanJsonText(bp.faqA1) } },
          { '@type': 'Question', name: cleanJsonText(bp.faqQ2), acceptedAnswer: { '@type': 'Answer', text: cleanJsonText(bp.faqA2) } }
        ]
      }
    ]
  }, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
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
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=20261230_4">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="theme-color" content="#0b1f33">
<script type="application/ld+json">
${jsonLd}
</script>
</head>
<body>

<nav>
  <a href="/" class="nav-logo">Finmatrix <span class="nav-logo-badge">PRO</span></a>
  <div class="nav-links">
    <a href="/">🏠 Home</a>
    <a href="/calculators/" class="active">🧮 Calculators</a>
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
          <a href="/">Home</a> <span class="sep">/</span> <a href="/calculators/">Calculators</a> <span class="sep">/</span> <span>${bp.shortName}</span>
        </div>
        <span class="page-hero-eyebrow">2026 Personal Finance Tool · 100% Free &amp; Private</span>
        <h1>${bp.name}</h1>
        <p class="page-hero-sub">${bp.description}</p>
      </div>
      <div class="stickyman-hero-visual">
        <img src="${bp.category === 'debt' ? '/assets/images/stickyman-debt-credit.svg' : bp.category === 'housing' ? '/assets/images/stickyman-quiz-house-poor.svg' : bp.category === 'savings-investing' ? '/assets/images/stickyman-retirement-wealth.svg' : '/assets/images/stickyman-calculators-hub.svg'}" alt="Finmatrix Stickyman calculator illustration">
      </div>
    </div>
  </div>
</header>

<div class="calc-page">
  <div class="direct-answer-box" style="background:var(--accent-soft);border-left:4px solid var(--accent);padding:16px 20px;border-radius:8px;margin-bottom:24px;font-size:0.95rem;line-height:1.6;color:var(--text);">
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
  renderSocialShareBar('social-share-bar-container', ${safeScriptJson(bp.name + ' — Finmatrix')}, window.location.href);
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
