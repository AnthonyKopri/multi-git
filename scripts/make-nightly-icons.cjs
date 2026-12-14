'use strict';

// Draws the nightly build's icons from the regular one: the same logo, its
// circle turned into a moon with a crescent of shadow, in a sky of stars. Run
// it after changing the logo:
//
//   npx electron scripts/make-nightly-icons.cjs
//
// It writes docs/images/nightly/, which scripts/nightly.cjs copies over the
// regular icons when a nightly is built. The arrows and the circle come from
// docs/images/multi-git_icon.svg unchanged; the shadow and the stars are added
// behind the arrows, so the nightly reads as the same app.
//
// Electron does the drawing because it is already a dependency and draws SVG
// the way Chromium does. Fills are solid colours, with no gradients, filters or
// opacity, so whatever converts the SVG for the macOS build draws it the same.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'docs', 'images', 'multi-git_icon.svg');
const OUTPUT = path.join(ROOT, 'docs', 'images', 'nightly');

// On the 2048-unit canvas of the source, whose circle is centred at 1024 with
// radius 819. Every star sits clear of the arrows (x 594-1453, y 530-1518).
const BRIGHT = '#F1F0FF';
const MID = '#C4C3F7';
const DIM = '#8C8BDD';

/** A four-pointed sparkle: concave sides, points on the axes. */
function sparkle(cx, cy, r, fill) {
  return (
    `<path fill="${fill}" d="M ${cx} ${cy - r} Q ${cx} ${cy} ${cx + r} ${cy} ` +
    `Q ${cx} ${cy} ${cx} ${cy + r} Q ${cx} ${cy} ${cx - r} ${cy} Q ${cx} ${cy} ${cx} ${cy - r} Z"/>`
  );
}

function dot(cx, cy, r, fill) {
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
}

/** The sky for 64 px and up, where small specks still show. */
const DETAILED = [
  sparkle(1500, 470, 100, BRIGHT),
  sparkle(560, 1180, 70, MID),
  sparkle(1420, 1470, 58, MID),
  dot(590, 400, 18, BRIGHT),
  dot(890, 300, 11, MID),
  dot(1170, 320, 15, MID),
  dot(430, 760, 13, DIM),
  dot(330, 1010, 17, MID),
  dot(300, 1230, 10, DIM),
  dot(460, 1430, 12, DIM),
  dot(760, 1660, 16, MID),
  dot(1010, 1730, 10, DIM),
  dot(1260, 1710, 13, BRIGHT),
  dot(1580, 1290, 11, DIM),
  dot(1700, 1050, 16, MID),
  dot(1640, 790, 12, DIM),
  dot(1780, 880, 10, DIM)
];

/** The sky for 16-48 px: fewer, larger stars, which survive the shrinking. */
const SMALL = [sparkle(1500, 500, 170, BRIGHT), sparkle(560, 1330, 125, MID)];

/** The circle's own purple, #3B3E8D, darkened. */
const SHADOW = '#292B6A';

/** Towards the light: the top left, so the shadow falls to the bottom right. */
const LIGHT = [-Math.SQRT1_2, -Math.SQRT1_2];

/** How far the lit disc is moved off the moon, as a share of its radius. */
const SHADOW_DEPTH = 0.36;

const round = (n) => Math.round(n * 10) / 10;

/**
 * The moon's shadow: the part of the circle that a copy of it, moved `depth`
 * towards the light, does not cover. A crescent, thickest on the side away
 * from the light, whose horns taper to the rim across that line.
 */
