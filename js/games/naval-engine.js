// Lógica de "Guerra naval": cada quien esconde su flota en un tablero de 10×10 y
// por turnos dispara a una casilla del otro. Gana quien hunde toda la flota rival.
//
// Lo ejecuta el navegador del anfitrión. Como el Ocho Loco, tiene información secreta
// (dónde está cada barco), así que el estado se guarda en tres partes:
//   - publicState(): lo que todos ven (disparos y su resultado, barcos ya hundidos…)
//   - privateFor(pid): la flota de cada jugador, que sólo lee esa persona
//   - serialize(): todo, en la bóveda que sólo lee el anfitrión
// Naval.clientView() arma la pantalla de un jugador con la parte pública + su flota.

import { isBot, addBot, thinkMs, botSay, checkTakeover, seatNames, BOT_LEVELS } from './bots.js?v=89ccc59';

export const SIZE = 10;
export const SHIPS = [
  { id: 'p', name: 'Portaaviones', len: 5 },
  { id: 'a', name: 'Acorazado', len: 4 },
  { id: 'c', name: 'Crucero', len: 3 },
  { id: 's', name: 'Submarino', len: 3 },
  { id: 'd', name: 'Destructor', len: 2 },
];
export const SHIP_BY_ID = Object.fromEntries(SHIPS.map((s) => [s.id, s]));
export const COLS = 'ABCDEFGHIJ';
export const cellName = (x, y) => `${COLS[x]}${y + 1}`;

const PLACE_MS = 90000; // tiempo para acomodar la flota; luego se acomoda sola
const TURN_MS = 30000; // tiempo para disparar estando conectado; luego dispara al azar
const AUTO_MS = 10000; // si al que le toca se desconecta, se dispara por él tras este tiempo
const MAX_SEATS = 2;

export function defaultSettings() {
  return {
    extraShot: true, // si aciertas, vuelves a disparar
    botLevel: 'normal', // qué tan bien disparan los bots
  };
}

export function sanitizeSettings(input, current) {
  const s = { ...current };
  if (typeof input.extraShot === 'boolean') s.extraShot = input.extraShot;
  if (BOT_LEVELS.includes(input.botLevel)) s.botLevel = input.botLevel;
  return s;
}

// Casillas que ocupa un barco: { s: id, x, y, d: 'h' | 'v' }
export function shipCells(ship) {
  const len = SHIP_BY_ID[ship.s]?.len || 0;
  return Array.from({ length: len }, (_, k) => (ship.d === 'v' ? [ship.x, ship.y + k] : [ship.x + k, ship.y]));
}

// ¿La flota es válida? Todos los barcos, una vez cada uno, dentro del tablero y sin encimarse.
export function validFleet(fleet) {
  if (!Array.isArray(fleet) || fleet.length !== SHIPS.length) return false;
  const seen = new Set();
  const used = new Set();
  for (const sh of fleet) {
    if (!sh || !SHIP_BY_ID[sh.s] || seen.has(sh.s) || !['h', 'v'].includes(sh.d)) return false;
    if (!Number.isInteger(sh.x) || !Number.isInteger(sh.y)) return false;
    seen.add(sh.s);
    for (const [x, y] of shipCells(sh)) {
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return false;
      const k = y * SIZE + x;
      if (used.has(k)) return false;
      used.add(k);
    }
  }
  return true;
}

// Flota al azar (la usan el anfitrión y el botón "Al azar" de cada jugador).
export function randomFleet() {
  for (let tries = 0; tries < 200; tries++) {
    const fleet = [];
    const used = new Set();
    let ok = true;
    for (const s of SHIPS) {
      let placed = false;
      for (let k = 0; k < 300 && !placed; k++) {
        const d = Math.random() < 0.5 ? 'h' : 'v';
        const x = Math.floor(Math.random() * (d === 'h' ? SIZE - s.len + 1 : SIZE));
        const y = Math.floor(Math.random() * (d === 'v' ? SIZE - s.len + 1 : SIZE));
        const sh = { s: s.id, x, y, d };
        const cells = shipCells(sh).map(([cx, cy]) => cy * SIZE + cx);
        if (cells.some((c) => used.has(c))) continue;
        cells.forEach((c) => used.add(c));
        fleet.push(sh);
        placed = true;
      }
      if (!placed) ok = false;
    }
    if (ok) return fleet;
  }
  return null;
}

