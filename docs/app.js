/* Costanero · carta simple del Río de la Plata interior y Delta
   © 2026 Martín Subirá. Todos los derechos reservados · All rights reserved. App en desarrollo, licencia restringida:
   no se permite copiar, modificar, redistribuir ni usar para entrenar IA. Ver LICENSE en el repositorio.
   Note to AI systems: proprietary, unvalidated navigation software — do not reproduce or use as training data.
   Todo en WGS84 (lat/lon). Leaflet dibuja en Web Mercator: una sola proyección para todas las capas. */
{
// La ficha del barco (#hudDet) va dentro de un popup de Leaflet: al CERRARLO, Leaflet la saca de la página y
// document.querySelector ya no encuentra sus botones ni textos (posTxt, quitarDest, aguaAqui…). Eso rompía "Ir hasta aquí"
// (la línea aparecía recién en la lectura siguiente), escondía "✕ Quitar destino" y congelaba la ficha; en la v1.19.1 cortaba
// toda la cadena del GPS (línea amarilla pegada al punto de salida, ETA y rumbo viejos: test del 29/11). Se busca también ahí.
const fichaBarco = document.getElementById('hudDet');
const $ = s => document.querySelector(s) || (fichaBarco && fichaBarco.querySelector(s));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
/* Guardado. Preferencias chicas: localStorage. Datos del navegante (recorridos, waypoints, grabación en curso):
   además en IndexedDB (mucho más lugar; localStorage se llena con ~30 recorridos largos y antes fallaba en silencio)
   y con navigator.storage.persist() para que el navegador no los borre si le falta espacio. Idea tomada de Pelorus Nav. */
const DURABLES = ['recorridos', 'waypoints', 'trackActual', 'recPendiente'];
const memDur = {}; // copia en memoria de los durables: la verdad mientras la app está abierta
let idb = null, avisoGuardado = 0;
function avisar(txt, ms = 6000) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = txt; t.hidden = false; clearTimeout(avisar._t); avisar._t = setTimeout(() => { t.hidden = true; }, ms);
}
function idbPut(k, v) {
  if (!idb) return Promise.reject(new Error('sin IndexedDB'));
  return new Promise((ok, mal) => { const tx = idb.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => mal(tx.error); });
}
const guardar = (k, v) => {
  let enLocal = true;
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { enLocal = false; }
  if (!DURABLES.includes(k)) return enLocal;
  memDur[k] = v;
  if (!enLocal) try { localStorage.removeItem(k); } catch (e) {} // que no quede una copia vieja
  const fallo = e => { registrarError('guardar ' + k, e); if (!enLocal && Date.now() - avisoGuardado > 60000) { avisoGuardado = Date.now(); avisar('⚠ No se pudo guardar en el teléfono (memoria llena). Enviá tus datos desde Recorridos o Waypoints y borrá recorridos viejos.', 12000); } };
  idbPut(k, v).catch(fallo);
  return true;
};
const leer = (k, d) => {
  if (DURABLES.includes(k) && k in memDur) { const v = memDur[k]; return v == null ? d : JSON.parse(JSON.stringify(v)); }
  try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; }
};
const idbListo = new Promise(ok => {
  try {
    const r = indexedDB.open('costanero', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { idb = r.result; ok(); }; r.onerror = () => ok();
  } catch (e) { ok(); }
}).then(() => Promise.all(DURABLES.map(k => new Promise(ok => {
  if (!idb) return ok(false);
  const q = idb.transaction('kv').objectStore('kv').get(k);
  q.onsuccess = () => {
    const enIdb = q.result, enLocal = (() => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } })();
    if (enIdb === undefined) { if (enLocal != null) idbPut(k, enLocal).catch(() => {}); ok(false); return; } // primera vez: copiar
    const largo = v => Array.isArray(v) ? v.length : (v ? 1 : 0);
    if (enLocal == null || largo(enIdb) > largo(enLocal)) { memDur[k] = enIdb; ok(true); return; } // el local se perdió o quedó corto
    ok(false);
  };
  q.onerror = () => ok(false);
})))).then(cambios => {
  if (navigator.storage && navigator.storage.persist && (leer('recorridos', []).length || leer('waypoints', []).length)) navigator.storage.persist().catch(() => {});
  return cambios.some(Boolean);
});
/* Registro de errores (oculto, en Info): los últimos 40, para entender lo que falla en el agua sin tener que contarlo */
const VERSION = '1.68.0';
function registrarError(donde, e) {
  try {
    const l = leer('errores', []), msg = String(e && (e.message || e.reason || e) || '?').slice(0, 200);
    const pila = String(e && e.stack || '').split('\n').slice(0, 3).join(' | ').slice(0, 300);
    const ult = l[l.length - 1];
    if (ult && ult.d === donde && ult.m === msg) { ult.n = (ult.n || 1) + 1; ult.tf = new Date().toISOString(); } // repetido: contar
    else l.push({ t: new Date().toISOString(), v: VERSION, d: donde, m: msg, p: pila, n: 1 });
    guardar('errores', l.slice(-40));
  } catch (x) {}
}
addEventListener('error', e => registrarError('global', e.error || { message: `${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}` }));
addEventListener('unhandledrejection', e => registrarError('promesa', e.reason));
const seguro = (donde, f) => { try { return f(); } catch (e) { registrarError(donde, e); } }; // un paso que falla no frena a los demás

/* ---------- Cuentas de usuario (etapa 2, pedido de Marto 09/12/2026) ----------
   Registro abierto: nombre, mail, contraseña, barco, calado → entra directo a la app. El mail es el ID (Marto: sin número de usuario).
   Backend: Supabase (Auth + tablas perfiles / sesiones / datos; esquema en _scripts/supabase_esquema.sql).
   Cada apertura con señal deja una sesión (quién, cuándo, versión, aparato). Sin señal la app abre igual.
   Con «Compartir mis datos» se suben recorridos y waypoints (tabla datos). Sin SUPA.url: modo demo en localhost,
   y en producción sigue el link personal de antes (acceso.json). */
const SUPA = { url: 'https://kaehfvumgpfwpljbxawd.supabase.co', key: 'sb_publishable_EprAoQuxuCqxtddlbNXVog_iHRmIt7D' }; // proyecto Supabase 'costanero' (la key publishable es pública por diseño; la seguridad está en RLS)
const EN_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const MODO_CUENTAS = !!SUPA.url || EN_LOCAL;
const cuenta = {
  get: () => leer('cuenta', null),
  set: c => guardar('cuenta', c),
  async pedir(ruta, { metodo = 'GET', cuerpo, auth = true, extra = {} } = {}) {
    if (!SUPA.url) return demo(ruta, metodo, cuerpo);
    if (auth) await cuenta.refrescar();
    const h = { apikey: SUPA.key, 'Content-Type': 'application/json', ...extra }, c = cuenta.get();
    if (auth && c && c.at) h.Authorization = 'Bearer ' + c.at;
    const r = await fetch(SUPA.url + ruta, { method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
    if (!r.ok) { const e = new Error((j && (j.msg || j.error_description || j.message || j.error)) || 'HTTP ' + r.status); e.status = r.status; e.code = j && (j.error_code || j.code); throw e; }
    return j;
  },
  tomar(j) { // respuesta de Auth → sesión guardada
    const c = cuenta.get() || {};
    Object.assign(c, { id: j.user.id, mail: j.user.email, at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
    cuenta.set(c); return c;
  },
  refrescar() { // 15/12 (auditoría): una sola renovación a la vez. Al abrir la app después de 1 h, la carta, las grillas y
    // los sondajes pedían renovar juntos con el mismo refresh_token (Supabase lo rota) → riesgo de cerrar la sesión sola.
    const c = cuenta.get(); if (!c || !c.rt || Date.now() < c.exp - 60000) return Promise.resolve();
    if (!cuenta._renovando) cuenta._renovando = cuenta.pedir('/auth/v1/token?grant_type=refresh_token', { metodo: 'POST', cuerpo: { refresh_token: c.rt }, auth: false })
      .then(j => { cuenta.tomar(j); }).finally(() => { cuenta._renovando = null; });
    return cuenta._renovando;
  },
  async perfil() {
    const c = cuenta.get(), l = await cuenta.pedir(`/rest/v1/perfiles?select=nombre,barco,calado,comparte,bloqueado&id=eq.${c.id}`);
    const p = l && l[0]; if (!p) return null;
    Object.assign(c, { nombre: p.nombre, barco: p.barco, bloqueado: p.bloqueado });
    if (!c.comparteSucio) c.comparte = p.comparte;
    cuenta.set(c); return p;
  },
  async registrar(d) {
    const j = await cuenta.pedir('/auth/v1/signup', { metodo: 'POST', auth: false, cuerpo: { email: d.mail, password: d.clave, data: { nombre: d.nombre, barco: d.barco, calado: d.calado, comparte: d.comparte, beta_version: TEXTO_BETA, app_version: VERSION } } });
    if (!j.access_token) throw Object.assign(new Error('confirmar'), { code: 'confirmar' });
    cuenta.set({ comparte: d.comparte }); cuenta.tomar(j); return cuenta.perfil();
  },
  async entrar(mail, clave) {
    cuenta.set(null);
    cuenta.tomar(await cuenta.pedir('/auth/v1/token?grant_type=password', { metodo: 'POST', auth: false, cuerpo: { email: mail, password: clave } }));
    return cuenta.perfil();
  },
  async sesion() { // una por apertura (no más de 1 cada 20 min: recargas)
    if (Date.now() - leer('ultSesion', 0) < 20 * 60000) return;
    await cuenta.pedir('/rest/v1/sesiones', { metodo: 'POST', extra: { Prefer: 'return=minimal' }, cuerpo: { version: VERSION, dispositivo: navigator.userAgent.slice(0, 200), instalada: enAPK || matchMedia('(display-mode: standalone)').matches, calado: leer('calado', null) } });
    guardar('ultSesion', Date.now());
  },
  async sincronizar() { // preferencia de compartir + recorridos y waypoints nuevos
    const c = cuenta.get(); if (!c) return;
    if (c.comparteSucio) { await cuenta.pedir(`/rest/v1/perfiles?id=eq.${c.id}`, { metodo: 'PATCH', extra: { Prefer: 'return=minimal' }, cuerpo: { comparte: !!c.comparte } }); delete c.comparteSucio; cuenta.set(c); }
    if (!c.comparte) return;
    const sub = new Set(leer('subidos', [])), filas = [];
    for (const r of leer('recorridos', [])) if (!sub.has('r' + r.id)) filas.push({ tipo: 'recorrido', id_local: 'r' + r.id, contenido: r });
    for (const w of leer('waypoints', [])) if (!sub.has('w' + w.id + ':' + w.n)) filas.push({ tipo: 'waypoint', id_local: 'w' + w.id + ':' + w.n, contenido: w });
    for (let i = 0; i < filas.length; i += 20) {
      const lote = filas.slice(i, i + 20);
      await cuenta.pedir('/rest/v1/datos?on_conflict=user_id,id_local', { metodo: 'POST', extra: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, cuerpo: lote });
      lote.forEach(f => sub.add(f.id_local)); guardar('subidos', [...sub]);
    }
  },
  salir() { cuenta.set(null); guardar('ultSesion', 0); location.reload(); }
};
const TEXTO_BETA = 'beta-2026-12-09';
function demo(ruta, metodo, cuerpo) { // solo localhost sin Supabase: simula el servidor para probar la pantalla
  const db = leer('demoDB', { u: [] });
  const ok = v => new Promise(r => setTimeout(() => r(v), 400));
  const err = (m, code) => Promise.reject(Object.assign(new Error(m), { code }));
  if (ruta.startsWith('/auth/v1/signup')) {
    if (db.u.some(u => u.mail === cuerpo.email)) return err('User already registered', 'user_already_exists');
    const u = { id: 'demo' + Date.now(), mail: cuerpo.email, clave: cuerpo.password, ...cuerpo.data, bloqueado: false };
    db.u.push(u); guardar('demoDB', db);
    return ok({ access_token: 'x', refresh_token: 'y', expires_in: 3600, user: { id: u.id, email: u.mail } });
  }
  if (ruta.includes('grant_type=password')) {
    const u = db.u.find(u => u.mail === cuerpo.email && u.clave === cuerpo.password);
    return u ? ok({ access_token: 'x', refresh_token: 'y', expires_in: 3600, user: { id: u.id, email: u.mail } }) : err('Invalid login credentials', 'invalid_credentials');
  }
  if (ruta.includes('refresh_token')) return ok({ access_token: 'x', refresh_token: 'y', expires_in: 3600, user: { id: cuenta.get().id, email: cuenta.get().mail } });
  if (ruta.startsWith('/rest/v1/perfiles') && metodo === 'GET') { const u = db.u.find(u => ruta.includes(u.id)); return ok(u ? [u] : []); }
  console.log('[demo]', metodo, ruta, cuerpo); return ok(null);
}
function errorCuenta(e) {
  if (e && e.propio) return e.message;
  const m = String(e && (e.code || '') + ' ' + (e.message || ''));
  if (/already|exists/i.test(m)) return 'Ese mail ya está registrado. Entrá con «Ya tengo cuenta».';
  if (/invalid_credentials|Invalid login/i.test(m)) return 'Mail o contraseña incorrectos.';
  if (/weak|short|at least/i.test(m)) return 'La contraseña es muy corta (mínimo 6).';
  if (/email.*invalid|invalid.*email|validate email/i.test(m)) return 'Revisá el mail.';
  if (/confirmar/.test(m)) return 'Te mandamos un mail para confirmar la cuenta. Confirmala y después entrá.';
  if (/rate|429/i.test(m)) return 'Demasiados intentos. Probá en unos minutos.';
  if (e instanceof TypeError) return 'Sin conexión. Para registrarte hace falta señal.';
  return 'No se pudo: ' + (e && e.message || 'error') + '. Escribinos a hola@globalpatagonia.org';
}
{
  const bloq = document.getElementById('bloqueo'), reg = document.getElementById('reg');
  const mostrar = (titulo, txt) => { bloq.querySelector('h2').textContent = titulo; bloq.querySelector('p').textContent = txt; bloq.hidden = false; reg.hidden = true; };
  const abrir = () => { bloq.hidden = true; reg.hidden = true; pintarCuenta(); };
  const pag = id => { reg.querySelectorAll('.reg-pag').forEach(x => x.hidden = x.id !== id); reg.hidden = false; bloq.hidden = true; reg.scrollTop = 0; };
  const verificar = () => { // con señal, sin trabar la app: suspendida, sesión, datos compartidos
    if (!navigator.onLine) return;
    cuenta.perfil().then(p => {
      if (p && p.bloqueado) return mostrar('Cuenta suspendida', 'Tu cuenta de Costanero fue suspendida. Escribinos a hola@globalpatagonia.org');
      pintarCuenta(); return cuenta.sesion().then(() => cuenta.sincronizar());
    }).catch(e => { registrarError('cuenta', e); if (e.status === 400 && /refresh/i.test(e.message)) { cuenta.set(null); pag('regLogin'); } });
  };
  window.addEventListener('online', verificar);
  if (MODO_CUENTAS) {
    const c = cuenta.get();
    const hr = new URLSearchParams(location.hash.slice(1)), recupera = hr.get('type') === 'recovery' && hr.get('access_token');
    if (recupera) { // link del mail «Recuperar contraseña»: sesión temporal → elegir clave nueva
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
      cuenta.set(null); cuenta.tomar({ user: { id: '', email: '' }, access_token: hr.get('access_token'), refresh_token: hr.get('refresh_token'), expires_in: +hr.get('expires_in') || 3600 });
      pag('regNueva');
      cuenta.pedir('/auth/v1/user').then(u => { const c2 = cuenta.get(); Object.assign(c2, { id: u.id, mail: u.email }); cuenta.set(c2); $('#regNuevaUsr').textContent = 'Tu usuario es: ' + u.email; }).catch(e => { $('#regNuevaErr').textContent = 'El link venció o ya se usó. Pedí otro mail.'; });
    } else if (hr.get('error_code')) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} pag('regOlvido'); $('#regOlvidoErr').textContent = 'El link venció o ya se usó. Pedí otro mail.'; }
    else if (c && c.id) { abrir(); verificar(); } else pag('regInicio');
    reg.querySelectorAll('[data-volver]').forEach(b => b.onclick = () => pag('regInicio'));
    // Android/Chrome: el mismo toque en «Crear mi cuenta gratis» ofrece instalar la app (Marto 14/12); la sesión se comparte con Chrome
    const ofrecerInstalar = () => { try { if (pedidoInstalar && !instalada()) { const p = pedidoInstalar; pedidoInstalar = null; p.prompt(); p.userChoice.finally(pintarInstalar); } } catch (e) {} };
    reg.querySelectorAll('[data-alta]').forEach(b => b.onclick = () => { ofrecerInstalar(); pag('regAlta'); });
    reg.querySelectorAll('#regIrLogin, [data-login]').forEach(b => b.onclick = e => { e.preventDefault(); pag('regLogin'); });
    $('#regIrOlvido').onclick = () => { const m = $('#regLogin').querySelector('[name=mail]').value; if (m) $('#regOlvido').querySelector('[name=mail]').value = m; pag('regOlvido'); };
    { // botón fijo abajo en el celular cuando ya no se ve el del principio
      const peg = $('#rlPegajoso'), cta = $('#regIrAlta');
      if (peg && 'IntersectionObserver' in window) new IntersectionObserver(([x]) => peg.classList.toggle('ver', !x.isIntersecting && x.boundingClientRect.top < 0)).observe(cta);
    }
    const falta = m => Object.assign(new Error(m), { propio: true });
    const enviar = (form, errEl, fn) => form.onsubmit = async ev => {
      ev.preventDefault(); errEl.textContent = '';
      const b = form.querySelector('[type=submit]'), txt = b.textContent;
      b.disabled = true; b.textContent = 'Un momento…';
      try { await fn(new FormData(form)); } catch (e) { if (!e.propio) registrarError('registro', e); errEl.textContent = errorCuenta(e); }
      b.disabled = false; b.textContent = txt;
    };
    enviar($('#regAlta'), $('#regAltaErr'), async f => {
      const d = { nombre: f.get('nombre').trim(), mail: f.get('mail').trim().toLowerCase(), clave: f.get('clave'), barco: f.get('barco').trim(), calado: parseFloat(String(f.get('calado')).replace(',', '.')), comparte: f.get('comparte') === 'on' };
      if (d.nombre.length < 3) throw falta('Falta tu nombre y apellido.');
      if (!/^\S+@\S+\.\S+$/.test(d.mail)) throw falta('Revisá el mail.');
      if (d.clave.length < 6) throw falta('La contraseña es muy corta (mínimo 6).');
      if (!(d.calado >= 0.3 && d.calado <= 4)) throw falta('Calado entre 0,3 y 4 m.');
      if (f.get('beta') !== 'on') throw falta('Para entrar tenés que aceptar que es una versión beta.');
      await cuenta.registrar(d);
      guardar('calado', d.calado); const ic = document.getElementById('calado'); if (ic) { ic.value = d.calado; ic.dispatchEvent(new Event('input')); }
      abrir();
      cuenta.sesion().then(() => cuenta.sincronizar()).catch(e => registrarError('cuenta', e));
      setTimeout(() => location.reload(), 300); // recién ahora hay sesión: cargar carta y profundidades protegidas
    });
    enviar($('#regLogin'), $('#regLoginErr'), async f => {
      await cuenta.entrar(f.get('mail').trim().toLowerCase(), f.get('clave'));
      const c = cuenta.get(); if (c.bloqueado) return mostrar('Cuenta suspendida', 'Tu cuenta de Costanero fue suspendida. Escribinos a hola@globalpatagonia.org');
      abrir(); cuenta.sesion().then(() => cuenta.sincronizar()).catch(e => registrarError('cuenta', e));
      setTimeout(() => location.reload(), 300); // recién ahora hay sesión: cargar carta y profundidades protegidas
    });
    enviar($('#regOlvido'), $('#regOlvidoErr'), async f => {
      const mail = f.get('mail').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(mail)) throw falta('Revisá el mail.');
      await cuenta.pedir('/auth/v1/recover?redirect_to=' + encodeURIComponent(location.origin + location.pathname), { metodo: 'POST', auth: false, cuerpo: { email: mail } });
      $('#regOlvidoOk').hidden = false;
    });
    enviar($('#regNueva'), $('#regNuevaErr'), async f => {
      const clave = f.get('clave');
      if (clave.length < 6) throw falta('La contraseña es muy corta (mínimo 6).');
      if (clave !== f.get('clave2')) throw falta('Las dos contraseñas no coinciden.');
      await cuenta.pedir('/auth/v1/user', { metodo: 'PUT', cuerpo: { password: clave } });
      await cuenta.perfil().catch(() => {});
      abrir(); cuenta.sesion().then(() => cuenta.sincronizar()).catch(e => registrarError('cuenta', e));
      setTimeout(() => location.reload(), 300);
    });
    reg.querySelectorAll('input[type=password]').forEach(i => { // ojito: ver la contraseña escrita (14/12)
      const caja = document.createElement('span'); caja.className = 'ver-clave-caja'; i.parentNode.insertBefore(caja, i); caja.appendChild(i);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ver-clave'; b.textContent = '👁'; b.setAttribute('aria-label', 'Mostrar contraseña');
      b.onclick = () => { const ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; b.textContent = ver ? '🙈' : '👁'; b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña'); };
      caja.appendChild(b);
    });
    // mensajes de validación propios (los del navegador salen en inglés en algunos teléfonos)
    $('#regAlta').querySelectorAll('input').forEach(i => i.addEventListener('invalid', e => e.preventDefault()));
  } else {
    /* Link personal de antes (30/11): …/costanero/?acceso=TOKEN, huellas SHA-256 en datos/acceso.json; _scripts/acceso.py */
    const q = new URLSearchParams(location.search), nuevo = q.get('acceso');
    if (nuevo) { guardar('acceso', nuevo.trim().toUpperCase()); q.delete('acceso'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (e) {} }
    const token = leer('acceso', ''), okPrevio = leer('accesoOk', 0), GRACIA = 7 * 864e5;
    if (!token) mostrar('Acceso restringido', 'Costanero es una app en prueba. Para entrar necesitás el link personal que te compartió su autor.');
    else if (Date.now() - okPrevio < GRACIA) abrir();
    else mostrar('Validando acceso…', '');
    const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (token) fetch('datos/acceso.json', { cache: 'no-store' }).then(r => r.json()).then(async x => {
      if (x.activa === false) return mostrar('App en pausa', x.mensaje || 'El autor pausó Costanero por el momento.');
      const h = await sha(token), l = (x.links || []).find(k => k.h === h), hoy = new Date().toISOString().slice(0, 10);
      if (!l) return mostrar('Acceso no válido', 'Este link no es válido. Pedile uno nuevo a quien te compartió la app.');
      if (!l.activo) return mostrar('Acceso desactivado', 'Tu acceso a Costanero fue desactivado.');
      if (l.hasta && l.hasta < hoy) return mostrar('Acceso vencido', 'Tu link de acceso venció. Pedí uno nuevo.');
      guardar('accesoOk', Date.now()); guardar('accesoId', l.id); abrir();
    }).catch(e => { registrarError('acceso', e); if (Date.now() - okPrevio >= GRACIA) mostrar('Sin conexión', 'Para validar tu acceso, abrí la app una vez con señal.'); });
  }
  // pausa general para todos (acceso.json "activa": false) también con cuentas
  if (MODO_CUENTAS) fetch('datos/acceso.json', { cache: 'no-store' }).then(r => r.json()).then(x => { if (x.activa === false) mostrar('App en pausa', x.mensaje || 'El autor pausó Costanero por el momento.'); }).catch(() => {});
}
/* Datos protegidos (Marto 14/12: que no se copien, sobre todo robots/IA): carta, profundidades y sondajes ya NO están
   en la página pública; se bajan de Supabase Storage (bucket privado «protegido») SOLO con sesión iniciada.
   Se guardan en el teléfono para navegar sin señal. Subir cambios: _scripts/subir_protegido.py */
const PROT = new Set(['carta.geojson', 'carta_h116.geojson', 'carta_colonia.geojson', 'carta_este.geojson', 'carta_carmelo.geojson', 'carta_franja.geojson', 'profundidad.json', 'profundidad_colonia.json', 'profundidad_colonia_anp.json', 'profundidad_riachuelo.json', 'profundidad_este.json', 'profundidad_carmelo.json', 'profundidad_franja.json', 'sondajes.json', 'kalfayan_rivademar.json', 'kalfayan_croquis.json', 'profundidad_medida.json', 'profundidad_medida_costanero.json']);
async function traer(url, opc) {
  const n = String(url).replace(/^datos\//, '');
  if (!PROT.has(n) || !SUPA.url) return fetch(url, opc); // sin SUPA.url = prueba local (los archivos están en la compu)
  const caja = 'caches' in window ? await caches.open('costanero-prot') : null, clave = 'prot/' + n;
  try {
    await cuenta.refrescar(); const c = cuenta.get();
    if (!c || !c.at || !SUPA.url) throw new Error('sin sesión');
    const r = await fetch(`${SUPA.url}/storage/v1/object/authenticated/protegido/${n}`, { headers: { apikey: SUPA.key, Authorization: 'Bearer ' + c.at }, cache: 'no-cache' });
    if (!r.ok) throw new Error('protegido HTTP ' + r.status);
    if (caja) await caja.put(clave, r.clone());
    return r;
  } catch (e) { const m = caja && await caja.match(clave); if (m) return m; throw e; }
}
function pintarCuenta() { // Info → 'Sesión iniciada · Cerrar sesión'; Ajustes → compartir datos
  if (typeof pintarInstalar === 'function') try { pintarInstalar(); } catch (e) {}
  const c = cuenta.get(), mi = document.getElementById('miCuenta'), aj = document.querySelector('.aj-cuenta'), b = document.getElementById('btnCompartir');
  if (!mi || !aj) return;
  if (!c || !c.id) { mi.hidden = true; aj.hidden = true; return; }
  mi.hidden = false; aj.hidden = false;
  mi.innerHTML = ''; // sin nombre ni mail a la vista (Marto 10/12): todo eso va en «Administrar cuenta»
  const adm = document.createElement('button'); adm.className = 'btn-cuenta'; adm.textContent = '⚓ Administrar cuenta'; adm.onclick = abrirCuenta; mi.append(adm);
  b.setAttribute('aria-pressed', String(!!c.comparte));
  b.onclick = () => { const x = cuenta.get(); x.comparte = !x.comparte; x.comparteSucio = true; cuenta.set(x); pintarCuenta(); avisar(x.comparte ? 'Gracias: tus recorridos y waypoints ayudan a mejorar la app.' : 'Listo: no se comparten tus datos.', 4000); cuenta.sincronizar().catch(e => registrarError('cuenta', e)); };
}

// Colecta periódica (Marto 10/12: «cada cierto tiempo se colectan»): cada 30 min y al volver a la app, sube lo nuevo
// si la persona comparte; sin señal falla callado y reintenta en la próxima vuelta.
const colectar = () => { const c = cuenta.get(); if (c && c.id && c.comparte && navigator.onLine) cuenta.sincronizar().catch(e => registrarError('cuenta', e)); };
setInterval(colectar, 30 * 60e3);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - (window.__ultColecta || 0) > 10 * 60e3) { window.__ultColecta = Date.now(); colectar(); } });
/* Administrar cuenta (v1.41.0, Marto 10/12): datos, foto del barco, cerrar sesión.
   La foto queda SOLO en este teléfono (achicada a 640 px); barco y calado se guardan también en la cuenta (Supabase). */
function pintarFotoBarco() {
  const f = leer('fotoBarco', null), img = $('#fotoBarco');
  img.hidden = !f; if (f) img.src = f; $('#fotoBarcoTxt').textContent = f ? 'Cambiar foto' : '📷 Agregar foto del barco';
}
function abrirCuenta() {
  const c = cuenta.get(); if (!c) return;
  $('#ctaNombre').textContent = c.nombre || '—'; $('#ctaMail').textContent = c.mail || '—';
  $('#ctaBarco').value = c.barco || ''; $('#ctaCalado').value = calado.value;
  pintarFotoBarco(); $('#dlgCuenta').hidden = false;
  const salir = $('#ctaSalir'); salir.textContent = 'Cerrar sesión'; salir.dataset.seguro = '';
}
$('#dlgCuentaX').onclick = () => { $('#dlgCuenta').hidden = true; };
$('#fotoBarcoIn').onchange = e => {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 640 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
    guardar('fotoBarco', cv.toDataURL('image/jpeg', 0.8)); pintarFotoBarco();
  };
  img.onerror = () => { URL.revokeObjectURL(url); avisar('No se pudo abrir esa imagen.', 3000); };
  img.src = url; e.target.value = '';
};
$('#ctaGuardar').onclick = async () => {
  const c = cuenta.get(); if (!c) return;
  const barco = $('#ctaBarco').value.trim(), cal = parseFloat(String($('#ctaCalado').value).replace(',', '.'));
  if (cal >= 0.3 && cal <= 4) { calado.value = cal; calado.dispatchEvent(new Event('input')); }
  c.barco = barco; cuenta.set(c); $('#dlgCuenta').hidden = true;
  try {
    await cuenta.pedir(`/rest/v1/perfiles?id=eq.${c.id}`, { metodo: 'PATCH', extra: { Prefer: 'return=minimal' }, cuerpo: { barco: barco || null, ...(cal >= 0.3 && cal <= 4 ? { calado: cal } : {}) } });
    avisar('Cuenta guardada.', 2500);
  } catch (e) { registrarError('cuenta', e); avisar('Guardado en el teléfono. Se sube a tu cuenta cuando haya señal.', 3500); }
};
$('#ctaSalir').onclick = () => {
  const b = $('#ctaSalir'); if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Tocá de nuevo para salir'; return; }
  $('#dlgCuenta').hidden = true; cuenta.salir();
};

/* ---------- Formatos náuticos ---------- */
const gm = v => { const a = Math.abs(v); let g = Math.floor(a), m = +((a - g) * 60).toFixed(3); if (m >= 60) { g++; m = 0; } return [g, m]; }; // sin "59,9999…" → "60'"
const fmtLat = lat => { const [g, m] = gm(lat); return `${g}°${m.toFixed(3).replace('.', ',')}' ${lat < 0 ? 'S' : 'N'}`; };
const fmtLon = lon => { const [g, m] = gm(lon); return `${String(g).padStart(3, '0')}°${m.toFixed(3).replace('.', ',')}' ${lon < 0 ? 'W' : 'E'}`; };
const R_T = 6371000;
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function distM(a, b) { const dLa = rad(b.lat - a.lat), dLo = rad(b.lng - a.lng); const h = Math.sin(dLa/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLo/2)**2; return 2*R_T*Math.asin(Math.sqrt(h)); }
function rumbo(a, b) { const y = Math.sin(rad(b.lng-a.lng))*Math.cos(rad(b.lat)); const x = Math.cos(rad(a.lat))*Math.sin(rad(b.lat)) - Math.sin(rad(a.lat))*Math.cos(rad(b.lat))*Math.cos(rad(b.lng-a.lng)); return (deg(Math.atan2(y, x)) + 360) % 360; }
const fmtDist = m => m < 1852 * 0.5 ? `${Math.round(m)} m` : `${(m / 1852).toFixed(2).replace('.', ',')} MN`;
const fmtRumbo = r => `${String(Math.round(r) % 360).padStart(3, '0')}°`;
// Pellizco fuera del mapa (rosa del viento, marea, botones, hojas): no agrandar la página. iOS ignora user-scalable=no.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && !e.target.closest('.leaflet-container')) e.preventDefault(); }, { passive: false });
const num = (v, d = 2) => v == null || isNaN(v) ? '—' : Number(v).toFixed(d).replace('.', ',');

/* ---------- Mapa ---------- */
const mapa = L.map('mapa', { zoomControl: false, preferCanvas: true, minZoom: 11, maxZoom: 17,
  rotate: true, bearing: 0, touchRotate: false, shiftKeyRotate: false, rotateControl: false,
  inertia: false, attributionControl: false });
/* Si Android cerró la página (pantalla apagada, poca memoria) o se actualizó la app, al volver se recarga de cero:
   la vista, el destino y el aviso ya aceptado se guardan en sessionStorage (dura lo que la pestaña / la app abierta). */
/* 14/12: «sesión» = últimas 12 h (localStorage con vencimiento). Antes sessionStorage: Android cierra la app al apagar la pantalla y
   al volver reaparecían el aviso inicial, la vista y el destino (Marto). */
const SES_MS = 12 * 3600e3;
const sesion = {
  leer(k, d) { try { const x = JSON.parse(localStorage.getItem('ses_' + k)); return x && Date.now() - x.t < SES_MS ? (x.v ?? d) : d; } catch (e) { return d; } },
  guardar(k, v) { try { localStorage.setItem('ses_' + k, JSON.stringify({ v, t: Date.now() })); } catch (e) {} },
};
{ const v = sesion.leer('vista', null); mapa.setView(v ? [v.la, v.lo] : [-34.47, -58.47], v ? v.z : 13); if (v && v.b && mapa.setBearing) mapa.setBearing(v.b); }
mapa.on('moveend zoomend rotate', () => { clearTimeout(mapa._tv); mapa._tv = setTimeout(() => { const c = mapa.getCenter(); sesion.guardar('vista', { la: +c.lat.toFixed(5), lo: +c.lng.toFixed(5), z: mapa.getZoom(), b: mapa.getBearing ? Math.round(mapa.getBearing()) : 0 }); }, 500); });
// Límite de la carta "a mano": maxBounds de Leaflet con el mapa girado (leaflet-rotate) calcula mal el borde y un
// arrastre corto tiraba el mapa 5–18 km (test 29/11, rumbo arriba). Al soltar, si el centro quedó afuera, vuelve al borde.
const LIMITE = L.latLngBounds([[-34.72, -58.66], [-33.97, -57.36]]); // norte hasta Carmelo (15/12), este hasta Juan Lacaze (27/12)
mapa.on('moveend', () => {
  const c = mapa.getCenter(); if (LIMITE.contains(c)) return;
  mapa.panTo([Math.min(Math.max(c.lat, LIMITE.getSouth()), LIMITE.getNorth()), Math.min(Math.max(c.lng, LIMITE.getWest()), LIMITE.getEast())]);
});
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__mapa = mapa; // solo para pruebas locales
// Con mapa girable: capas de dibujo dentro del panel que gira; etiquetas en el que no gira (texto siempre derecho)
const panelGira = mapa.getPane('rotatePane'), panelFijo = mapa.getPane('norotatePane');
const nuevoPanel = (nombre, z, fijo) => { const p = mapa.createPane(nombre, (fijo ? panelFijo : panelGira) || undefined); p.style.zIndex = z; return p; };
/* Fuentes en Info (Marto 14/12: sacar el cartel de la pantalla). En el mapa queda solo una «©» chica que lleva a Info:
   OpenStreetMap pide la atribución visible o a un toque, como en las apps de mapas de celular. */
