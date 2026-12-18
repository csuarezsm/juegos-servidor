/* Arrecife al Volante — motor del juego (IT Canarias)
   © 2026 IT Canarias. Todos los derechos reservados.
   Es el MISMO archivo en la app (www/arrecife.js) y en el servidor de juegos (motores/arrecife/arrecife.js). Sin dependencias.

   Juego determinista: con la misma semilla, la misma misión y las mismas entradas siempre sale lo mismo.
   Unidades: metros y segundos. El motor avanza a 60 pasos por segundo: Arrecife.paso(g, entrada).
   entrada = { carril: -1 | 0 | 1 (cambio pedido en este paso), freno: bool }
   La calle va en el eje z (hacia delante); x es el lado (0 = centro de la calzada, negativo = izquierda).
   El estado es JSON puro. Las reglas y su explicación están en REGLAS.md. */
(function (root) {
'use strict';
const DT = 1 / 60;
const CARRIL = 3.2;                          // ancho de un carril (m)
const COCHE = { w: 1.8, l: 4.0 };            // tu coche
const META_EXTRA = 30;                        // tramo final tras la meta (para frenar)

/* ---------- Mejoras del taller (5 niveles cada una) ---------- */
const MEJORAS = {
  motor:   { nombre: 'Motor',          emoji: '⚙️', desc: 'Más velocidad punta y mejor arranque.' },
  frenos:  { nombre: 'Frenos',         emoji: '🛑', desc: 'Frenas antes, también con la calle mojada.' },
  ruedas:  { nombre: 'Ruedas',         emoji: '🛞', desc: 'Cambias de carril más rápido y patinas menos en los charcos.' },
  amortig: { nombre: 'Amortiguadores', emoji: '🔩', desc: 'Los socavones hacen menos daño y frenan menos.' },
  chapa:   { nombre: 'Chapa',          emoji: '🛡️', desc: 'Cada golpe hace menos daño al coche.' }
};
const PRECIOS = [120, 250, 420, 650, 950];   // de nivel 0→1, 1→2…
const MAX_NIVEL = 5;
function params(m) {
  m = m || {};
  const n = k => Math.max(0, Math.min(MAX_NIVEL, (m[k] | 0)));
  return {
    vmax: 13 + n('motor') * 1.2,             // m/s (13 = 47 km/h; al máximo 19 = 68 km/h)
    acel: 3.2 + n('motor') * 0.45,
    freno: 9 + n('frenos') * 1.6,
    lateral: 6.5 + n('ruedas') * 0.9,        // m/s de lado al cambiar de carril
    agarre: 0.35 + n('ruedas') * 0.12,       // 0..1: cuanto más, menos patina
    suspension: 1 - n('amortig') * 0.13,     // multiplica el daño y el frenazo del socavón
    chapa: 1 - n('chapa') * 0.1,             // multiplica todo el daño
    curva: 6.8 + n('ruedas') * 0.45          // m/s² de aceleración lateral antes de derrapar en una curva
  };
}

/* ---------- Las misiones: barrios reales de Arrecife ---------- */
// Cada misión: recorrido de A a B con un tiempo máximo. Densidades por cada 100 m de calle.
// mar: lado donde se ve el mar ('izq' | 'der' | null). clima: 'sol' | 'nubes' | 'lluvia' | 'tormenta' | 'tarde'.
const MISIONES = [
  { id: 'valterra', barrio: 'Valterra', de: 'Valterra', a: 'Charco de San Ginés', titulo: 'Pescado fresco', emoji: '🐟',
    texto: 'Lleva la caja de pescado del barrio marinero al Charco antes de que abra el bar. Ojo con los que aparcan en doble fila.',
    len: 900, carriles: 2, clima: 'sol', mar: null, marDesde: 650, tiempo: 125,
    d: { peaton: 0.7, patinete: 0.2, coche: 0.6, doble: 0.9, monedas: 3 } },
  { id: 'titerroy', barrio: 'Titerroy', de: 'Titerroy', a: 'el colegio', titulo: 'La salida del cole', emoji: '🎒',
    texto: 'Recoge a tu sobrina a la salida del colegio. A esta hora la gente cruza por donde le da la gana.',
    len: 1000, carriles: 2, clima: 'sol', mar: null, tiempo: 140,
    d: { peaton: 2.0, patinete: 0.5, coche: 0.5, doble: 0.8, monedas: 3 } },
  { id: 'altavista', barrio: 'Altavista', de: 'Altavista', a: 'La Vega', titulo: 'El pan de la mañana', emoji: '🥖',
    texto: 'Reparte el pan del horno antes de las nueve. Los semáforos de la zona llevan días en ámbar intermitente.',
    len: 1200, carriles: 3, clima: 'nubes', mar: null, tiempo: 155,
    d: { peaton: 0.8, patinete: 0.4, coche: 0.9, doble: 0.5, semaforo: 0.45, monedas: 3 } },
  { id: 'argana', barrio: 'Argana Alta', de: 'Argana Alta', a: 'Argana Baja', titulo: 'La mudanza', emoji: '📦',
    texto: 'Bajas con el coche lleno de cajas. Las calles están llenas de socavones que salen de un día para otro.',
    len: 1300, carriles: 2, clima: 'sol', mar: null, tiempo: 165,
    d: { peaton: 0.8, patinete: 0.4, coche: 0.5, doble: 0.5, socavon: 1.6, monedas: 3 } },
  { id: 'reducto', barrio: 'Las Salinas', de: 'Las Salinas', a: 'Playa del Reducto', titulo: 'Día de playa', emoji: '🏖️',
    texto: 'Tus amigos te esperan en el Reducto con la nevera. Patinetes por la acera, por la calzada y en dirección contraria.',
    len: 1300, carriles: 2, clima: 'sol', mar: 'izq', marDesde: 800, tiempo: 165,
    d: { peaton: 1.0, patinete: 1.6, coche: 0.5, doble: 0.5, monedas: 4 } },
  { id: 'naos', barrio: 'Puerto de Naos', de: 'Puerto de Naos', a: 'Los Mármoles', titulo: 'Al barco a tiempo', emoji: '🚢',
    texto: 'Un pasajero ha olvidado la maleta. Llévasela al muelle antes de que zarpe. Las guaguas no esperan a nadie.',
    len: 1500, carriles: 3, clima: 'tarde', mar: 'der', marDesde: 0, tiempo: 185,
    d: { peaton: 0.6, patinete: 0.6, coche: 1.1, doble: 0.4, guagua: 0.5, semaforo: 0.25, socavon: 0.5, monedas: 4 } },
  { id: 'maneje', barrio: 'Maneje', de: 'Maneje', a: 'Argana Baja', titulo: 'Calle en obras', emoji: '🚧',
    texto: 'Media ciudad está levantada. Esquiva las obras, los conos y los socavones nuevos.',
    len: 1400, carriles: 3, clima: 'nubes', mar: null, tiempo: 185,
    d: { peaton: 0.6, patinete: 0.6, coche: 0.8, doble: 0.4, obra: 0.9, socavon: 1.0, semaforo: 0.25, monedas: 4 } },
  { id: 'sfjavier', barrio: 'San Francisco Javier', de: 'San Francisco Javier', a: 'Centro de salud de Valterra', titulo: 'Día de lluvia', emoji: '🌧️',
    texto: 'Cuatro gotas y Arrecife se inunda. Lleva a tu abuela a su cita: pasa despacio por el agua o el coche se va de lado.',
    len: 1400, carriles: 2, clima: 'lluvia', mar: null, tiempo: 190,
    d: { peaton: 0.8, patinete: 0.3, coche: 0.6, doble: 0.5, charco: 1.4, inundacion: 0.45, socavon: 0.6, monedas: 4 } },
  { id: 'bolas', barrio: 'Centro', de: 'el Centro', a: 'el Puente de las Bolas', titulo: 'Tarde de temporal', emoji: '⛈️',
    texto: 'El temporal te pilla en el centro. Calles inundadas, semáforos apagados y gente corriendo para no mojarse.',
    len: 1600, carriles: 2, clima: 'tormenta', mar: 'izq', marDesde: 1150, tiempo: 225,
    d: { peaton: 1.2, patinete: 0.6, coche: 0.6, doble: 0.5, semaforo: 0.35, charco: 1.2, inundacion: 0.55, socavon: 0.7, monedas: 5 } },
  { id: 'vuelta', barrio: 'Arrecife', de: 'Valterra', a: 'Los Mármoles', titulo: 'La vuelta a Arrecife', emoji: '🏆',
    texto: 'La prueba final: cruzar media ciudad en hora punta con todo lo que Arrecife te puede echar encima.',
    len: 2200, carriles: 3, clima: 'lluvia', mar: 'der', marDesde: 1700, tiempo: 285,
    d: { peaton: 1.2, patinete: 1.2, coche: 1.0, doble: 0.5, guagua: 0.3, semaforo: 0.35, socavon: 1.0, obra: 0.4, charco: 0.8, inundacion: 0.3, monedas: 5 } }
];
const porId = id => MISIONES.find(m => m.id === id) || null;
/* ---------- El trazado de cada misión: rectas, esquinas, curvas y rotondas ---------- */
// ['R', metros] recta · ['C', grados (+ a la derecha, − a la izquierda), radio] curva o esquina · ['O', 'recta' | 'izquierda' | 'derecha'] rotonda
// costa: tramos con agua a un lado [desde, hasta (null = hasta el final), 'izq' | 'der', 'mar' | 'charco' | 'puerto']
// hitos: lugares de Arrecife que se ven por el camino [metros | 'meta', tipo, 'izq' | 'der']
const RUTAS = {
  valterra: { tramos: [['R', 110], ['C', 90, 20], ['R', 150], ['O', 'recta'], ['R', 130], ['C', -45, 45], ['R', 90], ['C', -40, 60]],
    costa: [[620, null, 'izq', 'charco']], hitos: [[40, 'centrosalud', 'der'], [700, 'barcas', 'izq'], ['meta', 'iglesia', 'der']] , calles: [[0, 'Calle Benito Pérez Armas'], [260, 'Calle Adolfo Topham'], [400, 'Rambla Medular'], [560, 'Calle Dr. Alfonso Spínola'], [640, 'Avenida Marítima']] },
  titerroy: { tramos: [['R', 140], ['O', 'izquierda'], ['R', 170], ['C', 90, 18], ['R', 150], ['C', -90, 18], ['R', 120], ['O', 'recta']],
    costa: [], hitos: [['meta', 'colegio', 'der'], [300, 'parque', 'izq']] , calles: [[0, 'Calle Álvarez Rixo'], [330, 'Calle La Pinta'], [520, 'Calle Santa María'], [700, 'Calle El Naranjo']] },
  altavista: { tramos: [['R', 160], ['C', 35, 70], ['R', 200], ['O', 'derecha'], ['R', 220], ['C', -25, 90], ['R', 160]],
    costa: [], hitos: [[120, 'panaderia', 'der'], [620, 'parque', 'der'], ['meta', 'mercadillo', 'izq']] , calles: [[0, 'Calle Guillermo Topham'], [250, 'Calle Crucero de Baleares'], [440, 'Rotonda de Pancho Lasso'], [520, 'Rambla Medular'], [820, 'Calle Portugal']] },
  argana: { tramos: [['R', 120], ['C', -90, 18], ['R', 160], ['C', 90, 20], ['R', 180], ['O', 'recta'], ['R', 160], ['C', 60, 30], ['R', 140]],
    costa: [], hitos: [[60, 'mudanza', 'der'], [700, 'parque', 'izq'], ['meta', 'mudanza', 'izq']] , calles: [[0, 'Calle Isaac Viera'], [180, 'Calle Julio Romero de Torres'], [380, 'Calle Virgen de Covadonga'], [560, 'LZ-3'], [760, 'Calle Martínez Montañés'], [940, 'Calle Rivera']] },
  reducto: { tramos: [['R', 150], ['C', 90, 20], ['R', 180], ['O', 'izquierda'], ['R', 170], ['C', -30, 60], ['R', 400]],
    costa: [[760, null, 'izq', 'mar']], hitos: [[820, 'playa', 'izq'], ['meta', 'granhotel', 'der'], [1100, 'playa', 'izq']] , calles: [[0, 'Rambla Medular'], [340, 'Calle Coronel Ildefonso Valls de la Torre'], [560, 'Avenida Mancomunidad'], [760, 'Avenida Fred Olsen']] },
  naos: { tramos: [['R', 200], ['C', 30, 80], ['R', 260], ['O', 'recta'], ['R', 260], ['C', -40, 60], ['R', 300], ['C', 30, 80]],
    costa: [[0, 520, 'der', 'puerto'], [760, null, 'der', 'mar']], hitos: [[120, 'barcas', 'der'], [380, 'barcas', 'der'], [880, 'sanjose', 'der'], ['meta', 'crucero', 'der']] , calles: [[0, 'Avenida Marítima'], [560, 'Avenida de Naos'], [860, 'Avenida Marítima'], [1320, 'Muelle de Los Mármoles']] },
  maneje: { tramos: [['R', 150], ['O', 'derecha'], ['R', 200], ['C', -90, 20], ['R', 220], ['O', 'izquierda'], ['R', 180], ['C', 45, 40], ['R', 160]],
    costa: [], hitos: [[330, 'grua', 'der'], [880, 'grua', 'izq'], ['meta', 'parque', 'der']] , calles: [[0, 'Calle de Maneje'], [180, 'Rambla Medular'], [560, 'LZ-3'], [800, 'Calle El Fausto'], [1000, 'Calle El Rápido']] },
  sfjavier: { tramos: [['R', 170], ['C', 90, 20], ['R', 200], ['O', 'recta'], ['R', 230], ['C', -90, 18], ['R', 200], ['C', 30, 60]],
    costa: [], hitos: [[200, 'parque', 'izq'], ['meta', 'centrosalud', 'der']] , calles: [[0, 'Calle de San Francisco Javier'], [200, 'Rambla Medular'], [620, 'Calle Velásquez'], [860, 'Calle Dr. Alfonso Spínola']] },
  bolas: { tramos: [['R', 180], ['C', -90, 18], ['R', 220], ['O', 'izquierda'], ['R', 200], ['C', 45, 40], ['R', 160], ['C', -60, 35], ['R', 300]],
    costa: [[1130, null, 'izq', 'mar']], hitos: [[90, 'iglesia', 'izq'], [1180, 'granhotel', 'der'], ['meta', 'castillo', 'izq']], finMar: true , calles: [[0, 'Calle El Greco'], [230, 'Calle Triana'], [460, 'Calle Almirante Boado Endeiza'], [700, 'Avenida Mancomunidad'], [900, 'Calle Blas Cabrera Felipe'], [1110, 'Avenida La Marina']] },
  vuelta: { tramos: [['R', 150], ['C', 90, 20], ['R', 200], ['O', 'recta'], ['R', 230], ['C', -90, 18], ['R', 250], ['O', 'izquierda'], ['R', 260], ['C', 45, 40], ['R', 230], ['C', -30, 70], ['R', 500]],
    costa: [[1680, null, 'der', 'mar']], hitos: [[60, 'barcas', 'izq'], [600, 'colegio', 'der'], [1300, 'parque', 'izq'], [1760, 'sanjose', 'der'], ['meta', 'crucero', 'der']] , calles: [[0, 'Avenida Marítima'], [180, 'Calle Real (León y Castillo)'], [380, 'Rambla Medular'], [900, 'LZ-3'], [1280, 'Rambla Medular'], [1660, 'Avenida Marítima'], [2060, 'Muelle de Los Mármoles']] }
};
// calles reales de Arrecife por las que pasa cada misión (el trazado es una recreación libre)
const BULEVARES = ['Rambla Medular', 'LZ-3'];
function calleEn(g, s) { const c = (RUTAS[g.mision] || {}).calles || []; let n = c.length ? c[0][1] : ''; for (const [d, nom] of c) if (s >= d) n = nom; return n; }
const esBulevar = (g, s) => BULEVARES.includes(calleEn(g, s));
const ROTONDA = { recta: [['C', 40, 13], ['C', -80, 18], ['C', 40, 13]], izquierda: [['C', 40, 13], ['C', -170, 18], ['C', 40, 13]], derecha: [['C', 40, 13], ['C', -30, 18], ['C', 80, 15]] };
// Convierte la lista de tramos en segmentos con su principio (x, z, rumbo) y su curvatura. Rumbo 0 = hacia +z; positivo = a la derecha.
function trazar(m) {
  const r = RUTAS[m.id] || { tramos: [], costa: [], hitos: [] }, segs = [];
  let s = 0, x = 0, z = 0, th = 0, nRot = 0;
  const pon = (t, len, k, rot) => {
    segs.push({ t, s0: s, len, k, x0: x, z0: z, th0: th, rot: rot || 0 });
    if (k === 0) { x += Math.sin(th) * len; z += Math.cos(th) * len; }
    else { const th1 = th + k * len; x += (Math.cos(th) - Math.cos(th1)) / k; z += (Math.sin(th1) - Math.sin(th)) / k; th = th1; }
    s += len;
  };
  for (const tr of r.tramos) {
    if (tr[0] === 'R') pon('R', tr[1], 0);
    else if (tr[0] === 'C') { const a = tr[1] * Math.PI / 180; pon('C', Math.abs(a) * tr[2], Math.sign(a) / tr[2]); }
    else if (tr[0] === 'O') { nRot++; for (const c of ROTONDA[tr[1]] || ROTONDA.recta) { const a = c[1] * Math.PI / 180; pon('C', Math.abs(a) * c[2], Math.sign(a) / c[2], nRot); } }
  }
  if (s < m.len + 260) pon('R', m.len + 260 - s, 0);
  return segs;
}
const segDe = (g, s) => { const r = g.ruta; let i = 0; while (i < r.length - 1 && r[i + 1].s0 <= s) i++; return r[i]; };
// Punto del trazado a la distancia s y desplazado lat metros a la derecha: { x, z, th }
function punto(g, s, lat) {
  const sg = segDe(g, s), d = s - sg.s0;
  let x, z, th;
  if (sg.k === 0) { th = sg.th0; x = sg.x0 + Math.sin(th) * d; z = sg.z0 + Math.cos(th) * d; }
  else { th = sg.th0 + sg.k * d; x = sg.x0 + (Math.cos(sg.th0) - Math.cos(th)) / sg.k; z = sg.z0 + (Math.sin(th) - Math.sin(sg.th0)) / sg.k; }
  lat = lat || 0;
  return { x: x + Math.cos(th) * lat, z: z - Math.sin(th) * lat, th };
}
const curvatura = (g, s) => segDe(g, s).k;
// Velocidad máxima segura en una curva de curvatura k (m/s)
const vCurva = (g, k) => (k ? Math.sqrt(agarreCurva(g) / Math.abs(k)) : Infinity);
const agarreCurva = g => g.p.curva * (g.clima === 'lluvia' || g.clima === 'tormenta' ? 0.78 : 1);
// La próxima curva que obliga a frenar (para el aviso y la máquina): { dist, v, dir, rot }
function curvaProxima(g, mira) {
  mira = mira || 90;
  for (const sg of g.ruta) {
    if (sg.s0 + sg.len < g.z || sg.k === 0) continue;
    if (sg.s0 > g.z + mira) break;
    const v = vCurva(g, sg.k);
    if (v < g.p.vmax * 0.98) return { dist: Math.max(0, sg.s0 - g.z), v, dir: Math.sign(sg.k), rot: sg.rot, s0: sg.s0 };
  }
  return null;
}
// ¿Está el tramo [z0, z1] en recta (con margen)?
const enRecta = (g, z0, z1, margen) => { const mg = margen == null ? 10 : margen; return !g.ruta.some(sg => sg.k !== 0 && sg.s0 < z1 + mg && sg.s0 + sg.len > z0 - mg); };


/* ---------- Azar determinista ---------- */
function rng(g) {                                       // mulberry32 con el estado dentro de g
  g.rs = (g.rs + 0x6D2B79F5) | 0;
  let t = Math.imul(g.rs ^ (g.rs >>> 15), 1 | g.rs);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const ent = (g, n) => Math.floor(rng(g) * n);
const entre = (g, a, b) => a + rng(g) * (b - a);
const carrilX = (g, c) => (c - (g.carriles - 1) / 2) * CARRIL;          // centro del carril c (0 = el de la izquierda)
const mitad = g => g.carriles * CARRIL / 2;

/* ---------- Generar la calle ---------- */
// Objetos fijos: doble (coche en doble fila), obra, socavon, charco, inundacion, moneda, cruce (semáforo averiado).
// Avisos: se activan cuando llegas cerca (peaton, patinete, coche, guagua, cruce de coches).
function generar(g, m) {
  const fijos = [], avisos = [], cruces = [];
  const L = m.len, n100 = L / 100, d = m.d;
  const libre = (z0, z1) => enRecta(g, z0, z1, 8) && !fijos.some(o => o.z1 > z0 - 14 && o.z0 < z1 + 14 && o.bloquea);
  const ultimo = g.carriles - 1;
  // Cruces con semáforo averiado: una calle cruza la tuya
  const nCru = Math.round((d.semaforo || 0) * n100);
  for (let k = 0; k < nCru; k++) {
    const z = Math.round(entre(g, 150, L - 120) / 10) * 10;
    if (cruces.some(c => Math.abs(c - z) < 160) || !enRecta(g, z - 45, z + 45, 0)) continue;
    cruces.push(z);
  }
  cruces.sort((a, b) => a - b);
  for (const z of cruces) {
    fijos.push({ t: 'cruce', z0: z - 6, z1: z + 6, z, bloquea: true });
    // coches que cruzan (entre 1 y 3): salen cuando te acercas, calculados para pasar justo cuando llegas al cruce
    const nc = 1 + ent(g, 3), d0 = entre(g, 42, 58);
    for (let i = 0; i < nc; i++) avisos.push({ t: 'cruzaCoche', z, dist: d0, retraso: entre(g, -0.5, 0.4) + i * 1.2, lado: rng(g) < 0.5 ? -1 : 1, v: entre(g, 8, 11) });
  }
  const enCruce = z => cruces.some(c => Math.abs(c - z) < 20);
  // Obras: ocupan un carril (nunca todos) durante un tramo
  const nObra = Math.round((d.obra || 0) * n100);
  for (let k = 0; k < nObra; k++) {
    const z0 = entre(g, 120, L - 80), lenO = entre(g, 18, 34);
    if (!libre(z0, z0 + lenO) || enCruce(z0) || enCruce(z0 + lenO)) continue;
    fijos.push({ t: 'obra', carril: ent(g, g.carriles), z0, z1: z0 + lenO, bloquea: true });
  }
  // Doble fila: en el carril de la derecha (o el de la izquierda), parado con los intermitentes
  const nDoble = Math.round((d.doble || 0) * n100);
  for (let k = 0; k < nDoble; k++) {
    const z0 = entre(g, 60, L - 40);
    if (!libre(z0, z0 + 4.5) || enCruce(z0)) continue;
    const c = rng(g) < 0.75 ? ultimo : 0;
    fijos.push({ t: 'doble', carril: c, z0, z1: z0 + 4.4, color: ent(g, 6), bloquea: true });
  }
  // Socavones: aparecen de golpe cuando te acercas
  const nSoc = Math.round((d.socavon || 0) * n100);
  for (let k = 0; k < nSoc; k++) {
    const z = entre(g, 80, L - 30), c = ent(g, g.carriles);
    if (!libre(z - 2, z + 2) || enCruce(z)) continue;
    const r = entre(g, 0.9, 1.4);
    fijos.push({ t: 'socavon', carril: c, x: carrilX(g, c) + entre(g, -0.5, 0.5), z0: z - r, z1: z + r, r, aparece: entre(g, 22, 48), vis: 0, bloquea: false });
  }
  // Charcos (poco hondos: patinas) e inundaciones (toda la calle: hay que pasar despacio)
  const nCh = Math.round((d.charco || 0) * n100);
  for (let k = 0; k < nCh; k++) {
    const z0 = entre(g, 60, L - 40), l = entre(g, 6, 12), c = ent(g, g.carriles);
    if (!enRecta(g, z0, z0 + l, 8)) continue;
    fijos.push({ t: 'charco', carril: c, z0, z1: z0 + l, bloquea: false });
  }
  const nIn = Math.round((d.inundacion || 0) * n100);
  for (let k = 0; k < nIn; k++) {
    const z0 = entre(g, 140, L - 80), l = entre(g, 16, 28);
    if (!libre(z0 - 10, z0 + l + 10) || enCruce(z0) || enCruce(z0 + l)) continue;
    fijos.push({ t: 'inundacion', z0, z1: z0 + l, bloquea: true });
  }
  // Monedas: filas de 5 en un carril
  const nMon = Math.round((d.monedas || 0) * n100 / 3);
  for (let k = 0; k < nMon; k++) {
    const z0 = entre(g, 40, L - 40), c = ent(g, g.carriles);
    if (!enRecta(g, z0, z0 + 15, 4)) continue;
    for (let i = 0; i < 5; i++) fijos.push({ t: 'moneda', carril: c, x: carrilX(g, c), z0: z0 + i * 3.5 - 0.4, z1: z0 + i * 3.5 + 0.4, z: z0 + i * 3.5, cogida: false, bloquea: false });
  }
  // Gente y tráfico: aparecen al acercarte
  // la gente y los patinetes, en las rectas (en las curvas y rotondas solo hay tráfico)
  const repartir = (dens, fn, todo) => { const n = Math.round((dens || 0) * n100); for (let k = 0; k < n; k++) { let z = entre(g, 70, L - 25); for (let i = 0; i < 6 && !todo && !enRecta(g, z - 20, z + 15, 0); i++) z = entre(g, 70, L - 25); fn(z); } };
  repartir(d.peaton, z => avisos.push({ t: 'peaton', z, dist: entre(g, 34, 48), lado: rng(g) < 0.5 ? -1 : 1, v: entre(g, 1.1, 1.7), movil: rng(g) < 0.3, corre: m.clima === 'tormenta' && rng(g) < 0.5, look: ent(g, 8) }));
  repartir(d.patinete, z => avisos.push({ t: 'patinete', z, dist: entre(g, 45, 70), modo: ['contra', 'zigzag', 'cruza', 'acera'][ent(g, 4)], lado: rng(g) < 0.5 ? -1 : 1, carril: ent(g, g.carriles), look: ent(g, 8) }));
  repartir(d.coche, z => avisos.push({ t: 'coche', z, dist: 80, carril: ent(g, g.carriles), v: entre(g, 5, 9), color: ent(g, 6), frena: rng(g) < 0.35 }), true);
  repartir(d.guagua, z => avisos.push({ t: 'guagua', z, dist: 90, carril: ultimo, v: entre(g, 4, 6) }), true);
  fijos.sort((a, b) => a.z0 - b.z0);
  avisos.sort((a, b) => (a.z - a.dist) - (b.z - b.dist));
  g.fijos = fijos; g.avisos = avisos; g.cruces = cruces;
  g.monedasTotal = fijos.filter(o => o.t === 'moneda').length;
}

function nueva(o) {
  o = o || {};
  const m = porId(o.mision) || MISIONES[0];
  const p = params(o.mejoras);
  const g = { v: 1, seed: (o.seed == null ? 1 : o.seed) | 0, rs: 0, mision: m.id, carriles: m.carriles, len: m.len, clima: m.clima,
    tiempo: m.tiempo, p, tick: 0, t: 0, z: 0, x: 0, carril: Math.floor(m.carriles / 2), vel: 0, vx: 0, danio: 0, monedas: 0,
    multas: 0, golpes: 0, sustos: 0, inv: 0, derrape: 0, aqua: 0, fin: false, motivo: '', exito: false, puntos: 0, estrellas: 0,
    moviles: [], nid: 1, avisoIdx: 0, mensaje: null, ev: [] };
  if (m.carriles === 3) g.carril = 1;
  g.rs = g.seed;
  g.ruta = trazar(m);
  generar(g, m);
  g.x = carrilX(g, g.carril);
  return g;
}

/* ---------- Choques ---------- */
const solapa = (ax, az, aw, al, bx, bz, bw, bl) => Math.abs(ax - bx) < (aw + bw) / 2 && Math.abs(az - bz) < (al + bl) / 2;
function golpe(g, danio, tipo, msg) {
  if (g.inv > 0) return false;
  const d = danio * g.p.chapa;
  g.danio = Math.min(100, g.danio + d);
  g.golpes++; g.inv = 1.1; g.ev.push(tipo || 'golpe'); g.mensaje = { t: msg || '¡Golpe!', n: 90 };
  return true;
}

/* ---------- Activar lo que se acerca ---------- */
function activar(g) {
  while (g.avisoIdx < g.avisos.length && g.z >= g.avisos[g.avisoIdx].z - g.avisos[g.avisoIdx].dist) {
    const a = g.avisos[g.avisoIdx++], H = mitad(g);
    const id = g.nid++;
    if (a.t === 'peaton') {
      const sx = a.lado * (H + 1.6);
      g.moviles.push({ id, t: 'peaton', x: sx, z: a.z, vx: -a.lado * a.v * (a.corre ? 2.2 : 1), vz: 0, w: 0.7, l: 0.6, para: a.movil ? 1 : 0, parado: 0, look: a.look, salta: 0 });
      g.ev.push('peaton');
    } else if (a.t === 'patinete') {
      let x, z = a.z, vx = 0, vz = 0;
      if (a.modo === 'contra') { x = carrilX(g, a.carril); vz = -entre(g, 5, 7); z = g.z + 60; }
      else if (a.modo === 'zigzag') { x = carrilX(g, a.carril); vz = entre(g, 3, 5); }
      else if (a.modo === 'cruza') { x = a.lado * (H + 1.5); vx = -a.lado * entre(g, 4, 6); vz = entre(g, -2, 2); }
      else { x = a.lado * (H + 1.2); vz = -entre(g, 4, 6); z = g.z + 55; }   // por la acera y de golpe se baja a la calzada
      g.moviles.push({ id, t: 'patinete', modo: a.modo, x, z, vx, vz, w: 0.7, l: 1.4, fase: rng(g) * 6, look: a.look, bajo: false });
      g.ev.push('patinete');
    } else if (a.t === 'coche') {
      g.moviles.push({ id, t: 'coche', x: carrilX(g, a.carril), z: a.z, vx: 0, vz: a.v, v0: a.v, w: 1.8, l: 4.2, color: a.color, frena: a.frena, frenando: 0 });
    } else if (a.t === 'guagua') {
      g.moviles.push({ id, t: 'guagua', x: carrilX(g, a.carril), z: a.z, vx: 0, vz: a.v, v0: a.v, w: 2.5, l: 11, para: entre(g, 0, 1) < 0.6 ? 3 : 0, frenando: 0 });
    } else if (a.t === 'cruzaCoche') {
      const tl = Math.max(0, a.z - g.z) / Math.max(g.vel, 7) + (a.retraso || 0);
      g.moviles.push({ id, t: 'cruza', x: a.lado * Math.max(H + 1, a.v * tl), z: a.z + (a.lado > 0 ? -1.6 : 1.6), vx: -a.lado * a.v, vz: 0, w: 4.2, l: 1.8, color: (id * 7) % 6 });
      g.ev.push('cruce');
    }
  }
}

/* ---------- Un paso del juego ---------- */
function paso(g, e) {
  e = e || {};
  g.ev = [];
  if (g.fin) return g.ev;
  g.tick++; g.t += DT;
  const p = g.p, H = mitad(g);
  if (g.inv > 0) g.inv -= DT;
  if (g.mensaje && --g.mensaje.n <= 0) g.mensaje = null;
  // Carril pedido
  if (e.carril && g.aqua <= 0) { const c = Math.max(0, Math.min(g.carriles - 1, g.carril + e.carril)); if (c !== g.carril) { g.carril = c; g.ev.push('carril'); } }
  // Agua bajo las ruedas
  let enAgua = null;
  for (const o of g.fijos) {
    if (o.z0 > g.z + 2.2) break;
    if (o.z1 < g.z - 2.2) continue;
    if (o.t === 'inundacion') enAgua = 'hondo';
    else if (o.t === 'charco' && Math.abs(carrilX(g, o.carril) - g.x) < CARRIL * 0.75 && !enAgua) enAgua = 'charco';
  }
  const mojado = g.clima === 'lluvia' || g.clima === 'tormenta';
  // Velocidad
  let vmax = p.vmax;
  if (enAgua === 'hondo') {
    if (!g.enHondo) {                                    // al entrar en el agua
      g.enHondo = true; g.ev.push('splash');
      if (g.vel > 8.5) { g.aqua = 1.0; g.derrape = (g.x > 0 ? -1 : 1) * 3.5; golpe(g, 6 + (g.vel - 8.5) * 2.2, 'aqua', '¡Aquaplaning! Más despacio en el agua'); g.inv = 0.3; }
    }
    vmax = 6;
  } else g.enHondo = false;
  if (enAgua === 'charco' && !g.enCharco) { g.enCharco = true; g.ev.push('charco'); if (g.vel > 9) g.derrape = (ent(g, 2) ? 1 : -1) * (1 - p.agarre) * 4.5; }
  else if (enAgua !== 'charco') g.enCharco = false;
  if (e.freno) g.vel = Math.max(0, g.vel - p.freno * (mojado ? 0.75 : 1) * DT);
  else if (g.vel < vmax) g.vel = Math.min(vmax, g.vel + p.acel * (g.vel < 5 ? 1.3 : 1) * DT);
  if (g.vel > vmax) g.vel = Math.max(vmax, g.vel - (enAgua === 'hondo' ? 14 : 6) * DT);
  // Movimiento lateral hacia el carril (o derrape)
  if (g.aqua > 0) g.aqua -= DT;
  const objetivo = carrilX(g, g.carril);
  if (Math.abs(g.derrape) > 0.05) { g.x += g.derrape * DT; g.derrape *= Math.pow(0.12 + p.agarre * 0.2, DT * 2.5); }
  else g.derrape = 0;
  const dx = objetivo - g.x, lat = p.lateral * (mojado ? 0.85 : 1);
  // como un volante de verdad: arranca de lado poco a poco, va recto a su velocidad y frena antes de llegar al carril
  const acL = lat * 5, quiere = Math.sign(dx) * Math.min(lat, Math.sqrt(2 * acL * 0.8 * Math.abs(dx)));
  g.vx = (g.vx || 0) + Math.max(-acL * DT, Math.min(acL * DT, quiere - (g.vx || 0)));
  if (Math.abs(dx) < 0.02 && Math.abs(g.vx) < 0.4) { g.vx = 0; if (g.aqua <= 0 && !(g.sale > 1.2)) g.x = objetivo; }
  // En las curvas: si vas más rápido de lo que agarran las ruedas, el coche se va hacia fuera
  const k = curvatura(g, g.z), exceso = g.vel * g.vel * Math.abs(k) - agarreCurva(g);
  g.sale = 0;
  if (k && exceso > 0) {
    g.sale = Math.min(7, 0.8 + exceso * 1.1);                 // m/s hacia fuera de la curva
    g.x -= Math.sign(k) * g.sale * DT;
    g.vel = Math.max(0, g.vel - exceso * 0.35 * DT);
    if (!g.avisoCurva) { g.avisoCurva = true; g.ev.push('derrapa'); g.mensaje = { t: '¡Muy rápido en la curva!', n: 80 }; }
  } else if (!k) g.avisoCurva = false;
  if (g.aqua <= 0 && !(g.sale > 1.2)) g.x += g.vx * DT;
  const borde = H - COCHE.w / 2 - 0.1;
  if (g.sale && Math.abs(g.x) >= borde && Math.sign(-k) === Math.sign(g.x)) {     // contra el bordillo de fuera
    if (golpe(g, 7, 'bordillo', '¡Contra el bordillo!')) g.vel *= 0.55;
  }
  g.x = Math.max(-borde, Math.min(borde, g.x));
  // aviso de la próxima curva cerrada (una vez por curva)
  const cp = curvaProxima(g, 60);
  if (cp && cp.dist > 0 && g.curvaAvisada !== cp.s0) { g.curvaAvisada = cp.s0; g.ev.push('curva'); }
  g.z += g.vel * DT;
  activar(g);
  // Objetos fijos
  for (const o of g.fijos) {
    if (o.z0 > g.z + 60) break;
    if (o.z1 < g.z - 10) continue;
    if (o.t === 'socavon') {
      if (!o.vis && o.z0 - g.z < o.aparece) { o.vis = 0.0001; g.ev.push('crack'); }
      if (o.vis && o.vis < 1) o.vis = Math.min(1, o.vis + DT * 2.2);
      if (o.vis > 0.6 && !o.pisado && Math.abs(o.x - g.x) < o.r * 0.7 + COCHE.w / 2 - 0.25 && g.z + COCHE.l / 2 > o.z0 + o.r * 0.6 && g.z - COCHE.l / 2 < o.z1 - o.r * 0.6) {
        o.pisado = true;
        if (golpe(g, 16 * p.suspension, 'socavon', '¡Socavón!')) g.vel *= 1 - 0.55 * p.suspension;
      }
    } else if (o.t === 'moneda') {
      if (!o.cogida && Math.abs(o.x - g.x) < 1.3 && Math.abs(o.z - g.z) < 2.3) { o.cogida = true; g.monedas++; g.ev.push('moneda'); }
    } else if (o.t === 'doble' || o.t === 'obra') {
      const ox = carrilX(g, o.carril), ow = o.t === 'obra' ? CARRIL * 0.9 : 1.9;
      if (solapa(g.x, g.z, COCHE.w, COCHE.l, ox, (o.z0 + o.z1) / 2, ow, o.z1 - o.z0)) {
        if (golpe(g, o.t === 'obra' ? 14 : 20, 'choque', o.t === 'obra' ? '¡Contra las obras!' : '¡Contra el de la doble fila!')) { g.vel = Math.min(g.vel, 2); }
        if (g.z < (o.z0 + o.z1) / 2) g.z = Math.min(g.z, o.z0 - COCHE.l / 2 - 0.05);
        else {                                                    // de lado: se aparta al otro carril (no se queda encajado)
          const lado = g.x >= ox ? 1 : -1, nx = ox + lado * ((ow + COCHE.w) / 2 + 0.05);
          if (Math.abs(nx) <= H - COCHE.w / 2) { g.x = nx; g.carril = Math.max(0, Math.min(g.carriles - 1, g.carril + lado)); }
          else { g.x = ox - lado * ((ow + COCHE.w) / 2 + 0.05); g.carril = Math.max(0, Math.min(g.carriles - 1, g.carril - lado)); }
        }
      }
    }
  }
  // Lo que se mueve
  for (const m of g.moviles) {
    if (m.t === 'peaton') {
      if (m.salta > 0) { m.salta -= DT; m.x += Math.sign(m.vx || 1) * 3 * DT; continue; }
      const enCalle = Math.abs(m.x) < H - 0.4;
      if (m.para && enCalle && m.parado < 1.6 && Math.abs(m.x - carrilX(g, Math.round(m.look % g.carriles))) < 0.5) { m.parado += DT; if (m.parado === DT) g.ev.push('movil'); }
      else m.x += m.vx * DT;
    } else if (m.t === 'patinete') {
      m.fase += DT;
      if (m.modo === 'zigzag') m.x += Math.cos(m.fase * 1.7) * 2.2 * DT;
      if (m.modo === 'acera' && !m.bajo && m.z - g.z < 26) { m.bajo = true; m.vx = -Math.sign(m.x) * 3.5; g.ev.push('patinete'); }
      if (m.modo === 'acera' && m.bajo && Math.abs(m.x) < H - 2) m.vx *= Math.pow(0.2, DT);
      m.x += m.vx * DT; m.z += m.vz * DT;
      if (Math.abs(m.x) > H + 3 && m.modo !== 'acera') m.vx = -m.vx * 0.5;
    } else if (m.t === 'coche' || m.t === 'guagua') {
      // los coches de delante: a veces frenan de golpe; la guagua para en la parada
      if (m.t === 'coche' && m.frena && m.z - g.z < 28 && !m.frenando) { m.frenando = 1.4; g.ev.push('pita'); }
      if (m.t === 'guagua' && m.para && m.z - g.z < 40 && !m.frenando) { m.frenando = m.para; }
      if (m.frenando > 0) { m.frenando -= DT; m.vz = Math.max(0, m.vz - 8 * DT); if (m.frenando <= 0) m.frenando = -1; }
      else if (m.frenando < 0) m.vz = Math.min(m.v0, m.vz + 2.5 * DT);
      // no se meten en las obras ni en los charcos hondos: se quedan detrás (más tráfico)
      m.z += m.vz * DT;
    } else if (m.t === 'cruza') {
      m.x += m.vx * DT;
    }
  }
  // Choques con lo que se mueve
  for (const m of g.moviles) {
    if (m.fuera) continue;
    if (!solapa(g.x, g.z, COCHE.w, COCHE.l, m.x, m.z, m.w, m.l)) continue;
    if (m.t === 'peaton') {
      if (m.salta > 0) continue;
      m.salta = 0.6; m.vx = m.x >= g.x ? 1 : -1; m.susto = true;
      g.multas++; g.inv = 0; golpe(g, 4, 'multa', '¡Multa! Casi te llevas a un peatón');
      g.vel = Math.min(g.vel, 1.5);
    } else if (m.t === 'patinete') {
      m.fuera = true; m.vx = (m.x >= g.x ? 1 : -1) * 6; m.vz = g.vel * 0.6;
      if (golpe(g, 10, 'choque', '¡Patinetazo!')) g.vel *= 0.4;
    } else if (m.t === 'coche' || m.t === 'guagua') {
      if (golpe(g, m.t === 'guagua' ? 25 : 20, 'choque', m.t === 'guagua' ? '¡Contra la guagua!' : '¡Por alcance!')) g.vel = Math.min(g.vel, m.vz * 0.5);
      if (g.z < m.z) g.z = Math.min(g.z, m.z - (m.l + COCHE.l) / 2 - 0.05);
    } else if (m.t === 'cruza') {
      if (golpe(g, 25, 'choque', '¡Choque en el cruce!')) g.vel = 0;            // el otro coche sigue su camino
    }
  }
  // Fuera de la vista: se borran
  g.moviles = g.moviles.filter(m => m.z > g.z - 25 && m.z < g.z + 140 && (Math.abs(m.x) < H + 30 || (m.t === 'cruza' && Math.sign(m.x) !== Math.sign(m.vx))));
  // Fin: meta, tiempo o coche destrozado
  if (g.danio >= 100) { g.fin = true; g.motivo = 'roto'; g.ev.push('fin'); }
  else if (g.t >= g.tiempo) { g.fin = true; g.motivo = 'tiempo'; g.ev.push('fin'); }
  else if (g.z >= g.len) { g.fin = true; g.motivo = 'meta'; g.exito = true; g.ev.push('meta'); }
  if (g.fin) puntuar(g);
  return g.ev;
}

/* ---------- Puntos y estrellas ---------- */
function puntuar(g) {
  if (!g.exito) { g.puntos = g.monedas * 10; g.estrellas = 0; return; }
  const sobra = Math.max(0, g.tiempo - g.t);
  g.puntos = 500 + g.monedas * 10 + Math.round(sobra * 15) + Math.round((100 - g.danio) * 4) - g.multas * 60 + (g.golpes === 0 ? 250 : 0);
  g.puntos = Math.max(0, g.puntos);
  let e = 1;
  if (g.danio < 50 && sobra > g.tiempo * 0.12) e = 2;
  if (g.danio < 20 && g.multas === 0 && sobra > g.tiempo * 0.2) e = 3;
  g.estrellas = e;
}
// Euros que ganas al terminar (para el taller): las monedas cogidas y un premio por llegar y por las estrellas
const premio = g => g.monedas * 5 + (g.exito ? 60 + g.estrellas * 40 : 0);
// Puntos máximos posibles en una misión (para comprobar en el servidor)
const maxPuntos = m => { m = porId(m) || MISIONES[0]; return 500 + Math.round(m.d.monedas * m.len / 300) * 5 * 10 + m.tiempo * 15 + 400 + 250; };

/* ---------- La máquina (solo para las pruebas: juega sola) ---------- */
// Para cada carril calcula cuánta calle libre tiene por delante (prediciendo dónde estará lo que se mueve)
// y va al carril más despejado; frena si ni siquiera ese le da para pararse a tiempo.
function bot(g) {
  const H = mitad(g), libre = new Array(g.carriles).fill(999), extra = new Array(g.carriles).fill(0);
  const v = Math.max(g.vel, 3);
  const ocupa = (c, x, w) => Math.abs(carrilX(g, c) - x) < (w + COCHE.w) / 2 + 0.35;
  const pon = (c, dz) => { if (dz < libre[c]) libre[c] = dz; };
  let frenarAgua = false;
  for (const o of g.fijos) {
    if (o.z0 > g.z + 70) break;
    if (o.z1 < g.z - COCHE.l) continue;
    const dz = Math.max(0, o.z0 - g.z - COCHE.l / 2);
    for (let c = 0; c < g.carriles; c++) {
      if (o.t === 'doble' || o.t === 'obra') { if (ocupa(c, carrilX(g, o.carril), o.t === 'obra' ? CARRIL * 0.9 : 1.9)) pon(c, dz); }
      else if (o.t === 'socavon' && (o.vis || dz < o.aparece) && !o.pisado) { if (ocupa(c, o.x, o.r * 1.4)) extra[c] -= 30 / (1 + dz / 20); }
      else if (o.t === 'charco') { if (o.carril === c) extra[c] -= 3; }
      else if (o.t === 'moneda' && !o.cogida && dz < 40) { if (o.carril === c) extra[c] += 2; }
    }
    if (o.t === 'inundacion' && dz < (g.vel * g.vel - 49) / (2 * g.p.freno) + 4 && g.vel > 7.8) frenarAgua = true;
  }
  for (const m of g.moviles) {
    if (m.fuera || (m.t === 'peaton' && m.salta > 0)) continue;
    const dz0 = m.z - g.z - (m.l + COCHE.l) / 2;
    if (dz0 < -m.l - COCHE.l) continue;
    // tiempo hasta alcanzarlo (con su velocidad hacia delante) y dónde estará de lado
    const rel = v - (m.vz || 0);
    if (m.t === 'cruza') {
      // coche que cruza: tapa todos los carriles mientras pasa por la calle
      const tl = (Math.abs(m.x) - H - 2.5) / Math.abs(m.vx), ts = (Math.abs(m.x) + H + 2.5) / Math.abs(m.vx);
      const tr = Math.max(0, dz0) / v;
      if (Math.sign(m.vx) === -Math.sign(m.x) && tr > tl - 0.6 && tr < ts + 0.4) for (let c = 0; c < g.carriles; c++) pon(c, Math.max(0, dz0));
      continue;
    }
    for (let c = 0; c < g.carriles; c++) {
      if (rel <= 0.2) { if (dz0 < 3 && ocupa(c, m.x, m.w)) pon(c, Math.max(0, dz0)); continue; }
      const t = Math.max(0, dz0) / rel;
      const xs = [m.x, m.x + (m.vx || 0) * t, m.x + (m.vx || 0) * (t + 0.6), m.x + (m.vx || 0) * Math.max(0, t - 0.6)];
      if (xs.some(x => ocupa(c, x, m.w + (m.t === 'peaton' || m.t === 'patinete' ? 0.8 : 0)))) {
        // si lo que tienes delante va en tu sentido, la distancia útil es la que tardas en echártele encima
        pon(c, m.vz > 0.5 ? Math.max(0, dz0) * v / rel : Math.max(0, dz0));
      }
    }
  }
  const nota = c => Math.min(libre[c], 60) + extra[c] - Math.abs(c - g.carril) * 1.5;
  let mejor = g.carril;
  for (let c = 0; c < g.carriles; c++) if (nota(c) > nota(mejor) + 0.5) mejor = c;
  // ¿llego a ese carril? si hay que cruzar otro bloqueado de cerca, me quedo
  if (Math.abs(mejor - g.carril) === 2 && libre[1] < 6) mejor = g.carril;
  const parar = (g.vel * g.vel) / (2 * g.p.freno) + 3 + g.vel * 0.15;
  // curvas: llegar a cada una a su velocidad segura
  let frenoCurva = false;
  for (const sg of g.ruta) {
    if (sg.k === 0 || sg.s0 + sg.len < g.z) continue;
    const dz = sg.s0 - g.z; if (dz > 110) break;
    const vt = vCurva(g, sg.k) * 0.9;
    if (g.vel > vt && (dz <= 0 || g.vel * g.vel - vt * vt > 2 * g.p.freno * 0.8 * Math.max(0, dz - 3))) frenoCurva = true;
  }
  const frenar = frenarAgua || frenoCurva || libre[mejor] < parar || (libre[g.carril] < parar && Math.abs(carrilX(g, mejor) - g.x) > 1.2);
  // si lleva rato parado, prueba otro carril y avanza despacio (no se queda encajado para siempre)
  g._quieto = g.vel < 0.6 && frenar ? (g._quieto || 0) + 1 : 0;
  if (g._quieto > 120) {
    let otro = g.carril;
    for (let c = 0; c < g.carriles; c++) if (c !== g.carril && (otro === g.carril || libre[c] > libre[otro])) otro = c;
    if (libre[g.carril] > 1.5 || otro !== g.carril) return { carril: Math.sign(otro - g.carril), freno: false };
  }
  return { carril: Math.sign(mejor - g.carril), freno: frenar };
}

const API = { DT, CARRIL, COCHE, MISIONES, MEJORAS, PRECIOS, MAX_NIVEL, RUTAS, BULEVARES, calleEn, esBulevar, params, porId, nueva, paso, premio, maxPuntos, bot, carrilX, mitad, trazar, punto, curvatura, vCurva, curvaProxima, enRecta };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.Arrecife = API;
})(typeof window !== 'undefined' ? window : globalThis);
