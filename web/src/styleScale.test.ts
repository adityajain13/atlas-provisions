// Keeps the UI on the design system's scales (DESIGN.md in atlas-finances). Font sizes, corner radii and letter-spacing
// come from Tailwind's own classes (text-sm, rounded-lg, tracking-tight). Colours come from tailwind.config.js, so a
// hand-typed hex or rgb() value in a component fails here. Em dashes are kept out of interface text.
import { describe, expect, it } from 'vitest';

// Files exempt from one rule, each with its reason. Keep this list short.
const ALLOW: Record<string, { rule: string; reason: string }[]> = {
  'lib/headline.ts': [
    {
      rule: 'em dash in interface text',
      reason: 'a regex character class that strips dashes from a headline; the dash is never shown',
    },
  ],
};

// Every component, screen and library file (not tests), as its path under web/src and its text.
const SOURCES = Object.fromEntries(
  Object.entries(
    import.meta.glob('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
  )
    .filter(([path]) => !path.endsWith('.test.ts'))
    .map(([path, text]) => [path.slice(2), text]),
);

// Code with comment lines removed, so a comment that mentions a rule does not trip it.
function codeOnly(text: string): string {
  let inBlock = false;
  return text
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (inBlock) {
        if (t.includes('*/')) inBlock = false;
        return '';
      }
      if (t.startsWith('/*')) {
        if (!t.includes('*/')) inBlock = true;
        return '';
      }
      return t.startsWith('//') ? '' : line;
    })
    .join('\n');
}

const RULES: { name: string; pattern: RegExp; fix: string }[] = [
  {
    name: 'hand-typed font size',
    pattern: /\btext-\[\d+(?:\.\d+)?(?:px|rem|em)\]/g,
    fix: 'use text-xs, text-sm, text-base, text-lg, text-xl, text-2xl … text-6xl',
  },
  { name: 'arbitrary corner radius', pattern: /\brounded(?:-[a-z]{1,2})?-\[[^\]]+\]/g, fix: 'use rounded, rounded-md, rounded-lg, rounded-xl, rounded-2xl or rounded-full' },
  { name: 'arbitrary letter-spacing', pattern: /\btracking-\[[^\]]+\]/g, fix: 'use tracking-tight (headings) or tracking-wider (small capitals)' },
  { name: 'arbitrary line height', pattern: /\bleading-\[[^\]]+\]/g, fix: 'use leading-tight, leading-snug, leading-normal or leading-relaxed' },
  { name: 'hex colour', pattern: /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g, fix: 'add the colour to tailwind.config.js and index.css, then use its name' },
  { name: 'rgb, rgba or hsl literal', pattern: /\b(?:rgba?|hsla?)\(/g, fix: 'use a token from tailwind.config.js' },
  {
    name: 'warm or stray palette colour',
    pattern: /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|placeholder|outline)-(?:orange|amber|yellow|red|rose|green|emerald|blue|sky|gray|slate|zinc|neutral|stone|pink|purple|violet|indigo|teal|cyan|lime|fuchsia)-\d+/g,
    fix: 'use herb for money in and actions, warn or warnLight for red, and the neutrals for everything else',
  },
  { name: 'inline font size or radius', pattern: /style=\{\{[^}]*\b(?:fontSize|borderRadius)\b/g, fix: 'use a Tailwind class' },
  { name: 'em dash in interface text', pattern: /—/g, fix: 'use a comma, a colon or a full stop' },
];

describe('style scale', () => {
  it('finds the components', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(20);
  });

  for (const rule of RULES) {
    it(`has no ${rule.name}`, () => {
      const hits = Object.entries(SOURCES).flatMap(([rel, text]) => {
        if (ALLOW[rel]?.some((a) => a.rule === rule.name)) return [];
        return [...codeOnly(text).matchAll(rule.pattern)].map((m) => `${rel}: ${m[0]}`);
      });
      expect(hits, `${rule.fix}:\n${hits.join('\n')}`).toEqual([]);
    });
  }
});
