// Lógica de "Ocho Loco": juego de cartas de descarte (familia del Ocho Loco tradicional).
//
// Lo ejecuta el navegador del anfitrión. A diferencia de Basta, aquí hay información
// secreta (las manos), así que el estado se guarda en tres partes:
//   - publicState(): lo que todos pueden ver (carta de arriba, cuántas cartas tiene cada quien…)
//   - privateFor(pid): la mano de cada jugador, que sólo lee esa persona
//   - serialize(): todo (mazo y manos), en una bóveda que sólo lee el anfitrión
// Ocho.clientView() arma la pantalla de un jugador con la parte pública + su mano.

import { isBot, addBot, thinkMs, botSay, checkTakeover, seatNames, BOT_LEVELS } from './bots.js?v=89ccc59';

export const COLORS = ['r', 'y', 'g', 'b'];
export const COLOR_NAMES = { r: 'rojo', y: 'amarillo', g: 'verde', b: 'azul' };
// Valores: 0-9, S = salta, R = reversa, D = +2, W = comodín, F = +4
const ACTIONS = ['S', 'R', 'D'];
const HAND_SIZE = 7;
const AUTO_PASS_MS = 12000; // si al que le toca se desconecta, se le salta tras este tiempo
export const TURN_MS = 40000; // tiempo para jugar estando conectado; luego roba y pasa solo
export const MAX_SEATS = 4;

export function defaultSettings() {
  return {
    stacking: true, // acumular +2 y +4
    callLast: true, // hay que gritar ¡Última! al quedar con una carta
    drawUntil: false, // como el juego original: se roba una sola carta
    target: 0, // una sola mano: gana el primero que se queda sin cartas
    botLevel: 'normal', // qué tan bien juegan los bots
  };
}

export function sanitizeSettings(input, current) {
  const s = { ...current };
  for (const k of ['stacking', 'callLast']) if (typeof input[k] === 'boolean') s[k] = input[k];
  if (BOT_LEVELS.includes(input.botLevel)) s.botLevel = input.botLevel;
  s.drawUntil = false; // ya no es opción: siempre de una en una
  s.target = 0; // ya no hay puntos
  return s;
}

export const isWild = (c) => c.v === 'W' || c.v === 'F';
export const cardPoints = (c) => (isWild(c) ? 50 : ACTIONS.includes(c.v) ? 20 : Number(c.v));

function buildDeck() {
  const cards = [];
  let i = 0;
  for (const c of COLORS) {
    cards.push({ i: i++, c, v: '0' });
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ...ACTIONS]) {
      cards.push({ i: i++, c, v });
      cards.push({ i: i++, c, v });
    }
  }
  for (let k = 0; k < 4; k++) {
    cards.push({ i: i++, c: null, v: 'W' });
    cards.push({ i: i++, c: null, v: 'F' });
  }
  return cards; // 108 cartas
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ¿Se puede tirar esta carta? (lo usan el anfitrión y la pantalla de cada jugador)
export function canPlay(card, st, hand) {
  if (!card || !st.top) return false;
  if (st.drawnId != null && card.i !== st.drawnId) return false;
  if (st.pending > 0) {
    if (!st.settings.stacking) return false;
    if (st.pendingType === 'D') return card.v === 'D' || card.v === 'F';
    return card.v === 'F';
  }
  if (card.v === 'W') return true;
  if (card.v === 'F') return true; // como el original: se puede tirar siempre, pero te pueden desafiar
  return card.c === st.color || card.v === st.top.v;
}

export class Ocho {
  static secret = true;

  constructor(room) {
    this.room = room;
    this.settings = defaultSettings();
    this.bots = [];
    this.reset();
  }

  // ---------- bots ----------

  // Juega un bot: los bots, y quien se fue de la partida (un bot toma su lugar).
  byBot(id) {
    return isBot(id) || (this.auto || []).includes(id);
  }
  online(id) {
    return this.byBot(id) || this.room.isConnected(id);
  }
  // Quiénes se sientan: primero las personas conectadas (por orden de llegada), luego los bots.
  seated() {
    return [...this.room.connectedIds(), ...this.bots.map((b) => b.id)];
  }
  setBots(pid, action, id) {
    if (pid !== this.room.hostId || this.phase !== 'setup') return;
    if (action === 'addBot' && this.seated().length < MAX_SEATS) this.bots = addBot(this.bots);
    if (action === 'removeBot') this.bots = this.bots.filter((b) => b.id !== id);
  }

