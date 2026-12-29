import { DOT, makePainter } from './paint.js';
import { AGENTS, Buses, Chart, Hikes, LANDMARKS, Maestro, PLACES, SEASONS, TASKS, rgb } from './scenes.js';
import { COLS, COUNT, ROWS, Surface, TALL, mix, relief, triangles } from './surface.js';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const glide = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const ramp = (from, to, value) => glide(clamp((value - from) / (to - from)));
const still = matchMedia('(prefers-reduced-motion: reduce)');
const $ = (selector) => document.querySelector(selector);

const FONT = '"Sofia Sans Semi Condensed"';
await document.fonts.load(`900 100px ${FONT}`).catch(() => {});

const canvas = $('#dots');
const painter = makePainter(canvas, triangles);
// Without contour lines the dots have to show the relief alone, and the first text says something else.
document.documentElement.classList.toggle('flat', painter.flat);
const [low, high] = painter.flat ? [0.5, 2.6] : [0.55, 0.9];
const sections = [...document.querySelectorAll('[data-scene]')];
const quiet = [...document.querySelectorAll('[data-quiet] > :not(div), [data-quiet] > div > *, nav')];
const note = $('.note');
const inks = sections.map((section) => Float32Array.from(rgb(getComputedStyle(section).getPropertyValue('--mark').trim())));
const bright = sections.map((section) => rgb(getComputedStyle(section).getPropertyValue('--text').trim()));
const [HERO, MAP, CHART, HIKES, BUSES, MAESTRO, WALK, END] = sections.keys();

const surface = new Surface();
const words = [relief('LUCA', FONT), relief('CIAO', FONT)];
surface.word = words[0].heights;

const chart = new Chart(COUNT), hikes = new Hikes(COUNT), buses = new Buses(COUNT), maestro = new Maestro(COUNT);
const scenes = { [CHART]: chart, [HIKES]: hikes, [BUSES]: buses, [MAESTRO]: maestro };
const isSurface = (at) => at === HERO || at === MAP || at === WALK || at === END;

// Where each dot is, how fast it moves, and where it is going.
const floats = (size = COUNT) => new Float32Array(size);
const x = floats(), y = floats(), r = floats(), depth = floats(), vx = floats(), vy = floats();
const goalX = floats(), goalY = floats(), goalR = floats(), color = floats(COUNT * 3), goalColor = floats(COUNT * 3);
const delay = floats(), bend = floats();
const corners = floats(COUNT * 4);
for (let i = 0; i < COUNT; i++) {
  delay[i] = ((i % COLS) / COLS) * 0.3 + Math.random() * 0.2;
  bend[i] = Math.random() - 0.5;
}
const LATEST = 0.5;

const view = { width: 0, height: 0, tall: 0, narrow: false, room: {} };
let cameras = {};
let tops = [];
let place = 0; // 2.3 means: 30% of the way from scene 2 to scene 3.
let seen = 0; // The same, a moment later: it follows the scroll smoothly.
let age = 0;
let phase = 0.37; // Where the contour lines are between one level and the next.
let awake = true;
let settled = false; // Whether the surface has nothing more to do.

// ---- Layout ----

