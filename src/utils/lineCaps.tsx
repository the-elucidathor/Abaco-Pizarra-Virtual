import React from 'react';
import type {
  LineEndpointCap,
  LineKind,
  LineObject,
  Point2D,
  ShapeObject,
  StrokeStyle,
} from '../types/whiteboard';

// V1.11.9-11: Catálogo de puntas disponibles en extremos de líneas y polilíneas
export const LINE_ENDPOINT_CAP_OPTIONS: { value: LineEndpointCap; label: string }[] = [
  { value: 'none', label: 'Ninguna' },
  { value: 'arrow', label: 'Flecha' },
  { value: 'open-arrow', label: 'Flecha abierta (en V)' },
  { value: 'filled-circle', label: 'Círculo relleno' },
  { value: 'open-circle', label: 'Círculo sin relleno' },
  { value: 'filled-square', label: 'Cuadrado relleno' },
  { value: 'open-square', label: 'Cuadrado sin relleno' },
];

// V1.11.9-11: Variantes rápidas solicitadas para insertar líneas y flechas (sin nuevos atajos de teclado)
export type LineQuickVariantId =
  | 'line'
  | 'arrow'
  | 'double-arrow'
  | 'circle'
  | 'open-circle'
  | 'square';

export interface LineQuickVariantDef {
  id: LineQuickVariantId;
  label: string;
  lineKind: LineKind;
  startCap: LineEndpointCap;
  endCap: LineEndpointCap;
  strokeStyle: StrokeStyle;
}

export const LINE_QUICK_VARIANTS: LineQuickVariantDef[] = [
  {
    id: 'line',
    label: 'Línea',
    lineKind: 'line',
    startCap: 'none',
    endCap: 'none',
    strokeStyle: 'solid',
  },
  {
    id: 'arrow',
    label: 'Línea con flecha',
    lineKind: 'arrow',
    startCap: 'none',
    endCap: 'arrow',
    strokeStyle: 'solid',
  },
  {
    id: 'double-arrow',
    label: 'Línea con flecha en ambos extremos',
    lineKind: 'double-arrow',
    startCap: 'arrow',
    endCap: 'arrow',
    strokeStyle: 'solid',
  },
  {
    id: 'circle',
    label: 'Línea con círculo',
    lineKind: 'line',
    startCap: 'none',
    endCap: 'filled-circle',
    strokeStyle: 'solid',
  },
  {
    id: 'open-circle',
    label: 'Línea con círculo sin relleno',
    lineKind: 'line',
    startCap: 'none',
    endCap: 'open-circle',
    strokeStyle: 'solid',
  },
  {
    id: 'square',
    label: 'Línea con cuadrado',
    lineKind: 'line',
    startCap: 'none',
    endCap: 'filled-square',
    strokeStyle: 'solid',
  },
];

// V1.11.9-10: Resuelve el estilo efectivo real de un trazo lineal (mantiene apariencia de líneas discontinuas heredadas)
export function resolveEffectiveLineStrokeStyle(
  strokeStyle?: StrokeStyle,
  lineKind?: LineKind
): StrokeStyle {
  if (strokeStyle === 'dotted') return 'dotted';
  if (strokeStyle === 'dashed' || lineKind === 'dashed-line') return 'dashed';
  return 'solid';
}

// V1.11.9-10: Resuelve el patrón real de guionado sin cambiar la apariencia de líneas existentes
export function resolveLineStrokeDash(
  strokeStyle?: StrokeStyle,
  lineKind?: LineKind
): string | undefined {
  const effective = resolveEffectiveLineStrokeStyle(strokeStyle, lineKind);
  if (effective === 'dashed') return '8 5';
  if (effective === 'dotted') return '2 5';
  return undefined;
}

// V1.11.9-10: Mantiene coherencia bidireccional entre Tipo ('lineKind') y Estilo ('strokeStyle')
export function syncLineKindAndStrokeStyle(
  currentKind: LineKind,
  currentStyle: StrokeStyle,
  next: { lineKind?: LineKind; strokeStyle?: StrokeStyle }
): { lineKind: LineKind; strokeStyle: StrokeStyle } {
  const effCurrentStyle = resolveEffectiveLineStrokeStyle(currentStyle, currentKind);
  if (next.lineKind !== undefined && next.strokeStyle === undefined) {
    if (next.lineKind === 'dashed-line') {
      return { lineKind: 'dashed-line', strokeStyle: 'dashed' };
    }
    const nextStyle =
      currentKind === 'dashed-line' && effCurrentStyle === 'dashed' ? 'solid' : effCurrentStyle;
    return { lineKind: next.lineKind, strokeStyle: nextStyle };
  }
  if (next.strokeStyle !== undefined && next.lineKind === undefined) {
    if (next.strokeStyle === 'solid' || next.strokeStyle === 'dotted') {
      return {
        lineKind: currentKind === 'dashed-line' ? 'line' : currentKind,
        strokeStyle: next.strokeStyle,
      };
    }
    return {
      lineKind: currentKind === 'line' ? 'dashed-line' : currentKind,
      strokeStyle: next.strokeStyle,
    };
  }
  const finalKind = next.lineKind ?? currentKind;
  const finalStyle = next.strokeStyle ?? effCurrentStyle;
  if (finalKind === 'dashed-line' && finalStyle !== 'dashed') {
    return { lineKind: 'line', strokeStyle: finalStyle };
  }
  return { lineKind: finalKind, strokeStyle: finalStyle };
}

