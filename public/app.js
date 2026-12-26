import { romanize, spell } from './hangul.js';

const $ = (id) => document.getElementById(id);
const pad = $('pad');
const ctx = pad.getContext('2d');
const PASSCODE_KEY = 'geuljanator-passcode';

// ---------- API ----------

class ApiError extends Error {}

async function post(path, body, signal) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-passcode': encodeURIComponent(localStorage.getItem(PASSCODE_KEY) ?? ''),
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('No connection. Try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    localStorage.removeItem(PASSCODE_KEY);
    showGate('Wrong passcode. Try again');
  }
  if (!response.ok) throw new ApiError(data.error ?? 'Something went wrong. Try again.');
  return data;
}

// ---------- Drawing ----------

// Points are measured in pad heights from the pad's top centre, so strokes keep their shape
// when the pad changes size.
let strokes = [];
let current = null;
let penSeen = false;

function drawStrokes(target, points, width) {
  target.lineWidth = width;
  target.lineCap = target.lineJoin = 'round';
  target.strokeStyle = target.fillStyle = '#17211d';
  for (const stroke of points) {
    target.beginPath();
    if (stroke.length === 1) {
      target.arc(stroke[0][0], stroke[0][1], width / 2, 0, Math.PI * 2);
      target.fill();
      continue;
    }
    stroke.forEach(([x, y], i) => (i ? target.lineTo(x, y) : target.moveTo(x, y)));
    target.stroke();
  }
}

function renderPad() {
  const { width, height } = pad;
  ctx.clearRect(0, 0, width, height);
  drawStrokes(ctx, strokes.map((s) => s.map(([x, y]) => [width / 2 + x * height, y * height])), height * 0.022);
  $('undo').disabled = $('clear').disabled = $('read').disabled = strokes.length === 0;
}

function addPoints(event) {
  const box = pad.getBoundingClientRect();
  const events = event.getCoalescedEvents?.() ?? [];
  for (const e of events.length ? events : [event]) {
    current.points.push([
      (e.clientX - box.left - box.width / 2) / box.height,
      (e.clientY - box.top) / box.height,
    ]);
  }
}

pad.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (event.pointerType === 'pen') {
    penSeen = true;
    // A palm may have landed just before the pen: drop the mark it was making.
    if (current && current.type !== 'pen') {
      strokes = strokes.filter((s) => s !== current.points);
      current = null;
    }
  }
  // Once a pen has been used, touches are treated as a resting palm.
  if (current || (penSeen && event.pointerType === 'touch')) return;
  event.preventDefault();
  pad.setPointerCapture(event.pointerId);
  current = { id: event.pointerId, type: event.pointerType, points: [] };
  strokes.push(current.points);
  addPoints(event);
  $('status').textContent = '';
  renderPad();
});

pad.addEventListener('pointermove', (event) => {
  if (event.pointerId !== current?.id) return;
  addPoints(event);
  renderPad();
});

for (const type of ['pointerup', 'pointercancel']) {
  pad.addEventListener(type, (event) => {
    if (event.pointerId === current?.id) current = null;
  });
}
pad.addEventListener('contextmenu', (event) => event.preventDefault());

function setStrokes(next) {
  strokes = next;
  current = null;
  renderPad();
}
$('undo').addEventListener('click', () => setStrokes(strokes.slice(0, -1)));
$('clear').addEventListener('click', () => setStrokes([]));

// Centres the drawing on a white square so size and position on the pad don't matter.
function toImage() {
  const size = 448;
  const margin = 56;
  const xs = strokes.flat().map((p) => p[0]);
  const ys = strokes.flat().map((p) => p[1]);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const scale = (size - margin * 2) / Math.max(right - left, bottom - top, 0.1);
  const place = ([x, y]) => [
    size / 2 + (x - (left + right) / 2) * scale,
    size / 2 + (y - (top + bottom) / 2) * scale,
  ];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const target = canvas.getContext('2d');
  target.fillStyle = '#fff';
  target.fillRect(0, 0, size, size);
  drawStrokes(target, strokes.map((s) => s.map(place)), 12);
  return canvas.toDataURL('image/png').split(',')[1];
}

// ---------- Sentence ----------

// Each item is a geulja { candidates, choice }, or one still being read { pending: true }.
let items = [];
let translateRequest = null;

const charOf = (item) => item.candidates[item.choice].char;

