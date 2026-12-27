/*
 * A faint drift of produce and herb line drawings behind a screen's content. The drawings are our own simple strokes
 * (no fills, no third-party art), one 480 px tile that repeats. The layer is fixed, does not take pointer events, and
 * only its transform animates, so it costs no layout and no scroll repaint. CSS in web/src/index.css ("Motion").
 */

const TILE = 480;

const PETAL = 'M0 0Q8-10 0-26Q-8-10 0 0Z';

type Piece = {
  /** Where the drawing sits in the tile, and how it is turned and scaled. */
  x: number;
  y: number;
  r: number;
  s: number;
  /** Stroke paths drawn around the origin. */
  paths: string[];
  /** Star anise only: each petal is one turn of PETAL, in degrees. */
  petals?: number[];
};

// Each drawing is written around its own origin, then moved into place within the tile.
const PIECES: Piece[] = [
  {
    // Chilli, stem up
    x: 70,
    y: 70,
    r: -20,
    s: 1.1,
    paths: [
      'M0 0C10-4 22-2 26 8C30 22 22 42 12 52C8 56 4 56 2 52C-2 40-6 22-6 12C-6 4-4 2 0 0Z',
      'M0 0C2-8 6-12 12-14',
      'M0 0C-4-6-10-4-12 0C-6 2-2 2 0 0',
    ],
  },
  {
    // Garlic bulb
    x: 240,
    y: 84,
    r: 0,
    s: 1,
    paths: [
      'M0-34C26-34 36-4 34 14C32 36 16 44 0 44C-16 44-32 36-34 14C-36-4-26-34 0-34Z',
      'M-12-30C-20 0-18 30 0 44',
      'M12-30C20 0 18 30 0 44',
      'M-4-34C-4-44 4-44 4-34',
      'M-6 44L-8 52M0 44L0 54M6 44L8 52',
    ],
  },
  {
    // Herb sprig
    x: 390,
    y: 100,
    r: 25,
    s: 1,
    paths: [
      'M0 60C0 30 2 0 0-40',
      'M0 46C-16 38-22 22-18 12C-6 14 0 26 0 46',
      'M0 34C14 26 20 12 16 2C6 4 0 16 0 34',
      'M0 16C-14 10-18-4-12-12C-4-8 0 2 0 16',
      'M0-40C-8-30-6-16 0-10C6-16 8-30 0-40',
    ],
  },
  {
    // Onion
    x: 150,
    y: 270,
    r: 0,
    s: 1,
    paths: [
      'M0-40C4-26 30-20 30 6C30 30 16 42 0 42C-16 42-30 30-30 6C-30-20-4-26 0-40Z',
      'M-16 14C-10 26 10 26 16 14',
      'M-4 42L-8 50M0 42L0 52M4 42L8 50',
    ],
  },
  {
    // Lemon slice, with its segments
    x: 340,
    y: 300,
    r: 10,
    s: 1,
    paths: [
      'M0-34A34 34 0 1 1 0 34A34 34 0 1 1 0-34Z',
      'M0-28A28 28 0 1 1 0 28A28 28 0 1 1 0-28Z',
      'M0-28V0M24.2-14L0 0M24.2 14L0 0M0 28V0M-24.2 14L0 0M-24.2-14L0 0',
    ],
  },
  {
    // Wheat, stem down from the root
    x: 60,
    y: 430,
    r: 10,
    s: 1,
    paths: [
      'M0 0L0-110',
      ...[-20, -34, -48, -62, -76, -90].flatMap((y) => [`M0 ${y}Q-10 ${y - 6}-6 ${y - 14}`, `M0 ${y}Q10 ${y - 6} 6 ${y - 14}`]),
      'M0-110Q-6-100-6-94',
      'M0-110Q6-100 6-94',
    ],
  },
  {
    // Star anise: eight petals and a centre
    x: 400,
    y: 420,
    r: 0,
    s: 1,
    paths: ['M0 0m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
    petals: [0, 45, 90, 135, 180, 225, 270, 315],
  },
  {
    // Bay leaf with its midrib
    x: 210,
    y: 420,
    r: -30,
    s: 1,
    paths: ['M0-40C16-20 16 20 0 40C-16 20-16-20 0-40Z', 'M0-36L0 36'],
  },
];

export function ProduceDrift() {
  return (
    <div className="produce-drift" aria-hidden="true">
      <svg className="produce-drift-art" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="produce-tile" width={TILE} height={TILE} patternUnits="userSpaceOnUse">
            {PIECES.map((piece, i) => (
              <g key={i} transform={`translate(${piece.x} ${piece.y}) rotate(${piece.r}) scale(${piece.s})`}>
                {piece.paths.map((d, j) => (
                  <path key={j} d={d} />
                ))}
                {piece.petals?.map((a) => <path key={a} d={PETAL} transform={`rotate(${a})`} />)}
              </g>
            ))}
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#produce-tile)" />
      </svg>
    </div>
  );
}
