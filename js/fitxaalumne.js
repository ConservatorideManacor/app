import { $, esc, dades, normalitza, isoDia, dataLocal, dataLlarga, nomItinerari, quadreBloc, colorPrograma, fitxa, ORDRE_PROGRAMES } from './util.js';
import { ambServidor, perfil, fitxes, tutoriesServidor } from './servidor.js';
import { hhmm, assigCurta, graella, llegendaProgrames, navSetmana, setmanaActual, lligaComuns, conflictes, titolSessio } from './horaris.js';
import { textCada } from './setmanes.js';
import { tutorsVisibles } from './professorat.js';
import { seccioAssistencia, finestraPrevista } from './assistencia.js';
import { seccioAvaluacio } from './avaluacio.js';
import { alumnes as registre, matricules, etiquetaCurs, FAMILIES, editaAlumne } from './alumnat.js';

/* Alumnat: una sola llista i una sola fitxa
 * ---------------------------------------------------------------
 * L'alumne surt de tres llocs i aquí s'ajunten: els horaris del Gwido (grups, instrument i professorat),
 * les fitxes copiades del Gwido (família, naixement; només l'equip directiu) i el que s'ha afegit o
 * canviat a l'app (js/alumnat.js). Si una dada és a l'app, mana; el Gwido no es toca mai.
 */
const PROGRAMA_DE = { sns: 'Sensibilització', ini: 'Iniciació', ee: 'Ensenyaments elementals', pei: 'PEI', ep: 'Ensenyaments professionals', mam: 'Música a mida', mama: 'Música a mida adults', dansa: 'Dansa', agr: 'Agrupacions' };
const CURT = { 'Ensenyaments elementals': 'Elementals', 'Ensenyaments professionals': 'Professionals' };
export const programaCurt = p => CURT[p] || p;
const ordre = p => { const i = ORDRE_PROGRAMES.indexOf(p); return i < 0 ? 99 : i; };
const programaMat = m => (m.familia === 'dansa' && /mida/i.test(m.programaNom || '') ? 'Dansa a mida' : PROGRAMA_DE[m.familia] || m.programaNom || '');
export const etiquetaPrograma = (p, curs = '') => `<span class="tag pinta" style="--pc:${colorPrograma(p)}">${esc([programaCurt(p), curs].filter(Boolean).join(' '))}</span>`;
const ord = n => n + ({ 1: 'r', 2: 'n', 3: 'r', 4: 't' }[n] || 'è');
const cursCurt = c => (/^\d$/.test(String(c)) ? ord(+c) : '');
export const isoGwido = t => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t || ''); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d\d-\d\d/.test(t || '') ? t.slice(0, 10) : ''; };
export function anys(iso) {
  if (!iso) return null;
  const n = dataLocal(iso), a = new Date();
  const e = a.getFullYear() - n.getFullYear() - (a < new Date(a.getFullYear(), n.getMonth(), n.getDate()) ? 1 : 0);
  return e >= 0 && e < 120 ? e : null;
}
const nomSencer = r => `${r.nom || ''} ${r.llinatges || ''}`.trim();
const nomGrupAlumne = g => (g.permanent ? g.mostra : g.assig || assigCurta(g.assignatura));
const profDe = (g, M) => {
  const id = g.titularId || g.sessions.find(s => s.profId)?.profId || '';
  const p = M.profs[M.quiFa(id)] || M.profs[id];
  return { id: p?.id || '', nom: p?.nom || g.titular || '' };
};

function familiaDe(r, f, F) {
  const app = r ? [[r.tutorNom, r.tutorRelacio, r.telefon, r.email], [r.tutor2Nom, r.tutor2Relacio, r.tutor2Telefon, r.tutor2Email]]
    .filter(t => t[0] || t[2] || t[3]).map(([nom, relacio, t, c]) => ({ nom: nom || 'Família', relacio: relacio || '', telefons: [t].filter(Boolean), correus: [c].filter(Boolean) })) : [];
  if (app.length) return app;
  return (f?.dades?.tutors || []).map(id => F?.get('tutor:' + id)).filter(Boolean)
    .map(t => ({ nom: t.nom, relacio: '', telefons: t.dades?.telefons || [], correus: t.dades?.correus || [] }));
}

