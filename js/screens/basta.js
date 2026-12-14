import { spr, confetti } from '../pixel.js';
import { sfx } from '../sfx.js';
import { esc, patch, pfp, playerById, toast, chatSection, wireChat, updateChat } from '../ui.js';
import { inviteCard, wireInvite, updateInvite } from './lobby.js';

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const PHASE_GROUP = {
  setup: 'setup',
  spin: 'spin',
  writing: 'play',
  stopping: 'play',
  locking: 'play',
  review: 'review',
  results: 'results',
  final: 'final',
};

export function key(api) {
  const g = api.state.game;
  const grp = PHASE_GROUP[g.phase] || 'setup';
  return `basta:${grp}:${grp === 'setup' || grp === 'final' ? '' : g.round}`;
}

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-̂̄-ͯ]/g, '')
    .normalize('NFC')
    .replace(/[^a-zñ0-9 ]/g, '')
    .trim();
}

const startsOk = (text, letter) => norm(text)[0] === letter?.toLowerCase();

function fmt(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

let views = {};
let active = null;
let timers = [];
function every(ms, fn) {
  const id = setInterval(fn, ms);
  timers.push(() => clearInterval(id));
}
function after(ms, fn) {
  const id = setTimeout(fn, ms);
  timers.push(() => clearTimeout(id));
}

export function mount(el, api) {
  const grp = PHASE_GROUP[api.state.game.phase] || 'setup';
  active = views[grp];
  active.mount(el, api);
}

export function update(api) {
  active?.update?.(api);
}

export function unmount() {
  timers.forEach((f) => f());
  timers = [];
  active?.unmount?.();
  active = null;
}

function roundLabel(g) {
  return `Ronda ${g.round} de ${g.settings.rounds}`;
}

// ---------------------------------------------------------------------------
// 1. Configuración
// ---------------------------------------------------------------------------

const PRESETS = {
  Clásico: ['Nombre', 'Apellido', 'País o ciudad', 'Animal', 'Fruta o verdura', 'Color', 'Cosa'],
  Antojitos: ['Comida', 'Bebida', 'Postre', 'Fruta o verdura', 'Marca', 'Restaurante o puesto'],
  Cultura: ['Película o serie', 'Cantante o banda', 'Canción', 'Famoso', 'Personaje ficticio', 'Videojuego'],
  'Sin filtro': ['Insulto bonito', 'Excusa para no ir', 'Algo que da pena', 'Apodo', 'Lugar para una cita', 'Cosa en tu cajón'],
};

views.setup = {
  mount(el, api) {
    el.innerHTML = `
      <div class="cols side">
        <div class="stack">
          <div class="box plum shadow">
            <div class="row nowrap" style="gap:calc(var(--u)*4)">
              ${spr('hoja', 4, 'bob')}
              <div class="grow">
                <h2 style="color:var(--yellow);font-size:calc(var(--u)*10)">BASTA</h2>
                <p class="small">El juego de la libreta, ahora a distancia.</p>
              </div>
            </div>
            <ol class="small" style="margin:calc(var(--u)*4) 0 0;padding-left:calc(var(--u)*6);display:grid;gap:calc(var(--u)*1.5)">
              <li>Sale una letra al azar.</li>
              <li>Escribe una palabra con esa letra en cada categoría.</li>
              <li>Cuando llenes todo, <b style="color:var(--yellow)">¡grita BASTA!</b> Los demás tienen unos segundos para terminar.</li>
              <li>Se revisa entre todos: <b>100</b> si nadie más la puso, <b>50</b> si se repite, <b>0</b> si no vale.</li>
            </ol>
          </div>

          <div class="box shadow stack">
            <div class="row between"><h3>Reglas de la casa</h3><span class="small muted" data-who-edits></span></div>

            <div>
              <span class="lbl">Categorías</span>
              <div class="chips" data-cats></div>
              <form class="row nowrap" data-add-cat style="margin-top:calc(var(--u)*3)" autocomplete="off">
                <input class="field grow" name="c" maxlength="24" placeholder="Nueva categoría…" aria-label="Nueva categoría">
                <button class="btn teal small" type="submit">Agregar</button>
              </form>
              <div class="row gap-s" data-presets style="margin-top:calc(var(--u)*2)">
                <span class="tiny muted display">Listas:</span>
                ${Object.keys(PRESETS).map((k) => `<button class="btn small" data-preset="${esc(k)}">${esc(k)}</button>`).join('')}
              </div>
            </div>

            <div class="cols c2" style="gap:calc(var(--u)*4)">
              <div><span class="lbl">Rondas</span><div class="seg" data-seg="rounds"></div></div>
              <div><span class="lbl">Tiempo por ronda</span><div class="seg" data-seg="timeLimit"></div></div>
            </div>
            <div><span class="lbl">Segundos de gracia después del ¡Basta!</span><div class="seg" data-seg="stopSeconds"></div></div>

            <div>
              <span class="lbl">Letras en la tómbola <span class="muted" style="font-weight:400">(toca para quitar o poner)</span></span>
              <div class="letters" data-letters></div>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="box shadow stack center" data-start></div>
          ${inviteCard()}
          ${chatSection()}
        </div>
      </div>`;
    wireInvite(el, api);
    wireChat(el, api);

    const send = (patchObj) => {
      sfx.click();
      api.game('settings', { ...api.state.game.settings, ...patchObj });
    };

    el.querySelector('[data-add-cat]').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = e.target.c.value.trim();
      if (!v) return;
      const cats = api.state.game.settings.categories;
      if (cats.length >= 12) return toast('Máximo 12 categorías', 'err');
      if (cats.some((c) => norm(c) === norm(v))) return toast('Esa ya está', 'err');
      send({ categories: [...cats, v] });
      e.target.c.value = '';
    });

    el.addEventListener('click', (e) => {
      const t = e.target;
      const rm = t.closest('[data-rm]');
      if (rm && api.isHost()) {
        const cats = api.state.game.settings.categories.filter((_, i) => i !== Number(rm.dataset.rm));
        if (cats.length < 2) return toast('Deja al menos 2 categorías', 'err');
        return send({ categories: cats });
      }
      const pr = t.closest('[data-preset]');
      if (pr && api.isHost()) return send({ categories: PRESETS[pr.dataset.preset].slice() });
      const sg = t.closest('[data-val]');
      if (sg && api.isHost()) return send({ [sg.closest('[data-seg]').dataset.seg]: Number(sg.dataset.val) });
      const lt = t.closest('[data-letter]');
      if (lt && api.isHost()) {
        const ex = new Set(api.state.game.settings.excluded);
        const l = lt.dataset.letter;
        ex.has(l) ? ex.delete(l) : ex.add(l);
        if (api.state.game.alphabet.length - ex.size < 5) return toast('Deja al menos 5 letras', 'err');
        return send({ excluded: [...ex] });
      }
      if (t.closest('[data-go]')) {
        sfx.land();
        api.game('start');
      }
      if (t.closest('[data-change]')) api.closeGame();
    });
  },

  update(api) {
    const el = document.getElementById('screen');
    const s = api.state;
    const g = s.game;
    const host = api.isHost();
    const st = g.settings;
    updateInvite(el, api);
    updateChat(el, s);

    patch(el.querySelector('[data-who-edits]'), host ? 'Tú decides' : `Las decide ${esc(playerById(s, s.hostId).name)}`);
    patch(
      el.querySelector('[data-cats]'),
      st.categories.map((c, i) => `<span class="chip">${esc(c)}${host ? `<button data-rm="${i}" aria-label="Quitar ${esc(c)}">x</button>` : ''}</span>`).join(''),
    );
    el.querySelector('[data-add-cat]').hidden = !host;
    el.querySelector('[data-presets]').hidden = !host;

    const seg = (name, opts) =>
      patch(
        el.querySelector(`[data-seg="${name}"]`),
        opts.map(([v, label]) => `<button data-val="${v}" aria-pressed="${st[name] === v}" ${host ? '' : 'disabled'}>${label}</button>`).join(''),
      );
    seg('rounds', [[3, '3'], [5, '5'], [7, '7'], [10, '10']]);
    seg('timeLimit', [[0, 'Sin límite'], [60, '1 min'], [90, '1:30'], [120, '2 min'], [180, '3 min']]);
    seg('stopSeconds', [[3, '3 s'], [5, '5 s'], [10, '10 s']]);

    patch(
      el.querySelector('[data-letters]'),
      g.alphabet
        .map((l) => `<button data-letter="${l}" class="${st.excluded.includes(l) ? 'off' : ''}" ${host ? '' : 'disabled'} aria-pressed="${!st.excluded.includes(l)}">${l}</button>`)
        .join(''),
    );

    const online = s.players.filter((p) => p.online).length;
    patch(
      el.querySelector('[data-start]'),
      host
        ? `${spr('lapiz', 4, 'bob')}
           <p>${online < 2 ? 'Puedes empezar solo para probar, pero es mejor con la banda.' : `¡Ya son ${online}! Cuando quieras.`}</p>
           <button class="btn green big block" data-go>¡A jugar!</button>
           <button class="btn small block" data-change>Cambiar de juego</button>`
        : `${spr('reloj', 4, 'bob')}
           <p>Esperando a que <b>${esc(playerById(s, s.hostId).name)}</b> arranque la partida…</p>`,
    );
  },
};

