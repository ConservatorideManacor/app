import { $, $$, esc, dades, store, confirma, avisa, toast, descarrega, escriuCSV, normalitza, isoDia, dataCurta, dataLlarga, fitxa, quadreBloc, colorPrograma, textSobre, ORDRE_PROGRAMES } from './util.js';
import { ambServidor, perfil, fitxes } from './servidor.js';
import { carregaModel, assigCurta } from './horaris.js';
import { carrega as carregaAssistencia, sessionsDe } from './assistencia.js';
import { opcionsProfessorat, tutorsVisibles } from './professorat.js';
import { carregaConfig, periodesDe, periodeActual, obert, obertComentaris, fiComentaris, assignaturaDe, nivellsDe, modalitatsDe, destria, modelDe, avalua, magatzem, clauAv, clauInf, deClau, desaNotes, filaInforme, filaActa, contingutInforme, canviaVisible, textNota, aliesGrao, esAssistencia } from './notes.js';
import { htmlInforme, imprimeix, imprimeixInformes, assignaturaInforme, informePantalla, nomAssignatura, etiqueta, pct, color, finalsDe, resumDe, llegeixCopia, codiMarcadorAvaluacio } from './informes.js';
import { vistaPeriodes, vistaModels, vistaEscales } from './avaluaciomodels.js';

/* Avaluació (professorat i equip directiu)
 * ---------------------------------------------------------------
 * Les mateixes seccions que el Gwido: avaluar els alumnes, informes, actes, períodes, models i escales.
 * El professorat hi veu «Avaluar» i els informes dels seus alumnes; pot posar notes mentre el període és obert.
 * Les famílies no hi entren: veuen els informes publicats a #/notes (js/informes.js).
 */
const TABS = { '': 'Avaluar', informes: 'Informes', actes: 'Actes', periodes: 'Períodes', models: 'Models', escales: 'Escales' };
const DEL_PROFESSORAT = ['', 'informes'];
const DINS = { grup: '', alumne: '', informe: 'informes', acta: 'actes', assignatures: 'models' }; // a quina pestanya pertany cada pàgina

const n1 = (n, un, mes) => `${n} ${n === 1 ? un : mes}`;
const h = (...x) => '#/avaluacio/' + x.map(encodeURIComponent).join('/');
const minuscules = t => (t || '').charAt(0) + (t || '').slice(1).toLowerCase();

// ---------- El que cal per a qualsevol pantalla ----------
async function context() {
  const [C, centre, M, P, A] = await Promise.all([carregaConfig(), dades('centre'), carregaModel(), perfil().catch(() => null), carregaAssistencia().catch(() => ({ controls: [] }))]);
  const admin = !ambServidor || P?.rol === 'admin', periodes = periodesDe(centre).filter(p => p.curs === centre.curs.nom);
  const p = periodes.find(x => x.id === store.get('avaluacio.periode', '')) || periodeActual(periodes);
  return { C, centre, M, P, A, admin, periodes, p, jo: M && P?.profId ? M.quiFa(P.profId) : '' };
}
// Grups que s'avaluen: classes amb una assignatura que té model
const assigDe = (X, g) => assignaturaDe(X.C, g.assignatura);
const sAvalua = (X, g) => { const a = assigDe(X, g); return !!a && !!(a.m || a.n) && (g.membres || []).length > 0; };
const delPeriode = (p, g) => !p?.programes?.length || p.programes.includes(g.programa);
const grupsDe = X => Object.values(X.M.grups).filter(g => sAvalua(X, g) && delPeriode(X.p, g));
function profsDe(M, g) {
  const ids = [...new Set([...g.sessions.map(s => s.profId), g.sessions.length ? '' : g.titularId].filter(Boolean).map(id => M.quiFa(id)))];
  const noms = ids.map(id => M.profs[id]?.complet || M.profs[id]?.nom).filter(Boolean);
  return noms.length ? noms : g.sessions.some(s => s.equipId) || !g.titular ? [...new Set(g.sessions.map(s => M.equips[s.equipId]?.nom).filter(Boolean))] : [g.titular];
}
const nomG = g => (g.permanent ? g.mostra : assigCurta(g.assignatura));
const membres = (X, g) => (g.membres || []).map(m => ({ id: m.id, nom: X.M.alumnes[m.id]?.nom || m.nom, ordre: m.nom })).sort((a, b) => a.ordre.localeCompare(b.ordre, 'ca'));
// Faltes de l'alumne a les classes d'aquest grup durant el període (la llista que passa el professorat)
function faltesDe(X, p, g, alumne) {
  let n = 0, hiHa = false;
  for (const c of X.A.controls) if (c.data >= p.inici && c.data <= p.fi && c.grups?.includes(g)) {
    const v = c.alumnes?.[alumne];
    if (v && (!v.grup || v.grup === g)) { hiHa = true; if (/^F/.test(v.t)) n++; }
  }
  return hiHa ? n : null;
}
// Nivell (curs de l'assignatura): el que ja s'ha posat, el del grup o, si no se sap, buit
const nivellGuardat = (files, g, alumne) => files.filter(f => f.grups?.includes(g) && f.nivells?.[alumne]).sort((a, b) => a.clau.localeCompare(b.clau)).pop()?.nivells[alumne] || '';
const nivellDe = (X, files, g, alumne, N) => N?.nivell || nivellGuardat(files, g.id, alumne) || (nivellsDe(assigDe(X, g)).length && /^\d$/.test(g.nivell) ? g.nivell : '');
const potEditar = (X, p) => X.admin || obert(p);
const potComentar = (X, p) => X.admin || obertComentaris(p);

const triaPeriode = X => `<label class="av-camp">Període<select data-periode>${X.periodes.map(p => `<option value="${esc(p.id)}" ${p.id === X.p?.id ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select></label>`;
const ligaPeriode = (main, torna) => { const s = $('[data-periode]', main); if (s) s.onchange = () => { store.set('avaluacio.periode', s.value); torna(); }; };
function estatPeriode(X) {
  const p = X.p, avui = isoDia(new Date());
  if (!p) return '';
  if (obert(p)) return `<p class="note">El període és obert fins al <strong>${dataCurta(p.fi)}</strong>${+p.diesComentaris ? `, i els comentaris fins al ${dataCurta(fiComentaris(p))}` : ''}.</p>`;
  if (obertComentaris(p)) return `<p class="note">El període ja s'ha tancat. Els comentaris encara es poden canviar fins al <strong>${dataCurta(fiComentaris(p))}</strong>.</p>`;
  const segon = X.periodes.find(x => x.inici > avui);
  const quan = avui < p.inici ? `Aquest període comença el <strong>${dataCurta(p.inici)}</strong>.` : `Aquest període es va tancar el <strong>${dataCurta(p.fi)}</strong>.`;
  return `<p class="note${X.admin ? '' : ' warn'}">${quan} ${X.admin ? 'L\'equip directiu hi pot posar i canviar notes sempre; el professorat, només quan és obert.' : `Ara no podeu canviar les notes${segon && avui > p.fi ? `; el pròxim, ${esc(segon.nom)}, s'obre el ${dataCurta(segon.inici)}` : ''}.`}</p>`;
}

