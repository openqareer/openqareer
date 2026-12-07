/** Диаметр круга кадра на экране и наибольшее увеличение (макет G8, foto-kadr). */
export const CROP_CIRCLE = 226;
export const CROP_MAX_ZOOM = 3;
const OUTPUT_SIDE = 1024;

export interface CropView {
  readonly zoom: number;
  /** Сдвиг фото в px экрана от центра круга. */
  readonly x: number;
  readonly y: number;
}

export const CROP_START: CropView = { zoom: 1, x: 0, y: 0 };

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Масштаб «фото → экран»: при zoom 1 короткая сторона равна кругу. */
export function cropScale(size: Size, zoom: number): number {
  return (CROP_CIRCLE / Math.min(size.width, size.height)) * zoom;
}

/** Сдвиг не выпускает круг за край фото. */
export function clampCrop(size: Size, view: CropView): CropView {
  const scale = cropScale(size, view.zoom);
  const limit = (side: number) => Math.max(0, (side * scale - CROP_CIRCLE) / 2);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(-max, value));
  return {
    zoom: view.zoom,
    x: clamp(view.x, limit(size.width)),
    y: clamp(view.y, limit(size.height)),
  };
}

/** Квадрат исходного фото, который виден в круге. */
export function cropRect(size: Size, view: CropView) {
  const scale = cropScale(size, view.zoom);
  const { x, y } = clampCrop(size, view);
  const side = CROP_CIRCLE / scale;
  return {
    sx: (size.width - side) / 2 - x / scale,
    sy: (size.height - side) / 2 - y / scale,
    side,
  };
}

/** Вырезает кадр в JPEG; не вышло — уходит фото целиком. */
export async function cropPhoto(blob: Blob, view: CropView): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const { sx, sy, side } = cropRect(bitmap, view);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.max(1, Math.round(Math.min(side, OUTPUT_SIDE)));
    const context = canvas.getContext('2d');
    if (!context) return blob;
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
    const cut = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9),
    );
    return cut ?? blob;
  } finally {
    bitmap.close();
  }
}
