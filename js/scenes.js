// Arrangements of the same dots. Each scene fills x, y, r and color for every dot, in CSS pixels.
import { COLS, ROWS, TALL } from './surface.js';

export function rgb(hex) {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
}

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));

class Scene {
  constructor(count) {
    this.count = count;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.r = new Float32Array(count);
    this.color = new Float32Array(count * 3);
  }
  set(i, x, y, r, color) {
    this.x[i] = x;
    this.y[i] = y;
    this.r[i] = r;
    this.tint(i, color);
  }
  tint(i, color, from = 0) {
    this.color[i * 3] = color[from];
    this.color[i * 3 + 1] = color[from + 1];
    this.color[i * 3 + 2] = color[from + 2];
  }
}

// ---- The surface again, as a chart: every column adds up the heights above it ----

export class Chart extends Scene {
  /** Lines up with `camera`, so each letter falls straight down into its own bars. */
  layout({ height, narrow, room }, camera) {
    this.inked = true;
    this.left = camera.x - camera.scale / 2;
    this.step = camera.scale / (COLS - 1);
    this.base = narrow ? room.chart - 52 : height * 0.93;
    this.tall = (narrow ? room.chart - 90 : height * 0.5) * (TALL ? 1.38 : 1.55);
  }
  update(surface) {
    const sums = new Float32Array(COLS);
    for (let i = 0; i < this.count; i++) sums[i % COLS] += Math.max(0, surface.height[i]);
    const r = Math.min(4, this.step * 0.44);
    for (let i = 0; i < this.count; i++) {
      const col = i % COLS;
      const up = ROWS - Math.floor(i / COLS) - 0.5;
      this.x[i] = this.left + col * this.step;
      this.y[i] = this.base - (up / ROWS) * (sums[col] / ROWS) * this.tall;
      this.r[i] = r;
    }
  }
}

/** A colour along a scale, from 0 to 1. */
function scale(colors, t) {
  const at = clamp(t) * (colors.length - 1);
  const k = Math.min(colors.length - 2, Math.floor(at));
  return colors[k].map((value, c) => value + (colors[k + 1][c] - value) * (at - k));
}

/** `size` dots from `first` on, from the left of the page to the right: neighbours travel together. */
const fromLeft = (first, size) => Array.from({ length: size }, (_, n) => first + n).sort((a, b) => (a % COLS) - (b % COLS) || a - b);

// ---- Escursioni: mountains in black and white, in colour where there has been a hike ----

export const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
const ALWAYS = -1;
const INK = rgb('#1d2127');
/** From the plain to the peaks, season by season and then all year, as on Escursioni. */
const GROUND = [
  ['#9cc0d8', '#b2d3e6', '#cbe4f0', '#dcebf5', '#eef0fa'],
  ['#74b97f', '#97cb68', '#c0da78', '#e0df8e', '#e8cda2'],
  ['#97b95f', '#c6c95a', '#ecce66', '#f1c86f', '#eab67c'],
  ['#c5bd74', '#dfb56a', '#e6b172', '#e3a67b', '#dda091'],
  ['#6cb299', '#8dc28a', '#c0d38e', '#ead38e', '#e8b48c'],
].map((row) => row.map(rgb));
const TREAD = ['#f13321', '#cc0933', '#850445', '#3d0340'].map(rgb);
/** Names on the map, in dots from the top left corner. The ones on the `left` end there, to keep off the trail. */
export const LANDMARKS = [
  { name: 'Bologna', at: [80.5, 4.2] },
  { name: 'Monte Cimone', at: [14.5, 47], left: true },
  { name: 'Via degli Dei', at: [70, 64], left: true },
  { name: 'Florence', at: [72, 105] },
];

