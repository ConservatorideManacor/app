import { $, $$, esc, dades, MESOS, DIES, dataLocal, isoDia, hora, dataLlarga, de, modal, descarrega, copia, toast, normalitza, store, urlBase } from './util.js';
import { generaICS, enllacGoogle, subscripcioGoogle } from './ics.js';

const estat = {
  vista: store.get('cal.vista', 'mes'),
  mes: null,
  filtres: store.get('cal.filtres', null),
  cerca: '',
  curs: 'tots',
};

// Esdeveniments propis (no són al Gwido): es guarden en aquest navegador i s'exporten amb la resta
const propis = () => store.get('cal.propis', []);

export async function carregaEsdeveniments() {
  const d = await dades('esdeveniments');
  const tots = [...d.esdeveniments, ...propis().map(e => ({ ...e, propi: true, categoriaNom: d.categories.find(c => c.clau === e.categoria)?.nom || 'Altres' }))];
  tots.sort((a, b) => a.inici.localeCompare(b.inici));
  return { ...d, tots };
}

function filtrats(d) {
  const q = normalitza(estat.cerca);
  return d.tots.filter(e => estat.filtres.includes(e.categoria)
    && (estat.curs === 'tots' || e.curs === estat.curs)
    && (!q || normalitza(e.titol + ' ' + e.lloc + ' ' + e.descripcio).includes(q)));
}

const color = cat => `var(--c-${cat})`;

// Un esdeveniment "toca" el dia si hi comença o hi continua (fi exclusiva als de tot el dia)
function tocaDia(e, dia) {
  const ini = e.inici.slice(0, 10);
  let fi = e.fi.slice(0, 10);
  if (e.totElDia && fi > ini) fi = isoDia(new Date(dataLocal(fi).getTime() - 864e5));
  return ini <= dia && dia <= fi;
}

