firebase.initializeApp({
  apiKey: "AIzaSyBv3UHNKBhrSkgikbk6cj2u2sVuf3sJbwY",
  authDomain: "alexisthebarber-35512.firebaseapp.com",
  databaseURL: "https://alexisthebarber-35512-default-rtdb.firebaseio.com",
  projectId: "alexisthebarber-35512",
  storageBucket: "alexisthebarber-35512.firebasestorage.app",
  messagingSenderId: "109983480748",
  appId: "1:109983480748:web:a983b6da53d7be3f965809"
});

const $ = id => document.getElementById(id);
const clp = n => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(n || 0);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoy = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
const ver = f => f ? f.split('-').reverse().join('/') : 'sin fecha';
const falta = m => m.monto - (m.pagado || 0);
const PRI = { 1: 'Alta', 2: 'Media', 3: 'Baja' };
let ref, datos = { saldo: 0, movs: {}, sync: {}, config: {} }, filtro = 'ingreso', editando = null;

const fallo = e => alert('No se pudo completar: ' + e.message);

firebase.auth().onAuthStateChanged(u => {
  if (ref) ref.off();
  $('login').hidden = !!u;
  $('app').hidden = !u;
  datos = { saldo: 0, movs: {}, sync: {}, config: {} };
  pintar();
  if (!u) { Sync.apagar(); return; }
  ref = firebase.database().ref('finanzas/' + u.uid);
  ref.on('value', s => {
    const v = s.val() || {};
    datos = { saldo: v.saldo || 0, movs: v.movs || {}, sync: v.sync || {}, config: v.config || {} };
    pintar();
    Sync.datos(ref, datos);
  }, fallo);
});

$('login').onsubmit = e => {
  e.preventDefault();
  firebase.auth().signInWithEmailAndPassword($('email').value, $('clave').value).catch(fallo);
};
$('salir').onclick = () => {
  Object.keys(Sync.NEGOCIOS).forEach(n => Sync.desconectar(n));
  firebase.auth().signOut();
};