function renderSentence() {
  $('sentence').replaceChildren(...items.map((item) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'geulja';
    const char = document.createElement('b');
    const sound = document.createElement('span');
    char.textContent = item.pending ? '…' : charOf(item);
    sound.textContent = item.pending ? '' : romanize(charOf(item));
    tile.append(char, sound);
    tile.addEventListener('click', () => remove(item));
    return tile;
  }), $('backspace'));
  $('empty').hidden = items.length > 0;
  $('new').hidden = $('backspace').hidden = items.length === 0;
  renderTranslateButton();
  renderDetail();
}

function renderTranslateButton() {
  $('translate').disabled = !items.length || items.some((item) => item.pending) || translateRequest !== null;
}

// Shows the letters, meaning and lookalikes of the last geulja that has been read.
function renderDetail() {
  const item = items.findLast((i) => i.candidates);
  $('detail').hidden = !item;
  if (!item) return;
  const { char, meanings, note, examples } = item.candidates[item.choice];
  $('spelling').textContent = `${char} = ${spell(char).join(' + ')}`;
  $('meaning').textContent = meanings.join(', ') || note || 'Not a word by itself.';
  $('examples').replaceChildren(...examples.map(({ word, meaning }) => {
    const line = document.createElement('li');
    line.textContent = `${word}: ${meaning}`;
    return line;
  }));
  $('choices').replaceChildren(...item.candidates.flatMap((other, i) => {
    if (i === item.choice) return [];
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = other.char;
    button.addEventListener('click', () => {
      item.choice = i;
      sentenceChanged();
    });
    return [button];
  }));
  $('others').hidden = item.candidates.length < 2;
}

// A translation of the old sentence no longer applies, so it goes away.
function sentenceChanged() {
  translateRequest?.abort();
  translateRequest = null;
  $('translation').textContent = '';
  renderSentence();
}

function remove(item) {
  items = items.filter((i) => i !== item);
  sentenceChanged();
}

$('backspace').addEventListener('click', () => remove(items.at(-1)));
$('new').addEventListener('click', () => {
  items = [];
  sentenceChanged();
});

// The pad empties straight away so the next geulja can be written while this one is read.
$('read').addEventListener('click', async () => {
  const item = { pending: true };
  const drawing = strokes;
  const image = toImage();
  setStrokes([]);
  $('status').textContent = '';
  items.push(item);
  sentenceChanged();
  $('backspace').scrollIntoView({ block: 'nearest' });
  try {
    const { candidates } = await post('/api/read', { image });
    if (!candidates.length) throw new ApiError("That didn't look like a geulja. Try writing it again.");
    if (!items.includes(item)) return;
    delete item.pending;
    Object.assign(item, { candidates, choice: 0 });
    sentenceChanged();
  } catch (error) {
    if (!items.includes(item)) return;
    remove(item);
    if (!strokes.length) setStrokes(drawing);
    $('status').textContent = error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
  }
});

// ---------- Translation ----------

$('translate').addEventListener('click', async () => {
  const request = translateRequest = new AbortController();
  $('status').textContent = '';
  $('translation').textContent = '…';
  renderTranslateButton();
  let result = '';
  try {
    const { translation } = await post('/api/translate', { text: items.map(charOf).join('') }, request.signal);
    result = translation || 'No meaning found.';
  } catch (error) {
    if (request === translateRequest) $('status').textContent = error.message;
  }
  if (request !== translateRequest) return;
  translateRequest = null;
  $('translation').textContent = result;
  renderTranslateButton();
});

// ---------- Passcode ----------

function showGate(label = 'Passcode') {
  document.querySelector('label[for=passcode]').textContent = label;
  $('app').hidden = true;
  $('gate').hidden = false;
  $('passcode').focus();
}

function showApp() {
  $('gate').hidden = true;
  $('app').hidden = false;
}

$('gate').addEventListener('submit', (event) => {
  event.preventDefault();
  localStorage.setItem(PASSCODE_KEY, $('passcode').value);
  $('passcode').value = '';
  $('status').textContent = '';
  showApp();
});

new ResizeObserver(() => {
  if (!pad.clientWidth) return;
  pad.width = Math.round(pad.clientWidth * devicePixelRatio);
  pad.height = Math.round(pad.clientHeight * devicePixelRatio);
  renderPad();
}).observe(pad);

renderSentence();
localStorage.getItem(PASSCODE_KEY) ? showApp() : showGate();
