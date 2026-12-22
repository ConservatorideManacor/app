import { noHiEs, substitutA, elSubstitueix, marcaProf, nomsSubstituts } from './professorat.js';
import { $, $$, esc, normalitza, dades, store, modal, nomGrup, ACTIVITATS, RODA } from './util.js';
import { carregaModel } from './horaris.js';
import { ambServidor } from './servidor.js';

/* Cercador global (Ctrl/Cmd K o la lupa de dalt)
 * ---------------------------------------------------------------
 * Cerca seccions de l'app, alumnes, professorat, grups i aules i hi porta directament.
 * Alumnat, professorat i aules surten de la còpia dels horaris del Gwido: només per a qui pot veure els horaris.
 */

const TIPUS = { recent: 'Recents', seccio: 'Seccions', accio: 'Accions', alumne: 'Alumnes', professor: 'Professorat', grup: 'Grups', assignatura: 'Assignatures', espai: 'Aules', ex: 'De baixa i exprofessorat' };
const ICONES = {
  recent: 'M12 21a9 9 0 1 0-9-9M3 4v5h5M12 7v5l3 2',
  accio: 'M13 2 4 14h7l-1 8 9-12h-7z',
  seccio: 'M4 6h16M4 12h16M4 18h10',
  alumne: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 7 0 0 1 14 0',
  professor: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  grup: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  espai: 'M3 21h18M6 21V9l6-5 6 5v12M10 21v-5h4v5',
  assignatura: 'M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM8 7h8',
};
ICONES.ex = ICONES.professor;
const MAX_TIPUS = 6;

/* Dreceres de teclat (com a Linear o Gmail): «G» i una lletra porta a una secció,
 * «/» obre el cercador i «?» mostra la llista. Només les seccions que es veuen al menú. */
const DRECERES = [
  ['i', '#/', 'Inici'], ['c', '#/calendari', 'Calendari'], ['a', '#/avui', 'Passa llista'], ['h', '#/meu', 'El meu horari'],
  ['s', '#/llistes', 'Assistència'], ['b', '#/absencies', 'Absències'], ['l', '#/alumnat', 'Alumnat'], ['p', '#/professorat', 'Professorat'],
  ['r', '#/grups', 'Grups'], ['o', '#/horaris', 'Horaris i aules'], ['n', '#/assistencia', 'Informes'], ['e', '#/revisio', 'Errors de dades'],
  ['d', '#/drive', 'Documents'], ['x', '#/configuracio', 'Configuració'],
];
const visible = href => $$('.sidebar a[data-nav]').some(a => !a.hidden && a.getAttribute('href') === href);
const teclaDe = href => DRECERES.find(d => d[1] === href)?.[0];

export function mostraDreceres() {
  const k = t => t.split(' ').map(x => `<kbd>${esc(x)}</kbd>`).join(' ');
  const fila = (t, txt) => `<li><span>${txt}</span><span class="drec-k">${k(t)}</span></li>`;
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  modal(`<h2>Dreceres de teclat</h2>
    <div class="drec-graella">
      <section><h3>Anar a…</h3><ul class="drec">${DRECERES.filter(d => visible(d[1])).map(([t, , nom]) => fila('G ' + t.toUpperCase(), esc(nom))).join('')}</ul></section>
      <section><h3>A tot arreu</h3><ul class="drec">${fila(mod + ' K', 'Cerca i accions')}${fila('/', 'Cerca')}${fila('?', 'Aquesta llista')}${fila('Esc', 'Tanca la finestra')}</ul>
        <p class="muted" style="font-size:.8rem;margin-top:12px">Premeu la <kbd>G</kbd> i, tot seguit, la lletra de la secció.</p></section>
    </div>
    <div class="actions"><button class="btn" data-close>D'acord</button></div>`);
}

