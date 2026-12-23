import { $, $$, esc, dades, isoDia, dataLocal, dataLlarga, dataCurta, hora, fitxa, colorPrograma, textSobre, normalitza, modal, DIES_LLARGS, MESOS, activitatDe, grupsApp } from './util.js';
import { carregaModel, actiu, hhmm, titolSessio, obreSessio, finestraSubstitucio } from './horaris.js';
import { carregaEsdeveniments, properes, obreEsdeveniment } from './calendari.js';
import { resumErrors } from './revisio.js';
import { carrega as carregaAssistencia, nivellsCurs } from './assistencia.js';
import { justificacionsPendents } from './absencies.js';
import { obreCerca } from './cerca.js';
import { enllacosDrive } from './drive.js';
import { alumnes as baseAlumnes } from './alumnat.js';

/* Portada de l'equip directiu: «Avui al centre»
 * ---------------------------------------------------------------
 * Una visió global del dia en una sola pantalla (sense scroll en un portàtil):
 *  · xifres del dia en rajoles de colors (classes, professorat, alumnat, aules i coses per revisar)
 *  · el mapa d'aules: què es fa a cada aula ara (o a l'hora que es triï amb el control lliscant)
 *  · qui ha de venir avui (professorat), totes les classes del dia i les activitats del calendari,
 *    amb un filtre per trobar de seguida on és un grup, un professor o un alumne.
 * Passar llista no és la feina de l'equip directiu: només hi ha un enllaç per fer-ho en nom d'un professor.
 * Per trobar algú a tot el centre hi ha el cercador de dalt, igual a totes les pàgines.
 */

const diaSet = iso => (dataLocal(iso).getDay() + 6) % 7;
const minAra = () => { const a = new Date(); return a.getHours() * 60 + a.getMinutes(); };
const plural = (n, u, p) => `${n} ${n === 1 ? u : p}`;
const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICO = {
  cerca: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
  llista: 'M8 3v3M16 3v3M4 7h16v13H4zM8.5 14l2.5 2.5 5-5',
  xifres: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  falta: 'M12 9v4M12 17v.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  fletxa: 'M9 6l6 6-6 6',
};

// Les sessions d'un dia (lectives i no lectives) i el primer dia amb classes a partir d'avui
function sessionsDia(M, iso) {
  if (M.noLectius.get(iso)) return [];
  const d = diaSet(iso);
  return M.sessions.filter(s => s.dia === d && actiu(s, iso, M));
}
function diaAMostrar(M) {
  const avui = isoDia(new Date());
  if (sessionsDia(M, avui).some(s => s.tipus === 'l')) return avui;
  for (let i = 1; i <= 45; i++) {
    const iso = isoDia(new Date(Date.now() + i * 864e5));
    if (iso > M.curs.fi) break;
    if (sessionsDia(M, iso).some(s => s.tipus === 'l')) return iso;
  }
  return null;
}
const nomDia = iso => {
  const d = dataLocal(iso), avui = isoDia(new Date()), dema = isoDia(new Date(Date.now() + 864e5));
  return iso === avui ? 'avui' : iso === dema ? 'demà' : `${DIES_LLARGS[d.getDay()]} ${d.getDate()} ${/^[aeiou]/.test(MESOS[d.getMonth()]) ? "d'" : 'de '}${MESOS[d.getMonth()]}`;
};