// ---------------------------------------------------------------------------
// 2. Tómbola de letras
// ---------------------------------------------------------------------------

views.spin = {
  mount(el, api) {
    const g = api.state.game;
    el.innerHTML = `
      <div class="spin-stage">
        <div class="outline-text display" style="font-size:calc(var(--u)*6)">${roundLabel(g)}</div>
        <div class="box plum shadow" style="padding:calc(var(--u)*6)">
          <div class="reel-lights" data-lights>${'<i></i>'.repeat(7)}</div>
          <div class="reel" style="margin:calc(var(--u)*4) auto"><div class="letter-tile" data-tile><span>?</span></div></div>
          <div class="reel-lights" data-lights>${'<i></i>'.repeat(7)}</div>
        </div>
        <div class="outline-text display" data-caption>Girando la tómbola…</div>
        <div class="row center">${g.roster.map((id) => pfp(playerById(api.state, id).avatar, 3)).join('')}</div>
      </div>`;

    const tile = el.querySelector('[data-tile]');
    const span = tile.querySelector('span');
    const pool = g.alphabet.filter((l) => !g.settings.excluded.includes(l));
    const lights = [...el.querySelectorAll('[data-lights] i')];
    let step = 0;
    let delay = 55;
    let last = '';
    const spinOnce = () => {
      const left = api.remaining(g.endsAt) ?? 0;
      if (left <= 450) {
        span.textContent = g.letter;
        tile.classList.add('landed');
        lights.forEach((l) => l.classList.add('on'));
        patch(el.querySelector('[data-caption]'), `¡Letra <span style="color:var(--yellow)">${g.letter}</span>!`);
        sfx.land();
        return;
      }
      let l;
      do l = pool[Math.floor(Math.random() * pool.length)];
      while (l === last && pool.length > 1);
      last = l;
      span.textContent = l;
      sfx.reel();
      lights.forEach((li, i) => li.classList.toggle('on', (i + step) % 2 === 0));
      step++;
      delay = left < 1400 ? Math.min(260, delay * 1.35) : delay;
      after(delay, spinOnce);
    };
    spinOnce();
  },
};

