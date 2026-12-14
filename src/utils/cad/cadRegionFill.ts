import type {
  CanvasObject,
  FillConfig,
  Layer,
  LayerGroup,
  LineObject,
  Point2D,
  ShapeObject,
} from '../../types/whiteboard';
import { clamp, uid } from '../id';
import {
  getLineWorldSegments,
  getShapeCutPolygonWorld,
  localToWorld,
  pointInPolygon,
  pointToSegmentDistance,
  polygonArea,
  segmentSegmentIntersection,
} from '../geometryCad';
import { normalizeFillConfig, resolveShapeLayerColor } from '../fillUtils';
import { getVisibleLayerIdsSet, resolveLayerOpacity } from '../layerUtils';

export interface DetectedPlanarFace {
  id: string;
  polygon: Point2D[];
  holes: Point2D[][];
  area: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  minContributorZIndex: number;
  maxContributorZIndex?: number;
  contributorLayerIds: string[];
  /** Point guaranteed inside the outer polygon (used for nested hole checks) */
  interiorPoint: Point2D;
}

interface RawSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  zIndex: number;
  layerId: string;
}

interface RawFace {
  polygon: Point2D[];
  area: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  minContributorZIndex: number;
  maxContributorZIndex: number;
  contributorLayerIds: string[];
  interiorPoint: Point2D;
}

const SNAP_EPS = 0.65;
const T_JUNCTION_EPS = 0.75;
const MIN_FACE_AREA = 6;

function getRoundedRectWorldPolygon(obj: ShapeObject): Point2D[] {
  const w = Math.max(10, obj.width);
  const h = Math.max(10, obj.height);
  const pad = obj.strokeWidth / 2 + 2;
  const iw = Math.max(6, w - pad * 2);
  const ih = Math.max(6, h - pad * 2);
  const rxRaw =
    obj.shapeKind === 'rounded-rect'
      ? Math.min(iw, ih) * 0.22
      : Math.max(0, obj.cornerRadius || 0);
  const r = Math.min(rxRaw, iw / 2, ih / 2);
  if (r <= 0.5) {
    return [
      localToWorld({ x: pad, y: pad }, obj),
      localToWorld({ x: pad + iw, y: pad }, obj),
      localToWorld({ x: pad + iw, y: pad + ih }, obj),
      localToWorld({ x: pad, y: pad + ih }, obj),
    ];
  }
  const localPts: Point2D[] = [];
  const steps = 6;
  const corners = [
    { cx: pad + iw - r, cy: pad + r, start: -Math.PI / 2, end: 0 },
    { cx: pad + iw - r, cy: pad + ih - r, start: 0, end: Math.PI / 2 },
    { cx: pad + r, cy: pad + ih - r, start: Math.PI / 2, end: Math.PI },
    { cx: pad + r, cy: pad + r, start: Math.PI, end: (Math.PI * 3) / 2 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= steps; i++) {
      const ang = c.start + ((c.end - c.start) * i) / steps;
      localPts.push({ x: c.cx + r * Math.cos(ang), y: c.cy + r * Math.sin(ang) });
    }
  }
  return localPts.map((p) => localToWorld(p, obj));
}

function getBoundaryPolylinesForObject(obj: CanvasObject): { pts: Point2D[]; closed: boolean }[] {
  if (obj.type === 'line') {
    const line = obj as LineObject;
    const seg = getLineWorldSegments(line);
    if (seg.pts.length < 2) return [];
    return [{ pts: seg.pts, closed: false }];
  }
  if (obj.type === 'shape') {
    const shape = obj as ShapeObject;
    if (shape.isFillObject) return [];
    if (
      shape.shapeKind === 'rounded-rect' ||
      ((shape.shapeKind === 'rectangle' || shape.shapeKind === 'square') &&
        (shape.cornerRadius || 0) > 0.5)
    ) {
      return [{ pts: getRoundedRectWorldPolygon(shape), closed: true }];
    }
    const poly = getShapeCutPolygonWorld(shape);
    if (!poly || poly.pts.length < 2) return [];
    // Include inner holes of shapes if any exist as additional boundaries
    const out: { pts: Point2D[]; closed: boolean }[] = [{ pts: poly.pts, closed: poly.closed }];
    if (shape.customHoles && shape.customHoles.length > 0) {
      for (const h of shape.customHoles) {
        if (h.length >= 3) {
          out.push({ pts: h.map((p) => localToWorld(p, shape)), closed: true });
        }
      }
    }
    return out;
  }
  return [];
}

