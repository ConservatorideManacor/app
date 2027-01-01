import { opcionsProfessorat, tutorsVisibles, noHiEs } from './professorat.js';
import { tocaSetmana } from './setmanes.js';
import { $, $$, esc, modal, toast, descarrega, normalitza, isoDia, dataLocal, dataLlarga, store, confirma, avisa, fitxa, dades, quadreBloc } from './util.js';
import {
  carregaModel, hhmm, DIES, actiu, ajunta, textos, titolSessio, graella, llegendaProgrames, dilluns, diaDe,
  lligaComuns, setmanaActual, navSetmana, finestraCopia, hores, assigCurta, senseHorarisServidor, potEditar,
} from './horaris.js';
import { justificacionsPendents } from './absencies.js';
import { ambServidor, assistenciaServidor, perfil, tutoriesServidor } from './servidor.js';

/* Assistència
 * ---------------------------------------------------------------
 * Control d'assistència com al Gwido: el professor passa llista de cada sessió que té a l'horari
 * i marca cada alumne amb A (assisteix), R (retard), S (sortida abans d'hora) o F (falta), justificat
 * (J) o injustificat (I), amb el motiu i observacions. Les absències avisades per endavant
 * (absències previstes) surten ja marcades com a falta justificada.
 *
 * Sense servidor, tot es guarda NOMÉS en aquest navegador (IndexedDB). Amb servidor (js/config.js),
 * es guarda al servidor i cadascú només hi veu i hi escriu el que li toca (supabase/esquema.sql).
 */

export const MARQUES = {
  A: { nom: 'Assisteix', classe: 'a' },
  RJ: { nom: 'Retard justificat', classe: 'j' },
  SJ: { nom: 'Sortida justificada (ha marxat abans)', classe: 'j' },
  FJ: { nom: 'Falta justificada', classe: 'j' },
  RI: { nom: 'Retard injustificat', classe: 'i' },
  SI: { nom: 'Sortida injustificada (ha marxat abans)', classe: 'i' },
  FI: { nom: 'Falta injustificada', classe: 'i' },
};
// Motius de justificació (els mateixos que el Gwido)
export const MOTIUS_LLISTA = [
  [6, 'Malaltia o lesió'],
  [5, 'Visita o operació mèdica'],
  [9, 'Activitat familiar (vacances, viatge, celebració, defunció…)'],
  [3, 'Activitat del propi centre (sortida, setmana especial…)'],
  [4, 'Activitat d\'un altre centre o entitat'],
  [13, 'Activitat laboral o professional'],
  [1, 'Convalidació o exempció'],
  [2, 'Sanció (prohibició d\'assistir a classe)'],
  [7, 'Requeriment judicial'],
  [8, 'Condicions meteorològiques adverses'],
  [10, 'Activitat religiosa'],
  [11, 'Incidència del transport públic'],
  [12, 'Dificultat de transport amb vehicle privat'],
  [0, 'Altres'],
];
export const MOTIUS = Object.fromEntries(MOTIUS_LLISTA);
// Botons de la llista: el tipus, i després (si no és present) justificada o no → codi A, RJ, SI, FJ…
const TIPUS_M = [['A', 'Present', 'a'], ['R', 'Retard', 'r'], ['S', 'Surt abans', 'r'], ['F', 'Falta', 'f']];
const NOMS_RESUM = { R: ['retard', 'retards'], S: ['sortida', 'sortides'], F: ['falta', 'faltes'] };
const DC = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
const DIES_LLARGS = ['Dilluns', 'Dimarts', 'Dimecres', 'Dijous', 'Divendres', 'Dissabte', 'Diumenge'];
const esJust = t => /J$/.test(t);
const esFalta = t => t && t !== 'A';
const dc = iso => iso.split('-').reverse().join('/');
const diaSet = iso => (dataLocal(iso).getDay() + 6) % 7;

// ---------- Magatzem (IndexedDB) ----------
const DB = 'conservatori-manacor-assistencia';
let dbp = null;
function obre() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('controls', { keyPath: 'clau' });
      r.result.createObjectStore('previstes', { keyPath: 'id', autoIncrement: true });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tots(store) {
  const db = await obre();
  return new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function opera(store, fn) {
  const db = await obre();
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
  });
}
const local = {
  carrega: async () => ({ controls: await tots('controls'), previstes: await tots('previstes') }),
  desaControl: c => opera('controls', s => s.put(c)),
  esborraControl: clau => opera('controls', s => s.delete(clau)),
  desaPrevista: p => opera('previstes', s => s.put(p)),
  esborraPrevista: id => opera('previstes', s => s.delete(id)),
};
const magatzem = ambServidor ? assistenciaServidor : local;
let cache = null;
export async function carrega() {
  if (cache) return cache;
  const { controls: files, previstes: guardades } = await magatzem.carrega();
  // L'avaluació (js/notes.js) es guarda a les mateixes taules: notes, informes, actes i quan s'han consultat.
  // Les respostes de la preinscripció (js/preinscripcio.js) també són a «previstes»
  const controls = files.filter(c => !c.tipus), totes = guardades.filter(p => !['consulta', 'continuitat', 'sollicitud'].includes(p.tipus));
  // Les justificacions de faltes passades (js/absencies.js) van a la mateixa taula que les absències avisades
  const previstes = totes.filter(p => p.tipus !== 'justificacio'), justificacions = totes.filter(p => p.tipus === 'justificacio');
  const perSessio = new Map(); // «idSessió|data» → control (també per a cada grup d'una classe conjunta)
  for (const c of controls) for (const s of c.sessions) perSessio.set(`${s}|${c.data}`, c);
  cache = { controls, previstes, justificacions, perSessio };
  return cache;
}
const desaControl = async c => { cache = null; await magatzem.desaControl(c); };
const esborraControl = async clau => { cache = null; await magatzem.esborraControl(clau); };
const desaPrevista = async p => { cache = null; await magatzem.desaPrevista(p); };
const esborraPrevista = async id => { cache = null; await magatzem.esborraPrevista(id); };
export const oblidaAssistencia = () => { cache = null; };
// Qui signa les llistes: el nom de qui ha entrat o el professor triat en aquest navegador
const qui = async () => (await perfil())?.nom || store.get('jo', '');
// Per al portal d'absències (js/absencies.js)
export { desaPrevista, esborraPrevista, desaControl, finestraPrevista, qui, esJust, esFalta, dc };

// ---------- Sessions de cada professor ----------
// Bloc = sessió (o classe conjunta) amb identificador estable
const idsBloc = b => (b.junts || [b]).map(x => x.id).sort();
const clauBloc = b => idsBloc(b)[0];
const alumnesBloc = b => [...new Set((b.junts || [b]).flatMap(x => x.alumnes))];
const grupsBloc = b => (b.junts || [b]).map(x => x.grup).filter(Boolean);
// Nom d'una classe amb enllaços: cada grup a la seva fitxa; una classe individual, a la fitxa de l'alumne
const individual = g => !g.permanent && (g.membres || []).length === 1;
const enllacGrup = (g, text) => individual(g) ? fitxa('alumne', g.membres[0].id, text) : fitxa('grup', g.id, text);
const titolClasse = (b, M, nom = g => g.mostra) => grupsBloc(b).length ? grupsBloc(b).map(g => enllacGrup(g, nom(g))).join(' + ') : esc(textos(b, 'professor', M).t);
const aula = (M, id, buit = '') => M.espais[id] ? fitxa('espai', id, M.espais[id].nom) : esc(buit);
const nomAlumne = (M, id) => fitxa('alumne', M.alumnes[id] ? id : '', M.alumnes[id]?.nom || 'Alumne/a');
// Alumnat d'una classe, plegat: «12 alumnes ▾» i, en obrir-ho, cada alumne amb enllaç a la seva fitxa
function alumnesPlegats(b, M) {
  const al = alumnesBloc(b).map(id => M.alumnes[id]).filter(Boolean).sort((x, y) => x.nom.localeCompare(y.nom, 'ca'));
  const n = alumnesBloc(b).length, txt = `${n} alumne${n === 1 ? '' : 's'}`;
  if (!al.length || grupsBloc(b).every(individual)) return '';
  return `<details class="al-plega"><summary>${txt}</summary><span class="chips">${al.map(a => fitxa('alumne', a.id, a.nom, { cls: 'chip' })).join('')}</span></details>`;
}

function equipsDe(M, profId) {
  const p = M.profs[profId];
  if (!p?.complet) return new Set();
  const n = normalitza(p.complet);
  return new Set(Object.values(M.equips).filter(e => (e.membres || '').split(',').some(m => normalitza(m.trim()) === n)).map(e => e.id));
}
export function sessionsDe(M, profId) {
  const eq = equipsDe(M, profId);
  return M.sessions.filter(s => s.profId === profId || (s.equipId && eq.has(s.equipId)));
}
// Sessions lectives (blocs) d'un professor en un dia concret
// Si no era una setmana que tocava però s'hi va passar llista, també hi surt: l'assistència no s'amaga mai
const ambLlista = (A, s, iso) => s.cada > 1 && !!A && !!controlDe(A, s, iso);
function blocsDia(M, profId, iso, A) {
  if (M.noLectius.has(iso)) return [];
  const d = diaSet(iso);
  return ajunta(sessionsDe(M, profId).filter(s => s.tipus === 'l' && s.dia === d && (actiu(s, iso, M) || ambLlista(A, s, iso)))).sort((a, b) => a.ini - b.ini);
}
// Totes les sessions lectives d'un professor entre dues dates, amb la data de cada una
function ocurrencies(M, sess, des, fins, A) {
  const out = [];
  for (const b of ajunta(sess.filter(s => s.tipus === 'l'))) {
    // mogut: el dia que a l'app es va canviar de dia o de professor; el que hi havia abans ja no es demana
    const d0 = dataLocal([des, M.curs.inici, b.des || '', b.mogut || ''].sort().pop());
    const fi = [fins, M.curs.fi, b.fins || '9999'].sort()[0];
    while ((d0.getDay() + 6) % 7 !== b.dia) d0.setDate(d0.getDate() + 1);
    for (const d = d0; isoDia(d) <= fi; d.setDate(d.getDate() + 7)) {
      const iso = isoDia(d);
      if (!M.noLectius.has(iso) && (tocaSetmana(b, iso, M.noLectius) || ambLlista(A, b, iso))) out.push({ b, iso });
    }
  }
  return out.sort((x, y) => x.iso.localeCompare(y.iso) || x.b.ini - y.b.ini);
}
// Ha passat (o està passant) la sessió?
const minAra = () => { const a = new Date(); return a.getHours() * 60 + a.getMinutes(); };
const jaHaComencat = (b, iso) => iso < isoDia(new Date()) || (iso === isoDia(new Date()) && b.ini <= minAra());
// (també la que es va passar a la sessió igual del titular, si ara la fa un substitut)
const controlDe = (A, b, iso) => [...idsBloc(b), ...(b.junts || [b]).flatMap(x => x.fos || [])].map(id => A.perSessio.get(`${id}|${iso}`)).find(Boolean) || null;

// Absència prevista que cobreix un alumne en una sessió
function previstaDe(A, alumneId, iso, ini, fi) {
  return A.previstes.find(p => p.alumneId === alumneId && p.des <= iso && iso <= (p.fins || p.des)
    && (p.ini == null || (p.ini < fi && ini < p.fi)));
}

// Botó per passar llista des del detall d'una sessió (horaris)
export function botoLlista(s, iso, M) {
  if (s.tipus !== 'l' || M.noLectius.has(iso) || iso > isoDia(new Date())) return '';
  return `<a class="btn btn-sm nomes-prof" href="#/llista/${encodeURIComponent(s.id)}/${iso}" data-close>Passa llista · ${DC[s.dia]} ${dataLocal(iso).getDate()}/${dataLocal(iso).getMonth() + 1}</a>`;
}

