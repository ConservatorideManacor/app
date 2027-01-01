import { $, $$, esc, dades, modal, toast, avisa, isoDia, dataLocal, de, MESOS, normalitza, store, descarrega, escriuCSV, ORDRE_PROGRAMES } from './util.js';
import { carregaModel } from './horaris.js';
import { ambServidor, perfil, acces, continuitatServidor } from './servidor.js';
import { totAlumnat, etiquetaPrograma, programaCurt } from './fitxaalumne.js';
import { finestraCorreu } from './accionsalumnat.js';
import { desaBloc } from './configuracio.js';
import { vistaNova, vistaPlaces } from './preinscripcionova.js';

/* Preinscripció: qui continua el curs que ve
 * ---------------------------------------------------------------
 * Entre les dates que posa l'equip directiu, l'alumnat i les famílies veuen a l'Inici la pregunta
 * «Tens intenció de continuar al curs següent?». L'equip directiu veu qui ha contestat i hi pot posar
 * la resposta de qui telefona o ve en persona. No canvia res del curs actual.
 *
 * Les dates són al bloc «preinscripcio» de la configuració: { curs, des, fins }. Cada resposta és una fila
 * nova de «previstes» (js/servidor.js, continuitatServidor): val la darrera, i així es pot desfer.
 */
const RESPOSTES = { si: 'Sí', no: 'No', dubte: 'Encara no ho sé' };
const CURT = { si: 'Sí', no: 'No', dubte: 'No ho sap' };
// De moment només ho veu l'equip directiu (Miquel Àngel, 1/1/2027). Amb false, la pregunta surt a les famílies entre les dates posades.
const NOMES_ADMINS = true;
const PREGUNTA = 'Tens intenció de continuar al curs següent?';

const local = {
  tots: async () => store.get('continuitat', []),
  async desa(x) { store.set('continuitat', [...store.get('continuitat', []), x]); },
};
const magatzem = ambServidor ? continuitatServidor : local;
const cursSeguent = c => String(c || '').replace(/\d{4}/g, a => +a + 1);
export const clau = x => x.id || 'app:' + x.reg?.id;
const dia = iso => { const d = dataLocal(iso); return `${d.getDate()} ${de(MESOS[d.getMonth()])}`; };
const curta = iso => { const d = new Date(iso); return `${d.getDate()}/${d.getMonth() + 1}`; };
const avui = () => isoDia(new Date());
const oberta = c => !!(c?.des && c.fins && c.des <= avui() && avui() <= c.fins);
const configuracio = async () => (await dades('preinscripcio').catch(() => null)) || {};

// La darrera resposta de cada alumne per a un curs
function darreres(files, curs) {
  const m = new Map();
  for (const f of files) if (f.curs === curs) m.set(f.alumneId, f);
  for (const [k, f] of m) if (!f.resposta) m.delete(k);
  return m;
}

