import { DOT, makePainter } from './paint.js';
import { AGENTS, Cards, Chart, Dinner, GUESTS, Maestro, SIZE, TASKS, rgb } from './scenes.js';
import { COLS, COUNT, Surface, mix, relief, triangles } from './surface.js';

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
const inks = sections.map((section) => rgb(getComputedStyle(section).getPropertyValue('--mark').trim()));
const bright = sections.map((section) => rgb(getComputedStyle(section).getPropertyValue('--text').trim()));
const [HERO, MAP, CHART, CARDS, DINNER, MAESTRO, WALK, END] = sections.keys();

// The note about AI, once for every ground it crosses. The last section says it in its own words.
const notes = [$('.margin')];
for (const section of sections.slice(1, END)) {
  const copy = notes[0].cloneNode(true);
  copy.ariaHidden = true;
  section.append(copy);
  notes.push(copy);
}
let turned = 0;
function turnNote() {
  const turn = still.matches ? Number(seen > 0.02) : ramp(0.005, 0.12, seen);
  if (turn === turned) return;
  turned = turn;
  for (const note of notes) note.firstElementChild.style.setProperty('--turn', turn);
}

const surface = new Surface();
const words = [relief('LUCA', FONT), relief('CIAO', FONT)];
surface.word = words[0].heights;

const chart = new Chart(COUNT), cards = new Cards(COUNT), dinner = new Dinner(COUNT), maestro = new Maestro(COUNT);
const scenes = { [CHART]: chart, [CARDS]: cards, [DINNER]: dinner, [MAESTRO]: maestro };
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
let inside = 0; // How far the current section has been scrolled while its scene holds.
let age = 0;
let phase = 0.37; // Where the contour lines are between one level and the next.
let awake = true;

// ---- Layout ----

/** The surface is seen twice from the side and then from above: first with LUCA in it, at the end with CIAO. */
function aimCameras({ width, height, narrow, room }) {
  const above = { yaw: 0, pitch: Math.PI / 2, bend: 0, relief: 0.1 };
  const hero = Math.min(width * 0.98, height * 1.62);
  cameras = {
    [HERO]: narrow
      ? { x: width * 0.53, y: room.hero * 0.54, scale: width * 0.98, yaw: -0.2, pitch: 0.95, bend: 0.6, relief: 0.13, stretch: 2.4, dot: 0.7 }
      : { x: Math.max(width * 0.51, width - hero * 0.51), y: height * 0.335, scale: hero, yaw: -0.24, pitch: 0.78, bend: 0.7, relief: 0.13, stretch: 1.35, dot: 1.1 },
    [MAP]: narrow
      ? { ...above, x: width / 2, y: room.map * 0.5, scale: width * 0.98, stretch: Math.min(3.2, (room.map * 0.8 * 3) / width), dot: 0.55 }
      : { ...above, x: width / 2, y: room.map * 0.5 + 6, scale: width * 0.96, stretch: Math.min(1.3, (room.map * 0.9 * 3) / (width * 0.96)), dot: 0.85 },
    [WALK]: narrow
      ? { x: width * 0.5, y: room.walk * 0.62, scale: width * 2, yaw: 0.42, pitch: 0.5, bend: 0.8, relief: 0.2, stretch: 1.5, dot: 0.9 }
      : { x: width * 0.5, y: room.walk * 0.6, scale: Math.max(width, height * 1.5) * 1.16, yaw: 0.3, pitch: 0.46, bend: 0.85, relief: 0.17, stretch: 1.5, dot: 1.15 },
    [END]: narrow
      ? { ...above, x: width / 2, y: room.end * 0.5, scale: width * 0.98, stretch: Math.min(3.2, (room.end * 0.8 * 3) / width), dot: 0.55 }
      : { ...above, x: width / 2, y: room.end * 0.5 + 6, scale: width * 0.96, stretch: Math.min(1.5, (room.end * 0.92 * 3) / (width * 0.96)), dot: 0.85 },
  };
}

