# Conservatori de Manacor · Aplicació de gestió

Aplicació web pròpia per a l'**Escola Municipal de Música i Dansa i Conservatori de Manacor**, construïda a partir de l'estructura real del centre al Gwido. No substitueix el Gwido (que continua sent l'eina oficial de matrícula, rebuts i actes), sinó que l'entén i el complementa:

| Secció | Què hi ha |
|---|---|
| **Inici** | Resum del curs: matrícula, programes, grups, properes activitats, trimestre en curs i evolució de l'alumnat des de 2019. |
| **Calendari** | Calendari públic del Gwido, sincronitzat cada dia i classificat en 8 tipus (concerts, admissions, avaluacions, classes magistrals, dansa…). Vista de mes i agenda, cerca, filtres, **afegir a Google Calendar** amb un clic, **exportació .ics** i **subscripció** automàtica (també per tipus). Permet afegir activitats pròpies. |
| **Alumnat** | Base de dades organitzada per ensenyament → curs → itinerari → especialitat. Importa CSV (reconeix l'exportació del Gwido i interpreta noms de programa com «EE REGLAT 3R - ORQUESTRAL»), filtres, estadístiques, exportació CSV i còpies de seguretat. |
| **Ensenyaments** | Les 8 famílies (sensibilització, iniciació, EE, PEI, EP, música a mida, dansa, proves d'accés) amb el pla d'estudis de cada curs, alumnes per itinerari i preus. |
| **Grups** | Els grups del curs amb ocupació de places; agrupacions destacades. |
| **Professorat** | Especialitats actives per departament amb alumnes, equips i professorat d'instrument. |
| **Centre** | Entitats, seus (Seu central i Capdepera) i espais, escales d'avaluació, mòduls del Gwido i categories d'alumnat. |
| **Drive** | Mapa de carpetes del centre amb accés directe des de cada secció. Amb un ID de client de Google: veure'n el contingut, crear l'estructura, crear la carpeta d'expedient de cada alumne i desar-hi còpies de seguretat. |

## Privadesa de l'alumnat

**Cap dada personal d'alumnes no és en aquest repositori.** La base de dades d'alumnat es guarda només al navegador de qui la fa servir (IndexedDB). Per moure-la d'un ordinador a un altre: *Còpia de seguretat (JSON)* → *Restaura còpia*, o desau la còpia al Drive del centre. Els fitxers `alumnat*.csv/json` estan exclosos a `.gitignore`.

El repositori només conté:
- l'estructura del centre (programes, assignatures, especialitats, grups amb recomptes, espais), extreta del Gwido el 02/12/2026;
- el calendari **públic** del Gwido (el mateix que qualsevol pot veure sense contrasenya).

## Posar-la en marxa

```bash
python3 -m http.server 8790
```

i obriu <http://localhost:8790>. (Cal un servidor: obrir `index.html` directament no funciona.)

## Calendari

```bash
python3 tools/sincronitza-gwido.py
```

baixa el calendari públic del Gwido i regenera `data/esdeveniments.json`, `calendari.ics` i `calendaris/<tipus>.ics`. A GitHub, l'acció **Sincronitza el calendari del Gwido** ho fa cada dia sola i només fa commit si hi ha canvis.

Per subscriure-s'hi des de Google Calendar cal que l'aplicació estigui publicada a una adreça pública (p. ex. GitHub Pages: *Settings → Pages → Deploy from a branch → main*). Llavors l'enllaç és `https://<adreça>/calendari.ics`, i Google el refresca automàticament.

Les regles de classificació (quin títol va a quin tipus) són a `CATEGORIES`, al principi de `tools/sincronitza-gwido.py`.

## Actualitzar l'estructura del centre

Quan canviïn programes, preus o grups (normalment cada setembre), cal actualitzar els fitxers de `data/`:

| Fitxer | Origen al Gwido |
|---|---|
| `data/centre.json` | Cursos, Períodes d'avaluació, Edificis, Espais, Equips, Escales, Categories |
| `data/ensenyaments.json` | Estudis → Programes i Apartats |
| `data/especialitats.json` | Estudis → Especialitats (actives) |
| `data/grups.json` | Grups |

## Estructura

```
index.html            esquelet i menú
css/app.css           estils (tema clar i fosc)
js/app.js             rutes i vistes generals
js/calendari.js       calendari, filtres, subscripció
js/ics.js             generació .ics i enllaços de Google Calendar
js/alumnat.js         base de dades d'alumnat (IndexedDB) i importació CSV
js/drive.js           mapa de carpetes i API de Google Drive
js/util.js            utilitats
data/                 estructura del centre i calendari
tools/                sincronització amb el Gwido
```

Sense dependències ni compilació: HTML, CSS i JavaScript.

## Tots els calendaris del Gwido i com compartir-los

- **Activitats** és públic i se sincronitza sol cada dia (`data/esdeveniments.json`).
- Els **calendaris interns** (Reunions, claustres, concerts i avaluacions · Reserva d'espais · Reserva d'espais - alumnat · Registre d'incidències · PEI) es copien amb el marcador **«Copia calendaris Gwido»** (Calendari → *Actualitza des del Gwido*). Es guarden **només al navegador** de qui els copia: no es publiquen al repositori (la carpeta `privat/` està exclosa de git).
- **Compartir**: el botó de compartir de cada calendari el crea a Google Calendar (compte del centre), hi copia els esdeveniments i permet afegir o treure persones (*pot veure* / *pot editar*). Qui el rep el veu al seu Google Calendar i, si entra a l'aplicació amb Google, també aquí. Cal l'ID de client OAuth (secció Drive) amb l'API de Google Calendar activada.

## Horaris i aules

La secció **Horaris i aules** reprodueix els horaris del Gwido i hi afegeix el que li falta:

- Graella setmanal per **professor/a, aula, grup, alumne/a o equip**, amb navegació per setmanes, festius i setmanes d'audicions marcades, i la línia de l'hora actual.
- Les **classes individuals** (al Gwido, grups *no permanents*) i les **col·lectives** (grups permanents) es distingeixen per colors; les classes conjuntes (p. ex. Història 2 i 3) surten en un sol bloc.
- **Llistats**: hores lectives i no lectives de cada professor, ocupació de cada aula per dia, grups amb horari i places, alumnat amb el seu horari complet.
- **Aules lliures** en un dia i una franja, amb la línia de temps de cada aula.
- **Avisos de solapaments** reals (mateixa aula, mateix professor o mateix alumne a la mateixa hora).
- **Exporta .ics** de qualsevol horari: classes setmanals fins a final de curs, sense els dies no lectius (s'importa a Google Calendar).

Els horaris porten noms d'alumnes, per això **no es publiquen**: es copien amb el marcador «Copia horaris Gwido» (botó *Actualitza del Gwido*) i es guarden només al navegador de qui els copia.

## El meu horari i assistència

- **El meu horari** (`#/meu`): cada professor tria el seu nom i veu les classes del dia, les sessions on encara no ha passat llista (des de començament de curs) i l'horari setmanal amb un punt verd (llista passada) o taronja (pendent).
- **Passa llista** (`#/llista/<sessió>/<data>`): com al Gwido, tothom surt present (A) i es marca RJ, SJ, FJ (retard, sortida o falta justificats) o RI, SI, FI (injustificats), amb el motiu de justificació i observacions. Les classes conjuntes es passen juntes. Al costat de cada alumne surten les faltes que ja du en aquell grup.
- **Absències avisades**: des de la fitxa de l'alumne (*Avisa d'una absència*); quan es passa llista surten ja com a falta justificada amb el motiu.
- A la fitxa de cada **grup** hi ha la graella d'assistència i el percentatge de cada alumne; a la de cada **alumne**, el resum per grup i la llista d'absències.
- **Assistència** (`#/assistencia`): seguiment per a l'equip directiu: sessions passades i pendents per professor, alumnat per sota d'un percentatge, darreres absències, exportació CSV i còpia de seguretat.

De moment les llistes es guarden **només al navegador** on es passen (IndexedDB `conservatori-manacor-assistencia`). Perquè cada professor les passi des del seu mòbil i l'equip directiu les vegi totes, cal el servidor amb accés per usuari; el magatzem de `js/assistencia.js` és l'única peça que s'ha de canviar.

## Servidor amb accés per usuari

Amb el servidor (Supabase), cada persona entra amb el seu correu, sense contrasenya, i veu només el que li toca: l'equip directiu ho veu tot; el professorat, el seu horari i els seus grups, i passa llista només dels seus; l'alumnat i les famílies, el seu horari i la seva assistència. Els permisos els aplica el servidor.

- `supabase/esquema.sql`: taules, permisos per rol i funcions.
- `supabase/LLEGIU.md`: com posar-lo en marxa (crear el projecte, l'entrada per correu i el primer administrador).
- `js/config.js`: adreça del projecte i clau pública. Si és buit, l'aplicació funciona com abans, tot en local.
- `js/servidor.js`: connexió, entrada i repartiment dels horaris (la part de cada professor i de cada alumne).
- `js/usuaris.js`: pantalla d'entrada i gestió d'usuaris (**Usuaris**, només per a l'equip directiu).
