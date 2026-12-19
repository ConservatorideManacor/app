import { nomItinerari, nomGrup, ORDRE_PROGRAMES } from './util.js';
import { $, $$, esc, dades, dataLocal, isoDia, MESOS_CURTS, dataLlarga, hora, store, dataCurta } from './util.js';
import { vistaCalendari, carregaEsdeveniments, properes, obreEsdeveniment } from './calendari.js';
import { vistaAlumnat, alumnes, ordinal } from './alumnat.js';
import { vistaDrive, enllacosDrive } from './drive.js';
import { vistaHoraris, carregaModel, conflictes } from './horaris.js';
import { vistaMeu, vistaAvui, vistaLlista, vistaLlistes, vistaAssistencia, oblidaAssistencia, vistaMeusAlumnes, iniciPersonal } from './assistencia.js';
import { oblidaModel } from './horaris.js';
import { ambServidor, perfil, surt, directoriProfessorat } from './servidor.js';
import { vistaEntra, vistaSenseAcces, vistaUsuaris, vistaContrasenya, ROLS } from './usuaris.js';
import { vistaDirectori } from './directori.js';
import { vistaRevisio, comptaErrors, posaComptadorErrors } from './revisio.js';
import { vistaConfiguracio, oblidaConfiguracio } from './configuracio.js';
import { vistaAbsencies, justificacionsPendents } from './absencies.js';
import { carrega as carregaAssistencia } from './assistencia.js';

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
    main.onclick = e => { const li = e.target.closest('[data-ev]'); if (li) obreEsdeveniment(cal.tots.find(x => String(x.id) === li.dataset.ev), cal, vistaInici); };
    return;
  }
  const [centre, ens, grups, esp, cal] = await Promise.all([dades('centre'), dades('ensenyaments'), dades('grups'), dades('especialitats'), carregaEsdeveniments()]);
  let nAlumnesLocals = 0;
  try { nAlumnesLocals = (await alumnes.tots()).filter(a => a.estat !== 'baixa').length; } catch { /* sense IndexedDB */ }
  const avui = isoDia(new Date());
  const periodes = centre.periodesAvaluacio.filter(p => p.curs === centre.curs.nom);
  const actual = periodes.find(p => p.inici <= avui && avui <= p.fi);
  const prop = properes(cal, 10);
  const ocupacio = grups.grups.reduce((s, g) => s + g.alumnes, 0) / grups.grups.reduce((s, g) => s + g.places, 0);
  const max = Math.max(...centre.evolucioAlumnes.map(e => e.alumnes));
  // Equip directiu: el que cal revisar (amb els horaris)
  let revisa = '';
  const M = await carregaModel().catch(() => null);
  if (M) {
    const perm = Object.values(M.grups).filter(g => g.permanent);
    const senseAula = perm.filter(g => g.sessions.some(x => !x.espaiId));
    const senseHorari = perm.filter(g => !g.sessions.length);
    const plens = perm.filter(g => g.places && g.alumnes >= g.places);
    const confs = conflictes(M);
    const dia = (new Date().getDay() + 6) % 7;
    const avuiN = M.noLectius.has(avui) ? 0 : M.sessions.filter(x => x.tipus === 'l' && x.dia === dia).length;
    const fila = (n, txt, href) => `<li><a href="${href}"><b class="${n ? 'n-avis' : 'n-ok'}">${n}</b> ${txt}</a></li>`;
    revisa = `<section class="card revisa"><h2>Per revisar</h2><ul class="revisa-llista">
      ${fila(confs.length, `solapament${confs.length === 1 ? '' : 's'} d'aula, professor o alumne`, '#/horaris')}
      ${fila(senseAula.length, `grup${senseAula.length === 1 ? '' : 's'} amb alguna classe sense aula`, '#/grups')}
      ${fila(senseHorari.length, `grup${senseHorari.length === 1 ? '' : 's'} sense horari`, '#/grups')}
      ${fila(plens.length, `grup${plens.length === 1 ? '' : 's'} ple${plens.length === 1 ? '' : 's'}`, '#/grups')}
      </ul><p style="margin:10px 0 0"><a href="#/revisio">Tots els errors de dades →</a></p></section>`;
  }

  const nomP = (P?.nom || '').split(' ')[0];
  const h = new Date().getHours();
  const evsAvuiTots = properes(cal, 400).filter(e => e.inici.slice(0, 10) <= avui);
  const evsAvui = evsAvuiTots.slice(0, 6);
  const despres = properes(cal, 40).filter(e => e.inici.slice(0, 10) > avui).slice(0, 8);
  const festaAvui = M?.noLectius.get(avui);
  const nAvui = M && !festaAvui ? M.sessions.filter(x => x.tipus === 'l' && x.dia === (new Date().getDay() + 6) % 7).length : null;
  const llistaEv = l => `<ul class="list">${l.map(e => {
    const d = dataLocal(e.inici);
    return `<li data-ev="${e.id}" style="cursor:pointer">
      <span class="date-box"><b>${d.getDate()}</b><small>${MESOS_CURTS[d.getMonth()]}</small></span>
      <span style="min-width:0"><strong>${esc(e.titol)}</strong><br><small>${e.totElDia ? 'Tot el dia' : hora(e.inici)}${e.lloc ? ' · ' + esc(e.lloc) : ''}</small></span></li>`;
  }).join('')}</ul>`;
  main.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">${dataLlarga(avui)}</span><h1>${h < 14 ? 'Bon dia' : h < 21 ? 'Bon horabaixa' : 'Bona nit'}${nomP ? ', ' + esc(nomP) : ''}</h1>
      <p>Curs ${esc(centre.curs.nom)}${actual ? ` · ${esc(actual.nom)} fins al ${dataCurta(actual.fi)}` : ''}</p></div>
    </div>
    ${!ambServidor || P?.rol === 'admin' ? '<a class="btn btn-passa" href="#/avui">Passa llista</a>' : ''}
    <div class="grid g2 portada" style="align-items:start">
      <div class="stack">
        <section class="card avui-card"><h2>Avui</h2>
          ${festaAvui ? `<p class="gran">No hi ha classe: <strong>${esc(festaAvui)}</strong></p>` : nAvui != null ? `<p class="gran"><strong>${nAvui}</strong> classes al centre</p>` : ''}
          ${evsAvui.length ? llistaEv(evsAvui) + (evsAvuiTots.length > evsAvui.length ? `<p style="margin:8px 0 0"><a href="#/calendari">i ${evsAvuiTots.length - evsAvui.length} més avui →</a></p>` : '') : '<p class="muted">Cap activitat especial avui.</p>'}
        </section>
        ${revisa}
      </div>
      <section class="card">
        <div class="card-cap"><h2>Properes activitats</h2><a href="#/calendari">Calendari →</a></div>
        ${despres.length ? llistaEv(despres) : '<p class="muted">No hi ha activitats properes.</p>'}
      </section>
    </div>
    <details class="xifres"><summary>Xifres del curs i accessos directes</summary>
    <div class="grid g4" style="margin:12px 0 16px">
      <a class="card kpi" href="#/alumnat" style="text-decoration:none;color:inherit"><b>${centre.curs.alumnesActuals}</b><span>alumnes matriculats (Gwido)${nAlumnesLocals ? ` · ${nAlumnesLocals} a la base local` : ''}</span></a>
      <a class="card kpi" href="#/ensenyaments" style="text-decoration:none;color:inherit"><b>53</b><span>programes · ${esp.especialitats.length} especialitats actives</span></a>
      <a class="card kpi" href="#/grups" style="text-decoration:none;color:inherit"><b>${grups.grups.length}</b><span>grups · ${Math.round(ocupacio * 100)}% de places ocupades</span></a>
      <a class="card kpi" href="#/calendari" style="text-decoration:none;color:inherit"><b>${cal.tots.filter(e => e.curs === centre.curs.nom).length}</b><span>activitats al calendari d'aquest curs</span></a>
    </div>
    <div class="grid g2" style="align-items:start">
      <section class="stack">
        <div class="card">
          <h2>On som del curs</h2>
          ${actual ? `<p><span class="tag accent">${esc(actual.nom)}</span> fins al ${dataLlarga(actual.fi)}</p>` : '<p class="muted">Fora de període d\'avaluació.</p>'}
          <div class="timeline">${periodes.map(p => {
            const ini = dataLocal(p.inici), fi = dataLocal(p.fi), ara = new Date();
            const pct = Math.max(0, Math.min(1, (ara - ini) / (fi - ini)));
            return `<div class="tl-row"><span>${esc(p.nom)}</span><div class="bar"><i style="width:${pct * 100}%"></i></div><small>${dataCurta(p.inici)} – ${dataCurta(p.fi)}</small></div>`;
          }).join('')}</div>
        </div>
        <div class="card">
          <h2>Evolució de la matrícula</h2>
          <div class="barres" role="img" aria-label="Alumnes per curs, de ${centre.evolucioAlumnes[0].curs} a ${centre.evolucioAlumnes.at(-1).curs}">
            ${centre.evolucioAlumnes.map((e, i, a) => `<div class="barra${i === a.length - 1 ? ' actual' : ''}" title="${e.curs}: ${e.alumnes} alumnes">
              <strong>${e.alumnes}</strong>
              <i style="height:calc((100% - 48px) * ${(e.alumnes / max).toFixed(3)})"></i>
              <span>${e.curs.slice(2, 4)}-${e.curs.slice(7)}</span>
            </div>`).join('')}
          </div>
        </div>
        <div class="card"><h2>Accés directe</h2>
          <div class="toolbar" style="margin:0">
            <a class="btn btn-ghost btn-sm" href="https://conservatoridemanacor.gwido.cat/" target="_blank" rel="noopener">Gwido ↗</a>
            <a class="btn btn-ghost btn-sm" href="https://www3.caib.es/xestibback" target="_blank" rel="noopener">GestIB ↗</a>
            ${enllacosDrive(['arrel', 'centre', 'programacions', 'avaluacio'])}
          </div></div>
      </section>
    </div></details>`;
  main.onclick = e => { const li = e.target.closest('[data-ev]'); if (li) obreEsdeveniment(cal.tots.find(x => String(x.id) === li.dataset.ev), cal, vistaInici); };
}

