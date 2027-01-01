import { $, $$, esc, dades, modal, toast, avisa, confirma, isoDia, normalitza, store, descarrega, escriuCSV, nomPropi, ORDRE_PROGRAMES } from './util.js';
import { assigCurta } from './horaris.js';
import { ambServidor, sollicitudsServidor } from './servidor.js';
import { etiquetaPrograma, programaCurt, anys } from './fitxaalumne.js';
import { desaBloc } from './configuracio.js';
import { cursActual, tocaria, clau } from './preinscripcio.js';

/* Preinscripció: gent nova i places (només l'equip directiu)
 * ---------------------------------------------------------------
 * Cada sol·licitud du fins a tres opcions per ordre de preferència. Una opció és un ensenyament i, segons quin sigui,
 * l'instrument o el curs: les places es compten així. Lliures = places − alumnes que han dit que continuen − places donades.
 * Les places són al bloc «preinscripcio» de la configuració: { places: { 'Programa|detall': n } }.
 */
const AMB_INSTRUMENT = ['Ensenyaments elementals', 'PEI', 'Ensenyaments professionals', 'Música a mida', 'Música a mida adults'];
const CURSOS = { 'Sensibilització': ['4 anys', '5 anys'], 'Iniciació': ['1r', '2n'], 'Dansa elemental': ['1r', '2n'] };
const DARRER = { 'Iniciació': 2, 'Dansa elemental': 2, 'PEI': 2, 'Ensenyaments elementals': 4, 'Ensenyaments professionals': 6 };
const ESTATS = { pendent: 'Per assignar', placa: 'Amb plaça', espera: 'Llista d\'espera', renuncia: 'Renuncien' };
const k = o => `${o.programa}|${o.detall || ''}`;
const deK = t => { const [programa, detall] = t.split('|'); return { programa, detall }; };
const nomOpcio = o => [programaCurt(o.programa), o.detall].filter(Boolean).join(' · ');
const nomDe = s => `${s.nom} ${s.llinatges}`.trim();

const local = {
  tots: async () => store.get('sollicituds', []),
  async desa(x) { store.set('sollicituds', [...store.get('sollicituds', []), x]); },
  async esborra(id) { store.set('sollicituds', store.get('sollicituds', []).filter(x => x.id !== id)); },
};
export const sollicituds = ambServidor ? sollicitudsServidor : local;
// La darrera versió de cada sol·licitud d'un curs, per ordre de llista: més punts primer i, si no, qui va arribar abans
export const vigents = (files, curs) => [...new Map(files.map(f => [f.id, f])).values()].filter(f => f.curs === curs)
  .sort((a, b) => (b.punts ?? -1) - (a.punts ?? -1) || a.creat.localeCompare(b.creat));

const detallsDe = (p, instruments) => CURSOS[p] || (AMB_INSTRUMENT.includes(p) ? instruments : []);
async function cataleg(llista) {
  const esp = await dades('especialitats');
  const instruments = esp.especialitats.filter(e => !['teorica', 'conjunt', 'dansa'].includes(e.departament)).map(e => e.nom);
  const usats = new Set(llista.flatMap(x => x.programes));
  return { instruments, programes: ORDRE_PROGRAMES.filter(p => p !== 'Agrupacions' && !nomPropi(p) && p !== 'Activitats puntuals' && (usats.has(p) || CURSOS[p] || AMB_INSTRUMENT.includes(p))) };
}

