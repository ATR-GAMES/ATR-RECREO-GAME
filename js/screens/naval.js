// Pantallas de "Guerra naval".
import { spr, confetti } from '../pixel.js?v=89ccc59';
import { sfx } from '../sfx.js?v=89ccc59';
import { esc, patch, playerById, toast, playerCards, onlineLabel, botButton, wireBots } from '../ui.js?v=89ccc59';
import { wireInvite, updateInvite } from './lobby.js?v=89ccc59';
import { setBubbleHandler, isChatMuted } from '../chat.js?v=89ccc59';
import { SIZE, SHIPS, SHIP_BY_ID, COLS, cellName, shipCells, validFleet, randomFleet } from '../games/naval-engine.js?v=89ccc59';

// El reloj se ve cuando quedan estos segundos o menos.
const CLOCK_SHOW_S = 10;
// Al terminar, la batalla se queda un momento para ver el último disparo.
const HOLD_MS = 1600;
let hold = { round: null, until: 0 };

const PHASE_GROUP = { setup: 'setup', placing: 'place', playing: 'play', final: 'final' };

const views = {};
let active = null;

export function key(api) {
  const g = api.state.game;
  const grp = PHASE_GROUP[g.phase] || 'setup';
  if (grp === 'final' && active === views.play && views.play.round === g.round) {
    if (hold.round !== g.round) {
      hold = { round: g.round, until: Date.now() + HOLD_MS };
      setTimeout(() => api.rerender?.(), HOLD_MS + 30);
    }
    if (Date.now() < hold.until) return `naval:play:${g.round}`;
  }
  return `naval:${grp}:${grp === 'setup' ? '' : g.round}`;
}

export function mount(el, api) {
  active = views[PHASE_GROUP[api.state.game.phase] || 'setup'];
  active.mount(el, api);
}
export function update(api) {
  active?.update?.(api);
}
export function unmount() {
  active?.unmount?.();
  active = null;
}

// ---------------------------------------------------------------------------
// Tablero
// ---------------------------------------------------------------------------

// Pieza de barco en una casilla: proa, medio o popa, horizontal o vertical.
function shipPart(sh, k) {
  const len = SHIP_BY_ID[sh.s].len;
  const pos = k === 0 ? 'a' : k === len - 1 ? 'z' : 'm';
  return `sh sh-${sh.d} sh-${pos}`;
}

// Mapa de casillas → { ship, k, shot }
function cellMap(fleet, shots, sunk) {
  const m = new Map();
  for (const sh of fleet || []) shipCells(sh).forEach(([x, y], k) => m.set(y * SIZE + x, { sh, k }));
  for (const sh of sunk || []) shipCells(sh).forEach(([x, y], k) => m.set(y * SIZE + x, { sh, k, sunk: true }));
  for (const s of shots || []) {
    const c = m.get(s.y * SIZE + s.x) || {};
    m.set(s.y * SIZE + s.x, { ...c, shot: s.r });
  }
  return m;
}

// Dibuja un tablero. kind: 'enemy' (se dispara), 'mine' (mi flota) o 'edit' (acomodar).
function boardHTML({ fleet = null, shots = [], sunk = [], kind = 'mine', canFire = false, sel = null, last = null }) {
  const m = cellMap(fleet, shots, sunk);
  const sunkIds = new Set((sunk || []).map((s) => s.s));
  let html = '<span class="nv-corner"></span>';
  for (let x = 0; x < SIZE; x++) html += `<span class="nv-h">${COLS[x]}</span>`;
  for (let y = 0; y < SIZE; y++) {
    html += `<span class="nv-h">${y + 1}</span>`;
    for (let x = 0; x < SIZE; x++) {
      const c = m.get(y * SIZE + x) || {};
      const cls = ['nv-c'];
      if (c.sh) cls.push(shipPart(c.sh, c.k), `s-${c.sh.s}`);
      if (c.sh && (c.sunk || sunkIds.has(c.sh.s))) cls.push('down');
      if (c.sh && sel === c.sh.s) cls.push('sel');
      if (c.shot === 'w') cls.push('miss');
      if (c.shot === 'h') cls.push('hit');
      if (last && last.x === x && last.y === y) cls.push('last');
      const open = kind === 'enemy' && !c.shot;
      if (open && canFire) cls.push('aim');
      const label = cellName(x, y);
      const attrs =
        kind === 'enemy'
          ? open && canFire
            ? `role="button" tabindex="0" data-fire data-x="${x}" data-y="${y}" aria-label="Disparar a ${label}"`
            : `aria-label="${label}"`
          : kind === 'edit'
            ? `data-cell data-x="${x}" data-y="${y}" aria-label="${label}"`
            : '';
      html += `<span class="${cls.join(' ')}" ${attrs}></span>`;
    }
  }
  return html;
}