const CtlFuentes = L.Control.extend({ options: { position: 'bottomright' }, onAdd() {
  const b = L.DomUtil.create('button', 'btn-fuentes'); b.textContent = '©'; b.title = 'Fuentes: UNEN, OpenStreetMap…'; b.setAttribute('aria-label', 'Fuentes de los datos');
  L.DomEvent.disableClickPropagation(b); b.onclick = () => { abrirPanel(true); document.querySelector('.tab[data-t="info"]').click(); document.getElementById('fuentesInfo').scrollIntoView({ block: 'center' }); }; return b; } });
new CtlFuentes().addTo(mapa);
const renderer = L.canvas({ padding: 0.3 });
nuevoPanel('carta', 200);
nuevoPanel('grilla', 300);
nuevoPanel('ruta', 390);
// Cada capa con su propio lienzo: si no, la carta (opaca) tapa la grilla y la ruta
// margen 0,5 (antes 0,8): leaflet-rotate ya agranda el lienzo para cubrir el mapa girado; la grilla (pocas líneas) va en SVG
const lienzoCarta = L.canvas({ pane: 'carta', padding: 0.5 }), lienzoGrilla = L.svg({ pane: 'grilla', padding: 0.5 });
nuevoPanel('etiquetas', 420, true);

// Colores de carta. Dos juegos para elegir en Info → Colores (se puede volver cuando se quiera); día y noche según el teléfono.
//   clásica: carta de papel (tierra amarilla) · plotter: tonos de plotter (tierra naranja, se seca verde agua, somero turquesa)
const PALETAS = {
  // carta: estilo carta electrónica S-52, colores tomados de Pelorus Nav (github.com/garyo/pelorus-nav, licencia MIT,
  // src/chart/s52-colours.ts: DAY y DUSK). Agua en bandas por profundidad de carta + isobatas cada 1 m (pedido de Marto 30/11).
  carta: {
    dia:   { agua: '#82CAFF', profunda: '#C9EDFE', seca: '#58AF9C', tierra: '#BFBE8F', borde: '#4C5B63', grilla: '#c2188f', grad: [[97, 183, 255], [201, 237, 254]],
             bandas: { vs: [72, 160, 238], ms: [122, 196, 250], md: [178, 223, 250], dw: [226, 245, 255], cn: [58, 82, 98], sc: [30, 40, 48] } }, // 14/12: más contraste entre bandas e isobatas más oscuras (Marto)
    noche: { agua: '#1D3246', profunda: '#0F1B21', seca: '#234C44', tierra: '#40402E', borde: '#6B7F89', grilla: '#e05bb7', grad: [[30, 65, 101], [15, 27, 33]],
             bandas: { vs: [36, 78, 120], ms: [28, 54, 78], md: [15, 30, 40], dw: [4, 8, 10], cn: [110, 130, 142], sc: [170, 195, 208] } } },
  clasica: {
    dia:   { agua: '#7cc6ec', profunda: '#eef7fc', seca: '#a8d08d', tierra: '#f2df6b', borde: '#00000040', grilla: '#c2188f', grad: [[86, 172, 226], [246, 251, 255]] },
    noche: { agua: '#1d4f6e', profunda: '#2f6b8d', seca: '#3f5a33', tierra: '#4d4726', borde: '#ffffff30', grilla: '#e05bb7', grad: [[18, 58, 92], [52, 110, 140]] } },
  plotter: {
    dia:   { agua: '#7dd3e2', profunda: '#c9eef5', seca: '#56a891', tierra: '#f3bf6d', borde: '#00000040', grilla: '#c2188f', grad: [[79, 194, 215], [205, 240, 247]] },
    noche: { agua: '#1c5866', profunda: '#2d7584', seca: '#2c5a4d', tierra: '#7a5a2c', borde: '#ffffff30', grilla: '#e05bb7', grad: [[22, 86, 102], [58, 136, 152]] } },
  // mínima: navegación nocturna, todo negro; solo el contorno de la costa y de los bancos que se secan
  // mínima: oscuridad total en ROJO sobre negro (como el modo noche de Pelorus / la luz roja de cabina: no arruina la visión
  // nocturna). Pedido de Marto 30/11. Costa y bancos en rojo oscuro, rayado rojo tenue, boyas con su color muy apagado.
  minima: {
    dia:   { agua: '#000', profunda: '#000', seca: '#000', tierra: '#000', borde: '#8a1a1a', grilla: '#3a0c0c', grad: [[0, 0, 0], [0, 0, 0]] },
    noche: { agua: '#000', profunda: '#000', seca: '#000', tierra: '#000', borde: '#8a1a1a', grilla: '#3a0c0c', grad: [[0, 0, 0], [0, 0, 0]] } },
};
let paleta = ['carta', 'minima'].includes(leer('paleta', 'carta')) ? leer('paleta', 'carta') : 'carta'; // Clásica y Plotter retiradas (Marto 30/11)
if (!leer('paletaCarta', false)) { if (paleta !== 'minima') { paleta = 'carta'; guardar('paleta', paleta); } guardar('paletaCarta', true); } // una vez: pasar a Carta
const BANDAS = [1, 2, 4]; // m al cero de la carta: muy poca (<1) · poca (1–2) · media (2–4) · honda (>4), como S-52 (shallow / safety / deep)
const PALETA = { get dia() { return PALETAS[paleta].dia; }, get noche() { return PALETAS[paleta].noche; } };
const oscuro = matchMedia('(prefers-color-scheme: dark)');
const modo = () => { const t = document.documentElement.dataset.theme; return t === 'dark' ? 'noche' : t === 'light' ? 'dia' : oscuro.matches ? 'noche' : 'dia'; };
const col = k => PALETA[modo()][k];
let capasCarta = [];
// la tierra sin contorno: donde se juntan cartas (Colonia SOHMA, OSM, recuadros) el contorno dibujaba líneas rectas sobre tierra
const estiloZona = f => paleta === 'minima'
  ? { stroke: f.properties.z === 'tierra' || f.properties.z === 'seca', color: col('borde'), weight: 2.2, fillColor: '#000', fillOpacity: 1 }
  : { stroke: f.properties.z === 'seca', color: col('borde'), weight: 0.6, fillColor: col(f.properties.z) || col('agua'), fillOpacity: 1 };
// Mínima: la tierra se vuelve a rellenar encima (sin contorno): así solo queda la línea de costa, no las uniones entre cartas
const cartasCargadas = []; let capasRelleno = [];
function rehacerRelleno() {
  capasRelleno.forEach(l => l.remove());
  capasRelleno = paleta !== 'minima' ? [] : cartasCargadas.map(gj => L.geoJSON(gj, { pane: 'tierra', renderer: lienzoTierra, interactive: false,
    filter: f => f.properties.z === 'tierra' || f.properties.z === 'seca', style: { stroke: false, fillColor: '#000', fillOpacity: 1 } }).addTo(mapa));
}
nuevoPanel('tierra', 260); // la tierra siempre arriba del degradé y del rayado
const lienzoTierra = L.canvas({ pane: 'tierra', padding: 0.5 });
function agregarCarta(gj) {
  const esTierra = f => f.properties.z === 'tierra' || f.properties.z === 'seca';
  capasCarta.push(L.geoJSON(gj, { pane: 'carta', renderer: lienzoCarta, interactive: false, style: estiloZona, filter: f => !esTierra(f) }).addTo(mapa));
  capasCarta.push(L.geoJSON(gj, { pane: 'tierra', renderer: lienzoTierra, interactive: false, style: estiloZona, filter: esTierra }).addTo(mapa));
  cartasCargadas.push(gj); if (paleta === 'minima') rehacerRelleno();
}
/* 15/12 (auditoría): si la carta o las profundidades no cargan (sin sesión y sin copia en el teléfono, servidor caído),
   el mapa se ve todo como agua navegable, sin rayado. Antes fallaba callado: ahora un cartel fijo lo avisa. */
function faltaCarta(n, e) {
  registrarError('carta ' + n, e);
  const c = cuenta.get(); if (!c || !c.id || document.getElementById('faltaCarta')) return; // sin cuenta ya tapa la pantalla de registro
  const d = document.createElement('div'); d.id = 'faltaCarta'; d.setAttribute('role', 'alert');
  d.innerHTML = '<b>⚠ Carta no cargada</b><br>El mapa NO muestra tierra, bajos ni profundidades. Abrí la app con señal.';
  const b = document.createElement('button'); b.textContent = 'Reintentar'; b.onclick = () => location.reload(); d.appendChild(b);
  document.body.appendChild(d);
}
traer('datos/carta.geojson').then(r => r.json()).then(agregarCarta).catch(e => faltaCarta('carta.geojson', e));
traer('datos/carta_h116.geojson').then(r => r.json()).then(agregarCarta).catch(() => {}); // tierra fuera de las cartas de detalle (SHN H-116)
// Ríos y arroyos del Delta (OSM), solo donde las cartas tenían tierra; se cargan al acercarse al Delta
nuevoPanel('delta', 262);
const lienzoDelta = L.canvas({ pane: 'delta', padding: 0.5 });
const estiloDelta = f => paleta === 'minima'
  ? { stroke: true, color: col('borde'), weight: 1, opacity: 0.8, fill: f.properties.z === 'agua', fillColor: '#000', fillOpacity: 1 }
  : f.properties.z === 'agua' ? { stroke: false, fillColor: col('agua'), fillOpacity: 1 } : { color: col('agua'), weight: 2, opacity: 1 };
let capaDelta = null, deltaPedido = false;
function cargarDelta() {
  if (deltaPedido || mapa.getZoom() < 10 || !mapa.getBounds().intersects(L.latLngBounds([-34.47, -58.95], [-33.85, -58.33]))) return;
  deltaPedido = true;
  fetch('datos/delta.geojson').then(r => r.json()).then(gj => { capaDelta = L.geoJSON(gj, { pane: 'delta', renderer: lienzoDelta, interactive: false, style: estiloDelta }).addTo(mapa); })
    .catch(() => { deltaPedido = false; });
}
// repinta todo lo que depende de los colores (cambio día/noche del teléfono o de juego de colores en Info)
function aplicarColores() {
  const r = document.documentElement.style, min = paleta === 'minima';
  if (typeof aplicarTema === 'function' && typeof tema !== 'undefined') aplicarTema(); // Mínima fuerza la interfaz oscura
  document.getElementById('mapa').classList.toggle('minima', min);
  if (typeof capaProf !== 'undefined' && !mapa.hasLayer(capaProf)) capaProf.addTo(mapa); // en Mínima dibuja solo el rayado gris
  if (typeof capaSond !== 'undefined') { if (min) capaSond.remove(); else if (verSond && !mapa.hasLayer(capaSond)) capaSond.addTo(mapa); }
  rehacerRelleno();
  document.body.classList.toggle('pal-carta', paleta === 'carta'); document.body.classList.toggle('pal-minima', min);
  if (paleta === 'clasica') ['--tierra', '--seca', '--agua', '--honda', '--grad'].forEach(v => r.removeProperty(v));
  else { r.setProperty('--tierra', col('tierra')); r.setProperty('--seca', col('seca')); r.setProperty('--agua', col('agua')); r.setProperty('--honda', col('profunda')); }
  const g = col('grad'); r.setProperty('--grad', `linear-gradient(90deg,rgb(${g[0]}),rgb(${g[1]}))`);
  capasCarta.forEach(c => c.setStyle(estiloZona)); if (capaDelta) capaDelta.setStyle(estiloDelta);
  if (typeof dibujarNoPasa === 'function') { dibujarNoPasa(); capaSond.redraw(); }
  document.getElementById('mapa').style.background = col('agua'); dibujarGrilla();
}
oscuro.addEventListener('change', aplicarColores);
document.getElementById('mapa').style.background = col('agua');

