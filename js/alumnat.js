import { $, $$, esc, dades, modal, toast, descarrega, llegeixCSV, escriuCSV, normalitza, dataCurta, nomItinerari, itinerariReal, nomGrup, llegeixCursos, dataLocal, isoDia, confirma, avisa, demana, quadreBloc, ORDRE_PROGRAMES, ACTIVITATS, activitatDe, nomPropi } from './util.js';
import { vistaAlumne, totAlumnat, registreDe, etiquetaPrograma, programaCurt } from './fitxaalumne.js';
import { drive } from './drive.js';
import { carregaModel, errorModel } from './horaris.js';
import { ambServidor, perfil, alumnatServidor } from './servidor.js';
import { FILTRES_BUITS, campsCerca, compleix, barra, finestraCorreu, finestraImprimeix, finestraCategories } from './accionsalumnat.js';
import { fanEspecialitat, noHiEs, marcaProf } from './professorat.js';

/* Base de dades d'alumnat
 * ---------------------------------------------------------------
 * Amb servidor i la taula «alumnat» creada, es desa al servidor (només l'equip directiu
 * la pot llegir) i tots els admins veuen el mateix. Si no, en aquest navegador (IndexedDB).
 * El primer cop que hi ha servidor, el que hi havia al navegador s'hi puja sol.
 */
const DB = 'conservatori-manacor', STORE = 'alumnes';
let _db;
function obre() {
  if (_db) return _db;
  _db = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return _db;
}
async function tx(mode, fn) {
  const db = await obre();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
}
const local = {
  tots: () => tx('readonly', s => s.getAll()),
  desaMolts: llista => tx('readwrite', s => llista.forEach(a => s.put(a))),
  esborra: id => tx('readwrite', s => s.delete(id)),
  buida: () => tx('readwrite', s => s.clear()),
};
// On es desa: 'servidor' o 'local' (es decideix una vegada per sessió)
let _on = null;
export const onEsDesaAlumnat = () => _on ||= (async () => {
  if (!ambServidor || (await perfil().catch(() => null))?.rol !== 'admin') return 'local';
  const srv = await alumnatServidor.tots().catch(e => { console.warn(e); return null; });
  if (!srv) return 'local';
  // Migració: el que hi havia en aquest navegador i no és al servidor s'hi puja; després es buida el navegador
  const loc = await local.tots().catch(() => []);
  if (loc.length) {
    const hi = new Set(srv.map(a => a.id));
    const nous = loc.filter(a => !hi.has(a.id));
    try { await alumnatServidor.desaMolts(nous); await local.buida(); if (nous.length) toast(`${nous.length} alumnes d'aquest navegador s'han pujat al servidor.`); }
    catch (e) { console.warn('No s\'ha pogut pujar l\'alumnat local', e); return 'local'; }
  }
  return 'servidor';
})();
const font = async () => (await onEsDesaAlumnat()) === 'servidor' ? alumnatServidor : local;
export const alumnes = {
  tots: async () => (await font()).tots(),
  desa: async a => (await font()).desaMolts([a]),
  desaMolts: async llista => (await font()).desaMolts(llista),
  esborra: async id => (await font()).esborra(id),
  buida: async () => (await font()).buida(),
};

export const FAMILIES = {
  sns: 'Sensibilització', ini: 'Iniciació', ee: 'Ensenyaments elementals', pei: 'PEI',
  ep: 'Ensenyaments professionals', mam: 'Música a mida', mama: 'Música a mida adults', dansa: 'Dansa', agr: 'Només agrupació',
};
const CAMPS = [
  ['nom', 'Nom'], ['llinatges', 'Llinatges'], ['dataNaixement', 'Data de naixement'], ['familia', 'Ensenyament'],
  ['curs', 'Curs'], ['itinerari', 'Itinerari'], ['especialitat', 'Especialitat'], ['especialitat2', '2a especialitat'],
  ['professor', 'Professor/a d\'instrument'], ['grups', 'Grups / agrupacions'], ['seu', 'Seu'],
  ['emailAlumne', 'Correu de l\'alumne'],
  ['tutorNom', 'Tutor/a 1'], ['tutorRelacio', 'Relació tutor/a 1'], ['telefon', 'Telèfon tutor/a 1'], ['email', 'Correu tutor/a 1'],
  ['tutor2Nom', 'Tutor/a 2'], ['tutor2Relacio', 'Relació tutor/a 2'], ['tutor2Telefon', 'Telèfon tutor/a 2'], ['tutor2Email', 'Correu tutor/a 2'],
  ['categories', 'Categories'], ['carpetaDrive', 'Carpeta Drive'], ['observacions', 'Observacions'], ['estat', 'Estat'],
];

// Interpreta el nom d'un programa del Gwido: "EE REGLAT 2N - ORQUESTRAL", "EP 5È CURS - PIANO", "PEI 1R CURS - ..."
export function interpretaPrograma(p) {
  const s = normalitza(p).toUpperCase();
  const curs = (s.match(/\b(\d)\s*(R|N|T|RT|E|È)?\b/) || [])[1] || '';
  const itin = (p.split(' - ')[1] || '').trim().toUpperCase();
  if (/^EE\b|ELEMENTAL/.test(s) && !/DANSA/.test(s)) return { familia: 'ee', curs, itinerari: itin };
  if (/^EP\b|PROFESSIONAL/.test(s)) return { familia: 'ep', curs, itinerari: itin };
  if (/^PEI\b/.test(s)) return { familia: 'pei', curs, itinerari: itin };
  if (/SENSIBILITZACIO/.test(s)) return { familia: /DANSA/.test(s) ? 'dansa' : 'sns', curs: '', itinerari: '' };
  if (/INICIACIO/.test(s)) return { familia: /DANSA/.test(s) ? 'dansa' : 'ini', curs: '', itinerari: '' };
  if (/DANSA/.test(s)) return { familia: 'dansa', curs: '', itinerari: '' };
  if (/MIDA.*ADULT/.test(s)) return { familia: 'mama', curs: '', itinerari: '' };
  if (/MIDA/.test(s)) return { familia: 'mam', curs: '', itinerari: '' };
  return { familia: '', curs, itinerari: itin };
}

// Correspondència flexible de capçaleres de CSV (export del Gwido, Google Sheets, etc.)
const SINONIMS = {
  nom: ['nom', 'nombre', 'first name', 'name'],
  llinatges: ['llinatges', 'cognoms', 'apellidos', 'llinatge', 'cognom', 'last name', 'primer llinatge'],
  llinatge2: ['segon llinatge', 'segon cognom', 'segundo apellido'],
  nomComplet: ['alumne', 'alumne/a', 'nom complet', 'nom i llinatges', 'alumno'],
  dataNaixement: ['data de naixement', 'naixement', 'data naixement', 'fecha de nacimiento', 'birthdate'],
  programa: ['programa', 'programes', 'estudis', 'pla'],
  curs: ['curs', 'nivell', 'curso'],
  itinerari: ['itinerari'],
  especialitat: ['especialitat', 'instrument', 'especialidad', 'especialitat 1'],
  especialitat2: ['especialitat 2', '2a especialitat', 'segona especialitat'],
  professor: ['professor', 'professora', 'professor/a', 'prof. titular', 'tutor acadèmic', 'professor instrument'],
  grups: ['grups', 'grup', 'agrupacions'],
  seu: ['seu', 'edifici', 'centre'],
  emailAlumne: ['correu alumne', 'correu de l\'alumne', 'email alumne', 'correu alumne/a'],
  tutor2Nom: ['tutor 2', 'tutor/a 2', 'segon tutor', 'tutor2'],
  tutor2Relacio: ['relacio tutor 2', 'relació tutor/a 2', 'parentiu 2'],
  tutor2Telefon: ['telèfon 2', 'telefon 2', 'telèfon tutor 2', 'telèfon tutor/a 2', 'mòbil 2'],
  tutor2Email: ['correu 2', 'email 2', 'correu tutor 2', 'correu tutor/a 2'],
  tutorRelacio: ['relacio', 'relació', 'parentiu', 'relació tutor/a 1', 'relacio tutor 1'],
  tutorNom: ['tutor', 'tutor/a', 'tutor legal', 'pare/mare', 'responsable', 'tutor 1', 'tutor/a 1'],
  telefon: ['telèfon tutor/a 1', 'telèfon', 'telefon', 'mòbil', 'mobil', 'telefono', 'phone'],
  email: ['correu tutor/a 1', 'correu', 'correu electrònic', 'email', 'e-mail', 'correu-e'],
  categories: ['categories', 'categoria'],
  carpetaDrive: ['carpeta drive', 'drive'],
  observacions: ['observacions', 'notes', 'comentaris'],
};
function mapaCapcaleres(cap) {
  const m = {};
  cap.forEach((c, i) => {
    const n = normalitza(c).trim();
    for (const [camp, s] of Object.entries(SINONIMS)) {
      if (m[camp] == null && s.some(x => normalitza(x) === n)) { m[camp] = i; return; }
    }
    for (const [camp, s] of Object.entries(SINONIMS)) {
      if (m[camp] == null && s.some(x => n.includes(normalitza(x)) && normalitza(x).length > 3)) { m[camp] = i; return; }
    }
  });
  return m;
}
function dataISO(v) {
  v = String(v || '').trim();
  let m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : v;
}
const nouId = () => (crypto.randomUUID?.() || 'a' + Date.now() + Math.random().toString(16).slice(2));

