// Arrangements of the same dots. Each scene fills x, y, r and color for every dot, in CSS pixels.
import { COLS, ROWS } from './surface.js';

const WHITE = rgb('#ffffff');
const NAVY = rgb('#23305c');
const LAMP = rgb('#ffe99c');
const LAMP_HEART = rgb('#fff8d6');
const LAMP_OFF = rgb('#2b6880');

export function rgb(hex) {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
}

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** The same "random" numbers on every visit, so the drawing never changes. */
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
    this.color.set(color, i * 3);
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
    this.tall = narrow ? room.chart - 90 : height * 0.5;
  }
  update(surface) {
    const sums = new Float32Array(COLS);
    for (let i = 0; i < this.count; i++) sums[i % COLS] += Math.max(0, surface.height[i]);
    const r = Math.min(4, this.step * 0.44);
    for (let i = 0; i < this.count; i++) {
      const col = i % COLS;
      const up = ROWS - Math.floor(i / COLS) - 0.5;
      this.x[i] = this.left + col * this.step;
      this.y[i] = this.base - (up / ROWS) * (sums[col] / ROWS) * this.tall * 1.55;
      this.r[i] = r;
    }
  }
}

// ---- MapCrafters: a sheet being read ----

export const SIZE = 11;
export const TERRAINS = ['empty', 'forest', 'village', 'farm', 'water', 'monster'];
const TERRAIN_COLOR = {
  empty: rgb('#aebbd0'),
  forest: rgb('#2c7d4c'),
  village: rgb('#b8402c'),
  farm: rgb('#e0a93a'),
  water: rgb('#2c72b8'),
  monster: rgb('#70409c'),
  mountain: rgb('#46201a'),
  doubt: rgb('#ffd93b'),
};
// The symbols are the ones MapCrafters itself uses.
const SYMBOLS = {
  forest: 'M12 3a4.2 4.2 0 0 1 0 8.4A4.2 4.2 0 0 1 12 3Zm0 8.4V15M6.5 11a3.6 3.6 0 0 1 0 7.2 3.6 3.6 0 0 1 0-7.2Zm0 7.2V21m11-10a3.6 3.6 0 0 1 0 7.2 3.6 3.6 0 0 1 0-7.2Zm0 7.2V21',
  village: 'M12 4 4 11.5h2.5V20h11v-8.5H20ZM10.300 20v-5h3.400v5',
  farm: 'M4 9.500 9.500 4M4 15 15 4M4 20.500 20.500 4M9 21 20 10M14.500 21 20 15.500',
  water: 'M3 7.500q2.250-3 4.500 0t4.500 0 4.500 0 4.500 0M3 12.500q2.250-3 4.500 0t4.500 0 4.500 0 4.500 0M3 17.500q2.250-3 4.500 0t4.500 0 4.500 0 4.500 0',
  monster: 'M6.500 8.500 4.500 3.500 9.500 6.200a8 8 0 0 1 5 0l5-2.700-2 5a7.200 7.200 0 1 1-11 0ZM8.500 11.500l2.500 1.500M15.500 11.500 13 13M9 17q3-2 6 0',
  mountain: 'M2.500 19 9 7.500 15.500 19M11.500 11.800 15 6l6.500 13',
};
const LETTER = { '.': 'empty', F: 'forest', V: 'village', A: 'farm', W: 'water', M: 'monster', T: 'mountain' };
const SHEET = `
FF.VVWWW.FF
FFVTVVWW.F.
.FFV.AAWTFF
WWF.AAA.VVF
WW.MA.AVV.F
W.MM.T.V.W.
F..MMA.FFWW
FFAAA.VFFFW
FFTA.VVVF.W
.F..WWVT.MM
FFF.WWW.AAM`.trim().split('\n').flatMap((row) => [...row].map((letter) => LETTER[letter]));

const TILE = 5; // 5 × 5 dots make a square, the others draw its symbol.