// Lista de barcos de una flota: los hundidos van tachados.
function fleetList(sunk) {
  const down = new Set((sunk || []).map((s) => s.s));
  return SHIPS.map(
    (s) => `<span class="nv-ship ${down.has(s.id) ? 'down' : ''}" title="${s.name}${down.has(s.id) ? ' (hundido)' : ''}"><i style="--len:${s.len}"></i>${s.name}</span>`,
  ).join('');
}

function plate(s, id, { cur = false, me = false, extra = '' } = {}) {
  const p = playerById(s, id);
  return `<div class="nv-plate t-plate ${cur ? 'cur' : ''}" data-pid="${id}">
      <span class="t-av">${spr(p.avatar, 3)}</span>
      <span class="t-info"><span class="t-name">${me ? 'Tú' : esc(p.name)}</span><span class="t-count">${extra}</span></span>
      <span class="t-turn">Turno</span>
      <span class="t-clock" aria-live="off"></span>
    </div>`;
}

// Letrero grande que aparece y se va (como en el Ocho Loco).
function callout(el, html, cls = '') {
  const fx = el.querySelector('[data-fx]');
  if (!fx) return;
  const w = document.createElement('div');
  w.className = `fx-word ${cls}`;
  w.innerHTML = html;
  fx.appendChild(w);
  setTimeout(() => w.remove(), 1400);
}

const secondsLeft = (api, endsAt) => (endsAt ? Math.max(0, Math.ceil((endsAt - api.serverNow()) / 1000)) : null);

// ---------------------------------------------------------------------------
// 1. Preparación
// ---------------------------------------------------------------------------

