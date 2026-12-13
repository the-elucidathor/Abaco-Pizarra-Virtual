// OPT: 1.1 — Carga diferida de html-to-image y jspdf únicamente al exportar PNG/PDF
import type { CanvasObject, TableObject, WhiteboardProject } from '../types/whiteboard';
import { pxToMm } from './boardSizes';
import { ensureKatexLoaded, isKatexLoaded } from './katexLoader';
import type {
  PdfExportContext,
  PdfRasterCaptureHelper,
  PdfRasterCaptureOptions,
  PdfRasterCaptureResult,
} from './pdfVectorExporter';
import {
  doesRowMatchTableFilters,
  evaluateCellConditionalStyle,
  normalizarTabla,
} from './tableUtils';
import { APP_VERSION } from '../version';

export type { PdfExportContext };

// V1.11.10-perf: Cachea promesas de módulos dinámicos para evitar re-resoluciones en exportaciones repetidas
let cachedHtmlToImageModPromise: Promise<typeof import('html-to-image')> | null = null;
let cachedJsPdfPromise: Promise<typeof import('jspdf').jsPDF> | null = null;
let cachedPdfVectorExporterPromise: Promise<typeof import('./pdfVectorExporter')> | null = null;

function loadHtmlToImage() {
  if (!cachedHtmlToImageModPromise) {
    cachedHtmlToImageModPromise = import('html-to-image').catch((err) => {
      cachedHtmlToImageModPromise = null;
      throw err;
    });
  }
  return cachedHtmlToImageModPromise;
}

async function loadToPng() {
  const mod = await loadHtmlToImage();
  return mod.toPng;
}

function loadJsPDF() {
  if (!cachedJsPdfPromise) {
    cachedJsPdfPromise = import('jspdf')
      .then((mod) => mod.jsPDF)
      .catch((err) => {
        cachedJsPdfPromise = null;
        throw err;
      });
  }
  return cachedJsPdfPromise;
}

function loadPdfVectorExporter() {
  if (!cachedPdfVectorExporterPromise) {
    cachedPdfVectorExporterPromise = import('./pdfVectorExporter').catch((err) => {
      cachedPdfVectorExporterPromise = null;
      throw err;
    });
  }
  return cachedPdfVectorExporterPromise;
}

// V1.11.10-perf: Caché transversal de fuentes embebidas CSS para no re-descargar/codificar WOFF2 en cada exportación
let cachedFontEmbedCssKey = '';
let cachedFontEmbedCssPromise: Promise<string | undefined> | null = null;

function getFontCssCacheSignature(): string {
  if (typeof document === 'undefined') return 'no-dom';
  const fontsCount = document.fonts ? document.fonts.size : 0;
  const sheetsCount = document.styleSheets ? document.styleSheets.length : 0;
  return `${fontsCount}:${sheetsCount}:${isKatexLoaded() ? 1 : 0}`;
}

async function getSharedFontEmbedCSS(stageElement: HTMLElement): Promise<string | undefined> {
  const sig = getFontCssCacheSignature();
  if (cachedFontEmbedCssPromise && cachedFontEmbedCssKey === sig) {
    return cachedFontEmbedCssPromise;
  }
  cachedFontEmbedCssKey = sig;
  cachedFontEmbedCssPromise = loadHtmlToImage()
    .then((mod) =>
      typeof mod.getFontEmbedCSS === 'function' ? mod.getFontEmbedCSS(stageElement) : undefined
    )
    .catch(() => {
      if (cachedFontEmbedCssKey === sig) {
        cachedFontEmbedCssPromise = null;
      }
      return undefined;
    });
  return cachedFontEmbedCssPromise;
}

