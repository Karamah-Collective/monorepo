// One symbol of the kaf field (p.45): the 2 x 2 group the field tile repeats, unclipped, as a luminance mask.
// The hero lights the symbol under the pointer by painting this over the field at the same scale.
// Units match kaf-field.svg: 1 tile = 244.6 x 176.6. PAD keeps the outlines' strokes inside the box.
// Run:  node scripts/kaf-symbol.cjs
const fs = require('fs');
const path = require('path');
const dir = path.resolve(__dirname, '../public/assets/img/patterns');
const KAF = fs.readFileSync(path.join(dir, 'kaf-field.svg'), 'utf8').match(/ d="([^"]+)"/)[1];
const KX = 535.4, KY = 246.0, KH = 77.7, sx = 122.3, sy = 88.3, PAD = 2;
const kaf = (x, y, flip, outline) => {
  const t = flip ? `translate(${x} ${+(y + KH).toFixed(2)}) scale(1 -1) translate(${-KX} ${-KY})` : `translate(${x} ${y}) translate(${-KX} ${-KY})`;
  return outline ? `<path transform="${t}" d="${KAF}" fill="#000" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>` : `<path transform="${t}" d="${KAF}" fill="#fff"/>`;
};
const W = +(sx + 137.5 + PAD * 2).toFixed(2), H = +(sy + KH + PAD * 2).toFixed(2);
const body = kaf(PAD, PAD, false, false) + kaf(sx + PAD, PAD, true, true) + kaf(PAD, sy + PAD, true, true) + kaf(sx + PAD, sy + PAD, false, false);
fs.writeFileSync(path.join(dir, 'kaf-symbol.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/>${body}</svg>\n`);
console.log('kaf-symbol.svg', W, H);
