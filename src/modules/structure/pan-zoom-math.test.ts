import { describe, expect, it } from 'vitest';
import { MAX_K, MIN_K, clampK, clampPan, fitView, kToSlider, sliderToK, wheelFactor, zoomAt } from './pan-zoom-math';

describe('pan-zoom-math', () => {
  it('le point sous le curseur reste immobile pendant le zoom', () => {
    const v = { x: 40, y: -20, k: 1 };
    const z = zoomAt(v, 300, 200, 2);
    // coordonnées du contenu sous le curseur avant / après
    expect((300 - v.x) / v.k).toBeCloseTo((300 - z.x) / z.k, 6);
    expect((200 - v.y) / v.k).toBeCloseTo((200 - z.y) / z.k, 6);
    expect(z.k).toBe(2);
  });
  it("borne l'échelle", () => {
    expect(clampK(99)).toBe(MAX_K);
    expect(clampK(0)).toBe(MIN_K);
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 50).k).toBe(MAX_K);
  });
  it('ne laisse jamais le contenu quitter entièrement la zone', () => {
    const content = { w: 1000, h: 600 };
    const box = { w: 500, h: 400 };
    const far = clampPan({ x: 5000, y: 5000, k: 1 }, content, box);
    expect(far.x).toBeLessThan(box.w);
    expect(far.y).toBeLessThan(box.h);
    const gone = clampPan({ x: -9000, y: -9000, k: 1 }, content, box);
    expect(gone.x + content.w).toBeGreaterThan(0);
    expect(gone.y + content.h).toBeGreaterThan(0);
  });
  it('« Ajuster » montre tout, le cadrage initial reste lisible', () => {
    const content = { w: 4000, h: 1000 };
    const box = { w: 800, h: 500 };
    const all = fitView(content, box);
    expect(all.k).toBeLessThan(0.25);
    expect(content.w * all.k).toBeLessThanOrEqual(box.w);
    const readable = fitView(content, box, { readable: true, floor: 0.5 });
    expect(readable.k).toBe(0.5);
    expect(fitView({ w: 200, h: 100 }, box).k).toBe(1);
    expect(fitView({ w: 0, h: 0 }, box)).toEqual({ x: 0, y: 0, k: 1 });
  });
  it('le curseur est réversible et la molette symétrique', () => {
    for (const k of [0.1, 0.5, 1, 2, 3]) expect(sliderToK(kToSlider(k))).toBeCloseTo(k, 0);
    expect(kToSlider(MIN_K)).toBe(0);
    expect(kToSlider(MAX_K)).toBe(100);
    expect(wheelFactor(-100) * wheelFactor(100)).toBeCloseTo(1, 6);
    expect(wheelFactor(-100)).toBeGreaterThan(1);
  });
});
