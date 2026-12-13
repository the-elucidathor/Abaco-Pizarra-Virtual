import type { CanvasObject, LineObject, Point2D, ShapeObject } from '../../types/whiteboard';
import { uid } from '../id';
import {
  buildLineObjectFromWorldEndpoints,
  buildPolylineShapeFromWorldPoints,
  getArcGeometryWorld,
  getShapeCutPolygonWorld,
  localToWorld,
} from '../geometryCad';

export interface CadArcPreview {
  center: Point2D;
  radius: number;
  startAngle: number;
  endAngle: number;
}

export interface CadCutExtendPreview {
  mode: 'trim' | 'extend';
  targetId: string;
  highlightSegments: [Point2D, Point2D][];
  highlightArc?: CadArcPreview;
  intersectionPoints: Point2D[];
}

export interface CadCutExtendResult {
  targetId: string;
  preview: CadCutExtendPreview;
  replacements: CanvasObject[];
}

export interface CadCutOptions {
  extendBoundaries: boolean;
  preferredTargetId?: string;
}

interface SegPrimitive {
  kind: 'segment';
  a: Point2D;
  b: Point2D;
}

interface CircleArcPrimitive {
  kind: 'circle' | 'arc';
  center: Point2D;
  radius: number;
  startAngle: number; // SVG deg (0=top, 90=right, CW)
  sweepDeg: number; // (0, 360]
}

type BoundaryPrimitive = SegPrimitive | CircleArcPrimitive;

const INTERSECT_EPS = 1e-4;
const MIN_FRAGMENT_LEN = 1.5;
const MIN_ARC_SWEEP_DEG = 0.6;

function normalizeDeg360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function worldDirToSvgDeg(dx: number, dy: number): number {
  return normalizeDeg360((Math.atan2(dy, dx) * 180) / Math.PI + 90);
}

function svgDegToWorldPoint(center: Point2D, radius: number, deg: number): Point2D {
  const rad = ((deg - 90) * Math.PI) / 180;
  return {
    x: center.x + radius * Math.cos(rad),
    y: center.y + radius * Math.sin(rad),
  };
}

function distPt(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function pointToSegDist(p: Point2D, a: Point2D, b: Point2D): { dist: number; t: number; proj: Point2D } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return { dist: distPt(p, a), t: 0, proj: { ...a } };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { dist: distPt(p, proj), t, proj };
}

function isAngleOnArcSweep(angleDeg: number, startAngle: number, sweepDeg: number, tolDeg = 0.08): boolean {
  if (sweepDeg >= 359.8) return true;
  const off = normalizeDeg360(angleDeg - startAngle);
  if (off <= sweepDeg + tolDeg) return true;
  if (360 - off <= tolDeg) return true;
  return false;
}

function angleOffsetOnSweep(angleDeg: number, startAngle: number, sweepDeg: number): number {
  const off = normalizeDeg360(angleDeg - startAngle);
  if (off > sweepDeg && 360 - off < 0.25) return 0;
  return off;
}

function isNonTrimmableObject(obj: CanvasObject): boolean {
  if (
    obj.type === 'text' ||
    obj.type === 'sticky' ||
    obj.type === 'equation' ||
    obj.type === 'graph' ||
    obj.type === 'image' ||
    obj.type === 'document' ||
    obj.type === 'dimension' ||
    obj.type === 'table' ||
    obj.type === 'stroke'
  ) {
    return true;
  }
  return false;
}

function getCircularArcWorldDef(obj: ShapeObject): CircleArcPrimitive | null {
  if (obj.shapeKind === 'circle') {
    const w = Math.max(10, obj.width);
    const h = Math.max(10, obj.height);
    const sw = obj.strokeWidth;
    const pad = sw / 2 + 2;
    const iw = Math.max(6, w - pad * 2);
    const ih = Math.max(6, h - pad * 2);
    if (Math.abs(iw - ih) > 1.5) return null; // non-circular ellipse handled as polygon
    return {
      kind: 'circle',
      center: { x: obj.x + w / 2, y: obj.y + h / 2 },
      radius: (iw + ih) / 4,
      startAngle: 0,
      sweepDeg: 360,
    };
  }

  if (obj.shapeKind === 'arc') {
    const w = Math.max(10, obj.width);
    const h = Math.max(10, obj.height);
    const rx = Math.max(4, w / 2 - 4);
    const ry = Math.max(4, h / 2 - 4);
    if (Math.abs(rx - ry) > 1.5) return null;
    const geom = getArcGeometryWorld(obj);
    if (geom.sweepDeg >= 359.8) {
      return {
        kind: 'circle',
        center: geom.center,
        radius: (rx + ry) / 2,
        startAngle: 0,
        sweepDeg: 360,
      };
    }
    const degStart = worldDirToSvgDeg(
      geom.startPoint.x - geom.center.x,
      geom.startPoint.y - geom.center.y
    );
    const degMid = worldDirToSvgDeg(
      geom.midPoint.x - geom.center.x,
      geom.midPoint.y - geom.center.y
    );
    const degEnd = worldDirToSvgDeg(
      geom.endPoint.x - geom.center.x,
      geom.endPoint.y - geom.center.y
    );
    const cwMid = normalizeDeg360(degMid - degStart);
    const cwEnd = normalizeDeg360(degEnd - degStart);
    const startAngle = cwMid <= cwEnd ? degStart : degEnd;
    const endAngle = cwMid <= cwEnd ? degEnd : degStart;
    const sweepDeg = normalizeDeg360(endAngle - startAngle);
    return {
      kind: 'arc',
      center: geom.center,
      radius: (rx + ry) / 2,
      startAngle,
      sweepDeg: sweepDeg > 1e-4 ? sweepDeg : 360,
    };
  }

  return null;
}

function getLineWorldPoints(line: LineObject): Point2D[] {
  const s = localToWorld(line.startPoint, line);
  const e = localToWorld(line.endPoint, line);
  if (line.lineKind === 'orthogonal') {
    const midX = (line.startPoint.x + line.endPoint.x) / 2;
    const p1 = localToWorld({ x: midX, y: line.startPoint.y }, line);
    const p2 = localToWorld({ x: midX, y: line.endPoint.y }, line);
    const pts: Point2D[] = [s];
    if (distPt(s, p1) > 1e-3) pts.push(p1);
    if (distPt(pts[pts.length - 1], p2) > 1e-3) pts.push(p2);
    if (distPt(pts[pts.length - 1], e) > 1e-3) pts.push(e);
    return pts;
  }
  return [s, e];
}