views.setup = {
  mount(el, api) {
    el.innerHTML = `
      <div class="simple">
        <div class="box stack">
          <header class="game-head">
            ${spr('barco', 3)}
            <div>
              <h2 class="game-title">Guerra naval</h2>
              <p class="small muted">Esconde tus barcos y hunde los del otro disparando a ciegas. Para 2 jugadores.</p>
            </div>
          </header>

          <section class="lobby-players">
            <div class="set-head"><h4>Jugadores</h4><span class="muted small" data-pcount></span></div>
            <div class="pgrid" data-pgrid></div>
            <div class="bot-row" data-bots></div>
          </section>

          <div class="row nowrap">
            <input class="field small grow" data-link readonly aria-label="Enlace de invitación">
            <button class="btn yellow small" data-copy>Copiar enlace</button>
          </div>

          <div data-start></div>

          <details class="fold">
            <summary><span>Ajustes</span><span class="fold-sum" data-summary></span></summary>
            <div class="fold-body settings">
              <section class="set-group">
                <h4>Reglas</h4>
                <div class="set-row"><span>Si aciertas, vuelves a disparar</span><div class="seg joined" data-seg="extraShot"></div></div>
                <div class="set-row"><span>Nivel de los bots</span><div class="seg joined" data-seg="botLevel"></div></div>
              </section>
            </div>
          </details>

          <details class="fold">
            <summary>¿Cómo se juega?</summary>
            <ol class="small fold-body rules">
              <li>Cada quien acomoda en secreto 5 barcos en su tablero de 10×10: portaaviones (5), acorazado (4), crucero (3), submarino (3) y destructor (2).</li>
              <li>Por turnos, disparas a una casilla del tablero del otro. Si no hay nada es <b>¡Agua!</b>; si le das a un barco, <b>¡Tocado!</b>.</li>
              <li>Cuando le das a todas las casillas de un barco, queda <b>¡Hundido!</b> y se ve cuál era.</li>
              <li>Gana quien hunde primero toda la flota del otro.</li>
              <li>Tienes ${90} segundos para acomodar y 30 por disparo; si se acaba el tiempo, se hace al azar.</li>
            </ol>
          </details>
        </div>
      </div>`;
    wireInvite(el, api);
    wireBots(el, api);
    el.addEventListener('click', (e) => {
      const sg = e.target.closest('[data-val]');
      if (sg && api.isHost()) {
        sfx.click();
        const name = sg.closest('[data-seg]').dataset.seg;
        const raw = sg.dataset.val;
        return api.game('settings', { ...api.state.game.settings, [name]: raw === 'true' ? true : raw === 'false' ? false : raw });
      }
      if (e.target.closest('[data-go]')) {
        sfx.land();
        api.game('start');
      }
      if (e.target.closest('[data-change]')) api.closeGame();
    });
  },

  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    const st = s.game.settings;
    const host = api.isHost();
    updateInvite(el, api);
    patch(el.querySelector('[data-pcount]'), onlineLabel(s));
    patch(el.querySelector('[data-bots]'), botButton(s, 2));
    patch(el.querySelector('[data-pgrid]'), playerCards(s, { min: 2 }));
    patch(el.querySelector('[data-summary]'), (st.extraShot ? 'tiro extra al acertar' : 'un disparo por turno') + (st.botLevel === 'easy' ? ' · bots fáciles' : ''));
    const seg = (name, opts) =>
      patch(
        el.querySelector(`[data-seg="${name}"]`),
        opts.map(([v, label]) => `<button data-val="${v}" aria-pressed="${st[name] === v}" ${host ? '' : 'disabled'}>${label}</button>`).join(''),
      );
    seg('extraShot', [
      [true, 'Sí'],
      [false, 'No'],
    ]);
    seg('botLevel', [
      ['easy', 'Fácil'],
      ['normal', 'Normal'],
    ]);
    const online = s.players.filter((p) => p.online).length;
    patch(
      el.querySelector('[data-start]'),
      host
        ? `<button class="btn green big block" data-go ${online < 2 ? 'disabled' : ''}>¡A la batalla!</button>
           ${online < 2 ? '<p class="small muted center">Se necesitan 2 jugadores. Manda el enlace o agrega un bot.</p>' : ''}
           ${online > 2 ? '<p class="small muted center">Es un duelo: juegan los primeros 2 que entraron y los demás miran.</p>' : ''}
           <button class="link-btn" data-change>Cambiar de juego</button>`
        : `<p class="center">Esperando a que <b>${esc(playerById(s, s.hostId).name)}</b> empiece…</p>`,
    );
  },
};

// ---------------------------------------------------------------------------
// 2. Acomodar la flota
// ---------------------------------------------------------------------------

