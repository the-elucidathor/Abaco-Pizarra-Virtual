import type {
  Board,
  CanvasObject,
  DimensionObject,
  FillConfig,
  GroupRecord,
  Layer,
  LayerGroup,
  LayerPropertyInheritance,
  StrokeStyle,
  TextObject,
  ToolOptions,
} from '../types/whiteboard';
import { uid } from './id';

export const SYSTEM_DEFAULT_LAYER_NAME = 'Predeterminada';
export const SYSTEM_DEFAULT_LAYER_STROKE_STYLE: StrokeStyle = 'solid';
export const SYSTEM_DEFAULT_LAYER_STROKE_WIDTH = 2;
export const SYSTEM_DEFAULT_LAYER_OPACITY = 1;

export const LAYER_USER_COLOR_PRESETS: string[] = [
  '#0f172a',
  '#334155',
  '#06b6d4',
  '#2563eb',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#64748b',
];

export interface LayerEffectiveInfo {
  layer: Layer;
  group?: LayerGroup;
  orderIndex: number;
  effectiveVisible: boolean;
  effectiveLocked: boolean;
  hasCustomColor: boolean;
  strokeStyle: StrokeStyle;
  strokeWidth: number;
  opacity: number;
}

export interface ResolvedObjectAppearance {
  color: string;
  strokeColor: string;
  textColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  opacity: number;
  inheritsColor: boolean;
  inheritsStrokeStyle: boolean;
  inheritsStrokeWidth: boolean;
  inheritsOpacity: boolean;
}

export function normalizeLayerName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function isDuplicateLayerName(
  layers: Layer[],
  candidate: string,
  excludeLayerId?: string
): boolean {
  const key = normalizeLayerName(candidate).toLowerCase();
  if (!key) return false;
  return layers.some(
    (l) => l.id !== excludeLayerId && normalizeLayerName(l.name).toLowerCase() === key
  );
}

export function isDuplicateLayerGroupName(
  groups: LayerGroup[],
  candidate: string,
  excludeGroupId?: string
): boolean {
  const key = normalizeLayerName(candidate).toLowerCase();
  if (!key) return false;
  return groups.some(
    (g) => g.id !== excludeGroupId && normalizeLayerName(g.name).toLowerCase() === key
  );
}

export function getNextUniqueLayerName(layers: Layer[], baseName = 'Capa'): string {
  const cleanBase = normalizeLayerName(baseName) || 'Capa';
  if (!isDuplicateLayerName(layers, cleanBase)) return cleanBase;
  let n = 1;
  while (n < 5000) {
    const candidate = `${cleanBase} ${n}`;
    if (!isDuplicateLayerName(layers, candidate)) return candidate;
    n += 1;
  }
  return `${cleanBase} ${Date.now()}`;
}

export function getNextUniqueGroupName(groups: LayerGroup[], baseName = 'Grupo'): string {
  const cleanBase = normalizeLayerName(baseName) || 'Grupo';
  if (!isDuplicateLayerGroupName(groups, cleanBase)) return cleanBase;
  let n = 1;
  while (n < 5000) {
    const candidate = `${cleanBase} ${n}`;
    if (!isDuplicateLayerGroupName(groups, candidate)) return candidate;
    n += 1;
  }
  return `${cleanBase} ${Date.now()}`;
}

export function createDefaultLayer(
  id?: string,
  name = SYSTEM_DEFAULT_LAYER_NAME,
  overrides?: Partial<Layer>
): Layer {
  return {
    id: id || uid('layer'),
    name,
    visible: true,
    locked: false,
    strokeStyle: SYSTEM_DEFAULT_LAYER_STROKE_STYLE,
    strokeWidth: SYSTEM_DEFAULT_LAYER_STROKE_WIDTH,
    opacity: SYSTEM_DEFAULT_LAYER_OPACITY,
    isDefault: true,
    ...(overrides || {}),
  };
}

export function resolveLayerStrokeStyle(layer?: Layer): StrokeStyle {
  if (
    layer?.strokeStyle === 'solid' ||
    layer?.strokeStyle === 'dashed' ||
    layer?.strokeStyle === 'dotted'
  ) {
    return layer.strokeStyle;
  }
  return SYSTEM_DEFAULT_LAYER_STROKE_STYLE;
}

