import { $, $$, esc, dades, store, confirma, avisa, demana, toast, normalitza, dataCurta, isoDia, quadreBloc, textSobre, ORDRE_PROGRAMES } from './util.js';
import { desaBloc } from './configuracio.js';
import { periodesDe, obert, idPeriode, nivellsDe, aliesGrao, assignaturaDe } from './notes.js';
import { etiqueta, pct, color, nomAssignatura } from './informes.js';

/* Avaluació: períodes, models i escales (només l'equip directiu)
 * ---------------------------------------------------------------
 * Els períodes són al bloc «centre» de la configuració (els fan servir també el calendari i l'inici).
 * Models, escales, rúbriques i assignatures són al bloc «avaluacio» (data/avaluacio.json si no s'han canviat).
 */
const h = (...x) => '#/avaluacio/' + x.map(encodeURIComponent).join('/');
const n1 = (n, un, mes) => `${n} ${n === 1 ? un : mes}`;
const ordinal = n => nomAssignatura({ nom: '', nivell: n }).replace(/[ ()]/g, '');
const cru = async () => structuredClone(await dades('avaluacio'));
async function desaAvaluacio(d, missatge) {
  // Les rúbriques que ja no fa servir cap bloc es lleven, i els números es tornen a posar
  const nous = [], per = new Map();
  for (const b of d.models.flatMap(m => m.apartats.flatMap(a => a.blocs))) {
    if (b.r == null) continue;
    const t = d.rubriques[b.r], k = JSON.stringify(t || []);
    if (!t?.length) { delete b.r; continue; }
    if (!per.has(k)) { per.set(k, nous.length); nous.push(t); }
    b.r = per.get(k);
  }
  d.rubriques = nous;
  await desaBloc('avaluacio', d);
  toast(missatge || 'Desat');
}
function dialeg(html) {
  const d = document.createElement('dialog'); d.className = 'avis av-dlg'; d.innerHTML = html;
  document.body.append(d); d.showModal();
  const tanca = () => { d.close(); d.remove(); };
  d.addEventListener('cancel', e => { e.preventDefault(); tanca(); });
  d.addEventListener('click', e => { if (e.target.closest('[data-no]')) tanca(); });
  return { d, tanca };
}

