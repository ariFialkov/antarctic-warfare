// Chart of Antarctica for the minimap and the full map: drawn once, at three pixels per terrain cell, in a clean
// cartographic style (depth-tinted sea, soft hill shading, contour lines, a crisp coastline).
import { X0, Z0, CELL, NX, NZ } from './world.js';

export const MAP_S = 3;
export function buildMapArt(world) {
  const S = MAP_S, W = NX * S, H = NZ * S, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), d = img.data, hs = new Float32Array(W * H), step = CELL / S;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) hs[j * W + i] = world.h(X0 + (i + 0.5) * step, Z0 + (j + 0.5) * step);
  const mix = (a, b, t) => a + (b - a) * t, cl = (v, a, b) => v < a ? a : v > b ? b : v;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const o = j * W + i, h = hs[o], hr = hs[o + (i < W - 1 ? 1 : 0)], hd = hs[o + (j < H - 1 ? W : 0)], hl = hs[o - (i > 0 ? 1 : 0)], hu = hs[o - (j > 0 ? W : 0)];
    let r, g, b;
    if (h < -0.3) {
      // sea: pale over the shallows, deep navy offshore
      const t = cl(-h / 16, 0, 1), sh = cl((-h - 0.3) / 2.2, 0, 1); r = mix(mix(120, 52, sh), 14, t); g = mix(mix(190, 128, sh), 46, t); b = mix(mix(236, 212, sh), 104, t);
    } else {
      // land: snow, shaded from the north-west, greying into rock where it is steep and high
      const shade = cl(1 + ((hl - hr) + (hu - hd)) * 0.05, 0.72, 1.1), slope = Math.hypot(hr - hl, hd - hu) / (2 * step), rock = cl((slope - 0.35) / 0.4, 0, 1) * cl((h - 8) / 20, 0, 1), hi = cl(h / 90, 0, 1);
      r = mix(mix(240, 222, hi), 122, rock) * shade; g = mix(mix(247, 236, hi), 136, rock) * shade; b = mix(mix(255, 250, hi), 160, rock) * Math.min(1.04, shade + 0.04);
      if (Math.floor(h / 12) !== Math.floor(hr / 12) || Math.floor(h / 12) !== Math.floor(hd / 12)) { r *= 0.93; g *= 0.945; b *= 0.97; }
    }
    // coastline
    if ((h < -0.3) !== (hr < -0.3) || (h < -0.3) !== (hd < -0.3)) { r = mix(r, 22, 0.7); g = mix(g, 66, 0.7); b = mix(b, 128, 0.7); }
    d[o * 4] = r; d[o * 4 + 1] = g; d[o * 4 + 2] = b; d[o * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(38, 78, 140, .5)'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.setLineDash([5, 4]);
  for (const rd of world.roads || []) { ctx.beginPath(); rd.pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo']((p.x - X0) / step, (p.z - Z0) / step)); ctx.stroke(); }
  return cv;
}
