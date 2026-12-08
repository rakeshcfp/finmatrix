/**
 * Finmatrix — Morning Assistant & Daily Growth Dashboard Data Builder
 * Scans live workspace assets (calculators, articles, downloads, CSV keywords)
 * and injects a fresh JSON snapshot into morning-dashboard.html + config/morning-dashboard-data.json.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function splitCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && (i === 0 || line[i - 1] !== '\\')) {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.replace(/^"|"$/g, '').trim());
      current = '';
    } else {
      current += charAtSafe(line, i);
    }
  }
  result.push(current.replace(/^"|"$/g, '').trim());
  return result;
}

function charAtSafe(str, i) {
  return str[i];
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (e) {
    console.warn(`Warning: Failed parsing ${filePath}:`, e.message);
  }
  return fallback;
}

function collectHtmlFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.html') && d.name !== 'index.html')
    .map((d) => d.name)
    .sort();
}

function collectKeywordsFromCsvs(dataDir, existingSlugs) {
  if (!fs.existsSync(dataDir)) return { totalKeywords: 0, topQueue: [], csvFiles: [] };

  const files = fs
    .readdirSync(dataDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.csv'))
    .map((d) => d.name);

  const seen = new Set();
  const candidates = [];
  let totalKeywords = 0;

  for (const file of files) {
    const raw = fs.readFileSync(path.join(dataDir, file), 'utf8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) continue;

    const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idxKw = headers.findIndex((h) => h === 'keyword');
    if (idxKw === -1) continue;

    const idxKd = headers.findIndex((h) => ['kd', 'keyword difficulty', 'difficulty', 'kd %'].includes(h));
    const idxVol = headers.findIndex((h) => ['volume', 'search volume'].includes(h));
    const idxIntent = headers.findIndex((h) => ['intent', 'search intent'].includes(h));
    const idxTopic = headers.findIndex((h) => ['topic', 'topic group', 'topic group (derived)', 'category', 'cluster'].includes(h));

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const kw = (cols[idxKw] || '').trim();
      if (!kw) continue;
      totalKeywords++;

      const keyNorm = kw.toLowerCase();
      if (seen.has(keyNorm)) continue;
      seen.add(keyNorm);

      const slug = keyNorm.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const alreadyPublished = existingSlugs.has(slug) || existingSlugs.has(`${slug}.html`);

      const kd = idxKd !== -1 ? parseInt(cols[idxKd] || '0', 10) : 0;
      const volume = idxVol !== -1 ? parseInt(cols[idxVol] || '0', 10) : 0;
      const intent = idxIntent !== -1 ? (cols[idxIntent] || 'Informational').trim() : 'Informational';
      const topic = idxTopic !== -1 ? (cols[idxTopic] || 'Personal Finance').trim() : 'Personal Finance';
      const isCompetitorBrand = /\b(myusfinance|nerdwallet|bankrate|smartasset|calculatorskit|investopedia|dave ramsey)\b/i.test(kw);

      if (!alreadyPublished && !isCompetitorBrand && Number.isFinite(kd) && Number.isFinite(volume) && volume > 0) {
        candidates.push({
          keyword: kw,
          kd: Number.isNaN(kd) ? 0 : kd,
          volume,
          intent: intent || 'Informational',
          topic: topic || 'Personal Finance',
          source: file
        });
      }
    }
  }

  candidates.sort((a, b) => a.kd - b.kd || b.volume - a.volume);
  return {
    totalKeywords,
    uniqueKeywords: seen.size,
    csvFiles: files,
    topQueue: candidates.slice(0, 18)
  };
}

function buildDashboardData() {
  const calculatorsConfig = readJsonSafe(path.join(ROOT_DIR, 'config', 'calculators.json'), []);
  const leadMagnetsConfig = readJsonSafe(path.join(ROOT_DIR, 'config', 'lead-magnets.json'), {});
  const calcFiles = collectHtmlFiles(path.join(ROOT_DIR, 'calculators'));
  const articleFiles = collectHtmlFiles(path.join(ROOT_DIR, 'articles'));
  const downloadEntries = fs.existsSync(path.join(ROOT_DIR, 'downloads'))
    ? fs.readdirSync(path.join(ROOT_DIR, 'downloads')).filter((f) => f !== 'index.html')
    : [];

  const existingSlugs = new Set([
    ...articleFiles.map((f) => f.replace(/\.html$/i, '')),
    ...calcFiles.map((f) => f.replace(/\.html$/i, ''))
  ]);

  const kwStats = collectKeywordsFromCsvs(path.join(ROOT_DIR, 'data'), existingSlugs);

  const articlesList = articleFiles.map((file) => {
    const full = path.join(ROOT_DIR, 'articles', file);
    const html = fs.readFileSync(full, 'utf8');
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const rawTitle = titleMatch ? titleMatch[1].replace(/\s*\|\s*Finmatrix.*$/i, '').trim() : file.replace(/\.html$/, '').replace(/-/g, ' ');
    return {
      slug: file,
      title: rawTitle,
      url: `/articles/${file}`,
      isRedirect: /http-equiv="refresh"/i.test(html)
    };
  }).filter((a) => !a.isRedirect);

  const payload = {
    generatedAt: new Date().toISOString(),
    metrics: {
      calculatorsCount: calcFiles.length,
      articlesCount: articlesList.length,
      toolkitsCount: Object.keys(leadMagnetsConfig).length,
      downloadFilesCount: downloadEntries.length,
      totalCsvRows: kwStats.totalKeywords,
      uniqueKeywords: kwStats.uniqueKeywords,
      csvFilesCount: kwStats.csvFiles.length
    },
    calculators: calculatorsConfig.map((c) => ({
      id: c.id,
      name: c.shortName || c.name,
      category: c.category,
      badge: c.badge || '',
      url: c.url
    })),
    articles: articlesList,
    toolkits: Object.values(leadMagnetsConfig).map((t) => ({
      id: t.id,
      title: t.title,
      badge: t.badge,
      category: t.category,
      pdfUrl: t.pdfDownloadUrl,
      excelUrl: t.excelDownloadUrl
    })),
    keywordQueue: kwStats.topQueue
  };

  const outJsonPath = path.join(ROOT_DIR, 'config', 'morning-dashboard-data.json');
  fs.writeFileSync(outJsonPath, JSON.stringify(payload, null, 2), 'utf8');

  const htmlPath = path.join(ROOT_DIR, 'morning-dashboard.html');
  if (fs.existsSync(htmlPath)) {
    let html = fs.readFileSync(htmlPath, 'utf8');
    const markerRe = /(<script type="application\/json" id="finmatrix-live-data">)[\s\S]*?(<\/script>)/;
    if (markerRe.test(html)) {
      const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
      html = html.replace(markerRe, (_, open, close) => `${open}\n${safeJson}\n${close}`);
      fs.writeFileSync(htmlPath, html, 'utf8');
    }
  }

  console.log(
    `✅ Morning Dashboard synced: ${payload.metrics.calculatorsCount} calculators, ${payload.metrics.articlesCount} articles, ${payload.metrics.toolkitsCount} toolkits, ${payload.metrics.uniqueKeywords} unique keywords.`
  );
  return payload;
}

buildDashboardData();