function accions() {
  const l = [];
  const a = (nom, sub, x) => l.push({ tipus: 'accio', nom, sub, ...x });
  if (visible('#/avui')) a('Passa llista', "Les classes d'avui", { href: '#/avui', tecla: 'G A' });
  if (visible('#/absencies')) a("Avisa d'una absència", 'O revisa les justificacions de les famílies', { href: '#/absencies', tecla: 'G B' });
  if (visible('#/horaris')) a('Què passa ara al centre', 'Classes en marxa, aules i professorat', { href: '#/horaris', tecla: 'G O' });
  if (visible('#/horaris')) a('Cerca una aula lliure', 'Per dia i hora', { href: '#/horaris/lliures' });
  if (visible('#/assistencia')) a('Alumnat amb poca assistència', "Informes d'assistència", { href: '#/assistencia', tecla: 'G N' });
  a('Canvia el tema clar o fosc', '', { run: () => $('[data-theme-toggle]')?.click() });
  a('Dreceres de teclat', 'Tota la llista', { run: mostraDreceres, tecla: '?' });
  a('Obre el Gwido', 'conservatoridemanacor.gwido.cat', { href: 'https://conservatoridemanacor.gwido.cat/', ext: true });
  return l;
}

// Darrers resultats oberts des del cercador (com Notion o Raycast)
const recents = () => store.get('cerca-recents', []);
function recorda(x) {
  if (x.run || x.ext) return;
  const r = { tipus: x.tipus === 'recent' ? x.orig : x.tipus, nom: x.nom, sub: x.sub || '', href: x.href };
  store.set('cerca-recents', [r, ...recents().filter(y => y.href !== r.href)].slice(0, 5));
}
const veuHoraris = () => !ambServidor || document.body.classList.contains('rol-admin') || document.body.classList.contains('rol-professor');

async function index() {
  const l = [];
  // Seccions del menú que es veuen ara (segons el rol)
  for (const a of $$('.sidebar a[data-nav]')) if (!a.hidden) { const href = a.getAttribute('href'), t = teclaDe(href); l.push({ tipus: 'seccio', nom: a.title || a.textContent.trim(), href, tecla: t ? 'G ' + t.toUpperCase() : '' }); }
  l.push(...accions());
  const M = veuHoraris() ? await carregaModel().catch(() => null) : null;
  const admin = !ambServidor || document.body.classList.contains('rol-admin');
  const h = (t, id) => `#/horaris/${t}/${encodeURIComponent(id)}`;
  if (M) {
    const amb = new Set(M.sessions.map(s => s.profId));
    for (const a of Object.values(M.alumnes)) l.push({ tipus: 'alumne', nom: a.nom, sub: a.grups.map(g => M.grups[g]?.permanent ? M.grups[g].mostra : '').filter(Boolean).slice(0, 3).join(' · '), href: h('alumne', a.id) });
    for (const p of Object.values(M.profs)) if ((amb.has(p.id) || p.correu || p.app || p.fora) && (admin || !noHiEs(p))) l.push({ tipus: noHiEs(p) ? 'ex' : 'professor', marca: marcaProf(p), nom: p.complet || p.nom, sub: p.fora && !p.ex ? elSubstitueix(M, p).replace(/^e/, 'E').replace(/^l/, 'L') + ' ' + nomsSubstituts(M, p.id) : p.correu, extra: p.nom, subs: p.substitueix ? substitutA(p) : '', href: h('professor', p.id) });
    for (const g of Object.values(M.grups)) if (g.permanent) l.push({ tipus: 'grup', nom: g.mostra, sub: [g.programa, admin || !M.profs[g.titularId]?.ex ? g.titular : ''].filter(Boolean).join(' · '), extra: g.nom, href: h('grup', g.id) });
    const assig = {};
    for (const g of Object.values(M.grups)) if (g.assig && g.cat !== 'act') (assig[g.assig] ||= []).push(g); // una sola «Clarinet» per a tots els programes
    for (const [a, gs] of Object.entries(assig)) l.push({ tipus: 'assignatura', nom: a, sub: `${gs.length} grup${gs.length === 1 ? '' : 's'} i classes`, href: h('assignatura', a) });
    for (const e of Object.values(M.espais)) l.push({ tipus: 'espai', nom: e.nom, sub: [e.edifici, e.capacitat ? `${e.capacitat} places` : ''].filter(Boolean).join(' · '), href: h('espai', e.id) });
  } else if (!document.body.classList.contains('rol-alumne')) {
    // Sense horaris: els grups del Gwido (sense professor ni aula)
    const { grups } = await dades('grups').catch(() => ({ grups: [] }));
    for (const g of grups) l.push({ tipus: 'grup', nom: g.nom, sub: [ACTIVITATS, RODA].includes(nomGrup(g).programa) ? nomGrup(g).programa : g.familia, href: '#/grups' });
    // i les aules de cada seu
    const centre = await dades('centre').catch(() => ({}));
    for (const ed of centre.edificis || []) for (const e of ed.espais || []) l.push({ tipus: 'espai', nom: e.nom, sub: [ed.nom, e.capacitat ? `${e.capacitat} places` : ''].filter(Boolean).join(' · '), href: '#/centre' });
  }
  // Els alumnes, només pel nom (els noms dels seus grups farien sortir mig centre en cercar «piano»)
  for (const x of l) x.q = normalitza([x.nom, x.tipus === 'alumne' ? '' : x.sub, x.extra].filter(Boolean).join(' '));
  return l;
}