export function resolveLayerStrokeWidth(layer?: Layer): number {
  if (typeof layer?.strokeWidth === 'number' && Number.isFinite(layer.strokeWidth)) {
    return Math.max(0.25, Math.min(36, Math.round(layer.strokeWidth * 100) / 100));
  }
  return SYSTEM_DEFAULT_LAYER_STROKE_WIDTH;
}

export function resolveLayerOpacity(layer?: Layer): number {
  if (typeof layer?.opacity === 'number' && Number.isFinite(layer.opacity)) {
    return Math.max(0.05, Math.min(1, layer.opacity));
  }
  return SYSTEM_DEFAULT_LAYER_OPACITY;
}

export function resolveLayerDisplayColor(layer: Layer | undefined, defaultInk: string): string {
  const c = layer?.color?.trim();
  if (c && c !== 'auto' && c !== 'transparent' && c !== 'none') {
    return c;
  }
  return defaultInk;
}

export function hasLayerCustomColor(layer?: Layer): boolean {
  const c = layer?.color?.trim();
  return Boolean(c && c !== 'auto' && c !== 'transparent' && c !== 'none');
}

export function isLayerGroupVisible(group?: LayerGroup): boolean {
  return group ? group.visible !== false : true;
}

export function isLayerGroupLocked(group?: LayerGroup): boolean {
  return Boolean(group?.locked);
}

export function buildEffectiveLayerMap(board: Pick<Board, 'layers' | 'layerGroups'>): {
  layerMap: Map<string, LayerEffectiveInfo>;
  groupMap: Map<string, LayerGroup>;
} {
  const groupMap = new Map<string, LayerGroup>();
  for (const g of board.layerGroups || []) {
    if (g && typeof g.id === 'string' && g.id) {
      groupMap.set(g.id, g);
    }
  }
  const layerMap = new Map<string, LayerEffectiveInfo>();
  (board.layers || []).forEach((layer, idx) => {
    const group = layer.groupId ? groupMap.get(layer.groupId) : undefined;
    const effectiveVisible = layer.visible !== false && isLayerGroupVisible(group);
    const effectiveLocked = Boolean(layer.locked) || isLayerGroupLocked(group);
    layerMap.set(layer.id, {
      layer,
      group,
      orderIndex: idx,
      effectiveVisible,
      effectiveLocked,
      hasCustomColor: hasLayerCustomColor(layer),
      strokeStyle: resolveLayerStrokeStyle(layer),
      strokeWidth: resolveLayerStrokeWidth(layer),
      opacity: resolveLayerOpacity(layer),
    });
  });
  return { layerMap, groupMap };
}

export function isObjectLayerVisible(
  obj: Pick<CanvasObject, 'layerId'>,
  layerMap: Map<string, LayerEffectiveInfo>
): boolean {
  const info = layerMap.get(obj.layerId);
  return info ? info.effectiveVisible : true;
}

export function isObjectEffectivelyLocked(
  obj: Pick<CanvasObject, 'layerId' | 'locked'>,
  layerMap: Map<string, LayerEffectiveInfo>
): boolean {
  if (obj.locked) return true;
  const info = layerMap.get(obj.layerId);
  return Boolean(info?.effectiveLocked);
}

/**
 * Orden de apilamiento respetando primero el orden de las capas (índice 0 abajo -> índice N arriba)
 * y luego el zIndex interno del objeto dentro de su capa.
 */
export function getLayerStackComparator(
  layers: Layer[]
): (a: Pick<CanvasObject, 'layerId' | 'zIndex'>, b: Pick<CanvasObject, 'layerId' | 'zIndex'>) => number {
  const orderMap = new Map<string, number>();
  layers.forEach((l, i) => orderMap.set(l.id, i));
  return (a, b) => {
    const la = orderMap.get(a.layerId) ?? 0;
    const lb = orderMap.get(b.layerId) ?? 0;
    if (la !== lb) return la - lb;
    return a.zIndex - b.zIndex;
  };
}

