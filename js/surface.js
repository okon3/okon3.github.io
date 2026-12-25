// A measured surface: 192 × 64 heights.
export const COLS = 192;
export const ROWS = 64;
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
  const size = pen.measureText(word);
  const inked = size.actualBoundingBoxRight + size.actualBoundingBoxLeft;
  const tall = size.actualBoundingBoxAscent + size.actualBoundingBoxDescent;
  const [marginX, marginY] = [0.045, 0.15];
  const scaleX = (canvas.width * (1 - marginX * 2)) / inked;
  const scaleY = (canvas.height * (1 - marginY * 2)) / tall;
  const left = canvas.width * marginX;
  pen.setTransform(scaleX, 0, 0, scaleY, left + size.actualBoundingBoxLeft * scaleX, canvas.height * marginY + size.actualBoundingBoxAscent * scaleY);
  pen.fillText(word, 0, 0);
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

  let before = 0;
  const letters = [...word].map((letter, at) => {
    const after = pen.measureText(word.slice(0, at + 1)).width;
    const middle = (before + after) / 2;
    before = after;
    return { letter, at: (left + middle * scaleX) / canvas.width };
  });
  return { heights, letters };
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
    this.clock = 0;
  }

  /** `noise` goes from 0, only the word, to 1, only noise. `risen` goes from 0, flat, to 1. */
  tick(seconds, noise, risen) {
    this.clock += seconds;
    const t = this.clock;
    for (let row = 0, i = 0; row < ROWS; row++) {
      const v = row / COLS;
      for (let col = 0; col < COLS; col++, i++) {
        const u = col / COLS;
        const a = Math.sin(u * 17 + t * 0.21 + 2.2 * Math.sin(v * 13 - t * 0.13));
        const b = Math.sin(v * 31 - t * 0.17 + 1.7 * Math.sin(u * 11 + t * 0.1));
        const c = Math.sin((u + v) * 43 + a * 1.3) * Math.sin((u - v) * 37 - b);
        const rough = 0.42 + a * 0.2 + b * 0.17 + c * 0.17;
        this.height[i] = mix(this.word[i], rough, noise) * risen;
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
