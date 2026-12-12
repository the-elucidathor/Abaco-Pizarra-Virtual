// V1.11.10-2: Caché de límites visuales ajustados para cuadros de texto (medición solo al cambiar texto, formato o ancho)
import type { TextObject } from '../types/whiteboard';
import { resolveTextWidthMode } from './richText';
import { computeParagraphsFingerprint } from './textMeasureCache';
import { isKatexLoaded } from './katexLoader';

export interface TightLocalTextBox {
  x: number;
  y: number;
  width: number;
  height: number;
  hasContent: boolean;
}

interface TextTightCacheEntry {
  key: string;
  box: TightLocalTextBox;
}

const textTightBoundsCache = new WeakMap<TextObject, TextTightCacheEntry>();
// V1.11.11: Respaldo por ID validado por firma local para conservar tight bounds al clonar { ...obj, x, y } en pointermove
const textTightBoundsByIdCache = new Map<string, TextTightCacheEntry>();
const MAX_TIGHT_BOUNDS_BY_ID_ENTRIES = 1200;

export function buildTextTightMeasureKey(
  obj: TextObject,
  katexReady = isKatexLoaded()
): string {
  const mode = resolveTextWidthMode(obj);
  const paraFp = Array.isArray(obj.paragraphs)
    ? computeParagraphsFingerprint(obj.paragraphs)
    : `raw:${obj.content || ''}`;
  return [
    Math.round((obj.width || 0) * 10) / 10,
    Math.round((obj.height || 0) * 10) / 10,
    mode,
    obj.fontFamily || '',
    obj.fontSize || 16,
    obj.bold ? 1 : 0,
    obj.italic ? 1 : 0,
    obj.underline ? 1 : 0,
    obj.align || 'left',
    obj.listStyle || 'none',
    obj.backgroundColor || 'transparent',
    katexReady ? 1 : 0,
    paraFp,
  ].join('|');
}