function getPolylineWorldPoints(shape: ShapeObject): Point2D[] {
  const w = Math.max(10, shape.width);
  const h = Math.max(10, shape.height);
  const pad = shape.strokeWidth / 2 + 2;
  const raw =
    shape.customPoints && shape.customPoints.length >= 2
      ? shape.customPoints
      : [
          { x: pad, y: h - pad },
          { x: w * 0.38, y: pad },
          { x: w * 0.65, y: h * 0.68 },
          { x: w - pad, y: pad + 4 },
        ];
  return raw.map((p) => {
    const lx = shape.flipX ? w - p.x : p.x;
    const ly = shape.flipY ? h - p.y : p.y;
    return localToWorld({ x: lx, y: ly }, shape);
  });
}

function buildArcShapeFromWorldCircle(
  template: ShapeObject,
  center: Point2D,
  radius: number,
  startAngle: number,
  endAngle: number,
  id: string,
  zIndex: number
): ShapeObject {
  const size = Math.max(12, radius * 2 + 8);
  return {
    ...template,
    id,
    type: 'shape',
    shapeKind: 'arc',
    x: center.x - size / 2,
    y: center.y - size / 2,
    width: size,
    height: size,
    rotation: 0,
    flipX: undefined,
    flipY: undefined,
    fillColor: 'transparent',
    startCap: undefined,
    endCap: undefined,
    customPoints: undefined,
    customVertices: undefined,
    arcStartAngle: Number(normalizeDeg360(startAngle).toFixed(5)),
    arcEndAngle: Number(normalizeDeg360(endAngle).toFixed(5)),
    zIndex,
  };
}

function extractBoundaryPrimitives(
  objects: CanvasObject[],
  excludeObjectId: string
): BoundaryPrimitive[] {
  const out: BoundaryPrimitive[] = [];
  for (const obj of objects) {
    if (obj.id === excludeObjectId) continue;
    if (isNonTrimmableObject(obj)) continue;

    if (obj.type === 'line') {
      if (obj.lineKind === 'connector') {
        const s = obj.startPoint;
        const e = obj.endPoint;
        const ctrl = obj.controlPoint || { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 - 36 };
        let prev = localToWorld(s, obj);
        for (let i = 1; i <= 16; i++) {
          const t = i / 16;
          const mt = 1 - t;
          const pt = localToWorld(
            {
              x: mt * mt * s.x + 2 * mt * t * ctrl.x + t * t * e.x,
              y: mt * mt * s.y + 2 * mt * t * ctrl.y + t * t * e.y,
            },
            obj
          );
          if (distPt(prev, pt) > 1e-4) out.push({ kind: 'segment', a: prev, b: pt });
          prev = pt;
        }
        continue;
      }
      const pts = getLineWorldPoints(obj);
      for (let i = 0; i < pts.length - 1; i++) {
        if (distPt(pts[i], pts[i + 1]) > 1e-4) {
          out.push({ kind: 'segment', a: pts[i], b: pts[i + 1] });
        }
      }
      continue;
    }

    if (obj.type === 'shape') {
      const circArc = getCircularArcWorldDef(obj);
      if (circArc) {
        out.push(circArc);
        continue;
      }
      if (obj.shapeKind === 'polyline') {
        const pts = getPolylineWorldPoints(obj);
        for (let i = 0; i < pts.length - 1; i++) {
          if (distPt(pts[i], pts[i + 1]) > 1e-4) {
            out.push({ kind: 'segment', a: pts[i], b: pts[i + 1] });
          }
        }
        continue;
      }
      const poly = getShapeCutPolygonWorld(obj);
      if (poly && poly.pts.length >= 2) {
        const count = poly.closed ? poly.pts.length : poly.pts.length - 1;
        for (let i = 0; i < count; i++) {
          const a = poly.pts[i];
          const b = poly.pts[(i + 1) % poly.pts.length];
          if (distPt(a, b) > 1e-4) {
            out.push({ kind: 'segment', a, b });
          }
        }
      }
    }
  }
  return out;
}

/**
 * Analytic intersection between infinite/bounded line (a1 -> a2) and boundary line (b1 -> b2).
 */
export function intersectLineAndSegmentBoundary(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D,
  extendBoundary: boolean
): { pt: Point2D; tA: number; tB: number } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-7) return null;

  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const tA = (qpx * dby - qpy * dbx) / denom;
  const tB = (qpx * day - qpy * dax) / denom;
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return null;
  if (!extendBoundary && (tB < -INTERSECT_EPS || tB > 1 + INTERSECT_EPS)) return null;

  return {
    pt: { x: a1.x + tA * dax, y: a1.y + tA * day },
    tA,
    tB,
  };
}

/**
 * Analytic intersection between line (a1 -> a2) and circle/arc boundary.
 */
export function intersectLineAndCircleBoundary(
  a1: Point2D,
  a2: Point2D,
  circle: CircleArcPrimitive,
  extendBoundary: boolean
): { pt: Point2D; tLine: number; angleDeg: number }[] {
  const dx = a2.x - a1.x;
  const dy = a2.y - a1.y;
  const a = dx * dx + dy * dy;
  if (a < 1e-9) return [];

  const fx = a1.x - circle.center.x;
  const fy = a1.y - circle.center.y;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - circle.radius * circle.radius;
  const disc = b * b - 4 * a * c;
  if (disc < -1e-6) return [];

  const clampedDisc = Math.max(0, disc);
  const sqrtD = Math.sqrt(clampedDisc);
  const ts = sqrtD < 1e-6 ? [-b / (2 * a)] : [(-b - sqrtD) / (2 * a), (-b + sqrtD) / (2 * a)];

  const results: { pt: Point2D; tLine: number; angleDeg: number }[] = [];
  for (const tLine of ts) {
    if (!Number.isFinite(tLine)) continue;
    const pt = { x: a1.x + tLine * dx, y: a1.y + tLine * dy };
    const angleDeg = worldDirToSvgDeg(pt.x - circle.center.x, pt.y - circle.center.y);
    if (
      !extendBoundary &&
      circle.kind === 'arc' &&
      !isAngleOnArcSweep(angleDeg, circle.startAngle, circle.sweepDeg)
    ) {
      continue;
    }
    results.push({ pt, tLine, angleDeg });
  }
  return results;
}

/**
 * Analytic intersection between two circles/arcs.
 */
