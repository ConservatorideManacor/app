import { marcaProf } from './professorat.js';
import { $, $$, esc, ORDRE_PROGRAMES, nomGrup, dades, oblidaDades, posaFontConfig, store, aplicaColorCentre, COLOR_PER_DEFECTE, COLORS_PROGRAMES, confirma, avisa, demana, toast, nomItinerari, normalitza, fitxa, grupsApp, quadreBloc, ACTIVITATS, RODA, tipusHoresDe, activitatsDe } from './util.js';
import { gestioAlumnat } from './alumnat.js';
import { resumErrors } from './revisio.js';
import { ambServidor, perfil, configServidor, fitxes } from './servidor.js';
import { carregaModel, GWIDO } from './horaris.js';

/* Configuració del centre (equip directiu)
 * ---------------------------------------------------------------
 * Perquè cada centre pugui adaptar l'app sense tocar el codi: dades del centre, opcions,
 * ensenyaments i programes, grups i especialitats. Cada bloc és el mateix JSON que hi ha a
 * data/<bloc>.json; si el centre en desa una versió, l'app fa servir aquella (vegeu dades() a util.js).
 * On es desa: a la taula «configuracio» del servidor si existeix; si no, només en aquest navegador.
 */

export const BLOCS = { centre: 'Centre', opcions: 'Opcions', ensenyaments: 'Ensenyaments', grups: 'Grups', especialitats: 'Especialitats', tutories: 'Tutories' };
// Pestanyes de la pàgina: cadascuna edita un bloc (Assignatures és una altra manera de veure Ensenyaments)
const PESTANYES = {
  resum: { nom: 'Resum', bloc: null },
  centre: { nom: 'Centre', bloc: 'centre', que: 'Nom, color, curs, avaluacions, seus i aules' },
  ensenyaments: { nom: 'Ensenyaments', bloc: 'ensenyaments', que: 'Famílies, programes, itineraris, cursos i preus' },
  assignatures: { nom: 'Assignatures', bloc: 'ensenyaments', que: 'Totes les assignatures i on s\'imparteixen' },
  grups: { nom: 'Grups', bloc: 'grups', que: 'Grups, família i places' },
  especialitats: { nom: 'Especialitats', bloc: 'especialitats', que: 'Instruments i departaments' },
  tutories: { nom: 'Professor tutor', bloc: 'tutories', que: 'El professor que fa el seguiment de cada alumne' },
  opcions: { nom: 'Opcions', bloc: 'opcions', que: 'Dies lectius, horari i permisos' },
};
const LOCAL = nom => 'config.' + nom;

// ---------- On es desa ----------
// { mode: 'servidor', files: {clau: {dades, actualitzat, per}} } | { mode: 'local', motiu }
let estatP = null;
async function estat() {
  if (estatP) return estatP;
  if (!ambServidor) return { mode: 'local', motiu: 'sense-servidor' };
  if (!(await perfil())) return { mode: 'local', motiu: 'sense-sessio' }; // no es guarda: encara no ha entrat
  return estatP = configServidor.totes()
    .then(f => f ? pujaLocals(Object.fromEntries(f.map(x => [x.clau, x]))).then(files => ({ mode: 'servidor', files })) : { mode: 'local', motiu: 'sense-taula' })
    .catch(e => { estatP = null; throw e; });
}
/* Quan ja hi ha la taula al servidor: els blocs que s'havien desat només en aquest navegador
 * (mentre no hi era) es pugen, si el servidor encara no en té cap versió. Només ho fa un admin. */
async function pujaLocals(files) {
  if ((await perfil().catch(() => null))?.rol !== 'admin') return files;
  for (const nom of Object.keys(BLOCS)) {
    const l = store.get(LOCAL(nom), null);
    if (!l) continue;
    try {
      if (!files[nom]) { await configServidor.desa(nom, l); files[nom] = { clau: nom, dades: l, actualitzat: new Date().toISOString() }; }
      localStorage.removeItem('cm.' + LOCAL(nom));
    } catch (e) { console.warn('No s\'ha pogut pujar la configuració local', nom, e); }
  }
  return files;
}
/* «grups-app»: el que s'ha editat a la pàgina de cada grup i tothom ha de veure igual (títol, programa, places…).
 * El fa l'app a partir dels horaris (js/canvisgrup.js, perATothom); no és cap bloc que s'editi aquí. */
const GRUPS_APP = 'grups-app';
export async function desaGrupsApp(d) {
  const s = await estat(), abans = s.mode === 'servidor' ? s.files[GRUPS_APP]?.dades : store.get(LOCAL(GRUPS_APP), null);
  if (JSON.stringify(abans || {}) !== JSON.stringify(d)) {
    if (s.mode === 'servidor') await configServidor.desa(GRUPS_APP, d); else store.set(LOCAL(GRUPS_APP), d);
  }
  estatP = null; oblidaDades(GRUPS_APP); oblidaDades('grups');
}
posaFontConfig(async nom => {
  if (!(nom in BLOCS) && nom !== GRUPS_APP) return null;
  const s = await estat();
  return s.mode === 'servidor' ? s.files[nom]?.dades ?? null : store.get(LOCAL(nom), null);
});
export function oblidaConfiguracio() { estatP = null; oblidaDades(); }

async function desa(nom, d) {
  const s = await estat();
  if (s.mode === 'servidor') await configServidor.desa(nom, d);
  else store.set(LOCAL(nom), d);
  estatP = null; oblidaDades(nom);
  if (nom === 'centre') aplicaColorCentre(d.color);
  if (nom === 'opcions') dades('opcions').catch(() => {}); // colors dels programes a punt per a l'horari
}
async function restaura(nom) {
  const s = await estat();
  if (s.mode === 'servidor') await configServidor.esborra(nom);
  else try { localStorage.removeItem('cm.' + LOCAL(nom)); } catch { /* */ }
  estatP = null; oblidaDades(nom);
  if (nom === 'centre') dades('centre').then(c => aplicaColorCentre(c.color)).catch(() => {});
  if (nom === 'opcions') dades('opcions').catch(() => {});
}