function cerca(l, text) {
  const paraules = normalitza(text).trim().split(/\s+/).filter(Boolean);
  if (!paraules.length) {
    const r = recents().filter(x => l.some(y => y.href === x.href && y.tipus !== 'ex')).map(x => ({ ...x, orig: x.tipus, tipus: 'recent' }));
    return [...r, ...l.filter(x => x.tipus === 'accio'), ...l.filter(x => x.tipus === 'seccio')];
  }
  const punts = x => {
    if (!paraules.every(p => x.q.includes(p))) return -1;
    const nom = normalitza(x.nom);
    return (nom.startsWith(paraules[0]) ? 2 : 0) + (nom.split(/\s+/).some(w => w.startsWith(paraules[0])) ? 1 : 0) + (x.tipus === 'seccio' ? 1 : 0);
  };
  const per = {};
  for (const x of l) { const p = punts(x); if (p >= 0) (per[x.tipus] ||= []).push([p, x]); }
  // Primer el tipus amb el resultat que encaixa millor
  const ordre = Object.keys(TIPUS).filter(t => per[t]).map(t => [t, per[t].sort((a, b) => b[0] - a[0] || a[1].nom.localeCompare(b[1].nom, 'ca'))])
    .sort((a, b) => (a[0] === 'ex') - (b[0] === 'ex') || b[1][0][0] - a[1][0][0]); // els exprofessors i els titulars de baixa, sempre al final
  return ordre.flatMap(([, l]) => l.slice(0, MAX_TIPUS).map(([, x]) => x));
}

let dlg = null, llista = [], sel = 0, trobats = [];

function pinta() {
  const res = $('[data-resultats]', dlg);
  const text = $('input', dlg).value;
  trobats = cerca(llista, text);
  sel = Math.min(sel, Math.max(0, trobats.length - 1));
  if (!trobats.length) { res.innerHTML = `<p class="muted cerca-buit">No s'ha trobat res per «${esc(text)}».</p>`; return; }
  let tipus = '';
  res.innerHTML = trobats.map((x, i) => {
    const cap = x.tipus !== tipus ? `<li class="cerca-cap" role="presentation">${TIPUS[(tipus = x.tipus)]}</li>` : '';
    return `${cap}<li role="option" ${x.tipus === 'ex' ? 'class="cerca-ex" ' : ''}id="cerca-${i}" aria-selected="${i === sel}"><a href="${esc(x.href || '#')}" data-i="${i}" tabindex="-1">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONES[x.tipus === 'recent' ? x.orig : x.tipus] || ICONES.recent}"/></svg>
      <span><strong>${esc(x.nom)}</strong>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${x.tipus === 'ex' ? `<small class="pq-marca">${esc(x.marca)}</small>` : x.subs ? `<small class="pq-marca pq-subs">${esc(x.subs)}</small>` : ''}${x.tecla ? `<span class="cerca-k">${x.tecla.split(' ').map(t => `<kbd>${esc(t)}</kbd>`).join('')}</span>` : ''}</a></li>`;
  }).join('');
  $('input', dlg).setAttribute('aria-activedescendant', 'cerca-' + sel);
}