export function intersectCircleAndCircleBoundary(
  c1: CircleArcPrimitive,
  c2: CircleArcPrimitive,
  extendBoundary2: boolean
): { pt: Point2D; angle1Deg: number; angle2Deg: number }[] {
  const dx = c2.center.x - c1.center.x;
  const dy = c2.center.y - c1.center.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return []; // concentric
  if (d > c1.radius + c2.radius + 1e-4) return []; // separate
  if (d < Math.abs(c1.radius - c2.radius) - 1e-4) return []; // contained

  const a = (c1.radius * c1.radius - c2.radius * c2.radius + d * d) / (2 * d);
  const hSq = c1.radius * c1.radius - a * a;
  const h = hSq > 1e-7 ? Math.sqrt(hSq) : 0;

  const ux = dx / d;
  const uy = dy / d;
  const px = c1.center.x + a * ux;
  const py = c1.center.y + a * uy;

  const candidates: Point2D[] =
    h < 1e-5
      ? [{ x: px, y: py }]
      : [
          { x: px + h * -uy, y: py + h * ux },
          { x: px - h * -uy, y: py - h * ux },
        ];

  const out: { pt: Point2D; angle1Deg: number; angle2Deg: number }[] = [];
  for (const pt of candidates) {
    const angle1Deg = worldDirToSvgDeg(pt.x - c1.center.x, pt.y - c1.center.y);
    const angle2Deg = worldDirToSvgDeg(pt.x - c2.center.x, pt.y - c2.center.y);
    if (
      !extendBoundary2 &&
      c2.kind === 'arc' &&
      !isAngleOnArcSweep(angle2Deg, c2.startAngle, c2.sweepDeg)
    ) {
      continue;
    }
    out.push({ pt, angle1Deg, angle2Deg });
  }
  return out;
}

function collectSegmentIntersections(
  a1: Point2D,
  a2: Point2D,
  boundaries: BoundaryPrimitive[],
  extendBoundaries: boolean
): { t: number; pt: Point2D }[] {
  const segLen = distPt(a1, a2);
  if (segLen < 1e-6) return [];
  const endTol = Math.min(0.02, 0.5 / segLen);
  const raw: { t: number; pt: Point2D }[] = [];

  for (const b of boundaries) {
    if (b.kind === 'segment') {
      const ix = intersectLineAndSegmentBoundary(a1, a2, b.a, b.b, extendBoundaries);
      if (ix && ix.tA > endTol && ix.tA < 1 - endTol) {
        raw.push({ t: ix.tA, pt: ix.pt });
      }
    } else {
      const hits = intersectLineAndCircleBoundary(a1, a2, b, extendBoundaries);
      for (const h of hits) {
        if (h.tLine > endTol && h.tLine < 1 - endTol) {
          raw.push({ t: h.tLine, pt: h.pt });
        }
      }
    }
  }

  raw.sort((u, v) => u.t - v.t);
  const deduped: { t: number; pt: Point2D }[] = [];
  for (const item of raw) {
    if (deduped.length === 0 || distPt(deduped[deduped.length - 1].pt, item.pt) > 0.5) {
      deduped.push(item);
    }
  }
  return deduped;
}

function collectCircleArcIntersections(
  target: CircleArcPrimitive,
  boundaries: BoundaryPrimitive[],
  extendBoundaries: boolean
): { offsetDeg: number; absDeg: number; pt: Point2D }[] {
  const raw: { offsetDeg: number; absDeg: number; pt: Point2D }[] = [];
  const isClosed = target.kind === 'circle' || target.sweepDeg >= 359.8;
  const endDegTol = isClosed ? 0 : Math.min(0.8, (0.5 / Math.max(4, target.radius)) * (180 / Math.PI));

  for (const b of boundaries) {
    if (b.kind === 'segment') {
      const hits = intersectLineAndCircleBoundary(b.a, b.b, target, false);
      for (const h of hits) {
        if (!extendBoundaries && (h.tLine < -INTERSECT_EPS || h.tLine > 1 + INTERSECT_EPS)) {
          continue;
        }
        if (!isClosed && !isAngleOnArcSweep(h.angleDeg, target.startAngle, target.sweepDeg, 0.05)) {
          continue;
        }
        const off = angleOffsetOnSweep(h.angleDeg, target.startAngle, target.sweepDeg);
        if (!isClosed && (off <= endDegTol || off >= target.sweepDeg - endDegTol)) continue;
        raw.push({ offsetDeg: off, absDeg: h.angleDeg, pt: h.pt });
      }
    } else {
      const hits = intersectCircleAndCircleBoundary(target, b, extendBoundaries);
      for (const h of hits) {
        if (!isClosed && !isAngleOnArcSweep(h.angle1Deg, target.startAngle, target.sweepDeg, 0.05)) {
          continue;
        }
        const off = angleOffsetOnSweep(h.angle1Deg, target.startAngle, target.sweepDeg);
        if (!isClosed && (off <= endDegTol || off >= target.sweepDeg - endDegTol)) continue;
        raw.push({ offsetDeg: off, absDeg: h.angle1Deg, pt: h.pt });
      }
    }
  }

  raw.sort((u, v) => u.offsetDeg - v.offsetDeg);
  const deduped: { offsetDeg: number; absDeg: number; pt: Point2D }[] = [];
  for (const item of raw) {
    if (deduped.length === 0 || distPt(deduped[deduped.length - 1].pt, item.pt) > 0.5) {
      deduped.push(item);
    }
  }
  if (isClosed && deduped.length >= 2) {
    if (distPt(deduped[0].pt, deduped[deduped.length - 1].pt) <= 0.5) {
      deduped.pop();
    }
  }
  return deduped;
}

function splitPolylineByU(pts: Point2D[], uStart: number, uEnd: number): Point2D[] {
  const segCount = pts.length - 1;
  const clampedStart = Math.max(0, Math.min(segCount, uStart));
  const clampedEnd = Math.max(0, Math.min(segCount, uEnd));
  if (clampedEnd - clampedStart <= 1e-5) return [];

  const evalAtU = (u: number): Point2D => {
    const idx = Math.min(segCount - 1, Math.max(0, Math.floor(u)));
    const t = Math.max(0, Math.min(1, u - idx));
    const a = pts[idx];
    const b = pts[idx + 1];
    return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
  };

  const out: Point2D[] = [evalAtU(clampedStart)];
  const firstInner = Math.floor(clampedStart) + 1;
  const lastInner = Math.ceil(clampedEnd) - 1;
  for (let i = firstInner; i <= lastInner; i++) {
    const v = pts[i];
    if (distPt(out[out.length - 1], v) > 1e-3) {
      out.push(v);
    }
  }
  const endPt = evalAtU(clampedEnd);
  if (distPt(out[out.length - 1], endPt) > 1e-3) {
    out.push(endPt);
  }
  return out;
}

function polylineLength(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length - 1; i++) sum += distPt(pts[i], pts[i + 1]);
  return sum;
}

