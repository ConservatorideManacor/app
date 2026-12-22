import { $, $$, esc, MESOS, MESOS_CURTS, DIES, dades, dataLocal, isoDia, hora, dataLlarga, de, modal, descarrega, copia, toast, normalitza, store, urlBase, confirma, avisa, quadreBloc } from './util.js';
import { generaICS, enllacGoogle, subscripcioGoogle } from './ics.js';
import { ambServidor, perfil, esdevenimentsServidor } from './servidor.js';
// Amb servidor, només l'equip directiu copia els calendaris del Gwido
const potCopiar = () => !ambServidor || document.body.classList.contains('rol-admin');
import { carregaTot, importaCopia, copiaLocal, google, codiMarcador, cursDe, CALENDARIS, NOMS_ETIQUETES_BASE } from './calendaris.js';
import { configurat, connectat, obteToken } from './google.js';

const estat = {
  vista: store.get('cal.vista2', 'agenda'), // la llista a partir d'avui; «cal.vista» era la d'abans, que obria el mes
  abans: 0, despres: 1, // Llista: quants trams de 30 dies es veuen cap enrere i cap endavant
  filtres: false,
  mes: null,
  ref: null, // dia de referència de les vistes Setmana i Dia
  ocults: store.get('cal.ocults', []), // calendaris desmarcats
  modeSetmana: store.get('cal.modeSetmana', 'llista'), // Setmana: «llista» (estil Gwido) o «hores» (graella)
  tipus: '',
  cerca: '',
  curs: 'tots',
};

// Activitats pròpies (no són al Gwido): es guarden en aquest navegador
const propis = () => store.get('cal.propis', []);
const PROPI = { clau: 'propi', nom: 'Les meves activitats', color: '#5b5bd6', origen: 'aquest navegador' };

export async function carregaEsdeveniments() {
  const d = await carregaTot({ ambGoogle: true });
  const meus = propis().map(e => ({ ...e, propi: true, cal: 'propi', categoriaNom: PROPI.nom }));
  const gcal = store.get('cal.gcal', {});
  d.calendaris.forEach(c => { c.gcalId ||= gcal[c.clau]; });
  if (meus.length) d.calendaris.push({ ...PROPI, n: meus.length });
  const tots = [...d.esdeveniments, ...meus].sort((a, b) => a.inici.localeCompare(b.inici));
  return { ...d, tots };
}

let colors = {};
const colorEv = e => colors[e.cal] || '#8b8d98';

// El mateix acte pot ser a més d'un calendari del Gwido: surt una sola vegada, amb totes les etiquetes
export function senseRepetits(llista) {
  const vists = new Map();
  for (const e of llista) {
    const k = [normalitza(e.titol).trim(), e.inici, e.fi].join('|'), ja = vists.get(k);
    if (!ja) vists.set(k, { ...e, cals: [e.cal] });
    else { if (!ja.cals.includes(e.cal)) ja.cals.push(e.cal); ja.lloc ||= e.lloc; }
  }
  return [...vists.values()];
}

function filtrats(d) {
  const q = normalitza(estat.cerca);
  return senseRepetits(d.tots.filter(e => !estat.ocults.includes(e.cal)
    && (!estat.tipus || e.cal !== '2' || e.categoria === estat.tipus)
    && (estat.curs === 'tots' || e.curs === estat.curs)
    && (!q || normalitza(e.titol + ' ' + e.lloc + ' ' + e.descripcio).includes(q))));
}

// Un esdeveniment "toca" el dia si hi comença o hi continua (fi exclusiva als de tot el dia)
function tocaDia(e, dia) {
  const ini = e.inici.slice(0, 10);
  let fi = e.fi.slice(0, 10);
  if (e.totElDia && fi > ini) fi = isoDia(new Date(dataLocal(fi).getTime() - 864e5));
  return ini <= dia && dia <= fi;
}

