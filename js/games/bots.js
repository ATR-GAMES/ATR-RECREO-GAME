// Bots: jugadores de mentira para practicar o completar la mesa.
//
// No son jugadores de la sala (no están en Firebase): viven dentro de la partida que
// corre el navegador del anfitrión, que decide sus jugadas. Se guardan en el estado
// público de cada juego (`bots`) y la pantalla los mezcla con la lista de jugadores.

const POOL = [
  { name: 'Bot Pancho', avatar: 'rana' },
  { name: 'Bot Lupita', avatar: 'ajolote' },
  { name: 'Bot Chuy', avatar: 'hongo' },
  { name: 'Bot Toña', avatar: 'pollito' },
  { name: 'Bot Memo', avatar: 'calaverita' },
  { name: 'Bot Rita', avatar: 'fantasma' },
  { name: 'Bot Tito', avatar: 'robot' },
];

export const isBot = (id) => typeof id === 'string' && id.startsWith('bot-');

// Agrega un bot con un nombre que no se repita.
export function addBot(bots) {
  const used = new Set(bots.map((b) => b.name));
  const pick = POOL.find((p) => !used.has(p.name)) || POOL[bots.length % POOL.length];
  let n = 1;
  while (bots.some((b) => b.id === `bot-${n}`)) n++;
  return [...bots, { id: `bot-${n}`, ...pick }];
}

// Cuánto "piensa" un bot antes de jugar (para que se sienta como una persona).
export const thinkMs = (min = 900, max = 1900) => min + Math.floor(Math.random() * (max - min));

// ---------- Lo que dicen los bots (salen como globos de chat) ----------

const LINES = {
  attack: ['¡Toma!', '¡Ahí te va!', 'Jejeje', '¡Perdón! (no)', '¡Sorpresa!'],
  ouch: ['¡Nooo!', '¡Uy!', '¡Me las vas a pagar!', '¡Ay, no!', '¿En serio?'],
  caught: ['¡Te caché!', '¡No dijiste Última!', 'Jejeje, ¡a robar!'],
  sink: ['¡Hundido!', '¡Al fondo del mar!', '¡Uno menos!', 'Jejeje'],
  sunk: ['¡Mi barquito!', '¡Nooo!', '¡Uy, me diste!', 'Bien jugado…'],
  win: ['¡Gané!', '¡Buena partida!', '¡GG!', '¿La revancha?'],
  lose: ['¡Bien jugado!', '¡Quiero la revancha!', 'Me ganaste…'],
};

// Un bot (o quien juega por un ausente) dice algo, a veces. Se guarda en `talk` del
// estado público con una marca de tiempo, y cada pantalla lo muestra como globo.
export function botSay(engine, id, kind, chance = 0.6) {
  if (!isBot(id) || Math.random() > chance) return;
  const list = LINES[kind];
  if (!list) return;
  const now = engine.room.now();
  if (engine.talk && engine.talk.by === id && now - engine.talk.k < 4000) return; // sin spam
  engine.talk = { by: id, text: list[Math.floor(Math.random() * list.length)], k: now };
}

// ---------- Un bot toma el lugar de quien se fue ----------

export const TAKEOVER_MS = 20000; // tras este tiempo desconectado, un bot juega por esa persona

// Revisa quién se desconectó (o volvió). Devuelve true si algo cambió.
export function checkTakeover(engine) {
  const now = engine.room.now();
  engine.offSince = engine.offSince || {};
  engine.auto = engine.auto || [];
  let changed = false;
  for (const id of engine.roster) {
    if (isBot(id)) continue;
    if (engine.room.isConnected(id)) {
      delete engine.offSince[id];
      if (engine.auto.includes(id)) {
        engine.auto = engine.auto.filter((x) => x !== id);
        engine.event = { t: 'back', by: id };
        changed = true;
      }
      continue;
    }
    if (engine.offSince[id] == null) engine.offSince[id] = now;
    if (!engine.auto.includes(id) && now - engine.offSince[id] >= TAKEOVER_MS) {
      engine.auto = [...engine.auto, id];
      engine.event = { t: 'takeover', by: id };
      changed = true;
    }
  }
  return changed;
}

// Nombre y personaje de cada quien al empezar, para seguir mostrándolos si se sale de la sala.
export function seatNames(engine) {
  const names = {};
  for (const id of engine.roster) {
    if (isBot(id)) continue;
    const p = engine.room.profile?.(id);
    if (p) names[id] = p;
  }
  return names;
}

export const BOT_LEVELS = ['easy', 'normal'];
