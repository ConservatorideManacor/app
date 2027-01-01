import { nomItinerari, nomGrup, colorPrograma, ORDRE_PROGRAMES, fitxa, normalitza, ACTIVITATS, RODA, activitatDe, nomPropi, nomEquip, grupsApp, llegeixCursos } from './util.js';
import { $, $$, esc, dades, dataLocal, isoDia, MESOS_CURTS, dataLlarga, hora, store, dataCurta, confirma, modal } from './util.js';
import { vistaCalendari, carregaEsdeveniments, properes, obreEsdeveniment } from './calendari.js';
import { vistaAlumnat, alumnes, ordinal } from './alumnat.js';
import { vistaDrive, enllacosDrive } from './drive.js';
import { vistaHoraris, carregaModel, actiu, potEditar } from './horaris.js';
import { vistaMeu, vistaAvui, vistaLlista, vistaLlistes, vistaAssistencia, oblidaAssistencia, vistaMeusAlumnes, iniciPersonal, nivellsCurs } from './assistencia.js';
import { oblidaModel } from './horaris.js';
import { edicioPendent, descartaEdicio, creaGrup } from './editagrup.js';
import { ambServidor, perfil, surt, directoriProfessorat } from './servidor.js';
import { vistaEntra, vistaSenseAcces, vistaUsuaris, vistaContrasenya, ROLS } from './usuaris.js';
import { vistaDirectori, vistaTutors } from './directori.js';
import { vistaPagaments } from './pagaments.js';
import { vistaPreinscripcio, avisContinuitat } from './preinscripcio.js';
import { vistaRevisio, comptaErrors, posaComptadorErrors, resumErrors, oblidaResumErrors } from './revisio.js';
import { iniciaCerca } from './cerca.js';
import { vistaPortadaAdmin } from './portada.js';
import { vistaConfiguracio, oblidaConfiguracio, canvisPendents, descartaCanvis } from './configuracio.js';
import { vistaAvaluacio, avisAvaluacio } from './avaluacio.js';
import { vistaNotes, avisNotes, oblidaInformes } from './informes.js';
import { vistaAbsencies, justificacionsPendents } from './absencies.js';
import { carrega as carregaAssistencia } from './assistencia.js';
import { formulariProfessor, fanEspecialitat, exprofessorsAmagats, noHiEs, substitutA, elSubstitueix, marcaProf, nomsSubstituts, cobreix } from './professorat.js';

const main = $('#main');

// ---------- Tema ----------
const tema = store.get('tema', null);
if (tema) document.documentElement.dataset.theme = tema;
$('[data-theme-toggle]').onclick = () => {
  const fosc = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = fosc ? 'light' : 'dark';
  store.set('tema', document.documentElement.dataset.theme);
};
// ---------- Menú mòbil ----------
const menuBtn = $('[data-menu]');
menuBtn.onclick = () => { const o = document.body.classList.toggle('menu-obert'); menuBtn.setAttribute('aria-expanded', o); };
$('[data-menu-mes]').onclick = () => menuBtn.onclick();

// ---------- Vistes ----------
async function vistaInici() {
  // Professorat i famílies: una pàgina amb el que han de fer o saber avui
  const P = ambServidor ? await perfil() : null;
  if (P?.rol === 'professor' || P?.rol === 'alumne') {
    const cal = await carregaEsdeveniments();
    await iniciPersonal(main, P, properes(cal, 6));
    // Les notes publicades (famílies) o el període d'avaluació obert (professorat), a dalt de tot
    const avis = await (P.rol === 'alumne' ? avisNotes() : avisAvaluacio()).catch(() => '');
    if (avis) $('.page-head', main)?.insertAdjacentHTML('afterend', avis);
    if (P.rol === 'alumne') avisContinuitat(main, P).catch(e => console.warn('Preinscripció:', e));
    main.onclick = e => { const li = e.target.closest('[data-ev]'); if (li) obreEsdeveniment(cal.tots.find(x => String(x.id) === li.dataset.ev), cal, vistaInici); };
    return;
  }
  // Equip directiu: «Avui al centre» (js/portada.js)
  return vistaPortadaAdmin(main, P);
}

// Petit diàleg per triar la família on va el programa nou
function triaFamilia(fs) {
  return new Promise(res => {
    const dlg = document.createElement('dialog');
    dlg.style.width = "min(460px, calc(100vw - 32px))";
    dlg.innerHTML = `<form method="dialog" style="padding:20px"><h2 style="margin-top:0">Afegeix programa</h2>
      <p class="muted">On va el programa nou? Després en posareu el nom, el preu i les assignatures.</p>
      <div class="stack" style="gap:8px">${fs.map(x => `<button class="btn btn-ghost" style="justify-content:flex-start" value="${x.i}">${esc(x.f.nom)} <small class="muted">· ${x.f.programes.length} programes</small></button>`).join('')}</div>
      <p style="margin:14px 0 0;text-align:right"><button class="btn btn-ghost" value="">Cancel·la</button></p></form>`;
    document.body.append(dlg);
    dlg.onclose = () => { const v = dlg.returnValue; dlg.remove(); res(v === '' || v == null ? null : +v); };
    dlg.showModal();
  });
}