// ---------- La pregunta, a l'Inici de l'alumnat i les famílies ----------
function targeta(nom, curs, r, edita) {
  const cap = `<div class="pre-cap"><strong>${esc(nom)}</strong><span>Curs ${esc(curs)}</span></div>`;
  if (r && !edita) return `${cap}<p class="pre-feta">${r.resposta === 'dubte' ? 'Has contestat que encara no ho saps.' : `Has contestat que <strong>${r.resposta === 'si' ? 'sí' : 'no'}</strong> que continuaràs.`}</p>
    ${r.comentari ? `<p class="muted">«${esc(r.comentari)}»</p>` : ''}
    <div class="pre-peu"><button type="button" class="btn btn-ghost" data-canvia>Canvia la resposta</button>${r.comentari ? '' : '<button type="button" class="btn btn-ghost" data-comenta>Afegeix un comentari</button>'}</div>`;
  return `${cap}<h2>${PREGUNTA}</h2><div class="pre-botons">${Object.entries(RESPOSTES).map(([k, t]) => `<button type="button" class="btn btn-ghost" data-resposta="${k}">${t}</button>`).join('')}</div>`;
}
function posaTargeta(el, { nom, curs, resposta = null, peu = '', desa }) {
  let r = resposta, edita = false;
  const pinta = () => {
    el.innerHTML = targeta(nom, curs, r, edita) + (peu ? `<p class="muted pre-nota">${peu}</p>` : '');
    $$('[data-resposta]', el).forEach(b => b.onclick = async () => {
      $$('button', el).forEach(x => { x.disabled = true; });
      const nova = { resposta: b.dataset.resposta, comentari: r?.comentari || '' };
      try { await desa(nova); } catch (e) { avisa(`No s'ha pogut enviar la resposta: ${e.message}`); pinta(); return; }
      r = nova; edita = false; pinta(); toast('Resposta enviada');
    });
    const c = $('[data-canvia]', el), m = $('[data-comenta]', el);
    if (c) c.onclick = () => { edita = true; pinta(); $('[data-resposta]', el).focus(); };
    if (m) m.onclick = () => {
      $('.pre-peu', el).outerHTML = `<form class="pre-form"><label>Comentari<textarea name="t" rows="3" maxlength="500" placeholder="P. ex.: m'agradaria canviar d'instrument"></textarea></label>
        <div class="pre-peu"><button class="btn">Envia</button><button type="button" class="btn btn-ghost" data-no>Cancel·la</button></div></form>`;
      const f = $('.pre-form', el);
      f.t.focus();
      $('[data-no]', f).onclick = pinta;
      f.onsubmit = async e => {
        e.preventDefault();
        const comentari = f.t.value.trim(), b = $('button', f);
        if (!comentari) return f.t.focus();
        b.disabled = true;
        const nova = { ...r, comentari };
        try { await desa(nova); } catch (err) { b.disabled = false; avisa(`No s'ha pogut enviar: ${err.message}`); return; }
        r = nova; pinta(); toast('Comentari enviat');
      };
    };
  };
  pinta();
}
const peuTargeta = C => `Pots canviar la resposta fins al ${dia(C.fins)}. Això no és la matrícula.`;

export async function avisContinuitat(main, P) {
  if (NOMES_ADMINS) return;
  const C = await configuracio();
  if (!oberta(C)) return;
  const M = await carregaModel().catch(() => null);
  const ids = (P.alumneIds || []).filter(id => M?.alumnes[id]);
  const cap = $('.page-head', main);
  if (!ids.length || !cap) return;
  const R = darreres(await magatzem.tots(), C.curs);
  const caixa = document.createElement('div');
  caixa.className = 'pre-avis';
  for (const id of ids) {
    const el = document.createElement('section');
    el.className = 'card pre-targeta';
    posaTargeta(el, { nom: M.alumnes[id].nom, curs: C.curs, resposta: R.get(id), peu: peuTargeta(C),
      desa: x => magatzem.desa({ alumneId: id, curs: C.curs, ...x, origen: 'familia', per: P.nom || '', quan: new Date().toISOString() }) });
    caixa.append(el);
  }
  // Si mentrestant ha anat a una altra pàgina, no s'hi posa res
  if (cap.isConnected) cap.after(caixa);
}

// ---------- El curs que li tocaria ----------
/* Orientatiu: surt de la matrícula feta a l'app o, si no en té, del número dels grups (Llenguatge musical 2A, Harmonia 1…).
 * Si no se sap segur, no es posa res. */
