/**
 * Ready-made pieces for the Math lab: chips that add a function at the cursor ("insert")
 * and chips that fill a whole row with an example ("set"). Every "set" example is checked by the tests
 * (it must read correctly and be of the dimension it is listed under).
 */
export type Chip = { label: string; text: string; /** put the cursor this many characters before the end after inserting */ back?: number; set?: boolean; dim?: 2 | 3 };
export type Group = { id: string; title: string; hint?: string; chips: Chip[] };

const ins = (label: string, text = label, back = 0): Chip => ({ label, text, back });
const set = (label: string, text: string, dim: 2 | 3): Chip => ({ label, text, set: true, dim });

const BASICS: Group = {
  id: 'basics', title: 'Basics', hint: 'Tap to add at the cursor',
  chips: [
    ins('x'), ins('y'), ins('z'), ins('π', 'pi'), ins('e'), ins('( )', '()', 1), ins('x²', '^2'), ins('xⁿ', '^()', 1), ins('1/x', '1/'),
    ins('√', 'sqrt()', 1), ins('∛', 'cbrt()', 1), ins('|x|', 'abs()', 1), ins('min', 'min(,)', 2), ins('max', 'max(,)', 2), ins('floor', 'floor()', 1),
  ],
};
const TRIG: Group = {
  id: 'trig', title: 'Trig',
  chips: [
    ins('sin', 'sin()', 1), ins('cos', 'cos()', 1), ins('tan', 'tan()', 1), ins('asin', 'asin()', 1), ins('acos', 'acos()', 1), ins('atan', 'atan()', 1),
    ins('sinh', 'sinh()', 1), ins('cosh', 'cosh()', 1), ins('tanh', 'tanh()', 1), ins('sec', 'sec()', 1), ins('csc', 'csc()', 1), ins('cot', 'cot()', 1),
  ],
};
const LOGEXP: Group = {
  id: 'log', title: 'Log & exp',
  chips: [ins('ln', 'ln()', 1), ins('log₁₀', 'log10()', 1), ins('log₂', 'log2()', 1), ins('log base b', 'log(,)', 2), ins('eˣ', 'e^()', 1), ins('exp', 'exp()', 1), ins('10ˣ', '10^()', 1)],
};
const CALCULUS: Group = {
  id: 'calc', title: 'Calculus', hint: 'diff = derivative · integral = antiderivative, or area when you give limits',
  chips: [
    ins('d/dx', 'diff(, x)', 5), ins('d²/dx²', 'diff(, x, 2)', 8), ins('∂/∂y', 'diff(, y)', 5), ins('∫ f dx', 'integral(, x)', 5), ins('∫ₐᵇ numeric', 'integral(, x, 0, 1)', 12),
    ins('Σ sum', 'sum(, k, 1, 10)', 12),
  ],
};

export const PALETTE_2D: Group[] = [
  BASICS, TRIG, LOGEXP, CALCULUS,
  {
    id: 'poly', title: 'Polynomials & shapes',
    chips: [
      set('Line', 'y = m*x + c', 2), set('Quadratic', 'y = a*x^2 + b*x + c', 2), set('Cubic', 'y = x^3 - 3x', 2), set('Quartic', 'y = x^4 - 5x^2 + 4', 2),
      set('Reciprocal', 'y = 1/x', 2), set('Circle', 'x^2 + y^2 = 9', 2), set('Ellipse', 'x^2/9 + y^2/4 = 1', 2), set('Hyperbola', 'x^2 - y^2 = 1', 2),
    ],
  },
  {
    id: 'ex-trig', title: 'Waves, logs & more',
    chips: [
      set('Sine wave', 'y = a*sin(b*x)', 2), set('Tangent', 'y = tan(x)', 2), set('Damped wave', 'y = e^(-x/5)*cos(3x)', 2), set('ln x', 'y = ln(x)', 2),
      set('eˣ', 'y = e^x', 2), set('Bell curve', 'y = e^(-x^2)', 2), set('√x', 'y = sqrt(x)', 2), set('|x|', 'y = abs(x)', 2), set('Sinc', 'y = sin(x)/x', 2),
    ],
  },
  {
    id: 'ex-calc', title: 'Calculus examples',
    chips: [
      set('Derivative of sin', 'y = diff(sin(x), x)', 2), set('2nd derivative', 'y = diff(x^3, x, 2)', 2), set('Antiderivative', 'y = integral(2x, x)', 2),
      set('Area 0 to 3', 'integral(x^2, x, 0, 3)', 2), set('Running area', 'y = integral(sin(t), t, 0, x)', 2), set('Series', 'y = sum(x^k/k, k, 1, 10)', 2),
    ],
  },
  {
    id: 'ex-eq', title: 'Equations & systems',
    chips: [
      set("y' = y − x", "y' = y - x", 2), set("y' = sin x − y/2", "y' = sin(x) - y/2", 2), set("y' = x·y", "y' = x*y", 2),
      set('Cardioid', 'r = 1 + cos(theta)', 2), set('Rose', 'r = 2*cos(3*theta)', 2), set('Spiral', 'r = theta for theta in [0, 6*pi]', 2),
      set('Lissajous', '(cos(t), sin(2*t))', 2), set('Cycloid', '(t - sin(t), 1 - cos(t)) for t in [0, 4*pi]', 2),
      set('Shade y > x²', 'y > x^2', 2), set('Shade a disc', 'x^2 + y^2 <= 9', 2),
      set('Circle ∩ line', 'x^2 + y^2 = 4 ; y = x', 2), set('Parabola ∩ line', 'y = x^2 ; y = x + 2', 2),
    ],
  },
];

