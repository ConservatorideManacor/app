import { noHiEs, marcaProf } from './professorat.js';
import { $, $$, esc, modal, toast, normalitza, urlBase, confirma, avisa, fitxa, dades, centreRecordat, LOGO_PER_DEFECTE } from './util.js';
import { perfil, demanaCodi, verificaCodi, entraAmbContrasenya, canviaContrasenya, acces, comptes, aCorreu, mostraUsuari, esNomUsuari } from './servidor.js';
import { carregaModel } from './horaris.js';

/* Entrada i gestió d'usuaris (només amb servidor)
 * ---------------------------------------------------------------
 * Entrada amb nom d'usuari i contrasenya (la primera, provisional, la posa l'equip directiu)
 * o amb un codi enviat al correu.
 * L'equip directiu dona accés a cada correu amb un rol i el lliga a un professor
 * o a un o més alumnes dels horaris. Qui és de l'equip directiu, i amb quin càrrec, només ho decideix
 * un compte root (ho fa complir el servidor). Si encara no n'hi ha cap, ho decideix qualsevol admin.
 */
export const ROLS = {
  admin: 'Equip directiu',
  professor: 'Professorat',
  alumne: 'Alumne o tutor/a',
};

// ---------- Entrada ----------
const missatgeError = m => /rate|seconds/i.test(m) ? 'Massa intents seguits. Esperau un minut i tornau-ho a provar.'
  : /invalid login|credentials/i.test(m) ? 'L\'usuari o la contrasenya no són correctes.'
  : /expired|invalid/i.test(m) ? 'El codi no és correcte o ha caducat. Tornau-lo a demanar.'
  : /not allowed|signups/i.test(m) ? 'Aquest correu no té accés. Demanau-ho a secretaria.' : m;

