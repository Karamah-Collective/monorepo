// Generates the six pattern fields of the Karamah guideline (pp.44-49) as luminance-mask tiles.
// White = the form, black = the ground (and the gaps that separate overlapping units).
// CSS paints them in any brand colour with:  mask: url(tile) repeat; mask-mode: luminance; background: <colour>
// Run:  node _build/patterns.cjs
const fs = require('fs');
const path = require('path');
const OUT = path.resolve(__dirname, '../img/patterns');
fs.mkdirSync(OUT, { recursive: true });

const KAF = fs.readFileSync(path.resolve(__dirname, '../../shared/brand/kaf-mark.svg'), 'utf8').match(/ d="([^"]+)"/)[1];
const KX = 535.4, KY = 246.0, KW = 137.5, KH = 77.7;      // kaf bounding box
const ARCH = 'M165.64 180.51L154.00 180.51L154.00 156.71C154.99 138.52 191.28 138.33 192.03 156.71C192.10 158.32 192.03 177.59 192.03 180.51L180.06 180.51L180.06 159.35C179.21 151.48 166.21 151.72 165.64 159.35L165.64 180.51Z';
const AX = 154.0, AY = 138.3, AW = 38.1, AH = 42.2;      // arch unit bounding box
const f = (n) => +n.toFixed(2);

function svg(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}"><rect width="100%" height="100%" fill="#000"/>${body}</svg>\n`;
}
function wraps(w, h, place) {               // draw every unit with its neighbours so overlaps cross the seam
  const out = [];
  for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) out.push(...place(dx * w, dy * h));
  return out;
}

// kaf placed with its box at (x, y); flip = mirrored top-to-bottom; outline = drawn as a line over a knock-out
function kaf(x, y, { flip = false, outline = false, sw = 3 } = {}) {
  const t = flip
    ? `translate(${f(x)} ${f(y + KH)}) scale(1 -1) translate(${-KX} ${-KY})`
    : `translate(${f(x)} ${f(y)}) translate(${-KX} ${-KY})`;
  return outline
    ? `<path transform="${t}" d="${KAF}" fill="#000" stroke="#fff" stroke-width="${sw}" stroke-linejoin="round"/>`
    : `<path transform="${t}" d="${KAF}" fill="#fff"/>`;
}

// 1. Kaf field (p.45): solid kaf beside its mirrored outline, alternating row by row
{
  const sx = 122.3, sy = 88.3, W = sx * 2, H = sy * 2;
  const items = wraps(W, H, (ox, oy) => [
    { y: oy, s: kaf(ox, oy) }, { y: oy, s: kaf(ox + sx, oy, { flip: true, outline: true }) },
    { y: oy + sy, s: kaf(ox, oy + sy, { flip: true, outline: true }) }, { y: oy + sy, s: kaf(ox + sx, oy + sy) },
  ]);
  fs.writeFileSync(path.join(OUT, 'kaf-field.svg'), svg(W, H, items.sort((a, b) => a.y - b.y).map((i) => i.s).join('')));
}

// 2. Kaf diagonal (p.44): solid and outlined kaf packed tight; CSS turns the field on the diagonal
{
  const sx = 112, sy = 92, W = sx * 2, H = sy * 2;
  const items = wraps(W, H, (ox, oy) => [
    { y: oy, s: kaf(ox, oy) }, { y: oy + 0.1, s: kaf(ox + sx, oy, { outline: true, sw: 4.5 }) },
    { y: oy + sy, s: kaf(ox + sx / 2, oy + sy, { outline: true, sw: 4.5 }) }, { y: oy + sy + 0.1, s: kaf(ox + sx * 1.5, oy + sy) },
  ]);
  fs.writeFileSync(path.join(OUT, 'kaf-diagonal.svg'), svg(W, H, items.sort((a, b) => a.y - b.y).map((i) => i.s).join('')));
}

// arch unit (solid, from the M) with an optional knock-out halo
function arch(x, y, halo = 0) {
  const t = `translate(${f(x)} ${f(y)}) translate(${-AX} ${-AY})`;
  const h = halo ? `<path transform="${t}" d="${ARCH}" fill="#000" stroke="#000" stroke-width="${halo * 2}" stroke-linejoin="round"/><path transform="${t}" d="M154 156.71C154.99 138.52 191.28 138.33 192.03 156.71L192.03 180.51L154 180.51Z" fill="#000" stroke="#000" stroke-width="${halo * 2}"/>` : '';
  return h + `<path transform="${t}" d="${ARCH}" fill="#fff"/>`;
}

// 3. Arch field (p.47): the unit in rows, every other row shifted by half a unit
{
  const sx = 41, sy = 43.4, W = sx, H = sy * 2;
  const items = wraps(W, H, (ox, oy) => [arch(ox + 1.45, oy), arch(ox + 1.45 + sx / 2, oy + sy)]);
  fs.writeFileSync(path.join(OUT, 'arch-field.svg'), svg(W, H, items.join('')));
}

// 4. Arch scales (p.46): arches overlapping like scales; CSS turns the field on the diagonal
{
  const sx = 46, sy = 30, W = sx, H = sy * 2;
  const items = wraps(W, H, (ox, oy) => [{ y: oy, s: arch(ox + 4, oy, 2.5) }, { y: oy + sy, s: arch(ox + 4 + sx / 2, oy + sy, 2.5) }]);
  fs.writeFileSync(path.join(OUT, 'arch-scales.svg'), svg(W, H, items.sort((a, b) => a.y - b.y).map((i) => i.s).join('')));
}

