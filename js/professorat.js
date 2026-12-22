import { $, $$, esc, dades, modal, toast, normalitza, confirma, avisa, store, isoDia, dataCurta, activitatDe } from './util.js';
import { ambServidor, perfil, fitxes, professoratServidor, exprofessorsServidor, acces, substitucionsServidor, partsDeCopia } from './servidor.js';
import { carregaModel, oblidaModel, conflictes } from './horaris.js';

/* Professorat afegit o completat a l'app (equip directiu)
 * ---------------------------------------------------------------
 * El professorat ve de la còpia dels horaris del Gwido. Aquí s'hi poden afegir professors a mà i
 * completar els que ja hi són: telèfon, correus, especialitats, departament i a qui substitueixen.
 *
 * On es desa: a la taula «fitxes» del servidor (només la pot llegir i canviar l'equip directiu), en
 * files a part amb la clau «professor-app:<id>», que la còpia del Gwido no toca. Sense servidor, en aquest
 * navegador. Afegir un professor no li dona accés a l'app ni li envia cap correu.
 *
 * L'id d'un professor del Gwido és el del Gwido; el d'un afegit a mà comença per «app-». Si després
 * surt al Gwido amb el mateix nom, les dues fitxes s'ajunten soles (i l'id «app-…» continua servint).
 *
 * Baixa: «baixa» és el primer dia que ja no hi és. Des d'aquell dia és exprofessor/a (p.ex): no surt a les llistes
 * ni es pot triar per a coses noves, però se'n guarden les dades i el nom continua sortint a tot el que ja va fer.
 */
const LOCAL = 'professorat-app';
export const potEditarProfessorat = () => !ambServidor || document.body.classList.contains('rol-admin');
export const esManual = id => String(id).startsWith('app-');

// { files, error }: només per a l'equip directiu; els altres rols no en reben res
export async function llegeixProfessorat() {
  if (!ambServidor) return { files: Object.values(store.get(LOCAL, {})), error: '' };
  try {
    if ((await perfil())?.rol !== 'admin') return { files: [], error: '' };
    return { files: await professoratServidor.tots(), error: '' };
  } catch (e) { console.error('Professorat de l\'app:', e); return { files: [], error: e.message || String(e) }; }
}

// ---------- Baixes ----------
// Ja no hi és aquell dia? (per defecte, avui en hora local)
export const esBaixa = (x, iso = isoDia(new Date())) => !!x?.baixa && x.baixa <= iso;
/* Professors i famílies no poden llegir «fitxes»: l'equip directiu, en carregar les dades, els deixa la llista
 * d'identificadors que ja no han de sortir (sense dates). Torna el text de l'error, si no s'ha pogut desar. */
export async function publicaExprofessors(profs, files) {
  if (!ambServidor || (await perfil().catch(() => null))?.rol !== 'admin') return '';
  try {
    const ids = [...new Set(files.filter(f => profs[f.id]?.ex).flatMap(f => [f.id, profs[f.id].id]))].sort();
    const abans = await exprofessorsServidor.llegeix();
    if (ids.join('|') !== [...abans].sort().join('|')) await exprofessorsServidor.desa(ids);
    return '';
  } catch (e) { console.error('Exprofessors:', e); return e.message || String(e); }
}
// Identificadors que no han de sortir a qui no és de l'equip directiu
export const exprofessorsAmagats = async () => ambServidor ? new Set(await exprofessorsServidor.llegeix().catch(e => { console.error('Exprofessors:', e); return []; })) : new Set();
// Opcions d'un desplegable per consultar: sense els titulars de baixa (tot el seu surt al substitut) i els exprofessors que encara tenen classes a l'horari, al final i a part
export function opcionsProfessorat(llista, triat = '') {
  const o = l => l.map(p => `<option value="${esc(p.id)}" ${p.id === triat ? 'selected' : ''}>${esc(p.complet || p.nom)}</option>`).join('');
  const ex = llista.filter(p => p.ex);
  return o(llista.filter(p => !noHiEs(p))) + (ex.length ? `<optgroup label="Exprofessorat">${o(ex)}</optgroup>` : '');
}

async function desa(f) {
  if (ambServidor) await professoratServidor.desa(f);
  else store.set(LOCAL, { ...store.get(LOCAL, {}), [f.id]: f });
  canviat();
}
async function esborra(id) {
  if (ambServidor) await professoratServidor.esborra(id);
  else { const t = store.get(LOCAL, {}); delete t[id]; store.set(LOCAL, t); }
  canviat();
}
// L'horari i els errors de dades depenen d'això: es tornen a calcular (js/app.js n'actualitza el comptador)
function canviat() { oblidaModel(); dispatchEvent(new Event('professorat-canviat')); }

// ---------- Noms ----------
const mots = s => normalitza(s).replace(/[^a-z0-9·]+/g, ' ').trim().split(' ').filter(Boolean);
const nomSencer = f => [f.nom, f.llinatges].filter(Boolean).join(' ');
const conte = (gran, petit) => petit.length > 1 && petit.every(m => gran.includes(m));
// El mateix nom, o un amb un llinatge menys («Joan Vidal» i «Joan Vidal Mas»)
const mateixNom = (a, b) => { const x = mots(a), y = mots(b), n = Math.min(x.length, y.length); return n > 1 && x.slice(0, n).join(' ') === y.slice(0, n).join(' '); };
/* Professors que ja hi són amb un nom com aquest: { iguals, semblants } */
export function professorsComAquest(M, nom, menysId = '') {
  const n = mots(nom), iguals = [], semblants = [];
  if (n.length < 2) return { iguals, semblants };
  for (const p of Object.values(M.profs)) {
    if (p.id === menysId) continue;
    const c = mots(p.complet || p.nom), curt = mots(p.nom);
    const igual = l => l.length === n.length && l.every(m => n.includes(m));
    if (igual(c) || igual(curt)) iguals.push(p);
    else if (conte(c, n) || conte(n, c) || conte(n, curt)) semblants.push(p);
  }
  return { iguals, semblants };
}

