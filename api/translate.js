import { checkAccess, fail, respond } from '../lib/gemini.js';

const SCHEMA = {
  type: 'object',
  properties: { translation: { type: 'string' } },
  required: ['translation'],
};

const prompt = (text) => `Translate this Korean into natural English. A beginner wrote it one character at a time, so spaces may be missing and it may stop partway through a sentence. Translate only what is there: do not complete it, correct it or add notes. If it has no meaning, return an empty string.

Korean: ${text}`;

export async function POST(request) {
  const denied = checkAccess(request);
  if (denied) return denied;

  const text = (await request.json().catch(() => null))?.text;
  if (typeof text !== 'string' || !/^[가-힣ㄱ-ㅣ ]{1,500}$/u.test(text)) {
    return fail(400, 'That sentence could not be translated.');
  }
  return respond([{ text: prompt(text) }], SCHEMA, (data) => ({
    translation: String(data.translation ?? '').trim(),
  }));
}
