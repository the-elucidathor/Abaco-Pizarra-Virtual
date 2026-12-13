import type { CanvasObject, Point2D, ShapeObject } from '../../types/whiteboard';
import { getShapeEditableGeometry, localToWorld } from '../geometryCad';
// OPT: 2.4 — Protección por feature flag y fallback seguro en consultas espaciales
import { isOptEnabled, safeRunOpt } from '../optFlags';

export interface ArcCircleSnapGeom {
  objectId: string;
  center: Point2D;
  rx: number;
  ry: number;
  rotRad: number;
  isArc: boolean;
  startAngleDeg?: number;
  endAngleDeg?: number;
}

export interface SelfSnapGeometry {
  objectId?: string;
  vertices: { point: Point2D; isStart?: boolean }[];
  segments: [Point2D, Point2D][];
}

export interface SnapGeometryPool {
  endpoints: {
    point: Point2D;
    objectId: string;
    seg?: [Point2D, Point2D];
    isPolylineStart?: boolean;
  }[];
  midpoints: { point: Point2D; objectId: string; seg: [Point2D, Point2D] }[];
  centers: { point: Point2D; objectId: string }[];
  quadrants: { point: Point2D; objectId: string }[];
  segments: { a: Point2D; b: Point2D; objectId: string }[];
  arcsCircles: ArcCircleSnapGeom[];
}

interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SpatialGridIndex {
  cellSize: number;
  buckets: Map<number, CanvasObject[]>;
  oversized: CanvasObject[];
  boundsMap: WeakMap<CanvasObject, WorldBounds>;
  orderMap: WeakMap<CanvasObject, number>;
}

// OPT: 2.4 — Empaquetado entero de celda (evita miles de asignaciones de cadenas `${cx},${cy}`)
function packCellKey(cx: number, cy: number): number {
  if (cx < -32000 || cx > 32000 || cy < -32000 || cy > 32000) {
    return (cx & 0xffff) * 65536 + (cy & 0xffff);
  }
  return (cx + 32768) * 65536 + (cy + 32768);
}

const SPATIAL_CELL_SIZE = 240;
const spatialIndexCache = new WeakMap<CanvasObject[], SpatialGridIndex>();
const objectBoundsWeakCache = new WeakMap<
  CanvasObject,
  { x: number; y: number; w: number; h: number; r: number; sw: number; b: WorldBounds }
>();

export function getObjectExpandedBounds(obj: CanvasObject): WorldBounds {
  const sw =
    obj.type === 'stroke' || obj.type === 'line' || obj.type === 'shape'
      ? obj.strokeWidth || 2
      : 0;
  const cached = objectBoundsWeakCache.get(obj);
  if (
    cached &&
    cached.x === obj.x &&
    cached.y === obj.y &&
    cached.w === obj.width &&
    cached.h === obj.height &&
    cached.r === (obj.rotation || 0) &&
    cached.sw === sw
  ) {
    return cached.b;
  }

  const basePad = obj.type === 'line' && obj.lineKind === 'connector' ? 48 : 18;
  const pad = Math.max(basePad, sw + 8);
  let b: WorldBounds;
  if (Math.abs(obj.rotation || 0) < 1e-4) {
    b = {
      minX: obj.x - pad,
      minY: obj.y - pad,
      maxX: obj.x + obj.width + pad,
      maxY: obj.y + obj.height + pad,
    };
  } else {
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    const halfDiag = Math.hypot(obj.width, obj.height) / 2 + pad;
    b = {
      minX: cx - halfDiag,
      minY: cy - halfDiag,
      maxX: cx + halfDiag,
      maxY: cy + halfDiag,
    };
  }

  objectBoundsWeakCache.set(obj, {
    x: obj.x,
    y: obj.y,
    w: obj.width,
    h: obj.height,
    r: obj.rotation || 0,
    sw,
    b,
  });
  return b;
}

