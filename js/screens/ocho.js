// Pantallas de "Ocho Loco".
import { spr, confetti } from '../pixel.js';
import { sfx } from '../sfx.js';
import { esc, patch, pfp, playerById, toast, playerCards, onlineLabel } from '../ui.js';
import { wireInvite, updateInvite } from './lobby.js';
import { COLOR_NAMES, cardPoints } from '../games/ocho-engine.js';

// Las animaciones son parte del juego (avisan qué pasó), así que van siempre.
const calm = () => false;

const PHASE_GROUP = { setup: 'setup', playing: 'play', handEnd: 'handEnd', final: 'final' };

export function key(api) {
  const g = api.state.game;
  const grp = PHASE_GROUP[g.phase] || 'setup';
  return `ocho:${grp}:${grp === 'play' || grp === 'handEnd' ? g.hand : ''}`;
}

const views = {};
let active = null;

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
// Cartas
// ---------------------------------------------------------------------------

const CENTER = { S: () => spr('salta', 3), R: () => spr('reversa', 3), W: () => spr('comodin', 3), D: () => '+2', F: () => '+4' };
const CORNER = { S: () => spr('salta', 1), R: () => spr('reversa', 1), W: () => '', D: () => '+2', F: () => '+4' };

export function cardHTML(c, { cls = '', attrs = '', color = null } = {}) {
  const col = c.c || 'w';
  const center = CENTER[c.v] ? CENTER[c.v]() : esc(c.v);
  const corner = CORNER[c.v] ? CORNER[c.v]() : esc(c.v);
  const chosen = !c.c && color ? `<span class="chosen c-${color}"></span>` : '';
  return `<div class="card c-${col} ${cls}" ${attrs}>
    <div class="face">
      <span class="cn tl">${corner}</span>
      <span class="mid ${c.v === 'F' ? 'f4' : ''}">${center}${c.v === 'F' ? spr('comodin', 2) : ''}</span>
      <span class="cn br">${corner}</span>
      ${chosen}
    </div>
  </div>`;
}

const backHTML = (cls = '', attrs = '') => `<div class="card back ${cls}" ${attrs}><div class="face"><span class="logo-mini">8</span></div></div>`;