function measure() {
  const frame = sections[0].querySelector('.frame');
  const [width, height, tall] = [frame.clientWidth, frame.clientHeight, canvas.clientHeight];
  holdDinner();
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
    painter.resize(width, tall);
    aimCameras(view);
    chart.layout(view, cameras[MAP]);
    for (const scene of [cards, dinner, maestro]) scene.layout(view);
    drawAxis();
    placeCells();
    placeBells();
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
  const hold = sections[now].offsetHeight - view.height;
  inside = hold > 0 ? clamp((scroll - tops[now]) / hold) : 0;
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

function aim(camera) {
  const from = Math.min(Math.floor(seen), END), t = seen - from;
  const swell = (i) => (trace.shown ? trace.shown * Math.exp(-(((surface.height[i] - trace.height) / 0.03) ** 2)) : 0);
  const radius = (i) => camera.dot * (low + clamp(surface.height[i], 0, 1.2) * high + swell(i) * 0.7);

  // On the surface dots are fixed to it.
  if (t === 0 ? isSurface(from) : isSurface(from) && isSurface(from + 1)) {
    for (let i = 0, o = 0; i < COUNT; i++, o += 4) {
      goalX[i] = corners[o];
      goalY[i] = corners[o + 1];
      depth[i] = corners[o + 2] - 0.004;
      goalR[i] = radius(i);
    }
    return true;
  }
  depth.fill(-0.9);
  const [a, b] = [scenes[from], scenes[from + 1]];
  for (let i = 0, o = 0; i < COUNT; i++, o += 4) {
    const e = t === 0 ? 0 : still.matches ? Number(t > 0.5) : glide(clamp((t - 0.06 - delay[i] * 0.84) / ((1 - LATEST) * 0.84)));
    const [ax, ay, ar] = a ? [a.x[i], a.y[i], a.r[i]] : [corners[o], corners[o + 1], radius(i)];
    const [bx, by, br] = e === 0 ? [ax, ay, ar] : b ? [b.x[i], b.y[i], b.r[i]] : [corners[o], corners[o + 1], radius(i)];
    const arc = a === chart || b === chart ? 0 : Math.sin(Math.PI * e) * bend[i] * 0.35;
    goalX[i] = mix(ax, bx, e) - clamp(by - ay, -900, 900) * arc;
    goalY[i] = mix(ay, by, e) + clamp(bx - ax, -900, 900) * arc;
    goalR[i] = mix(ar, br, e) + (from === MAESTRO ? Math.sin(Math.PI * e) * 0.7 : 0);
    paintGoal(i, a, b, e, t);
  }
  return false;
}

/** Scenes without colours of their own take the ink of the ground they are on. */
function paintGoal(i, a, b, e, t) {
  const ink = inkAt(y[i]);
  // Late in the journey, so nobody fades into the ground they are leaving.
  // The night of the mountains is the exception: it lights up every dot it reaches.
  const night = a === maestro && edges.length > 1 && y[i] >= edges.at(-1).top;
  const turn = night ? ramp(0.02, 0.3, t) : ramp(0.45, 1, e);
  for (let c = 0; c < 3; c++) {
    const at = i * 3 + c;
    goalColor[at] = mix(a && !a.inked ? a.color[at] : ink[c], b && !b.inked ? b.color[at] : ink[c], turn);
  }
}

let edges = [];
function groundAt(py) {
  let ground = edges[0];
  for (const edge of edges) if (py >= edge.top) ground = edge;
  return ground;
}
const inkAt = (py) => groundAt(py).ink;

// ---- Drawing ----

const list = floats(COUNT * DOT);
let boxes = [];

/** Dots shrink to a whisper behind the text, so it can always be read. */
function hush(px, py) {
  let least = 1;
  for (const box of boxes) {
    const dx = Math.max(box.left - px, px - box.right, 0);
    const dy = Math.max(box.top - py, py - box.bottom, 0);
    const reach = box.reach ?? 32;
    if (dx < reach && dy < reach) least = Math.min(least, clamp(Math.hypot(dx, dy) / reach));
  }
  return least;
}

function draw(onSurface) {
  painter.clear();
  boxes = quiet.flatMap((element) => {
    const box = element.getBoundingClientRect();
    return !box.height || box.bottom < -40 || box.top > view.tall + 40 ? [] : [{ left: box.left, right: box.left + element.inked, top: box.top, bottom: box.bottom }];
  });

  if (view.narrow || seen < END - 0.1) {
    const { left, right, top, bottom } = notes[0].firstElementChild.getBoundingClientRect();
    boxes.unshift({ left, right, top, bottom, reach: 12 });
  }

  const strength = Math.max(1 - ramp(MAP + 0.04, MAP + 0.42, seen), ramp(WALK - 0.6, WALK - 0.1, seen)) * clamp(age * 1.6);
  if (strength > 0) {
    const border = edges.find((edge) => edge.top > 0) ?? { ...edges.at(-1), top: view.tall };
    painter.surface(corners, { strength, levels: 9, weight: view.narrow ? 0.9 : 1.15, edge: border.top, above: inkAt(0), below: border.ink, boxes, phase, trace: { ...trace, above: groundAt(0).bright, below: border.bright } });
  }

  let n = 0;
  for (let i = 0; i < COUNT; i++) {
    if (x[i] < -30 || y[i] < -30 || x[i] > view.width + 30 || y[i] > view.tall + 30) continue;
    const radius = r[i] * (boxes.length ? hush(x[i], y[i]) : 1);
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

const grid = $('.grid');
const cells = Array.from({ length: SIZE * SIZE }, (_, cell) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.tabIndex = cell ? -1 : 0;
  button.addEventListener('click', () => {
    if (cards.terrain[cell] === 'mountain') return;
    reading = Math.max(reading, cell + 1);
    cards.readTo(Math.floor(reading));
    cards.press(cell);
    burst(cards.first(cell), cards.each, 260);
    tellCell(cell);
    tellPoints();
  });
  return button;
});
grid.append(...cells);
grid.addEventListener('keydown', (event) => {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -SIZE, ArrowDown: SIZE }[event.key];
  const now = cells.indexOf(document.activeElement);
  if (!step || !cells[now + step]) return;
  event.preventDefault();
  cells[now].tabIndex = -1;
  cells[now + step].tabIndex = 0;
  cells[now + step].focus();
});

let reading = 0;
function tellCell(cell) {
  const { terrain, doubt } = cards;
  const name = `${'ABCDEFGHIJK'[Math.floor(cell / SIZE)]}${(cell % SIZE) + 1}`;
  cells[cell].setAttribute('aria-label', `${name}, ${terrain[cell]}${doubt.has(cell) ? ', not sure' : ''}`);
  cells[cell].setAttribute('aria-disabled', terrain[cell] === 'mountain');
}
cells.forEach((_, cell) => tellCell(cell));
function tellPoints() {
  say('#points', cards.points());
}
/** Writes a value, and measures its line again so the dots keep off it. */
function say(selector, value) {
  const element = $(selector);
  if (element.textContent === String(value)) return;
  element.textContent = value;
  const line = element.closest('p');
  line.inked = inkedWidth(line);
}
function placeCells() {
  const { x: left, y: top, side } = cards.box;
  Object.assign(grid.style, { left: `${left}px`, top: `${top}px`, width: `${side}px`, height: `${side}px` });
}

const answered = {};
const bells = GUESTS.map((guest, k) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-pressed', false);
  button.append(guest.name, document.createElement('span'));
  button.addEventListener('click', () => {
    answered[k] = !dinner.lit[k];
    ring(k, answered[k]);
  });
  return button;
});
$('.bells').append(...bells);
function ring(k, on) {
  if (!dinner.light(k, on)) return;
  bells[k].setAttribute('aria-pressed', on);
  bells[k].lastChild.textContent = on ? GUESTS[k].brings : '';
  burst(k * dinner.each, dinner.each, on ? 200 : 60);
  tellDinner();
}
const needed = (missing) => (missing.length ? `coming. Still needed: ${missing.map((guest) => guest.brings).join(', ')}` : 'coming, and nothing is missing');
function tellDinner() {
  say('#coming', GUESTS.reduce((sum, guest, k) => sum + (dinner.lit[k] ? guest.name.split(' and ').length : 0), 0));
  say('#missing', needed(GUESTS.filter((_, k) => !dinner.lit[k])));
}
tellDinner();
/** The list gets shorter as guests answer. Its space stays, so the words above never move. */
function holdDinner() {
  const list = $('#missing'), box = list.parentElement, now = list.textContent;
  box.style.minHeight = '';
  list.textContent = needed(GUESTS);
  box.style.minHeight = `${box.offsetHeight}px`;
  list.textContent = now;
}
function placeBells() {
  dinner.plates.forEach((plate, k) =>
    Object.assign(bells[k].style, { left: `${plate.x}px`, top: `${plate.y}px`, width: `${plate.width}px`, height: `${plate.height}px` }),
  );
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

/** Kicks a run of dots away from their own centre; their springs bring them back. */
function burst(first, size, force) {
  if (still.matches) return;
  let cx = 0, cy = 0;
  for (let i = first; i < first + size; i++) {
    cx += x[i] / size;
    cy += y[i] / size;
  }
  for (let i = first; i < first + size; i++) {
    const [dx, dy] = [x[i] - cx, y[i] - cy];
    const far = Math.hypot(dx, dy) || 1;
    const kick = force * (0.4 + Math.random());
    vx[i] += (dx / far) * kick;
    vy[i] += (dy / far) * kick;
  }
  awake = true;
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

const overlays = [[CHART, $('.axis')], [CARDS, grid], [DINNER, $('.bells')], [MAESTRO, $('.agents')]];

function step(seconds) {
  age += seconds;
  const gapToScroll = place - seen;
  seen = still.matches || Math.abs(gapToScroll) < 0.0004 ? place : seen + gapToScroll * (1 - Math.exp(-seconds * 11));
  let busy = seen !== place;
  turnNote();

  edges = sections.map((section, i) => ({ top: tops[i] - window.scrollY, ink: inks[i], bright: bright[i] })).filter((edge) => edge.top < view.tall);

  // The surface, when it can be seen.
  const surfaceShown = seen < CHART + 0.98 || seen > WALK - 1;
  if (surfaceShown) {
    surface.word = words[seen < CARDS ? 0 : 1].heights;
    // The name is there from the start, on gentle ground. At the end it hides under the mountains first.
    const noise = seen < CARDS ? mix(0.24, 0.07, ramp(0.15, 0.95, seen)) : mix(1, 0.07, ramp(0.15, 0.95, seen - WALK));
    const moving = !still.matches && (seen < CHART || seen > WALK - 1);
    // Lines travel down the slopes, and the ground shifts under them.
    if (moving) phase = (phase + seconds * 0.16) % 4;
    surface.tick(moving ? seconds : 0, noise, still.matches ? 1 : ramp(0, 2.2, age));
    surface.project(cameraNow(), corners);
    chart.update(surface);
    busy = read(seconds) || moving || busy;
  }

  if (seen > CARDS - 0.5) {
    const all = SIZE * SIZE;
    if (seen >= CARDS - 0.02 && reading < all) {
      // Starts reading when the sheet is in place, and hurries up if the visitor moves on.
      reading = still.matches ? all : Math.min(all, reading + seconds * (inside > 0.5 ? 160 : 48));
      cards.readTo(Math.floor(reading));
      tellPoints();
      busy = true;
    } else if (reading >= all && !still.matches) busy = cards.beckon(seconds) || busy;
  }
  // Words that belong to a drawing wait for it, and stay on it while the page slides under the dots.
  // They leave before the text below, or the next ground, can reach them.
  for (const [at, layer] of overlays) {
    sections[at].classList.toggle('drawn', Math.abs(place - at) < (view.narrow || at === CHART ? 0.025 : 0.08) && Math.abs(seen - at) < 0.08);
    const slid = Math.abs(place - at) < 0.15 ? Math.round((place - at) * view.height) : 0;
    if (layer.slid !== slid) layer.style.translate = `0 ${(layer.slid = slid)}px`;
  }
  if (seen > DINNER - 0.02) {
    const auto = 1 + Math.floor(clamp((place > DINNER ? 1 : inside - 0.05) / 0.6) * 4.99);
    GUESTS.forEach((_, k) => {
      if (answered[k] === undefined && k < auto) ring(k, true);
    });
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
  let energy = 0;
  if (onSurface || still.matches || age < 0.05) {
    x.set(goalX);
    y.set(goalY);
    r.set(goalR);
    color.set(goalColor);
    vx.fill(0);
    vy.fill(0);
  } else {
    const stiff = 130, drag = 19;
    const fade = 1 - Math.exp(-seconds * 14);
    for (let i = 0; i < COUNT; i++) {
      const dx = goalX[i] - x[i], dy = goalY[i] - y[i];
      vx[i] += (dx * stiff - vx[i] * drag) * seconds;
      vy[i] += (dy * stiff - vy[i] * drag) * seconds;
      x[i] += vx[i] * seconds;
      y[i] += vy[i] * seconds;
      r[i] += (goalR[i] - r[i]) * fade;
      energy = Math.max(energy, Math.abs(dx) + Math.abs(dy), Math.abs(vx[i]) * 0.05, Math.abs(goalR[i] - r[i]) * 4);
    }
    for (let c = 0; c < color.length; c++) {
      const gap = goalColor[c] - color[c];
      color[c] += gap * fade;
      if (Math.abs(gap) > 0.01) energy = Math.max(energy, 1);
    }
  }
  draw(onSurface);
  return busy || energy > 0.12 || age < 1.5;
}

let last = performance.now();
function tick(now) {
  const seconds = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  if (awake) awake = step(seconds);
  requestAnimationFrame(tick);
}

addEventListener('scroll', follow, { passive: true });
addEventListener('resize', measure);
measure();
document.fonts.ready.then(measure);
seen = place;
requestAnimationFrame(tick);
