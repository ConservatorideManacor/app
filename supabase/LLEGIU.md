# Servidor del Conservatori (Supabase)

Amb el servidor, cada persona entra a l'aplicació amb el seu correu i hi veu només el que li toca:

| Rol | Què veu i què pot fer |
|---|---|
| **Equip directiu** (`admin`) | Tot: horaris de tothom, assistència de tots els grups, seguiment, alumnat, usuaris. Actualitza els horaris del Gwido. |
| **Equip directiu amb root** (`admin` + `root`) | El mateix i, a més, és l'únic que decideix qui és de l'equip directiu, amb quin càrrec, i que pot canviar la contrasenya o esborrar els comptes de l'equip directiu. Sempre n'hi ha d'haver almenys un. |
| **Professorat** (`professor`) | El seu horari i els seus grups. Passa llista només dels seus grups i avisa d'absències del seu alumnat. |
| **Alumne o tutor/a** (`alumne`) | El seu horari i la seva assistència (sense les observacions internes). Pot avisar d'una absència. Un tutor pot tenir més d'un fill. |

Qui entra amb un correu que no és a la llista d'usuaris no veu res. Els permisos els aplica el servidor (seguretat a nivell de fila), no l'aplicació: encara que algú manipulàs el navegador, no podria llegir ni escriure el que no li toca.

Les pàgines públiques (calendari, ensenyaments, grups, professorat, centre) continuen obertes com ara.

## Posada en marxa (una sola vegada, uns 20 minuts)

### 1. Crear el projecte
1. Entrau a <https://supabase.com> i creau un compte (millor amb un correu del centre).
2. **New project**. Nom: `conservatori-manacor`. Regió: **Central EU (Frankfurt)** o **West EU (Ireland)**, perquè les dades de l'alumnat quedin a la Unió Europea. Guardau la contrasenya de la base de dades en un lloc segur (no la necessitareu per a l'app).
3. El pla gratuït basta per començar (500 MB, 50.000 usuaris). Un projecte gratuït es posa en pausa si passa una setmana sense ús; amb el curs en marxa no passarà.

### 2. Crear les taules i els permisos
1. **SQL Editor → New query**.
2. Enganxau tot el contingut de [`esquema.sql`](esquema.sql) i clicau **Run**. Es pot tornar a executar més endavant sense perdre dades.
3. Donau-vos accés d'equip directiu amb nivell root: en una consulta nova, canviau el correu i el nom i executau:
   ```sql
   insert into public.acces (email, nom, rol, root) values ('el-vostre-correu@exemple.cat', 'Nom Llinatges', 'admin', true);
   ```
   La resta de persones ja les afegireu des de l'aplicació (**Accessos**).

### 3. Configurar l'entrada per correu
1. **Authentication → Sign In / Providers → Email**: activat. Deixau la llargària del codi a 6 xifres.
2. **Authentication → URL Configuration**:
   - *Site URL*: `https://conservatoridemanacor.github.io/app/`
   - *Redirect URLs*: afegiu també `http://localhost:8790/` (per a les proves).
