import type {
  CanvasObject,
  CustomBlockRecord,
  GroupRecord,
} from '../types/whiteboard';
import {
  cloneObjectsWithGroupTree,
  ensureGroupsArray,
  getAncestorGroupIds,
  translateCanvasObject,
} from '../utils/cad/cadGroups';
import { getObjectsWorldBoundingBox } from '../utils/cad/cadTransform';
import { uid } from '../utils/id';
import { normalizarTabla } from '../utils/tableUtils';
import {
  deleteRawCustomBlock,
  putRawCustomBlock,
  readRawCustomBlocks,
} from './storageService';

export const MAX_CUSTOM_BLOCKS = 50;

export function normalizeBlockName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function blockNameKey(raw: string): string {
  return normalizeBlockName(raw).toLocaleLowerCase('es');
}

function isClonableForBlock(obj: CanvasObject): boolean {
  if (obj.type === 'image') {
    if (typeof obj.src !== 'string' || obj.src.trim().length === 0) return false;
    if (obj.src.startsWith('blob:')) return false;
  }
  if (obj.type === 'document') {
    if (!obj.docKind || !obj.fileName) return false;
    if (obj.pdfDataUrl && obj.pdfDataUrl.startsWith('blob:')) return false;
    if (obj.renderedPageDataUrl && obj.renderedPageDataUrl.startsWith('blob:')) return false;
  }
  return true;
}

export function canSaveSelectionAsBlock(selectedObjects: CanvasObject[]): boolean {
  const valid = selectedObjects.filter(isClonableForBlock);
  if (valid.length >= 2) return true;
  if (valid.length === 1 && Boolean(valid[0].groupId)) return true;
  if (valid.length === 1 && valid[0].type === 'shape' && valid[0].shapeKind === 'polyline') {
    return true;
  }
  return false;
}

export interface PreparedBlockDraft {
  width: number;
  height: number;
  objects: CanvasObject[];
  groups: GroupRecord[];
  hasAssociativeDimensions: boolean;
}

/**
 * Normaliza los objetos seleccionados y su árbol de grupos con origen en (0, 0),
 * conservando cotas asociativas vinculadas internamente y limpiando referencias externas.
 */
export function prepareBlockDraftFromSelection(
  selectedObjects: CanvasObject[],
  boardGroups: GroupRecord[] = []
): PreparedBlockDraft | null {
  const validSource = [...selectedObjects]
    .filter(isClonableForBlock)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  if (validSource.length === 0) return null;

  const box = getObjectsWorldBoundingBox(validSource);
  if (!box) return null;

  const safeGroups = ensureGroupsArray(boardGroups);
  const includedIds = new Set(validSource.map((o) => o.id));
  const referencedGroupIds = new Set<string>();
  for (const obj of validSource) {
    if (!obj.groupId) continue;
    for (const gid of getAncestorGroupIds(obj.groupId, safeGroups)) {
      referencedGroupIds.add(gid);
    }
  }

  const normalizedGroups: GroupRecord[] = safeGroups
    .filter((g) => referencedGroupIds.has(g.id))
    .map((g) => ({
      ...g,
      parentGroupId:
        g.parentGroupId && referencedGroupIds.has(g.parentGroupId)
          ? g.parentGroupId
          : undefined,
    }));

  let hasAssociativeDimensions = false;
  const normalizedObjects: CanvasObject[] = validSource.map((orig, idx) => {
    const deep = JSON.parse(JSON.stringify(orig)) as CanvasObject;
    deep.locked = false;
    deep.zIndex = idx + 1;
    if (!deep.groupId || !referencedGroupIds.has(deep.groupId)) {
      delete deep.groupId;
    }

    const shifted = translateCanvasObject(deep, -box.x, -box.y);
    if (shifted.type === 'dimension') {
      const nextDim = { ...shifted };
      if (nextDim.anchor1 && !includedIds.has(nextDim.anchor1.objectId)) {
        delete nextDim.anchor1;
      }
      if (nextDim.anchor2 && !includedIds.has(nextDim.anchor2.objectId)) {
        delete nextDim.anchor2;
      }
      if (nextDim.anchor3 && !includedIds.has(nextDim.anchor3.objectId)) {
        delete nextDim.anchor3;
      }
      if (nextDim.anchor1 || nextDim.anchor2 || nextDim.anchor3) {
        hasAssociativeDimensions = true;
      }
      return nextDim;
    }
    if (shifted.type === 'line') {
      const nextLine = { ...shifted };
      if (nextLine.startNodeId && !includedIds.has(nextLine.startNodeId)) {
        delete nextLine.startNodeId;
      }
      if (nextLine.endNodeId && !includedIds.has(nextLine.endNodeId)) {
        delete nextLine.endNodeId;
      }
      return nextLine;
    }
    return shifted;
  });

  return {
    width: Math.max(12, box.width),
    height: Math.max(12, box.height),
    objects: normalizedObjects,
    groups: normalizedGroups,
    hasAssociativeDimensions,
  };
}