  // Turno de un bot: tira la mejor carta que tenga; si no puede, roba (y pasa si no le sirve).
  botTurn(id) {
    if (this.phase !== 'playing' || this.current !== id) return;
    const hand = this.hands[id];
    const st = this.stateForRules();
    const easy = this.settings.botLevel === 'easy';
    // +4 suelto: a veces lo desafía (no sabe si fue legal, como una persona).
    if (this.f4 && !easy && !(st.settings.stacking && hand.some((c) => c.v === 'F')) && Math.random() < 0.3) return this.challenge(id);
    const playable = hand.filter((c) => canPlay(c, st, hand));
    if (!playable.length) {
      if (this.drawnId != null) return this.pass(id);
      return this.draw(id); // si la que roba le sirve, draw() le vuelve a dar turno
    }
    const nextId = this.roster[this.nextIndex()];
    const danger = (this.hands[nextId]?.length || 9) <= 2; // el siguiente está por ganar
    const score = (c) => {
      if (c.v === 'F') return danger ? 6 : 0;
      if (c.v === 'W') return danger ? 1 : 1;
      if (ACTIONS.includes(c.v)) return danger ? 5 : 2 + (c.c === this.color ? 1 : 0);
      return 3 + (c.c === this.color ? 1 : 0) + Number(c.v) / 20;
    };
    // En fácil tira cualquiera que sirva; en normal, la mejor.
    const card = easy ? playable[Math.floor(Math.random() * playable.length)] : playable.sort((a, b) => score(b) - score(a))[0];
    let color = null;
    if (isWild(card)) {
      const count = { r: 0, y: 0, g: 0, b: 0 };
      for (const c of hand) if (c !== card && c.c) count[c.c]++;
      color = COLORS.slice().sort((a, b) => count[b] - count[a] || Math.random() - 0.5)[0];
    }
    // Con dos cartas grita ¡Última! antes de tirar… casi siempre.
    if (hand.length === 2 && this.settings.callLast && Math.random() < (easy ? 0.6 : 0.85)) this.callLast(id);
    if (card.v === 'D' || card.v === 'F') botSay(this, id, 'attack', 0.5);
    this.play(id, card.i, color);
  }

  // Si una persona se queda con una carta sin gritar, algún bot la cacha tras unos segundos.
  botCatch(target) {
    clearTimeout(this.catchTimer);
    const bot = this.roster.find((id) => isBot(id) && id !== target);
    if (!bot || this.byBot(target)) return;
    this.catchTimer = setTimeout(() => {
      if (this.phase !== 'playing' || this.exposed !== target) return;
      this.catchPlayer(bot, target);
      botSay(this, bot, 'caught', 0.8);
      this.room.broadcast();
    }, thinkMs(2500, 5000));
  }