// ---------- «El meu horari» ----------
let graellaOberta = false; // en canviar de setmana no s'ha de tornar a plegar
let diaMeu = null;
export async function vistaMeu(main) {
  const M = await carregaModel();
  const refresca = () => vistaMeu(main);
  if (!M) return senseCopia(main, 'El meu horari', refresca);
  const P = await perfil();
  if (P?.rol === 'alumne') return vistaMevaAlumne(main, M, P);
  const A = await carrega();
  setmanaActual(M);
  let jo = P?.rol === 'professor' ? P.profId : store.get('jo', '') || P?.profId || '';
  jo = M.profs[jo] ? M.quiFa(jo) : '';
  const profs = Object.values(M.profs).filter(p => M.sessions.some(s => s.profId === p.id)).sort((a, b) => a.nom.localeCompare(b.nom));
  const selector = P?.rol === 'professor' ? '' : `<label class="jo">${P ? 'Mostra' : 'Som'} <select data-jo><option value="">— triau qui sou —</option>${opcionsProfessorat(profs, jo)}</select></label>`;

  if (!jo && P?.rol === 'professor') {
    main.innerHTML = `<div class="page-head"><div><h1>El meu horari</h1></div></div>
      <div class="card empty"><h2>No trobam el vostre horari</h2><p>El vostre compte (${esc(P.email)}) encara no està lligat a cap professor dels horaris, o no teniu cap classe assignada. Demanau-ho a l'equip directiu.</p></div>`;
    return;
  }
  if (!jo) {
    main.innerHTML = `<div class="page-head"><div><h1>El meu horari</h1>
      <p>Horari setmanal i llistes pendents.</p></div></div>
      <div class="card empty"><h2>Qui sou?</h2><p>Triau el vostre nom; aquest navegador el recordarà.</p>${selector}</div>`;
    $('[data-jo]', main).onchange = e => { store.set('jo', e.target.value); refresca(); };
    return;
  }

  const p = M.profs[jo];
  const avui = isoDia(new Date());
  diaMeu ||= avui;
  const sess = sessionsDe(M, jo);
  const blocs = blocsDia(M, jo, diaMeu, A);
  const nl = sess.filter(s => s.tipus === 'nl' && s.dia === diaSet(diaMeu) && actiu(s, diaMeu, M) && !M.noLectius.has(diaMeu)).sort((a, b) => a.ini - b.ini);
  const pendents = ocurrencies(M, sess, M.curs.inici, avui, A).filter(o => jaHaComencat(o.b, o.iso) && !controlDe(A, o.b, o.iso));
  const festa = M.noLectius.get(diaMeu);
  const estat = (b, iso) => {
    const c = controlDe(A, b, iso);
    if (c) {
      const f = Object.values(c.alumnes).filter(x => esFalta(x.t)).length;
      return `<span class="pill ok">✓ Llista passada${f ? ` · ${f} absènci${f > 1 ? 'es' : 'a'}` : ''}</span>`;
    }
    return jaHaComencat(b, iso) ? '<span class="pill pendent">Pendent</span>' : '<span class="pill">Encara no ha començat</span>';
  };
  const marca = (s, iso) => s.tipus === 'l' && !M.noLectius.has(iso) && jaHaComencat(s, iso) ? (controlDe(A, s, iso) ? ' fet' : ' pendent') : '';
  const fDia = dataLocal(diaMeu);
  // La setmana actual, dia per dia (de dilluns a dissabte)
  const dl = dataLocal(avui); dl.setDate(dl.getDate() - diaSet(avui));
  const setmana = [0, 1, 2, 3, 4, 5].map(k => {
    const d = new Date(dl); d.setDate(d.getDate() + k); const iso = isoDia(d);
    return { iso, festa: M.noLectius.get(iso), bl: blocsDia(M, jo, iso, A), nls: M.noLectius.has(iso) ? [] : sess.filter(x => x.tipus === 'nl' && x.dia === k && actiu(x, iso, M)).sort((a, b) => a.ini - b.ini) };
  }).filter(x => x.bl.length || x.nls.length || diaSet(x.iso) < 5);

  main.innerHTML = `<div class="page-head"><div><h1>${esc(p.complet || p.nom)}</h1>
      <p class="muted" style="font-size:.85rem">${selector}${selector ? ' · ' : ''}<a href="#/horaris/professor/${encodeURIComponent(jo)}">vista d'horaris</a></p></div>
      <div class="hg-accions"><button class="btn btn-ghost" data-ics>Afegeix-lo a un altre calendari</button></div></div>

    ${pendents.length ? `<a class="note warn nota-enllac" href="#/llistes">${selector ? `${esc(p.nom)} té` : 'Teniu'} <strong>${nLlistes(pendents.length)}</strong>. Veure-les a Assistència</a>` : ''}
    <section class="card meu-avui">
        <div class="meu-dia"><button class="btn btn-ghost btn-sm" data-dia="-1" aria-label="Dia anterior">‹</button>
          <h2>${diaMeu === avui ? 'Avui, ' : ''}${esc(dataLlarga(diaMeu))}</h2>
          <button class="btn btn-ghost btn-sm" data-dia="1" aria-label="Dia següent">›</button>
          ${diaMeu !== avui ? '<button class="btn btn-ghost btn-sm" data-dia="0">Avui</button>' : ''}</div>
        ${festa ? `<div class="note festiu">${esc(festa)}: no hi ha classes.</div>` : ''}
        ${!festa && !blocs.length && !nl.length ? `<p class="muted">Aquest dia ${selector ? 'no té' : 'no teniu'} cap classe.</p>` : ''}
        <ul class="list classes">${blocs.map(b => {
          const g = grupsBloc(b);
          return `<li><span class="hora">${hhmm(b.ini)}<small>${hhmm(b.fi)}</small></span>
            <span><strong>${titolClasse(b, M)}</strong><br><small class="muted">${[aula(M, b.espaiId), g.length === 1 && !g[0].permanent ? esc(assigCurta(g[0].assignatura)) : ''].filter(Boolean).join(' · ')}</small>${alumnesPlegats(b, M) || '<br>'}${estat(b, diaMeu)}</span>
            ${diaMeu <= avui ? `<a class="btn btn-sm ${controlDe(A, b, diaMeu) ? 'btn-ghost' : ''}" href="#/llista/${encodeURIComponent(clauBloc(b))}/${diaMeu}">${controlDe(A, b, diaMeu) ? 'Revisa' : 'Passa llista'}</a>` : ''}</li>`;
        }).join('')}
        ${nl.map(s => `<li class="nl"><span class="hora">${hhmm(s.ini)}<small>${hhmm(s.fi)}</small></span><span>${esc(s.titol)}<br><small class="muted">${[aula(M, s.espaiId), M.equips[s.equipId] ? fitxa('equip', s.equipId, M.equips[s.equipId].nom) : ''].filter(Boolean).join(' · ') || 'Tutoria o reunió'}</small></span></li>`).join('')}</ul>
    </section>

    <section class="card" style="margin-top:16px">
      <div class="card-cap"><h2>${selector ? 'La setmana' : 'La meva setmana'}</h2><span class="muted" style="font-size:.85rem">${hores(ajunta(sess.filter(s => s.tipus === 'l')).reduce((t, s) => t + s.fi - s.ini, 0))} de classe · ${hores(sess.filter(s => s.tipus === 'nl').reduce((t, s) => t + s.fi - s.ini, 0))} de tutories i reunions</span></div>
      <div class="setmana-resum">${setmana.map(({ iso, bl, nls, festa: f }) => `<div class="sr-dia${iso === avui ? ' avui' : ''}${!bl.length && !nls.length && !f ? ' buit' : ''}">
        <button type="button" class="sr-cap" data-vesdia="${iso}">${DIES_LLARGS[diaSet(iso)]} <small>${dataLocal(iso).getDate()}/${dataLocal(iso).getMonth() + 1}</small></button>
        ${f ? `<p class="muted sr-festa">${esc(f)}</p>` : !bl.length && !nls.length ? '<p class="muted sr-festa">—</p>' : `<ul>${[...bl.map(b => ({ ini: b.ini, h: `<li><b>${hhmm(b.ini)}</b> ${titolClasse(b, M)}${M.espais[b.espaiId] ? ` <small>${aula(M, b.espaiId)}</small>` : ''}</li>` })), ...nls.map(x => ({ ini: x.ini, h: `<li class="nl"><b>${hhmm(x.ini)}</b> ${esc(x.titol)}${M.espais[x.espaiId] ? ` <small>${aula(M, x.espaiId)}</small>` : ''}</li>` }))].sort((x, y) => x.ini - y.ini).map(x => x.h).join('')}</ul>`}
      </div>`).join('')}</div>
      <details class="graella-plegada"${graellaOberta ? ' open' : ''}><summary>Veure la graella completa</summary>
        ${navSetmana()}
        ${graella(sess, 'professor', M, setmanaActual(M), { marca, hiEs: (s, iso) => ambLlista(A, s, iso) })}
        ${llegendaProgrames(sess)}
        <p class="muted hg-marques"><span class="hb-m fet"></span> llista passada <span class="hb-m pendent"></span> pendent de passar</p>
      </details>
    </section>`;

  lligaComuns(main, M, refresca, () => ({ nom: p.nom, sess }), 'professor');
  if (selector) $('[data-jo]', main).onchange = e => { store.set('jo', e.target.value); refresca(); };
  $('.graella-plegada', main).ontoggle = e => { graellaOberta = e.target.open; };
  $$('[data-vesdia]', main).forEach(b => b.onclick = () => { diaMeu = b.dataset.vesdia; refresca(); });
  $$('[data-dia]', main).forEach(b => b.onclick = () => {
    const n = Number(b.dataset.dia);
    if (!n) diaMeu = avui;
    else { const d = dataLocal(diaMeu); do d.setDate(d.getDate() + n); while (d.getDay() === 0); diaMeu = isoDia(d); }
    refresca();
  });
}

// ---------- Alumne o tutor: el seu horari i la seva assistència ----------
async function vistaMevaAlumne(main, M, P) {
  const ids = P.alumneIds.filter(id => M.alumnes[id]);
  setmanaActual(M);
  const refresca = () => vistaMeu(main);
  if (!ids.length) {
    main.innerHTML = `<div class="page-head"><div><h1>El meu horari</h1></div></div>
      <div class="card empty"><h2>No trobam el vostre horari</h2><p>El vostre compte (${esc(P.email)}) encara no està lligat a cap alumne, o no teniu cap grup assignat. Demanau-ho a secretaria.</p></div>`;
    return;
  }
  main.innerHTML = `<div class="page-head"><div><h1>${esc(ids.map(id => M.alumnes[id].nom).join(' · '))}</h1>
      <p>Horari i assistència.</p></div></div>
    ${navSetmana()}
    ${ids.map(id => {
      const sess = M.sessions.filter(s => s.alumnes.includes(id));
      return `${ids.length > 1 ? `<h2 style="margin:18px 0 8px">${esc(M.alumnes[id].nom)}</h2>` : ''}
        ${graella(sess, 'alumne', M, setmanaActual(M))}${llegendaProgrames(sess)}<div data-assistencia="${esc(id)}"></div>`;
    }).join('')}`;
  lligaComuns(main, M, refresca, () => ({ nom: P.nom, sess: M.sessions.filter(s => s.alumnes.some(a => ids.includes(a))) }), 'alumne');
  for (const el of $$('[data-assistencia]', main)) await seccioAssistencia(el, M, 'alumne', el.dataset.assistencia);
}