async function vistaEnsenyaments() {
  const ens = await dades('ensenyaments');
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
    <div class="page-head"><div><span class="eyebrow">Estudis</span><h1>Ensenyaments i programes</h1>
      <p>Com està organitzat el centre per dins: cada programa, els seus itineraris, els cursos de cada itinerari i les assignatures de cada curs, amb el nombre d'alumnes i el preu. Extret de l'estructura de programes i apartats del Gwido.</p></div>
      ${enllacosDrive(['programacions'])}</div>
    <div class="grid g4" style="margin-bottom:16px">
      ${ens.families.filter(f => f.clau !== 'acces').map(f => `<a class="card kpi" href="#/ensenyaments" data-salta="${f.clau}" style="text-decoration:none;color:inherit"><b>${total(f)}</b><span>${esc(f.nom)}</span></a>`).join('')}
    </div>
    <div class="stack">
      ${ens.families.map(f => `
        <details class="card" id="f-${f.clau}" ${f.plans ? 'open' : ''}>
          <summary><span>${esc(f.nom)} <span class="tag ${f.reglat ? 'accent' : ''}">${f.reglat ? 'reglat' : 'no reglat'}</span> <small class="muted">· ${esc(f.entitat)}</small></span></summary>
          <p>${esc(f.descripcio)}</p>
          ${f.plans ? `${blocReglat(f)}
            ${f.segonaEspecialitat ? `<p class="muted" style="margin-top:10px;font-size:.85rem">Cada assignatura té també les variants «SAC» i «PENDENT» al Gwido (assignatures pendents de cursos anteriors).</p>` : ''}` : ''}
          ${f.programes ? f.programes.map(p => `
            <h3 style="margin-top:14px">${esc(p.nom)} ${p.edat ? `<small class="muted">· ${esc(p.edat)}</small>` : ''} <span class="tag">${p.alumnes} alumnes</span> ${p.preu ? `<span class="tag">${esc(p.preu)}</span>` : ''}</h3>
            ${p.nivells || p.estils ? `<p class="muted" style="margin:0 0 8px;font-size:.85rem">${p.nivells ? 'Nivells: ' + Object.values(p.nivells).map(esc).join(' · ') : ''}${p.nivells && p.estils ? ' — ' : ''}${p.estils ? 'Estils: ' + p.estils.map(esc).join(' · ') : ''}</p>` : ''}
            <div class="table-wrap"><table><tbody>${p.apartats.map(a => `<tr><td>${esc(a.nom)}${a.obligatori ? ' <span class="tag accent">obligatòria</span>' : ''}</td><td class="num">${a.preu ? euros(a.preu) : ''}</td></tr>`).join('')}</tbody></table></div>`).join('') : ''}
        </details>`).join('')}
      <div class="card"><h2>Com classifica el Gwido els programes</h2>
        <div class="grid g3">${ens.sistemesClassificacio.map(s => `<div><h3>${esc(s.nom)}</h3><ul style="margin:0;padding-left:18px;color:var(--ink-2)">${s.tipus.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`).join('')}</div>
        <p class="note" style="margin-top:12px"><strong>SAC</strong>: ${esc(ens.variants.SAC)}</p>
      </div>
    </div>`;
  main.onclick = e => {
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

async function vistaGrups() {
  const [{ grups, font }, ens, M] = await Promise.all([dades('grups'), dades('ensenyaments'), carregaModel().catch(() => null)]);
  grups.forEach(g => { g.cursos = cursosGrup(g.nom, ens); });
  // Amb els horaris: professor, dia i hora i aula de cada grup (i les dades al dia, si s'han canviat a l'app)
  const DC = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
  const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const detall = g => {
    const x = M?.grups[g.id];
    if (!x) return { prof: '', quan: '' };
    const t = M.profs[x.titularId];
    return { prof: t ? (t.complet || t.nom) : (x.titular || ''), quan: x.sessions.map(s => `${DC[s.dia]} ${hm(s.ini)}${M.espais[s.espaiId] ? ' · ' + M.espais[s.espaiId].nom : ''}`).join('<br>') };
  };
  const fams = [...new Set(grups.map(g => g.familia))];
  let fam = '', curs = '', nomesAgr = false;
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Organització</span><h1>Grups i agrupacions</h1>
      <p>Tots els grups del curs per programa: professor, horari, aula i places. Clicau un grup per veure'n l'alumnat${M ? ' i canviar-ne l\'horari, l\'aula o el professor' : ''}.</p></div>
      ${enllacosDrive(['agrupacions'])}</div>
    <div class="toolbar">
      <div class="chips">${['', ...fams].map(f => `<button class="chip" data-fam="${f}" aria-pressed="${f === ''}">${f || 'Tots'}</button>`).join('')}</div>
      <label class="chip"><input type="checkbox" data-agr> Només agrupacions</label>
    </div>
    <div class="chips" data-cursos style="margin-bottom:12px"></div>
    <div data-t></div><p class="muted" style="font-size:.8rem;margin-top:10px">${esc(font)}</p>`;
  const etiqueta = c => (fam === 'Sensibilització' ? `${c} anys` : ordinal(c));
  const pintaCursos = () => {
    const cs = [...new Set(grups.filter(g => g.familia === fam).flatMap(g => g.cursos))].sort();
    $('[data-cursos]', main).innerHTML = fam && cs.length ? ['', ...cs].map(c => `<button class="chip" data-curs="${c}" aria-pressed="${c === curs}">${c ? etiqueta(c) : 'Tots els cursos'}</button>`).join('') : '';
  };
  // Grups agrupats pel programa que diu el seu nom (EE, EP, INI, DA - INI…), en l'ordre dels ensenyaments
  const perPrograma = v => {
    const per = {};
    for (const g of v) (per[nomGrup(g.nom).programa] ||= []).push(g);
    return Object.entries(per).sort(([a], [b]) => (ORDRE_PROGRAMES.indexOf(a) + 1 || 99) - (ORDRE_PROGRAMES.indexOf(b) + 1 || 99))
      .map(([p, l]) => [p, l.sort((x, y) => nomGrup(x.nom).nom.localeCompare(nomGrup(y.nom).nom, 'ca', { numeric: true }))]);
  };
  const pinta = () => {
    const v = grups.filter(g => (!fam || g.familia === fam) && (!curs || g.cursos.includes(curs)) && (!nomesAgr || g.agrupacio));
    const al = v.reduce((s, g) => s + g.alumnes, 0), pl = v.reduce((s, g) => s + g.places, 0);
    $('[data-t]', main).innerHTML = `<p class="muted">${v.length} grups · ${al} places ocupades de ${pl}</p>
      <div class="table-wrap"><table><thead><tr><th>Grup</th><th>Curs</th>${M ? '<th>Professor/a</th><th>Horari i aula</th>' : ''}<th class="num">Alumnes</th><th class="num">Places</th><th style="width:28%">Ocupació</th></tr></thead><tbody>
      ${perPrograma(v).map(([prog, l]) => `<tr class="programa-fila"><th colspan="${M ? 7 : 5}">${esc(prog)} <small class="muted">${l.length} grup${l.length === 1 ? '' : 's'}</small></th></tr>` + l.map(g => { const p = g.alumnes / g.places; return `<tr><td title="${esc(g.nom)}"><a href="#/horaris/grup/${encodeURIComponent(g.id)}">${esc(nomGrup(g.nom).nom)}</a> ${g.agrupacio ? '<span class="tag accent">agrupació</span>' : ''}</td><td>${g.cursos.map(c => g.familia === 'Sensibilització' ? c + ' anys' : ordinal(c)).join(', ') || '<span class="muted">—</span>'}</td>${M ? (d => `<td>${esc(d.prof)}</td><td><small>${d.quan || '<span class="muted">—</span>'}</small></td>`)(detall(g)) : ''}<td class="num">${g.alumnes}</td><td class="num">${g.places}</td><td><div class="bar ${p >= 1 ? 'full' : ''}" title="${Math.round(p * 100)}%"><i style="width:${Math.min(100, p * 100)}%"></i></div></td></tr>`; }).join('')).join('')}
      </tbody></table></div>`;
  };
  main.onclick = e => {
    const b = e.target.closest('[data-fam]');
    if (b) { fam = b.dataset.fam; curs = ''; $$('[data-fam]', main).forEach(x => x.setAttribute('aria-pressed', x === b)); pintaCursos(); pinta(); }
    const c = e.target.closest('[data-curs]');
    if (c) { curs = c.dataset.curs; $$('[data-curs]', main).forEach(x => x.setAttribute('aria-pressed', x === c)); pinta(); }
  };
  $('[data-agr]', main).onchange = e => { nomesAgr = e.target.checked; pinta(); };
  pinta();
}

