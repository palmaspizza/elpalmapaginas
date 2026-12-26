// Sincronización de pagos: los paneles de los negocios son la fuente de verdad.
// Mi plata solo LEE de ellos (con tu cuenta de desarrollador) y escribe en TU base.
// Los negocios no tienen ninguna conexión con tu base de datos.
const Sync = (() => {
  const CORREO = 'palmacodes@palmacodes.cl';
  const MONTO_GINKKO = 25000; // el panel de Ginkko no guarda el monto, solo lo muestra
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const NEGOCIOS = {
    barberia: {
      nombre: 'Barbería',
      config: {
        apiKey: 'AIzaSyBHLlV9HDfa1v-Uz4YVcbt3vQGByhNFYus',
        authDomain: 'jeisonstyle-1530f.firebaseapp.com',
        databaseURL: 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com',
        projectId: 'jeisonstyle-1530f',
        appId: '1:40159402096:web:d54b2d9a2dd990c1203cb5'
      },
      rutas: { cfg: 'config/asistente', pagos: 'config/asistente_pagos', cargos: 'config/asistente_cargos' },
      // Convierte lo que dice el panel en: cosas pendientes de cobro + pagos recibidos
      normalizar(f) {
        const cfg = f.cfg || {}, pendientes = [], pagos = [];
        if (cfg.vencimiento) pendientes.push({ id: 'barberia_mensual', clase: 'mensual', nombre: 'Barbería: mensualidad',
          monto: Math.round(Number(cfg.monto)) || 0, fecha: cfg.vencimiento });
        Object.entries(f.pagos || {}).forEach(([k, p]) => {
          if (p && p.tipo === 'mensualidad') // los "servicio" se cuentan desde el cobro, para no duplicar
            pagos.push({ key: 'p_' + k, id: 'barberia_p_' + k, nombre: 'Barbería: mensualidad', monto: Math.round(Number(p.monto)) || 0, fecha: p.fecha || '' });
        });
        Object.entries(f.cargos || {}).forEach(([k, c]) => {
          if (!c || c.estado === 'eliminado') return;
          const item = { id: 'barberia_c_' + k, clase: 'cargo', nombre: 'Barbería: ' + (c.descripcion || 'servicio extra'),
            monto: Math.round(Number(c.monto)) || 0, fecha: c.fechaLimite || '' };
          if (c.estado === 'pagado') pagos.push({ key: 'c_' + k, ...item, fecha: c.fechaPago || item.fecha });
          else pendientes.push(item);
        });
        return { pendientes, pagos };
      }
    },
    ginkko: {
      nombre: 'Ginkko Paisajismo',
      config: {
        apiKey: 'AIzaSyA2-ryuA2hzg8sMig1PqaRAAAL6hv9tLOQ',
        authDomain: 'garate-78386.firebaseapp.com',
        databaseURL: 'https://garate-78386-default-rtdb.firebaseio.com',
        projectId: 'garate-78386',
        appId: '1:197255768197:web:f24663c800dfafcd9661ec'
      },
      uidEscritura: 'aJ5yS1AuFXSJ3hP0idRTB7geILD2', // las reglas de Ginkko solo dejan registrar pagos a este uid
      rutas: { sus: 'configuracion/suscripcion' },
      normalizar(f) {
        const s = f.sus || {}, pendientes = [], pagos = [];
        const monto = Math.round(Number(s.ultimoPago && s.ultimoPago.monto)) || MONTO_GINKKO;
        if (Number(s.paidUntil) > 0) pendientes.push({ id: 'ginkko_mensual', clase: 'mensual', nombre: 'Ginkko: mensualidad',
          monto, fecha: iso(new Date(Number(s.paidUntil))) });
        Object.entries(s.historial || {}).forEach(([k, h]) => {
          if (h) pagos.push({ key: 'h_' + k, id: 'ginkko_p_' + k, nombre: 'Ginkko: mensualidad',
            monto: Math.round(Number(h.monto)) || monto, fecha: iso(new Date(Number(h.ts) || Date.now())) });
        });
        return { pendientes, pagos };
      }
    }
  };

  // Aplica los cambios sobre una copia de tus datos (d). Devuelve true si algo cambió.
  // Es idempotente: correrla dos veces seguidas no repite nada, y no suma pagos dos veces.
  function aplicar(d, neg, norm) {
    d.movs = d.movs || {};
    d.sync = d.sync || {};
    const s = d.sync[neg] = d.sync[neg] || {};
    s.vistos = s.vistos || {};
    const primera = !s.base; // la primera vez solo se "toma nota": los pagos antiguos no tocan tu saldo
    let cambio = false;
    if (primera) { s.base = true; cambio = true; }

    // Cobro extra desmarcado en el origen: se revierte lo que se había sumado
    norm.pendientes.forEach(p => {
      if (p.clase !== 'cargo') return;
      const key = 'c_' + p.id.slice('barberia_c_'.length), m = d.movs[p.id];
      if (s.vistos[key]) { delete s.vistos[key]; cambio = true; }
      if (m && m.pagado > 0) { d.saldo = (d.saldo || 0) - m.pagado; m.pagado = 0; m.clase = 'cargo'; delete m.fechaPago; cambio = true; }
    });

    // Cobro extra eliminado en el origen: se quita y se descuenta lo que se había sumado
    if (neg === 'barberia') {
      const existen = new Set(norm.pendientes.map(p => p.id).concat(norm.pagos.filter(p => p.key.startsWith('c_')).map(p => p.id)));
      Object.entries(d.movs).forEach(([id, m]) => {
        if (!id.startsWith('barberia_c_') || existen.has(id) || !(m.pagado > 0)) return;
        d.saldo = (d.saldo || 0) - m.pagado;
        delete d.movs[id]; delete s.vistos['c_' + id.slice('barberia_c_'.length)]; cambio = true;
      });
    }

    norm.pagos.forEach(p => {
      const v = d.movs[p.id];
      // Monto de un extra pagado editado en el origen
      if (s.vistos[p.key] && p.key.startsWith('c_') && v && v.pagado > 0 && v.pagado !== p.monto && p.monto > 0) {
        d.saldo = (d.saldo || 0) + p.monto - v.pagado;
        Object.assign(v, { nombre: p.nombre, monto: p.monto, pagado: p.monto }); cambio = true;
      }
      if (s.vistos[p.key]) return;
      s.vistos[p.key] = true; cambio = true;
      if (primera || !(p.monto > 0)) return;
      const m = d.movs[p.id];
      const yaPagado = m ? (m.pagado || 0) : 0;
      if (m) Object.assign(m, { monto: p.monto, pagado: p.monto, fechaPago: p.fecha });
      else d.movs[p.id] = { tipo: 'ingreso', nombre: p.nombre, monto: p.monto, fecha: p.fecha, prioridad: 2, mensual: false, pagado: p.monto, origen: neg };
      d.saldo = (d.saldo || 0) + Math.max(p.monto - yaPagado, 0);
    });

    const vivos = new Set();
    norm.pendientes.forEach(p => {
      if (!(p.monto > 0)) return;
      vivos.add(p.id);
      const m = d.movs[p.id];
      if (!m) {
        d.movs[p.id] = { tipo: 'ingreso', nombre: p.nombre, monto: p.monto, fecha: p.fecha, prioridad: 2, mensual: false, pagado: 0, origen: neg, clase: p.clase };
        cambio = true;
      } else if (!(m.pagado > 0) && (m.nombre !== p.nombre || m.monto !== p.monto || (m.fecha || '') !== p.fecha)) {
        Object.assign(m, { nombre: p.nombre, monto: p.monto, fecha: p.fecha });
        cambio = true;
      }
    });
    // Un cobro extra que el negocio eliminó deja de aparecer (si ya tenía pagos se conserva)
    Object.entries(d.movs).forEach(([id, m]) => {
      if (m && m.origen === neg && m.clase === 'cargo' && !(m.pagado > 0) && !vivos.has(id)) { delete d.movs[id]; cambio = true; }
    });
    return cambio;
  }

  // ---------- Conexión con los negocios ----------
  let ref = null, datos = null, estado = {}, onEstado = () => {}, onCambio = () => {};
  const con = {}; // por negocio: { app, fuente, listo, apagar }

  const clon = o => JSON.parse(JSON.stringify(o || {}));

  function sincronizar(neg) {
    const c = con[neg];
    if (!ref || !datos || !c || !c.listo) return;
    const norm = NEGOCIOS[neg].normalizar(c.fuente);
    // Prueba en una copia; solo toca la base si realmente hay algo que cambiar
    if (!aplicar(clon({ saldo: datos.saldo, movs: datos.movs, sync: datos.sync }), neg, norm)) return;
    ref.transaction(d => {
      d = d || {};
      return aplicar(d, neg, norm) ? d : undefined;
    }).then(() => { estado[neg] = { ...estado[neg], ultima: new Date() }; onEstado(estado); })
      .catch(e => { estado[neg] = { ...estado[neg], error: e.message }; onEstado(estado); });
  }

  function escuchar(neg, user) {
    const n = NEGOCIOS[neg], c = con[neg];
    const claves = Object.keys(n.rutas);
    c.fuente = {}; c.listo = false;
    const vistas = new Set();
    const db = c.app.database();
    const offs = claves.map(k => {
      const r = db.ref(n.rutas[k]);
      const cb = s => { c.fuente[k] = s.val(); vistas.add(k); c.listo = vistas.size === claves.length; sincronizar(neg); onCambio(); };
      r.on('value', cb, e => {
        estado[neg] = { conectado: false, error: 'Esta cuenta no puede leer ' + n.rutas[k] + ' (' + e.code + ')' };
        onEstado(estado);
      });
      return () => r.off('value', cb);
    });
    c.apagar = () => offs.forEach(f => f());
    const aviso = n.uidEscritura && user.uid !== n.uidEscritura
      ? 'Con esta cuenta puedes ver los pagos de Ginkko pero no registrarlos: sus reglas solo dejan escribir a otro usuario.' : null;
    estado[neg] = { conectado: true, correo: user.email, aviso };
    onEstado(estado);
  }

  function preparar(neg) {
    const c = con[neg] = {};
    const nombreApp = 'negocio-' + neg;
    c.app = firebase.apps.find(a => a.name === nombreApp) || firebase.initializeApp(NEGOCIOS[neg].config, nombreApp);
    c.app.database().ref('.info/connected').on('value', s => { c.online = s.val() === true; });
    c.app.auth().onAuthStateChanged(u => {
      if (c.apagar) { c.apagar(); c.apagar = null; }
      if (u) escuchar(neg, u);
      else { c.fuente = {}; c.listo = false; estado[neg] = { conectado: false }; onEstado(estado); onCambio(); }
    });
  }


  // ---------- Acciones: escribir en los negocios (misma lógica que sus paneles) ----------
  const hoyCL = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
  const clp = n => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(n || 0);
  const dias = (a, b) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); };
  const masMes = (s, n) => { const [y, m, d] = s.split('-').map(Number); const ult = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, ult))).toISOString().slice(0, 10); };
  const GP_DIA_COBRO = 29, GP_MIN_DIAS_CICLO = 15, DIA_MS = 864e5;
  const gpFinDeCiclo = (y, m) => new Date(y, m, Math.min(GP_DIA_COBRO, new Date(y, m + 1, 0).getDate()), 23, 59, 59, 0).getTime();
  function gpProximoVencimiento(paidUntil, ahora) {
    const vencida = !(paidUntil > ahora), base = new Date(Math.max(ahora, paidUntil || 0));
    let y = base.getFullYear(), m = base.getMonth();
    const sig = () => { m++; if (m > 11) { m = 0; y++; } };
    let c = gpFinDeCiclo(y, m);
    if (c <= base.getTime()) { sig(); c = gpFinDeCiclo(y, m); }
    if (vencida && (c - ahora) < GP_MIN_DIAS_CICLO * DIA_MS) { sig(); c = gpFinDeCiclo(y, m); }
    return c;
  }
  const conectado = (neg, accionEscribe = true) => {
    const c = con[neg], u = c && c.app.auth().currentUser;
    if (!u) throw new Error('Primero conecta ' + NEGOCIOS[neg].nombre + ' en su pestaña.');
    if (NEGOCIOS[neg].uidEscritura && u.uid !== NEGOCIOS[neg].uidEscritura && accionEscribe)
      throw new Error('Con esta cuenta no puedes registrar pagos en ' + NEGOCIOS[neg].nombre + ' (reglas de Firebase).');
    if (accionEscribe && !c.online) throw new Error('Sin conexión: no se guardó nada.');
    return { db: c.app.database(), uid: u.uid, c };
  };
  const leer = async (db, ruta) => (await db.ref(ruta).once('value')).val();
  const permiso = e => { throw new Error(/permission/i.test((e.code || '') + ' ' + (e.message || '')) ? 'Este negocio no deja escribir con tu cuenta (reglas de Firebase).' : e.message); };

  // Devuelve { texto, ejecutar } para que la pantalla pida confirmación antes de escribir
  async function planear(neg, id, accion, extra) {
    const { db, uid } = conectado(neg);
    const hoy = hoyCL();
    try {
      if (neg === 'barberia') {
        const cfg = await leer(db, 'config/asistente') || {};
        if (accion === 'monto') {
          const monto = Math.round(Number(extra));
          if (!Number.isSafeInteger(monto) || monto <= 0) throw new Error('Monto inválido.');
          return { texto: `Cambiar la mensualidad de la barbería a ${clp(monto)}? No cambia el vencimiento actual.`,
            ejecutar: () => db.ref('config/asistente').update({ monto }).catch(permiso) };
        }
        if (id === 'barberia_mensual') {
          const monto = Number(cfg.monto);
          if (!(monto > 0) || !cfg.vencimiento) throw new Error('La barbería no tiene mensualidad o vencimiento configurados.');
          const base = dias(hoy, cfg.vencimiento) >= 0 ? cfg.vencimiento : hoy; // si paga antes, no pierde días
          const nuevo = masMes(base, 1);
          return { texto: `Registrar mensualidad de la barbería por ${clp(monto)} y extender el bot hasta ${nuevo}?`,
            ejecutar: () => {
              const k = 'mens_' + nuevo, u = {};
              u['config/asistente/activo'] = true; u['config/asistente/vencimiento'] = nuevo; u['config/asistente/ultimoPago'] = hoy;
              u['config/asistente_pagos/' + k] = { tipo: 'mensualidad', fecha: hoy, monto, vencimiento: nuevo };
              return db.ref().update(u).catch(permiso);
            } };
        }
        const key = id.slice('barberia_c_'.length), cargo = await leer(db, 'config/asistente_cargos/' + key);
        if (!cargo || cargo.estado === 'eliminado') throw new Error('Ese cobro ya no existe en la barbería.');
        if (accion === 'pagar') {
          if (cargo.estado === 'pagado') throw new Error('Ese cobro ya está pagado.');
          return { texto: `Marcar como pagado "${cargo.descripcion}" (${clp(cargo.monto)}) en la barbería?`,
            ejecutar: () => {
              const k = 'cargo_' + key, u = {};
              u['config/asistente_cargos/' + key + '/estado'] = 'pagado'; u['config/asistente_cargos/' + key + '/fechaPago'] = hoy; u['config/asistente_cargos/' + key + '/pagoId'] = k;
              u['config/asistente_pagos/' + k] = { tipo: 'servicio', descripcion: cargo.descripcion || 'Servicio extra', fecha: hoy, monto: Number(cargo.monto || 0) };
              return db.ref().update(u).catch(permiso);
            } };
        }
        if (accion === 'borrar') {
          return { texto: `Eliminar el cobro "${cargo.descripcion}" (${clp(cargo.monto)}) de la barbería? Desaparece también de su panel. No afecta el bot.`,
            ejecutar: () => {
              const u = {};
              if (key === 'cuota-unica-noviembre-2026') { u['config/asistente_cargos/' + key + '/estado'] = 'eliminado'; u['config/asistente_cargos/' + key + '/fechaEliminacion'] = hoy; }
              else u['config/asistente_cargos/' + key] = null;
              if (cargo.pagoId) u['config/asistente_pagos/' + cargo.pagoId] = null;
              return db.ref().update(u).catch(permiso);
            } };
        }
      }
      if (neg === 'ginkko' && accion === 'pagar') {
        const actual = Number(await leer(db, 'configuracion/suscripcion/paidUntil')) || 0, ahora = Date.now();
        const nuevo = gpProximoVencimiento(actual, ahora);
        if (nuevo > ahora + 62 * DIA_MS) throw new Error('El próximo ciclo de Ginkko ya está pagado (hasta ' + new Date(actual).toLocaleDateString('es-CL') + ').');
        return { texto: `Registrar pago de Ginkko por ${clp(MONTO_GINKKO)}. Quedará activa hasta el ${new Date(nuevo).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}?`,
          ejecutar: () => {
            const P = 'configuracion/suscripcion', k = 'ciclo_' + nuevo, u = {};
            u[P + '/isPaid'] = true; u[P + '/paidUntil'] = nuevo;
            u[P + '/ultimoPago'] = { ts: ahora, monto: MONTO_GINKKO, registradoPor: uid };
            u[P + '/historial/' + k] = { ts: ahora, monto: MONTO_GINKKO, paidUntil: nuevo, registradoPor: uid };
            return db.ref().update(u).catch(permiso);
          } };
      }
    } catch (e) { if (e.message) throw e; throw new Error('No se pudo leer el negocio.'); }
    throw new Error('Esa acción no existe para ' + NEGOCIOS[neg].nombre + '.');
  }

  async function agregarCobro(descripcion, monto, fechaLimite) {
    const { db } = conectado('barberia');
    monto = Math.round(Number(monto));
    if (!descripcion || !Number.isSafeInteger(monto) || monto <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(fechaLimite)) throw new Error('Completa nombre, monto y fecha límite.');
    await db.ref('config/asistente_cargos').push({ descripcion, monto, fecha: hoyCL(), fechaLimite, estado: 'pendiente' }).catch(permiso);
  }

  // Pagos extras de James: mismos nodos que usa su panel
  async function guardarExtra(key, x) {
    const { db } = conectado('barberia');
    if (!x.nombre || !(x.monto > 0) || !x.fecha) throw new Error('Completa concepto, monto y fecha.');
    const cur = key ? await leer(db, 'config/asistente_cargos/' + key) : null;
    if (key && (!cur || cur.estado === 'eliminado')) throw new Error('Ese cobro ya no existe.');
    key = key || db.ref('config/asistente_cargos').push().key;
    const p = 'config/asistente_cargos/' + key + '/', u = {}, viejo = cur && cur.pagoId;
    const pagoId = x.pag ? viejo || 'cargo_' + key : null;
    const fechaPago = x.pag ? (cur && cur.fechaPago) || hoyCL() : null;
    u[p + 'descripcion'] = x.nombre; u[p + 'monto'] = x.monto; u[p + 'fechaLimite'] = x.fecha;
    u[p + 'fecha'] = (cur && cur.fecha) || hoyCL(); u[p + 'estado'] = x.pag ? 'pagado' : 'pendiente';
    u[p + 'fechaPago'] = fechaPago; u[p + 'pagoId'] = pagoId;
    if (pagoId) u['config/asistente_pagos/' + pagoId] = { tipo: 'servicio', descripcion: x.nombre, fecha: fechaPago, monto: x.monto };
    else if (viejo) u['config/asistente_pagos/' + viejo] = null;
    await db.ref().update(u).catch(permiso);
  }
  async function borrarExtra(key) {
    const p = await planear('barberia', 'barberia_c_' + key, 'borrar');
    await p.ejecutar();
  }
  async function diagnostico() {
    const out = [];
    for (const [id, n] of Object.entries(NEGOCIOS)) {
      const c = con[id], u = c && c.app.auth().currentUser;
      out.push([n.nombre + ': sesión y conexión', !!(u && c.online)]);
      if (!u) continue;
      for (const ruta of Object.values(n.rutas)) {
        try { await leer(c.app.database(), ruta); out.push(['Lee ' + ruta, true]); }
        catch (e) { out.push(['Lee ' + ruta, false]); }
      }
      if (n.uidEscritura) out.push([n.nombre + ': cuenta autorizada a escribir', u.uid === n.uidEscritura]);
      if (datos && c.listo) out.push([n.nombre + ': Mi plata al día (sin escrituras pendientes)', !aplicar(clon(datos), id, n.normalizar(c.fuente))]);
    }
    return out;
  }

  return {
    NEGOCIOS, CORREO, aplicar, planear, agregarCobro, guardarExtra, borrarExtra, diagnostico,
    alCambiar(cb) { onCambio = cb; },
    cargos: () => con.barberia && con.barberia.listo ? Object.entries(con.barberia.fuente.cargos || {}).filter(([, c]) => c && c.estado !== 'eliminado') : null,
    iniciar(cb) { onEstado = cb; Object.keys(NEGOCIOS).forEach(preparar); },
    // app.js avisa cada vez que cambian TUS datos
    datos(nuevaRef, nuevosDatos) { ref = nuevaRef; datos = nuevosDatos; Object.keys(con).forEach(sincronizar); },
    conectar(neg, clave) { return con[neg].app.auth().signInWithEmailAndPassword(CORREO, clave); },
    desconectar(neg) { return con[neg].app.auth().signOut(); },
    apagar() { ref = null; datos = null; }
  };
})();
