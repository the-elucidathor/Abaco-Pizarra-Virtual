// OPT: 1.1 — Carga diferida de KaTeX bajo demanda
import { renderKatexToStringLazy, renderLatexFallbackHtml } from './katexLoader';

export interface SymbolItem {
  label: string;
  snippet: string;
  title: string;
  previewLatex?: string;
}

export interface SymbolGroup {
  id: string;
  label: string;
  items: SymbolItem[];
}

export interface StructureItem {
  title: string;
  previewLatex: string;
  snippet: string;
}

export interface StructureCategory {
  id: string;
  label: string;
  iconLatex: string;
  items: StructureItem[];
}

export const BUILTIN_EQUATIONS = [
  {
    name: 'Área del círculo',
    latex: 'A = \\pi r^2',
  },
  {
    name: 'Teorema de Pitágoras',
    latex: 'a^2 + b^2 = c^2',
  },
  {
    name: 'Fórmula cuadrática',
    latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  },
  {
    name: 'Teorema binomial',
    latex: '(x + a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}',
  },
  {
    name: 'Identidad trigonométrica',
    latex: '\\sin^2(\\theta) + \\cos^2(\\theta) = 1',
  },
  {
    name: 'Derivada por definición',
    latex: "f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}",
  },
  {
    name: 'Expansión de Taylor',
    latex: 'e^x = \\sum_{n=0}^{\\infty} \\frac{x^n}{n!}',
  },
  {
    name: 'Segunda ley de Newton',
    latex: '\\sum \\vec{F} = m \\cdot \\vec{a}',
  },
  {
    name: 'Conservación de energía',
    latex: 'U_e + Q = U_i + \\Delta \\varepsilon_c',
  },
];

