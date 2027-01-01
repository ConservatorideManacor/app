import { $, esc, dades, modal, toast, avisa, textSobre, dataCurta, dataLlarga, isoDia, normalitza, quadreBloc, LOGO_PER_DEFECTE } from './util.js';
import { ambServidor } from './servidor.js';
import { avalua, modelDe, assignaturaDe, destria, modalitatsDe, magatzem, contingutInforme, aliesGrao, esAssistencia, textNota, filaInforme, carregaConfig, clauAv, periodesDe } from './notes.js';

/* Informes d'avaluació
 * ---------------------------------------------------------------
 * L'informe és com el del Gwido: una portada amb les dades de l'alumne, la nota de cada assignatura i què vol dir
 * cada nivell de competència, i després un quadre per assignatura amb tots els apartats i els comentaris.
 * Un informe és una fotografia: porta tots els textos a dins i no canvia si després es canvia el model o una nota.
 *
 * contingut = { nom, expedient, programa, tutor, curs, periode, creat,
 *   assignatures: [{ nom, nivell, profs, nota, dec, min, apartats: [{ nom, pes, blocs: [{ nom, alies, bg, text }] }], com: [[títol, text]] }] }
 */

const ord = n => (/^\d+$/.test(String(n)) ? n + ({ 1: 'r', 2: 'n', 3: 'r', 4: 't' }[n] || 'è') : String(n || ''));
export const nomAssignatura = a => a.nom + (a.nivell ? ` (${ord(a.nivell)})` : '');
export const color = bg => (/^#?[0-9a-f]{6}$/i.test(bg || '') ? '#' + bg.replace('#', '') : '');
// Etiqueta amb el color del graó: el mateix que al Gwido
export const etiqueta = (alies, bg, cls = '') => {
  const c = color(bg), blanc = !c || /^#ffffff$/i.test(c);
  return `<span class="av-et${blanc ? ' blanc' : ''}${cls ? ' ' + cls : ''}"${blanc ? '' : ` style="background:${c};color:${textSobre(c)}"`}>${esc(alies)}</span>`;
};
export const pct = pes => (pes > 0 ? `${(pes * 100).toLocaleString('ca', { maximumFractionDigits: 1 })} %` : '');

// El que es veu d'una avaluació dins l'informe
export function assignaturaInforme(C, model, N, { nom, nivell = '', profs = [], faltes = null }) {
  ({ nom, nivell } = destria(nom, nivell));
  const r = avalua(C, model, N, faltes);
  return {
    nom, nivell, profs, nota: r.nota, dec: r.dec, text: r.text,
    apartats: r.apartats.filter(a => a.inf).map(a => ({ nom: a.nom, pes: a.pes || 0, blocs: a.blocs.filter(b => b.fet).map(b => ({ nom: b.nom, alies: aliesGrao(b.grao), bg: b.grao?.bg || '', text: b.text })) })).filter(a => a.blocs.length),
    com: model.comentaris.map((c, i) => [c.t, (N?.com?.[i] || '').trim(), c.inf]).filter(c => c[1] && c[2]).map(c => c.slice(0, 2)),
  };
}

const NIVELLS = [['No assolit', 'ff0033', 'ni comprèn ni executa.'], ['Competència novell', 'ff9900', 'no comprèn ni/o executa amb dificultat generalitzada.'], ['Competència bàsica', 'ffff00', 'comprèn i executa amb dificultat generalitzada.'],
  ['Competència mitjana', 'ccff33', 'comprèn i executa amb dificultats puntuals.'], ['Competència avançada', '00ff00', 'comprèn i executa amb autonomia.']];
// L'escala de competències de la portada: cinc graons, de menys a més
const graons = () => `<div class="inf-escala"><div class="inf-graons" aria-hidden="true">${NIVELLS.map(([n, c], i) => `<span style="height:${28 + i * 18}px;background:#${c};color:${textSobre('#' + c)}">${n.replace('Competència ', '')}</span>`).join('')}</div>
  <dl>${[...NIVELLS].reverse().map(([n, , t]) => `<div><dt>${n}:</dt><dd>${t}</dd></div>`).join('')}</dl></div>`;
const FEBLE = /^(no assolit|novell|iniciat)/i;
const ambCompetencies = inf => inf.assignatures.some(a => a.apartats.some(x => x.blocs.some(b => /^(avançat|mitjà|bàsic|novell)$/i.test(b.alies))));

export function htmlInforme(inf, centre) {
  const ambNota = inf.assignatures.some(a => a.nota != null);
  return `<article class="inf">
    <section class="inf-portada">
      <header><img src="${esc(centre.logo || LOGO_PER_DEFECTE)}" alt=""><div><strong>${esc(centre.nom)}</strong><span>Curs ${esc(inf.curs)}</span></div><div class="inf-dreta"><strong>Informe d'avaluació</strong><span>${esc(inf.periode)}</span></div></header>
      <dl class="inf-dades"><div><dt>Alumne/a</dt><dd>${esc(inf.nom)}</dd></div>${inf.expedient ? `<div><dt>N. d'expedient</dt><dd>${esc(inf.expedient)}</dd></div>` : ''}
        ${inf.programa ? `<div><dt>Programa</dt><dd>${esc(inf.programa)}</dd></div>` : ''}${inf.tutor ? `<div><dt>Professor/a tutor/a</dt><dd>${esc(inf.tutor)}</dd></div>` : ''}</dl>
      <table class="inf-notes" data-no-ordena><thead><tr><th>Assignatura</th>${ambNota ? '<th>Nota</th>' : ''}</tr></thead><tbody>${inf.assignatures.map(a => `<tr><td>${esc(nomAssignatura(a))}</td>${ambNota ? `<td>${a.nota == null ? '—' : esc(textNota(a.nota, a.dec))}</td>` : ''}</tr>`).join('')}</tbody></table>
      ${ambCompetencies(inf) ? graons() : ''}
    </section>
    ${inf.assignatures.map(a => `<section class="inf-assig"><h2>${esc(nomAssignatura(a))}</h2>${a.profs.length ? `<p class="inf-prof">Professorat: ${a.profs.map(esc).join(', ')}</p>` : ''}
      ${a.apartats.map(x => (x.blocs.every(b => esAssistencia(b.nom) || !b.bg || /^f{6}$/i.test(b.bg)) && esAssistencia(x.nom)
        ? `<div class="inf-ap curt"><h3>${esc(x.nom)}</h3>${x.blocs.map(b => `<p>${esc(b.nom)}: <strong>${esc(b.alies)}</strong></p>`).join('')}</div>`
        : `<div class="inf-ap"><h3>${esc(x.nom)}${pct(x.pes) ? ` <small>${pct(x.pes)}</small>` : ''}</h3><ul>${x.blocs.map(b => `<li><div><span>${esc(b.nom)}</span>${etiqueta(b.alies, b.bg)}</div>${b.text ? `<p>${esc(b.text)}</p>` : ''}</li>`).join('')}</ul></div>`)).join('')}
      ${a.com.map(([t, x]) => `<div class="inf-com"><h3>${esc(t)}</h3><p>${esc(x).replace(/\n/g, '<br>')}</p></div>`).join('')}</section>`).join('')}
  </article>`;
}

/* Imprimir o desar en PDF: la mateixa pàgina, amagant tot el que no és l'informe (css, body.imprimint).
 * El títol del document és el nom que el navegador proposa per al fitxer. */
export async function imprimeix(html, titol, { apaisat = false } = {}) {
  const caixa = document.createElement('div');
  caixa.className = 'full-impres'; caixa.innerHTML = html;
  const estil = document.createElement('style');
  estil.textContent = `@page { size: A4 ${apaisat ? 'landscape' : 'portrait'}; margin: 14mm 13mm 15mm; @bottom-right { content: "Pàgina " counter(page) " de " counter(pages); font: 9pt sans-serif; color: #555; } }`;
  document.head.append(estil); document.body.append(caixa); document.body.classList.add('imprimint');
  const abans = document.title; document.title = titol;
  await Promise.all([...caixa.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  const acaba = () => { caixa.remove(); estil.remove(); document.body.classList.remove('imprimint'); document.title = abans; };
  addEventListener('afterprint', acaba, { once: true });
  window.print();
}
export const nomFitxer = inf => `${inf.nom} - ${inf.periode} ${inf.curs}`.replace(/[\\/:*?"<>|]/g, '');
export async function imprimeixInformes(llista) {
  if (!llista.length) return;
  const centre = await dades('centre');
  await imprimeix(llista.map(i => htmlInforme(i, centre)).join(''), llista.length === 1 ? nomFitxer(llista[0]) : `Informes ${llista[0].periode} ${llista[0].curs}`);
}

// ---------- Resultats: alumnat i famílies ----------
let meusP = null;
export const oblidaInformes = () => { meusP = null; };
export const meusInformes = () => (meusP ||= magatzem.meus().catch(e => { meusP = null; throw e; }));
const deMes = l => [...l].sort((a, b) => b.data.localeCompare(a.data));

// Una assignatura a la pantalla: la nota a la vista i, en obrir-la, tot el detall
const assigPantalla = (a, obert = false) => {
  const rep = a.apartats.flatMap(x => (esAssistencia(x.nom) ? [] : x.blocs)), comptes = new Map();
  for (const b of rep) comptes.set(b.alies, { n: (comptes.get(b.alies)?.n || 0) + 1, bg: b.bg });
  return `<details class="av-assig"${obert ? ' open' : ''}><summary><span class="av-assig-nom"><strong>${esc(nomAssignatura(a))}</strong><small>${esc(a.profs.join(', '))}</small></span>
      <span class="av-assig-mini">${[...comptes].map(([t, x]) => etiqueta(x.n > 1 ? `${x.n} × ${t}` : t, x.bg)).join('')}</span>
      ${a.nota != null ? `<b class="av-nota${a.nota < 5 ? ' baixa' : ''}">${esc(textNota(a.nota, a.dec))}</b>` : ''}</summary>
    <div class="av-assig-cos">${a.com.map(([t, x]) => `<div class="av-com"><h4>${esc(t.charAt(0) + t.slice(1).toLowerCase())}</h4><p>${esc(x).replace(/\n/g, '<br>')}</p></div>`).join('')}
      ${a.apartats.map(x => `<h4>${esc(x.nom.charAt(0) + x.nom.slice(1).toLowerCase())}${pct(x.pes) ? ` <small>${pct(x.pes)} de la nota</small>` : ''}</h4><ul class="av-blocs">${x.blocs.map(b => `<li><div><span>${esc(b.nom)}</span>${etiqueta(b.alies, b.bg)}</div>${b.text ? `<p>${esc(b.text)}</p>` : ''}</li>`).join('')}</ul>`).join('')}</div></details>`;
};
export const informePantalla = (inf, { obre = false } = {}) => inf.assignatures.map(a => assigPantalla(a, obre)).join('') || '<p class="muted">Aquest informe no té cap assignatura.</p>';

export async function vistaNotes(main) {
  const l = deMes(await meusInformes());
  const perAlumne = new Map();
  for (const f of l) { const id = f.cap.alumne; if (!perAlumne.has(id)) perAlumne.set(id, []); perAlumne.get(id).push(f); }
  main.innerHTML = `<div class="page-head"><div><h1>Avaluació</h1><p>Les notes i els informes que ha publicat el centre.</p></div></div>
    ${l.length ? [...perAlumne.values()].map(fs => `${perAlumne.size > 1 ? `<h2 class="av-qui">${esc(fs[0].cap.nom)}</h2>` : ''}${fs.map((f, i) => {
    const inf = contingutInforme(f);
    return quadreBloc(`${esc(f.cap.nomPeriode)} <small>curs ${esc(f.cap.curs)}</small>`, `${i ? `<details class="mes-info"><summary>Mostra les notes</summary>${informePantalla(inf)}</details>` : informePantalla(inf)}`,
      { classe: 'av-informe', dreta: `<button type="button" class="btn btn-sm btn-ghost" data-pdf="${esc(f.clau)}">Imprimeix o desa en PDF</button>` });
  }).join('')}`).join('') : '<div class="card empty"><h2>Encara no hi ha cap informe</h2><p>Quan el centre publiqui les notes d\'un trimestre, sortiran aquí.</p></div>'}`;
  main.onclick = e => { const b = e.target.closest('[data-pdf]'); if (b) imprimeixInformes([contingutInforme(l.find(f => f.clau === b.dataset.pdf))]); };
  // Queda apuntat que la família l'ha vist (un cop al dia i per informe)
  for (const fs of perAlumne.values()) {
    const f = fs[0], k = `cm.vist.${f.clau}`, avui = isoDia(new Date());
    try { if (localStorage.getItem(k) === avui) continue; localStorage.setItem(k, avui); } catch { /* */ }
    magatzem.consulta(f.cap.alumne, f.clau).catch(e => console.warn('Consulta:', e));
  }
}
// Avís a l'inici de les famílies quan hi ha notes
export async function avisNotes() {
  const l = deMes(await meusInformes().catch(() => []));
  if (!l.length) return '';
  const darrers = l.filter(f => f.periode === l[0].periode);
  return `<a class="card av-avis" href="#/notes"><span><strong>Ja hi ha les notes: ${esc(darrers[0].cap.nomPeriode)}</strong><small>${darrers.map(f => esc(f.cap.nom)).join(' · ')}</small></span><span class="btn btn-sm">Mira-les</span></a>`;
}

// ---------- Copiar les avaluacions del Gwido ----------
/* S'executa dins el Gwido amb la sessió de qui el clica. Només llegeix i baixa un fitxer; no hi canvia res. */
export function copiaAvaluacions() {
  (async () => {
    if (!/gwido\.cat$/.test(location.hostname)) { alert('Obriu aquest marcador amb el Gwido obert i la sessió iniciada.'); return; }
    const t0 = document.title;
    const doc = async u => new DOMParser().parseFromString(await (await fetch(u)).text(), 'text/html');
    const net = x => (x?.textContent || '').trim().replace(/\s+/g, ' ');
    const pers = [...(await doc('/avaluacio/periodes?pp=500')).querySelectorAll('table tbody tr')].map(r => ({ id: r.id.replace('row_', ''), curs: net(r.cells[0]).slice(0, 9), nom: net(r.cells[1]), inici: net(r.cells[2]), fi: net(r.cells[3]) }));
    const L = [...(await doc('/avaluacio/informes?pp=2000')).querySelectorAll('table tbody tr')].map(r => ({ id: r.id.replace('row_', ''), curs: net(r.cells[1]), nom: net(r.cells[2]), creat: net(r.cells[3]), visible: /alumnat/.test(r.cells[5]?.innerHTML || ''), de: net(r.cells[7]) }));
    const curs = pers.map(p => p.curs).sort().pop(), D = { font: 'Gwido-avaluacio', copiat: new Date().toISOString(), curs, periodes: [] };
    for (const p of pers.filter(x => x.curs === curs)) {
      const gs = L.filter(g => g.curs === curs && g.nom === p.nom);
      if (!gs.length) continue;
      const P = { ...p, grups: [], alumnes: {} };
      D.periodes.push(P);
      for (const g of gs) {
        const e = await doc('/avaluacio/informes/' + g.id + '/edit');
        P.grups.push({ de: g.de, creat: g.creat, visible: g.visible, alumnes: [...e.querySelectorAll('table.taula_informativa tr')].map(r => (r.innerHTML.match(/gestio\/alumnes\/([^\/"?]+)\/edit/) || [])[1]).filter(Boolean) });
      }
      const ids = [...new Set(P.grups.flatMap(g => g.alumnes))];
      for (const [i, id] of ids.entries()) {
        document.title = `Copiant ${i + 1} de ${ids.length}…`;
        const t = await (await fetch(`/gestio/alumnes/${id}/avaluacio/actualitza_preinforme?periode_id=${p.id}`, { headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/javascript, */*' } })).text();
        const m = t.match(/\.html\("((?:[^"\\]|\\[\s\S])*)"\)/);
        const q = new DOMParser().parseFromString((m ? m[1] : '').replace(/\\([\s\S])/g, (a, c) => ({ n: '\n', t: '\t' }[c] ?? c)), 'text/html');
        P.alumnes[id] = [...q.querySelectorAll('.model_seccio')].map(s => {
          const h4 = s.querySelector('h4.preinforme_assignatura'), pr = h4.querySelector('.preinforme_assignatura_professorat'), prof = net(pr).replace(/^Professorat:\s*/, '');
          pr?.remove();
          return { nom: net(h4), prof, inf: s.classList.contains('informe') ? 1 : 0,
            com: [...s.querySelectorAll('.preinforme_comentari')].map(c => {
              const k = c.querySelector('.preinforme_comentari_titol'), ti = net(k); k?.remove();
              return [ti, [...c.querySelectorAll('p')].map(x => { x.querySelectorAll('br').forEach(b => b.replaceWith('\n')); return x.textContent.trim(); }).join('\n').trim() || net(c), c.classList.contains('informe') ? 1 : 0];
            }),
            ap: [...s.querySelectorAll('.model_apartat')].map(a => [net(a.querySelector('.preinforme_apartat')), a.classList.contains('informe') ? 1 : 0, [...a.querySelectorAll('.model_bloc')].map(b => {
              const n = b.querySelector('.preinforme_bloc_nota_alies'), r = b.querySelector('.preinforme_bloc_rubrica');
              const o = [net(n), ((n?.getAttribute('style') || '').match(/background-color:#(\w+)/) || [])[1] || '', net(r)];
              n?.remove(); r?.remove();
              return [net(b).replace(/:\s*$/, ''), ...o];
            })]) };
        });
      }
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(D)], { type: 'application/json' })), download: 'gwido-avaluacio.json' });
    document.body.append(a); a.click();
    document.title = t0;
    alert('Fet. Ara importau el fitxer a l\'aplicació: Avaluació → Informes → «Copia del Gwido».');
  })();
}
export const codiMarcadorAvaluacio = () => 'javascript:' + encodeURIComponent(`(${copiaAvaluacions.toString()})()`.replace(/\n\s*/g, ' '));

const clau = t => normalitza(t).replace(/[^a-z0-9]+/g, ' ').trim();
const dmyIso = t => { const m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(t || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
/* Fitxer del Gwido → files per desar. Cada alumne queda amb l'informe tal com era i, si se sap de quin grup és
 * cada assignatura, les notes també queden posades a «Avaluar». No desa res: torna { files, resum }. */
export async function llegeixCopia(D, M, { info = {} } = {}) {
  if (D?.font !== 'Gwido-avaluacio' || !Array.isArray(D.periodes)) throw new Error('Aquest fitxer no és una còpia de les avaluacions del Gwido.');
  const C = await carregaConfig(), centre = await dades('centre'), P = periodesDe(centre);
  const files = [], sense = new Set(), r = { informes: 0, notes: 0, assignatures: 0, senseModel: sense, periodes: [] };
  for (const g of D.periodes) {
    const p = P.find(x => x.curs === g.curs && clau(x.nom) === clau(g.nom)) || P.find(x => x.inici === dmyIso(g.inici) && x.fi === dmyIso(g.fi));
    if (!p) throw new Error(`El període «${g.nom}» (${g.curs}) no és a l'app. Afegiu-lo a Avaluació → Períodes i tornau-ho a provar.`);
    r.periodes.push(p.nom);
    const av = new Map(); // idGrup → fila
    for (const t of g.grups) for (const id of t.alumnes) {
      const h = M?.alumnes[id], seves = (g.alumnes[id] || []);
      if (!seves.length) continue;
      const assignatures = [];
      for (const s of seves) {
        const m = /^(.*?)\s*\((\d)[^)]*\)$/.exec(s.nom), nom = m && assignaturaDe(C, m[1]) ? m[1] : s.nom, nivell = m && nom !== s.nom ? m[2] : '';
        const a = assignaturaDe(C, nom), model = modelDe(C, a, nivell);
        // Les notes, a partir del nom de cada apartat, de cada bloc i de cada graó
        const N = { ...(nivell ? { nivell } : {}), blocs: {}, com: [] };
        let bons = 0, tots = 0;
        if (model) {
          const netAp = x => clau(x.replace(/\(\s*[\d.,]+\s*%\s*\)\s*$/, '')), netB = netAp;
          const usats = new Set();
          for (const [nomAp, , blocs] of s.ap) {
            const x = model.apartats.find(y => clau(y.nom) === netAp(nomAp) && !usats.has(y)); if (x) usats.add(x);
            for (const [nomB, alies] of blocs) {
              tots++;
              const b = x?.blocs.find(y => clau(y.nom) === netB(nomB)), gr = b && C.escala.get(x.escala || model.escala)?.graons.find(y => clau(aliesGrao(y)) === clau(alies));
              if (gr) { N.blocs[b.id] = [{ v: gr.v }]; bons++; }
            }
          }
          for (const [ti, tx] of s.com) { const i = model.comentaris.findIndex((c, k) => clau(c.t) === clau(ti || 'OBSERVACIONS') && !N.com[k]); if (i >= 0) N.com[i] = tx; }
          N.com = Array.from(N.com, x => x || '');
        } else sense.add(s.nom);
        const e = model && bons === tots ? avalua(C, model, N) : null;
        const pesDe = x => { const q = /\(\s*([\d.,]+)\s*%\s*\)\s*$/.exec(x); return q ? +q[1].replace(',', '.') / 100 : 0; }, neta = x => x.replace(/\s*\(\s*[\d.,]+\s*%\s*\)\s*$/, '');
        if (s.inf) assignatures.push({
          nom, nivell, profs: s.prof ? s.prof.split(/\s*,\s*/) : [], nota: e?.nota ?? null, dec: e?.dec || 0, text: e?.text || '',
          apartats: s.ap.filter(x => x[1]).map(([n, , blocs]) => ({ nom: neta(n), pes: pesDe(n), blocs: blocs.filter(b => b[1]).map(([bn, alies, bg, text]) => ({ nom: neta(bn), alies, bg, text })) })).filter(x => x.blocs.length),
          com: s.com.filter(c => c[2] && c[1]).map(([ti, tx]) => [ti || 'OBSERVACIONS', tx]),
        });
        r.assignatures++;
        const grups = (h?.grups || []).map(x => M.grups[x]).filter(Boolean);
        let grup = grups.find(x => clau(x.assignatura) === clau(nom));
        if (!grup) { // Va amb el grup de tothom, però amb el model de «música a mida» o de pendent
          const v = `v:${nom}${nivell ? '|' + nivell : ''}`;
          grup = grups.find(x => !seves.some(y => clau(y.nom.replace(/\s*\(\d[^)]*\)$/, '')) === clau(x.assignatura)) && modalitatsDe(C, assignaturaDe(C, x.assignatura)).some(y => y.v === v));
          if (grup) N.nivell = v;
        }
        if (grup && model && (Object.keys(N.blocs).length || N.com.some(Boolean))) {
          if (!av.has(grup.id)) av.set(grup.id, { clau: clauAv(p.id, grup.id), tipus: 'avaluacio', periode: p.id, data: p.fi, sessions: [], grups: [grup.id], grup: grup.id, notes: {}, nivells: {}, resum: {}, font: 'gwido', desat: new Date().toISOString() });
          const f = av.get(grup.id), x = avalua(C, model, N);
          f.notes[id] = { ...N, model: model.id }; if (N.nivell) f.nivells[id] = N.nivell;
          f.resum[id] = resumDe(x); r.notes++;
        }
      }
      if (!assignatures.length) continue;
      const tutorNom = t.de.replace(/^.*tutor\/a\s*/, ''), nat = tutorNom.includes(',') ? tutorNom.split(',').map(x => x.trim()).reverse().join(' ') : tutorNom;
      const i = info[id] || {}, tutor = Object.values(M?.profs || {}).find(x => clau(x.complet) === clau(nat));
      const nom = h?.nom || i.nom || `Expedient ${id}`;
      const inf = { nom, expedient: id, programa: i.programa || '', tutor: nat, curs: p.curs, periode: p.nom, creat: dmyIso(t.creat), assignatures };
      files.push(filaInforme(p, { alumne: id, nom, tutor: tutor?.id || '', tutorNom: nat, creat: dmyIso(t.creat), font: 'gwido', finals: finalsDe(inf) }, inf, h?.grups || [], t.visible));
      r.informes++;
    }
    files.push(...av.values());
  }
  return { files, resum: r };
}
export const finalsDe = inf => inf.assignatures.map(a => [nomAssignatura(a), a.nota == null ? '' : textNota(a.nota, a.dec)]);
export const resumDe = x => ({ f: x.fets, t: x.total, c: x.complet ? 1 : 0, nota: x.nota, dec: x.dec, ini: x.comencat ? 1 : 0 });
