import { $, $$, esc, dades, dataLocal, isoDia, MESOS_CURTS, dataLlarga, hora, store, dataCurta } from './util.js';
import { vistaCalendari, carregaEsdeveniments, properes, obreEsdeveniment } from './calendari.js';
import { vistaAlumnat, alumnes, ordinal } from './alumnat.js';
import { vistaDrive, enllacosDrive } from './drive.js';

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

// ---------- Vistes ----------
async function vistaInici() {
  const [centre, ens, grups, esp, cal] = await Promise.all([dades('centre'), dades('ensenyaments'), dades('grups'), dades('especialitats'), carregaEsdeveniments()]);
  let nAlumnesLocals = 0;
  try { nAlumnesLocals = (await alumnes.tots()).filter(a => a.estat !== 'baixa').length; } catch { /* sense IndexedDB */ }
  const avui = isoDia(new Date());
  const periodes = centre.periodesAvaluacio.filter(p => p.curs === centre.curs.nom);
  const actual = periodes.find(p => p.inici <= avui && avui <= p.fi);
  const prop = properes(cal, 7);
  const ocupacio = grups.grups.reduce((s, g) => s + g.alumnes, 0) / grups.grups.reduce((s, g) => s + g.places, 0);
  const max = Math.max(...centre.evolucioAlumnes.map(e => e.alumnes));

  main.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">Curs ${esc(centre.curs.nom)}</span><h1>${esc(centre.nomCurt)}</h1>
      <p>${esc(centre.nom)} · ${esc(centre.titular)}. Dues entitats, ${centre.edificis.length} seus i ${ens.families.length - 1} famílies d'ensenyament.</p></div>
    </div>
    <div class="grid g4" style="margin-bottom:16px">
      <a class="card kpi" href="#/alumnat" style="text-decoration:none;color:inherit"><b>${centre.curs.alumnesActuals}</b><span>alumnes matriculats (Gwido)${nAlumnesLocals ? ` · ${nAlumnesLocals} a la base local` : ''}</span></a>
      <a class="card kpi" href="#/ensenyaments" style="text-decoration:none;color:inherit"><b>53</b><span>programes · ${esp.especialitats.length} especialitats actives</span></a>
      <a class="card kpi" href="#/grups" style="text-decoration:none;color:inherit"><b>${grups.grups.length}</b><span>grups · ${Math.round(ocupacio * 100)}% de places ocupades</span></a>
      <a class="card kpi" href="#/calendari" style="text-decoration:none;color:inherit"><b>${cal.tots.filter(e => e.curs === centre.curs.nom).length}</b><span>activitats al calendari d'aquest curs</span></a>
    </div>
    <div class="grid g2" style="align-items:start">
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><h2>Properes activitats</h2><a href="#/calendari">Calendari complet →</a></div>
        ${prop.length ? `<ul class="list">${prop.map(e => {
          const d = dataLocal(e.inici);
          return `<li data-ev="${e.id}" style="cursor:pointer">
            <span class="date-box"><b>${d.getDate()}</b><small>${MESOS_CURTS[d.getMonth()]}</small></span>
            <span style="min-width:0"><strong>${esc(e.titol)}</strong><br><small>${e.totElDia ? 'Tot el dia' : hora(e.inici)}${e.lloc ? ' · ' + esc(e.lloc) : ''}</small></span>
            <span class="tag" style="margin-left:auto;flex:none">${esc(e.categoriaNom)}</span></li>`;
        }).join('')}</ul>` : '<p class="muted">No hi ha activitats properes.</p>'}
      </section>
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
          <svg class="chart" viewBox="0 0 400 150" role="img" aria-label="Alumnes per curs, de ${centre.evolucioAlumnes[0].curs} a ${centre.evolucioAlumnes.at(-1).curs}">
            ${centre.evolucioAlumnes.map((e, i, a) => {
              const w = 400 / a.length, h = (e.alumnes / max) * 100, x = i * w + 6;
              return `<rect class="b ${i < a.length - 1 ? 'dim' : ''}" x="${x}" y="${120 - h}" width="${w - 12}" height="${h}" rx="3"><title>${e.curs}: ${e.alumnes} alumnes</title></rect>
                <text x="${x + (w - 12) / 2}" y="${114 - h}" text-anchor="middle">${e.alumnes}</text>
                <text x="${x + (w - 12) / 2}" y="138" text-anchor="middle">${e.curs.slice(2, 4)}-${e.curs.slice(7)}</text>`;
            }).join('')}
          </svg>
        </div>
        <div class="card"><h2>Accés directe</h2>
          <div class="toolbar" style="margin:0">
            <a class="btn btn-ghost btn-sm" href="https://conservatoridemanacor.gwido.cat/" target="_blank" rel="noopener">Gwido ↗</a>
            <a class="btn btn-ghost btn-sm" href="https://www3.caib.es/xestibback" target="_blank" rel="noopener">GestIB ↗</a>
            ${enllacosDrive(['arrel', 'centre', 'programacions', 'avaluacio'])}
          </div></div>
      </section>
    </div>`;
  main.onclick = e => { const li = e.target.closest('[data-ev]'); if (li) obreEsdeveniment(cal.tots.find(x => String(x.id) === li.dataset.ev), cal, vistaInici); };
}

async function vistaEnsenyaments() {
  const ens = await dades('ensenyaments');
  const curs = (fam, n) => {
    const it = Object.entries(fam.itineraris || {}).filter(([, v]) => v[n] != null);
    const preu = fam.preusPerCurs?.[n] || fam.preu;
    return `<div class="curs"><h4>${ordinal(n)} curs ${preu ? `<small class="muted">· ${preu}</small>` : ''}</h4>
      <ul>${fam.plaEstudis[n].map(a => `<li>${esc(a)}</li>`).join('')}</ul>
      ${it.length ? `<p style="margin:8px 0 0;font-size:.8rem">${it.map(([k, v]) => `<span class="tag">${esc(k.toLowerCase())}: ${v[n]}</span>`).join(' ')}</p>` : ''}</div>`;
  };
  const total = f => f.programes ? f.programes.reduce((s, p) => s + (p.alumnes || 0), 0)
    : Object.values(f.itineraris || {}).reduce((s, o) => s + Object.values(o).reduce((a, b) => a + b, 0), 0);

  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Estudis</span><h1>Ensenyaments i programes</h1>
      <p>Com està organitzat el centre per dins: cada família d'ensenyament, els seus cursos, l'itinerari i les assignatures de cada curs, amb el nombre d'alumnes i el preu. Extret de l'estructura de programes i apartats del Gwido.</p></div>
      ${enllacosDrive(['programacions'])}</div>
    <div class="grid g4" style="margin-bottom:16px">
      ${ens.families.filter(f => f.clau !== 'acces').map(f => `<a class="card kpi" href="#/ensenyaments" data-salta="${f.clau}" style="text-decoration:none;color:inherit"><b>${total(f)}</b><span>${esc(f.nom)}</span></a>`).join('')}
    </div>
    <div class="stack">
      ${ens.families.map(f => `
        <details class="card" id="f-${f.clau}" ${f.reglat && f.plaEstudis ? 'open' : ''}>
          <summary><span>${esc(f.nom)} <span class="tag ${f.reglat ? 'accent' : ''}">${f.reglat ? 'reglat' : 'no reglat'}</span> <small class="muted">· ${esc(f.entitat)}</small></span></summary>
          <p>${esc(f.descripcio)}</p>
          ${f.plaEstudis ? `<div class="cursos">${Object.keys(f.plaEstudis).map(n => curs(f, n)).join('')}</div>
            ${f.segonaEspecialitat ? `<p class="muted" style="margin-top:10px;font-size:.85rem">Segona especialitat: ${f.segonaEspecialitat}. Cada assignatura té també les variants «SAC» i «PENDENT» al Gwido.</p>` : ''}` : ''}
          ${f.programes ? f.programes.map(p => `
            <h3 style="margin-top:14px">${esc(p.nom)} ${p.edat ? `<small class="muted">· ${esc(p.edat)}</small>` : ''} <span class="tag">${p.alumnes} alumnes</span> ${p.preu ? `<span class="tag">${esc(p.preu)}</span>` : ''}</h3>
            <div class="table-wrap"><table><tbody>${p.assignatures.map(a => `<tr><td>${esc(a.nom)}${a.obligatoria ? ' <span class="tag accent">obligatòria</span>' : ''}</td><td class="num">${a.alumnes != null ? a.alumnes + ' al.' : ''}</td><td class="num">${esc(a.preu || '')}</td></tr>`).join('')}</tbody></table></div>`).join('') : ''}
        </details>`).join('')}
      <div class="card"><h2>Com classifica el Gwido els programes</h2>
        <div class="grid g3">${ens.sistemesClassificacio.map(s => `<div><h3>${esc(s.nom)}</h3><ul style="margin:0;padding-left:18px;color:var(--ink-2)">${s.tipus.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`).join('')}</div>
        <p class="note" style="margin-top:12px"><strong>SAC</strong>: ${esc(ens.variants.SAC)}</p>
      </div>
    </div>`;
  main.onclick = e => { const a = e.target.closest('[data-salta]'); if (a) { e.preventDefault(); const d = $('#f-' + a.dataset.salta); d.open = true; d.scrollIntoView({ behavior: 'smooth' }); } };
}

async function vistaGrups() {
  const { grups, font } = await dades('grups');
  const fams = [...new Set(grups.map(g => g.familia))];
  let fam = '', nomesAgr = false;
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Organització</span><h1>Grups i agrupacions</h1>
      <p>Tots els grups del curs amb la seva ocupació. Les agrupacions (bandes, orquestres, corals, ensembles) són el cor de l'activitat de concerts.</p></div>
      ${enllacosDrive(['agrupacions'])}</div>
    <div class="toolbar">
      <div class="chips">${['', ...fams].map(f => `<button class="chip" data-fam="${f}" aria-pressed="${f === ''}">${f || 'Tots'}</button>`).join('')}</div>
      <label class="chip"><input type="checkbox" data-agr> Només agrupacions</label>
    </div>
    <div data-t></div><p class="muted" style="font-size:.8rem;margin-top:10px">${esc(font)}</p>`;
  const pinta = () => {
    const v = grups.filter(g => (!fam || g.familia === fam) && (!nomesAgr || g.agrupacio));
    const al = v.reduce((s, g) => s + g.alumnes, 0), pl = v.reduce((s, g) => s + g.places, 0);
    $('[data-t]', main).innerHTML = `<p class="muted">${v.length} grups · ${al} places ocupades de ${pl}</p>
      <div class="table-wrap"><table><thead><tr><th>Grup</th><th>Família</th><th class="num">Alumnes</th><th class="num">Places</th><th style="width:30%">Ocupació</th></tr></thead><tbody>
      ${v.map(g => { const p = g.alumnes / g.places; return `<tr><td>${esc(g.nom)} ${g.agrupacio ? '<span class="tag accent">agrupació</span>' : ''}</td><td>${esc(g.familia)}</td><td class="num">${g.alumnes}</td><td class="num">${g.places}</td><td><div class="bar ${p >= 1 ? 'full' : ''}" title="${Math.round(p * 100)}%"><i style="width:${Math.min(100, p * 100)}%"></i></div></td></tr>`; }).join('')}
      </tbody></table></div>`;
  };
  $$('[data-fam]', main).forEach(b => b.onclick = () => { fam = b.dataset.fam; $$('[data-fam]', main).forEach(x => x.setAttribute('aria-pressed', x === b)); pinta(); });
  $('[data-agr]', main).onchange = e => { nomesAgr = e.target.checked; pinta(); };
  pinta();
}

async function vistaProfessorat() {
  const [esp, cal, centre] = await Promise.all([dades('especialitats'), dades('esdeveniments'), dades('centre')]);
  const per = {};
  for (const e of esp.especialitats) (per[e.departament] ||= []).push(e);
  const profs = cal.professoratDetectat;
  const normEsp = s => s.toLowerCase().replace('flauta', 'flauta travessera').replace('travessera travessera', 'travessera');
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Equip docent</span><h1>Professorat i especialitats</h1>
      <p>Especialitats actives agrupades per departament, amb l'alumnat de cada una, i el professorat d'instrument detectat a les reunions d'horaris del curs ${esc(profs.curs || '')}.</p></div>
      ${enllacosDrive(['professorat', 'programacions'])}</div>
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
}

async function vistaCentre() {
  const c = await dades('centre');
  main.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Arquitectura del centre</span><h1>Centre i espais</h1>
      <p>Les entitats, les seus i els espais, com s'avalua i quins mòduls del Gwido es fan servir per a cada cosa.</p></div>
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
const RUTES = { '': vistaInici, calendari: vistaCalendari, alumnat: vistaAlumnat, ensenyaments: vistaEnsenyaments, grups: vistaGrups, professorat: vistaProfessorat, centre: vistaCentre, drive: vistaDrive };
const TITOLS = { '': 'Inici', calendari: 'Calendari', alumnat: 'Alumnat', ensenyaments: 'Ensenyaments', grups: 'Grups', professorat: 'Professorat', centre: 'Centre', drive: 'Drive' };

async function encamina() {
  const ruta = location.hash.replace(/^#\/?/, '').split('/')[0];
  const vista = RUTES[ruta] || vistaInici;
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === (ruta || 'inici')));
  document.body.classList.remove('menu-obert');
  document.title = `${TITOLS[ruta] ?? 'Inici'} · Conservatori de Manacor`;
  main.onclick = null;
  main.innerHTML = '<p class="muted">Carregant…</p>';
  scrollTo(0, 0);
  try { await vista(main); }
  catch (e) {
    console.error(e);
    main.innerHTML = `<div class="card empty"><h2>No s'ha pogut carregar</h2><p>${esc(e.message)}</p><p class="muted">Si heu obert el fitxer directament, cal servir-lo: <code>python3 -m http.server</code></p></div>`;
  }
  main.focus({ preventScroll: true });
}
addEventListener('hashchange', encamina);
encamina();
dades('esdeveniments').then(d => { $('[data-sync]').textContent = new Date(d.actualitzat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' }); }).catch(() => {});