/* Afegeix al professorat del Gwido («profs», per id) el que s'ha desat a l'app. */
export function fusionaProfessorat(profs, files) {
  const gwido = Object.values(profs);
  for (const p of gwido) p.origen = 'gwido';
  for (const f of [...files].sort((a, b) => esManual(a.id) - esManual(b.id))) {
    let p = profs[f.id];
    if (!p && esManual(f.id)) {
      const c = gwido.filter(x => !(f.noEs || []).includes(x.id) && mateixNom(x.complet, nomSencer(f)));
      // Ja ha arribat al Gwido: l'id antic continua trobant la mateixa persona, però no surt repetida
      if (c.length === 1) Object.defineProperty(profs, f.id, { value: p = c[0], enumerable: false });
    }
    p ||= profs[f.id] = { id: f.id, nom: nomSencer(f), complet: nomSencer(f), correu: '', origen: esManual(f.id) ? 'app' : 'antic' };
    if (p.app) continue;
    p.app = f;
    p.correu ||= f.correu || '';
    p.especialitats = f.especialitats || [];
    p.departament = f.departament || '';
    p.baixa = f.baixa || '';
    p.ex = esBaixa(p);
  }
  for (const p of Object.values(profs)) {
    const t = p.app?.substitueix && profs[p.app.substitueix];
    // Si és exprofessor/a, la substitució es va acabar el dia de la baixa (substitucionsAcabades)
    if (t && t !== p && !p.ex) p.substitueix = t.id;
    // Substitut encara que ara no substitueixi ningú: només es fa permanent si es desmarca a «Edita»
    p.substitut = !!p.app && (p.app.substitut ?? !!p.app.substitueix);
  }
}

/* Com es concorda el que es diu d'una persona. El tractament es tria a la seva fitxa («Edita») i mai no es dedueix
 * del nom: si no s'ha indicat, es fa servir la forma doble. */
export const segons = (p, m, f, tots = m + '/a') => ({ m, f })[p?.app?.tractament || p?.tractament] || tots;
export const substitutA = p => segons(p, 'substitut', 'substituta');
export const elSubstitueix = (M, p, mes = 'substitueix') => `${segons(p, 'el', 'la', 'el/la')} ${substitutsDe(M, p.id).length > 1 ? mes.replace(/eix$/, 'eixen') : mes}`;
export const deNom = nom => (/^h?[aeiouàèéíòóúïü]/i.test(nom) ? "d'" : 'de ') + nom; // «d'Aina», «de Pere»
const majuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
const exprof = p => segons(p, 'exprofessor', 'exprofessora');

// ---------- Substitucions ----------
export const substitutsDe = (M, id) => Object.values(M.profs).filter(p => p.substitueix === id);
// Substitucions ja acabades d'un professor: [{ id, nom, fins, titular }], la més recent primer
const llistaAcabades = (M, p) => {
  const a = p?.app, l = a?.acabades || [];
  if (!p?.ex || !a?.substitueix) return l;
  const t = M.profs[a.substitueix];
  return [...l, { id: a.substitueix, nom: t?.complet || t?.nom || '', fins: p.baixa, perBaixa: true }];
};
export const substitucionsAcabades = (M, id) => llistaAcabades(M, M.profs[id]).map(x => ({ ...x, titular: M.profs[x.id] })).reverse();
/* Acaba la substitució d'un professor amb data d'avui, amb una sola confirmació. Les seves dades es conserven:
 * hi queda com a substitut que ara no substitueix ningú, i es pot tornar a obrir des de «Edita». */
export async function tancaSubstitucio(M, id, enFet = () => {}) {
  const p = M.profs[id], t = M.profs[p?.substitueix];
  if (!potEditarProfessorat() || !p?.app || !t) return;
  const nom = x => x.complet || x.nom, avui = isoDia(new Date());
  // Solapaments que ara no hi són i que tornaran a sortir quan cadascú recuperi les seves classes
  const despres = reparteix(M.base, { ...M.profs, [p.id]: { ...p, substitueix: '' } });
  const n = conflictes({ ...M, sessions: despres }).length - conflictes(M).length;
  const text = [`${nom(p)} deixarà de substituir ${nom(t)} avui, ${dataCurta(avui)}. ${substitutsDe(M, t.id).length > 1 ? 'Les seves dades es conserven.' : `Les classes i tutories ${deNom(nom(t))} li tornen de seguida.`}`,
    n > 0 && `A l'horari encara hi ha ${n} ${n === 1 ? 'solapament' : 'solapaments'} més: ${n === 1 ? 'tornarà' : 'tornaran'} a sortir a «Errors de dades» fins que canvieu l'horari al Gwido i el torneu a copiar.`,
    'La podeu tornar a obrir des de «Edita».'].filter(Boolean).join('\n');
  if (!await confirma(text, { titol: 'Fi de la substitució', ok: 'Acaba la substitució' })) return;
  try {
    await desa({ ...p.app, substitut: true, substitueix: '', acabades: [...(p.app.acabades || []), { id: t.id, nom: nom(t), fins: avui }], editat: new Date().toISOString() });
    toast('Substitució acabada');
    enFet(p.id);
  } catch (e) { avisa('No s\'ha pogut desar: ' + e.message); }
}
// Sense exprofessors, llevat del que ja estigui triat (id). Un titular de baixa hi és: M.quiFa diu qui el substitueix
export const fanEspecialitat = (M, nom, triat = '') => Object.values(M?.profs || {}).filter(p => (!p.ex || p.id === triat) && (p.especialitats || []).some(e => normalitza(e) === normalitza(nom)));

// Professor que surt al títol d'una sessió («Tutoria - Nom», «Tutoria / Nom», «Nom/ tutoria»…), si només n'hi encaixa un
function profDelTitol(M, titol) {
  const t = mots(titol).filter(m => !/^(tutori(a|es)|de|d|del|amb|i)$/.test(m));
  if (t.length < 2) return '';
  const c = Object.values(M.profs).filter(p => conte(t, mots(p.nom)) || conte(mots(p.complet), t));
  return c.length === 1 ? c[0].id : '';
}