// Un alumne amb tot el que se'n sap. h: el dels horaris; r: el de l'app; F: fitxes del Gwido per clau
function ajuntaUn(h, r, M, F) {
  const f = h ? F?.get('alumne:' + h.id) : null;
  const grups = (h?.grups || []).map(g => M.grups[g]).filter(Boolean);
  const ind = grups.filter(g => !g.permanent), col = grups.filter(g => g.permanent);
  const mats = r ? matricules(r) : [];
  let programes = [...new Set([...mats.map(programaMat), ...(mats.length ? [] : grups.map(g => g.programa))].filter(Boolean))].sort((a, b) => ordre(a) - ordre(b));
  if (programes.some(p => p !== 'Agrupacions')) programes = programes.filter(p => p !== 'Agrupacions');
  // El primer és el dels estudis que fa: el de la classe individual, si en té
  const seu = mats[0] ? programaMat(mats[0]) : ind.find(g => g.programa !== 'Agrupacions')?.programa;
  if (seu && programes.includes(seu)) programes = [seu, ...programes.filter(p => p !== seu)];
  const cursDe = Object.fromEntries(mats.map(m => [programaMat(m), cursCurt(m.curs)]));
  const primer = ind.find(g => g.programa === programes[0]) || ind[0] || col.find(g => g.programa === programes[0]) || col[0];
  const instrument = primer ? { nom: nomGrupAlumne(primer), prof: profDe(primer, M), grup: primer.id }
    : { nom: [mats[0]?.especialitat, mats[0]?.especialitat2].filter(Boolean).join(' i ') || r?.especialitat || '', prof: { id: '', nom: r?.professor || '' } };
  const altres = [...new Set(grups.filter(g => g !== primer).map(nomGrupAlumne))];
  if (!grups.length && r?.grups) altres.push(r.grups);
  return {
    id: h?.id || '', reg: r || null, fitxa: f || null, nom: h?.nom || nomSencer(r), grups, mats, programes, cursDe, instrument, altres,
    instruments: [...new Set([...ind.map(nomGrupAlumne), ...mats.flatMap(m => [m.especialitat, m.especialitat2])].filter(Boolean))],
    profs: [...new Set(ind.map(g => profDe(g, M).nom).concat(r?.professor || '').filter(Boolean))],
    familia: familiaDe(r, f, F), naixement: r?.dataNaixement || isoGwido(f?.dades?.naixement),
    correu: r?.emailAlumne || f?.dades?.correu || '', mobil: r?.telefonAlumne || f?.dades?.mobil || '',
    baixa: r?.estat === 'baixa', href: h ? `#/horaris/alumne/${encodeURIComponent(h.id)}` : `#/alumnat/${encodeURIComponent(r.id)}`,
  };
}

const parella = (llista) => {
  const perId = new Map(), perNom = new Map();
  for (const r of llista) { if (r.gwidoId) perId.set(String(r.gwidoId), r); else perNom.set(normalitza(nomSencer(r)), r); }
  return h => perId.get(String(h.id)) || perNom.get(normalitza(h.nom));
};
const mapaFitxes = async () => new Map((ambServidor ? await fitxes.totes().catch(e => { console.warn(e); return []; }) : []).map(f => [f.clau, f]));

export async function totAlumnat(M) {
  const [llista, F] = await Promise.all([registre.tots(), mapaFitxes()]);
  const busca = parella(llista), usats = new Set();
  const out = Object.values(M?.alumnes || {}).map(h => { const r = busca(h); if (r) usats.add(r.id); return ajuntaUn(h, r, M, F); });
  for (const r of llista) if (!usats.has(r.id) && !r.parcial) out.push(ajuntaUn(null, r, M, F));
  return out.filter(x => x.nom).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
}

