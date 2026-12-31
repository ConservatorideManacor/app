/* Canvis fets a l'app damunt els grups del Gwido
 * ---------------------------------------------------------------
 * Dins la còpia dels horaris, «canvisApp» té una entrada per grup, amb només el que és diferent del Gwido:
 *   { gwido:    el grup tal com ve del Gwido (per veure'n els valors i poder-hi tornar),
 *     camps:    { nomVisible, programa, assignatura, nivell, places, agrupacio },
 *     sessions: { <id>: { dia, inici, final, espaiId, profId, profTipus, profNom, des, fins, periodicitat, toca, mogut, treta } },
 *     afegits:  [{ id, nom }], trets: [ids d'alumne], quan }
 * Un grup creat a l'app és una entrada amb «nou»: el del Gwido és buit (esquelet) i tot el que té són canvis.
 * L'identificador del grup i el de les sessions no canvien mai: l'assistència hi va lligada.
 * Quan es copia de nou del Gwido, els canvis s'hi tornen a posar damunt; el que el Gwido ja té igual, s'oblida. */
import { isoDia, normalitza, nomGrup } from './util.js';
import { nCada, textCada } from './setmanes.js';

const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
const DELS_GRUPS = ['assignatura', 'nivell', 'places'];
const CAMPS_SESSIO = ['dia', 'inici', 'final', 'espaiId', 'profId', 'profTipus', 'des', 'fins', 'periodicitat', 'toca'];
const buit = o => !Object.keys(o || {}).length;
const dada = (s, k) => k === 'profTipus' ? s.profTipus || 'professor' : k === 'periodicitat' ? textCada(nCada(s[k])) : s[k] || '';
// Els del Gwido són lletres i números; amb el guionet, el d'un grup creat a l'app no pot xocar mai amb cap
export const idNou = () => `app-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const esquelet = id => ({ id, nom: '', alumnes: 0, places: 0, assignatura: '', nivell: '', titular: '', titularId: '', permanent: true, sessions: [], membres: [] });
const avuiDmy = () => isoDia(new Date()).split('-').reverse().join('/');

// Hi ha res diferent del Gwido? («mogut» i «fos» només són per a l'assistència)
export const teCanvis = c => !!c && (!buit(c.camps) || !!c.afegits?.length || !!c.trets?.length
  || Object.values(c.sessions || {}).some(x => Object.keys(x).some(k => k !== 'mogut' && k !== 'fos' && k !== 'profNom')));

// El nom d'un professor afegit a l'app no és a la llista del Gwido: va amb el canvi
function nomDe(d, id, tipus, nom) {
  if (!id) return '';
  return tipus === 'equip' ? d.equips.find(e => e.id === id)?.nom || nom || id : natural(d.professors.find(p => p.id === id)?.nom || nom || id);
}
function posa(s, x, d) {
  if ('profId' in x) { s.profId = x.profId; s.profTipus = x.profTipus || 'professor'; s.prof = nomDe(d, x.profId, s.profTipus, x.profNom); }
  if ('espaiId' in x) { s.espaiId = x.espaiId; s.espai = d.espais.find(e => e.id === x.espaiId)?.nom || ''; }
  for (const k of ['dia', 'inici', 'final', 'des', 'fins', 'periodicitat', 'toca', 'mogut', 'fos']) if (k in x) s[k] = x[k];
  return s;
}
// El grup amb els canvis posats. No modifica el que rep
export function fusiona(g0, c, d) {
  const g = structuredClone(g0), k = c.camps || {}, cs = c.sessions || {}, app = {};
  delete g.app;
  for (const x of ['nomVisible', 'programa', 'agrupacio']) if (x in k) app[x] = k[x];
  for (const x of DELS_GRUPS) if (x in k) g[x] = k[x];
  if (c.nou) g.nom = k.nomVisible || '';
  g.sessions = g.sessions.filter(s => !cs[s.sessio]?.treta).map(s => cs[s.sessio] ? posa(s, cs[s.sessio], d) : s);
  for (const [id, x] of Object.entries(cs)) if (x.nova)
    g.sessions.push(posa({ sessio: id, dia: '', inici: '', final: '', espai: '', espaiId: '', prof: '', profId: '', profTipus: 'professor', periodicitat: 'cada setmana', des: '', fins: '', nova: true }, x, d));
  // Titular: el professor que fa més sessions. Només es torna a mirar si s'ha tocat qui les fa
  if (Object.values(cs).some(x => 'profId' in x || x.treta)) {
    const n = {};
    for (const s of g.sessions) if (s.profTipus !== 'equip' && s.profId) n[s.profId] = (n[s.profId] || 0) + 1;
    const nom = id => nomDe(d, id, 'professor', g.sessions.find(s => s.profId === id)?.prof), max = Math.max(0, ...Object.values(n));
    const primers = Object.keys(n).filter(id => n[id] === max);
    if (!primers.some(id => nom(id) === natural(g.titular))) g.titular = primers.length ? nom(primers[0]) : g0.sessions.some(s => s.profTipus !== 'equip' && s.profId) ? '' : g.titular;
  }
  if (c.afegits?.length || c.trets?.length) {
    const trets = new Set(c.trets || []);
    g.membres = (g.membres || []).filter(m => !trets.has(m.id));
    for (const a of c.afegits || []) if (!g.membres.some(m => m.id === a.id)) g.membres.push({ id: a.id, nom: a.nom });
    g.alumnes = g.membres.length;
    // Una classe individual es diu com l'alumne: si ara és un altre, el nom també
    if (!g.permanent && !('nomVisible' in app) && g.membres.length === 1 && c.afegits?.some(a => a.id === g.membres[0].id)) {
      const [ll, n] = g.membres[0].nom.includes(',') ? g.membres[0].nom.split(',').map(t => t.trim()) : ['', g.membres[0].nom];
      app.nomVisible = ll ? `${n} ${ll.split(' ')[0]}` : n;
    }
  }
  if (!buit(app)) g.app = app;
  return g;
}
// Treu el que ja és igual que al Gwido o ja no té on anar. Torna null si no queda res
function poda(c, g0) {
  const camps = { ...(c.camps || {}) }, sessions = {};
  for (const k of DELS_GRUPS) if (k in camps && String(camps[k] ?? '') === String(g0[k] ?? '')) delete camps[k];
  const perId = Object.fromEntries(g0.sessions.map(s => [s.sessio, s]));
  for (const [id, x] of Object.entries(c.sessions || {})) {
    // Una de «vells» no es pot comparar encara: el grup guardat ja porta el canvi
    if (x.nova || (c.vells?.includes(id) && !x.treta)) { sessions[id] = x; continue; }
    const s = perId[id];
    if (!s) { if (!x.treta) sessions[id] = x; continue; } // al Gwido ja no hi és: es guarda i s'avisa (canvisPerduts)
    if (x.treta) { sessions[id] = { treta: true }; continue; }
    const y = { ...x };
    if ('profId' in y && y.profId === dada(s, 'profId') && (y.profTipus || 'professor') === dada(s, 'profTipus')) { delete y.profId; delete y.profTipus; delete y.profNom; }
    for (const k of CAMPS_SESSIO) if (k !== 'profId' && k !== 'profTipus' && k in y && y[k] === dada(s, k)) delete y[k];
    if (!buit(y)) sessions[id] = y;
  }
  const hiEs = new Set((g0.membres || []).map(m => m.id));
  const n = { ...c, camps, sessions, afegits: (c.afegits || []).filter(a => !hiEs.has(a.id)), trets: (c.trets || []).filter(id => hiEs.has(id)), gwido: g0 };
  if (c.vells) n.vells = c.vells;
  return teCanvis(n) || Object.values(sessions).some(x => x.mogut || x.fos) ? n : null;
}

// Còpia nova del Gwido: s'hi tornen a posar els canvis de l'app
export function posaCanvis(d, canvis) {
  const tots = {};
  for (const [gid, c] of Object.entries(canvis || {})) {
    const i = d.grups.findIndex(g => g.id === gid);
    if (c.nou) { tots[gid] = c; if (i < 0) d.grups.push(fusiona(c.gwido, c, d)); continue; }
    if (i < 0) { tots[gid] = c; continue; } // el Gwido ja no té el grup: no es perden per si torna
    const g0 = d.grups[i], sessions = structuredClone(c.sessions || {});
    // Una sessió afegida a l'app que ara també és al Gwido és la mateixa: no ha de sortir dues vegades
    for (const [id, x] of Object.entries(sessions)) {
      if (!x.nova) continue;
      const s = g0.sessions.find(s => s.dia === x.dia && s.inici === x.inici && !sessions[s.sessio]);
      if (!s) continue;
      const { nova, des, fins, ...resta } = x;
      sessions[s.sessio] = { ...resta, fos: [id, ...(x.fos || [])] };
      delete sessions[id];
    }
    const { vells, ...net } = c, n = poda({ ...net, sessions }, structuredClone(g0));
    if (!n) continue;
    tots[gid] = n;
    d.grups[i] = fusiona(n.gwido, n, d);
  }
  d.canvisApp = tots;
  return d;
}

/* Posa al grup el que s'ha canviat a la pàgina d'edició:
 *   { camps: { clau: valor, o null per tornar al del Gwido }, sessions: { id: camps }, noves: { id: camps },
 *     tretes: [ids], tornen: [ids], afegits: [{ id, nom }], trets: [ids], nou: és un grup que es crea ara } */
export function canviaUnGrup(d, gid, p) {
  if (p.nou && !d.grups.some(g => g.id === gid)) d.grups.push(esquelet(gid));
  const i = d.grups.findIndex(g => g.id === gid);
  if (i < 0) throw new Error('Aquest grup ja no hi és.');
  const g = d.grups[i], c = structuredClone(d.canvisApp?.[gid] || {}), avui = isoDia(new Date());
  // Canvis d'abans que es guardàs el valor del Gwido: el d'aquelles sessions no se sabrà fins a la pròxima còpia
  if (!c.gwido) { c.gwido = structuredClone(g); if (!buit(c.sessions)) c.vells = Object.keys(c.sessions); }
  if (p.nou) c.nou = true;
  c.camps ||= {}; c.sessions ||= {}; c.afegits ||= []; c.trets ||= [];
  for (const [k, v] of Object.entries(p.camps || {})) if (v === null) delete c.camps[k]; else c.camps[k] = v;
  const ara = Object.fromEntries(g.sessions.map(s => [s.sessio, s]));
  for (const [id, x] of Object.entries(p.sessions || {})) {
    const s = ara[id];
    if (!s) continue;
    // Amb un altre dia o un altre professor, les llistes d'abans del canvi no han de sortir com a pendents
    const mou = ('dia' in x && x.dia !== s.dia) || ('profId' in x && x.profId !== s.profId);
    const n = c.sessions[id] = { ...(c.sessions[id] || {}), ...x, ...(mou ? { mogut: avui } : {}) }, o = c.gwido.sessions.find(y => y.sessio === id);
    // Si torna a ser com al Gwido, és com si no s'hagués mogut mai
    if (mou && o && !c.vells?.includes(id) && (n.dia ?? o.dia) === o.dia && (n.profId ?? o.profId) === o.profId) delete n.mogut;
    if ('profId' in x && !x.profNom) delete c.sessions[id].profNom;
  }
  for (const [id, x] of Object.entries(p.noves || {})) c.sessions[id] = { des: avuiDmy(), ...x, nova: true };
  for (const id of p.tretes || []) if (c.sessions[id]?.nova) delete c.sessions[id]; else c.sessions[id] = { treta: true };
  for (const id of p.tornen || []) if (c.sessions[id]?.treta) delete c.sessions[id];
  const orig = new Set((c.gwido.membres || []).map(m => m.id));
  for (const a of p.afegits || []) { c.trets = c.trets.filter(x => x !== a.id); if (!orig.has(a.id) && !c.afegits.some(x => x.id === a.id)) c.afegits.push(a); }
  for (const id of p.trets || []) { c.afegits = c.afegits.filter(x => x.id !== id); if (orig.has(id) && !c.trets.includes(id)) c.trets.push(id); }
  c.quan = new Date().toISOString();
  const n = poda(c, c.gwido), tots = { ...(d.canvisApp || {}) };
  if (n) tots[gid] = n; else delete tots[gid];
  d.grups[i] = n ? fusiona(n.gwido, n, d) : c.gwido;
  d.canvisApp = tots;
  return d;
}

// Només un grup creat a l'app: els del Gwido no s'esborren mai
export function esborraNou(d, gid) {
  if (!d.canvisApp?.[gid]?.nou) throw new Error('Aquest grup no es pot esborrar.');
  d.grups = d.grups.filter(g => g.id !== gid);
  const { [gid]: _, ...resta } = d.canvisApp;
  d.canvisApp = resta;
  return d;
}
/* Grups creats a l'app que s'assemblen a un del Gwido: el mateix títol i programa, o la mateixa assignatura el mateix dia
 * i hora amb el mateix professor o aula. Torna [[id de l'app, id del Gwido]]. Un que ja s'ha acabat no compta. */
export function grupsRepetits(d) {
  const nous = Object.keys(d.canvisApp || {}).filter(id => d.canvisApp[id].nou), out = [];
  if (!nous.length) return out;
  const avui = isoDia(new Date()), clau = g => { const n = nomGrup(g); return normalitza(`${n.programa}|${n.nom}`); };
  const acabada = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s.fins || ''); return !!m && `${m[3]}-${m[2]}-${m[1]}` < avui; };
  for (const id of nous) {
    const g = d.grups.find(x => x.id === id);
    if (!g || (g.sessions.length && g.sessions.every(acabada))) continue;
    for (const x of d.grups) if (!d.canvisApp[x.id]?.nou) {
      const igual = (x.permanent && clau(x) === clau(g)) || (g.assignatura && x.assignatura === g.assignatura
        && g.sessions.some(a => x.sessions.some(b => a.dia === b.dia && a.inici === b.inici && ((a.profId && a.profId === b.profId) || (a.espaiId && a.espaiId === b.espaiId)))));
      if (igual) out.push([id, x.id]);
    }
  }
  return out;
}

/* El que tothom ha de veure igual encara que no tingui el grup al seu horari (la pàgina Grups, els títols…):
 * només dels grups, mai de les classes individuals (porten el nom de l'alumne), i sense cap nom de persona */
export function perATothom(d) {
  const out = {};
  for (const [gid, c] of Object.entries(d.canvisApp || {})) {
    const g = d.grups.find(x => x.id === gid);
    if (!g?.permanent || !(!buit(c.camps) || c.afegits?.length || c.trets?.length)) continue;
    const { nomVisible, programa, agrupacio, nivell, places } = c.camps || {};
    out[gid] = JSON.parse(JSON.stringify({ nom: g.nom, nou: c.nou, nomVisible, programa, agrupacio, nivell, places, alumnes: c.nou || c.afegits?.length || c.trets?.length ? g.membres.length : undefined }));
  }
  return out;
}

/* ---------- Sessions sense grup (tutories, tallers, assajos, reunions) ----------
 * Al Gwido no són de cap grup: pengen d'un professor, d'un equip o d'un gestor (d.noLectives) i el seu contingut són les
 * cel·les d'una taula. Els canvis van a «canvisNL», per número de sessió:
 *   { gwido: { de: { tipus, id, etiqueta }, s }, camps: { titol, que, act, dia, inici, final, espaiId, de, des, fins, cada, toca }, quan }
 * «que» és el tipus (Tutoria, Guàrdia…) si el títol no el diu. Una de creada a l'app du «nou» i no té «gwido». Una de llevada
 * du «treta»: no surt enlloc, tampoc amb una còpia nova, i es pot tornar a posar («amb»: les que es van llevar juntes). */
const CEL_ALTRES = /^des del|^fins|^cada |^en |^A determinar$/;
// La posició del títol no és fixa: el que no és ni aula, ni dates, ni periodicitat. En una d'editada, titolA diu on és
export function titolNL(s, espai) {
  const t = s.titolA != null ? s.cel[s.titolA] : s.cel.slice(2).find(x => !CEL_ALTRES.test(x) && !(espai && x.endsWith(espai.nom)));
  return (t || 'Gestió').replace(/\s*\(Programable\)\s*$/, '').trim() || 'Sessió no lectiva';
}
// El número de la sessió al Gwido; si no en té, qui, quan i què és
export const clauNL = (n, s) => s.sessio ? String(s.sessio) : `~${n.id}|${s.cel[0]}|${s.cel[1]}|${titolNL(s)}`;
const dataDe = (s, re) => /\d{2}\/\d{2}\/\d{4}/.exec(s.cel.find(x => re.test(x)) || '')?.[0] || '';
export function dadesNL(de, s, d) {
  const [inici = '', final = ''] = (s.cel[1] || '').split(' - ');
  return { titol: titolNL(s, d.espais.find(e => e.id === s.espaiId)), act: s.act, que: s.que || '', dia: s.cel[0], inici, final, espaiId: s.espaiId === '28' ? '' : s.espaiId || '', de, des: dataDe(s, /^des del/), fins: dataDe(s, /^fins/), cada: nCada(s.cel.find(x => /^cada /.test(x))), toca: s.toca || '' };
}
const igualNL = (a, b) => (a && typeof a === 'object' ? a.tipus + a.id : a ?? '') === (b && typeof b === 'object' ? b.tipus + b.id : b ?? '');
function treuNL(d, clau) {
  for (const n of d.noLectives || []) {
    const i = n.sessions.findIndex(s => (s.clau || clauNL(n, s)) === clau);
    if (i < 0) continue;
    const { sessions, ...de } = n, [s] = sessions.splice(i, 1);
    if (!sessions.length) d.noLectives = d.noLectives.filter(x => x !== n);
    return { de, s };
  }
  return null;
}
function posaNL(d, { de, s }) {
  let n = (d.noLectives ||= []).find(x => x.id === de.id && x.tipus === de.tipus);
  if (!n) d.noLectives.push(n = { ...de, sessions: [] });
  n.sessions.push(s);
}
function editaNL(clau, { gwido, camps }, d) {
  const v = { ...dadesNL(gwido.de, gwido.s, d), ...camps }, s = gwido.s;
  const cel = [v.dia, `${v.inici} - ${v.final}`, v.titol, textCada(v.cada), ...(v.des ? [`des del dia ${v.des}`] : []), v.fins ? `fins al dia ${v.fins}` : 'fins a final de curs'];
  return { de: v.de, s: { sessio: s.sessio, espaiId: v.espaiId, cel, titolA: 2, clau, ...(v.toca ? { toca: v.toca } : {}), ...(v.que ? { que: v.que } : {}), ...(v.act == null ? {} : { act: v.act }) } };
}
const posaNova = (d, clau, camps) => posaNL(d, editaNL(clau, { gwido: { de: camps.de, s: { sessio: clau, espaiId: '', cel: ['', '', ''] } }, camps }, d));
// Els canvis damunt el que diu el Gwido ara; el que ja és igual s'oblida
function aplicaNL(d, clau, c, gwido) {
  const g = dadesNL(gwido.de, gwido.s, d), camps = Object.fromEntries(Object.entries(c.camps).filter(([k, x]) => !igualNL(x, g[k])));
  if (buit(camps)) { posaNL(d, gwido); return null; }
  const n = { ...c, camps, gwido };
  posaNL(d, editaNL(clau, n, d));
  return n;
}
export function posaCanvisNL(d, canvis) {
  const tots = {};
  for (const [clau, c] of Object.entries(canvis || {})) {
    if (c.nou) { posaNova(d, clau, c.camps); tots[clau] = c; continue; }
    if (c.treta) { const g = treuNL(d, clau); tots[clau] = { ...c, ...(g ? { gwido: g } : {}), perdut: !g || undefined }; continue; }
    const gwido = treuNL(d, clau), n = gwido ? aplicaNL(d, clau, c, gwido) : c; // si no hi és, es guarda i s'avisa
    if (n) tots[clau] = n;
  }
  if (!buit(tots)) d.canvisNL = tots;
  return d;
}
// camps: { clau: valor, o null per tornar al del Gwido }. claus: més d'una si el Gwido té la mateixa sessió a nom del titular i del substitut
export function canviaNoLectives(d, claus, camps) {
  const tots = { ...(d.canvisNL || {}) };
  for (const clau of claus) {
    const ara = treuNL(d, clau);
    if (!ara) throw new Error('Aquesta sessió ja no hi és.');
    if (tots[clau]?.nou) {
      const c = { ...tots[clau], camps: { ...tots[clau].camps, ...camps }, quan: new Date().toISOString() };
      posaNova(d, clau, c.camps); tots[clau] = c;
      continue;
    }
    const c = tots[clau] || { camps: {} }, nous = { ...c.camps };
    for (const [k, v] of Object.entries(camps)) if (v === null) delete nous[k]; else nous[k] = v;
    const n = aplicaNL(d, clau, { camps: nous, quan: new Date().toISOString() }, c.gwido || ara);
    if (n) tots[clau] = n; else delete tots[clau];
  }
  if (buit(tots)) delete d.canvisNL; else d.canvisNL = tots;
  return d;
}

export function afegeixNoLectiva(d, camps) {
  const clau = idNou();
  posaNova(d, clau, camps);
  d.canvisNL = { ...(d.canvisNL || {}), [clau]: { nou: true, camps, quan: new Date().toISOString() } };
  return d;
}
// Una de l'app s'esborra; una del Gwido s'amaga
export function llevaNoLectives(d, claus) {
  const tots = { ...(d.canvisNL || {}) };
  for (const clau of claus) {
    const ara = treuNL(d, clau), c = tots[clau];
    if (!ara) throw new Error('Aquesta sessió ja no hi és.');
    if (c?.nou) delete tots[clau];
    else tots[clau] = { gwido: c?.gwido || ara, camps: c?.camps || {}, treta: true, ...(claus.length > 1 ? { amb: claus } : {}), quan: new Date().toISOString() };
  }
  if (buit(tots)) delete d.canvisNL; else d.canvisNL = tots;
  return d;
}
export function tornaNoLectiva(d, clau) {
  const tots = { ...(d.canvisNL || {}) };
  for (const k of tots[clau]?.amb || [clau]) {
    const c = tots[k];
    if (!c?.treta || c.perdut) continue;
    const { treta, amb, perdut, ...net } = c, n = aplicaNL(d, k, net, c.gwido);
    if (n) tots[k] = n; else delete tots[k];
  }
  if (buit(tots)) delete d.canvisNL; else d.canvisNL = tots;
  return d;
}
// Les llevades que es poden recuperar: { clau, de: [de qui eren], …dades }. Les que es van llevar juntes, una sola vegada
export function llevadesNL(d) {
  const out = [], fetes = new Set();
  for (const [clau, c] of Object.entries(d.canvisNL || {})) {
    if (!c.treta || c.perdut || fetes.has(clau)) continue;
    for (const k of c.amb || []) fetes.add(k);
    const de = [clau, ...(c.amb || [])].map(k => d.canvisNL[k]).filter(Boolean).map(x => x.camps.de || x.gwido.de);
    out.push({ ...dadesNL(c.gwido.de, c.gwido.s, d), ...c.camps, clau, de });
  }
  return out;
}

/* Canvis de l'app que, després de copiar del Gwido, no troben on anar perquè allà el grup o la sessió ja no hi és
 * (o s'ha esborrat i tornat a crear amb un altre número). No es perden: es mostren a «Errors de dades». */
export function canvisPerduts(d) {
  const out = [], quan = x => [x.dia, x.inici && `${x.inici}${x.final ? '–' + x.final : ''}`].filter(Boolean).join(' ');
  const hiSon = new Set((d.noLectives || []).flatMap(n => n.sessions.map(s => s.clau || clauNL(n, s))));
  for (const [clau, c] of Object.entries(d.canvisNL || {})) if (!hiSon.has(clau) && !c.nou && !c.treta) {
    const v = { ...dadesNL(c.gwido.de, c.gwido.s, d), ...c.camps };
    out.push({ clau, tipus: 'nl', nom: v.titol, quan: quan(v) });
  }
  for (const [gid, c] of Object.entries(d.canvisApp || {})) {
    if (c.nou) continue;
    const g = d.grups.find(x => x.id === gid);
    if (!g) { out.push({ clau: gid, tipus: 'grup', nom: c.camps?.nomVisible || c.gwido?.nom || gid, quan: '' }); continue; }
    if (!c.gwido) continue;
    const ids = new Set(c.gwido.sessions.map(s => s.sessio));
    for (const [id, x] of Object.entries(c.sessions || {})) if (!x.nova && !x.treta && !ids.has(id)) out.push({ clau: gid, sessio: id, tipus: 'sessio', grup: gid, nom: g.nom, quan: quan(x) });
  }
  return out;
}
export function oblidaCanvi(d, clau, sessio) {
  if (sessio) { delete d.canvisApp[clau].sessions[sessio]; if (!teCanvis(d.canvisApp[clau])) delete d.canvisApp[clau]; }
  else if (d.canvisNL?.[clau]) delete d.canvisNL[clau]; else delete d.canvisApp?.[clau];
  return d;
}
