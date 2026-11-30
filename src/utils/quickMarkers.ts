// V1.11.10-4: Marcadores rápidos (flecha, tache, palomita, cruz y círculo) insertables con un clic
import type {
  CanvasObject,
  GroupRecord,
  LineObject,
  Point2D,
  ShapeObject,
  ToolOptions,
} from '../types/whiteboard';
import { buildLineObjectFromWorldEndpoints } from './geometryCad';
import { uid } from './id';

export type QuickMarkerKind = 'arrow' | 'cross-x' | 'check' | 'plus' | 'circle';

export interface QuickMarkerCatalogItem {
  kind: QuickMarkerKind;
  label: string;
}

export const QUICK_MARKER_CATALOG: QuickMarkerCatalogItem[] = [
  { kind: 'arrow', label: 'Flecha' },
  { kind: 'cross-x', label: 'Tache (X)' },
  { kind: 'check', label: 'Palomita (✓)' },
  { kind: 'plus', label: 'Cruz (+)' },
  { kind: 'circle', label: 'Círculo (○)' },
];

export function getQuickMarkerLabel(kind: QuickMarkerKind): string {
  return QUICK_MARKER_CATALOG.find((m) => m.kind === kind)?.label ?? 'Marcador';
}

export interface QuickMarkerBundle {
  objects: CanvasObject[];
  group?: GroupRecord;
  selectedIds: string[];
}

function createMarkerLine(
  p1: Point2D,
  p2: Point2D,
  layerId: string,
  zIndex: number,
  strokeColor: string,
  strokeWidth: number,
  options?: { lineKind?: LineObject['lineKind']; startCap?: LineObject['startCap']; endCap?: LineObject['endCap'] }
): LineObject {
  const base: LineObject = {
    id: uid('line'),
    type: 'line',
    lineKind: options?.lineKind ?? 'line',
    layerId,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
    locked: false,
    zIndex,
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 10, y: 10 },
    strokeColor,
    strokeWidth,
    strokeStyle: 'solid',
    startCap: options?.startCap ?? 'none',
    endCap: options?.endCap ?? 'none',
  };
  return buildLineObjectFromWorldEndpoints(base, p1, p2, base.id, zIndex);
}

/**
 * Construye los objetos de un marcador rápido centrado en `centerWorld` a tamaño pequeño visible,
 * reutilizando LineObject (`arrow` o líneas agrupadas) y ShapeObject (`circle`).
 */
export function createQuickMarkerBundle(
  kind: QuickMarkerKind,
  centerWorld: Point2D,
  ctx: {
    layerId: string;
    zIndex: number;
    toolOptions: ToolOptions;
  }
): QuickMarkerBundle {
  const strokeColor = ctx.toolOptions.shapeStrokeColor || '#0f172a';
  const strokeWidth = Math.max(2, Math.min(12, ctx.toolOptions.shapeStrokeWidth || 2));
  const cx = centerWorld.x;
  const cy = centerWorld.y;
  let nextZ = ctx.zIndex;

  if (kind === 'arrow') {
    const arrowObj = createMarkerLine(
      { x: cx - 12, y: cy + 12 },
      { x: cx + 12, y: cy - 12 },
      ctx.layerId,
      nextZ++,
      strokeColor,
      strokeWidth,
      { lineKind: 'arrow', startCap: 'none', endCap: 'arrow' }
    );
    return {
      objects: [arrowObj],
      selectedIds: [arrowObj.id],
    };
  }

  if (kind === 'circle') {
    const size = 28;
    const circleObj: ShapeObject = {
      id: uid('shp'),
      type: 'shape',
      shapeKind: 'circle',
      layerId: ctx.layerId,
      x: cx - size / 2,
      y: cy - size / 2,
      width: size,
      height: size,
      rotation: 0,
      opacity: 1,
      locked: false,
      zIndex: nextZ++,
      strokeColor,
      fillColor: 'transparent',
      strokeWidth,
      strokeStyle: 'solid',
      cornerRadius: 0,
      polygonSides: 6,
      arcStartAngle: 0,
      arcEndAngle: 220,
    };
    return {
      objects: [circleObj],
      selectedIds: [circleObj.id],
    };
  }

  let l1: LineObject;
  let l2: LineObject;
  let groupName = 'Marcador';

  if (kind === 'cross-x') {
    const r = 11;
    l1 = createMarkerLine(
      { x: cx - r, y: cy - r },
      { x: cx + r, y: cy + r },
      ctx.layerId,
      nextZ++,
      strokeColor,
      strokeWidth
    );
    l2 = createMarkerLine(
      { x: cx + r, y: cy - r },
      { x: cx - r, y: cy + r },
      ctx.layerId,
      nextZ++,
      strokeColor,
      strokeWidth
    );
    groupName = 'Tache';
  } else if (kind === 'plus') {
    const r = 12;
    l1 = createMarkerLine(
      { x: cx - r, y: cy },
      { x: cx + r, y: cy },
      ctx.layerId,
      nextZ++,
      strokeColor,
      strokeWidth
    );
    l2 = createMarkerLine(
      { x: cx, y: cy - r },
      { x: cx, y: cy + r },
      ctx.layerId,
      nextZ++,
      strokeColor,
      strokeWidth
    );
    groupName = 'Cruz';
  } else {
    // check (✓): dos líneas conectadas formando palomita
    const pStart = { x: cx - 11, y: cy + 1 };
    const pElbow = { x: cx - 3, y: cy + 9 };
    const pEnd = { x: cx + 12, y: cy - 9 };
    l1 = createMarkerLine(pStart, pElbow, ctx.layerId, nextZ++, strokeColor, strokeWidth);
    l2 = createMarkerLine(pElbow, pEnd, ctx.layerId, nextZ++, strokeColor, strokeWidth);
    groupName = 'Palomita';
  }

  const groupId = uid('grp');
  const group: GroupRecord = {
    id: groupId,
    name: groupName,
    createdAt: Date.now(),
  };

  return {
    objects: [
      { ...l1, groupId },
      { ...l2, groupId },
    ],
    group,
    selectedIds: [l1.id, l2.id],
  };
}
