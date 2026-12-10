// Calls Cloudflare Workers AI through the Worker's AI binding (no API token needed at runtime).
import { AiConfigError, aiErrorMessage, base64ToBytes, extractJson, mergeResults, type Part } from './lib';

export interface Env {
  AI: any; // Workers AI binding (see wrangler.toml)
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  CF_VISION_MODEL?: string;
  CF_TEXT_MODEL?: string;
}

/**
 * Models are tried in this order. Cloudflare retires models from time to time (llama-3.1-8b-instruct-fp8 was retired on 2026-11-20),
 * so when one answers "deprecated / not found" the next one is used, and a retired one is not asked again until the worker restarts.
 * CF_TEXT_MODEL / CF_VISION_MODEL (worker variables) are tried first when set.
 */
const TEXT_MODELS = [
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-3.2-3b-instruct',
];
const VISION_MODELS = [
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-3.2-11b-vision-instruct',
];
const RETIRED = /deprecat|no longer (available|supported)|model (was )?not found|unknown model|no such model|\b5028\b|\b5007\b/i;
const retired = new Set<string>();

type Usage = { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number };

/** Digital PDFs: Cloudflare's markdown converter pulls out the text so a text model can read it. */
async function pdfToText(env: Env, base64: string): Promise<string> {
  const unreadable = new AiConfigError(
    'This PDF could not be read (it may be a scanned PDF). Please upload a clear photo or screenshot of it instead.'
  );
  if (typeof env.AI?.toMarkdown !== 'function') throw unreadable;
  let data: unknown;
  try {
    const out = await env.AI.toMarkdown([
      { name: 'document.pdf', blob: new Blob([base64ToBytes(base64) as any], { type: 'application/pdf' }) },
    ]);
    data = out?.[0]?.data;
  } catch {
    throw unreadable;
  }
  if (typeof data !== 'string' || data.trim().length < 20) throw unreadable;
  return data.slice(0, 12000);
}

/** The model's answer: `response` (string or already-parsed object), or the reply itself when it is a string. */
const rawOf = (out: any) => {
  const r = out?.response ?? out?.choices?.[0]?.message?.content ?? out?.result?.response; // newer models answer in the OpenAI style
  if (r !== undefined && r !== null && r !== '') return r;
  return typeof out === 'string' ? out : undefined;
};

async function runOne(env: Env, model: string, content: any, schema: any) {
  const base: any = { messages: [{ role: 'user', content }], max_tokens: 3000, temperature: 0.1 };
  try {
    return await env.AI.run(model, schema ? { ...base, response_format: { type: 'json_schema', json_schema: schema } } : base);
  } catch (e: any) {
    const msg = String(e?.message || e);
    if (RETIRED.test(msg)) throw new AiConfigError(msg); // a retired model: no point retrying it, run() moves on to the next one
    // Licence and quota problems will not be fixed by a retry. Anything else: some models reject
    // response_format, and the prompt already carries the schema, so try once without it.
    if (schema && !/agree|licen[cs]e|terms|limit|quota|neurons|capacity/i.test(msg)) {
      try {
        return await env.AI.run(model, base);
      } catch (e2: any) {
        throw new AiConfigError(aiErrorMessage(e2));
      }
    }
    throw new AiConfigError(aiErrorMessage(e));
  }
}

/** Tries the models in order; a retired one is skipped (and remembered), any other error is reported as before. */
async function run(env: Env, models: string[], content: any, schema: any) {
  let last: any = null;
  for (const model of models) {
    if (retired.has(model)) continue;
    try {
      const out = await runOne(env, model, content, schema);
      const raw = rawOf(out);
      if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
        // A model that answers with nothing (e.g. it used all its tokens thinking): ask the next one.
        retired.add(model); // skip it for now (until the worker restarts)
        last = new AiConfigError('The AI returned an empty answer. Please try again.');
        continue;
      }
      return out;
    } catch (e: any) {
      if (RETIRED.test(String(e?.message || e))) { retired.add(model); last = e; continue; }
      throw e;
    }
  }
  if (last) throw last;
  retired.clear(); // everything was marked retired (a temporary glitch?): start over next time
  throw new AiConfigError('No AI model is available right now. Please try again later.');
}

/** Runs one task and returns { data, usage } where data is the parsed JSON object. */
export async function generate(env: Env, parts: Part[], schema: any): Promise<{ data: any; usage: Usage }> {
  const instruction = parts.filter((p) => p.text).map((p) => p.text).join('\n\n');
  const images = parts.filter((p) => p.inlineData && p.inlineData.mimeType.startsWith('image/'));
  const pdfs = parts.filter((p) => p.inlineData && p.inlineData.mimeType === 'application/pdf');

  let pdfText = '';
  for (const pdf of pdfs) pdfText += (await pdfToText(env, pdf.inlineData!.data)) + '\n\n';

  const schemaHint = schema
    ? `\n\nReply with ONLY one JSON object that follows this JSON Schema (no other text):\n${JSON.stringify(schema)}`
    : '';
  const textPrompt = `${instruction}${pdfText ? `\n\nDocument text:\n${pdfText}` : ''}${schemaHint}`;

  const usage: Usage = { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 };
  const addUsage = (u: any) => {
    if (!u) return;
    usage.promptTokenCount += u.prompt_tokens || 0;
    usage.candidatesTokenCount += u.completion_tokens || 0;
    usage.totalTokenCount += u.total_tokens || (u.prompt_tokens || 0) + (u.completion_tokens || 0);
  };

  // Text only (nutrition, calories)
  if (images.length === 0) {
    const out = await run(env, env.CF_TEXT_MODEL ? [env.CF_TEXT_MODEL, ...TEXT_MODELS] : TEXT_MODELS, textPrompt, schema);
    addUsage(out?.usage);
    return { data: extractJson(rawOf(out)), usage };
  }

  // Vision: this model takes one image per request, so run each image and merge (front image wins).
  const results: any[] = [];
  for (const img of images.slice(0, 2)) {
    const dataUrl = `data:${img.inlineData!.mimeType};base64,${img.inlineData!.data}`;
    const out = await run(
      env,
      env.CF_VISION_MODEL ? [env.CF_VISION_MODEL, ...VISION_MODELS] : VISION_MODELS,
      [
        { type: 'text', text: textPrompt },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
      schema
    );
    addUsage(out?.usage);
    results.push(extractJson(rawOf(out)));
  }
  return { data: results.length > 1 ? mergeResults(results) : results[0], usage };
}
