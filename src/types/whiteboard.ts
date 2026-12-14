export type ToolId =
  | 'select'
  | 'hand'
  | 'pen'
  | 'eraser'
  | 'text'
  | 'sticky'
  | 'shape'
  | 'line'
  | 'equation'
  | 'graph'
  | 'cut'
  | 'fill';

export type ShapeKind =
  | 'rectangle'
  | 'square'
  | 'triangle'
  | 'right-triangle'
  | 'right-trapezoid'
  | 'trapezoid'
  | 'parallelogram'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'polygon'
  | 'star'
  | 'circle'
  | 'ellipse'
  | 'rounded-rect'
  | 'semicircle'
  | 'sector'
  | 'arc'
  | 'curve'
  | 'polyline'
  | 'cube'
  | 'cube-wire'
  | 'cylinder'
  | 'oblique-prism'
  | 'square-pyramid'
  | 'cone'
  | 'sphere'
  | 'tetrahedron'
  | 'triangular-prism'
  | 'hex-pyramid'
  | 'hex-prism'
  | 'octahedron'
  | 'frustum-pyramid'
  | 'frustum-cone'
  | 'custom-polygon';

export type LineKind =
  | 'line'
  | 'segment'
  | 'dashed-line'
  | 'arrow'
  | 'double-arrow'
  | 'vector'
  | 'connector'
  | 'orthogonal';

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';

export type BackgroundPattern =
  | 'blank'
  | 'grid'
  | 'lined'
  | 'dotted'
  | 'isometric';

export type ThemePreset =
  | 'light'
  | 'dark'
  | 'warm'
  | 'cool'
  | 'nature'
  | 'blueprint'
  | 'sepia'
  | 'neon'
  | 'custom'; // V1.11.8-14: Tema personalizado dinámico (reemplaza 'aurora')

// V1.11.8-14: Colores base definidos por el usuario para el tema "Personalizado"
export interface CustomThemeColors {
  background: string;
  accent: string;
  text: string;
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  color?: string; // undefined = color adaptable automático del tema activo
  strokeStyle?: StrokeStyle; // defecto del sistema: 'solid'
  strokeWidth?: number; // defecto del sistema: 2 (px)
  opacity?: number; // defecto del sistema: 1 (100%)
  groupId?: string;
  isDefault?: boolean;
}

export interface LayerGroup {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  collapsed?: boolean;
}

export interface LayerPropertyInheritance {
  color?: boolean;
  strokeStyle?: boolean;
  strokeWidth?: boolean;
  opacity?: boolean;
}

export type FillMode = 'none' | 'solid' | 'gradient' | 'hatch';

export type GradientKind = 'linear' | 'radial';

export type HatchPatternKind =
  | 'lines'
  | 'crosshatch'
  | 'horizontal'
  | 'vertical'
  | 'dots'
  | 'structural';

export interface FillConfig {
  mode: FillMode;
  color: string;
  secondaryColor: string;
  secondaryTransparent?: boolean;
  useLayerColor?: boolean;
  opacity: number; // 0.05..1
  gradientKind: GradientKind;
  gradientAngle: number; // 0..360
  hatchPattern: HatchPatternKind;
  hatchAngle: number; // -180..180
  hatchSpacing: number; // px (4..80)
  hatchStrokeWidth: number; // px (0.5..8)
}

export interface Point2D {
  x: number;
  y: number;
  pressure?: number;
}

export type MatrixGroupKind = 'rect' | 'polar' | 'path';

export interface MatrixGroupConfig {
  kind: MatrixGroupKind;
  sourceObjectIds: string[];
  sourceObjects: CanvasObject[];
  sourceGroups: GroupRecord[];
  sourceAnchorWorld?: Point2D;
  rect?: {
    rows: number;
    cols: number;
    dxWorld: number;
    dyWorld: number;
  };
  polar?: {
    centerWorld: Point2D;
    count: number;
    totalAngleDeg: number;
    rotateItems: boolean;
  };
  path?: {
    pathObjectId: string;
    mode: 'count' | 'spacing';
    count: number;
    spacingWorld: number;
    alignToPath: boolean;
    basePointMode: 'closest' | 'center' | 'custom';
    customBasePointWorld: Point2D | null;
    includeOriginalAtStart: boolean;
  };
}

export interface GroupRecord {
  id: string;
  name: string;
  parentGroupId?: string;
  createdAt: number;
  matrix?: MatrixGroupConfig;
}