export const SYMBOL_GROUPS: SymbolGroup[] = [
  {
    id: 'greek',
    label: 'Letras griegas',
    items: [
      { label: 'Δ', previewLatex: '\\Delta', snippet: '\\Delta ', title: 'Delta mayúscula (\\Delta)' },
      { label: 'α', previewLatex: '\\alpha', snippet: '\\alpha ', title: 'Alpha (\\alpha)' },
      { label: 'β', previewLatex: '\\beta', snippet: '\\beta ', title: 'Beta (\\beta)' },
      { label: 'γ', previewLatex: '\\gamma', snippet: '\\gamma ', title: 'Gamma (\\gamma)' },
      { label: 'δ', previewLatex: '\\delta', snippet: '\\delta ', title: 'Delta minúscula (\\delta)' },
      { label: 'ε', previewLatex: '\\varepsilon', snippet: '\\varepsilon ', title: 'Épsilon (\\varepsilon)' },
      { label: 'ζ', previewLatex: '\\zeta', snippet: '\\zeta ', title: 'Zeta (\\zeta)' },
      { label: 'η', previewLatex: '\\eta', snippet: '\\eta ', title: 'Eta (\\eta)' },
      { label: 'θ', previewLatex: '\\theta', snippet: '\\theta ', title: 'Theta (\\theta)' },
      { label: 'λ', previewLatex: '\\lambda', snippet: '\\lambda ', title: 'Lambda (\\lambda)' },
      { label: 'μ', previewLatex: '\\mu', snippet: '\\mu ', title: 'Mu (\\mu)' },
      { label: 'ν', previewLatex: '\\nu', snippet: '\\nu ', title: 'Nu (\\nu)' },
      { label: 'ξ', previewLatex: '\\xi', snippet: '\\xi ', title: 'Xi (\\xi)' },
      { label: 'π', previewLatex: '\\pi', snippet: '\\pi ', title: 'Pi (\\pi)' },
      { label: 'ρ', previewLatex: '\\rho', snippet: '\\rho ', title: 'Rho (\\rho)' },
      { label: 'σ', previewLatex: '\\sigma', snippet: '\\sigma ', title: 'Sigma (\\sigma)' },
      { label: 'τ', previewLatex: '\\tau', snippet: '\\tau ', title: 'Tau (\\tau)' },
      { label: 'ϕ', previewLatex: '\\phi', snippet: '\\phi ', title: 'Phi (\\phi)' },
      { label: 'φ', previewLatex: '\\varphi', snippet: '\\varphi ', title: 'Phi variante (\\varphi)' },
      { label: 'χ', previewLatex: '\\chi', snippet: '\\chi ', title: 'Chi (\\chi)' },
      { label: 'ψ', previewLatex: '\\psi', snippet: '\\psi ', title: 'Psi (\\psi)' },
      { label: 'ω', previewLatex: '\\omega', snippet: '\\omega ', title: 'Omega (\\omega)' },
      { label: 'Γ', previewLatex: '\\Gamma', snippet: '\\Gamma ', title: 'Gamma mayúscula (\\Gamma)' },
      { label: 'Θ', previewLatex: '\\Theta', snippet: '\\Theta ', title: 'Theta mayúscula (\\Theta)' },
      { label: 'Λ', previewLatex: '\\Lambda', snippet: '\\Lambda ', title: 'Lambda mayúscula (\\Lambda)' },
      { label: 'Ξ', previewLatex: '\\Xi', snippet: '\\Xi ', title: 'Xi mayúscula (\\Xi)' },
      { label: 'Π', previewLatex: '\\Pi', snippet: '\\Pi ', title: 'Pi mayúscula (\\Pi)' },
      { label: 'Σ', previewLatex: '\\Sigma', snippet: '\\Sigma ', title: 'Sigma mayúscula (\\Sigma)' },
      { label: 'Φ', previewLatex: '\\Phi', snippet: '\\Phi ', title: 'Phi mayúscula (\\Phi)' },
      { label: 'Ψ', previewLatex: '\\Psi', snippet: '\\Psi ', title: 'Psi mayúscula (\\Psi)' },
      { label: 'Ω', previewLatex: '\\Omega', snippet: '\\Omega ', title: 'Omega mayúscula (\\Omega)' },
    ],
  },
  {
    id: 'basic',
    label: 'Ingeniería y Cálculo',
    items: [
      { label: '±', previewLatex: '\\pm', snippet: '\\pm ', title: 'Más menos (\\pm)' },
      { label: '∓', previewLatex: '\\mp', snippet: '\\mp ', title: 'Menos más (\\mp)' },
      { label: '×', previewLatex: '\\times', snippet: '\\times ', title: 'Por / Producto vectorial (\\times)' },
      { label: '·', previewLatex: '\\cdot', snippet: '\\cdot ', title: 'Producto punto (\\cdot)' },
      { label: '÷', previewLatex: '\\div', snippet: '\\div ', title: 'Dividido entre (\\div)' },
      { label: '=', previewLatex: '=', snippet: '= ', title: 'Igual (=)' },
      { label: '≠', previewLatex: '\\neq', snippet: '\\neq ', title: 'Distinto (\\neq)' },
      { label: '≈', previewLatex: '\\approx', snippet: '\\approx ', title: 'Aproximado (\\approx)' },
      { label: '≤', previewLatex: '\\leq', snippet: '\\leq ', title: 'Menor o igual (\\leq)' },
      { label: '≥', previewLatex: '\\geq', snippet: '\\geq ', title: 'Mayor o igual (\\geq)' },
      { label: '≡', previewLatex: '\\equiv', snippet: '\\equiv ', title: 'Idéntico / Equivalente (\\equiv)' },
      { label: '∝', previewLatex: '\\propto', snippet: '\\propto ', title: 'Proporcional a (\\propto)' },
      { label: '∂', previewLatex: '\\partial', snippet: '\\partial ', title: 'Derivada parcial (\\partial)' },
      { label: '∇', previewLatex: '\\nabla', snippet: '\\nabla ', title: 'Nabla / Gradiente (\\nabla)' },
      { label: '∞', previewLatex: '\\infty', snippet: '\\infty ', title: 'Infinito (\\infty)' },
      { label: '⊗', previewLatex: '\\otimes', snippet: '\\otimes ', title: 'Producto tensorial (\\otimes)' },
      { label: '⊕', previewLatex: '\\oplus', snippet: '\\oplus ', title: 'Suma directa (\\oplus)' },
      { label: '⊥', previewLatex: '\\perp', snippet: '\\perp ', title: 'Perpendicular (\\perp)' },
      { label: '∥', previewLatex: '\\parallel', snippet: '\\parallel ', title: 'Paralelo (\\parallel)' },
      { label: '∠', previewLatex: '\\angle', snippet: '\\angle ', title: 'Ángulo (\\angle)' },
      { label: '∘', previewLatex: '\\circ', snippet: '\\circ ', title: 'Composición / Anillo (\\circ)' },
      { label: '°', previewLatex: '\\degree', snippet: '\\degree ', title: 'Grados (\\degree)' },
      { label: '∴', previewLatex: '\\therefore', snippet: '\\therefore ', title: 'Por lo tanto (\\therefore)' },
      { label: '∵', previewLatex: '\\because', snippet: '\\because ', title: 'Porque (\\because)' },
      { label: '⎵', snippet: '\\ ', title: 'Espacio normal (Espacio)' },
      { label: '␣', snippet: '\\,', title: 'Espacio fino (Shift+Espacio)' },
    ],
  },
  {
    id: 'relations',
    label: 'Conjuntos y Lógica',
    items: [
      { label: '∈', previewLatex: '\\in', snippet: '\\in ', title: 'Pertenece (\\in)' },
      { label: '∉', previewLatex: '\\notin', snippet: '\\notin ', title: 'No pertenece (\\notin)' },
      { label: '⊂', previewLatex: '\\subset', snippet: '\\subset ', title: 'Subconjunto propio (\\subset)' },
      { label: '⊆', previewLatex: '\\subseteq', snippet: '\\subseteq ', title: 'Subconjunto (\\subseteq)' },
      { label: '∪', previewLatex: '\\cup', snippet: '\\cup ', title: 'Unión (\\cup)' },
      { label: '∩', previewLatex: '\\cap', snippet: '\\cap ', title: 'Intersección (\\cap)' },
      { label: '∅', previewLatex: '\\emptyset', snippet: '\\emptyset ', title: 'Conjunto vacío (\\emptyset)' },
      { label: '∀', previewLatex: '\\forall', snippet: '\\forall ', title: 'Para todo (\\forall)' },
      { label: '∃', previewLatex: '\\exists', snippet: '\\exists ', title: 'Existe (\\exists)' },
      { label: '¬', previewLatex: '\\neg', snippet: '\\neg ', title: 'Negación (\\neg)' },
      { label: '∧', previewLatex: '\\land', snippet: '\\land ', title: 'Y lógico (\\land)' },
      { label: '∨', previewLatex: '\\lor', snippet: '\\lor ', title: 'O lógico (\\lor)' },
      { label: 'ℝ', previewLatex: '\\mathbb{R}', snippet: '\\mathbb{R}', title: 'Números reales' },
      { label: 'ℤ', previewLatex: '\\mathbb{Z}', snippet: '\\mathbb{Z}', title: 'Números enteros' },
      { label: 'ℕ', previewLatex: '\\mathbb{N}', snippet: '\\mathbb{N}', title: 'Números naturales' },
      { label: 'ℂ', previewLatex: '\\mathbb{C}', snippet: '\\mathbb{C}', title: 'Números complejos' },
    ],
  },
  {
    id: 'arrows',
    label: 'Flechas y Geometría',
    items: [
      { label: '→', previewLatex: '\\rightarrow', snippet: '\\rightarrow ', title: 'Flecha derecha (\\rightarrow)' },
      { label: '←', previewLatex: '\\leftarrow', snippet: '\\leftarrow ', title: 'Flecha izquierda (\\leftarrow)' },
      { label: '↔', previewLatex: '\\leftrightarrow', snippet: '\\leftrightarrow ', title: 'Doble flecha (\\leftrightarrow)' },
      { label: '⇒', previewLatex: '\\Rightarrow', snippet: '\\Rightarrow ', title: 'Implica (\\Rightarrow)' },
      { label: '⇔', previewLatex: '\\Leftrightarrow', snippet: '\\Leftrightarrow ', title: 'Si y solo si (\\Leftrightarrow)' },
      { label: '↦', previewLatex: '\\mapsto', snippet: '\\mapsto ', title: 'Mapea a (\\mapsto)' },
      { label: '∠', previewLatex: '\\angle', snippet: '\\angle ', title: 'Ángulo (\\angle)' },
      { label: '△', previewLatex: '\\triangle', snippet: '\\triangle ', title: 'Triángulo geométrico (\\triangle)' },
      { label: '⊥', previewLatex: '\\perp', snippet: '\\perp ', title: 'Perpendicular (\\perp)' },
      { label: '∥', previewLatex: '\\parallel', snippet: '\\parallel ', title: 'Paralelo (\\parallel)' },
      { label: '≅', previewLatex: '\\cong', snippet: '\\cong ', title: 'Congruente (\\cong)' },
      { label: '∼', previewLatex: '\\sim', snippet: '\\sim ', title: 'Semejante (\\sim)' },
    ],
  },
];