/** The surface is seen twice from the side and then from above: first with LUCA in it, at the end with CIAO. */
function aimCameras({ width, height, narrow, room }) {
  const above = { yaw: 0, pitch: Math.PI / 2, bend: 0, relief: 0.1 };
  const hero = Math.min(width * 0.98, height * 1.62), shape = COLS / ROWS, large = clamp(width / 430, 1, 1.7);
  // From above, on a phone: as wide as the screen, and as tall as the words below allow.
  const page = (space) => ({ ...above, x: width / 2, y: space * 0.5, scale: width * 0.98, stretch: Math.min(TALL ? 1.2 : 3.2, (space * (TALL ? 0.94 : 0.8) * shape) / width), dot: TALL ? 0.85 * large : 0.55 });
  cameras = {
    [HERO]: narrow
      ? TALL
        ? { x: width * 0.515, y: room.hero * 0.51, scale: width * 0.9, yaw: -0.15, pitch: 1, bend: 0.3, relief: 0.2, stretch: Math.min(1.25, (room.hero * shape) / width), dot: 0.95 * large }
        : { x: width * 0.53, y: room.hero * 0.54, scale: width * 0.98, yaw: -0.2, pitch: 0.95, bend: 0.6, relief: 0.13, stretch: 2.4, dot: 0.7 }
      : { x: Math.max(width * 0.51, width - hero * 0.51), y: height * 0.335, scale: hero, yaw: -0.24, pitch: 0.78, bend: 0.7, relief: 0.13, stretch: 1.35, dot: 1.1 },
    [MAP]: narrow
      ? page(room.map)
      : { ...above, x: width / 2, y: room.map * 0.5 + 6, scale: width * 0.96, stretch: Math.min(1.3, (room.map * 0.9 * shape) / (width * 0.96)), dot: 0.85 },
    [WALK]: narrow
      ? { x: width * 0.5, y: room.walk * 0.62, scale: width * (TALL ? 1.7 : 2), yaw: TALL ? 0.26 : 0.42, pitch: 0.5, bend: 0.8, relief: 0.2, stretch: (TALL ? 0.7 : 0.5) * shape, dot: TALL ? 1.05 * large : 0.9 }
      : { x: width * 0.5, y: room.walk * 0.6, scale: Math.max(width, height * 1.5) * 1.16, yaw: 0.3, pitch: 0.46, bend: 0.85, relief: 0.17, stretch: 1.5, dot: 1.15 },
    [END]: narrow
      ? page(room.end)
      : { ...above, x: width / 2, y: room.end * 0.5 + 6, scale: width * 0.96, stretch: Math.min(1.5, (room.end * 0.92 * shape) / (width * 0.96)), dot: 0.85 },
  };
}

const sizes = () => {
  const frame = sections[0].querySelector('.frame');
  return [frame.clientWidth, frame.clientHeight, canvas.clientHeight];
};
/** On a phone the browser's bar comes and goes while you scroll. That changes nothing here. */
function resized() {
  const [width, height, tall] = sizes();
  if (width !== view.width || height !== view.height || tall !== view.tall) measure();
}

function measure() {
  const [width, height, tall] = sizes();
  for (const keep of holds) keep();
  tops = sections.map((section) => section.offsetTop);
  // How much each frame leaves free above its words.
  const room = Object.fromEntries(
    sections.map((section) => {
      const box = section.querySelector('.frame');
      return [section.dataset.scene, box.querySelector('.text').getBoundingClientRect().top - box.getBoundingClientRect().top];
    }),
  );
  const { offsetTop, offsetHeight } = sections[MAESTRO].querySelector('.text');
  room.underMaestro = offsetTop + offsetHeight;
  if (view.width !== width || view.height !== height || view.tall !== tall || JSON.stringify(view.room) !== JSON.stringify(room)) {
    Object.assign(view, { width, height, tall, room, narrow: width <= 832 });
    painter.resize(width, tall, sharp);
    aimCameras(view);
    settled = false;
    chart.layout(view, cameras[MAP]);
    for (const scene of [hikes, buses, maestro]) scene.layout(view);
    drawAxis();
    placeNames();
    nameAgents();
  }
  for (const element of quiet) element.inked = inkedWidth(element);
  follow();
}

/** How far the longest line of an element really goes. */
function inkedWidth(element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const left = element.getBoundingClientRect().left;
  return Math.max(0, ...[...range.getClientRects()].map((line) => line.right - left));
}

function follow() {
  const scroll = window.scrollY;
  let now = 0;
  while (now < sections.length - 1 && scroll >= tops[now + 1]) now++;
  const next = tops[now + 1];
  place = now + (next === undefined ? 0 : clamp((scroll - (next - view.height)) / view.height));
  awake = true;
}

// ---- Reading the surface ----

/** Pointing never moves anything: it lights up the line that joins every point at that height. */
const pointer = { x: -999, y: -999, on: false };
const trace = { height: 0, shown: 0 };

/** The point of the grid under the pointer, or -1. Hills hide what is behind them. */
function under(px, py) {
  let best = -1, nearest = 40, front = 9;
  for (let i = 0, o = 0; i < COUNT; i++, o += 4) {
    const distance = Math.abs(corners[o] - px) + Math.abs(corners[o + 1] - py);
    if (distance < 12) {
      if (corners[o + 2] < front) [front, best] = [corners[o + 2], i];
    } else if (front === 9 && distance < nearest) [nearest, best] = [distance, i];
  }
  return best;
}