export class Cards extends Scene {
  constructor(count) {
    super(count);
    this.each = Math.floor(count / (SIZE * SIZE));
    this.terrain = [...SHEET];
    this.doubt = new Set([10, 43, 51, 77, 111]);
    this.read = -1;
    this.beat = 0;
    this.sampled = {};
    for (const [terrain, path] of Object.entries(SYMBOLS)) this.sampled[terrain] = sample(path, this.each - TILE * TILE);
  }
  layout({ width, height, narrow, room }) {
    const side = narrow ? Math.min(width - 32, room.cards - 36) : Math.min(height * 0.84, width * 0.5);
    this.box = { x: narrow ? (width - side) / 2 : width * 0.045, y: narrow ? 20 : (height - side) / 2, side };
    this.cell = side / SIZE;
    for (let at = 0; at < SIZE * SIZE; at++) this.fill(at);
    for (let i = this.each * SIZE * SIZE; i < this.count; i++) this.set(i, this.box.x, this.box.y, 0, NAVY);
  }
  /** Cells before `limit` have been read; the others are still pencil marks. */
  readTo(limit) {
    if (limit === this.read) return false;
    const [from, to] = [Math.min(limit, this.read), Math.max(limit, this.read)];
    this.read = limit;
    for (let at = Math.max(0, from); at < Math.min(SIZE * SIZE, to + 1); at++) this.fill(at);
    return true;
  }
  /** Settles a doubt, or moves to the next terrain. */
  press(at) {
    if (this.terrain[at] === 'mountain') return;
    if (this.doubt.has(at)) this.doubt.delete(at);
    else this.terrain[at] = TERRAINS[(TERRAINS.indexOf(this.terrain[at]) + 1) % TERRAINS.length];
    this.fill(at);
  }
  /** Once the sheet is read, the squares it isn't sure about swell three times to ask for an answer. */
  beckon(seconds) {
    if (this.beat >= 3) return false;
    this.beat = Math.min(3, this.beat + seconds * 0.8);
    for (const at of this.doubt) this.fill(at);
    return true;
  }
  /** One point for every forest on the edge of the map. */
  points() {
    return this.terrain.filter((terrain, at) => {
      const row = Math.floor(at / SIZE), column = at % SIZE;
      return at < this.read && !this.doubt.has(at) && terrain === 'forest' && (row % (SIZE - 1) === 0 || column % (SIZE - 1) === 0);
    }).length;
  }
  first(at) {
    // Columns first, so the crowd comes in from the left and leaves to the right.
    return ((at % SIZE) * SIZE + Math.floor(at / SIZE)) * this.each;
  }
  fill(at) {
    const { cell, box } = this;
    const terrain = this.terrain[at];
    const read = at < this.read;
    const left = box.x + (at % SIZE) * cell;
    const top = box.y + Math.floor(at / SIZE) * cell;
    const first = this.first(at);
    const symbol = this.sampled[terrain];
    const roll = dice(at * 31 + 5);
    const [lean, grow, dx, dy] = [(roll() - 0.5) * 0.3, 0.86 + roll() * 0.2, (roll() - 0.5) * 2.4, (roll() - 0.5) * 2.4];
    const place = (i, [gx, gy], shake, r, color) => {
      const [u, v] = [(gx - 12) * grow, (gy - 12) * grow];
      const wobble = () => (roll() - 0.5) * shake;
      const x = u * Math.cos(lean) - v * Math.sin(lean) + dx + 12 + wobble();
      const y = u * Math.sin(lean) + v * Math.cos(lean) + dy + 12 + wobble();
      this.set(i, left + (x / 24) * cell, top + (y / 24) * cell, r, color);
    };

    const doubt = this.doubt.has(at);
    const tiles = TILE * TILE;
    const color = doubt ? TERRAIN_COLOR.doubt : TERRAIN_COLOR[terrain];
    const swell = doubt ? 1 + 0.32 * Math.max(0, Math.sin(this.beat * 2 * Math.PI)) : 1;
    const gap = (cell * 0.95 * swell) / TILE;
    const inset = (cell - gap * TILE) / 2;
    for (let n = 0; n < tiles; n++) {
      if (read) {
        const x = left + inset + ((n % TILE) + 0.5) * gap;
        const y = top + inset + (Math.floor(n / TILE) + 0.5) * gap;
        this.set(first + n, x, y, gap * (terrain === 'empty' && !doubt ? 0.14 : 0.64), color);
      } else {
        // The printed grid: one side along the top, one on the right.
        const along = (n / tiles) * 2;
        const [x, y] = along < 1 ? [along, 0] : [1, along - 1];
        this.set(first + n, left + x * cell, top + y * cell, cell * 0.014, NAVY);
      }
    }
    const mark = read && !doubt ? WHITE : NAVY;
    for (let n = tiles; n < this.each; n++) {
      if (symbol) place(first + n, symbol[n - tiles], 0.9, cell * (read ? 0.036 : 0.028), mark);
      else this.set(first + n, left + cell / 2, top + cell / 2, 0, mark);
    }
  }
}