/* ---------- Mentre dura una substitució ----------
 * Tot el que toca al titular (classes, tutories, grups, alumnes de tutoria…) es mostra a nom de qui el substitueix.
 * Es fa aquí i un sol cop, en carregar els horaris: les pantalles només llegeixen M.sessions, M.grups i M.quiFa(id).
 * És només de presentació: no es canvia res del que hi ha desat, i en acabar la substitució tot torna al titular.
 *   p.fora        té un substitut actiu (absència temporal: no és cap baixa definitiva, que és p.ex)
 *   s.deProf      el titular d'una sessió que ara fa un altre   ·   g.deTitular   el mateix, d'un grup
 *   s.fos         sessions iguals del titular que aquesta ja representa
 *   M.base        les sessions tal com són a la còpia del Gwido */
export const noHiEs = p => !!p && !!(p.ex || p.fora);
export const marcaProf = p => p?.ex ? majuscula(exprof(p)) : p?.fora ? 'De baixa' : '';
export const nomsSubstituts = (M, id) => substitutsDe(M, id).map(s => s.complet || s.nom).join(' i ');
// Titulars que ara cobreix aquest professor (també els d'un titular que alhora era substitut)
export const cobreix = (M, id) => Object.values(M.profs).filter(p => p.fora && M.quiFa(p.id) === id);

