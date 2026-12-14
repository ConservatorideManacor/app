import { $, $$, esc, modal, toast, llegeixCSV, normalitza } from './util.js';
import { perfil, demanaCodi, verificaCodi, acces } from './servidor.js';
import { carregaModel } from './horaris.js';

/* Entrada i gestió d'usuaris (només amb servidor)
 * ---------------------------------------------------------------
 * Entrada sense contrasenya: el servidor envia un codi (i un enllaç) al correu.
 * L'equip directiu dona accés a cada correu amb un rol i el lliga a un professor
 * o a un o més alumnes dels horaris.
 */
export const ROLS = {
  admin: 'Equip directiu',
  professor: 'Professorat',
  alumne: 'Alumne o tutor/a',
};

// ---------- Entrada ----------
export function vistaEntra(main, enEntrar) {
  let email = '';
  const pinta = (pas = 1, error = '') => {
    main.innerHTML = `<div class="entra card">
      <h1>Entrau</h1>
      ${pas === 1 ? `<p>Escriviu el vostre correu electrònic. Us enviarem un codi per entrar, sense contrasenya.</p>
        <form class="form" data-f><label class="full">Correu electrònic<input type="email" name="email" autocomplete="email" required value="${esc(email)}" autofocus></label>
          <div class="actions full"><button class="btn">Envia'm el codi</button></div></form>`
      : `<p>Us hem enviat un correu a <strong>${esc(email)}</strong>. Escriviu el codi que hi trobareu, o clicau l'enllaç del correu des d'aquest mateix navegador.</p>
        <form class="form" data-f><label class="full">Codi<input name="codi" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6,10}" autofocus></label>
          <div class="actions full"><button type="button" class="btn btn-ghost" data-torna>Canvia el correu</button><button class="btn">Entra</button></div></form>`}
      ${error ? `<p class="note warn">${esc(error)}</p>` : ''}
      <p class="muted" style="font-size:.82rem">Només hi poden entrar el professorat, l'alumnat i les famílies del centre. Si no hi podeu entrar, demanau-ho a secretaria.</p>
    </div>`;
    const f = $('[data-f]', main);
    const t = $('[data-torna]', main);
    if (t) t.onclick = () => pinta(1);
    f.onsubmit = async e => {
      e.preventDefault();
      const b = $('button:not([type])', f);
      b.disabled = true;
      try {
        if (pas === 1) { email = f.email.value.trim(); await demanaCodi(email); pinta(2); }
        else { await verificaCodi(email, f.codi.value); toast('Benvinguts'); enEntrar(); }
      } catch (err) {
        pinta(pas, /rate|seconds/i.test(err.message) ? 'Heu demanat massa codis seguits. Esperau un minut i tornau-ho a provar.'
          : /expired|invalid/i.test(err.message) ? 'El codi no és correcte o ha caducat. Tornau-lo a demanar.' : err.message);
      }
    };
  };
  pinta();
}

export function vistaSenseAcces(main, P, motiu = '') {
  main.innerHTML = `<div class="card empty"><h2>${P.rol ? 'Aquesta pàgina no és per al vostre perfil' : 'El vostre correu encara no té accés'}</h2>
    <p>${P.rol ? esc(motiu || 'No hi teniu accés.') : `Heu entrat com a <strong>${esc(P.email)}</strong>, però l'equip directiu encara no us ha donat accés. Demanau-ho a secretaria.`}</p>
    ${P.rol ? '<a class="btn" href="#/meu">Anau al vostre horari</a>' : ''}</div>`;
}

// ---------- Gestió d'usuaris ----------
export async function vistaUsuaris(main) {
  const [llista, M, P] = await Promise.all([acces.tots(), carregaModel().catch(() => null), perfil()]);
  const refresca = () => vistaUsuaris(main);
  const profs = M ? Object.values(M.profs).filter(p => M.sessions.some(s => s.profId === p.id)).sort((a, b) => (a.complet || a.nom).localeCompare(b.complet || b.nom)) : [];
  const nomProf = id => M?.profs[id]?.complet || M?.profs[id]?.nom || id;
  const nomAlumne = id => M?.alumnes[id]?.nom || id;
  const n = r => llista.filter(f => f.rol === r).length;
  const senseLligar = llista.filter(f => (f.rol === 'professor' && !f.prof_id) || (f.rol === 'alumne' && !f.alumne_ids.length)).length;
  const lligat = f => f.rol === 'alumne' ? f.alumne_ids.map(nomAlumne).join(', ') : f.prof_id ? nomProf(f.prof_id) : '';
  const profsSenseCompte = profs.filter(p => !llista.some(f => f.prof_id === p.id));

  main.innerHTML = `<div class="page-head"><div><span class="eyebrow">Equip directiu</span><h1>Usuaris i permisos</h1>
      <p>Qui pot entrar a l'aplicació i què hi veu. Cada persona entra amb el seu correu, sense contrasenya.</p></div>
      <div class="hg-accions"><button class="btn btn-ghost btn-sm" data-csv>Importa una llista…</button><button class="btn btn-sm" data-nou>Afegeix una persona</button></div></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><b>${n('admin')}</b><span>equip directiu</span></div>
      <div class="card kpi"><b>${n('professor')}</b><span>professorat${profs.length ? ` de ${profs.length} als horaris` : ''}</span></div>
      <div class="card kpi"><b>${n('alumne')}</b><span>alumnes i famílies</span></div>
      <div class="card kpi"><b>${senseLligar}</b><span>sense lligar als horaris</span></div>
    </div>
    ${!M ? '<p class="note warn">Encara no hi ha horaris al servidor: podeu donar accés, però per lligar cada persona al seu horari cal copiar primer els horaris del Gwido.</p>' : ''}
    <div class="card"><div class="toolbar" style="margin:0 0 10px"><input type="search" placeholder="Cerca per nom o correu" data-cerca style="flex:1"></div>
      <div class="table-wrap"><table><thead><tr><th>Nom</th><th>Correu</th><th>Rol</th><th>Lligat a</th><th></th></tr></thead>
      <tbody>${llista.map(f => `<tr data-fila="${esc(normalitza(f.nom + ' ' + f.email))}"><td>${esc(f.nom)}</td><td>${esc(f.email)}</td><td><span class="tag">${esc(ROLS[f.rol])}</span></td>
        <td>${lligat(f) ? esc(lligat(f)) : (f.rol === 'admin' ? '' : '<span class="tag warn">sense lligar</span>')}</td>
        <td class="num"><button class="link" data-edita="${esc(f.email)}">Edita</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Encara no hi ha ningú.</td></tr>'}</tbody></table></div></div>
    ${profsSenseCompte.length ? `<details class="card" style="margin-top:16px"><summary><strong>${profsSenseCompte.length} professors dels horaris encara sense accés</strong></summary>
      <p class="muted">${profsSenseCompte.map(p => esc(p.complet || p.nom)).join(' · ')}</p></details>` : ''}`;

  $('[data-cerca]', main).oninput = e => { const q = normalitza(e.target.value); $$('[data-fila]', main).forEach(tr => { tr.hidden = q && !tr.dataset.fila.includes(q); }); };
  $('[data-nou]', main).onclick = () => finestraUsuari(null, M, profs, refresca, P);
  $$('[data-edita]', main).forEach(b => b.onclick = () => finestraUsuari(llista.find(f => f.email === b.dataset.edita), M, profs, refresca, P));
  $('[data-csv]', main).onclick = () => finestraImporta(M, profs, refresca);
}

function finestraUsuari(f, M, profs, refresca, P) {
  const alumnes = M ? Object.values(M.alumnes).sort((a, b) => a.nom.localeCompare(b.nom)) : [];
  let ids = [...(f?.alumne_ids || [])];
  modal(`<h2>${f ? 'Edita l\'accés' : 'Afegeix una persona'}</h2>
    <form class="form" data-f>
      <label>Correu electrònic<input type="email" name="email" required value="${esc(f?.email || '')}" ${f ? 'readonly' : ''}></label>
      <label>Nom<input name="nom" required value="${esc(f?.nom || '')}"></label>
      <label>Rol<select name="rol">${Object.entries(ROLS).map(([k, t]) => `<option value="${k}" ${(f?.rol || 'professor') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label data-per="admin professor">Professor als horaris<select name="prof_id"><option value="">—</option>${profs.map(p => `<option value="${esc(p.id)}" ${f?.prof_id === p.id ? 'selected' : ''}>${esc(p.complet || p.nom)}</option>`).join('')}</select></label>
      <div class="full" data-per="alumne"><span class="lbl">Alumnes (un tutor pot tenir més d'un fill)</span>
        <div class="chips" data-ids></div>
        <input list="llista-alumnes" placeholder="Escriviu el nom de l'alumne" data-cerca-alumne style="margin-top:6px;width:100%">
        <datalist id="llista-alumnes">${alumnes.map(a => `<option value="${esc(a.nom)}">`).join('')}</datalist></div>
      <div class="actions full">
        ${f && f.email !== P?.email ? '<button type="button" class="btn btn-danger btn-sm" data-treu>Treu-li l\'accés</button>' : ''}
        <button type="button" class="btn btn-ghost" data-close style="margin-left:auto">Cancel·la</button><button class="btn">Desa</button></div>
    </form>`, dlg => {
    const form = $('[data-f]', dlg);
    const mostra = () => {
      $$('[data-per]', form).forEach(el => { el.hidden = !el.dataset.per.split(' ').includes(form.rol.value); });
      $('[data-ids]', form).innerHTML = ids.map(id => `<span class="chip">${esc(M?.alumnes[id]?.nom || id)} <button type="button" class="link" data-treu-id="${esc(id)}" aria-label="Treu">×</button></span>`).join('') || '<span class="muted">Cap alumne</span>';
      $$('[data-treu-id]', form).forEach(b => b.onclick = () => { ids = ids.filter(x => x !== b.dataset.treuId); mostra(); });
    };
    form.rol.onchange = mostra;
    const ca = $('[data-cerca-alumne]', form);
    ca.onchange = () => {
      const a = alumnes.find(x => x.nom === ca.value);
      if (a && !ids.includes(a.id)) ids.push(a.id);
      ca.value = '';
      mostra();
    };
    mostra();
    form.onsubmit = async e => {
      e.preventDefault();
      const rol = form.rol.value;
      if (f?.email === P?.email && rol !== 'admin' && !confirm('Us llevareu a vosaltres mateixos el rol d\'equip directiu. Continuar?')) return;
      try {
        await acces.desa({ email: form.email.value, nom: form.nom.value.trim(), rol, prof_id: rol === 'alumne' ? null : form.prof_id.value || null, alumne_ids: rol === 'alumne' ? ids : [] });
        dlg.close();
        toast('Desat');
        refresca();
      } catch (err) { alert(err.message); }
    };
    const t = $('[data-treu]', form);
    if (t) t.onclick = async () => {
      if (!confirm(`Treure l'accés a ${f.email}? Ja no podrà entrar a l'aplicació.`)) return;
      try { await acces.esborra(f.email); dlg.close(); refresca(); } catch (err) { alert(err.message); }
    };
  });
}

// Llista enganxada o CSV: correu; nom; rol (opcional). El nom es busca als horaris per lligar-lo.
function finestraImporta(M, profs, refresca) {
  modal(`<h2>Importa una llista</h2>
    <p>Enganxau una línia per persona amb el <strong>correu</strong>, el <strong>nom</strong> i, si voleu, el <strong>rol</strong> (equip directiu, professor o alumne), separats per punt i coma o tabulador. Es pot copiar directament d'un full de càlcul. Els noms es cerquen als horaris per lligar cada persona al seu horari.</p>
    <textarea rows="10" data-text placeholder="correu@exemple.cat; Nom Llinatges; professor" style="width:100%"></textarea>
    <div data-previ class="muted" style="margin-top:8px"></div>
    <div class="actions"><button class="btn btn-ghost" data-close>Cancel·la</button><button class="btn" data-desa disabled>Importa</button></div>`, dlg => {
    const ta = $('[data-text]', dlg);
    let files = [];
    const perNomProf = new Map(profs.map(p => [normalitza(p.complet || p.nom), p.id]));
    const perNomAlumne = new Map(M ? Object.values(M.alumnes).map(a => [normalitza(a.nom), a.id]) : []);
    const rolDe = t => /direc|admin|equip/i.test(t) ? 'admin' : /alumn|tutor|fam/i.test(t) ? 'alumne' : 'professor';
    ta.oninput = () => {
      files = llegeixCSV(ta.value).map(c => c.map(x => x.trim())).filter(c => /@/.test(c[0] || ''))
        .map(([email, nom = '', rol = '']) => {
          const r = rolDe(rol);
          const id = r === 'alumne' ? perNomAlumne.get(normalitza(nom)) : perNomProf.get(normalitza(nom));
          return { email: email.toLowerCase(), nom, rol: r, prof_id: r !== 'alumne' ? id || null : null, alumne_ids: r === 'alumne' && id ? [id] : [] };
        });
      const lligats = files.filter(x => x.prof_id || x.alumne_ids.length).length;
      $('[data-previ]', dlg).textContent = files.length ? `${files.length} persones · ${lligats} lligades als horaris pel nom${files.length - lligats ? ` · ${files.length - lligats} s'hauran de lligar a mà` : ''}` : '';
      $('[data-desa]', dlg).disabled = !files.length;
    };
    $('[data-desa]', dlg).onclick = async () => {
      try {
        for (const x of files) await acces.desa(x);
        dlg.close();
        toast(`${files.length} persones importades`);
        refresca();
      } catch (err) { alert(err.message); }
    };
  });
}
