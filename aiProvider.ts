/**
 * AI provider switch for the backend.
 *
 * server.ts talks to a Gemini-shaped client:  ai.models.generateContent({ contents, config: { responseSchema } })
 * and reads  response.text  (a JSON string)  and  response.usageMetadata.
 * This file returns that same shape whichever provider is configured, so the endpoints don't care.
 *
 *   AI_PROVIDER=cloudflare   (default)  Cloudflare Workers AI  -> CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN
 *   AI_PROVIDER=gemini                  Google Gemini           -> GEMINI_API_KEY
 */
import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

export type AiProviderName = 'cloudflare' | 'gemini';

export const AI_PROVIDER: AiProviderName =
  (process.env.AI_PROVIDER || 'cloudflare').toLowerCase() === 'gemini' ? 'gemini' : 'cloudflare';

const CF_VISION_MODEL = process.env.CF_VISION_MODEL || '@cf/meta/llama-3.2-11b-vision-instruct';
const CF_TEXT_MODEL = process.env.CF_TEXT_MODEL || '@cf/meta/llama-3.1-8b-instruct-fp8';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';

/** Errors that are the user's/server-config's fault, not a crash. server.ts shows the message as-is. */
export class AiConfigError extends Error {}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Gemini schema (Type.OBJECT = 'OBJECT', ...) -> standard JSON Schema (lower-case types). */
export function toJsonSchema(schema: any): any {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: any = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') out.type = v.toLowerCase();
    else if (k === 'properties' && v && typeof v === 'object') {
      out.properties = Object.fromEntries(Object.entries(v as any).map(([pk, pv]) => [pk, toJsonSchema(pv)]));
    } else if (k === 'items') out.items = toJsonSchema(v);
    else out[k] = v;
  }
  return out;
}

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter around it). */
export function extractJson(raw: unknown): any {
  if (raw && typeof raw === 'object') return raw;
  const text = String(raw ?? '').trim();
  if (!text) throw new Error('The AI returned an empty answer. Please try again.');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new Error('The AI answer could not be read. Please try again with a clearer photo.');
  }
}

const isEmpty = (v: any) => v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v));

/** Merge per-image results: first non-empty value wins (front image first); lists are joined. */
export function mergeResults(results: any[]): any {
  const merged: any = {};
  for (const r of results) {
    for (const [k, v] of Object.entries(r || {})) {
      if (Array.isArray(v)) {
        const prev: any[] = Array.isArray(merged[k]) ? merged[k] : [];
        const seen = new Set(prev.map((x) => JSON.stringify(x?.key ?? x)));
        for (const item of v) {
          const id = JSON.stringify(item?.key ?? item);
          if (!seen.has(id)) {
            prev.push(item);
            seen.add(id);
          }
        }
        merged[k] = prev;
      } else if (isEmpty(merged[k]) && !isEmpty(v)) {
        merged[k] = v;
      } else if (k === 'notes' && typeof v === 'string' && v && merged[k] && !String(merged[k]).includes(v)) {
        merged[k] = `${merged[k]} ${v}`.trim();
      }
    }
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Cloudflare Workers AI
// ---------------------------------------------------------------------------

type Part = { text?: string; inlineData?: { mimeType: string; data: string } };

function cfCreds() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) {
    throw new AiConfigError('The AI service is not set up on the server (CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN missing).');
  }
  return { accountId, token };
}

function cfMessage(errors: any[] | undefined, status: number): string {
  const first = errors?.[0];
  const msg = first?.message ? String(first.message) : `Cloudflare AI request failed (HTTP ${status}).`;
  if (/agree|license|terms/i.test(msg)) {
    return 'The vision model needs a one-time licence acceptance on your Cloudflare account. See the "Cloudflare AI" section of PUBLISHING.md.';
  }
  if (status === 429 || /limit|quota|neurons/i.test(msg)) {
    return 'The free daily AI allowance is used up. It resets at 00:00 UTC. Please try again later.';
  }
  return msg;
}

async function cfRun(model: string, body: any): Promise<{ response: any; usage: any }> {
  const { accountId, token } = cfCreds();
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json?.success === false) {
    const err: any = new Error(cfMessage(json?.errors, res.status));
    err.status = res.status;
    err.raw = json?.errors;
    throw err;
  }
  return { response: json?.result?.response ?? json?.result, usage: json?.result?.usage };
}

