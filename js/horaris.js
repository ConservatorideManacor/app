import { $, $$, esc, dades, modal, toast, descarrega, normalitza, isoDia, dataLocal, nomGrup, colorPrograma, deColor, quadreBloc, textSobre, ORDRE_PROGRAMES, confirma, avisa, copia, dataLlarga, dataCurta, fitxa, ACTIVITATS, RODA, activitatDe, nomEquip } from './util.js';
import { generaICS } from './ics.js';
import { nCada, textCada, tocaSetmana, coincideixen, mateixCicle, senseSaber } from './setmanes.js';
import { canviaUnGrup, esborraNou, posaCanvis, perATothom, teCanvis, canviaNoLectives, afegeixNoLectiva, llevaNoLectives, tornaNoLectiva, llevadesNL, posaCanvisNL, titolNL, clauNL, canvisPerduts, oblidaCanvi } from './canvisgrup.js';
import { editaGrup, editaSessio, creaSessio } from './editagrup.js';
import { desaGrupsApp } from './configuracio.js';
import { seccioAssistencia, botoLlista, fullLlista } from './assistencia.js';
import { correuDe } from './accionsalumnat.js';
import { vistaAlumne } from './fitxaalumne.js';
import { ambServidor, horarisServidor, perfil, fitxes, directoriProfessorat } from './servidor.js';
import { esBaixa, publicaExprofessors, exprofessorsAmagats, llegeixProfessorat, fusionaProfessorat, aplicaSubstitucions, lesMevesSubstitucions, publicaNoms, noHiEs, segons, deNom, substitutA, elSubstitueix, marcaProf, substitutsDe, formulariProfessor, substitucionsAcabades, tancaSubstitucio, potEditarProfessorat } from './professorat.js';

/* Horaris i espais
 * ---------------------------------------------------------------
 * Còpia dels horaris del Gwido: sessions lectives de tots els grups (els permanents —col·lectives,
 * agrupacions, llenguatge…— i els no permanents, que són les classes individuals de cada alumne),
 * sessions no lectives (tutories, assajos, reunions d'equip), espais, professorat i equips.
 *
 * Els horaris porten noms d'alumnes i de professorat: es copien amb el marcador «Copia horaris»
 * i es guarden NOMÉS en aquest navegador (IndexedDB). No es publiquen enlloc.
 */

export const GWIDO = 'https://conservatoridemanacor.gwido.cat';
export const DIES = ['dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte', 'diumenge'];
const DIES_CURTS = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
export const CATS = {
  ind: 'Classe individual',
  col: 'Col·lectiva i agrupacions',
  teoria: 'Llenguatge i teoria',
  rep: 'Repertori amb pianista',
  dansa: 'Dansa',
  roda: RODA,
  act: 'Activitat puntual',
  nl: 'Tutories, assajos i reunions',
};
const TIPUS = {
  professor: { nom: 'Professorat', un: 'professor/a' },
  espai: { nom: 'Aules', un: 'aula' },
  grup: { nom: 'Grups', un: 'grup' },
  alumne: { nom: 'Alumnat', un: 'alumne/a' },
  equip: { nom: 'Equips docents', un: 'equip docent' },
  assignatura: { nom: 'Assignatures', un: 'assignatura' },
};