function senseCopia(main, titol, refresca) {
  main.innerHTML = `<div class="page-head"><div><h1>${esc(titol)}</h1></div></div>
    ${ambServidor ? senseHorarisServidor() : `<div class="card empty"><h2>Encara no hi ha cap còpia dels horaris en aquest navegador</h2>
      <p>Per passar llista calen els horaris i l'alumnat de cada grup, que es copien del Gwido.</p>`}
      <button class="btn" data-copia data-admin>Copia els horaris del Gwido</button></div>`;
  $('[data-copia]', main).onclick = () => finestraCopia(null, refresca);
}

// ---------- Passar llista ----------
export async function vistaLlista(main) {
  const [, idRaw, isoRaw, origen] = location.hash.replace(/^#\/?/, '').split('/');
  const torna = origen === 'avui' ? '#/avui' : '#/llistes';
  const M = await carregaModel();
  const refresca = () => vistaLlista(main);
  if (!M) return senseCopia(main, 'Passa llista', refresca);
  const A = await carrega();
  const id = decodeURIComponent(idRaw || '');
  const vell = A.perSessio.get(`${id}|${isoRaw}`), gVell = M.grups[vell?.grups?.[0]];
  // Una llista ja passada d'una sessió que després s'ha tret de l'horari del grup es pot continuar consultant
  const s0 = M.sessions.find(s => s.id === id) || M.sessions.find(s => s.fos?.includes(id))
    || (gVell && { id, tipus: 'l', grup: gVell, cat: gVell.cat, dia: diaSet(isoRaw), ini: vell.ini, fi: vell.fi, espaiId: '', profId: vell.profId || '', equipId: '', des: isoRaw, fins: isoRaw, alumnes: Object.keys(vell.alumnes) });
  if (!s0 || s0.tipus !== 'l') { main.innerHTML = '<div class="card empty"><h2>No trob aquesta sessió</h2><p>Potser els horaris han canviat des que es va fer l\'enllaç. <a href="#/meu">Tornau a El meu horari</a>.</p></div>'; return; }
  // La sessió amb les classes conjuntes del mateix professor, aula i hora
  const b = ajunta(M.sessions.filter(s => s.tipus === 'l' && s.dia === s0.dia && s.ini === s0.ini && s.espaiId === s0.espaiId && s.profId === s0.profId))
    .find(x => idsBloc(x).includes(s0.id)) || s0;
  const avui = isoDia(new Date());
  // Dates en què es fa aquesta sessió (fins avui)
  const dates = ocurrencies(M, b.junts || [b], M.curs.inici, M.curs.fi, A).map(o => o.iso);
  const iso = isoRaw && /^\d{4}-\d{2}-\d{2}$/.test(isoRaw) ? isoRaw : (dates.filter(d => d <= avui).pop() || dates[0]);
  const i = dates.indexOf(iso);
  const control = controlDe(A, b, iso);
  const grups = grupsBloc(b);
  const grupDe = Object.fromEntries((b.junts || [b]).flatMap(x => x.alumnes.map(a => [a, x.grup.id])));
  const alumnes = alumnesBloc(b).map(a => M.alumnes[a]).filter(Boolean).sort((x, y) => x.nom.localeCompare(y.nom));
  // Recompte d'absències de cada alumne en aquests grups (per veure-ho d'un cop d'ull)
  const recompte = {};
  for (const c of A.controls) if (c.grups.some(g => grups.some(x => x.id === g)) && c.data !== iso)
    for (const [a, v] of Object.entries(c.alumnes)) if (esFalta(v.t)) { const r = recompte[a] ||= { F: 0, R: 0, S: 0 }; r[v.t[0]]++; }
  const valor = a => control?.alumnes[a.id] || (() => {
    const p = previstaDe(A, a.id, iso, b.ini, b.fi);
    return p ? { t: 'FJ', motiu: String(p.motiu), obs: p.descripcio || '', prevista: true } : { t: 'A' };
  })();
  const fora = M.noLectius.get(iso);
  const prof = M.profs[control?.profId] || M.profs[b.profId]; // la llista ja passada conserva qui la va passar

  main.innerHTML = `<div class="page-head"><div><span class="eyebrow"><a href="${torna}">${origen === 'avui' ? 'Avui' : 'Assistència'}</a> · passa llista</span>
      <h1>${grups.length > 1 ? titolClasse(b, M) : enllacGrup(grups[0], titolSessio(b))}</h1>
      <p class="muted" style="margin:.2em 0 0">${grups.length === 1 && !grups[0].permanent ? esc(assigCurta(grups[0].assignatura)) + ' · ' : ''}${[aula(M, b.espaiId), prof && fitxa('professor', prof.id, prof.nom)].filter(Boolean).join(' · ')}</p></div>
      <div class="hg-accions"><a class="btn btn-ghost btn-sm" href="#/horaris/grup/${encodeURIComponent(grups[0].id)}">Fitxa del grup</a></div></div>

    <div class="card llista">
      <div class="llista-cap">
        <a class="btn btn-ghost btn-sm" ${i > 0 ? `href="#/llista/${encodeURIComponent(id)}/${dates[i - 1]}"` : 'aria-disabled="true"'} aria-label="Sessió anterior">‹</a>
        <div><strong>${esc(dataLlarga(iso))}</strong><br><small class="muted">${hhmm(b.ini)}–${hhmm(b.fi)}${grups.length > 1 ? ` · classe conjunta de ${grups.length} grups` : ''}</small></div>
        <a class="btn btn-ghost btn-sm" ${i >= 0 && i < dates.length - 1 && dates[i + 1] <= avui ? `href="#/llista/${encodeURIComponent(id)}/${dates[i + 1]}"` : 'aria-disabled="true"'} aria-label="Sessió següent">›</a>
        <span class="pill ${control ? 'ok' : 'pendent'}" style="margin-left:auto">${control ? `✓ Desada el ${new Date(control.desat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pendent'}</span>
      </div>
      ${fora ? `<div class="note festiu">${esc(fora)}: aquest dia no hi ha classe.</div>` : ''}
      ${i < 0 && !fora ? '<div class="note warn">Aquest grup no té classe aquest dia segons l\'horari.</div>' : ''}
      ${iso > avui ? '<div class="note">Aquesta sessió encara no s\'ha fet.</div>' : ''}
      ${!alumnes.length ? '<p class="muted">Aquest grup encara no té alumnes.</p>' : `
      <form data-form>
        <div class="llista-eines"><button type="button" class="btn btn-ghost btn-sm" data-tots>${alumnes.length === 1 ? '✓ Present' : '✓ Tothom present'}</button>
          <span class="muted llista-ajuda">Marcau només qui no hi és o arriba tard. Si és una falta, digau si està justificada.</span></div>
        <ol class="llista-alumnes">${alumnes.map((a, n) => {
          const v = valor(a);
          const r = recompte[a.id];
          const tipus = v.t[0], just = v.t[1] === 'J' ? 'J' : 'I';
          return `<li data-alumne="${esc(a.id)}" class="${v.t !== 'A' ? 'absent' : ''}">
            <span class="llista-nom">${fitxa('alumne', a.id, a.nom)}
              ${grups.length > 1 ? `<small class="muted">${fitxa('grup', grupDe[a.id], M.grups[grupDe[a.id]]?.mostra || M.grups[grupDe[a.id]]?.nom || '')}</small>` : ''}
              ${v.prevista ? '<small class="pill">Absència avisada</small>' : ''}
              ${control && A.justificacions.some(p => p.control === control.clau && p.alumneId === a.id) && !/J$/.test(v.t) ? '<a class="pill pendent" href="#/absencies">Justificació de la família</a>' : ''}
              ${r ? `<small class="muted" title="En altres sessions d'aquest grup">${[r.F && `${r.F} F`, r.R && `${r.R} R`, r.S && `${r.S} S`].filter(Boolean).join(' · ')}</small>` : ''}</span>
            <span class="marques" role="radiogroup" aria-label="Assistència de ${esc(a.nom)}">${TIPUS_M.map(([k, nom, cl]) => `<label class="m-${cl}"><input type="radio" name="t-${n}" value="${k}" ${tipus === k ? 'checked' : ''}><span>${nom}</span></label>`).join('')}</span>
            <span class="llista-extra">
              <span class="just" data-just ${tipus === 'A' ? 'hidden' : ''} role="radiogroup" aria-label="Justificació">
                <label class="m-j"><input type="radio" name="j-${n}" value="J" ${just === 'J' ? 'checked' : ''}><span>Justificada</span></label>
                <label class="m-i"><input type="radio" name="j-${n}" value="I" ${just === 'I' ? 'checked' : ''}><span>Sense justificar</span></label></span>
              <select data-motiu ${tipus !== 'A' && just === 'J' ? '' : 'hidden'} aria-label="Motiu"><option value="">Motiu…</option>${MOTIUS_LLISTA.map(([k, t]) => `<option value="${k}" ${String(v.motiu) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
              <input data-obs placeholder="Observacions" value="${esc(v.obs || '')}" aria-label="Observacions">
            </span>
          </li>`;
        }).join('')}</ol>
        <div class="llista-peu">
          <span class="muted" data-resum></span>
          ${control ? '<button type="button" class="btn btn-ghost btn-sm" data-esborra>Esborra el control</button>' : ''}
          <button class="btn" ${fora ? 'disabled' : ''}>Desa</button>
        </div>
      </form>`}
    </div>`;

  const form = $('[data-form]', main);
  if (!form) return;
  // Codi de cada alumne: A, o el tipus (R, S, F) + J/I
  const codi = li => { const t = $('input[name^="t-"]:checked', li).value; return t === 'A' ? 'A' : t + $('input[name^="j-"]:checked', li).value; };
  const resum = () => {
    const c = { A: 0, R: 0, S: 0, F: 0 };
    $$('li[data-alumne]', form).forEach(li => { c[codi(li)[0]]++; });
    $('[data-resum]', form).textContent = `${c.A} present${c.A === 1 ? '' : 's'} de ${alumnes.length}` + ['F', 'R', 'S'].filter(k => c[k]).map(k => ` · ${c[k]} ${NOMS_RESUM[k][c[k] === 1 ? 0 : 1]}`).join('');
  };
  const pintaFila = li => {
    const c = codi(li);
    li.classList.toggle('absent', c !== 'A');
    $('[data-just]', li).hidden = c === 'A';
    $('[data-motiu]', li).hidden = !esJust(c);
  };
  form.onchange = e => {
    const li = e.target.closest('li');
    if (e.target.type === 'radio' && li) pintaFila(li);
    resum();
  };
  $('[data-tots]', form).onclick = () => {
    $$('li[data-alumne]', form).forEach(li => { $('input[value=A]', li).checked = true; pintaFila(li); });
    resum();
  };
  resum();
  form.onsubmit = async e => {
    e.preventDefault();
    // Qui ja no és al grup conserva la marca que tenia aquell dia
    const dades = Object.fromEntries(Object.entries(control?.alumnes || {}).filter(([a]) => !alumnes.some(x => x.id === a)));
    let senseMotiu = 0;
    for (const li of $$('li[data-alumne]', form)) {
      const t = codi(li);
      const motiu = esJust(t) ? $('[data-motiu]', li).value : '';
      if (esJust(t) && !motiu) senseMotiu++;
      const obs = $('[data-obs]', li).value.trim();
      dades[li.dataset.alumne] = { t, ...(motiu ? { motiu } : {}), ...(obs ? { obs } : {}), grup: grupDe[li.dataset.alumne] };
    }
    if (senseMotiu && !await confirma(`Hi ha ${senseMotiu} absènci${senseMotiu > 1 ? 'es justificades' : 'a justificada'} sense motiu. Desar igualment?`)) return;
    const boto = $('button:not([type])', form) || e.submitter;
    if (boto) boto.disabled = true;
    try {
      await desaControl({
        ...(control && !control.sessions.some(x => idsBloc(b).includes(x)) ? { clau: control.clau, sessions: control.sessions } : { clau: `${clauBloc(b)}|${iso}`, sessions: idsBloc(b) }), data: iso, ini: b.ini, fi: b.fi, espaiId: b.espaiId,
        profId: control?.profId || b.profId, grups: grups.map(g => g.id), alumnes: dades, desat: new Date().toISOString(), per: await qui(),
        creat: control?.creat || new Date().toISOString(),
      });
    } catch (err) {
      if (boto) boto.disabled = false;
      avisa(`No s'ha pogut desar la llista: ${err.message}\n\nNo tanqueu la pàgina i tornau-ho a provar (potser no hi ha connexió).`);
      return;
    }
    toast('Llista desada');
    // Torna a Avui o a Assistència, on hi ha la següent sessió pendent
    location.hash = torna;
  };
  const es = $('[data-esborra]', form);
  if (es) es.onclick = async () => {
    if (!await confirma('Esborrar aquest control d\'assistència? La sessió tornarà a sortir com a pendent.', { ok: 'Sí, continua', perill: true })) return;
    try { await esborraControl(control.clau); } catch (err) { avisa(err.message); return; }
    toast('Control esborrat');
    refresca();
  };
}

// ---------- Assistència dins la fitxa d'un grup o d'un alumne ----------
const pct = (a, t) => t ? Math.round(100 * a / t) : null;
function estadistica(A, filtre) {
  const r = { sessions: 0, A: 0, R: 0, S: 0, F: 0, FJ: 0, FI: 0 };
  for (const c of A.controls) for (const [a, v] of Object.entries(c.alumnes)) {
    if (!filtre(c, a, v)) continue;
    r.sessions++;
    if (v.t === 'A') r.A++; else r[v.t[0]]++;
    if (v.t === 'FJ') r.FJ++;
    if (v.t === 'FI') r.FI++;
  }
  r.pct = pct(r.sessions - r.F, r.sessions);
  return r;
}

export async function seccioAssistencia(el, M, tipus, id, { programa = '', avisa: ambAvis = true } = {}) {
  const A = await carrega();
  if (tipus === 'grup') {
    const g = M.grups[id];
    if (!g || !g.sessions.length) return;
    const cs = A.controls.filter(c => c.grups.includes(id)).sort((a, b) => a.data.localeCompare(b.data) || a.ini - b.ini);
    const avui = isoDia(new Date());
    const pend = ocurrencies(M, g.sessions, M.curs.inici, avui, A).filter(o => jaHaComencat(o.b, o.iso) && !controlDe(A, o.b, o.iso));
    const membres = (g.membres || []).map(m => M.alumnes[m.id]).filter(Boolean).sort((a, b) => a.nom.localeCompare(b.nom));
    const darrers = cs.slice(-16);
    const dreta = `<small>${cs.length} ${cs.length === 1 ? 'sessió controlada' : 'sessions controlades'}${pend.length ? ` · <a href="#/llista/${encodeURIComponent(clauBloc(pend.at(-1).b))}/${pend.at(-1).iso}">${pend.length} ${pend.length === 1 ? 'pendent' : 'pendents'}</a>` : ''}</small>`;
    el.innerHTML = quadreBloc('Assistència', `${cs.length ? `<div class="table-wrap"><table class="graella-ass"><thead><tr><th>Alumne/a</th>${darrers.map(c => `<th><a href="#/llista/${encodeURIComponent(c.sessions[0])}/${c.data}" title="${esc(dataLlarga(c.data))}">${dc(c.data).slice(0, 5)}</a></th>`).join('')}<th class="num">% assist.</th></tr></thead>
        <tbody>${membres.map(a => {
          const e = estadistica(A, (c, al) => al === a.id && c.grups.includes(id));
          return `<tr><td>${fitxa('alumne', a.id, a.nom)}</td>${darrers.map(c => { const v = c.alumnes[a.id]; return `<td class="m-cel ${v ? 'm-' + MARQUES[v.t].classe : ''}" title="${v ? esc(MARQUES[v.t].nom + (v.motiu ? ' · ' + MOTIUS[v.motiu] : '') + (v.obs ? ' · ' + v.obs : '')) : ''}">${v ? (v.t === 'A' ? '·' : v.t) : ''}</td>`; }).join('')}
            <td class="num ${e.pct != null && e.pct < 75 ? 'baix' : ''}">${e.pct == null ? '—' : e.pct + '%'}</td></tr>`;
        }).join('')}</tbody></table></div>
        ${cs.length > darrers.length ? `<p class="muted" style="font-size:.8rem">Es mostren les darreres ${darrers.length} sessions; el percentatge és de tot el curs.</p>` : ''}`
        : '<p class="muted">Encara no s\'ha passat llista de cap sessió d\'aquest grup.</p>'}`, { programa: g.programa, dreta });
    return;
  }
  // Alumne
  const a = M.alumnes[id];
  if (!a) return;
  const absencies = [];
  for (const c of A.controls) { const v = c.alumnes[id]; if (v && v.t !== 'A') absencies.push({ c, v }); }
  absencies.sort((x, y) => y.c.data.localeCompare(x.c.data));
  const previstes = A.previstes.filter(p => p.alumneId === id && (p.fins || p.des) >= isoDia(new Date())).sort((x, y) => x.des.localeCompare(y.des));
  const files = a.grups.map(gid => M.grups[gid]).filter(g => g && g.sessions.length).map(g => ({ g, e: estadistica(A, (c, al) => al === id && c.grups.includes(g.id)) }));
  // Resum de tot el curs: nivell d'absentisme i darreres sessions
  const totes = A.controls.filter(c => c.alumnes[id]).sort((x, y) => x.data.localeCompare(y.data) || x.ini - y.ini);
  const nF = totes.filter(c => c.alumnes[id].t[0] === 'F').length;
  const niv = totes.length >= MIN_SESSIONS ? nivellDe(100 * nF / totes.length) : null;
  const nR = totes.filter(c => c.alumnes[id].t[0] === 'R').length;
  const df = absencies.find(x => esFalta(x.v.t));
  const num = (n, un, molts) => `<div><b>${n}</b><span>${n === 1 ? un : molts}</span></div>`;
  el.innerHTML = quadreBloc('Assistència', `${totes.length ? `<div class="ass-xifres">${num(totes.length, 'classe', 'classes')}${num(nF, 'falta', 'faltes')}${num(nR, 'retard', 'retards')}</div>
      <p class="ass-darrera">${df ? `Darrera falta: <strong>${dataLlarga(df.c.data).replace(/ de \d{4}$/, '')}</strong>${df.v.t === 'FJ' ? ', justificada' : df.v.t === 'FI' ? ', sense justificar' : ''}.` : 'No ha faltat mai.'}${niv && niv.k !== 'be' ? ` <span class="niv-pct niv-${niv.k}" title="${esc(niv.desc)}">${niv.nom} · ${Math.round(100 * nF / totes.length)}%</span>` : ''}</p>`
      : '<p class="muted">Encara no s\'ha passat llista de cap classe seva.</p>'}
    ${previstes.length ? `<h3>Absències avisades</h3><ul class="files">${previstes.map(p => `<li><span class="fila-t"><strong>${dc(p.des)}${p.fins && p.fins !== p.des ? ' – ' + dc(p.fins) : ''}${p.ini != null ? ` · ${hhmm(p.ini)} – ${hhmm(p.fi)}` : ''}</strong><small>${esc([MOTIUS[p.motiu], p.descripcio].filter(Boolean).join(' · '))}</small></span><button type="button" class="link" data-esborra-prevista="${p.id}">Anul·la</button></li>`).join('')}</ul>` : ''}
    ${totes.length ? `<details class="mes-info"><summary>Veure-ho tot</summary>${tira(totes.slice(-16).map(c => ({ d: c.data, t: c.alumnes[id].t })))}
    <div class="table-wrap"><table><thead><tr><th>Grup</th><th class="num">Classes</th><th class="num">Faltes</th><th class="num">Retards</th><th class="num">Sortides</th><th class="num">Assistència</th></tr></thead>
      <tbody>${files.map(({ g, e }) => `<tr><td>${fitxa('grup', g.id, g.permanent ? g.mostra : assigCurta(g.assignatura) + ' (individual)')}</td><td class="num">${e.sessions}</td>
        <td class="num">${e.F ? `${e.F} <small class="muted" title="${e.FJ} justificades i ${e.FI} sense justificar">(${e.FJ} J · ${e.FI} I)</small>` : 0}</td><td class="num">${e.R}</td><td class="num">${e.S}</td><td class="num ${e.pct != null && e.pct < 75 ? 'baix' : ''}">${e.pct == null ? '—' : e.pct + '%'}</td></tr>`).join('')}</tbody></table></div>
    ${absencies.length ? `<ul class="list">${absencies.slice(0, 50).map(({ c, v }) => `<li><span class="tag m-${MARQUES[v.t].classe}">${esc(MARQUES[v.t].nom)}</span><span>${DC[diaSet(c.data)]} ${dc(c.data)} · ${hhmm(c.ini)} · ${(g => fitxa('grup', v.grup || c.grups[0], g ? (g.permanent ? g.mostra : assigCurta(g.assignatura)) : ''))(M.grups[v.grup || c.grups[0]])}${v.motiu ? `<br><small>${esc(MOTIUS[v.motiu])}</small>` : ''}${v.obs ? `<br><small class="muted">${esc(v.obs)}</small>` : ''}</span></li>`).join('')}</ul>` : ''}</details>` : ''}`,
    { programa, dreta: ambAvis ? '<button class="btn btn-ghost btn-sm" data-prevista>Avisa d\'una absència</button>' : '<small>Aquest curs</small>' });
  const refresca = () => seccioAssistencia(el, M, tipus, id, { programa, avisa: ambAvis });
  const bp = $('[data-prevista]', el);
  if (bp) bp.onclick = () => finestraPrevista(a, refresca);
  $$('[data-esborra-prevista]', el).forEach(b => b.onclick = async () => {
    const p = previstes.find(x => x.id === Number(b.dataset.esborraPrevista));
    try { await esborraPrevista(Number(b.dataset.esborraPrevista)); } catch (err) { avisa(err.message); return; }
    toast('Absència avisada anul·lada', { accio: 'Desfés', fn: async () => {
      const { id: _, ...x } = p || {};
      try { if (p) await desaPrevista(x); } catch (err) { avisa(err.message); return; }
      refresca();
    } });
    refresca();
  });
}

// Full de llista en paper d'un grup per a un mes (per a substitucions o quan no hi ha mòbil):
// files amb l'alumnat, una columna per sessió i, a les sessions ja passades, el que ja s'ha marcat a l'app.
export async function fullLlista(M, g, mes = isoDia(new Date()).slice(0, 7)) {
  const A = await carrega().catch(() => ({ controls: [], perSessio: new Map() }));
  const [y, m] = mes.split('-').map(Number);
  const des = `${mes}-01`, fins = isoDia(new Date(y, m, 0));
  const oc = ocurrencies(M, g.sessions, des, fins, A);
  const membres = (g.membres || []).map(x => M.alumnes[x.id]).filter(Boolean).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const nomMes = new Date(y, m - 1, 1).toLocaleDateString('ca', { month: 'long', year: 'numeric' });
  const prof = M.profs[g.titularId]?.nom || g.titular || '';
  const horari = g.sessions.filter(s => s.tipus === 'l').map(s => `${DC[s.dia]} ${hhmm(s.ini)}–${hhmm(s.fi)}${M.espais[s.espaiId] ? ' · ' + M.espais[s.espaiId].nom : ''}`).join(' · ');
  const cel = (a, o) => { const c = controlDe(A, o.b, o.iso); const v = c?.alumnes?.[a.id]; return v ? (v.t === 'A' ? '·' : v.t) : ''; };
  const w = open('', '_blank');
  if (!w) return avisa('El navegador ha bloquejat la finestra nova. Permeteu les finestres emergents d\'aquesta pàgina.');
  w.document.write(`<!doctype html><html lang="ca"><head><meta charset="utf-8"><title>Llista · ${esc(g.mostra || g.nom)} · ${esc(nomMes)}</title><style>
    body { font: 12px/1.35 system-ui, sans-serif; margin: 18mm 12mm; color: #111; }
    h1 { font-size: 17px; margin: 0 0 2px; } p { margin: 0 0 10px; color: #555; }
    table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #999; padding: 5px 4px; text-align: center; }
    th:first-child, td:first-child { text-align: left; width: 32%; } th { font-weight: 600; background: #f1f1f1; } th small { display: block; font-weight: 400; color: #666; }
    td.n { width: 18px; color: #888; } tfoot td { border: 0; text-align: left; color: #666; padding-top: 10px; }
    @page { size: A4 ${oc.length > 9 ? 'landscape' : 'portrait'}; margin: 0; } @media print { .no-print { display: none; } }
  </style></head><body>
  <button class="no-print" onclick="print()" style="float:right">Imprimeix</button>
  <h1>${esc(g.mostra || g.nom)} · ${esc(nomMes)}</h1><p>${esc(prof)}${horari ? ' · ' + esc(horari) : ''}</p>
  <table><thead><tr><th>Alumne/a</th>${oc.map(o => `<th>${Number(o.iso.slice(8))}<small>${DC[diaSet(o.iso)]}</small></th>`).join('')}<th>Observacions</th></tr></thead>
  <tbody>${membres.map(a => `<tr><td>${esc(a.nom)}</td>${oc.map(o => `<td>${cel(a, o)}</td>`).join('')}<td style="width:22%"></td></tr>`).join('')}
  ${Array.from({ length: 2 }, () => `<tr><td>&nbsp;</td>${oc.map(() => '<td></td>').join('')}<td></td></tr>`).join('')}</tbody>
  <tfoot><tr><td colspan="${oc.length + 2}">· assisteix · FJ / FI falta justificada / injustificada · RJ / RI retard · SJ / SI sortida abans · Signatura del professor/a: ______________________</td></tr></tfoot></table>
  ${oc.length ? '' : '<p>Aquest mes no hi ha sessions d\'aquest grup.</p>'}</body></html>`);
  w.document.close();
}

function finestraPrevista(a, refresca) {
  const avui = isoDia(new Date());
  modal(`<h2>Absència avisada</h2>
    <p class="muted">${esc(a.nom)} · quan el professorat passi llista, sortirà ja marcat com a falta justificada.</p>
    <form class="form" data-f>
      <div class="grid g2"><label>Des del dia<input type="date" name="des" value="${avui}" required></label><label>Fins al dia<input type="date" name="fins" value="${avui}"></label></div>
      <label class="chk"><input type="checkbox" name="totDia" checked> Tot el dia</label>
      <div class="grid g2" data-hores hidden><label>De<input type="time" name="ini" value="16:00"></label><label>A<input type="time" name="fi" value="21:00"></label></div>
      <label>Motiu<select name="motiu" required>${MOTIUS_LLISTA.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <label>Descripció<input name="descripcio" placeholder="Opcional"></label>
      <div class="actions"><button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Desa</button></div>
    </form>`, dlg => {
    const f = $('[data-f]', dlg);
    f.totDia.onchange = () => { $('[data-hores]', f).hidden = f.totDia.checked; };
    f.onsubmit = async e => {
      e.preventDefault();
      const m = t => { const [h, mi] = t.split(':').map(Number); return h * 60 + mi; };
      try { await desaPrevista({
        alumneId: a.id, des: f.des.value, fins: f.fins.value && f.fins.value >= f.des.value ? f.fins.value : f.des.value,
        ...(f.totDia.checked ? {} : { ini: m(f.ini.value), fi: m(f.fi.value) }),
        motiu: Number(f.motiu.value), descripcio: f.descripcio.value.trim(), creat: new Date().toISOString(), per: await qui(),
      }); } catch (err) { avisa(`No s'ha pogut desar: ${err.message}`); return; }
      dlg.close();
      toast('Absència avisada desada');
      refresca();
    };
  });
}

// ---------- Seguiment (equip directiu) ----------
const filtreAss = { des: null, fins: null, nivell: 'risc' };
/* Nivells d'absentisme (com els sistemes d'alerta primerenca de les escoles): percentatge de sessions amb falta.
 * Menys del 5%, bé; del 5 al 9%, atenció; del 10 al 14%, risc; 15% o més, greu. Amb menys de 4 sessions no es compta. */
export const NIVELLS = [
  { k: 'greu', nom: 'Greu', min: 15, desc: '15% o més de faltes' },
  { k: 'risc', nom: 'Risc', min: 10, desc: 'del 10 al 14%' },
  { k: 'atencio', nom: 'Atenció', min: 5, desc: 'del 5 al 9%' },
  { k: 'be', nom: 'Bé', min: 0, desc: 'menys del 5%' },
];
export const nivellDe = pctFaltes => NIVELLS.find(n => pctFaltes >= n.min);
const MIN_SESSIONS = 4;
// Quants alumnes hi ha a cada nivell en tot el curs (per a l'Inici)
export function nivellsCurs(A) {
  const per = {};
  for (const c of A.controls) for (const [a, v] of Object.entries(c.alumnes)) { const r = per[a] ||= { n: 0, F: 0 }; r.n++; if (v.t[0] === 'F') r.F++; }
  const out = Object.fromEntries(NIVELLS.map(n => [n.k, 0]));
  for (const r of Object.values(per)) if (r.n >= MIN_SESSIONS) out[nivellDe(100 * r.F / r.n).k]++;
  return out;
}
// Tira de punts amb les darreres sessions (verd assisteix, groc justificada, vermell injustificada)
export const tira = marques => `<span class="tira" aria-hidden="true">${marques.map(m => `<i class="m-${MARQUES[m.t].classe}${m.t[0] === 'F' ? ' f' : ''}" title="${esc(dc(m.d) + ' · ' + MARQUES[m.t].nom)}"></i>`).join('')}</span>`;
export async function vistaAssistencia(main) {
  const M = await carregaModel();
  const refresca = () => vistaAssistencia(main);
  if (!M) return senseCopia(main, 'Assistència', refresca);
  const A = await carrega();
  const avui = isoDia(new Date());
  filtreAss.des ||= M.curs.inici;
  filtreAss.fins ||= avui < M.curs.fi ? avui : M.curs.fi;
  const { des, fins, nivell } = filtreAss;
  const dinsRang = c => c.data >= des && c.data <= fins;
  const cs = A.controls.filter(dinsRang);

  // Sessions previstes i pendents per professor
  const perProf = Object.values(M.profs).map(p => {
    const sess = M.sessions.filter(s => s.profId === p.id && s.tipus === 'l');
    if (!sess.length) return null;
    const oc = ocurrencies(M, sess, des, fins, A).filter(o => jaHaComencat(o.b, o.iso));
    const fets = oc.filter(o => controlDe(A, o.b, o.iso)).length;
    return { p, total: oc.length, fets, pend: oc.length - fets };
  }).filter(Boolean).sort((a, b) => b.pend - a.pend || a.p.nom.localeCompare(b.p.nom));
  const total = perProf.reduce((t, r) => t + r.total, 0);
  const fets = perProf.reduce((t, r) => t + r.fets, 0);

  // Alumnat per sota del llindar
  const perAlumne = {};
  for (const c of cs) for (const [a, v] of Object.entries(c.alumnes)) {
    const r = perAlumne[a] ||= { n: 0, F: 0, FI: 0, R: 0, m: [] };
    r.n++;
    r.m.push({ d: c.data, ini: c.ini, t: v.t });
    if (v.t[0] === 'F') r.F++;
    if (v.t === 'FI') r.FI++;
    if (v.t[0] === 'R') r.R++;
  }
  const ambNivell = Object.entries(perAlumne).filter(([a, r]) => M.alumnes[a] && r.n >= MIN_SESSIONS).map(([a, r]) => {
    const pf = 100 * r.F / r.n;
    return { a: M.alumnes[a], ...r, pf: Math.round(pf), niv: nivellDe(pf).k, m: r.m.sort((x, y) => x.d.localeCompare(y.d) || x.ini - y.ini).slice(-12) };
  });
  const perNivell = Object.fromEntries(NIVELLS.map(n => [n.k, ambNivell.filter(r => r.niv === n.k)]));
  const nRisc = perNivell.greu.length + perNivell.risc.length;
  const mostrats = (nivell === 'tots' ? ambNivell.filter(r => r.niv !== 'be') : perNivell[nivell] || []).sort((x, y) => y.pf - x.pf || y.FI - x.FI);
  const absencies = cs.flatMap(c => Object.entries(c.alumnes).filter(([, v]) => v.t !== 'A').map(([a, v]) => ({ c, a, v })))
    .sort((x, y) => y.c.data.localeCompare(x.c.data) || y.c.ini - x.c.ini);
  const nAbs = absencies.length;
  const nRegs = cs.reduce((t, c) => t + Object.keys(c.alumnes).length, 0);
  // Evolució setmanal de l'assistència (mini gràfic, com els de Stripe)
  const setm = {};
  for (const c of cs) {
    const d = dataLocal(c.data); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    const k = isoDia(d), r = setm[k] ||= { n: 0, f: 0 };
    for (const v of Object.values(c.alumnes)) { r.n++; if (v.t[0] === 'F') r.f++; }
  }
  const punts = Object.entries(setm).sort().map(([k, r]) => ({ k, p: 100 * (r.n - r.f) / r.n }));
  const spark = punts.length < 2 ? '' : (() => {
    const W = 120, H = 30, lo = Math.min(...punts.map(x => x.p)) - 2, hi = Math.min(100, Math.max(...punts.map(x => x.p)) + 1);
    const xy = punts.map((x, i) => [i * W / (punts.length - 1), H - 2 - (x.p - lo) / (hi - lo || 1) * (H - 4)]);
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Assistència per setmanes: ${punts.map(x => Math.round(x.p) + '%').join(', ')}"><polyline points="${xy.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}"/></svg>`;
  })();

  main.innerHTML = `${capAssistencia('assistencia', { avisos: justificacionsPendents(A).length, accions: '<button class="btn btn-ghost" data-csv>Descarrega les absències</button><button class="btn btn-ghost" data-copia-seg>Còpia de seguretat</button>' })}
    ${ambServidor ? '' : `<div class="note" style="margin-bottom:14px">Ara mateix les llistes es guarden <strong>només en aquest navegador</strong>. Quan l'aplicació tengui servidor i accés amb usuari, cada professor les passarà des del seu mòbil i aquí es veuran les de tothom.</div>`}
    <div class="hg-filtres as-dates">
      <label>Des del <input type="date" data-f="des" value="${des}" min="${M.curs.inici}" max="${M.curs.fi}"></label>
      <label>Fins al <input type="date" data-f="fins" value="${fins}" min="${M.curs.inici}" max="${M.curs.fi}"></label>
    </div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><b>${pct(fets, total) ?? 0}%</b><span>classes amb llista passada (${fets} de ${total})</span></div>
      <div class="card kpi"><b>${total - fets}</b><span>llistes sense passar</span></div>
      <div class="card kpi"><b>${pct(nRegs - absencies.filter(x => x.v.t[0] === 'F').length, nRegs) ?? '—'}${nRegs ? '%' : ''}</b><span>d'assistència de l'alumnat${spark ? ' · per setmanes' : ''}</span>${spark}</div>
      <div class="card kpi"><b>${nRisc}</b><span>alumnes amb un 10% o més de faltes</span></div>
    </div>
    ${quadreBloc('Qui falta massa', `${ambNivell.length ? `<div class="niv-barra" role="img" aria-label="${NIVELLS.map(n => `${n.nom}: ${perNivell[n.k].length}`).join(', ')}">${NIVELLS.map(n => perNivell[n.k].length ? `<i class="niv-${n.k}" style="flex:${perNivell[n.k].length}"></i>` : '').join('')}</div>
        <div class="chips niv-chips">${NIVELLS.filter(n => n.k !== 'be').map(n => `<button class="chip" data-nivell="${n.k}" aria-pressed="${nivell === n.k}" title="${n.desc}"><i class="dot niv-${n.k}"></i>${n.nom} <b>${perNivell[n.k].length}</b></button>`).join('')}
          <button class="chip" data-nivell="tots" aria-pressed="${nivell === 'tots'}">Tots tres</button><span class="muted niv-be"><i class="dot niv-be"></i>Bé ${perNivell.be.length}</span></div>
        ${mostrats.length ? `<div class="table-wrap"><table><thead><tr><th>Nom</th><th class="num">Classes</th><th class="num">Faltes</th><th class="num">Sense justificar</th><th class="num">% faltes</th><th>Darreres classes</th></tr></thead>
        <tbody>${mostrats.map(r => `<tr><td><a href="#/horaris/alumne/${encodeURIComponent(r.a.id)}">${esc(r.a.nom)}</a></td><td class="num">${r.n}</td><td class="num">${r.F}</td><td class="num">${r.FI}</td><td class="num"><span class="niv-pct niv-${r.niv}">${r.pf}%</span></td><td>${tira(r.m)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted">Cap alumne en aquest nivell.</p>`}` : '<p class="muted">Encara no hi ha prou llistes passades en aquest període.</p>'}`, { dreta: `<small>${ambNivell.length} alumnes amb ${MIN_SESSIONS} classes o més</small>` })}
    ${quadreBloc('Llistes passades pel professorat', `<div class="table-wrap"><table><thead><tr><th>Nom</th><th class="num">Passades</th><th class="num">Pendents</th><th class="num">%</th></tr></thead>
        <tbody>${perProf.map(r => `<tr><td><a href="#/horaris/professor/${encodeURIComponent(r.p.id)}">${esc(r.p.nom)}</a></td><td class="num">${r.fets}</td><td class="num ${r.pend ? 'baix' : ''}">${r.pend}</td><td class="num">${pct(r.fets, r.total) ?? '—'}%</td></tr>`).join('')}</tbody></table></div>`)}
    ${quadreBloc('Darreres absències', `${nAbs ? `<ul class="list">${absencies.slice(0, 25).map(({ c, a, v }) => `<li><span class="tag m-${MARQUES[v.t].classe}">${esc(MARQUES[v.t].nom)}</span><span><a href="#/horaris/alumne/${encodeURIComponent(a)}">${esc(M.alumnes[a]?.nom || a)}</a> · ${dc(c.data)} ${hhmm(c.ini)}<br><small class="muted">${fitxa('grup', v.grup || c.grups[0], M.grups[v.grup || c.grups[0]]?.mostra || M.grups[v.grup || c.grups[0]]?.nom || '')}${v.motiu ? ' · ' + esc(MOTIUS[v.motiu]) : ''}${v.obs ? ' · ' + esc(v.obs) : ''}</small></span></li>`).join('')}</ul>` : '<p class="muted">Cap absència en aquest període.</p>'}`, { dreta: `<small>${nAbs}</small>` })}`;

  $$('[data-f]', main).forEach(el => el.onchange = () => { filtreAss[el.dataset.f] = el.value; refresca(); });
  $$('[data-nivell]', main).forEach(b => b.onclick = () => { filtreAss.nivell = b.dataset.nivell; refresca(); });
  $('[data-csv]', main).onclick = () => {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const files = [['Data', 'Dia', 'Hora', 'Alumne/a', 'Tipus', 'Motiu', 'Observacions', 'Grup', 'Professor/a'],
      ...absencies.map(({ c, a, v }) => [c.data, DIES[diaSet(c.data)], `${hhmm(c.ini)}-${hhmm(c.fi)}`, M.alumnes[a]?.nom || a, MARQUES[v.t].nom, MOTIUS[v.motiu] || '', v.obs || '', M.grups[v.grup || c.grups[0]]?.nom || '', M.profs[c.profId]?.nom || ''])];
    descarrega(`absencies-${des}-${fins}.csv`, '﻿' + files.map(f => f.map(q).join(';')).join('\n'), 'text/csv');
  };
  $('[data-copia-seg]', main).onclick = () => finestraCopiaSeguretat(refresca);
}

function finestraCopiaSeguretat(refresca) {
  modal(`<h2>Còpia de seguretat de l'assistència</h2>
    <p>${ambServidor ? 'Les llistes són al servidor del centre. Podeu baixar-ne una còpia per guardar-la fora.' : 'Les llistes només són en aquest navegador. Baixau-ne una còpia de tant en tant, o passau-les a un altre ordinador.'} El fitxer porta noms d'alumnes: guardau-lo en un lloc privat.</p>
    <div class="actions" style="justify-content:flex-start"><button class="btn" data-baixa>Baixa la còpia</button>
      <button class="btn btn-ghost" data-tria>Importa una còpia…</button><input type="file" accept=".json" hidden data-file></div>
    <p class="muted" style="font-size:.85rem">En importar, s'hi afegeixen les llistes del fitxer; si una sessió ja era aquí, es queda la desada més recentment.</p>
    ${ambServidor ? '<p data-locals hidden></p>' : ''}
    <div class="actions"><button class="btn btn-ghost" data-close>Tanca</button></div>`, async dlg => {
    // Llistes passades abans del servidor, guardades en aquest navegador: es poden pujar
    const lp = $('[data-locals]', dlg);
    if (lp) {
      const L = await local.carrega().catch(() => ({ controls: [], previstes: [] }));
      L.controls = L.controls.filter(c => !c.tipus);
      if (L.controls.length || L.previstes.length) {
        lp.hidden = false;
        lp.innerHTML = `Aquest navegador té ${L.controls.length} llist${L.controls.length === 1 ? 'a' : 'es'} i ${L.previstes.length} absènci${L.previstes.length === 1 ? 'a avisada' : 'es avisades'} d'abans del servidor. <button class="btn btn-sm" data-puja>Puja-les al servidor</button>`;
        $('[data-puja]', lp).onclick = () => importa({ font: 'assistencia', ...L });
      }
    }
    $('[data-baixa]', dlg).onclick = async () => {
      const A = await carrega();
      descarrega(`assistencia-${isoDia(new Date())}.json`, JSON.stringify({ font: 'assistencia', copiat: new Date().toISOString(), controls: A.controls, previstes: A.previstes }), 'application/json');
    };
    const f = $('[data-file]', dlg);
    $('[data-tria]', dlg).onclick = () => f.click();
    f.onchange = async () => {
      try { await importa(JSON.parse(await f.files[0].text())); } catch (err) { avisa(err.message); }
    };
    const importa = async d => {
      try {
        if (d.font !== 'assistencia') throw new Error('Aquest fitxer no és una còpia de l\'assistència.');
        const A = await carrega();
        const ja = new Map(A.controls.map(c => [c.clau, c]));
        let n = 0;
        for (const c of d.controls || []) if (!ja.has(c.clau) || ja.get(c.clau).desat < c.desat) { await desaControl(c); n++; }
        const clauP = p => `${p.alumneId}|${p.des}|${p.fins}|${p.ini}|${p.motiu}`;
        const jaP = new Set(A.previstes.map(clauP));
        for (const p of d.previstes || []) if (!jaP.has(clauP(p))) { const { id, ...x } = p; await desaPrevista(x); }
        toast(`${n} llistes importades`);
        dlg.close();
        refresca();
      } catch (err) { avisa(err.message); }
    };
  });
}

// ---------- Els meus alumnes (professorat) ----------
// Tots els alumnes que tenen classe amb el professor, amb les assignatures, l'horari i l'assistència a les seves classes.
export async function vistaMeusAlumnes(main) {
  const M = await carregaModel();
  const refresca = () => vistaMeusAlumnes(main);
  if (!M) return senseCopia(main, 'Els meus alumnes', refresca);
  const P = await perfil();
  let jo = P?.rol === 'professor' ? P.profId : store.get('jo', '') || P?.profId || '';
  jo = M.profs[jo] ? M.quiFa(jo) : '';
  const profs = Object.values(M.profs).filter(p => M.sessions.some(s => s.profId === p.id)).sort((a, b) => a.nom.localeCompare(b.nom));
  const selector = P?.rol === 'professor' ? '' : `<label class="jo">Mostra <select data-jo><option value="">— triau un professor —</option>${opcionsProfessorat(profs, jo)}</select></label>`;
  const cap = `<div class="page-head"><div><h1>Els meus alumnes</h1>
    <p>Alumnat que teniu a classe.</p>
    ${selector ? `<p class="muted" style="font-size:.85rem">${selector}</p>` : ''}</div></div>`;
  if (!jo) {
    main.innerHTML = cap + (P?.rol === 'professor'
      ? `<div class="card empty"><h2>No trobam les vostres classes</h2><p>El vostre compte encara no està lligat a cap professor dels horaris. Demanau-ho a l'equip directiu.</p></div>`
      : '<div class="card empty"><h2>Triau un professor</h2></div>');
    if (selector) $('[data-jo]', main).onchange = e => { store.set('jo', e.target.value); refresca(); };
    return;
  }
  const A = await carrega();
  const lect = sessionsDe(M, jo).filter(s => s.tipus === 'l');
  const grups = [...new Map(lect.map(s => [s.grup.id, s.grup])).values()].sort((a, b) => (b.permanent - a.permanent) || titolSessio({ grup: a }).localeCompare(titolSessio({ grup: b })));
  const meusGrups = new Set(grups.map(g => g.id));
  const perAlumne = new Map();
  for (const s of lect) for (const id of s.alumnes) {
    if (!M.alumnes[id]) continue;
    const x = perAlumne.get(id) || { a: M.alumnes[id], grups: new Map(), hores: [] };
    x.grups.set(s.grup.id, s.grup);
    x.hores.push(`${DIES[s.dia].slice(0, 2)} ${hhmm(s.ini)}`);
    perAlumne.set(id, x);
  }
  // Assistència a les classes d'aquest professor
  for (const c of A.controls) {
    if (!c.grups?.some(g => meusGrups.has(g))) continue;
    for (const [id, v] of Object.entries(c.alumnes || {})) {
      const x = perAlumne.get(id); if (!x) continue;
      x.classes = (x.classes || 0) + 1;
      if (esFalta(v.t)) x.faltes = (x.faltes || 0) + 1;
      (x.m ||= []).push({ d: c.data, ini: c.ini, t: v.t });
    }
  }
  const llista = [...perAlumne.values()].sort((a, b) => a.a.nom.localeCompare(b.a.nom, 'ca'));
  const nomGrup = g => g.permanent ? g.mostra : assigCurta(g.assignatura) + ' (individual)';
  const tut = await seccioTutorats(M, A, jo, perAlumne, refresca);
  main.innerHTML = `${cap}${tut.html}
    <section class="card">
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <h2 style="margin:0">${llista.length} alumne${llista.length === 1 ? '' : 's'}</h2>
        <input type="search" data-cerca placeholder="Cerca per nom" style="margin-left:auto;max-width:240px"></div>
      ${grups.some(g => g.permanent) ? `<div class="chips" style="margin-bottom:10px"><button class="chip actiu" data-g="">Tots</button>${grups.filter(g => g.permanent).map(g => `<button class="chip" data-g="${esc(g.id)}">${esc(g.mostra)} <small>${(g.membres || []).length}</small></button>`).join('')}<button class="chip" data-g="ind">Classes individuals</button></div>` : ''}
      <div class="table-wrap"><table><thead><tr><th>Alumne/a</th><th>Amb vós</th><th>Horari</th><th class="num">Assistència</th></tr></thead><tbody>
      ${llista.map(x => {
        const gs = [...x.grups.values()];
        const pct = x.classes ? Math.round(100 * (x.classes - (x.faltes || 0)) / x.classes) : null;
        return `<tr data-fila="${esc(normalitza(x.a.nom))}" data-grups="${esc(gs.map(g => g.permanent ? g.id : 'ind').join(' '))}">
          <td><a href="#/horaris/alumne/${encodeURIComponent(x.a.id)}">${esc(x.a.nom)}</a></td>
          <td>${gs.map(g => `<a class="tag" href="#/horaris/grup/${encodeURIComponent(g.id)}">${esc(nomGrup(g))}</a>`).join(' ')}</td>
          <td><small>${esc([...new Set(x.hores)].join(', '))}</small></td>
          <td class="num">${pct == null ? '<small class="muted">—</small>' : (() => {
            const niv = x.classes >= MIN_SESSIONS ? nivellDe(100 * (x.faltes || 0) / x.classes) : null;
            const marques = x.m.sort((p, q) => p.d.localeCompare(q.d) || p.ini - q.ini).slice(-10);
            return `<span class="ass-cel" title="${x.faltes || 0} falt${(x.faltes || 0) === 1 ? 'a' : 'es'} en ${x.classes} classes">${tira(marques)}${niv && niv.k !== 'be' ? `<span class="niv-pct niv-${niv.k}">${niv.nom}</span>` : `<small class="muted">${pct}%</small>`}</span>`;
          })()}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="muted">No teniu alumnes a cap grup.</td></tr>'}
      </tbody></table></div></section>`;
  let filtreG = '';
  const filtra = () => {
    const q = normalitza($('[data-cerca]', main).value.trim());
    $$('tbody tr[data-fila]', main).forEach(tr => { tr.hidden = (q && !tr.dataset.fila.includes(q)) || (filtreG && !tr.dataset.grups.split(' ').includes(filtreG)); });
  };
  $('[data-cerca]', main).oninput = filtra;
  $$('[data-g]', main).forEach(b => b.onclick = () => { filtreG = b.dataset.g; $$('[data-g]', main).forEach(x => x.classList.toggle('actiu', x === b)); filtra(); });
  if (selector) $('[data-jo]', main).onchange = e => { store.set('jo', e.target.value); refresca(); };
  tut.lliga(main);
}

// ---------- Els meus tutorats (professor tutor) ----------
// Qui és tutor de qui es posa a Configuració → Tutories. Si un alumne encara no té tutor assignat,
// es proposa el professor que li fa classe individual (normalment l'instrument).
const AMB = ['Família', 'Alumne/a', 'Família i alumne/a', 'Altres professors', 'Altres'];
const entrevistesLocals = {
  llista: () => store.get('entrevistes', []),
  desa(x) { const l = this.llista().filter(e => e.id !== x.id); l.push({ ...x, id: x.id || Date.now() }); store.set('entrevistes', l); },
  esborra(id) { store.set('entrevistes', this.llista().filter(e => e.id !== id)); },
};
async function carregaEntrevistes() {
  if (!ambServidor) return entrevistesLocals.llista();
  return tutoriesServidor.entrevistes().catch(e => { console.warn(e); return null; });
}
async function seccioTutorats(M, A, jo, perAlumne, refresca, titol = 'Els meus tutorats') {
  const V = await tutorsVisibles(); // professorat: només els que pot veure, ja amb qui ho fa ara
  const t = V ? Object.fromEntries(Object.entries(V).map(([a, x]) => [a, x.id])) : (await dades('tutories').catch(() => null))?.tutors || {};
  const ids = new Set(Object.keys(t).filter(id => M.quiFa(t[id]) === jo && M.alumnes[id]));
  const proposats = new Set([...perAlumne.values()].filter(x => !t[x.a.id] && [...x.grups.values()].some(g => !g.permanent)).map(x => x.a.id));
  proposats.forEach(id => ids.add(id));
  if (!ids.size) return { html: '', lliga: () => {} };
  const [entrevistes, contactes] = await Promise.all([carregaEntrevistes(), ambServidor ? tutoriesServidor.contactes().catch(() => null) : null]);
  const cont = Object.fromEntries((contactes || []).map(c => [c.alumne_id, c]));
  const tel = n => `<a href="tel:${esc(String(n).replace(/\s/g, ''))}">${esc(n)}</a>`, mail = m => `<a href="mailto:${esc(m)}">${esc(m)}</a>`;
  const files = [...ids].map(id => M.alumnes[id]).sort((a, b) => a.nom.localeCompare(b.nom, 'ca')).map(a => {
    let classes = 0, faltes = 0;
    for (const c of A.controls) { const v = c.alumnes?.[a.id]; if (v) { classes++; if (esFalta(v.t)) faltes++; } }
    const avis = A.previstes.filter(p => p.alumneId === a.id && (p.fins || p.des) >= isoDia(new Date())).length;
    const ents = (entrevistes || []).filter(e => e.alumneId === a.id);
    const c = cont[a.id];
    const familia = c ? (c.tutors || []).map(f => `<div><b>${esc(f.nom)}</b> ${[...(f.telefons || []).map(tel), ...(f.correus || []).map(mail)].join(' · ')}</div>`).join('') || [c.dades?.mobil && tel(c.dades.mobil), c.dades?.correu && mail(c.dades.correu)].filter(Boolean).join(' · ') : '';
    const pct = classes ? Math.round(100 * faltes / classes) : null;
    return `<tr><td>${fitxa('alumne', a.id, a.nom)}${proposats.has(a.id) ? ' <span class="tag" title="Encara no està assignat a Configuració → Tutories">proposat</span>' : ''}</td>
      <td><small>${a.grups.map(g => M.grups[g]).filter(g => g?.permanent).map(g => esc(g.mostra)).join(', ') || '—'}</small></td>
      <td class="tut-familia"><small>${familia || '<span class="muted">—</span>'}</small></td>
      <td class="num">${pct == null ? '<small class="muted">—</small>' : `<span title="${faltes} faltes en ${classes} classes">${faltes} <small class="muted">(${pct}%)</small></span>`}${avis ? ` <span class="tag" title="Absències avisades">${avis} avís</span>` : ''}</td>
      <td><button type="button" class="btn btn-sm btn-ghost" data-entrevistes="${esc(a.id)}">${ents.length ? `${ents.length} ${ents.length === 1 ? 'reunió' : 'reunions'} · ${dataCurtaISO(ents[0].data)}` : '+ Reunió'}</button></td></tr>`;
  }).join('');
  const html = `<section class="card tutorats">
    <div class="card-cap"><h2>${esc(titol)} <small class="muted">${ids.size}</small></h2></div>
    <p class="muted" style="margin-top:0">Alumnes dels quals sou tutor o tutora: les faltes a totes les classes que podeu veure, el contacte de la família i les reunions que hi feu.${proposats.size ? ' Els marcats «proposat» són alumnes de classe individual amb vós que encara no tenen tutor assignat.' : ''}</p>
    ${entrevistes === null ? '<p class="cfg-suposicio">Per desar les reunions cal crear la taula «entrevistes» al servidor (supabase/esquema.sql).</p>' : ''}
    ${ambServidor && contactes === null ? '<p class="muted" style="font-size:.85rem">Els contactes de les famílies sortiran quan es creï la funció «contactes_tutorats» al servidor.</p>' : ''}
    <div class="table-wrap"><table><thead><tr><th>Alumne/a</th><th>Grups</th><th>Família</th><th class="num">Faltes</th><th>Reunions</th></tr></thead><tbody>${files}</tbody></table></div></section>`;
  const lliga = root => $$('[data-entrevistes]', root).forEach(b => b.onclick = () => finestraEntrevistes(M.alumnes[b.dataset.entrevistes], jo, (entrevistes || []).filter(e => e.alumneId === b.dataset.entrevistes), entrevistes !== null, refresca));
  return { html, lliga };
}
const dataCurtaISO = iso => { const d = dataLocal(iso); return `${d.getDate()}/${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`; };

function finestraEntrevistes(a, jo, ents, potDesar, refresca) {
  const avui = isoDia(new Date());
  modal(`<h2>Reunions amb ${esc(a.nom)}</h2>
    ${ents.length ? `<ul class="list tut-ents">${ents.map(e => `<li><span style="min-width:0"><strong>${esc(dataLlarga(e.data))}</strong> · ${esc(e.amb || '')}${e.motiu ? ' · ' + esc(e.motiu) : ''}
      ${e.notes ? `<br><small>${esc(e.notes)}</small>` : ''}${e.acords ? `<br><small><b>Acords:</b> ${esc(e.acords)}</small>` : ''}</span>
      <button type="button" class="btn btn-sm btn-ghost" data-esborra-ent="${esc(String(e.id))}" title="Esborra" aria-label="Esborra">✕</button></li>`).join('')}</ul>` : '<p class="muted">Encara no hi ha cap reunió anotada.</p>'}
    ${potDesar ? `<h3>Nova reunió</h3><form class="form" data-f>
      <div class="grid g2"><label>Dia<input type="date" name="data" value="${avui}" required></label>
        <label>Amb qui<select name="amb">${AMB.map(x => `<option>${esc(x)}</option>`).join('')}</select></label></div>
      <label>Motiu<input name="motiu" placeholder="p. ex. Seguiment del trimestre, faltes, canvi d'instrument…"></label>
      <label>Què s'ha parlat<textarea name="notes" rows="3"></textarea></label>
      <label>Acords<textarea name="acords" rows="2" placeholder="Opcional"></textarea></label>
      <div class="actions"><button type="button" class="btn btn-ghost" data-close>Tanca</button><button class="btn">Desa la reunió</button></div></form>` : '<div class="actions"><button type="button" class="btn btn-ghost" data-close>Tanca</button></div>'}`, dlg => {
    const f = $('[data-f]', dlg);
    if (f) f.onsubmit = async e => {
      e.preventDefault();
      const x = { alumneId: a.id, profId: jo, data: f.data.value, amb: f.amb.value, motiu: f.motiu.value.trim(), notes: f.notes.value.trim(), acords: f.acords.value.trim() };
      try { ambServidor ? await tutoriesServidor.desaEntrevista(x) : entrevistesLocals.desa(x); }
      catch (err) { avisa(`No s'ha pogut desar: ${err.message}`); return; }
      dlg.close(); toast('Reunió desada'); refresca();
    };
    $$('[data-esborra-ent]', dlg).forEach(b => b.onclick = async () => {
      if (!await confirma('Segur que voleu esborrar aquesta reunió?', { ok: 'Esborra', perill: true })) return;
      const id = ents.find(e => String(e.id) === b.dataset.esborraEnt)?.id;
      try { ambServidor ? await tutoriesServidor.esborraEntrevista(id) : entrevistesLocals.esborra(id); }
      catch (err) { avisa(`No s'ha pogut esborrar: ${err.message}`); return; }
      dlg.close(); refresca();
    });
  });
}