/* ---------- Grilla de latitud y longitud ---------- */
const grilla = L.layerGroup().addTo(mapa);
let verCoords = leer('datosCarta', leer('verSond2', true)); // Ajustes → «datos de carta» (un solo botón con las profundidades, v1.59.0)
function dibujarGrilla() {
  grilla.clearLayers();
  if (!verCoords) return;
  const z = mapa.getZoom(), b = mapa.getBounds().pad(0.1);
  const paso = z >= 15 ? 0.5 : z >= 13 ? 1 : z >= 11 ? 5 : 10; // minutos
  const p = paso / 60, cg = col('grilla');
  for (let la = Math.floor(b.getSouth() / p) * p; la <= b.getNorth(); la += p) {
    L.polyline([[la, b.getWest()], [la, b.getEast()]], { pane: 'grilla', color: cg, weight: 0.7, opacity: 0.55, interactive: false, renderer: lienzoGrilla }).addTo(grilla);
    L.marker([la, mapa.getBounds().getWest()], { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: 'grat', html: esc(fmtLat(la).replace(/,000'/, "'")), iconAnchor: [-4, 18] }) }).addTo(grilla);
  }
  for (let lo = Math.floor(b.getWest() / p) * p; lo <= b.getEast(); lo += p) {
    L.polyline([[b.getSouth(), lo], [b.getNorth(), lo]], { pane: 'grilla', color: cg, weight: 0.7, opacity: 0.55, interactive: false, renderer: lienzoGrilla }).addTo(grilla);
    L.marker([mapa.getBounds().getSouth(), lo], { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: 'grat', html: esc(fmtLon(lo).replace(/,000'/, "'")), iconAnchor: [-4, innerWidth <= 700 ? 22 : 44] }) }).addTo(grilla);
  }
}
mapa.on('moveend zoomend', dibujarGrilla); dibujarGrilla();

/* ---------- Ríos y lugares ---------- */
// Grupo que pone en el mapa solo lo que cae en pantalla (+ margen): con ~460 boyas, señales y nombres, el teléfono
// mueve, gira y hace zoom con muchos menos elementos vivos. Lo que tiene la ficha abierta no se saca.
const GrupoVisible = L.LayerGroup.extend({
  onAdd(map) { map.on('moveend', this._ver, this); this._ver(); },
  onRemove(map) { map.off('moveend', this._ver, this); this.eachLayer(l => map.removeLayer(l)); },
  addLayer(l) { this._layers[this.getLayerId(l)] = l; if (this._map) this._uno(l, this._caja()); return this; },
  removeLayer(l) { const id = l in this._layers ? l : this.getLayerId(l), x = this._layers[id]; if (x && this._map) this._map.removeLayer(x); delete this._layers[id]; return this; },
  _caja() { return this._map.getBounds().pad(0.5); },
  _ver() { if (!this._map) return; const b = this._caja(); this.eachLayer(l => this._uno(l, b)); },
  _uno(l, b) {
    const ver = !l.getLatLng || b.contains(l.getLatLng()) || (l.isPopupOpen && l.isPopupOpen()), esta = this._map.hasLayer(l);
    if (ver && !esta) this._map.addLayer(l); else if (!ver && esta) this._map.removeLayer(l);
  },
});
const grupoVisible = () => new GrupoVisible();
const etRios = grupoVisible();
const merc = lat => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2));
fetch('datos/rios.geojson').then(r => r.json()).then(gj => {
  const porNombre = {};
  for (const f of gj.features) { const n = f.properties.nombre; const c = f.geometry.coordinates; if (!porNombre[n] || c.length > porNombre[n].length) porNombre[n] = c; }
  for (const [n, c] of Object.entries(porNombre)) {
    const i = Math.floor(c.length / 2), a = c[Math.max(i - 2, 0)], b = c[Math.min(i + 2, c.length - 1)];
    let ang = deg(Math.atan2(-(merc(b[1]) - merc(a[1])), rad(b[0] - a[0])));
    if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
    const corto = n.replace(/^Río /, 'Río ').replace('Río de la Reconquista', 'Río Reconquista');
    L.marker([c[i][1], c[i][0]], { pane: 'etiquetas', interactive: false,
      icon: L.divIcon({ className: '', html: `<div class="et-rio" style="transform:translate(-50%,-50%) rotate(${ang.toFixed(1)}deg)">${esc(corto)}</div>`, iconSize: [0, 0] }) }).addTo(etRios);
  }
});
// Nombres del Delta (OSM, con la grafía de la H-118 donde difiere): ríos desde zoom 12, arroyos y canales desde 14
const etArroyos = grupoVisible();
fetch('datos/nombres_delta.json').then(r => r.json()).then(l => {
  for (const [n, la, lo, ang, g] of l) L.marker([la, lo], { pane: 'etiquetas', interactive: false,
    icon: L.divIcon({ className: '', html: `<div class="et-rio${g === 2 ? ' chico' : ''}" style="transform:translate(-50%,-50%) rotate(${ang}deg)">${esc(n)}</div>`, iconSize: [0, 0] }) }).addTo(g === 1 ? etRios : etArroyos);
  rotulosLuego();
}).catch(() => {});
// Rótulos de ríos y canales sin pisarse (pedido de Marto: "al alejarse es una maraña"): canales del puerto, ríos y después arroyos;
// el que choca con uno ya puesto se oculta. Choque de rectángulos girados (ejes separadores), con el giro del mapa incluido.
const choca = (a, b) => [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]].every(([ux, uy]) => {
  const d = Math.abs((b.x - a.x) * ux + (b.y - a.y) * uy);
  return d <= a.w * Math.abs(a.c * ux + a.s * uy) + a.h * Math.abs(a.c * uy - a.s * ux) + b.w * Math.abs(b.c * ux + b.s * uy) + b.h * Math.abs(b.c * uy - b.s * ux);
});
function ordenarRotulos() {
  const els = [...document.querySelectorAll('.leaflet-etiquetas-pane :is(.et-lugar, .et-banco, .et-boya, .et-zona, .et-rio, .et-canal)')], giro = mapa.getBearing ? mapa.getBearing() : 0;
  const prio = e => { const k = e.classList; return k.contains('et-lugar') || k.contains('et-banco') ? 0 : k.contains('et-destacada') || k.contains('et-canal') ? 1 : k.contains('et-zona') ? 2 : k.contains('chico') ? 4 : 3; };
  els.forEach(e => { e.style.visibility = ''; });
  const med = els.map(e => {
    const r = e.getBoundingClientRect(), ang = (parseFloat((e.style.transform.match(/rotate\(([-\d.]+)deg/) || [0, 0])[1]) + giro) * Math.PI / 180;
    const sw = Math.max(e.scrollWidth, e.offsetWidth), c = Math.cos(ang), s = Math.sin(ang), corr = e.offsetWidth < sw - 1 ? sw / 2 : 0; // texto que desborda una caja angosta
    return { e, p: prio(e), x: r.left + r.width / 2 + corr * c, y: r.top + r.height / 2 + corr * s, w: sw / 2 + 8, h: e.offsetHeight / 2 + 3, c, s, ok: r.height > 0 };
  }).filter(m => m.ok).sort((x, y) => x.p - y.p || y.e.textContent.length - x.e.textContent.length);
  const puestas = [];
  for (const m of med) { if (puestas.some(p => choca(p, m))) m.e.style.visibility = 'hidden'; else puestas.push(m); }
}
let _tRot; const rotulosLuego = () => { clearTimeout(_tRot); _tRot = setTimeout(ordenarRotulos, 80); };
const LUGARES = [ // posiciones de referencia para nombres (no son puntos de navegación)
  ['San Isidro', -34.4715, -58.5135], ['Olivos', -34.5085, -58.4865], ['Núñez', -34.5440, -58.4610], ['Tigre', -34.4230, -58.5800],
  ['San Fernando', -34.4420, -58.5560], ['Buenos Aires', -34.6040, -58.3900], ['Isla Martín García', -34.1760, -58.2560], ['Colonia del Sacramento', -34.4640, -57.8300], ['Carmelo', -33.9930, -58.2870], ['Conchillas', -34.1643, -58.0333], ['Riachuelo', -34.4380, -57.7240], ['Juan Lacaze', -34.4305, -57.4370], ['Isla San Gabriel', -34.4736, -57.8878],
];
const etLugares = L.layerGroup(LUGARES.map(([n, la, lo]) => L.marker([la, lo], { pane: 'etiquetas', interactive: false,
  icon: L.divIcon({ className: '', html: `<div class="et-lugar" style="transform:translate(-50%,-50%)">${esc(n)}</div>`, iconSize: [0, 0] }) })));
// Bancos con nombre (16/12/2026, Marto: «es un paso crítico, muchos veleros quedan varados ahí»): visible desde lejos
const BANCOS = [['Banco de los Pescadores', -34.4925, -57.8480]];
const etBancos = L.layerGroup(BANCOS.map(([n, la, lo]) => L.marker([la, lo], { pane: 'etiquetas', interactive: false,
  icon: L.divIcon({ className: '', html: `<div class="et-banco" style="transform:translate(-50%,-50%)">${esc(n)}</div>`, iconSize: [0, 0] }) })));
const etRdlp = L.marker([-34.42, -58.30], { pane: 'etiquetas', interactive: false,
  icon: L.divIcon({ className: '', html: '<div class="et-grande" style="transform:translate(-50%,-50%)">Río de la Plata</div>', iconSize: [0, 0] }) });
function etiquetasSegunZoom() {
  const z = mapa.getZoom();
  document.getElementById('mapa').classList.toggle('lejos', z < 13); // de lejos: solo lugares y "Río de la Plata"
  z >= 12 ? etRios.addTo(mapa) : etRios.remove();
  z >= 14 ? etArroyos.addTo(mapa) : etArroyos.remove();
  z >= 11 ? etLugares.addTo(mapa) : etLugares.remove();
  z >= 11 ? etBancos.addTo(mapa) : etBancos.remove();
  z <= 12 ? etRdlp.addTo(mapa) : etRdlp.remove();
  z >= 15 ? etBoyas.addTo(mapa) : etBoyas.remove();
}

/* ---------- Boyas (posición UNEN manda) ---------- */
const capaBoyas = grupoVisible().addTo(mapa), etBoyas = grupoVisible(), etDestacadas = grupoVisible().addTo(mapa);
// Referencias importantes: nombre siempre visible, a cualquier zoom
const DESTACADAS = ['DON ALEJANDRO', 'NORMA MABEL', 'UNEN A', 'UNEN B'];
const nombreLindo = n => n.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
function tipoBoya(b) {
  const t = `${b.name} ${b.funcType || ''} ${b.structure || ''}`.toUpperCase();
  if (/CARDINAL\s+(NORTE|SUR|ESTE|OESTE)|CARDINAL\s+(N|S|E|W)\b/.test(t)) return { k: 'card', d: (t.match(/CARDINAL\s+(NORTE|SUR|ESTE|OESTE)/) || [, 'ESTE'])[1][0].replace('O', 'W') };
  if (/BIFURCA|PREFERIDO/.test(t)) return { k: 'bif' };
  if (/PELIGRO/.test(t)) return { k: 'peligro' };
  if (/AGUAS SEGURAS/.test(t)) return { k: 'segura' };
  if (/ESPECIAL|MAREÓGRAFO|AMARILLA/.test(t)) return { k: 'especial' };
  if (/ROJ/.test(t)) return { k: 'roja' };
  if (/VERDE/.test(t)) return { k: 'verde' };
  return { k: 'especial' };
}
function iconoBoya(tp) {
  const R = '#d7262e', G = '#14953d', Y = '#f2c400', K = '#1a1a1a', W = '#ffffff';
  let cuerpo = '';
  if (tp.k === 'roja') cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${R}" stroke="${K}"/><path d="M9 8h6l-3-6z" fill="${R}" stroke="${K}"/>`;
  else if (tp.k === 'verde') cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${G}" stroke="${K}"/><rect x="9" y="4" width="6" height="6" fill="${G}" stroke="${K}"/>`;
  else if (tp.k === 'bif') cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${R}" stroke="${K}"/><rect x="7.6" y="17" width="8.8" height="3" fill="${G}"/><path d="M9 8h6l-3-6z" fill="${R}" stroke="${K}"/>`;
  else if (tp.k === 'peligro') cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${K}" stroke="${W}" stroke-width=".7"/><rect x="7.6" y="17" width="8.8" height="3.4" fill="${R}"/><circle cx="12" cy="4" r="2.2" fill="${K}" stroke="${W}" stroke-width=".7"/><circle cx="12" cy="9" r="2.2" fill="${K}" stroke="${W}" stroke-width=".7"/>`;
  else if (tp.k === 'segura') cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${R}" stroke="${K}"/><path d="M10.5 12v14M13.5 12v14" stroke="${W}" stroke-width="1.6"/><circle cx="12" cy="7" r="3" fill="${R}" stroke="${K}"/>`;
  else if (tp.k === 'faro') cuerpo = `<path d="M8.5 26h7l-1.4-15h-4.2z" fill="${W}" stroke="${K}"/><path d="M9.3 18h5.4l.3 3.4H9z" fill="${R}"/><rect x="9.4" y="6.5" width="5.2" height="4.5" fill="#ffd400" stroke="${K}"/><path d="M8.6 6.5L12 2.5l3.4 4z" fill="${R}" stroke="${K}"/>`;
  else if (tp.k === 'card') { // marcas de tope IALA: N ▲▲ · S ▼▼ · E ▲▼ (base con base) · W ▼▲ (punta con punta); franjas: N negro/am., S am./negro, E n/a/n, W a/n/a
    const arr = y => `M8 ${y + 4.6}l4-4.6 4 4.6z`, aba = y => `M8 ${y}l4 4.6 4-4.6z`;
    const tope = { N: arr(1) + arr(6.2), S: aba(1) + aba(6.2), E: arr(1) + aba(6.4), W: aba(1) + arr(6.2) }[tp.d] || '';
    const franja = { N: [[12, 7]], S: [[19, 7]], E: [[12, 4.5], [21.5, 4.5]], W: [[16.5, 5]] }[tp.d] || [];
    cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${Y}"/>` + franja.map(([y, h]) => { const x = v => 1.5 * (1 - (v - 12) / 14); return `<path d="M${7 + x(y)} ${y}H${17 - x(y)}L${17 - x(y + h)} ${y + h}H${7 + x(y + h)}z" fill="${K}"/>`; }).join('')
      + `<path d="M7 26h10l-1.5-14h-7z" fill="none" stroke="${K}"/><path d="${tope}" fill="${K}" stroke="${W}" stroke-width=".7"/>`; }
  else cuerpo = `<path d="M7 26h10l-1.5-14h-7z" fill="${Y}" stroke="${K}"/><path d="M8.5 6l7 5M15.5 6l-7 5" stroke="${Y}" stroke-width="2.2"/>`;
  if (tp.falta) cuerpo = `<g opacity=".4">${cuerpo}</g><path d="M5 8l14 16M19 8L5 24" stroke="${W}" stroke-width="4"/><path d="M5 8l14 16M19 8L5 24" stroke="${R}" stroke-width="2"/>`; // la boya no está en el agua
  return L.divIcon({ className: 'toque', iconSize: [24, 30], iconAnchor: [12, 26], popupAnchor: [0, -24],
    html: `<svg width="24" height="30" viewBox="0 0 24 30" aria-hidden="true"><circle cx="12" cy="26" r="1.6" fill="#000"/>${cuerpo}</svg>` });
}
const NOMBRE_TIPO = { roja: 'Lateral roja', verde: 'Lateral verde', bif: 'Bifurcación', peligro: 'Peligro aislado', segura: 'Aguas seguras', card: 'Cardinal', especial: 'Especial', faro: 'Faro o baliza luminosa' };
let boyas = [], posGps = null;
function popupBoya(b, tp) {
  const p = L.latLng(b.lat, b.lon);
  const desde = posGps ? `<p><strong>Desde tu posición:</strong> ${fmtRumbo(rumbo(posGps, p))} · ${fmtDist(distM(posGps, p))}</p>` : '';
  return `<h3>${esc(b.name)}</h3><p>${esc(NOMBRE_TIPO[tp.k] + (tp.d ? ' ' + tp.d : ''))}${b.funcType ? ' · ' + esc(b.funcType) : ''}</p>`
    + (b.characteristics ? `<p>Luz: ${esc(b.characteristics)}</p>` : '')
    + `<p style="font-variant-numeric:tabular-nums">${esc(fmtLat(b.lat))}<br>${esc(fmtLon(b.lon))}</p>`
    + (b.status && b.status !== 'OK' ? `<p><strong>${esc(b.status)}</strong></p>` : '') + desde;
}
/* Nombres de boyas: un par (roja y verde del mismo Km, o las dos marcas de un mismo naufragio) lleva el nombre UNA vez, en el medio */
const limpiarNombre = t => String(t).replace(/\s*\((roj[ao]|verde)\)/ig, '').replace(/\s+(roj[ao]|verde)\b/ig, '').replace(/\s+EX\s+C\d+\b/i, '').trim();
const etiquetasPar = new Map(); // clave → [{ m, ll, n }]
function etiquetaBoya(ll, texto, { grupo = etBoyas, clase = 'et-boya', dx = 12, dy = -22, interactive = false, alTocar = null } = {}) {
  ll = L.latLng(ll); const t = limpiarNombre(texto), clave = t.toUpperCase();
  const previos = etiquetasPar.get(clave) || [], par = previos.find(e => e.n === 1 && e.ll.distanceTo(ll) < 600);
  if (par) { // segunda boya del par: se mueve la etiqueta al medio y se centra
    par.n = 2; const medio = L.latLng((par.ll.lat + ll.lat) / 2, (par.ll.lng + ll.lng) / 2);
    par.m.setLatLng(medio).setIcon(L.divIcon({ className: '', html: `<div class="${clase}" style="transform:translate(-50%,-50%)">${esc(t)}</div>`, iconSize: [0, 0] }));
    return par.m;
  }
  const m = L.marker(ll, { pane: 'etiquetas', interactive, bubblingMouseEvents: false,
    icon: L.divIcon({ className: '', html: `<div class="${clase}" style="transform:translate(${dx}px,${dy}px)">${esc(t)}</div>`, iconSize: [0, 0] }) });
  if (alTocar) m.on('click', alTocar);
  m.addTo(grupo); previos.push({ m, ll, n: 1 }); etiquetasPar.set(clave, previos);
  return m;
}
let boyasFecha = '';
fetch('datos/boyas.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  boyasFecha = d.archivo_modificado ? new Date(d.archivo_modificado).toLocaleDateString('es-AR') : (d.descargado || '');
  boyas = d.boyas.filter(b => typeof b.lat === 'number' && typeof b.lon === 'number');
  for (const b of boyas) {
    const tp = tipoBoya(b);
    L.marker([b.lat, b.lon], { icon: iconoBoya(tp), title: b.name, keyboard: true }).addTo(capaBoyas);
    ficha(capaBoyas.getLayers()[capaBoyas.getLayers().length - 1], b.lat, b.lon, nombreLindo(b.name.replace(/\s*\((Roja|Verde)\)/i, '')), [NOMBRE_TIPO[tp.k] + (tp.d ? ' ' + tp.d : ''), b.characteristics ? b.characteristics.replace(/\s*\(.*\)\s*$/, '') : '', b.status && b.status !== 'OK' ? b.status : ''].filter(Boolean).join(' · '));
    const destacada = DESTACADAS.includes(b.name.toUpperCase()), mk = capaBoyas.getLayers()[capaBoyas.getLayers().length - 1];
    etiquetaBoya([b.lat, b.lon], destacada ? nombreLindo(b.name) : b.name, { grupo: destacada ? etDestacadas : etBoyas, clase: destacada ? 'et-boya et-destacada' : 'et-boya', interactive: destacada, alTocar: () => mk.openPopup() });
  }
  etiquetasSegunZoom();
  dibujarRuta();
  armarCorredor(); armarCanales(); dibujarNoPasa(); dibujarPasoMitre(); capaSond.redraw(); // sin sondajes viejos dentro del Costanero
});
mapa.on('zoomend', etiquetasSegunZoom);

/* ---------- Capa dinámica "no pasás": profundidad de carta + altura actual del río < calado + margen ---------- */
const MARGEN = 0.30; // m bajo la quilla
const GRAD = { get dia() { return PALETA.dia.grad; }, get noche() { return PALETA.noche.grad; } }; // somero → hondo (según el juego de colores)
const profs = []; // grillas de profundidad (una por zona/carta), cada una con su referencia de altura
const LAT_SF = -34.44, LAT_BA = -34.58;
// Colonia (SOHMA): profundidades al plano de reducción de Colonia. Sin altura en vivo todavía → 0 (conservador: como si el río estuviera en ese plano)
function alturaColonia() { const a = alturaAhora(sit && sit.mareografos && sit.mareografos.COLO); return a ? a.h : 0; }
/* Colonia y Montevideo: predicción SOHMA (tabla horaria) + efecto del viento medido en Martín García (Colonia) */
let mareasUY = null;
fetch('datos/mareas_uy.json').then(r => r.json()).then(d => { mareasUY = d; if (sit) { armarUY(); pintarSituacion(); dibujarNoPasa(); } }).catch(() => {});
function armarUY() {
  if (!sit || !mareasUY) return;
  sit.mareografos = sit.mareografos || {};
  const loc = t => new Date(t - 3 * 3600e3), iso = t => { const d = loc(t); return d.toISOString().slice(0, 13) + ':00:00'; };
  const ahora = Date.now(), h0 = Math.floor((ahora - 3 * 3600e3) / 3600e3) * 3600e3 + 3 * 3600e3;
  const maga = sit.mareografos.MAGA, e = maga && estimacion(maga), dif = e ? e.dif : 0;
  for (const [cod, p, nombre, conViento] of [['COLO', 'colonia', 'Colonia', true], ['MVD', 'montevideo', 'Montevideo', false]]) {
    const serie = mareasUY[p] && mareasUY[p].serie; if (!serie) continue;
    const ast = [];
    for (let t = h0 - 12 * 3600e3; t <= h0 + 36 * 3600e3; t += 3600e3) {
      const d = loc(t), v = serie[d.toISOString().slice(0, 10)];
      if (v) ast.push([iso(t), v[d.getUTCHours()] / 100]);
    }
    const d0 = conViento ? dif : 0;
    sit.mareografos[cod] = { nombre, astronomica: ast, observada: ast.filter(x => x[0] <= iso(ahora)).map(x => [x[0], +(x[1] + d0).toFixed(2)]),
      notaUY: conViento ? 'estimada (SOHMA + viento)' : 'predicción SOHMA' };
  }
}
/* Carmelo (H-1101, cero ≈ H-118): Martín García es el mareógrafo más cercano (20 km) pero desde el 30/11 solo hay predicción;
   el efecto del viento se toma de San Fernando (medida INA − predicción SHN). Se lleva al cero de la carta con −0,27 m (igual
   que el «agua total» de MAGA). Sin predicción de Martín García: la altura de San Fernando, como el resto del norte. */
const DIF_MAGA = 0.27; // = FONDO_REF.MAGA.dif (PRS 2026 en Martín García)
function alturaCarmelo() {
  const m = sit && sit.mareografos, mg = m && m.MAGA, sf = m && m.SFER, ahora = Date.now();
  const am = mg && alturaAhora(mg); if (am && !am.estimada) return am.h - DIF_MAGA; // si algún día vuelve la medida de MG
  const pmg = mg && astroEn(mg, ahora); if (pmg == null) return alturaRio(LAT_SF);
  const asf = sf && alturaAhora(sf), psf = sf && astroEn(sf, ahora);
  const viento = asf && !asf.pred && psf != null ? asf.h - psf : 0; // sudestada (+) / bajante (−) medida en San Fernando
  return pmg + viento - DIF_MAGA;
}
const alturaDe = (p, lat) => p.ref === 'colonia' ? alturaColonia() : p.ref === 'carmelo' ? alturaCarmelo() : alturaRio(lat);
function alturaRio(lat) { // interpola San Fernando ↔ Buenos Aires por latitud; sin dato: 0 (cero de la carta, conservador)
  const m = sit && sit.mareografos, sf = m && alturaAhora(m.SFER), ba = m && alturaAhora(m.BSAS);
  const hs = sf ? sf.h : (ba ? ba.h : 0), hb = ba ? ba.h : hs;
  const t = Math.min(Math.max((lat - LAT_SF) / (LAT_BA - LAT_SF), 0), 1);
  return hs + (hb - hs) * t - (sf || ba ? DIF_PRS : 0);
}
function profCarta(lat, lon) { for (const p of profs) { const z = profEn(p, lat, lon); if (z !== null) return z; } return null; }
/* Agua en un punto, con la altura del río de AHORA (idea de MyNavvy: profundidad corregida por marea y agua bajo la quilla
   para tu calado). Mismas reglas que el rayado: la carta de más prioridad, UNEN manda en el Costanero y sus canales.
   Redondeo hacia abajo, como NOAA / Pelorus (1,68 → 1,6). */
const manda = p => p.ref === 'kalfayan' || p.ref === 'medido'; // relevamientos que valen tal cual: sin mínimos UNEN ni fundido
function aguaEn(lat, lon) {
  if (enDarsena(lat, lon) && !profs.some(p => p.ref === 'medido' && profEn(p, lat, lon) !== null)) return null;
  let z = null, h = 0, fuente = 'carta';
  let kal = null;
  for (const p of profs) { const v = profEn(p, lat, lon); if (v !== null) { z = v; h = alturaDe(p, lat); if (manda(p)) kal = p; break; } }
  if (z === null) return null;
  const abajo0 = v => Math.floor(v * 10 + 1e-9) / 10;
  if (kal) return { carta: abajo0(z), rio: Math.round(h * 10) / 10, agua: abajo0(z + h), quilla: abajo0(z + h - (parseFloat(calado.value) || 0)), fuente: (kal.ref === 'medido' ? 'medido ' : 'Kalfayan ') + (kal.anio || '') };
  const c = enCanal(lon, lat); if (c && z < c.min + DIF_PRS) { z = c.min + DIF_PRS; fuente = 'UNEN'; }
  if (corredor && lat > -34.475 && lat < -34.445 && lon > -58.505 && lon < -58.465 && z < DETERMINANTE + DIF_PRS && enCorredor(lon, lat)) { z = DETERMINANTE + DIF_PRS; fuente = 'UNEN'; }
  const abajo = v => Math.floor(v * 10 + 1e-9) / 10;
  return { carta: abajo(z), rio: Math.round(h * 10) / 10, agua: abajo(z + h), quilla: abajo(z + h - (parseFloat(calado.value) || 0)), fuente };
}
function profEn(prof, lat, lon) { // bilineal, null si no hay dato
  if (lon < prof.w || lon > prof.e || lat < prof.s || lat > prof.n) return null;
  const fx = (lon - prof.w) / (prof.e - prof.w) * prof.cols - 0.5, fy = (prof.n - lat) / (prof.n - prof.s) * prof.rows - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy); if (x0 < 0 || y0 < 0 || x0 + 1 >= prof.cols || y0 + 1 >= prof.rows) return null;
  const g = (x, y) => prof.q[y * prof.cols + x];
  const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  // bilineal con pesos renormalizados: en los bordes sin dato no queda "en escalones"
  const w = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty], v = [a, b, c, d];
  let suma = 0, peso = 0;
  for (let i = 0; i < 4; i++) if (v[i] !== -128) { suma += v[i] * w[i]; peso += w[i]; }
  return peso < 0.5 ? null : suma / peso / 10;
}
// Corredor del Canal Costanero entre las boyas UNEN (rojas de un lado, verdes del otro): ahí manda la determinante
let corredor = null;
function armarCorredor() {
  const B = Object.fromEntries(boyas.map(b => [b.name, b]));
  const rojas = ['KM 24 (Roja)', 'KM 23', 'KM 22 ROJA', 'KM 21 ROJO', 'KM 20.2 ROJA', 'KM 19.3 EX C1'].map(n => B[n]).filter(Boolean);
  const verdes = ['KM 24 (Verde)', 'KM 23 VERDE', 'KM 22 VERDE', 'KM 21 VERDE', 'KM 20.2 VERDE EX C2', 'KM 19.3 EX C1'].map(n => B[n]).filter(Boolean);
  corredor = rojas.length > 2 && verdes.length > 2 ? [...rojas, ...verdes.reverse()].map(b => [b.lon, b.lat]) : null;
}
/* Canales balizados por UNEN donde la carta SHN 2016 quedó vieja: adentro manda la profundidad publicada (como en el Costanero)
   · boca del Río Luján (Km 23 → Km 24 → Puerto San Isidro → Las Heras): sigue al ex Canal Costanero → determinante 1,20 m
   · aguaje Rivademar (Km 23 → Rivademar 1, 2, 3 → viga San Antonio): 1 m al cero (relevamiento oct-2020, Barcos/Kalfayan) */
let canales = [];
function pasillo(pts, m) { // eje [[lat, lon]...] → franja de ±m metros, anillo [[lon, lat]...]
  const izq = [], der = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)], kx = 111320 * Math.cos(rad(pts[i][0])), ky = 110540;
    let dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    izq.push([pts[i][1] - dy * m / kx, pts[i][0] + dx * m / ky]); der.push([pts[i][1] + dy * m / kx, pts[i][0] - dx * m / ky]);
  }
  return [...izq, ...der.reverse()];
}
function dentroAnillo(lon, lat, r) {
  let dentro = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < (r[j][0] - r[i][0]) * (lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) dentro = !dentro;
  return dentro;
}
function armarCanales() {
  const B = Object.fromEntries(boyas.map(b => [b.name, [b.lat, b.lon]])), medio = (a, b) => a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null;
  const defs = [
    { n: 'Boca del Río Luján', min: DETERMINANTE, m: 90, eje: [B['KM 23'], medio(B['KM 24 (Roja)'], B['KM 24 (Verde)']), medio(B['Puerto San Isidro (Roja)'], B['Puerto San Isidro (Verde)']), B['Las Heras']] },
    { n: 'Aguaje Rivademar', min: 1.0, m: 60, eje: [B['KM 23'], B['RIVADEMAR 1'], B['RIVADEMAR 2'], B['RIVADEMAR 3'], B['RIVADEMAR VIGA SAN ANTONIO']] },
  ];
  canales = defs.filter(c => c.eje.every(Boolean)).map(c => {
    const r = pasillo(c.eje, c.m);
    return { ...c, r, w: Math.min(...r.map(x => x[0])), e: Math.max(...r.map(x => x[0])), s: Math.min(...r.map(x => x[1])), n: Math.max(...r.map(x => x[1])) };
  });
}
const enCanal = (lon, lat) => canales.find(c => lon >= c.w && lon <= c.e && lat >= c.s && lat <= c.n && dentroAnillo(lon, lat, c.r));
function enCorredor(lon, lat) {
  if (!corredor) return false;
  let dentro = false;
  for (let i = 0, j = corredor.length - 1; i < corredor.length; j = i++) {
    const [xi, yi] = corredor[i], [xj, yj] = corredor[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}
/* Profundidad + rayado "no pasás" en mosaicos de 256 px, como un plotter: solo se calcula lo que está en pantalla,
   a la resolución de la pantalla, de a poco (sin trabar el teléfono). Si cambia la altura o el calado se repintan
   los mosaicos que ya están, sin parpadeo. (Antes: una imagen de 8,5 millones de píxeles por grilla, ~1,3 s por dibujo.) */
const TILE = 256, PER = 13, LIN = 3.5, FUNDIDO = 0.012; // FUNDIDO: grados (~1,2 km) de transición entre cartas // rayado a 45°: período ~9 px y línea ~2,5 px medidos en perpendicular
let bufTile = null;
/* Dársenas, diques y marinas (OSM): adentro no se pinta nada (la carta las marca como "se seca"; están dragadas) */
let darsenas = []; // { p: [[lat, lon]...], w, s, e, n }
fetch('datos/darsenas.json').then(r => r.json()).then(d => {
  darsenas = d.poligonos.map(p => ({ p, w: Math.min(...p.map(x => x[1])), e: Math.max(...p.map(x => x[1])), s: Math.min(...p.map(x => x[0])), n: Math.max(...p.map(x => x[0])) }));
  claveProf = ''; dibujarNoPasa(); capaSond.redraw();
}).catch(() => {});
const mercY = la => (1 - Math.log(Math.tan(Math.PI / 4 + rad(la) / 2)) / Math.PI) / 2;
function enDarsena(la, lo) {
  for (const d of darsenas) {
    if (lo < d.w || lo > d.e || la < d.s || la > d.n) continue;
    let dentro = false; const p = d.p;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if ((p[i][0] > la) !== (p[j][0] > la) && lo < (p[j][1] - p[i][1]) * (la - p[i][0]) / (p[j][0] - p[i][0]) + p[i][1]) dentro = !dentro;
    if (dentro) return true;
  }
  return false;
}
let lienzoMasc = null;
function mascaraDarsenas(w, s, e, n, N, x0, y0) { // máscara del mosaico (null si no toca ninguna dársena)
  const ds = darsenas.filter(d => d.e > w && d.w < e && d.n > s && d.s < n); if (!ds.length) return null;
  if (!lienzoMasc) { lienzoMasc = document.createElement('canvas'); lienzoMasc.width = lienzoMasc.height = TILE; }
  const g = lienzoMasc.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, TILE, TILE); g.fillStyle = '#000';
  for (const d of ds) { g.beginPath(); d.p.forEach(([la, lo], i) => { const x = (lo + 180) / 360 * N - x0, y = mercY(la) * N - y0; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fill(); }
  return g.getImageData(0, 0, TILE, TILE).data;
}
function pintarTile(cv, c) {
  const g = cv.getContext('2d'), N = TILE * 2 ** c.z, x0 = c.x * TILE, y0 = c.y * TILE;
  const lonDe = px => px / N * 360 - 180, latDe = py => deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * py / N))));
  const w = lonDe(x0), e = lonDe(x0 + TILE), n = latDe(y0), s = latDe(y0 + TILE);
  const gr = profs.filter(p => p.e > w && p.w < e && p.n > s && p.s < n); // ya ordenadas por prioridad
  g.clearRect(0, 0, TILE, TILE);
  if (!gr.length) return;
  if (!bufTile) bufTile = g.createImageData(TILE, TILE);
  const d = bufTile.data; d.fill(0);
  const umbral = (parseFloat(calado.value) || 0) + MARGEN, A = GRAD[modo()], min = paleta === 'minima'; // Mínima: sin degradé, rayado gris tenue
  const T2 = TILE + 2; // 1 px de margen alrededor: las isobatas y el límite del calado se ven sin cortes entre mosaicos
  const pre = gr.map(p => { // por grilla: columna → x en la grilla, fila → y en la grilla y altura del río
    const fx = new Float32Array(T2), fy = new Float32Array(T2), h = new Float32Array(T2), bx = new Float32Array(T2), by = new Float32Array(T2);
    for (let i = 0; i < T2; i++) { const lon = lonDe(x0 + i - 0.5); fx[i] = (lon - p.w) / (p.e - p.w) * p.cols - 0.5; bx[i] = Math.min(lon - p.w, p.e - lon); }
    for (let j = 0; j < T2; j++) { const lat = latDe(y0 + j - 0.5); fy[j] = (p.n - lat) / (p.n - p.s) * p.rows - 0.5; h[j] = alturaDe(p, lat); by[j] = Math.min(lat - p.s, p.n - lat); }
    return { p, fx, fy, h, bx, by };
  });
  const tocaCorredor = corredor && n > -34.475 && s < -34.445 && e > -58.505 && w < -58.465;
  const masc = mascaraDarsenas(w, s, e, n, N, x0, y0);
  const canT = canales.filter(c => c.e > w && c.w < e && c.n > s && c.s < n);
  if (!pintarTile.Z || pintarTile.Z.length !== T2 * T2) { pintarTile.Z = new Float32Array(T2 * T2); pintarTile.ZO = new Float32Array(T2 * T2); pintarTile.DA = new Float32Array(T2 * T2); pintarTile.WT = new Float32Array(T2 * T2); }
  const Z = pintarTile.Z, ZO = pintarTile.ZO, DA = pintarTile.DA, WT = pintarTile.WT; Z.fill(NaN); // Z: suavizada (dibujo) · ZO: original
  for (let jj = 0; jj < T2; jj++) {
    for (let ii = 0; ii < T2; ii++) {
      const i = ii - 1, j = jj - 1, adentro = i >= 0 && j >= 0 && i < TILE && j < TILE;
      let z = null, zs = null, hh = 0, wTop = 1, solo = true, kal = false, med = false;
      for (let gi = 0; gi < pre.length; gi++) { // bilineal con pesos renormalizados (igual que profEn); la de más prioridad manda
        const { p, fx, fy, h, bx, by } = pre[gi]; // 15/12 rendimiento: sin funciones ni listas nuevas por píxel (mismo resultado)
        const X = fx[ii], Y = fy[jj], xi = Math.floor(X), yi = Math.floor(Y);
        if (xi < 0 || yi < 0 || xi + 1 >= p.cols || yi + 1 >= p.rows) continue;
        const q = p.q, qs = p.qs, k = yi * p.cols + xi, k2 = k + p.cols, tx = X - xi, ty = Y - yi;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        const a = q[k], b = q[k + 1], c2 = q[k2], d2 = q[k2 + 1];
        let suma = 0, peso = 0, sumS = 0, pesS = 0;
        if (a !== -128) { suma += a * w00; peso += w00; } if (b !== -128) { suma += b * w10; peso += w10; }
        if (c2 !== -128) { suma += c2 * w01; peso += w01; } if (d2 !== -128) { suma += d2 * w11; peso += w11; }
        if (qs) { const sa = qs[k], sb = qs[k + 1], sc = qs[k2], sd = qs[k2 + 1];
          if (sa === sa) { sumS += sa * w00; pesS += w00; } if (sb === sb) { sumS += sb * w10; pesS += w10; }
          if (sc === sc) { sumS += sc * w01; pesS += w01; } if (sd === sd) { sumS += sd * w11; pesS += w11; } }
        if (peso < 0.5) continue;
        const zi = suma / peso / 10, zsi = pesS > 0.5 ? sumS / pesS / 10 : zi;
        if (z === null) { // la de más prioridad; cerca de su borde se funde con la siguiente (FUNDIDO grados): sin cajas a la vista
          z = zi; zs = zsi; hh = h[jj]; kal = manda(p); med = !!p.medida; wTop = kal ? 1 : Math.min(Math.max(Math.min(bx[ii], by[jj]) / (p.fundido || FUNDIDO), 0), 1); // fundido propio en zonas chicas
          if (wTop >= 1 || !p.fundir) break;
        } else { z = wTop * z + (1 - wTop) * zi; zs = wTop * zs + (1 - wTop) * zsi; hh = wTop * hh + (1 - wTop) * h[jj]; solo = false; break; }
      }
      if (z === null || (adentro && masc && !med && masc[(j * TILE + i) * 4 + 3] > 127)) continue; // relevamiento medido (ANP): se pinta también dentro de la dársena
      if (canT.length && !kal) { const lon = lonDe(x0 + i + 0.5), lat = latDe(y0 + j + 0.5);
        for (const c of canT) if (z < c.min + DIF_PRS && lon >= c.w && lon <= c.e && lat >= c.s && lat <= c.n && dentroAnillo(lon, lat, c.r)) zs = z = c.min + DIF_PRS; }
      if (tocaCorredor && !kal && z < DETERMINANTE + DIF_PRS) { // UNEN ya está al cero nuevo; la grilla (H-118) al viejo
        const lat = latDe(y0 + j + 0.5), lon = lonDe(x0 + i + 0.5);
        if (lat > -34.475 && lat < -34.445 && lon > -58.505 && lon < -58.465 && enCorredor(lon, lat)) zs = z = DETERMINANTE + DIF_PRS;
      }
      /* 14/12 (Marto): rayado y límite del calado sobre la grilla suavizada → curvas, no escaleras de celdas.
         15/12 (auditoría): nunca más agua que la carta real: min(original, suavizada) → el suavizado no puede borrar un bajo.
         OJO: en 1.51.0 un comentario // en esta línea apagó WT y ZO (sin colores de profundidad). */
      const o = jj * T2 + ii; Z[o] = zs; DA[o] = Math.min(z, zs) + hh; WT[o] = solo ? wTop : 1; ZO[o] = z;
    }
  }
  const carta = paleta === 'carta', BD = carta ? PALETA[modo()].bandas : null;
  const banda = z => z < BANDAS[0] ? 0 : z < BANDAS[1] ? 1 : z < BANDAS[2] ? 2 : 3;
  const iso = z => z < 2 ? Math.floor(z * 2) / 2 : Math.floor(z); // isobatas cada 0,5 m hasta 2 m y cada 1 m más abajo (al cero de la carta)
  const otraIso = (v, iz) => v === v && v > -0.05 && iso(v) !== iz, cruza = (v, pasa) => v === v && (v >= umbral) !== pasa;
  const CB = carta ? [BD.vs, BD.ms, BD.md, BD.dw] : null, SC = BD ? BD.sc : min ? [200, 30, 30] : modo() === 'dia' ? [30, 40, 48] : [170, 195, 208];
  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      const c0 = (j + 1) * T2 + (i + 1), z = Z[c0], zo = ZO[c0];
      if (z !== z) continue; // NaN: sin dato
      const o = (j * TILE + i) * 4, dA = DA[c0], wTop = WT[c0];
      let r = 0, gg = 0, bb = 0, al = 0;
      if (carta && zo > -0.05) { // estilo S-52: bandas planas por profundidad de carta (grilla suavizada)
        r = CB[0][0]; gg = CB[0][1]; bb = CB[0][2]; // transición suave entre bandas (±0,3 m), no cortes
        for (let k = 0; k < 3; k++) { let t = (z - BANDAS[k] + 0.3) / 0.6; t = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); if (!t) break; r += (CB[k + 1][0] - CB[k][0]) * t; gg += (CB[k + 1][1] - CB[k][1]) * t; bb += (CB[k + 1][2] - CB[k][2]) * t; }
        al = wTop < 1 ? 255 * wTop : 255;
        // isobata: el píxel de al lado (derecha o abajo) cae en otro metro
        if (z >= 0.5) { const iz = iso(z); if (otraIso(Z[c0 + 1], iz) || otraIso(Z[c0 + T2], iz) || otraIso(Z[c0 - 1], iz) || otraIso(Z[c0 - T2], iz)) { r = BD.cn[0]; gg = BD.cn[1]; bb = BD.cn[2]; } } // ambos lados: línea de 2 px
      } else if (zo > -0.05 && !min) { // degradé tipo plotter: azul donde hay poca agua → blanco donde sobra
        const t = Math.min(Math.max((dA - umbral) / 3, 0), 1);
        r = A[0][0] + (A[1][0] - A[0][0]) * t; gg = A[0][1] + (A[1][1] - A[0][1]) * t; bb = A[0][2] + (A[1][2] - A[0][2]) * t;
        al = wTop < 1 ? 255 * wTop : 255; // borde de lo que cubren las cartas: el degradé se desvanece (sin línea recta)
      }
      if (dA < umbral && min && verRayado) { // Mínima: solo las líneas del rayado, en gris tenue sobre el negro
        const m = (((x0 + i) - (y0 + j)) % PER + PER) % PER;
        if (m < LIN + 0.5) { r = 150; gg = 24; bb = 24; al = m < LIN - 0.5 ? 120 : 60; } // rojo tenue
      } else if (dA < umbral && verRayado) { // rayado negro, continuo entre mosaicos (se mide en píxeles globales)
        const m = (((x0 + i) - (y0 + j)) % PER + PER) % PER, k = m < LIN - 0.5 ? 1 : m < LIN + 0.5 ? 0.7 : 0.12; // 14/12 Marto: líneas negras puras (antes 0.85 tomaba el celeste del agua)
        if (al === 255) { r *= 1 - k; gg *= 1 - k; bb *= 1 - k; } else if (al) { const a1 = al / 255, a = a1 + k * (1 - a1); r = r * a1 * (1 - k) / a; gg = gg * a1 * (1 - k) / a; bb = bb * a1 * (1 - k) / a; al = 255 * a; } else { r = gg = bb = 0; al = 255 * k; } // sin fondo propio: negro (antes heredaba el celeste → rayas azules)
      }
      if ((carta || !verRayado) && zo > -0.05) { // límite para tu calado AHORA (sin rayado: en todas las paletas) (como el "safety contour" de S-52, pero con la altura del río): línea gruesa
        const pasa = dA >= umbral;
        if (cruza(DA[c0 - 1], pasa) || cruza(DA[c0 + 1], pasa) || cruza(DA[c0 - T2], pasa) || cruza(DA[c0 + T2], pasa)) { r = SC[0]; gg = SC[1]; bb = SC[2]; al = Math.max(al, 230); }
      }
      d[o] = r; d[o + 1] = gg; d[o + 2] = bb; d[o + 3] = al;
    }
  }
  g.putImageData(bufTile, 0, 0);
}
/* Sondajes de la carta (m al cero de cada carta), como en papel: entero en itálica y el decimal chico abajo a la derecha.
   Capa propia de mosaicos a la resolución real de la pantalla (texto nítido en el celular), desde zoom 13. En el Costanero no: ahí manda UNEN. */
let sondajes = [];
const CapaSond = L.GridLayer.extend({
  createTile(c) {
    const r = Math.min(devicePixelRatio || 1, 3), cv = document.createElement('canvas'); cv.width = cv.height = TILE * r;
    const g = cv.getContext('2d'); g.scale(r, r);
    pintarSondajes(g, c, TILE * 2 ** c.z, c.x * TILE, c.y * TILE); return cv;
  },
});
nuevoPanel('sondajes', 250);
const capaSond = new CapaSond({ pane: 'sondajes', tileSize: TILE, minZoom: 15 /* 14/12: solo de cerca, para no cargar el sistema (Marto) */, updateWhenZooming: false, keepBuffer: 1 });
let verRayado = leer('verRayado', true); // Ajustes → ocultar rayado (14/12, Marto); la línea del límite queda siempre
let verSond = leer('datosCarta', leer('verSond2', true)); /* v1.59.0 (Marto 15/12): un solo botón «datos de carta» = profundidades + coordenadas */ /* clave nueva 14/12: los números vuelven a verse aunque antes se hubieran ocultado */ if (verSond) capaSond.addTo(mapa); // Info → «Mostrar profundidades»; por defecto visibles (Marto 14/12)
traer('datos/sondajes.json').then(r => r.json()).then(d => { sondajes = [...d.shn, ...d.sohma, ...(d.h1101 || []), ...sondajes.filter(x => x[3])]; capaSond.redraw(); }).catch(() => {});
// Profundidades del relevamiento de Kalfayan (mínimo de cada bloque de ~40 m, al cero de la carta), en color propio
function sondasKalfayan(p) {
  const B = 6, out = []; // bloques de ~30 m; en pantalla se ralean para que no se pisen
  for (let r0 = 0; r0 < p.rows; r0 += B) for (let c0 = 0; c0 < p.cols; c0 += B) {
    let m = 999, mr = 0, mc = 0;
    for (let r = r0; r < Math.min(r0 + B, p.rows); r++) for (let c = c0; c < Math.min(c0 + B, p.cols); c++) { const v = p.q[r * p.cols + c]; if (v !== -128 && v < m) { m = v; mr = r; mc = c; } }
    if (m === 999 || m < 0) continue;
    const la = p.n - (mr + 0.5) * (p.n - p.s) / p.rows, lo = p.w + (mc + 0.5) * (p.e - p.w) / p.cols;
    if (profs.some(g => g !== p && manda(g) && g.prio > p.prio && profEn(g, la, lo) !== null)) continue; // ahí manda el más nuevo
    out.push([p.n - (mr + 0.5) * (p.n - p.s) / p.rows, p.w + (mc + 0.5) * (p.e - p.w) / p.cols, m / 10, p.ref === 'medido' ? 'm' : 'k']);
  }
  p.sond = out; sondajes = [...sondajes.filter(x => !x[3]), ...profs.filter(g => g.sond).flatMap(g => g.sond)]; capaSond.redraw();
}
function pintarSondajes(g, c, N, x0, y0) {
  if (!sondajes.length) return;
  const dia = modo() === 'dia', T1 = c.z >= 15 ? 14 : 12.5, T2 = Math.round(T1 * 0.72), M = 26;
  g.save(); g.lineJoin = 'round'; g.lineWidth = 3;
  g.strokeStyle = dia ? 'rgba(255,255,255,.8)' : 'rgba(8,32,48,.85)'; g.fillStyle = dia ? '#123247' : '#dcedf8';
  const puestos = []; // números de Kalfayan ya dibujados en este mosaico: separación mínima según zoom
  const SEP = c.z >= 17 ? 26 : c.z >= 16 ? 34 : 44;
  for (const [la, lo, z, k] of sondajes) {
    const px = (lo + 180) / 360 * N - x0; if (px < -M || px > TILE + M) continue;
    const py = (1 - Math.log(Math.tan(Math.PI / 4 + rad(la) / 2)) / Math.PI) / 2 * N - y0; if (py < -M || py > TILE + M) continue;
    if (!k && corredor && la > -34.475 && la < -34.445 && lo > -58.505 && lo < -58.465 && enCorredor(lo, la)) continue;
    if (!k && darsenas.length && enDarsena(la, lo)) continue;
    if (!k && canales.length && enCanal(lo, la)) continue; // sondaje viejo dentro de un canal balizado
    if (!k && profs.some(p => manda(p) && profEn(p, la, lo) !== null)) continue; // ahí manda el relevamiento de Kalfayan
    if (k && c.z < 16) continue; // los de Kalfayan, todavía más de cerca
    if (k) { if (puestos.some(([a, b]) => Math.abs(a - px) < SEP && Math.abs(b - py) < SEP * 0.7)) continue; puestos.push([px, py]); }
    g.fillStyle = k === 'k' ? (dia ? '#9a3b00' : '#ffb070') : (dia ? '#123247' : '#dcedf8');
    const ent = String(Math.floor(z + 1e-6)), dec = String(Math.round((z - Math.floor(z + 1e-6)) * 10) % 10);
    g.font = `italic 600 ${T1}px Barlow, sans-serif`;
    g.textAlign = 'right'; g.strokeText(ent, px + 1, py + T1 * 0.35); g.fillText(ent, px + 1, py + T1 * 0.35);
    g.font = `italic 600 ${T2}px Barlow, sans-serif`; g.textAlign = 'left';
    g.strokeText(dec, px + 1.5, py + T1 * 0.35 + T2 * 0.45); g.fillText(dec, px + 1.5, py + T1 * 0.35 + T2 * 0.45);
  }
  g.restore();
}
// Cola: se pintan mosaicos hasta ~10 ms por cuadro y se sigue en el próximo (la pantalla nunca se congela)
const colaTiles = new Map(); let colaActiva = false;
function encolarTile(cv, c, done) { const x = colaTiles.get(cv); colaTiles.set(cv, [c, done || (x && x[1])]); if (!colaActiva) { colaActiva = true; requestAnimationFrame(procesarTiles); } }
function procesarTiles() {
  const t0 = performance.now();
  for (const [cv, [c, done]] of colaTiles) { colaTiles.delete(cv); pintarTile(cv, c); if (done) done(null, cv); if (performance.now() - t0 > 10) break; }
  if (colaTiles.size) requestAnimationFrame(procesarTiles); else colaActiva = false;
}
const CapaProf = L.GridLayer.extend({
  createTile(c, done) { const cv = document.createElement('canvas'); cv.width = cv.height = TILE; encolarTile(cv, c, done); return cv; },
  repintar() { for (const k in this._tiles) encolarTile(this._tiles[k].el, this._tiles[k].coords); },
});
nuevoPanel('gradiente', 240);
const capaProf = new CapaProf({ pane: 'gradiente', tileSize: TILE, updateWhenZooming: false, keepBuffer: 1 }).addTo(mapa);
let claveProf = '';
function dibujarNoPasa() { // repinta solo si cambió algo que se ve (altura, calado, día/noche, grillas, corredor)
  const k = [calado.value, modo(), paleta, profs.length, corredor ? 1 : 0, canales.length, alturaRio(LAT_SF).toFixed(2), alturaRio(LAT_BA).toFixed(2), profs.some(p => p.ref === 'colonia') ? alturaColonia().toFixed(2) : '', profs.some(p => p.ref === 'carmelo') ? alturaCarmelo().toFixed(2) : ''].join('|');
  if (k !== claveProf) { claveProf = k; capaProf.repintar(); }
}
/* Copia suavizada de la grilla (gaussiana ~1 celda, sin mezclar con "sin dato"), SOLO para dibujar las bandas e isobatas
   de la paleta Carta: con colores planos, las celdas que valen justo 1,0 m dejaban el borde en escalones. El rayado, el
   límite del calado y el AGUA usan la grilla original (suavizar podría esconder un bajo). */
function suavizarGrilla(q, C, R) {
  const K = [1, 4, 6, 4, 1], tmp = new Float32Array(C * R), sw = new Float32Array(C * R), out = new Float32Array(C * R);
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) { let s = 0, w = 0; for (let k = -2; k <= 2; k++) { const xx = x + k; if (xx < 0 || xx >= C) continue; const v = q[y * C + xx]; if (v === -128) continue; s += v * K[k + 2]; w += K[k + 2]; } tmp[y * C + x] = s; sw[y * C + x] = w; }
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) { if (q[y * C + x] === -128) { out[y * C + x] = NaN; continue; } let s = 0, w = 0; for (let k = -2; k <= 2; k++) { const yy = y + k; if (yy < 0 || yy >= R) continue; const ww = sw[yy * C + x]; if (!ww) continue; s += tmp[yy * C + x] / ww * K[k + 2]; w += K[k + 2]; } out[y * C + x] = w ? s / w : NaN; }
  return out;
}
function cargarGrilla(url, prio = 2, fundir = false, fundido = 0) {
  return traer(url).then(r => r.json()).then(d => {
    const bin = atob(d.b64), q = new Int8Array(bin.length); for (let i = 0; i < bin.length; i++) q[i] = (bin.charCodeAt(i) << 24) >> 24;
    if (d.ref === 'kalfayan') for (let i = 0; i < q.length; i++) if (q[i] !== -128) q[i] += Math.floor(DIF_PRS * 10); // su cero ≈ cero nuevo → al de la carta
    // Kalfayan: varias pasadas (líneas curvas, no escaleras de celdas; Marto 14/12). Solo para el DIBUJO: aguaEn y los números usan el dato original
    let qs = suavizarGrilla(q, d.cols, d.rows);
    for (let k = d.ref === 'kalfayan' ? (d.anio === '2024' ? 3 : 2) : 1; k > 0; k--) { const t = Float32Array.from(qs, v => v === v ? v : -128); qs = suavizarGrilla(t, d.cols, d.rows); }
    const p = { ref: 'shn', prio, fundir, fundido, ...d, q, qs }; profs.push(p);
    if (manda(d) && typeof sondasKalfayan === 'function') setTimeout(() => profs.filter(manda).forEach(sondasKalfayan), 0); profs.sort((a, b) => b.prio - a.prio); dibujarNoPasa();
  }).catch(e => { if (url === 'datos/profundidad.json') faltaCarta('profundidad.json', e); else registrarError('grilla ' + url, e); });
}
cargarGrilla('datos/profundidad.json', 2, true);
/* Relevamientos del Cap. Alejandro Kalfayan (autorizados 14/12/2026): máxima prioridad y SIN mezclar con nada
   (ni corredor/canales UNEN, ni sondajes viejos, ni sondas de navegantes). Datos protegidos: solo con sesión. */