// ---------- Ocupació: on és cada alumne enguany i on seria el curs que ve ----------
function llocs(x, C, seguent) {
  // A PEI, la classe d'instrument és la de professionals: compta una sola vegada, a PEI
  const pei = x.programes.includes('PEI'), out = [];
  for (const p of x.programes) {
    if (!C.programes.includes(p) || (pei && p === 'Ensenyaments professionals')) continue;
    const c = cursActual(x, p);
    if (CURSOS[p]) {
      const i = p === 'Sensibilització' ? c - 4 : c - 1;
      if (!c) out.push({ programa: p, detall: '' });
      else if (!seguent) out.push({ programa: p, detall: CURSOS[p][i] || '' });
      else if (CURSOS[p][i + 1]) out.push({ programa: p, detall: CURSOS[p][i + 1] });
      else if (p === 'Sensibilització') out.push({ programa: 'Iniciació', detall: '1r' });
      continue;
    }
    if (seguent && DARRER[p] && c >= DARRER[p]) continue; // acaba l'etapa: no hi ocupa plaça
    if (!AMB_INSTRUMENT.includes(p)) { out.push({ programa: p, detall: '' }); continue; }
    const noms = [...x.mats.flatMap(m => [m.especialitat, m.especialitat2]), ...x.grups.filter(g => !g.permanent && (g.programa === p || (pei && g.programa === 'Ensenyaments professionals'))).map(g => assigCurta(g.assignatura))];
    const ins = [...new Set(noms.map(n => C.instruments.find(i => normalitza(i) === normalitza(n))).filter(Boolean))];
    out.push(...(ins.length ? ins : ['']).map(detall => ({ programa: p, detall })));
  }
  return out;
}
function compte(llista, R, S, C, places) {
  const m = new Map();
  const f = o => { const t = k(o); if (!m.has(t)) m.set(t, { ...o, clau: t, enguany: 0, si: 0, dubte: 0, dades: 0, espera: [], places: places[t] ?? null }); return m.get(t); };
  Object.keys(places).forEach(t => f(deK(t)));
  for (const p of C.programes) for (const d of CURSOS[p] || []) f({ programa: p, detall: d });
  for (const x of llista) {
    for (const o of llocs(x, C, false)) f(o).enguany++;
    const r = R.get(clau(x))?.resposta;
    if (r !== 'no') for (const o of llocs(x, C, true)) f(o)[r === 'si' ? 'si' : 'dubte']++;
  }
  for (const s of S) {
    if (s.estat === 'placa') f(s.opcions[s.placa || 0]).dades++;
    else if (s.estat === 'espera') s.opcions.forEach((o, i) => f(o).espera.push({ s, i }));
    else if (s.estat === 'pendent') s.opcions.forEach(f);
  }
  for (const v of m.values()) v.lliures = v.places == null ? null : v.places - v.si - v.dades;
  return m;
}