const lista = () => Object.entries(datos.movs).map(([id, m]) => ({ id, ...m }));
const orden = (a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || a.prioridad - b.prioridad;

function pintar() {
  const todos = lista(), act = todos.filter(m => falta(m) > 0).sort(orden);
  const suma = t => act.filter(m => m.tipo === t).reduce((s, m) => s + falta(m), 0);
  $('saldo').textContent = clp(datos.saldo);
  const ahorrado = todos.filter(m => m.tipo === 'meta').reduce((s, m) => s + (m.pagado || 0), 0);
  const nombres = (l, vacio) => l.map(m => esc(m.nombre)).join(', ') || vacio;
  const de = t => act.filter(m => m.tipo === t);
  $('resumen').innerHTML = [['Por recibir', suma('ingreso'), nombres(de('ingreso'), 'Nada anotado')],
    ['Gastos pendientes', suma('gasto'), nombres(de('gasto'), 'Ningún gasto por pagar')],
    ['Debes', suma('deuda'), nombres(de('deuda'), 'Sin deudas')],
    ['Ahorrado', ahorrado, nombres(todos.filter(m => m.tipo === 'meta' && m.pagado > 0), 'Aún no guardas en una meta')]]
    .map(([t, n, d]) => `<div><small>${t}</small><b>${clp(n)}</b><small>${d}</small></div>`).join('');

  // Reparto: primero prioridad, después fecha
  let resto = Math.max(datos.saldo, 0);
  const pasos = [];
  act.filter(m => m.tipo === 'gasto' || m.tipo === 'deuda')
    .sort((a, b) => a.prioridad - b.prioridad || orden(a, b))
    .forEach(m => {
      const usa = Math.min(resto, falta(m));
      resto -= usa;
      pasos.push(usa
        ? `<li>${m.tipo === 'deuda' ? 'Págale a' : 'Separa para'} <b>${esc(m.nombre)}</b>: ${clp(usa)}${usa < falta(m) ? ` <span class="mal">(faltan ${clp(falta(m) - usa)})</span>` : ''}</li>`
        : `<li><b>${esc(m.nombre)}</b>: <span class="mal">aún no alcanza (${clp(falta(m))})</span></li>`);
    });
  if (resto) {
    const meta = act.filter(m => m.tipo === 'meta').sort((a, b) => a.prioridad - b.prioridad)[0];
    pasos.push(meta
      ? `<li>Te sobran ${clp(resto)}: puedes guardar ${clp(Math.min(resto, falta(meta)))} en <b>${esc(meta.nombre)}</b></li>`
      : `<li>Te sobran ${clp(resto)}. Crea una meta de ahorro.</li>`);
  }
  $('plan').innerHTML = pasos.join('') || '<li>Anota tu saldo, ingresos y gastos para ver tu plan.</li>';

  // Proyección: cuánto tendrías después de cada fecha
  let proy = datos.saldo;
  $('fechas').innerHTML = act.filter(m => m.fecha && m.tipo !== 'meta')
    .sort((a, b) => orden(a, b) || (b.tipo === 'ingreso') - (a.tipo === 'ingreso'))
    .slice(0, 12).map(m => {
      const entra = m.tipo === 'ingreso';
      proy += entra ? falta(m) : -falta(m);
      let botones;
      if (!m.origen) botones = `<button data-a="pagar">${entra ? 'Ya me llegó' : 'Pagar o abonar'}</button><button class="sec" data-a="editar">Editar</button><button class="sec" data-a="borrar">Borrar</button>`;
      else botones = `<button data-a="neg-pagar">Ya me llegó</button>${m.clase === 'cargo' ? `<button type="button" class="sec" data-extra="${m.id.slice('barberia_c_'.length)}">Editar</button>` : m.origen === 'barberia' ? '<button class="sec" data-a="neg-monto">Cambiar monto</button>' : '<small>La fecha la define el panel de Ginkko</small>'}`;
      return `<li data-id="${m.id}"><div><b>${m.fecha < hoy() ? '<span class="mal">Atrasado</span> · ' : ''}${ver(m.fecha)} · ${entra ? 'Te entra' : 'Tienes que pagar'} ${clp(falta(m))}</b>
        <small>${esc(m.nombre)}</small><small class="${proy < 0 ? 'mal' : ''}">${proy < 0 ? 'Te faltarían ' + clp(-proy) : 'Después te quedarían ' + clp(proy)}</small></div><div class="acc">${botones}</div></li>`;
    }).join('') || '<li>No hay fechas pendientes.</li>';

  const verbo = { ingreso: 'Recibido', gasto: 'Pagar', deuda: 'Abonar', meta: 'Guardar' };
  $('lista').innerHTML = todos.filter(m => filtro === 'listo' ? falta(m) <= 0 : m.tipo === filtro && falta(m) > 0)
    .sort(orden).map(m => `<li data-id="${m.id}"><div><b>${esc(m.nombre)}</b>
      <small>${clp(falta(m))} de ${clp(m.monto)}. ${ver(m.fecha)}. Prioridad ${PRI[m.prioridad]}${m.mensual ? '. Mensual' : ''}${m.origen ? `. Sincronizado con ${esc(Sync.NEGOCIOS[m.origen].nombre)}` : ''}</small></div>
      <div class="acc">${m.origen
        ? `${falta(m) > 0 ? '<button data-a="neg-pagar">Recibido</button>' : ''}${m.clase === 'mensual' && m.origen === 'barberia' ? '<button class="sec" data-a="neg-monto">Cambiar monto</button>' : ''}${m.clase === 'cargo' && falta(m) > 0 ? '<button class="sec" data-a="neg-borrar">Borrar cobro</button>' : ''}`
        : `${falta(m) > 0 ? `<button data-a="pagar">${verbo[m.tipo]}</button>` : ''}<button class="sec" data-a="editar">Editar</button><button class="sec" data-a="borrar">Borrar</button>`}</div></li>`)
    .join('') || '<li>Nada por aquí todavía.</li>';
  document.querySelectorAll('#filtros button').forEach(b => b.classList.toggle('on', b.dataset.f === filtro));
  pintarVistas();
  if (window.pintarExtras) pintarExtras();
}

$('filtros').onclick = e => {
  if (e.target.dataset.f) { filtro = e.target.dataset.f; pintar(); }
};

function limpiar() {
  editando = null;
  $('nuevo').reset();
  $('titulo').textContent = 'Anotar';
  $('cancelar').hidden = true;
}
$('cancelar').onclick = limpiar;

$('nuevo').onsubmit = e => {
  e.preventDefault();
  const m = {
    tipo: $('tipo').value, nombre: $('nombre').value.trim(), monto: Math.round(+$('monto').value),
    fecha: $('fecha').value, prioridad: +$('prioridad').value, mensual: $('mensual').checked
  };
  if (m.mensual && !m.fecha) return alert('Ponle una fecha para que se repita cada mes.');
  if ((m.tipo === 'gasto' || m.tipo === 'deuda') && m.fecha && m.fecha !== datos.movs[editando]?.fecha) {
    const id = editando || '_nuevo';
    const min = Reglas.calcular(datos.saldo, { ...datos.movs, [id]: { ...datos.movs[id], ...m } }, hoy(), datos.config).desde[id];
    if (min === null) return alert('Bloqueado: no hay saldo ni ingresos con fecha que cubran este pago.');
    if (min && m.fecha < min) return alert('Bloqueado: el dinero para cubrirlo entra el ' + ver(min) + '.');
  }
  filtro = m.tipo;
  (editando ? ref.child('movs/' + editando).update(m) : ref.child('movs').push(m)).catch(fallo);
  limpiar();
};

function mesSiguiente(f, dia) {
  const [a, m] = f.split('-').map(Number);
  return iso(new Date(a, m, Math.min(dia, new Date(a, m + 1, 0).getDate())));
}

const clickLista = e => {
  const a = e.target.dataset.a;
  if (!a) return;
  const id = e.target.closest('li').dataset.id, m = datos.movs[id];
  if (a.startsWith('neg-')) {
    const accion = a.slice(4);
    const extra = accion === 'monto' ? prompt('Nueva mensualidad de la barbería (CLP, sin puntos)', m.monto) : null;
    if (accion === 'monto' && extra === null) return;
    Sync.planear(m.origen, id, accion, extra)
      .then(p => confirm(p.texto) && p.ejecutar())
      .catch(fallo);
    return;
  }
  if (a === 'borrar') {
    if (confirm(`¿Borrar "${m.nombre}"? Tu saldo no cambia.`)) ref.child('movs/' + id).remove().catch(fallo);
  } else if (a === 'editar') {
    editando = id;
    ['tipo', 'nombre', 'monto', 'fecha', 'prioridad'].forEach(k => $(k).value = m[k]);
    $('mensual').checked = m.mensual;
    $('titulo').textContent = 'Editar';
    $('cancelar').hidden = false;
    $('nuevo').scrollIntoView();
  } else {
    const n = Math.round(+prompt('¿Cuánto? (CLP, sin puntos)', falta(m)));
    if (!(n > 0)) return;
    if (m.tipo !== 'ingreso' && n > datos.saldo) return alert('No alcanza: tienes ' + clp(datos.saldo) + '.');
    const antesQue = lista().find(x => Reglas.esPrimero(x) && falta(x) > 0);
    if (m.tipo !== 'ingreso' && antesQue && antesQue.id !== id && !confirm(`Aún debes ${clp(falta(antesQue))} a ${antesQue.nombre}. ¿Seguir de todos modos?`)) return;
    const nuevoId = ref.child('movs').push().key;
    // Transacción: saldo y movimiento cambian juntos
    ref.transaction(d => {
      const x = d && d.movs && d.movs[id];
      if (!x) return d;
      const antes = falta(x);
      if (antes <= 0) return d;
      const monto = x.tipo === 'ingreso' ? n : Math.min(n, antes);
      if (x.tipo !== 'ingreso' && monto > (d.saldo || 0)) return;
      d.saldo = (d.saldo || 0) + (x.tipo === 'ingreso' ? monto : -monto);
      x.pagado = (x.pagado || 0) + monto;
      if (falta(x) <= 0 && x.mensual && !x.repetido) {
        x.repetido = true;
        const dia = x.dia || +x.fecha.slice(8);
        d.movs[nuevoId] = { ...x, dia, pagado: 0, repetido: false, fecha: mesSiguiente(x.fecha, dia) };
      }
      return d;
    }).catch(fallo);
  }
};

['fechas', 'lista', 'pend-barberia', 'pend-ginkko'].forEach(i => $(i).onclick = clickLista);

$('ajustar').onclick = () => {
  const t = prompt('¿Cuánta plata tienes realmente ahora? (sin puntos)', datos.saldo);
  if (t !== null && t.trim() !== '' && Number.isFinite(+t)) ref.child('saldo').set(Math.round(+t)).catch(fallo);
};

$('respaldo').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' }));
  a.download = `mi-plata-${hoy()}.json`;
  a.click();
};