export const PALETTE_3D: Group[] = [
  BASICS, TRIG, LOGEXP, CALCULUS,
  {
    id: 'surf', title: 'Surfaces z = f(x, y)',
    chips: [
      set('Plane', 'z = a*x + b*y + c', 3), set('Paraboloid', 'z = x^2 + y^2', 3), set('Saddle', 'z = x^2 - y^2', 3), set('Ripples', 'z = sin(sqrt(x^2 + y^2))', 3),
      set('Waves', 'z = sin(x)*cos(y)', 3), set('Bell', 'z = 3*e^(-(x^2 + y^2)/4)', 3), set('Monkey saddle', 'z = x^3 - 3*x*y^2', 3), set('Ridge', 'z = abs(x) - abs(y)', 3),
    ],
  },
  {
    id: 'solids', title: 'Solids & implicit surfaces',
    chips: [
      set('Sphere', 'x^2 + y^2 + z^2 = 9', 3), set('Ellipsoid', 'x^2/9 + y^2/4 + z^2 = 1', 3), set('Cylinder', 'x^2 + y^2 = 4', 3), set('Cone', 'z^2 = x^2 + y^2', 3),
      set('Hyperboloid', 'x^2 + y^2 - z^2 = 1', 3), set('Torus', '(sqrt(x^2 + y^2) - 3)^2 + z^2 = 1', 3),
    ],
  },
  {
    id: 'param3', title: 'Curves & parametric surfaces',
    chips: [
      set('Helix', '(cos(t), sin(t), t/3) for t in [0, 6*pi]', 3), set('Sphere (u,v)', '(3*cos(u)*sin(v), 3*sin(u)*sin(v), 3*cos(v))', 3),
      set('Möbius strip', '((2 + v*cos(u/2))*cos(u), (2 + v*cos(u/2))*sin(u), v*sin(u/2)) for u in [0, 2*pi] for v in [-1, 1]', 3),
    ],
  },
  {
    id: 'ex-calc3', title: 'Calculus examples',
    chips: [set('Partial ∂/∂x', 'z = diff(x^2*y, x)', 3), set('Partial ∂/∂y', 'z = diff(sin(x*y), y)', 3), set('Antiderivative in x', 'z = integral(x*y, x)', 3)],
  },
  {
    id: 'sys3', title: 'Where surfaces meet',
    chips: [
      set('Sphere ∩ plane', 'x^2 + y^2 + z^2 = 9 ; z = 1', 3), set('Cylinder ∩ plane', 'x^2 + y^2 = 4 ; z = x + y', 3),
      set('Sphere ∩ 2 planes', 'x^2 + y^2 + z^2 = 3 ; x = y ; z = 1', 3), set('3 planes', 'x + y + z = 6 ; x - y = 0 ; z = 2*x', 3),
    ],
  },
];

export const ALL_SET_CHIPS = (): Chip[] => [...PALETTE_2D, ...PALETTE_3D].flatMap((g) => g.chips).filter((c) => c.set);