views.place = {
  mount(el, api) {
    const g = api.state.game;
    this.api = api;
    this.round = g.round;
    this.fleet = g.myFleet && validFleet(g.myFleet) ? g.myFleet.map((s) => ({ ...s })) : randomFleet();
    this.sel = null;
    el.innerHTML = `
      <div class="nv-wrap nv-placing">
        <div class="nv-panel">
          <header class="nv-head">
            <div>
              <h2 class="game-title">Acomoda tu flota</h2>
              <p class="small" data-help></p>
            </div>
            <span class="nv-timer" data-timer></span>
          </header>
          <div class="nv-edit">
            <div class="nv-board-wrap"><div class="nv-board edit" data-board></div></div>
            <div class="nv-side">
              <div class="nv-fleet-pick" data-pick></div>
              <div class="nv-tools">
                <button class="btn small" data-rotate>${spr('reversa', 1)} Girar</button>
                <button class="btn small" data-random>Al azar</button>
              </div>
              <div data-ready></div>
              <div class="nv-others small" data-others></div>
            </div>
          </div>
        </div>
      </div>`;

    el.addEventListener('click', (e) => {
      const g = api.state.game;
      const locked = g.ready.includes(api.state.me);
      if (e.target.closest('[data-unready]')) {
        sfx.click();
        return api.game('unready');
      }
      if (e.target.closest('[data-done]')) {
        if (!validFleet(this.fleet)) return toast('Revisa tu flota', 'err');
        sfx.land();
        this.sel = null;
        return api.game('place', this.fleet);
      }
      if (locked || !g.inRoster) return;
      if (e.target.closest('[data-random]')) {
        sfx.pop();
        this.fleet = randomFleet();
        this.sel = null;
        return this.draw(el);
      }
      if (e.target.closest('[data-rotate]')) return this.rotate(el);
      const pick = e.target.closest('[data-ship]');
      if (pick) {
        sfx.click();
        this.sel = this.sel === pick.dataset.ship ? null : pick.dataset.ship;
        return this.draw(el);
      }
      const cell = e.target.closest('[data-cell]');
      if (cell) {
        if (this.dragged) return (this.dragged = false); // el clic que sigue a soltar un arrastre
        this.tapCell(el, Number(cell.dataset.x), Number(cell.dataset.y));
      }
    });
    this.wireDrag(el);

    this.clock = setInterval(() => this.tick(el), 250);
    this.draw(el);
  },

  unmount() {
    clearInterval(this.clock);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.drag = null;
  },

  // Con mouse: arrastrar un barco lo mueve (sigue al puntero mientras quepa).
  wireDrag(el) {
    const board = el.querySelector('[data-board]');
    const cellAt = (e) => {
      const c = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-cell]');
      return c && board.contains(c) ? [Number(c.dataset.x), Number(c.dataset.y)] : null;
    };
    board.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const g = this.api.state.game;
      if (!g.inRoster || g.ready.includes(this.api.state.me)) return;
      const at = cellAt(e);
      const sh = at && this.fleet.find((s) => shipCells(s).some(([x, y]) => x === at[0] && y === at[1]));
      if (!sh) return;
      e.preventDefault();
      const k = shipCells(sh).findIndex(([x, y]) => x === at[0] && y === at[1]);
      this.drag = { s: sh.s, k, moved: false };
      this.sel = sh.s;
      this.draw(el);
    });
    window.addEventListener('pointermove', (this.onMove = (e) => {
      if (!this.drag) return;
      const at = cellAt(e);
      if (!at) return;
      const sh = this.fleet.find((s) => s.s === this.drag.s);
      const len = SHIP_BY_ID[sh.s].len;
      const x = sh.d === 'h' ? Math.max(0, Math.min(at[0] - this.drag.k, SIZE - len)) : at[0];
      const y = sh.d === 'v' ? Math.max(0, Math.min(at[1] - this.drag.k, SIZE - len)) : at[1];
      if (x === sh.x && y === sh.y) return;
      const next = this.fleet.map((s) => (s.s === sh.s ? { ...s, x, y } : s));
      if (!validFleet(next)) return; // ahí no cabe: se queda donde estaba
      this.fleet = next;
      this.drag.moved = true;
      this.draw(el);
    }));
    window.addEventListener('pointerup', (this.onUp = () => {
      if (!this.drag) return;
      if (this.drag.moved) {
        sfx.pop();
        this.dragged = true;
        setTimeout(() => (this.dragged = false), 0);
      }
      this.drag = null;
    }));
  },

  // Toca un barco para elegirlo; con uno elegido, toca otra casilla para moverlo ahí.
  tapCell(el, x, y) {
    const at = this.fleet.find((sh) => shipCells(sh).some(([cx, cy]) => cx === x && cy === y));
    if (at && (!this.sel || at.s !== this.sel)) {
      sfx.click();
      this.sel = at.s;
      return this.draw(el);
    }
    if (!this.sel) return;
    const sh = this.fleet.find((s) => s.s === this.sel);
    const len = SHIP_BY_ID[sh.s].len;
    // Si no cabe hacia la orilla, se recorre para que sí quepa.
    const nx = sh.d === 'h' ? Math.min(x, SIZE - len) : x;
    const ny = sh.d === 'v' ? Math.min(y, SIZE - len) : y;
    this.tryMove(el, { ...sh, x: nx, y: ny });
  },

  rotate(el) {
    if (!this.sel) return toast('Primero toca un barco');
    const sh = this.fleet.find((s) => s.s === this.sel);
    const len = SHIP_BY_ID[sh.s].len;
    const d = sh.d === 'h' ? 'v' : 'h';
    this.tryMove(el, { ...sh, d, x: d === 'h' ? Math.min(sh.x, SIZE - len) : sh.x, y: d === 'v' ? Math.min(sh.y, SIZE - len) : sh.y });
  },

  tryMove(el, moved) {
    const next = this.fleet.map((s) => (s.s === moved.s ? moved : s));
    if (!validFleet(next)) {
      sfx.lock();
      el.querySelector('[data-board]')?.classList.remove('shake');
      void el.querySelector('[data-board]')?.offsetWidth;
      el.querySelector('[data-board]')?.classList.add('shake');
      return toast('Ahí se encima con otro barco');
    }
    sfx.pop();
    this.fleet = next;
    this.draw(el);
  },

  draw(el) {
    const g = this.api.state.game;
    const me = this.api.state.me;
    const locked = g.ready.includes(me);
    const showFleet = g.inRoster ? (locked && g.myFleet ? g.myFleet : this.fleet) : null;
    const board = el.querySelector('[data-board]');
    board.classList.toggle('locked', locked || !g.inRoster);
    patch(board, boardHTML({ fleet: showFleet, kind: locked || !g.inRoster ? 'mine' : 'edit', sel: this.sel }));
    patch(
      el.querySelector('[data-pick]'),
      SHIPS.map(
        (s) =>
          `<button class="nv-pick ${this.sel === s.id ? 'on' : ''}" data-ship="${s.id}" ${locked || !g.inRoster ? 'disabled' : ''}><i style="--len:${s.len}"></i><span>${s.name}</span></button>`,
      ).join(''),
    );
    el.querySelectorAll('[data-rotate],[data-random]').forEach((b) => (b.disabled = locked || !g.inRoster));
    patch(
      el.querySelector('[data-help]'),
      !g.inRoster
        ? 'Los capitanes están acomodando sus barcos…'
        : locked
          ? 'Listo. Esperando a que el otro acomode los suyos…'
          : this.sel
            ? `Toca una casilla para mover el <b>${SHIP_BY_ID[this.sel].name.toLowerCase()}</b>, o <b>Girar</b>.`
            : 'Toca o arrastra un barco para moverlo, o tócalo y usa <b>Girar</b>. Cuando te guste, presiona <b>¡Listo!</b>',
    );
    patch(
      el.querySelector('[data-ready]'),
      !g.inRoster
        ? ''
        : locked
          ? `<button class="btn block" data-unready>Cambiar mi flota</button>`
          : `<button class="btn green big block" data-done>¡Listo!</button>`,
    );
    const s = this.api.state;
    patch(
      el.querySelector('[data-others]'),
      g.roster
        .map((id) => {
          const p = playerById(s, id);
          const ok = g.ready.includes(id);
          return `<span class="nv-who ${ok ? 'ok' : ''}">${spr(p.avatar, 2)}<b>${id === me ? 'Tú' : esc(p.name)}</b>${ok ? 'listo' : 'acomodando…'}</span>`;
        })
        .join(''),
    );
  },

  tick(el) {
    const g = this.api.state.game;
    const left = secondsLeft(this.api, g.endsAt);
    patch(el.querySelector('[data-timer]'), left == null ? '' : `${spr('reloj', 2)}<b>${left}</b>`);
    el.querySelector('[data-timer]')?.classList.toggle('hurry', left != null && left <= 10);
  },

  update(api) {
    const el = document.getElementById('screen');
    this.api = api;
    this.draw(el);
    this.tick(el);
  },
};

