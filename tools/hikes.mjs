// Makes data/hikes.json from the published data of https://github.com/okon3/escursioni
//   node tools/hikes.mjs ../escursioni
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const from = path.join(process.argv[2] ?? '../escursioni', 'site/dati');
const open = (name) => gunzipSync(fs.readFileSync(path.join(from, name)));

// The Apennines between Modena, Bologna and Florence, in metres east and north of the centre of that sheet.
const SHEET = 'appennino';
const COLUMNS = 88, ROWS = 108, CELL = 810;
const WEST = -37_800, NORTH = 48_300;
const TRAIL = 215; // One dot for every square this wide that a trail crosses.

const { regions, outings } = JSON.parse(fs.readFileSync(path.join(from, 'uscite.json')));
const region = regions.find(({ id }) => id === SHEET);

/** The heights are written as the difference from what the neighbours suggest, in quarters of a metre. */
function readHeights({ columns, rows }) {
  const bytes = open(`rilievo-${SHEET}.gz`), size = columns * rows;
  const height = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const [x, y] = [i % columns, Math.floor(i / columns)];
    const code = bytes[i] | (bytes[size + i] << 8);
    const step = code & 1 ? -(code + 1) / 2 : code / 2;
    height[i] = step + (x ? height[i - 1] : 0) + (y ? height[i - columns] : 0) - (x && y ? height[i - columns - 1] : 0);
  }
  return height.map((quarters) => quarters / 4);
}

function readTracks() {
  const bytes = open('tracce.gz');
  let at = 0;
  const unsigned = () => {
    for (let value = 0, unit = 1; ; unit *= 128) {
      const byte = bytes[at++];
      value += (byte & 127) * unit;
      if (byte < 128) return value;
    }
  };
  const signed = () => {
    const value = unsigned();
    return value & 1 ? -(value + 1) / 2 : value / 2;
  };
  return outings.map(() =>
    Array.from({ length: unsigned() }, () => {
      let x = 0, y = 0;
      return Array.from({ length: unsigned() }, () => {
        x += signed();
        y += signed();
        signed(); // How high.
        const times = unsigned() / 8;
        unsigned(); // The same, in this season only.
        return { x, y, times };
      });
    }),
  );
}

const relief = readHeights(region);
const heightAt = (x, y) => {
  const column = Math.min(region.columns - 1, Math.max(0, Math.floor((x - region.west) / region.cell)));
  const row = Math.min(region.rows - 1, Math.max(0, Math.floor((y - region.south) / region.cell)));
  return relief[row * region.columns + column];
};
function meanHeight(column, row) {
  const N = 8;
  let sum = 0;
  for (let n = 0; n < N * N; n++) sum += heightAt(WEST + (column + ((n % N) + 0.5) / N) * CELL, NORTH - (row + (Math.floor(n / N) + 0.5) / N) * CELL);
  return sum / (N * N);
}

// One letter for every dot of the ground, from 0 to z: how dark the slope is with the sun in the north-west, and how high.
const letter = (value) => Math.round(Math.min(1, Math.max(0, value)) * 35).toString(36);
let shade = '', height = '';
for (let row = 0; row < ROWS; row++) {
  for (let column = 0; column < COLUMNS; column++) {
    const east = ((meanHeight(column + 0.5, row) - meanHeight(column - 0.5, row)) / CELL) * 6;
    const north = ((meanHeight(column, row - 0.5) - meanHeight(column, row + 0.5)) / CELL) * 6;
    const light = (0.52 * east - 0.52 * north + 0.68) / Math.hypot(east, north, 1);
    shade += letter((0.86 - light) / 1.15);
    height += letter(meanHeight(column, row) / 2100);
  }
}

// The trails: where each dot is, the first hike that went there, how many times, and in which seasons.
const hikes = [], squares = new Map();
readTracks().forEach((lines, k) => {
  const { region: where, month, season } = outings[k];
  if (regions[where] !== region) return;
  const hike = hikes.push({ month, season }) - 1;
  for (const { x, y, times } of lines.flat()) {
    const [column, row] = [(x - WEST) / CELL, (NORTH - y) / CELL];
    if (column < 0 || row < 0 || column >= COLUMNS || row >= ROWS) continue;
    const key = `${Math.floor(x / TRAIL)} ${Math.floor(y / TRAIL)}`;
    if (!squares.has(key)) squares.set(key, { column: 0, row: 0, count: 0, times: 0, seasons: 0, hike });
    const square = squares.get(key);
    square.seasons |= 1 << season;
    square.times = Math.max(square.times, times);
    if (square.hike !== hike) continue;
    square.column += column;
    square.row += row;
    square.count++;
  }
});
const trail = [...squares.values()].flatMap(({ column, row, count, times, seasons, hike }) => [
  Math.round((column / count) * 20), Math.round((row / count) * 20), hike, Math.round(Math.min(9, times)), seasons,
]);

const file = JSON.stringify({ columns: COLUMNS, rows: ROWS, shade, height, months: hikes.map(({ month }) => month), seasons: hikes.map(({ season }) => season), trail });
fs.writeFileSync(new URL('../data/hikes.json', import.meta.url), file);
console.log(`${hikes.length} hikes, ${COLUMNS * ROWS} + ${trail.length / 5} dots, ${Math.round(file.length / 1024)} KB`);