export async function vistaCalendari(main) {
  const d = await carregaEsdeveniments();
  colors = Object.fromEntries(d.calendaris.map(c => [c.clau, c.color]));
  if (!estat.mes) { const a = new Date(); estat.mes = new Date(a.getFullYear(), a.getMonth(), 1); }
  if (!estat.ref) { const a = new Date(); estat.ref = new Date(a.getFullYear(), a.getMonth(), a.getDate()); }
  if (estat.anyCurs == null) estat.anyCurs = Number(cursDe(isoDia(new Date())).slice(0, 4));
  d.periodes = (await dades('centre').catch(() => null))?.periodesAvaluacio || [];
  const cursos = [...new Set(d.tots.map(e => e.curs))].sort().reverse();
  const base = urlBase();
  const refresca = () => vistaCalendari(main);
  const visibles = () => d.calendaris.filter(c => !estat.ocults.includes(c.clau)).length;

  main.innerHTML = `
    <div class="page-head"><div><h1>Calendari</h1><p data-sub></p></div>
      <div class="hg-accions"><button class="btn" data-nou>+ Afegeix una activitat</button></div></div>
    <div class="cal-barra">
      <div class="seg" role="group" aria-label="Com es veu">
        ${[['agenda', 'Llista'], ['dia', 'Dia'], ['setmana', 'Setmana'], ['mes', 'Mes'], ['any', 'Curs']].map(([k, n]) => `<button data-vista="${k}" aria-pressed="${estat.vista === k}">${n}</button>`).join('')}
      </div>
      <button class="btn btn-ghost" data-abans hidden>Veure dies anteriors</button>
    </div>
    <details class="card cal-filtres" ${estat.filtres ? 'open' : ''}><summary><strong>Filtres</strong><span data-comptador></span></summary>
      <div class="cal-filtres-cos">
        <div class="filtres-camps">
          <label>Cerca una activitat<input type="search" value="${esc(estat.cerca)}" data-cerca></label>
          <label>Tipus d'activitat<select data-tipus><option value="">Tots</option>
            ${d.categories.map(c => `<option value="${c.clau}" ${estat.tipus === c.clau ? 'selected' : ''}>${c.nom}</option>`).join('')}</select></label>
          <label>Curs<select data-curs><option value="tots">Tots</option>${cursos.map(c => `<option ${c === estat.curs ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        </div>
        <div class="cal-side-tots"><strong>Calendaris</strong> <button class="link" data-tots="1">Tots</button> <button class="link" data-tots="0">Cap</button></div>
        <ul class="cal-list">
          ${d.calendaris.map(c => `<li>
            <label><input type="checkbox" data-cal="${c.clau}" ${estat.ocults.includes(c.clau) ? '' : 'checked'} style="--c:${c.color}"><span>${esc(c.nom)}</span></label>
            ${c.clau !== 'propi' ? `<button class="icon-btn icon-sm" data-comparteix="${c.clau}" title="Comparteix «${esc(c.nom)}»" aria-label="Comparteix ${esc(c.nom)}"><svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.6M8.2 13.2l7.6 4.6"/></svg></button>` : ''}
          </li>`).join('')}
        </ul>
        <div class="fa-botons">
          <button class="btn btn-ghost" data-subscriu>Posa'l al teu calendari</button>
          <button class="btn btn-ghost" data-exporta>Descarrega el que es veu</button>
          ${potCopiar() ? `<button class="btn btn-ghost" data-actualitza>${d.copia ? 'Actualitza del Gwido' : 'Copia els calendaris del Gwido'}</button>` : ''}
          ${configurat() && !connectat() ? '<button class="btn btn-ghost" data-google>Inicia sessió amb Google</button>' : ''}
        </div>
        <p class="muted">${d.copia ? `Copiat del Gwido el ${new Date(d.copia.exportat).toLocaleString('ca', { dateStyle: 'long', timeStyle: 'short' })}.` : `Ara només es veu el calendari públic. ${potCopiar() ? "Per veure'ls tots, copiau-los del Gwido." : "Els altres hi sortiran quan l'equip directiu els copiï del Gwido."}`}</p>
      </div>
    </details>
    <div data-cos></div>`;

  const pinta = () => {
    const llista = filtrats(d);
    const cos = $('[data-cos]', main);
    if (estat.vista === 'any') pintaAny(cos, llista, d);
    else if (estat.vista === 'mes') pintaMes(cos, llista, d);
    else if (estat.vista === 'setmana') (estat.modeSetmana === 'hores' ? pintaTemps : pintaSetmanaLlista)(cos, llista, d, 7);
    else if (estat.vista === 'dia') pintaTemps(cos, llista, d, 1);
    else pintaAgenda(cos, llista, d);
    const n = visibles();
    $('[data-comptador]', main).textContent = [n === d.calendaris.length ? 'tots els calendaris' : n ? `${n} de ${d.calendaris.length} calendaris` : 'cap calendari',
      estat.tipus && d.categories.find(c => c.clau === estat.tipus)?.nom.toLowerCase(), estat.curs !== 'tots' && `curs ${estat.curs}`, estat.cerca && `«${estat.cerca}»`].filter(Boolean).join(' · ');
    const enLlista = estat.vista === 'agenda' && !estat.cerca;
    $('[data-abans]', main).hidden = !enLlista || estat.curs !== 'tots';
    $('[data-sub]', main).textContent = estat.vista !== 'agenda' ? '' : estat.cerca ? 'Primer el que ha de venir i després el que ja ha passat'
      : estat.curs !== 'tots' ? `Curs ${estat.curs}` : `${estat.abans ? `Del ${diaText(limits().des)}` : "D'avui"} ${finsAl(limits().fins)}`;
    store.set('cal.ocults', estat.ocults);
    store.set('cal.vista2', estat.vista);
  };
  const marcaVista = v => { estat.vista = v; $$('[data-vista]', main).forEach(x => x.setAttribute('aria-pressed', x.dataset.vista === v)); };

  $('[data-cerca]', main).oninput = e => {
    estat.cerca = e.target.value;
    if (estat.cerca && estat.vista !== 'agenda') marcaVista('agenda');
    pinta();
  };
  $('[data-tipus]', main).onchange = e => { estat.tipus = e.target.value; pinta(); };
  $('[data-curs]', main).onchange = e => { estat.curs = e.target.value; pinta(); };
  $$('[data-vista]', main).forEach(b => b.onclick = () => { marcaVista(b.dataset.vista); pinta(); });
  $$('[data-cal]', main).forEach(i => i.onchange = () => {
    estat.ocults = i.checked ? estat.ocults.filter(x => x !== i.dataset.cal) : [...estat.ocults, i.dataset.cal];
    pinta();
  });
  $$('[data-tots]', main).forEach(b => b.onclick = () => {
    estat.ocults = b.dataset.tots === '1' ? [] : d.calendaris.map(c => c.clau);
    $$('[data-cal]', main).forEach(i => { i.checked = b.dataset.tots === '1'; });
    pinta();
  });
  $('.cal-filtres', main).ontoggle = e => { estat.filtres = e.target.open; };
  $('[data-abans]', main).onclick = () => { estat.abans++; pinta(); };
  $('[data-exporta]', main).onclick = () => {
    const l = filtrats(d);
    descarrega('conservatori-manacor.ics', generaICS(l), 'text/calendar');
    toast(`${l.length} esdeveniments exportats`);
  };
  $('[data-subscriu]', main).onclick = () => finestraSubscripcio(d, base);
  $('[data-nou]', main).onclick = () => fitxaEdita(d, null, refresca);
  const act = $('[data-actualitza]', main);
  if (act) act.onclick = () => finestraCopia(d, refresca);
  const g = $('[data-google]', main);
  if (g) g.onclick = async () => { try { await obteToken(); refresca(); } catch (err) { avisa(err.message); } };
  main.onclick = e => {
    if (e.target.closest('[data-despres]')) { estat.despres++; pinta(); return; }
    const sh = e.target.closest('[data-comparteix]');
    if (sh) { finestraComparteix(d.calendaris.find(c => c.clau === sh.dataset.comparteix), d, refresca); return; }
    const b = e.target.closest('[data-ev]');
    if (b) obreEsdeveniment(d.tots.find(x => String(x.id) === b.dataset.ev), d, refresca);
    const m = e.target.closest('[data-mou]');
    if (m) {
      const n = Number(m.dataset.mou);
      if (estat.vista === 'any') estat.anyCurs += n;
      else if (estat.vista === 'mes') estat.mes = new Date(estat.mes.getFullYear(), estat.mes.getMonth() + n, 1);
      else { estat.ref = new Date(estat.ref); estat.ref.setDate(estat.ref.getDate() + n * (estat.vista === 'setmana' ? 7 : 1)); }
      pinta();
    }
    if (e.target.closest('[data-avui]')) { const a = new Date(); estat.anyCurs = Number(cursDe(isoDia(a)).slice(0, 4)); estat.mes = new Date(a.getFullYear(), a.getMonth(), 1); estat.ref = new Date(a.getFullYear(), a.getMonth(), a.getDate()); pinta(); }
    const ms = e.target.closest('[data-mode-setmana]');
    if (ms) { estat.modeSetmana = ms.dataset.modeSetmana; store.set('cal.modeSetmana', estat.modeSetmana); pinta(); return; }
    const dia = e.target.closest('[data-dia-mes]');
    if (dia) { marcaVista('dia'); estat.ref = dataLocal(dia.dataset.diaMes); pinta(); }
  };
  pinta();
}

// ---------- Copiar els calendaris del Gwido ----------
function finestraCopia(d, refresca) {
  modal(`
    <h2>Copia els calendaris del Gwido</h2>
    ${ambServidor ? `<p>La còpia es puja al servidor del centre i cadascú hi veu només el que li toca: <strong>Activitats</strong> i <strong>PEI</strong>, tothom; <strong>Reunions</strong> i les <strong>reserves d'espais</strong>, el professorat; el <strong>Registre d'incidències</strong>, només l'equip directiu.</p>`
      : `<p>La còpia es guarda <strong>només en aquest navegador</strong>: els calendaris interns no es publiquen enlloc. Per compartir-ne un, feu servir el botó <em>Comparteix</em> de cada calendari.</p>`}
    <ol class="passos">
      <li><strong>Una sola vegada:</strong> arrossegau aquest botó a la barra d'adreces preferides del navegador:<br>
        <a class="btn btn-sm marcador" href="${codiMarcador()}" onclick="event.preventDefault();alert('Arrossegau-lo a la barra de preferits; no el cliqueu aquí.')">📅 Copia calendaris Gwido</a></li>
      <li>Obriu el <a href="https://conservatoridemanacor.gwido.cat/calendari/index" target="_blank" rel="noopener">Gwido</a> amb la sessió iniciada i clicau el marcador. Es baixarà el fitxer <code>gwido-calendaris.json</code>.</li>
      <li>Importau-lo aquí:</li>
    </ol>
    <div class="drop" data-drop>Deixau anar aquí <code>gwido-calendaris.json</code> o <button class="link" data-tria>triau el fitxer</button></div>
    <input type="file" accept=".json" hidden data-file>
    <div class="actions">
      ${d.copia && !ambServidor ? '<button class="btn btn-danger btn-sm" data-esborra>Esborra la còpia d\'aquest navegador</button>' : ''}
      <button class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button>
    </div>`, dlg => {
    const f = $('[data-file]', dlg), drop = $('[data-drop]', dlg);
    const importa = async file => {
      try {
        const c = await importaCopia(await file.text());
        toast(`${c.calendaris.length} calendaris copiats (${c.calendaris.reduce((s, x) => s + x.esdeveniments.length, 0)} esdeveniments)`);
        dlg.close();
        refresca();
      } catch (err) { avisa(err.message); }
    };
    $('[data-tria]', dlg).onclick = () => f.click();
    f.onchange = () => f.files[0] && importa(f.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && importa(e.dataTransfer.files[0]); };
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = async () => { if (!await confirma('Esborrar la còpia dels calendaris interns d\'aquest navegador?', { ok: 'Sí, continua', perill: true })) return; await copiaLocal.esborra(); dlg.close(); refresca(); };
  });
}

// ---------- Compartir un calendari ----------
function finestraComparteix(cal, d, refresca) {
  const evs = d.tots.filter(e => e.cal === cal.clau);
  const nomFitxer = `${normalitza(cal.nom).replace(/[^a-z0-9]+/g, '-')}.ics`;
  const avis = cal.sensible ? `<p class="note warn">Aquest calendari pot contenir informació sensible (incidències, absències). Compartiu-lo només amb qui l'hagi de gestionar.</p>` : '';
  const capçalera = `<h2><span class="dot" style="--c:${cal.color};display:inline-block;margin-right:8px"></span>Comparteix «${esc(cal.nom)}»</h2>${avis}`;

  if (cal.clau === '2') {
    modal(`${capçalera}
      <p>Aquest calendari és públic: qualsevol s'hi pot subscriure amb l'enllaç, sense permisos.</p>
      <div class="sub-url"><input type="text" readonly value="${esc(urlBase() + 'calendari.ics')}"><button class="btn btn-ghost btn-sm" data-copia="${esc(urlBase() + 'calendari.ics')}">Copia</button></div>
      <div class="actions"><button class="btn btn-ghost" data-close>Tanca</button></div>`, dlg => {
      $('[data-copia]', dlg).onclick = e => copia(e.target.dataset.copia);
    });
    return;
  }

  if (!configurat()) {
    modal(`${capçalera}
      <p>Es comparteix a través de <strong>Google Calendar</strong> (compte del centre). Així decidiu exactament qui el pot veure o editar, i podeu retirar l'accés quan vulgueu.</p>
      <ol class="passos">
        <li><button class="btn btn-sm" data-ics>Descarrega «${esc(cal.nom)}» (.ics, ${evs.length} esdeveniments)</button></li>
        <li>A <a href="https://calendar.google.com/calendar/r/settings/createcalendar" target="_blank" rel="noopener">Google Calendar</a>, amb el compte del centre, creau un calendari anomenat <code>Conservatori · ${esc(cal.nom)}</code>.</li>
        <li><a href="https://calendar.google.com/calendar/r/settings/export" target="_blank" rel="noopener">Importa i exporta</a> → triau el fitxer i el calendari que heu creat → <em>Importa</em>.</li>
        <li>A la configuració del calendari → <em>Comparteix amb persones o grups concrets</em> → afegiu els correus i triau si poden <em>veure</em> o <em>fer canvis</em>.</li>
      </ol>
      <p class="muted" style="font-size:.85rem">Si configurau la connexió amb Google (secció <a href="#/drive" data-close>Drive</a>), tot això es fa des d'aquí amb un clic i podeu afegir i treure persones sense sortir de l'aplicació.</p>
      <div class="actions"><button class="btn btn-ghost" data-close>Tanca</button></div>`, dlg => {
      $('[data-ics]', dlg).onclick = () => descarrega(nomFitxer, generaICS(evs, 'Conservatori · ' + cal.nom), 'text/calendar');
    });
    return;
  }

  modal(`${capçalera}<div data-cos><p class="muted">Connectant amb Google…</p></div>
    <div class="actions"><button class="btn btn-ghost btn-sm" data-ics>Descarrega (.ics)</button><button class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button></div>`, async dlg => {
    $('[data-ics]', dlg).onclick = () => descarrega(nomFitxer, generaICS(evs, 'Conservatori · ' + cal.nom), 'text/calendar');
    const cos = $('[data-cos]', dlg);
    const pintaPermisos = async () => {
      cos.innerHTML = '<p class="muted">Carregant les persones…</p>';
      let acl = [];
      try { acl = await google.permisos(cal.gcalId); }
      catch (err) { cos.innerHTML = `<p class="note warn">${esc(err.message)}</p>`; return; }
      const ROLS = { reader: 'Pot veure', writer: 'Pot editar', owner: 'Propietari', freeBusyReader: 'Només ocupat/lliure' };
      cos.innerHTML = `
        <p>Les persones de la llista el veuen al seu Google Calendar i, si entren a aquesta aplicació amb Google, també aquí.</p>
        <form class="share-add" data-add>
          <input type="email" name="email" required placeholder="correu@exemple.com" aria-label="Correu">
          <select name="role" aria-label="Permís"><option value="reader">Pot veure</option><option value="writer">Pot editar</option></select>
          <button class="btn btn-sm">Afegeix</button>
        </form>
        <ul class="list">${acl.map(a => `<li><span>${esc(a.scope.value || a.scope.type)}</span><span class="tag" style="margin-left:auto">${ROLS[a.role] || a.role}</span>${a.role !== 'owner' ? `<button class="btn btn-ghost btn-sm" data-treu="${esc(a.id)}">Treu</button>` : ''}</li>`).join('') || '<li class="muted">Encara no està compartit amb ningú.</li>'}</ul>
        <p class="muted" style="font-size:.85rem"><a href="https://calendar.google.com/calendar/r/settings/calendar/${encodeURIComponent(btoa(cal.gcalId).replace(/=+$/, ''))}" target="_blank" rel="noopener">Obre'l a Google Calendar ↗</a> · <button class="link" data-reenvia>Torna a enviar els ${evs.length} esdeveniments</button></p>`;
      $('[data-add]', cos).onsubmit = async ev => {
        ev.preventDefault();
        const f = Object.fromEntries(new FormData(ev.target));
        try { await google.comparteix(cal.gcalId, f.email.trim(), f.role); toast(`Compartit amb ${f.email}`); pintaPermisos(); }
        catch (err) { avisa(err.message); }
      };
      $$('[data-treu]', cos).forEach(b => b.onclick = async () => {
        if (!await confirma('Treure l\'accés a aquesta persona?', { ok: 'Sí, continua', perill: true })) return;
        try { await google.retira(cal.gcalId, b.dataset.treu); pintaPermisos(); } catch (err) { avisa(err.message); }
      });
      $('[data-reenvia]', cos).onclick = () => envia();
    };
    const envia = async () => {
      cos.innerHTML = `<p>Enviant esdeveniments a Google Calendar… <strong data-p>0</strong> / ${evs.length}</p><div class="bar"><i data-b style="width:0"></i></div>`;
      try {
        await google.envia(cal.gcalId, evs, (n, t) => { $('[data-p]', cos).textContent = n; $('[data-b]', cos).style.width = (n / t * 100) + '%'; });
        toast('Calendari enviat a Google');
        pintaPermisos();
      } catch (err) { cos.innerHTML = `<p class="note warn">${esc(err.message)}</p>`; }
    };
    try { await obteToken(); } catch (err) { cos.innerHTML = `<p class="note warn">${esc(err.message)}</p>`; return; }
    if (cal.gcalId) { pintaPermisos(); return; }
    cos.innerHTML = `
      <p>Aquest calendari encara no és a Google Calendar. En crearé un de nou al compte amb què heu iniciat sessió (feu servir el <strong>compte del centre</strong>), hi copiaré els ${evs.length} esdeveniments i després podreu triar amb qui compartir-lo.</p>
      <button class="btn" data-crea>Crea'l a Google Calendar</button>`;
    $('[data-crea]', cos).onclick = async () => {
      try {
        const g = await google.crea(cal.nom, `Còpia del calendari «${cal.nom}» del Gwido del Conservatori de Manacor.`);
        cal.gcalId = g.id;
        store.set('cal.gcal', { ...store.get('cal.gcal', {}), [cal.clau]: g.id });
        await envia();
      } catch (err) { cos.innerHTML = `<p class="note warn">${esc(err.message)}</p>`; }
    };
  });
}

function pintaMes(cos, llista, d) {
  const m = estat.mes;
  const primer = new Date(m.getFullYear(), m.getMonth(), 1);
  const inici = new Date(primer);
  inici.setDate(1 - ((primer.getDay() + 6) % 7));
  const avui = isoDia(new Date());
  let html = `<div class="cal-head">
      <h2>${MESOS[m.getMonth()]} ${m.getFullYear()}</h2>
      <button class="icon-btn" data-mou="-1" aria-label="Mes anterior">‹</button>
      <button class="icon-btn" data-mou="1" aria-label="Mes següent">›</button>
      <button class="btn btn-ghost btn-sm" data-avui>Avui</button>
    </div><div class="month">${DIES.map(x => `<div class="dow">${x}</div>`).join('')}`;
  for (let i = 0; i < 42; i++) {
    const dia = new Date(inici);
    dia.setDate(inici.getDate() + i);
    if (i === 35 && dia.getMonth() !== m.getMonth()) break;
    const iso = isoDia(dia);
    const evs = llista.filter(e => tocaDia(e, iso));
    const franges = d.franges.filter(f => f.inici <= iso && iso <= f.fi);
    const festiu = franges.some(esFestiu);
    html += `<div class="day ${dia.getMonth() !== m.getMonth() ? 'fora' : ''} ${iso === avui ? 'avui' : ''} ${festiu ? 'festiu' : ''}">
      <button class="dn" data-dia-mes="${iso}" aria-label="Veure el ${dia.getDate()}">${dia.getDate()}</button>
      ${franges.map(f => `<span class="franja ${esFestiu(f) ? 'festiu' : ''}" title="${esc(f.titol)}">${esc(f.titol)}</span>`).join('')}
      ${evs.slice(0, 3).map(e => `<button class="ev" style="--c:${colorEv(e)}" data-ev="${e.id}" title="${esc(e.titol)}">${hora(e.inici) && e.inici.slice(0, 10) === iso ? `<b>${hora(e.inici)}</b> ` : ''}${esc(e.titol)}</button>`).join('')}
      ${evs.length > 3 ? `<button class="more" data-dia-mes="${iso}">+${evs.length - 3} més</button>` : ''}
    </div>`;
  }
  cos.innerHTML = html + '</div>';
  ajustaMes(cos);
}
// En canviar la mida de la finestra, les vistes Mes, Setmana i Dia es tornen a ajustar
addEventListener('resize', () => { const c = document.querySelector('.tg, .month')?.parentElement; if (c) { ajustaAlcada(c); ajustaMes(c); } });
// Vista Mes: l'alçada de les setmanes s'ajusta perquè el mes sencer càpiga a la pantalla
function ajustaMes(cos) {
  const m = cos.querySelector('.month');
  if (!m) return;
  const files = Math.ceil(m.querySelectorAll('.day').length / 7);
  const dow = m.querySelector('.dow')?.offsetHeight || 0;
  const tabbar = getComputedStyle(document.querySelector('.tabbar') || document.body).display === 'none' ? 0 : (document.querySelector('.tabbar')?.offsetHeight || 0);
  const lliure = innerHeight - (m.getBoundingClientRect().top + scrollY) - tabbar - 14 - dow - files;
  m.style.setProperty('--dia', Math.max(64, Math.min(160, Math.floor(lliure / files))) + 'px');
  for (let i = 0; i < 4; i++) {
    const sobra = document.documentElement.scrollHeight - innerHeight;
    const h = parseInt(m.style.getPropertyValue('--dia'));
    if (sobra <= 0 || h <= 64) break;
    m.style.setProperty('--dia', Math.max(64, h - Math.ceil(sobra / files)) + 'px');
  }
}

// Dies sense classe (festius, vacances, no lectius…): es pinten amb un to vermellós
const esFestiu = f => /festiu|festa escolar|vacances|no lectiu|lliure disposici|suspensi[oó] de classes/i.test(f.titol || '');
const festiuDia = (d, iso) => d.franges.some(f => f.inici <= iso && iso <= f.fi && esFestiu(f));

// Vista Any: tot el curs (setembre–juny) d'un cop d'ull, amb festius, avaluacions, audicions i trimestres
const esAudicio = f => /audici/i.test(f.titol || '');
const esAvaluacio = e => e.categoria === 'avaluacions' && e.totElDia;
const dataCurta = iso => { const x = dataLocal(iso); return `${x.getDate()} ${MESOS_CURTS[x.getMonth()]}`; };
function pintaAny(cos, llista, d) {
  const a = estat.anyCurs, curs = `${a}-${a + 1}`;
  const avui = isoDia(new Date());
  const avaluacions = llista.filter(esAvaluacio);
  const trimestres = d.periodes.filter(p => p.curs === curs && /trimestre/i.test(p.nom) && p.inici && p.fi).sort((x, y) => x.inici.localeCompare(y.inici));
  const tipusDia = iso => {
    const fr = d.franges.filter(f => f.inici <= iso && iso <= f.fi);
    if (fr.some(esFestiu)) return ['festiu', fr.find(esFestiu).titol];
    const av = avaluacions.find(e => tocaDia(e, iso));
    if (av) return ['avaluacio', av.titol];
    const au = fr.find(esAudicio);
    if (au) return ['audicio', au.titol];
    return ['', ''];
  };
  const trimDe = iso => trimestres.findIndex(t => t.inici <= iso && iso <= t.fi);
  let html = `<div class="cal-head">
      <h2>Curs ${curs}</h2>
      <button class="icon-btn" data-mou="-1" aria-label="Curs anterior">‹</button>
      <button class="icon-btn" data-mou="1" aria-label="Curs següent">›</button>
      <button class="btn btn-ghost btn-sm" data-avui>Avui</button>
    </div>
    <div class="any-llegenda">
      <span><i class="festiu"></i>Festiu o no lectiu</span><span><i class="avaluacio"></i>Avaluacions</span><span><i class="audicio"></i>Audicions</span>
      ${trimestres.map((t, i) => `<span><i class="trim t${i % 3}"></i>${esc(t.nom)}</span>`).join('')}
    </div>
    <div class="any">`;
  for (let k = 0; k < 10; k++) {
    const m = new Date(a, 8 + k, 1);
    const buits = (m.getDay() + 6) % 7;
    const dies = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    html += `<div class="any-mes"><h3>${MESOS[m.getMonth()]} <small>${m.getFullYear()}</small></h3><div class="any-graella">${DIES.map(x => `<span class="any-dow">${x}</span>`).join('')}${'<span></span>'.repeat(buits)}`;
    for (let n = 1; n <= dies; n++) {
      const iso = isoDia(new Date(m.getFullYear(), m.getMonth(), n));
      const [t, titol] = tipusDia(iso);
      const ti = trimDe(iso);
      const cap = (new Date(m.getFullYear(), m.getMonth(), n).getDay() + 6) % 7 >= 5 ? 'cap' : '';
      html += `<button class="any-dia ${t} ${cap} ${ti >= 0 ? 'trim t' + (ti % 3) : ''} ${iso === avui ? 'avui' : ''}" data-dia-mes="${iso}" title="${esc(dataLlarga(iso) + (titol ? ' · ' + titol : '') + (ti >= 0 ? ' · ' + trimestres[ti].nom : ''))}">${n}</button>`;
    }
    html += '</div></div>';
  }
  html += '</div>';
  // Resum: trimestres amb la seva durada i llista de períodes
  const lectius = (ini, fi) => { let n = 0; for (let x = dataLocal(ini); isoDia(x) <= fi; x.setDate(x.getDate() + 1)) { const iso = isoDia(x); if (x.getDay() % 6 !== 0 && tipusDia(iso)[0] !== 'festiu') n++; } return n; };
  const setmanes = (ini, fi) => Math.round((dataLocal(fi) - dataLocal(ini)) / 864e5 / 7 + 1 / 7);
  html += `<div class="any-resum"><div class="card"><h3>Trimestres</h3>${trimestres.length ? `<ul class="list">${trimestres.map((t, i) => `<li><i class="any-punt trim t${i % 3}"></i><strong>${esc(t.nom)}</strong><span class="muted">${dataCurta(t.inici)} – ${dataCurta(t.fi)}</span><span class="tag" style="margin-left:auto">${setmanes(t.inici, t.fi)} setmanes · ${lectius(t.inici, t.fi)} dies lectius</span></li>`).join('')}</ul><p class="muted" style="font-size:.8rem">Dies lectius: de dilluns a divendres, sense festius ni vacances.</p>` : `<p class="muted">No hi ha trimestres per al curs ${curs}. Els podeu afegir a Configuració → Períodes d'avaluació.</p>`}</div>`;
  const periodes = [];
  const agrupa = (llistaDies, tipus) => { // ajunta franges seguides amb el mateix títol (p. ex. una setmana partida pel diumenge)
    for (const p of llistaDies.sort((x, y) => x.inici.localeCompare(y.inici))) {
      const ant = periodes.findLast(q => q.tipus === tipus && q.titol === p.titol);
      if (ant && (dataLocal(p.inici) - dataLocal(ant.fi)) / 864e5 <= 3) ant.fi = p.fi > ant.fi ? p.fi : ant.fi;
      else periodes.push({ ...p, tipus });
    }
  };
  const dinsCurs = p => p.fi >= `${a}-09-01` && p.inici <= `${a + 1}-06-30`;
  agrupa(d.franges.filter(f => esFestiu(f) && dinsCurs(f)).map(f => ({ titol: f.titol, inici: f.inici, fi: f.fi })), 'festiu');
  agrupa(avaluacions.map(e => { const ini = e.inici.slice(0, 10); let fi = e.fi.slice(0, 10); if (fi > ini) fi = isoDia(new Date(dataLocal(fi) - 864e5)); return { titol: e.titol, inici: ini, fi }; }).filter(dinsCurs), 'avaluacio');
  agrupa(d.franges.filter(f => esAudicio(f) && dinsCurs(f)).map(f => ({ titol: f.titol, inici: f.inici, fi: f.fi })), 'audicio');
  periodes.sort((x, y) => x.inici.localeCompare(y.inici));
  html += `<div class="card"><h3>Dates clau</h3>${periodes.length ? `<ul class="list">${periodes.map(p => `<li><i class="any-punt ${p.tipus}"></i><span class="any-data">${p.inici === p.fi ? dataCurta(p.inici) : dataCurta(p.inici) + ' – ' + dataCurta(p.fi)}</span><span>${esc(p.titol)}</span></li>`).join('')}</ul>` : '<p class="muted">Encara no hi ha dates per a aquest curs.</p>'}</div></div>`;
  cos.innerHTML = html;
}

// Vistes Setmana i Dia: graella horària com la del Gwido
// Franja visible: normalment les tardes (quan hi ha classe). Si hi ha algun esdeveniment fora
// d'aquestes hores s'hi afegeix la seva hora, i les hores buides que queden entremig es pleguen
// en una tira estreta. L'alçada de cada hora s'ajusta a la pantalla perquè hi càpiga tot.
const H_TARDA = [15, 21], PLEC = 22;
let H_INI = H_TARDA[0], H_FI = H_TARDA[1], TRAMS = [{ a: H_TARDA[0], b: H_TARDA[1], plegat: false }];
function ajustaHores(evs) {
  const usada = new Set();
  for (let h = H_TARDA[0]; h < H_TARDA[1]; h++) usada.add(h);
  for (const e of evs) {
    const a = minuts(e.inici), b = Math.max(minuts(e.fi), a + 30);
    for (let h = Math.floor(a / 60); h < Math.min(24, Math.ceil(b / 60)); h++) usada.add(h);
  }
  const hs = [...usada].sort((x, y) => x - y);
  H_INI = hs[0]; H_FI = hs.at(-1) + 1;
  TRAMS = [];
  for (let h = H_INI; h < H_FI; h++) {
    const plegat = !usada.has(h), t = TRAMS.at(-1);
    if (t && t.plegat === plegat) t.b = h + 1; else TRAMS.push({ a: h, b: h + 1, plegat });
  }
}
// Posició vertical d'un minut del dia: k hores normals i f tires plegades per damunt
function posY(min) {
  let k = 0, f = 0;
  for (const t of TRAMS) {
    if (min >= t.b * 60) { if (t.plegat) f++; else k += t.b - t.a; continue; }
    if (!t.plegat && min > t.a * 60) k += (min - t.a * 60) / 60;
    break;
  }
  return `calc(${k.toFixed(3)} * var(--px) + ${f * PLEC}px)`;
}
const horesNormals = () => TRAMS.reduce((n, t) => n + (t.plegat ? 0 : t.b - t.a), 0);
const plecs = () => TRAMS.filter(t => t.plegat).length;
// Píxels per hora segons l'espai que queda fins a baix de la finestra
function ajustaAlcada(cos) {
  const tg = cos.querySelector('.tg'), body = cos.querySelector('.tg-body');
  if (!tg || !body) return;
  const n = horesNormals(), fix = plecs() * PLEC;
  const alt = sel => document.querySelector(sel)?.offsetHeight || 0;
  const tabbar = getComputedStyle(document.querySelector('.tabbar') || document.body).display === 'none' ? 0 : alt('.tabbar');
  const dalt = body.getBoundingClientRect().top + scrollY;
  let lliure = innerHeight - dalt - tabbar - 14 - fix, primer = true;
  // Si dalt hi ha massa coses (mòbil: la llista de calendaris), que almenys la graella càpiga sencera en pantalla
  if (lliure < n * 24) { primer = false; lliure = innerHeight - alt('.topbar') - tabbar - (body.getBoundingClientRect().top - cos.getBoundingClientRect().top) - 14 - fix; }
  let px = Math.max(24, Math.min(primer ? 80 : 56, Math.floor(lliure / n)));
  tg.style.setProperty('--px', px + 'px');
  // El que hi hagi davall (marges del final de la pàgina) també ha de cabre
  for (let i = 0; primer && i < 4 && px > 24; i++) {
    const sobra = document.documentElement.scrollHeight - innerHeight;
    if (sobra <= 0) break;
    px = Math.max(24, px - Math.ceil(sobra / n)); tg.style.setProperty('--px', px + 'px');
  }
}
const interruptorSetmana = () => `<div class="seg seg-sm cal-mode" role="group" aria-label="Com es mostra la setmana">
  <button data-mode-setmana="llista" aria-pressed="${estat.modeSetmana !== 'hores'}" title="Cada dia, una llista d'activitats (com al Gwido)">Llista</button>
  <button data-mode-setmana="hores" aria-pressed="${estat.modeSetmana === 'hores'}" title="Graella per hores">Hores</button></div>`;

// Vista Setmana en llista (com el Gwido): una columna per dia, amb les activitats apilades per hora
// en targetes del color del calendari. El text no es talla mai: les targetes creixen el que calgui.
function pintaSetmanaLlista(cos, llista, d) {
  const ref = estat.ref;
  const inici = new Date(ref); inici.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
  const dies = Array.from({ length: 7 }, (_, i) => { const x = new Date(inici); x.setDate(inici.getDate() + i); return x; });
  const fi = dies.at(-1), avui = isoDia(new Date());
  const titol = inici.getMonth() === fi.getMonth()
    ? `${inici.getDate()} – ${fi.getDate()} ${de(MESOS[fi.getMonth()])} ${fi.getFullYear()}`
    : `${inici.getDate()} ${de(MESOS[inici.getMonth()])} – ${fi.getDate()} ${de(MESOS[fi.getMonth()])} ${fi.getFullYear()}`;
  const columnes = dies.map(x => {
    const iso = isoDia(x);
    const fr = d.franges.filter(f => f.inici <= iso && iso <= f.fi);
    const evs = llista.filter(e => tocaDia(e, iso))
      .sort((a, b) => (a.totElDia === b.totElDia ? 0 : a.totElDia ? -1 : 1) || a.inici.localeCompare(b.inici));
    return { x, iso, fr, evs, festiu: festiuDia(d, iso) };
  });
  // Cada dia ocupa segons el que hi ha: els buits (sovint el cap de setmana) fan la columna estreta
  // i els plens, més ampla, perquè les targetes no s'allarguin cap avall (cap paraula no es parteix: la
  // columna mai és més estreta que la paraula més llarga)
  const amples = columnes.map(c => `${Math.min(3, .55 + c.evs.length * .32).toFixed(2)}fr`).join(' ');
  const targeta = (e, iso) => {
    const comenca = e.inici.slice(0, 10) === iso;
    const h = e.totElDia ? '' : comenca ? hora(e.inici) : 'fins ' + hora(e.fi);
    return `<button class="sl-ev" style="--c:${colorEv(e)}" data-ev="${e.id}">${h ? `<b>${h}</b> ` : ''}${esc(e.titol)}${e.lloc ? ` <i>${esc(e.lloc)}</i>` : ''}</button>`;
  };
  cos.innerHTML = `<div class="cal-head">
      <h2>${titol}</h2>
      <button class="icon-btn" data-mou="-1" aria-label="Setmana anterior">‹</button>
      <button class="icon-btn" data-mou="1" aria-label="Setmana següent">›</button>
      <button class="btn btn-ghost btn-sm" data-avui>Avui</button>
      ${interruptorSetmana()}
    </div>
    <div class="sl" style="--sl-cols:${amples}">${columnes.map(c => `
      <section class="sl-dia ${c.iso === avui ? 'avui' : ''} ${c.festiu ? 'festiu' : ''} ${c.evs.length || c.fr.length ? '' : 'buit'}">
        <button class="sl-cap" data-dia-mes="${c.iso}" title="Veure el dia"><small>${DIES[(c.x.getDay() + 6) % 7]}</small> <b>${c.x.getDate()}</b></button>
        <div class="sl-cos">
          ${c.fr.length || c.evs.some(e => e.totElDia) ? `<div class="sl-totdia">${c.fr.map(f => `<div class="sl-franja ${esFestiu(f) ? 'festiu' : ''}">${esc(f.titol)}</div>`).join('')}${c.evs.filter(e => e.totElDia).map(e => targeta(e, c.iso)).join('')}</div>` : ''}
          ${c.evs.filter(e => !e.totElDia).map(e => targeta(e, c.iso)).join('')}
          ${!c.evs.length && !c.fr.length ? '<span class="sl-res">—</span>' : ''}
        </div>
      </section>`).join('')}
    </div>`;
}

function pintaTemps(cos, llista, d, n) {
  const ref = estat.ref;
  const inici = new Date(ref);
  if (n === 7) inici.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
  const dies = Array.from({ length: n }, (_, i) => { const x = new Date(inici); x.setDate(inici.getDate() + i); return x; });
  const avui = isoDia(new Date());
  const fi = dies.at(-1);
  const isos = new Set(dies.map(isoDia));
  ajustaHores(llista.filter(e => !e.totElDia && isos.has(e.inici.slice(0, 10)) && e.inici.slice(0, 10) === e.fi.slice(0, 10)));
  const titol = n === 1
    ? dataLlarga(isoDia(ref))
    : inici.getMonth() === fi.getMonth()
      ? `${inici.getDate()} – ${fi.getDate()} ${de(MESOS[fi.getMonth()])} ${fi.getFullYear()}`
      : `${inici.getDate()} ${de(MESOS[inici.getMonth()])} – ${fi.getDate()} ${de(MESOS[fi.getMonth()])} ${fi.getFullYear()}`;
  const cols = `56px repeat(${n}, minmax(0, 1fr))`;
  const linies = TRAMS.map(t => t.plegat
    ? `<span class="tg-plec" style="top:${posY(t.a * 60)};height:${PLEC}px" title="De ${t.a}:00 a ${t.b}:00 no hi ha res"></span>`
    : Array.from({ length: t.b - t.a }, (_, i) => `<span class="tg-linia" style="top:${posY((t.a + i) * 60)}"></span>`).join('')).join('');
  const etiqueta = n === 7 ? 'Setmana' : 'Dia';
  let html = `<div class="cal-head">
      <h2>${titol}</h2>
      <button class="icon-btn" data-mou="-1" aria-label="${etiqueta} anterior">‹</button>
      <button class="icon-btn" data-mou="1" aria-label="${etiqueta} següent">›</button>
      <button class="btn btn-ghost btn-sm" data-avui>Avui</button>
      ${n === 7 ? interruptorSetmana() : ''}
    </div>
    <div class="tg" style="--cols:${cols};--px:44px">
      <div class="tg-row tg-head"><div></div>${dies.map(x => { const iso = isoDia(x); return `<button class="tg-dh ${iso === avui ? 'avui' : ''} ${festiuDia(d, iso) ? 'festiu' : ''}" data-dia-mes="${iso}"><small>${DIES[(x.getDay() + 6) % 7]}</small> <b>${x.getDate()}</b></button>`; }).join('')}</div>
      <div class="tg-row tg-allday"><div class="tg-lab">tot el dia</div>${dies.map(x => {
        const iso = isoDia(x);
        const fr = d.franges.filter(f => f.inici <= iso && iso <= f.fi);
        const evs = llista.filter(e => tocaDia(e, iso) && (e.totElDia || e.inici.slice(0, 10) !== e.fi.slice(0, 10)));
        return `<div class="tg-cell ${festiuDia(d, iso) ? 'festiu' : ''}">${fr.map(f => `<span class="franja ${esFestiu(f) ? 'festiu' : ''}">${esc(f.titol)}</span>`).join('')}${evs.map(e => `<button class="ev" style="--c:${colorEv(e)}" data-ev="${e.id}" title="${esc(e.titol)}">${esc(e.titol)}</button>`).join('')}</div>`;
      }).join('')}</div>
      <div class="tg-row tg-body"><div class="tg-hores">${TRAMS.map(t => t.plegat
        ? `<span class="plec" style="top:${posY(t.a * 60)}">${t.a}–${t.b} h</span>`
        : Array.from({ length: t.b - t.a }, (_, i) => `<span style="top:${posY((t.a + i) * 60)}">${t.a + i}:00</span>`).join('')).join('')}</div>
      ${dies.map(x => {
        const iso = isoDia(x);
        const evs = llista.filter(e => !e.totElDia && e.inici.slice(0, 10) === iso && e.fi.slice(0, 10) === iso);
        const festiu = festiuDia(d, iso);
        return `<div class="tg-col ${iso === avui ? 'avui' : ''} ${festiu ? 'festiu' : ''}" style="height:calc(${horesNormals()} * var(--px) + ${plecs() * PLEC}px)">${linies}${col(evs)}${iso === avui ? araLinia() : ''}</div>`;
      }).join('')}</div>
    </div>`;
  cos.innerHTML = html;
  ajustaAlcada(cos);
}
const minuts = iso => { const [h, m] = iso.slice(11, 16).split(':').map(Number); return h * 60 + m; };
function col(evs) {
  // Col·loca els esdeveniments que se solapen un al costat de l'altre
  const items = evs.map(e => ({ e, a: minuts(e.inici), b: Math.max(minuts(e.fi), minuts(e.inici) + 20) })).sort((x, y) => x.a - y.a || y.b - x.b);
  const grups = [];
  for (const it of items) {
    const g = grups.find(g => g.fins > it.a);
    if (g) { g.items.push(it); g.fins = Math.max(g.fins, it.b); } else grups.push({ items: [it], fins: it.b });
  }
  let html = '';
  for (const g of grups) {
    const carrils = [];
    for (const it of g.items) {
      let c = carrils.findIndex(f => f <= it.a);
      if (c < 0) { c = carrils.length; carrils.push(0); }
      carrils[c] = it.b;
      it.c = c;
    }
    for (const it of g.items) {
      const h = (it.b - it.a) / 60;
      const w = 100 / carrils.length;
      html += `<button class="tg-ev" style="--c:${colorEv(it.e)};top:${posY(it.a)};height:max(18px, calc(${h.toFixed(3)} * var(--px)));left:calc(${it.c * w}% + 1px);width:calc(${w}% - 3px)" data-ev="${it.e.id}" title="${esc(it.e.titol)}">
        <b>${hora(it.e.inici)}–${hora(it.e.fi)}</b> ${esc(it.e.titol)}${it.e.lloc && h >= 1 ? `<small>${esc(it.e.lloc)}</small>` : ''}</button>`;
    }
  }
  return html;
}
function araLinia() {
  const a = new Date(), m = a.getHours() * 60 + a.getMinutes();
  if (m < H_INI * 60 || m > H_FI * 60) return '';
  return `<span class="tg-ara" style="top:${posY(m)}"></span>`;
}

const TRAM = 30;
const sumaDies = (iso, n) => { const x = dataLocal(iso); x.setDate(x.getDate() + n); return isoDia(x); };
const limits = () => { const avui = isoDia(new Date()); return { des: sumaDies(avui, -TRAM * estat.abans), fins: sumaDies(avui, TRAM * estat.despres) }; };
const diaText = iso => { const x = dataLocal(iso); return `${x.getDate()} ${de(MESOS[x.getMonth()])}`; };
const finsAl = iso => `fins ${[1, 11].includes(dataLocal(iso).getDate()) ? "a l'" : 'al '}${diaText(iso)}`;
const majuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
const darrerDia = e => { const fi = e.fi.slice(0, 10); return e.totElDia && fi > e.inici.slice(0, 10) ? sumaDies(fi, -1) : fi; };
const etiquetesCal = e => e.cals.map(c => `<span class="tag pinta" style="--pc:${colors[c] || '#8b8d98'}">${esc(c === 'propi' ? 'Meva' : CALENDARIS[c]?.curt || CALENDARIS[c]?.nom || e.categoriaNom)}</span>`).join('');
// Vacances i festius, amb els trossos seguits ajuntats (el Gwido els parteix pel diumenge)
function festius(d) {
  const out = [];
  for (const f of d.franges.filter(esFestiu).sort((a, b) => a.inici.localeCompare(b.inici))) {
    const ant = out.findLast(x => x.titol === f.titol);
    if (ant && f.inici <= sumaDies(ant.darrer, 3)) { if (f.fi > ant.darrer) ant.darrer = f.fi; } else out.push({ titol: f.titol, dia: f.inici, darrer: f.fi, festiu: true });
  }
  return out;
}

// Llista: un quadre per dia a partir d'avui. El que ja ha començat i encara dura surt avui
function pintaAgenda(cos, llista, d) {
  const avui = isoDia(new Date()), dema = sumaDies(avui, 1);
  const tot = llista.map(e => ({ e, dia: e.inici.slice(0, 10), darrer: darrerDia(e) }));
  if (!estat.cerca && !estat.tipus) tot.push(...festius(d).filter(f => estat.curs === 'tots' || cursDe(f.dia) === estat.curs));
  const { des, fins } = limits();
  const lliure = estat.cerca || estat.curs !== 'tots';
  let dins = lliure ? tot : tot.filter(x => x.darrer >= des && x.dia <= fins);
  dins = dins.map(x => (x.dia < avui && x.darrer >= avui ? { ...x, dia: avui, continua: true } : x.dia < des && !lliure ? { ...x, dia: des } : x));
  const dies = [...new Set(dins.map(x => x.dia))].sort();
  const ordenats = estat.cerca ? [...dies.filter(x => x >= avui), ...dies.filter(x => x < avui).reverse()].slice(0, 60) : dies;
  const fila = x => {
    if (x.festiu) return `<li><span class="fila-h">Tot el dia</span><span class="fila-t"><strong>${esc(x.titol)}</strong>${x.darrer > x.dia ? `<small>${finsAl(x.darrer)}</small>` : ''}</span><span class="fila-b"><span class="tag pinta" style="--pc:var(--festiu)">Sense classe</span></span></li>`;
    const { e } = x, multi = x.darrer > x.dia;
    return `<li class="cal-fila" data-ev="${esc(String(e.id))}"><span class="fila-h">${e.totElDia || x.continua ? 'Tot el dia' : `${hora(e.inici)} – ${hora(e.fi)}`}</span>
      <span class="fila-t"><button type="button" class="lk"><strong>${esc(e.titol)}</strong></button><small>${esc([e.lloc, multi ? finsAl(x.darrer) : ''].filter(Boolean).join(' · '))}</small></span><span class="fila-b">${etiquetesCal(e)}</span></li>`;
  };
  cos.innerHTML = ordenats.map(dia => {
    const x = dataLocal(dia), nom = `${majuscula(dataLlarga(dia).split(' ')[0])}, ${diaText(dia)}${x.getFullYear() !== new Date().getFullYear() ? ` de ${x.getFullYear()}` : ''}`;
    const files = dins.filter(y => y.dia === dia).sort((a, b) => !!b.festiu - !!a.festiu || (b.e?.totElDia || b.continua ? 1 : 0) - (a.e?.totElDia || a.continua ? 1 : 0) || (a.e?.inici || '').localeCompare(b.e?.inici || ''));
    return quadreBloc(nom, `<ul class="files">${files.map(fila).join('')}</ul>`, { classe: 'cal-dia', dreta: dia === avui ? '<small>Avui</small>' : dia === dema ? '<small>Demà</small>' : '' });
  }).join('') || `<div class="card empty"><h2>No hi ha cap activitat${lliure ? ' amb aquests filtres' : ' en aquests dies'}</h2></div>`;
  if (!lliure) cos.insertAdjacentHTML('beforeend', '<p class="al-mes"><button type="button" class="btn btn-ghost" data-despres>Veure més dies</button></p>');
}

// ---------- Finestra d'un esdeveniment (estil Gwido: veure i editar al mateix lloc) ----------
// Si qui mira el pot editar, la finestra ja és el formulari; si no, mostra la informació.
export async function obreEsdeveniment(e, d, refresca) {
  if (!e) return;
  const P = ambServidor ? await perfil() : null;
  const deServidor = ambServidor && !e.propi && e.etiquetes;
  const editable = e.propi || (deServidor && (P?.rol === 'admin' || (e.creador && e.creador === P?.email)));
  if (editable) return fitxaEdita(d, e, refresca, P);
  fitxaMostra(d, e, P, deServidor);
}

const nomCal = e => CALENDARIS[e.cal]?.nom || (e.propi ? PROPI.nom : 'Calendari');
const fiInclusiu = e => e.totElDia ? isoDia(new Date(dataLocal(e.fi) - 864e5)) : e.fi.slice(0, 10);
const enllacsEv = e => `
  <a class="btn btn-ghost btn-sm" href="${enllacGoogle(e)}" target="_blank" rel="noopener">Afegeix a Google Calendar</a>
  <button type="button" class="btn btn-ghost btn-sm" data-ics>Descarrega (.ics)</button>
  ${e.lloc ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(e.lloc + ', Manacor')}">Mapa</a>` : ''}`;
const activaIcs = (dlg, e) => { const b = $('[data-ics]', dlg); if (b) b.onclick = () => descarrega(`${normalitza(e.titol).replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.ics`, generaICS([e]), 'text/calendar'); };
const fila = (et, cos, cls = '') => `<div class="fitxa-fila ${cls}"><span class="fitxa-et">${et}</span><div class="fitxa-val">${cos}</div></div>`;

function fitxaMostra(d, e, P, deServidor) {
  const fi = fiInclusiu(e), ini = e.inici.slice(0, 10);
  const quan = e.totElDia
    ? (fi !== ini ? `Del ${dataLlarga(e.inici)} al ${dataLlarga(fi)}` : dataLlarga(e.inici)) + ' <span class="tag">tot el dia</span>'
    : `${dataLlarga(e.inici)} · <strong>${hora(e.inici)} – ${hora(e.fi)}</strong>${fi !== ini ? ' (fins al ' + dataLlarga(fi) + ')' : ''}`;
  const veuEt = deServidor && (P?.rol === 'admin' || P?.rol === 'professor');
  modal(`<div class="fitxa-ev" style="--c:${colorEv(e)}">
    <div class="fitxa-cap">
      <div><span class="fitxa-cal"><span class="dot"></span>${esc(nomCal(e))}${e.cal === '2' && e.categoriaNom ? ' · ' + esc(e.categoriaNom) : ''}</span>
      <h2>${esc(e.titol)}</h2></div>
      <button type="button" class="fitxa-x" data-close aria-label="Tanca">×</button>
    </div>
    <div class="fitxa-files">
      ${fila('Quan', quan)}
      ${e.lloc ? fila('On', esc(e.lloc)) : ''}
      ${e.descripcio ? fila('Descripció', `<div class="desc">${esc(e.descripcio)}</div>`) : ''}
      ${veuEt ? fila('Qui ho veu', e.etiquetes.length ? e.etiquetes.map(t => xipEtiqueta(t, e.noms?.[t])).join(' ') : '<small class="muted">només l\'equip directiu</small>') : ''}
    </div>
    <div class="fitxa-peu">${enllacsEv(e)}</div>
  </div>`, dlg => activaIcs(dlg, e));
}

async function fitxaEdita(d, e, refresca, P) {
  P ??= ambServidor ? await perfil() : null;
  const propi = e ? !!e.propi : !(ambServidor && ['admin', 'professor'].includes(P?.rol));
  const ara = isoDia(new Date());
  const v = e || { titol: '', cal: propi ? 'propi' : (P?.rol === 'admin' ? '2' : '3'), inici: ara + 'T18:00', fi: ara + 'T19:00', totElDia: false, lloc: '', descripcio: '', etiquetes: [], noms: {}, categoria: 'concerts' };
  const cals = Object.entries(CALENDARIS).filter(([id]) => P?.rol === 'admin' || !CALENDARIS[id].sensible);
  const diaFi = fiInclusiu(v);
  const llocs = [...new Set(d.esdeveniments.map(x => x.lloc).filter(Boolean))].sort().slice(0, 300);
  const selCal = propi
    ? `<select name="categoria">${(d.categories || []).map(c => `<option value="${c.clau}" ${c.clau === v.categoria ? 'selected' : ''}>${esc(c.nom)}</option>`).join('')}</select>`
    : `<select name="cal">${cals.map(([id, c]) => `<option value="${id}" ${id === String(v.cal) ? 'selected' : ''}>${esc(c.nom)}</option>`).join('')}</select>`;
  modal(`<form class="fitxa-ev" data-f style="--c:${e ? colorEv(e) : (propi ? PROPI.color : colors[v.cal] || CALENDARIS[v.cal]?.color || '#8b8d98')}">
    <div class="fitxa-cap">
      <div><h2>${e ? 'Modifica l\'esdeveniment' : (propi ? 'Nova activitat pròpia' : 'Nou esdeveniment')}</h2>
        ${e?.font === 'gwido' ? '<small class="fitxa-avis">Ve del Gwido: si el canviau aquí, les còpies noves del Gwido ja no el tocaran.</small>' : ''}
        ${propi ? '<small class="fitxa-avis">Activitat pròpia: es guarda només en aquest navegador.</small>' : ''}</div>
      <div class="fitxa-botons">
        <button class="btn" data-desa>Desa</button>
        ${e ? '<button type="button" class="btn btn-ghost" data-nou-copia title="Desa una còpia com a esdeveniment nou i deixa aquest tal com era">Desa com a nou</button>' : ''}
        <button type="button" class="fitxa-x" data-close aria-label="Tanca">×</button>
      </div>
    </div>
    <div class="fitxa-files">
      ${fila(propi ? 'Tipus' : 'Calendari', `<span class="fitxa-sel"><span class="dot"></span>${selCal}</span>`)}
      ${fila('Títol <b class="req">*</b>', `<input type="text" name="titol" required value="${esc(v.titol)}" placeholder="Què és?">`)}
      ${fila('Quan', `<div class="fitxa-quan">
          <span class="fitxa-moment"><span class="fitxa-a fitxa-de">de</span><input type="date" name="dia" required value="${esc(v.inici.slice(0, 10))}" aria-label="Dia d'inici">
          <input type="time" name="hIni" step="300" value="${esc(v.totElDia ? '18:00' : v.inici.slice(11, 16))}" aria-label="Hora d'inici" data-hora></span>
          <span class="fitxa-moment"><span class="fitxa-a">a</span>
          <input type="date" name="diaFi" value="${esc(diaFi)}" aria-label="Dia d'acabar">
          <input type="time" name="hFi" step="300" value="${esc(v.totElDia ? '19:00' : v.fi.slice(11, 16))}" aria-label="Hora d'acabar" data-hora></span>
          <label class="fitxa-check"><input type="checkbox" name="totElDia" ${v.totElDia ? 'checked' : ''}> Tot el dia</label>
        </div>`)}
      ${fila('Descripció', `<textarea name="descripcio" rows="2">${esc(v.descripcio || '')}</textarea>`)}
      ${fila('On', `<input type="text" name="lloc" value="${esc(v.lloc || '')}" list="llocs-ev" placeholder="Aula, auditori…"><datalist id="llocs-ev">${llocs.map(l => `<option>${esc(l)}</option>`).join('')}</datalist>`)}
      ${propi ? '' : fila('<span title="Cada persona etiquetada (i les famílies dels alumnes) ho veurà al seu calendari">Qui ho veu</span>', '<div data-etiquetes></div>')}
    </div>
    ${e ? `<div class="fitxa-peu">${enllacsEv(e)}<button type="button" class="btn btn-danger btn-sm" data-esborra style="margin-left:auto">Esborra</button></div>` : ''}
  </form>`, dlg => {
    const f = $('[data-f]', dlg);
    activaIcs(dlg, e || v);
    const llegeixEt = propi ? () => ({}) : selectorEtiquetes($('[data-etiquetes]', dlg), v.etiquetes || [], v.noms || {});
    // El color de la finestra segueix el calendari triat
    if (f.cal) f.cal.onchange = () => f.style.setProperty('--c', colors[f.cal.value] || CALENDARIS[f.cal.value]?.color || '#8b8d98');
    const hores = () => $$('[data-hora]', dlg).forEach(i => { i.hidden = f.totElDia.checked; });
    f.totElDia.onchange = hores; hores();
    // L'hora d'acabar segueix la d'inici (mateixa durada) i el dia final, el d'inici
    const m = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
    let hAbans = f.hIni.value, dAbans = f.dia.value;
    f.hIni.onchange = () => {
      const dur = m(f.hFi.value) - m(hAbans);
      if (f.hIni.value && dur > 0) { const n = Math.min(m(f.hIni.value) + dur, 23 * 60 + 55); f.hFi.value = `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }
      hAbans = f.hIni.value;
    };
    f.dia.onchange = () => {
      if (f.dia.value && dAbans && f.diaFi.value) { const dies = (dataLocal(f.diaFi.value) - dataLocal(dAbans)) / 864e5; f.diaFi.value = isoDia(new Date(dataLocal(f.dia.value).getTime() + Math.max(0, Math.round(dies)) * 864e5)); }
      else if (!f.diaFi.value || f.diaFi.value < f.dia.value) f.diaFi.value = f.dia.value;
      dAbans = f.dia.value;
    };
    const desa = async comNou => {
      if (!f.reportValidity()) return;
      const x = Object.fromEntries(new FormData(f));
      const tot = f.totElDia.checked, dFi = x.diaFi || x.dia;
      if (dFi < x.dia) { toast('El dia final ha de ser el mateix o posterior'); return; }
      const inici = tot ? x.dia + 'T00:00:00' : `${x.dia}T${x.hIni}:00`;
      const fi = tot ? isoDia(new Date(dataLocal(dFi).getTime() + 864e5)) + 'T00:00:00' : `${dFi}T${x.hFi}:00`;
      if (!tot && fi <= inici) { toast('L\'hora d\'acabar ha de ser després de la d\'inici'); return; }
      const base = { titol: x.titol.trim(), inici, fi, totElDia: tot, lloc: x.lloc.trim(), descripcio: x.descripcio.trim() };
      const vell = comNou ? null : e;
      if (propi) {
        const nou = { id: vell?.id || 'p' + Date.now(), categoria: x.categoria, ...base, curs: cursDe(inici) };
        store.set('cal.propis', [...propis().filter(y => y.id !== nou.id), nou]);
        dlg.close(); toast(comNou ? 'Còpia desada' : 'Activitat desada'); refresca(); return;
      }
      const { etiquetes, noms } = llegeixEt();
      const nou = { ...(e || {}), ...base, id: vell?.id || 'a' + Date.now().toString(36), cal: x.cal, etiquetes, noms,
        font: vell?.font || 'app', editat: true, creador: vell?.creador || (P?.rol === 'admin' ? '' : P?.email || '') };
      $$('.fitxa-botons .btn', dlg).forEach(b => b.disabled = true);
      try { await esdevenimentsServidor.desa(nou); dlg.close(); toast(comNou ? 'Còpia desada com a esdeveniment nou' : 'Esdeveniment desat'); refresca(); }
      catch (err) { $$('.fitxa-botons .btn', dlg).forEach(b => b.disabled = false); avisa('No s\'ha pogut desar: ' + err.message); }
    };
    f.onsubmit = ev => { ev.preventDefault(); desa(false); };
    const cn = $('[data-nou-copia]', dlg); if (cn) cn.onclick = () => desa(true);
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = async () => {
      if (!await confirma(propi ? `Vols esborrar «${e.titol}»?` : `Vols esborrar «${e.titol}»? Ningú no el veurà més.`, { ok: 'Esborra', perill: true })) return;
      if (propi) { store.set('cal.propis', propis().filter(y => y.id !== e.id)); dlg.close(); refresca(); return; }
      try { await esdevenimentsServidor.esborra(e.id); dlg.close(); toast('Esdeveniment esborrat'); refresca(); } catch (err) { avisa(err.message); }
    };
    if (!e) f.titol.focus();
  });
}