// ---------------------------------------------------------------------------
// 3. A escribir
// ---------------------------------------------------------------------------

views.play = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    const me = s.me;
    const playing = g.roster.includes(me);
    this.answers = (g.mine || g.settings.categories.map(() => '')).slice();
    this.lastPhase = null;
    this.lastCount = null;
    this.sendTimer = null;

    el.innerHTML = `
      <div class="stack" data-play>
        <div class="box plum shadow round-head">
          <div class="letter-tile sm"><span>${g.letter}</span></div>
          <div class="info">
            <div class="k">${roundLabel(g)}</div>
            <div class="v">Con la <span style="color:var(--yellow)">${g.letter}</span></div>
          </div>
          <div class="timer" data-timer></div>
        </div>

        <div class="box night tight"><div class="racers" data-racers></div></div>

        <div class="stop-banner" data-banner></div>

        ${
          playing
            ? `<div class="box notebook shadow">
                 <form class="sheet-form" data-sheet autocomplete="off" spellcheck="false">
                   ${g.settings.categories
                     .map(
                       (c, i) => `<div class="cat" data-cat="${i}">
                          <label class="cat-lbl" for="c${i}"><span>${esc(c)}</span><span class="state" data-state></span></label>
                          <input class="field" id="c${i}" data-i="${i}" maxlength="40" value="${esc(this.answers[i] || '')}" placeholder="${g.letter}…" autocapitalize="sentences" autocomplete="off" autocorrect="off" enterkeyhint="next">
                        </div>`,
                     )
                     .join('')}
                 </form>
               </div>
               <div class="basta-dock"><button class="btn red basta-btn" data-basta disabled>¡BASTA!<small data-left></small></button></div>`
            : `<div class="box shadow center stack">${spr('reloj', 4)}<p>Llegaste a media ronda: esta te toca verla desde la banca. Entras en la siguiente.</p></div>`
        }
      </div>
      <div data-overlay></div>`;

    if (playing) {
      const form = el.querySelector('[data-sheet]');
      form.addEventListener('input', (e) => {
        const i = Number(e.target.dataset.i);
        this.answers[i] = e.target.value;
        this.refreshCells(api);
        this.queueSend(api);
      });
      form.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const i = Number(e.target.dataset.i);
        const next = form.querySelector(`[data-i="${i + 1}"]`) || form.querySelector('[data-i]:not([value])');
        if (next) next.focus();
        else e.target.blur();
      });
      form.addEventListener('submit', (e) => e.preventDefault());
      el.querySelector('[data-basta]').addEventListener('click', () => {
        if (!this.answers.every((a) => a.trim())) return;
        sfx.basta();
        api.game('basta', this.answers);
      });
      this.refreshCells(api);
      // enfoca el primer campo vacío en escritorio
      if (window.innerWidth >= 900) {
        const first = this.answers.findIndex((a) => !a.trim());
        form.querySelector(`[data-i="${first < 0 ? 0 : first}"]`)?.focus();
      }
    }

    every(200, () => this.tick(api));
  },

  queueSend(api) {
    const phase = api.state.game.phase;
    clearTimeout(this.sendTimer);
    if (phase === 'stopping' || phase === 'locking') {
      api.game('draft', this.answers);
    } else {
      this.sendTimer = setTimeout(() => api.game('draft', this.answers), 280);
    }
  },

  refreshCells(api) {
    const el = document.getElementById('screen');
    const g = api.state.game;
    let filled = 0;
    el.querySelectorAll('[data-cat]').forEach((c) => {
      const i = Number(c.dataset.cat);
      const v = (this.answers[i] || '').trim();
      const good = v && startsOk(v, g.letter);
      const bad = v && !good;
      if (v) filled++;
      c.classList.toggle('good', !!good);
      c.classList.toggle('bad', !!bad);
      patch(c.querySelector('[data-state]'), good ? spr('palomita', 2) : bad ? `<span class="warn">no empieza con ${g.letter}</span>` : '');
    });
    const btn = el.querySelector('[data-basta]');
    if (btn) {
      const left = g.settings.categories.length - filled;
      const canShout = left === 0 && g.phase === 'writing';
      btn.disabled = !canShout;
      btn.classList.toggle('ready', canShout);
      patch(
        el.querySelector('[data-left]'),
        g.phase !== 'writing' ? 'Alguien ya gritó' : left === 0 ? '¡Todo listo, grítalo!' : `Te falta${left === 1 ? '' : 'n'} ${left}`,
      );
    }
  },

  tick(api) {
    const g = api.state.game;
    const el = document.getElementById('screen');
    const t = el.querySelector('[data-timer]');
    if (!t) return;
    const left = api.remaining(g.endsAt);
    if (g.phase === 'writing' && left != null) {
      patch(t, `${spr('reloj', 2)}<span>${fmt(left)}</span>`);
      t.classList.toggle('hurry', left < 10000);
    } else {
      patch(t, '');
      t.classList.remove('hurry');
    }
    if (g.phase === 'stopping') {
      const n = Math.max(0, Math.ceil(left / 1000));
      const c = el.querySelector('[data-count]');
      if (c) patch(c, String(n));
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n > 0) sfx.count(n);
      }
    }
  },

  update(api) {
    const s = api.state;
    const g = s.game;
    const el = document.getElementById('screen');

    // Barras de progreso de cada quien
    patch(
      el.querySelector('[data-racers]'),
      g.roster
        .map((id) => {
          const p = playerById(s, id);
          const n = g.progress?.[id] || 0;
          const total = g.settings.categories.length;
          return `<div class="racer">${pfp(p.avatar, 2)}<span class="nm">${esc(id === s.me ? 'Tú' : p.name)}</span>
            <div class="bar ${n === total ? 'full' : ''}">${Array.from({ length: total }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div></div>`;
        })
        .join(''),
    );

    if (g.phase !== this.lastPhase) {
      const prev = this.lastPhase;
      this.lastPhase = g.phase;
      if (g.phase === 'stopping') this.onStop(api, prev);
      if (g.phase === 'locking') this.onLock(api);
    }
    this.refreshCells(api);
  },

  onStop(api, prev) {
    const s = api.state;
    const g = s.game;
    const el = document.getElementById('screen');
    const who = g.bastaBy ? playerById(s, g.bastaBy) : null;
    const mine = g.bastaBy === s.me;
    if (prev === 'writing' || prev === null) {
      if (!mine) sfx.basta();
      const ov = el.querySelector('[data-overlay]');
      ov.innerHTML = `<div class="overlay"><div class="shout box shadow">
          <div class="big">¡BASTA!</div>
          <div class="row center" style="margin-top:calc(var(--u)*3)">
            ${who ? `${pfp(who.avatar, 3)}<span class="display">${mine ? 'Lo gritaste tú' : `Lo gritó ${esc(who.name)}`}</span>` : `${spr('reloj', 3)}<span class="display">¡Se acabó el tiempo!</span>`}
          </div></div></div>`;
      el.querySelector('[data-play]').classList.add('shake');
      after(1300, () => (ov.innerHTML = ''));
    }
    patch(
      el.querySelector('[data-banner]'),
      `<div class="box plum shadow">
        <div class="row nowrap">${who ? pfp(who.avatar, 2) : spr('reloj', 2)}
          <div><div class="display" style="color:var(--yellow)">¡BASTA!</div>
          <div class="small">${mine ? 'Los demás tienen unos segundos…' : '¡Rápido, termina lo que puedas!'}</div></div></div>
        <div class="count" data-count></div>
      </div>`,
    );
    this.queueSend(api);
  },

  onLock(api) {
    const el = document.getElementById('screen');
    el.querySelectorAll('[data-i]').forEach((i) => {
      i.disabled = true;
      i.blur();
    });
    api.game('draft', this.answers);
    sfx.lock();
    patch(
      el.querySelector('[data-banner]'),
      `<div class="box plum shadow"><div class="row nowrap">${spr('lapiz', 2)}<div class="display">¡Lápices abajo!</div></div><div class="dots"><i></i><i></i><i></i></div></div>`,
    );
  },

  unmount() {
    clearTimeout(this.sendTimer);
  },
};

