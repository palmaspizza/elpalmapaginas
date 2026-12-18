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
const hoy = () => iso(new Date());
const ver = f => f ? f.split('-').reverse().join('/') : 'sin fecha';
const falta = m => m.monto - (m.pagado || 0);
const PRI = { 1: 'Alta', 2: 'Media', 3: 'Baja' };
let ref, datos = { saldo: 0, movs: {}, sync: {} }, filtro = 'ingreso', editando = null;

const fallo = e => alert('No se pudo completar: ' + e.message);

firebase.auth().onAuthStateChanged(u => {
  if (ref) ref.off();
  $('login').hidden = !!u;
  $('app').hidden = !u;
  datos = { saldo: 0, movs: {}, sync: {} };
  pintar();
  if (!u) { Sync.apagar(); return; }
  ref = firebase.database().ref('finanzas/' + u.uid);
  ref.on('value', s => {
    const v = s.val() || {};
    datos = { saldo: v.saldo || 0, movs: v.movs || {}, sync: v.sync || {} };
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
  $('resumen').innerHTML = [['Por recibir', suma('ingreso')], ['Gastos pendientes', suma('gasto')], ['Debes', suma('deuda')], ['Ahorrado', ahorrado]]
    .map(([t, n]) => `<div><small>${t}</small><b>${clp(n)}</b></div>`).join('');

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

  // Proyección: saldo estimado después de cada fecha
  let proy = datos.saldo;
  $('fechas').innerHTML = act.filter(m => m.fecha && m.tipo !== 'meta')
    .sort((a, b) => orden(a, b) || (b.tipo === 'ingreso') - (a.tipo === 'ingreso'))
    .slice(0, 12).map(m => {
      const entra = m.tipo === 'ingreso';
      proy += entra ? falta(m) : -falta(m);
      return `<li>${ver(m.fecha)}${m.fecha < hoy() ? ' <span class="mal">atrasado</span>' : ''}: ${esc(m.nombre)} <b>${entra ? '+' : '-'}${clp(falta(m))}</b><small class="${proy < 0 ? 'mal' : ''}">Quedarías con ${clp(proy)}</small></li>`;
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
  filtro = m.tipo;
  (editando ? ref.child('movs/' + editando).update(m) : ref.child('movs').push(m)).catch(fallo);
  limpiar();
};

function mesSiguiente(f, dia) {
  const [a, m] = f.split('-').map(Number);
  return iso(new Date(a, m, Math.min(dia, new Date(a, m + 1, 0).getDate())));
}

$('lista').onclick = e => {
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
    const nuevoId = ref.child('movs').push().key;
    // Transacción: saldo y movimiento cambian juntos
    ref.transaction(d => {
      const x = d && d.movs && d.movs[id];
      if (!x) return d;
      const antes = falta(x);
      if (antes <= 0) return d;
      const monto = x.tipo === 'ingreso' ? n : Math.min(n, antes);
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


// ---------- Negocios conectados ----------
function pintarNegocios(est) {
  $('negocios').innerHTML = Object.entries(Sync.NEGOCIOS).map(([id, n]) => {
    const e = est[id] || {};
    const cuerpo = e.conectado
      ? `<small>Conectado como ${esc(e.correo || '')}${e.ultima ? '. Última sincronización ' + e.ultima.toLocaleTimeString('es-CL') : '. Sincronizado en tiempo real'}</small>
         ${e.aviso ? `<small class="mal">${esc(e.aviso)}</small>` : ''}
         <button class="sec" data-n="${id}" data-a="salir">Desconectar</button>`
      : `<form data-n="${id}" class="campos"><input type="password" placeholder="Clave de ${esc(Sync.CORREO)}" autocomplete="current-password" required><button>Conectar</button></form>
         ${e.error ? `<small class="mal">${esc(e.error)}</small>` : ''}`;
    return `<li><div><b>${esc(n.nombre)}</b></div><div>${cuerpo}</div></li>`;
  }).join('');
}
$('negocios').onsubmit = e => {
  e.preventDefault();
  const f = e.target, n = f.dataset.n, clave = f.querySelector('input').value;
  Sync.conectar(n, clave).catch(fallo);
};
$('negocios').onclick = e => { if (e.target.dataset.a === 'salir') Sync.desconectar(e.target.dataset.n); };
Sync.iniciar(pintarNegocios);

$('cobro').onsubmit = e => {
  e.preventDefault();
  Sync.agregarCobro($('cobroNombre').value.trim(), $('cobroMonto').value, $('cobroFecha').value)
    .then(() => $('cobro').reset()).catch(fallo);
};