/** Slides the line to the height under the pointer. Says whether it is still moving. */
function read(seconds) {
  const at = pointer.on && (seen < MAP + 0.4 || seen > WALK - 0.2) ? under(pointer.x, pointer.y) : -1;
  const to = Number(at >= 0);
  if (at >= 0) trace.height = trace.shown < 0.02 ? surface.height[at] : mix(surface.height[at], trace.height, Math.exp(-seconds * 9));
  trace.shown = Math.abs(to - trace.shown) < 0.01 ? to : mix(to, trace.shown, Math.exp(-seconds * 7));
  return trace.shown !== to || at >= 0;
}

const point = (event) => {
  Object.assign(pointer, { x: event.clientX, y: event.clientY, on: true });
  awake = true;
};
const leave = () => {
  pointer.on = false;
  awake = true;
};
addEventListener('pointermove', point);
addEventListener('pointerdown', point);
document.documentElement.addEventListener('pointerleave', leave);
// After a tap the line stays long enough to be followed.
let lifted;
addEventListener('pointerdown', () => clearTimeout(lifted));
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, (event) => event.pointerType === 'touch' && (lifted = setTimeout(leave, 2500)));

// The browser stops as soon as a focused control peeks in; go on to where its section settles.
addEventListener('focusin', ({ target }) => {
  const at = sections.findIndex((section) => section.contains(target));
  if (at <= HERO || !target.matches(':focus-visible')) return;
  const hold = sections[at].offsetHeight - view.height;
  if (window.scrollY < tops[at] || window.scrollY > tops[at] + hold) window.scrollTo({ top: tops[at] + hold * 0.1 });
});

// ---- Where every dot should be ----

const between = (a, b, t) => Object.fromEntries(Object.keys(a).map((key) => [key, mix(a[key], b[key], t)]));

function cameraNow() {
  if (seen >= CHART) return between(cameras[WALK], cameras[END], glide(clamp(seen - WALK)));
  return seen <= MAP ? between(cameras[HERO], cameras[MAP], glide(clamp(seen))) : cameras[MAP];
}

/** The surface as if it were a scene: where its dots are on the screen. */
const flat = { x: floats(), y: floats(), r: floats(), inked: true };
function layFlat(camera) {
  for (let i = 0, o = 0; i < COUNT; i++, o += 4) {
    const height = surface.height[i];
    flat.x[i] = corners[o];
    flat.y[i] = corners[o + 1];
    flat.r[i] = camera.dot * (low + clamp(height, 0, 1.2) * high + (trace.shown && trace.shown * Math.exp(-(((height - trace.height) / 0.03) ** 2)) * 0.7));
  }
}

let recolour = true; // Colours change slowly: every other frame is enough.

