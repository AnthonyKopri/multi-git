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
  dot(700, 390, 18, BRIGHT),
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

/**
 * The moon's shadow: the part of the circle that a copy of it, moved `depth`
 * towards the top right, does not cover. A crescent, thickest at the bottom
 * left, whose horns taper to the rim at the top left and the bottom right.
 */
function crescent(cx, cy, r, depth, fill) {
  const lit = [Math.SQRT1_2, -Math.SQRT1_2]; // towards the light, top right
  const along = [Math.SQRT1_2, Math.SQRT1_2]; // the horns' axis, top left to bottom right
  const half = Math.sqrt(r * r - (depth / 2) ** 2);
  const mid = [cx + (lit[0] * depth) / 2, cy + (lit[1] * depth) / 2];
  const point = (sign) =>
    [mid[0] + sign * along[0] * half, mid[1] + sign * along[1] * half].map((n) => Math.round(n)).join(' ');
  // The rim the long way round, by the bottom left, then back along the edge
  // of the lit circle.
  return `<path fill="${fill}" d="M ${point(-1)} A ${r} ${r} 0 1 0 ${point(1)} A ${r} ${r} 0 0 1 ${point(-1)} Z"/>`;
}

function nightlySvg(source, stars) {
  // Right after the circle, so the arrows are drawn over the shadow and the
  // stars, and the stars over the shadow.
  const circle = /<circle\b[^>]*\/>/.exec(source);
  const attribute = (name) => Number(new RegExp(`\\b${name}="([\\d.]+)"`).exec(circle?.[0] ?? '')?.[1]);
  if (!circle || ![attribute('cx'), attribute('cy'), attribute('r')].every(Number.isFinite)) {
    throw new Error(`${SOURCE} has no <circle cx cy r/> to make into a moon.`);
  }
  const r = attribute('r');
  const shadow = crescent(attribute('cx'), attribute('cy'), r, Math.round(r * 0.36), SHADOW);
  const at = circle.index + circle[0].length;
  return `${source.slice(0, at)}\n  ${[shadow, ...stars].join('\n  ')}${source.slice(at)}`;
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
