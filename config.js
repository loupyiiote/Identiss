/* Identiss — configuration publique Supabase.
   Projet séparé « Identiss » de Ginette (Frankfurt).
   La clé publishable est publique par conception ; la sécurité
   vient des règles RLS de schema.sql. Ne mets JAMAIS ici la
   clé secrète (service_role / sb_secret). */
window.IDENTISS_CONFIG = {
  SUPABASE_URL: 'https://vdrxnngnqiisuvzqmegn.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_YMefhJDlmZqZhdEKvzGdbA_HjvCLA55',
  /* Clé publique VAPID (notifications de la créatrice) : publique par
     conception, la clé privée reste en secret côté serveur. */
  VAPID_PUBLIC_KEY: 'BDgVVbEh9F4nDO43oyAklUeBXBqww6bwvmYH_Wg24q8OeoskBVkoTyjN9Sc93muW2fPgpPJiqXw8JLseGRo6ju0'
};