// V1.11.9-11: Puntas por defecto equivalentes para conservar compatibilidad total con archivos existentes
export function getDefaultCapsForLineKind(kind: LineKind): {
  startCap: LineEndpointCap;
  endCap: LineEndpointCap;
} {
  switch (kind) {
    case 'arrow':
    case 'connector':
    case 'orthogonal':
      return { startCap: 'none', endCap: 'arrow' };
    case 'double-arrow':
      return { startCap: 'arrow', endCap: 'arrow' };
    case 'vector':
      return { startCap: 'filled-circle', endCap: 'arrow' };
    case 'line':
    case 'segment':
    case 'dashed-line':
    default:
      return { startCap: 'none', endCap: 'none' };
  }
}

export function resolveLineEndpointCaps(
  line: Pick<LineObject, 'lineKind' | 'startCap' | 'endCap'>
): { startCap: LineEndpointCap; endCap: LineEndpointCap } {
  const def = getDefaultCapsForLineKind(line.lineKind);
  return {
    startCap: line.startCap ?? def.startCap,
    endCap: line.endCap ?? def.endCap,
  };
}

export function resolvePolylineCaps(
  shape: Pick<ShapeObject, 'shapeKind' | 'startCap' | 'endCap'>
): { startCap: LineEndpointCap; endCap: LineEndpointCap } {
  if (shape.shapeKind !== 'polyline') {
    return { startCap: 'none', endCap: 'none' };
  }
  return {
    startCap: shape.startCap ?? 'none',
    endCap: shape.endCap ?? 'none',
  };
}

export function getCapRadius(strokeWidth: number): number {
  const sw = Math.max(1, strokeWidth || 2);
  return Math.max(3.5, sw * 1.4);
}

export function getCapArrowLength(strokeWidth: number): number {
  const sw = Math.max(1, strokeWidth || 2);
  return Math.max(9, sw * 3.2);
}

// V1.11.9-11: Recorta el tramo final/inicial del eje de línea cuando la punta es hueca o en punta fina
export function getCapShaftTrim(cap: LineEndpointCap, strokeWidth: number): number {
  const sw = Math.max(1, strokeWidth || 2);
  switch (cap) {
    case 'open-circle':
    case 'open-square':
      return getCapRadius(sw);
    case 'arrow':
    case 'open-arrow':
      return sw * 0.45;
    case 'filled-circle':
    case 'filled-square':
    case 'none':
    default:
      return 0;
  }
}

export function trimSegmentEndpointsForCaps(
  p1: Point2D,
  p2: Point2D,
  startCap: LineEndpointCap,
  endCap: LineEndpointCap,
  strokeWidth: number
): [Point2D, Point2D] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return [p1, p2];
  const ux = dx / len;
  const uy = dy / len;
  let trimStart = getCapShaftTrim(startCap, strokeWidth);
  let trimEnd = getCapShaftTrim(endCap, strokeWidth);
  const maxTotal = Math.max(0, len - 0.5);
  if (trimStart + trimEnd > maxTotal && trimStart + trimEnd > 0) {
    const ratio = maxTotal / (trimStart + trimEnd);
    trimStart *= ratio;
    trimEnd *= ratio;
  }
  return [
    { x: p1.x + ux * trimStart, y: p1.y + uy * trimStart },
    { x: p2.x - ux * trimEnd, y: p2.y - uy * trimEnd },
  ];
}

