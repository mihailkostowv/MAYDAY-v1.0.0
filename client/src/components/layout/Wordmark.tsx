import type { SVGProps } from 'react';

const GLYPHS = {
  M: {
    width: 116,
    path: 'M0 100V0h42l16 30L74 0h42v100H82V52L64 82H52L34 52v48Z',
  },
  A: {
    width: 98,
    path: 'M0 100V32C0 13 13 0 32 0h34c19 0 32 13 32 32v68H64V78H34v22ZM34 54h30V38c0-4-2-6-6-6H40c-4 0-6 2-6 6Z',
  },
  Y: {
    width: 104,
    path: 'M0 0h36l16 30L68 0h36L69 58v42H35V58Z',
  },
  D: {
    width: 98,
    path: 'M0 0h62c21 0 36 15 36 36v28c0 21-15 36-36 36H0ZM34 30v40h20c6 0 10-4 10-10V40c0-6-4-10-10-10Z',
  },
} as const;

type Glyph = keyof typeof GLYPHS;

const TRACKING = 11;
const CORNER = 7;

function layout(word: string, start: number): { x: number; glyphs: Array<{ glyph: Glyph; x: number }> } {
  let x = start;
  const glyphs = [...word].map((letter) => {
    const glyph = letter as Glyph;
    const placed = { glyph, x };
    x += GLYPHS[glyph].width + TRACKING;
    return placed;
  });
  return { x, glyphs };
}

export interface WordmarkProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  height?: number;
}

/**
 * The MAYDAY wordmark, drawn as geometric glyphs on a 100-unit cap height: ultra-heavy
 * stems, small counters, tight tracking and softly rounded corners.
 */
export function Wordmark({ height = 20, ...props }: WordmarkProps) {
  const first = layout('MAY', 0);
  const second = layout('DAY', first.x);
  const width = second.x - TRACKING;
  const pad = CORNER / 2;

  return (
    <svg
      viewBox={`${-pad} ${-pad} ${width + CORNER} ${100 + CORNER}`}
      height={height}
      width={(height * (width + CORNER)) / (100 + CORNER)}
      role="img"
      aria-label="MAYDAY"
      {...props}
    >
      <g fill="currentColor" stroke="currentColor" strokeWidth={CORNER} strokeLinejoin="round" fillRule="evenodd">
        {first.glyphs.map(({ glyph, x }) => (
          <path key={`a${x}`} d={GLYPHS[glyph].path} transform={`translate(${x} 0)`} />
        ))}
      </g>
      <g
        fill="var(--color-accent-strong)"
        stroke="var(--color-accent-strong)"
        strokeWidth={CORNER}
        strokeLinejoin="round"
        fillRule="evenodd"
      >
        {second.glyphs.map(({ glyph, x }) => (
          <path key={`b${x}`} d={GLYPHS[glyph].path} transform={`translate(${x} 0)`} />
        ))}
      </g>
    </svg>
  );
}