// ---------- Esdeveniments compartits (servidor): editar i etiquetar ----------
const ICONES = { tothom: '◉', professorat: '♪', alumnat: '☺', prof: '♪', grup: '☷', alumne: '☺' };
const tipusEt = t => t.includes(':') ? t.slice(0, t.indexOf(':')) : t;
const xipEtiqueta = (t, nom, treu) => `<span class="xip-et xip-${tipusEt(t)}" data-et="${esc(t)}">${ICONES[tipusEt(t)] || '•'} ${esc(nom || NOMS_ETIQUETES_BASE[t] || t)}${treu ? ` <button type="button" class="xip-treu" data-treu="${esc(t)}" aria-label="Treu">×</button>` : ''}</span>`;

// Opcions per etiquetar: tothom, professorat, alumnat, cada professor, cada grup i cada alumne que pot veure qui edita
async function opcionsEtiquetes() {
  const op = Object.entries(NOMS_ETIQUETES_BASE).map(([id, nom]) => ({ id, nom, sub: 'general' }));
  try {
    const { carregaModel } = await import('./horaris.js');
    const M = await carregaModel();
    if (M) {
      for (const p of Object.values(M.profs).filter(p => p.complet && !p.ex && !p.fora).sort((a, b) => a.complet.localeCompare(b.complet, 'ca'))) op.push({ id: 'prof:' + p.id, nom: p.complet, sub: 'professor/a' });
      for (const g of Object.values(M.grups).filter(g => g.permanent).sort((a, b) => a.mostra.localeCompare(b.mostra, 'ca', { numeric: true }))) op.push({ id: 'grup:' + g.id, nom: g.mostra, sub: `grup · ${g.programa}` });
      for (const a of Object.values(M.alumnes).sort((a, b) => a.nom.localeCompare(b.nom, 'ca'))) op.push({ id: 'alumne:' + a.id, nom: a.nom, sub: 'alumne/a' });
    }
  } catch (err) { console.warn(err); }
  return op;
}