function describe(ev, s) {
  if (!ev) return '';
  const nm = (id) => (id === s.me ? 'Tú' : esc(playerById(s, id).name));
  const v = ev.card?.v;
  const what = !ev.card
    ? ''
    : v === 'W'
      ? `un comodín (${COLOR_NAMES[ev.color]})`
      : v === 'F'
        ? `un +4 (${COLOR_NAMES[ev.color]})`
        : v === 'D'
          ? `un +2 ${COLOR_NAMES[ev.card.c]}`
          : v === 'S'
            ? `un salta ${COLOR_NAMES[ev.card.c]}`
            : v === 'R'
              ? `una reversa ${COLOR_NAMES[ev.card.c]}`
              : `un ${v} ${COLOR_NAMES[ev.card.c]}`;
  switch (ev.t) {
    case 'deal':
      return 'Se repartieron las cartas.';
    case 'play':
      return `${nm(ev.by)} ${ev.by === s.me ? 'tiraste' : 'tiró'} ${what}.${ev.victim ? ` ${nm(ev.victim)} ${ev.victim === s.me ? 'robas' : 'roba'} ${ev.drew}.` : ''}`;
    case 'take':
      return `${nm(ev.by)} ${ev.by === s.me ? 'robaste' : 'robó'} ${ev.n} cartas.`;
    case 'draw':
      return `${nm(ev.by)} ${ev.by === s.me ? 'robaste' : 'robó'} ${ev.n === 1 ? '1 carta' : `${ev.n} cartas`}.`;
    case 'pass':
      return `${nm(ev.by)} ${ev.by === s.me ? 'pasaste' : 'pasó'}.`;
    case 'last':
      return `${nm(ev.by)} ${ev.by === s.me ? 'gritaste' : 'gritó'} ¡Última!`;
    case 'caught':
      return `${nm(ev.by)} ${ev.by === s.me ? 'cachaste' : 'cachó'} a ${nm(ev.target)} sin gritar: +2 cartas.`;
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// 1. Preparación
// ---------------------------------------------------------------------------

views.setup = {
  mount(el, api) {
    el.innerHTML = `
      <div class="simple">
        <div class="box stack">
          <header class="game-head">
            ${spr('cartas', 3)}
            <div>
              <h2 class="game-title">Ocho Loco</h2>
              <p class="small muted">Juega cartas del mismo color o número y quédate sin cartas. De 2 a 4 jugadores.</p>
            </div>
          </header>

          <section class="lobby-players">
            <div class="set-head"><h4>Jugadores</h4><span class="muted small" data-pcount></span></div>
            <div class="pgrid" data-pgrid></div>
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
                <h4>Partida</h4>
                <div class="set-row"><span>Se gana al llegar a</span><div class="seg joined" data-seg="target"></div></div>
              </section>
              <section class="set-group">
                <h4>Reglas</h4>
                <div class="set-row"><span>Acumular +2 y +4</span><div class="seg joined" data-seg="stacking"></div></div>
                <div class="set-row"><span>Gritar ¡Última! con una carta</span><div class="seg joined" data-seg="callLast"></div></div>
                <div class="set-row"><span>Robar hasta poder tirar</span><div class="seg joined" data-seg="drawUntil"></div></div>
              </section>
            </div>
          </details>

          <details class="fold">
            <summary>¿Cómo se juega?</summary>
            <ol class="small fold-body rules">
              <li>Cada quien recibe 7 cartas. Tira una del <b>mismo color o número</b> que la de arriba.</li>
              <li><b>Salta</b> brinca al siguiente, <b>Reversa</b> cambia el sentido y <b>+2</b> hace robar 2.</li>
              <li>El <b>comodín</b> va sobre cualquier carta y eliges el color. El <b>+4</b> también, pero sólo si no tienes el color que se pide.</li>
              <li>Si no puedes tirar, robas. Con una carta, presiona <b>¡Última!</b> o te pueden cachar (+2).</li>
              <li>Quien se queda sin cartas gana la mano y se lleva los puntos de las cartas de los demás.</li>
            </ol>
          </details>
        </div>
      </div>`;
    wireInvite(el, api);
    el.addEventListener('click', (e) => {
      const sg = e.target.closest('[data-val]');
      if (sg && api.isHost()) {
        sfx.click();
        const name = sg.closest('[data-seg]').dataset.seg;
        const raw = sg.dataset.val;
        const val = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
        return api.game('settings', { ...api.state.game.settings, [name]: val });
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
    patch(el.querySelector('[data-pgrid]'), playerCards(s));
    patch(el.querySelector('[data-summary]'), `${st.target ? `a ${st.target} puntos` : 'una mano'}${st.stacking ? ' · se acumula' : ''}`);

    const seg = (name, opts) =>
      patch(
        el.querySelector(`[data-seg="${name}"]`),
        opts.map(([v, label]) => `<button data-val="${v}" aria-pressed="${st[name] === v}" ${host ? '' : 'disabled'}>${label}</button>`).join(''),
      );
    seg('target', [[0, 'Una mano'], [200, '200'], [300, '300'], [500, '500']]);
    for (const k of ['stacking', 'callLast', 'drawUntil']) seg(k, [[true, 'Sí'], [false, 'No']]);

    const online = s.players.filter((p) => p.online).length;
    patch(
      el.querySelector('[data-start]'),
      host
        ? `<button class="btn green big block" data-go ${online < 2 ? 'disabled' : ''}>¡A repartir!</button>
           ${online < 2 ? '<p class="small muted center">Se necesitan al menos 2 jugadores. Manda el enlace.</p>' : ''}
           ${online > 4 ? '<p class="small muted center">La mesa es de 4: juegan los primeros 4 que entraron y los demás miran.</p>' : ''}
           <button class="link-btn" data-change>Cambiar de juego</button>`
        : `<p class="center">Esperando a que <b>${esc(playerById(s, s.hostId).name)}</b> reparta…</p>`,
    );
  },
};

// ---------------------------------------------------------------------------
// 2. En juego
// ---------------------------------------------------------------------------

views.play = {
  mount(el, api) {
    this.lastEvent = null;
    this.picking = null;
    el.innerHTML = `
      <div class="t-wrap">
        <div class="t-felt" data-felt>
          <div class="t-seats" data-seats></div>
          <div class="t-fx" data-fx></div>
          <div class="t-center">
            <div class="t-mat">
              <button class="deck-btn" data-draw aria-label="Robar">
                <span class="stack">${backHTML()}${backHTML()}${backHTML()}${backHTML()}</span>
                <span class="deck-n" data-deckn></span>
              </button>
              <div class="discard">
                <span class="dir-arrow top">${spr('flecha', 2)}</span>
                <div class="discard-pile" data-top></div>
                <span class="dir-arrow bottom">${spr('flecha', 2)}</span>
              </div>
            </div>
            <div class="t-status">
              <div class="turn-msg" data-turn></div>
              <div class="event" data-event></div>
            </div>
            <div class="t-actions" data-mybtns></div>
          </div>
          <div class="t-bottom">
            <div class="t-me" data-mebar></div>
            <div class="t-hand" data-hand></div>
          </div>
        </div>
      </div>
      <div data-picker></div>`;

    this.onResize = () => this.layoutHand(el);
    window.addEventListener('resize', this.onResize);

    el.addEventListener('click', (e) => {
      const g = api.state.game;
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        sfx.pop();
        api.game('play', { id: this.picking, color: pick.dataset.pick });
        this.picking = null;
        patch(el.querySelector('[data-picker]'), '');
        return;
      }
      if (e.target.closest('[data-cancel]')) {
        this.picking = null;
        patch(el.querySelector('[data-picker]'), '');
        return;
      }
      const card = e.target.closest('[data-card]');
      if (card) {
        const c = g.myHand.find((x) => String(x.i) === card.dataset.card);
        if (!c) return;
        if (!g.myTurn) return toast('Espera tu turno');
        if (!c.ok) {
          sfx.tick();
          return toast(g.pending ? `Responde con +2/+4 o roba ${g.pending}` : g.drawnId != null ? 'Tira la que robaste o pasa' : 'Esa no se puede tirar');
        }
        if (!c.c) {
          this.picking = c.i;
          return this.showPicker(el);
        }
        sfx.pop();
        return api.game('play', { id: c.i });
      }
      if (e.target.closest('[data-draw]')) {
        if (!g.myTurn) return toast('Espera tu turno');
        if (g.drawnId != null) return toast('Ya robaste: tira esa carta o pasa');
        sfx.click();
        return api.game('draw');
      }
      if (e.target.closest('[data-pass]')) {
        sfx.click();
        return api.game('pass');
      }
      if (e.target.closest('[data-last]')) {
        sfx.basta();
        return api.game('last');
      }
      const cat = e.target.closest('[data-catch]');
      if (cat) {
        sfx.vote();
        return api.game('catch', { target: cat.dataset.catch });
      }
    });
  },

  unmount() {
    window.removeEventListener('resize', this.onResize);
  },

  showPicker(el) {
    patch(
      el.querySelector('[data-picker]'),
      `<div class="overlay soft"><div class="box picker stack center">
        <h3>Elige el color</h3>
        <div class="picks">${['r', 'y', 'g', 'b'].map((c) => `<button class="pick c-${c}" data-pick="${c}">${COLOR_NAMES[c]}</button>`).join('')}</div>
        <button class="link-btn" data-cancel>Cancelar</button>
      </div></div>`,
    );
  },

  // Abanico de mi mano: se encima lo necesario para caber y forma un arco suave.
  layoutHand(el) {
    const wrap = el.querySelector('[data-hand]');
    if (!wrap) return;
    const cards = [...wrap.querySelectorAll('.card')];
    const n = cards.length;
    if (!n) return;
    const cw = cards[0].offsetWidth;
    const W = wrap.clientWidth - 16;
    const step = n > 1 ? Math.min(cw * 0.72, (W - cw) / (n - 1)) : 0;
    const spread = Math.min(3.2, 36 / n);
    cards.forEach((c, i) => {
      const off = i - (n - 1) / 2;
      const raise = c.classList.contains('ok') ? -14 : 0;
      c.style.marginLeft = i === 0 ? '0px' : `${step - cw}px`;
      c.style.zIndex = String(i + 1);
      c.style.setProperty('--rot', `${off * spread}deg`);
      c.style.setProperty('--lift', `${Math.round(Math.abs(off) ** 1.6 * 1.4) + raise}px`);
    });
  },

  // ---- Animaciones --------------------------------------------------------
  // Origen/destino de una jugada: el asiento del jugador o mi mano.
  spotOf(el, pid, me) {
    const node = pid === me ? el.querySelector('[data-hand]') : el.querySelector(`.t-seat[data-pid="${pid}"] .t-plate`);
    return node?.getBoundingClientRect();
  },

  callout(el, html, cls = '') {
    const fx = el.querySelector('[data-fx]');
    if (!fx) return;
    const w = document.createElement('div');
    w.className = `fx-word ${cls}`;
    w.innerHTML = html;
    fx.appendChild(w);
    setTimeout(() => w.remove(), 1400);
  },

  flyBacks(from, to, n) {
    if (!from || !to || calm()) return;
    for (let k = 0; k < Math.min(n, 6); k++) {
      const b = document.createElement('div');
      b.className = 'fly-back';
      b.innerHTML = backHTML();
      document.body.appendChild(b);
      const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2;
      const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
      b.animate(
        [
          { transform: `translate(${x0}px, ${y0}px) translate(-50%, -50%) rotate(0deg)`, opacity: 1 },
          { transform: `translate(${x1}px, ${y1}px) translate(-50%, -50%) rotate(${k % 2 ? 20 : -20}deg) scale(0.6)`, opacity: 0.2 },
        ],
        { duration: 420, delay: k * 110, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'both' },
      ).onfinish = () => b.remove();
    }
  },

  animateEvent(el, g, me, prevIds) {
    const ev = g.event;
    const deck = el.querySelector('[data-draw].deck-btn')?.getBoundingClientRect();
    if (ev.t === 'play') {
      // La carta vuela desde quien la tiró hasta la pila.
      const top = el.querySelector('.discard-pile .pile-card:last-child');
      const from = this.spotOf(el, ev.by, me);
      if (top && from && !calm()) {
        const to = top.getBoundingClientRect();
        const dx = from.left + from.width / 2 - (to.left + to.width / 2);
        const dy = from.top + from.height / 2 - (to.top + to.height / 2);
        top.animate(
          [
            { translate: `${dx}px ${dy}px`, rotate: `${dx > 0 ? 30 : -30}deg`, scale: 0.75 },
            { translate: '0 0', rotate: '0deg', scale: 1.12, offset: 0.8 },
            { translate: '0 0', rotate: '0deg', scale: 1 },
          ],
          { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)' },
        );
      }
      const v = ev.card.v;
      if (v === 'S') this.callout(el, '¡Salta!', 'c-' + ev.card.c);
      else if (v === 'R') {
        this.callout(el, '¡Reversa!', 'c-' + ev.card.c);
        el.querySelector('.discard')?.animate([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 500, easing: 'steps(8)' });
      } else if (v === 'D') this.callout(el, '+2', 'c-' + ev.card.c + ' big');
      else if (v === 'F') {
        this.callout(el, '+4', 'c-w big');
        if (!calm()) el.querySelector('.t-wrap')?.animate(
          [{ translate: '0 0' }, { translate: '-6px 3px' }, { translate: '6px -3px' }, { translate: '-3px -3px' }, { translate: '0 0' }],
          { duration: 360, easing: 'steps(4)' },
        );
      } else if (v === 'W') this.callout(el, `¡${COLOR_NAMES[ev.color]}!`, 'c-' + ev.color);
      if (ev.victim && ev.drew) setTimeout(() => this.flyBacks(deck, this.spotOf(el, ev.victim, me), ev.drew), 300);
    } else if (ev.t === 'draw' || ev.t === 'take') {
      const n = ev.n || 0;
      if (ev.t === 'take' && n > 1) this.callout(el, `+${n}`, 'c-w');
      if (ev.by === me) {
        // Mis cartas nuevas salen del mazo y llegan a la mano.
        const fresh = [...el.querySelectorAll('[data-hand] .card')].filter((c) => !prevIds.has(Number(c.dataset.card)));
        fresh.forEach((c, k) => {
          if (!deck || calm()) return;
          const r = c.getBoundingClientRect();
          c.animate(
            [
              { translate: `${deck.left - r.left}px ${deck.top - r.top}px`, rotate: '-12deg', opacity: 0.4 },
              { translate: '0 0', rotate: '0deg', opacity: 1 },
            ],
            { duration: 420, delay: k * 90, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' },
          );
        });
      } else this.flyBacks(deck, this.spotOf(el, ev.by, me), n);
    } else if (ev.t === 'last') {
      this.callout(el, '¡Última!', 'c-y');
    } else if (ev.t === 'caught') {
      this.callout(el, '¡Cachado! +2', 'c-r');
      this.flyBacks(deck, this.spotOf(el, ev.target, me), 2);
    }
  },

  myTurnFx(el, g) {
    this.callout(el, g.pending ? `¡Te toca! <small>Te tiraron +${g.pending}</small>` : '¡Te toca!', 'turn');
    sfx.turn();
    try {
      navigator.vibrate?.([60, 50, 60]);
    } catch {}
    if (document.hidden) {
      const old = document.title;
      let on = true;
      const t = setInterval(() => {
        document.title = on ? '¡Te toca! · Recreo' : old;
        on = !on;
      }, 900);
      const back = () => {
        if (document.hidden) return;
        clearInterval(t);
        document.title = old;
        document.removeEventListener('visibilitychange', back);
      };
      document.addEventListener('visibilitychange', back);
    }
  },

  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    const g = s.game;
    const me = s.me;

    // Sonidos por lo que acaba de pasar.
    const evKey = JSON.stringify(g.event);
    const fresh = this.lastEvent !== null && evKey !== this.lastEvent && !!g.event;
    const turnStarts = g.myTurn && !this.wasMyTurn;
    if (fresh) {
      const t = g.event.t;
      if (t === 'play') (g.event.card.v === 'D' || g.event.card.v === 'F' ? sfx.basta : sfx.pop)();
      else if (t === 'last') sfx.land();
      else if (t === 'caught') sfx.basta();
      else if (t === 'draw' || t === 'take') sfx.draw();
      else sfx.click();
    }
    this.lastEvent = evKey;
    this.wasMyTurn = g.myTurn;

    // Asientos: yo abajo; los demás, en orden de turno, de izquierda a derecha por arriba.
    const roster = g.roster;
    const mine = roster.indexOf(me);
    const others = mine >= 0 ? [...roster.slice(mine + 1), ...roster.slice(0, mine)] : roster.slice();
    const k = others.length;
    const layout = k === 1 ? ['top'] : k === 2 ? ['left', 'right'] : ['left', 'top', 'right'];
    const felt = el.querySelector('[data-felt]');
    felt.dataset.n = String(k + (mine >= 0 ? 1 : 0));
    patch(
      el.querySelector('[data-seats]'),
      others
        .map((id, i) => {
          const p = playerById(s, id);
          const n = g.counts[id] ?? 0;
          const pos = layout[i] || 'top';
          const shown = Math.min(n, 9);
          const spread = Math.min(10, 70 / Math.max(shown, 1));
          const fan = Array.from({ length: shown }, (_, j) => `<span class="mini-back" style="--r:${(j - (shown - 1) / 2) * spread}deg"></span>`).join('');
          const last = n === 1 && g.declared.includes(id);
          const canCatch = g.exposed === id && g.inRoster;
          return `<div class="t-seat at-${pos} ${id === g.current ? 'cur' : ''} ${p.online ? '' : 'off'}" data-pid="${id}">
            <div class="t-plate">
              <span class="t-av">${spr(p.avatar, 3)}</span>
              <span class="t-info"><span class="t-name">${esc(p.name)}</span><span class="t-count">${n} ${n === 1 ? 'carta' : 'cartas'}</span></span>
              ${id === g.current ? '<span class="t-turn">Turno</span><span class="t-think"><i></i><i></i><i></i></span>' : ''}
            </div>
            <div class="t-fan"><div class="t-fan-in">${fan}</div></div>
            ${last ? '<span class="otag">¡Última!</span>' : ''}
            ${canCatch ? `<button class="btn red small" data-catch="${id}">¡Cáchalo!</button>` : ''}
          </div>`;
        })
        .join(''),
    );

    patch(el.querySelector('[data-deckn]'), String(g.deckCount));
    el.querySelector('[data-draw]').classList.toggle('can', g.myTurn && g.drawnId == null);
    // Pila de descarte: las últimas cartas, cada una con su giro "a mano" (fijo por carta).
    const recent = g.recent?.length ? g.recent : g.top ? [g.top] : [];
    patch(
      el.querySelector('[data-top]'),
      recent
        .map((c, i) => {
          const r = ((c.i * 37) % 31) - 15;
          const x = ((c.i * 53) % 21) - 10;
          const y = ((c.i * 29) % 15) - 7;
          const isTop = i === recent.length - 1;
          return `<div class="pile-card" style="--pr:${isTop ? r / 3 : r}deg;--px:${isTop ? 0 : x}px;--py:${isTop ? 0 : y}px">${cardHTML(c, { cls: 'big', color: isTop ? g.color : null })}</div>`;
        })
        .join(''),
    );
    felt.classList.remove('glow-r', 'glow-y', 'glow-g', 'glow-b');
    if (g.color) felt.classList.add(`glow-${g.color}`);
    el.querySelector('.discard').classList.toggle('rev', g.dir < 0);

    const cur = playerById(s, g.current);
    let msg;
    if (!g.inRoster) msg = 'Entraste a media mano: juegas en la siguiente.';
    else if (g.myTurn && g.pending) msg = `<b>Te tiraron +${g.pending}.</b> ${g.settings.stacking ? 'Responde con otro o roba.' : ''}`;
    else if (g.myTurn && g.drawnId != null) msg = '<b>Robaste una que sirve.</b> Tírala o pasa.';
    else if (g.myTurn) msg = '<b>¡Te toca!</b>';
    else msg = `Turno de <b>${esc(cur.name)}</b>${g.pending ? ` · debe +${g.pending}` : ''}`;
    patch(el.querySelector('[data-turn]'), `<span class="dot c-${g.color}"></span>${msg}`);
    patch(el.querySelector('[data-event]'), describe(g.event, s));

    const n = g.myHand.length;
    const btns = [];
    if (g.myTurn && g.pending) btns.push(`<button class="btn red" data-draw>Robar ${g.pending}</button>`);
    else if (g.myTurn && g.drawnId == null) btns.push(`<button class="btn" data-draw>Robar</button>`);
    if (g.myTurn && g.drawnId != null) btns.push(`<button class="btn" data-pass>Pasar</button>`);
    const mayCall = g.settings.callLast && g.inRoster && !g.declared.includes(me) && (n === 1 || (n === 2 && g.myTurn));
    if (mayCall) btns.push(`<button class="btn yellow ${g.exposed === me ? 'alert' : ''}" data-last>¡Última!</button>`);
    patch(el.querySelector('[data-mybtns]'), btns.join(''));

    const meP = playerById(s, me);
    patch(
      el.querySelector('[data-mebar]'),
      g.inRoster
        ? `<div class="t-plate me ${g.myTurn ? 'cur' : ''}">
             <span class="t-av">${spr(meP.avatar, 3)}</span>
             <span class="t-info"><span class="t-name">Tú</span><span class="t-count">${n} ${n === 1 ? 'carta' : 'cartas'}</span></span>
             ${g.myTurn ? '<span class="t-turn">Turno</span>' : ''}
           </div>
           ${n === 1 && g.declared.includes(me) ? '<span class="otag">¡Última!</span>' : ''}`
        : '<span class="small cream">Estás mirando esta mano.</span>',
    );

    const handEl = el.querySelector('[data-hand]');
    const html = g.myHand
      .map((c) => cardHTML(c, { cls: g.myTurn ? (c.ok ? 'ok' : 'no') : '', attrs: `data-card="${c.i}" role="button" tabindex="0"` }))
      .join('');
    const prevIds = this.handIds || new Set();
    if (handEl.innerHTML !== html) {
      handEl.innerHTML = html;
      this.layoutHand(el);
    }
    handEl.classList.toggle('my', g.myTurn);
    felt.classList.toggle('my-turn', g.myTurn);
    el.querySelector('.t-me')?.classList.toggle('my', g.myTurn);
    this.handIds = new Set(g.myHand.map((c) => c.i));

    if (fresh) this.animateEvent(el, g, me, prevIds);
    if (turnStarts) this.myTurnFx(el, g);

    if (this.picking != null && !g.myTurn) {
      this.picking = null;
      patch(el.querySelector('[data-picker]'), '');
    }
  },
};

// ---------------------------------------------------------------------------
// 3. Fin de mano y final
// ---------------------------------------------------------------------------

function standings(s, g) {
  const ids = Object.keys(g.totals).sort((a, b) => g.totals[b] - g.totals[a]);
  return ids
    .map((id, i) => {
      const p = playerById(s, id);
      const plus = g.result?.winner === id ? g.result.points : null;
      return `<div class="stand ${id === s.me ? 'me' : ''}">
        <span class="pos">${i + 1}</span>
        ${pfp(p.avatar, 2, { crown: i === 0 && g.totals[id] > 0 })}
        <span class="nm">${esc(p.name)}</span>
        <span class="plus">${plus != null ? `+${plus}` : ''}</span>
        <span class="total">${g.totals[id]}</span>
      </div>`;
    })
    .join('');
}

function leftovers(s, g) {
  return Object.entries(g.result?.left || {})
    .map(([id, cards]) => {
      const p = playerById(s, id);
      const pts = cards.reduce((t, c) => t + cardPoints(c), 0);
      return `<div class="left-row">
        <span class="row nowrap gap-s">${spr(p.avatar, 2)}<b>${esc(id === s.me ? 'Tú' : p.name)}</b></span>
        <div class="left-cards">${cards.map((c) => cardHTML(c, { cls: 'mini' })).join('') || '<span class="small muted">sin cartas</span>'}</div>
        <span class="pts-n">${pts}</span>
      </div>`;
    })
    .join('');
}

views.handEnd = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    const w = playerById(s, g.result.winner);
    const mine = g.result.winner === s.me;
    if (mine) sfx.fanfare();
    else sfx.score?.();
    el.innerHTML = `
      <div class="simple">
        <div class="box stack">
          <header class="game-head">
            ${spr(w.avatar, 3)}
            <div>
              <h2 class="game-title">${mine ? '¡Ganaste la mano!' : `${esc(w.name)} ganó la mano`}</h2>
              <p class="small muted">Mano ${g.hand} · +${g.result.points} puntos · se gana al llegar a ${g.settings.target}</p>
            </div>
          </header>
          <section class="set-group">
            <h4>Cartas que quedaron</h4>
            ${leftovers(s, g)}
          </section>
          <section class="lobby-players">
            <h4>Tabla general</h4>
            <div class="standings">${standings(s, g)}</div>
          </section>
          <div data-actions></div>
        </div>
      </div>`;
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-nexthand]')) {
        sfx.land();
        api.game('nextHand');
      }
    });
  },
  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    patch(
      el.querySelector('[data-actions]'),
      api.isHost()
        ? `<button class="btn green big block" data-nexthand>Siguiente mano</button>`
        : `<p class="center">Esperando a que <b>${esc(playerById(s, s.hostId).name)}</b> reparta la siguiente…</p>`,
    );
  },
};