function trimCandidateObject(
  obj: CanvasObject,
  clickWorld: Point2D,
  tolerance: number,
  allObjects: CanvasObject[],
  startZIndex: number,
  extendBoundaries: boolean
): CadCutExtendResult | null {
  if (isNonTrimmableObject(obj)) return null;

  // 1. Straight / segment / arrow / orthogonal LineObject
  if (obj.type === 'line' && obj.lineKind !== 'connector') {
    const pts = getLineWorldPoints(obj);
    if (pts.length < 2) return null;

    if (pts.length === 2) {
      const [s, e] = pts;
      const hit = pointToSegDist(clickWorld, s, e);
      if (hit.dist > tolerance) return null;

      const boundaries = extractBoundaryPrimitives(allObjects, obj.id);
      const cuts = collectSegmentIntersections(s, e, boundaries, extendBoundaries);
      if (cuts.length === 0) return null;

      let prevT = 0;
      let nextT = 1;
      let prevPt = s;
      let nextPt = e;
      const ixPts: Point2D[] = [];

      for (const c of cuts) {
        if (c.t < hit.t) {
          prevT = c.t;
          prevPt = c.pt;
        } else {
          nextT = c.t;
          nextPt = c.pt;
          break;
        }
      }
      if (prevT > 0) ixPts.push(prevPt);
      if (nextT < 1) ixPts.push(nextPt);

      const replacements: CanvasObject[] = [];
      let z = startZIndex;
      if (prevT > 0 && distPt(s, prevPt) >= MIN_FRAGMENT_LEN) {
        replacements.push(
          buildLineObjectFromWorldEndpoints(
            { ...obj, startCap: obj.startCap, endCap: 'none' },
            s,
            prevPt,
            uid('line'),
            z++
          )
        );
      }
      if (nextT < 1 && distPt(nextPt, e) >= MIN_FRAGMENT_LEN) {
        replacements.push(
          buildLineObjectFromWorldEndpoints(
            { ...obj, startCap: 'none', endCap: obj.endCap },
            nextPt,
            e,
            uid('line'),
            z++
          )
        );
      }

      return {
        targetId: obj.id,
        preview: {
          mode: 'trim',
          targetId: obj.id,
          highlightSegments: [[prevPt, nextPt]],
          intersectionPoints: ixPts,
        },
        replacements,
      };
    }

    // Orthogonal multi-segment line treated as polyline chain
    return trimOpenPolylinePoints(
      obj,
      pts,
      clickWorld,
      tolerance,
      allObjects,
      startZIndex,
      extendBoundaries,
      obj.startCap,
      obj.endCap
    );
  }

  // 2. Circle & Arc ShapeObjects (analytic!)
  if (obj.type === 'shape') {
    const circArc = getCircularArcWorldDef(obj);
    if (circArc) {
      const vClick = {
        x: clickWorld.x - circArc.center.x,
        y: clickWorld.y - circArc.center.y,
      };
      const rClick = Math.hypot(vClick.x, vClick.y);
      if (Math.abs(rClick - circArc.radius) > tolerance) return null;

      const clickDeg = worldDirToSvgDeg(vClick.x, vClick.y);
      const isClosed = circArc.kind === 'circle' || circArc.sweepDeg >= 359.8;
      if (!isClosed && !isAngleOnArcSweep(clickDeg, circArc.startAngle, circArc.sweepDeg, 2)) {
        return null;
      }

      const boundaries = extractBoundaryPrimitives(allObjects, obj.id);
      const cuts = collectCircleArcIntersections(circArc, boundaries, extendBoundaries);

      if (isClosed) {
        if (cuts.length < 2) return null;
        const clickOff = angleOffsetOnSweep(clickDeg, circArc.startAngle, 360);
        let idxBefore = cuts.length - 1;
        for (let i = 0; i < cuts.length; i++) {
          if (cuts[i].offsetDeg <= clickOff) idxBefore = i;
          else break;
        }
        const idxAfter = (idxBefore + 1) % cuts.length;
        const startCut = cuts[idxBefore];
        const endCut = cuts[idxAfter];
        const trimSweep = normalizeDeg360(endCut.absDeg - startCut.absDeg);
        const keepSweep = 360 - trimSweep;

        const replacements: CanvasObject[] = [];
        if (keepSweep >= MIN_ARC_SWEEP_DEG) {
          replacements.push(
            buildArcShapeFromWorldCircle(
              obj,
              circArc.center,
              circArc.radius,
              endCut.absDeg,
              startCut.absDeg,
              uid('shp'),
              startZIndex
            )
          );
        }

        return {
          targetId: obj.id,
          preview: {
            mode: 'trim',
            targetId: obj.id,
            highlightSegments: [],
            highlightArc: {
              center: circArc.center,
              radius: circArc.radius,
              startAngle: startCut.absDeg,
              endAngle: endCut.absDeg,
            },
            intersectionPoints: [startCut.pt, endCut.pt],
          },
          replacements,
        };
      }

      // Open Arc trim
      if (cuts.length === 0) return null;
      const clickOff = angleOffsetOnSweep(clickDeg, circArc.startAngle, circArc.sweepDeg);
      let prevOff = 0;
      let prevDeg = circArc.startAngle;
      let prevPt: Point2D | null = null;
      let nextOff = circArc.sweepDeg;
      let nextDeg = normalizeDeg360(circArc.startAngle + circArc.sweepDeg);
      let nextPt: Point2D | null = null;

      for (const c of cuts) {
        if (c.offsetDeg < clickOff) {
          prevOff = c.offsetDeg;
          prevDeg = c.absDeg;
          prevPt = c.pt;
        } else {
          nextOff = c.offsetDeg;
          nextDeg = c.absDeg;
          nextPt = c.pt;
          break;
        }
      }

      const ixPts: Point2D[] = [];
      if (prevPt) ixPts.push(prevPt);
      if (nextPt) ixPts.push(nextPt);

      const replacements: CanvasObject[] = [];
      let z = startZIndex;
      if (prevPt && prevOff >= MIN_ARC_SWEEP_DEG) {
        replacements.push(
          buildArcShapeFromWorldCircle(
            obj,
            circArc.center,
            circArc.radius,
            circArc.startAngle,
            prevDeg,
            uid('shp'),
            z++
          )
        );
      }
      if (nextPt && circArc.sweepDeg - nextOff >= MIN_ARC_SWEEP_DEG) {
        replacements.push(
          buildArcShapeFromWorldCircle(
            obj,
            circArc.center,
            circArc.radius,
            nextDeg,
            circArc.startAngle + circArc.sweepDeg,
            uid('shp'),
            z++
          )
        );
      }

      return {
        targetId: obj.id,
        preview: {
          mode: 'trim',
          targetId: obj.id,
          highlightSegments: [],
          highlightArc: {
            center: circArc.center,
            radius: circArc.radius,
            startAngle: prevDeg,
            endAngle: nextDeg,
          },
          intersectionPoints: ixPts,
        },
        replacements,
      };
    }

    // 3. Polyline ShapeObject
    if (obj.shapeKind === 'polyline') {
      const pts = getPolylineWorldPoints(obj);
      if (pts.length < 2) return null;
      return trimOpenPolylinePoints(
        obj,
        pts,
        clickWorld,
        tolerance,
        allObjects,
        startZIndex,
        extendBoundaries,
        obj.startCap,
        obj.endCap
      );
    }

    // 4. Closed polygon ShapeObject -> trim touched perimeter span and open into polyline
    const poly = getShapeCutPolygonWorld(obj);
    if (poly && poly.closed && poly.pts.length >= 3) {
      let bestEdgeIdx = -1;
      let bestDist = Infinity;
      let bestT = 0;
      const verts = poly.pts;
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        const d = pointToSegDist(clickWorld, a, b);
        if (d.dist < bestDist) {
          bestDist = d.dist;
          bestEdgeIdx = i;
          bestT = d.t;
        }
      }
      if (bestEdgeIdx < 0 || bestDist > tolerance) return null;

      const boundaries = extractBoundaryPrimitives(allObjects, obj.id);
      const allCuts: { u: number; pt: Point2D }[] = [];
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        const segCuts = collectSegmentIntersections(a, b, boundaries, extendBoundaries);
        for (const sc of segCuts) {
          allCuts.push({ u: i + sc.t, pt: sc.pt });
        }
      }
      if (allCuts.length === 0) return null;
      allCuts.sort((a, b) => a.u - b.u);

      const totalU = verts.length;
      const clickU = bestEdgeIdx + bestT;
      // Rotate ring starting from edge after click or find bracketing cuts cleanly around ring
      if (allCuts.length === 1) {
        // 1 intersection on a single edge: trim from that intersection to the nearest end of that edge
        const onlyCut = allCuts[0];
        const onlySeg = Math.floor(onlyCut.u);
        if (onlySeg !== bestEdgeIdx) return null;
        const cutT = onlyCut.u - onlySeg;
        const a = verts[bestEdgeIdx];
        const b = verts[(bestEdgeIdx + 1) % verts.length];
        const trimFromStart = bestT < cutT;
        const highlightSeg: [Point2D, Point2D] = trimFromStart ? [a, onlyCut.pt] : [onlyCut.pt, b];
        // Open loop: start at b if trimmed [a..cut], else start at cut..a
        const openPts: Point2D[] = [];
        if (trimFromStart) {
          openPts.push(onlyCut.pt);
          for (let step = 1; step <= verts.length; step++) {
            openPts.push(verts[(bestEdgeIdx + step) % verts.length]);
          }
        } else {
          for (let step = 1; step <= verts.length; step++) {
            openPts.push(verts[(bestEdgeIdx + step) % verts.length]);
          }
          openPts.push(onlyCut.pt);
        }
        const replacement = buildPolylineShapeFromWorldPoints(
          {
            ...obj,
            fillColor: 'transparent',
            customVertices: undefined,
            polygonSides: undefined,
            flipX: undefined,
            flipY: undefined,
          } as ShapeObject,
          openPts,
          uid('shp'),
          startZIndex
        );
        return {
          targetId: obj.id,
          preview: {
            mode: 'trim',
            targetId: obj.id,
            highlightSegments: [highlightSeg],
            intersectionPoints: [onlyCut.pt],
          },
          replacements: polylineLength(openPts) >= MIN_FRAGMENT_LEN ? [replacement] : [],
        };
      }

      // >= 2 intersections around closed perimeter
      let prevIdx = allCuts.length - 1;
      for (let i = 0; i < allCuts.length; i++) {
        if (allCuts[i].u <= clickU) prevIdx = i;
        else break;
      }
      const nextIdx = (prevIdx + 1) % allCuts.length;
      const cutPrev = allCuts[prevIdx];
      const cutNext = allCuts[nextIdx];

      const closedLoopPts = [...verts, verts[0]];
      let trimSegs: [Point2D, Point2D][] = [];
      let keepChain: Point2D[] = [];

      if (cutPrev.u < cutNext.u) {
        const trimPts = splitPolylineByU(closedLoopPts, cutPrev.u, cutNext.u);
        for (let i = 0; i < trimPts.length - 1; i++) {
          trimSegs.push([trimPts[i], trimPts[i + 1]]);
        }
        const rightTail = splitPolylineByU(closedLoopPts, cutNext.u, totalU);
        const leftHead = splitPolylineByU(closedLoopPts, 0, cutPrev.u);
        keepChain = [...rightTail];
        for (let i = 1; i < leftHead.length; i++) {
          if (distPt(keepChain[keepChain.length - 1], leftHead[i]) > 1e-3) {
            keepChain.push(leftHead[i]);
          }
        }
      } else {
        // Wraps across 0
        const trimTail = splitPolylineByU(closedLoopPts, cutPrev.u, totalU);
        const trimHead = splitPolylineByU(closedLoopPts, 0, cutNext.u);
        const trimPts = [...trimTail, ...trimHead.slice(1)];
        for (let i = 0; i < trimPts.length - 1; i++) {
          trimSegs.push([trimPts[i], trimPts[i + 1]]);
        }
        keepChain = splitPolylineByU(closedLoopPts, cutNext.u, cutPrev.u);
      }

      const replacements: CanvasObject[] = [];
      if (keepChain.length >= 2 && polylineLength(keepChain) >= MIN_FRAGMENT_LEN) {
        replacements.push(
          buildPolylineShapeFromWorldPoints(
            {
              ...obj,
              fillColor: 'transparent',
              customVertices: undefined,
              polygonSides: undefined,
              flipX: undefined,
              flipY: undefined,
            } as ShapeObject,
            keepChain,
            uid('shp'),
            startZIndex
          )
        );
      }

      return {
        targetId: obj.id,
        preview: {
          mode: 'trim',
          targetId: obj.id,
          highlightSegments: trimSegs,
          intersectionPoints: [cutPrev.pt, cutNext.pt],
        },
        replacements,
      };
    }
  }

  return null;
}

