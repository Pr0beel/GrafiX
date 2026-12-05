const MAX_DXF_BYTES = 8 * 1024 * 1024;
const ARC_STEP_DEGREES = 6;
const MAX_SPLINE_SAMPLES = 2000;

interface DxfPair {
  code: number;
  value: string;
}

interface DxfEntity {
  type: string;
  pairs: DxfPair[];
}

interface Point {
  x: number;
  y: number;
}

function number(entity: DxfEntity, code: number, fallback = 0) {
  const pair = entity.pairs.find((item) => item.code === code);
  const value = Number(pair?.value);
  return Number.isFinite(value) ? value : fallback;
}

function repeated(entity: DxfEntity, code: number) {
  return entity.pairs
    .filter((item) => item.code === code)
    .map((item) => Number(item.value));
}

/**
 * Entities drawn with extrusion (0, 0, -1) live in a mirrored object coordinate
 * system (common for arcs exported by CAD after a mirror). The arbitrary axis
 * algorithm maps that OCS to world coordinates by negating X.
 */
function toWorld(entity: DxfEntity, points: Point[]) {
  return number(entity, 230, 1) < 0
    ? points.map((point) => ({ x: -point.x, y: point.y }))
    : points;
}

function sampleArc(
  center: Point,
  radiusX: number,
  radiusY: number,
  startDegrees: number,
  endDegrees: number,
) {
  let sweep = endDegrees - startDegrees;
  while (sweep <= 0) sweep += 360;
  const steps = Math.max(12, Math.ceil(sweep / ARC_STEP_DEGREES));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = ((startDegrees + (sweep * index) / steps) * Math.PI) / 180;
    return {
      x: center.x + Math.cos(angle) * radiusX,
      y: center.y + Math.sin(angle) * radiusY,
    };
  });
}

