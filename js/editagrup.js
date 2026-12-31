/* Edita un grup, o una sessió sense grup (només equip directiu)
 * Els mateixos quadres de la pàgina, amb camps en lloc de dades i un sol «Desa». El que canvia es guarda a l'app damunt
 * el valor del Gwido (js/canvisgrup.js); cada camp diferent diu què hi ha al Gwido i permet tornar-hi. */
import { $, $$, esc, dades, normalitza, isoDia, quadreBloc, ORDRE_PROGRAMES, confirma, avisa, toast, activitatDe, tipusHora, llistaTipusHores } from './util.js';
import { clauNL, dadesNL, idNou, esquelet } from './canvisgrup.js';
import { nCada, textCada, TEXT_FESTIU } from './setmanes.js';
import { ambServidor, fitxes } from './servidor.js';
import { noHiEs, marcaProf, nomsSubstituts } from './professorat.js';
import { carrega as carregaAssistencia, oblidaAssistencia } from './assistencia.js';
import { canviaGrup, esborraGrup, assigCurta, canviaSessions, afegeixSessio, llevaSessions, hhmm, minuts, solapen, titolSessio, proximes, diaMes, DIES } from './horaris.js';

let pendent = false; // hi ha canvis sense desar?
export const edicioPendent = () => pendent;
export const descartaEdicio = () => { pendent = false; };
addEventListener('beforeunload', ev => { if (pendent) ev.preventDefault(); });