export interface BaseCanvasObject {
  id: string;
  type:
    | 'stroke'
    | 'shape'
    | 'line'
    | 'text'
    | 'sticky'
    | 'equation'
    | 'graph'
    | 'image'
    | 'document'
    | 'dimension'
    | 'table';
  layerId: string;
  groupId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  locked: boolean;
  zIndex: number;
  byLayer?: LayerPropertyInheritance;
}

export interface StrokeObject extends BaseCanvasObject {
  type: 'stroke';
  points: Point2D[]; // relative to (x, y)
  color: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  isHighlighter?: boolean;
}

// V1.11.9-11: Tipos de punta configurables en extremos de líneas y polilíneas abiertas
export type LineEndpointCap =
  | 'none'
  | 'arrow'
  | 'open-arrow'
  | 'filled-circle'
  | 'open-circle'
  | 'filled-square'
  | 'open-square';

export interface ShapeObject extends BaseCanvasObject {
  type: 'shape';
  shapeKind: ShapeKind;
  strokeColor: string;
  fillColor: string; // 'transparent' or hex
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  cornerRadius?: number;
  polygonSides?: number; // for polygon
  arcStartAngle?: number; // degrees
  arcEndAngle?: number; // degrees
  customPoints?: Point2D[]; // normalized or local points for polyline / curve
  customVertices?: Point2D[]; // editable polygon vertices local to (x, y)
  customHoles?: Point2D[][]; // inner island holes local to (x, y) for area fills
  flipX?: boolean;
  flipY?: boolean;
  // V1.11.9-11: Puntas inicial y final opcionales para polilíneas abiertas
  startCap?: LineEndpointCap;
  endCap?: LineEndpointCap;
  // V1.11.16: Configuración avanzada de relleno y sombreado técnico (sólido, degradado, achurado)
  fillConfig?: FillConfig;
  isFillObject?: boolean;
}

export interface LineObject extends BaseCanvasObject {
  type: 'line';
  lineKind: LineKind;
  startPoint: Point2D; // relative to (x, y)
  endPoint: Point2D; // relative to (x, y)
  controlPoint?: Point2D; // for curved connector
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  startNodeId?: string;
  endNodeId?: string;
  // V1.11.9-11: Puntas configurables independientes para inicio y fin de línea
  startCap?: LineEndpointCap;
  endCap?: LineEndpointCap;
}

export type TextFontFamily =
  | 'sans'
  | 'serif'
  | 'mono'
  | 'times'
  | 'arial'
  | 'comic-sans'
  | 'tahoma'
  | 'acme'
  | 'alatsi';

// Alineación horizontal de párrafos de texto (incluye justificado)
export type TextAlign = 'left' | 'center' | 'right' | 'justify';

// Estilo en línea aplicable a un tramo (run) individual de texto
export interface TextRunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  fontSize?: number;
  color?: string;
  fontFamily?: TextFontFamily;
}

export interface TextRunMath {
  latex: string;
  displayMode?: boolean;
}

// Tramo contiguo de texto con formato homogéneo (o expresión matemática embebida)
export interface TextRun extends TextRunStyle {
  text: string;
  math?: TextRunMath;
}

// Estilo de lista por párrafo
export type ParagraphListStyle = 'none' | 'bullet' | 'numbered';

// Párrafo de texto enriquecido con alineación propia, estilo de lista y lista de tramos
export interface RichTextParagraph {
  align?: TextAlign;
  listStyle?: ParagraphListStyle;
  runs: TextRun[];
}

// Idiomas soportados por el corrector ortográfico personalizado
export type SpellcheckLanguage = 'es' | 'es-MX' | 'en-US';

// Modo de ancho del cuadro de texto ('auto': crece hasta límite razonable; 'fixed': ancho fijo)
export type TextWidthMode = 'auto' | 'fixed';

export interface TextObject extends BaseCanvasObject {
  type: 'text';
  content: string;
  fontFamily: TextFontFamily;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough?: boolean;
  align: TextAlign;
  color: string;
  backgroundColor: string;
  listStyle: 'none' | 'bullet' | 'numbered';
  // Estructura de texto enriquecido por párrafos y tramos (opcional para compatibilidad retroactiva)
  paragraphs?: RichTextParagraph[];
  // Si es true, el ancho se ajusta al contenido y el justificado no surte efecto visible hasta fijar ancho
  autoWidth?: boolean;
  // Modo explícito de ancho introducido en etapa 2 ('auto' | 'fixed')
  widthMode?: TextWidthMode;
  // Idioma asignado al cuadro de texto para el corrector ortográfico ('es' | 'es-MX' | 'en-US')
  lang?: SpellcheckLanguage;
}

