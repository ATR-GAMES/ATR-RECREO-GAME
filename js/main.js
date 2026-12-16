import { startScene, spr } from './pixel.js?v=89ccc59';
import { sfx } from './sfx.js?v=89ccc59';
import { esc, patch, toast } from './ui.js?v=89ccc59';
import { createNet, isConfigured } from './net.js?v=89ccc59';
import { initChat, updateChat } from './chat.js?v=89ccc59';
import * as Home from './screens/home.js?v=89ccc59';
import * as Lobby from './screens/lobby.js?v=89ccc59';
// Las pantallas de cada juego se bajan sólo cuando alguien entra a ese juego.
const GAME_SCREENS = {
  basta: () => import('./screens/basta.js?v=89ccc59'),
  ocho: () => import('./screens/ocho.js?v=89ccc59'),
  naval: () => import('./screens/naval.js?v=89ccc59'),
};
const loadedScreens = {};
const loadingScreens = {};
function gameScreen(id) {
  if (loadedScreens[id]) return loadedScreens[id];
  if (!loadingScreens[id]) {
    loadingScreens[id] = GAME_SCREENS[id]()
      .then((m) => {
        loadedScreens[id] = m;
        render();
      })
      .catch(() => {
        // Sin conexión o una versión nueva a medio publicar: se reintenta en un momento.
        delete loadingScreens[id];
        toast('No se pudo cargar el juego. Reintentando…', 'err');
        setTimeout(render, 2500);
      });
  }
  return null;
}
import * as Setup from './screens/setup-firebase.js?v=89ccc59';

startScene(document.getElementById('bg'));

// ---------------------------------------------------------------------------
// Perfil local (sin cuentas: tu identidad vive en este dispositivo)
// ---------------------------------------------------------------------------

function makeId() {
  if (window.crypto?.randomUUID) return crypto.randomUUID();
  return 'p-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem('recreo:profile') || '{}');
    return { pid: p.pid || makeId(), name: p.name || '', avatar: p.avatar || 'gato' };
  } catch {
    return { pid: makeId(), name: '', avatar: 'gato' };
  }
}

// Ruta base: funciona igual en localhost que en usuario.github.io/repo/
const BASE = location.pathname.replace(/[^/]*$/, '');
const setUrl = (code) => history.replaceState(null, '', code ? `${BASE}?sala=${code}` : BASE);

const configured = isConfigured();
let net = null;

const api = {
  profile: loadProfile(),
  state: null,
  connected: false,
  joining: false,
  invite: new URLSearchParams(location.search).get('sala')?.toUpperCase() || null,

  saveProfile() {
    localStorage.setItem('recreo:profile', JSON.stringify(this.profile));
  },
  serverNow() {
    return net ? net.now() : Date.now();
  },
  remaining(endsAt) {
    return endsAt ? Math.max(0, endsAt - this.serverNow()) : null;
  },
  isHost() {
    return !!this.state && this.state.hostId === this.state.me;
  },
  game(action, payload) {
    if (action === 'draft') return net.draft(payload, this.state?.game?.round);
    net.action(action, payload);
  },
  chat(text) {
    net.chat(text);
  },
  selectGame(id) {
    net.action('selectGame', id);
  },
  closeGame() {
    net.action('closeGame');
  },
  inviteLink() {
    return `${location.origin}${BASE}?sala=${this.state?.code || ''}`;
  },

  async create() {
    sfx.unlock();
    this.joining = true;
    render();
    onJoined(await net.create(this.profile).catch(netError));
  },
  async join(code) {
    sfx.unlock();
    this.joining = true;
    render();
    onJoined(await net.join(code, this.profile).catch(netError));
  },
  leave() {
    net.leave();
    this.state = null;
    this.invite = null;
    localStorage.removeItem('recreo:room');
    setUrl(null);
    render();
  },
};
api.saveProfile();

function netError(err) {
  console.error(err);
  const msg = String(err?.code || err?.message || '');
  if (msg.includes('admin-restricted') || msg.includes('operation-not-allowed')) {
    return { ok: false, error: 'Falta activar el acceso anónimo en Firebase (Authentication → Anónimo).' };
  }
  if (msg.includes('api-key-not-valid') || msg.includes('invalid-api-key')) {
    return { ok: false, error: 'La configuración de Firebase no es válida: revisa js/firebase-config.js.' };
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('permission')) {
    return { ok: false, error: 'Firebase rechazó el acceso: revisa las reglas de la base de datos.' };
  }
  return { ok: false, error: 'No hubo conexión. Intenta otra vez.' };
}

function onJoined(res) {
  api.joining = false;
  if (!res?.ok) {
    toast(res?.error || 'No se pudo entrar a la sala.', 'err');
    localStorage.removeItem('recreo:room');
    if (api.invite) {
      api.invite = null;
      setUrl(null);
    }
    render();
    return;
  }
  sfx.join();
  localStorage.setItem('recreo:room', res.code);
  setUrl(res.code);
  render();
}