export const STRUCTURE_CATEGORIES: StructureCategory[] = [
  {
    id: 'fraction',
    label: 'Fracción',
    iconLatex: '\\frac{\\square}{\\square}',
    items: [
      { title: 'Fracción apilada', previewLatex: '\\frac{\\square}{\\square}', snippet: '\\frac{\\square}{\\square}' },
      { title: 'Fracción sesgada', previewLatex: '^{\\square}/_{\\square}', snippet: '^{\\square}/_{\\square}' },
      { title: 'Fracción lineal', previewLatex: '\\square / \\square', snippet: '\\square / \\square' },
      { title: 'Derivada dy/dx', previewLatex: '\\frac{dy}{dx}', snippet: '\\frac{dy}{dx}' },
      { title: 'Derivada parcial', previewLatex: '\\frac{\\partial y}{\\partial x}', snippet: '\\frac{\\partial y}{\\partial x}' },
      { title: 'Segunda derivada', previewLatex: '\\frac{d^2 y}{dx^2}', snippet: '\\frac{d^2 y}{dx^2}' },
    ],
  },
  {
    id: 'script',
    label: 'Índices',
    iconLatex: 'e^{\\square}',
    items: [
      { title: 'Superíndice', previewLatex: '\\square^{\\square}', snippet: '\\square^{\\square}' },
      { title: 'Subíndice', previewLatex: '\\square_{\\square}', snippet: '\\square_{\\square}' },
      { title: 'Subíndice y superíndice', previewLatex: '\\square_{\\square}^{\\square}', snippet: '\\square_{\\square}^{\\square}' },
      { title: 'Índices anteriores', previewLatex: '{}_{\\square}^{\\square}\\square', snippet: '{}_{\\square}^{\\square}\\square' },
      { title: 'Notación científica', previewLatex: '\\square \\times 10^{\\square}', snippet: '\\square \\times 10^{\\square}' },
      { title: 'Combinatoria nCr', previewLatex: '\\binom{\\square}{\\square}', snippet: '\\binom{\\square}{\\square}' },
    ],
  },
  {
    id: 'radical',
    label: 'Radical',
    iconLatex: '\\sqrt{\\square}',
    items: [
      { title: 'Raíz cuadrada', previewLatex: '\\sqrt{\\square}', snippet: '\\sqrt{\\square}' },
      { title: 'Radical con grado', previewLatex: '\\sqrt[\\square]{\\square}', snippet: '\\sqrt[\\square]{\\square}' },
      { title: 'Raíz cúbica', previewLatex: '\\sqrt[3]{\\square}', snippet: '\\sqrt[3]{\\square}' },
      { title: 'Fórmula cuadrática', previewLatex: '\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}', snippet: '\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}' },
    ],
  },
  {
    id: 'integral',
    label: 'Integral',
    iconLatex: '\\int_{\\square}^{\\square}',
    items: [
      { title: 'Integral indefinida', previewLatex: '\\int \\square\\,dx', snippet: '\\int \\square\\,dx' },
      { title: 'Integral definida', previewLatex: '\\int_{\\square}^{\\square} \\square\\,dx', snippet: '\\int_{\\square}^{\\square} \\square\\,dx' },
      { title: 'Integral doble', previewLatex: '\\iint_{\\square} \\square\\,dA', snippet: '\\iint_{\\square} \\square\\,dA' },
      { title: 'Integral triple', previewLatex: '\\iiint_{\\square} \\square\\,dV', snippet: '\\iiint_{\\square} \\square\\,dV' },
      { title: 'Integral de contorno', previewLatex: '\\oint_{\\square} \\square\\,ds', snippet: '\\oint_{\\square} \\square\\,ds' },
    ],
  },
  {
    id: 'largeop',
    label: 'Operador grande',
    iconLatex: '\\sum_{\\square}^{\\square}',
    items: [
      { title: 'Sumatoria simple', previewLatex: '\\sum \\square', snippet: '\\sum \\square' },
      { title: 'Sumatoria con límites', previewLatex: '\\sum_{\\square}^{\\square} \\square', snippet: '\\sum_{\\square}^{\\square} \\square' },
      { title: 'Productoria', previewLatex: '\\prod_{\\square}^{\\square} \\square', snippet: '\\prod_{\\square}^{\\square} \\square' },
      { title: 'Coproductoria', previewLatex: '\\coprod_{\\square}^{\\square} \\square', snippet: '\\coprod_{\\square}^{\\square} \\square' },
      { title: 'Gran unión', previewLatex: '\\bigcup_{\\square}^{\\square} \\square', snippet: '\\bigcup_{\\square}^{\\square} \\square' },
      { title: 'Gran intersección', previewLatex: '\\bigcap_{\\square}^{\\square} \\square', snippet: '\\bigcap_{\\square}^{\\square} \\square' },
    ],
  },
  {
    id: 'bracket',
    label: 'Corchetes',
    iconLatex: '(\\square)',
    items: [
      { title: 'Paréntesis', previewLatex: '\\left( \\square \\right)', snippet: '\\left( \\square \\right)' },
      { title: 'Corchetes', previewLatex: '\\left[ \\square \\right]', snippet: '\\left[ \\square \\right]' },
      { title: 'Llaves', previewLatex: '\\left\\{ \\square \\right\\}', snippet: '\\left\\{ \\square \\right\\}' },
      { title: 'Valor absoluto', previewLatex: '\\left| \\square \\right|', snippet: '\\left| \\square \\right|' },
      { title: 'Norma vectorial', previewLatex: '\\left\\| \\square \\right\\|', snippet: '\\left\\| \\square \\right\\|' },
      { title: 'Sistema 2 ecuaciones', previewLatex: '\\begin{cases} \\square \\\\ \\square \\end{cases}', snippet: '\\begin{cases} \\square \\\\ \\square \\end{cases}' },
      { title: 'Sistema 3 ecuaciones', previewLatex: '\\begin{cases} \\square \\\\ \\square \\\\ \\square \\end{cases}', snippet: '\\begin{cases} \\square \\\\ \\square \\\\ \\square \\end{cases}' },
    ],
  },
  {
    id: 'function',
    label: 'Función',
    iconLatex: '\\sin\\theta',
    items: [
      { title: 'Seno', previewLatex: '\\sin(\\square)', snippet: '\\sin(\\square)' },
      { title: 'Coseno', previewLatex: '\\cos(\\square)', snippet: '\\cos(\\square)' },
      { title: 'Tangente', previewLatex: '\\tan(\\square)', snippet: '\\tan(\\square)' },
      { title: 'Arcoseno', previewLatex: '\\arcsin(\\square)', snippet: '\\arcsin(\\square)' },
      { title: 'Logaritmo natural', previewLatex: '\\ln(\\square)', snippet: '\\ln(\\square)' },
      { title: 'Logaritmo base n', previewLatex: '\\log_{\\square}(\\square)', snippet: '\\log_{\\square}(\\square)' },
      { title: 'Exponencial', previewLatex: 'e^{\\square}', snippet: 'e^{\\square}' },
      { title: 'Seno hiperbólico', previewLatex: '\\sinh(\\square)', snippet: '\\sinh(\\square)' },
    ],
  },
  {
    id: 'accent',
    label: 'Vectores y énfasis',
    iconLatex: '\\vec{a}',
    items: [
      { title: 'Vector superior', previewLatex: '\\vec{\\square}', snippet: '\\vec{\\square}' },
      { title: 'Vector dirigido', previewLatex: '\\overrightarrow{\\square}', snippet: '\\overrightarrow{\\square}' },
      { title: 'Vector unitario', previewLatex: '\\hat{\\square}', snippet: '\\hat{\\square}' },
      { title: 'Barra / Promedio', previewLatex: '\\overline{\\square}', snippet: '\\overline{\\square}' },
      { title: 'Punto (derivada t)', previewLatex: '\\dot{\\square}', snippet: '\\dot{\\square}' },
      { title: 'Doble punto', previewLatex: '\\ddot{\\square}', snippet: '\\ddot{\\square}' },
      { title: 'Llave inferior', previewLatex: '\\underbrace{\\square}_{\\square}', snippet: '\\underbrace{\\square}_{\\square}' },
    ],
  },
  {
    id: 'limit',
    label: 'Límite',
    iconLatex: '\\lim_{n\\to\\infty}',
    items: [
      { title: 'Límite general', previewLatex: '\\lim_{\\square \\to \\square} \\square', snippet: '\\lim_{\\square \\to \\square} \\square' },
      { title: 'Límite al infinito', previewLatex: '\\lim_{x \\to \\infty} \\square', snippet: '\\lim_{x \\to \\infty} \\square' },
      { title: 'Límite a cero', previewLatex: '\\lim_{h \\to 0} \\square', snippet: '\\lim_{h \\to 0} \\square' },
      { title: 'Máximo', previewLatex: '\\max_{\\square} \\square', snippet: '\\max_{\\square} \\square' },
      { title: 'Mínimo', previewLatex: '\\min_{\\square} \\square', snippet: '\\min_{\\square} \\square' },
    ],
  },
  {
    id: 'operator',
    label: 'Operador',
    iconLatex: '\\overset{\\square}{=}',
    items: [
      { title: 'Definido como', previewLatex: '\\square := \\square', snippet: '\\square := \\square' },
      { title: 'Flecha con etiqueta', previewLatex: '\\xrightarrow{\\square}', snippet: '\\xrightarrow{\\square}' },
      { title: 'Igual con etiqueta', previewLatex: '\\overset{\\square}{=}', snippet: '\\overset{\\square}{=}' },
      { title: 'Equivalente a', previewLatex: '\\square \\equiv \\square', snippet: '\\square \\equiv \\square' },
    ],
  },
  {
    id: 'text',
    label: 'Texto y Unidades',
    iconLatex: '\\mathrm{kN}',
    items: [
      { title: 'Unidad / Texto recto', previewLatex: '\\mathrm{\\square}', snippet: '\\mathrm{\\square}' },
      { title: 'Metros (m)', previewLatex: '\\mathrm{m}', snippet: '\\mathrm{m}' },
      { title: 'Velocidad (m/s)', previewLatex: '\\mathrm{m}/\\mathrm{s}', snippet: '\\mathrm{m}/\\mathrm{s}' },
      { title: 'Aceleración (m/s²)', previewLatex: '\\mathrm{m}/\\mathrm{s}^2', snippet: '\\mathrm{m}/\\mathrm{s}^2' },
      { title: 'Kilogramos (kg)', previewLatex: '\\mathrm{kg}', snippet: '\\mathrm{kg}' },
      { title: 'Kilonewton (kN)', previewLatex: '\\mathrm{kN}', snippet: '\\mathrm{kN}' },
      { title: 'Megapascal (MPa)', previewLatex: '\\mathrm{MPa}', snippet: '\\mathrm{MPa}' },
      { title: 'Condición (si ...)', previewLatex: '\\text{si }\\square', snippet: '\\text{si }\\square' },
    ],
  },
  {
    id: 'matrix',
    label: 'Matriz',
    iconLatex: '\\begin{smallmatrix}\\square&\\square\\\\\\square&\\square\\end{smallmatrix}',
    items: [
      { title: 'Vector fila 1×2', previewLatex: '\\begin{pmatrix} \\square & \\square \\end{pmatrix}', snippet: '\\begin{pmatrix} \\square & \\square \\end{pmatrix}' },
      { title: 'Vector columna 2×1', previewLatex: '\\begin{pmatrix} \\square \\\\ \\square \\end{pmatrix}', snippet: '\\begin{pmatrix} \\square \\\\ \\square \\end{pmatrix}' },
      { title: 'Matriz 2×2 (paréntesis)', previewLatex: '\\begin{pmatrix} \\square & \\square \\\\ \\square & \\square \\end{pmatrix}', snippet: '\\begin{pmatrix} \\square & \\square \\\\ \\square & \\square \\end{pmatrix}' },
      { title: 'Matriz 2×2 (corchetes)', previewLatex: '\\begin{bmatrix} \\square & \\square \\\\ \\square & \\square \\end{bmatrix}', snippet: '\\begin{bmatrix} \\square & \\square \\\\ \\square & \\square \\end{bmatrix}' },
      { title: 'Matriz 3×3', previewLatex: '\\begin{pmatrix} \\square & \\square & \\square \\\\ \\square & \\square & \\square \\\\ \\square & \\square & \\square \\end{pmatrix}', snippet: '\\begin{pmatrix} \\square & \\square & \\square \\\\ \\square & \\square & \\square \\\\ \\square & \\square & \\square \\end{pmatrix}' },
      { title: 'Determinante 2×2', previewLatex: '\\begin{vmatrix} \\square & \\square \\\\ \\square & \\square \\end{vmatrix}', snippet: '\\begin{vmatrix} \\square & \\square \\\\ \\square & \\square \\end{vmatrix}' },
    ],
  },
];

export function renderKatexSafe(tex: string, displayMode = false): string {
  try {
    const html = renderKatexToStringLazy(tex || '\\square', {
      displayMode,
      throwOnError: false,
      strict: false,
    });
    if (html !== null) return html;
    return renderLatexFallbackHtml(tex || '');
  } catch {
    // Muestra el código LaTeX en texto plano seguro si falla el renderizado
    const escaped = String(tex || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<code class="font-mono text-xs break-all">${escaped}</code>`;
  }
}

/**
 * Highlights the active \square placeholder in KaTeX preview when editing live on the canvas
 * so it looks like an active shaded placeholder slot.
 */
export function highlightActiveSlotLatex(latex: string, cursorPos: number): string {
  const target = '\\square';
  if (!latex.includes(target)) return latex;

  // Find the \square enclosing or closest after cursorPos, otherwise the first \square
  let bestIdx = latex.indexOf(target, Math.max(0, cursorPos - target.length));
  if (bestIdx === -1) {
    bestIdx = latex.indexOf(target);
  }
  if (bestIdx === -1) return latex;

  return (
    latex.slice(0, bestIdx) +
    '\\colorbox{#cbd5e1}{\\square}' +
    latex.slice(bestIdx + target.length)
  );
}