function collectRawSegments(objects: CanvasObject[], visibleLayerIds?: Set<string>): RawSegment[] {
  const segs: RawSegment[] = [];
  for (const obj of objects) {
    if (visibleLayerIds && !visibleLayerIds.has(obj.layerId)) continue;
    const polylines = getBoundaryPolylinesForObject(obj);
    for (const poly of polylines) {
      const pts = poly.pts;
      if (pts.length < 2) continue;
      const limit = poly.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < limit; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
          continue;
        }
        if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-3) continue;
        segs.push({
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          minX: Math.min(a.x, b.x),
          minY: Math.min(a.y, b.y),
          maxX: Math.max(a.x, b.x),
          maxY: Math.max(a.y, b.y),
          zIndex: obj.zIndex,
          layerId: obj.layerId,
        });
      }
    }
  }
  return segs;
}

function computePolygonInteriorSample(poly: Point2D[], bbox: { minX: number; minY: number; maxX: number; maxY: number }): Point2D {
  // Centroid works for convex and star-like shapes; if outside (C-shape/crescent), scanline midpoint along centroid Y
  let sx = 0;
  let sy = 0;
  for (const p of poly) {
    sx += p.x;
    sy += p.y;
  }
  const centroid = { x: sx / poly.length, y: sy / poly.length };
  if (pointInPolygon(centroid, poly)) return centroid;

  const yScan = (bbox.minY + bbox.maxY) * 0.5;
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.y <= yScan && b.y > yScan) || (b.y <= yScan && a.y > yScan)) {
      const t = (yScan - a.y) / (b.y - a.y);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  xs.sort((u, v) => u - v);
  if (xs.length >= 2) {
    const mid = { x: (xs[0] + xs[1]) * 0.5, y: yScan };
    if (pointInPolygon(mid, poly)) return mid;
  }
  // Fallback: nudge slightly inward from first longest edge midpoint
  let bestLen = -1;
  let bestPt = poly[0];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const nx = -(b.y - a.y) / Math.max(1e-6, len);
      const ny = (b.x - a.x) / Math.max(1e-6, len);
      const cand1 = { x: mx + nx * 0.5, y: my + ny * 0.5 };
      const cand2 = { x: mx - nx * 0.5, y: my - ny * 0.5 };
      if (pointInPolygon(cand1, poly)) bestPt = cand1;
      else if (pointInPolygon(cand2, poly)) bestPt = cand2;
    }
  }
  return bestPt;
}