function marca(i) {
  sel = (i + trobats.length) % trobats.length;
  $$('[role="option"]', dlg).forEach((li, k) => li.setAttribute('aria-selected', k === sel));
  $('#cerca-' + sel, dlg)?.scrollIntoView({ block: 'nearest' });
  $('input', dlg).setAttribute('aria-activedescendant', 'cerca-' + sel);
}

function ves(i) {
  const x = trobats[i];
  if (!x) return;
  dlg.close();
  recorda(x);
  if (x.run) return x.run();
  if (x.ext) return open(x.href, '_blank', 'noopener');
  if (location.hash === x.href) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = x.href;
}

export async function obreCerca(q = '') {
  if (document.body.classList.contains('tancat')) return; // sense sessió no hi ha res a cercar
  if (dlg.open) { $('input', dlg).select(); return; }
  $('input', dlg).value = typeof q === 'string' ? q : '';
  sel = 0;
  $('[data-resultats]', dlg).innerHTML = '<p class="muted cerca-buit">Carregant…</p>';
  dlg.showModal();
  llista = await index();
  pinta();
}

let esperaG = 0;
function dreceres(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || document.body.classList.contains('tancat')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || $('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (esperaG && Date.now() - esperaG < 1500) {
    esperaG = 0;
    const d = DRECERES.find(x => x[0] === k);
    if (d && visible(d[1])) { e.preventDefault(); location.hash = d[1]; }
    return;
  }
  esperaG = 0;
  if (k === 'g') esperaG = Date.now();
  else if (e.key === '/') { e.preventDefault(); obreCerca(); }
  else if (e.key === '?') { e.preventDefault(); mostraDreceres(); }
}

export function iniciaCerca() {
  dlg = document.createElement('dialog');
  dlg.className = 'cerca-dlg';
  dlg.setAttribute('aria-label', 'Cerca');
  dlg.innerHTML = `<div class="cerca-camp"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input type="search" placeholder="Cerca alumnes, professors, grups, aules o seccions…" aria-label="Cerca" role="combobox" aria-expanded="true" aria-controls="cerca-res" autocomplete="off" spellcheck="false">
    <button class="btn btn-ghost btn-sm" type="button" data-tanca>Tanca</button></div>
    <ul class="cerca-res" id="cerca-res" role="listbox" data-resultats></ul>
    <p class="cerca-peu muted"><kbd>↑</kbd><kbd>↓</kbd> per moure't · <kbd>Intro</kbd> per obrir · <kbd>Esc</kbd> per tancar<span class="cerca-peu-dreta"><kbd>?</kbd> dreceres</span></p>`;
  document.body.append(dlg);
  const input = $('input', dlg);
  input.oninput = () => { sel = 0; pinta(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); marca(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marca(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); ves(sel); }
  };
  dlg.onclick = e => {
    if (e.target === dlg || e.target.closest('[data-tanca]')) return dlg.close();
    const a = e.target.closest('a[data-i]');
    if (a) { e.preventDefault(); ves(+a.dataset.i); }
  };
  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); obreCerca(); return; }
    dreceres(e);
  });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $$('[data-tecla-cerca]').forEach(k => { k.textContent = '⌘ K'; k.closest('[aria-label]')?.setAttribute('aria-label', 'Cerca (⌘ K)'); });
  document.addEventListener('click', e => { if (e.target.closest('[data-obre-cerca]')) obreCerca(); });
  // Una finestra oberta no ha de quedar damunt la pàgina següent
  addEventListener('hashchange', () => { const m = $('#modal'); if (m?.open) m.close(); });
}
