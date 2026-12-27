import { checkAccess, fail, respond } from '../lib/gemini.js';

const MAX_IMAGES = 4;
const MAX_IMAGE_CHARS = 300_000;

const prompt = (count) => `Above are ${count} separate images, labelled Geulja 1 to Geulja ${count}. Each shows ONE handwritten Korean character: a Hangul syllable block, or a single Hangul letter. A beginner drew them with a stylus and wants to check what they actually wrote.

Judge each image entirely on its own. Do not use the other images as context, and do not try to make the characters form a word.

Read the strokes literally. Do not swap in a more common character: if the strokes show a rare or meaningless syllable, report that syllable.

Return "geulja" with exactly ${count} entries, one per image, in the same order. Each entry is the single character you read, or an empty string if that image is not Hangul.`;

const schema = (count) => ({
  type: 'object',
  properties: { geulja: { type: 'array', minItems: count, maxItems: count, items: { type: 'string' } } },
  required: ['geulja'],
});

// Returns the geulja, or an empty string if the answer isn't exactly one.
export function cleanChar(answer) {
  const char = String(answer ?? '').trim().normalize('NFC');
  return /^[가-힣ㄱ-ㅣ]$/u.test(char) ? char : '';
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
    return { geulja: data.geulja.map(cleanChar) };
  });
}