export function getVisibleLayerIdsSet(board: Pick<Board, 'layers' | 'layerGroups'>): Set<string> {
  const { layerMap } = buildEffectiveLayerMap(board);
  const set = new Set<string>();
  for (const [id, info] of layerMap.entries()) {
    if (info.effectiveVisible) {
      set.add(id);
    }
  }
  return set;
}

export function normalizeBoardLayers(board: Board): Board {
  const rawGroups = Array.isArray(board.layerGroups) ? board.layerGroups : [];
  const validGroups: LayerGroup[] = [];
  const seenGroupIds = new Set<string>();
  for (const g of rawGroups) {
    if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !g.id || seenGroupIds.has(g.id)) {
      continue;
    }
    seenGroupIds.add(g.id);
    validGroups.push({
      id: g.id,
      name: normalizeLayerName(g.name || '') || 'Grupo',
      visible: g.visible !== false,
      locked: Boolean(g.locked),
      collapsed: Boolean(g.collapsed),
    });
  }

  const rawLayers = Array.isArray(board.layers) ? board.layers : [];
  const validLayers: Layer[] = [];
  const seenLayerIds = new Set<string>();
  for (const l of rawLayers) {
    if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !l.id || seenLayerIds.has(l.id)) {
      continue;
    }
    seenLayerIds.add(l.id);
    const hasGroup = Boolean(l.groupId && seenGroupIds.has(l.groupId));
    validLayers.push({
      ...l,
      name: normalizeLayerName(l.name || '') || SYSTEM_DEFAULT_LAYER_NAME,
      visible: l.visible !== false,
      locked: Boolean(l.locked),
      color: l.color && l.color !== 'auto' ? l.color : undefined,
      strokeStyle: resolveLayerStrokeStyle(l),
      strokeWidth: resolveLayerStrokeWidth(l),
      opacity: resolveLayerOpacity(l),
      groupId: hasGroup ? l.groupId : undefined,
      isDefault: Boolean(l.isDefault),
    });
  }

  if (validLayers.length === 0) {
    validLayers.push(createDefaultLayer('layer_main', SYSTEM_DEFAULT_LAYER_NAME));
  }

  // Garantiza exactamente una capa protegida predeterminada sin alterar trabajos previos
  const firstDefaultIdx = validLayers.findIndex((l) => l.isDefault);
  const protectedIdx = firstDefaultIdx >= 0 ? firstDefaultIdx : 0;
  const finalizedLayers = validLayers.map((l, idx) => ({
    ...l,
    isDefault: idx === protectedIdx,
  }));

  const layerIds = new Set(finalizedLayers.map((l) => l.id));
  const fallbackLayerId = finalizedLayers[protectedIdx]?.id || finalizedLayers[0].id;
  const activeLayerId = layerIds.has(board.activeLayerId) ? board.activeLayerId : fallbackLayerId;

  const fixedObjects = Array.isArray(board.objects)
    ? board.objects.map((obj) =>
        layerIds.has(obj.layerId) ? obj : { ...obj, layerId: fallbackLayerId }
      )
    : [];

  let isolatedLayerState = board.isolatedLayerState;
  if (isolatedLayerState && !layerIds.has(isolatedLayerState.targetLayerId)) {
    isolatedLayerState = undefined;
  }

  return {
    ...board,
    layers: finalizedLayers,
    ...(validGroups.length > 0 ? { layerGroups: validGroups } : { layerGroups: undefined }),
    activeLayerId,
    ...(isolatedLayerState ? { isolatedLayerState } : { isolatedLayerState: undefined }),
    objects: fixedObjects,
  };
}

export function getEffectiveToolByLayer(toolOptions: ToolOptions): Required<LayerPropertyInheritance> {
  return {
    color: toolOptions.toolByLayer?.color ?? true,
    strokeStyle: toolOptions.toolByLayer?.strokeStyle ?? true,
    strokeWidth: toolOptions.toolByLayer?.strokeWidth ?? true,
    opacity: toolOptions.toolByLayer?.opacity ?? true,
  };
}

/**
 * Resuelve la apariencia gráfica efectiva de cualquier objeto teniendo en cuenta:
 * - Compatibilidad retroactiva total: los objetos heredados (sin `byLayer`) conservan su estilo propio intacto.
 * - Herencia "Por capa": las propiedades marcadas como `byLayer[prop] === true` reflejan en tiempo real la capa.
 */