3. **Authentication → Emails → Templates → Magic link**. Perquè es pugui entrar amb el codi (també si el correu s'obre en un altre aparell), poseu-hi:
   - *Subject*: `Codi per entrar al Conservatori de Manacor`
   - *Body*:
     ```html
     <h2>Conservatori de Manacor</h2>
     <p>El vostre codi per entrar és:</p>
     <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
     <p>O clicau aquí des del mateix navegador: <a href="{{ .ConfirmationURL }}">Entra</a></p>
     <p>Si no l'heu demanat, no en feu cas.</p>
     ```
   Feu el mateix amb la plantilla **Confirm signup** (la reben els que entren per primera vegada).
4. **Correu de sortida (important).** El correu que Supabase du de sèrie només envia a l'equip del projecte i molt pocs per hora: serveix per provar, però no per a tot el professorat. A **Authentication → Emails → SMTP Settings** configurau un servidor propi, per exemple:
   - el Google Workspace del centre (`smtp.gmail.com`, port 465, un compte del centre i una *contrasenya d'aplicació*), o
   - un servei d'enviament com Brevo o Resend (tenen pla gratuït).

   Remitent recomanat: `Conservatori de Manacor <no-respongueu@…>`.

### 4. Connectar l'aplicació
1. **Project Settings → API Keys**: copiau l'adreça del projecte (`https://….supabase.co`) i la clau **anon / publishable**.
2. Posau-les a [`js/config.js`](../js/config.js) (o passau-les a qui mantengui l'app). Aquesta clau és pública per disseny: es pot publicar. **Mai** hi poseu la clau `service_role` ni la contrasenya de la base de dades.
3. Publicau el canvi. A partir d'aquí l'app demana entrar a les pàgines privades.

### 4 bis. Usuaris amb nom d'usuari i contrasenya
Cada persona entra amb un **nom d'usuari** i una contrasenya. La primera la posa l'equip directiu (provisional) i en entrar cadascú en tria una de seva. El nom d'usuari és el correu del centre sense el domini: `jgarcia` és `jgarcia@conservatoridemanacor.es` (així, quan hi hagi el correu configurat, cadascú podrà recuperar la contrasenya). Qui no té correu del centre (per exemple, les famílies) pot entrar amb el seu correu sencer. Els correus del professorat es copien del Gwido amb el marcador «Copia horaris» i només els veu l'equip directiu.

Per crear els comptes cal la funció [`functions/usuaris/index.ts`](functions/usuaris/index.ts) al servidor (només l'equip directiu la pot fer servir; la clau secreta la hi posa Supabase i no surt mai cap a la web):
1. **Edge Functions → Deploy a new function → Via Editor**. Nom: `usuaris`. Enganxau-hi el contingut del fitxer i **Deploy**.
2. A la configuració de la funció, desactivau **Verify JWT with legacy secret** (la mateixa funció comprova qui la crida).
3. **Authentication → Sign In / Providers**: desactivau **Allow new users to sign up**. Així només hi ha els comptes que crea l'equip directiu.

### 4 ter. Directori
Executau al SQL Editor el bloc «Fitxes amb dades personals» d'[`esquema.sql`](esquema.sql). Després, a l'aplicació, **Directori → Actualitza del Gwido**. L'equip directiu hi veu les fitxes; el professorat, l'alumnat i les famílies només hi veuen el correu del centre del professorat.

### 4 quater. Equip directiu i nivell root
En un projecte que ja funcionava sense root:
1. Tornau a publicar la funció `usuaris` amb el fitxer actual ([`functions/usuaris/index.ts`](functions/usuaris/index.ts)). És imprescindible: la versió antiga deixa que qualsevol admin posi una contrasenya nova al compte root.
2. Executau [`esquema.sql`](esquema.sql) sencer i, després, posau el primer root (el compte ja ha d'existir a **Accessos**):
   ```sql
   update public.acces set rol = 'admin', root = true where email = 'el-vostre-correu@exemple.cat';
   ```
3. A **Accessos → Equip directiu**, el compte root clica el nom de cadascú per posar-li el càrrec.

Qui pot entrar al projecte de Supabase (SQL Editor, claus) està per damunt de root: limitau-ne l'accés.

### 4 quinquies. Substitucions
Executau al SQL Editor el bloc «Substitucions» del final d'[`esquema.sql`](esquema.sql) (o el fitxer sencer). Mentre dura una substitució:
- qui substitueix veu l'horari del titular junt amb el seu, passa les seves llistes, i en té els tutorats amb els contactes de les famílies;
- les famílies i la resta del professorat veuen el nom de qui fa les classes, i res més: ni que hi ha una baixa, ni dates;
- no s'obre la fitxa personal del titular ni les reunions que ha anotat.

En acabar la substitució (a la fitxa del professor), l'accés es perd a l'instant. Els noms es tornen a repartir sols quan algú de l'equip directiu entra a l'aplicació. Qui substitueix necessita un accés de professor lligat al seu nom (**Accessos**).

### 5. Primeres passes dins l'aplicació
1. Entrau amb el vostre usuari i contrasenya (o amb el codi per correu).
2. **Horaris → Actualitza del Gwido**: importau `gwido-horaris.json` com sempre. Ara es puja al servidor i es reparteix: cada professor rep només els seus grups i cada alumne només el seu horari.
3. **Usuaris → Importa una llista…**: enganxau des d'un full de càlcul una línia per persona amb `nom; rol; usuari` (l'usuari és opcional: se'n proposa un a partir del nom). Es creen els comptes amb una contrasenya provisional cadascun, que podeu copiar en un full per repartir-les. Els noms es cerquen als horaris per lligar cada persona al seu horari; els que no es trobin, els lligau a mà: clicau el nom de la persona.
4. Si teníeu llistes passades en aquest navegador d'abans del servidor: **Assistència → Còpia de seguretat → Puja-les al servidor**.

Cada vegada que es tornin a copiar els horaris del Gwido (canvis de grup, altes, baixes), el repartiment es refà sol. Les llistes passades no es perden.

## Què es guarda al servidor

| Taula | Contingut |
|---|---|
| `acces` | Usuari (o correu), nom, rol, càrrec i a qui està lligat cada usuari. Les contrasenyes les guarda el sistema d'entrada de Supabase, xifrades. |
| `horaris` | La còpia dels horaris del Gwido (sencera, només per a l'equip directiu) i la part de cada professor i alumne. |
| `assignacions`, `matricules` | Quins grups té cada professor i a quins grups és cada alumne (per als permisos). |
| `controls` | Cada llista passada: data, grup, marca de cada alumne (A, RJ, SJ, FJ, RI, SI, FI), motiu i observacions. |
| `previstes` | Absències avisades. |
| `fitxes` | Dades personals del professorat, l'alumnat i els tutors copiades del Gwido (telèfons, correus, NIF, data de naixement, adreça del professorat). També hi ha el professorat afegit o completat a l'app (Professorat → + Afegir professor), amb les especialitats i a qui substitueix; tornar a copiar les dades del Gwido no ho esborra. **Només les pot llegir l'equip directiu.** No s'hi copien ni comptes bancaris, ni targeta sanitària, ni Seguretat Social. |

Les dades personals de la base d'alumnat (telèfons, correus de les famílies…) **no** es pugen: continuen només al navegador de qui les gestiona.

## Proves sense servidor
Amb `js/config.js` buit, l'aplicació funciona com abans: tot es guarda al navegador i no demana entrar.