// nested arch, built from bands of width B with gaps G (p.48 unit)
const B = 10, G = 7;
function uPath(cx, cy, r, len) { return `M${f(cx - r)} ${f(cy + len)}V${f(cy)}A${f(r)} ${f(r)} 0 0 1 ${f(cx + r)} ${f(cy)}V${f(cy + len)}`; }
function nested(cx, cy, kind, len, halo = true) {
  // kind 'ring2': outer band, gap, inner band, slot (the guideline's highlighted unit)
  // kind 'core' : outer band, gap, solid core (the narrower column between them on p.49)
  const half = kind === 'ring2' ? (4 * B + 3 * G) / 2 : (3 * B + 2 * G) / 2;
  let s = '';
  if (halo) s += `<path d="M${f(cx - half - G)} ${f(cy + len)}V${f(cy)}A${f(half + G)} ${f(half + G)} 0 0 1 ${f(cx + half + G)} ${f(cy)}V${f(cy + len)}Z" fill="#000"/>`;
  s += `<path d="${uPath(cx, cy, half - B / 2, len)}" fill="none" stroke="#fff" stroke-width="${B}"/>`;
  if (kind === 'ring2') s += `<path d="${uPath(cx, cy, half - B - G - B / 2, len)}" fill="none" stroke="#fff" stroke-width="${B}"/>`;
  else s += `<path d="M${f(cx)} ${f(cy + len)}V${f(cy)}" fill="none" stroke="#fff" stroke-width="${B}" stroke-linecap="round"/>`;
  return s;
}

// 5. Nested arch columns (p.49): two column types, offset by half a period, each unit cut by the one below
{
  const wA = 4 * B + 3 * G, wB = 3 * B + 2 * G, gap = 6, W = wA + wB + gap * 2, H = 140;
  const items = wraps(W, H, (ox, oy) => [
    { y: oy, s: nested(ox + gap / 2 + wA / 2, oy + wA / 2 + G, 'ring2', H + 20) },
    { y: oy + H / 2, s: nested(ox + gap * 1.5 + wA + wB / 2, oy + H / 2 + wA / 2 + G, 'core', H + 20) },
  ]);
  fs.writeFileSync(path.join(OUT, 'arch-nested.svg'), svg(W, H, items.sort((a, b) => a.y - b.y).map((i) => i.s).join('')));
}

// 6. Nested diagonal (p.48): nested arches stacked tight as scales; CSS turns the field on the diagonal
{
  const wA = 4 * B + 3 * G, sx = wA + 4, sy = 44, W = sx, H = sy * 2;
  const items = wraps(W, H, (ox, oy) => [
    { y: oy, s: nested(ox + sx / 2, oy + 30, 'ring2', 120) },
    { y: oy + sy, s: nested(ox + sx, oy + sy + 30, 'ring2', 120) },
  ]);
  fs.writeFileSync(path.join(OUT, 'arch-nested-diagonal.svg'), svg(W, H, items.sort((a, b) => a.y - b.y).map((i) => i.s).join('')));
}

// single units, in currentColor, for the "unit to row to field" sequences
{
  const wA = 4 * B + 3 * G, half = wA / 2;
  const u = (k) => nested(half, half, k, 70, false).replace(/#fff/g, 'currentColor');
  fs.writeFileSync(path.join(OUT, 'unit-nested.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wA} ${70 + half}">${u('ring2')}</svg>\n`);
}
// 7. Arch rows (the field C1 Threshold drew behind its door): the nested unit of p.48 as three line arches,
//    set in rows with every other row shifted half a unit (the p.47 transformation applied to the p.48 unit)
{
  const W = 64, H = 192;
  const unit = (x, y) => `M${x + 6} ${y + 96}V${y + 40}a26 26 0 0 1 52 0v56M${x + 15} ${y + 96}V${y + 40}a17 17 0 0 1 34 0v56M${x + 24} ${y + 96}V${y + 40}a8 8 0 0 1 16 0v56`;
  const d = [unit(0, 0), unit(-32, 96), unit(32, 96)].join('');
  fs.writeFileSync(path.join(OUT, 'arch-rows.svg'), svg(W, H, `<path d="${d}" fill="none" stroke="#fff" stroke-width="5"/>`));
}

// 8. Circle lattice (envelopes and certificate card, Brand in Action pp.83, 87): overlapping circles drawn as one
//    fine line, read tone-on-tone
{
  const S = 48, R = 34, W = S, H = S;
  const c = [];
  for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S], [S / 2, S / 2]]) c.push(`<circle cx="${x}" cy="${y}" r="${R}"/>`);
  fs.writeFileSync(path.join(OUT, 'circle-lattice.svg'), svg(W, H, `<g fill="none" stroke="#fff" stroke-width="1.3">${c.join('')}</g>`));
}

// 9. Arcade balustrade (the stage railing, Brand in Action p.86): arch-topped pickets on a rail, repeated along x
{
  const W = 18, H = 64;
  const picket = `M4 60V15a5 5 0 0 1 10 0V60Z`;
  fs.writeFileSync(path.join(OUT, 'balustrade.svg'), svg(W, H, `<path d="${picket}" fill="#fff"/><rect y="58" width="${W}" height="6" fill="#fff"/><rect y="0" width="${W}" height="3" fill="#fff"/>`));
}
console.log('patterns written to', OUT);
