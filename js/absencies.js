import { $, $$, esc, modal, toast, isoDia, dataLocal, avisa, fitxa } from './util.js';
import { carregaModel, hhmm, assigCurta } from './horaris.js';
import { perfil } from './servidor.js';
import {
  carrega, MARQUES, MOTIUS, MOTIUS_LLISTA, desaPrevista, esborraPrevista, desaControl, finestraPrevista, qui, esJust, esFalta, dc,
} from './assistencia.js';

/* Absències: el portal de les famílies i les justificacions
 * ---------------------------------------------------------------
 * Alumne o tutor/a: avisa per endavant que no vindrà (absència avisada, ja existia) i justifica
 * les faltes, retards i sortides que el professorat ha marcat com a no justificades.
 * Professorat i equip directiu: veuen les justificacions que envien les famílies i les accepten
 * (la marca passa a justificada, amb el motiu) o no (la família veu per què).
 *
 * Les justificacions es desen a la mateixa taula que les absències avisades («previstes»), amb
 * dades.tipus = 'justificacio' i dades.control = la clau de la llista: no cal cap taula nova.
 * Les famílies ja hi poden escriure i el professorat de l'alumne ja les pot llegir i esborrar.
 */

const DC = ['dl', 'dt', 'dc', 'dj', 'dv', 'ds', 'dg'];
const diaSet = iso => (dataLocal(iso).getDay() + 6) % 7;
const quan = c => `${DC[diaSet(c.data)]} ${dc(c.data)} · ${hhmm(c.ini)}`;
const grupId = (c, v) => v?.grup || c.grups?.[0];
const nomGrup = (M, c, v) => { const g = M?.grups[v?.grup || c.grups?.[0]]; return g ? (g.permanent ? g.mostra : assigCurta(g.assignatura)) : ''; };
const nomMarca = t => (MARQUES[t]?.nom || t).replace(/ (in)?justificad[ao]| \(.*\)/g, '');

// Justificacions que encara esperen resposta: la llista existeix i la marca no està justificada
export function justificacionsPendents(A) {
  return (A.justificacions || []).map(p => {
    const c = A.controls.find(x => x.clau === p.control);
    const v = c?.alumnes?.[p.alumneId];
    return v && esFalta(v.t) && !esJust(v.t) ? { p, c, v } : null;
  }).filter(Boolean).sort((x, y) => x.c.data.localeCompare(y.c.data) || x.c.ini - y.c.ini);
}

export async function vistaAbsencies(main) {
  const M = await carregaModel().catch(() => null);
  const P = await perfil();
  if (P?.rol === 'alumne') return vistaFamilia(main, M, P);
  return vistaDocent(main, M, P);
}