/* Fitxa per editar: la de l'app o, si encara no en té, una de nova amb el que ja se sap del Gwido */
export function registreDe(x, M) {
  if (x.reg && !x.reg.parcial) return x.id && !x.reg.gwidoId ? { ...x.reg, gwidoId: x.id } : x.reg;
  // «parcial»: a l'app només en té les categories (js/accionsalumnat.js); la resta, del Gwido
  const { parcial, nom: _n, llinatges: _l, ...propi } = x.reg || {};
  const cru = x.grups.flatMap(g => g.membres || []).find(m => m.id === x.id)?.nom || '';
  const [llinatges, nom] = cru.includes(',') ? cru.split(',').map(t => t.trim()) : ['', x.nom];
  const [a, b] = x.familia;
  return {
    id: crypto.randomUUID?.() || 'a' + Date.now(), gwidoId: x.id, estat: 'actiu', seu: M.espais[x.grups.flatMap(g => g.sessions).find(s => s.espaiId)?.espaiId]?.edifici || M.seuPrincipal,
    nom, llinatges, dataNaixement: x.naixement, emailAlumne: x.correu, telefonAlumne: x.mobil,
    tutorNom: a?.nom || '', telefon: a?.telefons[0] || '', email: a?.correus[0] || '',
    tutor2Nom: b?.nom || '', tutor2Telefon: b?.telefons[0] || '', tutor2Email: b?.correus[0] || '',
    professor: x.instrument.grup && !M.grups[x.instrument.grup].permanent ? x.instrument.prof.nom : '', grups: x.grups.filter(g => g.permanent).map(g => g.mostra).join(', '),
    creat: new Date().toISOString(), nova: true, ...propi,
  };
}

// ---------- Fitxa ----------
const ICONES = {
  tel: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z',
  correu: 'M3 5h18v14H3zM3 6l9 7 9-7',
};
const icona = k => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONES[k]}"/></svg>`;
export const botoTel = (t, text = t, cls = 'btn btn-ghost') => `<a class="${cls}" href="tel:${esc(String(t).replace(/[^\d+]/g, ''))}">${icona('tel')}${esc(text)}</a>`;
export const botoCorreu = (c, de = '') => `<a class="btn btn-ghost" href="mailto:${esc(c)}" title="${esc(c)}"${de ? ` aria-label="Escriu un correu a ${esc(de)}"` : ''}>${icona('correu')}Escriu un correu</a>`;
const DIA = ['Dilluns', 'Dimarts', 'Dimecres', 'Dijous', 'Divendres', 'Dissabte', 'Diumenge'];

export function classesSetmana(sess, grups, M) {
  const avui = isoDia(new Date());
  const l = sess.filter(s => !s.fins || s.fins >= avui).sort((a, b) => a.dia - b.dia || a.ini - b.ini);
  const nom = g => fitxa('grup', g.id, nomGrupAlumne(g));
  const files = l.map(s => {
    const p = M.profs[s.profId]?.nom || M.equips[s.equipId]?.nom || '', a = M.espais[s.espaiId]?.nom || '';
    const extra = [s.cada > 1 ? textCada(s.cada) : '', s.des && s.des > avui ? `a partir del ${dataLlarga(s.des)}` : ''].filter(Boolean).join(' · ');
    return `<li><span class="fila-h"><b>${DIA[s.dia]}</b>${hhmm(s.ini)} – ${hhmm(s.fi)}</span>
      <span class="fila-t"><strong>${s.tipus === 'l' ? nom(s.grup) : esc(titolSessio(s))}</strong><small>${[s.profId ? fitxa('professor', s.profId, p) : esc(p), s.espaiId ? fitxa('espai', s.espaiId, a) : ''].filter(Boolean).join(' · ')}${extra ? `<br>${esc(extra)}` : ''}</small></span></li>`;
  });
  for (const g of grups.filter(g => !g.sessions.length)) files.push(`<li><span class="fila-h"><b>Sense horari</b></span><span class="fila-t"><strong>${nom(g)}</strong><small>${esc(profDe(g, M).nom)}</small></span></li>`);
  return { n: l.length, html: files.length ? `<ul class="files fa-setmana">${files.join('')}</ul>` : '<p class="muted">No té cap classe a l\'horari.</p>' };
}