export function importaFiles(files) {
  const [cap, ...cos] = files;
  const m = mapaCapcaleres(cap);
  if (m.nom == null && m.nomComplet == null) throw new Error("No trob cap columna de nom. Cal una columna «Nom» o «Alumne».");
  const g = (f, k) => (m[k] != null ? (f[m[k]] || '').trim() : '');
  return cos.map(f => {
    let nom = g(f, 'nom'), llin = [g(f, 'llinatges'), g(f, 'llinatge2')].filter(Boolean).join(' ');
    if (!nom && g(f, 'nomComplet')) {
      const nc = g(f, 'nomComplet');
      if (nc.includes(',')) [llin, nom] = nc.split(',').map(x => x.trim());
      else { const p = nc.split(/\s+/); nom = p.shift(); llin = p.join(' '); }
    }
    const prog = g(f, 'programa');
    const ip = prog ? interpretaPrograma(prog) : { familia: '', curs: '', itinerari: '' };
    return {
      id: nouId(), nom, llinatges: llin, dataNaixement: dataISO(g(f, 'dataNaixement')),
      familia: ip.familia, curs: g(f, 'curs').replace(/\D/g, '') || ip.curs, itinerari: itinerariReal(g(f, 'itinerari') || ip.itinerari, g(f, 'especialitat')), programa: prog,
      especialitat: g(f, 'especialitat'), especialitat2: g(f, 'especialitat2'), professor: g(f, 'professor'), grups: g(f, 'grups'),
      seu: g(f, 'seu') || 'Manacor', emailAlumne: g(f, 'emailAlumne'),
      tutorNom: g(f, 'tutorNom'), tutorRelacio: g(f, 'tutorRelacio'), telefon: g(f, 'telefon'), email: g(f, 'email'),
      tutor2Nom: g(f, 'tutor2Nom'), tutor2Relacio: g(f, 'tutor2Relacio'), tutor2Telefon: g(f, 'tutor2Telefon'), tutor2Email: g(f, 'tutor2Email'),
      categories: g(f, 'categories'), carpetaDrive: g(f, 'carpetaDrive'), observacions: g(f, 'observacions'), estat: 'actiu',
      creat: new Date().toISOString(),
    };
  }).filter(a => a.nom || a.llinatges);
}

const BUIT = { q: '', programa: '', instrument: '', professor: '', estat: 'actiu', ...FILTRES_BUITS };
const filtre = { ...BUIT };
const tria = new Set(); // alumnes marcats (per l'adreça de la fitxa); es manté en canviar els filtres, per anar-ne afegint
const TANDA = 100;
let quants = TANDA, filtresOberts = false;

/* Llista de l'alumnat: el dels horaris del Gwido i el que s'ha afegit a l'app, junts (js/fitxaalumne.js).
 * El nom duu a la fitxa. Importar, còpies i esborrar són a Configuració. */
export async function vistaAlumnat(main) {
  const [, , regId] = location.hash.split('/');
  const M = await carregaModel().catch(() => null);
  if (regId) return vistaAlumne(main, M, { reg: decodeURIComponent(regId) }, () => vistaAlumnat(main));
  let llista;
  try { llista = await totAlumnat(M); }
  catch (e) {
    main.innerHTML = await onEsDesaAlumnat() === 'servidor'
      ? `<div class="card empty">No s'ha pogut llegir l'alumnat del servidor (${esc(e.message || String(e))}). Tornau a carregar la pàgina.</div>`
      : '<div class="card empty">Aquest navegador no permet guardar dades (mode privat?). Obriu l\'aplicació en una finestra normal.</div>';
    return;
  }
  const actius = llista.filter(x => !x.baixa), baixes = llista.length - actius.length;
  const distints = (l, f) => [...new Set(l.flatMap(f))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ca'));
  const progs = [...new Set(llista.flatMap(x => x.programes))].sort((a, b) => (ORDRE_PROGRAMES.indexOf(a) + 1 || 99) - (ORDRE_PROGRAMES.indexOf(b) + 1 || 99));
  if (!progs.includes(filtre.programa)) filtre.programa = '';
  const opcio = (l, k) => l.map(v => `<option ${filtre[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('');
  main.innerHTML = `
    <div class="page-head"><div><h1>Alumnat</h1>
      <p>${actius.length} ${actius.length === 1 ? 'alumne' : 'alumnes'} aquest curs. Clicau un nom per veure'n la fitxa.</p></div>
      <div class="hg-accions"><button type="button" class="btn" data-nou>+ Afegeix un alumne</button></div></div>
    ${!llista.length ? `<div class="card empty"><h2>Encara no hi ha alumnes</h2><p>Surten sols quan es copien els horaris del Gwido (<a href="#/horaris">Horaris i aules</a>). També en podeu afegir un a un, o importar una llista a <a href="#/configuracio">Configuració</a>.</p></div>` : `
    <div class="chips al-programes" role="group" aria-label="Ensenyament">${['', ...progs].map(p => `<button type="button" class="chip" data-programa="${esc(p)}">${esc(p ? programaCurt(p) : 'Tots')}</button>`).join('')}</div>
    <details class="filtres" ${filtresOberts ? 'open' : ''}><summary><span data-n-filtres>Més filtres</span></summary><div class="filtres-cos">
      <label>Nom, família o telèfon<input type="search" value="${esc(filtre.q)}" data-q></label>
      <label>Instrument<select data-f="instrument"><option value="">Tots</option>${opcio(distints(llista, x => x.instruments), 'instrument')}</select></label>
      <label>Professorat<select data-f="professor"><option value="">Tothom</option>${opcio(distints(llista, x => x.profs), 'professor')}</select></label>
      ${campsCerca(llista, M, filtre)}
      ${baixes ? `<label>Estat<select data-f="estat"><option value="actiu">Aquest curs</option><option value="baixa" ${filtre.estat === 'baixa' ? 'selected' : ''}>Baixes</option></select></label>` : ''}
      <button type="button" class="btn btn-ghost" data-neteja>Treu els filtres</button></div></details>
    <div data-barra></div>
    <div data-taula aria-live="polite"></div>
    <details class="filtres" data-resum hidden><summary>Resum per ensenyament i curs</summary><div data-stats></div></details>`}`;
  const recarrega = () => vistaAlumnat(main);
  $('[data-nou]', main).onclick = () => editaAlumne(null, recarrega);
  if (!llista.length) return;

  const visibles = () => {
    const q = normalitza(filtre.q).trim(), qt = q.replace(/\s/g, '');
    return llista.filter(x => (filtre.estat === 'baixa') === x.baixa && (!filtre.programa || x.programes.includes(filtre.programa))
      && (!filtre.instrument || x.instruments.includes(filtre.instrument)) && (!filtre.professor || x.profs.includes(filtre.professor))
      && compleix(x, filtre, M)
      && (!q || normalitza([x.nom, x.correu, ...x.familia.flatMap(t => [t.nom, ...t.correus])].join(' ')).includes(q)
        || (/^\d{3,}$/.test(qt) && [x.mobil, ...x.familia.flatMap(t => t.telefons)].some(t => String(t).replace(/\s/g, '').includes(qt)))));
  };
  const taula = $('[data-taula]', main);
  const clau = x => x.href;
  const hiSon = new Set(llista.map(clau));
  for (const k of tria) if (!hiSon.has(k)) tria.delete(k);
  const triats = () => llista.filter(x => tria.has(clau(x)));
  const pintaBarra = (v = visibles()) => {
    $('[data-barra]', main).innerHTML = v.length || tria.size ? barra({ visibles: v.length, triats: tria.size, totsTriats: v.length > 0 && v.every(x => tria.has(clau(x))) }) : '';
    const c = $('[data-tria-tots]', main);
    if (c) { c.indeterminate = !c.checked && v.some(x => tria.has(clau(x))); c.setAttribute('aria-label', 'Tria tota la llista'); }
  };
  const pinta = () => {
    const v = visibles(), t = v.slice(0, quants);
    $$('[data-programa]', main).forEach(b => { const si = b.dataset.programa === filtre.programa; b.classList.toggle('actiu', si); b.setAttribute('aria-pressed', si); });
    const nf = Object.keys(BUIT).filter(k => k !== 'programa' && filtre[k] !== BUIT[k]).length;
    $('[data-n-filtres]', main).textContent = nf ? `Més filtres (${nf})` : 'Més filtres';
    pintaBarra(v);
    taula.innerHTML = !v.length ? '<div class="card empty"><h2>Cap alumne amb aquests filtres</h2><button type="button" class="btn btn-ghost" data-neteja>Treu els filtres</button></div>'
      : `<div class="card al-llista"><table class="taula-fitxes"><thead><tr><th>Nom</th><th>Ensenyament</th><th>Què fa</th><th>Família</th></tr></thead><tbody>
      ${t.map(x => { const f = x.familia[0], tel = f?.telefons[0] || x.mobil; return `<tr${tria.has(clau(x)) ? ' class="triat"' : ''}><td><label class="al-tria"><input type="checkbox" data-tria="${esc(clau(x))}" ${tria.has(clau(x)) ? 'checked' : ''} aria-label="Tria ${esc(x.nom)}"></label><a class="lk" href="${x.href}"><strong>${esc(x.nom)}</strong></a></td>
        <td>${x.programes.map(p => etiquetaPrograma(p, x.cursDe[p])).join(' ') || '<span class="muted">—</span>'}</td>
        <td class="al-fa">${x.instrument.nom || x.instrument.prof.nom ? `<span class="al-pri">${esc([x.instrument.nom, x.instrument.prof.nom].filter(Boolean).join(' · '))}</span>` : x.altres.length ? '' : '<span class="muted">—</span>'}${x.altres.length ? ` <small>${esc(x.altres.join(', '))}</small>` : ''}</td>
        <td data-buit="${f || tel ? '' : 1}">${f?.nom ? `<span class="al-pri">${esc(f.nom)}</span> ` : ''}${tel ? `<a class="al-tel" href="tel:${esc(String(tel).replace(/[^\d+]/g, ''))}">${esc(tel)}</a>` : ''}${f || tel ? '' : '<span class="muted">—</span>'}</td></tr>`; }).join('')}</tbody></table></div>
      ${v.length > t.length ? `<p class="al-mes"><button type="button" class="btn btn-ghost" data-mes>Mostra'n més</button><small class="muted">${t.length} de ${v.length}</small></p>` : ''}`;
    pintaStats(v.map(x => x.reg).filter(Boolean));
  };
  // Resum per programa → itinerari → curs, de les matrícules fetes a l'app
  const pintaStats = v => {
    const s = $('[data-stats]', main);
    const amb = v.filter(a => matricules(a).some(m => m.familia));
    $('[data-resum]', main).hidden = !amb.length;
    if (!amb.length) return;
    const files = Object.keys(FAMILIES).map(k => {
      const d = amb.flatMap(a => matricules(a)).filter(m => m.familia === k);
      if (!d.length) return '';
      const f = familiaEns(ens, k);
      const cursos = f?.cursos ? Array.from({ length: f.cursos }, (_, i) => String(i + 1)) : [];
      const cel = (l, c, valid) => { if (valid && !valid.includes(c)) return '<td></td>'; const n = l.filter(a => String(a.curs) === c).length; return `<td class="num">${n || '<span class="muted">·</span>'}</td>`; };
      const fila = (nom, l, cls = '', valid) => `<tr class="${cls}"><td>${nom}</td><td class="num"><strong>${l.length}</strong></td>${cursos.length ? cursos.map(c => cel(l, c, valid)).join('') + '<td></td>'.repeat(6 - cursos.length) : '<td colspan="6"></td>'}</tr>`;
      return fila(esc(FAMILIES[k]), d, 'resum-fam')
        + Object.keys(f?.itineraris || {}).map(i => { const l = d.filter(a => a.itinerari === i); return l.length ? fila(`<span class="resum-itin">${esc(nomItinerari(i))}</span>`, l, '', Object.keys(f.itineraris[i])) : ''; }).join('');
    }).join('');
    s.innerHTML = `<p class="muted">Compta les matrícules fetes a l'app (${amb.length} ${amb.length === 1 ? 'alumne' : 'alumnes'}). Qui en té més d'una compta a cada ensenyament.</p>
      <div class="table-wrap"><table class="resum"><thead><tr><th>Ensenyament</th><th class="num">Total</th>${[1, 2, 3, 4, 5, 6].map(c => `<th class="num">${ordinal(c)}</th>`).join('')}</tr></thead><tbody>${files}</tbody></table></div>`;
  };
  const ens = await dades('ensenyaments');
  const deNou = () => { quants = TANDA; pinta(); };
  const q = $('[data-q]', main);
  q.oninput = () => { filtre.q = q.value; deNou(); };
  $$('[data-f]', main).forEach(s => { s.onchange = () => { filtre[s.dataset.f] = s.value; deNou(); }; });
  $$('input[data-f]', main).forEach(i => { i.oninput = i.onchange; });
  main.onchange = e => {
    const c = e.target;
    if (c.matches('[data-tria]')) { tria[c.checked ? 'add' : 'delete'](c.dataset.tria); c.closest('tr').classList.toggle('triat', c.checked); pintaBarra(); }
    if (c.matches('[data-tria-tots]')) { visibles().forEach(x => tria[c.checked ? 'add' : 'delete'](clau(x))); pinta(); }
  };
  const det = $('.filtres', main);
  det.ontoggle = () => { filtresOberts = det.open; };
  main.onclick = e => {
    const p = e.target.closest('[data-programa]');
    if (p) { filtre.programa = p.dataset.programa; deNou(); return; }
    if (e.target.closest('[data-mes]')) { quants += TANDA; pinta(); return; }
    if (e.target.closest('[data-neteja]')) { Object.assign(filtre, BUIT); quants = TANDA; recarrega(); return; }
    if (e.target.closest('[data-treu-tria]')) { tria.clear(); pinta(); return; }
    const ac = e.target.closest('[data-accio]')?.dataset.accio;
    if (ac) ACCIONS[ac](tria.size ? triats() : visibles());
  };
  const ACCIONS = {
    correu: finestraCorreu,
    imprimeix: l => finestraImprimeix(l, M),
    categories: l => finestraCategories(l, async (canviats, esborrats) => { await alumnes.desaMolts(canviats); for (const id of esborrats) await alumnes.esborra(id); return onEsDesaAlumnat(); }, recarrega),
    csv: l => {
      const v = l.map(x => ({ ...registreDe(x, M), ensenyament: x.programes.join(', '), especialitat: x.instruments.join(', ') }));
      descarrega(`alumnat-${isoDia(new Date())}.csv`, escriuCSV([CAMPS.map(c => c[1]), ...v.map(a => CAMPS.map(([k]) => (k === 'familia' ? a.ensenyament : a[k] ?? '')))]), 'text/csv');
      toast(`Llista descarregada: ${v.length} ${v.length === 1 ? 'alumne' : 'alumnes'}.`);
    },
  };
  pinta();
}

/* Configuració → Resum: importar una llista, còpies de seguretat i esborrar el que s'ha afegit a l'app */
export async function gestioAlumnat(el) {
  let llista = [];
  try { llista = await alumnes.tots(); } catch (e) { console.warn(e); }
  const srv = await onEsDesaAlumnat() === 'servidor', n = llista.length;
  el.innerHTML = quadreBloc('Fitxes de l\'alumnat', `
    <p>${n ? `A l'app hi ha ${n} ${n === 1 ? 'fitxa afegida o canviada' : 'fitxes afegides o canviades'}.` : 'A l\'app encara no s\'ha afegit ni canviat cap fitxa.'} La resta surt dels horaris copiats del Gwido.</p>
    ${srv ? '<p class="muted">Es desen al servidor del centre i les veu tot l\'equip directiu.</p>'
      : `<p class="note warn">${ambServidor ? 'Falta crear la taula «alumnat» al servidor (supabase/esquema.sql). Mentrestant, el que' : 'El que'} s'edita d'un alumne es desa <strong>només en aquest navegador</strong>. Feis-ne còpies.</p>`}
    <div class="fa-botons"><button type="button" class="btn btn-ghost" data-importa>Importa una llista (CSV)</button>
      ${n ? '<button type="button" class="btn btn-ghost" data-backup>Descarrega una còpia</button>' : ''}<button type="button" class="btn btn-ghost" data-restaura>Recupera una còpia</button>
      ${n && drive.configurat() ? '<button type="button" class="btn btn-ghost" data-drive-backup>Desa una còpia al Drive</button>' : ''}
      ${n ? '<button type="button" class="btn btn-danger" data-buida>Esborra totes les fitxes</button>' : ''}</div>
    <input type="file" accept=".csv,.tsv,.txt" hidden data-file-csv><input type="file" accept=".json" hidden data-file-json>`);
  const recarrega = () => gestioAlumnat(el);
  const fCsv = $('[data-file-csv]', el), fJson = $('[data-file-json]', el);
  $('[data-importa]', el).onclick = () => fCsv.click();
  fCsv.onchange = async () => {
    try {
      const nous = importaFiles(llegeixCSV(await fCsv.files[0].text()));
      if (!nous.length) throw new Error('El fitxer no té files d\'alumnes.');
      const ex = nous.slice(0, 3).map(a => `${a.llinatges}, ${a.nom} (${[FAMILIES[a.familia] || a.programa, a.curs, a.especialitat].filter(Boolean).join(' ') || 'sense programa'})`).join('\n');
      if (!await confirma(`S'importaran ${nous.length} alumnes. Exemple:\n\n${ex}\n\nVoleu continuar?`)) return;
      await alumnes.desaMolts(nous);
      toast(`${nous.length} alumnes importats`);
      recarrega();
    } catch (err) { avisa(err.message); } finally { fCsv.value = ''; }
  };
  const json = () => JSON.stringify({ tipus: 'alumnat-conservatori-manacor', data: new Date().toISOString(), alumnes: llista }, null, 1);
  const fitxer = `alumnat-copia-${isoDia(new Date())}.json`;
  $('[data-restaura]', el).onclick = () => fJson.click();
  fJson.onchange = async () => {
    try {
      const d = JSON.parse(await fJson.files[0].text());
      if (d.tipus !== 'alumnat-conservatori-manacor' || !Array.isArray(d.alumnes)) throw new Error('No és una còpia d\'aquesta aplicació.');
      if (!await confirma(`Voleu recuperar ${d.alumnes.length} fitxes de la còpia del ${dataCurta(d.data.slice(0, 10))}? Les que ja hi són se sobreescriuran.`)) return;
      await alumnes.desaMolts(d.alumnes);
      toast('Còpia recuperada');
      recarrega();
    } catch (err) { avisa(err.message); } finally { fJson.value = ''; }
  };
  const bk = $('[data-backup]', el), db = $('[data-drive-backup]', el), bu = $('[data-buida]', el);
  if (bk) bk.onclick = () => descarrega(fitxer, json(), 'application/json');
  if (db) db.onclick = async () => {
    try {
      const f = await drive.pujaFitxer(fitxer, json(), 'application/json', drive.carpeta('copies'));
      toast('Còpia desada al Drive');
      window.open(f.webViewLink, '_blank', 'noopener');
    } catch (err) { avisa('Drive: ' + err.message); }
  };
  if (bu) bu.onclick = async () => {
    if (await demana(`S'esborraran ${n === 1 ? 'la fitxa' : `les ${n} fitxes`} ${srv ? 'del servidor, per a tot l\'equip directiu' : "d'aquest navegador"}, i no es pot desfer. Escriviu ESBORRA per confirmar-ho.`, { ok: 'Esborra' }) !== 'ESBORRA') return;
    await alumnes.buida();
    toast('Fitxes esborrades');
    recarrega();
  };
}

