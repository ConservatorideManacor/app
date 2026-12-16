import { $, $$, esc, MESOS, DIES, dataLocal, isoDia, hora, dataLlarga, de, modal, descarrega, copia, toast, normalitza, store, urlBase } from './util.js';
import { generaICS, enllacGoogle, subscripcioGoogle } from './ics.js';
import { ambServidor } from './servidor.js';
// Amb servidor, només l'equip directiu copia els calendaris del Gwido
const potCopiar = () => !ambServidor || document.body.classList.contains('rol-admin');
import { carregaTot, importaCopia, copiaLocal, google, codiMarcador, cursDe, CALENDARIS } from './calendaris.js';
import { configurat, connectat, obteToken } from './google.js';

const estat = {
  vista: store.get('cal.vista', 'mes'),
  mes: null,
  ref: null, // dia de referència de les vistes Setmana i Dia
  ocults: store.get('cal.ocults', []), // calendaris desmarcats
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

function filtrats(d) {
  const q = normalitza(estat.cerca);
  return d.tots.filter(e => !estat.ocults.includes(e.cal)
    && (!estat.tipus || e.cal !== '2' || e.categoria === estat.tipus)
    && (estat.curs === 'tots' || e.curs === estat.curs)
    && (!q || normalitza(e.titol + ' ' + e.lloc + ' ' + e.descripcio).includes(q)));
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
  const cursos = [...new Set(d.tots.map(e => e.curs))].sort().reverse();
  const base = urlBase();
  const refresca = () => vistaCalendari(main);
  const visibles = () => d.calendaris.filter(c => !estat.ocults.includes(c.clau)).length;

  main.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">Calendari</span><h1>Calendaris del centre</h1>
      <p>Tots els calendaris del Gwido en un sol lloc. Marcau els que vulgueu veure i compartiu cada calendari amb les persones que vulgueu.</p></div>
      <div class="toolbar" style="margin:0">
        <button class="btn btn-ghost" data-nou>＋ Activitat</button>
        <button class="btn btn-ghost" data-subscriu>Subscripció</button>
      </div>
    </div>
    <div class="cal-layout">
      <aside class="cal-side">
        <div class="cal-side-head"><strong>Calendaris</strong><small data-comptador>${visibles()}/${d.calendaris.length}</small></div>
        <div class="cal-side-tots"><button class="link" data-tots="1">Tots</button> · <button class="link" data-tots="0">Cap</button></div>
        <ul class="cal-list">
          ${d.calendaris.map(c => `<li>
            <label><input type="checkbox" data-cal="${c.clau}" ${estat.ocults.includes(c.clau) ? '' : 'checked'} style="--c:${c.color}"><span>${esc(c.nom)}</span></label>
            <small>${c.n}</small>
            ${c.clau !== 'propi' ? `<button class="icon-btn icon-sm" data-comparteix="${c.clau}" title="Comparteix «${esc(c.nom)}»" aria-label="Comparteix ${esc(c.nom)}"><svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.6M8.2 13.2l7.6 4.6"/></svg></button>` : '<span></span>'}
          </li>`).join('')}
        </ul>
        <div class="cal-side-foot">
          ${d.copia
            ? `<small>Còpia del Gwido: ${new Date(d.copia.exportat).toLocaleString('ca', { dateStyle: 'short', timeStyle: 'short' })}</small>${potCopiar() ? '<button class="btn btn-ghost btn-sm" data-actualitza>Actualitza des del Gwido</button>' : ''}`
            : potCopiar() ? `<p class="note">Ara només es veu el calendari públic. Per veure'ls tots, copiau-los del Gwido.</p><button class="btn btn-sm" data-actualitza>Copia els calendaris del Gwido</button>`
            : `<p class="note">Ara només es veu el calendari públic. Els altres hi sortiran quan l'equip directiu els copiï del Gwido.</p>`}
          ${configurat() && !connectat() ? '<button class="btn btn-ghost btn-sm" data-google>Inicia sessió amb Google</button>' : ''}
        </div>
      </aside>
      <section class="cal-main">
        <div class="toolbar">
          <input class="grow" type="search" placeholder="Cerca…" value="${esc(estat.cerca)}" data-cerca>
          <select data-tipus style="width:auto" title="Tipus d'activitat (calendari Activitats)">
            <option value="">Tots els tipus</option>
            ${d.categories.map(c => `<option value="${c.clau}" ${estat.tipus === c.clau ? 'selected' : ''}>${c.nom}</option>`).join('')}
          </select>
          <select data-curs style="width:auto">
            <option value="tots">Tots els cursos</option>
            ${cursos.map(c => `<option ${c === estat.curs ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
          <div class="seg" role="group" aria-label="Vista">
            ${[['mes', 'Mes'], ['setmana', 'Setmana'], ['dia', 'Dia'], ['agenda', 'Agenda']].map(([k, n]) => `<button data-vista="${k}" aria-pressed="${estat.vista === k}">${n}</button>`).join('')}
          </div>
          <button class="icon-btn" data-exporta title="Descarrega un .ics amb el que es veu ara" aria-label="Exporta .ics"><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/></svg></button>
        </div>
        <div data-cos></div>
      </section>
    </div>`;

  const pinta = () => {
    const llista = filtrats(d);
    const cos = $('[data-cos]', main);
    if (estat.vista === 'mes') pintaMes(cos, llista, d);
    else if (estat.vista === 'setmana') pintaTemps(cos, llista, d, 7);
    else if (estat.vista === 'dia') pintaTemps(cos, llista, d, 1);
    else pintaAgenda(cos, llista);
    $('[data-comptador]', main).textContent = `${visibles()}/${d.calendaris.length}`;
    store.set('cal.ocults', estat.ocults);
    store.set('cal.vista', estat.vista);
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
  $('[data-exporta]', main).onclick = () => {
    const l = filtrats(d);
    descarrega('conservatori-manacor.ics', generaICS(l), 'text/calendar');
    toast(`${l.length} esdeveniments exportats`);
  };
  $('[data-subscriu]', main).onclick = () => finestraSubscripcio(d, base);
  $('[data-nou]', main).onclick = () => editaPropi(d, null, refresca);
  const act = $('[data-actualitza]', main);
  if (act) act.onclick = () => finestraCopia(d, refresca);
  const g = $('[data-google]', main);
  if (g) g.onclick = async () => { try { await obteToken(); refresca(); } catch (err) { alert(err.message); } };
  main.onclick = e => {
    const sh = e.target.closest('[data-comparteix]');
    if (sh) { finestraComparteix(d.calendaris.find(c => c.clau === sh.dataset.comparteix), d, refresca); return; }
    const b = e.target.closest('[data-ev]');
    if (b) obreEsdeveniment(d.tots.find(x => String(x.id) === b.dataset.ev), d, refresca);
    const m = e.target.closest('[data-mou]');
    if (m) {
      const n = Number(m.dataset.mou);
      if (estat.vista === 'mes') estat.mes = new Date(estat.mes.getFullYear(), estat.mes.getMonth() + n, 1);
      else { estat.ref = new Date(estat.ref); estat.ref.setDate(estat.ref.getDate() + n * (estat.vista === 'setmana' ? 7 : 1)); }
      pinta();
    }
    if (e.target.closest('[data-avui]')) { const a = new Date(); estat.mes = new Date(a.getFullYear(), a.getMonth(), 1); estat.ref = new Date(a.getFullYear(), a.getMonth(), a.getDate()); pinta(); }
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
      } catch (err) { alert(err.message); }
    };
    $('[data-tria]', dlg).onclick = () => f.click();
    f.onchange = () => f.files[0] && importa(f.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && importa(e.dataTransfer.files[0]); };
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = async () => { if (!confirm('Esborrar la còpia dels calendaris interns d\'aquest navegador?')) return; await copiaLocal.esborra(); dlg.close(); refresca(); };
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
        <li><button class="btn btn-sm" data-ics>⤓ Descarrega «${esc(cal.nom)}» (.ics, ${evs.length} esdeveniments)</button></li>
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
    <div class="actions"><button class="btn btn-ghost btn-sm" data-ics>⤓ .ics</button><button class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button></div>`, async dlg => {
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
        catch (err) { alert(err.message); }
      };
      $$('[data-treu]', cos).forEach(b => b.onclick = async () => {
        if (!confirm('Treure l\'accés a aquesta persona?')) return;
        try { await google.retira(cal.gcalId, b.dataset.treu); pintaPermisos(); } catch (err) { alert(err.message); }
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
    const festiu = franges.some(f => /festiu|vacances|no lectiu/i.test(f.titol));
    html += `<div class="day ${dia.getMonth() !== m.getMonth() ? 'fora' : ''} ${iso === avui ? 'avui' : ''} ${festiu ? 'festiu' : ''}">
      <button class="dn" data-dia-mes="${iso}" aria-label="Veure el ${dia.getDate()}">${dia.getDate()}</button>
      ${franges.map(f => `<span class="franja" title="${esc(f.titol)}">${esc(f.titol)}</span>`).join('')}
      ${evs.slice(0, 3).map(e => `<button class="ev" style="--c:${colorEv(e)}" data-ev="${e.id}" title="${esc(e.titol)}">${hora(e.inici) && e.inici.slice(0, 10) === iso ? `<b>${hora(e.inici)}</b> ` : ''}${esc(e.titol)}</button>`).join('')}
      ${evs.length > 3 ? `<button class="more" data-dia-mes="${iso}">+${evs.length - 3} més</button>` : ''}
    </div>`;
  }
  cos.innerHTML = html + '</div>';
}

// Vistes Setmana i Dia: graella horària com la del Gwido
const H_INI = 8, H_FI = 22, PX = 44; // franja visible i píxels per hora
function pintaTemps(cos, llista, d, n) {
  const ref = estat.ref;
  const inici = new Date(ref);
  if (n === 7) inici.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
  const dies = Array.from({ length: n }, (_, i) => { const x = new Date(inici); x.setDate(inici.getDate() + i); return x; });
  const avui = isoDia(new Date());
  const fi = dies.at(-1);
  const titol = n === 1
    ? dataLlarga(isoDia(ref))
    : inici.getMonth() === fi.getMonth()
      ? `${inici.getDate()} – ${fi.getDate()} ${de(MESOS[fi.getMonth()])} ${fi.getFullYear()}`
      : `${inici.getDate()} ${de(MESOS[inici.getMonth()])} – ${fi.getDate()} ${de(MESOS[fi.getMonth()])} ${fi.getFullYear()}`;
  const cols = `56px repeat(${n}, minmax(0, 1fr))`;
  const etiqueta = n === 7 ? 'Setmana' : 'Dia';
  let html = `<div class="cal-head">
      <h2>${titol}</h2>
      <button class="icon-btn" data-mou="-1" aria-label="${etiqueta} anterior">‹</button>
      <button class="icon-btn" data-mou="1" aria-label="${etiqueta} següent">›</button>
      <button class="btn btn-ghost btn-sm" data-avui>Avui</button>
    </div>
    <div class="tg" style="--cols:${cols};--px:${PX}px">
      <div class="tg-row tg-head"><div></div>${dies.map(x => { const iso = isoDia(x); return `<button class="tg-dh ${iso === avui ? 'avui' : ''}" data-dia-mes="${iso}"><small>${DIES[(x.getDay() + 6) % 7]}</small> <b>${x.getDate()}</b></button>`; }).join('')}</div>
      <div class="tg-row tg-allday"><div class="tg-lab">tot el dia</div>${dies.map(x => {
        const iso = isoDia(x);
        const fr = d.franges.filter(f => f.inici <= iso && iso <= f.fi);
        const evs = llista.filter(e => tocaDia(e, iso) && (e.totElDia || e.inici.slice(0, 10) !== e.fi.slice(0, 10)));
        return `<div class="tg-cell">${fr.map(f => `<span class="franja">${esc(f.titol)}</span>`).join('')}${evs.map(e => `<button class="ev" style="--c:${colorEv(e)}" data-ev="${e.id}" title="${esc(e.titol)}">${esc(e.titol)}</button>`).join('')}</div>`;
      }).join('')}</div>
      <div class="tg-row tg-body"><div class="tg-hores">${Array.from({ length: H_FI - H_INI }, (_, i) => `<span style="top:${i * PX}px">${H_INI + i}:00</span>`).join('')}</div>
      ${dies.map(x => {
        const iso = isoDia(x);
        const evs = llista.filter(e => !e.totElDia && e.inici.slice(0, 10) === iso && e.fi.slice(0, 10) === iso);
        const festiu = d.franges.some(f => f.inici <= iso && iso <= f.fi && /festiu|vacances|no lectiu/i.test(f.titol));
        return `<div class="tg-col ${iso === avui ? 'avui' : ''} ${festiu ? 'festiu' : ''}" style="height:${(H_FI - H_INI) * PX}px">${col(evs)}${iso === avui ? araLinia() : ''}</div>`;
      }).join('')}</div>
    </div>`;
  cos.innerHTML = html;
  const ara = cos.querySelector('.tg-ara') || cos.querySelector('.tg-ev');
  if (ara) cos.querySelector('.tg-body').scrollTop = Math.max(0, ara.offsetTop - 60);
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
      const top = Math.max(0, (it.a - H_INI * 60) / 60 * PX), h = Math.max(18, (it.b - it.a) / 60 * PX);
      const w = 100 / carrils.length;
      html += `<button class="tg-ev" style="--c:${colorEv(it.e)};top:${top}px;height:${h}px;left:calc(${it.c * w}% + 1px);width:calc(${w}% - 3px)" data-ev="${it.e.id}" title="${esc(it.e.titol)}">
        <b>${hora(it.e.inici)}–${hora(it.e.fi)}</b> ${esc(it.e.titol)}${it.e.lloc && h > 40 ? `<small>${esc(it.e.lloc)}</small>` : ''}</button>`;
    }
  }
  return html;
}
function araLinia() {
  const a = new Date(), m = a.getHours() * 60 + a.getMinutes();
  if (m < H_INI * 60 || m > H_FI * 60) return '';
  return `<span class="tg-ara" style="top:${(m - H_INI * 60) / 60 * PX}px"></span>`;
}

function pintaAgenda(cos, llista) {
  if (!llista.length) { cos.innerHTML = '<div class="card empty">Cap activitat amb aquests filtres.</div>'; return; }
  const avui = isoDia(new Date());
  let html = '', diaActual = '';
  for (const e of llista) {
    const dia = e.inici.slice(0, 10);
    if (dia !== diaActual) {
      diaActual = dia;
      html += `<div class="agenda-day" id="d-${dia}" ${dia >= avui && !html.includes('data-primer') ? 'data-primer' : ''}>${dataLlarga(dia)}</div>`;
    }
    const fi = e.fi.slice(0, 10);
    const multi = e.totElDia ? (fi > dia && isoDia(new Date(dataLocal(fi) - 864e5)) !== dia) : fi !== dia;
    html += `<div class="agenda-item" style="--c:${colorEv(e)}" data-ev="${e.id}" role="button" tabindex="0">
      <time>${e.totElDia ? 'Tot el dia' : hora(e.inici) + '–' + hora(e.fi)}</time>
      <div><strong>${esc(e.titol)}</strong>${e.propi ? ' <span class="tag">propi</span>' : ''}<br><small>${esc(e.lloc || '')}${multi ? (e.lloc ? ' · ' : '') + 'fins al ' + dataLlarga(e.totElDia ? isoDia(new Date(dataLocal(fi) - 864e5)) : fi) : ''}</small></div>
      <span class="tag">${esc(e.cal === '2' ? e.categoriaNom : (CALENDARIS[e.cal]?.nom || e.categoriaNom))}</span>
    </div>`;
  }
  cos.innerHTML = `<p class="muted">${llista.length} activitats</p>` + html;
  const objectiu = estat.saltaA ? (cos.querySelector(`#d-${estat.saltaA}`) || cos.querySelector('[data-primer]')) : cos.querySelector('[data-primer]');
  estat.saltaA = null;
  objectiu?.scrollIntoView({ block: 'start' });
  cos.onkeydown = ev => { if (ev.key === 'Enter' && ev.target.dataset.ev) ev.target.click(); };
}

export function obreEsdeveniment(e, d, refresca) {
  if (!e) return;
  const fiInclusiu = e.totElDia ? isoDia(new Date(dataLocal(e.fi) - 864e5)) : e.fi.slice(0, 10);
  const quan = e.totElDia
    ? (fiInclusiu !== e.inici.slice(0, 10) ? `Del ${dataLlarga(e.inici)} al ${dataLlarga(fiInclusiu)}` : dataLlarga(e.inici)) + ' · tot el dia'
    : `${dataLlarga(e.inici)} · ${hora(e.inici)}–${hora(e.fi)}${fiInclusiu !== e.inici.slice(0, 10) ? ' (fins al ' + dataLlarga(fiInclusiu) + ')' : ''}`;
  modal(`
    <span class="tag"><span class="dot" style="--c:${colorEv(e)};display:inline-block;margin-right:5px"></span>${esc(CALENDARIS[e.cal]?.nom || (e.propi ? 'Les meves activitats' : 'Calendari'))}</span>${e.cal === '2' ? ` <span class="tag">${esc(e.categoriaNom)}</span>` : ''}
    ${e.propi ? '<span class="tag">activitat pròpia (només en aquest navegador)</span>' : ''}
    <h2 style="margin-top:10px">${esc(e.titol)}</h2>
    <p><strong>${quan}</strong>${e.lloc ? `<br>${esc(e.lloc)}` : ''}</p>
    ${e.descripcio ? `<div class="desc">${esc(e.descripcio)}</div>` : ''}
    <div class="actions">
      <a class="btn" href="${enllacGoogle(e)}" target="_blank" rel="noopener">Afegeix a Google Calendar</a>
      <button class="btn btn-ghost" data-ics>⤓ .ics</button>
      ${e.lloc ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(e.lloc + ', Manacor')}">Mapa</a>` : ''}
      ${e.propi ? '<button class="btn btn-ghost" data-edita>Edita</button><button class="btn btn-danger" data-esborra>Esborra</button>' : ''}
      <button class="btn btn-ghost" data-close style="margin-left:auto">Tanca</button>
    </div>`, dlg => {
    $('[data-ics]', dlg).onclick = () => descarrega(`${normalitza(e.titol).replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.ics`, generaICS([e]), 'text/calendar');
    const ed = $('[data-edita]', dlg);
    if (ed) ed.onclick = () => editaPropi(d, e, refresca);
    const es = $('[data-esborra]', dlg);
    if (es) es.onclick = () => {
      if (!confirm('Vols esborrar aquesta activitat pròpia?')) return;
      store.set('cal.propis', propis().filter(x => x.id !== e.id));
      dlg.close();
      refresca();
    };
  });
}

function editaPropi(d, e, refresca) {
  const v = e || { titol: '', inici: isoDia(new Date()) + 'T18:00', fi: isoDia(new Date()) + 'T19:00', lloc: '', descripcio: '', categoria: 'concerts', totElDia: false };
  modal(`
    <h2>${e ? 'Edita' : 'Nova'} activitat pròpia</h2>
    <p class="note">Per a activitats que no són al Gwido (assajos interns, reunions de departament…). Es guarden en aquest navegador i surten a l'exportació .ics.</p>
    <form class="form" data-f>
      <label class="full">Títol<input type="text" name="titol" required value="${esc(v.titol)}"></label>
      <label>Inici<input type="datetime-local" name="inici" required value="${esc(v.inici.slice(0, 16))}"></label>
      <label>Fi<input type="datetime-local" name="fi" required value="${esc(v.fi.slice(0, 16))}"></label>
      <label>Tipus<select name="categoria">${d.categories.map(c => `<option value="${c.clau}" ${c.clau === v.categoria ? 'selected' : ''}>${c.nom}</option>`).join('')}</select></label>
      <label>Lloc<input type="text" name="lloc" value="${esc(v.lloc)}" list="llocs"></label>
      <datalist id="llocs">${[...new Set(d.esdeveniments.map(x => x.lloc).filter(Boolean))].sort().map(l => `<option>${esc(l)}</option>`).join('')}</datalist>
      <label class="full">Descripció<textarea name="descripcio" rows="3">${esc(v.descripcio)}</textarea></label>
      <div class="actions full"><button class="btn">Desa</button><button type="button" class="btn btn-ghost" data-close>Cancel·la</button></div>
    </form>`, dlg => {
    $('[data-f]', dlg).onsubmit = ev => {
      ev.preventDefault();
      const f = Object.fromEntries(new FormData(ev.target));
      if (f.fi < f.inici) { toast('La fi ha de ser posterior a l\'inici'); return; }
      const nou = { ...f, id: e?.id || 'p' + Date.now(), totElDia: false, curs: cursDe(f.inici) };
      store.set('cal.propis', [...propis().filter(x => x.id !== nou.id), nou]);
      dlg.close();
      toast('Activitat desada');
      refresca();
    };
  });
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
    <p class="muted" style="font-size:.85rem">A Google Calendar (ordinador): <em>Altres calendaris → ＋ → Des d'un URL</em> i enganxau-hi l'enllaç. També funciona a Apple Calendar i Outlook.</p>
    <div class="actions"><button class="btn btn-ghost" data-close>Tanca</button></div>`, dlg => {
    $$('[data-copia]', dlg).forEach(b => b.onclick = () => copia(b.dataset.copia));
  });
}

export function properes(d, n = 6) {
  const avui = isoDia(new Date());
  return d.tots.filter(e => e.fi.slice(0, 10) >= avui && (e.cal === '2' || e.cal === '3' || e.propi) && !/reuni[oó] horaris|atenci[oó] a les fam/i.test(e.titol)).slice(0, n);
}
export { de };
