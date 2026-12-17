// Brewed to Perfection: a tiny sleepy owl barista pours its first latte,
// revealing a hilariously crooked heart. Pure programmatic raster art:
// every shape is drawn into a supersampled buffer, box-downsampled, and
// encoded as PNG by hand (CRC32 + zlib deflate). No assets, deterministic.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const W = 1024, H = 1024, SS = 2;               // output size, supersample
const BW = W * SS, BH = H * SS;
const buf = new Float32Array(BW * BH * 3);      // linear-ish RGB accumulation

type Col = [number, number, number];
const hex = (s: string): Col => [
  parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16),
];
const mix = (a: Col, b: Col, t: number): Col =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// paint one supersampled pixel with alpha blending
function px(x: number, y: number, c: Col, a = 1) {
  if (x < 0 || y < 0 || x >= BW || y >= BH || a <= 0) return;
  const i = (y * BW + x) * 3;
  buf[i] += (c[0] - buf[i]) * a;
  buf[i + 1] += (c[1] - buf[i + 1]) * a;
  buf[i + 2] += (c[2] - buf[i + 2]) * a;
}
// iterate a shape's bounding box (in output coords), test in output coords
function raster(x0: number, y0: number, x1: number, y1: number,
                inside: (x: number, y: number) => boolean, c: Col, a = 1) {
  const ix0 = Math.max(0, Math.floor(x0 * SS)), ix1 = Math.min(BW - 1, Math.ceil(x1 * SS));
  const iy0 = Math.max(0, Math.floor(y0 * SS)), iy1 = Math.min(BH - 1, Math.ceil(y1 * SS));
  for (let y = iy0; y <= iy1; y++)
    for (let x = ix0; x <= ix1; x++)
      if (inside((x + 0.5) / SS, (y + 0.5) / SS)) px(x, y, c, a);
}
const ellipse = (cx: number, cy: number, rx: number, ry: number, c: Col, a = 1, rot = 0) => {
  const cs = Math.cos(rot), sn = Math.sin(rot), R = Math.max(rx, ry);
  raster(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
    return u * u + v * v <= 1;
  }, c, a);
};
const circle = (cx: number, cy: number, r: number, c: Col, a = 1) =>
  ellipse(cx, cy, r, r, c, a);
function rrect(x: number, y: number, w: number, h: number, r: number, c: Col, a = 1) {
  raster(x, y, x + w, y + h, (pxx, pyy) => {
    const qx = Math.max(x + r - pxx, 0, pxx - (x + w - r));
    const qy = Math.max(y + r - pyy, 0, pyy - (y + h - r));
    return qx * qx + qy * qy <= r * r;
  }, c, a);
}
function poly(pts: [number, number][], c: Col, a = 1) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  raster(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside;
  }, c, a);
}
// thick segment (capsule) — limbs, straps, outlines, steam
function seg(x1: number, y1: number, x2: number, y2: number, w: number, c: Col, a = 1) {
  const r = w / 2, dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  raster(Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r,
    (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      const ex = x1 + t * dx - x, ey = y1 + t * dy - y;
      return ex * ex + ey * ey <= r * r;
    }, c, a);
}
// smooth thick curve through points (Catmull-Rom sampled into capsules)
function curve(pts: [number, number][], w: number, c: Col, a = 1) {
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  let prev: [number, number] | null = null;
  for (let s = 0; s < P.length - 3; s++)
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, t2 = t * t, t3 = t2 * t;
      const f = (p0: number, p1: number, p2: number, p3: number) =>
        0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
               (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      const pt: [number, number] = [
        f(P[s][0], P[s + 1][0], P[s + 2][0], P[s + 3][0]),
        f(P[s][1], P[s + 1][1], P[s + 2][1], P[s + 3][1]),
      ];
      if (prev) seg(prev[0], prev[1], pt[0], pt[1], w, c, a);
      prev = pt;
    }
}
// parametric heart polygon; skew bends the tip, lobe scales make it lopsided
function heartPts(cx: number, cy: number, s: number, rot: number,
                  skew: number, lobeL: number, lobeR: number, flat = 1): [number, number][] {
  const pts: [number, number][] = [];
  const cs = Math.cos(rot), sn = Math.sin(rot);
  for (let i = 0; i < 90; i++) {
    const t = (i / 90) * Math.PI * 2;
    let x = 16 * Math.pow(Math.sin(t), 3);
    let y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    x *= x < 0 ? lobeL : lobeR;                 // one lobe swollen, one shy
    y = -y * flat;
    x += skew * Math.max(0, y) * 0.55;           // tip flops sideways
    pts.push([cx + (x * cs - y * sn) * s, cy + (x * sn + y * cs) * s]);
  }
  return pts;
}
const heart = (cx: number, cy: number, s: number, rot: number, skew: number,
               lobeL: number, lobeR: number, c: Col, a = 1, flat = 1) =>
  poly(heartPts(cx, cy, s, rot, skew, lobeL, lobeR, flat), c, a);