// Llista del professorat: nom, correu del centre (si s'ha entrat) i enllaç al seu horari (admin i professorat)
async function llistaProfessorat() {
  const P = ambServidor ? await perfil().catch(() => null) : null;
  const veuHoraris = !ambServidor || P?.rol === 'admin';
  const [dir, M] = await Promise.all([
    P?.rol ? directoriProfessorat().catch(() => []) : [],
    veuHoraris ? carregaModel().catch(() => null) : null,
  ]);
  const nat = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
  const per = {};
  if (M) {
    const amb = new Set(M.sessions.map(s => s.profId));
    for (const p of Object.values(M.profs)) if (amb.has(p.id) || p.correu) per[p.id] = { id: p.id, nom: p.complet || p.nom, correu: p.correu || '', horari: amb.has(p.id) };
  }
  for (const p of dir) per[p.id] = { ...(per[p.id] || { id: p.id, nom: nat(p.nom) }), correu: p.correu };
  const llista = Object.values(per).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'));
  if (!llista.length) return ambServidor && !P ? `<section class="card" style="margin-bottom:16px"><h2>Professorat</h2>
    <p class="muted" style="margin:0"><a href="#/entra">Entrau</a> per veure-hi el correu del centre de cada professor.</p></section>` : '';
  return `<section class="card" style="margin-bottom:16px" data-llista-profs>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><h2 style="margin:0">Professorat (${llista.length})</h2>
      <input type="search" data-cerca-prof placeholder="Cerca per nom o correu" style="margin-left:auto;max-width:280px"></div>
    <div class="table-wrap"><table><thead><tr><th>Nom</th><th>Correu</th>${veuHoraris ? '<th></th>' : ''}</tr></thead><tbody>
    ${llista.map(p => `<tr data-fila="${esc((p.nom + ' ' + p.correu).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))}">
      <td>${veuHoraris && p.horari ? `<a href="#/horaris/professor/${encodeURIComponent(p.id)}">${esc(p.nom)}</a>` : esc(p.nom)}</td>
      <td>${p.correu ? `<a href="mailto:${esc(p.correu)}">${esc(p.correu)}</a>` : '<span class="muted">—</span>'}</td>
      ${veuHoraris ? `<td class="num">${p.horari ? `<a class="btn btn-sm btn-ghost" href="#/horaris/professor/${encodeURIComponent(p.id)}">◷ Horari</a>` : ''}</td>` : ''}</tr>`).join('')}
    </tbody></table></div></section>`;
}