// ---------- Inici personal: què he de fer avui ----------
const salutacio = () => { const h = new Date().getHours(); return h < 14 ? 'Bon dia' : h < 21 ? 'Bon horabaixa' : 'Bona nit'; };
const llistaEvs = evs => evs.length ? `<ul class="list">${evs.map(e => { const d = dataLocal(e.inici); return `<li data-ev="${esc(String(e.id))}" style="cursor:pointer">
    <span class="date-box"><b>${d.getDate()}</b><small>${['gen', 'febr', 'març', 'abr', 'maig', 'juny', 'jul', 'ag', 'set', 'oct', 'nov', 'des'][d.getMonth()]}</small></span>
    <span style="min-width:0"><strong>${esc(e.titol)}</strong><br><small>${e.totElDia ? 'Tot el dia' : e.inici.slice(11, 16)}${e.lloc ? ' · ' + esc(e.lloc) : ''}</small></span></li>`; }).join('')}</ul>`
  : '<p class="muted">No hi ha res previst.</p>';

export async function iniciPersonal(main, P, evs) {
  const M = await carregaModel().catch(() => null);
  const avui = isoDia(new Date());
  const nom = (P.nom || '').split(' ')[0];
  const cap = `<div class="page-head"><div><span class="eyebrow">${DIES_LLARGS[diaSet(avui)]}, ${dataLocal(avui).getDate()}/${dataLocal(avui).getMonth() + 1}</span><h1>${salutacio()}${nom ? ', ' + esc(nom) : ''}</h1></div></div>`;
  const activitats = `<section class="card"><div class="card-cap"><h2>Properes activitats</h2><a href="#/calendari">Calendari →</a></div>${llistaEvs(evs)}</section>`;
  if (!M) { main.innerHTML = cap + `<div class="grid g2" style="align-items:start"><section class="card"><h2>Avui</h2><p class="muted">Encara no hi ha horaris.</p></section>${activitats}</div>`; return; }
  const festa = M.noLectius.get(avui);

  if (P.rol === 'professor') {
    const jo = P.profId;
    const A = await carrega();
    const blocs = jo ? blocsDia(M, jo, avui, A) : [];
    const sess = jo ? sessionsDe(M, jo) : [];
    const pendents = jo ? ocurrencies(M, sess, M.curs.inici, avui, A).filter(o => jaHaComencat(o.b, o.iso) && !controlDe(A, o.b, o.iso)) : [];
    const meus = new Set(sess.filter(s => s.tipus === 'l').flatMap(s => s.alumnes));
    const avisos = A.previstes.filter(p => meus.has(p.alumneId) && (p.fins || p.des) >= avui).sort((a, b) => a.des.localeCompare(b.des)).slice(0, 8);
    // Alerta primerenca: alumnes de les meves classes amb un 10% o més de faltes a les meves classes
    const meusGrups = new Set(sess.filter(s => s.tipus === 'l').map(s => s.grup.id));
    const perAl = {};
    for (const c of A.controls) if (c.grups?.some(g => meusGrups.has(g))) for (const [id, v] of Object.entries(c.alumnes || {})) {
      const r = perAl[id] ||= { n: 0, F: 0, m: [] }; r.n++; if (esFalta(v.t)) r.F++; r.m.push({ d: c.data, ini: c.ini, t: v.t });
    }
    const vigila = Object.entries(perAl).filter(([id, r]) => M.alumnes[id] && r.n >= MIN_SESSIONS && 100 * r.F / r.n >= 10)
      .map(([id, r]) => ({ a: M.alumnes[id], pf: Math.round(100 * r.F / r.n), niv: nivellDe(100 * r.F / r.n), m: r.m.sort((x, y) => x.d.localeCompare(y.d) || x.ini - y.ini).slice(-8) }))
      .sort((x, y) => y.pf - x.pf).slice(0, 6);
    main.innerHTML = cap + `<a class="btn btn-passa" href="#/avui">Passa llista</a>
      ${pendents.length ? `<div class="note warn" style="margin-bottom:14px">Teniu <strong>${pendents.length} llist${pendents.length === 1 ? 'a' : 'es'} sense passar</strong>. <a href="#/llistes">Passau-les ara →</a></div>` : ''}
      <div class="grid g2" style="align-items:start">
        <section class="card"><div class="card-cap"><h2>Les meves classes d'avui</h2><a href="#/meu">Tot l'horari →</a></div>
          ${!jo ? '<p class="muted">El vostre compte encara no està lligat a cap professor. Demanau-ho a l\'equip directiu.</p>'
            : festa ? `<p class="note festiu">Avui no hi ha classe: <strong>${esc(festa)}</strong>.</p>`
            : blocs.length ? `<ul class="list avui">${blocs.map(b => {
                const c = controlDe(A, b, avui), comencat = jaHaComencat(b, avui);
                return `<li><span class="hora-box">${hhmm(b.ini)}<small>${hhmm(b.fi)}</small></span>
                  <span style="min-width:0;flex:1"><strong>${titolClasse(b, M, g => g.permanent ? g.mostra : assigCurta(g.assignatura) + ' · ' + g.mostra)}</strong><br>
                  <small class="muted">${aula(M, b.espaiId, 'sense aula')}${alumnesPlegats(b, M) ? '' : ` · ${alumnesBloc(b).length} alumne${alumnesBloc(b).length === 1 ? '' : 's'}`}</small>${alumnesPlegats(b, M)}</span>
                  ${c ? '<span class="pill ok">✓ Passada</span>' : `<a class="btn btn-sm ${comencat ? '' : 'btn-ghost'}" href="#/llista/${encodeURIComponent(clauBloc(b))}/${avui}">Passa llista</a>`}</li>`;
              }).join('')}</ul>` : '<p class="muted">Avui no teniu classes.</p>'}
        </section>
        <section class="stack">
          <section class="card"><div class="card-cap"><h2>Avisos d'absència</h2><a href="#/alumnes">Els meus alumnes →</a></div>
            ${avisos.length ? `<ul class="list">${avisos.map(p => `<li><span style="min-width:0"><strong>${nomAlumne(M, p.alumneId)}</strong><br>
              <small class="muted">${p.fins && p.fins !== p.des ? `del ${dc(p.des)} al ${dc(p.fins)}` : dc(p.des)} · ${esc(MOTIUS[p.motiu] || 'Sense motiu')}</small></span></li>`).join('')}</ul>`
              : '<p class="muted">Cap família no ha avisat d\'absències properes.</p>'}
          </section>
          ${vigila.length ? `<section class="card"><div class="card-cap"><h2>Alumnes a vigilar</h2><a href="#/alumnes">Tots →</a></div>
            <ul class="list">${vigila.map(x => `<li><span style="min-width:0;flex:1"><a href="#/horaris/alumne/${encodeURIComponent(x.a.id)}"><strong>${esc(x.a.nom)}</strong></a><br>${tira(x.m)}</span><span class="niv-pct niv-${x.niv.k}" title="${esc(x.niv.desc)} a les vostres classes">${x.pf}%</span></li>`).join('')}</ul></section>` : ''}
          ${activitats}
        </section>
      </div>`;
    return;
  }

  // Alumne o família
  const ids = (P.alumneIds || []).filter(id => M.alumnes[id]);
  const A = await carrega().catch(() => ({ controls: [], previstes: [] }));
  const ara = minAra();
  const blocAlumne = id => {
    const ss = M.sessions.filter(s => s.tipus === 'l' && s.alumnes.includes(id));
    // Properes classes: avui (si encara no han acabat) i els dies següents de la setmana
    const out = [];
    for (let k = 0; k < 7 && out.length < 6; k++) {
      const d = new Date(); d.setDate(d.getDate() + k); const iso = isoDia(d);
      if (M.noLectius.has(iso)) continue;
      for (const s of ss.filter(s => s.dia === diaSet(iso) && actiu(s, iso, M) && (k > 0 || s.fi > ara)).sort((a, b) => a.ini - b.ini)) out.push({ s, iso, k });
    }
    const faltes = A.controls.filter(c => c.alumnes?.[id] && esFalta(c.alumnes[id].t));
    const sense = faltes.filter(c => !esJust(c.alumnes[id].t)).length;
    const prof = s => M.profs[s.profId]?.complet || M.profs[s.profId]?.nom || '';
    return `<section class="card"><div class="card-cap"><h2>${esc(M.alumnes[id].nom)}</h2><a href="#/meu">Horari i assistència →</a></div>
      <h3 class="sub">Properes classes</h3>
      ${out.length ? `<ul class="list avui">${out.map(({ s, iso, k }) => `<li><span class="hora-box">${k === 0 ? 'Avui' : k === 1 ? 'Demà' : ['Dl', 'Dt', 'Dc', 'Dj', 'Dv', 'Ds', 'Dg'][diaSet(iso)]}<small>${hhmm(s.ini)}</small></span>
        <span style="min-width:0"><strong>${esc(s.grup.permanent ? s.grup.mostra : assigCurta(s.grup.assignatura))}</strong><br><small class="muted">${[esc(M.espais[s.espaiId]?.nom || ''), prof(s) ? fitxa('professor', s.profId, prof(s)) : ''].filter(Boolean).join(' · ')}</small></span></li>`).join('')}</ul>`
        : '<p class="muted">No hi ha classes els propers dies.</p>'}
      <h3 class="sub">Assistència</h3>
      ${(() => { const cs = A.controls.filter(c => c.alumnes?.[id]).sort((x, y) => x.data.localeCompare(y.data) || x.ini - y.ini).slice(-14); return cs.length ? `<p class="tira-familia">${tira(cs.map(c => ({ d: c.data, t: c.alumnes[id].t })))} <small class="muted">darreres classes</small></p>` : ''; })()}
      <p>${faltes.length ? `${faltes.length} falt${faltes.length === 1 ? 'a' : 'es'} aquest curs${sense ? ` · <strong>${sense} sense justificar</strong>` : ''}` : 'Cap falta aquest curs. 👏'}</p>
      <a class="btn" href="#/absencies">${sense ? 'Justifica les faltes o avisa d\'una absència' : 'Avisa que no vindrà a classe'}</a>
    </section>`;
  };
  main.innerHTML = cap + (festa ? `<div class="note festiu" style="margin-bottom:14px">Avui no hi ha classe: <strong>${esc(festa)}</strong>.</div>` : '') + `
    <div class="grid g2" style="align-items:start">
      <div class="stack">${ids.length ? ids.map(blocAlumne).join('') : '<section class="card"><p class="muted">El vostre compte encara no està lligat a cap alumne. Demanau-ho a secretaria.</p></section>'}</div>
      ${activitats}
    </div>`;
}