// soft radial glow / shadow blob
function glow(cx: number, cy: number, r: number, c: Col, a: number) {
  raster(cx - r, cy - r, cx + r, cy + r, () => true, c, 0); // bounds warm-up no-op
  const ix0 = Math.max(0, Math.floor((cx - r) * SS)), ix1 = Math.min(BW - 1, Math.ceil((cx + r) * SS));
  const iy0 = Math.max(0, Math.floor((cy - r) * SS)), iy1 = Math.min(BH - 1, Math.ceil((cy + r) * SS));
  for (let y = iy0; y <= iy1; y++)
    for (let x = ix0; x <= ix1; x++) {
      const dx = (x + 0.5) / SS - cx, dy = (y + 0.5) / SS - cy;
      const d = Math.sqrt(dx * dx + dy * dy) / r;
      if (d < 1) px(x, y, c, a * (1 - d) * (1 - d));
    }
}

// ---------- palette ----------
const C = {
  wallTop: hex("#f9e7c8"), wallBot: hex("#f2cf9f"), arch: hex("#fff3da"),
  sky: hex("#bfe6df"), skyLow: hex("#ffe9b8"), sun: hex("#ffd66e"),
  wood: hex("#96603a"), woodDark: hex("#74451f"), counter: hex("#a06a3e"),
  owl: hex("#96653c"), owlDark: hex("#74481f"), owlDeep: hex("#5d3814"),
  face: hex("#f7e3bd"), belly: hex("#f3dcae"), cream: hex("#fff6e3"),
  apron: hex("#2e7f78"), apronDark: hex("#20635d"), coral: hex("#e86a5b"),
  ink: hex("#3a2413"), blush: hex("#f2a08c"), beak: hex("#f29a38"),
  coffee: hex("#6f3f22"), coffeeHi: hex("#8a552e"), foam: hex("#fff8ec"),
  steel: hex("#cfd8dc"), steelDark: hex("#8fa3ab"), leaf: hex("#5d9c59"),
  lamp: hex("#f6b352"), white: hex("#ffffff"),
};

// ---------- cafe backdrop ----------
for (let y = 0; y < BH; y++) {                       // warm morning wall
  const c = mix(C.wallTop, C.wallBot, y / BH);
  for (let x = 0; x < BW; x++) px(x, y, c);
}
glow(760, 180, 520, C.sun, 0.35);                    // sunrise wash, top right
// arched window behind the owl
rrect(96, 120, 470, 620, 235, C.wood);
rrect(120, 144, 422, 596, 211, C.sky);
ellipse(330, 620, 330, 190, C.skyLow, 0.85);         // dawn glow in window
circle(452, 268, 62, C.sun);                         // low sun
glow(452, 268, 150, C.sun, 0.5);
ellipse(238, 250, 84, 30, C.white, 0.75);            // sleepy clouds
ellipse(300, 232, 58, 26, C.white, 0.75);
ellipse(180, 392, 64, 22, C.white, 0.55);
seg(331, 150, 331, 736, 16, C.wood);                 // window mullions
seg(122, 452, 540, 452, 16, C.wood);
// shelf with cups, top right
rrect(660, 300, 320, 20, 9, C.woodDark);
for (const [x, c] of [[688, C.coral], [762, C.apron], [836, C.lamp]] as [number, Col][]) {
  rrect(x, 252, 54, 50, 10, c);
  curve([[x + 54, 264], [x + 74, 272], [x + 54, 292]], 9, c);
}
rrect(918, 258, 44, 44, 8, C.coral);                 // little plant pot
for (let i = 0; i < 5; i++) {                        // plant leaves
  const a = -Math.PI / 2 + (i - 2) * 0.42;
  ellipse(940 + Math.cos(a) * 34, 252 + Math.sin(a) * 34, 13, 30, C.leaf, 1, a + Math.PI / 2);
}
// hanging lamps
for (const lx of [700, 900]) {
  seg(lx, 0, lx, 96, 6, C.ink);
  poly([[lx - 52, 150], [lx + 52, 150], [lx + 24, 94], [lx - 24, 94]], C.apronDark);
  circle(lx, 158, 17, C.lamp);
  glow(lx, 168, 110, C.lamp, 0.4);
}
// bunting across the top
curve([[30, 46], [300, 110], [560, 84], [820, 118], [1000, 52]], 5, C.woodDark);
const buntCols = [C.coral, C.lamp, C.apron, C.blush, C.leaf];
for (let i = 0; i < 11; i++) {
  const t = i / 10, bx = 60 + t * 900, by = 58 + Math.sin(t * Math.PI) * 52;
  poly([[bx - 26, by], [bx + 26, by + 4], [bx, by + 52]], buntCols[i % 5]);
}
// chalkboard menu, right wall
rrect(806, 386, 176, 150, 14, C.woodDark);
rrect(820, 400, 148, 122, 9, hex("#3d4a42"));
heart(894, 444, 1.7, -0.28, 0.5, 1.2, 0.84, C.cream, 0.95);   // chalk crooked heart
seg(846, 492, 942, 492, 6, C.cream, 0.65);
seg(862, 508, 926, 508, 6, C.cream, 0.45);