function trimOpenPolylinePoints(
  templateObj: LineObject | ShapeObject,
  pts: Point2D[],
  clickWorld: Point2D,
  tolerance: number,
  allObjects: CanvasObject[],
  startZIndex: number,
  extendBoundaries: boolean,
  startCap?: ShapeObject['startCap'],
  endCap?: ShapeObject['endCap']
): CadCutExtendResult | null {
  let bestSeg = -1;
  let bestDist = Infinity;
  let bestT = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pointToSegDist(clickWorld, pts[i], pts[i + 1]);
    if (d.dist < bestDist) {
      bestDist = d.dist;
      bestSeg = i;
      bestT = d.t;
    }
  }
  if (bestSeg < 0 || bestDist > tolerance) return null;

  const boundaries = extractBoundaryPrimitives(allObjects, templateObj.id);
  const allCuts: { u: number; pt: Point2D }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const segCuts = collectSegmentIntersections(pts[i], pts[i + 1], boundaries, extendBoundaries);
    for (const sc of segCuts) {
      allCuts.push({ u: i + sc.t, pt: sc.pt });
    }
  }
  if (allCuts.length === 0) return null;
  allCuts.sort((a, b) => a.u - b.u);

  const clickU = bestSeg + bestT;
  const maxU = pts.length - 1;
  let prevU = 0;
  let prevPt: Point2D | null = null;
  let nextU = maxU;
  let nextPt: Point2D | null = null;

  for (const c of allCuts) {
    if (c.u < clickU) {
      prevU = c.u;
      prevPt = c.pt;
    } else {
      nextU = c.u;
      nextPt = c.pt;
      break;
    }
  }

  const trimChain = splitPolylineByU(pts, prevU, nextU);
  const highlightSegments: [Point2D, Point2D][] = [];
  for (let i = 0; i < trimChain.length - 1; i++) {
    highlightSegments.push([trimChain[i], trimChain[i + 1]]);
  }

  const ixPts: Point2D[] = [];
  if (prevPt) ixPts.push(prevPt);
  if (nextPt) ixPts.push(nextPt);

  const basePolyTemplate: ShapeObject = {
    id: templateObj.id,
    type: 'shape',
    shapeKind: 'polyline',
    layerId: templateObj.layerId,
    x: templateObj.x,
    y: templateObj.y,
    width: templateObj.width,
    height: templateObj.height,
    rotation: 0,
    opacity: templateObj.opacity,
    locked: false,
    zIndex: templateObj.zIndex,
    groupId: templateObj.groupId,
    strokeColor: templateObj.strokeColor,
    fillColor: 'transparent',
    strokeWidth: templateObj.strokeWidth,
    strokeStyle: templateObj.strokeStyle,
    startCap,
    endCap,
  };

  const replacements: CanvasObject[] = [];
  let z = startZIndex;
  if (prevU > 0) {
    const leftPts = splitPolylineByU(pts, 0, prevU);
    if (leftPts.length === 2 && templateObj.type === 'line' && templateObj.lineKind !== 'orthogonal') {
      replacements.push(
        buildLineObjectFromWorldEndpoints(
          { ...templateObj, startCap, endCap: 'none' },
          leftPts[0],
          leftPts[1],
          uid('line'),
          z++
        )
      );
    } else if (leftPts.length >= 2 && polylineLength(leftPts) >= MIN_FRAGMENT_LEN) {
      replacements.push(
        buildPolylineShapeFromWorldPoints(
          { ...basePolyTemplate, startCap, endCap: 'none' },
          leftPts,
          uid('shp'),
          z++
        )
      );
    }
  }
  if (nextU < maxU) {
    const rightPts = splitPolylineByU(pts, nextU, maxU);
    if (rightPts.length === 2 && templateObj.type === 'line' && templateObj.lineKind !== 'orthogonal') {
      replacements.push(
        buildLineObjectFromWorldEndpoints(
          { ...templateObj, startCap: 'none', endCap },
          rightPts[0],
          rightPts[1],
          uid('line'),
          z++
        )
      );
    } else if (rightPts.length >= 2 && polylineLength(rightPts) >= MIN_FRAGMENT_LEN) {
      replacements.push(
        buildPolylineShapeFromWorldPoints(
          { ...basePolyTemplate, startCap: 'none', endCap },
          rightPts,
          uid('shp'),
          z++
        )
      );
    }
  }

  return {
    targetId: templateObj.id,
    preview: {
      mode: 'trim',
      targetId: templateObj.id,
      highlightSegments,
      intersectionPoints: ixPts,
    },
    replacements,
  };
}

