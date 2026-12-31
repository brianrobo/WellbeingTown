/**
 * Compares images by eye: `sheet` puts images or parts of them on one contact sheet, `colour` prints their mean colour.
 *   node scripts/verify/images.ts sheet [--out=artifacts/sheet.jpg] [--cols=3] [--size=640x640] <image>[@x,y,w,h] ...
 *   node scripts/verify/images.ts colour <image>[@x,y,w,h] ...
 * @x,y,w,h cuts out a part, as fractions of the upright image: photo.jpg@0.25,0.1,0.5,0.4
 * Needs sharp, see scripts/photo/canvas.ts. Sheets made from photos/ show private photos: keep them in artifacts/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { sharp } from '../photo/canvas.ts';

const { values: o, positionals: [mode, ...images] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string', default: 'artifacts/sheet.jpg' }, cols: { type: 'string', default: '3' }, size: { type: 'string', default: '640x640' } } });
if (!['sheet', 'colour'].includes(mode) || !images.length) throw new Error('usage: images.ts sheet|colour <image>[@x,y,w,h] ...');

async function load(arg: string): Promise<Buffer> {
  const m = /^(.+)@([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/.exec(arg), { data, info } = await sharp(m?.[1] ?? arg).rotate().toBuffer({ resolveWithObject: true });
  if (!m) return data;
  const [x, y, w, h] = m.slice(2).map(Number), left = Math.round(x * info.width), top = Math.round(y * info.height);
  return sharp(data).extract({ left, top, width: Math.round((x + w) * info.width) - left, height: Math.round((y + h) * info.height) - top }).toBuffer();
}
const parts = await Promise.all(images.map(load));
if (mode === 'colour') for (const [i, part] of parts.entries()) {
  const c: { mean: number; stdev: number }[] = (await sharp(part).stats()).channels.slice(0, 3);
  console.log(images[i], `#${c.map(v => Math.round(v.mean).toString(16).padStart(2, '0')).join('')}`, 'sd', c.map(v => Math.round(v.stdev)).join());
} else {
  const cols = Number(o.cols), [W, H] = o.size.split('x').map(Number);
  const tiles = await Promise.all(parts.map(async (part, i) => ({ input: await sharp(part).resize(W, H, { fit: 'contain', background: '#fff' }).toBuffer(), left: (i % cols) * W, top: Math.floor(i / cols) * H })));
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  await sharp({ create: { width: W * cols, height: H * Math.ceil(parts.length / cols), channels: 3, background: '#fff' } }).composite(tiles).jpeg({ quality: 84 }).toFile(o.out);
  console.log(`${parts.length} images: ${o.out}`);
}
