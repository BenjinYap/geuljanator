import { spell } from './hangul.js';

const $ = (id) => document.getElementById(id);
const pad = $('pad');
const ctx = pad.getContext('2d');
const PASSCODE_KEY = 'geuljanator-passcode';

// Strokes are stored in 0..1 coordinates so they survive the canvas changing size.
let strokes = [];
let current = null;
let penSeen = false;
let pending = null;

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

function render() {
  const size = pad.width;
  ctx.clearRect(0, 0, size, size);
  drawStrokes(ctx, strokes.map((s) => s.map(([x, y]) => [x * size, y * size])), size * 0.022);
  $('undo').disabled = $('clear').disabled = strokes.length === 0;
  $('read').disabled = strokes.length === 0 || pending !== null;
}

// A changed drawing no longer matches the result on screen, so the result goes away.
function drawingChanged() {
  pending?.abort();
  pending = null;
  $('result').hidden = true;
  $('status').textContent = '';
  render();
}

function addPoints(event) {
  const box = pad.getBoundingClientRect();
  const events = event.getCoalescedEvents?.() ?? [];
  for (const e of events.length ? events : [event]) {
    current.points.push([(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]);
  }
}

pad.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (event.pointerType === 'pen') {
    penSeen = true;
    // A palm may have landed just before the pen: drop the mark it was making.
    if (current && current.type !== 'pen') {
      strokes.pop();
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
  drawingChanged();
});

pad.addEventListener('pointermove', (event) => {
  if (event.pointerId !== current?.id) return;
  addPoints(event);
  render();
});

for (const type of ['pointerup', 'pointercancel']) {
  pad.addEventListener(type, (event) => {
    if (event.pointerId === current?.id) current = null;
  });
}
pad.addEventListener('contextmenu', (event) => event.preventDefault());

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

function show(candidates, index) {
  const { char, meanings, note, examples } = candidates[index];
  $('char').textContent = char;
  $('spelling').textContent = spell(char).join(' + ');
  $('meaning').textContent = meanings.join(', ') || note || 'Not a word by itself.';
  $('examples').replaceChildren(...examples.map(({ word, meaning }) => {
    const item = document.createElement('li');
    item.textContent = `${word}: ${meaning}`;
    return item;
  }));
  $('choices').replaceChildren(...candidates.flatMap((other, i) => {
    if (i === index) return [];
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = other.char;
    button.addEventListener('click', () => show(candidates, i));
    return [button];
  }));
  $('others').hidden = candidates.length < 2;
  $('result').hidden = false;
}

$('read').addEventListener('click', async () => {
  const request = new AbortController();
  pending = request;
  $('result').hidden = true;
  $('status').textContent = 'Reading…';
  render();
  try {
    const response = await fetch('/api/read', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-passcode': encodeURIComponent(localStorage.getItem(PASSCODE_KEY) ?? ''),
      },
      body: JSON.stringify({ image: toImage() }),
      signal: request.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (pending !== request) return;
    if (response.status === 401) {
      localStorage.removeItem(PASSCODE_KEY);
      showGate('Wrong passcode. Try again');
    } else if (!response.ok) {
      $('status').textContent = data.error ?? 'Something went wrong. Try again.';
    } else if (!data.candidates.length) {
      $('status').textContent = "That didn't look like a geulja. Try drawing it again.";
    } else {
      $('status').textContent = '';
      show(data.candidates, 0);
    }
  } catch {
    if (pending === request) $('status').textContent = 'No connection. Try again.';
  } finally {
    if (pending === request) pending = null;
    render();
  }
});

$('undo').addEventListener('click', () => { strokes.pop(); drawingChanged(); });
$('clear').addEventListener('click', () => { strokes = []; drawingChanged(); });

function showGate(label = 'Passcode') {
  document.querySelector('label[for=passcode]').textContent = label;
  $('status').textContent = '';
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
  showApp();
});

new ResizeObserver(() => {
  if (!pad.clientWidth) return;
  pad.width = pad.height = Math.round(pad.clientWidth * devicePixelRatio);
  render();
}).observe(pad);

localStorage.getItem(PASSCODE_KEY) ? showApp() : showGate();