// quiFa(id, sessió): qui ho fa ara. Si s'encadenen, el darrer; si fessin una volta, es deixa com estava
function quiFaAmb(profs, sessions = []) {
  const subs = {}, quan = p => String(p.app?.creat || p.app?.editat || p.creat || '');
  for (const p of Object.values(profs)) if (p.substitueix) (subs[p.substitueix] ||= []).push(p);
  for (const l of Object.values(subs)) l.sort((a, b) => quan(a).localeCompare(quan(b)) || a.id.localeCompare(b.id));
  // Amb dos substituts: el que ja té aquella mateixa sessió, o l'únic que fa aquella assignatura; si no, el primer que hi va haver
  const tria = (l, s) => {
    if (l.length < 2 || !s) return l[0];
    const mateixa = l.filter(p => sessions.some(x => x.profId === p.id && mateixLloc(x, s)));
    const assig = s.grup ? l.filter(p => (p.especialitats || []).some(e => normalitza(e) === normalitza(s.grup.assig))) : [];
    return mateixa[0] || (assig.length === 1 ? assig[0] : l[0]);
  };
  return (id, s) => {
    const inici = profs[id]?.id || id, vist = new Set([inici]);
    let ara = inici;
    while (subs[ara]) {
      ara = tria(subs[ara], s).id;
      if (vist.has(ara)) return inici;
      vist.add(ara);
    }
    return ara;
  };
}
const mateixLloc = (a, b) => a.tipus === b.tipus && a.dia === b.dia && a.ini === b.ini && a.fi === b.fi && a.espaiId === b.espaiId;
const mateixesDates = (a, b) => (a.des || '') <= (b.fins || '9999') && (b.des || '') <= (a.fins || '9999');
// El nom del titular dins un títol («Tutoria / Pere Vidal») canviat pel del substitut. seva: la sessió és del titular
function canviaNom(titol, t, nou, profs, seva) {
  const meus = new Set([...mots(t.complet), ...mots(t.nom)]), l = [...titol.matchAll(/[\p{L}\p{M}·'’]+/gu)];
  for (let i = 0; i < l.length; i++) {
    let j = i;
    const junts = k => /^\s+$/.test(titol.slice(l[k].index + l[k][0].length, l[k + 1]?.index ?? 0));
    if (!meus.has(normalitza(l[i][0]))) continue;
    while (j + 1 < l.length && junts(j) && meus.has(normalitza(l[j + 1][0]))) j++;
    const tros = l.slice(i, j + 1).map(x => normalitza(x[0]));
    // «Maria Antònia Vidal» no és cap altra Maria Antònia
    const altre = j + 1 < l.length && junts(j) && /^\p{Lu}/u.test(l[j + 1][0]);
    const unic = tros.length > 1 && Object.values(profs).filter(p => conte(mots(p.complet || p.nom), tros)).length <= 1;
    if (!altre && (unic || (seva && (tros.length > 1 || tros[0] === mots(t.nom)[0])))) return titol.slice(0, l[i].index) + nou + titol.slice(l[j].index + l[j][0].length);
    i = j;
  }
  return titol;
}
// Què és una sessió no lectiva sense dir de qui («Tutoria - Pere» i «Tutoria / Pere Vidal» són la mateixa)
const queEs = (titol, p) => { const n = new Set([...mots(p?.complet), ...mots(p?.nom), 'de', 'd', 'del', 'amb', 'i']); return mots(titol).map(m => m.replace(/^tutories$/, 'tutoria')).filter(m => !n.has(m)).join(' '); };
const mateixaClasse = (a, b, p) => a.tipus === 'nl' ? queEs(a.titol, p) === queEs(b.titol, p)
  : a.grup === b.grup || (a.grup.assignatura === b.grup.assignatura && a.alumnes.length > 0 && a.alumnes.length === b.alumnes.length && a.alumnes.every(x => b.alumnes.includes(x)));

// Les sessions, cadascuna a nom de qui la fa ara. No modifica les que rep
function reparteix(base, profs) {
  const quiFa = quiFaAmb(profs, base), fora = Object.values(profs).filter(p => quiFa(p.id) !== p.id), out = [], seves = [];
  if (!fora.length) return base;
  for (const s of base) {
    const de = s.profId || (s.tipus === 'nl' && !s.equipId ? profDelTitol({ profs }, s.titol) : ''), a = de && quiFa(de, s);
    let titol = s.titol;
    if (s.tipus === 'nl') for (const t of fora) titol = canviaNom(titol, t, profs[quiFa(t.id, s)].nom, profs, t.id === de);
    if (!a || a === de) out.push(titol === s.titol ? s : { ...s, titol });
    else seves.push({ x: { ...s, titol, profId: s.profId ? a : '', deProf: de }, a });
  }
  // El Gwido pot tenir la mateixa sessió a nom de tots dos: surt una vegada, a nom del substitut
  for (const { x, a } of seves) {
    const i = out.findIndex(y => mateixLloc(x, y) && mateixesDates(x, y) && mateixaClasse(x, y, profs[a]) && (y.profId || profDelTitol({ profs }, y.titol || '')) === a && y.deProf !== x.deProf);
    if (i < 0) { out.push(x); continue; }
    const y = out[i];
    out[i] = { ...y, fos: [...(y.fos || []), x.id], des: !x.des || !y.des ? null : x.des < y.des ? x.des : y.des, fins: !x.fins || !y.fins ? null : x.fins > y.fins ? x.fins : y.fins };
  }
  return out;
}

// Aplica les substitucions actives al model acabat de llegir (js/horaris.js, carregaModel)
export function aplicaSubstitucions(M) {
  M.base = M.sessions;
  M.quiFa = quiFaAmb(M.profs, M.base);
  for (const p of Object.values(M.profs)) p.fora = M.quiFa(p.id) !== p.id;
  if (!Object.values(M.profs).some(p => p.fora)) return M;
  M.sessions = reparteix(M.base, M.profs);
  const per = new Map(M.sessions.flatMap(s => [s.id, ...(s.fos || [])].map(id => [id, s])));
  for (const g of Object.values(M.grups)) {
    g.sessions = [...new Set(g.sessions.map(s => { const n = per.get(s.id); return !n || n === s ? s : n.grup === g ? n : { ...s, profId: n.profId, deProf: s.profId }; }))];
    const a = g.titularId && M.quiFa(g.titularId, g.sessions[0] && M.base.find(s => s.id === g.sessions[0].id));
    if (a && a !== g.titularId) Object.assign(g, { deTitular: g.titularId, titularId: a, titular: M.profs[a].complet || M.profs[a].nom });
  }
  for (const e of Object.values(M.equips)) {
    const l = String(e.membres || '').split(',').map(m => m.trim());
    const nous = l.map(m => { const p = Object.values(M.profs).find(x => x.fora && normalitza(x.complet) === normalitza(m)); return p ? M.profs[M.quiFa(p.id)].complet : m; });
    if (nous.join() !== l.join()) e.membres = nous.filter((m, i) => nous.findIndex(x => normalitza(x) === normalitza(m)) === i).join(', ');
  }
  return M;
}
/* Qui no és de l'equip directiu no pot llegir les substitucions. El servidor només li diu les seves (a qui
 * substitueix), i amb això veu l'horari del titular junt amb el seu. */
export async function lesMevesSubstitucions(profs) {
  if (!ambServidor || (await perfil().catch(() => null))?.rol !== 'professor') return;
  const l = await substitucionsServidor.meves().catch(e => { console.error('Substitucions:', e); return null; });
  for (const x of l || []) {
    const p = profs[x.substitut] ||= { id: x.substitut, nom: x.nom, complet: x.nom, correu: '' };
    profs[x.titular] ||= { id: x.titular, nom: x.titular, complet: x.titular, correu: '' };
    Object.assign(p, { substitueix: x.titular, substitut: true, creat: x.creat || '', especialitats: p.especialitats || x.especialitats || [] });
  }
}

/* ---------- El que reben les famílies i el professorat ----------
 * Cadascú té la seva part de l'horari (partsDeCopia). Mentre hi ha una substitució, s'hi posa el nom de qui fa les
 * classes i prou: ni que hi ha una baixa, ni dates, ni cap motiu. El titular i qui el substitueix reben la part tal com
 * és, perquè ja ho saben i així en acabar tot torna a lloc. La còpia sencera i els permisos no es toquen mai.
 * Es fa sol cada vegada que l'equip directiu carrega les dades i només es torna a desar el que ha canviat. */
const resum = t => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const mateixaPersona = (curt, llarg) => { const c = mots(llarg), k = mots(curt); return k.length > 0 && k.every(x => c.includes(x)); };

// Les parts que no són com les reparteix el Gwido: Map clau → dades. detectats: qui fa cada instrument, segons el calendari públic
export function partsAmbSubstituts(M, parts, detectats = []) {
  const fora = Object.values(M.profs).filter(p => p.fora), out = new Map();
  if (!fora.length) return out;
  const ara = new Map(M.sessions.flatMap(s => [s.id, ...(s.fos || [])].map(id => [id, s]))), base = new Map(M.base.map(s => [s.id, s]));
  const nom = p => p.complet || p.nom, subst = id => M.profs[M.quiFa(id)];
  const nous = [...new Set([...fora.map(t => subst(t.id)), ...M.sessions.filter(s => s.deProf).map(s => M.profs[s.profId])].filter(Boolean))];
  // Els instruments del titular passen a qui el substitueix
  const inst = detectats.filter(d => !fora.some(t => mateixaPersona(d.nom, nom(t)))).map(d => ({ ...d }));
  for (const t of fora) {
    const s = subst(t.id), seves = [...new Set([...detectats.filter(d => mateixaPersona(d.nom, nom(t))).flatMap(d => d.especialitats || []), ...(t.especialitats || []), ...(s.especialitats || [])])];
    const ja = inst.find(d => mateixaPersona(d.nom, nom(s)));
    if (ja) ja.especialitats = [...new Set([...(ja.especialitats || []), ...seves])]; else if (seves.length) inst.push({ nom: s.nom, especialitats: seves });
  }
  for (const { clau, dades: d } of parts) {
    const jo = clau.startsWith('prof:') ? M.profs[clau.slice(5)]?.id : '';
    const meu = id => !!jo && (id === jo || M.quiFa(id) === jo); // el titular mateix o qui el substitueix
    const amagats = fora.filter(t => !meu(t.id)), hiSon = new Set(d.grups.flatMap(g => g.sessions.map(s => 's' + s.sessio)));
    const titol = t => amagats.reduce((x, p) => canviaNom(x, p, subst(p.id).nom, M.profs, false), t);
    const grups = d.grups.map(g => {
      const G = M.grups[g.id], sessions = g.sessions.flatMap(s => {
        const b = base.get('s' + s.sessio), a = ara.get('s' + s.sessio);
        if (!a || !b || !b.profId || a.profId === b.profId || meu(b.profId) || a.profId === jo) return [s];
        // El Gwido la té a nom de tots dos i l'altra ja hi surt
        if (a.id !== b.id && hiSon.has(a.id) && a.des === base.get(a.id)?.des && a.fins === base.get(a.id)?.fins) return [];
        return [{ ...s, profId: a.profId, prof: M.profs[a.profId].nom }];
      });
      return { ...g, sessions, titular: G?.deTitular && !meu(G.deTitular) ? nom(M.profs[G.titularId]) : g.titular };
    });
    const professors = [...d.professors.filter(p => !amagats.some(t => t.id === p.id)), ...nous.filter(p => !d.professors.some(x => x.id === p.id)).map(p => ({ id: p.id, nom: nom(p) }))];
    out.set(clau, { ...d, professors, grups, detectats: inst,
      equips: d.equips.map(e => amagats.length && M.equips[e.id] && !fora.some(t => meu(t.id)) ? { ...e, membres: M.equips[e.id].membres } : e),
      noLectives: d.noLectives.map(n => ({ ...n, sessions: n.sessions.map(s => ({ ...s, cel: s.cel.map((x, i) => i < 2 ? x : titol(x)) })) })) });
  }
  return out;
}
/* Posa al dia les parts. Torna { falta } si encara no s'ha executat l'SQL de substitucions (i llavors no canvia res),
 * { fet: n } o { error }. Sense l'SQL, si n'hi havia de canviades, les deixa com les reparteix el Gwido. */
async function posaAlDia(M) {
  if (!ambServidor || M.professoratError || (await perfil().catch(() => null))?.rol !== 'admin') return {};
  try {
    const fora = Object.values(M.profs).some(p => p.fora), P = await substitucionsServidor.publicat();
    // Professors afegits a mà que ja han arribat al Gwido: el servidor ha de saber que són la mateixa persona
    const alies = Object.fromEntries(Object.getOwnPropertyNames(M.profs).filter(k => M.profs[k].id !== k).sort().map(k => [k, M.profs[k].id]));
    if (!fora && !P && !Object.keys(alies).length) return {};
    const hiEs = await substitucionsServidor.meves() !== null, abans = P?.parts || {};
    if (!hiEs && !Object.keys(abans).length) return fora ? { falta: true } : {};
    const { parts } = partsDeCopia(M.d);
    const noves = hiEs ? partsAmbSubstituts(M, parts, (await dades('esdeveniments')).professoratDetectat?.professors) : new Map();
    const marques = Object.fromEntries([...noves].map(([k, d]) => [k, resum(JSON.stringify(d))]));
    const files = parts.filter(p => (marques[p.clau] ?? null) !== (abans[p.clau] ?? null)).map(p => ({ clau: p.clau, dades: noves.get(p.clau) || p.dades }));
    if (!files.length && JSON.stringify(P?.alies || {}) === JSON.stringify(alies)) return fora && !hiEs ? { falta: true } : {};
    if (!await substitucionsServidor.publica(files, abans, { parts: marques, alies })) return {};
    return { fet: files.length, falta: fora && !hiEs };
  } catch (e) { console.error('Noms de les famílies:', e); return { error: e.message || String(e) }; }
}
let cua = Promise.resolve();
export const publicaNoms = M => (cua = cua.then(() => posaAlDia(M)));

// Tutor de cada alumne per a qui no és de l'equip directiu: { alumne: { id, nom } }. null: el servidor encara no ho sap dir
export const tutorsVisibles = async () => !ambServidor || (await perfil().catch(() => null))?.rol === 'admin' ? null
  : substitucionsServidor.tutors().catch(e => { console.error('Tutors:', e); return null; });

// Les sessions que el Gwido té a nom d'un professor, encara que ara les faci un altre
export const sessionsPropies = (M, id) => M.base.filter(s => s.profId === id);

// El que encara té assignat qui es dona de baixa, en frases curtes
async function queTeAssignat(M, p) {
  const n = (x, un, mes) => `${x} ${x === 1 ? un : mes}`, sess = sessionsPropies(M, p.id), cl = sess.filter(s => s.tipus === 'l');
  const [T, A] = await Promise.all([dades('tutories').catch(() => null), ambServidor ? acces.tots().catch(() => []) : []]);
  const al = new Set(cl.flatMap(s => s.alumnes)).size, nl = sess.length - cl.length;
  const nT = Object.values(T?.tutors || {}).filter(t => (M.profs[t]?.id || t) === p.id).length;
  const te = [cl.length && n(cl.length, 'classe', 'classes') + ` a l'horari${al ? ` (${n(al, 'alumne', 'alumnes')})` : ''}`, nl && n(nl, 'tutoria o reunió', 'tutories o reunions'), nT && `${n(nT, 'alumne', 'alumnes')} de tutoria`].filter(Boolean);
  const subs = substitutsDe(M, p.id).map(s => s.complet || s.nom);
  return [te.length && `Encara té ${te.length > 1 ? te.slice(0, -1).join(', ') + ' i ' + te.at(-1) : te[0]}.`,
    subs.length && `${subs.join(' i ')} ${segons(p, 'el', 'la', 'el/la')} ${subs.length === 1 ? 'continua' : 'continuen'} substituint.`,
    A.some(x => x.prof_id && (M.profs[x.prof_id]?.id || x.prof_id) === p.id) && 'Encara podrà entrar a l\'app: l\'accés es treu a «Accessos».'].filter(Boolean);
}

// ---------- Formulari ----------
const parteix = s => s.includes(',') ? [s.slice(s.indexOf(',') + 1).trim(), s.slice(0, s.indexOf(',')).trim()] : [s, ''];

/* Afegeix (id buit) o edita un professor. enFet(id) es crida després de desar o esborrar.
 * inicial: valors ja escrits, quan es passa d'afegir a editar el que ja hi era (reactiva: exprofessor que torna). */
export async function formulariProfessor(id, enFet = () => {}, inicial = {}) {
  if (!potEditarProfessorat()) return;
  const [M, esp] = await Promise.all([carregaModel(), dades('especialitats')]);
  if (!M) return avisa('Abans d\'afegir professors cal copiar els horaris del Gwido (Horaris i aules → Actualitza del Gwido).');
  if (M.professoratError) return avisa(`No s'han pogut llegir les dades del professorat desades a l'app i, per no perdre-les, ara no es poden canviar.\n${M.professoratError}`);
  const p = id ? M.profs[id] : null;
  if (id && !p) return avisa('Aquest professor ja no hi és.');
  const delGwido = p?.origen === 'gwido', app = p?.app || {};
  const G = delGwido && ambServidor ? (await fitxes.una('professor:' + p.id).catch(() => null))?.dades || {} : {};
  const crua = delGwido && M.d.professors.find(x => x.id === p.id);
  const [nomG, llinG] = crua ? parteix(crua.nom) : [p?.complet || p?.nom || '', ''];
  const correuG = crua?.correu || '';
  const base = { telefon: (G.telefons || [])[0] || '', correuPersonal: (G.correus || []).find(c => c !== (p?.correu || '')) || '' };
  // Primera vegada que s'edita: es proposen les especialitats del Gwido i les de les classes que fa
  const noms = esp.especialitats.map(e => e.nom).filter(n => !activitatDe(n)); // les activitats puntuals no són cap especialitat
  const proposades = p && !p.app ? [...new Set([...(G.especialitats || []).map(x => x.nom), ...sessionsPropies(M, p.id).filter(s => s.grup).map(s => s.grup.assig)])].filter(n => noms.includes(n)) : [];
  const v = {
    nom: delGwido ? nomG : app.nom || '', llinatges: delGwido ? llinG : app.llinatges || '',
    correu: correuG || app.correu || '', correuPersonal: app.correuPersonal ?? base.correuPersonal, telefon: app.telefon ?? base.telefon,
    especialitats: [...(app.especialitats || proposades)], departament: app.departament || '', substitueix: p?.substitueix || '', tractament: app.tractament || '',
  };
  for (const [k, x] of Object.entries(inicial)) if (x?.length && !(delGwido && (k === 'nom' || k === 'llinatges')) && !(k === 'correu' && correuG)) v[k] = x;
  // Substitut que ara mateix no substitueix ningú (la substitució s'ha acabat)
  const lliure = !!p?.substitut && !p.substitueix, darrera = p ? substitucionsAcabades(M, p.id)[0] : null;
  const depDe = n => esp.especialitats.find(e => e.nom === n)?.departament || '';
  let triades = v.especialitats, depTocat = !!v.departament;
  if (!depTocat) v.departament = depDe(triades[0]);

  const deps = Object.entries(esp.departaments || {});
  const altres = Object.values(M.profs).filter(x => x.id !== p?.id && (!x.ex || x.id === v.substitueix)).sort((a, b) => (a.complet || a.nom).localeCompare(b.complet || b.nom, 'ca'));
  const inp = (k, lab, type = 'text', extra = '') => `<label>${lab}<input type="${type}" name="${k}" value="${esc(v[k])}" autocomplete="off" ${extra}></label>`;
  const fix = 'readonly tabindex="-1"';
  modal(`<h2>${p ? segons(p, 'Edita el professor', 'Edita la professora', 'Edita el professor/a') : 'Afegeix un professor/a'}</h2>
    <form class="form pf" data-f novalidate>
      ${inp('nom', 'Nom', 'text', delGwido ? fix : 'required')}${inp('llinatges', 'Llinatges', 'text', delGwido ? fix : 'required')}
      <div class="full pf-dup note warn" data-dup hidden></div>
      ${inp('correu', 'Correu del centre', 'email', correuG ? fix : '')}${inp('correuPersonal', 'Correu personal', 'email')}
      ${inp('telefon', 'Telèfon', 'tel')}
      <div data-lloc-tracte><fieldset class="pf-tracte" data-tracte><legend>Tractament</legend>${[['m', 'Professor'], ['f', 'Professora'], ['', 'Sense indicar']].map(([k, n]) => `<label><input type="radio" name="tractament" value="${k}" ${v.tractament === k ? 'checked' : ''}><span>${n}</span></label>`).join('')}</fieldset></div>
      ${delGwido ? `<p class="pf-nota full">El nom${correuG ? ' i el correu del centre venen' : ' ve'} del Gwido: si no ${correuG ? 'són correctes, canviau‑los' : 'és correcte, canviau‑lo'} allà.</p>` : '<p class="pf-nota full">El telèfon i el correu personal només els veu l\'equip directiu. No es crea cap accés a l\'app ni s\'envia cap correu.</p>'}
      <h3 class="full">Què farà</h3>
      <label>Especialitats<select data-esp></select></label>
      <label>Departament<select name="departament"><option value="">—</option>${deps.map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select></label>
      <div class="full pf-triades" data-triades></div>
      <div class="full pf-subs">
        <label class="chk"><input type="checkbox" name="substitut" ${v.substitueix || p?.substitut ? 'checked' : ''}><span><b data-mot-subs>${majuscula(substitutA(v))}</b><small>${lliure && darrera ? `Va substituir ${esc(darrera.titular?.nom || darrera.nom)} fins al ${dataCurta(darrera.fins)}. ` : ''}Sense marcar, és professorat permanent.</small></span></label>
        <label data-titular hidden>Substitueix a<select name="substitueix"><option value="">${lliure ? 'Ara no substitueix ningú' : '— Triau el professor —'}</option>${altres.map(x => `<option value="${esc(x.id)}" ${x.id === v.substitueix ? 'selected' : ''}>${esc(x.complet || x.nom)}${x.fora && x.id !== v.substitueix ? ' (de baixa)' : ''}</option>`).join('')}</select></label>
      </div>
      ${p ? `<div class="full pf-subs">
        <label class="chk"><input type="checkbox" name="baixa" ${app.baixa && !inicial.reactiva ? 'checked' : ''}><span><b>Donar de baixa</b><small>Ja no treballa al centre. Les dades es guarden.</small></span></label>
        <label data-dia-baixa hidden>Data de la baixa<input type="date" name="dataBaixa" min="2000-01-01" max="2099-12-31" value="${esc(app.baixa || isoDia(new Date()))}"></label>
        <div class="pf-nota pf-baixa" data-avis-baixa aria-live="polite" hidden></div>
      </div>` : ''}
      <p class="full pf-error" data-error role="alert" hidden></p>
      <div class="actions full">
        ${p && !delGwido ? '<button type="button" class="btn btn-danger" data-esborra>Esborra</button>' : ''}
        <button type="button" class="btn btn-ghost" data-close style="margin-left:auto">Cancel·la</button><button class="btn" data-desa>${p ? 'Desa' : 'Afegeix'}</button>
      </div>
    </form>`, dlg => {
    const f = $('[data-f]', dlg), val = k => f.elements[k].value.trim(), err = $('[data-error]', f);
    const error = (text, camp) => { err.textContent = text; err.hidden = !text; if (text) { err.scrollIntoView({ block: 'nearest' }); camp?.focus(); } };
    f.elements.departament.value = v.departament;
    f.elements.departament.onchange = () => { depTocat = !!f.elements.departament.value; };
    const pintaEsp = () => {
      const perDep = [...deps, ['', 'Altres']].map(([k, n]) => [n, esp.especialitats.filter(e => noms.includes(e.nom) && (deps.some(d => d[0] === e.departament) ? e.departament : '') === k && !triades.includes(e.nom))]).filter(([, l]) => l.length);
      $('[data-esp]', f).innerHTML = `<option value="">${triades.length ? 'Afegeix-ne una altra…' : '— Triau l\'especialitat —'}</option>${perDep.map(([n, l]) => `<optgroup label="${esc(n)}">${l.sort((a, b) => a.nom.localeCompare(b.nom, 'ca')).map(e => `<option>${esc(e.nom)}</option>`).join('')}</optgroup>`).join('')}`;
      $('[data-triades]', f).innerHTML = triades.map(n => `<span class="pf-esp">${esc(n)}<button type="button" data-treu="${esc(n)}" aria-label="Treu ${esc(n)}" title="Treu">✕</button></span>`).join('') || '<small class="muted">Encara no n\'hi ha cap de triada.</small>';
      if (!depTocat) f.elements.departament.value = depDe(triades[0]);
    };
    pintaEsp();
    $('[data-esp]', f).onchange = e => { if (e.target.value) { triades = [...triades, e.target.value]; pintaEsp(); error(''); } };
    $('[data-triades]', f).onclick = e => { const b = e.target.closest('[data-treu]'); if (b) { triades = triades.filter(n => n !== b.dataset.treu); pintaEsp(); $('[data-esp]', f).focus(); } };
    // Tractament: si falta i es marca «Substitut/a» o «Donar de baixa», el camp es posa allà mateix (és opcional)
    const qui = () => ({ tractament: val('tractament') }), tracte = $('[data-tracte]', f);
    const posaTracte = () => {
      const on = qui().tractament ? null : ['baixa', 'substitut'].map(k => f.elements[k]).find(x => x?.checked);
      const lloc = on ? on.closest('.pf-subs') : $('[data-lloc-tracte]', f);
      if (tracte.parentNode !== lloc) lloc.append(tracte);
    };
    tracte.onchange = () => { $('[data-mot-subs]', f).textContent = majuscula(substitutA(qui())); if (f.elements.baixa) pintaBaixa(); };
    const mostraTitular = () => { $('[data-titular]', f).hidden = !f.elements.substitut.checked; if (!f.elements.substitut.checked) f.elements.substitueix.value = ''; posaTracte(); error(''); };
    f.elements.substitut.onchange = mostraTitular;
    mostraTitular();

    // Baixa: la data i, si encara té feina assignada, un avís breu (sense impedir-ho)
    const cb = f.elements.baixa, dataB = f.elements.dataBaixa;
    let feina = null;
    const pintaBaixa = async () => {
      const box = $('[data-avis-baixa]', f);
      $('[data-dia-baixa]', f).hidden = box.hidden = !cb.checked;
      posaTracte();
      error('');
      if (!cb.checked) return;
      const dia = dataB.value, efectiva = !!dia && dia <= isoDia(new Date());
      feina ||= queTeAssignat(M, p);
      const linies = [dia && (efectiva ? `Des del ${dataCurta(dia)}, inclòs, consta com a ${exprof(qui())}.` : `Continua actiu fins al dia abans. El ${dataCurta(dia)} passa a ${exprof(qui())} automàticament.`), ...await feina];
      const titular = f.elements.substitut.checked && f.elements.substitueix.selectedOptions[0]?.value ? f.elements.substitueix.selectedOptions[0].text : '';
      if (titular) linies.push(`La substitució ${deNom(titular)} s'acaba el mateix dia.`);
      if (cb.checked && dia === dataB.value) box.innerHTML = linies.filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('');
    };
    if (cb) {
      cb.onchange = () => { pintaBaixa(); if (cb.checked) $('[data-dia-baixa]', f).scrollIntoView({ block: 'nearest' }); };
      dataB.onchange = pintaBaixa;
      f.elements.substitueix.onchange = () => { error(''); pintaBaixa(); };
      f.elements.substitut.onchange = () => { mostraTitular(); pintaBaixa(); };
      pintaBaixa();
    }

    // Nom que ja hi és: s'avisa mentre s'escriu i s'ofereix editar el que ja hi ha
    const com = () => delGwido ? { iguals: [], semblants: [] } : professorsComAquest(M, `${val('nom')} ${val('llinatges')}`, p?.id);
    const escrit = () => ({ correu: val('correu'), correuPersonal: val('correuPersonal'), telefon: val('telefon'), especialitats: triades, departament: depTocat ? val('departament') : '', substitueix: f.elements.substitut.checked ? val('substitueix') : '' });
    const pintaDup = () => {
      const { iguals, semblants } = com(), l = [...iguals, ...semblants].slice(0, 3), box = $('[data-dup]', f);
      box.hidden = !l.length;
      box.innerHTML = l.map(x => `<div><span>${x.ex ? (iguals.includes(x) ? `És ${exprof(x)}` : `Hi ha ${segons(x, 'un exprofessor', 'una exprofessora', 'un exprofessor/a')} semblant`) : iguals.includes(x) ? 'Ja és al professorat' : 'N\'hi ha un de semblant'}: <b>${esc(x.complet || x.nom)}</b>${x.ex ? `, baixa el ${dataCurta(x.baixa)}` : ''}</span><button type="button" class="btn btn-sm btn-ghost" data-edita-dup="${esc(x.id)}">${x.ex ? segons(x, 'Torna a donar-lo d\'alta', 'Torna a donar-la d\'alta', 'Torna a donar d\'alta') : 'Edita la seva fitxa'}</button></div>`).join('');
    };
    f.elements.nom.oninput = f.elements.llinatges.oninput = () => { pintaDup(); error(''); };
    $('[data-dup]', f).onclick = e => { const b = e.target.closest('[data-edita-dup]'); if (b) formulariProfessor(b.dataset.editaDup, enFet, { ...escrit(), reactiva: !!M.profs[b.dataset.editaDup]?.ex }); };
    pintaDup();

    f.onsubmit = async e => {
      e.preventDefault();
      if (!delGwido && !val('nom')) return error('Falta el nom.', f.elements.nom);
      if (!delGwido && !val('llinatges')) return error('Falten els llinatges.', f.elements.llinatges);
      for (const k of ['correu', 'correuPersonal']) if (!f.elements[k].checkValidity()) return error('Aquest correu no és correcte. Revisau-lo.', f.elements[k]);
      if (!delGwido && !triades.length) return error('Triau almenys una especialitat.', $('[data-esp]', f));
      const titular = f.elements.substitut.checked ? val('substitueix') : '';
      if (f.elements.substitut.checked && !titular && !lliure) return error('Triau a quin professor substitueix.', f.elements.substitueix);
      if (titular && p && M.profs[titular]?.substitueix === p.id) return error(`${M.profs[titular].complet || M.profs[titular].nom} ja consta com a ${substitutA(M.profs[titular])} ${deNom(p.complet || p.nom)}.`, f.elements.substitueix);
      const { iguals, semblants } = com();
      if (iguals.length) return error(iguals[0].ex ? `${iguals[0].complet || iguals[0].nom} és ${exprof(iguals[0])}. ${segons(iguals[0], "Tornau-lo a donar d'alta en lloc d'afegir-lo", "Tornau-la a donar d'alta en lloc d'afegir-la", "Tornau-ne a donar d'alta la fitxa en lloc d'afegir-la")} un altre pic.` : `${iguals[0].complet || iguals[0].nom} ja és al professorat. Editau la seva fitxa en lloc d'afegir-ne una altra.`, f.elements.llinatges);
      if (cb?.checked && (!dataB.value || !dataB.checkValidity())) return error('Posau la data de la baixa.', dataB);
      const baixa = cb?.checked ? dataB.value : '', efectiva = esBaixa({ baixa });
      const nous = semblants.filter(x => !(app.noEs || []).includes(x.id));
      if (nous.length && !await confirma(`Al professorat ja hi ha ${nous.map(x => x.complet || x.nom).join(' i ')}. ${val('nom')} ${val('llinatges')} és una altra persona?`, { titol: 'Un nom semblant', ok: 'És una altra persona', cancel: 'Torna al formulari' })) return;

      const ara = new Date().toISOString();
      const x = { ...app, id: app.id || p?.id || 'app-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        nom: val('nom'), llinatges: val('llinatges'), correu: correuG ? '' : val('correu'), correuPersonal: val('correuPersonal'), telefon: val('telefon'),
        especialitats: triades, departament: val('departament'), substitut: f.elements.substitut.checked, substitueix: titular, editat: ara };
      if (val('tractament')) x.tractament = val('tractament'); else delete x.tractament;
      // Es torna a obrir la darrera substitució: ja no consta com a acabada
      let acabades = llistaAcabades(M, p);
      if (titular && lliure && darrera && (darrera.titular?.id || darrera.id) === titular) acabades = acabades.slice(0, -1);
      // Amb la baixa ja efectiva, la substitució s'acaba el mateix dia
      if (efectiva && titular) {
        acabades = [...acabades, { id: titular, nom: M.profs[titular].complet || M.profs[titular].nom, fins: baixa, perBaixa: true }];
        x.substitueix = '';
      } else if (efectiva && acabades.at(-1)?.perBaixa) acabades = [...acabades.slice(0, -1), { ...acabades.at(-1), fins: baixa }];
      if (acabades.length || app.acabades) x.acabades = acabades;
      if (baixa) x.baixa = baixa; else delete x.baixa;
      if (!p) x.creat = ara;
      if (nous.length) x.noEs = [...(app.noEs || []), ...nous.map(y => y.id)];
      // El que és igual que al Gwido no es copia: així, si allà canvia, aquí també
      // Amb una baixa, sí: si el Gwido el treu de les seves llistes, aquí se n'han de conservar les dades
      if (delGwido && baixa) { x.correu = correuG || x.correu; if (Object.keys(G).length) x.dadesGwido = G; }
      else if (delGwido) { delete x.dadesGwido; for (const k of ['telefon', 'correuPersonal']) if (x[k] === base[k]) delete x[k]; }
      const b = $('[data-desa]', f);
      b.disabled = true;
      try { await desa(x); dlg.close(); toast(!p ? segons(x, 'Professor afegit', 'Professora afegida', 'Fitxa afegida') : baixa && baixa !== app.baixa ? (efectiva ? segons(x, 'Donat de baixa', 'Donada de baixa', 'Baixa desada') : 'Baixa programada') : !baixa && app.baixa ? segons(x, 'Tornat a donar d\'alta', 'Tornada a donar d\'alta', 'Alta desada') : 'Fitxa desada'); enFet(p?.id || x.id); }
      catch (e2) { b.disabled = false; error('No s\'ha pogut desar: ' + e2.message); }
    };
    const es = $('[data-esborra]', f);
    if (es) es.onclick = async () => {
      const T = await dades('tutories').catch(() => null);
      const nT = Object.values(T?.tutors || {}).filter(t => t === p.id).length, nS = sessionsPropies(M, p.id).length, subs = substitutsDe(M, p.id);
      const us = [nS && `fa ${nS} ${nS === 1 ? 'classe' : 'classes'} a l'horari`, nT && `és ${segons(p, 'tutor', 'tutora')} de ${nT} ${nT === 1 ? 'alumne' : 'alumnes'}`, subs.length && `té de ${subs.length > 1 ? (subs.every(s => s.app?.tractament === 'f') ? 'substitutes' : 'substituts') : substitutA(subs[0])} ${subs.map(s => s.complet || s.nom).join(' i ')}`].filter(Boolean);
      if (!await confirma(`S'esborraran les dades de ${p.complet || p.nom} desades a l'app. No es pot desfer.${us.length ? `\nAtenció: ${us.join(', ')}.` : ''}`, { titol: 'Esborrar la fitxa?', ok: 'Esborra', perill: true })) return;
      try { await esborra(p.app.id); dlg.close(); toast('Fitxa esborrada'); enFet(''); }
      catch (e2) { error('No s\'ha pogut esborrar: ' + e2.message); }
    };
    if (!p) f.elements.nom.focus();
  });
}