/** Says whether every dot is on the surface, where they are fixed. */
function aim(camera) {
  const from = Math.min(Math.floor(seen), END), t = seen - from;
  if (isSurface(from) || (t > 0 && isSurface(from + 1))) layFlat(camera);
  const a = scenes[from] ?? flat, b = scenes[from + 1] ?? flat;
  if (a === flat && (t === 0 || b === flat)) {
    goalX.set(flat.x);
    goalY.set(flat.y);
    goalR.set(flat.r);
    for (let i = 0; i < COUNT; i++) depth[i] = corners[i * 4 + 2] - 0.004;
    return true;
  }
  depth.fill(-0.9);
  if (t === 0) {
    goalX.set(a.x);
    goalY.set(a.y);
    goalR.set(a.r);
    if (a.inked) for (let i = 0; i < COUNT; i++) goalColor.set(inkAt(y[i]), i * 3);
    else goalColor.set(a.color);
    return false;
  }
  const jump = still.matches, straight = a === chart || b === chart, swell = from === MAESTRO ? 0.7 : 0;
  // Colours change late in the journey, so nobody fades into the ground they are leaving.
  // The night of the mountains is the exception: it lights up every dot it reaches.
  const night = a === maestro && edges.length > 1 ? edges.at(-1).top : Infinity, dusk = ramp(0.02, 0.3, t);
  const { x: ax, y: ay, r: ar, color: ac } = a, { x: bx, y: by, r: br, color: bc } = b;
  for (let i = 0, at = 0; i < COUNT; i++, at += 3) {
    const e = jump ? Number(t > 0.5) : glide(clamp((t - 0.06 - delay[i] * 0.84) / ((1 - LATEST) * 0.84)));
    if (e === 0 || e === 1) {
      const there = e === 1;
      goalX[i] = there ? bx[i] : ax[i];
      goalY[i] = there ? by[i] : ay[i];
      goalR[i] = there ? br[i] : ar[i];
    } else {
      const dx = bx[i] - ax[i], dy = by[i] - ay[i];
      const lift = Math.sin(Math.PI * e), arc = straight ? 0 : lift * bend[i] * 0.35;
      goalX[i] = ax[i] + dx * e - clamp(dy, -900, 900) * arc;
      goalY[i] = ay[i] + dy * e + clamp(dx, -900, 900) * arc;
      goalR[i] = mix(ar[i], br[i], e) + lift * swell;
    }
    if (!recolour) continue;
    // Scenes without colours of their own take the ink of the ground they are on.
    const ink = inkAt(y[i]), turn = y[i] >= night ? dusk : ramp(0.45, 1, e);
    const from = a.inked ? ink : ac, to = b.inked ? ink : bc, f = a.inked ? 0 : at, g = b.inked ? 0 : at;
    goalColor[at] = mix(from[f], to[g], turn);
    goalColor[at + 1] = mix(from[f + 1], to[g + 1], turn);
    goalColor[at + 2] = mix(from[f + 2], to[g + 2], turn);
  }
  return false;
}

let edges = [];
function groundAt(py) {
  let ground = edges[0];
  if (edges.length === 1) return ground;
  for (const edge of edges) if (py >= edge.top) ground = edge;
  return ground;
}
const inkAt = (py) => groundAt(py).ink;

// ---- Drawing ----

const list = floats(COUNT * DOT);
let boxes = [];

/** Which squares of the screen have words nearby: most dots have none, and need no measuring. */
const SQUARE = 32, EDGE = 64;
let squares = new Uint8Array(0), wide = 0;
function markWords() {
  wide = Math.ceil((view.width + EDGE * 2) / SQUARE);
  const high = Math.ceil((view.tall + EDGE * 2) / SQUARE);
  if (squares.length !== wide * high) squares = new Uint8Array(wide * high);
  squares.fill(0);
  for (const { left, right, top, bottom, reach } of boxes) {
    const to = Math.min(wide - 1, Math.floor((right + reach + EDGE) / SQUARE));
    for (let row = Math.max(0, Math.floor((top - reach + EDGE) / SQUARE)); row <= Math.min(high - 1, Math.floor((bottom + reach + EDGE) / SQUARE)); row++) {
      for (let col = Math.max(0, Math.floor((left - reach + EDGE) / SQUARE)); col <= to; col++) squares[row * wide + col] = 1;
    }
  }
}

/** Dots shrink to a whisper behind the text, so it can always be read. */
function hush(px, py) {
  let least = 1;
  for (const box of boxes) {
    const dx = Math.max(box.left - px, px - box.right, 0);
    const dy = Math.max(box.top - py, py - box.bottom, 0);
    if (dx < box.reach && dy < box.reach) least = Math.min(least, 1 - (1 - clamp(Math.sqrt(dx * dx + dy * dy) / box.reach)) * box.shown);
  }
  return least;
}

