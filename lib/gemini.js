import { createHash, timingSafeEqual } from 'node:crypto';

// Fastest first. The second model has its own free quota, so it covers for the first when that is
// busy or used up. Each uses the lowest thinking level it supports, to keep the wait short.
const MODELS = [
  { name: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
  { name: 'gemini-3.8-flash', thinkingLevel: 'low' },
];

export const fail = (status, error) => Response.json({ error }, { status });
const hash = (text) => createHash('sha256').update(text).digest();

// Returns an error response if the request may not use the API, otherwise null.
export function checkAccess(request) {
  const { GEMINI_API_KEY, PASSCODE } = process.env;
  if (!GEMINI_API_KEY || !PASSCODE) {
    return fail(500, 'The site is missing its GEMINI_API_KEY or PASSCODE setting.');
  }
  // Header values cannot hold Hangul, so the page sends the passcode URL-encoded.
  const given = request.headers.get('x-passcode') ?? '';
  if (!timingSafeEqual(hash(given), hash(encodeURIComponent(PASSCODE)))) {
    return fail(401, 'Wrong passcode.');
  }
  return null;
}

async function ask({ name, thinkingLevel }, parts, schema) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          thinkingConfig: { thinkingLevel },
          responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } },
        },
      }),
      signal: AbortSignal.timeout(18_000),
    },
  );
  if (!response.ok) {
    const error = new Error(`${response.status} ${(await response.text()).slice(0, 500)}`);
    error.status = response.status;
    throw error;
  }
  const answer = (await response.json()).candidates?.[0]?.content?.parts ?? [];
  return JSON.parse(answer.filter((p) => !p.thought).map((p) => p.text ?? '').join(''));
}

// Asks each model in turn and responds with what `toResult` makes of the first good answer.
export async function respond(parts, schema, toResult) {
  let lastError;
  for (const model of MODELS) {
    const started = Date.now();
    try {
      const result = toResult(await ask(model, parts, schema));
      console.log(`${model.name} answered in ${Date.now() - started} ms`);
      return Response.json(result);
    } catch (error) {
      console.error(`${model.name} failed after ${Date.now() - started} ms: ${error.message}`);
      lastError = error;
    }
  }
  if (lastError.status === 429) {
    return fail(429, 'The free Gemini limit is used up for now. Try again later.');
  }
  return fail(502, 'Gemini did not answer. Try again.');
}