function computeBbox(poly: Point2D[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function bboxContains(
  outer: { minX: number; minY: number; maxX: number; maxY: number },
  inner: { minX: number; minY: number; maxX: number; maxY: number }
): boolean {
  return (
    inner.minX >= outer.minX - 1 &&
    inner.maxX <= outer.maxX + 1 &&
    inner.minY >= outer.minY - 1 &&
    inner.maxY <= outer.maxY + 1
  );
}

export function extractPlanarFaces(
  objects: CanvasObject[],
  visibleLayerIds?: Set<string>
): DetectedPlanarFace[] {
  const segs = collectRawSegments(objects, visibleLayerIds);
  if (segs.length < 2) return [];

  // 1. Find all segment-segment intersections & near T-junction splits
  const splits: number[][] = segs.map(() => [0, 1]);

  for (let i = 0; i < segs.length; i++) {
    const s1 = segs[i];
    const p1 = { x: s1.ax, y: s1.ay };
    const p2 = { x: s1.bx, y: s1.by };

    for (let j = i + 1; j < segs.length; j++) {
      const s2 = segs[j];
      if (
        s1.maxX + T_JUNCTION_EPS < s2.minX ||
        s2.maxX + T_JUNCTION_EPS < s1.minX ||
        s1.maxY + T_JUNCTION_EPS < s2.minY ||
        s2.maxY + T_JUNCTION_EPS < s1.minY
      ) {
        continue;
      }

      const q1 = { x: s2.ax, y: s2.ay };
      const q2 = { x: s2.bx, y: s2.by };
      const inter = segmentSegmentIntersection(p1, p2, q1, q2, 1e-4);
      if (inter) {
        splits[i].push(clamp(inter.t, 0, 1));
        splits[j].push(clamp(inter.u, 0, 1));
      } else {
        // Check T-junctions & collinear endpoint overlaps within T_JUNCTION_EPS
        const dA = pointToSegmentDistance(p1, q1, q2);
        if (dA.dist <= T_JUNCTION_EPS && dA.t > 1e-4 && dA.t < 1 - 1e-4) {
          splits[j].push(dA.t);
        }
        const dB = pointToSegmentDistance(p2, q1, q2);
        if (dB.dist <= T_JUNCTION_EPS && dB.t > 1e-4 && dB.t < 1 - 1e-4) {
          splits[j].push(dB.t);
        }
        const dC = pointToSegmentDistance(q1, p1, p2);
        if (dC.dist <= T_JUNCTION_EPS && dC.t > 1e-4 && dC.t < 1 - 1e-4) {
          splits[i].push(dC.t);
        }
        const dD = pointToSegmentDistance(q2, p1, p2);
        if (dD.dist <= T_JUNCTION_EPS && dD.t > 1e-4 && dD.t < 1 - 1e-4) {
          splits[i].push(dD.t);
        }
      }
    }
  }

  // 2. Build spatial-bucketed vertices (merging within SNAP_EPS) & sub-edges
  const vertices: Point2D[] = [];
  const vertexBuckets = new Map<string, number[]>();
  const CELL = Math.max(2, SNAP_EPS * 3);

  const getOrCreateVertex = (x: number, y: number): number => {
    const gx = Math.floor(x / CELL);
    const gy = Math.floor(y / CELL);
    let bestId = -1;
    let bestDist = SNAP_EPS;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = vertexBuckets.get(`${gx + dx},${gy + dy}`);
        if (!list) continue;
        for (const id of list) {
          const v = vertices[id];
          const d = Math.hypot(v.x - x, v.y - y);
          if (d <= bestDist) {
            bestDist = d;
            bestId = id;
          }
        }
      }
    }
    if (bestId !== -1) return bestId;
    const nextId = vertices.length;
    vertices.push({ x, y });
    const key = `${gx},${gy}`;
    const arr = vertexBuckets.get(key);
    if (arr) arr.push(nextId);
    else vertexBuckets.set(key, [nextId]);
    return nextId;
  };

  interface UndirectedEdge {
    u: number;
    v: number;
    zIndex: number;
    layerIds: Set<string>;
  }
  const edgeMap = new Map<string, UndirectedEdge>();

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const ts = splits[i].slice().sort((a, b) => a - b);
    const uniqTs: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniqTs[uniqTs.length - 1] > 1e-5) {
        uniqTs.push(ts[k]);
      }
    }
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    let prevVid = getOrCreateVertex(s.ax + uniqTs[0] * dx, s.ay + uniqTs[0] * dy);
    for (let k = 1; k < uniqTs.length; k++) {
      const t = uniqTs[k];
      const nextVid = getOrCreateVertex(s.ax + t * dx, s.ay + t * dy);
      if (nextVid !== prevVid) {
        const a = Math.min(prevVid, nextVid);
        const b = Math.max(prevVid, nextVid);
        const key = `${a}:${b}`;
        const existing = edgeMap.get(key);
        if (existing) {
          existing.zIndex = Math.min(existing.zIndex, s.zIndex);
          existing.layerIds.add(s.layerId);
        } else {
          edgeMap.set(key, {
            u: a,
            v: b,
            zIndex: s.zIndex,
            layerIds: new Set([s.layerId]),
          });
        }
      }
      prevVid = nextVid;
    }
  }

  if (edgeMap.size < 3) return [];

  // 3. Build adjacency and iteratively prune degree <= 1 dangling stems
  const adj = new Map<number, Set<number>>();
  const addAdj = (u: number, v: number) => {
    let set = adj.get(u);
    if (!set) {
      set = new Set();
      adj.set(u, set);
    }
    set.add(v);
  };
  for (const e of edgeMap.values()) {
    addAdj(e.u, e.v);
    addAdj(e.v, e.u);
  }

  const pruneQueue: number[] = [];
  for (const [vid, nbrs] of adj.entries()) {
    if (nbrs.size <= 1) pruneQueue.push(vid);
  }
  while (pruneQueue.length > 0) {
    const vid = pruneQueue.pop()!;
    const nbrs = adj.get(vid);
    if (!nbrs || nbrs.size > 1) continue;
    for (const nbr of nbrs) {
      const key = vid < nbr ? `${vid}:${nbr}` : `${nbr}:${vid}`;
      edgeMap.delete(key);
      const nbrSet = adj.get(nbr);
      if (nbrSet) {
        nbrSet.delete(vid);
        if (nbrSet.size <= 1) {
          pruneQueue.push(nbr);
        }
      }
    }
    adj.delete(vid);
  }

  if (edgeMap.size < 3) return [];

  // 4. Build directed half-edges sorted by ascending atan2(dy, dx) at each vertex
  interface HalfEdge {
    id: number;
    from: number;
    to: number;
    angle: number;
    twinId: number;
    zIndex: number;
    layerIds: Set<string>;
    visited: boolean;
  }

  const halfEdges: HalfEdge[] = [];
  const outgoing = new Map<number, HalfEdge[]>();

  for (const e of edgeMap.values()) {
    const pu = vertices[e.u];
    const pv = vertices[e.v];
    const id1 = halfEdges.length;
    const id2 = id1 + 1;
    const he1: HalfEdge = {
      id: id1,
      from: e.u,
      to: e.v,
      angle: Math.atan2(pv.y - pu.y, pv.x - pu.x),
      twinId: id2,
      zIndex: e.zIndex,
      layerIds: e.layerIds,
      visited: false,
    };
    const he2: HalfEdge = {
      id: id2,
      from: e.v,
      to: e.u,
      angle: Math.atan2(pu.y - pv.y, pu.x - pv.x),
      twinId: id1,
      zIndex: e.zIndex,
      layerIds: e.layerIds,
      visited: false,
    };
    halfEdges.push(he1, he2);
    const l1 = outgoing.get(e.u);
    if (l1) l1.push(he1);
    else outgoing.set(e.u, [he1]);
    const l2 = outgoing.get(e.v);
    if (l2) l2.push(he2);
    else outgoing.set(e.v, [he2]);
  }

  const outIndexById = new Map<number, number>();
  for (const list of outgoing.values()) {
    list.sort((a, b) => a.angle - b.angle);
    for (let k = 0; k < list.length; k++) {
      outIndexById.set(list[k].id, k);
    }
  }

  // 5. Trace all minimal faces using prev-edge around each vertex
  // In screen coordinates (y down), following prev = (twinIdx - 1 + deg) % deg
  // yields strictly POSITIVE signed area (> 0) for bounded minimal interior faces,
  // and NEGATIVE signed area (< 0) for the infinite unbounded exterior face.
  const rawFaces: RawFace[] = [];
  const maxSteps = halfEdges.length + 4;

  for (const startHe of halfEdges) {
    if (startHe.visited) continue;
    const cycleHes: HalfEdge[] = [];
    let cur: HalfEdge | undefined = startHe;
    let steps = 0;
    let closedProperly = false;

    while (cur && !cur.visited && steps < maxSteps) {
      cur.visited = true;
      cycleHes.push(cur);
      steps += 1;

      const list = outgoing.get(cur.to);
      const twinIdx = outIndexById.get(cur.twinId);
      if (!list || list.length === 0 || twinIdx === undefined) break;
      const nextIdx = (twinIdx - 1 + list.length) % list.length;
      const nextHe = list[nextIdx];
      if (nextHe.id === startHe.id) {
        closedProperly = true;
        break;
      }
      cur = nextHe;
    }

    if (!closedProperly || cycleHes.length < 3) continue;

    // Clean duplicate consecutive vertices & compute signed area
    const rawPts = cycleHes.map((he) => vertices[he.from]);
    const cleanPts: Point2D[] = [];
    for (const p of rawPts) {
      const last = cleanPts[cleanPts.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-4) {
        cleanPts.push({ x: p.x, y: p.y });
      }
    }
    if (
      cleanPts.length > 2 &&
      Math.hypot(cleanPts[0].x - cleanPts[cleanPts.length - 1].x, cleanPts[0].y - cleanPts[cleanPts.length - 1].y) <= 1e-4
    ) {
      cleanPts.pop();
    }
    if (cleanPts.length < 3) continue;

    const signed = polygonArea(cleanPts);
    if (signed <= MIN_FACE_AREA) continue; // Discard unbounded outer loops (< 0) and degenerate slivers

    let minZ = Infinity;
    let maxZ = -Infinity;
    const layersSet = new Set<string>();
    for (const he of cycleHes) {
      if (he.zIndex < minZ) minZ = he.zIndex;
      if (he.zIndex > maxZ) maxZ = he.zIndex;
      for (const lid of he.layerIds) layersSet.add(lid);
    }
    const bbox = computeBbox(cleanPts);
    const interiorPoint = computePolygonInteriorSample(cleanPts, bbox);

    rawFaces.push({
      polygon: cleanPts,
      area: signed,
      bbox,
      minContributorZIndex: Number.isFinite(minZ) ? minZ : 1,
      maxContributorZIndex: Number.isFinite(maxZ) ? maxZ : 1,
      contributorLayerIds: Array.from(layersSet),
      interiorPoint,
    });
  }

  if (rawFaces.length === 0) return [];

  // 6. Compute direct child island holes for each face (disconnected loops strictly inside a larger face)
  rawFaces.sort((a, b) => a.area - b.area);

  const detected: DetectedPlanarFace[] = rawFaces.map((outer, idx) => {
    const candidateHoles: RawFace[] = [];
    for (let j = 0; j < idx; j++) {
      const inner = rawFaces[j];
      if (inner.area >= outer.area - 1) continue;
      if (!bboxContains(outer.bbox, inner.bbox)) continue;
      if (pointInPolygon(inner.interiorPoint, outer.polygon)) {
        candidateHoles.push(inner);
      }
    }
    // Keep only top-level direct child holes inside `outer` (not holes nested inside another child hole)
    const directHoles: Point2D[][] = [];
    for (let a = 0; a < candidateHoles.length; a++) {
      const hole = candidateHoles[a];
      let nestedInLargerHole = false;
      for (let b = a + 1; b < candidateHoles.length; b++) {
        const biggerHole = candidateHoles[b];
        if (
          bboxContains(biggerHole.bbox, hole.bbox) &&
          pointInPolygon(hole.interiorPoint, biggerHole.polygon)
        ) {
          nestedInLargerHole = true;
          break;
        }
      }
      if (!nestedInLargerHole) {
        // Check if hole shares the exact same boundary? Planar minimal faces inside same connected graph don't nest;
        // only disconnected island loops nest inside outer faces.
        directHoles.push(hole.polygon);
      }
    }

    return {
      id: `face-${idx}`,
      polygon: outer.polygon,
      holes: directHoles,
      area: outer.area,
      bbox: outer.bbox,
      minContributorZIndex: outer.minContributorZIndex,
      maxContributorZIndex: outer.maxContributorZIndex,
      contributorLayerIds: outer.contributorLayerIds,
      interiorPoint: outer.interiorPoint,
    };
  });

  return detected;
}

