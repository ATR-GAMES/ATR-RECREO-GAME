import { getSprite } from './sprites.js?v=89ccc59';

// ---------------------------------------------------------------------------
// Sprites → <img>
// ---------------------------------------------------------------------------

const cache = new Map();

export function spriteCanvas(name) {
  const s = getSprite(name);
  if (!s) return null;
  const h = s.grid.length;
  const w = Math.max(...s.grid.map((r) => r.length));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  s.grid.forEach((row, y) =>
    row.forEach((ch, x) => {
      const col = s.pal[ch];
      if (!col) return;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  return c;
}

export function spriteURL(name) {
  if (!cache.has(name)) {
    const c = spriteCanvas(name);
    cache.set(name, c ? { url: c.toDataURL(), w: c.width, h: c.height } : null);
  }
  return cache.get(name);
}

// Devuelve el HTML de un sprite escalado a múltiplos enteros (nunca borroso).
export function spr(name, scale = 3, cls = '') {
  const s = spriteURL(name);
  if (!s) return '';
  return `<img class="spr ${cls}" src="${s.url}" width="${s.w * scale}" height="${s.h * scale}" alt="" draggable="false">`;
}

// ---------------------------------------------------------------------------
// Escena de fondo: atardecer en el pueblo
// ---------------------------------------------------------------------------

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const SKY = ['#1d1830', '#272040', '#332a55', '#45386e', '#5e4581', '#7f5088', '#a85d86', '#cf7280', '#ea8f78', '#f4b27a'];

// Generador pseudoaleatorio con semilla: la escena siempre se ve igual, como si estuviera pintada.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function startScene(canvas) {
  const ctx = canvas.getContext('2d');
  // Escena quieta, como una pintura: menos distracción mientras se juega.
  const reduce = true;
  let W = 0;
  let H = 0;
  let scale = 4;
  let horizon = 0;
  let sky;
  let land;
  let stars = [];
  let clouds = [];
  let windows = [];
  let flies = [];
  let flags = [];
  let frame = 0;

  function off(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function build() {
    scale = window.innerWidth < 700 ? 3 : 4;
    W = Math.ceil(window.innerWidth / scale);
    H = Math.ceil(window.innerHeight / scale);
    canvas.width = W;
    canvas.height = H;
    horizon = Math.floor(H * 0.74);
    const r = rng(1987);

    // Cielo con tramado ordenado (dithering), banda por banda.
    sky = off(W, H);
    const sc = sky.getContext('2d');
    const img = sc.createImageData(W, H);
    const rgb = SKY.map((hx) => [parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16)]);
    for (let y = 0; y < H; y++) {
      const t = Math.min(1, y / horizon) * (SKY.length - 1);
      const i = Math.floor(t);
      const f = t - i;
      for (let x = 0; x < W; x++) {
        const pick = f * 16 > BAYER[y % 4][x % 4] ? Math.min(i + 1, SKY.length - 1) : i;
        const o = (y * W + x) * 4;
        img.data[o] = rgb[pick][0];
        img.data[o + 1] = rgb[pick][1];
        img.data[o + 2] = rgb[pick][2];
        img.data[o + 3] = 255;
      }
    }
    sc.putImageData(img, 0, 0);

    // Luna con cráteres y halo tramado.
    const narrow = window.innerWidth < 700;
    const mx = narrow ? Math.floor(W * 0.88) : Math.floor(W * 0.86);
    const my = narrow ? Math.floor(H * 0.27) : Math.floor(H * 0.3);
    const mr = 9;
    for (let y = -mr - 6; y <= mr + 6; y++) {
      for (let x = -mr - 6; x <= mr + 6; x++) {
        const d = Math.sqrt(x * x + y * y);
        if (d <= mr) {
          sc.fillStyle = '#f6e7c8';
          if (x + y > 6 && d > mr - 3) sc.fillStyle = '#e2c799';
          sc.fillRect(mx + x, my + y, 1, 1);
        } else if (d <= mr + 5 && (x + y + 100) % 2 === 0 && BAYER[(y + 40) % 4][(x + 40) % 4] > (d - mr) * 3) {
          sc.fillStyle = 'rgba(246,231,200,0.18)';
          sc.fillRect(mx + x, my + y, 1, 1);
        }
      }
    }
    sc.fillStyle = '#d9bf8c';
    [[-3, -2, 2], [2, 3, 2], [-1, 4, 1], [4, -4, 1]].forEach(([x, y, s]) => sc.fillRect(mx + x, my + y, s, s));

    // Estrellas
    stars = [];
    const nStars = Math.floor((W * horizon) / 220);
    for (let i = 0; i < nStars; i++) {
      const y = Math.floor(Math.pow(r(), 1.6) * horizon * 0.75);
      stars.push({ x: Math.floor(r() * W), y, tw: r() < 0.3, ph: Math.floor(r() * 40), big: r() < 0.06 });
    }

    // Nubes
    clouds = [];
    for (let i = 0; i < Math.max(3, Math.floor(W / 70)); i++) {
      clouds.push(makeCloud(r, Math.floor(r() * W), Math.floor(horizon * (0.25 + r() * 0.45)), 0.04 + r() * 0.06));
    }

    // Tierra: cerros, pueblito, árboles.
    land = off(W, H);
    const lc = land.getContext('2d');
    const ridge = (base, amp, freq, phase, color) => {
      const ys = [];
      lc.fillStyle = color;
      for (let x = 0; x < W; x++) {
        const y = Math.floor(base - amp * (Math.sin(x * freq + phase) * 0.6 + Math.sin(x * freq * 2.3 + phase * 1.7) * 0.4));
        ys.push(y);
        lc.fillRect(x, y, 1, H - y);
      }
      return ys;
    };
    ridge(horizon - 6, 10, 0.021, 1.2, '#5a4277');
    // tramado entre capa lejana y media
    const mid = ridge(horizon + 4, 6, 0.033, 4.1, '#3f2f5e');
    const front = ridge(horizon + 18, 4, 0.05, 2.2, '#2a2042');

    windows = [];
    // Casitas sobre el cerro medio
    let x = 6 + Math.floor(r() * 12);
    while (x < W - 14) {
      if (r() < 0.55) {
        const w = 7 + Math.floor(r() * 4);
        const h = 5 + Math.floor(r() * 3);
        const gy = Math.max(mid[x], mid[Math.min(W - 1, x + w)]) + 1;
        drawHouse(lc, x, gy, w, h, r);
        windows.push({ x: x + 2 + Math.floor(r() * (w - 4)), y: gy - h + 2, on: r() < 0.8, ph: Math.floor(r() * 200) });
        x += w + 3 + Math.floor(r() * 10);
      } else {
        // pino
        drawPine(lc, x, mid[x] + 1, 4 + Math.floor(r() * 4), '#2f2348');
        x += 5 + Math.floor(r() * 8);
      }
    }
    // Árboles del frente
    for (let i = 0; i < W / 9; i++) {
      const tx = Math.floor(r() * W);
      drawPine(lc, tx, front[tx] + 1, 5 + Math.floor(r() * 6), '#1f1832');
    }
    // Suelo frontal tramado
    for (let y = horizon + 24; y < H; y++) {
      for (let xx = 0; xx < W; xx++) {
        if (BAYER[y % 4][xx % 4] < (y - horizon - 24) * 1.5) {
          lc.fillStyle = '#1a1429';
          lc.fillRect(xx, y, 1, 1);
        }
      }
    }

    flies = Array.from({ length: Math.max(5, Math.floor(W / 40)) }, () => ({
      x: r() * W,
      y: horizon + 6 + r() * (H - horizon - 10),
      vx: (r() - 0.5) * 0.4,
      vy: (r() - 0.5) * 0.2,
      ph: Math.floor(r() * 60),
    }));

    // Papel picado colgado arriba
    flags = [];
    const colors = [
      ['#e88ea6', '#f5b8c8'],
      ['#f4c95d', '#fbe39b'],
      ['#4fa3a5', '#7cc4c2'],
      ['#ef8a3c', '#f6ae72'],
      ['#6bab5a', '#93c97f'],
      ['#9b7fd1', '#bca6e6'],
    ];
    const step = 14;
    for (let fx = 2, i = 0; fx < W - 10; fx += step, i++) {
      const [color, light] = colors[i % colors.length];
      flags.push({ x: fx, color, light, pat: (i * 2 + Math.floor(i / 3)) % 3 });
    }
  }

  function makeCloud(r, x, y, speed) {
    const w = 18 + Math.floor(r() * 26);
    const puffs = [];
    let px = 0;
    while (px < w) {
      const rad = 3 + Math.floor(r() * 5);
      puffs.push([px, rad]);
      px += rad + Math.floor(r() * 3);
    }
    const c = off(w + 12, 14);
    const cc = c.getContext('2d');
    for (let yy = 0; yy < 14; yy++) {
      for (let xx = 0; xx < w + 12; xx++) {
        let inside = false;
        for (const [pcx, rad] of puffs) {
          const dx = xx - pcx - 4;
          const dy = yy - 10;
          if (dx * dx + dy * dy <= rad * rad && yy <= 11) inside = true;
        }
        if (!inside) continue;
        cc.fillStyle = yy >= 9 ? '#a8708f' : yy <= 5 ? '#f0b9a8' : '#cf8f9d';
        cc.fillRect(xx, yy, 1, 1);
      }
    }
    return { c, x, y, speed };
  }

  function drawHouse(c, x, gy, w, h, r) {
    const wall = ['#6a4d7a', '#5d4570', '#73517a'][Math.floor(r() * 3)];
    c.fillStyle = wall;
    c.fillRect(x, gy - h, w, h);
    c.fillStyle = '#4a3560';
    c.fillRect(x + w - 2, gy - h, 2, h);
    // techo de teja
    c.fillStyle = '#8a3f4f';
    for (let i = 0; i < 3; i++) c.fillRect(x - 1 + i, gy - h - 1 - i, w + 2 - i * 2, 1);
    // puerta
    c.fillStyle = '#2b1d2f';
    c.fillRect(x + 1, gy - 3, 2, 3);
  }

  function drawPine(c, x, gy, h, color) {
    c.fillStyle = color;
    for (let i = 0; i < h; i++) {
      const half = Math.floor((i / h) * (h / 2.4));
      c.fillRect(x - half, gy - h + i, half * 2 + 1, 1);
    }
  }

  function draw() {
    ctx.drawImage(sky, 0, 0);
    // estrellas
    for (const s of stars) {
      const blink = s.tw && (frame + s.ph) % 40 < 6;
      if (blink) continue;
      ctx.fillStyle = s.y < horizon * 0.3 ? '#fff6e3' : '#f6d9c0';
      ctx.fillRect(s.x, s.y, 1, 1);
      if (s.big && (frame + s.ph) % 24 < 12) {
        ctx.fillStyle = 'rgba(255,246,227,0.55)';
        ctx.fillRect(s.x - 1, s.y, 1, 1);
        ctx.fillRect(s.x + 1, s.y, 1, 1);
        ctx.fillRect(s.x, s.y - 1, 1, 1);
        ctx.fillRect(s.x, s.y + 1, 1, 1);
      }
    }
    // nubes
    for (const cl of clouds) {
      if (!reduce) cl.x += cl.speed;
      if (cl.x > W + 4) cl.x = -cl.c.width;
      ctx.drawImage(cl.c, Math.floor(cl.x), cl.y);
    }
    ctx.drawImage(land, 0, 0);
    // ventanas
    for (const w of windows) {
      const flick = (frame + w.ph) % 220 === 0;
      if (flick && !reduce) w.on = !w.on;
      ctx.fillStyle = w.on ? '#f4c95d' : '#3a2b4d';
      ctx.fillRect(w.x, w.y, 2, 2);
      if (w.on) {
        ctx.fillStyle = 'rgba(244,201,93,0.25)';
        ctx.fillRect(w.x - 1, w.y + 2, 4, 1);
      }
    }
    // luciérnagas (desactivadas en la versión tranquila)
    for (const f of []) {
      if (!reduce) {
        f.x += f.vx;
        f.y += f.vy;
        if (frame % 30 === 0) {
          f.vx += (Math.random() - 0.5) * 0.2;
          f.vy += (Math.random() - 0.5) * 0.1;
          f.vx = Math.max(-0.35, Math.min(0.35, f.vx));
          f.vy = Math.max(-0.15, Math.min(0.15, f.vy));
        }
        if (f.x < 0) f.x = W;
        if (f.x > W) f.x = 0;
        if (f.y < horizon) f.vy = Math.abs(f.vy);
        if (f.y > H - 2) f.vy = -Math.abs(f.vy);
      }
      const on = (frame + f.ph) % 60 < 38;
      if (!on) continue;
      ctx.fillStyle = '#f7e98a';
      ctx.fillRect(Math.floor(f.x), Math.floor(f.y), 1, 1);
      ctx.fillStyle = 'rgba(247,233,138,0.3)';
      ctx.fillRect(Math.floor(f.x) - 1, Math.floor(f.y), 1, 1);
      ctx.fillRect(Math.floor(f.x) + 1, Math.floor(f.y), 1, 1);
    }
  }

  // Patrones del papel picado, recortados a mano: '#' papel, '.' hueco.
  const PICADO = [
    [
      '##########',
      '#.##..##.#',
      '##########',
      '####..####',
      '###.##.###',
      '##.#..#.##',
      '###.##.###',
      '####..####',
      '##########',
      '#.#.##.#.#',
    ],
    [
      '##########',
      '##.####.##',
      '#.#.##.#.#',
      '##.####.##',
      '####..####',
      '###....###',
      '####..####',
      '##.####.##',
      '##########',
      '#.##.##.##',
    ],
    [
      '##########',
      '#..####..#',
      '#.######.#',
      '###.##.###',
      '##.#..#.##',
      '##..##..##',
      '##.#..#.##',
      '###.##.###',
      '##########',
      '##.#..#.##',
    ],
  ];

  function drawPapelPicado() {
    const sag = (x) => Math.floor(3 + Math.sin((x / W) * Math.PI) * 5);
    // cuerda (con un pixel de sombra para que se lea sobre el cielo)
    for (let x = 0; x < W; x++) {
      ctx.fillStyle = '#2b1d2f';
      ctx.fillRect(x, sag(x), 1, 1);
    }
    for (const f of flags) {
      const sway = reduce ? 0 : (Math.floor(frame / 7) + f.x * 3) % 5 === 0 ? 1 : 0;
      const top = sag(f.x + 5) + 1;
      const x0 = f.x + sway;
      const pat = PICADO[f.pat];
      for (let y = 0; y < pat.length; y++) {
        for (let x = 0; x < 10; x++) {
          if (pat[y][x] !== '#') continue;
          // flecos de abajo: la última fila sólo pinta donde hay papel
          ctx.fillStyle = y === 0 ? f.light : f.color;
          ctx.fillRect(x0 + x, top + y, 1, 1);
        }
      }
      // sombra del lado derecho, para darle cuerpo al papel
      ctx.fillStyle = 'rgba(29,24,48,0.25)';
      ctx.fillRect(x0 + 10, top + 1, 1, 8);
    }
  }

  let last = 0;
  function loop(t) {
    // 12 cuadros por segundo: el movimiento "a saltitos" se siente hecho a mano.
    if (t - last > 83) {
      last = t;
      frame++;
      draw();
    }
    if (!reduce) requestAnimationFrame(loop);
  }

  build();
  draw();
  if (!reduce) requestAnimationFrame(loop);
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      build();
      draw();
    }, 150);
  });
}

