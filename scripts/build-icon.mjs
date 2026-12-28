// Draws the app icon: a cream "c" ring on evergreen with the lime signal dot in its opening.
// Run with `node scripts/build-icon.mjs`; writes assets/icon.png, favicon.png and icon.svg.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const bg = [0x0e, 0x2b, 0x22];
const ring = [0xff, 0xfc, 0xf6];
const dot = [0xcd, 0xeb, 0x5a];
// All geometry is in a 1024 box and scaled down for smaller sizes.
const R = 268; // ring centre-line radius
const T = 92; // ring thickness
const GAP = (46 * Math.PI) / 180; // half of the opening, measured from 3 o'clock
const DOT = 58;

function colourAt(x, y) {
  const dx = x - 512;
  const dy = y - 512;
  if (Math.hypot(dx - R, dy) <= DOT) return dot;
  const angle = Math.abs(Math.atan2(dy, dx));
  if (angle >= GAP) return Math.abs(Math.hypot(dx, dy) - R) <= T / 2 ? ring : bg;
  // Rounded ends of the ring.
  const capX = R * Math.cos(GAP);
  const capY = R * Math.sin(GAP);
  return Math.hypot(dx - capX, Math.abs(dy) - capY) <= T / 2 ? ring : bg;
}

function draw(size) {
  const png = new PNG({ width: size, height: size });
  const scale = 1024 / size;
  const samples = 4;
  for (let py = 0; py < size; py++)
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < samples; sy++)
        for (let sx = 0; sx < samples; sx++) {
          const colour = colourAt(
            (px + (sx + 0.5) / samples) * scale,
            (py + (sy + 0.5) / samples) * scale,
          );
          for (let i = 0; i < 3; i++) sum[i] += colour[i];
        }
      const at = (py * size + px) * 4;
      for (let i = 0; i < 3; i++) png.data[at + i] = Math.round(sum[i] / samples ** 2);
      png.data[at + 3] = 255;
    }
  return PNG.sync.write(png);
}

const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const end = (sign) =>
  `${(512 + R * Math.cos(GAP)).toFixed(1)} ${(512 + sign * R * Math.sin(GAP)).toFixed(1)}`;
writeFileSync('assets/icon.png', draw(1024));
writeFileSync('assets/favicon.png', draw(64));
writeFileSync(
  'assets/icon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" fill="${hex(bg)}"/>
  <path d="M${end(-1)} A${R} ${R} 0 1 0 ${end(1)}" fill="none" stroke="${hex(ring)}" stroke-width="${T}" stroke-linecap="round"/>
  <circle cx="${512 + R}" cy="512" r="${DOT}" fill="${hex(dot)}"/>
</svg>
`,
);
console.log('icon.png 1024, favicon.png 64, icon.svg');