// ---------- Períodes ----------
export async function vistaPeriodes(el, X, torna) {
  const P = periodesDe(X.centre).reverse(), cursos = [...new Set(P.map(p => p.curs))], avui = isoDia(new Date());
  const estat = p => (obert(p) ? '<span class="pill ok">Obert</span>' : p.inici > avui ? '<span class="pill">Encara no ha començat</span>' : '<span class="pill">Tancat</span>');
  el.innerHTML = `<div class="av-eines"><p class="av-ajuda">El professorat només pot posar notes mentre un període és obert.</p><span class="av-buit"></span><button type="button" class="btn" data-nou>+ Nou període</button></div>
    ${cursos.map(c => quadreBloc(`Curs ${esc(c)}`, `<ul class="files av-files">${P.filter(p => p.curs === c).map(p => `<li><button type="button" class="av-fila" data-p="${esc(p.id)}"><span class="fila-t"><strong>${esc(p.nom)}</strong><small>Del ${dataCurta(p.inici)} al ${dataCurta(p.fi)}${+p.diesComentaris ? ` · comentaris, ${n1(+p.diesComentaris, 'dia', 'dies')} més` : ''}${p.junta ? ` · junta el ${dataCurta(p.junta)}` : ''}${p.programes?.length ? ` · ${p.programes.map(esc).join(', ')}` : ''}</small></span><span class="av-fila-r">${estat(p)}</span></button></li>`).join('')}</ul>`)).join('') || '<p class="card empty">Encara no hi ha cap període.</p>'}`;
  const obre = p => {
    const x = p || { curs: X.centre.curs.nom, nom: '', inici: '', fi: '' }, progs = [...new Set(Object.values(X.M?.grups || {}).map(g => g.programa))].filter(q => ORDRE_PROGRAMES.includes(q)).sort((a, b) => ORDRE_PROGRAMES.indexOf(a) - ORDRE_PROGRAMES.indexOf(b));
    const { d, tanca } = dialeg(`<form method="dialog"><div class="avis-cos"><h2>${p ? 'Edita el període' : 'Nou període'}</h2><div class="form">
      <label>Curs<input type="text" name="curs" required value="${esc(x.curs)}" placeholder="2026-2027"></label><label>Nom<input type="text" name="nom" required value="${esc(x.nom)}" placeholder="1r trimestre"></label>
      <label>Comença<input type="date" name="inici" required value="${esc(x.inici)}"></label><label>Acaba<input type="date" name="fi" required value="${esc(x.fi)}"></label>
      <label>Dies de més per als comentaris<input type="number" name="diesComentaris" min="0" max="100" value="${esc(x.diesComentaris ?? 0)}"></label><label>Junta d'avaluació<input type="date" name="junta" value="${esc(x.junta || '')}"></label></div>
      <details class="mes-info" ${x.programes?.length ? 'open' : ''}><summary>Només per a alguns ensenyaments</summary><p class="muted">Si no en marcau cap, val per a tothom.</p><div class="av-checks">${progs.map(q => `<label class="chk"><input type="checkbox" name="prog" value="${esc(q)}" ${x.programes?.includes(q) ? 'checked' : ''}> ${esc(q)}</label>`).join('')}</div></details></div>
      <div class="avis-botons">${p ? '<button type="button" class="btn btn-danger" data-treu>Elimina</button><span class="av-buit"></span>' : ''}<button type="button" class="btn btn-ghost" data-no>Cancel·la</button><button class="btn">Desa</button></div></form>`);
    const desa = async canvia => {
      const c = structuredClone(await dades('centre'));
      c.periodesAvaluacio = (c.periodesAvaluacio || []).map(y => ({ ...y, id: idPeriode(y) }));
      canvia(c); await desaBloc('centre', c); tanca(); torna();
    };
    $('form', d).onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target), v = Object.fromEntries(['curs', 'nom', 'inici', 'fi', 'junta'].map(k => [k, f.get(k).trim()])), pr = f.getAll('prog');
      if (v.inici > v.fi) return avisa('El període acaba abans de començar.');
      const nou = { ...x, ...v, diesComentaris: +f.get('diesComentaris') || 0, programes: pr };
      if (!nou.junta) delete nou.junta; if (!pr.length) delete nou.programes; if (!nou.diesComentaris) delete nou.diesComentaris;
      const id = p?.id || idPeriode({ curs: v.curs, nom: v.nom });
      if (!p && P.some(y => y.id === id)) return avisa('Ja hi ha un període amb aquest nom i aquest curs.');
      try { await desa(c => { const i = c.periodesAvaluacio.findIndex(y => y.id === id); if (i >= 0) c.periodesAvaluacio[i] = { ...nou, id }; else c.periodesAvaluacio.push({ ...nou, id }); }); toast('Desat'); } catch (err) { avisa('No s\'ha pogut desar: ' + err.message); }
    };
    const t = $('[data-treu]', d);
    if (t) t.onclick = async () => { if (!await confirma(`S'eliminarà el període «${p.nom}». Les notes que s'hi hagin posat no s'esborren, però deixaran de sortir.`, { ok: 'Elimina', perill: true })) return; try { await desa(c => { c.periodesAvaluacio = c.periodesAvaluacio.filter(y => y.id !== p.id); }); } catch (err) { avisa(err.message); } };
  };
  el.onclick = e => { if (e.target.closest('[data-nou]')) return obre(null); const b = e.target.closest('[data-p]'); if (b) obre(P.find(p => p.id === b.dataset.p)); };
}

