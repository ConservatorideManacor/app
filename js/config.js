/* Servidor (Supabase)
 * ---------------------------------------------------------------
 * Si «url» i «clau» estan buits, l'aplicació funciona com fins ara: tot es guarda
 * només al navegador. Quan hi siguin, cada persona entra amb el seu correu i veu
 * només el que li toca (vegeu supabase/LLEGIU.md).
 *
 * La «clau» és la clau PÚBLICA del projecte (anon / publishable): es pot publicar.
 * Mai hi poseu la clau «service_role» ni cap secret.
 */
export const SERVIDOR = {
  url: '',  // p. ex. https://abcdefgh.supabase.co
  clau: '', // Project Settings → API Keys → anon / publishable
};
export const LLIBRERIA = 'https://esm.sh/@supabase/supabase-js@2.49.4';