const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
const isoDe = t => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(t || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const dmyDe = t => t ? t.split('-').reverse().join('/') : '';
const llista = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} i ${l.at(-1)}` : l[0] || '';
const ordena = (a, b) => a.localeCompare(b, 'ca', { numeric: true });

// Desplegables i textos de les dues pantalles
function opcions(M) {
  const op = (val, text, act) => `<option value="${esc(val)}" ${val === act ? 'selected' : ''}>${esc(text)}</option>`;
  const perEdifici = {};
  for (const e of Object.values(M.espais)) (perEdifici[e.edifici] ||= []).push(e);
  const optsAula = act => op('', 'Sense aula', act) + Object.entries(perEdifici).map(([ed, l]) => `<optgroup label="${esc(ed)}">${l.filter(e => e.vigent !== false || e.id === act).sort((a, b) => ordena(a.nom, b.nom)).map(e => op(e.id, `${e.nom}${e.capacitat ? ` · ${e.capacitat} places` : ''}`, act)).join('')}</optgroup>`).join('');
  const profs = Object.values(M.profs).filter(p => p.origen).sort((a, b) => ordena(a.complet || a.nom, b.complet || b.nom));
  const equips = Object.values(M.equips).sort((a, b) => ordena(a.nom, b.nom));
  const optsQui = act => op('', 'Sense professor', act)
    + (act && act[0] !== 'g' && !profs.some(p => 'p:' + p.id === act) && !equips.some(e => 'e:' + e.id === act) ? op(act, nomQui(act), act) : '')
    + profs.filter(p => !noHiEs(p) || 'p:' + p.id === act).map(p => op('p:' + p.id, `${p.complet || p.nom}${noHiEs(p) ? ` (${marcaProf(p).toLowerCase()})` : ''}`, act)).join('')
    + (act?.[0] === 'g' ? op(act, nomQui(act), act) : '')
    + (equips.length ? `<optgroup label="Equips">${equips.map(e => op('e:' + e.id, e.nom, act)).join('')}</optgroup>` : '');
  const nomQui = q => !q ? 'sense professor' : q[0] === 'g' ? (M.d.noLectives || []).find(n => n.tipus === 'gestor' && n.id === q.slice(2))?.etiqueta.replace(/\s*\(.*\)$/, '') || q.slice(2) : q[0] === 'e' ? M.equips[q.slice(2)]?.nom || q.slice(2) : M.profs[q.slice(2)]?.complet || M.profs[q.slice(2)]?.nom || q.slice(2);
  const nomAula = id => M.espais[id]?.nom || 'sense aula';
  const quan = s => `${s.dia} ${s.inici}–${s.final}`;
  const dates = s => [s.des && `des del ${dmyDe(s.des)}`, s.fins && `fins al ${dmyDe(s.fins)}`].filter(Boolean).join(' ');
  // Quan es fa: dates i, si no és cada setmana, quines toquen
  const periode = s => [dates(s) && 'Es fa ' + dates(s) || 'Tot el curs', s.cada > 1 && textCada(s.cada)].filter(Boolean).join(' · ');
  const camps = (s, obert) => `<details ${obert || s.cada > 1 ? 'open' : ''}><summary>${periode(s)}</summary>
      <div class="gr-dates"><label>Des del<input type="date" data-k="des" value="${s.des}"></label><label>Fins al<input type="date" data-k="fins" value="${s.fins}"></label>
        <label>Cada quantes setmanes<select data-k="cada">${[...new Set([1, 2, 3, 4, s.cada])].sort((a, b) => a - b).map(n => op(String(n), n > 1 ? `Cada ${n} setmanes` : 'Cada setmana', String(s.cada))).join('')}</select></label>
        <label data-toca>Una setmana que toca<input type="date" data-k="toca" value="${s.toca}" min="${M.curs.inici}" max="${M.curs.fi}"></label></div>
      <small class="gr-prox" data-prox role="status"></small></details>`;
  // Torna a escriure el resum i les tres pròximes dates, per veure de seguida si és correcte
  const posaPeriode = (el, s) => {
    $('summary', el).textContent = periode(s);
    $('[data-toca]', el).hidden = !(s.cada > 1);
    const h = alesHores(s), l = s.cada > 1 && s.toca && s.inici ? proximes(h, M) : [];
    $('[data-prox]', el).textContent = !(s.cada > 1) ? '' : !s.toca ? 'Posau qualsevol dia d\'una setmana que es faci, passada o futura. Mentrestant, a l\'horari surt cada setmana.'
      : `${l.length ? `Pròximes dates: ${l.map(x => `${s.dia} ${diaMes(x)}`).join(', ')}.` : 'Aquest curs ja no es fa més.'} ${TEXT_FESTIU}`;
  };
  // En triar cada quantes setmanes; si és cada setmana, no hi ha cap data a posar
  const triaCada = (el, s, n) => { s.cada = +n; if (s.cada < 2) { s.toca = ''; $('[data-k=toca]', el).value = ''; } };
  return { op, optsAula, optsQui, nomQui, nomAula, quan, dates, camps, posaPeriode, triaCada };
}
const nota = (l, err = []) => [...err.map(t => `<small class="gr-error">${esc(t)}</small>`), ...l.map(t => `<small class="warn-txt">⚠ ${esc(t)}</small>`)].join('');
const alesHores = s => ({ dia: DIES.indexOf(s.dia), ini: minuts(s.inici), fi: minuts(s.final), des: s.des, fins: s.fins, cada: s.cada, toca: s.toca });
const diuCada = (dif, g) => (dif.includes('cada') || dif.includes('toca')) && textCada(g.cada) + (g.cada > 1 && !g.toca ? ', sense dir quines' : '');
const idSessio = n => `app${Date.now().toString(36)}${n}`;
// Una sessió nova compta des d'avui (o des que comença el curs)
const iniciNova = M => [isoDia(new Date()), M.curs.inici].sort().at(-1);
// La sessió buida d'un grup nou: si no s'hi posa res, no compta
const enBlanc = s => s.nova && !s.dia && !s.inici && !s.final && !s.espaiId && !s.qui;
const igual = (a, b) => ['dia', 'inici', 'final', 'espaiId', 'qui', 'des', 'fins', 'cada', 'toca'].filter(k => a[k] !== b[k]);

// Un grup nou, amb la mateixa pàgina buida. inicial: { programa, nivell, agrupacio } ja triats
export const creaGrup = (main, M, inicial, surt) => editaGrup(main, M, { id: idNou(), mostra: '', programa: inicial.programa, permanent: true, senseApp: { nom: '', programa: '' }, app: { agrupacio: inicial.agrupacio }, crea: true, nivell: inicial.nivell }, surt);

// sessio: la que s'ha clicat a l'horari, per obrir-ho allà mateix
export async function editaGrup(main, M, g, surt, sessio = '') {
  const crea = !!g.crea;
  const cfg = (await dades('grups').catch(() => null))?.grups?.find(x => x.id === g.id);
  const cru = crea ? { ...esquelet(g.id), nivell: g.nivell, places: '' } : M.d.grups.find(x => x.id === g.id), canvi = M.d.canvisApp?.[g.id], cs = canvi?.sessions || {};
  // Els valors del Gwido. D'un canvi antic (d'abans que es guardassin) no se saben fins a la pròxima còpia: «vells»
  // propi: creat a l'app, no té res amb què comparar
  const propi = crea || !!canvi?.nou;
  const G = canvi?.gwido || cru, vells = new Set(canvi ? canvi.gwido ? canvi.vells || [] : Object.keys(cs) : []);
  const idProf = id => M.profs[id]?.id || id;
  const deSessio = s => ({ dia: s.dia, inici: s.inici, final: s.final, espaiId: s.espaiId || '', qui: !s.profId ? '' : s.profTipus === 'equip' ? 'e:' + s.profId : 'p:' + idProf(s.profId), des: isoDe(s.des), fins: isoDe(s.fins), cada: nCada(s.periodicitat), toca: isoDe(s.toca) });
  const nomAl = m => M.alumnes[m.id]?.nom || natural(m.nom);

  // ---------- Estat de l'edició ----------
  const gw = { nomVisible: g.senseApp.nom, programa: g.senseApp.programa, assignatura: G.assignatura || '', nivell: String(G.nivell || ''), places: String(G.places ?? ''), agrupacio: !!cfg?.agrupacio };
  const v = { nomVisible: g.mostra, programa: g.programa, assignatura: cru.assignatura || '', nivell: String(cru.nivell || ''), places: String(cru.places ?? ''), agrupacio: g.app?.agrupacio ?? gw.agrupacio };
  if (propi) Object.assign(gw, v);
  const gwSes = Object.fromEntries(G.sessions.map(s => [s.sessio, deSessio(s)]));
  let ses = [...cru.sessions.map(s => ({ id: s.sessio, ...deSessio(s), nova: !!s.nova })), ...G.sessions.filter(s => cs[s.sessio]?.treta).map(s => ({ id: s.sessio, ...deSessio(s), treta: true, jaTreta: true }))];
  let al = (cru.membres || []).map(m => ({ id: m.id, nom: m.nom }));
  const ini = structuredClone({ v, ses, al: al.map(m => m.id) });
  if (crea) ses.push({ id: idSessio(0), dia: '', inici: '', final: '', espaiId: '', qui: '', des: iniciNova(M), fins: '', cada: 1, toca: '', nova: true });
  const gwAl = G.membres || [], hiEraAlGwido = new Set(gwAl.map(m => m.id));
  let nNova = 1, candidats = null;

  const { op, optsAula, optsQui, nomQui, nomAula, quan, dates, camps, posaPeriode, triaCada } = opcions(M);
  const assigs = [...new Set(M.d.grups.map(x => x.assignatura).concat(v.assignatura, gw.assignatura).filter(Boolean))].sort(ordena);
  let titolPropi = !crea, mostraFalten = !crea; // el títol l'ha escrit qui edita; s'ha provat de desar amb coses que falten
  const progs = [...new Set([...ORDRE_PROGRAMES, v.programa, gw.programa].filter(Boolean))];

  // ---------- Pintat ----------
  const gwido = k => `<small class="gr-gw" data-gw="${k}" hidden></small>`;
  const camp = (k, nom, cos, cls = '') => `<label class="${cls}">${nom}${cos}${gwido(k)}</label>`;
  const cTitol = camp('nomVisible', 'Títol', `<input type="text" name="nomVisible" value="${esc(v.nomVisible)}" autocomplete="off" maxlength="120">`, 'mig');
  const cAssig = camp('assignatura', 'Assignatura', `<select name="assignatura">${v.assignatura ? '' : op('', '—', '')}${assigs.map(a => op(a, a, v.assignatura)).join('')}</select>`, 'mig');
  const cProg = camp('programa', 'Programa', `<select name="programa">${v.programa ? '' : op('', 'Triau el programa', '')}${progs.map(p => op(p, p, v.programa)).join('')}</select>`, 'mig');
  main.innerHTML = `<div class="page-head"><div><span class="eyebrow">${crea ? '<a href="#/grups">Grups</a>' : `<a href="#/horaris">Horaris</a> · ${g.permanent ? 'grup' : 'classe individual'} · edició`}</span><h1>${crea ? 'Afegir grup' : esc(g.mostra)}</h1>
      <p class="muted" style="font-size:.85rem">${propi ? 'Aquest grup és només a l\'app: no va al Gwido.' : 'Els canvis es queden a l\'app: no van al Gwido.'}</p></div></div>
    <form class="gr-edita" data-f novalidate>
    ${quadreBloc('Dades', `<div class="gr-camps gr-fitxa">
      ${crea ? cProg + cAssig + cTitol : cTitol + cAssig + cProg}
      ${camp('nivell', 'Curs', `<input type="text" name="nivell" value="${esc(v.nivell)}" autocomplete="off" maxlength="20" placeholder="${g.permanent && !crea ? 'Segons el títol' : ''}">`)}
      ${camp('places', 'Places', `<input name="places" type="number" min="0" step="1" inputmode="numeric" value="${esc(v.places)}">`)}
      ${g.permanent ? `<div class="gr-check"><label><input type="checkbox" name="agrupacio" ${v.agrupacio ? 'checked' : ''}> És una agrupació</label>${gwido('agrupacio')}</div>` : ''}
      <div class="avis-sessio" data-avis-dades></div></div>`, { programa: g.programa })}
    ${quadreBloc('Professor i horari', '<div data-sessions></div><button type="button" class="link gr-afegeix" data-nova>Afegeix una sessió</button>', { programa: g.programa })}
    ${quadreBloc('Alumnes', `<div class="gr-alumnes" data-alumnes></div><div class="gr-cerca"><label>Afegeix un alumne<input type="search" data-cerca autocomplete="off" placeholder="Cerca pel nom" aria-controls="gr-trobats"></label><div class="gr-trobats" id="gr-trobats" data-trobats></div></div>
      <div class="avis-sessio" data-avis-alumnes></div>`, { programa: g.programa, dreta: '<small data-compta></small>' })}
    ${propi && !crea ? '<button type="button" class="link gr-esborra" data-esborra-grup>Esborra el grup</button>' : ''}
    <div class="cfg-barra gr-barra"><small data-estat role="status"></small><span><button type="button" class="btn btn-ghost" data-cancela>Cancel·la</button><button type="button" class="btn" data-desa disabled>${crea ? 'Crea el grup' : 'Desa'}</button></span></div>
    </form>`;
  const f = $('[data-f]', main), estat = $('[data-estat]', f), boto = $('[data-desa]', f), cont = $('[data-sessions]', f), de = id => ses.find(s => s.id === id);

  const pintaSessions = () => {
    const vives = ses.filter(s => !s.treta);
    cont.innerHTML = ses.map(s => {
      if (s.treta) return `<div class="gr-treta" data-sessio="${esc(s.id)}"><s>${esc(quan(s))}${s.espaiId ? ` · ${esc(nomAula(s.espaiId))}` : ''}</s> <small>${s.jaTreta ? 'treta a l\'app' : 'es traurà en desar'}</small> <button type="button" class="link" data-torna-sessio>Torna-la a posar</button></div>`;
      const n = vives.indexOf(s) + 1, i = ini.ses.find(x => x.id === s.id);
      return `<fieldset class="gr-camps" data-sessio="${esc(s.id)}">
        <legend>Sessió${vives.length > 1 ? ' ' + n : ''} <small>${i ? `· ara, ${esc(quan(i))}` : crea ? '' : '· nova'}</small></legend>
        <label>Dia<select data-k="dia">${s.dia ? '' : op('', '—', '')}${DIES.map(d => op(d, d, s.dia)).join('')}</select></label>
        <label>Comença<input type="time" step="300" data-k="inici" value="${s.inici}"></label>
        <label>Acaba<input type="time" step="300" data-k="final" value="${s.final}"></label>
        <label class="llarg">Aula<select data-k="espaiId">${optsAula(s.espaiId)}</select></label>
        <label class="llarg">Professor/a<select data-k="qui">${optsQui(s.qui)}</select></label>
        <div class="avis-sessio" data-avis></div>
        <div class="gr-mes">${camps(s, s.datesObertes)}
          <button type="button" class="link" data-treu-sessio>Treu la sessió</button></div>
      </fieldset>`;
    }).join('') || '<p class="muted" style="margin:0">Aquest grup no té cap sessió a l\'horari.</p>';
  };
  const pintaAlumnes = () => {
    const ara = new Set(al.map(m => m.id)), tots = [...al, ...ini.al.filter(id => !ara.has(id)).map(id => ({ id, nom: cru.membres.find(m => m.id === id).nom, fora: true }))];
    $('[data-alumnes]', f).innerHTML = tots.sort((a, b) => ordena(nomAl(a), nomAl(b))).map(m => m.fora
      ? `<span class="gr-al fora"><s>${esc(nomAl(m))}</s><button type="button" data-posa-al="${esc(m.id)}" aria-label="Torna a posar ${esc(nomAl(m))}" title="Torna a posar">↩</button></span>`
      : `<span class="gr-al${ini.al.includes(m.id) ? '' : ' nou'}">${esc(nomAl(m))}<button type="button" data-treu-al="${esc(m.id)}" aria-label="Treu ${esc(nomAl(m))}" title="Treu">✕</button></span>`).join('') || '<p class="muted" style="margin:0">Encara no hi ha cap alumne.</p>';
  };

  // ---------- Què ha canviat ----------
  const perDesar = s => ({ dia: s.dia, inici: s.inici, final: s.final, espaiId: s.espaiId, des: dmyDe(s.des), fins: dmyDe(s.fins), periodicitat: textCada(s.cada), toca: dmyDe(s.toca), ...quiFa(s.qui) });
  // Amb una substitució, aquí hi ha sempre el titular: el substitut només es posa si es tria
  function quiFa(q) {
    const id = q.slice(2), tipus = q[0] === 'e' ? 'equip' : 'professor', p = M.profs[id];
    return { profId: id, profTipus: tipus, profNom: tipus === 'professor' && p && p.origen !== 'gwido' ? p.complet || p.nom : undefined };
  }
  const canvis = () => {
    const c = { camps: {}, sessions: {}, noves: {}, tretes: [], tornen: [], afegits: [], trets: [] };
    for (const k in v) if (v[k] !== ini.v[k]) c.camps[k] = v[k] === gw[k] ? null : k === 'places' ? +v[k] : k === 'nomVisible' ? v[k].trim() : v[k];
    for (const s of ses) {
      const i = ini.ses.find(x => x.id === s.id);
      if (!i) { if (!s.treta && !enBlanc(s)) c.noves[s.id] = JSON.parse(JSON.stringify(perDesar(s))); continue; }
      if (s.treta) { if (!i.treta) c.tretes.push(s.id); continue; }
      if (i.treta) c.tornen.push(s.id);
      const ks = igual(s, i), tot = perDesar(s), x = {};
      for (const k of ks) if (k === 'qui') { x.profId = tot.profId; x.profTipus = tot.profTipus; if (tot.profNom) x.profNom = tot.profNom; } else if (k === 'cada') x.periodicitat = tot.periodicitat; else x[k] = tot[k];
      if (ks.length) c.sessions[s.id] = x;
    }
    c.afegits = al.filter(m => !ini.al.includes(m.id)); c.trets = ini.al.filter(id => !al.some(m => m.id === id));
    return c;
  };
  const nCanvis = c => [c.camps, c.sessions, c.noves, c.tretes, c.tornen, c.afegits, c.trets].reduce((n, x) => n + Object.keys(x).length, 0);

  // ---------- Avisos ----------
  const comprova = () => {
    let mal = false;
    // Dades
    const err = [];
    const prog = f.elements.programa.value, falten = [];
    if (!prog) falten.push('Falta el programa.');
    if (!v.nomVisible.trim()) falten.push('Falta el títol.');
    if (mostraFalten) err.push(...falten);
    if (v.places !== '' && !(Number.isInteger(+v.places) && +v.places >= 0)) err.push('Les places han de ser un nombre sencer.');
    // Dos grups amb el mateix nom es confondrien a les llistes
    const igualQue = v.nomVisible.trim() && Object.values(M.grups).find(x => x.id !== g.id && x.permanent && x.programa === prog && normalitza(x.mostra) === normalitza(v.nomVisible.trim()));
    $('[data-avis-dades]', f).innerHTML = nota(igualQue && (crea || v.nomVisible !== ini.v.nomVisible) ? [`Ja hi ha un grup que es diu així a ${prog}.`] : [], err);
    const marca = { nomVisible: mostraFalten && !v.nomVisible.trim(), programa: mostraFalten && !prog, places: err.some(t => t.startsWith('Les places')) };
    for (const k in marca) f.elements[k].setAttribute('aria-invalid', marca[k]);
    mal ||= err.length > 0 || falten.length > 0;
    for (const k in gw) {
      const el = $(`[data-gw="${k}"]`, f); if (!el) continue;
      el.hidden = propi || v[k] === gw[k];
      const html = el.hidden ? '' : `Al Gwido: ${esc(k === 'agrupacio' ? gw[k] ? 'sí' : 'no' : gw[k] || 'res')} <button type="button" class="link" data-torna="${k}">Torna-hi</button>`;
      if (el.innerHTML !== html) el.innerHTML = html;
    }
    // Sessions
    const altres = M.sessions.filter(x => x.grup?.id !== g.id && x.tipus);
    const vives = ses.filter(s => !s.treta), perAlumne = [];
    for (const s of vives) {
      const el = $(`[data-sessio="${CSS.escape(s.id)}"]`, cont), e = [], a = [], h = alesHores(s);
      const falta = enBlanc(s) ? '' : [!s.dia && 'Falta el dia.', !(s.inici && s.final) && 'Falten les hores.'].filter(Boolean).join(' ');
      if (falta) { mal = true; if (mostraFalten) e.push(falta); }
      if (s.inici && s.final && h.fi <= h.ini) e.push('L\'hora d\'acabar ha de ser després de la de començar.');
      if (s.des && s.fins && s.fins < s.des) e.push('La data final ha de ser després de la inicial.');
      if (!e.length && !falta && !enBlanc(s)) {
        const xocs = altres.filter(x => solapen(x, h)), aula = s.espaiId && xocs.find(x => x.espaiId === s.espaiId);
        if (aula) a.push(`${nomAula(s.espaiId)}: a aquesta hora hi ha ${titolSessio(aula)}.`);
        const ara = s.qui[0] === 'p' && M.quiFa(s.qui.slice(2)), p = s.qui && xocs.find(x => ara ? x.profId === ara : x.equipId === s.qui.slice(2));
        if (p) a.push(`${ara ? M.profs[ara]?.nom || nomQui(s.qui) : nomQui(s.qui)} ja té ${titolSessio(p)}.`);
        if (vives.some(x => x !== s && x.inici && x.final && solapen(alesHores(x), h))) a.push('Coincideix amb una altra sessió d\'aquest grup.');
        for (const m of al) { const x = xocs.find(x => x.tipus === 'l' && x.alumnes.includes(m.id)); if (x) perAlumne.push(`${nomAl(m)} ja té ${titolSessio(x)} (${DIES[x.dia]} ${hhmm(x.ini)})`); }
      }
      const P = s.qui[0] === 'p' && M.profs[s.qui.slice(2)], abans = ini.ses.find(x => x.id === s.id)?.qui;
      const extra = P?.fora ? `<small>Ara fa les classes ${esc(nomsSubstituts(M, P.id))}.</small>` : P?.substitueix && s.qui !== abans ? `<small class="warn-txt">⚠ ${esc(P.complet || P.nom)} hi quedarà també quan acabi la substitució.</small>` : '';
      const d = gwSes[s.id], dif = d && !vells.has(s.id) ? igual(s, d) : [];
      const diu = dif.length ? `<small class="gr-gw">Al Gwido: ${esc([dif.some(k => ['dia', 'inici', 'final'].includes(k)) && quan(d), dif.includes('espaiId') && nomAula(d.espaiId), dif.includes('qui') && nomQui(d.qui), (dif.includes('des') || dif.includes('fins')) && (dates(d) || 'tot el curs'), diuCada(dif, d)].filter(Boolean).join(' · '))} <button type="button" class="link" data-torna-gwido>Torna-hi</button></small>`
        : vells.has(s.id) && !s.nova && !propi ? '<small class="gr-gw">Canviada a l\'app. El valor del Gwido se sabrà quan en torneu a copiar els horaris.</small>' : '';
      $('[data-avis]', el).innerHTML = nota(a, e) + extra + diu;
      posaPeriode(el, s);
      mal ||= e.length > 0;
    }
    // Alumnes
    const n = al.length, pl = +v.places || 0;
    $('[data-compta]', f).textContent = `${n}${pl ? ` de ${pl} ${pl === 1 ? 'plaça' : 'places'}` : ''}`;
    const av = pl && n > pl ? [`Hi ha ${n} alumnes i ${pl} ${pl === 1 ? 'plaça' : 'places'}.`] : [], unics = [...new Set(perAlumne)];
    av.push(...unics.slice(0, 4).map(t => t + '.')); if (unics.length > 4) av.push(`I ${unics.length - 4} ${unics.length === 5 ? 'coincidència' : 'coincidències'} més.`);
    const araAl = new Set(al.map(m => m.id)), hiFalten = gwAl.filter(m => !araAl.has(m.id)), hiSobren = al.filter(m => !hiEraAlGwido.has(m.id));
    const diuAl = !propi && (hiFalten.length || hiSobren.length) ? `<small class="gr-gw">Al Gwido: ${esc([hiFalten.length && `també hi ha ${llista(hiFalten.map(nomAl))}`, hiSobren.length && `no hi ha ${llista(hiSobren.map(nomAl))}`].filter(Boolean).join(' · '))}. <button type="button" class="link" data-torna-alumnes>Torna-hi</button></small>` : '';
    $('[data-avis-alumnes]', f).innerHTML = nota(av) + diuAl;
    const nc = nCanvis(canvis());
    pendent = nc > 0;
    boto.disabled = !crea && (!nc || mal);
    estat.textContent = mal && mostraFalten ? 'Hi ha dades per corregir.' : '';
    return !mal;
  };

  // ---------- Cerca d'alumnes ----------
  const carregaCandidats = () => candidats ||= (async () => {
    const m = new Map(Object.values(M.alumnes).map(a => [a.id, { id: a.id, nom: a.nom }]));
    for (const x of M.d.grups) for (const a of x.membres || []) if (a.nom.includes(',')) m.set(a.id, { id: a.id, nom: a.nom });
    // També qui encara no té cap grup
    if (ambServidor) for (const a of await fitxes.nomsAlumnat().catch(() => [])) if (!m.has(a.id) && a.nom) m.set(a.id, a);
    return [...m.values()].map(a => ({ ...a, q: normalitza(`${natural(a.nom)} ${a.nom}`) }));
  })();
  const cerca = $('[data-cerca]', f), trobats = $('[data-trobats]', f);
  const busca = async () => {
    const q = normalitza(cerca.value).trim().split(/\s+/).filter(Boolean);
    if (!q.length) { trobats.innerHTML = ''; return; }
    const l = await carregaCandidats(), text = cerca.value;
    if (cerca.value !== text) return;
    const ja = new Set(al.map(m => m.id)), r = l.filter(a => !ja.has(a.id) && q.every(p => a.q.includes(p))).sort((a, b) => ordena(natural(a.nom), natural(b.nom)));
    trobats.innerHTML = r.slice(0, 8).map(a => `<button type="button" data-afegeix-al="${esc(a.id)}">${esc(natural(a.nom))}</button>`).join('') + (r.length > 8 ? `<small class="muted">i ${r.length - 8} més: escriviu un poc més</small>` : '') || '<small class="muted">No hi ha cap alumne amb aquest nom.</small>';
  };
  cerca.oninput = busca;
  cerca.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('button', trobats)?.click(); } };

  // ---------- Accions ----------
  const llegeixCamp = el => {
    if (el.name in v) {
      v[el.name] = el.type === 'checkbox' ? el.checked : el.value;
      // El títol es proposa a partir de l'assignatura i el curs, fins que se n'escriu un
      if (el.name === 'nomVisible') titolPropi = !!v.nomVisible.trim();
      else if (!titolPropi && ['assignatura', 'nivell'].includes(el.name) && v.assignatura) f.elements.nomVisible.value = v.nomVisible = [assigCurta(v.assignatura), v.nivell.trim()].filter(Boolean).join(' ');
      return true;
    }
    const k = el.dataset.k, s = k && de(el.closest('[data-sessio]').dataset.sessio);
    if (!s) return false;
    // En canviar l'hora d'inici es manté la durada
    if (k === 'inici' && el.value && s.inici && s.final) {
      const dur = minuts(s.final) - minuts(s.inici);
      if (dur > 0) { s.final = hhmm(Math.min(minuts(el.value) + dur, 23 * 60 + 55)); $('[data-k=final]', el.closest('fieldset')).value = s.final; }
    }
    if (k === 'cada') triaCada(el.closest('details'), s, el.value); else s[k] = el.value;
    if (['des', 'fins', 'cada', 'toca'].includes(k)) s.datesObertes = true;
    return true;
  };
  // Els camps de text i nombre, mentre s'escriu; els altres (també les hores), en acabar
  f.addEventListener('input', e => { if (['nomVisible', 'nivell', 'places'].includes(e.target.name) && llegeixCamp(e.target)) comprova(); });
  f.addEventListener('change', e => { if (llegeixCamp(e.target)) comprova(); });
  f.onsubmit = e => e.preventDefault();
  f.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const D = b.dataset, s = b.closest('[data-sessio]') && de(b.closest('[data-sessio]').dataset.sessio);
    if ('torna' in D) { e.preventDefault(); const el = f.elements[D.torna]; v[D.torna] = gw[D.torna]; if (el.type === 'checkbox') el.checked = gw[D.torna]; else el.value = gw[D.torna]; el.focus(); }
    else if ('nova' in D) {
      const u = ses.filter(x => !x.treta).at(-1), dur = u?.inici && u.final ? minuts(u.final) - minuts(u.inici) : 60;
      const n = { id: idSessio(nNova++), dia: u?.dia || 'dilluns', inici: u?.final || '16:00', final: '', espaiId: u?.espaiId || '', qui: u?.qui || '', des: iniciNova(M), fins: '', cada: 1, toca: '', nova: true };
      n.final = hhmm(Math.min(minuts(n.inici) + Math.max(dur, 15), 23 * 60 + 55));
      ses.push(n); pintaSessions(); $(`[data-sessio="${n.id}"] select`, cont).focus();
    } else if ('treuSessio' in D) {
      if (ini.ses.some(x => x.id === s.id)) s.treta = true; else ses = ses.filter(x => x !== s);
      pintaSessions(); ($(`[data-sessio="${CSS.escape(s.id)}"] button`, cont) || $('[data-nova]', f)).focus();
    } else if ('tornaSessio' in D) { s.treta = false; pintaSessions(); $(`[data-sessio="${CSS.escape(s.id)}"] select`, cont).focus(); }
    else if ('tornaGwido' in D) { Object.assign(s, gwSes[s.id]); pintaSessions(); $(`[data-sessio="${CSS.escape(s.id)}"] select`, cont).focus(); }
    else if ('treuAl' in D) { al = al.filter(m => m.id !== D.treuAl); pintaAlumnes(); }
    else if ('posaAl' in D) { al.push({ ...cru.membres.find(m => m.id === D.posaAl) }); pintaAlumnes(); }
    else if ('afegeixAl' in D) { const a = (await carregaCandidats()).find(x => x.id === D.afegeixAl); al.push({ id: a.id, nom: a.nom }); cerca.value = ''; trobats.innerHTML = ''; pintaAlumnes(); cerca.focus(); }
    else if ('tornaAlumnes' in D) { al = gwAl.map(m => ({ id: m.id, nom: m.nom })); pintaAlumnes(); }
    else if ('cancela' in D) { pendent = false; return surt(); }
    else if ('esborraGrup' in D) return esborra(b);
    else if ('desa' in D) return desa();
    else return;
    comprova();
  };
  // Amb assistència no es pot esborrar (es perdria): se li posa data final i es desa com qualsevol canvi
  async function esborra(b) {
    b.disabled = true;
    try {
      oblidaAssistencia();
      const n = (await carregaAssistencia()).controls.filter(c => c.grups?.includes(g.id)).length, vives = ses.filter(s => !s.treta), avui = isoDia(new Date());
      if (n) {
        const text = `Aquest grup té ${n} ${n === 1 ? 'llista passada' : 'llistes passades'} i no es pot esborrar, perquè es perdria l'assistència.`;
        if (!vives.length) return void await avisa(text);
        if (!await confirma(`${text} Si ja no es fa, posau-li data final.`, { ok: 'Posa data final' })) return;
        for (const s of vives) { if (!s.fins || s.fins > avui) s.fins = s.des > avui ? s.des : avui; s.datesObertes = true; }
        pintaSessions(); comprova();
        const el = $('[data-k=fins]', cont);
        el.focus({ preventScroll: true }); el.closest('fieldset').scrollIntoView({ block: 'center' });
        return;
      }
      const m = ini.al.length;
      if (!await confirma(`El grup «${ini.v.nomVisible}» s'esborrarà i no es podrà recuperar.${m ? ` ${m === 1 ? 'L\'alumne no s\'esborra: només deixa' : `Els ${m} alumnes no s'esborren: només deixen`} de tenir aquest grup.` : ''}`, { ok: 'Esborra el grup', perill: true })) return;
      await esborraGrup(g.id, t => { estat.textContent = t; });
      pendent = false;
      toast('Grup esborrat');
      location.hash = '#/grups';
    } catch (e) {
      console.error(e);
      estat.textContent = `No s'ha pogut esborrar: ${e.message}. Tornau-ho a provar.`;
    } finally { b.disabled = false; }
  }
  async function desa() {
    mostraFalten = true;
    if (!comprova() || boto.disabled) { ($('[aria-invalid=true]', f) || $('fieldset:has(.gr-error) select', cont))?.focus(); return; }
    const c = canvis(), surten = c.trets.map(id => nomAl(cru.membres.find(m => m.id === id)));
    if (surten.length && !await confirma(`${llista(surten)} ${surten.length === 1 ? 'sortirà' : 'sortiran'} del grup i ${surten.length === 1 ? 'deixarà' : 'deixaran'} de veure'n l'horari. L'assistència que ja té el grup es conserva.`, { ok: surten.length === 1 ? 'Treu l\'alumne' : 'Treu els alumnes', perill: true })) return;
    if (crea) { c.nou = true; c.camps = { nomVisible: v.nomVisible.trim(), programa: v.programa, assignatura: v.assignatura, nivell: v.nivell.trim(), places: +v.places || 0, agrupacio: v.agrupacio }; }
    const tots = $$('input, select, button', f), abans = tots.map(x => x.disabled);
    tots.forEach(x => { x.disabled = true; });
    try {
      await canviaGrup(g.id, c, t => { estat.textContent = t; });
      pendent = false;
      toast(crea ? 'Grup creat' : 'Grup desat');
      if (crea) location.hash = `#/horaris/grup/${encodeURIComponent(g.id)}`; else await surt();
    } catch (e) {
      console.error(e);
      tots.forEach((x, i) => { x.disabled = abans[i]; });
      estat.textContent = `No s'ha pogut desar: ${e.message}. Tornau-ho a provar.`;
    }
  }

  pintaSessions(); pintaAlumnes(); comprova();
  scrollTo(0, 0);
  const clicada = sessio && $(`[data-sessio="${CSS.escape(sessio)}"] select`, cont);
  (clicada || f.elements[crea ? v.programa ? 'assignatura' : 'programa' : 'nomVisible']).focus({ preventScroll: true });
  if (clicada) clicada.closest('fieldset').scrollIntoView({ block: 'center' });
}