// V1.11.10-perf: Cede brevemente el hilo principal entre lotes u hojas para mantener fluida la interfaz
function yieldToMainThread(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export type ExportBackgroundMode = 'board' | 'transparent' | 'white';

export interface ExportCaptureOptions {
  excludeFrame?: boolean;
}

function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function hideNodesBySelector(
  root: HTMLElement,
  selector: string
): { el: SVGElement | HTMLElement; prevDisplay: string }[] {
  const hidden: { el: SVGElement | HTMLElement; prevDisplay: string }[] = [];
  root.querySelectorAll(selector).forEach((node) => {
    if (node instanceof HTMLElement || node instanceof SVGElement) {
      hidden.push({ el: node, prevDisplay: node.style.display });
      node.style.display = 'none';
    }
  });
  return hidden;
}

function restoreHiddenNodes(
  hidden: { el: SVGElement | HTMLElement; prevDisplay: string }[]
): void {
  for (const item of hidden) {
    item.el.style.display = item.prevDisplay;
  }
}

// Adapta temporalmente colores del papel, patrón y marco para exportar en "Fondo blanco sólido" legible desde cualquier tema
function applyWhiteSheetPalette(root: HTMLElement): () => void {
  const restores: (() => void)[] = [];
  const saveStyleProp = (el: HTMLElement | SVGElement, prop: string, val: string) => {
    const prevVal = el.style.getPropertyValue(prop);
    const prevPri = el.style.getPropertyPriority(prop);
    el.style.setProperty(prop, val, 'important');
    restores.push(() => {
      if (prevVal) el.style.setProperty(prop, prevVal, prevPri);
      else el.style.removeProperty(prop);
    });
  };
  const saveAttr = (el: Element, attr: string, val: string) => {
    const prev = el.getAttribute(attr);
    el.setAttribute(attr, val);
    restores.push(() => {
      if (prev === null) el.removeAttribute(attr);
      else el.setAttribute(attr, prev);
    });
  };

  root.querySelectorAll('[data-export-role]').forEach((node) => {
    const role = node.getAttribute('data-export-role');
    if (role === 'sheet-bg' && node instanceof HTMLElement) {
      saveStyleProp(node, 'background-color', '#ffffff');
      saveStyleProp(node, 'box-shadow', 'none');
    } else if (role === 'grid-stroke') {
      saveAttr(node, 'stroke', 'rgba(15, 23, 42, 0.14)');
    } else if (role === 'lined-stroke') {
      saveAttr(node, 'stroke', 'rgba(37, 99, 235, 0.22)');
    } else if (role === 'dot-fill') {
      saveAttr(node, 'fill', 'rgba(15, 23, 42, 0.28)');
    } else if (role === 'frame-stroke') {
      saveAttr(node, 'stroke', 'rgba(15, 23, 42, 0.34)');
    } else if (role === 'axis-stroke') {
      saveAttr(node, 'stroke', 'rgba(15, 23, 42, 0.50)');
    } else if (role === 'axis-text') {
      saveAttr(node, 'fill', '#334155');
    }
  });

  return () => {
    for (let i = restores.length - 1; i >= 0; i -= 1) {
      restores[i]();
    }
  };
}

// Oculta temporalmente los subrayados ortográficos de CSS Custom Highlight API durante exportación
function suspendSpellHighlightsForExport(): () => void {
  try {
    const cssObj = typeof CSS !== 'undefined' ? (CSS as unknown as { highlights?: Map<string, unknown> }) : null;
    const registry = cssObj?.highlights;
    if (!registry || !registry.has('abaco-spell-error')) return () => {};
    const saved = registry.get('abaco-spell-error');
    registry.delete('abaco-spell-error');
    return () => {
      try {
        if (saved !== undefined) registry.set('abaco-spell-error', saved);
      } catch {
        // Ignorar si ya no aplica
      }
    };
  } catch {
    return () => {};
  }
}

// OPT: 2.3 & V1.11.10-perf: Prepara sesión única de captura (KaTeX, fuentes, --abaco-eq-ss 1x) sin esperas redundantes
async function beginCanvasExportCapture(stageElement?: HTMLElement): Promise<() => void> {
  if (typeof window === 'undefined') return () => {};
  let worldLayer: HTMLElement | null = null;
  let prevEqSs = '';
  let waitedAsyncAsset = false;

  try {
    if (!isKatexLoaded()) {
      waitedAsyncAsset = true;
      await ensureKatexLoaded();
    }

    if (stageElement) {
      worldLayer = stageElement.matches('[data-world-layer="true"]')
        ? stageElement
        : (stageElement.querySelector('[data-world-layer="true"]') as HTMLElement | null);
      if (worldLayer) {
        prevEqSs = worldLayer.style.getPropertyValue('--abaco-eq-ss');
        if (prevEqSs && prevEqSs !== '1') {
          // V1.11.10-perf: Normaliza --abaco-eq-ss a 1 una sola vez por exportación (evita reflows por objeto)
          worldLayer.style.setProperty('--abaco-eq-ss', '1');
        }
      }
    }

    window.dispatchEvent(new CustomEvent('abaco:export-state', { detail: { exporting: true } }));

    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fontSet && 'ready' in fontSet && fontSet.status !== 'loaded') {
      waitedAsyncAsset = true;
      await Promise.race([
        fontSet.ready.then(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 800)),
      ]);
    }

    await new Promise<void>((resolve) => {
      if (waitedAsyncAsset) {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      } else {
        requestAnimationFrame(() => resolve());
      }
    });
  } catch {
    // Ignorar en entornos sin DOM completo
  }

  return () => {
    try {
      if (worldLayer && prevEqSs && prevEqSs !== '1') {
        worldLayer.style.setProperty('--abaco-eq-ss', prevEqSs);
      }
      window.dispatchEvent(new CustomEvent('abaco:export-state', { detail: { exporting: false } }));
    } catch {
      // Ignorar
    }
  };
}

async function captureStagePng(
  element: HTMLElement,
  pixelRatio: number,
  backgroundMode: ExportBackgroundMode,
  options: ExportCaptureOptions = {}
): Promise<string> {
  const endExportCapture = await beginCanvasExportCapture(element);
  const prevBg = element.style.getPropertyValue('background-color');
  const prevBgPriority = element.style.getPropertyPriority('background-color');
  const hideBg = backgroundMode === 'transparent';
  const hideFrame = hideBg || Boolean(options.excludeFrame);

  const hiddenBgNodes = hideBg ? hideNodesBySelector(element, '[data-board-background="true"]') : [];
  const hiddenFrameNodes = hideFrame ? hideNodesBySelector(element, '[data-board-frame="true"]') : [];
  const restoreWhitePalette =
    backgroundMode === 'white' ? applyWhiteSheetPalette(element) : () => {};

  const computedBg =
    backgroundMode === 'board'
      ? getComputedStyle(element).backgroundColor || '#ffffff'
      : '#ffffff';

  if (backgroundMode === 'transparent') {
    element.style.setProperty('background-color', 'transparent', 'important');
  } else if (backgroundMode === 'white') {
    element.style.setProperty('background-color', '#ffffff', 'important');
  }

  const restoreHighlights = suspendSpellHighlightsForExport();
  try {
    const [toPng, fontEmbedCSS] = await Promise.all([
      loadToPng(),
      getSharedFontEmbedCSS(element),
    ]);
    return await toPng(element, {
      pixelRatio,
      backgroundColor: backgroundMode === 'transparent' ? undefined : computedBg,
      ...(fontEmbedCSS !== undefined ? { fontEmbedCSS } : {}),
      style:
        backgroundMode === 'transparent'
          ? { backgroundColor: 'transparent', background: 'transparent' }
          : { backgroundColor: computedBg },
      filter: (node) => {
        if (node instanceof Element) {
          if (node.getAttribute('data-export-ignore') === 'true') {
            return false;
          }
          if (hideBg && node.getAttribute('data-board-background') === 'true') {
            return false;
          }
          if (hideFrame && node.getAttribute('data-board-frame') === 'true') {
            return false;
          }
        }
        return true;
      },
    });
  } finally {
    restoreHighlights();
    restoreWhitePalette();
    if (prevBg) {
      element.style.setProperty('background-color', prevBg, prevBgPriority);
    } else {
      element.style.removeProperty('background-color');
    }
    restoreHiddenNodes(hiddenFrameNodes);
    restoreHiddenNodes(hiddenBgNodes);
    endExportCapture();
  }
}