/**
 * Computes an interactive CAD Trim operation at `clickWorld`.
 */
export function computeCadTrimAtPoint(
  clickWorld: Point2D,
  candidateObjects: CanvasObject[],
  tolerance: number,
  startZIndex: number,
  options: CadCutOptions
): CadCutExtendResult | null {
  if (options.preferredTargetId) {
    const target = candidateObjects.find((o) => o.id === options.preferredTargetId);
    if (target) {
      return trimCandidateObject(
        target,
        clickWorld,
        tolerance,
        candidateObjects,
        startZIndex,
        options.extendBoundaries
      );
    }
    return null;
  }

  const ordered = [...candidateObjects].reverse();
  for (const obj of ordered) {
    const res = trimCandidateObject(
      obj,
      clickWorld,
      tolerance,
      candidateObjects,
      startZIndex,
      options.extendBoundaries
    );
    if (res) return res;
  }
  return null;
}

/**
 * Computes a continuous drag-sweep CAD Trim pass between `prevWorld` and `currWorld`.
 * Only trims touched entities that actually possess >= 1 boundary intersection.
 */
export function computeCadTrimSweepStep(
  prevWorld: Point2D,
  currWorld: Point2D,
  candidateObjects: CanvasObject[],
  hitTolerance: number,
  startZIndex: number,
  options: CadCutOptions
): {
  changed: boolean;
  deleteIds: string[];
  addObjects: CanvasObject[];
} {
  let working = [...candidateObjects];
  const initialIds = new Set(candidateObjects.map((o) => o.id));
  const deletedInitial = new Set<string>();
  const createdMap = new Map<string, CanvasObject>();
  let nextZ = startZIndex;
  let changed = false;

  const isZeroSweep = distPt(prevWorld, currWorld) < 1e-3;
  const maxIterations = 24;

  for (let pass = 0; pass < maxIterations; pass++) {
    let foundHitPoint: { targetId: string; hitPt: Point2D } | null = null;
    const ordered = [...working].reverse();

    for (const obj of ordered) {
      if (isNonTrimmableObject(obj)) continue;

      if (obj.type === 'line' && obj.lineKind !== 'connector') {
        const pts = getLineWorldPoints(obj);
        for (let i = 0; i < pts.length - 1; i++) {
          const hitPt = findSweepTouchOnSegment(prevWorld, currWorld, pts[i], pts[i + 1], hitTolerance, isZeroSweep);
          if (hitPt) {
            const test = trimCandidateObject(
              obj,
              hitPt,
              hitTolerance * 1.25,
              working,
              nextZ,
              options.extendBoundaries
            );
            if (test) {
              foundHitPoint = { targetId: obj.id, hitPt };
              break;
            }
          }
        }
        if (foundHitPoint) break;
      } else if (obj.type === 'shape') {
        const circArc = getCircularArcWorldDef(obj);
        if (circArc) {
          const hitPt = findSweepTouchOnCircleArc(prevWorld, currWorld, circArc, hitTolerance, isZeroSweep);
          if (hitPt) {
            const test = trimCandidateObject(
              obj,
              hitPt,
              hitTolerance * 1.25,
              working,
              nextZ,
              options.extendBoundaries
            );
            if (test) {
              foundHitPoint = { targetId: obj.id, hitPt };
              break;
            }
          }
        } else if (obj.shapeKind === 'polyline') {
          const pts = getPolylineWorldPoints(obj);
          for (let i = 0; i < pts.length - 1; i++) {
            const hitPt = findSweepTouchOnSegment(prevWorld, currWorld, pts[i], pts[i + 1], hitTolerance, isZeroSweep);
            if (hitPt) {
              const test = trimCandidateObject(
                obj,
                hitPt,
                hitTolerance * 1.25,
                working,
                nextZ,
                options.extendBoundaries
              );
              if (test) {
                foundHitPoint = { targetId: obj.id, hitPt };
                break;
              }
            }
          }
          if (foundHitPoint) break;
        } else {
          const poly = getShapeCutPolygonWorld(obj);
          if (poly && poly.closed && poly.pts.length >= 3) {
            for (let i = 0; i < poly.pts.length; i++) {
              const a = poly.pts[i];
              const b = poly.pts[(i + 1) % poly.pts.length];
              const hitPt = findSweepTouchOnSegment(prevWorld, currWorld, a, b, hitTolerance, isZeroSweep);
              if (hitPt) {
                const test = trimCandidateObject(
                  obj,
                  hitPt,
                  hitTolerance * 1.25,
                  working,
                  nextZ,
                  options.extendBoundaries
                );
                if (test) {
                  foundHitPoint = { targetId: obj.id, hitPt };
                  break;
                }
              }
            }
            if (foundHitPoint) break;
          }
        }
      }
    }

    if (!foundHitPoint) break;

    const targetObj = working.find((o) => o.id === foundHitPoint!.targetId);
    if (!targetObj) break;
    const trimRes = trimCandidateObject(
      targetObj,
      foundHitPoint.hitPt,
      hitTolerance * 1.25,
      working,
      nextZ,
      options.extendBoundaries
    );
    if (!trimRes) break;

    changed = true;
    nextZ += trimRes.replacements.length + 1;
    if (initialIds.has(trimRes.targetId)) {
      deletedInitial.add(trimRes.targetId);
    } else {
      createdMap.delete(trimRes.targetId);
    }
    for (const rep of trimRes.replacements) {
      createdMap.set(rep.id, rep);
    }
    working = [
      ...working.filter((o) => o.id !== trimRes.targetId),
      ...trimRes.replacements,
    ];
  }

  return {
    changed,
    deleteIds: Array.from(deletedInitial),
    addObjects: Array.from(createdMap.values()),
  };
}

