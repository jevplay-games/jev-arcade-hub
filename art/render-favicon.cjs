// public/favicon.ico (16, 32 and 48px), drawn from public/brand/icon.svg. No browser or package needed.
// usage: node art/render-favicon.cjs [outFile]
const fs = require('node:fs');
const path = require('node:path');

const iconFile = path.resolve(__dirname, '../public/brand/icon.svg');
const outFile = path.resolve(__dirname, '../public/favicon.ico');

// Every edge of the robot snaps to the nearest whole pixel, so nothing is blurred. A detail thinner than a pixel can
// vanish or merge that way; these entries move single edges (robot units -> pixel) to keep it.
const SIZES = {
  // The antenna stem stays, a clear row parts the eyes from the mouth, and the chest slot closes so the feet stay attached.
  16: { x: { 45: 9 }, y: { 35: 9, 39: 10, 42: 11, 47: 11, 58: 11 } },
  32: { x: { 48: 17 }, y: { 60: 25 } }, // an even antenna, and a base line under the chest slot
  48: { x: { 11: 10, 75: 38 }, y: { 65: 38 } }, // gaps beside the arms and the notch between the feet
};

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const nums = (tag, ...names) => names.map((name) => Number(attr(tag, name)));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The straight-edged path commands icon.svg uses; anything else is an error, not a wrong picture.
function polygons(d) {
  const tokens = d.match(/[a-z]|-?[\d.]+/gi), out = [];
  let i = 0, cmd, x = 0, y = 0;
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i])) cmd = tokens[i++];
    if (cmd === 'z') { [x, y] = out.at(-1)[0]; continue; }
    if (!/^[MmHhVv]$/.test(cmd)) throw new Error(`icon.svg: path command ${cmd} is not supported`);
    const rel = cmd === cmd.toLowerCase(), op = cmd.toLowerCase();
    if (op !== 'v') x = Number(tokens[i++]) + (rel ? x : 0);
    if (op !== 'h') y = Number(tokens[i++]) + (rel ? y : 0);
    if (op === 'm') out.push([]);
    out.at(-1).push([x, y]);
  }
  return out;
}

function parseIcon(svg) {
  const [, , , view] = attr(svg, 'viewBox').split(' ').map(Number);
  const plate = svg.match(/<rect\b[^>]*>/)[0];
  const [, inner, body] = svg.match(/<svg\b[^>]*>[\s\S]*?(<svg\b[^>]*>)([\s\S]*?)<\/svg>/);
  const [x, y, w, h] = nums(inner, 'x', 'y', 'width', 'height');
  const [, , vw, vh] = attr(inner, 'viewBox').split(' ').map(Number);
  const scale = Math.min(w / vw, h / vh);
  const shapes = [];
  let group;
  for (const [tag] of body.matchAll(/<[^>]+>/g)) {
    if (tag.startsWith('<g')) group = attr(tag, 'fill');
    else if (tag === '</g>') group = undefined;
    else if (tag.startsWith('<path')) shapes.push({ fill: rgb(attr(tag, 'fill') ?? group), polygons: polygons(attr(tag, 'd')) });
    else throw new Error(`icon.svg: ${tag} is not supported`);
  }
  const [px, py, pw, , rx, stroke] = nums(plate, 'x', 'y', 'width', 'height', 'rx', 'stroke-width');
  if (px !== stroke / 2 || py !== px || pw !== view - stroke) throw new Error('icon.svg: the plate no longer fills the icon');
  return {
    view, shapes, radius: rx + stroke / 2, stroke, fill: rgb(attr(plate, 'fill')), line: rgb(attr(plate, 'stroke')),
    x: (v) => x + (w - vw * scale) / 2 + v * scale, y: (v) => y + (h - vh * scale) / 2 + v * scale,
  };
}

const inside = (polygon, x, y) => polygon.reduce((odd, [ax, ay], i) => {
  const [bx, by] = polygon[(i + 1) % polygon.length];
  return (ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay) ? !odd : odd;
}, false);

// Is the point inside a square with this inset and corner radius?
function rounded(size, inset, radius, x, y) {
  const reach = (v) => Math.max(inset + radius - v, v - (size - inset - radius), 0);
  return Math.min(x, y) > inset && Math.max(x, y) < size - inset && Math.hypot(reach(x), reach(y)) <= radius;
}

// RGBA rows, top first. Outside the rounded plate is transparent; everything else is an opaque colour of icon.svg.
function drawIcon(svg, size) {
  const icon = parseIcon(svg), k = size / icon.view, hint = SIZES[size];
  const snap = (axis, v) => hint[axis][v] ?? Math.round(icon[axis](v) * k);
  const shapes = icon.shapes.map(({ fill, polygons: list }) => ({ fill, list: list.map((p) => p.map(([x, y]) => [snap('x', x), snap('y', y)])) }));
  const line = Math.max(1, Math.round(icon.stroke * k)), radius = icon.radius * k;
  const out = Buffer.alloc(size * size * 4);
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const x = col + 0.5, y = row + 0.5;
    if (!rounded(size, 0, radius, x, y)) continue;
    let color = rounded(size, line, radius - line, x, y) ? icon.fill : icon.line;
    for (const { fill, list } of shapes) if (list.some((p) => inside(p, x, y))) color = fill;
    out.set([...color, 255], (row * size + col) * 4);
  }
  return out;
}

// One ICO image: a 32-bit BMP (rows bottom first, BGRA) and the 1-bit mask older readers use for transparency.
function bitmap(rgba, size) {
  const head = Buffer.alloc(40), pixels = Buffer.alloc(size * size * 4), stride = Math.ceil(size / 32) * 4, mask = Buffer.alloc(stride * size);
  head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8);
  head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(pixels.length + mask.length, 20);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b, a] = rgba.subarray(((size - 1 - y) * size + x) * 4);
    pixels.set([b, g, r, a], (y * size + x) * 4);
    if (!a) mask[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return Buffer.concat([head, pixels, mask]);
}

function faviconIco(svg = fs.readFileSync(iconFile, 'utf8')) {
  const sizes = Object.keys(SIZES).map(Number), images = sizes.map((size) => bitmap(drawIcon(svg, size), size));
  const dir = Buffer.alloc(6 + 16 * sizes.length);
  dir.writeUInt16LE(1, 2); dir.writeUInt16LE(sizes.length, 4);
  let offset = dir.length;
  sizes.forEach((size, i) => {
    const at = 6 + 16 * i;
    dir[at] = size; dir[at + 1] = size;
    dir.writeUInt16LE(1, at + 4); dir.writeUInt16LE(32, at + 6);
    dir.writeUInt32LE(images[i].length, at + 8); dir.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  return Buffer.concat([dir, ...images]);
}

module.exports = { faviconIco };
if (require.main === module) {
  const file = path.resolve(process.argv[2] ?? outFile);
  fs.writeFileSync(file, faviconIco());
  console.log('rendered', file);
}