// ---------- Vistas por negocio (cada una con su tema) ----------
const TEMAS = { palma: '#050a18', barberia: '#0a0a0a', ginkko: '#0b1a12' };
let estado = {};
function ir(v) {
  if (!TEMAS[v]) v = 'palma';
  document.body.dataset.t = v;
  document.querySelectorAll('.vista').forEach(s => s.hidden = s.dataset.v !== v);
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.ir === v));
  document.querySelector('meta[name=theme-color]').content = TEMAS[v];
  history.replaceState(null, '', '#' + v);
  scrollTo(0, 0);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-ir]'); if (b) ir(b.dataset.ir); });

const accNeg = m => `${falta(m) > 0 ? '<button data-a="neg-pagar">Recibido</button>' : ''}${m.clase === 'mensual' && m.origen === 'barberia' ? '<button class="sec" data-a="neg-monto">Cambiar monto</button>' : ''}${m.clase === 'cargo' && falta(m) > 0 ? '<button class="sec" data-a="neg-borrar">Borrar cobro</button>' : ''}`;
const sumar = (l, f) => l.reduce((s, m) => s + f(m), 0);

function pintarVistas() {
  const todos = lista(), mes = hoy().slice(0, 7);
  Object.keys(Sync.NEGOCIOS).forEach(id => {
    const mios = todos.filter(m => m.origen === id);
    const pend = mios.filter(m => falta(m) > 0).sort(orden);
    const hecho = mios.filter(m => falta(m) <= 0).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const prox = pend.find(m => m.fecha);
    $('total-' + id).textContent = clp(sumar(pend, falta));
    $('stats-' + id).innerHTML = [
      ['Próximo vencimiento', prox ? ver(prox.fecha) + (prox.fecha < hoy() ? ' · atrasado' : '') : 'Sin pendientes'],
      ['Recibido este mes', clp(sumar(mios.filter(m => (m.fechaPago || m.fecha || '').startsWith(mes)), m => m.pagado || 0))],
      ['Recibido en total', clp(sumar(mios, m => m.pagado || 0))]
    ].map(([t, v]) => `<div><small>${t}</small><b>${v}</b></div>`).join('');
    $('pend-' + id).innerHTML = pend.map(m => `<li data-id="${m.id}"><div><b>${esc(m.nombre)}</b><small>${clp(falta(m))} · vence ${ver(m.fecha)}</small></div><div class="acc">${accNeg(m)}</div></li>`).join('') || '<li class="vacio">Todo al día. No hay cobros pendientes.</li>';
    $('hist-' + id).innerHTML = hecho.slice(0, 15).map(m => `<li><div><b>${esc(m.nombre)}</b><small>${ver(m.fecha)}</small></div><b class="ok">+${clp(m.pagado || m.monto)}</b></li>`).join('') || '<li class="vacio">Aún no hay pagos registrados.</li>';
  });
  pintarTarjetas();
}