function findSweepTouchOnSegment(
  prevWorld: Point2D,
  currWorld: Point2D,
  a: Point2D,
  b: Point2D,
  tolerance: number,
  isZeroSweep: boolean
): Point2D | null {
  if (!isZeroSweep) {
    const ix = intersectLineAndSegmentBoundary(prevWorld, currWorld, a, b, false);
    if (ix && ix.tA >= -0.02 && ix.tA <= 1.02) {
      return ix.pt;
    }
  }
  const dCurr = pointToSegDist(currWorld, a, b);
  if (dCurr.dist <= tolerance) return dCurr.proj;
  const dPrev = pointToSegDist(prevWorld, a, b);
  if (dPrev.dist <= tolerance) return dPrev.proj;
  return null;
}

function findSweepTouchOnCircleArc(
  prevWorld: Point2D,
  currWorld: Point2D,
  circ: CircleArcPrimitive,
  tolerance: number,
  isZeroSweep: boolean
): Point2D | null {
  const isClosed = circ.kind === 'circle' || circ.sweepDeg >= 359.8;
  if (!isZeroSweep) {
    const hits = intersectLineAndCircleBoundary(prevWorld, currWorld, circ, false);
    for (const h of hits) {
      if (h.tLine >= -0.02 && h.tLine <= 1.02) {
        if (isClosed || isAngleOnArcSweep(h.angleDeg, circ.startAngle, circ.sweepDeg, 1)) {
          return h.pt;
        }
      }
    }
  }
  const rCurr = Math.hypot(currWorld.x - circ.center.x, currWorld.y - circ.center.y);
  if (Math.abs(rCurr - circ.radius) <= tolerance) {
    const deg = worldDirToSvgDeg(currWorld.x - circ.center.x, currWorld.y - circ.center.y);
    if (isClosed || isAngleOnArcSweep(deg, circ.startAngle, circ.sweepDeg, 2)) {
      return svgDegToWorldPoint(circ.center, circ.radius, deg);
    }
  }
  return null;
}

/**
 * Computes Shift+Click CAD Extend from the clicked endpoint of a line, polyline, or arc
 * toward the nearest boundary edge (respecting `extendBoundaries`).
 */
