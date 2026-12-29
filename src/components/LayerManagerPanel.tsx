import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Folder,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Layers,
  Lock,
  Maximize2,
  MousePointerClick,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  Board,
  CanvasObject,
  Layer,
  LayerGroup,
  StrokeStyle,
} from '../types/whiteboard';
import {
  LAYER_USER_COLOR_PRESETS,
  buildEffectiveLayerMap,
  hasLayerCustomColor,
  isDuplicateLayerGroupName,
  isDuplicateLayerName,
  normalizeLayerName,
  resolveLayerDisplayColor,
  resolveLayerOpacity,
  resolveLayerStrokeStyle,
  resolveLayerStrokeWidth,
} from '../utils/layerUtils';

export type LayerFilterMode = 'all' | 'visible' | 'hidden' | 'locked';

export interface LayerManagerPanelProps {
  layers: Layer[];
  layerGroups?: LayerGroup[];
  activeLayerId: string;
  isolatedLayerState?: Board['isolatedLayerState'];
  objects: CanvasObject[];
  selectedObjectIds: string[];
  defaultInk: string;
  variant: 'sidebar' | 'modal';
  onOpenModal?: () => void;
  onLayerSelect: (layerId: string) => void;
  onLayerAdd: (groupId?: string) => void;
  onLayerUpdate: (layerId: string, patch: Partial<Layer>) => void;
  onLayerDelete: (layerId: string) => void;
  onDuplicateLayer: (layerId: string, includeObjects: boolean) => void;
  onReorderLayer: (layerId: string, direction: 'up' | 'down' | 'top' | 'bottom') => void;
  onMoveLayerToIndex?: (layerId: string, targetIndex: number) => void;
  onBatchLayerUpdate: (layerIds: string[], patch: Partial<Layer>) => void;
  onBatchLayerDelete: (layerIds: string[]) => void;
  onBatchDuplicateLayers: (layerIds: string[], includeObjects: boolean) => void;
  onIsolateLayer: (layerId: string) => void;
  onRestoreIsolation: () => void;
  onShowAllLayers: () => void;
  onSetAllLayersLocked: (locked: boolean) => void;
  onSelectLayerObjects: (layerId: string) => void;
  onAssignObjectsToLayer: (layerId: string) => void;
  onGroupCreate: (name?: string, layerIds?: string[]) => void;
  onGroupUpdate: (groupId: string, patch: Partial<LayerGroup>) => void;
  onGroupDelete: (groupId: string) => void;
  onMoveLayersToGroup: (layerIds: string[], groupId: string | undefined) => void;
}

const STROKE_STYLE_LABELS: Record<StrokeStyle, string> = {
  solid: 'Sólida',
  dashed: 'Discontinua',
  dotted: 'Punteada',
};

const WIDTH_PRESETS = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6];
const OPACITY_PRESETS = [1, 0.8, 0.6, 0.4, 0.2];

function formatWidthDisplay(w: number): string {
  return w.toFixed(2).replace('.', ',');
}

const StrokePreviewSvg: React.FC<{ style: StrokeStyle; width?: number }> = ({
  style,
  width = 28,
}) => {
  const dash = style === 'dashed' ? '5 3' : style === 'dotted' ? '1.5 2.5' : undefined;
  return (
    <svg width={width} height="10" viewBox={`0 0 ${width} 10`} className="shrink-0">
      <line
        x1="1"
        y1="5"
        x2={width - 1}
        y2="5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap={style === 'dotted' ? 'round' : 'butt'}
        strokeDasharray={dash}
      />
    </svg>
  );
};

