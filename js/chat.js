// Pizarrón flotante: chat de la sala disponible en cualquier pantalla (lobby y juegos).
// Botón con contador de no leídos, panel con historial, frases rápidas y campo.
// Una pantalla puede mostrar los mensajes nuevos a su manera (globos en la mesa)
// registrando un manejador con setBubbleHandler.
import { spr } from './pixel.js?v=89ccc59';
import { sfx } from './sfx.js?v=89ccc59';
import { esc, patch, playerById, chatBox } from './ui.js?v=89ccc59';

const QUICK = ['¡Jajaja!', '¡Uy!', '¡Buena jugada!', '¡Apúrate!', '¡No manches!'];

let box = null;
let api = null;
let open = false;
let unread = 0;
let known = null; // ids ya vistos; null hasta la primera carga (el historial no avisa)
let room = null;
let since = 0; // hora (del servidor) en que entré: lo anterior es historial
let lastSent = 0;
let bubbleHandler = null;
let muted = localStorage.getItem('recreo:chatMuted') === '1'; // sin sonido, globos ni avisos

// ¿El chat está silenciado? (los globos de los bots también se callan)
export function isChatMuted() {
  return muted;
}

export function setBubbleHandler(fn) {
  bubbleHandler = fn;
}

export function initChat(theApi) {
  api = theApi;
  box = document.createElement('div');
  box.id = 'chat';
  box.innerHTML = `
    <div class="chat-quickbar" data-quickbar hidden>${QUICK.map((q) => `<button type="button" data-quick="${esc(q)}" data-close>${esc(q)}</button>`).join('')}</div>
    <button class="chat-qbtn" data-quickbtn aria-label="Frases rápidas" aria-expanded="false">${spr('estrella', 2)}</button>
    <button class="chat-fab" data-chat-toggle aria-label="Abrir chat" aria-expanded="false">
      ${spr('globo', 3)}<span class="chat-badge" data-chat-badge hidden></span>
    </button>
    <div class="chat-peek" data-chat-peek></div>
    <section class="chat-panel" data-chat-panel hidden aria-label="Chat de la sala">
      <header class="chat-head">
        <b>Pizarrón</b>
        <span class="chat-head-btns">
          <button class="chat-mute" data-chat-mute></button>
          <button class="chat-x" data-chat-toggle aria-label="Cerrar chat">✕</button>
        </span>
      </header>
      <div class="chat-log" data-chat-log></div>
      <div class="chat-quick">${QUICK.map((q) => `<button type="button" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <form class="chat-form" data-chat-form autocomplete="off">
        <input class="field" name="t" maxlength="140" placeholder="Escribe un mensaje…" aria-label="Mensaje" enterkeyhint="send">
        <button class="btn teal small" type="submit">Enviar</button>
      </form>
    </section>`;
  document.body.appendChild(box);

  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-chat-toggle]')) {
      setQuick(false);
      return setOpen(!open);
    }
    if (e.target.closest('[data-quickbtn]')) {
      if (open) setOpen(false);
      return setQuick(box.querySelector('[data-quickbar]').hidden);
    }
    if (e.target.closest('[data-chat-mute]')) return setMuted(!muted);
    const q = e.target.closest('[data-quick]');
    if (q) {
      send(q.dataset.quick);
      if (q.hasAttribute('data-close')) setQuick(false);
    }
    if (e.target.closest('[data-chat-peek]')) setOpen(true);
  });
  // Tocar fuera cierra la barra de frases.
  document.addEventListener('click', (e) => {
    if (!box.contains(e.target)) setQuick(false);
  });
  renderMute();
  box.querySelector('[data-chat-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.t;
    if (send(input.value)) input.value = '';
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) setOpen(false);
  });
}

function send(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  const now = Date.now();
  if (now - lastSent < 700) return false; // sin ráfagas
  lastSent = now;
  api.chat(t);
  sfx.click();
  return true;
}

function setQuick(v) {
  const bar = box.querySelector('[data-quickbar]');
  if (bar.hidden === !v) return;
  bar.hidden = !v;
  box.querySelector('[data-quickbtn]').setAttribute('aria-expanded', String(v));
  box.classList.toggle('quick', v);
}

function setMuted(v) {
  muted = v;
  localStorage.setItem('recreo:chatMuted', v ? '1' : '0');
  renderMute();
}

function renderMute() {
  const b = box.querySelector('[data-chat-mute]');
  b.innerHTML = `${spr(muted ? 'mudo' : 'bocina', 1)}<span>${muted ? 'Silenciado' : 'Avisos'}</span>`;
  b.title = muted ? 'Activar sonido y globos del chat' : 'Silenciar el chat (sin sonido ni globos)';
  b.setAttribute('aria-pressed', String(muted));
  box.classList.toggle('muted', muted);
}

function setOpen(v) {
  open = v;
  const panel = box.querySelector('[data-chat-panel]');
  panel.hidden = !v;
  box.classList.toggle('open', v);
  box.querySelector('.chat-fab').setAttribute('aria-expanded', String(v));
  if (v) {
    unread = 0;
    patch(box.querySelector('[data-chat-peek]'), '');
    renderLog(true);
    // En celular el teclado tapa media pantalla: sólo se enfoca solo en escritorio.
    if (matchMedia('(pointer: fine)').matches) box.querySelector('[data-chat-form] input').focus();
  }
  renderBadge();
}

function renderBadge() {
  const b = box.querySelector('[data-chat-badge]');
  b.hidden = !unread || open;
  patch(b, unread > 9 ? '9+' : String(unread));
}

function renderLog(force = false) {
  const log = box.querySelector('[data-chat-log]');
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  patch(log, chatBox(api.state));
  if (force || atBottom) log.scrollTop = log.scrollHeight;
}

export function updateChat() {
  if (!box) return;
  const s = api.state;
  box.hidden = !s;
  if (!s) {
    if (open) setOpen(false);
    known = null;
    room = null;
    return;
  }
  if (s.code !== room) {
    room = s.code;
    known = null;
    unread = 0;
    since = api.serverNow() - 5000;
  }
  const msgs = s.chat || [];
  if (known === null) {
    known = new Set(msgs.map((m) => m.id));
  } else {
    // El historial puede llegar después de entrar: sólo avisan los mensajes recientes.
    const fresh = msgs.filter((m) => !known.has(m.id));
    fresh.forEach((m) => known.add(m.id));
    for (const m of fresh.filter((m) => !m.at || m.at >= since)) {
      const mine = m.pid === s.me;
      // Silenciado: sólo cuenta en el numerito (mis propios globos sí salen).
      const shown = (!muted || mine) && bubbleHandler?.(m) === true;
      if (mine) continue;
      if (!open) {
        unread++;
        if (!shown && !muted) peek(m);
      }
      if (!muted) sfx.tick();
    }
  }
  if (open) renderLog();
  renderBadge();
}

// Vista previa junto al botón cuando la pantalla no muestra globos propios.
function peek(m) {
  const p = playerById(api.state, m.pid);
  const el = box.querySelector('[data-chat-peek]');
  el.innerHTML = `<div class="chat-peek-msg">${spr(p.avatar, 2)}<span><b>${esc(p.name)}:</b> ${esc(m.text)}</span></div>`;
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.innerHTML = ''), 4000);
}
