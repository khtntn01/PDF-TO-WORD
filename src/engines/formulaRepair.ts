import katex from 'katex';

const UNICODE_TO_LATEX_IN_MATH: Array<[RegExp, string]> = [
  [/≤/g, '\\le '],
  [/≥/g, '\\ge '],
  [/≠/g, '\\ne '],
  [/≈/g, '\\approx '],
  [/∞/g, '\\infty '],
  [/×/g, '\\times '],
  [/÷/g, '\\div '],
  [/±/g, '\\pm '],
  [/⋅/g, '\\cdot '],
  [/→/g, '\\to '],
  [/⇒/g, '\\Rightarrow '],
  [/⇔/g, '\\Leftrightarrow '],
  [/∈/g, '\\in '],
  [/∉/g, '\\notin '],
  [/⊂/g, '\\subset '],
  [/∪/g, '\\cup '],
  [/∩/g, '\\cap '],
  [/∅/g, '\\emptyset '],
  [/∀/g, '\\forall '],
  [/∃/g, '\\exists '],
  [/⊥/g, '\\perp '],
  [/∥/g, '\\parallel '],
  [/△/g, '\\triangle '],
  [/∠/g, '\\angle '],
  [/°/g, '^\\circ '],
  [/α/g, '\\alpha '],
  [/β/g, '\\beta '],
  [/γ/g, '\\gamma '],
  [/δ/g, '\\delta '],
  [/θ/g, '\\theta '],
  [/λ/g, '\\lambda '],
  [/μ/g, '\\mu '],
  [/π/g, '\\pi '],
  [/φ/g, '\\varphi '],
  [/ω/g, '\\omega '],
  [/Δ/g, '\\Delta '],
  [/Ω/g, '\\Omega '],
  [/∑/g, '\\sum '],
  [/∫/g, '\\int '],
];

/**
 * Cleans and auto-repairs common LaTeX syntax issues before passing to KaTeX or OMML export.
 */
export function repairLatexExpression(expr: string): string {
  let s = expr.trim();
  for (const [re, rep] of UNICODE_TO_LATEX_IN_MATH) {
    s = s.replace(re, rep);
  }

  // Repair bare commands like \sqrt x -> \sqrt{x}, \vec x -> \vec{x}
  s = s.replace(/\\(sqrt|vec|bar|hat|widehat|overline)\s+([A-Za-z0-9])(?![A-Za-z0-9{])/g, '\\$1{$2}');
  // Repair \frac 1 2 -> \frac{1}{2}
  s = s.replace(/\\frac\s+([A-Za-z0-9])\s+([A-Za-z0-9])/g, '\\frac{$1}{$2}');

  // Balance curly braces { }
  let openCount = 0;
  let balanced = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{' && s[i - 1] !== '\\') {
      openCount++;
      balanced += ch;
    } else if (ch === '}' && s[i - 1] !== '\\') {
      if (openCount > 0) {
        openCount--;
        balanced += ch;
      }
    } else {
      balanced += ch;
    }
  }
  if (openCount > 0) {
    balanced += '}'.repeat(openCount);
  }

  return balanced.replace(/\s{2,}/g, ' ').trim();
}

export function validateKatexFormula(latex: string): { valid: boolean; repaired: string } {
  const repaired = repairLatexExpression(latex);
  try {
    katex.renderToString(repaired, { throwOnError: true, strict: false });
    return { valid: true, repaired };
  } catch {
    return { valid: false, repaired };
  }
}

export function repairAllFormulasInText(text: string): string {
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => `$$${repairLatexExpression(expr)}$$`)
    .replace(/\$([^$\n]+?)\$/g, (_, expr) => `$${repairLatexExpression(expr)}$`);
}