// ---------- Gent nova ----------
let filtre = { estat: '', programa: '', q: '' };
export async function vistaNova(el, X) {
  const { llista, curs, places, P } = X, C = await cataleg(llista);
  let files = await sollicituds.tots(), S = vigents(files, curs), N = compte(llista, X.R, S, C, places);
  const refa = () => { S = vigents(files, curs); N = compte(llista, X.R, S, C, places); pinta(); };
  const desa = async s => { const f = { ...s, curs, per: P?.nom || '', quan: new Date().toISOString() }; await sollicituds.desa(f); files.push(f); };
  const acaben = () => llista.filter(x => /^Acaba/.test(tocaria(x)) && X.R.get(clau(x))?.resposta === 'si' && !S.some(s => s.alumneId === clau(x)));
  el.innerHTML = `<div class="pre-cap-nova"><p>Sol·licituds de qui vol entrar al curs ${esc(curs)}.</p><button type="button" class="btn" data-nova>+ Afegeix una sol·licitud</button></div>
    <div data-acaben></div><div class="chips pre-estats" role="group" aria-label="Estat"></div>
    <div class="pre-eines"><label>Cerca<input type="search" data-q value="${esc(filtre.q)}" placeholder="Nom, telèfon o correu"></label>
      <label>Ensenyament<select data-p><option value="">Tots</option>${C.programes.map(p => `<option value="${esc(p)}" ${p === filtre.programa ? 'selected' : ''}>${esc(programaCurt(p))}</option>`).join('')}</select></label>
      <div class="al-botons"><button type="button" class="btn btn-ghost" data-csv>Descarrega</button></div></div><div data-taula></div>`;
  const base = () => { const q = normalitza(filtre.q).replace(/\s+/g, ' ').trim(), qt = q.replace(/\s/g, '');
    return S.filter(s => (!filtre.programa || s.opcions.some(o => o.programa === filtre.programa)) && (!q || normalitza(`${nomDe(s)} ${s.tutor} ${s.correu}`).includes(q) || (/^\d{3,}$/.test(qt) && String(s.telefon).replace(/\s/g, '').includes(qt)))); };
  const visibles = () => base().filter(s => !filtre.estat || s.estat === filtre.estat);
  const estat = s => {
    if (s.estat === 'placa') return `<small>${esc(nomOpcio(s.opcions[s.placa || 0]))}</small>`;
    if (s.estat !== 'espera') return '';
    return `<small>${s.opcions.map(o => `${N.get(k(o)).espera.findIndex(e => e.s.id === s.id) + 1}a posició a ${esc(nomOpcio(o))}`).join('<br>')}</small>`;
  };
  const pinta = () => {
    const b = base(), v = visibles(), ac = acaben();
    $('[data-acaben]', el).innerHTML = ac.length ? `<details class="filtres"><summary>Acaben etapa i volen continuar (${ac.length})</summary><ul class="files card pre-acaben">${ac.map(x => `<li><span class="fila-t"><strong>${esc(x.nom)}</strong><small>${esc(tocaria(x))}</small></span><button type="button" class="btn btn-ghost" data-acaba="${esc(clau(x))}">Fes la sol·licitud</button></li>`).join('')}</ul></details>` : '';
    $('.pre-estats', el).innerHTML = Object.entries({ '': 'Totes', ...ESTATS }).map(([e, n]) => `<button type="button" class="chip${e === filtre.estat ? ' actiu' : ''}" data-estat="${e}" aria-pressed="${e === filtre.estat}">${n} <small>${e ? b.filter(s => s.estat === e).length : b.length}</small></button>`).join('');
    $('[data-taula]', el).innerHTML = !v.length ? `<div class="card empty"><h2>${S.length ? 'Cap sol·licitud amb aquests filtres' : 'Encara no hi ha cap sol·licitud'}</h2></div>`
      : `<div class="card al-llista"><table class="taula-fitxes pre-taula"><thead><tr><th>Nom</th><th>Què vol</th><th>Contacte</th><th>Estat</th></tr></thead><tbody>${v.map(s => { const e = anys(s.naixement); return `<tr data-id="${esc(s.id)}">
        <td><button type="button" class="link" data-obre><strong>${esc(nomDe(s))}</strong></button><small class="pre-sub">${[e != null && `${e} ${e === 1 ? 'any' : 'anys'}`, s.punts != null && `${s.punts.toLocaleString('ca')} ${s.punts === 1 ? 'punt' : 'punts'}`, s.alumneId && 'ja és alumne'].filter(Boolean).join(' · ')}</small></td>
        <td>${s.opcions.map((o, i) => `<div class="pre-opcio">${s.opcions.length > 1 ? `<b>${i + 1}</b>` : ''}${etiquetaPrograma(o.programa)} ${esc(o.detall || '')}</div>`).join('')}</td>
        <td data-buit="${s.tutor || s.telefon || s.correu ? '' : 1}">${[esc(s.tutor), s.telefon && `<a class="al-tel" href="tel:${esc(String(s.telefon).replace(/[^\d+]/g, ''))}">${esc(s.telefon)}</a>`, s.correu && !s.telefon && `<a class="al-tel" href="mailto:${esc(s.correu)}">${esc(s.correu)}</a>`].filter(Boolean).join(' ')}</td>
        <td class="pre-resposta"><div class="seg seg-sm" role="group" aria-label="Estat de ${esc(nomDe(s))}">${[['placa', 'Plaça'], ['espera', 'Espera'], ['renuncia', 'Renúncia']].map(([x, t]) => `<button type="button" data-posa="${x}" aria-pressed="${s.estat === x}">${t}</button>`).join('')}</div>${estat(s)}</td></tr>`; }).join('')}</tbody></table></div>`;
  };
  const canvia = async (s, nou) => {
    try { await desa({ ...s, ...nou }); } catch (e) { avisa(`No s'ha pogut desar: ${e.message}`); return; }
    refa();
    toast(`${nomDe(s)}: ${nou.estat === 'renuncia' ? 'renuncia' : ESTATS[nou.estat].toLowerCase()}`, { accio: 'Desfés', fn: async () => { try { await desa(s); } catch (e) { return avisa(`No s'ha pogut desfer: ${e.message}`); } if (el.isConnected) refa(); } });
  };
  const edita = s => formulari(s, { C, llista, S, curs, fet: async (f, esborra) => { if (esborra) { await sollicituds.esborra(f.id); files = files.filter(x => x.id !== f.id); } else await desa(f); refa(); } });
  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    const s = S.find(x => x.id === t.closest('[data-id]')?.dataset.id);
    if (t.hasAttribute('data-nova')) return edita(null);
    if (t.dataset.acaba) { const x = llista.find(y => clau(y) === t.dataset.acaba), i = x.nom.indexOf(' '), f = x.familia[0];
      return edita({ nova: true, alumneId: clau(x), nom: x.reg?.nom || x.fitxa?.dades?.nom || x.nom.slice(0, i), llinatges: x.reg?.llinatges || x.nom.slice(i + 1), naixement: x.naixement, tutor: f?.nom || '', telefon: f?.telefons[0] || x.mobil, correu: f?.correus[0] || x.correu, opcions: [{ programa: '', detall: llocs(x, C, false)[0]?.detall || '' }] }); }
    if (t.dataset.estat != null) { filtre.estat = t.dataset.estat; return pinta(); }
    if (t.hasAttribute('data-obre')) return edita(s);
    if (t.hasAttribute('data-csv')) return descarrega(`solicituds-${curs}.csv`, escriuCSV([['Nom', 'Llinatges', 'Naixement', 'Contacte', 'Telèfon', 'Correu', 'Opció 1', 'Opció 2', 'Opció 3', 'Punts', 'Estat', 'Plaça a', 'Observacions', 'Arribada'],
      ...visibles().map(x => [x.nom, x.llinatges, x.naixement, x.tutor, x.telefon, x.correu, ...[0, 1, 2].map(i => (x.opcions[i] ? nomOpcio(x.opcions[i]) : '')), x.punts ?? '', ESTATS[x.estat], x.estat === 'placa' ? nomOpcio(x.opcions[x.placa || 0]) : '', x.notes, isoDia(new Date(x.creat))])]), 'text/csv');
    if (!t.dataset.posa) return;
    if (t.dataset.posa === s.estat) return canvia(s, { estat: 'pendent' });
    if (t.dataset.posa === 'placa') return donaPlaca(s, N, i => canvia(s, { estat: 'placa', placa: i }));
    canvia(s, { estat: t.dataset.posa });
  };
  $('[data-q]', el).oninput = e => { filtre.q = e.target.value; pinta(); };
  $('[data-p]', el).onchange = e => { filtre.programa = e.target.value; pinta(); };
  pinta();
}
const textLliures = v => { const n = v?.lliures ?? null, d = v?.dubte || 0;
  return (n == null ? 'places sense posar' : n <= 0 ? 'cap plaça lliure' : n === 1 ? '1 plaça lliure' : `${n} places lliures`) + (n > 0 && d ? `, però falta saber si ${d === 1 ? 'continua 1 alumne' : `continuen ${d} alumnes`}` : ''); };