// ---------- Models ----------
const usos = d => { const u = new Map(); for (const a of d.assignatures) for (const m of new Set(a.n ? Object.values(a.n) : [a.m])) if (m) (u.get(m) || u.set(m, []).get(m)).push(a); return u; };
const subPest = (sec, d) => `<div class="seg seg-sm av-sub">${[['models', 'Models'], ['assignatures', 'Quin model fa servir cada assignatura']].map(([k, t]) => `<a href="${h(k)}" ${k === sec ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</div>`;
export async function vistaModels(el, X, sec, id, torna) {
  const d = await cru();
  if (sec === 'assignatures') return vistaAssignatures(el, X, d, torna);
  if (id) return editaModel(el, X, d, id);
  const U = usos(d), l = d.models;
  el.innerHTML = `<div class="av-eines">${subPest('models')}<label class="av-camp av-cerca">Cerca<input type="search" data-cerca placeholder="Nom del model o assignatura"></label><span class="av-buit"></span><a class="btn" href="${h('models', 'nou')}">+ Nou model</a></div>
    ${quadreBloc('Models d\'avaluació', `<ul class="files av-files">${l.map(m => { const u = U.get(m.id) || []; return `<li data-fila="${esc(normalitza([m.codi, ...u.map(a => a.nom)].join(' ')))}"><a href="${h('models', m.id)}"><span class="fila-t"><strong>${esc(m.codi)}</strong><small>${m.apartats.map(a => `${esc(a.nom.charAt(0) + a.nom.slice(1).toLowerCase())}${pct(a.pes) ? ` <b>${pct(a.pes)}</b>` : ''}`).join(' · ')}</small></span>
      <span class="av-fila-r">${m.vigent ? '' : '<span class="pill">No vigent</span>'}<span class="pill">${n1(u.length, 'assignatura', 'assignatures')}</span></span></a></li>`; }).join('')}</ul><p class="muted" data-buit hidden>Cap model amb aquest nom.</p>`, { dreta: `<small data-n>${l.length}</small>` })}`;
  cercador(el);
}
const cercador = (el, extra = () => true) => {
  const i = $('[data-cerca]', el), f = () => { const q = normalitza(i.value).trim().split(/\s+/).filter(Boolean); let n = 0; for (const li of $$('[data-fila]', el)) { li.hidden = !(extra(li) && q.every(x => li.dataset.fila.includes(x))); if (!li.hidden) n++; } const c = $('[data-n]', el); if (c) c.textContent = n; const b = $('[data-buit]', el); if (b) b.hidden = n > 0; };
  i.oninput = f; f(); return f;
};
const opE = (d, v, buit) => `${buit ? `<option value="">${buit}</option>` : ''}${d.escales.map(e => `<option value="${e.id}" ${e.id === v ? 'selected' : ''}>${esc(e.nom)}</option>`).join('')}`;
const nouBloc = d => ({ id: Math.max(9000, ...d.models.flatMap(m => m.apartats.flatMap(a => a.blocs.map(b => b.id)))) + 1, nom: '', obl: 1, alies: 1, dec: 0 });

function editaModel(el, X, d, id) {
  const nou = id === 'nou', ja = d.models.find(m => String(m.id) === id);
  if (!nou && !ja) { el.innerHTML = `<a class="torna" href="${h('models')}">Torna als models</a><div class="card empty"><h2>Aquest model ja no existeix</h2></div>`; return; }
  let m = ja ? structuredClone(ja) : { id: Math.max(1000, ...d.models.map(x => x.id)) + 1, codi: '', vigent: 1, escala: 9, dec: 0, comentaris: [{ t: 'OBSERVACIONS', inf: 1 }], apartats: [{ nom: '', escala: 9, inf: 1, alies: 1, dec: 0, blocs: [nouBloc(d)] }] };
  let brut = nou; const oberts = new Set();
  const u = usos(d).get(m.id) || [];
  const casella = (k, v, t) => `<label class="chk"><input type="checkbox" data-c="${k}" data-t="check" ${v ? 'checked' : ''}> ${t}</label>`;
  const pes = (k, v) => `<label class="av-pes">Pes<span><input type="number" data-c="${k}" data-t="pes" min="0" max="100" step="any" value="${v ? +(v * 100).toFixed(2) : ''}"> %</span></label>`;
  const eines = (llista, i, n, que) => `<span class="av-ordre"><button type="button" class="icon-btn icon-sm" data-mou="${llista}.${i}" data-dir="-1" ${i ? '' : 'disabled'} aria-label="Puja ${que}">↑</button><button type="button" class="icon-btn icon-sm" data-mou="${llista}.${i}" data-dir="1" ${i < n - 1 ? '' : 'disabled'} aria-label="Baixa ${que}">↓</button><button type="button" class="btn btn-sm btn-ghost" data-treu="${llista}.${i}">Treu</button></span>`;
  const suma = l => { const s = l.reduce((t, x) => t + (x.pes || 0), 0); return s && Math.abs(s - 1) > .015 ? `<p class="note warn">Els pesos sumen ${pct(s)}, i haurien de sumar 100 %. La nota es calcula igualment, repartint-los en proporció.</p>` : ''; };
  const pinta = () => {
    el.innerHTML = `<a class="torna" href="${h('models')}">Torna als models</a>
      <div class="av-eines"><h2 class="av-nom-inf">${nou ? 'Nou model' : esc(ja.codi)}</h2><span class="av-buit"></span>${nou ? '' : '<button type="button" class="btn btn-ghost" data-duplica>Duplica</button>'}${!nou && !u.length ? '<button type="button" class="btn btn-danger" data-elimina>Elimina</button>' : ''}<button type="button" class="btn" data-desa ${brut ? '' : 'disabled'}>Desa</button></div>
      <div class="av-model">${quadreBloc('Dades del model', `<div class="form"><label class="full">Nom<input type="text" data-c="codi" value="${esc(m.codi)}"></label><label>Escala de la nota final<select data-c="escala" data-t="num">${opE(d, m.escala)}</select></label>
          <label>Decimals de la nota final<select data-c="dec" data-t="num">${[0, 1, 2].map(n => `<option ${n === (m.dec || 0) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${casella('vigent', m.vigent, 'Vigent')}<label class="full">Observacions<textarea data-c="obs" rows="2">${esc(m.obs || '')}</textarea></label></div>
          ${u.length ? `<details class="mes-info"><summary>${n1(u.length, 'assignatura el fa', 'assignatures el fan')} servir</summary><div class="chips">${u.map(a => `<span class="tag">${esc(a.nom)}${a.n ? ' · ' + Object.keys(a.n).filter(k => a.n[k] === m.id).map(ordinal).join(', ') : ''}</span>`).join('')}</div></details>` : '<p class="muted">Encara no el fa servir cap assignatura.</p>'}`)}
        ${quadreBloc('Comentaris', `${m.comentaris.map((c, i) => `<div class="av-linia"><label class="av-camp">Títol<input type="text" data-c="comentaris.${i}.t" value="${esc(c.t)}"></label>${casella(`comentaris.${i}.inf`, c.inf, 'Surt a l\'informe')}${casella(`comentaris.${i}.obl`, c.obl, 'Obligatori')}${eines('comentaris', i, m.comentaris.length, 'el comentari')}</div>`).join('') || '<p class="muted">Aquest model no té comentaris.</p>'}
          ${m.comentaris.length < 4 ? '<button type="button" class="btn btn-sm btn-ghost" data-afegeix="comentaris">+ Afegeix un comentari</button>' : ''}`)}
        ${suma(m.apartats)}
        ${m.apartats.map((a, i) => quadreBloc(esc(a.nom || 'Apartat nou'), `<div class="av-linia"><label class="av-camp av-ample">Nom<input type="text" data-c="apartats.${i}.nom" value="${esc(a.nom)}"></label>${pes(`apartats.${i}.pes`, a.pes)}<label class="av-camp">Escala<select data-c="apartats.${i}.escala" data-t="num" data-repinta>${opE(d, a.escala || m.escala)}</select></label>${casella(`apartats.${i}.inf`, a.inf, 'Surt a l\'informe')}${eines('apartats', i, m.apartats.length, 'l\'apartat')}</div>
          <h3 class="sub">Blocs</h3>${suma(a.blocs)}
          ${a.blocs.map((b, j) => { const k = `apartats.${i}.blocs.${j}`, gs = d.escales.find(e => e.id === (a.escala || m.escala))?.graons || [], r = d.rubriques[b.r] || [];
      return `<div class="av-bloc-ed"><div class="av-linia"><label class="av-camp av-ample">Nom<input type="text" data-c="${k}.nom" value="${esc(b.nom)}"></label>${pes(`${k}.pes`, b.pes)}${casella(`${k}.obl`, b.obl !== 0, 'Obligatori')}${eines(`apartats.${i}.blocs`, j, a.blocs.length, 'el bloc')}</div>
            <details class="mes-info" data-rub="${b.id}" ${oberts.has(b.id) ? 'open' : ''}><summary>Rúbrica${r.length ? '' : ' (sense textos)'}</summary><div class="av-rub-ed">${gs.filter(g => g.v >= 0 || r.some(x => x[0] === g.v)).map(g => `<label>${etiqueta(aliesGrao(g), g.bg)}<textarea rows="2" data-r="${i}.${j}.${g.v}">${esc(r.find(x => x[0] === g.v)?.[1] || '')}</textarea></label>`).join('')}</div></details></div>`; }).join('')}
          <button type="button" class="btn btn-sm btn-ghost" data-afegeix="apartats.${i}.blocs">+ Afegeix un bloc</button>`, { dreta: `<small>${pct(a.pes)}</small>` })).join('')}
        <p><button type="button" class="btn btn-ghost" data-afegeix="apartats">+ Afegeix un apartat</button></p></div>`;
  };
  const get = c => c.split('.').reduce((o, k) => o[k], m), marca = () => { brut = true; $('[data-desa]', el).disabled = false; };
  pinta();
  el.oninput = e => {
    const t = e.target, c = t.dataset.c;
    if (t.dataset.r) { const [i, j, v] = t.dataset.r.split('.').length > 3 ? [t.dataset.r.split('.')[0], t.dataset.r.split('.')[1], t.dataset.r.split('.').slice(2).join('.')] : t.dataset.r.split('.'), b = m.apartats[i].blocs[j];
      // Cada bloc que es toca té la seva còpia dels textos: canviar-ne un no canvia els altres models
      if (!b._r) { d.rubriques.push(structuredClone(d.rubriques[b.r] || [])); b.r = d.rubriques.length - 1; b._r = 1; }
      const r = d.rubriques[b.r], x = r.find(y => y[0] === +v); if (x) x[1] = t.value; else r.push([+v, t.value]);
      return marca(); }
    if (!c) return;
    const ks = c.split('.'), k = ks.pop(), o = ks.length ? get(ks.join('.')) : m, ty = t.dataset.t;
    o[k] = ty === 'check' ? (t.checked ? 1 : 0) : ty === 'num' ? +t.value : ty === 'pes' ? (t.value === '' ? undefined : +(+t.value / 100).toFixed(5)) : t.value;
    marca(); if ('repinta' in t.dataset) pinta();
  };
  el.addEventListener('toggle', e => { const r = e.target.dataset?.rub; if (r) e.target.open ? oberts.add(+r) : oberts.delete(+r); }, true);
  el.onclick = async e => {
    const x = e.target.closest('button')?.dataset; if (!x) return;
    if (x.afegeix) { get(x.afegeix).push(x.afegeix === 'comentaris' ? { t: 'OBSERVACIONS', inf: 1 } : x.afegeix === 'apartats' ? { nom: '', escala: m.escala, inf: 1, alies: 1, dec: 0, blocs: [] } : { ...nouBloc(d), id: Math.max(nouBloc(d).id, ...m.apartats.flatMap(a => a.blocs.map(b => b.id + 1))) }); marca(); pinta(); marca(); return $$(`[data-c^="${x.afegeix}."]`, el).filter(i => /\.(nom|t)$/.test(i.dataset.c) && i.dataset.c.split('.').length === x.afegeix.split('.').length + 2).pop()?.focus(); }
    if (x.treu || x.mou) {
      const ks = (x.treu || x.mou).split('.'), i = +ks.pop(), l = get(ks.join('.'));
      if (x.treu) { if ((l[i].nom || l[i].t) && !await confirma(`Es traurà «${l[i].nom || l[i].t}» del model.${ks[0] === 'comentaris' ? '' : ' Les notes que ja s\'hi hagin posat deixaran de comptar.'}`, { ok: 'Treu', perill: true })) return; l.splice(i, 1); } else { const j = i + +x.dir; [l[i], l[j]] = [l[j], l[i]]; }
      marca(); return pinta(), marca();
    }
    if ('duplica' in x) { if (brut) return avisa('Desau primer els canvis.'); const nom = await demana('Nom del model nou', { valor: m.codi + ' (còpia)', ok: 'Duplica' }); if (!nom) return; let b = nouBloc(d).id; const c = { ...structuredClone(m), id: Math.max(1000, ...d.models.map(y => y.id)) + 1, codi: nom }; c.apartats.forEach(a => a.blocs.forEach(y => { y.id = b++; })); d.models.push(c); try { await desaAvaluacio(d, 'Duplicat'); location.hash = h('models', c.id); } catch (err) { avisa(err.message); } return; }
    if ('elimina' in x) { if (!await confirma(`S'eliminarà el model «${m.codi}».`, { ok: 'Elimina', perill: true })) return; d.models = d.models.filter(y => y.id !== m.id); try { await desaAvaluacio(d, 'Eliminat'); location.hash = h('models'); } catch (err) { avisa(err.message); } return; }
    if ('desa' in x) {
      m.codi = m.codi.trim(); const falta = !m.codi ? 'Falta el nom del model.' : !m.apartats.length ? 'El model no té cap apartat.' : m.apartats.some(a => !a.nom.trim()) ? 'Hi ha un apartat sense nom.' : m.apartats.some(a => !a.blocs.length || a.blocs.some(b => !b.nom.trim())) ? 'Hi ha un apartat sense blocs, o un bloc sense nom.' : '';
      if (falta) return avisa(falta);
      e.target.disabled = true;
      m.apartats.forEach(a => a.blocs.forEach(b => { delete b._r; })); d.rubriques = d.rubriques.map(r => r.filter(y => y[1].trim()).sort((a, b) => b[0] - a[0]));
      const c = structuredClone(d), i = c.models.findIndex(y => y.id === m.id); if (i >= 0) c.models[i] = structuredClone(m); else c.models.push(structuredClone(m));
      try { await desaAvaluacio(c, 'Model desat'); brut = false; if (nou) location.hash = h('models', m.id); else { d = await cru(); m = d.models.find(y => y.id === m.id); m = structuredClone(m); pinta(); } } catch (err) { e.target.disabled = false; avisa('No s\'ha pogut desar: ' + err.message); }
    }
  };
}

// Quin model fa servir cada assignatura: un de sol o un per a cada curs
function vistaAssignatures(el, X, d, torna) {
  const deCurs = new Map(); for (const g of Object.values(X.M?.grups || {})) if (g.assignatura) deCurs.set(normalitza(g.assignatura), g.assignatura);
  // Les dels horaris que el Gwido no tenia també hi surten, per poder-los posar model
  for (const [k, nom] of deCurs) if (!d.assignatures.some(a => normalitza(a.nom) === k)) d.assignatures.push({ codi: '', nom, inf: 1 });
  // La llista sencera de models només es posa quan s'obre el desplegable (n'hi ha centenars)
  const op = (v, tots = false) => `<option value="">— sense avaluació —</option>${d.models.filter(m => m.id === v || (tots && m.vigent)).map(m => `<option value="${m.id}" ${m.id === v ? 'selected' : ''}>${esc(m.codi)}</option>`).join('')}`;
  const omple = e => { const s = e.target.closest?.('select[data-m]'); if (s && !s.dataset.ple) { s.dataset.ple = 1; s.innerHTML = op(+s.value || undefined, true); } };
  el.addEventListener('pointerdown', omple); el.addEventListener('focusin', omple);
  const l = d.assignatures.map((a, i) => ({ a, i })).sort((x, y) => x.a.nom.localeCompare(y.a.nom, 'ca'));
  const cos = ({ a, i }) => `<div class="av-as-cap"><strong>${esc(a.nom)}</strong><label class="chk"><input type="checkbox" data-per="${i}" ${a.n ? 'checked' : ''}> Un model per a cada curs</label></div>
    ${a.n ? `<div class="av-as-n">${[1, 2, 3, 4, 5, 6].map(n => `<label class="av-camp">${ordinal(n)}<select data-m="${i}" data-n="${n}">${op(a.n[n])}</select></label>`).join('')}</div>` : `<select data-m="${i}" aria-label="Model de ${esc(a.nom)}">${op(a.m)}</select>`}`;
  el.innerHTML = `<div class="av-eines">${subPest('assignatures')}<label class="av-camp av-cerca">Cerca<input type="search" data-cerca placeholder="Assignatura"></label><label class="chk"><input type="checkbox" data-curs checked> Només les d'aquest curs</label></div>
    ${quadreBloc('Assignatures', `<ul class="files av-as">${l.map(x => `<li data-fila="${esc(normalitza(x.a.nom))}" data-curs="${deCurs.has(normalitza(x.a.nom)) ? 1 : 0}" data-li="${x.i}">${cos(x)}</li>`).join('')}</ul><p class="muted" data-buit hidden>Cap assignatura amb aquest nom.</p>`, { dreta: '<small data-n></small>' })}`;
  const f = cercador(el, li => !$('input[data-curs]', el).checked || li.dataset.curs === '1');
  let cua = Promise.resolve();
  const desa = () => { const c = structuredClone(d); c.assignatures = c.assignatures.filter(a => a.codi || a.m || a.n); cua = cua.then(() => desaAvaluacio(c)).catch(e => avisa('No s\'ha pogut desar: ' + e.message)); };
  el.onchange = e => {
    const x = e.target.dataset;
    if ('curs' in x) return f();
    if (x.per) { const a = d.assignatures[x.per]; if (e.target.checked) { a.n = Object.fromEntries([1, 2, 3, 4, 5, 6].filter(() => a.m).map(n => [n, a.m])); delete a.m; } else { a.m = Object.values(a.n || {})[0]; delete a.n; } $(`[data-li="${x.per}"]`, el).innerHTML = cos({ a, i: +x.per }); return desa(); }
    if (x.m) { const a = d.assignatures[x.m], v = +e.target.value || undefined; if (x.n) { if (v) a.n[x.n] = v; else delete a.n[x.n]; } else a.m = v; a.inf = 1; desa(); }
  };
}

// ---------- Escales ----------
export async function vistaEscales(el, X, id, torna) {
  const d = await cru();
  if (id) return editaEscala(el, d, id);
  const us = e => d.models.filter(m => m.escala === e.id || m.apartats.some(a => a.escala === e.id)).length;
  el.innerHTML = `<div class="av-eines"><p class="av-ajuda">Cada escala és una llista de nivells amb un valor. Els valors negatius, com «Dispensa», no compten per a la nota.</p><span class="av-buit"></span><a class="btn" href="${h('escales', 'nova')}">+ Nova escala</a></div>
    ${quadreBloc('Escales', `<ul class="files av-files">${[...d.escales].sort((a, b) => !!us(b) - !!us(a)).map(e => `<li><a href="${h('escales', e.id)}"><span class="fila-t"><strong>${esc(e.nom)}</strong><small class="av-et-fila">${e.graons.slice(0, 7).map(g => etiqueta(aliesGrao(g), g.bg)).join('')}${e.graons.length > 7 ? `<span>i ${e.graons.length - 7} més</span>` : ''}</small></span><span class="av-fila-r"><span class="pill">${us(e) ? n1(us(e), 'model', 'models') : 'Sense fer servir'}</span></span></a></li>`).join('')}</ul>`, { dreta: `<small>${d.escales.length}</small>` })}`;
}
function editaEscala(el, d, id) {
  const nova = id === 'nova', ja = d.escales.find(e => String(e.id) === id), us = ja ? d.models.filter(m => m.escala === ja.id || m.apartats.some(a => a.escala === ja.id)).length : 0;
  if (!nova && !ja) { el.innerHTML = `<a class="torna" href="${h('escales')}">Torna a les escales</a><div class="card empty"><h2>Aquesta escala ja no existeix</h2></div>`; return; }
  const s = ja ? structuredClone(ja) : { id: Math.max(100, ...d.escales.map(e => e.id)) + 1, nom: '', valorativa: 1, graons: [{ v: 10, a: '', ok: 1, bg: 'FFFFFF' }] };
  const pinta = () => {
    el.innerHTML = `<a class="torna" href="${h('escales')}">Torna a les escales</a><div class="av-eines"><h2 class="av-nom-inf">${nova ? 'Nova escala' : esc(ja.nom)}</h2><span class="av-buit"></span>${!nova && !us ? '<button type="button" class="btn btn-danger" data-elimina>Elimina</button>' : ''}<button type="button" class="btn" data-desa>Desa</button></div>
      ${quadreBloc('Nivells', `<label class="av-camp">Nom de l'escala<input type="text" data-nom value="${esc(s.nom)}"></label>${us ? `<p class="muted">${us === 1 ? 'La fa servir 1 model' : `La fan servir ${us} models`}. Si canviau un valor, les notes ja posades amb el valor d'abans no canvien.</p>` : ''}
        <div class="table-wrap"><table class="av-escala" data-no-ordena><thead><tr><th>Valor</th><th>Nom</th><th>Color</th><th>Assolit</th><th></th></tr></thead><tbody>${s.graons.map((g, i) => `<tr><td><input type="number" step="any" data-g="${i}" data-k="v" value="${g.v}" aria-label="Valor"></td><td><input type="text" data-g="${i}" data-k="a" value="${esc(g.a || '')}" aria-label="Nom"></td><td><input type="color" data-g="${i}" data-k="bg" value="${esc((color(g.bg) || '#ffffff').toLowerCase())}" aria-label="Color"></td><td><input type="checkbox" data-g="${i}" data-k="ok" ${g.ok ? 'checked' : ''} aria-label="Assolit"></td><td><button type="button" class="btn btn-sm btn-ghost" data-treu="${i}">Treu</button></td></tr>`).join('')}</tbody></table></div>
        <button type="button" class="btn btn-sm btn-ghost" data-mes>+ Afegeix un nivell</button>`)}`;
  };
  pinta();
  el.oninput = e => { const x = e.target.dataset; if ('nom' in x) s.nom = e.target.value; if (x.g) { const g = s.graons[x.g]; if (x.k === 'v') g.v = +e.target.value; else if (x.k === 'ok') { if (e.target.checked) g.ok = 1; else delete g.ok; } else if (x.k === 'bg') g.bg = e.target.value.replace('#', ''); else g.a = e.target.value; } };
  el.onclick = async e => {
    const x = e.target.closest('button')?.dataset; if (!x) return;
    if ('mes' in x) { s.graons.push({ v: 0, a: '', bg: 'FFFFFF' }); return pinta(); }
    if (x.treu) { s.graons.splice(+x.treu, 1); return pinta(); }
    if ('elimina' in x) { if (!await confirma(`S'eliminarà l'escala «${ja.nom}».`, { ok: 'Elimina', perill: true })) return; d.escales = d.escales.filter(y => y.id !== ja.id); try { await desaAvaluacio(d, 'Eliminada'); location.hash = h('escales'); } catch (err) { avisa(err.message); } return; }
    if ('desa' in x) {
      s.nom = s.nom.trim();
      if (!s.nom || !s.graons.length) return avisa(!s.nom ? 'Falta el nom de l\'escala.' : 'L\'escala no té cap nivell.');
      if (new Set(s.graons.map(g => g.v)).size < s.graons.length) return avisa('Hi ha dos nivells amb el mateix valor.');
      s.graons.sort((a, b) => b.v - a.v); s.graons.forEach(g => { if (!g.a?.trim()) delete g.a; });
      if (/^0/.test(aliesGrao(s.graons.at(-1))) && ja && ja.graons[0].v < ja.graons.at(-1).v) s.graons.reverse();
      const i = d.escales.findIndex(y => y.id === s.id); if (i >= 0) d.escales[i] = s; else d.escales.push(s);
      e.target.disabled = true;
      try { await desaAvaluacio(d, 'Escala desada'); location.hash = h('escales'); } catch (err) { e.target.disabled = false; avisa('No s\'ha pogut desar: ' + err.message); }
    }
  };
}
