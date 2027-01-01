// Utilitats compartides
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* Dades del centre (programes, grups, especialitats…). Surten dels fitxers de data/,
 * però el centre les pot canviar a Configuració: si hi ha una versió desada (al servidor o
 * en aquest navegador) es fa servir aquella. La font la posa js/configuracio.js. */
const cache = {};
let fontConfig = null;
export const posaFontConfig = fn => { fontConfig = fn; };
export const oblidaDades = nom => { if (nom) delete cache[nom]; else for (const k in cache) delete cache[k]; };
export function dadesOriginals(nom) {
  return fetch(`data/${nom}.json`, { cache: 'no-cache' }).then(r => {
    if (!r.ok) throw new Error(`No s'ha pogut carregar data/${nom}.json`);
    return r.json();
  });
}
export async function dades(nom) {
  if (!cache[nom]) {
    cache[nom] = (async () => {
      // El que s'ha editat a la pàgina d'un grup mana damunt Configuració → Grups
      if (nom === 'grups') { const a = await dades('grups-app').catch(() => ({})); for (const k in GRUPS_APP) delete GRUPS_APP[k]; Object.assign(GRUPS_APP, a); }
      const desat = fontConfig ? await fontConfig(nom).catch(e => { console.warn('Configuració:', e); return null; }) : null;
      return desat ?? (nom === 'grups-app' || nom === 'preinscripcio' ? {} : dadesOriginals(nom));
    })();
    if (nom === 'centre') cache[nom].then(c => { aplicaColorCentre(c?.color); recordaCentre(c); }).catch(() => {});
    // Els noms dels itineraris es poden canviar a Configuració → Ensenyaments
    // El nom i el programa de cada grup es poden canviar a Configuració → Grups
    if (nom === 'grups') cache[nom].then(g => { for (const k in GRUPS_CONFIG) delete GRUPS_CONFIG[k]; for (const x of g?.grups || []) if (x.nomVisible || x.programa) GRUPS_CONFIG[x.id] = x; }).catch(() => {});
    // Els colors de cada programa a l'horari del professor (Configuració → Opcions)
    if (nom === 'opcions') cache[nom].then(o => { for (const k in COLORS_CONFIG) delete COLORS_CONFIG[k]; Object.assign(COLORS_CONFIG, o?.colorsProgrames || {}); activitats = activitatsDe(o); tipusHores = tipusHoresDe(o); }).catch(() => {});
    if (nom === 'ensenyaments') cache[nom].then(e => Object.assign(NOMS_ITINERARIS, e?.nomsItineraris || {})).catch(() => {});
  }
  return cache[nom];
}

// Color principal del centre (Configuració → Centre). Es recorda al navegador perquè no parpellegi en obrir l'app.
export const COLOR_PER_DEFECTE = '#c23a1b';
const COLOR_ANTIC = '#d2401f'; // el d'abans: qui el tenia desat sense triar-lo, també passa al nou
export function aplicaColorCentre(color) {
  const ok = /^#[0-9a-f]{6}$/i.test(color || '');
  const st = document.documentElement.style;
  if (ok && ![COLOR_PER_DEFECTE, COLOR_ANTIC].includes(color.toLowerCase())) st.setProperty('--accent-centre', color); else st.removeProperty('--accent-centre');
  try { ok ? localStorage.setItem('cm.colorCentre', color) : localStorage.removeItem('cm.colorCentre'); } catch { /* */ }
}
try { const c = localStorage.getItem('cm.colorCentre'); if (c) aplicaColorCentre(c); } catch { /* */ }

// Logo i nom del centre (Configuració → Centre), recordats al navegador per a la pantalla d'entrada
export const LOGO_PER_DEFECTE = 'img/logo.png';
function recordaCentre(c) {
  if (!c) return;
  try { localStorage.setItem('cm.centreEntrada', JSON.stringify({ nom: c.nom || '', nomCurt: c.nomCurt || '', logo: c.logo || '' })); } catch { /* */ }
}
export function centreRecordat() {
  try { return JSON.parse(localStorage.getItem('cm.centreEntrada')) || {}; } catch { return {}; }
}

export const MESOS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
export const MESOS_CURTS = ['gen', 'feb', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'des'];
export const DIES = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
export const DIES_LLARGS = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];