function buildSpatialIndex(objects: CanvasObject[]): SpatialGridIndex {
  const buckets = new Map<number, CanvasObject[]>();
  const oversized: CanvasObject[] = [];
  const boundsMap = new WeakMap<CanvasObject, WorldBounds>();
  const orderMap = new WeakMap<CanvasObject, number>();

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    orderMap.set(obj, i);
    if (obj.type === 'dimension') continue;
    const b = getObjectExpandedBounds(obj);
    boundsMap.set(obj, b);

    const cx0 = Math.floor(b.minX / SPATIAL_CELL_SIZE);
    const cy0 = Math.floor(b.minY / SPATIAL_CELL_SIZE);
    const cx1 = Math.floor(b.maxX / SPATIAL_CELL_SIZE);
    const cy1 = Math.floor(b.maxY / SPATIAL_CELL_SIZE);

    const spanCells = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    if (spanCells > 64 || !Number.isFinite(spanCells)) {
      oversized.push(obj);
      continue;
    }

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = packCellKey(cx, cy);
        let list = buckets.get(key);
        if (!list) {
          list = [];
          buckets.set(key, list);
        }
        list.push(obj);
      }
    }
  }

  return { cellSize: SPATIAL_CELL_SIZE, buckets, oversized, boundsMap, orderMap };
}

// OPT: 2.4 — Consulta espacial por rectángulo del mundo preservando el orden Z original
export function queryObjectsInWorldBox(
  objects: CanvasObject[],
  qMinX: number,
  qMinY: number,
  qMaxX: number,
  qMaxY: number,
  excludeObjectIds?: string[]
): CanvasObject[] {
  if (objects.length === 0) return [];

  if (!isOptEnabled('spatialIndex') || objects.length <= 160) {
    const excludeSet =
      excludeObjectIds && excludeObjectIds.length > 0 ? new Set(excludeObjectIds) : null;
    return objects.filter((o) => {
      if (o.type === 'dimension') return false;
      if (excludeSet && excludeSet.has(o.id)) return false;
      const b = getObjectExpandedBounds(o);
      return b.maxX >= qMinX && b.minX <= qMaxX && b.maxY >= qMinY && b.minY <= qMaxY;
    });
  }

  return safeRunOpt(
    'spatialIndex',
    () => {
      let index = spatialIndexCache.get(objects);
      if (!index) {
        index = buildSpatialIndex(objects);
        spatialIndexCache.set(objects, index);
      }

      const cx0 = Math.floor(qMinX / index.cellSize);
      const cy0 = Math.floor(qMinY / index.cellSize);
      const cx1 = Math.floor(qMaxX / index.cellSize);
      const cy1 = Math.floor(qMaxY / index.cellSize);

      const excludeSet =
        excludeObjectIds && excludeObjectIds.length > 0 ? new Set(excludeObjectIds) : null;
      const seen = new Set<string>();
      const result: CanvasObject[] = [];

      const maybeAdd = (obj: CanvasObject) => {
        if (seen.has(obj.id)) return;
        if (excludeSet && excludeSet.has(obj.id)) return;
        seen.add(obj.id);
        const b = index!.boundsMap.get(obj) ?? getObjectExpandedBounds(obj);
        if (b.maxX >= qMinX && b.minX <= qMaxX && b.maxY >= qMinY && b.minY <= qMaxY) {
          result.push(obj);
        }
      };

      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const bucket = index.buckets.get(packCellKey(cx, cy));
          if (!bucket) continue;
          for (const obj of bucket) {
            maybeAdd(obj);
          }
        }
      }

      for (const obj of index.oversized) {
        maybeAdd(obj);
      }

      if (result.length > 1) {
        const om = index.orderMap;
        result.sort((a, b) => (om.get(a) ?? 0) - (om.get(b) ?? 0));
      }

      return result;
    },
    () => objects
  );
}

/**
 * Consulta objetos cercanos al punto indicado usando el índice espacial en cuadrícula.
 * Permite escalar con miles de objetos sin recorrer todo el lienzo en cada movimiento del puntero.
 */
export function queryNearbyObjects(
  objects: CanvasObject[],
  center: Point2D,
  radiusWorld: number,
  excludeObjectIds?: string[]
): CanvasObject[] {
  return queryObjectsInWorldBox(
    objects,
    center.x - radiusWorld,
    center.y - radiusWorld,
    center.x + radiusWorld,
    center.y + radiusWorld,
    excludeObjectIds
  );
}

