import { $, $$, esc, dades, modal, toast, descarrega, llegeixCSV, escriuCSV, normalitza, dataCurta } from './util.js';
import { drive } from './drive.js';

/* Base de dades d'alumnat
 * ---------------------------------------------------------------
 * Les dades personals es guarden NOMÉS en aquest navegador (IndexedDB).
 * No es pugen mai al repositori ni a cap servidor. Per passar-les a un
 * altre ordinador: Còpia de seguretat (JSON) → Restaura.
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
export const alumnes = {
  tots: () => tx('readonly', s => s.getAll()),
  desa: a => tx('readwrite', s => s.put(a)),
  desaMolts: llista => tx('readwrite', s => llista.forEach(a => s.put(a))),
  esborra: id => tx('readwrite', s => s.delete(id)),
  buida: () => tx('readwrite', s => s.clear()),
};

export const FAMILIES = {
  sns: 'Sensibilització', ini: 'Iniciació', ee: 'Ensenyaments elementals', pei: 'PEI',
  ep: 'Ensenyaments professionals', mam: 'Música a mida', mama: 'Música a mida adults', dansa: 'Dansa',
};
const CAMPS = [
  ['nom', 'Nom'], ['llinatges', 'Llinatges'], ['dataNaixement', 'Data de naixement'], ['familia', 'Ensenyament'],
  ['curs', 'Curs'], ['itinerari', 'Itinerari'], ['especialitat', 'Especialitat'], ['especialitat2', '2a especialitat'],
  ['professor', 'Professor/a d\'instrument'], ['grups', 'Grups / agrupacions'], ['seu', 'Seu'],
  ['tutorNom', 'Tutor/a legal'], ['telefon', 'Telèfon'], ['email', 'Correu electrònic'],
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
  tutorNom: ['tutor', 'tutor/a', 'tutor legal', 'pare/mare', 'responsable'],
  telefon: ['telèfon', 'telefon', 'mòbil', 'mobil', 'telefono', 'phone'],
  email: ['correu', 'correu electrònic', 'email', 'e-mail', 'correu-e'],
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
      familia: ip.familia, curs: g(f, 'curs').replace(/\D/g, '') || ip.curs, itinerari: g(f, 'itinerari') || ip.itinerari, programa: prog,
      especialitat: g(f, 'especialitat'), especialitat2: g(f, 'especialitat2'), professor: g(f, 'professor'), grups: g(f, 'grups'),
      seu: g(f, 'seu') || 'Seu central', tutorNom: g(f, 'tutorNom'), telefon: g(f, 'telefon'), email: g(f, 'email'),
      categories: g(f, 'categories'), carpetaDrive: g(f, 'carpetaDrive'), observacions: g(f, 'observacions'), estat: 'actiu',
      creat: new Date().toISOString(),
    };
  }).filter(a => a.nom || a.llinatges);
}

const filtre = { q: '', familia: '', curs: '', especialitat: '', professor: '', estat: 'actiu' };

export async function vistaAlumnat(main) {
  const [esp, centre] = await Promise.all([dades('especialitats'), dades('centre')]);
  let llista = [];
  try { llista = await alumnes.tots(); }
  catch {
    main.innerHTML = '<div class="card empty">Aquest navegador no permet guardar dades locals (mode privat?). Obriu l\'aplicació en una finestra normal.</div>';
    return;
  }
  llista.sort((a, b) => (a.llinatges + a.nom).localeCompare(b.llinatges + b.nom, 'ca'));
  const profs = [...new Set(llista.map(a => a.professor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ca'));
  const especs = [...new Set([...esp.especialitats.filter(e => e.alumnes > 0).map(e => e.nom), ...llista.map(a => a.especialitat).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'ca'));

  main.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">Alumnat</span><h1>Base de dades d'alumnes</h1>
      <p>Organitzada segons l'estructura real del centre (ensenyament → curs → itinerari → especialitat). Importau-hi l'exportació del Gwido o d'un full de càlcul.</p></div>
      <div class="toolbar" style="margin:0">
        <button class="btn btn-ghost" data-importa>⤒ Importa CSV</button>
        <button class="btn" data-nou>＋ Alumne/a</button>
      </div>
    </div>
    <p class="note warn" style="margin-bottom:16px">🔒 Les dades de l'alumnat es guarden <strong>només en aquest navegador</strong>. No es pugen a GitHub ni a cap servidor. Feis còpies de seguretat periòdiques i guardau-les al Drive del centre.</p>
    ${llista.length ? `<div class="grid g4" style="margin-bottom:16px" data-stats></div>` : ''}
    <div class="toolbar">
      <input class="grow" type="search" placeholder="Cerca per nom, llinatges, tutor, correu…" value="${esc(filtre.q)}" data-q>
      <select data-f="familia" style="width:auto"><option value="">Tots els ensenyaments</option>${Object.entries(FAMILIES).map(([k, v]) => `<option value="${k}" ${filtre.familia === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select data-f="curs" style="width:auto"><option value="">Tots els cursos</option>${[1, 2, 3, 4, 5, 6].map(c => `<option ${filtre.curs == c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <select data-f="especialitat" style="width:auto"><option value="">Totes les especialitats</option>${especs.map(e => `<option ${filtre.especialitat === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select>
      ${profs.length ? `<select data-f="professor" style="width:auto"><option value="">Tot el professorat</option>${profs.map(p => `<option ${filtre.professor === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>` : ''}
      <select data-f="estat" style="width:auto"><option value="actiu" ${filtre.estat === 'actiu' ? 'selected' : ''}>Actius</option><option value="baixa" ${filtre.estat === 'baixa' ? 'selected' : ''}>Baixes</option><option value="" ${filtre.estat === '' ? 'selected' : ''}>Tots</option></select>
    </div>
    <div data-taula></div>
    <div class="toolbar" style="margin-top:16px">
      <button class="btn btn-ghost btn-sm" data-csv>⤓ Exporta CSV (filtrat)</button>
      <button class="btn btn-ghost btn-sm" data-backup>⤓ Còpia de seguretat (JSON)</button>
      <button class="btn btn-ghost btn-sm" data-restaura>⤒ Restaura còpia</button>
      ${drive.configurat() ? '<button class="btn btn-ghost btn-sm" data-drive-backup>▲ Desa còpia al Drive</button>' : ''}
      <button class="btn btn-danger btn-sm" data-buida style="margin-left:auto">Esborra-ho tot</button>
    </div>
    <input type="file" accept=".csv,.tsv,.txt" hidden data-file-csv>
    <input type="file" accept=".json" hidden data-file-json>`;

  const visibles = () => {
    const q = normalitza(filtre.q);
    return llista.filter(a => (!filtre.estat || (a.estat || 'actiu') === filtre.estat)
      && (!filtre.familia || a.familia === filtre.familia)
      && (!filtre.curs || String(a.curs) === String(filtre.curs))
      && (!filtre.especialitat || a.especialitat === filtre.especialitat || a.especialitat2 === filtre.especialitat)
      && (!filtre.professor || a.professor === filtre.professor)
      && (!q || normalitza([a.nom, a.llinatges, a.tutorNom, a.email, a.telefon, a.grups, a.observacions].join(' ')).includes(q)));
  };

  const pinta = () => {
    const v = visibles();
    const t = $('[data-taula]', main);
    if (!llista.length) {
      t.innerHTML = `<div class="card empty"><h3>Encara no hi ha alumnes</h3>
        <p>Exportau la llista d'alumnes del Gwido (Alumnat → Cercador → exporta a CSV/Excel i desau-la com a CSV) i importau-la aquí, o afegiu-los un a un.</p>
        <div class="drop" data-drop>Deixau anar aquí un fitxer CSV</div></div>`;
      activaDrop($('[data-drop]', t));
      return;
    }
    t.innerHTML = `<p class="muted">${v.length} de ${llista.length} alumnes</p>
      <div class="table-wrap"><table><thead><tr><th>Alumne/a</th><th>Ensenyament</th><th>Especialitat</th><th>Professor/a</th><th>Contacte</th><th></th></tr></thead><tbody>
      ${v.map(a => `<tr data-id="${a.id}" style="cursor:pointer">
        <td><strong>${esc(a.llinatges)}${a.llinatges ? ', ' : ''}${esc(a.nom)}</strong>${a.dataNaixement ? `<br><small>${dataCurta(a.dataNaixement)} · ${edat(a.dataNaixement)} anys</small>` : ''}</td>
        <td>${esc(FAMILIES[a.familia] || a.programa || '—')}${a.curs ? ` <span class="tag">${ordinal(a.curs)}</span>` : ''}${a.itinerari ? `<br><small>${esc(a.itinerari)}</small>` : ''}</td>
        <td>${esc(a.especialitat || '—')}${a.especialitat2 ? `<br><small>+ ${esc(a.especialitat2)}</small>` : ''}</td>
        <td>${esc(a.professor || '—')}</td>
        <td><small>${esc(a.tutorNom || '')}${a.telefon ? '<br>' + esc(a.telefon) : ''}</small></td>
        <td>${a.carpetaDrive ? `<a href="${esc(a.carpetaDrive)}" target="_blank" rel="noopener" title="Carpeta del Drive" onclick="event.stopPropagation()">▲</a>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>`;
    pintaStats(v);
  };

  const pintaStats = v => {
    const s = $('[data-stats]', main);
    if (!s) return;
    const per = k => v.reduce((m, a) => (m[a[k] || '—'] = (m[a[k] || '—'] || 0) + 1, m), {});
    const fam = per('familia');
    const top = Object.entries(per('especialitat')).filter(([k]) => k !== '—').sort((a, b) => b[1] - a[1]).slice(0, 3);
    s.innerHTML = `
      <div class="card kpi"><b>${v.length}</b><span>alumnes (filtre actual)</span></div>
      <div class="card kpi"><b>${(fam.ee || 0) + (fam.ep || 0) + (fam.pei || 0)}</b><span>en ensenyaments reglats (EE · EP · PEI)</span></div>
      <div class="card kpi"><b>${v.filter(a => a.categories && /nombrosa|monoparental/i.test(a.categories)).length}</b><span>amb família nombrosa o monoparental</span></div>
      <div class="card kpi"><span>Especialitats amb més alumnes</span><br>${top.map(([k, n]) => `<span class="tag accent">${esc(k)} · ${n}</span>`).join(' ') || '—'}</div>`;
  };

  const recarrega = () => vistaAlumnat(main);
  $('[data-q]', main).oninput = e => { filtre.q = e.target.value; pinta(); };
  $$('[data-f]', main).forEach(s => s.onchange = () => { filtre[s.dataset.f] = s.value; pinta(); });
  $('[data-nou]', main).onclick = () => fitxa(null, esp, centre, recarrega);
  main.onclick = e => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) fitxa(llista.find(a => a.id === tr.dataset.id), esp, centre, recarrega);
  };
  const fCsv = $('[data-file-csv]', main), fJson = $('[data-file-json]', main);
  const importaFitxer = async file => {
    try {
      const nous = importaFiles(llegeixCSV(await file.text()));
      if (!nous.length) throw new Error('El fitxer no té files d\'alumnes.');
      const ex = nous.slice(0, 3).map(a => `${a.llinatges}, ${a.nom} — ${FAMILIES[a.familia] || a.programa || '?'} ${a.curs || ''} ${a.especialitat || ''}`).join('\n');
      if (!confirm(`S'importaran ${nous.length} alumnes. Exemple:\n\n${ex}\n\nVols continuar?`)) return;
      await alumnes.desaMolts(nous);
      toast(`${nous.length} alumnes importats`);
      recarrega();
    } catch (err) { alert(err.message); }
  };
  const activaDrop = el => {
    if (!el) return;
    el.ondragover = e => { e.preventDefault(); el.classList.add('over'); };
    el.ondragleave = () => el.classList.remove('over');
    el.ondrop = e => { e.preventDefault(); el.classList.remove('over'); if (e.dataTransfer.files[0]) importaFitxer(e.dataTransfer.files[0]); };
  };
  $('[data-importa]', main).onclick = () => fCsv.click();
  fCsv.onchange = () => fCsv.files[0] && importaFitxer(fCsv.files[0]);
  $('[data-csv]', main).onclick = () => {
    const v = visibles();
    descarrega(`alumnat-${new Date().toISOString().slice(0, 10)}.csv`, escriuCSV([CAMPS.map(c => c[1]), ...v.map(a => CAMPS.map(([k]) => k === 'familia' ? FAMILIES[a[k]] || '' : a[k] ?? ''))]), 'text/csv');
  };
  const json = () => JSON.stringify({ tipus: 'alumnat-conservatori-manacor', data: new Date().toISOString(), alumnes: llista }, null, 1);
  $('[data-backup]', main).onclick = () => descarrega(`alumnat-copia-${new Date().toISOString().slice(0, 10)}.json`, json(), 'application/json');
  $('[data-restaura]', main).onclick = () => fJson.click();
  fJson.onchange = async () => {
    try {
      const d = JSON.parse(await fJson.files[0].text());
      if (d.tipus !== 'alumnat-conservatori-manacor' || !Array.isArray(d.alumnes)) throw new Error('No és una còpia d\'aquesta aplicació.');
      if (!confirm(`Restaurar ${d.alumnes.length} alumnes de la còpia del ${dataCurta(d.data.slice(0, 10))}? Els que tenen el mateix identificador se sobreescriuran.`)) return;
      await alumnes.desaMolts(d.alumnes);
      toast('Còpia restaurada');
      recarrega();
    } catch (err) { alert(err.message); }
  };
  const db = $('[data-drive-backup]', main);
  if (db) db.onclick = async () => {
    try {
      const f = await drive.pujaFitxer(`alumnat-copia-${new Date().toISOString().slice(0, 10)}.json`, json(), 'application/json', drive.carpeta('copies'));
      toast('Còpia desada al Drive');
      window.open(f.webViewLink, '_blank', 'noopener');
    } catch (err) { alert('Drive: ' + err.message); }
  };
  $('[data-buida]', main).onclick = async () => {
    if (prompt(`Això esborrarà les ${llista.length} fitxes d'aquest navegador i no es pot desfer. Escriviu ESBORRA per confirmar.`) !== 'ESBORRA') return;
    await alumnes.buida();
    toast('Base de dades buidada');
    recarrega();
  };
  pinta();
}

export const ordinal = n => n + ({ 1: 'r', 2: 'n', 3: 'r', 4: 't' }[n] || 'è');

function edat(iso) {
  const d = new Date(iso), a = new Date();
  if (isNaN(d)) return '?';
  return a.getFullYear() - d.getFullYear() - ((a.getMonth() < d.getMonth() || (a.getMonth() === d.getMonth() && a.getDate() < d.getDate())) ? 1 : 0);
}

function fitxa(a, esp, centre, recarrega) {
  const v = a || { id: nouId(), estat: 'actiu', seu: 'Seu central', creat: new Date().toISOString() };
  const especs = esp.especialitats.map(e => e.nom);
  const inp = (k, lab, type = 'text', extra = '') => `<label>${lab}<input type="${type}" name="${k}" value="${esc(v[k] || '')}" ${extra}></label>`;
  modal(`
    <h2>${a ? esc(`${v.nom} ${v.llinatges || ''}`) : 'Nou alumne/a'}</h2>
    <form class="form" data-f>
      ${inp('nom', 'Nom', 'text', 'required')}${inp('llinatges', 'Llinatges')}
      ${inp('dataNaixement', 'Data de naixement', 'date')}
      <label>Seu<select name="seu">${centre.edificis.map(e => `<option ${v.seu === e.nom ? 'selected' : ''}>${e.nom}</option>`).join('')}</select></label>
      <label>Ensenyament<select name="familia"><option value="">—</option>${Object.entries(FAMILIES).map(([k, n]) => `<option value="${k}" ${v.familia === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Curs<select name="curs"><option value="">—</option>${[1, 2, 3, 4, 5, 6].map(c => `<option ${String(v.curs) === String(c) ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label>Itinerari<select name="itinerari"><option value="">—</option>${['ORQUESTRAL', 'PIANO/GUITARRA', 'PIANO', 'GUITARRA'].map(i => `<option ${v.itinerari === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
      <label>Especialitat<input name="especialitat" list="esp-l" value="${esc(v.especialitat || '')}"></label>
      <label>2a especialitat<input name="especialitat2" list="esp-l" value="${esc(v.especialitat2 || '')}"></label>
      <datalist id="esp-l">${especs.map(e => `<option>${esc(e)}</option>`).join('')}</datalist>
      ${inp('professor', 'Professor/a d\'instrument')}
      ${inp('grups', 'Grups / agrupacions')}
      ${inp('tutorNom', 'Tutor/a legal')}${inp('telefon', 'Telèfon', 'tel')}${inp('email', 'Correu electrònic', 'email')}
      <label class="full">Categories<input name="categories" list="cat-l" value="${esc(v.categories || '')}" placeholder="p. ex. Família nombrosa, Alumnat PEI"></label>
      <datalist id="cat-l">${centre.categoriesAlumnat.map(c => `<option>${esc(c)}</option>`).join('')}</datalist>
      <label class="full">Carpeta del Drive (expedient)<input type="url" name="carpetaDrive" value="${esc(v.carpetaDrive || '')}" placeholder="https://drive.google.com/drive/folders/…"></label>
      <label class="full">Observacions<textarea name="observacions" rows="3">${esc(v.observacions || '')}</textarea></label>
      <label>Estat<select name="estat"><option value="actiu" ${v.estat !== 'baixa' ? 'selected' : ''}>Actiu</option><option value="baixa" ${v.estat === 'baixa' ? 'selected' : ''}>Baixa</option></select></label>
      <div class="actions full">
        <button class="btn">Desa</button>
        ${drive.configurat() ? '<button type="button" class="btn btn-ghost" data-crea-carpeta>▲ Crea carpeta al Drive</button>' : ''}
        ${a && v.email ? `<a class="btn btn-ghost" href="mailto:${esc(v.email)}">Correu</a>` : ''}
        ${a ? '<button type="button" class="btn btn-danger" data-esborra>Esborra</button>' : ''}
        <button type="button" class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button>
      </div>
    </form>`, dlg => {
    const form = $('[data-f]', dlg);
    form.onsubmit = async e => {
      e.preventDefault();
      await alumnes.desa({ ...v, ...Object.fromEntries(new FormData(form)), modificat: new Date().toISOString() });
      dlg.close();
      toast('Fitxa desada');
      recarrega();
    };
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = async () => {
      if (!confirm('Esborrar definitivament aquesta fitxa? (Per a una baixa, canviau l\'estat a «Baixa».)')) return;
      await alumnes.esborra(v.id);
      dlg.close();
      recarrega();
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
      } catch (err) { alert('Drive: ' + err.message); }
      finally { cc.disabled = false; }
    };
  });
}