// Obre el formulari d'un alumne (null: un de nou). fet(esborrat) quan s'ha desat o esborrat
export async function editaAlumne(a, fet) {
  const [esp, centre, ens] = await Promise.all([dades('especialitats'), dades('centre'), dades('ensenyaments')]);
  fitxa(a, esp, centre, fet, ens);
}

export const ordinal = n => n + ({ 1: 'r', 2: 'n', 3: 'r', 4: 't' }[n] || 'è');

// ---------- Programa → itinerari → curs ----------
// Opcions del desplegable de programa, a partir de data/ensenyaments.json
function opcionsPrograma(ens, v) {
  const sel = clau => (clau === `${v.familia}|${v.programaNom || ''}` || (!v.programaNom && clau === `${v.familia}|`)) ? 'selected' : '';
  // Els reglats (EE, PEI, EP) van junts sota «Ensenyaments reglats», com els altres programes sota el seu nom
  const reglats = ens.families.filter(f => f.reglat && f.clau !== 'acces');
  let posats = false;
  const blocs = ens.families.filter(f => f.clau !== 'acces').map(f => {
    if (f.reglat) {
      if (posats) return '';
      posats = true;
      return `<optgroup label="Ensenyaments reglats">${reglats.map(r => `<option value="${r.clau}|" ${sel(r.clau + '|')}>${esc(r.nom)}</option>`).join('')}</optgroup>`;
    }
    return `<optgroup label="${esc(f.nom)}">${(f.programes || []).filter(p => !p.inactiu || sel(`${familiaDe(f.clau, p.nom)}|${p.nom}`)).map(p => {
      const fam = familiaDe(f.clau, p.nom);
      return `<option value="${fam}|${esc(p.nom)}" ${sel(`${fam}|${p.nom}`)}>${esc(p.nom)}</option>`;
    }).join('')}</optgroup>`;
  });
  blocs.push(`<optgroup label="Altres"><option value="agr|" ${sel('agr|')}>Només una agrupació (banda, orquestra, coral…)</option></optgroup>`);
  return blocs.join('');
}
export const etiquetaCurs = (ens, a) => familiaEns(ens, a.familia)?.programes?.find(p => p.nom === a.programaNom)?.nivells?.[a.curs] || (ordinal(a.curs) + ' curs');
const familiaDe = (clau, nomPrograma) => clau === 'mam' && /adults/i.test(nomPrograma) ? 'mama' : clau;
const familiaEns = (ens, familia) => ens.families.find(f => f.clau === (familia === 'mama' ? 'mam' : familia));
const euros = n => n.toLocaleString('ca', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const preuNum = t => +(String(t || '').replace(/[^\d,]/g, '').replace(',', '.')) || 0;

// ---------- Grups i professorat de cada assignatura (de la còpia dels horaris del Gwido) ----------
const DC = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const net = s => normalitza(s).replace(/\s+/g, ' ').trim();
const durada = m => !m ? '' : m < 60 ? `${m}'` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}'` : ''}`;
const clauApartat = a => a.especialitat === 2 ? `${a.nom} (2a especialitat)` : a.nom;
// Cursos d'un grup: el camp «nivell» o, si no n'hi ha, el que diu el nom («1r», «2n a 4rt»); null = qualsevol
function cursosDeGrup(g) {
  if (g.nivell) return llegeixCursos(g.nivell);
  const n = (g.nom || '').replace(/^[^-]*-\s*/, '');
  const r = n.match(/\b(\d)\s*(?:r|n|t|rt|è|e)\s+a\s+(\d)\s*(?:r|n|t|rt|è|e)?\b/i);
  if (r) return Array.from({ length: +r[2] - +r[1] + 1 }, (_, i) => String(+r[1] + i));
  const l = [...n.matchAll(/\b(\d)\s*(?:r|n|t|rt|è|e)\b/gi)].map(x => x[1]);
  return l.length ? l : null;
}
// Família de l'instrument, per saber quina col·lectiva li toca: corda → orquestra, vent → banda
const FAMILIA_INST = {
  corda: ['violí', 'viola', 'violoncel', 'contrabaix', 'arpa'],
  fusta: ['flauta', 'oboè', 'clarinet', 'fagot', 'saxòfon'],
  metall: ['trompa', 'trompeta', 'trombó', 'tuba', 'bombardí'],
  percussio: ['percussió'],
};
const familiaInst = esp => Object.entries(FAMILIA_INST).find(([, l]) => l.some(x => normalitza(esp || '').startsWith(normalitza(x))))?.[0] || '';
const tocaCollectiva = (fam, text) => {
  const t = net(text);
  if (fam === 'corda') return /corda|orquestra/.test(t);
  if (fam === 'percussio') return /percussi|banda/.test(t);
  if (fam === 'fusta') return /fusta|banda/.test(t) || (/vent/.test(t) && !/metall/.test(t));
  if (fam === 'metall') return /metall|banda/.test(t) || (/vent/.test(t) && !/fusta/.test(t));
  return true;
};
// «Instrument individual 1 45'» → [, '1', '45']
const INST_MIDA = /^Instrument individual (\d)\s*(\d+)?'?$/;
// Professorat que fa classes individuals d'un instrument (a qualsevol programa), amb quants alumnes en té
// Els exprofessors no s'ofereixen, llevat del que la matrícula ja tenia triat (act)
const vigent = (M, g, act) => !M.profs[g.titularId]?.ex || act === 'prof:' + g.titularId;
const idDe = act => String(act || '').replace(/^prof:/, '');
// El que ja estava triat hi ha de ser encara que el Gwido n'hagi passat les classes a un altre: si no, en desar es perdria
const afegeixTriat = (M, per, act) => { const p = M.profs[idDe(act)]; if (p?.ex || p?.fora) per[p.id] ||= { valor: 'prof:' + p.id, nom: nomMat(M, p.id), n: 0, mida: 0 }; };
/* Titular de baixa: la matrícula continua sent seva (es desa el titular i, en acabar la substitució, no s'ha de canviar res),
 * però es mostra qui li fa ara les classes. */
