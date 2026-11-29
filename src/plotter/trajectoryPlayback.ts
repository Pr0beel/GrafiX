// Построение и воспроизведение траектории пера для превью: рабочие штрихи (перо опущено)
// и холостые переезды (перо поднято). Модуль ничего не знает об эмуляции G-code.

export interface XY { x: number; y: number }
export type StrokeLike = ReadonlyArray<XY>;

export interface PlaybackSegment {
  from: XY;
  to: XY;
  penDown: boolean;
  startTime: number;
  duration: number;
}

export interface Playback {
  segments: PlaybackSegment[];
  totalTime: number;
  drawLengthMm: number;
  travelLengthMm: number;
}

export interface PlaybackSpeeds { drawMmPerSec: number; travelMmPerSec: number }
export const DEFAULT_PLAYBACK_SPEEDS: PlaybackSpeeds = { drawMmPerSec: 40, travelMmPerSec: 150 };

const distance = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);

/** Штрихи идут подряд; между концом одного и началом следующего вставляется холостой переезд. */
export function buildPlayback(strokes: ReadonlyArray<StrokeLike>, speeds: PlaybackSpeeds = DEFAULT_PLAYBACK_SPEEDS): Playback {
  const segments: PlaybackSegment[] = [];
  let time = 0;
  let drawLengthMm = 0;
  let travelLengthMm = 0;
  let cursor: XY | null = null;
  const push = (from: XY, to: XY, penDown: boolean) => {
    const length = distance(from, to);
    if (length < 1e-9) return;
    const speed = Math.max(1, penDown ? speeds.drawMmPerSec : speeds.travelMmPerSec);
    const duration = length / speed;
    segments.push({ from, to, penDown, startTime: time, duration });
    time += duration;
    if (penDown) drawLengthMm += length;
    else travelLengthMm += length;
  };
  for (const stroke of strokes) {
    if (!stroke.length) continue;
    const first = stroke[0]!;
    if (cursor) push(cursor, first, false);
    for (let index = 1; index < stroke.length; index++) push(stroke[index - 1]!, stroke[index]!, true);
    cursor = stroke[stroke.length - 1]!;
  }
  return { segments, totalTime: time, drawLengthMm, travelLengthMm };
}

export interface PlaybackSample {
  /** Сколько сегментов пройдено целиком; равно числу сегментов, когда всё пройдено. */
  index: number;
  fraction: number;
  position: XY;
  penDown: boolean;
}

export function sampleAt(playback: Playback, time: number): PlaybackSample | null {
  const { segments } = playback;
  if (!segments.length) return null;
  if (time >= playback.totalTime) {
    const last = segments[segments.length - 1]!;
    return { index: segments.length, fraction: 0, position: last.to, penDown: false };
  }
  const t = Math.max(0, time);
  let low = 0;
  let high = segments.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (segments[middle]!.startTime <= t) low = middle;
    else high = middle - 1;
  }
  const segment = segments[low]!;
  const fraction = segment.duration > 0 ? Math.min(1, (t - segment.startTime) / segment.duration) : 0;
  return {
    index: low,
    fraction,
    position: {
      x: segment.from.x + (segment.to.x - segment.from.x) * fraction,
      y: segment.from.y + (segment.to.y - segment.from.y) * fraction,
    },
    penDown: segment.penDown,
  };
}
