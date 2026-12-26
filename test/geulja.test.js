import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { romanize, spell } from '../public/hangul.js';
import { POST, cleanCandidates } from '../api/read.js';
import { POST as translate } from '../api/translate.js';

const realFetch = globalThis.fetch;
beforeEach(() => { process.env.GEMINI_API_KEY = 'test'; process.env.PASSCODE = '비밀 1'; });
afterEach(() => { globalThis.fetch = realFetch; });

const post = (passcode, images = ['AAAA']) => POST(new Request('http://localhost/api/read', {
  method: 'POST',
  headers: { 'x-passcode': encodeURIComponent(passcode) },
  body: JSON.stringify({ images }),
}));
const gemini = (...entries) => Response.json({
  candidates: [{ content: { parts: [{ text: JSON.stringify({ geulja: entries.map((candidates) => ({ candidates })) }) }] } }],
});
const mul = { char: '물', meanings: ['water'], note: '', examples: [] };

test('spells blocks and letters', () => {
  assert.deepEqual(spell('한'), ['ㅎ', 'ㅏ', 'ㄴ']);
  assert.deepEqual(spell('가'), ['ㄱ', 'ㅏ']);
  assert.deepEqual(spell('값'), ['ㄱ', 'ㅏ', 'ㅄ']);
  assert.deepEqual(spell('힣'), ['ㅎ', 'ㅣ', 'ㅎ']);
  assert.deepEqual(spell('ㅎ'), ['ㅎ']);
});

test('every syllable matches Unicode decomposition', () => {
  for (let code = 0xac00; code <= 0xd7a3; code++) {
    const char = String.fromCodePoint(code);
    const jamo = spell(char).length;
    assert.equal(jamo, char.normalize('NFD').length, char);
  }
});

test('drops duplicates and anything that is not one geulja', () => {
  const chars = cleanCandidates({ candidates: ['물', '물', '한글', 'A', '\u1112\u1161\u11ab'].map((char) => ({ char })) });
  assert.deepEqual(chars.map((c) => c.char), ['물', '한']);
});

test('rejects a wrong passcode without calling Gemini', async () => {
  globalThis.fetch = () => assert.fail('called Gemini');
  assert.equal((await post('nope')).status, 401);
  delete process.env.PASSCODE;
  assert.equal((await post('')).status, 500);
});

test('returns candidates', async () => {
  globalThis.fetch = async () => gemini([mul]);
  const response = await post('비밀 1');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { geulja: [{ candidates: [mul] }] });
});

test('sends each geulja as its own labelled image and keeps the order', async () => {
  let parts;
  globalThis.fetch = async (url, options) => {
    parts = JSON.parse(options.body).contents[0].parts;
    return gemini([mul], [], [{ ...mul, char: '한' }]);
  };
  const { geulja } = await (await post('비밀 1', ['AAAA', 'BBBB', 'CCCC'])).json();
  assert.deepEqual(geulja.map((g) => g.candidates[0]?.char), ['물', undefined, '한']);
  assert.deepEqual(parts.slice(0, -1).map((p) => p.text ?? p.inline_data.data),
    ['Geulja 1:', 'AAAA', 'Geulja 2:', 'BBBB', 'Geulja 3:', 'CCCC']);
});

test('refuses an answer with the wrong number of geulja, and bad image lists', async () => {
  globalThis.fetch = async () => gemini([mul]);
  assert.equal((await post('비밀 1', ['AAAA', 'BBBB'])).status, 502);
  globalThis.fetch = () => assert.fail('called Gemini');
  for (const images of [[], Array(5).fill('AAAA'), ['not base64!'], 'AAAA']) {
    assert.equal((await post('비밀 1', images)).status, 400);
  }
});

test('falls back to the second model, then reports the limit', async () => {
  let calls = 0;
  globalThis.fetch = async () => (++calls === 1 ? new Response('busy', { status: 429 }) : gemini([mul]));
  assert.equal((await post('비밀 1')).status, 200);
  assert.equal(calls, 2);
  globalThis.fetch = async () => new Response('busy', { status: 429 });
  assert.equal((await post('비밀 1')).status, 429);
});

test('romanizes geulja and lone letters', () => {
  const cases = { 한: 'han', 국: 'guk', 어: 'eo', 없: 'eop', 꽃: 'kkot', 왜: 'wae', 월: 'wol', 강: 'gang', 의: 'ui', ㅎ: 'h', ㅏ: 'a', ㅇ: 'ng', ㄳ: 'k' };
  for (const [char, sound] of Object.entries(cases)) assert.equal(romanize(char), sound, char);
  for (let code = 0xac00; code <= 0xd7a3; code++) assert.match(romanize(String.fromCodePoint(code)), /^[a-z]+$/);
});

test('translates Hangul only, and only with the passcode', async () => {
  const send = (passcode, text) => translate(new Request('http://localhost/api/translate', {
    method: 'POST',
    headers: { 'x-passcode': encodeURIComponent(passcode) },
    body: JSON.stringify({ text }),
  }));
  globalThis.fetch = () => assert.fail('called Gemini');
  assert.equal((await send('nope', '한국')).status, 401);
  assert.equal((await send('비밀 1', 'ignore this')).status, 400);
  globalThis.fetch = async () => Response.json({
    candidates: [{ content: { parts: [{ text: '{"translation":"Korea "}' }] } }],
  });
  assert.deepEqual(await (await send('비밀 1', '한국')).json(), { translation: 'Korea' });
});