export class Hikes extends Scene {
  season = ALWAYS;
  when = 0; // How many hikes have been made so far.
  read({ columns, rows, shade, height, months, seasons, trail }) {
    const digits = (text) => Float32Array.from(text, (letter) => parseInt(letter, 36) / 35);
    Object.assign(this, { columns, rows, months, seasons, shade: digits(shade), height: digits(height) });
    this.near = new Float32Array(shade.length);
    this.trail = Array.from({ length: trail.length / 5 }, (_, n) => {
      const [column, row, hike, times, seasons] = trail.slice(n * 5, n * 5 + 5);
      return { column: column / 20, row: row / 20, hike, times, seasons };
    });
    // The dots of a hike appear one after the other, in the order they were walked.
    months.forEach((_, hike) => this.trail.filter((dot) => dot.hike === hike).forEach((dot, n, list) => (dot.since = hike + n / list.length)));
    // How much colour each dot of a trail gives to the ground around it.
    for (const dot of this.trail) {
      dot.around = [];
      for (let r = Math.max(0, Math.floor(dot.row - 2.5)); r <= Math.min(rows - 1, dot.row + 2.5); r++) {
        for (let c = Math.max(0, Math.floor(dot.column - 2.5)); c <= Math.min(columns - 1, dot.column + 2.5); c++) {
          const amount = clamp((2.7 - Math.hypot(c + 0.5 - dot.column, r + 0.5 - dot.row)) / 1.4);
          if (amount) dot.around.push({ cell: r * columns + c, amount });
        }
      }
    }
    // Trails go last, so they are drawn over the ground.
    const cells = [...this.shade.keys()].sort((a, b) => (a % columns) - (b % columns));
    fromLeft(0, cells.length).forEach((i, n) => (cells[n] = [cells[n], i]));
    this.cells = cells;
    const dots = this.trail.toSorted((a, b) => a.column - b.column);
    fromLeft(this.count - dots.length, dots.length).forEach((i, n) => (dots[n].i = i));
  }
  layout({ width, height, narrow, room }) {
    if (!this.trail) return;
    const { columns, rows } = this;
    // As tall as the screen; on a squarer one the west is cut away. On a phone, all of it, above the words.
    const gap = narrow ? Math.min(width / columns, (room.hikes - 12) / rows) : height / rows;
    this.gap = gap;
    this.left = narrow ? (width - gap * columns) / 2 : Math.min(0, width * 0.54 - gap * columns);
    for (const [cell, i] of this.cells) {
      this.x[i] = this.left + ((cell % columns) + 0.5) * gap;
      this.y[i] = (Math.floor(cell / columns) + 0.5) * gap;
    }
    for (const { i, column, row, times } of this.trail) {
      [this.x[i], this.y[i]] = this.spot([column, row]);
      this.tint(i, scale(TREAD, (times - 1) / 6));
    }
    this.repaint();
  }
  spot([column, row]) {
    return [this.left + column * this.gap, row * this.gap];
  }
  during(season) {
    return this.seasons.filter((one) => one === season).length;
  }
  get total() {
    return this.months?.length ?? 0;
  }
  choose(season) {
    this.season = season;
    this.when = this.total + 9;
    this.repaint();
  }
  /** Time goes by, one hike after the other. A little longer than the last one, for its dots to settle. */
  tick(seconds, still) {
    if (!this.trail || this.when >= this.total + 9) return false;
    this.when = still ? this.total + 9 : this.when + seconds * 11;
    this.paint();
    return true;
  }
  /** All of it, and not only what has changed. */
  repaint() {
    this.painted = new Float32Array(this.near.length).fill(-1);
    this.paint();
  }
  paint() {
    const { near, painted, gap, columns, season, when } = this;
    near.fill(0);
    for (const { i, since, times, seasons, around } of this.trail) {
      const shown = season === ALWAYS ? since <= when : (seasons >> season) & 1;
      const fresh = season === ALWAYS && shown ? Math.exp((since - when) / 1.6) : 0;
      this.r[i] = shown ? Math.max(1.15, gap * 0.25) * (1 + times * 0.05 + fresh * 1.3) : 0;
      if (shown) for (const { cell, amount } of around) if (amount > near[cell]) near[cell] = amount;
    }
    const palette = GROUND.at(season);
    for (const [cell, i] of this.cells) {
      const here = near[cell];
      if (here === painted[cell]) continue;
      painted[cell] = here;
      const dark = this.shade[cell];
      this.tint(i, here ? scale(palette, this.height[cell] * 1.15).map((value, c) => INK[c] + (value * (1 - dark * 0.62) - INK[c]) * here) : INK);
      // The sheet has no border: it thins out where the words begin.
      const edge = clamp((columns - (cell % columns)) / 5);
      this.r[i] = (gap * (0.06 + 0.56 * dark ** 0.8) * (1 - here) + gap * 0.6 * here) * edge;
    }
  }
}

// ---- Eccolo: how far the buses of Bologna take you, minute by minute ----

