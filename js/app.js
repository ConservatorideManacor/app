import { nomItinerari, nomGrup, ORDRE_PROGRAMES, fitxa } from './util.js';
import { $, $$, esc, dades, dataLocal, isoDia, MESOS_CURTS, dataLlarga, hora, store, dataCurta, confirma, modal } from './util.js';
import { vistaCalendari, carregaEsdeveniments, properes, obreEsdeveniment } from './calendari.js';
import { vistaAlumnat, alumnes, ordinal } from './alumnat.js';
import { vistaDrive, enllacosDrive } from './drive.js';
import { vistaHoraris, carregaModel, actiu } from './horaris.js';
import { vistaMeu, vistaAvui, vistaLlista, vistaLlistes, vistaAssistencia, oblidaAssistencia, vistaMeusAlumnes, iniciPersonal, nivellsCurs } from './assistencia.js';
import { oblidaModel } from './horaris.js';
import { ambServidor, perfil, surt, directoriProfessorat } from './servidor.js';
import { vistaEntra, vistaSenseAcces, vistaUsuaris, vistaContrasenya, ROLS } from './usuaris.js';
import { vistaDirectori, vistaTutors } from './directori.js';
import { vistaRevisio, comptaErrors, posaComptadorErrors, resumErrors, oblidaResumErrors } from './revisio.js';
import { iniciaCerca } from './cerca.js';
import { vistaConfiguracio, oblidaConfiguracio, canvisPendents, descartaCanvis } from './configuracio.js';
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
  const [centre, grups, esp, cal, ens] = await Promise.all([dades('centre'), dades('grups'), dades('especialitats'), carregaEsdeveniments(), dades('ensenyaments')]);
  const nProgrames = ens.families.reduce((s, f) => s + (f.programes || []).filter(p => !p.inactiu).length + Object.values(f.plans || {}).reduce((t, cs) => t + Object.keys(cs).length, 0), 0);
  let nAlumnesLocals = 0;
  try { nAlumnesLocals = (await alumnes.tots()).filter(a => a.estat !== 'baixa').length; } catch { /* sense IndexedDB */ }
  const avui = isoDia(new Date());
  const dema = isoDia(new Date(Date.now() + 864e5));
  const periodes = centre.periodesAvaluacio.filter(p => p.curs === centre.curs.nom);
  const actual = periodes.find(p => p.inici <= avui && avui <= p.fi);
  const ocupacio = grups.grups.reduce((s, g) => s + g.alumnes, 0) / grups.grups.reduce((s, g) => s + g.places, 0);
  const max = Math.max(...centre.evolucioAlumnes.map(e => e.alumnes));
  const admin = !ambServidor || P?.rol === 'admin';

  // Horaris, errors de dades i justificacions: els mateixos números que les seves pàgines
  const [M, R, A] = await Promise.all([
    carregaModel().catch(() => null),
    admin ? resumErrors().catch(e => { console.error(e); return null; }) : null,
    carregaAssistencia().catch(() => null),
  ]);
  const nErr = clau => R?.comps.find(c => c.clau === clau)?.n ?? 0;
  const festaAvui = M?.noLectius.get(avui);
  const diaSetmana = (new Date().getDay() + 6) % 7;
  const nAvui = M && !festaAvui ? M.sessions.filter(x => x.tipus === 'l' && x.dia === diaSetmana && actiu(x, avui, M)).length : null;
  const plens = M ? Object.values(M.grups).filter(g => g.permanent && g.places && (g.membres || []).length >= g.places).length : null;
  const nJustif = A ? justificacionsPendents(A).length : null;
  const plural = (n, u, p) => n === 1 ? u : p;

  const kpi = (href, to, etiqueta, valor, sub) => `<a class="card kpi kpi-t" href="${href}"><span class="kpi-l"><i class="dot" style="--c:var(--${to})"></i>${etiqueta}</span><b>${valor}</b><small>${sub}</small></a>`;
  const kpis = [
    kpi('#/avui', 'ink-3', 'Classes avui', nAvui ?? '—', festaAvui ? `No hi ha classe: ${esc(festaAvui)}` : nAvui == null ? 'Falten els horaris del Gwido' : nAvui ? 'Al centre, totes les aules' : 'Avui no hi ha classes'),
    admin && R ? kpi('#/revisio', nErr('solapaments') ? 'k-avis' : 'ok', 'Solapaments', nErr('solapaments'), 'Aula, professor o alumne') : '',
    M ? kpi('#/grups', plens ? 'k-mig' : 'ok', 'Grups plens', plens, 'Sense places lliures') : '',
    nJustif != null ? kpi('#/absencies', nJustif ? 'accent' : 'ok', 'Faltes per justificar', nJustif, nJustif ? `${plural(nJustif, 'Justificació', 'Justificacions')} de les famílies per revisar` : 'Cap justificació pendent') : '',
  ].filter(Boolean);

  // Activitats d'avui i dels propers dies, agrupades per dia i amb el color del tipus
  const evs = properes(cal, 60);
  const perDia = [];
  for (const e of evs) {
    const d = e.inici.slice(0, 10) < avui ? avui : e.inici.slice(0, 10);
    let g = perDia.find(x => x.d === d);
    if (!g) { if (perDia.length >= 3 || perDia.reduce((n, x) => n + x.l.length, 0) >= 9) break; perDia.push(g = { d, l: [] }); }
    g.l.push(e);
  }
  const nomDia = d => d === avui ? 'Avui' : d === dema ? 'Demà' : dataLlarga(d).replace(/ de \d{4}$/, '');
  const filaEv = e => `<li data-ev="${esc(e.id)}" tabindex="0" class="ev-fila cat-ev-${esc(e.categoria || 'altres')}">
      ${e.totElDia || e.inici.slice(0, 10) < avui ? '<span class="ev-h tot">Tot el dia</span>' : `<span class="ev-h">${hora(e.inici)}</span>`}<i class="ev-barra"></i>
      <span class="ev-t" title="${esc(e.categoriaNom || 'Altres')}"><strong>${esc(e.titol)}</strong>${e.lloc ? `<small>${esc(e.lloc.replace(/, Manacor$/, ''))}</small>` : ''}</span></li>`;

  // Per revisar: les comprovacions de «Errors de dades» que tenen alguna cosa, de més a menys
  const ambErr = R ? R.comps.filter(c => c.n).sort((a, b) => b.n - a.n) : [];
  // Alerta primerenca: alumnat amb un 10% o més de faltes (detall a Informes)
  const niv = admin && A?.controls?.length ? nivellsCurs(A) : null;
  const nRisc = niv ? niv.greu + niv.risc : 0;
  const filaRisc = nRisc ? `<li><a href="#/assistencia"><b class="n-avis">${nRisc}</b><span>Alumnes en risc d'absentisme${niv.greu ? ` <small class="muted">· ${niv.greu} greu${niv.greu === 1 ? '' : 's'}</small>` : ''}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a></li>` : '';
  const revisa = !admin ? '' : `<section class="card"><div class="card-cap"><h2>Per revisar</h2>${R ? `<a href="#/revisio">Errors de dades →</a>` : ''}</div>
    ${!R ? `<p class="muted">Copiau els horaris del Gwido per veure-hi solapaments, grups sense horari, classes sense aula…</p><a class="btn btn-ghost btn-sm" href="#/horaris">Horaris i aules</a>`
      : ambErr.length || filaRisc ? `<ul class="revisa-files">${filaRisc}${ambErr.slice(0, filaRisc ? 5 : 6).map(c => `<li><a href="#/revisio"><b class="n-avis">${c.n}</b><span>${esc(c.titol)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a></li>`).join('')}</ul>
        ${ambErr.length > 6 ? `<p class="muted" style="margin:8px 0 0">i ${ambErr.length - 6} comprovacions més amb errors · <a href="#/revisio">${R.total} en total</a></p>` : ''}`
      : '<p class="muted" style="margin:0">Tot correcte: cap error de dades.</p>'}</section>`;

  const accio = (href, txt, ico, ext) => `<a class="accio" href="${href}"${ext ? ' target="_blank" rel="noopener"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ico}"/></svg><span>${txt}</span></a>`;
  const accions = [
    accio('#/avui', 'Passa llista', 'M8 3v3M16 3v3M4 7h16v13H4zM8.5 14l2.5 2.5 5-5'),
    admin ? accio('#/alumnat', 'Alumnat', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6') : accio('#/meu', 'El meu horari', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2'),
    admin ? accio('#/assistencia', 'Informes', 'M4 20V10M10 20V4M16 20v-7M21 20H3') : accio('#/llistes', 'Assistència', 'M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11'),
    accio('#/absencies', 'Justificacions', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M10 13l4 4M14 13l-4 4'),
    admin ? accio('#/horaris/lliures', 'Aules lliures', 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6') : accio('#/grups', 'Grups', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'),
    accio('https://conservatoridemanacor.gwido.cat/', 'Obre el Gwido', 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', true),
  ];

  const nomP = (P?.nom || '').split(' ')[0];
  const h = new Date().getHours();
  main.innerHTML = `
    <div class="page-head tauler-cap">
      <div><span class="eyebrow">${dataLlarga(avui)} · Curs ${esc(centre.curs.nom)}${actual ? ` · ${esc(actual.nom)} fins al ${dataCurta(actual.fi)}` : ''}</span>
      <h1>${h < 14 ? 'Bon dia' : h < 21 ? 'Bon horabaixa' : 'Bona nit'}${nomP ? ', ' + esc(nomP) : ''}</h1></div>
      <a class="btn hide-sm" href="#/avui">Passa llista</a>
    </div>
    <a class="btn btn-passa" href="#/avui">Passa llista</a>
    ${kpis.length ? `<div class="kpis-tauler">${kpis.join('')}</div>` : ''}
    <div class="tauler">
      <section class="card">
        <div class="card-cap"><h2>Properes activitats</h2><a href="#/calendari">Obre el calendari →</a></div>
        ${perDia.length ? perDia.map(g => `<h3 class="dia-cap">${nomDia(g.d)}</h3><ul class="ev-llista">${g.l.map(filaEv).join('')}</ul>`).join('') : '<p class="muted">No hi ha activitats properes.</p>'}
      </section>
      <div class="stack">
        ${revisa}
        <section class="card"><h2>Accions ràpides</h2><div class="accions">${accions.join('')}</div></section>
      </div>
    </div>
    <details class="xifres"><summary>Xifres del curs i accessos directes</summary>
    <div class="grid g4" style="margin:12px 0 16px">
      <a class="card kpi" href="#/alumnat" style="text-decoration:none;color:inherit"><b>${centre.curs.alumnesActuals}</b><span>alumnes matriculats (Gwido)${nAlumnesLocals ? ` · ${nAlumnesLocals} a la base local` : ''}</span></a>
      <a class="card kpi" href="#/ensenyaments" style="text-decoration:none;color:inherit"><b>${nProgrames}</b><span>programes i cursos · ${esp.especialitats.length} especialitats actives</span></a>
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
      </section>
      <div class="card"><h2>Accés directe</h2>
        <div class="toolbar" style="margin:0">
          <a class="btn btn-ghost btn-sm" href="https://conservatoridemanacor.gwido.cat/" target="_blank" rel="noopener">Gwido ↗</a>
          <a class="btn btn-ghost btn-sm" href="https://www3.caib.es/xestibback" target="_blank" rel="noopener">GestIB ↗</a>
          ${enllacosDrive(['arrel', 'centre', 'programacions', 'avaluacio'])}
        </div></div>
    </div></details>`;
  const obre = li => obreEsdeveniment(cal.tots.find(x => String(x.id) === li.dataset.ev), cal, vistaInici);
  main.onclick = e => { const li = e.target.closest('[data-ev]'); if (li) obre(li); };
  main.onkeydown = e => { const li = e.target.closest('[data-ev]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); obre(li); } };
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
      <p>Programes, itineraris, cursos i assignatures, amb alumnes i preu.</p></div>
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
            <h3 style="margin-top:14px">${esc(p.nom)} ${p.edat ? `<small class="muted">· ${esc(p.edat)}</small>` : ''} ${p.alumnes != null ? `<span class="tag">${p.alumnes} alumnes</span>` : ''} ${p.inactiu ? '<span class="tag">aquest curs no s\'oferta</span>' : ''} ${p.preu ? `<span class="tag">${esc(p.preu)}</span>` : ''}</h3>
            ${p.nivells || p.estils ? `<p class="muted" style="margin:0 0 8px;font-size:.85rem">${p.nivells ? 'Nivells: ' + Object.values(p.nivells).map(esc).join(' · ') : ''}${p.nivells && p.estils ? ' — ' : ''}${p.estils ? 'Estils: ' + p.estils.map(esc).join(' · ') : ''}</p>` : ''}
            <div class="table-wrap"><table><tbody>${(p.apartats || []).map(a => `<tr><td>${esc(a.nom)}${a.obligatori ? ' <span class="tag accent">obligatòria</span>' : ''}</td><td class="num">${a.preu ? euros(a.preu) : ''}</td></tr>`).join('')}</tbody></table></div>`).join('') : ''}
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
    return { prof: t ? fitxa('professor', t.id, t.complet || t.nom) : esc(x.titular || ''), quan: x.sessions.map(s => `${DC[s.dia]} ${hm(s.ini)}${M.espais[s.espaiId] ? ' · ' + fitxa('espai', s.espaiId, M.espais[s.espaiId].nom) : ''}`).join('<br>') };
  };
  const fams = [...new Set(grups.map(g => g.familia))];
  let fam = '', curs = '', nomesAgr = false;
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Organització</span><h1>Grups i agrupacions</h1>
      <p>Professor, horari, aula i places de cada grup.</p></div>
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
    for (const g of v) (per[nomGrup(g).programa] ||= []).push(g);
    return Object.entries(per).sort(([a], [b]) => (ORDRE_PROGRAMES.indexOf(a) + 1 || 99) - (ORDRE_PROGRAMES.indexOf(b) + 1 || 99))
      .map(([p, l]) => [p, l.sort((x, y) => nomGrup(x).nom.localeCompare(nomGrup(y).nom, 'ca', { numeric: true }))]);
  };
  const pinta = () => {
    const v = grups.filter(g => (!fam || g.familia === fam) && (!curs || g.cursos.includes(curs)) && (!nomesAgr || g.agrupacio));
    const al = v.reduce((s, g) => s + g.alumnes, 0), pl = v.reduce((s, g) => s + g.places, 0);
    $('[data-t]', main).innerHTML = `<p class="muted">${v.length} grups · ${al} places ocupades de ${pl}</p>
      <div class="table-wrap"><table><thead><tr><th>Grup</th><th>Curs</th>${M ? '<th>Professor/a</th><th>Horari i aula</th>' : ''}<th class="num">Alumnes</th><th class="num">Places</th><th style="width:28%">Ocupació</th></tr></thead><tbody>
      ${perPrograma(v).map(([prog, l]) => `<tr class="programa-fila"><th colspan="${M ? 7 : 5}">${esc(prog)} <small class="muted">${l.length} grup${l.length === 1 ? '' : 's'}</small></th></tr>` + l.map(g => { const p = g.alumnes / g.places; return `<tr><td title="${esc(g.nom)}"><a href="#/horaris/grup/${encodeURIComponent(g.id)}">${esc(nomGrup(g).nom)}</a> ${g.agrupacio ? '<span class="tag accent">agrupació</span>' : ''}</td><td>${g.cursos.map(c => g.familia === 'Sensibilització' ? c + ' anys' : ordinal(c)).join(', ') || '<span class="muted">—</span>'}</td>${M ? (d => `<td>${d.prof}</td><td><small>${d.quan || '<span class="muted">—</span>'}</small></td>`)(detall(g)) : ''}<td class="num">${g.alumnes}</td><td class="num">${g.places}</td><td><div class="bar ${p >= 1 ? 'full' : p >= .85 ? 'quasi' : p < .5 ? 'baixa' : 'be'}" title="${Math.round(p * 100)}% · ${g.places > g.alumnes ? `${g.places - g.alumnes} places lliures` : 'ple'}"><i style="width:${Math.min(100, p * 100)}%"></i></div></td></tr>`; }).join('')).join('')}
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
  const veuHoraris = !ambServidor || P?.rol === 'admin' || P?.rol === 'professor';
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
      <p>Especialitats per departament i professorat d'instrument.</p></div>
      ${enllacosDrive(['professorat', 'programacions'])}</div>
    ${llista}
    <div class="grid g2" style="align-items:start">
      <div class="stack">${Object.entries(per).map(([dep, l]) => `
        <section class="card"><h2>${esc(esp.departaments[dep])}</h2>
          <div class="table-wrap"><table><tbody>${l.sort((a, b) => b.alumnes - a.alumnes).map(e => {
            const qui = profs.professors.filter(p => p.especialitats.some(x => normEsp(x).includes(e.nom.toLowerCase()) || e.nom.toLowerCase().includes(normEsp(x).split('/')[0])));
            return `<tr><td><strong>${esc(e.nom)}</strong>${qui.length ? `<br><small>${qui.map(p => esc(p.nom)).join(' · ')}</small>` : ''}</td><td class="num">${e.alumnes ? e.alumnes + ' al.' : '<small class="muted">sense alumnes</small>'}</td></tr>`;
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
      <p>Entitats, seus, espais i avaluació. L'ocupació de les aules és a <a href="#/horaris">Horaris i aules</a>.</p></div>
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
const RUTES = { '': vistaInici, calendari: vistaCalendari, alumnat: vistaAlumnat, ensenyaments: vistaEnsenyaments, grups: vistaGrups, professorat: vistaProfessorat, centre: vistaCentre, drive: vistaDrive, horaris: vistaHoraris, meu: vistaMeu, avui: vistaAvui, alumnes: vistaMeusAlumnes, tutors: vistaTutors, llista: vistaLlista, llistes: vistaLlistes, assistencia: vistaAssistencia, usuaris: vistaUsuaris, directori: vistaDirectori, revisio: vistaRevisio, configuracio: vistaConfiguracio };
const TITOLS = { '': 'Inici', calendari: 'Calendari', alumnat: 'Alumnat i matrícula', ensenyaments: 'Ensenyaments i preus', grups: 'Grups', professorat: 'Professorat', centre: 'Seus i espais', drive: 'Documents', horaris: 'Horaris i aules', meu: 'El meu horari', avui: 'Avui', alumnes: 'Els meus alumnes', tutors: 'Tutors', llista: 'Passa llista', llistes: 'Assistència', assistencia: 'Informes d\'assistència', usuaris: 'Accessos a l\'app', directori: 'Telèfons i dades', revisio: 'Errors de dades', configuracio: 'Configuració', entra: 'Entra', contrasenya: 'Contrasenya' };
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
  if (b) b.onclick = async () => { await surt(); oblidaModel(); oblidaResumErrors(); oblidaAssistencia(); oblidaConfiguracio(); if (location.hash.replace(/^#\/?/, '')) location.hash = '#/'; else encamina(); };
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
  main.onclick = null; main.onkeydown = null;
  main.innerHTML = '<div class="carregant" aria-busy="true" aria-label="Carregant"><i class="sk sk-t"></i><i class="sk sk-l"></i><div class="sk-graella"><i class="sk sk-c"></i><i class="sk sk-c"></i><i class="sk sk-c"></i></div><i class="sk sk-b"></i></div>';
  scrollTo(0, 0);
  try {
    if (ambServidor) {
      const P = await pintaSessio();
      const entra = () => {
        oblidaModel(); oblidaResumErrors(); oblidaAssistencia(); oblidaConfiguracio(); pintaSessio();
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
// Si es surt de Configuració amb canvis sense desar, es demana abans
let hashActual = location.hash;
addEventListener('hashchange', async () => {
  const nou = location.hash;
  if (canvisPendents(nou) && hashActual.startsWith('#/configuracio') && nou !== hashActual) {
    history.replaceState(null, '', hashActual);
    if (!await confirma('Hi ha canvis a la configuració que encara no heu desat. Si sortiu ara, es perdran.', { ok: 'Surt sense desar', cancel: 'Continua editant', perill: true })) return;
    descartaCanvis();
    history.replaceState(null, '', nou);
  }
  hashActual = nou;
  encamina();
});
if (ambServidor) {
  $$('[data-nav]').forEach(a => { a.hidden = true; });
} else {
  document.body.classList.remove('tancat');
  $$('[data-servidor]').forEach(a => { a.hidden = true; });
}
encamina();
iniciaCerca();
dades('esdeveniments').then(d => { $('[data-sync]').textContent = new Date(d.actualitzat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' }); }).catch(() => {});

// Alumnat i famílies: en clicar un professor, el seu correu del centre (l'única dada que en veuen)
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-prof-info]');
  if (!b) return;
  e.preventDefault();
  const p = (await directoriProfessorat().catch(() => [])).find(x => x.id === b.dataset.profInfo);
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
