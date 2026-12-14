import { spr } from '../pixel.js';
import { sfx } from '../sfx.js';
import { esc, patch, pfp, playerById, toast, chatSection, wireChat, updateChat } from '../ui.js';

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
  { id: 'basta', name: 'Basta', desc: 'Una letra, muchas categorías. ¡El más rápido grita Basta!', art: ['hoja', 'lapiz'], color: '' },
];

export function mount(el, api) {
  el.innerHTML = `
    <div class="cols side">
      <div class="stack">
        <div class="box shadow stack">
          <div class="row between">
            <h2>Elige un juego</h2>
          </div>
          <p class="small muted" data-hint></p>
          <div class="carts" data-carts></div>
        </div>
        ${chatSection()}
      </div>
      ${inviteCard()}
    </div>`;
  wireInvite(el, api);
  wireChat(el, api);
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-game]');
    if (!c || c.disabled) return;
    if (!api.isHost()) {
      toast('Sólo quien tiene la corona elige el juego');
      return;
    }
    sfx.land();
    api.selectGame(c.dataset.game);
  });
}

export function update(api) {
  const el = document.getElementById('screen');
  const s = api.state;
  // Mientras Basta sea el único juego, el anfitrión entra directo a él
  // (por si la sala se creó sin juego o alguien cerró el juego).
  if (api.isHost() && !s.gameId && !update.asked) {
    update.asked = true;
    setTimeout(() => api.state && !api.state.gameId && api.isHost() && api.selectGame('basta'), 1500);
  }
  const host = playerById(s, s.hostId);
  updateInvite(el, api);
  updateChat(el, s);
  patch(
    el.querySelector('[data-hint]'),
    api.isHost()
      ? 'Tú tienes la corona: escoge a qué juegan.'
      : `Esperando a que <b>${esc(host.name)}</b> escoja el juego…`,
  );
  patch(
    el.querySelector('[data-carts]'),
    GAMES.map(
      (g) => `<button class="cart ${g.color}" data-game="${g.id}" ${api.isHost() ? '' : 'aria-disabled="true"'}>
        <div class="notch"></div>
        <div class="label">
          <div class="row center gap-s">${g.art.map((a) => spr(a, 3)).join('')}</div>
          <h3>${g.name}</h3>
          <p>${g.desc}</p>
        </div>
      </button>`,
    ).join('') +
      [1, 2]
        .map(
          () => `<button class="cart locked" disabled>
        <div class="notch"></div>
        <div class="label">
          ${spr('candado', 3)}
          <h3>???</h3>
          <p>Próximamente</p>
        </div>
      </button>`,
        )
        .join(''),
  );
}