// ---------------------------------------------------------------------------
// Confeti pixel (para el final)
// ---------------------------------------------------------------------------

export function confetti(durationMs = 4000) {
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.appendChild(c);
  const scale = window.innerWidth < 700 ? 3 : 4;
  c.width = Math.ceil(window.innerWidth / scale);
  c.height = Math.ceil(window.innerHeight / scale);
  const ctx = c.getContext('2d');
  const colors = ['#e88ea6', '#f4c95d', '#4fa3a5', '#ef8a3c', '#6bab5a', '#fff6e3', '#9b7fd1'];
  const parts = Array.from({ length: 90 }, () => ({
    x: Math.random() * c.width,
    y: -Math.random() * c.height * 0.6,
    vy: 0.4 + Math.random() * 0.8,
    vx: (Math.random() - 0.5) * 0.4,
    col: colors[Math.floor(Math.random() * colors.length)],
    w: Math.random() < 0.5 ? 1 : 2,
    ph: Math.random() * 10,
  }));
  const start = performance.now();
  let last = 0;
  function tick(t) {
    if (t - last > 50) {
      last = t;
      ctx.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.y += p.vy;
        p.x += p.vx + Math.sin((t / 300) + p.ph) * 0.2;
        ctx.fillStyle = p.col;
        const flip = Math.floor(t / 150 + p.ph) % 2;
        ctx.fillRect(Math.floor(p.x), Math.floor(p.y), flip ? p.w : 1, flip ? 1 : 2);
      }
    }
    if (t - start < durationMs) requestAnimationFrame(tick);
    else c.remove();
  }
  requestAnimationFrame(tick);
}