// WeakMap cache keyed by board objects array + visible layer signature so hover previews stay < 0.2ms
const planarCache = new WeakMap<
  CanvasObject[],
  { layerSig: string; faces: DetectedPlanarFace[] }
>();

export function getCachedBoardPlanarFaces(
  objects: CanvasObject[],
  layers?: Layer[],
  layerGroups?: LayerGroup[]
): DetectedPlanarFace[] {
  const visibleLayerIds = layers
    ? getVisibleLayerIdsSet({ layers, layerGroups })
    : undefined;
  const layerSig = visibleLayerIds ? Array.from(visibleLayerIds).sort().join('|') : '*';
  const cached = planarCache.get(objects);
  if (cached && cached.layerSig === layerSig) {
    return cached.faces;
  }
  const faces = extractPlanarFaces(objects, visibleLayerIds);
  planarCache.set(objects, { layerSig, faces });
  return faces;
}

export function isPointInsideDetectedFace(pt: Point2D, face: DetectedPlanarFace): boolean {
  if (
    pt.x < face.bbox.minX ||
    pt.x > face.bbox.maxX ||
    pt.y < face.bbox.minY ||
    pt.y > face.bbox.maxY
  ) {
    return false;
  }
  if (!pointInPolygon(pt, face.polygon)) return false;
  for (const hole of face.holes) {
    if (pointInPolygon(pt, hole)) return false;
  }
  return true;
}