function crescent(cx, cy, r, depth, fill) {
  const along = [-LIGHT[1], LIGHT[0]]; // the horns' axis, across the light
  const half = Math.sqrt(r * r - (depth / 2) ** 2);
  const mid = [cx + (LIGHT[0] * depth) / 2, cy + (LIGHT[1] * depth) / 2];
  const horn = (sign) => [mid[0] + sign * along[0] * half, mid[1] + sign * along[1] * half];
  const [start, end] = [horn(-1), horn(1)];

  // SVG's sweep flag: 1 when the arc turns the way the angle grows in its
  // y-down coordinates, which is when start, via, end make a positive turn.
  const sweep = (from, via, to) =>
    (via[0] - from[0]) * (to[1] - via[1]) - (via[1] - from[1]) * (to[0] - via[0]) > 0 ? 1 : 0;
  const dark = (x, y) => [x - LIGHT[0] * r, y - LIGHT[1] * r];
  const rim = sweep(start, dark(cx, cy), end);
  const edge = sweep(end, dark(cx + LIGHT[0] * depth, cy + LIGHT[1] * depth), start);
  const at = (point) => point.map(round).join(' ');

  // The rim the long way round, by the dark side, then back along the edge of
  // the lit disc.
  return `<path fill="${fill}" d="M ${at(start)} A ${r} ${r} 0 1 ${rim} ${at(end)} A ${r} ${r} 0 0 ${edge} ${at(start)} Z"/>`;
}

function nightlySvg(source, stars) {
  // Right after the circle, so the arrows are drawn over the shadow and the
  // stars, and the stars over the shadow.
  const circle = /<circle\b[^>]*\/>/.exec(source);
  const close = source.lastIndexOf('</svg>');
  const attribute = (name) => Number(new RegExp(`\\b${name}="([\\d.]+)"`).exec(circle?.[0] ?? '')?.[1]);
  if (!circle || close < 0 || ![attribute('cx'), attribute('cy'), attribute('r')].every(Number.isFinite)) {
    throw new Error(`${SOURCE} has no <circle cx cy r/> to make into a moon.`);
  }
  const r = attribute('r');
  const depth = Math.round(r * SHADOW_DEPTH);
  const shadow = crescent(attribute('cx'), attribute('cy'), r, depth, SHADOW);

  // The arrows are centred on the circle. Moved by half the shadow's depth
  // towards the light, they are centred on its lit part, where the eye puts
  // the middle of a moon.
  const shift = [LIGHT[0], LIGHT[1]].map((n) => round((n * depth) / 2)).join(' ');
  const at = circle.index + circle[0].length;
  // The arrows go in as they are, byte for byte.
  const arrows = source.slice(at, close).trim();
  return (
    `${source.slice(0, at)}\n  ${[shadow, ...stars].join('\n  ')}\n` +
    `  <g transform="translate(${shift})">\n  ${arrows}\n  </g>\n${source.slice(close)}`
  );
}

/** An .ico whose entries are PNGs, as Windows has read since Vista. */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...pngs.map((png) => png.data)]);
}

async function render(window, svg, size) {
  const dataUrl = await window.webContents.executeJavaScript(`
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = ${size};
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, ${size}, ${size});
        resolve(canvas.toDataURL('image/png'));
      };
      image.onerror = () => reject(new Error('The SVG did not load.'));
      image.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
    })`);
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

async function main() {
  const { app, BrowserWindow } = require('electron');
  await app.whenReady();
  const window = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await window.loadURL('about:blank');

  const source = fs.readFileSync(SOURCE, 'utf8').replace(/\r\n/g, '\n');
  const detailed = nightlySvg(source, DETAILED);
  const small = nightlySvg(source, SMALL);

  fs.mkdirSync(OUTPUT, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT, 'multi-git_icon.svg'), detailed);
  fs.writeFileSync(path.join(OUTPUT, 'multi-git-logo.png'), await render(window, detailed, 512));

  const entries = [];
  for (const size of [16, 24, 32, 48, 64, 128, 256]) {
    entries.push({ size, data: await render(window, size <= 48 ? small : detailed, size) });
  }
  fs.writeFileSync(path.join(OUTPUT, 'multi-git-logo.ico'), ico(entries));

  console.log(`Wrote ${path.relative(ROOT, OUTPUT)}: multi-git_icon.svg, multi-git-logo.png, multi-git-logo.ico`);
  app.quit();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
