// A measured surface: 12,288 heights, always. Wide on a computer, tall on a phone, where a word takes two lines.
const upright = matchMedia('(max-width: 52rem) and (orientation: portrait)');
export const TALL = upright.matches;
// Turning a tablet asks for the other shape. Paper has a shape of its own, and that's no reason to start again.
upright.addEventListener('change', () => matchMedia('print').matches || location.reload());
export const COLS = TALL ? 96 : 192;
export const ROWS = TALL ? 128 : 64;
export const COUNT = COLS * ROWS;

export const mix = (a, b, t) => a + (b - a) * t;

/** Two triangles for every square of the grid. */
export const triangles = (() => {
  const list = new Uint16Array((COLS - 1) * (ROWS - 1) * 6);
  let n = 0;
  for (let row = 0; row < ROWS - 1; row++) {
    for (let col = 0; col < COLS - 1; col++) {
      const at = row * COLS + col;
      list.set([at, at + 1, at + COLS, at + 1, at + COLS + 1, at + COLS], n);
      n += 6;
    }
  }
  return list;
})();

/** A word turned into hills, and where each letter stands (0 to 1, left to right). */
export function relief(word, font) {
  const fine = 6;
  const canvas = document.createElement('canvas');
  canvas.width = COLS * fine;
  canvas.height = ROWS * fine;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.font = `900 400px ${font}`;
  const half = word.length / 2;
  const lines = TALL ? [word.slice(0, half), word.slice(half)] : [word];
  const [marginX, marginY, between] = TALL ? [0.05, 0.07, 0.07] : [0.045, 0.15, 0];
  const left = canvas.width * marginX;
  const each = (canvas.height * (1 - marginY * 2 - between * (lines.length - 1))) / lines.length;
  const letters = lines.map((line, k) => {
    const size = pen.measureText(line);
    const scaleX = (canvas.width - left * 2) / (size.actualBoundingBoxRight + size.actualBoundingBoxLeft);
    const scaleY = each / (size.actualBoundingBoxAscent + size.actualBoundingBoxDescent);
    const top = canvas.height * marginY + k * (each + canvas.height * between);
    const start = left + size.actualBoundingBoxLeft * scaleX;
    pen.setTransform(scaleX, 0, 0, scaleY, start, top + size.actualBoundingBoxAscent * scaleY);
    pen.fillText(line, 0, 0);
    let before = 0;
    return [...line].map((letter, at) => {
      const after = pen.measureText(line.slice(0, at + 1)).width;
      const middle = (before + after) / 2;
      before = after;
      return { letter, at: (start + middle * scaleX) / canvas.width };
    });
  });
  const pixels = pen.getImageData(0, 0, canvas.width, canvas.height).data;
  const heights = new Float32Array(COUNT);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      heights[Math.floor(y / fine) * COLS + Math.floor(x / fine)] += pixels[(y * canvas.width + x) * 4 + 3] / 255 / fine / fine;
    }
  }
  // Steep near the edge, rounded on top: a hill, not a step.
  const steep = blur(heights, 1), round = blur(heights, 4);
  for (let i = 0; i < COUNT; i++) heights[i] = steep[i] * 0.42 + round[i] * 0.72;
  // Letters one above the other share their columns.
  const [first, ...others] = letters;
  return { heights, letters: first.map(({ letter, at }, k) => ({ letter: [letter, ...others.map((line) => line[k].letter)].join(' + '), at })) };
}

function blur(source, radius) {
  let from = Float32Array.from(source);
  for (let pass = 0; pass < 6; pass++) {
    const to = new Float32Array(COUNT);
    const [step, length] = pass % 2 ? [COLS, ROWS] : [1, COLS];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const at = pass % 2 ? row : col;
        let sum = 0;
        for (let k = -radius; k <= radius; k++) if (at + k >= 0 && at + k < length) sum += from[row * COLS + col + k * step];
        to[row * COLS + col] = sum / (radius * 2 + 1);
      }
    }
    from = to;
  }
  return from;
}

export class Surface {
  constructor() {
    this.height = new Float32Array(COUNT);
    this.word = new Float32Array(COUNT);
    this.rough = new Float32Array(COUNT);
    this.clock = 0;
    this.refreshed = -1;
  }

  /** `noise` goes from 0, only the word, to 1, only noise. `risen` goes from 0, flat, to 1. */
  tick(seconds, noise, risen) {
    this.clock += seconds;
    if (this.clock - this.refreshed > 0.04) this.refresh();
    for (let i = 0; i < COUNT; i++) this.height[i] = mix(this.word[i], this.rough[i], noise) * risen;
  }

  /** The ground shifts so slowly that not every frame needs a new one. */
  refresh() {
    const t = (this.refreshed = this.clock);
    const across = Float32Array.from({ length: COLS }, (_, col) => 1.7 * Math.sin((col / COLS) * 11 + t * 0.1));
    for (let row = 0, i = 0; row < ROWS; row++) {
      const v = row / COLS;
      const down = 2.2 * Math.sin(v * 13 - t * 0.13);
      for (let col = 0; col < COLS; col++, i++) {
        const u = col / COLS;
        const a = Math.sin(u * 17 + t * 0.21 + down);
        const b = Math.sin(v * 31 - t * 0.17 + across[col]);
        const c = Math.sin((u + v) * 43 + a * 1.3) * Math.sin((u - v) * 37 - b);
        this.rough[i] = 0.42 + a * 0.2 + b * 0.17 + c * 0.17;
      }
    }
  }

  /**
   * Puts every point on screen. `pitch` is a quarter turn when seen from above.
   * `into` gets x, y, depth and height for each point.
   */
  project(camera, into) {
    const { x, y, scale, yaw, pitch, relief: lift, bend, stretch } = camera;
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    for (let row = 0, i = 0, o = 0; row < ROWS; row++) {
      const v = ((ROWS / 2 - 0.5 - row) / (COLS - 1)) * stretch;
      for (let col = 0; col < COLS; col++, i++, o += 4) {
        const u = col / (COLS - 1) - 0.5;
        const z = (this.height[i] - 0.3) * lift;
        const side = u * cy - v * sy, away = u * sy + v * cy;
        const depth = away * cp - z * sp;
        const near = 1 / (1 + depth * bend);
        into[o] = x + side * scale * near;
        into[o + 1] = y - (away * sp + z * cp) * scale * near;
        into[o + 2] = depth * 0.5;
        into[o + 3] = this.height[i];
      }
    }
  }
}