export async function vistaPortadaAdmin(main, P) {
  const [centre, M, cal] = await Promise.all([dades('centre'), carregaModel().catch(() => null), carregaEsdeveniments()]);
  const [R, A] = await Promise.all([
    resumErrors().catch(e => { console.error(e); return null; }),
    carregaAssistencia().catch(() => null),
  ]);
  const avui = isoDia(new Date());
  const periodes = centre.periodesAvaluacio.filter(p => p.curs === centre.curs.nom);
  const actual = periodes.find(p => p.inici <= avui && avui <= p.fi);
  const h = new Date().getHours();
  const nomP = (P?.nom || '').split(' ')[0];

  const cap = `<header class="pt-cap">
      <div class="pt-hola"><span class="eyebrow">${dataLlarga(avui)} · Curs ${esc(centre.curs.nom)}${actual ? ` · ${esc(actual.nom)} fins al ${dataCurta(actual.fi)}` : ''}</span>
        <h1>${h < 14 ? 'Bon dia' : h < 21 ? 'Bon horabaixa' : 'Bona nit'}${nomP ? ', ' + esc(nomP) : ''}</h1></div>
      <div class="pt-cap-acc">
        <a class="btn btn-ghost btn-sm" href="#/avui" title="Passa llista en nom d'un professor" aria-label="Passa llista en nom d'un professor">${ico(ICO.llista)}<span>Passa llista</span></a>
        <button type="button" class="btn btn-ghost btn-sm" data-pt-xifres title="Xifres del curs: matrícula, grups, programes i trimestres" aria-label="Xifres del curs">${ico(ICO.xifres)}<span>Xifres</span></button>
      </div>
    </header>`;

  const lligaCap = () => {
    $('[data-pt-xifres]', main).onclick = () => xifresDelCurs(centre, cal);
  };

  // Sense horaris no hi ha visió del dia: s'explica com tenir-los
  if (!M) {
    main.innerHTML = `<div class="portada">${cap}
      <div class="card empty"><h2>Encara no hi ha els horaris del Gwido</h2>
        <p>Amb els horaris, aquí veureu cada dia quines aules estan ocupades, qui ha de venir i on és cada grup.</p>
        <a class="btn" href="#/horaris">Horaris i aules</a></div></div>`;
    return lligaCap();
  }

  const dia = diaAMostrar(M);
  const esAvui = dia === avui;
  const totes = dia ? sessionsDia(M, dia) : [];
  const classes = totes.filter(s => s.tipus === 'l').sort((a, b) => a.ini - b.ini || titolSessio(a).localeCompare(titolSessio(b), 'ca'));
  const primera = classes.length ? Math.min(...classes.map(s => s.ini)) : 0;
  const darrera = classes.length ? Math.max(...classes.map(s => s.fi)) : 0;
  const ara = minAra();
  // Hora que mostra el mapa d'aules: ara (si és dins l'horari d'avui) o el començament de les classes
  const horaInicial = () => esAvui && ara >= primera && ara < darrera ? ara : primera;
  let t = horaInicial();
  let segueixAra = esAvui && t === ara; // el mapa mostra l'hora actual i s'actualitza tot sol
  let filtre = '';
  let pest = 'prof';

  // ---------- Professorat que ha de venir ----------
  const perProf = new Map();
  for (const s of totes) {
    if (!s.profId || !M.profs[s.profId]) continue;
    const p = perProf.get(s.profId) || { id: s.profId, nom: M.profs[s.profId].nom, ini: s.ini, fi: s.fi, n: 0, nl: 0, aules: new Set(), sess: [] };
    p.ini = Math.min(p.ini, s.ini); p.fi = Math.max(p.fi, s.fi);
    if (s.tipus === 'l') p.n++; else p.nl++;
    if (M.espais[s.espaiId]) p.aules.add(M.espais[s.espaiId].nom);
    p.sess.push(s);
    perProf.set(s.profId, p);
  }
  const profs = [...perProf.values()].sort((a, b) => a.ini - b.ini || a.nom.localeCompare(b.nom, 'ca'));
  const alCentre = p => esAvui && p.ini <= ara && ara < p.fi;
  const nAlCentre = profs.filter(alCentre).length;

  // ---------- Alumnat ----------
  const idsAlumnes = new Set(classes.flatMap(s => s.alumnes || []));
  const avisades = A ? A.previstes.filter(p => idsAlumnes.has(p.alumneId) && p.des <= dia && dia <= (p.fins || p.des)) : [];
  const nAvisades = new Set(avisades.map(p => p.alumneId)).size;

  // ---------- Aules del dia ----------
  const seu = M.seuPrincipal;
  const aules = [...new Set(totes.map(s => s.espaiId).filter(id => M.espais[id]))].map(id => M.espais[id])
    .sort((a, b) => (a.edifici !== seu) - (b.edifici !== seu) || a.edifici.localeCompare(b.edifici, 'ca') || a.nom.localeCompare(b.nom, 'ca', { numeric: true }));
  const edificis = [...new Set(aules.map(a => a.edifici))];
  const sessAula = id => totes.filter(s => s.espaiId === id).sort((a, b) => a.ini - b.ini);
  const ocupadesA = m => new Set(totes.filter(s => s.espaiId && M.espais[s.espaiId] && s.ini <= m && m < s.fi).map(s => s.espaiId)).size;

  // El text que es cerca per a cada sessió: grup, assignatura, professor, aula i alumnes
  const textSessio = s => normalitza([titolSessio(s), s.grup?.assig, s.grup?.programa, M.profs[s.profId]?.nom, M.profs[s.profId]?.complet, M.espais[s.espaiId]?.nom,
    ...(s.alumnes || []).map(id => M.alumnes[id]?.nom)].filter(Boolean).join(' '));
  const cercable = new Map(totes.map(s => [s, textSessio(s)]));
  const coincideix = s => !filtre || cercable.get(s).includes(filtre);

  // ---------- Per revisar ----------
  const nJustif = A ? justificacionsPendents(A).length : 0;
  const niv = A?.controls?.length ? nivellsCurs(A) : null;
  const nRisc = niv ? niv.greu + niv.risc : 0;
  const nErr = R?.total || 0;

  // ---------- Rajoles ----------
  const nClasses = classes.length;
  const enMarxa = esAvui ? classes.filter(s => s.ini <= ara && ara < s.fi).length : 0;
  const subClasses = !dia ? 'No hi ha cap dia amb classe a la vista'
    : !esAvui ? `Avui no n'hi ha · ${nomDia(dia)}`
    : enMarxa ? `${enMarxa} en marxa ara` : ara < primera ? `Comencen a les ${hhmm(primera)}`
    : classes.some(s => s.ini > ara) ? `La propera, a les ${hhmm(Math.min(...classes.filter(s => s.ini > ara).map(s => s.ini)))}` : 'Ja han acabat totes';
  const rajola = (cls, href, etiqueta, valor, sub, extra = '') => `<${href ? `a href="${href}"` : 'div'} class="pt-k ${cls}"${extra}>
      <span class="pt-k-l">${etiqueta}</span><b>${valor}</b><small>${sub}</small></${href ? 'a' : 'div'}>`;
  const rajoles = [
    rajola('k1', '#/horaris', esAvui || !dia ? 'Classes avui' : 'Classes', dia ? nClasses : '—', subClasses),
    rajola('k2', '#/professorat', 'Professorat', profs.length, esAvui ? (nAlCentre ? `${nAlCentre} al centre ara` : profs.length ? 'Ningú al centre ara' : '') : `Han de venir ${nomDia(dia || avui)}`),
    rajola('k3', '#/alumnat', 'Alumnes', idsAlumnes.size, nAvisades ? `${plural(nAvisades, 'absència avisada', 'absències avisades')}` : 'Cap absència avisada'),
    rajola('k4', '#/horaris/lliures', 'Aules ocupades', `<span data-pt-ocupades>${ocupadesA(t)}</span><small class="pt-k-de">/${aules.length}</small>`, `<span data-pt-ocupades-sub></span>`),
    `<div class="pt-k k5"><span class="pt-k-l">Per revisar</span><b>${nErr + nJustif}</b>
      <small>${[nErr ? `<a href="#/revisio">${plural(nErr, 'error de dades', 'errors de dades')}</a>` : '', nJustif ? `<a href="#/absencies">${plural(nJustif, 'justificació', 'justificacions')}</a>` : '',
        nRisc ? `<a href="#/assistencia">${nRisc} en risc d'absentisme</a>` : ''].filter(Boolean).join(' · ') || 'Tot al dia'}</small></div>`,
  ];

  // ---------- Mapa d'aules ----------
  const tile = a => {
    const l = sessAula(a.id);
    const ara_ = l.filter(s => s.ini <= t && t < s.fi);
    const s = ara_[0];
    const destaca = filtre && l.some(x => x.ini <= t && t < x.fi && coincideix(x));
    const apaga = filtre && !destaca;
    if (s) {
      const prg = s.tipus === 'l' ? s.grup?.programa : '';
      const c = prg ? colorPrograma(prg) : '';
      const prof = M.profs[s.profId]?.nom || (M.equips[s.equipId]?.nom ?? '');
      return `<button type="button" class="pt-aula ocupada${s.tipus === 'nl' ? ' nl' : ''}${destaca ? ' destaca' : ''}${apaga ? ' apaga' : ''}" data-ses="${esc(s.id)}"
          ${c ? `style="--pc:${c};--pt:${textSobre(c)}"` : ''} title="${esc(`${a.nom} · ${titolSessio(s)}${prof ? ' · ' + prof : ''} · ${hhmm(s.ini)}–${hhmm(s.fi)}`)}">
        <span class="pt-aula-n">${esc(a.nom)}${ara_.length > 1 ? ` <i>+${ara_.length - 1}</i>` : ''}</span>
        <strong>${esc(titolSessio(s))}</strong>
        <small>fins ${hhmm(s.fi)}${prof ? ' · ' + esc(prof) : ''}</small></button>`;
    }
    const seg = l.find(x => x.ini > t);
    return `<a class="pt-aula lliure${apaga ? ' apaga' : ''}" href="#/horaris/espai/${encodeURIComponent(a.id)}" title="${esc(a.nom)}: lliure">
        <span class="pt-aula-n">${esc(a.nom)}</span><strong>Lliure</strong>
        <small>${seg ? `fins a les ${hhmm(seg.ini)}` : 'ja no hi ha classe'}</small></a>`;
  };
  const mapa = () => edificis.map(e => `${edificis.length > 1 ? `<h3 class="pt-edifici">${esc(e)}</h3>` : ''}
      <div class="pt-aules">${aules.filter(a => a.edifici === e).map(tile).join('')}</div>`).join('');
  const etiquetaHora = () => segueixAra ? `Ara · ${hhmm(t)}` : `A les ${hhmm(t)}`;

  // ---------- Llistes de la dreta ----------
  const filaProf = p => {
    const estat = !esAvui ? '' : alCentre(p) ? 'dins' : ara < p.ini ? 've' : 'fora';
    const titol = { dins: 'Al centre ara', ve: `Arriba a les ${hhmm(p.ini)}`, fora: 'Ja ha acabat' }[estat] || '';
    const aules = [...p.aules].sort((a, b) => a.localeCompare(b, 'ca', { numeric: true }));
    return `<li class="pt-fila" data-cerca="${esc(normalitza(p.nom + ' ' + aules.join(' ') + ' ' + p.sess.map(s => cercable.get(s)).join(' ')))}">
      <i class="pt-estat ${estat}" title="${titol}"></i>
      <span class="pt-fila-t"><strong>${fitxa('professor', p.id, p.nom)}</strong>
        <small>${[p.n ? plural(p.n, 'classe', 'classes') : '', p.nl ? plural(p.nl, 'reunió', 'reunions') : '', aules.slice(0, 3).join(', ') + (aules.length > 3 ? '…' : '')].filter(Boolean).join(' · ')}</small></span>
      <span class="pt-hores">${hhmm(p.ini)}–${hhmm(p.fi)}</span>
      <button type="button" class="pt-falta" data-falta="${esc(p.id)}" title="Si ${esc(p.nom)} falta: classes afectades i qui el pot substituir" aria-label="Si ${esc(p.nom)} falta">${ico(ICO.falta)}</button></li>`;
  };
  const filaClasse = s => {
    const prg = s.grup?.programa;
    const n = (s.alumnes || []).length;
    const avisatsAqui = A ? (s.alumnes || []).filter(id => avisades.some(p => p.alumneId === id && (p.ini == null || (p.ini < s.fi && s.ini < p.fi)))).length : 0;
    return `<li class="pt-fila pt-classe${esAvui && s.ini <= ara && ara < s.fi ? ' ara' : ''}" data-ses="${esc(s.id)}" tabindex="0">
      <span class="pt-hores">${hhmm(s.ini)}<small>${hhmm(s.fi)}</small></span>
      <i class="pt-prg" style="--pc:${prg ? colorPrograma(prg) : 'var(--ink-3)'}" title="${esc(prg || '')}"></i>
      <span class="pt-fila-t"><strong>${esc(titolSessio(s))}</strong>
        <small>${esc([M.espais[s.espaiId]?.nom || 'sense aula', M.profs[s.profId]?.nom, plural(n, 'alumne', 'alumnes')].filter(Boolean).join(' · '))}${avisatsAqui ? ` · <b class="pt-avis">${plural(avisatsAqui, 'absència', 'absències')}</b>` : ''}</small></span></li>`;
  };
  // Activitats del calendari: les d'avui i dels propers dies
  const evs = properes(cal, 40);
  const perDia = [];
  for (const e of evs) {
    const d = e.inici.slice(0, 10) < avui ? avui : e.inici.slice(0, 10);
    let g = perDia.find(x => x.d === d);
    if (!g) { if (perDia.length >= 4) break; perDia.push(g = { d, l: [] }); }
    g.l.push(e);
  }
  const filaEv = e => `<li data-ev="${esc(e.id)}" tabindex="0" class="ev-fila cat-ev-${esc(e.categoria || 'altres')}">
      ${e.totElDia || e.inici.slice(0, 10) < avui ? '<span class="ev-h tot">Tot el dia</span>' : `<span class="ev-h">${hora(e.inici)}</span>`}<i class="ev-barra"></i>
      <span class="ev-t" title="${esc(e.categoriaNom || 'Altres')}"><strong>${esc(e.titol)}</strong>${e.lloc ? `<small>${esc(e.lloc.replace(/, Manacor$/, ''))}</small>` : ''}</span></li>`;
  const activitats = perDia.length
    ? perDia.map(g => `<h3 class="dia-cap">${nomDia(g.d).replace(/^./, c => c.toUpperCase())}</h3><ul class="ev-llista">${g.l.map(filaEv).join('')}</ul>`).join('')
    : '<p class="muted">No hi ha activitats properes.</p>';

  const PEST = {
    prof: { nom: 'Professorat', n: profs.length, html: () => profs.length ? `<ul class="pt-llista">${profs.map(filaProf).join('')}</ul>` : '<p class="muted pt-buit">Ningú té classe aquest dia.</p>' },
    classes: { nom: 'Classes', n: classes.length, html: () => classes.length ? `<ul class="pt-llista">${classes.map(filaClasse).join('')}</ul>` : '<p class="muted pt-buit">No hi ha classes aquest dia.</p>' },
    act: { nom: 'Activitats', n: null, html: () => activitats },
  };

  main.innerHTML = `<div class="portada">${cap}
    <div class="pt-ks">${rajoles.join('')}</div>
    <div class="pt-cos">
      <section class="card pt-mapa">
        <div class="card-cap"><h2>${dia ? (esAvui ? 'Aules' : `Aules ${nomDia(dia)}`) : 'Aules'}</h2>
          <span class="pt-mapa-enll"><a href="#/horaris/lliures">Aules lliures</a><a href="#/horaris">Horaris →</a></span></div>
        ${!dia ? '<p class="muted">No hi ha classes en les properes setmanes.</p>' : `
          ${!esAvui ? `<p class="note pt-nota${M.noLectius.has(avui) ? ' festiu' : ''}">Avui no hi ha classe${M.noLectius.get(avui) ? ` (${esc(M.noLectius.get(avui))})` : ''}. Mostram ${nomDia(dia)}.</p>` : ''}
          <div class="pt-hora">
            <label for="pt-t" data-pt-etiq>${etiquetaHora()}</label>
            <input id="pt-t" type="range" min="${Math.floor(primera / 15) * 15}" max="${Math.max(Math.floor(primera / 15) * 15, Math.floor((darrera - 1) / 15) * 15)}" step="15" value="${t}" data-pt-t aria-label="Hora del mapa d'aules">
            <span class="pt-hora-rang">${hhmm(primera)}–${hhmm(darrera)}</span>
            ${esAvui && ara >= primera && ara < darrera ? '<button type="button" class="btn btn-ghost btn-sm" data-pt-ara hidden>Ara</button>' : ''}
          </div>
          <div class="pt-mapa-cos" data-pt-mapa>${mapa()}</div>`}
      </section>
      <section class="card pt-dia">
        <div class="pt-pest" role="tablist">${Object.entries(PEST).map(([k, p]) => `<button type="button" role="tab" data-pest="${k}" aria-selected="${k === pest}">${p.nom}${p.n != null ? ` <small>${p.n}</small>` : ''}</button>`).join('')}</div>
        <label class="pt-filtre" data-pt-filtre-cap>${ico(ICO.cerca)}<input type="search" data-pt-filtre placeholder="Grup, aula, professor o alumne…" aria-label="Filtra les classes del dia" autocomplete="off"></label>
        <div class="pt-dia-cos" data-pt-dia></div>
      </section>
    </div></div>`;

  lligaCap();
  const cos = $('[data-pt-dia]', main);
  const filtreIn = $('[data-pt-filtre]', main);
  const pintaMapa = () => {
    const m = $('[data-pt-mapa]', main);
    if (!m) return;
    m.innerHTML = mapa();
    $('[data-pt-etiq]', main).textContent = etiquetaHora();
    $('[data-pt-ocupades]', main).textContent = ocupadesA(t);
    const lliures = aules.length - ocupadesA(t);
    $('[data-pt-ocupades-sub]', main).textContent = `${lliures} lliure${lliures === 1 ? '' : 's'} ${segueixAra ? 'ara' : `a les ${hhmm(t)}`}`;
    const b = $('[data-pt-ara]', main);
    if (b) b.hidden = segueixAra;
  };
  const pintaLlista = () => {
    cos.innerHTML = PEST[pest].html();
    $('[data-pt-filtre-cap]', main).hidden = pest === 'act';
    if (filtre && pest !== 'act') {
      let vist = 0;
      $$('.pt-fila', cos).forEach(li => {
        const ok = li.dataset.ses ? coincideix(totes.find(s => s.id === li.dataset.ses)) : li.dataset.cerca.includes(filtre);
        li.hidden = !ok; vist += ok;
      });
      if (!vist) cos.insertAdjacentHTML('beforeend', `<p class="muted pt-buit">Res coincideix amb «${esc(filtreIn.value)}» ${nomDia(dia || avui)}. <button type="button" class="lk" data-pt-cerca-tot>Cerca-ho a tot el centre</button></p>`);
    }
    // A la llista de classes, la d'ara a la vista
    if (pest === 'classes' && !filtre) $('.pt-classe.ara', cos)?.scrollIntoView({ block: 'nearest' });
  };
  pintaMapa(); pintaLlista();

  const rang = $('[data-pt-t]', main);
  // Les classes comencen cada quart d'hora: el control avança de 15 en 15 minuts
  if (rang) rang.oninput = () => { t = Math.max(primera, +rang.value); segueixAra = false; pintaMapa(); };
  const bAra = $('[data-pt-ara]', main);
  if (bAra) bAra.onclick = () => { t = minAra(); rang.value = t; segueixAra = true; pintaMapa(); };
  // Si la pàgina queda oberta, el mapa d'«ara» es manté al dia
  const rellotge = setInterval(() => {
    if (!main.contains(rang) || !document.body.contains(rang)) return clearInterval(rellotge);
    const nou = minAra();
    if (segueixAra && nou !== t && nou >= primera && nou < darrera) { t = nou; rang.value = t; pintaMapa(); }
  }, 60e3);

  $$('[data-pest]', main).forEach(b => b.onclick = () => {
    pest = b.dataset.pest;
    $$('[data-pest]', main).forEach(x => x.setAttribute('aria-selected', x === b));
    pintaLlista();
  });
  filtreIn.oninput = () => { filtre = normalitza(filtreIn.value.trim()); pintaMapa(); pintaLlista(); };

  const obreSes = id => { const s = totes.find(x => x.id === id); if (s) obreSessio(s, s.tipus === 'nl' ? 'professor' : 'espai', M, dia); };
  const obreEv = li => obreEsdeveniment(cal.tots.find(x => String(x.id) === li.dataset.ev), cal, () => vistaPortadaAdmin(main, P));
  main.onclick = e => {
    if (e.target.closest('a')) return;
    const f = e.target.closest('[data-falta]');
    if (f) return finestraSubstitucio(M, f.dataset.falta);
    if (e.target.closest('[data-pt-cerca-tot]')) return obreCerca(filtreIn.value);
    const s = e.target.closest('[data-ses]');
    if (s) return obreSes(s.dataset.ses);
    const ev = e.target.closest('[data-ev]');
    if (ev) obreEv(ev);
  };
  main.onkeydown = e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const li = e.target.closest('li[data-ses], li[data-ev]');
    if (!li || e.target.closest('a, button, input')) return;
    e.preventDefault();
    if (li.dataset.ses) obreSes(li.dataset.ses); else obreEv(li);
  };
}