// ---------- «Assistència» del professorat: el que toca avui i el que queda per passar ----------
// Desa una sessió amb tothom present (les absències avisades, com a falta justificada)
async function desaTothomPresent(A, b, iso) {
  const alumnes = {};
  for (const x of b.junts || [b]) for (const a of x.alumnes) {
    const p = previstaDe(A, a, iso, b.ini, b.fi);
    alumnes[a] = p ? { t: 'FJ', motiu: String(p.motiu), ...(p.descripcio ? { obs: p.descripcio } : {}), grup: x.grup.id } : { t: 'A', grup: x.grup.id };
  }
  await desaControl({
    clau: `${clauBloc(b)}|${iso}`, sessions: idsBloc(b), data: iso, ini: b.ini, fi: b.fi, espaiId: b.espaiId,
    profId: b.profId, grups: grupsBloc(b).map(g => g.id), alumnes, desat: new Date().toISOString(), per: await qui(), creat: new Date().toISOString(),
  });
}

/* Les tres pantalles d'Assistència van juntes: passar llista, el que avisen les famílies i, per a l'equip directiu, els informes */
export function capAssistencia(actual, { accions = '', avisos = 0 } = {}) {
  const p = [['llistes', 'Passa llista'], ['absencies', 'Avisos de famílies'], ...(potEditar() ? [['assistencia', 'Informes']] : [])];
  return `<div class="page-head"><div><h1>Assistència</h1><p>${potEditar() ? 'Passar llista, absències i informes, tot en un sol lloc.' : 'Passar llista i absències, tot en un sol lloc.'}</p></div>${accions ? `<div class="hg-accions">${accions}</div>` : ''}</div>
    <nav class="seg as-pestanyes" aria-label="Assistència">${p.map(([k, t]) => `<a href="#/${k}" ${k === actual ? 'aria-current="page"' : ''}>${t}${k === 'absencies' && avisos ? `<span class="nav-n">${avisos}</span>` : ''}</a>`).join('')}</nav>`;
}
const nLlistes = n => `${n} ${n === 1 ? 'llista' : 'llistes'} sense passar`;

