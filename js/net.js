// Conexión en tiempo real con Firebase (plan gratuito Spark).
//
// Cómo funciona sin servidor propio:
//  - Cada sala vive en /rooms/<CÓDIGO> dentro de Realtime Database.
//  - El navegador del anfitrión (meta/hostId) corre las reglas del juego:
//    lee las acciones que mandan los demás, actualiza el estado y lo guarda.
//  - Todos escuchan el estado guardado y dibujan su pantalla.
//  - Si el anfitrión se desconecta, el siguiente jugador conectado toma la corona
//    y la partida sigue desde donde iba.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js';
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  push,
  remove,
  query,
  orderByValue,
  endAt,
  limitToLast,
  onValue,
  onChildAdded,
  onDisconnect,
  runTransaction,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js';
import { firebaseConfig } from './firebase-config.js?v=89ccc59';
import { Basta } from './games/basta-engine.js?v=89ccc59';
import { Ocho } from './games/ocho-engine.js?v=89ccc59';
import { Naval } from './games/naval-engine.js?v=89ccc59';

const GAMES = { basta: Basta, ocho: Ocho, naval: Naval };
const AVATARS = ['gato', 'rana', 'hongo', 'fantasma', 'ajolote', 'robot', 'calaverita', 'pollito'];
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const HOST_GRACE_MS = 8000;
const MAX_PLAYERS = 16;
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

export function isConfigured() {
  const c = firebaseConfig || {};
  return !!(c.apiKey && c.databaseURL && !String(c.apiKey).includes('PEGA'));
}

const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Anónimo';

