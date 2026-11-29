import { useEffect, useMemo, useRef, useState } from 'react';
import { buildGostOverlay, type OverlayPrimitive } from '../plotter/gostDimensions';
import { centralGapZone, writableArea, type SecondPageSettings, type SheetGeometry } from '../plotter/sheetGeometry';
import { buildPlayback, sampleAt, type Playback, type StrokeLike, type XY } from '../plotter/trajectoryPlayback';

const SPEEDS = [1, 2, 5, 10, 25, 100];
const INK = '#1b1b1b';
const TRAVEL = '#e08a00';
const DIM = '#2f7fd8';

export interface TrajectoryPlayerProps {
  geometry: SheetGeometry;
  /** Штрихи в мм в координатах листа. */
  strokes: ReadonlyArray<StrokeLike>;
  /** Переключатель «Показать/скрыть размеры ГОСТ». Размеры рисуются только здесь, на превью. */
  showGost: boolean;
  showTravel?: boolean;
  secondPage?: SecondPageSettings | null;
}

interface LayerState {
  count: number;
  key: string;
  playback: Playback | null;
}

type Mapper = (value: number) => number;

function drawPrimitive(ctx: CanvasRenderingContext2D, item: OverlayPrimitive, X: Mapper, Y: Mapper, scale: number) {
  if (item.kind === 'line') {
    ctx.lineWidth = Math.max(0.75, item.weightMm * scale);
    ctx.beginPath();
    ctx.moveTo(X(item.from.x), Y(item.from.y));
    ctx.lineTo(X(item.to.x), Y(item.to.y));
    ctx.stroke();
  } else if (item.kind === 'arrow') {
    const tipX = X(item.tip.x);
    const tipY = Y(item.tip.y);
    const length = Math.max(4, item.lengthMm * scale);
    const half = Math.max(1.2, (item.widthMm * scale) / 2);
    const baseX = tipX - item.direction.x * length;
    const baseY = tipY - item.direction.y * length;
    const px = -item.direction.y;
    const py = item.direction.x;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + px * half, baseY + py * half);
    ctx.lineTo(baseX - px * half, baseY - py * half);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.save();
    ctx.translate(X(item.at.x), Y(item.at.y));
    ctx.rotate((item.rotationDeg * Math.PI) / 180);
    ctx.textAlign = item.anchor === 'middle' ? 'center' : item.anchor === 'end' ? 'right' : 'left';
    // Высота цифр по ГОСТ — высота прописной буквы (около 0,72 кегля).
    ctx.font = `${Math.max(8, (item.heightMm * scale) / 0.72)}px sans-serif`;
    ctx.fillText(item.value, 0, 0);
    ctx.restore();
  }
}