function pintarTarjetas() {
  const todos = lista(), logo = { barberia: 'james', ginkko: 'ginkko-hoja' };
  $('tarjetas').innerHTML = Object.entries(Sync.NEGOCIOS).map(([id, n]) => {
    const pend = todos.filter(m => m.origen === id && falta(m) > 0).sort(orden), prox = pend.find(m => m.fecha), e = estado[id] || {};
    return `<button class="tarjeta" data-ir="${id}"><img src="${logo[id]}.webp" alt=""><span><b>${esc(n.nombre)}</b><small>${prox ? 'Próximo cobro ' + ver(prox.fecha) : 'Sin cobros pendientes'}</small></span><span class="monto"><small>Por cobrar</small><b>${clp(sumar(pend, falta))}</b></span><i class="punto ${e.conectado ? 'on' : ''}" title="${e.conectado ? 'Conectado' : 'Sin conectar'}"></i></button>`;
  }).join('');
}

function pintarNegocios(est) {
  estado = est;
  Object.keys(Sync.NEGOCIOS).forEach(id => {
    const e = est[id] || {};
    $('chip-' + id).className = 'chip' + (e.conectado ? ' on' : '');
    $('chip-' + id).textContent = e.conectado ? 'Sincronizado en tiempo real' : 'Sin conectar';
    $('con-' + id).innerHTML = e.conectado
      ? `<small>Conectado como ${esc(e.correo || '')}${e.ultima ? '. Última sincronización ' + e.ultima.toLocaleTimeString('es-CL') : ''}</small>
         ${e.aviso ? `<small class="mal">${esc(e.aviso)}</small>` : ''}
         <div class="acc"><button class="sec" data-n="${id}" data-a="salir">Desconectar</button></div>`
      : `<form data-n="${id}" class="campos"><input type="password" placeholder="Clave de ${esc(Sync.CORREO)}" autocomplete="current-password" required><button>Conectar</button></form>
         ${e.error ? `<small class="mal">${esc(e.error)}</small>` : ''}`;
  });
  pintarTarjetas();
}
$('app').addEventListener('submit', e => {
  const f = e.target, n = f.dataset.n;
  if (!n) return;
  e.preventDefault();
  Sync.conectar(n, f.querySelector('input').value).catch(fallo);
});
$('app').addEventListener('click', e => { if (e.target.dataset.a === 'salir' && e.target.dataset.n) Sync.desconectar(e.target.dataset.n); });
Sync.iniciar(pintarNegocios);

$('cobro').onsubmit = e => {
  e.preventDefault();
  Sync.agregarCobro($('cobroNombre').value.trim(), $('cobroMonto').value, $('cobroFecha').value)
    .then(() => $('cobro').reset()).catch(fallo);
};
ir(location.hash.slice(1));