export const LayerManagerPanel: React.FC<LayerManagerPanelProps> = ({
  layers,
  layerGroups = [],
  activeLayerId,
  isolatedLayerState,
  objects,
  selectedObjectIds,
  defaultInk,
  variant,
  onOpenModal,
  onLayerSelect,
  onLayerAdd,
  onLayerUpdate,
  onLayerDelete,
  onDuplicateLayer,
  onReorderLayer,
  onMoveLayerToIndex,
  onBatchLayerUpdate,
  onBatchLayerDelete,
  onBatchDuplicateLayers,
  onIsolateLayer,
  onRestoreIsolation,
  onShowAllLayers,
  onSetAllLayersLocked,
  onSelectLayerObjects,
  onAssignObjectsToLayer,
  onGroupCreate,
  onGroupUpdate,
  onGroupDelete,
  onMoveLayersToGroup,
}) => {
  const isModal = variant === 'modal';
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<LayerFilterMode>('all');
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [anchorLayerId, setAnchorLayerId] = useState<string | null>(null);
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [layerNameDraft, setLayerNameDraft] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [creatingGroupOpen, setCreatingGroupOpen] = useState(false);
  const [newGroupDraft, setNewGroupDraft] = useState('');
  const [dupMenuOpen, setDupMenuOpen] = useState(false);

  // Popovers con portal para evitar recorte por overflow
  const [colorPopover, setColorPopover] = useState<{
    layerId: string;
    x: number;
    y: number;
  } | null>(null);
  const [linePopover, setLinePopover] = useState<{
    layerId: string;
    x: number;
    y: number;
  } | null>(null);
  const [widthPopover, setWidthPopover] = useState<{
    layerId: string;
    x: number;
    y: number;
    draft: string;
  } | null>(null);
  const [opacityPopover, setOpacityPopover] = useState<{
    layerId: string;
    x: number;
    y: number;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    kind: 'layer' | 'group';
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const [contextGroupSubmenuOpen, setContextGroupSubmenuOpen] = useState(false);

  const [draggingLayerId, setDraggingLayerId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);

  // Sincroniza selección cuando se eliminan capas
  useEffect(() => {
    const valid = new Set(layers.map((l) => l.id));
    setSelectedLayerIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [layers]);

  // Cierra popovers flotantes al hacer clic fuera o presionar Escape
  useEffect(() => {
    const closeAll = () => {
      setColorPopover(null);
      setLinePopover(null);
      setWidthPopover(null);
      setOpacityPopover(null);
      setContextMenu(null);
      setContextGroupSubmenuOpen(false);
      setDupMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAll();
        setEditingLayerId(null);
        setEditingGroupId(null);
        setValidationError(null);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-layer-popover="true"]')) return;
      closeAll();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  const { layerMap, groupMap } = useMemo(
    () => buildEffectiveLayerMap({ layers, layerGroups }),
    [layers, layerGroups]
  );

  const objectCountsByLayer = useMemo(() => {
    const counts = new Map<string, number>();
    for (const obj of objects) {
      counts.set(obj.layerId, (counts.get(obj.layerId) ?? 0) + 1);
    }
    return counts;
  }, [objects]);

  const orderedTopToBottom = useMemo(() => [...layers].reverse(), [layers]);

  const filteredLayerSet = useMemo(() => {
    const q = normalizeLayerName(searchQuery).toLowerCase();
    const set = new Set<string>();
    for (const layer of layers) {
      const info = layerMap.get(layer.id);
      const effVis = info ? info.effectiveVisible : layer.visible !== false;
      const effLocked = info ? info.effectiveLocked : Boolean(layer.locked);
      if (filterMode === 'visible' && !effVis) continue;
      if (filterMode === 'hidden' && effVis) continue;
      if (filterMode === 'locked' && !effLocked) continue;
      if (q) {
        const groupName = info?.group?.name.toLowerCase() ?? '';
        if (!layer.name.toLowerCase().includes(q) && !groupName.includes(q)) {
          continue;
        }
      }
      set.add(layer.id);
    }
    return set;
  }, [layers, layerMap, searchQuery, filterMode]);

  // Construcción visual del árbol (grupos + capas ordenadas arriba -> abajo)
  type TreeItem =
    | { kind: 'group'; group: LayerGroup; memberLayers: Layer[] }
    | { kind: 'layer'; layer: Layer; grouped: boolean };

  const treeItems = useMemo<TreeItem[]>(() => {
    const items: TreeItem[] = [];
    const seenGroups = new Set<string>();
    const groupMembersMap = new Map<string, Layer[]>();

    for (const g of layerGroups) {
      groupMembersMap.set(g.id, []);
    }
    for (const l of orderedTopToBottom) {
      if (l.groupId && groupMap.has(l.groupId) && filteredLayerSet.has(l.id)) {
        const list = groupMembersMap.get(l.groupId);
        if (list) list.push(l);
      }
    }

    // Grupos vacíos visibles primero (cuando no hay filtro restrictivo o coinciden con búsqueda)
    const q = normalizeLayerName(searchQuery).toLowerCase();
    for (const g of layerGroups) {
      const allMembersInGroup = orderedTopToBottom.filter((l) => l.groupId === g.id);
      if (allMembersInGroup.length === 0) {
        const matchesFilter =
          (filterMode === 'all' ||
            (filterMode === 'visible' && g.visible !== false) ||
            (filterMode === 'hidden' && g.visible === false) ||
            (filterMode === 'locked' && g.locked)) &&
          (!q || g.name.toLowerCase().includes(q));
        if (matchesFilter) {
          seenGroups.add(g.id);
          items.push({ kind: 'group', group: g, memberLayers: [] });
        }
      }
    }

    for (const layer of orderedTopToBottom) {
      if (!filteredLayerSet.has(layer.id)) continue;
      if (layer.groupId && groupMap.has(layer.groupId)) {
        const grp = groupMap.get(layer.groupId)!;
        if (!seenGroups.has(grp.id)) {
          seenGroups.add(grp.id);
          const members = groupMembersMap.get(grp.id) ?? [];
          items.push({ kind: 'group', group: grp, memberLayers: members });
          if (!grp.collapsed) {
            for (const m of members) {
              items.push({ kind: 'layer', layer: m, grouped: true });
            }
          }
        }
      } else {
        items.push({ kind: 'layer', layer, grouped: false });
      }
    }
    return items;
  }, [orderedTopToBottom, layerGroups, groupMap, filteredLayerSet, searchQuery, filterMode]);

  const visibleLayerOrderIds = useMemo(
    () =>
      treeItems
        .filter((it): it is { kind: 'layer'; layer: Layer; grouped: boolean } => it.kind === 'layer')
        .map((it) => it.layer.id),
    [treeItems]
  );

  const effectiveSelectedIds = useMemo(() => {
    if (selectedLayerIds.length > 0) return selectedLayerIds;
    return layers.some((l) => l.id === activeLayerId) ? [activeLayerId] : [];
  }, [selectedLayerIds, layers, activeLayerId]);

  const deletableSelectedIds = useMemo(
    () =>
      selectedLayerIds.filter((id) => {
        const l = layers.find((x) => x.id === id);
        return l && !l.isDefault;
      }),
    [selectedLayerIds, layers]
  );

  const allLocked = useMemo(
    () => layers.length > 0 && layers.every((l) => Boolean(l.locked)),
    [layers]
  );

  const isolatedTargetLayer = useMemo(
    () =>
      isolatedLayerState
        ? layers.find((l) => l.id === isolatedLayerState.targetLayerId)
        : undefined,
    [isolatedLayerState, layers]
  );

  const handleRowClick = (e: React.MouseEvent, layerId: string) => {
    const isToggleMod = e.ctrlKey || e.metaKey;
    if (e.shiftKey && anchorLayerId) {
      const a = visibleLayerOrderIds.indexOf(anchorLayerId);
      const b = visibleLayerOrderIds.indexOf(layerId);
      if (a >= 0 && b >= 0) {
        const [start, end] = a <= b ? [a, b] : [b, a];
        const range = visibleLayerOrderIds.slice(start, end + 1);
        if (isToggleMod) {
          setSelectedLayerIds((prev) => Array.from(new Set([...prev, ...range])));
        } else {
          setSelectedLayerIds(range);
        }
        return;
      }
    }
    if (isToggleMod) {
      setSelectedLayerIds((prev) =>
        prev.includes(layerId) ? prev.filter((id) => id !== layerId) : [...prev, layerId]
      );
      setAnchorLayerId(layerId);
      return;
    }
    setSelectedLayerIds([layerId]);
    setAnchorLayerId(layerId);
  };

  const commitLayerRename = (layer: Layer) => {
    const clean = normalizeLayerName(layerNameDraft);
    if (!clean) {
      setEditingLayerId(null);
      setValidationError(null);
      return;
    }
    if (isDuplicateLayerName(layers, clean, layer.id)) {
      setValidationError(`Ya existe una capa llamada "${clean}".`);
      return;
    }
    setValidationError(null);
    if (clean !== layer.name) {
      onLayerUpdate(layer.id, { name: clean });
    }
    setEditingLayerId(null);
  };

  const commitGroupRename = (group: LayerGroup) => {
    const clean = normalizeLayerName(groupNameDraft);
    if (!clean) {
      setEditingGroupId(null);
      setValidationError(null);
      return;
    }
    if (isDuplicateLayerGroupName(layerGroups, clean, group.id)) {
      setValidationError(`Ya existe un grupo llamado "${clean}".`);
      return;
    }
    setValidationError(null);
    if (clean !== group.name) {
      onGroupUpdate(group.id, { name: clean });
    }
    setEditingGroupId(null);
  };

  const handleCreateGroupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeLayerName(newGroupDraft);
    if (clean && isDuplicateLayerGroupName(layerGroups, clean)) {
      setValidationError(`Ya existe un grupo llamado "${clean}".`);
      return;
    }
    setValidationError(null);
    onGroupCreate(clean || undefined, selectedLayerIds.length > 0 ? selectedLayerIds : undefined);
    setNewGroupDraft('');
    setCreatingGroupOpen(false);
  };

  const clampPopoverPos = (rect: DOMRect, popW: number, popH: number) => {
    const x = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.left));
    const spaceBelow = window.innerHeight - rect.bottom;
    const y =
      spaceBelow >= popH + 10 ? rect.bottom + 4 : Math.max(8, rect.top - popH - 4);
    return { x, y };
  };

  const gridColsClass = isModal
    ? 'grid-cols-[26px_26px_26px_26px_minmax(150px,1fr)_88px_64px_60px_68px]'
    : 'grid-cols-[24px_24px_26px_28px_minmax(0,1fr)]';

  const pillBtnStyle = (active: boolean): React.CSSProperties => ({
    backgroundColor: active ? 'var(--ui-accent-soft)' : 'transparent',
    borderColor: active ? 'var(--ui-accent)' : 'var(--ui-border)',
    color: active ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
  });

  const actionIconBtnStyle: React.CSSProperties = {
    color: 'var(--ui-text-muted)',
  };

  const popoverShellStyle: React.CSSProperties = {
    backgroundColor: 'var(--ui-surface)',
    borderColor: 'var(--ui-border)',
    color: 'var(--ui-text)',
  };

  return (
    <div
      ref={rootRef}
      className="flex flex-col h-full min-h-0 select-none text-xs"
      style={{ color: 'var(--ui-text)' }}
    >
      {/* Buscador */}
      <div className="space-y-2 pb-2">
        <div
          className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 transition-colors"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--ui-bg) 55%, var(--ui-surface))',
            borderColor: 'var(--ui-border)',
          }}
        >
          <Search className="w-3.5 h-3.5 shrink-0 opacity-60" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar capa por nombre"
            className="flex-1 min-w-0 bg-transparent text-xs outline-none placeholder:opacity-65"
            style={{ color: 'var(--ui-text)' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              title="Limpiar búsqueda"
              className="p-0.5 rounded opacity-65 hover:opacity-100"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Filtros rápidos */}
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { id: 'all', label: 'Todas' },
              { id: 'visible', label: 'Visibles' },
              { id: 'hidden', label: 'Ocultas' },
              { id: 'locked', label: 'Bloqueadas' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className="px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors"
              style={pillBtnStyle(filterMode === f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Barra de acciones */}
        <div
          className={`rounded-lg border px-2 py-1.5 ${
            isModal ? 'flex items-center justify-between gap-2' : 'space-y-1.5'
          }`}
          style={{
            backgroundColor: 'color-mix(in srgb, var(--ui-surface-alt) 48%, var(--ui-surface))',
            borderColor: 'var(--ui-border)',
          }}
        >
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => {
                  const targetLayer = layers.find((l) => l.id === activeLayerId);
                  onLayerAdd(targetLayer?.groupId);
                }}
                title="Nueva capa"
                className="p-1.5 rounded-md hover:opacity-100 opacity-85 transition-opacity"
                style={actionIconBtnStyle}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingGroupOpen((v) => !v);
                  setValidationError(null);
                }}
                title="Nuevo grupo de capas"
                className="p-1.5 rounded-md hover:opacity-100 opacity-85 transition-opacity"
                style={{
                  color: creatingGroupOpen ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                  backgroundColor: creatingGroupOpen ? 'var(--ui-accent-soft)' : 'transparent',
                }}
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDupMenuOpen((v) => !v);
                  }}
                  disabled={effectiveSelectedIds.length === 0}
                  title="Duplicar capa seleccionada"
                  className="p-1.5 rounded-md hover:opacity-100 opacity-85 disabled:opacity-35 transition-opacity"
                  style={actionIconBtnStyle}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                {dupMenuOpen && (
                  <div
                    data-layer-popover="true"
                    className="absolute left-0 top-full mt-1 z-50 w-52 rounded-lg border shadow-xl p-1 text-[11px]"
                    style={popoverShellStyle}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDupMenuOpen(false);
                        if (effectiveSelectedIds.length > 1) {
                          onBatchDuplicateLayers(effectiveSelectedIds, false);
                        } else if (effectiveSelectedIds[0]) {
                          onDuplicateLayer(effectiveSelectedIds[0], false);
                        }
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md hover:opacity-90 flex items-center justify-between"
                      style={{ backgroundColor: 'transparent' }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <span>Duplicar solo propiedades</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDupMenuOpen(false);
                        if (effectiveSelectedIds.length > 1) {
                          onBatchDuplicateLayers(effectiveSelectedIds, true);
                        } else if (effectiveSelectedIds[0]) {
                          onDuplicateLayer(effectiveSelectedIds[0], true);
                        }
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md hover:opacity-90 flex items-center justify-between"
                      style={{ backgroundColor: 'transparent' }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <span>Duplicar capa con elementos</span>
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (selectedLayerIds.length > 1) {
                    if (deletableSelectedIds.length > 0) {
                      onBatchLayerDelete(deletableSelectedIds);
                    }
                  } else {
                    const targetId = selectedLayerIds[0] || activeLayerId;
                    const target = layers.find((l) => l.id === targetId);
                    if (target && !target.isDefault) {
                      onLayerDelete(target.id);
                    }
                  }
                }}
                disabled={
                  selectedLayerIds.length > 1
                    ? deletableSelectedIds.length === 0
                    : (() => {
                        const targetId = selectedLayerIds[0] || activeLayerId;
                        const target = layers.find((l) => l.id === targetId);
                        return !target || Boolean(target.isDefault);
                      })()
                }
                title="Eliminar capa seleccionada (la capa predeterminada está protegida)"
                className="p-1.5 rounded-md hover:opacity-100 opacity-85 disabled:opacity-30 transition-opacity"
                style={actionIconBtnStyle}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              {!isModal && (
                <>
                  <div
                    className="h-4 w-px mx-1 shrink-0"
                    style={{ backgroundColor: 'var(--ui-border)' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (isolatedLayerState) {
                        onRestoreIsolation();
                      } else {
                        const targetId = selectedLayerIds[0] || activeLayerId;
                        if (targetId) onIsolateLayer(targetId);
                      }
                    }}
                    title={
                      isolatedLayerState
                        ? 'Restaurar visibilidad previa al aislamiento'
                        : 'Aislar capa activa/seleccionada'
                    }
                    className="p-1.5 rounded-md transition-colors"
                    style={{
                      color: isolatedLayerState ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                      backgroundColor: isolatedLayerState ? 'var(--ui-accent-soft)' : 'transparent',
                    }}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>

            {!isModal && onOpenModal && (
              <button
                type="button"
                onClick={onOpenModal}
                title="Abrir Administrador de capas ampliado"
                className="flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium opacity-85 hover:opacity-100 transition-opacity shrink-0"
                style={{
                  borderColor: 'var(--ui-border)',
                  backgroundColor: 'var(--ui-surface)',
                  color: 'var(--ui-text)',
                }}
              >
                <Maximize2 className="w-3 h-3 shrink-0" />
                <span>Ampliar</span>
              </button>
            )}
          </div>

          <div
            className={
              isModal
                ? 'flex items-center gap-1.5 shrink-0'
                : 'grid grid-cols-2 gap-1.5 pt-1 border-t'
            }
            style={!isModal ? { borderColor: 'var(--ui-border)' } : undefined}
          >
            {isModal && (
              <button
                type="button"
                onClick={() => {
                  if (isolatedLayerState) {
                    onRestoreIsolation();
                  } else {
                    const targetId = selectedLayerIds[0] || activeLayerId;
                    if (targetId) onIsolateLayer(targetId);
                  }
                }}
                title={
                  isolatedLayerState
                    ? 'Restaurar visibilidad previa al aislamiento'
                    : 'Aislar capa activa/seleccionada'
                }
                className="flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap"
                style={{
                  borderColor: isolatedLayerState ? 'var(--ui-accent)' : 'var(--ui-border)',
                  color: isolatedLayerState ? 'var(--ui-accent-text)' : 'var(--ui-text)',
                  backgroundColor: isolatedLayerState ? 'var(--ui-accent-soft)' : 'transparent',
                }}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{isolatedLayerState ? 'Restaurar' : 'Aislar'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onShowAllLayers}
              title="Mostrar todas las capas y grupos"
              className={`flex items-center justify-center gap-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-opacity hover:opacity-90 ${
                isModal ? 'px-2.5 py-1 border' : 'px-2 py-1 border'
              }`}
              style={{
                borderColor: 'var(--ui-border)',
                backgroundColor: 'var(--ui-surface)',
                color: 'var(--ui-text)',
              }}
            >
              <Eye className="w-3 h-3 shrink-0 opacity-75" />
              <span>Mostrar todas</span>
            </button>
            <button
              type="button"
              onClick={() => onSetAllLayersLocked(!allLocked)}
              title={allLocked ? 'Desbloquear todas las capas' : 'Bloquear todas las capas'}
              className={`flex items-center justify-center gap-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-opacity hover:opacity-90 ${
                isModal ? 'px-2.5 py-1 border' : 'px-2 py-1 border'
              }`}
              style={{
                borderColor: allLocked ? 'var(--ui-accent)' : 'var(--ui-border)',
                backgroundColor: allLocked ? 'var(--ui-accent-soft)' : 'var(--ui-surface)',
                color: allLocked ? 'var(--ui-accent-text)' : 'var(--ui-text)',
              }}
            >
              {allLocked ? (
                <Unlock className="w-3 h-3 shrink-0" />
              ) : (
                <Lock className="w-3 h-3 shrink-0 opacity-75" />
              )}
              <span>{allLocked ? 'Desbloq. todas' : 'Bloquear todas'}</span>
            </button>
          </div>
        </div>

        {/* Formulario inline nuevo grupo */}
        {creatingGroupOpen && (
          <form
            onSubmit={handleCreateGroupSubmit}
            className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5"
            style={{
              backgroundColor: 'var(--ui-surface-alt)',
              borderColor: 'var(--ui-accent)',
            }}
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ui-accent-text)' }} />
            <input
              autoFocus
              type="text"
              value={newGroupDraft}
              onChange={(e) => {
                setNewGroupDraft(e.target.value);
                setValidationError(null);
              }}
              placeholder={
                selectedLayerIds.length > 0
                  ? `Nombre del grupo (${selectedLayerIds.length} sel.)`
                  : 'Nombre del nuevo grupo'
              }
              className="flex-1 min-w-0 bg-transparent text-xs outline-none"
              style={{ color: 'var(--ui-text)' }}
            />
            <button
              type="submit"
              className="px-2 py-0.5 rounded theme-accent-btn text-[11px] font-medium"
            >
              Crear
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingGroupOpen(false);
                setNewGroupDraft('');
              }}
              className="p-0.5 opacity-65 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        {/* Banner de aislamiento activo */}
        {isolatedLayerState && (
          <div
            className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--ui-accent-soft)',
              borderColor: 'var(--ui-accent)',
              color: 'var(--ui-accent-text)',
            }}
          >
            <span className="truncate font-medium">
              Aislada: {isolatedTargetLayer?.name || 'Capa'}
            </span>
            <button
              type="button"
              onClick={onRestoreIsolation}
              className="px-2 py-0.5 rounded theme-accent-btn text-[10px] font-semibold shrink-0"
            >
              Restaurar visibilidad
            </button>
          </div>
        )}

        {/* Acciones en lote cuando hay 2+ capas seleccionadas */}
        {selectedLayerIds.length >= 2 && (
          <div
            className="flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ui-accent) 12%, var(--ui-surface))',
              borderColor: 'color-mix(in srgb, var(--ui-accent) 45%, var(--ui-border))',
            }}
          >
            <span className="font-medium truncate">
              {selectedLayerIds.length} capas sel.
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onBatchLayerUpdate(selectedLayerIds, { visible: true })}
                title="Mostrar seleccionadas"
                className="p-1 rounded hover:opacity-80"
              >
                <Eye className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onBatchLayerUpdate(selectedLayerIds, { visible: false })}
                title="Ocultar seleccionadas"
                className="p-1 rounded hover:opacity-80"
              >
                <EyeOff className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onBatchLayerUpdate(selectedLayerIds, { locked: true })}
                title="Bloquear seleccionadas"
                className="p-1 rounded hover:opacity-80"
              >
                <Lock className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onBatchLayerUpdate(selectedLayerIds, { locked: false })}
                title="Desbloquear seleccionadas"
                className="p-1 rounded hover:opacity-80"
              >
                <Unlock className="w-3 h-3" />
              </button>
              {layerGroups.length > 0 && (
                <select
                  aria-label="Mover seleccionadas a grupo"
                  value=""
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) return;
                    onMoveLayersToGroup(selectedLayerIds, v === '__none__' ? undefined : v);
                  }}
                  className="rounded border px-1 py-0.5 text-[10px] outline-none"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                >
                  <option value="">Grupo...</option>
                  <option value="__none__">Sin grupo</option>
                  {layerGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        )}

        {/* Mensaje de validación */}
        {validationError && (
          <div
            className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ui-accent) 14%, var(--ui-surface))',
              borderColor: 'var(--ui-accent)',
              color: 'var(--ui-text)',
            }}
          >
            <span className="truncate">{validationError}</span>
            <button
              type="button"
              onClick={() => setValidationError(null)}
              className="p-0.5 opacity-70 hover:opacity-100 shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Cabecera de columnas */}
      <div
        className={`grid ${gridColsClass} items-center gap-1 px-1.5 py-1.5 text-[10px] font-semibold border-b shrink-0`}
        style={{
          color: 'var(--ui-text-muted)',
          borderColor: 'var(--ui-border)',
        }}
      >
        <span className="text-center" title="Capa activa">
          Act.
        </span>
        <span className="text-center" title="Visibilidad">
          Vis.
        </span>
        <span className="text-center" title="Bloqueo">
          Bloq.
        </span>
        <span className="text-center" title="Color Por capa">
          Color
        </span>
        <span className="truncate pl-0.5">
          {isModal ? 'Nombre' : 'Nombre y estilo'}
        </span>
        {isModal && (
          <>
            <span className="text-center" title="Tipo de línea Por capa">
              Línea
            </span>
            <span className="text-center" title="Grosor de trazo Por capa">
              Grosor
            </span>
            <span className="text-center" title="Opacidad Por capa">
              Transp.
            </span>
            <span className="text-center">Orden</span>
          </>
        )}
      </div>

      {/* Listado de grupos y capas */}
      <div
        className="flex-1 min-h-0 overflow-y-auto panel-scroll py-1 space-y-0.5"
        onDragOver={(e) => {
          if (draggingLayerId) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!draggingLayerId) return;
          if ((e.target as HTMLElement)?.closest('[data-drop-zone]')) return;
          const idsToMove = selectedLayerIds.includes(draggingLayerId)
            ? selectedLayerIds
            : [draggingLayerId];
          onMoveLayersToGroup(idsToMove, undefined);
          setDraggingLayerId(null);
          setDragOverTarget(null);
        }}
      >
        {treeItems.length === 0 ? (
          <div className="py-8 text-center text-[11px] opacity-65 space-y-2">
            <Layers className="w-5 h-5 mx-auto opacity-50" />
            <p>Ninguna capa coincide con el filtro actual.</p>
          </div>
        ) : (
          treeItems.map((item) => {
            if (item.kind === 'group') {
              const { group } = item;
              const totalMembers = layers.filter((l) => l.groupId === group.id).length;
              const isDropOver = dragOverTarget === `group:${group.id}`;
              return (
                <div
                  key={`grp-${group.id}`}
                  data-drop-zone="group"
                  onDragOver={(e) => {
                    if (!draggingLayerId) return;
                    e.preventDefault();
                    setDragOverTarget(`group:${group.id}`);
                  }}
                  onDragLeave={() => {
                    if (dragOverTarget === `group:${group.id}`) setDragOverTarget(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!draggingLayerId) return;
                    const idsToMove = selectedLayerIds.includes(draggingLayerId)
                      ? selectedLayerIds
                      : [draggingLayerId];
                    onMoveLayersToGroup(idsToMove, group.id);
                    setDraggingLayerId(null);
                    setDragOverTarget(null);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      kind: 'group',
                      id: group.id,
                      x: Math.min(window.innerWidth - 220, e.clientX),
                      y: Math.min(window.innerHeight - 190, e.clientY),
                    });
                  }}
                  className={`grid ${gridColsClass} items-center gap-1 px-1.5 py-1.5 rounded-md border transition-colors`}
                  style={{
                    backgroundColor: isDropOver
                      ? 'var(--ui-accent-soft)'
                      : 'color-mix(in srgb, var(--ui-surface-alt) 72%, var(--ui-surface))',
                    borderColor: isDropOver
                      ? 'var(--ui-accent)'
                      : 'color-mix(in srgb, var(--ui-border) 70%, transparent)',
                  }}
                >
                  {/* Caret colapsar/expandir */}
                  <button
                    type="button"
                    onClick={() => onGroupUpdate(group.id, { collapsed: !group.collapsed })}
                    className="flex items-center justify-center w-full h-5 rounded opacity-80 hover:opacity-100"
                    title={group.collapsed ? 'Expandir grupo' : 'Contraer grupo'}
                  >
                    {group.collapsed ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Visibilidad grupo */}
                  <button
                    type="button"
                    onClick={() => onGroupUpdate(group.id, { visible: !group.visible })}
                    className="flex items-center justify-center w-full h-5 rounded opacity-80 hover:opacity-100"
                    title={group.visible ? 'Ocultar grupo completo' : 'Mostrar grupo completo'}
                    style={{
                      color: group.visible ? 'var(--ui-text)' : 'var(--ui-text-muted)',
                    }}
                  >
                    {group.visible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 opacity-60" />
                    )}
                  </button>

                  {/* Bloqueo grupo */}
                  <button
                    type="button"
                    onClick={() => onGroupUpdate(group.id, { locked: !group.locked })}
                    className="flex items-center justify-center w-full h-5 rounded opacity-80 hover:opacity-100"
                    title={group.locked ? 'Desbloquear grupo' : 'Bloquear grupo'}
                    style={{
                      color: group.locked ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                    }}
                  >
                    {group.locked ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5 opacity-75" />
                    )}
                  </button>

                  {/* Icono carpeta */}
                  <div className="flex items-center justify-center opacity-80">
                    {group.collapsed ? (
                      <Folder className="w-3.5 h-3.5" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5" />
                    )}
                  </div>

                  {/* Nombre grupo */}
                  <div
                    className={`${
                      isModal ? 'col-span-4' : ''
                    } flex items-center justify-between gap-1 min-w-0`}
                  >
                    {editingGroupId === group.id ? (
                      <input
                        autoFocus
                        type="text"
                        value={groupNameDraft}
                        onChange={(e) => {
                          setGroupNameDraft(e.target.value);
                          setValidationError(null);
                        }}
                        onBlur={() => commitGroupRename(group)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitGroupRename(group);
                          if (e.key === 'Escape') {
                            setEditingGroupId(null);
                            setValidationError(null);
                          }
                        }}
                        className="w-full px-1.5 py-0.5 text-xs rounded border outline-none"
                        style={{
                          backgroundColor: 'var(--ui-surface)',
                          borderColor: 'var(--ui-accent)',
                          color: 'var(--ui-text)',
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onDoubleClick={() => {
                          setEditingGroupId(group.id);
                          setGroupNameDraft(group.name);
                          setValidationError(null);
                        }}
                        onClick={() => onGroupUpdate(group.id, { collapsed: !group.collapsed })}
                        title="Doble clic para renombrar grupo"
                        className="flex items-center gap-1.5 min-w-0 text-left font-semibold truncate"
                      >
                        <span className="truncate">{group.name}</span>
                        <span className="text-[10px] font-normal opacity-65 tabular-nums shrink-0">
                          {totalMembers}
                        </span>
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLayerAdd(group.id)}
                        title="Añadir capa en este grupo"
                        className="p-0.5 rounded opacity-65 hover:opacity-100"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onGroupDelete(group.id)}
                        title="Eliminar grupo (las capas quedan sin agrupar)"
                        className="p-0.5 rounded opacity-65 hover:opacity-100"
                      >
                        <FolderMinus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {isModal && <span />}
                </div>
              );
            }

            // Fila de capa
            const { layer, grouped } = item;
            const info = layerMap.get(layer.id);
            const isActive = layer.id === activeLayerId;
            const isSelected = selectedLayerIds.includes(layer.id);
            const effVisible = info ? info.effectiveVisible : layer.visible !== false;
            const effLocked = info ? info.effectiveLocked : Boolean(layer.locked);
            const displayColor = resolveLayerDisplayColor(layer, defaultInk);
            const customColor = hasLayerCustomColor(layer);
            const strokeStyle = resolveLayerStrokeStyle(layer);
            const strokeWidth = resolveLayerStrokeWidth(layer);
            const opacity = resolveLayerOpacity(layer);
            const objCount = objectCountsByLayer.get(layer.id) ?? 0;
            const layerIndex = layers.findIndex((l) => l.id === layer.id);
            const isDropOver = dragOverTarget === `layer:${layer.id}`;

            const renderRowCoreCells = () => (
              <>
                {/* Act. (capa activa) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onLayerSelect(layer.id);
                  }}
                  title={isActive ? 'Capa activa actual' : 'Activar esta capa para dibujar'}
                  className="flex items-center justify-center w-full h-5"
                >
                  <span
                    className="w-3 h-3 rounded-full border flex items-center justify-center transition-all"
                    style={{
                      borderColor: isActive ? 'var(--ui-accent)' : 'var(--ui-text-muted)',
                      backgroundColor: isActive ? 'var(--ui-accent-soft)' : 'transparent',
                    }}
                  >
                    {isActive && (
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: 'var(--ui-accent)' }}
                      />
                    )}
                  </span>
                </button>

                {/* Vis. */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onLayerUpdate(layer.id, { visible: !layer.visible });
                  }}
                  title={
                    info?.group && !info.group.visible
                      ? 'Oculta por su grupo (clic alterna visibilidad propia)'
                      : layer.visible
                      ? 'Ocultar capa'
                      : 'Mostrar capa'
                  }
                  className="flex items-center justify-center w-full h-5 rounded hover:opacity-100"
                  style={{
                    color: effVisible ? 'var(--ui-text)' : 'var(--ui-text-muted)',
                  }}
                >
                  {effVisible ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 opacity-60" />
                  )}
                </button>

                {/* Bloq. */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onLayerUpdate(layer.id, { locked: !layer.locked });
                  }}
                  title={
                    info?.group?.locked && !layer.locked
                      ? 'Bloqueada por su grupo (clic alterna bloqueo propio)'
                      : layer.locked
                      ? 'Desbloquear capa'
                      : 'Bloquear capa'
                  }
                  className="flex items-center justify-center w-full h-5 rounded hover:opacity-100"
                  style={{
                    color: effLocked ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                  }}
                >
                  {effLocked ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 opacity-70" />
                  )}
                </button>

                {/* Color swatch */}
                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const pos = clampPopoverPos(
                        e.currentTarget.getBoundingClientRect(),
                        216,
                        190
                      );
                      setLinePopover(null);
                      setWidthPopover(null);
                      setOpacityPopover(null);
                      setColorPopover((prev) =>
                        prev?.layerId === layer.id ? null : { layerId: layer.id, ...pos }
                      );
                    }}
                    title={
                      customColor
                        ? `Color de capa: ${displayColor}`
                        : 'Color automático según el tema activo'
                    }
                    className="relative w-3.5 h-3.5 rounded-[3px] border shrink-0 transition-transform hover:scale-110"
                    style={{
                      backgroundColor: displayColor,
                      borderColor: 'var(--ui-border)',
                    }}
                  >
                    {!customColor && (
                      <span
                        className="absolute -bottom-0.5 -right-0.5 w-1.5 h-1.5 rounded-full border"
                        style={{
                          backgroundColor: 'var(--ui-accent)',
                          borderColor: 'var(--ui-surface)',
                        }}
                      />
                    )}
                  </button>
                </div>

                {/* Nombre + icono de capa protegida */}
                <div className="min-w-0 flex items-center gap-1 pl-0.5">
                  {editingLayerId === layer.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={layerNameDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        setLayerNameDraft(e.target.value);
                        setValidationError(null);
                      }}
                      onBlur={() => commitLayerRename(layer)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitLayerRename(layer);
                        if (e.key === 'Escape') {
                          setEditingLayerId(null);
                          setValidationError(null);
                        }
                      }}
                      className="w-full min-w-0 px-1 py-0.5 text-xs rounded border outline-none"
                      style={{
                        backgroundColor: 'var(--ui-surface)',
                        borderColor: 'var(--ui-accent)',
                        color: 'var(--ui-text)',
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingLayerId(layer.id);
                        setLayerNameDraft(layer.name);
                        setValidationError(null);
                      }}
                      title={`${layer.name} (${objCount} elementos)${
                        layer.isDefault ? ' · Capa predeterminada protegida' : ''
                      } — Doble clic para renombrar`}
                      className="flex items-center gap-1 min-w-0 text-left w-full"
                    >
                      <span
                        className={`truncate ${isActive ? 'font-semibold' : 'font-normal'}`}
                      >
                        {layer.name}
                      </span>
                      {layer.isDefault && (
                        <span
                          title="Capa predeterminada protegida"
                          aria-label="Capa predeterminada protegida"
                          className="inline-flex items-center justify-center shrink-0"
                          style={{ color: 'var(--ui-accent-text)' }}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                        </span>
                      )}
                      {isModal && (
                        <span className="text-[10px] opacity-55 tabular-nums shrink-0">
                          ({objCount})
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </>
            );

            const renderStyleControls = (compactSubline: boolean) => (
              <>
                {/* Línea */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const pos = clampPopoverPos(
                      e.currentTarget.getBoundingClientRect(),
                      144,
                      116
                    );
                    setColorPopover(null);
                    setWidthPopover(null);
                    setOpacityPopover(null);
                    setLinePopover((prev) =>
                      prev?.layerId === layer.id ? null : { layerId: layer.id, ...pos }
                    );
                  }}
                  title={`Tipo de línea: ${STROKE_STYLE_LABELS[strokeStyle]}`}
                  className={`flex items-center justify-between gap-1 px-1.5 rounded border text-[10px] ${
                    compactSubline ? 'flex-1 min-w-[66px] py-0.5' : 'w-full py-1 px-1'
                  }`}
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ui-surface-alt) 55%, var(--ui-surface))',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                >
                  <StrokePreviewSvg style={strokeStyle} width={isModal ? 48 : 34} />
                  <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
                </button>

                {/* Grosor */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const pos = clampPopoverPos(
                      e.currentTarget.getBoundingClientRect(),
                      180,
                      148
                    );
                    setColorPopover(null);
                    setLinePopover(null);
                    setOpacityPopover(null);
                    setWidthPopover((prev) =>
                      prev?.layerId === layer.id
                        ? null
                        : { layerId: layer.id, ...pos, draft: String(strokeWidth) }
                    );
                  }}
                  title={`Grosor de trazo: ${strokeWidth} px`}
                  className={`rounded border text-[10px] font-mono-tabular text-center truncate ${
                    compactSubline ? 'w-[54px] shrink-0 px-1 py-0.5' : 'w-full px-1 py-1'
                  }`}
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ui-surface-alt) 55%, var(--ui-surface))',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                >
                  {compactSubline
                    ? `${formatWidthDisplay(strokeWidth)} px`
                    : formatWidthDisplay(strokeWidth)}
                </button>

                {/* Transp. (opacidad) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const pos = clampPopoverPos(
                      e.currentTarget.getBoundingClientRect(),
                      184,
                      142
                    );
                    setColorPopover(null);
                    setLinePopover(null);
                    setWidthPopover(null);
                    setOpacityPopover((prev) =>
                      prev?.layerId === layer.id ? null : { layerId: layer.id, ...pos }
                    );
                  }}
                  title={`Opacidad de capa: ${Math.round(opacity * 100)}%`}
                  className={`rounded border text-[10px] font-mono-tabular text-center truncate ${
                    compactSubline ? 'w-[44px] shrink-0 px-1 py-0.5' : 'w-full px-1 py-1'
                  }`}
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ui-surface-alt) 55%, var(--ui-surface))',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                >
                  {Math.round(opacity * 100)}%
                </button>
              </>
            );

            return (
              <div
                key={layer.id}
                draggable={editingLayerId !== layer.id}
                data-drop-zone="layer"
                onDragStart={() => setDraggingLayerId(layer.id)}
                onDragEnd={() => {
                  setDraggingLayerId(null);
                  setDragOverTarget(null);
                }}
                onDragOver={(e) => {
                  if (!draggingLayerId || draggingLayerId === layer.id) return;
                  e.preventDefault();
                  setDragOverTarget(`layer:${layer.id}`);
                }}
                onDragLeave={() => {
                  if (dragOverTarget === `layer:${layer.id}`) setDragOverTarget(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!draggingLayerId || draggingLayerId === layer.id) return;
                  if (onMoveLayerToIndex) {
                    onMoveLayerToIndex(draggingLayerId, layerIndex);
                  }
                  setDraggingLayerId(null);
                  setDragOverTarget(null);
                }}
                onClick={(e) => handleRowClick(e, layer.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!selectedLayerIds.includes(layer.id)) {
                    setSelectedLayerIds([layer.id]);
                    setAnchorLayerId(layer.id);
                  }
                  setContextGroupSubmenuOpen(false);
                  setContextMenu({
                    kind: 'layer',
                    id: layer.id,
                    x: Math.min(window.innerWidth - 240, e.clientX),
                    y: Math.min(window.innerHeight - 340, e.clientY),
                  });
                }}
                className={`${
                  isModal
                    ? `grid ${gridColsClass} items-center gap-1`
                    : 'flex flex-col gap-1'
                } px-1.5 py-1.5 rounded-md border transition-colors ${
                  grouped ? 'ml-2' : ''
                } ${effVisible ? '' : 'opacity-65'}`}
                style={{
                  backgroundColor: isSelected
                    ? 'color-mix(in srgb, var(--ui-accent) 18%, var(--ui-surface))'
                    : isActive
                    ? 'color-mix(in srgb, var(--ui-accent) 8%, var(--ui-surface))'
                    : 'transparent',
                  borderColor: isDropOver
                    ? 'var(--ui-accent)'
                    : isSelected
                    ? 'color-mix(in srgb, var(--ui-accent) 65%, var(--ui-border))'
                    : isActive
                    ? 'color-mix(in srgb, var(--ui-accent) 30%, transparent)'
                    : 'transparent',
                }}
              >
                {isModal ? (
                  <>
                    {renderRowCoreCells()}
                    {renderStyleControls(false)}
                    <div
                      className="flex items-center justify-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={layerIndex >= layers.length - 1}
                        onClick={() => onReorderLayer(layer.id, 'up')}
                        title="Subir capa"
                        className="p-1 rounded opacity-75 hover:opacity-100 disabled:opacity-25"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={layerIndex <= 0}
                        onClick={() => onReorderLayer(layer.id, 'down')}
                        title="Bajar capa"
                        className="p-1 rounded opacity-75 hover:opacity-100 disabled:opacity-25"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className={`grid ${gridColsClass} items-center gap-1`}>
                      {renderRowCoreCells()}
                    </div>
                    <div className="pl-[118px] flex items-center gap-1">
                      {renderStyleControls(true)}
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer informativo */}
      <div
        className="pt-2 mt-1 border-t flex items-center justify-between gap-2 text-[10px] shrink-0"
        style={{
          borderColor: 'var(--ui-border)',
          color: 'var(--ui-text-muted)',
        }}
      >
        <span className="tabular-nums truncate">
          {layers.length} {layers.length === 1 ? 'capa' : 'capas'} · {layerGroups.length}{' '}
          {layerGroups.length === 1 ? 'grupo' : 'grupos'} · {selectedLayerIds.length}{' '}
          {selectedLayerIds.length === 1 ? 'seleccionada' : 'seleccionadas'}
        </span>
        <span className="text-right leading-tight shrink-0">
          <kbd
            className="px-1 py-0.2 rounded border text-[9px]"
            style={{
              backgroundColor: 'var(--ui-surface-alt)',
              borderColor: 'var(--ui-border)',
            }}
          >
            Ctrl
          </kbd>{' '}
          clic ·{' '}
          <kbd
            className="px-1 py-0.2 rounded border text-[9px]"
            style={{
              backgroundColor: 'var(--ui-surface-alt)',
              borderColor: 'var(--ui-border)',
            }}
          >
            Shift
          </kbd>{' '}
          clic
        </span>
      </div>

      {/* Popover Color de capa */}
      {colorPopover &&
        (() => {
          const targetLayer = layers.find((l) => l.id === colorPopover.layerId);
          if (!targetLayer) return null;
          return createPortal(
            <div
              data-layer-popover="true"
              style={{
                ...popoverShellStyle,
                position: 'fixed',
                left: colorPopover.x,
                top: colorPopover.y,
                zIndex: 9999,
              }}
              className="w-54 rounded-xl border shadow-2xl p-2.5 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">Color de capa</span>
                <button
                  type="button"
                  onClick={() => {
                    onLayerUpdate(targetLayer.id, { color: undefined });
                    setColorPopover(null);
                  }}
                  className="px-1.5 py-0.5 rounded border text-[10px] font-medium"
                  style={{
                    borderColor: !hasLayerCustomColor(targetLayer)
                      ? 'var(--ui-accent)'
                      : 'var(--ui-border)',
                    backgroundColor: !hasLayerCustomColor(targetLayer)
                      ? 'var(--ui-accent-soft)'
                      : 'transparent',
                    color: !hasLayerCustomColor(targetLayer)
                      ? 'var(--ui-accent-text)'
                      : 'var(--ui-text-muted)',
                  }}
                >
                  Automático (tema)
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {LAYER_USER_COLOR_PRESETS.map((preset) => {
                  const selected =
                    targetLayer.color?.toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        onLayerUpdate(targetLayer.id, { color: preset });
                        setColorPopover(null);
                      }}
                      className="w-7 h-7 rounded-md border flex items-center justify-center transition-transform hover:scale-105"
                      style={{
                        backgroundColor: preset,
                        borderColor: selected ? 'var(--ui-accent)' : 'var(--ui-border)',
                        boxShadow: selected ? '0 0 0 2px var(--ui-accent)' : undefined,
                      }}
                      title={preset}
                    >
                      {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                    </button>
                  );
                })}
              </div>
              <label
                className="flex items-center justify-between gap-2 pt-1 border-t cursor-pointer text-[11px]"
                style={{ borderColor: 'var(--ui-border)' }}
              >
                <span>Color personalizado</span>
                <input
                  type="color"
                  value={resolveLayerDisplayColor(targetLayer, defaultInk)}
                  onChange={(e) =>
                    onLayerUpdate(targetLayer.id, { color: e.target.value })
                  }
                  className="w-7 h-6 rounded border cursor-pointer bg-transparent p-0"
                  style={{ borderColor: 'var(--ui-border)' }}
                />
              </label>
            </div>,
            document.body
          );
        })()}

      {/* Popover Tipo de línea */}
      {linePopover &&
        (() => {
          const targetLayer = layers.find((l) => l.id === linePopover.layerId);
          if (!targetLayer) return null;
          const activeStyle = resolveLayerStrokeStyle(targetLayer);
          return createPortal(
            <div
              data-layer-popover="true"
              style={{
                ...popoverShellStyle,
                position: 'fixed',
                left: linePopover.x,
                top: linePopover.y,
                zIndex: 9999,
              }}
              className="w-36 rounded-xl border shadow-2xl p-1 space-y-0.5 text-xs"
            >
              {(['solid', 'dashed', 'dotted'] as StrokeStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    onLayerUpdate(targetLayer.id, { strokeStyle: st });
                    setLinePopover(null);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px]"
                  style={{
                    backgroundColor:
                      activeStyle === st ? 'var(--ui-accent-soft)' : 'transparent',
                    color:
                      activeStyle === st ? 'var(--ui-accent-text)' : 'var(--ui-text)',
                  }}
                >
                  <StrokePreviewSvg style={st} width={32} />
                  <span className="truncate">{STROKE_STYLE_LABELS[st]}</span>
                </button>
              ))}
            </div>,
            document.body
          );
        })()}

      {/* Popover Grosor */}
      {widthPopover &&
        (() => {
          const targetLayer = layers.find((l) => l.id === widthPopover.layerId);
          if (!targetLayer) return null;
          const currentW = resolveLayerStrokeWidth(targetLayer);
          const commitWidth = (val: number) => {
            if (!Number.isFinite(val)) return;
            const clamped = Math.max(0.25, Math.min(36, Math.round(val * 100) / 100));
            onLayerUpdate(targetLayer.id, { strokeWidth: clamped });
          };
          return createPortal(
            <div
              data-layer-popover="true"
              style={{
                ...popoverShellStyle,
                position: 'fixed',
                left: widthPopover.x,
                top: widthPopover.y,
                zIndex: 9999,
              }}
              className="w-44 rounded-xl border shadow-2xl p-2.5 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold">Grosor (px)</span>
                <input
                  type="number"
                  min={0.25}
                  max={36}
                  step={0.25}
                  value={widthPopover.draft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setWidthPopover((p) => (p ? { ...p, draft: raw } : null));
                    const num = Number(raw);
                    if (Number.isFinite(num) && num >= 0.25) commitWidth(num);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setWidthPopover(null);
                  }}
                  className="w-16 rounded border px-1.5 py-0.5 text-right font-mono-tabular text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--ui-surface-alt)',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                />
              </div>
              <div className="grid grid-cols-4 gap-1">
                {WIDTH_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      commitWidth(p);
                      setWidthPopover(null);
                    }}
                    className="py-1 rounded border text-[10px] font-mono-tabular"
                    style={{
                      backgroundColor:
                        Math.abs(currentW - p) < 0.05
                          ? 'var(--ui-accent-soft)'
                          : 'var(--ui-surface-alt)',
                      borderColor:
                        Math.abs(currentW - p) < 0.05
                          ? 'var(--ui-accent)'
                          : 'var(--ui-border)',
                      color:
                        Math.abs(currentW - p) < 0.05
                          ? 'var(--ui-accent-text)'
                          : 'var(--ui-text)',
                    }}
                  >
                    {formatWidthDisplay(p)}
                  </button>
                ))}
              </div>
            </div>,
            document.body
          );
        })()}

      {/* Popover Opacidad / Transparencia */}
      {opacityPopover &&
        (() => {
          const targetLayer = layers.find((l) => l.id === opacityPopover.layerId);
          if (!targetLayer) return null;
          const currentOp = resolveLayerOpacity(targetLayer);
          return createPortal(
            <div
              data-layer-popover="true"
              style={{
                ...popoverShellStyle,
                position: 'fixed',
                left: opacityPopover.x,
                top: opacityPopover.y,
                zIndex: 9999,
              }}
              className="w-48 rounded-xl border shadow-2xl p-2.5 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">Opacidad</span>
                <span className="font-mono-tabular text-[11px]">
                  {Math.round(currentOp * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={Math.round(currentOp * 100)}
                onChange={(e) =>
                  onLayerUpdate(targetLayer.id, { opacity: Number(e.target.value) / 100 })
                }
                className="w-full"
                style={{ accentColor: 'var(--ui-accent)' }}
              />
              <div className="grid grid-cols-5 gap-1">
                {OPACITY_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      onLayerUpdate(targetLayer.id, { opacity: p });
                      setOpacityPopover(null);
                    }}
                    className="py-1 rounded border text-[10px] font-mono-tabular"
                    style={{
                      backgroundColor:
                        Math.abs(currentOp - p) < 0.03
                          ? 'var(--ui-accent-soft)'
                          : 'var(--ui-surface-alt)',
                      borderColor:
                        Math.abs(currentOp - p) < 0.03
                          ? 'var(--ui-accent)'
                          : 'var(--ui-border)',
                      color:
                        Math.abs(currentOp - p) < 0.03
                          ? 'var(--ui-accent-text)'
                          : 'var(--ui-text)',
                    }}
                  >
                    {Math.round(p * 100)}%
                  </button>
                ))}
              </div>
            </div>,
            document.body
          );
        })()}

      {/* Menú contextual (clic derecho en capa o grupo) */}
      {contextMenu &&
        (() => {
          if (contextMenu.kind === 'group') {
            const grp = layerGroups.find((g) => g.id === contextMenu.id);
            if (!grp) return null;
            return createPortal(
              <div
                data-layer-popover="true"
                style={{
                  ...popoverShellStyle,
                  position: 'fixed',
                  left: contextMenu.x,
                  top: contextMenu.y,
                  zIndex: 9999,
                }}
                className="w-56 rounded-xl border shadow-2xl p-1 text-[11px] space-y-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    onGroupUpdate(grp.id, { visible: !grp.visible });
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  {grp.visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{grp.visible ? 'Ocultar grupo' : 'Mostrar grupo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onGroupUpdate(grp.id, { locked: !grp.locked });
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  {grp.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>{grp.locked ? 'Desbloquear grupo' : 'Bloquear grupo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLayerAdd(grp.id);
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nueva capa en este grupo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingGroupId(grp.id);
                    setGroupNameDraft(grp.name);
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <span>Renombrar grupo</span>
                </button>
                <div className="my-1 border-t" style={{ borderColor: 'var(--ui-border)' }} />
                <button
                  type="button"
                  onClick={() => {
                    onGroupDelete(grp.id);
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <FolderMinus className="w-3.5 h-3.5" />
                  <span>Eliminar grupo (conservar capas)</span>
                </button>
              </div>,
              document.body
            );
          }

          const layer = layers.find((l) => l.id === contextMenu.id);
          if (!layer) return null;
          const layerIdx = layers.findIndex((l) => l.id === layer.id);
          const count = objectCountsByLayer.get(layer.id) ?? 0;
          const multiTargetIds =
            selectedLayerIds.length > 1 && selectedLayerIds.includes(layer.id)
              ? selectedLayerIds
              : [layer.id];

          const menuItemHover = {
            onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.backgroundColor = 'var(--ui-accent-soft)';
            },
            onMouseLeave: (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.backgroundColor = 'transparent';
            },
          };

          return createPortal(
            <div
              data-layer-popover="true"
              style={{
                ...popoverShellStyle,
                position: 'fixed',
                left: contextMenu.x,
                top: contextMenu.y,
                zIndex: 9999,
              }}
              className="w-60 rounded-xl border shadow-2xl p-1 text-[11px] space-y-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  onLayerSelect(layer.id);
                  setContextMenu(null);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                <span>Establecer como capa activa</span>
                {layer.id === activeLayerId && <Check className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isolatedLayerState?.targetLayerId === layer.id) {
                    onRestoreIsolation();
                  } else {
                    onIsolateLayer(layer.id);
                  }
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>
                  {isolatedLayerState?.targetLayerId === layer.id
                    ? 'Restaurar visibilidad'
                    : 'Aislar esta capa'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (multiTargetIds.length > 1) {
                    onBatchLayerUpdate(multiTargetIds, { visible: !layer.visible });
                  } else {
                    onLayerUpdate(layer.id, { visible: !layer.visible });
                  }
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                {layer.visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>
                  {layer.visible
                    ? multiTargetIds.length > 1
                      ? `Ocultar (${multiTargetIds.length})`
                      : 'Ocultar capa'
                    : multiTargetIds.length > 1
                    ? `Mostrar (${multiTargetIds.length})`
                    : 'Mostrar capa'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (multiTargetIds.length > 1) {
                    onBatchLayerUpdate(multiTargetIds, { locked: !layer.locked });
                  } else {
                    onLayerUpdate(layer.id, { locked: !layer.locked });
                  }
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                {layer.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>
                  {layer.locked
                    ? multiTargetIds.length > 1
                      ? `Desbloquear (${multiTargetIds.length})`
                      : 'Desbloquear capa'
                    : multiTargetIds.length > 1
                    ? `Bloquear (${multiTargetIds.length})`
                    : 'Bloquear capa'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingLayerId(layer.id);
                  setLayerNameDraft(layer.name);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                <span>Renombrar</span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--ui-border)' }} />

              <button
                type="button"
                onClick={() => {
                  if (multiTargetIds.length > 1) {
                    onBatchDuplicateLayers(multiTargetIds, false);
                  } else {
                    onDuplicateLayer(layer.id, false);
                  }
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplicar solo propiedades</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (multiTargetIds.length > 1) {
                    onBatchDuplicateLayers(multiTargetIds, true);
                  } else {
                    onDuplicateLayer(layer.id, true);
                  }
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                {...menuItemHover}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplicar con elementos ({count})</span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--ui-border)' }} />

              <div className="flex items-center gap-1 px-1 py-0.5">
                <button
                  type="button"
                  disabled={layerIdx >= layers.length - 1}
                  onClick={() => {
                    onReorderLayer(layer.id, 'top');
                    setContextMenu(null);
                  }}
                  title="Mover arriba del todo"
                  className="flex-1 flex items-center justify-center py-1 rounded disabled:opacity-30"
                  {...menuItemHover}
                >
                  <ArrowUpToLine className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={layerIdx >= layers.length - 1}
                  onClick={() => {
                    onReorderLayer(layer.id, 'up');
                    setContextMenu(null);
                  }}
                  title="Subir capa"
                  className="flex-1 flex items-center justify-center py-1 rounded disabled:opacity-30"
                  {...menuItemHover}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={layerIdx <= 0}
                  onClick={() => {
                    onReorderLayer(layer.id, 'down');
                    setContextMenu(null);
                  }}
                  title="Bajar capa"
                  className="flex-1 flex items-center justify-center py-1 rounded disabled:opacity-30"
                  {...menuItemHover}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={layerIdx <= 0}
                  onClick={() => {
                    onReorderLayer(layer.id, 'bottom');
                    setContextMenu(null);
                  }}
                  title="Mover abajo del todo"
                  className="flex-1 flex items-center justify-center py-1 rounded disabled:opacity-30"
                  {...menuItemHover}
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Submenú Mover a grupo */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setContextGroupSubmenuOpen((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  {...menuItemHover}
                >
                  <span className="flex items-center gap-2">
                    <Folder className="w-3.5 h-3.5" />
                    <span>Mover a grupo</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
                {contextGroupSubmenuOpen && (
                  <div
                    data-layer-popover="true"
                    className="mt-0.5 ml-3 border-l pl-1 space-y-0.5"
                    style={{ borderColor: 'var(--ui-border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onMoveLayersToGroup(multiTargetIds, undefined);
                        setContextMenu(null);
                      }}
                      className="w-full text-left px-2 py-1 rounded-md"
                      {...menuItemHover}
                    >
                      Sin grupo
                    </button>
                    {layerGroups.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          onMoveLayersToGroup(multiTargetIds, g.id);
                          setContextMenu(null);
                        }}
                        className="w-full text-left px-2 py-1 rounded-md flex items-center justify-between"
                        {...menuItemHover}
                      >
                        <span className="truncate">{g.name}</span>
                        {layer.groupId === g.id && <Check className="w-3 h-3 shrink-0" />}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        onGroupCreate(undefined, multiTargetIds);
                        setContextMenu(null);
                      }}
                      className="w-full text-left px-2 py-1 rounded-md font-medium"
                      style={{ color: 'var(--ui-accent-text)' }}
                      {...menuItemHover}
                    >
                      + Nuevo grupo con selección
                    </button>
                  </div>
                )}
              </div>

              <div className="my-1 border-t" style={{ borderColor: 'var(--ui-border)' }} />

              <button
                type="button"
                disabled={count === 0}
                onClick={() => {
                  onSelectLayerObjects(layer.id);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left disabled:opacity-40"
                {...menuItemHover}
              >
                <MousePointerClick className="w-3.5 h-3.5" />
                <span>Seleccionar elementos ({count})</span>
              </button>

              {selectedObjectIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onAssignObjectsToLayer(layer.id);
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left"
                  {...menuItemHover}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Mover selección aquí ({selectedObjectIds.length})</span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--ui-border)' }} />

              <button
                type="button"
                disabled={
                  multiTargetIds.length === 1
                    ? Boolean(layer.isDefault)
                    : multiTargetIds.every((id) => layers.find((l) => l.id === id)?.isDefault)
                }
                onClick={() => {
                  if (multiTargetIds.length > 1) {
                    const deletables = multiTargetIds.filter(
                      (id) => !layers.find((l) => l.id === id)?.isDefault
                    );
                    if (deletables.length > 0) onBatchLayerDelete(deletables);
                  } else if (!layer.isDefault) {
                    onLayerDelete(layer.id);
                  }
                  setContextMenu(null);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left disabled:opacity-40"
                {...menuItemHover}
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {layer.isDefault && multiTargetIds.length === 1
                      ? 'Eliminar (protegida)'
                      : multiTargetIds.length > 1
                      ? `Eliminar seleccionadas`
                      : 'Eliminar capa'}
                  </span>
                </span>
              </button>
            </div>,
            document.body
          );
        })()}
    </div>
  );
};