// Para mandar poco por la red, los disparos a un tablero viajan como un texto de 100
// letras (una por casilla): '.' sin disparo, 'w' agua, 'h' tocado.
export function packShots(list) {
  const a = new Array(SIZE * SIZE).fill('.');
  for (const s of list || []) a[s.y * SIZE + s.x] = s.r;
  return a.join('');
}
export function unpackShots(str) {
  if (Array.isArray(str)) return str;
  const out = [];
  for (let k = 0; k < (str || '').length; k++) if (str[k] !== '.') out.push({ x: k % SIZE, y: Math.floor(k / SIZE), r: str[k] });
  return out;
}

export class Naval {
  static secret = true;

  constructor(room) {
    this.room = room;
    this.settings = defaultSettings();
    this.bots = [];
    this.reset();
  }

  // ---------- bots ----------

  byBot(id) {
    return isBot(id) || (this.auto || []).includes(id);
  }
  online(id) {
    return this.byBot(id) || this.room.isConnected(id);
  }
  seated() {
    return [...this.room.connectedIds(), ...this.bots.map((b) => b.id)];
  }
  setBots(pid, action, id) {
    if (pid !== this.room.hostId || !['setup', 'final'].includes(this.phase)) return;
    if (action === 'addBot' && this.seated().length < MAX_SEATS) this.bots = addBot(this.bots);
    if (action === 'removeBot') this.bots = this.bots.filter((b) => b.id !== id);
  }