export function getCachedTextTightLocalBox(
  obj: TextObject,
  katexReady = isKatexLoaded()
): TightLocalTextBox | null {
  try {
    const key = buildTextTightMeasureKey(obj, katexReady);
    const cached = textTightBoundsCache.get(obj);
    if (cached && cached.key === key) return cached.box;
    if (obj.id) {
      const byId = textTightBoundsByIdCache.get(obj.id);
      if (byId && byId.key === key) {
        textTightBoundsCache.set(obj, byId);
        return byId.box;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function setCachedTextTightLocalBox(
  obj: TextObject,
  box: TightLocalTextBox,
  katexReady = isKatexLoaded()
): void {
  try {
    const entry: TextTightCacheEntry = {
      key: buildTextTightMeasureKey(obj, katexReady),
      box,
    };
    textTightBoundsCache.set(obj, entry);
    if (obj.id) {
      textTightBoundsByIdCache.delete(obj.id);
      textTightBoundsByIdCache.set(obj.id, entry);
      if (textTightBoundsByIdCache.size > MAX_TIGHT_BOUNDS_BY_ID_ENTRIES) {
        const oldestKey = textTightBoundsByIdCache.keys().next().value;
        if (oldestKey !== undefined) {
          textTightBoundsByIdCache.delete(oldestKey);
        }
      }
    }
  } catch {
    // fallback silencioso
  }
}

function getLocalOffsetRectRelativeToHost(
  el: HTMLElement,
  hostEl: HTMLElement
): { left: number; top: number; right: number; bottom: number } | null {
  try {
    let x = 0;
    let y = 0;
    let cur: HTMLElement | null = el;
    let guard = 0;
    while (cur && cur !== hostEl && guard < 24) {
      x += cur.offsetLeft || 0;
      y += cur.offsetTop || 0;
      const op = cur.offsetParent as HTMLElement | null;
      if (!op || (!hostEl.contains(op) && op !== hostEl)) break;
      cur = op;
      guard++;
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w <= 0 || h <= 0) return null;
    return { left: x, top: y, right: x + w, bottom: y + h };
  } catch {
    return null;
  }
}

// V1.11.10-2: Resuelve el nodo visual real de una ecuación dentro del editor de texto (evita medir envoltorios w-full en displayMode)
function resolveMathTightTargets(mathSpan: HTMLElement): HTMLElement[] {
  const katexHtml = mathSpan.querySelector<HTMLElement>('.katex-html');
  if (katexHtml) return [katexHtml];
  const katexRoot = mathSpan.querySelector<HTMLElement>('.katex');
  if (katexRoot) return [katexRoot];
  const codeFallback = mathSpan.querySelector<HTMLElement>('code');
  if (codeFallback) return [codeFallback];
  return [mathSpan];
}

/**
 * Mide los rectángulos reales de líneas/tramos de texto dentro del nodo DOM del cuadro de texto
 * en coordenadas locales sin incluir rellenos vacíos ni el ancho manual sobrante.
 */
export function measureTextHostTightLocalBox(
  hostEl: HTMLElement | null,
  obj: TextObject,
  zoom: number
): TightLocalTextBox | null {
  try {
    if (!hostEl) return null;
    const safeZoom = Math.max(0.1, Number.isFinite(zoom) ? zoom : 1);
    const spans = Array.from(
      hostEl.querySelectorAll<HTMLElement>('[data-rt-r], [data-rt-math="1"], [data-rt-prefix="1"]')
    );

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let foundAny = false;

    const isRotated = Math.abs(obj.rotation || 0) >= 0.01;
    const hostRect = isRotated ? null : hostEl.getBoundingClientRect();
    const measuredZoom =
      !isRotated && hostRect && hostRect.width > 0.5 && hostEl.offsetWidth > 0
        ? Math.max(0.1, hostRect.width / hostEl.offsetWidth)
        : safeZoom;

    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      const isMath = sp.hasAttribute('data-rt-math');
      const txt = sp.textContent || '';
      if (!isMath && txt.length === 0) continue;
      const targets = isMath ? resolveMathTightTargets(sp) : [sp];
      // Si un tramo es únicamente espacios al final o vacío visualmente, seguimos midiendo si no hay más tramos,
      // pero priorizamos contenido visible
      for (let tIdx = 0; tIdx < targets.length; tIdx++) {
        const target = targets[tIdx];
        if (!isRotated && hostRect && hostRect.width > 0.5 && hostRect.height > 0.5) {
          const clientRects = target.getClientRects();
          const rects: DOMRect[] =
            clientRects.length > 0
              ? Array.from(clientRects)
              : isMath
              ? [target.getBoundingClientRect()]
              : [];
          for (let rIdx = 0; rIdx < rects.length; rIdx++) {
            const r = rects[rIdx];
            if (r.width < 0.5 || r.height < 0.5) continue;
            const lx1 = (r.left - hostRect.left) / measuredZoom;
            const ly1 = (r.top - hostRect.top) / measuredZoom;
            const lx2 = (r.right - hostRect.left) / measuredZoom;
            const ly2 = (r.bottom - hostRect.top) / measuredZoom;
            if (lx1 < minX) minX = lx1;
            if (ly1 < minY) minY = ly1;
            if (lx2 > maxX) maxX = lx2;
            if (ly2 > maxY) maxY = ly2;
            foundAny = true;
          }
        } else {
          const lr = getLocalOffsetRectRelativeToHost(target, hostEl);
          if (lr) {
            if (lr.left < minX) minX = lr.left;
            if (lr.top < minY) minY = lr.top;
            if (lr.right > maxX) maxX = lr.right;
            if (lr.bottom > maxY) maxY = lr.bottom;
            foundAny = true;
          }
        }
      }
    }

    // Incluir el margen izquierdo visual del marcador ::marker en elementos de lista (<li>)
    const listItems = Array.from(hostEl.querySelectorAll<HTMLElement>('li[data-rt-p]'));
    for (let i = 0; i < listItems.length; i++) {
      const li = listItems[i];
      const liAlign = (li.getAttribute('data-rt-align') || li.style.textAlign || 'left').toLowerCase();
      const parentList = li.parentElement;
      const listKind = li.getAttribute('data-list-style') || (parentList?.tagName === 'OL' ? 'numbered' : 'bullet');
      const fsRaw = Number.parseFloat(li.style.fontSize || '') || obj.fontSize || 16;
      const markerExtent =
        liAlign === 'center' || liAlign === 'right'
          ? 0
          : Math.max(10, Math.min(36, fsRaw * (listKind === 'numbered' ? 1.45 : 1.1)));
      if (!isRotated && hostRect && hostRect.width > 0.5 && hostRect.height > 0.5) {
        const liRect = li.getBoundingClientRect();
        if (liRect.height > 0.5) {
          const lx1 = Math.max(0, (liRect.left - hostRect.left) / measuredZoom - markerExtent);
          const ly1 = (liRect.top - hostRect.top) / measuredZoom;
          const ly2 = (liRect.bottom - hostRect.top) / measuredZoom;
          if (lx1 < minX) minX = lx1;
          if (ly1 < minY) minY = ly1;
          if (ly2 > maxY) maxY = ly2;
          if (parentList) {
            const ulRect = parentList.getBoundingClientRect();
            const ulLeft = Math.max(0, (ulRect.left - hostRect.left) / measuredZoom);
            if (ulLeft < minX && ulLeft >= 0) {
              minX = Math.max(ulLeft, lx1);
            }
          }
          foundAny = true;
        }
      } else {
        const lr = getLocalOffsetRectRelativeToHost(li, hostEl);
        if (lr) {
          const lx1 = Math.max(0, lr.left - markerExtent);
          if (lx1 < minX) minX = lx1;
          if (lr.top < minY) minY = lr.top;
          if (lr.bottom > maxY) maxY = lr.bottom;
          foundAny = true;
        }
      }
    }

    // Incluir verticalmente líneas vacías explícitas (p. ej. párrafos vacíos tras Enter) sin ensanchar el ancho ceñido
    if (foundAny) {
      const emptySpans = Array.from(hostEl.querySelectorAll<HTMLElement>('[data-rt-empty="1"]'));
      for (let i = 0; i < emptySpans.length; i++) {
        const es = emptySpans[i];
        if (!isRotated && hostRect && hostRect.width > 0.5 && hostRect.height > 0.5) {
          const er = es.getBoundingClientRect();
          if (er.height > 0.5) {
            const ely1 = (er.top - hostRect.top) / measuredZoom;
            const ely2 = (er.bottom - hostRect.top) / measuredZoom;
            if (ely1 < minY) minY = ely1;
            if (ely2 > maxY) maxY = ely2;
          }
        } else {
          const lr = getLocalOffsetRectRelativeToHost(es, hostEl);
          if (lr) {
            if (lr.top < minY) minY = lr.top;
            if (lr.bottom > maxY) maxY = lr.bottom;
          }
        }
      }
    }

    if (!foundAny) {
      const emptySpan = hostEl.querySelector<HTMLElement>('[data-rt-empty="1"]');
      if (emptySpan) {
        if (!isRotated && hostRect && hostRect.width > 0.5) {
          const r = emptySpan.getBoundingClientRect();
          if (r.height > 0.5) {
            const lx = (r.left - hostRect.left) / safeZoom;
            const ly = (r.top - hostRect.top) / safeZoom;
            const lh = r.height / safeZoom;
            return {
              x: Math.max(0, lx - 2),
              y: Math.max(0, ly),
              width: Math.max(18, Math.min(obj.width, 36)),
              height: Math.max(16, lh),
              hasContent: false,
            };
          }
        } else {
          const lr = getLocalOffsetRectRelativeToHost(emptySpan, hostEl);
          if (lr) {
            return {
              x: Math.max(0, lr.left - 2),
              y: Math.max(0, lr.top),
              width: Math.max(18, Math.min(obj.width, 36)),
              height: Math.max(16, lr.bottom - lr.top),
              hasContent: false,
            };
          }
        }
      }
      return {
        x: 4,
        y: 4,
        width: Math.max(24, Math.min(obj.width, 48)),
        height: Math.max(18, Math.min(obj.height, (obj.fontSize || 16) * 1.4)),
        hasContent: false,
      };
    }

    return {
      x: minX,
      y: minY,
      width: Math.max(6, maxX - minX),
      height: Math.max(10, maxY - minY),
      hasContent: true,
    };
  } catch {
    return null;
  }
}

export function tightLocalBoxesEqual(
  a: TightLocalTextBox | null,
  b: TightLocalTextBox | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.x - b.x) < 0.75 &&
    Math.abs(a.y - b.y) < 0.75 &&
    Math.abs(a.width - b.width) < 0.75 &&
    Math.abs(a.height - b.height) < 0.75 &&
    a.hasContent === b.hasContent
  );
}