export function trimPolylineEndpointsForCaps(
  pts: Point2D[],
  startCap: LineEndpointCap,
  endCap: LineEndpointCap,
  strokeWidth: number
): Point2D[] {
  if (pts.length < 2) return pts;
  if (pts.length === 2) {
    const [a, b] = trimSegmentEndpointsForCaps(pts[0], pts[1], startCap, endCap, strokeWidth);
    return [a, b];
  }
  const out = pts.map((p) => ({ ...p }));
  const tStart = getCapShaftTrim(startCap, strokeWidth);
  if (tStart > 0) {
    const segLen = Math.hypot(out[1].x - out[0].x, out[1].y - out[0].y);
    if (segLen > 1e-4) {
      const d = Math.min(tStart, Math.max(0, segLen - 0.5));
      out[0] = {
        x: out[0].x + ((out[1].x - out[0].x) / segLen) * d,
        y: out[0].y + ((out[1].y - out[0].y) / segLen) * d,
      };
    }
  }
  const lastIdx = out.length - 1;
  const tEnd = getCapShaftTrim(endCap, strokeWidth);
  if (tEnd > 0) {
    const prev = out[lastIdx - 1];
    const last = out[lastIdx];
    const segLen = Math.hypot(last.x - prev.x, last.y - prev.y);
    if (segLen > 1e-4) {
      const d = Math.min(tEnd, Math.max(0, segLen - 0.5));
      out[lastIdx] = {
        x: last.x - ((last.x - prev.x) / segLen) * d,
        y: last.y - ((last.y - prev.y) / segLen) * d,
      };
    }
  }
  return out;
}

export type EndpointCapGeometry =
  | { kind: 'none' }
  | { kind: 'polygon'; points: Point2D[]; filled: boolean }
  | { kind: 'open-v'; points: [Point2D, Point2D, Point2D] }
  | { kind: 'circle'; cx: number; cy: number; r: number; filled: boolean };

// V1.11.9-11: Geometría exacta de cualquier punta para reutilizar en SVG, hit-test, bounds y PDF vectorial
export function getEndpointCapGeometry(
  cap: LineEndpointCap,
  from: Point2D,
  to: Point2D,
  strokeWidth: number
): EndpointCapGeometry {
  if (cap === 'none') return { kind: 'none' };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const sw = Math.max(1, strokeWidth || 2);
  const r = getCapRadius(sw);

  if (cap === 'filled-circle' || cap === 'open-circle') {
    return { kind: 'circle', cx: to.x, cy: to.y, r, filled: cap === 'filled-circle' };
  }

  if (len < 1e-4) {
    if (cap === 'filled-square' || cap === 'open-square') {
      return {
        kind: 'polygon',
        filled: cap === 'filled-square',
        points: [
          { x: to.x - r, y: to.y - r },
          { x: to.x + r, y: to.y - r },
          { x: to.x + r, y: to.y + r },
          { x: to.x - r, y: to.y + r },
        ],
      };
    }
    return { kind: 'none' };
  }

  const ang = Math.atan2(dy, dx);
  if (cap === 'arrow') {
    const headLen = getCapArrowLength(sw);
    return {
      kind: 'polygon',
      filled: true,
      points: [
        { x: to.x, y: to.y },
        {
          x: to.x - headLen * Math.cos(ang - Math.PI / 6),
          y: to.y - headLen * Math.sin(ang - Math.PI / 6),
        },
        {
          x: to.x - headLen * Math.cos(ang + Math.PI / 6),
          y: to.y - headLen * Math.sin(ang + Math.PI / 6),
        },
      ],
    };
  }

  if (cap === 'open-arrow') {
    const headLen = getCapArrowLength(sw);
    return {
      kind: 'open-v',
      points: [
        {
          x: to.x - headLen * Math.cos(ang - Math.PI / 6),
          y: to.y - headLen * Math.sin(ang - Math.PI / 6),
        },
        { x: to.x, y: to.y },
        {
          x: to.x - headLen * Math.cos(ang + Math.PI / 6),
          y: to.y - headLen * Math.sin(ang + Math.PI / 6),
        },
      ],
    };
  }

  // filled-square | open-square alineado al ángulo de llegada del segmento
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const nx = -uy;
  const ny = ux;
  return {
    kind: 'polygon',
    filled: cap === 'filled-square',
    points: [
      { x: to.x + ux * r + nx * r, y: to.y + uy * r + ny * r },
      { x: to.x + ux * r - nx * r, y: to.y + uy * r - ny * r },
      { x: to.x - ux * r - nx * r, y: to.y - uy * r - ny * r },
      { x: to.x - ux * r + nx * r, y: to.y - uy * r + ny * r },
    ],
  };
}