function draw(onSurface) {
  painter.clear();
  boxes = quiet.flatMap((element) => {
    const box = element.getBoundingClientRect();
    return !box.height || box.bottom < -40 || box.top > view.tall + 40 ? [] : [{ left: box.left, right: box.left + element.inked, top: box.top, bottom: box.bottom, reach: 32, shown: 1 }];
  });

  // The small print in the corner needs less room.
  const { left, right, top, bottom } = note.getBoundingClientRect();
  if (bottom > 0) boxes.unshift({ left, right, top, bottom, reach: 12, shown: 1 });

  const strength = Math.max(1 - ramp(MAP + 0.04, MAP + 0.42, seen), ramp(WALK - 0.6, WALK - 0.1, seen)) * clamp(age * 1.6);
  if (strength > 0) {
    const border = edges.find((edge) => edge.top > 0) ?? { ...edges.at(-1), top: view.tall };
    painter.surface(corners, { strength, levels: 9, weight: view.narrow ? 0.9 : 1.15, edge: border.top, above: inkAt(0), below: border.ink, boxes, phase, trace: { ...trace, above: groundAt(0).bright, below: border.bright } });
  }

  for (const layer of [$('.landmarks'), city]) {
    if (!layer.shown) continue;
    for (const word of layer.words) {
      const { left, right, top, bottom } = word.getBoundingClientRect();
      if (right > left && !word.style.visibility) boxes.push({ left, right, top, bottom, reach: 9, shown: layer.shown });
    }
  }

  markWords();
  let n = 0;
  for (let i = 0; i < COUNT; i++) {
    if (x[i] < -30 || y[i] < -30 || x[i] > view.width + 30 || y[i] > view.tall + 30) continue;
    const worded = squares[Math.floor((y[i] + EDGE) / SQUARE) * wide + Math.floor((x[i] + EDGE) / SQUARE)];
    const radius = worded ? r[i] * hush(x[i], y[i]) : r[i];
    if (radius < 0.06) continue;
    const o = n++ * DOT;
    const ink = onSurface ? inkAt(y[i]) : null;
    list[o] = x[i];
    list[o + 1] = y[i];
    list[o + 2] = depth[i];
    list[o + 3] = radius;
    list[o + 4] = ink ? ink[0] : color[i * 3];
    list[o + 5] = ink ? ink[1] : color[i * 3 + 1];
    list[o + 6] = ink ? ink[2] : color[i * 3 + 2];
  }
  painter.dots(list, n);
}

// ---- Projects you can touch ----