function paintSegment(
  ctx: CanvasRenderingContext2D,
  segment: { from: XY; to: XY; penDown: boolean },
  X: Mapper,
  Y: Mapper,
  scale: number,
  showTravel: boolean,
) {
  if (!segment.penDown && !showTravel) return;
  ctx.beginPath();
  ctx.moveTo(X(segment.from.x), Y(segment.from.y));
  ctx.lineTo(X(segment.to.x), Y(segment.to.y));
  if (segment.penDown) {
    ctx.setLineDash([]);
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1, 0.55 * scale);
    ctx.lineCap = 'round';
  } else {
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = TRAVEL;
    ctx.lineWidth = 0.75;
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export function TrajectoryPlayer({ geometry, strokes, showGost, showTravel = true, secondPage = null }: TrajectoryPlayerProps) {
  const playback = useMemo(() => buildPlayback(strokes), [strokes]);
  const overlay = useMemo(() => buildGostOverlay(geometry, { enabled: showGost, secondPage }), [geometry, showGost, secondPage]);
  const extent = useMemo(
    () => (showGost ? overlay.extent : { minX: -2, minY: -2, maxX: geometry.widthMm + 2, maxY: geometry.heightMm + 2 }),
    [showGost, overlay, geometry.widthMm, geometry.heightMm],
  );

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HTMLCanvasElement | null>(null);
  const layerState = useRef<LayerState>({ count: 0, key: '', playback: null });
  const [width, setWidth] = useState(640);
  const [time, setTime] = useState(playback.totalTime);
  const timeRef = useRef(time);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(10);

  useEffect(() => {
    const node = wrapperRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (next > 40) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Новая траектория: превью обновляется мгновенно и показывает её целиком.
  useEffect(() => {
    timeRef.current = playback.totalTime;
    setTime(playback.totalTime);
    setPlaying(false);
  }, [playback]);

  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const next = Math.min(playback.totalTime, timeRef.current + ((now - last) / 1000) * speed);
      last = now;
      timeRef.current = next;
      setTime(next);
      if (next >= playback.totalTime) {
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, playback]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const extentW = extent.maxX - extent.minX;
    const extentH = extent.maxY - extent.minY;
    const cssWidth = width;
    const cssHeight = Math.max(80, Math.round((cssWidth * extentH) / extentW));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    canvas.style.height = `${cssHeight}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = cssWidth / extentW;
    const X: Mapper = (x) => (x - extent.minX) * scale;
    const Y: Mapper = (y) => (y - extent.minY) * scale;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    // Лист и клетка.
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(X(0), Y(0), geometry.widthMm * scale, geometry.heightMm * scale);
    if (geometry.cellMm * scale >= 3) {
      ctx.strokeStyle = 'rgba(90,140,210,0.28)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let x = 0; x <= geometry.widthMm + 1e-6; x += geometry.cellMm) {
        ctx.moveTo(X(x), Y(0));
        ctx.lineTo(X(x), Y(geometry.heightMm));
      }
      for (let y = 0; y <= geometry.heightMm + 1e-6; y += geometry.cellMm) {
        ctx.moveTo(X(0), Y(y));
        ctx.lineTo(X(geometry.widthMm), Y(y));
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30,30,30,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(X(0), Y(0), geometry.widthMm * scale, geometry.heightMm * scale);

    // Поля и центральный разрыв (зона, где перо не пишет).
    const area = writableArea(geometry);
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(200,60,60,0.7)';
    ctx.strokeRect(X(area.left), Y(area.top), area.width * scale, area.height * scale);
    ctx.setLineDash([]);
    const gap = centralGapZone(geometry);
    if (gap) {
      ctx.fillStyle = 'rgba(224,160,0,0.16)';
      ctx.fillRect(X(gap.startMm), Y(area.top), (gap.endMm - gap.startMm) * scale, area.height * scale);
    }

    // Рабочие штрихи и холостые переезды — дорисовка в отдельном слое без полной перерисовки.
    let layer = layerRef.current;
    if (!layer) {
      layer = document.createElement('canvas');
      layerRef.current = layer;
    }
    const state = layerState.current;
    if (layer.width !== pixelWidth || layer.height !== pixelHeight) {
      layer.width = pixelWidth;
      layer.height = pixelHeight;
      state.key = '';
    }
    const layerCtx = layer.getContext('2d');
    if (!layerCtx) return;
    const sample = sampleAt(playback, time);
    const done = sample ? sample.index : 0;
    const key = `${pixelWidth}x${pixelHeight}:${extent.minX},${extent.minY},${scale}:${showTravel}`;
    if (state.key !== key || state.playback !== playback || done < state.count) {
      layerCtx.setTransform(1, 0, 0, 1, 0, 0);
      layerCtx.clearRect(0, 0, pixelWidth, pixelHeight);
      state.key = key;
      state.playback = playback;
      state.count = 0;
    }
    layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let index = state.count; index < done; index++) {
      paintSegment(layerCtx, playback.segments[index]!, X, Y, scale, showTravel);
    }
    state.count = done;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (sample && sample.index < playback.segments.length) {
      const segment = playback.segments[sample.index]!;
      paintSegment(ctx, { from: segment.from, to: sample.position, penDown: segment.penDown }, X, Y, scale, showTravel);
    }
    if (sample) {
      const down = sample.index < playback.segments.length && sample.penDown;
      ctx.beginPath();
      ctx.arc(X(sample.position.x), Y(sample.position.y), Math.max(3, 1.2 * scale), 0, Math.PI * 2);
      if (down) {
        ctx.fillStyle = '#d93025';
        ctx.fill();
      } else {
        ctx.strokeStyle = TRAVEL;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Размеры ГОСТ 2.307 — только на превью.
    ctx.strokeStyle = DIM;
    ctx.fillStyle = DIM;
    for (const item of overlay.primitives) drawPrimitive(ctx, item, X, Y, scale);
  }, [time, width, geometry, overlay, extent, playback, showTravel]);

  const total = playback.totalTime;
  const sliderValue = total > 0 ? Math.round((time / total) * 1000) : 0;

  return (
    <div ref={wrapperRef} style={{ display: 'grid', gap: 8 }}>
      <canvas ref={canvasRef} style={{ width: '100%', display: 'block' }} aria-label='Превью листа и траектории пера' />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <button
          type='button'
          disabled={!playback.segments.length}
          onClick={() => {
            if (!playing && timeRef.current >= playback.totalTime) {
              timeRef.current = 0;
              setTime(0);
            }
            setPlaying(!playing);
          }}
        >
          {playing ? 'Пауза' : 'Воспроизвести'}
        </button>
        <button
          type='button'
          onClick={() => {
            setPlaying(false);
            timeRef.current = 0;
            setTime(0);
          }}
        >
          В начало
        </button>
        <input
          type='range'
          min={0}
          max={1000}
          value={sliderValue}
          aria-label='Прогресс воспроизведения'
          style={{ flex: '1 1 160px' }}
          onChange={(event) => {
            const next = (Number(event.target.value) / 1000) * total;
            timeRef.current = next;
            setTime(next);
            setPlaying(false);
          }}
        />
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          Скорость
          <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
            {SPEEDS.map((value) => (
              <option key={value} value={value}>
                ×{value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div style={{ fontSize: 12, opacity: 0.8 }}>
        <span style={{ borderBottom: `2px solid ${INK}`, marginRight: 4 }}>Рабочий ход (перо опущено)</span>
        {playback.drawLengthMm.toFixed(0)} мм ·{' '}
        <span style={{ borderBottom: `2px dashed ${TRAVEL}`, marginRight: 4 }}>Холостой переезд (перо поднято)</span>
        {playback.travelLengthMm.toFixed(0)} мм
      </div>
    </div>
  );
}