function donaPlaca(s, N, fet) {
  const l = s.opcions.map(o => N.get(k(o))?.lliures ?? null), bona = Math.max(0, l.findIndex(n => n > 0));
  if (s.opcions.length === 1 && l[0] > (N.get(k(s.opcions[0])).dubte || 0)) return fet(0);
  modal(`<h2>Dona plaça a ${esc(nomDe(s))}</h2><form data-f><fieldset class="al-opcions"><legend>A quina opció?</legend>${s.opcions.map((o, i) => `<label><input type="radio" name="o" value="${i}" ${i === bona ? 'checked' : ''}><span><strong>${esc(nomOpcio(o))}</strong><small>${textLliures(N.get(k(o)))}</small></span></label>`).join('')}</fieldset>
    <div class="actions"><button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Dona la plaça</button></div></form>`, d => {
    $('[data-f]', d).onsubmit = async e => {
      e.preventDefault();
      const i = +$('[name=o]:checked', d).value;
      d.close();
      if (l[i] != null && l[i] <= 0 && !await confirma(`No queda cap plaça lliure a ${nomOpcio(s.opcions[i])}. Si la donau, passareu de les places posades.`, { ok: 'Dona-la igualment' })) return;
      fet(i);
    };
  });
}
function formulari(s, { C, llista, S, curs, fet }) {
  const v = s || {}, nova = !s || s.nova;
  const detall = (p, d) => { const l = detallsDe(p, C.instruments); return `<select data-d ${l.length ? 'required' : 'disabled'} aria-label="Instrument o curs"><option value="">${!p ? 'Instrument o curs' : !l.length ? '—' : CURSOS[p] ? 'Curs' : 'Instrument'}</option>${l.map(x => `<option ${x === d ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`; };
  const opcio = i => { const o = v.opcions?.[i] || {}; return `<div class="pre-tria" data-o="${i}"><b>${i + 1}</b><select data-op ${i ? '' : 'required'} aria-label="Opció ${i + 1}"><option value="">${i ? 'Cap més' : 'Ensenyament'}</option>${C.programes.map(p => `<option value="${esc(p)}" ${p === o.programa ? 'selected' : ''}>${esc(programaCurt(p))}</option>`).join('')}</select><span data-dc>${detall(o.programa, o.detall)}</span></div>`; };
  const camp = (n, t, a = '') => `<label>${t}<input name="${n}" value="${esc(v[n] ?? '')}" ${a}></label>`;
  modal(`<h2>${nova ? 'Sol·licitud nova' : esc(nomDe(v))}</h2><form class="form" data-f>
    ${camp('nom', 'Nom', 'required')}${camp('llinatges', 'Llinatges', 'required')}${camp('naixement', 'Data de naixement', `type="date" max="${isoDia(new Date())}"`)}${camp('tutor', 'Mare, pare o tutor/a')}${camp('telefon', 'Telèfon', 'type="tel"')}${camp('correu', 'Correu', 'type="email"')}
    <fieldset class="full pre-opcions"><legend>Què vol fer, per ordre de preferència</legend>${[0, 1, 2].map(opcio).join('')}</fieldset>
    ${camp('punts', 'Punts o nota de la prova (opcional)', 'type="number" step="any" min="0"')}<p class="muted pre-ajuda">Qui té més punts va davant a la llista d'espera. Sense punts, compta l'ordre d'arribada.</p>
    <label class="full">Observacions<textarea name="notes" rows="2">${esc(v.notes || '')}</textarea></label>
    <div class="actions full">${nova ? '' : '<button type="button" class="btn btn-ghost" data-esborra>Esborra</button>'}<button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Desa</button></div></form>`, d => {
    const f = $('[data-f]', d), boto = $('.actions .btn:last-child', f);
    $$('[data-op]', f).forEach(x => { x.onchange = () => { $('[data-dc]', x.parentElement).innerHTML = detall(x.value, $('[data-d]', x.parentElement).value); }; });
    const contacte = () => f.telefon.setCustomValidity(f.telefon.value.trim() || f.correu.value.trim() ? '' : 'Posau un telèfon o un correu.');
    f.addEventListener('input', contacte); contacte();
    const prova = async (fn, text) => { boto.disabled = true; try { await fn(); } catch (e) { boto.disabled = false; avisa(`No s'ha pogut desar: ${e.message}`); return; } d.close(); toast(text); };
    f.onsubmit = async e => {
      e.preventDefault();
      const opcions = [], vist = new Set();
      for (const o of $$('[data-o]', f)) { const x = { programa: $('[data-op]', o).value, detall: $('[data-d]', o).value }; if (x.programa && !vist.has(k(x))) { vist.add(k(x)); opcions.push(x); } }
      const { nova: _n, ...abans } = v, t = n => f[n].value.trim();
      const r = { id: crypto.randomUUID?.() || 's' + Date.now(), creat: new Date().toISOString(), estat: 'pendent', ...abans, nom: t('nom'), llinatges: t('llinatges'), naixement: f.naixement.value, tutor: t('tutor'), telefon: t('telefon'), correu: t('correu'), notes: t('notes'), punts: f.punts.value === '' ? null : +f.punts.value, opcions };
      // Si li han canviat l'opció on tenia plaça, s'ha de tornar a assignar
      if (r.estat === 'placa') { const i = opcions.findIndex(o => k(o) === k(abans.opcions[abans.placa || 0])); if (i < 0) { r.estat = 'pendent'; delete r.placa; } else r.placa = i; }
      const n = normalitza(nomDe(r)), igual = S.some(x => x.id !== r.id && normalitza(nomDe(x)) === n) ? `Ja hi ha una sol·licitud de ${nomDe(r)}.` : !r.alumneId && llista.some(x => normalitza(x.nom) === n) ? `${nomDe(r)} ja és a l'alumnat d'enguany.` : '';
      if (nova && igual && !await confirma(igual, { ok: 'Desa-la igualment' })) return;
      prova(() => fet(r), 'Sol·licitud desada');
    };
    const b = $('[data-esborra]', f);
    if (b) b.onclick = async () => { if (await confirma(`S'esborraran la sol·licitud i les dades de ${nomDe(v)}. No es pot desfer.`, { ok: 'Esborra', perill: true })) prova(() => fet(v, true), 'Sol·licitud esborrada'); };
  });
}