// V1.11.10-perf: Prepara una sola vez el lienzo para capturar una o múltiples hojas fijas en PNG
async function withPreparedFixedPageStage<T>(
  stageElement: HTMLElement,
  backgroundMode: ExportBackgroundMode,
  runner: (ctx: {
    worldLayer: HTMLElement;
    worldSheetRoot: HTMLElement | null;
    sheetBg: string;
    hideBg: boolean;
    toPng: Awaited<ReturnType<typeof loadToPng>>;
    fontEmbedCSS: string | undefined;
  }) => Promise<T>
): Promise<T> {
  const endExportCapture = await beginCanvasExportCapture(stageElement);
  const worldLayer =
    (stageElement.querySelector('[data-world-layer="true"]') as HTMLElement | null) ||
    stageElement;
  const worldSheetRoot = worldLayer.querySelector(
    '[data-world-sheet-root="true"]'
  ) as HTMLElement | null;
  const prevSheetRootTransform = worldSheetRoot ? worldSheetRoot.style.transform : '';

  const pageSheet = worldLayer.querySelector('[data-board-background="true"]') as HTMLElement | null;
  const sheetBg =
    backgroundMode === 'board'
      ? (pageSheet && getComputedStyle(pageSheet).backgroundColor) ||
        getComputedStyle(stageElement).backgroundColor ||
        '#ffffff'
      : '#ffffff';

  const hideBg = backgroundMode === 'transparent';
  const hiddenBgNodes = hideBg ? hideNodesBySelector(worldLayer, '[data-board-background="true"]') : [];
  const hiddenFrameNodes = hideBg ? hideNodesBySelector(worldLayer, '[data-board-frame="true"]') : [];
  const restoreWhitePalette =
    backgroundMode === 'white' ? applyWhiteSheetPalette(worldLayer) : () => {};

  const restoreHighlights = suspendSpellHighlightsForExport();
  try {
    const [toPng, fontEmbedCSS] = await Promise.all([
      loadToPng(),
      getSharedFontEmbedCSS(stageElement),
    ]);
    return await runner({
      worldLayer,
      worldSheetRoot,
      sheetBg,
      hideBg,
      toPng,
      fontEmbedCSS,
    });
  } finally {
    if (worldSheetRoot) {
      worldSheetRoot.style.transform = prevSheetRootTransform;
    }
    restoreHighlights();
    restoreWhitePalette();
    restoreHiddenNodes(hiddenFrameNodes);
    restoreHiddenNodes(hiddenBgNodes);
    endExportCapture();
  }
}

async function capturePreparedFixedPagePng(
  ctx: {
    worldLayer: HTMLElement;
    worldSheetRoot: HTMLElement | null;
    sheetBg: string;
    hideBg: boolean;
    toPng: Awaited<ReturnType<typeof loadToPng>>;
    fontEmbedCSS: string | undefined;
  },
  pageWidth: number,
  pageHeight: number,
  pixelRatio: number,
  backgroundMode: ExportBackgroundMode,
  sheetY = 0
): Promise<string> {
  if (ctx.worldSheetRoot) {
    ctx.worldSheetRoot.style.transform = sheetY !== 0 ? `translateY(${-sheetY}px)` : '';
  }
  return ctx.toPng(ctx.worldLayer, {
    width: pageWidth,
    height: pageHeight,
    pixelRatio,
    backgroundColor: backgroundMode === 'transparent' ? undefined : ctx.sheetBg,
    ...(ctx.fontEmbedCSS !== undefined ? { fontEmbedCSS: ctx.fontEmbedCSS } : {}),
    style: {
      transform: 'none',
      transformOrigin: 'top left',
      left: '0px',
      top: '0px',
      width: `${pageWidth}px`,
      height: `${pageHeight}px`,
      overflow: 'hidden',
      backgroundColor: backgroundMode === 'transparent' ? 'transparent' : ctx.sheetBg,
      background: backgroundMode === 'transparent' ? 'transparent' : ctx.sheetBg,
    },
    filter: (node) => {
      if (node instanceof Element) {
        if (node.getAttribute('data-export-ignore') === 'true') {
          return false;
        }
        if (ctx.hideBg && node.getAttribute('data-board-background') === 'true') {
          return false;
        }
        if (ctx.hideBg && node.getAttribute('data-board-frame') === 'true') {
          return false;
        }
      }
      return true;
    },
  });
}

async function captureFixedPagePng(
  stageElement: HTMLElement,
  pageWidth: number,
  pageHeight: number,
  pixelRatio: number,
  backgroundMode: ExportBackgroundMode,
  sheetY = 0
): Promise<string> {
  return withPreparedFixedPageStage(stageElement, backgroundMode, (ctx) =>
    capturePreparedFixedPagePng(ctx, pageWidth, pageHeight, pixelRatio, backgroundMode, sheetY)
  );
}