export interface StickyObject extends BaseCanvasObject {
  type: 'sticky';
  content: string;
  backgroundColor: string;
  textColor: string;
  fontSize: number;
}

export interface EquationObject extends BaseCanvasObject {
  type: 'equation';
  latex: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
}

export interface GraphFunctionItem {
  id: string;
  expression: string; // e.g. "sin(x)", "x^2 - 2"
  color: string;
  strokeStyle: StrokeStyle;
  strokeWidth: number;
  visible: boolean;
}

export interface GraphPointItem {
  id: string;
  label: string;
  x: number;
  y: number;
  color: string;
}

export interface GraphVectorItem {
  id: string;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export interface GraphObject extends BaseCanvasObject {
  type: 'graph';
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showGrid: boolean;
  showAxes: boolean;
  showIntersections: boolean;
  xStep: number;
  yStep: number;
  functions: GraphFunctionItem[];
  points: GraphPointItem[];
  vectors: GraphVectorItem[];
  backgroundColor: string;
}

export interface ImageObject extends BaseCanvasObject {
  type: 'image';
  src: string; // Data URL or SVG string data URL
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  isReferenceBackground?: boolean;
}

export interface DocumentObject extends BaseCanvasObject {
  type: 'document';
  docKind: 'pdf' | 'docx' | 'xlsx' | 'txt';
  fileName: string;
  pdfDataUrl?: string;
  currentPage?: number;
  totalPages?: number;
  renderedPageDataUrl?: string;
  htmlContent?: string;
  sheets?: { name: string; rows: string[][] }[];
  activeSheetIndex?: number;
  textContent?: string;
  isReferenceBackground?: boolean;
}

export type DimensionKind =
  | 'linear'
  | 'aligned'
  | 'angular'
  | 'radial'
  | 'diametral'
  | 'ordinate';

export interface DimensionAnchor {
  objectId: string;
  localPoint: Point2D;
  role?: 'center' | 'rim' | 'point';
  rimAngleDeg?: number;
}

export interface DimensionObject extends BaseCanvasObject {
  type: 'dimension';
  dimKind: DimensionKind;
  p1: Point2D;
  p2: Point2D;
  p3?: Point2D;
  offsetPt: Point2D;
  linearAxis?: 'auto' | 'horizontal' | 'vertical' | 'aligned';
  ordinateAxis?: 'x' | 'y';
  anchor1?: DimensionAnchor;
  anchor2?: DimensionAnchor;
  anchor3?: DimensionAnchor;
  strokeColor: string;
  textColor: string;
  fontSize: number;
  // V1.11.8-2: Tipografía opcional en cotas (retrocompatible con monospace por defecto)
  fontFamily?: TextFontFamily;
  textOverride?: string;
  // V1.11.9-14: Desplazamiento horizontal manual opcional del texto de cota (px en mundo)
  textOffsetX?: number;
  // V1.11.16: Estilos independientes para líneas auxiliares y línea de cota/flechas
  extStrokeStyle?: StrokeStyle;
  extStrokeColor?: string;
  extStrokeWidth?: number;
  dimStrokeStyle?: StrokeStyle;
  dimStrokeColor?: string;
  dimStrokeWidth?: number;
}

// V1.11.10-5 / V1.11.10-10: Alineación vertical y bordes compartidos opcionales para celdas de tabla
export type TableVerticalAlign = 'top' | 'middle' | 'bottom';
export type TableBorderLineStyle = 'solid' | 'dashed' | 'dotted' | 'none';
export interface TableBorderEdge {
  style: TableBorderLineStyle;
  width?: number;
  color?: string;
}
export type TableBorderPresetId =
  | 'bottom'
  | 'top'
  | 'left'
  | 'right'
  | 'none'
  | 'all'
  | 'outer'
  | 'inner'
  | 'outer-thick'
  | 'bottom-thick'
  | 'top-bottom'
  | 'top-bottom-thick';

export type TableNumberFormatKind =
  | 'general'
  | 'number'
  | 'decimal'
  | 'percent'
  | 'currency'
  | 'date'
  | 'text';

export interface TableNumberFormat {
  kind: TableNumberFormatKind;
  decimals?: number;
  thousandsSeparator?: boolean;
  currencySymbol?: string;
}

export type TableFormulaErrorCode = '#CICLO!' | '#DIV/0!' | '#REF!' | '#VALOR!';

export type TableConditionOperator =
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'eq'
  | 'neq'
  | 'between'
  | 'contains';

export interface TableCellRangeRef {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface TableConditionalRule {
  id: string;
  range: TableCellRangeRef;
  operator: TableConditionOperator;
  value1: string;
  value2?: string;
  backgroundColor?: string;
  textColor?: string;
  bold?: boolean;
}

export type TableFilterOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'non_empty'
  | 'empty';

export interface TableFilterRule {
  col: number;
  operator: TableFilterOperator;
  value: string;
}

export type TablePresetId = 'default' | 'header-accent' | 'banded' | 'minimal-tech';

export interface TablePrintConfig {
  orientation: 'portrait' | 'landscape';
  marginMm: number;
  printArea: 'all' | 'range';
  printRange?: TableCellRangeRef;
  scalingMode: '100' | 'fit-width';
}

// Celda individual dentro de un objeto de tabla con soporte de texto enriquecido y cálculo
export interface TableCellData {
  id: string;
  content: string;
  paragraphs: RichTextParagraph[];
  align?: TextAlign;
  // V1.11.10-5: Alineación vertical opcional dentro de la celda
  verticalAlign?: TableVerticalAlign;
  // V1.11.10-7: Estilo de lista opcional dentro de la celda
  listStyle?: 'none' | 'bullet' | 'numbered';
  // V1.11.10-8: Color de relleno individual opcional ('#rrggbb' o 'transparent')
  backgroundColor?: string;
  // V1.11.16: Motor de fórmulas, formato numérico, ajuste de texto y fusión de celdas
  formula?: string;
  evalError?: TableFormulaErrorCode;
  evalErrorTooltip?: string;
  numberFormat?: TableNumberFormat;
  wrapText?: boolean;
  rowSpan?: number;
  colSpan?: number;
  mergedInto?: { r: number; c: number };
}

// Tabla editable posicionada en coordenadas del mundo sobre el lienzo
export interface TableObject extends BaseCanvasObject {
  type: 'table';
  name?: string;
  rows: number;
  cols: number;
  colWidths: number[];
  rowHeights: number[];
  cells: TableCellData[][];
  hasHeaderRow: boolean;
  fontSize: number;
  fontFamily: TextFontFamily;
  color?: string;
  borderColor?: string;
  headerFillColor?: string;
  lang?: SpellcheckLanguage;
  // V1.11.10-10: Aristas compartidas horizontales ("r:c", r=0..rows, c=0..cols-1) y verticales ("r:c", r=0..rows-1, c=0..cols)
  hBorders?: Record<string, TableBorderEdge>;
  vBorders?: Record<string, TableBorderEdge>;
  // V1.11.16: Filas/columnas ocultas, inmovilizadas, cuadrícula, estilos predefinidos, formato condicional, filtros e impresión
  hiddenRows?: number[];
  hiddenCols?: number[];
  frozenRows?: number;
  frozenCols?: number;
  showGridlines?: boolean;
  preset?: TablePresetId;
  conditionalRules?: TableConditionalRule[];
  filters?: TableFilterRule[];
  printConfig?: TablePrintConfig;
  autoFitContent?: boolean;
}

export type CanvasObject =
  | StrokeObject
  | ShapeObject
  | LineObject
  | TextObject
  | StickyObject
  | EquationObject
  | GraphObject
  | ImageObject
  | DocumentObject
  | DimensionObject
  | TableObject;

export type BoardSizePreset =
  | 'infinite'
  | 'letter'
  | 'legal'
  | 'tabloid'
  | 'half-letter'
  | 'custom';

export type PageOrientation = 'portrait' | 'landscape';

export interface BoardViewport {
  panX: number;
  panY: number;
  zoom: number;
}

export interface BoardSheet {
  id: string;
  /** Posición vertical superior (Y en px del mundo) respecto a la hoja 1 (y=0) */
  yOffset?: number;
}

export interface Board {
  id: string;
  name: string;
  backgroundPattern: BackgroundPattern;
  gridSize: number;
  showCoordinates: boolean;
  snapToGrid: boolean;
  sizePreset?: BoardSizePreset;
  pageWidth?: number;
  pageHeight?: number;
  pageOrientation?: PageOrientation;
  // Lista ordenada de hojas para pizarrones de tamaño fijo (compatibilidad retroactiva: ausente = 1 hoja)
  sheets?: BoardSheet[];
  // Muestra el borde interior y el margen tipo hoja impresa en pizarras de tamaño fijo (por defecto true)
  showFrame?: boolean;
  // Margen exterior configurable en milímetros (0..25 mm, por defecto 10 mm)
  frameMarginMm?: number;
  // Recorta visualmente los elementos fuera del área útil del marco sin eliminarlos (por defecto true)
  clipToFrame?: boolean;
  viewport: BoardViewport;
  layers: Layer[];
  layerGroups?: LayerGroup[];
  activeLayerId: string;
  isolatedLayerState?: {
    targetLayerId: string;
    previousVisibility: Record<string, boolean>;
    previousGroupVisibility?: Record<string, boolean>;
  };
  groups?: GroupRecord[];
  objects: CanvasObject[];
}

export type ProjectTabColor = 'blue' | 'teal' | 'pink' | 'orange' | 'violet';

export interface WhiteboardProject {
  id: string;
  name: string;
  folderId: string;
  color?: ProjectTabColor;
  favorite?: boolean;
  appVersion?: string;
  createdAt: number;
  updatedAt: number;
  activeBoardId: string;
  boards: Board[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  folderId: string;
  color?: ProjectTabColor;
  favorite?: boolean;
  boardCount: number;
  updatedAt: number;
  createdAt: number;
  sizeBytes?: number;
}

export interface FolderRecord {
  id: string;
  name: string;
  createdAt: number;
}

export interface CustomBlockRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  width: number;
  height: number;
  objects: CanvasObject[];
  groups: GroupRecord[];
}

export interface ProjectSnapshotMeta {
  snapshotId: string;
  savedAt: number;
  boardCount: number;
  name: string;
  sizeBytes?: number;
  snapshotKind?: 'auto' | 'manual';
}

// Modos disponibles para el color de fondo independiente del lienzo
export type CanvasBackgroundColorMode =
  | 'auto'
  | 'white'
  | 'graphite'
  | 'chalkboard'
  | 'cream'
  | 'custom';

export interface AppSettings {
  theme: ThemePreset;
  // Modo seleccionado para el color de fondo del lienzo ('auto' sigue el tema de interfaz)
  canvasBgMode: CanvasBackgroundColorMode;
  // Color hexadecimal personalizado cuando canvasBgMode es 'custom'
  canvasBgCustomColor: string;
  // Si está activo, adapta dinámicamente los colores de trazos con bajo contraste frente al lienzo
  adaptStrokeColorsToCanvasBg: boolean;
  autoSaveEnabled: boolean;
  autoSaveIntervalSec: number;
  pressureSensitivity: boolean;
  defaultGridSize: number;
  cursorSize: number;
  cursorColor: string;
  // Habilita o deshabilita el corrector ortográfico personalizado en cuadros de texto
  spellcheckEnabled: boolean;
  // Idioma predeterminado para el corrector ortográfico ('es' | 'es-MX' | 'en-US')
  spellcheckDefaultLang: SpellcheckLanguage;
  // En pizarrones de tamaño fijo, la rueda desplaza hojas (Ctrl+rueda hace zoom)
  wheelScrollSheets: boolean;
  // V1.11.8-5: 4 ranuras persistentes de color personalizado en la paleta rápida
  customColorSwatches?: string[];
  // V1.11.8-14: Paleta de 3 colores para el tema "Personalizado"
  customThemeColors?: CustomThemeColors;
}

export interface ToolOptions {
  penColor: string;
  penWidth: number;
  penOpacity: number;
  penStyle: StrokeStyle;
  penHighlighter: boolean;
  eraserRadius: number;
  shapeKind: ShapeKind;
  lineKind: LineKind;
  // V1.11.9-11: Puntas inicial y final activas para nuevas líneas
  lineStartCap?: LineEndpointCap;
  lineEndCap?: LineEndpointCap;
  // V1.11.16: Puntas separadas para polilíneas (PL) para no sobrescribir la variante activa de línea en la sesión
  polylineStartCap?: LineEndpointCap;
  polylineEndCap?: LineEndpointCap;
  shapeStrokeColor: string;
  shapeFillColor: string;
  shapeStrokeWidth: number;
  shapeStrokeStyle: StrokeStyle;
  polygonSides: number;
  stickyColor: string;
  textColor: string;
  textFontSize: number;
  cutExtendBoundaries?: boolean;
  fillOptions?: FillConfig;
  fillApplyMode?: 'point' | 'selection';
  fillSendBehindContours?: boolean;
  toolByLayer?: LayerPropertyInheritance;
}