const ord = n => n + ({ 1: 'r', 2: 'n', 3: 'r', 4: 't' }[n] || 'è');
export function cursActual(x, p) {
  const deMat = parseInt(x.cursDe[p], 10);
  if (deMat) return deMat;
  const noms = x.grups.filter(g => g.permanent && g.programa === p).map(g => g.mostra || '');
  const n = re => Math.max(0, ...noms.map(t => +(re.exec(t)?.[1] || 0)));
  if (p === 'Ensenyaments professionals') {
    // El pla d'estudis: llenguatge a 1r i 2n, harmonia a 3r i 4t, fonaments de la composició a 5è i 6è
    const f = n(/^Fonaments\D*(\d)/i), h = n(/^Harmonia\D*(\d)/i);
    return f ? f + 4 : h ? h + 2 : n(/^Llenguatge musical (\d)/i);
  }
  if (p === 'Dansa elemental') return n(/ (\d)[A-Z]?$/);
  if (p === 'Sensibilització') return n(/(\d) anys/);
  return n(/^Llenguatge musical (\d)/i);
}
// Qui fa més d'un ensenyament: el del primer que en tingui (un alumne de PEI surt també a Professionals)
export const tocaria = x => x.programes.reduce((t, p) => t || seguent(x, p), '');
function seguent(x, p) {
  const c = cursActual(x, p);
  if (!c) return '';
  if (p === 'Sensibilització') return c === 4 ? '5 anys' : c === 5 ? "1r d'iniciació" : '';
  const [max, nom] = { 'Iniciació': [2, "d'iniciació"], 'Ensenyaments elementals': [4, "d'elementals"], 'PEI': [2, 'de PEI'], 'Ensenyaments professionals': [6, 'de professionals'], 'Dansa elemental': [2, 'de dansa elemental'] }[p] || [];
  return !max || c > max ? '' : c === max ? `Acaba ${nom.replace(/^d'|^de /, '')}` : `${ord(c + 1)} ${nom}`;
}

// ---------- Equip directiu ----------
const TANDA = 100;
let filtre = { estat: '', programa: '', q: '', acces: false }, quants = TANDA;