// ---------- Còpia local (IndexedDB) ----------
const DB = 'conservatori-manacor-horaris';
function obre() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('copia');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function llegeix() {
  const db = await obre();
  return new Promise((res, rej) => {
    const r = db.transaction('copia').objectStore('copia').get('gwido');
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}
async function escriu(v) {
  const db = await obre();
  return new Promise((res, rej) => {
    const t = db.transaction('copia', 'readwrite');
    v ? t.objectStore('copia').put(v, 'gwido') : t.objectStore('copia').delete('gwido');
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
}
// Amb servidor, la còpia és al servidor i cadascú en rep només la seva part
export const copiaHoraris = {
  llegeix: () => ambServidor ? horarisServidor.llegeix() : llegeix(),
  esborra: () => ambServidor ? horarisServidor.esborra() : escriu(null),
};

// Canvis fets des de l'aplicació (pàgina del grup → Edita): vegeu js/canvisgrup.js.
// Només equip directiu. Es parteix de la còpia acabada de llegir, per no trepitjar el que hagi desat un altre mentrestant
export const canviaGrup = (grupId, canvis, progres) => canviaCopia(d => canviaUnGrup(d, grupId, canvis), progres);
export const esborraGrup = (grupId, progres) => canviaCopia(d => esborraNou(d, grupId), progres);
export const canviaSessions = (claus, camps, progres) => canviaCopia(d => canviaNoLectives(d, claus, camps), progres);
export const afegeixSessio = (camps, progres) => canviaCopia(d => afegeixNoLectiva(d, camps), progres);
export const llevaSessions = (claus, progres) => canviaCopia(d => llevaNoLectives(d, claus), progres);
export const tornaSessio = clau => canviaCopia(d => tornaNoLectiva(d, clau));
export const oblidaUnCanvi = (clau, sessio) => canviaCopia(d => oblidaCanvi(d, clau, sessio));
async function canviaCopia(canvia, progres = () => {}) {
  if (ambServidor && (await perfil())?.rol !== 'admin') throw new Error('Només l\'equip directiu pot canviar els horaris.');
  const abans = await copiaHoraris.llegeix();
  if (!abans) throw new Error('No hi ha còpia dels horaris.');
  const d = canvia(structuredClone(abans));
  if (ambServidor) await horarisServidor.canvia(abans, d, progres); else await escriu(d);
  await desaGrupsApp(perATothom(d));
  await tornaACarregar(progres);
}
// Després de repartir els horaris de nou, s'hi tornen a posar els noms dels substituts
async function tornaACarregar(progres = () => {}) {
  model = null;
  if (!ambServidor) return;
  progres('Darrers retocs…');
  await (await carregaModel())?.publica;
}

export async function importaHoraris(text, progres) {
  let d = JSON.parse(text);
  if (!Array.isArray(d.grups) || !Array.isArray(d.espais)) throw new Error('Aquest fitxer no és una còpia d\'horaris del Gwido.');
  // Si no es poden llegir els canvis fets a l'app no es continua: la còpia nova els esborraria
  const abans = await copiaHoraris.llegeix();
  delete d.canvisApp; delete d.canvisNL;
  if (abans?.canvisApp) d = posaCanvis(d, abans.canvisApp);
  if (abans?.canvisNL) d = posaCanvisNL(d, abans.canvisNL);
  if (ambServidor) {
    if ((await perfil())?.rol !== 'admin') throw new Error('Només l\'equip directiu pot actualitzar els horaris.');
    await horarisServidor.puja(d, progres);
  } else await escriu(d);
  await desaGrupsApp(perATothom(d));
  await tornaACarregar(progres);
  return d;
}
export const oblidaModel = () => { model = null; };
export let errorModel = ''; // per què no s'ha pogut llegir la còpia (si ha fallat)

// ---------- Model ----------
export const minuts = h => { const [a, b] = String(h).split(':').map(Number); return a * 60 + (b || 0); };
export const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dmy = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
// «Cognoms, Nom» → «Nom Cognoms»
const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
export const hores = m => m && m < 60 ? m + ' min' : (m / 60).toLocaleString('ca', { maximumFractionDigits: 1 }) + ' h';
const NO_LECTIU = /festiu|no lectiu|vacances|lliure disposici|festa escolar|suspensi/i;

function categoria(g) {
  const a = normalitza(g.assignatura);
  const { programa } = nomGrup(g);
  if (programa === ACTIVITATS) return 'act';
  if (programa === RODA) return 'roda';
  if (/dansa/.test(a)) return 'dansa';
  if (/repertori/.test(a)) return 'rep';
  if (/llenguatge|harmonia|historia|fonaments|sensibilitzacio|analisi|acompanyament/.test(a)) return 'teoria';
  return g.permanent ? 'col' : 'ind';
}

const hhmmAMinuts = t => /^\d{1,2}:\d{2}$/.test(t || '') ? +t.slice(0, -3) * 60 + +t.slice(-2) : null;

let model = null;
export async function carregaModel() {
  if (model?.avui === isoDia(new Date())) return model; // l'endemà es torna a fer: hi pot haver baixes noves
  errorModel = '';
  const d = await copiaHoraris.llegeix().catch(e => { console.error(e); errorModel = e.message || String(e); return null; });
  if (!d) return null;
  const [centre, pub, opcions] = await Promise.all([dades('centre'), dades('esdeveniments'), dades('opcions').catch(() => ({})), dades('grups').catch(() => null)]);
  const curs = centre.curs;

  const espais = Object.fromEntries(d.espais.map(e => [e.id, { ...e, edifici: e.edifici === 'Seu central' ? (centre.edificis?.[0]?.nom || 'Manacor') : e.edifici, etiqueta: e.nom }])); // el Gwido en diu «Seu central»
  const profs = {};
  for (const p of d.professors) profs[p.id] = { id: p.id, nom: natural(p.nom), complet: natural(p.nom), correu: p.correu || '' };
  // El que l'equip directiu ha afegit a l'app: professors nous, especialitats i substitucions
  const { files: professoratApp, error: professoratError } = await llegeixProfessorat();
  fusionaProfessorat(profs, professoratApp);
  const exprofessorsError = professoratError ? '' : await publicaExprofessors(profs, professoratApp);
  const amagats = ambServidor && (await perfil().catch(() => null))?.rol !== 'admin' ? await exprofessorsAmagats() : new Set();
  // Si dos tenen el mateix nom, mana el del Gwido
  const perNomComplet = Object.fromEntries(Object.values(profs).sort((a, b) => (a.origen === 'gwido') - (b.origen === 'gwido')).map(p => [normalitza(p.complet), p.id]));
  const equips = Object.fromEntries(d.equips.map(e => [e.id, { ...e, nom: nomEquip(e.nom) }]));
  const alumnes = {};
  const grups = {};
  const sessions = [];

  for (const g of d.grups) {
    const cat = categoria(g);
    const titularId = perNomComplet[normalitza(g.titular)] || '';
    const ng = nomGrup(g), delGwido = nomGrup({ ...g, app: {} });
    // Les classes individuals porten el nom de l'alumne: el programa surt de l'assignatura («Clarinet professional»)
    const pa = !g.permanent && delGwido.programa === 'Agrupacions' ? programaAssig(g.assignatura) : '';
    // senseApp: com es diria i de quin programa seria sense el que s'ha canviat a l'app
    const grup = { ...g, cat, titularId, mostra: ng.nom, senseApp: { nom: delGwido.nom, programa: pa || delGwido.programa }, programa: g.app?.programa || pa || delGwido.programa, assig: assigCurta(g.assignatura), sessions: [], senseProg: !g.permanent && delGwido.programa === 'Agrupacions' && !pa };
    grups[g.id] = grup;
    for (const m of g.membres || []) (alumnes[m.id] ||= { id: m.id, nom: natural(m.nom), grups: [] }).grups.push(g.id);
    for (const s of g.sessions) {
      const dia = DIES.indexOf(s.dia);
      if (dia < 0 || !s.inici) continue;
      // Al Gwido una classe la pot fer un equip docent (la Banda…): és un equip, mai un professor més
      const esEquip = !!s.profId && (s.profTipus === 'equip' || (!!equips[s.profId] && !profs[s.profId]));
      if (esEquip) equips[s.profId] ||= { id: s.profId, nom: s.prof, tipus: 'docent', membres: '' };
      else if (s.profId && profs[s.profId]) profs[s.profId].nom = s.prof || profs[s.profId].nom; // nom curt com al Gwido
      else if (s.profId) profs[s.profId] = { id: s.profId, nom: s.prof, complet: s.prof };
      const ses = {
        id: 's' + s.sessio, tipus: 'l', grup, cat, dia, ini: minuts(s.inici), fi: minuts(s.final),
        espaiId: s.espaiId, profId: esEquip ? '' : profs[s.profId]?.id || s.profId, equipId: esEquip ? s.profId : '',
        des: dmy(s.des), fins: dmy(s.fins), cada: nCada(s.periodicitat), toca: dmy(s.toca), alumnes: (g.membres || []).map(m => m.id),
        mogut: s.mogut || '', ...(s.fos ? { fos: s.fos.map(x => 's' + x) } : {}),
      };
      grup.sessions.push(ses);
      sessions.push(ses);
    }
  }
  // Classes individuals sense programa al nom (Repertori amb piano, Piano complementari…): el de l'instrument de l'alumne
  for (const g of Object.values(grups).filter(g => g.senseProg)) {
    const n = {};
    for (const m of g.membres || []) for (const x of alumnes[m.id]?.grups || []) { const o = grups[x]; if (o && !o.permanent && !o.senseProg) n[o.programa] = (n[o.programa] || 0) + 1; }
    const millor = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    if (millor) { g.senseApp.programa = millor[0]; if (!g.app?.programa) g.programa = millor[0]; }
    delete g.senseProg;
  }
  // Sessions no lectives (js/canvisgrup.js en sap llegir les cel·les)
  for (const n of d.noLectives || []) {
    for (const s of n.sessions) {
      const c = s.cel;
      const dia = DIES.indexOf(c[0]);
      const [hi, hf] = (c[1] || '').split(' - ');
      if (dia < 0 || !hi) continue;
      const esp = espais[s.espaiId];
      const titol = titolNL(s, esp);
      const esEquip = !!equips[n.id];
      sessions.push({
        id: 'n' + (s.clau || clauNL(n, s)) + n.id, tipus: 'nl', cat: 'nl', titol, clau: s.clau || clauNL(n, s), que: s.que && s.que !== '-' ? s.que : '', esAct: s.que ? !!activitatDe(s.que) : s.act ?? !!activitatDe(titol), cada: nCada(c.find(x => /^cada /.test(x))), toca: dmy(s.toca), dia, ini: minuts(hi), fi: minuts(hf),
        espaiId: s.espaiId && s.espaiId !== '28' ? s.espaiId : '',
        profId: !esEquip && n.tipus === 'equip' ? profs[n.id]?.id || n.id : '', equipId: esEquip ? n.id : '',
        gestor: n.tipus === 'gestor' ? n.etiqueta.replace(/\s*\(.*\)$/, '') : '',
        des: dmy(c.find(x => /^des del/.test(x))), fins: dmy(c.find(x => /^fins/.test(x))), alumnes: [],
      });
      if (!esEquip && n.tipus === 'equip' && !profs[n.id]) profs[n.id] = { id: n.id, nom: n.etiqueta.replace(/\s*\(.*\)$/, ''), complet: '' };
    }
  }
  // Dies sense classe
  const noLectius = new Map();
  const info = new Map();
  for (const f of pub.franges) {
    if (!f.titol) continue;
    for (let dt = dataLocal(f.inici); isoDia(dt) <= f.fi; dt.setDate(dt.getDate() + 1)) {
      const k = isoDia(dt);
      if (NO_LECTIU.test(f.titol) && !/parcialment|a partir de/i.test(f.titol)) noLectius.set(k, f.titol);
      else info.set(k, f.titol);
    }
  }
  await lesMevesSubstitucions(profs);
  // Per a professors i famílies: només se sap que ja no han de sortir a les llistes
  for (const id of amagats) if (profs[id]) profs[id].ex = true;
  model = aplicaSubstitucions({ avui: isoDia(new Date()), exprofessorsError, d, curs, espais, profs, equips, alumnes, grups, sessions, noLectius, info, copiat: d.copiat, opcions, seuPrincipal: centre.edificis?.[0]?.nom || 'Manacor', professoratError });
  model.publica = publicaNoms(model); // el nom del substitut a les famílies i al professorat, sense fer esperar ningú
  return model;
}

// Una sessió es fa en una data concreta?
const dinsDates = (s, iso, M) => iso >= M.curs.inici && iso <= M.curs.fi && (!s.des || iso >= s.des) && (!s.fins || iso <= s.fins);
export const actiu = (s, iso, M) => dinsDates(s, iso, M) && tocaSetmana(s, iso, M.noLectius);
// Les properes dates que es farà, a partir d'avui
export function proximes(s, M, n = 3) {
  const out = [], d = dataLocal(isoDia(new Date()));
  while ((d.getDay() + 6) % 7 !== s.dia) d.setDate(d.getDate() + 1);
  for (; out.length < n && isoDia(d) <= M.curs.fi; d.setDate(d.getDate() + 7)) if (actiu(s, isoDia(d), M) && !M.noLectius.has(isoDia(d))) out.push(isoDia(d));
  return out;
}
export const diaMes = iso => `${+iso.slice(8)}/${+iso.slice(5, 7)}`;
export const dilluns = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export const diaDe = (mon, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return x; };
// Setmana de referència de l'horari assignat: l'actual (o la primera/darrera del curs si som fora del curs)
export const setmanaRef = M => { const a = new Date(), ini = dataLocal(M.curs.inici), fi = dataLocal(M.curs.fi); return dilluns(a < ini ? ini : a > fi ? fi : a); };
// Dues sessions es trepitgen (mateix dia, hores que se solapen, algun dia del curs en comú i alguna setmana que toquen totes dues)?
export const solapen = (a, b) => a.dia === b.dia && a.ini < b.fi && b.ini < a.fi
  && (a.des || '') <= (b.fins || '9999') && (b.des || '') <= (a.fins || '9999') && coincideixen(a, b);

// Classe conjunta: dos grups que el mateix professor fa junts a la mateixa aula i hora (p. ex. Història 2 i 3)
// Una classe pròpia i una del titular que substitueix no ho són: això és un solapament de veres
export const conjunta = (a, b) => a.tipus === 'l' && b.tipus === 'l' && a.dia === b.dia && a.ini === b.ini && a.fi === b.fi && a.espaiId === b.espaiId && a.profId === b.profId && (a.deProf || a.profId) === (b.deProf || b.profId);
// Ajunta les classes conjuntes en un sol bloc
export function ajunta(sess) {
  const out = [];
  for (const s of sess) {
    const j = out.find(x => conjunta(x, s) && mateixCicle(x, s));
    if (j) { j.junts = [...(j.junts || [j]), s]; continue; }
    out.push({ ...s });
  }
  return out;
}
export function conflictes(M) {
  const out = [];
  const per = (clau, tipus, nomFn, filtre = () => true) => {
    const grups = {};
    for (const s of M.sessions) for (const k of [].concat(clau(s)).filter(Boolean)) if (filtre(s)) (grups[k] ||= []).push(s);
    for (const [k, l] of Object.entries(grups)) {
      l.sort((a, b) => a.dia - b.dia || a.ini - b.ini);
      for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length && l[j].dia === l[i].dia && l[j].ini < l[i].fi; j++)
        if (solapen(l[i], l[j]) && !conjunta(l[i], l[j])) out.push({ tipus, clau: k, nom: nomFn(k), a: l[i], b: l[j] });
    }
  };
  per(s => s.espaiId, 'espai', k => M.espais[k]?.nom || k);
  per(s => s.profId, 'professor', k => M.profs[k]?.nom || k);
  per(s => s.alumnes, 'alumne', k => M.alumnes[k]?.nom || k, s => s.tipus === 'l');
  return out;
}

// ---------- Textos de les sessions ----------
export const titolSessio = s => s.tipus === 'nl' ? s.titol : s.grup.mostra;
/* Una assignatura és una sola encara que el Gwido en faci una per programa («Clarinet elemental reglat»,
 * «Clarinet professional», «Clarinet música a mida adults»…): totes són «Clarinet» i només canvia la durada. */
export const assigCurta = a => String(a || '').replace(/\s*-\s*(PENDENT|SAC)$/i, '').replace(/^SAC\s*-\s*/i, '')
  .replace(/ (elemental reglat|elemental|professional|música a mida( adults)?|a mida|iniciació)$/i, '').trim();
// Programa d'una assignatura del Gwido pel seu final
export function programaAssig(a) {
  const n = String(a || '').replace(/\s*-\s*(PENDENT|SAC)$/i, '').trim();
  if (/^dansa /i.test(n)) return / a mida$/i.test(n) ? 'Dansa a mida' : / elemental$/i.test(n) ? 'Dansa elemental' : / iniciació$/i.test(n) ? 'Iniciació a la dansa' : '';
  if (/ música a mida adults$/i.test(n)) return 'Música a mida adults';
  if (/ (música )?a mida$/i.test(n)) return 'Música a mida';
  if (/ elemental( reglat)?$/i.test(n)) return 'Ensenyaments elementals';
  if (/ professional$/i.test(n)) return 'Ensenyaments professionals';
  if (/ iniciació$/i.test(n)) return 'Iniciació';
  return '';
}
const ordrePrograma = p => { const i = ORDRE_PROGRAMES.indexOf(p); return i < 0 ? 99 : i; };
// Programes d'unes sessions lectives, en l'ordre de sempre
export const programesDe = sess => [...new Set(sess.filter(s => s.tipus === 'l' && s.grup?.programa).map(s => s.grup.programa))].sort((a, b) => ordrePrograma(a) - ordrePrograma(b) || a.localeCompare(b, 'ca'));
export function textos(s, tipus, M) {
  const aula = M.espais[s.espaiId]?.nom || '';
  const prof = M.profs[s.profId]?.nom || M.equips[s.equipId]?.nom || s.gestor || '';
  if (s.tipus === 'nl') return { t: s.titol, sub: [tipus === 'espai' ? prof : aula].filter(Boolean).join(' · ') };
  const g = s.grup;
  if (s.junts && tipus !== 'alumne' && tipus !== 'grup') {
    const noms = s.junts.map(x => x.grup.mostra);
    const comu = noms.reduce((p, n) => { let i = 0; while (i < p.length && p[i] === n[i]) i++; return p.slice(0, i); });
    const t = comu.length > 8 ? comu + noms.map(n => n.slice(comu.length)).filter(Boolean).join(' + ') : noms.join(' + ');
    return { t, sub: tipus === 'espai' ? prof : aula };
  }
  if (tipus === 'alumne' || tipus === 'grup') return { t: assigCurta(g.assignatura) || g.nom, sub: [prof, aula].filter(Boolean).join(' · ') };
  if (tipus === 'espai') return { t: g.mostra, sub: prof };
  return { t: g.mostra, sub: [g.permanent ? '' : assigCurta(g.assignatura), aula].filter(Boolean).join(' · ') };
}

// ---------- Graella setmanal ----------
// Cap classe en tota la setmana perquè és no lectiva: un missatge i com anar a la primera que en té
function senseClasse(sess, M, mon, motius) {
  let n = 0;
  for (let k = 1; !n && isoDia(diaDe(mon, 7 * k)) <= M.curs.fi; k++) if (sess.some(s => { const iso = isoDia(diaDe(mon, 7 * k + s.dia)); return actiu(s, iso, M) && !M.noLectius.has(iso); })) n = k;
  const d = n && diaDe(mon, 7 * n);
  return `<div class="card hg-buida festiu"><strong>Aquesta setmana no hi ha classe</strong><p>${motius.map(esc).join(' · ')}</p>
    ${n ? `<button type="button" class="link" data-setmana="${n}">Ves a la setmana del ${d.getDate()}/${d.getMonth() + 1}, la primera amb classe</button>` : '<p>Aquest curs ja no en queda cap més.</p>'}</div>`;
}
export function graella(sess, tipus, M, setmana, opcions = {}) {
  // Plantilla: l'horari assignat de dilluns a divendres, sense dates, festius ni avisos de la setmana
  const plantilla = !!opcions.plantilla;
  const mon = plantilla ? setmanaRef(M) : setmana;
  const avui = plantilla ? '' : isoDia(new Date());
  const festaDe = i => plantilla ? '' : M.noLectius.get(isoDia(diaDe(mon, i))) || '';
  // La plantilla no té dates: els dies que ja han passat són els de la setmana que ve, perquè el que comença ara hi surti
  // de seguida. Les que no són cada setmana hi surten sempre, i ho diuen
  const ara = isoDia(new Date()), diaFan = i => { const d = isoDia(diaDe(mon, i)), seg = isoDia(diaDe(mon, i + 7)); return plantilla && d < ara && seg <= M.curs.fi ? seg : d; };
  const fan = sess.filter(s => dinsDates(s, diaFan(s.dia), M)), deLaSetmana = plantilla ? fan : fan.filter(s => tocaSetmana(s, isoDia(diaDe(mon, s.dia)), M.noLectius) || opcions.hiEs?.(s, isoDia(diaDe(mon, s.dia))));
  const visibles = ajunta(deLaSetmana.filter(s => !festaDe(s.dia)));
  if (!visibles.length && (fan.length || [0, 1, 2, 3, 4].every(festaDe))) {
    const festes = [...new Set([0, 1, 2, 3, 4, 5, 6].map(festaDe).filter(Boolean))];
    return senseClasse(sess, M, mon, festes.length ? festes : [...new Set(fan.map(s => `Es fa ${textCada(s.cada)}`))]);
  }
  // Dissabte i diumenge surten si hi ha classes o si són lectius a Configuració → Opcions
  const lectius = M.opcions?.diesLectius || [];
  const nDies = visibles.some(s => s.dia === 6) || lectius.includes('dg') ? 7 : visibles.some(s => s.dia === 5) || lectius.includes('ds') ? 6 : 5;
  // Sense classes, la franja de Configuració → Opcions (per defecte 15:00–21:00)
  const ini = visibles.length ? Math.floor(Math.min(...visibles.map(s => s.ini)) / 60) * 60 : (hhmmAMinuts(M.opcions?.horari?.inici) ?? 15 * 60);
  const fi = visibles.length ? Math.ceil(Math.max(...visibles.map(s => s.fi)) / 60) * 60 : (hhmmAMinuts(M.opcions?.horari?.fi) ?? 21 * 60);
  const PX = plantilla ? 1 : 1.5;
  // Plantilla: les hores sense cap classe en tota la setmana (2 h o més) es pleguen en una franja estreta
  const plecs = [];
  if (plantilla && visibles.length) {
    const iv = visibles.map(s => [s.ini, s.fi]).sort((a, b) => a[0] - b[0]);
    let fiAnt = iv[0][1];
    for (const [a, b] of iv.slice(1)) {
      const d = Math.ceil(fiAnt / 60) * 60, f = Math.floor(a / 60) * 60;
      if (f - d >= 120) plecs.push([d, f]);
      fiAnt = Math.max(fiAnt, b);
    }
  }
  const PLEC = 22;
  const y = m => { let px = (m - ini) * PX; for (const [d, f] of plecs) if (m > d) px -= (Math.min(m, f) - d) * PX - (m >= f ? PLEC : PLEC * (m - d) / (f - d)); return px; };
  const plegada = m => plecs.some(([d, f]) => m > d && m < f);
  const conf = new Set((opcions.conflictes || []).flatMap(c => [c.a.id, c.b.id]));
  const hores = [];
  for (let m = ini; m <= fi; m += 60) hores.push(m);

  const col = i => {
    const dt = diaDe(mon, i);
    const iso = isoDia(dt);
    // Uns quants dies seguits amb el mateix motiu: el nom surt una vegada, damunt tots
    const festa = festaDe(i), segueix = festa && i > 0 && festaDe(i - 1) === festa;
    let seguits = 1;
    while (festa && i + seguits < nDies && festaDe(i + seguits) === festa) seguits++;
    const l = visibles.filter(s => s.dia === i).sort((a, b) => a.ini - b.ini || b.fi - a.fi);
    // Carrils: les sessions que es trepitgen es posen una al costat de l'altra
    const blocs = [];
    let grup = [], finGrup = -1;
    const tanca = () => {
      const carrils = [];
      for (const s of grup) {
        let k = carrils.findIndex(f => f <= s.ini);
        if (k < 0) { k = carrils.length; carrils.push(0); }
        carrils[k] = s.fi;
        blocs.push({ s, k });
      }
      for (const b of blocs.slice(-grup.length)) b.n = carrils.length;
      grup = [];
    };
    for (const s of l) { if (s.ini >= finGrup && grup.length) tanca(); grup.push(s); finGrup = Math.max(finGrup, s.fi); }
    if (grup.length) tanca();
    const ara = new Date();
    const minAra = ara.getHours() * 60 + ara.getMinutes();
    return `<div class="hg-col ${iso === avui ? 'avui' : ''} ${festa ? 'festa' : ''}" data-col="${i}" style="height:${y(fi)}px">
      ${plecs.map(([d, f]) => `<div class="hg-plec" style="top:${y(d)}px;height:${PLEC}px"></div>`).join('')}
      ${hores.filter(m => !plegada(m)).map(m => `<div class="hg-linia" style="top:${y(m)}px"></div>${m < fi && !plegada(m + 1) ? [15, 30, 45].map(q => `<div class="hg-linia ${q === 30 ? 'mitja' : 'quart'}" style="top:${y(m + q)}px"></div>`).join('') : ''}`).join('')}
      ${festa ? `<div class="hg-festa${segueix ? ' segueix' : ''}" style="--seguits:${seguits}">${esc(festa)}</div>` : ''}
      ${blocs.map(({ s, k, n }) => {
        const { t, sub: lloc } = textos(s, tipus, M), cada = s.cada > 1 && (plantilla || senseSaber(s)) ? textCada(s.cada) : '', sub = [cada, lloc].filter(Boolean).join(' · ');
        const h = y(s.fi) - y(s.ini);
        const prg = opcions.perPrograma !== false && s.tipus === 'l' && s.grup?.programa;
        return `<button class="hb cat-${s.cat}${prg || s.tipus === 'nl' ? ' prg' : ''}${opcions.marca ? opcions.marca(s, iso) : ''} ${h < 20 ? 'curt baix' : h < 32 ? 'curt' : h < 54 ? 'mig' : ''} ${(s.junts || [s]).some(x => conf.has(x.id)) ? 'conflicte' : ''}" data-s="${esc(s.id)}" data-d="${iso}"
          style="${prg ? `--pc:${colorPrograma(prg)};--pt:${textSobre(colorPrograma(prg))};` : ''}top:${y(s.ini)}px;height:${h - (h < 20 ? 1 : 2)}px;left:calc(${k} * 100% / ${n} + 2px);width:calc(100% / ${n} - 4px)"
          title="${esc(`${hhmm(s.ini)}–${hhmm(s.fi)} · ${t}${sub ? ' · ' + sub : ''}${prg ? ' · ' + prg : ''}`)}">
          <b>${esc(t)}${cada && h < 32 ? ` <i class="hb-cada">${cada}</i>` : ''}</b>${sub ? `<span>${esc(sub)}</span>` : ''}<small>${hhmm(s.ini)}–${hhmm(s.fi)}</small></button>`;
      }).join('')}
      ${iso === avui && minAra > ini && minAra < fi ? `<div class="hg-ara" style="top:${y(minAra)}px"></div>` : ''}
    </div>`;
  };
  const dies = [...Array(nDies).keys()];
  const diaMobil = Math.min(Math.max(((new Date().getDay() + 6) % 7), 0), nDies - 1);
  return `<div class="hg${plantilla ? ' hg-plantilla' : ''}" data-mobil="${diaMobil}" style="--dies:${nDies}">
    <div class="hg-cap"><div></div>${dies.map(i => {
      const dt = diaDe(mon, i), iso = isoDia(dt);
      return `<button class="hg-dia ${iso === avui ? 'avui' : ''} ${i === diaMobil ? 'sel' : ''}" data-dia-mobil="${i}">${DIES[i]}${plantilla ? '' : ` <small>${dt.getDate()}/${dt.getMonth() + 1}</small>${M.info.get(iso) ? `<em>${esc(M.info.get(iso))}</em>` : ''}`}</button>`;
    }).join('')}</div>
    <div class="hg-cos"><div class="hg-hores" style="height:${y(fi)}px">${hores.filter(m => !plegada(m)).map(m => `<span style="top:${y(m)}px">${hhmm(m)}</span>`).join('')}</div>
      ${dies.map(col).join('')}</div>
  </div>`;
}

export const llegenda = cats => `<div class="hg-llegenda">${[...cats].map(c => `<span><i class="cat-${c}"></i>${CATS[c]}</span>`).join('')}</div>`;
// Fitxa d'una assignatura: és la mateixa a tots els programes, només canvia la durada de la classe
function perPrograma(gs, M) {
  const per = {};
  for (const g of gs) (per[g.programa || '—'] ||= []).push(g);
  const durades = l => { const m = [...new Set(l.flatMap(g => g.sessions.map(s => s.fi - s.ini)))].sort((a, b) => a - b); return !m.length ? 'sense horari' : m.length === 1 ? `${m[0]} min` : `${m[0]}–${m[m.length - 1]} min`; };
  return `<div class="quadres-grups amples per-programa">${Object.entries(per).map(([p, l]) => {
      const al = new Set(l.flatMap(g => (g.membres || []).map(m => m.id))).size, nG = l.filter(g => g.permanent).length, nI = l.length - nG;
      const c = deColor(p);
      return `<section class="card quadre"${c.estil}><div class="quadre-cap${c.classe}"><h2>${esc(p)}</h2>
        <small>${[nG && `${nG} grup${nG === 1 ? '' : 's'}`, nI && `${nI} classe${nI === 1 ? '' : 's'} individual${nI === 1 ? '' : 's'}`, `${al} alumne${al === 1 ? '' : 's'}`, durades(l)].filter(Boolean).join(' · ')}</small></div>
        <ul>${l.map(g => `<li><div class="quadre-fila"><h3><a class="lk" href="#/horaris/grup/${encodeURIComponent(g.id)}">${esc(g.mostra)}</a></h3><small>${g.permanent ? `${g.alumnes} alumne${g.alumnes === 1 ? '' : 's'}` : nG ? 'individual' : ''}</small></div>
          <p>${g.titularId ? fitxa('professor', g.titularId, M.profs[g.titularId]?.nom || g.titular) : esc(g.titular || '')}</p>
          <p>${g.sessions.map(s => `${DIES_CURTS[s.dia]} ${hhmm(s.ini)}${M.espais[s.espaiId] ? ' · ' + fitxa('espai', s.espaiId, M.espais[s.espaiId].nom) : ''}`).join('<br>') || 'sense horari'}</p></li>`).join('')}</ul></section>`;
    }).join('')}</div>`;
}
// Llegenda dels horaris (professorat, alumnes, grups, aules, assignatures): un color per programa (i les tutories i reunions a part)
export const llegendaProgrames = sess => `<div class="hg-llegenda">${programesDe(sess).map(p => `<span><i class="prg" style="--pc:${colorPrograma(p)}"></i>${esc(p)}</span>`).join('')}${sess.some(s => s.tipus === 'nl') ? `<span><i class="cat-nl prg"></i>${CATS.nl}</span>` : ''}</div>`;

// ---------- Exportació (.ics) ----------
const primerDia = (desIso, dia) => { const d = dataLocal(desIso); while ((d.getDay() + 6) % 7 !== dia) d.setDate(d.getDate() + 1); return d; };
function esdevenimentsICS(sess, tipus, M) {
  return ajunta(sess).map(s => {
    const des = s.des && s.des > M.curs.inici ? s.des : M.curs.inici;
    const fins = s.fins && s.fins < M.curs.fi ? s.fins : M.curs.fi;
    const d0 = primerDia(des, s.dia), salt = s.cada > 1 && s.toca ? s.cada : 1;
    while (isoDia(d0) <= fins && !tocaSetmana(s, isoDia(d0))) d0.setDate(d0.getDate() + 7);
    while (salt > 1 && isoDia(d0) <= fins && M.noLectius.has(isoDia(d0))) d0.setDate(d0.getDate() + 7 * salt); // l'enllaç de Google no pot dir quins dies no
    if (isoDia(d0) > fins) return null;
    const { t, sub } = textos(s, tipus, M);
    const ex = [];
    for (const d = new Date(d0); isoDia(d) <= fins; d.setDate(d.getDate() + 7 * salt)) if (M.noLectius.has(isoDia(d))) ex.push(`${isoDia(d)}T${hhmm(s.ini)}:00`);
    const aula = M.espais[s.espaiId];
    return {
      id: `horari-${s.id}`, titol: t, inici: `${isoDia(d0)}T${hhmm(s.ini)}:00`, fi: `${isoDia(d0)}T${hhmm(s.fi)}:00`,
      lloc: aula ? `${aula.edifici} · ${aula.nom}` : '', descripcio: [sub, s.tipus === 'l' ? s.grup.assignatura : ''].filter(Boolean).join('\n'),
      rrule: `FREQ=WEEKLY;${salt > 1 ? `INTERVAL=${salt};` : ''}UNTIL=${fins.replace(/-/g, '')}T235959Z`, exdates: ex, categoriaNom: CATS[s.cat],
    };
  }).filter(Boolean);
}
function enllacGoogleSessio(s, tipus, M) {
  const [e] = esdevenimentsICS([s], tipus, M);
  if (!e) return '';
  const c = x => x.replace(/[-:]/g, '').slice(0, 15);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: e.titol, dates: `${c(e.inici)}/${c(e.fi)}`, ctz: 'Europe/Madrid', recur: 'RRULE:' + e.rrule });
  if (e.lloc) p.set('location', e.lloc);
  if (e.descripcio) p.set('details', e.descripcio);
  return 'https://calendar.google.com/calendar/render?' + p;
}

// ---------- Detall d'una sessió ----------
export function obreSessio(s, tipus, M, iso = '') {
  const aula = M.espais[s.espaiId];
  const prof = M.profs[s.profId];
  const g = s.grup;
  const enllac = (t, id, text) => id ? fitxa(t, id, text, { tanca: true }) : '—';
  const junts = M.sessions.filter(x => x !== s && conjunta(x, s) && mateixCicle(x, s));
  const alumnes = [...new Set([s, ...junts].flatMap(x => x.alumnes))].map(id => M.alumnes[id]).filter(Boolean).sort((a, b) => a.nom.localeCompare(b.nom));
  const g2 = enllacGoogleSessio(s, tipus, M);
  modal(`
    <div class="ses-tags">${g?.programa ? `<span class="tag cat-tag prg" style="--pc:${colorPrograma(g.programa)}">${esc(g.programa)}</span>` : ''}${['act', 'roda'].includes(s.cat) ? '' : `<span class="tag cat-tag cat-${s.cat}">${esc(s.que || CATS[s.esAct ? 'act' : s.cat])}</span>`}</div>
    <h2 style="margin:.4em 0 .2em">${esc(titolSessio(s))}</h2>
    <p class="muted" style="margin:0 0 12px">${DIES[s.dia]}, de ${hhmm(s.ini)} a ${hhmm(s.fi)} · ${textCada(s.cada)}${s.des ? ` des del ${s.des.split('-').reverse().join('/')}` : ''}${s.fins ? ` fins al ${s.fins.split('-').reverse().join('/')}` : ' fins a final de curs'}${s.cada > 1 && s.toca ? `<br>${(l => l.length ? `Pròximes dates: ${l.join(', ')}` : 'Aquest curs ja no es fa més')(proximes(s, M).map(diaMes))}` : ''}</p>
    <div class="table-wrap"><table><tbody>
      ${g ? `<tr><th>${junts.length ? 'Grups (classe conjunta)' : 'Grup'}</th><td>${[s, ...junts].map(x => enllac('grup', x.grup.id, x.grup.permanent ? x.grup.mostra : `${x.grup.id} (classe individual)`)).join('<br>')}</td></tr>
      <tr><th>${s.cat === 'act' ? 'Activitat' : 'Assignatura'}</th><td>${enllac('assignatura', g.assig, g.assig)}${g.nivell ? ` · nivell ${esc(g.nivell)}` : ''}</td></tr>` : ''}
      <tr><th>Aula</th><td>${aula ? enllac('espai', aula.id, `${aula.nom} (${aula.edifici})`) : 'A determinar'}</td></tr>
      <tr><th>${s.equipId ? 'Equip' : s.gestor ? 'Gestió' : 'Professor/a'}</th><td>${s.equipId ? enllac('equip', s.equipId, M.equips[s.equipId]?.nom || s.equipId) : s.gestor ? esc(s.gestor) : prof ? enllac('professor', prof.id, prof.nom) : '—'}</td></tr>
      ${g ? `<tr><th>Places</th><td>${g.alumnes} alumnes de ${g.places} places</td></tr>` : ''}
    </tbody></table></div>
    ${alumnes.length ? `<h3 class="nomes-prof" style="margin-top:14px">Alumnat (${alumnes.length})</h3><div class="chips nomes-prof">${alumnes.map(a => fitxa('alumne', a.id, a.nom, { cls: 'chip', tanca: true })).join('')}</div>` : ''}
    <div class="actions">
      ${potEditar() ? (g ? [s, ...junts] : [s]).map(x => `<button type="button" class="btn btn-sm" data-edita-ses="${esc(x.id)}">Edita${junts.length ? ` ${esc(x.grup.mostra)}${junts.some(y => y.grup.programa !== s.grup.programa) ? ` · ${esc(x.grup.programa)}` : ''}` : ''}</button>`).join('') : ''}
      ${g && iso ? botoLlista(s, iso, M) : ''}
      ${g ? `<a class="btn btn-ghost btn-sm nomes-prof" href="${GWIDO}/gestio/grups/${encodeURIComponent(g.id)}/edit" target="_blank" rel="noopener">Obre al Gwido ↗</a>` : ''}
      ${g2 ? `<a class="btn btn-ghost btn-sm" href="${esc(g2)}" target="_blank" rel="noopener">Afegeix a Google Calendar ↗</a>` : ''}
      <button class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button>
    </div>`, dlg => $$('[data-edita-ses]', dlg).forEach(b => b.onclick = () => {
    const x = [s, ...junts].find(y => y.id === b.dataset.editaSes), main = $('main'), y = scrollY;
    dlg.close();
    const torna = () => tornaAlLloc(y);
    if (x.grup) editaGrup(main, M, x.grup, torna, x.id.slice(1)); else editaSessio(main, M, x, torna);
  }));
}
// En acabar d'editar des d'un horari, es torna a pintar la mateixa pàgina i al mateix punt
async function tornaAlLloc(y) {
  dispatchEvent(new HashChangeEvent('hashchange'));
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 100)); if (!$('main .carregant')) break; }
  scrollTo(0, y);
}