async function cropCapturedPng(
  fullDataUrl: string,
  cropRect: { x: number; y: number; width: number; height: number },
  pixelRatio: number,
  backgroundMode: ExportBackgroundMode
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = (e) => reject(e);
    img.src = fullDataUrl;
  });

  const canvas = document.createElement('canvas');
  const sx = Math.max(0, Math.round(cropRect.x * pixelRatio));
  const sy = Math.max(0, Math.round(cropRect.y * pixelRatio));
  const sw = Math.max(10, Math.min(img.width - sx, Math.round(cropRect.width * pixelRatio)));
  const sh = Math.max(10, Math.min(img.height - sy, Math.round(cropRect.height * pixelRatio)));

  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Error al crear canvas de recorte');

  try {
    if (backgroundMode !== 'transparent') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sw, sh);
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: sw / pixelRatio,
      height: sh / pixelRatio,
    };
  } finally {
    // OPT: 1.4 — Libera el búfer del canvas de recorte
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportElementToPng(
  element: HTMLElement,
  filename: string,
  pixelRatio = 2,
  backgroundMode: ExportBackgroundMode = 'board',
  options?: ExportCaptureOptions
): Promise<string> {
  const dataUrl = await captureStagePng(element, pixelRatio, backgroundMode, options);
  downloadDataUrl(dataUrl, filename);
  return dataUrl;
}

export async function exportFixedPageToPng(
  stageElement: HTMLElement,
  pageWidth: number,
  pageHeight: number,
  filename: string,
  pixelRatio = 2,
  backgroundMode: ExportBackgroundMode = 'board',
  sheetY = 0
): Promise<string> {
  const dataUrl = await captureFixedPagePng(
    stageElement,
    pageWidth,
    pageHeight,
    pixelRatio,
    backgroundMode,
    sheetY
  );
  downloadDataUrl(dataUrl, filename);
  return dataUrl;
}

export async function exportFixedSheetsToPng(
  stageElement: HTMLElement,
  pageWidth: number,
  pageHeight: number,
  sheetYs: number[],
  filename: string,
  pixelRatio = 2,
  backgroundMode: ExportBackgroundMode = 'board'
): Promise<string> {
  const targets = sheetYs.length > 0 ? sheetYs : [0];
  if (targets.length === 1) {
    return exportFixedPageToPng(
      stageElement,
      pageWidth,
      pageHeight,
      filename,
      pixelRatio,
      backgroundMode,
      targets[0]
    );
  }

  const gapPx = 24;
  const rawTotalH = targets.length * pageHeight + (targets.length - 1) * gapPx;
  const maxCanvasDim = 28000;
  const effectiveRatio = Math.min(
    pixelRatio,
    maxCanvasDim / Math.max(1, rawTotalH),
    maxCanvasDim / Math.max(1, pageWidth)
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(pageWidth * effectiveRatio));
  canvas.height = Math.max(1, Math.round(rawTotalH * effectiveRatio));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return exportFixedPageToPng(
      stageElement,
      pageWidth,
      pageHeight,
      filename,
      pixelRatio,
      backgroundMode,
      targets[0]
    );
  }

  try {
    if (backgroundMode !== 'transparent') {
      ctx.fillStyle = backgroundMode === 'white' ? '#f8fafc' : '#e2e8f0';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const sheetPixelH = Math.round(pageHeight * effectiveRatio);
    const gapPixelH = Math.round(gapPx * effectiveRatio);

    await withPreparedFixedPageStage(stageElement, backgroundMode, async (prepCtx) => {
      for (let i = 0; i < targets.length; i += 1) {
        if (i > 0) await yieldToMainThread();
        const sheetDataUrl = await capturePreparedFixedPagePng(
          prepCtx,
          pageWidth,
          pageHeight,
          effectiveRatio,
          backgroundMode,
          targets[i]
        );
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = (err) => reject(err);
          img.src = sheetDataUrl;
        });
        const destY = i * (sheetPixelH + gapPixelH);
        ctx.drawImage(img, 0, destY, canvas.width, sheetPixelH);
      }
    });

    const combinedUrl = canvas.toDataURL('image/png');
    downloadDataUrl(combinedUrl, filename);
    return combinedUrl;
  } finally {
    // OPT: 1.4 — Libera el búfer del canvas combinado
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportCroppedRegionToPng(
  element: HTMLElement,
  cropRect: { x: number; y: number; width: number; height: number },
  filename: string,
  pixelRatio = 2,
  backgroundMode: ExportBackgroundMode = 'board',
  options?: ExportCaptureOptions
): Promise<string> {
  const fullDataUrl = await captureStagePng(element, pixelRatio, backgroundMode, options);
  const { dataUrl } = await cropCapturedPng(fullDataUrl, cropRect, pixelRatio, backgroundMode);
  downloadDataUrl(dataUrl, filename);
  return dataUrl;
}

// V1.11.10-11 & V1.11.10-perf: Sobremuestreo adaptativo según tipo y tamaño tipográfico para nitidez alta sin pixelado ni exceso de píxeles
export function computePdfFallbackPixelRatio(
  objType: CanvasObject['type'],
  widthPx: number,
  heightPx: number,
  requestedScale: number,
  fontSize?: number
): number {
  const safeScale = Math.max(1, Number.isFinite(requestedScale) ? requestedScale : 2);
  const maxSide = Math.max(1, widthPx, heightPx);
  let targetRatio: number;
  let maxDim: number;

  if (objType === 'equation') {
    const baseTarget = Math.min(8, Math.max(6, safeScale * 3));
    // V1.11.10-perf: Ecuaciones grandes (>18px) mantienen >=140px de altura de glifo sin sobre-muestrear de más
    targetRatio =
      typeof fontSize === 'number' && fontSize > 18
        ? Math.max(3.5, Math.min(baseTarget, baseTarget * (20 / fontSize)))
        : baseTarget;
    maxDim = 4096;
  } else if (objType === 'text' || objType === 'dimension') {
    targetRatio = Math.min(6, Math.max(4, safeScale * 2));
    maxDim = 3600;
  } else if (objType === 'table') {
    targetRatio = Math.min(5, Math.max(3.5, safeScale * 1.75));
    maxDim = 3600;
  } else {
    targetRatio = Math.min(4, Math.max(2.5, safeScale * 1.5));
    maxDim = 3200;
  }

  return Math.max(1, Math.min(targetRatio, maxDim / maxSide));
}

// V1.11.9-16 & V1.11.10-perf: Captura raster selectiva con índice DOM O(1), deduplicación de fórmulas idénticas y fuentes compartidas
function createPdfRasterCaptureHelper(
  stageElement: HTMLElement,
  pixelRatio: number
): PdfRasterCaptureHelper {
  const cache = new Map<string, PdfRasterCaptureResult>();
  const formulaCache = new Map<string, PdfRasterCaptureResult>();
  const inFlight = new Map<string, Promise<PdfRasterCaptureResult | null>>();
  const formulaInFlight = new Map<string, Promise<PdfRasterCaptureResult | null>>();
  let domIndex: Map<string, HTMLElement> | null = null;
  let warmResourcesPromise: Promise<[typeof import('html-to-image'), string | undefined]> | null =
    null;

  const getWarmResources = () => {
    if (!warmResourcesPromise) {
      warmResourcesPromise = Promise.all([
        loadHtmlToImage(),
        getSharedFontEmbedCSS(stageElement),
      ]);
    }
    return warmResourcesPromise;
  };

  const getDomElement = (id: string): HTMLElement | null => {
    if (!domIndex) {
      domIndex = new Map<string, HTMLElement>();
      stageElement
        .querySelectorAll<HTMLElement>('[data-canvas-obj-id], [data-object-id]')
        .forEach((node) => {
          const cid =
            node.getAttribute('data-canvas-obj-id') || node.getAttribute('data-object-id');
          if (cid && !domIndex!.has(cid)) {
            domIndex!.set(cid, node);
          }
        });
    }
    const found = domIndex.get(id);
    if (found && found.isConnected) return found;
    const escapedId = CSS.escape(id);
    const direct = (stageElement.querySelector(`[data-canvas-obj-id="${escapedId}"]`) ||
      stageElement.querySelector(`[data-object-id="${escapedId}"]`)) as HTMLElement | null;
    if (direct) domIndex.set(id, direct);
    return direct;
  };

  return {
    getDomElement,
    prewarmResources: async () => {
      await getWarmResources();
    },
    captureObjectFallback: (
      obj: CanvasObject,
      options?: PdfRasterCaptureOptions
    ): Promise<PdfRasterCaptureResult | null> => {
      const colorOverride = options?.colorOverride;
      const cacheKey = colorOverride ? `${obj.id}::${colorOverride}` : obj.id;
      const cached = cache.get(cacheKey);
      if (cached) return Promise.resolve(cached);

      const pending = inFlight.get(cacheKey);
      if (pending) return pending;

      const el = getDomElement(obj.id);
      if (!el) return Promise.resolve(null);

      // Si no se normalizó aún a 1 en sesión, solo ajusta si difiere
      const worldLayer = el.closest('[data-world-layer="true"]') as HTMLElement | null;
      const prevEqSs = worldLayer ? worldLayer.style.getPropertyValue('--abaco-eq-ss') : '';
      const didTouchEqSs = Boolean(worldLayer && prevEqSs && prevEqSs !== '1');
      if (didTouchEqSs && worldLayer) {
        worldLayer.style.setProperty('--abaco-eq-ss', '1');
      }

      const baseW = Math.max(10, el.offsetWidth || obj.width);
      const baseH = Math.max(10, el.offsetHeight || obj.height);
      let padL = 0;
      let padR = 0;
      let padT = 0;
      let padB = 0;

      // V1.11.9-16: Amplía el marco de captura por lado sin mover ni re-centrar la caja base (baseW x baseH)
      if (
        obj.type === 'equation' &&
        obj.backgroundColor === 'transparent' &&
        Math.abs(obj.rotation || 0) <= 0.25
      ) {
        const elRect = el.getBoundingClientRect();
        if (elRect.width > 1 && elRect.height > 1) {
          const sx = elRect.width / baseW;
          const sy = elRect.height / baseH;
          const baseNodes = el.querySelectorAll<HTMLElement>('.katex-html > .base');
          const fallbackEl = (el.querySelector('.katex-html') ||
            el.querySelector('[data-tight-content="eq"]')) as HTMLElement | null;
          const targets =
            baseNodes.length > 0 ? Array.from(baseNodes) : fallbackEl ? [fallbackEl] : [];
          let minL = elRect.left;
          let maxR = elRect.right;
          let minT = elRect.top;
          let maxB = elRect.bottom;
          for (const node of targets) {
            const r = node.getBoundingClientRect();
            if (r.width <= 0 && r.height <= 0) continue;
            if (r.left < minL) minL = r.left;
            if (r.right > maxR) maxR = r.right;
            if (r.top < minT) minT = r.top;
            if (r.bottom > maxB) maxB = r.bottom;
          }
          if (fallbackEl && fallbackEl.scrollWidth > baseW + 2) {
            const estRight = elRect.left + fallbackEl.scrollWidth * sx;
            if (estRight > maxR) maxR = estRight;
          }
          const tolPx = 1.5;
          if (elRect.left - minL > tolPx) {
            padL = Math.min(160, Math.ceil((elRect.left - minL) / sx) + 3);
          }
          if (maxR - elRect.right > tolPx) {
            padR = Math.min(160, Math.ceil((maxR - elRect.right) / sx) + 3);
          }
          if (elRect.top - minT > tolPx) {
            padT = Math.min(120, Math.ceil((elRect.top - minT) / sy) + 3);
          }
          if (maxB - elRect.bottom > tolPx) {
            padB = Math.min(120, Math.ceil((maxB - elRect.bottom) / sy) + 3);
          }
        }
      }

      const widthPx = baseW + padL + padR;
      const heightPx = baseH + padT + padB;
      const hasPad = padL > 0 || padR > 0 || padT > 0 || padB > 0;

      // V1.11.10-perf: Deduplicación de ecuaciones idénticas (mismo LaTeX, estilo, caja y recorte)
      let eqContentKey: string | null = null;
      if (obj.type === 'equation') {
        const effColor = colorOverride || obj.color;
        eqContentKey = `eq:${obj.fontSize}:${effColor}:${obj.backgroundColor}:${baseW}x${baseH}:${padL},${padR},${padT},${padB}:${obj.latex}`;
        const dupCached = formulaCache.get(eqContentKey);
        if (dupCached) {
          if (didTouchEqSs && worldLayer) {
            worldLayer.style.setProperty('--abaco-eq-ss', prevEqSs);
          }
          cache.set(cacheKey, dupCached);
          return Promise.resolve(dupCached);
        }
        const dupPending = formulaInFlight.get(eqContentKey);
        if (dupPending) {
          if (didTouchEqSs && worldLayer) {
            worldLayer.style.setProperty('--abaco-eq-ss', prevEqSs);
          }
          const chained = dupPending.then((res) => {
            if (res) cache.set(cacheKey, res);
            return res;
          });
          inFlight.set(cacheKey, chained);
          return chained;
        }
      }

      const task = (async (): Promise<PdfRasterCaptureResult | null> => {
        const katexNode =
          obj.type === 'equation'
            ? (el.querySelector('.katex-canvas-node') as HTMLElement | null)
            : null;
        const prevNodeColor = katexNode ? katexNode.style.color : '';
        if (colorOverride && katexNode) {
          katexNode.style.color = colorOverride;
        }

        try {
          const [mod, fontEmbedCSS] = await getWarmResources();
          const capturePixelRatio = computePdfFallbackPixelRatio(
            obj.type,
            widthPx,
            heightPx,
            pixelRatio,
            obj.type === 'equation' ? obj.fontSize : undefined
          );
          const dataUrl = await mod.toPng(el, {
            pixelRatio: capturePixelRatio,
            width: widthPx,
            height: heightPx,
            backgroundColor: undefined,
            ...(fontEmbedCSS !== undefined ? { fontEmbedCSS } : {}),
            style: {
              position: 'static',
              left: '0px',
              top: '0px',
              margin: '0px',
              boxSizing: hasPad ? 'content-box' : 'border-box',
              width: `${baseW}px`,
              height: `${baseH}px`,
              minWidth: '0px',
              maxWidth: 'none',
              minHeight: '0px',
              maxHeight: 'none',
              padding: hasPad ? `${padT}px ${padR}px ${padB}px ${padL}px` : '0px',
              transform: 'none',
              opacity: '1',
              textRendering: 'geometricPrecision',
            },
            filter: (node) => {
              if (node instanceof Element && node.getAttribute('data-export-ignore') === 'true') {
                return false;
              }
              return true;
            },
          });
          if (!dataUrl || !dataUrl.startsWith('data:image/')) {
            return null;
          }
          const entry: PdfRasterCaptureResult = {
            dataUrl,
            widthPx,
            heightPx,
            offsetX: -padL,
            offsetY: -padT,
            cacheAlias: eqContentKey || cacheKey,
          };
          cache.set(cacheKey, entry);
          if (eqContentKey) {
            formulaCache.set(eqContentKey, entry);
          }
          return entry;
        } catch {
          return null;
        } finally {
          if (colorOverride && katexNode) {
            katexNode.style.color = prevNodeColor;
          }
          if (didTouchEqSs && worldLayer) {
            worldLayer.style.setProperty('--abaco-eq-ss', prevEqSs);
          }
          inFlight.delete(cacheKey);
          if (eqContentKey) {
            formulaInFlight.delete(eqContentKey);
          }
        }
      })();

      inFlight.set(cacheKey, task);
      if (eqContentKey) {
        formulaInFlight.set(eqContentKey, task);
      }
      return task;
    },
  };
}

export async function exportElementToPdf(
  element: HTMLElement,
  filename: string,
  cropRect?: { x: number; y: number; width: number; height: number },
  backgroundMode: ExportBackgroundMode = 'board',
  pixelRatio = 2,
  options?: ExportCaptureOptions,
  pdfContext?: PdfExportContext
): Promise<void> {
  // V1.11.9-16: Exportación PDF híbrida (vectores + texto seleccionable) cuando se dispone del estado del tablero
  if (pdfContext?.board) {
    const endExportCapture = await beginCanvasExportCapture(element);
    const restoreHighlights = suspendSpellHighlightsForExport();
    try {
      const [{ renderBoardPageToVectorPdf }, JsPDF] = await Promise.all([
        loadPdfVectorExporter(),
        loadJsPDF(),
      ]);
      const { panX, panY, zoom } = pdfContext.board.viewport;
      const safeZoom = Math.max(0.05, zoom || 1);
      const stageW = element.clientWidth || 1200;
      const stageH = element.clientHeight || 800;

      const vpWidthCss = cropRect ? Math.max(40, cropRect.width) : Math.max(120, stageW);
      const vpHeightCss = cropRect ? Math.max(40, cropRect.height) : Math.max(120, stageH);
      const worldOriginX = cropRect ? (cropRect.x - panX) / safeZoom : -panX / safeZoom;
      const worldOriginY = cropRect ? (cropRect.y - panY) / safeZoom : -panY / safeZoom;
      const worldW = vpWidthCss / safeZoom;
      const worldH = vpHeightCss / safeZoom;
      const widthMm = pxToMm(vpWidthCss);
      const heightMm = pxToMm(vpHeightCss);
      const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';

      const pdf = new JsPDF({
        orientation,
        unit: 'mm',
        format: [widthMm, heightMm],
        compress: true,
      });
      const captureHelper = createPdfRasterCaptureHelper(element, pixelRatio);
      await renderBoardPageToVectorPdf(
        pdf,
        pdfContext,
        {
          worldOriginX,
          worldOriginY,
          worldW,
          worldH,
          widthMm,
          heightMm,
          scalePxToMm: widthMm / worldW,
          isFixedPage: false,
          excludeFrame: Boolean(options?.excludeFrame),
        },
        backgroundMode,
        captureHelper
      );
      pdf.save(filename);
      return;
    } finally {
      restoreHighlights();
      endExportCapture();
    }
  }

  const fullDataUrl = await captureStagePng(element, pixelRatio, backgroundMode, options);

  let finalDataUrl = fullDataUrl;
  let width = element.clientWidth || 1200;
  let height = element.clientHeight || 800;

  if (cropRect) {
    const cropped = await cropCapturedPng(fullDataUrl, cropRect, pixelRatio, backgroundMode);
    finalDataUrl = cropped.dataUrl;
    width = cropped.width;
    height = cropped.height;
  } else {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) => reject(e);
      img.src = fullDataUrl;
    });
    width = img.width / pixelRatio;
    height = img.height / pixelRatio;
  }

  const orientation = width >= height ? 'landscape' : 'portrait';
  const pageW = Math.max(120, width);
  const pageH = Math.max(120, height);
  const widthMm = pxToMm(pageW);
  const heightMm = pxToMm(pageH);
  const JsPDF = await loadJsPDF();
  const pdf = new JsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
  });
  pdf.addImage(finalDataUrl, 'PNG', 0, 0, widthMm, heightMm);
  pdf.save(filename);
}

