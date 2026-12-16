import { spr } from './pixel.js?v=89ccc59';
import { sfx } from './sfx.js?v=89ccc59';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Reemplaza el contenido sólo si cambió (evita parpadeos y pérdida de foco).
export function patch(el, html) {
  if (!el) return;
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

export function $(sel, root = document) {
  return root.querySelector(sel);
}

export function toast(msg, kind = '') {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

export function pfp(avatar, scale = 3, { crown = false } = {}) {
  return `<span class="pfp">${crown ? spr('corona', Math.max(1, scale - 1), 'crown') : ''}${spr(avatar, scale)}</span>`;
}

export function playerById(state, id) {
  return state.players.find((p) => p.id === id) || { id, name: '¿?', avatar: 'fantasma', online: false };
}

export function chatBox(state) {
  const msgs = state.chat || [];
  const log = msgs.length
    ? msgs
        .map((m) => {
          const p = playerById(state, m.pid);
          return `<div class="m">${spr(p.avatar, 1)}<div><b>${esc(p.name)}:</b> ${esc(m.text)}</div></div>`;
        })
        .join('')
    : '<div class="empty">El pizarrón está limpio. Escribe algo…</div>';
  return log;
}

export function chatSection() {
  return `
    <div class="box shadow">
      <h3 class="row gap-s" style="margin-bottom:calc(var(--u)*3)">Pizarrón</h3>
      <div class="chat-log" data-chat-log></div>
      <form class="chat-form" data-chat-form autocomplete="off">
        <input class="field" name="t" maxlength="140" placeholder="Escribe un mensaje…" aria-label="Mensaje">
        <button class="btn teal small" type="submit">Enviar</button>
      </form>
    </div>`;
}

export function wireChat(root, api) {
  const form = root.querySelector('[data-chat-form]');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = form.t.value.trim();
    if (!v) return;
    api.chat(v);
    form.t.value = '';
  });
}

export function updateChat(root, state) {
  const log = root.querySelector('[data-chat-log]');
  if (!log) return;
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  patch(log, chatBox(state));
  if (atBottom || !log._scrolled) {
    log.scrollTop = log.scrollHeight;
    log._scrolled = true;
  }
}

// Tarjetas de jugadores de la sala (anfitrión primero), con lugares vacíos para invitar.
export function playerCards(s, { min = 4, removable = true } = {}) {
  const ps = s.players.slice().sort((a, b) => (b.id === s.hostId) - (a.id === s.hostId) || (a.joinedAt || 0) - (b.joinedAt || 0));
  const empty = Math.max(0, min - ps.length);
  return (
    ps
      .map(
        (p) => `<div class="pcard ${p.id === s.me ? 'me' : ''} ${p.online ? '' : 'off'} ${p.bot ? 'is-bot' : ''}">
          ${spr(p.avatar, 4)}
          <span class="pname">${esc(p.name)}${p.id === s.me ? ' <small>(tú)</small>' : ''}</span>
          ${p.id === s.hostId ? '<span class="ptag">Anfitrión</span>' : p.bot ? '<span class="ptag bot">Bot</span>' : p.online ? '' : '<span class="ptag off">Desconectado</span>'}
          ${p.bot && s.me === s.hostId && removable ? `<button class="pcard-x" data-rmbot="${esc(p.id)}" aria-label="Quitar a ${esc(p.name)}" title="Quitar">×</button>` : ''}
        </div>`,
      )
      .join('') + '<div class="pcard empty"><span>Invita a alguien</span></div>'.repeat(empty)
  );
}

export function onlineLabel(s) {
  const on = s.players.filter((p) => p.online && !p.bot).length;
  const bots = s.players.filter((p) => p.bot).length;
  return `${on} conectad${on === 1 ? 'o' : 'os'}${bots ? ` + ${bots} bot${bots === 1 ? '' : 's'}` : ''}`;
}

// Botón para agregar un bot (sólo el anfitrión, mientras haya lugar).
export function botButton(s, max) {
  if (s.me !== s.hostId) return '';
  const seated = s.players.filter((p) => p.online).length;
  return seated >= max
    ? `<p class="small muted center">La mesa está llena (${max}).</p>`
    : `<button class="btn small block" data-addbot>${spr('robot', 2)} Agregar bot</button>`;
}

// Clics de "Agregar bot" y de la × para quitarlo.
export function wireBots(el, api) {
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-addbot]')) {
      sfx.join();
      api.game('addBot');
    }
    const rm = e.target.closest('[data-rmbot]');
    if (rm) {
      sfx.click();
      api.game('removeBot', { id: rm.dataset.rmbot });
    }
  });
}