let graellaOberta = false;
const cartaFamilia = (fam, programa) => quadreBloc('Família', fam.length ? fam.map(t => `<div class="fa-tutor"><p><strong>${esc(t.nom)}</strong>${t.relacio ? ` · ${esc(t.relacio.toLowerCase())}` : ''}</p>
    ${t.telefons.length || t.correus.length ? `<div class="fa-botons">${t.telefons.map(n => botoTel(n)).join('')}${t.correus.map(c => botoCorreu(c, t.nom)).join('')}</div>` : '<p class="muted">Sense telèfon ni correu.</p>'}</div>`).join('')
  : '<p class="muted">No hi ha cap contacte de la família.</p>', { programa });

/* Pantalla d'un alumne. id: el dels horaris; reg: id de la fitxa de l'app per a qui no té horari */
export async function vistaAlumne(main, M, { id = '', reg = '' }, refresca) {
  const P = await perfil().catch(() => null), admin = !ambServidor || P?.rol === 'admin';
  const h = M?.alumnes[id];
  let x = null;
  if (admin) {
    const [llista, F] = await Promise.all([registre.tots().catch(() => []), mapaFitxes()]);
    const r = h ? parella(llista)(h) : llista.find(a => a.id === reg);
    if (h || r) x = ajuntaUn(h, r, M, F);
  } else if (h) x = ajuntaUn(h, null, M, null);
  const torna = admin ? '<a class="torna" href="#/alumnat">Torna a Alumnat</a>' : '<a class="torna" href="#/alumnes">Torna a Els meus alumnes</a>';
  if (!x) { main.innerHTML = `${torna}<div class="card empty"><h2>No trobam aquest alumne</h2><p>Potser ja no és als horaris d'aquest curs.</p></div>`; return; }

  // El professorat només veu la família dels seus tutorats
  const [ens, V, tut, contactes] = await Promise.all([dades('ensenyaments'), tutorsVisibles(), dades('tutories').catch(() => null), !admin && ambServidor ? tutoriesServidor.contactes().catch(() => null) : null]);
  const c = contactes?.find(k => String(k.alumne_id) === String(id));
  if (c) {
    x.familia = (c.tutors || []).map(t => ({ nom: t.nom, relacio: '', telefons: t.telefons || [], correus: t.correus || [] }));
    x.mobil = c.dades?.mobil || ''; x.correu = c.dades?.correu || '';
  }
  const programa = x.programes[0] || '';
  const tutorId = V ? V[id]?.id : M?.quiFa(tut?.tutors?.[id]);
  const tutor = M?.profs[tutorId]?.complet || M?.profs[tutorId]?.nom || V?.[id]?.nom || '';
  const edat = anys(x.naixement);
  const sess = h ? M.sessions.filter(s => s.alumnes.includes(id)) : [];
  const confs = h ? conflictes(M).filter(k => sess.includes(k.a) && sess.includes(k.b)) : [];
  if (h) setmanaActual(M);
  const cl = classesSetmana(sess, x.grups, M || {});
  const tel = x.familia.flatMap(t => t.telefons)[0] || x.mobil;
  const etiquetes = x.programes.map(p => etiquetaPrograma(p, x.cursDe[p])).join(' ');
  const dada = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  const detallMat = x.mats.map(m => [m.programaNom || FAMILIES[m.familia], m.itinerari && nomItinerari(m.itinerari), m.curs && etiquetaCurs(ens, m), m.agrupacio].filter(Boolean).join(' · ')).filter(Boolean);
  const dadesHtml = [
    dada('Ensenyament', etiquetes), dada('Instrument', esc(x.instruments.join(', '))),
    dada('Tutoria', tutor && fitxa('professor', tutorId, tutor)),
    dada('Naixement', x.naixement && dataLlarga(x.naixement).replace(/^\S+ /, '')),
    dada('Mòbil', x.mobil && `<a href="tel:${esc(x.mobil.replace(/[^\d+]/g, ''))}">${esc(x.mobil)}</a>`), dada('Correu', x.correu && `<a href="mailto:${esc(x.correu)}">${esc(x.correu)}</a>`),
    dada('Matrícula', detallMat.map(esc).join('<br>')), dada('Categories', esc(x.reg?.categories || '')),
    dada('Expedient', x.reg?.carpetaDrive && `<a href="${esc(x.reg.carpetaDrive)}" target="_blank" rel="noopener">Carpeta del Drive</a>`),
    dada('Observacions', esc(x.reg?.observacions || '')), dada('Estat', x.baixa ? 'Baixa' : ''),
  ].join('');

  main.innerHTML = `${torna}
    <div class="page-head"><div><h1>${esc(x.nom)}</h1><p>${[edat != null ? `${edat} ${edat === 1 ? 'any' : 'anys'}` : '', esc(x.instrument.nom), x.programes.map(p => esc([programaCurt(p), x.cursDe[p]].filter(Boolean).join(' '))).filter(t => t !== esc(x.instrument.nom)).join(', ')].filter(Boolean).join(' · ')}</p></div>
      <div class="hg-accions">${tel ? botoTel(tel, 'Telefona', 'btn nomes-mobil') : ''}${h ? `<button type="button" class="btn btn-ghost no-mobil" data-imprimeix>Imprimeix l'horari</button><button type="button" class="btn btn-ghost" data-avisa>Avisa d'una absència</button>` : ''}
      ${admin ? `<button type="button" class="btn${tel ? ' fa-edita' : ''}" data-edita>Edita</button>` : ''}</div></div>
    ${confs.length ? `<p class="note warn">${confs.slice(0, 4).map(k => `<strong>${DIA[k.a.dia]} a les ${hhmm(Math.max(k.a.ini, k.b.ini))}</strong> hi ha dues coses a la vegada: ${esc(titolSessio(k.a))} i ${esc(titolSessio(k.b))}.`).join('<br>')}</p>` : ''}
    <div class="fa-cos">
      <div class="pt-col">
        ${h ? `<div class="fa-classes">${quadreBloc('Classes de la setmana', `${cl.html}${sess.length ? `<details class="mes-info" data-graella ${graellaOberta ? 'open' : ''}><summary>Veure la setmana en graella</summary>
            <div class="fa-graella">${navSetmana()}${graella(sess, 'alumne', M, setmanaActual(M), { conflictes: confs })}${llegendaProgrames(sess)}<button type="button" class="link" data-ics>Afegeix-lo a un altre calendari (.ics)</button></div></details>` : ''}`, { programa, dreta: `<small>${cl.n} ${cl.n === 1 ? 'classe' : 'classes'}</small>` })}</div><div data-avaluacio></div><div data-assistencia></div>` : ''}
        ${h ? '' : quadreBloc('Classes de la setmana', '<p class="muted">Encara no és a cap grup dels horaris.</p>', { programa })}
      </div>
      <div class="pt-col">${admin || c ? cartaFamilia(x.familia, programa) : ''}${quadreBloc('Dades i matrícula', `<dl class="fa-dades">${dadesHtml || '<p class="muted">Sense dades.</p>'}</dl>`, { programa })}</div>
    </div>`;
  if (h) lligaComuns(main, M, refresca, () => ({ nom: x.nom, sess }), 'alumne');
  const g = $('[data-graella]', main);
  if (g) { g.ontoggle = () => { graellaOberta = g.open; }; }
  const ass = $('[data-assistencia]', main);
  const pintaAss = () => ass && seccioAssistencia(ass, M, 'alumne', id, { programa, avisa: false });
  const av = $('[data-avisa]', main);
  if (av) av.onclick = () => finestraPrevista(h, pintaAss);
  const ed = $('[data-edita]', main);
  if (ed) ed.onclick = () => editaAlumne(registreDe(x, M), esborrat => { if (esborrat && !h) location.hash = '#/alumnat'; else refresca(); });
  const av2 = $('[data-avaluacio]', main);
  if (av2) seccioAvaluacio(av2, id, programa);
  await pintaAss();
}
