export interface EquationPicture {
  svg: string;
  w: number;
  h: number;
}

/** What is wrong with an equation, in a message for people. */
export class BadEquation extends Error {
  override name = 'BadEquation';
}

/** Turns LaTeX into a picture. What this needs is large, and is only loaded with the first equation. */
export async function renderEquation(latex: string, fontSize = 16): Promise<EquationPicture> {
  const { render } = await import('./mathjax.ts');
  return render(latex, fontSize);
}