export function detectClosedRegionAtPoint(
  worldPt: Point2D,
  objects: CanvasObject[],
  layers?: Layer[],
  layerGroups?: LayerGroup[]
): DetectedPlanarFace | null {
  const faces = getCachedBoardPlanarFaces(objects, layers, layerGroups);
  // faces are sorted ascending by outer area, so first match respecting holes is the minimal enclosing region
  for (const face of faces) {
    if (isPointInsideDetectedFace(worldPt, face)) {
      return face;
    }
  }
  return null;
}

export function detectClosedRegionsFromSelection(
  selectedObjects: CanvasObject[],
  layers?: Layer[],
  layerGroups?: LayerGroup[]
): DetectedPlanarFace[] {
  const visibleLayerIds = layers
    ? getVisibleLayerIdsSet({ layers, layerGroups })
    : undefined;
  const faces = extractPlanarFaces(selectedObjects, visibleLayerIds);
  if (faces.length === 0) return [];
  // Exclude faces that represent holes inside an annular outer face? No: if user drew two concentric squares
  // and selected both, wait—if outer has a hole, the inner square is BOTH a hole of the outer ring AND its own interior face.
  // Actually for non-overlapping multi-lobes (shear/moment diagram), all faces are disjoint!
  // If nested, keep outer faces with holes OR non-hole faces? Wait: if someone draws a frame (2 squares),
  // usually they click the frame or select both; returning all disjoint faces (excluding faces that are holes of a selected outer face
  // ONLY if there are >1 levels? No, in a 2-lobe diagram, neither is a hole of the other!).
  // For a pure donut (inner circle + outer square), returning just the annular ring (`faces.filter(f => f.holes.length > 0 || ...)`), wait:
  // If user selects a rectangle and a line cutting it in half, there are 2 minimal faces (left & right), both with holes.length === 0.
  // If user selects an outer square + inner island, the outer face has `holes.length === 1` and the inner face is that hole.
  // Let's keep faces that are NOT strictly enclosed inside another face of the same result unless they're inside a hole (even-odd alternating regions!).
  // Even simpler: keep all faces whose outer polygon is not merely a hole of an enclosing face in the same set, OR return all faces if none have holes.
  const holeCentroids = faces.flatMap((f) =>
    f.holes.map((h) => computePolygonInteriorSample(h, computeBbox(h)))
  );
  if (holeCentroids.length === 0) return faces;
  return faces.filter(
    (f) => !holeCentroids.some((hc) => pointInPolygon(hc, f.polygon) && f.holes.length === 0)
  );
}

