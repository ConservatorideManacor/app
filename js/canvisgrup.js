/* Canvis fets a l'app damunt els grups del Gwido
 * ---------------------------------------------------------------
 * Dins la còpia dels horaris, «canvisApp» té una entrada per grup, amb només el que és diferent del Gwido:
 *   { gwido:    el grup tal com ve del Gwido (per veure'n els valors i poder-hi tornar),
 *     camps:    { nomVisible, programa, assignatura, nivell, places, agrupacio },
 *     sessions: { <id>: { dia, inici, final, espaiId, profId, profTipus, profNom, des, fins, mogut, treta } },
 *     afegits:  [{ id, nom }], trets: [ids d'alumne], quan }
 * L'identificador del grup i el de les sessions no canvien mai: l'assistència hi va lligada.
 * Quan es copia de nou del Gwido, els canvis s'hi tornen a posar damunt; el que el Gwido ja té igual, s'oblida. */
import { isoDia } from './util.js';

const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
const DELS_GRUPS = ['assignatura', 'nivell', 'places'];
const CAMPS_SESSIO = ['dia', 'inici', 'final', 'espaiId', 'profId', 'profTipus', 'des', 'fins'];
const buit = o => !Object.keys(o || {}).length;
const dada = (s, k) => k === 'profTipus' ? s.profTipus || 'professor' : s[k] || '';
const avuiDmy = () => isoDia(new Date()).split('-').reverse().join('/');

// Hi ha res diferent del Gwido? («mogut» i «fos» només són per a l'assistència)
export const teCanvis = c => !!c && (!buit(c.camps) || !!c.afegits?.length || !!c.trets?.length
  || Object.values(c.sessions || {}).some(x => Object.keys(x).some(k => k !== 'mogut' && k !== 'fos' && k !== 'profNom')));