// ---------- Finestra per copiar del Gwido ----------
export function finestraCopia(M, refresca) {
  modal(`
    <h2>Copia els horaris del Gwido</h2>
    <p>Es copien tots els horaris lectius i no lectius, els grups amb el seu alumnat, les aules i el professorat. La còpia porta noms d'alumnes: ${ambServidor
      ? 'es puja al <strong>servidor del centre</strong>, on cada professor en veu només els seus grups i cada alumne només el seu horari. No es publica enlloc.'
      : 'es guarda <strong>només en aquest navegador</strong> i no es publica enlloc.'}</p>
    <ol class="passos">
      <li><strong>Una sola vegada:</strong> arrossegau aquest botó a la barra de preferits del navegador:<br>
        <a class="btn btn-sm marcador" href="${codiMarcadorHoraris()}" onclick="event.preventDefault();alert('Arrossegau-lo a la barra de preferits; no el cliqueu aquí.')">🕘 Copia horaris Gwido</a></li>
      <li>Obriu el <a href="${GWIDO}/gestio/horaris" target="_blank" rel="noopener">Gwido</a> amb la sessió iniciada i clicau el marcador. Tarda un minut (són més de 800 pàgines); quan acabi es baixarà <code>gwido-horaris.json</code>.</li>
      <li>Importau-lo aquí:</li>
    </ol>
    <div class="drop" data-drop>Deixau anar aquí <code>gwido-horaris.json</code> o <button class="link" data-tria>triau el fitxer</button></div>
    <input type="file" accept=".json" hidden data-file>
    <div class="actions">
      ${M ? `<button class="btn btn-danger btn-sm" data-esborra>${ambServidor ? 'Esborra els horaris del servidor' : 'Esborra la còpia d\'aquest navegador'}</button>` : ''}
      <button class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button>
    </div>`, dlg => {
    const f = $('[data-file]', dlg), drop = $('[data-drop]', dlg), html0 = drop.innerHTML;
    const importa = async file => {
      try {
        drop.textContent = 'Important…';
        const c = await importaHoraris(await file.text(), t => { drop.textContent = 'Pujant al servidor: ' + t; });
        toast(`Horaris copiats: ${c.grups.length} grups i ${c.grups.reduce((s, g) => s + g.sessions.length, 0)} sessions`);
        dlg.close();
        refresca();
        const n = canvisPerduts(c).length;
        if (n) avisa(`${n === 1 ? 'Un canvi fet' : `${n} canvis fets`} a l'app ja no ${n === 1 ? 'troba' : 'troben'} el grup o la sessió al Gwido. No ${n === 1 ? "s'ha" : "s'han"} perdut: ${n === 1 ? 'el' : 'els'} trobareu a «Errors de dades».`);
      } catch (err) { drop.innerHTML = html0; $('[data-tria]', dlg).onclick = () => f.click(); avisa(err.message); }
    };
    $('[data-tria]', dlg).onclick = () => f.click();
    f.onchange = () => f.files[0] && importa(f.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && importa(e.dataTransfer.files[0]); };
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = async () => { if (!await confirma(ambServidor ? 'Esborrar els horaris del servidor? Ningú no podrà veure el seu horari fins que els torneu a copiar.' : 'Esborrar la còpia dels horaris d\'aquest navegador?')) return; await copiaHoraris.esborra(); model = null; dlg.close(); refresca(); };
  });
}