// ---------- Famílies ----------
async function vistaFamilia(main, M, P) {
  const refresca = () => vistaFamilia(main, M, P);
  const ids = (P.alumneIds || []).filter(id => M?.alumnes[id]);
  const cap = `<div class="page-head"><div><span class="eyebrow">Famílies</span><h1>Absències</h1>
    <p>Avisau de les absències i justificau les faltes.</p></div></div>`;
  if (!ids.length) {
    main.innerHTML = cap + `<div class="card empty"><h2>No trobam l'alumne</h2><p>El vostre compte (${esc(P.email)}) encara no està lligat a cap alumne. Demanau-ho a secretaria.</p></div>`;
    return;
  }
  const A = await carrega();
  const avui = isoDia(new Date());
  main.innerHTML = cap + ids.map(id => {
    const a = M.alumnes[id];
    const avisos = A.previstes.filter(p => p.alumneId === id && (p.fins || p.des) >= avui).sort((x, y) => x.des.localeCompare(y.des));
    const peticions = (A.justificacions || []).filter(p => p.alumneId === id);
    const totes = A.controls.filter(c => c.alumnes?.[id] && esFalta(c.alumnes[id].t))
      .map(c => ({ c, v: c.alumnes[id], p: peticions.find(p => p.control === c.clau) }))
      .sort((x, y) => y.c.data.localeCompare(x.c.data) || y.c.ini - x.c.ini);
    const perJustificar = totes.filter(x => !esJust(x.v.t));
    const justificades = totes.filter(x => esJust(x.v.t));
    return `<section class="card abs-alumne" data-alumne="${esc(id)}">
      <div class="card-cap"><h2>${esc(a.nom)}</h2><button class="btn btn-sm" data-avisa>Avisa d'una absència</button></div>

      <h3 class="sub">Properes absències avisades</h3>
      ${avisos.length ? `<ul class="list">${avisos.map(p => `<li><span class="tag">${dc(p.des)}${p.fins && p.fins !== p.des ? ' – ' + dc(p.fins) : ''}${p.ini != null ? ` · ${hhmm(p.ini)}–${hhmm(p.fi)}` : ''}</span>
        <span style="min-width:0">${esc(MOTIUS[p.motiu] || '')}${p.descripcio ? ` · <span class="muted">${esc(p.descripcio)}</span>` : ''}</span>
        <button class="link" data-anula="${p.id}" style="margin-left:auto">Anul·la</button></li>`).join('')}</ul>`
        : '<p class="muted">No n\'heu avisat cap. Si sabeu que no vindrà, avisau-ho i ja sortirà com a falta justificada.</p>'}

      <h3 class="sub">Per justificar ${perJustificar.length ? `<span class="tag warn">${perJustificar.length}</span>` : ''}</h3>
      ${perJustificar.length ? `<ul class="list abs-llista">${perJustificar.map(({ c, v, p }) => `<li>
        <span class="tag m-${MARQUES[v.t]?.classe || 'i'}" title="${esc(MARQUES[v.t]?.nom || '')}">${esc(nomMarca(v.t))}</span>
        <span style="min-width:0;flex:1"><strong>${esc(quan(c))}</strong> · ${esc(nomGrup(M, c, v))}
          ${p ? `<br><small class="pill pendent">Justificació enviada · ${esc(MOTIUS[p.motiu] || '')}</small>`
            : v.rebuig ? `<br><small class="warn-txt">No s'ha acceptat la justificació${v.rebuig.text ? `: ${esc(v.rebuig.text)}` : ''}</small>` : ''}</span>
        ${p ? `<button class="link" data-anula="${p.id}">Anul·la</button>` : `<button class="btn btn-ghost btn-sm" data-justifica="${esc(c.clau)}">Justifica</button>`}</li>`).join('')}</ul>`
        : '<p>No hi ha res per justificar. 👏</p>'}

      ${justificades.length ? `<details class="abs-fetes"><summary>Justificades (${justificades.length})</summary><ul class="list">${justificades.map(({ c, v }) =>
        `<li><span class="tag m-j">${esc(nomMarca(v.t))}</span><span style="min-width:0">${esc(quan(c))} · ${esc(nomGrup(M, c, v))}${v.motiu ? `<br><small class="muted">${esc(MOTIUS[v.motiu] || '')}</small>` : ''}</span></li>`).join('')}</ul></details>` : ''}
    </section>`;
  }).join('');

  for (const sec of $$('[data-alumne]', main)) {
    const id = sec.dataset.alumne;
    $('[data-avisa]', sec).onclick = () => finestraPrevista(M.alumnes[id], refresca);
    $$('[data-justifica]', sec).forEach(b => b.onclick = () => {
      const c = A.controls.find(x => x.clau === b.dataset.justifica);
      finestraJustifica(M, M.alumnes[id], c, c.alumnes[id], refresca);
    });
    $$('[data-anula]', sec).forEach(b => b.onclick = async () => {
      // Sense «Segur?»: s'anul·la de seguida i es pot desfer
      const p = A.previstes.find(x => x.id === Number(b.dataset.anula));
      try { await esborraPrevista(Number(b.dataset.anula)); } catch (err) { avisa(err.message); return; }
      toast('Avís anul·lat', { accio: 'Desfés', fn: async () => {
        const { id: _, ...x } = p || {};
        try { if (p) await desaPrevista(x); } catch (err) { avisa(err.message); return; }
        refresca();
      } });
      refresca();
    });
  }
}

function finestraJustifica(M, a, c, v, refresca) {
  modal(`<h2>Justifica l'absència</h2>
    <p class="muted">${esc(a.nom)} · ${esc((MARQUES[v.t]?.nom || '').toLowerCase())} · ${esc(quan(c))} · ${esc(nomGrup(M, c, v))}</p>
    <form class="form" data-f>
      <label>Motiu<select name="motiu" required>${MOTIUS_LLISTA.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <label>Explicació<textarea name="descripcio" rows="3" placeholder="Opcional: qualsevol cosa que el professorat hagi de saber"></textarea></label>
      <p class="muted" style="font-size:.85rem">El professor o la professora ho revisarà i, si ho accepta, la falta quedarà justificada.</p>
      <div class="actions"><button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Envia</button></div>
    </form>`, dlg => {
    const f = $('[data-f]', dlg);
    f.onsubmit = async e => {
      e.preventDefault();
      const boto = $('button:not([data-close])', f);
      boto.disabled = true;
      try {
        await desaPrevista({
          tipus: 'justificacio', alumneId: a.id, control: c.clau, des: c.data, fins: c.data, ini: c.ini, fi: c.fi, marca: v.t,
          motiu: Number(f.motiu.value), descripcio: f.descripcio.value.trim(), creat: new Date().toISOString(), per: await qui(),
        });
      } catch (err) { boto.disabled = false; avisa(`No s'ha pogut enviar: ${err.message}`); return; }
      dlg.close();
      toast('Justificació enviada');
      refresca();
    };
  });
}

// ---------- Professorat i equip directiu ----------
async function vistaDocent(main, M, P) {
  const refresca = () => vistaDocent(main, M, P);
  const A = await carrega();
  const avui = isoDia(new Date());
  const pend = justificacionsPendents(A);
  const nomA = id => M?.alumnes[id]?.nom || 'Alumne/a';
  const aAlumne = id => fitxa('alumne', M?.alumnes[id] ? id : '', nomA(id));
  // Avisos d'absència propers: el servidor ja només dona els dels alumnes de cadascú
  const avisos = A.previstes.filter(p => (p.fins || p.des) >= avui).sort((x, y) => x.des.localeCompare(y.des)).slice(0, 30);
  main.innerHTML = `<div class="page-head"><div><span class="eyebrow">Dia a dia</span><h1>Absències</h1>
      <p>Justificacions i avisos de les famílies.</p></div></div>
    <div class="grid g2" style="align-items:start">
      <section class="card"><div class="card-cap"><h2>Justificacions per revisar ${pend.length ? `<span class="tag warn">${pend.length}</span>` : ''}</h2></div>
        ${pend.length ? `<ul class="list abs-llista">${pend.map(({ p, c, v }, k) => `<li>
          <span class="tag m-${MARQUES[v.t]?.classe || 'i'}" title="${esc(MARQUES[v.t]?.nom || '')}">${esc(v.t)}</span>
          <span style="min-width:0;flex:1"><strong>${aAlumne(p.alumneId)}</strong><br>
            <small class="muted">${esc(quan(c))} · ${fitxa('grup', M?.grups[grupId(c, v)] ? grupId(c, v) : '', nomGrup(M, c, v))}</small><br>
            <small>${esc(MOTIUS[p.motiu] || 'Sense motiu')}${p.descripcio ? ` · «${esc(p.descripcio)}»` : ''}</small>
            ${p.per ? `<br><small class="muted">Enviada per ${esc(p.per)}${p.creat ? ` el ${new Date(p.creat).toLocaleDateString('ca')}` : ''}</small>` : ''}</span>
          <span class="abs-botons"><button class="btn btn-sm" data-accepta="${k}">Accepta</button><button class="btn btn-ghost btn-sm" data-rebutja="${k}">No l'accept</button></span></li>`).join('')}</ul>`
          : '<p class="muted">No hi ha cap justificació pendent.</p>'}
      </section>
      <section class="card"><div class="card-cap"><h2>Absències avisades</h2></div>
        ${avisos.length ? `<ul class="list">${avisos.map(p => `<li><span style="min-width:0"><strong>${aAlumne(p.alumneId)}</strong><br>
          <small class="muted">${p.fins && p.fins !== p.des ? `del ${dc(p.des)} al ${dc(p.fins)}` : dc(p.des)}${p.ini != null ? ` · ${hhmm(p.ini)}–${hhmm(p.fi)}` : ''} · ${esc(MOTIUS[p.motiu] || 'Sense motiu')}${p.descripcio ? ` · ${esc(p.descripcio)}` : ''}</small></span></li>`).join('')}</ul>
          <p class="muted" style="font-size:.8rem;margin:6px 0 0">Quan passau llista ja surten com a falta justificada.</p>`
          : '<p class="muted">Cap família no ha avisat d\'absències properes.</p>'}
      </section>
    </div>`;

  $$('[data-accepta]', main).forEach(b => b.onclick = async () => {
    const { p, c, v } = pend[Number(b.dataset.accepta)];
    b.disabled = true;
    const { rebuig, ...resta } = v;
    const nova = { ...resta, t: v.t[0] + 'J', motiu: String(p.motiu), ...(p.descripcio || v.obs ? { obs: [v.obs, p.descripcio && `Família: ${p.descripcio}`].filter(Boolean).join(' · ') } : {}) };
    try { await desaControl({ ...c, alumnes: { ...c.alumnes, [p.alumneId]: nova }, desat: new Date().toISOString() }); }
    catch (err) { b.disabled = false; avisa(`No s'ha pogut desar: ${err.message}`); return; }
    await esborraPrevista(p.id).catch(e => console.warn(e));
    toast(`Justificada: ${nomA(p.alumneId)}`);
    refresca();
  });
  $$('[data-rebutja]', main).forEach(b => b.onclick = () => {
    const { p, c, v } = pend[Number(b.dataset.rebutja)];
    modal(`<h2>No acceptar la justificació</h2>
      <p class="muted">${esc(nomA(p.alumneId))} · ${esc(quan(c))}. La família veurà que no s'ha acceptat i el motiu que hi poseu.</p>
      <form class="form" data-f><label>Per què?<textarea name="text" rows="3" placeholder="P. ex.: cal el justificant mèdic"></textarea></label>
      <div class="actions"><button type="button" class="btn btn-ghost" data-close>Cancel·la</button><button class="btn">Desa</button></div></form>`, dlg => {
      const f = $('[data-f]', dlg);
      f.onsubmit = async e => {
        e.preventDefault();
        const rebuig = { text: f.text.value.trim(), data: isoDia(new Date()), per: await qui() };
        try { await desaControl({ ...c, alumnes: { ...c.alumnes, [p.alumneId]: { ...v, rebuig } }, desat: new Date().toISOString() }); }
        catch (err) { avisa(`No s'ha pogut desar: ${err.message}`); return; }
        await esborraPrevista(p.id).catch(e => console.warn(e));
        dlg.close();
        toast('Desat');
        refresca();
      };
    });
  });
}