// El nom d'un professor afegit a l'app no és a la llista del Gwido: va amb el canvi
function nomDe(d, id, tipus, nom) {
  if (!id) return '';
  return tipus === 'equip' ? d.equips.find(e => e.id === id)?.nom || nom || id : natural(d.professors.find(p => p.id === id)?.nom || nom || id);
}
function posa(s, x, d) {
  if ('profId' in x) { s.profId = x.profId; s.profTipus = x.profTipus || 'professor'; s.prof = nomDe(d, x.profId, s.profTipus, x.profNom); }
  if ('espaiId' in x) { s.espaiId = x.espaiId; s.espai = d.espais.find(e => e.id === x.espaiId)?.nom || ''; }
  for (const k of ['dia', 'inici', 'final', 'des', 'fins', 'mogut', 'fos']) if (k in x) s[k] = x[k];
  return s;
}
// El grup amb els canvis posats. No modifica el que rep
export function fusiona(g0, c, d) {
  const g = structuredClone(g0), k = c.camps || {}, cs = c.sessions || {}, app = {};
  delete g.app;
  for (const x of ['nomVisible', 'programa', 'agrupacio']) if (x in k) app[x] = k[x];
  for (const x of DELS_GRUPS) if (x in k) g[x] = k[x];
  g.sessions = g.sessions.filter(s => !cs[s.sessio]?.treta).map(s => cs[s.sessio] ? posa(s, cs[s.sessio], d) : s);
  for (const [id, x] of Object.entries(cs)) if (x.nova)
    g.sessions.push(posa({ sessio: id, dia: '', inici: '', final: '', espai: '', espaiId: '', prof: '', profId: '', profTipus: 'professor', periodicitat: 'cada setmana', des: '', fins: '', nova: true }, x, d));
  // Titular: el professor que fa més sessions. Només es torna a mirar si s'ha tocat qui les fa
  if (Object.values(cs).some(x => 'profId' in x || x.treta)) {
    const n = {};
    for (const s of g.sessions) if (s.profTipus !== 'equip' && s.profId) n[s.profId] = (n[s.profId] || 0) + 1;
    const nom = id => nomDe(d, id, 'professor', g.sessions.find(s => s.profId === id)?.prof), max = Math.max(0, ...Object.values(n));
    const primers = Object.keys(n).filter(id => n[id] === max);
    if (!primers.some(id => nom(id) === natural(g.titular))) g.titular = primers.length ? nom(primers[0]) : g0.sessions.some(s => s.profTipus !== 'equip' && s.profId) ? '' : g.titular;
  }
  if (c.afegits?.length || c.trets?.length) {
    const trets = new Set(c.trets || []);
    g.membres = (g.membres || []).filter(m => !trets.has(m.id));
    for (const a of c.afegits || []) if (!g.membres.some(m => m.id === a.id)) g.membres.push({ id: a.id, nom: a.nom });
    g.alumnes = g.membres.length;
    // Una classe individual es diu com l'alumne: si ara és un altre, el nom també
    if (!g.permanent && !('nomVisible' in app) && g.membres.length === 1 && c.afegits?.some(a => a.id === g.membres[0].id)) {
      const [ll, n] = g.membres[0].nom.includes(',') ? g.membres[0].nom.split(',').map(t => t.trim()) : ['', g.membres[0].nom];
      app.nomVisible = ll ? `${n} ${ll.split(' ')[0]}` : n;
    }
  }
  if (!buit(app)) g.app = app;
  return g;
}
// Treu el que ja és igual que al Gwido o ja no té on anar. Torna null si no queda res
function poda(c, g0) {
  const camps = { ...(c.camps || {}) }, sessions = {};
  for (const k of DELS_GRUPS) if (k in camps && String(camps[k] ?? '') === String(g0[k] ?? '')) delete camps[k];
  const perId = Object.fromEntries(g0.sessions.map(s => [s.sessio, s]));
  for (const [id, x] of Object.entries(c.sessions || {})) {
    // Una de «vells» no es pot comparar encara: el grup guardat ja porta el canvi
    if (x.nova || (c.vells?.includes(id) && !x.treta)) { sessions[id] = x; continue; }
    const s = perId[id];
    if (!s) continue;
    if (x.treta) { sessions[id] = { treta: true }; continue; }
    const y = { ...x };
    if ('profId' in y && y.profId === dada(s, 'profId') && (y.profTipus || 'professor') === dada(s, 'profTipus')) { delete y.profId; delete y.profTipus; delete y.profNom; }
    for (const k of CAMPS_SESSIO) if (k !== 'profId' && k !== 'profTipus' && k in y && y[k] === dada(s, k)) delete y[k];
    if (!buit(y)) sessions[id] = y;
  }
  const hiEs = new Set((g0.membres || []).map(m => m.id));
  const n = { ...c, camps, sessions, afegits: (c.afegits || []).filter(a => !hiEs.has(a.id)), trets: (c.trets || []).filter(id => hiEs.has(id)), gwido: g0 };
  if (c.vells) n.vells = c.vells;
  return teCanvis(n) || Object.values(sessions).some(x => x.mogut || x.fos) ? n : null;
}

// Còpia nova del Gwido: s'hi tornen a posar els canvis de l'app
export function posaCanvis(d, canvis) {
  const tots = {};
  for (const [gid, c] of Object.entries(canvis || {})) {
    const i = d.grups.findIndex(g => g.id === gid);
    if (i < 0) { tots[gid] = c; continue; } // el Gwido ja no té el grup: no es perden per si torna
    const g0 = d.grups[i], sessions = structuredClone(c.sessions || {});
    // Una sessió afegida a l'app que ara també és al Gwido és la mateixa: no ha de sortir dues vegades
    for (const [id, x] of Object.entries(sessions)) {
      if (!x.nova) continue;
      const s = g0.sessions.find(s => s.dia === x.dia && s.inici === x.inici && !sessions[s.sessio]);
      if (!s) continue;
      const { nova, des, fins, ...resta } = x;
      sessions[s.sessio] = { ...resta, fos: [id, ...(x.fos || [])] };
      delete sessions[id];
    }
    const { vells, ...net } = c, n = poda({ ...net, sessions }, structuredClone(g0));
    if (!n) continue;
    tots[gid] = n;
    d.grups[i] = fusiona(n.gwido, n, d);
  }
  d.canvisApp = tots;
  return d;
}