export function renderEndpointCapSvg(
  cap: LineEndpointCap,
  from: Point2D,
  to: Point2D,
  color: string,
  strokeWidth: number,
  key?: string
): React.ReactNode {
  const geom = getEndpointCapGeometry(cap, from, to, strokeWidth);
  if (geom.kind === 'none') return null;
  const sw = Math.max(1, strokeWidth || 2);
  if (geom.kind === 'circle') {
    return (
      <circle
        key={key}
        cx={geom.cx}
        cy={geom.cy}
        r={geom.r}
        fill={geom.filled ? color : 'none'}
        stroke={geom.filled ? undefined : color}
        strokeWidth={geom.filled ? undefined : sw}
      />
    );
  }
  if (geom.kind === 'open-v') {
    const ptsAttr = geom.points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    return (
      <polyline
        key={key}
        points={ptsAttr}
        fill="none"
        stroke={color}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  const ptsAttr = geom.points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  return (
    <polygon
      key={key}
      points={ptsAttr}
      fill={geom.filled ? color : 'none'}
      stroke={geom.filled ? undefined : color}
      strokeWidth={geom.filled ? undefined : sw}
      strokeLinejoin="round"
    />
  );
}

export function expandBoundsForEndpointCap(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cap: LineEndpointCap,
  from: Point2D,
  to: Point2D,
  strokeWidth: number
): void {
  const geom = getEndpointCapGeometry(cap, from, to, strokeWidth);
  if (geom.kind === 'none') return;
  const swPad = Math.max(1, (strokeWidth || 2) / 2);
  if (geom.kind === 'circle') {
    const pad = geom.r + (geom.filled ? 0 : swPad);
    bounds.minX = Math.min(bounds.minX, geom.cx - pad);
    bounds.minY = Math.min(bounds.minY, geom.cy - pad);
    bounds.maxX = Math.max(bounds.maxX, geom.cx + pad);
    bounds.maxY = Math.max(bounds.maxY, geom.cy + pad);
    return;
  }
  const pts = geom.points;
  for (const p of pts) {
    bounds.minX = Math.min(bounds.minX, p.x - swPad);
    bounds.minY = Math.min(bounds.minY, p.y - swPad);
    bounds.maxX = Math.max(bounds.maxX, p.x + swPad);
    bounds.maxY = Math.max(bounds.maxY, p.y + swPad);
  }
}

function pointSegDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointInPoly(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function isPointOnEndpointCap(
  worldPt: Point2D,
  cap: LineEndpointCap,
  from: Point2D,
  to: Point2D,
  strokeWidth: number,
  safeZoom: number
): boolean {
  const geom = getEndpointCapGeometry(cap, from, to, strokeWidth);
  if (geom.kind === 'none') return false;
  const sw = Math.max(1, strokeWidth || 2);
  const edgeTol = sw / 2 + 3 / Math.max(0.1, safeZoom);
  if (geom.kind === 'circle') {
    const d = Math.hypot(worldPt.x - geom.cx, worldPt.y - geom.cy);
    return geom.filled ? d <= geom.r + edgeTol : Math.abs(d - geom.r) <= edgeTol;
  }
  if (geom.kind === 'open-v') {
    return (
      pointSegDist(worldPt, geom.points[0], geom.points[1]) <= edgeTol ||
      pointSegDist(worldPt, geom.points[1], geom.points[2]) <= edgeTol
    );
  }
  if (geom.filled && pointInPoly(worldPt, geom.points)) return true;
  for (let i = 0; i < geom.points.length; i++) {
    const a = geom.points[i];
    const b = geom.points[(i + 1) % geom.points.length];
    if (pointSegDist(worldPt, a, b) <= edgeTol) return true;
  }
  return false;
}

export function renderQuickLineVariantPreviewSvg(
  variant: Pick<LineQuickVariantDef, 'startCap' | 'endCap' | 'strokeStyle'>,
  strokeColor = '#334155'
): React.ReactNode {
  const p1 = { x: 8, y: 23 };
  const p2 = { x: 40, y: 9 };
  const [tp1, tp2] = trimSegmentEndpointsForCaps(p1, p2, variant.startCap, variant.endCap, 2);
  const dash = resolveLineStrokeDash(variant.strokeStyle);
  return (
    <svg viewBox="0 0 48 32" className="w-10 h-7 overflow-visible">
      <line
        x1={tp1.x}
        y1={tp1.y}
        x2={tp2.x}
        y2={tp2.y}
        stroke={strokeColor}
        strokeWidth={2}
        strokeDasharray={dash}
        strokeLinecap="round"
      />
      {renderEndpointCapSvg(variant.startCap, p2, p1, strokeColor, 1.8, 'pv-s')}
      {renderEndpointCapSvg(variant.endCap, p1, p2, strokeColor, 1.8, 'pv-e')}
    </svg>
  );
}
