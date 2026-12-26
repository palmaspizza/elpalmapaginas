// Módulo Pagos Extras, cerrojo y diagnóstico (usa datos, ref, Sync y Reglas)
(() => {
  document.querySelector('#tarjetas').insertAdjacentHTML('afterend', `
  <section class="caja"><h2>Dinero y cerrojo de gasto</h2><div id="cerrojo"></div>
    <div class="acc"><button type="button" class="sec" id="pcts">Cambiar porcentajes</button></div></section>
  <form id="extra" class="caja"><h2>Pagos extras</h2><div class="campos">
    <select id="xCli" aria-label="Cliente"><option value="james">Barbería James</option><option value="ginkko">Ginkko</option><option value="local">Local</option></select>
    <input id="xNom" placeholder="Concepto" required maxlength="80">
    <input id="xMonto" type="number" min="1" placeholder="Monto $" required>
    <input id="xFecha" type="date" aria-label="Fecha" required>
    <label><input id="xPag" type="checkbox"> Pagado</label>
    <button>Guardar extra</button><button type="reset" class="sec">Limpiar</button></div>
    <small>Los de James se guardan en su panel. Los de Ginkko y Local quedan solo en Mi plata.</small>
    <ul id="xLista"></ul></form>
  <details class="caja"><summary>Diagnóstico</summary><button type="button" class="sec" id="diag">Ejecutar pruebas</button><ul id="diagOut"></ul></details>`);

  let edit = null;
  const cli = { james: 'James', ginkko: 'Ginkko', local: 'Local' };
  const todos = () => {
    const james = (Sync.cargos() || []).map(([id, c]) => ({ id, cliente: 'james', nombre: c.descripcion || 'Servicio extra', monto: Number(c.monto) || 0, fecha: c.fechaLimite || '', pag: c.estado === 'pagado' }));
    const mios = Object.entries(datos.movs).filter(([, m]) => m.extra).map(([id, m]) => ({ id, cliente: m.cliente, nombre: m.nombre, monto: m.monto, fecha: m.fecha, pag: Reglas.falta(m) === 0, parcial: m.pagado || 0 }));
    return james.concat(mios);
  };

  window.pintarExtras = () => {
    const r = Reglas.calcular(datos.saldo, datos.movs, hoy(), datos.config);
    $('cerrojo').innerHTML = `<p>Comprometido: <b>${clp(r.comprometido)}</b> · Disponible: <b>${clp(r.disponible)}</b></p>
      <p>Puedes gastar libre hasta <b>${clp(r.limite)}</b> (${r.pct}% de ${clp(r.libre)} no comprometidos, ${r.hayDeuda ? 'con' : 'sin'} deudas).</p>
      <small>Excluidos por estar 100% asignados: ${r.excluidos.map(f => `${esc(f.nombre)} (${clp(f.total)})`).join(', ') || 'ninguno'}</small>`;
    const meta = Object.values(datos.movs).filter(m => m.tipo === 'meta' && Reglas.falta(m) > 0).sort((a, b) => a.prioridad - b.prioridad)[0];
    const guarda = r.libre - r.limite;
    $('cerrojo').insertAdjacentHTML('beforeend', `<p>Para ahorrar: <b>${clp(guarda)}</b>${guarda ? (meta ? ' en ' + esc(meta.nombre) : '. Crea una meta de ahorro') : ''} (lo que queda libre después de tu límite de gasto, cuando te llegue).</p>`);
    const riesgo = Object.entries(datos.movs).filter(([id, m]) => id in r.desde && m.fecha && (r.desde[id] === null || r.desde[id] > m.fecha));
    $('cerrojo').insertAdjacentHTML('beforeend', riesgo.map(([id, m]) => `<small class="mal">Revisa ${esc(m.nombre)} (${ver(m.fecha)}): ${r.desde[id] ? 'el dinero entra el ' + ver(r.desde[id]) : 'no hay dinero que lo cubra'}</small>`).join(''));
    $('xLista').innerHTML = (Sync.cargos() ? '' : '<li class="vacio">Conecta la barbería para ver sus extras.</li>') +
      todos().map(x => `<li data-x="${x.id}" data-c="${x.cliente}"><div><b>${esc(x.nombre)}</b><small>${cli[x.cliente]} · ${clp(x.monto)} · ${ver(x.fecha)} · ${x.pag ? 'Pagado' : 'Pendiente'}</small></div>
      <div class="acc"><button type="button" data-o="marca">${x.pag ? 'Desmarcar' : 'Marcar pagado'}</button><button type="button" class="sec" data-o="editar">Editar</button><button type="button" class="sec" data-o="borrar">Eliminar</button></div></li>`).join('');
  };

  // Extras propios: el saldo cambia en la misma transacción
  const local = (id, nuevo) => ref.transaction(d => {
    if (!d) return d;
    d.movs = d.movs || {};
    const antes = d.movs[id], cobrado = antes ? antes.pagado || 0 : 0;
    const ahora = nuevo ? nuevo.pagado : 0;
    d.saldo = (d.saldo || 0) + ahora - cobrado;
    if (nuevo) d.movs[id] = { ...antes, ...nuevo }; else delete d.movs[id];
    return d;
  });
  const guardar = (cliente, id, x) => cliente === 'james' ? Sync.guardarExtra(id, x)
    : local(id || ref.child('movs').push().key, { tipo: 'ingreso', extra: true, cliente, nombre: x.nombre, monto: x.monto, fecha: x.fecha, prioridad: 2, mensual: false, pagado: x.pag ? x.monto : 0 });

  $('extra').onreset = () => { edit = null; $('xCli').disabled = false; };
  $('extra').onsubmit = async e => {
    e.preventDefault();
    const x = { nombre: $('xNom').value.trim(), monto: Math.round(+$('xMonto').value), fecha: $('xFecha').value, pag: $('xPag').checked };
    const b = e.submitter; b.disabled = true;
    try { await guardar($('xCli').value, edit, x); $('extra').reset(); }
    catch (err) { fallo(err); }
    finally { b.disabled = false; }
  };
  $('xLista').onclick = async e => {
    const o = e.target.dataset.o;
    if (!o) return;
    const li = e.target.closest('li'), x = todos().find(v => v.id === li.dataset.x && v.cliente === li.dataset.c);
    if (!x) return;
    if (o === 'editar') {
      edit = x.id;
      $('xCli').value = x.cliente; $('xCli').disabled = true; $('xNom').value = x.nombre;
      $('xMonto').value = x.monto; $('xFecha').value = x.fecha; $('xPag').checked = x.pag;
      return $('extra').scrollIntoView();
    }
    if (!confirm(`${e.target.textContent}: "${x.nombre}" (${clp(x.monto)})?`)) return;
    e.target.disabled = true;
    try {
      if (o === 'marca') await guardar(x.cliente, x.id, { ...x, pag: !x.pag });
      else await (x.cliente === 'james' ? Sync.borrarExtra(x.id) : local(x.id, null));
    } catch (err) { fallo(err); e.target.disabled = false; }
  };

  $('fechas').addEventListener('click', e => {
    const id = e.target.dataset.extra;
    if (id) document.querySelector(`#xLista li[data-x="${id}"][data-c="james"] [data-o="editar"]`)?.click();
  });

  $('pcts').onclick = () => {
    const a = prompt('% máximo CON deudas (0 a 25)', datos.config.conDeuda ?? 25), b = a !== null && prompt('% máximo SIN deudas (0 a 40)', datos.config.sinDeuda ?? 40);
    if (a === null || b === null || !(+a >= 0 && +a <= 25 && +b >= 0 && +b <= 40)) return;
    ref.child('config').set({ conDeuda: +a, sinDeuda: +b }).catch(fallo);
  };

  $('diag').onclick = async () => {
    const out = [], ok = (t, v) => out.push(`<li>${v ? '✅' : '❌'} ${t}</li>`);
    const m = (tipo, monto, fecha, nombre = tipo) => ({ tipo, monto, fecha, nombre, prioridad: 1 });
    const plan = { a: m('ingreso', 10000, '2027-01-05'), b: m('ingreso', 40000, '2027-01-10'), c: m('deuda', 12000, '', 'Alberto'), d: m('deuda', 38000, '', 'Papá') };
    const r = Reglas.calcular(0, plan, '2027-01-01');
    ok('Cerrojo: ingresos 100% comprometidos dan $0 libre', r.limite === 0 && r.excluidos.length === 2);
    ok('Bloqueo: Alberto se cubre recién el 10/01', r.desde.c === '2027-01-10');
    ok('Abono extra recalcula (Alberto pagado)', Reglas.calcular(0, { ...plan, c: { ...plan.c, pagado: 12000 } }, '2027-01-01').libre === 12000);
    ok('Sin deudas usa 40%', Reglas.calcular(0, { a: plan.a }, '2027-01-01').limite === 4000);
    try { ok('Tu base: conectada', (await firebase.database().ref('.info/connected').once('value')).val()); } catch (e) { ok('Tu base: ' + esc(e.message), false); }
    for (const [n, t] of await Sync.diagnostico()) ok(n, t);
    $('diagOut').innerHTML = out.join('');
  };
  // Sin conexión no se escribe nada (tampoco en tu base)
  let online = false;
  firebase.database().ref('.info/connected').on('value', s => { online = s.val() === true; });
  ['click', 'submit'].forEach(tipo => $('app').addEventListener(tipo, e => {
    const escribe = tipo === 'submit' || e.target.matches('[data-a="pagar"],[data-a="borrar"],[data-o="marca"],[data-o="borrar"],#ajustar,#pcts');
    if (escribe && !online) { e.preventDefault(); e.stopPropagation(); alert('Sin conexión: no se guardó nada. Intenta de nuevo cuando vuelva internet.'); }
  }, true));
  Sync.alCambiar(pintarExtras);
  pintarExtras();
})();