// ---------------------------------------------------------------------------
// 4. Revisión entre todos
// ---------------------------------------------------------------------------

function cellBadge(c) {
  if (c.status === 'empty') return `<span class="pts p0">0</span>`;
  if (c.status !== 'ok') return `<span class="pts p0">0</span>`;
  return c.dup ? `<span class="pts p50">50</span>` : `<span class="pts">100</span>`;
}

views.review = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    el.innerHTML = `
      <div class="stack">
        <div class="box plum shadow round-head">
          <div class="letter-tile sm"><span>${g.letter}</span></div>
          <div class="info">
            <div class="k">${roundLabel(g)}</div>
            <div class="v">¡A revisar!</div>
            <p class="small" style="margin-top:var(--u)">¿Alguien se la sacó de la manga? Márcala con ${spr('tache', 1)}. Si la mayoría vota, no cuenta.</p>
          </div>
        </div>
        <div class="box tight legend">
          <span><span class="pts">100</span> nadie más la puso</span>
          <span><span class="pts p50">50</span> repetida</span>
          <span><span class="pts p0">0</span> vacía o no vale</span>
        </div>
        <div class="review-grid" data-grid></div>
        <div class="ready-dock"><div class="box plum shadow" data-dock></div></div>
      </div>`;

    el.addEventListener('click', (e) => {
      const v = e.target.closest('[data-vote]');
      if (v) {
        sfx.vote();
        const [cat, target] = v.dataset.vote.split('|');
        api.game('vote', { cat: Number(cat), target });
      }
      if (e.target.closest('[data-ready]')) {
        sfx.click();
        api.game('ready');
      }
      if (e.target.closest('[data-force]')) {
        sfx.click();
        api.game('force');
      }
    });
  },

  update(api) {
    const s = api.state;
    const g = s.game;
    const el = document.getElementById('screen');
    const me = s.me;
    const inRoster = g.roster.includes(me);

    patch(
      el.querySelector('[data-grid]'),
      g.settings.categories
        .map((cat, i) => {
          const rows = g.roster
            .map((pid) => {
              const p = playerById(s, pid);
              const c = g.cells[pid][i];
              const voted = c.votes.includes(me);
              const canVote = inRoster && pid !== me && c.status !== 'empty' && c.status !== 'letter';
              const reason =
                c.status === 'empty' ? 'sin respuesta' : c.status === 'letter' ? `no empieza con ${g.letter}` : c.status === 'voted' ? 'la banda dijo que no' : '';
              return `<div class="ans ${c.status === 'empty' ? 'empty' : ''} ${c.status === 'voted' || c.status === 'letter' ? 'rejected' : ''} ${pid === me ? 'mine' : ''}">
                ${pfp(p.avatar, 2)}
                <div><span class="txt">${c.text ? esc(c.text) : '—'}</span><span class="who">${esc(pid === me ? 'Tú' : p.name)}${reason ? ` · ${reason}` : ''}</span></div>
                ${cellBadge(c)}
                <button class="vote" data-vote="${i}|${pid}" aria-pressed="${voted}" ${canVote ? '' : 'disabled'} title="No vale">${spr('tache', 1)}${c.votes.length || ''}</button>
              </div>`;
            })
            .join('');
          return `<div class="box shadow rev-cat"><h3>${esc(cat)}</h3>${rows}</div>`;
        })
        .join(''),
    );

    const ready = new Set(g.ready);
    const amReady = ready.has(me);
    const waiting = g.roster.filter((id) => playerById(s, id).online && !ready.has(id)).length;
    patch(
      el.querySelector('[data-dock]'),
      `<div class="ready-faces">${g.roster.map((id) => `<span class="pfp ${ready.has(id) ? 'on' : ''}" title="${esc(playerById(s, id).name)}">${spr(playerById(s, id).avatar, 2)}</span>`).join('')}</div>
       <span class="small">${waiting === 0 ? 'Calificando…' : `Faltan ${waiting} por dar el visto bueno`}</span>
       <div class="row gap-s">
         ${api.isHost() ? `<button class="btn small" data-force>Calificar ya</button>` : ''}
         ${inRoster ? `<button class="btn ${amReady ? 'yellow' : 'green'}" data-ready>${amReady ? 'Esperar, sigo viendo' : '¡Listo!'}</button>` : ''}
       </div>`,
    );
  },
};