/** Digital PDFs: Cloudflare's markdown converter pulls out the text so a text model can read it. */
async function cfPdfToText(base64: string): Promise<string> {
  const { accountId, token } = cfCreds();
  const form = new FormData();
  form.append('files', new Blob([Buffer.from(base64, 'base64')], { type: 'application/pdf' }), 'document.pdf');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/tomarkdown`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json: any = await res.json().catch(() => ({}));
  const data = json?.result?.[0]?.data;
  if (!res.ok || json?.success === false || typeof data !== 'string' || data.trim().length < 20) {
    throw new AiConfigError(
      'This PDF could not be read (it may be a scanned PDF). Please upload a clear photo or screenshot of it instead.'
    );
  }
  return data.slice(0, 12000);
}

async function cloudflareGenerate(args: any) {
  const schema = toJsonSchema(args?.config?.responseSchema);
  const rawParts: Part[] =
    typeof args.contents === 'string' ? [{ text: args.contents }] : args.contents?.parts || args.contents || [];

  const instruction = rawParts.filter((p) => p.text).map((p) => p.text).join('\n\n');
  const images = rawParts.filter((p) => p.inlineData && p.inlineData.mimeType.startsWith('image/'));
  const pdfs = rawParts.filter((p) => p.inlineData && p.inlineData.mimeType === 'application/pdf');

  let pdfText = '';
  for (const pdf of pdfs) pdfText += (await cfPdfToText(pdf.inlineData!.data)) + '\n\n';

  const schemaHint = schema ? `\n\nReply with ONLY one JSON object that follows this JSON Schema (no other text):\n${JSON.stringify(schema)}` : '';
  const textPrompt = `${instruction}${pdfText ? `\n\nDocument text:\n${pdfText}` : ''}${schemaHint}`;

  const usage = { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 };
  const addUsage = (u: any) => {
    if (!u) return;
    usage.promptTokenCount += u.prompt_tokens || 0;
    usage.candidatesTokenCount += u.completion_tokens || 0;
    usage.totalTokenCount += u.total_tokens || (u.prompt_tokens || 0) + (u.completion_tokens || 0);
  };

  const call = async (model: string, content: any) => {
    const base: any = { messages: [{ role: 'user', content }], max_tokens: 1500, temperature: 0.1 };
    try {
      return await cfRun(model, schema ? { ...base, response_format: { type: 'json_schema', json_schema: schema } } : base);
    } catch (e: any) {
      // Some models reject response_format; the prompt already carries the schema, so retry without it.
      if (schema && e?.status && e.status >= 400 && e.status < 500 && e.status !== 429 && !/agree|licen/i.test(e.message)) {
        return await cfRun(model, base);
      }
      throw e;
    }
  };

  // Text only (nutrition, calories)
  if (images.length === 0) {
    const { response, usage: u } = await call(CF_TEXT_MODEL, textPrompt);
    addUsage(u);
    return { text: JSON.stringify(extractJson(response)), usageMetadata: usage };
  }

  // Vision: this model takes one image per request, so run each image and merge (front image wins).
  const results: any[] = [];
  for (const img of images.slice(0, 2)) {
    const dataUrl = `data:${img.inlineData!.mimeType};base64,${img.inlineData!.data}`;
    const { response, usage: u } = await call(CF_VISION_MODEL, [
      { type: 'text', text: textPrompt },
      { type: 'image_url', image_url: { url: dataUrl } },
    ]);
    addUsage(u);
    results.push(extractJson(response));
  }
  return { text: JSON.stringify(results.length > 1 ? mergeResults(results) : results[0]), usageMetadata: usage };
}

// ---------------------------------------------------------------------------
// public: same call shape as the Gemini SDK
// ---------------------------------------------------------------------------

export function getAiClient(): any {
  if (AI_PROVIDER === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new AiConfigError('GEMINI_API_KEY environment variable is not set');
    const g = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
    return {
      models: {
        generateContent: (args: any) => g.models.generateContent({ ...args, model: args.model || GEMINI_MODEL }),
      },
    };
  }
  cfCreds(); // fail early with a clear message
  return { models: { generateContent: cloudflareGenerate } };
}