const PESTANYES = { '': 'Qui continua', nova: 'Gent nova', places: 'Places' };
export async function vistaPreinscripcio(main) {
  main.onclick = null;
  const pestanya = location.hash.split('/')[2] || '';
  const tabs = `<nav class="pestanyes-seccio" aria-label="Preinscripció">${Object.entries(PESTANYES).map(([k, t]) => `<a href="#/preinscripcio${k ? '/' + k : ''}" ${k === pestanya ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
  const [C, centre, M, P] = await Promise.all([configuracio(), dades('centre'), carregaModel().catch(() => null), perfil().catch(() => null)]);
  const curs = C.curs || cursSeguent(centre.curs.nom);
  let llista, files;
  try { [llista, files] = await Promise.all([totAlumnat(M), magatzem.tots()]); }
  catch (e) { main.innerHTML = `<div class="page-head"><div><h1>Preinscripció</h1></div></div><div class="card empty"><h2>No s'han pogut llegir les dades</h2><p>${esc(e.message || String(e))}</p></div>`; return; }
  llista = llista.filter(x => !x.baixa);
  if (pestanya === 'nova' || pestanya === 'places') {
    main.innerHTML = `<div class="page-head"><div><h1>Preinscripció</h1><p>Curs ${esc(curs)}. De moment això només ho veu l'equip directiu.</p></div></div>${tabs}<div data-pre></div>`;
    const X = { C, curs, llista, P, R: darreres(files, curs), places: { ...C.places } };
    try { await (pestanya === 'nova' ? vistaNova : vistaPlaces)($('[data-pre]', main), X); }
    catch (e) { console.error(e); $('[data-pre]', main).innerHTML = `<div class="card empty"><h2>No s'han pogut llegir les dades</h2><p>${esc(e.message || String(e))}</p></div>`; }
    return;
  }
  const usuaris = ambServidor ? await acces.tots().catch(() => null) : null;
  const ambAcces = usuaris && new Set(usuaris.filter(u => u.rol === 'alumne').flatMap(u => u.alumne_ids || []));
  const senseAcces = x => !!ambAcces && !ambAcces.has(x.id);
  const nSense = llista.filter(senseAcces).length;
  if (!nSense) filtre.acces = false;
  const progs = [...new Set(llista.flatMap(x => x.programes))].sort((a, b) => (ORDRE_PROGRAMES.indexOf(a) + 1 || 99) - (ORDRE_PROGRAMES.indexOf(b) + 1 || 99));
  if (!progs.includes(filtre.programa)) filtre.programa = '';
  let R = darreres(files, curs);
  const estatDe = x => R.get(clau(x))?.resposta || 'falta';

  const estatPregunta = NOMES_ADMINS ? ['', 'De moment això només ho veu l\'equip directiu. Les famílies no veuen cap pregunta.']
    : oberta(C) ? ['ok', `Les famílies ja veuen la pregunta. Poden contestar fins al ${dia(C.fins)}.`]
    : C.des && avui() < C.des ? ['', `Les famílies veuran la pregunta del ${dia(C.des)} al ${dia(C.fins)}.`]
    : C.des ? ['', `La pregunta es va tancar el ${dia(C.fins)}. Encara podeu posar respostes des d'aquí.`]
    : ['', 'Les famílies encara no veuen la pregunta: falta posar-hi les dates.'];
  main.innerHTML = `<div class="page-head"><div><h1>Preinscripció</h1><p>Curs ${esc(curs)}: qui continua i qui no. <span data-fets></span></p></div>
      <div class="hg-accions"><button type="button" class="btn btn-ghost" data-mostra>${NOMES_ADMINS ? 'Com la veurien' : 'Com la veuen'}</button>${NOMES_ADMINS ? '' : `<button type="button" class="btn" data-dates>${C.des ? 'Canvia les dates' : 'Posa les dates'}</button>`}</div></div>
    ${tabs}<p class="note${estatPregunta[0] ? ' ' + estatPregunta[0] : ''}">${esc(estatPregunta[1])}</p>
    ${nSense && !NOMES_ADMINS ? `<p class="note">${nSense === llista.length ? 'Encara no hi ha cap alumne ni família amb accés a l\'app: ningú no podrà contestar.' : nSense === 1 ? '1 alumne no té accés a l\'app i no podrà contestar.' : `${nSense} alumnes no tenen accés a l'app i no podran contestar.`} Donau-los-en a <a href="#/usuaris">Accessos</a> o posau aquí la resposta.</p>` : ''}
    <div class="chips pre-estats" role="group" aria-label="Resposta"></div>
    <div class="pre-eines"><label>Cerca<input type="search" data-q value="${esc(filtre.q)}" placeholder="Nom de l'alumne"></label>
      <label>Ensenyament<select data-p><option value="">Tots</option>${progs.map(p => `<option ${p === filtre.programa ? 'selected' : ''} value="${esc(p)}">${esc(programaCurt(p))}</option>`).join('')}</select></label>
      ${nSense && nSense < llista.length ? `<label class="chk"><input type="checkbox" data-acces ${filtre.acces ? 'checked' : ''}> Només sense accés a l'app</label>` : ''}
      <div class="al-botons"><button type="button" class="btn btn-ghost" data-correu>Correu</button><button type="button" class="btn btn-ghost" data-csv>Descarrega</button></div></div>
    <div data-taula></div>
    <details class="filtres"><summary>Resum per ensenyament</summary><div data-resum></div></details>`;

  const base = () => { const q = normalitza(filtre.q).trim(); return llista.filter(x => (!filtre.programa || x.programes.includes(filtre.programa)) && (!filtre.acces || senseAcces(x)) && (!q || normalitza(x.nom).includes(q))); };
  const visibles = () => base().filter(x => !filtre.estat || estatDe(x) === filtre.estat);
  const ESTATS = { '': 'Tots', si: 'Continuen', no: 'No continuen', dubte: 'No ho saben', falta: 'Sense resposta' };
  const cella = x => {
    const r = R.get(clau(x));
    return `<div class="seg seg-sm" role="group" aria-label="Resposta de ${esc(x.nom)}">${Object.entries(CURT).map(([k, t]) => `<button type="button" data-posa="${k}" aria-pressed="${r?.resposta === k}">${t}</button>`).join('')}</div>
      ${r ? `<small>${esc([r.origen === 'familia' ? 'Des de l\'app' : r.per, curta(r.quan)].filter(Boolean).join(' · '))}${r.comentari ? `<br>«${esc(r.comentari)}»` : ''}</small>` : ''}`;
  };
  const pinta = () => {
    const b = base(), v = visibles(), t = v.slice(0, quants);
    $('[data-fets]', main).textContent = `Han contestat ${R.size ? llista.filter(x => R.has(clau(x))).length : 0} de ${llista.length}.`;
    $('.pre-estats', main).innerHTML = Object.entries(ESTATS).map(([k, n]) => `<button type="button" class="chip${k === filtre.estat ? ' actiu' : ''}" data-estat="${k}" aria-pressed="${k === filtre.estat}">${n} <small>${k ? b.filter(x => estatDe(x) === k).length : b.length}</small></button>`).join('');
    $('[data-taula]', main).innerHTML = !v.length ? '<div class="card empty"><h2>Cap alumne amb aquests filtres</h2></div>'
      : `<div class="card al-llista"><table class="taula-fitxes pre-taula"><thead><tr><th>Nom</th><th>Ensenyament</th><th>Li tocaria</th><th>Continua?</th></tr></thead><tbody>${t.map(x => { const c = tocaria(x); return `<tr data-k="${esc(clau(x))}">
        <td><a class="lk" href="${x.href}"><strong>${esc(x.nom)}</strong></a></td><td>${x.programes.map(p => etiquetaPrograma(p, x.cursDe[p])).join(' ') || '<span class="muted">—</span>'}</td>
        <td data-buit="${c ? '' : 1}">${c ? esc(c) : '<span class="muted">—</span>'}</td><td class="pre-resposta">${cella(x)}</td></tr>`; }).join('')}</tbody></table></div>
      ${v.length > t.length ? `<p class="al-mes"><button type="button" class="btn btn-ghost" data-mes>Mostra'n més</button><small class="muted">${t.length} de ${v.length}</small></p>` : ''}`;
    const fila = (nom, l) => `<tr><td>${nom}</td><td class="num"><strong>${l.length}</strong></td>${['si', 'no', 'dubte', 'falta'].map(k => `<td class="num">${l.filter(x => estatDe(x) === k).length || '<span class="muted">·</span>'}</td>`).join('')}</tr>`;
    $('[data-resum]', main).innerHTML = `<div class="card"><div class="table-wrap"><table><thead><tr><th>Ensenyament</th><th class="num">Alumnes</th><th class="num">Continuen</th><th class="num">No continuen</th><th class="num">No ho saben</th><th class="num">Sense resposta</th></tr></thead><tbody>
      ${progs.map(p => fila(esc(programaCurt(p)), llista.filter(x => x.programes.includes(p)))).join('')}</tbody></table></div><p class="muted">Qui fa més d'un ensenyament compta a cada un.</p></div>`;
  };
  // Posar o llevar una resposta en nom de la família
  const posa = async (x, resposta, comentari) => {
    const f = { alumneId: clau(x), curs, resposta, comentari, origen: 'centre', per: P?.nom || '', quan: new Date().toISOString() };
    await magatzem.desa(f);
    files.push(f); R = darreres(files, curs);
  };
  main.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.estat != null) { filtre.estat = t.dataset.estat; quants = TANDA; return pinta(); }
    if (t.hasAttribute('data-mes')) { quants += TANDA; return pinta(); }
    if (t.hasAttribute('data-correu')) return finestraCorreu(visibles());
    if (t.hasAttribute('data-csv')) return descarrega(`preinscripcio-${curs}.csv`, escriuCSV([['Alumne', 'Ensenyament', 'Li tocaria', 'Continua', 'Comentari', 'Data', 'Qui ho ha posat'],
      ...visibles().map(x => { const r = R.get(clau(x)); return [x.nom, x.programes.join(', '), tocaria(x), r ? CURT[r.resposta] : '', r?.comentari || '', r ? isoDia(new Date(r.quan)) : '', r ? (r.origen === 'familia' ? 'Alumne o família' : r.per) : '']; })]), 'text/csv');
    if (t.hasAttribute('data-dates')) return finestraDates(C, curs, () => vistaPreinscripcio(main));
    if (t.hasAttribute('data-mostra')) return modal('<p class="muted">Així ' + (NOMES_ADMINS ? 'sortiria' : 'surt') + ' a l\'Inici de l\'alumnat i les famílies. És una mostra: no es desa res.</p><section class="card pre-targeta" data-prova></section><div class="actions"><button type="button" class="btn btn-ghost" data-close>Tanca</button></div>',
      d => posaTargeta($('[data-prova]', d), { nom: 'Nom de l\'alumne', curs, peu: C.fins ? peuTargeta(C) : 'Això no és la matrícula.', desa: async () => {} }));
    if (t.dataset.posa) {
      const k = t.closest('tr').dataset.k, x = llista.find(y => clau(y) === k), abans = R.get(k), nova = abans?.resposta === t.dataset.posa ? '' : t.dataset.posa;
      const tecla = t.dataset.posa;
      $$('button', t.parentElement).forEach(b => { b.disabled = true; });
      const torna = () => { pinta(); $(`tr[data-k="${CSS.escape(k)}"] [data-posa="${tecla}"]`, main)?.focus({ preventScroll: true }); };
      try { await posa(x, nova, nova ? abans?.comentari || '' : ''); } catch (err) { avisa(`No s'ha pogut desar: ${err.message}`); return torna(); }
      torna();
      toast(nova ? `${x.nom}: ${CURT[nova].toLowerCase()}` : `${x.nom}: sense resposta`, { accio: 'Desfés', fn: async () => {
        // Es torna a posar tal com era, amb qui ho havia dit i quan
        const f = { ...(abans || { alumneId: k, curs, resposta: '', quan: new Date().toISOString() }) };
        try { await magatzem.desa(f); } catch (err) { return avisa(`No s'ha pogut desfer: ${err.message}`); }
        files.push(f); R = darreres(files, curs); if ($('.pre-estats', main)) pinta();
      } });
    }
  };
  $('[data-q]', main).oninput = e => { filtre.q = e.target.value; quants = TANDA; pinta(); };
  $('[data-p]', main).onchange = e => { filtre.programa = e.target.value; quants = TANDA; pinta(); };
  const a = $('[data-acces]', main);
  if (a) a.onchange = () => { filtre.acces = a.checked; quants = TANDA; pinta(); };
  pinta();
}