function polarArcLocalPoint(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleDeg: number
): Point2D {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + rx * Math.cos(rad),
    y: cy + ry * Math.sin(rad),
  };
}

function isAngleInsideSweep(angleDeg: number, startDeg: number, endDeg: number): boolean {
  const norm = (a: number) => ((a % 360) + 360) % 360;
  const target = norm(angleDeg);
  const s = norm(startDeg);
  const sweep = norm(endDeg - startDeg);
  const delta = norm(target - s);
  return delta <= sweep + 0.5;
}

export function segmentIntersection(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): Point2D | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const rx = b1.x - a1.x;
  const ry = b1.y - a1.y;
  const s = (rx * dby - ry * dbx) / denom;
  const t = (rx * day - ry * dax) / denom;
  if (s >= -1e-4 && s <= 1 + 1e-4 && t >= -1e-4 && t <= 1 + 1e-4) {
    return {
      x: a1.x + s * dax,
      y: a1.y + s * day,
    };
  }
  return null;
}

export function raySegmentIntersection(
  rayOrigin: Point2D,
  rayDir: Point2D,
  b1: Point2D,
  b2: Point2D,
  minS = 0.5
): Point2D | null {
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = rayDir.x * dby - rayDir.y * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const rx = b1.x - rayOrigin.x;
  const ry = b1.y - rayOrigin.y;
  const s = (rx * dby - ry * dbx) / denom;
  const t = (rx * rayDir.y - ry * rayDir.x) / denom;
  if (s >= minS && t >= -1e-4 && t <= 1 + 1e-4) {
    return {
      x: rayOrigin.x + s * rayDir.x,
      y: rayOrigin.y + s * rayDir.y,
    };
  }
  return null;
}

export function nearestPointOnSegment(pt: Point2D, a: Point2D, b: Point2D): Point2D {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

function worldToArcCircleLocal(pt: Point2D, g: ArcCircleSnapGeom): Point2D {
  const dx = pt.x - g.center.x;
  const dy = pt.y - g.center.y;
  if (Math.abs(g.rotRad) < 1e-6) return { x: dx, y: dy };
  const cos = Math.cos(-g.rotRad);
  const sin = Math.sin(-g.rotRad);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

function arcCircleLocalToWorld(pt: Point2D, g: ArcCircleSnapGeom): Point2D {
  if (Math.abs(g.rotRad) < 1e-6) {
    return { x: g.center.x + pt.x, y: g.center.y + pt.y };
  }
  const cos = Math.cos(g.rotRad);
  const sin = Math.sin(g.rotRad);
  return {
    x: g.center.x + pt.x * cos - pt.y * sin,
    y: g.center.y + pt.x * sin + pt.y * cos,
  };
}

function isLocalPointOnArcSweep(lx: number, ly: number, g: ArcCircleSnapGeom): boolean {
  if (!g.isArc || g.startAngleDeg === undefined || g.endAngleDeg === undefined) return true;
  const deg =
    (Math.atan2(ly / Math.max(1e-6, g.ry), lx / Math.max(1e-6, g.rx)) * 180) / Math.PI + 90;
  return isAngleInsideSweep(deg, g.startAngleDeg, g.endAngleDeg);
}

export function lineArcCircleIntersections(
  p1: Point2D,
  p2: Point2D,
  g: ArcCircleSnapGeom,
  mode: 'segment' | 'ray' | 'line',
  minRayDist = 0.5
): Point2D[] {
  const l1 = worldToArcCircleLocal(p1, g);
  const l2 = worldToArcCircleLocal(p2, g);
  const dx = l2.x - l1.x;
  const dy = l2.y - l1.y;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 1e-6) return [];
  const rx = Math.max(1e-4, g.rx);
  const ry = Math.max(1e-4, g.ry);
  const ux1 = l1.x / rx;
  const uy1 = l1.y / ry;
  const udx = dx / rx;
  const udy = dy / ry;

  const A = udx * udx + udy * udy;
  const B = 2 * (ux1 * udx + uy1 * udy);
  const C = ux1 * ux1 + uy1 * uy1 - 1;
  if (A < 1e-12) return [];
  const disc = B * B - 4 * A * C;
  if (disc < -1e-5) return [];
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const rawTs =
    sqrtD < 1e-6 ? [-B / (2 * A)] : [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)];

  const minRayT = minRayDist / segLen;
  const out: Point2D[] = [];
  for (const t of rawTs) {
    if (!Number.isFinite(t)) continue;
    if (mode === 'segment' && (t < -1e-4 || t > 1 + 1e-4)) continue;
    if (mode === 'ray' && t < minRayT) continue;
    const lx = l1.x + t * dx;
    const ly = l1.y + t * dy;
    if (!isLocalPointOnArcSweep(lx, ly, g)) continue;
    out.push(arcCircleLocalToWorld({ x: lx, y: ly }, g));
  }
  return out;
}