async function vistaProfessorat() {
  const [esp, cal, centre, llista] = await Promise.all([dades('especialitats'), dades('esdeveniments'), dades('centre'), llistaProfessorat()]);
  const per = {};
  for (const e of esp.especialitats) (per[e.departament] ||= []).push(e);
  const profs = cal.professoratDetectat;
  const normEsp = s => s.toLowerCase().replace('flauta', 'flauta travessera').replace('travessera travessera', 'travessera');
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Equip docent</span><h1>Professorat i especialitats</h1>
      <p>Especialitats actives agrupades per departament, amb l'alumnat de cada una, i el professorat d'instrument detectat a les reunions d'horaris del curs ${esc(profs.curs || '')}.</p></div>
      ${enllacosDrive(['professorat', 'programacions'])}</div>
    ${llista}
    <div class="grid g2" style="align-items:start">
      <div class="stack">${Object.entries(per).map(([dep, l]) => `
        <section class="card"><h2>${esc(esp.departaments[dep])}</h2>
          <div class="table-wrap"><table><tbody>${l.sort((a, b) => b.alumnes - a.alumnes).map(e => {
            const qui = profs.professors.filter(p => p.especialitats.some(x => normEsp(x).includes(e.nom.toLowerCase()) || e.nom.toLowerCase().includes(normEsp(x).split('/')[0])));
            return `<tr><td><strong>${esc(e.nom)}</strong> <small class="muted">${e.codi}</small>${qui.length ? `<br><small>${qui.map(p => esc(p.nom)).join(' · ')}</small>` : ''}</td><td class="num">${e.alumnes ? e.alumnes + ' al.' : '<small class="muted">sense alumnes</small>'}</td></tr>`;
          }).join('')}</tbody></table></div></section>`).join('')}</div>
      <div class="stack">
        <section class="card"><h2>Equips</h2>
          <div class="table-wrap"><table><thead><tr><th>Equip</th><th>Tipus</th><th class="num">Membres</th></tr></thead><tbody>
          ${centre.equips.map(e => `<tr><td>${esc(e.nom)}</td><td><span class="tag">${esc(e.tipus)}</span></td><td class="num">${e.membres}</td></tr>`).join('')}</tbody></table></div></section>
        <section class="card"><h2>Professorat d'instrument (${profs.professors.length})</h2>
          <ul class="list">${profs.professors.map(p => `<li><span>${esc(p.nom)}</span><span class="tag" style="margin-left:auto">${esc(p.especialitats.join(', '))}</span></li>`).join('')}</ul>
          <p class="muted" style="font-size:.8rem;margin-top:8px">Detectat automàticament al calendari públic. El claustre complet (31 membres) és al Gwido.</p></section>
      </div>
    </div>`;
  const cerca = $('[data-cerca-prof]', main);
  if (cerca) cerca.oninput = () => {
    const q = cerca.value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    $$('[data-llista-profs] tbody tr', main).forEach(tr => { tr.hidden = !!q && !tr.dataset.fila.includes(q); });
  };
}

async function vistaCentre() {
  const c = await dades('centre');
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Arquitectura del centre</span><h1>Centre i espais</h1>
      <p>Les entitats, les seus i els espais, com s'avalua i quins mòduls del Gwido es fan servir per a cada cosa. L'ocupació de cada aula i les aules lliures són a <a href="#/horaris">Horaris i aules</a>.</p></div>
      ${enllacosDrive(['centre'])}</div>
    <div class="grid g2" style="margin-bottom:16px">${c.entitats.map(e => `<div class="card"><h2>${esc(e.nom)}</h2><p style="margin:0;color:var(--ink-2)">${esc(e.abast)}</p></div>`).join('')}</div>
    <div class="grid g2" style="align-items:start">
      ${c.edificis.map(ed => `<section class="card"><h2>${esc(ed.nom)} <small class="muted">· ${ed.espais.length} espais</small></h2>
        <div class="chips">${ed.espais.map(s => `<span class="tag ${s.tipus !== 'Aula' ? 'accent' : ''}" title="${esc(s.tipus)}${s.capacitat ? ' · capacitat ' + s.capacitat : ''}${s.superficie ? ' · ' + s.superficie + ' m²' : ''}">${esc(s.nom.replace('Capdepera ', ''))}${s.capacitat ? ` · ${s.capacitat}p` : ''}</span>`).join('')}</div></section>`).join('')}
      <section class="card"><h2>Avaluació</h2>
        <div class="table-wrap"><table><tbody>${c.escalesAvaluacio.map(e => `<tr><td><strong>${esc(e.nom)}</strong></td><td><small>${esc(e.graons)}</small></td></tr>`).join('')}</tbody></table></div>
        <p class="muted" style="font-size:.85rem;margin-top:8px">64 models d'avaluació (un per assignatura i parell de cursos: «EP Harmonia 1r i 2n», «EER Instrument individual 3r i 4t»…).</p></section>
      <section class="card"><h2>Mòduls del Gwido</h2>
        <div class="table-wrap"><table><tbody>${c.modulsGwido.map(m => `<tr><td><strong>${esc(m.modul)}</strong></td><td><small>${esc(m.que)}</small></td></tr>`).join('')}</tbody></table></div></section>
      <section class="card"><h2>Categories d'alumnat</h2><div class="chips">${c.categoriesAlumnat.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
        <p class="muted" style="font-size:.85rem;margin-top:8px">Serveixen per a descomptes (família nombrosa, monoparental, empadronament), seguiment (pendents, alerta escolar) i grups especials (PEI, 6è EP).</p></section>
    </div>`;
}