// ---------------------------------------------------------------------------
// 3. Batalla
// ---------------------------------------------------------------------------

views.play = {
  mount(el, api) {
    const g = api.state.game;
    this.api = api;
    this.round = g.round;
    this.lastEvent = null;
    this.wasMyTurn = false;
    this.talkK = undefined;
    this.lastSec = null;
    el.innerHTML = `
      <div class="nv-wrap nv-battle">
        <div class="nv-fx" data-fx></div>
        <div class="nv-top">
          <div class="nv-seat" data-seat-a></div>
          <div class="nv-status">
            <div class="turn-msg" data-turn></div>
            <div class="event" data-event></div>
          </div>
          <div class="nv-seat right" data-seat-b></div>
        </div>
        <div class="nv-boards nv-sea">
          <section class="nv-area big">
            <h3 class="nv-title" data-title-a></h3>
            <div class="nv-board-wrap"><div class="nv-board" data-board-a></div></div>
            <div class="nv-fleet" data-fleet-a></div>
          </section>
          <section class="nv-area small">
            <h3 class="nv-title" data-title-b></h3>
            <div class="nv-board-wrap"><div class="nv-board" data-board-b></div></div>
            <div class="nv-fleet" data-fleet-b></div>
          </section>
        </div>
      </div>`;

    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-fire]');
      if (!c || !api.state.game.myTurn) return;
      sfx.click();
      c.classList.add('aimed');
      api.game('fire', { x: Number(c.dataset.x), y: Number(c.dataset.y) });
    });
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-fire]')) {
        e.preventDefault();
        e.target.click();
      }
    });
    this.clock = setInterval(() => this.tick(el), 250);
    setBubbleHandler((m) => this.say(el, m));
  },

  unmount() {
    clearInterval(this.clock);
    setBubbleHandler(null);
  },

  say(el, m) {
    const p = el.querySelector(`.nv-plate[data-pid="${m.pid}"]`);
    if (!p) return false;
    p.querySelector('.t-say')?.remove();
    const b = document.createElement('span');
    b.className = 't-say';
    b.textContent = m.text;
    p.appendChild(b);
    setTimeout(() => b.remove(), 4500);
    return true;
  },

  // Quién va a la izquierda (A, tablero grande) y a la derecha (B).
  sides(s, g) {
    if (g.inRoster) return { a: g.rival, b: s.me };
    return { a: g.roster[1], b: g.roster[0] }; // quien mira ve los dos tableros
  },

  tick(el) {
    const s = this.api.state;
    const g = s.game;
    if (g.phase !== 'playing') return;
    const left = secondsLeft(this.api, g.endsAt);
    const show = left != null && left <= CLOCK_SHOW_S;
    el.querySelectorAll('.nv-plate .t-clock').forEach((c) => {
      const on = show && c.closest('.nv-plate').dataset.pid === g.current;
      c.classList.toggle('on', on);
      c.classList.toggle('hurry', on && left <= 5);
      if (on) patch(c, `${spr('reloj', 1)}${left}`);
    });
    if (g.myTurn && show && left <= 5 && left > 0 && left !== this.lastSec) sfx.tick();
    this.lastSec = left;
  },

  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    const g = s.game;
    this.api = api;
    const me = s.me;
    const { a, b } = this.sides(s, g);
    const done = g.phase !== 'playing';

    // Placas
    const extra = (id) => {
      const left = SHIPS.length - (g.sunk[id]?.length || 0);
      if ((g.auto || []).includes(id)) return 'juega un bot';
      return `${id === me ? 'te' : 'le'} ${left === 1 ? 'queda 1 barco' : `quedan ${left} barcos`}`;
    };
    for (const [slot, id] of [
      ['a', a],
      ['b', b],
    ]) {
      const box = el.querySelector(`[data-seat-${slot}]`);
      if (!box.querySelector('.nv-plate') || box.querySelector('.nv-plate').dataset.pid !== id) {
        box.innerHTML = plate(s, id, { me: id === me });
      }
      const pl = box.querySelector('.nv-plate');
      pl.classList.toggle('cur', g.current === id && !done);
      patch(pl.querySelector('.t-count'), extra(id));
    }

    // Tablero grande: el del rival (donde disparo). Si sólo miro, el del segundo jugador.
    patch(el.querySelector('[data-title-a]'), g.inRoster ? `Flota de ${esc(playerById(s, a).name)}` : `Flota de ${esc(playerById(s, a).name)}`);
    patch(el.querySelector('[data-title-b]'), g.inRoster ? 'Tu flota' : `Flota de ${esc(playerById(s, b).name)}`);
    const ev = g.event;
    const lastOn = (target) => (ev?.t === 'fire' && ev.target === target ? { x: ev.x, y: ev.y } : null);
    el.querySelector('.nv-boards').classList.toggle('defend', g.inRoster && !g.myTurn && !done);
    const boardA = el.querySelector('[data-board-a]');
    boardA.classList.toggle('can', g.myTurn);
    patch(
      boardA,
      boardHTML({
        fleet: done ? g.result?.fleets?.[a] : null,
        shots: g.shots[a],
        sunk: g.sunk[a],
        kind: 'enemy',
        canFire: g.myTurn,
        last: lastOn(a),
      }),
    );
    patch(
      el.querySelector('[data-board-b]'),
      boardHTML({
        fleet: g.inRoster ? g.myFleet : done ? g.result?.fleets?.[b] : null,
        shots: g.shots[b],
        sunk: g.sunk[b],
        kind: g.inRoster ? 'mine' : 'enemy',
        last: lastOn(b),
      }),
    );
    patch(el.querySelector('[data-fleet-a]'), fleetList(g.sunk[a]));
    patch(el.querySelector('[data-fleet-b]'), fleetList(g.sunk[b]));

    // Estado
    const cur = playerById(s, g.current);
    let msg;
    if (done) msg = g.result?.winner === me ? '<b>¡Ganaste!</b>' : `<b>${esc(playerById(s, g.result?.winner).name)}</b> ganó`;
    else if (g.myTurn) msg = '<b>¡Te toca!</b> Dispara al tablero de tu rival.';
    else if (g.inRoster) msg = `Turno de <b>${esc(cur.name)}</b>…`;
    else msg = `Turno de <b>${esc(cur.name)}</b>`;
    patch(el.querySelector('[data-turn]'), msg);
    patch(el.querySelector('[data-event]'), describe(ev, s));

    // Efectos por lo que acaba de pasar
    const evKey = JSON.stringify(ev);
    const fresh = this.lastEvent !== null && evKey !== this.lastEvent;
    if (fresh && ev?.t === 'fire') this.fireFx(el, ev, me);
    if (this.lastEvent === null && ev?.t === 'battle') {
      callout(el, g.myTurn ? '¡Empiezas tú!' : '¡A la batalla!', 'turn');
      sfx.turn();
    }
    if (g.myTurn && !this.wasMyTurn && this.lastEvent !== null) {
      setTimeout(() => {
        if (active === this && this.api.state?.game?.myTurn && !(ev?.r === 'h' || ev?.r === 's')) callout(el, '¡Te toca!', 'turn');
      }, fresh ? 700 : 0);
      sfx.turn();
      try {
        navigator.vibrate?.([60, 50, 60]);
      } catch {}
    }
    this.lastEvent = evKey;
    this.wasMyTurn = g.myTurn;
    if (g.talk && g.talk.k !== this.talkK) {
      if (this.talkK !== undefined && !isChatMuted()) setTimeout(() => active === this && this.say(el, { pid: g.talk.by, text: g.talk.text }), 600);
      this.talkK = g.talk.k;
    }
    if (this.talkK === undefined) this.talkK = null;
    this.tick(el);
  },

  fireFx(el, ev, me) {
    const board = el.querySelector(ev.target === this.sides(this.api.state, this.api.state.game).a ? '[data-board-a]' : '[data-board-b]');
    const idx = 1 + (SIZE + 1) + ev.y * (SIZE + 1) + ev.x; // esquina + encabezados
    const cell = board?.children[idx];
    if (cell) {
      const fx = document.createElement('span');
      fx.className = `nv-boom ${ev.r === 'w' ? 'water' : 'fire'}`;
      cell.appendChild(fx);
      setTimeout(() => fx.remove(), 700);
    }
    const mine = ev.by === me;
    if (ev.r === 'w') {
      sfx.splash();
      callout(el, '¡Agua!', 'c-b');
    } else if (ev.r === 'h') {
      sfx.boom();
      callout(el, '¡Tocado!', 'c-y');
      if (!mine) el.querySelector('.nv-boards')?.animate([{ translate: '0 0' }, { translate: '-6px 2px' }, { translate: '5px -2px' }, { translate: '0 0' }], { duration: 300 });
    } else if (ev.r === 's') {
      sfx.boom();
      setTimeout(() => sfx.sink(), 200);
      callout(el, `¡Hundido!<small>${SHIP_BY_ID[ev.ship]?.name || ''}</small>`, 'c-r big');
    }
    if (ev.win) {
      setTimeout(() => {
        if (active !== this || !this.api.state) return;
        callout(el, ev.win === me ? '¡Ganaste!' : `¡Ganó ${esc(playerById(this.api.state, ev.win).name)}!`, 'turn');
        if (ev.win === me) sfx.fanfare();
      }, 700);
    }
  },
};

