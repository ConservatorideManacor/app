// Funció «usuaris» (Supabase Edge Function)
// ---------------------------------------------------------------
// Crea, canvia la contrasenya o esborra els comptes d'entrada. Només l'equip directiu
// (rol «admin» a la taula «acces») la pot fer servir. Necessita la clau secreta del
// servidor, que Supabase posa sola a l'entorn de la funció: mai no surt cap a la web.
// Els comptes de l'equip directiu només els pot tocar un compte root (vegeu esquema.sql).
//
// Accions (POST amb JSON):
//   { accio: 'alta', email, contrasenya? }  crea el compte (o hi posa una contrasenya provisional nova)
//   { accio: 'baixa', email }               esborra el compte: ja no podrà entrar
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resposta = (cos: unknown, estat = 200) =>
  new Response(JSON.stringify(cos), { status: estat, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SECRETA = (JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default as string)
  || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const sa = createClient(URL_, SECRETA, { auth: { persistSession: false, autoRefreshToken: false } });

    // Qui fa la petició? Ha de ser de l'equip directiu.
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user } = { user: null } } = await sa.auth.getUser(jwt);
    if (!user?.email) return resposta({ error: 'Cal entrar a l\'aplicació.' }, 401);
    const { data: jo } = await sa.from('acces').select('*').eq('email', user.email.toLowerCase()).maybeSingle();
    if (jo?.rol !== 'admin') return resposta({ error: 'Només l\'equip directiu pot gestionar usuaris.' }, 403);

    const { accio, email: e, contrasenya } = await req.json();
    const email = String(e ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return resposta({ error: 'Usuari o correu no vàlid.' }, 400);
    if (contrasenya != null && contrasenya !== '' && String(contrasenya).length < 8)
      return resposta({ error: 'La contrasenya ha de tenir almenys 8 caràcters.' }, 400);

    // Comptes de l'equip directiu: només root (cadascú sí que pot tocar el seu). Sense la columna «root»
    // (esquema.sql encara sense executar) o sense cap root, com sempre.
    if ('root' in jo && !jo.root && email !== user.email.toLowerCase()) {
      const { data: ell, error: e1 } = await sa.from('acces').select('rol, root').eq('email', email).maybeSingle();
      if (e1) throw e1;
      const { count, error: e2 } = await sa.from('acces').select('email', { count: 'exact', head: true }).eq('root', true);
      if (e2) throw e2;
      if (ell?.root || (ell?.rol === 'admin' && count))
        return resposta({ error: 'Només el compte root pot canviar els comptes de l\'equip directiu.' }, 403);
    }

    // Cerca el compte pel correu
    const idDe = async (correu: string) => {
      for (let page = 1; ; page++) {
        const { data, error } = await sa.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const u = data.users.find(x => x.email?.toLowerCase() === correu);
        if (u) return u.id;
        if (data.users.length < 1000) return null;
      }
    };

    if (accio === 'alta') {
      const id = await idDe(email);
      const amb = contrasenya ? { password: String(contrasenya), user_metadata: { canvia: true } } : {};
      const { error } = id
        ? await sa.auth.admin.updateUserById(id, { email_confirm: true, ...amb })
        : await sa.auth.admin.createUser({ email, email_confirm: true, ...amb });
      if (error) throw error;
      return resposta({ ok: true, nou: !id });
    }
    if (accio === 'baixa') {
      if (email === user.email.toLowerCase()) return resposta({ error: 'No us podeu esborrar a vosaltres mateixos.' }, 400);
      const id = await idDe(email);
      if (id) { const { error } = await sa.auth.admin.deleteUser(id); if (error) throw error; }
      return resposta({ ok: true });
    }
    return resposta({ error: 'Acció desconeguda.' }, 400);
  } catch (err) {
    return resposta({ error: (err as Error).message || String(err) }, 500);
  }
});