export function computeCadExtendAtPoint(
  clickWorld: Point2D,
  candidateObjects: CanvasObject[],
  tolerance: number,
  startZIndex: number,
  options: CadCutOptions
): CadCutExtendResult | null {
  const ordered = [...candidateObjects].reverse();

  for (const obj of ordered) {
    if (isNonTrimmableObject(obj)) continue;

    // 1. LineObject (extend nearest endpoint along line direction)
    if (obj.type === 'line' && obj.lineKind !== 'connector' && obj.lineKind !== 'orthogonal') {
      const s = localToWorld(obj.startPoint, obj);
      const e = localToWorld(obj.endPoint, obj);
      const hit = pointToSegDist(clickWorld, s, e);
      if (hit.dist > tolerance || distPt(s, e) < 1e-4) continue;

      const extendEnd = hit.t >= 0.5;
      const fromPt = extendEnd ? s : e;
      const tipPt = extendEnd ? e : s;
      const boundaries = extractBoundaryPrimitives(candidateObjects, obj.id);

      let bestT = Infinity;
      let bestHitPt: Point2D | null = null;
      for (const b of boundaries) {
        if (b.kind === 'segment') {
          const ix = intersectLineAndSegmentBoundary(fromPt, tipPt, b.a, b.b, options.extendBoundaries);
          if (ix && ix.tA > 1 + 1e-4 && ix.tA < bestT) {
            bestT = ix.tA;
            bestHitPt = ix.pt;
          }
        } else {
          const hits = intersectLineAndCircleBoundary(fromPt, tipPt, b, options.extendBoundaries);
          for (const h of hits) {
            if (h.tLine > 1 + 1e-4 && h.tLine < bestT) {
              bestT = h.tLine;
              bestHitPt = h.pt;
            }
          }
        }
      }

      if (!bestHitPt || !Number.isFinite(bestT)) continue;
      const nextS = extendEnd ? s : bestHitPt;
      const nextE = extendEnd ? bestHitPt : e;
      return {
        targetId: obj.id,
        preview: {
          mode: 'extend',
          targetId: obj.id,
          highlightSegments: [[tipPt, bestHitPt]],
          intersectionPoints: [bestHitPt],
        },
        replacements: [
          buildLineObjectFromWorldEndpoints(obj, nextS, nextE, uid('line'), startZIndex),
        ],
      };
    }

    // 2. Polyline (extend start or end segment)
    if (obj.type === 'shape' && obj.shapeKind === 'polyline') {
      const pts = getPolylineWorldPoints(obj);
      if (pts.length < 2) continue;
      let bestSeg = -1;
      let bestDist = Infinity;
      let bestT = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = pointToSegDist(clickWorld, pts[i], pts[i + 1]);
        if (d.dist < bestDist) {
          bestDist = d.dist;
          bestSeg = i;
          bestT = d.t;
        }
      }
      if (bestDist > tolerance || bestSeg < 0) continue;

      const extendStart = bestSeg === 0 && (pts.length === 2 ? bestT < 0.5 : bestT <= 0.75);
      const extendEnd = !extendStart && bestSeg === pts.length - 2;
      if (!extendStart && !extendEnd) {
        // Pick closer endpoint if clicked on an intermediate segment near endpoints
        const dStart = distPt(clickWorld, pts[0]);
        const dEnd = distPt(clickWorld, pts[pts.length - 1]);
        if (Math.min(dStart, dEnd) > tolerance * 2) continue;
      }

      const dStartPt = distPt(clickWorld, pts[0]);
      const dEndPt = distPt(clickWorld, pts[pts.length - 1]);
      const chooseStart = extendStart || (!extendEnd && dStartPt <= dEndPt);
      const fromPt = chooseStart ? pts[1] : pts[pts.length - 2];
      const tipPt = chooseStart ? pts[0] : pts[pts.length - 1];
      if (distPt(fromPt, tipPt) < 1e-4) continue;

      const boundaries = extractBoundaryPrimitives(candidateObjects, obj.id);
      let bestRayT = Infinity;
      let bestHitPt: Point2D | null = null;
      for (const b of boundaries) {
        if (b.kind === 'segment') {
          const ix = intersectLineAndSegmentBoundary(fromPt, tipPt, b.a, b.b, options.extendBoundaries);
          if (ix && ix.tA > 1 + 1e-4 && ix.tA < bestRayT) {
            bestRayT = ix.tA;
            bestHitPt = ix.pt;
          }
        } else {
          const hits = intersectLineAndCircleBoundary(fromPt, tipPt, b, options.extendBoundaries);
          for (const h of hits) {
            if (h.tLine > 1 + 1e-4 && h.tLine < bestRayT) {
              bestRayT = h.tLine;
              bestHitPt = h.pt;
            }
          }
        }
      }

      if (!bestHitPt) continue;
      const nextPts = chooseStart
        ? [bestHitPt, ...pts.slice(1)]
        : [...pts.slice(0, pts.length - 1), bestHitPt];

      return {
        targetId: obj.id,
        preview: {
          mode: 'extend',
          targetId: obj.id,
          highlightSegments: [[tipPt, bestHitPt]],
          intersectionPoints: [bestHitPt],
        },
        replacements: [
          buildPolylineShapeFromWorldPoints(obj, nextPts, uid('shp'), startZIndex),
        ],
      };
    }

    // 3. Open Arc (extend startAngle CCW or endAngle CW along circle)
    if (obj.type === 'shape' && obj.shapeKind === 'arc') {
      const circArc = getCircularArcWorldDef(obj);
      if (!circArc || circArc.kind !== 'arc' || circArc.sweepDeg >= 359.5) continue;

      const rClick = distPt(clickWorld, circArc.center);
      if (Math.abs(rClick - circArc.radius) > tolerance) continue;
      const clickDeg = worldDirToSvgDeg(
        clickWorld.x - circArc.center.x,
        clickWorld.y - circArc.center.y
      );
      if (!isAngleOnArcSweep(clickDeg, circArc.startAngle, circArc.sweepDeg, 3)) continue;

      const clickOff = angleOffsetOnSweep(clickDeg, circArc.startAngle, circArc.sweepDeg);
      const extendEndSide = clickOff >= circArc.sweepDeg / 2;

      const fullCircle: CircleArcPrimitive = {
        kind: 'circle',
        center: circArc.center,
        radius: circArc.radius,
        startAngle: 0,
        sweepDeg: 360,
      };
      const boundaries = extractBoundaryPrimitives(candidateObjects, obj.id);
      const candidates: { deltaDeg: number; absDeg: number; pt: Point2D }[] = [];
      const minDelta = Math.max(0.2, (0.5 / Math.max(4, circArc.radius)) * (180 / Math.PI));

      const pushAngleHit = (absDeg: number, pt: Point2D) => {
        const endDeg = normalizeDeg360(circArc.startAngle + circArc.sweepDeg);
        const deltaDeg = extendEndSide
          ? normalizeDeg360(absDeg - endDeg)
          : normalizeDeg360(circArc.startAngle - absDeg);
        if (deltaDeg > minDelta && deltaDeg < 360 - minDelta) {
          candidates.push({ deltaDeg, absDeg, pt });
        }
      };

      for (const b of boundaries) {
        if (b.kind === 'segment') {
          const hits = intersectLineAndCircleBoundary(b.a, b.b, fullCircle, false);
          for (const h of hits) {
            if (!options.extendBoundaries && (h.tLine < -INTERSECT_EPS || h.tLine > 1 + INTERSECT_EPS)) {
              continue;
            }
            pushAngleHit(h.angleDeg, h.pt);
          }
        } else {
          const hits = intersectCircleAndCircleBoundary(fullCircle, b, options.extendBoundaries);
          for (const h of hits) {
            pushAngleHit(h.angle1Deg, h.pt);
          }
        }
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => a.deltaDeg - b.deltaDeg);
      const best = candidates[0];
      const origEndDeg = normalizeDeg360(circArc.startAngle + circArc.sweepDeg);
      const nextStartDeg = extendEndSide ? circArc.startAngle : best.absDeg;
      const nextEndDeg = extendEndSide ? best.absDeg : origEndDeg;

      return {
        targetId: obj.id,
        preview: {
          mode: 'extend',
          targetId: obj.id,
          highlightSegments: [],
          highlightArc: {
            center: circArc.center,
            radius: circArc.radius,
            startAngle: extendEndSide ? origEndDeg : best.absDeg,
            endAngle: extendEndSide ? best.absDeg : circArc.startAngle,
          },
          intersectionPoints: [best.pt],
        },
        replacements: [
          buildArcShapeFromWorldCircle(
            obj,
            circArc.center,
            circArc.radius,
            nextStartDeg,
            nextEndDeg,
            uid('shp'),
            startZIndex
          ),
        ],
      };
    }
  }

  return null;
}

export function buildWorldArcSvgPath(arc: CadArcPreview): string {
  const start = svgDegToWorldPoint(arc.center, arc.radius, arc.startAngle);
  const end = svgDegToWorldPoint(arc.center, arc.radius, arc.endAngle);
  const diff = normalizeDeg360(arc.endAngle - arc.startAngle);
  const largeArc = diff > 180 ? 1 : 0;
  return `M ${Number(start.x.toFixed(4))} ${Number(start.y.toFixed(4))} A ${Number(arc.radius.toFixed(4))} ${Number(arc.radius.toFixed(4))} 0 ${largeArc} 1 ${Number(end.x.toFixed(4))} ${Number(end.y.toFixed(4))}`;
}
