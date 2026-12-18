// Pruebas del reto de Arrecife al Volante en línea
import { createRequire } from 'module';
import os from 'os'; import fs from 'fs'; import path from 'path';
const require = createRequire(import.meta.url);
Object.assign(process.env, { PASO_BOT_MS: '2', AUSENTE_MS: '300', LIMITE_MSG: '20000', ARRECIFE_LIMITE_MS: '7000', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'arr-')) });
const { crearServidor } = require('../src/server.js');
const A = require('../motores/arrecife/arrecife.js');
const S = require('../src/salas.js');

let passed = 0, failed = 0;
const check = (n, c, x = '') => { if (c) { passed++; console.log('  ✓ ' + n); } else { failed++; console.log('  ✗ ' + n + (x ? ' → ' + x : '')); } };
const espera = ms => new Promise(r => setTimeout(r, ms));
const { server } = crearServidor();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const URL_WS = `ws://127.0.0.1:${server.address().port}/ws`;
function cliente(nombre) {
  const token = 'tok' + Math.random().toString(36).slice(2) + 'xxxxxxxxxxxx';
  const c = { nombre, token, sala: null, errores: [], hola: null };
  c.abrir = () => new Promise(res => {
    c.ws = new WebSocket(URL_WS);
    c.ws.onopen = () => { c.enviar({ t: 'hola', token, nombre }); res(); };
    c.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.t === 'hola') c.hola = m; if (m.t === 'error') c.errores.push(m.msg); if (m.t === 'sala') c.sala = m.sala; };
  });
  c.enviar = m => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m));
  c.cerrar = () => c.ws.close();
  return c;
}
async function hasta(cond, ms = 8000) { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) return false; await espera(10); } return true; }
function jugar(seed, mision) {
  const g = A.nueva({ seed, mision, mejoras: { motor: 2, frenos: 2, ruedas: 2, amortig: 2, chapa: 2 } }); let ultimo = 0;
  while (!g.fin) { const b = A.bot(g); const e = { freno: b.freno, carril: g.tick - ultimo > 12 && b.carril ? b.carril : 0 }; if (e.carril) ultimo = g.tick; A.paso(g, e); }
  return g;
}

console.log('Motor');
{
  const a = jugar(7, 'valterra'), b = jugar(7, 'valterra'), c = jugar(8, 'valterra');
  check('misma semilla, misma partida', JSON.stringify(a) === JSON.stringify(b));
  check('otra semilla, otra partida', JSON.stringify(a.fijos) !== JSON.stringify(c.fijos));
  check('la máquina termina la primera misión', a.exito && a.puntos > 0 && a.puntos <= A.maxPuntos('valterra'), JSON.stringify([a.motivo, a.puntos]));
}

console.log('Reto en línea');
const P = cliente('Carlos'), Q = cliente('Mari');
await P.abrir(); await Q.abrir();
check('el saludo incluye arrecife', await hasta(() => P.hola && P.hola.juegos.includes('arrecife')));
P.enviar({ t: 'crear', juego: 'arrecife', opciones: { mision: 'inventada' } });
check('crea la sala de 2 a 6 sin máquina', await hasta(() => P.sala && P.sala.juego === 'arrecife' && P.sala.max === 6 && P.sala.min === 2));
check('una misión que no existe pasa a la primera', P.sala.opciones.mision === 'valterra', JSON.stringify(P.sala.opciones));
P.enviar({ t: 'salir' }); await hasta(() => !P.sala);
P.enviar({ t: 'crear', juego: 'arrecife', opciones: { mision: 'titerroy' } });
check('la misión elegida se guarda', await hasta(() => P.sala && P.sala.opciones.mision === 'titerroy'));
P.enviar({ t: 'bot' });
check('no se puede añadir a la máquina', await hasta(() => P.errores.some(e => /máquina/.test(e))));
P.enviar({ t: 'empezar' });
check('hacen falta dos personas', await hasta(() => P.errores.some(e => /al menos 2/.test(e))));
Q.enviar({ t: 'unirse', codigo: P.sala.codigo });
await hasta(() => Q.sala && P.sala.asientos.length === 2);
P.enviar({ t: 'empezar' });
check('empieza el reto', await hasta(() => P.sala.estado === 'jugando' && Q.sala.estado === 'jugando'));
const pa = P.sala.partida, pb = Q.sala.partida;
check('los dos tienen la misma semilla y misión', Number.isInteger(pa.seed) && pa.seed === pb.seed && pa.mision === 'titerroy' && pb.mision === 'titerroy');
check('cada uno sabe quién es', pa.yo !== pb.yo && pa.yo != null && pb.yo != null);
check('la vista solo trae puntos y avance', pa.res.length === 2 && pa.res.every(r => r.puntos === 0 && r.avance === 0 && !r.fin));

