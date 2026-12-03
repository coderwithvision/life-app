// Calls Cloudflare Workers AI through the Worker's AI binding (no API token needed at runtime).
import { AiConfigError, aiErrorMessage, base64ToBytes, extractJson, mergeResults, type Part } from './lib';

export interface Env {
  AI: any; // Workers AI binding (see wrangler.toml)
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  CF_VISION_MODEL?: string;
  CF_TEXT_MODEL?: string;
}

const DEFAULT_VISION = '@cf/meta/llama-3.2-11b-vision-instruct';
const DEFAULT_TEXT = '@cf/meta/llama-3.1-8b-instruct-fp8';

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
const rawOf = (out: any) => out?.response ?? (typeof out === 'string' ? out : undefined);

async function run(env: Env, model: string, content: any, schema: any) {
  const base: any = { messages: [{ role: 'user', content }], max_tokens: 1500, temperature: 0.1 };
  try {
    return await env.AI.run(model, schema ? { ...base, response_format: { type: 'json_schema', json_schema: schema } } : base);
  } catch (e: any) {
    const msg = String(e?.message || e);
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
    const out = await run(env, env.CF_TEXT_MODEL || DEFAULT_TEXT, textPrompt, schema);
    addUsage(out?.usage);
    return { data: extractJson(rawOf(out)), usage };
  }

  // Vision: this model takes one image per request, so run each image and merge (front image wins).
  const results: any[] = [];
  for (const img of images.slice(0, 2)) {
    const dataUrl = `data:${img.inlineData!.mimeType};base64,${img.inlineData!.data}`;
    const out = await run(
      env,
      env.CF_VISION_MODEL || DEFAULT_VISION,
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