function sample(path, count) {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.setAttribute('d', path);
  const length = line.getTotalLength();
  return Array.from({ length: count }, (_, n) => {
    const { x, y } = line.getPointAtLength(((n + 0.5) / count) * length);
    return [x, y];
  });
}

// ---- Tutti da me: doorbells that light up ----

export const GUESTS = [
  { name: 'Luca', brings: 'the table' },
  { name: 'Giulia', brings: 'lasagne' },
  { name: 'Marta and Teo', brings: 'red wine' },
  { name: 'Nina', brings: 'bread' },
  { name: 'Paolo', brings: 'plates and glasses' },
  { name: 'Sara', brings: 'dessert' },
  { name: 'Ahmed', brings: 'ice' },
  { name: 'Elena', brings: 'olives' },
];

export class Dinner extends Scene {
  constructor(count) {
    super(count);
    this.each = Math.floor(count / GUESTS.length);
    this.lit = GUESTS.map(() => false);
  }
  layout({ width, height, narrow, room }) {
    const columns = 2;
    const rows = GUESTS.length / columns;
    const box = narrow
      ? { x: 16, y: 20, width: width - 32, height: room.dinner - 40 }
      : { x: width * 0.45, y: height * 0.1, width: width * 0.51, height: height * 0.8 };
    const gutter = narrow ? 12 : height * 0.03;
    const wide = (box.width - gutter) / columns;
    const tall = (box.height - gutter * (rows - 1)) / rows;
    this.plates = GUESTS.map((_, k) => ({
      x: box.x + Math.floor(k / rows) * (wide + gutter),
      y: box.y + (k % rows) * (tall + gutter),
      width: wide,
      height: tall,
    }));
    const across = Math.ceil(Math.sqrt((this.each * wide) / tall));
    const down = Math.floor(this.each / across);
    this.grid = { across, down, gapX: wide / across, gapY: tall / down };
    GUESTS.forEach((_, k) => this.fill(k));
    for (let i = this.each * GUESTS.length; i < this.count; i++) this.set(i, box.x, box.y, 0, LAMP_OFF);
  }
  light(k, on) {
    if (this.lit[k] === on) return false;
    this.lit[k] = on;
    this.fill(k);
    return true;
  }
  fill(k) {
    const { across, down, gapX, gapY } = this.grid;
    const plate = this.plates[k];
    const gap = Math.max(gapX, gapY);
    for (let n = 0; n < this.each; n++) {
      const spot = n % (across * down);
      const [column, row] = [spot % across, Math.floor(spot / across)];
      const u = ((column + 0.5) / across) * 2 - 1;
      const v = ((row + 0.5) / down) * 2 - 1;
      // A bulb behind plastic: full in the middle, thinning towards the rim.
      const glow = 1 - clamp((Math.abs(u) ** 3 + Math.abs(v) ** 3) ** (1 / 3));
      const r = this.lit[k] ? gap * (0.3 + 0.52 * clamp(glow * 2.6)) : gap * 0.36;
      const warm = clamp((glow - 0.12) * 2.2);
      const color = this.lit[k] ? LAMP.map((c, at) => c + (LAMP_HEART[at] - c) * warm) : LAMP_OFF;
      this.set(k * this.each + n, plate.x + (column + 0.5) * gapX, plate.y + (row + 0.5) * gapY, r, color);
    }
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