/** Writes a value, and measures its line again so the dots keep off it. */
function say(selector, value) {
  const element = $(selector);
  if (element.textContent === String(value)) return;
  element.textContent = value;
  const line = element.closest('p');
  line.inked = inkedWidth(line);
}
/** Some lines change while you read. They keep the space of the longest one, so the words around them never move. */
const holds = [];
function hold(line, ...longest) {
  const parts = [...line.children];
  holds.push(() => {
    const now = parts.map((part) => part.textContent);
    line.style.minHeight = '';
    parts.forEach((part, k) => (part.textContent = longest[k]));
    line.style.minHeight = `${line.offsetHeight}px`;
    parts.forEach((part, k) => (part.textContent = now[k]));
  });
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (date) => `${MONTHS[date.slice(5) - 1]} ${date.slice(0, 4)}`;
const landmarks = LANDMARKS.map(({ name, left = false }) => {
  const span = document.createElement('span');
  span.textContent = name;
  span.classList.toggle('left', left);
  return span;
});
$('.landmarks').append(...landmarks);
$('.landmarks').words = landmarks;
const seasons = [...document.querySelectorAll('.seasons button')];
seasons.forEach((button, k) =>
  button.addEventListener('click', () => {
    if (!hikes.trail) return;
    hikes.choose(k - 1);
    tellHikes();
    awake = true;
  }),
);
hold($('.hikes .score'), '86', 'outings in the Apennines by September 2026');
function tellHikes() {
  const { months, total, season, when } = hikes;
  seasons.forEach((button, k) => button.setAttribute('aria-pressed', k - 1 === season));
  const done = Math.min(total, Math.floor(when));
  if (season >= 0) {
    say('#hikes', hikes.during(season));
    say('#when', `outings in the Apennines, in ${SEASONS[season]}`);
  } else {
    say('#hikes', done);
    say('#when', `outings in the Apennines ${done === total ? 'since' : 'by'} ${month(months[done === total ? 0 : Math.max(0, done - 1)])}`);
  }
  $('#hikes').parentElement.ariaBusy = season < 0 && done < total;
}

const city = $('.city'), stop = $('.stop');
const places = PLACES.map(({ name }) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  return button;
});
city.append(...places);
city.words = places;
function leaveFrom(at, name) {
  buses.leave(at, name);
  tellBuses();
  awake = true;
}
city.addEventListener('click', (event) => {
  if (!buses.stops) return;
  const place = places.indexOf(event.target);
  const { left, top } = city.getBoundingClientRect();
  if (place >= 0) leaveFrom(buses.named(PLACES[place].stop), PLACES[place].from ?? PLACES[place].name);
  else leaveFrom(buses.nearest(event.clientX - left + buses.box.left, event.clientY - top + buses.box.top));
});
// Pointing at the map tells the name of the closest stop, and how long it takes to get there.
let pointed = -1;
function tellStop() {
  stop.hidden = pointed < 0;
  if (pointed < 0) return;
  const { i, name, minutes } = buses.stops[pointed], { clock, last } = buses;
  const [left, top] = [buses.x[i] - buses.box.left, buses.y[i] - buses.box.top];
  Object.assign(stop.style, { left: `${left}px`, top: `${top}px` });
  stop.classList.toggle('flip', left > buses.box.width * 0.6);
  stop.classList.toggle('under', top < 60);
  const far = minutes > last;
  const known = pointed !== buses.from && clock >= (far ? last : minutes);
  stop.firstChild.textContent = known ? `${name}, ${far ? `more than ${last}` : Math.max(1, Math.round(minutes))} min` : name;
}
city.addEventListener('pointermove', (event) => {
  if (!buses.stops || event.pointerType === 'touch') return;
  const { left, top } = city.getBoundingClientRect();
  pointed = places.includes(event.target) ? -1 : buses.nearest(event.clientX - left + buses.box.left, event.clientY - top + buses.box.top);
  tellStop();
});
city.addEventListener('pointerleave', () => {
  pointed = -1;
  tellStop();
});
hold($('.buses .score'), '45', 'minutes from Porta San Vitale (Via Massarenti), 1,161 stops reached');
const grouped = new Intl.NumberFormat('en');
grouped.format(1000); // The first time is slow: better now than in the middle of the scroll.
let toldBuses = '';
function tellBuses() {
  const { clock, last, start } = buses;
  const minutes = Math.min(last, Math.floor(clock)), reached = Math.max(1, buses.lit);
  if (toldBuses === `${minutes} ${start}`) return;
  toldBuses = `${minutes} ${start}`;
  say('#minutes', minutes);
  $('#minutes').style.color = `rgb(${buses.ink.map((value) => Math.round(value * 255))})`;
  say('#reached', `${minutes === 1 ? 'minute' : 'minutes'} from ${start}, ${grouped.format(reached)} ${reached === 1 ? 'stop' : 'stops'} reached`);
  $('#minutes').parentElement.ariaBusy = minutes < last;
  tellStop();
}