// ---------- the owl (behind the counter) ----------
const OX = 372;                                      // owl centre x
// ruffled ear tufts — jagged spikes, one flopped
poly([[222, 302], [214, 196], [268, 252], [292, 188], [314, 286]], C.owlDark);
poly([[438, 286], [470, 192], [500, 254], [548, 210], [534, 304]], C.owlDark);
// body: plump egg, slightly slumped
ellipse(OX, 540, 238, 306, C.owl);
ellipse(OX, 540, 238, 306, C.owlDeep, 0.18);         // soft shading pass
ellipse(OX - 60, 470, 180, 240, hex("#a97647"), 0.55); // lit side
// ruffled side feathers (little scallop spikes)
for (let i = 0; i < 4; i++) {                        // ruffled feather arcs on flanks
  const y = 470 + i * 66;
  curve([[OX - 214, y], [OX - 192, y + 26], [OX - 212, y + 50]], 9, C.owlDeep, 0.55);
  curve([[OX + 214, y + 20], [OX + 192, y + 46], [OX + 212, y + 70]], 9, C.owlDeep, 0.55);
}
// face disc: two overlapping cream lobes (classic owl mask)
ellipse(OX - 86, 392, 118, 128, C.face);
ellipse(OX + 86, 392, 118, 128, C.face);
ellipse(OX, 452, 130, 104, C.face);
for (const [x, h, lean] of [[-58, 34, -14], [-6, 46, 6], [48, 32, 18]] as [number, number, number][])
  poly([[OX + x - 20, 292], [OX + x + lean, 292 - h], [OX + x + 22, 292]], C.owlDark); // ruffle spikes
// eyes: left wide & earnest, right half-shut with a droopy lid
circle(OX - 88, 392, 66, C.white);
circle(OX + 88, 392, 66, C.white);
circle(OX - 82, 398, 40, hex("#7a4a1e"));            // iris, glancing at mug
circle(OX - 76, 402, 24, C.ink);
circle(OX - 88, 384, 11, C.white);                   // sparkle
circle(OX - 64, 414, 5, C.white, 0.9);
circle(OX + 94, 414, 30, hex("#7a4a1e"));            // sleepy eye peeking low
circle(OX + 96, 418, 17, C.ink);
circle(OX + 88, 408, 6, C.white);
raster(OX + 20, 324, OX + 156, 430, (x, y) => {      // heavy lid, clipped to the eye
  const dx = x - (OX + 88), dy = y - 392;
  return dx * dx + dy * dy <= 66 * 66 && y < 404 + Math.sin((x - OX) / 34) * 5 - (x - OX - 88) * 0.14;
}, hex("#c79a63"));
curve([[OX + 22, 392], [OX + 88, 414], [OX + 154, 388]], 10, C.owlDeep); // lid line
for (let i = 0; i < 3; i++)                          // droopy lashes
  seg(OX + 56 + i * 34, 408 - i * 5, OX + 50 + i * 34, 424 - i * 5, 6, C.ink);
