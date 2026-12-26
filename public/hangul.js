const INITIALS = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
const VOWELS = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
const FINALS = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];

// Revised Romanization, in the same order as the lists above.
const INITIAL_SOUNDS = 'g kk n d tt r m b pp s ss - j jj ch k t p h'.split(' ');
const VOWEL_SOUNDS = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' ');
const FINAL_SOUNDS = '- k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ');

function split(char) {
  const index = char.codePointAt(0) - 0xac00;
  if (index < 0 || index >= 11172) return null;
  return [Math.floor(index / 588), Math.floor((index % 588) / 28), index % 28];
}

// Splits a Hangul block into its letters: 한 -> [ㅎ, ㅏ, ㄴ]. A lone letter is returned as is.
export function spell(char) {
  const parts = split(char);
  if (!parts) return [char];
  return [INITIALS[parts[0]], VOWELS[parts[1]], FINALS[parts[2]]].filter(Boolean);
}

// Romanizes one geulja on its own: 한 -> han. Sound changes between neighbours are not applied.
export function romanize(char) {
  const parts = split(char);
  if (parts) {
    return (INITIAL_SOUNDS[parts[0]] + VOWEL_SOUNDS[parts[1]] + FINAL_SOUNDS[parts[2]]).replaceAll('-', '');
  }
  if (char === 'ㅇ') return 'ng';
  if (VOWELS.includes(char)) return VOWEL_SOUNDS[VOWELS.indexOf(char)];
  if (INITIALS.includes(char)) return INITIAL_SOUNDS[INITIALS.indexOf(char)];
  return FINAL_SOUNDS[FINALS.indexOf(char)] ?? '';
}