// ---------- Places ----------
export async function vistaPlaces(el, X) {
  const { llista, curs, P } = X, C = await cataleg(llista), places = X.places;
  let files = await sollicituds.tots();
  const extra = new Set();
  const desaPlaces = async () => { const c = { ...X.C, curs, places }; await desaBloc('preinscripcio', c); X.C = c; };
  const oferta = N => { const ofereix = [...N.values()].filter(v => v.lliures > 0 && v.espera.length); return ofereix.length ? `<section class="card quadre-bloc"><div class="quadre-cap"><h2>Hi ha plaça per a qui espera</h2></div><div class="quadre-cos"><ul class="files">${ofereix.map(v => { const { s } = v.espera[0]; return `<li><span class="fila-t"><strong>${esc(nomDe(s))}</strong><small>${esc(nomOpcio(v))} · ${textLliures(v)}${v.espera[0].i ? ` · és la seva opció ${v.espera[0].i + 1}` : ''}</small></span><button type="button" class="btn" data-dona="${esc(s.id)}" data-i="${v.espera[0].i}">Dona-li la plaça</button></li>`; }).join('')}</ul></div></section>` : ''; };
  // Només el que canvia: així no es perd el que s'està escrivint a un altre camp
  const refresca = () => {
    const N = compte(llista, X.R, vigents(files, curs), C, places);
    $('[data-ofereix]', el).innerHTML = oferta(N);
    $$('[data-lliures]', el).forEach(c => { const n = N.get(c.dataset.lliures)?.lliures ?? null; c.textContent = n ?? '—'; c.classList.toggle('warn-txt', n < 0); });
  };
  const pinta = () => {
    const N = compte(llista, X.R, vigents(files, curs), C, places);
    for (const t of extra) if (!N.has(t)) N.set(t, { ...deK(t), clau: t, enguany: 0, si: 0, dubte: 0, dades: 0, espera: [], places: null, lliures: null });
    const buides = [...N.values()].filter(v => v.places == null && v.enguany && (v.detall || !detallsDe(v.programa, C.instruments).length));
    el.innerHTML = `<div class="pre-cap-nova"><p>Lliures: les places que hi posau, menys qui ha dit que continua i menys les places ja donades a gent nova.</p>${buides.length ? '<button type="button" class="btn btn-ghost" data-omple>Omple amb els alumnes d\'enguany</button>' : ''}</div>
      <div data-ofereix>${oferta(N)}</div>
      ${C.programes.map(p => { const l = [...N.values()].filter(v => v.programa === p).sort((a, b) => (a.detall === '') - (b.detall === '') || a.detall.localeCompare(b.detall, 'ca'));
        const falten = AMB_INSTRUMENT.includes(p) ? C.instruments.filter(i => !l.some(v => v.detall === i)) : !CURSOS[p] && !l.length ? [''] : [];
        return `<section class="card quadre-bloc pre-places"><div class="quadre-cap"><h2>${etiquetaPrograma(p)}</h2></div><div class="quadre-cos">${l.length ? `<div class="table-wrap"><table><thead><tr><th>${CURSOS[p] ? 'Curs' : AMB_INSTRUMENT.includes(p) ? 'Instrument' : 'Ensenyament'}</th><th class="num">Enguany</th><th class="num">Places</th><th class="num">Lliures</th><th class="num">Continuen</th><th class="num">Per saber</th><th class="num">Gent nova</th><th class="num">Esperen</th></tr></thead><tbody>
        ${l.map(v => `<tr><td>${esc(v.detall || (CURSOS[p] ? 'Sense curs' : AMB_INSTRUMENT.includes(p) ? 'Sense instrument' : programaCurt(p)))}</td><td class="num">${v.enguany}</td><td class="num"><input type="number" min="0" step="1" inputmode="numeric" data-places="${esc(v.clau)}" value="${v.places ?? ''}" aria-label="Places de ${esc(nomOpcio(v))}"></td><td class="num"><strong data-lliures="${esc(v.clau)}" class="${v.lliures < 0 ? 'warn-txt' : ''}">${v.lliures ?? '—'}</strong></td><td class="num">${v.si}</td><td class="num">${v.dubte}</td><td class="num">${v.dades}</td><td class="num">${v.espera.length}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${falten.length ? (falten[0] === '' ? `<button type="button" class="btn btn-ghost" data-fila="${esc(p)}|">Posa-hi places</button>` : `<select data-mes="${esc(p)}" aria-label="Afegeix un instrument a ${esc(programaCurt(p))}"><option value="">+ Afegeix un instrument</option>${falten.map(i => `<option>${esc(i)}</option>`).join('')}</select>`) : ''}</div></section>`; }).join('')}`;
  };
  el.onchange = async e => {
    const t = e.target;
    if (t.dataset.mes) { const c = `${t.dataset.mes}|${t.value}`; extra.add(c); pinta(); $(`[data-places="${CSS.escape(c)}"]`, el)?.focus(); return; }
    if (!t.dataset.places) return;
    const c = t.dataset.places, abans = places[c], n = t.value === '' ? null : Math.max(0, Math.round(+t.value));
    if (n == null) delete places[c]; else places[c] = n;
    extra.add(c);
    try { await desaPlaces(); } catch (err) { if (abans == null) delete places[c]; else places[c] = abans; t.value = abans ?? ''; avisa(`No s'ha pogut desar: ${err.message}`); return; }
    t.value = n ?? '';
    refresca();
    toast('Desat');
  };
  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.fila) { extra.add(t.dataset.fila); pinta(); return $(`[data-places="${CSS.escape(t.dataset.fila)}"]`, el)?.focus(); }
    if (t.hasAttribute('data-omple')) {
      const noves = {};
      for (const v of compte(llista, X.R, [], C, places).values()) if (v.places == null && v.enguany && (v.detall || !detallsDe(v.programa, C.instruments).length)) noves[v.clau] = v.enguany;
      Object.assign(places, noves);
      const lleva = () => Object.keys(noves).forEach(c => delete places[c]);
      try { await desaPlaces(); } catch (err) { lleva(); avisa(`No s'ha pogut desar: ${err.message}`); return pinta(); }
      pinta();
      return toast('Places posades com enguany. Les podeu canviar una a una.', { accio: 'Desfés', fn: async () => { lleva(); try { await desaPlaces(); } catch (err) { Object.assign(places, noves); avisa(`No s'ha pogut desfer: ${err.message}`); } if (el.isConnected) pinta(); } });
    }
    if (t.dataset.dona) {
      const s = vigents(files, curs).find(x => x.id === t.dataset.dona), desa = async x => { const f = { ...x, per: P?.nom || '', quan: new Date().toISOString() }; await sollicituds.desa(f); files.push(f); };
      t.disabled = true;
      try { await desa({ ...s, estat: 'placa', placa: +t.dataset.i }); } catch (err) { t.disabled = false; return avisa(`No s'ha pogut desar: ${err.message}`); }
      pinta();
      toast(`${nomDe(s)}: amb plaça`, { accio: 'Desfés', fn: async () => { try { await desa(s); } catch (err) { return avisa(`No s'ha pogut desfer: ${err.message}`); } if (el.isConnected) pinta(); } });
    }
  };
  pinta();
}
