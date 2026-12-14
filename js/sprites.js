// Sprites dibujados a mano, píxel por píxel.
// Cada sprite se escribe como filas de caracteres; cada carácter es un color de la paleta.
// Los sprites con `half` se dibujan sólo en su mitad izquierda y se reflejan,
// y luego se aplican `patch` (detalles asimétricos) para que no se vean "perfectos".

export const PAL = {
  o: '#2b1d2f', // tinta (contorno ciruela, no negro)
  k: '#4a2f4f', // sombra profunda
  w: '#fff6e3', // blanco cálido
  '.': null,
};

const AVATARS = {
  gato: {
    label: 'Gato',
    pal: { c: '#ef8a3c', d: '#c4612f', p: '#e88ea6', n: '#d9506f', e: '#2b1d2f' },
    half: [
      '........',
      '........',
      '.oo.....',
      '.odo....',
      '.odpo...',
      '.occoooo',
      'occccccc',
      'occccccc',
      'occcwocc',
      'occcoocc',
      'ocpccccn',
      'occcccco',
      'occcccoc',
      '.occcccc',
      '..oooooo',
      '........',
    ],
    patch: [[4, 6, 'd'], [5, 6, 'd'], [11, 7, 'd'], [3, 13, 'd'], [4, 13, 'd']],
  },
  rana: {
    label: 'Rana',
    pal: { g: '#6bab5a', d: '#3f7a4a', l: '#c3dd7e', p: '#e88ea6', e: '#2b1d2f' },
    half: [
      '........',
      '........',
      '..oooo..',
      '.owwwwo.',
      '.owwoeo.',
      '.owwooo.',
      'ogoooogo',
      'oggggggg',
      'oggggggg',
      'opgggggg',
      'ogoggggg',
      'oggooooo',
      'odglllll',
      '.oddllll',
      '..oooooo',
      '........',
    ],
    patch: [[13, 7, 'd'], [12, 8, 'd'], [2, 7, 'l']],
  },
  hongo: {
    label: 'Hongo',
    pal: { r: '#d95b43', d: '#a8412f', s: '#f6e7c8', t: '#d9bf8c', e: '#2b1d2f', p: '#e88ea6' },
    half: [
      '........',
      '....oooo',
      '..oorrrr',
      '.orrwwrr',
      '.orwwwrr',
      'orrwwrrr',
      'orrrrrrw',
      'orrrrrww',
      'odrrrrrr',
      '.ooooooo',
      '...ossss',
      '...ostes',
      '...ospes',
      '...otsss',
      '...ooooo',
      '........',
    ],
    patch: [[9, 11, 's'], [9, 12, 's'], [7, 13, 'o'], [8, 13, 'o'], [12, 3, 'w'], [11, 4, 'r'], [13, 8, 'd'], [12, 8, 'd'], [3, 8, 'r']],
  },
  fantasma: {
    label: 'Fantasma',
    pal: { s: '#cdbfe0', e: '#2b1d2f', p: '#e88ea6' },
    half: [
      '........',
      '.....ooo',
      '...oowww',
      '..owwwww',
      '.owwwwww',
      '.owwwwww',
      'owwweeww',
      'owwweeww',
      'owpwwwww',
      'owwwwwwo',
      'owwwwwwo',
      'oswwwwww',
      'osswwwww',
      'ossswsss',
      'osoossos',
      'o..oo.oo',
    ],
    patch: [[4, 6, 'w'], [11, 7, 'w'], [13, 8, 'w'], [12, 8, 'p']],
  },
  ajolote: {
    label: 'Ajolote',
    pal: { p: '#f2a7b8', d: '#e07a96', g: '#d9506f', e: '#2b1d2f' },
    half: [
      '........',
      '........',
      '........',
      '....oooo',
      'g..opppp',
      'gooppppp',
      '..oppppp',
      'ggopeppp',
      '..opeppp',
      'ggodpppp',
      '..oppopp',
      '..opppoo',
      '...opppp',
      '....oooo',
      '........',
      '........',
    ],
    patch: [[15, 4, '.'], [14, 4, 'g'], [13, 5, 'o'], [15, 5, 'g'], [14, 5, 'o'], [4, 4, 'd'], [5, 4, 'd'], [10, 4, 'd'], [11, 4, 'd']],
  },
  robot: {
    label: 'Robot',
    pal: { m: '#b7c6d4', n: '#6b7f99', y: '#f4c95d', b: '#7fe0d0', r: '#d95b43' },
    half: [
      '......oo',
      '.....oyy',
      '......oo',
      '.......o',
      '..oooooo',
      '..ommmmm',
      'onommmmm',
      'onomoooo',
      'onomokbk',
      'onomokkk',
      '..omoooo',
      '..ommmmm',
      '..omnmnm',
      '..ommmmm',
      '..oooooo',
      '........',
    ],
    patch: [[7, 1, 'w'], [12, 5, 'n'], [12, 6, 'n'], [3, 13, 'n'], [4, 13, 'n'], [11, 5, 'r'], [12, 11, 'n']],
  },
  calaverita: {
    label: 'Calaverita',
    pal: { p: '#e88ea6', y: '#f4c95d', b: '#4fa3a5', g: '#6bab5a' },
    half: [
      '........',
      '....oooo',
      '..oowwww',
      '.owwwwwp',
      '.owwwwpy',
      'owwwwwwp',
      'owwbbbww',
      'owbkkkbw',
      'owbkkkbw',
      'owwbbbww',
      'owwwwwwk',
      '.owwwwww',
      '..owkwkw',
      '...owwww',
      '....oooo',
      '........',
    ],
    patch: [[1, 5, 'g'], [14, 5, 'g'], [2, 4, 'y'], [13, 4, 'y'], [4, 7, 'w'], [11, 7, 'w']],
  },
  pollito: {
    label: 'Pollito',
    pal: { y: '#f4c95d', d: '#d99a2b', b: '#ef8a3c', p: '#e88ea6', e: '#2b1d2f' },
    half: [
      '........',
      '........',
      '....oooo',
      '...oyyyy',
      '..oyyyyy',
      '.oyyyyyy',
      '.oyyyyyy',
      'oyyyeyyy',
      'oyyyeyyy',
      'oypyyybb',
      'oyyyyyyb',
      'oyyyyyyy',
      'odyyyyyy',
      '.oddyyyy',
      '..oooooo',
      '........',
    ],
    patch: [[7, 1, 'o'], [8, 0, 'o'], [9, 0, 'o'], [8, 1, 'y'], [9, 1, 'o'], [12, 12, 'd'], [13, 12, 'd'], [12, 13, 'd'], [9, 9, 'b'], [6, 9, 'o'], [9, 9, 'o']],
  },
};