views.final = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    const w = playerById(s, g.result.winner);
    const mine = g.result.winner === s.me;
    sfx.fanfare();
    confetti(2500);
    el.innerHTML = `
      <div class="simple">
        <div class="box stack">
          <header class="game-head">
            ${pfp(w.avatar, 3, { crown: true })}
            <div>
              <h2 class="game-title">${mine ? '¡Ganaste la partida!' : `¡${esc(w.name)} ganó la partida!`}</h2>
              <p class="small muted">${g.settings.target ? `Llegó a ${g.totals[g.result.winner]} puntos.` : 'Se quedó sin cartas primero.'}</p>
            </div>
          </header>
          ${Object.keys(g.result.left || {}).length ? `<section class="set-group"><h4>Cartas que quedaron</h4>${leftovers(s, g)}</section>` : ''}
          ${g.settings.target ? `<section class="lobby-players"><h4>Tabla final</h4><div class="standings">${standings(s, g)}</div></section>` : ''}
          <div data-actions></div>
        </div>
      </div>`;
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-again]')) {
        sfx.click();
        api.game('setup');
      }
      if (e.target.closest('[data-change]')) api.closeGame();
    });
  },
  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    patch(
      el.querySelector('[data-actions]'),
      api.isHost()
        ? `<button class="btn green big block" data-again>Otra partida</button><button class="link-btn" data-change>Cambiar de juego</button>`
        : `<p class="center">Esperando a que <b>${esc(playerById(s, s.hostId).name)}</b> decida qué sigue…</p>`,
    );
  },
};
