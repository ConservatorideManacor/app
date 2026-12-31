import { $, $$, esc, dades, modal, toast, copia, avisa, isoDia, normalitza, ORDRE_PROGRAMES, MESOS } from './util.js';
import { hhmm, titolSessio } from './horaris.js';
import { ambServidor } from './servidor.js';
import { anys, totAlumnat } from './fitxaalumne.js';

/* Alumnat: cerca per més coses i feina amb molts d'alumnes a la vegada
 * ---------------------------------------------------------------
 * Com la barra de botons d'Alumnat del Gwido, però només amb el que es fa servir: correu, imprimir,
 * categories i descarregar. Els botons valen per als alumnes triats o, si no n'hi ha cap, per a tota la llista filtrada.
 * No s'envia res tot sol ni es toca el Gwido: el correu s'obre al programa de cadascú i les categories es desen a l'app.
 */
const DIA = ['Dilluns', 'Dimarts', 'Dimecres', 'Dijous', 'Divendres', 'Dissabte', 'Diumenge'];
const alumnesN = n => `${n} ${n === 1 ? 'alumne' : 'alumnes'}`;
const unics = l => [...new Set(l.filter(Boolean))];
export const categoriesDe = x => unics(String(x.reg?.categories || '').split(',').map(t => t.trim()));

// ---------- Cerca ----------
/* «Alumnes que [venen] [divendres] i que [no] [són al grup] [Banda]…»: tantes condicions com es vulgui.
 * Cada camp: [com es llegeix, ordre de les opcions o tipus de casella, x → valors de l'alumne]. */
