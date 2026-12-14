import type {
  FillConfig,
  Layer,
  LineEndpointCap,
  Point2D,
  ShapeKind,
  ShapeObject,
} from '../types/whiteboard';

export const DEFAULT_FILL_CONFIG: FillConfig = {
  mode: 'hatch',
  color: '#2563eb',
  secondaryColor: '#93c5fd',
  secondaryTransparent: false,
  useLayerColor: false,
  opacity: 0.3,
  gradientKind: 'linear',
  gradientAngle: 45,
  hatchPattern: 'lines',
  hatchAngle: 45,
  hatchSpacing: 10,
  hatchStrokeWidth: 1.5,
};

export function createDefaultFillConfig(overrides?: Partial<FillConfig>): FillConfig {
  return {
    ...DEFAULT_FILL_CONFIG,
    ...(overrides || {}),
  };
}

export function normalizeFillConfig(cfg?: Partial<FillConfig> | null): FillConfig {
  const src = cfg || {};
  const mode =
    src.mode === 'none' ||
    src.mode === 'solid' ||
    src.mode === 'gradient' ||
    src.mode === 'hatch'
      ? src.mode
      : DEFAULT_FILL_CONFIG.mode;
  const opacity =
    typeof src.opacity === 'number' && Number.isFinite(src.opacity)
      ? Math.max(0.05, Math.min(1, src.opacity))
      : DEFAULT_FILL_CONFIG.opacity;
  const gradientKind = src.gradientKind === 'radial' ? 'radial' : 'linear';
  const gradientAngle =
    typeof src.gradientAngle === 'number' && Number.isFinite(src.gradientAngle)
      ? ((src.gradientAngle % 360) + 360) % 360
      : DEFAULT_FILL_CONFIG.gradientAngle;
  const hatchPattern =
    src.hatchPattern === 'lines' ||
    src.hatchPattern === 'crosshatch' ||
    src.hatchPattern === 'horizontal' ||
    src.hatchPattern === 'vertical' ||
    src.hatchPattern === 'dots' ||
    src.hatchPattern === 'structural'
      ? src.hatchPattern
      : DEFAULT_FILL_CONFIG.hatchPattern;
  const hatchAngle =
    typeof src.hatchAngle === 'number' && Number.isFinite(src.hatchAngle)
      ? Math.max(-180, Math.min(180, src.hatchAngle))
      : DEFAULT_FILL_CONFIG.hatchAngle;
  const hatchSpacing =
    typeof src.hatchSpacing === 'number' && Number.isFinite(src.hatchSpacing)
      ? Math.max(4, Math.min(80, src.hatchSpacing))
      : DEFAULT_FILL_CONFIG.hatchSpacing;
  const hatchStrokeWidth =
    typeof src.hatchStrokeWidth === 'number' && Number.isFinite(src.hatchStrokeWidth)
      ? Math.max(0.5, Math.min(8, src.hatchStrokeWidth))
      : DEFAULT_FILL_CONFIG.hatchStrokeWidth;

  return {
    mode,
    color: typeof src.color === 'string' && src.color ? src.color : DEFAULT_FILL_CONFIG.color,
    secondaryColor:
      typeof src.secondaryColor === 'string' && src.secondaryColor
        ? src.secondaryColor
        : DEFAULT_FILL_CONFIG.secondaryColor,
    secondaryTransparent: Boolean(src.secondaryTransparent),
    useLayerColor: Boolean(src.useLayerColor),
    opacity,
    gradientKind,
    gradientAngle,
    hatchPattern,
    hatchAngle,
    hatchSpacing,
    hatchStrokeWidth,
  };
}

export function isClosedPolylinePoints(
  points?: Point2D[],
  startCap: LineEndpointCap = 'none',
  endCap: LineEndpointCap = 'none'
): boolean {
  if (!points || points.length < 4) return false;
  if (startCap !== 'none' || endCap !== 'none') return false;
  const first = points[0];
  const last = points[points.length - 1];
  return Math.hypot(last.x - first.x, last.y - first.y) < 1e-2;
}

const ALWAYS_OPEN_SHAPE_KINDS = new Set<ShapeKind>(['arc', 'curve']);

export function isFillableShapeKind(
  kind: ShapeKind,
  customPoints?: Point2D[],
  startCap?: LineEndpointCap,
  endCap?: LineEndpointCap
): boolean {
  if (ALWAYS_OPEN_SHAPE_KINDS.has(kind)) return false;
  if (kind === 'polyline') {
    return isClosedPolylinePoints(customPoints, startCap ?? 'none', endCap ?? 'none');
  }
  return true;
}

export function isFillableShapeObject(shape: ShapeObject): boolean {
  return isFillableShapeKind(shape.shapeKind, shape.customPoints, shape.startCap, shape.endCap);
}

export function resolveShapeLayerColor(
  layerId: string,
  layers?: Layer[],
  fallbackInk = '#1e293b'
): string {
  const layer = layers?.find((l) => l.id === layerId);
  if (layer?.color && layer.color !== 'transparent' && layer.color !== 'none') {
    return layer.color;
  }
  return fallbackInk;
}

export function resolveEffectiveShapeFillConfig(
  shape: Pick<ShapeObject, 'fillColor' | 'fillConfig' | 'strokeColor'>
): FillConfig {
  if (shape.fillConfig) {
    return normalizeFillConfig(shape.fillConfig);
  }
  if (shape.fillColor && shape.fillColor !== 'transparent' && shape.fillColor !== 'none') {
    return normalizeFillConfig({
      mode: 'solid',
      color: shape.fillColor,
      opacity: 1,
      useLayerColor: false,
    });
  }
  return normalizeFillConfig({
    mode: 'none',
    color:
      shape.strokeColor && shape.strokeColor !== 'transparent'
        ? shape.strokeColor
        : DEFAULT_FILL_CONFIG.color,
    opacity: 0.3,
  });
}

export function isShapeFilled(shape: ShapeObject): boolean {
  if (!isFillableShapeObject(shape)) return false;
  if (shape.fillConfig) {
    return shape.fillConfig.mode !== 'none';
  }
  return Boolean(
    shape.fillColor && shape.fillColor !== 'transparent' && shape.fillColor !== 'none'
  );
}

export function buildPolygonWithHolesSvgPath(
  outer: Point2D[],
  holes?: Point2D[][]
): string {
  const ringToPath = (ring: Point2D[]) => {
    if (ring.length < 3) return '';
    return (
      ring
        .map(
          (p, i) =>
            `${i === 0 ? 'M' : 'L'} ${Number(p.x.toFixed(4))} ${Number(p.y.toFixed(4))}`
        )
        .join(' ') + ' Z'
    );
  };
  const parts: string[] = [];
  const outerStr = ringToPath(outer);
  if (outerStr) parts.push(outerStr);
  if (holes && holes.length > 0) {
    for (const h of holes) {
      const hs = ringToPath(h);
      if (hs) parts.push(hs);
    }
  }
  return parts.join(' ');
}