/* Una sessió sense grup: tutoria, taller, assaig, reunió… Els mateixos quadres, només amb el que té.
 * s: la sessió del model. Si la fa un substitut, el que s'edita és el que hi ha a nom del titular. */
export const creaSessio = (main, M, qui, surt) => editaSessio(main, M, { crea: qui }, surt);
export function editaSessio(main, M, s, surt) {
  const { op, optsAula, optsQui, nomQui, nomAula, quan, dates, camps, posaPeriode, triaCada } = opcions(M);
  // El Gwido pot tenir la mateixa a nom del titular i del substitut: es canvien totes dues i així continuen sent una
  const crea = s.crea;
  const base = crea ? [] : [s.id, ...(s.fos || [])].map(id => M.base.find(x => x.id === id)).filter(x => x?.tipus === 'nl'), claus = base.map(x => x.clau);
  const dos = base.length > 1, clau = claus.at(-1), canvi = M.d.canvisNL?.[clau];
  const propi = crea || !!canvi?.nou; // creada a l'app: no té res amb què comparar
  const es = (n, x) => 'n' + (x.clau || clauNL(n, x)) + n.id === base.at(-1).id, on = !crea && M.d.noLectives.find(n => n.sessions.some(x => es(n, x)));
  const { sessions, ...de } = on || {}, crua = sessions?.find(x => es(on, x));
  const qui = o => o.tipus === 'gestor' ? 'g:' + o.id : M.equips[o.id] ? 'e:' + o.id : 'p:' + (M.profs[o.id]?.id || o.id);
  const forma = x => ({ titol: x.titol, que: x.que || '', act: x.act ?? null, dia: x.dia, inici: x.inici, final: x.final, espaiId: x.espaiId, qui: qui(x.de), des: isoDe(x.des), fins: isoDe(x.fins), cada: x.cada, toca: isoDe(x.toca) });
  const ini = crea ? { titol: '', que: '', act: null, dia: '', inici: '', final: '', espaiId: '', qui: crea, des: iniciNova(M), fins: '', cada: 1, toca: '' } : forma(dadesNL(de, crua, M.d)), gw = canvi && !propi ? forma(dadesNL(canvi.gwido.de, canvi.gwido.s, M.d)) : ini, v = { ...ini };
  // El tipus (Configuració → Opcions) el sol dir el títol («Tutoria - …»); si no, es guarda a part. «-»: cap de la llista
  const ALTRES = '-', tipusDe = x => x.que || tipusHora(x.titol) || (x.act && activitatDe(x.titol)) || ALTRES, nomTipus = t => t === ALTRES ? 'Altres' : t;
  const tIni = crea ? llistaTipusHores()[0] || ALTRES : tipusDe(ini), tGw = tipusDe(gw);
  let t = tIni, triat = false, mostraFalten = !crea; // el tipus l'ha triat qui edita; s'ha provat de desar amb coses que falten
  const elTitol = () => v.titol.trim() || (t === ALTRES ? '' : t);
  // El que es desa: el tipus, només si no el diu el títol
  const net = () => { const titol = elTitol(); return { ...v, titol, que: t === (tipusHora(titol) || ALTRES) ? '' : t, act: t === tIni ? v.act : null }; };
  main.innerHTML = `<div class="page-head"><div><span class="eyebrow">${crea ? esc(nomQui(crea)) : '<a href="#/horaris">Horaris</a> · sessió · edició'}</span><h1>${crea ? 'Afegir hores no lectives' : esc(s.titol)}</h1>
      <p class="muted" style="font-size:.85rem">${propi ? 'Només és a l\'app: no va al Gwido.' : 'Els canvis es queden a l\'app: no van al Gwido.'}</p></div></div>
    <form class="gr-edita" data-f novalidate>
    ${quadreBloc('Dades', `<div class="gr-camps gr-fitxa">
      <label class="mig">Tipus<select data-k="tipus">${[...new Set([...llistaTipusHores(), t, tGw, ALTRES])].map(k => op(k, nomTipus(k), t)).join('')}</select><small class="gr-gw" data-gw="tipus" hidden></small></label>
      <label class="mig">Títol<input type="text" data-k="titol" value="${esc(v.titol)}" placeholder="Opcional" autocomplete="off" maxlength="120"><small class="gr-gw" data-gw="titol" hidden></small></label>
      <div class="avis-sessio" data-avis-dades></div></div>`)}
    ${quadreBloc('Professor i horari', `<div class="gr-camps">
      <label>Dia<select data-k="dia">${v.dia ? '' : op('', '—', '')}${DIES.map(d => op(d, d, v.dia)).join('')}</select></label>
      <label>Comença<input type="time" step="300" data-k="inici" value="${esc(v.inici)}"></label>
      <label>Acaba<input type="time" step="300" data-k="final" value="${esc(v.final)}"></label>
      <label class="llarg">Aula<select data-k="espaiId">${optsAula(v.espaiId)}</select></label>
      <label class="llarg">${v.qui[0] === 'g' ? 'Gestió' : 'Professor/a'}<select data-k="qui" ${dos ? 'disabled' : ''}>${optsQui(v.qui)}</select></label>
      <div class="avis-sessio" data-avis></div>
      <div class="gr-mes">${camps(v)}</div>
      </div>`)}
    ${crea ? '' : '<button type="button" class="link gr-esborra" data-lleva>Lleva aquesta sessió</button>'}
    <div class="cfg-barra gr-barra"><small data-estat role="status"></small><span><button type="button" class="btn btn-ghost" data-cancela>Cancel·la</button><button type="button" class="btn" data-desa disabled>${crea ? 'Afegeix' : 'Desa'}</button></span></div>
    </form>`;
  const f = $('[data-f]', main), camp = k => $(`[data-k="${k}"]`, f), boto = $('[data-desa]', f), estat = $('[data-estat]', f);
  const pinta = () => { for (const k of ['titol', 'dia', 'inici', 'final', 'espaiId', 'qui', 'des', 'fins', 'cada', 'toca']) camp(k).value = v[k]; camp('tipus').value = t; };
  const canvis = () => {
    const c = {}, n = net();
    for (const k in n) if (crea || n[k] !== ini[k]) c[k === 'qui' ? 'de' : k] = !propi && n[k] === gw[k] ? null
      : k === 'des' || k === 'fins' || k === 'toca' ? dmyDe(n[k]) : k === 'qui' ? deQui(n[k]) : n[k];
    return c;
  };
  function deQui(q) {
    const id = q.slice(2);
    return q[0] === 'g' ? { tipus: 'gestor', id, etiqueta: nomQui(q) } : { tipus: 'equip', id, etiqueta: `${nomQui(q)} (${id})` };
  }
  const sense0 = () => ['dia', 'inici', 'final'].filter(k => !v[k]).map(camp)[0];
  /* Quines s'han de llevar (null si es cancel·la). La d'un equip és una de sola per a tots. Si el Gwido té la mateixa a nom
   * d'uns altres professors (una reunió de dos), es demana si també es lleva a ells. */
  async function quinesLleva() {
    const nom = `«${s.titol}»`, torna = propi ? 's\'esborrarà i no es podrà recuperar.' : 'deixarà de sortir a l\'app. La podreu recuperar ' + (ini.qui[0] === 'g' ? 'a Horaris i aules, a baix de tot.' : 'des de «Hores no lectives».');
    if (ini.qui[0] === 'e') return await confirma(`${nom} és de l'equip ${nomQui(ini.qui)}: es llevarà a tots els seus membres. ${torna[0].toUpperCase()}${torna.slice(1)}`, { ok: 'Lleva', perill: true }) ? claus : null;
    const altres = propi ? [] : M.base.filter(x => x.tipus === 'nl' && x.profId && !claus.includes(x.clau) && x.titol === base.at(-1).titol && ['dia', 'ini', 'fi', 'espaiId'].every(k => x[k] === base.at(-1)[k]));
    if (!altres.length) return await confirma(`${nom} ${torna}`, { ok: 'Lleva', perill: true }) ? claus : null;
    const noms = llista(altres.map(x => nomQui('p:' + x.profId)));
    const r = await confirma(`${nom} també la ${altres.length === 1 ? 'té' : 'tenen'} ${noms}. La voleu llevar a tothom?`, { ok: 'Lleva-la a tothom', altre: `Només a ${nomQui(ini.qui)}`, perill: true });
    return r === 'altre' ? claus : r ? [...claus, ...altres.map(x => x.clau)] : null;
  }
  const gwido = (k, dif, text) => {
    const el = $(`[data-gw="${k}"]`, f), html = dif ? `Al Gwido: ${esc(text)} <button type="button" class="link" data-torna="${k}">Torna-hi</button>` : '';
    el.hidden = !dif; if (el.innerHTML !== html) el.innerHTML = html;
  };
  const comprova = () => {
    const e = [], a = [], h = alesHores(v), sense = !elTitol(), falta = [!v.dia && 'Falta el dia.', !(v.inici && v.final) && 'Falten les hores.'].filter(Boolean).join(' ');
    $('[data-avis-dades]', f).innerHTML = nota([], sense && mostraFalten ? ['Falta el títol.'] : []);
    camp('titol').setAttribute('aria-invalid', sense && mostraFalten);
    gwido('titol', !propi && elTitol() !== gw.titol, gw.titol);
    gwido('tipus', !propi && t !== tGw, nomTipus(tGw));
    if (falta) { if (mostraFalten) e.push(falta); }
    else if (h.fi <= h.ini) e.push('L\'hora d\'acabar ha de ser després de la de començar.');
    if (v.des && v.fins && v.fins < v.des) e.push('La data final ha de ser després de la inicial.');
    if (!v.qui) e.push('Triau qui la fa: sense professor ni equip no sortiria a cap horari.');
    const P = v.qui[0] === 'p' && M.profs[v.qui.slice(2)];
    if (!e.length && !falta) {
      const xocs = M.sessions.filter(x => x.id !== s.id && solapen(x, h)), aula = v.espaiId && xocs.find(x => x.espaiId === v.espaiId);
      if (aula) a.push(`${nomAula(v.espaiId)}: a aquesta hora hi ha ${titolSessio(aula)}.`);
      const ara = P && M.quiFa(P.id), x = xocs.find(x => ara ? x.profId === ara : x.equipId && x.equipId === v.qui.slice(2));
      if (x) a.push(`${ara ? M.profs[ara]?.nom || nomQui(v.qui) : nomQui(v.qui)} ja té ${titolSessio(x)}.`);
    }
    if (P && P.substitueix && v.qui !== ini.qui) a.push(`${P.complet || P.nom} hi quedarà també quan acabi la substitució.`);
    const extra = P?.fora ? `<small>Ara la fa ${esc(nomsSubstituts(M, P.id))}.${dos ? ' Al Gwido és a nom de tots dos: el professor no es pot canviar fins que acabi la substitució.' : ''}</small>` : '';
    const dif = propi ? [] : igual(v, gw);
    const diu = dif.length ? `<small class="gr-gw">Al Gwido: ${esc([dif.some(k => ['dia', 'inici', 'final'].includes(k)) && quan(gw), dif.includes('espaiId') && nomAula(gw.espaiId), dif.includes('qui') && nomQui(gw.qui), (dif.includes('des') || dif.includes('fins')) && (dates(gw) || 'tot el curs'), diuCada(dif, gw)].filter(Boolean).join(' · '))} <button type="button" class="link" data-torna="horari">Torna-hi</button></small>` : '';
    // Sense número del Gwido no es pot assegurar que en una còpia nova es torni a trobar
    const avis = clau?.[0] === '~' ? '<small class="gr-gw">El Gwido no dona cap número a aquesta sessió. Si allà en canvien el dia, l\'hora o el títol, l\'app no la reconeixerà i us ho dirà a «Errors de dades».</small>' : '';
    $('[data-avis]', f).innerHTML = nota(a, e) + extra + diu + avis;
    posaPeriode(f, v);
    const mal = sense || !!falta || e.length > 0;
    pendent = crea ? !!(v.titol || v.dia || v.inici || v.espaiId) : Object.keys(canvis()).length > 0;
    boto.disabled = !crea && (!pendent || mal);
    estat.textContent = mal && mostraFalten ? 'Hi ha dades per corregir.' : '';
    return !mal;
  };
  const llegeix = el => {
    const k = el.dataset.k;
    if (k === 'tipus') {
      if (v.titol.trim() === t) camp('titol').value = v.titol = el.value === ALTRES ? '' : el.value; // un títol que només deia el tipus
      t = el.value; triat = true;
      return comprova();
    }
    // En canviar l'hora d'inici es manté la durada
    if (k === 'inici' && el.value && v.inici && v.final) { const dur = minuts(v.final) - minuts(v.inici); if (dur > 0) camp('final').value = v.final = hhmm(Math.min(minuts(el.value) + dur, 23 * 60 + 55)); }
    if (k === 'cada') triaCada(f, v, el.value); else v[k] = el.value;
    if (k === 'titol' && !triat) { t = tipusHora(v.titol) || tIni; camp('tipus').value = t; }
    comprova();
  };
  f.addEventListener('input', e => { if (e.target.dataset.k === 'titol') llegeix(e.target); });
  f.addEventListener('change', e => { if (e.target.dataset.k) llegeix(e.target); });
  f.onsubmit = e => e.preventDefault();
  f.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('cancela' in b.dataset) { pendent = false; return surt(); }
    if ('torna' in b.dataset) {
      e.preventDefault();
      const k = b.dataset.torna;
      if (k === 'horari') for (const x of igual(v, gw)) v[x] = gw[x]; else if (k === 'tipus') { t = tGw; v.act = gw.act; triat = true; } else v.titol = gw.titol;
      pinta(); comprova(); camp(k === 'horari' ? 'dia' : k).focus();
      return;
    }
    const treu = 'lleva' in b.dataset && await quinesLleva();
    if (!treu && !('desa' in b.dataset)) return;
    if (!treu) { mostraFalten = true; if (!comprova() || boto.disabled) { (sense0() || $('[aria-invalid=true]', f))?.focus(); return; } }
    const tots = $$('input, select, button', f), abans = tots.map(x => x.disabled), c = canvis(), diu = x => { estat.textContent = x; };
    tots.forEach(x => { x.disabled = true; });
    try {
      if (treu) await llevaSessions(treu, diu); else if (crea) await afegeixSessio(c, diu); else await canviaSessions(claus, c, diu);
      pendent = false;
      toast(treu ? 'Sessió llevada' : crea ? 'Sessió afegida' : 'Sessió desada');
      await surt();
    } catch (err) {
      console.error(err);
      tots.forEach((x, i) => { x.disabled = abans[i]; });
      estat.textContent = `No s'ha pogut desar: ${err.message}. Tornau-ho a provar.`;
    }
  };
  comprova();
  scrollTo(0, 0);
  camp(crea ? 'tipus' : 'titol').focus({ preventScroll: true });
}