/* Posa al grup el que s'ha canviat a la pàgina d'edició:
 *   { camps: { clau: valor, o null per tornar al del Gwido }, sessions: { id: camps }, noves: { id: camps },
 *     tretes: [ids], tornen: [ids], afegits: [{ id, nom }], trets: [ids] } */
export function canviaUnGrup(d, gid, p) {
  const i = d.grups.findIndex(g => g.id === gid);
  if (i < 0) throw new Error('Aquest grup ja no hi és.');
  const g = d.grups[i], c = structuredClone(d.canvisApp?.[gid] || {}), avui = isoDia(new Date());
  // Canvis d'abans que es guardàs el valor del Gwido: el d'aquelles sessions no se sabrà fins a la pròxima còpia
  if (!c.gwido) { c.gwido = structuredClone(g); if (!buit(c.sessions)) c.vells = Object.keys(c.sessions); }
  c.camps ||= {}; c.sessions ||= {}; c.afegits ||= []; c.trets ||= [];
  for (const [k, v] of Object.entries(p.camps || {})) if (v === null) delete c.camps[k]; else c.camps[k] = v;
  const ara = Object.fromEntries(g.sessions.map(s => [s.sessio, s]));
  for (const [id, x] of Object.entries(p.sessions || {})) {
    const s = ara[id];
    if (!s) continue;
    // Amb un altre dia o un altre professor, les llistes d'abans del canvi no han de sortir com a pendents
    const mou = ('dia' in x && x.dia !== s.dia) || ('profId' in x && x.profId !== s.profId);
    const n = c.sessions[id] = { ...(c.sessions[id] || {}), ...x, ...(mou ? { mogut: avui } : {}) }, o = c.gwido.sessions.find(y => y.sessio === id);
    // Si torna a ser com al Gwido, és com si no s'hagués mogut mai
    if (mou && o && !c.vells?.includes(id) && (n.dia ?? o.dia) === o.dia && (n.profId ?? o.profId) === o.profId) delete n.mogut;
    if ('profId' in x && !x.profNom) delete c.sessions[id].profNom;
  }
  for (const [id, x] of Object.entries(p.noves || {})) c.sessions[id] = { des: avuiDmy(), ...x, nova: true };
  for (const id of p.tretes || []) if (c.sessions[id]?.nova) delete c.sessions[id]; else c.sessions[id] = { treta: true };
  for (const id of p.tornen || []) if (c.sessions[id]?.treta) delete c.sessions[id];
  const orig = new Set((c.gwido.membres || []).map(m => m.id));
  for (const a of p.afegits || []) { c.trets = c.trets.filter(x => x !== a.id); if (!orig.has(a.id) && !c.afegits.some(x => x.id === a.id)) c.afegits.push(a); }
  for (const id of p.trets || []) { c.afegits = c.afegits.filter(x => x.id !== id); if (orig.has(id) && !c.trets.includes(id)) c.trets.push(id); }
  c.quan = new Date().toISOString();
  const n = poda(c, c.gwido), tots = { ...(d.canvisApp || {}) };
  if (n) tots[gid] = n; else delete tots[gid];
  d.grups[i] = n ? fusiona(n.gwido, n, d) : c.gwido;
  d.canvisApp = tots;
  return d;
}

/* El que tothom ha de veure igual encara que no tingui el grup al seu horari (la pàgina Grups, els títols…):
 * només dels grups, mai de les classes individuals (porten el nom de l'alumne), i sense cap nom de persona */
export function perATothom(d) {
  const out = {};
  for (const [gid, c] of Object.entries(d.canvisApp || {})) {
    const g = d.grups.find(x => x.id === gid);
    if (!g?.permanent || !(!buit(c.camps) || c.afegits?.length || c.trets?.length)) continue;
    const { nomVisible, programa, agrupacio, nivell, places } = c.camps || {};
    out[gid] = JSON.parse(JSON.stringify({ nom: g.nom, nomVisible, programa, agrupacio, nivell, places, alumnes: c.afegits?.length || c.trets?.length ? g.membres.length : undefined }));
  }
  return out;
}