export async function exportFixedPageToPdf(
  stageElement: HTMLElement,
  pageWidth: number,
  pageHeight: number,
  filename: string,
  backgroundMode: ExportBackgroundMode = 'board',
  pixelRatio = 2,
  sheetY = 0,
  pdfContext?: PdfExportContext
): Promise<void> {
  return exportFixedSheetsToPdf(
    stageElement,
    pageWidth,
    pageHeight,
    [sheetY],
    filename,
    backgroundMode,
    pixelRatio,
    pdfContext
  );
}

export async function exportFixedSheetsToPdf(
  stageElement: HTMLElement,
  pageWidth: number,
  pageHeight: number,
  sheetYs: number[],
  filename: string,
  backgroundMode: ExportBackgroundMode = 'board',
  pixelRatio = 2,
  pdfContext?: PdfExportContext
): Promise<void> {
  const targets = sheetYs.length > 0 ? sheetYs : [0];
  const orientation = pageWidth >= pageHeight ? 'landscape' : 'portrait';
  // Convierte CSS px (96 DPI) a mm exactos para que Carta/Oficio/etc. coincida 1:1 en papel
  const widthMm = pxToMm(pageWidth);
  const heightMm = pxToMm(pageHeight);

  // V1.11.9-16: Hojas fijas en PDF vectorial ligero con texto seleccionable y respaldo selectivo
  if (pdfContext?.board) {
    const endExportCapture = await beginCanvasExportCapture(stageElement);
    const restoreHighlights = suspendSpellHighlightsForExport();
    try {
      const [{ renderBoardPageToVectorPdf }, JsPDF] = await Promise.all([
        loadPdfVectorExporter(),
        loadJsPDF(),
      ]);
      const pdf = new JsPDF({
        orientation,
        unit: 'mm',
        format: [widthMm, heightMm],
        compress: true,
      });
      const captureHelper = createPdfRasterCaptureHelper(stageElement, pixelRatio);
      for (let i = 0; i < targets.length; i += 1) {
        if (i > 0) {
          await yieldToMainThread();
          pdf.addPage([widthMm, heightMm], orientation);
        }
        await renderBoardPageToVectorPdf(
          pdf,
          pdfContext,
          {
            worldOriginX: 0,
            worldOriginY: targets[i],
            worldW: pageWidth,
            worldH: pageHeight,
            widthMm,
            heightMm,
            scalePxToMm: pxToMm(1),
            isFixedPage: true,
            sheetIndex: i,
            totalSheets: targets.length,
          },
          backgroundMode,
          captureHelper
        );
      }
      pdf.save(filename);
      return;
    } finally {
      restoreHighlights();
      endExportCapture();
    }
  }

  const JsPDF = await loadJsPDF();
  const pdf = new JsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });

  await withPreparedFixedPageStage(stageElement, backgroundMode, async (prepCtx) => {
    for (let i = 0; i < targets.length; i += 1) {
      if (i > 0) await yieldToMainThread();
      const dataUrl = await capturePreparedFixedPagePng(
        prepCtx,
        pageWidth,
        pageHeight,
        pixelRatio,
        backgroundMode,
        targets[i]
      );
      if (i > 0) {
        pdf.addPage([widthMm, heightMm], orientation);
      }
      pdf.addImage(dataUrl, 'PNG', 0, 0, widthMm, heightMm, undefined, 'FAST');
    }
  });
  pdf.save(filename);
}