export async function vistaCalendari(main) {
  const d = await carregaEsdeveniments();
  if (!estat.filtres) estat.filtres = d.categories.map(c => c.clau).filter(c => c !== 'reunions');
  if (!estat.mes) { const a = new Date(); estat.mes = new Date(a.getFullYear(), a.getMonth(), 1); }
  const cursos = [...new Set(d.tots.map(e => e.curs))].sort().reverse();
  const base = urlBase();

  main.innerHTML = `
    <div class="page-head">
      <div><span class="eyebrow">Calendari</span><h1>Activitats del centre</h1>
      <p>Sincronitzat amb el calendari públic del Gwido. Filtrau per tipus, cercau, afegiu qualsevol activitat al vostre Google Calendar o subscriviu-vos-hi perquè s'actualitzi tot sol.</p></div>
      <div class="toolbar" style="margin:0">
        <button class="btn btn-ghost" data-nou>＋ Activitat pròpia</button>
        <button class="btn" data-subscriu>Subscriu-t'hi a Google Calendar</button>
      </div>
    </div>
    <div class="toolbar">
      <input class="grow" type="search" placeholder="Cerca (títol, lloc, descripció)…" value="${esc(estat.cerca)}" data-cerca>
      <select data-curs style="width:auto">
        <option value="tots">Tots els cursos</option>
        ${cursos.map(c => `<option ${c === estat.curs ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <div class="chips" role="group" aria-label="Vista">
        <button class="chip" data-vista="mes" aria-pressed="${estat.vista === 'mes'}">Mes</button>
        <button class="chip" data-vista="agenda" aria-pressed="${estat.vista === 'agenda'}">Agenda</button>
      </div>
      <button class="btn btn-ghost btn-sm" data-exporta title="Descarrega un .ics amb el que es veu ara (filtres i cerca aplicats)">⤓ Exporta .ics</button>
    </div>
    <div class="chips" style="margin-bottom:16px" data-cats>
      ${d.categories.map(c => `<button class="chip" style="--c:${color(c.clau)}" data-cat="${c.clau}" aria-pressed="${estat.filtres.includes(c.clau)}"><span class="dot"></span>${c.nom} <small>${d.tots.filter(e => e.categoria === c.clau).length}</small></button>`).join('')}
    </div>
    <div data-cos></div>`;

  const pinta = () => {
    const llista = filtrats(d);
    const cos = $('[data-cos]', main);
    if (estat.vista === 'mes') pintaMes(cos, llista, d);
    else pintaAgenda(cos, llista);
    store.set('cal.filtres', estat.filtres);
    store.set('cal.vista', estat.vista);
  };

  $('[data-cerca]', main).oninput = e => {
    estat.cerca = e.target.value;
    if (estat.cerca && estat.vista === 'mes') { estat.vista = 'agenda'; $$('[data-vista]', main).forEach(b => b.setAttribute('aria-pressed', b.dataset.vista === 'agenda')); }
    pinta();
  };
  $('[data-curs]', main).onchange = e => { estat.curs = e.target.value; pinta(); };
  $$('[data-vista]', main).forEach(b => b.onclick = () => {
    estat.vista = b.dataset.vista;
    $$('[data-vista]', main).forEach(x => x.setAttribute('aria-pressed', x === b));
    pinta();
  });
  $$('[data-cat]', main).forEach(b => b.onclick = () => {
    const k = b.dataset.cat;
    estat.filtres = estat.filtres.includes(k) ? estat.filtres.filter(x => x !== k) : [...estat.filtres, k];
    b.setAttribute('aria-pressed', estat.filtres.includes(k));
    pinta();
  });
  $('[data-exporta]', main).onclick = () => {
    const l = filtrats(d);
    descarrega('conservatori-manacor.ics', generaICS(l), 'text/calendar');
    toast(`${l.length} activitats exportades`);
  };
  $('[data-subscriu]', main).onclick = () => finestraSubscripcio(d, base);
  $('[data-nou]', main).onclick = () => editaPropi(d, null, () => vistaCalendari(main));
  main.onclick = e => {
    const b = e.target.closest('[data-ev]');
    if (b) obreEsdeveniment(d.tots.find(x => String(x.id) === b.dataset.ev), d, () => vistaCalendari(main));
    const m = e.target.closest('[data-mou]');
    if (m) { estat.mes = new Date(estat.mes.getFullYear(), estat.mes.getMonth() + Number(m.dataset.mou), 1); pinta(); }
    if (e.target.closest('[data-avui]')) { const a = new Date(); estat.mes = new Date(a.getFullYear(), a.getMonth(), 1); pinta(); }
    const dia = e.target.closest('[data-dia-mes]');
    if (dia) { estat.vista = 'agenda'; estat.saltaA = dia.dataset.diaMes; $$('[data-vista]', main).forEach(x => x.setAttribute('aria-pressed', x.dataset.vista === 'agenda')); pinta(); }
  };
  pinta();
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
      <span class="dn">${dia.getDate()}</span>
      ${franges.map(f => `<span class="franja" title="${esc(f.titol)}">${esc(f.titol)}</span>`).join('')}
      ${evs.slice(0, 3).map(e => `<button class="ev" style="--c:${color(e.categoria)}" data-ev="${e.id}" title="${esc(e.titol)}">${hora(e.inici) && e.inici.slice(0, 10) === iso ? `<b>${hora(e.inici)}</b> ` : ''}${esc(e.titol)}</button>`).join('')}
      ${evs.length > 3 ? `<button class="more" data-dia-mes="${iso}">+${evs.length - 3} més</button>` : ''}
    </div>`;
  }
  cos.innerHTML = html + '</div>';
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
    html += `<div class="agenda-item" style="--c:${color(e.categoria)}" data-ev="${e.id}" role="button" tabindex="0">
      <time>${e.totElDia ? 'Tot el dia' : hora(e.inici) + '–' + hora(e.fi)}</time>
      <div><strong>${esc(e.titol)}</strong>${e.propi ? ' <span class="tag">propi</span>' : ''}<br><small>${esc(e.lloc || '')}${multi ? (e.lloc ? ' · ' : '') + 'fins al ' + dataLlarga(e.totElDia ? isoDia(new Date(dataLocal(fi) - 864e5)) : fi) : ''}</small></div>
      <span class="tag">${esc(e.categoriaNom)}</span>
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
    <span class="tag" style="background:color-mix(in srgb, ${color(e.categoria)} 15%, transparent);color:${color(e.categoria)}">${esc(e.categoriaNom)}</span>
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

function cursDe(iso) {
  const d = dataLocal(iso);
  const a = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return `${a}-${a + 1}`;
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
  return d.tots.filter(e => e.fi.slice(0, 10) >= avui && e.categoria !== 'reunions').slice(0, n);
}
export { de };