P.enviar({ t: 'jugada', a: { tipo: 'progreso', puntos: 0, avance: 90 } });
check('no se puede recorrer media ciudad en un segundo', await hasta(() => P.errores.some(e => /imposible/.test(e))));
P.enviar({ t: 'jugada', a: { tipo: 'progreso', puntos: -3, avance: 1 } });
check('una puntuación negativa se rechaza', await hasta(() => P.errores.some(e => /no válida/.test(e))));
P.enviar({ t: 'jugada', a: { tipo: 'progreso', puntos: 500, avance: 1 } });
check('el progreso no trae puntos', await hasta(() => P.errores.filter(e => /no válida/.test(e)).length >= 2));
P.enviar({ t: 'jugada', a: { tipo: 'acelerar' } });
check('una jugada rara se rechaza', await hasta(() => P.errores.filter(e => /no válida/.test(e)).length >= 3));
await espera(2400);
P.enviar({ t: 'jugada', a: { tipo: 'progreso', puntos: 0, avance: 1 } });
check('el avance se ve en vivo en el otro móvil', await hasta(() => Q.sala.partida.res[pa.yo].avance === 1));
P.enviar({ t: 'jugada', a: { tipo: 'progreso', puntos: 0, avance: 0 } });
check('no se puede ir hacia atrás', await hasta(() => P.errores.some(e => /atrás/.test(e))));
P.enviar({ t: 'jugada', a: { tipo: 'fin', puntos: 99999, avance: 1 } });
check('sin llegar, no hay puntos de meta', await hasta(() => P.errores.some(e => /imposible/.test(e) && /misión|meta/.test(e))));
P.enviar({ t: 'jugada', a: { tipo: 'fin', puntos: 60, avance: 2 } });
check('al terminar uno, el reto sigue', await hasta(() => Q.sala.partida.res[pa.yo].fin) && Q.sala.estado === 'jugando');
P.enviar({ t: 'jugada', a: { tipo: 'progreso', puntos: 0, avance: 3 } });
check('ya no se puede seguir después de terminar', await hasta(() => P.errores.some(e => /ya ha terminado/.test(e))));
Q.enviar({ t: 'jugada', a: { tipo: 'fin', puntos: 80, avance: 2 } });
check('cuando terminan todos, fin y clasificación', await hasta(() => P.sala.estado === 'fin' && Q.sala.estado === 'fin'));
{
  const p = P.sala.partida;
  check('gana quien más puntos tiene', p.orden[0] === pb.yo && p.partida.puntos[pb.yo] === 80, JSON.stringify([p.orden, pb.yo, p.partida.puntos]));
  check('la partida trae los datos para el historial', p.partida.nombres.length === 2 && p.partida.avances[pa.yo] === 2 && p.mision === 'titerroy');
}
// Revancha: nueva semilla, misma misión
P.enviar({ t: 'jugada', a: { tipo: 'revancha' } }); Q.enviar({ t: 'jugada', a: { tipo: 'revancha' } });
check('revancha: otro reto, otra semilla, la misma misión', await hasta(() => P.sala.estado === 'jugando' && P.sala.partida.seed !== pa.seed && P.sala.partida.mision === 'titerroy'));
// Límite de tiempo
check('al agotarse el tiempo termina el reto', await hasta(() => P.sala.estado === 'fin', 10000));
// Salir en mitad = terminar con lo que llevas
P.enviar({ t: 'jugada', a: { tipo: 'revancha' } }); Q.enviar({ t: 'jugada', a: { tipo: 'revancha' } });
await hasta(() => P.sala.estado === 'jugando' && Q.sala.estado === 'jugando');
Q.enviar({ t: 'salir' });
check('el que sale queda como terminado', await hasta(() => P.sala.partida.res.some(r => r.fin)));
P.enviar({ t: 'jugada', a: { tipo: 'fin', puntos: 0, avance: 0 } });
check('y el reto acaba cuando acaba el otro', await hasta(() => P.sala.estado === 'fin'));

// Módulo: una partida de verdad pasa la comprobación si se envía a su tiempo
{
  const J = S.JUEGOS.arrecife;
  const g = J.iniciar({ codigo: 'T', opciones: J.opciones({ mision: 'valterra' }), asientos: [{ id: 'p1', nombre: 'a' }, { id: 'p2', nombre: 'b' }] });
  check('espectador sin asiento', J.vista(g, 'zz').yo === null);
  const real = jugar(g.seed, 'valterra');
  check('el motor del servidor juega la misma partida que la app', JSON.stringify(jugar(g.seed, 'valterra')) === JSON.stringify(real));
  g.empezo = Date.now() - (real.t + 3) * 1000;
  check('una partida real llega a la meta y se acepta', J.jugada(g, 'p1', { tipo: 'fin', puntos: real.puntos, avance: real.exito ? 100 : 50 }) === null, JSON.stringify([real.motivo, real.puntos]));
  const g2 = J.iniciar({ codigo: 'U', opciones: J.opciones({ mision: 'valterra' }), asientos: [{ id: 'p1', nombre: 'a' }, { id: 'p2', nombre: 'b' }] });
  check('llegar a la meta en 5 s es imposible', J.jugada(g2, 'p1', { tipo: 'fin', puntos: 900, avance: 100 }) !== null);
  check('más puntos de los que da la misión, imposible', (() => { g2.empezo = Date.now() - 600e3; return J.jugada(g2, 'p1', { tipo: 'fin', puntos: A.maxPuntos('valterra') + 1, avance: 100 }) !== null; })());
}
for (const c of [P, Q]) c.cerrar();
server.close();
console.log(`\n${passed} correctas, ${failed} fallidas`);
process.exit(failed ? 1 : 0);