export function buildFillShapeFromFace(
  face: DetectedPlanarFace,
  fillConfig: FillConfig,
  layerId: string,
  layers?: Layer[],
  fallbackInk = '#1e293b',
  id?: string,
  inheritOpacity = true,
  sendBehindContours = true
): ShapeObject {
  const cfg = normalizeFillConfig(fillConfig);
  const pad = 2;
  const x = face.bbox.minX - pad;
  const y = face.bbox.minY - pad;
  const width = Math.max(10, face.bbox.maxX - face.bbox.minX + pad * 2);
  const height = Math.max(10, face.bbox.maxY - face.bbox.minY + pad * 2);
  const targetLayer = layers?.find((l) => l.id === layerId);
  const effectiveColor = cfg.useLayerColor
    ? resolveShapeLayerColor(layerId, layers, fallbackInk)
    : cfg.color;
  const opacity = inheritOpacity && targetLayer ? resolveLayerOpacity(targetLayer) : 1;
  const zIndex = sendBehindContours
    ? Math.round((face.minContributorZIndex - 0.01) * 1000) / 1000
    : Math.round(((face.maxContributorZIndex ?? face.minContributorZIndex) + 0.01) * 1000) / 1000;

  return {
    id: id || uid('fill'),
    type: 'shape',
    shapeKind: 'custom-polygon',
    layerId,
    x,
    y,
    width,
    height,
    rotation: 0,
    opacity,
    locked: false,
    // Place behind contour strokes by default, or above when disabled
    zIndex,
    strokeColor: 'transparent',
    fillColor: cfg.mode === 'none' ? 'transparent' : effectiveColor,
    strokeWidth: 0,
    strokeStyle: 'solid',
    customVertices: face.polygon.map((p) => ({ x: p.x - x, y: p.y - y })),
    customHoles:
      face.holes.length > 0
        ? face.holes.map((hole) => hole.map((p) => ({ x: p.x - x, y: p.y - y })))
        : undefined,
    fillConfig: {
      ...cfg,
      mode: cfg.mode === 'none' ? 'solid' : cfg.mode,
    },
    isFillObject: true,
    byLayer: {
      opacity: inheritOpacity,
    },
  };
}
