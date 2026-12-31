import { esc, isoDia, dataLocal, dataCurta, confirma, toast, avisa, nomGrup } from './util.js';
import { carregaModel, conflictes, DIES, hhmm, senseHorarisServidor, finestraCopia, oblidaUnCanvi } from './horaris.js';
import { canvisPerduts, grupsRepetits } from './canvisgrup.js';
import { carrega as carregaAssistencia, MARQUES } from './assistencia.js';
import { ambServidor, perfil, fitxes } from './servidor.js';

/* Errors de dades (equip directiu)
 * ---------------------------------------------------------------
 * Com l'«Entropia» del Gwido: busca dades incoherents als horaris, a les fitxes de l'alumnat
 * i a les llistes d'assistència, i les posa juntes amb un enllaç per arreglar cada cosa.
 * No canvia res: només llegeix.
 */

const enllac = (href, text) => `<a href="${href}">${text}</a>`;
const aGrup = g => enllac(`#/horaris/grup/${encodeURIComponent(g.id)}`, esc(g.mostra || g.nom)) + (g.programa ? ` <small class="muted">${esc(g.programa)}</small>` : '');
const aAlumne = (id, nom) => enllac(`#/horaris/alumne/${encodeURIComponent(id)}`, esc(nom || id));
const aProf = (M, id) => M.profs[id] ? enllac(`#/horaris/professor/${encodeURIComponent(id)}`, esc(M.profs[id].complet || M.profs[id].nom)) : esc(id);
const quan = s => `${DIES[s.dia]} ${hhmm(s.ini)}–${hhmm(s.fi)}`;
const nomSessio = s => s.tipus === 'nl' ? esc(s.titol) : s.grup ? aGrup(s.grup) : '';
const plural = (n, u, p) => `${n} ${n === 1 ? u : p}`;

// «dd/mm/aaaa» → anys complits avui
function edat(dmy) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(dmy || '');
  if (!m) return null;
  const avui = new Date(), n = new Date(+m[3], +m[2] - 1, +m[1]);
  return avui.getFullYear() - n.getFullYear() - (avui < new Date(avui.getFullYear(), n.getMonth(), n.getDate()) ? 1 : 0);
}

// ---------- Comprovacions ----------
// Cada una torna { clau, apartat, titol, explica, files: [html], noDisponible?: motiu, suposicio?: text }

