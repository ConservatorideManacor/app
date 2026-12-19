import { $, $$, esc, dades, oblidaDades, posaFontConfig, store, aplicaColorCentre, COLOR_PER_DEFECTE, confirma, avisa } from './util.js';
import { ambServidor, perfil, configServidor } from './servidor.js';

/* Configuració del centre (equip directiu)
 * ---------------------------------------------------------------
 * Perquè cada centre pugui adaptar l'app sense tocar el codi: dades del centre, opcions,
 * ensenyaments i programes, grups i especialitats. Cada bloc és el mateix JSON que hi ha a
 * data/<bloc>.json; si el centre en desa una versió, l'app fa servir aquella (vegeu dades() a util.js).
 * On es desa: a la taula «configuracio» del servidor si existeix; si no, només en aquest navegador.
 */

export const BLOCS = { centre: 'Centre', opcions: 'Opcions', ensenyaments: 'Ensenyaments', grups: 'Grups', especialitats: 'Especialitats' };
const LOCAL = nom => 'config.' + nom;

// ---------- On es desa ----------
// { mode: 'servidor', files: {clau: {dades, actualitzat, per}} } | { mode: 'local', motiu }
let estatP = null;
async function estat() {
  if (estatP) return estatP;
  if (!ambServidor) return { mode: 'local', motiu: 'sense-servidor' };
  if (!(await perfil())) return { mode: 'local', motiu: 'sense-sessio' }; // no es guarda: encara no ha entrat
  return estatP = configServidor.totes()
    .then(f => f ? { mode: 'servidor', files: Object.fromEntries(f.map(x => [x.clau, x])) } : { mode: 'local', motiu: 'sense-taula' })
    .catch(e => { estatP = null; throw e; });
}
posaFontConfig(async nom => {
  if (!(nom in BLOCS)) return null;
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
}
async function restaura(nom) {
  const s = await estat();
  if (s.mode === 'servidor') await configServidor.esborra(nom);
  else try { localStorage.removeItem('cm.' + LOCAL(nom)); } catch { /* */ }
  estatP = null; oblidaDades(nom);
  if (nom === 'centre') dades('centre').then(c => aplicaColorCentre(c.color)).catch(() => {});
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
    case 'select': return `<select ${a}>${(o.op || []).map(([k, n]) => `<option value="${esc(k)}" ${String(v ?? '') === String(k) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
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
  if (t === 'num') return v === '' ? undefined : Number(v);
  if (t === 'linies') return v.split('\n').map(s => s.trim()).filter(Boolean);
  if (t === 'mapa') return Object.fromEntries(v.split('\n').map(s => s.split('=')).filter(p => p.length > 1 && p[0].trim()).map(([k, ...n]) => [k.trim(), n.join('=').trim()]));
  return v;
}

/* Taula editable d'una llista d'objectes. cols: [{k, e (etiqueta), t, ...opcions de input}]
 * nou: objecte per a cada fila nova («id: '@'» → se'n genera un) */
function taula(d, c, cols, { afegeix = 'Afegeix', nou = {}, cerca = false } = {}) {
  const llista = get(d, c) || [];
  return `<div class="cfg-taula">${cerca ? `<input type="search" class="cfg-cerca" placeholder="Cerca…" aria-label="Cerca a la llista">` : ''}
    <div class="taula-scroll"><table><thead><tr>${cols.map(x => `<th>${x.e}</th>`).join('')}<th></th></tr></thead><tbody>
    ${llista.map((_, i) => `<tr>${cols.map(x => `<td>${input(d, `${c}.${i}.${x.k}`, x.t, x)}</td>`).join('')}
      <td class="num"><button type="button" class="btn btn-sm btn-ghost" data-treu="${esc(c)}.${i}" title="Treu aquesta fila" aria-label="Treu">✕</button></td></tr>`).join('')}
    </tbody></table></div>
    <button type="button" class="btn btn-sm btn-ghost" data-afegeix="${esc(c)}" data-nou="${esc(JSON.stringify(nou))}">＋ ${afegeix}</button></div>`;
}
const targeta = (titol, cos, explica = '') => `<section class="card"><h2>${titol}</h2>${explica ? `<p class="muted" style="margin-top:-4px">${explica}</p>` : ''}${cos}</section>`;
const suposicio = t => `<p class="cfg-suposicio"><b>Per confirmar:</b> ${t}</p>`;

// ---------- Editors de cada bloc ----------
const EDITORS = {
  centre(d) {
    const tipus = [...new Set((d.edificis || []).flatMap(e => (e.espais || []).map(s => s.tipus)).filter(Boolean))];
    return `<datalist id="cfg-tipus-espai">${tipus.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    ${targeta('Identitat', `<div class="form">${camp(d, 'nom', 'Nom oficial', 'text', { full: true })}${camp(d, 'nomCurt', 'Nom curt (surt a la pestanya del navegador i als calendaris)', 'text')}${camp(d, 'titular', 'Titular', 'text')}${camp(d, 'color', 'Color principal de l\'app', 'color', { ajuda: 'Botons, enllaços i menú. Millor un color fosc perquè el text blanc s\'hi llegeixi bé.' })}</div>`)}
    ${targeta('Curs actual', `<div class="form">${camp(d, 'curs.nom', 'Curs', 'text', { ph: '2026-2027' })}${camp(d, 'curs.inici', 'Comença', 'date')}${camp(d, 'curs.fi', 'Acaba', 'date')}</div>`)}
    ${targeta('Entitats', taula(d, 'entitats', [{ k: 'nom', e: 'Nom' }, { k: 'abast', e: 'Què inclou', t: 'area' }], { afegeix: 'Afegeix una entitat', nou: { nom: '', abast: '' } }),
      'Si el centre té més d\'una part (per exemple escola municipal i conservatori).')}
    ${targeta('Períodes d\'avaluació', taula(d, 'periodesAvaluacio', [{ k: 'curs', e: 'Curs', ph: '2026-2027' }, { k: 'nom', e: 'Nom' }, { k: 'inici', e: 'Comença', t: 'date' }, { k: 'fi', e: 'Acaba', t: 'date' }],
      { afegeix: 'Afegeix un període', nou: { curs: d.curs?.nom || '', nom: '', inici: '', fi: '' } }))}
    ${targeta('Seus i aules', (d.edificis || []).map((e, i) => `<details class="cfg-sub" data-k="ed${i}" ${i === 0 ? 'open' : ''}><summary>${esc(e.nom || 'Seu nova')} <small class="muted">${(e.espais || []).length} espais</small></summary>
        <div class="form">${camp(d, `edificis.${i}.nom`, 'Nom de la seu', 'text')}${camp(d, `edificis.${i}.lloc`, 'Lloc', 'text')}</div>
        ${taula(d, `edificis.${i}.espais`, [{ k: 'nom', e: 'Espai' }, { k: 'tipus', e: 'Tipus', llista: 'cfg-tipus-espai' }, { k: 'capacitat', e: 'Capacitat', t: 'num', min: 0, pas: 1, w: '6em' }, { k: 'superficie', e: 'm²', t: 'num', min: 0, w: '6em' }],
          { afegeix: 'Afegeix un espai', nou: { nom: '', tipus: 'Aula', id: '@' } })}
        <p style="margin:10px 0 0"><button type="button" class="btn btn-sm btn-danger" data-treu="edificis.${i}" data-confirma="Segur que voleu treure la seu «${esc(e.nom)}» i tots els seus espais?">Treu aquesta seu</button></p></details>`).join('')
      + `<p style="margin:12px 0 0"><button type="button" class="btn btn-sm btn-ghost" data-afegeix="edificis" data-nou="${esc(JSON.stringify({ nom: 'Seu nova', lloc: '', espais: [] }))}">＋ Afegeix una seu</button></p>`,
      'Les aules es fan servir als horaris. No canvieu el nom d\'una aula que ja té classes sense revisar després els horaris.')}
    ${targeta('Categories d\'alumnat', `<div class="form">${camp(d, 'categoriesAlumnat', 'Una per línia', 'linies', { full: true, files: 8 })}</div>`, 'Per a descomptes, seguiment i grups especials.')}
    <p class="muted">Les escales d'avaluació, els equips i l'evolució d'alumnes es poden canviar, de moment, a l'edició avançada de baix.</p>`;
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
    ${targeta('Qui pot editar els horaris', `<div class="form">${camp(d, 'editenHoraris', 'Poden canviar horaris', 'select', { full: true, op: [['admin', 'Només l\'equip directiu'], ['admin-professor', 'L\'equip directiu i cada professor els dels seus grups']] })}</div>`
      + suposicio('ara mateix el servidor només deixa canviar horaris a l\'equip directiu. Si triau «cada professor», caldrà canviar els permisos del servidor (us ho demanaré abans).'))}
    ${targeta('Contrasenyes', `<div class="form">${camp(d, 'caducitatContrasenya', 'Caduquen cada (dies, 0 = no caduquen mai)', 'num', { min: 0, pas: 1 })}${camp(d, 'llargadaContrasenya', 'Llargada mínima', 'num', { min: 6, pas: 1 })}</div>`
      + suposicio('aquestes dues opcions es desen però encara no s\'apliquen. La caducitat necessita que el servidor recordi quan va canviar la contrasenya cadascú.'))}`;
  },

  ensenyaments(d) {
    return (d.families || []).map((f, i) => {
      const c = `families.${i}`;
      return `<details class="card cfg-familia" data-k="f${i}"><summary>${esc(f.nom || 'Família nova')} <small class="muted">${f.reglat ? 'reglat' : ''}${f.programes ? ` · ${f.programes.length} programes` : ''}</small></summary>
        <div class="form">${camp(d, `${c}.nom`, 'Nom', 'text')}${camp(d, `${c}.entitat`, 'Entitat', 'text')}${camp(d, `${c}.descripcio`, 'Descripció', 'area', { full: true })}
          ${camp(d, `${c}.reglat`, 'És un ensenyament reglat', 'check')}
          ${f.reglat || f.preu != null ? camp(d, `${c}.preu`, 'Preu', 'text', { ph: 'p. ex. 208,00 €' }) : ''}
          ${f.segonaEspecialitat != null ? camp(d, `${c}.segonaEspecialitat`, 'Preu segona especialitat', 'text') : ''}
          ${f.cursos != null ? camp(d, `${c}.cursos`, 'Nombre de cursos', 'num', { min: 1, pas: 1 }) : ''}</div>
        ${(f.programes || []).map((p, j) => `<details class="cfg-sub" data-k="f${i}p${j}"><summary>${esc(p.nom || 'Programa nou')} <small class="muted">${esc(p.preu || '')}${p.edat ? ' · ' + esc(p.edat) : ''}</small></summary>
          <div class="form">${camp(d, `${c}.programes.${j}.nom`, 'Programa', 'text')}${camp(d, `${c}.programes.${j}.preu`, 'Preu', 'text', { ph: 'p. ex. 102,10 €' })}${camp(d, `${c}.programes.${j}.edat`, 'Edat', 'text', { ph: 'p. ex. 4-5 anys' })}</div>
          <h3 class="cfg-h3">Assignatures del programa</h3>
          ${taula(d, `${c}.programes.${j}.apartats`, [{ k: 'nom', e: 'Assignatura' }, { k: 'obligatori', e: 'Obligatòria', t: 'check' }, { k: 'minuts', e: 'Minuts/setmana', t: 'num', min: 0, pas: 5, w: '7em' }],
            { afegeix: 'Afegeix una assignatura', nou: { nom: '', obligatori: true, minuts: 60 } })}
          <p style="margin:10px 0 0"><button type="button" class="btn btn-sm btn-danger" data-treu="${c}.programes.${j}" data-confirma="Segur que voleu treure el programa «${esc(p.nom)}»?">Treu aquest programa</button></p></details>`).join('')}
        ${f.programes ? `<p><button type="button" class="btn btn-sm btn-ghost" data-afegeix="${c}.programes" data-nou="${esc(JSON.stringify({ nom: 'Programa nou', preu: '', edat: '', apartats: [] }))}">＋ Afegeix un programa</button></p>` : ''}
        ${f.plans ? '<p class="muted">Les assignatures de cada curs i itinerari d\'aquest ensenyament reglat es canvien, de moment, a l\'edició avançada de baix (apartat «plans»).</p>' : ''}
        <p style="margin:10px 0 0"><button type="button" class="btn btn-sm btn-danger" data-treu="families.${i}" data-confirma="Segur que voleu treure tota la família «${esc(f.nom)}» i els seus programes?">Treu aquesta família</button></p>
      </details>`;
    }).join('') + `<p><button type="button" class="btn btn-sm btn-ghost" data-afegeix="families" data-nou="${esc(JSON.stringify({ clau: '@', nom: 'Família nova', entitat: '', reglat: false, descripcio: '', programes: [] }))}">＋ Afegeix una família d'ensenyaments</button></p>`;
  },

  grups(d) {
    const fams = [...new Set((d.grups || []).map(g => g.familia).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ca'));
    return `<datalist id="cfg-families">${fams.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
    ${targeta('Grups', taula(d, 'grups', [{ k: 'nom', e: 'Nom del grup' }, { k: 'familia', e: 'Família', llista: 'cfg-families' }, { k: 'places', e: 'Places', t: 'num', min: 0, pas: 1, w: '6em' }, { k: 'agrupacio', e: 'Agrupació', t: 'check' }, { k: 'alumnes', e: 'Alumnes', t: 'num', ro: true, w: '5em' }],
      { afegeix: 'Afegeix un grup', nou: { id: '@', nom: '', familia: '', alumnes: 0, places: 15, agrupacio: false }, cerca: true }),
      'El nom, la família i les places de cada grup. Els alumnes matriculats i les classes de cada grup es porten a Alumnat i a Horaris.')}`;
  },

  especialitats(d) {
    const deps = Object.entries(d.departaments || {});
    return `${targeta('Departaments', `<div class="form">${camp(d, 'departaments', 'Un per línia: <code>clau = Nom</code>', 'mapa', { full: true, files: Math.max(6, deps.length + 1) })}</div>`, 'La clau és un identificador curt sense espais (per exemple «corda»).')}
    ${targeta('Especialitats', taula(d, 'especialitats', [{ k: 'codi', e: 'Codi', w: '6em' }, { k: 'nom', e: 'Nom' }, { k: 'departament', e: 'Departament', t: 'select', op: [['', '—'], ...deps] }, { k: 'alumnes', e: 'Alumnes', t: 'num', ro: true, w: '5em' }],
      { afegeix: 'Afegeix una especialitat', nou: { codi: '', nom: '', alumnes: 0, departament: '' }, cerca: true }))}`;
  },
};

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
  if (nom === 'grups') { if ((d.grups || []).some(g => !String(g.nom || '').trim())) e.push('Hi ha grups sense nom.'); dup(d.grups, 'nom', 'Grup'); }
  if (nom === 'especialitats') { if ((d.especialitats || []).some(x => !String(x.codi || '').trim() || !String(x.nom || '').trim())) e.push('Hi ha especialitats sense codi o sense nom.'); dup(d.especialitats, 'codi', 'Codi'); }
  if (nom === 'ensenyaments') for (const f of d.families || []) if (!String(f.nom || '').trim()) e.push('Hi ha famílies sense nom.');
  return e;
}

// ---------- Vista ----------
let pendents = false;
addEventListener('hashchange', () => { pendents = false; });
addEventListener('beforeunload', ev => { if (pendents) ev.preventDefault(); });

export async function vistaConfiguracio(main) {
  const nom = BLOCS[location.hash.split('/')[2]] ? location.hash.split('/')[2] : 'centre';
  const [s, original] = await Promise.all([estat(), dades(nom)]);
  let d = structuredClone(original);
  pendents = false;
  const fila = s.mode === 'servidor' ? s.files[nom] : null;
  const local = s.mode === 'local' && store.get(LOCAL(nom), null);
  const onEs = s.mode === 'servidor'
    ? (fila ? `Aquest bloc té canvis del centre desats al servidor (${new Date(fila.actualitzat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' })}${fila.per ? ', ' + esc(fila.per) : ''}). Tothom els veu.` : 'Aquest bloc encara té els valors inicials. Quan el desau, el veurà tothom.')
    : s.motiu === 'sense-taula'
      ? `<b>Encara no s'ha creat la taula de configuració al servidor.</b> De moment els canvis es desen només en aquest navegador i només els veis vosaltres. ${local ? 'Aquest bloc té canvis desats aquí.' : ''}`
      : `Els canvis es desen en aquest navegador. ${local ? 'Aquest bloc té canvis desats aquí.' : ''}`;

  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Equip directiu</span><h1>Configuració</h1>
      <p>Les dades pròpies del centre: com es diu, quins ensenyaments i programes fa, els grups, les especialitats i com funciona l'app. Així cada centre la pot adaptar sense tocar el programa.</p></div>
      <div class="cfg-accions-cap"><button type="button" class="btn btn-ghost btn-sm" data-exporta>Exporta-ho tot</button>
        <label class="btn btn-ghost btn-sm">Importa…<input type="file" accept=".json,application/json" data-importa hidden></label></div></div>
    <nav class="pestanyes-seccio" aria-label="Blocs de configuració">${Object.entries(BLOCS).map(([k, n]) => `<a href="#/configuracio/${k}" ${k === nom ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav>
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
  const marca = () => { pendents = true; $('[data-estat]', barra).textContent = 'Hi ha canvis sense desar'; $('[data-estat]', barra).classList.remove('muted'); $('[data-desa]', barra).disabled = false; $('[data-desfes]', barra).disabled = false; };
  const pinta = () => {
    const oberts = new Set($$('details[data-k][open]', form).map(x => x.dataset.k));
    const tancats = new Set($$('details[data-k]:not([open])', form).map(x => x.dataset.k));
    const cerques = $$('.cfg-cerca', form).map(x => x.value);
    form.innerHTML = EDITORS[nom](d);
    for (const x of $$('details[data-k]', form)) { if (oberts.has(x.dataset.k)) x.open = true; else if (tancats.has(x.dataset.k)) x.open = false; }
    $$('.cfg-cerca', form).forEach((x, i) => { x.value = cerques[i] || ''; filtra(x); });
    if ($('.cfg-json', main).open) txt.value = JSON.stringify(d, null, 1);
  };
  const filtra = el => {
    const q = el.value.trim().toLowerCase();
    for (const tr of $$('tbody tr', el.closest('.cfg-taula'))) tr.hidden = !!q && !$$('input,select', tr).some(i => String(i.value).toLowerCase().includes(q));
  };
  pinta();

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
  form.addEventListener('change', ev => { if (ev.target.dataset.t === 'mapa') pinta(); });
  form.addEventListener('click', async ev => {
    const b = ev.target.closest('button');
    if (!b) return;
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
      const det = k && $(`details[data-k="${k}"]`, form);
      if (det) { det.open = true; det.scrollIntoView({ block: 'center' }); $('input[type=text]', det)?.focus(); }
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
    try { await desa(nom, d); pendents = false; await vistaConfiguracio(main); $('[data-estat]', main).textContent = 'Desat ✓'; }
    catch (err) { ev.target.disabled = false; avisa('No s\'ha pogut desar: ' + err.message); }
  };
  const r = $('[data-restaura]', barra);
  if (r) r.onclick = async () => {
    if (!await confirma(`Es perdran tots els canvis fets a «${BLOCS[nom]}» i es tornarà als valors inicials. Continuar?`)) return;
    try { await restaura(nom); pendents = false; await vistaConfiguracio(main); }
    catch (err) { avisa('No s\'ha pogut restaurar: ' + err.message); }
  };

  // Exportar / importar tota la configuració (per copiar-la a un altre centre o fer-ne còpia)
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
      pendents = false; await vistaConfiguracio(main); $('[data-estat]', main).textContent = 'Importat ✓';
    } catch (err) { avisa('No s\'ha pogut importar: ' + err.message); }
  };
}
