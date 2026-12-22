import { $, $$, esc, dades, modal, toast, normalitza, confirma, avisa, store, isoDia, dataCurta } from './util.js';
import { ambServidor, perfil, fitxes, professoratServidor } from './servidor.js';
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
  }
  for (const p of Object.values(profs)) {
    const t = p.app?.substitueix && profs[p.app.substitueix];
    if (t && t !== p) p.substitueix = t.id;
    // Substitut encara que ara no substitueixi ningú: només es fa permanent si es desmarca a «Edita»
    p.substitut = !!p.app && (p.app.substitut ?? !!p.app.substitueix);
  }
}

// ---------- Substitucions ----------
export const substitutsDe = (M, id) => Object.values(M.profs).filter(p => p.substitueix === id);
// Substitucions ja acabades d'un professor: [{ id, nom, fins, titular }], la més recent primer
export const substitucionsAcabades = (M, id) => (M.profs[id]?.app?.acabades || []).map(x => ({ ...x, titular: M.profs[x.id] })).reverse();
/* Acaba la substitució d'un professor amb data d'avui, amb una sola confirmació. Les seves dades es conserven:
 * hi queda com a substitut que ara no substitueix ningú, i es pot tornar a obrir des de «Edita». */
export async function tancaSubstitucio(M, id, enFet = () => {}) {
  const p = M.profs[id], t = M.profs[p?.substitueix];
  if (!potEditarProfessorat() || !p?.app || !t) return;
  const nom = x => x.complet || x.nom, avui = isoDia(new Date());
  // Solapaments entre tots dos que ara no compten i que tornaran a sortir
  const despres = { ...M, profs: { ...M.profs, [p.id]: { ...p, substitueix: '' } } };
  const n = conflictes(despres).length - conflictes(M).length;
  const text = [`${nom(p)} deixarà de substituir ${nom(t)} avui, ${dataCurta(avui)}. Les seves dades es conserven.`,
    n > 0 && `A l'horari encara hi ha ${n} ${n === 1 ? 'solapament' : 'solapaments'} entre tots dos: ${n === 1 ? 'tornarà' : 'tornaran'} a sortir a «Errors de dades» fins que canvieu l'horari al Gwido i el torneu a copiar.`,
    'La podeu tornar a obrir des de «Edita».'].filter(Boolean).join('\n');
  if (!await confirma(text, { titol: 'Fi de la substitució', ok: 'Acaba la substitució' })) return;
  try {
    await desa({ ...p.app, substitut: true, substitueix: '', acabades: [...(p.app.acabades || []), { id: t.id, nom: nom(t), fins: avui }], editat: new Date().toISOString() });
    toast('Substitució acabada');
    enFet(p.id);
  } catch (e) { avisa('No s\'ha pogut desar: ' + e.message); }
}
export const fanEspecialitat = (M, nom) => Object.values(M?.profs || {}).filter(p => (p.especialitats || []).some(e => normalitza(e) === normalitza(nom)));

// Professor que surt al títol d'una sessió («Tutoria - Nom», «Tutoria / Nom», «Nom/ tutoria»…), si només n'hi encaixa un
function profDelTitol(M, titol) {
  const t = mots(titol).filter(m => !/^(tutori(a|es)|de|d|del|amb|i)$/.test(m));
  if (t.length < 2) return '';
  const c = Object.values(M.profs).filter(p => conte(t, mots(p.nom)) || conte(mots(p.complet), t));
  return c.length === 1 ? c[0].id : '';
}
/* Dues sessions d'un substitut i del professor que substitueix? Al Gwido hi ha les classes de tots dos a la
 * mateixa hora, però només en fa una dels dos: no és cap solapament. Amb un tercer professor, sí que ho és. */