/** The words on the two maps. */
function placeNames() {
  if (hikes.trail) {
    LANDMARKS.forEach(({ at, left: ends }, k) => {
      const [left, top] = hikes.spot(at);
      Object.assign(landmarks[k].style, { left: `${ends ? Math.max(left, landmarks[k].offsetWidth + 10) : left}px`, top: `${top}px` });
    });
  }
  if (!buses.stops) return;
  const { left, top, width, height } = buses.box;
  Object.assign(city.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  // Only the names that fit whole, and away from each other.
  const taken = [];
  PLACES.forEach(({ stop }, k) => {
    const { i } = buses.stops[buses.named(stop)];
    const [x, y] = [buses.x[i] - left, buses.y[i] - top];
    Object.assign(places[k].style, { left: `${x}px`, top: `${y}px` });
    const half = places[k].offsetWidth / 2, edge = half + (view.narrow ? 4 : 30);
    const close = taken.some((other) => Math.abs(other.x - x) < other.half + half + 6 && Math.abs(other.y - y) < places[k].offsetHeight + 6);
    const fits = x > edge && x < width - edge && y > 4 && y < height - 44 && !close;
    places[k].style.visibility = fits ? '' : 'hidden';
    if (fits && half) taken.push({ x, y, half });
  });
}

// The two maps are data, and arrive after the page. Should one be missing, its words are still there.
for (const [scene, name] of [[hikes, 'hikes'], [buses, 'buses']]) {
  const section = $(`.${name}`);
  fetch(`data/${name}.json`, { priority: 'low' })
    .then((response) => response.json())
    .then((data) => {
      scene.read(data);
      // The first journey is worked out now, so it doesn't get in the way of the scroll.
      if (scene === buses) buses.leave(buses.named(PLACES[0].stop));
      delete section.dataset.map;
      scene.layout(view);
      placeNames();
      awake = true;
    })
    .catch((error) => {
      console.error(`The map of the ${name} is missing.`, error);
      section.dataset.map = 'missing';
      measure();
    });
}

const giveTask = $('#task');
giveTask.addEventListener('click', () => {
  started = true;
  maestro.add();
  asked = true;
  tellMaestro();
  awake = true;
});
let asked = false; // Until the visitor gives them work, it comes by itself.
let quietFor = 0;
let started = false;
let told = '';
function tellMaestro() {
  const { done, waiting } = maestro;
  const now = `${done === 1 ? 'task' : 'tasks'} finished${waiting ? `, ${waiting} in progress` : ''}`;
  if (told === done + now) return;
  told = done + now;
  say('#merged', done);
  say('#queued', now);
  giveTask.disabled = maestro.tasks.every((task) => task.stage !== 'spare');
}
const prompt = $('#job').textContent;
const people = AGENTS.map((agent, k) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', `${agent.name}. ${agent.job}`);
  const watch = (on) => () => {
    maestro.watched = on ? k : -1;
    say('#job', on ? agent.job : prompt);
    awake = true;
  };
  for (const start of ['pointerenter', 'focus']) button.addEventListener(start, watch(true));
  for (const end of ['pointerleave', 'blur']) button.addEventListener(end, watch(false));
  return button;
});
function nameAgents() {
  people.forEach((button, k) => {
    const [left, top] = maestro.spot(k);
    Object.assign(button.style, { left: `${left}px`, top: `${top}px`, width: `${maestro.radius * 2.1}px` });
  });
  $('.agents').replaceChildren(
    ...people,
    ...AGENTS.map((agent, k) => {
      const span = document.createElement('span');
      span.ariaHidden = true;
      const [left, top] = maestro.spot(k);
      span.textContent = agent.name;
      // Names stay on the outside of the diagram, away from the rails.
      const over = agent.at[1] < 0.5;
      span.classList.toggle('over', over);
      Object.assign(span.style, { left: `${left}px`, top: `${top + (maestro.radius + 10) * (over ? -1 : 1)}px` });
      return span;
    }),
  );
}

/** Under each group of bars, the letter it comes from. */
function drawAxis() {
  $('.axis').replaceChildren(
    ...words[0].letters.map(({ letter, at }) => {
      const span = document.createElement('span');
      span.textContent = letter;
      Object.assign(span.style, { left: `${chart.left + at * cameras[MAP].scale}px`, top: `${chart.base + 8}px` });
      return span;
    }),
  );
}

// ---- Every frame ----

const overlays = [[CHART, $('.axis')], [HIKES, $('.landmarks')], [BUSES, city], [MAESTRO, $('.agents')]];