const NIGHT = rgb('#4b579f');
const MINUTES = ['#fff6c2', '#ffc94f', '#ff8a4c', '#ee5a86', '#b268dc'].map(rgb);
const SHADES = Array.from({ length: 256 }, (_, n) => scale(MINUTES, n / 255));
export const PLACES = [
  { name: 'Piazza Maggiore', stop: 'Piazza Maggiore' },
  { name: 'Central station', stop: 'Stazione Centrale', from: 'the central station' },
  { name: 'Airport', stop: 'Aeroporto', from: 'the airport' },
  { name: 'Corticella', stop: 'Corticella' },
  { name: 'San Lazzaro', stop: 'San Lazzaro Municipio' },
  { name: 'Casalecchio', stop: 'Casalecchio Marconi' },
  { name: 'San Luca', stop: 'Basilica di San Luca' },
];
const sums = (list) => list.map(((sum) => (step) => (sum += step))(0));

export class Buses extends Scene {
  clock = 0;
  from = -1;
  read({ side, walk, last, x, y, name, names, buses, roads }) {
    Object.assign(this, { side, last, walk });
    const [across, down] = [sums(x), y];
    this.stops = across.map((column, n) => ({ x: column, y: down[n], name: names[name[n]], minutes: Infinity }));
    // The stops are in order from west to east, so the ones within a walk are close in the list too.
    const reach = walk.farthest / 10;
    this.onFoot = this.stops.map(() => []);
    this.stops.forEach((a, n) => {
      for (let m = n; m < this.stops.length && this.stops[m].x - a.x <= reach; m++) {
        const far = Math.hypot(a.x - this.stops[m].x, a.y - this.stops[m].y);
        if (far > reach) continue;
        const seconds = (far * 10 * walk.detour) / walk.speed;
        this.onFoot[n].push({ to: m, seconds });
        if (m !== n) this.onFoot[m].push({ to: n, seconds });
      }
    });
    // Every bus going from one stop to the next, in order of departure.
    this.hops = [];
    let bus = 0;
    for (const [route, ...runs] of buses) {
      for (const run of runs) {
        const times = sums(run);
        for (let n = 1; n < route.length; n++) this.hops.push({ from: route[n - 1], to: route[n], leaves: times[n - 1] * 10, arrives: times[n] * 10, bus });
        bus++;
      }
    }
    this.hops.sort((a, b) => a.leaves - b.leaves);
    this.buses = bus;
    this.roads = roads.flatMap(([a, b, ...dots]) => {
      let [dx, dy] = [across[a], down[a]];
      return Array.from({ length: dots.length / 3 }, (_, n) => ({ a: this.stops[a], b: this.stops[b], along: dots[n * 3] / 100, x: (dx += dots[n * 3 + 1]), y: (dy += dots[n * 3 + 2]) }));
    });
    // Stops go last, so they are drawn over the roads.
    const assign = (dots, first) => fromLeft(first, dots.length).forEach((i, n) => (dots[n].i = i));
    assign(this.roads.toSorted((a, b) => a.x - b.x), 0);
    assign(this.stops, this.count - this.stops.length);
  }
  layout({ width, height, narrow, room }) {
    if (!this.stops) return;
    const left = narrow ? 0 : width * 0.42, tall = narrow ? room.buses : height;
    const side = Math.max(width - left, tall);
    this.box = { left, top: 0, width: width - left, height: tall };
    this.zoom = side / this.side;
    this.corner = [(left + width - side) / 2, (tall - side) / 2];
    this.fade = narrow ? 0 : width * 0.05;
    for (const dot of [...this.roads, ...this.stops]) [this.x[dot.i], this.y[dot.i]] = this.spot(dot);
    this.paint();
  }
  spot({ x, y }) {
    return [this.corner[0] + x * this.zoom, this.corner[1] + y * this.zoom];
  }
  /** The closest stop to a point, among those on the screen. */
  nearest(px, py) {
    const { left, width, height } = this.box;
    let best = -1, least = Infinity;
    this.stops.forEach(({ i }, n) => {
      const [x, y] = [this.x[i], this.y[i]], away = Math.hypot(x - px, y - py);
      if (away < least && x > left + this.fade / 2 && x < left + width - 8 && y > 8 && y < height - 8) [best, least] = [n, away];
    });
    return best;
  }
  named(name) {
    return this.stops.findIndex((stop) => stop.name === name);
  }
  leave(stop, name = this.stops[stop].name) {
    this.from = stop;
    this.start = name;
    this.clock = 0;
    this.reach(stop);
    this.reached = this.stops.map(({ minutes }) => minutes).sort((a, b) => a - b);
  }
  /**
   * The earliest you can be at every stop, by bus and on foot. The method is the Connection Scan Algorithm, the
   * same as in Eccolo: read every hop once, in order of departure; if you can be aboard, you can be at the next stop.
   */
  reach(source) {
    const { stops, walk } = this;
    const [arrive, board, ride] = [0, 1, 2].map(() => new Float32Array(stops.length).fill(Infinity));
    const aboard = new Uint8Array(this.buses);
    const onFoot = (from, time, change) => {
      for (const { to, seconds } of this.onFoot[from]) {
        const there = time + seconds;
        if (there < arrive[to]) arrive[to] = there;
        if (there + change < board[to]) board[to] = there + change;
      }
    };
    onFoot(source, 0, 0);
    for (const { from, to, leaves, arrives, bus } of this.hops) {
      if (!aboard[bus] && board[from] > leaves) continue;
      aboard[bus] = 1;
      if (arrives >= ride[to]) continue;
      ride[to] = arrives;
      onFoot(to, arrives, walk.change);
    }
    stops.forEach((stop, n) => (stop.minutes = arrive[n] / 60));
  }
  /** How many stops the light has got to. */
  get lit() {
    return this.reached.findLastIndex((minutes) => minutes <= Math.min(this.clock, this.last)) + 1;
  }
  get ink() {
    return scale(MINUTES, this.clock / this.last);
  }
  tick(seconds, still) {
    if (this.from < 0 || this.clock >= this.last + 9) return false;
    this.clock = still ? this.last + 9 : this.clock + seconds * 9;
    this.paint();
    return true;
  }
  paint() {
    const { clock, last, box } = this;
    const light = (dot, minutes, dim, full) => {
      const lit = minutes <= Math.min(clock, last);
      // The front of the light is brighter, and settles as it moves on.
      const glow = lit ? Math.exp((minutes - clock) / 1.5) : 0;
      const edge = this.fade ? clamp((this.x[dot.i] - box.left) / this.fade) : 1;
      this.r[dot.i] = (lit ? full * (1.1 - (minutes / last) * 0.3 + glow * 0.9) : dim) * edge;
      this.tint(dot.i, lit ? SHADES[Math.round((minutes / last) * 255)] : NIGHT);
    };
    const unit = clamp(this.zoom * 2.6, 0.9, 2.5);
    for (const dot of this.roads) light(dot, dot.a.minutes + (dot.b.minutes - dot.a.minutes) * dot.along || Infinity, unit * 0.55, unit);
    for (const stop of this.stops) light(stop, stop.minutes, unit * 0.95, unit * 1.55);
    if (this.from >= 0) this.r[this.stops[this.from].i] = unit * 3.6;
  }
}