function delsGrups(M) {
  const grups = Object.values(M.grups);
  const n = g => (g.membres || []).length;
  const per = (a, b) => (a.programa || '').localeCompare(b.programa || '', 'ca') || (a.mostra || '').localeCompare(b.mostra || '', 'ca', { numeric: true });
  const confs = conflictes(M);
  const TIPUS_CONF = { espai: 'Aula', professor: 'Professor/a', alumne: 'Alumne/a' };
  return [
    { clau: 'plens', apartat: 'Grups', titol: 'Grups amb més alumnes que places',
      explica: 'Hi ha més alumnes matriculats que places té el grup. Cal ampliar les places o moure algun alumne.',
      files: grups.filter(g => g.places && n(g) > g.places).sort(per).map(g => `${aGrup(g)} · <b>${n(g)}</b> alumnes per a ${g.places} places`) },
    { clau: 'buits', apartat: 'Grups', titol: 'Grups sense alumnes',
      explica: 'Grups que no tenen cap alumne. Potser s\'han de tancar o falta matricular-hi l\'alumnat.',
      files: grups.filter(g => !n(g)).sort(per).map(g => `${aGrup(g)}${g.sessions.length ? ` · ${plural(g.sessions.length, 'classe', 'classes')} a l'horari` : ''}`) },
    { clau: 'sense-prof', apartat: 'Grups', titol: 'Grups sense professor/a',
      explica: 'Ni el grup té titular ni cap classe seva té professor o equip assignat.',
      files: grups.filter(g => !String(g.titular || '').trim() && !g.sessions.some(s => s.profId || s.equipId)).sort(per).map(aGrup) },
    { clau: 'classe-sense-prof', apartat: 'Grups', titol: 'Classes sense professor/a',
      explica: 'El grup té titular, però alguna classe de l\'horari no té professor ni equip.',
      files: grups.filter(g => String(g.titular || '').trim() && g.sessions.some(s => !s.profId && !s.equipId)).sort(per)
        .map(g => `${aGrup(g)} · ${g.sessions.filter(s => !s.profId && !s.equipId).map(quan).join(', ')}`) },
    { clau: 'sense-horari', apartat: 'Grups', titol: 'Grups amb alumnes però sense horari',
      explica: 'Tenen alumnat matriculat però cap classe a l\'horari.',
      files: grups.filter(g => n(g) && !g.sessions.length).sort(per).map(g => `${aGrup(g)} · ${plural(n(g), 'alumne', 'alumnes')}`) },
    { clau: 'sense-aula', apartat: 'Grups', titol: 'Classes sense aula',
      explica: 'Alguna classe del grup no té aula assignada.',
      files: grups.filter(g => g.sessions.some(s => !s.espaiId)).sort(per)
        .map(g => `${aGrup(g)} · ${g.sessions.filter(s => !s.espaiId).map(quan).join(', ')}`) },
    { clau: 'repetits', apartat: 'Grups', titol: 'Grups creats a l\'app que també són al Gwido',
      explica: 'S\'assemblen pel títol o per l\'horari. Si són el mateix, obriu el de l\'app, clicau «Edita» i esborrau-lo o posau-li data final.',
      files: grupsRepetits(M.d).filter(([a, b]) => M.grups[a] && M.grups[b]).map(([a, b]) => `${aGrup(M.grups[a])} · a l'app, i ${aGrup(M.grups[b])} · al Gwido`) },
    { clau: 'solapaments', apartat: 'Horaris', titol: 'Solapaments d\'aula, professor o alumne',
      explica: 'Dues classes a la mateixa hora amb la mateixa aula, el mateix professor o el mateix alumne. No compten les classes conjuntes. Mentre dura una substitució, les classes del titular compten com a classes del substitut.',
      files: confs.map(c => `<span class="tag">${TIPUS_CONF[c.tipus]}</span> <b>${c.tipus === 'professor' ? aProf(M, c.clau) : c.tipus === 'alumne' ? aAlumne(c.clau, c.nom) : esc(c.nom)}</b> · ${quan(c.a)}: ${nomSessio(c.a)} i ${nomSessio(c.b)}`) },
    { clau: 'canvis-perduts', apartat: 'Horaris', titol: 'Canvis fets a l\'app que ja no són al Gwido',
      explica: 'Es va editar un grup o una sessió que, a la darrera còpia del Gwido, ja no hi és o té un altre número. El canvi es guarda per si torna; si ja no fa falta, es pot oblidar.',
      files: canvisPerduts(M.d).map(c => `${c.grup ? aGrup(M.grups[c.grup]) : `<b>${esc(c.tipus === 'grup' ? nomGrup(c.nom).nom : c.nom)}</b>`}${c.quan ? ` · ${esc(c.quan)}` : ''} · <button type="button" class="link" data-oblida="${esc(c.clau)}" data-oblida-ses="${esc(c.sessio || '')}">Oblida el canvi</button>`) },
    { clau: 'diumenge', apartat: 'Horaris', titol: 'Classes en diumenge',
      explica: 'Classes de l\'horari que cauen en diumenge.',
      files: M.sessions.filter(s => s.tipus === 'l' && s.dia === 6).map(s => `${nomSessio(s)} · ${quan(s)}`) },
  ];
}

function delAlumnat(M, F) {
  const apartat = 'Alumnat';
  const noDisp = motiu => ['sense-tutor', 'tutor-no-fa-classe', 'menors-sense-familia', 'grups-sense-fitxa', 'fitxa-sense-grups']
    .map(clau => ({ clau, apartat, titol: TITOLS_ALUMNAT[clau], explica: '', files: [], noDisponible: motiu }));
  if (!F) return noDisp(ambServidor ? 'Cal entrar com a equip directiu.' : 'Només amb servidor: les fitxes de l\'alumnat es copien a «Telèfons i dades».');
  const fitxa = Object.fromEntries(F.filter(f => f.tipus === 'alumne').map(f => [f.clau.slice('alumne:'.length), f]));
  const nF = Object.keys(fitxa).length;
  if (!nF) return noDisp('Encara no hi ha fitxes de l\'alumnat. Copiau-les del Gwido a «Telèfons i dades».');
  const ids = Object.keys(M.alumnes);
  const amb = ids.filter(id => fitxa[id]);
  // Els horaris i les fitxes són dues còpies diferents del Gwido: si gairebé cap alumne no coincideix, els números no són els mateixos
  if (amb.length < ids.length / 2) return noDisp(`Els números d'alumne dels horaris i de les fitxes no coincideixen (només ${amb.length} de ${ids.length}). Tornau a copiar les dues coses del Gwido.`);

  const nom = id => M.alumnes[id]?.nom || fitxa[id]?.nom || id;
  const perNom = (a, b) => nom(a).localeCompare(nom(b), 'ca');
  // Professorat que fa classe a cada alumne (als seus grups)
  const profsDe = id => new Set(M.alumnes[id].grups.flatMap(g => [M.grups[g]?.titularId, ...(M.grups[g]?.sessions || []).map(s => s.profId)]).filter(Boolean));
  const tutorDe = id => fitxa[id]?.dades.profTutor || '';
  // El professor tutor ve de les fitxes: si els seus números no són els dels horaris, no es pot comparar
  const tutors = amb.map(tutorDe).filter(Boolean);
  const tutorsConeguts = tutors.filter(t => M.profs[t]).length;
  const potComparar = tutors.length && tutorsConeguts >= tutors.length / 2;

  return [
    { clau: 'sense-tutor', apartat, titol: TITOLS_ALUMNAT['sense-tutor'],
      explica: 'Alumnes matriculats a algun grup que no tenen professor tutor a la seva fitxa del Gwido.',
      files: amb.filter(id => !tutorDe(id)).sort(perNom).map(id => aAlumne(id, nom(id))) },
    potComparar
      ? { clau: 'tutor-no-fa-classe', apartat, titol: TITOLS_ALUMNAT['tutor-no-fa-classe'],
        explica: 'El professor tutor de la fitxa no fa classe a cap grup de l\'alumne.',
        suposicio: 'Les classes fetes per un equip docent no compten: si el tutor hi és només com a membre de l\'equip, pot sortir aquí sense ser un error.',
        files: amb.filter(id => tutorDe(id) && !profsDe(id).has(M.quiFa(tutorDe(id)))).sort(perNom).map(id => `${aAlumne(id, nom(id))} · tutor: ${aProf(M, M.quiFa(tutorDe(id)))}`) }
      : { clau: 'tutor-no-fa-classe', apartat, titol: TITOLS_ALUMNAT['tutor-no-fa-classe'], explica: '', files: [],
        noDisponible: tutors.length ? 'Els números de professor de les fitxes no són els dels horaris.' : 'Cap fitxa no té professor tutor.' },
    { clau: 'menors-sense-familia', apartat, titol: TITOLS_ALUMNAT['menors-sense-familia'],
      explica: 'Alumnes de menys de 18 anys, segons la data de naixement, sense cap tutor legal a la fitxa.',
      files: Object.keys(fitxa).filter(id => { const e = edat(fitxa[id].dades.naixement); return e != null && e < 18 && !(fitxa[id].dades.tutors || []).length; })
        .sort(perNom).map(id => `${M.alumnes[id] ? aAlumne(id, nom(id)) : esc(nom(id))} · ${edat(fitxa[id].dades.naixement)} anys`) },
    { clau: 'grups-sense-fitxa', apartat, titol: TITOLS_ALUMNAT['grups-sense-fitxa'],
      explica: 'Surten a algun grup de l\'horari però no a la llista d\'alumnat actual del Gwido: potser són de baixa i encara són als grups.',
      suposicio: 'Pot ser també que la còpia de les fitxes sigui més antiga que la dels horaris.',
      files: ids.filter(id => !fitxa[id]).sort(perNom).map(id => `${aAlumne(id, nom(id))} · ${M.alumnes[id].grups.map(g => M.grups[g] ? aGrup(M.grups[g]) : '').join(', ')}`) },
    { clau: 'fitxa-sense-grups', apartat, titol: TITOLS_ALUMNAT['fitxa-sense-grups'],
      explica: 'Alumnes d\'alta al Gwido que no són a cap grup de l\'horari.',
      files: Object.keys(fitxa).filter(id => !M.alumnes[id]).sort(perNom).map(id => esc(nom(id)) + (fitxa[id].dades.alta ? ` <small class="muted">· alta ${esc(fitxa[id].dades.alta)}</small>` : '')) },
  ];
}
const TITOLS_ALUMNAT = {
  'sense-tutor': 'Alumnes sense professor tutor',
  'tutor-no-fa-classe': 'Alumnes amb un tutor que no els fa classe',
  'menors-sense-familia': 'Menors sense tutor legal',
  'grups-sense-fitxa': 'Alumnes a grups però no a l\'alumnat actual',
  'fitxa-sense-grups': 'Alumnes sense cap grup',
};

function deLAssistencia(M, A) {
  const apartat = 'Assistència';
  const llista = c => `#/llista/${encodeURIComponent(c.sessions[0])}/${c.data}`;
  const nomGrupC = c => M.grups[c.grups[0]] ? enllac(`#/horaris/grup/${encodeURIComponent(c.grups[0])}`, esc(M.grups[c.grups[0]].mostra || M.grups[c.grups[0]].nom)) : '';
  const ord = (a, b) => b.c.data.localeCompare(a.c.data) || (b.c.ini || 0) - (a.c.ini || 0);
  const senseMotiu = [];
  for (const c of A.controls) for (const [a, v] of Object.entries(c.alumnes || {}))
    if (MARQUES[v.t]?.classe === 'j' && !v.motiu) senseMotiu.push({ c, a, v });
  const avui = isoDia(new Date());
  const motiuDia = c => M.noLectius.get(c.data) || (dataLocal(c.data).getDay() === 0 ? 'diumenge'
    : c.data < M.curs.inici || c.data > M.curs.fi ? 'fora del curs' : c.data > avui ? 'data futura' : '');
  return [
    { clau: 'just-sense-motiu', apartat, titol: 'Absències justificades sense motiu',
      explica: 'Faltes, retards o sortides marcats com a justificats però sense dir el motiu.',
      files: senseMotiu.sort(ord).map(({ c, a, v }) => `${enllac(llista(c), dataCurta(c.data) + (c.ini != null ? ' ' + hhmm(c.ini) : ''))} · ${aAlumne(a, M.alumnes[a]?.nom)} · ${esc(MARQUES[v.t].nom)} · ${nomGrupC(c)}`) },
    { clau: 'llista-dia-sense-classe', apartat, titol: 'Llistes passades un dia sense classe',
      explica: 'Llistes d\'assistència amb data de festiu, de vacances, de diumenge, fora del curs o del futur.',
      files: A.controls.filter(motiuDia).map(c => ({ c })).sort(ord).map(({ c }) => `${enllac(llista(c), dataCurta(c.data) + (c.ini != null ? ' ' + hhmm(c.ini) : ''))} · ${nomGrupC(c)} · <span class="tag">${esc(motiuDia(c))}</span>`) },
  ];
}

// ---------- Vista ----------
const obert = new Set();
// Nombre total d'errors (per al comptador del menú)
async function totesLesComprovacions(M) {
  const admin = ambServidor && (await perfil())?.rol === 'admin';
  const [F, A] = await Promise.all([
    admin ? fitxes.totes().catch(e => { console.error(e); return null; }) : null,
    carregaAssistencia().catch(e => { console.error(e); return { controls: [], previstes: [] }; }),
  ]);
  return { F, comps: [...delsGrups(M), ...delAlumnat(M, F), ...deLAssistencia(M, A)] };
}
const totalDe = comps => comps.filter(c => !c.noDisponible).reduce((t, c) => t + c.files.length, 0);
// Resum per comprovació (el comptador del menú i «Per revisar» de l'Inici fan servir els mateixos números que aquesta pàgina)
// Es torna a calcular al cap d'un minut, per si s'han canviat horaris o llistes
let resum = null, resumFet = 0;
const fesResum = comps => ({ total: totalDe(comps), comps: comps.filter(c => !c.noDisponible).map(({ clau, apartat, titol, files }) => ({ clau, apartat, titol, n: files.length })) });
export const oblidaResumErrors = () => { resum = null; };
export function resumErrors() {
  if (Date.now() - resumFet > 60e3) resum = null;
  if (!resum) resumFet = Date.now();
  resum ||= carregaModel().then(async M => M ? fesResum((await totesLesComprovacions(M)).comps) : null)
    .catch(e => { resum = null; throw e; });
  return resum;
}
export async function comptaErrors() {
  return (await resumErrors())?.total || 0;
}
export function posaComptadorErrors(n) {
  const b = document.querySelector('[data-errors]');
  if (!b) return;
  b.textContent = n > 99 ? '99+' : n;
  b.hidden = !n;
  b.title = `${n} ${n === 1 ? 'cosa' : 'coses'} per revisar`;
}

export async function vistaRevisio(main) {
  const refresca = () => vistaRevisio(main);
  const M = await carregaModel();
  if (!M) {
    main.innerHTML = `<div class="page-head"><div><h1>Errors de dades</h1></div></div>
      ${ambServidor ? senseHorarisServidor() : `<div class="card empty"><h2>Encara no hi ha cap còpia dels horaris en aquest navegador</h2>
      <p>Les comprovacions es fan sobre els horaris i l'alumnat que es copien del Gwido.</p><button class="btn" data-copia>Copia els horaris del Gwido</button></div>`}`;
    const b = main.querySelector('[data-copia]'); if (b) b.onclick = () => finestraCopia(null, refresca);
    return;
  }
  const { F, comps } = await totesLesComprovacions(M);
  const fetes = comps.filter(c => !c.noDisponible);
  const amb = fetes.filter(c => c.files.length);
  const total = totalDe(comps);
  resum = Promise.resolve(fesResum(comps)); resumFet = Date.now();
  posaComptadorErrors(total);
  const apartats = [...new Set(comps.map(c => c.apartat))];
  const MAX = 200;

  const targeta = c => {
    const n = c.files.length;
    if (c.noDisponible) return `<details class="card revisio-item no-disp"><summary><b class="n-ok">–</b><span>${esc(c.titol)}</span></summary>
      <p class="muted">No s'ha pogut comprovar: ${esc(c.noDisponible)}</p></details>`;
    return `<details class="card revisio-item" data-clau="${c.clau}" ${n && obert.has(c.clau) ? 'open' : ''} ${n ? '' : 'data-buida'}>
      <summary><b class="${n ? 'n-avis' : 'n-ok'}">${n || '✓'}</b><span>${esc(c.titol)}</span></summary>
      <p class="muted">${esc(c.explica)}</p>
      ${c.suposicio ? `<p class="note">${esc(c.suposicio)}</p>` : ''}
      ${n ? `<ul class="revisio-llista">${c.files.slice(0, MAX).map(f => `<li>${f}</li>`).join('')}</ul>${n > MAX ? `<p class="muted">… i ${n - MAX} més.</p>` : ''}` : '<p class="muted">Tot correcte.</p>'}
    </details>`;
  };
  main.innerHTML = `
    <div class="page-head"><div><h1>Errors de dades</h1>
      <p>Dades que no lliguen. Clicau una línia per arreglar-ho.</p></div></div>
    <div class="grid g3" style="margin-bottom:16px">
      <div class="card kpi"><b>${total}</b><span>${total === 1 ? 'cosa' : 'coses'} per revisar</span></div>
      <div class="card kpi"><b>${amb.length} <small class="muted" style="font-size:1rem">de ${fetes.length}</small></b><span>comprovacions amb algun error</span></div>
      <div class="card kpi"><b style="font-size:1.1rem">${M.copiat ? new Date(M.copiat).toLocaleDateString('ca') : '—'}</b><span>horaris copiats del Gwido${F?.length ? ` · fitxes del ${new Date(F.reduce((m, f) => f.actualitzat > m ? f.actualitzat : m, '')).toLocaleDateString('ca')}` : ''}</span></div>
    </div>
    <label class="chip" style="margin-bottom:12px"><input type="checkbox" data-nomes-errors checked> Amaga les comprovacions sense errors</label>
    <div class="card empty" data-tot-be hidden><h2>Cap error</h2><p>Totes les comprovacions que s'han pogut fer estan bé.</p></div>
    ${apartats.map(ap => `<section class="revisio-apartat"><h2>${esc(ap)}</h2><div class="stack">${comps.filter(c => c.apartat === ap).map(targeta).join('')}</div></section>`).join('')}`;
  const amaga = () => {
    const nomes = main.querySelector('[data-nomes-errors]').checked;
    main.querySelectorAll('.revisio-item').forEach(d => { d.hidden = nomes && (d.hasAttribute('data-buida') || d.classList.contains('no-disp')); });
    main.querySelectorAll('.revisio-apartat').forEach(s => { s.hidden = ![...s.querySelectorAll('.revisio-item')].some(d => !d.hidden); });
    main.querySelector('[data-tot-be]').hidden = !nomes || total > 0;
  };
  main.querySelector('[data-nomes-errors]').onchange = amaga;
  main.querySelectorAll('.revisio-item[data-clau]').forEach(d => d.ontoggle = () => { d.open ? obert.add(d.dataset.clau) : obert.delete(d.dataset.clau); });
  main.querySelectorAll('[data-oblida]').forEach(b => b.onclick = async () => {
    if (!await confirma('Aquest canvi s\'esborrarà i no es podrà recuperar.', { ok: 'Oblida el canvi', perill: true })) return;
    b.disabled = true;
    try { await oblidaUnCanvi(b.dataset.oblida, b.dataset.oblidaSes); toast('Canvi oblidat'); refresca(); } catch (e) { b.disabled = false; avisa('No s\'ha pogut desar: ' + e.message); }
  });
  amaga();
}