function describe(ev, s) {
  if (!ev) return '';
  const nm = (id) => (id === s.me ? 'Tú' : esc(playerById(s, id).name));
  if (ev.t === 'takeover') return `${nm(ev.by)} se fue: un bot juega en su lugar.`;
  if (ev.t === 'back') return ev.by === s.me ? 'Volviste: ya juegas tú otra vez.' : `${nm(ev.by)} volvió y retoma su lugar.`;
  if (ev.t === 'battle') return ev.first === s.me ? 'Empiezas tú.' : `Empieza ${nm(ev.first)}.`;
  if (ev.t !== 'fire') return '';
  const mine = ev.by === s.me;
  const where = cellName(ev.x, ev.y);
  const what = ev.r === 'w' ? 'agua' : ev.r === 'h' ? '¡tocado!' : `¡hundido el ${SHIP_BY_ID[ev.ship]?.name.toLowerCase()}!`;
  const lead = ev.auto
    ? ev.off
      ? `${nm(ev.by)} no está; disparo al azar a`
      : mine
        ? 'Se acabó tu tiempo; disparo al azar a'
        : `A ${nm(ev.by)} se le acabó el tiempo; disparo al azar a`
    : mine
      ? 'Disparaste a'
      : `${nm(ev.by)} disparó a`;
  return `${lead} ${where}: ${what}`;
}

