import { checkAccess, fail, respond } from '../lib/gemini.js';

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

export async function POST(request) {
  const denied = checkAccess(request);
  if (denied) return denied;

  const image = (await request.json().catch(() => null))?.image;
  if (typeof image !== 'string' || image.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/]+=*$/.test(image)) {
    return fail(400, 'That drawing could not be sent.');
  }
  return respond(
    [{ inline_data: { mime_type: 'image/png', data: image } }, { text: PROMPT }],
    SCHEMA,
    (data) => ({ candidates: cleanCandidates(data) }),
  );
}