let settledColours = true;
function step(seconds) {
  age += seconds;
  const gapToScroll = place - seen;
  seen = still.matches || Math.abs(gapToScroll) < 0.0004 ? place : seen + gapToScroll * (1 - Math.exp(-seconds * 11));
  let busy = seen !== place;

  edges = sections.map((section, i) => ({ top: tops[i] - window.scrollY, ink: inks[i], bright: bright[i] })).filter((edge) => edge.top < view.tall);

  // The surface, when it can be seen.
  const surfaceShown = seen < CHART + 0.98 || seen > WALK - 1;
  const moving = !still.matches && (seen < CHART || seen > WALK - 1);
  if (surfaceShown && (moving || !settled)) {
    surface.word = words[seen < HIKES ? 0 : 1].heights;
    // The name is there from the start, on gentle ground. At the end it hides under the mountains first.
    const noise = seen < HIKES ? mix(0.24, 0.07, ramp(0.15, 0.95, seen)) : mix(1, 0.07, ramp(0.15, 0.95, seen - WALK));
    // Lines travel down the slopes, and the ground shifts under them.
    if (moving) phase = (phase + seconds * 0.16) % 4;
    surface.tick(moving ? seconds : 0, noise, still.matches ? 1 : ramp(0, 2.2, age));
    surface.project(cameraNow(), corners);
    chart.update(surface);
    // Under the chart it rests: once it's ready, there is nothing more to do.
    settled = !moving && !still.matches && age > 2.2;
  }
  if (surfaceShown) busy = read(seconds) || moving || busy;

  // The maps start when their dots are in place.
  if (Math.abs(seen - HIKES) < (hikes.when ? 0.5 : 0.03) && hikes.tick(seconds, still.matches)) {
    tellHikes();
    busy = true;
  }
  if (Math.abs(seen - BUSES) < (buses.clock ? 0.5 : 0.03) && buses.stops) {
    if (buses.tick(seconds, still.matches)) {
      tellBuses();
      busy = true;
    }
  }
  // Words that belong to a drawing wait for it, and stay on it while the page slides under the dots.
  // They leave before the text below, or the next ground, can reach them.
  for (const [at, layer] of overlays) {
    const drawn = Math.abs(place - at) < (view.narrow || at === CHART ? 0.025 : 0.08) && Math.abs(seen - at) < 0.08;
    sections[at].classList.toggle('drawn', drawn);
    // Dots make room for the words as these appear.
    const shown = clamp((layer.shown ?? 0) + (drawn ? seconds : -seconds) * 6);
    busy ||= shown !== (layer.shown ?? 0);
    layer.shown = shown;
    const slid = Math.abs(place - at) < 0.15 ? Math.round((place - at) * view.height) : 0;
    if (layer.slid !== slid) layer.style.translate = `0 ${(layer.slid = slid)}px`;
  }
  if (seen > MAESTRO - 0.03 && !started) {
    started = true;
    for (let k = 0; k < Math.min(4, TASKS); k++) maestro.add();
  }
  if (Math.abs(seen - MAESTRO) < 0.7) {
    quietFor = asked || still.matches || maestro.waiting > 2 ? 0 : quietFor + seconds;
    if (quietFor > 4) quietFor = maestro.add() ? 0 : quietFor;
    busy = maestro.tick(seconds, still.matches) || !(asked || still.matches) || busy;
    tellMaestro();
  }

  const onSurface = aim(cameraNow());
  let energy = 0, faded = true;
  if (onSurface || still.matches || age < 0.05) {
    x.set(goalX);
    y.set(goalY);
    r.set(goalR);
    color.set(goalColor);
    vx.fill(0);
    vy.fill(0);
  } else {
    const stiff = 130, drag = 19;
    const fade = 1 - Math.exp(-seconds * 14), blend = 1 - Math.exp(-seconds * 28);
    for (let i = 0; i < COUNT; i++) {
      const dx = goalX[i] - x[i], dy = goalY[i] - y[i];
      vx[i] += (dx * stiff - vx[i] * drag) * seconds;
      vy[i] += (dy * stiff - vy[i] * drag) * seconds;
      x[i] += vx[i] * seconds;
      y[i] += vy[i] * seconds;
      r[i] += (goalR[i] - r[i]) * fade;
      const left = Math.abs(dx) + Math.abs(dy) + Math.abs(vx[i]) * 0.05 + Math.abs(goalR[i] - r[i]) * 4;
      if (left > energy) energy = left;
    }
    for (let c = 0; recolour && c < color.length; c++) {
      const gap = goalColor[c] - color[c];
      color[c] += gap * blend;
      if (gap > 0.01 || gap < -0.01) faded = false;
    }
  }
  if (recolour) settledColours = faded;
  recolour = still.matches || !recolour;
  draw(onSurface);
  return busy || !settledColours || energy > 0.12 || age < 1.5;
}

let last = performance.now();
// On a device that can't keep up, the drawing gets a little less sharp instead of jerky.
let sharp = 2, pace = 16;
function tick(now) {
  const passed = now - last, seconds = Math.min(passed / 1000, 1 / 30);
  last = now;
  if (awake) {
    if (passed < 200) pace = mix(pace, passed, 0.04);
    if (pace > 23 && sharp > 1.5) {
      sharp -= 0.25;
      pace = 16;
      painter.resize(view.width, view.tall, sharp);
    }
    awake = step(seconds);
  }
  requestAnimationFrame(tick);
}

addEventListener('scroll', follow, { passive: true });
addEventListener('resize', resized);
measure();
document.fonts.ready.then(measure);
seen = place;
requestAnimationFrame(tick);
