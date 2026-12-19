import { $, $$, esc, normalitza, dades } from './util.js';
import { carregaModel } from './horaris.js';
import { ambServidor } from './servidor.js';

/* Cercador global (Ctrl/Cmd K o la lupa de dalt)
 * ---------------------------------------------------------------
 * Cerca seccions de l'app, alumnes, professorat, grups i aules i hi porta directament.
 * Alumnat, professorat i aules surten de la còpia dels horaris del Gwido: només per a qui pot veure els horaris.
 */

const TIPUS = { seccio: 'Seccions', alumne: 'Alumnes', professor: 'Professorat', grup: 'Grups', espai: 'Aules' };
const ICONES = {
  seccio: 'M4 6h16M4 12h16M4 18h10',
  alumne: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 7 0 0 1 14 0',
  professor: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  grup: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  espai: 'M3 21h18M6 21V9l6-5 6 5v12M10 21v-5h4v5',
};
const MAX_TIPUS = 6;
const veuHoraris = () => !ambServidor || document.body.classList.contains('rol-admin') || document.body.classList.contains('rol-professor');

async function index() {
  const l = [];
  // Seccions del menú que es veuen ara (segons el rol)
  for (const a of $$('.sidebar a[data-nav]')) if (!a.hidden) l.push({ tipus: 'seccio', nom: a.title || a.textContent.trim(), href: a.getAttribute('href') });
  const M = veuHoraris() ? await carregaModel().catch(() => null) : null;
  const h = (t, id) => `#/horaris/${t}/${encodeURIComponent(id)}`;
  if (M) {
    const amb = new Set(M.sessions.map(s => s.profId));
    for (const a of Object.values(M.alumnes)) l.push({ tipus: 'alumne', nom: a.nom, sub: a.grups.map(g => M.grups[g]?.permanent ? M.grups[g].mostra : '').filter(Boolean).slice(0, 3).join(' · '), href: h('alumne', a.id) });
    for (const p of Object.values(M.profs)) if (amb.has(p.id) || p.correu) l.push({ tipus: 'professor', nom: p.complet || p.nom, sub: p.correu, extra: p.nom, href: h('professor', p.id) });
    for (const g of Object.values(M.grups)) if (g.permanent) l.push({ tipus: 'grup', nom: g.mostra, sub: [g.programa, g.titular].filter(Boolean).join(' · '), extra: g.nom, href: h('grup', g.id) });
    for (const e of Object.values(M.espais)) l.push({ tipus: 'espai', nom: e.nom, sub: [e.edifici, e.capacitat ? `${e.capacitat} places` : ''].filter(Boolean).join(' · '), href: h('espai', e.id) });
  } else if (!document.body.classList.contains('rol-alumne')) {
    // Sense horaris: els grups del Gwido (sense professor ni aula)
    const { grups } = await dades('grups').catch(() => ({ grups: [] }));
    for (const g of grups) l.push({ tipus: 'grup', nom: g.nom, sub: g.familia, href: '#/grups' });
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
  if (!paraules.length) return l.filter(x => x.tipus === 'seccio');
  const punts = x => {
    if (!paraules.every(p => x.q.includes(p))) return -1;
    const nom = normalitza(x.nom);
    return (nom.startsWith(paraules[0]) ? 2 : 0) + (nom.split(/\s+/).some(w => w.startsWith(paraules[0])) ? 1 : 0) + (x.tipus === 'seccio' ? 1 : 0);
  };
  const per = {};
  for (const x of l) { const p = punts(x); if (p >= 0) (per[x.tipus] ||= []).push([p, x]); }
  // Primer el tipus amb el resultat que encaixa millor
  const ordre = Object.keys(TIPUS).filter(t => per[t]).map(t => [t, per[t].sort((a, b) => b[0] - a[0] || a[1].nom.localeCompare(b[1].nom, 'ca'))])
    .sort((a, b) => b[1][0][0] - a[1][0][0]);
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
    return `${cap}<li role="option" id="cerca-${i}" aria-selected="${i === sel}"><a href="${esc(x.href)}" data-i="${i}" tabindex="-1">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONES[x.tipus]}"/></svg>
      <span><strong>${esc(x.nom)}</strong>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></a></li>`;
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
  if (location.hash === x.href) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = x.href;
}

export async function obreCerca() {
  if (document.body.classList.contains('tancat')) return; // sense sessió no hi ha res a cercar
  if (dlg.open) { $('input', dlg).select(); return; }
  $('input', dlg).value = '';
  sel = 0;
  $('[data-resultats]', dlg).innerHTML = '<p class="muted cerca-buit">Carregant…</p>';
  dlg.showModal();
  llista = await index();
  pinta();
}

export function iniciaCerca() {
  dlg = document.createElement('dialog');
  dlg.className = 'cerca-dlg';
  dlg.setAttribute('aria-label', 'Cerca');
  dlg.innerHTML = `<div class="cerca-camp"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input type="search" placeholder="Cerca alumnes, professors, grups, aules o seccions…" aria-label="Cerca" role="combobox" aria-expanded="true" aria-controls="cerca-res" autocomplete="off" spellcheck="false">
    <button class="btn btn-ghost btn-sm" type="button" data-tanca>Tanca</button></div>
    <ul class="cerca-res" id="cerca-res" role="listbox" data-resultats></ul>
    <p class="cerca-peu muted"><kbd>↑</kbd><kbd>↓</kbd> per moure't · <kbd>Intro</kbd> per obrir · <kbd>Esc</kbd> per tancar</p>`;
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
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); obreCerca(); }
  });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $$('[data-tecla-cerca]').forEach(k => { k.textContent = '⌘ K'; k.closest('[aria-label]')?.setAttribute('aria-label', 'Cerca (⌘ K)'); });
  document.addEventListener('click', e => { if (e.target.closest('[data-obre-cerca]')) obreCerca(); });
}
