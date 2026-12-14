import { spr } from '../pixel.js';

// Se muestra sólo mientras falte pegar la configuración de Firebase.
export function mount(el) {
  el.innerHTML = `
    <section class="home">
      <div class="home-head">
        <div class="logo">RECREO</div>
        <div class="tag outline-text">falta conectar la sala</div>
      </div>
      <div class="box shadow stack">
        <div class="row nowrap">${spr('robot', 4, 'bob')}<h3>Casi listo</h3></div>
        <p>Para que la banda juegue en tiempo real, Recreo usa Firebase (plan gratis, sin tarjeta).</p>
        <ol class="small" style="margin:0;padding-left:calc(var(--u)*6);display:grid;gap:calc(var(--u)*2)">
          <li>Crea un proyecto en <b>console.firebase.google.com</b>.</li>
          <li>Activa <b>Authentication → Anónimo</b>.</li>
          <li>Crea una <b>Realtime Database</b> y pega las reglas de <code>database.rules.json</code>.</li>
          <li>Registra una app web y copia su <code>firebaseConfig</code> en <code>js/firebase-config.js</code>.</li>
        </ol>
        <p class="small muted">Los pasos con detalle están en el README del proyecto.</p>
      </div>
    </section>`;
}