curve([[OX - 150, 330], [OX - 92, 312], [OX - 34, 332]], 11, C.owlDeep); // raised brow
// tiny open beak — a small sleepy "o" of concentration
ellipse(OX + 6, 478, 27, 21, C.beak, 1, 0.15);
ellipse(OX + 8, 482, 13, 9, hex("#a85a14"));
ellipse(OX - 168, 478, 40, 24, C.blush, 0.75);       // blush
ellipse(OX + 176, 478, 40, 24, C.blush, 0.75);
// belly + apron
ellipse(OX, 716, 168, 150, C.belly);
poly([[OX - 128, 578], [OX + 128, 578], [OX + 196, 856], [OX - 196, 856]], C.apron);
poly([[OX - 128, 578], [OX + 128, 578], [OX + 142, 646], [OX - 142, 646]], C.apronDark);
seg(OX - 92, 584, OX - 122, 520, 24, C.apronDark);   // apron straps
seg(OX + 92, 584, OX + 122, 520, 24, C.apronDark);
circle(OX - 104, 566, 13, C.lamp);                   // strap buttons
circle(OX + 104, 566, 13, C.lamp);
rrect(OX - 74, 726, 148, 96, 16, C.apronDark);       // pocket
seg(OX - 74, 752, OX + 74, 752, 7, C.cream, 0.5);    // pocket stitching
heart(OX, 688, 1.5, -0.2, 0.45, 1.2, 0.84, C.coral); // crooked heart patch
curve([[OX - 196, 856], [OX, 884], [OX + 196, 856]], 12, C.apronDark); // apron hem
// left wing drooping with sleep, feather fingers
ellipse(OX - 232, 668, 52, 132, C.owlDark, 1, 0.3);
for (let i = 0; i < 3; i++)
  curve([[OX - 270 + i * 30, 692], [OX - 278 + i * 32, 728], [OX - 272 + i * 32, 762]], 8, C.owlDeep, 0.7);
poly([[596, 402], [612, 434], [580, 434]], hex("#8fd0dd")); // concentration drop
circle(596, 432, 16, hex("#8fd0dd"));
circle(590, 428, 5, C.white, 0.9);
// floating Zzz — bigger as they drift up
const zed = (x: number, y: number, s: number, a: number) => {
  seg(x - s, y - s, x + s, y - s, s * 0.42, C.apronDark, a);
  seg(x + s, y - s, x - s, y + s, s * 0.42, C.apronDark, a);
  seg(x - s, y + s, x + s, y + s, s * 0.42, C.apronDark, a);
};
zed(610, 352, 14, 0.65); zed(584, 300, 20, 0.85); zed(548, 238, 28, 0.95);

// ---------- counter ----------
rrect(-20, 842, 1064, 202, 0, C.counter);
rrect(-20, 842, 1064, 26, 0, hex("#b57f4e"));        // counter top edge light
for (let i = 0; i < 5; i++)                          // wood planks
  seg(0, 892 + i * 34, 1024, 892 + i * 34, 5, C.woodDark, 0.35);
for (const gx of [150, 420, 700, 920])               // grain knots
  ellipse(gx, 946, 46, 9, C.woodDark, 0.3);

// ---------- pouring wing + steel milk pitcher (tilted, mid-pour) ----------
ellipse(566, 636, 112, 50, C.owlDark, 1, -0.42);     // wing reaching out, under jug
curve([[572, 514], [524, 552], [550, 610], [608, 620]], 18, C.steelDark); // handle
poly([[572, 486], [696, 532], [738, 562], [690, 580], [668, 656], [562, 622]], hex("#b9c9cf")); // jug + spout
poly([[572, 486], [696, 532], [688, 574], [566, 540]], hex("#dde7ea"));   // jug shine
poly([[640, 512], [696, 532], [738, 562], [690, 580], [676, 640], [646, 628]], hex("#93aab3"), 0.75); // shade
ellipse(632, 512, 60, 18, C.steelDark, 1, 0.36);     // jug rim
ellipse(632, 512, 50, 14, C.foam, 1, 0.36);          // milk surface in jug
curve([[572, 486], [566, 556], [562, 622], [616, 642], [668, 656]], 7, C.steelDark, 0.8);
curve([[696, 532], [738, 562], [690, 580], [668, 656]], 7, C.steelDark, 0.8);
curve([[512, 616], [566, 650], [626, 652]], 8, C.owlDeep, 0.75); // wing feather line
curve([[528, 592], [578, 624], [632, 626]], 8, C.owlDeep, 0.6);
ellipse(560, 700, 90, 18, C.woodDark, 0.25);         // soft shadow under wing

