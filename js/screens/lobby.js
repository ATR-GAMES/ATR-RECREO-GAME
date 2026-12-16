import { spr } from '../pixel.js?v=89ccc59';
import { sfx } from '../sfx.js?v=89ccc59';
import { esc, patch, pfp, playerById, toast, playerCards, onlineLabel } from '../ui.js?v=89ccc59';

export function playersList(api) {
  const s = api.state;
  return s.players
    .slice()
    .sort((a, b) => Number(b.online) - Number(a.online))
    .map(
      (p) => `<div class="player ${p.id === s.me ? 'me' : ''} ${p.online ? '' : 'off'}">
        ${pfp(p.avatar, 2, { crown: p.id === s.hostId })}
        <span class="name">${esc(p.name)}</span>
        ${p.id === s.me ? '<span class="badge">Tú</span>' : ''}
        <span class="dot ${p.online ? '' : 'off'}" title="${p.online ? 'Conectado' : 'Desconectado'}"></span>
      </div>`,
    )
    .join('');
}

export function inviteCard() {
  return `
    <div class="box shadow stack">
      <div class="row between">
        <h3>Jugadores</h3>
        <span class="small muted" data-count></span>
      </div>
      <div class="players" data-players></div>
      <div class="divider"></div>
      <p class="small">Pásales este enlace para que entren directo:</p>
      <div class="row nowrap">
        <input class="field small grow" data-link readonly aria-label="Enlace de invitación">
        <button class="btn yellow small" data-copy>Copiar</button>
      </div>
      <button class="btn small block" data-share hidden>Compartir…</button>
    </div>`;
}

export function wireInvite(el, api) {
  el.querySelector('[data-copy]')?.addEventListener('click', async () => {
    const link = api.inviteLink();
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const i = el.querySelector('[data-link]');
      i.select();
      document.execCommand('copy');
    }
    sfx.pop();
    toast('¡Enlace copiado! Mándaselo a tus amigos');
  });
  const share = el.querySelector('[data-share]');
  if (share && navigator.share) {
    share.hidden = false;
    share.addEventListener('click', () => navigator.share({ title: 'Recreo', text: `¡Vente a jugar! Sala ${api.state.code}`, url: api.inviteLink() }).catch(() => {}));
  }
}

export function updateInvite(el, api) {
  const s = api.state;
  patch(el.querySelector('[data-players]'), playersList(api));
  const online = s.players.filter((p) => p.online).length;
  patch(el.querySelector('[data-count]'), `${online} conectad${online === 1 ? 'o' : 'os'}`);
  const link = el.querySelector('[data-link]');
  if (link && link.value !== api.inviteLink()) link.value = api.inviteLink();
}

const GAMES = [
  { id: 'basta', name: 'Basta', icon: 'hoja', desc: 'Sale una letra y escribes una palabra por categoría.', players: '1 a 16 jugadores' },
  { id: 'ocho', name: 'Ocho Loco', icon: 'cartas', desc: 'Juega cartas del mismo color o número y quédate sin cartas.', players: '2 a 4 jugadores' },
  { id: 'naval', name: 'Guerra naval', icon: 'barco', desc: 'Esconde tu flota y hunde la del otro disparando a ciegas.', players: '2 jugadores' },
];

export function mount(el, api) {
  el.innerHTML = `
    <div class="simple">
      <div class="box stack">
        <header class="game-head">
          <div>
            <h2 class="game-title">Elige un juego</h2>
            <p class="small muted" data-hint></p>
          </div>
        </header>

        <div class="game-pick" data-games></div>

        <section class="lobby-players">
          <div class="set-head"><h4>Jugadores</h4><span class="muted small" data-pcount></span></div>
          <div class="pgrid" data-pgrid></div>
        </section>

        <div class="row nowrap">
          <input class="field small grow" data-link readonly aria-label="Enlace de invitación">
          <button class="btn yellow small" data-copy>Copiar enlace</button>
        </div>
      </div>
    </div>`;
  wireInvite(el, api);
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-game]');
    if (!c) return;
    if (!api.isHost()) {
      toast('Sólo el anfitrión elige el juego');
      return;
    }
    sfx.land();
    api.selectGame(c.dataset.game);
  });
}

export function update(api) {
  const el = document.getElementById('screen');
  const s = api.state;
  const host = playerById(s, s.hostId);
  updateInvite(el, api);
  patch(el.querySelector('[data-pcount]'), onlineLabel(s));
  patch(el.querySelector('[data-pgrid]'), playerCards(s));
  patch(
    el.querySelector('[data-hint]'),
    api.isHost() ? 'Toca un juego para empezar.' : `Esperando a que <b>${esc(host.name)}</b> elija el juego…`,
  );
  patch(
    el.querySelector('[data-games]'),
    GAMES.map(
      (g) => `<button class="game-card" data-game="${g.id}" ${api.isHost() ? '' : 'aria-disabled="true"'}>
        ${spr(g.icon, 4)}
        <span class="gname">${g.name}</span>
        <span class="gdesc">${g.desc}</span>
        <span class="gmeta">${g.players}</span>
      </button>`,
    ).join(''),
  );
}