// ---------- Vista ----------
export let setmana = null; // dilluns de la setmana que es mostra
// Setmana inicial: l'actual (o la primera/darrera del curs); el cap de setmana, la següent
export function setmanaActual(M) {
  if (!setmana) {
    const a = new Date();
    const ini = M ? dataLocal(M.curs.inici) : a;
    const fi = M ? dataLocal(M.curs.fi) : a;
    setmana = dilluns(a < ini ? ini : a > fi ? fi : a);
    if (a.getDay() === 6 || a.getDay() === 0) setmana.setDate(setmana.getDate() + 7);
  }
  return setmana;
}
let pestanya = 'professor'; // els grups són a la pàgina Grups

export async function vistaHoraris(main) {
  const [, tipus, idRaw] = location.hash.replace(/^#\/?/, '').split('/');
  const id = idRaw ? decodeURIComponent(idRaw) : '';
  const M = await carregaModel();
  const refresca = () => vistaHoraris(main);
  setmanaActual(M);

  if (!M) {
    main.innerHTML = `
      <div class="page-head"><div><h1>Horaris i aules</h1>
        <p>Per professor, aula, grup i alumne, tal com són al Gwido.</p></div></div>
      ${ambServidor ? senseHorarisServidor() : `<div class="card empty"><h2>Encara no hi ha cap còpia dels horaris en aquest navegador</h2>
        <p>Els horaris porten noms d'alumnes i professorat, i per això no es publiquen: es copien del Gwido i es guarden només aquí.</p>`}
        <button class="btn" data-copia data-admin>Copia els horaris del Gwido</button></div>`;
    $('[data-copia]', main).onclick = () => finestraCopia(null, refresca);
    return;
  }
  if (tipus === 'lliures') return vistaLliures(main, M, refresca);
  if (tipus && TIPUS[tipus]) return vistaUn(main, M, tipus, id, refresca);
  return vistaResum(main, M, refresca);
}

export const senseHorarisServidor = () => `<div class="card empty"><h2>Encara no hi ha horaris al servidor</h2>
        <p>L'equip directiu els ha de copiar del Gwido una vegada; després cadascú hi veu el seu horari.</p>`;

// «Actualitza del Gwido» només surt a la pàgina principal d'Horaris i aules: a les altres faria nosa
function capcalera(M, titol, sub, extra = '', assig = '', arrel = false) {
  const c = new Date(M.copiat);
  return `<div class="page-head"><div>${arrel ? '' : `<span class="eyebrow"><a href="#/horaris">Horaris i aules</a>${sub ? ` · ${esc(sub)}` : ''}${assig ? ` · ${assig}` : ''}</span>`}<h1>${esc(titol)}</h1>
    ${arrel ? `<p>Al dia del ${c.toLocaleString('ca', { dateStyle: 'long', timeStyle: 'short' })}, curs ${esc(M.curs.nom)}.</p>` : ''}</div>
    <div class="hg-accions">${extra}${arrel ? '<button class="btn btn-ghost" data-copia data-admin>Actualitza del Gwido</button>' : ''}</div></div>`;
}

export function navSetmana() {
  const fi = diaDe(setmana, 4);
  const f = d => `${d.getDate()}/${d.getMonth() + 1}`;
  return `<div class="hg-setmana"><button class="btn btn-ghost btn-sm" data-setmana="-1" aria-label="Setmana anterior">‹</button>
    <button class="btn btn-ghost btn-sm" data-setmana="0">Aquesta setmana</button>
    <button class="btn btn-ghost btn-sm" data-setmana="1" aria-label="Setmana següent">›</button>
    <strong>Setmana del ${f(setmana)} al ${f(fi)}/${fi.getFullYear()}</strong></div>`;
}

export function lligaComuns(main, M, refresca, sessFn, tipus) {
  const cp = $('[data-copia]', main);
  if (cp) cp.onclick = () => finestraCopia(M, refresca);
  main.onclick = e => {
    const b = e.target.closest('[data-s]');
    if (b) { const s = M.sessions.find(x => x.id === b.dataset.s); if (s) obreSessio(s, tipus, M, b.dataset.d || ''); return; }
    const w = e.target.closest('[data-setmana]');
    if (w) {
      const n = Number(w.dataset.setmana);
      if (n) setmana.setDate(setmana.getDate() + 7 * n); else { setmana = dilluns(new Date()); }
      refresca();
      return;
    }
    const dm = e.target.closest('[data-dia-mobil]');
    if (dm) { const hg = dm.closest('.hg'); hg.dataset.mobil = dm.dataset.diaMobil; $$('.hg-dia', hg).forEach(x => x.classList.toggle('sel', x === dm)); }
  };
  const ex = $('[data-ics]', main);
  if (ex) ex.onclick = () => {
    const { nom, sess } = sessFn();
    descarrega(`horari-${normalitza(nom).replace(/[^a-z0-9]+/g, '-')}.ics`, generaICS(esdevenimentsICS(sess, tipus, M), `Horari · ${nom}`), 'text/calendar');
    toast('Horari exportat. A Google Calendar: Configuració → Importa.');
  };
  const pr = $('[data-imprimeix]', main);
  if (pr) pr.onclick = () => print();
}

// Horari d'un professor, aula, grup, alumne o equip
function vistaUn(main, M, tipus, id, refresca) {
  if (tipus === 'alumne') return vistaAlumne(main, M, { id }, refresca);
  let nom = id, sub = TIPUS[tipus].un, sess = [], resum = '';
  const confs = conflictes(M);
  if (tipus === 'professor') {
    id = M.profs[id]?.id || id; // un professor afegit a mà que després ha sortit al Gwido
    nom = M.profs[id]?.nom || id;
    sess = M.sessions.filter(s => s.profId === id);
    const lect = sess.filter(s => s.tipus === 'l');
    const al = new Set(lect.flatMap(s => s.alumnes));
    resum = `${hores(ajunta(lect).reduce((t, s) => t + s.fi - s.ini, 0))} de classe · ${hores(sess.filter(s => s.tipus === 'nl').reduce((t, s) => t + s.fi - s.ini, 0))} de tutories i reunions · ${(n => `${n} grup${n === 1 ? '' : 's'}`)(new Set(lect.map(s => s.grup.id)).size)} · ${al.size} alumne${al.size === 1 ? '' : 's'}`;
    const p = M.profs[id], aProf = x => fitxa('professor', x, M.profs[x].complet || M.profs[x].nom), subs = substitutsDe(M, id);
    const fi = x => potEditarProfessorat() ? `<button type="button" class="btn btn-sm" data-fi-substitucio="${esc(x.id)}">Fi de la substitució${subs.length > 1 ? ` de ${esc(x.nom)}` : ''}</button>` : '';
    if (p) sub = segons(p, 'professor', 'professora');
    if (p?.substitueix) resum = `<span class="hg-subs"><span><small class="pq-subs">${substitutA(p)}</small> ${deNom(M.profs[p.substitueix].complet || M.profs[p.substitueix].nom).startsWith('de ') ? 'de ' : "d'"}${aProf(p.substitueix)}</span>${fi(p)}</span>${resum}`;
    else if (p?.substitut && !p.ex) resum = `<span class="hg-subs"><span><strong>${segons(p, 'Substitut', 'Substituta')}</strong> · ara no substitueix ningú</span></span>${resum}`;
    if (p?.fora) resum = '';
    if (subs.length) resum = `<span class="hg-subs"><span>${p.fora && !p.ex ? `<strong>De baixa</strong> · ${elSubstitueix(M, p)}` : `<strong>${subs.length === 1 ? segons(subs[0], 'Substitut', 'Substituta') : subs.every(x => x.app?.tractament === 'f') ? 'Substitutes' : 'Substituts'}:</strong>`} ${subs.map(x => aProf(x.id)).join(' i ')}</span>${subs.map(fi).join('')}</span>${resum}`;
    if (p?.baixa) resum = `<span class="hg-subs"><span>${p.ex ? `<strong>${marcaProf(p)}</strong> · baixa el ${dataCurta(p.baixa)}` : `<strong>Serà baixa</strong> el ${dataCurta(p.baixa)}`}</span></span>${resum}`;
  } else if (tipus === 'espai') {
    const e = M.espais[id];
    nom = e ? e.nom : id; sub = e ? `aula · ${e.edifici}${e.capacitat ? ` · capacitat ${e.capacitat}` : ''}` : 'aula';
    sess = M.sessions.filter(s => s.espaiId === id);
    resum = `${hores(ajunta(sess).reduce((t, s) => t + s.fi - s.ini, 0))} ocupades a la setmana · ${ajunta(sess).length} ${ajunta(sess).length === 1 ? 'sessió' : 'sessions'}`;
  } else if (tipus === 'grup') {
    const g = M.grups[id];
    nom = g ? (g.permanent || normalitza(g.mostra).startsWith(normalitza(assigCurta(g.assignatura))) ? g.mostra : [g.mostra, assigCurta(g.assignatura)].filter(Boolean).join(' · ')) : id;
    sub = g && !g.permanent ? 'classe individual' : 'grup';
    sess = g ? g.sessions : [];
  } else if (tipus === 'assignatura') {
    id = assigCurta(id); nom = id; // els enllaços antics porten el nom del Gwido («Clarinet professional»)
    const gs = Object.values(M.grups).filter(x => x.assig === id);
    sess = gs.flatMap(x => x.sessions);
    const profs = [...new Set(sess.map(s => s.profId).filter(p => M.profs[p]))];
    const al = new Set(gs.flatMap(x => (x.membres || []).map(m => m.id)));
    const nG = gs.filter(x => x.permanent).length, nI = gs.length - nG;
    const progs = programesDe(sess);
    sub = [activitatDe(id) ? 'activitat puntual' : 'assignatura', progs.length > 1 && `${progs.length} programes`, nG && `${nG} grup${nG === 1 ? '' : 's'}`, nI && `${nI} classe${nI === 1 ? '' : 's'} individual${nI === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
    resum = `${al.size} alumnes · ${hores(ajunta(sess).reduce((t, s) => t + s.fi - s.ini, 0))} de classe a la setmana${profs.length ? ` · ${profs.length === 1 ? 'professor/a' : 'professorat'}: ${profs.sort((a, b) => M.profs[a].nom.localeCompare(M.profs[b].nom, 'ca')).map(p => fitxa('professor', p, M.profs[p].nom)).join(', ')}` : ''}`;
  } else if (tipus === 'equip') {
    const e = M.equips[id];
    nom = e ? e.nom : id; sub = e ? `equip ${e.tipus}` : 'equip';
    sess = M.sessions.filter(s => s.equipId === id);
    resum = e?.membres ? `Membres: ${esc(e.membres)}` : '';
  }
  const meus = confs.filter(c => sess.includes(c.a) || sess.includes(c.b));
  const g = tipus === 'grup' ? M.grups[id] : null;
  const membres = tipus === 'grup' && g ? (g.membres || []).map(m => M.alumnes[m.id]).filter(Boolean) : [];
  const grupsAssig = tipus === 'assignatura' ? Object.values(M.grups).filter(x => x.assig === id).sort((a, b) => ordrePrograma(a.programa) - ordrePrograma(b.programa) || b.permanent - a.permanent || a.mostra.localeCompare(b.mostra, 'ca')) : [];

  // Professorat i aules: l'horari assignat de dilluns a divendres (sense dates ni festius)
  const fixa = tipus === 'professor' || tipus === 'espai';
  const fora = tipus === 'professor' && M.profs[id]?.fora;
  // Correus de tots els alumnes (o de les famílies) del grup, l'assignatura, el professor o l'equip
  const idsCorreu = !potEditar() || tipus === 'espai' ? [] : g ? membres.map(a => a.id) : [...new Set(sess.flatMap(s => s.alumnes))];
  main.innerHTML = `${capcalera(M, nom, sub, `${g && potEditar() ? '<button class="btn btn-sm" data-edita-grup>Edita</button>' : ''}${idsCorreu.length ? '<button class="btn btn-ghost btn-sm" data-correu-tots>Correu als alumnes</button>' : ''}${fora ? '' : '<button class="btn btn-ghost btn-sm" data-ics>Exporta .ics</button><button class="btn btn-ghost btn-sm" data-imprimeix>Imprimeix</button>'}${tipus === 'professor' && !fora && sess.some(s => s.tipus === 'l') ? '<button class="btn btn-ghost btn-sm" data-substitucio data-admin title="Quines classes queden afectades si falta un dia i qui hi ha lliure">Falta un dia</button>' : ''}${tipus === 'grup' && membres.length ? '<button class="btn btn-ghost btn-sm" data-full-llista title="Full per passar llista en paper (substitucions)">Full de llista</button>' : ''}`, g?.assig ? fitxa('assignatura', g.assig, g.assignatura) : '')}
    ${resum ? `<p class="hg-resum">${resum}</p>` : ''}
    ${g ? fitxaGrup(M, g, nom) : ''}
    ${membres.length ? quadreBloc(membres.length === 1 ? 'Alumne/a' : 'Alumnes', `<div class="chips">${membres.sort((a, b) => a.nom.localeCompare(b.nom)).map(a => `<a class="chip" href="#/horaris/alumne/${encodeURIComponent(a.id)}">${esc(a.nom)}</a>`).join('')}</div>`, { programa: g.programa, dreta: g.permanent ? `<small>${membres.length}${g.places ? ` de ${g.places} ${g.places === 1 ? 'plaça' : 'places'}` : ''}</small>` : '' }) : ''}
    ${meus.length ? `<details class="note warn hg-solapa"><summary><strong>${meus.length === 1 ? 'Hi ha 1 solapament' : `Hi ha ${meus.length} solapaments`}</strong></summary><ul>${meus.map(c => `<li>${DIES[c.a.dia].charAt(0).toUpperCase() + DIES[c.a.dia].slice(1)} a les ${hhmm(Math.max(c.a.ini, c.b.ini))}: ${esc(titolSessio(c.a))} i ${esc(titolSessio(c.b))} (${c.tipus === 'espai' ? 'mateixa aula' : c.tipus === 'professor' ? 'mateix professor' : 'mateix alumne'})</li>`).join('')}</ul></details>` : ''}
    ${fixa ? '' : navSetmana()}
    ${sess.length ? graella(sess, tipus, M, setmana, { conflictes: meus, plantilla: fixa }) + llegendaProgrames(sess) : fora ? classesCobertes(M, id) : `<div class="card empty">No hi ha cap sessió programada.</div>`}
    ${!fora && ['professor', 'equip'].includes(tipus) ? quadreHores(M, tipus, id, sess) : ''}
    ${tipus === 'professor' ? '<div data-fitxa-prof class="fitxa-prof-sota"></div>' : ''}
    ${tipus === 'grup' ? '<div data-assistencia></div>' : ''}
    ${grupsAssig.length ? perPrograma(grupsAssig, M) : ''}`;
  lligaComuns(main, M, refresca, () => ({ nom, sess }), tipus);
  // Horari fix amb scroll intern: comença on hi ha la primera classe
  const cos = fixa && $('.hg-plantilla .hg-cos', main);
  // Si només en sobra un poc, millor sense scroll intern (és incòmode per a tan poca cosa)
  if (cos && cos.scrollHeight - cos.clientHeight <= 90) cos.classList.add('sense-scroll');
  if (cos && cos.scrollHeight > cos.clientHeight) {
    const primera = Math.min(...[...cos.querySelectorAll('.hb.prg')].map(b => b.offsetTop));
    if (isFinite(primera)) cos.scrollTop = Math.max(0, primera - 24);
  }
  const ct = $('[data-correu-tots]', main);
  if (ct) ct.onclick = () => correuDe(M, idsCorreu, nom);
  const eg = $('[data-edita-grup]', main);
  if (eg) eg.onclick = () => editaGrup(main, M, g, async () => { await refresca(); $('[data-edita-grup]', main)?.focus(); });
  $$('[data-fi-substitucio]', main).forEach(b => { b.onclick = () => tancaSubstitucio(M, b.dataset.fiSubstitucio, refresca); });
  const sb = $('[data-substitucio]', main);
  if (sb) sb.onclick = () => finestraSubstitucio(M, id);
  const fl = $('[data-full-llista]', main);
  if (fl) fl.onclick = () => modal(`<h2>Full de llista en paper</h2><p class="muted">${esc(nom)} · una columna per sessió del mes; el que ja s'ha passat a l'app hi surt marcat.</p>
    <form class="form" data-f><label>Mes<select name="mes">${mesosCurs(M).map(([v, t]) => `<option value="${v}" ${v === isoDia(new Date()).slice(0, 7) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <div class="actions"><button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Obre per imprimir</button></div></form>`, dlg => {
    $('[data-f]', dlg).onsubmit = e => { e.preventDefault(); const mes = e.target.mes.value; dlg.close(); fullLlista(M, g, mes); };
  });
  const ass = $('[data-assistencia]', main);
  if (ass) seccioAssistencia(ass, M, tipus, id);
  lligaHores(main, M, `${tipus === 'equip' ? 'e' : 'p'}:${id}`, sess, refresca);
  const fp = $('[data-fitxa-prof]', main);
  if (fp) fitxaProfessor(fp, M, M.profs[id]?.id || id, sess, refresca).catch(e => console.warn('Fitxa del professor:', e));
}

/* ---------- Hores no lectives ----------
 * Tutories, assajos, guàrdies, tallers…: tot el que no és classe, en un sol lloc per veure-ho, afegir-ne i (en pitjar-ne
 * una) editar-la o llevar-la. Les del Gwido que s'han llevat a l'app es poden recuperar des d'aquí mateix. */
const filaHora = (M, titol, x) => `<strong>${esc(titol)}</strong><span>${[`${x.dia} ${x.inici}–${x.final}`, M.espais[x.espaiId]?.nom || 'Sense aula', x.cada > 1 && textCada(x.cada), x.periode].filter(Boolean).map(esc).join(' · ')}</span>`;
const llistaLlevades = l => l.length ? `<details class="hn-llevades"><summary>${l.length === 1 ? '1 llevada' : `${l.length} llevades`}</summary><ul>${l.map(x => `<li><div>${x.fila}</div><button type="button" class="link" data-torna-hora="${esc(x.clau)}">Torna-la a posar</button></li>`).join('')}</ul></details>` : '';
function quadreHores(M, tipus, id, sess) {
  const edita = potEditar(), avui = isoDia(new Date()), ex = tipus === 'professor' && M.profs[id]?.ex;
  const l = sess.filter(s => s.tipus === 'nl' && !(s.fins && s.fins < avui)).sort((a, b) => a.dia - b.dia || a.ini - b.ini);
  const persona = o => M.profs[o.id]?.id || o.id;
  const seva = o => tipus === 'equip' ? o.id === id : !M.equips[o.id] && o.tipus === 'equip' && [persona(o), M.quiFa(persona(o))].includes(id);
  const llevades = edita ? llevadesNL(M.d).filter(x => x.de.some(seva)).map(x => ({ clau: x.clau, fila: filaHora(M, x.titol, x) })) : [];
  if (!l.length && !llevades.length && (!edita || ex)) return '';
  const files = l.map(s => filaHora(M, s.titol, { dia: DIES[s.dia], inici: hhmm(s.ini), final: hhmm(s.fi), espaiId: s.espaiId, cada: s.cada,
    periode: [s.des > avui && `des del ${dataCurta(s.des)}`, s.fins && s.fins < M.curs.fi && `fins al ${dataCurta(s.fins)}`].filter(Boolean).join(' ') }));
  return quadreBloc('Hores no lectives', `${l.length ? `<ul class="hn-llista">${files.map((f, i) => `<li><button type="button" data-hora="${esc(l[i].id)}">${f}</button></li>`).join('')}</ul>` : ''}${llistaLlevades(llevades)}`,
    { classe: `hores-nl${l.length || llevades.length ? '' : ' buit'}`, dreta: edita && !ex ? '<button type="button" class="btn btn-ghost btn-sm" data-nova-hora>+ Afegir</button>' : '' });
}
// Les de gestió no són de cap professor ni equip: si se'n lleva cap, es recupera a la portada d'Horaris
function llevadesGestio(M) {
  const l = potEditar() ? llevadesNL(M.d).filter(x => x.de.every(o => o.tipus === 'gestor')) : [];
  return l.length ? quadreBloc('Hores no lectives', llistaLlevades(l.map(x => ({ clau: x.clau, fila: filaHora(M, x.titol, x) }))), { classe: 'hores-nl' }) : '';
}
function lligaHores(main, M, qui, sess, refresca) {
  const torna = async () => { await refresca(); const b = $('.hores-nl [data-nova-hora]', main); b?.scrollIntoView({ block: 'center' }); b?.focus({ preventScroll: true }); };
  $$('[data-hora]', main).forEach(b => { b.onclick = () => { const s = sess.find(x => x.id === b.dataset.hora); if (potEditar()) editaSessio(main, M, s, torna); else obreSessio(s, 'professor', M); }; });
  const nova = $('[data-nova-hora]', main);
  if (nova) nova.onclick = () => creaSessio(main, M, qui, torna);
  $$('[data-torna-hora]', main).forEach(b => { b.onclick = async () => {
    b.disabled = true;
    try { await tornaSessio(b.dataset.tornaHora); toast('Tornada a posar'); await refresca(); $('.hores-nl', main)?.scrollIntoView({ block: 'center' }); }
    catch (e) { console.error(e); b.disabled = false; avisa(`No s'ha pogut tornar a posar: ${e.message}`); }
  }; });
}

// Titular de baixa: en lloc de l'horari, qui li fa ara les classes i les tutories
function classesCobertes(M, id) {
  const per = {};
  for (const s of M.base) if (s.profId === id) { const a = M.quiFa(id, s), r = per[a] ||= { l: 0, nl: 0 }; r[s.tipus]++; }
  const n = (x, un, mes) => x ? `${x} ${x === 1 ? un : mes}` : '';
  const files = Object.entries(per).map(([a, r]) => `${fitxa('professor', a, M.profs[a]?.complet || a)} <span class="muted">· ${[n(r.l, 'classe', 'classes'), n(r.nl, 'tutoria o reunió', 'tutories o reunions')].filter(Boolean).join(' i ')}</span>`);
  return `<div class="card">${files.length ? `<p class="muted" style="margin:0 0 6px">Mentre és de baixa, a la setmana fa les seves classes i tutories:</p>${files.map(f => `<p style="margin:0">${f}</p>`).join('')}` : '<p class="muted" style="margin:0">Al Gwido no té cap classe ni tutoria.</p>'}</div>`;
}

/* ---------- Fitxa del professor (com al Gwido) ----------
 * Tothom qui hi entra veu el correu del centre. L'equip directiu, a més, les dades del Gwido
 * (Telèfons i dades → Actualitza del Gwido): hores de contracte, telèfons, correus, dades personals,
 * equips i especialitats. Les dades personals només les pot llegir l'equip directiu (taula «fitxes»). */
const edatDe = dmy => {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(dmy || '');
  if (!m) return null;
  const ara = new Date(), [d, me, a] = [+m[1], +m[2], +m[3]];
  return ara.getFullYear() - a - (ara < new Date(ara.getFullYear(), me - 1, d) ? 1 : 0);
};
async function fitxaProfessor(el, M, id, sess, refresca) {
  const p = M.profs[id];
  const admin = !ambServidor || document.body.classList.contains('rol-admin');
  let correu = p?.correu || '';
  if (!correu && ambServidor) correu = (await directoriProfessorat().catch(() => [])).find(x => x.id === id)?.correu || '';
  const f = admin && ambServidor ? await fitxes.una('professor:' + id).catch(() => null) : null;
  const dg = f?.dades || (admin && p?.app?.dadesGwido) || null; // la còpia desada en donar-lo de baixa, si el Gwido ja no el té
  const d = dg || {}, a = p?.app || {}, delGwido = p?.origen === 'gwido' || !p?.origen;
  // El que s'ha escrit a l'app mana sobre la còpia del Gwido
  const telefons = a.telefon != null ? [a.telefon].filter(Boolean) : d.telefons || [];
  const altresCorreus = (a.correuPersonal != null ? [a.correuPersonal] : d.correus || []).filter(c => c && c !== correu);
  const departament = p?.departament ? (await dades('especialitats').catch(() => null))?.departaments?.[p.departament] || '' : '';
  const aProf = x => fitxa('professor', x.id, x.complet || x.nom);
  const tel = t => `<a href="tel:${esc(t.replace(/[^\d+]/g, ''))}">${esc(t)}</a>`;
  const mail = c => `<a href="mailto:${esc(c)}">${esc(c)}</a>`;
  const lect = ajunta(sess.filter(s => s.tipus === 'l')).reduce((t, s) => t + s.fi - s.ini, 0) / 60;
  const nl = sess.filter(s => s.tipus === 'nl').reduce((t, s) => t + s.fi - s.ini, 0) / 60;
  const H = d.hores || {};
  // Cada assignatura una sola vegada, encara que la faci a diversos programes (Clarinet a EE, EP, Música a mida…)
  const assig = [...new Set(sess.filter(s => s.tipus === 'l' && s.grup?.assig && s.cat !== 'act').map(s => s.grup.assig))].sort((a, b) => a.localeCompare(b, 'ca'));
  // A part, les activitats puntuals: les que fa a l'horari (grups o sessions) i les que té a la seva fitxa
  const acts = [...new Set([...sess.map(s => s.tipus === 'nl' ? s.esAct && (activitatDe(s.titol) || s.titol) : s.cat === 'act' ? activitatDe(s.grup.assig) || s.grup.assig : ''), ...(p?.especialitats || []).map(activitatDe)].filter(Boolean))];
  const progsDe = a => programesDe(sess.filter(s => s.tipus === 'l' && s.grup?.assig === a));
  const equips = Object.values(M.equips).filter(e => p?.complet && (e.membres || '').split(',').some(m => normalitza(m.trim()) === normalitza(p.complet)));
  const adreca = [d.adreca, [d.cp, d.poblacio].filter(Boolean).join(' '), d.provincia].filter(Boolean).join(', ');
  const edat = edatDe(d.naixement);
  // Dades en files (etiqueta · valor); els camps buits no surten
  const fila = (lbl, val) => val ? `<div class="fp-fila"><dt>${lbl}</dt><dd>${val}</dd></div>` : '';
  // Xifres de la jornada: el que diu l'horari de l'app i, si s'han copiat del Gwido, les hores del contracte
  const xifra = (lbl, val, sub = '') => val == null || val === '' ? '' : `<div class="fp-xifra"><b>${val}</b><span>${lbl}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const hhx = n => n == null ? null : Number(n).toLocaleString('ca', { maximumFractionDigits: 2 }) + ' h';
  const teContracte = ['C', 'CL', 'CNL', 'SHP', 'SHA', 'SHD'].some(k => H[k] != null);
  const accions = `${admin ? `<div class="hg-accions">${delGwido ? `<a class="btn btn-ghost btn-sm" href="${GWIDO}/gestio/professors/${encodeURIComponent(id)}/edit" target="_blank" rel="noopener">Fitxa al Gwido ↗</a>` : ''}${p ? '<button type="button" class="btn btn-ghost btn-sm" data-edita-prof>Edita</button>' : ''}</div>` : ''}`;
  el.innerHTML = quadreBloc('Dades del professor', `<div class="fp-cos">
      <dl class="fp-dades">
        ${fila('Correu', correu ? mail(correu) : '<span class="muted">No en tenim el correu del centre</span>')}
        ${admin ? fila(telefons.length === 1 ? 'Telèfon' : 'Telèfons', telefons.map(tel).join(' · ')) + fila(altresCorreus.length === 1 ? 'Altre correu' : 'Altres correus', altresCorreus.map(mail).join(' · ')) : ''}
        ${p?.substitueix ? fila('Substitueix a', aProf(M.profs[p.substitueix])) : ''}
        ${fila('Va substituir', substitucionsAcabades(M, id).map(x => `${x.titular ? aProf(x.titular) : esc(x.nom)} fins al ${dataCurta(x.fins)}`).join('<br>'))}
        ${fila(segons(p, 'El va substituir', 'La va substituir', 'El/la va substituir'), Object.values(M.profs).flatMap(y => substitucionsAcabades(M, y.id).filter(x => x.titular && x.titular === p).map(x => `${aProf(y)} fins al ${dataCurta(x.fins)}`)).join('<br>'))}
        ${admin && p?.origen === 'antic' ? fila('Gwido', 'Ja no hi és') : ''}
        ${fila('Especialitats', (p?.especialitats || []).filter(e => !activitatDe(e)).map(esc).join(' · '))}
        ${fila('Departament', esc(departament))}
        ${fila('Assignatures', assig.map(a => `<span title="${esc(progsDe(a).join(', '))}">${fitxa('assignatura', a, a)}</span>`).join(' · '))}
        ${fila('Activitats puntuals', acts.map(a => `<span class="muted">${sess.some(s => s.grup?.assig === a) ? fitxa('assignatura', a, a) : esc(a)}</span>`).join(' · '))}
        ${fila('Equips', equips.map(e => fitxa('equip', e.id, e.nom)).join(' · '))}
      </dl>
      ${admin && !p?.fora ? `<div class="fp-xifres">
        ${xifra('de classe a la setmana', hhx(lect), teContracte && H.CL != null ? `contracte ${hhx(H.CL)}` : '')}
        ${xifra('tutories i reunions', hhx(nl), teContracte && H.CNL != null ? `contracte ${hhx(H.CNL)}` : '')}
        ${teContracte ? xifra('de contracte', hhx(H.C)) + xifra('preparació', hhx(H.SHP)) + xifra('altres', hhx(H.SHA)) + xifra('descàrrega', H.SHD ? hhx(H.SHD) : null) : ''}
      </div>` : ''}
    </div>
    ${dg ? `<h3 class="fitxa-sub">Dades personals <small class="muted">· només les veu l'equip directiu</small></h3>
    <dl class="fp-dades fp-dades-2">
      ${fila('NIF', esc(d.nif || ''))}
      ${fila('Naixement', d.naixement ? `${esc(d.naixement)}${edat != null ? ` <small class="muted">(${edat} anys)</small>` : ''}` : '')}
      ${fila('Adreça', esc(adreca))}
      ${fila('Alta', esc(d.alta || ''))}${fila('Baixa', esc(d.baixa || ''))}
      ${fila('Especialitats al Gwido', (d.especialitats || []).map(x => esc(x.nom) + (x.titulacio ? ` <small class="muted">${esc(x.titulacio)}</small>` : '')).join('<br>'))}
      ${fila('Equips al Gwido', (d.equips || []).map(x => esc(x.nom) + (x.carrec ? ` <small class="muted">${esc(x.carrec)}</small>` : '')).join('<br>'))}
      ${fila('Categoria', (d.categories || []).map(esc).join('<br>'))}
    </dl>` : admin && ambServidor && delGwido ? '<p class="fp-nota">Telèfons, dades personals i hores de contracte: copiau-los a <a href="#/directori">Telèfons i dades</a>.</p>' : ''}`, { classe: 'fitxa-prof', dreta: accions });
  const ed = $('[data-edita-prof]', el);
  if (ed) ed.onclick = () => formulariProfessor(id, quin => { if (quin) refresca(); else location.hash = '#/professorat'; });
}

// ---------- Fitxa del grup ----------
export const potEditar = () => !ambServidor || document.body.classList.contains('rol-admin');
// Què fa falta saber d'un grup: quan, on i qui. El títol de la pàgina ja diu l'assignatura; la seu, només si no és la principal
function fitxaGrup(M, g, titol) {
  const titular = M.profs[g.titularId], canviat = teCanvis(M.d.canvisApp?.[g.id]) && M.d.canvisApp[g.id];
  const nomT = titular ? titular.complet || titular.nom : g.titular;
  const aula = s => { const e = M.espais[s.espaiId]; return e ? fitxa('espai', s.espaiId, e.nom) + (e.edifici && e.edifici !== M.seuPrincipal ? ` · ${esc(e.edifici)}` : '') : 'Sense aula'; };
  // Qui fa cada sessió; si no són tots el mateix, cada nom diu quins dies
  const qui = new Map();
  for (const s of g.sessions) {
    const p = M.profs[s.profId], e = M.equips[s.equipId];
    const nom = e ? fitxa('equip', s.equipId, e.nom) : p ? fitxa('professor', s.profId, p.complet || p.nom) : '';
    if (nom) qui.set(nom, [...(qui.get(nom) || []), DIES[s.dia]]);
  }
  const nomTitular = titular ? fitxa('professor', titular.id, nomT) : esc(nomT || '');
  if (nomTitular && !qui.has(nomTitular)) qui.set(nomTitular, qui.size ? ['titular del grup'] : []);
  const mes = [g.assig && !normalitza(titol).includes(normalitza(g.assig)) && fitxa('assignatura', g.assig, g.assig), !(g.membres || []).length && g.places && `${g.alumnes} de ${g.places} ${g.places === 1 ? 'plaça' : 'places'}`].filter(Boolean);
  return quadreBloc('Horari i professor', `
      <div class="gr-dades">
        <ul>${g.sessions.map(s => `<li><strong>${DIES[s.dia]}, ${hhmm(s.ini)}–${hhmm(s.fi)}</strong><span>${aula(s)}${s.cada > 1 ? ` · ${textCada(s.cada)}` : ''}</span></li>`).join('') || '<li><strong>Sense horari</strong></li>'}</ul>
        <ul>${[...qui].map(([nom, dies]) => `<li><strong>${nom}</strong>${qui.size > 1 ? `<span>${[...new Set(dies)].join(' i ')}</span>` : ''}</li>`).join('') || '<li><strong>Sense professor</strong></li>'}${mes.length ? `<li><span>${mes.join(' · ')}</span></li>` : ''}</ul>
      </div>
      ${canviat ? `<p class="gr-peu"><small>${canviat.nou ? 'Grup creat a l\'app: no és al Gwido.' : `Editat a l'app el ${new Date(canviat.quan).toLocaleDateString('ca')}: aquests canvis no són al Gwido.`}</small></p>` : ''}`, { programa: g.programa, classe: 'fitxa-grup', dreta: `<small>${esc(g.programa || '')}</small>` });
}
// Resum: llistats de professorat, aules, grups, alumnat i equips, i avisos
function vistaResum(main, M, refresca) {
  const lect = M.sessions.filter(s => s.tipus === 'l');
  const confs = conflictes(M);
  const durada = l => l.reduce((t, s) => t + s.fi - s.ini, 0);
  const dies = l => [...new Set(l.map(s => s.dia))].sort().map(d => DIES_CURTS[d]).join(' ');
  // Franja d'obertura de cada edifici i dia (de la primera a la darrera classe)
  const obertura = {};
  for (const s of lect) {
    const e = M.espais[s.espaiId]; if (!e) continue;
    const k = e.edifici + '|' + s.dia;
    const o = obertura[k] ||= [s.ini, s.fi];
    o[0] = Math.min(o[0], s.ini); o[1] = Math.max(o[1], s.fi);
  }

  const files = {
    professor: () => Object.values(M.profs).map(p => {
      const l = M.sessions.filter(s => s.profId === p.id);
      const ll = l.filter(s => s.tipus === 'l');
      return { id: p.id, nom: p.nom, cols: [hores(durada(ajunta(ll))), hores(durada(l.filter(s => s.tipus === 'nl'))), new Set(ll.map(s => s.grup.id)).size, new Set(ll.flatMap(s => s.alumnes)).size, dies(l)], ord: -durada(ajunta(ll)) };
    }).filter(r => r.cols[0] !== '0 h' || r.cols[1] !== '0 h'),
    espai: () => Object.values(M.espais).filter(e => e.id !== '28').map(e => {
      const l = ajunta(M.sessions.filter(s => s.espaiId === e.id));
      const perDia = [0, 1, 2, 3, 4].map(d => {
        const o = obertura[e.edifici + '|' + d];
        if (!o) return null;
        return Math.round(100 * durada(l.filter(s => s.dia === d && s.tipus === 'l')) / (o[1] - o[0]));
      });
      return { id: e.id, nom: e.nom, sub: e.edifici, cols: [e.tipus, e.capacitat || '', hores(durada(l))], calor: perDia, ord: (e.edifici === M.seuPrincipal ? 0 : 1) * 1e4 - durada(l) };
    }),
    grup: () => Object.values(M.grups).filter(g => g.permanent).map(g => ({ id: g.id, nom: g.mostra, sub: g.programa, cols: [fitxa('assignatura', g.assig, g.assig), `${g.alumnes}/${g.places}`, g.titularId ? fitxa('professor', g.titularId, g.titular) : esc(g.titular || ''), g.sessions.map(s => `${DIES_CURTS[s.dia]} ${hhmm(s.ini)}–${hhmm(s.fi)}${M.espais[s.espaiId] ? ' · ' + M.espais[s.espaiId].nom : ''}`).join('<br>') || '<small class="muted">sense horari</small>'], ord: g.nom, html: true })),
    alumne: () => Object.values(M.alumnes).map(a => {
      const l = M.sessions.filter(s => s.alumnes.includes(a.id));
      return { id: a.id, nom: a.nom, cols: [a.grups.length, l.length, hores(durada(l)), dies(l)], ord: a.nom };
    }),
    equip: () => Object.values(M.equips).map(e => ({ id: e.id, nom: e.nom, cols: [e.tipus, M.sessions.filter(s => s.equipId === e.id).length], ord: e.nom })),
    assignatura: () => {
      const per = {};
      for (const g of Object.values(M.grups)) if (g.assig && g.cat !== 'act') (per[g.assig] ||= []).push(g);
      return Object.entries(per).map(([a, gs]) => {
        const l = gs.flatMap(g => g.sessions), np = new Set(gs.map(g => g.programa).filter(Boolean)).size;
        return { id: a, nom: a, sub: np > 1 ? `${np} programes` : gs[0]?.programa || '', cols: [gs.filter(g => g.permanent).length, gs.filter(g => !g.permanent).length, new Set(gs.flatMap(g => (g.membres || []).map(m => m.id))).size, new Set(l.map(s => s.profId).filter(Boolean)).size, hores(durada(ajunta(l)))], ord: a };
      });
    },
  };
  const capsals = {
    professor: ['Professor/a', 'Classe', 'Tutories i reunions', 'Grups', 'Alumnes', 'Dies'],
    espai: ['Aula', 'Tipus', 'Capacitat', 'Ocupació setmanal', 'dl', 'dt', 'dc', 'dj', 'dv'],
    grup: ['Grup', 'Assignatura', 'Alumnes', 'Titular', 'Horari'],
    alumne: ['Alumne/a', 'Grups', 'Sessions', 'Hores', 'Dies'],
    equip: ['Equip', 'Tipus', 'Sessions'],
    assignatura: ['Assignatura', 'Grups', 'Individuals', 'Alumnes', 'Professorat', 'Hores'],
  };
  const taula = t => {
    const l = files[t]().sort((a, b) => typeof a.ord === 'string' ? a.ord.localeCompare(b.ord) : a.ord - b.ord);
    return `<div class="table-wrap"><table class="hg-taula"><thead><tr>${capsals[t].map((c, i) => `<th class="${i && t !== 'grup' ? 'num' : ''}">${c}</th>`).join('')}</tr></thead><tbody>
      ${l.map(r => `<tr data-cerca="${esc(normalitza(r.nom + ' ' + r.cols.join(' ').replace(/<[^>]*>/g, '')))}"><td><a href="#/horaris/${t}/${encodeURIComponent(r.id)}">${esc(r.nom)}</a>${r.sub ? ` <small class="muted">${esc(r.sub)}</small>` : ''}</td>
        ${r.cols.map(c => `<td class="${t !== 'grup' ? 'num' : ''}">${r.html ? c : esc(c)}</td>`).join('')}
        ${r.calor ? r.calor.map(p => `<td class="num calor" style="--p:${p ?? 0}">${p == null ? '' : p + '%'}</td>`).join('') : ''}</tr>`).join('')}
    </tbody></table></div>`;
  };
  const tipusConf = { espai: 'aula', professor: 'professor/a', alumne: 'alumne/a' };
  const sesHores = durada(lect);

  main.innerHTML = `${capcalera(M, 'Horaris i aules', '', '<a class="btn btn-ghost" href="#/horaris/lliures" data-admin>Aules lliures</a>', '', true)}
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><b>${lect.length}</b><span>classes a la setmana · ${hores(sesHores)}</span></div>
      <div class="card kpi"><b>${Object.values(M.grups).filter(g => g.sessions.length && !g.permanent).length}</b><span>classes individuals</span></div>
      <div class="card kpi"><b>${Object.values(M.grups).filter(g => g.permanent).length}</b><span>grups (col·lectives, agrupacions, llenguatge…)</span></div>
      <div class="card kpi"><b>${new Set(lect.map(s => s.espaiId).filter(Boolean)).size}</b><span>aules en ús · ${Object.keys(M.alumnes).length} alumnes amb horari</span></div>
    </div>
    ${araAlCentre(M)}
    ${confs.length ? `<details class="card hg-avisos" style="margin-bottom:16px"><summary><strong>${confs.length} solapament${confs.length === 1 ? '' : 's'}</strong> <small class="muted">— dues sessions a la mateixa hora a la mateixa aula, amb el mateix professor o amb el mateix alumne</small></summary>
      <ul class="list">${confs.map(c => `<li><span class="tag">${tipusConf[c.tipus]}</span><span><a href="#/horaris/${c.tipus}/${encodeURIComponent(c.clau)}">${esc(c.nom)}</a> · ${DIES[c.a.dia]} ${hhmm(Math.max(c.a.ini, c.b.ini))}–${hhmm(Math.min(c.a.fi, c.b.fi))}<br><small>${esc(titolSessio(c.a))} (${hhmm(c.a.ini)}–${hhmm(c.a.fi)}) i ${esc(titolSessio(c.b))} (${hhmm(c.b.ini)}–${hhmm(c.b.fi)})</small></span></li>`).join('')}</ul></details>` : ''}
    <div class="card">
      <div class="hg-filtres">
        <div class="seg" role="tablist">${Object.entries(TIPUS).filter(([k]) => k !== 'grup').map(([k, v]) => `<button data-pest="${k}" aria-pressed="${k === pestanya}">${v.nom}</button>`).join('')}</div>
        <input type="search" placeholder="Cerca…" data-cerca-horaris style="max-width:260px">
      </div>
      <div data-llista>${taula(pestanya)}</div>
      <p class="muted" style="font-size:.8rem;margin:10px 0 0" data-nota-pest>${pestanya === 'espai' ? 'Percentatge d\'ocupació de cada dia sobre la franja en què hi ha classes a l\'edifici.' : ''}</p>
    </div>
    ${llevadesGestio(M)}`;
  lligaHores(main, M, '', [], refresca);
  lligaComuns(main, M, refresca, () => ({ nom: 'centre', sess: [] }), 'professor');
  const filtra = () => {
    const q = normalitza($('[data-cerca-horaris]', main).value);
    $$('[data-llista] tbody tr', main).forEach(tr => { tr.hidden = q && !tr.dataset.cerca.includes(q); });
  };
  $('[data-cerca-horaris]', main).oninput = filtra;
  $$('[data-pest]', main).forEach(b => b.onclick = () => {
    pestanya = b.dataset.pest;
    $$('[data-pest]', main).forEach(x => x.setAttribute('aria-pressed', x === b));
    $('[data-llista]', main).innerHTML = taula(pestanya);
    $('[data-nota-pest]', main).textContent = pestanya === 'espai' ? 'Percentatge d\'ocupació de cada dia sobre la franja en què hi ha classes a l\'edifici.' : '';
    filtra();
  });
}

// Ara al centre: les classes que es fan en aquest moment (aula, professor i grup) i les properes d'avui
export function araAlCentre(M) {
  const ara = new Date(), avui = isoDia(ara), dia = (ara.getDay() + 6) % 7, min = ara.getHours() * 60 + ara.getMinutes();
  if (M.noLectius?.get(avui)) return '';
  const delDia = M.sessions.filter(x => x.tipus === 'l' && x.dia === dia && actiu(x, avui, M));
  if (!delDia.length) return '';
  const enMarxa = delDia.filter(x => x.ini <= min && min < x.fi).sort((a, b) => (M.espais[a.espaiId]?.nom || '').localeCompare(M.espais[b.espaiId]?.nom || '', 'ca', { numeric: true }));
  const seg = delDia.filter(x => x.ini > min).map(x => x.ini).sort((a, b) => a - b)[0];
  const nSeg = seg != null ? delDia.filter(x => x.ini === seg).length : 0;
  const aules = new Set(enMarxa.map(x => x.espaiId).filter(Boolean)).size;
  const resum = enMarxa.length
    ? `<strong>${enMarxa.length} classe${enMarxa.length === 1 ? '' : 's'} ara</strong> <span class="muted">· ${aules} aul${aules === 1 ? 'a' : 'es'} ocupad${aules === 1 ? 'a' : 'es'}${seg != null ? ` · ${nSeg} més a les ${hhmm(seg)}` : ''}</span>`
    : seg != null ? `<strong>Ara no hi ha classe</strong> <span class="muted">· la propera, a les ${hhmm(seg)} (${nSeg})</span>` : '<strong>Avui ja no hi ha més classes</strong>';
  const fila = x => `<li><span class="ara-aula">${M.espais[x.espaiId] ? fitxa('espai', x.espaiId, M.espais[x.espaiId].nom) : '—'}</span><a href="#/horaris/grup/${encodeURIComponent(x.grup?.id || '')}">${esc(titolSessio(x))}</a><span class="muted">${M.profs[x.profId] ? fitxa('professor', x.profId, M.profs[x.profId].nom) : ''}</span><small class="muted">fins a les ${hhmm(x.fi)}</small></li>`;
  return `<details class="card ara-centre" style="margin-bottom:16px" ${enMarxa.length ? '' : 'data-buit'}><summary><i class="ara-punt${enMarxa.length ? ' viu' : ''}"></i>${resum}</summary>
    ${enMarxa.length ? `<ul class="ara-llista">${enMarxa.map(fila).join('')}</ul>` : ''}</details>`;
}

// Substitucions (com Teachworks): si un professor falta un dia, quines classes queden afectades,
// quants alumnes hi ha i quins professors són al centre i lliures a cada franja
// iso: el dia que surt triat d'entrada (avui, si no se'n diu cap)
export function finestraSubstitucio(M, profId, iso = '') {
  const p = M.profs[profId];
  let dia = iso || isoDia(new Date());
  const lliuresA = (s, iso, d) => {
    const alCentre = M.sessions.filter(x => x.dia === d && x.profId && x.profId !== profId && actiu(x, iso, M));
    const ocupats = new Set(alCentre.filter(x => x.ini < s.fi && s.ini < x.fi).map(x => x.profId));
    const lliures = [...new Set(alCentre.map(x => x.profId))].filter(id => !ocupats.has(id) && M.profs[id] && !esBaixa(M.profs[id], iso));
    // Primer qui fa classe de la mateixa assignatura
    const mateixa = new Set(M.sessions.filter(x => x.tipus === 'l' && x.grup?.assignatura && x.grup.assignatura === s.grup?.assignatura).map(x => x.profId));
    return lliures.sort((a, b) => mateixa.has(b) - mateixa.has(a) || M.profs[a].nom.localeCompare(M.profs[b].nom, 'ca')).map(id => ({ id, nom: M.profs[id].nom, mateixa: mateixa.has(id) }));
  };
  const pinta = dlg => {
    const d = (dataLocal(dia).getDay() + 6) % 7;
    const festa = M.noLectius.get(dia);
    const ses = festa ? [] : ajunta(M.sessions.filter(s => s.profId === profId && s.tipus === 'l' && s.dia === d && actiu(s, dia, M))).sort((a, b) => a.ini - b.ini);
    const nAl = new Set(ses.flatMap(s => s.alumnes || [])).size;
    const res = $('[data-res]', dlg);
    res.innerHTML = festa ? `<p class="note festiu">${esc(festa)}: no hi ha classe.</p>`
      : !ses.length ? '<p class="muted">Aquest dia no té classes.</p>'
      : `<p><strong>${ses.length} classe${ses.length === 1 ? '' : 's'}</strong> · ${nAl} alumne${nAl === 1 ? '' : 's'} afectat${nAl === 1 ? '' : 's'}</p>
        <ul class="subs">${ses.map(s => { const l = lliuresA(s, dia, d); return `<li><span class="subs-h">${hhmm(s.ini)}–${hhmm(s.fi)}</span><span><strong>${fitxa('grup', s.grup?.id, titolSessio(s), { tanca: true })}</strong> <small class="muted">${M.espais[s.espaiId] ? fitxa('espai', s.espaiId, M.espais[s.espaiId].nom, { tanca: true }) + ' · ' : ''}${(n => `${n} ${n === 1 ? 'alumne' : 'alumnes'}`)((s.alumnes || []).length)}</small>
          <small class="subs-l">${l.length ? 'Lliures al centre: ' + l.slice(0, 5).map(x => x.mateixa ? `<b title="Fa classe de la mateixa assignatura">${fitxa('professor', x.id, x.nom, { tanca: true })}</b>` : fitxa('professor', x.id, x.nom, { tanca: true })).join(', ') + (l.length > 5 ? ` i ${l.length - 5} més` : '') : 'Ningú més al centre lliure en aquesta franja'}</small></span></li>`; }).join('')}</ul>
        <div class="actions"><button type="button" class="btn btn-ghost" data-copia-avis>Copia l'avís per a les famílies</button><button type="button" class="btn" data-close>Tanca</button></div>`;
    const cb = $('[data-copia-avis]', dlg);
    if (cb) cb.onclick = () => {
      copia(`Benvolgudes famílies: ${dataLlarga(dia)} ${p?.complet || p?.nom || 'el professor'} no podrà fer classe. Classes afectades: ${ses.map(s => `${titolSessio(s)} (${hhmm(s.ini)}–${hhmm(s.fi)})`).join('; ')}. Disculpau les molèsties.`);
      toast('Avís copiat');
    };
  };
  modal(`<h2>Si ${esc(p?.nom || 'el professor')} falta un dia</h2>
    <form class="form" onsubmit="return false"><label>Dia<input type="date" data-dia value="${dia}" min="${M.curs.inici}" max="${M.curs.fi}"></label></form>
    <div data-res></div>`, dlg => {
    $('[data-dia]', dlg).onchange = e => { if (e.target.value) { dia = e.target.value; pinta(dlg); } };
    pinta(dlg);
  });
}

// Els mesos del curs, per triar-ne un (valor «2026-12», text «desembre 2026»)
const mesosCurs = M => {
  const out = [];
  for (let d = dataLocal(M.curs.inici.slice(0, 7) + '-01'); isoDia(d) <= M.curs.fi; d.setMonth(d.getMonth() + 1)) out.push([isoDia(d).slice(0, 7), d.toLocaleDateString('ca', { month: 'short', year: 'numeric' })]);
  return out;
};

// Aules lliures en un dia i una franja
function vistaLliures(main, M, refresca) {
  const ara = new Date();
  const est = vistaLliures.estat ||= {
    data: isoDia(ara.getDay() === 0 || ara.getDay() === 6 ? diaDe(dilluns(ara), 7) : ara),
    ini: Math.min(Math.max(Math.ceil((ara.getHours() * 60 + ara.getMinutes()) / 15) * 15, hhmmAMinuts(M.opcions?.horari?.inici) ?? 15 * 60), (hhmmAMinuts(M.opcions?.horari?.fi) ?? 21 * 60) - 60), durada: M.opcions?.horari?.durada || 60, edifici: M.seuPrincipal,
  };
  const opcionsHora = [];
  for (let m = 8 * 60; m <= 21 * 60 + 30; m += 15) opcionsHora.push(m);
  const pinta = () => {
    const dt = dataLocal(est.data);
    const dia = (dt.getDay() + 6) % 7;
    const fi = est.ini + est.durada;
    const festa = M.noLectius.get(est.data);
    const aules = Object.values(M.espais).filter(e => e.edifici === est.edifici && e.id !== '28' && /Aula|Sala de prof/.test(e.tipus) || (e.edifici === est.edifici && /Auditori|Biblioteca|Dansa/.test(e.nom)))
      .filter((e, i, l) => l.indexOf(e) === i);
    const del = e => festa ? [] : M.sessions.filter(s => s.espaiId === e.id && s.dia === dia && actiu(s, est.data, M));
    const files = aules.map(e => {
      const l = del(e).sort((a, b) => a.ini - b.ini);
      const ocup = l.filter(s => s.ini < fi && est.ini < s.fi);
      return { e, l, ocup };
    }).sort((a, b) => (a.ocup.length > 0) - (b.ocup.length > 0) || a.e.nom.localeCompare(b.e.nom, 'ca', { numeric: true }));
    // L'eix horari de cada dia va de la primera classe a la darrera (p. ex. el dimecres comença a les 14 h)
    // i les hores buides que queden entremig es pleguen en una tira estreta
    const usades = new Set();
    const marca = (a, b) => { for (let h = Math.floor(a / 60); h < Math.ceil(b / 60); h++) usades.add(h); };
    files.forEach(f => f.l.forEach(s => marca(s.ini, s.fi)));
    marca(est.ini, fi);
    const hs = [...usades].sort((a, b) => a - b);
    const trams = [];
    for (let h = hs[0]; h <= hs.at(-1); h++) {
      const plegat = !usades.has(h), t = trams.at(-1);
      if (t && t.plegat === plegat) t.b = h + 1; else trams.push({ a: h, b: h + 1, plegat });
    }
    const PLEC = .4, W = trams.reduce((n, t) => n + (t.plegat ? PLEC : t.b - t.a), 0);
    const T0 = hs[0] * 60, T1 = (hs.at(-1) + 1) * 60;
    const x = min => {
      let u = 0;
      for (const t of trams) {
        if (min >= t.b * 60) { u += t.plegat ? PLEC : t.b - t.a; continue; }
        if (min > t.a * 60) u += t.plegat ? PLEC * (min - t.a * 60) / ((t.b - t.a) * 60) : (min - t.a * 60) / 60;
        break;
      }
      return u / W * 100;
    };
    const plecs = trams.filter(t => t.plegat).map(t => `<span class="ll-plec" style="left:${x(t.a * 60)}%;width:${x(t.b * 60) - x(t.a * 60)}%" title="De ${t.a} a ${t.b} h no hi ha classes"></span>`).join('');
    const marques = trams.flatMap((t, i) => t.plegat ? [] : Array.from({ length: t.b - t.a + (trams[i + 1] ? 0 : 1) }, (_, k) => t.a + k));
    const lliures = files.filter(f => !f.ocup.length).length;
    $('[data-res]', main).innerHTML = `
      ${festa ? `<div class="note festiu" style="margin-bottom:12px">${esc(festa)}: no hi ha classes.</div>` : ''}
      <p class="hg-resum"><strong>${lliures}</strong> de ${files.length} espais lliures ${DIES[dia]} ${dt.getDate()}/${dt.getMonth() + 1} de ${hhmm(est.ini)} a ${hhmm(fi)}</p>
      <div class="lliures">
        <div class="ll-eix"><span></span><div>${plecs}${marques.map(h => `<i style="left:${x(h * 60)}%">${String(h).padStart(2, '0')}</i>`).join('')}</div></div>
        ${files.map(f => `<div class="ll-fila ${f.ocup.length ? 'ocupada' : 'lliure'}">
          <a href="#/horaris/espai/${encodeURIComponent(f.e.id)}"><strong>${esc(f.e.nom)}</strong>${f.e.capacitat ? ` <small class="muted">${f.e.capacitat}p</small>` : ''}<br><small>${f.ocup.length ? 'Ocupada: ' + f.ocup.map(s => esc(textos(s, 'espai', M).t)).join(', ') : 'Lliure'}</small></a>
          <div class="ll-barra">
            ${plecs}<span class="ll-franja" style="left:${x(est.ini)}%;width:${x(fi) - x(est.ini)}%"></span>
            ${f.l.map(s => `<button class="cat-${s.cat}${s.tipus === 'nl' || s.grup?.programa ? ' prg' : ''}" data-s="${esc(s.id)}" style="${s.tipus === 'l' && s.grup?.programa ? `--pc:${colorPrograma(s.grup.programa)};` : ''}left:${x(Math.max(s.ini, T0))}%;width:${x(Math.min(s.fi, T1)) - x(Math.max(s.ini, T0))}%" title="${esc(`${hhmm(s.ini)}–${hhmm(s.fi)} · ${textos(s, 'espai', M).t}`)}"></button>`).join('')}
          </div></div>`).join('')}
      </div>${llegendaProgrames(files.flatMap(f => f.l))}`;
  };
  main.innerHTML = `${capcalera(M, 'Aules lliures', 'espais')}
    <div class="card" style="margin-bottom:16px"><div class="hg-filtres">
      <label>Dia <input type="date" data-l="data" value="${est.data}" min="${M.curs.inici}" max="${M.curs.fi}"></label>
      <label>Des de <select data-l="ini">${opcionsHora.map(m => `<option value="${m}" ${m === est.ini ? 'selected' : ''}>${hhmm(m)}</option>`).join('')}</select></label>
      <label>Durada <select data-l="durada">${[15, 30, 45, 60, 90, 120, 180].map(m => `<option value="${m}" ${m === est.durada ? 'selected' : ''}>${m < 60 ? m + ' min' : (m / 60).toLocaleString('ca') + ' h'}</option>`).join('')}</select></label>
      <label>Edifici <select data-l="edifici">${[...new Set(Object.values(M.espais).map(e => e.edifici))].map(e => `<option ${e === est.edifici ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
    </div></div>
    <div data-res></div>`;
  lligaComuns(main, M, refresca, () => ({ nom: '', sess: [] }), 'espai');
  $$('[data-l]', main).forEach(el => el.onchange = () => {
    const k = el.dataset.l;
    est[k] = k === 'ini' || k === 'durada' ? Number(el.value) : el.value;
    pinta();
  });
  pinta();
}

// ---------- Marcador (bookmarklet) per copiar els horaris del Gwido ----------
// S'executa dins el Gwido amb la sessió de qui el clica; no envia res enlloc: baixa un fitxer.
function copiaDelGwido() {
  (async () => {
    if (!/gwido\.cat$/.test(location.hostname)) { alert('Obriu aquest marcador amb el Gwido obert i la sessió iniciada.'); return; }
    const t0 = document.title;
    const H = { headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/javascript, */*' } };
    const doc = async u => new DOMParser().parseFromString(await (await fetch(u)).text(), 'text/html');
    const files = d => [...d.querySelectorAll('table tr')].filter(r => r.cells.length > 3 && !r.querySelector('th'));
    const txt = c => (c?.innerText || '').trim().replace(/\s+/g, ' ');
    const dec = s => s.replace(/\\(.)/g, (m, c) => ({ n: '\n', t: '\t' }[c] ?? c));
    const taulaJS = (t, idTaula) => {
      const m = t.match(new RegExp("\\$\\('#" + idTaula + "'\\)\\.html\\(\"((?:[^\"\\\\]|\\\\.)*)\"\\)"));
      return m ? [...new DOMParser().parseFromString('<table>' + dec(m[1]) + '</table>', 'text/html').querySelectorAll('tr')] : [];
    };
    const pool = async (llista, fn, n = 6) => { const q = [...llista]; let fet = 0; await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const x = q.shift(); try { await fn(x); } catch (e) { console.warn(e); } document.title = `Copiant horaris… ${++fet}/${llista.length}`; } })); };
    const info = q => fetch('/gestio/horaris/actualitza_info_sessions?' + new URLSearchParams({ grup_id: '', equip_id: '', equip_gestor_id: '', conserge_id: '', contacte_id: '', ...q }), H).then(r => r.text());

    const L = await doc('/gestio/grups?stkli=2&stk0n=is&stk0v=&stk1n=inclou_no_permanents&stk1v=1&pp=5000');
    const grups = files(L).filter(r => r.cells.length > 5).map(r => { const c = [...r.cells].map(txt); return { id: c[0], nom: c[1], alumnes: +c[2] || 0, places: +c[3] || 0, assignatura: c[4], nivell: c[5], titular: c[6], permanent: c[7] === 'Sí', sessions: [], membres: [] }; });
    if (!grups.length) { alert('No he trobat els grups. Comprovau que teniu la sessió iniciada.'); return; }
    await pool(grups, async g => {
      const t = await info({ grup_id: g.id });
      g.sessions = taulaJS(t, 'taula_sessions').filter(r => r.cells.length > 5).map(r => {
        const c = [...r.cells].map(txt);
        const esp = r.querySelector('a[href*="/gestio/espais/"]');
        const pr = r.querySelector('a[href*="/gestio/professors/"], a[href*="/gestio/equips/"]');
        const [ini, fi] = (c[1] || '').split(' - ');
        return { sessio: r.querySelector('a[href*="/sessions/"]')?.getAttribute('href').match(/sessions\/(\d+)/)?.[1], dia: c[0], inici: ini, final: fi,
          espai: txt(esp), espaiId: esp?.getAttribute('href').match(/espais\/(\d+)/)?.[1] || '', prof: txt(pr), profId: pr?.getAttribute('href').split('/')[3] || '',
          profTipus: pr?.getAttribute('href').includes('equips') ? 'equip' : 'professor', periodicitat: c.find(x => /setman/.test(x)) || '',
          des: (c.find(x => /^des del/.test(x)) || '').replace('des del dia ', ''), fins: (c.find(x => /^fins/.test(x)) || '').replace(/^fins (al dia |a )/, '') };
      });
      const d = await doc(`/gestio/grups/${encodeURIComponent(g.id)}/edit`);
      const tm = [...d.querySelectorAll('table')].find(x => /Rol dins el grup/.test(x.innerText));
      g.membres = tm ? [...tm.querySelectorAll('tr')].filter(x => x.cells.length > 2 && !x.querySelector('th')).map(x => ({ id: txt(x.cells[0]), nom: txt(x.cells[1]) })) : [];
      const fons = d.querySelector('[name="grup[css_background_color]"]')?.value;
      if (fons && fons.toUpperCase() !== 'FFFFFF') g.fons = '#' + fons;
    });
    const R = await doc('/gestio/horaris/reunions/edit');
    const opts = n => [...R.querySelectorAll(`select[name="sessio_no_lectiva[${n}]"] option`)].map(o => ({ id: o.value, etiqueta: o.textContent.trim() })).filter(o => o.id);
    const noLectives = [];
    for (const [tipus, param, l] of [['equip', 'equip_id', opts('equip_id')], ['gestor', 'equip_gestor_id', opts('equip_gestor_id')]]) {
      await pool(l, async o => {
        const s = taulaJS(await info({ [param]: o.id }), 'taula_sessions_no_lectives').filter(x => x.cells.length > 3).map(x => ({
          sessio: x.querySelector('a[href*="/sessions"]')?.getAttribute('href').match(/(\d+)/)?.[1], cel: [...x.cells].map(txt).filter(Boolean),
          espaiId: x.querySelector('a[href*="/gestio/espais/"]')?.getAttribute('href').match(/espais\/(\d+)/)?.[1] || '' }));
        if (s.length) noLectives.push({ tipus, id: o.id, etiqueta: o.etiqueta, sessions: s });
      });
    }
    let d = await doc('/gestio/espais?pp=500');
    const espais = files(d).map(r => { const c = [...r.cells].map(txt); return { id: r.querySelector('a[href*="/gestio/espais/"]')?.getAttribute('href').match(/espais\/(\d+)/)?.[1], codi: c[0], nom: c[1], tipus: c[2], vigent: c[3] === 'Sí', capacitat: +c[4] || null, superficie: +String(c[5]).replace(',', '.') || null, edifici: c[6] }; });
    d = await doc('/gestio/professors?pp=500');
    const professors = files(d).map(r => ({ id: txt(r.cells[0]), nom: txt(r.cells[1]), correu: (txt(r.cells[4]).toLowerCase().match(/[^\s,;]+@conservatoridemanacor\.es/) || [''])[0] }));
    d = await doc('/gestio/equips?pp=500');
    const equips = files(d).map(r => { const c = [...r.cells].map(txt); return { id: r.querySelector('a[href*="/gestio/equips/"]')?.getAttribute('href').split('/')[3], nom: c[0], tipus: c[1], membres: c[7] || '' }; });
    const b = new Blob([JSON.stringify({ font: 'Gwido-horaris', copiat: new Date().toISOString(), espais, professors, equips, grups, noLectives })], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: 'gwido-horaris.json' });
    document.body.append(a); a.click();
    document.title = t0;
    alert(`Copiats ${grups.length} grups (${grups.reduce((s, g) => s + g.sessions.length, 0)} sessions) i ${noLectives.reduce((s, n) => s + n.sessions.length, 0)} sessions no lectives. Ara importau el fitxer a l'aplicació.`);
  })();
}
export const codiMarcadorHoraris = () => 'javascript:' + encodeURIComponent(`(${copiaDelGwido.toString()})()`.replace(/\n\s*/g, ' '));

// Per a la pàgina d'inici: classes d'avui (si hi ha còpia)
export async function resumAvui() {
  const M = await carregaModel().catch(() => null);
  if (!M) return null;
  const avui = new Date(), iso = isoDia(avui), dia = (avui.getDay() + 6) % 7;
  const l = M.sessions.filter(s => s.tipus === 'l' && s.dia === dia && actiu(s, iso, M));
  return { classes: l.length, festa: M.noLectius.get(iso) || '' };
}
