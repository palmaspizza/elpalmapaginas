// Reglas puras: compromisos, cerrojo de gasto y fechas. No escribe en Firebase.
const Reglas = (() => {
  const CFG = { conDeuda: 25, sinDeuda: 40, primero: 'alberto' };
  const falta = m => Math.max(m.monto - (m.pagado || 0), 0);
  const esPrimero = m => m.tipo === 'deuda' && (m.nombre || '').toLowerCase().includes(CFG.primero);
  // Cubre cada obligación con el saldo y luego con los ingresos por fecha
  function calcular(saldo, movs, hoy, cfg = {}) {
    const act = Object.entries(movs).map(([id, m]) => ({ id, ...m })).filter(m => falta(m) > 0);
    const obl = act.filter(m => m.tipo === 'deuda' || m.tipo === 'gasto').sort((a, b) =>
      esPrimero(b) - esPrimero(a) || a.prioridad - b.prioridad || (a.fecha || '9999').localeCompare(b.fecha || '9999'));
    const fuentes = [{ id: 'saldo', fecha: hoy, resto: Math.max(saldo, 0) }].concat(
      act.filter(m => m.tipo === 'ingreso')
        .map(m => ({ id: m.id, nombre: m.nombre, total: falta(m), resto: falta(m), fecha: m.fecha ? (m.fecha < hoy ? hoy : m.fecha) : '9999' }))
        .sort((a, b) => a.fecha.localeCompare(b.fecha)));
    const desde = {};
    obl.forEach(o => {
      let pend = falta(o), fecha = hoy;
      for (const f of fuentes) {
        const usa = Math.min(pend, f.resto);
        if (!usa) continue;
        f.resto -= usa; pend -= usa; fecha = f.fecha;
        if (!pend) break;
      }
      desde[o.id] = pend || fecha === '9999' ? null : fecha; // null = sin dinero confirmado
    });
    const comprometido = obl.reduce((s, m) => s + falta(m), 0);
    const hayDeuda = obl.some(m => m.tipo === 'deuda');
    const tope = hayDeuda ? 25 : 40;
    const pct = Math.min(Math.max(Number((hayDeuda ? cfg.conDeuda : cfg.sinDeuda) ?? tope) || 0, 0), tope);
    const ingresos = fuentes.slice(1);
    const libre = ingresos.reduce((s, f) => s + f.resto, 0);
    return { comprometido, disponible: Math.max(saldo - comprometido, 0), hayDeuda, pct, libre,
      limite: Math.floor(libre * pct / 100), excluidos: ingresos.filter(f => !f.resto), desde };
  }
  return { CFG, calcular, esPrimero, falta };
})();
if (typeof module !== 'undefined') module.exports = Reglas;