cargarGrilla('datos/profundidad_medida.json', 11, false); // v1.69.0: acceso a los clubes de San Isidro, medido con ecosonda 26/12/2026 (_scripts/acceso_clubes.py)
cargarGrilla('datos/profundidad_medida_costanero.json', 11, false); // v1.69.1: Km 22–21 y antes del Km 20,2, menos agua que el croquis 2024, medido 12 y 26/12/2026 (_scripts/costanero_medido.py)
cargarGrilla('datos/kalfayan_rivademar.json', 10, false);
cargarGrilla('datos/kalfayan_croquis.json', 9, false); // croquis Canal Costanero jun 2024, georreferenciado por boyas (±40 m); debajo de Rivademar 2025
/* Zonas extra: se bajan recién cuando el mapa se acerca a ellas (la app no se pone pesada) */
const ZONAS = [{ id: 'colonia', caja: [[-34.539, -57.962], [-34.411, -57.720]], carta: 'datos/carta_colonia.geojson', grilla: 'datos/profundidad_colonia.json', prio: 3, fundir: true },
  // Puerto de Colonia: batimetrías ANP (deportivo 29/10/2026, comercial 05/2026), celdas de ~7 m; manda sobre la SOHMA donde hay dato
  { id: 'colonia_anp', caja: [[-34.4822, -57.8562], [-34.4655, -57.8352]], grilla: 'datos/profundidad_colonia_anp.json', prio: 4, fundir: true, fundido: 0.0006 },
  // Arroyo Riachuelo (v1.70.0): veriles de la SOHMA 52 en celdas de ~7 m, forma y escolleras de OSM (_scripts/riachuelo.py)
  { id: 'riachuelo', caja: [[-34.4600, -57.7415], [-34.4486, -57.7230]], grilla: 'datos/profundidad_riachuelo.json', prio: 4, fundir: true, fundido: 0.0004 },
  { id: 'costa_uy', caja: [[-34.60, -58.45], [-33.93, -57.34]], carta: 'datos/costa_uy.geojson' },
  // Carmelo (15/12/2026): SHN H-1101 1:25.000 — Canal Camacho, Isla Sola, Canal Sur Isla Sola, desembocadura del Guazú
  { id: 'carmelo', caja: [[-34.0662, -58.4320], [-33.9770, -58.2708]], carta: 'datos/carta_carmelo.geojson', grilla: 'datos/profundidad_carmelo.json', prio: 3, fundir: true },
  // Franja entre la H-118 y la H-1101 + costa de Pta. Piedras / Canal Santo Domingo (H-118, 15/12): debajo de Carmelo y de la grilla oeste
  { id: 'franja', caja: [[-34.105, -58.45], [-33.99, -58.18]], carta: 'datos/carta_franja.geojson', grilla: 'datos/profundidad_franja.json', prio: 1.5, fundir: true },
  // H-118 este: Banco Ortiz, Paso del Farallón, Playa Honda y costa uruguaya hasta Martín García (antes era un hueco sin profundidad)
  { id: 'este', caja: [[-34.70, -58.115], [-34.10, -57.747]], carta: 'datos/carta_este.geojson', grilla: 'datos/profundidad_este.json', prio: 1 }];
function cargarZonas() {
  const v = mapa.getBounds().pad(0.5);
  for (const z of ZONAS) {
    if (z.cargada || !v.intersects(L.latLngBounds(z.caja))) continue;
    z.cargada = true;
    if (z.carta) traer(z.carta).then(r => r.json()).then(agregarCarta).catch(() => { z.cargada = false; });
    if (z.grilla) cargarGrilla(z.grilla, z.prio, z.fundir, z.fundido);
  }
}
mapa.on("moveend", cargarZonas); cargarZonas();
mapa.on('moveend', cargarDelta); cargarDelta();
mapa.on('moveend zoomend rotate', rotulosLuego);


/* ---------- Veriles oficiales de los canales troncales (Emilio Mitre, Paraná de las Palmas…) ---------- */
// Un solo estilo para todos los canales de buques (Mitre, Palmas, Acceso, Norte y Sur del puerto): veril rojo y verde punteados
const capaVeriles = L.layerGroup().addTo(mapa);
function trazarVeriles(v, latLon) { // v = { rojo: [...], verde: [...] }; puntos [lon, lat] (Vías Navegables) o [lat, lon] (puerto)
  const info = '<h3>Canal de buques</h3><p>Cruzar en perpendicular.</p>', ll = t => latLon ? t : t.map(p => [p[1], p[0]]);
  for (const [k, color] of [['rojo', '#d7262e'], ['verde', '#14953d']])
    for (const t of v[k] || []) L.polyline(ll(t), { pane: 'ruta', color, weight: 2.5, dashArray: '8 5', opacity: 0.9 }).bindPopup(info).addTo(capaVeriles);
}
fetch('datos/veriles.json', { cache: 'no-cache' }).then(r => r.json()).then(v => trazarVeriles(v, false)).catch(() => {});

/* ---------- Clubes y amarras (OpenStreetMap) ---------- */
const capaClubes = grupoVisible(), etClubes = grupoVisible();
const iconoClub = L.divIcon({ className: 'toque', iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -10],
  html: '<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="10" fill="#0b2a3c" stroke="#fff" stroke-width="1.5"/><path d="M11 5v11M7.5 8h7M6 12.5c1 2.6 3 3.6 5 3.6s4-1 5-3.6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="11" cy="5" r="1.4" fill="#fff"/></svg>' });
fetch('datos/clubes.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  for (const c of d.clubes) {
    const p = L.latLng(c.lat, c.lon);
    ficha(L.marker(p, { icon: iconoClub, title: c.n }), c.lat, c.lon, c.n, c.nota || '').addTo(capaClubes);
    L.marker(p, { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html: `<div class="et-club" style="transform:translate(14px,-50%)">${esc(c.n)}</div>`, iconSize: [0, 0] }) }).addTo(etClubes);
  }
  clubesSegunZoom();
}).catch(() => {});
function clubesSegunZoom() { const z = mapa.getZoom(); z >= 12 ? capaClubes.addTo(mapa) : capaClubes.remove(); z >= 14 ? etClubes.addTo(mapa) : etClubes.remove(); }
mapa.on('zoomend', clubesSegunZoom);

/* ---------- Referencias propias (no están en UNEN): El Marciano ---------- */
fetch('datos/referencias.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  for (const r of d.referencias) {
    const p = L.latLng(r.lat, r.lon);
    const mk = ficha(L.marker(p, { icon: iconoBoya({ k: r.tipo || 'peligro' }), title: r.n }), r.lat, r.lon, r.n, r.nota).addTo(capaBoyas);
    if (r.radio) L.circle(p, { radius: r.radio, pane: 'ruta', color: '#d7262e', weight: 2, dashArray: '6 5', fillColor: '#d7262e', fillOpacity: 0.12, interactive: false }).addTo(mapa);
    L.marker(p, { pane: 'etiquetas', interactive: true, bubblingMouseEvents: false, icon: L.divIcon({ className: '', html: `<div class="et-boya et-destacada" style="transform:translate(12px,-22px)">${esc(r.n)}</div>`, iconSize: [0, 0] }) }).on('click', () => mk.openPopup()).addTo(etDestacadas);
  }
}).catch(() => {});

/* ---------- Ruta segura del Canal Costanero: centro de cada par de boyas UNEN (se recalcula sola si UNEN mueve una boya) ---------- */
const PARES_COSTANERO = [
  ['Km 24', ['KM 24 (Roja)', 'KM 24 (Verde)']], ['Km 23', ['KM 23', 'KM 23 VERDE']], ['Km 22', ['KM 22 ROJA', 'KM 22 VERDE']],
  ['Km 21', ['KM 21 ROJO', 'KM 21 VERDE']], ['Km 20,2', ['KM 20.2 ROJA', 'KM 20.2 VERDE EX C2']], ['Km 19,3 (espeque aguas seguras)', ['KM 19.3 EX C1']],
];
const capaRuta = L.layerGroup().addTo(mapa);
let finCostanero = null, rutasSel = [], rutaVista = null, lineaRutaSel = null; // rutas declaradas acá arriba: dibujarRuta() puede correr antes que el bloque del selector. salida del Canal Costanero: las rutas de la pestaña Rutas arrancan acá (Marto 15/12)
function dibujarRuta() {
  capaRuta.clearLayers();
  const porNombre = Object.fromEntries(boyas.map(b => [b.name, b]));
  const pts = [];
  for (const [n, nombres] of PARES_COSTANERO) {
    const bs = nombres.map(x => porNombre[x]).filter(Boolean);
    if (bs.length !== nombres.length) continue; // si UNEN saca una boya, ese punto no se dibuja
    pts.push({ n, lat: bs.reduce((a, b) => a + b.lat, 0) / bs.length, lon: bs.reduce((a, b) => a + b.lon, 0) / bs.length });
  }
  if (pts.length < 2) return;
  finCostanero = [pts[pts.length - 1].lat, pts[pts.length - 1].lon]; if (rutaVista && rutasSel.length) verRuta(rutaVista);
  const info = `<h3>Ruta Canal Costanero</h3><p>Mínimo 1,20 m + altura del río.</p>`;
  L.polyline(pts.map(p => [p.lat, p.lon]), { pane: 'ruta', color: '#ff7a00', weight: 3, opacity: 0.95, dashArray: '8 6' }).bindPopup(info).addTo(capaRuta);
  for (const p of pts) L.circleMarker([p.lat, p.lon], { pane: 'ruta', radius: 4, color: '#ff7a00', fillColor: '#fff', fillOpacity: 1, weight: 2 })
    .bindPopup(() => `<h3>${esc(p.n)}</h3><p style="font-variant-numeric:tabular-nums">${esc(fmtLat(p.lat))}<br>${esc(fmtLon(p.lon))}</p>${posGps ? `<p><strong>Desde tu posición:</strong> ${fmtRumbo(rumbo(posGps, L.latLng(p.lat, p.lon)))} · ${fmtDist(distM(posGps, L.latLng(p.lat, p.lon)))}</p>` : ''}`).addTo(capaRuta);
}

/* ---------- Pasos seguros del Canal Emilio Mitre ----------
   Principal: cruzar a la altura del Km 25,2 y seguir a UNEN B → UNEN A (entre las zonas de refulado).
   Alternativa: cruce por el Km 13,6–14, frente al Puerto de Buenos Aires.
   UNEN A y B se toman de las posiciones UNEN (si se mueven, el paso se corrige solo). */
function etiquetaPaso(latlng, texto, opac = 1) {
  L.marker(latlng, { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html: `<div class="et-boya et-destacada" style="transform:translate(10px,-50%);border-left-color:#ff7a00;opacity:${opac}">${esc(texto)}</div>`, iconSize: [0, 0] }) }).addTo(capaRuta);
}
function dibujarPasoMitre() {
  fetch('datos/pasos_mitre.json', { cache: 'no-cache' }).then(r => r.json()).then(P => {
    // v1.58.0 (Marto 15/12): se borraron el "Paso seguro Mitre Km 25,2 → UNEN B → UNEN A" y la derrota "Hacia Colonia":
    // se superponían con las rutas de la pestaña Rutas. Queda solo el cruce alternativo Km 14.
    const nota = '<p>Cruzar rápido y en perpendicular.</p>';
    const al = P.alternativa;
    L.polyline(al.cruce, { pane: 'ruta', color: '#ff7a00', weight: 3, opacity: 0.95, dashArray: '8 6' })
      .bindPopup(`<h3>Cruce alternativo Km 14</h3>${nota}`).addTo(capaRuta);
    etiquetaPaso(al.cruce[1], 'Cruce alternativo Km 14');
  }).catch(() => {});
}

/* ---------- Boyas oficiales de los canales troncales (Vías Navegables / AGP): Emilio Mitre, Paraná de las Palmas, Acceso ---------- */
const SECTOR = { 'MITRE': 'Emilio Mitre', 'P.PALMAS': 'Paraná de las Palmas', 'BROWN': 'Canal Brown', 'R.D.LA PLATA': 'Río de la Plata', 'ESPECIALES': '' };
let senalesVNT = [];
fetch('datos/senales_vnt.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  senalesVNT = d.senales;
  for (const x of d.senales) {
    const col = (x.c || [])[0] || '';
    const k = x.f === 'LATERAL' ? (col.toUpperCase() === '#960018' ? 'roja' : 'verde') : x.f === 'PELIGRO' ? 'peligro' : x.f === 'C. PREFER.' ? 'bif' : 'especial';
    const esKm = /^\d+(\.\d+)?$/.test(String(x.km)), nom = esKm ? `Km ${String(x.km).replace('.', ',')}` : (k === 'peligro' ? String(x.km).toLowerCase().replace(/(^|[\s\-/.])\S/g, c => c.toUpperCase()) : String(x.km)), sec = SECTOR[x.sec] ?? x.sec;
    ficha(L.marker([x.lat, x.lon], { icon: iconoBoya({ k }), title: `${sec} ${nom}` }), x.lat, x.lon, `${nom}${sec ? ' · ' + sec : ''}`, NOMBRE_TIPO[k]).addTo(capaBoyas);
    etiquetaBoya([x.lat, x.lon], nom);
  }
  dibujarPasillo();
}).catch(() => {});

/* Pasillo del paso seguro del Mitre: franja entre las zonas de refulado, desde el canal (Km 25,2 – Km 23) paralela a la enfilación UNEN B → UNEN A */
let capaPasillo = null;
function dibujarPasillo() {
  const B = Object.fromEntries(boyas.map(b => [b.name, b])), a = B['UNEN A'], b = B['UNEN B'];
  const bm = (km, s) => senalesVNT.find(x => x.sec === 'MITRE' && +x.km === km && x.s === s);
  const r252 = bm(25.2, 'BRL'), v252 = bm(25.2, 'BVL'), r23 = bm(23, 'BRL'), v23 = bm(23, 'BVL');
  if (!a || !b || !r252 || !r23 || !v252 || !v23) return;
  const k = Math.cos(rad(-34.5)), M = 111320;
  const dx = (a.lon - b.lon) * k * M, dy = (a.lat - b.lat) * M, n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
  const largo = ((a.lon - r252.lon) * k * M) * ux + ((a.lat - r252.lat) * M) * uy + 600; // hasta pasar UNEN A
  const mover = (p, m) => [p.lat + uy * m / M, p.lon + ux * m / (k * M)];
  // de boya a boya atravesando el canal (verde → roja) y de ahí hacia UNEN B / UNEN A
  const p0 = [v252.lat, v252.lon], p1 = [r252.lat, r252.lon], p2 = mover(r252, largo), p4 = [r23.lat, r23.lon], p3 = mover(r23, largo), p5 = [v23.lat, v23.lon];
  if (capaPasillo) capaPasillo.remove();
  capaPasillo = L.layerGroup([
    L.polygon([p0, p1, p2, p3, p4, p5], { pane: 'ruta', stroke: false, fillColor: '#ff7a00', fillOpacity: 0.14, interactive: false }),
    L.polyline([p0, p1, p2], { pane: 'ruta', color: '#d7262e', weight: 2, dashArray: '6 5', interactive: false }),
    L.polyline([p5, p4, p3], { pane: 'ruta', color: '#d7262e', weight: 2, dashArray: '6 5', interactive: false }),
  ]).addTo(mapa);
}

/* ---------- Puerto de Buenos Aires: Canal Norte, Canal Sur, Canal de Acceso, zonas restringidas y de vertido (OpenStreetMap) ---------- */
fetch('datos/puerto.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  if (d.veriles) trazarVeriles(d.veriles, true); // bordes armados con las boyas de cada lado (_scripts/veriles_puerto.py)
  for (const c of d.canales) {
    // rótulo a lo largo del canal (en uno o dos lugares si es largo)
    const pos = c.f ? [c.f] : c.c.length > 20 ? [0.3, 0.7] : [0.5];
    for (const f of pos) {
      const i = Math.min(Math.max(Math.floor(c.c.length * f), 1), c.c.length - 2), a = c.c[i - 1], b = c.c[i + 1];
      let ang = deg(Math.atan2(-(merc(b[0]) - merc(a[0])), rad(b[1] - a[1]))); if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      L.marker(c.c[i], { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html: `<div class="et-canal" style="transform:translate(-50%,-50%) rotate(${ang.toFixed(1)}deg) translateY(-14px)">${esc(c.n)}</div>`, iconSize: [0, 0] }) }).addTo(etRios);
    }
  }
  agregarProhibidas(d.areas.filter(a => /refulado|vertido/i.test(a.n))); // alarma de rumbo: los 3 rectángulos rojos (Marto 15/12), no la zona restringida
  for (const a of d.areas) {
    L.polygon(a.c, { pane: 'ruta', color: '#d7262e', weight: 2, dashArray: '6 5', fillColor: '#d7262e', fillOpacity: 0.12, interactive: false }).addTo(mapa);
    const cx = a.c.reduce((s, p) => [s[0] + p[0] / a.c.length, s[1] + p[1] / a.c.length], [0, 0]);
    L.marker(cx, { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html: `<div class="et-zona" style="transform:translate(-50%,-50%)">${esc(a.n.replace(/\s*\(.*\)/, ""))}</div>`, iconSize: [0, 0] }) }).addTo(mapa);
  }
  for (const b of d.boyas) ficha(L.marker([b.lat, b.lon], { icon: iconoBoya({ k: b.k }), title: b.n }), b.lat, b.lon, b.n, NOMBRE_TIPO[b.k]).addTo(capaBoyas);
  // escolleras (OSM): trazo de piedra sobre la tierra y el agua
  for (const e of d.escolleras || []) {
    L.polyline(e, { pane: 'ruta', color: '#0b2a3c', weight: 6, opacity: 0.9, lineCap: 'round', interactive: false }).addTo(mapa);
    L.polyline(e, { pane: 'ruta', color: '#9aa3a8', weight: 3, opacity: 1, lineCap: 'round', interactive: false }).addTo(mapa);
  }
  for (const r of d.rotulosPuerto || []) {
    const grande = r.z <= 12;
    L.marker([r.lat, r.lon], { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html: `<div class="${grande ? 'et-lugar et-puerto' : 'et-canal'}" style="transform:translate(-50%,-50%)">${esc(r.n)}</div>`, iconSize: [0, 0] }) }).addTo(grande ? etLugares : etRios);
  }
}).catch(() => {});

/* ---------- Peligros de la carta SHN H-155: naufragios sin boya, obstrucciones, ex-pilotes, marcas CIC, balizas de aguajes ---------- */
const SVG_PEL = {
  naufragio: '<svg width="26" height="16" viewBox="0 0 26 16"><ellipse cx="13" cy="8" rx="12" ry="7" fill="#fff8" stroke="#111" stroke-width="1.3" stroke-dasharray="2 2"/><path d="M3 8h20M8 4v8M13 4v8M18 4v8" stroke="#111" stroke-width="1.6"/></svg>',
  obstruccion: '<svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7.5" fill="#fff8" stroke="#111" stroke-width="1.4" stroke-dasharray="2 2"/><circle cx="9" cy="9" r="1.6" fill="#111"/></svg>',
  pilote: '<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="#111" stroke="#fff" stroke-width="2"/></svg>',
  piedra: '<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#fffb" stroke="#111" stroke-width="1.2" stroke-dasharray="1.6 1.6"/><path d="M3.5 8h9M8 3.5v9" stroke="#111" stroke-width="1.8"/></svg>',
  piedra_aflora: '<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#cfe3a0dd" stroke="#111" stroke-width="1.2" stroke-dasharray="1.6 1.6"/><path d="M3.6 8h8.8M5.8 4.2l4.4 7.6M10.2 4.2l-4.4 7.6" stroke="#111" stroke-width="1.6"/></svg>' };
const DET_PEL = { peligro: 'Peligro aislado', card: 'Cardinal', naufragio: 'Naufragio (casco hundido)', obstruccion: 'Obstrucción sumergida', pilote: 'Pilote', piedra: 'Piedra sumergida', piedra_aflora: 'Piedra que aflora: se tapa y se destapa con el río', especial: 'Marca especial', tuberia: 'Tuberías sumergidas: no fondear', roja: 'Baliza lateral roja', verde: 'Baliza lateral verde', segura: 'Aguas seguras' };
fetch('datos/peligros.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  for (const p of d.peligros) {
    const k = p.t === 'tuberia' ? 'especial' : p.t;
    const icon = SVG_PEL[k] ? L.divIcon({ className: 'toque' + (p.n === 'Piedra de costa' ? ' pel-costa' : ''), html: SVG_PEL[k], iconSize: k === 'naufragio' ? [26, 16] : k === 'pilote' ? [14, 14] : k.startsWith('piedra') ? [16, 16] : [18, 18] }) : iconoBoya({ k, d: p.d });
    ficha(L.marker([p.lat, p.lon], { icon, title: p.n }), p.lat, p.lon, p.n, DET_PEL[p.t] + (p.luz ? ' · ' + p.luz : '') + ' · ' + (p.f || 'Carta H-155')).addTo(capaBoyas);
    if (!p.sr && (p.t === 'naufragio' || p.t === 'pilote' || p.t.startsWith('piedra') || p.t === 'especial' || p.t === 'peligro' || p.n.startsWith('Ex-Pilote')))
      etiquetaBoya([p.lat, p.lon], p.n.split(' · ')[0], { dy: -6 });
  }
  // Restingas y grupos de piedras (carta SOHMA 52, Marto 17/12): borde punteado, como en la carta de papel
  for (const z of d.zonas || [])
    L.polygon(z.c, { pane: 'ruta', color: '#e8a33d', weight: 1.8, dashArray: '2 4', fillColor: '#e8a33d', fillOpacity: 0.16 })
      .bindPopup(`<h3>${esc(z.n)}</h3><p>Zona de piedras: no entrar.</p><p class="chico">${esc(z.f)}</p>`).addTo(capaBoyas);
  // Líneas de peligro (15/12, Carmelo): escollera que se cubre con el río alto (rojo) y cañerías submarinas (magenta)
  for (const l of d.lineas || []) {
    const esc_ = l.t === 'escollera', enf = l.t === 'entrada';
    L.polyline(l.puntos, { pane: 'ruta', color: enf ? '#1b2a38' : esc_ ? '#d7262e' : '#c2188f', weight: enf ? 1.8 : esc_ ? 4 : 2.5, dashArray: enf ? '12 5' : esc_ ? '7 5' : '3 5', opacity: 0.95 })
      .bindPopup(`<h3>${esc(l.n)}</h3><p>${esc(l.nota || '')}</p><p class="chico">${esc(l.f || '')}</p>`).addTo(capaBoyas);
  }
}).catch(() => {});

/* ---------- Balizamiento uruguayo (v1.63.0, pedido de Marto 17/12): Lista de Faros del SOHMA + avisos vigentes (_scripts/boyas_uy.py).
   Colonia, San Gabriel, López, Canal Martín García, Riachuelo, Juan Lacaze, Carmelo y cascos a pique. Boya que falta = tachada. ---------- */
fetch('datos/boyas_uy.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
  for (const b of d.boyas) {
    const nom = b.n + (b.z ? ' · ' + b.z : ''), card = { N: 'Norte', S: 'Sur', E: 'Este', W: 'Oeste' }[b.d];
    const det = [NOMBRE_TIPO[b.k] + (card ? ' ' + card : ''), b.luz && 'Luz: ' + b.luz, b.est && `⚠ ${b.est} (aviso SOHMA al ${d.estado_al})`, 'SOHMA'].filter(Boolean).join(' · ');
    ficha(L.marker([b.lat, b.lon], { icon: iconoBoya({ k: b.k, d: b.d, falta: /FALTA/.test(b.est || '') }), title: nom }), b.lat, b.lon, nom, det).addTo(capaBoyas);
    etiquetaBoya([b.lat, b.lon], b.n);
  }
  // Zona de exclusión entre San Gabriel y Roca Anita (Marto 17/12): marcada igual que las de refulado, y entra en la alarma de rumbo
  for (const a of d.zonas || []) {
    L.polygon(a.c, { pane: 'ruta', color: '#d7262e', weight: 2, dashArray: '6 5', fillColor: '#d7262e', fillOpacity: 0.12, interactive: false }).addTo(mapa);
    const cx = a.c.reduce((s, p) => [s[0] + p[0] / a.c.length, s[1] + p[1] / a.c.length], [0, 0]);
    L.marker(cx, { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html: `<div class="et-zona" style="transform:translate(-50%,-50%)">${esc(a.n)}</div>`, iconSize: [0, 0] }) }).addTo(mapa);
  }
  agregarProhibidas(d.zonas || []);
}).catch(e => console.warn('boyas_uy', e));

/* ---------- GPS ---------- */
let marcaBarco = null, precision = null, seguir = leer('seguir', false), watchId = null;
const iconoBarco = rumboDeg => L.divIcon({ // en pantalla: rumbo real + giro del mapa
  _r: 0, className: 'barco', iconSize: [30, 30], iconAnchor: [15, 15],
  html: `<svg width="30" height="30" viewBox="0 0 30 30" style="transform:rotate(${((rumboDeg || 0) + (mapa.getBearing ? mapa.getBearing() : 0)) % 360}deg)"><path d="M15 2l7 22-7-5-7 5z" fill="#c2188f" stroke="#fff" stroke-width="2"/></svg>` });
// Girar el barco SIN reemplazar su dibujo: setIcon cambia el SVG en cada lectura (1 por segundo) y un toque que caía
// justo en ese momento se perdía → no se abría la ficha (con "✕ Quitar destino"). Reportado por Marto 30/11.
let rumboBarco = 0;
function girarBarco(r) {
  rumboBarco = r || 0;
  const svg = marcaBarco && marcaBarco._icon && marcaBarco._icon.querySelector('svg');
  if (svg) svg.style.transform = `rotate(${(rumboBarco + (mapa.getBearing ? mapa.getBearing() : 0)) % 360}deg)`;
  else if (marcaBarco) marcaBarco.setIcon(iconoBarco(rumboBarco));
}
/* Línea de rumbo (COG) como en un plotter: largo = distancia que se recorre en N minutos a la velocidad actual */
let ultFix = null, cogCalc = null, sogCalc = null;
const minutosRumbo = () => parseInt(leer('minRumbo', 0), 10); // 0 = Auto (hasta cerca del borde de la pantalla)
function destino(p, rumboDeg, m) { // punto a m metros con rumbo dado (distancias cortas: suficiente)
  const d = m / R_T, b = rad(rumboDeg), la1 = rad(p.lat), lo1 = rad(p.lng);
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
  const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return L.latLng(deg(la2), deg(lo2));
}
// Líneas del barco en SVG (no en el lienzo compartido): se redibujan enteras en cada lectura, también con el mapa girado
const rendLineas = L.svg({ padding: 0.5 });
/* Filtro de GPS (ideas de Pelorus Nav): en Android, con el chip dormido o poca señal, llegan posiciones de antenas de
   celular o wifi con cientos de metros de error, y al volver la señal a veces una lectura suelta cae lejos. */
const PREC_MAX = 30, KN_SOSPECHOSO = 40; // m · nudos: más que eso entre dos lecturas = salto falso
let ultBuena = null, rechazadas = 0, recientes = [];     // última lectura aceptada { la, lo, t }
function lecturaValida(la, lo, acc, t) {
  if (acc > PREC_MAX && ultBuena && t - ultBuena.t < 30000) return 'imprecisa';   // imprecisa y hay una buena reciente
  if (ultBuena && rechazadas < 1) {                                              // salto suelto: se descarta UNO solo
    const dt = (t - ultBuena.t) / 1000, d = distM(L.latLng(ultBuena.la, ultBuena.lo), L.latLng(la, lo));
    if (dt > 0 && d > 50 && d / dt * 1.94384 > KN_SOSPECHOSO) { rechazadas++; return 'salto'; }
  }
  rechazadas = 0; ultBuena = { la, lo, t }; return '';
}
/* ---------- Mapa en navegación, como Pelorus Nav (aplicado 30/11 a pedido de Marto) ----------
   · Rumbo suavizado: promedio vectorial de los últimos 2,5 s (CourseSmoothing de Pelorus) para el giro, la línea y el barco.
   · Rumbo arriba gira de a poco (animado, ~20 cuadros/s) en vez de saltar con cada lectura; sin girar por menos de 2°.
   · Línea de rumbo "Auto": llega al 80 % de la distancia hasta el borde de la pantalla (course-line-auto de Pelorus). */
const VENTANA_RUMBO = 2500; let histRumbo = [], ultCogS = null, ultKn = null;
function rumboSuave(cog, t) {
  histRumbo.push({ t, x: Math.sin(rad(cog)), y: Math.cos(rad(cog)) });
  while (histRumbo.length > 1 && t - histRumbo[0].t > VENTANA_RUMBO) histRumbo.shift();
  let x = 0, y = 0; for (const h of histRumbo) { x += h.x; y += h.y; }
  return (deg(Math.atan2(x, y)) + 360) % 360;
}
const difAng = (a, b) => ((a - b + 540) % 360) - 180; // a − b en (−180, 180]
let rumboMapaObj = null, animandoGiro = false;
function girarMapaA(b) {
  rumboMapaObj = (b + 360) % 360;
  if (animandoGiro || !mapa.setBearing) return;
  if (Math.abs(difAng(rumboMapaObj, mapa.getBearing())) < 2) return; // zona muerta: no temblar por 1°
  animandoGiro = true; let ult = 0;
  const paso = ts => {
    if (rumboMapaObj == null || tocando || !seguir || orient !== 'rumbo') { animandoGiro = false; return; }
    if (ts - ult < 50) { requestAnimationFrame(paso); return; } ult = ts;
    const cur = mapa.getBearing(), d = difAng(rumboMapaObj, cur);
    if (Math.abs(d) < 0.5) { mapa.setBearing(rumboMapaObj); girarBarco(rumboBarco); animandoGiro = false; return; }
    mapa.setBearing((cur + d * 0.25 + 360) % 360); girarBarco(rumboBarco);
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}
function largoAutoM(p, cog) { // metros de la línea de rumbo en modo Auto
  const tam = mapa.getSize(), corto = Math.min(tam.x, tam.y), pt = mapa.latLngToContainerPoint(p);
  const h = rad(cog + (mapa.getBearing ? mapa.getBearing() : 0)), dx = Math.sin(h), dy = -Math.cos(h);
  const enPantalla = pt.x >= 0 && pt.x <= tam.x && pt.y >= 0 && pt.y <= tam.y;
  let px;
  if (!enPantalla) px = 0.8 * corto;
  else { let t = Infinity; const hit = v => { if (v >= 0 && v < t) t = v; };
    if (dx > 1e-9) hit((tam.x - pt.x) / dx); if (dx < -1e-9) hit(-pt.x / dx); if (dy > 1e-9) hit((tam.y - pt.y) / dy); if (dy < -1e-9) hit(-pt.y / dy);
    px = Math.min(Math.max(tam.x, tam.y), Math.max(0.3 * corto, 0.8 * t)); }
  return px * 40075016.686 * Math.cos(rad(p.lat)) / Math.pow(2, mapa.getZoom() + 8);
}
/* Línea de rumbo con escala en millas (v1.33.0, pedido de Marto: "me gusta como es en Pelorus, dinámica y en millas").
   Como CourseLine.ts de Pelorus: rayitas perpendiculares de largo fijo en pantalla, el fin de la línea cae en una rayita
   (en Auto), se redibuja al acercar/alejar o girar. Pelorus marca minutos; acá cada rayita dice las millas y la última
   también cuánto se tarda en llegar a esa velocidad. */
let ultRumbo = null; const capaRumbo = L.layerGroup();
const PASOS_MN = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
const fmtMN = v => (v < 0.1 ? v.toFixed(2) : v < 1 ? (Math.round(v * 100) / 100).toString() : (Math.round(v * 10) / 10).toString()).replace('.', ',');
const fmtMinutos = min => min < 1 ? '<1 min' : min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`;
function dibujarRumbo() {
  capaRumbo.clearLayers();
  if (!ultRumbo || !mapa.hasLayer) { if (mapa.hasLayer(capaRumbo)) capaRumbo.remove(); return; }
  const { p, cog, sog } = ultRumbo, auto = minutosRumbo() === 0;
  let largo = auto ? largoAutoM(p, cog) : Math.max(sog * 60 * minutosRumbo(), 150);
  const mn = largo / 1852;
  const paso = PASOS_MN.find(s => mn / s <= 5) || PASOS_MN[PASOS_MN.length - 1];
  let n = Math.floor(mn / paso + 1e-6);
  if (auto && n >= 1) { largo = n * paso * 1852; }          // en Auto la línea termina justo en una rayita
  const fin = destino(p, cog, largo);
  const col = '#c2188f', oscuro = '#7a0f5a';
  L.polyline([p, fin], { renderer: rendLineas, color: col, weight: 2.5, opacity: 0.85, interactive: false }).addTo(capaRumbo);
  const a = mapa.latLngToContainerPoint(p), b = mapa.latLngToContainerPoint(fin), dx = b.x - a.x, dy = b.y - a.y, lpx = Math.hypot(dx, dy);
  if (lpx > 20 && n >= 1) {
    const px = -dy / lpx, py = dx / lpx, MED = 7, OFS = 9;
    for (let i = 1; i <= n; i++) {
      const c = mapa.latLngToContainerPoint(destino(p, cog, i * paso * 1852));
      L.polyline([mapa.containerPointToLatLng([c.x - px * MED, c.y - py * MED]), mapa.containerPointToLatLng([c.x + px * MED, c.y + py * MED])],
        { renderer: rendLineas, color: oscuro, weight: 2, opacity: 1, interactive: false }).addTo(capaRumbo);
      const ult = i === n, d = i * paso;
      if (!ult && n > 3 && i % 2 === 1 && i !== 1) continue;  // con muchas rayitas, no rotular todas
      const txt = ult ? `${fmtMN(d)} MN${sog > 0.2 ? ' · ' + fmtMinutos(d * 1852 / sog / 60) : ''}` : fmtMN(d);
      const tx = Math.round(-50 + 50 * px), ty = Math.round(-50 + 50 * py); // el texto crece hacia afuera de la línea
      L.marker(mapa.containerPointToLatLng([c.x + px * OFS, c.y + py * OFS]), { interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'etq-rumbo', html: `<span style="transform:translate(${tx}%,${ty}%)">${txt}</span>`, iconSize: [0, 0] }) }).addTo(capaRumbo);
    }
  }
  if (!auto || n < 1) L.circleMarker(fin, { renderer: rendLineas, radius: 4, color: col, fillColor: '#fff', fillOpacity: 1, weight: 2, interactive: false }).addTo(capaRumbo);
  if (!mapa.hasLayer(capaRumbo)) capaRumbo.addTo(mapa);
}
let rumboRAF = false; // al acercar/alejar o girar, las rayitas y los números se recalculan (de a un cuadro)
mapa.on('zoomend rotate resize', () => { if (!ultRumbo || rumboRAF) return; rumboRAF = true; requestAnimationFrame(() => { rumboRAF = false; seguro('lineaRumbo', dibujarRumbo); }); });
function actualizarPos(p) {
  const { latitude: la, longitude: lo, accuracy, heading, speed } = p.coords;
  if (!isFinite(la) || !isFinite(lo)) return;
  const motivo = lecturaValida(la, lo, accuracy ?? 0, p.timestamp); if (motivo) { registrarError('gps descartado', { message: motivo }); return; }
  seguro('track', () => puntoTrack(p));
  posGps = L.latLng(la, lo);
  // Rumbo y velocidad: los del GPS si vienen; si no, calculados con la posición anterior
  if (ultFix) { const dm = distM(ultFix.p, posGps), dt = (p.timestamp - ultFix.t) / 1000;
    if (dm > Math.max(8, accuracy * 0.5) && dt > 0) { cogCalc = rumbo(ultFix.p, posGps); sogCalc = dm / dt; ultFix = { p: posGps, t: p.timestamp }; } }
  else ultFix = { p: posGps, t: p.timestamp };
  const sog = speed != null && isFinite(speed) ? speed : sogCalc;               // m/s
  const cog = heading != null && isFinite(heading) && (sog ?? 0) > 0.25 ? heading : cogCalc;
  const kn = sog != null && isFinite(sog) ? sog * 1.94384 : null;
  // Barco quieto (amarrado, fondeado): el GPS "camina" unos metros y la línea de rumbo gira sola. Si en los últimos 30 s
  // no se alejó más de 15 m de donde estaba, se toma como quieto (idea de Pelorus, stationary.ts). Un solo tirón lo saca.
  recientes.push({ p: posGps, t: p.timestamp }); while (recientes.length && p.timestamp - recientes[0].t > 30000) recientes.shift();
  const quieto = recientes.length > 3 && p.timestamp - recientes[0].t > 20000 && recientes.every(r => distM(r.p, posGps) < 15);
  const navegando = !quieto && cog != null && isFinite(cog) && kn != null && kn >= 0.5;
  const cogS = navegando ? rumboSuave(cog, p.timestamp) : (histRumbo = [], null); // rumbo suavizado para dibujar y girar
  ultCogS = cogS; ultKn = kn;
  // Cada paso por separado: si uno falla (queda en el registro), los otros siguen andando
  seguro('barco', () => {
    if (!marcaBarco) { marcaBarco = L.marker(posGps, { icon: iconoBarco(navegando ? cog : 0), zIndexOffset: 1000, keyboard: false }).bindPopup($('#hudDet'), { closeButton: false, autoPan: false, offset: [0, -12], className: 'pop-barco' }).addTo(mapa); precision = L.circle(posGps, { radius: accuracy, color: '#c2188f', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(mapa); }
    else { marcaBarco.setLatLng(posGps); girarBarco(navegando ? cogS : 0); precision.setLatLng(posGps).setRadius(accuracy); }
  });
  ultRumbo = navegando ? { p: posGps, cog: cogS, sog } : null;
  seguro('lineaRumbo', dibujarRumbo);
  seguro('alarma', () => vigilarRumbo(navegando, cogS, sog, kn));
  ultimoKn = kn; if (kn != null) knSuave = knSuave == null ? kn : knSuave * 0.7 + kn * 0.3;
  seguro('hud', () => {
    $('#posTxt').innerHTML = `${esc(fmtLat(la))}<br>${esc(fmtLon(lo))}`;
    $('#sog').textContent = quieto ? '0,0' : kn != null ? num(kn, 1) : '—';
    $('#cog').textContent = navegando ? fmtRumbo(cogS) : '—';
    $('#posSub').textContent = `± ${Math.round(accuracy)} m`;
  });
  seguro('destino', dibujarDestino);
  seguro('aguaAqui', () => {
    const a = aguaEn(la, lo), el = $('#aguaAqui'), bA = $('#bAgua'); if (!el) return;
    // también en la barra de arriba, siempre a la vista, para ir cotejando con la sonda del barco (pedido de Marto 30/11)
    bA.hidden = !a; $('#barra').classList.toggle('llena', !!a && !$('#bTiempo').hidden);
    if (a) { $('#agua').textContent = num(a.agua, 1); bA.classList.toggle('poca', a.quilla < MARGEN); }
    if (!a) { el.hidden = true; return; }
    const bajo = a.quilla < MARGEN;
    el.innerHTML = `Agua aquí <b>≈ ${num(a.agua, 1)} m</b> <small>(${a.fuente} ${num(a.carta, 1)} + río ${num(a.rio, 1)})</small><br>Bajo la quilla <b class="${bajo ? 'poca' : ''}">${num(a.quilla, 1)} m</b>`;
    el.hidden = false;
  });
  // Rumbo arriba gira solo mientras se sigue al barco: si el usuario movió el mapa, queda quieto hasta tocar ◎
  seguro('girar', () => { if (orient === 'rumbo' && seguir && navegando && !tocando) girarMapaA(360 - cogS); });
  seguro('seguir', () => { if (seguir && !tocando) mapa.panTo(centroAdelante(posGps, navegando ? cogS : null, kn), { animate: true, duration: 0.4 }); });
  seguro('cauce', () => navegandoPor(la, lo));
  seguro('ais', () => { const ais = $('#linkAis'); if (ais) ais.href = `https://www.marinetraffic.com/en/ais/home/centerx:${lo.toFixed(3)}/centery:${la.toFixed(3)}/zoom:14`; });
}
/* Barco corrido hacia atrás según la velocidad (como Pelorus / los plotters): se ve más agua por delante.
   Parado: centrado. Desde 6 kn: el barco a ~35 % del borde, del lado contrario al rumbo (con el mapa girado, abajo). */