// ---------- the big ceramic mug, foreground right ----------
ellipse(748, 944, 238, 34, C.woodDark, 0.35);        // saucer shadow
ellipse(748, 934, 226, 36, C.cream);                 // saucer
ellipse(748, 928, 176, 27, hex("#ecd9b8"));
curve([[918, 742], [990, 766], [986, 842], [906, 862]], 34, C.coral); // handle
poly([[566, 682], [930, 682], [898, 918], [598, 918]], C.coral);     // mug body
ellipse(748, 918, 150, 26, C.coral);                 // rounded base
poly([[566, 682], [648, 682], [636, 918], [598, 918]], hex("#f0836f")); // lit side
poly([[856, 682], [930, 682], [898, 918], [848, 918]], hex("#cf5346"), 0.8); // shade
ellipse(748, 682, 184, 78, hex("#fff1dc"));          // ceramic rim
ellipse(748, 684, 166, 67, C.coffee);                // coffee surface
ellipse(700, 664, 96, 34, C.coffeeHi, 0.5);          // crema sheen
curve([[622, 700], [680, 726], [760, 730]], 7, C.coffeeHi, 0.7); // crema swirls
curve([[812, 648], [862, 668], [868, 696]], 7, C.coffeeHi, 0.7);

// THE crooked heart: one lobe swollen, one shy, tip flopped, whole thing
// tilted like it is sliding off — the joke, big and unmissable.
heart(734, 692, 4.7, -0.24, 0.5, 1.2, 0.84, C.foam, 1, 0.84);
circle(646, 646, 15, C.foam);                        // foam blobs escaping
circle(620, 678, 10, C.foam);
circle(852, 716, 13, C.foam);
circle(884, 692, 8, C.foam);
curve([[806, 712], [842, 728], [876, 724]], 9, C.foam, 0.9); // foam drip trail
heart(880, 650, 0.85, 0.55, 0.5, 1.2, 0.84, C.foam, 0.95, 0.7); // stray mini heart

// milk stream from spout into the mug, with droplets
curve([[734, 564], [746, 606], [748, 642], [756, 670]], 11, C.foam);
curve([[734, 564], [746, 606], [748, 642], [756, 670]], 5, C.white);
circle(714, 606, 7, C.foam); circle(766, 626, 6, C.foam); circle(722, 648, 5, C.foam);
ellipse(758, 674, 20, 8, C.white, 0.85);             // splash where it lands

// steam curls either side of the mug (never over the heart)
curve([[880, 636], [906, 580], [876, 532], [898, 478]], 13, C.white, 0.5);

// scattered coffee beans + a spoon on the counter
for (const [x, y, r] of [[520, 958, 0.5], [566, 978, -0.4], [962, 966, 0.9], [420, 972, 0.2]] as [number, number, number][]) {
  ellipse(x, y, 17, 12, hex("#5a3517"), 1, r);
  seg(x - 12 * Math.cos(r), y - 12 * Math.sin(r), x + 12 * Math.cos(r), y + 12 * Math.sin(r), 4, hex("#3c2210"));
}
curve([[952, 902], [986, 940], [1002, 972]], 10, C.steelDark);
ellipse(946, 896, 20, 13, C.steel, 1, 0.7);
glow(512, 470, 640, C.sun, 0.12);                     // final warm glaze

// ---------- downsample + PNG encode ----------
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const o = y * (1 + W * 3) + 1 + x * 3;
    for (let ch = 0; ch < 3; ch++) {
      let s = 0;
      for (let dy = 0; dy < SS; dy++)
        for (let dx = 0; dx < SS; dx++)
          s += buf[((y * SS + dy) * BW + x * SS + dx) * 3 + ch];
      raw[o + ch] = Math.max(0, Math.min(255, Math.round(s / (SS * SS))));
    }
  }
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const byte of b) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2;                            // 8-bit truecolour RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`wrote /output/entry.png ${W}x${H} ${png.length} bytes`);