// ---------- Vista ----------
let sortida = null; // el que s'ha de desar abans d'anar-se'n de la pantalla d'avaluar
export async function vistaAvaluacio(main) {
  if (sortida) { await sortida().catch(e => avisa('No s\'han pogut desar les darreres notes: ' + (e.message || e))); sortida = null; }
  const [, , sec = '', a = '', b = '', c = ''] = location.hash.split('/').map(decodeURIComponent);
  const X = await context(), tab = sec in TABS ? sec : DINS[sec] ?? '';
  const torna = () => vistaAvaluacio(main);
  if (!X.M) { main.innerHTML = '<div class="page-head"><h1>Avaluació</h1></div><div class="card empty"><h2>Falten els horaris</h2><p>Per avaluar cal tenir els grups i l\'alumnat dels horaris.</p></div>'; return; }
  if (!X.admin && !DEL_PROFESSORAT.includes(tab)) { location.replace('#/avaluacio'); return; }
  const cap = `<div class="page-head av-cap-pag"><div><h1>Avaluació</h1></div></div>
    <nav class="pestanyes-seccio" aria-label="Avaluació">${Object.entries(TABS).filter(([k]) => X.admin || DEL_PROFESSORAT.includes(k)).map(([k, t]) => `<a href="#/avaluacio${k ? '/' + k : ''}" ${k === tab ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav><div data-av></div>`;
  main.innerHTML = cap;
  const el = $('[data-av]', main);
  if (['', 'grup', 'alumne', 'informes', 'informe', 'actes'].includes(sec) && !X.p) {
    el.innerHTML = `<div class="card empty"><h2>No hi ha cap període d'avaluació</h2><p>${X.admin ? 'Afegiu el primer a <a href="#/avaluacio/periodes">Períodes</a>.' : 'L\'equip directiu encara no n\'ha posat cap per a aquest curs.'}</p></div>`;
    return;
  }
  if (sec === 'grup') return vistaGrup(el, X, a, b, c);
  if (sec === 'alumne') return vistaResum(el, X, a, b);
  if (sec === 'informes') return vistaInformes(el, X, a, torna);
  if (sec === 'informe') return vistaInforme(el, X, a, b);
  if (sec === 'actes') return vistaActes(el, X, torna);
  if (sec === 'acta') return vistaActa(el, X, `acta|${a}|${b}`);
  if (sec === 'periodes') return vistaPeriodes(el, X, torna);
  if (sec === 'models' || sec === 'assignatures') return vistaModels(el, X, sec, a, torna);
  if (sec === 'escales') return vistaEscales(el, X, a, torna);
  return vistaLlista(el, X, torna);
}

// ---------- Avaluar: tots els grups i com van ----------
const estatA = (r, total) => (r?.c ? 'complet' : r?.ini ? 'mig' : 'buit');
const etEstat = (r, total) => (r?.c ? `<span class="pill ok">Complet</span>` : r?.ini ? `<span class="pill pendent">${r.f} de ${r.t}</span>` : '<span class="pill">Per avaluar</span>');
const notaBox = (nota, dec, cls = '') => (nota == null ? '' : `<b class="av-nota${nota < 5 ? ' baixa' : ''}${cls ? ' ' + cls : ''}">${textNota(nota, dec)}</b>`);

async function vistaLlista(el, X, torna) {
  const files = await magatzem.resums('av|'), R = new Map(files.filter(f => deClau(f.clau).pid === X.p.id).map(f => [f.grups[0], f]));
  const profs = Object.values(X.M.profs).filter(p => X.M.sessions.some(s => s.profId === p.id && s.tipus === 'l')).sort((a, b) => (a.complet || a.nom).localeCompare(b.complet || b.nom, 'ca'));
  const qui = X.admin ? store.get('avaluacio.prof', '') : X.jo, triat = X.M.profs[qui] ? qui : '';
  const seus = triat ? new Set(sessionsDe(X.M, triat).filter(s => s.tipus === 'l').map(s => s.grup.id).concat(Object.values(X.M.grups).filter(g => !g.sessions.length && g.titularId && X.M.quiFa(g.titularId) === triat).map(g => g.id))) : null;
  const grups = grupsDe(X).filter(g => !seus ? X.admin : seus.has(g.id)).map(g => {
    const ms = membres(X, g), r = R.get(g.id)?.resum || {}, fets = ms.filter(m => r[m.id]?.c).length, ini = ms.filter(m => r[m.id]?.ini).length;
    return { g, ms, r, fets, estat: fets === ms.length ? 'complet' : ini ? 'mig' : 'buit' };
  });
  const totsA = grups.reduce((s, x) => s + x.ms.length, 0), fetsA = grups.reduce((s, x) => s + x.fets, 0);
  const filtre = store.get('avaluacio.filtre', '');
  const FILTRES = { '': 'Tots', pendents: 'Per acabar', complets: 'Complets' };
  const fila = x => {
    const { g, ms } = x, ind = !g.permanent && ms.length === 1, a = ms[0], r = x.r[a.id];
    const cerca = normalitza([g.assignatura, g.mostra, ...profsDe(X.M, g), ...ms.map(m => m.nom)].join(' '));
    return `<li data-fila="${esc(cerca)}" data-estat="${x.estat}"><a href="${h('grup', X.p.id, g.id, ...(ind ? [a.id] : []))}">
      <span class="fila-t"><strong>${esc(ind ? a.nom : nomG(g))}</strong><small>${[ind ? esc(g.assignatura) : n1(ms.length, 'alumne', 'alumnes'), triat ? '' : esc(profsDe(X.M, g).join(', '))].filter(Boolean).join(' · ')}</small></span>
      <span class="av-fila-r">${ind ? `${etEstat(r)}${notaBox(r?.nota, r?.dec)}` : `<span class="av-barra" aria-hidden="true"><i style="width:${Math.round(100 * x.fets / ms.length)}%"></i></span><span class="pill${x.estat === 'complet' ? ' ok' : x.estat === 'mig' ? ' pendent' : ''}">${x.fets} de ${ms.length}</span>`}</span></a></li>`;
  };
  const per = new Map();
  for (const x of grups) { const k = triat ? (x.g.permanent || x.ms.length > 1 ? 'Grups' : 'Classes individuals') : x.g.programa; if (!per.has(k)) per.set(k, []); per.get(k).push(x); }
  const ordre = k => (k === 'Grups' ? -1 : ORDRE_PROGRAMES.indexOf(k) < 0 ? 99 : ORDRE_PROGRAMES.indexOf(k));
  const seccions = [...per].sort((a, b) => ordre(a[0]) - ordre(b[0]));
  const nomF = x => (x.g.permanent || x.ms.length > 1 ? ' ' + nomG(x.g) : x.ms[0].ordre);
  el.innerHTML = `<div class="av-eines">${triaPeriode(X)}
      ${X.admin ? `<label class="av-camp">Professor/a<select data-prof><option value="">Tot el centre</option>${opcionsProfessorat(profs, triat)}</select></label>` : ''}
      <label class="av-camp av-cerca">Cerca<input type="search" data-cerca placeholder="Alumne, grup o assignatura"></label>
      <div class="seg seg-sm" role="group" aria-label="Mostra">${Object.entries(FILTRES).map(([k, t]) => `<button type="button" data-filtre="${k}" aria-pressed="${k === filtre}">${t}</button>`).join('')}</div></div>
    ${estatPeriode(X)}
    ${!X.admin && !X.jo ? '<div class="card empty"><h2>No trobam les vostres classes</h2><p>El vostre compte encara no està lligat a cap professor dels horaris. Demanau-ho a l\'equip directiu.</p></div>' : `
    <div class="av-avanc"><span class="av-barra gran" role="img" aria-label="${fetsA} de ${totsA} avaluacions completes"><i style="width:${totsA ? 100 * fetsA / totsA : 0}%"></i></span><span><strong>${fetsA} de ${totsA}</strong> avaluacions completes</span></div>
    <div class="av-seccions${seccions.length === 1 ? ' una' : ''}">${seccions.map(([k, l]) => quadreBloc(esc(k), `<ul class="files av-files">${l.sort((a, b) => nomF(a).localeCompare(nomF(b), 'ca', { numeric: true })).map(fila).join('')}</ul>`, { programa: triat ? '' : k, dreta: `<small data-n></small>`, classe: 'av-sec' })).join('')}</div>
    <p class="card empty" data-buit hidden>Cap avaluació amb aquest filtre.</p>`}`;
  ligaPeriode(el, torna);
  const sp = $('[data-prof]', el); if (sp) sp.onchange = () => { store.set('avaluacio.prof', sp.value); torna(); };
  const inp = $('[data-cerca]', el);
  const filtra = () => {
    const f = $('[data-filtre][aria-pressed="true"]', el).dataset.filtre, q = normalitza(inp.value).trim().split(/\s+/).filter(Boolean);
    for (const li of $$('[data-fila]', el)) li.hidden = !((!f || (f === 'complets') === (li.dataset.estat === 'complet')) && q.every(x => li.dataset.fila.includes(x)));
    for (const s of $$('.av-sec', el)) { const n = $$('[data-fila]:not([hidden])', s).length; s.hidden = !n; $('[data-n]', s).textContent = n; }
    const b = $('[data-buit]', el); if (b) b.hidden = $$('[data-fila]:not([hidden])', el).length > 0;
  };
  inp.oninput = filtra;
  for (const b of $$('[data-filtre]', el)) b.onclick = () => { $$('[data-filtre]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); store.set('avaluacio.filtre', b.dataset.filtre); filtra(); };
  filtra();
}

// ---------- Avaluar un grup, alumne per alumne (tot el model a la vegada) ----------
async function vistaGrup(el, X, pid, gid, alumne) {
  const p = X.periodes.find(x => x.id === pid), g = X.M.grups[gid];
  if (!p || !g || !sAvalua(X, g)) { el.innerHTML = '<div class="card empty"><h2>No trobam aquest grup</h2><p>Potser ja no és als horaris o la seva assignatura no té cap model d\'avaluació.</p><a class="btn" href="#/avaluacio">Torna a Avaluar</a></div>'; return; }
  X.p = p;
  const [fila, resums] = await Promise.all([magatzem.un(clauAv(pid, gid)), magatzem.resums('av|')]);
  const notes = structuredClone(fila?.notes || {}), ms = membres(X, g), a = assigDe(X, g), nivells = nivellsDe(a), modes = modalitatsDe(X.C, a), ordN = n => nomAssignatura({ nom: '', nivell: n }).replace(/[ ()]/g, '');
  const edita = potEditar(X, p), comenta = potComentar(X, p);
  let ara = ms.find(m => m.id === alumne) || ms.find(m => !fila?.resum?.[m.id]?.c) || ms[0];
  const Nde = id => (notes[id] ||= { blocs: {}, com: [] });
  const calcula = id => { const N = notes[id] || {}, niv = nivellDe(X, resums, g, id, N), model = modelDe(X.C, a, niv); return { niv, model, r: model ? avalua(X.C, model, N, faltesDe(X, p, gid, id)) : null }; };

  // En canviar de curs o de modalitat canvia el model: les notes passen als blocs que es diuen igual
  const tradueix = (N, vell, nou) => {
    if (!vell || !nou || vell === nou) return;
    const nets = Object.fromEntries(nou.apartats.flatMap(x => x.blocs.map(y => [y.id, N.blocs[y.id] || N.blocs[vell.apartats.find(q => normalitza(q.nom) === normalitza(x.nom))?.blocs.find(q => normalitza(q.nom) === normalitza(y.nom))?.id]])).filter(q => q[1]));
    N.com = nou.comentaris.map((c, i) => { const j = vell.comentaris.findIndex(q => normalitza(q.t) === normalitza(c.t)); return (N.com || [])[j >= 0 ? j : i] || ''; });
    N.blocs = nets;
  };
  // --- Desar tot sol: un moment després de cada canvi ---
  const bruts = new Set(); let rellotge = null;
  const posaEstat = (t, cls = '') => { const s = $('[data-estat]', el); if (s) { s.textContent = t; s.className = 'av-estat ' + cls; } };
  const desaAra = async () => {
    clearTimeout(rellotge);
    if (!bruts.size) return;
    const ids = [...bruts]; bruts.clear();
    posaEstat('Desant…');
    try {
      await desaNotes(p, gid, Object.fromEntries(ids.map(id => { const { niv, model, r } = calcula(id); const N = { ...structuredClone(notes[id]), ...(niv ? { nivell: niv } : {}), model: model?.id, desat: new Date().toISOString() }; return [id, r?.comencat ? { N, resum: resumDe(r) } : { N: null, nivell: niv }]; })));
      if (!bruts.size) posaEstat('Desat ✓', 'ok');
    } catch (e) { ids.forEach(i => bruts.add(i)); posaEstat('No s\'ha pogut desar. Es tornarà a provar.', 'malament'); rellotge = setTimeout(() => desaAra().catch(() => {}), 6000); throw e; }
  };
  const canvi = () => { bruts.add(ara.id); posaEstat('Desant…'); clearTimeout(rellotge); rellotge = setTimeout(() => desaAra().catch(console.error), 700); };
  sortida = desaAra;
  const vigila = e => { if (!el.isConnected) return removeEventListener('beforeunload', vigila); if (bruts.size) { desaAra().catch(() => {}); e.preventDefault(); } };
  addEventListener('beforeunload', vigila);

  const llista = () => ms.map(m => { const r = calcula(m.id).r; return `<a href="${h('grup', pid, gid, m.id)}" data-al="${esc(m.id)}" ${m.id === ara.id ? 'aria-current="true"' : ''}><i class="av-punt ${r?.complet ? 'complet' : r?.comencat ? 'mig' : ''}"></i><span>${esc(m.nom)}</span>${notaBox(r?.nota, r?.dec, 'petita')}</a>`; }).join('');

  const blocHtml = b => {
    const gs = X.C.escala.get(b.escala)?.graons || [], v = b.nota ?? b.mostres[0]?.v, uns = b.mostres.length === 1 && !b.auto, diverses = b.mostres.length > 1;
    const nota = b.mostres[0] || {}, extra = [diverses ? `mitjana de ${b.mostres.length} notes` : '', uns && nota.d ? dataCurta(nota.d) : '', uns && nota.o ? nota.o : ''].filter(Boolean).join(' · ');
    const triar = b.assist || gs.length > 7
      ? `<select data-tria="${b.id}" aria-label="${esc(b.nom)}" ${edita && !diverses ? '' : 'disabled'}><option value="">${b.assist && b.auto ? `Segons l'assistència: ${esc(aliesGrao(b.grao))}` : '—'}</option>${gs.map(q => `<option value="${q.v}" ${!b.auto && q === b.grao && b.fet ? 'selected' : ''}>${esc(q.a && String(q.v) !== q.a && gs.length > 7 && !b.assist ? `${aliesGrao({ v: q.v })} · ${q.a}` : aliesGrao(q))}</option>`).join('')}</select>`
      : `<div class="av-graons" role="radiogroup" aria-label="${esc(b.nom)}">${gs.map(q => { const si = b.fet && q === b.grao, c = color(q.bg) || '#ffffff';
        return `<button type="button" role="radio" aria-checked="${si}" data-posa="${b.id}" data-v="${q.v}" style="--c:${c};--t:${textSobre(c)}" ${edita ? '' : 'disabled'} title="${esc(b.rub?.find(r => r[0] === q.v)?.[1] || '')}">${esc(aliesGrao(q))}</button>`; }).join('')}</div>`;
    return `<li data-bloc="${b.id}"><div class="av-bloc-cap"><strong>${esc(b.nom)}</strong>${pct(b.pes) ? `<small>${pct(b.pes)}</small>` : ''}
        ${b.assist ? '' : `<button type="button" class="link av-mes" data-detall="${b.id}">${extra ? esc(extra) : edita ? 'Data i observacions' : ''}</button>`}</div>
      ${triar}${b.text ? `<p class="av-rubrica">${esc(b.text)}</p>` : ''}</li>`;
  };
  const formulari = () => {
    const { niv, model, r } = calcula(ara.id), i = ms.indexOf(ara), N = notes[ara.id] || {};
    const cap = `<section class="card av-qui-es"><div class="av-qui-t"><h2>${fitxa('alumne', ara.id, ara.nom)}</h2><p>${esc(g.assignatura)}${g.permanent ? ` · ${esc(nomG(g))}` : ''} · ${esc(profsDe(X.M, g).join(', '))}</p></div>
        ${nivells.length || modes.length ? `<label class="av-camp">${nivells.length ? 'Curs' : 'Modalitat'}<select data-nivell ${edita ? '' : 'disabled'}>${nivells.length ? '<option value="">— triau —</option>' : `<option value="-">La del grup</option>`}${nivells.map(n => `<option ${n === niv ? 'selected' : ''} value="${n}">${ordN(n)}</option>`).join('')}${modes.map(m => `<option ${m.v === niv ? 'selected' : ''} value="${esc(m.v)}">${m.et}${m.nivell ? ' de ' + ordN(m.nivell) : ''}</option>`).join('')}</select></label>` : ''}
        <div class="av-final" data-final>${finalHtml(r)}</div></section>`;
    if (!model) return `${cap}<p class="note warn">Triau de quin curs de l'assignatura és ${esc(ara.nom.split(' ')[0])}: el model d'avaluació en depèn. Es recorda per als altres trimestres.</p>`;
    return `${cap}${r.apartats.map(x => quadreBloc(esc(minuscules(x.nom)), `<ul class="av-form">${x.blocs.map(blocHtml).join('')}</ul>`, { classe: 'av-ap', dreta: `<small>${[pct(x.pes), x.inf ? '' : 'no surt a l\'informe'].filter(Boolean).join(' · ')}</small>` })).join('')}
      ${model.comentaris.length ? quadreBloc('Comentaris', model.comentaris.map((c, k) => `<label class="av-comentari"><span>${esc(minuscules(c.t))}${c.obl ? ' <small>obligatori</small>' : ''}${c.inf ? '' : ' <small>no surt a l\'informe</small>'}</span><textarea data-com="${k}" rows="4" ${comenta ? '' : 'readonly'}>${esc(N.com?.[k] || '')}</textarea></label>`).join(''), { classe: 'av-ap' }) : ''}
      <div class="av-passa"><button type="button" class="btn btn-ghost" data-va="${i - 1}" ${i > 0 ? '' : 'disabled'}>Anterior</button><span class="av-estat" data-estat></span><button type="button" class="btn" data-va="${i + 1}" ${i < ms.length - 1 ? '' : 'disabled'}>Següent alumne</button></div>`;
  };
  const finalHtml = r => (r ? `<small>${r.complet ? 'Nota final' : r.nota != null ? 'De moment' : ''}</small>${notaBox(r.nota, r.dec, 'grossa')}<span>${r.complet ? '<span class="pill ok">Complet</span>' : `<span class="pill${r.comencat ? ' pendent' : ''}">${r.fets} de ${r.total}</span>${r.fets === r.total && r.falten.length ? `<small>Falta: ${esc(r.falten.map(minuscules).join(', '))}</small>` : ''}`}</span>` : '');

  const pinta = () => {
    el.innerHTML = `<a class="torna" href="#/avaluacio">Torna a tots els grups</a>
      <div class="av-titol"><h2>${esc(g.permanent || ms.length > 1 ? nomG(g) : g.assignatura)}</h2><span class="tag pinta" style="--pc:${colorPrograma(g.programa)}">${esc(g.programa)}</span><span class="tag">${esc(p.nom)}</span></div>
      ${edita && !X.admin ? '' : estatPeriode(X)}
      <div class="av-grup${ms.length === 1 ? ' un' : ''}">${ms.length > 1 ? `<nav class="card av-alumnes" aria-label="Alumnes del grup">${llista()}</nav>
        <label class="av-camp av-alumnes-mobil">Alumne/a<select data-al-mobil>${ms.map(m => `<option value="${esc(m.id)}" ${m === ara ? 'selected' : ''}>${esc(m.nom)}</option>`).join('')}</select></label>` : ''}
        <div class="av-cos" data-cos>${formulari()}</div></div>`;
  };
  // Després de posar una nota només es torna a pintar aquell bloc i la nota final: el text que s'escriu no es perd
  const refres = bloc => {
    const { r } = calcula(ara.id);
    if (bloc) { const b = r.apartats.flatMap(x => x.blocs).find(x => x.id === bloc), li = $(`[data-bloc="${bloc}"]`, el), focus = li.contains(document.activeElement) && document.activeElement.dataset.v; li.outerHTML = blocHtml(b); if (focus) $(`[data-bloc="${bloc}"] [data-v="${focus}"]`, el)?.focus(); }
    $('[data-final]', el).innerHTML = finalHtml(r);
    const nav = $('.av-alumnes', el); if (nav) nav.innerHTML = llista();
  };
  const va = id => {
    ara = ms.find(m => m.id === id) || ara; desaAra().catch(console.error);
    history.replaceState(null, '', h('grup', pid, gid, ara.id)); pinta();
    el.scrollIntoView({ block: 'start' }); if (scrollY < 200) scrollTo(0, 0);
  };
  pinta();
  el.onclick = e => {
    const al = e.target.closest('[data-al]'); if (al) { e.preventDefault(); return va(al.dataset.al); }
    const v = e.target.closest('[data-va]'); if (v) return va(ms[+v.dataset.va].id);
    const d = e.target.closest('[data-detall]'); if (d) return detall(+d.dataset.detall);
    const b = e.target.closest('[data-posa]');
    if (b && edita) {
      const id = +b.dataset.posa, N = Nde(ara.id), l = N.blocs[id] || [], nv = +b.dataset.v;
      if (l.length > 1) return detall(id);
      // Tornar a clicar el graó posat el lleva
      if (l.length && l[0].v === nv) delete N.blocs[id]; else N.blocs[id] = [{ ...(l[0] || { d: isoDia(new Date()) }), v: nv }];
      canvi(); refres(id);
    }
  };
  el.onchange = e => {
    const t = e.target;
    if (t.dataset.alMobil != null) return va(t.value);
    if (t.dataset.tria && edita) { const N = Nde(ara.id), id = +t.dataset.tria; if (t.value === '') delete N.blocs[id]; else N.blocs[id] = [{ ...(N.blocs[id]?.[0] || { d: isoDia(new Date()) }), v: +t.value }]; canvi(); refres(id); }
    if (t.dataset.nivell != null) { const abans = calcula(ara.id).model; Nde(ara.id).nivell = t.value; tradueix(Nde(ara.id), abans, modelDe(X.C, a, t.value)); bruts.add(ara.id); resums.push({ clau: 'zz', grups: [gid], nivells: { [ara.id]: t.value } }); pinta(); canvi(); }
  };
  el.oninput = e => { const k = e.target.dataset.com; if (k == null) return; const N = Nde(ara.id); N.com = Array.from({ length: Math.max(N.com?.length || 0, +k + 1) }, (_, i) => N.com?.[i] || ''); N.com[k] = e.target.value; canvi(); refres(); };

  // Totes les mostres d'un bloc: nota, dia i observacions, com la taula del Gwido
  function detall(id) {
    const b = calcula(ara.id).r.apartats.flatMap(x => x.blocs).find(x => x.id === id), gs = X.C.escala.get(b.escala)?.graons || [];
    if (!edita && !b.mostres.length) return;
    let l = structuredClone(b.auto ? [] : b.mostres); if (!l.length) l = [{ v: '', d: isoDia(new Date()), o: '' }];
    const d = document.createElement('dialog'); d.className = 'avis av-dlg';
    const pintaD = () => {
      d.innerHTML = `<form method="dialog"><div class="avis-cos"><h2>${esc(b.nom)}</h2><p>${esc(ara.nom)}. Si hi ha més d'una nota, compta la mitjana.</p>
        ${l.map((m, i) => `<fieldset class="av-mostra" ${edita ? '' : 'disabled'}><label>Nota<select data-k="v" data-i="${i}"><option value="">—</option>${gs.map(q => `<option value="${q.v}" ${q.v === m.v ? 'selected' : ''}>${esc(aliesGrao(q))}</option>`).join('')}</select></label><label>Dia<input type="date" data-k="d" data-i="${i}" value="${esc(m.d || '')}"></label>
          <label class="av-obs">Observacions<input type="text" data-k="o" data-i="${i}" value="${esc(m.o || '')}" placeholder="Només les veu el professorat"></label>${l.length > 1 ? `<button type="button" class="btn btn-sm btn-ghost" data-treu="${i}">Treu</button>` : ''}</fieldset>`).join('')}
        ${edita ? '<button type="button" class="btn btn-sm btn-ghost" data-mes>+ Afegeix una altra nota</button>' : ''}
        ${b.rub ? `<details class="mes-info"><summary>Què vol dir cada nivell</summary><dl class="av-rub">${gs.map(q => { const t = b.rub.find(r => r[0] === q.v)?.[1]; return t ? `<div><dt>${etiqueta(aliesGrao(q), q.bg)}</dt><dd>${esc(t)}</dd></div>` : ''; }).join('')}</dl></details>` : ''}</div>
        <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>${edita ? 'Cancel·la' : 'Tanca'}</button>${edita ? '<button class="btn">D\'acord</button>' : ''}</div></form>`;
    };
    pintaD(); document.body.append(d); d.showModal();
    const tanca = () => { d.close(); d.remove(); };
    d.oninput = d.onchange = e => { const { k, i } = e.target.dataset; if (k) l[i][k] = k === 'v' ? (e.target.value === '' ? '' : +e.target.value) : e.target.value; };
    d.onclick = e => { if (e.target.closest('[data-no]')) tanca(); else if (e.target.closest('[data-mes]')) { l.push({ v: '', d: isoDia(new Date()), o: '' }); pintaD(); } else { const t = e.target.closest('[data-treu]'); if (t) { l.splice(+t.dataset.treu, 1); pintaD(); } } };
    d.oncancel = e => { e.preventDefault(); tanca(); };
    d.onsubmit = e => {
      e.preventDefault();
      const bones = l.filter(m => m.v !== '').map(({ v, d: dia, o }) => ({ v, ...(dia ? { d: dia } : {}), ...(o?.trim() ? { o: o.trim() } : {}) })), N = Nde(ara.id);
      if (bones.length) N.blocs[id] = bones; else delete N.blocs[id];
      tanca(); canvi(); refres(id);
    };
  }
}

// ---------- Informe d'un alumne a partir de les notes ----------
async function dadesInforme(X) {
  const T = await dades('tutories').catch(() => null), V = await tutorsVisibles().catch(() => null);
  const F = X.admin && ambServidor ? new Map((await fitxes.totes().catch(() => [])).filter(f => f.tipus === 'alumne').map(f => [f.clau.slice(7), f.dades])) : new Map();
  return id => {
    const a = X.M.alumnes[id], grups = (a?.grups || []).map(g => X.M.grups[g]).filter(Boolean);
    const ind = grups.filter(g => !g.permanent && g.programa !== 'Agrupacions').sort((x, y) => /complementari|cambra|repertori/i.test(x.assignatura) - /complementari|cambra|repertori/i.test(y.assignatura))[0];
    let t = V?.[id]?.id || T?.tutors?.[id] || F.get(id)?.profTutor || ind?.titularId || '';
    if (X.M.profs[t]) t = X.M.quiFa(t);
    const programes = [...new Set(grups.map(g => g.programa))].filter(p => p !== 'Agrupacions' && ORDRE_PROGRAMES.includes(p)).sort((x, y) => (y === ind?.programa) - (x === ind?.programa));
    return { tutor: t, tutorNom: X.M.profs[t]?.complet || X.M.profs[t]?.nom || V?.[id]?.nom || '', programa: programes.join(' · '), grups };
  };
}
// files: les av| senceres del període, per grup
function construeixInforme(X, p, id, files, info) {
  const i = info(id), assignatures = [];
  let falta = 0;
  for (const g of i.grups.filter(x => sAvalua(X, x) && delPeriode(p, x))) {
    const f = files.get(g.id), N = f?.notes?.[id];
    if (!f?.resum?.[id]?.c) falta++;
    if (!N) continue;
    const model = X.C.model.get(N.model) || modelDe(X.C, assigDe(X, g), N.nivell || '');
    if (!model || !assigDe(X, g).inf) continue;
    assignatures.push(assignaturaInforme(X.C, model, N, { nom: g.assignatura, nivell: N.nivell || (nivellsDe(assigDe(X, g)).length ? g.nivell : ''), profs: profsDe(X.M, g), faltes: faltesDe(X, p, g.id, id) }));
  }
  const pri = a => (/llenguatge|harmonia|fonaments|història|anàlisi/i.test(a.nom) ? 1 : /cambra|coral|banda|orquestra|conjunt|col·lectiva|ensemble|combo/i.test(a.nom) ? 2 : /complementari|acompanyament/i.test(a.nom) ? 1.5 : 0);
  assignatures.sort((a, b) => pri(a) - pri(b) || a.nom.localeCompare(b.nom, 'ca'));
  return { falta, inf: { nom: X.M.alumnes[id]?.nom || id, expedient: id, programa: i.programa, tutor: i.tutorNom, curs: p.curs, periode: p.nom, creat: isoDia(new Date()), assignatures }, ...i };
}
const filesPeriode = async p => new Map((await magatzem.llegeix(`av|${p.id}|`)).map(f => [f.grup, f]));

// Totes les assignatures d'un alumne en un període («Vista resum» del Gwido)
async function vistaResum(el, X, pid, id) {
  const p = X.periodes.find(x => x.id === pid) || X.p, a = X.M.alumnes[id];
  X.p = p;
  if (!a) { el.innerHTML = '<div class="card empty"><h2>No trobam aquest alumne</h2></div>'; return; }
  const [files, info, f] = await Promise.all([filesPeriode(p), dadesInforme(X), magatzem.un(clauInf(p.id, id))]);
  const { inf, falta } = construeixInforme(X, p, id, files, info), grups = a.grups.map(g => X.M.grups[g]).filter(g => g && sAvalua(X, g) && delPeriode(p, g));
  el.innerHTML = `<a class="torna" href="#/horaris/alumne/${encodeURIComponent(id)}">Torna a la fitxa</a>
    <div class="av-eines">${triaPeriode(X)}${f ? `<a class="btn btn-ghost" href="${h('informe', p.id, id)}">Informe creat</a>` : ''}<button type="button" class="btn btn-ghost" data-imp ${inf.assignatures.length ? '' : 'disabled'}>Imprimeix</button></div>
    ${quadreBloc(`Resum de l'avaluació de ${esc(a.nom)}`, `${falta ? `<p class="muted av-falta">Hi ha ${n1(falta, 'assignatura', 'assignatures')} per acabar d'avaluar.</p>` : ''}${informePantalla(inf)}
      <div class="chips av-vesa">${grups.map(g => `<a class="chip" href="${h('grup', p.id, g.id, id)}">Avalua ${esc(assigCurta(g.assignatura))}</a>`).join('')}</div>`, { classe: 'av-informe', dreta: `<small>${esc(p.nom)}</small>` })}`;
  const s = $('[data-periode]', el); s.onchange = () => { store.set('avaluacio.periode', s.value); location.hash = h('alumne', s.value, id); };
  $('[data-imp]', el).onclick = () => imprimeixInformes([inf]);
}

// ---------- Informes ----------
const vistDe = async () => { const m = new Map(); for (const c of await magatzem.consultes().catch(() => [])) if (!m.has(c.informe) || m.get(c.informe) < c.quan) m.set(c.informe, c.quan); return m; };
const quan = iso => (iso ? new Date(iso).toLocaleString('ca', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

async function vistaInformes(el, X, tutor, torna) {
  const [tots, vist] = await Promise.all([magatzem.resums(`inf|${X.p.id}|`), vistDe()]);
  const l = tots.map(f => ({ ...f.cap, clau: f.clau, vist: vist.get(f.clau) }));
  const grups = new Map();
  for (const x of l) { const k = x.tutor || normalitza(x.tutorNom) || '-'; if (!grups.has(k)) grups.set(k, { k, nom: x.tutorNom || 'Sense tutor', l: [] }); grups.get(k).l.push(x); }
  const G = [...grups.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const tots1 = tutor && grups.get(tutor);
  if (tots1) return vistaGrupInformes(el, X, tots1, torna);
  const vis = l.filter(x => x.visible).length, vistos = l.filter(x => x.vist).length;
  const etVis = (n, t) => (n === t ? '<span class="pill ok">Visibles</span>' : n ? `<span class="pill pendent">${n} de ${t} visibles</span>` : '<span class="pill">Amagats</span>');
  el.innerHTML = `<div class="av-eines">${triaPeriode(X)}<span class="av-buit"></span>
      ${X.admin ? `<button type="button" class="btn btn-ghost" data-gwido>Copia del Gwido</button><button type="button" class="btn" data-crea>${l.length ? 'Actualitza els informes' : 'Crea els informes'}</button>` : ''}</div>
    ${l.length ? `<div class="kpis-tauler"><div class="card kpi-t"><b>${l.length}</b><span class="kpi-l">${l.length === 1 ? 'informe' : 'informes'}</span><small>${esc(X.p.nom)}</small></div>
      <div class="card kpi-t"><b>${vis}</b><span class="kpi-l">visibles</span><small>per a les famílies</small></div><div class="card kpi-t"><b>${vistos}</b><span class="kpi-l">consultats</span><small>per la família</small></div></div>
    ${quadreBloc('Per professor/a tutor/a', `<div class="table-wrap"><table class="av-taula"><thead><tr><th>Tutor/a</th><th class="num">Informes</th><th>Creats</th><th>Famílies</th><th class="num">Consultats</th><th data-accions></th></tr></thead><tbody>${G.map(g => { const v = g.l.filter(x => x.visible).length;
      return `<tr><td data-t="Tutor/a"><a class="lk" href="${h('informes', g.k)}"><strong>${esc(g.nom)}</strong></a></td><td class="num" data-t="Informes">${g.l.length}</td><td data-t="Creats">${dataCurta(g.l.map(x => x.creat).sort().pop())}</td><td data-t="Famílies">${etVis(v, g.l.length)}</td><td class="num" data-t="Consultats">${g.l.filter(x => x.vist).length}</td>
        <td class="av-accions"><button type="button" class="btn btn-sm btn-ghost" data-imp="${esc(g.k)}">Imprimeix</button></td></tr>`; }).join('')}</tbody></table></div>`,
      { dreta: X.admin ? `<span class="av-dreta">${vis < l.length ? `<button type="button" class="btn btn-sm" data-vis="1">Fes-los tots visibles</button>` : ''}${vis ? '<button type="button" class="btn btn-sm btn-ghost" data-vis="0">Amaga\'ls tots</button>' : ''}</span>` : '' })}`
    : `<div class="card empty"><h2>Encara no hi ha informes ${/^[aeiou0-9]/i.test(X.p.nom) ? 'd\'aquest període' : 'd\'aquest període'}</h2><p>${X.admin ? 'Quan el professorat hagi posat les notes, creau els informes. Primer només els veu el professorat; després els podeu fer visibles per a les famílies.' : 'L\'equip directiu els crea quan s\'acaba el període.'}</p></div>`}`;
  ligaPeriode(el, torna);
  el.onclick = async e => {
    if (e.target.closest('[data-crea]')) return creaInformes(X, l, torna);
    if (e.target.closest('[data-gwido]')) return finestraGwido(X, torna);
    const i = e.target.closest('[data-imp]'); if (i) return imprimeixClaus(i, grups.get(i.dataset.imp).l);
    const v = e.target.closest('[data-vis]'); if (v) return posaVisibles(v, l, v.dataset.vis === '1', torna);
  };
}
async function imprimeixClaus(boto, l) {
  const text = boto.textContent; boto.disabled = true; boto.textContent = 'Preparant…';
  try { const F = await llegeixInformes(l.map(x => x.clau)); await imprimeixInformes(F.sort((a, b) => a.cap.nom.localeCompare(b.cap.nom, 'ca')).map(contingutInforme)); }
  catch (e) { avisa('No s\'han pogut preparar els informes: ' + (e.message || e)); }
  boto.disabled = false; boto.textContent = text;
}
async function llegeixInformes(claus) {
  if (claus.length === 1) return [await magatzem.un(claus[0])].filter(Boolean);
  const s = new Set(claus); return (await magatzem.llegeix(`inf|${deClau(claus[0]).pid}|`)).filter(f => s.has(f.clau));
}
async function posaVisibles(boto, l, visible, torna) {
  const van = l.filter(x => x.visible !== visible);
  if (!await confirma(visible ? `L'alumnat i les famílies podran veure ${n1(van.length, 'informe', 'informes')} en entrar a l'aplicació.` : `L'alumnat i les famílies deixaran de veure ${n1(van.length, 'informe', 'informes')}.`, { ok: visible ? 'Fes-los visibles' : 'Amaga\'ls' })) return;
  boto.disabled = true;
  try { await magatzem.desa((await llegeixInformes(van.map(x => x.clau))).map(f => canviaVisible(f, visible))); toast(visible ? 'Ja són visibles' : 'Ja no es veuen'); }
  catch (e) { avisa('No s\'ha pogut canviar: ' + (e.message || e)); }
  torna();
}

async function vistaGrupInformes(el, X, g, torna) {
  const l = g.l.sort((a, b) => a.nom.localeCompare(b.nom, 'ca')), v = l.filter(x => x.visible).length;
  el.innerHTML = `<a class="torna" href="${h('informes')}">Torna a tots els informes</a>
    ${quadreBloc(`Alumnat de ${esc(g.nom)}`, `<ul class="files av-files">${l.map(x => `<li><a href="${h('informe', X.p.id, x.alumne)}"><span class="fila-t"><strong>${esc(x.nom)}</strong><small>${(x.finals || []).map(([n, t]) => esc(n) + (t ? ` <b>${esc(t)}</b>` : '')).join(' · ')}</small></span>
      <span class="av-fila-r">${x.visible ? (x.vist ? `<span class="pill ok" title="Darrera consulta: ${esc(quan(x.vist))}">Consultat ${esc(quan(x.vist).split(/[, ]/)[0])}</span>` : '<span class="pill pendent">Sense consultar</span>') : '<span class="pill">Amagat</span>'}</span></a></li>`).join('')}</ul>`,
      { dreta: `<span class="av-dreta"><button type="button" class="btn btn-sm btn-ghost" data-imp>Imprimeix-los</button>${X.admin ? (v < l.length ? '<button type="button" class="btn btn-sm" data-vis="1">Fes-los visibles</button>' : '<button type="button" class="btn btn-sm btn-ghost" data-vis="0">Amaga\'ls</button>') + '<button type="button" class="btn btn-sm btn-danger" data-esborra>Elimina</button>' : ''}</span>` })}`;
  el.onclick = async e => {
    const i = e.target.closest('[data-imp]'); if (i) return imprimeixClaus(i, l);
    const b = e.target.closest('[data-vis]'); if (b) return posaVisibles(b, l, b.dataset.vis === '1', torna);
    if (e.target.closest('[data-esborra]')) {
      if (!await confirma(`S'eliminaran ${n1(l.length, 'informe', 'informes')} de ${X.p.nom}. Les notes posades no es toquen i els informes es poden tornar a crear.`, { ok: 'Elimina', perill: true })) return;
      try { await magatzem.esborra(l.map(x => x.clau)); toast('Eliminats'); location.hash = h('informes'); } catch (err) { avisa('No s\'han pogut eliminar: ' + (err.message || err)); }
    }
  };
}
async function vistaInforme(el, X, pid, id) {
  const [f, centre, vist] = await Promise.all([magatzem.un(clauInf(pid, id)), dades('centre'), vistDe()]);
  if (!f) { el.innerHTML = `<a class="torna" href="${h('informes')}">Torna als informes</a><div class="card empty"><h2>Aquest informe no existeix</h2><p>Potser encara no s'ha creat.</p></div>`; return; }
  const inf = contingutInforme(f), v = f.cap.visible, k = f.cap.tutor || normalitza(f.cap.tutorNom) || '-';
  el.innerHTML = `<a class="torna" href="${h('informes', k)}">Torna a l'alumnat ${f.cap.tutorNom ? 'de ' + esc(f.cap.tutorNom) : 'sense tutor'}</a>
    <div class="av-eines"><h2 class="av-nom-inf">${esc(inf.nom)}</h2><span class="pill${v ? ' ok' : ''}">${v ? 'Visible per a la família' : 'Amagat a la família'}</span>${vist.get(f.clau) ? `<span class="muted">Consultat per darrera vegada el ${esc(quan(vist.get(f.clau)))}</span>` : ''}<span class="av-buit"></span>
      ${X.admin ? `<button type="button" class="btn btn-ghost" data-vis>${v ? 'Amaga\'l' : 'Fes-lo visible'}</button>` : ''}<button type="button" class="btn" data-imp>Imprimeix o desa en PDF</button></div>
    <div class="av-paper">${htmlInforme(inf, centre)}</div>`;
  $('[data-imp]', el).onclick = () => imprimeixInformes([inf]);
  const b = $('[data-vis]', el);
  if (b) b.onclick = async () => { b.disabled = true; try { await magatzem.desa([canviaVisible(f, !v)]); toast(v ? 'Ja no es veu' : 'Ja és visible'); } catch (e) { avisa(e.message); } vistaInforme(el, X, pid, id); };
}

function dialeg(html) {
  const d = document.createElement('dialog'); d.className = 'avis av-dlg'; d.innerHTML = html;
  document.body.append(d); d.showModal();
  const tanca = () => { d.close(); d.remove(); };
  d.addEventListener('cancel', e => { e.preventDefault(); tanca(); });
  d.addEventListener('click', e => { if (e.target.closest('[data-no]')) tanca(); });
  return { d, tanca };
}
async function creaInformes(X, ja, torna) {
  const p = X.p, [files, info] = await Promise.all([filesPeriode(p), dadesInforme(X)]);
  const tots = Object.keys(X.M.alumnes).map(id => construeixInforme(X, p, id, files, info)).filter(x => x.inf.assignatures.length);
  if (!tots.length) return avisa(`Encara no hi ha cap nota posada a ${p.nom}.`);
  const tutors = [...new Map(tots.map(x => [x.tutor || '-', x.tutorNom || 'Sense tutor'])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'ca'));
  const deGwido = new Set(ja.filter(x => x.font === 'gwido').map(x => x.alumne)), jaVis = new Map(ja.map(x => [x.alumne, x.visible]));
  const { d, tanca } = dialeg(`<form method="dialog"><div class="avis-cos"><h2>Informes · ${esc(p.nom)}</h2><label class="avis-camp">Alumnat de<select data-de><option value="">Tots els tutors</option>${tutors.map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" data-sencers> Només els que ho tenen tot avaluat</label>${deGwido.size ? '<label class="chk"><input type="checkbox" data-gw> Substitueix també els copiats del Gwido</label>' : ''}<p data-compte></p><p class="muted">Els informes són una fotografia de les notes d'ara. Si després es canvia una nota, s'han de tornar a crear.</p></div>
    <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn" data-si>Crea'ls</button></div></form>`);
  const triats = () => tots.filter(x => (!$('[data-de]', d).value || (x.tutor || '-') === $('[data-de]', d).value) && (!$('[data-sencers]', d).checked || !x.falta) && (!deGwido.has(x.inf.expedient) || $('[data-gw]', d)?.checked));
  const compta = () => { const t = triats(), f = t.filter(x => x.falta).length; $('[data-compte]', d).textContent = `Es ${t.length === 1 ? 'crearà' : 'crearan'} ${n1(t.length, 'informe', 'informes')}${f ? `; a ${f === 1 ? '1 li falta' : `${f} els falta`} alguna assignatura per acabar` : ''}.`; $('[data-si]', d).disabled = !t.length; };
  compta(); d.onchange = compta;
  $('form', d).onsubmit = async e => {
    e.preventDefault(); $('[data-si]', d).disabled = true; $('[data-si]', d).textContent = 'Creant…';
    try {
      await magatzem.desa(triats().map(x => filaInforme(p, { alumne: x.inf.expedient, nom: x.inf.nom, tutor: x.tutor, tutorNom: x.tutorNom, creat: x.inf.creat, finals: finalsDe(x.inf) }, x.inf, X.M.alumnes[x.inf.expedient].grups, !!jaVis.get(x.inf.expedient))));
      tanca(); toast('Informes creats'); torna();
    } catch (err) { tanca(); avisa('No s\'han pogut crear: ' + (err.message || err)); }
  };
}

// ---------- Còpia de les avaluacions del Gwido ----------
export async function importaAvaluacions(D, progres = () => {}) {
  const M = await carregaModel(), F = ambServidor ? await fitxes.totes().catch(() => []) : [];
  const info = Object.fromEntries(F.filter(f => f.tipus === 'alumne').map(f => [f.clau.slice(7), { nom: f.nom }]));
  const X = { M, admin: true, C: await carregaConfig() }, inf = await dadesInforme(X);
  for (const id of Object.keys(M.alumnes)) info[id] = { ...info[id], programa: inf(id).programa };
  const { files, resum } = await llegeixCopia(D, M, { info });
  // No es trepitja res que s'hagi posat a l'app: ni un grup amb notes, ni un informe fet aquí
  const ja = new Set((await magatzem.resums('av|')).concat((await magatzem.resums('inf|')).filter(f => f.cap?.font !== 'gwido')).map(f => f.clau));
  // Un alumne pot sortir en dos grups d'informes del Gwido: val el del seu tutor
  const un = new Map(); for (const f of files) if (!un.has(f.clau) || (!un.get(f.clau).cap?.tutor && f.cap?.tutor)) un.set(f.clau, f);
  const nous = [...un.values()].filter(f => !ja.has(f.clau));
  for (let i = 0; i < nous.length; i += 40) { progres(`${Math.min(i + 40, nous.length)} de ${nous.length}`); await magatzem.desa(nous.slice(i, i + 40)); }
  return { ...resum, informes: [...un.keys()].filter(k => k.startsWith('inf|')).length, desats: nous.length, saltats: un.size - nous.length };
}
function finestraGwido(X, torna) {
  const { d, tanca } = dialeg(`<div class="avis-cos"><h2>Copia les avaluacions del Gwido</h2>
    <ol class="cfg-passos"><li>Arrossegau aquest botó a la barra d'adreces d'interès: <a class="btn btn-sm btn-ghost" data-marcador href="#">Copia avaluacions</a></li><li>Obriu el Gwido amb la sessió iniciada i clicau-lo. Baixa un fitxer; no hi canvia res.</li><li>Triau aquí el fitxer.</li></ol>
    <p class="muted">Es copien els informes de cada període d'aquest curs, amb totes les notes i els comentaris. El que ja s'hagi avaluat a l'app no es toca.</p><input type="file" accept=".json" hidden data-f></div>
    <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Tanca</button><button type="button" class="btn" data-tria>Tria el fitxer…</button></div>`);
  $('[data-marcador]', d).href = codiMarcadorAvaluacio(); $('[data-marcador]', d).onclick = e => e.preventDefault();
  const f = $('[data-f]', d), b = $('[data-tria]', d);
  b.onclick = () => f.click();
  f.onchange = async () => {
    b.disabled = true;
    try { const r = await importaAvaluacions(JSON.parse(await f.files[0].text()), t => { b.textContent = 'Desant ' + t; }); tanca(); toast(`${n1(r.informes, 'informe copiat', 'informes copiats')}`); torna(); }
    catch (e) { tanca(); avisa('No s\'ha pogut copiar: ' + (e.message || e)); }
  };
}

// ---------- Actes ----------
// Les classes d'instrument van totes a la mateixa columna; la resta, una per assignatura
const COL_INSTRUMENT = 'Instrument';
function construeixActa(X, p, programa, files) {
  const R = new Map(files.map(f => [f.grups[0], f])), cols = new Map(), perA = new Map();
  for (const g of Object.values(X.M.grups).filter(x => sAvalua(X, x) && delPeriode(p, x))) for (const m of g.membres) {
    const a = X.M.alumnes[m.id]; if (!a) continue;
    if (programa && !a.grups.some(x => X.M.grups[x]?.programa === programa && !X.M.grups[x].permanent) && g.programa !== programa) continue;
    if (programa && g.programa !== programa && g.programa !== 'Agrupacions') continue;
    const f = R.get(g.id), r = f?.resum?.[m.id], nivell = f?.nivells?.[m.id] || g.nivell || '', model = modelDe(X.C, assigDe(X, g), nivell) || modelDe(X.C, assigDe(X, g), '1');
    const curta = assigCurta(g.assignatura), instr = /instrument individual|bateria/i.test(model?.codi || ''), col = instr ? COL_INSTRUMENT : curta;
    cols.set(col, (cols.get(col) || 0) + 1);
    if (!perA.has(m.id)) perA.set(m.id, { id: m.id, nom: m.nom, notes: {} });
    const t = r?.c ? (r.nota == null ? 'Avaluat' : textNota(r.nota, r.dec)) : r?.ini ? 'incomplet' : '';
    const v = instr ? `${curta}${destria('', nivell).nivell ? ' ' + destria('', nivell).nivell : ''}${t ? ': ' + t : ''}` : t || '—';
    (perA.get(m.id).notes[col] ||= []).push(v);
  }
  const files2 = [...perA.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  return { cols: [...cols].sort((a, b) => (b[0] === COL_INSTRUMENT) - (a[0] === COL_INSTRUMENT) || b[1] - a[1]).map(c => c[0]), files: files2.map(x => ({ ...x, notes: Object.fromEntries(Object.entries(x.notes).map(([k, v]) => [k, v.join(' · ')])) })) };
}
async function vistaActes(el, X, torna) {
  const l = (await magatzem.resums('acta|')).map(f => ({ ...f.cap, clau: f.clau })).sort((a, b) => b.creat.localeCompare(a.creat));
  el.innerHTML = quadreBloc('Actes d\'avaluació', l.length ? `<div class="table-wrap"><table class="av-taula"><thead><tr><th>Avaluació de</th><th>Període</th><th>Curs</th><th>Creada</th><th class="num">Alumnes</th><th data-accions></th></tr></thead><tbody>${l.map(x => { const k = deClau(x.clau);
    return `<tr><td data-t="Avaluació de"><a class="lk" href="${h('acta', k.pid, k.id)}"><strong>${esc(x.de)}</strong></a></td><td data-t="Període">${esc(x.nomPeriode)}</td><td data-t="Curs">${esc(x.curs)}</td><td data-t="Creada">${dataCurta(x.creat)}</td><td class="num" data-t="Alumnes">${x.n}</td><td class="av-accions"><button type="button" class="btn btn-sm btn-danger" data-esborra="${esc(x.clau)}">Elimina</button></td></tr>`; }).join('')}</tbody></table></div>`
    : '<p class="muted">Encara no hi ha cap acta. Una acta recull la nota final de cada alumne en cada assignatura, per signar-la a la junta d\'avaluació.</p>', { dreta: '<button type="button" class="btn btn-sm" data-nova>+ Nova acta</button>' });
  el.onclick = async e => {
    if (e.target.closest('[data-nova]')) return novaActa(X, torna);
    const b = e.target.closest('[data-esborra]');
    if (b && await confirma('S\'eliminarà aquesta acta. Les notes no es toquen.', { ok: 'Elimina', perill: true })) { try { await magatzem.esborra([b.dataset.esborra]); torna(); } catch (err) { avisa(err.message); } }
  };
}
async function novaActa(X) {
  const progs = [...new Set(Object.values(X.M.grups).filter(g => sAvalua(X, g)).map(g => g.programa))].filter(p => p !== 'Agrupacions').sort((a, b) => ORDRE_PROGRAMES.indexOf(a) - ORDRE_PROGRAMES.indexOf(b));
  const { d, tanca } = dialeg(`<form method="dialog"><div class="avis-cos"><h2>Nova acta</h2><div class="stack" style="gap:12px"><label class="avis-camp">Període<select data-p>${X.periodes.map(p => `<option value="${esc(p.id)}" ${p.id === X.p.id ? 'selected' : ''}>${esc(p.nom)}</option>`).join('')}</select></label>
    <label class="avis-camp">Avaluació de<select data-de>${progs.map(p => `<option>${esc(p)}</option>`).join('')}<option value="">Tot el centre</option></select></label><label class="avis-camp">Data de la junta<input type="date" data-junta value="${esc(X.p.junta || isoDia(new Date()))}"></label></div></div>
    <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn" data-si>Crea l'acta</button></div></form>`);
  $('[data-p]', d).onchange = e => { const p = X.periodes.find(x => x.id === e.target.value); if (p.junta) $('[data-junta]', d).value = p.junta; };
  $('form', d).onsubmit = async e => {
    e.preventDefault(); $('[data-si]', d).disabled = true;
    const p = X.periodes.find(x => x.id === $('[data-p]', d).value), de = $('[data-de]', d).value, id = Date.now().toString(36);
    try {
      const acta = construeixActa(X, p, de, await magatzem.resums(`av|${p.id}|`));
      await magatzem.desa([filaActa(p, id, { de: de || 'Tot el centre', creat: isoDia(new Date()), junta: $('[data-junta]', d).value, n: acta.files.length }, acta)]);
      tanca(); location.hash = h('acta', p.id, id);
    } catch (err) { tanca(); avisa('No s\'ha pogut crear: ' + (err.message || err)); }
  };
}
async function vistaActa(el, X, clau) {
  const f = await magatzem.un(clau), centre = await dades('centre');
  if (!f) { el.innerHTML = `<a class="torna" href="${h('actes')}">Torna a les actes</a><div class="card empty"><h2>Aquesta acta ja no existeix</h2></div>`; return; }
  const { cols, files } = f.acta, cap = f.cap;
  const taula = `<table data-no-ordena class="acta-taula"><thead><tr><th>Alumne/a</th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${files.map(x => `<tr><td>${esc(x.nom)}</td>${cols.map(c => `<td>${esc(x.notes[c] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  el.innerHTML = `<a class="torna" href="${h('actes')}">Torna a les actes</a><div class="av-eines"><h2 class="av-nom-inf">${esc(cap.de)} · ${esc(cap.nomPeriode)}</h2><span class="muted">${n1(files.length, 'alumne', 'alumnes')}${cap.junta ? ` · junta del ${dataCurta(cap.junta)}` : ''}</span><span class="av-buit"></span><span class="av-botons"><button type="button" class="btn btn-ghost" data-csv>Baixa per a Excel</button><button type="button" class="btn" data-imp>Imprimeix o desa en PDF</button></span></div>
    <div class="card av-acta"><div class="table-wrap">${taula}</div></div>`;
  $('[data-csv]', el).onclick = () => descarrega(`acta-${normalitza(cap.de).replace(/\W+/g, '-')}-${normalitza(cap.nomPeriode).replace(/\W+/g, '-')}.csv`, escriuCSV([['Alumne/a', ...cols], ...files.map(x => [x.nom, ...cols.map(c => x.notes[c] || '')])]), 'text/csv');
  $('[data-imp]', el).onclick = () => imprimeix(`<article class="inf acta"><header><img src="${esc(centre.logo || 'img/logo.png')}" alt=""><div><strong>${esc(centre.nom)}</strong><span>Curs ${esc(cap.curs)}</span></div><div class="inf-dreta"><strong>Acta d'avaluació</strong><span>${esc(cap.de)} · ${esc(cap.nomPeriode)}</span></div></header>
    ${taula}<p class="acta-peu">${cap.junta ? `Junta d'avaluació del ${esc(dataLlarga(cap.junta))}.` : ''}</p><div class="acta-firmes"><span>El/la secretari/ària</span><span>Vist i plau, la direcció</span></div></article>`, `Acta ${cap.de} ${cap.nomPeriode} ${cap.curs}`, { apaisat: true });
}

// ---------- A altres pantalles ----------
// Fitxa de l'alumne: les notes finals de cada període
export async function seccioAvaluacio(el, id, programa) {
  try {
    const [C, centre, M] = await Promise.all([carregaConfig(), dades('centre'), carregaModel()]), P = periodesDe(centre).filter(p => p.curs === centre.curs.nom);
    const a = M?.alumnes[id]; if (!a) return;
    const X = { C, M }, files = (await magatzem.resums('av|')).filter(f => a.grups.includes(f.grups[0]));
    const grups = a.grups.map(g => M.grups[g]).filter(g => g && sAvalua(X, g)), amb = P.filter(p => files.some(f => deClau(f.clau).pid === p.id && f.resum?.[id]?.ini));
    if (!grups.length || !el.isConnected) return;
    const actual = periodeActual(P), mostra = amb.length ? amb : actual ? [actual] : [];
    el.innerHTML = quadreBloc('Avaluació', amb.length ? `<div class="table-wrap"><table class="av-fitxa" data-no-ordena><thead><tr><th>Assignatura</th>${mostra.map(p => `<th><a class="lk" href="${h('alumne', p.id, id)}">${esc(p.nom)}</a></th>`).join('')}</tr></thead><tbody>${grups.map(g => `<tr><td>${esc(assigCurta(g.assignatura))}</td>${mostra.map(p => { const r = files.find(f => f.clau === clauAv(p.id, g.id))?.resum?.[id];
      return `<td>${r?.nota != null ? notaBox(r.nota, r.dec, 'petita') : r?.c ? '<span class="pill ok">Avaluat</span>' : '<span class="muted">—</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Encara no té cap nota aquest curs.</p>', { programa, dreta: actual ? `<a href="${h('alumne', (amb.at(-1) || actual).id, id)}">Veure-ho tot</a>` : '' });
  } catch (e) { console.warn('Avaluació:', e); }
}
// Inici del professorat: només quan hi ha un període obert
export async function avisAvaluacio() {
  const centre = await dades('centre'), p = periodesDe(centre).find(x => obert(x));
  return p ? `<a class="card av-avis" href="#/avaluacio"><span><strong>Avaluació oberta: ${esc(p.nom)}</strong><small>Podeu posar les notes fins al ${dataCurta(p.fi)}</small></span><span class="btn btn-sm">Avalua</span></a>` : '';
}