export async function vistaLlistes(main) {
  const M = await carregaModel();
  const refresca = () => vistaLlistes(main);
  if (!M) return senseCopia(main, 'Assistència', refresca);
  const P = await perfil();
  const A = await carrega();
  const docent = P?.rol === 'professor';
  let jo = docent ? P.profId : store.get('jo', '') || P?.profId || '';
  jo = M.profs[jo] ? M.quiFa(jo) : '';
  const profs = Object.values(M.profs).filter(p => M.sessions.some(s => s.profId === p.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const avui = isoDia(new Date());
  const cap = capAssistencia('llistes', { avisos: justificacionsPendents(A).length });
  const tria = text => (docent ? `<p class="as-tria">${text}</p>` : `<div class="as-tria"><label><b>Professorat</b><select data-jo><option value="">Tothom</option>${opcionsProfessorat(profs, jo)}</select></label><span>${text}</span></div>`);
  const pendentsDe = id => ocurrencies(M, sessionsDe(M, id), M.curs.inici, avui, A).filter(o => jaHaComencat(o.b, o.iso) && !controlDe(A, o.b, o.iso));
  const lliga = () => { const j = $('[data-jo]', main); if (j) j.onchange = () => { store.set('jo', j.value); refresca(); }; };
  if (!jo && docent) {
    main.innerHTML = cap + '<div class="card empty"><h2>No trobam el vostre horari</h2><p>El vostre compte encara no està lligat a cap professor dels horaris. Demanau-ho a l\'equip directiu.</p></div>';
    return;
  }
  if (!jo) { // Equip directiu, sense triar ningú: a qui li falten llistes
    const l = profs.filter(p => !noHiEs(p)).map(p => ({ p, n: pendentsDe(p.id).length })).filter(x => x.n).sort((a, b) => b.n - a.n || a.p.nom.localeCompare(b.p.nom, 'ca'));
    main.innerHTML = cap + tria('Triau algú per veure\'n les classes.') + quadreBloc('Llistes sense passar', l.length
      ? `<ul class="files">${l.map(x => `<li><span class="fila-t"><strong>${esc(x.p.nom)}</strong><small>${nLlistes(x.n)}</small></span><span class="fila-b"><button type="button" class="btn btn-ghost" data-tria="${esc(x.p.id)}">Veure-les</button></span></li>`).join('')}</ul>`
      : '<p class="muted">Tothom ho té al dia.</p>');
    lliga();
    $$('[data-tria]', main).forEach(b => { b.onclick = () => { store.set('jo', b.dataset.tria); refresca(); }; });
    return;
  }
  const festa = M.noLectius.get(avui);
  const blocs = blocsDia(M, jo, avui, A);
  const pendents = pendentsDe(jo);
  const enrere = pendents.filter(o => o.iso < avui);
  const meves = new Set(sessionsDe(M, jo).map(s => s.id));
  const passades = A.controls.filter(c => c.data < avui && c.sessions?.some(id => meves.has(id))).sort((a, b) => b.data.localeCompare(a.data) || b.ini - a.ini).slice(0, 12);
  const nFaltes = c => Object.values(c.alumnes).filter(x => esFalta(x.t)).length;
  const absents = c => { const n = nFaltes(c), t = Object.keys(c.alumnes).length; return n ? `${n} ${n === 1 ? 'absència' : 'absències'}` : t === 1 ? 'Hi era' : 'Hi eren tots'; };
  const quan = iso => { const d = dataLocal(iso); return `${DIES_LLARGS[diaSet(iso)]}, ${dataLlarga(iso).replace(/^\S+ /, '').replace(/ de \d{4}$/, d.getFullYear() === new Date().getFullYear() ? '' : '$&')}`; };
  const nClasses = n => `<small>${n} ${n === 1 ? 'classe' : 'classes'}</small>`;
  const nom = b => textos(b, 'professor', M).t;
  const curt = g => (individual(g) ? M.alumnes[g.membres[0].id]?.nom || g.mostra : g.mostra);
  const fila = (o, k) => {
    const { b, iso } = o, c = controlDe(A, b, iso), n = alumnesBloc(b).length, href = `#/llista/${encodeURIComponent(clauBloc(b))}/${iso}`;
    const av = alumnesBloc(b).filter(a => previstaDe(A, a, iso, b.ini, b.fi)).length;
    const que = grupsBloc(b).length === 1 && individual(grupsBloc(b)[0]) ? esc(assigCurta(grupsBloc(b)[0].assignatura)) : `${n} ${n === 1 ? 'alumne' : 'alumnes'}`;
    return `<li><span class="fila-h">${hhmm(b.ini)} – ${hhmm(b.fi)}</span>
      <span class="fila-t"><strong>${titolClasse(b, M, curt)}</strong><small>${[aula(M, b.espaiId), que].filter(Boolean).join(' · ')}${av ? ` · <b>${av} ${av === 1 ? 'absència avisada' : 'absències avisades'}</b>` : ''}</small></span>
      <span class="fila-b">${c ? `<span class="tag as-fet">Passada · ${absents(c).toLowerCase()}</span><a class="btn btn-ghost" href="${href}">Revisa</a>`
        : `${jaHaComencat(b, iso) && n ? `<button type="button" class="btn btn-ghost" data-tothom="${k}">${iso === avui && b.fi > minAra() ? (n === 1 ? 'Hi és' : 'Hi són tots') : n === 1 ? 'Hi era' : 'Hi eren tots'}</button>` : ''}<a class="btn btn-ghost" href="${href}">Passa llista</a>`}</span></li>`;
  };
  const deAvui = blocs.map(b => ({ b, iso: avui }));
  const totes = [...deAvui, ...enrere];
  const dies = [...new Set(enrere.map(o => o.iso))].sort().reverse();
  const PER_PAG = 7; // dies endarrerits a la vista
  let mostra = PER_PAG;
  const qui = M.profs[jo].nom;
  const estat = pendents.length ? `${docent ? 'Teniu' : `${esc(qui)} té`} ${nLlistes(pendents.length)}.` : docent ? 'Ho teniu tot al dia.' : `${esc(qui)} ho té tot al dia.`;
  const pinta = () => {
    main.innerHTML = cap + tria(estat)
      + quadreBloc(`Avui, ${dataLlarga(avui).replace(/ de \d{4}$/, '')}`, festa ? `<p class="note festiu">Avui no hi ha classe: ${esc(festa)}.</p>` : deAvui.length ? `<ul class="files">${deAvui.map(o => fila(o, totes.indexOf(o))).join('')}</ul>` : `<p class="muted">Avui ${docent ? 'no teniu' : 'no té'} cap classe.</p>`, { classe: 'cal-dia', dreta: deAvui.length ? nClasses(deAvui.length) : '' })
      + dies.slice(0, mostra).map(iso => { const l = enrere.filter(o => o.iso === iso); return quadreBloc(quan(iso), `<ul class="files">${l.map(o => fila(o, totes.indexOf(o))).join('')}</ul>`, { classe: 'cal-dia', dreta: nClasses(l.length) }); }).join('')
      + (dies.length > mostra ? `<p class="al-mes"><button type="button" class="btn btn-ghost" data-mes>Veure més dies</button><small class="muted">En queden ${dies.length - mostra}</small></p>` : '')
      + (passades.length ? `<details class="filtres"><summary>Darreres llistes passades</summary><div class="card"><ul class="files">${passades.map(c => `<li><span class="fila-t"><strong>${esc(c.grups.map(g => M.grups[g]).filter(Boolean).map(curt).join(' + ') || 'Classe')}</strong><small>${quan(c.data)} · ${hhmm(c.ini)} · ${absents(c).toLowerCase()}</small></span><span class="fila-b"><a class="btn btn-ghost" href="#/llista/${encodeURIComponent(c.sessions[0])}/${c.data}">Revisa</a></span></li>`).join('')}</ul></div></details>` : '');
    lliga();
    const mes = $('[data-mes]', main);
    if (mes) mes.onclick = () => { mostra += PER_PAG; pinta(); };
    $$('[data-tothom]', main).forEach(bt => { bt.onclick = async () => {
      const o = totes[Number(bt.dataset.tothom)];
      bt.disabled = true;
      try { await desaTothomPresent(A, o.b, o.iso); }
      catch (err) { bt.disabled = false; avisa(`No s'ha pogut desar: ${err.message}`); return; }
      toast(`Llista desada: ${nom(o.b)}`);
      refresca();
    }; });
  };
  pinta();
}

// ---------- «Avui»: les classes del dia, per passar llista des del mòbil ----------
// Cada classe és una targeta grossa: un toc obre la llista; si ja ha començat, «Hi són» («Hi és» si només hi ha un alumne) la desa d'un toc.
export async function vistaAvui(main) {
  const M = await carregaModel();
  const refresca = () => vistaAvui(main);
  if (!M) return senseCopia(main, 'Avui', refresca);
  const P = await perfil();
  const A = await carrega();
  let jo = P?.rol === 'professor' ? P.profId : store.get('jo', '') || P?.profId || '';
  jo = M.profs[jo] ? M.quiFa(jo) : '';
  const profs = Object.values(M.profs).filter(p => M.sessions.some(s => s.profId === p.id)).sort((a, b) => a.nom.localeCompare(b.nom));
  const selector = P?.rol === 'professor' ? '' : `<label class="jo">${P ? 'Mostra' : 'Som'} <select data-jo><option value="">— triau qui sou —</option>${opcionsProfessorat(profs, jo)}</select></label>`;
  const avui = isoDia(new Date());
  const cap = (extra = '') => `<div class="page-head"><div><span class="eyebrow">${DIES_LLARGS[diaSet(avui)]}, ${dataLocal(avui).getDate()}/${dataLocal(avui).getMonth() + 1}</span>
    <h1>Avui</h1>${extra}${selector ? `<p class="muted" style="font-size:.85rem;margin:.3em 0 0">${selector}</p>` : ''}</div></div>`;
  const lligaSelector = () => { if (selector) $('[data-jo]', main).onchange = e => { store.set('jo', e.target.value); refresca(); }; };
  if (!jo) {
    main.innerHTML = cap() + `<div class="card empty"><h2>${P?.rol === 'professor' ? 'No trobam el vostre horari' : 'Qui sou?'}</h2>
      <p>${P?.rol === 'professor' ? 'El vostre compte encara no està lligat a cap professor dels horaris. Demanau-ho a l\'equip directiu.' : 'Triau el vostre nom; aquest navegador el recordarà.'}</p></div>`;
    return lligaSelector();
  }

  const sess = sessionsDe(M, jo);
  const festa = M.noLectius.get(avui);
  const blocs = blocsDia(M, jo, avui, A);
  const nls = festa ? [] : sess.filter(s => s.tipus === 'nl' && s.dia === diaSet(avui) && actiu(s, avui, M)).sort((a, b) => a.ini - b.ini);
  const endarrerides = ocurrencies(M, sess, M.curs.inici, avui, A).filter(o => o.iso < avui && !controlDe(A, o.b, o.iso)).length;
  const ara = minAra();
  const fetes = blocs.filter(b => controlDe(A, b, avui)).length;
  // La classe que toca ara (o la següent que no està passada)
  const actual = blocs.find(b => b.ini <= ara && ara < b.fi) || blocs.find(b => !controlDe(A, b, avui) && b.ini > ara);
  const nFaltes = c => Object.values(c.alumnes).filter(x => esFalta(x.t)).length;
  const avisats = b => alumnesBloc(b).filter(a => previstaDe(A, a, avui, b.ini, b.fi)).length;
  const href = b => `#/llista/${encodeURIComponent(clauBloc(b))}/${avui}/avui`;

  const progres = blocs.length ? `<div class="av-progres" role="progressbar" aria-valuemin="0" aria-valuemax="${blocs.length}" aria-valuenow="${fetes}" aria-label="Llistes passades">
      <span style="width:${Math.round(100 * fetes / blocs.length)}%"></span></div>
    <p class="av-compte">${fetes === blocs.length ? `<strong>${blocs.length === 1 ? 'La llista d\'avui ja està passada.' : 'Totes les llistes d\'avui passades.'}</strong> 👏` : `<strong>${fetes} de ${blocs.length}</strong> llist${blocs.length === 1 ? 'a passada' : 'es passades'}`}</p>` : '';

  const targeta = b => {
    const c = controlDe(A, b, avui), comencat = jaHaComencat(b, avui), acabat = b.fi <= ara;
    const estat = c ? 'fet' : b === actual && comencat ? 'ara' : comencat ? 'pendent' : 'futur';
    const n = alumnesBloc(b).length, av = avisats(b);
    const etiqueta = c ? `<span class="pill ok">✓ Passada${nFaltes(c) ? ` · ${nFaltes(c)} absènci${nFaltes(c) > 1 ? 'es' : 'a'}` : ''}</span>`
      : estat === 'ara' ? '<span class="pill av-ara">Ara</span>'
      : comencat ? `<span class="pill pendent">${acabat ? 'Pendent' : 'En curs'}</span>`
      : b === actual ? '<span class="pill">Següent</span>' : '';
    return `<li class="av-classe ${estat}" ${b === actual ? 'data-actual' : ''}>
      <a class="av-obre" href="${href(b)}">
        <span class="av-hora">${hhmm(b.ini)}<small>${hhmm(b.fi)}</small></span>
        <span class="av-info"><strong>${esc(textos(b, 'professor', M).t)}</strong>
          <small>${esc([M.espais[b.espaiId]?.nom || 'sense aula', `${n} alumne${n === 1 ? '' : 's'}`].join(' · '))}${av ? ` · <b>${av} absènci${av > 1 ? 'es avisades' : 'a avisada'}</b>` : ''}</small>
          ${etiqueta}</span>
        <span class="av-accio">${c ? 'Revisa' : 'Passa llista'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></span>
      </a>
      ${!c && comencat && n ? `<button type="button" class="btn btn-ghost av-tothom" data-tothom="${esc(clauBloc(b))}">${n === 1 ? '✓ Hi és' : '✓ Hi són'}</button>` : ''}
    </li>`;
  };

  main.innerHTML = cap(progres) + `
    ${endarrerides ? `<a class="note warn nota-enllac" href="#/llistes">${selector ? `${esc(M.profs[jo].nom)} té` : 'Teniu'} <strong>${endarrerides} ${endarrerides === 1 ? 'llista' : 'llistes'} d'altres dies sense passar</strong></a>` : ''}
    ${festa ? `<div class="card empty festiu"><h2>Avui no hi ha classe</h2><p>${esc(festa)}.</p></div>`
      : !blocs.length && !nls.length ? `<div class="card empty"><h2>Avui ${selector ? 'no té' : 'no teniu'} cap classe</h2><p><a href="#/meu">Mirau l'horari</a></p></div>`
      : `<ul class="av-llista">${[...blocs.map(b => ({ ini: b.ini, h: targeta(b) })),
          ...nls.map(s => ({ ini: s.ini, h: `<li class="av-nl"><span class="av-hora">${hhmm(s.ini)}<small>${hhmm(s.fi)}</small></span>
            <span class="av-info"><span>${esc(s.titol)}</span><small>${[aula(M, s.espaiId), M.equips[s.equipId] ? fitxa('equip', s.equipId, M.equips[s.equipId].nom) : ''].filter(Boolean).join(' · ') || 'Tutoria o reunió'}</small></span></li>` }))]
          .sort((x, y) => x.ini - y.ini).map(x => x.h).join('')}</ul>`}
    <p class="av-peu"><a href="#/meu">El meu horari</a> · <a href="#/llistes">Totes les llistes</a></p>`;

  lligaSelector();
  $$('[data-tothom]', main).forEach(bt => bt.onclick = async () => {
    const b = blocs.find(x => clauBloc(x) === bt.dataset.tothom);
    bt.disabled = true;
    try { await desaTothomPresent(A, b, avui); }
    catch (err) { bt.disabled = false; avisa(`No s'ha pogut desar: ${err.message}`); return; }
    toast(`Llista desada: ${textos(b, 'professor', M).t}`);
    refresca();
  });
  // Al mòbil, porta la classe d'ara a la vista
  const act = $('[data-actual]', main);
  if (act && matchMedia('(max-width: 860px)').matches) act.scrollIntoView({ block: 'center' });
}