// ---------------------------------------------------------------------------
// 5. Resultados de la ronda
// ---------------------------------------------------------------------------

function standings(api, { showPlus = true } = {}) {
  const s = api.state;
  const g = s.game;
  const ids = Object.keys(g.totals).sort((a, b) => g.totals[b] - g.totals[a]);
  let pos = 0;
  let prevScore = null;
  return ids
    .map((id, i) => {
      if (g.totals[id] !== prevScore) pos = i + 1;
      prevScore = g.totals[id];
      const p = playerById(s, id);
      const plus = g.roundPoints?.[id];
      return `<div class="stand ${id === s.me ? 'me' : ''}">
        <span class="pos">${pos}</span>
        ${pfp(p.avatar, 2, { crown: pos === 1 && g.totals[id] > 0 })}
        <span class="nm">${esc(p.name)}</span>
        <span class="plus">${showPlus && plus != null ? `+${plus}` : ''}</span>
        <span class="total" data-total="${id}">${g.totals[id]}</span>
      </div>`;
    })
    .join('');
}

views.results = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    const last = g.round >= g.settings.rounds;
    el.innerHTML = `
      <div class="stack">
        <div class="box plum shadow round-head">
          <div class="letter-tile sm"><span>${g.letter}</span></div>
          <div class="info"><div class="k">${roundLabel(g)}</div><div class="v">Así quedó la hoja</div></div>
        </div>
        <div class="box notebook shadow" style="padding-left:calc(var(--u)*12)">
          <div class="table-wrap">
            <table class="score-table">
              <thead><tr><th>Quién</th>${g.settings.categories.map((c) => `<th>${esc(c)}</th>`).join('')}<th class="tot">Ronda</th></tr></thead>
              <tbody>
                ${g.roster
                  .map((pid) => {
                    const p = playerById(s, pid);
                    return `<tr>
                      <td><span class="who">${pfp(p.avatar, 2)}${esc(pid === s.me ? 'Tú' : p.name)}</span></td>
                      ${g.cells[pid]
                        .map((c) => `<td class="cell"><span class="t ${c.status === 'voted' || c.status === 'letter' ? 'x' : ''}">${c.text ? esc(c.text) : '—'}</span>${cellBadge(c)}</td>`)
                        .join('')}
                      <td class="tot">${g.roundPoints[pid]}</td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="cols side">
          <div class="box shadow stack">
            <h3>Tabla general</h3>
            <div class="standings">${standings(api)}</div>
            <div data-next></div>
          </div>
          ${chatSection()}
        </div>
      </div>`;
    wireChat(el, api);
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-nextround]')) {
        sfx.click();
        api.game('next');
      }
    });
    // Cascada de sonidos de puntos
    const n = Math.min(8, g.roster.length * 2);
    for (let i = 0; i < n; i++) after(120 * i, () => sfx.score(i));
    this.last = last;
  },

  update(api) {
    const s = api.state;
    const el = document.getElementById('screen');
    updateChat(el, s);
    patch(
      el.querySelector('[data-next]'),
      api.isHost()
        ? `<button class="btn ${this.last ? 'yellow' : 'green'} big block" data-nextround>${this.last ? '¡Ver quién ganó!' : 'Siguiente ronda'}</button>`
        : `<p class="small center muted">Esperando a que ${esc(playerById(s, s.hostId).name)} siga…</p>`,
    );
  },
};

// ---------------------------------------------------------------------------
// 6. Final: podio
// ---------------------------------------------------------------------------

views.final = {
  mount(el, api) {
    const s = api.state;
    const g = s.game;
    const ids = Object.keys(g.totals).sort((a, b) => g.totals[b] - g.totals[a]);
    const top = ids.slice(0, 3);
    const order = [top[1], top[0], top[2]];
    const cls = ['s2', 's1', 's3'];
    const nums = ['2', '1', '3'];
    const winner = playerById(s, top[0]);

    el.innerHTML = `
      <div class="stack">
        <div class="center">
          <div class="logo" style="font-size:calc(var(--u)*12)">¡${esc(winner.name)} gana!</div>
        </div>
        <div class="podium">
          ${order
            .map((id, i) =>
              id
                ? `<div class="step ${cls[i]}">
                    ${i === 1 ? spr('corona', 3, 'bob') : ''}
                    ${spr(playerById(s, id).avatar, i === 1 ? 5 : 4)}
                    <span class="nm">${esc(playerById(s, id).name)}</span>
                    <span class="pts-label">${g.totals[id]} pts</span>
                    <div class="block">${nums[i]}</div>
                  </div>`
                : '',
            )
            .join('')}
        </div>
        <div class="cols c2">
          <div class="box shadow stack">
            <h3>Tabla final</h3>
            <div class="standings">${standings(api, { showPlus: false })}</div>
            <div data-actions></div>
          </div>
          <div class="box shadow stack">
            <h3>Ronda por ronda</h3>
            <div class="table-wrap">
              <table class="score-table">
                <thead><tr><th>Quién</th>${g.history.map((h) => `<th>${h.letter}</th>`).join('')}<th class="tot">Total</th></tr></thead>
                <tbody>${ids
                  .map(
                    (id) => `<tr><td><span class="who">${pfp(playerById(s, id).avatar, 2)}${esc(playerById(s, id).name)}</span></td>
                      ${g.history.map((h) => `<td>${h.roundPoints[id] ?? '—'}</td>`).join('')}
                      <td class="tot">${g.totals[id]}</td></tr>`,
                  )
                  .join('')}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>`;
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-again]')) api.game('setup');
      if (e.target.closest('[data-change]')) api.closeGame();
    });
    sfx.fanfare();
    confetti(5000);
  },

  update(api) {
    const s = api.state;
    const el = document.getElementById('screen');
    patch(
      el.querySelector('[data-actions]'),
      api.isHost()
        ? `<button class="btn green big block" data-again>Otra partida</button><button class="btn small block" data-change>Cambiar de juego</button>`
        : `<p class="small center muted">${esc(playerById(s, s.hostId).name)} decide qué sigue…</p>`,
    );
  },
};