// "2026-12-04" -> Date local (sense desfasament de zona horària)
export function dataLocal(iso) {
  const [d, t = '00:00'] = iso.split('T');
  const [y, m, dd] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, m - 1, dd, h || 0, mi || 0);
}
export const isoDia = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hora = iso => iso.includes('T') ? iso.slice(11, 16) : '';
export const de = mes => /^[aeiou]/.test(mes) ? "d'" + mes : 'de ' + mes;
export function dataLlarga(iso) {
  const d = dataLocal(iso);
  return `${DIES_LLARGS[d.getDay()]} ${d.getDate()} ${de(MESOS[d.getMonth()])} de ${d.getFullYear()}`;
}
export function dataCurta(iso) {
  const d = dataLocal(iso);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

// Finestres pròpies en lloc de confirm() i alert() del navegador.
// confirma(text, { ok: 'Esborra', perill: true }) → Promise<boolean> ('altre' si es pitja el tercer botó, { altre: 'text' }); avisa(text) → Promise<void>
function finestra(text, { titol = '', ok = 'D\'acord', cancel = null, altre = '', perill = false } = {}) {
  return new Promise(resol => {
    const d = document.createElement('dialog');
    d.className = 'avis';
    const linies = String(text).split('\n').map(l => l.trim() ? `<p>${esc(l)}</p>` : '').join('');
    d.innerHTML = `<div class="avis-cos">${titol ? `<h2>${esc(titol)}</h2>` : ''}${linies}</div>
      <div class="avis-botons">${cancel ? `<button type="button" class="btn btn-ghost" data-no>${esc(cancel)}</button>` : ''}${altre ? `<button type="button" class="btn btn-ghost" data-altre>${esc(altre)}</button>` : ''}<button type="button" class="btn${perill ? ' btn-perill' : ''}" data-si>${esc(ok)}</button></div>`;
    const tanca = v => { d.close(); d.remove(); resol(v); };
    d.querySelector('[data-si]').onclick = () => tanca(true);
    if (altre) d.querySelector('[data-altre]').onclick = () => tanca('altre');
    const no = d.querySelector('[data-no]'); if (no) no.onclick = () => tanca(false);
    d.addEventListener('cancel', e => { e.preventDefault(); tanca(false); });
    document.body.append(d);
    d.showModal();
    (no || d.querySelector('[data-si]')).focus();
  });
}
export const confirma = (text, o = {}) => finestra(text, { ok: 'Continua', cancel: 'Cancel·la', ...o });
export const avisa = (text, o = {}) => finestra(text, o).then(() => {});
// demana('Nom del nou itinerari', { valor, ph, ok }) → Promise<string|null> (null si es cancel·la)
export function demana(text, { valor = '', ph = '', ok = 'D\'acord', titol = '' } = {}) {
  return new Promise(resol => {
    const d = document.createElement('dialog');
    d.className = 'avis';
    d.innerHTML = `<form method="dialog"><div class="avis-cos">${titol ? `<h2>${esc(titol)}</h2>` : ''}<label class="avis-camp">${esc(text)}<input type="text" value="${esc(valor)}" placeholder="${esc(ph)}"></label></div>
      <div class="avis-botons"><button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn" data-si>${esc(ok)}</button></div></form>`;
    const inp = d.querySelector('input');
    const tanca = v => { d.close(); d.remove(); resol(v); };
    d.querySelector('form').onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); if (v) tanca(v); else inp.focus(); };
    d.querySelector('[data-no]').onclick = () => tanca(null);
    d.addEventListener('cancel', e => { e.preventDefault(); tanca(null); });
    document.body.append(d);
    d.showModal();
    inp.focus(); inp.select();
  });
}

// Avís breu a baix. Amb { accio, fn } hi surt un botó (p. ex. «Desfés», com a Gmail o Linear) i dura més.
export function toast(msg, { accio, fn, ms } = {}) {
  const t = $('.toast');
  t.textContent = msg;
  t.classList.toggle('amb-accio', !!accio);
  if (accio) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = accio;
    b.onclick = () => { t.classList.remove('show'); fn?.(); };
    t.append(b);
  }
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms || (accio ? 6000 : 2600));
}

export function modal(html, onReady) {
  const dlg = $('#modal');
  $('.modal-body', dlg).innerHTML = html;
  dlg.showModal();
  dlg.onclick = e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); };
  onReady?.(dlg);
  return dlg;
}