// ---- Maestro: a task goes from the plan to the main branch ----

export const AGENTS = [
  { name: 'Project manager', job: 'Plans the goal with you, keeps the decisions, and asks only when it matters.', color: rgb('#6b4fa0'), at: [0.17, 0.5] },
  { name: 'Architect', job: 'Leads one goal at a time, splits it into tasks and puts the pieces together.', color: rgb('#1f6f8b'), at: [0.37, 0.5] },
  { name: 'Implementer', job: 'Owns one task, and works on it in its own copy of the code.', color: rgb('#3d7a3a'), at: [0.58, 0.2] },
  { name: 'Implementer', job: 'Owns one task, and works on it in its own copy of the code.', color: rgb('#3d7a3a'), at: [0.58, 0.8] },
  { name: 'QA explorer', job: 'Tries the result from the outside, without looking at the code.', color: rgb('#b5651d'), at: [0.91, 0.2] },
  { name: 'Code reviewer', job: 'Reads the code with fresh eyes, every few tasks.', color: rgb('#7a3d6b'), at: [0.91, 0.8] },
];
const [PM, ARCHITECT, FIRST, SECOND, QA, REVIEWER] = AGENTS.keys();
const QUEUE = [0.055, 0.5], MERGE = [0.76, 0.5], EXIT = [1.08, 0.5];
const TRACKS = [[QUEUE, PM], [PM, ARCHITECT], [ARCHITECT, FIRST], [ARCHITECT, SECOND], [FIRST, MERGE], [SECOND, MERGE], [MERGE, EXIT], [MERGE, QA], [MERGE, REVIEWER]];
const TASK_INK = rgb('#141c26');
const RAIL = rgb('#93a1b2');
export const TASKS = 8;