export function createNet({ onState, onConnection, onKicked, onUser }) {
  const app = initializeApp(firebaseConfig);
  const db = getDatabase(app);
  const auth = getAuth(app);

  let offset = 0;
  const now = () => Date.now() + offset;
  onValue(ref(db, '.info/serverTimeOffset'), (s) => (offset = s.val() || 0));

  let session = null;

  onValue(ref(db, '.info/connected'), (s) => {
    const ok = !!s.val();
    onConnection(ok);
    if (ok && session) markOnline();
  });

  const authReady = new Promise((resolve, reject) => {
    onAuthStateChanged(auth, (u) => u && resolve(u));
    signInAnonymously(auth).catch(reject);
  });
  authReady.then((u) => onUser?.(u.uid)).catch((e) => console.error('Firebase auth:', e?.code || e));

  // Tu identidad en la sala es el uid anónimo que da Firebase: las reglas de la base
  // de datos lo verifican, así nadie puede escribir haciéndose pasar por otro.
  const withUid = async (profile) => ({ ...profile, pid: (await authReady).uid });

  const R = (path = '') => ref(db, `rooms/${session.code}${path ? '/' + path : ''}`);

  // ------------------------------------------------------------------ salas

  async function create(profile) {
    profile = await withUid(profile);
    cleanupOldRooms();
    for (let tries = 0; tries < 10; tries++) {
      const code = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
      const res = await runTransaction(ref(db, `rooms/${code}/meta`), (cur) => (cur ? undefined : { createdAt: now(), hostId: profile.pid }));
      if (res.committed) {
        set(ref(db, `roomIndex/${code}`), now()).catch(() => {});
        return join(code, profile);
      }
    }
    return { ok: false, error: 'No se pudo crear la sala, intenta otra vez.' };
  }

  async function join(code, profile) {
    profile = await withUid(profile);
    code = String(code || '').toUpperCase().trim();
    const metaSnap = await get(ref(db, `rooms/${code}/meta`));
    if (!metaSnap.exists()) return { ok: false, error: 'No existe esa sala. Revisa el código.' };
    const playersSnap = await get(ref(db, `rooms/${code}/players`));
    const players = playersSnap.val() || {};
    if (Object.keys(players).length >= MAX_PLAYERS && !players[profile.pid]) return { ok: false, error: 'La sala está llena.' };

    if (session) detach();
    session = {
      code,
      profile: { ...profile },
      data: { meta: metaSnap.val(), players, chat: {}, game: null, mine: null },
      unsubs: [],
      host: null,
    };
    await update(ref(db, `rooms/${code}/players/${profile.pid}`), {
      name: cleanName(profile.name),
      avatar: AVATARS.includes(profile.avatar) ? profile.avatar : 'gato',
      joinedAt: players[profile.pid]?.joinedAt || now(),
    });
    await markOnline();
    attach();
    return { ok: true, code };
  }

  async function markOnline() {
    if (!session) return;
    const me = ref(db, `rooms/${session.code}/players/${session.profile.pid}`);
    await onDisconnect(me).update({ online: false, lastSeen: serverTimestamp() });
    await update(me, { online: true, lastSeen: serverTimestamp() });
  }

  function attach() {
    const s = session;
    const on = (r, key) =>
      s.unsubs.push(
        onValue(r, (snap) => {
          if (session !== s) return;
          s.data[key] = snap.val();
          if (key === 'meta' && !snap.exists()) {
            leave();
            onKicked?.('La sala ya no existe.');
            return;
          }
          if (key === 'players' && s.data.players && !s.data.players[s.profile.pid]) {
            // Alguien nos sacó (o se borró la sala): volvemos a entrar.
            update(R(`players/${s.profile.pid}`), { name: cleanName(s.profile.name), avatar: s.profile.avatar, joinedAt: now() }).then(markOnline);
          }
          checkHost();
          emit();
        }),
      );
    on(R('meta'), 'meta');
    on(R('players'), 'players');
    on(query(R('chat'), limitToLast(30)), 'chat');
    on(R('game'), 'game');
    on(R(`hands/${s.profile.pid}`), 'mine');
    const iv = setInterval(checkHost, 3000);
    s.unsubs.push(() => clearInterval(iv));
  }

  function detach() {
    if (!session) return;
    session.unsubs.forEach((u) => u());
    stopHost();
    onDisconnect(R(`players/${session.profile.pid}`)).cancel();
    session = null;
  }

  async function leave() {
    if (!session) return;
    const r = R(`players/${session.profile.pid}`);
    detach();
    await remove(r).catch(() => {});
  }

  async function cleanupOldRooms() {
    try {
      const old = await get(query(ref(db, 'roomIndex'), orderByValue(), endAt(now() - ROOM_TTL_MS)));
      old.forEach((r) => {
        remove(ref(db, `rooms/${r.key}`))
          .then(() => remove(r.ref))
          .catch(() => {});
      });
    } catch {}
  }

  // ------------------------------------------------------- estado → pantalla

  function playersList() {
    return Object.entries(session.data.players || {})
      .map(([id, p]) => ({ id, name: p.name || '¿?', avatar: p.avatar || 'gato', online: p.online === true, joinedAt: p.joinedAt || 0, lastSeen: p.lastSeen || 0 }))
      .sort((a, b) => a.joinedAt - b.joinedAt);
  }

  function roomStub() {
    return {
      get hostId() {
        return session?.data.meta?.hostId;
      },
      now,
      isConnected: (id) => !!session?.data.players?.[id]?.online,
      profile: (id) => {
        const p = session?.data.players?.[id];
        return p ? { name: p.name || '¿?', avatar: p.avatar || 'gato' } : null;
      },
      connectedIds: () => playersList().filter((p) => p.online).map((p) => p.id),
      broadcast() {},
    };
  }

  function emit() {
    if (!session) return;
    const d = session.data;
    let game = null;
    const gameId = d.game?.gameId || null;
    if (gameId && GAMES[gameId]) {
      const G = GAMES[gameId];
      const pub = d.game.state ? JSON.parse(d.game.state) : null;
      if (G.secret) {
        let mine = null;
        try {
          mine = d.mine ? JSON.parse(d.mine) : null;
        } catch {}
        game = G.clientView(pub, mine, session.profile.pid);
      } else {
        game = new G(roomStub()).hydrate(pub).view(session.profile.pid);
      }
    }
    // Los bots de la partida se muestran como jugadores más (siempre conectados).
    const bots = (game?.bots || []).map((b) => ({ id: b.id, name: b.name, avatar: b.avatar, online: true, bot: true, joinedAt: Number.MAX_SAFE_INTEGER, lastSeen: 0 }));
    // Quien se salió a media partida sigue en la mesa (con su nombre) mientras dure.
    const real = playersList();
    const ghosts = Object.entries(game?.names || {})
      .filter(([id]) => !real.some((p) => p.id === id))
      .map(([id, p]) => ({ id, name: p.name, avatar: p.avatar, online: false, left: true, joinedAt: Number.MAX_SAFE_INTEGER, lastSeen: 0 }));
    onState({
      code: session.code,
      me: session.profile.pid,
      hostId: d.meta?.hostId,
      players: [...real, ...bots, ...ghosts],
      gameId: game ? gameId : null,
      game,
      chat: Object.entries(d.chat || {})
        .map(([id, m]) => ({ id, ...m }))
        .sort((a, b) => (a.at || 0) - (b.at || 0)),
      now: now(),
    });
  }

  // ---------------------------------------------------------------- corona

  function checkHost() {
    if (!session) return;
    const d = session.data;
    const me = session.profile.pid;
    const hostId = d.meta?.hostId;
    const hp = hostId && d.players?.[hostId];
    const hostGone = !hp || (!hp.online && now() - (hp.lastSeen || 0) > HOST_GRACE_MS);
    if (hostGone) {
      const next = playersList().find((p) => p.online);
      if (next && next.id === me) {
        runTransaction(R('meta/hostId'), (cur) => (cur === hostId || !cur ? me : undefined));
      }
    }
    if (hostId === me && !session.host) startHost();
    if (hostId !== me && session.host) stopHost();
    session.host?.onPresence();
  }

  function startHost() {
    // Se registra ANTES de escuchar acciones: si escuchar dispara un cambio que vuelve a
    // llamar checkHost(), ya hay anfitrión y no se crea un segundo motor (dos letras).
    const runner = new HostRunner();
    session.host = runner;
    runner.init().then(() => {
      if (session?.host === runner && !runner.stopped) runner.listen();
    });
  }
  function stopHost() {
    session?.host?.stop();
    if (session) session.host = null;
  }

  class HostRunner {
    constructor() {
      this.s = session;
      this.unsubs = [];
      this.room = {
        ...roomStub(),
        get hostId() {
          return session?.data.meta?.hostId;
        },
        broadcast: () => this.persist(),
        onNewRound: () => remove(R('drafts')),
      };
      this.gameId = null;
      this.engine = null;
      this.sentHands = {};
    }

    // Carga la partida en curso. Los juegos con cartas ocultas guardan todo en la
    // bóveda (sólo la lee el anfitrión); los demás, en el estado público.
    async init() {
      const g = session.data.game;
      const id = g?.gameId;
      if (!id || !GAMES[id]) return;
      const G = GAMES[id];
      let data = null;
      try {
        if (G.secret) {
          const v = await get(R('vault'));
          data = v.exists() ? JSON.parse(v.val()) : null;
        } else {
          data = g.state ? JSON.parse(g.state) : null;
        }
      } catch {}
      if (this.stopped) return;
      this.gameId = id;
      this.engine = new G(this.room).hydrate(data);
      this.engine.resume();
    }

    listen() {
      this.unsubs.push(
        onChildAdded(R('actions'), (snap) => {
          const a = snap.val();
          remove(snap.ref);
          if (session !== this.s || !a) return;
          let payload;
          try {
            payload = a.payload == null ? undefined : JSON.parse(a.payload);
          } catch {}
          this.handle(a.pid, a.action, payload);
        }),
      );
      this.unsubs.push(
        onValue(R('drafts'), (snap) => {
          if (!this.engine) return;
          let changed = false;
          snap.forEach((c) => {
            try {
              const v = JSON.parse(c.val());
              this.engine.draft(c.key, v.a, v.r);
              changed = true;
            } catch {}
          });
          if (changed) this.persistSoon();
        }),
      );
    }

    handle(pid, action, payload) {
      const hostId = this.room.hostId;
      if (action === 'selectGame') {
        if (pid !== hostId || !GAMES[payload]) return;
        if (this.engine && !['setup', 'final'].includes(this.engine.phase)) return;
        this.engine?.clearTimer();
        this.gameId = payload;
        this.engine = new GAMES[payload](this.room);
        return this.persist();
      }
      if (action === 'closeGame') {
        if (pid !== hostId) return;
        this.engine?.clearTimer();
        this.engine = null;
        this.gameId = null;
        return this.persist();
      }
      const g = this.engine;
      if (!g) return;
      // Acciones comunes a todos los juegos.
      const common = {
        settings: () => g.updateSettings(pid, payload),
        start: () => g.start(pid),
        setup: () => g.backToSetup(pid),
      };
      // Acciones propias de Basta.
      const basta = {
        basta: () => g.shout(pid, payload),
        vote: () => g.vote(pid, payload?.cat, payload?.target),
        ready: () => g.markReady(pid),
        force: () => g.forceScore(pid),
        next: () => g.next(pid),
      };
      if (common[action]) common[action]();
      else if (g.act) g.act(pid, action, payload);
      else if (basta[action]) basta[action]();
      else return;
      this.persist();
    }

    // Si alguien se desconecta durante la revisión y era el único que faltaba, se califica.
    onPresence() {
      const g = this.engine;
      if (g?.onPresence) {
        if (g.onPresence()) this.persist();
        return;
      }
      if (!g || g.phase !== 'review') return;
      const waiting = g.roster.filter((id) => this.room.isConnected(id) && !g.ready.has(id));
      if (waiting.length === 0 && this.room.connectedIds().length > 0) {
        g.score();
        this.persist();
      }
    }

    persistSoon() {
      if (this.pending) return;
      this.pending = setTimeout(() => {
        this.pending = null;
        this.persist();
      }, 250);
    }

    persist() {
      if (session !== this.s || this.stopped) return;
      const e = this.engine;
      const G = e && GAMES[this.gameId];
      if (!G || !G.secret) {
        const up = { game: e ? { gameId: this.gameId, state: JSON.stringify(e.serialize()) } : null };
        if (this.hadSecret) {
          up.vault = null;
          up.hands = null;
          this.hadSecret = false;
          this.sentHands = {};
        }
        update(R(), up).catch((err) => console.error('Guardar partida:', err?.code || err));
        return;
      }
      // Juego con cartas ocultas: estado público + bóveda + la mano de cada quien.
      this.hadSecret = true;
      const up = {
        game: { gameId: this.gameId, state: JSON.stringify(e.publicState()) },
        vault: JSON.stringify(e.serialize()),
      };
      const ids = new Set([...Object.keys(this.sentHands), ...(e.roster || [])]);
      for (const id of ids) {
        const h = (e.roster || []).includes(id) && !id.startsWith('bot-') ? JSON.stringify(e.privateFor(id)) : null;
        if (this.sentHands[id] !== h) {
          up[`hands/${id}`] = h;
          if (h == null) delete this.sentHands[id];
          else this.sentHands[id] = h;
        }
      }
      update(R(), up).catch((err) => console.error('Guardar partida:', err?.code || err));
    }

    stop() {
      this.stopped = true;
      clearTimeout(this.pending);
      this.engine?.clearTimer();
      this.unsubs.forEach((u) => u());
    }
  }

  // --------------------------------------------------------------- acciones

  function action(name, payload) {
    if (!session) return;
    push(R('actions'), { pid: session.profile.pid, action: name, payload: payload === undefined ? null : JSON.stringify(payload) });
  }

  return {
    now,
    create,
    join,
    leave,
    action,
    draft(answers, round) {
      if (!session) return;
      set(R(`drafts/${session.profile.pid}`), JSON.stringify({ r: round, a: answers }));
    },
    chat(text) {
      if (!session) return;
      const t = String(text || '').trim().slice(0, 140);
      if (t) push(R('chat'), { pid: session.profile.pid, text: t, at: serverTimestamp() });
    },
    profile(p) {
      if (!session) return;
      session.profile = { ...session.profile, ...p };
      update(R(`players/${p.pid}`), { name: cleanName(p.name), avatar: p.avatar });
    },
    get inRoom() {
      return !!session;
    },
  };
}