export function sonSubstitucio(M, a, b) {
  const titol = s => s.tipus === 'nl' ? profDelTitol(M, s.titol) : '';
  let x = a.profId || titol(a), y = b.profId || titol(b);
  if (x && x === y) { x = titol(a) || x; y = titol(b) || y; }
  return !!x && !!y && x !== y && (M.profs[x]?.substitueix === y || M.profs[y]?.substitueix === x);
}

// ---------- Formulari ----------
const parteix = s => s.includes(',') ? [s.slice(s.indexOf(',') + 1).trim(), s.slice(0, s.indexOf(',')).trim()] : [s, ''];

/* Afegeix (id buit) o edita un professor. enFet(id) es crida després de desar o esborrar.
 * inicial: valors ja escrits, quan es passa d'afegir a editar el que ja hi era. */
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
  const noms = esp.especialitats.map(e => e.nom);
  const proposades = p && !p.app ? [...new Set([...(G.especialitats || []).map(x => x.nom), ...M.sessions.filter(s => s.profId === p.id && s.grup).map(s => s.grup.assig)])].filter(n => noms.includes(n)) : [];
  const v = {
    nom: delGwido ? nomG : app.nom || '', llinatges: delGwido ? llinG : app.llinatges || '',
    correu: correuG || app.correu || '', correuPersonal: app.correuPersonal ?? base.correuPersonal, telefon: app.telefon ?? base.telefon,
    especialitats: [...(app.especialitats || proposades)], departament: app.departament || '', substitueix: p?.substitueix || '',
  };
  for (const [k, x] of Object.entries(inicial)) if (x?.length && !(delGwido && (k === 'nom' || k === 'llinatges')) && !(k === 'correu' && correuG)) v[k] = x;
  // Substitut que ara mateix no substitueix ningú (la substitució s'ha acabat)
  const lliure = !!p?.substitut && !p.substitueix, darrera = p ? substitucionsAcabades(M, p.id)[0] : null;
  const depDe = n => esp.especialitats.find(e => e.nom === n)?.departament || '';
  let triades = v.especialitats, depTocat = !!v.departament;
  if (!depTocat) v.departament = depDe(triades[0]);

  const deps = Object.entries(esp.departaments || {});
  const altres = Object.values(M.profs).filter(x => x.id !== p?.id).sort((a, b) => (a.complet || a.nom).localeCompare(b.complet || b.nom, 'ca'));
  const inp = (k, lab, type = 'text', extra = '') => `<label>${lab}<input type="${type}" name="${k}" value="${esc(v[k])}" autocomplete="off" ${extra}></label>`;
  const fix = 'readonly tabindex="-1"';
  modal(`<h2>${p ? 'Edita el professor/a' : 'Afegeix un professor/a'}</h2>
    <form class="form pf" data-f novalidate>
      ${inp('nom', 'Nom', 'text', delGwido ? fix : 'required')}${inp('llinatges', 'Llinatges', 'text', delGwido ? fix : 'required')}
      <div class="full pf-dup note warn" data-dup hidden></div>
      ${inp('correu', 'Correu del centre', 'email', correuG ? fix : '')}${inp('correuPersonal', 'Correu personal', 'email')}
      ${inp('telefon', 'Telèfon', 'tel')}
      ${delGwido ? `<p class="pf-nota pf-costat">El nom${correuG ? ' i el correu del centre venen' : ' ve'} del Gwido: si no ${correuG ? 'són correctes, canviau‑los' : 'és correcte, canviau‑lo'} allà.</p>` : '<p class="pf-nota pf-costat">Aquestes dades només les veu l\'equip directiu. No es crea cap accés a l\'app ni s\'envia cap correu.</p>'}
      <h3 class="full">Què farà</h3>
      <label>Especialitats<select data-esp></select></label>
      <label>Departament<select name="departament"><option value="">—</option>${deps.map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select></label>
      <div class="full pf-triades" data-triades></div>
      <div class="full pf-subs">
        <label class="chk"><input type="checkbox" name="substitut" ${v.substitueix || p?.substitut ? 'checked' : ''}><span><b>Substitut/a</b><small>${lliure && darrera ? `Va substituir ${esc(darrera.titular?.nom || darrera.nom)} fins al ${dataCurta(darrera.fins)}. ` : ''}Sense marcar, és un professor permanent.</small></span></label>
        <label data-titular hidden>Substitueix a<select name="substitueix"><option value="">${lliure ? 'Ara no substitueix ningú' : '— Triau el professor —'}</option>${altres.map(x => `<option value="${esc(x.id)}" ${x.id === v.substitueix ? 'selected' : ''}>${esc(x.complet || x.nom)}</option>`).join('')}</select></label>
      </div>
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
      const perDep = [...deps, ['', 'Altres']].map(([k, n]) => [n, esp.especialitats.filter(e => (deps.some(d => d[0] === e.departament) ? e.departament : '') === k && !triades.includes(e.nom))]).filter(([, l]) => l.length);
      $('[data-esp]', f).innerHTML = `<option value="">${triades.length ? 'Afegeix-ne una altra…' : '— Triau l\'especialitat —'}</option>${perDep.map(([n, l]) => `<optgroup label="${esc(n)}">${l.sort((a, b) => a.nom.localeCompare(b.nom, 'ca')).map(e => `<option>${esc(e.nom)}</option>`).join('')}</optgroup>`).join('')}`;
      $('[data-triades]', f).innerHTML = triades.map(n => `<span class="pf-esp">${esc(n)}<button type="button" data-treu="${esc(n)}" aria-label="Treu ${esc(n)}" title="Treu">✕</button></span>`).join('') || '<small class="muted">Encara no n\'hi ha cap de triada.</small>';
      if (!depTocat) f.elements.departament.value = depDe(triades[0]);
    };
    pintaEsp();
    $('[data-esp]', f).onchange = e => { if (e.target.value) { triades = [...triades, e.target.value]; pintaEsp(); error(''); } };
    $('[data-triades]', f).onclick = e => { const b = e.target.closest('[data-treu]'); if (b) { triades = triades.filter(n => n !== b.dataset.treu); pintaEsp(); $('[data-esp]', f).focus(); } };
    const mostraTitular = () => { $('[data-titular]', f).hidden = !f.elements.substitut.checked; if (!f.elements.substitut.checked) f.elements.substitueix.value = ''; error(''); };
    f.elements.substitut.onchange = mostraTitular;
    mostraTitular();

    // Nom que ja hi és: s'avisa mentre s'escriu i s'ofereix editar el que ja hi ha
    const com = () => delGwido ? { iguals: [], semblants: [] } : professorsComAquest(M, `${val('nom')} ${val('llinatges')}`, p?.id);
    const escrit = () => ({ correu: val('correu'), correuPersonal: val('correuPersonal'), telefon: val('telefon'), especialitats: triades, departament: depTocat ? val('departament') : '', substitueix: f.elements.substitut.checked ? val('substitueix') : '' });
    const pintaDup = () => {
      const { iguals, semblants } = com(), l = [...iguals, ...semblants].slice(0, 3), box = $('[data-dup]', f);
      box.hidden = !l.length;
      box.innerHTML = l.map(x => `<div><span>${iguals.includes(x) ? 'Ja és al professorat' : 'N\'hi ha un de semblant'}: <b>${esc(x.complet || x.nom)}</b></span><button type="button" class="btn btn-sm btn-ghost" data-edita-dup="${esc(x.id)}">Edita la seva fitxa</button></div>`).join('');
    };
    f.elements.nom.oninput = f.elements.llinatges.oninput = () => { pintaDup(); error(''); };
    $('[data-dup]', f).onclick = e => { const b = e.target.closest('[data-edita-dup]'); if (b) formulariProfessor(b.dataset.editaDup, enFet, escrit()); };
    pintaDup();

    f.onsubmit = async e => {
      e.preventDefault();
      if (!delGwido && !val('nom')) return error('Falta el nom.', f.elements.nom);
      if (!delGwido && !val('llinatges')) return error('Falten els llinatges.', f.elements.llinatges);
      for (const k of ['correu', 'correuPersonal']) if (!f.elements[k].checkValidity()) return error('Aquest correu no és correcte. Revisau-lo.', f.elements[k]);
      if (!delGwido && !triades.length) return error('Triau almenys una especialitat.', $('[data-esp]', f));
      const titular = f.elements.substitut.checked ? val('substitueix') : '';
      if (f.elements.substitut.checked && !titular && !lliure) return error('Triau a quin professor substitueix.', f.elements.substitueix);
      if (titular && p && M.profs[titular]?.substitueix === p.id) return error(`${M.profs[titular].complet || M.profs[titular].nom} ja consta com a substitut d'aquest professor.`, f.elements.substitueix);
      const { iguals, semblants } = com();
      if (iguals.length) return error(`${iguals[0].complet || iguals[0].nom} ja és al professorat. Editau la seva fitxa en lloc d'afegir-lo un altre pic.`, f.elements.llinatges);
      const nous = semblants.filter(x => !(app.noEs || []).includes(x.id));
      if (nous.length && !await confirma(`Al professorat ja hi ha ${nous.map(x => x.complet || x.nom).join(' i ')}. ${val('nom')} ${val('llinatges')} és una altra persona?`, { titol: 'Un nom semblant', ok: 'És una altra persona', cancel: 'Torna al formulari' })) return;

      const ara = new Date().toISOString();
      const x = { ...app, id: app.id || p?.id || 'app-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        nom: val('nom'), llinatges: val('llinatges'), correu: correuG ? '' : val('correu'), correuPersonal: val('correuPersonal'), telefon: val('telefon'),
        especialitats: triades, departament: val('departament'), substitut: f.elements.substitut.checked, substitueix: titular, editat: ara };
      // Es torna a obrir la darrera substitució: ja no consta com a acabada
      if (titular && lliure && darrera && (darrera.titular?.id || darrera.id) === titular) x.acabades = app.acabades.slice(0, -1);
      if (!p) x.creat = ara;
      if (nous.length) x.noEs = [...(app.noEs || []), ...nous.map(y => y.id)];
      // El que és igual que al Gwido no es copia: així, si allà canvia, aquí també
      if (delGwido) for (const k of ['telefon', 'correuPersonal']) if (x[k] === base[k]) delete x[k];
      const b = $('[data-desa]', f);
      b.disabled = true;
      try { await desa(x); dlg.close(); toast(p ? 'Professor/a desat' : 'Professor/a afegit'); enFet(p?.id || x.id); }
      catch (e2) { b.disabled = false; error('No s\'ha pogut desar: ' + e2.message); }
    };
    const es = $('[data-esborra]', f);
    if (es) es.onclick = async () => {
      const T = await dades('tutories').catch(() => null);
      const nT = Object.values(T?.tutors || {}).filter(t => t === p.id).length, nS = M.sessions.filter(s => s.profId === p.id).length, subs = substitutsDe(M, p.id);
      const us = [nS && `fa ${nS} ${nS === 1 ? 'classe' : 'classes'} a l'horari`, nT && `és tutor de ${nT} ${nT === 1 ? 'alumne' : 'alumnes'}`, subs.length && `té de substitut/a ${subs.map(s => s.complet || s.nom).join(' i ')}`].filter(Boolean);
      if (!await confirma(`S'esborraran les dades de ${p.complet || p.nom} desades a l'app. No es pot desfer.${us.length ? `\nAtenció: ${us.join(', ')}.` : ''}`, { titol: 'Esborrar el professor/a?', ok: 'Esborra', perill: true })) return;
      try { await esborra(p.app.id); dlg.close(); toast('Professor/a esborrat'); enFet(''); }
      catch (e2) { error('No s\'ha pogut esborrar: ' + e2.message); }
    };
    if (!p) f.elements.nom.focus();
  });
}