// ---------------------------------------------------------------------------
// 4. Final: se revelan las dos flotas
// ---------------------------------------------------------------------------

views.final = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    const w = playerById(s, g.result.winner);
    const mine = g.result.winner === s.me;
    if (mine) {
      sfx.fanfare();
      confetti(2500);
    }
    const [p1, p2] = g.roster;
    const side = (id) => {
      const p = playerById(s, id);
      return `<section class="nv-area">
          <h3 class="nv-title">${spr(p.avatar, 2)} ${id === s.me ? 'Tu flota' : `Flota de ${esc(p.name)}`} ${id === g.result.winner ? '<span class="nv-badge">Ganó</span>' : ''}</h3>
          <div class="nv-board-wrap"><div class="nv-board">${boardHTML({ fleet: g.result.fleets?.[id], shots: g.shots[id], sunk: g.sunk[id], kind: 'mine' })}</div></div>
          <p class="small muted center">${g.shots[id].filter((x) => x.r === 'h').length} de ${g.shots[id].length} disparos le dieron</p>
        </section>`;
    };
    el.innerHTML = `
      <div class="nv-wrap nv-final">
        <div class="box stack">
          <header class="game-head">
            ${spr(w.avatar, 3)}
            <div>
              <h2 class="game-title">${mine ? '¡Hundiste toda la flota!' : `¡${esc(w.name)} ganó la batalla!`}</h2>
              <p class="small muted" data-score></p>
            </div>
          </header>
          <div class="nv-boards reveal">${side(p1)}${side(p2)}</div>
          <div data-actions></div>
        </div>
      </div>`;
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-again]')) {
        sfx.land();
        api.game('again');
      }
      if (e.target.closest('[data-back]')) api.game('setup');
      if (e.target.closest('[data-change]')) api.closeGame();
    });
  },
  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    const g = s.game;
    patch(
      el.querySelector('[data-score]'),
      g.roster.map((id) => `${id === s.me ? 'Tú' : esc(playerById(s, id).name)}: ${g.wins[id] || 0}`).join(' · ') + ' (batallas ganadas)',
    );
    patch(
      el.querySelector('[data-actions]'),
      api.isHost()
        ? `<button class="btn green big block" data-again>Otra batalla</button>
           <div class="row center gap-s"><button class="link-btn" data-back>Ajustes</button><button class="link-btn" data-change>Cambiar de juego</button></div>`
        : `<p class="center">Esperando a que <b>${esc(playerById(s, s.hostId).name)}</b> decida qué sigue…</p>`,
    );
  },
};
