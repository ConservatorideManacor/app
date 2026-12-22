import { noHiEs, elSubstitueix, marcaProf, nomsSubstituts } from './professorat.js';
import { $, $$, esc, modal, toast, normalitza, urlBase, confirma, avisa, fitxa as enllacFitxa, descarrega, escriuCSV, dataCurta } from './util.js';
import { carregaModel } from './horaris.js';
import { perfil, fitxes, directoriProfessorat } from './servidor.js';

/* Directori (només amb servidor)
 * ---------------------------------------------------------------
 * - Equip directiu: fitxes amb dades personals del professorat, l'alumnat i les famílies
 *   (telèfons, correus, NIF, data de naixement…), copiades del Gwido amb el marcador
 *   «Copia dades personals». Només les poden llegir els admins (taula «fitxes»).
 * - Professorat, alumnat i famílies: només el nom i el correu del centre del professorat.
 */
const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
const tel = t => `<a href="tel:${esc(t.replace(/[^\d+]/g, ''))}">${esc(t)}</a>`;
const mail = c => `<a href="mailto:${esc(c)}">${esc(c)}</a>`;
const TIPUS = { professor: 'Professorat', alumne: 'Alumnat', tutor: 'Famílies' };

export async function vistaDirectori(main) {
  const P = await perfil();
  if (P?.rol === 'admin') return vistaAdmin(main);
  // Els correus del professorat ja són a Professorat
  if (P) { location.replace('#/professorat'); return; }
  const llista = await directoriProfessorat();
  main.innerHTML = `<div class="page-head"><div><h1>Directori</h1><p>Correus del centre del professorat.</p></div></div>
    <div class="card"><div class="toolbar" style="margin:0 0 10px"><input type="search" placeholder="Cerca un professor" data-cerca style="flex:1"></div>
    <div class="table-wrap"><table><thead><tr><th>Nom</th><th>Correu</th></tr></thead><tbody>
      ${llista.map(p => `<tr data-fila="${esc(normalitza(p.nom + ' ' + p.correu))}"><td>${esc(natural(p.nom))}</td><td>${mail(p.correu)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">Encara no hi ha cap correu.</td></tr>'}
    </tbody></table></div></div>`;
  $('[data-cerca]', main).oninput = e => { const q = normalitza(e.target.value); $$('[data-fila]', main).forEach(tr => { tr.hidden = q && !tr.dataset.fila.includes(q); }); };
}

async function vistaAdmin(main, tipus = 'professor') {
  const [totes, M] = await Promise.all([fitxes.totes(), carregaModel().catch(() => null)]);
  const aHorari = (t, id, nom, o) => enllacFitxa(t, teHorari(M, t, id) ? id : '', nom, o);
  // El professorat afegit a mà hi surt com els altres, i el que s'ha completat a l'app mana sobre el Gwido (js/professorat.js)
  for (const p of Object.values(M?.profs || {}).filter(p => p.app)) {
    let f = totes.find(x => x.clau === 'professor:' + p.id);
    if (!f) totes.push(f = { clau: 'professor:' + p.id, tipus: 'professor', nom: p.complet || p.nom, dades: { ...(p.app.dadesGwido || { correus: [p.correu].filter(Boolean) }) }, actualitzat: '' });
    const d = f.dades = { ...f.dades }, a = p.app;
    if (a.telefon != null) d.telefons = [a.telefon].filter(Boolean);
    if (a.correuPersonal != null) d.correus = [p.correu, a.correuPersonal].filter(Boolean);
  }
  const per = Object.fromEntries(totes.map(f => [f.clau, f]));
  // Exprofessors i titulars de baixa: només surten en cercar-los, al final
  const ex = f => f.tipus === 'professor' && noHiEs(M?.profs[f.clau.slice('professor:'.length)]);
  const de = t => totes.filter(f => f.tipus === t).sort((a, b) => ex(a) - ex(b) || a.nom.localeCompare(b.nom));
  const darrer = totes.reduce((m, f) => f.actualitzat > m ? f.actualitzat : m, '');
  const telefonsDe = f => f.tipus === 'alumne'
    ? [f.dades.mobil, ...(f.dades.tutors || []).flatMap(id => per['tutor:' + id]?.dades.telefons || [])].filter(Boolean)
    : f.dades.telefons || [];
  const correusDe = f => f.tipus === 'alumne'
    ? [f.dades.correu, ...(f.dades.tutors || []).flatMap(id => per['tutor:' + id]?.dades.correus || [])].filter(Boolean)
    : f.dades.correus || [];
  const pinta = () => {
    const ll = de(tipus);
    main.innerHTML = `<div class="page-head"><div><span class="eyebrow">Equip directiu</span><h1>Directori</h1>
        <p>Dades del Gwido. <strong>Només les veu l'equip directiu.</strong></p></div>
        <div class="hg-accions"><button class="btn btn-sm" data-actualitza>Actualitza del Gwido</button></div></div>
      ${darrer ? `<p class="muted" style="font-size:.85rem">Copiat el ${new Date(darrer).toLocaleString('ca', { dateStyle: 'long', timeStyle: 'short' })}.</p>` : '<p class="note warn">Encara no hi ha dades. Copiau-les del Gwido amb el botó «Actualitza del Gwido».</p>'}
      <div class="chips" style="margin:10px 0">${Object.entries(TIPUS).map(([k, t]) => `<button class="chip ${k === tipus ? 'actiu' : ''}" data-tipus="${k}">${t} <small>${de(k).filter(f => !ex(f)).length}</small></button>`).join('')}</div>
      <div class="card"><div class="toolbar" style="margin:0 0 10px"><input type="search" placeholder="Cerca per nom, telèfon, correu o NIF" data-cerca style="flex:1"></div>
      <div class="table-wrap"><table><thead><tr><th>Nom</th><th>Telèfons</th><th>Correus</th><th>${tipus === 'tutor' ? 'Tutor/a de' : 'NIF · naixement'}</th></tr></thead><tbody>
        ${ll.map(f => {
          const extra = tipus === 'tutor' ? (f.dades.alumnes || []).map(id => aHorari('alumne', id, per['alumne:' + id]?.nom || id)).join(', ') : esc([f.dades.nif, f.dades.naixement].filter(Boolean).join(' · '));
          return `<tr data-fila="${esc(normalitza([f.nom, ...telefonsDe(f), ...correusDe(f), f.dades.nif].join(' ')))}" data-clau="${esc(f.clau)}" class="clicable${ex(f) ? ' fila-ex' : ''}" ${ex(f) ? 'data-ex hidden' : ''}>
            <td><strong>${esc(f.nom)}</strong>${ex(f) ? ` <small class="pq-marca">${marcaProf(M.profs[f.clau.slice('professor:'.length)])}</small>` : ''}</td><td>${telefonsDe(f).map(tel).join('<br>')}</td><td>${correusDe(f).map(mail).join('<br>')}</td><td class="muted">${extra}</td></tr>`;
        }).join('') || '<tr><td colspan="4" class="muted">Cap fitxa.</td></tr>'}
      </tbody></table></div></div>`;
    $('[data-cerca]', main).oninput = e => { const q = normalitza(e.target.value).replace(/\s+/g, ' ').trim(); $$('[data-fila]', main).forEach(tr => { tr.hidden = q ? !tr.dataset.fila.includes(q) : tr.hasAttribute('data-ex'); }); };
    $$('[data-tipus]', main).forEach(b => b.onclick = () => { tipus = b.dataset.tipus; pinta(); });
    $$('[data-clau]', main).forEach(tr => tr.onclick = e => { if (!e.target.closest('a')) fitxa(per[tr.dataset.clau], per, aHorari, M); });
    $('[data-actualitza]', main).onclick = () => finestraActualitza(() => vistaAdmin(main, tipus));
  };
  pinta();
}

// L'alumne o el professor és als horaris? (la seva fitxa hi té l'horari, els grups i l'assistència)
const teHorari = (M, t, id) => !!(t === 'alumne' ? M?.alumnes[id] : t === 'professor' ? M?.profs[id] : null);
function fitxa(f, per, aHorari, M) {
  const d = f.dades;
  const fila = (t, v) => v && (!Array.isArray(v) || v.length) ? `<tr><th>${t}</th><td>${Array.isArray(v) ? v.join('<br>') : v}</td></tr>` : '';
  const adreca = [d.adreca, [d.cp, d.poblacio].filter(Boolean).join(' '), d.provincia].filter(Boolean).map(esc).join(', ');
  const tutors = (d.tutors || []).map(id => per['tutor:' + id]).filter(Boolean);
  const alumnes = (d.alumnes || []).map(id => per['alumne:' + id]).filter(Boolean);
  const p = f.tipus === 'professor' ? M?.profs[f.clau.slice('professor:'.length)] : null;
  modal(`<span class="eyebrow">${p?.ex ? `${marcaProf(p)} · baixa el ${dataCurta(p.baixa)}` : p?.fora ? `De baixa · ${elSubstitueix(M, p)} ${esc(nomsSubstituts(M, p.id))}` : esc(TIPUS[f.tipus])}</span><h2>${esc(f.nom)}</h2>
    <div class="table-wrap"><table class="fitxa"><tbody>
      ${fila('Telèfons', (d.telefons || []).map(tel))}${fila('Mòbil', d.mobil && tel(d.mobil))}
      ${fila('Correus', (d.correus || []).map(mail))}${fila('Correu', d.correu && mail(d.correu))}
      ${fila('NIF', esc(d.nif || ''))}${fila('Naixement', esc(d.naixement || ''))}${fila('Adreça', adreca)}
      ${fila('Alta', esc(d.alta || ''))}${fila('Núm. d\'expedient', f.tipus === 'alumne' ? esc(f.clau.split(':')[1]) : '')}
    </tbody></table></div>
    ${tutors.length ? `<h3>Tutors</h3>${tutors.map(t => `<p><strong>${esc(t.nom)}</strong><br>${[...(t.dades.telefons || []).map(tel), ...(t.dades.correus || []).map(mail)].join(' · ')}</p>`).join('')}` : ''}
    ${alumnes.length ? `<h3>Tutor/a de</h3><p>${alumnes.map(a => aHorari('alumne', a.clau.split(':')[1], a.nom, { tanca: true })).join('<br>')}</p>` : ''}
    <div class="actions">${teHorari(M, f.tipus, f.clau.split(':')[1]) ? `<a class="btn btn-ghost" href="#/horaris/${f.tipus}/${encodeURIComponent(f.clau.split(':')[1])}" data-close>Horari, grups i assistència</a>` : ''}<button class="btn" data-close>Tanca</button></div>`);
}

/* ---------- Tutors (menú, equip directiu) ----------
 * Com l'apartat Tutors del Gwido: tots els tutors legals (pares, mares…) amb NIF, telèfons, correus
 * i els alumnes dels quals són tutors. Dades de la taula «fitxes» (Telèfons i dades → Actualitza del Gwido). */
const edatDmy = dmy => {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(dmy || '') || /(\d{4})-(\d{2})-(\d{2})/.exec(dmy || '');
  if (!m) return null;
  const [a, me, d] = m[1].length === 4 ? [+m[1], +m[2], +m[3]] : [+m[3], +m[2], +m[1]];
  const avui = new Date();
  return avui.getFullYear() - a - (avui < new Date(avui.getFullYear(), me - 1, d) ? 1 : 0);
};
const filtreTutors = { f: '', q: '' };
export async function vistaTutors(main) {
  const [totes, M] = await Promise.all([fitxes.totes(), carregaModel().catch(() => null)]);
  const aHorari = (t, id, nom, o) => enllacFitxa(t, teHorari(M, t, id) ? id : '', nom, o);
  const per = Object.fromEntries(totes.map(f => [f.clau, f]));
  const tutors = totes.filter(f => f.tipus === 'tutor').sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const alumnes = totes.filter(f => f.tipus === 'alumne');
  // Alumnes menors sense cap tutor a la fitxa
  const orfes = alumnes.filter(a => !(a.dades.tutors || []).some(id => per['tutor:' + id]) && !(edatDmy(a.dades.naixement) >= 18)).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const sense = { tel: tutors.filter(t => !(t.dades.telefons || []).length), mail: tutors.filter(t => !(t.dades.correus || []).length) };
  const FILTRES = { '': ['Tots', tutors], tel: ['Sense telèfon', sense.tel], mail: ['Sense correu', sense.mail] };
  const pinta = () => {
    const ll = FILTRES[filtreTutors.f][1];
    main.innerHTML = `<div class="page-head"><div><span class="eyebrow">Equip directiu</span><h1>Tutors</h1>
        <p>Pares, mares i tutors legals de l'alumnat, amb el contacte i els fills que tenen al centre. Dades del Gwido: <strong>només les veu l'equip directiu.</strong></p></div>
        <div class="hg-accions"><button class="btn btn-sm btn-ghost" data-csv>Descarrega (CSV)</button></div></div>
      ${tutors.length ? '' : '<p class="note warn">Encara no hi ha dades dels tutors. Copiau-les del Gwido a <a href="#/directori">Telèfons i dades</a> → «Actualitza del Gwido».</p>'}
      <div class="grid g3 kpis-tauler" style="margin-bottom:14px">
        <div class="card kpi-t"><b>${tutors.length}</b><span>tutors</span></div>
        <div class="card kpi-t"><b>${alumnes.length}</b><span>alumnes amb fitxa</span></div>
        <div class="card kpi-t"><b>${orfes.length}</b><span>menors sense cap tutor</span></div></div>
      <div class="card"><div class="chips" style="margin-bottom:10px">${Object.entries(FILTRES).map(([k, [n, l]]) => `<button class="chip" aria-pressed="${k === filtreTutors.f}" data-f="${k}">${n} <small>${l.length}</small></button>`).join('')}</div>
      <div class="toolbar" style="margin:0 0 10px"><input type="search" placeholder="Cerca per nom, NIF, telèfon, correu o alumne" data-cerca style="flex:1" value="${esc(filtreTutors.q)}"></div>
      <div class="table-wrap"><table><thead><tr><th>Tutor/a</th><th>NIF</th><th>Telèfons</th><th>Correus</th><th>Tutor/a de</th></tr></thead><tbody>
        ${ll.map(f => {
          const fills = (f.dades.alumnes || []).map(id => [id, per['alumne:' + id]?.nom || id]);
          return `<tr data-fila="${esc(normalitza([f.nom, f.dades.nif, ...(f.dades.telefons || []), ...(f.dades.correus || []), ...fills.map(x => x[1])].join(' ')))}" data-clau="${esc(f.clau)}" class="clicable">
            <td><strong>${esc(f.nom)}</strong></td><td><small>${esc(f.dades.nif || '')}</small></td>
            <td>${(f.dades.telefons || []).map(tel).join('<br>') || '<span class="muted">—</span>'}</td><td>${(f.dades.correus || []).map(mail).join('<br>') || '<span class="muted">—</span>'}</td>
            <td>${fills.map(([id, n]) => aHorari('alumne', id, n)).join('<br>') || '<span class="muted">—</span>'}</td></tr>`;
        }).join('') || '<tr><td colspan="5" class="muted">Cap tutor.</td></tr>'}
      </tbody></table></div></div>
      ${orfes.length ? `<details class="card" style="margin-top:16px"><summary>Menors sense cap tutor a la fitxa <small class="muted">${orfes.length}</small></summary>
        <p class="muted">Alumnes sense data de naixement o menors de 18 anys que no tenen cap tutor vinculat al Gwido.</p>
        <div class="chips">${orfes.map(a => `<button class="chip" data-clau="${esc(a.clau)}">${esc(a.nom)}</button>`).join('')}</div></details>` : ''}`;
    const filtra = () => { const q = normalitza(filtreTutors.q).replace(/\s+/g, ' '); $$('[data-fila]', main).forEach(tr => { tr.hidden = q && !tr.dataset.fila.includes(q); }); };
    $('[data-cerca]', main).oninput = e => { filtreTutors.q = e.target.value; filtra(); };
    filtra();
    $$('[data-f]', main).forEach(b => b.onclick = () => { filtreTutors.f = b.dataset.f; pinta(); });
    $$('[data-clau]', main).forEach(tr => tr.onclick = e => { if (!e.target.closest('a')) fitxa(per[tr.dataset.clau], per, aHorari, M); });
    $('[data-csv]', main).onclick = () => descarrega(`tutors-${new Date().toISOString().slice(0, 10)}.csv`, escriuCSV([
      ['Tutor/a', 'NIF', 'Telèfons', 'Correus', 'Tutor/a de'],
      ...ll.map(f => [f.nom, f.dades.nif || '', (f.dades.telefons || []).join(' / '), (f.dades.correus || []).join(' / '), (f.dades.alumnes || []).map(id => per['alumne:' + id]?.nom || id).join(' / ')]),
    ]), 'text/csv');
  };
  pinta();
}

const GWIDO = 'https://conservatoridemanacor.gwido.cat';
async function importa(d, progres) {
  if (d?.font !== 'Gwido-dades') throw new Error('Aquestes no són les dades personals del Gwido.');
  const nom = x => [x.nom, x.cognom1, x.cognom2].filter(Boolean).join(' ');
  await fitxes.substitueix([
    ...d.professors.map(x => ({ clau: 'professor:' + x.id, tipus: 'professor', nom: nom(x), dades: x })),
    ...d.alumnes.map(x => ({ clau: 'alumne:' + x.id, tipus: 'alumne', nom: nom(x), dades: x })),
    ...d.tutors.map(x => ({ clau: 'tutor:' + x.id, tipus: 'tutor', nom: natural(x.nom), dades: x })),
  ], progres);
  return `${d.professors.length} professors, ${d.alumnes.length} alumnes i ${d.tutors.length} tutors`;
}

function finestraActualitza(enFet) {
  modal(`<h2>Actualitza les dades personals del Gwido</h2>
    <ol class="passos">
      <li>Arrossegau aquest botó a la barra de preferits (només cal fer-ho una vegada):
        <a class="btn btn-sm marcador" href="${codiMarcadorDades()}" onclick="event.preventDefault();alert('Arrossegau-lo a la barra de preferits; no el cliqueu aquí.')">👤 Copia dades personals Gwido</a></li>
      <li><button type="button" class="btn btn-sm" data-obre>Obre el Gwido</button> i, amb la sessió iniciada, clicau-hi el marcador. Deixau aquesta pestanya oberta: en un parell de minuts les dades arribaran aquí directament, sense cap fitxer. Les que hi havia es substitueixen per les noves.</li>
    </ol>
    <p class="note" data-estat hidden></p>
    <p class="muted" style="font-size:.85rem">Si clicau el marcador en un Gwido que no heu obert des d'aquí, baixarà el fitxer <code>gwido-dades-personals.json</code>: triau-lo aquí i esborrau-lo de l'ordinador després.</p>
    <label class="drop" data-drop><input type="file" accept=".json,application/json" data-fitxer hidden><span>Triau o deixau anar <code>gwido-dades-personals.json</code></span></label>
    <p class="muted" style="font-size:.85rem">No es copien ni els comptes bancaris, ni la targeta sanitària, ni el número de la Seguretat Social. Després d'importar-lo, esborrau el fitxer de l'ordinador.</p>
    <div class="actions"><button class="btn btn-ghost" data-close>Cancel·la</button></div>`, dlg => {
    const zona = $('[data-drop]', dlg), inp = $('[data-fitxer]', dlg), estat = $('[data-estat]', dlg);
    const rep = async e => {
      if (e.origin !== GWIDO || e.data?.font !== 'Gwido-dades') return;
      removeEventListener('message', rep);
      e.source?.postMessage({ tipus: 'cm-rebut' }, GWIDO);
      estat.hidden = false;
      try {
        const resum = await importa(e.data, (n, t) => { estat.textContent = `Desant ${n} de ${t}…`; });
        e.source?.postMessage({ tipus: 'cm-fet', resum }, GWIDO);
        dlg.close(); toast('Desat: ' + resum); enFet();
      } catch (err) { estat.textContent = 'No s\'han pogut desar: ' + err.message; }
    };
    addEventListener('message', rep);
    dlg.addEventListener('close', () => removeEventListener('message', rep), { once: true });
    $('[data-obre]', dlg).onclick = () => {
      window.open(GWIDO + '/gestio/professors', 'gwido');
      estat.hidden = false; estat.textContent = 'Esperant les dades del Gwido… (clicau el marcador a la pestanya del Gwido)';
    };
    const llegeix = async fitxer => {
      try {
        zona.innerHTML = '<span>Pujant…</span>';
        toast(await importa(JSON.parse(await fitxer.text()), (n, t) => { zona.innerHTML = `<span>Pujant ${n} de ${t}…</span>`; }));
        dlg.close();
        enFet();
      } catch (e) { avisa(e.message); zona.innerHTML = '<span>Triau o deixau anar <code>gwido-dades-personals.json</code></span>'; zona.append(inp); }
    };
    inp.onchange = () => inp.files[0] && llegeix(inp.files[0]);
    zona.ondragover = e => { e.preventDefault(); zona.classList.add('over'); };
    zona.ondragleave = () => zona.classList.remove('over');
    zona.ondrop = e => { e.preventDefault(); zona.classList.remove('over'); if (e.dataTransfer.files[0]) llegeix(e.dataTransfer.files[0]); };
  });
}

// ---------- Marcador (bookmarklet) que copia les dades personals del Gwido ----------
// S'executa dins el Gwido amb la sessió de qui el clica; només hi llegeix. Si el Gwido s'ha obert des
// de l'aplicació (Directori → Actualitza del Gwido), li envia les dades; si no, baixa un fitxer.
// (Sense comentaris de línia a dins: el codi es posa en una sola línia.)
export function copiaDadesDelGwido() {
  (async () => {
    if (!/gwido\.cat$/.test(location.hostname)) { alert('Obriu aquest marcador amb el Gwido obert i la sessió iniciada.'); return; }
    const t0 = document.title;
    const ORIGEN = new URL('__APP__').origin;
    let rebut = false;
    addEventListener('message', e => {
      if (e.origin !== ORIGEN) return;
      if (e.data?.tipus === 'cm-rebut') rebut = true;
      if (e.data?.tipus === 'cm-fet') { document.title = t0; alert('Dades desades a l\'aplicació: ' + e.data.resum + '. Ja podeu tancar aquesta pestanya.'); }
    });
    const doc = async u => new DOMParser().parseFromString(await (await fetch(u)).text(), 'text/html');
    const net = s => String(s || '').trim().replace(/\s+/g, ' ');
    const v = (d, n) => net(d.querySelector(`[name="${n}"]`)?.value);
    const parts = c => (c ? c.innerHTML.replace(/<br\s*\/?>/gi, ',') : '').replace(/<[^>]+>/g, ' ').split(/[,;\n]/).map(x => net(new DOMParser().parseFromString(x, 'text/html').body.textContent)).filter(Boolean);
    const pool = async (llista, fn, etiqueta, n = 6) => { const q = [...llista]; let fet = 0; await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const x = q.shift(); try { await fn(x); } catch (e) { console.warn(e); } document.title = `${etiqueta} ${++fet}/${llista.length}`; } })); };

    let d = await doc('/gestio/professors?pp=500');
    const pIds = [...d.querySelectorAll('table tbody tr')].map(r => net(r.cells[0]?.textContent)).filter(Boolean);
    if (!pIds.length) { alert('No he trobat el professorat. Comprovau que teniu la sessió iniciada.'); return; }
    const professors = [];
    await pool(pIds, async id => {
      const e = await doc(`/gestio/professors/${encodeURIComponent(id)}/edit`);
      const p = n => v(e, `professor[${n}]`);
      const h = n => p(n) ? Number(p(n).replace(',', '.')) : null;
      const files = cap => [...([...e.querySelectorAll('table')].find(t => net(t.rows[0]?.cells[0]?.textContent) === cap)?.rows || [])].slice(1).map(r => [...r.cells].map(c => net(c.textContent))).filter(c => c[0]);
      professors.push({ id, nom: p('nom'), cognom1: p('cognom1'), cognom2: p('cognom2'), nif: p('dni'), naixement: v(e, 'picker_for_professor[data_naixement]'),
        adreca: p('adreca'), cp: p('codi_postal'), poblacio: p('poblacio'), provincia: p('provincia'),
        telefons: [p('telefon1'), p('telefon2')].filter(Boolean), correus: [p('correu_e'), p('correu_e2')].filter(Boolean), alta: v(e, 'picker_for_professor[data_alta]'), baixa: v(e, 'picker_for_professor[data_baixa]'),
        hores: { C: h('n_hores_contracte'), CL: h('n_hores_lectives_contracte'), CNL: h('n_hores_no_lectives_contracte'), SHP: h('n_hores_preparacio'), SHA: h('n_hores_sense_horari'), SHD: h('n_hores_sense_horari_descarrega') },
        equips: files('Equip').map(c => ({ nom: c[0], carrec: c[1] || '' })), especialitats: files('Especialitat').map(c => ({ nom: c[0], titulacio: c[1] || '' })), categories: files('Categoria').map(c => c[0]) });
    }, 'Professorat');

    d = await doc('/gestio/tutors?pp=5000');
    const tutors = [...d.querySelectorAll('table tbody tr')].filter(r => r.cells.length > 4).map(r => ({
      id: r.cells[0].querySelector('a')?.getAttribute('href').match(/tutors\/(\d+)/)?.[1], nom: net(r.cells[0].textContent), nif: net(r.cells[1].textContent),
      telefons: parts(r.cells[2]), correus: parts(r.cells[3]),
      alumnes: [...r.cells[4].querySelectorAll('a[href*="/gestio/alumnes/"]')].map(a => a.getAttribute('href').match(/alumnes\/(\d+)/)?.[1]).filter(Boolean) })).filter(t => t.id);

    d = await doc('/gestio/alumnes?ob=nom_i_cognoms&ot=asc&p=1&pp=5000&stk0n=is&stk0v=&stk1n=inclou_exalumnes&stk1v=0&stk2n=inclou_tots_els_centres&stk2v=&stkli=3');
    const aIds = [...new Set([...d.querySelectorAll('a[href*="/gestio/alumnes/"]')].map(a => a.getAttribute('href').match(/alumnes\/(\d+)\/edit/)?.[1]).filter(Boolean))];
    const alumnes = [];
    await pool(aIds, async id => {
      const e = await doc(`/gestio/alumnes/${id}/edit`);
      const a = n => v(e, `alumne[${n}]`);
      alumnes.push({ id, nom: a('nom'), cognom1: a('cognom1'), cognom2: a('cognom2'), nif: a('dni'), naixement: v(e, 'picker_for_alumne[data_naixement]'),
        mobil: a('telefon'), correu: a('correu_e'), alta: a('data_alta'), profTutor: v(e, 'alumne[tutoria_attributes][professor_id]'),
        tutors: [...new Set([...e.querySelectorAll('a[href*="/gestio/tutors/"]')].map(x => x.getAttribute('href').match(/tutors\/(\d+)\/edit/)?.[1]).filter(Boolean))] });
    }, 'Alumnat');

    const dades = { font: 'Gwido-dades', copiat: new Date().toISOString(), professors, alumnes, tutors };
    if (window.opener && !window.opener.closed) {
      document.title = 'Enviant a l\'aplicació…';
      window.opener.postMessage(dades, ORIGEN);
      await new Promise(r => setTimeout(r, 15000));
      if (rebut) return;
    }
    const b = new Blob([JSON.stringify(dades)], { type: 'application/json' });
    const enllac = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: 'gwido-dades-personals.json' });
    document.body.append(enllac); enllac.click();
    document.title = t0;
    alert(`Copiades les dades de ${professors.length} professors, ${alumnes.length} alumnes i ${tutors.length} tutors. Importau el fitxer a l'aplicació (Directori → Actualitza del Gwido) i després esborrau-lo.`);
  })();
}
export const codiMarcadorDades = () => 'javascript:' + encodeURIComponent(`(${copiaDadesDelGwido.toString()})()`.replace(/\n\s*/g, ' ').replace('__APP__', urlBase()));