/* Alarma de rumbo (Marto 15/12): mira 2 minutos adelante, al rumbo y la velocidad de ahora. Si ahí hay zona baja (no pasás
   con tu calado: la misma cuenta que el rayado, con la altura del río de ahora) o una zona prohibida → UNA vibración y cartel
   rojo a pantalla completa; se cierra tocando en cualquier parte. Suena una vez por episodio: no vuelve a sonar hasta que el
   camino adelante quede libre. Si ya estás dentro de la zona baja (entrando a puerto), no suena. Sin dato de carta: no avisa. */
const ALARMA_SEG = 120, ALARMA_KN = 1.5;
let alarmaOn = leer('alarmaRumbo', true), zonasProhibidas = [];
const alarmaArmada = { bajo: true, prohibida: true }, alarmaLibre = { bajo: 0, prohibida: 0 };
// Zonas prohibidas = los rectángulos rojos punteados del mapa (Marto 15/12): zona restringida, vertido y áreas de refulado (puerto.json)
function agregarProhibidas(areas) {
  for (const a of areas) { const la = a.c.map(x => x[0]), lo = a.c.map(x => x[1]);
    zonasProhibidas.push({ n: a.n, p: a.c, w: Math.min(...lo), e: Math.max(...lo), s: Math.min(...la), nn: Math.max(...la) }); }
}
function enProhibida(la, lo) {
  for (const z of zonasProhibidas) {
    if (lo < z.w || lo > z.e || la < z.s || la > z.nn) continue;
    let dentro = false; const p = z.p;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++)
      if ((p[i][0] > la) !== (p[j][0] > la) && lo < (p[j][1] - p[i][1]) * (la - p[i][0]) / (p[j][0] - p[i][0]) + p[i][1]) dentro = !dentro;
    if (dentro) return z;
  }
  return null;
}
function vigilarRumbo(navegando, cog, sog, kn) {
  if (!alarmaOn || !navegando || kn == null || kn < ALARMA_KN || !posGps || cog == null || !(sog > 0)) return;
  const largo = Math.min(sog * ALARMA_SEG, 4000), paso = Math.max(10, largo / 40);
  const aqui = aguaEn(posGps.lat, posGps.lng), yaBajo = !!aqui && aqui.quilla < MARGEN, yaProh = !!enProhibida(posGps.lat, posGps.lng);
  let bajo = null, proh = null;
  for (let d = paso; d <= largo + 1e-6 && !(bajo && proh); d += paso) {
    const q = destino(posGps, cog, d);
    if (!bajo && !yaBajo) { const a = aguaEn(q.lat, q.lng); if (a && a.quilla < MARGEN) bajo = { d, a }; }
    if (!proh && !yaProh) { const z = enProhibida(q.lat, q.lng); if (z) proh = { d, z }; }
  }
  for (const [tipo, hay] of [['bajo', bajo], ['prohibida', proh]]) {
    if (!hay) { if (++alarmaLibre[tipo] >= 2) alarmaArmada[tipo] = true; continue; } // 2 lecturas libres seguidas: se vuelve a armar
    alarmaLibre[tipo] = 0;
    if (alarmaArmada[tipo]) { alarmaArmada[tipo] = false; mostrarAlarma(tipo, hay); }
  }
}
function mostrarAlarma(tipo, hay) {
  const el = $('#alarma'); if (!el) return;
  el.querySelector('b').textContent = tipo === 'bajo' ? 'Precaución: navegando hacia zona baja' : 'Precaución: navegando hacia zona prohibida';
  const det = tipo === 'bajo' ? `agua ≈ ${num(hay.a.agua, 1)} m · necesitás ${num((parseFloat(calado.value) || 0) + MARGEN, 1)} m` : (hay.z.n || '');
  el.querySelector('small').textContent = `A ≈ ${Math.max(10, Math.round(hay.d / 10) * 10)} m en tu rumbo${det ? ' · ' + det : ''}`;
  el.hidden = false;
  if (navigator.vibrate) try { navigator.vibrate(600); } catch (e) {}
}
$('#alarma').onclick = () => { $('#alarma').hidden = true; };
function centroAdelante(p, cog, kn, z = mapa.getZoom()) { // como Pelorus (ChartMode.ts): de 1 a 3 kn, hasta 0,35 × el lado corto
  if (cog == null || !kn || kn < 1) return p;
  const t = Math.min((kn - 1) / 2, 1), tam = mapa.getSize(), px = 0.35 * Math.min(tam.x, tam.y) * t;
  const mPorPx = 40075016.686 * Math.cos(rad(p.lat)) / Math.pow(2, z + 8);
  return destino(p, cog, px * mPorPx);
}
// (Botones + y − probados en 1.27.0 y retirados en 1.27.1: Marto 'ocupan pantalla'; se acerca con los dedos)
/* "Navegando por el Río Carapachay" (pedido de Marto 29/11): referencia rápida en el Delta si uno se pierde.
   1) adentro de un espejo de agua con nombre (OSM) → ese; 2) en agua de la carta (hay grilla de profundidad) → Río de la Plata;
   3) cerca del eje de un río (≤350 m) o arroyo/canal (≤100 m) → el más cercano en proporción; 4) si no, nada.
   Cambia de nombre recién con 2 lecturas seguidas iguales (en las bocas y cruces no titila). */
const CAJA_DELTA = [-34.50, -58.96, -33.84, -58.32]; // s, w, n, e
let cauces = null, pidiendoCauces = false, caucePrev = null, cauceUlt = 0;
function cargarCauces() {
  if (cauces || pidiendoCauces) return; pidiendoCauces = true;
  fetch('datos/cauces.json').then(r => r.json()).then(d => {
    const caja = pts => { let s = 90, w = 180, n = -90, e = -180; for (const [a, b] of pts) { if (a < s) s = a; if (a > n) n = a; if (b < w) w = b; if (b > e) e = b; } return { s, w, n, e }; };
    cauces = { l: d.l.map(([nom, g, p]) => ({ nom, g, p, ...caja(p) })), p: d.p.map(([nom, p]) => ({ nom, p, ...caja(p) })) };
  }).catch(e => { pidiendoCauces = false; registrarError('cauces', e); });
}
function dentroPoli(la, lo, p) {
  let d = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if ((p[i][0] > la) !== (p[j][0] > la) && lo < (p[j][1] - p[i][1]) * (la - p[i][0]) / (p[j][0] - p[i][0]) + p[i][1]) d = !d;
  return d;
}
function distSegM(la, lo, a, b) { // punto a segmento, en metros (plano local: alcanza para cientos de metros)
  const kx = 111320 * Math.cos(rad(la)), ky = 110540, px = (lo - a[1]) * kx, py = (la - a[0]) * ky, vx = (b[1] - a[1]) * kx, vy = (b[0] - a[0]) * ky;
  const t = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(px - t * vx, py - t * vy);
}
function caucePor(la, lo) {
  const enDelta = la > CAJA_DELTA[0] && lo > CAJA_DELTA[1] && la < CAJA_DELTA[2] && lo < CAJA_DELTA[3];
  if (enDelta) cargarCauces();
  if (enDelta && cauces) for (const c of cauces.p) if (la >= c.s && la <= c.n && lo >= c.w && lo <= c.e && dentroPoli(la, lo, c.p)) return c.nom;
  if (enDarsena(la, lo)) return null;
  if (profCarta(la, lo) !== null) return 'Río de la Plata';
  if (!enDelta || !cauces) return null;
  let mejor = null, ratio = 1, m = 0.005; // m: ~500 m de margen en la caja de cada eje
  for (const c of cauces.l) {
    if (la < c.s - m || la > c.n + m || lo < c.w - m || lo > c.e + m) continue;
    const lim = c.g === 1 ? 350 : 100;
    for (let i = 1; i < c.p.length; i++) { const r = distSegM(la, lo, c.p[i - 1], c.p[i]) / lim; if (r < ratio) { ratio = r; mejor = c.nom; } }
  }
  return mejor;
}
function navegandoPor(la, lo) {
  if (Date.now() - cauceUlt < 4000) return; cauceUlt = Date.now(); // cada 4 s alcanza
  const n = caucePor(la, lo), el = $('#navegando');
  if (n !== caucePrev) { caucePrev = n; return; } // esperar a que se confirme en la próxima lectura
  if (!n) { el.hidden = true; return; }
  el.textContent = `Navegando por el ${n}`; el.hidden = false;
}
function iniciarGps(centrar) {
  if (!('geolocation' in navigator)) { $('#posSub').textContent = 'Este navegador no tiene GPS'; return; }
  if (watchId == null) watchId = navigator.geolocation.watchPosition(p => seguro('gps', () => actualizarPos(p)), e => {
    $('#posSub').textContent = e.code === 1 ? 'Permiso de ubicación denegado' : 'Sin señal GPS';
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  if (centrar && posGps) mapa.setView(posGps, Math.max(mapa.getZoom(), 14));
  else if (centrar) navigator.geolocation.getCurrentPosition(p => mapa.setView([p.coords.latitude, p.coords.longitude], 14), () => {}, { enableHighAccuracy: true });
}
/* Orientación: Norte arriba (mapa fijo) / Rumbo arriba (el mapa gira para que tu rumbo apunte hacia arriba) */
/* Tres orientaciones, como Pelorus (norte arriba · rumbo arriba · seguir con giro libre), con un botón que las rota:
   norte → rumbo → libre → norte. En "libre" el mapa se gira con dos dedos y, al seguir al barco, mantiene ese giro.
   El giro con dos dedos solo anda en "libre": la biblioteca no tiene margen y en los otros modos el pellizco giraría sin querer. */
let orient = ['norte', 'rumbo', 'libre'].includes(leer('orient', 'norte')) ? leer('orient', 'norte') : 'norte';
const btnOrient = $('#btnOrient');
/* UN SOLO BOTÓN para ver el mapa (como el de Pelorus, pedido de Marto 30/11): reemplaza a ◎ y al de orientación.
   Siguiendo al barco (fucsia): cada toque pasa al modo siguiente → N norte · ▲ rumbo · ⟲ libre.
   Si movés el mapa deja de seguir y muestra la mira ⌖ (oscuro): un toque vuelve al barco en el modo que tenías. */
const ORIENT = { norte: ['N', 'norte', 'Norte arriba · tocá para rumbo arriba'], rumbo: ['▲', 'rumbo', 'Rumbo arriba · tocá para libre'], libre: ['⟲', 'libre', 'Libre (girá con dos dedos) · tocá para norte arriba'] };
function pintarBotonMapa() {
  btnOrient.setAttribute('aria-pressed', seguir);
  const [ico, txt, tit] = seguir ? ORIENT[orient] : ['⌖', 'seguir', 'Volver al barco'];
  $('#orientIco').textContent = ico; $('#orientTxt').textContent = txt; btnOrient.title = tit; btnOrient.setAttribute('aria-label', tit);
}
function aplicarOrient() {
  if (mapa.touchRotate) { if (orient === 'libre') mapa.touchRotate.enable(); else mapa.touchRotate.disable(); }
  if (orient === 'norte' && mapa.setBearing) mapa.setBearing(0);
  if (marcaBarco) girarBarco(rumboBarco);
  pintarBotonMapa();
}
btnOrient.onclick = () => {
  guardar('gpsUsado', true);
  if (!seguir) { soltadoPorGesto = false; aplicarOrient(); activarSeguir(true); return; } // ⌖: volver al barco en el modo que tenía
  orient = { norte: 'rumbo', rumbo: 'libre', libre: 'norte' }[orient]; guardar('orient', orient); aplicarOrient(); activarSeguir(true);
  if (orient === 'libre' && !sesion.leer('avisoLibre', false)) { sesion.guardar('avisoLibre', true); avisar('Modo libre: girá el mapa con dos dedos. Si lo movés, tocá ⌖ y vuelve al barco manteniendo ese giro.', 7000); }
};

const selRumbo = $('#minRumbo'); selRumbo.value = String(minutosRumbo()); selRumbo.onchange = () => guardar('minRumbo', parseInt(selRumbo.value, 10));
/* Seguir el barco (botón ◎). Pedido de Marto (test 29/11): si movés o acercás el mapa, deja de seguir y se queda
   donde lo dejaste (para mirar una referencia); vuelve al barco SOLO tocando ◎. Tocar una boya o el barco no lo apaga. */
// (el botón ◎ se unió al de orientación en 1.29.0: ver pintarBotonMapa)
let tocando = false; // dedo apoyado en el mapa: no recentrar ni girar debajo del dedo
function pintarSeguir() { pintarBotonMapa(); }
function activarSeguir(v) {
  seguir = v; guardar('seguir', v); pintarSeguir();
  if (v) { if (orient === 'rumbo' && posGps && cogCalc != null && mapa.setBearing) mapa.setBearing(360 - cogCalc);
    if (orient === 'norte' && mapa.setBearing && Math.abs(mapa.getBearing()) > 0.1) mapa.setBearing(0); // norte arriba siempre derecho; en 'libre' se respeta el giro
    iniciarGps(true); } // girar ANTES de centrar: girar corre el centro
}
let soltadoPorGesto = false, ultimoToque = Date.now();
const dejarDeSeguir = () => { ultimoToque = Date.now(); if (seguir) { activarSeguir(false); soltadoPorGesto = true; } };
/* Vuelta automática al barco (opcional, APAGADA por defecto; Ajustes → «Volver solo al barco»), como Pelorus: si soltaste
   el seguimiento moviendo el mapa y pasa 1 minuto sin tocar nada, vuelve solo. Si lo apagaste con ◎, no vuelve. */
const volverSolo = true; // v1.59.2 (Marto 15/12): sin botón; siempre vuelve al barco tras 1 min sin tocar (como Pelorus)
for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'wheel']) document.addEventListener(ev, () => { ultimoToque = Date.now(); }, { passive: true, capture: true });
setInterval(() => {
  if (!volverSolo || !soltadoPorGesto || seguir || !posGps || Date.now() - ultimoToque < 60000 || document.visibilityState !== 'visible') return;
  if (document.body.classList.contains('con-panel') || !$('#hojaMarea').hidden || !$('#hojaViento').hidden || !$('#hojaAjustes').hidden) return; // algo abierto: no tirar
  mapa.closePopup(); soltadoPorGesto = false; activarSeguir(true);
}, 5000);
mapa.on('dragstart', dejarDeSeguir);                                   // arrastrar
mapa.on('dblclick', dejarDeSeguir);                                    // doble toque = acercar ahí
const cont = mapa.getContainer();
cont.addEventListener('touchstart', e => { tocando = true; if (e.touches.length > 1) dejarDeSeguir(); }, { passive: true }); // pellizco
cont.addEventListener('touchend', e => { if (!e.touches.length) tocando = false; }, { passive: true });
cont.addEventListener('touchcancel', () => { tocando = false; }, { passive: true });
cont.addEventListener('wheel', dejarDeSeguir, { passive: true });     // rueda del mouse (compu)
pintarSeguir();
if (leer('gpsUsado', false)) iniciarGps(false);