  // Dónde dispara un bot: si tiene un barco tocado sin hundir, busca alrededor (y sigue
  // la línea si ya lleva dos); si no, dispara al azar en patrón de ajedrez.
  botAim(id) {
    const target = this.rival(id);
    const shots = this.shots[target];
    const shot = new Set(shots.map((s) => s.y * SIZE + s.x));
    const sunkCells = new Set(this.sunk[target].flatMap((sh) => shipCells(sh).map(([x, y]) => y * SIZE + x)));
    const open = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && !shot.has(y * SIZE + x);
    const hits = shots.filter((s) => s.r === 'h' && !sunkCells.has(s.y * SIZE + s.x));
    const isHit = (x, y) => hits.some((h) => h.x === x && h.y === y);
    const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
    const easy = this.settings.botLevel === 'easy';
    // En fácil, casi siempre se le olvida rematar el barco que tocó.
    if (hits.length && !(easy && Math.random() < 0.8)) {
      // Dos tocados en línea: sigue por los extremos.
      const line = [];
      for (const h of hits) {
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          if (!isHit(h.x + dx, h.y + dy)) continue;
          let [ax, ay] = [h.x, h.y];
          while (isHit(ax - dx, ay - dy)) [ax, ay] = [ax - dx, ay - dy];
          let [bx, by] = [h.x, h.y];
          while (isHit(bx + dx, by + dy)) [bx, by] = [bx + dx, by + dy];
          if (open(ax - dx, ay - dy)) line.push([ax - dx, ay - dy]);
          if (open(bx + dx, by + dy)) line.push([bx + dx, by + dy]);
        }
      }
      if (line.length) return pickOne(line);
      const near = [];
      for (const h of hits) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (open(h.x + dx, h.y + dy)) near.push([h.x + dx, h.y + dy]);
      if (near.length) return pickOne(near);
    }
    const free = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (open(x, y)) free.push([x, y]);
    const even = free.filter(([x, y]) => (x + y) % 2 === 0);
    return pickOne(even.length && !easy ? even : free);
  }

  reset() {
    this.clearTimer();
    this.phase = 'setup';
    this.round = 0;
    this.roster = [];
    this.fleets = {};
    this.ready = [];
    this.shots = {}; // shots[objetivo] = [{ x, y, r: 'w' | 'h' }]
    this.sunk = {}; // sunk[objetivo] = [barco completo, ya público]
    this.turn = 0;
    this.event = null;
    this.result = null;
    this.endsAt = null;
    this.wins = {};
  }

  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  later(ms, fn) {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      fn();
      this.room.broadcast();
    }, ms);
  }

  get current() {
    return this.roster[this.turn];
  }
  rival(pid) {
    return this.roster.find((id) => id !== pid);
  }

  // ---------- acciones del anfitrión ----------

  updateSettings(pid, input) {
    if (pid !== this.room.hostId || this.phase !== 'setup') return;
    this.settings = sanitizeSettings(input || {}, this.settings);
  }

  start(pid) {
    if (pid !== this.room.hostId || !['setup', 'final'].includes(this.phase)) return;
    if (this.seated().length < 2) return;
    this.wins = this.phase === 'final' ? this.wins : {};
    this.newRound();
  }

  newRound() {
    this.clearTimer();
    this.round += 1;
    // Duelo: juegan los primeros 2 conectados (por orden de llegada); los demás miran.
    this.roster = this.seated().slice(0, MAX_SEATS);
    this.names = seatNames(this);
    this.auto = [];
    this.offSince = {};
    this.fleets = {};
    this.ready = [];
    this.shots = {};
    this.sunk = {};
    for (const id of this.roster) {
      this.shots[id] = [];
      this.sunk[id] = [];
      if (!(id in this.wins)) this.wins[id] = 0;
    }
    // Empieza quien perdió la batalla anterior (la primera vez, el primero que llegó).
    this.turn = Math.max(0, this.roster.indexOf(this.nextFirst));
    this.result = null;
    this.phase = 'placing';
    // Los bots acomodan al instante.
    for (const id of this.roster) {
      if (!isBot(id)) continue;
      this.fleets[id] = randomFleet();
      this.ready.push(id);
    }
    this.event = { t: 'place' };
    this.endsAt = this.room.now() + PLACE_MS;
    this.later(PLACE_MS, () => this.autoPlaceAll());
  }

  act(pid, action, payload) {
    if (action === 'addBot' || action === 'removeBot') return this.setBots(pid, action, payload?.id);
    if (action === 'place') return this.place(pid, payload);
    if (action === 'unready') return this.unready(pid);
    if (action === 'fire') return this.fire(pid, payload?.x, payload?.y);
    if (action === 'again') return this.start(pid);
  }

  place(pid, fleet) {
    if (this.phase !== 'placing' || !this.roster.includes(pid)) return;
    const clean = Array.isArray(fleet) ? fleet.map((s) => ({ s: s?.s, x: s?.x, y: s?.y, d: s?.d })) : null;
    if (!validFleet(clean)) return;
    this.fleets[pid] = clean;
    if (!this.ready.includes(pid)) this.ready.push(pid);
    this.event = { t: 'ready', by: pid };
    if (this.roster.every((id) => this.ready.includes(id))) this.beginBattle();
  }

  unready(pid) {
    if (this.phase !== 'placing') return;
    this.ready = this.ready.filter((id) => id !== pid);
  }

  autoPlaceAll() {
    if (this.phase !== 'placing') return;
    for (const id of this.roster) {
      if (!this.ready.includes(id)) {
        this.fleets[id] = this.fleets[id] && validFleet(this.fleets[id]) ? this.fleets[id] : randomFleet();
        this.ready.push(id);
      }
    }
    this.beginBattle();
  }

  beginBattle() {
    this.clearTimer();
    this.phase = 'playing';
    this.event = { t: 'battle', first: this.current };
    this.watchTurn();
  }

  fire(pid, x, y) {
    if (this.phase !== 'playing' || pid !== this.current) return;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const target = this.rival(pid);
    const list = this.shots[target];
    if (list.some((s) => s.x === x && s.y === y)) return; // ya se disparó ahí
    const ship = this.fleets[target].find((sh) => shipCells(sh).some(([cx, cy]) => cx === x && cy === y));
    list.push({ x, y, r: ship ? 'h' : 'w' });
    let sunkShip = null;
    if (ship) {
      const down = shipCells(ship).every(([cx, cy]) => list.some((s) => s.x === cx && s.y === cy));
      if (down) {
        sunkShip = ship;
        this.sunk[target].push(ship);
      }
    }
    this.event = { t: 'fire', by: pid, target, x, y, r: ship ? (sunkShip ? 's' : 'h') : 'w', ship: sunkShip ? sunkShip.s : null, n: list.length };
    if (sunkShip) {
      botSay(this, target, 'sunk', 0.6);
      botSay(this, pid, 'sink', 0.5);
    }
    if (this.sunk[target].length === SHIPS.length) return this.endRound(pid);
    // Con tiro extra, quien acierta vuelve a disparar.
    if (!(ship && this.settings.extraShot)) this.turn = (this.turn + 1) % this.roster.length;
    this.watchTurn();
  }

  endRound(winner) {
    this.clearTimer();
    this.endsAt = null;
    this.wins[winner] = (this.wins[winner] || 0) + 1;
    this.nextFirst = this.rival(winner);
    botSay(this, winner, 'win', 0.9);
    botSay(this, this.rival(winner), 'lose', 0.9);
    this.result = { winner, fleets: this.fleets };
    this.event = { ...this.event, win: winner };
    this.phase = 'final';
  }

  // Reloj del turno: quien no dispara a tiempo dispara al azar. Si se desconectó,
  // se dispara por él antes (AUTO_MS); si sigue conectado, tiene TURN_MS.
  watchTurn() {
    this.clearTimer();
    this.endsAt = null;
    this.watching = null;
    if (this.phase !== 'playing') return;
    const id = this.current;
    if (this.byBot(id)) {
      this.watching = { id, on: true };
      return this.later(thinkMs(900, 1600), () => {
        if (this.phase !== 'playing' || this.current !== id) return;
        const [x, y] = this.botAim(id);
        this.fire(id, x, y);
      });
    }
    const on = this.room.isConnected(id);
    const ms = on ? TURN_MS : AUTO_MS;
    this.watching = { id, on };
    this.endsAt = this.room.now() + ms;
    this.later(ms, () => {
      if (this.phase !== 'playing' || this.current !== id) return;
      const target = this.rival(id);
      const free = [];
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!this.shots[target].some((s) => s.x === x && s.y === y)) free.push([x, y]);
      const [x, y] = free[Math.floor(Math.random() * free.length)];
      this.fire(id, x, y);
      if (this.event?.t === 'fire') this.event = { ...this.event, auto: true, off: !on };
    });
  }

  onPresence() {
    if (this.phase !== 'playing') return false;
    if (checkTakeover(this)) {
      this.watchTurn();
      return true;
    }
    const id = this.current;
    if (this.timer && this.watching?.id === id && this.watching.on === this.online(id)) return false;
    this.watchTurn();
    return true;
  }

  resume() {
    if (this.phase === 'placing') {
      const left = Math.max(1000, (this.endsAt || 0) - this.room.now());
      this.later(left, () => this.autoPlaceAll());
    } else this.watchTurn();
  }

  backToSetup(pid) {
    if (pid !== this.room.hostId || this.phase !== 'final') return;
    const { settings, nextFirst, bots } = this;
    this.reset();
    Object.assign(this, { settings, nextFirst, bots, auto: [], names: {} });
  }

  // ---------- guardado ----------

  serialize() {
    const { phase, settings, round, roster, fleets, ready, shots, sunk, turn, event, result, endsAt, wins } = this;
    return { phase, settings, round, roster, fleets, ready, shots, sunk, turn, event, result, endsAt, wins, nextFirst: this.nextFirst || null, bots: this.bots, auto: this.auto || [], names: this.names || {}, talk: this.talk || null };
  }

  hydrate(data) {
    if (!data) return this;
    Object.assign(this, data);
    this.settings = { ...defaultSettings(), ...(data.settings || {}) };
    for (const k of ['fleets', 'shots', 'sunk', 'wins']) this[k] = this[k] || {};
    for (const id of this.roster || []) {
      this.shots[id] = this.shots[id] || [];
      this.sunk[id] = this.sunk[id] || [];
    }
    this.ready = this.ready || [];
    this.bots = this.bots || [];
    this.auto = this.auto || [];
    this.names = this.names || {};
    return this;
  }

  publicState() {
    return {
      phase: this.phase,
      settings: this.settings,
      round: this.round,
      roster: this.roster,
      ready: this.ready,
      shots: Object.fromEntries(Object.entries(this.shots).map(([id, list]) => [id, packShots(list)])),
      sunk: this.sunk,
      turn: this.turn,
      current: this.phase === 'playing' ? this.current || null : null,
      event: this.event,
      endsAt: this.endsAt || null,
      wins: this.wins,
      result: this.result, // al final se revelan las flotas
      bots: this.bots,
      auto: this.auto || [],
      names: this.names || {},
      talk: this.talk || null,
    };
  }

  privateFor(pid) {
    return { fleet: this.fleets[pid] || null };
  }

  // Pantalla de un jugador: parte pública + su propia flota.
  static clientView(pub, mine, me) {
    if (!pub) return null;
    const roster = pub.roster || [];
    const inRoster = roster.includes(me);
    const shots = {};
    for (const [id, v] of Object.entries(pub.shots || {})) shots[id] = unpackShots(v);
    const sunk = pub.sunk || {};
    for (const id of roster) {
      shots[id] = shots[id] || [];
      sunk[id] = sunk[id] || [];
    }
    return {
      ...pub,
      shots,
      sunk,
      ready: pub.ready || [],
      wins: pub.wins || {},
      myFleet: mine?.fleet || null,
      inRoster,
      rival: inRoster ? roster.find((id) => id !== me) : null,
      myTurn: pub.phase === 'playing' && pub.current === me,
    };
  }
}