export function resolveObjectEffectiveAppearance(
  obj: CanvasObject,
  layerMap: Map<string, LayerEffectiveInfo>,
  defaultInk: string
): ResolvedObjectAppearance {
  const layerInfo = layerMap.get(obj.layerId);
  const byLayer = obj.byLayer;

  const inheritsColor = Boolean(byLayer?.color && layerInfo);
  const inheritsStrokeStyle = Boolean(byLayer?.strokeStyle && layerInfo);
  const inheritsStrokeWidth = Boolean(byLayer?.strokeWidth && layerInfo);
  const inheritsOpacity = Boolean(byLayer?.opacity && layerInfo);

  const layerColor = layerInfo ? resolveLayerDisplayColor(layerInfo.layer, defaultInk) : defaultInk;
  const baseObjOpacity = typeof obj.opacity === 'number' && Number.isFinite(obj.opacity) ? obj.opacity : 1;
  const opacity = inheritsOpacity && layerInfo ? layerInfo.opacity : baseObjOpacity;

  if (obj.type === 'stroke') {
    const color = inheritsColor ? layerColor : obj.color;
    const strokeWidth = inheritsStrokeWidth && layerInfo ? layerInfo.strokeWidth : obj.strokeWidth;
    const strokeStyle = inheritsStrokeStyle && layerInfo ? layerInfo.strokeStyle : obj.strokeStyle;
    return {
      color,
      strokeColor: color,
      textColor: color,
      strokeWidth,
      strokeStyle,
      opacity,
      inheritsColor,
      inheritsStrokeStyle,
      inheritsStrokeWidth,
      inheritsOpacity,
    };
  }

  if (obj.type === 'shape') {
    const strokeColor =
      inheritsColor && obj.strokeColor !== 'transparent' ? layerColor : obj.strokeColor;
    const strokeWidth =
      inheritsStrokeWidth && layerInfo && !obj.isFillObject ? layerInfo.strokeWidth : obj.strokeWidth;
    const strokeStyle =
      inheritsStrokeStyle && layerInfo ? layerInfo.strokeStyle : obj.strokeStyle;
    return {
      color: strokeColor,
      strokeColor,
      textColor: strokeColor,
      strokeWidth,
      strokeStyle,
      opacity,
      inheritsColor,
      inheritsStrokeStyle,
      inheritsStrokeWidth,
      inheritsOpacity,
    };
  }

  if (obj.type === 'line') {
    const strokeColor = inheritsColor ? layerColor : obj.strokeColor;
    const strokeWidth = inheritsStrokeWidth && layerInfo ? layerInfo.strokeWidth : obj.strokeWidth;
    const fallbackStyle: StrokeStyle =
      obj.strokeStyle ?? (obj.lineKind === 'dashed-line' ? 'dashed' : 'solid');
    const strokeStyle = inheritsStrokeStyle && layerInfo ? layerInfo.strokeStyle : fallbackStyle;
    return {
      color: strokeColor,
      strokeColor,
      textColor: strokeColor,
      strokeWidth,
      strokeStyle,
      opacity,
      inheritsColor,
      inheritsStrokeStyle,
      inheritsStrokeWidth,
      inheritsOpacity,
    };
  }

  if (obj.type === 'dimension') {
    const strokeColor = inheritsColor ? layerColor : obj.strokeColor;
    const textColor = inheritsColor ? layerColor : obj.textColor;
    const strokeWidth =
      inheritsStrokeWidth && layerInfo
        ? layerInfo.strokeWidth
        : obj.dimStrokeWidth ?? 1.5;
    const strokeStyle =
      inheritsStrokeStyle && layerInfo
        ? layerInfo.strokeStyle
        : obj.dimStrokeStyle ?? 'solid';
    return {
      color: strokeColor,
      strokeColor,
      textColor,
      strokeWidth,
      strokeStyle,
      opacity,
      inheritsColor,
      inheritsStrokeStyle,
      inheritsStrokeWidth,
      inheritsOpacity,
    };
  }

  if (obj.type === 'text') {
    const color = inheritsColor ? layerColor : obj.color;
    return {
      color,
      strokeColor: color,
      textColor: color,
      strokeWidth: 1,
      strokeStyle: 'solid',
      opacity,
      inheritsColor,
      inheritsStrokeStyle: false,
      inheritsStrokeWidth: false,
      inheritsOpacity,
    };
  }

  if (obj.type === 'equation') {
    const color = inheritsColor ? layerColor : obj.color;
    return {
      color,
      strokeColor: color,
      textColor: color,
      strokeWidth: 1,
      strokeStyle: 'solid',
      opacity,
      inheritsColor,
      inheritsStrokeStyle: false,
      inheritsStrokeWidth: false,
      inheritsOpacity,
    };
  }

  if (obj.type === 'table') {
    const baseColor = obj.color || defaultInk;
    const color = inheritsColor ? layerColor : baseColor;
    const borderColor = inheritsColor ? layerColor : obj.borderColor || baseColor;
    return {
      color,
      strokeColor: borderColor,
      textColor: color,
      strokeWidth: 1,
      strokeStyle: 'solid',
      opacity,
      inheritsColor,
      inheritsStrokeStyle: false,
      inheritsStrokeWidth: false,
      inheritsOpacity,
    };
  }

  if (obj.type === 'sticky') {
    const textColor = inheritsColor ? layerColor : obj.textColor;
    return {
      color: textColor,
      strokeColor: textColor,
      textColor,
      strokeWidth: 1,
      strokeStyle: 'solid',
      opacity,
      inheritsColor,
      inheritsStrokeStyle: false,
      inheritsStrokeWidth: false,
      inheritsOpacity,
    };
  }

  return {
    color: defaultInk,
    strokeColor: defaultInk,
    textColor: defaultInk,
    strokeWidth: 1,
    strokeStyle: 'solid',
    opacity,
    inheritsColor: false,
    inheritsStrokeStyle: false,
    inheritsStrokeWidth: false,
    inheritsOpacity,
  };
}