const ITEMS = {
  corona: {
    pal: { y: '#f4c95d', d: '#d99a2b', r: '#d95b43', b: '#4fa3a5' },
    half: [
      '.o....',
      'oyo..o',
      'oyyooy',
      'oyyyyy',
      'oyryyy',
      'oyyyyy',
      'oddddd',
      'oooooo',
    ],
    patch: [[8, 4, 'b'], [3, 4, 'y']],
  },
  lapiz: {
    pal: { y: '#f4c95d', d: '#d99a2b', p: '#e88ea6', s: '#f6e7c8', m: '#b7c6d4' },
    rows: [
      '.........ooo',
      '........oppo',
      '.......ommpo',
      '......oyymo.',
      '.....oyydo..',
      '....oyydo...',
      '...oyydo....',
      '..ossdo.....',
      '.ossso......',
      '.ooso.......',
      'ooo.........',
      '............',
    ],
  },
  hoja: {
    pal: { s: '#f6e7c8', t: '#d9bf8c', r: '#d95b43', b: '#3d6e9e' },
    rows: [
      'oooooooooo..',
      'osssssssoso.',
      'osrrrsssosso',
      'ossssssooooo',
      'osbbsbbbssso',
      'osssssssssso',
      'osbbbsbbsbso',
      'osssssssssso',
      'osbbsbbbbsso',
      'osssssssssso',
      'otttttttttto',
      'oooooooooooo',
    ],
  },
  estrella: {
    pal: { y: '#f4c95d', d: '#d99a2b' },
    half: [
      '....o',
      '...oy',
      '...oy',
      'oooyy',
      'oyyyy',
      '.oyyy',
      '..oyd',
      '.oyyo',
      'oydo.',
      'oo...',
    ],
  },
  reloj: {
    pal: { r: '#d95b43', s: '#f6e7c8', t: '#d9bf8c' },
    half: [
      '.oo.oo',
      'orro.o',
      'oroooo',
      '.ossss',
      'ossssd',
      'ossssd',
      'ossssd',
      'otssss',
      '.ottss',
      '..oooo',
    ],
    patch: [[5, 4, 'o'], [5, 5, 'o'], [5, 6, 'o'], [6, 6, 'o'], [7, 6, 'o'], [6, 4, 's'], [6, 5, 's'], [6, 3, 'o'], [5, 3, 's']],
  },
  candado: {
    pal: { m: '#b7c6d4', n: '#6b7f99', y: '#f4c95d', d: '#d99a2b' },
    half: [
      '...ooo',
      '..okkk',
      '..ok..',
      '..ok..',
      'oooooo',
      'oyyyyy',
      'oyyyyo',
      'oyyyyo',
      'oddddd',
      'oooooo',
    ],
    patch: [[1, 5, 'w']],
  },
  palomita: {
    pal: { g: '#6bab5a', d: '#3f7a4a' },
    rows: [
      '.......ooo',
      '......oggo',
      'ooo..oggo.',
      'oggooggo..',
      'oggggggo..',
      '.ogggdo...',
      '..oggo....',
      '...oo.....',
    ],
  },
  tache: {
    pal: { r: '#d95b43', d: '#a8412f' },
    half: [
      'ooo..',
      'orro.',
      'orrro',
      '.orrr',
      '..orr',
      '..orr',
      '.orrr',
      'orrdo',
      'ordo.',
      'ooo..',
    ],
  },
  bocina: {
    pal: { m: '#f6e7c8', n: '#d9bf8c' },
    rows: [
      '....oo....',
      '...omo....',
      'oooomo..o.',
      'ommmmo.o..',
      'ommmmo..o.',
      'onnnno.o..',
      'oooono..o.',
      '...ono....',
      '....oo....',
    ],
  },
  mudo: {
    pal: { m: '#f6e7c8', n: '#d9bf8c', r: '#d95b43' },
    rows: [
      '....oo....',
      '...omo....',
      'oooomo....',
      'ommmmo.r.r',
      'ommmmo..r.',
      'onnnno.r.r',
      'oooono....',
      '...ono....',
      '....oo....',
    ],
  },
  flecha: {
    pal: { s: '#fff6e3' },
    rows: [
      '...o....',
      '...oo...',
      'ooooso..',
      'osssssso',
      'osssssso',
      'ooooso..',
      '...oo...',
      '...o....',
    ],
  },
};

function expand(def) {
  let rows;
  if (def.half) {
    rows = def.half.map((r) => r + [...r].reverse().join(''));
  } else {
    rows = def.rows.slice();
  }
  const grid = rows.map((r) => [...r]);
  for (const [x, y, ch] of def.patch || []) {
    if (grid[y] && x < grid[y].length) grid[y][x] = ch;
  }
  return { grid, pal: { ...PAL, ...def.pal } };
}

export const AVATAR_IDS = Object.keys(AVATARS);
export const avatarLabel = (id) => (AVATARS[id] || AVATARS.gato).label;

export function getSprite(name) {
  const def = AVATARS[name] || ITEMS[name];
  if (!def) return null;
  return expand(def);
}

export const ALL_SPRITES = [...Object.keys(AVATARS), ...Object.keys(ITEMS)];