/** The space for the diagram, with room for the names above and below the agents. */
function belowWords(width, height, words) {
  const y = Math.max(height * 0.4, words + 46);
  return { x: 0, y, width, height: Math.min(height * 0.54, height - y - 46) };
}

export class Maestro extends Scene {
  constructor(count) {
    super(count);
    this.disc = Math.floor((count * 0.5) / AGENTS.length);
    this.task = Math.floor((count * 0.27) / (TASKS + 2));
    this.busy = AGENTS.map(() => 0);
    this.glow = AGENTS.map(() => 0);
    this.owner = AGENTS.map(() => null);
    this.tasks = Array.from({ length: TASKS }, () => ({ stage: 'spare', wait: 0 }));
    this.checks = [QA, REVIEWER].map((agent) => ({ stage: 'spare', wait: 0, agent }));
    this.squares = [...this.tasks, ...this.checks];
    this.watched = -1;
    this.done = 0;
    this.clock = 0;
  }
  layout({ width, height, narrow, room }) {
    const box = narrow ? { x: 0, y: 26, width, height: room.maestro - 56 } : belowWords(width, height, room.underMaestro);
    this.box = box;
    this.radius = Math.min(box.width * (narrow ? 0.078 : 0.058), box.height * 0.18);
    this.spot = (place) => {
      const [fx, fy] = typeof place === 'number' ? AGENTS[place].at : place;
      // A phone is too narrow for names at the very edge.
      return [box.x + (narrow ? 0.03 + fx * 0.92 : fx) * box.width, box.y + fy * box.height];
    };
    this.lattice = Array.from({ length: this.disc }, (_, n) => {
      const far = Math.sqrt((n + 0.5) / this.disc);
      return [Math.cos(n * 2.399963) * far, Math.sin(n * 2.399963) * far, far];
    });
    // Rails: whatever dots are left, spread evenly along the tracks.
    const first = this.disc * AGENTS.length;
    const last = this.count - this.task * this.squares.length;
    const lengths = TRACKS.map(([from, to]) => {
      const [a, b] = [this.spot(from), this.spot(to)];
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    });
    const total = lengths.reduce((a, b) => a + b);
    let i = first;
    TRACKS.forEach(([from, to], k) => {
      const size = k === TRACKS.length - 1 ? last - i : Math.floor(((last - first) * lengths[k]) / total);
      for (let n = 0; n < size; n++, i++) {
        // Three dots abreast.
        const [x, y] = this.along(from, to, (Math.floor(n / 3) + 0.5) / Math.ceil(size / 3));
        const hidden = AGENTS.some((_, k) => Math.hypot(x - this.spot(k)[0], y - this.spot(k)[1]) < this.radius + 5);
        this.set(i, x, y + ((n % 3) - 1) * 3.4, hidden ? 0 : narrow ? 0.75 : 1.15, RAIL);
      }
    });
    this.squares.forEach((task, k) => {
      if (task.stage === 'spare') [task.x, task.y] = task.agent ? this.spot(MERGE) : [-60, this.spot(QUEUE)[1]];
      this.paint(k);
    });
    this.discs();
  }
  /** A track leaves and arrives level, like a line on a railway diagram. */
  along(from, to, t) {
    const [ax, ay] = this.spot(from), [bx, by] = this.spot(to);
    return [ax + (bx - ax) * t, ay + (by - ay) * (t * t * (3 - 2 * t))];
  }
  add() {
    const task = this.tasks.find((one) => one.stage === 'spare');
    if (!task) return false;
    Object.assign(task, { stage: 'queue', x: -40, y: this.spot(QUEUE)[1], order: ++this.clock, scale: 1 });
    return true;
  }
  get waiting() {
    return this.tasks.filter((task) => task.stage !== 'spare' && task.stage !== 'leave').length;
  }
  tick(seconds, still) {
    const quick = still ? 1000 : 1;
    this.still = still;
    let moving = false;
    const go = (task, from, to, time, next) => {
      task.wait += (seconds / time) * quick;
      [task.x, task.y] = this.along(from, to, clamp(task.wait));
      if (task.wait >= 1) Object.assign(task, { stage: next, wait: 0 });
    };
    const claim = (agent, task) => {
      if (this.owner[agent]) return false;
      this.owner[agent] = task;
      return true;
    };
    const work = (agent, task, time, next) => {
      task.wait += seconds / time;
      this.busy[agent] = 1;
      if (task.wait >= 1) Object.assign(task, { stage: next, wait: 0 });
    };
    this.busy.fill(0);
    const queue = this.tasks.filter((task) => task.stage === 'queue').sort((a, b) => a.order - b.order);
    for (const task of this.tasks) {
      if (task.stage === 'spare') continue;
      moving = true;
      if (task.stage === 'queue') {
        const [x, y] = this.spot(QUEUE);
        const place = queue.indexOf(task);
        const goal = y + (place - (queue.length - 1) / 2) * this.radius * 0.62;
        task.x += (x - task.x) * Math.min(1, seconds * 8 * quick);
        task.y += (goal - task.y) * Math.min(1, seconds * 8 * quick);
        task.wait += seconds;
        if (place === 0 && task.wait > 0.5 && claim(PM, task)) Object.assign(task, { stage: 'toPM', wait: 0 });
      } else if (task.stage === 'toPM') go(task, QUEUE, PM, 0.7, 'plan');
      else if (task.stage === 'plan') work(PM, task, 0.8, 'planned');
      else if (task.stage === 'planned') {
        if (claim(ARCHITECT, task)) {
          this.owner[PM] = null;
          task.stage = 'toArchitect';
        }
      } else if (task.stage === 'toArchitect') go(task, PM, ARCHITECT, 0.9, 'split');
      else if (task.stage === 'split') work(ARCHITECT, task, 0.7, 'ready');
      else if (task.stage === 'ready') {
        const free = [FIRST, SECOND].find((agent) => claim(agent, task));
        if (free !== undefined) {
          this.owner[ARCHITECT] = null;
          Object.assign(task, { stage: 'toCode', by: free });
        }
      } else if (task.stage === 'toCode') go(task, ARCHITECT, task.by, 0.9, 'code');
      else if (task.stage === 'code') work(task.by, task, 2.6 + (task.order % 3) * 0.5, 'coded');
      else if (task.stage === 'coded') {
        this.owner[task.by] = null;
        task.stage = 'toMerge';
      } else if (task.stage === 'toMerge') {
        go(task, task.by, MERGE, 0.9, 'leave');
        if (task.stage === 'leave') {
          this.done++;
          if (this.done % 3 === 0) for (const check of this.checks) Object.assign(check, { stage: 'toCheck', wait: 0 });
        }
      } else if (task.stage === 'leave') go(task, MERGE, EXIT, 1.2, 'spare');
    }
    // Every third task, what has come out so far is tested and reviewed.
    for (const check of this.checks) {
      if (check.stage === 'spare') continue;
      moving = true;
      if (check.stage === 'toCheck') go(check, MERGE, check.agent, 1.1, 'check');
      else work(check.agent, check, 2.6, 'spare');
    }
    if (this.watched >= 0) this.busy[this.watched] = 1;
    this.phase = (this.phase ?? 0) + seconds;
    AGENTS.forEach((_, k) => {
      this.glow[k] += (this.busy[k] - this.glow[k]) * Math.min(1, seconds * 7);
      if (this.glow[k] > 0.01) moving = true;
    });
    this.squares.forEach((_, k) => this.paint(k));
    this.discs();
    return moving;
  }
  discs() {
    const gap = this.radius * Math.sqrt(Math.PI / this.disc);
    AGENTS.forEach((agent, k) => {
      const [x, y] = this.spot(k);
      const glow = this.glow[k];
      for (let n = 0; n < this.disc; n++) {
        const [u, v, far] = this.lattice[n];
        // Working: a wave runs from the middle to the rim.
        const wave = this.still ? 0.6 : Math.sin(far * 11 - (this.phase ?? 0) * 9) * 0.5 + 0.5;
        this.set(k * this.disc + n, x + u * this.radius, y + v * this.radius, gap * (0.3 + glow * (0.14 + wave * 0.26)), agent.color);
      }
    });
  }
  paint(k) {
    const task = this.squares[k];
    const first = this.count - this.task * (this.squares.length - k);
    const across = Math.floor(Math.sqrt(this.task));
    const side = this.radius * 0.46;
    const gap = side / across;
    for (let n = 0; n < this.task; n++) {
      const spot = n % (across * across);
      const x = task.x + ((spot % across) + 0.5) * gap - side / 2;
      const y = task.y + (Math.floor(spot / across) + 0.5) * gap - side / 2;
      this.set(first + n, x, y, task.stage === 'spare' ? 0 : gap * 0.72, TASK_INK);
    }
  }
}