// ---------- Rutes ----------
const RUTES = { '': vistaInici, calendari: vistaCalendari, alumnat: vistaAlumnat, ensenyaments: vistaEnsenyaments, grups: vistaGrups, professorat: vistaProfessorat, centre: vistaCentre, drive: vistaDrive, horaris: vistaHoraris, meu: vistaMeu, avui: vistaAvui, alumnes: vistaMeusAlumnes, llista: vistaLlista, llistes: vistaLlistes, assistencia: vistaAssistencia, usuaris: vistaUsuaris, directori: vistaDirectori, revisio: vistaRevisio, configuracio: vistaConfiguracio };
const TITOLS = { '': 'Inici', calendari: 'Calendari', alumnat: 'Alumnat i matrícula', ensenyaments: 'Ensenyaments i preus', grups: 'Grups', professorat: 'Professorat', centre: 'Seus i espais', drive: 'Documents', horaris: 'Horaris i aules', meu: 'El meu horari', avui: 'Avui', alumnes: 'Els meus alumnes', llista: 'Passa llista', llistes: 'Assistència', assistencia: 'Informes d\'assistència', usuaris: 'Accessos a l\'app', directori: 'Telèfons i dades', revisio: 'Errors de dades', configuracio: 'Configuració', entra: 'Entra', contrasenya: 'Contrasenya' };
// Amb servidor l'aplicació és tancada: sense entrar només es veu l'entrada. Qui pot veure cada pàgina:
// tutor-alumne, només informació; professorat, a més, passar llista i el que necessita per a la feina; equip directiu, tot.
const TOTS = ['admin', 'professor', 'alumne'], DOCENTS = ['admin', 'professor'], ADMIN = ['admin'];
const PRIVADES = {
  '': TOTS, calendari: TOTS, meu: TOTS, ensenyaments: TOTS, professorat: TOTS, directori: TOTS, // directori: per a no admins, porta a Professorat
  alumnes: DOCENTS, avui: DOCENTS, llista: DOCENTS, llistes: DOCENTS, grups: DOCENTS, centre: DOCENTS, drive: DOCENTS,
  // El professorat hi obre la fitxa dels seus alumnes i grups (el servidor només li dona les seves dades),
  // però «Horaris i aules» de tot el centre només surt al menú de l'equip directiu
  horaris: DOCENTS, assistencia: ADMIN, alumnat: ADMIN, usuaris: ADMIN, revisio: ADMIN, configuracio: ADMIN,
};
// Absències: portal de les famílies (avisar i justificar) i justificacions per revisar (professorat)
RUTES.absencies = vistaAbsencies; TITOLS.absencies = 'Absències'; PRIVADES.absencies = TOTS;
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
let errorsComptats = null;
async function pintaComptadorErrors() {
  if (errorsComptats == null) errorsComptats = comptaErrors().catch(e => { console.error(e); return 0; });
  posaComptadorErrors(await errorsComptats);
}