export function vistaEntra(main, enEntrar) {
  let email = '', usuari = '';
  // Logo i nom del centre: el darrer conegut al navegador, i després el de Configuració → Centre
  let centre = centreRecordat();
  dades('centre').then(c => {
    if (!c || (c.logo || '') === (centre.logo || '') && (c.nomCurt || c.nom) === (centre.nomCurt || centre.nom)) return;
    centre = c;
    const cap = $('[data-cap]', main);
    if (cap) cap.outerHTML = capcalera();
  }).catch(() => {});
  const capcalera = () => `<div class="entra-cap" data-cap>
      <img class="entra-logo" src="${esc(centre.logo || LOGO_PER_DEFECTE)}" alt="" onerror="this.src='${LOGO_PER_DEFECTE}'">
      <span class="eyebrow">Benvinguts</span>
      ${centre.nomCurt || centre.nom ? `<p class="entra-centre">${esc(centre.nomCurt || centre.nom)}</p>` : ''}
    </div>`;
  // mode: 'contrasenya' (usuari i contrasenya), 'codi' (correu) o 'verifica' (escriure el codi rebut)
  const pinta = (mode = 'contrasenya', error = '') => {
    main.innerHTML = `<div class="entra card">
      ${capcalera()}
      <h1>${mode === 'contrasenya' ? 'Entrau amb el vostre usuari' : mode === 'codi' ? 'Entrau amb un codi' : 'Escriviu el codi'}</h1>
      ${mode === 'contrasenya' ? `<form class="form" data-f>
          <label class="full">Nom d'usuari<input type="text" name="usuari" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${esc(usuari)}" autofocus></label>
          <label class="full">Contrasenya<input type="password" name="contrasenya" autocomplete="current-password" required></label>
          <div class="actions full"><button class="btn">Entra</button></div></form>
        <div class="entra-alt"><button type="button" class="link" data-mode="codi">Entra amb un codi al correu</button>
          <p class="muted">Heu oblidat la contrasenya? Demanau-ne una de nova a l'equip directiu.</p></div>`
      : mode === 'codi' ? `<p>Escriviu el vostre correu electrònic. Us enviarem un codi per entrar.</p>
        <form class="form" data-f><label class="full">Correu electrònic<input type="email" name="email" autocomplete="email" required value="${esc(email)}" autofocus></label>
          <div class="actions full"><button type="button" class="btn btn-ghost" data-mode="contrasenya">Entra amb usuari i contrasenya</button><button class="btn">Envia'm el codi</button></div></form>`
      : `<p>Us hem enviat un correu a <strong>${esc(email)}</strong>. Escriviu el codi que hi trobareu, o clicau l'enllaç del correu des d'aquest mateix navegador.</p>
        <form class="form" data-f><label class="full">Codi<input name="codi" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6,10}" autofocus></label>
          <div class="actions full"><button type="button" class="btn btn-ghost" data-mode="codi">Canvia el correu</button><button class="btn">Entra</button></div></form>`}
      ${error ? `<p class="note warn">${esc(error)}</p>` : ''}
      <p class="entra-peu muted">Només hi poden entrar el professorat, l'alumnat i les famílies del centre. Si no hi podeu entrar, demanau-ho a secretaria.</p>
    </div>`;
    const f = $('[data-f]', main);
    $$('[data-mode]', main).forEach(b => b.onclick = () => pinta(b.dataset.mode));
    f.onsubmit = async e => {
      e.preventDefault();
      const b = $('button:not([type])', f);
      b.disabled = true;
      try {
        if (mode === 'contrasenya') { usuari = f.usuari.value.trim(); await entraAmbContrasenya(usuari, f.contrasenya.value); enEntrar(); }
        else if (mode === 'codi') { email = f.email.value.trim(); await demanaCodi(email); pinta('verifica'); }
        else { await verificaCodi(email, f.codi.value); toast('Benvinguts'); enEntrar(); }
      } catch (err) { pinta(mode, missatgeError(err.message)); }
    };
  };
  pinta();
}

/* Posar una contrasenya pròpia: obligat després d'entrar amb una de provisional, o quan es vulgui. */
export function vistaContrasenya(main, P, enFet, obligat = false) {
  main.innerHTML = `<div class="entra card">
    <h1>${obligat ? 'Posau la vostra contrasenya' : 'Canvia la contrasenya'}</h1>
    ${obligat ? `<p>Hola, ${esc(P.nom)}. Heu entrat amb una contrasenya provisional: abans de continuar, triau-ne una de vostra que només sapigueu vosaltres.</p>` : ''}
    <p class="muted" style="font-size:.85rem">El vostre nom d'usuari és <strong>${esc(P.usuari)}</strong>. La contrasenya ha de tenir almenys 8 caràcters.</p>
    <form class="form" data-f>
      <input type="text" name="usuari" autocomplete="username" value="${esc(P.usuari)}" hidden>
      <label class="full">Contrasenya nova<input type="password" name="nova" autocomplete="new-password" minlength="8" required autofocus></label>
      <label class="full">Repetiu-la<input type="password" name="repeteix" autocomplete="new-password" minlength="8" required></label>
      <div class="actions full">${obligat ? '' : '<a class="btn btn-ghost" href="#/meu">Cancel·la</a>'}<button class="btn">Desa la contrasenya</button></div>
    </form><p class="note warn" data-err hidden></p></div>`;
  const f = $('[data-f]', main);
  f.onsubmit = async e => {
    e.preventDefault();
    const err = $('[data-err]', main);
    if (f.nova.value !== f.repeteix.value) { err.textContent = 'Les dues contrasenyes no coincideixen.'; err.hidden = false; return; }
    const b = $('button:not([type])', f);
    b.disabled = true;
    try { await canviaContrasenya(f.nova.value); toast('Contrasenya desada'); enFet(); }
    catch (x) {
      b.disabled = false;
      err.textContent = /different from the old|same/i.test(x.message) ? 'La contrasenya nova ha de ser diferent de la provisional.'
        : /weak|short|characters/i.test(x.message) ? 'La contrasenya és massa feble: posau-ne una de més llarga.' : x.message;
      err.hidden = false;
    }
  };
}

export function vistaSenseAcces(main, P, motiu = '') {
  main.innerHTML = `<div class="card empty"><h2>${P.rol ? 'Aquesta pàgina no és per al vostre perfil' : 'Encara no teniu accés'}</h2>
    <p>${P.rol ? esc(motiu || 'No hi teniu accés.') : `Heu entrat com a <strong>${esc(P.usuari)}</strong>, però l'equip directiu encara no us ha donat accés. Demanau-ho a secretaria.`}</p>
    ${P.rol ? '<a class="btn" href="#/">Anau a l\'inici</a>' : ''}</div>`;
}

// ---------- Gestió d'usuaris ----------
// Primer la direcció, després els caps d'estudis i la secretaria; la resta de càrrecs, per ordre alfabètic
const ordreCarrec = c => { const n = normalitza(c || ''), i = ['direc', 'cap d', 'secret'].findIndex(x => n.startsWith(x)); return (i < 0 ? 3 : i) + (/adjunt|vice|sots/.test(n) ? .5 : 0) + (n ? 0 : 1); };
export async function vistaUsuaris(main) {
  const [llista, M, P] = await Promise.all([acces.tots(), carregaModel().catch(() => null), perfil()]);
  const refresca = () => vistaUsuaris(main);
  const profs = M ? Object.values(M.profs).filter(p => !noHiEs(p) && (p.correu || p.app || M.sessions.some(s => s.profId === p.id))).sort((a, b) => (a.complet || a.nom).localeCompare(b.complet || b.nom)) : [];
  const nomProf = id => M?.profs[id]?.complet || M?.profs[id]?.nom || id;
  const nomAlumne = id => M?.alumnes[id]?.nom || id;
  // Compte lligat a un professor afegit a mà que després ha sortit al Gwido: s'ha de tornar a lligar perquè vegi l'horari
  const relligar = f => !!f.prof_id && !!M?.profs[f.prof_id] && M.profs[f.prof_id].id !== f.prof_id;
  const n = r => llista.filter(f => f.rol === r).length;
  const senseLligar = llista.filter(f => (f.rol === 'professor' && (!f.prof_id || relligar(f))) || (f.rol === 'alumne' && !f.alumne_ids.length)).length;
  const lligat = f => f.rol === 'alumne' ? f.alumne_ids.map(nomAlumne).join(', ') : f.prof_id ? nomProf(f.prof_id) : '';
  // El mateix, amb enllaços a la fitxa de cada alumne o professor
  const lligatHtml = f => f.rol === 'alumne' ? f.alumne_ids.map(id => fitxa('alumne', M?.alumnes[id] ? id : '', nomAlumne(id))).join(', ')
    : f.prof_id ? fitxa('professor', M?.profs[f.prof_id] ? f.prof_id : '', nomProf(f.prof_id)) : '';
  // Amb un root al servidor, només ell gestiona l'equip directiu
  const nivells = { carrecs: llista.some(f => 'carrec' in f), roots: llista.filter(f => f.root).length };
  nivells.gestiona = !nivells.roots || !!P?.root;
  const equip = llista.filter(f => f.rol === 'admin').sort((a, b) => ordreCarrec(a.carrec) - ordreCarrec(b.carrec) || (a.carrec || '').localeCompare(b.carrec || '', 'ca') || a.nom.localeCompare(b.nom, 'ca'));
  const altres = llista.filter(f => f.rol !== 'admin');
  const obre = f => `<button type="button" class="lk" data-edita="${esc(f.email)}">${esc(f.nom || mostraUsuari(f.email))}</button>`;
  const marques = f => (relligar(f) ? ' <span class="tag warn">ara és al Gwido: obriu-lo i tornau-lo a triar</span>' : '') + (noHiEs(M?.profs[f.prof_id]) ? ` <span class="tag">${marcaProf(M.profs[f.prof_id]).toLowerCase()}</span>` : '');
  const profsSenseCompte = profs.filter(p => !llista.some(f => f.prof_id && (M.profs[f.prof_id]?.id || f.prof_id) === p.id));

  main.innerHTML = `<div class="page-head"><div><span class="eyebrow">Equip directiu</span><h1>Usuaris i permisos</h1>
      <p>Qui hi pot entrar i què hi veu. La primera contrasenya és provisional.</p></div>
      <div class="hg-accions"><button class="btn btn-ghost btn-sm" data-csv>Importa una llista…</button><button class="btn btn-sm" data-nou>Afegeix una persona</button></div></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card kpi"><b>${n('admin')}</b><span>equip directiu</span></div>
      <div class="card kpi"><b>${n('professor')}</b><span>professorat${profs.length ? ` de ${profs.length} als horaris` : ''}</span></div>
      <div class="card kpi"><b>${n('alumne')}</b><span>alumnes i famílies</span></div>
      <div class="card kpi"><b>${senseLligar}</b><span>sense lligar als horaris</span></div>
    </div>
    ${!M ? '<p class="note warn">Encara no hi ha horaris al servidor: podeu donar accés, però per lligar cada persona al seu horari cal copiar primer els horaris del Gwido.</p>' : ''}
    <section class="card equip-dir"><h2>Equip directiu</h2><ul>${equip.map(f => `<li>
        <span class="ed-nom">${nivells.gestiona ? obre(f) : esc(f.nom || mostraUsuari(f.email))}${f.root ? ' <span class="tag" title="Decideix qui és de l\'equip directiu">root</span>' : ''}</span>
        ${nivells.carrecs ? `<span class="ed-carrec">${f.carrec ? esc(f.carrec) : '<span class="muted">Sense càrrec</span>'}</span>` : ''}
        <span class="ed-correu"><a class="lk" href="mailto:${esc(f.email)}">${esc(f.email).replace('@', '<wbr>@')}</a>${f.prof_id ? `<small>Fa classe: ${lligatHtml(f)}${marques(f)}</small>` : ''}</span></li>`).join('')}</ul></section>
    <div class="card"><div class="toolbar" style="margin:0 0 10px"><input type="search" placeholder="Cerca per nom o usuari" data-cerca style="flex:1"></div>
      <div class="table-wrap"><table><thead><tr><th>Nom</th><th>Usuari</th><th>Rol</th><th>Lligat a</th></tr></thead>
      <tbody>${altres.map(f => `<tr data-fila="${esc(normalitza(f.nom + ' ' + f.email))}"><td>${obre(f)}</td><td>${esc(mostraUsuari(f.email))}</td><td><span class="tag">${esc(ROLS[f.rol])}</span></td>
        <td>${lligat(f) ? lligatHtml(f) + marques(f) : '<span class="tag warn">sense lligar</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Encara no hi ha ningú.</td></tr>'}</tbody></table></div></div>
    ${profsSenseCompte.length ? `<div class="card" style="margin-top:16px">
      <div class="toolbar" style="margin:0 0 8px;justify-content:space-between"><strong>${profsSenseCompte.length} professors del Gwido encara sense accés</strong>
        <button class="btn btn-sm" data-tots>Dona'ls accés a tots</button></div>
      <p class="muted" style="font-size:.85rem">L'usuari de cadascú serà el seu correu del centre sense «@conservatoridemanacor.es» (p. ex. <strong>${esc(usuariProf(profsSenseCompte[0]))}</strong>). Es crearà una contrasenya provisional per a cadascú, que podreu copiar per repartir-les.</p>
      <div class="table-wrap" style="max-height:260px"><table><tbody>${profsSenseCompte.map(p => `<tr><td>${fitxa('professor', p.id, p.complet || p.nom)}</td><td>${esc(usuariProf(p))}</td><td>${p.correu ? esc(p.correu) : '<span class="tag warn">sense correu del centre</span>'}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;

  $('[data-cerca]', main).oninput = e => { const q = normalitza(e.target.value); $$('[data-fila]', main).forEach(tr => { tr.hidden = q && !tr.dataset.fila.includes(q); }); };
  $('[data-nou]', main).onclick = () => finestraUsuari(null, M, profs, refresca, P, llista, nivells);
  $$('[data-edita]', main).forEach(b => b.onclick = () => finestraUsuari(llista.find(f => f.email === b.dataset.edita), M, profs, refresca, P, llista, nivells));
  $('[data-csv]', main).onclick = () => finestraImporta(M, profs, refresca, llista, nivells.gestiona);
  const tots = $('[data-tots]', main);
  if (tots) tots.onclick = async () => {
    if (!await confirma(`Crear l'accés de ${profsSenseCompte.length} professors amb una contrasenya provisional cadascun?`)) return;
    creaEnBloc(profsSenseCompte.map(p => ({ email: aCorreu(usuariProf(p)), nom: p.complet || p.nom, rol: 'professor', prof_id: p.id, alumne_ids: [] })), tots, refresca);
  };
}

const natural = s => s && s.includes(',') ? `${s.slice(s.indexOf(',') + 1).trim()} ${s.slice(0, s.indexOf(',')).trim()}` : (s || '');
const senseAccents = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/* Nom d'usuari proposat: inicials dels noms + primer llinatge («Miquel Àngel Llull Riera» → mallull).
 * Es considera que els dos darrers mots són els llinatges (un sol mot si només n'hi ha dos). */
export function nomUsuari(nom) {
  const m = senseAccents(nom).replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(x => x && !['de', 'del', 'la', 'i', 'y', "d'"].includes(x));
  if (m.length < 2) return m.join('');
  const nLl = m.length >= 4 ? 2 : 1;
  return (m.slice(0, m.length - nLl).map(x => x[0]).join('') + m[m.length - nLl]).replace(/[^a-z0-9]/g, '').slice(0, 30);
}
// Usuari d'un professor: el seu correu del centre sense el domini (o l'identificador del Gwido)
const usuariProf = p => mostraUsuari(p.correu || '') || (p.origen === 'app' ? nomUsuari(`${p.app.nom} ${p.app.llinatges.split(' ')[0]}`) : p.id);
// Contrasenya provisional fàcil de dictar: dues paraules i quatre xifres
function generaContrasenya() {
  const P = ['sol', 'mar', 'pi', 'nota', 'clau', 'do', 're', 'mi', 'fa', 'la', 'flauta', 'piano', 'viola', 'tambor', 'oboe', 'arpa', 'corda', 'veu', 'cor', 'ritme', 'tempo', 'lira', 'tecla', 'arc'];
  const r = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  return `${P[r(P.length)]}-${P[r(P.length)]}-${String(r(10000)).padStart(4, '0')}`;
}
const missatgeAlta = m => /already|exists|registered/i.test(m) ? 'Aquest nom d\'usuari ja existeix.'
  : /Failed to send|fetch|404|not found/i.test(m) ? 'El servidor encara no té la funció per crear usuaris. Avisau qui manté l\'aplicació.' : m;

// Full per donar a la persona amb el seu usuari i la contrasenya provisional
function fitxaEntrada(nom, usuari, contrasenya) {
  modal(`<h2>Dades per entrar</h2>
    <p>Donau aquestes dades a <strong>${esc(nom)}</strong>. En entrar per primera vegada haurà de triar una contrasenya seva.</p>
    <div class="card fitxa-entrada"><p>Adreça: <strong>${esc(urlBase())}</strong></p><p>Usuari: <strong>${esc(usuari)}</strong></p><p>Contrasenya provisional: <strong>${esc(contrasenya)}</strong></p></div>
    <p class="muted" style="font-size:.85rem">Quan tanqueu aquesta finestra ja no la podreu tornar a veure (només se'n pot posar una de nova).</p>
    <div class="actions"><button class="btn btn-ghost" data-copia>Copia</button><button class="btn" data-close>Fet</button></div>`, dlg => {
    $('[data-copia]', dlg).onclick = async () => {
      await navigator.clipboard.writeText(`Conservatori de Manacor\nAdreça: ${urlBase()}\nUsuari: ${usuari}\nContrasenya provisional: ${contrasenya}`);
      toast('Copiat');
    };
  });
}

const CARRECS = ['Direcció', "Cap d'estudis", "Cap d'estudis adjunt/a", 'Secretaria acadèmica'];
function finestraUsuari(f, M, profs, refresca, P, llista, nivells) {
  const rols = Object.entries(ROLS).filter(([k]) => k !== 'admin' || nivells.gestiona);
  const unicRoot = !!f?.root && nivells.roots === 1; // el centre no pot quedar sense root
  const alumnes = M ? Object.values(M.alumnes).sort((a, b) => a.nom.localeCompare(b.nom)) : [];
  let ids = [...(f?.alumne_ids || [])];
  modal(`<h2>${f ? 'Edita l\'accés' : 'Afegeix una persona'}</h2>
    <form class="form" data-f>
      <label>Nom<input type="text" name="nom" required value="${esc(f?.nom || '')}"></label>
      <label>Nom d'usuari<input type="text" name="email" required autocapitalize="none" spellcheck="false" ${f ? 'readonly' : 'pattern="[A-Za-z0-9._\\-]{3,30}|[^@\\s]+@[^@\\s]+\\.[^@\\s]+" title="Lletres sense accents, xifres, punt o guionet (3 a 30). També hi podeu posar un correu."'} value="${esc(f ? mostraUsuari(f.email) : '')}" placeholder="p. ex. jgarcia"></label>
      <label class="full">${f ? 'Contrasenya provisional nova <span class="muted">(deixau-ho buit per no canviar-la)</span>' : 'Contrasenya provisional'}
        <span class="contra"><input type="text" name="contrasenya" autocomplete="off" spellcheck="false" minlength="8" ${f ? '' : 'required'}><button type="button" class="btn btn-ghost btn-sm" data-genera>Genera'n una</button></span>
        <small class="muted">Doneu-la a la persona: en entrar per primera vegada n'haurà de triar una de seva.</small></label>
      <label>Rol<select name="rol" ${unicRoot ? 'disabled' : ''}>${rols.map(([k, t]) => `<option value="${k}" ${(f?.rol || 'professor') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label data-per="admin professor">Professor als horaris<select name="prof_id"><option value="">—</option>${[...profs, ...(noHiEs(M?.profs[f?.prof_id]) ? [M.profs[f.prof_id]] : [])].map(p => `<option value="${esc(p.id)}" ${f?.prof_id === p.id ? 'selected' : ''}>${esc(p.complet || p.nom)}${noHiEs(p) ? ` (${marcaProf(p).toLowerCase()})` : ''}</option>`).join('')}</select></label>
      ${nivells.carrecs && nivells.gestiona ? `<label class="full" data-per="admin">Càrrec<input type="text" name="carrec" list="llista-carrecs" maxlength="80" value="${esc(f?.carrec || '')}" placeholder="p. ex. Cap d'estudis">
        <datalist id="llista-carrecs">${[...new Set([...llista.map(x => x.carrec).filter(Boolean), ...CARRECS])].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>` : ''}
      ${P?.root ? `<label class="full chk-root" data-per="admin"><input type="checkbox" name="root" ${f?.root ? 'checked' : ''} ${unicRoot ? 'disabled' : ''}>
        <span>Accés root<small class="muted">Pot fer tot el que fa l'equip directiu i, a més, decideix qui en forma part.${unicRoot ? ' És l\'únic compte root: per llevar-l\'hi, abans feu root una altra persona.' : ''}</small></span></label>` : ''}
      <div class="full" data-per="alumne"><span class="lbl">Alumnes (un tutor pot tenir més d'un fill)</span>
        <div class="chips" data-ids></div>
        <input type="text" list="llista-alumnes" placeholder="Escriviu el nom de l'alumne" data-cerca-alumne style="margin-top:6px;width:100%">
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
    // Proposa un nom d'usuari a partir del nom (Miquel Àngel Llull → mallull)
    let tocat = !!f;
    form.email.oninput = () => { tocat = true; };
    const proposa = () => { if (!tocat) form.email.value = nomUsuari(form.nom.value); };
    form.nom.oninput = proposa;
    form.prof_id.onchange = () => {
      const p = profs.find(x => x.id === form.prof_id.value);
      if (!p) return;
      if (!form.nom.value.trim()) form.nom.value = p.complet || p.nom;
      if (!tocat) form.email.value = usuariProf(p);
    };
    $('[data-genera]', form).onclick = () => { form.contrasenya.value = generaContrasenya(); };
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
      if (f?.email === P?.email && rol !== 'admin' && !await confirma('Us llevareu a vosaltres mateixos el rol d\'equip directiu. Continuar?')) return;
      const email = f?.email || aCorreu(form.email.value);
      const contrasenya = form.contrasenya.value.trim();
      if (rol === 'admin' && form.root?.checked && !f?.root && !await confirma(`Donar accés root a ${form.nom.value.trim()}? Podrà decidir qui és de l'equip directiu, també sobre el vostre compte.`)) return;
      if (!f && llista.some(x => x.email === email)) return avisa(`El nom d'usuari «${mostraUsuari(email)}» ja és d'una altra persona. Triau-ne un altre (per exemple, ${mostraUsuari(email)}2).`);
      const b = $('button:not([type])', form);
      b.disabled = true;
      try {
        if (!f || contrasenya) await comptes.alta(email, contrasenya);
        await acces.desa({ email, nom: form.nom.value.trim(), rol, prof_id: rol === 'alumne' ? null : form.prof_id.value || null, alumne_ids: rol === 'alumne' ? ids : [],
          ...(form.carrec ? { carrec: rol === 'admin' ? form.carrec.value.trim() : '' } : {}), ...(form.root ? { root: rol === 'admin' && form.root.checked } : {}) });
        dlg.close();
        refresca();
        if (contrasenya) fitxaEntrada(form.nom.value.trim(), mostraUsuari(email), contrasenya);
        else toast('Desat');
      } catch (err) { b.disabled = false; avisa(missatgeAlta(err.message)); }
    };
    const t = $('[data-treu]', form);
    if (t) t.onclick = async () => {
      if (!await confirma(`Treure l'accés a ${f.nom} (${mostraUsuari(f.email)})? Ja no podrà entrar a l'aplicació.`, { ok: 'Sí, continua', perill: true })) return;
      try { await comptes.baixa(f.email); await acces.esborra(f.email); dlg.close(); refresca(); } catch (err) { avisa(missatgeAlta(err.message)); }
    };
  });
}

// Llista enganxada o CSV: nom; rol (opcional); usuari (opcional). El nom es busca als horaris per lligar-lo.
// Es crea el compte de cadascú amb una contrasenya provisional i després es poden copiar totes.
function finestraImporta(M, profs, refresca, llista, gestiona) {
  modal(`<h2>Importa una llista</h2>
    <p>Enganxau una línia per persona amb el <strong>nom</strong> i, si voleu, el <strong>rol</strong> (${gestiona ? 'equip directiu, ' : ''}professor o alumne) i el <strong>nom d'usuari</strong>, separats per punt i coma o tabulador. Es pot copiar directament d'un full de càlcul. Si no hi posau usuari, se'n proposa un a partir del nom. Els noms es cerquen als horaris per lligar cada persona al seu horari.</p>
    <textarea rows="10" data-text placeholder="Miquel Àngel Llull; professor" style="width:100%"></textarea>
    <div data-previ class="muted" style="margin-top:8px"></div>
    <div class="actions"><button class="btn btn-ghost" data-close>Cancel·la</button><button class="btn" data-desa disabled>Crea els usuaris</button></div>`, dlg => {
    const ta = $('[data-text]', dlg);
    let files = [];
    const perNomProf = new Map(profs.flatMap(p => [[normalitza(p.complet || p.nom), p.id], [normalitza(natural(p.complet || p.nom)), p.id]]));
    const perNomAlumne = new Map(M ? Object.values(M.alumnes).flatMap(a => [[normalitza(a.nom), a.id], [normalitza(natural(a.nom)), a.id]]) : []);
    const rolDe = t => /direc|admin|equip/i.test(t) ? 'admin' : /alumn|tutor|fam/i.test(t) ? 'alumne' : 'professor';
    ta.oninput = () => {
      const vists = new Set(llista.map(x => mostraUsuari(x.email)));
      // Columnes separades per punt i coma o tabulador (la coma pot anar dins el nom: «Llull, Miquel Àngel»)
      const sep = /[;\t]/.test(ta.value) ? /[;\t]/ : /$^/;
      files = ta.value.split(/\r?\n/).map(l => l.split(sep).map(x => x.trim())).filter(c => c[0])
        .map(([nom, rol = '', usuari = '']) => {
          const r = rolDe(rol);
          const id = r === 'alumne' ? perNomAlumne.get(normalitza(nom)) : perNomProf.get(normalitza(nom));
          let u = (usuari || nomUsuari(natural(nom))).toLowerCase(), k = 2;
          while (vists.has(u)) u = (usuari || nomUsuari(natural(nom))) + k++;
          vists.add(u);
          return { email: aCorreu(u), nom: natural(nom), rol: r, prof_id: r !== 'alumne' ? id || null : null, alumne_ids: r === 'alumne' && id ? [id] : [] };
        });
      // Sense ser root no es pot donar accés d'equip directiu: el servidor ho rebutjaria amb el compte ja creat
      const directius = gestiona ? 0 : files.filter(x => x.rol === 'admin').length;
      if (directius) files = files.filter(x => x.rol !== 'admin');
      const lligats = files.filter(x => x.prof_id || x.alumne_ids.length).length;
      $('[data-previ]', dlg).innerHTML = (directius ? `<p class="note warn">${directius === 1 ? 'Hi ha una persona' : `Hi ha ${directius} persones`} de l'equip directiu que no s'importarà: aquest accés només el pot donar el compte root.</p>` : '') + (files.length ? `${files.length} persones · ${lligats} lligades als horaris pel nom${files.length - lligats ? ` · ${files.length - lligats} s'hauran de lligar a mà` : ''}
        <div class="table-wrap" style="max-height:220px;margin-top:6px"><table><tbody>${files.map(x => `<tr><td>${esc(x.nom)}</td><td>${esc(mostraUsuari(x.email))}</td><td>${esc(ROLS[x.rol])}</td></tr>`).join('')}</tbody></table></div>` : '');
      $('[data-desa]', dlg).disabled = !files.length;
    };
    $('[data-desa]', dlg).onclick = () => creaEnBloc(files, $('[data-desa]', dlg), refresca);
  });
}

// Crea els comptes d'una llista amb una contrasenya provisional cadascun i les mostra per copiar-les
async function creaEnBloc(files, b, refresca) {
      b.disabled = true;
      const fets = [], errors = [];
      for (const [i, x] of files.entries()) {
        b.textContent = `Creant ${i + 1} de ${files.length}…`;
        const contrasenya = generaContrasenya();
        try { await comptes.alta(x.email, contrasenya); await acces.desa(x); fets.push({ ...x, contrasenya }); }
        catch (err) { errors.push(`${x.nom}: ${missatgeAlta(err.message)}`); }
      }
      refresca();
      const text = fets.map(x => `${x.nom}\t${mostraUsuari(x.email)}\t${x.contrasenya}`).join('\n');
      modal(`<h2>${fets.length} usuaris creats</h2>
        <p>Aquestes són les contrasenyes provisionals. <strong>Copiau-les ara</strong>: quan tanqueu la finestra ja no es podran tornar a veure. Cada persona n'haurà de triar una de seva en entrar.</p>
        <p class="muted">Adreça per entrar: <strong>${esc(urlBase())}</strong></p>
        <div class="table-wrap" style="max-height:320px"><table><thead><tr><th>Nom</th><th>Usuari</th><th>Contrasenya provisional</th></tr></thead>
          <tbody>${fets.map(x => `<tr><td>${esc(x.nom)}</td><td>${esc(mostraUsuari(x.email))}</td><td><code>${esc(x.contrasenya)}</code></td></tr>`).join('')}</tbody></table></div>
        ${errors.length ? `<p class="note warn">No s'han pogut crear:<br>${errors.map(esc).join('<br>')}</p>` : ''}
        <div class="actions"><button class="btn btn-ghost" data-copia>Copia-ho tot (per enganxar a un full de càlcul)</button><button class="btn" data-close>Fet</button></div>`, d2 => {
        $('[data-copia]', d2).onclick = async () => { await navigator.clipboard.writeText(`Nom\tUsuari\tContrasenya provisional\n${text}`); toast('Copiat'); };
      });
}
