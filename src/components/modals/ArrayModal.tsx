import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Grid,
  GripHorizontal,
  Minus,
  MousePointer,
  Orbit,
  Route,
  Ungroup,
  X,
} from 'lucide-react';
import type {
  CadDraftingConfig,
  PathArrayBasePointMode,
  PathArraySessionOptions,
} from '../../types/cad';
import type { CanvasObject, GroupRecord, Point2D } from '../../types/whiteboard';
import {
  cadDistToWorldDist,
  cadToWorld,
  formatCadNumber,
  getUnitShortLabel,
  worldDistToCadDist,
  worldToCad,
} from '../../utils/cad/cadCoords';
import { extractWorldPathPoints } from '../../utils/cad/cadArrays';

export type ArrayModalKind = 'rect' | 'polar' | 'path';

export interface ArrayModalSubmitPayload {
  kind: ArrayModalKind;
  rows: number;
  cols: number;
  dxWorld: number;
  dyWorld: number;
  centerWorld: Point2D;
  polarCount: number;
  totalAngleDeg: number;
  rotateItems: boolean;
  pathId: string;
  pathMode: 'count' | 'spacing';
  pathCount: number;
  pathSpacingWorld: number;
  alignToPath: boolean;
  pathBasePointMode: PathArrayBasePointMode;
  pathBasePointWorld: Point2D | null;
  includeOriginalAtStart: boolean;
}

interface ArrayModalProps {
  open: boolean;
  kind: ArrayModalKind;
  selectedCount: number;
  selectionCenterWorld: Point2D;
  cadConfig: CadDraftingConfig;
  candidatePaths: CanvasObject[];
  editingGroup?: GroupRecord | null;
  pickedCenterWorld?: Point2D | null;
  pickedPathId?: string | null;
  pickedPathBasePointWorld?: Point2D | null;
  initialPathDraft?: Partial<PathArraySessionOptions> | null;
  onChangeKind: (kind: ArrayModalKind) => void;
  onRequestPickPolarCenter: () => void;
  onRequestPickPathObject: () => void;
  onRequestDrawPathLine?: () => void;
  onRequestPickPathBasePoint: () => void;
  onRequestSelectObjects?: () => void;
  onPathDraftChange?: (draft: PathArraySessionOptions) => void;
  onLiveUpdateMatrix?: (groupId: string, payload: ArrayModalSubmitPayload) => void;
  onUngroupMatrix?: (groupId: string) => void;
  onClose: () => void;
  onSubmit: (payload: ArrayModalSubmitPayload) => void;
}

