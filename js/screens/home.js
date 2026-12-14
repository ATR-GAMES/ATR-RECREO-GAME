import { spr } from '../pixel.js';
import { AVATAR_IDS, avatarLabel } from '../sprites.js';
import { sfx } from '../sfx.js';
import { esc, toast } from '../ui.js';

export function mount(el, api) {
  const p = api.profile;
  const inv = api.invite;
  el.innerHTML = `
    <section class="home">
      <div class="home-head">
        <div class="logo">RECREO</div>
        <div class="tag outline-text">la sala de juegos de la banda</div>
      </div>

      ${
        inv
          ? `<div class="box plum shadow invite-banner" style="margin-bottom:calc(var(--u)*6)">
               ${spr('hoja', 3, 'bob')}
               <div><div class="display small">Te invitaron a la sala</div><div class="display" style="font-size:calc(var(--u)*8);color:var(--yellow);letter-spacing:calc(var(--u)*2)">${esc(inv)}</div></div>
             </div>`
          : ''
      }

      <form class="box shadow stack" data-form autocomplete="off">
        <div>
          <label class="lbl" for="nm">¿Cómo te dicen?</label>
          <input class="field" id="nm" name="name" maxlength="14" placeholder="Tu apodo" value="${esc(p.name)}" required>
        </div>
        <div>
          <span class="lbl">Elige tu personaje</span>
          <div class="avatars" role="group" aria-label="Personaje">
            ${AVATAR_IDS.map(
              (id) => `<button type="button" class="avatar-opt" data-av="${id}" aria-pressed="${id === p.avatar}" title="${avatarLabel(id)}">
                ${spr(id, window.innerWidth < 700 ? 3 : 4)}<span>${avatarLabel(id)}</span></button>`,
            ).join('')}
          </div>
        </div>
        <div class="divider"></div>
        ${
          inv
            ? `<button class="btn green big block" type="submit" data-act="join-invite">Entrar a ${esc(inv)} ${spr('flecha', 2)}</button>
               <div class="or">o</div>
               <button class="btn small block" type="submit" data-act="create">Mejor crear una sala nueva</button>`
            : `<button class="btn green big block" type="submit" data-act="create">Crear sala</button>
               <div class="or">o únete con un código</div>
               <div class="row nowrap">
                 <input class="field code grow" name="code" maxlength="4" placeholder="ABCD" aria-label="Código de sala" autocapitalize="characters">
                 <button class="btn teal" type="submit" data-act="join">Entrar</button>
               </div>`
        }
      </form>
      <p class="center small outline-text" style="margin-top:calc(var(--u)*6)">Sin cuentas, sin anuncios. Sólo tú y tus amigos.</p>
    </section>`;

  const form = el.querySelector('[data-form]');
  let act = inv ? 'join-invite' : 'create';

  el.querySelectorAll('[data-av]').forEach((b) =>
    b.addEventListener('click', () => {
      api.profile.avatar = b.dataset.av;
      api.saveProfile();
      el.querySelectorAll('[data-av]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      sfx.pop();
    }),
  );

  el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => (act = b.dataset.act)));

  // Enter dentro del campo de código = unirse
  form.code?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') act = 'join';
  });
  form.code?.addEventListener('input', () => {
    form.code.value = form.code.value.toUpperCase().replace(/[^A-Z]/g, '');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) {
      toast('Primero escribe tu apodo', 'err');
      form.name.focus();
      return;
    }
    api.profile.name = name;
    api.saveProfile();
    sfx.click();
    if (act === 'join-invite') return api.join(inv);
    if (act === 'join') {
      const code = (form.code.value || '').trim().toUpperCase();
      if (code.length !== 4) {
        toast('El código tiene 4 letras', 'err');
        form.code.focus();
        return;
      }
      return api.join(code);
    }
    api.create();
  });
}