const sessionsDe = x => x.grups.flatMap(g => g.sessions.filter(s => !s.fins || s.fins >= isoDia(new Date())));
const telefonsDe = x => unics([...x.familia.flatMap(t => t.telefons), x.mobil]);
const correusDe = x => unics([...x.familia.flatMap(t => t.correus), x.correu]);
const FALTES = {
  correu: x => !correusDe(x).length, telèfon: x => !telefonsDe(x).length,
  'un familiar a la fitxa': x => !x.familia.length, 'data de naixement': x => !x.naixement, 'classe a l\'horari': x => !sessionsDe(x).length,
};
const dies = x => unics(sessionsDe(x).map(s => DIA[s.dia].toLowerCase()));
const enOrdre = l => (a, b) => l.indexOf(a) - l.indexOf(b);
const alfabet = (a, b) => a.localeCompare(b, 'ca', { numeric: true });
const DIES_MIN = DIA.map(d => d.toLowerCase());
const num = t => { const [h, m] = String(t).split(':'); return h * 60 + +(m || 0); };
const CAMPS = {
  programa: ['fan (ensenyament)', enOrdre(ORDRE_PROGRAMES), x => x.programes],
  instrument: ['toquen o fan', alfabet, x => x.instruments],
  dia: ['venen el', enOrdre(DIES_MIN), dies],
  prof: ['tenen classe amb', alfabet, (x, M) => unics([...x.profs, ...sessionsDe(x).map(s => M?.profs[s.profId]?.nom || M?.equips[s.equipId]?.nom)])],
  grup: ['són al grup', alfabet, x => x.grups.filter(g => g.permanent).map(g => g.mostra)],
  assignatura: ['fan l\'assignatura', alfabet, x => unics(x.grups.map(g => g.assig))],
  curs: ['fan el curs', alfabet, x => unics(Object.values(x.cursDe))],
  seu: ['fan classe a la seu', alfabet, (x, M) => unics([...sessionsDe(x).map(s => M?.espais[s.espaiId]?.edifici), !x.grups.length && x.reg?.seu])],
  aula: ['fan classe a l\'aula', alfabet, (x, M) => unics(sessionsDe(x).map(s => M?.espais[s.espaiId]?.nom))],
  desde: ['tenen classe a partir de les', 'time', (x, M, v) => sessionsDe(x).some(s => s.ini >= num(v))],
  abans: ['tenen classe abans de les', 'time', (x, M, v) => sessionsDe(x).some(s => s.ini < num(v))],
  ndies: ['venen (dies per setmana)', alfabet, x => { const n = dies(x).length; return n ? [n === 1 ? '1 dia' : `${n} dies`] : []; }],
  edatMin: ['tenen com a mínim (anys)', 'number', (x, M, v) => { const e = anys(x.naixement); return e != null && e >= +v; }],
  edatMax: ['tenen com a màxim (anys)', 'number', (x, M, v) => { const e = anys(x.naixement); return e != null && e <= +v; }],
  naixement: ['varen néixer l\'any', alfabet, x => (x.naixement ? [x.naixement.slice(0, 4)] : [])],
  mes: ['fan anys el mes de', enOrdre(MESOS), x => (x.naixement ? [MESOS[+x.naixement.slice(5, 7) - 1]] : [])],
  categoria: ['tenen la categoria', alfabet, categoriesDe],
  germans: ['tenen germans', () => 0, x => (x.germans ? ['al centre'] : [])],
  falta: ['els falta', enOrdre(Object.keys(FALTES)), x => Object.keys(FALTES).filter(k => FALTES[k](x))],
};
const deLlista = c => typeof CAMPS[c][1] === 'function';
// Dos alumnes que comparteixen un tutor (al Gwido) són germans
export function marcaGermans(llista) {
  const n = {};
  const tutors = x => unics(x.fitxa?.dades?.tutors || []);
  llista.filter(x => !x.baixa).forEach(x => tutors(x).forEach(t => { n[t] = (n[t] || 0) + 1; }));
  llista.forEach(x => { x.germans = tutors(x).some(t => n[t] > 1); });
}
export const cercaBuida = () => ({ totes: true, condicions: [] });
const valida = c => CAMPS[c.camp] && String(c.valor || '').trim() !== '';
const una = (x, c, M) => { const f = CAMPS[c.camp], si = deLlista(c.camp) ? f[2](x, M).includes(c.valor) : f[2](x, M, c.valor); return c.no ? !si : si; };
export function compleix(x, cerca, M) {
  const l = cerca.condicions.filter(valida);
  return !l.length || (cerca.totes ? l.every(c => una(x, c, M)) : l.some(c => una(x, c, M)));
}
export const nCondicions = cerca => cerca.condicions.filter(valida).length;
export const textCerca = cerca => cerca.condicions.filter(valida).map(c => `${c.no ? 'no ' : ''}${CAMPS[c.camp][0].replace(/ \(.*\)$/, '')} ${c.valor}${/^edat/.test(c.camp) ? ' anys' : ''}`).join(cerca.totes ? ' i ' : ' o ');