/** A polyline segment with a bulge is a circular arc: bulge = tan(sweep / 4). */
function bulgeSegment(from: Point, to: Point, bulge: number): Point[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const chord = Math.hypot(dx, dy);
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-9 || chord < 1e-9) return [to];
  const sweep = 4 * Math.atan(bulge);
  const radius = Math.abs(chord / (2 * Math.sin(sweep / 2)));
  // Positive bulge turns counter-clockwise: the centre is left of the chord.
  const offset = chord / 2 / Math.tan(sweep / 2);
  const center = {
    x: (from.x + to.x) / 2 - (dy / chord) * offset,
    y: (from.y + to.y) / 2 + (dx / chord) * offset,
  };
  const start = Math.atan2(from.y - center.y, from.x - center.x);
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / ((ARC_STEP_DEGREES * Math.PI) / 180)));
  const points: Point[] = [];
  for (let index = 1; index < steps; index += 1) {
    const angle = start + (sweep * index) / steps;
    points.push({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
  }
  points.push(to);
  return points;
}

/** Vertices with their bulges; the bulge of vertex i shapes the segment to i + 1. */
function polylineWithBulges(vertices: Array<Point & { bulge: number }>, closed: boolean) {
  if (!vertices.length) return [];
  const points: Point[] = [{ x: vertices[0]!.x, y: vertices[0]!.y }];
  const count = closed && vertices.length > 2 ? vertices.length : vertices.length - 1;
  for (let index = 0; index < count; index += 1) {
    const from = vertices[index]!;
    const to = vertices[(index + 1) % vertices.length]!;
    points.push(...bulgeSegment(from, to, from.bulge));
  }
  return points;
}

function lightweightPolyline(entity: DxfEntity): Point[] {
  // Vertex data is positional: 10 starts a vertex, 20 and 42 belong to it.
  const vertices: Array<Point & { bulge: number }> = [];
  for (const pair of entity.pairs) {
    const value = Number(pair.value);
    if (pair.code === 10) vertices.push({ x: value, y: NaN, bulge: 0 });
    else if (pair.code === 20 && vertices.length) vertices[vertices.length - 1]!.y = value;
    else if (pair.code === 42 && vertices.length) vertices[vertices.length - 1]!.bulge = Number.isFinite(value) ? value : 0;
  }
  const valid = vertices.filter((vertex) => Number.isFinite(vertex.x) && Number.isFinite(vertex.y));
  return polylineWithBulges(valid, (number(entity, 70) & 1) === 1);
}

/** NURBS evaluation (de Boor) from degree, knots, control points and weights. */
function splinePoints(entity: DxfEntity): Point[] {
  const degree = Math.round(number(entity, 71, 3));
  const knots = repeated(entity, 40);
  const weights = repeated(entity, 41);
  const xs = repeated(entity, 10);
  const ys = repeated(entity, 20);
  const control = xs
    .map((x, index) => ({ x, y: ys[index]!, w: Number.isFinite(weights[index]) && weights[index]! > 0 ? weights[index]! : 1 }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  const fitXs = repeated(entity, 11);
  const fitYs = repeated(entity, 21);
  const fit = fitXs
    .map((x, index) => ({ x, y: fitYs[index]! }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  const count = control.length;
  const usable = degree >= 1 && count > degree && knots.length === count + degree + 1 &&
    knots.every(Number.isFinite) && knots.every((knot, index) => index === 0 || knot >= knots[index - 1]!);
  if (!usable) return fit.length > 1 ? fit : control.map(({ x, y }) => ({ x, y }));
  const start = knots[degree]!;
  const end = knots[count]!;
  if (!(end > start)) return control.map(({ x, y }) => ({ x, y }));
  const samples = Math.min(MAX_SPLINE_SAMPLES, Math.max(32, count * 12));
  const points: Point[] = [];
  for (let sample = 0; sample <= samples; sample += 1) {
    const t = start + ((end - start) * sample) / samples;
    let span = degree;
    while (span < count - 1 && knots[span + 1]! <= t) span += 1;
    const d = Array.from({ length: degree + 1 }, (_, j) => {
      const point = control[j + span - degree]!;
      return { x: point.x * point.w, y: point.y * point.w, w: point.w };
    });
    for (let r = 1; r <= degree; r += 1) {
      for (let j = degree; j >= r; j -= 1) {
        const left = knots[j + span - degree]!;
        const right = knots[j + 1 + span - r]!;
        const alpha = right - left > 1e-12 ? (t - left) / (right - left) : 0;
        d[j] = {
          x: (1 - alpha) * d[j - 1]!.x + alpha * d[j]!.x,
          y: (1 - alpha) * d[j - 1]!.y + alpha * d[j]!.y,
          w: (1 - alpha) * d[j - 1]!.w + alpha * d[j]!.w,
        };
      }
    }
    const result = d[degree]!;
    if (result.w) points.push({ x: result.x / result.w, y: result.y / result.w });
  }
  return points;
}

function entityStrokes(entity: DxfEntity): Point[][] {
  switch (entity.type) {
    case "LINE":
      return [
        [
          { x: number(entity, 10), y: number(entity, 20) },
          { x: number(entity, 11), y: number(entity, 21) },
        ],
      ];
    case "LWPOLYLINE": {
      const points = toWorld(entity, lightweightPolyline(entity));
      return points.length > 1 ? [points] : [];
    }
    case "SPLINE": {
      const points = splinePoints(entity);
      return points.length > 1 ? [points] : [];
    }
    case "CIRCLE": {
      const radius = Math.abs(number(entity, 40));
      if (!radius) return [];
      return [
        toWorld(entity, sampleArc(
          { x: number(entity, 10), y: number(entity, 20) },
          radius,
          radius,
          0,
          360,
        )),
      ];
    }
    case "ARC": {
      const radius = Math.abs(number(entity, 40));
      if (!radius) return [];
      return [
        toWorld(entity, sampleArc(
          { x: number(entity, 10), y: number(entity, 20) },
          radius,
          radius,
          number(entity, 50),
          number(entity, 51),
        )),
      ];
    }
    case "ELLIPSE": {
      const majorX = number(entity, 11);
      const majorY = number(entity, 21);
      const majorRadius = Math.hypot(majorX, majorY);
      const ratio = Math.max(0.0001, Math.abs(number(entity, 40, 1)));
      if (!majorRadius) return [];
      const rotation = Math.atan2(majorY, majorX);
      const center = { x: number(entity, 10), y: number(entity, 20) };
      const start = number(entity, 41, 0);
      let end = number(entity, 42, Math.PI * 2);
      while (end <= start) end += Math.PI * 2;
      const steps = Math.max(24, Math.ceil(((end - start) * 180) / Math.PI / 6));
      return [
        Array.from({ length: steps + 1 }, (_, index) => {
          const angle = start + ((end - start) * index) / steps;
          const localX = Math.cos(angle) * majorRadius;
          const localY = Math.sin(angle) * majorRadius * ratio;
          return {
            x: center.x + localX * Math.cos(rotation) - localY * Math.sin(rotation),
            y: center.y + localX * Math.sin(rotation) + localY * Math.cos(rotation),
          };
        }),
      ];
    }
    default:
      return [];
  }
}

function parseEntities(source: string) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const pairs: DxfPair[] = [];
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index]!.trim());
    if (!Number.isInteger(code)) continue;
    pairs.push({ code, value: lines[index + 1]!.trim() });
  }
  const all: DxfEntity[] = [];
  const drawable: DxfEntity[] = [];
  let hasEntitiesSection = false;
  let section = "";
  let current: DxfEntity | null = null;
  let currentSection = "";
  const finish = () => {
    if (!current) return;
    all.push(current);
    if (currentSection === "ENTITIES") drawable.push(current);
    current = null;
  };
  for (const pair of pairs) {
    if (pair.code === 0) {
      finish();
      const type = pair.value.toUpperCase();
      if (type === "ENDSEC") { section = ""; continue; }
      if (type === "SECTION") { section = "?"; continue; }
      current = { type, pairs: [] };
      currentSection = section;
    } else if (pair.code === 2 && section === "?" && !current) {
      section = pair.value.toUpperCase();
      if (section === "ENTITIES") hasEntitiesSection = true;
    } else if (current) {
      (current as DxfEntity).pairs.push(pair);
    }
  }
  finish();
  // Block definitions are templates placed by INSERT; drawing them in place
  // would add stray geometry at block-local coordinates. Files without
  // sections (a bare entity list) are read whole.
  return hasEntitiesSection ? drawable : all;
}

export function dxfToSvg(source: string) {
  const byteLength = new TextEncoder().encode(source).byteLength;
  if (byteLength > MAX_DXF_BYTES) throw new Error("DXF больше 8 МБ.");
  if (/\u0000/.test(source))
    throw new Error("Поддерживается только текстовый ASCII DXF.");

  const strokes: Point[][] = [];
  let polyline: Array<Point & { bulge: number }> | null = null;
  let polylineEntity: DxfEntity | null = null;
  let polylineClosed = false;
  const finishPolyline = () => {
    if (polyline && polylineEntity) {
      const points = toWorld(polylineEntity, polylineWithBulges(polyline, polylineClosed));
      if (points.length > 1) strokes.push(points);
    }
    polyline = null;
    polylineEntity = null;
  };
  for (const entity of parseEntities(source)) {
    if (entity.type === "POLYLINE") {
      finishPolyline();
      polyline = [];
      polylineEntity = entity;
      polylineClosed = (number(entity, 70) & 1) === 1;
    } else if (entity.type === "VERTEX" && polyline) {
      // Spline-frame control vertices (flag 16) are not on the drawn curve.
      if (number(entity, 70) & 16) continue;
      (polyline as Array<Point & { bulge: number }>).push({ x: number(entity, 10), y: number(entity, 20), bulge: number(entity, 42) });
    } else if (entity.type === "SEQEND" && polyline) {
      finishPolyline();
    } else {
      strokes.push(...entityStrokes(entity));
    }
  }
  finishPolyline();

  // Large drawings have too many points to spread into Math.min/Math.max.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const stroke of strokes) {
    for (const point of stroke) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
  }
  if (!Number.isFinite(minX))
    throw new Error(
      "В DXF не найдено поддерживаемых LINE, POLYLINE, ARC, CIRCLE, ELLIPSE или SPLINE.",
    );
  const width = Math.max(0.01, maxX - minX);
  const height = Math.max(0.01, maxY - minY);
  const physicalWidth = 160;
  const physicalHeight = Math.max(
    10,
    Math.round((physicalWidth * height * 10) / width) / 10,
  );
  const paths = strokes
    .map((stroke) => stroke.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)))
    .filter((stroke) => stroke.length > 1)
    .map((stroke) => {
      const [first, ...rest] = stroke;
      const transform = (point: Point) => ({
        x: Math.round((point.x - minX) * 1000) / 1000,
        y: Math.round((maxY - point.y) * 1000) / 1000,
      });
      const start = transform(first!);
      const data = [
        `M${start.x} ${start.y}`,
        ...rest.map((point) => {
          const next = transform(point);
          return `L${next.x} ${next.y}`;
        }),
      ].join(" ");
      return `<path d="${data}"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${physicalWidth}mm" height="${physicalHeight}mm" viewBox="0 0 ${width} ${height}" fill="none" stroke="currentColor" stroke-width="0.3" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}