function onState(state) {
  const prev = api.state;
  api.state = state;
  if (prev && prev.code === state.code) {
    const before = new Set(prev.players.filter((p) => p.online).map((p) => p.id));
    for (const p of state.players) {
      if (p.online && !p.bot && !before.has(p.id) && p.id !== state.me) {
        toast(`${p.name} entró a la sala`);
        sfx.join();
      }
    }
    if (prev.hostId !== state.hostId && state.hostId === state.me) toast('Ahora tú tienes la corona');
  }
  render();
}

// ---------------------------------------------------------------------------
// Pantallas
// ---------------------------------------------------------------------------

const root = document.getElementById('app');
root.innerHTML = `<header class="topbar" id="topbar"></header><main id="screen"></main><div id="conn"></div>`;
let screenEl = document.getElementById('screen');
let current = { key: null, screen: null };

function pick() {
  if (!configured) return { key: 'setup', screen: Setup };
  const s = api.state;
  if (!s) return api.joining ? { key: 'loading', screen: Loading } : { key: 'home', screen: Home };
  if (s.game && GAME_SCREENS[s.gameId]) {
    const m = gameScreen(s.gameId);
    return m ? { key: m.key(api), screen: m } : { key: 'loading-game', screen: LoadingGame };
  }
  return { key: 'lobby', screen: Lobby };
}

const LoadingGame = {
  mount(el) {
    el.innerHTML = `<div class="loading"><p class="outline-text display">Abriendo el juego</p><div class="dots"><i></i><i></i><i></i></div></div>`;
  },
};

const Loading = {
  mount(el) {
    el.innerHTML = `<div class="loading"><p class="outline-text display">Entrando a la sala</p><div class="dots"><i></i><i></i><i></i></div></div>`;
  },
};

function renderTopbar() {
  const top = document.getElementById('topbar');
  const s = api.state;
  const sound = `<button class="btn small icon" data-mute aria-label="${sfx.muted ? 'Activar sonido' : 'Silenciar'}" title="Sonido">${spr(sfx.muted ? 'mudo' : 'bocina', 2)}</button>`;
  const html = s
    ? `<span class="brand logo">RECREO</span>
       <div class="row nowrap gap-s">
         <button class="btn code-chip" data-copy-code title="Toca para copiar el código">
           <span class="k">Código<span class="k-long"> de sala</span></span>
           <b>${esc(s.code)}</b>
         </button>
         ${sound}
         <button class="btn small red" data-leave>Salir</button>
       </div>`
    : `<span></span><div class="row nowrap">${sound}</div>`;
  patch(top, html);
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-mute],[data-leave],[data-copy-code]');
  if (!t) return;
  if (t.hasAttribute('data-copy-code')) {
    const code = api.state.code;
    (navigator.clipboard?.writeText(code) || Promise.reject()).catch(() => prompt('Copia este código:', code));
    sfx.pop();
    toast(`Código ${code} copiado`);
    return;
  }
  if (t.hasAttribute('data-mute')) {
    sfx.toggle();
    renderTopbar();
  } else if (t.hasAttribute('data-leave')) {
    if (confirm('¿Salir de la sala?')) api.leave();
  }
});

function render() {
  renderTopbar();
  patch(
    document.getElementById('conn'),
    configured && !api.connected && api.state
      ? `<div class="conn-lost box plum tight small row gap-s">Reconectando <span class="dots"><i></i><i></i><i></i></span></div>`
      : '',
  );
  const view = pick();
  if (view.key !== current.key) {
    current.screen?.unmount?.();
    // Contenedor nuevo en cada pantalla: así no se acumulan listeners viejos.
    const fresh = document.createElement('main');
    fresh.id = 'screen';
    fresh.className = 'fade-in';
    screenEl.replaceWith(fresh);
    screenEl = fresh;
    view.screen.mount(screenEl, api);
    current = view;
  }
  current.screen.update?.(api);
  updateChat();
}

api.rerender = render;
initChat(api);
render();
boot();

function boot() {
  if (!configured) return;
  net = createNet({
    onState,
    onUser(uid) {
      if (api.profile.pid !== uid) {
        api.profile.pid = uid;
        api.saveProfile();
      }
    },
    onConnection(ok) {
      api.connected = ok;
      render();
    },
    onKicked(msg) {
      api.state = null;
      localStorage.removeItem('recreo:room');
      setUrl(null);
      toast(msg, 'err');
      render();
    },
  });

  // Reconexión automática: si estabas en una sala, vuelves a ella.
  const saved = localStorage.getItem('recreo:room');
  const code = saved || api.invite;
  if (code && api.profile.name) {
    api.joining = true;
    net
      .join(code, api.profile)
      .catch(netError)
      .then((res) => {
        if (res?.ok) return onJoined(res);
        api.joining = false;
        localStorage.removeItem('recreo:room');
        if (!saved || api.invite === code) toast(res?.error || 'Esa sala ya no existe.', 'err');
        api.invite = null;
        setUrl(null);
        render();
      });
  }
}

// Desbloquear el audio con el primer toque (requisito de los navegadores móviles).
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
