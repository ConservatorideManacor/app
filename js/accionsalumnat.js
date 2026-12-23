import { $, $$, esc, dades, modal, toast, copia, avisa, descarrega, escriuCSV, isoDia, normalitza } from './util.js';
import { hhmm, titolSessio } from './horaris.js';
import { ambServidor } from './servidor.js';
import { anys } from './fitxaalumne.js';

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
export const FILTRES_BUITS = { grup: '', seu: '', dia: '', categoria: '', falta: '', edatDe: '', edatA: '' };
const sessionsDe = x => x.grups.flatMap(g => g.sessions.filter(s => !s.fins || s.fins >= isoDia(new Date())));
const seusDe = (x, M) => unics([...sessionsDe(x).map(s => M?.espais[s.espaiId]?.edifici), !x.grups.length && x.reg?.seu]);
const telefonsDe = x => unics([...x.familia.flatMap(t => t.telefons), x.mobil]);
const correusDe = x => unics([...x.familia.flatMap(t => t.correus), x.correu]);
const FALTES = {
  correu: ['Cap correu', x => !correusDe(x).length],
  telefon: ['Cap telèfon', x => !telefonsDe(x).length],
  familia: ['Família (menors)', x => !x.familia.length && !(anys(x.naixement) >= 18)],
  naixement: ['Data de naixement', x => !x.naixement],
  classe: ['Cap classe a l\'horari', x => !sessionsDe(x).length],
};
const grupsDe = x => x.grups.filter(g => g.permanent).map(g => g.mostra);

export function campsCerca(llista, M, f) {
  const ordena = l => unics(l).sort((a, b) => a.localeCompare(b, 'ca', { numeric: true }));
  const sel = (k, nom, buit, opcions) => (opcions.length > (k === 'seu' ? 1 : 0) || f[k] ? `<label>${nom}<select data-f="${k}"><option value="">${buit}</option>${opcions.map(([v, t]) => `<option value="${esc(v)}" ${f[k] === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : '');
  const igual = l => ordena(l).map(v => [v, v]);
  const dies = unics(llista.flatMap(x => sessionsDe(x).map(s => String(s.dia)))).sort();
  return sel('grup', 'Grup', 'Tots', igual(llista.flatMap(grupsDe))) + sel('dia', 'Dia que ve', 'Tots', dies.map(d => [d, DIA[d]]))
    + sel('seu', 'Seu', 'Totes', igual(llista.flatMap(x => seusDe(x, M)))) + sel('categoria', 'Categoria', 'Totes', igual(llista.flatMap(categoriesDe)))
    + `<div class="al-edat" role="group" aria-label="Edat"><span>Edat</span><div><input type="number" min="0" max="120" inputmode="numeric" placeholder="de" aria-label="Edat mínima" data-f="edatDe" value="${esc(f.edatDe)}"><input type="number" min="0" max="120" inputmode="numeric" placeholder="a" aria-label="Edat màxima" data-f="edatA" value="${esc(f.edatA)}"></div></div>`
    + sel('falta', 'Li falta', 'Res en concret', Object.entries(FALTES).map(([k, [t]]) => [k, t]));
}
export function compleix(x, f, M) {
  const e = f.edatDe || f.edatA ? anys(x.naixement) : null;
  return (!f.grup || grupsDe(x).includes(f.grup)) && (!f.dia || sessionsDe(x).some(s => String(s.dia) === f.dia))
    && (!f.seu || seusDe(x, M).includes(f.seu)) && (!f.categoria || categoriesDe(x).includes(f.categoria))
    && (!f.falta || FALTES[f.falta][1](x)) && (!f.edatDe || (e != null && e >= +f.edatDe)) && (!f.edatA || (e != null && e <= +f.edatA));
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
export function finestraCorreu(llista) {
  modal(`<h2>Escriu un correu</h2><p class="muted">Per a ${alumnesN(llista.length)}. Les adreces van en còpia oculta: ningú no veu les dels altres.</p>
    <fieldset class="al-opcions"><legend>A qui?</legend>${Object.entries(DESTINS).map(([k, [t, d]], i) => `<label><input type="radio" name="desti" value="${k}" ${i ? '' : 'checked'}><span><strong>${t}</strong><small>${d}</small></span></label>`).join('')}</fieldset>
    <div data-resultat aria-live="polite"></div>
    <div class="actions" data-peu></div>`, dlg => {
    const pinta = () => {
      const de = DESTINS[$('[name=desti]:checked', dlg).value][2];
      const adreces = unics(llista.flatMap(de).map(c => String(c || '').trim().toLowerCase())), sense = llista.filter(x => !de(x).some(Boolean));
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