export function normalizeStoredBlockRecord(raw: unknown): CustomBlockRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Partial<CustomBlockRecord>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) return null;
  if (typeof rec.name !== 'string' || !rec.name.trim()) return null;
  if (!Array.isArray(rec.objects) || rec.objects.length === 0) return null;

  const objects = rec.objects.map((o) => (o.type === 'table' ? normalizarTabla(o) : o));
  const groups = ensureGroupsArray(rec.groups);
  const box = getObjectsWorldBoundingBox(objects);
  const width =
    typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
      ? rec.width
      : Math.max(12, box?.width ?? 100);
  const height =
    typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
      ? rec.height
      : Math.max(12, box?.height ?? 100);

  return {
    id: rec.id,
    name: normalizeBlockName(rec.name),
    createdAt:
      typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
        ? rec.createdAt
        : Date.now(),
    updatedAt:
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
        ? rec.updatedAt
        : Date.now(),
    width,
    height,
    objects,
    groups,
  };
}

export async function listCustomBlocks(): Promise<CustomBlockRecord[]> {
  const rawList = await readRawCustomBlocks();
  const normalized: CustomBlockRecord[] = [];
  for (const item of rawList) {
    const rec = normalizeStoredBlockRecord(item);
    if (rec) normalized.push(rec);
  }
  return normalized
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
    .slice(0, MAX_CUSTOM_BLOCKS);
}

export interface SaveCustomBlockResult {
  ok: boolean;
  reason?: 'empty-name' | 'empty-selection' | 'duplicate-name' | 'limit-reached';
  block?: CustomBlockRecord;
  existingDuplicate?: CustomBlockRecord;
  blocks: CustomBlockRecord[];
}

export async function saveCustomBlock(params: {
  name: string;
  draft: PreparedBlockDraft;
  overwriteBlockId?: string;
  replaceBlockId?: string;
}): Promise<SaveCustomBlockResult> {
  const cleanName = normalizeBlockName(params.name);
  const current = await listCustomBlocks();

  if (!cleanName) {
    return { ok: false, reason: 'empty-name', blocks: current };
  }
  if (!params.draft || params.draft.objects.length === 0) {
    return { ok: false, reason: 'empty-selection', blocks: current };
  }

  const nameLower = blockNameKey(cleanName);
  const duplicate = current.find(
    (b) =>
      blockNameKey(b.name) === nameLower &&
      b.id !== params.overwriteBlockId &&
      b.id !== params.replaceBlockId
  );

  if (duplicate) {
    return {
      ok: false,
      reason: 'duplicate-name',
      existingDuplicate: duplicate,
      blocks: current,
    };
  }

  const now = Date.now();
  if (params.overwriteBlockId) {
    const target = current.find((b) => b.id === params.overwriteBlockId);
    if (target) {
      const updated: CustomBlockRecord = {
        ...target,
        name: cleanName,
        updatedAt: now,
        width: params.draft.width,
        height: params.draft.height,
        objects: params.draft.objects,
        groups: params.draft.groups,
      };
      await putRawCustomBlock(updated);
      return { ok: true, block: updated, blocks: await listCustomBlocks() };
    }
  }

  if (params.replaceBlockId) {
    const toRemove = current.find((b) => b.id === params.replaceBlockId);
    if (toRemove) {
      await deleteRawCustomBlock(toRemove.id);
    }
  } else if (current.length >= MAX_CUSTOM_BLOCKS) {
    return { ok: false, reason: 'limit-reached', blocks: current };
  }

  const created: CustomBlockRecord = {
    id: uid('blk'),
    name: cleanName,
    createdAt: now,
    updatedAt: now,
    width: params.draft.width,
    height: params.draft.height,
    objects: params.draft.objects,
    groups: params.draft.groups,
  };

  await putRawCustomBlock(created);
  return { ok: true, block: created, blocks: await listCustomBlocks() };
}