export function resolveShapeFillWithLayerColor(
  fillConfig: FillConfig | undefined,
  layerId: string,
  layers: Layer[],
  defaultInk: string
): FillConfig | undefined {
  if (!fillConfig) return undefined;
  if (!fillConfig.useLayerColor) return fillConfig;
  const layer = layers.find((l) => l.id === layerId);
  return {
    ...fillConfig,
    color: resolveLayerDisplayColor(layer, defaultInk),
  };
}

/**
 * Aplica un color unificado a un objeto TextObject sobrescribiendo sus tramos cuando hereda color Por capa.
 */
export function withTextEffectiveColor(obj: TextObject, effectiveColor: string): TextObject {
  if (!obj.byLayer?.color || obj.color === effectiveColor) return obj;
  return {
    ...obj,
    color: effectiveColor,
    paragraphs: Array.isArray(obj.paragraphs)
      ? obj.paragraphs.map((p) => ({
          ...p,
          runs: p.runs.map((r) => ({ ...r, color: effectiveColor })),
        }))
      : obj.paragraphs,
  };
}

export function updateObjectByLayerFlag(
  obj: CanvasObject,
  prop: keyof LayerPropertyInheritance,
  enabled: boolean
): CanvasObject {
  const prev = obj.byLayer ?? {};
  const next: LayerPropertyInheritance = { ...prev, [prop]: enabled };
  return {
    ...obj,
    byLayer: next,
  };
}

export function clearObjectByLayerFlag(
  obj: CanvasObject,
  prop: keyof LayerPropertyInheritance
): CanvasObject {
  if (!obj.byLayer || !obj.byLayer[prop]) return obj;
  return {
    ...obj,
    byLayer: {
      ...obj.byLayer,
      [prop]: false,
    },
  };
}

/**
 * Duplica una capa conservando propiedades y, opcionalmente, clonando todos sus elementos
 * con nuevos IDs, remapeo de grupos internos y remapeo de anclas de cotas asociativas.
 */