export function descarrega(nom, contingut, tipus = 'text/plain') {
  const url = URL.createObjectURL(new Blob([contingut], { type: tipus + ';charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copia(text) {
  try { await navigator.clipboard.writeText(text); toast('Copiat al porta-retalls'); }
  catch { prompt('Copiau aquest enllaç:', text); }
}

// Noms de grup del Gwido («EE - Llenguatge musical 1A», «DA - INI - Modern A») → programa i nom normal.
// El Gwido obliga a posar el programa al nom per distingir-los; aquí el programa va a part.
const PROGRAMES_GRUP = { EE: 'Ensenyaments elementals', EP: 'Ensenyaments professionals', PEI: 'PEI', INI: 'Iniciació', SNS: 'Sensibilització', MMA: 'Música a mida adults', MM: 'Música a mida' };
const PROGRAMES_DANSA = { 'A MIDA': 'Dansa a mida', ELEMENTAL: 'Dansa elemental', INI: 'Iniciació a la dansa', SNS: 'Sensibilització a la dansa' };
/* La Roda d'instruments: una assignatura setmanal amb nom propi. El Gwido la posa dins Iniciació («INI - Iniciació a la
 * música A - Roda (1)»), però aquí va a part: el seu quadre a Grups, el seu color a l'horari i el seu nom a les fitxes. */
export const RODA = "Roda d'instruments";
/* Activitats puntuals: coses amb nom propi que es fan de tant en tant (el taller de canyes…).
 * No són cap assignatura ni de cap programa, encara que el Gwido les posi dins un:
 * surten amb el seu nom i el seu color a l'horari, i a part a les fitxes. La llista es canvia a Configuració → Opcions. */
export const ACTIVITATS = 'Activitats puntuals';
export const ACTIVITATS_PER_DEFECTE = ['Taller de canyes'];
let activitats = ACTIVITATS_PER_DEFECTE;
// Les de Configuració → Opcions. La Roda hi podia ser d'abans: ja no n'és cap
export const activitatsDe = opcions => (opcions?.activitatsPuntuals || ACTIVITATS_PER_DEFECTE).filter(a => !esRoda(a));
/* Hores no lectives del professorat (tutories, guàrdies…): els tipus es canvien a Configuració → Opcions. A l'hora de
 * triar-ne un, les activitats puntuals també hi són. */
export const TIPUS_HORES_PER_DEFECTE = ['Tutoria', 'Assaig', 'Reunió', 'Gestió', 'Guàrdia'];
let tipusHores = TIPUS_HORES_PER_DEFECTE;
export const tipusHoresDe = opcions => opcions?.horesNoLectives || TIPUS_HORES_PER_DEFECTE;
export const llistaTipusHores = () => [...new Set([...tipusHores, ...activitats])];
// «Tutoria - Nom», però també «Tutoria/Nom»
export const tipusHora = titol => {
  const t = normalitza(titol).trim(), l = llistaTipusHores();
  return quinNom(titol, l) || l.find(n => { const m = normalitza(n); return m && t.startsWith(m) && !/^[a-z0-9]/.test(t.slice(m.length)); }) || '';
};
// Quin d'aquests noms és («Roda (1)», «Iniciació a la música - roda», «Taller de canyes - Nom»…), o '' si no n'és cap
function quinNom(text, noms) {
  const trossos = normalitza(text).split(/\s+[-·]\s+/).map(t => t.trim());
  return noms.find(a => {
    // El nom sencer, o només la primera paraula («Roda») quan va darrere d'un altre nom i un guionet
    const n = normalitza(a), curt = n.split(' ')[0];
    return n && trossos.some((t, i) => t === n || t.startsWith(n + ' ') || i > 0 && t.replace(/\s*\(?\d*\)?$/, '') === curt);
  }) || '';
}
export const esRoda = text => !!quinNom(text, [RODA]);
export const activitatDe = text => quinNom(text, activitats);
// La Roda o una activitat puntual: el que es diu pel seu nom i no pel que hi posa el Gwido
export const nomPropi = text => quinNom(text, [RODA, ...activitats]);
// Un equip amb un d'aquests noms («Roda - iniciació a la música») es diu només així
export const nomEquip = nom => nomPropi(String(nom || '').split(' - ').reverse().join(' - ')) || nom;
export const ORDRE_PROGRAMES = ['Sensibilització', 'Sensibilització a la dansa', 'Iniciació', RODA, 'Iniciació a la dansa', 'Ensenyaments elementals', 'PEI', 'Ensenyaments professionals', 'Música a mida', 'Música a mida adults', 'Dansa elemental', 'Dansa a mida', 'Agrupacions', 'Activitats puntuals'];
// Color de cada programa a l'horari del professor: la franja de cada alumne o grup surt del color del seu programa.
// Es poden canviar a Configuració → Opcions → Colors dels programes.
export const COLORS_PROGRAMES = {
  // Com al Gwido de Manacor: la dansa en tons de lila, Música a mida en groc, PEI en gris fosc
  'Sensibilització': '#f472b6', 'Iniciació': '#22c55e', 'Ensenyaments elementals': '#2f7ae5', 'PEI': '#4b5563',
  'Ensenyaments professionals': '#e8336a', 'Música a mida': '#facc15', 'Música a mida adults': '#e0a800', 'Agrupacions': '#f97316',
  'Sensibilització a la dansa': '#e2c6fb', 'Iniciació a la dansa': '#c79af7', 'Dansa elemental': '#a364f0', 'Dansa a mida': '#7b3fd1',
  [RODA]: '#5cc8cc', 'Activitats puntuals': '#a3aabb', // neutre: no és de cap programa
};
const COLORS_CONFIG = {};
// Text que es llegeix bé damunt un color ple: blanc damunt els foscos, tinta damunt els clars
export function textSobre(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '#1b1f3b';
  const [r, g, b] = [0, 2, 4].map(i => { const c = parseInt(m[1].slice(i, i + 2), 16) / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  const L = .2126 * r + .7152 * g + .0722 * b;
  return 1.05 / (L + .05) >= 3.4 ? '#ffffff' : '#1b1f3b';
}
export const colorPrograma = p => (/^#[0-9a-f]{6}$/i.test(COLORS_CONFIG[p] || '') ? COLORS_CONFIG[p] : COLORS_PROGRAMES[p]) || '#8b8fa8';
// Quadre blanc amb el títol dins una franja: del color del programa, o grisa si no n'hi ha o és una activitat puntual
export const deColor = p => p && p !== '—' && p !== ACTIVITATS ? { classe: ' de-programa', estil: ` style="--pc:${colorPrograma(p)}"` } : { classe: '', estil: '' };
export const quadreBloc = (titol, cos, { programa = '', dreta = '', classe = '' } = {}) => {
  const c = deColor(programa);
  return `<section class="card quadre-bloc${classe ? ' ' + classe : ''}"${c.estil}><div class="quadre-cap${c.classe}"><h2>${titol}</h2>${dreta}</div><div class="quadre-cos">${cos}</div></section>`;
};
// nomGrup(«EE - Piano 1A») o nomGrup(grup): amb un grup, mana el nom i el programa posats a Configuració → Grups
const GRUPS_CONFIG = {}, GRUPS_APP = {};
export const grupsApp = () => GRUPS_APP;
// Cursos escrits a mà: «1», «3 i 4», «2 a 4», «2n a 4t»…
export function llegeixCursos(t) {
  const n = String(t ?? '').match(/\d+/g) || [];
  return n.length === 2 && / a |-|–/.test(t) ? Array.from({ length: Math.max(0, n[1] - n[0]) + 1 }, (_, i) => String(+n[0] + i)) : n;
}
export function nomGrup(x) {
  if (x && typeof x === 'object') {
    if (x.mostra) return { programa: x.programa, nom: x.mostra }; // un grup del model (carregaModel) ja ho té resolt
    const a = x.app || GRUPS_APP[x.id] || {};
    const c = 'nomVisible' in x || 'programa' in x ? x : GRUPS_CONFIG[x.id] || x, b = nomGrup(x.nom);
    if (b.programa === RODA || esRoda(x.assignatura)) return { programa: a.programa || RODA, nom: a.nomVisible || c.nomVisible || b.nom };
    return { programa: a.programa || (b.programa === ACTIVITATS || activitatDe(x.assignatura) ? ACTIVITATS : c.programa || b.programa), nom: a.nomVisible || c.nomVisible || b.nom };
  }
  const nomGwido = x;
  let n = String(nomGwido || '').trim(), programa = 'Agrupacions';
  let m = n.match(/^DA\s*-\s*(A MIDA|ELEMENTAL|INI|SNS)\s*-\s*(.*)$/i);
  if (m) {
    programa = PROGRAMES_DANSA[m[1].toUpperCase()];
    n = m[2].replace(/^Contemporani\b/i, 'Dansa contemporània').replace(/^Modern[a]?\b/i, 'Dansa moderna').replace(/^Creativa\b/i, 'Dansa creativa');
  } else if ((m = n.match(/^([A-Z]{2,3})\s*-\s*(.*)$/)) && PROGRAMES_GRUP[m[1]]) {
    programa = PROGRAMES_GRUP[m[1]]; n = m[2];
  }
  if (/\bPEI$/.test(n)) { programa = 'PEI'; n = n.replace(/\s*PEI$/, ''); }
  n = n.replace(/Col\.lectiva/g, 'Col·lectiva').replace(/\b4rt\b/g, '4t').replace(/\s*-\s*Capdepera$/, ' (Capdepera)')
    .replace(/Història de la Música/, 'Història de la música').replace(/Música de Cambra/, 'Música de cambra')
    .replace(/Cant Coral Professional/, 'Cant coral').replace(/Banda Jove/, 'Banda jove')
    .replace(/^Llenguatge musical iniciació/, 'Llenguatge musical').replace(/\((20\d\d)\)$/, '(nascuts el $1)');
  const act = nomPropi(n);
  if (act) {
    // «Iniciació a la música A - Roda (1)» → «Roda d'instruments A · 1»: el seu nom, amb la lletra i el número del grup
    programa = act === RODA ? RODA : ACTIVITATS;
    const m = n.match(/^(.*?)\s+-\s+\S+?(?:\s*\((\d+)\))?$/);
    if (m && !normalitza(n).includes(normalitza(act))) n = act + (m[1].match(/ ([A-Z])$/) ? ' ' + m[1].slice(-1) : '') + (m[2] ? ' · ' + m[2] : '');
  }
  return { programa, nom: n.charAt(0).toUpperCase() + n.slice(1) };
}
// Itineraris reglats: el Gwido ajunta Piano i Guitarra de 1r a 3r («PIANO/GUITARRA»); aquí van separats
export const NOMS_ITINERARIS = { ORQUESTRAL: 'Instruments orquestrals', PIANO: 'Piano', GUITARRA: 'Guitarra' };
export const nomItinerari = i => NOMS_ITINERARIS[i] || (i ? i.charAt(0) + i.slice(1).toLowerCase() : '');
export const itinerariReal = (i, especialitat) => i === 'PIANO/GUITARRA'
  ? (/guitarra/i.test(especialitat || '') ? 'GUITARRA' : /piano/i.test(especialitat || '') ? 'PIANO' : i) : (i || '');
/* Enllaços a les fitxes de professors, aules (espai), grups, alumnes, equips i assignatures: #/horaris/<tipus>/<id>.
 * Només per al professorat i l'equip directiu: l'alumnat i les famílies no hi poden entrar i hi veuen només el text.
 * fitxa('alumne', id, nom) · fitxa('grup', id, html, { html: true }) · { tanca: true } dins una finestra (la tanca en clicar). */
export const veuFitxes = () => !document.body.classList.contains('rol-alumne');
export function fitxa(tipus, id, text, { html = false, cls = '', tanca = false } = {}) {
  const t = html ? text : esc(text);
  if (!id || !t) return t;
  // L'alumnat i les famílies: d'un professor en veuen el correu del centre (js/app.js obre la finestra)
  if (!veuFitxes()) return tipus === 'professor' ? `<button type="button" class="lk" data-prof-info="${esc(id)}">${t}</button>` : t;
  return `<a class="lk${cls ? ' ' + cls : ''}" href="#/horaris/${tipus}/${encodeURIComponent(id)}"${tanca ? ' data-close' : ''}>${t}</a>`;
}
export const normalitza = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const store = {
  get(k, def) { try { const v = localStorage.getItem('cm.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem('cm.' + k, JSON.stringify(v)); } catch { /* navegació privada */ } },
};

// Adreça base de l'aplicació publicada (per als enllaços de subscripció .ics)
export function urlBase() {
  const u = new URL('.', location.href);
  u.hash = '';
  u.search = '';
  return u.href;
}

// CSV (separador automàtic ; o ,) amb cometes
export function llegeixCSV(text) {
  text = text.replace(/^﻿/, '');
  const primera = text.split(/\r?\n/)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';'
    : (primera.match(/\t/g) || []).length > (primera.match(/,/g) || []).length ? '\t' : ',';
  const files = [];
  let fila = [], camp = '', cometes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (cometes) {
      if (c === '"' && text[i + 1] === '"') { camp += '"'; i++; }
      else if (c === '"') cometes = false;
      else camp += c;
    } else if (c === '"') cometes = true;
    else if (c === sep) { fila.push(camp); camp = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      fila.push(camp); camp = '';
      if (fila.some(x => x.trim())) files.push(fila);
      fila = [];
    } else camp += c;
  }
  fila.push(camp);
  if (fila.some(x => x.trim())) files.push(fila);
  return files;
}
export function escriuCSV(files) {
  const q = v => { const s = String(v ?? ''); return /[";\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + files.map(f => f.map(q).join(';')).join('\r\n');
}