export async function renameCustomBlock(
  blockId: string,
  nextNameRaw: string
): Promise<SaveCustomBlockResult> {
  const cleanName = normalizeBlockName(nextNameRaw);
  const current = await listCustomBlocks();
  if (!cleanName) {
    return { ok: false, reason: 'empty-name', blocks: current };
  }

  const target = current.find((b) => b.id === blockId);
  if (!target) {
    return { ok: false, reason: 'empty-selection', blocks: current };
  }

  const duplicate = current.find(
    (b) => b.id !== blockId && blockNameKey(b.name) === blockNameKey(cleanName)
  );
  if (duplicate) {
    return {
      ok: false,
      reason: 'duplicate-name',
      existingDuplicate: duplicate,
      blocks: current,
    };
  }

  const updated: CustomBlockRecord = {
    ...target,
    name: cleanName,
    updatedAt: Date.now(),
  };
  await putRawCustomBlock(updated);
  return { ok: true, block: updated, blocks: await listCustomBlocks() };
}

export async function deleteCustomBlock(blockId: string): Promise<CustomBlockRecord[]> {
  await deleteRawCustomBlock(blockId);
  return listCustomBlocks();
}

/**
 * Clona un bloque personalizado con nuevos IDs únicos, remapea cotas asociativas
 * internas y garantiza que los elementos insertados formen una agrupación lista para mover.
 */
export function instantiateCustomBlockForBoard(
  block: CustomBlockRecord,
  options: {
    targetLeft: number;
    targetTop: number;
    layerId: string;
    startZIndex: number;
  }
): { clones: CanvasObject[]; newGroups: GroupRecord[] } {
  const { clones, newGroups } = cloneObjectsWithGroupTree(
    block.objects,
    block.groups,
    options.targetLeft,
    options.targetTop,
    options.layerId,
    options.startZIndex,
    { keepGroupNames: true }
  );

  const normalizedClones = clones.map((c) => (c.type === 'table' ? normalizarTabla(c) : c));

  if (normalizedClones.length < 2) {
    return { clones: normalizedClones, newGroups };
  }

  // Asegura una unidad agrupada coherente al insertar el bloque en el lienzo
  const rootGroups = newGroups.filter((g) => !g.parentGroupId);
  const ungroupedObjs = normalizedClones.filter((o) => !o.groupId);

  if (rootGroups.length === 1 && ungroupedObjs.length === 0) {
    return { clones: normalizedClones, newGroups };
  }

  const wrapperGroupId = uid('grp');
  const wrapperGroup: GroupRecord = {
    id: wrapperGroupId,
    name: block.name,
    createdAt: Date.now(),
  };

  const wrappedGroups: GroupRecord[] = [
    wrapperGroup,
    ...newGroups.map((g) => (g.parentGroupId ? g : { ...g, parentGroupId: wrapperGroupId })),
  ];

  const wrappedClones = normalizedClones.map((o) =>
    o.groupId ? o : { ...o, groupId: wrapperGroupId }
  );

  return { clones: wrappedClones, newGroups: wrappedGroups };
}