  reset() {
    this.clearTimer();
    clearTimeout(this.catchTimer);
    this.phase = 'setup';
    this.hand = 0;
    this.roster = [];
    this.hands = {};
    this.deck = [];
    this.discard = [];
    this.color = null;
    this.dir = 1;
    this.turn = 0;
    this.pending = 0;
    this.pendingType = null;
    this.drawnId = null;
    this.declared = [];
    this.exposed = null;
    this.event = null;
    this.totals = {};
    this.result = null;
    this.ready = [];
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

  // ---------- utilidades ----------

  get current() {
    return this.roster[this.turn];
  }
  get top() {
    return this.discard[this.discard.length - 1] || null;
  }
  nextIndex(steps = 1) {
    const n = this.roster.length;
    return (((this.turn + this.dir * steps) % n) + n) % n;
  }
  advance(steps = 1) {
    this.turn = this.nextIndex(steps);
    this.drawnId = null;
    this.watchTurn();
  }
  stateForRules() {
    return { top: this.top, color: this.color, pending: this.pending, pendingType: this.pendingType, drawnId: this.drawnId, settings: this.settings };
  }

  drawOne() {
    if (!this.deck.length) {
      // Se revuelve el descarte (menos la de arriba) para volver a hacer mazo.
      const top = this.discard.pop();
      this.deck = shuffle(this.discard);
      this.discard = top ? [top] : [];
    }
    return this.deck.pop() || null;
  }
  give(pid, n) {
    const got = [];
    for (let k = 0; k < n; k++) {
      const c = this.drawOne();
      if (!c) break;
      this.hands[pid].push(c);
      got.push(c);
    }
    if (this.hands[pid].length > 1) this.declared = this.declared.filter((x) => x !== pid);
    return got;
  }

  // ---------- acciones del anfitrión ----------

  updateSettings(pid, input) {
    if (pid !== this.room.hostId || this.phase !== 'setup') return;
    this.settings = sanitizeSettings(input || {}, this.settings);
  }

  start(pid) {
    if (pid !== this.room.hostId || this.phase !== 'setup') return;
    if (this.seated().length < 2) return;
    this.totals = {};
    this.hand = 0;
    this.dealer = -1;
    this.newHand();
  }

  newHand() {
    this.clearTimer();
    this.f4 = null;
    this.hand += 1;
    // Mesa de 4: juegan los primeros 4 conectados (por orden de llegada); los demás miran.
    this.roster = this.seated().slice(0, MAX_SEATS);
    this.names = seatNames(this);
    this.auto = [];
    this.offSince = {};
    for (const id of this.roster) if (!(id in this.totals)) this.totals[id] = 0;
    this.deck = shuffle(buildDeck());
    this.discard = [];
    this.hands = {};
    for (const id of this.roster) this.hands[id] = [];
    for (let k = 0; k < HAND_SIZE; k++) for (const id of this.roster) this.hands[id].push(this.deck.pop());
    // La primera carta no puede ser +4 ni comodín (se regresa y se voltea otra).
    let first = this.deck.pop();
    while (isWild(first)) {
      this.deck.unshift(first);
      first = this.deck.pop();
    }
    this.discard.push(first);
    this.color = first.c;
    this.dir = 1;
    this.pending = 0;
    this.pendingType = null;
    this.drawnId = null;
    this.declared = [];
    this.exposed = null;
    this.result = null;
    this.ready = [];
    this.dealer = ((this.dealer ?? -1) + 1) % this.roster.length;
    this.turn = this.dealer;
    this.phase = 'playing';
    // Efecto de la primera carta sobre quien empieza.
    if (first.v === 'R') {
      this.dir = -1;
      if (this.roster.length === 2) this.turn = this.nextIndex();
    } else if (first.v === 'S') {
      this.turn = this.nextIndex();
    } else if (first.v === 'D') {
      this.give(this.current, 2);
      this.turn = this.nextIndex();
    }
    this.event = { t: 'deal', first: first.v };
    this.watchTurn();
  }

  act(pid, action, payload) {
    if (action === 'addBot' || action === 'removeBot') return this.setBots(pid, action, payload?.id);
    if (action === 'nextHand') return this.nextHand(pid);
    if (this.phase !== 'playing') return;
    if (action === 'last') return this.callLast(pid);
    if (action === 'catch') return this.catchPlayer(pid, payload?.target);
    if (pid !== this.current) return;
    if (action === 'play') return this.play(pid, payload?.id, payload?.color);
    if (action === 'draw') return this.draw(pid);
    if (action === 'pass') return this.pass(pid);
    if (action === 'challenge') return this.challenge(pid);
  }

  play(pid, id, chosen) {
    const hand = this.hands[pid];
    const card = hand.find((c) => c.i === id);
    if (!card || !canPlay(card, this.stateForRules(), hand)) return;
    if (isWild(card) && !COLORS.includes(chosen)) return;

    // Si alguien quedó expuesto sin gritar, ya no se le puede cachar.
    if (this.exposed && this.exposed !== pid) this.exposed = null;

    // +4: se guarda si tenía del color que se pedía (para el desafío).
    const guilty = card.v === 'F' && hand.some((h) => h !== card && h.c === this.color);
    const stacked = this.pending > 0;
    this.f4 = null;

    hand.splice(hand.indexOf(card), 1);
    this.discard.push(card);
    this.color = isWild(card) ? chosen : card.c;
    this.drawnId = null;
    this.event = { t: 'play', by: pid, card, color: this.color };

    if (hand.length === 1 && this.settings.callLast && !this.declared.includes(pid)) {
      this.exposed = pid;
      this.botCatch(pid);
    }
    if (hand.length !== 1) this.declared = this.declared.filter((x) => x !== pid);

    if (hand.length === 0) {
      // El +2/+4 final igual lo paga el siguiente (cuenta para los puntos).
      if (card.v === 'D' || card.v === 'F') {
        const amount = this.pending + (card.v === 'D' ? 2 : 4);
        this.pending = 0;
        this.give(this.roster[this.nextIndex()], amount);
      }
      return this.endHand(pid);
    }

    if (card.v === 'S') return this.advance(2);
    if (card.v === 'R') {
      this.dir *= -1;
      return this.advance(this.roster.length === 2 ? 2 : 1);
    }
    if (card.v === 'D' || card.v === 'F') {
      this.pending += card.v === 'D' ? 2 : 4;
      this.pendingType = card.v;
      // Un +4 suelto se puede desafiar: el siguiente decide si roba o desafía.
      if (card.v === 'F' && !stacked) {
        this.f4 = { by: pid, guilty };
        return this.advance(1);
      }
      if (!this.settings.stacking) {
        // Sin acumular: el siguiente roba y pierde el turno de inmediato.
        const victim = this.roster[this.nextIndex()];
        this.give(victim, this.pending);
        this.event = { ...this.event, victim, drew: this.pending };
        this.pending = 0;
        this.pendingType = null;
        return this.advance(2);
      }
      return this.advance(1);
    }
    this.advance(1);
  }

  draw(pid) {
    if (this.exposed && this.exposed !== pid) this.exposed = null;
    this.f4 = null;
    if (this.pending > 0) {
      const n = this.pending;
      this.give(pid, n);
      this.pending = 0;
      this.pendingType = null;
      this.event = { t: 'take', by: pid, n };
      if (n >= 4) botSay(this, pid, 'ouch', 0.7);
      return this.advance(1);
    }
    if (this.drawnId != null) return; // ya robó: ahora tira esa carta o pasa
    const st = this.stateForRules();
    let got = [];
    if (this.settings.drawUntil) {
      for (let k = 0; k < 60; k++) {
        const [c] = this.give(pid, 1);
        if (!c) break;
        got.push(c);
        if (canPlay(c, { ...st, drawnId: null }, this.hands[pid])) break;
      }
    } else {
      got = this.give(pid, 1);
    }
    const last = got[got.length - 1];
    this.event = { t: 'draw', by: pid, n: got.length };
    if (last && canPlay(last, { ...st, drawnId: null }, this.hands[pid])) {
      this.drawnId = last.i; // puede tirarla o pasar
      this.watchTurn();
    } else {
      this.advance(1);
    }
  }

  // Desafiar un +4: si quien lo tiró tenía del color, roba 4 él y tú sigues jugando;
  // si no tenía, robas 6 y pierdes el turno.
  challenge(pid) {
    const f = this.f4;
    if (!f || this.pendingType !== 'F' || this.pending !== 4) return;
    if (this.exposed && this.exposed !== pid) this.exposed = null;
    this.f4 = null;
    this.pending = 0;
    this.pendingType = null;
    if (f.guilty) {
      this.give(f.by, 4);
      this.declared = this.declared.filter((x) => x !== f.by);
      this.event = { t: 'challenge', by: pid, target: f.by, won: true };
      this.watchTurn();
    } else {
      this.give(pid, 6);
      this.event = { t: 'challenge', by: pid, target: f.by, won: false };
      this.advance(1);
    }
  }

  pass(pid) {
    if (this.drawnId == null) return;
    this.event = { t: 'pass', by: pid };
    this.advance(1);
  }

  callLast(pid) {
    if (!this.roster.includes(pid)) return;
    const n = this.hands[pid]?.length || 0;
    // Se puede gritar con 2 cartas en tu turno (antes de tirar) o con 1 carta.
    if (n === 1 || (n === 2 && pid === this.current)) {
      if (!this.declared.includes(pid)) this.declared.push(pid);
      if (this.exposed === pid) this.exposed = null;
      this.event = { t: 'last', by: pid };
    }
  }

  catchPlayer(pid, target) {
    if (!this.roster.includes(pid) || pid === target || this.exposed !== target) return;
    this.give(target, 2);
    this.exposed = null;
    this.event = { t: 'caught', by: pid, target };
  }

  endHand(winner) {
    this.clearTimer();
    const left = {};
    let points = 0;
    for (const id of this.roster) {
      if (id === winner) continue;
      left[id] = this.hands[id].slice();
      points += this.hands[id].reduce((s, c) => s + cardPoints(c), 0);
    }
    this.totals[winner] = (this.totals[winner] || 0) + points;
    this.result = { winner, points, left };
    this.event = { t: 'win', by: winner };
    botSay(this, winner, 'win', 0.9);
    const done = !this.settings.target || this.totals[winner] >= this.settings.target;
    this.phase = done ? 'final' : 'handEnd';
  }

  nextHand(pid) {
    if (this.phase !== 'handEnd' || pid !== this.room.hostId) return;
    this.newHand();
  }

  backToSetup(pid) {
    if (pid !== this.room.hostId || !['final', 'handEnd'].includes(this.phase)) return;
    const { settings, bots } = this;
    this.reset();
    Object.assign(this, { settings, bots, auto: [], names: {} });
  }

  // Reloj del turno: quien no juega a tiempo roba lo que deba y pasa solo. Si se
  // desconectó, se le salta antes (AUTO_PASS_MS); si sigue conectado, tiene TURN_MS.
  watchTurn() {
    this.clearTimer();
    this.turnEndsAt = null;
    this.watching = null;
    if (this.phase !== 'playing') return;
    const id = this.current;
    if (this.byBot(id)) {
      this.watching = { id, on: true };
      return this.later(thinkMs(), () => this.botTurn(id));
    }
    const on = this.room.isConnected(id);
    const ms = on ? TURN_MS : AUTO_PASS_MS;
    this.watching = { id, on };
    this.turnEndsAt = this.room.now() + ms;
    this.later(ms, () => {
      if (this.phase !== 'playing' || this.current !== id) return;
      const before = this.hands[id]?.length || 0;
      if (this.drawnId != null) this.pass(id);
      else {
        this.draw(id);
        if (this.current === id && this.drawnId != null) this.pass(id);
      }
      this.event = { t: 'timeout', by: id, n: (this.hands[id]?.length || 0) - before, off: !on };
    });
  }
  // Si el del turno se desconecta (o vuelve), el reloj se ajusta.
  onPresence() {
    if (this.phase !== 'playing') return false;
    const took = checkTakeover(this);
    const id = this.current;
    if (took) {
      this.watchTurn();
      return true;
    }
    if (this.timer && this.watching?.id === id && this.watching.on === this.online(id)) return false;
    this.watchTurn();
    return true;
  }
  resume() {
    this.watchTurn();
  }

  // ---------- guardado ----------

  serialize() {
    const { phase, settings, hand, roster, hands, deck, discard, color, dir, turn, pending, pendingType, drawnId, declared, exposed, event, totals, result, ready, dealer, f4 } = this;
    return { phase, settings, hand, roster, hands, deck, discard, color, dir, turn, pending, pendingType, drawnId, declared, exposed, event, totals, result, ready, dealer, f4: f4 || null, bots: this.bots, auto: this.auto || [], names: this.names || {}, talk: this.talk || null };
  }

  hydrate(data) {
    if (!data) return this;
    Object.assign(this, data);
    this.settings = { ...defaultSettings(), ...(data.settings || {}) };
    this.settings.drawUntil = false;
    this.settings.target = 0;
    this.f4 = data.f4 || null;
    for (const k of ['roster', 'deck', 'discard', 'declared', 'ready', 'bots', 'auto']) this[k] = this[k] || [];
    this.names = this.names || {};
    for (const k of ['hands', 'totals']) this[k] = this[k] || {};
    for (const id of this.roster) this.hands[id] = this.hands[id] || [];
    return this;
  }

  publicState() {
    return {
      phase: this.phase,
      settings: this.settings,
      hand: this.hand,
      roster: this.roster,
      counts: Object.fromEntries(this.roster.map((id) => [id, this.hands[id]?.length || 0])),
      top: this.top,
      recent: this.discard.slice(-5),
      color: this.color,
      dir: this.dir,
      turn: this.turn,
      current: this.current || null,
      pending: this.pending,
      pendingType: this.pendingType,
      drawnId: this.drawnId,
      declared: this.declared,
      exposed: this.exposed,
      event: this.event,
      canChallenge: !!this.f4, // sólo si se puede desafiar (no dice si fue legal)
      deckCount: this.deck.length,
      turnEndsAt: this.turnEndsAt || null,
      totals: this.totals,
      result: this.result,
      bots: this.bots,
      auto: this.auto || [],
      names: this.names || {},
      talk: this.talk || null,
    };
  }

  privateFor(pid) {
    return { hand: this.hands[pid] || [] };
  }

  // Pantalla de un jugador: parte pública + su propia mano.
  static clientView(pub, mine, me) {
    if (!pub) return null;
    const hand = (mine?.hand || []).slice().sort((a, b) => {
      const ca = a.c ? COLORS.indexOf(a.c) : 9;
      const cb = b.c ? COLORS.indexOf(b.c) : 9;
      return ca - cb || String(a.v).localeCompare(String(b.v), 'es', { numeric: true });
    });
    const myTurn = pub.phase === 'playing' && pub.current === me;
    const rules = { top: pub.top, color: pub.color, pending: pub.pending, pendingType: pub.pendingType, drawnId: myTurn ? pub.drawnId : null, settings: pub.settings };
    return {
      ...pub,
      myHand: hand.map((c) => ({ ...c, ok: myTurn && canPlay(c, rules, hand) })),
      myTurn,
      inRoster: pub.roster.includes(me),
    };
  }
}