export async function copyElementAsPngToClipboard(
  element: HTMLElement,
  cropRect?: { x: number; y: number; width: number; height: number },
  pixelRatio = 2,
  backgroundMode: ExportBackgroundMode = 'board',
  options?: ExportCaptureOptions
): Promise<boolean> {
  try {
    const fullDataUrl = await captureStagePng(element, pixelRatio, backgroundMode, options);
    const dataUrl = cropRect
      ? (await cropCapturedPng(fullDataUrl, cropRect, pixelRatio, backgroundMode)).dataUrl
      : fullDataUrl;
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      window.dispatchEvent(new CustomEvent('abaco:system-clipboard-updated'));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function copyFixedPageAsPngToClipboard(
  stageElement: HTMLElement,
  pageWidth: number,
  pageHeight: number,
  pixelRatio = 2,
  backgroundMode: ExportBackgroundMode = 'board',
  sheetY = 0
): Promise<boolean> {
  try {
    const dataUrl = await captureFixedPagePng(
      stageElement,
      pageWidth,
      pageHeight,
      pixelRatio,
      backgroundMode,
      sheetY
    );
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      window.dispatchEvent(new CustomEvent('abaco:system-clipboard-updated'));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function downloadProjectFile(project: WhiteboardProject): Promise<void> {
  const json = JSON.stringify({ ...project, appVersion: APP_VERSION }, null, 2);
  const safeName = (project.name || 'proyecto').replace(/[^a-zA-Z0-9áéíóúñÁÉÍÓÚÑ _-]/g, '_');

  // Use native Windows dialog if running inside Electron desktop
  const win = window as unknown as {
    electronDesktop?: {
      isDesktop: boolean;
      savePizarraFile: (defaultName: string, jsonContent: string) => Promise<{ canceled: boolean }>;
    };
  };
  if (win.electronDesktop?.isDesktop) {
    await win.electronDesktop.savePizarraFile(`${safeName}.pizarra`, json);
    return;
  }

  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  downloadDataUrl(url, `${safeName}.pizarra`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseHexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex || typeof hex !== 'string') return fallback;
  const h = hex.trim();
  const m6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h);
  if (m6) {
    return [parseInt(m6[1], 16), parseInt(m6[2], 16), parseInt(m6[3], 16)];
  }
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(h);
  if (m3) {
    return [parseInt(m3[1] + m3[1], 16), parseInt(m3[2] + m3[2], 16), parseInt(m3[3] + m3[3], 16)];
  }
  return fallback;
}

// V1.11.16: Exportación vectorial directa de tabla (o rango) a PDF respetando orientación, márgenes y escala
export async function exportTableToPdf(
  rawTable: TableObject,
  filename: string
): Promise<void> {
  const table = normalizarTabla(rawTable);
  const cfg = table.printConfig || {
    orientation: 'portrait' as const,
    marginMm: 12,
    printArea: 'all' as const,
    scalingMode: 'fit-width' as const,
  };
  const orientation = cfg.orientation === 'landscape' ? 'landscape' : 'portrait';
  const marginMm = Math.max(0, Math.min(40, cfg.marginMm ?? 12));
  const JsPDF = await loadJsPDF();
  const pdf = new JsPDF({
    orientation,
    unit: 'mm',
    format: 'letter',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const printableW = Math.max(30, pageW - marginMm * 2);
  const printableH = Math.max(30, pageH - marginMm * 2);

  const hiddenCols = new Set(table.hiddenCols || []);
  const hiddenRows = new Set(table.hiddenRows || []);

  const rMin =
    cfg.printArea === 'range' && cfg.printRange
      ? Math.max(0, Math.min(table.rows - 1, cfg.printRange.r1))
      : 0;
  const rMax =
    cfg.printArea === 'range' && cfg.printRange
      ? Math.max(rMin, Math.min(table.rows - 1, cfg.printRange.r2))
      : table.rows - 1;
  const cMin =
    cfg.printArea === 'range' && cfg.printRange
      ? Math.max(0, Math.min(table.cols - 1, cfg.printRange.c1))
      : 0;
  const cMax =
    cfg.printArea === 'range' && cfg.printRange
      ? Math.max(cMin, Math.min(table.cols - 1, cfg.printRange.c2))
      : table.cols - 1;

  const visCols: number[] = [];
  for (let c = cMin; c <= cMax; c++) {
    if (!hiddenCols.has(c)) visCols.push(c);
  }
  const visRows: number[] = [];
  for (let r = rMin; r <= rMax; r++) {
    if (!hiddenRows.has(r) && doesRowMatchTableFilters(table, r)) {
      visRows.push(r);
    }
  }
  if (visCols.length === 0 || visRows.length === 0) {
    pdf.save(filename);
    return;
  }

  const totalPxW = visCols.reduce((s, c) => s + (table.colWidths[c] ?? 100), 0);
  const nativeWmm = pxToMm(totalPxW);
  const scale =
    cfg.scalingMode === 'fit-width' && nativeWmm > 0
      ? Math.min(1.5, printableW / nativeWmm)
      : 1;
  const pxToScaledMm = (px: number) => pxToMm(px) * scale;

  const colOffsetsMm: number[] = [0];
  let accW = 0;
  for (const c of visCols) {
    accW += pxToScaledMm(table.colWidths[c] ?? 100);
    colOffsetsMm.push(accW);
  }

  let cursorY = marginMm;
  if (table.name) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    pdf.text(table.name, marginMm, cursorY + 4);
    cursorY += 7;
  }

  for (let vr = 0; vr < visRows.length; vr++) {
    const r = visRows[vr];
    const rowHmm = Math.max(5, pxToScaledMm(table.rowHeights[r] ?? 32));
    if (cursorY + rowHmm > pageH - marginMm && vr > 0) {
      pdf.addPage();
      cursorY = marginMm;
    }

    for (let vc = 0; vc < visCols.length; vc++) {
      const c = visCols[vc];
      const cell = table.cells[r]?.[c];
      if (!cell || cell.mergedInto) continue;

      const x = marginMm + colOffsetsMm[vc];
      let w = colOffsetsMm[vc + 1] - colOffsetsMm[vc];
      const spanC = Math.max(1, cell.colSpan ?? 1);
      for (let dc = 1; dc < spanC && vc + dc < visCols.length; dc++) {
        w += colOffsetsMm[vc + dc + 1] - colOffsetsMm[vc + dc];
      }
      let h = rowHmm;
      const spanR = Math.max(1, cell.rowSpan ?? 1);
      for (let dr = 1; dr < spanR && vr + dr < visRows.length; dr++) {
        h += Math.max(5, pxToScaledMm(table.rowHeights[visRows[vr + dr]] ?? 32));
      }

      const cond = evaluateCellConditionalStyle(table, r, c);
      const isHdr = table.hasHeaderRow && r === 0;
      const fillHex =
        cond?.backgroundColor ||
        (cell.backgroundColor && cell.backgroundColor !== 'transparent'
          ? cell.backgroundColor
          : isHdr
          ? '#e2e8f0'
          : undefined);

      if (fillHex) {
        const rgb = parseHexToRgb(fillHex, [241, 245, 249]);
        pdf.setFillColor(rgb[0], rgb[1], rgb[2]);
        pdf.rect(x, cursorY, w, h, 'F');
      }

      if (table.showGridlines !== false) {
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.2);
        pdf.rect(x, cursorY, w, h, 'S');
      }

      const firstRun = cell.paragraphs?.[0]?.runs?.[0];
      const fsPx = firstRun?.fontSize ?? table.fontSize ?? 12;
      const bold = Boolean(cond?.bold ?? firstRun?.bold ?? isHdr);
      const italic = Boolean(firstRun?.italic);
      const textRgb = parseHexToRgb(cond?.textColor || firstRun?.color || table.color, [15, 23, 42]);
      const fontPt = Math.max(5, Math.min(28, fsPx * 0.75 * scale));

      pdf.setFont('helvetica', bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal');
      pdf.setFontSize(fontPt);
      pdf.setTextColor(textRgb[0], textRgb[1], textRgb[2]);

      const txt = cell.content || '';
      if (txt) {
        const lines = pdf.splitTextToSize(txt, Math.max(4, w - 2.5)) as string[];
        const align = cell.align === 'center' ? 'center' : cell.align === 'right' ? 'right' : 'left';
        const tx =
          align === 'center' ? x + w / 2 : align === 'right' ? x + w - 1.5 : x + 1.5;
        let ty = cursorY + Math.min(h - 1, fontPt * 0.42 + 1.5);
        for (const ln of lines) {
          if (ty > cursorY + h - 0.5) break;
          pdf.text(ln, tx, ty, { align });
          ty += fontPt * 0.42;
        }
      }
    }

    cursorY += rowHmm;
  }

  void printableH;
  pdf.save(filename);
}

