import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { clampCrop, cropScale, CROP_MAX_ZOOM, type CropView } from './photoCrop';

interface Props {
  readonly src: string;
  readonly view: CropView;
  readonly onChange: (view: CropView) => void;
}

function Zoom({
  value,
  onChange,
}: {
  readonly value: number;
  readonly onChange: (zoom: number) => void;
}) {
  return (
    <label className="ph-m-zoom">
      Масштаб
      <input
        type="range"
        min={1}
        max={CROP_MAX_ZOOM}
        step={0.05}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

/** CSP запрещает атрибут style: размеры и сдвиг фото пишем свойствами. */
function usePlacement(
  image: RefObject<HTMLImageElement | null>,
  width: number,
  height: number,
  { x, y }: CropView,
) {
  useLayoutEffect(() => {
    const style = image.current?.style;
    style?.setProperty('width', `${width}px`);
    style?.setProperty('height', `${height}px`);
    style?.setProperty('transform', `translate(-50%, -50%) translate(${x}px, ${y}px)`);
  }, [image, width, height, x, y]);
}

/** Кадр фото на 390: фото двигают пальцем, масштаб — ползунком, виден круг. */
export function CropFrame({ src, view, onChange }: Props) {
  const [size, setSize] = useState({ width: 1, height: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const scale = cropScale(size, view.zoom);

  usePlacement(image, size.width * scale, size.height * scale, view);

  function move(event: PointerEvent) {
    const from = drag.current;
    if (!from) return;
    drag.current = { x: event.clientX, y: event.clientY };
    onChange(
      clampCrop(size, {
        zoom: view.zoom,
        x: view.x + event.clientX - from.x,
        y: view.y + event.clientY - from.y,
      }),
    );
  }

  return (
    <>
      <p className="ph-m-hint">Передвиньте фото, чтобы лицо было в круге</p>
      <div
        className="ph-m-frame"
        onPointerDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
      >
        <img
          ref={image}
          src={src}
          alt="Фото профиля, обрезка кругом"
          draggable={false}
          onLoad={(event) =>
            setSize({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
          }
        />
        <span className="ph-m-circle" aria-hidden="true" />
      </div>
      <Zoom value={view.zoom} onChange={(zoom) => onChange(clampCrop(size, { ...view, zoom }))} />
    </>
  );
}