const titularDe = (M, g) => g.deTitular && !M.profs[g.deTitular].ex ? g.deTitular : g.titularId;
const nomMat = (M, id) => { const p = M.profs[id]; return !p ? '' : p.fora && !p.ex ? `${M.profs[M.quiFa(id)].complet} · substitueix ${p.complet || p.nom}` : p.complet || p.nom; };
// Nom que es posa a «Professor/a d'instrument» quan es tria una opció
const nomTriat = (M, valor, text) => { const p = M?.profs[idDe(valor)]; return p?.fora ? p.complet || p.nom : text.split(' · ')[0]; };
const marcaEx = (M, valor) => M.profs[idDe(valor)]?.ex ? ' · ' + marcaProf(M.profs[idDe(valor)]).toLowerCase() : '';
function profsInstrument(M, inst, fam, seu = '', act = '') {
  if (!M) return [];
  let gs = Object.values(M.grups).filter(g => !g.permanent && net(g.assignatura).startsWith(net(inst) + ' ') && !/pendent/i.test(g.assignatura));
  if (seu) { const d = gs.filter(g => { const ss = seusDeGrup(M, g); return !ss.size || ss.has(net(seu)); }); if (d.length) gs = d; }
  const per = {};
  for (const g of gs.filter(g => vigent(M, g, act))) {
    const k = titularDe(M, g) || g.titular || '?';
    const o = (per[k] ||= { valor: 'prof:' + k, nom: nomMat(M, k) || (g.titular || '').replace(/^(.*),\s*(.*)$/, '$2 $1') || 'Sense professor', n: 0, mida: 0 });
    o.n++; if (/a mida/i.test(g.assignatura)) o.mida++;
  }
  // Professorat amb aquesta especialitat a Professorat, encara que no hi tengui cap alumne
  for (const p of fanEspecialitat(M, inst, idDe(act))) per[p.id] ||= { valor: 'prof:' + p.id, nom: nomMat(M, p.id), n: 0, mida: 0 };
  afegeixTriat(M, per, act);
  return Object.values(per).sort((x, y) => y.mida - x.mida || x.nom.localeCompare(y.nom, 'ca'))
    .map(o => ({ valor: o.valor, text: (!o.n ? o.nom + (marcaEx(M, o.valor) ? '' : ' · encara sense alumnes') : `${o.nom} · ${o.n} alumne${o.n === 1 ? '' : 's'} ${/^[aeiouàèéíòóúh]/i.test(inst) ? "d'" : 'de '}${inst.toLowerCase()}`) + marcaEx(M, o.valor) }));
}
// Opcions per a una assignatura del pla: grups col·lectius del curs, o professorat si les classes són individuals
// Seus on es fa un grup (per l'aula de les seves sessions): «Manacor», «Capdepera»
const seusDeGrup = (M, g) => new Set(g.sessions.map(x => M.espais[x.espaiId]?.edifici).filter(Boolean).map(e => net(e)));
function opcionsAssignatura(M, a, fam, curs, esp, seu = '', act = '') {
  if (!M) return null;
  let noms = (a.gwido || []).map(net);
  if (!noms.length && /individual/i.test(a.nom) && esp) noms = [net(`${esp} ${fam === 'ee' ? 'elemental reglat' : 'professional'}`)];
  let gs = Object.values(M.grups).filter(g => noms.includes(net(g.assignatura)) && !/pendent/i.test(g.assignatura));
  // Instrument sense cap alumne en aquest programa (p. ex. fagot a EE): el professorat que el fa a altres programes
  if (!gs.length && /individual/i.test(a.nom) && esp) gs = Object.values(M.grups).filter(g => net(g.assignatura).startsWith(net(esp) + ' ') && !/pendent/i.test(g.assignatura) && (g.places || 0) <= 1);
  // Només els grups de la seu de l'alumne (els que no tenen aula assignada, també)
  if (seu) gs = gs.filter(g => { const ss = seusDeGrup(M, g); return !ss.size || ss.has(net(seu)); });
  const nous = /individual/i.test(a.nom) && esp ? fanEspecialitat(M, esp, idDe(act)) : [];
  if (!gs.length && !nous.length && !noHiEs(M.profs[idDe(act)])) return { tipus: 'cap', opcions: [] };
  const prof = g => M.profs[g.titularId]?.complet || (g.titular || '').replace(/^(.*),\s*(.*)$/, '$2 $1') || 'Sense professor';
  if (gs.every(g => (g.places || 0) <= 1)) {
    const per = {};
    for (const g of gs.filter(g => vigent(M, g, act))) { const k = titularDe(M, g) || g.titular || '?'; (per[k] ||= { valor: 'prof:' + k, nom: nomMat(M, k) || prof(g), n: 0 }).n++; }
    for (const p of nous) per[p.id] ||= { valor: 'prof:' + p.id, nom: nomMat(M, p.id), n: 0 };
    afegeixTriat(M, per, act);
    return { tipus: 'prof', opcions: Object.values(per).sort((x, y) => x.nom.localeCompare(y.nom, 'ca')).map(o => ({ valor: o.valor, text: o.nom + (o.n ? ` · ${o.n} alumne${o.n === 1 ? '' : 's'}` : marcaEx(M, o.valor) ? '' : ' · encara sense alumnes') + marcaEx(M, o.valor), prof: o.nom })) };
  }
  gs = gs.filter(g => { const c = cursosDeGrup(g); return !c || !curs || c.includes(String(curs)); });
  // Instrument col·lectiu: només la de la família de l'instrument (si n'hi ha cap que hi encaixi)
  const fi = /col·lectiu/i.test(a.nom) ? familiaInst(esp) : '';
  if (fi) { const d = gs.filter(g => tocaCollectiva(fi, `${g.nom} ${g.assignatura}`)); if (d.length) gs = d; }
  const pei = gs.filter(g => g.app?.programa ? g.programa === 'PEI' : /\bPEI\b/.test(g.nom));
  if (pei.length && pei.length < gs.length) gs = fam === 'pei' ? pei : gs.filter(g => !pei.includes(g));
  return { tipus: 'grup', opcions: gs.sort((x, y) => x.nom.localeCompare(y.nom, 'ca', { numeric: true })).map(g => {
    const n = (g.membres || []).length, ple = g.places && n >= g.places;
    const hora = g.sessions.map(x => `${DC[x.dia]} ${hm(x.ini)}`).join(', ');
    return { valor: g.id, ple, minuts: g.sessions.reduce((t, x) => t + (x.fi - x.ini), 0), text: `${nomGrup(g).nom} · ${ple ? 'PLE ' : ''}${n}/${g.places || '?'} places · ${prof(g)}${hora ? ' · ' + hora : ''}`, prof: prof(g) };
  }) };
}

