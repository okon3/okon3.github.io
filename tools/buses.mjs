// Makes data/buses.json from the published data of https://github.com/okon3/eccolo
//   node tools/buses.mjs ../eccolo
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const from = path.resolve(process.argv[2] ?? '../eccolo', 'site');
const code = (name) => import(pathToFileURL(path.join(from, 'js', name)));
const open = (name) => {
  const bytes = fs.readFileSync(path.join(from, 'data', name));
  return new Uint8Array(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes);
};
const [{ readRoads }, { Timetable }, { Router, WALK }] = await Promise.all(['roads.js', 'timetable.js', 'router.js'].map(code));

// Bologna, in metres east and north of Piazza Maggiore, at half past eight on an ordinary school day.
const SIDE = 14_400, WEST = -7400, SOUTH = -6300;
const LEAVE = 8.5 * 3600, LAST = 45 * 60;
const ROAD = 50; // One dot for every square this wide that a bus crosses.
const UNIT = 10; // Metres, and seconds.

const network = JSON.parse(fs.readFileSync(path.join(from, 'data/network.json')));
const X = Float32Array.from(network.stops.x), Y = Float32Array.from(network.stops.y);
const links = readRoads(open('roads.pack'))(X, Y);
const timetable = new Timetable(open('timetable.pack'));
const day = network.kinds.indexOf('S', 7);
const plan = timetable.day(day, links);
const inside = (x, y) => x > WEST && x < WEST + SIDE && y > SOUTH && y < SOUTH + SIDE;

// Every bus that moves in the area in those minutes, stop by stop.
const trips = new Map(), used = new Set();
for (let c = 0; c < plan.count; c++) {
  const [a, b] = [plan.from[c], plan.to[c]];
  if (plan.depart[c] < LEAVE || plan.arrive[c] > LEAVE + LAST || !inside(X[a], Y[a]) || !inside(X[b], Y[b])) continue;
  if (!trips.has(plan.trip[c])) trips.set(plan.trip[c], []);
  trips.get(plan.trip[c]).push(c);
}

/** Each number as the difference from the one before: smaller to download. */
const steps = (list) => list.map((value, n) => value - (n ? list[n - 1] : 0));

// Roads, as dots. Each remembers the two stops it lies between and how far along it is.
const squares = new Map();
for (let link = 0; link < links.count; link++) {
  const points = Array.from({ length: links.first[link + 1] - links.first[link] }, (_, n) => {
    const at = (links.first[link] + n) * 2;
    return [links.points[at], links.points[at + 1]];
  });
  const parts = points.slice(1).map(([x, y], n) => Math.hypot(x - points[n][0], y - points[n][1]));
  const length = parts.reduce((a, b) => a + b, 0);
  let gone = 0;
  parts.forEach((step, n) => {
    for (let s = 0; s < step; s += 12) {
      const [x, y] = [0, 1].map((axis) => points[n][axis] + ((points[n + 1][axis] - points[n][axis]) * s) / step);
      if (!inside(x, y)) continue;
      const key = `${Math.floor(x / ROAD)} ${Math.floor(y / ROAD)}`;
      if (!squares.has(key)) squares.set(key, { x: 0, y: 0, count: 0, on: new Map() });
      const square = squares.get(key);
      square.x += x;
      square.y += y;
      square.count++;
      square.on.set(link, (gone + s) / length);
    }
    gone += step;
  });
}
// Where several pieces of road overlap, keep the one the buses reach first, on average.
const router = new Router(timetable, links, X, Y);
const wait = new Float32Array(links.count);
const middle = [...X.keys()].filter((i) => Math.hypot(X[i], Y[i]) < 5000);
for (let n = 0; n < 60; n++) {
  const { minutes } = router.reach(day, middle[Math.floor((n * middle.length) / 60)], LEAVE);
  for (let link = 0; link < links.count; link++) wait[link] += Math.min(60, Math.max(minutes[links.from[link]], minutes[links.to[link]]));
}
const pieces = new Map();
for (const { x, y, count, on } of squares.values()) {
  const [link, along] = [...on].reduce((best, next) => (wait[next[0]] < wait[best[0]] ? next : best));
  const [a, b] = [links.from[link], links.to[link]];
  if (!inside(X[a], Y[a]) || !inside(X[b], Y[b])) continue;
  if (!pieces.has(link)) pieces.set(link, []);
  pieces.get(link).push([x / count, y / count, along]);
}
for (const list of trips.values()) for (const c of list) used.add(plan.from[c]).add(plan.to[c]);
for (const link of pieces.keys()) used.add(links.from[link]).add(links.to[link]);

const stops = [...used].sort((a, b) => X[a] - X[b]);
const number = new Map(stops.map((stop, n) => [stop, n]));
const across = (x) => Math.round((x - WEST) / UNIT), down = (y) => Math.round((SOUTH + SIDE - y) / UNIT);

// Buses that make the same stops share one row: the stops, then for each bus the wait between one stop and the next.
const rows = new Map();
for (const list of trips.values()) {
  const route = [number.get(plan.from[list[0]]), ...list.map((c) => number.get(plan.to[c]))];
  const times = [plan.depart[list[0]], ...list.map((c) => plan.arrive[c])].map((time) => Math.round((time - LEAVE) / UNIT));
  const key = route.join();
  if (!rows.has(key)) rows.set(key, [route]);
  rows.get(key).push(steps(times));
}
const names = [...new Set(stops.map((stop) => network.words[network.stops.name[stop]]))];
const file = JSON.stringify({
  side: SIDE / UNIT,
  walk: WALK,
  last: LAST / 60,
  x: steps(stops.map((stop) => across(X[stop]))),
  y: stops.map((stop) => down(Y[stop])),
  name: stops.map((stop) => names.indexOf(network.words[network.stops.name[stop]])),
  names,
  buses: [...rows.values()],
  // Between which stops, then hundredths of the way, x and y of each dot. x and y start from the first stop.
  roads: [...pieces].map(([link, dots]) => {
    const [a, b] = [links.from[link], links.to[link]];
    const line = dots.sort((one, two) => one[2] - two[2]);
    const [along, x, y] = [line.map((dot) => Math.round(dot[2] * 100)), steps([across(X[a]), ...line.map((dot) => across(dot[0]))]), steps([down(Y[a]), ...line.map((dot) => down(dot[1]))])];
    return [number.get(a), number.get(b), ...line.flatMap((_, n) => [along[n], x[n + 1], y[n + 1]])];
  }),
});
fs.writeFileSync(new URL('../data/buses.json', import.meta.url), file);
const dots = [...pieces.values()].reduce((sum, list) => sum + list.length, 0);
console.log(`day ${day} from ${network.first}, ${stops.length} stops, ${trips.size} buses in ${rows.size} rows, ${dots} dots on the roads, ${Math.round(file.length / 1024)} KB`);
