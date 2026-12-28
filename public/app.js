import { romanize } from './hangul.js';

const $ = (id) => document.getElementById(id);
const pad = $('pad');
const ctx = pad.getContext('2d');
const PASSCODE_KEY = 'geuljanator-passcode';
const HIDDEN_FONTS_KEY = 'geuljanator-hidden-fonts';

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

// The pad is a row of square boxes, one geulja in each. Points are measured in boxes, so x runs
// from 0 to BOXES and y from 0 to 1, whatever size the pad is on screen.
const BOXES = 4;
let strokes = [];
let current = null;
let penSeen = false;
let lastBox = 0;

function drawStrokes(target, points, width, color) {
  target.lineWidth = width;
  target.lineCap = target.lineJoin = 'round';
  target.strokeStyle = target.fillStyle = color;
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

const clampBox = (x) => Math.min(BOXES - 1, Math.max(0, Math.floor(x)));

// The box a stroke is mostly in.
function boxOf(stroke) {
  const xs = stroke.map((p) => p[0]);
  return clampBox((Math.min(...xs) + Math.max(...xs)) / 2);
}

function renderPad() {
  const { width, height } = pad;
  ctx.clearRect(0, 0, width, height);
  const box = width / BOXES;
  ctx.strokeStyle = '#4a3f37';
  ctx.lineWidth = devicePixelRatio;
  for (let i = 0; i <= BOXES; i++) {
    // The outermost lines are nudged inwards so they aren't cut in half by the canvas edge.
    const x = Math.min(width - ctx.lineWidth / 2, Math.max(ctx.lineWidth / 2, i * box));
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  drawStrokes(ctx, strokes.map((s) => s.map(([x, y]) => [x * box, y * box])), box * 0.028, '#ffb06b');
  const drawn = new Set(strokes.map(boxOf));
  [...$('clears').children].forEach((button, i) => { button.disabled = !drawn.has(i); });
  $('send').hidden = strokes.length === 0;
  $('send').style.setProperty('--box', lastBox + 1);
}

function addPoints(event) {
  const box = pad.getBoundingClientRect();
  const events = event.getCoalescedEvents?.() ?? [];
  for (const e of events.length ? events : [event]) {
    const size = box.width / BOXES;
    current.points.push([(e.clientX - box.left) / size, (e.clientY - box.top) / size]);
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
  lastBox = clampBox(current.points[0][0]);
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

$('clears').append(...Array.from({ length: BOXES }, (_, i) => {
  const button = element('button', '', '×');
  button.type = 'button';
  button.ariaLabel = `Clear box ${i + 1}`;
  button.addEventListener('click', () => setStrokes(strokes.filter((stroke) => boxOf(stroke) !== i)));
  return button;
}));

// Groups the strokes by box, leaving out empty boxes.
function strokesByBox() {
  const boxes = Array.from({ length: BOXES }, () => []);
  for (const stroke of strokes) boxes[boxOf(stroke)].push(stroke);
  return boxes.filter((box) => box.length);
}

// Centres one geulja in black on a white square, so its size, position and colour on screen don't
// matter.
function toImage(drawing) {
  const size = 448;
  const margin = 56;
  const xs = drawing.flat().map((p) => p[0]);
  const ys = drawing.flat().map((p) => p[1]);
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
  drawStrokes(target, drawing.map((s) => s.map(place)), 12, '#000');
  return canvas.toDataURL('image/png').split(',')[1];
}

// ---------- Sentence ----------

// Each item is a geulja { char }, or one still being read { pending: true }.
// TEMPORARY: starts with a sample sentence, then the geulja with the widest romanizations (뾍,
// ppwaeng, is the widest of all) to test the spacing. Change back to [] to start empty.
let items = [...'안녕하세요뾍뾍뾍뾍쵕쐥꽹뼝'].map((char) => ({ char }));
let translateRequest = null;

function element(tag, className, ...content) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...content);
  return node;
}

const FONTS = ['gothic', 'myeongjo', 'handwriting'];
const hiddenFonts = new Set((localStorage.getItem(HIDDEN_FONTS_KEY) ?? '').split(','));

function toggles() {
  return FONTS.map((font) => {
    const shown = !hiddenFonts.has(font);
    const button = element('button', '', $(shown ? 'eye' : 'eye-off').content.cloneNode(true));
    button.type = 'button';
    button.ariaLabel = `Show ${font}`;
    button.ariaPressed = shown;
    button.addEventListener('click', () => {
      if (shown) hiddenFonts.add(font);
      else hiddenFonts.delete(font);
      localStorage.setItem(HIDDEN_FONTS_KEY, [...hiddenFonts].filter(Boolean).join(','));
      renderSentence();
    });
    return button;
  });
}

const CELL = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cell'));
let perRow = 1;

// Each font's line is one plain run of text, so the browser selects it like any other text. That
// is also why long sentences are split into rows here: the lines have to break at the same place.
function rowOf(row, isFirst) {
  const deletes = row.map((item) => {
    const x = element('button', 'delete', '×');
    x.type = 'button';
    x.ariaLabel = item.pending ? 'Delete' : `Delete ${item.char}`;
    x.addEventListener('click', () => remove(item));
    return x;
  });
  const lines = FONTS.map((font) => {
    const line = element('div', `line ${font}${hiddenFonts.has(font) ? ' off' : ''}`);
    line.append(...row.map((item) => (item.pending ? element('span', 'pending', '…') : item.char)));
    line.normalize();
    return line;
  });
  const sounds = row.map((item) => element('div', 'sound', item.pending ? '' : romanize(item.char)));
  return element('div', 'row', element('div', 'toggles', ...(isFirst ? toggles() : [])), element('div', 'columns',
    element('div', 'cells', ...deletes), ...lines, element('div', 'cells', ...sounds)));
}

function renderSentence() {
  const backspace = $('backspace');
  const rows = [];
  for (let i = 0; i < items.length; i += perRow) rows.push(rowOf(items.slice(i, i + perRow), i === 0));
  (rows.at(-1) ?? $('sentence')).append(backspace);
  $('sentence').replaceChildren(...(rows.length ? rows : [backspace]));
  $('empty').hidden = items.length > 0;
  $('new').hidden = $('backspace').hidden = items.length === 0;
  renderTranslateButton();
}

function renderTranslateButton() {
  $('translate').disabled = !items.length || items.some((item) => item.pending) || translateRequest !== null;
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

// The pad empties straight away so the next geulja can be written while these are read.
$('send').addEventListener('click', async () => {
  const drawings = strokesByBox();
  const images = drawings.map(toImage);
  const added = drawings.map(() => ({ pending: true }));
  setStrokes([]);
  $('status').textContent = '';
  items.push(...added);
  sentenceChanged();
  $('backspace').scrollIntoView({ block: 'nearest' });

  let geulja = [];
  let message = "Some of that didn't look like a geulja. Try writing it again.";
  try {
    ({ geulja } = await post('/api/read', { images }));
  } catch (error) {
    message = error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
  }
  // Geulja deleted while they were being read stay deleted.
  const unread = [];
  added.forEach((item, i) => {
    if (!items.includes(item)) return;
    if (geulja[i]) {
      delete item.pending;
      item.char = geulja[i];
    } else {
      items = items.filter((other) => other !== item);
      unread.push(...drawings[i]);
    }
  });
  sentenceChanged();
  if (unread.length) {
    if (!strokes.length) setStrokes(unread);
    $('status').textContent = message;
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
    const { translation } = await post('/api/translate', { text: items.map((item) => item.char).join('') }, request.signal);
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

// Leaves room for the section's padding and borders (42px), the font toggles (40px) and the
// backspace button (54px).
new ResizeObserver(() => {
  const fits = Math.max(1, Math.floor(($('output').clientWidth - 136) / CELL));
  if (fits === perRow) return;
  perRow = fits;
  renderSentence();
}).observe($('output'));

renderSentence();
localStorage.getItem(PASSCODE_KEY) ? showApp() : showGate();