export function duplicateLayerInBoard(
  board: Board,
  sourceLayerId: string,
  options: { includeObjects: boolean }
): {
  nextBoard: Board;
  newLayer: Layer | null;
  duplicatedObjectCount: number;
} {
  const srcIdx = board.layers.findIndex((l) => l.id === sourceLayerId);
  if (srcIdx < 0) {
    return { nextBoard: board, newLayer: null, duplicatedObjectCount: 0 };
  }
  const srcLayer = board.layers[srcIdx];
  const newLayerId = uid('layer');
  const newLayer: Layer = {
    ...srcLayer,
    id: newLayerId,
    name: getNextUniqueLayerName(board.layers, `${srcLayer.name} (copia)`),
    isDefault: false,
  };

  const nextLayers = [
    ...board.layers.slice(0, srcIdx + 1),
    newLayer,
    ...board.layers.slice(srcIdx + 1),
  ];

  if (!options.includeObjects) {
    return {
      nextBoard: {
        ...board,
        layers: nextLayers,
        activeLayerId: newLayerId,
      },
      newLayer,
      duplicatedObjectCount: 0,
    };
  }

  const srcObjects = board.objects.filter((o) => o.layerId === sourceLayerId);
  if (srcObjects.length === 0) {
    return {
      nextBoard: {
        ...board,
        layers: nextLayers,
        activeLayerId: newLayerId,
      },
      newLayer,
      duplicatedObjectCount: 0,
    };
  }

  const objIdMap = new Map<string, string>();
  for (const o of srcObjects) {
    objIdMap.set(o.id, uid(o.type.slice(0, 3) || 'obj'));
  }

  // Clonar únicamente la jerarquía de grupos que contienen elementos de esta capa
  const srcGroups = Array.isArray(board.groups) ? board.groups : [];
  const groupById = new Map(srcGroups.map((g) => [g.id, g]));
  const neededGroupIds = new Set<string>();
  for (const o of srcObjects) {
    let gid = o.groupId;
    while (gid && groupById.has(gid) && !neededGroupIds.has(gid)) {
      neededGroupIds.add(gid);
      gid = groupById.get(gid)?.parentGroupId;
    }
  }

  const groupIdMap = new Map<string, string>();
  for (const gid of neededGroupIds) {
    groupIdMap.set(gid, uid('grp'));
  }

  const clonedGroups: GroupRecord[] = [];
  for (const gid of neededGroupIds) {
    const g = groupById.get(gid);
    if (!g) continue;
    clonedGroups.push({
      ...g,
      id: groupIdMap.get(gid)!,
      parentGroupId: g.parentGroupId ? groupIdMap.get(g.parentGroupId) : undefined,
      name: `${g.name} (copia)`,
      createdAt: Date.now(),
    });
  }

  let maxZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
  const clonedObjects: CanvasObject[] = srcObjects.map((o) => {
    const cloned = JSON.parse(JSON.stringify(o)) as CanvasObject;
    cloned.id = objIdMap.get(o.id)!;
    cloned.layerId = newLayerId;
    cloned.zIndex = ++maxZ;
    if (cloned.groupId) {
      cloned.groupId = groupIdMap.get(cloned.groupId);
    }
    if (cloned.type === 'dimension') {
      const dim = cloned as DimensionObject;
      if (dim.anchor1 && objIdMap.has(dim.anchor1.objectId)) {
        dim.anchor1 = { ...dim.anchor1, objectId: objIdMap.get(dim.anchor1.objectId)! };
      } else {
        dim.anchor1 = undefined;
      }
      if (dim.anchor2 && objIdMap.has(dim.anchor2.objectId)) {
        dim.anchor2 = { ...dim.anchor2, objectId: objIdMap.get(dim.anchor2.objectId)! };
      } else {
        dim.anchor2 = undefined;
      }
      if (dim.anchor3 && objIdMap.has(dim.anchor3.objectId)) {
        dim.anchor3 = { ...dim.anchor3, objectId: objIdMap.get(dim.anchor3.objectId)! };
      } else {
        dim.anchor3 = undefined;
      }
    }
    return cloned;
  });

  return {
    nextBoard: {
      ...board,
      layers: nextLayers,
      activeLayerId: newLayerId,
      objects: [...board.objects, ...clonedObjects],
      groups: [...srcGroups, ...clonedGroups],
    },
    newLayer,
    duplicatedObjectCount: clonedObjects.length,
  };
}