export function arcCircleArcCircleIntersections(
  g1: ArcCircleSnapGeom,
  g2: ArcCircleSnapGeom
): Point2D[] {
  const isCirc1 = Math.abs(g1.rx - g1.ry) < 0.5;
  const isCirc2 = Math.abs(g2.rx - g2.ry) < 0.5;
  if (isCirc1 && isCirc2) {
    const r1 = (g1.rx + g1.ry) / 2;
    const r2 = (g2.rx + g2.ry) / 2;
    const dx = g2.center.x - g1.center.x;
    const dy = g2.center.y - g1.center.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-4 || d > r1 + r2 + 1e-3 || d < Math.abs(r1 - r2) - 1e-3) return [];
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const hSq = Math.max(0, r1 * r1 - a * a);
    const h = Math.sqrt(hSq);
    const px = g1.center.x + (a * dx) / d;
    const py = g1.center.y + (a * dy) / d;
    const ux = -dy / d;
    const uy = dx / d;
    const cands: Point2D[] =
      h < 1e-3
        ? [{ x: px, y: py }]
        : [
            { x: px + h * ux, y: py + h * uy },
            { x: px - h * ux, y: py - h * uy },
          ];
    return cands.filter((pt) => {
      const l1 = worldToArcCircleLocal(pt, g1);
      const l2 = worldToArcCircleLocal(pt, g2);
      return isLocalPointOnArcSweep(l1.x, l1.y, g1) && isLocalPointOnArcSweep(l2.x, l2.y, g2);
    });
  }

  // Respaldo poligonal preciso para elipses o combinaciones elipse-arco
  const startDeg = g1.isArc && g1.startAngleDeg !== undefined ? g1.startAngleDeg : 0;
  const sweepDeg =
    g1.isArc && g1.startAngleDeg !== undefined && g1.endAngleDeg !== undefined
      ? (((g1.endAngleDeg - g1.startAngleDeg) % 360) + 360) % 360 || 360
      : 360;
  const steps = 96;
  const out: Point2D[] = [];
  let prevWorld: Point2D | null = null;
  for (let i = 0; i <= steps; i++) {
    const angDeg = startDeg + (sweepDeg * i) / steps;
    const rad = ((angDeg - 90) * Math.PI) / 180;
    const wp = arcCircleLocalToWorld(
      { x: g1.rx * Math.cos(rad), y: g1.ry * Math.sin(rad) },
      g1
    );
    if (prevWorld) {
      for (const ix of lineArcCircleIntersections(prevWorld, wp, g2, 'segment')) {
        if (!out.some((e) => Math.hypot(e.x - ix.x, e.y - ix.y) < 0.75)) {
          out.push(ix);
        }
      }
    }
    prevWorld = wp;
  }
  return out;
}

