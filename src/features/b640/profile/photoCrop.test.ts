import { describe, expect, it } from 'vitest';
import { clampCrop, CROP_CIRCLE, CROP_START, cropRect } from './photoCrop';

const WIDE = { width: 1000, height: 500 };

describe('photoCrop', () => {
  it('без увеличения в круг попадает квадрат по короткой стороне из центра', () => {
    expect(cropRect(WIDE, CROP_START)).toEqual({ sx: 250, sy: 0, side: 500 });
  });

  it('сдвиг не выпускает круг за край фото', () => {
    const view = clampCrop(WIDE, { zoom: 1, x: 10_000, y: 50 });
    expect(view).toEqual({ zoom: 1, x: CROP_CIRCLE / 2, y: 0 });
    expect(cropRect(WIDE, view).sx).toBeCloseTo(0);
  });

  it('увеличение уменьшает вырезаемый квадрат', () => {
    expect(cropRect(WIDE, { ...CROP_START, zoom: 2 }).side).toBe(250);
  });
});