export const ArrayModal: React.FC<ArrayModalProps> = ({
  open,
  kind,
  selectedCount,
  selectionCenterWorld,
  cadConfig,
  candidatePaths,
  editingGroup = null,
  pickedCenterWorld,
  pickedPathId,
  pickedPathBasePointWorld,
  initialPathDraft,
  onChangeKind,
  onRequestPickPolarCenter,
  onRequestPickPathObject,
  onRequestDrawPathLine,
  onRequestPickPathBasePoint,
  onRequestSelectObjects,
  onPathDraftChange,
  onLiveUpdateMatrix,
  onUngroupMatrix,
  onClose,
  onSubmit,
}) => {
  const unit = getUnitShortLabel(cadConfig.unit);
  const dec = Math.min(2, cadConfig.decimals);

  // Estado para Matriz Rectangular (MR)
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(4);
  const [dxCad, setDxCad] = useState(() =>
    Number(formatCadNumber(worldDistToCadDist(120, cadConfig), dec))
  );
  const [dyCad, setDyCad] = useState(() =>
    Number(formatCadNumber(worldDistToCadDist(100, cadConfig), dec))
  );

  // Estado para Matriz Polar (MP)
  const initialCenterCad = worldToCad(selectionCenterWorld, cadConfig);
  const [centerXCad, setCenterXCad] = useState(() =>
    Number(formatCadNumber(initialCenterCad.x, dec))
  );
  const [centerYCad, setCenterYCad] = useState(() =>
    Number(formatCadNumber(initialCenterCad.y, dec))
  );
  const [polarCount, setPolarCount] = useState(6);
  const [totalAngleDeg, setTotalAngleDeg] = useState(360);
  const [rotateItems, setRotateItems] = useState(true);

  // Estado para Matriz por Camino (MC)
  const [pathId, setPathId] = useState<string>(() => initialPathDraft?.pathObjectId ?? '');
  const [pathBasePointMode, setPathBasePointMode] = useState<PathArrayBasePointMode>(
    () => initialPathDraft?.basePointMode ?? 'closest'
  );
  const initialCustomBaseCad = worldToCad(
    initialPathDraft?.customBasePointWorld ?? selectionCenterWorld,
    cadConfig
  );
  const [customBaseXCad, setCustomBaseXCad] = useState<number>(() =>
    Number(formatCadNumber(initialCustomBaseCad.x, dec))
  );
  const [customBaseYCad, setCustomBaseYCad] = useState<number>(() =>
    Number(formatCadNumber(initialCustomBaseCad.y, dec))
  );
  const [pathMode, setPathMode] = useState<'count' | 'spacing'>(
    () => initialPathDraft?.mode ?? 'count'
  );
  const [pathCount, setPathCount] = useState(() => initialPathDraft?.count ?? 6);
  const [pathSpacingCad, setPathSpacingCad] = useState(() =>
    Number(
      formatCadNumber(
        worldDistToCadDist(initialPathDraft?.spacingWorld ?? 80, cadConfig),
        dec
      )
    )
  );
  const [alignToPath, setAlignToPath] = useState(() => initialPathDraft?.alignToPath ?? true);
  const [includeOriginalAtStart, setIncludeOriginalAtStart] = useState(
    () => initialPathDraft?.includeOriginalAtStart ?? false
  );

  const loadedGroupIdRef = useRef<string | null>(null);
  const skipNextLiveEmitRef = useRef(false);
  const prevSelectedCountRef = useRef<number>(selectedCount);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingWindow, setIsDraggingWindow] = useState(false);
  const dragOffsetRef = useRef<{ dx: number; dy: number; width: number; height: number } | null>(
    null
  );

  const clampModalPos = useCallback((x: number, y: number, w = 448) => {
    const safeW = Math.min(w, Math.max(240, window.innerWidth - 16));
    const maxX = Math.max(8, window.innerWidth - safeW - 8);
    const maxY = Math.max(8, window.innerHeight - 64);
    return {
      x: Math.max(8, Math.min(maxX, x)),
      y: Math.max(8, Math.min(maxY, y)),
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setDragPos(null);
      setIsDraggingWindow(false);
      dragOffsetRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!isDraggingWindow) return;
    const onPointerMove = (ev: PointerEvent) => {
      const info = dragOffsetRef.current;
      if (!info) return;
      setDragPos(clampModalPos(ev.clientX - info.dx, ev.clientY - info.dy, info.width));
    };
    const onPointerUp = () => {
      setIsDraggingWindow(false);
      dragOffsetRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [isDraggingWindow, clampModalPos]);

  useEffect(() => {
    if (!dragPos) return;
    const onResize = () => {
      const w = formRef.current?.getBoundingClientRect().width ?? 448;
      setDragPos((prev) => (prev ? clampModalPos(prev.x, prev.y, w) : null));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [dragPos, clampModalPos]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, select, textarea')) return;
    const rect = formRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    dragOffsetRef.current = {
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
    setDragPos((prev) => prev ?? clampModalPos(rect.left, rect.top, rect.width));
    setIsDraggingWindow(true);
  };

  const buildPayload = useCallback((): ArrayModalSubmitPayload => {
    const dxWorld = cadDistToWorldDist(dxCad, cadConfig);
    const dyWorld = cadConfig.yAxisUp
      ? -cadDistToWorldDist(dyCad, cadConfig)
      : cadDistToWorldDist(dyCad, cadConfig);
    const centerWorld = cadToWorld({ x: centerXCad, y: centerYCad }, cadConfig);
    const pathSpacingWorld = cadDistToWorldDist(Math.max(1, pathSpacingCad || 1), cadConfig);
    const pathBasePointWorld =
      pathBasePointMode === 'custom'
        ? cadToWorld({ x: customBaseXCad, y: customBaseYCad }, cadConfig)
        : null;

    return {
      kind,
      rows,
      cols,
      dxWorld,
      dyWorld,
      centerWorld,
      polarCount,
      totalAngleDeg,
      rotateItems,
      pathId,
      pathMode,
      pathCount,
      pathSpacingWorld,
      alignToPath,
      pathBasePointMode,
      pathBasePointWorld,
      includeOriginalAtStart,
    };
  }, [
    alignToPath,
    cadConfig,
    centerXCad,
    centerYCad,
    cols,
    customBaseXCad,
    customBaseYCad,
    dxCad,
    dyCad,
    includeOriginalAtStart,
    kind,
    pathBasePointMode,
    pathCount,
    pathId,
    pathMode,
    pathSpacingCad,
    polarCount,
    rotateItems,
    rows,
    totalAngleDeg,
  ]);

  const onPathDraftChangeRef = useRef(onPathDraftChange);
  onPathDraftChangeRef.current = onPathDraftChange;
  const onLiveUpdateMatrixRef = useRef(onLiveUpdateMatrix);
  onLiveUpdateMatrixRef.current = onLiveUpdateMatrix;
  const lastLivePayloadKeyRef = useRef<string>('');
  const editingGroupId = editingGroup?.id ?? null;

  // Carga los parámetros de la matriz paramétrica existente al abrir en modo edición
  useEffect(() => {
    if (!open) {
      loadedGroupIdRef.current = null;
      lastLivePayloadKeyRef.current = '';
      return;
    }
    const matrix = editingGroup?.matrix;
    if (!editingGroup || !matrix) {
      loadedGroupIdRef.current = null;
      lastLivePayloadKeyRef.current = '';
      return;
    }
    if (loadedGroupIdRef.current === editingGroup.id) return;
    loadedGroupIdRef.current = editingGroup.id;
    skipNextLiveEmitRef.current = true;

    if (matrix.rect) {
      setRows(matrix.rect.rows);
      setCols(matrix.rect.cols);
      setDxCad(Number(formatCadNumber(worldDistToCadDist(matrix.rect.dxWorld, cadConfig), dec)));
      const dySigned = cadConfig.yAxisUp ? -matrix.rect.dyWorld : matrix.rect.dyWorld;
      setDyCad(Number(formatCadNumber(worldDistToCadDist(dySigned, cadConfig), dec)));
    }
    if (matrix.polar) {
      const c = worldToCad(matrix.polar.centerWorld, cadConfig);
      setCenterXCad(Number(c.x.toFixed(dec)));
      setCenterYCad(Number(c.y.toFixed(dec)));
      setPolarCount(matrix.polar.count);
      setTotalAngleDeg(matrix.polar.totalAngleDeg);
      setRotateItems(matrix.polar.rotateItems);
    } else {
      const c = worldToCad(selectionCenterWorld, cadConfig);
      setCenterXCad(Number(c.x.toFixed(dec)));
      setCenterYCad(Number(c.y.toFixed(dec)));
    }
    if (matrix.path) {
      setPathId(matrix.path.pathObjectId);
      setPathBasePointMode(matrix.path.basePointMode);
      if (matrix.path.customBasePointWorld) {
        const bc = worldToCad(matrix.path.customBasePointWorld, cadConfig);
        setCustomBaseXCad(Number(bc.x.toFixed(dec)));
        setCustomBaseYCad(Number(bc.y.toFixed(dec)));
      }
      setPathMode(matrix.path.mode);
      setPathCount(matrix.path.count);
      setPathSpacingCad(
        Number(formatCadNumber(worldDistToCadDist(matrix.path.spacingWorld, cadConfig), dec))
      );
      setAlignToPath(matrix.path.alignToPath);
      setIncludeOriginalAtStart(matrix.path.includeOriginalAtStart);
    }
  }, [open, editingGroup, cadConfig, dec, selectionCenterWorld]);

  // Al seleccionar elementos después de abrir la ventana vacía, actualiza centro polar y punto base por defecto
  useEffect(() => {
    if (!open) {
      prevSelectedCountRef.current = 0;
      return;
    }
    const prevCount = prevSelectedCountRef.current;
    prevSelectedCountRef.current = selectedCount;
    if (!editingGroup && prevCount === 0 && selectedCount > 0) {
      if (!pickedCenterWorld) {
        const c = worldToCad(selectionCenterWorld, cadConfig);
        setCenterXCad(Number(c.x.toFixed(dec)));
        setCenterYCad(Number(c.y.toFixed(dec)));
      }
      if (!pickedPathBasePointWorld && pathBasePointMode !== 'custom') {
        const bc = worldToCad(selectionCenterWorld, cadConfig);
        setCustomBaseXCad(Number(bc.x.toFixed(dec)));
        setCustomBaseYCad(Number(bc.y.toFixed(dec)));
      }
    }
  }, [
    open,
    editingGroup,
    selectedCount,
    selectionCenterWorld,
    cadConfig,
    dec,
    pickedCenterWorld,
    pickedPathBasePointWorld,
    pathBasePointMode,
  ]);

  useEffect(() => {
    if (!open) return;
    if (pickedCenterWorld) {
      const c = worldToCad(pickedCenterWorld, cadConfig);
      setCenterXCad(Number(c.x.toFixed(dec)));
      setCenterYCad(Number(c.y.toFixed(dec)));
    }
  }, [pickedCenterWorld, cadConfig, dec, open]);

  useEffect(() => {
    if (!open) return;
    if (pickedPathBasePointWorld) {
      const c = worldToCad(pickedPathBasePointWorld, cadConfig);
      setCustomBaseXCad(Number(c.x.toFixed(dec)));
      setCustomBaseYCad(Number(c.y.toFixed(dec)));
      setPathBasePointMode('custom');
    }
  }, [pickedPathBasePointWorld, cadConfig, dec, open]);

  useEffect(() => {
    if (!open) return;
    if (pickedPathId) {
      setPathId(pickedPathId);
    } else if (initialPathDraft?.pathObjectId) {
      setPathId(initialPathDraft.pathObjectId);
    } else if (!pathId && candidatePaths.length > 0 && !editingGroup?.matrix?.path?.pathObjectId) {
      setPathId(candidatePaths[0].id);
    }
  }, [
    pickedPathId,
    initialPathDraft?.pathObjectId,
    candidatePaths,
    pathId,
    open,
    editingGroup?.matrix?.path?.pathObjectId,
  ]);

  // Sincroniza previsualización en vivo cuando el modal está en modo Camino (MC)
  useEffect(() => {
    if (!open || kind !== 'path' || !onPathDraftChangeRef.current) return;
    const customBaseWorld =
      pathBasePointMode === 'custom'
        ? cadToWorld({ x: customBaseXCad, y: customBaseYCad }, cadConfig)
        : null;
    const spacingWorld = cadDistToWorldDist(Math.max(1, pathSpacingCad || 1), cadConfig);
    onPathDraftChangeRef.current({
      basePointMode: pathBasePointMode,
      customBasePointWorld: customBaseWorld,
      pathObjectId: pathId || null,
      mode: pathMode,
      count: pathCount,
      spacingWorld,
      alignToPath,
      includeOriginalAtStart,
    });
  }, [
    open,
    kind,
    pathBasePointMode,
    customBaseXCad,
    customBaseYCad,
    pathId,
    pathMode,
    pathCount,
    pathSpacingCad,
    alignToPath,
    includeOriginalAtStart,
    cadConfig,
  ]);

  // Actualización paramétrica en tiempo real cuando se edita una matriz ya agrupada
  useEffect(() => {
    if (!open || !editingGroupId || !onLiveUpdateMatrixRef.current) return;
    if (loadedGroupIdRef.current !== editingGroupId) return;
    if (kind === 'path' && !pathId) return;
    const payload = buildPayload();
    if (
      !Number.isFinite(payload.dxWorld) ||
      !Number.isFinite(payload.dyWorld) ||
      !Number.isFinite(payload.centerWorld.x) ||
      !Number.isFinite(payload.centerWorld.y) ||
      !Number.isFinite(payload.totalAngleDeg)
    ) {
      return;
    }
    const payloadKey = `${editingGroupId}|${JSON.stringify(payload)}`;
    if (skipNextLiveEmitRef.current) {
      skipNextLiveEmitRef.current = false;
      lastLivePayloadKeyRef.current = payloadKey;
      return;
    }
    if (lastLivePayloadKeyRef.current === payloadKey) return;
    lastLivePayloadKeyRef.current = payloadKey;
    onLiveUpdateMatrixRef.current(editingGroupId, payload);
  }, [open, editingGroupId, kind, pathId, buildPayload]);

  if (!open) return null;

  const describePath = (obj: CanvasObject) => {
    const label =
      obj.type === 'line'
        ? 'Línea'
        : obj.type === 'stroke'
        ? 'Trazo libre'
        : obj.type === 'shape'
        ? `Figura (${obj.shapeKind})`
        : 'Elemento';
    const data = extractWorldPathPoints(obj);
    if (!data) return label;
    let total = 0;
    for (let i = 1; i < data.pts.length; i++) {
      total += Math.hypot(data.pts[i].x - data.pts[i - 1].x, data.pts[i].y - data.pts[i - 1].y);
    }
    return `${label} · ${formatCadNumber(worldDistToCadDist(total, cadConfig), 1)} ${unit}`;
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(buildPayload());
  };

  const tabCls = (active: boolean) =>
    `flex-1 py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 border transition-colors ${
      active
        ? 'theme-accent-soft border-current font-semibold'
        : 'theme-border hover:bg-black/5 dark:hover:bg-white/10'
    }`;

  const isEditingExisting = Boolean(editingGroup && editingGroup.matrix);

  return (
    <div className="fixed inset-0 z-50 flex p-4 bg-transparent items-start justify-end pointer-events-none pt-14">
      <form
        ref={formRef}
        onSubmit={handleApply}
        style={dragPos ? { position: 'fixed', left: dragPos.x, top: dragPos.y, margin: 0 } : undefined}
        className="pointer-events-auto w-[min(28rem,calc(100vw-16px))] theme-surface border theme-border rounded-xl shadow-2xl overflow-hidden text-xs max-h-[86vh] flex flex-col"
      >
        <div
          onPointerDown={handleHeaderPointerDown}
          title="Arrastra desde aquí para mover la ventana"
          className="px-4 py-3 border-b theme-border flex items-center justify-between shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <div className="min-w-0 pr-2 flex items-start gap-2">
            <GripHorizontal className="w-4 h-4 opacity-50 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">
                {isEditingExisting
                  ? `Propiedades de matriz (${editingGroup?.name || 'Matriz'})`
                  : 'Generar matriz de objetos'}
              </h2>
              <p className="text-[11px] opacity-75">
                {isEditingExisting
                  ? 'Agrupación paramétrica editable · los ajustes se aplican en tiempo real'
                  : selectedCount > 0
                  ? `${selectedCount} elemento(s) seleccionado(s) · agrupación paramétrica editable`
                  : 'Selecciona elementos directamente en la pizarra'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeKind('rect')}
              className={tabCls(kind === 'rect')}
            >
              <Grid className="w-3.5 h-3.5" />
              Rectangular (MR)
            </button>
            <button
              type="button"
              onClick={() => onChangeKind('polar')}
              className={tabCls(kind === 'polar')}
            >
              <Orbit className="w-3.5 h-3.5" />
              Polar (MP)
            </button>
            <button
              type="button"
              onClick={() => onChangeKind('path')}
              className={tabCls(kind === 'path')}
            >
              <Route className="w-3.5 h-3.5" />
              Camino (MC)
            </button>
          </div>

          {!isEditingExisting && (
            selectedCount === 0 ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
                <p className="text-[11px] leading-snug">
                  No hay elementos seleccionados. Haz clic o arrastra en la pizarra para seleccionar los objetos, o oculta temporalmente esta ventana para seleccionarlos.
                </p>
                {onRequestSelectObjects && (
                  <button
                    type="button"
                    onClick={onRequestSelectObjects}
                    className="w-full h-8 px-2.5 rounded-md border theme-border theme-surface-alt hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 font-medium"
                  >
                    <MousePointer className="w-3.5 h-3.5" />
                    Seleccionar elementos en la pizarra
                  </button>
                )}
              </div>
            ) : (
              onRequestSelectObjects && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border theme-border theme-surface-alt/60">
                  <span className="text-[11px] opacity-80">
                    {selectedCount} elemento(s) listo(s) para la matriz
                  </span>
                  <button
                    type="button"
                    onClick={onRequestSelectObjects}
                    className="h-6 px-2 rounded border theme-border hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1 text-[11px] font-medium shrink-0"
                  >
                    <MousePointer className="w-3 h-3" />
                    Cambiar selección
                  </button>
                </div>
              )
            )
          )}

          {kind === 'rect' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="opacity-75 block">Filas</span>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={rows}
                    onChange={(e) => setRows(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
                <label className="space-y-1">
                  <span className="opacity-75 block">Columnas</span>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={cols}
                    onChange={(e) => setCols(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="opacity-75 block">Espaciado X ({unit})</span>
                  <input
                    type="number"
                    step="any"
                    value={dxCad}
                    onChange={(e) => setDxCad(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
                <label className="space-y-1">
                  <span className="opacity-75 block">Espaciado Y ({unit})</span>
                  <input
                    type="number"
                    step="any"
                    value={dyCad}
                    onChange={(e) => setDyCad(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
              </div>
              <p className="text-[11px] opacity-75">
                {rows * cols} elemento(s) en la matriz ({Math.max(0, rows * cols - 1)} copia(s) paramétricas editables).
              </p>
            </div>
          )}

          {kind === 'polar' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="opacity-75 block">Centro X ({unit})</span>
                  <input
                    type="number"
                    step="any"
                    value={centerXCad}
                    onChange={(e) => setCenterXCad(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
                <label className="space-y-1">
                  <span className="opacity-75 block">Centro Y ({unit})</span>
                  <input
                    type="number"
                    step="any"
                    value={centerYCad}
                    onChange={(e) => setCenterYCad(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={onRequestPickPolarCenter}
                className="w-full h-8 px-2.5 rounded border theme-border theme-surface-alt hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 font-medium"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Elegir centro de rotación en la pizarra
              </button>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="opacity-75 block">Cantidad total de elementos</span>
                  <input
                    type="number"
                    min={2}
                    max={120}
                    value={polarCount}
                    onChange={(e) =>
                      setPolarCount(Math.max(2, Math.min(120, Number(e.target.value) || 2)))
                    }
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
                <label className="space-y-1">
                  <span className="opacity-75 block">Ángulo total (°)</span>
                  <input
                    type="number"
                    min={-360}
                    max={360}
                    step="any"
                    value={totalAngleDeg}
                    onChange={(e) => setTotalAngleDeg(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
              </div>
              <label className="flex items-center justify-between py-1 cursor-pointer">
                <span>Rotar orientación de objetos alrededor del centro</span>
                <input
                  type="checkbox"
                  checked={rotateItems}
                  onChange={(e) => setRotateItems(e.target.checked)}
                />
              </label>
            </div>
          )}

          {kind === 'path' && (
            <div className="space-y-3">
              {/* 1. Punto base */}
              <div className="space-y-1.5">
                <span className="opacity-75 block">Punto base que se coloca sobre el camino</span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPathBasePointMode('closest')}
                    className={tabCls(pathBasePointMode === 'closest')}
                  >
                    Extremo (auto)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPathBasePointMode('center')}
                    className={tabCls(pathBasePointMode === 'center')}
                  >
                    Centro
                  </button>
                  <button
                    type="button"
                    onClick={() => setPathBasePointMode('custom')}
                    className={tabCls(pathBasePointMode === 'custom')}
                  >
                    Personalizado
                  </button>
                </div>

                {pathBasePointMode === 'custom' && (
                  <div className="space-y-1.5 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <span className="opacity-70 text-[10.5px] block">Base X ({unit})</span>
                        <input
                          type="number"
                          step="any"
                          value={customBaseXCad}
                          onChange={(e) => setCustomBaseXCad(Number(e.target.value))}
                          className="w-full h-7 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="opacity-70 text-[10.5px] block">Base Y ({unit})</span>
                        <input
                          type="number"
                          step="any"
                          value={customBaseYCad}
                          onChange={(e) => setCustomBaseYCad(Number(e.target.value))}
                          className="w-full h-7 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={onRequestPickPathBasePoint}
                      className="w-full h-7 px-2.5 rounded border theme-border theme-surface-alt hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 font-medium"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      Marcar punto base en la pizarra (RG)
                    </button>
                  </div>
                )}
              </div>

              {/* 2. Camino */}
              <div className="space-y-1.5">
                <span className="opacity-75 block">Trayectoria / Línea de seguimiento</span>
                <select
                  value={pathId}
                  onChange={(e) => setPathId(e.target.value)}
                  className="w-full h-8 px-2 rounded border theme-border theme-surface-alt"
                >
                  {candidatePaths.length === 0 ? (
                    <option value="">No hay líneas, polilíneas, arcos ni círculos</option>
                  ) : (
                    candidatePaths.map((p) => (
                      <option key={p.id} value={p.id}>
                        {describePath(p)}
                      </option>
                    ))
                  )}
                </select>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onRequestPickPathObject}
                    title="Seleccionar una línea, polilínea, arco, círculo o trazo existente"
                    className="h-8 px-2.5 rounded border theme-border theme-surface-alt hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 font-medium"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    Elegir línea/camino
                  </button>
                  {onRequestDrawPathLine && (
                    <button
                      type="button"
                      onClick={onRequestDrawPathLine}
                      title="Trazar una línea de seguimiento en cualquier ángulo directamente en la pizarra"
                      className="h-8 px-2.5 rounded border theme-border theme-surface-alt hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 font-medium"
                    >
                      <Minus className="w-3.5 h-3.5 -rotate-45" />
                      Trazar línea
                    </button>
                  )}
                </div>
              </div>

              {/* 3. Distribución */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPathMode('count')}
                  className={tabCls(pathMode === 'count')}
                >
                  Por cantidad (Dividir)
                </button>
                <button
                  type="button"
                  onClick={() => setPathMode('spacing')}
                  className={tabCls(pathMode === 'spacing')}
                >
                  Por distancia (Medir)
                </button>
              </div>

              {pathMode === 'count' ? (
                <label className="space-y-1 block">
                  <span className="opacity-75 block">Cantidad de elementos sobre el camino</span>
                  <input
                    type="number"
                    min={2}
                    max={80}
                    value={pathCount}
                    onChange={(e) =>
                      setPathCount(Math.max(2, Math.min(80, Number(e.target.value) || 2)))
                    }
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
              ) : (
                <label className="space-y-1 block">
                  <span className="opacity-75 block">Separación a lo largo del camino ({unit})</span>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={pathSpacingCad}
                    onChange={(e) => setPathSpacingCad(Number(e.target.value))}
                    className="w-full h-8 px-2 rounded border theme-border theme-surface-alt font-mono-tabular"
                  />
                </label>
              )}

              {/* 4. Orientación */}
              <div className="space-y-1">
                <span className="opacity-75 block">Alinear orientación al ángulo del camino</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAlignToPath(false)}
                    className={tabCls(!alignToPath)}
                  >
                    No (mantener ángulo)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlignToPath(true)}
                    className={tabCls(alignToPath)}
                  >
                    Sí (seguir ángulo)
                  </button>
                </div>
              </div>

              {/* 5. Incluir original en el inicio */}
              <div className="space-y-1">
                <span className="opacity-75 block">Incluir original en el inicio</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIncludeOriginalAtStart(false)}
                    className={tabCls(!includeOriginalAtStart)}
                  >
                    No (colocar copia inicial)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeOriginalAtStart(true)}
                    className={tabCls(includeOriginalAtStart)}
                  >
                    Sí (evitar duplicado)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t theme-border flex items-center justify-between gap-2 shrink-0">
          {isEditingExisting && editingGroup && onUngroupMatrix ? (
            <button
              type="button"
              onClick={() => onUngroupMatrix(editingGroup.id)}
              className="h-8 px-3 rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 flex items-center gap-1.5 font-medium"
              title="Convertir los elementos de la matriz en objetos independientes"
            >
              <Ungroup className="w-3.5 h-3.5" />
              Desagrupar
            </button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            {!isEditingExisting && (
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-lg border theme-border theme-surface-alt hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancelar
              </button>
            )}
            <button
              type="submit"
              disabled={(!isEditingExisting && selectedCount === 0) || (kind === 'path' && !pathId)}
              className="h-8 px-4 rounded-lg theme-accent-btn font-medium disabled:opacity-45"
            >
              {isEditingExisting ? 'Listo' : 'Generar matriz'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