function selectorEtiquetes(cont, inicials, noms) {
  const triades = new Map(inicials.map(t => [t, noms[t] || NOMS_ETIQUETES_BASE[t] || t]));
  let opcions = Object.entries(NOMS_ETIQUETES_BASE).map(([id, nom]) => ({ id, nom, sub: 'general' }));
  cont.innerHTML = `<div class="sel-et">
      <div class="sel-et-xips" data-xips></div>
      <input type="search" placeholder="Grup, professor, alumne… o «tot»" aria-label="Afegeix qui ho veu" data-cerca-et autocomplete="off">
      <div class="sel-et-llista" data-llista hidden></div>
    </div>
    <div class="chips" style="margin-top:6px">${Object.entries(NOMS_ETIQUETES_BASE).map(([id, nom]) => `<button type="button" class="chip" data-rapid="${id}">+ ${esc(nom)}</button>`).join('')}</div>`;
  const xips = $('[data-xips]', cont), inp = $('[data-cerca-et]', cont), ll = $('[data-llista]', cont);
  const pintaXips = () => { xips.innerHTML = [...triades].map(([t, n]) => xipEtiqueta(t, n, true)).join('') || '<small class="muted">Ningú etiquetat: només ho veurà l\'equip directiu.</small>'; };
  const afegeix = (id, nom) => { triades.set(id, nom); pintaXips(); inp.value = ''; ll.hidden = true; inp.focus(); };
  const cerca = () => {
    const q = normalitza(inp.value.trim());
    if (!q) { ll.hidden = true; return; }
    const r = opcions.filter(o => !triades.has(o.id) && normalitza(o.nom + ' ' + o.sub).includes(q)).slice(0, 12);
    ll.innerHTML = r.map((o, i) => `<button type="button" class="${i ? '' : 'actiu'}" data-op="${esc(o.id)}">${ICONES[tipusEt(o.id)] || '•'} ${esc(o.nom)} <small class="muted">${esc(o.sub)}</small></button>`).join('') || '<small class="muted" style="padding:6px 10px;display:block">Cap coincidència</small>';
    ll.hidden = false;
  };
  inp.oninput = cerca;
  inp.onkeydown = ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); const b = $('[data-op]', ll); if (b && !ll.hidden) b.click(); }
    if (ev.key === 'Escape') { ll.hidden = true; }
  };
  ll.onclick = ev => { const b = ev.target.closest('[data-op]'); if (b) { const o = opcions.find(x => x.id === b.dataset.op); afegeix(o.id, o.nom); } };
  xips.onclick = ev => { const b = ev.target.closest('[data-treu]'); if (b) { triades.delete(b.dataset.treu); pintaXips(); } };
  $$('[data-rapid]', cont).forEach(b => b.onclick = () => afegeix(b.dataset.rapid, NOMS_ETIQUETES_BASE[b.dataset.rapid]));
  pintaXips();
  opcionsEtiquetes().then(o => { opcions = o; if (inp.value) cerca(); });
  return () => ({ etiquetes: [...triades.keys()], noms: Object.fromEntries(triades) });
}

