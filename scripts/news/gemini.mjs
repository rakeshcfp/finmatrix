/**
 * Finmatrix News Intelligence — Gemini REST API Client (Zero npm deps)
 * Reads the AES-256-GCM encrypted GEMINI_API_KEY from SQLite at runtime, enforces
 * minimum request pacing, supports structured JSON schema output, and falls back
 * gracefully across current Gemini 3 models on transient 429/503 errors.
 */

import { getDecryptedCredential } from './db.mjs';

const DEFAULT_PRIMARY_MODEL = 'gemini-flash-lite-latest';
const DEFAULT_FALLBACK_MODEL = 'gemini-3-flash-preview';

let lastGeminiCallAt = 0;
const MIN_PACING_MS = 350;

export function resolveGeminiApiKey(db, siteId = 0, keyPath) {
  // Check site-specific override first if configured, then global key (siteId = 0)
  if (siteId && Number(siteId) > 0) {
    const scoped = getDecryptedCredential(db, { siteId: Number(siteId), provider: 'gemini_api_key', keyPath });
    if (scoped) return scoped;
  }
  const globalKey = getDecryptedCredential(db, { siteId: 0, provider: 'gemini_api_key', keyPath });
  if (globalKey) return globalKey;

  const err = new Error('GEMINI_API_KEY is not configured in Settings & Vault. Save your API key there first.');
  err.code = 'MISSING_GEMINI_KEY';
  err.statusCode = 400;
  throw err;
}

async function paceRequests() {
  const now = Date.now();
  const wait = lastGeminiCallAt + MIN_PACING_MS - now;
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastGeminiCallAt = Date.now();
}

export async function callGeminiJson({
  db,
  siteId = 0,
  keyPath,
  systemInstruction,
  userPrompt,
  responseJsonSchema,
  temperature = 0.2,
  primaryModel = DEFAULT_PRIMARY_MODEL,
  fallbackModel = DEFAULT_FALLBACK_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30000
}) {
  const apiKey = resolveGeminiApiKey(db, siteId, keyPath);
  const modelsToTry = [primaryModel, fallbackModel].filter(Boolean);
  let lastErr = null;

  for (const model of modelsToTry) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      await paceRequests();
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const payload = {
          contents: [{ role: 'user', parts: [{ text: String(userPrompt) }] }],
          generationConfig: {
            temperature,
            responseMimeType: 'application/json'
          }
        };
        if (systemInstruction) {
          payload.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
        }
        if (responseJsonSchema) {
          payload.generationConfig.responseJsonSchema = responseJsonSchema;
        }

        const res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs)
        });

        const rawText = await res.text();
        if (!res.ok) {
          const transient = res.status === 429 || res.status === 503 || res.status === 500;
          lastErr = new Error(`Gemini HTTP ${res.status} (${model}): ${rawText.slice(0, 220)}`);
          lastErr.statusCode = res.status;
          if (res.status === 400 || res.status === 401 || res.status === 402 || res.status === 403) {
            throw lastErr; // Invalid key, billing/credits depleted, or malformed request: do not retry
          }
          if (transient && attempt === 1) {
            await new Promise((r) => setTimeout(r, 800));
            continue;
          }
          break; // try fallback model
        }

        const data = JSON.parse(rawText);
        const partText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!partText.trim()) {
          throw new Error(`Empty response text from Gemini (${model}).`);
        }

        const clean = partText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        return {
          modelUsed: model,
          parsed: JSON.parse(clean)
        };
      } catch (err) {
        lastErr = err;
        if (err.statusCode === 400 || err.statusCode === 401 || err.statusCode === 402 || err.statusCode === 403) {
          throw err;
        }
      }
    }
  }

  throw lastErr || new Error('Gemini request failed.');
}
