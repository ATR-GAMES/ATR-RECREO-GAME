// Lógica del juego "Basta".
// La ejecuta el navegador del anfitrión (el que tiene la corona); los demás sólo
// usan view() para dibujar su pantalla a partir del estado guardado en Firebase.

export const DEFAULT_CATEGORIES = [
  'Nombre',
  'Apellido',
  'País o ciudad',
  'Animal',
  'Fruta o verdura',
  'Color',
  'Cosa',
];

export const ALPHABET = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'.split('');
const DEFAULT_EXCLUDED = ['K', 'Ñ', 'Q', 'W', 'X', 'Y'];

const SPIN_MS = 3400;
const LOCK_GRACE_MS = 900;

export function defaultSettings() {
  return {
    categories: DEFAULT_CATEGORIES.slice(),
    rounds: 5,
    timeLimit: 0, // 0 = sin límite: sólo termina cuando alguien grita ¡Basta!
    stopSeconds: 5, // cuenta regresiva después del ¡Basta!
    excluded: DEFAULT_EXCLUDED.slice(),
  };
}

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-̂̄-ͯ]/g, '') // quita acentos pero conserva la tilde de la ñ (U+0303)
    .normalize('NFC')
    .replace(/[^a-zñ0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function startsWithLetter(text, letter) {
  const n = normalize(text);
  if (!n) return false;
  return n[0] === letter.toLowerCase();
}

export function sanitizeSettings(input, current) {
  const s = { ...current };
  if (Array.isArray(input.categories)) {
    const cats = input.categories
      .map((c) => String(c || '').trim().slice(0, 24))
      .filter(Boolean)
      .slice(0, 12);
    if (cats.length >= 2) s.categories = cats;
  }
  if ([3, 5, 7, 10].includes(Number(input.rounds))) s.rounds = Number(input.rounds);
  if ([0, 60, 90, 120, 180].includes(Number(input.timeLimit))) s.timeLimit = Number(input.timeLimit);
  if ([3, 5, 10].includes(Number(input.stopSeconds))) s.stopSeconds = Number(input.stopSeconds);
  if (Array.isArray(input.excluded)) {
    const ex = input.excluded.filter((l) => ALPHABET.includes(l));
    if (ALPHABET.length - ex.length >= 5) s.excluded = [...new Set(ex)];
  }
  return s;
}

export class Basta {
  constructor(room) {
    this.room = room;
    this.settings = defaultSettings();
    this.reset();
  }

  reset() {
    this.clearTimer();
    this.phase = 'setup';
    this.round = 0;
    this.letter = null;
    this.usedLetters = [];
    this.roster = [];
    this.answers = {};
    this.bastaBy = null;
    this.endsAt = null;
    this.votes = {};
    this.ready = new Set();
    this.roundResult = null;
    this.totals = {};
    this.history = [];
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

  // ---------- acciones ----------

  updateSettings(pid, input) {
    if (pid !== this.room.hostId || this.phase !== 'setup') return;
    this.settings = sanitizeSettings(input || {}, this.settings);
  }

  start(pid) {
    if (pid !== this.room.hostId || this.phase !== 'setup') return;
    this.totals = {};
    this.history = [];
    this.usedLetters = [];
    this.round = 0;
    this.nextRound();
  }

  pickLetter() {
    const pool = ALPHABET.filter((l) => !this.settings.excluded.includes(l) && !this.usedLetters.includes(l));
    const from = pool.length ? pool : ALPHABET.filter((l) => !this.settings.excluded.includes(l));
    return from[Math.floor(Math.random() * from.length)];
  }

  nextRound() {
    this.round += 1;
    this.letter = this.pickLetter();
    this.usedLetters.push(this.letter);
    this.roster = this.room.connectedIds();
    for (const id of this.roster) if (!(id in this.totals)) this.totals[id] = 0;
    this.answers = {};
    for (const id of this.roster) this.answers[id] = this.settings.categories.map(() => '');
    this.bastaBy = null;
    this.votes = {};
    this.ready = new Set();
    this.roundResult = null;
    this.room.onNewRound?.();
    this.phase = 'spin';
    this.endsAt = this.room.now() + SPIN_MS;
    this.later(SPIN_MS, () => this.beginWriting());
  }

  beginWriting() {
    this.phase = 'writing';
    if (this.settings.timeLimit) {
      this.endsAt = this.room.now() + this.settings.timeLimit * 1000;
      this.later(this.settings.timeLimit * 1000, () => this.beginStopping(null));
    } else {
      this.endsAt = null;
    }
  }

  draft(pid, answers, round = this.round) {
    if (round !== this.round || !this.roster.includes(pid)) return;
    if (!['writing', 'stopping', 'locking'].includes(this.phase)) return;
    if (!Array.isArray(answers)) return;
    this.answers[pid] = this.settings.categories.map((_, i) => String(answers[i] || '').slice(0, 40));
  }

  shout(pid, answers) {
    if (this.phase !== 'writing' || !this.roster.includes(pid)) return;
    this.draft(pid, answers);
    const filled = this.answers[pid].every((a) => a.trim().length > 0);
    if (!filled) return;
    this.beginStopping(pid);
  }

  beginStopping(pid) {
    this.bastaBy = pid;
    this.phase = 'stopping';
    const ms = this.settings.stopSeconds * 1000;
    this.endsAt = this.room.now() + ms;
    this.later(ms, () => this.lockNow());
  }

  lockNow() {
    this.phase = 'locking';
    this.endsAt = null;
    this.later(LOCK_GRACE_MS, () => this.beginReview());
  }

  beginReview() {
    this.phase = 'review';
    this.endsAt = null;
    this.votes = {};
    this.ready = new Set();
  }

  vote(pid, cat, target) {
    if (this.phase !== 'review') return;
    if (!this.roster.includes(pid) || pid === target || !this.roster.includes(target)) return;
    const key = `${cat}|${target}`;
    const list = this.votes[key] || [];
    this.votes[key] = list.includes(pid) ? list.filter((v) => v !== pid) : [...list, pid];
    // Cambiar un voto des-marca el "listo" de quien votó
    this.ready.delete(pid);
  }

  markReady(pid) {
    if (this.phase !== 'review' || !this.roster.includes(pid)) return;
    if (this.ready.has(pid)) this.ready.delete(pid);
    else this.ready.add(pid);
    const waiting = this.roster.filter((id) => this.room.isConnected(id) && !this.ready.has(id));
    if (waiting.length === 0) this.score();
  }

  forceScore(pid) {
    if (pid !== this.room.hostId || this.phase !== 'review') return;
    this.score();
  }

  next(pid) {
    if (pid !== this.room.hostId || this.phase !== 'results') return;
    if (this.round >= this.settings.rounds) {
      this.phase = 'final';
    } else {
      this.nextRound();
    }
  }

  backToSetup(pid) {
    if (pid !== this.room.hostId) return;
    this.reset();
  }

  // ---------- calificación ----------

  // Estado de cada respuesta: 'empty' | 'letter' (no empieza con la letra) | 'voted' (rechazada) | 'ok'
  evaluate() {
    const cats = this.settings.categories;
    const voters = this.roster.filter((id) => this.room.isConnected(id));
    const cells = {};
    for (const pid of this.roster) {
      cells[pid] = cats.map((_, i) => {
        const text = (this.answers[pid] || [])[i] || '';
        const v = this.votes[`${i}|${pid}`] || [];
        const others = voters.filter((id) => id !== pid).length;
        let status = 'ok';
        if (!text.trim()) status = 'empty';
        else if (!startsWithLetter(text, this.letter)) status = 'letter';
        else if (others > 0 && v.length * 2 > others) status = 'voted';
        return { text, status, votes: v, norm: normalize(text), points: 0, dup: false };
      });
    }
    cats.forEach((_, i) => {
      const groups = {};
      for (const pid of this.roster) {
        const c = cells[pid][i];
        if (c.status === 'ok') groups[c.norm] = (groups[c.norm] || 0) + 1;
      }
      for (const pid of this.roster) {
        const c = cells[pid][i];
        if (c.status !== 'ok') continue;
        c.dup = groups[c.norm] > 1;
        c.points = c.dup ? 50 : 100;
      }
    });
    return cells;
  }

  score() {
    const cells = this.evaluate();
    const roundPoints = {};
    for (const pid of this.roster) {
      roundPoints[pid] = cells[pid].reduce((s, c) => s + c.points, 0);
      this.totals[pid] = (this.totals[pid] || 0) + roundPoints[pid];
    }
    this.roundResult = { cells, roundPoints };
    this.history.push({ round: this.round, letter: this.letter, roundPoints });
    this.phase = 'results';
    this.endsAt = null;
  }

  // ---------- guardar / restaurar (para pasar la corona sin perder la partida) ----------

  serialize() {
    const { phase, settings, round, letter, usedLetters, roster, answers, bastaBy, endsAt, votes, roundResult, totals, history } = this;
    return { phase, settings, round, letter, usedLetters, roster, answers, bastaBy, endsAt, votes, roundResult, totals, history, ready: [...this.ready] };
  }

  hydrate(data) {
    if (!data) return this;
    Object.assign(this, data);
    this.settings = { ...defaultSettings(), ...(data.settings || {}) };
    this.ready = new Set(data.ready || []);
    for (const k of ['usedLetters', 'roster', 'history']) this[k] = this[k] || [];
    for (const k of ['answers', 'votes', 'totals']) this[k] = this[k] || {};
    return this;
  }

  // Reprograma los relojes al tomar la corona a media partida.
  resume() {
    const left = Math.max(0, (this.endsAt || 0) - this.room.now());
    if (this.phase === 'spin') this.later(left, () => this.beginWriting());
    else if (this.phase === 'writing' && this.endsAt) this.later(left, () => this.beginStopping(null));
    else if (this.phase === 'stopping') this.later(left, () => this.lockNow());
    else if (this.phase === 'locking') this.later(LOCK_GRACE_MS, () => this.beginReview());
  }

  // ---------- vista para cada jugador ----------

  view(pid) {
    const base = {
      phase: this.phase,
      settings: this.settings,
      round: this.round,
      letter: this.phase === 'setup' ? null : this.letter,
      usedLetters: this.usedLetters,
      roster: this.roster,
      bastaBy: this.bastaBy,
      endsAt: this.endsAt,
      totals: this.totals,
      history: this.history,
      ready: [...this.ready],
      alphabet: ALPHABET,
    };
    if (['writing', 'stopping', 'locking', 'spin'].includes(this.phase)) {
      // Nadie ve las respuestas ajenas mientras se escribe: sólo cuántas lleva cada quien.
      base.progress = {};
      for (const id of this.roster) {
        base.progress[id] = (this.answers[id] || []).filter((a) => a.trim()).length;
      }
      base.mine = this.answers[pid] || null;
    }
    if (this.phase === 'review') {
      base.cells = this.evaluate();
    }
    if (this.phase === 'results' || this.phase === 'final') {
      base.cells = this.roundResult?.cells;
      base.roundPoints = this.roundResult?.roundPoints;
    }
    return base;
  }
}