/* Fitxa de matrícula: programa → itinerari → curs, i a partir d'aquí el que el pla d'estudis permet:
 * especialitat (filtrada per itinerari), 2a especialitat (amb doble cambra des de 3r d'EP),
 * assignatures o sessions dels programes no reglats, o una agrupació sola. */
function lligaPrograma(form, ens, v, especsTotes, sempre = new Set()) {
  const q = s => $(s, form);
  const selP = q('[data-programa]'), selI = q('[data-itinerari]'), selC = q('[data-curs]');
  const opt = (val, txt, actual) => `<option value="${esc(val)}" ${String(actual) === String(val) ? 'selected' : ''}>${esc(txt)}</option>`;
  const mostra = (camp, si) => { q(camp).hidden = !si; q(camp).querySelectorAll('select,input').forEach(x => { x.disabled = !si; }); };
  const itinNom = nomItinerari;
  // Professor que la matrícula ja tenia, mentre no es canviï d'instrument
  const v0 = v, triatAbans = (k, inst, segon) => inst && inst === (segon ? v0.especialitat2 : v0.especialitat) ? v0.grups?.[k] || '' : '';
  let M = null;
  let estatM = 'carregant', motiuM = '';
  // La seu de l'alumne (pestanya Alumne/a): els grups i el professorat es filtren per seu
  const selSeu = () => form.closest('form')?.querySelector('[name=seu]');
  const seuAlumne = () => { const x = selSeu()?.value || ''; return x === 'Seu central' ? 'Manacor' : x; };
  setTimeout(() => selSeu()?.addEventListener('change', () => resum()));
  const carregaM = (intent = 1) => carregaModel().then(x => {
    M = x; estatM = x ? 'ok' : 'buit'; motiuM = errorModel;
    const dl = form.closest('form')?.querySelector('#prof-l');
    if (dl && x) dl.innerHTML = Object.values(x.profs).filter(p => !noHiEs(p)).map(p => p.complet || p.nom).sort((a, b) => a.localeCompare(b, 'ca')).map(n => `<option value="${esc(n)}">`).join('');
    if (!x && errorModel && intent < 3) { estatM = 'carregant'; setTimeout(() => carregaM(intent + 1), 1500); }
    pintaEspecialitats(); // amb el professorat, ja es pot filtrar l'oferta d'instruments
  }).catch(e => { console.error(e); estatM = 'error'; motiuM = e.message || String(e); resum(); });
  carregaM();
  const estat = () => {
    const [fam, nomP] = selP.value.split('|');
    const f = familiaEns(ens, fam);
    const prog = f?.programes?.find(p => p.nom === nomP);
    const pla = f?.plans?.[selI.value]?.[selC.value];
    return { fam, f, prog, pla };
  };

  /* Només s'ofereix el que tenim: els instruments que algun professor fa ara (segons els horaris del Gwido).
   * El que ja tenia triat la matrícula es manté, perquè no es perdi en editar-la. */
  const oferta = (llista, actual = '') => !M ? llista : llista.filter(e => e === actual || sempre.has(e) || profsInstrument(M, e).length);
  // I les assignatures que no estan marcades «No s'oferta» a Configuració
  const ofertes = (aps, marcats) => aps.filter(a => !a.inactiu || marcats.has(a.nom));
  const pintaEspecialitats = () => {
    const { fam, f, pla } = estat();
    const reglat = !!f?.plans;
    const sE = q('[data-especialitat]'), s2 = q('[data-especialitat2]');
    const ant1 = sE.value || v.especialitat, ant2 = s2.value || v.especialitat2;
    let llista = [];
    if (reglat) llista = Object.entries(ens.especialitatsReglades).filter(([, its]) => !selI.value || its.includes(selI.value)).map(([e]) => e);
    else if (fam === 'ini') llista = especsTotes;
    mostra('[data-camp-esp]', llista.length > 0);
    sE.innerHTML = `<option value="">—</option>${oferta(llista, ant1).map(e => opt(e, e, ant1)).join('')}`;
    // 2a especialitat: només si el pla d'aquest curs i itinerari en té
    const e2 = pla?.apartats.filter(a => a.especialitat === 2) || [];
    mostra('[data-camp-esp2]', e2.length > 0);
    s2.innerHTML = `<option value="">No</option>${oferta(Object.keys(ens.especialitatsReglades), ant2).filter(e => e !== sE.value).map(e => opt(e, e, ant2)).join('')}`;
    resum();
  };

  const resum = () => {
    const { fam, f, prog, pla } = estat();
    const box = q('[data-pla]');
    const tria = q('[data-tria]');
    tria.innerHTML = '';
    let html = '';
    if (pla) {
      const e1 = pla.apartats.filter(a => a.especialitat !== 2);
      const e2 = pla.apartats.filter(a => a.especialitat === 2);
      const amb2 = e2.length > 0 && !q('[data-camp-esp2]').hidden && !!q('[data-especialitat2]').value;
      const preu2 = amb2 ? (e2.find(a => a.preu)?.preu || 0) : 0;
      // Assignatures del curs, cadascuna amb el seu grup o professor
      const triats = { ...(v.grups || {}), ...Object.fromEntries([...form.querySelectorAll('[data-grup-ap]')].map(x => [x.dataset.grupAp, x.value])) };
      const esp1 = q('[data-especialitat]').value, esp2 = q('[data-especialitat2]').value;
      const seu = seuAlumne();
      const fila = a => {
        // Curs de l'assignatura (Harmonia comença a 3r d'EP: el seu grup «1» és el de 3r)
        const inici = Math.min(...Object.entries(f.plans[selI.value] || {}).filter(([, p]) => p.apartats.some(y => y.nom === a.nom)).map(([c]) => +c));
        const k = clauApartat(a), o = opcionsAssignatura(M, a, fam, isFinite(inici) ? +selC.value - inici + 1 : selC.value, a.especialitat === 2 ? esp2 : esp1, seuAlumne(), triatAbans(k, a.especialitat === 2 ? esp2 : esp1, a.especialitat === 2));
        let cel;
        if (!o) cel = `<small class="muted">${estatM === 'carregant' ? '…' : '—'}</small>`;
        else if (!o.opcions.length) cel = `<small class="muted">${/individual/i.test(a.nom) && !(a.especialitat === 2 ? esp2 : esp1) ? 'Triau l\'especialitat' : /individual/i.test(a.nom) ? 'Professor per assignar' : `Cap grup${seu ? ' a ' + esc(seu) : ''} al Gwido`}</small>`;
        else {
          const act = triats[k] ?? (o.opcions.length === 1 && !o.opcions[0].ple ? o.opcions[0].valor : '');
          if (o.opcions.length === 1) {
            const x = o.opcions[0];
            cel = `<span>${esc(x.text)}</span><input type="hidden" data-grup-ap="${esc(k)}" data-tipus="${o.tipus}" value="${esc(x.ple && act !== x.valor ? '' : x.valor)}">`;
          } else cel = `<select data-grup-ap="${esc(k)}" data-tipus="${o.tipus}"><option value="">— ${o.tipus === 'prof' ? 'Triau el professor' : 'Triau el grup'} —</option>${o.opcions.map(x => `<option value="${esc(x.valor)}" ${x.ple && x.valor !== act ? 'disabled' : ''} ${x.valor === act ? 'selected' : ''}>${esc(x.text)}</option>`).join('')}</select>`;
        }
        // Durada: la del grup triat (les seves sessions) o, si no, la del pla d'estudis
        const triat = o?.opcions.find(x => x.valor === (triats[k] ?? (o.opcions.length === 1 ? o.opcions[0].valor : '')));
        const m = triat?.minuts || a.minuts || 0;
        return `<tr><td>${esc(a.nom)}${a.especialitat === 2 ? ` <small class="muted">(2a esp.)</small>` : ''}${/cambra/i.test(a.nom) && a.especialitat === 2 ? ' <span class="tag">doble cambra</span>' : ''}</td><td>${cel}</td><td class="num durada"><small class="muted">${durada(m)}</small></td></tr>`;
      };
      html = `<strong>${ordinal(selC.value)} curs · ${esc(itinNom(selI.value))}</strong>
        <div class="table-wrap assignatures-mat"><table><thead><tr><th>Assignatura</th><th>Grup o professor</th><th class="num">Durada</th></tr></thead><tbody>
        ${e1.map(fila).join('')}${amb2 ? `<tr><th colspan="3">2a especialitat (${esc(esp2)})</th></tr>${e2.map(fila).join('')}` : ''}</tbody></table></div>
        ${!M ? `<small class="muted">${estatM === 'carregant' ? 'Carregant els grups i el professorat…'
          : motiuM || estatM === 'error' ? `No s'han pogut llegir els horaris del Gwido del servidor (${esc(motiuM || 'error desconegut')}). Tornau a carregar la pàgina; si continua, digau-ho.`
          : 'Per veure-hi els grups, les places i el professorat, cal tenir copiats els horaris del Gwido (Horaris i aules).'}</small><br>` : ''}
        ${(() => { const m = [...e1, ...(amb2 ? e2 : [])].reduce((t, a) => t + (a.minuts || 0), 0); return m ? `<br><strong>Horari:</strong> ≈ ${(m / 60).toLocaleString('ca', { maximumFractionDigits: 1 })} h/setmana` : ''; })()}
        <br><strong>Preu:</strong> ${esc(pla.preu)}${preu2 ? ` + ${euros(preu2)} = ${euros(preuNum(pla.preu) + preu2)}` : ''}`;
    } else if (prog?.apartats && ['mam', 'mama'].includes(fam) && prog.apartats.some(a => INST_MIDA.test(a.nom))) {
      html = pintaMida(prog);
    } else if (prog?.apartats) {
      // No reglats: es trien assignatures (Música a mida) o sessions (Dansa)
      const tots = prog.apartats;
      const triables = ofertes(tots.filter(a => !a.obligatori), new Set(v.apartats || []));
      const obl = tots.filter(a => a.obligatori && !a.inactiu);
      if (triables.length) {
        const marcats = new Set(v.apartats || []);
        const checks = l => `<div class="checks">${l.map(a => `<label class="chk"><input type="checkbox" value="${esc(a.nom)}" ${marcats.has(a.nom) ? 'checked' : ''}> ${esc(nomPropi(a.nom) || a.nom)}${a.preu ? ` <small class="muted">${euros(a.preu)}</small>` : ''}</label>`).join('')}</div>`;
        // Les activitats puntuals, a part de les assignatures
        const acts = triables.filter(a => activitatDe(a.nom)), assigs = triables.filter(a => !activitatDe(a.nom));
        tria.innerHTML = (assigs.length ? `<span class="lbl">${/sessió/.test(assigs[0].nom) ? 'Sessions setmanals' : 'Assignatures'}</span>${checks(assigs)}` : '')
          + (acts.length ? `<span class="lbl"${assigs.length ? ' style="margin-top:10px"' : ''}>${ACTIVITATS}</span>${checks(acts)}` : '');
        tria.querySelectorAll('input').forEach(i => i.onchange = () => { v = { ...v, apartats: [...tria.querySelectorAll('input:checked')].map(x => x.value) }; resum(); });
      }
      const marcatsAra = [...tria.querySelectorAll('input:checked')].map(x => x.value);
      const total = [...obl, ...tots.filter(a => marcatsAra.includes(a.nom))].reduce((t, a) => t + (a.preu || 0), 0) + (/sessi/.test(prog.preu || '') ? 0 : preuNum(prog.preu));
      html = `${obl.length ? `<strong>Inclou:</strong> ${obl.map(a => esc(a.nom)).join(' · ')}<br>` : ''}${total ? `<strong>Preu:</strong> ${euros(total)}` : ''}`;
    } else if (fam === 'agr') {
      const ag = ens.agrupacionsObertes.find(x => x.nom === q('[data-agrupacio]').value);
      html = ag ? `S'inscriu només a <strong>${esc(ag.nom)}</strong> (grup «${esc(ag.grup)}»). Al Gwido correspon a Música a mida → «${esc(ag.assignaturaGwido)}».` : 'Triau l\'agrupació.';
    }
    tria.hidden = !tria.innerHTML;
    box.hidden = !html;
    box.innerHTML = html;
    // Si l'instrument individual només té un professor, ja omple el professor d'instrument de la fitxa
    const unic = box.querySelector('input[data-grup-ap="Instrument individual"]');
    const prF = form.closest('form')?.querySelector('[name=professor]');
    if (unic?.value && prF && !prF.value) prF.value = nomTriat(M, unic.value, unic.previousElementSibling.textContent);
    box.querySelectorAll('select[data-grup-ap]').forEach(sel => sel.onchange = () => {
      v = { ...v, grups: { ...(v.grups || {}), [sel.dataset.grupAp]: sel.value } };
      // El professor d'instrument de la fitxa surt del que es tria per a l'instrument individual
      const pr = form.closest('form')?.querySelector('[name=professor]');
      if (pr && /^Instrument individual$/.test(sel.dataset.grupAp) && sel.value) pr.value = nomTriat(M, sel.value, sel.selectedOptions[0].text);
      resum(); // actualitza la durada del grup triat
    });
  };

  /* Música a mida: primer què vol fer (instrument i durada, combo, llenguatge…), després quin instrument
   * (només els que el centre ofereix) i després el professor, entre els que fan aquell instrument. */
  function pintaMida(prog) {
    const tria = q('[data-tria]');
    const { fam } = estat();
    const tots = prog.apartats;
    const perN = {};
    for (const a of tots) { const m = INST_MIDA.exec(a.nom); if (m) (perN[m[1]] ||= []).push(a); }
    const marcats = new Set(v.apartats || []);
    for (const n in perN) perN[n] = ofertes(perN[n], marcats);
    for (const n in perN) if (!perN[n].length) delete perN[n];
    const altres = ofertes(tots.filter(a => !INST_MIDA.test(a.nom)), marcats);
    const grupsV = v.grups || {};
    // L'oferta: els instruments que algun professor fa ara (amb els horaris carregats)
    const fila = n => {
      const ds = perN[n].sort((x, y) => (x.minuts || 0) - (y.minuts || 0));
      const triada = ds.find(a => marcats.has(a.nom))?.nom || '';
      const inst = n === '1' ? v.especialitat || '' : v.especialitat2 || '';
      const ps = triada && inst ? profsInstrument(M, inst, fam, seuAlumne(), triatAbans(triada, inst, n !== '1')) : null;
      const actP = grupsV[triada] || (ps?.length === 1 ? ps[0].valor : '');
      return `<div class="mida-inst">
        <label>${n === '1' ? 'Instrument' : 'Segon instrument'}<select data-durada="${n}"><option value="">${n === '1' ? '— No —' : 'No'}</option>${ds.map(a => `<option value="${esc(a.nom)}" ${a.nom === triada ? 'selected' : ''}>${esc((INST_MIDA.exec(a.nom)[2] || '') + "' a la setmana")}${a.preu ? ' · ' + euros(a.preu) : ''}</option>`).join('')}</select></label>
        ${triada ? `<label>Quin instrument<select data-inst="${n}"><option value="">— Triau l'instrument —</option>${oferta(especsTotes, inst).filter(e => n === '1' || e !== v.especialitat).map(e => `<option ${e === inst ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>` : ''}
        ${triada && inst ? `<label>Professor/a${!M ? `<small class="muted">${estatM === 'carregant' ? 'Carregant el professorat…' : 'Cal la còpia dels horaris del Gwido per veure el professorat.'}</small>`
          : ps.length ? `<select data-grup-ap="${esc(triada)}" data-tipus="prof"><option value="">— Triau el professor —</option>${ps.map(x => `<option value="${esc(x.valor)}" ${x.valor === actP ? 'selected' : ''}>${esc(x.text)}</option>`).join('')}</select>`
          : `<small class="muted">Per assignar: ara mateix cap professor fa ${esc(inst.toLowerCase())}. Es queda a l'espera fins que hi hagi professor.</small>`}</label>` : ''}</div>`;
    };
    const ns = Object.keys(perN).sort();
    const amb1 = (perN['1'] || []).some(a => marcats.has(a.nom));
    tria.innerHTML = `<span class="lbl">Què vol fer</span>
      ${ns.filter(n => n === '1' || amb1).map(fila).join('')}
      ${altres.length ? `<span class="lbl" style="margin-top:10px">Altres assignatures</span><div class="checks">${altres.map(a => `<label class="chk"><input type="checkbox" data-altra value="${esc(a.nom)}" ${marcats.has(a.nom) ? 'checked' : ''}> ${esc(a.nom)}${a.preu ? ` <small class="muted">${euros(a.preu)}</small>` : ''}</label>`).join('')}</div>` : ''}`;
    const llegeix = () => {
      const ap = [...tria.querySelectorAll('[data-durada]')].map(x => x.value).filter(Boolean);
      const alt = [...tria.querySelectorAll('[data-altra]:checked')].map(x => x.value);
      const i1 = tria.querySelector('[data-inst="1"]')?.value || '', i2 = tria.querySelector('[data-inst="2"]')?.value || '';
      const gs = Object.fromEntries([...tria.querySelectorAll('[data-grup-ap]')].map(x => [x.dataset.grupAp, x.value]));
      v = { ...v, apartats: [...ap, ...alt], especialitat: ap.some(a => INST_MIDA.exec(a)[1] === '1') ? i1 : '', especialitat2: ap.some(a => INST_MIDA.exec(a)[1] === '2') ? i2 : '', grups: gs };
    };
    tria.querySelectorAll('select, input').forEach(x => x.onchange = () => {
      llegeix();
      // El professor d'instrument de la fitxa és el que es tria per al primer instrument
      const pr = form.closest('form')?.querySelector('[name=professor]');
      if (pr && x.dataset.grupAp && INST_MIDA.exec(x.dataset.grupAp)?.[1] === '1' && x.value) pr.value = nomTriat(M, x.value, x.selectedOptions[0].text);
      resum();
    });
    const sel = tots.filter(a => marcats.has(a.nom));
    const total = sel.reduce((t, a) => t + (a.preu || 0), 0);
    const min = sel.reduce((t, a) => t + (a.minuts || 0), 0);
    return sel.length ? `<strong>Triat:</strong> ${sel.map(a => esc(INST_MIDA.test(a.nom) ? `${(INST_MIDA.exec(a.nom)[1] === '1' ? v.especialitat : v.especialitat2) || 'Instrument'} ${INST_MIDA.exec(a.nom)[2]}'` : a.nom)).join(' · ')}
      ${min ? `<br><strong>Horari:</strong> ${durada(min)} a la setmana` : ''}${total ? `<br><strong>Preu:</strong> ${euros(total)}` : ''}` : '';
  }

  const actualitzaCurs = () => {
    const { f, prog } = estat();
    const itins = f?.itineraris || {};
    const nivells = prog?.nivells;
    let cursos = [];
    if (selI.value && itins[selI.value]) cursos = Object.keys(itins[selI.value]);
    else if (nivells) cursos = Object.keys(nivells);
    const ant = selC.value || v.curs;
    selC.innerHTML = cursos.length ? `<option value="">—</option>${cursos.map(c => opt(c, nivells?.[c] || ordinal(c), ant)).join('')}` : '';
    mostra('[data-camp-curs]', cursos.length > 0 && (!Object.keys(itins).length || !!selI.value));
    selC.required = cursos.length > 0;
    q('[data-camp-curs] .lbl-curs').textContent = nivells ? 'Nivell' : 'Curs';
    pintaEspecialitats();
  };
  const actualitzaItin = () => {
    const { fam, f, prog } = estat();
    const itins = Object.keys(f?.itineraris || {});
    const ant = selI.value || v.itinerari;
    selI.innerHTML = itins.length ? `<option value="">— Triau l'itinerari —</option>${itins.map(i => opt(i, itinNom(i), ant)).join('')}` : '';
    mostra('[data-camp-itin]', itins.length > 0);
    selI.required = itins.length > 0;
    mostra('[data-camp-agr]', fam === 'agr');
    const estils = prog?.estils;
    mostra('[data-camp-estil]', !!estils);
    if (estils) q('[data-estil]').innerHTML = `<option value="">—</option>${estils.map(e => opt(e, e, v.estil)).join('')}`;
    actualitzaCurs();
  };
  selP.onchange = () => { v = { ...v, itinerari: '', curs: '', apartats: [] }; selI.value = ''; selC.value = ''; actualitzaItin(); };
  selI.onchange = () => { v = { ...v, curs: '' }; selC.value = ''; actualitzaCurs(); };
  selC.onchange = pintaEspecialitats;
  q('[data-especialitat]').onchange = pintaEspecialitats;
  q('[data-especialitat2]').onchange = resum;
  q('[data-agrupacio]').onchange = resum;
  actualitzaItin();
}

// Una matrícula dins la fitxa (un alumne en pot tenir diverses: EP + Dansa, EE + Banda jove…)
function blocMatricula(ens, m, n) {
  return `<fieldset class="matricula" data-mat>
    <legend>Matrícula ${n}</legend>
    <button type="button" class="link treu-mat" data-treu-mat>Treu</button>
    <div class="form">
      <label class="full">Programa<select required data-programa><option value="">— Triau el programa —</option>${opcionsPrograma(ens, m)}</select></label>
      <label data-camp-agr hidden class="full">Agrupació<select data-agrupacio required><option value="">—</option>${ens.agrupacionsObertes.map(g => `<option ${m.agrupacio === g.nom ? 'selected' : ''}>${esc(g.nom)}</option>`).join('')}</select></label>
      <label data-camp-itin hidden>Itinerari<select data-itinerari></select></label>
      <label data-camp-curs hidden><span class="lbl-curs">Curs</span><select data-curs></select></label>
      <label data-camp-estil hidden>Estil<select data-estil></select></label>
      <label data-camp-esp hidden>Especialitat<select data-especialitat></select></label>
      <label data-camp-esp2 hidden>2a especialitat<select data-especialitat2></select></label>
      <div class="full" data-tria hidden></div>
      <p class="note full" data-pla hidden></p>
    </div>
  </fieldset>`;
}
// Llegeix una matrícula del formulari (només els camps visibles)
function llegeixBloc(bloc, ens) {
  // Només compta si el camp és visible dins la matrícula (el pas del formulari pot estar amagat)
  const val = s => { const el = $(s, bloc), h = el?.closest('[hidden]'); return el && !el.disabled && !(h && bloc.contains(h)) ? el.value : ''; };
  const [familia, programaNom] = $('[data-programa]', bloc).value.split('|');
  const m = { familia, programaNom, itinerari: val('[data-itinerari]'), curs: val('[data-curs]'), estil: val('[data-estil]'), especialitat: val('[data-especialitat]'), especialitat2: val('[data-especialitat2]'), agrupacio: val('[data-agrupacio]'), apartats: [...bloc.querySelectorAll('[data-tria] input:checked')].map(x => x.value) };
  // Reglats: el pla complet del curs (i el de la 2a especialitat, si n'hi ha) és obligatori
  const pla = familiaEns(ens, familia)?.plans?.[m.itinerari]?.[m.curs];
  if (pla) m.assignatures = pla.apartats.filter(x => x.especialitat !== 2 || m.especialitat2).map(clauApartat);
  if ($('[data-durada]', bloc)) {
    const ap = $$('[data-durada]', bloc).map(x => x.value).filter(Boolean);
    m.apartats = [...ap, ...$$('[data-altra]:checked', bloc).map(x => x.value)];
    m.especialitat = ap.some(a => INST_MIDA.exec(a)[1] === '1') ? $('[data-inst="1"]', bloc)?.value || '' : '';
    m.especialitat2 = ap.some(a => INST_MIDA.exec(a)[1] === '2') ? $('[data-inst="2"]', bloc)?.value || '' : '';
  }
  const grups = Object.fromEntries([...bloc.querySelectorAll('[data-grup-ap]')].map(x => [x.dataset.grupAp, x.value]).filter(([, x]) => x));
  if (Object.keys(grups).length) m.grups = grups;
  return m;
}
// Matrícules d'un alumne (compatible amb les fitxes antigues, que en tenien una sola)
export const matricules = a => (a.matricules?.length ? a.matricules
  : (a.familia ? [{ familia: a.familia, programaNom: a.programaNom || '', itinerari: a.itinerari || '', curs: a.curs || '', especialitat: a.especialitat || '', especialitat2: a.especialitat2 || '', agrupacio: a.agrupacio || '', estil: a.estil || '', apartats: a.apartats || [] }] : []))
  .map(m => m.itinerari === 'PIANO/GUITARRA' ? { ...m, itinerari: itinerariReal(m.itinerari, m.especialitat) } : m);

function fitxa(dadesA, esp, centre, recarrega, ens) {
  // «nova»: ja és als horaris del Gwido però a l'app encara no en té cap fitxa; el programa no és obligatori
  const { nova, ...a0 } = dadesA || {}, a = dadesA ? a0 : null, delGwido = !!a?.gwidoId;
  const v = a || { id: nouId(), estat: 'actiu', seu: 'Manacor', creat: new Date().toISOString() };
  // Instruments (i cant): les especialitats dels departaments que no són teòrics, d'agrupacions ni de dansa
  const especs = esp.especialitats.filter(e => !['teorica', 'conjunt', 'dansa'].includes(e.departament)).map(e => e.nom);
  // Especialitats que s'ofereixen encara que ara no hi hagi professor (si hi ha demanda, es farien)
  const ofertaSempre = new Set(esp.especialitats.filter(e => e.ofertaSempre).map(e => e.nom));
  const inp = (k, lab, type = 'text', extra = '') => `<label>${lab}<input type="${type}" name="${k}" value="${esc(v[k] || '')}" ${extra}></label>`;
  const RELACIONS = ['Mare', 'Pare', 'Tutor/a legal', 'Avi/àvia', 'Altres'];
  const rel = k => `<label>Relació amb l'alumne<select name="${k}"><option value="">—</option>${RELACIONS.map(r => `<option ${v[k] === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>`;
  const tutor = (n, kNom, kRel, kTel, kMail) => `<fieldset class="form full tutor-bloc"><legend>Tutor/a ${n}${n === 2 ? ' <small class="muted">(opcional)</small>' : ''}</legend>
      ${inp(kNom, 'Nom i llinatges')}${rel(kRel)}
      ${inp(kTel, 'Telèfon', 'tel')}${inp(kMail, 'Correu electrònic', 'email')}
      ${n === 2 ? '<p class="muted full" style="font-size:.85rem;margin:0">Només si l\'alumne té un segon tutor o tutora (pare i mare separats, etc.).</p>' : ''}</fieldset>`;
  modal(`
    <h2>${a ? esc(`${v.nom} ${v.llinatges || ''}`) : 'Afegeix un alumne'}</h2>
    <form class="form" data-f>
      <ol class="passos-mat full" role="tablist">
        <li><button type="button" role="tab" data-tab="al"><b>1</b> Alumne/a</button></li>
        <li data-pas-tu><button type="button" role="tab" data-tab="tu"><b>2</b> Família</button></li>
        <li><button type="button" role="tab" data-tab="ma"><b>3</b> Matrícula</button></li>
        <li><button type="button" role="tab" data-tab="re"><b>4</b> Resum</button></li>
      </ol>
      <div class="form full pestanya" data-pestanya="al">
      ${inp('nom', 'Nom', 'text', 'required')}${inp('llinatges', 'Llinatges')}
      <label>Data de naixement<span class="data-edat"><input type="date" name="dataNaixement" value="${esc(v.dataNaixement || '')}"><span class="muted" data-edat></span></span></label>
      <p class="full major-edat" data-major hidden><strong>Major d'edat</strong> · no cal posar tutors</p>
      ${inp('emailAlumne', 'Correu de l\'alumne', 'email')}${inp('telefonAlumne', 'Telèfon de l\'alumne', 'tel')}
      <label>Seu on farà classe<select name="seu">${centre.edificis.map(e => `<option ${(v.seu === 'Seu central' ? 'Manacor' : v.seu) === e.nom ? 'selected' : ''}>${e.nom}</option>`).join('')}</select></label>
      <label>Estat<select name="estat"><option value="actiu" ${v.estat !== 'baixa' ? 'selected' : ''}>Actiu</option><option value="baixa" ${v.estat === 'baixa' ? 'selected' : ''}>Baixa</option></select></label>
      </div>
      <div class="form full pestanya" data-pestanya="tu" hidden>
      ${tutor(1, 'tutorNom', 'tutorRelacio', 'telefon', 'email')}
      ${tutor(2, 'tutor2Nom', 'tutor2Relacio', 'tutor2Telefon', 'tutor2Email')}
      </div>
      <div class="form full pestanya" data-pestanya="ma" hidden>
      <div class="full matricules" data-matricules></div>
      <div class="full"><button type="button" class="btn btn-ghost btn-sm" data-afegeix-mat>+ Afegeix una altra matrícula</button></div>
      ${inp('professor', 'Professor/a d\'instrument', 'text', 'list="prof-l" autocomplete="off"')}<datalist id="prof-l"></datalist>
      ${inp('grups', 'Grups / agrupacions')}
      </div>
      <div class="form full pestanya" data-pestanya="re" hidden>
      <div class="full resum-mat" data-resum-mat></div>
      <label class="full">Categories<input name="categories" list="cat-l" value="${esc(v.categories || '')}" placeholder="p. ex. Família nombrosa, Alumnat PEI"></label>
      <datalist id="cat-l">${centre.categoriesAlumnat.map(c => `<option>${esc(c)}</option>`).join('')}</datalist>
      <label class="full">Carpeta del Drive (expedient)<input type="url" name="carpetaDrive" value="${esc(v.carpetaDrive || '')}" placeholder="https://drive.google.com/drive/folders/…"></label>
      <label class="full">Observacions<textarea name="observacions" rows="3">${esc(v.observacions || '')}</textarea></label>
      </div>
      <div class="actions full">
        <button type="button" class="btn btn-ghost" data-anterior>← Anterior</button>
        <button type="button" class="btn ${a ? 'btn-ghost' : ''}" data-seguent>Següent →</button>
        <button class="btn ${a ? '' : 'btn-ghost'}" data-desa>Desa</button>
        <button type="button" class="btn btn-ghost" data-imprimeix-mat hidden>Imprimeix</button>
        ${drive.configurat() ? '<button type="button" class="btn btn-ghost" data-crea-carpeta>Crea carpeta al Drive</button>' : ''}
        ${a && !nova ? `<button type="button" class="btn btn-danger" data-esborra>${delGwido ? 'Torna a les dades del Gwido' : 'Esborra'}</button>` : ''}
        <button type="button" class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button>
      </div>
    </form>`, dlg => {
    const form = $('[data-f]', dlg);
    const cont = $('[data-matricules]', form);
    // Passes: Alumne/a → Família → Matrícula → Resum (es pot anar a qualsevol pas clicant-lo)
    const PASSOS = ['al', 'tu', 'ma', 're'];
    let actual = 'al';
    // Major d'edat: el pas Família no cal (es bota i no surt a la barra)
    // Es calcula de la data de naixement (sense data, el que ja tenia la fitxa)
    const major = () => { const e = edat(form.dataNaixement.value); return e != null ? e >= 18 : !!v.majorEdat; };
    const passos = () => PASSOS.filter(x => x !== 'tu' || !major());
    const mou = n => { const l = passos(); obre(l[Math.max(0, Math.min(l.length - 1, l.indexOf(actual) + n))]); };
    const edat = iso => { if (!iso) return null; const n = dataLocal(iso), a = new Date(); return a.getFullYear() - n.getFullYear() - (a < new Date(a.getFullYear(), n.getMonth(), n.getDate()) ? 1 : 0); };
    const actualitzaMajor = () => {
      $('[data-pas-tu]', form).hidden = major();
      $('[data-major]', form).hidden = !major();
      const e = edat(form.dataNaixement.value);
      $('[data-edat]', form).textContent = e != null && e >= 0 ? `(${e} ${e === 1 ? 'any' : 'anys'})` : '';
      passos().forEach((x, k) => { $(`[data-tab="${x}"] b`, form).textContent = k + 1; });
    };
    form.dataNaixement.addEventListener('change', actualitzaMajor);
    form.dataNaixement.addEventListener('input', actualitzaMajor);
    const obre = t => {
      actual = t;
      const i = PASSOS.indexOf(t);
      $$('[data-tab]', form).forEach(b => { const j = PASSOS.indexOf(b.dataset.tab); b.classList.toggle('actiu', j === i); b.classList.toggle('fet', j < i); b.setAttribute('aria-selected', j === i); });
      $$('[data-pestanya]', form).forEach(p => { p.hidden = p.dataset.pestanya !== t; });
      $('[data-anterior]', form).hidden = i === 0;
      $('[data-seguent]', form).hidden = i === PASSOS.length - 1;
      $('[data-desa]', form).classList.toggle('btn-ghost', !a && i < PASSOS.length - 1);
      $('[data-imprimeix-mat]', form).hidden = t !== 're';
      if (t === 're') pintaResum();
      dlg.querySelector('.modal-body')?.scrollTo?.(0, 0);
    };
    // El pas actual ha de ser vàlid per passar al següent
    const valid = () => [...$(`[data-pestanya="${actual}"]`, form).querySelectorAll('input, select, textarea')].filter(x => !x.closest('[hidden]')).every(x => x.reportValidity());
    // Enter en un camp passa al pas següent (no desa una fitxa a mitges)
    form.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.target.matches('textarea, button') || actual === 're') return;
      e.preventDefault();
      if (valid()) mou(1);
    });
    $$('[data-tab]', form).forEach(b => b.onclick = () => obre(b.dataset.tab));
    $('[data-seguent]', form).onclick = () => { if (valid()) mou(1); };
    $('[data-anterior]', form).onclick = () => mou(-1);
    $('[data-imprimeix-mat]', form).onclick = () => {
      const w = open('', '_blank');
      if (!w) return;
      w.document.write(`<!doctype html><meta charset="utf-8"><title>Matrícula</title><style>body{font:14px system-ui;margin:24px;max-width:780px}table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border-bottom:1px solid #ddd;padding:5px;text-align:left}h2{margin:18px 0 4px}</style>${$('[data-resum-mat]', form).innerHTML}`);
      w.document.close(); w.focus(); w.print();
    };
    // Resum de tot el que s'ha triat, per revisar-ho abans de desar (i imprimir-lo o donar-lo a la família)
    const pintaResum = () => {
      const f = Object.fromEntries(new FormData(form));
      const tutors = [[f.tutorNom, f.tutorRelacio, f.telefon, f.email], [f.tutor2Nom, f.tutor2Relacio, f.tutor2Telefon, f.tutor2Email]].filter(t => t[0]);
      const mats = $$('[data-mat]', cont).map(b => {
        const sel = x => { const e = $(x, b), h = e?.closest('[hidden]'); return e && !(h && b.contains(h)) && e.value ? e.selectedOptions?.[0]?.text || e.value : ''; };
        const pla = $('[data-pla]', b)?.cloneNode(true);
        if (pla) {
          pla.querySelectorAll('select').forEach(e => { const sp = document.createElement('span'); sp.textContent = e.value ? e.selectedOptions[0].text : '— sense triar —'; if (!e.value) sp.className = 'falta'; e.replaceWith(sp); });
          pla.querySelectorAll('input[type=hidden]').forEach(e => e.remove());
        }
        return `<h3>${esc([sel('[data-programa]'), sel('[data-itinerari]'), sel('[data-curs]') && ordinal($('[data-curs]', b).value) + ' curs', sel('[data-especialitat]'), sel('[data-especialitat2]') && '2a: ' + sel('[data-especialitat2]'), sel('[data-agrupacio]'), sel('[data-estil]')].filter(Boolean).join(' · ') || 'Matrícula sense completar')}</h3>
          ${pla && !pla.hidden ? pla.innerHTML : ''}`;
      });
      $('[data-resum-mat]', form).innerHTML = `
        <h2>${esc(`${f.nom || ''} ${f.llinatges || ''}`.trim() || 'Alumne/a sense nom')}</h2>
        <p>${[f.dataNaixement && 'Nascut/da el ' + f.dataNaixement.split('-').reverse().join('/'), 'Seu: ' + f.seu, f.emailAlumne].filter(Boolean).map(esc).join(' · ')}</p>
        <h2>${major() ? 'Contacte' : 'Família'}</h2>
        ${major() ? `<p>Major d'edat: es contacta directament amb l'alumne/a${f.telefonAlumne || f.emailAlumne ? ' (' + esc([f.telefonAlumne, f.emailAlumne].filter(Boolean).join(' · ')) + ')' : ''}.</p>`
          : tutors.length ? `<ul>${tutors.map(t => `<li><strong>${esc(t[0])}</strong>${t[1] ? ` (${esc(t[1])})` : ''}${t[2] ? ' · ' + esc(t[2]) : ''}${t[3] ? ' · ' + esc(t[3]) : ''}</li>`).join('')}</ul>` : '<p class="falta">Falta el tutor o tutora.</p>'}
        <h2>Matrícula</h2>${mats.join('') || '<p class="falta">Sense matrícula.</p>'}
        ${f.professor ? `<p><strong>Professor/a d'instrument:</strong> ${esc(f.professor)}</p>` : ''}`;
    };
    // Si un camp obligatori és en una pestanya amagada, s'hi va
    form.addEventListener('invalid', e => { const p = e.target.closest('[data-pestanya]'); if (p?.hidden) obre(p.dataset.pestanya); }, true);
    actualitzaMajor();
    obre('al');
    const renumera = () => $$('[data-mat]', cont).forEach((b, i, t) => { $('legend', b).textContent = `Matrícula ${i + 1}`; $('[data-treu-mat]', b).hidden = t.length < 2; });
    const afegeix = m => {
      cont.insertAdjacentHTML('beforeend', blocMatricula(ens, m, 0));
      const bloc = cont.lastElementChild;
      lligaPrograma(bloc, ens, m, especs, ofertaSempre);
      if (delGwido) $('[data-programa]', bloc).required = false;
      $('[data-treu-mat]', bloc).onclick = () => { cont.removeChild(bloc); renumera(); };
      renumera();
    };
    const inicials = matricules(v);
    (inicials.length ? inicials : [{}]).forEach(afegeix);
    $('[data-afegeix-mat]', form).onclick = () => afegeix({});
    form.onsubmit = async e => {
      e.preventDefault();
      const dadesForm = { ...Object.fromEntries(new FormData(form)), majorEdat: major() };
      const mats = $$('[data-mat]', cont).map(b => llegeixBloc(b, ens)).filter(m => m.familia);
      const p = mats[0] || {};
      // Els camps de dalt reflecteixen la primera matrícula (per a l'exportació CSV i les fitxes antigues)
      try { await alumnes.desa({ ...v, ...dadesForm, matricules: mats, familia: p.familia || '', programaNom: p.programaNom || '', itinerari: p.itinerari || '', curs: p.curs || '', especialitat: p.especialitat || '', especialitat2: p.especialitat2 || '', agrupacio: p.agrupacio || '', estil: p.estil || '', apartats: p.apartats || [], modificat: new Date().toISOString() }); } catch (err) { avisa(`No s'ha pogut desar: ${err.message}`); return; }
      dlg.close();
      toast(ambServidor && await onEsDesaAlumnat() === 'local' ? 'Desat només en aquest navegador: el servidor encara no guarda les fitxes.' : 'Canvis desats');
      recarrega();
    };
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = async () => {
      if (!await confirma(delGwido ? 'Es perdrà el que s\'ha canviat a l\'app d\'aquest alumne i tornaran a sortir les dades del Gwido.' : 'S\'esborrarà aquest alumne i no es pot desfer. Si només se\'n va, és millor posar-lo de «Baixa».', { ok: delGwido ? 'Torna a les del Gwido' : 'Esborra', perill: true })) return;
      await alumnes.esborra(v.id);
      dlg.close();
      recarrega(true);
    };
    const cc = $('[data-crea-carpeta]', dlg);
    if (cc) cc.onclick = async () => {
      const f = Object.fromEntries(new FormData(form));
      if (!f.nom) { toast('Primer posau el nom'); return; }
      try {
        cc.disabled = true;
        const c = await drive.creaCarpeta(`${f.llinatges || ''}, ${f.nom}`.replace(/^, /, ''), drive.carpeta('alumnat'));
        form.carpetaDrive.value = c.webViewLink;
        toast('Carpeta creada: desau la fitxa');
      } catch (err) { avisa('Drive: ' + err.message); }
      finally { cc.disabled = false; }
    };
  });
}
