/**
 * FinMatrix — Interactive Personal Finance Quiz & Calculator Directory Engine
 * Powers:
 *   1. Flagship 10-question Hero Quiz → Personalized US Money Archetype & 90-Day Plan
 *   2. 6 Targeted Mini-Quizzes (modal flow) → Direct Calculator Bridges
 *   3. Optional N8N_WEBHOOK_URL submission with offline/local demo fallback
 *   4. Categorized SEO Calculator Directory search & filter
 */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     Config: Reads window.N8N_WEBHOOK_URL first, then /config/site.json.
     Falls back smoothly to local demo mode when unreachable or unconfigured.
     ------------------------------------------------------------------------ */
  let N8N_WEBHOOK_URL = typeof window.N8N_WEBHOOK_URL === 'string'
    ? window.N8N_WEBHOOK_URL.trim()
    : '';

  const DEFAULT_WEBHOOK_TIMEOUT_MS = 4500;
  const STORAGE_KEY_RESULT = 'finmatrix_last_archetype_v1';

  /* ------------------------------------------------------------------------
     Flagship 10-Question Quiz
     ------------------------------------------------------------------------ */
  const FLAGSHIP_QUESTIONS = [
    {
      id: 'credit_card_apr',
      topic: 'Credit Cards',
      question: 'Be honest: what is your credit card APR doing to your balance right now?',
      context: 'US average credit card APRs sit above 21% — interest compounds quietly every month.',
      options: [
        { key: 'A', label: 'Paid in full every month — banks hate this one weird trick.', scores: { optimizer: 2, match: 1 } },
        { key: 'B', label: 'Carrying a balance around 18%–29% APR and paying mostly interest.', scores: { firefighter: 4 } },
        { key: 'C', label: 'Juggling a 0% intro APR promo and watching the expiration clock.', scores: { firefighter: 2, optimizer: 1 } },
        { key: 'D', label: 'Honestly? I have not checked my APR statement since last year.', scores: { firefighter: 3, cash: 1 } }
      ]
    },
    {
      id: 'debt_strategy',
      topic: 'Debt Playbook',
      question: 'If you have two or more balances (cards, auto, student loans), how do you pick what gets extra cash?',
      context: 'Debt Avalanche (highest APR first) saves the most interest; Snowball clears small bills fastest.',
      options: [
        { key: 'A', label: 'No high-interest debt — just fixed low-rate payments or $0.', scores: { optimizer: 2 } },
        { key: 'B', label: 'Attacking the highest APR first like a spreadsheet sniper.', scores: { optimizer: 2, firefighter: 1 } },
        { key: 'C', label: 'Sprinkling a little extra everywhere and hoping for the best.', scores: { firefighter: 3 } },
        { key: 'D', label: 'Minimums only for now while I keep up with monthly expenses.', scores: { firefighter: 3, cash: 1 } }
      ]
    },
    {
      id: 'match_401k',
      topic: '401(k) Match',
      question: 'If your employer offers a 401(k) match, how much of that free money are you claiming?',
      context: 'The 2026 IRS 401(k) employee deferral limit is $24,500 (+ $8,000 catch-up at 50+).',
      options: [
        { key: 'A', label: 'Grabbing 100% of the match — and creeping toward the $24,500 cap.', scores: { optimizer: 3 } },
        { key: 'B', label: 'Contributing something, though probably leaving some match behind.', scores: { match: 4 } },
        { key: 'C', label: 'Not enrolled yet — planning to start after next month\'s bills.', scores: { match: 4, cash: 1 } },
        { key: 'D', label: 'Self-employed / 1099 life — I am my own HR department.', scores: { tax: 3 } }
      ]
    },
    {
      id: 'ira_strategy',
      topic: 'Roth vs. Traditional',
      question: 'When someone asks if your retirement money is Roth or Traditional, what is your inner monologue?',
      context: 'The 2026 IRA limit is $7,500 (+ $1,100 catch-up at age 50+).',
      options: [
        { key: 'A', label: 'I deliberately split tax-free Roth and pre-tax buckets by bracket.', scores: { optimizer: 3 } },
        { key: 'B', label: 'Whatever HR defaulted me into on day one.', scores: { match: 3 } },
        { key: 'C', label: 'I have an IRA sitting in cash because I forgot to pick an index fund.', scores: { match: 2, cash: 2 } },
        { key: 'D', label: 'I will sort out retirement tax rules once my 2026 taxes stop surprising me.', scores: { tax: 2, match: 1 } }
      ]
    },
    {
      id: 'cash_hysa',
      topic: 'Emergency Cash',
      question: 'Where is your emergency fund hanging out right now?',
      context: 'Big-bank checking often pays ~0.01% APY vs. FDIC-insured HYSAs yielding 4x–5x more.',
      options: [
        { key: 'A', label: 'Earning competitive APY in a High-Yield Savings Account or T-bill/CD.', scores: { optimizer: 2 } },
        { key: 'B', label: 'Napping in a 0.01% big-bank checking or standard savings account.', scores: { cash: 4 } },
        { key: 'C', label: 'Under a month of cash — one surprise car repair away from panic.', scores: { cash: 3, firefighter: 1 } },
        { key: 'D', label: 'Invested in stocks because "cash feels lazy" (even for rent money).', scores: { cash: 2, optimizer: 1 } }
      ]
    },
    {
      id: 'emergency_runway',
      topic: 'Safety Net',
      question: 'If your paycheck paused tomorrow, how many months of essential bills could your liquid cash cover?',
      context: 'Most households target 3–6 months of core bills (more for single-income or 1099 earners).',
      options: [
        { key: 'A', label: '6+ months locked and ready — I sleep pretty well.', scores: { optimizer: 2 } },
        { key: 'B', label: '3 to 5 months — solid buffer, maybe room to top off.', scores: { optimizer: 1, cash: 1 } },
        { key: 'C', label: '1 to 2 months — tight if an urgent repair hits too.', scores: { cash: 3 } },
        { key: 'D', label: 'Less than 1 month — relying on credit cards as Plan B.', scores: { cash: 3, firefighter: 2 } }
      ]
    },
    {
      id: 'rent_vs_buy',
      topic: 'Housing',
      question: 'How do you feel about renting vs. buying over the next 5 years?',
      context: 'Closing costs, property taxes, and maintenance usually take 5–7 years to break even.',
      options: [
        { key: 'A', label: 'Renting happily while investing the difference — flexibility wins.', scores: { optimizer: 2 } },
        { key: 'B', label: 'Ready to buy soon, just stress-testing whether the math actually works.', scores: { house: 4 } },
        { key: 'C', label: 'Already own a home and wondering if refinancing or taxes make sense.', scores: { house: 3, tax: 1 } },
        { key: 'D', label: 'Torn — everyone says "rent is throwing money away," but rates hurt.', scores: { house: 3, cash: 1 } }
      ]
    },
    {
      id: 'down_payment',
      topic: 'Down Payment',
      question: 'What does your home down-payment savings look like today?',
      context: 'Under 20% down usually adds monthly PMI, raising your true total payment.',
      options: [
        { key: 'A', label: '20%+ stacked separately — plus closing costs covered.', scores: { optimizer: 2, house: 1 } },
        { key: 'B', label: 'Between 5% and 15% saved, hunting for the right price ceiling.', scores: { house: 4 } },
        { key: 'C', label: 'Under 5% saved — mostly manifesting a surprise rate drop.', scores: { house: 2, cash: 2 } },
        { key: 'D', label: 'Not planning to buy a home anytime soon.', scores: { optimizer: 1, match: 1 } }
      ]
    },
    {
      id: 'tax_filing',
      topic: '2026 Taxes',
      question: 'Which tax filing situation sounds closest to your 2026 return?',
      context: '2026 standard deductions are $16,100 (Single) and $32,200 (Married Filing Jointly).',
      options: [
        { key: 'A', label: 'W-2 Single filer taking the standard deduction — keep it simple.', scores: { match: 1, optimizer: 1 } },
        { key: 'B', label: 'Married Filing Jointly juggling kids, mortgage interest, or two W-2s.', scores: { tax: 3, house: 1 } },
        { key: 'C', label: '1099 / freelance / side-hustle income where IRS taxes sneak up fast.', scores: { tax: 4 } },
        { key: 'D', label: 'I get a big refund every spring and treat it like a surprise bonus.', scores: { tax: 3, cash: 1 } }
      ]
    },
    {
      id: 'windfall_move',
      topic: 'Money Instinct',
      question: 'Plot twist: an unexpected $500 hits your checking account every month. First move?',
      context: 'No textbook wrong answer — this reveals your highest-leverage habit.',
      options: [
        { key: 'A', label: 'Throw every dollar at my highest-APR debt until it hits zero.', scores: { firefighter: 2, optimizer: 1 } },
        { key: 'B', label: 'Split between index funds, Roth IRA, and my employer match.', scores: { optimizer: 2, match: 1 } },
        { key: 'C', label: 'Park it safely for a house down payment or emergency runway.', scores: { house: 2, cash: 2 } },
        { key: 'D', label: 'Set aside a slice for taxes first — April me deserves peace.', scores: { tax: 2 } }
      ]
    }
  ];

  /* ------------------------------------------------------------------------
     Personalized US Money Archetypes (6 Distinct Outcomes)
     ------------------------------------------------------------------------ */
  const ARCHETYPES = {
    firefighter: {
      id: 'firefighter',
      name: 'The APR Firefighter',
      kicker: 'Debt & Credit Priority',
      diagnosis:
        'You have strong earning momentum, but high-APR revolving interest is quietly eating your monthly cash flow faster than savings can grow. Paying off a 22% credit card balance locks in a guaranteed 22% return that no stock index can promise.',
      blindSpot:
        'Paying minimum balances across several cards at once instead of concentrating every extra dollar on the single highest-APR balance (or modeling a 0% balance transfer fee vs. interest saved).',
      plan: [
        { title: 'Days 1–30: Stop the leak.', body: 'List every balance, APR, and minimum payment. Lock in the Debt Avalanche order (highest APR first) in the payoff planner.' },
        { title: 'Days 31–60: Evaluate a 0% bridge.', body: 'Run the math on a 3%–5% balance transfer fee versus what you will pay in interest over the next 12–18 months.' },
        { title: 'Days 61–90: Automate cash rollover.', body: 'When your smallest or costliest card hits $0, immediately roll that full payment onto the next card instead of letting it absorb into spending.' }
      ],
      calculators: [
        { name: 'Debt Avalanche vs. Snowball', category: 'Debt', desc: 'Compare fastest payoff order and exact interest savings across all cards.', url: '/calculators/debt-elimination-planner.html' },
        { name: 'Credit Card Payoff Calculator', category: 'Debt', desc: 'Test 0% intro APR balance transfers and extra monthly payments.', url: '/calculators/credit-card-payoff-calculator.html' },
        { name: 'Debt-to-Income (DTI) Ratio', category: 'Loans', desc: 'See how lowering minimum payments improves lender qualification.', url: '/calculators/debt-to-income-calculator.html' }
      ]
    },
    match: {
      id: 'match',
      name: 'The Match Leaver',
      kicker: 'Retirement & Free Money Priority',
      diagnosis:
        'You are working hard for your paycheck, yet part of your total compensation may be staying in your employer\'s pocket. Even a 50% or 100% 401(k) match beats almost every other investment return available to US households.',
      blindSpot:
        'Delaying contribution increases until your budget feels "perfect," missing years of tax-advantaged compounding and the 2026 $24,500 401(k) / $7,500 IRA caps.',
      plan: [
        { title: 'Days 1–30: Capture 100% of the match.', body: 'Check your payroll portal today and bump your 401(k) deferral to at least the full employer match threshold.' },
        { title: 'Days 31–60: Choose Roth vs. Traditional.', body: 'Compare your current marginal tax bracket against expected retirement brackets to pick the smarter tax bucket.' },
        { title: 'Days 61–90: Schedule auto-escalation.', body: 'Turn on a 1% annual contribution bump tied to raises so your future savings rate grows without pinching today\'s paycheck.' }
      ],
      calculators: [
        { name: '401(k) Growth & Match Calculator', category: 'Retirement', desc: 'Model employer matching formulas up to the 2026 $24,500 limit.', url: '/calculators/401k-calculator.html' },
        { name: 'Roth vs. Traditional IRA (2026)', category: 'Retirement', desc: 'Compare upfront tax deductions against tax-free withdrawals.', url: '/calculators/roth-vs-traditional-ira-calculator.html' },
        { name: 'Paycheck Take-Home Pay (2026)', category: 'Tax', desc: 'Preview the real net paycheck impact of bumping your 401(k) by 2%–5%.', url: '/calculators/paycheck-calculator.html' }
      ]
    },
    cash: {
      id: 'cash',
      name: 'The Cash-Comfort Seeker',
      kicker: 'Emergency Fund & Yield Priority',
      diagnosis:
        'You value safety and peace of mind — which is smart — but keeping emergency cash in a low-yield checking account (or having less than three months saved) exposes you to both inflation drag and sudden surprises. Your safety net should earn real interest while staying FDIC-insured and liquid.',
      blindSpot:
        'Letting idle cash sit at ~0.01% APY in a brick-and-mortar account when moving it to an online HYSA or CD ladder can earn hundreds or thousands more with zero market risk.',
      plan: [
        { title: 'Days 1–30: Set your exact runway number.', body: 'Calculate 3–6 months of core survival bills (housing, utilities, groceries, insurance, minimum debts) — not your full lifestyle spend.' },
        { title: 'Days 31–60: Upgrade your cash home.', body: 'Compare FDIC-insured HYSAs for instant liquidity against fixed-rate CDs for cash you will not touch for 6–12 months.' },
        { title: 'Days 61–90: Put excess cash to work.', body: 'Once your runway is full, redirect future monthly surplus into compounding long-term investments instead of hoarding extra checking cash.' }
      ],
      calculators: [
        { name: 'Emergency Fund Calculator', category: 'Savings', desc: 'Size a realistic 3–6 month reserve around your household essentials.', url: '/calculators/emergency-fund-calculator.html' },
        { name: 'HYSA vs. CD Yield Calculator', category: 'Savings', desc: 'Compare floating high-yield savings APYs against fixed CD locks.', url: '/calculators/hysa-vs-cd-calculator.html' },
        { name: 'Compound Interest Calculator', category: 'Investing', desc: 'See how moving excess monthly cash changes your 10-year net worth.', url: '/calculators/compound-interest-calculator.html' }
      ]
    },
    house: {
      id: 'house',
      name: 'The House-Ready Strategist',
      kicker: 'Housing & Affordability Priority',
      diagnosis:
        'You are thinking seriously about homeownership, and running the real math before signing a 30-year mortgage puts you ahead of most buyers. Today\'s home cost is never just the mortgage note — taxes, insurance, PMI, and maintenance decide whether a house builds wealth or squeezes your budget.',
      blindSpot:
        'Comparing a monthly rent check only to Principal & Interest, while ignoring unrecoverable ownership costs (property tax, HOA, repairs) and the opportunity cost of your down payment.',
      plan: [
        { title: 'Days 1–30: Run the full PITI + rent comparison.', body: 'Test your actual target home price, local property tax rate, insurance, and HOA side-by-side against renting and investing.' },
        { title: 'Days 31–60: Stress-test the 28/36 ceiling.', body: 'Verify that total housing stays comfortable relative to gross income and leaves room for savings, travel, and surprise repairs.' },
        { title: 'Days 61–90: Separate down payment from emergency cash.', body: 'Keep your down payment and closing-cost fund in liquid, FDIC-insured accounts — never risk next year\'s closing cash in volatile stocks.' }
      ],
      calculators: [
        { name: 'Rent vs. Buy Calculator', category: 'Housing', desc: 'Compare true unrecoverable home costs vs. renting and investing.', url: '/calculators/rent-vs-buy-calculator.html' },
        { name: 'Home Affordability (28/36 DTI)', category: 'Housing', desc: 'Find your safe purchase price ceiling based on income and debt.', url: '/calculators/home-affordability-calculator.html' },
        { name: 'Mortgage Payment & PITI', category: 'Housing', desc: 'Model 15- vs. 30-year loans, taxes, insurance, and PMI.', url: '/calculators/mortgage-calculator.html' }
      ]
    },
    tax: {
      id: 'tax',
      name: 'The Tax-Leak Juggler',
      kicker: '2026 Tax & Paycheck Priority',
      diagnosis:
        'You are earning through real-world complexity — side income, 1099 contracts, joint filing, or shifting withholding — where IRS defaults rarely optimize for your wallet. Getting proactive on withholding and deductions protects far more cash than chasing an extra 1% on savings.',
      blindSpot:
        'Treating a huge spring refund as "free money" (it is a 0%-interest loan to the IRS) or under-reserving for the 15.3% self-employment SECA tax and quarterly estimated payments.',
      plan: [
        { title: 'Days 1–30: Audit your 2026 withholding.', body: 'Compare your current net paycheck against 2026 IRS marginal brackets and the $16,100 / $32,200 standard deduction.' },
        { title: 'Days 31–60: Wall off 1099 / bonus taxes.', body: 'If you earn freelance or bonus income, run the exact self-employment and 22% supplemental withholding math into a dedicated tax bucket.' },
        { title: 'Days 61–90: Preview 2027 bracket shifts.', body: 'Estimate next year\'s inflation-adjusted thresholds so pre-tax 401(k) or HSA contributions keep you out of higher marginal brackets.' }
      ],
      calculators: [
        { name: 'Paycheck Take-Home Pay (2026)', category: 'Tax', desc: 'Break down Federal, FICA ($184,500 cap), State, and 401(k) deductions.', url: '/calculators/paycheck-calculator.html' },
        { name: '1099 Self-Employed Tax vs. W-2', category: 'Tax', desc: 'Model 15.3% SECA tax, QBI deduction, and quarterly estimates.', url: '/calculators/self-employed-tax-calculator.html' },
        { name: '2027 IRS Tax Bracket Estimator', category: 'Tax', desc: 'Preview updated federal brackets and standard deductions ahead of time.', url: '/calculators/2027-irs-tax-bracket-estimator.html' }
      ]
    },
    optimizer: {
      id: 'optimizer',
      name: 'The Compounding Optimizer',
      kicker: 'Wealth & Long-Term Acceleration',
      diagnosis:
        'Your core money plumbing is solid — high-interest debt is under control, you understand employer matches, and you think in multi-year math. From here, small tweaks to asset location, tax brackets, and savings rate compound into massive long-term gains.',
      blindSpot:
        'Optimizing the small stuff while leaving your true Freedom Number (25x annual expenses) undefined — or letting lifestyle creep absorb raises that could shave years off retirement.',
      plan: [
        { title: 'Days 1–30: Define your FIRE target number.', body: 'Multiply realistic annual retirement spending by 25 to see how close you already are under the 4% rule.' },
        { title: 'Days 31–60: Tune Roth vs. Traditional mix.', body: 'Stress-test how splitting contributions changes lifetime taxes across your current bracket and future RMDs.' },
        { title: 'Days 61–90: Automate your raise rule.', body: 'Commit 50% of every future raise or bonus directly to compounding index investments before it hits your spending account.' }
      ],
      calculators: [
        { name: 'FIRE Early Retirement (Rule of 25)', category: 'Retirement', desc: 'Project your savings rate, target nest egg, and freedom age.', url: '/calculators/fire-calculator.html' },
        { name: 'Compound Interest Calculator', category: 'Investing', desc: 'Stress-test monthly contributions and compounding horizons.', url: '/calculators/compound-interest-calculator.html' },
        { name: 'Roth vs. Traditional IRA (2026)', category: 'Retirement', desc: 'Dial in tax-free vs. tax-deferred allocation under 2026 limits.', url: '/calculators/roth-vs-traditional-ira-calculator.html' }
      ]
    }
  };

  /* ------------------------------------------------------------------------
     6 Targeted Mini-Quizzes (Modal Flows → Direct Calculator Bridges)
     ------------------------------------------------------------------------ */
  const MINI_QUIZZES = [
    {
      id: 'rent-vs-buy',
      title: 'Rent vs. Buy Showdown',
      meta: '7 questions · ~1 min',
      destLabel: 'Rent vs. Buy',
      teaser: 'Time horizon, rent-to-price ratio, down payment cash, relocation risk, closing costs, and what happens to the savings.',
      questions: [
        {
          question: 'How long do you realistically plan to stay in the home?',
          context: 'Buying + selling typically eats 8%–10% of the home price in closing and agent fees.',
          options: [
            { label: 'Under 3 years — life could easily move me.', score: -2 },
            { label: 'About 3 to 5 years.', score: 0 },
            { label: '5 to 7+ years — ready to plant roots.', score: 2 },
            { label: '10+ years — looking for a long-term anchor.', score: 3 }
          ]
        },
        {
          question: 'How does local rent compare to buying the same place?',
          context: 'Compare rent against full PITI (principal, interest, taxes, insurance) plus HOA.',
          options: [
            { label: 'Renting is way cheaper than a mortgage + taxes.', score: -2 },
            { label: 'Rent is slightly lower, maybe 15%–25% less.', score: 0 },
            { label: 'Roughly the same monthly number.', score: 2 },
            { label: 'Buying is actually cheaper or close even with taxes.', score: 3 }
          ]
        },
        {
          question: 'How is your down-payment + closing-cost cash looking?',
          context: 'Closing costs alone typically add 2%–5% on top of your down payment.',
          options: [
            { label: 'Still building it — under 5% saved.', score: -2 },
            { label: '5%–15% saved (expecting PMI for a while).', score: 0 },
            { label: '20%+ saved separately from my emergency fund.', score: 3 }
          ]
        },
        {
          question: 'A pipe leaks on a Sunday morning. Your gut reaction?',
          context: 'Plan on roughly 1%–2% of a home\'s value every year for repairs and upkeep.',
          options: [
            { label: 'Text the landlord and go back to coffee.', score: -1 },
            { label: 'Annoying, though I keep a repair fund for this.', score: 1 },
            { label: 'Fine — I want full ownership and control.', score: 2 }
          ]
        },
        {
          question: 'How likely are your job, commute, or family space needs to shift?',
          context: 'Outgrowing a home too early is one of the most expensive housing surprises.',
          options: [
            { label: 'Very likely — career or household is still in flux.', score: -2 },
            { label: 'Maybe — hard to predict beyond a few years.', score: 0 },
            { label: 'Pretty locked in for the foreseeable future.', score: 2 }
          ]
        },
        {
          question: 'Did you factor in transaction friction on both the buy and future sell?',
          context: 'Early mortgage years go mostly toward interest, not equity.',
          options: [
            { label: 'Honestly no — mostly comparing monthly rent vs. mortgage.', score: -1 },
            { label: 'Roughly — I know selling later has real costs.', score: 1 },
            { label: 'Yes — I plan to hold long enough to clear break-even.', score: 2 }
          ]
        },
        {
          question: 'If renting is cheaper each month, what actually happens to the difference?',
          context: 'Renting only beats buying mathematically when the savings get invested.',
          options: [
            { label: 'I auto-invest every dollar in index funds or an HYSA.', score: -2 },
            { label: 'Maybe half gets saved, half gets spent on life.', score: 0 },
            { label: 'Realistically, it vanishes — a mortgage forces my equity.', score: 2 }
          ]
        }
      ],
      verdicts: [
        {
          min: 6,
          headline: 'Buying math looks promising — verify every cost',
          copy: 'Your timeline, cash cushion, and comfort with maintenance line up well for owning. Run the true unrecoverable costs (taxes, insurance, repairs, closing costs) before locking in.',
          ctas: [
            { label: 'Open Rent vs. Buy Calculator', url: '/calculators/rent-vs-buy-calculator.html', primary: true },
            { label: 'Model Mortgage PITI', url: '/calculators/mortgage-calculator.html' }
          ]
        },
        {
          min: -2,
          headline: 'Close call — let the opportunity cost decide',
          copy: 'You are right in the break-even zone where mortgage rate, closing costs, and stock-market returns on your down payment tip the scales. Plug your exact local numbers in.',
          ctas: [
            { label: 'Open Rent vs. Buy Calculator', url: '/calculators/rent-vs-buy-calculator.html', primary: true },
            { label: 'Check Home Affordability', url: '/calculators/home-affordability-calculator.html' }
          ]
        },
        {
          min: -99,
          headline: 'Renting likely wins right now — keep compounding',
          copy: 'Short timelines, high price-to-rent ratios, or thin down-payment cash make renting + investing the difference hard to beat mathematically. Test when the crossover happens.',
          ctas: [
            { label: 'Compare Rent vs. Buy Math', url: '/calculators/rent-vs-buy-calculator.html', primary: true },
            { label: 'Project Invested Savings', url: '/calculators/compound-interest-calculator.html' }
          ]
        }
      ]
    },
    {
      id: 'house-poor',
      title: 'Are You House-Poor?',
      meta: '7 questions · ~1 min',
      destLabel: 'Affordability',
      teaser: 'Stress-test your 28/36 ratio, debts, property taxes, closing-day reserves, maintenance, and income cushion.',
      questions: [
        {
          question: 'What share of your gross monthly income goes to total housing (PITI + HOA)?',
          context: 'The classic 28/36 benchmark aims to keep front-end housing at or below 28%.',
          options: [
            { label: '25% or less — comfortable breathing room.', score: 3 },
            { label: '26% to 32% — near the classic 28% benchmark.', score: 1 },
            { label: '33% to 40% — feeling the monthly squeeze.', score: -2 },
            { label: 'Over 40% — the house owns my paycheck.', score: -4 }
          ]
        },
        {
          question: 'How heavy are your other monthly debt payments (car, student loans, cards)?',
          context: 'Back-end DTI adds housing plus every recurring minimum debt payment.',
          options: [
            { label: 'Zero or minimal (under 5% of gross income).', score: 2 },
            { label: 'Moderate (total debt + housing stays under 36%).', score: 1 },
            { label: 'Heavy (pushing total DTI past 36%–43%).', score: -3 }
          ]
        },
        {
          question: 'Did you factor in local property tax jumps and homeowners insurance?',
          context: 'Escrow resets in year two frequently bump monthly payments by $150–$400+.',
          options: [
            { label: 'Yes — padded for annual tax and insurance hikes.', score: 2 },
            { label: 'Used the listing\'s estimate only.', score: -1 },
            { label: 'Not really — mostly focused on mortgage rate.', score: -2 }
          ]
        },
        {
          question: 'Could you still save for retirement and handle a $2,500 HOA/repair hit?',
          context: 'A healthy mortgage should never pause your employer 401(k) match.',
          options: [
            { label: 'Yes, without stopping investing or going into debt.', score: 2 },
            { label: 'It would pause savings for a couple months.', score: -1 },
            { label: 'It would go straight onto a credit card.', score: -3 }
          ]
        },
        {
          question: 'How much liquid cash remains after paying your down payment and closing costs?',
          context: 'Moving costs, appliances, and early repairs love draining zero-cushion buyers.',
          options: [
            { label: '4+ months of total living expenses untouched.', score: 2 },
            { label: '1 to 3 months — a little tight at first.', score: 0 },
            { label: 'Almost nothing — down payment takes nearly every dollar.', score: -3 }
          ]
        },
        {
          question: 'Do you set aside a dedicated monthly repair/maintenance buffer?',
          context: 'Roofs, water heaters, and AC units age quietly until they suddenly don\'t.',
          options: [
            { label: 'Yes — auto-saving ~1%–2% of home value each year.', score: 2 },
            { label: 'I pull from general savings when something breaks.', score: -1 },
            { label: 'No separate buffer — hoping nothing big breaks.', score: -2 }
          ]
        },
        {
          question: 'If a bonus vanished or one earner paused work for 3 months, what happens?',
          context: 'Base guaranteed pay is the safest anchor for a 30-year commitment.',
          options: [
            { label: 'Still manageable on base pay and cash buffer.', score: 2 },
            { label: 'Tight — would cut all extras immediately.', score: 0 },
            { label: 'Would miss bills or drain retirement accounts.', score: -2 }
          ]
        }
      ],
      verdicts: [
        {
          min: 7,
          headline: 'Solid cushion — well inside the safe zone',
          copy: 'Your housing ratio leaves real room for investing, taxes, and surprises. Use the 28/36 affordability calculator to stress-test what happens if rates or insurance shift.',
          ctas: [
            { label: 'Open Home Affordability Tool', url: '/calculators/home-affordability-calculator.html', primary: true },
            { label: 'Verify PITI Breakdown', url: '/calculators/mortgage-calculator.html' }
          ]
        },
        {
          min: -2,
          headline: 'Borderline stretched — watch the hidden creep',
          copy: 'Lenders often approve higher numbers than feel comfortable in real life. Check both your front-end (28%) and back-end (36%) ratios before committing to extra square footage.',
          ctas: [
            { label: 'Run 28/36 Affordability Check', url: '/calculators/home-affordability-calculator.html', primary: true },
            { label: 'Check Your DTI Ratio', url: '/calculators/debt-to-income-calculator.html' }
          ]
        },
        {
          min: -99,
          headline: 'High house-poor risk — dial the price ceiling back',
          copy: 'Your payment ratio crowds out cash flow and emergency protection. Model a realistic max price below your lender pre-approval so the home funds your life instead of draining it.',
          ctas: [
            { label: 'Find Your Safe Home Budget', url: '/calculators/home-affordability-calculator.html', primary: true },
            { label: 'Calculate Full DTI Ratio', url: '/calculators/debt-to-income-calculator.html' }
          ]
        }
      ]
    },
    {
      id: 'debt-vs-invest',
      title: 'Debt vs. Invest Showdown',
      meta: '7 questions · ~1 min',
      destLabel: 'Debt / Growth',
      teaser: 'Weigh APR, employer match, emergency runway, tax deductibility, horizon, and dip tolerance side-by-side.',
      questions: [
        {
          question: 'What is the APR on the debt you are thinking about paying off early?',
          context: 'Paying off 20% APR gives a guaranteed 20% return — impossible to beat safely.',
          options: [
            { label: 'Over 10% (credit cards, high-rate personal loans).', score: -3 },
            { label: '6% to 9.9% (auto loans, some student/mortgage debt).', score: -1 },
            { label: 'Under 5% (low-rate mortgage or subsidized loan).', score: 3 }
          ]
        },
        {
          question: 'Are you already capturing 100% of any employer 401(k) match?',
          context: 'A 50%–100% employer match instantly outperforms nearly every APR.',
          options: [
            { label: 'No — still missing part of my match.', score: 4 },
            { label: 'Yes — match is locked in (or no match offered).', score: 1 }
          ]
        },
        {
          question: 'How is your emergency cash cushion right now?',
          context: 'Without cash reserves, unexpected bills push you right back onto credit cards.',
          options: [
            { label: 'Under 2 months of bare-bones expenses.', score: -2 },
            { label: '3 to 5 months — solid starter buffer.', score: 0 },
            { label: '6+ months sitting in an HYSA or money market.', score: 2 }
          ]
        },
        {
          question: 'Is the interest on this debt tax-deductible?',
          context: 'Tax breaks lower your effective APR; credit card interest gets zero break.',
          options: [
            { label: 'No — standard non-deductible debt (cards, car, personal).', score: -2 },
            { label: 'Partially deductible or not sure.', score: 0 },
            { label: 'Yes — qualified mortgage or student loan interest.', score: 2 }
          ]
        },
        {
          question: 'How long would invested dollars stay untouched?',
          context: 'Short time horizons leave too little runway to recover from market drops.',
          options: [
            { label: 'Under 3 years — might need the money soon.', score: -2 },
            { label: '3 to 7 years — medium horizon.', score: 0 },
            { label: '10+ years — long-term compounding horizon.', score: 2 }
          ]
        },
        {
          question: 'If the market drops 20% while you still owe this debt, what do you do?',
          context: 'The "optimal" spreadsheet strategy fails if it causes a panic-sell.',
          options: [
            { label: 'Lose sleep and stop investing (or panic-sell).', score: -2 },
            { label: 'Hate it, though I would stay the course.', score: 0 },
            { label: 'Shrug and keep auto-buying at a discount.', score: 2 }
          ]
        },
        {
          question: 'What helps you sleep better at night?',
          context: 'Cash-flow freedom and maximum net worth are both valid goals.',
          options: [
            { label: 'Guaranteed zero debt — kill the monthly bill first.', score: -2 },
            { label: 'Pure math — chase the highest long-term spread.', score: 2 },
            { label: 'A 50/50 split between paying down and investing.', score: 0 }
          ]
        }
      ],
      verdicts: [
        {
          min: 6,
          headline: 'Invest (after the match) holds the math edge',
          copy: 'Low-APR debt and a long horizon let compounding pull ahead on expected return — especially once tax-advantaged accounts enter the picture. Compare both curves side-by-side.',
          ctas: [
            { label: 'Open Compound Interest Tool', url: '/calculators/compound-interest-calculator.html', primary: true },
            { label: 'Check Debt Payoff Math', url: '/calculators/debt-elimination-planner.html' }
          ]
        },
        {
          min: -1,
          headline: 'Hybrid play — capture the match, then split',
          copy: 'Mid-single-digit debt sits close to expected after-tax returns. Lock in any employer match and starter cash buffer first, then compare guaranteed interest saved against projected growth.',
          ctas: [
            { label: 'Compare Debt Payoff Timeline', url: '/calculators/debt-elimination-planner.html', primary: true },
            { label: 'Simulate Investment Growth', url: '/calculators/compound-interest-calculator.html' }
          ]
        },
        {
          min: -99,
          headline: 'Crush the high-APR debt first (after any match)',
          copy: 'Paying off double-digit debt earns a guaranteed, risk-free, tax-free return that crushes typical market averages. Sequence your balances with Avalanche vs. Snowball.',
          ctas: [
            { label: 'Launch Debt Elimination Planner', url: '/calculators/debt-elimination-planner.html', primary: true },
            { label: 'Check Credit Card Payoff', url: '/calculators/credit-card-payoff-calculator.html' }
          ]
        }
      ]
    },
    {
      id: '401k-cash',
      title: 'Are You Leaving 401(k) Cash on the Table?',
      meta: '7 questions · ~1 min',
      destLabel: '401(k) / IRA',
      teaser: 'Check employer match, vesting, Roth vs. Traditional mix, 2026 catch-up room, fees, and stacked IRA/HSA limits.',
      questions: [
        {
          question: 'How does your current 401(k) deferral compare to your employer match?',
          context: 'The 2026 employee 401(k) deferral limit is $24,500 ($72,000 total with match).',
          options: [
            { label: 'Contributing enough for 100% of the match (or more).', score: 3 },
            { label: 'Contributing below the match cap right now.', score: -3 },
            { label: 'Not sure what the match formula even is.', score: -2 }
          ]
        },
        {
          question: 'Do you know your employer match vesting schedule?',
          context: 'Leaving a job right before a cliff vest can forfeit thousands in matched funds.',
          options: [
            { label: 'Yes — fully vested or know my exact vesting dates.', score: 2 },
            { label: 'No idea — never checked the HR summary.', score: -1 }
          ]
        },
        {
          question: 'Have you thought about your Roth vs. Traditional tax split?',
          context: 'High-bracket years often favor pre-tax; lower-bracket years often favor Roth.',
          options: [
            { label: 'Yes — balanced intentionally for my tax bracket.', score: 2 },
            { label: 'All-in on one default without running the numbers.', score: -1 }
          ]
        },
        {
          question: 'Are you age 50+ (eligible for 2026 $8,000 catch-up — $11,250 for ages 60–63)?',
          context: 'Catch-up room stacks directly on top of the $24,500 base deferral limit.',
          options: [
            { label: 'Yes, and I am already using catch-up room.', score: 2 },
            { label: 'Yes, but I have not increased my cap yet.', score: -2 },
            { label: 'Under 50 — building toward the $24,500 limit.', score: 1 }
          ]
        },
        {
          question: 'Does your contribution % step up automatically when you get a raise?',
          context: 'A 1% annual auto-escalation quietly compounds into six figures over a career.',
          options: [
            { label: 'Yes — auto-escalation is on or I bump it yearly.', score: 2 },
            { label: 'No — it has sat at the same percentage for years.', score: -1 }
          ]
        },
        {
          question: 'What are the investment fees (expense ratios) inside your 401(k)?',
          context: 'A 0.75% fee difference can quietly shave tens of thousands off a retirement balance.',
          options: [
            { label: 'Low-cost index or target-date funds (under 0.15%).', score: 2 },
            { label: 'Not sure — never checked the expense ratios.', score: 0 },
            { label: 'Pricey active funds (0.50%+) or sitting uninvested in cash.', score: -2 }
          ]
        },
        {
          question: 'Are you coordinating IRA or HSA tax-advantaged space alongside your 401(k)?',
          context: '2026 limits: $7,500 IRA ($1,100 catch-up 50+) and $4,400 self / $8,750 family HSA.',
          options: [
            { label: 'Yes — actively stacking IRA and/or HSA contributions.', score: 2 },
            { label: 'Focusing on my 401(k) only for now.', score: 0 },
            { label: 'Forgot those extra tax shelters existed.', score: -1 }
          ]
        }
      ],
      verdicts: [
        {
          min: 7,
          headline: 'No match left behind — optimize your tax mix',
          copy: 'You are capturing the biggest free-money levers and keeping fees low. Dial in Roth vs. Traditional allocation and map how your savings rate lands against your retirement goal.',
          ctas: [
            { label: 'Open 401(k) Growth Calculator', url: '/calculators/401k-calculator.html', primary: true },
            { label: 'Compare Roth vs. Traditional IRA', url: '/calculators/roth-vs-traditional-ira-calculator.html' }
          ]
        },
        {
          min: 1,
          headline: 'Solid start — a few easy upgrades still open',
          copy: 'You have the basics working, though auto-escalation, lower-fee funds, or stacking HSA/IRA room could add real compounding lift. Run the numbers to spot the biggest win.',
          ctas: [
            { label: 'Open 401(k) Growth Calculator', url: '/calculators/401k-calculator.html', primary: true },
            { label: 'Compare Roth vs. Traditional IRA', url: '/calculators/roth-vs-traditional-ira-calculator.html' }
          ]
        },
        {
          min: -99,
          headline: 'You are likely leaving free dollars behind',
          copy: 'Missing even 2%–3% of employer match, high plan fees, or 2026 catch-up room can quietly cost tens of thousands over a career. Model the real dollar gap with your salary.',
          ctas: [
            { label: 'Calculate Missing 401(k) Match', url: '/calculators/401k-calculator.html', primary: true },
            { label: 'Preview Net Paycheck Impact', url: '/calculators/paycheck-calculator.html' }
          ]
        }
      ]
    },
    {
      id: 'tax-leak',
      title: '2026 Tax Leak Finder',
      meta: '7 questions · ~1 min',
      destLabel: 'Income Tax',
      teaser: 'Audit filing status, 1099 exposure, W-4 withholding, pre-tax deductions, and investment surprises under 2026 IRS rules.',
      questions: [
        {
          question: 'Which filing status applies to your 2026 federal return?',
          context: 'Filing status sets both your bracket widths and your standard deduction.',
          options: [
            { label: 'Single ($16,100 standard deduction).', score: 0 },
            { label: 'Married Filing Jointly ($32,200 standard deduction).', score: 1 },
            { label: 'Head of Household ($24,150 standard deduction).', score: 1 }
          ]
        },
        {
          question: 'Do you take any 1099, freelance, consulting, or side-hustle income?',
          context: 'Net self-employment earnings face 15.3% SECA tax before federal income tax.',
          options: [
            { label: 'Yes — earning $400+ outside regular W-2 payroll.', score: -3 },
            { label: 'No — pure W-2 paycheck.', score: 2 },
            { label: 'Mostly W-2 plus bonuses or RSUs withheld at 22%.', score: -1 }
          ]
        },
        {
          question: 'When did you last check your W-4 withholding or tax projection?',
          context: 'A huge refund is just an interest-free loan; a huge balance risks penalties.',
          options: [
            { label: 'Within the last 12 months — dialed in.', score: 2 },
            { label: 'Not sure — I usually just accept a huge refund or owe.', score: -2 }
          ]
        },
        {
          question: 'Are you using eligible pre-tax workplace shelters to trim taxable income?',
          context: '2026 caps: $24,500 401(k), $4,400 self / $8,750 family HSA (plus $1,000 at 55+).',
          options: [
            { label: 'Yes — actively using 401(k), HSA, and/or FSA room.', score: 2 },
            { label: 'Using my 401(k) only; not sure about HSA/FSA.', score: 0 },
            { label: 'Leaving eligible pre-tax deductions completely unused.', score: -2 }
          ]
        },
        {
          question: 'Have you checked standard deduction vs. itemizing recently?',
          context: 'State/local taxes, mortgage interest, and giving can shift the math in high-cost areas.',
          options: [
            { label: 'Yes — compared both intentionally for my situation.', score: 2 },
            { label: 'No — I just take whatever my software defaults to.', score: -1 }
          ]
        },
        {
          question: 'How do you handle taxable brokerage dividends, HYSA interest, or RSU sales?',
          context: 'Interest from HYSA/CDs and capital gains trigger separate 1099 tax forms.',
          options: [
            { label: 'Minimal taxable investment income right now.', score: 0 },
            { label: 'Planned ahead with withholding or quarterly set-asides.', score: 2 },
            { label: 'Got surprised by a 1099-INT or 1099-B bill last spring.', score: -2 }
          ]
        },
        {
          question: 'If you owe taxes beyond W-2 payroll, how do you avoid underpayment penalties?',
          context: 'Safe-harbor payments (quarterly estimates or extra W-4 withholding) keep IRS penalties away.',
          options: [
            { label: 'All set — pure steady W-2 or paying quarterly estimates.', score: 2 },
            { label: 'Winging it — hoping April works itself out.', score: -2 }
          ]
        }
      ],
      verdicts: [
        {
          min: 6,
          headline: 'Tight ship — check 2026 paycheck & 2027 shifts',
          copy: 'Your W-2 withholding and deductions look well tuned. Verify your take-home pay across Federal, FICA ($184,500 Social Security cap), and State taxes — or preview 2027 inflation shifts.',
          ctas: [
            { label: 'Open 2026 Paycheck Calculator', url: '/calculators/paycheck-calculator.html', primary: true },
            { label: 'Preview 2027 Tax Brackets', url: '/calculators/2027-irs-tax-bracket-estimator.html' }
          ]
        },
        {
          min: 0,
          headline: 'Minor leaks worth tightening before year-end',
          copy: 'A quick check on pre-tax benefits (HSA/401k), HYSA interest taxes, or bonus withholding can easily recover hundreds to thousands in avoidable drag. Run your 2026 numbers now.',
          ctas: [
            { label: 'Calculate 2026 Take-Home Pay', url: '/calculators/paycheck-calculator.html', primary: true },
            { label: 'Check Bonus & Overtime Tax', url: '/calculators/bonus-tax-calculator.html' }
          ]
        },
        {
          min: -99,
          headline: 'Likely tax leak or surprise bill ahead',
          copy: '1099 self-employment tax (15.3% SECA), stale W-4s, or 22% supplemental bonus withholding frequently trigger avoidable April shocks. Run your real numbers before quarter-end.',
          ctas: [
            { label: 'Calculate 2026 Take-Home Pay', url: '/calculators/paycheck-calculator.html', primary: true },
            { label: 'Model 1099 Self-Employed Tax', url: '/calculators/self-employed-tax-calculator.html' }
          ]
        }
      ]
    },
    {
      id: 'emergency-hysa',
      title: 'Emergency Fund & HYSA Reality Check',
      meta: '7 questions · ~1 min',
      destLabel: 'Savings / HYSA',
      teaser: 'Check runway months, income stability, APY drag, account separation, sinking funds, liquidity, and target sizing.',
      questions: [
        {
          question: 'How many months of essential bills could your liquid cash cover right now?',
          context: 'Essentials mean rent/mortgage, utilities, groceries, insurance, and minimum debts.',
          options: [
            { label: 'Under 2 months — feeling exposed.', score: -3 },
            { label: '3 to 5 months — decent start.', score: 1 },
            { label: '6+ months — rock-solid runway.', score: 3 }
          ]
        },
        {
          question: 'How predictable is your household income?',
          context: 'Single-earner or variable-pay households typically need a longer 6–9 month cushion.',
          options: [
            { label: 'Two steady W-2 paychecks.', score: 2 },
            { label: 'One steady W-2 paycheck.', score: 0 },
            { label: 'Commission, freelance, or variable business income.', score: -2 }
          ]
        },
        {
          question: 'What interest rate is your emergency cash earning today?',
          context: 'On $20,000, the gap between 0.01% and 4.00% APY is nearly $800 every year.',
          options: [
            { label: 'Under 0.5% (big-bank checking or basic savings).', score: -2 },
            { label: '3.5%+ in an HYSA, money market, or CD ladder.', score: 2 },
            { label: 'No idea — whatever my bank pays by default.', score: -2 }
          ]
        },
        {
          question: 'Where does your emergency fund actually live?',
          context: 'Separating reserves from daily checking stops accidental spending drift.',
          options: [
            { label: 'Dedicated FDIC-insured savings or money market account.', score: 2 },
            { label: 'Blended inside my everyday checking account.', score: -1 },
            { label: 'Mostly stocks, crypto, or an unused credit limit.', score: -2 }
          ]
        },
        {
          question: 'How do you handle predictable "surprise" bills (car tires, deductible, flights)?',
          context: 'True emergencies shouldn\'t have to fight with annual renewals and car maintenance.',
          options: [
            { label: 'Separate sinking funds so my core reserve stays intact.', score: 2 },
            { label: 'Everything pulls from one big savings pile.', score: -1 }
          ]
        },
        {
          question: 'How fast could you move that cash in a real weekend emergency?',
          context: 'High yield is great — just don\'t lock every dollar where early penalties bite.',
          options: [
            { label: '1 to 3 business days via ACH with zero penalty.', score: 2 },
            { label: 'Mostly in CDs / T-bills — manageable with slight delay.', score: 0 },
            { label: 'Not sure — never tested transferring it back.', score: -1 }
          ]
        },
        {
          question: 'When did you last update your reserve target for today\'s bills?',
          context: 'Rent, grocery, and insurance inflation quietly shrink older dollar targets.',
          options: [
            { label: 'Within the last 12 months.', score: 2 },
            { label: 'Using the same dollar target from 2+ years ago.', score: -1 }
          ]
        }
      ],
      verdicts: [
        {
          min: 7,
          headline: 'Cash safety net is healthy and working',
          copy: 'Your runway, liquidity, and yield are in great shape. Check whether locking a portion in a fixed CD beats floating HYSA rates — and route extra dollars to compounding growth.',
          ctas: [
            { label: 'Compare HYSA vs. CD Yields', url: '/calculators/hysa-vs-cd-calculator.html', primary: true },
            { label: 'Model Compound Interest', url: '/calculators/compound-interest-calculator.html' }
          ]
        },
        {
          min: 1,
          headline: 'Good foundation — tighten yield or target sizing',
          copy: 'You have meaningful protection already, though separating sinking funds, updating your monthly burn target, or grabbing a higher APY can squeeze out extra safety without saving more.',
          ctas: [
            { label: 'Open Emergency Fund Calculator', url: '/calculators/emergency-fund-calculator.html', primary: true },
            { label: 'Compare HYSA vs. CD Rates', url: '/calculators/hysa-vs-cd-calculator.html' }
          ]
        },
        {
          min: -99,
          headline: 'Time to upgrade your cash runway and APY',
          copy: 'Thin reserves or ~0.01% checking rates leave you exposed and losing purchasing power every month. Size your ideal target first, then move it to a higher-yielding FDIC account.',
          ctas: [
            { label: 'Open Emergency Fund Calculator', url: '/calculators/emergency-fund-calculator.html', primary: true },
            { label: 'Compare HYSA vs. CD Rates', url: '/calculators/hysa-vs-cd-calculator.html' }
          ]
        }
      ]
    }
  ];

  /* ------------------------------------------------------------------------
     Fallback calculator list (kept aligned with /config/calculators.json)
     ------------------------------------------------------------------------ */
  const CATEGORY_LABELS = {
    all: 'All Tools',
    housing: 'Housing & Rent vs. Buy',
    'savings-investing': 'Retirement & Savings',
    'income-tax': 'Tax & Paycheck',
    debt: 'Debt & Credit',
    loans: 'Loans & Borrowing'
  };

  const FALLBACK_CALCULATORS = [
    { id: 'rent-vs-buy-calculator', shortName: 'Rent vs Buy', category: 'housing', url: '/calculators/rent-vs-buy-calculator.html', badge: 'Opportunity Cost', description: 'Compare unrecoverable ownership costs against renting and investing your down payment in index funds.', keywords: ['rent vs buy', 'housing', 'opportunity cost'] },
    { id: 'mortgage-calculator', shortName: 'Mortgage Payment', category: 'housing', url: '/calculators/mortgage-calculator.html', badge: 'PITI & Amortization', description: 'Calculate monthly principal, interest, property taxes, home insurance (PITI), and full amortization schedules.', keywords: ['mortgage', 'piti', 'home loan'] },
    { id: 'home-affordability-calculator', shortName: 'Home Affordability', category: 'housing', url: '/calculators/home-affordability-calculator.html', badge: '28/36 Rule', description: 'Find your maximum affordable home price and monthly budget using gross income and existing debts.', keywords: ['affordability', 'house poor', '28 36 rule'] },
    { id: 'refinance-break-even-calculator', shortName: 'Refinance Break-Even', category: 'housing', url: '/calculators/refinance-break-even-calculator.html', badge: 'Break-Even Math', description: 'Determine the exact month your monthly mortgage savings exceed refinance closing costs.', keywords: ['refinance', 'closing costs'] },
    { id: 'paycheck-calculator', shortName: 'Paycheck Take-Home Pay', category: 'income-tax', url: '/calculators/paycheck-calculator.html', badge: '2026 Tax Rules', description: 'Calculate net bi-weekly or monthly take-home pay after Federal, FICA ($184,500 cap), State taxes, and 401(k).', keywords: ['paycheck', 'take home pay', 'tax'] },
    { id: '2027-irs-tax-bracket-estimator', shortName: '2027 Tax Estimator', category: 'income-tax', url: '/calculators/2027-irs-tax-bracket-estimator.html', badge: '2027 Tax Rules', description: 'Estimate 2027 federal tax brackets, standard deduction, FICA taxes, and take-home pay for US households.', keywords: ['2027 tax brackets', 'irs'] },
    { id: 'self-employed-tax-calculator', shortName: '1099 Self-Employed Tax', category: 'income-tax', url: '/calculators/self-employed-tax-calculator.html', badge: '1099 vs W-2', description: 'Estimate 15.3% SECA self-employment tax, quarterly payments, and compare 1099 vs. W-2 equivalent pay.', keywords: ['1099', 'self employed', 'freelance'] },
    { id: 'bonus-tax-calculator', shortName: 'Bonus & Overtime Tax', category: 'income-tax', url: '/calculators/bonus-tax-calculator.html', badge: 'Supplemental Pay', description: 'See why bonuses are withheld at 22% supplemental rate and estimate your real net payout.', keywords: ['bonus tax', 'overtime'] },
    { id: 'hourly-to-salary-calculator', shortName: 'Hourly to Salary', category: 'income-tax', url: '/calculators/hourly-to-salary-calculator.html', badge: 'Wage Converter', description: 'Convert hourly wages to annual gross and net after-tax salary based on 2,080 annual work hours.', keywords: ['hourly', 'salary'] },
    { id: 'debt-elimination-planner', shortName: 'Debt Avalanche vs Snowball', category: 'debt', url: '/calculators/debt-elimination-planner.html', badge: 'Flagship Tool', description: 'Compare Debt Avalanche vs. Debt Snowball side-by-side and model 0% APR balance transfer savings.', keywords: ['debt avalanche', 'snowball', 'credit card'] },
    { id: 'credit-card-payoff-calculator', shortName: 'Credit Card Payoff', category: 'debt', url: '/calculators/credit-card-payoff-calculator.html', badge: 'Interest Buster', description: 'Find exact months to debt freedom and calculate interest saved with 0% intro APR transfers.', keywords: ['credit card', 'apr', 'payoff'] },
    { id: '401k-calculator', shortName: '401(k) Growth & Match', category: 'savings-investing', url: '/calculators/401k-calculator.html', badge: '2026 Limit ($24,500)', description: 'Project your 401(k) balance with employee deferrals and employer matching formulas.', keywords: ['401k', 'retirement', 'match'] },
    { id: 'roth-vs-traditional-ira-calculator', shortName: 'Roth vs Traditional IRA', category: 'savings-investing', url: '/calculators/roth-vs-traditional-ira-calculator.html', badge: '2026 Limit ($7,500)', description: 'Compare tax-free Roth withdrawals against upfront Traditional IRA deductions side-by-side.', keywords: ['roth ira', 'traditional ira', 'retirement'] },
    { id: 'fire-calculator', shortName: 'FIRE Early Retirement', category: 'savings-investing', url: '/calculators/fire-calculator.html', badge: 'Rule of 25', description: 'Calculate your Financial Independence target (25x annual expenses), savings rate, and freedom age.', keywords: ['fire', 'early retirement', 'rule of 25'] },
    { id: 'retirement-calculator', shortName: 'Retirement Nest Egg', category: 'savings-investing', url: '/calculators/retirement-calculator.html', badge: '4% Trinity Rule', description: 'Project nest egg accumulation, inflation-adjusted spending, and monthly savings needed.', keywords: ['retirement', 'nest egg', '4 percent rule'] },
    { id: 'compound-interest-calculator', shortName: 'Compound Interest', category: 'savings-investing', url: '/calculators/compound-interest-calculator.html', badge: 'Wealth Multiplier', description: 'Simulate future investment wealth with monthly compounding deposits and dividend reinvestment.', keywords: ['compound interest', 'investing', 'growth'] },
    { id: 'hysa-vs-cd-calculator', shortName: 'HYSA vs CD', category: 'savings-investing', url: '/calculators/hysa-vs-cd-calculator.html', badge: 'Cash Allocation', description: 'Compare flexible high-yield savings APYs against fixed Certificate of Deposit rate locks.', keywords: ['hysa', 'cd', 'savings'] },
    { id: 'emergency-fund-calculator', shortName: 'Emergency Fund', category: 'savings-investing', url: '/calculators/emergency-fund-calculator.html', badge: 'Safety Net', description: 'Calculate your ideal 3 to 6-month reserve based on essential monthly living costs.', keywords: ['emergency fund', 'savings', 'runway'] },
    { id: 'college-savings-calculator', shortName: '529 College Savings', category: 'savings-investing', url: '/calculators/college-savings-calculator.html', badge: '529 Growth', description: 'Project 4-year tuition costs factoring college inflation and required monthly 529 savings.', keywords: ['529', 'college'] },
    { id: 'time-value-of-money-calculator', shortName: 'Time Value of Money', category: 'savings-investing', url: '/calculators/time-value-of-money-calculator.html', badge: 'FV / PV Engine', description: 'Compute Future Value (FV), Present Value (PV), discount rate, and inflation purchasing power.', keywords: ['tvm', 'future value', 'present value'] },
    { id: 'payment-calculator', shortName: 'Payment Calculator', category: 'loans', url: '/calculators/payment-calculator.html', badge: 'All Loans', description: 'Calculate exact monthly payments, lifetime interest, and extra prepayment savings for any loan.', keywords: ['payment calculator', 'loan', 'car'] },
    { id: 'debt-to-income-calculator', shortName: 'Debt-to-Income (DTI)', category: 'loans', url: '/calculators/debt-to-income-calculator.html', badge: 'Lending Benchmark', description: 'Calculate front-end and back-end DTI ratios required for conventional, FHA, and VA approvals.', keywords: ['dti', 'mortgage qualification'] },
    { id: 'auto-loan-calculator', shortName: 'Auto Loan & Trade-In', category: 'loans', url: '/calculators/auto-loan-calculator.html', badge: 'Sales Tax & Equity', description: 'Calculate monthly car payments, trade-in equity tax credits, and total financing interest.', keywords: ['auto loan', 'car payment'] },
    { id: 'student-loan-calculator', shortName: 'Student Loan Payoff', category: 'loans', url: '/calculators/student-loan-calculator.html', badge: 'Interest Accelerator', description: 'See how an extra $50, $100, or $200 per month cuts years off student loan repayment.', keywords: ['student loan', 'extra payments'] },
    { id: 'loan-calculator', shortName: 'Personal Loan Payment', category: 'loans', url: '/calculators/loan-calculator.html', badge: 'Fixed Rate', description: 'Find fixed monthly payments and total interest costs for personal or consolidation loans.', keywords: ['personal loan', 'consolidation'] }
  ];

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */
  let flagshipStep = 0;
  let flagshipAnswers = [];
  let activeArchetype = null;
  let activeModalQuiz = null;
  let modalStep = 0;
  let modalAnswers = [];
  let modalReturnFocus = null;
  let calculatorsList = FALLBACK_CALCULATORS;
  let activeCategory = 'all';

  /* ------------------------------------------------------------------------
     Personal Finance Game Engine (XP, Levels, Quests & Web Audio SFX)
     ------------------------------------------------------------------------ */
  const GAME_STORAGE_KEY = 'finmatrix_game_xp_v1';
  const STEP_XP = 15;
  const FLAGSHIP_BONUS_XP = 100; // 10 * 15 + 100 = 250 XP total
  const MINI_BONUS_XP = 75;      // 7 * 15 + 75 = 180 XP total
  const TOTAL_QUESTS = 7;        // 1 flagship + 6 mini-challenges
  const CALC_XP = 20;
  const MAX_CALC_XP_AWARDS = 5;

  const LEVELS = [
    { level: 1, minXp: 0, title: 'Money Rookie' },
    { level: 2, minXp: 150, title: 'Budget Scout' },
    { level: 3, minXp: 350, title: 'Cashflow Builder' },
    { level: 4, minXp: 650, title: 'Yield Strategist' },
    { level: 5, minXp: 1000, title: 'Net Worth Architect' },
    { level: 6, minXp: 1350, title: 'Finmatrix Grandmaster' }
  ];

  const POPUP_ICONS = {
    trophy: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
    bolt: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    star: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    check: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    rotate: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    at: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>'
  };

  let audioCtx = null;
  let toastTimer = null;
  let toastUndoHandler = null;
  let confirmReturnFocus = null;
  let gameState = loadGameState();

  function defaultGameState() {
    return {
      xp: 0,
      answeredSteps: {},
      completedQuests: {},
      visitedCalcs: {},
      soundEnabled: true
    };
  }

  function loadGameState() {
    const raw = safeGetStorage(GAME_STORAGE_KEY);
    if (!raw || typeof raw !== 'object') return defaultGameState();
    return {
      xp: Number.isFinite(raw.xp) && raw.xp >= 0 ? Math.floor(raw.xp) : 0,
      answeredSteps: raw.answeredSteps && typeof raw.answeredSteps === 'object' ? raw.answeredSteps : {},
      completedQuests: raw.completedQuests && typeof raw.completedQuests === 'object' ? raw.completedQuests : {},
      visitedCalcs: raw.visitedCalcs && typeof raw.visitedCalcs === 'object' ? raw.visitedCalcs : {},
      soundEnabled: raw.soundEnabled !== false
    };
  }

  function saveGameState() {
    safeSetStorage(GAME_STORAGE_KEY, gameState);
  }

  function getLevelInfo(xp) {
    let current = LEVELS[0];
    let next = LEVELS[1] || null;
    for (let i = 0; i < LEVELS.length; i += 1) {
      if (xp >= LEVELS[i].minXp) {
        current = LEVELS[i];
        next = LEVELS[i + 1] || null;
      }
    }
    const span = next ? next.minXp - current.minXp : 1;
    const earnedInTier = next ? Math.max(0, xp - current.minXp) : 1;
    const progress = next ? Math.min(1, earnedInTier / span) : 1;
    return { current, next, progress, remaining: next ? Math.max(0, next.minXp - xp) : 0 };
  }

  function playSfx(kind) {
    if (!gameState.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;

      const beep = (freq, delay, dur, gainVal, type) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type || 'triangle';
        osc.frequency.setValueAtTime(freq, now + delay);
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(gainVal, now + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      };

      if (kind === 'tap') {
        beep(520, 0, 0.07, 0.06, 'sine');
      } else if (kind === 'clear') {
        beep(523.25, 0, 0.14, 0.07, 'triangle');
        beep(659.25, 0.09, 0.16, 0.07, 'triangle');
        beep(783.99, 0.18, 0.24, 0.08, 'triangle');
      } else if (kind === 'levelup') {
        beep(523.25, 0, 0.12, 0.08, 'triangle');
        beep(659.25, 0.08, 0.12, 0.08, 'triangle');
        beep(783.99, 0.16, 0.14, 0.08, 'triangle');
        beep(1046.5, 0.25, 0.3, 0.09, 'triangle');
      }
    } catch {
      // Audio unavailable or blocked
    }
  }

  function hideXpToast() {
    const el = document.getElementById('xp-toast');
    if (!el) return;
    el.classList.remove('is-visible');
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastUndoHandler = null;
  }

  function showXpToast(title, subtitle, opts) {
    const options = typeof subtitle === 'boolean'
      ? { isLevelUp: subtitle }
      : (opts || {});
    const subText = typeof subtitle === 'string' ? subtitle : '';

    const el = document.getElementById('xp-toast');
    if (!el) return;

    const iconEl = document.getElementById('xp-toast-icon');
    const titleEl = document.getElementById('xp-toast-title');
    const subEl = document.getElementById('xp-toast-sub');
    const undoBtn = document.getElementById('xp-toast-undo');

    const variant = options.variant || (options.isLevelUp ? 'levelup' : 'xp');
    el.classList.toggle('is-levelup', variant === 'levelup');
    el.classList.toggle('is-neutral', variant === 'neutral');

    if (iconEl) {
      iconEl.innerHTML = variant === 'levelup'
        ? POPUP_ICONS.star
        : variant === 'neutral'
          ? POPUP_ICONS.rotate
          : POPUP_ICONS.bolt;
    }
    if (titleEl) {
      titleEl.textContent = title;
    } else {
      el.textContent = title;
    }
    if (subEl) subEl.textContent = subText;

    toastUndoHandler = typeof options.onUndo === 'function' ? options.onUndo : null;
    if (undoBtn) {
      undoBtn.hidden = !toastUndoHandler;
    }

    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    const duration = toastUndoHandler ? 6500 : (variant === 'levelup' ? 3600 : 2400);
    toastTimer = window.setTimeout(hideXpToast, duration);
  }

  function addXp(amount, label) {
    if (!amount || amount <= 0) return;
    const prevLevel = getLevelInfo(gameState.xp).current.level;
    gameState.xp += amount;
    saveGameState();
    const nextInfo = getLevelInfo(gameState.xp);
    renderPlayerHud();

    if (nextInfo.current.level > prevLevel) {
      playSfx('levelup');
      showXpToast(
        `Level ${nextInfo.current.level}: ${nextInfo.current.title}`,
        `+${amount} XP earned · keep leveling up!`,
        { variant: 'levelup' }
      );
    } else if (label) {
      showXpToast(label, `+${amount} XP added to your total`, { variant: 'xp' });
    }
  }

  function awardStepXp(questId, stepIdx) {
    const key = `${questId}:${stepIdx}`;
    if (gameState.answeredSteps[key]) {
      playSfx('tap');
      return;
    }
    gameState.answeredSteps[key] = true;
    playSfx('tap');
    addXp(STEP_XP, '');
  }

  function awardQuestComplete(questId, bonusXp, questTitle) {
    if (gameState.completedQuests[questId]) return;
    gameState.completedQuests[questId] = true;
    playSfx('clear');
    addXp(bonusXp, `${questTitle} cleared`);
    renderMiniQuizGrid();
  }

  function markCalcVisited(url) {
    if (!url || typeof url !== 'string' || !url.includes('/calculators/')) return;
    const count = Object.keys(gameState.visitedCalcs).length;
    if (gameState.visitedCalcs[url] || count >= MAX_CALC_XP_AWARDS) return;
    gameState.visitedCalcs[url] = true;
    addXp(CALC_XP, 'Tool unlocked');
  }

  function renderPlayerHud() {
    const hud = document.getElementById('player-hud');
    if (!hud) return;

    const info = getLevelInfo(gameState.xp);
    const doneCount = Object.keys(gameState.completedQuests).length;

    const crest = document.getElementById('hud-level-crest');
    const rankLabel = document.getElementById('hud-rank-label');
    const rankName = document.getElementById('hud-rank-name');
    const xpNum = document.getElementById('hud-xp-num');
    const xpNext = document.getElementById('hud-xp-next');
    const bar = document.getElementById('hud-xp-progressbar');
    const fill = document.getElementById('hud-xp-fill');
    const questsDone = document.getElementById('hud-quests-done');
    const soundBtn = document.getElementById('hud-sound-btn');
    const resetBtn = document.getElementById('hud-reset-btn');

    if (crest) crest.textContent = `L${info.current.level}`;
    if (rankLabel) rankLabel.textContent = `Level ${info.current.level}`;
    if (rankName) rankName.textContent = info.current.title;
    if (xpNum) xpNum.textContent = `${gameState.xp.toLocaleString()} XP`;
    if (xpNext) {
      xpNext.textContent = info.next
        ? `${info.remaining.toLocaleString()} XP to Level ${info.next.level}`
        : 'Max rank reached';
    }
    if (bar) {
      bar.setAttribute('aria-valuemax', String(info.next ? info.next.minXp - info.current.minXp : 100));
      bar.setAttribute('aria-valuenow', String(info.next ? gameState.xp - info.current.minXp : 100));
    }
    if (fill) {
      fill.style.transform = `scaleX(${info.progress.toFixed(3)})`;
    }
    if (questsDone) questsDone.textContent = `${Math.min(doneCount, TOTAL_QUESTS)}`;
    if (soundBtn) {
      soundBtn.textContent = gameState.soundEnabled ? 'SFX On' : 'SFX Off';
      soundBtn.setAttribute('aria-pressed', String(gameState.soundEnabled));
    }
    if (resetBtn) {
      resetBtn.hidden = gameState.xp === 0 && doneCount === 0;
    }
  }

  function bindHudControls() {
    const soundBtn = document.getElementById('hud-sound-btn');
    if (soundBtn) {
      soundBtn.addEventListener('click', () => {
        gameState.soundEnabled = !gameState.soundEnabled;
        saveGameState();
        renderPlayerHud();
        if (gameState.soundEnabled) playSfx('tap');
      });
    }

    const resetBtn = document.getElementById('hud-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => openConfirmResetModal(resetBtn));
    }

    const toastUndo = document.getElementById('xp-toast-undo');
    if (toastUndo) {
      toastUndo.addEventListener('click', () => {
        if (typeof toastUndoHandler === 'function') {
          const fn = toastUndoHandler;
          hideXpToast();
          fn();
        }
      });
    }

    const toastClose = document.getElementById('xp-toast-close');
    if (toastClose) {
      toastClose.addEventListener('click', hideXpToast);
    }

    const confirmBackdrop = document.getElementById('confirm-modal-backdrop');
    const confirmCancel = document.getElementById('confirm-modal-cancel');
    const confirmClose = document.getElementById('confirm-modal-close');
    const confirmAccept = document.getElementById('confirm-modal-accept');

    if (confirmCancel) confirmCancel.addEventListener('click', closeConfirmResetModal);
    if (confirmClose) confirmClose.addEventListener('click', closeConfirmResetModal);
    if (confirmBackdrop) {
      confirmBackdrop.addEventListener('click', (event) => {
        if (event.target === confirmBackdrop) closeConfirmResetModal();
      });
    }
    if (confirmAccept) {
      confirmAccept.addEventListener('click', () => {
        const chk = document.getElementById('confirm-clear-archetype');
        const clearArch = Boolean(chk && chk.checked);
        closeConfirmResetModal();
        executeResetWithUndo(clearArch);
      });
    }

    // Track first-time calculator visits from the homepage deck & quiz results
    const resultsMount = document.getElementById('quiz-results-mount');
    if (resultsMount) {
      resultsMount.addEventListener('click', (event) => {
        const card = event.target.closest('a.rec-calc-card');
        if (card) markCalcVisited(card.getAttribute('href'));
      });
    }

    const popularGrid = document.getElementById('popular-calculators-grid');
    if (popularGrid) {
      popularGrid.addEventListener('click', (event) => {
        const card = event.target.closest('a.card');
        if (card) markCalcVisited(card.getAttribute('href'));
      });
    }
  }

  function openConfirmResetModal(triggerEl) {
    const backdrop = document.getElementById('confirm-modal-backdrop');
    if (!backdrop) {
      executeResetWithUndo(false);
      return;
    }
    confirmReturnFocus = triggerEl || document.activeElement;
    const chk = document.getElementById('confirm-clear-archetype');
    if (chk) chk.checked = false;
    backdrop.hidden = false;
    document.body.style.overflow = 'hidden';
    const cancelBtn = document.getElementById('confirm-modal-cancel');
    if (cancelBtn) cancelBtn.focus();
  }

  function closeConfirmResetModal() {
    const backdrop = document.getElementById('confirm-modal-backdrop');
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;
    document.body.style.overflow = '';
    if (confirmReturnFocus && typeof confirmReturnFocus.focus === 'function') {
      confirmReturnFocus.focus();
    }
  }

  function cloneGameState(src) {
    return {
      xp: src.xp,
      answeredSteps: Object.assign({}, src.answeredSteps),
      completedQuests: Object.assign({}, src.completedQuests),
      visitedCalcs: Object.assign({}, src.visitedCalcs),
      soundEnabled: src.soundEnabled
    };
  }

  function executeResetWithUndo(clearArchetype) {
    const prevGame = cloneGameState(gameState);
    const prevSavedArchetype = safeGetStorage(STORAGE_KEY_RESULT);
    const prevActiveArchetype = activeArchetype;
    const prevFlagshipAnswers = flagshipAnswers.slice();
    const prevFlagshipStep = flagshipStep;

    gameState = defaultGameState();
    gameState.soundEnabled = prevGame.soundEnabled;
    saveGameState();

    if (clearArchetype) {
      activeArchetype = null;
      flagshipAnswers = [];
      flagshipStep = 0;
      try {
        localStorage.removeItem(STORAGE_KEY_RESULT);
      } catch {
        // Ignore storage errors
      }
      const resultsSec = document.getElementById('quiz-results');
      if (resultsSec) resultsSec.hidden = true;
    }

    renderPlayerHud();
    renderMiniQuizGrid();
    renderFlagshipQuiz();

    showXpToast(
      'Progress reset!',
      clearArchetype
        ? 'XP, quests, and saved archetype cleared.'
        : 'XP and completed quests cleared.',
      {
        variant: 'neutral',
        onUndo: () => {
          gameState = cloneGameState(prevGame);
          saveGameState();
          if (clearArchetype) {
            if (prevSavedArchetype) safeSetStorage(STORAGE_KEY_RESULT, prevSavedArchetype);
            activeArchetype = prevActiveArchetype;
            flagshipAnswers = prevFlagshipAnswers;
            flagshipStep = prevFlagshipStep;
            if (activeArchetype) renderResultsSection(activeArchetype, false);
          }
          renderPlayerHud();
          renderMiniQuizGrid();
          renderFlagshipQuiz();
          playSfx('tap');
          showXpToast('Progress restored', 'Welcome back to your previous rank.', { variant: 'xp' });
        }
      }
    );
  }

  /* ------------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------------ */
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isValidEmail(email) {
    return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  function safeSetStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private browsing / quota errors ignored
    }
  }

  function safeGetStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async function loadConfig() {
    try {
      const res = await fetch('/config/site.json', { cache: 'no-store' });
      if (res.ok) {
        const site = await res.json();
        const url = site && site.automation && site.automation.n8n_webhook_url;
        if (!N8N_WEBHOOK_URL && typeof url === 'string' && url.trim()) {
          N8N_WEBHOOK_URL = url.trim();
        }
      }
    } catch {
      // Offline / local fallback keeps demo mode active
    }

    try {
      const calcRes = await fetch('/config/calculators.json', { cache: 'no-store' });
      if (calcRes.ok) {
        const data = await calcRes.json();
        if (Array.isArray(data) && data.length > 0) {
          calculatorsList = data;
          renderDirectory();
        }
      }
    } catch {
      // Keep fallback calculators
    }
  }

  async function submitToWebhook(payload) {
    if (!N8N_WEBHOOK_URL || !/^https?:\/\//i.test(N8N_WEBHOOK_URL)) {
      return { ok: true, mode: 'demo' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_WEBHOOK_TIMEOUT_MS);

    try {
      const res = await fetch(N8N_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        return { ok: true, mode: 'live' };
      }
      return { ok: true, mode: 'demo' };
    } catch {
      clearTimeout(timer);
      return { ok: true, mode: 'demo' };
    }
  }

  /* ------------------------------------------------------------------------
     Flagship Hero Quiz
     ------------------------------------------------------------------------ */
  function computeArchetype(answers) {
    const totals = {
      firefighter: 0,
      match: 0,
      cash: 0,
      house: 0,
      tax: 0,
      optimizer: 0
    };

    answers.forEach((ansIdx, qIdx) => {
      const question = FLAGSHIP_QUESTIONS[qIdx];
      const option = question && question.options[ansIdx];
      if (!option || !option.scores) return;
      Object.entries(option.scores).forEach(([key, pts]) => {
        totals[key] = (totals[key] || 0) + pts;
      });
    });

    let winner = 'optimizer';
    let bestScore = -1;
    const priority = ['firefighter', 'match', 'cash', 'house', 'tax', 'optimizer'];
    priority.forEach((key) => {
      if (totals[key] > bestScore) {
        bestScore = totals[key];
        winner = key;
      }
    });

    return { archetype: ARCHETYPES[winner], totals };
  }

  function renderFlagshipQuiz() {
    const container = document.getElementById('flagship-quiz-card');
    if (!container) return;

    const total = FLAGSHIP_QUESTIONS.length;
    if (flagshipStep >= total) {
      const { archetype } = computeArchetype(flagshipAnswers);
      container.innerHTML = `
        <div class="quiz-top">
          <span class="quiz-kicker">Quiz Complete</span>
          <span class="quiz-counter">${total} / ${total}</span>
        </div>
        <div class="quiz-progress-track" aria-hidden="true">
          <div class="quiz-progress-fill" style="transform: scaleX(1);"></div>
        </div>
        <div class="quiz-stage">
          <div class="eyebrow-light">${escapeHtml(archetype.kicker)}</div>
          <h2 class="quiz-question">${escapeHtml(archetype.name)}</h2>
          <p class="quiz-context" style="margin-top:-6px;">${escapeHtml(archetype.diagnosis)}</p>
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;">
            <a href="#quiz-results" class="btn btn-primary" id="jump-to-results-btn">See My Full 90-Day Plan</a>
            <button type="button" class="btn btn-secondary-light" id="hero-retake-btn">Retake Quiz</button>
          </div>
        </div>
        <div class="quiz-footer">
          <button type="button" class="quiz-back-btn" id="flagship-back-btn">Back</button>
          <span class="quiz-hint">Your full plan is open below</span>
        </div>
      `;

      const backBtn = document.getElementById('flagship-back-btn');
      if (backBtn) {
        backBtn.addEventListener('click', () => {
          flagshipStep = total - 1;
          renderFlagshipQuiz();
        });
      }
      const retakeBtn = document.getElementById('hero-retake-btn');
      if (retakeBtn) {
        retakeBtn.addEventListener('click', resetFlagshipQuiz);
      }
      return;
    }

    const q = FLAGSHIP_QUESTIONS[flagshipStep];
    const progress = (flagshipStep + 1) / total;
    const prevChoice = flagshipAnswers[flagshipStep];

    const flagshipCleared = Boolean(gameState.completedQuests.flagship);

    container.innerHTML = `
      <div class="quiz-top">
        <span class="quiz-kicker">${escapeHtml(q.topic)}</span>
        <span class="quiz-counter" aria-live="polite">Question ${flagshipStep + 1} of ${total} · <span class="quiz-xp-tag">${flagshipCleared ? 'Cleared' : '+250 XP'}</span></span>
      </div>
      <div class="quiz-progress-track" role="progressbar" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${flagshipStep + 1}" aria-label="Quiz progress">
        <div class="quiz-progress-fill" style="transform: scaleX(${progress.toFixed(3)});"></div>
      </div>
      <div class="quiz-stage">
        <h2 class="quiz-question" id="flagship-question-title">${escapeHtml(q.question)}</h2>
        <p class="quiz-context">${escapeHtml(q.context)}</p>
        <div class="quiz-options" role="group" aria-labelledby="flagship-question-title">
          ${q.options
            .map(
              (opt, idx) => `
              <button type="button" class="quiz-option${prevChoice === idx ? ' is-selected' : ''}" data-opt-index="${idx}">
                <span class="quiz-option-key" aria-hidden="true">${escapeHtml(opt.key)}</span>
                <span class="quiz-option-text">${escapeHtml(opt.label)}</span>
              </button>`
            )
            .join('')}
        </div>
      </div>
      <div class="quiz-footer">
        <button type="button" class="quiz-back-btn" id="flagship-back-btn" ${flagshipStep === 0 ? 'disabled' : ''}>← Back</button>
        <span class="quiz-hint">Tap an answer · ~${Math.max(6, (total - flagshipStep) * 6)}s left</span>
      </div>
    `;

    container.querySelectorAll('.quiz-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-opt-index'));
        selectFlagshipOption(idx);
      });
    });

    const backBtn = document.getElementById('flagship-back-btn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        if (flagshipStep > 0) {
          flagshipStep -= 1;
          renderFlagshipQuiz();
        }
      });
    }
  }

  function selectFlagshipOption(optionIndex) {
    const currentStep = flagshipStep;
    flagshipAnswers[currentStep] = optionIndex;
    awardStepXp('flagship', currentStep);

    const buttons = document.querySelectorAll('#flagship-quiz-card .quiz-option');
    buttons.forEach((b, i) => b.classList.toggle('is-selected', i === optionIndex));

    window.setTimeout(() => {
      flagshipStep += 1;
      if (flagshipStep >= FLAGSHIP_QUESTIONS.length) {
        const result = computeArchetype(flagshipAnswers);
        activeArchetype = result.archetype;
        safeSetStorage(STORAGE_KEY_RESULT, {
          archetypeId: activeArchetype.id,
          answers: flagshipAnswers,
          completedAt: new Date().toISOString()
        });
        awardQuestComplete('flagship', FLAGSHIP_BONUS_XP, 'Archetype Quest');
        renderFlagshipQuiz();
        renderResultsSection(activeArchetype, true);
      } else {
        renderFlagshipQuiz();
      }
    }, 150);
  }

  function resetFlagshipQuiz() {
    flagshipStep = 0;
    flagshipAnswers = [];
    renderFlagshipQuiz();
    const heroCard = document.getElementById('flagship-quiz-card');
    if (heroCard) {
      heroCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  const ARCHETYPE_IMPACT = {
    firefighter: 'Potential 12-month impact: ~$1,200–$3,400/yr in avoided 20%+ APR interest.',
    match: 'Potential 12-month impact: ~$1,500–$4,500/yr in uncaptured employer match & tax savings.',
    cash: 'Potential 12-month impact: ~$450–$1,400/yr in risk-free HYSA yield vs. 0.01% checking.',
    house: 'Potential 5-year impact: ~$12,000–$35,000+ in avoided closing/PMI & opportunity cost.',
    tax: 'Potential 12-month impact: ~$800–$2,800/yr in smarter withholding & deduction timing.',
    optimizer: 'Potential 10-year impact: ~$25,000–$85,000+ from asset location & fee optimization.'
  };

  function buildQuizCalcUrl(baseUrl, quizId, answers) {
    if (!baseUrl) return '/';
    const params = new URLSearchParams();
    if (quizId === 'rent-vs-buy' && Array.isArray(answers)) {
      const stayMap = [2, 4, 7, 10];
      const downMap = [5, 10, 20];
      if (answers[0] !== undefined && stayMap[answers[0]] !== undefined) params.set('horizonYears', String(stayMap[answers[0]]));
      if (answers[2] !== undefined && downMap[answers[2]] !== undefined) params.set('downPaymentPct', String(downMap[answers[2]]));
    } else if (quizId === '401k-cash' && Array.isArray(answers)) {
      const pctMap = [3, 6, 10, 15];
      if (answers[0] !== undefined && pctMap[answers[0]] !== undefined) params.set('employeePct', String(pctMap[answers[0]]));
    } else if (quizId === 'emergency-hysa' && Array.isArray(answers)) {
      const saveMap = [250, 500, 850];
      if (answers[1] !== undefined && saveMap[answers[1]] !== undefined) params.set('monthly-save', String(saveMap[answers[1]]));
    }
    const qs = params.toString();
    return qs ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${qs}` : baseUrl;
  }

  function renderResultsSection(archetype, shouldScroll) {
    const section = document.getElementById('quiz-results');
    const mount = document.getElementById('quiz-results-mount');
    if (!section || !mount || !archetype) return;

    section.hidden = false;
    mount.innerHTML = `
      <div class="results-panel">
        <div>
          <div class="results-archetype-meta">Your US Money Archetype · ${escapeHtml(archetype.kicker)}</div>
          <h2 class="results-title">${escapeHtml(archetype.name)}</h2>
          <p class="results-diagnosis">${escapeHtml(archetype.diagnosis)}</p>

          <div class="results-blindspot">
            <div class="results-blindspot-label">#1 Blind Spot to Fix First</div>
            <p>${escapeHtml(archetype.blindSpot)}</p>
            ${ARCHETYPE_IMPACT[archetype.id] ? `<p style="margin-top:8px;font-weight:700;color:var(--accent-dark,#0f5a3e);">${escapeHtml(ARCHETYPE_IMPACT[archetype.id])}</p>` : ''}
          </div>

          <div class="results-plan">
            <h3 class="results-subhead">Your 3-Step 90-Day Plan</h3>
            <ol class="plan-list">
              ${archetype.plan
                .map(
                  (step, idx) => `
                  <li class="plan-item">
                    <span class="plan-num">0${idx + 1}.</span>
                    <p><strong>${escapeHtml(step.title)}</strong> ${escapeHtml(step.body)}</p>
                  </li>`
                )
                .join('')}
            </ol>
          </div>

          <div class="results-actions">
            <button type="button" class="btn btn-secondary-light" id="results-retake-btn">Retake the Quiz</button>
            <button type="button" class="btn btn-secondary-light" id="results-share-btn">Copy Result Summary</button>
            <span id="results-copy-status" class="quiz-hint" role="status" aria-live="polite"></span>
          </div>

          <div class="quiz-share-box" style="margin-top:18px;padding:16px 18px;border-radius:14px;border:1.5px solid rgba(11,107,79,0.22);background:linear-gradient(135deg, rgba(11,107,79,0.06), rgba(212,168,83,0.08));">
            <div style="font-size:0.92rem;font-weight:800;color:var(--text,#0f172a);margin-bottom:4px;">📣 Share Your Result &amp; Challenge Friends</div>
            <p style="font-size:0.82rem;color:var(--text-muted,#475569);margin:0 0 12px 0;">See how your money style compares—post your result or send it to a friend:</p>
            <div class="quiz-share-row" aria-label="Share your money archetype" style="margin-top:0;">
              <a class="btn-share-social" id="share-fb-btn" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(`https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`)}" target="_blank" rel="noopener noreferrer">Facebook</a>
              <a class="btn-share-social" id="share-x-btn" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(`My Finmatrix Money Archetype is "${archetype.name}"! Take the 60-sec quiz to find yours:`)}&url=${encodeURIComponent(`https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`)}" target="_blank" rel="noopener noreferrer">X / Twitter</a>
              <a class="btn-share-social" id="share-li-btn" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(`https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>
              <a class="btn-share-social" id="share-pin-btn" href="https://pinterest.com/pin/create/button/?url=${encodeURIComponent(`https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`)}&description=${encodeURIComponent(`My Money Archetype: ${archetype.name} — Discover your financial blind spot in 60 seconds on Finmatrix.`)}" target="_blank" rel="noopener noreferrer">Pinterest</a>
              <a class="btn-share-social" id="share-rd-btn" href="https://www.reddit.com/submit?url=${encodeURIComponent(`https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`)}&title=${encodeURIComponent(`I got "${archetype.name}" on the 60-sec Finmatrix Money Quiz`)}" target="_blank" rel="noopener noreferrer">Reddit</a>
              <a class="btn-share-social" id="share-wa-btn" href="https://wa.me/?text=${encodeURIComponent(`My Finmatrix Money Archetype is "${archetype.name}"! Take the 60-sec quiz: https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
              ${typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? '<button type="button" class="btn-share-social" id="share-native-btn">More…</button>' : ''}
            </div>
          </div>
        </div>

        <div class="results-sidebar">
          <div>
            <h3 class="results-subhead">Jump Into Your Matched Calculators</h3>
            <div class="rec-calc-list">
              ${archetype.calculators
                .map(
                  (calc) => `
                  <a href="${escapeHtml(calc.url)}" class="rec-calc-card">
                    <span class="rec-calc-kicker">${escapeHtml(calc.category)}</span>
                    <h4>${escapeHtml(calc.name)}</h4>
                    <p>${escapeHtml(calc.desc)}</p>
                    <span class="rec-calc-cta">Open calculator →</span>
                  </a>`
                )
                .join('')}
            </div>
          </div>

          <div class="webhook-card" id="quiz-webhook-card">
            <div class="webhook-banner" aria-hidden="true">
              <div class="webhook-at-tile">
                ${POPUP_ICONS.at}
                <span class="webhook-badge-dot">1</span>
              </div>
            </div>
            <h4>Email Your 90-Day Plan</h4>
            <p>Save your ${escapeHtml(archetype.name)} diagnosis and calculator links straight to your inbox.</p>
            <form class="webhook-form" id="quiz-webhook-form" novalidate>
              <label for="quiz-result-email" class="sr-only">Email address</label>
              <input type="email" id="quiz-result-email" name="email" class="webhook-input" placeholder="email@example.com" autocomplete="email" required>
              <button type="submit" class="btn-modal-primary webhook-submit-btn" id="quiz-webhook-submit">Send Plan</button>
            </form>
            <div class="webhook-status" id="quiz-webhook-status" role="status" aria-live="polite"></div>
          </div>
        </div>
      </div>
    `;

    const retake = document.getElementById('results-retake-btn');
    if (retake) retake.addEventListener('click', resetFlagshipQuiz);

    const share = document.getElementById('results-share-btn');
    const shareUrl = `https://finmatrix.cloud/?archetype=${archetype.id}#quizzes`;
    const shareText = `My FinMatrix US Money Archetype: ${archetype.name} — ${archetype.diagnosis} Take the 60-sec quiz: ${shareUrl}`;
    if (share) {
      share.addEventListener('click', async () => {
        const statusEl = document.getElementById('results-copy-status');
        try {
          await navigator.clipboard.writeText(shareText);
          if (statusEl) statusEl.textContent = 'Copied to clipboard.';
          showXpToast('Summary copied!', 'Ready to paste or share.', { variant: 'xp' });
        } catch {
          if (statusEl) statusEl.textContent = 'Could not copy automatically.';
        }
      });
    }

    const nativeShare = document.getElementById('share-native-btn');
    if (nativeShare && typeof navigator.share === 'function') {
      nativeShare.addEventListener('click', async () => {
        try {
          await navigator.share({
            title: `My Money Archetype: ${archetype.name}`,
            text: `I got "${archetype.name}" on the Finmatrix 60-Second Money Quiz. What's yours?`,
            url: shareUrl
          });
        } catch (_) {}
      });
    }

    function bindWebhookForm() {
      const form = document.getElementById('quiz-webhook-form');
      if (!form) return;
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const emailInput = document.getElementById('quiz-result-email');
        const statusEl = document.getElementById('quiz-webhook-status');
        const submitBtn = document.getElementById('quiz-webhook-submit');
        const cardEl = document.getElementById('quiz-webhook-card');
        const email = emailInput ? emailInput.value.trim() : '';

        if (!isValidEmail(email)) {
          if (statusEl) {
            statusEl.className = 'webhook-status is-error';
            statusEl.textContent = 'Please enter a valid email address.';
          }
          if (emailInput) emailInput.focus();
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending...';
        if (statusEl) {
          statusEl.className = 'webhook-status';
          statusEl.textContent = '';
        }

        const payload = {
          source: 'finmatrix_flagship_quiz',
          resource_id: `quiz-${archetype.id}`,
          resource_title: `Money Archetype: ${archetype.name}`,
          email,
          archetype_id: archetype.id,
          archetype_name: archetype.name,
          blind_spot: archetype.blindSpot,
          recommended_calculators: archetype.calculators.map((c) => c.url),
          answers: flagshipAnswers.map((idx, qIdx) => ({
            question_id: FLAGSHIP_QUESTIONS[qIdx].id,
            choice: FLAGSHIP_QUESTIONS[qIdx].options[idx]
              ? FLAGSHIP_QUESTIONS[qIdx].options[idx].label
              : ''
          })),
          page_source: window.location.pathname,
          timestamp: new Date().toISOString()
        };

        const outcome = await submitToWebhook(payload);
        if (outcome.mode !== 'live') {
          safeSetStorage('finmatrix_saved_plan_email', email);
        }

        const noteText = outcome.mode === 'live'
          ? `Sent to ${email}. Check your inbox shortly.`
          : `Saved in demo mode for ${email} (webhook unavailable offline).`;

        if (cardEl) {
          cardEl.innerHTML = `
            <div class="webhook-success">
              <div class="modal-medallion is-mint" aria-hidden="true">${POPUP_ICONS.check}</div>
              <h4>Your 90-day plan is ready!</h4>
              <p>${escapeHtml(noteText)}</p>
              <button type="button" class="webhook-reset-link" id="webhook-send-again">Send to a different email</button>
            </div>
          `;
          const againBtn = document.getElementById('webhook-send-again');
          if (againBtn) {
            againBtn.addEventListener('click', () => {
              cardEl.innerHTML = `
                <div class="webhook-banner" aria-hidden="true">
                  <div class="webhook-at-tile">
                    ${POPUP_ICONS.at}
                    <span class="webhook-badge-dot">1</span>
                  </div>
                </div>
                <h4>Email Your 90-Day Plan</h4>
                <p>Save your ${escapeHtml(archetype.name)} diagnosis and calculator links straight to your inbox.</p>
                <form class="webhook-form" id="quiz-webhook-form" novalidate>
                  <label for="quiz-result-email" class="sr-only">Email address</label>
                  <input type="email" id="quiz-result-email" name="email" class="webhook-input" placeholder="email@example.com" autocomplete="email" required>
                  <button type="submit" class="btn-modal-primary webhook-submit-btn" id="quiz-webhook-submit">Send Plan</button>
                </form>
                <div class="webhook-status" id="quiz-webhook-status" role="status" aria-live="polite"></div>
              `;
              bindWebhookForm();
            });
          }
        }
      });
    }

    bindWebhookForm();

    if (shouldScroll) {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const QUIZ_STICKYMAN_IMAGES = {
    'rent-vs-buy': '/assets/images/stickyman-home-mortgage.jpg',
    'house-poor': '/assets/images/stickyman-quiz-house-poor.svg',
    'debt-vs-invest': '/assets/images/stickyman-debt-credit.svg',
    '401k-cash': '/assets/images/stickyman-retirement-wealth.svg',
    'tax-leak': '/assets/images/stickyman-paycheck-tax.jpg',
    'emergency-hysa': '/assets/images/stickyman-quiz-emergency.svg'
  };

  /* ------------------------------------------------------------------------
     6 Mini-Quizzes Grid & Modal Controller
     ------------------------------------------------------------------------ */
  function renderMiniQuizGrid() {
    const grid = document.getElementById('mini-quizzes-grid');
    if (!grid) return;

    grid.innerHTML = MINI_QUIZZES.map((mq) => {
      const cleared = Boolean(gameState.completedQuests[mq.id]);
      const metaHtml = cleared
        ? `<span class="quest-cleared">Completed</span>`
        : `${escapeHtml(mq.meta)}`;
      const imgSrc = QUIZ_STICKYMAN_IMAGES[mq.id] || '/assets/images/stickyman-quizzes-hub.jpg';
      return `
      <button type="button" class="mini-quiz-card${cleared ? ' is-cleared' : ''}" data-mini-quiz="${escapeHtml(mq.id)}">
        <div class="mini-quiz-thumb">
          <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(mq.title)} illustration" loading="lazy" decoding="async">
        </div>
        <span class="mini-quiz-meta">${metaHtml}</span>
        <h3>${escapeHtml(mq.title)}</h3>
        <p>${escapeHtml(mq.teaser)}</p>
        <div class="mini-quiz-action">
          <span>${cleared ? 'Retake quiz →' : 'Start quiz →'}</span>
          <span class="mini-quiz-dest">${escapeHtml(mq.destLabel)}</span>
        </div>
      </button>`;
    }).join('');

    grid.querySelectorAll('.mini-quiz-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.getAttribute('data-mini-quiz');
        playSfx('tap');
        openMiniQuiz(id, card);
      });
    });
  }

  function computeModalScore(quiz, answers) {
    return answers.reduce((sum, optIdx, qIdx) => {
      const q = quiz.questions[qIdx];
      const opt = q && q.options[optIdx];
      return sum + (opt ? opt.score : 0);
    }, 0);
  }

  function openMiniQuiz(quizId, triggerEl) {
    const quiz = MINI_QUIZZES.find((item) => item.id === quizId);
    const backdrop = document.getElementById('mini-quiz-modal-backdrop');
    if (!quiz || !backdrop) return;

    activeModalQuiz = quiz;
    modalStep = 0;
    modalAnswers = [];
    modalReturnFocus = triggerEl || document.activeElement;

    backdrop.hidden = false;
    document.body.style.overflow = 'hidden';
    renderMiniQuizModalContent();

    const closeBtn = document.getElementById('mini-quiz-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeMiniQuiz() {
    const backdrop = document.getElementById('mini-quiz-modal-backdrop');
    if (!backdrop || backdrop.hidden) return;

    backdrop.hidden = true;
    document.body.style.overflow = '';
    activeModalQuiz = null;

    if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') {
      modalReturnFocus.focus();
    }
  }

  function renderMiniQuizModalContent() {
    const titleEl = document.getElementById('mini-quiz-modal-title');
    const bodyEl = document.getElementById('mini-quiz-modal-body');
    if (!activeModalQuiz || !titleEl || !bodyEl) return;

    titleEl.textContent = activeModalQuiz.title;
    const total = activeModalQuiz.questions.length;

    if (modalStep >= total) {
      const totalScore = computeModalScore(activeModalQuiz, modalAnswers);
      const verdict =
        activeModalQuiz.verdicts.find((v) => totalScore >= v.min) ||
        activeModalQuiz.verdicts[activeModalQuiz.verdicts.length - 1];

      const primaryCta = verdict.ctas.find((c) => c.primary) || verdict.ctas[0];
      const secondaryCta = verdict.ctas.find((c) => c !== primaryCta);
      const primaryUrl = primaryCta ? buildQuizCalcUrl(primaryCta.url, activeModalQuiz.id, modalAnswers) : '';
      const secondaryUrl = secondaryCta ? buildQuizCalcUrl(secondaryCta.url, activeModalQuiz.id, modalAnswers) : '';
      const shareQuizUrl = `https://finmatrix.cloud/quizzes/${activeModalQuiz.id}.html`;
      const shareVerdictText = `I scored "${verdict.headline}" on the 60-sec ${activeModalQuiz.title} quiz on Finmatrix! Test yours:`;

      bodyEl.innerHTML = `
        <div class="quiz-progress-track" aria-hidden="true">
          <div class="quiz-progress-fill" style="transform: scaleX(1);"></div>
        </div>
        <div class="modal-celebrate">
          <div class="modal-medallion" aria-hidden="true">${POPUP_ICONS.trophy}</div>
          <div class="modal-xp-line">Quiz Completed</div>
          <h3 class="modal-result-verdict">${escapeHtml(verdict.headline)}</h3>
          <p class="modal-result-copy">${escapeHtml(verdict.copy)}</p>
          <div class="modal-cta-stack">
            ${primaryCta ? `<a href="${escapeHtml(primaryUrl)}" class="btn-modal-primary">${escapeHtml(primaryCta.label)} →</a>` : ''}
            ${secondaryCta ? `<a href="${escapeHtml(secondaryUrl)}" class="btn-modal-secondary">${escapeHtml(secondaryCta.label)}</a>` : ''}
          </div>
          <div class="modal-webhook-mini" id="mini-quiz-webhook-card" style="margin:14px auto 10px;padding:12px 14px;border:1px solid rgba(15,23,42,0.12);border-radius:12px;background:#f8fafc;max-width:420px;text-align:left;">
            <div style="font-size:0.8rem;font-weight:700;color:#0f172a;margin-bottom:6px;">Email me this verdict &amp; calculator checklist</div>
            <form class="webhook-form" id="mini-quiz-webhook-form" novalidate style="display:flex;gap:8px;">
              <label for="mini-quiz-email" class="sr-only">Email address</label>
              <input type="email" id="mini-quiz-email" name="email" class="webhook-input" placeholder="you@example.com" autocomplete="email" required style="flex:1;min-width:0;">
              <button type="submit" class="btn-modal-primary" id="mini-quiz-webhook-submit" style="padding:8px 14px;font-size:0.82rem;white-space:nowrap;">Send</button>
            </form>
            <div class="webhook-status" id="mini-quiz-webhook-status" role="status" aria-live="polite"></div>
          </div>
          <div class="quiz-share-box" style="margin:12px auto 6px;padding:12px 14px;border-radius:12px;border:1.5px solid rgba(11,107,79,0.22);background:#f0fdf4;max-width:440px;">
            <div style="font-size:0.84rem;font-weight:800;color:#065f46;margin-bottom:8px;">📣 Share Your Score &amp; Challenge Friends</div>
            <div class="quiz-share-row" style="justify-content:center;margin-top:0;" aria-label="Share this quiz result">
              <button type="button" class="btn-share-social" id="modal-copy-share-btn">Copy Result</button>
              <a class="btn-share-social" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareQuizUrl)}" target="_blank" rel="noopener noreferrer">Facebook</a>
              <a class="btn-share-social" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(shareVerdictText)}&url=${encodeURIComponent(shareQuizUrl)}" target="_blank" rel="noopener noreferrer">X</a>
              <a class="btn-share-social" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareQuizUrl)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>
              <a class="btn-share-social" href="https://pinterest.com/pin/create/button/?url=${encodeURIComponent(shareQuizUrl)}&description=${encodeURIComponent(shareVerdictText + ' ' + shareQuizUrl)}" target="_blank" rel="noopener noreferrer">Pinterest</a>
              <a class="btn-share-social" href="https://www.reddit.com/submit?url=${encodeURIComponent(shareQuizUrl)}&title=${encodeURIComponent(shareVerdictText)}" target="_blank" rel="noopener noreferrer">Reddit</a>
              <a class="btn-share-social" href="https://wa.me/?text=${encodeURIComponent(shareVerdictText + ' ' + shareQuizUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </div>
          </div>
          <div class="modal-secondary-links">
            <button type="button" class="quiz-back-btn" id="modal-back-btn">← Back</button>
            <div style="display:flex;gap:14px;">
              <button type="button" class="quiz-back-btn" id="modal-retake-btn">Try again</button>
              <button type="button" class="quiz-back-btn" id="modal-done-btn">Close</button>
            </div>
          </div>
        </div>
      `;

      const copyModalBtn = document.getElementById('modal-copy-share-btn');
      if (copyModalBtn) {
        copyModalBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(`${shareVerdictText} ${shareQuizUrl}`);
            copyModalBtn.textContent = '✓ Link Copied!';
            setTimeout(() => { copyModalBtn.textContent = 'Copy Challenge Link'; }, 2000);
          } catch (_) {}
        });
      }

      const miniForm = document.getElementById('mini-quiz-webhook-form');
      if (miniForm) {
        miniForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const emailEl = document.getElementById('mini-quiz-email');
          const statusEl = document.getElementById('mini-quiz-webhook-status');
          const submitEl = document.getElementById('mini-quiz-webhook-submit');
          const email = emailEl ? emailEl.value.trim() : '';
          if (!isValidEmail(email)) {
            if (statusEl) { statusEl.className = 'webhook-status is-error'; statusEl.textContent = 'Please enter a valid email address.'; }
            if (emailEl) emailEl.focus();
            return;
          }
          submitEl.disabled = true;
          submitEl.textContent = 'Sending...';
          const outcome = await submitToWebhook({
            source: 'finmatrix_mini_quiz',
            resource_id: `quiz-${activeModalQuiz.id}`,
            resource_title: `${activeModalQuiz.title}: ${verdict.headline}`,
            email,
            verdict_headline: verdict.headline,
            recommended_calculators: [primaryUrl, secondaryUrl].filter(Boolean),
            page_source: window.location.pathname,
            timestamp: new Date().toISOString()
          });
          const cardEl = document.getElementById('mini-quiz-webhook-card');
          if (cardEl) {
            cardEl.innerHTML = `<div style="font-size:0.82rem;font-weight:700;color:#059669;">✓ ${escapeHtml(outcome.mode === 'live' ? `Sent to ${email}!` : `Saved for ${email} (offline demo mode).`)}</div>`;
          }
        });
      }

      document.getElementById('modal-back-btn').addEventListener('click', () => {
        modalStep = total - 1;
        renderMiniQuizModalContent();
      });
      document.getElementById('modal-retake-btn').addEventListener('click', () => {
        modalStep = 0;
        modalAnswers = [];
        renderMiniQuizModalContent();
      });
      document.getElementById('modal-done-btn').addEventListener('click', closeMiniQuiz);
      return;
    }

    const q = activeModalQuiz.questions[modalStep];
    const progress = (modalStep + 1) / total;
    const prevChoice = modalAnswers[modalStep];
    const modalImg = QUIZ_STICKYMAN_IMAGES[activeModalQuiz.id] || '/assets/images/stickyman-quizzes-hub.jpg';

    bodyEl.innerHTML = `
      <div class="quiz-top" style="align-items:center;">
        <span class="quiz-kicker" style="display:inline-flex;align-items:center;gap:8px;"><img src="${escapeHtml(modalImg)}" alt="" width="28" height="20" style="border-radius:4px;object-fit:cover;"> ${escapeHtml(activeModalQuiz.destLabel)} Checkup</span>
        <span class="quiz-counter" aria-live="polite">Question ${modalStep + 1} of ${total}</span>
      </div>
      <div class="quiz-progress-track" role="progressbar" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${modalStep + 1}" aria-label="Challenge progress">
        <div class="quiz-progress-fill" style="transform: scaleX(${progress.toFixed(3)});"></div>
      </div>
      <div class="quiz-stage">
        <h3 class="quiz-question" id="modal-question-title">${escapeHtml(q.question)}</h3>
        ${q.context ? `<p class="quiz-context">${escapeHtml(q.context)}</p>` : ''}
        <div class="quiz-options" role="group" aria-labelledby="modal-question-title">
          ${q.options
            .map(
              (opt, idx) => `
              <button type="button" class="quiz-option${prevChoice === idx ? ' is-selected' : ''}" data-modal-opt="${idx}">
                <span class="quiz-option-key" aria-hidden="true">${String.fromCharCode(65 + idx)}</span>
                <span class="quiz-option-text">${escapeHtml(opt.label)}</span>
              </button>`
            )
            .join('')}
        </div>
      </div>
      <div class="quiz-footer">
        <button type="button" class="quiz-back-btn" id="modal-back-btn" ${modalStep === 0 ? 'disabled' : ''}>← Back</button>
        <span class="quiz-hint">Tap an answer · ~${Math.max(8, (total - modalStep) * 8)}s left</span>
      </div>
    `;

    bodyEl.querySelectorAll('.quiz-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-modal-opt'));
        const stepNow = modalStep;
        modalAnswers[stepNow] = idx;
        awardStepXp(activeModalQuiz.id, stepNow);
        bodyEl.querySelectorAll('.quiz-option').forEach((b, i) => {
          b.classList.toggle('is-selected', i === idx);
        });
        window.setTimeout(() => {
          modalStep += 1;
          if (modalStep >= total) {
            const wasCleared = Boolean(gameState.completedQuests[activeModalQuiz.id]);
            activeModalQuiz._justCleared = !wasCleared;
            awardQuestComplete(activeModalQuiz.id, MINI_BONUS_XP, activeModalQuiz.destLabel);
          }
          renderMiniQuizModalContent();
        }, 150);
      });
    });

    const backBtn = document.getElementById('modal-back-btn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        if (modalStep > 0) {
          modalStep -= 1;
          renderMiniQuizModalContent();
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     SEO Calculator Directory (Search + Filter)
     ------------------------------------------------------------------------ */
  function renderDirectory() {
    const grid = document.getElementById('directory-grid');
    const countEl = document.getElementById('directory-count');
    const input = document.getElementById('directory-search');
    if (!grid) return;

    const query = input ? input.value.trim().toLowerCase() : '';

    const filtered = calculatorsList.filter((calc) => {
      if (activeCategory !== 'all' && calc.category !== activeCategory) {
        return false;
      }
      if (!query) return true;

      const haystack = [
        calc.shortName,
        calc.name,
        calc.description,
        calc.badge,
        CATEGORY_LABELS[calc.category] || calc.category,
        ...(Array.isArray(calc.keywords) ? calc.keywords : [])
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(query);
    });

    if (countEl) {
      countEl.textContent = `${filtered.length} tool${filtered.length === 1 ? '' : 's'}`;
    }

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3>No calculators match "${escapeHtml(query)}"</h3>
          <p>Try searching for rent vs buy, mortgage, 401(k), Roth IRA, paycheck, tax, or credit card.</p>
          <button type="button" class="btn btn-secondary-light" id="directory-reset-btn">Reset Filters</button>
        </div>
      `;
      const resetBtn = document.getElementById('directory-reset-btn');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          activeCategory = 'all';
          if (input) input.value = '';
          syncFilterButtons();
          renderDirectory();
        });
      }
      return;
    }

    grid.innerHTML = filtered
      .map((calc) => {
        const catName = CATEGORY_LABELS[calc.category] || calc.category;
        const cleanBadge = String(calc.badge || '').replace(/[^\w\s$(),./&+-]/g, '').trim();
        const meta = cleanBadge ? `${catName} · ${cleanBadge}` : catName;
        return `
          <a href="${escapeHtml(calc.url)}" class="calc-dir-card" data-category="${escapeHtml(calc.category)}">
            <span class="calc-dir-meta">${escapeHtml(meta)}</span>
            <h3>${escapeHtml(calc.shortName || calc.name)}</h3>
            <p>${escapeHtml(calc.description)}</p>
            <span class="calc-dir-link">Open calculator →</span>
          </a>
        `;
      })
      .join('');
  }

  function syncFilterButtons() {
    document.querySelectorAll('#directory-filters .filter-btn').forEach((btn) => {
      const cat = btn.getAttribute('data-filter');
      const isActive = cat === activeCategory;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  function bindDirectoryControls() {
    const input = document.getElementById('directory-search');
    if (input) {
      input.addEventListener('input', renderDirectory);
    }

    document.querySelectorAll('#directory-filters .filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-filter') || 'all';
        syncFilterButtons();
        renderDirectory();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Mobile Nav, Modal Listeners & Keyboard Shortcuts
     ------------------------------------------------------------------------ */
  function bindShellControls() {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const nav = document.getElementById('header-nav');
    if (menuBtn && nav) {
      menuBtn.addEventListener('click', () => {
        const isOpen = nav.classList.toggle('is-open');
        menuBtn.setAttribute('aria-expanded', String(isOpen));
      });
      nav.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => {
          nav.classList.remove('is-open');
          menuBtn.setAttribute('aria-expanded', 'false');
        });
      });
    }

    const backdrop = document.getElementById('mini-quiz-modal-backdrop');
    const closeBtn = document.getElementById('mini-quiz-close');
    if (closeBtn) closeBtn.addEventListener('click', closeMiniQuiz);
    if (backdrop) {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeMiniQuiz();
      });
    }

    document.addEventListener('keydown', (event) => {
      const tag = (event.target && event.target.tagName) ? event.target.tagName.toLowerCase() : '';
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (event.key === 'Escape') {
        const confirmBackdrop = document.getElementById('confirm-modal-backdrop');
        if (confirmBackdrop && !confirmBackdrop.hidden) {
          closeConfirmResetModal();
          return;
        }
        if (activeModalQuiz) {
          closeMiniQuiz();
        }
        return;
      }
      if (!isTyping && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        const optIdx = keyMap[String(event.key || '').toLowerCase()];
        if (optIdx !== undefined) {
          if (activeModalQuiz) {
            const btn = document.querySelector(`#mini-quiz-modal-body .quiz-option[data-modal-opt="${optIdx}"]`);
            if (btn) btn.click();
          } else {
            const btn = document.querySelector(`#flagship-quiz-card .quiz-option[data-opt-index="${optIdx}"]`);
            if (btn && flagshipStep < FLAGSHIP_QUESTIONS.length) {
              const rect = btn.getBoundingClientRect();
              if (rect.top >= -100 && rect.bottom <= window.innerHeight + 150) btn.click();
            }
          }
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */
  function init() {
    renderPlayerHud();
    bindHudControls();
    renderFlagshipQuiz();
    renderMiniQuizGrid();
    bindDirectoryControls();
    bindShellControls();
    renderDirectory();

    const saved = safeGetStorage(STORAGE_KEY_RESULT);
    if (saved && saved.archetypeId && ARCHETYPES[saved.archetypeId]) {
      activeArchetype = ARCHETYPES[saved.archetypeId];
      if (Array.isArray(saved.answers) && saved.answers.length === FLAGSHIP_QUESTIONS.length) {
        flagshipAnswers = saved.answers;
      }
      renderResultsSection(activeArchetype, false);
    }

    // Deep-link support for social traffic (?archetype=... or ?quest=...)
    try {
      const params = new URLSearchParams(window.location.search);
      const sharedArch = params.get('archetype');
      const sharedQuest = params.get('quest');

      if (sharedArch && ARCHETYPES[sharedArch]) {
        const flagshipWrap = document.querySelector('.quiz-flagship-wrap');
        if (flagshipWrap && !document.getElementById('quiz-challenge-banner')) {
          const banner = document.createElement('div');
          banner.id = 'quiz-challenge-banner';
          banner.className = 'quiz-challenge-banner';
          banner.innerHTML = `<span>🎯 A friend shared their Money Archetype: <strong>${escapeHtml(ARCHETYPES[sharedArch].name)}</strong>. Take the 60-second quiz below to see yours!</span>`;
          flagshipWrap.parentNode.insertBefore(banner, flagshipWrap);
        }
      }

      if (sharedQuest && MINI_QUIZZES.some((q) => q.id === sharedQuest)) {
        const quizSection = document.getElementById('quizzes');
        if (quizSection) quizSection.scrollIntoView({ behavior: 'auto', block: 'start' });
        window.setTimeout(() => openMiniQuiz(sharedQuest), 150);
      }
    } catch (_) {}

    loadConfig();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
