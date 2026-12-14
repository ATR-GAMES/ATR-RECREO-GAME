import { spr } from './pixel.js';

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
        <input class="field" name="t" maxlength="140" placeholder="Di algo a la banda…" aria-label="Mensaje">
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
