'use strict';
/*
 * Arrecife al Volante en línea: RETO de puntuación. Todos conducen a la vez, cada uno en su móvil, la misma misión
 * con los mismos peligros (la semilla la pone el servidor) y el mismo coche. Cuando todos han terminado, gana quien más puntos tiene.
 * Sin máquina: si alguien se desconecta se le espera hasta el límite de tiempo del reto.
 * Las puntuaciones las calcula cada móvil con el mismo motor (motores/arrecife/arrecife.js); el servidor comprueba que sean
 * posibles (tope de puntos de la misión y tiempo mínimo para llegar), pero no repite la partida: es un reto entre amigos.
 */
const crypto = require('crypto');
const A = require('../../motores/arrecife/arrecife.js');
const id = 'arrecife';
const min = 2, max = 6;
const sinMaquina = true;
const revancha = true;
const LIMITE_MS = +process.env.ARRECIFE_LIMITE_MS || 12 * 60 * 1000;      // tiempo máximo del reto
const SIN_TIEMPO = process.env.ARRECIFE_SIN_TIEMPO === '1';               // solo pruebas: no exige el tiempo mínimo
// el coche del reto es igual para todos (el mismo que pone la app): su velocidad punta marca el tiempo mínimo
const COCHE_RETO = { motor: 2, frenos: 2, ruedas: 2, amortig: 2, chapa: 2 };
const VMAX = A.params(COCHE_RETO).vmax;

function opciones(o) {
  o = o || {};
  return { mision: A.porId(o.mision) ? o.mision : A.MISIONES[0].id };
}
function iniciar(sala) {
  const res = {};
  sala.asientos.forEach(a => { res[a.id] = { puntos: 0, avance: 0, fin: false, tfin: null }; });
  return { seed: crypto.randomInt(1, 2 ** 31 - 1), mision: sala.opciones.mision, empezo: Date.now(), limite: Date.now() + LIMITE_MS,
    ids: sala.asientos.map(a => a.id), nombres: sala.asientos.map(a => a.nombre), res, id: sala.codigo + '-' + Date.now().toString(36), terminado: false };
}
const terminada = g => g.terminado || g.ids.every(i => g.res[i].fin);
const turnoDe = () => null;

function jugada(g, pid, a) {
  const r = g.res[pid];
  if (!r) return 'No estás en este reto';
  if (!a || typeof a !== 'object') return 'Jugada no válida';
  if (a.tipo === 'revancha') return null;
  if (g.terminado || r.fin) return 'Tu partida ya ha terminado';
  if (a.tipo !== 'progreso' && a.tipo !== 'fin') return 'Jugada no válida';
  const puntos = Math.floor(+a.puntos), avance = Math.floor(+a.avance);
  if (!Number.isFinite(puntos) || puntos < 0 || puntos > 999999 || !Number.isFinite(avance) || avance < 0 || avance > 100) return 'Puntuación no válida';
  if (a.tipo === 'progreso' && (puntos !== 0 || avance > 99)) return 'Jugada no válida';
  if (avance < r.avance) return 'No puedes ir hacia atrás';
  const m = A.porId(g.mision), seg = (Date.now() - g.empezo) / 1000;
  // no se puede recorrer más calle de la que da el coche a toda velocidad (con 3 s de cuenta atrás y un margen)
  if (!SIN_TIEMPO && avance > 0 && m.len * avance / 100 > (Math.max(0, seg - 3) + 2) * VMAX) return 'Puntuación imposible para ese tiempo';
  if (puntos > A.maxPuntos(g.mision)) return 'Puntuación imposible para esa misión';
  if (a.tipo === 'fin' && puntos > 0 && avance < 100) {
    // sin llegar a la meta solo se puntúan las monedas
    const monedas = Math.round(m.d.monedas * m.len / 300) * 5;
    if (puntos > monedas * 10) return 'Puntuación imposible sin llegar a la meta';
  }
  r.avance = avance;
  if (a.tipo === 'fin') { r.puntos = puntos; r.fin = true; r.tfin = Date.now(); }
  return null;
}
const pasoAuto = () => {};
const esperaListos = () => false;
const siguienteMano = () => false;

// Reloj del reto: al llegar al límite, termina para todos con lo que lleven
const reloj = g => (g.terminado || terminada(g) ? null : Math.max(0, g.limite - Date.now()));
function alVencer(g) {
  if (g.terminado || Date.now() < g.limite) return false;
  g.terminado = true; g.ids.forEach(i => { const r = g.res[i]; if (!r.fin) { r.fin = true; r.tfin = Date.now(); } });
  return true;
}
function alSalir(g, pid) { const r = g.res[pid]; if (r && !r.fin) { r.fin = true; r.tfin = Date.now(); } }

function orden(g) {                                  // posiciones: más puntos primero; a igualdad, quien llegó más lejos y antes
  return g.ids.map((_, k) => k).sort((a, b) => {
    const ra = g.res[g.ids[a]], rb = g.res[g.ids[b]];
    return rb.puntos - ra.puntos || rb.avance - ra.avance || (ra.tfin || Infinity) - (rb.tfin || Infinity) || a - b;
  });
}
function vista(g, yoPid) {
  const yo = g.ids.indexOf(yoPid);
  const v = { yo: yo >= 0 ? yo : null, seed: g.seed, mision: g.mision, empezo: g.empezo, ahora: Date.now(), limite: g.limite, ids: g.ids.slice(), nombres: g.nombres.slice(),
    res: g.ids.map(i => ({ puntos: g.res[i].puntos, avance: g.res[i].avance, fin: g.res[i].fin })), turnoSilla: null, fase: terminada(g) ? 'fin' : 'jugando' };
  if (terminada(g)) { const o = orden(g); v.orden = o; v.partida = { id: g.id, created: g.empezo, nombres: g.nombres.slice(), bots: g.ids.map(() => false), orden: o, puntos: g.ids.map(i => g.res[i].puntos), avances: g.ids.map(i => g.res[i].avance) }; }
  return v;
}

module.exports = { id, min, max, sinMaquina, revancha, opciones, iniciar, turnoDe, jugada, pasoAuto, esperaListos, siguienteMano, vista, terminada, reloj, alVencer, alSalir };
