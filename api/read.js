import { checkAccess, fail, respond } from '../lib/gemini.js';

const MAX_IMAGES = 4;
const MAX_IMAGE_CHARS = 300_000;

const prompt = (count) => `Above are ${count} separate images, labelled Geulja 1 to Geulja ${count}. Each shows ONE handwritten Korean character: a Hangul syllable block, or a single Hangul letter. A beginner drew them with a stylus and wants to check what they actually wrote.

Judge each image entirely on its own. Do not use the other images as context, and do not try to make the characters form a word.

Read the strokes literally. Do not swap in a more common character: if the strokes show a rare or meaningless syllable, report that syllable.

Return "geulja" with exactly ${count} entries, one per image, in the same order. Each entry has "candidates", a list of single characters, most likely first: your best reading, then up to 3 other characters the strokes could plausibly be. If that image is not Hangul, return an empty list for it.`;

const ENTRY = {
  type: 'object',
  properties: { candidates: { type: 'array', maxItems: 4, items: { type: 'string' } } },
  required: ['candidates'],
};

const schema = (count) => ({
  type: 'object',
  properties: { geulja: { type: 'array', minItems: count, maxItems: count, items: ENTRY } },
  required: ['geulja'],
});

// Keeps up to 4 different candidates that really are a single geulja.
export function cleanCandidates(candidates) {
  const chars = (candidates ?? []).map((char) => String(char).trim().normalize('NFC'));
  return [...new Set(chars)].filter((char) => /^[가-힣ㄱ-ㅣ]$/u.test(char)).slice(0, 4);
}

export async function POST(request) {
  const denied = checkAccess(request);
  if (denied) return denied;

  const images = (await request.json().catch(() => null))?.images;
  const valid = Array.isArray(images) && images.length >= 1 && images.length <= MAX_IMAGES && images.every(
    (image) => typeof image === 'string' && image.length <= MAX_IMAGE_CHARS && /^[A-Za-z0-9+/]+=*$/.test(image),
  );
  if (!valid) return fail(400, 'That drawing could not be sent.');

  const parts = images.flatMap((image, i) => [
    { text: `Geulja ${i + 1}:` },
    { inline_data: { mime_type: 'image/png', data: image } },
  ]);
  return respond([...parts, { text: prompt(images.length) }], schema(images.length), (data) => {
    // With a different count there is no telling which answer belongs to which drawing.
    if (data.geulja?.length !== images.length) throw new Error('wrong number of geulja');
    return { geulja: data.geulja.map((entry) => ({ candidates: cleanCandidates(entry.candidates) })) };
  });
}