// Les dates que proposa: les de «Confirmació de plaça» del calendari del centre
async function datesCalendari(curs) {
  const d = await dades('esdeveniments').catch(() => null);
  const e = (d?.esdeveniments || (Array.isArray(d) ? d : [])).find(x => /confirmaci[oó] de pla[cç]a/i.test(x.titol) && x.titol.includes(curs));
  if (!e) return {};
  const fi = dataLocal(e.fi || e.inici);
  if (e.totElDia && e.fi > e.inici) fi.setDate(fi.getDate() - 1); // al calendari, el final és l'endemà
  return { des: e.inici.slice(0, 10), fins: isoDia(fi) };
}
async function finestraDates(C, curs, fet) {
  const cal = C.des ? {} : await datesCalendari(curs);
  modal(`<h2>Quan surt la pregunta</h2><p class="muted">Entre aquests dies, l'alumnat i les famílies la veuran a l'Inici de l'app.${cal.des ? ' Les dates proposades són les de «Confirmació de plaça» del calendari.' : ''}</p>
    <form class="form" data-f><label>Des del<input type="date" name="des" required value="${esc(C.des || cal.des || '')}"></label><label>Fins al<input type="date" name="fins" required value="${esc(C.fins || cal.fins || '')}"></label>
    <div class="actions">${C.des ? '<button type="button" class="btn btn-ghost" data-lleva>No la mostris</button>' : ''}<button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Desa</button></div></form>`, dlg => {
    const f = $('[data-f]', dlg);
    const ok = () => f.fins.setCustomValidity(f.des.value && f.fins.value && f.fins.value < f.des.value ? 'Ha de ser igual o posterior al primer dia.' : '');
    f.oninput = ok;
    const desa = async x => {
      try { await desaBloc('preinscripcio', x); } catch (e) { avisa(`No s'ha pogut desar: ${e.message}`); return; }
      dlg.close(); toast('Desat'); fet();
    };
    f.onsubmit = e => { e.preventDefault(); desa({ ...C, curs, des: f.des.value, fins: f.fins.value }); };
    const l = $('[data-lleva]', dlg);
    if (l) l.onclick = () => { const { des, fins, ...resta } = C; desa({ ...resta, curs }); };
  });
}