// Comptador del menú «Absències»: justificacions de les famílies per revisar (professorat i equip directiu)
async function pintaComptadorJustificacions(P) {
  const n = P && P.rol !== 'alumne' ? await carregaAssistencia().then(A => justificacionsPendents(A).length).catch(() => 0) : 0;
  $$('[data-justif]').forEach(b => { b.textContent = n; b.hidden = !n; });
}

async function pintaSessio() {
  if (!ambServidor) return null;
  let P = null;
  try { P = await perfil(); } catch (e) { console.error(e); }
  document.body.classList.toggle('amb-sessio', !!P);
  document.body.classList.toggle('tancat', !P);
  for (const r of Object.keys(ROLS)) document.body.classList.toggle('rol-' + r, P?.rol === r);
  $$('[data-nav]').forEach(a => { a.hidden = !P?.rol || !(MENU[a.dataset.nav === 'inici' ? '' : a.dataset.nav] || []).includes(P.rol); });
  amagaSeccionsBuides();
  if (P?.rol === 'admin') pintaComptadorErrors(); else posaComptadorErrors(0);
  pintaComptadorJustificacions(P);
  const u = $('[data-usuari]');
  u.hidden = false;
  u.innerHTML = P
    ? `<a class="usuari-nom" href="#/contrasenya" title="${esc(P.usuari)} · Canvia la contrasenya">${esc(P.nom)}${P.rol ? ` <small>${esc(ROLS[P.rol])}</small>` : ''}</a><button class="btn btn-ghost btn-sm" data-surt>Surt</button>`
    : '';
  const b = $('[data-surt]', u);
  if (b) b.onclick = async () => { await surt(); oblidaModel(); oblidaAssistencia(); oblidaConfiguracio(); if (location.hash.replace(/^#\/?/, '')) location.hash = '#/'; else encamina(); };
  return P;
}

async function encamina() {
  let ruta = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (!RUTES[ruta] && ruta !== 'entra' && ruta !== 'contrasenya') ruta = '';
  const vista = RUTES[ruta] || vistaInici;
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === (({ llista: 'llistes', alumnes: 'meu' })[ruta] || ruta || 'inici')));
  document.body.classList.remove('menu-obert');
  document.title = `${TITOLS[ruta] ?? 'Inici'} · Conservatori de Manacor`;
  dades('centre').then(c => { if (c.nomCurt) document.title = `${TITOLS[ruta] ?? 'Inici'} · ${c.nomCurt}`; }).catch(() => {});
  main.onclick = null;
  main.innerHTML = '<p class="muted">Carregant…</p>';
  scrollTo(0, 0);
  try {
    if (ambServidor) {
      const P = await pintaSessio();
      const entra = () => {
        oblidaModel(); oblidaAssistencia(); oblidaConfiguracio(); pintaSessio();
        if (ruta === 'entra') location.hash = '#/'; else encamina();
      };
      if (!P) return vistaEntra(main, entra);
      // Contrasenya provisional: primer n'ha de posar una de seva
      if (P.canvia || ruta === 'contrasenya') return vistaContrasenya(main, P, () => { pintaSessio(); if (ruta === 'contrasenya' || ruta === 'entra') location.hash = '#/'; else encamina(); }, P.canvia);
      if (ruta === 'entra') { location.hash = '#/'; return; }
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
addEventListener('hashchange', encamina);
if (ambServidor) {
  $$('[data-nav]').forEach(a => { a.hidden = true; });
} else {
  document.body.classList.remove('tancat');
  $$('[data-servidor]').forEach(a => { a.hidden = true; });
}
encamina();
dades('esdeveniments').then(d => { $('[data-sync]').textContent = new Date(d.actualitzat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' }); }).catch(() => {});