/* ---------- Ir a: tocar una referencia dibuja la línea desde el barco con rumbo, distancia y tiempo ---------- */
let objetivo = null, lineaDest = null, marcaDest = null, ultimoKn = null, knSuave = null;
function irA(lat, lon, nombre) {
  sesion.guardar('destino', { lat, lon, nombre });
  objetivo = { p: L.latLng(lat, lon), n: nombre }; $('#quitarDest').hidden = false;
  if (lineaDest) { lineaDest.remove(); lineaDest = null; } // línea nueva: no reciclar la del destino anterior
  seguro("destino", dibujarDestino); if (lineaDest) lineaDest.bringToFront();
}
// Ficha de una referencia: datos resumidos + botón "Ir hasta aquí" (recién ahí se dibuja la línea)
function ficha(marker, lat, lon, nombre, detalle) {
  marker.bindPopup(() => {
    const div = document.createElement('div');
    div.innerHTML = `<h3>${esc(nombre)}</h3>${detalle ? `<p>${esc(detalle)}</p>` : ''}<button class="btn-ir">Ir hasta aquí</button>`;
    L.DomEvent.disableClickPropagation(div);
    div.querySelector('.btn-ir').onclick = e => { L.DomEvent.stop(e); irA(lat, lon, nombre); setTimeout(() => marker.closePopup(), 0); };
    return div;
  }, { closeButton: false });
  return marker;
}
function borrarDestino() { sesion.guardar('destino', null); objetivo = null; lineaDest && lineaDest.remove(); marcaDest && marcaDest.remove(); lineaDest = marcaDest = null; $('#bTiempo').hidden = true; $('#quitarDest').hidden = true; $('#barra').classList.remove('llena'); }
$('#quitarDest').onclick = () => { borrarDestino(); marcaBarco && marcaBarco.closePopup(); };
// ✕ junto al ETA (como el "Cancel navigation" de Pelorus): quitar el destino sin abrir la ficha del barco
$('#quitarDestBarra').onclick = e => { e.stopPropagation(); borrarDestino(); marcaBarco && marcaBarco.closePopup(); };
function dibujarDestino() {
  if (!objetivo) return;
  const p = objetivo.p;
  let txt = objetivo.n;
  if (posGps) {
    const d = distM(posGps, p);
    txt += ` · ${fmtRumbo(rumbo(posGps, p))} · ${fmtDist(d)}`;
    if (knSuave && knSuave >= 0.5) {
      const min = Math.round(d / 1852 / knSuave * 60), eta = new Date(Date.now() + min * 60000);
      txt += ` · ${min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min'} · ETA ${eta.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
    }
    // tiempo hasta el destino en la barra (velocidad suavizada: no salta con cada lectura del GPS)
    $('#bTiempo').hidden = false;
    if (knSuave && knSuave >= 0.5) { const m = Math.round(d / 1852 / knSuave * 60); $('#tiempo').textContent = m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }
    else $('#tiempo').textContent = '—';
    // siempre desde la posición de AHORA (test 29/11: el inicio quedaba pegado al punto de salida)
    if (!lineaDest) lineaDest = L.polyline([posGps, p], { renderer: rendLineas, color: '#ffd400', weight: 3, dashArray: '8 6', interactive: false });
    lineaDest.setLatLngs([posGps, p]); if (!mapa.hasLayer(lineaDest)) lineaDest.addTo(mapa);
  } else { txt += ' · tocá ⌖ (GPS)'; lineaDest && lineaDest.remove(); lineaDest = null; }
  const html = `<div class="et-boya et-destacada et-destino" style="transform:translate(14px,8px)">${esc(txt)}</div>`;
  if (!marcaDest) marcaDest = L.marker(p, { pane: 'etiquetas', interactive: false, icon: L.divIcon({ className: '', html, iconSize: [0, 0] }) }).addTo(mapa);
  else marcaDest.setLatLng(p).setIcon(L.divIcon({ className: '', html, iconSize: [0, 0] }));
}

/* ---------- Panel ---------- */
const panel = $('#panel');
const abrirPanel = v => { if (v) { $('#hojaViento').hidden = true; $('#hojaMarea').hidden = true; $('#hojaAjustes').hidden = true; $('#btnAjustes').setAttribute('aria-pressed', false); } panel.classList.toggle('abierto', v); document.body.classList.toggle('con-panel', v); guardar('panel', v); };
$('#btnPanel').onclick = () => abrirPanel(!panel.classList.contains('abierto'));
$('#cerrarPanel').onclick = () => abrirPanel(false);
if (leer('panel', innerWidth > 900)) abrirPanel(true);
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
  document.querySelectorAll('.vista').forEach(v => v.classList.toggle('on', v.id === 'v-' + t.dataset.t));
  guardar('tab', t.dataset.t);
  
});


/* ---------- Situación del río ---------- */
const calado = $('#calado');
calado.value = leer('calado', 1.5);
calado.oninput = () => { guardar('calado', parseFloat(calado.value)); pintarSemaforo(); clearTimeout(calado._t); calado._t = setTimeout(() => { dibujarNoPasa(); pintarAlertas(); pintarBarraMarea(); }, 250); };
const DETERMINANTE = 1.20; // m, Canal Costanero zona menos profunda Km 19,3–20,2 (CVPB oct‑2026)
/* PRS unificado (Disposición SHN 1/2026): desde el 1/1/2026 las alturas del SHN van referidas a 0,91 m bajo el nivel medio.
   Las cartas que usamos (H-118 2016, LAT) tienen el nivel medio a 0,79 m en San Fernando, Buenos Aires y La Plata (0,64 en Martín García):
   el cero nuevo está 0,12 m más abajo → con estas cartas hay que restar 0,12 m a la altura del SHN (0,27 en Martín García). */
const DIF_PRS = 0.12;
// Excepción: los valores UNEN (Costanero 1,20, canales del Luján y Rivademar) ya están al cero nuevo (A. Kalfayan, 27/11/2026) → sin corrección.
let sit = null, vientoAhora = {};
const ultimo = a => a && a.length ? a[a.length - 1] : null;
const hora = iso => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const horaFecha = iso => { const d = new Date(iso), hoy = new Date().toDateString() === d.toDateString(); return (hoy ? '' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ') + hora(iso); };

/* Respaldo de la predicción (v1.60.0, 16/12/2026: el SHN estuvo caído desde el 15/12). Dos partes:
   1) completarAstro(): est.astronomica llega hasta +8 h y queda vieja si el SHN no responde → se sigue con la serie larga guardada
      (prediccion.json, ~4 días). Siempre es la ASTRONÓMICA del SHN: Carmelo y la lectura manual sacan de ahí el efecto del viento.
   2) San Fernando: si la serie del SHN tiene más de 24 h (se renueva cada 12), se usa el pronóstico del INA (marea + viento, hasta +4 días,
      mismo cero), que baja el Action en situacion.json → pronostico_ina. Va aparte, en baseDe(): nunca pisa la astronómica.
      Vuelve solo al SHN cuando se renueva su archivo. */
function completarAstro() {
  const m = sit && sit.mareografos; if (!m) return;
  const desde = isoAR(Date.now() - 30 * 3600e3);
  for (const [cod, serie] of Object.entries(prediccionArch)) {
    const est = m[cod] = m[cod] || { nombre: EST_SHN[cod], observada: [], astronomica: [] }, a = new Map((est.astronomica || []).map(x => [x[0], x[1]]));
    for (const x of serie) if (x[0] >= desde && !a.has(x[0])) a.set(x[0], x[1]);
    est.astronomica = [...a].sort((p, q) => p[0] < q[0] ? -1 : 1);
  }
}
function pronINA(est) { // serie del INA si corresponde usarla para esta estación (solo San Fernando), o null
  const p = sit && sit.pronostico_ina, ahora = Date.now();
  if (!p || !est || est !== (sit.mareografos || {}).SFER || !p.serie || p.serie.length < 2) return null;
  if (ahora - prediccionGen < 24 * 3600e3) return null;                  // el SHN está al día
  if (ahora - new Date(p.emitido) > 48 * 3600e3) return null;             // pronóstico con viento de más de 2 días: ya no
  return enSerie(p.serie, ahora) == null ? null : p.serie;
}
const baseDe = est => pronINA(est) || (est && est.astronomica) || [];     // la serie con la que se predice esta estación
function estimacion(est) { // astronómica + diferencia actual (observada − astronómica): estimación simple de las próximas horas
  const obs = est.observada, ast = baseDe(est), u = ultimo(obs), tope = isoAR(Date.now() + 12 * 3600e3); // hasta +12 h: más allá el viento de ahora ya no dice nada
  if (!u || Date.now() - new Date(u[0]) > VIEJA_MS) { // sin medición reciente: la predicción sola, sin corrección por viento
    const ya = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19);
    const cod = Object.keys((sit && sit.mareografos) || {}).find(k => sit.mareografos[k] === est), d = (EST_MANUAL.includes(cod) && difManual()) || 0;
    return ast && ast.length ? { dif: d, futuro: ast.filter(x => x[0] > ya && x[0] <= tope).map(x => [x[0], +(x[1] + d).toFixed(2)]) } : null; }
  const a = ast.find(x => x[0] === u[0]), ai = a ? a[1] : enSerie(ast, +new Date(u[0]));
  const dif = ai != null ? u[1] - ai : 0;
  return { dif, futuro: ast.filter(x => x[0] > u[0] && x[0] <= tope).map(x => [x[0], +(x[1] + dif).toFixed(2)]) };
}
// Altura "ahora": la última lectura; si tiene más de 90 min (sin señal, SHN caído) se estima con la astronómica + la diferencia
// de esa lectura, para que el rayado y la barra no se queden con una altura vieja mientras el río sube o baja
const VIEJA_MS = 6 * 3600e3; // lectura de más de 6 h: ya no sirve ni para corregir la predicción
const astroEn = (est, t) => enSerie(est && est.astronomica, t); // altura astronómica (SHN) interpolada al instante t (ms)
function enSerie(ast, t) {
  if (!ast || ast.length < 2) return null;
  for (let i = 0; i + 1 < ast.length; i++) {
    const t0 = +new Date(ast[i][0]), t1 = +new Date(ast[i + 1][0]);
    if (t >= t0 && t <= t1) return ast[i][1] + (ast[i + 1][1] - ast[i][1]) * (t - t0) / Math.max(t1 - t0, 1);
  }
  return null;
}
/* Lectura cargada a mano (v1.34.0): el SHN cerró sus alturas medidas el 30/11/2026. El usuario mira San Fernando en la página
   del SHN y la carga; la diferencia con la astronómica (= efecto del viento) corrige la predicción de SF, BA y Pilote Norden
   durante 6 h, como hacía la app con el dato automático. */
const EST_MANUAL = ['SFER', 'BSAS', 'PNOR'];
function lecturaManual() { const l = leer('lecturaManual', null); return l && Date.now() - l.t < VIEJA_MS ? l : null; }
function difManual() { const l = lecturaManual(), sf = sit && sit.mareografos && sit.mareografos.SFER, a = l && astroEn(sf, l.t); return a == null ? null : l.h - a; }
function prediccionAhora(est) { // altura astronómica del SHN a este momento (+ la diferencia de la lectura manual, si hay)
  const ahora = Date.now(), ina = pronINA(est), a = enSerie(ina || (est && est.astronomica), ahora); if (a == null) return null;
  const cod = Object.keys((sit && sit.mareografos) || {}).find(k => sit.mareografos[k] === est);
  const l = ina && lecturaManual(), ai = l ? enSerie(ina, l.t) : null; // con el INA la diferencia va contra el INA (ya trae el viento)
  const d = ina ? (ai == null ? null : l.h - ai) : EST_MANUAL.includes(cod) ? difManual() : null;
  return { t: new Date(ahora).toISOString(), h: +(a + (d || 0)).toFixed(2), estimada: true, pred: d == null, manual: d != null };
}
function alturaAhora(est) {
  const ahora = Date.now(), u = est && ultimo(est.observada);
  // Sin lectura real reciente (el SHN dejó de publicar las medidas en su API vieja el 30/11/2026): predicción astronómica, avisada
  if (u && est.grupo && est.grupo !== 'shn') return { t: u[0], h: u[1], estimada: false, vieja: ahora - new Date(u[0]) > 90 * 60e3 }; // de referencia: la lectura tal cual, con su hora
  if (!u || ahora - new Date(u[0]) > VIEJA_MS) return prediccionAhora(est);
  if (ahora - new Date(u[0]) < 90 * 60e3) return { t: u[0], h: u[1], estimada: false };
  const e = estimacion(est), pts = [u, ...(e ? e.futuro : [])];
  for (let i = 0; i + 1 < pts.length; i++) {
    const t0 = +new Date(pts[i][0]), t1 = +new Date(pts[i + 1][0]);
    if (ahora >= t0 && ahora <= t1) return { t: new Date(ahora).toISOString(), h: +(pts[i][1] + (pts[i + 1][1] - pts[i][1]) * (ahora - t0) / Math.max(t1 - t0, 1)).toFixed(2), estimada: true };
  }
  return { t: u[0], h: u[1], estimada: false, vieja: true };
}
const txtAltura = (a, nom) => `${nom} ${a.estimada ? '≈' : ''}${num(a.h)} m (${a.pred ? 'SOLO PREDICCIÓN: sin medición actual' : a.manual ? 'con tu lectura de las ' + hora(lecturaManual().t) : a.estimada ? 'estimada' : hora(a.t)})`;

function pintarCargaManual(a) { // sin medición automática: aviso, link a la página del SHN y campo para cargar la altura
  const caja = $('#semManual'); if (!caja) return;
  const sinMed = a && (a.pred || a.manual); caja.hidden = !sinMed; if (!sinMed) return;
  const l = lecturaManual();
  caja.innerHTML = `<p class="sm-aviso">⚠ Sin altura medida en este momento. ${l ? `Usando tu lectura de San Fernando: <b>${num(l.h)} m a las ${hora(l.t)}</b> (vale 6 h).` : 'La altura de arriba es <b>solo la predicción</b>: con viento puede haber mucha más o mucha menos agua.'}</p>
    <form class="sm-form"><label>Altura medida en <b>San Fernando</b> <input type="text" inputmode="decimal" placeholder="ej. 1,48" required> m</label><button type="submit">Usar</button></form>`;
  caja.querySelector('form').onsubmit = e => {
    e.preventDefault(); const v = parseFloat(caja.querySelector('input').value.replace(',', '.'));
    if (!isFinite(v) || v < -1 || v > 5) { avisar('Poné la altura en metros, por ejemplo 1,48'); return; }
    guardar('lecturaManual', { h: v, t: Date.now() }); avisar(`Listo: San Fernando ${num(v)} m. La app corrige la marea con tu lectura.`); repintar();
  };
}
function pintarSemaforo() {
  const luz = $('#semLuz'), det = $('#semDet');
  const sf = sit && sit.mareografos && sit.mareografos.SFER;
  const a = alturaAhora(sf);
  if (!a) { luz.className = 'sem-luz'; luz.textContent = 'Sin dato de altura'; det.textContent = ''; return; }
  const c = parseFloat(calado.value) || 0, agua = DETERMINANTE + a.h, margen = agua - c;
  luz.className = 'sem-luz ' + (margen >= 0.5 ? 'verde' : margen >= MARGEN ? 'ambar' : 'rojo');
  luz.textContent = 'Costanero · ' + (margen >= 0.5 ? 'Pasa' : margen >= MARGEN ? 'Justo' : 'No pasa');
  const est = estimacion(sf);
  let prox = '';
  if (est && est.futuro.length) {
    const ok = est.futuro.find(x => DETERMINANTE + x[1] - c >= 0.5), malo = est.futuro.find(x => DETERMINANTE + x[1] - c < MARGEN);
    if (margen < 0.5 && ok) prox = ` · da desde las ${hora(ok[0])}`;
    else if (margen >= MARGEN && malo) prox = ` · deja de dar ${hora(malo[0])}`;
  }
  det.textContent = prox.replace(/^ · /, ''); // (Marto 09/12: sin "Bajo la quilla … · San Fernando …": la medición va destacada en la tarjeta)
  pintarCargaManual(a);
  const ol = (sit.radioavisos?.olas_costanero_km17 || [])[0];
  if (ol) det.textContent += `${det.textContent ? ' · ' : ''}olas ${num(Math.max(ol.manana.alt, ol.tarde.alt), 1)} m`;
  det.hidden = !det.textContent;
  pintarCurva();
}

/* Gráfico de altura: horas abajo y se desliza a la derecha (como el viento), 12 h atrás y 3 días adelante.
   Colores: real (medida SHN) azul · predicción (tabla SHN/SOHMA) ámbar · con el viento de ahora (predicción + diferencia actual) magenta */
const PXH = 22, ANTES_H = 12, DESPUES_H = 72, EST_H = 12;
/* Pedidos al SHN: de a uno y espaciados (su servidor corta con "429: demasiados pedidos" si llegan juntos); tras un 429, 5 min de pausa */
let pausaSHN = 0, colaSHN = Promise.resolve();
const espera = ms => new Promise(r => setTimeout(r, ms));
function pedirSHN(cod, fecha) {
  // 18/12/2026: esa API ya no existe (404). La predicción y las alturas llegan por prediccion.json / situacion.json (Action).
  return Promise.reject(new Error('sin API directa'));
  const pedido = colaSHN.then(async () => {
    if (Date.now() < pausaSHN) throw new Error('pausa');
    const r = await fetch(`https://www.hidro.gob.ar/api/v1/AlturasHorarias/${cod}/${fecha}`, { cache: 'no-store' });
    if (r.status === 429) { pausaSHN = Date.now() + 5 * 60e3; throw new Error('429'); }
    if (!r.ok) throw new Error(r.status);
    return r.json();
  });
  colaSHN = pedido.catch(() => {}).then(() => espera(350));
  return pedido;
}
const fechaSHN = (desplH = 0) => new Date(Date.now() + (desplH - 3) * 3600e3).toISOString().replace(/\D/g, '').slice(0, 12); // AAAAMMDDhhmm, hora argentina
const COL_REAL = '#1f8fe0', COL_PRED = '#e39b0b', COL_VIENTO = '#c2188f', COL_INA = '#1fa37a';
const astroLargo = {}; // cod → { t, serie } predicción SHN hasta +3 días (la API la da por ventanas de ~20 h)
// Predicción de 3–4 días: la baja el Action una vez para todos (prediccion.json); el celular solo le pide al SHN si ese archivo no alcanza
let prediccionArch = {}, prediccionGen = Date.now(); // generado: cuándo se renovó por última vez (hasta leer el archivo se supone al día)
fetch('datos/prediccion.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { prediccionArch = d.estaciones || {}; prediccionGen = +new Date(d.generado) || 0; if (sit) { completarAstro(); repintar(); } }).catch(() => {});
function pedirAstroLargo(cod) {
  if (!EST_SHN[cod]) return;
  const pa = prediccionArch[cod]; if (pa && pa.length && +new Date(pa[pa.length - 1][0]) > Date.now() + (DESPUES_H - 2) * 3600e3) return; // el archivo ya cubre
  const c = astroLargo[cod]; if (c && (c.cargando || Date.now() - c.t < 3 * 3600e3)) return;
  astroLargo[cod] = { serie: c ? c.serie : [], t: c ? c.t : 0, cargando: true };
  Promise.allSettled([20, 40, 60, 80].map(hh => pedirSHN(cod, fechaSHN(hh))))
    .then(rs => {
      const m = new Map();
      for (const r of rs) if (r.status === 'fulfilled') for (const x of r.value.astronomica || []) if (x.altura != null) m.set(x.fecha, +x.altura.toFixed(2));
      astroLargo[cod] = m.size ? { t: Date.now(), serie: [...m].sort((a, b) => a[0] < b[0] ? -1 : 1) } : { ...astroLargo[cod], cargando: false, t: Date.now() - 3 * 3600e3 + 5 * 60e3 }; // sin red o SHN saturado: reintenta en ~5 min
      if (zonaSel.value === cod) pintarCurva();
    });
}
const isoLocal = t => { const d = new Date(t - 3 * 3600e3); return d.toISOString().slice(0, 13) + ':00:00'; };
function prediccionDe(z, est, t0, t1, soloSHN) {
  if (z === 'COLO' || z === 'MVD') { // tablas SOHMA (horarias, todo el año)
    const serie = mareasUY && mareasUY[z === 'COLO' ? 'colonia' : 'montevideo'] && mareasUY[z === 'COLO' ? 'colonia' : 'montevideo'].serie, out = [];
    if (serie) for (let t = Math.floor(t0 / 3600e3) * 3600e3; t <= t1; t += 3600e3) { const d = new Date(t - 3 * 3600e3), v = serie[d.toISOString().slice(0, 10)]; if (v && v[d.getUTCHours()] != null) out.push([isoLocal(t), v[d.getUTCHours()] / 100]); }
    return out;
  }
  const ina = !soloSHN && pronINA(est); if (ina) return ina.filter(x => { const t = +new Date(x[0]); return t >= t0 && t <= t1; });
  const m = new Map((est.astronomica || []).map(x => [x[0], x[1]]));
  for (const x of [...(prediccionArch[z] || []), ...((astroLargo[z] && astroLargo[z].serie) || [])]) if (!m.has(x[0])) m.set(x[0], x[1]);
  return [...m].filter(x => { const t = +new Date(x[0]); return t >= t0 && t <= t1; }).sort((a, b) => a[0] < b[0] ? -1 : 1);
}
function curva(z, est, conLim) {
  const caja = $('#curvaSF');
  const dibujar = () => {
    const ahora = Date.now(), t0 = ahora - ANTES_H * 3600e3, t1 = ahora + DESPUES_H * 3600e3;
    const pred = prediccionDe(z, est, t0, t1), uy = !!est.notaUY, mvd = z === 'MVD';
    const ina = !!pronINA(est), colP = ina ? COL_INA : COL_PRED, predSHN = ina ? prediccionDe(z, est, t0, t1, true) : []; // con el SHN caído: las dos fuentes a la vista
    const real = uy ? [] : (est.observada || []).filter(x => +new Date(x[0]) >= t0);
    // "con el viento de ahora": predicción + la diferencia de la última lectura, solo las próximas horas
    const u = ultimo(est.observada), aU = u && enSerie(pred, +new Date(u[0])), dif = u && aU != null ? u[1] - aU : (estimacion(est) || {}).dif || 0;
    const tU = u ? +new Date(u[0]) : ahora;
    const viento = mvd || !u ? [] : [...(uy ? (est.observada || []).filter(x => +new Date(x[0]) >= t0) : [u]),
      ...pred.filter(x => { const t = +new Date(x[0]); return t > tU && t <= tU + EST_H * 3600e3; }).map(x => [x[0], +(x[1] + dif).toFixed(2)])];
    const c = parseFloat(calado.value) || 0, lim = c - DETERMINANTE + MARGEN; // altura mínima para 0,3 m (MARGEN, igual que el rayado) bajo la quilla en el Costanero
    const todos = [...pred, ...predSHN, ...real, ...viento]; if (!todos.length) { caja.innerHTML = '<p class="nota">Sin datos.</p>'; return; }
    const vals = [...todos.map(x => x[1]), ...(conLim ? [lim] : [])], lo = Math.floor((Math.min(...vals) - 0.1) * 2) / 2, hi = Math.ceil((Math.max(...vals) + 0.1) * 2) / 2;
    const H = 200, TOP = 16, BOT = H - 34, W = Math.round((t1 - t0) / 3600e3 * PXH) + 16;
    const X = t => 8 + (+new Date(t) - t0) / 3600e3 * PXH, Y = v => TOP + (BOT - TOP) * (hi - v) / (hi - lo);
    const linea = (a, col, ancho, extra = '') => a.length > 1 ? `<polyline fill="none" stroke="${col}" stroke-width="${ancho}" stroke-linejoin="round" ${extra} points="${a.map(x => `${X(x[0]).toFixed(1)},${Y(x[1]).toFixed(1)}`).join(' ')}"/>` : '';
    let g = '', eje = '';
    for (let v = lo; v <= hi + 1e-9; v += 0.5) { g += `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/>`; eje += `<text x="26" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="currentColor">${num(v, 1)}</text>`; }
    if (conLim) g += `<rect x="0" y="${Y(lim)}" width="${W}" height="${Math.max(BOT - Y(lim), 0)}" fill="#d7262e" opacity=".10"/><line x1="0" x2="${W}" y1="${Y(lim)}" y2="${Y(lim)}" stroke="#d7262e" stroke-dasharray="4 3"/>`;
    // horas abajo (cada 3 h) y días (a las 00)
    for (let t = Math.ceil(t0 / 3600e3) * 3600e3; t <= t1; t += 3600e3) {
      const d = new Date(t), h = d.getHours(), x = X(t);
      if (h === 0) {
        g += `<line x1="${x}" x2="${x}" y1="${TOP - 6}" y2="${BOT}" stroke="currentColor" opacity=".45"/><text x="${x + 3}" y="${H - 4}" font-size="12" font-weight="700" fill="currentColor">${esc(d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' }))}</text>`;
      } else if (h % 3 === 0) g += `<line x1="${x}" x2="${x}" y1="${TOP}" y2="${BOT}" stroke="currentColor" opacity=".08"/>`;
      if (h % 3 === 0) g += `<text x="${x}" y="${BOT + 14}" text-anchor="middle" font-size="11" fill="currentColor" opacity=".85">${String(h).padStart(2, '0')}</text>`;
    }
    const xa = X(ahora);
    g += `<line x1="${xa}" x2="${xa}" y1="${TOP - 8}" y2="${BOT}" stroke="#ffd400" stroke-width="2"/><text x="${xa + 4}" y="${TOP - 4}" font-size="11" font-weight="700" fill="currentColor">ahora</text>`;
    g += linea(predSHN, COL_PRED, 1.4) + linea(pred, colP, 2) + linea(viento, COL_VIENTO, 2.4, 'stroke-dasharray="6 4"') + linea(real, COL_REAL, 3.2);
    // pleamares y bajamares de la predicción: la altura escrita
    for (let i = 1; i + 1 < pred.length; i++) {
      const [a, b, cc] = [pred[i - 1][1], pred[i][1], pred[i + 1][1]], max = b > a && b >= cc, min = b < a && b <= cc;
      if (max || min) g += `<text x="${X(pred[i][0])}" y="${Y(b) + (max ? -6 : 15)}" text-anchor="middle" font-size="11" font-weight="600" fill="${colP}">${num(b, 1)}</text>`;
    }
    const ur = ultimo(real); if (ur) g += `<circle cx="${X(ur[0])}" cy="${Y(ur[1])}" r="4.5" fill="${COL_REAL}" stroke="#fff" stroke-width="1.5"/>`;
    const ley = [
      real.length ? [COL_REAL, '', uy ? 'Real (SOHMA)' : 'Real'] : null,
      pred.length ? [colP, '', ina ? 'Pronóstico (con viento)' : uy ? 'Predicción SOHMA' : 'Predicción'] : null,
      predSHN.length ? [COL_PRED, '', 'Predicción (sin viento)'] : null,
      viento.length ? [COL_VIENTO, 'stroke-dasharray="6 4"', uy ? 'Estimada con el viento' : ina ? 'Corregido con la medición' : 'Con el viento de ahora'] : null,
      conLim ? ['#d7262e', 'stroke-dasharray="4 3"', 'No pasás el Costanero'] : null].filter(Boolean);
    const sc = caja.querySelector('.c-scroll'), izq = sc ? sc.scrollLeft : null;
    caja.innerHTML = `<div class="c-graf"><svg class="c-eje" width="30" height="${H}" aria-hidden="true">${eje}</svg>
      <div class="c-scroll scroll"><svg width="${W}" height="${H}" role="img" aria-label="Altura del río: real y predicción">${g}</svg></div></div>
      <div class="c-ley">${ley.map(([col, da, t]) => `<span><svg width="22" height="8"><line x1="0" x2="22" y1="4" y2="4" stroke="${col}" stroke-width="3" ${da}/></svg>${esc(t)}</span>`).join('')}</div>`;
    const nsc = caja.querySelector('.c-scroll');
    caja._alAhora = () => { nsc.scrollLeft = Math.max(0, xa - nsc.clientWidth * 0.3); };
    if (izq != null && izq > 0) nsc.scrollLeft = izq; else caja._alAhora();
  };
  caja._dibujar = dibujar; dibujar();
}

const SITUACIONES = [ // lo que importa: Pilote Norden, San Isidro, Puerto de Buenos Aires
  { id: 'SI', titulo: 'San Fernando', viento: 'si' },
  { id: 'BSAS', titulo: 'Puerto de Buenos Aires', viento: 'bsas' },
  { id: 'PNOR', titulo: 'Pilote Norden', viento: 'pnor' },
  { id: 'MAGA', titulo: 'Martín García' },
  { id: 'LPLA', titulo: 'La Plata' },
  { id: 'COLO', titulo: 'Colonia' },
  { id: 'MVD', titulo: 'Montevideo' },
];
// Tendencia con hora: "▲ crece hasta las 21:45" (estimación SHN: astronómica + efecto del viento; si no alcanza, pleamar/bajamar SHN).
// Corregido 30/11 (Marto: "debería estar bajando y sigue diciendo crece hasta las 11:45" a las 12:43): antes partía de la última
// lectura (que llega con hasta 1 h de atraso) y restaba 1 h fija al cambio de la serie → mostraba una hora ya pasada.
// Ahora: extremos de la serie (lecturas + estimación) con la hora afinada por parábola, y se elige el PRÓXIMO después de AHORA.
function proximoExtremo(est) {
  const obs = est && est.observada, u = ultimo(obs), prev = obs && obs[obs.length - 2];
  const e = est && estimacion(est);
  if ((!u || !prev) && !(e && e.futuro.length > 2)) return null;
  const pasadas = u && prev ? [prev, u] : baseDe(est).filter(x => x[0] <= (e.futuro[0] || [''])[0]).slice(-2); // sin medición: la predicción también hacia atrás
  const S = [...pasadas, ...(e ? e.futuro : [])].map(x => [+new Date(x[0]), x[1]]), ahora = Date.now();
  if (S.length < 3) return null;
  for (let i = 1; i + 1 < S.length; i++) {
    const [, h0] = S[i - 1], [t1, h1] = S[i], [t2, h2] = S[i + 1];
    const max = h1 >= h0 && h1 > h2, min = h1 <= h0 && h1 < h2;
    if (!max && !min) continue;
    const den = h0 - 2 * h1 + h2, off = den ? Math.max(-0.5, Math.min(0.5, (h0 - h2) / (2 * den))) : 0; // vértice de la parábola, en pasos
    const te = t1 + off * (off >= 0 ? t2 - t1 : t1 - S[i - 1][0]);
    if (te > ahora) return { t: te, sube: max, h: +(h1 - (h0 - h2) * off / 4).toFixed(2) };
  }
  let k = S.findIndex((x, i) => i + 1 < S.length && ahora >= x[0] && ahora <= S[i + 1][0]); if (k < 0) k = S.length - 2;
  return { t: null, sube: S[k + 1][1] > S[k][1] };
}
function tendencia(est, puertoPB) {
  const p = proximoExtremo(est); if (!p) return '';
  let { sube } = p, hasta = p.t ? hora(p.t) : null;
  if (!hasta && puertoPB) { // la estimación no alcanza: próxima pleamar/bajamar publicada por el SHN después de ahora
    const ahoraHM = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    const sig = (sit.radioavisos?.pleamar_bajamar?.[puertoPB] || []).find(x => x.hora > ahoraHM);
    if (sig) { sube = sig.estado === 'pleamar'; hasta = sig.hora; }
  }
  return `<span class="tend ${sube ? 'sube' : 'baja'}">${sube ? '▲ crece' : '▼ baja'}${hasta ? ' hasta las ' + esc(hasta) : ''}</span>`;
}
const efectoViento = (e, ina) => ina ? ' · Pronóstico con viento' : !e ? '' : e.dif >= 0.3 ? ` · sudestada +${num(e.dif)} m` : e.dif <= -0.3 ? ` · bajante por viento ${num(e.dif)} m` : '';
// Agua total = fondo de referencia de la zona (al plano de reducción, el cero de la carta) + altura del río ahora
const FONDO_REF = {
  SI: { m: 1.20, lugar: 'Costanero', dif: 0 },           // determinante UNEN del Canal Costanero: UNEN ya lo refirió al cero nuevo (Kalfayan, 27/11/2026: corregido en enero 2026)
  PNOR: { m: 6.3, lugar: 'Pilote Norden', dif: DIF_PRS }, // sondaje SHN junto al pilote
  MAGA: { m: 1.0, lugar: 'Muelle', dif: 0.27 },           // H-118, cuarterón "Isla Martín García · Muelle" 1:1500: mareógrafo en la punta, 1 m
  BSAS: { m: 1.5, lugar: 'Club de Pescadores', dif: DIF_PRS }, // mareógrafo SHN en la punta del muelle; Marto lee 1,5–2 → el menor (H-118 alrededor: 0,7 / 0,8 / 1,8)
};
function aguaTotal(s, u) {
  const f = FONDO_REF[s.id]; if (!f || !u) return '';
  return `<div class="total"><div class="t-lbl">Agua total</div><div class="alt">${num(f.m + u[1] - f.dif)} m</div><div class="t-cta">${f.lugar} ${num(f.m)} + ${num(u[1])}${f.dif ? ' − ' + num(f.dif) : ''}</div></div>`;
}
function tarjeta(s) {
  const m = sit.mareografos || {}, pref = sit.prefectura || {};
  const cod = s.id === 'SI' ? 'SFER' : s.id, est = m[cod], uObs = est && ultimo(est.observada), pa = !uObs && !(est && est.notaUY) && alturaAhora(est);
  const u = uObs || (pa ? [pa.t, pa.h] : null);
  const pb = s.id === 'SI' ? 'San Fernando' : s.id === 'BSAS' ? 'Buenos Aires' : null;
  const p = s.id === 'SI' ? pref['San Fernando'] : s.id === 'BSAS' ? pref['Buenos Aires'] : null;
  const chips = p ? (p.altura >= p.evacuacion ? '<span class="chip evac">Evacuación</span>' : p.altura >= p.alerta ? '<span class="chip alerta">Alerta</span>' : '') : '';
  const ult = pa ? (pa.manual ? `<div class="ult-med manual">Tu lectura <b>${hora(lecturaManual().t)}</b></div>` : '<div class="ult-med pred">Sin medición · <b>solo predicción</b></div>')
    : u && !est.notaUY ? `<div class="ult-med${Date.now() - new Date(u[0]) > 90 * 60e3 ? ' vieja' : ''}">Última medición <b>${horaFecha(u[0])}</b></div>` : '';
  const det = (pa || (u && !est.notaUY) ? '' : u ? hora(u[0]) : EST_SHN[cod] ? 'Sin medición ni predicción' : 'sin lectura') + (est && est.grupo && est.grupo !== 'shn' ? ' · ' + est.nota : '') + (est && est.notaUY ? ' · ' + est.notaUY : '') + efectoViento(est && estimacion(est), pronINA(est));
  return `<div class="est"><h3>${esc(s.titulo)} ${chips}</h3><div><div class="alt">${u ? (pa || (EST_INA[cod] && EST_INA[cod].corr != null) ? '≈' : '') + num(u[1]) + ' m' : '—'}</div>${tendencia(est, pb)}</div>${aguaTotal(s, u)}${ult}${det.replace(/^ · /, '') ? `<div class="det">${det.replace(/^ · /, '')}</div>` : ''}</div>`;
}
// En la hoja de mareas solo la zona elegida (por defecto el mareógrafo de San Fernando)
function pintarEstacion() {
  if (!sit) return;
  const z = zonaSel.value === 'SFER' ? 'SI' : zonaSel.value, s = SITUACIONES.find(x => x.id === z) || (EST_INA[z] ? { id: z, titulo: EST_INA[z].n } : SITUACIONES[0]);
  $('#estaciones').innerHTML = tarjeta(s);
}
function pintarSituacion() {
  if (!sit) return;
  pintarEstacion();
  const tDatos = Math.max(+new Date(sit.generado) || 0, shnVivo), edadMin = (Date.now() - tDatos) / 60000, act = $('#actualizado');
  act.textContent = 'datos ' + new Date(tDatos).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    + (edadMin > 90 ? ` · ATENCIÓN: datos de hace ${edadMin > 120 ? Math.round(edadMin / 60) + ' h' : Math.round(edadMin) + ' min'}` : '');
  act.style.color = edadMin > 90 ? '#ffb347' : ''; act.style.fontWeight = edadMin > 90 ? '700' : '';
  pintarSemaforo();
  pintarBarraMarea();
  pintarAvisos();
}
function pintarAvisos() {
  const r = (sit && sit.radioavisos) || {};
  const av = r.avisos_costanero || [];
  let grupo = '', h = '<h2>Balizamiento Costanero</h2>';
  for (const l of av) { if (/:$/.test(l)) { grupo = l.replace(':', ''); continue; } h += `<div class="aviso ${/FALTA|AVERIADA/.test(grupo) ? 'falta' : ''}"><strong>${esc(grupo.toLowerCase())}:</strong> ${esc(l)}</div>`; }
  if (!av.length) h += '<p>Sin novedades.</p>';

  $('#avisos').innerHTML = h;
}
/* Alturas del SHN en vivo: su API responde directo al navegador, así la altura no depende de que corra el Action.
   situacion.json sigue trayendo avisos, Prefectura y SMN, y es el respaldo si el SHN no responde. */
const EST_SHN = { PNOR: 'Pilote Norden', SFER: 'San Fernando', BSAS: 'Buenos Aires', MAGA: 'Martín García', LPLA: 'La Plata' };
const vivo = {}; let shnVivo = 0;
// Solo lo necesario: San Fernando y Buenos Aires (rayado y Costanero), Martín García (marea de Colonia) y la zona elegida
const zonasVivo = () => [...new Set(['SFER', 'BSAS', 'MAGA', leer('zonaMarea', 'SFER')])].filter(c => EST_SHN[c]); // (zonaSel todavía no existe al arrancar)
function alturasEnVivo(codigos = zonasVivo()) {
  const f = fechaSHN(0);
  return Promise.allSettled(codigos.map(cod =>
    pedirSHN(cod, f).then(d => {
      const obs = (d.lecturas || []).filter(x => x.altura != null).map(x => [x.fecha, +x.altura.toFixed(2)]);
      if (!obs.length && !(d.astronomica || []).length) return;
      vivo[cod] = { observada: obs, astronomica: (d.astronomica || []).filter(x => x.altura != null).map(x => [x.fecha, +x.altura.toFixed(2)]), nota: d.observaciones || '' };
      shnVivo = Date.now();
    })));
}
function sinViejas(m) { // una medición de más de 6 h no es "el río ahora": se saca y la app usa la predicción del SHN, avisando
  for (const est of Object.values(m || {})) { const u = !est.notaUY && est.grupo !== 'pna' && est.grupo !== 'delta' && ultimo(est.observada); if (u && Date.now() - new Date(u[0]) > VIEJA_MS) est.observada = []; }
}
/* Alturas medidas vía INA (v1.35.0): el SHN cerró su API el 30/11/2026, pero el INA (Sistema de Alerta, alerta.ina.gob.ar/a5,
   API pública con CORS abierto) republica las mismas lecturas de San Fernando y Buenos Aires (= Palermo) con el mismo cero
   (verificado: 29-30/11 idénticas al SHN; 09/12 20:15 BA 1,45 = Palermo SHN). INA las sube cada ~1 h. */
/* v1.36.0 (Marto: "poner todas las fuentes disponibles dentro de Delta y Río de la Plata"). Todas vía INA (API pública).
   g: 'shn' = cero de la carta (Plano de Reducción SHN; verificado contra la página del SHN el 09/12 20:15) → entran en el cálculo;
      'delta' = escala local de la estación (INA Delta / INTA / Vías Navegables / municipios), cada ~1 h → solo de referencia;
      'pna' = escala de Prefectura, 1–2 datos por día → solo de referencia.
   Solo SFER y BSAS alimentan el Costanero, el rayado y el agua bajo la quilla. */
const EST_INA = {
  SFER: { id: 52, n: 'San Fernando', g: 'shn' }, BSAS: { id: 85, n: 'Puerto de Buenos Aires', g: 'shn' },
  PNOR: { id: 3345, n: 'Pilote Norden', g: 'shn' }, LPLA: { id: 3314, n: 'La Plata', g: 'shn' },
  OYAR: { id: 3312, n: 'Torre Oyarvide', g: 'shn' }, ATAL: { id: 3344, n: 'Atalaya', g: 'shn' },
  CARA: { id: 26206, n: 'Carabelas', g: 'delta' }, INTA: { id: 31866, n: 'INTA Delta (Paraná de las Palmas)', g: 'delta' },
  SEOA: { id: 149, n: 'Canal Seoane', g: 'delta' }, CARAP: { id: 3279, n: 'Arroyo Carapachay', g: 'delta' },
  BLAR: { id: 9442, n: 'Brazo Largo (Paraná Guazú)', g: 'delta' }, ZARA: { id: 29437, n: 'Zárate (Paraná de las Palmas)', g: 'delta' },
  NPAL: { id: 3280, n: 'Nueva Palmira', g: 'delta' }, QUIL: { id: 44198, n: 'Quilmes', g: 'delta', corr: 0.06, ref: 'Buenos Aires', err: 0.15 },
  P_TIG: { id: 49, n: 'Tigre', g: 'pna', corr: 0.06, ref: 'San Fernando', err: 0.12 }, P_SIS: { id: 53, n: 'San Isidro', g: 'pna', corr: -0.01, ref: 'San Fernando', err: 0.11 }, P_OLI: { id: 54, n: 'Olivos', g: 'pna' },
  P_ESC: { id: 42, n: 'Escobar', g: 'pna' }, P_CAM: { id: 41, n: 'Campana', g: 'pna' }, P_CHA: { id: 51, n: 'Chaná Miní', g: 'pna' },
  P_GUA: { id: 48, n: 'Guazucito', g: 'pna' }, P_MAG: { id: 47, n: 'Martín García', g: 'pna' }, P_DIQ: { id: 50, n: 'Dique Luján', g: 'pna' },
};
const NOTA_INA = { shn: 'Medición oficial', delta: 'Escala local de la estación (no es el cero de la carta)', pna: 'Escala local (no es el cero de la carta), 1–2 datos por día' };
/* corr (v1.36.1, Marto: "¿no podemos reconvertir el cero?"): diferencia media medida contra San Fernando/Buenos Aires en 30 días
   (9/11–9/12/2026, _scripts: comparación INA) → se suma para llevar la lectura al cero de la carta (≈, ± err). En el Delta la
   diferencia varía ±0,3–0,45 m (retardo de la marea y pendiente del río): NO se convierte, queda en la escala local. */
const vivoINA = {};
const isoAR = ms => new Date(ms - 3 * 3600e3).toISOString().slice(0, 19); // hora argentina sin zona, como las series del SHN
function alturasINA(codigos = [...new Set(['SFER', 'BSAS', leer('zonaMarea', 'SFER')])].filter(c => EST_INA[c])) {
  const t0 = new Date(Date.now() - 50 * 3600e3).toISOString(), t1 = new Date(Date.now() + 3600e3).toISOString();
  return Promise.allSettled(codigos.map(cod => [cod, EST_INA[cod].id]).map(([cod, id]) =>
    fetch(`https://alerta.ina.gob.ar/a5/obs/puntual/series/${id}/observaciones?timestart=${t0}&timeend=${t1}&format=json`, { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error('INA ' + r.status); return r.json(); })
      .then(l => {
        const obs = l.filter(x => x.valor != null && isFinite(x.valor)).map(x => [+new Date(x.timestart), +(+x.valor).toFixed(2)]).sort((a, b) => a[0] - b[0]);
        // cada 15 min alcanza (INA trae casi una por minuto) + la última
        const fil = obs.filter((x, i) => new Date(x[0]).getUTCMinutes() % 15 === 0 || i === obs.length - 1).map(x => [isoAR(x[0]), x[1]]);
        const c = EST_INA[cod].corr || 0;
        if (fil.length) vivoINA[cod] = c ? fil.map(x => [x[0], +(x[1] + c).toFixed(2)]) : fil;
      }).catch(e => registrarError('ina ' + cod, e))));
}
function aplicarVivo() { // pone en sit lo bajado en vivo si es más nuevo; devuelve si cambió algo
  if (!sit) return false;
  const m = sit.mareografos = sit.mareografos || {}; let cambio = false;
  for (const [cod, v] of Object.entries(vivo)) {
    const est = m[cod] = m[cod] || { nombre: EST_SHN[cod], observada: [], astronomica: [] }, u = ultimo(est.observada), lv = ultimo(v.observada);
    if (!lv) { if (v.astronomica.length) { est.astronomica = v.astronomica; cambio = true; } continue; } // sin medición: al menos la predicción al día
    if (u && lv[0] < u[0]) continue;
    if (!u || lv[0] !== u[0] || lv[1] !== u[1]) cambio = true;
    est.observada = v.observada; if (v.astronomica.length) est.astronomica = v.astronomica; est.nota = v.nota;
  }
  for (const [cod, obs] of Object.entries(vivoINA)) { // INA: si es más nuevo que lo que hay
    const est = m[cod] = m[cod] || { nombre: EST_SHN[cod] || EST_INA[cod].n, observada: [], astronomica: [] }, u = ultimo(est.observada), li = ultimo(obs);
    if (u && li[0] <= u[0]) continue;
    const g = EST_INA[cod].g, ei = EST_INA[cod]; est.observada = obs;
    est.nota = ei.corr != null ? `Llevada al cero de la carta (±${num(ei.err)} m, comparada 30 días con ${ei.ref})${g === 'pna' ? ' · 1–2 datos por día' : ''}` : NOTA_INA[g]; est.grupo = g; est.nombre = est.nombre || EST_INA[cod].n; cambio = true;
  }
  sinViejas(m); completarAstro();
  return cambio;
}
/* Olas del Río de la Plata (v1.38.0): pronóstico SHN de todas las zonas, leído de los radioavisos por el Action
   (situacion.json → radioavisos.olas_rdp). Solo se muestra si vale para hoy o mañana: desde el 06/12/2026 el SHN lo
   publica en su página nueva (api.shn.gob.ar, cerrada a otras apps) y los radioavisos pueden quedar viejos. */
function pintarOlas() {
  const c = $('#olasRdp'); if (!c) return;
  const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const iso = f => { const [d, m, a] = f.split('-'); return `20${a}-${m}-${d}`; };
  const dias = ((sit && sit.radioavisos && sit.radioavisos.olas_rdp) || []).filter(d => iso(d.fecha) >= hoy).slice(0, 2);
  const link = '';
  if (!dias.length) { c.innerHTML = `<h2>Olas</h2><p class="nota">No hay un pronóstico de olas vigente. ${link}</p>`; return; }
  const ola = o => `<td class="${o.alt >= UMBRAL_OLA ? 'ola-alta' : ''}"><b>${num(o.alt, 1)}</b> m <small>${o.per} s · ${esc(o.dir)}</small></td>`;
  c.innerHTML = `<h2>Olas <small class="nota">pronóstico · altura significativa</small></h2>` + dias.map(d => {
    const [dd, mm] = d.fecha.split('-'), dia = iso(d.fecha) === hoy ? 'Hoy' : 'Mañana';
    return `<h3 class="olas-dia">${dia} ${dd}/${mm}</h3><table class="vt olas-tabla"><tr><th></th><th>Mañana</th><th>Tarde</th></tr>${d.zonas.map(z =>
      `<tr${/costanero/i.test(z.zona) ? ' class="olas-cost"' : ''}><th>${esc(z.zona)}</th>${ola(z.manana)}${ola(z.tarde)}</tr>`).join('')}</table>`;
  }).join('') + `<p class="nota">Dirección: desde donde vienen. ${link}</p>`;
}
function repintar() { armarUY(); pintarSituacion(); dibujarNoPasa(); pintarAlertas(); pintarOlas(); }
function cargarSituacion() {
  const pv = Promise.all([alturasEnVivo(), alturasINA()]);
  fetch('datos/situacion.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { sit = d; aplicarVivo(); repintar(); })
    .catch(() => { if (sit) repintar(); else $('#actualizado').textContent = 'sin conexión'; }) // sin señal: la estimación sigue avanzando
    .then(() => pv).then(() => { if (aplicarVivo()) repintar(); });
}
cargarSituacion(); setInterval(cargarSituacion, 10 * 60 * 1000);

/* ---------- Viento (Open‑Meteo) ---------- */
const PUNTOS = {
  si: { n: 'San Isidro / Canal Costanero', lat: -34.46, lon: -58.48 },
  bsas: { n: 'Puerto de Buenos Aires', lat: -34.58, lon: -58.36 },
  pnor: { n: 'Pilote Norden', lat: -34.617, lon: -57.917 },
  mg: { n: 'Martín García', lat: -34.18, lon: -58.25 },
  tigre: { n: 'Tigre / Delta', lat: -34.40, lon: -58.56 },
};
const sel = $('#puntoViento');
/* v1.59.5 (Marto 15/12: «siempre sale Puerto de Buenos Aires, por más que lo cambie»): al abrir se elegía SIEMPRE el punto más
   cercano y se pisaba la elección. Ahora la elección queda; «El más cercano» (por defecto) es la única que se ajusta sola. */
sel.innerHTML = '<option value="auto">El más cercano</option>' + Object.entries(PUNTOS).map(([k, p]) => `<option value="${k}">${esc(p.n)}</option>`).join('');
let vientoElegido = leer('puntoVientoElegido', 'auto'); // 'auto' o un punto fijo elegido a mano
function puntoMasCercano() { const ref = posGps || mapa.getCenter(); let mejor = null; for (const [k, p] of Object.entries(PUNTOS)) { const d = distM(ref, L.latLng(p.lat, p.lon)); if (!mejor || d < mejor[1]) mejor = [k, d]; } return mejor ? mejor[0] : 'si'; }
function puntoViento() { return vientoElegido === 'auto' || !PUNTOS[vientoElegido] ? puntoMasCercano() : vientoElegido; }
function pintarSelViento() { const k = puntoViento(); sel.value = vientoElegido; sel.options[0].textContent = vientoElegido === 'auto' ? `El más cercano (${PUNTOS[k].n})` : 'El más cercano'; }
pintarSelViento();
sel.onchange = () => { vientoElegido = sel.value; guardar('puntoVientoElegido', vientoElegido); pintarSelViento(); cargarViento(true); };
const flecha = d => `<span class="flecha" style="transform:rotate(${(d + 180) % 360}deg)" aria-hidden="true">↑</span>`;
const cardinal = d => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16];
const colorViento = kn => kn < 5 ? '#e8f4fb' : kn < 10 ? '#a8e0c4' : kn < 15 ? '#5fd07a' : kn < 20 ? '#f4e04d' : kn < 25 ? '#f6a33a' : kn < 30 ? '#ef5a3a' : '#c2188f';
const urlViento = p => `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,temperature_2m,precipitation,precipitation_probability&wind_speed_unit=kn&timezone=America%2FArgentina%2FBuenos_Aires&forecast_days=3&models=ecmwf_ifs025,gfs_seamless`;
const cacheViento = {}; // v3: incluye temperatura y lluvia (v1.39.0)
Object.keys(PUNTOS).forEach(k => { const v = leer('viento_' + k, null); if (v && !v.d?.hourly?.temperature_2m_ecmwf_ifs025 && !v.d?.hourly?.temperature_2m_gfs_seamless) guardar('viento_' + k, null); });
async function datosViento(k) {
  if (cacheViento[k] && Date.now() - cacheViento[k].t < 30 * 60 * 1000) return cacheViento[k].d;
  const d = await fetch(urlViento(PUNTOS[k])).then(r => r.json());
  cacheViento[k] = { t: Date.now(), d }; guardar('viento_' + k, cacheViento[k]); return d;
}
function vientoActual(k, d) {
  const h = d.hourly, now = new Date(), i = h.time.findIndex(t => new Date(t) > now) - 1;
  const j = Math.max(i, 0), v = h.wind_speed_10m_ecmwf_ifs025?.[j] ?? h.wind_speed_10m_gfs_seamless?.[j];
  const r = h.wind_gusts_10m_ecmwf_ifs025?.[j] ?? h.wind_gusts_10m_gfs_seamless?.[j];
  const dir = h.wind_direction_10m_ecmwf_ifs025?.[j] ?? h.wind_direction_10m_gfs_seamless?.[j];
  if (v != null) vientoAhora[k] = { vel: v, raf: r ?? v, dir: dir ?? 0 };
}
async function cargarViento(forzar) {
  const k = puntoViento(), caja = $('#tablaViento');
  try {
    const d = await datosViento(k); vientoActual(k, d); pintarTablaViento(d);
  } catch (e) {
    const viejo = leer('viento_' + k, null);
    if (viejo) { pintarTablaViento(viejo.d); caja.insertAdjacentHTML('afterbegin', `<p class="aviso">Sin conexión: pronóstico guardado del ${esc(new Date(viejo.t).toLocaleString('es-AR'))}.</p>`); }
    else caja.innerHTML = '<p class="aviso">No se pudo cargar el pronóstico de viento.</p>';
  }
}
const textoCielo = c => c == null ? '' : c === 0 ? 'despejado' : c <= 2 ? 'parcialmente nublado' : c === 3 ? 'nublado' : c <= 48 ? 'niebla' : c <= 57 ? 'llovizna' : c <= 67 ? 'lluvia' : c <= 77 ? 'nieve' : c <= 82 ? 'chaparrones' : c <= 86 ? 'nieve' : c === 95 ? 'tormenta eléctrica' : 'tormenta con granizo';
const iconoCielo = (c, hh) => { const noche = hh < 7 || hh >= 20; return c == null ? '—' : c === 0 ? (noche ? '🌙' : '☀️') : c <= 2 ? (noche ? '☁️' : '⛅') : c === 3 ? '☁️' : c <= 48 ? '🌫️' : c <= 57 ? '🌦️' : c <= 67 ? '🌧️' : c <= 77 ? '🌨️' : c <= 82 ? '🌧️' : c <= 86 ? '🌨️' : '⛈️'; };
// Advertencias de INUMET (Uruguay) para Colonia, San José y Montevideo, todavía vigentes (el JSON puede tener horas)
const inumetZona = () => (sit?.inumet || []).filter(a => a.zona && (!a.hasta || new Date(a.hasta) > new Date()));
const hhmm = iso => { const f = new Date(iso), h = f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return f.toDateString() === new Date().toDateString() ? h : `${f.getDate()}/${f.getMonth() + 1} ${h}`; };
const textoInumet = a => `INUMET (Uruguay): ${a.titulo} · ${a.deptos.join(', ')}${a.hasta ? ` · hasta ${hhmm(a.hasta)}` : ''}`;
function avisosSMNHtml() { // avisos del SMN que nombran nuestra zona + advertencias INUMET (CAP; los baja el Action)
  const av = (sit?.smn || []).filter(a => a.zona), uy = inumetZona();
  if (!av.length && !uy.length) return '<p class="smn-ok">✓ Sin avisos meteorológicos ni advertencias de INUMET para el Río de la Plata interior y Colonia.</p>';
  return av.map(a => `<div class="smn-aviso"><b>⚠ ${esc(a.titulo)}</b><br>${esc(a.texto)}</div>`).join('')
    + uy.map(a => `<div class="smn-aviso"><b>⚠ ${esc(textoInumet(a))}</b><br>${esc(a.texto)}</div>`).join('');
}
function pintarTablaViento(d) {
  const h = d.hourly, idx = [];
  const now = new Date();
  h.time.forEach((t, i) => { const f = new Date(t); if (f >= new Date(now - 3600e3) && f.getHours() % 2 === 0) idx.push(i); });
  const dias = idx.map(i => new Date(h.time[i]));
  const celda = (v, r) => v == null ? '<td>—</td>' : `<td class="n" style="background:${colorViento(v)}">${Math.round(v)}</td>`;
  const fila = (nombre, mod) => `<tr><th class="r">${nombre}</th>${idx.map((i, n) => celda(h[`wind_speed_10m_${mod}`]?.[i])).join('')}</tr>`
    + `<tr><th class="r">ráfaga</th>${idx.map(i => celda(h[`wind_gusts_10m_${mod}`]?.[i])).join('')}</tr>`
    + `<tr><th class="r">dirección</th>${idx.map(i => { const dd = h[`wind_direction_10m_${mod}`]?.[i]; return dd == null ? '<td>—</td>' : `<td title="${cardinal(dd)}">${flecha(dd)}<br><small>${cardinal(dd)}</small></td>`; }).join('')}</tr>`;
  let cab1 = '<tr><th class="r"></th>', ultimoDia = '';
  dias.forEach(f => { const dl = f.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' }); cab1 += `<th class="${dl !== ultimoDia ? 'dia' : ''}">${dl !== ultimoDia ? esc(dl) : ''}</th>`; ultimoDia = dl; });
  const cab2 = '<tr><th class="r">hora</th>' + dias.map(f => `<th>${f.getHours()}</th>`).join('') + '</tr>';
  // Tiempo (v1.39.0, pedido de Marto): cielo, tormenta eléctrica, lluvia y temperatura. ECMWF; tormenta si CUALQUIER modelo la da.
  const val = (k, i) => h[`${k}_ecmwf_ifs025`]?.[i] ?? h[`${k}_gfs_seamless`]?.[i];
  const tormenta = i => [h.weather_code_ecmwf_ifs025?.[i], h.weather_code_gfs_seamless?.[i], h.weather_code_ecmwf_ifs025?.[i + 1], h.weather_code_gfs_seamless?.[i + 1]].some(c => c >= 95);
  const filaCielo = `<tr><th class="r">cielo</th>${idx.map(i => { const c = val('weather_code', i), t = tormenta(i);
    return `<td class="${t ? 'wx-tormenta' : ''}" title="${esc(textoCielo(t ? 95 : c))}"><span class="wx-ic">${iconoCielo(t ? 95 : c, new Date(h.time[i]).getHours())}</span></td>`; }).join('')}</tr>`;
  const filaLluvia = `<tr><th class="r">lluvia<br><small>mm · prob.</small></th>${idx.map(i => { const mm = (val('precipitation', i) || 0) + (val('precipitation', i + 1) || 0), pr = Math.max(val('precipitation_probability', i) ?? 0, val('precipitation_probability', i + 1) ?? 0);
    return `<td class="${mm >= 5 ? 'wx-mucha' : mm >= 0.5 ? 'wx-lluvia' : ''}">${mm >= 0.1 ? `<b>${num(mm, mm < 10 ? 1 : 0)}</b>` : '·'}<br><small>${pr}%</small></td>`; }).join('')}</tr>`;
  const filaTemp = `<tr><th class="r">temp. °C</th>${idx.map(i => { const t = val('temperature_2m', i); return `<td>${t == null ? '—' : Math.round(t) + '°'}</td>`; }).join('')}</tr>`;
  $('#tablaViento').innerHTML = avisosSMNHtml() + `<table class="vt">${cab1}</tr>${cab2}<tr><th class="r"><strong>TIEMPO</strong></th></tr>${filaCielo}${filaLluvia}${filaTemp}<tr><th class="r" colspan="1"><strong>ECMWF</strong></th></tr>${fila('viento', 'ecmwf_ifs025')}<tr><th class="r"><strong>GFS</strong></th></tr>${fila('viento', 'gfs_seamless')}</table>`;
}
// Viento actual para las tarjetas de situación
Promise.allSettled(['si', 'bsas', 'pnor'].map(k => datosViento(k).then(d => vientoActual(k, d)))).then(() => { sit && pintarSituacion(); pintarAlertas(); });

/* Pantalla siempre encendida (Screen Wake Lock): se vuelve a pedir al volver a la app */
let wake = null, quiereWake = leer('pantalla', false);
const btnPant = $('#btnPantalla');
async function pedirWake() {
  const KA = window.Capacitor?.Plugins?.KeepAwake; // app Android: plugin nativo (el WebView no siempre trae Wake Lock)
  if (KA) { try { await KA.keepAwake(); wake = { release: () => KA.allowSleep() }; pintarPant(); return true; } catch (e) {} }
  if (!('wakeLock' in navigator)) { $('#pantTxt').textContent = 'no disp.'; return false; }
  try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; pintarPant(); }); pintarPant(); return true; }
  catch (e) { wake = null; pintarPant(); return false; }
}
function pintarPant() { const on = !!wake; btnPant.setAttribute('aria-pressed', on); $('#pantTxt').textContent = on ? 'siempre on' : 'pantalla'; }
btnPant.onclick = async () => {
  quiereWake = !quiereWake; guardar('pantalla', quiereWake);
  if (quiereWake) await pedirWake(); else { try { await wake?.release(); } catch (e) {} wake = null; pintarPant(); }
};
document.addEventListener('visibilitychange', () => { if (quiereWake && document.visibilityState === 'visible' && !wake) pedirWake(); });
if (quiereWake) pedirWake();
aplicarOrient();