export function nearestPointOnArcCircle(
  pt: Point2D,
  g: ArcCircleSnapGeom
): Point2D | null {
  const lp = worldToArcCircleLocal(pt, g);
  const rx = Math.max(1e-4, g.rx);
  const ry = Math.max(1e-4, g.ry);
  let t: number;
  if (Math.abs(rx - ry) < 0.5) {
    const r = (rx + ry) / 2;
    const len = Math.hypot(lp.x, lp.y);
    t = len < 1e-6 ? 0 : Math.atan2(lp.y, lp.x);
    let cand = { x: r * Math.cos(t), y: r * Math.sin(t) };
    if (g.isArc && g.startAngleDeg !== undefined && g.endAngleDeg !== undefined) {
      if (!isLocalPointOnArcSweep(cand.x, cand.y, g)) {
        const sRad = ((g.startAngleDeg - 90) * Math.PI) / 180;
        const eRad = ((g.endAngleDeg - 90) * Math.PI) / 180;
        const pS = { x: rx * Math.cos(sRad), y: ry * Math.sin(sRad) };
        const pE = { x: rx * Math.cos(eRad), y: ry * Math.sin(eRad) };
        cand =
          Math.hypot(pS.x - lp.x, pS.y - lp.y) <= Math.hypot(pE.x - lp.x, pE.y - lp.y)
            ? pS
            : pE;
      }
    }
    return arcCircleLocalToWorld(cand, g);
  }

  t = Math.atan2(lp.y / ry, lp.x / rx);
  for (let iter = 0; iter < 5; iter++) {
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);
    const ex = rx * cosT;
    const ey = ry * sinT;
    const dx = ex - lp.x;
    const dy = ey - lp.y;
    const dxdt = -rx * sinT;
    const dydt = ry * cosT;
    const d2xdt2 = -ex;
    const d2ydt2 = -ey;
    const f = dx * dxdt + dy * dydt;
    const fp = dxdt * dxdt + dydt * dydt + dx * d2xdt2 + dy * d2ydt2;
    if (Math.abs(fp) < 1e-8) break;
    t -= f / fp;
  }
  let cand = { x: rx * Math.cos(t), y: ry * Math.sin(t) };
  if (g.isArc && g.startAngleDeg !== undefined && g.endAngleDeg !== undefined) {
    if (!isLocalPointOnArcSweep(cand.x, cand.y, g)) {
      const sRad = ((g.startAngleDeg - 90) * Math.PI) / 180;
      const eRad = ((g.endAngleDeg - 90) * Math.PI) / 180;
      const pS = { x: rx * Math.cos(sRad), y: ry * Math.sin(sRad) };
      const pE = { x: rx * Math.cos(eRad), y: ry * Math.sin(eRad) };
      cand =
        Math.hypot(pS.x - lp.x, pS.y - lp.y) <= Math.hypot(pE.x - lp.x, pE.y - lp.y)
          ? pS
          : pE;
    }
  }
  return arcCircleLocalToWorld(cand, g);
}

export function perpendicularPointsOnArcCircle(
  baseWorld: Point2D,
  g: ArcCircleSnapGeom
): Point2D[] {
  if (Math.abs(g.rx - g.ry) < 0.5) {
    if (Math.hypot(baseWorld.x - g.center.x, baseWorld.y - g.center.y) < 1e-3) return [];
    return lineArcCircleIntersections(baseWorld, g.center, g, 'line');
  }
  const near = nearestPointOnArcCircle(baseWorld, g);
  return near ? [near] : [];
}

const POLYGON_OR_POLYLINE_KINDS = new Set<ShapeObject['shapeKind']>([
  'rectangle',
  'square',
  'rounded-rect',
  'triangle',
  'right-triangle',
  'right-trapezoid',
  'trapezoid',
  'parallelogram',
  'diamond',
  'pentagon',
  'hexagon',
  'octagon',
  'polygon',
  'star',
  'polyline',
  'custom-polygon',
]);

const CENTER_SHAPE_KINDS = new Set<ShapeObject['shapeKind']>([
  'circle',
  'ellipse',
  'sphere',
  'arc',
  'pentagon',
  'hexagon',
  'octagon',
  'polygon',
]);