function finestraSubscripcio(d, base) {
  const publicat = !/^(localhost|127\.|file:)/.test(location.hostname) && location.protocol.startsWith('http');
  const fila = (nom, url) => `<div style="margin-bottom:12px"><strong>${nom}</strong>
    <div class="sub-url"><input type="text" readonly value="${esc(url)}"><button class="btn btn-ghost btn-sm" data-copia="${esc(url)}">Copia</button><a class="btn btn-sm" target="_blank" rel="noopener" href="${subscripcioGoogle(url)}">Google</a></div></div>`;
  modal(`
    <h2>Subscripció a Google Calendar</h2>
    <p>Una subscripció s'actualitza tota sola: quan el centre afegeix o canvia una activitat al Gwido, apareix al vostre calendari (Google la refresca cada poques hores).</p>
    ${publicat ? '' : '<p class="note warn">Ara l\'aplicació s\'executa en local: aquests enllaços funcionaran quan estigui publicada (GitHub Pages o un altre servidor).</p>'}
    ${fila('Tot el calendari', base + 'calendari.ics')}
    <details><summary style="cursor:pointer;margin-bottom:10px">Calendaris per tipus</summary>
      ${d.categories.map(c => fila(c.nom, `${base}calendaris/${c.clau}.ics`)).join('')}
    </details>
    <p class="muted" style="font-size:.85rem">A Google Calendar (ordinador): <em>Altres calendaris → + → Des d'un URL</em> i enganxau-hi l'enllaç. També funciona a Apple Calendar i Outlook.</p>
    <div class="actions"><button class="btn btn-ghost" data-close>Tanca</button></div>`, dlg => {
    $$('[data-copia]', dlg).forEach(b => b.onclick = () => copia(b.dataset.copia));
  });
}

export function properes(d, n = 6) {
  const avui = isoDia(new Date());
  return senseRepetits(d.tots.filter(e => e.fi.slice(0, 10) >= avui && (e.cal === '2' || e.cal === '3' || e.propi || e.font === 'app') && !/reuni[oó] horaris|atenci[oó] a les fam/i.test(e.titol))).slice(0, n);
}
export { de };