// ---------- Camins dins l'objecte («edificis.0.espais.3.nom») ----------
const get = (o, c) => c.split('.').reduce((x, k) => x?.[k], o);
function set(o, c, v) {
  const ks = c.split('.'), last = ks.pop();
  const t = ks.reduce((x, k) => x[k] ??= {}, o);
  if (v === undefined) delete t[last]; else t[last] = v;
}
const nouId = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// ---------- Camps ----------
// tipus: text, area, num, date, time, check, select, linies (llista de textos), mapa (clau = nom), membre (casella dins una llista)
function input(d, c, t = 'text', o = {}) {
  const v = get(d, c);
  const a = `data-c="${esc(c)}" data-t="${t}"${o.ro ? ' readonly tabindex="-1"' : ''}${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.llista ? ` list="${o.llista}"` : ''}`;
  switch (t) {
    case 'area': return `<textarea ${a} rows="${o.files || 2}">${esc(v ?? '')}</textarea>`;
    case 'check': return `<input type="checkbox" ${a} ${v ? 'checked' : ''}>`;
    case 'num': return `<input type="number" ${a} value="${esc(v ?? '')}" ${o.min != null ? `min="${o.min}"` : ''} step="${o.pas || 'any'}" style="max-width:${o.w || '9em'}">`;
    case 'date': case 'time': return `<input type="${t}" ${a} value="${esc(v ?? '')}">`;
    case 'color': return `<input type="color" ${a} value="${esc(v || COLOR_PER_DEFECTE)}" style="width:64px;height:40px;padding:3px">`;
    case 'llista': return `<input type="text" ${a} value="${esc((v || []).join(', '))}">`;
    case 'selnum': case 'selopc':
    case 'select': return `<select ${a}${o.w ? ` style="min-width:0;width:${o.w}"` : ''}>${(o.op || []).map(([k, n]) => `<option value="${esc(k)}" ${String(v ?? '') === String(k) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    case 'linies': return `<textarea ${a} rows="${o.files || 6}">${esc((v || []).join('\n'))}</textarea>`;
    case 'mapa': return `<textarea ${a} rows="${o.files || 6}">${esc(Object.entries(v || {}).map(([k, n]) => `${k} = ${n}`).join('\n'))}</textarea>`;
    default: return `<input type="text" ${a} value="${esc(v ?? '')}">`;
  }
}
const camp = (d, c, etiqueta, t, o = {}) => t === 'check'
  ? `<label class="chk ${o.full ? 'full' : ''}">${input(d, c, t, o)} ${etiqueta}</label>`
  : `<label class="${o.full ? 'full' : ''}">${etiqueta}${input(d, c, t, o)}${o.ajuda ? `<small class="muted">${o.ajuda}</small>` : ''}</label>`;

function llegeix(el) {
  const t = el.dataset.t, v = el.value;
  if (t === 'check') return el.checked;
  if (t === 'num' || t === 'selnum') return v === '' ? undefined : Number(v);
  if (t === 'selopc') return v || undefined;
  if (t === 'llista') { const l = v.split(',').map(x => x.trim()).filter(Boolean); return l.length ? l : undefined; }
  if (t === 'linies') return v.split('\n').map(s => s.trim()).filter(Boolean);
  if (t === 'mapa') return Object.fromEntries(v.split('\n').map(s => s.split('=')).filter(p => p.length > 1 && p[0].trim()).map(([k, ...n]) => [k.trim(), n.join('=').trim()]));
  return v;
}

/* Taula editable d'una llista d'objectes. cols: [{k, e (etiqueta), t, ...opcions de input}]
 * nou: objecte per a cada fila nova («id: '@'» → se'n genera un) */
function taula(d, c, cols, { afegeix = 'Afegeix', nou = {}, cerca = false, ordena = false } = {}) {
  const llista = get(d, c) || [];
  return `<div class="cfg-taula">${cerca ? `<input type="search" class="cfg-cerca" placeholder="Cerca…" aria-label="Cerca a la llista">` : ''}
    <div class="taula-scroll"><table><thead><tr>${cols.map(x => `<th>${x.e}</th>`).join('')}<th></th></tr></thead><tbody>
    ${llista.map((_, i) => `<tr>${cols.map(x => `<td>${input(d, `${c}.${i}.${x.k}`, x.t, x)}</td>`).join('')}
      <td class="num cfg-fila-acc">${ordena ? `<button type="button" class="btn btn-sm btn-ghost" data-mou="${esc(c)}.${i}" data-dir="-1" title="Puja" aria-label="Puja" ${i ? '' : 'disabled'}>↑</button><button type="button" class="btn btn-sm btn-ghost" data-mou="${esc(c)}.${i}" data-dir="1" title="Baixa" aria-label="Baixa" ${i < llista.length - 1 ? '' : 'disabled'}>↓</button>` : ''}<button type="button" class="btn btn-sm btn-ghost" data-treu="${esc(c)}.${i}" title="Treu aquesta fila" aria-label="Treu">✕</button></td></tr>`).join('')}
    </tbody></table></div>
    <button type="button" class="btn btn-sm btn-ghost" data-afegeix="${esc(c)}" data-nou="${esc(JSON.stringify(nou))}">+ ${afegeix}</button></div>`;
}
const targeta = (titol, cos, explica = '') => `<section class="card"><h2>${titol}</h2>${explica ? `<p class="muted" style="margin-top:-4px">${explica}</p>` : ''}${cos}</section>`;
const suposicio = t => `<p class="cfg-suposicio"><b>Per confirmar:</b> ${t}</p>`;

// ---------- Ensenyaments: programes, plans d'estudis i catàleg d'assignatures ----------
const ordinal = n => n + ({ 1: 'r', 2: 'n', 3: 'r', 4: 't' }[n] || 'è');
const nomCurs = n => /^\d+$/.test(n) ? ordinal(+n) + ' curs' : n;
const perNum = (a, b) => (+a || 0) - (+b || 0) || String(a).localeCompare(String(b));
const hores = l => {
  const m = (l || []).reduce((s, a) => s + (a.obligatori && a.especialitat !== 2 ? +a.minuts || 0 : 0), 0);
  return m ? `${Math.floor(m / 60) ? Math.floor(m / 60) + ' h' : ''}${m % 60 ? ' ' + (m % 60) + ' min' : ''}/setmana`.trim() : '';
};
const nomItin = (d, k) => d.nomsItineraris?.[k] || nomItinerari(k);
const agrupa = (l, f) => l.reduce((o, x) => ((o[f(x)] ||= []).push(x), o), {});
const COLS_PROGRAMA = [{ k: 'nom', e: 'Assignatura', llista: 'cfg-assignatures' }, { k: 'obligatori', e: 'Obligatòria', t: 'check' },
  { k: 'minuts', e: 'Minuts/setmana', t: 'num', min: 0, pas: 5, w: '7em' }, { k: 'preu', e: 'Preu (€)', t: 'num', min: 0, w: '7em', ph: 'inclòs' },
  { k: 'inactiu', e: 'No s\'oferta', t: 'check' }];
const COLS_PLA = [{ k: 'nom', e: 'Assignatura', llista: 'cfg-assignatures' }, { k: 'obligatori', e: 'Obligatòria', t: 'check' },
  { k: 'especialitat', e: 'Especialitat', t: 'selnum', op: [['', '—'], [1, '1a'], [2, '2a']], w: '5em' },
  { k: 'minuts', e: 'Minuts/setm.', t: 'num', min: 0, pas: 5, w: '5.5em' }, { k: 'preu', e: 'Preu extra (€)', t: 'num', min: 0, w: '6em' },
  { k: 'gwido', e: 'Nom al Gwido', t: 'llista', ph: 'separats per comes' }];

function botoMou(cami, i, n, que) {
  return `<button type="button" class="btn btn-sm btn-ghost" data-mou="${cami}" data-dir="-1" ${i ? '' : 'disabled'} title="Mou amunt ${que}">↑ Amunt</button>
    <button type="button" class="btn btn-sm btn-ghost" data-mou="${cami}" data-dir="1" ${i < n - 1 ? '' : 'disabled'} title="Mou avall ${que}">↓ Avall</button>`;
}

export function catalegAssignatures(d) {
  const m = new Map();
  const posa = (a, fam, lloc, curs) => {
    const nom = String(a.nom || '').trim();
    if (!nom) return;
    if (!m.has(nom)) m.set(nom, { nom, n: 0, minuts: new Set(), llocs: {} });
    const e = m.get(nom);
    e.n++; if (a.minuts) e.minuts.add(a.minuts);
    const l = (e.llocs[fam] ||= new Map());
    if (!l.has(lloc)) l.set(lloc, new Set());
    if (curs) l.get(lloc).add(curs);
  };
  for (const f of d.families || []) {
    for (const p of f.programes || []) for (const a of p.apartats || []) posa(a, f.nom, p.nom);
    for (const [I, cs] of Object.entries(f.plans || {})) for (const [n, pl] of Object.entries(cs)) for (const a of pl.apartats || []) posa(a, f.nom, nomItin(d, I), n);
  }
  return [...m.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
}
const datalistAssignatures = d => `<datalist id="cfg-assignatures">${catalegAssignatures(d).map(a => `<option value="${esc(a.nom)}">`).join('')}</datalist>`;
// Totes les llistes d'assignatures (per reanomenar)
function totsApartats(d) {
  return (d.families || []).flatMap(f => [...(f.programes || []).flatMap(p => p.apartats || []),
    ...Object.values(f.plans || {}).flatMap(cs => Object.values(cs).flatMap(pl => pl.apartats || []))]);
}

function editorPrograma(d, i, j, p, n) {
  const c = `families.${i}.programes.${j}`;
  const info = [p.preu, p.edat, hores(p.apartats), p.inactiu ? 'no s\'oferta' : ''].filter(Boolean).map(esc).join(' · ');
  return `<details class="cfg-sub ${p.inactiu ? 'cfg-inactiu' : ''}" data-k="f${i}p${j}"><summary>${esc(p.nom || 'Programa nou')} <small class="muted">${info}</small></summary>
    <div class="form">${camp(d, `${c}.nom`, 'Programa', 'text', { ajuda: p.alumnes ? 'Té alumnes: si li canviau el nom, revisau les matrícules que ja el tenen.' : '' })}${camp(d, `${c}.preu`, 'Preu', 'text', { ph: 'p. ex. 102,10 €' })}${camp(d, `${c}.edat`, 'Edat', 'text', { ph: 'p. ex. 4-5 anys' })}
      ${camp(d, `${c}.nivells`, 'Nivells o cursos (un per línia)', 'mapa', { files: 3, ajuda: 'Opcional. Escriviu «clau = Nom», p. ex. «1 = 1r d\'iniciació». Surten a la matrícula.' })}
      ${camp(d, `${c}.estils`, 'Estils (un per línia)', 'linies', { files: 3, ajuda: 'Opcional, sobretot per a dansa.' })}
      ${camp(d, `${c}.inactiu`, 'Aquest curs no s\'oferta (s\'amaga a les matrícules noves, però no es perd)', 'check', { full: true })}</div>
    <h3 class="cfg-h3">Assignatures del programa <small class="muted">${hores(p.apartats) ? '· obligatòries: ' + hores(p.apartats) : ''}</small></h3>
    ${taula(d, `${c}.apartats`, COLS_PROGRAMA, { afegeix: 'Afegeix una assignatura', nou: { nom: '', obligatori: true, minuts: 60 }, ordena: true })}
    <p class="cfg-botons cfg-peu"><span>${botoMou(c, j, n, 'el programa')}
      <button type="button" class="btn btn-sm btn-ghost" data-duplica="${c}">Duplica</button></span>
      <button type="button" class="btn btn-sm btn-danger" data-treu="${c}" data-confirma="Segur que voleu treure el programa «${esc(p.nom)}»? Si només ha deixat d'oferir-se, millor marcar «Aquest curs no s'oferta».">Treu aquest programa</button></p></details>`;
}

// Itinerari triat a cada família reglada (es recorda mentre s'edita)
const itinTriat = {};
const cursSeguent = nom => { const m = /^(\d{4})-(\d{4})$/.exec(nom || ''); return m ? `${+m[1] + 1}-${+m[2] + 1}` : ''; };
const unAnyMes = iso => iso ? `${+iso.slice(0, 4) + 1}${iso.slice(4)}` : iso;
const grupsFiltre = { f: '' };
const tutoriesFiltre = { f: '' };
let ctxTutories = null;
// Es pot proposar de tutor? (hi és i no és exprofessor)
const potSerTutor = (M, id) => !!M.profs[id] && !M.profs[id].ex;
// Professor d'instrument: qui li fa més minuts de classe individual
function profInstrument(M, a) {
  const min = {};
  for (const g of (a.grups || []).map(x => M.grups[x]).filter(g => g && !g.permanent))
    for (const s of g.sessions || []) { const p = s.deProf || s.profId; if (p) min[p] = (min[p] || 0) + (s.fi - s.ini); } // el titular, encara que ara el substitueixin
  return Object.entries(min).sort((x, y) => y[1] - x[1])[0]?.[0] || '';
}
async function carregaCtxTutories() {
  try {
    const [M, P] = await Promise.all([carregaModel(), perfil().catch(() => null)]);
    const fs = ambServidor && P?.rol === 'admin' ? await fitxes.totes().catch(() => []) : [];
    const gwido = Object.fromEntries(fs.filter(f => f.tipus === 'alumne' && f.dades?.profTutor).map(f => [f.clau.slice(7), String(f.dades.profTutor)]));
    return { M, gwido };
  } catch (e) { return { M: null, error: e.message }; }
}
function editorPlans(d, i) {
  const f = d.families[i], c = `families.${i}`;
  const itins = Object.keys(f.plans || {});
  const I = itins.includes(itinTriat[f.clau]) ? itinTriat[f.clau] : itins[0];
  const chips = `<div class="chips cfg-itins" role="tablist" aria-label="Itineraris">${itins.map(k => `<button type="button" class="chip" role="tab" aria-pressed="${k === I}" data-itin="${esc(f.clau)}" data-v="${esc(k)}">${esc(nomItin(d, k))} <small>${Object.keys(f.plans[k]).length} cursos</small></button>`).join('')}
    <button type="button" class="chip cfg-chip-nou" data-nou-itin="${i}">+ Itinerari</button></div>`;
  const cap = `<h3 class="cfg-h3">Pla d'estudis <small class="muted">· tria un itinerari i obre un curs per veure'n les assignatures</small></h3>${chips}`;
  if (!I) return cap + '<p class="muted">Encara no hi ha cap itinerari. Afegiu-ne un per posar-hi els cursos i les assignatures.</p>';
  const pI = `${c}.plans.${I}`, cursos = Object.keys(f.plans[I]).sort(perNum);
  return `${cap}<div class="cfg-itin">
    <div class="form">${camp(d, `nomsItineraris.${I}`, 'Nom de l\'itinerari', 'text', { ph: nomItinerari(I) })}</div>
    ${cursos.map(n => {
      const pl = f.plans[I][n], l = pl.apartats || [];
      return `<details class="cfg-sub" data-k="f${i}-${esc(I)}-${esc(n)}"><summary>${esc(nomCurs(n))} <small class="muted">${[`${l.length} assignatures`, pl.preu, hores(l)].filter(Boolean).map(esc).join(' · ')}</small></summary>
        <div class="form">${camp(d, `${pI}.${n}.preu`, 'Preu de la matrícula d\'aquest curs', 'text', { ph: f.preu || 'p. ex. 208,00 €' })}</div>
        ${taula(d, `${pI}.${n}.apartats`, COLS_PLA, { afegeix: 'Afegeix una assignatura', nou: { nom: '', obligatori: true, minuts: 60 }, ordena: true })}
        <p class="cfg-botons"><button type="button" class="btn btn-sm btn-danger" data-treu-curs="${i}|${esc(I)}|${esc(n)}">Treu el ${esc(nomCurs(n))}</button></p></details>`;
    }).join('')}
    <p class="cfg-botons cfg-peu"><span><button type="button" class="btn btn-sm btn-ghost" data-nou-curs="${i}|${esc(I)}">+ Afegeix un curs</button>
      <button type="button" class="btn btn-sm btn-ghost" data-duplica-itin="${i}|${esc(I)}">Duplica l'itinerari</button></span>
      <button type="button" class="btn btn-sm btn-danger" data-treu-itin="${i}|${esc(I)}">Treu l'itinerari «${esc(nomItin(d, I))}»</button></p>
    <p class="muted cfg-nota">Un curs nou copia les assignatures del darrer curs, per no haver-les d'escriure totes. «1a/2a especialitat» marca les assignatures que van lligades a l'instrument principal o al segon instrument.</p>
  </div>`;
}
const clauItin = nom => normalitza(nom).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'ITINERARI';

function reanomena(d, vells, nou) {
  let n = 0;
  for (const a of totsApartats(d)) if (vells.includes(a.nom)) { a.nom = nou; n++; }
  return n;
}
const llistaDe = (d, cami) => { const ks = cami.split('.'), i = +ks.pop(); return [get(d, ks.join('.')), i]; };
const copiaNeta = o => { const c = structuredClone(o); delete c.alumnes; return c; };

/* Botons de l'editor d'ensenyaments (i altres llistes ordenables). Torna true si ha canviat alguna cosa.
 * b._obre: apartat que s'ha d'obrir després de tornar a pintar */
async function accioEnsenyaments(b, d) {
  const x = b.dataset;
  if (x.mou) {
    const [l, i] = llistaDe(d, x.mou), j = i + +x.dir;
    if (!l || j < 0 || j >= l.length) return false;
    [l[i], l[j]] = [l[j], l[i]];
    const m = /^families\.(\d+)(?:\.programes\.(\d+))?$/.exec(x.mou);
    if (m) b._obre = m[2] != null ? `f${m[1]}p${j}` : `f${j}`;
    return true;
  }
  if (x.duplica) {
    const [l, i] = llistaDe(d, x.duplica), c = copiaNeta(l[i]);
    c.nom = (c.nom || '') + ' (còpia)';
    if (c.id) c.id = nouId('nou');
    if (c.clau) c.clau = nouId('f');
    if ('alumnes' in l[i]) c.alumnes = 0;
    l.splice(i + 1, 0, c);
    const m = /^families\.(\d+)\.programes$/.exec(x.duplica.split('.').slice(0, -1).join('.'));
    if (m) b._obre = `f${m[1]}p${i + 1}`;
    return true;
  }
  if (x.itin) { itinTriat[x.itin] = x.v; return true; }
  if (x.filtreTut != null) { tutoriesFiltre.f = x.filtreTut; return 'pinta'; }
  if (x.ompleTut) {
    const { M, gwido } = ctxTutories || {};
    if (!M) return false;
    const t = (d.tutors ||= {});
    let n = 0;
    for (const a of Object.values(M.alumnes)) if (!t[a.id]) { const p = x.ompleTut === 'gwido' ? gwido[a.id] : profInstrument(M, a); if (potSerTutor(M, p)) { t[a.id] = p; n++; } }
    toast(`${n} tutors posats. Revisau-los i desau.`);
    return true;
  }
  if (x.cursSeguent != null) {
    const vell = d.curs?.nom, nou = cursSeguent(vell);
    if (!nou) { await avisa('Escriviu el curs actual com «2026-2027» per poder preparar el següent.'); return false; }
    if (!await confirma(`Es prepararà el curs ${nou}: dates un any endavant i còpia dels períodes d'avaluació de ${vell}. No es desa fins que premeu «Desa».`)) return false;
    d.curs = { ...d.curs, nom: nou, inici: unAnyMes(d.curs.inici), fi: unAnyMes(d.curs.fi) };
    if (!(d.periodesAvaluacio || []).some(p => p.curs === nou))
      d.periodesAvaluacio = [...(d.periodesAvaluacio || []), ...(d.periodesAvaluacio || []).filter(p => p.curs === vell).map(p => ({ ...p, curs: nou, inici: unAnyMes(p.inici), fi: unAnyMes(p.fi) }))];
    toast(`Curs ${nou} preparat. Revisau les dates i desau.`);
    return true;
  }
  if (x.filtreGrups != null) { grupsFiltre.f = x.filtreGrups; b._cap = true; return 'pinta'; }
  if (x.aplicaPlaces != null) {
    const v = b.parentElement.querySelector('[data-places-massiu]').value;
    if (v === '') return false;
    const gs = (d.grups || []).filter(g => !grupsFiltre.f || nomGrup(g).programa === grupsFiltre.f);
    if (!await confirma(`Es posaran ${v} places a ${gs.length} grups. Continuar?`)) return false;
    gs.forEach(g => { g.places = +v; });
    return true;
  }
  if (x.creaPlans) {
    const f = d.families[+x.creaPlans];
    f.plans ||= {}; f.itineraris ||= {};
    b._obre = `f${x.creaPlans}`;
    return true;
  }
  if (x.nouItin || x.duplicaItin) {
    const [fi, I0] = (x.nouItin || x.duplicaItin).split('|'), f = d.families[+fi];
    const nom = await demana(x.duplicaItin ? `Nom del nou itinerari (es copiaran els cursos i les assignatures de «${nomItin(d, I0)}»)` : 'Nom del nou itinerari', { ph: 'p. ex. Cant', ok: 'Crea l\'itinerari' });
    if (!nom) return false;
    let k = clauItin(nom);
    if (f.plans?.[k]) { await avisa(`Ja hi ha un itinerari «${nomItin(d, k)}» en aquest ensenyament.`); return false; }
    const cursos = x.duplicaItin ? Object.fromEntries(Object.entries(f.plans[I0]).map(([n, pl]) => [n, copiaNeta(pl)]))
      : Object.fromEntries(Array.from({ length: f.cursos || 1 }, (_, n) => [String(n + 1), { preu: f.preu || '', apartats: [] }]));
    (f.plans ||= {})[k] = cursos;
    (f.itineraris ||= {})[k] = Object.fromEntries(Object.keys(cursos).map(n => [n, null]));
    (d.nomsItineraris ||= {})[k] = nom;
    itinTriat[f.clau] = k;
    b._obre = `f${fi}`;
    return true;
  }
  if (x.nouCurs) {
    const [fi, I] = x.nouCurs.split('|'), f = d.families[+fi], cs = f.plans[I];
    const ns = Object.keys(cs).sort(perNum), darrer = ns.at(-1);
    const n = String(ns.length ? Math.max(...ns.map(Number).filter(isFinite), 0) + 1 : 1);
    cs[n] = darrer ? copiaNeta(cs[darrer]) : { preu: f.preu || '', apartats: [] };
    if (f.itineraris) (f.itineraris[I] ||= {})[n] = null;
    if (f.cursos && +n > f.cursos) f.cursos = +n;
    b._obre = `f${fi}-${I}-${n}`;
    return true;
  }
  if (x.treuCurs) {
    const [fi, I, n] = x.treuCurs.split('|'), f = d.families[+fi];
    if (!await confirma(`Segur que voleu treure el ${nomCurs(n)} de l'itinerari «${nomItin(d, I)}», amb totes les seves assignatures?`, { ok: 'Treu el curs', perill: true })) return false;
    delete f.plans[I][n]; if (f.itineraris?.[I]) delete f.itineraris[I][n];
    b._obre = `f${fi}`;
    return true;
  }
  if (x.treuItin) {
    const [fi, I] = x.treuItin.split('|'), f = d.families[+fi];
    if (!await confirma(`Segur que voleu treure l'itinerari «${nomItin(d, I)}» de «${f.nom}», amb tots els seus cursos i assignatures?`, { ok: 'Treu l\'itinerari', perill: true })) return false;
    delete f.plans[I]; if (f.itineraris) delete f.itineraris[I];
    if (!d.families.some(g => g.plans?.[I]) && d.nomsItineraris) delete d.nomsItineraris[I];
    b._obre = `f${fi}`;
    return true;
  }
  if (x.unifica) {
    const noms = JSON.parse(x.unifica);
    reanomena(d, noms.slice(1), noms[0]);
    toast(`Unificades com «${noms[0]}». Recordau desar.`);
    return true;
  }
  return false;
}

// ---------- Editors de cada bloc ----------
const EDITORS = {
  centre(d) {
    const tipus = [...new Set((d.edificis || []).flatMap(e => (e.espais || []).map(s => s.tipus)).filter(Boolean))];
    return `<datalist id="cfg-tipus-espai">${tipus.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    ${targeta('Identitat', `<div class="form">${camp(d, 'nom', 'Nom oficial', 'text', { full: true })}${camp(d, 'nomCurt', 'Nom curt (surt a la pestanya del navegador i als calendaris)', 'text')}${camp(d, 'titular', 'Titular', 'text')}${camp(d, 'color', 'Color principal de l\'app', 'color', { ajuda: 'Botons, enllaços i menú. Millor un color fosc perquè el text blanc s\'hi llegeixi bé.' })}${camp(d, 'logo', 'Logo', 'text', { full: true, ph: 'img/logo.png', ajuda: 'Adreça de la imatge del logo (p. ex. img/logo.png o https://…). Surt a la pantalla d\'entrada. Si és buit, s\'hi posa el logo per defecte.' })}</div>`)}
    ${targeta('Curs actual', `<div class="form">${camp(d, 'curs.nom', 'Curs', 'text', { ph: '2026-2027' })}${camp(d, 'curs.inici', 'Comença', 'date')}${camp(d, 'curs.fi', 'Acaba', 'date')}</div>
      <p class="cfg-botons"><button type="button" class="btn btn-sm btn-ghost" data-curs-seguent>Prepara el curs ${esc(cursSeguent(d.curs?.nom) || 'següent')} →</button>
      <span class="muted">Canvia el curs i les dates un any endavant i copia els períodes d'avaluació. Després revisau-ho i desau.</span></p>`)}
    ${targeta('Entitats', taula(d, 'entitats', [{ k: 'nom', e: 'Nom' }, { k: 'abast', e: 'Què inclou', t: 'area' }], { afegeix: 'Afegeix una entitat', nou: { nom: '', abast: '' } }),
      'Si el centre té més d\'una part (per exemple escola municipal i conservatori).')}
    ${targeta('Períodes d\'avaluació', taula(d, 'periodesAvaluacio', [{ k: 'curs', e: 'Curs', ph: '2026-2027' }, { k: 'nom', e: 'Nom' }, { k: 'inici', e: 'Comença', t: 'date' }, { k: 'fi', e: 'Acaba', t: 'date' }],
      { afegeix: 'Afegeix un període', nou: { curs: d.curs?.nom || '', nom: '', inici: '', fi: '' } }))}
    ${targeta('Seus i aules', (d.edificis || []).map((e, i) => `<details class="cfg-sub" data-k="ed${i}" ${i === 0 ? 'open' : ''}><summary>${esc(e.nom || 'Seu nova')} <small class="muted">${(e.espais || []).length} espais</small></summary>
        <div class="form">${camp(d, `edificis.${i}.nom`, 'Nom de la seu', 'text')}${camp(d, `edificis.${i}.lloc`, 'Lloc', 'text')}</div>
        ${taula(d, `edificis.${i}.espais`, [{ k: 'nom', e: 'Espai' }, { k: 'tipus', e: 'Tipus', llista: 'cfg-tipus-espai' }, { k: 'capacitat', e: 'Capacitat', t: 'num', min: 0, pas: 1, w: '6em' }, { k: 'superficie', e: 'm²', t: 'num', min: 0, w: '6em' }],
          { afegeix: 'Afegeix un espai', nou: { nom: '', tipus: 'Aula', id: '@' } })}
        <p style="margin:10px 0 0"><button type="button" class="btn btn-sm btn-danger" data-treu="edificis.${i}" data-confirma="Segur que voleu treure la seu «${esc(e.nom)}» i tots els seus espais?">Treu aquesta seu</button></p></details>`).join('')
      + `<p style="margin:12px 0 0"><button type="button" class="btn btn-sm btn-ghost" data-afegeix="edificis" data-nou="${esc(JSON.stringify({ nom: 'Seu nova', lloc: '', espais: [] }))}">+ Afegeix una seu</button></p>`,
      'Les aules es fan servir als horaris. No canvieu el nom d\'una aula que ja té classes sense revisar després els horaris.')}
    ${targeta('Categories d\'alumnat', `<div class="form">${camp(d, 'categoriesAlumnat', 'Una per línia', 'linies', { full: true, files: 8 })}</div>`, 'Per a descomptes, seguiment i grups especials.')}
    ${targeta('Escales d\'avaluació', taula(d, 'escalesAvaluacio', [{ k: 'nom', e: 'Escala' }, { k: 'graons', e: 'Graons (de més a menys)', ph: 'p. ex. Assolit / En progrés / No assolit' }],
      { afegeix: 'Afegeix una escala', nou: { nom: '', graons: '' }, ordena: true }), 'Les qualificacions que es poden posar a cada tipus d\'avaluació.')}
    ${targeta('Equips del professorat', `<datalist id="cfg-tipus-equip">${[...new Set(['docent', 'de coordinació', 'd\'avaluació', ...(d.equips || []).map(e => e.tipus).filter(Boolean)])].map(t => `<option value="${esc(t)}">`).join('')}</datalist>`
      + '<div class="cfg-equips">' + taula(d, 'equips', [{ k: 'nom', e: 'Equip' }, { k: 'tipus', e: 'Tipus', llista: 'cfg-tipus-equip' }, { k: 'membres', e: 'Membres', t: 'num', ro: true, w: '5em' }],
        { afegeix: 'Afegeix un equip', nou: { nom: '', tipus: 'docent', membres: 0 }, cerca: true }) + '</div>', 'Claustre, coordinacions i equips d\'avaluació. Aquí se\'n canvia el nom i el tipus; <a href="' + GWIDO + '/gestio/equips" target="_blank" rel="noopener">els membres, al Gwido ↗</a>.')}
    ${targeta('Alumnes per curs', taula(d, 'evolucioAlumnes', [{ k: 'curs', e: 'Curs', ph: '2026-2027' }, { k: 'alumnes', e: 'Alumnes', t: 'num', min: 0, pas: 1, w: '7em' }],
      { afegeix: 'Afegeix un curs', nou: { curs: '', alumnes: 0 } }), 'És el gràfic d\'evolució de la pàgina d\'inici.')}`;
  },

  opcions(d) {
    const DIES = [['dl', 'dilluns'], ['dt', 'dimarts'], ['dc', 'dimecres'], ['dj', 'dijous'], ['dv', 'divendres'], ['ds', 'dissabte'], ['dg', 'diumenge']];
    const fets = new Set(d.diesLectius || []);
    return `
    ${targeta('Dies lectius', `<div class="form"><div class="checks full">${DIES.map(([k, n]) => `<label class="chk"><input type="checkbox" data-t="membre" data-c="diesLectius" data-v="${k}" ${fets.has(k) ? 'checked' : ''}> ${n}</label>`).join('')}</div></div>`,
      'Els dies que hi ha classe. Les graelles d\'horaris mostren aquests dies.')}
    ${targeta('Horari de classes per defecte', `<div class="form">${camp(d, 'horari.inici', 'Primera hora', 'time')}${camp(d, 'horari.fi', 'Darrera hora', 'time')}${camp(d, 'horari.durada', 'Durada d\'una classe nova (minuts)', 'num', { min: 5, pas: 5 })}
      ${camp(d, 'horari.pas', 'Les classes comencen cada', 'select', { op: [[5, '5 minuts'], [10, '10 minuts'], [15, '15 minuts'], [30, '30 minuts'], [60, '1 hora']] })}</div>`,
      'És la franja que surt a les graelles d\'horaris quan encara no hi ha classes, i la durada que es proposa en crear una classe.')}
    ${targeta('Colors dels programes', `<div class="cfg-colors">${ORDRE_PROGRAMES.map(p => `<label><input type="color" data-c="colorsProgrames.${esc(p)}" data-t="text" value="${esc(/^#[0-9a-f]{6}$/i.test(d.colorsProgrames?.[p] || '') ? d.colorsProgrames[p] : COLORS_PROGRAMES[p] || '#8b8fa8')}" aria-label="Color de ${esc(p)}"> ${esc(p)}</label>`).join('')}</div>`
      + (Object.keys(d.colorsProgrames || {}).length ? `<p style="margin:10px 0 0"><button type="button" class="btn btn-sm btn-ghost" data-colors-defecte>Torna als colors per defecte</button></p>` : ''),
      'A l\'horari de cada professor, la franja de cada alumne o grup surt del color del seu programa (Música a mida d\'un color, Ensenyaments professionals d\'un altre…).')}
    ${targeta('Activitats puntuals', `<div class="form"><label class="full">Una per línia<textarea data-c="activitatsPuntuals" data-t="linies" rows="3">${esc(activitatsDe(d).join('\n'))}</textarea></label></div>`,
      'El que es fa de tant en tant i no és cap assignatura ni de cap programa. Surt a l\'horari amb el seu nom, i a part a les fitxes.')}
    ${targeta('Hores no lectives', `<div class="form"><label class="full">Un tipus per línia<textarea data-c="horesNoLectives" data-t="linies" rows="5">${esc(tipusHoresDe(d).join('\n'))}</textarea></label></div>`,
      'Els tipus que es poden triar en afegir hores no lectives a un professor. Les activitats puntuals també hi surten.')}
    ${targeta('Qui pot editar els horaris', `<div class="form">${camp(d, 'editenHoraris', 'Poden canviar horaris', 'select', { full: true, op: [['admin', 'Només l\'equip directiu'], ['admin-professor', 'L\'equip directiu i cada professor els dels seus grups']] })}</div>`
      + suposicio('ara mateix el servidor només deixa canviar horaris a l\'equip directiu. Si triau «cada professor», caldrà canviar els permisos del servidor (us ho demanaré abans).'))}
    ${targeta('Contrasenyes', `<div class="form">${camp(d, 'caducitatContrasenya', 'Caduquen cada (dies, 0 = no caduquen mai)', 'num', { min: 0, pas: 1 })}${camp(d, 'llargadaContrasenya', 'Llargada mínima', 'num', { min: 6, pas: 1 })}</div>`
      + suposicio('aquestes dues opcions es desen però encara no s\'apliquen. La caducitat necessita que el servidor recordi quan va canviar la contrasenya cadascú.'))}`;
  },

  ensenyaments(d) {
    const fams = d.families || [];
    const resum = f => [f.reglat ? 'reglat' : '', f.plans ? `${Object.keys(f.plans).length} itineraris` : '', f.programes ? `${f.programes.length} programes` : '',
      (f.programes || []).some(p => p.inactiu) ? `${f.programes.filter(p => p.inactiu).length} no s'oferten` : ''].filter(Boolean).join(' · ');
    return `${datalistAssignatures(d)}
    <section class="card cfg-intro"><h2>Com s'organitza</h2>
      <p class="muted">Cada <b>família</b> agrupa ensenyaments semblants (Sensibilització, Ensenyaments elementals, Dansa…). Dins una família hi ha <b>programes</b> amb les seves assignatures, o bé, als ensenyaments reglats, un <b>pla d'estudis</b> per itineraris i cursos. El que canvieu aquí és el que surt a la matrícula i a «Ensenyaments i preus».</p>
      <div class="chips">${fams.map((f, i) => `<a class="chip" href="#" data-salta-k="f${i}">${esc(f.nom || 'Família nova')}</a>`).join('')}</div></section>
    ${fams.map((f, i) => {
      const c = `families.${i}`;
      return `<details class="card cfg-familia" data-k="f${i}"><summary>${esc(f.nom || 'Família nova')} <small class="muted">${resum(f)}</small></summary>
        <div class="form">${camp(d, `${c}.nom`, 'Nom', 'text')}${camp(d, `${c}.entitat`, 'Entitat', 'text', { llista: 'cfg-entitats' })}${camp(d, `${c}.descripcio`, 'Descripció', 'area', { full: true })}
          ${camp(d, `${c}.reglat`, 'És un ensenyament reglat', 'check')}
          ${f.reglat || f.preu != null ? camp(d, `${c}.preu`, 'Preu', 'text', { ph: 'p. ex. 208,00 €' }) : ''}
          ${f.reglat || f.segonaEspecialitat != null ? camp(d, `${c}.segonaEspecialitat`, 'Preu segona especialitat', 'text', { ph: 'p. ex. 103,00 €' }) : ''}
          ${f.reglat || f.cursos != null ? camp(d, `${c}.cursos`, 'Nombre de cursos', 'num', { min: 1, pas: 1 }) : ''}</div>
        ${f.plans ? editorPlans(d, i) : f.reglat && !f.programes?.length
          ? `<p class="cfg-botons"><button type="button" class="btn btn-sm btn-ghost" data-crea-plans="${i}">+ Organitza'l per itineraris i cursos</button> <span class="muted">o afegiu-hi programes solts a sota.</span></p>` : ''}
        ${f.plans ? '' : `<h3 class="cfg-h3">Programes</h3>${(f.programes || []).map((p, j) => editorPrograma(d, i, j, p, (f.programes || []).length)).join('') || '<p class="muted">Encara no té cap programa.</p>'}
          <p class="cfg-botons"><button type="button" class="btn btn-sm btn-ghost" data-afegeix="${c}.programes" data-nou="${esc(JSON.stringify({ nom: 'Programa nou', preu: '', edat: '', apartats: [] }))}">+ Afegeix un programa</button></p>`}
        <p class="cfg-botons cfg-peu"><span>${botoMou(`families.${i}`, i, fams.length, 'la família')}</span>
          <button type="button" class="btn btn-sm btn-danger" data-treu="families.${i}" data-confirma="Segur que voleu treure tota la família «${esc(f.nom)}» i els seus programes?">Treu aquesta família</button></p>
      </details>`;
    }).join('')}
    <p><button type="button" class="btn btn-sm btn-ghost" data-afegeix="families" data-nou="${esc(JSON.stringify({ clau: '@', nom: 'Família nova', entitat: '', reglat: false, descripcio: '', programes: [] }))}">+ Afegeix una família d'ensenyaments</button></p>
    <datalist id="cfg-entitats">${[...new Set(fams.map(f => f.entitat).filter(Boolean))].map(e => `<option value="${esc(e)}">`).join('')}</datalist>`;
  },

  // Catàleg: totes les assignatures que surten als programes i als plans d'estudis, per reanomenar-les d'un cop
  assignatures(d) {
    const cat = catalegAssignatures(d);
    const semblants = Object.values(agrupa(cat, a => normalitza(a.nom).replace(/\s+/g, ' '))).filter(g => g.length > 1);
    return `${targeta('Assignatures del centre', `
      ${semblants.length ? `<div class="cfg-suposicio"><b>Noms semblants:</b> potser són la mateixa assignatura escrita de maneres diferents.
        <ul>${semblants.map(g => `<li>${g.map(a => `«${esc(a.nom)}»`).join(' i ')} <button type="button" class="btn btn-sm btn-ghost" data-unifica="${esc(JSON.stringify(g.map(a => a.nom)))}">Unifica com «${esc(g[0].nom)}»</button></li>`).join('')}</ul></div>` : ''}
      <div class="cfg-taula cfg-cataleg"><input type="search" class="cfg-cerca" placeholder="Cerca una assignatura…" aria-label="Cerca una assignatura">
      <div class="taula-scroll"><table><thead><tr><th>Assignatura</th><th class="num">Llocs</th><th>Minuts/setmana</th><th>On s'imparteix</th></tr></thead><tbody>
      ${cat.map(a => `<tr><td><input type="text" value="${esc(a.nom)}" data-reanomena="${esc(a.nom)}" aria-label="Nom de l'assignatura"></td>
        <td class="num">${a.n}</td><td>${[...a.minuts].sort((x, y) => x - y).join(', ') || '—'}</td>
        <td class="cfg-llocs">${Object.entries(a.llocs).map(([fam, l]) => `<span><b>${esc(fam)}:</b> ${[...l].map(([que, cs]) => esc(que) + (cs.size ? ' ' + [...cs].sort(perNum).map(ordinal).join(', ') : '')).join(' · ')}</span>`).join('')}</td></tr>`).join('')}
      </tbody></table></div></div>`,
      `${cat.length} assignatures diferents. Si canviau un nom aquí, canvia a tots els programes i cursos on surt. Per afegir-ne o treure'n, anau a la pestanya «Ensenyaments».`)}`;
  },

  // Els grups no duen el prefix del Gwido («EE - », «DA - INI - »): el nom és el normal i es classifiquen pel programa
  grups(d) {
    const l = d.grups || [];
    const prog = g => nomGrup(g).programa;
    const progs = [...new Set([...ORDRE_PROGRAMES, ...l.map(prog)])];
    const ordre = p => ORDRE_PROGRAMES.indexOf(p) + 1 || 99;
    const perProg = agrupa(l.map((g, i) => [g, i]), ([g]) => prog(g));
    const places = l.reduce((t, g) => t + (+g.places || 0), 0), alumnes = l.reduce((t, g) => t + (+g.alumnes || 0), 0);
    const filtre = grupsFiltre.f;
    const ocup = g => { const e = grupsApp()[g.id] || {}, p = +(e.places ?? g.places) || 0, a = +(e.alumnes ?? g.alumnes) || 0, pc = p ? Math.min(100, Math.round(a / p * 100)) : 0;
      return `<span class="cfg-ocup ${!p ? 'buit' : a > p ? 'passat' : a === p ? 'ple' : ''}" title="${a} alumnes de ${p || '?'} places"><i style="width:${pc}%"></i></span><small>${p ? `${a}/${p}` : 'sense places'}</small>`; };
    const fila = ([g, i]) => { const n = nomGrup(g), a = grupsApp()[g.id] || {};
      // El que s'ha editat a la pàgina del grup es canvia allà mateix
      const alla = (k, camp, text) => k in a ? `<a class="lk" href="#/horaris/grup/${encodeURIComponent(g.id)}" title="S'ha editat a la pàgina del grup">${esc(text)}</a>` : camp;
      return `<tr><td>${alla('nomVisible', `<input type="text" data-c="grups.${i}.nomVisible" data-t="text" value="${esc(n.nom)}" aria-label="Nom del grup" ${g.nom && g.nom !== n.nom ? `title="Al Gwido: ${esc(g.nom)}"` : ''}>`, n.nom)}</td>
        <td>${alla('programa', `<select data-c="grups.${i}.programa" data-t="select" aria-label="Programa" ${nomGrup(g.nom).programa === ACTIVITATS ? 'disabled title="És una activitat puntual (Configuració → Opcions)"' : n.programa === RODA ? 'disabled title="És una assignatura amb quadre propi"' : ''}>${progs.map(p => `<option ${p === n.programa ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`, n.programa)}</td>
        <td>${alla('places', input(d, `grups.${i}.places`, 'num', { min: 0, pas: 1, w: '6em' }), a.places)}</td><td>${alla('agrupacio', input(d, `grups.${i}.agrupacio`, 'check'), a.agrupacio ? 'Sí' : 'No')}</td><td class="cfg-ocup-td">${ocup(g)}</td>
        <td class="num cfg-fila-acc"><button type="button" class="btn btn-sm btn-ghost" data-duplica="grups.${i}" title="Duplica el grup">⧉</button><button type="button" class="btn btn-sm btn-ghost" data-treu="grups.${i}" data-confirma="${g.alumnes ? `El grup «${esc(n.nom)}» té ${g.alumnes} alumnes. Segur que el voleu treure?` : ''}" title="Treu el grup" aria-label="Treu">✕</button></td></tr>`; };
    const seccions = Object.entries(perProg).filter(([p]) => !filtre || p === filtre).sort(([a], [b]) => ordre(a) - ordre(b));
    return `${targeta('Grups', `
      <div class="chips cfg-filtre" role="tablist" aria-label="Filtra per programa">
        <button type="button" class="chip" aria-pressed="${!filtre}" data-filtre-grups="">Tots <small>${l.length}</small></button>
        ${Object.entries(perProg).sort(([a], [b]) => ordre(a) - ordre(b)).map(([p, gs]) => `<button type="button" class="chip" aria-pressed="${filtre === p}" data-filtre-grups="${esc(p)}">${esc(p)} <small>${gs.length}</small></button>`).join('')}</div>
      <div class="cfg-taula cfg-grups"><input type="search" class="cfg-cerca" placeholder="Cerca un grup…" aria-label="Cerca un grup">
      <div class="taula-scroll"><table><thead><tr><th>Grup</th><th>Programa</th><th>Places</th><th>Agrupació</th><th>Ocupació</th><th></th></tr></thead><tbody>
      ${seccions.map(([p, gs]) => `<tr class="programa-fila"><th colspan="6">${esc(p)} <small class="muted">${gs.length} grup${gs.length === 1 ? '' : 's'}</small></th></tr>`
        + gs.sort(([x], [y]) => nomGrup(x).nom.localeCompare(nomGrup(y).nom, 'ca', { numeric: true })).map(fila).join('')).join('')}
      </tbody></table></div>
      <p class="cfg-botons"><button type="button" class="btn btn-sm btn-ghost" data-afegeix="grups" data-nou="${esc(JSON.stringify({ id: '@', nom: '', nomVisible: '', programa: filtre || 'Agrupacions', familia: filtre || '', alumnes: 0, places: 15, agrupacio: false }))}">+ Afegeix un grup${filtre ? ' a ' + esc(filtre) : ''}</button>
        <span class="cfg-massiu">Places de tots els grups ${filtre ? 'de ' + esc(filtre) : ''}: <input type="number" min="0" step="1" style="width:6em" data-places-massiu aria-label="Places"> <button type="button" class="btn btn-sm btn-ghost" data-aplica-places>Aplica</button></span></p></div>`,
      `${l.length} grups · ${places} places · ${alumnes} alumnes${places ? ` (${Math.round(alumnes / places * 100)}% d'ocupació)` : ''}. Cada grup va dins el seu programa, sense el prefix del Gwido («EE - », «DA - »…). Els alumnes es porten a Alumnat i les classes a Horaris.`)}`;
  },

  // Professor tutor de cada alumne. Proposa el del Gwido i, si no n'hi ha, el professor d'instrument
  tutories(d) {
    const c = ctxTutories;
    if (!c?.M) return targeta('Tutories', `<p class="muted">Per assignar tutors cal la còpia dels horaris del Gwido (Horaris i aules → Actualitza). ${c?.error ? esc(c.error) : ''}</p>`);
    const { M, gwido } = c, t = d.tutors || {};
    for (const k in t) if (M.profs[t[k]]) t[k] = M.profs[t[k]].id; // professor afegit a mà que després ha sortit al Gwido
    const profs = Object.values(M.profs).filter(p => p.app || M.sessions.some(s => s.profId === p.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
    // Es desa el titular, però mentre és de baixa es mostra qui el substitueix
    const nomP = id => { const p = M.profs[id]; return !p ? '' : p.fora && !p.ex ? `${M.profs[M.quiFa(id)].nom} (substitueix ${p.nom})` : p.nom; };
    const al = Object.values(M.alumnes).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
    const instr = Object.fromEntries(al.map(a => [a.id, profInstrument(M, a)]));
    const f = tutoriesFiltre.f;
    const vist = al.filter(a => !f || (f === 'sense' ? !t[a.id] : f === 'diferent' ? gwido[a.id] && t[a.id] && t[a.id] !== gwido[a.id] : t[a.id] === f));
    const nSense = al.filter(a => !t[a.id]).length, nDif = al.filter(a => gwido[a.id] && t[a.id] && t[a.id] !== gwido[a.id]).length;
    const perTutor = agrupa(al.filter(a => t[a.id]), a => t[a.id]);
    const buitsG = al.filter(a => !t[a.id] && potSerTutor(M, gwido[a.id])).length, buitsI = al.filter(a => !t[a.id] && potSerTutor(M, instr[a.id])).length;
    const opts = `<option value="">— sense tutor —</option>${profs.filter(p => !p.ex && !p.fora).map(p => `<option value="${esc(p.id)}">${esc(p.nom)}</option>`).join('')}`;
    // Un exprofessor només surt a l'alumne que encara el té de tutor: no es perd fins que se'n tria un altre
    const optsDe = id => (id && !profs.some(p => p.id === id && !p.ex && !p.fora) ? opts + `<option value="${esc(id)}">${esc(nomP(id) || id)}${M.profs[id]?.ex ? ` (${marcaProf(M.profs[id]).toLowerCase()})` : ''}</option>` : opts)
      .replace(`value="${esc(id)}"`, `value="${esc(id)}" selected`);
    return `${targeta('Tutories', `
      <div class="chips cfg-filtre">
        <button type="button" class="chip" aria-pressed="${!f}" data-filtre-tut="">Tots <small>${al.length}</small></button>
        <button type="button" class="chip" aria-pressed="${f === 'sense'}" data-filtre-tut="sense">Sense tutor <small>${nSense}</small></button>
        ${Object.keys(gwido).length ? `<button type="button" class="chip" aria-pressed="${f === 'diferent'}" data-filtre-tut="diferent">Diferent del Gwido <small>${nDif}</small></button>` : ''}
        ${Object.entries(perTutor).sort(([a], [b]) => nomP(a).localeCompare(nomP(b), 'ca')).map(([p, l]) => `<button type="button" class="chip" aria-pressed="${f === p}" data-filtre-tut="${esc(p)}">${esc(nomP(p) || p)} <small>${l.length}</small></button>`).join('')}</div>
      ${buitsG || buitsI ? `<p class="cfg-botons">${buitsG ? `<button type="button" class="btn btn-sm" data-omple-tut="gwido">Posa el tutor del Gwido als ${buitsG} que no en tenen</button>` : ''}
        ${buitsI ? `<button type="button" class="btn btn-sm btn-ghost" data-omple-tut="instrument">Posa el professor d'instrument als ${buitsI} que no en tenen</button>` : ''}</p>` : ''}
      <div class="cfg-taula cfg-tutories"><input type="search" class="cfg-cerca" placeholder="Cerca un alumne o professor…" aria-label="Cerca">
      <div class="taula-scroll"><table><thead><tr><th>Alumne/a</th><th>Tutor/a</th><th>Al Gwido</th><th>Professor d'instrument</th></tr></thead><tbody>
      ${vist.map(a => `<tr><td>${fitxa('alumne', a.id, a.nom)}</td>
        <td><select data-c="tutors.${esc(a.id)}" data-t="selopc" aria-label="Tutor de ${esc(a.nom)}">${optsDe(t[a.id] || '')}</select></td>
        <td><small>${esc(nomP(gwido[a.id]) || '—')}</small></td><td><small>${esc(nomP(instr[a.id]) || '—')}</small></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Cap alumne en aquest filtre.</td></tr>'}
      </tbody></table></div></div>`,
      `El tutor o tutora fa el seguiment de l'alumne i és qui parla amb la família. Cada professor veu els seus tutorats a «Els meus alumnes», amb les faltes, els contactes de la família i les reunions que hi ha fet. ${al.length - nSense} de ${al.length} alumnes tenen tutor.`)}`;
  },

  especialitats(d) {
    const deps = Object.entries(d.departaments || {});
    return `${targeta('Departaments', `<div class="form">${camp(d, 'departaments', 'Un per línia, «clau = Nom»', 'mapa', { full: true, files: Math.max(6, deps.length + 1) })}</div>`, 'La clau és un identificador curt sense espais (per exemple «corda»).')}
    ${targeta('Especialitats', taula(d, 'especialitats', [{ k: 'nom', e: 'Nom' }, { k: 'departament', e: 'Departament', t: 'select', op: [['', '—'], ...deps] }, { k: 'ofertaSempre', e: 'S\'oferta sense professor', t: 'check' }, { k: 'alumnes', e: 'Alumnes', t: 'num', ro: true, w: '5em' }],
      { afegeix: 'Afegeix una especialitat', nou: { nom: '', alumnes: 0, departament: '' }, cerca: true }))}`;
  },
};

// Grups: només es desa el nom o el programa quan són diferents del que es dedueix del nom del Gwido
function netejaGrups(d) {
  for (const g of d.grups || []) {
    if (!g.nom) g.nom = g.nomVisible || '';
    const b = nomGrup(g.nom);
    if (!g.nomVisible || g.nomVisible === b.nom) delete g.nomVisible;
    if (!g.programa || g.programa === b.programa) delete g.programa;
    if (!g.familia && g.programa) g.familia = g.programa;
  }
}

// ---------- Comprovacions abans de desar ----------
function errors(nom, d) {
  const e = [];
  const dup = (l, k, que) => { const vist = new Set(); for (const x of l || []) { const v = String(x[k] ?? '').trim().toLowerCase(); if (v && vist.has(v)) e.push(`${que} repetit: «${x[k]}»`); vist.add(v); } };
  if (nom === 'centre') {
    if (!String(d.nom || '').trim()) e.push('Falta el nom del centre.');
    if (d.curs?.inici && d.curs?.fi && d.curs.inici > d.curs.fi) e.push('El curs acaba abans de començar.');
    for (const p of d.periodesAvaluacio || []) if (p.inici && p.fi && p.inici > p.fi) e.push(`El període «${p.nom}» acaba abans de començar.`);
    dup((d.edificis || []).flatMap(x => x.espais || []), 'nom', 'Espai');
  }
  if (nom === 'opcions') {
    if (!(d.diesLectius || []).length) e.push('Marcau almenys un dia lectiu.');
    if (d.horari?.inici && d.horari?.fi && d.horari.inici >= d.horari.fi) e.push('La darrera hora ha de ser després de la primera.');
  }
  if (nom === 'grups') {
    if ((d.grups || []).some(g => !String(g.nomVisible ?? g.nom ?? '').trim())) e.push('Hi ha grups sense nom.');
    const vist = new Set();
    for (const g of d.grups || []) { const n = nomGrup(g), k = normalitza(n.programa + '|' + n.nom); if (vist.has(k)) e.push(`Grup repetit a ${n.programa}: «${n.nom}»`); vist.add(k); }
  }
  if (nom === 'especialitats') { if ((d.especialitats || []).some(x => !String(x.nom || '').trim())) e.push('Hi ha especialitats sense nom.'); dup(d.especialitats, 'nom', 'Especialitat'); }
  if (nom === 'ensenyaments') {
    for (const f of d.families || []) {
      if (!String(f.nom || '').trim()) e.push('Hi ha famílies sense nom.');
      if ((f.programes || []).some(p => !String(p.nom || '').trim())) e.push(`«${f.nom}» té programes sense nom.`);
      dup(f.programes, 'nom', `Programa de «${f.nom}»`);
    }
    if (totsApartats(d).some(a => !String(a.nom || '').trim())) e.push('Hi ha assignatures sense nom (deixau-les buides només si les voleu treure amb ✕).');
  }
  return e;
}

// ---------- Resum: com està la configuració i què convé revisar ----------
function revisions({ centre: c, opcions: o, ensenyaments: e, grups: g, especialitats: es }) {
  const r = [];
  const posa = (pest, k, text) => r.push({ pest, k, text });
  if (c.curs?.fi && c.curs.fi < new Date().toISOString().slice(0, 10)) posa('centre', '', `El curs «${c.curs.nom}» ja ha acabat: és hora de posar el curs nou.`);
  if (!(c.periodesAvaluacio || []).some(p => p.curs === c.curs?.nom)) posa('centre', '', `No hi ha períodes d'avaluació per al curs ${c.curs?.nom || 'actual'}.`);
  (e.families || []).forEach((f, i) => {
    (f.programes || []).forEach((p, j) => {
      if (p.inactiu) return;
      if (!(p.apartats || []).length) posa('ensenyaments', `f${i}p${j}`, `El programa «${p.nom}» no té cap assignatura.`);
      else if (p.apartats.some(a => a.obligatori && !a.minuts)) posa('ensenyaments', `f${i}p${j}`, `«${p.nom}»: hi ha assignatures obligatòries sense minuts per setmana.`);
      if (!p.preu && !(p.apartats || []).some(a => a.preu)) posa('ensenyaments', `f${i}p${j}`, `El programa «${p.nom}» no té preu.`);
    });
    for (const [I, cs] of Object.entries(f.plans || {})) for (const [n, pl] of Object.entries(cs)) {
      const k = `f${i}-${I}-${n}`, que = `${f.nom}, ${nomItin(e, I)} ${ordinal(n)}`;
      if (!(pl.apartats || []).length) posa('ensenyaments', k, `${que}: el curs no té cap assignatura.`);
      if (!pl.preu && !f.preu) posa('ensenyaments', k, `${que}: el curs no té preu.`);
    }
  });
  const cat = catalegAssignatures(e);
  const sembl = Object.values(agrupa(cat, a => normalitza(a.nom).replace(/\s+/g, ' '))).filter(x => x.length > 1);
  for (const x of sembl) posa('assignatures', '', `Assignatures amb noms semblants: ${x.map(a => `«${a.nom}»`).join(' i ')}.`);
  const sensePlaces = (g.grups || []).filter(x => !x.places);
  if (sensePlaces.length) posa('grups', '', `${sensePlaces.length} grups no tenen places: ${sensePlaces.slice(0, 4).map(x => x.nom).join(', ')}${sensePlaces.length > 4 ? '…' : ''}.`);
  const plens = (g.grups || []).filter(x => x.places && x.alumnes > x.places);
  if (plens.length) posa('grups', '', `${plens.length} grups tenen més alumnes que places: ${plens.slice(0, 4).map(x => x.nom).join(', ')}${plens.length > 4 ? '…' : ''}.`);
  const senseDep = (es.especialitats || []).filter(x => !x.departament);
  if (senseDep.length) posa('especialitats', '', `${senseDep.length} especialitats no tenen departament: ${senseDep.slice(0, 5).map(x => x.nom).join(', ')}${senseDep.length > 5 ? '…' : ''}.`);
  if (!(o.diesLectius || []).length) posa('opcions', '', 'No hi ha cap dia lectiu marcat.');
  return r;
}

async function vistaResum(main, s, cap) {
  const B = Object.fromEntries(await Promise.all(Object.keys(BLOCS).map(async k => [k, await dades(k)])));
  const { centre: c, ensenyaments: e, grups: g, especialitats: es } = B;
  const plans = (e.families || []).flatMap(f => Object.values(f.plans || {}).flatMap(cs => Object.values(cs)));
  const progs = (e.families || []).flatMap(f => f.programes || []);
  const places = (g.grups || []).reduce((t, x) => t + (+x.places || 0), 0), ocup = (g.grups || []).reduce((t, x) => t + (+x.alumnes || 0), 0);
  const aules = (c.edificis || []).flatMap(x => x.espais || []);
  const xifres = {
    centre: [`${(c.edificis || []).length} seus`, `${aules.length} espais`, `curs ${c.curs?.nom || '—'}`],
    ensenyaments: [`${(e.families || []).length} famílies`, `${progs.filter(p => !p.inactiu).length} programes`, `${plans.length} cursos reglats`],
    assignatures: [`${catalegAssignatures(e).length} assignatures diferents`],
    grups: [`${(g.grups || []).length} grups`, `${places} places`, places ? `${Math.round(ocup / places * 100)}% ocupades` : ''],
    especialitats: [`${(es.especialitats || []).length} especialitats`, `${Object.keys(es.departaments || {}).length} departaments`],
    tutories: [`${Object.keys(B.tutories?.tutors || {}).length} alumnes amb tutor`],
    opcions: [`${(B.opcions.diesLectius || []).length} dies lectius`, `${B.opcions.horari?.inici || '?'}–${B.opcions.horari?.fi || '?'}`],
  };
  const estatBloc = bloc => {
    const f = s.mode === 'servidor' ? s.files[bloc] : null, l = s.mode === 'local' && store.get(LOCAL(bloc), null);
    return f ? `Personalitzat · ${new Date(f.actualitzat).toLocaleDateString('ca')}${f.per ? ' · ' + esc(f.per) : ''}` : l ? 'Personalitzat en aquest navegador' : 'Valors inicials';
  };
  const rev = revisions(B);
  main.innerHTML = `${cap}
    <div class="grid g3 cfg-resum">${Object.entries(PESTANYES).filter(([k]) => k !== 'resum').map(([k, x]) => `<a class="card cfg-rajola" href="#/configuracio/${k}">
      <span class="cfg-rajola-cap"><b>${x.nom}</b><small class="muted">${estatBloc(x.bloc)}</small></span>
      <span class="cfg-rajola-xifres">${xifres[k].filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('')}</span>
      <small class="cfg-rajola-que">${x.que}</small></a>`).join('')}</div>
    <div data-revisa></div>
    <div data-gestio-alumnat></div>
    <section class="card"><h2>Per començar un centre nou</h2>
      <ol class="cfg-passos"><li><a href="#/configuracio/centre">Centre</a>: nom, color, curs actual, períodes d'avaluació i aules.</li>
        <li><a href="#/configuracio/ensenyaments">Ensenyaments</a>: famílies, programes i plans d'estudis amb les assignatures i els preus.</li>
        <li><a href="#/configuracio/especialitats">Especialitats</a> i departaments.</li>
        <li><a href="#/configuracio/grups">Grups</a> amb les places de cadascun.</li>
        <li><a href="#/configuracio/opcions">Opcions</a>: dies lectius, franja horària i qui pot editar horaris.</li></ol>
      <p class="muted">Podeu copiar tota la configuració d'un altre centre amb «Importa…» i després només canviar el que sigui diferent.</p></section>`;
  // El que falta: a la configuració, a les dades copiades del Gwido i al servidor
  const avisos = rev.map(x => `<li><span class="fila-t"><a class="lk" href="#/configuracio/${x.pest}${x.k ? '/' + encodeURIComponent(x.k) : ''}">${esc(x.text)}</a><small>${PESTANYES[x.pest].nom}</small></span></li>`);
  const pintaRevisa = () => {
    $('[data-revisa]', main).innerHTML = quadreBloc('Coses per revisar', avisos.length ? `<ul class="files">${avisos.join('')}</ul>` : '<p class="muted">Tot en ordre.</p>', { dreta: avisos.length ? `<small>${avisos.length}</small>` : '' });
  };
  gestioAlumnat($('[data-gestio-alumnat]', main));
  const [errors, publica] = await Promise.all([resumErrors().catch(() => null), carregaModel().then(M => M?.publica).catch(() => null)]);
  if (errors?.total) avisos.unshift(`<li><span class="fila-t"><a class="lk" href="#/revisio">${errors.total} ${errors.total === 1 ? 'dada que no lliga' : 'dades que no lliguen'}</a><small>Errors de dades</small></span></li>`);
  if (publica?.falta) avisos.push('<li><span class="fila-t"><strong>Les famílies encara veuen el titular i no qui el substitueix</strong><small>Falta executar el bloc «Substitucions» de supabase/esquema.sql al servidor.</small></span></li>');
  if (publica?.error) avisos.push(`<li><span class="fila-t"><strong>No s'han pogut desar les substitucions per a les famílies</strong><small>${esc(publica.error)}</small></span></li>`);
  if (main.isConnected && $('[data-revisa]', main)) pintaRevisa();
}

// ---------- Vista ----------
let pendents = false; // o bé { bloc, d }: l'esborrany sense desar (es manté entre pestanyes del mateix bloc)
addEventListener('beforeunload', ev => { if (pendents) ev.preventDefault(); });
// Per a l'encaminador: avisar abans de sortir de la pàgina amb canvis sense desar
export const canvisPendents = (hashNou = '') => {
  if (!pendents) return false;
  const m = /^#\/configuracio\/?(\w*)/.exec(hashNou);
  return !(m && PESTANYES[PESTANYES[m[1]] ? m[1] : 'resum'].bloc === pendents.bloc);
};
export const descartaCanvis = () => { pendents = false; };

export async function vistaConfiguracio(main) {
  const [, , p2, p3] = location.hash.split('/');
  const pestanya = PESTANYES[p2] ? p2 : 'resum';
  const nom = PESTANYES[pestanya].bloc;
  const cap = `<div class="page-head"><div><h1>Configuració</h1>
      <p>Com es diu el centre, què s'hi ensenya i com funciona l'app.</p></div>
      <div class="cfg-accions-cap"><button type="button" class="btn btn-ghost btn-sm" data-exporta>Exporta-ho tot</button>
        <label class="btn btn-ghost btn-sm">Importa…<input type="file" accept=".json,application/json" data-importa hidden></label></div></div>
    <nav class="pestanyes-seccio" aria-label="Blocs de configuració">${Object.entries(PESTANYES).map(([k, x]) => `<a href="#/configuracio/${k}" ${k === pestanya ? 'aria-current="page"' : ''}>${x.nom}</a>`).join('')}</nav>`;
  if (!nom) { await vistaResum(main, await estat(), cap); return exportaImporta(main); }
  const [s, original] = await Promise.all([estat(), dades(nom)]);
  const esborrany = pendents && pendents.bloc === nom;
  let d = esborrany ? pendents.d : structuredClone(original);
  if (!esborrany) pendents = false;
  const fila = s.mode === 'servidor' ? s.files[nom] : null;
  const local = s.mode === 'local' && store.get(LOCAL(nom), null);
  const onEs = s.mode === 'servidor'
    ? (fila ? `Aquest bloc té canvis del centre desats al servidor (${new Date(fila.actualitzat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' })}${fila.per ? ', ' + esc(fila.per) : ''}). Tothom els veu.` : 'Aquest bloc encara té els valors inicials. Quan el desau, el veurà tothom.')
    : s.motiu === 'sense-taula'
      ? `<b>Encara no s'ha creat la taula de configuració al servidor.</b> De moment els canvis es desen només en aquest navegador i només els veis vosaltres. ${local ? 'Aquest bloc té canvis desats aquí.' : ''}`
      : `Els canvis es desen en aquest navegador. ${local ? 'Aquest bloc té canvis desats aquí.' : ''}`;

  main.innerHTML = `${cap}
    <p class="cfg-on ${s.motiu === 'sense-taula' ? 'avis' : ''}">${onEs}</p>
    <form class="cfg grid" data-cfg novalidate></form>
    <details class="card cfg-json"><summary>Edició avançada (JSON)</summary>
      <p class="muted">Tot el bloc tal com es desa. Serveix per a les parts que encara no tenen formulari. Els canvis d'aquí s'apliquen al formulari i després cal desar.</p>
      <textarea rows="18" spellcheck="false" data-json></textarea>
      <p><button type="button" class="btn btn-sm btn-ghost" data-aplica-json>Aplica el JSON al formulari</button> <span class="muted" data-json-err></span></p></details>
    <div class="cfg-barra"><span data-estat class="muted">Sense canvis</span>
      <span><button type="button" class="btn btn-ghost" data-desfes disabled>Desfés els canvis</button>
      ${fila || local ? '<button type="button" class="btn btn-danger" data-restaura>Torna als valors inicials</button>' : ''}
      <button type="button" class="btn" data-desa disabled>Desa</button></span></div>`;

  const form = $('[data-cfg]', main), txt = $('[data-json]', main), barra = $('.cfg-barra', main);
  const marca = () => { pendents = { bloc: nom, d }; $('[data-estat]', barra).textContent = 'Hi ha canvis sense desar'; $('[data-estat]', barra).classList.remove('muted'); $('[data-desa]', barra).disabled = false; $('[data-desfes]', barra).disabled = false; };
  const pinta = () => {
    const oberts = new Set($$('details[data-k][open]', form).map(x => x.dataset.k));
    const tancats = new Set($$('details[data-k]:not([open])', form).map(x => x.dataset.k));
    const cerques = $$('.cfg-cerca', form).map(x => x.value);
    const focus = document.activeElement?.closest?.('[data-cfg]') && document.activeElement.dataset.c;
    form.innerHTML = EDITORS[pestanya](d);
    for (const x of $$('details[data-k]', form)) { if (oberts.has(x.dataset.k)) x.open = true; else if (tancats.has(x.dataset.k)) x.open = false; }
    $$('.cfg-cerca', form).forEach((x, i) => { x.value = cerques[i] || ''; filtra(x); });
    if ($('.cfg-json', main).open) txt.value = JSON.stringify(d, null, 1);
    if (focus) $(`[data-c="${CSS.escape(focus)}"]`, form)?.focus({ preventScroll: true });
  };
  const filtra = el => {
    const q = el.value.trim().toLowerCase();
    for (const tr of $$('tbody tr', el.closest('.cfg-taula'))) tr.hidden = !!q && !normalitza(tr.textContent + ' ' + $$('input,select', tr).map(i => i.value).join(' ')).includes(normalitza(q));
  };
  if (pestanya === 'tutories') ctxTutories = await carregaCtxTutories();
  const mk = p3 && /^f(\d+)-(.+)-([^-]+)$/.exec(decodeURIComponent(p3));
  if (mk && d.families?.[+mk[1]]) itinTriat[d.families[+mk[1]].clau] = mk[2];
  pinta();
  if (esborrany) marca();
  // «#/configuracio/ensenyaments/nou-f3»: afegeix ja un programa nou a la família 3 (des d'Ensenyaments i programes)
  const nouP = p3 && /^nou-f(\d+)$/.exec(p3);
  if (nouP) setTimeout(() => { history.replaceState(null, '', '#/configuracio/ensenyaments'); obre('f' + nouP[1]); $(`[data-afegeix="families.${nouP[1]}.programes"]`, form)?.click();
    const n = (d.families[+nouP[1]]?.programes || []).length - 1; $(`[data-c="families.${nouP[1]}.programes.${n}.nom"]`, form)?.select(); });
  else if (p3) setTimeout(() => {
    const k = decodeURIComponent(p3), i = k.startsWith('equip-') ? (d.equips || []).findIndex(e => e.nom === k.slice(6)) : -1;
    if (i < 0) return obre(k);
    // Des de Professorat → Equips: la fila d'aquell equip, amb el cursor al nom
    const el = $(`[data-c="equips.${i}.nom"]`, form);
    el.closest('tr').classList.add('cfg-triada'); el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true });
  });
  // Obri un apartat (i els que el contenen), hi porta la vista i hi posa el cursor
  const obre = k => {
    const det = k && $(`details[data-k="${CSS.escape(k)}"]`, form);
    if (!det) return false;
    for (let x = det; x; x = x.parentElement?.closest('details')) x.open = true;
    det.scrollIntoView({ block: 'center' }); $('input[type=text]', det)?.focus();
    return true;
  };

  form.addEventListener('input', ev => {
    const el = ev.target;
    if (el.classList.contains('cfg-cerca')) return filtra(el);
    if (!el.dataset.c) return;
    if (el.dataset.t === 'membre') {
      const l = new Set(get(d, el.dataset.c) || []);
      el.checked ? l.add(el.dataset.v) : l.delete(el.dataset.v);
      const ordre = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
      set(d, el.dataset.c, [...l].sort((a, b) => ordre.indexOf(a) - ordre.indexOf(b)));
    } else set(d, el.dataset.c, llegeix(el));
    marca();
  });
  // Els selects de departament depenen de la llista de departaments: es tornen a pintar en sortir del camp
  form.addEventListener('change', ev => {
    const el = ev.target;
    if (el.dataset.t === 'mapa' || /\.(nom|nomVisible|programa|places|preu|edat|inactiu|minuts|obligatori|especialitat)$|^nomsItineraris\./.test(el.dataset.c || '')) pinta(); // resums dels títols
    if (el.dataset.reanomena != null) {
      const vell = el.dataset.reanomena, nou = el.value.trim();
      if (!nou || nou === vell) { el.value = vell; return; }
      const n = reanomena(d, [vell], nou);
      marca(); pinta(); toast(`«${vell}» → «${nou}» a ${n} llocs. Recordau desar.`);
    }
  });
  form.addEventListener('click', async ev => {
    const salta = ev.target.closest('[data-salta-k]');
    if (salta) { ev.preventDefault(); const det = $(`details[data-k="${salta.dataset.saltaK}"]`, form); if (det) { det.open = true; det.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    const b = ev.target.closest('button');
    if (!b) return;
    const fet = await accioEnsenyaments(b, d);
    if (fet === 'pinta') return pinta(); // només canvia la vista (filtres), no les dades
    if (fet) { marca(); pinta(); obre(b._obre); return; }
    if (b.hasAttribute('data-colors-defecte')) { delete d.colorsProgrames; marca(); pinta(); return; }
    if (b.dataset.treu) {
      if (b.dataset.confirma && !await confirma(b.dataset.confirma)) return;
      const ks = b.dataset.treu.split('.'), i = +ks.pop();
      get(d, ks.join('.')).splice(i, 1);
      marca(); pinta();
    }
    if (b.dataset.afegeix) {
      const nou = JSON.parse(b.dataset.nou || '{}');
      for (const k in nou) if (nou[k] === '@') nou[k] = nouId(k === 'clau' ? 'f' : 'nou');
      const l = get(d, b.dataset.afegeix) || (set(d, b.dataset.afegeix, []), get(d, b.dataset.afegeix));
      l.push(nou);
      marca(); pinta();
      // Obri el que s'acaba d'afegir i posa-hi el cursor
      const m = /^families\.(\d+)\.programes$/.exec(b.dataset.afegeix);
      const k = m ? `f${m[1]}p${l.length - 1}` : b.dataset.afegeix === 'families' ? `f${l.length - 1}` : b.dataset.afegeix === 'edificis' ? `ed${l.length - 1}` : null;
      if (k && obre(k)) { /* obert */ }
      else if ($(`[data-c^="${CSS.escape(b.dataset.afegeix)}.${l.length - 1}."]:not([readonly])`, form)) { const el = $(`[data-c^="${CSS.escape(b.dataset.afegeix)}.${l.length - 1}."]:not([readonly])`, form); el.closest('tr')?.removeAttribute('hidden'); el.scrollIntoView({ block: 'center' }); el.focus(); }
      else { const t = $(`[data-afegeix="${CSS.escape(b.dataset.afegeix)}"]`, form)?.closest('.cfg-taula'); const tr = t && $$('tbody tr', t).pop(); tr?.hidden && (tr.hidden = false); $('input:not([readonly])', tr)?.focus(); }
    }
  });

  $('.cfg-json', main).addEventListener('toggle', ev => { if (ev.target.open) txt.value = JSON.stringify(d, null, 1); });
  $('[data-aplica-json]', main).onclick = () => {
    try { d = JSON.parse(txt.value); $('[data-json-err]', main).textContent = 'Aplicat. Recordau desar.'; marca(); pinta(); }
    catch (e) { $('[data-json-err]', main).textContent = 'El JSON no és vàlid: ' + e.message; }
  };

  $('[data-desfes]', barra).onclick = () => { d = structuredClone(original); pendents = false; vistaConfiguracio(main); };
  $('[data-desa]', barra).onclick = async ev => {
    const e = errors(nom, d);
    if (e.length) return avisa('No s\'ha desat:\n\n· ' + e.join('\n· '));
    ev.target.disabled = true;
    if (nom === 'grups') netejaGrups(d);
    try { await desa(nom, d); pendents = false; await vistaConfiguracio(main); $('[data-estat]', main).textContent = 'Desat ✓'; }
    catch (err) { ev.target.disabled = false; avisa('No s\'ha pogut desar: ' + err.message); }
  };
  const r = $('[data-restaura]', barra);
  if (r) r.onclick = async () => {
    if (!await confirma(`Es perdran tots els canvis fets a «${BLOCS[nom]}» i es tornarà als valors inicials. Continuar?`)) return;
    try { await restaura(nom); pendents = false; await vistaConfiguracio(main); }
    catch (err) { avisa('No s\'ha pogut restaurar: ' + err.message); }
  };

  exportaImporta(main);
}

// Exportar / importar tota la configuració (per copiar-la a un altre centre o fer-ne còpia)
function exportaImporta(main) {
  $('[data-exporta]', main).onclick = async () => {
    const blocs = Object.fromEntries(await Promise.all(Object.keys(BLOCS).map(async k => [k, await dades(k)])));
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify({ tipus: 'configuracio', exportat: new Date().toISOString(), blocs }, null, 1)], { type: 'application/json' })), download: `configuracio-${new Date().toISOString().slice(0, 10)}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('[data-importa]', main).onchange = async ev => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const blocs = Object.entries(j.blocs || {}).filter(([k, v]) => k in BLOCS && v && typeof v === 'object');
      if (!blocs.length) throw new Error('no hi ha cap bloc de configuració');
      if (!await confirma(`S'importaran i es desaran aquests blocs, i substituiran els actuals:\n\n${blocs.map(([k]) => '· ' + BLOCS[k]).join('\n')}\n\nContinuar?`)) return;
      for (const [k, v] of blocs) await desa(k, v);
      pendents = false; await vistaConfiguracio(main); toast('Importat ✓');
    } catch (err) { avisa('No s\'ha pogut importar: ' + err.message); }
  };
}
