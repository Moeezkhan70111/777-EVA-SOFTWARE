import { useCallback, useRef, useState } from "react";

// Zoom and move for the picture viewer: 1 is the picture fitted to the screen, up to MAX_ZOOM. Zoomed in, the picture is
// dragged to see its parts; back at 1 it is centred again.

export const MAX_ZOOM = 6;
const STEP = 1.5;

export interface PanZoom {
  readonly zoom: number;
  readonly offset: { x: number; y: number };
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly fit: () => void;
  readonly onWheel: (event: React.WheelEvent) => void;
  readonly onPointerDown: (event: React.PointerEvent) => void;
  readonly onPointerMove: (event: React.PointerEvent) => void;
  readonly onPointerUp: () => void;
}

export const usePanZoom = (): PanZoom => {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null);

  const setTo = useCallback((next: number) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
    setZoom(clamped);
    if (clamped === 1) setOffset({ x: 0, y: 0 });
  }, []);

  return {
    zoom,
    offset,
    zoomIn: () => setTo(zoom * STEP),
    zoomOut: () => setTo(zoom / STEP),
    fit: () => setTo(1),
    onWheel: (event) => setTo(event.deltaY < 0 ? zoom * 1.2 : zoom / 1.2),
    onPointerDown: (event) => {
      if (zoom === 1) return;
      (event.target as Element).setPointerCapture?.(event.pointerId);
      drag.current = { x: event.clientX, y: event.clientY, from: offset };
    },
    onPointerMove: (event) => {
      const start = drag.current;
      if (!start) return;
      setOffset({ x: start.from.x + event.clientX - start.x, y: start.from.y + event.clientY - start.y });
    },
    onPointerUp: () => { drag.current = null; },
  };
};