export function extractSnapGeometry(objects: CanvasObject[]): SnapGeometryPool {
  const pool: SnapGeometryPool = {
    endpoints: [],
    midpoints: [],
    centers: [],
    quadrants: [],
    segments: [],
    arcsCircles: [],
  };

  for (const obj of objects) {
    if (obj.type === 'dimension') continue;

    if (obj.type === 'line') {
      const s = localToWorld(obj.startPoint, obj);
      const e = localToWorld(obj.endPoint, obj);
      if (obj.lineKind === 'orthogonal') {
        const midX = (obj.startPoint.x + obj.endPoint.x) / 2;
        const p1 = localToWorld({ x: midX, y: obj.startPoint.y }, obj);
        const p2 = localToWorld({ x: midX, y: obj.endPoint.y }, obj);
        const segs: [Point2D, Point2D][] = [
          [s, p1],
          [p1, p2],
          [p2, e],
        ];
        pool.endpoints.push(
          { point: s, objectId: obj.id, seg: [s, p1] },
          { point: e, objectId: obj.id, seg: [p2, e] }
        );
        for (const seg of segs) {
          pool.segments.push({ a: seg[0], b: seg[1], objectId: obj.id });
          pool.midpoints.push({
            point: { x: (seg[0].x + seg[1].x) / 2, y: (seg[0].y + seg[1].y) / 2 },
            objectId: obj.id,
            seg,
          });
        }
      } else {
        const seg: [Point2D, Point2D] = [s, e];
        pool.segments.push({ a: s, b: e, objectId: obj.id });
        pool.endpoints.push(
          { point: s, objectId: obj.id, seg },
          { point: e, objectId: obj.id, seg }
        );
        pool.midpoints.push({
          point: { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 },
          objectId: obj.id,
          seg,
        });
      }
      continue;
    }

    if (obj.type === 'shape') {
      if (CENTER_SHAPE_KINDS.has(obj.shapeKind)) {
        pool.centers.push({
          point: localToWorld({ x: obj.width / 2, y: obj.height / 2 }, obj),
          objectId: obj.id,
        });
      }

      if (
        obj.shapeKind === 'circle' ||
        obj.shapeKind === 'ellipse' ||
        obj.shapeKind === 'sphere'
      ) {
        const pad = obj.strokeWidth / 2 + 2;
        const rx = Math.max(3, (obj.width - pad * 2) / 2);
        const ry = Math.max(3, (obj.height - pad * 2) / 2);
        const cx = obj.width / 2;
        const cy = obj.height / 2;
        const worldCenter = localToWorld({ x: cx, y: cy }, obj);
        pool.arcsCircles.push({
          objectId: obj.id,
          center: worldCenter,
          rx,
          ry,
          rotRad: ((obj.rotation || 0) * Math.PI) / 180,
          isArc: false,
        });
        const quads: Point2D[] = [
          { x: cx, y: cy - ry },
          { x: cx + rx, y: cy },
          { x: cx, y: cy + ry },
          { x: cx - rx, y: cy },
        ];
        for (const qp of quads) {
          pool.quadrants.push({
            point: localToWorld(qp, obj),
            objectId: obj.id,
          });
        }
        continue;
      }

      if (obj.shapeKind === 'semicircle') {
        const pad = obj.strokeWidth / 2 + 2;
        const iw = Math.max(6, obj.width - pad * 2);
        const ih = Math.max(6, obj.height - pad * 2);
        const rx = iw / 2;
        const ry = ih * 0.72;
        const baseY = obj.height - pad - ih * 0.14;
        const cx = obj.width / 2;
        const pLeft = localToWorld({ x: cx - rx, y: baseY }, obj);
        const pRight = localToWorld({ x: cx + rx, y: baseY }, obj);
        const pTop = localToWorld({ x: cx, y: baseY - ry }, obj);
        const pCenter = localToWorld({ x: cx, y: baseY }, obj);
        pool.centers.push({ point: pCenter, objectId: obj.id });
        pool.endpoints.push(
          { point: pLeft, objectId: obj.id, seg: [pLeft, pRight] },
          { point: pRight, objectId: obj.id, seg: [pLeft, pRight] }
        );
        pool.segments.push({ a: pLeft, b: pRight, objectId: obj.id });
        pool.midpoints.push({
          point: pCenter,
          objectId: obj.id,
          seg: [pLeft, pRight],
        });
        pool.arcsCircles.push({
          objectId: obj.id,
          center: pCenter,
          rx,
          ry,
          rotRad: ((obj.rotation || 0) * Math.PI) / 180,
          isArc: true,
          startAngleDeg: 270,
          endAngleDeg: 90,
        });
        pool.quadrants.push(
          { point: pLeft, objectId: obj.id },
          { point: pTop, objectId: obj.id },
          { point: pRight, objectId: obj.id }
        );
        continue;
      }

      if (obj.shapeKind === 'arc') {
        const cx = obj.width / 2;
        const cy = obj.height / 2;
        const rx = Math.max(4, obj.width / 2 - 4);
        const ry = Math.max(4, obj.height / 2 - 4);
        const sa = obj.arcStartAngle ?? 0;
        const ea = obj.arcEndAngle ?? 220;
        const sweep = (((ea - sa) % 360) + 360) % 360;
        const worldCenter = localToWorld({ x: cx, y: cy }, obj);
        pool.arcsCircles.push({
          objectId: obj.id,
          center: worldCenter,
          rx,
          ry,
          rotRad: ((obj.rotation || 0) * Math.PI) / 180,
          isArc: true,
          startAngleDeg: sa,
          endAngleDeg: ea,
        });
        const pStart = localToWorld(polarArcLocalPoint(cx, cy, rx, ry, sa), obj);
        const pEnd = localToWorld(polarArcLocalPoint(cx, cy, rx, ry, ea), obj);
        const pMid = localToWorld(
          polarArcLocalPoint(cx, cy, rx, ry, sa + sweep / 2),
          obj
        );
        pool.endpoints.push(
          { point: pStart, objectId: obj.id },
          { point: pEnd, objectId: obj.id }
        );
        pool.midpoints.push({
          point: pMid,
          objectId: obj.id,
          seg: [pStart, pEnd],
        });
        for (const deg of [0, 90, 180, 270]) {
          if (isAngleInsideSweep(deg, sa, ea)) {
            pool.quadrants.push({
              point: localToWorld(polarArcLocalPoint(cx, cy, rx, ry, deg), obj),
              objectId: obj.id,
            });
          }
        }
        continue;
      }

      if (POLYGON_OR_POLYLINE_KINDS.has(obj.shapeKind)) {
        const geom = getShapeEditableGeometry(obj);
        if (!geom || geom.vertices.length < 2) continue;
        const worldVerts = geom.vertices.map((v) => localToWorld(v, obj));
        const edgeCount = geom.closed ? worldVerts.length : worldVerts.length - 1;
        for (let i = 0; i < worldVerts.length; i++) {
          const nextSeg: [Point2D, Point2D] | undefined =
            i < edgeCount ? [worldVerts[i], worldVerts[(i + 1) % worldVerts.length]] : undefined;
          pool.endpoints.push({ point: worldVerts[i], objectId: obj.id, seg: nextSeg });
        }
        for (let i = 0; i < edgeCount; i++) {
          const a = worldVerts[i];
          const b = worldVerts[(i + 1) % worldVerts.length];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-3) continue;
          const seg: [Point2D, Point2D] = [a, b];
          pool.segments.push({ a, b, objectId: obj.id });
          pool.midpoints.push({
            point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            objectId: obj.id,
            seg,
          });
        }
      }
    }
  }

  return pool;
}

/**
 * Comprueba si existe algún extremo/vértice de otro objeto visible dentro del radio indicado.
 * Usado en Selección para priorizar el objeto de abajo cuando el clic queda entre 5 y 8 px de un asa.
 */
export function hasOtherObjectEndpointNearPoint(
  pt: Point2D,
  visibleObjects: CanvasObject[],
  excludeObjectId: string,
  radiusWorld: number
): boolean {
  const nearby = queryNearbyObjects(visibleObjects, pt, radiusWorld + 4, [excludeObjectId]);
  if (nearby.length === 0) return false;
  const pool = extractSnapGeometry(nearby);
  for (const ep of pool.endpoints) {
    if (Math.hypot(ep.point.x - pt.x, ep.point.y - pt.y) <= radiusWorld) {
      return true;
    }
  }
  return false;
}