async function vistaEnsenyaments() {
  const ens = await dades('ensenyaments');
  const admin = !ambServidor || document.body.classList.contains('rol-admin');
  const euros = n => n.toLocaleString('ca', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const itinNom = nomItinerari;
  // Un curs d'un itinerari: assignatures obligatòries, opcionals i què afegeix la segona especialitat
  const curs = (fam, n, itin) => {
    const pl = fam.plans[itin][n];
    const e1 = pl.apartats.filter(a => a.especialitat !== 2);
    const e2 = pl.apartats.filter(a => a.especialitat === 2);
    const preu2 = e2.find(a => a.preu)?.preu;
    return `<div class="curs"><h4>${ordinal(n)} curs ${pl.alumnes != null ? `<span class="tag">${pl.alumnes} al.</span>` : ''}</h4>
      <ul>${e1.map(a => `<li>${esc(a.nom)}${a.gwido?.length > 1 && !/individual|Llenguatge|Harmonia|Història|Piano compl|Fonaments|Acompany/.test(a.nom) ? ` <small class="muted">(${a.gwido.map(esc).join(' / ')})</small>` : ''}${a.minuts ? ` <small class="muted">· ${a.minuts}'</small>` : ''}</li>`).join('')}</ul>
      ${(() => { const m = e1.reduce((t, a) => t + (a.minuts || 0), 0); return m ? `<small class="muted">≈ ${(m / 60).toLocaleString('ca', { maximumFractionDigits: 1 })} h/setmana</small><br>` : ''; })()}
      ${e2.length ? `<p class="esp2"><strong>2a especialitat</strong>${preu2 ? ` · +${euros(preu2)}` : ''}<br>${e2.map(a => esc(a.nom) + (/cambra/i.test(a.nom) ? ' <span class="tag">doble cambra</span>' : '')).join(' · ')}</p>` : '<p class="esp2 muted">Sense segona especialitat</p>'}
      <small class="muted">${esc(pl.preu)}</small></div>`;
  };
  const blocReglat = f => {
    const itins = Object.keys(f.itineraris || {});
    return `<div class="chips" role="tablist" style="margin:6px 0 12px">${itins.map((i, k) => `<button class="chip" data-itin="${f.clau}|${esc(i)}" aria-pressed="${k === 0}">${esc(itinNom(i))}${Object.values(f.itineraris[i]).every(x => x != null) ? ` <small>${Object.values(f.itineraris[i]).reduce((x, y) => x + y, 0)}</small>` : ''}</button>`).join('')}</div>
      ${itins.map((i, k) => `<div class="cursos" data-itin-cos="${f.clau}|${esc(i)}" ${k ? 'hidden' : ''}>${Object.keys(f.itineraris[i]).map(n => curs(f, n, i)).join('')}</div>`).join('')}`;
  };
  const total = f => f.programes ? f.programes.reduce((s, p) => s + (p.alumnes || 0), 0) : f.alumnesTotal != null ? f.alumnesTotal
    : Object.values(f.itineraris || {}).reduce((s, o) => s + Object.values(o).reduce((a, b) => a + b, 0), 0);

  main.innerHTML = `
    <div class="page-head"><div><h1>Ensenyaments</h1>
      <p>Programes, itineraris, cursos i assignatures, amb alumnes i preu.</p></div>
      <div class="page-head-accions" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">${admin ? `<button type="button" class="btn btn-sm" data-afegeix-prog>+ Afegeix programa</button>` : ''}${enllacosDrive(['programacions'])}</div></div>
    <div class="grid g4" style="margin-bottom:16px">
      ${ens.families.filter(f => f.clau !== 'acces').map(f => `<a class="card kpi" href="#/ensenyaments" data-salta="${f.clau}" style="text-decoration:none;color:inherit"><b>${total(f)}</b><span>${esc(f.nom)}</span></a>`).join('')}
    </div>
    <div class="stack">
      ${ens.families.map(f => `
        <details class="card" id="f-${f.clau}">
          <summary><span>${esc(f.nom)} <span class="tag ${f.reglat ? 'accent' : ''}">${f.reglat ? 'reglat' : 'no reglat'}</span> <small class="muted">· ${esc(f.entitat)}</small></span></summary>
          <p>${esc(f.descripcio)}</p>
          ${f.plans ? `${blocReglat(f)}
            ${f.segonaEspecialitat ? `<p class="muted" style="margin-top:10px;font-size:.85rem">Cada assignatura té també les variants «SAC» i «PENDENT» al Gwido (assignatures pendents de cursos anteriors).</p>` : ''}` : ''}
          ${f.programes ? f.programes.map(p => `<details class="ens-prog">
            <summary><span class="ens-prog-nom">${esc(p.nom)}</span> ${p.edat ? `<small class="muted">· ${esc(p.edat)}</small>` : ''} ${p.alumnes != null ? `<span class="tag">${p.alumnes} alumnes</span>` : ''} ${p.inactiu ? '<span class="tag">aquest curs no s\'oferta</span>' : ''} ${p.preu ? `<span class="tag">${esc(p.preu)}</span>` : ''}</summary>
            ${p.nivells || p.estils ? `<p class="muted" style="margin:0 0 8px;font-size:.85rem">${p.nivells ? 'Nivells: ' + Object.values(p.nivells).map(esc).join(' · ') : ''}${p.nivells && p.estils ? ' — ' : ''}${p.estils ? 'Estils: ' + p.estils.map(esc).join(' · ') : ''}</p>` : ''}
            <div class="table-wrap"><table><tbody>${(p.apartats || []).map(a => `<tr><td>${activitatDe(a.nom) ? `${esc(activitatDe(a.nom))} <span class="tag">activitat puntual</span>` : esc(nomPropi(a.nom) || a.nom)}${a.obligatori ? ' <span class="tag accent">obligatòria</span>' : ''}</td><td class="num">${a.preu ? euros(a.preu) : ''}</td></tr>`).join('')}</tbody></table></div></details>`).join('') : ''}
          ${f.programes && admin ? `<p style="margin:12px 0 0"><a class="btn btn-sm btn-ghost" href="#/configuracio/ensenyaments/nou-f${ens.families.indexOf(f)}">+ Afegeix un programa a ${esc(f.nom)}</a></p>` : ''}
        </details>`).join('')}
      <div class="card"><h2>Com classifica el Gwido els programes</h2>
        <div class="grid g3">${ens.sistemesClassificacio.map(s => `<div><h3>${esc(s.nom)}</h3><ul style="margin:0;padding-left:18px;color:var(--ink-2)">${s.tipus.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`).join('')}</div>
        <p class="note" style="margin-top:12px"><strong>SAC</strong>: ${esc(ens.variants.SAC)}</p>
      </div>
    </div>`;
  main.onclick = async e => {
    if (e.target.closest('[data-afegeix-prog]')) {
      // A quina família (les que tenen programes: Sensibilització, Iniciació, Música a mida, Dansa…)
      const fs = ens.families.map((f, i) => ({ f, i })).filter(x => x.f.programes);
      const i = await triaFamilia(fs);
      if (i != null) location.hash = `#/configuracio/ensenyaments/nou-f${i}`;
      return;
    }
    const t = e.target.closest('[data-itin]');
    if (t) {
      const [fam] = t.dataset.itin.split('|');
      $$(`[data-itin^="${fam}|"]`, main).forEach(x => x.setAttribute('aria-pressed', x === t));
      $$(`[data-itin-cos^="${fam}|"]`, main).forEach(x => { x.hidden = x.dataset.itinCos !== t.dataset.itin; });
      return;
    }
    const a = e.target.closest('[data-salta]'); if (a) { e.preventDefault(); const d = $('#f-' + a.dataset.salta); d.open = true; d.scrollIntoView({ behavior: 'smooth' }); } };
}

// Cursos que cobreix un grup, deduïts del nom del Gwido («3r i 4rt», «2n a 4rt», «Llenguatge musical 3A», «5 anys»…)
function cursosGrup(nom, ens) {
  const n = nom.replace(/\(\d{4}\)/, '');
  // EP: «Harmonia 1» = 1r curs en què apareix Harmonia al pla d'estudis (3r), «Harmonia 2» = el següent…
  const ep = n.match(/^EP - (.+?)\s+(\d)\b/);
  if (ep && ens && !/cambra/i.test(ep[1])) {
    const plans = ens.families.find(f => f.clau === 'ep').plans;
    const pla = {};
    for (const cs of Object.values(plans)) for (const [c, v] of Object.entries(cs)) (pla[c] ||= new Set()) && v.apartats.forEach(a => pla[c].add(a.nom));
    const norm = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const primer = Object.keys(pla).sort().find(c => [...pla[c]].some(a => norm(a) === norm(ep[1])));
    if (primer) { const c = String(+primer + +ep[2] - 1); if (pla[c]) return [c]; }
  }
  let m = n.match(/(\d)\s*(?:r|n|t|rt|è)?\s+a\s+(\d)/i);
  if (m) return Array.from({ length: m[2] - m[1] + 1 }, (_, i) => String(+m[1] + i));
  m = n.match(/(\d)\s*(?:r|n|t|rt|è)\s+i\s+(\d)/i);
  if (m) return [m[1], m[2]];
  m = n.match(/(\d)\s*anys/);
  if (m) return [m[1]];
  if (/^EP -/.test(n)) return []; // a EP el número és el nivell de l'assignatura o el grup, no el curs
  m = n.match(/\b(\d)\s*(?:r|n|t|rt|è)?\s*[A-B]?\b(?!.*\d)/);
  return m ? [m[1]] : [];
}

// filtre: el que hi havia triat abans d'obrir «Afegir grup», per tornar-hi si es cancel·la
async function vistaGrups(_, filtre = {}) {
  const [{ grups: tots, font }, ens, M] = await Promise.all([dades('grups'), dades('ensenyaments'), carregaModel().catch(() => null), dades('opcions').catch(() => null)]);
  // Damunt la llista del Gwido, el que s'ha editat a la pàgina de cada grup
  const app = grupsApp(), famDe = p => tots.find(g => !app[g.id]?.programa && nomGrup(g).programa === p)?.familia || p;
  const nous = Object.entries(app).filter(([id, a]) => (a.nou || a.alumnes) && !tots.some(g => g.id === id)).map(([id, a]) => ({ id, nom: a.nom, familia: famDe(nomGrup({ id, nom: a.nom }).programa), alumnes: 0, places: M?.grups[id]?.places || 0, agrupacio: false }));
  const grups = [...tots, ...nous].map(g => { const a = app[g.id] || {};
    return { ...g, places: a.places ?? g.places, alumnes: a.alumnes ?? g.alumnes, agrupacio: a.agrupacio ?? g.agrupacio, familia: a.programa ? famDe(a.programa) : g.familia, cursos: a.nivell ? llegeixCursos(a.nivell) : cursosGrup(g.nom, ens) }; });
  // Amb els horaris: professor, dia i hora i aula de cada grup (i les dades al dia, si s'han canviat a l'app)
  const DC = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
  const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const detall = g => {
    const x = M?.grups[g.id];
    if (!x) return { prof: '', quan: '' };
    const t = M.profs[x.titularId];
    return { prof: t ? fitxa('professor', t.id, t.complet || t.nom) : esc(x.titular || ''), quan: x.sessions.map(s => `${DC[s.dia]} ${hm(s.ini)}${M.espais[s.espaiId] ? ' · ' + fitxa('espai', s.espaiId, M.espais[s.espaiId].nom) : ''}`).join('<br>') };
  };
  // El Gwido posa la Roda dins Iniciació; aquí va a part, com les activitats puntuals
  const familia = g => { const p = nomGrup(g).programa; return p === ACTIVITATS || p === RODA ? p : g.familia; };
  const fams = [...new Set(grups.map(familia))].sort((a, b) => (a === ACTIVITATS) - (b === ACTIVITATS)); // al final
  let { fam = '', curs = '', nomesAgr = false } = filtre;
  if (fam && !fams.includes(fam)) fam = curs = '';
  main.innerHTML = `
    <div class="page-head"><div><h1>Grups</h1>
      <p>Professor, horari, aula i places de cada grup.</p></div>
      <div class="hg-accions">${enllacosDrive(['agrupacions'])}${M && potEditar() ? '<button type="button" class="btn btn-sm" data-nou-grup>+ Afegir grup</button>' : ''}</div></div>
    <div class="toolbar">
      <div class="chips">${['', ...fams].map(f => `<button class="chip" data-fam="${f}" aria-pressed="${f === fam}">${f || 'Tots'}</button>`).join('')}</div>
      <label class="chip"><input type="checkbox" data-agr ${nomesAgr ? 'checked' : ''}> Només agrupacions</label>
    </div>
    <div class="chips" data-cursos style="margin-bottom:12px"></div>
    <div data-t></div><p class="muted" style="font-size:.8rem;margin-top:10px">${esc(font)}</p>`;
  const etiqueta = c => (fam === 'Sensibilització' ? `${c} anys` : ordinal(c));
  const pintaCursos = () => {
    const cs = [...new Set(grups.filter(g => familia(g) === fam).flatMap(g => g.cursos))].sort();
    $('[data-cursos]', main).innerHTML = fam && cs.length ? ['', ...cs].map(c => `<button class="chip" data-curs="${c}" aria-pressed="${c === curs}">${c ? etiqueta(c) : 'Tots els cursos'}</button>`).join('') : '';
  };
  // Grups agrupats pel programa que diu el seu nom (EE, EP, INI, DA - INI…), en l'ordre dels ensenyaments
  const perPrograma = v => {
    const per = {};
    for (const g of v) (per[nomGrup(g).programa] ||= []).push(g);
    return Object.entries(per).sort(([a], [b]) => (ORDRE_PROGRAMES.indexOf(a) + 1 || 99) - (ORDRE_PROGRAMES.indexOf(b) + 1 || 99))
      .map(([p, l]) => [p, l.sort((x, y) => nomGrup(x).nom.localeCompare(nomGrup(y).nom, 'ca', { numeric: true }))]);
  };
  // Un quadre per programa, amb el mateix color que té a l'horari; dins, cada grup amb qui el fa, quan i on
  const fila = g => {
    const { nom } = nomGrup(g), p = g.places ? g.alumnes / g.places : 0, d = detall(g);
    // El curs només es diu quan no es veu al nom («Harmonia 1» és de 3r)
    const cursos = [g.cursos[0], g.cursos.at(-1)].every(c => !c || nom.includes(c)) ? '' : g.cursos.map(c => g.familia === 'Sensibilització' ? c + ' anys' : ordinal(c)).join(', ');
    const lliures = g.places - g.alumnes;
    return `<li><div class="quadre-fila"><h3 title="${esc(g.nom)}"><a class="lk" href="#/horaris/grup/${encodeURIComponent(g.id)}">${esc(nom)}</a>${g.agrupacio && nomGrup(g).programa !== 'Agrupacions' ? ' <small>agrupació</small>' : ''}</h3>
        ${!g.places ? `<small class="gr-places">${g.alumnes} ${g.alumnes === 1 ? 'alumne' : 'alumnes'}</small>` : `<small class="gr-places" title="${Math.round(p * 100)}% ocupat · ${lliures > 0 ? `${lliures} ${lliures === 1 ? 'plaça lliure' : 'places lliures'}` : 'ple'}">${g.alumnes} de ${g.places}<span class="bar ${p >= 1 ? 'full' : p >= .85 ? 'quasi' : p < .5 ? 'baixa' : 'be'}"><i style="width:${Math.min(100, p * 100)}%"></i></span></small>`}</div>
      ${d.prof || cursos ? `<p>${[d.prof, cursos].filter(Boolean).join(' · ')}</p>` : ''}${d.quan ? `<p>${d.quan}</p>` : ''}</li>`;
  };
  const quadre = ([prog, l]) => `<section class="card quadre"${prog === ACTIVITATS ? '' : ` style="--pc:${colorPrograma(prog)}"`}>
      <div class="quadre-cap${prog === ACTIVITATS ? '' : ' de-programa'}"><h2>${esc(prog)}</h2><small>${l.length} grup${l.length === 1 ? '' : 's'}</small></div><ul>${l.map(fila).join('')}</ul></section>`;
  const pinta = () => {
    const v = grups.filter(g => (!fam || familia(g) === fam) && (!curs || g.cursos.includes(curs)) && (!nomesAgr || g.agrupacio));
    const al = v.reduce((s, g) => s + g.alumnes, 0), pl = v.reduce((s, g) => s + g.places, 0);
    $('[data-t]', main).innerHTML = `<p class="muted">${v.length} grup${v.length === 1 ? '' : 's'} · ${al} places ocupades de ${pl}</p>
      ${v.length ? `<div class="quadres-grups">${perPrograma(v).map(quadre).join('')}</div>` : '<p class="muted">Cap grup amb aquest filtre.</p>'}`;
    caixes = $$('.quadre', main);
    reparteix();
  };
  // Els quadres són molt desiguals (d'1 a 26 grups): es reparteixen per alçada, del més alt al més baix, i dins cada
  // columna queden en l'ordre dels programes. Amb menys quadres que columnes, cada un ocupa tota l'amplada.
  const tres = matchMedia('(min-width: 1001px)'), dues = matchMedia('(min-width: 641px)');
  let caixes = [];
  const reparteix = () => {
    const caixa = $('.quadres-grups', main);
    if (!caixa) return;
    const n = tres.matches ? 3 : dues.matches ? 2 : 1;
    caixa.style.setProperty('--n', n);
    caixa.replaceChildren(...caixes);
    caixa.classList.toggle('amples', caixes.length < n);
    if (n === 1 || caixes.length < n) return;
    const cols = Array.from({ length: n }, () => ({ alt: 0, q: [] }));
    for (const x of caixes.map((q, i) => ({ q, i, alt: q.offsetHeight + 20 })).sort((a, b) => b.alt - a.alt)) {
      const c = cols.reduce((m, y) => y.alt < m.alt ? y : m);
      c.alt += x.alt; c.q.push(x);
    }
    cols.forEach(c => c.q.sort((a, b) => a.i - b.i));
    cols.sort((a, b) => a.q[0].i - b.q[0].i);
    caixa.replaceChildren(...cols.map(c => { const d = document.createElement('div'); d.append(...c.q.map(x => x.q)); return d; }));
  };
  tres.onchange = dues.onchange = reparteix;
  main.onclick = e => {
    const b = e.target.closest('[data-fam]');
    if (b) { fam = b.dataset.fam; curs = ''; $$('[data-fam]', main).forEach(x => x.setAttribute('aria-pressed', x === b)); pintaCursos(); pinta(); }
    const c = e.target.closest('[data-curs]');
    if (c) { curs = c.dataset.curs; $$('[data-curs]', main).forEach(x => x.setAttribute('aria-pressed', x === c)); pinta(); }
  };
  $('[data-agr]', main).onchange = e => { nomesAgr = e.target.checked; pinta(); };
  // El que hi ha triat al filtre ve ja posat (el programa, només si la família no en té més d'un)
  const nou = $('[data-nou-grup]', main);
  if (nou) nou.onclick = () => {
    const progs = fam ? [...new Set(grups.filter(g => familia(g) === fam).map(g => nomGrup(g).programa))] : [];
    creaGrup(main, M, { programa: progs.length === 1 ? progs[0] : '', nivell: curs, agrupacio: nomesAgr }, async () => { await vistaGrups(main, { fam, curs, nomesAgr }); $('[data-nou-grup]', main)?.focus(); });
  };
  pintaCursos();
  pinta();
}

/* Professorat: tres pestanyes, amb les llistes en columnes. A la llista, de cada professor només el nom i què ensenya;
 * el correu, el telèfon, l'horari, els equips i les substitucions són a la seva fitxa. */
const PEST_PROF = { '': 'Professors', especialitats: 'Especialitats', equips: 'Equips' };
/* Especialitats i Equips: un quadre blanc per secció, amb el títol dins una franja de color.
 * El to (0-360) és fix per a cada secció: no canvia si se n'amaga una. */
const TO_SECCIO = { corda: 60, fusta: 130, metall: 90, percussio: 312, polifonic: 262, veu: 335, moderna: 212, teorica: 288, conjunt: 238, dansa: 355 };
const TO_EQUIP = { docent: 290, 'de coordinació': 60, "d'avaluació": 235 };
const quadres = ll => `<div class="quadres${ll.length < 4 ? ' pocs' : ''}">${ll.map(q => `<section class="card quadre"${q.to == null ? '' : ` style="--to:${q.to}"`}>
    <header class="quadre-cap"><h2>${esc(q.titol)}</h2>${q.num ? `<small>${q.num}</small>` : ''}</header>
    ${q.files ? `<ul>${q.files.map(f => `<li><div class="quadre-fila"><h3>${f.nom}</h3><small>${f.num}</small></div>${f.text ? `<p>${f.text}</p>` : ''}</li>`).join('')}</ul>` : `<p>${q.sol || ''}</p>`}</section>`).join('')}</div>`;
const nomEsp = s => s.toLowerCase().replace(/^flauta$/, 'flauta travessera');
// El calendari públic diu quin instrument fa cadascú, amb el nom curt («Aina Serra» és «Aina Serra Vidal»)
const mateixaPersona = (curt, llarg) => { const c = normalitza(llarg).split(' '); return normalitza(curt).split(' ').every(x => c.includes(x)); };

// El nom porta a la fitxa. Si qui mira no en pot veure l'horari (un company, per al professorat), obre el correu del centre
const enllacProf = (x, admin, text = x.nom) => admin || x.horari ? fitxa('professor', x.id, text) : `<button type="button" class="lk" data-prof-info="${esc(x.id)}">${esc(text)}</button>`;

async function professorsDelCentre() {
  const P = ambServidor ? await perfil().catch(() => null) : null;
  const admin = !ambServidor || P?.rol === 'admin';
  const [dir, M, amagats] = await Promise.all([
    P?.rol ? directoriProfessorat().catch(() => []) : [],
    admin || P?.rol === 'professor' ? carregaModel().catch(() => null) : null,
    admin ? null : exprofessorsAmagats(),
  ]);
  const nat = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
  const per = {};
  if (M) {
    const amb = new Set(M.sessions.map(s => s.profId));
    for (const p of Object.values(M.profs)) if (amb.has(p.id) || p.correu || p.app || p.fora) per[p.id] = { id: p.id, nom: p.complet || p.nom, correu: p.correu || '', horari: amb.has(p.id) || p.fora, p };
  }
  for (const p of dir) per[p.id] = { ...(per[p.id] || { id: p.id, nom: nat(p.nom) }), correu: p.correu };
  const tots = Object.values(per).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  const ex = x => noHiEs(M?.profs[x.id]) || (!admin && amagats.has(x.id));
  return { M, admin, llista: tots.filter(x => !ex(x)), exs: tots.filter(ex).sort((a, b) => !!a.p?.ex - !!b.p?.ex) };
}

/* Què ensenya: les especialitats de la seva fitxa i totes les assignatures de les classes que l'horari posa al seu
 * nom (o al d'un equip docent on és), sense repetir-ne cap i amb l'instrument primer. Una assignatura és una sola
 * encara que el Gwido en faci una per programa o per grup («Banda jove» i «Banda elemental» són «Banda»); els grups
 * d'iniciació afegeixen «Iniciació a la música» o «a la dansa». La Roda d'instruments és una
 * assignatura a part. Ni les reunions i tutories ni les activitats puntuals no hi compten: surten a la fitxa del professor.
 * L'instrument del calendari públic només s'hi afegeix si no se'n veu tot l'horari (tot: el veu l'equip directiu). */
const nomAssig = (a, esp) => {
  const n = String(a || '').replace(/ jove$/i, '').trim(), net = normalitza(nomEsp(n));
  return esp.especialitats.find(e => normalitza(e.nom) === net)?.nom || n.charAt(0).toUpperCase() + n.slice(1);
};
function queEnsenya(x, M, esp, detectats, tot) {
  const noms = detectats.filter(d => mateixaPersona(d.nom, x.nom)).flatMap(d => d.especialitats.flatMap(e => e.split('/'))).map(e => nomAssig(e, esp));
  const equips = new Set(Object.values(M?.equips || {}).filter(e => String(e.membres || '').split(',').some(m => m.trim() && mateixaPersona(m, x.nom))).map(e => e.id));
  const n = {}, suma = a => { if (a) n[a] = (n[a] || 0) + 1; };
  const seves = [...(x.p?.especialitats || []), ...(M && x.p && !x.p.fora ? cobreix(M, x.id).flatMap(t => t.especialitats || []) : [])]; // i les del titular que substitueix
  for (const s of (x.p?.fora ? M.base : M?.sessions) || []) if (s.tipus === 'l' && s.cat !== 'act' && (s.profId === x.id || equips.has(s.equipId))) {
    suma(nomAssig(s.grup.assig, esp));
    if (s.grup.permanent && /^Iniciació/.test(s.grup.programa)) suma(/dansa/i.test(s.grup.programa + s.grup.assig) ? 'Iniciació a la dansa' : 'Iniciació a la música');
  }
  const instrument = a => { const d = esp.especialitats.find(e => e.nom === a)?.departament; return !!d && !['teorica', 'conjunt'].includes(d); };
  const fa = Object.keys(n).sort((a, b) => noms.includes(b) - noms.includes(a) || instrument(b) - instrument(a) || n[b] - n[a] || a.localeCompare(b, 'ca'));
  const totes = [...new Set([...seves.filter(e => !activitatDe(e)).map(e => nomAssig(e, esp)), ...(tot && fa.length ? [] : noms), ...fa])];
  return totes.filter(a => a !== 'Dansa' || !totes.some(b => /^Dansa ./.test(b))); // «Dansa» ja ho diu «Dansa moderna»
}

// Especialitats del centre que el Gwido anomena d'una altra manera a l'horari
const ESP_ASSIG = [[/composició/i, 'Composició'], [/^(cant coral|coral)/i, 'Conjunt vocal'], [/^(col·lectiva|conjunt$|percussió ensemble)/i, 'Conjunt instrumental'],
  [/^orquestra/i, 'Orquestra'], [/dansa/i, 'Dansa'], [/^sensibilització$/i, 'Música i moviment']];
const espDeAssig = a => ESP_ASSIG.filter(([r]) => r.test(a)).map(([, e]) => e);
async function vistaProfessorat() {
  const [, , p2] = location.hash.split('/'), pest = PEST_PROF[p2] ? p2 : '';
  const [esp, cal, centre, { M, admin, llista, exs }, { grups: gr }] = await Promise.all([dades('especialitats'), dades('esdeveniments'), dades('centre'), professorsDelCentre(), dades('grups')]);
  // A les famílies i al professorat, amb qui fa ara les classes (js/professorat.js, partsAmbSubstituts)
  const detectats = (!admin && (M || await carregaModel().catch(() => null))?.d.detectats) || cal.professoratDetectat.professors;
  const alumnes = n => n ? `${n} ${n === 1 ? 'alumne' : 'alumnes'}` : 'sense alumnes';

  // Els exprofessors i els titulars de baixa no surten fins que se'n cerca un (i només a l'equip directiu): al final i en gris
  const professors = () => `
    ${admin && M?.exprofessorsError ? `<p class="note warn">Els professors i les famílies encara poden veure exprofessors a la llista: no s'ha pogut desar quins s'han d'amagar (${esc(M.exprofessorsError)}).</p>` : ''}
    ${admin && M?.professoratError ? `<p class="note warn">No s'han pogut llegir els professors afegits a l'app ni les substitucions: ${esc(M.professoratError)}</p>` : ''}
    <section class="card pq-llista pq-profs" data-llista-profs><ul>${[...llista, ...(admin ? exs : [])].map((x, i) => {
      const que = queEnsenya(x, M, esp, detectats, admin).map(a => a.replace(/ /g, '\u00a0')).join('\u00a0· '), t = x.p?.substitueix && M.profs[x.p.substitueix], nomT = t ? t.complet || t.nom : '';
      const ex = i >= llista.length, subs = ex && !x.p?.ex ? nomsSubstituts(M, x.id) : '';
      // Davant de les assignatures: no ocupa cap línia més, per llarg que sigui el nom
      const etiqueta = t ? `<b class="pq-subs" title="Substitueix a ${esc(nomT)}">${substitutA(x.p)}</b> ` : '';
      return `<li ${ex ? 'class="pq-ex" data-ex hidden ' : ''}data-fila="${esc(normalitza([x.nom, x.correu, que, subs, t || x.p?.substitut ? 'substitut substituta ' + nomT : ''].join(' ').replace(/\u00a0/g, ' ')))}">
        <span class="pq-nom">${enllacProf(x, admin)}${ex ? `<small class="pq-marca">${marcaProf(x.p)}</small>` : ''}</span>
        ${subs || que || t ? `<small>${subs ? elSubstitueix(M, x.p).replace(/^e/, 'E').replace(/^l/, 'L') + ' ' + esc(subs) : etiqueta + esc(que)}</small>` : ''}</li>`; }).join('')}</ul>
      <p class="pq-buit" data-buit role="status" ${llista.length ? 'hidden' : ''}>Encara no hi ha cap professor.</p></section>`;

  /* Cada especialitat amb qui la fa: els detectats al calendari públic, els que la tenen a la seva fitxa i els que en fan
   * classe a l'horari; si el titular és de baixa, qui el substitueix. Les que no té ningú no surten (hi tornen totes soles
   * quan algú la té). Qui no veu tot l'horari no pot saber si una amb alumnes no té ningú: aquestes es deixen. */
  const esEx = nom => exs.some(x => mateixaPersona(nom, x.nom)) && !llista.some(x => mateixaPersona(nom, x.nom));
  // La Roda no és cap especialitat del Gwido, però aquí hi surt amb qui la fa
  const deRoda = gr.filter(g => nomGrup(g).programa === RODA).reduce((s, g) => s + g.alumnes, 0);
  const totesEsp = esp.especialitats.some(e => e.nom === RODA) ? esp.especialitats : [...esp.especialitats, { nom: RODA, alumnes: deRoda, departament: 'teorica' }];
  const especialitats = () => {
    const per = {}, ensenya = llista.map(x => [x, new Set(queEnsenya(x, M, esp, [], admin).flatMap(a => [a, ...espDeAssig(a)]))]);
    const enllac = nom => { const x = llista.filter(y => mateixaPersona(nom, y.nom)); return x.length === 1 ? enllacProf(x[0], admin, nom) : esc(nom); };
    for (const e of totesEsp) if (!activitatDe(e.nom)) {
      const nom = e.nom.toLowerCase(), laFa = p => p.especialitats.some(x => nomEsp(x).includes(nom) || nom.includes(nomEsp(x).split('/')[0]));
      const qui = detectats.filter(p => !esEx(p.nom) && laFa(p)), hiEs = x => qui.some(q => mateixaPersona(q.nom, x.nom) || (x.p && mateixaPersona(q.nom, `${x.p.complet} ${x.p.nom}`)));
      const deBaixa = exs.filter(x => x.p?.fora && detectats.some(p => mateixaPersona(p.nom, x.nom) && laFa(p))).map(x => M.quiFa(x.id));
      const altres = ensenya.filter(([x, a]) => (a.has(e.nom) || deBaixa.includes(x.id)) && !hiEs(x)).map(([x]) => x);
      const noms = [...qui.map(p => enllac(p.nom)), ...altres.map(x => x.p ? fitxa('professor', x.id, x.p.nom) : enllac(x.nom))];
      if (noms.length || (!admin && e.alumnes)) (per[e.departament] ||= []).push({ ...e, noms });
    }
    return quadres(Object.entries(per).map(([dep, l]) => {
      const titol = esp.departaments[dep] || 'Altres', noms = e => e.noms.map((n, i) => `<span>${n}${i < e.noms.length - 1 ? '\u00a0·' : ''}</span>`).join(' ');
      // Si només té una especialitat i es diu igual («Cant»), no es repeteix el nom
      if (l.length === 1 && normalitza(l[0].nom) === normalitza(titol)) return { titol, to: TO_SECCIO[dep], num: alumnes(l[0].alumnes), sol: noms(l[0]) };
      return { titol, to: TO_SECCIO[dep], files: l.sort((a, b) => b.alumnes - a.alumnes).map(e => ({ nom: esc(e.nom), num: alumnes(e.alumnes), text: noms(e) })) };
    }));
  };

  const equips = () => {
    const per = {}, nom = e => esc(nomEquip(e.nom)).replace(/\d{4}-\d{4}/, '<span>$&</span>');
    for (const e of centre.equips) (per[e.tipus || ''] ||= []).push(e);
    return quadres(Object.entries(per).map(([tipus, l]) => ({
      titol: ('Equips ' + tipus.replace(/^docent$/, 'docents')).trim(), to: TO_EQUIP[tipus],
      files: l.map(e => ({
        nom: admin ? `<a class="lk" href="#/configuracio/centre/equip-${encodeURIComponent(e.nom)}" title="Edita l'equip">${nom(e)}</a>` : nom(e),
        num: e.membres ? `${e.membres} ${e.membres === 1 ? 'membre' : 'membres'}` : 'sense membres',
      })),
    })));
  };

  main.innerHTML = `<div class="pq">
    <div class="page-head"><h1>Professorat</h1>${admin && !pest ? '<button type="button" class="btn btn-sm" data-nou-prof>+ Afegir professor</button>' : ''}</div>
    <div class="pq-barra"><nav class="pestanyes-seccio" aria-label="Professorat">${Object.entries(PEST_PROF).map(([k, n]) => `<a href="#/professorat${k ? '/' + k : ''}" ${k === pest ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav>
      ${pest ? '' : `<input type="search" class="pq-cerca" data-cerca-prof placeholder="Cerca un professor" aria-label="Cerca un professor pel nom, l'especialitat o el correu">`}</div>
    ${{ '': professors, especialitats, equips }[pest]()}</div>`;
  const nou = $('[data-nou-prof]', main);
  if (nou) nou.onclick = () => formulariProfessor('', () => vistaProfessorat());
  const cerca = $('[data-cerca-prof]', main);
  if (cerca) cerca.oninput = () => {
    const q = normalitza(cerca.value).trim(), files = $$('[data-fila]', main), buit = $('[data-buit]', main);
    for (const f of files) f.hidden = q ? !f.dataset.fila.includes(q) : f.hasAttribute('data-ex');
    const queden = files.filter(f => !f.hidden).length;
    buit.hidden = queden > 0;
    // Pocs resultats: una sola columna, no escampats per tota l'amplada
    $('[data-llista-profs]', main).classList.toggle('pq-pocs', queden <= 8);
    buit.textContent = q ? `Cap professor amb «${cerca.value.trim()}».` : 'Encara no hi ha cap professor.';
  };
}

async function vistaCentre() {
  const [c, av] = await Promise.all([dades('centre'), dades('avaluacio')]);
  main.innerHTML = `
    <div class="page-head"><div><h1>Seus i espais</h1>
      <p>Entitats, seus, espais i avaluació. L'ocupació de les aules és a <a href="#/horaris">Horaris i aules</a>.</p></div>
      ${enllacosDrive(['centre'])}</div>
    <div class="grid g2" style="margin-bottom:16px">${c.entitats.map(e => `<div class="card"><h2>${esc(e.nom)}</h2><p style="margin:0;color:var(--ink-2)">${esc(e.abast)}</p></div>`).join('')}</div>
    <div class="grid g2 mosaic m2" style="align-items:start">
      ${c.edificis.map(ed => `<section class="card"><h2>${esc(ed.nom)} <small class="muted">· ${ed.espais.length} espais</small></h2>
        <div class="chips">${ed.espais.map(s => `<span class="tag ${s.tipus !== 'Aula' ? 'accent' : ''}" title="${esc(s.tipus)}${s.capacitat ? ' · capacitat ' + s.capacitat : ''}${s.superficie ? ' · ' + s.superficie + ' m²' : ''}">${esc(s.nom.replace('Capdepera ', ''))}${s.capacitat ? ` · ${s.capacitat}p` : ''}</span>`).join('')}</div></section>`).join('')}
      <section class="card"><h2>Avaluació</h2>
        <ul class="files">${av.escales.filter(e => av.models.some(m => m.escala === e.id || m.apartats.some(a => a.escala === e.id))).map(e => `<li><span class="fila-t"><strong>${esc(e.nom)}</strong><small>${e.graons.slice(0, 8).map(g => esc(g.a || String(g.v))).join(' · ')}${e.graons.length > 8 ? '…' : ''}</small></span></li>`).join('')}</ul>
        <p class="muted" style="font-size:.85rem;margin-top:8px">${av.models.length} models d'avaluació. Es veuen a <a href="#/avaluacio">Avaluació</a>.</p></section>
      <section class="card"><h2>Categories d'alumnat</h2><div class="chips">${c.categoriesAlumnat.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
        <p class="muted" style="font-size:.85rem;margin-top:8px">Serveixen per a descomptes (família nombrosa, monoparental, empadronament), seguiment (pendents, alerta escolar) i grups especials (PEI, 6è EP).</p></section>
    </div>`;
}

// ---------- Rutes ----------
const RUTES = { '': vistaInici, calendari: vistaCalendari, alumnat: vistaAlumnat, ensenyaments: vistaEnsenyaments, grups: vistaGrups, professorat: vistaProfessorat, centre: vistaCentre, drive: vistaDrive, horaris: vistaHoraris, meu: vistaMeu, avui: vistaAvui, alumnes: vistaMeusAlumnes, tutors: vistaTutors, llista: vistaLlista, llistes: vistaLlistes, assistencia: vistaAssistencia, usuaris: vistaUsuaris, directori: vistaDirectori, revisio: vistaRevisio, configuracio: vistaConfiguracio };
const TITOLS = { '': 'Inici', calendari: 'Calendari', alumnat: 'Alumnat', ensenyaments: 'Ensenyaments', grups: 'Grups', professorat: 'Professorat', centre: 'Seus i espais', drive: 'Documents', horaris: 'Horaris i aules', meu: 'El meu horari', avui: 'Avui', alumnes: 'Els meus alumnes', tutors: 'Tutors', llista: 'Passa llista', llistes: 'Assistència', assistencia: 'Informes d\'assistència', usuaris: 'Accessos', directori: 'Telèfons i dades', revisio: 'Errors de dades', configuracio: 'Configuració', entra: 'Entra', contrasenya: 'Contrasenya' };
// Amb servidor l'aplicació és tancada: sense entrar només es veu l'entrada. Qui pot veure cada pàgina:
// tutor-alumne, només informació; professorat, a més, passar llista i el que necessita per a la feina; equip directiu, tot.
const TOTS = ['admin', 'professor', 'alumne'], DOCENTS = ['admin', 'professor'], ADMIN = ['admin'];
const PRIVADES = {
  '': TOTS, calendari: TOTS, meu: TOTS, ensenyaments: TOTS, professorat: TOTS, directori: TOTS, // directori: per a no admins, porta a Professorat
  alumnes: DOCENTS, tutors: ADMIN, avui: DOCENTS, llista: DOCENTS, llistes: DOCENTS, grups: DOCENTS, centre: DOCENTS, drive: DOCENTS,
  // El professorat hi obre la fitxa dels seus alumnes i grups (el servidor només li dona les seves dades),
  // però «Horaris i aules» de tot el centre només surt al menú de l'equip directiu
  horaris: DOCENTS, assistencia: ADMIN, alumnat: ADMIN, usuaris: ADMIN, revisio: ADMIN, configuracio: ADMIN,
};
// Absències: portal de les famílies (avisar i justificar) i justificacions per revisar (professorat)
RUTES.absencies = vistaAbsencies; TITOLS.absencies = 'Absències'; PRIVADES.absencies = TOTS;
// Pagaments: quotes, dades bancàries i remeses SEPA (només l'equip directiu)
RUTES.pagaments = vistaPagaments; TITOLS.pagaments = 'Pagaments'; PRIVADES.pagaments = ADMIN;
// Preinscripció: qui continua el curs que ve (la pregunta surt a l'Inici de les famílies)
RUTES.preinscripcio = vistaPreinscripcio; TITOLS.preinscripcio = 'Preinscripció'; PRIVADES.preinscripcio = ADMIN;
// Avaluació: el professorat i l'equip directiu avaluen; l'alumnat i les famílies només veuen els informes publicats (#/notes)
RUTES.avaluacio = vistaAvaluacio; TITOLS.avaluacio = 'Avaluació'; PRIVADES.avaluacio = DOCENTS;
RUTES.notes = vistaNotes; TITOLS.notes = 'Avaluació'; PRIVADES.notes = ['alumne'];
const MENU = { ...PRIVADES, horaris: ADMIN, directori: ADMIN };

// Títols de secció del menú sense cap enllaç visible
function amagaSeccionsBuides() {
  for (const t of $$('.sidebar .nav-sec')) {
    let n = t.nextElementSibling, alguna = false;
    while (n && !n.classList.contains('nav-sec')) { if (n.matches('a') && !n.hidden) alguna = true; n = n.nextElementSibling; }
    t.hidden = !alguna;
  }
}

// ---------- Sessió ----------
// Comptador del menú «Errors de dades»: es calcula un cop i s'actualitza en obrir la pàgina
async function pintaComptadorErrors() {
  posaComptadorErrors(await comptaErrors().catch(e => { console.error(e); return 0; }));
}

addEventListener('professorat-canviat', () => { oblidaResumErrors(); if (ambServidor) pintaComptadorErrors(); });

// Comptador del menú «Absències»: justificacions de les famílies per revisar (professorat i equip directiu)
async function pintaComptadorJustificacions(P) {
  const n = P && P.rol !== 'alumne' ? await carregaAssistencia().then(A => justificacionsPendents(A).length).catch(() => 0) : 0;
  $$('[data-justif]').forEach(b => { b.textContent = n; b.hidden = !n; });
}

// Menú de l'equip directiu: a la vista, només el de cada dia; la resta, plegada dins «Administració».
// Passar llista, els avisos de les famílies i els informes són pestanyes d'«Assistència» (js/assistencia.js).
const SIDEBAR = $('.sidebar'), ORDRE_MENU = [...SIDEBAR.children];
const MENU_DIARI = ['inici', 'calendari', 'horaris', 'alumnat', 'professorat', 'grups', 'llistes', 'avaluacio', 'revisio'];
const MENU_ADMINISTRACIO = ['preinscripcio', 'tutors', 'directori', 'pagaments', 'ensenyaments', 'centre', 'drive', 'usuaris', 'meu', 'configuracio'];
const enllacMenu = k => ORDRE_MENU.find(a => a.dataset?.nav === k);
const plegable = document.createElement('div');
plegable.className = 'nav-admin';
plegable.innerHTML = `<button type="button" class="nav-plega" aria-expanded="false" aria-controls="nav-administracio">
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4"/></svg><span>Administració</span>
  <svg class="nav-fletxa" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
  <div class="nav-dins" id="nav-administracio" hidden></div><div class="nav-fora" aria-hidden="true"></div>`;
const obreAdministracio = si => { $('.nav-plega', plegable).setAttribute('aria-expanded', si); $('.nav-dins', plegable).hidden = !si; };
$('.nav-plega', plegable).onclick = () => { const si = $('.nav-dins', plegable).hidden; obreAdministracio(si); store.set('menu.admin', si); };
let menuAdmin = false, menuRol = null;
function ordenaMenu(rol) {
  if (menuRol === rol) return;
  menuRol = rol;
  const admin = rol === 'admin', docent = admin || rol === 'professor';
  menuAdmin = admin;
  document.body.classList.toggle('vista-admin', admin);
  plegable.remove();
  // Les justificacions per revisar: a qui passa llista, el comptador i la pestanya són a «Assistència»
  document.body.classList.toggle('vista-docent', docent && !admin);
  enllacMenu(docent ? 'llistes' : 'absencies').append($('[data-justif]'));
  SIDEBAR.append(...ORDRE_MENU);
  if (!admin) return;
  $('.sidebar-foot', SIDEBAR).before(...MENU_DIARI.map(enllacMenu), plegable);
  $('.nav-dins', plegable).append(...MENU_ADMINISTRACIO.map(enllacMenu));
  // El que ja no és al menú (avui, absències, informes) continua sortint al cercador i a les dreceres
  $('.nav-fora', plegable).append(...ORDRE_MENU.filter(a => a.dataset?.nav && ![...MENU_DIARI, ...MENU_ADMINISTRACIO].includes(a.dataset.nav)));
  obreAdministracio(!!store.get('menu.admin', false));
}
// A quin apartat del menú pertany cada pàgina
function apartatMenu(ruta, tipus) {
  if (ruta === 'llista') return 'llistes';
  if (ruta === 'alumnes') return 'meu';
  if (menuAdmin && ['avui', 'absencies', 'assistencia'].includes(ruta)) return 'llistes';
  if (menuRol === 'professor' && ruta === 'absencies') return 'llistes';
  if (menuAdmin && ruta === 'horaris') return { alumne: 'alumnat', professor: 'professorat', grup: 'grups' }[tipus] || 'horaris';
  return ruta || 'inici';
}
function marcaMenu(ruta) {
  const actual = apartatMenu(ruta, location.hash.split('/')[2]);
  $$('[data-nav]').forEach(a => {
    const si = a.dataset.nav === actual;
    a.classList.toggle('active', si);
    if (si) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (menuAdmin && MENU_ADMINISTRACIO.includes(actual)) obreAdministracio(true);
}

async function pintaSessio() {
  if (!ambServidor) return null;
  let P = null;
  try { P = await perfil(); } catch (e) { console.error(e); }
  document.body.classList.toggle('amb-sessio', !!P);
  document.body.classList.toggle('tancat', !P);
  for (const r of Object.keys(ROLS)) document.body.classList.toggle('rol-' + r, P?.rol === r);
  $$('[data-nav]').forEach(a => { a.hidden = !P?.rol || !(MENU[a.dataset.nav === 'inici' ? '' : a.dataset.nav] || []).includes(P.rol); });
  ordenaMenu(P?.rol || '');
  amagaSeccionsBuides();
  if (P?.rol === 'admin') pintaComptadorErrors(); else posaComptadorErrors(0);
  pintaComptadorJustificacions(P);
  // A dalt i, al mòbil, dins el menú
  for (const u of $$('[data-usuari]')) {
    u.hidden = false;
    u.innerHTML = P
      ? `<a class="usuari-nom" href="#/contrasenya" title="${esc(P.usuari)} · Canvia la contrasenya">${esc(P.nom)}${P.rol ? ` <small>· ${esc(ROLS[P.rol])}</small>` : ''}</a><button class="btn btn-ghost" data-surt>Surt</button>`
      : '';
    const b = $('[data-surt]', u);
    if (b) b.onclick = async () => { await surt(); oblidaModel(); oblidaResumErrors(); oblidaAssistencia(); oblidaInformes(); oblidaConfiguracio(); if (location.hash.replace(/^#\/?/, '')) location.hash = '#/'; else encamina(); };
  }
  return P;
}

async function encamina() {
  let ruta = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (!RUTES[ruta] && ruta !== 'entra' && ruta !== 'contrasenya') ruta = '';
  const vista = RUTES[ruta] || vistaInici;
  marcaMenu(ruta);
  document.body.classList.remove('menu-obert');
  document.title = `${TITOLS[ruta] ?? 'Inici'} · Conservatori de Manacor`;
  dades('centre').then(c => { if (c.nomCurt) document.title = `${TITOLS[ruta] ?? 'Inici'} · ${c.nomCurt}`; }).catch(() => {});
  main.onclick = null; main.onkeydown = null;
  main.innerHTML = '<div class="carregant" aria-busy="true" aria-label="Carregant"><i class="sk sk-t"></i><i class="sk sk-l"></i><div class="sk-graella"><i class="sk sk-c"></i><i class="sk sk-c"></i><i class="sk sk-c"></i></div><i class="sk sk-b"></i></div>';
  scrollTo(0, 0);
  try {
    if (ambServidor) {
      const P = await pintaSessio();
      const entra = () => {
        oblidaModel(); oblidaResumErrors(); oblidaAssistencia(); oblidaInformes(); oblidaConfiguracio(); pintaSessio();
        if (ruta === 'entra') location.hash = '#/'; else encamina();
      };
      if (!P) return vistaEntra(main, entra);
      // Contrasenya provisional: primer n'ha de posar una de seva
      if (P.canvia || ruta === 'contrasenya') return vistaContrasenya(main, P, () => { pintaSessio(); if (ruta === 'contrasenya' || ruta === 'entra') location.hash = '#/'; else encamina(); }, P.canvia);
      if (ruta === 'entra') { location.hash = '#/'; return; }
      marcaMenu(ruta); // el menú depèn del rol, que ara ja se sap
      if (!P.rol || !PRIVADES[ruta]?.includes(P.rol)) return vistaSenseAcces(main, P);
    }
    await vista(main);
    // El meu horari i Els meus alumnes: dues pestanyes de la mateixa secció (professorat i equip directiu)
    if ((ruta === 'meu' || ruta === 'alumnes') && !document.body.classList.contains('rol-alumne')) {
      main.insertAdjacentHTML('afterbegin', `<nav class="pestanyes-seccio" aria-label="El meu dia a dia">
        <a href="#/meu" ${ruta === 'meu' ? 'aria-current="page"' : ''}>El meu horari</a><a href="#/alumnes" ${ruta === 'alumnes' ? 'aria-current="page"' : ''}>Els meus alumnes</a></nav>`);
    }
  }
  catch (e) {
    console.error(e);
    main.innerHTML = `<div class="card empty"><h2>No s'ha pogut carregar</h2><p>${esc(e.message)}</p><p class="muted">Si heu obert el fitxer directament, cal servir-lo: <code>python3 -m http.server</code></p></div>`;
  }
  main.focus({ preventScroll: true });
}
// Si es surt de Configuració amb canvis sense desar, es demana abans
// (sense «/nou-fN», que només serveix per afegir un programa en entrar-hi)
const senseNou = h => h.replace(/\/nou-f\d+$/, '');
let hashActual = senseNou(location.hash);
addEventListener('hashchange', async () => {
  const nou = location.hash;
  if (edicioPendent() && nou !== hashActual) {
    history.replaceState(null, '', hashActual);
    if (!await confirma('Hi ha canvis que encara no heu desat. Si sortiu ara, es perdran.', { ok: 'Surt sense desar', cancel: 'Continua editant', perill: true })) return;
    history.replaceState(null, '', nou);
  }
  descartaEdicio();
  if (canvisPendents(nou) && hashActual.startsWith('#/configuracio') && nou !== hashActual) {
    history.replaceState(null, '', hashActual);
    if (!await confirma('Hi ha canvis a la configuració que encara no heu desat. Si sortiu ara, es perdran.', { ok: 'Surt sense desar', cancel: 'Continua editant', perill: true })) return;
    descartaCanvis();
    history.replaceState(null, '', nou);
  }
  hashActual = senseNou(nou);
  encamina();
});
if (ambServidor) {
  $$('[data-nav]').forEach(a => { a.hidden = true; });
} else {
  document.body.classList.remove('tancat');
  $$('[data-servidor]').forEach(a => { a.hidden = true; });
  ordenaMenu(true); // sense servidor, tothom és equip directiu
  amagaSeccionsBuides();
}
encamina();
iniciaCerca();
dades('esdeveniments').then(d => { $('[data-sync]').textContent = new Date(d.actualitzat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' }); }).catch(() => {});

// En clicar un professor sense fitxa per a qui mira (famílies, companys): el seu correu del centre
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-prof-info]');
  if (!b) return;
  e.preventDefault();
  const [dir, amagats] = await Promise.all([directoriProfessorat().catch(() => []), exprofessorsAmagats()]);
  const p = amagats.has(b.dataset.profInfo) ? null : dir.find(x => x.id === b.dataset.profInfo);
  modal(`<span class="eyebrow">Professor/a</span><h2 style="margin:.3em 0 .6em">${esc(b.textContent)}</h2>
    ${p?.correu ? `<p>Correu del centre: <a href="mailto:${esc(p.correu)}">${esc(p.correu)}</a></p>` : '<p class="muted">No tenim el seu correu del centre.</p>'}
    <div class="actions">${p?.correu ? `<a class="btn" href="mailto:${esc(p.correu)}">Escriu-li</a>` : ''}<button class="btn btn-ghost" data-close>Tanca</button></div>`);
});

// Taules: clicau una capçalera per ordenar per aquella columna (una altra vegada, a l'inrevés)
main.addEventListener('click', e => {
  const th = e.target.closest('th');
  if (!th || e.target.closest('a, button, input, select, label')) return;
  const taula = th.closest('table');
  if (!taula || taula.hasAttribute('data-no-ordena') || !taula.tBodies[0]) return;
  const files = [...taula.tBodies[0].rows];
  if (files.length < 2 || files.some(f => [...f.cells].some(c => c.rowSpan > 1 || c.colSpan > 1))) return;
  const col = [...th.parentElement.children].indexOf(th);
  const asc = th.getAttribute('aria-sort') !== 'ascending';
  taula.querySelectorAll('th[aria-sort]').forEach(x => x.removeAttribute('aria-sort'));
  th.setAttribute('aria-sort', asc ? 'ascending' : 'descending');
  const val = f => (f.cells[col]?.innerText || '').trim();
  const num = v => /^-?[\d.,]+\s*%?$/.test(v) ? parseFloat(v.replace(/\./g, '').replace(',', '.')) : NaN;
  files.sort((x, y) => {
    const a = val(x), b = val(y), na = num(a), nb = num(b);
    const r = !isNaN(na) && !isNaN(nb) ? na - nb : a.localeCompare(b, 'ca', { numeric: true, sensitivity: 'base' });
    return asc ? r : -r;
  });
  taula.tBodies[0].append(...files);
});