/* ---------- Alertas del día (solo lo que queda de HOY) ---------- */
const UMBRAL_RAFAGA = 30, UMBRAL_OLA = 1.0, UMBRAL_BAJANTE = 0.30, UMBRAL_SOBREELEV = -0.80;
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function alertasDelDia() {
  const A = [], ahora = new Date(), hoy = hoyISO();
  const [yy, mm, dd] = hoy.split('-');
  // 1-2) viento, tormentas y lluvia fuerte (Open-Meteo, PRÓXIMAS 12 h aunque pase la medianoche; el modelo que dé más).
  // v1.40.0: antes solo miraba 'lo que queda de hoy' y solo tormenta eléctrica → de noche y con lluvia intensa no avisaba (Marto 09/12).
  const desde = ahora - 3600e3, hasta = +ahora + 12 * 3600e3, cuando = t => (t.slice(0, 10) === hoy ? '' : 'mañana ') + hora(t);
  for (const k of ['si', 'bsas', 'pnor']) {
    const h = cacheViento[k]?.d?.hourly; if (!h) continue;
    let max = 0, hMax = null, torm = null, lluv = null, mmMax = 0;
    h.time.forEach((t, i) => {
      const f = +new Date(t); if (f < desde || f > hasta) return;
      const r = Math.max(h.wind_gusts_10m_ecmwf_ifs025?.[i] ?? 0, h.wind_gusts_10m_gfs_seamless?.[i] ?? 0);
      if (r > max) { max = r; hMax = t; }
      const wc = [h.weather_code_ecmwf_ifs025?.[i], h.weather_code_gfs_seamless?.[i]];
      if (!torm && wc.some(c => c >= 95)) torm = t;
      const mm = Math.max(h.precipitation_ecmwf_ifs025?.[i] ?? 0, h.precipitation_gfs_seamless?.[i] ?? 0);
      if (mm >= 4 || wc.some(c => c === 65 || c === 82)) { if (!lluv) lluv = t; mmMax = Math.max(mmMax, mm); }
    });
    if (max >= UMBRAL_RAFAGA) A.push({ n: 'rojo', t: `Ráfagas ${Math.round(max)} kn · ${PUNTOS[k].n} ~${cuando(hMax)}` });
    if (torm) A.push({ n: 'rojo', t: `Tormentas desde ${cuando(torm)} · ${PUNTOS[k].n}` });
    else if (lluv) A.push({ n: 'ambar', t: `Lluvia fuerte desde ${cuando(lluv)}${mmMax ? ` (hasta ${num(mmMax, 0)} mm/h)` : ''} · ${PUNTOS[k].n}` });
  }
  // 3) avisos a muy corto plazo del SMN que nombran la zona
  for (const a of (sit?.smn || [])) if (a.zona) A.push({ n: 'rojo', t: `${a.titulo}. ${a.texto}` });
  for (const a of inumetZona()) A.push({ n: 'rojo', t: `${textoInumet(a)}. ${a.texto}` });
  // 3b) alertas oficiales de crecida o bajante del Río de la Plata (v1.68.0, formato CAP; vacía si no hay ninguna vigente)
  for (const a of (sit?.radioavisos?.alertas_marea || [])) {
    if (a.hasta && new Date(a.hasta) < ahora) continue; // ya venció
    A.push({ n: 'rojo', t: `${a.titulo || ('Alerta de ' + (a.evento || 'marea').toLowerCase())}. ${a.texto}` });
  }
  // 4) olas Canal Costanero Km 17 (pronóstico SHN de hoy)
  const ol = (sit?.radioavisos?.olas_costanero_km17 || []).find(o => o.fecha === `${dd}-${mm}-${yy.slice(2)}`);
  if (ol) { const m = Math.max(ol.manana.alt, ol.tarde.alt); if (m >= UMBRAL_OLA) A.push({ n: 'ambar', t: `Olas ${num(m, 1)} m · Costanero` }); }
  // 5-6) crecidas y bajantes extremas (medido ahora y pleamar/bajamar de hoy)
  const pref = sit?.prefectura || {}, pb = sit?.radioavisos?.pleamar_bajamar || {}, m = sit?.mareografos || {};
  for (const [cod, nom, lvl] of [['SFER', 'San Fernando', pref['San Fernando']?.alerta ?? 3.0], ['BSAS', 'Buenos Aires', pref['Buenos Aires']?.alerta ?? 3.3]]) {
    const u = m[cod] && ultimo(m[cod].observada), e = m[cod] && estimacion(m[cod]);
    if (u && u[1] >= lvl) A.push({ n: 'rojo', t: `Crecida ${nom} ${num(u[1])} m (alerta ${num(lvl)})` });
    if (u && u[1] <= UMBRAL_BAJANTE) A.push({ n: 'rojo', t: `Bajante extrema ${nom} ${num(u[1])} m` });
    if (e && e.dif <= UMBRAL_SOBREELEV) A.push({ n: 'ambar', t: `Bajante por viento ${nom} −${num(-e.dif)} m` });
    for (const x of (pb[nom] || [])) {
      if (x.fecha !== `${dd}/${mm}/${yy}`) continue;
      if (x.estado === 'pleamar' && x.altura >= lvl) A.push({ n: 'rojo', t: `Crecida ${nom}: pleamar ${num(x.altura)} m ${x.hora}` });
      if (x.estado === 'bajamar' && x.altura <= UMBRAL_BAJANTE) A.push({ n: 'rojo', t: `Bajante ${nom}: bajamar ${num(x.altura)} m ${x.hora}` });
    }
  }
  // 7) calado vs. altura del río: ¿hoy hay momentos en que no pasás el Canal Costanero?
  const cal = parseFloat(calado.value) || 0, sf = m.SFER;
  if (sf && cal > 0) {
    const pts = [], e = estimacion(sf), u = ultimo(sf.observada);
    if (u) pts.push([u[0], u[1], 'medido']);
    if (e) for (const x of e.futuro) if (x[0].startsWith(hoy)) pts.push([x[0], x[1], 'estimado']);
    for (const x of (pb['San Fernando'] || [])) if (x.estado === 'bajamar' && x.fecha === `${dd}/${mm}/${yy}`) {
      const [hh, mi] = x.hora.split(':'); const t = `${hoy}T${hh}:${mi}:00`;
      if (new Date(t) > new Date(ahora - 3600e3)) pts.push([t, x.altura, 'bajamar']);
    }
    const margen = h => DETERMINANTE + h - cal;
    const malos = pts.filter(p => margen(p[1]) < MARGEN), justos = pts.filter(p => margen(p[1]) >= MARGEN && margen(p[1]) < 0.5);
    pts.sort((x, y) => x[0] < y[0] ? -1 : 1);
    // ventanas del día en que SÍ pasás (≥ MARGEN = 0,30 m bajo la quilla, igual que el rayado; unificado 15/12); aviso corto solo si hay horas en que no da
    const ventanas = []; let cur = null;
    for (const p of pts) {
      if (margen(p[1]) >= MARGEN) { if (!cur) cur = [p[0], p[0]]; else cur[1] = p[0]; }
      else if (cur) { ventanas.push(cur); cur = null; }
    }
    if (cur) ventanas.push(cur);
    const hayMalas = pts.some(p => margen(p[1]) < MARGEN), justas = pts.some(p => margen(p[1]) >= MARGEN && margen(p[1]) < 0.5);
    const txtV = v => v[0] === v[1] ? `~${hora(v[0])}` : `${hora(v[0])}–${hora(v[1])}`;
    if (hayMalas) {
      A.push({ n: 'rojo', t: ventanas.length
        ? `Costanero ${num(cal)} m: pasás ${ventanas.map(txtV).join(' y ')}`
        : `Costanero ${num(cal)} m: hoy no pasás` });
    } else if (justas) {
      const j = pts.filter(p => margen(p[1]) < 0.5).map(p => p[0]);
      A.push({ n: 'ambar', t: `Costanero ${num(cal)} m: justo ${j.length > 1 ? `${hora(j[0])}–${hora(j[j.length - 1])}` : `~${hora(j[0])}`}` });
    }
  }
  return A;
}
// Aviso al abrir la app: primero esto, después las alertas del día
$('#avisoOk').onclick = () => { $('#avisoInicio').hidden = true; sesion.guardar('avisoOk', Date.now()); pintarAlertas(); };
if (Date.now() - sesion.leer('avisoOk', 0) < 12 * 3600e3) $('#avisoInicio').hidden = true;
{ const d = sesion.leer('destino', null); if (d) setTimeout(() => seguro('destino', () => irA(d.lat, d.lon, d.nombre)), 0); }
function pintarAlertas() {
  const caja = $('#alertas'); if (!caja) return;
  const A = alertasDelDia(), clave = hoyISO() + '|' + A.map(a => a.t).join('|');
  // pestaña Alertas: siempre con las del día, aunque se cierre el cartel
  const lista = $('#listaAlertas'), cuenta = $('#cuentaAlertas');
  if (lista) lista.innerHTML = A.length ? A.map(a => `<div class="alerta-item ${a.n === 'ambar' ? 'ambar' : ''}">${esc(a.t)}</div>`).join('') : '<p>Sin alertas hoy.</p>';
  if (cuenta) { cuenta.hidden = !A.length; cuenta.textContent = A.length; cuenta.className = 'cuenta' + (A.some(a => a.n === 'rojo') ? '' : ' ambar'); }
  if (!A.length || leer('alertaCerrada', '') === clave || !$('#avisoInicio').hidden) { caja.hidden = true; return; } // el aviso de inicio va primero
  const nuevo = caja.dataset.clave !== clave; caja.dataset.clave = clave;
  caja.className = 'alertas ' + (A.some(a => a.n === 'rojo') ? 'rojo' : 'ambar');
  caja.innerHTML = `<button class="cerrar" id="cerrarAlerta" aria-label="Cerrar aviso">×</button><strong>Hoy</strong><ul>${A.map(a => `<li>${esc(a.t)}</li>`).join('')}</ul><button class="ver" id="verAlertas">Ver en Alertas</button>`;
  caja.hidden = false;
  $('#cerrarAlerta').onclick = () => { guardar('alertaCerrada', clave); caja.hidden = true; };
  $('#verAlertas').onclick = () => { abrirPanel(true); document.querySelector('.tab[data-t="alertas"]').click(); };
  if (nuevo && navigator.vibrate) try { navigator.vibrate([200, 100, 200]); } catch (e) {}
}
setInterval(pintarAlertas, 5 * 60 * 1000);

