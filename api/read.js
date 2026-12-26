import { createHash, timingSafeEqual } from 'node:crypto';

// Fastest first. The second model has its own free quota, so it covers for the first when that is
// busy or used up. Each uses the lowest thinking level it supports, to keep the wait short.
const MODELS = [
  { name: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
  { name: 'gemini-3.8-flash', thinkingLevel: 'low' },
];
const MAX_IMAGE_CHARS = 1_000_000;

const PROMPT = `The image shows ONE handwritten Korean character: a Hangul syllable block, or a single Hangul letter. A beginner drew it with a stylus and wants to check what they actually wrote.

Read the strokes literally. Do not swap in a more common character: if the strokes show a rare or meaningless syllable, report that syllable.

Return "candidates", most likely first: your best reading, then up to 3 other characters the strokes could plausibly be. If the drawing is not Hangul, return an empty list.

For each candidate:
- "char": the single character.
- "meanings": short English meanings it has as a standalone Korean word, most common first, at most 4. Leave empty if it is not a word by itself.
- "note": if it is not a standalone word, one short English sentence on how it is used, such as as a particle, ending or Sino-Korean root. Otherwise an empty string.
- "examples": up to 2 common Korean words containing it, each with its English meaning. Leave empty if there are none.`;

const SCHEMA = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          char: { type: 'string' },
          meanings: { type: 'array', items: { type: 'string' } },
          note: { type: 'string' },
          examples: {
            type: 'array',
            items: {
              type: 'object',
              properties: { word: { type: 'string' }, meaning: { type: 'string' } },
              required: ['word', 'meaning'],
            },
          },
        },
        required: ['char', 'meanings', 'note', 'examples'],
      },
    },
  },
  required: ['candidates'],
};

const fail = (status, error) => Response.json({ error }, { status });
const hash = (text) => createHash('sha256').update(text).digest();

export function cleanCandidates(data) {
  const seen = new Set();
  const result = [];
  for (const item of data?.candidates ?? []) {
    const char = String(item?.char ?? '').trim().normalize('NFC');
    if (!/^[가-힣ㄱ-ㅣ]$/u.test(char) || seen.has(char)) continue;
    seen.add(char);
    result.push({
      char,
      meanings: (item.meanings ?? []).map(String).slice(0, 4),
      note: String(item.note ?? ''),
      examples: (item.examples ?? [])
        .map((e) => ({ word: String(e?.word ?? ''), meaning: String(e?.meaning ?? '') }))
        .slice(0, 2),
    });
  }
  return result.slice(0, 4);
}

async function askGemini({ name, thinkingLevel }, image) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{
          parts: [{ inline_data: { mime_type: 'image/png', data: image } }, { text: PROMPT }],
        }],
        generationConfig: {
          thinkingConfig: { thinkingLevel },
          responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: SCHEMA } },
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
  const parts = (await response.json()).candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  return cleanCandidates(JSON.parse(text));
}

export async function POST(request) {
  const { GEMINI_API_KEY, PASSCODE } = process.env;
  if (!GEMINI_API_KEY || !PASSCODE) {
    return fail(500, 'The site is missing its GEMINI_API_KEY or PASSCODE setting.');
  }
  // Header values cannot hold Hangul, so the page sends the passcode URL-encoded.
  const given = request.headers.get('x-passcode') ?? '';
  if (!timingSafeEqual(hash(given), hash(encodeURIComponent(PASSCODE)))) {
    return fail(401, 'Wrong passcode.');
  }

  const image = (await request.json().catch(() => null))?.image;
  if (typeof image !== 'string' || image.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/]+=*$/.test(image)) {
    return fail(400, 'That drawing could not be sent.');
  }

  let lastError;
  for (const model of MODELS) {
    const started = Date.now();
    try {
      const candidates = await askGemini(model, image);
      console.log(`${model.name} answered in ${Date.now() - started} ms`);
      return Response.json({ candidates });
    } catch (error) {
      console.error(`${model.name} failed after ${Date.now() - started} ms: ${error.message}`);
      lastError = error;
    }
  }
  if (lastError.status === 429) {
    return fail(429, 'The free Gemini limit is used up for now. Try again later.');
  }
  return fail(502, 'Gemini could not read the drawing. Try again.');
}