/* Pinta les condicions dins «el» i les manté; canvia() quan la llista s'ha de tornar a filtrar */
export function pintaCerca(el, llista, M, cerca, canvia) {
  const opcions = {};
  const valors = c => opcions[c] ||= unics(llista.flatMap(x => CAMPS[c][2](x, M))).sort(CAMPS[c][1]);
  const camps = Object.keys(CAMPS).filter(c => !deLlista(c) || valors(c).length || cerca.condicions.some(k => k.camp === c));
  const valor = (c, i) => {
    const nom = `aria-label="Valor de la condició ${i + 1}" data-valor`;
    if (!deLlista(c.camp)) return `<input type="${CAMPS[c.camp][1]}" ${CAMPS[c.camp][1] === 'number' ? 'min="0" max="120" inputmode="numeric" placeholder="p. ex. 12"' : ''} value="${esc(c.valor)}" ${nom}>`;
    const l = valors(c.camp);
    return `<select ${nom}><option value="">Triau…</option>${(c.valor && !l.includes(c.valor) ? [c.valor, ...l] : l).map(v => `<option ${v === c.valor ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  };
  const pinta = focus => {
    if (!cerca.condicions.length) cerca.condicions.push({ camp: camps[0], no: false, valor: '' });
    const n = cerca.condicions.length;
    el.innerHTML = `${n > 1 ? `<label class="cq-mode">Han de complir<select data-mode><option value="totes">totes les condicions</option><option value="alguna" ${cerca.totes ? '' : 'selected'}>almenys una condició</option></select></label>` : ''}
      ${cerca.condicions.map((c, i) => `<div class="cq-fila" data-i="${i}"><span class="cq-lligam">${i ? (cerca.totes ? 'i que' : 'o que') : 'Alumnes que'}</span>
        <select data-no aria-label="Sí o no"><option value="">sí</option><option value="1" ${c.no ? 'selected' : ''}>no</option></select>
        <select data-camp aria-label="Condició ${i + 1}">${camps.map(k => `<option value="${k}" ${k === c.camp ? 'selected' : ''}>${esc(CAMPS[k][0])}</option>`).join('')}</select>
        ${valor(c, i)}<button type="button" class="cq-treu" data-treu aria-label="Treu la condició ${i + 1}" ${n === 1 && !c.valor ? 'disabled' : ''}>×</button></div>`).join('')}
      <button type="button" class="btn btn-ghost" data-mes-condicions>+ Una altra condició</button>`;
    if (focus) $(focus, el)?.focus();
  };
  el.onchange = e => {
    const t = e.target;
    e.stopPropagation();
    if (t.matches('[data-mode]')) { cerca.totes = t.value === 'totes'; pinta('[data-mode]'); canvia(); return; }
    const i = +t.closest('[data-i]').dataset.i, c = cerca.condicions[i];
    if (t.matches('[data-no]')) c.no = !!t.value;
    if (t.matches('[data-camp]')) { c.camp = t.value; c.valor = ''; pinta(`[data-i="${i}"] [data-valor]`); }
    if (t.matches('[data-valor]')) { c.valor = t.value; const b = $(`[data-i="${i}"] [data-treu]`, el); b.disabled = cerca.condicions.length === 1 && !c.valor; }
    canvia();
  };
  el.oninput = e => { if (e.target.matches('input[data-valor]')) { cerca.condicions[+e.target.closest('[data-i]').dataset.i].valor = e.target.value; canvia(); } };
  el.onclick = e => {
    if (e.target.closest('[data-mes-condicions]')) { cerca.condicions.push({ camp: camps.find(k => !cerca.condicions.some(c => c.camp === k)) || camps[0], no: false, valor: '' }); pinta(`[data-i="${cerca.condicions.length - 1}"] [data-camp]`); }
    const t = e.target.closest('[data-treu]');
    if (t) { cerca.condicions.splice(+t.closest('[data-i]').dataset.i, 1); pinta('[data-mes-condicions]'); canvia(); }
  };
  pinta();
}

// ---------- Barra ----------
const ICONES = {
  correu: 'M3 5h18v14H3zM3 6l9 7 9-7', imprimeix: 'M6 9V3h12v6M6 18H3v-8h18v8h-3M6 14h12v7H6z',
  categories: 'M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01', csv: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
};
const boto = (k, text) => `<button type="button" class="btn btn-ghost" data-accio="${k}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONES[k]}"/></svg>${text}</button>`;
export function barra({ visibles, triats, totsTriats }) {
  return `<div class="al-barra${triats ? ' amb-tria' : ''}"><label class="al-tots"><input type="checkbox" data-tria-tots ${totsTriats ? 'checked' : ''}><span>${triats ? `${triats} ${triats === 1 ? 'triat' : 'triats'}` : alumnesN(visibles)}</span></label>
    ${triats ? '<button type="button" class="link" data-treu-tria>Treu la tria</button>' : ''}
    <div class="al-botons">${boto('correu', 'Correu')}${boto('imprimeix', 'Imprimeix')}${boto('categories', 'Categories')}${boto('csv', 'Descarrega')}</div></div>`;
}

// ---------- Correu ----------
// A qui s'escriu: als menors, a la família; als majors d'edat, a ells mateixos. Si no en tenen, a l'altre
const DESTINS = {
  toca: ['A qui toca', 'La família dels menors i, si són majors d\'edat, a ells mateixos.', x => { const f = x.familia.flatMap(t => t.correus), seu = [x.correu].filter(Boolean); return anys(x.naixement) >= 18 ? (seu.length ? seu : f) : f.length ? f : seu; }],
  familia: ['Només a les famílies', 'Tots els tutors que tenen correu.', x => x.familia.flatMap(t => t.correus)],
  alumne: ['Només a l\'alumnat', 'El correu de cada alumne.', x => [x.correu]],
};
const MAX_OBRIR = 40; // amb més adreces, molts programes de correu tallen l'enllaç
export function finestraCorreu(llista, de = '') {
  modal(`<h2>Escriu un correu</h2><p class="muted">Per a ${de ? `${esc(de)} · ` : ''}${alumnesN(llista.length)}. Les adreces van en còpia oculta: ningú no veu les dels altres.</p>
    <fieldset class="al-opcions"><legend>A qui?</legend>${Object.entries(DESTINS).map(([k, [t, d]], i) => `<label><input type="radio" name="desti" value="${k}" ${i ? '' : 'checked'}><span><strong>${t}</strong><small>${d}</small></span></label>`).join('')}</fieldset>
    <div data-resultat aria-live="polite"></div>
    <div class="actions" data-peu></div>`, dlg => {
    const pinta = () => {
      const correus = DESTINS[$('[name=desti]:checked', dlg).value][2];
      const adreces = unics(llista.flatMap(correus).map(c => String(c || '').trim().toLowerCase())), sense = llista.filter(x => !correus(x).some(Boolean));
      $('[data-resultat]', dlg).innerHTML = `<p><strong>${adreces.length} ${adreces.length === 1 ? 'adreça' : 'adreces'}</strong></p>
        ${adreces.length > MAX_OBRIR ? '<p class="note">Són moltes adreces per obrir el correu directament: copiau-les i aferrau-les a la casella «Cco» d\'un correu nou.</p>' : ''}
        ${sense.length ? `<details class="mes-info"><summary>${alumnesN(sense.length)} sense adreça</summary><p>${sense.map(x => esc(x.nom)).join(', ')}</p></details>` : ''}`;
      const pocs = adreces.length <= MAX_OBRIR;
      $('[data-peu]', dlg).innerHTML = !adreces.length ? '<button type="button" class="btn btn-ghost" data-close>Tanca</button>'
        : `${pocs ? `<a class="btn" href="mailto:?bcc=${esc(adreces.map(encodeURIComponent).join(','))}">Obre el correu</a>` : ''}<button type="button" class="btn${pocs ? ' btn-ghost' : ''}" data-copia>Copia les adreces</button><button type="button" class="btn btn-ghost" data-close>Tanca</button>`;
      const c = $('[data-copia]', dlg);
      if (c) c.onclick = () => copia(adreces.join(', '));
    };
    $$('[name=desti]', dlg).forEach(r => { r.onchange = pinta; });
    pinta();
  });
}

// Des de la pàgina d'un grup, una assignatura o un professor (només l'equip directiu pot llegir els correus de tothom)
export async function correuDe(M, ids, nom) {
  const hi = new Set(ids.map(String));
  try { finestraCorreu((await totAlumnat(M)).filter(x => !x.baixa && hi.has(String(x.id))), nom); }
  catch (e) { avisa(`No s'han pogut llegir els correus: ${e.message}`); }
}

// ---------- Imprimir ----------
const queFa = x => [x.instrument.nom, x.programes[0]].filter(Boolean).join(' · ');
const taula = (cap, files) => `<table><thead><tr>${cap.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${files.join('')}</tbody></table>`;
const fila = cels => `<tr>${cels.map(c => `<td>${c}</td>`).join('')}</tr>`;
const FULLS = {
  contacte: ['Llista de contacte', 'Família, telèfons i correus.', l => taula(['Alumne', 'Què fa', 'Família', 'Telèfons', 'Correus'], l.map(x => fila([`<b>${esc(x.nom)}</b>`, esc(queFa(x)), x.familia.map(t => esc(t.nom)).join('<br>'), telefonsDe(x).map(esc).join('<br>'), correusDe(x).map(esc).join('<br>')])))],
  signatures: ['Full de signatures', 'Per a sortides, reunions o entregues de material.', l => taula(['', 'Alumne', 'Què fa', 'Signatura'], l.map((x, i) => `<tr class="alta"><td>${i + 1}</td><td><b>${esc(x.nom)}</b></td><td>${esc(queFa(x))}</td><td class="signa"></td></tr>`))],
  horaris: ['Horari de cada alumne', 'Un quadre per alumne, per retallar i donar.', (l, M) => l.map(x => {
    const ss = sessionsDe(x).sort((a, b) => a.dia - b.dia || a.ini - b.ini);
    return `<section><h2>${esc(x.nom)}</h2>${ss.length ? taula(['Dia', 'Hora', 'Classe', 'Professorat', 'Aula'], ss.map(s => fila([DIA[s.dia], `${hhmm(s.ini)} – ${hhmm(s.fi)}`, esc(titolClasse(s)), esc(M.profs[s.profId]?.nom || M.equips[s.equipId]?.nom || ''), esc(M.espais[s.espaiId]?.nom || '')]))) : '<p>No té cap classe a l\'horari.</p>'}</section>`;
  }).join('')],
  etiquetes: ['Etiquetes amb el nom', 'Full A4 de 24 etiquetes (70 × 37 mm).', l => `<div class="etiquetes">${l.map(x => `<div><b>${esc(x.nom)}</b><span>${esc(queFa(x))}</span></div>`).join('')}</div>`],
};
const titolClasse = s => (s.grup?.permanent === false ? s.grup.assig || titolSessio(s) : titolSessio(s));
const ESTIL = `body{font:12px/1.4 system-ui,sans-serif;margin:0;color:#111}h1{font-size:18px;margin:0 0 2px}h2{font-size:14px;margin:0 0 6px}header p{margin:0 0 12px;color:#555}
  table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:5px 6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f1f1}tr,section{break-inside:avoid}thead{display:table-header-group}
  .alta td{height:26px;vertical-align:middle}.signa{width:38%}section{padding:0 0 14px;margin:0 0 14px;border-bottom:1px dashed #999}
  button{float:right;font:inherit;padding:8px 14px}@page{size:A4;margin:12mm}@media screen{body{margin:12mm}}@media print{button{display:none}}`;
const ESTIL_ETIQUETES = `@page{margin:0}@media screen{body{margin:0}}header{padding:12px}.etiquetes{display:grid;grid-template-columns:repeat(3,70mm);grid-auto-rows:37mm;width:210mm}
  .etiquetes div{box-sizing:border-box;padding:5mm;overflow:hidden;display:flex;flex-direction:column;justify-content:center;text-align:center;font-size:12px;break-inside:avoid}.etiquetes b{font-size:15px;line-height:1.25}.etiquetes div:nth-child(24n){break-after:page}
  @media print{header{display:none}}`;
export function finestraImprimeix(llista, M) {
  modal(`<h2>Imprimeix</h2><p class="muted">${alumnesN(llista.length)}, per ordre de llista.</p>
    <form data-f><fieldset class="al-opcions"><legend>Què?</legend>${Object.entries(FULLS).map(([k, [t, d]], i) => `<label><input type="radio" name="full" value="${k}" ${i ? '' : 'checked'}><span><strong>${t}</strong><small>${d}</small></span></label>`).join('')}</fieldset>
    <label class="al-titol">Títol del full<input type="text" name="titol" placeholder="p. ex. Concert de Nadal"></label>
    <div class="actions"><button class="btn">Imprimeix</button><button type="button" class="btn btn-ghost" data-close>Cancel·la</button></div></form>`, dlg => {
    const f = $('[data-f]', dlg), camp = $('.al-titol', dlg);
    const ambTitol = () => { camp.hidden = f.full.value === 'etiquetes'; };
    $$('[name=full]', f).forEach(r => { r.onchange = ambTitol; });
    f.onsubmit = e => {
      e.preventDefault();
      const [nom, , cos] = FULLS[f.full.value], titol = f.titol.value.trim() || nom, w = open('', '_blank');
      if (!w) { avisa('El navegador ha bloquejat la finestra nova. Permeteu les finestres emergents d\'aquesta pàgina.'); return; }
      w.document.write(`<!doctype html><html lang="ca"><head><meta charset="utf-8"><title>${esc(titol)}</title><style>${ESTIL}${{ etiquetes: ESTIL_ETIQUETES, contacte: '@page{size:A4 landscape}td:nth-child(4),td:nth-child(5){white-space:nowrap}' }[f.full.value] || ''}</style></head><body>
        <header><button onclick="print()">Imprimeix</button><h1>${esc(titol)}</h1><p>${alumnesN(llista.length)} · ${new Date().toLocaleDateString('ca', { dateStyle: 'long' })}</p></header>${cos(llista, M)}</body></html>`);
      w.document.close();
      dlg.close();
      w.focus();
      setTimeout(() => w.print(), 200);
    };
  });
}

// ---------- Categories ----------
/* desa(fitxes, esborrades): la fitxa de qui encara no en té cap a l'app només hi duu les categories («parcial»);
 * tota la resta continua sortint del Gwido (js/fitxaalumne.js → registreDe). */
export async function finestraCategories(llista, desa, fet) {
  const centre = await dades('centre');
  const noms = unics([...(centre.categoriesAlumnat || []), ...llista.flatMap(categoriesDe)]);
  const te = n => llista.filter(x => categoriesDe(x).includes(n)).length;
  modal(`<h2>Categories</h2><p class="muted">Marcau les que han de tenir ${llista.length === 1 ? esc(llista[0].nom) : `els ${alumnesN(llista.length)}`}. Només es desen a l'app.</p>
    <form data-f><div class="al-cats">${noms.map(n => { const k = te(n); return `<label class="chk"><input type="checkbox" value="${esc(n)}" ${k === llista.length ? 'checked' : ''} ${k && k < llista.length ? 'data-part' : ''}><span>${esc(n)}${k && k < llista.length ? ` <small class="muted">${k} de ${llista.length}</small>` : ''}</span></label>`; }).join('')}</div>
    <label class="al-titol">Una categoria nova<input type="text" name="nova" maxlength="60"></label>
    <div class="actions"><button class="btn">Desa</button><button type="button" class="btn btn-ghost" data-close>Cancel·la</button></div></form>`, dlg => {
    const f = $('[data-f]', dlg), caixes = $$('.al-cats input', f), tocades = new Set();
    // Les que només tenen alguns queden com estan si no es toquen
    caixes.forEach(c => { c.indeterminate = c.hasAttribute('data-part'); c.onchange = () => tocades.add(c); });
    f.onsubmit = async e => {
      e.preventDefault();
      const nova = f.nova.value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
      const jaHiEs = noms.find(n => normalitza(n) === normalitza(nova));
      const posa = [...tocades].filter(c => c.checked).map(c => c.value).concat(nova ? jaHiEs || nova : []), lleva = [...tocades].filter(c => !c.checked).map(c => c.value).filter(n => !posa.includes(n));
      const canviats = [], esborrats = [];
      for (const x of llista) {
        const abans = categoriesDe(x), ara = unics([...abans.filter(n => !lleva.includes(n)), ...posa]);
        if (ara.join() === abans.join()) continue;
        if (x.reg?.parcial && !ara.length) esborrats.push(x.reg.id);
        else canviats.push({ ...(x.reg || { id: crypto.randomUUID?.() || 'a' + Date.now() + Math.random().toString(16).slice(2), gwidoId: x.id, nom: x.nom, llinatges: '', estat: 'actiu', parcial: true, creat: new Date().toISOString() }), categories: ara.join(', '), modificat: new Date().toISOString() });
      }
      const n = canviats.length + esborrats.length;
      if (!n) { dlg.close(); return; }
      const b = $('.actions .btn', f);
      b.disabled = true;
      let on;
      try { on = await desa(canviats, esborrats); } catch (err) { b.disabled = false; avisa(`No s'ha pogut desar: ${err.message}`); return; }
      dlg.close();
      toast(ambServidor && on === 'local' ? 'Desat només en aquest navegador: el servidor encara no guarda les fitxes.' : `Categories desades: ${alumnesN(n)}.`);
      fet();
    };
  });
}