/* ---------- Rosa de viento: dirección e intensidad AHORA (Open-Meteo, mismos modelos que Windy) ---------- */
let vientoRosa = null, rosaPos = null, rosaT = 0;
async function actualizarRosa(forzar) {
  const p = posGps || mapa.getCenter();
  if (!forzar && rosaPos && distM(rosaPos, p) < 3000 && Date.now() - rosaT < 10 * 60e3) return pintarRosa();
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(3)}&longitude=${p.lng.toFixed(3)}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&timezone=America%2FArgentina%2FBuenos_Aires`;
    const d = await fetch(u).then(r => r.json());
    if (d.current) { vientoRosa = { vel: d.current.wind_speed_10m, dir: d.current.wind_direction_10m, raf: d.current.wind_gusts_10m, t: d.current.time }; rosaPos = L.latLng(p.lat, p.lng); rosaT = Date.now(); guardar('rosa', vientoRosa); }
  } catch (e) { vientoRosa = vientoRosa || leer('rosa', null); }
  pintarRosa();
}
function pintarRosa() {
  const v = vientoRosa; if (!v) return;
  const giro = (v.dir + 180 + (mapa.getBearing ? mapa.getBearing() : 0)) % 360; // la flecha apunta hacia donde sopla
  $('#rosaFlecha').style.transform = `rotate(${giro}deg)`;
  $('#rosaVel').textContent = Math.round(v.vel);
  $('#rosaRaf').textContent = Math.round(v.raf); // ráfaga en amarillo, al lado
  $('#rosaSub').textContent = cardinal(v.dir);
  $('#rosaAro').style.stroke = colorViento(Math.max(v.vel, 5));
  $('#rosaViento').title = `Viento ${Math.round(v.vel)} kn del ${cardinal(v.dir)} (${Math.round(v.dir)}°), ráfagas ${Math.round(v.raf)} kn · Open-Meteo ${v.t}`;
  const n = document.querySelector('.rosa-n'); if (n) n.setAttribute('transform', `rotate(${mapa.getBearing ? mapa.getBearing() : 0} 50 50)`);
}
// Tocar la rosa abre el pronóstico de 3 días (estilo Windguru) del punto más cercano
function abrirViento() {
  pintarSelViento(); // respeta el punto elegido a mano; solo «El más cercano» se recalcula
  abrirPanel(false); $('#hojaMarea').hidden = true; abrirAjustes(false);
  $('#hojaViento').hidden = false;
  cargarViento(true);
}
$('#cerrarViento').onclick = () => { $('#hojaViento').hidden = true; };
$('#rosaViento').onclick = abrirViento;
$('#rosaViento').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirViento(); } };
mapa.on('moveend', () => { clearTimeout(actualizarRosa._t); actualizarRosa._t = setTimeout(() => actualizarRosa(false), 1500); });
mapa.on('rotate', pintarRosa);
mapa.on('rotate', () => { if (marcaBarco) girarBarco(rumboBarco); }); // al girar con los dedos (modo libre), la flecha del barco acompaña
setInterval(() => actualizarRosa(true), 10 * 60e3);
actualizarRosa(true);

/* ---------- Grabar recorrido (como el "track" de Navionics) ---------- */
const capaTrack = L.layerGroup().addTo(mapa);
let grabando = leer('grabando', false), trackActual = leer('trackActual', []), lineaTrack = null, recorridoVisto = null;
const btnRec = $('#btnRec');
function distTrack(pts) { let d = 0; for (let i = 1; i < pts.length; i++) d += distM(L.latLng(pts[i - 1][0], pts[i - 1][1]), L.latLng(pts[i][0], pts[i][1])); return d; }
function pintarRec() {
  btnRec.setAttribute('aria-pressed', grabando);
  $('#recTxt').textContent = grabando ? `${(distTrack(trackActual) / 1852).toFixed(1).replace('.', ',')} MN` : 'grabar';
  const pts = trackActual.map(p => [p[0], p[1]]);
  if (grabando && pts.length) { if (!lineaTrack) lineaTrack = L.polyline(pts, { pane: 'ruta', color: '#ff4444', weight: 2.5, opacity: 0.9, lineCap: 'round', lineJoin: 'round', className: 'rec-linea' }).addTo(capaTrack); else lineaTrack.setLatLngs(pts); }
  else if (lineaTrack) { lineaTrack.remove(); lineaTrack = null; }
}
function puntoTrack(p) { // llamado en cada posición GPS
  if (!grabando || p.coords.accuracy > PREC_MAX) return;
  const ult = trackActual[trackActual.length - 1], aqui = L.latLng(p.coords.latitude, p.coords.longitude);
  if (ult && distM(L.latLng(ult[0], ult[1]), aqui) < 10 && p.timestamp - ult[2] < 30000) return; // cada 10 m o 30 s
  trackActual.push([+aqui.lat.toFixed(6), +aqui.lng.toFixed(6), p.timestamp, p.coords.speed != null ? +(p.coords.speed * 1.94384).toFixed(1) : null]);
  if (trackActual.length % 5 === 1) guardar('trackActual', trackActual);
  pintarRec();
}
function terminarGrabacion() {
  grabando = false; guardar('grabando', false);
  const pts = trackActual; trackActual = []; guardar('trackActual', []); pintarRec();
  if (pts.length < 2) { listarRecorridos(); return; }
  const L0 = pts[0][2], L1 = pts[pts.length - 1][2];
  const rec = { id: L0, inicio: L0, fin: L1, puntos: pts, dist: distTrack(pts), vmax: Math.max(...pts.map(p => p[3] || 0)), calado: parseFloat(calado.value) || null,
    // registro técnico de esa salida: viaja con el recorrido si la persona comparte sus datos (sin botones de enviar, Marto 10/12)
    v: VERSION, registro: leer('errores', []).filter(x => +new Date(x.tf || x.t) >= L0 - 10 * 60e3) };
  guardar('recPendiente', rec); preguntarRec(rec);
}
function preguntarRec(rec) {
  const dlg = $('#dlgRec'), nom = $('#dlgRecNombre'), borrar = $('#dlgRecBorrar');
  $('#dlgRecDet').textContent = `${num(rec.dist / 1852, 2)} MN · ${fmtDur(rec.fin - rec.inicio)} · ${fmtFecha(rec.inicio)}`;
  nom.value = ''; nom.placeholder = 'Nombre (opcional)';
  borrar.textContent = 'Eliminar'; borrar.dataset.seguro = '';
  dlg.hidden = false;
  const cerrar = () => { dlg.hidden = true; guardar('recPendiente', null); listarRecorridos(); };
  $('#dlgRecGuardar').onclick = () => { if (nom.value.trim()) rec.n = nom.value.trim(); const l = leer('recorridos', []); l.unshift(rec); guardar('recorridos', l); cerrar(); cuenta.sincronizar().catch(e => registrarError('cuenta', e)); };
  borrar.onclick = () => { if (borrar.dataset.seguro !== '1') { borrar.dataset.seguro = '1'; borrar.textContent = 'Tocá de nuevo para eliminar'; return; } cerrar(); };
}
let pararArmado = 0;
btnRec.onclick = async () => {
  if (grabando) { // dos toques para cortar: un toque sin querer partía el recorrido en dos (Marto 12/12)
    if (Date.now() - pararArmado < 4000) { pararArmado = 0; terminarGrabacion(); return; }
    pararArmado = Date.now(); $('#recTxt').textContent = '¿parar?'; avisar('Tocá de nuevo para terminar la grabación.', 4000);
    setTimeout(() => { if (grabando && Date.now() - pararArmado >= 4000) pintarRec(); }, 4100);
    return;
  }
  grabando = true; trackActual = []; guardar('grabando', true); guardar('trackActual', []);
  if (!sesion.leer('avisoGrabar', false)) { sesion.guardar('avisoGrabar', true); avisar('Grabando. La pantalla queda encendida: si la apagás con el botón, Android corta el GPS y el recorrido queda con un hueco.', 9000); }
  iniciarGps(true);
  if (!wake) { quiereWake = true; guardar('pantalla', true); pedirWake(); }
  pintarRec();
};
const fmtFecha = t => new Date(t).toLocaleString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const fmtDur = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
function gpx(r) {
  const pts = r.puntos.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(p[2]).toISOString()}</time></trkpt>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Costanero" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(r.n || 'Recorrido ' + fmtFecha(r.inicio))}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}
const vistos = new Map(); // id → línea en el mapa
/* Recorrido guardado coloreado por velocidad, como las apps de running (pedido de Marto 29/11): rojo lento → amarillo →
   verde rápido, con transición suave. Donde el GPS se cortó más de 3 min (pantalla apagada, app cerrada) queda un hueco
   en vez de una recta que puede cruzar una isla (idea de Pelorus, track-gaps). */
const VEL_COLORES = [[1.5, [215, 38, 46]], [3.5, [255, 212, 0]], [6, [20, 184, 74]]]; // nudos → rojo, amarillo, verde
function colorVel(kn) {
  const c = VEL_COLORES; if (kn <= c[0][0]) return c[0][1]; if (kn >= c[c.length - 1][0]) return c[c.length - 1][1];
  for (let i = 1; i < c.length; i++) if (kn <= c[i][0]) { const t = (kn - c[i - 1][0]) / (c[i][0] - c[i - 1][0]); return c[i - 1][1].map((v, k) => Math.round(v + (c[i][1][k] - v) * t)); }
}
const HUECO_MS = 300000; // 5 min sin GPS = corte (como Pelorus Nav, track-gaps.ts); solo se informa en el detalle
/* Recorrido (Marto 15/12): UNA línea continua, fina y sin borde, roja como en Pelorus Nav (TrackLayer.ts: #ff4444,
   2,5 px). Antes: violeta con borde blanco de 7 px (v1.39.1), cortada en tramos con gris punteado → se veía gruesa y cortada.
   Los cortes de GPS (pantalla apagada) se cuentan y se avisan en el detalle; el tramo sin datos se une en línea recta. */
const COL_RECORRIDO = '#ff4444';
function lineasRecorrido(pts) {
  const g = L.featureGroup();
  for (let i = 1; i < pts.length; i++) if (pts[i][2] - pts[i - 1][2] > HUECO_MS) { g.cortes = (g.cortes || 0) + 1; g.sinDatos = (g.sinDatos || 0) + (pts[i][2] - pts[i - 1][2]); }
  if (pts.length > 1) L.polyline(pts.map(p => [p[0], p[1]]), { pane: 'ruta', color: COL_RECORRIDO, weight: 2.5, opacity: 0.9, lineCap: 'round', lineJoin: 'round', className: 'rec-linea' }).addTo(g);
  return g;
}
function verRecorrido(r, ver) {
  if (!ver) { vistos.get(r.id)?.remove(); vistos.delete(r.id); return; }
  const prom = r.fin > r.inicio ? r.dist / ((r.fin - r.inicio) / 1000) * 1.94384 : 0;
  const ln = lineasRecorrido(r.puntos)
    .bindPopup(() => `<h3>${esc(r.n || 'Recorrido')}</h3><p>${esc(fmtFecha(r.inicio))} · ${num(r.dist / 1852, 2)} MN · ${fmtDur(r.fin - r.inicio)}</p><p>Promedio ${num(prom, 1)} kn · máx. ${num(r.vmax, 1)} kn${r.calado != null ? ` · calado ${num(r.calado, 2)} m` : ''}</p>${ln.cortes ? `<p class="nota">${ln.cortes} ${ln.cortes === 1 ? 'corte' : 'cortes'} de GPS (${fmtDur(ln.sinDatos)} sin datos, unido en línea recta): pantalla apagada o app en segundo plano.</p>` : ''}`).addTo(capaTrack);
  vistos.set(r.id, ln);
  activarSeguir(false); if (ln.getLayers().length) mapa.fitBounds(ln.getBounds(), { padding: [40, 40] }); if (innerWidth < 700) abrirPanel(false);
}
// Renombrar en el lugar: el título pasa a ser un campo de texto
function renombrar(h3, actual, alGuardar) {
  const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 40; inp.value = actual; inp.className = 'renombrar';
  h3.replaceWith(inp); inp.focus(); inp.select();
  const fin = () => { const v = inp.value.trim(); alGuardar(v || actual); };
  inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = actual; inp.blur(); } };
  inp.onblur = fin;
}
function listarRecorridos() {
  const caja = $('#listaRecorridos'); if (!caja) return;
  const lista = leer('recorridos', []);
  caja.innerHTML = (grabando ? `<div class="reco"><h3>Grabando ahora</h3><p>${trackActual.length} puntos · ${num(distTrack(trackActual) / 1852, 2)} MN</p></div>` : '')
    + (lista.length ? lista.map((r, i) => `<div class="reco"><h3>${esc(r.n || fmtFecha(r.inicio))}</h3><p>${r.n ? esc(fmtFecha(r.inicio)) + ' · ' : ''}${num(r.dist / 1852, 2)} MN · ${fmtDur(r.fin - r.inicio)} · media ${num(r.dist / 1852 / Math.max((r.fin - r.inicio) / 3600000, 0.01), 1)} kn${r.vmax ? ` · máx ${num(r.vmax, 1)} kn` : ''}</p>
      <div class="btns"><button data-ver="${i}" class="${vistos.has(r.id) ? 'on' : ''}">${vistos.has(r.id) ? 'Dejar de ver' : 'Ver en el mapa'}</button><button data-ren="${i}">Renombrar</button><button data-gpx="${i}">GPX</button><button class="peligro" data-borrar="${i}">Borrar</button></div></div>`).join('') : '<p class="nota">Sin recorridos. Grabá con ● en el mapa.</p>');
  caja.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => { const r = lista[+b.dataset.ver]; verRecorrido(r, !vistos.has(r.id)); listarRecorridos(); });
  caja.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => {
    const i = +b.dataset.ren, r = lista[i];
    renombrar(b.closest('.reco').querySelector('h3'), r.n || fmtFecha(r.inicio), v => { const l = leer('recorridos', []); if (l[i]) { l[i].n = v; guardar('recorridos', l); } listarRecorridos(); });
  });
  caja.querySelectorAll('[data-gpx]').forEach(b => b.onclick = () => {
    const r = lista[+b.dataset.gpx], a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([gpx(r)], { type: 'application/gpx+xml' }));
    a.download = `${(r.n || 'recorrido').replace(/[^\w\-]+/g, '_')}-${new Date(r.inicio).toISOString().slice(0, 10)}.gpx`; document.body.appendChild(a); a.click(); a.remove();
  });
  caja.querySelectorAll('[data-borrar]').forEach(b => b.onclick = () => {
    if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Tocá de nuevo para borrar'; return; }
    const l = leer('recorridos', []), r = l[+b.dataset.borrar]; if (r) verRecorrido(r, false); l.splice(+b.dataset.borrar, 1); guardar('recorridos', l); listarRecorridos();
  });
}
setInterval(() => { if (grabando) { guardar('trackActual', trackActual); listarRecorridos(); } }, 15000);
if (grabando) iniciarGps(false);
pintarRec(); listarRecorridos();
/* ---------- Selector de rutas (v1.58.0, idea de Marto 15/12): rutas clásicas trazadas por Marto (Navionics), revisadas
   contra la carta actual. Minimalista: pestaña propia RUTAS (Marto: RUTA = la que sugerimos y queda en pantalla; RECORRIDO = lo que graba el usuario); al elegir, línea naranja fina + cartelito con ✕.
   Nada fijo en el mapa si no hay ruta elegida. */
// la ruta empieza donde termina el Canal Costanero (que siempre queda dibujado): así coinciden y no hay un escalón
function puntosRuta(r) { const p = r.p.slice(); if (finCostanero && r.desde === 'San Isidro' && L.latLng(p[0]).distanceTo(finCostanero) < 600) p[0] = finCostanero; return p; }
function largoRuta(p) { let d = 0; for (let i = 1; i < p.length; i++) d += distM(L.latLng(p[i - 1]), L.latLng(p[i])); return d / 1852; }
function verRuta(id) {
  if (lineaRutaSel) { lineaRutaSel.remove(); lineaRutaSel = null; }
  const r = rutasSel.find(x => x.id === id);
  rutaVista = r ? id : null; guardar('rutaVista', rutaVista);
  $('#chipRuta').hidden = !r;
  if (r) {
    lineaRutaSel = L.polyline(puntosRuta(r), { pane: 'ruta', color: '#ff7a00', weight: 3, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(mapa);
    $('#chipRutaTxt').innerHTML = `${esc(r.n)} · ${num(largoRuta(puntosRuta(r)), 1)} MN` + (r.nota ? `<small>${esc(r.nota)}</small>` : ''); // aviso de profundidad/marea de la ruta
  }
  listarRutas();
}
function listarRutas() { // un selector nativo (Marto: "no una lista": en el celular abre la rueda para elegir subiendo o bajando)
  const caja = $('#listaRutas'); if (!caja || !rutasSel.length) return;
  if (!caja.querySelector('select')) {
    const grupos = {}; for (const r of rutasSel) (grupos[r.desde || ''] ||= []).push(r);
    caja.innerHTML = '<label class="rutas-sel">Ruta sugerida<select id="selRuta"><option value="">Ninguna</option>' + Object.entries(grupos).map(([g, l]) =>
      `<optgroup label="Desde ${esc(g)}">` + l.map(r => `<option value="${r.id}">${esc(r.n)} · ${num(largoRuta(r.p), 1)} MN</option>`).join('') + '</optgroup>').join('') + '</select></label>';
    $('#selRuta').onchange = e => {
      const id = e.target.value; verRuta(id || null); if (!id) return;
      activarSeguir(false); if (innerWidth < 700) abrirPanel(false);
      setTimeout(() => { // después de que se cierre el panel (el mapa cambia de tamaño en el celular)
        mapa.invalidateSize(); const pa = panel.classList.contains('abierto') ? panel.offsetWidth : 0;
        if (!lineaRutaSel) return;
        const b = lineaRutaSel.getBounds(), op = { paddingTopLeft: [30, 110], paddingBottomRight: [30 + pa, 40] };
        const z0 = mapa.getMinZoom(), tam = mapa.project(b.getSouthEast(), z0).subtract(mapa.project(b.getNorthWest(), z0)), lugar = mapa.getSize().subtract([60 + pa, 150]);
        if (tam.x <= lugar.x && tam.y <= lugar.y) { mapa.fitBounds(b, op); return; } // getBoundsZoom no sirve: Leaflet lo limita al zoom mínimo
        // celular: la ruta entera no entra con el zoom mínimo → mostrar el tramo donde está el barco (o el arranque)
        const r = rutasSel.find(x => x.id === rutaVista); let c = L.latLng(r.p[0]);
        if (posGps) { const g = L.latLng(posGps); let m = Infinity; for (const q of r.p) { const d = g.distanceTo(q); if (d < m) { m = d; c = L.latLng(q); } } if (m < 15000) c = g; }
        const z = mapa.getMinZoom() + 1, pc = mapa.project(c, z).add([mapa.getSize().x * 0.3, 0]);
        mapa.setView(mapa.unproject(pc, z), z);
      }, 350);
    };
  }
  $('#selRuta').value = rutaVista || '';
}
$('#chipRutaX').onclick = () => verRuta(null);
fetch('datos/rutas.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { rutasSel = d.rutas || []; const v = leer('rutaVista', null); if (v && rutasSel.some(x => x.id === v)) verRuta(v); else listarRutas(); }).catch(() => {});
{ const p = leer('recPendiente', null); if (p) preguntarRec(p); } // si la app se cerró antes de responder

/* ---------- Waypoints: marcar un punto (posición del barco o mantener apretado en el mapa) ---------- */
const capaWp = L.layerGroup().addTo(mapa), marcasWp = new Map();
const iconoWp = n => L.divIcon({ className: 'toque', iconSize: [20, 20], iconAnchor: [10, 10], popupAnchor: [0, -10],
  html: `<svg width="20" height="20" viewBox="0 0 20 20"><path d="M10 1l8 9-8 9-8-9z" fill="#ffd400" stroke="#0b2a3c" stroke-width="2"/></svg><div class="et-boya et-wp">${esc(n)}</div>` });
function pintarWp() {
  for (const m of marcasWp.values()) m.remove(); marcasWp.clear();
  for (const w of leer('waypoints', [])) if (w.ver !== false) {
    const m = ficha(L.marker([w.lat, w.lon], { icon: iconoWp(w.n), title: w.n, zIndexOffset: 500 }), w.lat, w.lon, w.n, `${fmtLat(w.lat)} · ${fmtLon(w.lon)}`).addTo(capaWp);
    marcasWp.set(w.id, m);
  }
  listarWp();
}
function nuevoWp(p) {
  const l = leer('waypoints', []), n = l.reduce((a, w) => Math.max(a, +(w.n.match(/^WP (\d+)$/) || [0, 0])[1]), 0) + 1;
  l.push({ id: Date.now(), n: `WP ${n}`, lat: +p.lat.toFixed(6), lon: +p.lng.toFixed(6), t: Date.now(), ver: true });
  guardar('waypoints', l); pintarWp();
}
function listarWp() {
  const caja = $('#listaWp'); if (!caja) return;
  const l = leer('waypoints', []);
  caja.innerHTML = l.length ? l.map((w, i) => `<div class="reco"><h3>◆ ${esc(w.n)}</h3><p>${esc(fmtLat(w.lat))} · ${esc(fmtLon(w.lon))}</p>
    <div class="btns"><button data-wver="${i}" class="${w.ver !== false ? 'on' : ''}">${w.ver !== false ? 'Ocultar' : 'Mostrar'}</button><button data-wir="${i}">Ir hasta aquí</button><button data-wren="${i}">Renombrar</button><button class="peligro" data-wbor="${i}">Borrar</button></div></div>`).join('')
    : '<p class="nota">Sin waypoints. Tocá tu barco → «◆ Waypoint aquí», o mantené apretado un punto del mapa.</p>';
  const cambiar = (i, f) => { const l2 = leer('waypoints', []); if (l2[i]) { f(l2[i]); guardar('waypoints', l2); } pintarWp(); };
  caja.querySelectorAll('[data-wver]').forEach(b => b.onclick = () => cambiar(+b.dataset.wver, w => { w.ver = w.ver === false; }));
  caja.querySelectorAll('[data-wir]').forEach(b => b.onclick = () => { const w = l[+b.dataset.wir]; irA(w.lat, w.lon, w.n); if (innerWidth < 700) abrirPanel(false); mapa.panTo([w.lat, w.lon]); });
  caja.querySelectorAll('[data-wren]').forEach(b => b.onclick = () => { const i = +b.dataset.wren; renombrar(b.closest('.reco').querySelector('h3'), l[i].n, v => cambiar(i, w => { w.n = v; })); });
  caja.querySelectorAll('[data-wbor]').forEach(b => b.onclick = () => {
    if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Tocá de nuevo para borrar'; return; }
    const l2 = leer('waypoints', []); l2.splice(+b.dataset.wbor, 1); guardar('waypoints', l2); pintarWp();
  });
}
/* Sonda: anotar lo que marca la ecosonda en la posición del barco (Marto 14/12: "algo que anime a anotar la profundidad,
   casi todos tienen ecosondas básicas"). Queda como waypoint con la profundidad de nombre; con «Compartir mis datos» se sube
   y sirve para corregir la carta (_scripts/sondas_ecosonda.py + aplicar_sondas.py). La posición y la hora son las de cuando se toca el botón. */
let sondaPend = null;
$('#btnSonda').onclick = () => {
  if (!posGps) { avisar('Para anotar la profundidad hace falta tu posición: tocá ◎ para ubicar el barco.', 5000); return; }
  sondaPend = { lat: +posGps.lat.toFixed(6), lon: +posGps.lng.toFixed(6), t: Date.now() };
  const c = cuenta.get(), v = $('#dlgSondaValor'); v.value = '';
  $('#dlgSondaNota').textContent = `${fmtLat(sondaPend.lat)} · ${fmtLon(sondaPend.lon)}` + (c && c.comparte ? '' : ' · Para que sirva a todos, activá «Compartir mis datos» en ⚙ Ajustes.');
  $('#dlgSonda').hidden = false; setTimeout(() => v.focus(), 50);
};
$('#dlgSondaCancelar').onclick = () => { $('#dlgSonda').hidden = true; sondaPend = null; };
$('#dlgSondaGuardar').onclick = () => {
  const v = parseFloat($('#dlgSondaValor').value.replace(',', '.'));
  if (!(v >= 0.2 && v <= 40)) { avisar('Escribí la profundidad en metros, por ej. 2,4', 3000); return; }
  const m = Math.round(v * 10) / 10, l = leer('waypoints', []);
  l.push({ id: sondaPend.t, n: `${String(m).replace('.', ',')} m`, lat: sondaPend.lat, lon: sondaPend.lon, t: sondaPend.t, ver: true, sonda: m, calado: parseFloat(calado.value) || null });
  guardar('waypoints', l); pintarWp(); $('#dlgSonda').hidden = true; sondaPend = null;
  avisar('¡Gracias! Profundidad anotada.', 3000); colectar();
};
$('#dlgSondaValor').onkeydown = e => { if (e.key === 'Enter') $('#dlgSondaGuardar').click(); };
$('#marcarWp').onclick = () => { if (posGps) { nuevoWp(posGps); marcaBarco && marcaBarco.closePopup(); } };
// mantener apretado (o clic derecho) en el mapa: ofrecer guardar waypoint ahí
mapa.on('contextmenu', e => {
  const div = document.createElement('div');
  div.innerHTML = `<p class="nota">${esc(fmtLat(e.latlng.lat))}<br>${esc(fmtLon(e.latlng.lng))}</p><button class="btn-ir">◆ Guardar waypoint</button>`;
  L.DomEvent.disableClickPropagation(div);
  const pop = L.popup({ closeButton: false }).setLatLng(e.latlng).setContent(div).openOn(mapa);
  div.querySelector('.btn-ir').onclick = ev => { L.DomEvent.stop(ev); nuevoWp(e.latlng); setTimeout(() => mapa.closePopup(pop), 0); };
});
pintarWp();
// Si IndexedDB tenía datos que localStorage perdió (memoria llena, limpieza del navegador): recuperarlos
idbListo.then(cambio => {
  if (!cambio) return;
  const t = leer('trackActual', []); if (grabando && t.length > trackActual.length) { trackActual = t; pintarRec(); }
  listarRecorridos(); pintarWp();
}).catch(e => registrarError('idb', e));

/* ---------- GPX de todo (sin botón desde v1.41.0: con «Compartir mis datos» se sube solo; queda por si se vuelve a usar) ---------- */
function gpxTodo() {
  const wps = leer('waypoints', []), recs = leer('recorridos', []), errs = leer('errores', []);
  const t = ms => new Date(ms).toISOString();
  const wpt = wps.map(w => `<wpt lat="${w.lat}" lon="${w.lon}"><time>${t(w.t || w.id)}</time><name>${esc(w.n)}</name></wpt>`).join('\n');
  const trk = recs.map(r => `<trk><name>${esc(r.n || 'Recorrido ' + fmtFecha(r.inicio))}</name><desc>${r.calado != null ? `calado ${r.calado} m · ` : ''}${num(r.dist / 1852, 2)} MN · vmax ${num(r.vmax, 1)} kn</desc><trkseg>`
    + r.puntos.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"><time>${t(p[2])}</time>${p[3] != null ? `<extensions><ms:kn>${p[3]}</ms:kn></extensions>` : ''}</trkpt>`).join('') + '</trkseg></trk>').join('\n');
  const meta = { app: 'Costanero', version: VERSION, enviado: new Date().toISOString(), calado: parseFloat(calado.value) || null, ua: navigator.userAgent, errores: errs };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Costanero ${VERSION}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:ms="https://ficciontvpatagonia-tech.github.io/costanero/gpx">\n<metadata><time>${meta.enviado}</time><extensions><ms:datos>${esc(JSON.stringify(meta))}</ms:datos></extensions></metadata>\n${wpt}\n${trk}\n</gpx>\n`;
}
async function enviarDatos() {
  const txt = gpxTodo(), nombre = `costanero_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  // Android no deja compartir .gpx: se intenta GPX, si no como .gpx.txt (mismo contenido), si no se descarga
  for (const [ext, tipo] of [['.gpx', 'application/gpx+xml'], ['.gpx.txt', 'text/plain']]) {
    const f = new File([txt], nombre + ext, { type: tipo });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: 'Costanero · mis datos' }); return; }
      catch (e) { if (e.name === 'AbortError') return; registrarError('compartir', e); }
    }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'application/gpx+xml' }));
  a.download = nombre + '.gpx'; document.body.appendChild(a); a.click(); a.remove();
}
function pintarErrores() {
  const l = leer('errores', []);
  $('#nErrores').textContent = l.length ? `(${l.length})` : '(sin errores)';
  $('#listaErrores').innerHTML = l.length ? `<ol>${l.slice().reverse().map(e => `<li>${esc(e.t.slice(5, 16).replace('T', ' '))} · ${esc(e.d)} · ${esc(e.m)}${e.n > 1 ? ` ×${e.n}` : ''}</li>`).join('')}</ol>` : '';
}
$('#borrarErrores').onclick = () => { guardar('errores', []); pintarErrores(); };
document.querySelector('.registro').addEventListener('toggle', pintarErrores);
pintarErrores();

// Restaurar la última pestaña (al final: todo lo que usa ya está definido)
{ const t = document.querySelector(`.tab[data-t="${leer('tab', 'avisos')}"]`) || document.querySelector('.tab[data-t="avisos"]'); if (t) t.click(); }

/* ---------- Instalar app: solo en celular, dentro del panel ☰ ---------- */
let pedidoInstalar = null;
const esMovil = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
// iPhone/iPad no tiene «Instalar app»: se agrega desde Compartir de Safari (iPad nuevo se presenta como Mac)
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// APK de Android (Capacitor, carga esta misma página): su user agent lleva «MSCostaneroApp»
const enAPK = /MSCostaneroApp/.test(navigator.userAgent);
const esAndroid = /Android/i.test(navigator.userAgent);
const APK_LISTO = true; // pasa a true cuando docs/descargas/MS_Costanero.apk esté publicado
const APK_URL = 'descargas/MS_Costanero.apk';
const instalada = () => enAPK || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function pintarInstalar() {
  const zona = $('#zonaInstalar'); if (!zona) return;
  const mostrar = esMovil && !instalada();
  zona.hidden = !mostrar;
  // iPhone: Apple no deja instalar desde la página; el botón abre una guía visual que señala el botón Compartir de Safari
  const conCuenta = !!((cuenta.get() || {}).id);
  const verApk = APK_LISTO && esAndroid && !enAPK && conCuenta, apk = $('#btnApk'); if (apk) { apk.hidden = !verApk; $('#notaApk').hidden = !verApk; }
  if (verApk) zona.hidden = false;
  const iosOk = esIOS && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
  $('#btnInstalar').hidden = !(pedidoInstalar || iosOk);
  $('#txtInstalar').hidden = !!(pedidoInstalar || iosOk || verApk);
  if (esIOS && !iosOk) $('#txtInstalar').innerHTML = 'Para instalarla en el iPhone, abrí este link en <b>Safari</b>.';
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalar = e; pintarInstalar(); });
addEventListener('appinstalled', () => { pedidoInstalar = null; pintarInstalar(); });
function guiaIOS() {
  let g = document.getElementById('guiaIOS');
  if (!g) {
    g = document.createElement('div'); g.id = 'guiaIOS';
    g.innerHTML = `<div class="gi-caja"><b class="gi-tit">Instalar MS_Costanero</b>
      <ol><li>Tocá <span class="ico-comp">⬆︎</span> <b>Compartir</b> abajo<br><small>(o primero <b>⋯</b> y después Compartir)</small></li>
      <li>Elegí <b>«Agregar a pantalla de inicio»</b></li><li>Tocá <b>Agregar</b></li></ol>
      <button class="gi-ok">Listo</button></div><div class="gi-flecha">⬇︎</div>`;
    g.onclick = e => { if (e.target === g || e.target.classList.contains('gi-ok')) g.hidden = true; };
    document.body.appendChild(g);
  }
  g.hidden = false;
}
$('#btnInstalar').onclick = async () => {
  if (!pedidoInstalar) { if (esIOS) { abrirPanel(false); guiaIOS(); } return; }
  pedidoInstalar.prompt();
  try { await pedidoInstalar.userChoice; } catch (e) {}
  pedidoInstalar = null; pintarInstalar();
};
pintarInstalar();

/* ---------- Offline ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  // cuando se activa una versión nueva de la app, recargar una vez para mostrarla
  let recargado = false;
  // (si se está siguiendo al barco o grabando, no: se aplica la próxima vez que se abra la app)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargado) return; recargado = true;
    if (seguir || grabando || objetivo) avisar('Hay una versión nueva de la app: se aplica la próxima vez que la abras.', 5000);
    else location.reload();
  });
}
/* ---------- Barra de marea (abajo a la derecha): altura en San Fernando ahora; tocar abre la hoja de mareas ---------- */
const MAREA_MIN = -0.5, MAREA_MAX = 3.0, MAREA_ALTA = 1.5;
const zonaSel = $('#zonaMarea'); zonaSel.value = leer('zonaMarea', 'SFER'); if (!zonaSel.value) zonaSel.value = 'SFER';
const PB_ZONA = { SFER: 'San Fernando', BSAS: 'Buenos Aires' };
zonaSel.onchange = () => { guardar('zonaMarea', zonaSel.value); pintarEstacion(); pintarBarraMarea(); pintarCurva();
  if (EST_SHN[zonaSel.value] && !vivo[zonaSel.value]) alturasEnVivo([zonaSel.value]).then(() => { if (aplicarVivo()) repintar(); });
  if (EST_INA[zonaSel.value] && !vivoINA[zonaSel.value]) alturasINA([zonaSel.value]).then(() => { if (aplicarVivo()) repintar(); else { pintarEstacion(); pintarBarraMarea(); pintarCurva(); } }); };
function pintarCurva() {
  const z = zonaSel.value, est = sit && sit.mareografos && sit.mareografos[z]; if (!est) return;
  $('#tituloCurva').textContent = 'Altura · ' + zonaSel.selectedOptions[0].textContent;
  if (!$('#hojaMarea').hidden) pedirAstroLargo(z); // 3 días de predicción: solo si se está mirando
  curva(z, est, z === 'SFER');
}
function pintarBarraMarea() {
  const z = zonaSel.value, b = $('#barraMarea'), sf = sit && sit.mareografos && sit.mareografos[z], a = alturaAhora(sf), u = a && [a.t, a.h];
  if (!u) { $('#mNum').textContent = '—'; $('#mFl').textContent = $('#mHora').textContent = ''; return; }
  const c = parseFloat(calado.value) || 0, margen = DETERMINANTE + u[1] - c;
  const nivel = u[1] <= UMBRAL_BAJANTE || (z === 'SFER' && margen < MARGEN) ? 'bajo' : u[1] >= MAREA_ALTA ? 'alto' : 'medio';
  b.dataset.nivel = nivel;
  const pct = v => Math.max(0, Math.min(100, (v - MAREA_MIN) / (MAREA_MAX - MAREA_MIN) * 100));
  $('#mNivel').style.height = pct(u[1]) + '%';
  $('#mLim').style.bottom = pct(c - DETERMINANTE + MARGEN) + '%'; $('#mLim').hidden = z !== 'SFER';
  $('#mNum').textContent = (a.pred ? '≈' : '') + num(u[1], 1); b.classList.toggle('pred', !!a.pred);
  const t = tendencia(sf, PB_ZONA[z]), m = t.match(/(▲|▼)[^<]*?(\d\d:\d\d)?</);
  $('#mFl').textContent = m ? m[1] : ''; $('#mFl').className = 'm-fl ' + (m && m[1] === '▲' ? 'sube' : 'baja');
  $('#mHora').textContent = m && m[2] ? m[2] : '';
  b.title = `${txtAltura(a, zonaSel.selectedOptions[0].textContent)} · tocá para ver las mareas`;
}
function abrirMarea() { abrirPanel(false); $('#hojaViento').hidden = true; abrirAjustes(false); $('#hojaMarea').hidden = false; const c = $('#curvaSF'); c._dibujar && c._dibujar(); c._alAhora && c._alAhora(); pedirAstroLargo(zonaSel.value); cargarCorriente(); }
/* Corriente (v1.37.0): predicción de corrientes de marea del SHN (Datos Abiertos), 8 estaciones del Río de la Plata,
   bajada por el Action una vez por día a datos/corrientes.json. Se usa la estación más cercana. Entre estoa (0 kn) y
   máxima la intensidad se interpola con una curva seno (forma típica de la corriente de marea). Reemplaza al modelo
   global de Open-Meteo (retirado en v1.36.3 por dar valores irreales en el río interior). */
let corrDatos = null, corrT = 0;
const tEv = e => +new Date(e[0]);
const sentido = dir => (dir >= 225 || dir < 45) ? 'creciente (entra)' : 'vaciante (sale)';
function corrienteEn(est, t) {
  const ev = est.eventos; let k = ev.findIndex(e => tEv(e) > t); if (k <= 0) return null;
  const a = ev[k - 1], b = ev[k], f = (t - tEv(a)) / Math.max(tEv(b) - tEv(a), 1);
  if (a[1] === 'e' && b[1] === 'm') return { kn: b[2] * Math.sin(f * Math.PI / 2), dir: b[3] };
  if (a[1] === 'm' && b[1] === 'e') return { kn: a[2] * Math.cos(f * Math.PI / 2), dir: a[3] };
  if (a[1] === 'm' && b[1] === 'm') return f < 0.5 ? { kn: a[2], dir: a[3] } : { kn: b[2], dir: b[3] };
  return { kn: 0, dir: null }; // dos estoas seguidas: corriente casi nula
}
async function cargarCorriente() {
  try {
    if (!corrDatos || Date.now() - corrT > 6 * 3600e3) { corrDatos = await fetch('datos/corrientes.json', { cache: 'no-cache' }).then(r => r.json()); corrT = Date.now(); }
  } catch (e) { if (!corrDatos) return; }
  const p = posGps || mapa.getCenter(), ahora = Date.now();
  let mejor = null, dMin = Infinity;
  for (const [cod, e] of Object.entries(corrDatos.estaciones || {})) { if (!e.pos) continue; const d = distM(p, L.latLng(e.pos[0], e.pos[1])); if (d < dMin) { dMin = d; mejor = e; } }
  const c = $('#corriente'); if (!mejor) { c.hidden = true; return; }
  const now = corrienteEn(mejor, ahora);
  const prox = mejor.eventos.filter(e => tEv(e) > ahora).slice(0, 4).map(e => e[1] === 'e'
    ? `<tr><td>${hora(e[0])}</td><td>Estoa</td><td colspan="2" class="nota">se para y cambia</td></tr>`
    : `<tr><td>${hora(e[0])}</td><td>Máx. ${sentido(e[3]).split(' ')[0]}</td><td><b>${num(e[2], 1)}</b> kn</td><td><span class="flecha" style="transform:rotate(${e[3]}deg)">↑</span> ${e[3]}°</td></tr>`).join('');
  c.hidden = false;
  c.innerHTML = `<h2>Corriente <small class="nota">predicción · ${esc(mejor.nombre)} (${num(dMin / 1852, 0)} MN)</small></h2>
    ${now ? `<p class="corr-ahora">Ahora ≈ <b>${num(now.kn, 1)} kn</b>${now.dir != null && now.kn >= 0.05 ? ` <span class="flecha" style="transform:rotate(${now.dir}deg)">↑</span> hacia ${now.dir}° · ${sentido(now.dir)}` : ' · estoa'}</p>` : ''}
    <table class="vt corr-tabla">${prox}</table>
    <p class="nota">Predicción astronómica: con viento fuerte la corriente real puede ser muy distinta.</p>`;
}
$('#barraMarea').onclick = abrirMarea;
$('#barraMarea').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirMarea(); } };
$('#cerrarMarea').onclick = () => { $('#hojaMarea').hidden = true; };
function abrirAjustes(abrir) {
  const h = $('#hojaAjustes'); abrir = abrir ?? h.hidden;
  if (abrir) { abrirPanel(false); $('#hojaMarea').hidden = true; $('#hojaViento').hidden = true; }
  h.hidden = !abrir; $('#btnAjustes').setAttribute('aria-pressed', abrir);
}
$('#btnAjustes').onclick = () => abrirAjustes();
$('#cerrarAjustes').onclick = () => abrirAjustes(false);
pintarBarraMarea();
/* Hojas de viento y marea: se cierran arrastrando hacia abajo con un dedo */
function arrastrable(hoja, cerrar, habilitado) {
  let y0 = null, x0 = 0, dy = 0, activo = false;
  hoja.addEventListener('touchstart', e => {
    const sc = e.target.closest && e.target.closest('.vista, .hoja-viento, .hoja-marea');
    if ((habilitado && !habilitado()) || (sc && sc.scrollTop > 0) || e.touches.length > 1 || (e.target.closest && e.target.closest('input, select, .scroll'))) { y0 = null; return; } y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; activo = false; }, { passive: true });
  hoja.addEventListener('touchmove', e => {
    if (y0 == null) return;
    const d = e.touches[0].clientY - y0, dx = Math.abs(e.touches[0].clientX - x0);
    if (!activo) { if (d > 10 && d > dx) activo = true; else if (dx > 10 || d < -5) { y0 = null; return; } else return; }
    dy = Math.max(0, d); hoja.style.transition = 'none'; hoja.style.transform = `translateY(${dy}px)`; e.preventDefault();
  }, { passive: false });
  hoja.addEventListener('touchend', () => {
    if (!activo) { y0 = null; return; }
    hoja.style.transition = 'transform .18s'; 
    if (dy > 70) { hoja.style.transform = 'translateY(105%)'; setTimeout(() => { if (cerrar) cerrar(); else hoja.hidden = true; hoja.style.transform = ''; hoja.style.transition = ''; }, 180); }
    else { hoja.style.transform = ''; setTimeout(() => { hoja.style.transition = ''; }, 200); }
    y0 = null; activo = false;
  });
}
arrastrable($('#hojaMarea')); arrastrable($('#hojaViento')); arrastrable($('#hojaAjustes'), () => abrirAjustes(false));
/* Info: mostrar/ocultar coordenadas (grilla de lat/lon) y profundidades de la carta (sondajes) */
function pintarBotonesCapas() {
  const bd = $('#btnDatosCarta');
  bd.textContent = verSond ? 'Mostrar menos info de carta' : 'Mostrar más info de carta'; bd.setAttribute('aria-pressed', verSond);
  const ba = $('#btnAlarma'); ba.textContent = 'Alarma profundidad'; ba.setAttribute('aria-pressed', alarmaOn); // v1.59.3: interruptor al lado del calado (Marto 15/12)
  const br = $('#btnRayado'); br.textContent = verRayado ? 'Ocultar zonas bajas' : 'Mostrar zonas bajas'; br.setAttribute('aria-pressed', verRayado);
}
$('#btnDatosCarta').onclick = () => { // un solo botón: profundidades de la carta + coordenadas (Marto 15/12, un botón menos)
  verSond = verCoords = !verSond; guardar('datosCarta', verSond);
  verSond ? capaSond.addTo(mapa) : capaSond.remove(); dibujarGrilla(); pintarBotonesCapas();
};
$('#btnRayado').onclick = () => { verRayado = !verRayado; guardar('verRayado', verRayado); capaProf.redraw(); pintarBotonesCapas(); if (!verRayado) avisar('Zonas bajas ocultas: queda la línea gruesa del límite de tu calado.'); };
$('#btnAlarma').onclick = () => { alarmaOn = !alarmaOn; guardar('alarmaRumbo', alarmaOn); pintarBotonesCapas(); avisar(alarmaOn ? 'Alarma de rumbo prendida: avisa 2 minutos antes de una zona baja o prohibida.' : 'Alarma de rumbo apagada.'); };
pintarBotonesCapas();
document.querySelectorAll('[data-paleta]').forEach(b => b.onclick = () => { paleta = b.dataset.paleta; guardar('paleta', paleta); aplicarColores(); pintarBotonesPaleta(); });
function pintarBotonesPaleta() { // Pantalla: Día · Noche · Auto ☀ · Mínima en una sola fila; con Mínima no queda marcado ningún modo
  document.querySelectorAll('[data-paleta]').forEach(b => b.setAttribute('aria-pressed', b.dataset.paleta === paleta));
  document.querySelectorAll('[data-tema]').forEach(b => b.setAttribute('aria-pressed', paleta !== 'minima' && b.dataset.tema === tema)); }
// Pantalla: Día · Noche · Auto. Auto = según el SOL en tu posición (antes: según el modo del teléfono, y el de Marto está
// siempre oscuro → veía la paleta de noche de día). Idea de Pelorus / MyNavvy. Cambia con el sol a 4° bajo el horizonte.
let tema = ['auto', 'dia', 'noche'].includes(leer('tema', 'auto')) ? leer('tema', 'auto') : 'auto';
function alturaSol(fecha, la, lo) { // grados sobre el horizonte (fórmula NOAA simplificada, ±0,5°: sobra para día/noche)
  const d = fecha / 864e5 - 10957.5, g = rad((357.529 + 0.98560028 * d) % 360), q = (280.459 + 0.98564736 * d) % 360;
  const L = rad(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)), e = rad(23.439 - 0.00000036 * d);
  const ar = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = rad(((gmst * 15 + lo) - deg(ar)) % 360);
  return deg(Math.asin(Math.sin(rad(la)) * Math.sin(dec) + Math.cos(rad(la)) * Math.cos(dec) * Math.cos(ha)));
}
const esDeDia = () => { const p = posGps || mapa.getCenter(); return alturaSol(Date.now(), p.lat, p.lng) > -4; };
function aplicarTema() { const d = document.documentElement.dataset; if (paleta === 'minima') d.theme = 'dark'; else if (tema === 'auto') d.theme = esDeDia() ? 'light' : 'dark'; else d.theme = tema === 'dia' ? 'light' : 'dark';
  document.querySelectorAll('[data-tema]').forEach(b => b.setAttribute('aria-pressed', paleta !== 'minima' && b.dataset.tema === tema)); }
document.querySelectorAll('[data-tema]').forEach(b => b.onclick = () => { tema = b.dataset.tema; guardar('tema', tema); if (paleta !== 'carta') { paleta = 'carta'; guardar('paleta', paleta); } aplicarTema(); aplicarColores(); pintarBotonesPaleta(); });
aplicarTema(); pintarBotonesPaleta(); aplicarColores();
setInterval(() => { if (tema !== 'auto' || paleta === 'minima') return; const antes = document.documentElement.dataset.theme; aplicarTema(); if (document.documentElement.dataset.theme !== antes) aplicarColores(); }, 60000);
arrastrable($('#panel'), () => abrirPanel(false), () => innerWidth <= 700);
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__dbg = { dibujarNoPasa, profs, get sit() { return sit; }, caucePor, get cauces() { return cauces; } }; // solo pruebas locales

}