// Les xifres del curs (abans a la portada): matrícula, programes, grups i on som del curs
async function xifresDelCurs(centre, cal) {
  const [grups, esp, ens] = await Promise.all([dades('grups'), dades('especialitats'), dades('ensenyaments')]);
  const nProgrames = ens.families.reduce((s, f) => s + (f.programes || []).filter(p => !p.inactiu).length + Object.values(f.plans || {}).reduce((t, cs) => t + Object.keys(cs).length, 0), 0);
  let nLocals = 0;
  try { nLocals = (await baseAlumnes.tots()).filter(a => a.estat !== 'baixa').length; } catch { /* sense IndexedDB */ }
  const ocupacio = grups.grups.reduce((s, g) => s + g.alumnes, 0) / grups.grups.reduce((s, g) => s + g.places, 0);
  const max = Math.max(...centre.evolucioAlumnes.map(e => e.alumnes));
  const periodes = centre.periodesAvaluacio.filter(p => p.curs === centre.curs.nom);
  const xifra = (href, n, txt) => `<a class="pt-xifra" href="${href}" data-close><b>${n}</b><span>${txt}</span></a>`;
  const avui = new Date(); avui.setHours(0, 0, 0, 0);
  const dm = d => `${d.getDate()}/${d.getMonth() + 1}`;
  modal(`<div class="xc"><span class="eyebrow">Curs ${esc(centre.curs.nom)}</span><h2 style="margin:.2em 0 .7em">Xifres del curs</h2>
    <div class="pt-xifres">
      ${xifra('#/alumnat', centre.curs.alumnesActuals, `alumnes matriculats (Gwido)${nLocals ? ` · ${nLocals} a la base local` : ''}`)}
      ${xifra('#/ensenyaments', nProgrames, `programes i cursos · ${esp.especialitats.filter(e => !activitatDe(e.nom)).length} especialitats`)}
      ${xifra('#/grups', grups.grups.length + Object.entries(grupsApp()).filter(([id, a]) => a.nou && !grups.grups.some(g => g.id === id)).length, `grups · ${Math.round(ocupacio * 100)}% de places ocupades`)}
      ${xifra('#/calendari', cal.tots.filter(e => e.curs === centre.curs.nom).length, "activitats al calendari d'aquest curs")}
    </div>
    <section class="xc-sec"><h3>On som del curs</h3>
      <ul class="xc-tl">${periodes.map(p => {
        const ini = dataLocal(p.inici), fi = dataLocal(p.fi);
        const pct = Math.max(0, Math.min(1, (avui - ini) / (fi - ini)));
        const dies = Math.round((ini - avui) / 864e5);
        const [cls, estat] = avui > fi ? ['fet', 'Acabat'] : avui < ini ? ['ve', dies === 1 ? 'Demà' : `D'aquí ${dies} dies`] : ['ara', `En curs · ${Math.round(pct * 100)}%`];
        return `<li class="${cls}"><span class="xc-nom">${esc(p.nom)}</span><span class="xc-dates">${dm(ini)} – ${dm(fi)}</span><div class="bar"><i style="width:${pct * 100}%"></i></div><span class="xc-estat">${estat}</span></li>`;
      }).join('')}</ul></section>
    <section class="xc-sec"><h3>Evolució de la matrícula</h3>
      <div class="barres xc-barres" role="img" aria-label="Alumnes per curs, de ${centre.evolucioAlumnes[0].curs} a ${centre.evolucioAlumnes.at(-1).curs}">
        ${centre.evolucioAlumnes.map((e, i, a) => `<div class="barra${i === a.length - 1 ? ' actual' : ''}" title="${e.curs}: ${e.alumnes} alumnes">
          <strong>${e.alumnes}</strong><i style="height:calc((100% - 44px) * ${(e.alumnes / max).toFixed(3)})"></i><span>${e.curs.slice(2, 4)}-${e.curs.slice(7)}</span></div>`).join('')}
      </div></section></div>
    <div class="toolbar" style="margin:14px 0 0">
      <a class="btn btn-ghost btn-sm" href="https://conservatoridemanacor.gwido.cat/" target="_blank" rel="noopener">Gwido ↗</a>
      <a class="btn btn-ghost btn-sm" href="https://www3.caib.es/xestibback" target="_blank" rel="noopener">GestIB ↗</a>
      ${enllacosDrive(['arrel', 'centre', 'programacions', 'avaluacio'])}
    </div>
    <div class="actions"><button class="btn" data-close>Tanca</button></div>`);
}
