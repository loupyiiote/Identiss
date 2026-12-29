/* Identiss PWA v5 — compte synchronisé Supabase (nouveau projet séparé),
   mode démo local clairement étiqueté tant que config.js est vide.
   Aucun secret ici : seule la clé publishable publique ira dans config.js. */
'use strict';

const APP_VERSION = 'v24';
const CFG = window.IDENTISS_CONFIG || {};
const SUPABASE_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = String(CFG.SUPABASE_PUBLISHABLE_KEY || '').trim();
const VAPID_PUBLIC_KEY = String(CFG.VAPID_PUBLIC_KEY || '').trim();
const REMOTE = !!(SUPABASE_URL && SUPABASE_KEY);
const LS = {
  session: 'identiss-session',
  cache: 'identiss-cache-v1',
  demo: 'identiss-demo-v1',
  device: 'identiss-device-v1',
  installDismissed: 'identiss-install-dismissed'
};
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
const nowISO = () => new Date().toISOString();
const clone = (v) => JSON.parse(JSON.stringify(v));
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function fmtDate(v, opts) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d)) return String(v);
  return d.toLocaleString('fr-FR', opts || { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtDay(v) { return fmtDate(v, { weekday: 'long', day: 'numeric', month: 'long' }); }
function toLocalInput(v) {
  if (!v) return '';
  const d = new Date(v); if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function durationText(ms) {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const m = Math.round(ms / 60000);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return h + ' h' + (r ? ' ' + String(r).padStart(2, '0') : '');
  return Math.floor(h / 24) + ' j ' + (h % 24) + ' h';
}
/* Date importante d'un alter : stockée en YYYY-MM-DD, rappel annuel jour+mois. */
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function validImportantDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim());
  if (!m) return '';
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
  return m[1] + '-' + m[2] + '-' + m[3];
}
function importantDateLabel(v) {
  const date = validImportantDate(v);
  if (!date) return '';
  const [y, mo, d] = date.split('-').map(Number);
  const base = (d === 1 ? '1er' : d) + ' ' + MONTHS_FR[mo - 1];
  return y === new Date().getFullYear() ? base : base + ' ' + y;
}
function isImportantDateToday(v, today) {
  const date = validImportantDate(v);
  if (!date) return false;
  const now = today || new Date();
  const [, mo, d] = date.split('-').map(Number);
  if (mo === now.getMonth() + 1 && d === now.getDate()) return true;
  // 29 février : fêté le 28 les années sans 29.
  const leap = (now.getFullYear() % 4 === 0 && now.getFullYear() % 100 !== 0) ||
    now.getFullYear() % 400 === 0;
  return mo === 2 && d === 29 && !leap && now.getMonth() === 1 && now.getDate() === 28;
}
function todaysImportantMembers(today) {
  return S.members.filter((m) => !m.archived && isImportantDateToday(m.importantDate, today));
}

/* ---------- État ---------- */
function emptyState() {
  if (window.IdentissImport && IdentissImport.emptyState) return IdentissImport.emptyState();
  return {
    version: 1, systemName: '',
    settings: {
      theme: 'noel', access: 'standard', lockDelay: 0,
      isSystem: null, displayName: '',
      sharing: {
        confiance: { front: true, alters: true, journal: false, notes: false, chat: false, sondages: true, inner: false },
        proche: { front: true, alters: true, journal: false, notes: false, chat: false, sondages: false, inner: false },
        ami: { front: false, alters: false, journal: false, notes: false, chat: false, sondages: false, inner: false }
      },
      publicFields: { systemName: false, front: false, alters: false, description: false }
    },
    members: [], groups: [], links: [], fronts: [], thoughts: [], journal: [],
    notes: [], chat: [], polls: [], places: [], importantNotes: [], people: [],
    gallery: []
  };
}
function normalizeState(input) {
  let s = input;
  if (window.IdentissImport && IdentissImport.normalizeState) {
    try { s = IdentissImport.normalizeState(clone(input || {})); } catch (e) { s = input; }
  }
  const base = emptyState();
  s = Object.assign({}, base, s || {});
  s.settings = Object.assign({}, base.settings, (s && s.settings) || {});
  s.settings.sharing = Object.assign({}, base.settings.sharing, s.settings.sharing || {});
  s.settings.publicFields = Object.assign({}, base.settings.publicFields, s.settings.publicFields || {});
  ['members','groups','links','fronts','thoughts','journal','notes','chat','polls','places','importantNotes','people','gallery']
    .forEach((k) => { if (!Array.isArray(s[k])) s[k] = []; });
  if (!['noel','clair','nuit','auto'].includes(s.settings.theme)) s.settings.theme = 'noel';
  if (!['standard','confort','malvoyance'].includes(s.settings.access)) s.settings.access = 'standard';
  if (![0,5,15].includes(Number(s.settings.lockDelay))) s.settings.lockDelay = 0;
  if (s.settings.isSystem !== true && s.settings.isSystem !== false) s.settings.isSystem = null;
  if (typeof s.settings.displayName !== 'string') s.settings.displayName = '';
  return s;
}

let S = emptyState();
let route = { tab: 'accueil', view: 'home', id: null, extra: null };
/* Sélecteur de fichiers (galerie photos / fichiers de la tablette) :
   l'ouvrir masque la page. Sans suspension, le retour du choix déclenchait
   le verrouillage automatique (délai 0), fermait la fenêtre en cours et
   perdait le fichier choisi. On suspend donc l'auto-verrouillage pendant
   le sélecteur, plus une grâce de 2 minutes après le retour. Le
   verrouillage manuel et celui à l'ouverture ne changent pas. */
let filePickerActive = false;
let filePickerGraceUntil = 0;
const FILE_PICKER_GRACE_MS = 2 * 60000;
function markFilePickerOpened() {
  filePickerActive = true;
  // Plafond de sécurité si l'événement de retour n'arrive jamais.
  filePickerGraceUntil = Date.now() + 15 * 60000;
  saveRoute();
}
function markFilePickerReturned() {
  filePickerActive = false;
  filePickerGraceUntil = Date.now() + FILE_PICKER_GRACE_MS;
}
function filePickerSuspendsLock() {
  return filePickerActive || Date.now() < filePickerGraceUntil;
}
function isFileInput(el) {
  return !!(el && el.tagName === 'INPUT' && el.type === 'file');
}
document.addEventListener('click', (e) => {
  if (isFileInput(e.target)) markFilePickerOpened();
}, true);
document.addEventListener('change', (e) => {
  if (isFileInput(e.target)) markFilePickerReturned();
}, true);
document.addEventListener('cancel', (e) => {
  if (isFileInput(e.target)) markFilePickerReturned();
}, true);

/* Route courante persistée (onglet/vue/id seulement, aucune donnée
   sensible) : si la tablette recharge la page pendant le sélecteur de
   fichiers, on retombe après déverrouillage sur l'onglet où elle était
   (par ex. la Galerie) au lieu de l'Accueil. Restauration seulement si
   elle date de moins de 30 minutes, pour ne pas rouvrir l'app le
   lendemain sur un vieil onglet. */
const ROUTE_KEY = 'identiss-route-v1';
const ROUTE_TABS = ['accueil', 'alters', 'inner', 'journal', 'chat', 'amis', 'galerie', 'plus', 'notifications'];
let routeRestored = false;
function saveRoute() {
  try {
    localStorage.setItem(ROUTE_KEY, JSON.stringify({
      tab: route.tab, view: route.view, id: route.id, extra: route.extra, at: Date.now()
    }));
  } catch (e) { /* stockage indisponible : comportement actuel */ }
}
function restoreRoute() {
  if (routeRestored) return;
  routeRestored = true;
  try {
    const params = new URLSearchParams(location.search || '');
    if (params.get('notification') === '1') {
      route = { tab: 'notifications', view: 'home', id: null, extra: null };
      params.delete('notification');
      const q = params.toString();
      history.replaceState(null, '', location.pathname + (q ? '?' + q : ''));
      return;
    }
  } catch (e) { /* lien de notification illisible : route habituelle */ }
  if (pendingFriendCode) return; // invitation reçue : l'accueil la montre
  try {
    const raw = localStorage.getItem(ROUTE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || !ROUTE_TABS.includes(saved.tab)) return;
    if (!saved.at || Date.now() - Number(saved.at) > 30 * 60000) return;
    const clean = (v) => (typeof v === 'string' && v.length <= 80 ? v : null);
    route = {
      tab: saved.tab,
      view: clean(saved.view) || 'home',
      id: clean(saved.id),
      extra: clean(saved.extra)
    };
  } catch (e) { /* route illisible : on reste sur l'accueil */ }
}
let session = loadJSON(LS.session);
let demoMode = !REMOTE;
let unlocked = false;
let baseVersion = 0;       // version serveur connue
let dirty = false;         // modifications locales non synchronisées
let syncState = REMOTE ? 'attente' : 'demo';
let saveTimer = null;
let conflictRemote = null;
let searchText = '';
let journalTab = 'journal';
let innerTab = 'map';
let blocTab = 'infos';
let groupFilter = '';
let statsRange = { kind: '7', from: '', to: '' };
let calMonth = new Date(); calMonth.setDate(1);
let deferredInstall = null;
let amis = { loaded: false, error: '', myCode: null, preview: null, access: [], sharedAccess: [], snapshots: {}, profiles: {}, trimmed: false };
let notifBox = { loaded: false, loading: false, error: '', items: [], unread: 0, lastCountAt: 0 };
let pendingFriendCode = '';
try { pendingFriendCode = localStorage.getItem('identiss-ami-code') || ''; } catch (e) {}
let snapshotTimer = null;

function loadJSON(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
  catch (e) { return null; }
}
function saveJSON(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) { return false; }
}
function device() {
  return loadJSON(LS.device) || {};
}
function saveDevice(patch) {
  saveJSON(LS.device, Object.assign({}, device(), patch));
}
function cacheKey() {
  if (demoMode) return LS.demo;
  const uidUser = session && session.user && session.user.id;
  return uidUser ? LS.cache + ':' + uidUser : LS.cache;
}
function persistCache() {
  const ok = saveJSON(cacheKey(), { state: S, baseVersion, dirty, savedAt: nowISO() });
  if (!ok) toast('Stockage du téléphone plein : exporte une sauvegarde dans Plus.');
}
function isSystemPrefKey() {
  const uidUser = session && session.user && session.user.id;
  return 'identiss-is-system:' + (uidUser || 'demo');
}
function rememberIsSystem(value) {
  try { localStorage.setItem(isSystemPrefKey(), value ? 'true' : 'false'); } catch (e) {}
}
function applyRememberedIsSystem() {
  try {
    const v = localStorage.getItem(isSystemPrefKey());
    if (v === 'true' || v === 'false') S.settings.isSystem = (v === 'true');
  } catch (e) {}
}
function loadCache() {
  const c = loadJSON(cacheKey());
  if (c && c.state) {
    S = normalizeState(c.state);
    applyRememberedIsSystem();
    baseVersion = Number(c.baseVersion || 0);
    dirty = !!c.dirty;
    return true;
  }
  S = emptyState(); baseVersion = 0; dirty = false;
  return false;
}
function stateSize() {
  try { return new Blob([JSON.stringify(S)]).size; } catch (e) { return JSON.stringify(S).length; }
}
function touch() {
  dirty = true;
  persistCache();
  updateSyncBadge();
  scheduleSync();
}
function scheduleSync() {
  if (demoMode) { syncState = 'demo'; updateSyncBadge(); return; }
  syncState = navigator.onLine ? 'attente' : 'horsligne';
  updateSyncBadge();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { syncNow().catch(() => {}); }, 900);
}

/* ---------- Thème / accessibilité / décor ---------- */
function effectiveTheme() {
  const t = S.settings.theme || 'noel';
  if (t === 'auto') return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'nuit' : 'clair';
  return t;
}
function applyAppearance() {
  document.documentElement.dataset.theme = effectiveTheme();
  document.documentElement.dataset.access = S.settings.access || 'standard';
  buildDecor();
}
function buildDecor() {
  const decor = $('#decor');
  if (!decor || decor.dataset.built) return;
  decor.dataset.built = '1';
  let html = '<div class="garland" aria-hidden="true">';
  for (let i = 0; i < 18; i++) html += '<i></i>';
  html += '</div><div class="hills"></div>';
  const flakes = ['❄', '❅', '❆', '•'];
  for (let i = 0; i < 46; i++) {
    const left = Math.random() * 100;
    const size = 12 + Math.random() * 20;
    const dur = 9 + Math.random() * 14;
    const delay = -Math.random() * 18;
    html += '<span class="snow" style="left:' + left + '%;font-size:' + size +
      'px;animation-duration:' + dur + 's;animation-delay:' + delay + 's">' +
      flakes[i % flakes.length] + '</span>';
  }
  decor.innerHTML = html;
}

/* ---------- Supabase Auth + REST (fetch direct) ---------- */
function headers(useSession) {
  const h = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (useSession && session && session.access_token) h.Authorization = 'Bearer ' + session.access_token;
  else if (SUPABASE_KEY.startsWith('eyJ')) h.Authorization = 'Bearer ' + SUPABASE_KEY;
  return h;
}
function friendlyError(status, payload) {
  const raw = (payload && (payload.msg || payload.message || payload.error_description || payload.error)) || '';
  const code = (payload && (payload.error_code || payload.code)) || '';
  const both = raw + ' ' + code;
  let msg = 'Le serveur n’a pas pu répondre comme prévu. Réessaie dans un moment.';
  if (/over_email_send_rate_limit|email rate limit/i.test(both) ||
      (status === 429 && /email/i.test(both))) {
    // Limite du service d'e-mails gratuit : 2 e-mails de confirmation
    // par heure. Ce n'est pas un problème de mot de passe.
    msg = 'Trop d’e-mails de confirmation ont été envoyés cette heure-ci : ' +
      'le service gratuit est limité à 2 par heure, donc ton inscription n’a ' +
      'peut-être pas été créée. Réessaie dans environ une heure. ' +
      'Si tu as déjà un compte, connecte-toi simplement avec ton mot de passe.';
  }
  else if (status === 429 || /rate limit|too many requests/i.test(both)) {
    msg = 'Trop d’essais d’un coup. Attends quelques minutes, puis réessaie tranquillement.';
  }
  else if (/already registered|already exists|user_already_exists/i.test(both)) msg = 'Un compte existe déjà avec cette adresse e-mail. Connecte-toi, ou utilise « Mot de passe oublié ? ».';
  else if (/invalid login credentials|invalid_credentials/i.test(both)) msg = 'Cette adresse e-mail ou ce mot de passe ne correspond pas. Vérifie les majuscules, ou utilise « Mot de passe oublié ? ».';
  else if (/email not confirmed|email_not_confirmed/i.test(both)) msg = 'Ton adresse e-mail n’est pas encore confirmée : ouvre l’e-mail de confirmation reçu (regarde aussi les courriers indésirables), clique sur le lien, puis connecte-toi. Si le lien a expiré, utilise « Mot de passe oublié ? » pour en recevoir un nouveau.';
  else if (/otp_expired|token.*expired|expired.*token/i.test(both)) msg = 'Ce lien a expiré ou a déjà été utilisé. Connecte-toi si ton compte existe, ou utilise « Mot de passe oublié ? » pour recevoir un nouveau lien.';
  else if (/weak_password|password.*(short|weak|length)/i.test(both) ||
           (/password/i.test(raw) && status === 422)) msg = 'Ce mot de passe est trop court ou trop simple. Choisis-en un d’au moins 8 caractères.';
  else if (/email_address_invalid|invalid.*email|validation_failed/i.test(both)) msg = 'Cette adresse e-mail semble incomplète ou invalide. Vérifie-la, puis réessaie.';
  else if (/signup_disabled|signups? (are )?disabled/i.test(both)) msg = 'Les nouvelles inscriptions sont fermées pour l’instant. Réessaie plus tard.';
  else if (status === 401 || status === 403) msg = 'Ta session a expiré. Reconnecte-toi pour continuer.';
  else if (/invitation|code ami/i.test(raw) && raw.length < 220) msg = raw;
  else if (status === 404) msg = 'La table Identiss est introuvable côté serveur : le schéma SQL n’a peut-être pas encore été appliqué.';
  else if (status >= 500) msg = 'Le serveur d’Identiss a un souci temporaire. Tes données ne sont pas perdues : réessaie dans quelques minutes.';
  const e = new Error(msg); e.status = status; return e;
}
/* Adresse de retour après confirmation e-mail / mot de passe oublié.
   Dérivée de l'adresse réellement ouverte, casse comprise : GitHub Pages
   distingue /Identiss/ (l'application) de /identiss/ (erreur 404).
   Sans cette adresse explicite, le lien de confirmation dépendait du
   seul réglage par défaut côté serveur. */
function authRedirectUrl() {
  try {
    if (!/^https?:$/.test(location.protocol)) return '';
    let path = location.pathname || '/';
    if (/\/index\.html?$/i.test(path)) path = path.replace(/index\.html?$/i, '');
    if (!path.endsWith('/')) path += '/';
    return location.origin + path;
  } catch (e) { return ''; }
}
function authPathWithRedirect(path) {
  const back = authRedirectUrl();
  return back ? path + '?redirect_to=' + encodeURIComponent(back) : path;
}
async function parseRes(res) {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch (e) { return text; }
}
async function authFetch(path, opts) {
  const o = opts || {};
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method: o.method || 'POST',
      headers: headers(!!o.useSession),
      body: o.body == null ? undefined : JSON.stringify(o.body)
    });
  } catch (e) {
    const err = new Error('Pas de connexion pour l’instant. Réessaie quand le réseau revient.');
    err.code = 'NETWORK'; throw err;
  }
  const data = await parseRes(res);
  if (!res.ok) throw friendlyError(res.status, data);
  return data;
}
function sessionFrom(data) {
  if (!data || !data.access_token) return null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || null,
    expires_at: data.expires_at || (Math.floor(Date.now() / 1000) + (data.expires_in || 3600)),
    user: data.user || null
  };
}
function setSession(sess) {
  session = sess;
  saveJSON(LS.session, sess);
}
let refreshPromise = null;
async function refreshSession() {
  if (!session || !session.refresh_token) return null;
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const data = await authFetch('/auth/v1/token?grant_type=refresh_token', {
        body: { refresh_token: session.refresh_token }
      });
      const fresh = sessionFrom(data);
      if (fresh) { setSession(fresh); return fresh; }
      return null;
    } catch (e) {
      // Hors ligne, on garde la session locale : le PIN + le cache doivent
      // permettre d'ouvrir l'application sans réseau. On ne déconnecte que
      // si le serveur refuse vraiment le jeton de rafraîchissement.
      if (e && (e.status === 400 || e.status === 401 || e.status === 403)) setSession(null);
      return null;
    }
    finally { refreshPromise = null; }
  })();
  return refreshPromise;
}
async function ensureSession() {
  if (!session) return null;
  if ((session.expires_at || 0) * 1000 > Date.now() + 60000) return session;
  if (!navigator.onLine) return session; // ouverture hors ligne via PIN + cache
  const fresh = await refreshSession();
  return fresh || (session && session.access_token ? session : null);
}
async function apiFetch(path, opts) {
  const o = opts || {};
  const sess = await ensureSession();
  if (!sess) { const e = new Error('Ta session a expiré. Reconnecte-toi pour continuer.'); e.code = 'SESSION'; throw e; }
  async function attempt() {
    let res;
    try {
      res = await fetch(SUPABASE_URL + path, {
        method: o.method || 'GET',
        headers: Object.assign(headers(true), o.prefer ? { Prefer: o.prefer } : {}),
        body: o.body == null ? undefined : JSON.stringify(o.body)
      });
    } catch (e) {
      const err = new Error('Hors ligne : tes données restent sur cet appareil et partiront au retour du réseau.');
      err.code = 'NETWORK'; throw err;
    }
    const data = await parseRes(res);
    if (!res.ok) throw friendlyError(res.status, data);
    return data;
  }
  try { return await attempt(); }
  catch (e) {
    if (e.status === 401 && await refreshSession()) return attempt();
    throw e;
  }
}
function userId() { return session && session.user ? session.user.id : null; }
function userEmail() { return session && session.user ? (session.user.email || '') : ''; }

/* ---------- Synchronisation de l'état ---------- */
function updateSyncBadge() {
  const badge = $('#sync-badge');
  if (!badge) return;
  const labels = {
    demo: '🧪 Mode démo local',
    ok: '✓ À jour',
    attente: '… Synchro en attente',
    horsligne: '☁ Hors ligne',
    conflit: '⚠ Conflit à régler',
    erreur: '⚠ Synchro à réessayer'
  };
  badge.textContent = labels[syncState] || '';
  badge.hidden = !unlocked;
}
async function fetchRemoteRow() {
  const rows = await apiFetch('/rest/v1/identiss_state?user_id=eq.' +
    encodeURIComponent(userId()) + '&select=user_id,data,version,schema_version,updated_at');
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}
async function loadRemote() {
  loadCache();
  if (demoMode) { syncState = 'demo'; return; }
  if (!navigator.onLine) { syncState = 'horsligne'; return; }
  try {
    const row = await fetchRemoteRow();
    if (!row) {
      // Premier appareil : on crée la ligne avec l'état local (souvent vide).
      const created = await apiFetch('/rest/v1/identiss_state', {
        method: 'POST', prefer: 'return=representation',
        body: { user_id: userId(), data: S, version: 1, schema_version: 1 }
      });
      baseVersion = created && created[0] ? Number(created[0].version) : 1;
      dirty = false; syncState = 'ok';
    } else if (dirty && Number(row.version) !== baseVersion) {
      conflictRemote = row; syncState = 'conflit';
    } else if (!dirty || Number(row.version) > baseVersion) {
      S = normalizeState(row.data || {});
      baseVersion = Number(row.version);
      dirty = false; syncState = 'ok';
    } else {
      syncState = 'attente';
      scheduleSync();
    }
    try {
      const prof = await apiFetch('/rest/v1/identiss_profiles?user_id=eq.' +
        encodeURIComponent(userId()) + '&select=is_system');
      if (Array.isArray(prof) && prof.length &&
          (prof[0].is_system === true || prof[0].is_system === false)) {
        S.settings.isSystem = prof[0].is_system;
        rememberIsSystem(prof[0].is_system);
      } else {
        applyRememberedIsSystem();
      }
    } catch (e2) { applyRememberedIsSystem(); }
    persistCache();
  } catch (e) {
    applyRememberedIsSystem();
    syncState = e.code === 'NETWORK' ? 'horsligne' : 'erreur';
    if (e.code === 'SESSION') throw e;
  }
  applyAppearance(); updateSyncBadge();
}
async function syncNow() {
  if (demoMode) { syncState = 'demo'; updateSyncBadge(); return true; }
  if (!dirty) { syncState = navigator.onLine ? 'ok' : 'horsligne'; updateSyncBadge(); return true; }
  if (!navigator.onLine) { syncState = 'horsligne'; updateSyncBadge(); return false; }
  if (stateSize() > 7.5 * 1024 * 1024) {
    syncState = 'erreur'; updateSyncBadge();
    toast('Données trop lourdes pour la synchro (images) : exporte une sauvegarde et allège les photos.');
    return false;
  }
  const sentJson = JSON.stringify(S);
  try {
    const nextVersion = baseVersion + 1;
    const rows = await apiFetch('/rest/v1/identiss_state?user_id=eq.' +
      encodeURIComponent(userId()) + '&version=eq.' + baseVersion, {
      method: 'PATCH', prefer: 'return=representation',
      body: { data: JSON.parse(sentJson), version: nextVersion, schema_version: 1 }
    });
    if (Array.isArray(rows) && rows.length) {
      baseVersion = Number(rows[0].version);
      // Si l'utilisatrice a modifié pendant l'envoi, ces changements
      // restent à synchroniser : ne pas les marquer « à jour ».
      dirty = JSON.stringify(S) !== sentJson;
      conflictRemote = null; syncState = dirty ? 'attente' : 'ok';
      persistCache(); updateSyncBadge();
      if (dirty) scheduleSync(); else scheduleSnapshotPublish();
      return true;
    }
    // Aucune ligne mise à jour : un autre appareil a écrit entre-temps.
    const row = await fetchRemoteRow();
    if (!row) {
      const created = await apiFetch('/rest/v1/identiss_state', {
        method: 'POST', prefer: 'return=representation',
        body: { user_id: userId(), data: S, version: 1, schema_version: 1 }
      });
      baseVersion = created && created[0] ? Number(created[0].version) : 1;
      dirty = false; syncState = 'ok'; persistCache(); updateSyncBadge();
      scheduleSnapshotPublish();
      return true;
    }
    conflictRemote = row; syncState = 'conflit'; updateSyncBadge();
    if (unlocked) showConflict();
    return false;
  } catch (e) {
    syncState = e.code === 'NETWORK' ? 'horsligne' : 'erreur';
    updateSyncBadge();
    return false;
  }
}
function showConflict() {
  if (!conflictRemote) return;
  openModal('Deux versions de tes données',
    '<p>Un autre appareil a enregistré des changements pendant que tu modifiais ici. ' +
    'Rien n’est perdu : choisis la version à garder. Pense à exporter une sauvegarde avant si tu hésites.</p>' +
    '<p class="muted">Version de l’autre appareil : ' + esc(fmtDate(conflictRemote.updated_at)) +
    ' · version ' + esc(conflictRemote.version) + '</p>' +
    '<div class="actions">' +
    '<button class="btn btn-primary" id="conflict-mine">Garder cet appareil</button>' +
    '<button class="btn btn-green" id="conflict-theirs">Prendre l’autre version</button></div>' +
    '<button class="btn btn-ghost btn-big" id="conflict-later">Décider plus tard</button>',
    (root) => {
      $('#conflict-later', root).onclick = closeModal;
      $('#conflict-theirs', root).onclick = () => {
        S = normalizeState(conflictRemote.data || {});
        baseVersion = Number(conflictRemote.version);
        dirty = false; conflictRemote = null; syncState = 'ok';
        persistCache(); applyAppearance(); closeModal(); render();
        toast('Version de l’autre appareil récupérée.');
      };
      $('#conflict-mine', root).onclick = async () => {
        baseVersion = Number(conflictRemote.version);
        conflictRemote = null; dirty = true; closeModal();
        await syncNow(); render();
        toast('Version de cet appareil gardée et synchronisée.');
      };
    });
}

/* ---------- PIN local + biométrie WebAuthn ---------- */
function b64url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlToBuf(s) {
  const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
async function pinHash(pin, saltB64) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: b64urlToBuf(saltB64), iterations: 150000, hash: 'SHA-256' }, key, 256);
  return b64url(bits);
}
async function setPin(pin) {
  const salt = new Uint8Array(16); crypto.getRandomValues(salt);
  const saltB64 = b64url(salt);
  saveDevice({ pinSalt: saltB64, pinHash: await pinHash(pin, saltB64), pinFails: 0, pinPauseUntil: 0 });
}
async function checkPin(pin) {
  const d = device();
  if (!d.pinHash || !d.pinSalt) return false;
  return (await pinHash(pin, d.pinSalt)) === d.pinHash;
}
function hasPin() { const d = device(); return !!(d.pinHash && d.pinSalt); }
function webauthnSupported() {
  return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
}
async function platformAvailable() {
  if (!webauthnSupported()) return false;
  try {
    if (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch (e) { /* diagnostic honnête plus bas */ }
  return true;
}
function bioError(e) {
  const name = e && e.name;
  if (name === 'NotAllowedError') return 'La vérification a été refusée ou annulée. Réessaie en regardant l’écran, ou utilise ton code PIN.';
  if (name === 'InvalidStateError') return 'Cette empreinte ou ce visage est déjà enregistré pour Identiss sur cet appareil.';
  if (name === 'SecurityError') return 'Le navigateur refuse la biométrie sur cette page. Vérifie que l’adresse commence par https, ou utilise ton code PIN.';
  if (name === 'NotSupportedError') return 'Ce navigateur ne permet pas la biométrie pour Identiss ici. Le code PIN reste disponible.';
  return 'La biométrie n’a pas pu aboutir (' + (name || 'erreur') +
    (e && e.message ? ' : ' + e.message : '') + '). Tu peux réessayer ou utiliser ton code PIN.';
}
/* CBOR minimal pour relire la clé publique WebAuthn (motif Kintsugi). */
function cborDecode(buf, offset) {
  const bytes = new Uint8Array(buf);
  let pos = offset || 0;
  function read() {
    const first = bytes[pos++];
    const major = first >> 5;
    let len = first & 31;
    if (len === 24) len = bytes[pos++];
    else if (len === 25) { len = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; }
    else if (len === 26) { len = bytes[pos] * 16777216 + (bytes[pos + 1] << 16) + (bytes[pos + 2] << 8) + bytes[pos + 3]; pos += 4; }
    if (major === 0) return len;
    if (major === 1) return -1 - len;
    if (major === 2) { const v = bytes.slice(pos, pos + len); pos += len; return v; }
    if (major === 3) { const v = new TextDecoder().decode(bytes.slice(pos, pos + len)); pos += len; return v; }
    if (major === 4) { const arr = []; for (let i = 0; i < len; i++) arr.push(read()); return arr; }
    if (major === 5) { const map = {}; for (let i = 0; i < len; i++) { const k = read(); map[k] = read(); } return map; }
    if (major === 7) { if (len === 20) return false; if (len === 21) return true; return null; }
    throw new Error('CBOR non pris en charge');
  }
  return read();
}
function parseAuthData(buf) {
  const bytes = new Uint8Array(buf);
  const flags = bytes[32];
  const out = { flags, attested: null };
  if (flags & 0x40) {
    const credLen = (bytes[53] << 8) | bytes[54];
    out.attested = { credId: bytes.slice(55, 55 + credLen), coseStart: 55 + credLen };
  }
  return out;
}
async function registerBiometric() {
  if (!webauthnSupported()) throw new Error('WebAuthn n’est pas disponible dans ce navigateur ou hors https. Le code PIN reste ton déverrouillage.');
  const challenge = new Uint8Array(32); crypto.getRandomValues(challenge);
  const userHandle = new Uint8Array(16); crypto.getRandomValues(userHandle);
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'Identiss', id: location.hostname },
      user: { id: userHandle, name: userEmail() || 'identiss', displayName: 'Identiss' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000, attestation: 'none'
    }
  });
  const authDataBuf = cred.response.getAuthenticatorData
    ? cred.response.getAuthenticatorData()
    : cborDecode(cred.response.attestationObject).authData;
  const authData = parseAuthData(authDataBuf);
  if (!authData.attested) throw new Error('L’enregistrement biométrique n’a pas renvoyé de clé.');
  const cose = cborDecode(authDataBuf, authData.attested.coseStart);
  let jwk;
  if (cose[1] === 2) jwk = { kty: 'EC', crv: 'P-256', x: b64url(cose[-2]), y: b64url(cose[-3]), ext: true };
  else if (cose[1] === 3) jwk = { kty: 'RSA', n: b64url(cose[-1]), e: b64url(cose[-2]), ext: true };
  else throw new Error('Type de clé biométrique non pris en charge.');
  saveDevice({ webauthn: { credId: b64url(cred.rawId), publicKeyJwk: jwk } });
}
function derToRaw(der) {
  const bytes = new Uint8Array(der);
  if (bytes[0] !== 0x30) return der;
  let off = 2;
  if (bytes[1] & 0x80) off += (bytes[1] & 0x7f);
  function readInt() {
    if (bytes[off++] !== 0x02) throw new Error('Signature invalide');
    const len = bytes[off++];
    let v = bytes.slice(off, off + len); off += len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(32); out.set(v, 32 - v.length);
    return out;
  }
  const r = readInt(), s = readInt();
  const raw = new Uint8Array(64); raw.set(r, 0); raw.set(s, 32);
  return raw;
}
async function verifyBiometric() {
  const stored = device().webauthn;
  if (!stored) throw new Error('Aucune biométrie n’est enregistrée sur cet appareil.');
  if (!webauthnSupported()) throw new Error('WebAuthn n’est pas disponible dans ce navigateur ou hors https. Utilise ton code PIN.');
  const challenge = new Uint8Array(32); crypto.getRandomValues(challenge);
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge, rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: b64urlToBuf(stored.credId) }],
      userVerification: 'required', timeout: 60000
    }
  });
  const resp = assertion.response;
  const authData = parseAuthData(resp.authenticatorData);
  if (!(authData.flags & 0x04)) throw new Error('La vérification par le visage ou l’empreinte n’a pas été confirmée.');
  const clientHash = await crypto.subtle.digest('SHA-256', resp.clientDataJSON);
  const signed = new Uint8Array(resp.authenticatorData.byteLength + clientHash.byteLength);
  signed.set(new Uint8Array(resp.authenticatorData), 0);
  signed.set(new Uint8Array(clientHash), resp.authenticatorData.byteLength);
  const jwk = stored.publicKeyJwk;
  let ok = false;
  if (jwk.kty === 'EC') {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(resp.signature), signed);
  } else {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, resp.signature, signed);
  }
  if (!ok) throw new Error('La signature biométrique n’a pas pu être vérifiée.');
}

/* ---------- Petits outils d'interface ---------- */
function toast(msg) {
  $$('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.body.appendChild(el);
  $('#sr-status').textContent = msg;
  setTimeout(() => el.remove(), 4200);
}
function openModal(title, bodyHtml, bind) {
  const root = $('#modal-root');
  root.innerHTML = '<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" aria-label="' +
    esc(title) + '"><div class="modal-head"><h2>' + esc(title) + '</h2>' +
    '<button class="btn btn-ghost btn-small" data-close aria-label="Fermer">✕ Fermer</button></div>' +
    '<div class="modal-body">' + bodyHtml + '</div></div></div>';
  const back = $('.modal-back', root);
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  $('[data-close]', root).onclick = closeModal;
  document.addEventListener('keydown', modalKeys);
  if (bind) bind($('.modal-body', root));
  const first = $('.modal-body input,.modal-body textarea,.modal-body select,.modal-body button', root);
  if (first) setTimeout(() => first.focus(), 30);
}
function modalKeys(e) { if (e.key === 'Escape') closeModal(); }
function closeModal() {
  $('#modal-root').innerHTML = '';
  document.removeEventListener('keydown', modalKeys);
}
function confirmModal(title, text, actionLabel, onYes) {
  openModal(title, '<p>' + esc(text) + '</p><div class="actions">' +
    '<button class="btn btn-danger" id="cf-yes">' + esc(actionLabel) + '</button>' +
    '<button class="btn btn-ghost" id="cf-no">Annuler</button></div>', (root) => {
      $('#cf-no', root).onclick = closeModal;
      $('#cf-yes', root).onclick = () => { closeModal(); onYes(); };
    });
}
function memberById(id) { return S.members.find((m) => m.id === id) || null; }
function memberName(id, fallback) {
  const m = memberById(id);
  return m ? m.name : (fallback || 'Alter inconnu');
}
function avatarHtml(member, size) {
  const s = size || 62;
  if (!member) return '<span class="avatar avatar-fallback" style="width:' + s + 'px;height:' + s + 'px;background:#94a3b8">?</span>';
  if (member.photo) return '<img class="avatar" style="width:' + s + 'px;height:' + s + 'px" src="' + esc(member.photo) + '" alt="">';
  const bg = member.color || '#db2777';
  const label = (member.name || '?').slice(0, 1).toUpperCase();
  return '<span class="avatar avatar-fallback" style="width:' + s + 'px;height:' + s + 'px;background:' + esc(bg) + '">' + esc(label) + '</span>';
}
function currentFront() {
  return S.fronts.find((f) => !f.end) || null;
}
const PRESENCE_TYPES = [
  { value: 'front', label: 'Front', icon: '🌸' },
  { value: 'cofront', label: 'Co-front', icon: '🤝' },
  { value: 'coconscient', label: 'Co-conscience', icon: '👀' }
];
function presenceLabel(p) {
  const type = PRESENCE_TYPES.find((t) => t.value === p);
  return type ? type.label : 'Front';
}
function groupedPresenceEntries(entries) {
  return PRESENCE_TYPES.map((type) => ({
    type,
    entries: (entries || []).filter((e) =>
      (e.presence || 'front') === type.value)
  })).filter((group) => group.entries.length);
}
function frontGroupsHtml(entries, resolveMember, avatarSize) {
  return groupedPresenceEntries(entries).map((group) =>
    '<div class="front-group front-group-' + group.type.value + '">' +
    '<h3>' + group.type.icon + ' ' + esc(group.type.label) +
    ' <span class="front-group-count">(' + group.entries.length + ')</span></h3>' +
    '<div class="front-group-members">' + group.entries.map((e) => {
      const m = resolveMember(e.memberId);
      return '<div class="front-member">' + avatarHtml(m, avatarSize || 64) +
        '<div><strong>' + esc(m ? m.name : 'Alter inconnu') + '</strong>' +
        (m && m.pronouns ? '<br><span class="chip">' + esc(m.pronouns) + '</span>' : '') +
        '</div></div>';
    }).join('') + '</div></div>').join('');
}
function emptyHtml(icon, title, text, btnHtml) {
  return '<div class="empty"><div class="big" aria-hidden="true">' + icon + '</div><h2>' +
    esc(title) + '</h2><p class="muted">' + esc(text) + '</p>' + (btnHtml || '') + '</div>';
}
function searchBar(placeholder) {
  return '<div class="searchbar"><label class="sr-only" for="search">Rechercher</label>' +
    '<input id="search" type="search" placeholder="' + esc(placeholder || 'Rechercher…') +
    '" value="' + esc(searchText) + '"></div>';
}
function bindSearch(renderFn) {
  const input = $('#search');
  if (!input) return;
  input.addEventListener('input', () => {
    searchText = input.value;
    const pos = input.selectionStart;
    renderFn();
    const again = $('#search');
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  });
}
function matchesSearch(text) {
  return !searchText || norm(text).includes(norm(searchText));
}
function memberSearchHtml(id) {
  return '<div class="searchbar"><label class="sr-only" for="' + id + '">Rechercher un alter</label>' +
    '<input id="' + id + '" type="search" placeholder="🔎 Rechercher un alter…" ' +
    'autocomplete="off" autocapitalize="none"></div>';
}
function bindMemberSelectSearch(root, searchSel, selectSel) {
  const search = $(searchSel, root), select = $(selectSel, root);
  if (!search || !select) return;
  const all = Array.from(select.options).map((o) => ({ value: o.value, label: o.textContent }));
  search.oninput = () => {
    const q = norm(search.value.trim());
    const keep = select.value;
    const shown = all.filter((o) => !q || o.value === keep || o.value === '' ||
      norm(o.label).includes(q));
    select.innerHTML = shown.map((o) =>
      '<option value="' + esc(o.value) + '"' + (o.value === keep ? ' selected' : '') + '>' +
      esc(o.label) + '</option>').join('');
    select.value = keep;
  };
}
function bindRowSearch(root, searchSel, rowAttr) {
  const search = $(searchSel, root);
  if (!search) return;
  const rows = $$('[' + rowAttr + ']', root);
  search.oninput = () => {
    const q = norm(search.value.trim());
    rows.forEach((r) => { r.hidden = !!q && !r.getAttribute(rowAttr).includes(q); });
  };
}

/* Formulaire générique. Champs : {key,label,type,value,options,required,hint,accept}
   types : text, textarea, select, checkbox, date, datetime, color, image, members, lines, infos */
function fieldHtml(f) {
  const id = 'f-' + f.key;
  const req = f.required ? ' required' : '';
  let control = '';
  if (f.type === 'textarea') {
    control = '<textarea id="' + id + '" data-key="' + f.key + '"' + req + ' placeholder="' + esc(f.hint || '') + '">' + esc(f.value || '') + '</textarea>';
  } else if (f.type === 'select') {
    control = (f.member ? memberSearchHtml('search-' + f.key) : '') +
      '<select id="' + id + '" data-key="' + f.key + '">' + (f.options || []).map((o) =>
      '<option value="' + esc(o.value) + '"' + (String(o.value) === String(f.value == null ? '' : f.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') + '</select>';
  } else if (f.type === 'checkbox') {
    return '<label class="check"><input type="checkbox" id="' + id + '" data-key="' + f.key + '"' +
      (f.value ? ' checked' : '') + '> <span>' + esc(f.label) + '</span></label>';
  } else if (f.type === 'image') {
    // Deux chemins réellement différenciés, même aperçu et même
    // enregistrement. « Mes photos » : activation native par <label for>
    // (le geste que les navigateurs mobiles reconnaissent le mieux) et
    // accept limité aux types d'images de la photothèque, pour router
    // vers Photos (iPhone/iPad) ou Galerie (Samsung/Android) plutôt que
    // vers l'explorateur de fichiers général. « Mes fichiers » :
    // accept="image/*" générique. Aucun attribut capture : on veut la
    // galerie existante, pas l'appareil photo. Les inputs ne sont pas en
    // display:none mais masqués visuellement de façon accessible.
    // Honnêteté : le système garde le dernier mot sur son sélecteur,
    // d'où l'aide affichée sous les boutons.
    return '<div class="field"><span>' + esc(f.label) + (f.required ? ' *' : '') + '</span>' +
      '<div class="file-actions">' +
      '<label class="btn btn-primary file-btn" for="' + id + '-photos" tabindex="0" role="button" data-file-btn="photos:' + f.key + '">📷 Choisir dans mes photos</label>' +
      '<label class="btn btn-ghost file-btn" for="' + id + '-fichiers" tabindex="0" role="button" data-file-btn="fichiers:' + f.key + '">📁 Choisir dans mes fichiers</label>' +
      '</div>' +
      '<span class="small muted">Si ton appareil ouvre quand même Mes fichiers, touche « Images » ou « Galerie » dans son menu.</span>' +
      '<input type="file" class="file-input-hidden" id="' + id + '-photos" data-file-key="' + f.key +
      '" data-file-source="photos" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,.heic,.heif" aria-label="' + esc(f.label) + ' — choisir dans mes photos">' +
      '<input type="file" class="file-input-hidden" id="' + id + '-fichiers" data-file-key="' + f.key +
      '" data-file-source="fichiers" accept="image/*" aria-label="' + esc(f.label) + ' — choisir dans mes fichiers">' +
      '<img class="banner" data-preview="' + f.key + '" style="height:auto;max-height:260px;margin-top:.5rem" alt="Aperçu de l’image choisie" hidden>' +
      (f.value ? '<img class="banner" style="height:110px;margin-top:.5rem" src="' + esc(f.value) + '" alt="Image actuelle">' +
        '<label class="check"><input type="checkbox" data-remove="' + f.key + '"> <span>Retirer cette image</span></label>' : '') +
      '<span class="small muted">Image compressée automatiquement avant enregistrement.</span>' +
      (f.help ? '<span class="small muted">' + esc(f.help) + '</span>' : '') + '</div>';
  } else if (f.type === 'members') {
    const selected = f.value || [];
    control = memberSearchHtml('search-' + f.key) +
      S.members.filter((m) => !m.archived || selected.includes(m.id))
      .sort((a, b) => (selected.includes(b.id) - selected.includes(a.id)) ||
        a.name.localeCompare(b.name, 'fr')).map((m) =>
      '<label class="check" data-member-row-' + f.key + '="' +
      esc(norm(m.name + ' ' + (m.pronouns || ''))) + '"><input type="checkbox" data-members="' + f.key + '" value="' + esc(m.id) + '"' +
      (selected.includes(m.id) ? ' checked' : '') + '> <span>' + esc(m.name) +
      (m.pronouns ? ' (' + esc(m.pronouns) + ')' : '') + '</span></label>').join('') ||
      '<p class="muted">Aucun alter pour l’instant.</p>';
  } else if (f.type === 'infos') {
    const lines = (f.value || []).map((i) => (i.label || '') + ' : ' + (i.value || '')).join('\n');
    control = '<textarea id="' + id + '" data-key="' + f.key + '" placeholder="Une info par ligne, par exemple : Goûts : thé, musique douce">' + esc(lines) + '</textarea>';
  } else if (f.type === 'lines') {
    control = '<textarea id="' + id + '" data-key="' + f.key + '" placeholder="' + esc(f.hint || 'Une ligne par élément') + '">' +
      esc(Array.isArray(f.value) ? f.value.join('\n') : (f.value || '')) + '</textarea>';
  } else {
    const type = f.type === 'datetime' ? 'datetime-local' : (f.type || 'text');
    const value = f.type === 'datetime' ? toLocalInput(f.value) : (f.value == null ? '' : f.value);
    control = '<input type="' + type + '" id="' + id + '" data-key="' + f.key + '" value="' + esc(value) + '"' + req +
      ' placeholder="' + esc(f.hint || '') + '">';
  }
  return '<label class="field" for="' + id + '"><span>' + esc(f.label) + (f.required ? ' *' : '') + '</span>' + control +
    (f.help ? '<span class="small muted">' + esc(f.help) + '</span>' : '') + '</label>';
}
async function compressImage(file, maxDim, quality) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const max = maxDim || 900;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL('image/jpeg', quality || 0.78);
    if (data.length > 420000) data = canvas.toDataURL('image/jpeg', 0.58);
    if (data.length > 650000 && !maxDim) throw new Error('Cette image reste trop lourde après compression. Essaie une image plus petite.');
    return data;
  } finally { URL.revokeObjectURL(url); }
}
/* Copie réduite d'une image déjà stockée (data URL), pour l'instantané
   amis : les dessins y partent en petit format, l'original gardé dans
   la galerie ne change pas. Retourne '' si la réduction échoue. */
async function shrinkDataUrl(dataUrl, maxDim, quality) {
  try {
    if (!/^data:image\//i.test(String(dataUrl || ''))) return '';
    const blob = dataUrlToBlob(dataUrl);
    const small = await compressImage(blob, maxDim || 480, quality || 0.62);
    return small.length < String(dataUrl).length ? small : '';
  } catch (e) { return ''; }
}
function openForm(title, fields, onSave, saveLabel) {
  const chosenFiles = {};
  openModal(title,
    '<form id="generic-form" novalidate>' + fields.map(fieldHtml).join('') +
    '<p class="error" id="form-error" hidden></p>' +
    '<button class="btn btn-primary btn-big" type="submit">' + esc(saveLabel || 'Enregistrer') + '</button></form>',
    (root) => {
      fields.forEach((f) => {
        if (f.type === 'select' && f.member) {
          bindMemberSelectSearch(root, '#search-' + f.key, '#f-' + f.key);
        }
        if (f.type === 'members') {
          bindRowSearch(root, '#search-' + f.key, 'data-member-row-' + f.key);
        }
        if (f.type === 'image') {
          const preview = root.querySelector('[data-preview="' + f.key + '"]');
          const inputs = $$('[data-file-key="' + f.key + '"]', root);
          inputs.forEach((input) => {
            const btn = root.querySelector(
              '[data-file-btn="' + input.dataset.fileSource + ':' + f.key + '"]');
            if (btn) {
              // Le <label for> active nativement l'input : on marque
              // seulement l'ouverture (suspension du verrouillage),
              // sans input.click() qui ouvrirait le sélecteur deux fois.
              btn.addEventListener('click', () => { markFilePickerOpened(); });
              btn.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  markFilePickerOpened();
                  input.click();
                }
              });
            }
            input.addEventListener('change', () => {
              const file = input.files && input.files[0];
              if (!file) return; // annulation : on garde l'aperçu précédent
              chosenFiles[f.key] = file;
              // L'autre chemin repart à zéro : un seul fichier choisi.
              inputs.forEach((other) => { if (other !== input) other.value = ''; });
              const remove = root.querySelector('[data-remove="' + f.key + '"]');
              if (remove) remove.checked = false;
              if (preview) {
                if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
                preview.dataset.objectUrl = URL.createObjectURL(file);
                preview.src = preview.dataset.objectUrl;
                preview.hidden = false;
              }
            });
          });
        }
      });
      $('#generic-form', root).addEventListener('submit', async (e) => {
        e.preventDefault();
        const values = {};
        const err = $('#form-error', root);
        try {
          for (const f of fields) {
            const el = root.querySelector('[data-key="' + f.key + '"]');
            if (f.type === 'checkbox') values[f.key] = !!(el && el.checked);
            else if (f.type === 'members') {
              values[f.key] = $$('[data-members="' + f.key + '"]:checked', root).map((c) => c.value);
            } else if (f.type === 'image') {
              const remove = root.querySelector('[data-remove="' + f.key + '"]');
              const chosen = chosenFiles[f.key] ||
                $$('[data-file-key="' + f.key + '"]', root)
                  .map((i) => i.files && i.files[0]).find(Boolean);
              if (remove && remove.checked) values[f.key] = '';
              else if (chosen) values[f.key] = await compressImage(chosen);
              else values[f.key] = f.value || '';
            } else if (f.type === 'infos') {
              values[f.key] = String(el.value || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
                const idx = line.indexOf(':');
                return idx > 0
                  ? { label: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() }
                  : { label: 'Info', value: line };
              });
            } else if (f.type === 'lines') {
              values[f.key] = String(el.value || '').split('\n').map((x) => x.trim()).filter(Boolean);
            } else if (f.type === 'datetime') {
              values[f.key] = el.value ? new Date(el.value).toISOString() : null;
            } else {
              values[f.key] = el ? el.value.trim() : '';
            }
            if (f.required && !String(values[f.key] || '').trim()) {
              throw new Error('« ' + f.label + ' » est obligatoire.');
            }
          }
          closeModal();
          await onSave(values);
        } catch (ex) {
          err.textContent = ex.message || 'Impossible d’enregistrer.';
          err.hidden = false;
        }
      });
    });
}
function crudDelete(collection, id, label, after) {
  confirmModal('Supprimer ?', 'Supprimer définitivement ' + label + ' ? Cette action ne peut pas être annulée.',
    'Oui, supprimer', () => {
      S[collection] = S[collection].filter((x) => x.id !== id);
      touch(); toast('Supprimé.'); (after || render)();
    });
}
function upsert(collection, item) {
  const idx = S[collection].findIndex((x) => x.id === item.id);
  item.updatedAt = nowISO();
  if (idx >= 0) S[collection][idx] = Object.assign({}, S[collection][idx], item);
  else { item.createdAt = item.createdAt || nowISO(); S[collection].unshift(item); }
  touch();
}
function memberOptions(includeEmpty) {
  const opts = S.members.filter((m) => !m.archived)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .map((m) => ({ value: m.id, label: m.name }));
  return includeEmpty ? [{ value: '', label: '— Personne / inconnu —' }].concat(opts) : opts;
}
function activityItems(limit) {
  const items = [];
  S.fronts.forEach((f) => items.push({
    at: f.start, icon: '🌸',
    text: 'Front : ' + (f.entries || []).map((e) => memberName(e.memberId) + ' (' + presenceLabel(e.presence) + ')').join(', ')
  }));
  S.thoughts.forEach((t) => items.push({ at: t.createdAt, icon: '💭', text: 'Pensée de ' + memberName(t.memberId, 'le système') + ' : ' + t.text }));
  S.journal.forEach((j) => items.push({ at: j.createdAt, icon: '📖', text: 'Journal de ' + memberName(j.memberId, 'le système') + ' : ' + (j.title || j.text || '') }));
  S.notes.forEach((n) => items.push({ at: n.createdAt, icon: '🗒️', text: 'Note : ' + (n.title || n.text || '') }));
  S.chat.forEach((c) => items.push({ at: c.createdAt, icon: '💬', text: memberName(c.memberId, c.authorName || 'Chat') + ' : ' + c.text }));
  S.polls.forEach((p) => items.push({ at: p.createdAt, icon: '🗳️', text: 'Sondage : ' + p.question }));
  S.places.forEach((p) => items.push({ at: p.createdAt, icon: '🗺️', text: 'Lieu de l’inner : ' + p.name }));
  S.importantNotes.forEach((n) => items.push({ at: n.createdAt, icon: '📌', text: 'Info importante : ' + n.title }));
  (S.gallery || []).forEach((g) => items.push({ at: g.createdAt, icon: '🖼️',
    text: 'Dessin de ' + memberName(g.authorId, g.authorName || 'un alter') + (g.title ? ' : ' + g.title : '') }));
  return items.filter((i) => i.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, limit || 30);
}

/* ---------- Écrans connexion / PIN / verrouillage ---------- */
function heroHtml(subtitle) {
  const noel = effectiveTheme() === 'noel';
  return '<div class="hero">' +
    '<img class="hero-logo" src="logo.png" alt="Logo Identiss : une femme et un homme partagent le même inner, avec un manoir et une rivière">' +
    (noel ? '<p class="noel-scene" aria-hidden="true">🎄 ⛄ 🦌 🎁</p><p class="joyeux">Joyeux Noël !</p>' : '') +
    '<h1>Identiss</h1>' +
    (subtitle ? '<p class="muted">' + esc(subtitle) + '</p>' : '') +
    (demoMode ? '<p><span class="demo-badge">🧪 Mode démo local — aucun compte, rien ne part sur internet</span></p>' : '') +
    '</div>';
}
function renderAuth(mode) {
  unlocked = false;
  $('#topbar').hidden = true; $('#tabbar').hidden = true;
  const signup = mode === 'signup';
  $('#screen').innerHTML = heroHtml(signup
    ? 'Crée ton compte pour retrouver ton système sur tes téléphones.'
    : 'Bon retour. Connecte-toi pour retrouver ton système.') +
    '<form id="auth-form" class="card" novalidate>' +
    '<label class="field"><span>Adresse e-mail</span><input type="email" id="auth-email" autocomplete="email" required></label>' +
    '<label class="field"><span>Mot de passe' + (signup ? ' (8 caractères minimum)' : '') + '</span>' +
    '<span class="pw-wrap"><input type="password" id="auth-pw" autocomplete="' + (signup ? 'new-password' : 'current-password') + '" required>' +
    '<button type="button" class="btn btn-ghost btn-small" id="auth-show">Afficher</button></span></label>' +
    (signup ? '<label class="field"><span>Confirme ton mot de passe</span><input type="password" id="auth-pw2" autocomplete="new-password" required></label>' : '') +
    '<p class="error" id="auth-error" role="alert" hidden></p><p class="info" id="auth-info" role="status" hidden></p>' +
    '<button class="btn btn-primary btn-big" type="submit">' + (signup ? 'Créer mon compte' : 'Se connecter') + '</button></form>' +
    '<div class="actions"><button class="btn btn-ghost" id="auth-toggle">' +
    (signup ? 'J’ai déjà un compte' : 'Je n’ai pas encore de compte : en créer un') + '</button>' +
    (!signup ? '<button class="btn btn-ghost" id="auth-forgot">Mot de passe oublié ?</button>' : '') + '</div>' +
    installHintHtml();
  $('#auth-show').onclick = () => {
    const pw = $('#auth-pw');
    pw.type = pw.type === 'password' ? 'text' : 'password';
    $('#auth-show').textContent = pw.type === 'password' ? 'Afficher' : 'Masquer';
  };
  $('#auth-toggle').onclick = () => renderAuth(signup ? 'login' : 'signup');
  const forgot = $('#auth-forgot');
  if (forgot) forgot.onclick = async () => {
    const email = $('#auth-email').value.trim();
    const err = $('#auth-error'), info = $('#auth-info');
    err.hidden = true; info.hidden = true;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      err.textContent = 'Indique d’abord ton adresse e-mail ci-dessus.'; err.hidden = false; return;
    }
    try {
      await authFetch(authPathWithRedirect('/auth/v1/recover'), { body: { email } });
      info.textContent = 'Si un compte existe avec cette adresse, un e-mail de réinitialisation vient de partir. Vérifie aussi les courriers indésirables.';
      info.hidden = false;
    } catch (e) { err.textContent = e.message; err.hidden = false; }
  };
  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#auth-email').value.trim();
    const pw = $('#auth-pw').value;
    const err = $('#auth-error'), info = $('#auth-info');
    err.hidden = true; info.hidden = true;
    try {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Cette adresse e-mail semble incomplète.');
      if (pw.length < 8) throw new Error('Choisis un mot de passe d’au moins 8 caractères.');
      if (signup) {
        if (pw !== $('#auth-pw2').value) throw new Error('Les deux mots de passe ne sont pas identiques.');
        const data = await authFetch(authPathWithRedirect('/auth/v1/signup'), { body: { email, password: pw } });
        const sess = sessionFrom(data);
        if (!sess) {
          info.textContent = 'Compte créé. Vérifie ta boîte e-mail pour le confirmer, puis connecte-toi.';
          info.hidden = false;
          return;
        }
        setSession(sess);
      } else {
        const data = await authFetch('/auth/v1/token?grant_type=password', { body: { email, password: pw } });
        setSession(sessionFrom(data));
      }
      await afterLogin();
    } catch (ex) {
      err.textContent = ex.message || 'Connexion impossible pour l’instant.';
      err.hidden = false;
    }
  });
}
function renderDemoEntry() {
  unlocked = false;
  $('#topbar').hidden = true; $('#tabbar').hidden = true;
  loadCache();
  applyAppearance();
  $('#screen').innerHTML = heroHtml('L’espace de ton système pluriel : alters, front, inner, journal et bloc-notes partagé.') +
    '<div class="card"><h2>Version démo locale</h2>' +
    '<p>Le compte synchronisé n’est pas encore branché : le projet Supabase « identiss » reste à créer. ' +
    'En attendant, tu peux essayer toute l’interface ici. Les données de démo restent dans ce navigateur.</p>' +
    '<button class="btn btn-primary btn-big" id="demo-enter">Entrer en mode démo</button>' +
    '<p class="small muted">Quand le compte sera branché, cette page deviendra la connexion e-mail + mot de passe, comme Kintsugi.</p></div>' +
    installHintHtml();
  $('#demo-enter').onclick = () => {
    if (hasPin()) renderLock();
    else renderPinSetup(true);
  };
}
function pinPadHtml(idPrefix) {
  let html = '<div class="pin-dots" id="' + idPrefix + '-dots" aria-live="polite">○ ○ ○ ○ ○ ○ ○ ○</div>' +
    '<div class="pin-pad" role="group" aria-label="Clavier du code PIN">';
  ['1','2','3','4','5','6','7','8','9','effacer','0','ok'].forEach((k) => {
    const label = k === 'effacer' ? '⌫' : k === 'ok' ? 'OK' : k;
    const aria = k === 'effacer' ? 'Effacer' : k === 'ok' ? 'Valider le code PIN' : 'Chiffre ' + k;
    html += '<button type="button" data-pin="' + k + '" aria-label="' + aria + '">' + label + '</button>';
  });
  return html + '</div>';
}
function bindPinPad(root, onComplete) {
  let pin = '';
  const dots = $('[id$="-dots"]', root);
  function draw() {
    dots.textContent = Array.from({ length: 8 }, (_, i) => i < pin.length ? '●' : '○').join(' ');
  }
  $$('[data-pin]', root).forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.pin;
      if (k === 'effacer') pin = pin.slice(0, -1);
      else if (k === 'ok') { if (pin.length === 8) onComplete(pin); }
      else if (pin.length < 8) pin += k;
      draw();
      if (pin.length === 8 && k !== 'effacer') {
        const complete = pin;
        setTimeout(() => onComplete(complete), 120);
      }
    };
  });
  draw();
  return () => { pin = ''; draw(); };
}
function renderPinSetup(firstTime) {
  unlocked = false;
  $('#topbar').hidden = true; $('#tabbar').hidden = true;
  let firstPin = null;
  $('#screen').innerHTML = heroHtml(firstTime
    ? 'Choisis ton code PIN secret de 8 chiffres pour cet appareil.'
    : 'Choisis un nouveau code PIN secret de 8 chiffres.') +
    '<div class="card center"><h2 id="pin-step">Ton code PIN (8 chiffres)</h2>' +
    '<p class="muted">Il reste sur cet appareil, jamais envoyé au serveur. Choisis un code que tu retiendras.</p>' +
    pinPadHtml('setup') + '<p class="error" id="pin-error" hidden></p></div>';
  const reset = bindPinPad($('#screen'), async (pin) => {
    const err = $('#pin-error');
    if (!firstPin) {
      firstPin = pin;
      $('#pin-step').textContent = 'Retape le même code pour confirmer';
      err.hidden = true; reset();
      return;
    }
    if (pin !== firstPin) {
      firstPin = null;
      $('#pin-step').textContent = 'Ton code PIN (8 chiffres)';
      err.textContent = 'Les deux codes ne sont pas identiques. Recommence tranquillement.';
      err.hidden = false; reset();
      return;
    }
    await setPin(pin);
    toast('Code PIN enregistré sur cet appareil.');
    await enterApp();
    maybeOfferBiometric();
  });
}
async function renderLock() {
  unlocked = false;
  $('#topbar').hidden = true; $('#tabbar').hidden = true;
  const d = device();
  const pauseLeft = Math.max(0, Number(d.pinPauseUntil || 0) - Date.now());
  $('#screen').innerHTML = heroHtml('Bon retour. Déverrouille Identiss pour continuer.') +
    '<div class="card center"><h2>Code PIN de 8 chiffres</h2>' +
    (d.webauthn ? '<button class="btn btn-green btn-big" id="lock-bio">Déverrouiller avec Face ID / empreinte</button>' : '') +
    '<p class="info" id="lock-bio-msg" hidden></p>' +
    pinPadHtml('lock') +
    '<p class="error" id="lock-error" role="alert" ' + (pauseLeft ? '' : 'hidden') + '>' +
    (pauseLeft ? 'Trop d’essais : réessaie dans ' + Math.ceil(pauseLeft / 1000) + ' secondes.' : '') + '</p>' +
    (!demoMode ? '<button class="btn btn-ghost btn-big" id="lock-password">Utiliser mon mot de passe complet</button>' : '') +
    '</div>';
  const bio = $('#lock-bio');
  if (bio) bio.onclick = async () => {
    const msg = $('#lock-bio-msg');
    try {
      await verifyBiometric();
      saveDevice({ pinFails: 0, pinPauseUntil: 0 });
      await enterApp();
    } catch (e) {
      msg.textContent = bioError(e);
      msg.hidden = false;
    }
  };
  const pwBtn = $('#lock-password');
  if (pwBtn) pwBtn.onclick = () => {
    // Mot de passe complet : on se déconnecte de la session locale, le compte
    // et les données synchronisées restent intacts côté serveur.
    setSession(null);
    renderAuth('login');
  };
  const reset = bindPinPad($('#screen'), async (pin) => {
    const err = $('#lock-error');
    const dev = device();
    const left = Math.max(0, Number(dev.pinPauseUntil || 0) - Date.now());
    if (left) {
      err.textContent = 'Trop d’essais : réessaie dans ' + Math.ceil(left / 1000) + ' secondes.';
      err.hidden = false; reset(); return;
    }
    if (await checkPin(pin)) {
      saveDevice({ pinFails: 0, pinPauseUntil: 0 });
      await enterApp();
      return;
    }
    const fails = Number(dev.pinFails || 0) + 1;
    const pause = fails >= 5 ? Math.min(300000, 30000 * Math.pow(2, fails - 5)) : 0;
    saveDevice({ pinFails: fails, pinPauseUntil: pause ? Date.now() + pause : 0 });
    err.textContent = pause
      ? 'Code incorrect. Pause de ' + Math.ceil(pause / 1000) + ' secondes avant de réessayer.'
      : 'Code incorrect. Réessaie tranquillement.';
    err.hidden = false; reset();
  });
}
async function maybeOfferBiometric() {
  if (device().webauthn) return;
  if (!(await platformAvailable())) return;
  openModal('Face ID / empreinte',
    '<p>Tu peux aussi déverrouiller Identiss avec ton visage ou ton empreinte sur cet appareil. ' +
    'Le code PIN restera toujours disponible en secours.</p>' +
    '<p class="info" id="bio-msg" hidden></p><div class="actions">' +
    '<button class="btn btn-green" id="bio-yes">Activer Face ID / empreinte</button>' +
    '<button class="btn btn-ghost" id="bio-no">Plus tard</button></div>', (root) => {
      $('#bio-no', root).onclick = closeModal;
      $('#bio-yes', root).onclick = async () => {
        try {
          await registerBiometric();
          closeModal();
          toast('Face ID / empreinte activé sur cet appareil.');
        } catch (e) {
          const msg = $('#bio-msg', root);
          msg.textContent = bioError(e);
          msg.hidden = false;
        }
      };
    });
}
async function afterLogin() {
  await loadRemote();
  applyAppearance();
  if (!hasPin()) renderPinSetup(true);
  else renderLock();
}
async function enterApp() {
  unlocked = true;
  saveDevice({ lastUnlockAt: Date.now() });
  if (!demoMode && session) {
    try { await loadRemote(); } catch (e) { renderAuth('login'); return; }
  } else {
    loadCache();
  }
  applyAppearance();
  restoreRoute();
  $('#topbar').hidden = false;
  $('#tabbar').hidden = false;
  const bell = $('#topbar-notifications');
  if (bell) bell.onclick = () => { notifBox.loaded = false; go('notifications'); };
  updateSyncBadge();
  render();
  refreshNotifCount(true);
  if (conflictRemote) showConflict();
  else if (dirty) scheduleSync();
  scheduleSnapshotPublish();
}
function lockNow() {
  unlocked = false;
  closeModal();
  renderLock();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    saveDevice({ hiddenAt: Date.now() });
    saveRoute();
    if (dirty && !demoMode) syncNow().catch(() => {});
  } else if (unlocked) {
    // Retour du sélecteur de fichiers (photos/fichiers de la tablette) :
    // ne pas verrouiller, sinon la fenêtre en cours se ferme et le
    // fichier choisi est perdu. Grâce de 2 minutes après le retour.
    if (filePickerSuspendsLock()) { markFilePickerReturned(); return; }
    const delay = Number(S.settings.lockDelay || 0);
    const hiddenAt = Number(device().hiddenAt || 0);
    if (delay === 0 || (hiddenAt && Date.now() - hiddenAt > delay * 60000)) lockNow();
  }
});
window.addEventListener('online', () => { if (dirty) scheduleSync(); else { syncState = demoMode ? 'demo' : 'ok'; updateSyncBadge(); } });
window.addEventListener('offline', () => { syncState = demoMode ? 'demo' : 'horsligne'; updateSyncBadge(); });

/* ---------- Installation PWA ---------- */
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function installHintHtml() {
  if (isStandalone()) return '';
  if (isIOS()) {
    return '<div class="card"><h2>Installer sur ton iPhone</h2><p>Dans <strong>Safari</strong>, touche ' +
      '<strong>Partager</strong>, puis <strong>« Sur l’écran d’accueil »</strong>. Identiss vivra alors ' +
      'sur ton écran d’accueil avec son logo, comme une vraie application.</p></div>';
  }
  return '<div class="card"><h2>Installer Identiss</h2><p>Sur Android, ouvre le menu de Chrome puis ' +
    '<strong>« Installer l’application »</strong> ou <strong>« Ajouter à l’écran d’accueil »</strong>.</p></div>';
}
function setupInstall() {
  const bar = $('#install-bar');
  if (isStandalone() || localStorage.getItem(LS.installDismissed)) { bar.hidden = true; return; }
  function show(html) {
    bar.innerHTML = html + '<div class="actions"><button class="btn btn-ghost btn-small" id="install-close">Plus tard</button></div>';
    bar.hidden = false;
    $('#install-close').onclick = () => {
      localStorage.setItem(LS.installDismissed, '1');
      bar.hidden = true;
    };
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    show('<p><strong>Installe Identiss</strong> sur ton écran d’accueil pour l’ouvrir comme une vraie application.</p>' +
      '<button class="btn btn-primary" id="install-btn">Installer Identiss</button>');
    $('#install-btn').onclick = async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (err) { /* rien */ }
      deferredInstall = null;
      bar.hidden = true;
    };
  });
  // iPhone : pas de bandeau en plus de la carte d'aide déjà affichée sur
  // l'écran de connexion (évite de pousser le logo et le PIN hors écran).
}
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => { if (reg.update) reg.update().catch(() => {}); })
      .catch(() => { /* hors ligne non disponible */ });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    });
  });
}

/* ---------- Centre de notifications : le petit carré 🔔 ---------- */
function notifIcon(type) {
  return {
    ami_accepte: '🤝', ami_bienvenue: '🤝', acces_retire: '🤝', ami_parti: '🤝',
    front_change: '🌸', inscription: '🎉'
  }[type] || '🔔';
}
function relativeTime(iso) {
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return '';
  const diff = Date.now() - t;
  if (diff < 60000) return 'à l’instant';
  if (diff < 3600000) return 'il y a ' + Math.max(1, Math.floor(diff / 60000)) + ' min';
  if (diff < 86400000) return 'il y a ' + Math.floor(diff / 3600000) + ' h';
  if (diff < 7 * 86400000) return 'il y a ' + Math.floor(diff / 86400000) + ' j';
  return fmtDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });
}
function updateNotifBadgeDom() {
  $$('[data-notif-badge]').forEach((b) => {
    b.hidden = !notifBox.unread;
    b.textContent = notifBox.unread > 99 ? '99+' : String(notifBox.unread || '');
  });
  const top = $('#topbar-notifications');
  if (top) {
    top.setAttribute('aria-label', notifBox.unread
      ? 'Ouvrir mes notifications, ' + notifBox.unread + ' non lue(s)'
      : 'Ouvrir mes notifications');
  }
}
async function refreshNotifCount(force) {
  if (demoMode || !userId() || !navigator.onLine) { updateNotifBadgeDom(); return; }
  if (!force && Date.now() - notifBox.lastCountAt < 20000) { updateNotifBadgeDom(); return; }
  notifBox.lastCountAt = Date.now();
  try {
    const rows = await apiFetch('/rest/v1/identiss_notifications?user_id=eq.' +
      encodeURIComponent(userId()) + '&read_at=is.null&select=id&limit=100');
    notifBox.unread = Array.isArray(rows) ? rows.length : 0;
  } catch (e) { /* badge inchangé, la boîte réessaiera à l'ouverture */ }
  updateNotifBadgeDom();
}
async function loadNotifications() {
  if (demoMode) { notifBox.loaded = true; notifBox.items = []; return; }
  const rows = await apiFetch('/rest/v1/identiss_notifications?user_id=eq.' +
    encodeURIComponent(userId()) +
    '&select=id,type,title,body,data,read_at,created_at&order=created_at.desc&limit=100');
  notifBox.items = Array.isArray(rows) ? rows : [];
  notifBox.unread = notifBox.items.filter((n) => !n.read_at).length;
  notifBox.loaded = true;
  notifBox.lastCountAt = Date.now();
  updateNotifBadgeDom();
}
async function markNotificationRead(item) {
  if (!item || item.read_at) return;
  item.read_at = nowISO();
  notifBox.unread = Math.max(0, notifBox.unread - 1);
  updateNotifBadgeDom();
  try {
    await apiFetch('/rest/v1/identiss_notifications?id=eq.' + encodeURIComponent(item.id),
      { method: 'PATCH', prefer: 'return=minimal', body: { read_at: item.read_at } });
  } catch (e) { /* elle repassera non lue au prochain chargement */ }
}
function openNotification(item) {
  markNotificationRead(item);
  const data = item.data || {};
  if (data.route === 'amis' && data.owner_id && item.type !== 'acces_retire') {
    amis.loaded = false;
    go('amis', 'shared', data.owner_id);
  } else if (data.route === 'amis') {
    amis.loaded = false;
    go('amis');
  } else {
    render();
  }
}
function viewNotifications() {
  let html = '<button class="btn btn-ghost btn-small" id="notif-back">← Accueil</button>' +
    pageTitle('🔔 Notifications',
      'Tes demandes d’amis, les changements de front des systèmes que tu regardes' +
      ' et les nouvelles importantes, au même endroit.');
  if (demoMode) {
    html += '<section class="card"><h2>🧪 Mode démo local</h2>' +
      '<p>Les notifications entre téléphones ont besoin du compte synchronisé. ' +
      'Dans la vraie Identiss, tes demandes d’amis et les changements de front de tes amis arriveront ici.</p></section>';
    $('#screen').innerHTML = html;
    $('#notif-back').onclick = () => go('accueil');
    return;
  }
  if (!notifBox.loaded) {
    html += '<section class="card"><p class="muted">Chargement de tes notifications…</p></section>';
    $('#screen').innerHTML = html;
    $('#notif-back').onclick = () => go('accueil');
    if (!notifBox.loading) {
      notifBox.loading = true;
      loadNotifications()
        .catch((e) => { notifBox.error = e.message; notifBox.loaded = true; })
        .finally(() => {
          notifBox.loading = false;
          if (route.tab === 'notifications') render();
        });
    }
    return;
  }
  if (notifBox.error) html += '<p class="error" role="alert">' + esc(notifBox.error) + '</p>';
  if (!notifBox.items.length) {
    html += emptyHtml('🔔', 'Aucune notification pour l’instant',
      'Quand un ami utilisera ton code ami, ou quand le front d’un système que tu regardes changera, tu le verras ici.');
  } else {
    if (notifBox.unread) {
      html += '<div class="actions"><button class="btn btn-primary" id="notif-read-all">' +
        'Tout marquer comme lu (' + notifBox.unread + ')</button></div>';
    }
    html += '<div class="list">' + notifBox.items.map((n) =>
      '<article class="card notif-item ' + (n.read_at ? 'read' : 'unread') +
      '" data-notif-open="' + esc(n.id) + '" role="button" tabindex="0" aria-label="' +
      esc(n.title + (n.read_at ? '' : ', non lue')) + '">' +
      '<div class="row" style="align-items:flex-start">' +
      '<span aria-hidden="true" style="font-size:1.5rem">' + notifIcon(n.type) + '</span>' +
      '<div class="grow"><strong>' + esc(n.title) + '</strong>' +
      (n.body ? '<p style="margin:.3rem 0">' + esc(n.body) + '</p>' : '') +
      '<span class="small muted">' + esc(relativeTime(n.created_at)) + ' · ' +
      esc(fmtDate(n.created_at)) + (n.read_at ? '' : ' · non lue') + '</span></div>' +
      (n.read_at ? '' : '<span class="notif-dot" aria-hidden="true"></span>') +
      '<button type="button" class="btn btn-ghost btn-small" data-notif-delete="' +
      esc(n.id) + '" aria-label="Supprimer cette notification">Supprimer</button>' +
      '</div></article>').join('') + '</div>';
  }
  $('#screen').innerHTML = html;
  $('#notif-back').onclick = () => go('accueil');
  const readAll = $('#notif-read-all');
  if (readAll) readAll.onclick = async () => {
    const at = nowISO();
    notifBox.items.forEach((n) => { if (!n.read_at) n.read_at = at; });
    notifBox.unread = 0;
    updateNotifBadgeDom();
    render();
    try {
      await apiFetch('/rest/v1/identiss_notifications?user_id=eq.' +
        encodeURIComponent(userId()) + '&read_at=is.null',
        { method: 'PATCH', prefer: 'return=minimal', body: { read_at: at } });
      toast('Toutes tes notifications sont marquées comme lues.');
    } catch (e) { toast('Marquage en attente : réessaie quand le réseau revient.'); }
  };
  $$('[data-notif-open]').forEach((el) => {
    const open = () => {
      const item = notifBox.items.find((n) => n.id === el.dataset.notifOpen);
      if (item) openNotification(item);
    };
    el.onclick = open;
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  });
  $$('[data-notif-delete]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const item = notifBox.items.find((n) => n.id === b.dataset.notifDelete);
      notifBox.items = notifBox.items.filter((n) => n.id !== b.dataset.notifDelete);
      if (item && !item.read_at) notifBox.unread = Math.max(0, notifBox.unread - 1);
      updateNotifBadgeDom();
      render();
      try {
        await apiFetch('/rest/v1/identiss_notifications?id=eq.' +
          encodeURIComponent(b.dataset.notifDelete),
          { method: 'DELETE', prefer: 'return=minimal' });
      } catch (err) { toast('Suppression en attente : réessaie quand le réseau revient.'); }
    };
  });
}

/* ---------- Navigation et rendu ---------- */
const TABS = [
  ['accueil', '🏠', 'Accueil'], ['alters', '🌸', 'Alters'], ['inner', '🗺️', 'Inner'],
  ['journal', '📖', 'Journal'], ['chat', '💬', 'Chat'], ['amis', '🤝', 'Amis'],
  ['galerie', '🖼️', 'Galerie'], ['plus', '☰', 'Plus']
];
function go(tab, view, id, extra) {
  route = { tab, view: view || 'home', id: id || null, extra: extra || null };
  saveRoute();
  if (view !== 'search-keep') searchText = '';
  render();
  window.scrollTo({ top: 0 });
}
function render() {
  if (!unlocked) return;
  applyAppearance();
  const tabbar = $('#tabbar');
  tabbar.innerHTML = TABS.map(([key, icon, label]) =>
    '<button type="button" class="tab" data-tab="' + key + '"' +
    (route.tab === key ? ' aria-current="page"' : '') +
    '><span class="tab-icon" aria-hidden="true">' + icon + '</span><span>' + label + '</span></button>').join('');
  $$('.tab', tabbar).forEach((b) => { b.onclick = () => go(b.dataset.tab); });
  updateSyncBadge();
  const views = {
    accueil: viewHome, alters: viewAlters, inner: viewInner,
    journal: viewJournal, chat: viewChat, amis: viewAmis,
    galerie: viewGallery, plus: viewPlus, notifications: viewNotifications
  };
  (views[route.tab] || viewHome)();
}
function pageTitle(title, sub) {
  return '<h1>' + esc(title) + '</h1>' + (sub ? '<p class="muted">' + esc(sub) + '</p>' : '');
}

/* ---------- Accueil ---------- */
function viewHome() {
  const front = currentFront();
  const noel = effectiveTheme() === 'noel';
  const thought = S.thoughts.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  const frontIds = front ? (front.entries || []).map((e) => e.memberId) : [];
  const toTransmit = S.importantNotes.filter((n) => !n.archived &&
    frontIds.some((id) => n.knowledge && n.knowledge[id] === 'a-transmettre'));
  let html = '<div class="row wrap"><img class="avatar" style="width:76px;height:76px" src="logo.png" alt="">' +
    '<div class="grow"><h1 style="margin:0">' + (noel ? 'Joyeux Noël ! 🎄' : 'Bonjour') + '</h1>' +
    '<p class="muted" style="margin:.2rem 0">' + esc(S.systemName || 'Identiss — ton système, à ton rythme.') + '</p></div>' +
    '<button type="button" class="notif-square" id="home-notifications" aria-label="Ouvrir mes notifications">🔔' +
    '<span class="notif-badge" data-notif-badge hidden></span></button></div>';
  if (demoMode) html += '<p><span class="demo-badge">🧪 Mode démo local</span></p>';

  if (S.settings.isSystem === null) {
    html += '<section class="card"><h2>🌸 Es-tu un système ?</h2>' +
      '<p>Si tu es un système, tu notes tes alters, ton front, ton inner world et ta galerie, et tu peux inviter des proches à les regarder. ' +
      'Si tu n’es pas un système, tu peux regarder les systèmes des personnes qui t’invitent. ' +
      'Tu pourras changer d’avis dans Plus &gt; Paramètres, sans rien perdre.</p>' +
      '<div class="actions"><button class="btn btn-primary" id="home-is-system">Je suis un système</button>' +
      '<button class="btn btn-green" id="home-not-system">Je ne suis pas un système</button></div></section>';
  } else if (S.settings.isSystem === false) {
    html += '<section class="card"><h2>🤝 Amis</h2>' +
      '<p>Tu regardes les systèmes de tes proches : leur front, leurs alters, leur inner world et leur galerie, en lecture seule.</p>' +
      '<button class="btn btn-primary btn-big" id="home-amis">Voir les systèmes de mes amis</button></section>';
  } else {
    html += '<section class="card"><h2>🤝 Amis</h2>' +
      '<p>Donne ton code ami attitré à un proche : il pourra regarder ton front, tes alters, ton inner world et les dessins de ta galerie que tu montres, sans rien modifier.</p>' +
      '<button class="btn btn-primary btn-big" id="home-amis">Ouvrir Amis</button></section>';
  }
  if (pendingFriendCode) {
    html += '<section class="card"><h2>💌 Code ami reçu</h2>' +
      '<p>Un système t’invite à regarder son front, ses alters, son inner world et sa galerie.</p>' +
      '<button class="btn btn-green btn-big" id="home-ami-accept">Voir ce code dans Amis</button></section>';
  }

  html += '<section class="front-bubble" aria-label="Qui front maintenant">';
  if (!S.members.filter((m) => !m.archived).length) {
    html += '<h2>Bienvenue dans Identiss 🌸</h2><p>Commence par créer ton premier alter. ' +
      'Ensuite, tu pourras noter qui front en un toucher.</p>' +
      '<button class="btn btn-primary btn-big" id="home-first-alter">Créer mon premier alter</button>';
  } else if (front) {
    html += '<p class="muted" style="margin:0">En ce moment</p>' +
      frontGroupsHtml(front.entries, memberById, 72) +
      '<p class="muted">Depuis ' + esc(fmtDate(front.start)) + ' · ' +
      esc(durationText(Date.now() - new Date(front.start))) + '</p>' +
      (front.comment ? '<p>« ' + esc(front.comment) + ' »</p>' : '') +
      '<div class="actions"><button class="btn btn-primary" id="home-change-front">Changer le front</button>' +
      '<button class="btn btn-ghost" id="home-end-front">Terminer le front</button></div>';
  } else {
    html += '<h2>Qui front ?</h2><p class="muted">Personne n’est noté au front pour l’instant.</p>' +
      '<button class="btn btn-primary btn-big" id="home-change-front">Noter qui front</button>';
  }
  html += '</section>';

  const todaysDates = todaysImportantMembers();
  if (todaysDates.length) {
    html += '<section class="card"><h2>🎂 Aujourd’hui, c’est la date de ' +
      esc(todaysDates.map((m) => m.name).join(' et ')) + '</h2>' +
      todaysDates.map((m) =>
        '<div class="row" style="margin:.45rem 0">' + avatarHtml(m, 52) +
        '<div class="grow"><strong>' + esc(m.name) + '</strong><br>' +
        '<span class="muted">🎂 ' + esc(importantDateLabel(m.importantDate)) + '</span></div>' +
        '<button class="btn btn-ghost btn-small" data-open-date-member="' + esc(m.id) + '">Ouvrir sa fiche</button></div>').join('') +
      '</section>';
  }

  if (toTransmit.length) {
    html += '<section class="card"><h2>📌 À transmettre</h2><p>' + toTransmit.length +
      ' info(s) importante(s) à transmettre à l’alter au front.</p>' +
      '<button class="btn btn-green btn-big" id="home-transmit">Voir les infos à transmettre</button></section>';
  }

  html += '<section class="card"><h2>💭 Pensée du jour</h2>';
  if (thought) {
    html += '<p style="font-size:1.15rem">« ' + esc(thought.text) + ' »</p>' +
      '<p class="muted">— ' + esc(memberName(thought.memberId, 'Le système')) + ', ' + esc(fmtDay(thought.createdAt)) + '</p>';
  } else {
    html += '<p class="muted">Aucune pensée pour l’instant. Laisse un mot doux à qui frontra ensuite.</p>';
  }
  html += '<div class="actions"><button class="btn btn-primary" id="thought-new">Écrire une pensée</button>' +
    (S.thoughts.length ? '<button class="btn btn-ghost" id="thought-history">Historique</button>' : '') + '</div></section>';

  html += '<div class="actions"><button class="btn btn-green" id="home-bloc">📌 Bloc-notes du système</button>' +
    '<button class="btn btn-ghost" id="home-gallery">🖼️ Galerie du système</button>' +
    '<button class="btn btn-ghost" id="home-playlist">🎧 Playlist du système</button>' +
    '<button class="btn btn-ghost" id="home-inner">🗺️ Voir l’inner</button></div>';

  const activity = activityItems(8);
  html += '<section class="card"><h2>Activité récente</h2>';
  html += activity.length
    ? '<div class="list">' + activity.map((a) =>
        '<div class="row"><span aria-hidden="true">' + a.icon + '</span><div class="grow">' + esc(a.text) +
        '<br><span class="small muted">' + esc(fmtDate(a.at)) + '</span></div></div>').join('') + '</div>'
    : '<p class="muted">Rien pour l’instant. Tes fronts, notes et pensées apparaîtront ici.</p>';
  html += '</section>';

  $('#screen').innerHTML = html;
  const homeBell = $('#home-notifications');
  if (homeBell) homeBell.onclick = () => { notifBox.loaded = false; go('notifications'); };
  updateNotifBadgeDom();
  refreshNotifCount();
  const first = $('#home-first-alter');
  if (first) first.onclick = () => editMember(null);
  const change = $('#home-change-front');
  if (change) change.onclick = openFrontPicker;
  const end = $('#home-end-front');
  if (end) end.onclick = () => {
    const f = currentFront();
    if (f) { f.end = nowISO(); touch(); render(); toast('Front terminé.'); }
  };
  const transmit = $('#home-transmit');
  if (transmit) transmit.onclick = () => { blocTab = 'infos'; go('plus', 'blocnotes', null, 'transmit'); };
  $('#thought-new').onclick = () => {
    openForm('Pensée du jour', [
      { key: 'text', label: 'Ta pensée', type: 'textarea', required: true, hint: 'Un mot pour le système…' },
      { key: 'memberId', label: 'Qui écrit ?', type: 'select', member: true, options: memberOptions(true),
        value: front && front.entries[0] ? front.entries[0].memberId : '' }
    ], (v) => {
      S.thoughts.unshift({ id: uid(), text: v.text, memberId: v.memberId || null, createdAt: nowISO() });
      touch(); render(); toast('Pensée du jour enregistrée.');
    });
  };
  const hist = $('#thought-history');
  if (hist) hist.onclick = () => {
    openModal('Historique des pensées',
      '<div class="list">' + S.thoughts.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .map((t) => '<div class="card soft"><p>« ' + esc(t.text) + ' »</p><p class="muted">— ' +
          esc(memberName(t.memberId, 'Le système')) + ', ' + esc(fmtDate(t.createdAt)) + '</p></div>').join('') + '</div>');
  };
  const isSysBtn = $('#home-is-system');
  if (isSysBtn) isSysBtn.onclick = () => setIsSystem(true);
  const notSysBtn = $('#home-not-system');
  if (notSysBtn) notSysBtn.onclick = () => setIsSystem(false);
  const amisBtn = $('#home-amis');
  if (amisBtn) amisBtn.onclick = () => go('amis');
  const amiAccept = $('#home-ami-accept');
  if (amiAccept) amiAccept.onclick = () => go('amis');
  $$('[data-open-date-member]').forEach((b) => {
    b.onclick = () => go('alters', 'member', b.dataset.openDateMember);
  });
  $('#home-bloc').onclick = () => go('plus', 'blocnotes');
  $('#home-gallery').onclick = () => go('galerie');
  $('#home-playlist').onclick = () => go('alters', 'playlist');
  $('#home-inner').onclick = () => go('inner');
}
function openFrontPicker() {
  const front = currentFront();
  const selected = {};
  if (front) (front.entries || []).forEach((e) => {
    if (PRESENCE_TYPES.some((t) => t.value === e.presence)) {
      selected[e.memberId] = e.presence;
    }
  });
  const members = S.members.filter((m) => !m.archived)
    .sort((a, b) => (!!selected[b.id] - !!selected[a.id]) ||
      a.name.localeCompare(b.name, 'fr'));
  const summaryHtml = PRESENCE_TYPES.map((type) =>
    '<section class="front-summary-card front-summary-' + type.value + '">' +
    '<h3>' + type.icon + ' ' + esc(type.label) +
    ' <span data-front-summary-count="' + type.value + '">(0)</span></h3>' +
    '<div class="front-summary-list" data-front-summary="' + type.value + '"></div>' +
    '</section>').join('');
  openModal('Qui front ?',
    '<p class="muted">Tu peux choisir <strong>plusieurs alters</strong> en Front, ' +
    'plusieurs en Co-front et plusieurs en Co-conscience. Cherche un alter, ' +
    'puis touche la catégorie voulue. Retouche le même bouton pour le retirer.</p>' +
    '<div class="front-summary" aria-label="Alters choisis par catégorie">' +
    summaryHtml + '</div>' +
    '<div class="searchbar"><label class="sr-only" for="front-search">Rechercher un alter</label>' +
    '<input id="front-search" type="search" placeholder="🔎 Rechercher un alter…" ' +
    'autocomplete="off" autocapitalize="none"></div>' +
    '<p class="small muted" id="front-count" aria-live="polite"></p>' +
    '<div class="presence-grid" id="front-list">' +
    members.map((m) =>
      '<div class="presence-row" data-front-row="' +
      esc(norm(m.name + ' ' + (m.pronouns || ''))) + '">' +
      '<div class="row">' + avatarHtml(m, 52) +
      '<div class="grow"><strong>' + esc(m.name) + '</strong>' +
      (m.pronouns ? '<br><span class="small muted">' + esc(m.pronouns) + '</span>' : '') +
      '</div></div>' +
      '<div class="presence-buttons" role="group" aria-label="Présence de ' + esc(m.name) + '">' +
      PRESENCE_TYPES.map((type) =>
        '<button type="button" class="presence-button presence-button-' + type.value + '"' +
        ' data-front-toggle="' + esc(m.id) + '" data-presence-value="' + type.value + '"' +
        ' aria-pressed="false">' + type.icon + ' ' + esc(type.label) + '</button>').join('') +
      '</div></div>').join('') + '</div>' +
    '<p class="muted" id="front-none" hidden>Aucun alter ne correspond à cette recherche.</p>' +
    '<label class="field"><span>Commentaire (facultatif)</span><input type="text" id="front-comment" value="' +
    esc(front ? front.comment || '' : '') + '" placeholder="Comment ça se passe ?"></label>' +
    '<button class="btn btn-primary btn-big" id="front-save">Enregistrer le front</button>',
    (root) => {
      const search = $('#front-search', root);
      const rows = $$('[data-front-row]', root);
      const update = () => {
        PRESENCE_TYPES.forEach((type) => {
          const chosen = members.filter((m) => selected[m.id] === type.value);
          const count = $('[data-front-summary-count="' + type.value + '"]', root);
          const list = $('[data-front-summary="' + type.value + '"]', root);
          if (count) count.textContent = '(' + chosen.length + ')';
          if (list) {
            list.innerHTML = chosen.length
              ? chosen.map((m) =>
                  '<button type="button" class="front-summary-chip" data-front-remove="' +
                  esc(m.id) + '" aria-label="Retirer ' + esc(m.name) + ' de ' +
                  esc(type.label) + '">' + avatarHtml(m, 34) +
                  '<span>' + esc(m.name) + '</span><span aria-hidden="true">✕</span></button>').join('')
              : '<span class="small muted">Personne pour l’instant</span>';
          }
        });
        $$('[data-front-toggle]', root).forEach((button) => {
          const active = selected[button.dataset.frontToggle] === button.dataset.presenceValue;
          button.classList.toggle('is-selected', active);
          button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        $$('[data-front-remove]', root).forEach((button) => {
          button.onclick = () => {
            delete selected[button.dataset.frontRemove];
            update();
          };
        });
        const present = Object.keys(selected).length;
        const visible = rows.filter((r) => !r.hidden).length;
        $('#front-count', root).textContent =
          visible + ' alter' + (visible > 1 ? 's' : '') + ' affiché' + (visible > 1 ? 's' : '') +
          ' · ' + present + ' présent' + (present > 1 ? 's' : '') + ' choisi' + (present > 1 ? 's' : '');
        $('#front-none', root).hidden = visible > 0;
      };
      search.oninput = () => {
        const q = norm(search.value.trim());
        rows.forEach((r) => { r.hidden = !!q && !r.dataset.frontRow.includes(q); });
        update();
      };
      $$('[data-front-toggle]', root).forEach((button) => {
        button.onclick = () => {
          const memberId = button.dataset.frontToggle;
          const presence = button.dataset.presenceValue;
          if (selected[memberId] === presence) delete selected[memberId];
          else selected[memberId] = presence;
          update();
        };
      });
      update();
      $('#front-save', root).onclick = () => {
        const entries = PRESENCE_TYPES.flatMap((type) =>
          members.filter((m) => selected[m.id] === type.value)
            .map((m) => ({ memberId: m.id, presence: type.value })));
        if (!entries.length) { toast('Choisis au moins un alter présent, ou termine le front depuis l’accueil.'); return; }
        const old = currentFront();
        if (old) old.end = nowISO();
        S.fronts.unshift({
          id: uid(), start: nowISO(), end: null,
          comment: $('#front-comment', root).value.trim(), entries
        });
        touch(); closeModal(); render(); toast('Front enregistré.');
      };
    });
}

/* ---------- Alters, groupes, liens ---------- */
function viewAlters() {
  if (route.view === 'playlist') return viewPlaylist();
  if (route.view === 'member') return viewMember(route.id);
  if (route.view === 'groups') return viewGroups();
  if (route.view === 'links') return viewLinks();
  let members = S.members.slice().sort((a, b) => (a.archived - b.archived) || a.name.localeCompare(b.name, 'fr'));
  if (groupFilter) {
    const g = S.groups.find((x) => x.id === groupFilter);
    if (g) members = members.filter((m) => (g.memberIds || []).includes(m.id));
  }
  members = members.filter((m) => matchesSearch([m.name, m.pronouns, m.role, m.about, m.music].join(' ')));
  let html = pageTitle('Alters', 'Chaque alter a sa place, sa photo et ses infos.') +
    '<div class="segmented" role="group" aria-label="Vues des alters">' +
    '<button aria-pressed="true">Alters</button>' +
    '<button id="alt-groups" aria-pressed="false">Groupes</button>' +
    '<button id="alt-links" aria-pressed="false">Carte des liens</button></div>' +
    searchBar('Rechercher un alter…');
  if (S.groups.length) {
    html += '<label class="field"><span>Filtrer par groupe</span><select id="group-filter">' +
      '<option value="">Tous les alters</option>' +
      S.groups.map((g) => '<option value="' + esc(g.id) + '"' + (groupFilter === g.id ? ' selected' : '') + '>' + esc(g.name) + '</option>').join('') +
      '</select></label>';
  }
  html += '<div class="actions"><button class="btn btn-primary" id="member-new">+ Créer un alter</button>' +
    '<button class="btn btn-ghost" id="alt-playlist">🎧 Playlist du système</button></div>';
  if (!S.members.length) {
    html += emptyHtml('🌸', 'Aucun alter pour l’instant',
      'Crée ton premier alter : un nom suffit, tout le reste est facultatif.',
      '<button class="btn btn-green" id="member-new-empty">Créer mon premier alter</button>');
  } else if (!members.length) {
    html += emptyHtml('🔍', 'Aucun résultat', 'Essaie un autre mot ou enlève le filtre de groupe.');
  } else {
    html += '<div class="list">' + members.map((m) =>
      '<article class="card"><div class="row">' + avatarHtml(m) +
      '<div class="grow"><strong style="font-size:1.15rem">' + esc(m.name) + '</strong>' +
      (m.archived ? ' <span class="chip warn">Archivé</span>' : '') +
      '<br><span class="muted">' + esc([m.pronouns, m.role].filter(Boolean).join(' · ') || 'Alter du système') + '</span></div>' +
      '<button class="btn btn-ghost btn-small" data-open-member="' + esc(m.id) + '">Ouvrir</button></div></article>').join('') + '</div>';
  }
  $('#screen').innerHTML = html;
  bindSearch(render);
  $('#alt-groups').onclick = () => go('alters', 'groups');
  $('#alt-links').onclick = () => go('alters', 'links');
  const gf = $('#group-filter');
  if (gf) gf.onchange = () => { groupFilter = gf.value; render(); };
  $('#member-new').onclick = () => editMember(null);
  $('#alt-playlist').onclick = () => go('alters', 'playlist');
  const emptyBtn = $('#member-new-empty');
  if (emptyBtn) emptyBtn.onclick = () => editMember(null);
  $$('[data-open-member]').forEach((b) => { b.onclick = () => go('alters', 'member', b.dataset.openMember); });
}
function editMember(member) {
  const m = member || {};
  openForm(member ? 'Modifier ' + m.name : 'Créer un alter', [
    { key: 'name', label: 'Nom', required: true, value: m.name || '', hint: 'Le nom de l’alter' },
    { key: 'pronouns', label: 'Pronoms (texte libre)', value: m.pronouns || '', hint: 'elle, il, iel, elle/iel…' },
    { key: 'role', label: 'Rôle', value: m.role || '', hint: 'Protecteur, hôte, petit, gardien…' },
    { key: 'age', label: 'Âge (facultatif)', value: m.age || '', hint: 'Âge ou tranche d’âge, comme tu veux' },
    { key: 'music', label: '🎵 Musique représentative', value: m.music || '',
      hint: 'Titre — Artiste, ou lien collé',
      help: 'Écris le titre et l’artiste, ou colle un lien Spotify / YouTube / Apple Music.' },
    { key: 'importantDate', label: '🎂 Anniversaire / date importante', type: 'date',
      value: validImportantDate(m.importantDate),
      help: 'La date qui compte pour cet alter. Laisse vide si tu ne veux pas en mettre.' },
    { key: 'color', label: 'Couleur', type: 'color', value: m.color || '#db2777' },
    { key: 'photo', label: 'Photo de profil', type: 'image', value: m.photo || '' },
    { key: 'banner', label: 'Bannière', type: 'image', value: m.banner || '' },
    { key: 'about', label: 'À propos', type: 'textarea', value: m.about || '' },
    { key: 'soothes', label: 'Ce qui l’apaise', type: 'textarea', value: m.soothes || '' },
    { key: 'avoid', label: 'À éviter', type: 'textarea', value: m.avoid || '' },
    { key: 'customInfos', label: 'Infos libres (une par ligne, « Libellé : valeur »)', type: 'infos', value: m.customInfos || [] },
    { key: 'privateNotes', label: 'Notes privées', type: 'textarea', value: m.privateNotes || '' }
  ], (v) => {
    v.importantDate = validImportantDate(v.importantDate);
    const item = Object.assign({}, m, v, { id: m.id || uid(), archived: !!m.archived });
    upsert('members', item);
    go('alters', 'member', item.id);
    toast('Alter enregistré.');
  });
}
/* Musique représentative d'un alter : lien http(s) collé -> Écouter ;
   simple titre/artiste -> recherche Spotify. Aucun autre schéma accepté. */
function musicAction(value) {
  const v = String(value || '').trim();
  if (!v) return null;
  if (/^https?:\/\/\S+$/i.test(v)) return { href: v, label: '▶ Écouter' };
  return { href: 'https://open.spotify.com/search/' + encodeURIComponent(v), label: '▶ Chercher sur Spotify' };
}
/* Playlist du système : toutes les musiques représentatives des fiches
   d'alters, réunies automatiquement. Aucune saisie en double : modifier
   la musique sur une fiche met la playlist à jour toute seule. Les
   alters présents (front/co-front/co-conscience) d'abord, dans l'ordre
   du front, puis les autres par ordre alphabétique. Privée : jamais
   dans l'instantané amis ni dans le profil public. */
function playlistEntries() {
  const front = currentFront();
  const presence = {};
  const frontOrder = {};
  if (front) (front.entries || []).forEach((e, i) => {
    presence[e.memberId] = e.presence;
    frontOrder[e.memberId] = i;
  });
  return S.members
    .filter((m) => !m.archived && String(m.music || '').trim())
    .map((m) => ({ member: m, presence: presence[m.id] || '' }))
    .sort((a, b) => {
      const af = a.presence ? 0 : 1, bf = b.presence ? 0 : 1;
      if (af !== bf) return af - bf;
      if (a.presence && b.presence) return frontOrder[a.member.id] - frontOrder[b.member.id];
      return a.member.name.localeCompare(b.member.name, 'fr');
    });
}
function viewPlaylist() {
  const all = playlistEntries();
  const entries = all.filter((e) =>
    matchesSearch([e.member.name, e.member.music].join(' ')));
  let html = '<button class="btn btn-ghost btn-small" id="back-alters-playlist">← Alters</button>' +
    pageTitle('🎧 Playlist du système',
      'Toutes les musiques représentatives de tes alters, réunies au même endroit, ' +
      'avec le nom de l’alter à côté. Chaque bouton ouvre Spotify, YouTube ou Apple Music.') +
    '<p class="muted" aria-live="polite">' + all.length + ' musique' + (all.length > 1 ? 's' : '') +
    ' dans la playlist' +
    (searchText ? ' · ' + entries.length + ' affichée' + (entries.length > 1 ? 's' : '') : '') + '</p>' +
    searchBar('Rechercher un alter ou une musique…');
  if (!all.length) {
    html += emptyHtml('🎧', 'La playlist est encore vide',
      'Elle se remplit toute seule : dès qu’un alter a une musique représentative sur sa fiche, ' +
      'elle apparaît ici, avec son nom à côté. Pour en ajouter une, va dans Alters, ouvre un alter, ' +
      'puis Modifier, et remplis « 🎵 Musique représentative ».',
      '<button class="btn btn-green" id="playlist-empty-alters">Voir mes alters</button>');
  } else if (!entries.length) {
    html += emptyHtml('🔍', 'Aucune musique trouvée', 'Essaie un autre nom d’alter ou un autre titre.');
  } else {
    html += '<div class="list">' + entries.map((e) => {
      const m = e.member;
      const music = musicAction(m.music);
      return '<article class="card"><div class="row wrap">' +
        '<button type="button" class="btn btn-ghost btn-small" data-playlist-member="' + esc(m.id) +
        '" aria-label="Ouvrir la fiche de ' + esc(m.name) + '">' + avatarHtml(m, 52) +
        '<strong style="font-size:1.1rem">' + esc(m.name) + '</strong></button>' +
        '<div class="grow"><p style="margin:.2rem 0;font-size:1.08rem;overflow-wrap:anywhere">🎵 ' +
        esc(String(m.music).trim()) + '</p>' +
        (e.presence ? '<span class="chip on">' + esc(presenceLabel(e.presence)) + '</span>' : '') +
        '</div>' +
        (music ? '<a class="btn btn-primary" href="' + esc(music.href) +
          '" target="_blank" rel="noopener noreferrer">' + esc(music.label) + '</a>' : '') +
        '</div></article>';
    }).join('') + '</div>';
  }
  $('#screen').innerHTML = html;
  bindSearch(render);
  $('#back-alters-playlist').onclick = () => go('alters');
  const emptyBtn = $('#playlist-empty-alters');
  if (emptyBtn) emptyBtn.onclick = () => go('alters');
  $$('[data-playlist-member]').forEach((b) => {
    b.onclick = () => go('alters', 'member', b.dataset.playlistMember);
  });
}
function viewMember(id) {
  const m = memberById(id);
  if (!m) { go('alters'); return; }
  const groups = S.groups.filter((g) => (g.memberIds || []).includes(m.id));
  const links = S.links.filter((l) => l.fromId === m.id || l.toId === m.id);
  const places = S.places.filter((p) => (p.residentIds || []).includes(m.id));
  const history = S.fronts.filter((f) => (f.entries || []).some((e) => e.memberId === m.id))
    .sort((a, b) => new Date(b.start) - new Date(a.start)).slice(0, 12);
  let html = '<button class="btn btn-ghost btn-small" id="back-alters">← Alters</button>';
  if (m.banner) html += '<img class="banner" style="margin-top:.7rem" src="' + esc(m.banner) + '" alt="">';
  html += '<div class="row wrap" style="margin-top:.8rem">' + avatarHtml(m, 92) +
    '<div class="grow"><h1 style="margin:0">' + esc(m.name) + '</h1><p class="muted">' +
    esc([m.pronouns, m.role, m.age ? 'Âge : ' + m.age : ''].filter(Boolean).join(' · ') || 'Alter du système') + '</p>' +
    (m.archived ? '<span class="chip warn">Archivé</span>' : '') + '</div></div>';
  const music = musicAction(m.music);
  if (music) {
    html += '<section class="card"><h2>🎵 Musique représentative</h2>' +
      '<p style="font-size:1.1rem;overflow-wrap:anywhere">' + esc(String(m.music).trim()) + '</p>' +
      '<a class="btn btn-primary" href="' + esc(music.href) + '" target="_blank" rel="noopener noreferrer">' +
      esc(music.label) + '</a></section>';
  }
  if (validImportantDate(m.importantDate)) {
    html += '<section class="card"><h2>🎂 Anniversaire / date importante</h2>' +
      '<p style="font-size:1.15rem">🎂 ' + esc(importantDateLabel(m.importantDate)) + '</p>' +
      (isImportantDateToday(m.importantDate)
        ? '<p><span class="chip on">C’est aujourd’hui ! 🎉</span></p>' : '') + '</section>';
  }
  const sections = [
    ['À propos', m.about], ['Ce qui l’apaise', m.soothes], ['À éviter', m.avoid], ['Notes privées', m.privateNotes]
  ].filter(([, v]) => v);
  if (sections.length || (m.customInfos || []).length) {
    html += '<section class="card">' + sections.map(([t, v]) =>
      '<h3>' + esc(t) + '</h3><p>' + esc(v).replace(/\n/g, '<br>') + '</p>').join('') +
      ((m.customInfos || []).length
        ? '<h3>Infos</h3><dl class="kv">' + m.customInfos.map((i) =>
            '<dt>' + esc(i.label) + '</dt><dd>' + esc(i.value) + '</dd>').join('') + '</dl>' : '') + '</section>';
  }
  if (groups.length) html += '<section class="card"><h2>Groupes</h2>' +
    groups.map((g) => '<span class="chip">' + esc(g.symbol || '🌸') + ' ' + esc(g.name) + '</span>').join('') + '</section>';
  if (places.length) html += '<section class="card"><h2>Vit dans l’inner</h2>' +
    places.map((p) => '<button class="btn btn-ghost btn-small" data-place="' + esc(p.id) + '">' +
      esc(p.symbol || '🏠') + ' ' + esc(p.name) + '</button>').join(' ') + '</section>';
  if (links.length) html += '<section class="card"><h2>Liens</h2><div class="list">' +
    links.map((l) => '<div>' + esc(memberName(l.fromId)) + ' — <strong>' + esc(l.type || 'lié à') +
      '</strong> — ' + esc(memberName(l.toId)) + (l.note ? '<br><span class="muted">' + esc(l.note) + '</span>' : '') + '</div>').join('') + '</div></section>';
  html += '<section class="card"><h2>Historique de front</h2>' +
    (history.length ? '<div class="list">' + history.map((f) => {
      const entry = f.entries.find((e) => e.memberId === m.id);
      return '<div>' + esc(presenceLabel(entry.presence)) + ' · ' + esc(fmtDate(f.start)) +
        (f.end ? ' → ' + esc(fmtDate(f.end)) + ' (' + esc(durationText(new Date(f.end) - new Date(f.start))) + ')' : ' · en cours') + '</div>';
    }).join('') + '</div>' : '<p class="muted">Pas encore de front noté pour cet alter.</p>') + '</section>';
  html += '<div class="actions"><button class="btn btn-primary" id="member-edit">Modifier</button>' +
    '<button class="btn btn-ghost" id="member-archive">' + (m.archived ? 'Restaurer' : 'Archiver') + '</button>' +
    '<button class="btn btn-danger" id="member-delete">Supprimer</button></div>';
  $('#screen').innerHTML = html;
  $('#back-alters').onclick = () => go('alters');
  $$('[data-place]').forEach((b) => { b.onclick = () => go('inner', 'place', b.dataset.place); });
  $('#member-edit').onclick = () => editMember(m);
  $('#member-archive').onclick = () => {
    m.archived = !m.archived; touch(); render();
    toast(m.archived ? 'Alter archivé.' : 'Alter restauré.');
  };
  $('#member-delete').onclick = () => crudDelete('members', m.id, 'l’alter « ' + m.name + ' »', () => go('alters'));
}
function viewGroups() {
  let html = pageTitle('Groupes et sous-systèmes', 'Un alter peut être dans plusieurs groupes.') +
    '<div class="segmented"><button id="grp-alters" aria-pressed="false">Alters</button>' +
    '<button aria-pressed="true">Groupes</button><button id="grp-links" aria-pressed="false">Carte des liens</button></div>' +
    '<button class="btn btn-primary btn-big" id="group-new">+ Créer un groupe</button>';
  html += S.groups.length
    ? '<div class="list">' + S.groups.map((g) =>
        '<article class="card"><div class="row"><span class="avatar avatar-fallback" style="background:' +
        esc(g.color || '#7c3aed') + '">' + esc(g.symbol || '🌸') + '</span><div class="grow"><strong>' +
        esc(g.name) + '</strong><br><span class="muted">' + (g.memberIds || []).length + ' alter(s)' +
        (g.description ? ' · ' + esc(g.description) : '') + '</span><br>' +
        (g.memberIds || []).map((id) => '<span class="chip">' + esc(memberName(id)) + '</span>').join('') +
        '</div></div><div class="actions"><button class="btn btn-ghost btn-small" data-edit-group="' + esc(g.id) + '">Modifier</button>' +
        '<button class="btn btn-danger btn-small" data-del-group="' + esc(g.id) + '">Supprimer</button></div></article>').join('') + '</div>'
    : emptyHtml('🌷', 'Aucun groupe pour l’instant', 'Crée un groupe ou un sous-système quand tu en auras besoin.');
  $('#screen').innerHTML = html;
  $('#grp-alters').onclick = () => go('alters');
  $('#grp-links').onclick = () => go('alters', 'links');
  function editGroup(g) {
    g = g || {};
    openForm(g.id ? 'Modifier le groupe' : 'Créer un groupe', [
      { key: 'name', label: 'Nom du groupe', required: true, value: g.name || '' },
      { key: 'symbol', label: 'Symbole', value: g.symbol || '', hint: '🌷 ⭐ 🏠…' },
      { key: 'color', label: 'Couleur', type: 'color', value: g.color || '#7c3aed' },
      { key: 'description', label: 'Description', type: 'textarea', value: g.description || '' },
      { key: 'memberIds', label: 'Alters du groupe', type: 'members', value: g.memberIds || [] }
    ], (v) => { upsert('groups', Object.assign({}, g, v, { id: g.id || uid() })); render(); toast('Groupe enregistré.'); });
  }
  $('#group-new').onclick = () => editGroup(null);
  $$('[data-edit-group]').forEach((b) => { b.onclick = () => editGroup(S.groups.find((g) => g.id === b.dataset.editGroup)); });
  $$('[data-del-group]').forEach((b) => {
    b.onclick = () => {
      const g = S.groups.find((x) => x.id === b.dataset.delGroup);
      crudDelete('groups', g.id, 'le groupe « ' + g.name + ' »');
    };
  });
}
function viewLinks() {
  const members = S.members.filter((m) => !m.archived);
  let html = pageTitle('Carte des liens', 'Qui protège qui, qui apaise qui… en mots simples.') +
    '<div class="segmented"><button id="lnk-alters" aria-pressed="false">Alters</button>' +
    '<button id="lnk-groups" aria-pressed="false">Groupes</button><button aria-pressed="true">Carte des liens</button></div>' +
    '<button class="btn btn-primary btn-big" id="link-new">+ Ajouter un lien</button>';
  if (members.length) {
    const pos = {};
    members.forEach((m, i) => {
      const angle = (i / Math.max(1, members.length)) * Math.PI * 2 - Math.PI / 2;
      pos[m.id] = members.length === 1
        ? { x: 50, y: 50 }
        : { x: 50 + Math.cos(angle) * 36, y: 50 + Math.sin(angle) * 36 };
    });
    html += '<div class="links-map" role="img" aria-label="Carte des liens entre alters"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      S.links.filter((l) => pos[l.fromId] && pos[l.toId]).map((l) =>
        '<line x1="' + pos[l.fromId].x + '" y1="' + pos[l.fromId].y + '" x2="' + pos[l.toId].x +
        '" y2="' + pos[l.toId].y + '" stroke="#db2777" stroke-width="0.7" stroke-dasharray="2 1.4"/>').join('') + '</svg>' +
      members.map((m) => '<div class="link-node" style="left:' + pos[m.id].x + '%;top:' + pos[m.id].y + '%">' +
        avatarHtml(m, 54) + '<br>' + esc(m.name) + '</div>').join('') + '</div>';
  }
  html += '<h2>Liens en liste</h2>' + (S.links.length
    ? '<div class="list">' + S.links.map((l) =>
        '<article class="card"><strong>' + esc(memberName(l.fromId)) + '</strong> — ' + esc(l.type || 'lié à') +
        ' — <strong>' + esc(memberName(l.toId)) + '</strong>' +
        (l.note ? '<p class="muted">' + esc(l.note) + '</p>' : '') +
        '<div class="actions"><button class="btn btn-ghost btn-small" data-edit-link="' + esc(l.id) + '">Modifier</button>' +
        '<button class="btn btn-danger btn-small" data-del-link="' + esc(l.id) + '">Supprimer</button></div></article>').join('') + '</div>'
    : emptyHtml('💞', 'Aucun lien pour l’instant', 'Ajoute un lien quand tu voudras décrire comment les alters se soutiennent.'));
  $('#screen').innerHTML = html;
  $('#lnk-alters').onclick = () => go('alters');
  $('#lnk-groups').onclick = () => go('alters', 'groups');
  function editLink(l) {
    l = l || {};
    if (members.length < 2) { toast('Crée au moins deux alters pour ajouter un lien.'); return; }
    openForm(l.id ? 'Modifier le lien' : 'Ajouter un lien', [
      { key: 'fromId', label: 'Premier alter', type: 'select', member: true, options: memberOptions(false), value: l.fromId || members[0].id },
      { key: 'type', label: 'Lien (texte libre)', required: true, value: l.type || '', hint: 'protège, est proche de, apaise, surveille…' },
      { key: 'toId', label: 'Deuxième alter', type: 'select', member: true, options: memberOptions(false), value: l.toId || members[1].id },
      { key: 'note', label: 'Note (facultative)', type: 'textarea', value: l.note || '' }
    ], (v) => {
      if (v.fromId === v.toId) { toast('Choisis deux alters différents.'); return; }
      upsert('links', Object.assign({}, l, v, { id: l.id || uid() }));
      render(); toast('Lien enregistré.');
    });
  }
  $('#link-new').onclick = () => editLink(null);
  $$('[data-edit-link]').forEach((b) => { b.onclick = () => editLink(S.links.find((l) => l.id === b.dataset.editLink)); });
  $$('[data-del-link]').forEach((b) => { b.onclick = () => crudDelete('links', b.dataset.delLink, 'ce lien'); });
}

/* ---------- Inner ---------- */
function viewInner() {
  if (route.view === 'place') return viewPlace(route.id);
  let html = pageTitle('Inner', 'La map de ton inner : touche la carte pour poser un lieu, glisse un repère pour le déplacer.') +
    '<div class="segmented"><button id="inner-map-btn" aria-pressed="' + (innerTab === 'map') + '">🗺️ Map</button>' +
    '<button id="inner-list-btn" aria-pressed="' + (innerTab === 'list') + '">Liste</button></div>' +
    '<button class="btn btn-primary btn-big" id="place-new">+ Ajouter un lieu</button>';
  if (innerTab === 'map') {
    html += '<div class="map" id="inner-map" role="application" aria-label="Carte de l’inner. Touche un endroit libre pour créer un lieu.">' +
      S.places.map((p) =>
        '<button type="button" class="place-pin" data-pin="' + esc(p.id) + '" style="left:' +
        Number(p.x == null ? 50 : p.x) + '%;top:' + Number(p.y == null ? 50 : p.y) + '%;border-color:' +
        esc(p.color || '#db2777') + '">' +
        (p.image ? '<img src="' + esc(p.image) + '" alt="">' : '<span aria-hidden="true">' + esc(p.symbol || '🏠') + '</span>') +
        '<small>' + esc(p.name) + '</small></button>').join('') + '</div>' +
      (S.places.length ? '<p class="muted small">Touche un repère pour ouvrir son lieu. Glisse-le pour le déplacer.</p>'
        : '<p class="muted">Aucun lieu pour l’instant : touche la carte pour poser ton premier lieu, par exemple une maison.</p>');
  } else {
    html += searchBar('Rechercher un lieu…');
    const places = S.places.filter((p) => matchesSearch([p.name, p.description].join(' ')));
    html += places.length
      ? '<div class="list">' + places.map((p) =>
          '<article class="card">' + (p.image ? '<img class="banner" src="' + esc(p.image) + '" alt="">' : '') +
          '<h3>' + esc(p.symbol || '🏠') + ' ' + esc(p.name) + '</h3>' +
          (p.description ? '<p>' + esc(p.description) + '</p>' : '') +
          '<p class="muted">Habitants : ' + ((p.residentIds || []).map((id) => memberName(id)).join(', ') || 'personne pour l’instant') + '</p>' +
          '<button class="btn btn-ghost btn-small" data-open-place="' + esc(p.id) + '">Ouvrir le lieu</button></article>').join('') + '</div>'
      : emptyHtml('🗺️', 'Aucun lieu trouvé', 'Ajoute un lieu ou change ta recherche.');
  }
  $('#screen').innerHTML = html;
  $('#inner-map-btn').onclick = () => { innerTab = 'map'; render(); };
  $('#inner-list-btn').onclick = () => { innerTab = 'list'; render(); };
  $('#place-new').onclick = () => editPlace(null, 50, 50);
  bindSearch(render);
  $$('[data-open-place]').forEach((b) => { b.onclick = () => go('inner', 'place', b.dataset.openPlace); });
  const map = $('#inner-map');
  if (map) {
    map.addEventListener('click', (e) => {
      if (e.target.closest('[data-pin]')) return;
      const rect = map.getBoundingClientRect();
      const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
      const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
      editPlace(null, Math.min(96, Math.max(4, x)), Math.min(94, Math.max(6, y)));
    });
    $$('[data-pin]', map).forEach((pin) => {
      let dragging = false, moved = false;
      pin.addEventListener('pointerdown', (e) => {
        dragging = true; moved = false;
        pin.setPointerCapture(e.pointerId);
      });
      pin.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const rect = map.getBoundingClientRect();
        const x = Math.min(96, Math.max(4, ((e.clientX - rect.left) / rect.width) * 100));
        const y = Math.min(94, Math.max(6, ((e.clientY - rect.top) / rect.height) * 100));
        pin.style.left = x + '%'; pin.style.top = y + '%';
        pin.dataset.x = x; pin.dataset.y = y; moved = true;
      });
      pin.addEventListener('pointerup', () => {
        dragging = false;
        const place = S.places.find((p) => p.id === pin.dataset.pin);
        if (moved && place) {
          place.x = Math.round(Number(pin.dataset.x));
          place.y = Math.round(Number(pin.dataset.y));
          touch(); toast('Lieu déplacé : ' + place.name);
        } else {
          go('inner', 'place', pin.dataset.pin);
        }
      });
    });
  }
}
function editPlace(place, x, y) {
  const p = place || {};
  openForm(place ? 'Modifier ' + p.name : 'Nouveau lieu de l’inner', [
    { key: 'name', label: 'Nom du lieu', required: true, value: p.name || '', hint: 'Maison, jardin, forêt…' },
    { key: 'symbol', label: 'Symbole', value: p.symbol || '', hint: '🏠 🌳 🌊…' },
    { key: 'color', label: 'Couleur du repère', type: 'color', value: p.color || '#db2777' },
    { key: 'image', label: 'Image du lieu', type: 'image', value: p.image || '' },
    { key: 'description', label: 'Description', type: 'textarea', value: p.description || '' },
    { key: 'residentIds', label: 'Alters qui y vivent', type: 'members', value: p.residentIds || [] },
    { key: 'x', label: 'Position horizontale sur la map (0 à 100)', type: 'number', value: p.x == null ? x : p.x },
    { key: 'y', label: 'Position verticale sur la map (0 à 100)', type: 'number', value: p.y == null ? y : p.y }
  ], (v) => {
    v.x = Math.min(96, Math.max(4, Number(v.x) || 50));
    v.y = Math.min(94, Math.max(6, Number(v.y) || 50));
    const item = Object.assign({}, p, v, { id: p.id || uid() });
    upsert('places', item);
    go('inner', 'place', item.id);
    toast('Lieu enregistré.');
  });
}
function viewPlace(id) {
  const p = S.places.find((x) => x.id === id);
  if (!p) { go('inner'); return; }
  let html = '<button class="btn btn-ghost btn-small" id="back-inner">← Inner</button>';
  if (p.image) html += '<img class="banner" style="height:210px;margin-top:.7rem" src="' + esc(p.image) + '" alt="">';
  html += '<h1>' + esc(p.symbol || '🏠') + ' ' + esc(p.name) + '</h1>' +
    (p.description ? '<p>' + esc(p.description).replace(/\n/g, '<br>') + '</p>' : '<p class="muted">Pas encore de description.</p>');
  html += '<section class="card"><h2>Alters qui y vivent</h2>' +
    ((p.residentIds || []).length
      ? '<div class="list">' + p.residentIds.map((mid) => {
          const m = memberById(mid);
          return '<div class="row">' + avatarHtml(m, 54) + '<div class="grow"><strong>' + esc(memberName(mid)) +
            '</strong></div><button class="btn btn-ghost btn-small" data-member="' + esc(mid) + '">Profil</button></div>';
        }).join('') + '</div>'
      : '<p class="muted">Personne pour l’instant.</p>') + '</section>';
  html += '<section class="card"><h2>Déplacer sans glisser</h2>' +
    '<label class="field"><span>Gauche ↔ droite</span><input type="range" id="place-x" min="4" max="96" value="' + Number(p.x == null ? 50 : p.x) + '"></label>' +
    '<label class="field"><span>Haut ↕ bas</span><input type="range" id="place-y" min="6" max="94" value="' + Number(p.y == null ? 50 : p.y) + '"></label>' +
    '<div class="actions"><button class="btn btn-ghost btn-small" data-move="-5,0">← Gauche</button>' +
    '<button class="btn btn-ghost btn-small" data-move="5,0">Droite →</button>' +
    '<button class="btn btn-ghost btn-small" data-move="0,-5">↑ Haut</button>' +
    '<button class="btn btn-ghost btn-small" data-move="0,5">Bas ↓</button></div></section>';
  html += '<div class="actions"><button class="btn btn-primary" id="place-edit">Modifier</button>' +
    '<button class="btn btn-danger" id="place-delete">Supprimer</button></div>';
  $('#screen').innerHTML = html;
  $('#back-inner').onclick = () => go('inner');
  $$('[data-member]').forEach((b) => { b.onclick = () => go('alters', 'member', b.dataset.member); });
  $('#place-x').addEventListener('change', (e) => { p.x = Number(e.target.value); touch(); toast('Position enregistrée.'); });
  $('#place-y').addEventListener('change', (e) => { p.y = Number(e.target.value); touch(); toast('Position enregistrée.'); });
  $$('[data-move]').forEach((b) => {
    b.onclick = () => {
      const [dx, dy] = b.dataset.move.split(',').map(Number);
      p.x = Math.min(96, Math.max(4, Number(p.x == null ? 50 : p.x) + dx));
      p.y = Math.min(94, Math.max(6, Number(p.y == null ? 50 : p.y) + dy));
      touch(); render();
    };
  });
  $('#place-edit').onclick = () => editPlace(p);
  $('#place-delete').onclick = () => crudDelete('places', p.id, 'le lieu « ' + p.name + ' »', () => go('inner'));
}

/* ---------- Journal / Notes ---------- */
function viewJournal() {
  const isJournal = journalTab === 'journal';
  const collection = isJournal ? 'journal' : 'notes';
  let items = S[collection].slice().sort((a, b) =>
    (b.pinned - a.pinned) || (new Date(b.createdAt) - new Date(a.createdAt)));
  items = items.filter((i) => matchesSearch([i.title, i.text, memberName(i.memberId, '')].join(' ')));
  let html = pageTitle(isJournal ? 'Journal' : 'Notes',
    isJournal ? 'Des entrées signées par l’alter qui écrit.' : 'Des notes du système, séparées du journal.') +
    '<div class="segmented"><button id="j-tab" aria-pressed="' + isJournal + '">📖 Journal</button>' +
    '<button id="n-tab" aria-pressed="' + !isJournal + '">🗒️ Notes</button></div>' +
    searchBar('Rechercher…') +
    '<button class="btn btn-primary btn-big" id="entry-new">+ ' + (isJournal ? 'Nouvelle entrée' : 'Nouvelle note') + '</button>';
  html += items.length
    ? '<div class="list">' + items.map((i) => {
        const m = memberById(i.memberId);
        return '<article class="card"><div class="row">' + avatarHtml(m, 50) +
          '<div class="grow"><strong>' + esc(i.title || (isJournal ? 'Entrée de journal' : 'Note')) + '</strong>' +
          (i.pinned ? ' <span class="chip warn">📌 Épinglé</span>' : '') +
          '<br><span class="muted">' + esc(memberName(i.memberId, 'Le système')) + ' · ' + esc(fmtDate(i.createdAt)) + '</span></div></div>' +
          '<p>' + esc(i.text || '').replace(/\n/g, '<br>') + '</p>' +
          '<div class="actions"><button class="btn btn-ghost btn-small" data-edit-entry="' + esc(i.id) + '">Modifier</button>' +
          '<button class="btn btn-ghost btn-small" data-pin-entry="' + esc(i.id) + '">' + (i.pinned ? 'Désépingler' : 'Épingler') + '</button>' +
          '<button class="btn btn-danger btn-small" data-del-entry="' + esc(i.id) + '">Supprimer</button></div></article>';
      }).join('') + '</div>'
    : emptyHtml(isJournal ? '📖' : '🗒️', 'Rien pour l’instant',
        isJournal ? 'Écris ta première entrée, signée par l’alter présent.' : 'Crée une note pour le système.');
  $('#screen').innerHTML = html;
  bindSearch(render);
  $('#j-tab').onclick = () => { journalTab = 'journal'; searchText = ''; render(); };
  $('#n-tab').onclick = () => { journalTab = 'notes'; searchText = ''; render(); };
  function editEntry(item) {
    item = item || {};
    const front = currentFront();
    openForm(item.id ? 'Modifier' : (isJournal ? 'Nouvelle entrée' : 'Nouvelle note'), [
      { key: 'title', label: 'Titre', value: item.title || '' },
      { key: 'text', label: 'Texte', type: 'textarea', required: true, value: item.text || '' },
      { key: 'memberId', label: 'Qui écrit ?', type: 'select', member: true, options: memberOptions(true),
        value: item.memberId || (front && front.entries[0] ? front.entries[0].memberId : '') },
      { key: 'pinned', label: 'Épingler en haut', type: 'checkbox', value: !!item.pinned }
    ], (v) => {
      upsert(collection, Object.assign({}, item, v, { id: item.id || uid(), memberId: v.memberId || null }));
      render(); toast('Enregistré.');
    });
  }
  $('#entry-new').onclick = () => editEntry(null);
  $$('[data-edit-entry]').forEach((b) => { b.onclick = () => editEntry(S[collection].find((i) => i.id === b.dataset.editEntry)); });
  $$('[data-pin-entry]').forEach((b) => {
    b.onclick = () => {
      const item = S[collection].find((i) => i.id === b.dataset.pinEntry);
      item.pinned = !item.pinned; touch(); render();
    };
  });
  $$('[data-del-entry]').forEach((b) => { b.onclick = () => crudDelete(collection, b.dataset.delEntry, 'cette entrée'); });
}

/* ---------- Chat du système ---------- */
function viewChat() {
  const front = currentFront();
  const messages = S.chat.slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  let html = pageTitle('Chat du système', 'Des messages entre alters, dans vos bulles pastel.') +
    '<div class="chat-list" id="chat-list">';
  html += messages.length
    ? messages.map((c) => {
        const m = memberById(c.memberId);
        const mine = front && (front.entries || []).some((e) => e.memberId === c.memberId);
        return '<div class="bubble' + (mine ? ' mine' : '') + '"><div class="row">' + avatarHtml(m, 42) +
          '<div class="grow"><strong>' + esc(memberName(c.memberId, c.authorName || 'Système')) + '</strong>' +
          (c.channel ? ' <span class="chip">' + esc(c.channel) + '</span>' : '') +
          '<br><span class="small muted">' + esc(fmtDate(c.createdAt)) + '</span></div>' +
          '<button class="btn btn-ghost btn-small" data-del-chat="' + esc(c.id) + '" aria-label="Supprimer ce message">✕</button></div>' +
          '<p style="margin:.5rem 0 0">' + esc(c.text).replace(/\n/g, '<br>') + '</p></div>';
      }).join('')
    : emptyHtml('💬', 'Aucun message pour l’instant', 'Écris le premier message du système ci-dessous.');
  html += '</div><form id="chat-form" class="card"><label class="field"><span>Qui parle ?</span>' +
    memberSearchHtml('chat-author-search') +
    '<select id="chat-author">' + memberOptions(true).map((o) =>
      '<option value="' + esc(o.value) + '"' +
      (front && front.entries[0] && front.entries[0].memberId === o.value ? ' selected' : '') + '>' +
      esc(o.label) + '</option>').join('') + '</select></label>' +
    '<label class="field"><span>Message</span><textarea id="chat-text" required placeholder="Écris ton message…"></textarea></label>' +
    '<button class="btn btn-primary btn-big" type="submit">Envoyer</button></form>';
  $('#screen').innerHTML = html;
  bindMemberSelectSearch(document, '#chat-author-search', '#chat-author');
  $$('[data-del-chat]').forEach((b) => { b.onclick = () => crudDelete('chat', b.dataset.delChat, 'ce message'); });
  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#chat-text').value.trim();
    if (!text) return;
    S.chat.push({
      id: uid(), text, memberId: $('#chat-author').value || null,
      authorName: '', channel: '', createdAt: nowISO()
    });
    touch(); render();
    window.scrollTo({ top: document.body.scrollHeight });
  });
}

/* ---------- Amis : regarder le système d'un proche ---------- */
function setIsSystem(value) {
  S.settings.isSystem = value;
  rememberIsSystem(value);
  touch();
  render();
  toast(value
    ? 'Noté : tu es un système. Tes amis invités pourront regarder ton front, tes alters, ton inner et ta galerie.'
    : 'Noté : tu n’es pas un système. Tu peux regarder les systèmes de tes amis dans l’onglet Amis.');
  scheduleSnapshotPublish(true);
}
function sharedSnapshotData() {
  const front = currentFront();
  const alters = S.members.filter((m) => !m.archived).map((m) => ({
    id: m.id, name: m.name, pronouns: m.pronouns || '', role: m.role || '',
    age: m.age || '', color: m.color || '', symbol: m.symbol || '',
    photo: m.photo || '', banner: m.banner || '', about: m.about || '',
    soothes: m.soothes || '', avoid: m.avoid || '',
    customInfos: Array.isArray(m.customInfos) ? m.customInfos : []
  }));
  const places = S.places.map((p) => ({
    id: p.id, name: p.name, symbol: p.symbol || '', color: p.color || '',
    image: p.image || '', description: p.description || '',
    x: p.x == null ? 50 : p.x, y: p.y == null ? 50 : p.y,
    residentIds: Array.isArray(p.residentIds) ? p.residentIds : []
  }));
  // Galerie : seuls les dessins visibles par les amis (case cochée par
  // défaut ; les anciens dessins sans le champ sont visibles, c'est la
  // demande de Ginette, elle peut en cacher un par un). Image en copie
  // réduite quand elle existe, pour ménager la limite de l'instantané.
  const gallery = (S.gallery || [])
    .filter((g) => g && g.image && g.visibleToFriends !== false)
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((g) => ({
      id: g.id, image: g.sharedImage || g.image, title: g.title || '',
      description: g.description || '', authorId: g.authorId || null,
      authorName: galleryAuthor(g).name, createdAt: g.createdAt || ''
    }));
  let data = {
    systemName: S.systemName || '',
    front: front ? {
      start: front.start, comment: front.comment || '',
      entries: (front.entries || []).map((e) => ({ memberId: e.memberId, presence: e.presence }))
    } : null,
    alters, places, gallery, galleryTotal: gallery.length,
    updatedAt: nowISO(), trimmed: false
  };
  const limit = 5.4 * 1024 * 1024;
  const size = () => JSON.stringify(data).length;
  // Garde-fou taille : la publication ne doit jamais casser. On allège
  // d'abord les bannières, puis on retire les dessins les plus anciens
  // (les récents restent), puis images de lieux et photos d'alters.
  // Front, alters et inner restent toujours présents.
  if (size() > limit) {
    data.trimmed = true;
    data.alters.forEach((a) => { a.banner = ''; });
  }
  while (size() > limit && data.gallery.length) {
    data.trimmed = true;
    data.gallery.pop(); // le plus ancien d'abord
  }
  if (size() > limit) data.places.forEach((p) => { p.image = ''; });
  if (size() > limit) data.alters.forEach((a) => { a.photo = ''; });
  return data;
}
async function syncProfile() {
  if (demoMode || !userId()) return;
  await apiFetch('/rest/v1/identiss_profiles?on_conflict=user_id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      user_id: userId(),
      display_name: (S.settings.displayName || S.systemName || '').slice(0, 80),
      is_system: S.settings.isSystem,
      updated_at: nowISO()
    }
  });
}
function scheduleSnapshotPublish(force) {
  if (demoMode || !session) return;
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(() => { publishSnapshot(!!force).catch(() => {}); }, force ? 300 : 1600);
}
/* Prépare les copies réduites des dessins visibles par les amis qui
   n'en ont pas encore (dessins d'avant la v16) : l'instantané part
   ainsi en petit format sans toucher aux images de la galerie. */
async function ensureGallerySharedImages() {
  let changed = false;
  for (const g of (S.gallery || [])) {
    if (!g || !g.image || g.visibleToFriends === false || g.sharedImage) continue;
    if (!/^data:image\//i.test(String(g.image))) continue;
    if (String(g.image).length < 120000) continue; // déjà légère
    const small = await shrinkDataUrl(g.image, 480, 0.62);
    if (small) { g.sharedImage = small; changed = true; }
  }
  if (changed) { dirty = true; persistCache(); updateSyncBadge(); scheduleSync(); }
}
async function publishSnapshot(force) {
  if (demoMode || !userId() || !navigator.onLine) return false;
  try {
    await syncProfile();
    if (S.settings.isSystem !== true) {
      if (S.settings.isSystem === false) {
        await apiFetch('/rest/v1/identiss_shared_snapshot?owner_id=eq.' +
          encodeURIComponent(userId()), { method: 'DELETE', prefer: 'return=minimal' });
      }
      return true;
    }
    await ensureGallerySharedImages();
    const data = sharedSnapshotData();
    amis.trimmed = !!data.trimmed;
    const hashSource = JSON.stringify(Object.assign({}, data, { updatedAt: '' }));
    let hash = 0;
    for (let i = 0; i < hashSource.length; i++) hash = ((hash << 5) - hash + hashSource.charCodeAt(i)) | 0;
    const hashKey = 'identiss-snapshot-hash:' + userId();
    if (!force && localStorage.getItem(hashKey) === String(hash)) return true;
    await apiFetch('/rest/v1/identiss_shared_snapshot?on_conflict=owner_id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { owner_id: userId(), data, updated_at: nowISO() }
    });
    localStorage.setItem(hashKey, String(hash));
    return true;
  } catch (e) {
    // L'instantané amis ne doit jamais casser la synchro principale.
    return false;
  }
}
async function loadAmis() {
  amis.error = '';
  if (demoMode) { amis.loaded = true; return; }
  const me = encodeURIComponent(userId());
  const [myCode, access, sharedAccess] = await Promise.all([
    apiFetch('/rest/v1/rpc/identiss_my_friend_code', { method: 'POST', body: {} }),
    apiFetch('/rest/v1/identiss_friend_access?owner_id=eq.' + me +
      '&select=owner_id,friend_id,created_at&order=created_at.desc'),
    apiFetch('/rest/v1/identiss_friend_access?friend_id=eq.' + me +
      '&select=owner_id,friend_id,created_at&order=created_at.desc')
  ]);
  amis.myCode = myCode && myCode.code ? myCode : null;
  amis.access = Array.isArray(access) ? access : [];
  amis.sharedAccess = Array.isArray(sharedAccess) ? sharedAccess : [];
  const ownerIds = amis.sharedAccess.map((a) => a.owner_id);
  amis.snapshots = {};
  if (ownerIds.length) {
    const rows = await apiFetch('/rest/v1/identiss_shared_snapshot?owner_id=in.(' +
      ownerIds.map(encodeURIComponent).join(',') + ')&select=owner_id,data,updated_at');
    (rows || []).forEach((r) => { amis.snapshots[r.owner_id] = r; });
  }
  const profileIds = Array.from(new Set(
    amis.access.map((a) => a.friend_id).concat(ownerIds)));
  amis.profiles = {};
  if (profileIds.length) {
    const rows = await apiFetch('/rest/v1/identiss_profiles?user_id=in.(' +
      profileIds.map(encodeURIComponent).join(',') + ')&select=user_id,display_name,is_system');
    (rows || []).forEach((r) => { amis.profiles[r.user_id] = r; });
  }
  amis.loaded = true;
}
function friendInviteLink(code) {
  return location.origin + location.pathname + '?ami=' + encodeURIComponent(code);
}
function cleanFriendCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function sharedAlterById(data, id) {
  return (data.alters || []).find((a) => a.id === id) || null;
}
function sharedFrontHtml(data) {
  if (!data.front || !(data.front.entries || []).length) {
    return '<p class="muted">Personne n’est noté au front pour l’instant.</p>';
  }
  return frontGroupsHtml(data.front.entries,
    (id) => sharedAlterById(data, id), 64) +
    '<p class="muted">Depuis ' + esc(fmtDate(data.front.start)) + '</p>' +
    (data.front.comment ? '<p>« ' + esc(data.front.comment) + ' »</p>' : '');
}
function openSharedAlter(data, id) {
  const m = sharedAlterById(data, id);
  if (!m) return;
  const places = (data.places || []).filter((p) => (p.residentIds || []).includes(m.id));
  const sections = [
    ['À propos', m.about], ['Ce qui l’apaise', m.soothes], ['À éviter', m.avoid]
  ].filter(([, v]) => v);
  openModal(m.name,
    (m.banner ? '<img class="banner" src="' + esc(m.banner) + '" alt="">' : '') +
    '<div class="row wrap" style="margin-top:.8rem">' + avatarHtml(m, 84) +
    '<div class="grow"><strong style="font-size:1.3rem">' + esc(m.name) + '</strong><br>' +
    '<span class="muted">' + esc([m.pronouns, m.role, m.age ? 'Âge : ' + m.age : '']
      .filter(Boolean).join(' · ') || 'Alter du système') + '</span></div></div>' +
    sections.map(([t, v]) => '<h3>' + esc(t) + '</h3><p>' + esc(v).replace(/\n/g, '<br>') + '</p>').join('') +
    ((m.customInfos || []).length
      ? '<h3>Infos</h3><dl class="kv">' + m.customInfos.map((i) =>
          '<dt>' + esc(i.label) + '</dt><dd>' + esc(i.value) + '</dd>').join('') + '</dl>' : '') +
    (places.length
      ? '<h3>Vit dans l’inner</h3>' + places.map((p) =>
          '<span class="chip">' + esc(p.symbol || '🏠') + ' ' + esc(p.name) + '</span>').join('') : ''));
}
function openSharedPlace(data, id) {
  const p = (data.places || []).find((x) => x.id === id);
  if (!p) return;
  const residents = (p.residentIds || []).map((mid) => sharedAlterById(data, mid)).filter(Boolean);
  openModal(p.name,
    (p.image ? '<img class="banner" style="height:210px" src="' + esc(p.image) + '" alt="">' : '') +
    '<h3>' + esc(p.symbol || '🏠') + ' ' + esc(p.name) + '</h3>' +
    (p.description ? '<p>' + esc(p.description).replace(/\n/g, '<br>') + '</p>'
      : '<p class="muted">Pas encore de description.</p>') +
    '<h3>Alters qui y vivent</h3>' +
    (residents.length
      ? '<div class="list">' + residents.map((m) =>
          '<div class="row">' + avatarHtml(m, 52) + '<div class="grow"><strong>' + esc(m.name) +
          '</strong></div></div>').join('') + '</div>'
      : '<p class="muted">Personne pour l’instant.</p>'));
}
function sharedGalleryAuthor(data, item) {
  return sharedAlterById(data, item.authorId) ||
    { name: item.authorName || 'Alter inconnu', color: '#94a3b8' };
}
function openSharedGalleryItem(data, id) {
  const item = (data.gallery || []).find((g) => g.id === id);
  if (!item) return;
  const author = sharedGalleryAuthor(data, item);
  const member = sharedAlterById(data, item.authorId);
  // Lecture seule : ni modification, ni suppression, ni téléchargement.
  openModal(item.title || 'Dessin du système',
    '<img class="gallery-big" src="' + esc(item.image) + '" alt="' +
    esc(item.title ? 'Dessin « ' + item.title + ' » par ' + author.name
      : 'Dessin par ' + author.name) + '">' +
    (item.title ? '<h3 style="margin-bottom:.2rem">' + esc(item.title) + '</h3>' : '') +
    (item.description
      ? '<p>' + esc(item.description).replace(/\n/g, '<br>') + '</p>' : '') +
    '<div class="row" style="margin:.6rem 0">' + avatarHtml(member || author, 44) +
    '<div class="grow">par <strong>' + esc(author.name) + '</strong>' +
    (item.createdAt
      ? '<br><span class="small muted">Ajouté le ' +
        esc(fmtDate(item.createdAt, { day: 'numeric', month: 'long', year: 'numeric' })) +
        '</span>' : '') + '</div></div>');
}
function viewSharedSystem(ownerId) {
  const row = amis.snapshots[ownerId];
  const profile = amis.profiles[ownerId] || {};
  if (!amis.loaded) {
    $('#screen').innerHTML = pageTitle('Amis', 'Chargement…');
    loadAmis().then(() => { if (route.tab === 'amis') render(); })
      .catch((e) => { amis.error = e.message; amis.loaded = true; render(); });
    return;
  }
  if (!row) {
    $('#screen').innerHTML = '<button class="btn btn-ghost btn-small" id="amis-back">← Amis</button>' +
      pageTitle('Système partagé', '') +
      emptyHtml('🤝', 'Rien à regarder pour l’instant',
        'Ce système n’a pas encore publié ce que ses amis peuvent voir, ou l’accès a été retiré.');
    $('#amis-back').onclick = () => go('amis');
    return;
  }
  const data = row.data || {};
  const title = data.systemName || profile.display_name || 'Système partagé';
  const alters = (data.alters || []).slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  let html = '<button class="btn btn-ghost btn-small" id="amis-back">← Amis</button>' +
    pageTitle(title, 'Lecture seule : front, alters, inner world et galerie. Mis à jour le ' + fmtDate(row.updated_at) + '.');
  html += '<section class="front-bubble"><p class="muted" style="margin:0">En ce moment</p>' +
    sharedFrontHtml(data) + '</section>';
  html += '<section class="card"><h2>🌸 Alters (' + alters.length + ')</h2>' +
    memberSearchHtml('amis-alter-search') +
    '<div class="list">' + alters.map((m) =>
      '<article class="card soft" data-amis-alter-row="' +
      esc(norm(m.name + ' ' + (m.pronouns || ''))) + '"><div class="row">' + avatarHtml(m) +
      '<div class="grow"><strong style="font-size:1.12rem">' + esc(m.name) + '</strong><br>' +
      '<span class="muted">' + esc([m.pronouns, m.role].filter(Boolean).join(' · ') || 'Alter du système') +
      '</span></div><button class="btn btn-ghost btn-small" data-shared-alter="' + esc(m.id) +
      '">Profil</button></div></article>').join('') + '</div>' +
    '<p class="muted" id="amis-alter-none" hidden>Aucun alter ne correspond à cette recherche.</p></section>';
  html += '<section class="card"><h2>🗺️ Inner world</h2>' +
    '<div class="map" role="group" aria-label="Carte de l’inner world partagé">' +
    (data.places || []).map((p) =>
      '<button type="button" class="place-pin" data-shared-place="' + esc(p.id) + '" style="left:' +
      Number(p.x == null ? 50 : p.x) + '%;top:' + Number(p.y == null ? 50 : p.y) +
      '%;border-color:' + esc(p.color || '#db2777') + '">' +
      (p.image ? '<img src="' + esc(p.image) + '" alt="">'
        : '<span aria-hidden="true">' + esc(p.symbol || '🏠') + '</span>') +
      '<small>' + esc(p.name) + '</small></button>').join('') + '</div>' +
    ((data.places || []).length
      ? '<div class="list" style="margin-top:.8rem">' + data.places.map((p) => {
          const residents = (p.residentIds || [])
            .map((mid) => sharedAlterById(data, mid)).filter(Boolean).map((m) => m.name);
          return '<article class="card soft">' +
            (p.image ? '<img class="banner" src="' + esc(p.image) + '" alt="">' : '') +
            '<h3>' + esc(p.symbol || '🏠') + ' ' + esc(p.name) + '</h3>' +
            (p.description ? '<p>' + esc(p.description) + '</p>' : '') +
            '<p class="muted">Habitants : ' + esc(residents.join(', ') || 'personne pour l’instant') + '</p>' +
            '<button class="btn btn-ghost btn-small" data-shared-place="' + esc(p.id) + '">Ouvrir le lieu</button></article>';
        }).join('') + '</div>'
      : '<p class="muted">Aucun lieu dans l’inner pour l’instant.</p>') + '</section>';
  const sharedGallery = Array.isArray(data.gallery) ? data.gallery : [];
  html += '<section class="card"><h2>🖼️ Galerie (' + sharedGallery.length + ')</h2>' +
    (sharedGallery.length
      ? '<div class="gallery-grid">' + sharedGallery.map((g) => {
          const author = sharedGalleryAuthor(data, g);
          const member = sharedAlterById(data, g.authorId);
          return '<article class="gallery-card">' +
            '<button type="button" class="gallery-open" data-shared-gallery="' + esc(g.id) +
            '" aria-label="Ouvrir en grand : ' +
            esc(g.title ? 'Dessin « ' + g.title + ' » par ' + author.name
              : 'Dessin par ' + author.name) + '">' +
            '<img src="' + esc(g.image) + '" alt="' +
            esc(g.title ? 'Dessin « ' + g.title + ' » par ' + author.name
              : 'Dessin par ' + author.name) + '" loading="lazy"></button>' +
            '<div class="gallery-caption">' +
            (g.title ? '<strong>' + esc(g.title) + '</strong><br>' : '') +
            '<span class="gallery-author">' + avatarHtml(member || author, 30) +
            '<span>par <strong>' + esc(author.name) + '</strong></span></span></div></article>';
        }).join('') + '</div>' +
        (data.galleryTotal && data.galleryTotal > sharedGallery.length
          ? '<p class="muted small">Seuls les dessins les plus récents sont montrés ici, les images étant lourdes à partager.</p>'
          : '')
      : '<p class="muted">Aucun dessin partagé pour l’instant.</p>') + '</section>';
  html += '<button class="btn btn-danger btn-big" id="amis-leave">Quitter ce système</button>';
  $('#screen').innerHTML = html;
  $('#amis-back').onclick = () => go('amis');
  bindRowSearch(document, '#amis-alter-search', 'data-amis-alter-row');
  const search = $('#amis-alter-search');
  if (search) search.addEventListener('input', () => {
    const any = $$('[data-amis-alter-row]').some((r) => !r.hidden);
    $('#amis-alter-none').hidden = any;
  });
  $$('[data-shared-alter]').forEach((b) => {
    b.onclick = () => openSharedAlter(data, b.dataset.sharedAlter);
  });
  $$('[data-shared-place]').forEach((b) => {
    b.onclick = () => openSharedPlace(data, b.dataset.sharedPlace);
  });
  $$('[data-shared-gallery]').forEach((b) => {
    b.onclick = () => openSharedGalleryItem(data, b.dataset.sharedGallery);
  });
  $('#amis-leave').onclick = () => {
    confirmModal('Quitter ce système ?',
      'Tu ne pourras plus regarder son front, ses alters, son inner world ni sa galerie, sauf si tu réutilises son code ami.',
      'Oui, quitter', async () => {
        try {
          await apiFetch('/rest/v1/identiss_friend_access?owner_id=eq.' +
            encodeURIComponent(ownerId) + '&friend_id=eq.' + encodeURIComponent(userId()),
            { method: 'DELETE', prefer: 'return=minimal' });
          amis.loaded = false;
          go('amis');
          toast('Tu as quitté ce système.');
        } catch (e) { toast(e.message); }
      });
  };
}
function viewAmis() {
  if (route.view === 'shared' && route.id) return viewSharedSystem(route.id);
  const isSys = S.settings.isSystem;
  let html = pageTitle('Amis',
    'Les proches que tu invites peuvent regarder ton front, tes alters, ton inner world et les dessins de ta galerie que tu montres, en lecture seule. ' +
    'Et toi, tu peux regarder les systèmes des personnes qui t’invitent.');
  if (demoMode) {
    html += '<section class="card"><h2>🧪 Mode démo local</h2>' +
      '<p>Les amis entre téléphones ont besoin du compte synchronisé. Dans la vraie Identiss, ' +
      'tu donneras ton code ami attitré à tes proches, et ils regarderont ton système en lecture seule.</p></section>';
    $('#screen').innerHTML = html;
    return;
  }
  if (!amis.loaded) {
    html += '<section class="card"><p class="muted">Chargement de tes amis…</p></section>';
    $('#screen').innerHTML = html;
    loadAmis().then(() => { if (route.tab === 'amis') render(); })
      .catch((e) => { amis.error = e.message; amis.loaded = true; if (route.tab === 'amis') render(); });
    return;
  }
  if (amis.error) html += '<p class="error" role="alert">' + esc(amis.error) + '</p>';

  if (amis.preview) {
    html += '<section class="card"><h2>💌 Code ami reçu</h2>' +
      (amis.preview.already_friend
        ? '<p>Tu peux déjà regarder le système de <strong>' + esc(amis.preview.system_name) +
          '</strong> 🌸 Il est dans « Systèmes partagés avec moi », ci-dessous.</p>'
        : '<p>Ce code te donne accès, en lecture seule, au système de <strong>' +
          esc(amis.preview.system_name) + '</strong> : son front, ses alters, ' +
          'son inner world et les dessins de sa galerie qu’il montre.</p>') +
      '<div class="actions">' +
      (amis.preview.already_friend
        ? ''
        : '<button class="btn btn-green" id="amis-accept-preview">Accepter et regarder ce système</button>') +
      '<button class="btn btn-ghost" id="amis-dismiss-preview">' +
      (amis.preview.already_friend ? 'D’accord' : 'Pas maintenant') + '</button></div></section>';
  } else if (pendingFriendCode) {
    html += '<section class="card"><h2>💌 Code ami reçu</h2>' +
      '<p>Un système t’invite à regarder son front, ses alters, son inner world et sa galerie.</p>' +
      '<div class="actions"><button class="btn btn-green" id="amis-preview-pending">Voir à quel système ce code donne accès</button>' +
      '<button class="btn btn-ghost" id="amis-dismiss-pending">Pas maintenant</button></div></section>';
  }

  html += '<section class="card"><h2>Ton nom affiché</h2>' +
    '<p class="muted">Le nom que les systèmes que tu regardes verront dans leur liste d’amis.</p>' +
    '<label class="field"><span>Prénom ou nom affiché</span>' +
    '<input type="text" id="amis-display-name" value="' + esc(S.settings.displayName || '') +
    '" placeholder="Par exemple ton prénom"></label>' +
    '<button class="btn btn-ghost btn-big" id="amis-display-save">Enregistrer mon nom affiché</button></section>';

  if (isSys === null) {
    html += '<section class="card"><h2>🌸 Es-tu un système ?</h2>' +
      '<p>Dis-le ici ou sur l’accueil : si tu es un système, tu pourras inviter des proches à regarder ton front, tes alters, ton inner et ta galerie.</p>' +
      '<div class="actions"><button class="btn btn-primary" id="amis-is-system">Je suis un système</button>' +
      '<button class="btn btn-green" id="amis-not-system">Je ne suis pas un système</button></div></section>';
  }

  if (isSys === true) {
    const myCode = amis.myCode;
    const codeLink = myCode ? friendInviteLink(myCode.code) : '';
    html += '<section class="card"><h2>🤝 Mon code ami</h2>' +
      '<p>C’est <strong>ton code attitré</strong> : il ne change pas et tu peux le donner ' +
      'à plusieurs proches, sans en régénérer un à chaque fois. Avec ce code, un proche ' +
      'verra ton front, tes alters, ton inner world et les dessins de ta galerie que tu ' +
      'montres — jamais ton journal, ton chat, tes notes, ton bloc-notes, ta musique ni tes dates.</p>' +
      (myCode
        ? '<p class="friend-code" aria-label="Ton code ami : ' + esc(myCode.code) + '">' +
          esc(myCode.code) + '</p>' +
          '<p>' + (myCode.is_active
            ? '<span class="chip on">✅ Code actif</span>'
            : '<span class="chip warn">⏸️ Code désactivé : personne ne peut l’utiliser</span>') + '</p>' +
          '<p class="error" role="note">⚠️ Ne donne ton code qu’aux personnes de confiance : ' +
          'toute personne qui l’a peut demander l’accès à ton système. Si ton code a circulé ' +
          'trop loin, change-le ou désactive-le ci-dessous.</p>' +
          '<div class="actions">' +
          '<button class="btn btn-primary" data-amis-copy="' + esc(myCode.code) + '">Copier le code</button>' +
          '<button class="btn btn-ghost" data-amis-copy="' + esc(codeLink) + '">Copier le lien</button>' +
          '<button class="btn btn-green" data-amis-share="' + esc(codeLink) + '">Partager le lien</button>' +
          '</div>' +
          '<div class="actions">' +
          '<button class="btn ' + (myCode.is_active ? 'btn-ghost' : 'btn-green') +
          '" id="amis-code-toggle">' +
          (myCode.is_active ? '⏸️ Désactiver mon code' : '▶️ Activer mon code') + '</button>' +
          '<button class="btn btn-danger" id="amis-code-regenerate">🔄 Changer mon code</button>' +
          '</div>'
        : '<p class="error" role="alert">Ton code ami n’a pas pu être chargé. Ferme et rouvre Identiss, puis reviens ici.</p>') +
      '<button class="btn btn-ghost btn-big" id="amis-publish">Mettre à jour ce que voient mes amis</button>' +
      (amis.trimmed
        ? '<p class="muted small">Tes images sont lourdes : pour les amis, certaines bannières ou photos sont allégées. Tes données complètes restent intactes ici.</p>'
        : '') +
      '<h3>Amis qui peuvent regarder ton système</h3>' +
      (amis.access.length
        ? [['🌸 Amis systèmes', true], ['🤝 Amis non-systèmes', false],
           ['❔ Pas encore dit s’ils sont un système', null]].map(([label, kind]) => {
            const group = amis.access.filter((a) => {
              const p = amis.profiles[a.friend_id] || {};
              return (p.is_system === true || p.is_system === false ? p.is_system : null) === kind;
            });
            if (!group.length) return '';
            return '<h4>' + label + ' (' + group.length + ')</h4><div class="list">' +
              group.map((a) => {
                const p = amis.profiles[a.friend_id] || {};
                return '<article class="card soft"><div class="row"><div class="grow"><strong>' +
                  esc(p.display_name || 'Un proche') + '</strong> <span class="chip">' +
                  (kind === true ? '🌸 Système' : kind === false ? '🤝 Non-système' : '❔ Pas encore dit') +
                  '</span><br><span class="muted">Depuis le ' +
                  esc(fmtDate(a.created_at)) + '</span></div>' +
                  '<button class="btn btn-danger btn-small" data-amis-remove="' + esc(a.friend_id) +
                  '">Retirer l’accès</button></div></article>';
              }).join('') + '</div>';
          }).join('')
        : '<p class="muted">Personne pour l’instant. Donne ton code ami à un proche pour l’ajouter.</p>') +
      '</section>';
  } else if (isSys === false) {
    html += '<section class="card"><h2>Tu n’es pas un système</h2>' +
      '<p>Tu peux regarder les systèmes des proches qui t’invitent, ci-dessous. ' +
      'Si un jour tu veux noter tes propres alters, change ton choix dans Plus &gt; Paramètres : rien ne sera perdu.</p></section>';
  }

  html += '<section class="card"><h2>Systèmes partagés avec moi</h2>' +
    '<label class="field"><span>Code ami reçu</span>' +
    '<input type="text" id="amis-join-code" autocomplete="off" autocapitalize="characters" ' +
    'placeholder="Par exemple ABCD-2345-EFGH" value="' + esc(pendingFriendCode || '') + '"></label>' +
    '<button class="btn btn-primary btn-big" id="amis-join">Voir à quel système ce code donne accès</button>';
  if (!amis.sharedAccess.length) {
    html += '<p class="muted">Aucun système partagé avec toi pour l’instant. ' +
      'Quand un proche te donnera son code ami ou son lien, son système apparaîtra ici.</p>';
  } else {
    html += '<div class="list">' + amis.sharedAccess.map((a) => {
      const row = amis.snapshots[a.owner_id];
      const data = row ? row.data || {} : {};
      const p = amis.profiles[a.owner_id] || {};
      const title = data.systemName || p.display_name || 'Un système';
      const frontNames = data.front && (data.front.entries || []).length
        ? data.front.entries.map((e) => {
            const m = sharedAlterById(data, e.memberId);
            return (m ? m.name : 'Alter inconnu') + ' (' + presenceLabel(e.presence) + ')';
          }).join(', ')
        : 'Personne de noté au front';
      return '<article class="card soft"><h3 style="margin-top:0">🌸 ' + esc(title) + '</h3>' +
        '<p><strong>En ce moment :</strong> ' + esc(frontNames) + '</p>' +
        '<p class="muted">' + (data.alters || []).length + ' alter(s) · ' +
        (data.places || []).length + ' lieu(x) dans l’inner' +
        (row ? ' · mis à jour le ' + esc(fmtDate(row.updated_at)) : '') + '</p>' +
        '<div class="actions"><button class="btn btn-primary" data-amis-open="' + esc(a.owner_id) +
        '">Regarder</button>' +
        '<button class="btn btn-ghost" data-amis-leave="' + esc(a.owner_id) + '">Quitter</button></div></article>';
    }).join('') + '</div>';
  }
  html += '</section>';

  $('#screen').innerHTML = html;

  async function previewCode(code) {
    const clean = cleanFriendCode(code);
    if (!clean) { toast('Écris le code ami reçu.'); return; }
    try {
      const result = await apiFetch('/rest/v1/rpc/identiss_preview_friend_code', {
        method: 'POST',
        body: { p_code: clean }
      });
      if (result && result.ok === false) throw new Error(result.error);
      amis.preview = {
        code: clean,
        owner_id: result.owner_id,
        system_name: result.system_name || 'Un système',
        already_friend: !!result.already_friend
      };
      render();
      if (amis.preview.already_friend) {
        toast('Tu peux déjà regarder ce système 🌸');
      }
    } catch (e) {
      amis.preview = null;
      toast(e.message || 'Ce code ami ne fonctionne pas pour l’instant.');
    }
  }
  async function acceptCode(code) {
    const clean = cleanFriendCode(code);
    if (!clean) { toast('Écris le code ami reçu.'); return; }
    try {
      const result = await apiFetch('/rest/v1/rpc/accept_identiss_friend_invitation', {
        method: 'POST',
        body: { p_code: clean, p_display_name: S.settings.displayName || '' }
      });
      if (result && result.ok === false) throw new Error(result.error);
      pendingFriendCode = '';
      amis.preview = null;
      try { localStorage.removeItem('identiss-ami-code'); } catch (e) {}
      amis.loaded = false;
      render();
      toast(result && result.already_friend
        ? 'Tu peux déjà regarder ce système 🌸'
        : 'C’est fait : bienvenue chez ton proche !');
    } catch (e) {
      toast(e.message || 'Ce code ami ne fonctionne pas pour l’instant.');
    }
  }
  const previewPending = $('#amis-preview-pending');
  if (previewPending) previewPending.onclick = () => previewCode(pendingFriendCode);
  const acceptPreview = $('#amis-accept-preview');
  if (acceptPreview) acceptPreview.onclick = () => acceptCode(amis.preview && amis.preview.code);
  const dismissPreview = $('#amis-dismiss-preview');
  if (dismissPreview) dismissPreview.onclick = () => {
    amis.preview = null;
    pendingFriendCode = '';
    try { localStorage.removeItem('identiss-ami-code'); } catch (e) {}
    render();
  };
  const dismissPending = $('#amis-dismiss-pending');
  if (dismissPending) dismissPending.onclick = () => {
    pendingFriendCode = '';
    try { localStorage.removeItem('identiss-ami-code'); } catch (e) {}
    render();
  };
  $('#amis-display-save').onclick = async () => {
    S.settings.displayName = $('#amis-display-name').value.trim().slice(0, 80);
    touch();
    try { await syncProfile(); toast('Nom affiché enregistré.'); }
    catch (e) { toast('Nom gardé ici, il partira au retour du réseau.'); }
    render();
  };
  const isBtn = $('#amis-is-system');
  if (isBtn) isBtn.onclick = () => setIsSystem(true);
  const notBtn = $('#amis-not-system');
  if (notBtn) notBtn.onclick = () => setIsSystem(false);
  const codeToggle = $('#amis-code-toggle');
  if (codeToggle) codeToggle.onclick = async () => {
    const nextActive = !(amis.myCode && amis.myCode.is_active);
    try {
      amis.myCode = await apiFetch('/rest/v1/rpc/identiss_set_friend_code_active', {
        method: 'POST',
        body: { p_active: nextActive }
      });
      render();
      toast(nextActive
        ? 'Ton code ami est actif : tes proches peuvent l’utiliser.'
        : 'Ton code ami est désactivé : personne ne peut plus l’utiliser. Tes amis déjà acceptés gardent leur accès.');
    } catch (e) { toast(e.message || 'Réglage impossible pour l’instant.'); }
  };
  const codeRegenerate = $('#amis-code-regenerate');
  if (codeRegenerate) codeRegenerate.onclick = () => {
    confirmModal('Changer ton code ami ?',
      'Tu recevras un nouveau code attitré, et l’ancien cessera immédiatement de fonctionner. ' +
      'Tes amis déjà acceptés garderont leur accès, sans rien à refaire.',
      'Oui, changer mon code', async () => {
        try {
          amis.myCode = await apiFetch('/rest/v1/rpc/identiss_regenerate_friend_code', {
            method: 'POST',
            body: {}
          });
          render();
          toast('Nouveau code ami créé : l’ancien ne fonctionne plus.');
        } catch (e) { toast(e.message || 'Changement impossible pour l’instant.'); }
      });
  };
  const publishBtn = $('#amis-publish');
  if (publishBtn) publishBtn.onclick = async () => {
    const ok = await publishSnapshot(true);
    toast(ok ? 'Ce que voient tes amis est à jour.' : 'Mise à jour en attente : réessaie quand le réseau revient.');
    render();
  };
  $$('[data-amis-copy]').forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.amisCopy); toast('Copié.'); }
      catch (e) { toast(b.dataset.amisCopy); }
    };
  });
  $$('[data-amis-share]').forEach((b) => {
    b.onclick = async () => {
      const link = b.dataset.amisShare;
      if (navigator.share) {
        try {
          await navigator.share({
            title: 'Mon code ami Identiss',
            text: 'Voici mon code ami pour regarder mon système dans Identiss : ' + link,
            url: link
          });
        } catch (e) { /* partage annulé */ }
      } else {
        try { await navigator.clipboard.writeText(link); toast('Lien copié.'); }
        catch (e) { toast(link); }
      }
    };
  });
  $$('[data-amis-remove]').forEach((b) => {
    b.onclick = () => {
      confirmModal('Retirer cet accès ?',
        'Ce proche ne pourra plus regarder ton front, tes alters, ton inner world ni ta galerie.',
        'Oui, retirer', async () => {
          try {
            await apiFetch('/rest/v1/identiss_friend_access?owner_id=eq.' +
              encodeURIComponent(userId()) + '&friend_id=eq.' +
              encodeURIComponent(b.dataset.amisRemove),
              { method: 'DELETE', prefer: 'return=minimal' });
            amis.loaded = false; render(); toast('Accès retiré.');
          } catch (e) { toast(e.message); }
        });
    };
  });
  $('#amis-join').onclick = () => previewCode($('#amis-join-code').value);
  $$('[data-amis-open]').forEach((b) => {
    b.onclick = () => go('amis', 'shared', b.dataset.amisOpen);
  });
  $$('[data-amis-leave]').forEach((b) => {
    b.onclick = () => {
      const ownerId = b.dataset.amisLeave;
      confirmModal('Quitter ce système ?',
        'Tu ne pourras plus regarder son front, ses alters, son inner world ni sa galerie, sauf si on t’invite à nouveau.',
        'Oui, quitter', async () => {
          try {
            await apiFetch('/rest/v1/identiss_friend_access?owner_id=eq.' +
              encodeURIComponent(ownerId) + '&friend_id=eq.' + encodeURIComponent(userId()),
              { method: 'DELETE', prefer: 'return=minimal' });
            amis.loaded = false; render(); toast('Tu as quitté ce système.');
          } catch (e) { toast(e.message); }
        });
    };
  });
}

/* ---------- Galerie du système ---------- */
function galleryAuthor(item) {
  return memberById(item.authorId) ||
    { name: item.authorName || 'Alter inconnu', color: '#94a3b8' };
}
function galleryAlt(item) {
  const author = galleryAuthor(item).name;
  return item.title
    ? 'Dessin « ' + item.title + ' » par ' + author
    : 'Dessin par ' + author;
}
function galleryFileName(item) {
  const author = galleryAuthor(item).name;
  const slug = (v) => norm(v).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  const parts = [slug(item.title), slug(author)].filter(Boolean);
  const base = parts.length ? parts.join('-') : 'dessin-identiss';
  const m = /^data:image\/([a-z0-9.+-]+)[;,]/i.exec(String(item.image || ''));
  const ext = !m ? 'jpg' : (m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase().replace(/[^a-z0-9]/g, ''));
  return base + '.' + (ext || 'jpg');
}
function dataUrlToBlob(dataUrl) {
  const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('image illisible');
  const type = m[1] || 'image/jpeg';
  let bytes;
  if (m[2]) {
    const bin = atob(m[3].replace(/\s/g, ''));
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
  }
  return new Blob([bytes], { type });
}
function galleryManualSave(item, fileName) {
  openModal('Enregistrer ce dessin',
    '<img class="gallery-big" src="' + esc(item.image) + '" alt="' + esc(galleryAlt(item)) + '">' +
    '<p><strong>Appuie longuement sur le dessin</strong>, puis choisis ' +
    '« Enregistrer l’image » ou « Ajouter aux photos ».</p>' +
    '<p class="small muted">Si ce choix n’apparaît pas, essaie aussi ce bouton :</p>' +
    '<div class="actions"><a class="btn btn-primary btn-big" href="' + esc(item.image) +
    '" download="' + esc(fileName) + '">⬇️ Télécharger ce dessin</a></div>');
}
async function downloadGalleryItem(item) {
  const fileName = galleryFileName(item);
  // La feuille de partage système masque la page comme le sélecteur de
  // fichiers : même suspension du verrouillage automatique (v14), pour
  // ne pas perdre l'écran en cours au retour.
  markFilePickerOpened();
  try {
    let blob;
    if (/^data:/i.test(String(item.image || ''))) blob = dataUrlToBlob(item.image);
    else {
      const res = await fetch(item.image);
      if (!res.ok) throw new Error('image introuvable');
      blob = await res.blob();
    }
    const type = blob.type || 'image/jpeg';
    let file = null;
    try { file = new File([blob], fileName, { type }); } catch (e) { file = null; }
    if (file && navigator.share && navigator.canShare &&
        navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: item.title || 'Dessin du système' });
        toast('Dessin enregistré ou partagé, comme tu l’as choisi.');
      } catch (e) {
        if (e && e.name === 'AbortError') toast('Téléchargement annulé, rien n’a été enregistré.');
        else galleryManualSave(item, fileName);
      }
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Téléchargement lancé : regarde dans tes téléchargements ou tes fichiers.');
  } catch (e) {
    galleryManualSave(item, fileName);
  } finally {
    markFilePickerReturned();
  }
}
function galleryVisibleToFriends(item) {
  return !!item && item.visibleToFriends !== false;
}
function openGalleryItem(id) {
  const item = S.gallery.find((g) => g.id === id);
  if (!item) return;
  const author = galleryAuthor(item);
  const member = memberById(item.authorId);
  openModal(item.title || 'Dessin du système',
    '<img class="gallery-big" src="' + esc(item.image) + '" alt="' + esc(galleryAlt(item)) + '">' +
    (item.title ? '<h3 style="margin-bottom:.2rem">' + esc(item.title) + '</h3>' : '') +
    (item.description
      ? '<p>' + esc(item.description).replace(/\n/g, '<br>') + '</p>' : '') +
    '<div class="row" style="margin:.6rem 0">' + avatarHtml(member || author, 44) +
    '<div class="grow">par <strong>' + esc(author.name) + '</strong>' +
    '<br><span class="small muted">Ajouté le ' + esc(fmtDate(item.createdAt, { day: 'numeric', month: 'long', year: 'numeric' })) + '</span>' +
    '<br><span class="small muted">' + (galleryVisibleToFriends(item)
      ? '👀 Visible par tes amis invités'
      : '🔒 Caché à tes amis invités') + '</span></div></div>' +
    '<div class="actions">' +
    '<button class="btn btn-primary btn-big" id="gallery-download">⬇️ Télécharger ce dessin</button>' +
    '<span class="small muted">Enregistre une copie du dessin sur cet appareil, pour le garder même si tu perds l’original.</span>' +
    '<button class="btn btn-ghost" id="gallery-edit">✏️ Modifier ce dessin</button>' +
    (member ? '<button class="btn btn-ghost" id="gallery-author">Ouvrir la fiche de ' + esc(member.name) + '</button>' : '') +
    '<button class="btn btn-danger" id="gallery-delete">Supprimer ce dessin</button></div>',
    (root) => {
      $('#gallery-download', root).onclick = () => downloadGalleryItem(item);
      $('#gallery-edit', root).onclick = () => editGalleryDrawing(item.id);
      const authorBtn = $('#gallery-author', root);
      if (authorBtn) authorBtn.onclick = () => { closeModal(); go('alters', 'member', member.id); };
      $('#gallery-delete', root).onclick = () => {
        confirmModal('Supprimer ce dessin ?',
          'Supprimer définitivement ' + (item.title ? '« ' + item.title + ' »' : 'ce dessin') +
          ' de ' + author.name + ' ? Cette action ne peut pas être annulée.',
          'Oui, supprimer', () => {
            S.gallery = S.gallery.filter((g) => g.id !== item.id);
            touch(); render(); toast('Dessin supprimé.');
          });
      };
    });
}
function editGalleryDrawing(id) {
  const item = S.gallery.find((g) => g.id === id);
  if (!item) return;
  const author = galleryAuthor(item);
  const options = memberOptions(false);
  if (!options.some((o) => o.value === item.authorId)) {
    options.unshift({ value: item.authorId || '', label: author.name + ' (actuel)' });
  }
  openForm('Modifier ce dessin', [
    { key: 'authorId', label: 'Qui a fait ce dessin ?', type: 'select', member: true,
      options, value: item.authorId || '' },
    { key: 'title', label: 'Titre (facultatif)', value: item.title || '',
      hint: 'Le titre du dessin…' },
    { key: 'description', label: 'Description (facultative)', type: 'textarea',
      value: item.description || '', hint: 'Ce que ce dessin raconte…' },
    { key: 'visibleToFriends', label: '👀 Visible par mes amis invités',
      type: 'checkbox', value: galleryVisibleToFriends(item) }
  ], (v) => {
    const fresh = S.gallery.find((g) => g.id === id);
    if (!fresh) return;
    const newAuthor = memberById(v.authorId);
    if (newAuthor) { fresh.authorId = newAuthor.id; fresh.authorName = newAuthor.name; }
    fresh.title = v.title;
    fresh.description = v.description;
    fresh.visibleToFriends = v.visibleToFriends !== false;
    fresh.updatedAt = nowISO();
    touch(); render();
    toast(fresh.visibleToFriends
      ? 'Dessin modifié. Tes amis invités peuvent le voir.'
      : 'Dessin modifié. Il est caché à tes amis invités.');
    scheduleSnapshotPublish(true);
    openGalleryItem(fresh.id);
  }, 'Enregistrer');
}
function addGalleryDrawing() {
  const options = memberOptions(false);
  if (!options.length) {
    openModal('🖼️ Galerie du système',
      '<p>Pour ajouter un dessin, il faut d’abord un alter : c’est son nom qui sera écrit sous le dessin.</p>' +
      '<button class="btn btn-primary btn-big" id="gallery-first-alter">Créer mon premier alter</button>',
      (root) => {
        $('#gallery-first-alter', root).onclick = () => { closeModal(); editMember(null); };
      });
    return;
  }
  const front = currentFront();
  const frontAuthor = front && front.entries && front.entries[0]
    ? front.entries[0].memberId : '';
  const defaultAuthor = options.some((o) => o.value === frontAuthor)
    ? frontAuthor : options[0].value;
  openForm('Ajouter un dessin', [
    { key: 'image', label: '🖼️ Le dessin', type: 'image', required: true },
    { key: 'authorId', label: 'Qui a fait ce dessin ?', type: 'select', member: true,
      options, value: defaultAuthor },
    { key: 'title', label: 'Titre (facultatif)', value: '', hint: 'Le titre du dessin…' },
    { key: 'description', label: 'Description (facultative)', type: 'textarea',
      value: '', hint: 'Ce que ce dessin raconte…' },
    { key: 'visibleToFriends', label: '👀 Visible par mes amis invités',
      type: 'checkbox', value: true }
  ], async (v) => {
    const author = memberById(v.authorId);
    if (!author) { toast('Choisis l’alter qui a fait ce dessin.'); return; }
    if (stateSize() + String(v.image || '').length > 7400000) {
      toast('La galerie est presque pleine : exporte une sauvegarde, puis supprime quelques dessins avant d’en ajouter.');
      return;
    }
    const item = {
      id: uid(), image: v.image, title: v.title,
      description: v.description || '',
      visibleToFriends: v.visibleToFriends !== false,
      authorId: author.id, authorName: author.name, createdAt: nowISO()
    };
    // Copie réduite pour l'instantané amis, préparée tout de suite.
    const small = await shrinkDataUrl(v.image, 480, 0.62);
    if (small) item.sharedImage = small;
    S.gallery.unshift(item);
    touch(); render(); toast('Dessin ajouté à la galerie, signé ' + author.name + '.');
    scheduleSnapshotPublish(true);
  }, 'Ajouter à la galerie');
}
function viewGallery() {
  const items = S.gallery.slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .filter((g) => matchesSearch([g.title, g.description, galleryAuthor(g).name, g.authorName].join(' ')));
  let html = pageTitle('🖼️ Galerie du système',
      'Les dessins des alters, avec le nom de qui les a faits en dessous. Tes amis invités voient ceux que tu leur montres.') +
    '<button class="btn btn-primary btn-big" id="gallery-new">+ Ajouter un dessin</button>' +
    searchBar('Rechercher un titre, une description ou un alter…');
  if (!S.gallery.length) {
    html += emptyHtml('🖼️', 'La galerie est encore vide',
      'Ajoute le premier dessin : choisis une image depuis ton téléphone, dis quel alter l’a fait, ' +
      'et son nom apparaîtra en dessous du dessin.',
      '<button class="btn btn-green" id="gallery-new-empty">Ajouter le premier dessin</button>');
  } else if (!items.length) {
    html += emptyHtml('🔍', 'Aucun dessin trouvé', 'Essaie un autre titre ou un autre nom d’alter.');
  } else {
    html += '<div class="gallery-grid">' + items.map((g) => {
      const author = galleryAuthor(g);
      const member = memberById(g.authorId);
      return '<article class="gallery-card">' +
        '<button type="button" class="gallery-open" data-open-gallery="' + esc(g.id) +
        '" aria-label="Ouvrir en grand : ' + esc(galleryAlt(g)) + '">' +
        '<img src="' + esc(g.image) + '" alt="' + esc(galleryAlt(g)) + '" loading="lazy"></button>' +
        '<div class="gallery-caption">' +
        (g.title ? '<strong>' + esc(g.title) + '</strong><br>' : '') +
        '<span class="gallery-author">' + avatarHtml(member || author, 30) +
        '<span>par <strong>' + esc(author.name) + '</strong></span></span>' +
        (galleryVisibleToFriends(g) ? ''
          : '<br><span class="small muted">🔒 Caché aux amis</span>') +
        '</div></article>';
    }).join('') + '</div>';
  }
  $('#screen').innerHTML = html;
  bindSearch(render);
  $('#gallery-new').onclick = addGalleryDrawing;
  const emptyBtn = $('#gallery-new-empty');
  if (emptyBtn) emptyBtn.onclick = addGalleryDrawing;
  $$('[data-open-gallery]').forEach((b) => {
    b.onclick = () => openGalleryItem(b.dataset.openGallery);
  });
}

/* ---------- Plus ---------- */
function viewPlus() {
  const views = {
    history: viewHistory, stats: viewStats, polls: viewPolls, recap: viewRecap,
    share: viewShare, blocnotes: viewBlocNotes, people: viewPeople,
    settings: viewSettings, security: viewSecurity, transfer: viewTransfer
  };
  if (views[route.view]) return views[route.view]();
  const sizeKo = Math.round(stateSize() / 1024);
  $('#screen').innerHTML = pageTitle('Plus', 'Historique, statistiques, sondages, bloc-notes et réglages.') +
    '<section class="card"><h2>📌 Bloc-notes du système</h2>' +
    '<p class="muted">Infos importantes pour tous les alters, qui sait quoi, et fiches de tes proches.</p>' +
    '<div class="actions"><button class="btn btn-primary" data-go="blocnotes">Infos importantes</button>' +
    '<button class="btn btn-green" data-go="people">Nos proches</button></div></section>' +
    '<div class="grid">' +
    '<button class="btn btn-ghost" style="min-height:76px;font-size:1.02rem" id="plus-playlist">🎧 Playlist du système</button>' +
    [
      ['history', '🗓️', 'Historique et calendrier du front'],
      ['stats', '📊', 'Statistiques'],
      ['polls', '🗳️', 'Sondages'],
      ['recap', '🌙', 'Récap du mois'],
      ['share', '🤝', 'Partage et profil public'],
      ['transfer', '⇅', 'Export et import'],
      ['settings', '🎨', 'Paramètres'],
      ['security', '🔐', 'Sécurité']
    ].map(([view, icon, label]) =>
      '<button class="btn btn-ghost" style="min-height:76px;font-size:1.02rem" data-go="' + view + '">' +
      icon + ' ' + label + '</button>').join('') + '</div>' +
    '<section class="card"><h2>Identiss ' + APP_VERSION + '</h2>' +
    '<p>' + (demoMode
      ? '🧪 <strong>Mode démo local</strong> : le compte synchronisé n’est pas encore branché (config.js vide).'
      : '☁ Compte synchronisé : ' + esc(userEmail())) + '</p>' +
    '<p class="muted">Données : environ ' + sizeKo + ' Ko. Les images sont compressées avant enregistrement ; ' +
    'pense à exporter une sauvegarde de temps en temps.</p>' +
    '<div class="actions"><button class="btn btn-ghost" id="plus-sync">Synchroniser maintenant</button>' +
    '<button class="btn btn-ghost" id="plus-lock">Verrouiller</button></div></section>' +
    installHintHtml();
  $$('[data-go]').forEach((b) => { b.onclick = () => go('plus', b.dataset.go); });
  $('#plus-playlist').onclick = () => go('alters', 'playlist');
  $('#plus-lock').onclick = lockNow;
  $('#plus-sync').onclick = async () => {
    if (demoMode) { toast('Mode démo local : rien à synchroniser pour l’instant.'); return; }
    dirty = true;
    const ok = await syncNow();
    toast(ok ? 'Synchronisation à jour.' : 'Synchro en attente : elle repartira au retour du réseau.');
    render();
  };
}
function plusBack(title, sub) {
  return '<button class="btn btn-ghost btn-small" id="plus-back">← Plus</button>' + pageTitle(title, sub);
}
function bindPlusBack() {
  const b = $('#plus-back');
  if (b) b.onclick = () => go('plus');
}
function frontRowHtml(f) {
  return '<article class="card"><strong>' +
    (f.entries || []).map((e) => esc(memberName(e.memberId)) + ' (' + esc(presenceLabel(e.presence)) + ')').join(', ') +
    '</strong><br><span class="muted">' + esc(fmtDate(f.start)) + ' → ' +
    (f.end ? esc(fmtDate(f.end)) + ' · ' + esc(durationText(new Date(f.end) - new Date(f.start))) : 'en cours') + '</span>' +
    (f.comment ? '<p>« ' + esc(f.comment) + ' »</p>' : '') +
    '<div class="actions"><button class="btn btn-ghost btn-small" data-edit-front="' + esc(f.id) + '">Corriger les heures</button>' +
    '<button class="btn btn-danger btn-small" data-del-front="' + esc(f.id) + '">Supprimer</button></div></article>';
}
function editFront(front) {
  const f = front || {};
  openForm(f.id ? 'Corriger ce front' : 'Ajouter un front passé', [
    { key: 'memberId', label: 'Alter', type: 'select', member: true, options: memberOptions(false),
      value: f.entries && f.entries[0] ? f.entries[0].memberId : '' },
    { key: 'presence', label: 'Présence', type: 'select',
      options: [['front','Front'],['cofront','Co-front'],['coconscient','Co-conscience']].map(([v,l]) => ({ value: v, label: l })),
      value: f.entries && f.entries[0] ? f.entries[0].presence : 'front' },
    { key: 'start', label: 'Début', type: 'datetime', required: true, value: f.start || nowISO() },
    { key: 'end', label: 'Fin (vide si en cours)', type: 'datetime', value: f.end || null },
    { key: 'comment', label: 'Commentaire', value: f.comment || '' }
  ], (v) => {
    if (v.end && new Date(v.end) < new Date(v.start)) { toast('La fin doit être après le début.'); return; }
    const entries = f.entries && f.entries.length > 1
      ? f.entries.map((e, i) => i === 0 ? { memberId: v.memberId, presence: v.presence } : e)
      : [{ memberId: v.memberId, presence: v.presence }];
    upsert('fronts', Object.assign({}, f, {
      id: f.id || uid(), start: v.start, end: v.end || null, comment: v.comment, entries
    }));
    render(); toast('Front enregistré.');
  });
}
function viewHistory() {
  const fronts = S.fronts.slice().sort((a, b) => new Date(b.start) - new Date(a.start));
  const year = calMonth.getFullYear(), month = calMonth.getMonth();
  const firstDay = new Date(year, month, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < startOffset; i++) cells += '<div class="cal-day" aria-hidden="true"></div>';
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day);
    const dayFronts = fronts.filter((f) => {
      const s = new Date(f.start);
      return s.getFullYear() === year && s.getMonth() === month && s.getDate() === day;
    });
    const isToday = date.toDateString() === new Date().toDateString();
    cells += '<div class="cal-day' + (isToday ? ' today' : '') + '"><strong>' + day + '</strong>' +
      dayFronts.slice(0, 3).map((f) => '<br>' + esc((f.entries || []).map((e) => memberName(e.memberId)).join(', '))).join('') +
      (dayFronts.length > 3 ? '<br>+' + (dayFronts.length - 3) : '') + '</div>';
  }
  $('#screen').innerHTML = plusBack('Historique du front', 'Calendrier, fronts passés et correction des heures.') +
    '<section class="card"><div class="row"><button class="btn btn-ghost btn-small" id="cal-prev" aria-label="Mois précédent">←</button>' +
    '<h2 class="grow center" style="margin:0">' +
    esc(calMonth.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })) + '</h2>' +
    '<button class="btn btn-ghost btn-small" id="cal-next" aria-label="Mois suivant">→</button></div>' +
    '<div class="calendar" style="margin-top:.7rem" aria-label="Calendrier du front">' + cells + '</div></section>' +
    '<button class="btn btn-primary btn-big" id="front-past">+ Ajouter un front passé</button>' +
    (fronts.length ? '<div class="list">' + fronts.map(frontRowHtml).join('') + '</div>'
      : emptyHtml('🗓️', 'Aucun front noté', 'Note qui front depuis l’accueil, ou ajoute un front passé.'));
  bindPlusBack();
  $('#cal-prev').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); render(); };
  $('#cal-next').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); render(); };
  $('#front-past').onclick = () => editFront(null);
  $$('[data-edit-front]').forEach((b) => { b.onclick = () => editFront(S.fronts.find((f) => f.id === b.dataset.editFront)); });
  $$('[data-del-front]').forEach((b) => { b.onclick = () => crudDelete('fronts', b.dataset.delFront, 'ce front'); });
}
function statsData(from, to) {
  const perMember = {};
  let total = 0, sessions = 0, longest = 0;
  const perDay = {};
  S.fronts.forEach((f) => {
    const start = Math.max(new Date(f.start).getTime(), from);
    const end = Math.min(f.end ? new Date(f.end).getTime() : Date.now(), to);
    if (end <= start) return;
    sessions++;
    longest = Math.max(longest, end - start);
    const dayKey = new Date(start).toISOString().slice(0, 10);
    perDay[dayKey] = (perDay[dayKey] || 0) + (end - start);
    (f.entries || []).forEach((e) => {
      if (!perMember[e.memberId]) perMember[e.memberId] = { ms: 0, count: 0 };
      perMember[e.memberId].ms += end - start;
      perMember[e.memberId].count++;
      total += end - start;
    });
  });
  return { perMember, total, sessions, longest, perDay };
}
function viewStats() {
  const now = Date.now();
  let from = now - 7 * 86400000, to = now;
  if (statsRange.kind === '30') from = now - 30 * 86400000;
  if (statsRange.kind === 'custom' && statsRange.from && statsRange.to) {
    from = new Date(statsRange.from).getTime();
    to = new Date(statsRange.to).getTime() + 86400000;
  }
  const st = statsData(from, to);
  const ranking = Object.entries(st.perMember).sort((a, b) => b[1].ms - a[1].ms);
  const maxMs = ranking.length ? ranking[0][1].ms : 1;
  const days = Object.entries(st.perDay).sort();
  const maxDay = days.length ? Math.max.apply(null, days.map((d) => d[1])) : 1;
  $('#screen').innerHTML = plusBack('Statistiques', 'Le temps de front, en douceur, sans jugement.') +
    '<div class="segmented">' +
    [['7', '7 jours'], ['30', '30 jours'], ['custom', 'Dates au choix']].map(([k, l]) =>
      '<button data-range="' + k + '" aria-pressed="' + (statsRange.kind === k) + '">' + l + '</button>').join('') + '</div>' +
    (statsRange.kind === 'custom'
      ? '<div class="card"><label class="field"><span>Du</span><input type="date" id="stats-from" value="' + esc(statsRange.from) + '"></label>' +
        '<label class="field"><span>Au</span><input type="date" id="stats-to" value="' + esc(statsRange.to) + '"></label>' +
        '<button class="btn btn-primary btn-big" id="stats-apply">Voir cette période</button></div>' : '') +
    '<div class="grid">' +
    '<section class="card center"><h2>' + esc(durationText(st.total)) + '</h2><p class="muted">Temps de front total</p></section>' +
    '<section class="card center"><h2>' + st.sessions + '</h2><p class="muted">Sessions de front</p></section>' +
    '<section class="card center"><h2>' + esc(st.sessions ? durationText(st.total / Math.max(1, ranking.reduce((a, r) => a + r[1].count, 0))) : '—') +
    '</h2><p class="muted">Durée moyenne par présence</p></section>' +
    '<section class="card center"><h2>' + esc(durationText(st.longest)) + '</h2><p class="muted">Plus long front</p></section></div>' +
    '<section class="card"><h2>Qui fronte le plus</h2>' +
    (ranking.length ? ranking.map(([id, v]) => {
      const m = memberById(id);
      return '<div class="row" style="margin:.7rem 0">' + avatarHtml(m, 48) +
        '<div class="grow"><strong>' + esc(memberName(id)) + '</strong> · ' + esc(durationText(v.ms)) +
        ' · ' + v.count + ' fois<div class="progress"><i style="width:' +
        Math.round((v.ms / maxMs) * 100) + '%"></i></div></div></div>';
    }).join('') : '<p class="muted">Aucun front sur cette période.</p>') + '</section>' +
    '<section class="card"><h2>Par jour</h2>' +
    (days.length ? days.map(([day, ms]) =>
      '<div class="row" style="margin:.45rem 0"><span style="min-width:110px">' +
      esc(fmtDate(day, { day: 'numeric', month: 'short' })) + '</span><div class="grow progress"><i style="width:' +
      Math.round((ms / maxDay) * 100) + '%"></i></div><span>' + esc(durationText(ms)) + '</span></div>').join('')
      : '<p class="muted">Rien à montrer pour cette période.</p>') + '</section>';
  bindPlusBack();
  $$('[data-range]').forEach((b) => { b.onclick = () => { statsRange.kind = b.dataset.range; render(); }; });
  const apply = $('#stats-apply');
  if (apply) apply.onclick = () => {
    statsRange.from = $('#stats-from').value;
    statsRange.to = $('#stats-to').value;
    render();
  };
}
function viewRecap() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const st = statsData(from, Date.now());
  const ranking = Object.entries(st.perMember).sort((a, b) => b[1].ms - a[1].ms);
  const inMonth = (arr, key) => arr.filter((x) => new Date(x[key || 'createdAt']).getTime() >= from).length;
  $('#screen').innerHTML = plusBack('Récap du mois',
    now.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) + ', uniquement depuis tes vraies données.') +
    '<section class="card center"><p class="noel-scene" aria-hidden="true">🌙 🌸 ⭐</p>' +
    '<h2>' + st.sessions + ' session(s) de front</h2>' +
    '<p>Temps de front total : <strong>' + esc(durationText(st.total)) + '</strong></p>' +
    (ranking.length ? '<p>Alter le plus présent : <strong>' + esc(memberName(ranking[0][0])) + '</strong> (' +
      esc(durationText(ranking[0][1].ms)) + ')</p>' : '<p class="muted">Aucun front noté ce mois-ci.</p>') +
    '<p>' + inMonth(S.journal) + ' entrée(s) de journal · ' + inMonth(S.notes) + ' note(s) · ' +
    inMonth(S.chat) + ' message(s) · ' + inMonth(S.thoughts) + ' pensée(s) · ' +
    inMonth(S.polls) + ' sondage(s)</p></section>';
  bindPlusBack();
}
function viewPolls() {
  const isClosed = (p) => !!p.closed || !!(p.deadline && new Date(p.deadline).getTime() <= Date.now());
  const open = S.polls.filter((p) => !isClosed(p));
  const closed = S.polls.filter((p) => isClosed(p));
  function pollHtml(p) {
    const counts = {};
    (p.votes || []).forEach((v) => (v.optionIds || []).forEach((oid) => { counts[oid] = (counts[oid] || 0) + 1; }));
    return '<article class="card"><h3>' + esc(p.question) + '</h3>' +
      '<p class="muted">' + (p.multiple ? 'Choix multiples' : 'Un seul choix') +
      (p.deadline ? ' · jusqu’au ' + esc(fmtDate(p.deadline)) : '') +
      (isClosed(p) ? ' · <strong>Terminé</strong>' : '') + '</p>' +
      (p.options || []).map((o) =>
        '<div class="row" style="margin:.4rem 0"><span class="grow">' + esc(o.text) + '</span>' +
        '<span class="chip">' + (counts[o.id] || 0) + ' voix</span></div>').join('') +
      ((p.votes || []).length ? '<p class="small muted">Votes : ' + p.votes.map((v) =>
        esc(memberName(v.memberId)) + ' → ' + (v.optionIds || []).map((oid) => {
          const o = (p.options || []).find((x) => x.id === oid);
          return esc(o ? o.text : '?');
        }).join(', ')).join(' · ') + '</p>' : '') +
      '<div class="actions">' +
      (!isClosed(p) ? '<button class="btn btn-primary btn-small" data-vote="' + esc(p.id) + '">Voter</button>' +
        '<button class="btn btn-ghost btn-small" data-close-poll="' + esc(p.id) + '">Clôturer</button>' : '') +
      '<button class="btn btn-danger btn-small" data-del-poll="' + esc(p.id) + '">Supprimer</button></div></article>';
  }
  $('#screen').innerHTML = plusBack('Sondages', 'Décider ensemble, chaque alter a sa voix.') +
    '<button class="btn btn-primary btn-big" id="poll-new">+ Nouveau sondage</button>' +
    '<h2>Ouverts</h2>' + (open.length ? open.map(pollHtml).join('')
      : emptyHtml('🗳️', 'Aucun sondage ouvert', 'Crée un sondage pour décider ensemble.')) +
    (closed.length ? '<h2>Terminés</h2>' + closed.map(pollHtml).join('') : '');
  bindPlusBack();
  $('#poll-new').onclick = () => {
    openForm('Nouveau sondage', [
      { key: 'question', label: 'Question', required: true },
      { key: 'options', label: 'Choix (un par ligne)', type: 'lines', required: true, hint: 'Oui\nNon\nPlus tard' },
      { key: 'multiple', label: 'Choix multiples autorisés', type: 'checkbox', value: false },
      { key: 'deadline', label: 'Date limite (facultative)', type: 'datetime', value: null }
    ], (v) => {
      if (v.options.length < 2) { toast('Il faut au moins deux choix.'); return; }
      S.polls.unshift({
        id: uid(), question: v.question, multiple: !!v.multiple, deadline: v.deadline || null,
        closed: false, createdAt: nowISO(),
        options: v.options.map((text) => ({ id: uid(), text })), votes: []
      });
      touch(); render(); toast('Sondage créé.');
    });
  };
  $$('[data-vote]').forEach((b) => {
    b.onclick = () => {
      const p = S.polls.find((x) => x.id === b.dataset.vote);
      const front = currentFront();
      openModal('Voter : ' + p.question,
        '<label class="field"><span>Qui vote ?</span>' + memberSearchHtml('vote-search') +
        '<select id="vote-member">' +
        memberOptions(false).map((o) => '<option value="' + esc(o.value) + '"' +
          (front && front.entries[0] && front.entries[0].memberId === o.value ? ' selected' : '') + '>' +
          esc(o.label) + '</option>').join('') + '</select></label>' +
        (p.options || []).map((o) =>
          '<label class="check"><input type="' + (p.multiple ? 'checkbox' : 'radio') +
          '" name="vote-opt" value="' + esc(o.id) + '"> <span>' + esc(o.text) + '</span></label>').join('') +
        '<button class="btn btn-primary btn-big" id="vote-save">Enregistrer mon vote</button>',
        (root) => {
          bindMemberSelectSearch(root, '#vote-search', '#vote-member');
          $('#vote-save', root).onclick = () => {
            const memberId = $('#vote-member', root).value;
            const optionIds = $$('[name="vote-opt"]:checked', root).map((c) => c.value);
            if (!memberId || !optionIds.length) { toast('Choisis un alter et au moins un choix.'); return; }
            p.votes = (p.votes || []).filter((v) => v.memberId !== memberId);
            p.votes.push({ memberId, optionIds });
            touch(); closeModal(); render(); toast('Vote enregistré.');
          };
        });
    };
  });
  $$('[data-close-poll]').forEach((b) => {
    b.onclick = () => {
      const p = S.polls.find((x) => x.id === b.dataset.closePoll);
      p.closed = true; touch(); render(); toast('Sondage clôturé.');
    };
  });
  $$('[data-del-poll]').forEach((b) => { b.onclick = () => crudDelete('polls', b.dataset.delPoll, 'ce sondage'); });
}

/* ---------- Bloc-notes du système + Nos proches ---------- */
const KNOWLEDGE_LABELS = { sait: 'Sait', 'pas-encore': 'Ne sait pas encore', 'a-transmettre': 'À lui transmettre' };
function knowledgeSummary(note) {
  const values = Object.values(note.knowledge || {});
  const sait = values.filter((v) => v === 'sait').length;
  const trans = values.filter((v) => v === 'a-transmettre').length;
  if (!values.length) return 'Qui sait quoi : pas encore rempli';
  return sait + ' alter(s) sait/savent' + (trans ? ' · ' + trans + ' à transmettre' : '');
}
function viewBlocNotes() {
  const front = currentFront();
  const frontIds = front ? (front.entries || []).map((e) => e.memberId) : [];
  let notes = S.importantNotes.slice().sort((a, b) =>
    (b.pinned - a.pinned) || (a.archived - b.archived) ||
    (new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)));
  if (route.extra === 'transmit') {
    notes = notes.filter((n) => !n.archived &&
      frontIds.some((id) => n.knowledge && n.knowledge[id] === 'a-transmettre'));
  }
  notes = notes.filter((n) => matchesSearch([n.title, n.text, n.category].join(' ')));
  let html = plusBack('Bloc-notes du système',
    'Les trucs importants que tous les alters peuvent retrouver.') +
    '<div class="segmented"><button aria-pressed="true">📌 Infos importantes</button>' +
    '<button id="bloc-people" aria-pressed="false">Nos proches</button></div>' +
    '<p class="info">Ne note jamais de mots de passe, codes PIN ou codes secrets ici.</p>' +
    searchBar('Rechercher une info…') +
    '<button class="btn btn-primary btn-big" id="note-new">+ Nouvelle info importante</button>';
  if (route.extra === 'transmit') {
    html += '<p class="card soft">Affichage : infos à transmettre à l’alter au front. ' +
      '<button class="btn btn-ghost btn-small" id="transmit-all">Tout afficher</button></p>';
  }
  html += notes.length
    ? '<div class="list">' + notes.map((n) => {
        const person = S.people.find((p) => p.id === n.personId);
        const canKnow = frontIds.some((id) => n.knowledge && n.knowledge[id] === 'a-transmettre');
        return '<article class="card" style="border-left:10px solid ' + esc(n.color || '#f59e0b') + '">' +
          '<h3 style="margin-top:0">' + (n.pinned ? '📌 ' : '') + esc(n.title) +
          (n.archived ? ' <span class="chip warn">Archivée</span>' : '') + '</h3>' +
          '<p>' + esc(n.text || '').replace(/\n/g, '<br>') + '</p>' +
          '<p class="muted small">' + esc(n.category || 'Autre') +
          (person ? ' · Proche lié : ' + esc(person.name) : '') + '<br>' + esc(knowledgeSummary(n)) + '</p>' +
          '<div class="actions">' +
          (canKnow ? '<button class="btn btn-green btn-small" data-know="' + esc(n.id) + '">Je sais maintenant</button>' : '') +
          '<button class="btn btn-primary btn-small" data-knowledge="' + esc(n.id) + '">Qui sait quoi ?</button>' +
          '<button class="btn btn-ghost btn-small" data-edit-note="' + esc(n.id) + '">Modifier</button>' +
          '<button class="btn btn-ghost btn-small" data-archive-note="' + esc(n.id) + '">' +
          (n.archived ? 'Restaurer' : 'Archiver') + '</button>' +
          '<button class="btn btn-danger btn-small" data-del-note="' + esc(n.id) + '">Supprimer</button></div></article>';
      }).join('') + '</div>'
    : emptyHtml('📌', 'Aucune info importante pour l’instant',
        'Note ici ce que tous les alters doivent pouvoir retrouver : maison, santé, rendez-vous, démarches…');
  $('#screen').innerHTML = html;
  bindPlusBack(); bindSearch(render);
  $('#bloc-people').onclick = () => go('plus', 'people');
  const all = $('#transmit-all');
  if (all) all.onclick = () => go('plus', 'blocnotes');
  function editNote(note) {
    note = note || {};
    openForm(note.id ? 'Modifier l’info' : 'Nouvelle info importante', [
      { key: 'title', label: 'Titre', required: true, value: note.title || '' },
      { key: 'text', label: 'Info importante', type: 'textarea', required: true, value: note.text || '' },
      { key: 'category', label: 'Catégorie', type: 'select',
        options: ['Maison','Santé','Rendez-vous','Personnes','Démarches','À ne pas oublier','Autre']
          .map((c) => ({ value: c, label: c })), value: note.category || 'À ne pas oublier' },
      { key: 'color', label: 'Couleur', type: 'color', value: note.color || '#f59e0b' },
      { key: 'personId', label: 'Proche lié (facultatif)', type: 'select',
        options: [{ value: '', label: '— Aucun —' }].concat(
          S.people.filter((p) => !p.archived).map((p) => ({ value: p.id, label: p.name }))),
        value: note.personId || '' },
      { key: 'pinned', label: 'Épingler en haut', type: 'checkbox', value: !!note.pinned }
    ], (v) => {
      upsert('importantNotes', Object.assign({}, note, v, {
        id: note.id || uid(), personId: v.personId || null,
        knowledge: note.knowledge || {}, archived: !!note.archived
      }));
      render(); toast('Info enregistrée pour tous les alters.');
    });
  }
  $('#note-new').onclick = () => editNote(null);
  $$('[data-edit-note]').forEach((b) => { b.onclick = () => editNote(S.importantNotes.find((n) => n.id === b.dataset.editNote)); });
  $$('[data-archive-note]').forEach((b) => {
    b.onclick = () => {
      const n = S.importantNotes.find((x) => x.id === b.dataset.archiveNote);
      n.archived = !n.archived; touch(); render();
    };
  });
  $$('[data-del-note]').forEach((b) => { b.onclick = () => crudDelete('importantNotes', b.dataset.delNote, 'cette info'); });
  $$('[data-know]').forEach((b) => {
    b.onclick = () => {
      const n = S.importantNotes.find((x) => x.id === b.dataset.know);
      n.knowledge = n.knowledge || {};
      frontIds.forEach((id) => { if (n.knowledge[id] === 'a-transmettre') n.knowledge[id] = 'sait'; });
      touch(); render(); toast('Noté : tu sais maintenant.');
    };
  });
  $$('[data-knowledge]').forEach((b) => {
    b.onclick = () => {
      const n = S.importantNotes.find((x) => x.id === b.dataset.knowledge);
      n.knowledge = n.knowledge || {};
      openModal('Qui sait quoi ? — ' + n.title,
        '<p class="muted">' + esc(knowledgeSummary(n)) + '</p>' +
        memberSearchHtml('know-search') +
        S.members.filter((m) => !m.archived)
          .sort((a, b) => a.name.localeCompare(b.name, 'fr')).map((m) =>
          '<div class="presence-row" data-know-row="' +
          esc(norm(m.name + ' ' + (m.pronouns || ''))) + '"><div class="row">' + avatarHtml(m, 48) +
          '<strong class="grow">' + esc(m.name) + '</strong></div>' +
          '<label class="sr-only" for="know-' + esc(m.id) + '">État pour ' + esc(m.name) + '</label>' +
          '<select id="know-' + esc(m.id) + '" data-know-member="' + esc(m.id) +
          '" style="min-height:52px;border-radius:14px;border:2px solid var(--line);background:var(--card);padding:.5rem">' +
          Object.entries(KNOWLEDGE_LABELS).map(([v, l]) =>
            '<option value="' + v + '"' + ((n.knowledge[m.id] || 'pas-encore') === v ? ' selected' : '') + '>' + l + '</option>').join('') +
          '</select></div>').join('') +
        '<div class="actions"><button class="btn btn-green" id="know-all">Tout le monde sait</button>' +
        '<button class="btn btn-ghost" id="know-transmit">À transmettre à tous</button></div>' +
        '<button class="btn btn-primary btn-big" id="know-save">Enregistrer</button>',
        (root) => {
          bindRowSearch(root, '#know-search', 'data-know-row');
          $('#know-all', root).onclick = () => $$('[data-know-member]', root).forEach((s) => { s.value = 'sait'; });
          $('#know-transmit', root).onclick = () => $$('[data-know-member]', root).forEach((s) => { s.value = 'a-transmettre'; });
          $('#know-save', root).onclick = () => {
            $$('[data-know-member]', root).forEach((s) => { n.knowledge[s.dataset.knowMember] = s.value; });
            touch(); closeModal(); render(); toast('Qui sait quoi enregistré.');
          };
        });
    };
  });
}
const PEOPLE_LEVELS = [
  ['rien', 'Ne sait rien'], ['un-peu', 'Sait un peu'],
  ['systeme', 'Sait pour le système'], ['bien', 'Connaît bien le système']
];
function viewPeople() {
  if (route.id) return viewPerson(route.id);
  let people = S.people.slice().sort((a, b) => (a.archived - b.archived) || a.name.localeCompare(b.name, 'fr'));
  people = people.filter((p) => matchesSearch([p.name, p.relation, p.knowledgeText].join(' ')));
  let html = plusBack('Nos proches', 'Des fiches privées : ce que chaque proche sait du système. Jamais dans le profil public.') +
    '<div class="segmented"><button id="people-bloc" aria-pressed="false">📌 Infos importantes</button>' +
    '<button aria-pressed="true">Nos proches</button></div>' +
    searchBar('Rechercher un proche…') +
    '<button class="btn btn-primary btn-big" id="person-new">+ Ajouter un proche</button>';
  html += people.length
    ? '<div class="list">' + people.map((p) => {
        const level = (PEOPLE_LEVELS.find(([v]) => v === p.knowledgeLevel) || PEOPLE_LEVELS[0])[1];
        return '<article class="card"><div class="row">' +
          (p.photo ? '<img class="avatar" src="' + esc(p.photo) + '" alt="">'
            : '<span class="avatar avatar-fallback" style="background:' + esc(p.color || '#0f766e') + '">' +
              esc((p.name || '?').slice(0, 1).toUpperCase()) + '</span>') +
          '<div class="grow"><strong style="font-size:1.12rem">' + esc(p.name) + '</strong>' +
          (p.archived ? ' <span class="chip warn">Archivé</span>' : '') +
          '<br><span class="muted">' + esc(p.relation || 'Proche') + ' · ' + esc(level) +
          ' · Connaît ' + (p.knownMemberIds || []).length + ' alter(s)</span></div>' +
          '<button class="btn btn-ghost btn-small" data-open-person="' + esc(p.id) + '">Ouvrir</button></div></article>';
      }).join('') + '</div>'
    : emptyHtml('🤝', 'Aucun proche pour l’instant',
        'Ajoute une fiche pour noter ce qu’une personne sait du système et quels alters elle connaît.');
  $('#screen').innerHTML = html;
  bindPlusBack(); bindSearch(render);
  $('#people-bloc').onclick = () => go('plus', 'blocnotes');
  $('#person-new').onclick = () => editPerson(null);
  $$('[data-open-person]').forEach((b) => { b.onclick = () => go('plus', 'people', b.dataset.openPerson); });
}
function editPerson(person) {
  const p = person || {};
  openForm(person ? 'Modifier ' + p.name : 'Ajouter un proche', [
    { key: 'name', label: 'Nom du proche', required: true, value: p.name || '' },
    { key: 'relation', label: 'Lien avec le système', value: p.relation || '', hint: 'Sœur, amie, thérapeute, collègue…' },
    { key: 'photo', label: 'Photo (facultative)', type: 'image', value: p.photo || '' },
    { key: 'color', label: 'Couleur', type: 'color', value: p.color || '#0f766e' },
    { key: 'knowledgeLevel', label: 'Ce qu’il/elle sait du système', type: 'select',
      options: PEOPLE_LEVELS.map(([v, l]) => ({ value: v, label: l })), value: p.knowledgeLevel || 'rien' },
    { key: 'knowledgeText', label: 'Précisions sur ce qu’il/elle sait', type: 'textarea', value: p.knowledgeText || '' },
    { key: 'knownMemberIds', label: 'Alters qu’il/elle connaît', type: 'members', value: p.knownMemberIds || [] },
    { key: 'nameToUse', label: 'Nom à utiliser avec cette personne', value: p.nameToUse || '' },
    { key: 'doNotSay', label: 'Ce qu’il ne faut pas lui dire', type: 'textarea', value: p.doNotSay || '' },
    { key: 'helps', label: 'Ce qui aide avec elle/lui', type: 'textarea', value: p.helps || '' },
    { key: 'lastImportant', label: 'Dernière chose importante échangée', type: 'textarea', value: p.lastImportant || '' },
    { key: 'lastImportantDate', label: 'Date de cet échange', type: 'date', value: p.lastImportantDate || '' },
    { key: 'notes', label: 'Notes libres', type: 'textarea', value: p.notes || '' }
  ], (v) => {
    const item = Object.assign({}, p, v, { id: p.id || uid(), archived: !!p.archived });
    upsert('people', item);
    go('plus', 'people', item.id);
    toast('Fiche proche enregistrée.');
  });
}
function viewPerson(id) {
  const p = S.people.find((x) => x.id === id);
  if (!p) { go('plus', 'people'); return; }
  const level = (PEOPLE_LEVELS.find(([v]) => v === p.knowledgeLevel) || PEOPLE_LEVELS[0])[1];
  const linked = S.importantNotes.filter((n) => n.personId === p.id && !n.archived);
  const rows = [
    ['Lien', p.relation], ['Sait du système', level], ['Précisions', p.knowledgeText],
    ['Nom à utiliser', p.nameToUse], ['À ne pas dire', p.doNotSay], ['Ce qui aide', p.helps],
    ['Dernière chose importante', p.lastImportant +
      (p.lastImportantDate ? ' (' + fmtDate(p.lastImportantDate, { day: 'numeric', month: 'long', year: 'numeric' }) + ')' : '')],
    ['Notes', p.notes]
  ].filter(([, v]) => v);
  $('#screen').innerHTML =
    '<button class="btn btn-ghost btn-small" id="back-people">← Nos proches</button>' +
    '<div class="row wrap" style="margin-top:.8rem">' +
    (p.photo ? '<img class="avatar" style="width:92px;height:92px" src="' + esc(p.photo) + '" alt="">'
      : '<span class="avatar avatar-fallback" style="width:92px;height:92px;background:' +
        esc(p.color || '#0f766e') + '">' + esc((p.name || '?').slice(0, 1).toUpperCase()) + '</span>') +
    '<div class="grow"><h1 style="margin:0">' + esc(p.name) + '</h1>' +
    '<p class="muted">' + esc(level) + ' · Connaît ' + (p.knownMemberIds || []).length + ' alter(s)</p></div></div>' +
    '<section class="card"><dl class="kv">' +
    rows.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v).replace(/\n/g, '<br>') + '</dd>').join('') +
    '</dl>' + ((p.knownMemberIds || []).length
      ? '<h3>Alters connus</h3>' + p.knownMemberIds.map((mid) =>
          '<span class="chip">' + esc(memberName(mid)) + '</span>').join('') : '') + '</section>' +
    '<section class="card"><h2>Infos importantes liées</h2>' +
    (linked.length ? '<div class="list">' + linked.map((n) =>
        '<div><strong>' + esc(n.title) + '</strong><br><span class="muted">' + esc(knowledgeSummary(n)) + '</span></div>').join('') + '</div>'
      : '<p class="muted">Aucune info liée pour l’instant.</p>') +
    '<button class="btn btn-ghost btn-big" id="person-bloc">Ouvrir le bloc-notes</button></section>' +
    '<div class="actions"><button class="btn btn-primary" id="person-edit">Modifier</button>' +
    '<button class="btn btn-ghost" id="person-archive">' + (p.archived ? 'Restaurer' : 'Archiver') + '</button>' +
    '<button class="btn btn-danger" id="person-delete">Supprimer</button></div>';
  $('#back-people').onclick = () => go('plus', 'people');
  $('#person-bloc').onclick = () => go('plus', 'blocnotes');
  $('#person-edit').onclick = () => editPerson(p);
  $('#person-archive').onclick = () => { p.archived = !p.archived; touch(); render(); };
  $('#person-delete').onclick = () => crudDelete('people', p.id, 'la fiche de « ' + p.name + ' »', () => go('plus', 'people'));
}

/* ---------- Partage, paramètres, sécurité ---------- */
const SHARE_CATS = [
  ['front', 'Qui front'], ['alters', 'Alters'], ['journal', 'Journal'], ['notes', 'Notes'],
  ['chat', 'Chat'], ['sondages', 'Sondages'], ['inner', 'Inner']
];
const SHARE_ROLES = [['confiance', 'Personne de confiance'], ['proche', 'Ami proche'], ['ami', 'Ami']];
function viewShare() {
  const front = currentFront();
  let html = plusBack('Partage et profil public',
    'Privé par défaut. Tes amis invités regardent ton front, tes alters, ton inner et ta galerie depuis l’onglet Amis ; ici, tu prépares tes choix de partage.') +
    '<section class="card"><h2>Permissions par rôle</h2>';
  SHARE_ROLES.forEach(([role, label]) => {
    html += '<h3>' + esc(label) + '</h3>' + SHARE_CATS.map(([cat, catLabel]) =>
      '<label class="check"><input type="checkbox" data-share="' + role + ':' + cat + '"' +
      (S.settings.sharing[role] && S.settings.sharing[role][cat] ? ' checked' : '') +
      '> <span>Peut voir : ' + esc(catLabel) + '</span></label>').join('');
  });
  html += '<p class="muted small">Le bloc-notes et les fiches de proches ne sont jamais partagés.</p></section>';
  html += '<section class="card"><h2>Profil public, champ par champ</h2>' +
    [['systemName', 'Nom du système'], ['front', 'Qui front'], ['alters', 'Liste des alters'], ['description', 'Description']]
      .map(([key, label]) =>
        '<label class="check"><input type="checkbox" data-public="' + key + '"' +
        (S.settings.publicFields[key] ? ' checked' : '') + '> <span>Montrer : ' + esc(label) + '</span></label>').join('') +
    '<h3>Aperçu</h3><div class="card soft">' +
    (S.settings.publicFields.systemName
      ? '<p><strong>' + esc(S.systemName || 'Système sans nom') + '</strong></p>' : '<p class="muted">Nom du système caché</p>') +
    (S.settings.publicFields.front
      ? '<p>Front : ' + esc(front ? front.entries.map((e) => memberName(e.memberId)).join(', ') : 'personne de noté') + '</p>'
      : '<p class="muted">Front caché</p>') +
    (S.settings.publicFields.alters
      ? '<p>Alters : ' + esc(S.members.filter((m) => !m.archived).map((m) => m.name).join(', ') || 'aucun') + '</p>'
      : '<p class="muted">Alters cachés</p>') +
    '</div></section>';
  $('#screen').innerHTML = html;
  bindPlusBack();
  $$('[data-share]').forEach((c) => {
    c.onchange = () => {
      const [role, cat] = c.dataset.share.split(':');
      S.settings.sharing[role] = S.settings.sharing[role] || {};
      S.settings.sharing[role][cat] = c.checked;
      touch(); toast('Permission enregistrée.');
    };
  });
  $$('[data-public]').forEach((c) => {
    c.onchange = () => {
      S.settings.publicFields[c.dataset.public] = c.checked;
      touch(); render();
    };
  });
}
function viewSettings() {
  $('#screen').innerHTML = plusBack('Paramètres', 'Thème, accessibilité et nom du système.') +
    '<section class="card"><h2>Thème</h2><div class="segmented" role="group" aria-label="Thème">' +
    [['noel', '🎄 Noël'], ['clair', '🌸 Clair pastel'], ['nuit', '🌙 Nuit kawaii'], ['auto', 'Automatique']]
      .map(([v, l]) => '<button data-theme-choice="' + v + '" aria-pressed="' +
        (S.settings.theme === v) + '">' + l + '</button>').join('') + '</div>' +
    '<p class="muted">Ton choix est mémorisé et synchronisé avec ton compte.</p></section>' +
    '<section class="card"><h2>Accessibilité</h2><div class="segmented" role="group" aria-label="Accessibilité">' +
    [['standard', 'Standard'], ['confort', 'Confort'], ['malvoyance', 'Malvoyance']]
      .map(([v, l]) => '<button data-access-choice="' + v + '" aria-pressed="' +
        (S.settings.access === v) + '">' + l + '</button>').join('') + '</div>' +
    '<p class="muted">Confort : texte un peu plus grand. Malvoyance : très grand texte et gros boutons.</p></section>' +
    '<section class="card"><h2>Système ou pas ?</h2>' +
    '<div class="segmented" role="group" aria-label="Système ou pas">' +
    '<button data-system-choice="true" aria-pressed="' + (S.settings.isSystem === true) + '">Je suis un système</button>' +
    '<button data-system-choice="false" aria-pressed="' + (S.settings.isSystem === false) + '">Je ne suis pas un système</button></div>' +
    '<p class="muted">Changer ne supprime rien. Si tu n’es plus noté·e comme système, tes amis ne voient plus ton instantané partagé, mais tes données restent dans Identiss.</p></section>' +
    '<form id="settings-form" class="card"><h2>Système</h2>' +
    '<label class="field"><span>Nom du système (facultatif)</span>' +
    '<input type="text" id="system-name" value="' + esc(S.systemName || '') + '" placeholder="Le nom de ton système"></label>' +
    '<button class="btn btn-primary btn-big" type="submit">Enregistrer</button></form>' +
    '<div id="phone-notif-slot"></div><div id="admin-notif-slot"></div>' +
    '<section class="card"><h2>Version</h2><p>Identiss ' + APP_VERSION + ' · ' +
    (demoMode ? 'mode démo local' : 'compte synchronisé') + '</p>' +
    '<p class="muted">Données : environ ' + Math.round(stateSize() / 1024) + ' Ko.</p></section>';
  bindPlusBack();
  $$('[data-theme-choice]').forEach((b) => {
    b.onclick = () => {
      S.settings.theme = b.dataset.themeChoice;
      touch(); render(); toast('Thème enregistré.');
    };
  });
  $$('[data-access-choice]').forEach((b) => {
    b.onclick = () => {
      S.settings.access = b.dataset.accessChoice;
      touch(); render(); toast('Accessibilité enregistrée.');
    };
  });
  $$('[data-system-choice]').forEach((b) => {
    b.onclick = () => setIsSystem(b.dataset.systemChoice === 'true');
  });
  $('#settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    S.systemName = $('#system-name').value.trim();
    touch(); render(); toast('Nom du système enregistré.');
  });
  setupPhoneNotifCard();
  setupAdminNotifCard();
}

/* ---------- Notifications téléphone ----------
   Réglage par appareil, visible pour tous les comptes. L'abonnement
   existant de la créatrice continue sans réactivation. La carte des
   nouvelles inscriptions reste réservée au compte administratrice ;
   son texte contient l'adresse e-mail, choix explicite de Ginette. */
function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window &&
    'Notification' in window && !!VAPID_PUBLIC_KEY;
}
function vapidKeyBytes() {
  const pad = '='.repeat((4 - (VAPID_PUBLIC_KEY.length % 4)) % 4);
  const raw = atob((VAPID_PUBLIC_KEY + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function currentPushSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
async function pushSubscriptionSaved(endpoint) {
  const rows = await apiFetch('/rest/v1/identiss_push_subscriptions?user_id=eq.' +
    encodeURIComponent(userId()) + '&endpoint=eq.' + encodeURIComponent(endpoint) +
    '&select=id');
  return Array.isArray(rows) && rows.length > 0;
}
async function phoneNotifActive() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  try {
    const sub = await currentPushSubscription();
    return !!(sub && await pushSubscriptionSaved(sub.endpoint));
  } catch (e) { return false; }
}
function pushUnavailableHtml() {
  return isIOS() && !isStandalone()
    ? '<p>Pour recevoir les notifications sur ton iPhone, ouvre Identiss ' +
      '<strong>installée sur ton écran d’accueil</strong> (depuis Safari : ' +
      'Partager → « Sur l’écran d’accueil », iOS 16.4 ou plus récent), ' +
      'puis reviens ici. Dans Safari ou dans la fenêtre Muse, les ' +
      'notifications téléphone ne peuvent pas arriver.</p>'
    : '<p>Ce navigateur ne propose pas les notifications pour Identiss ici. ' +
      'Ouvre Identiss installée sur ton écran d’accueil, puis reviens ici.</p>';
}
async function setupPhoneNotifCard() {
  const slot = $('#phone-notif-slot');
  if (!slot) return;
  if (demoMode || !session) {
    slot.innerHTML = '<section class="card"><h2>🔔 Notifications téléphone</h2>' +
      '<p>Les notifications téléphone ont besoin du compte synchronisé.</p></section>';
    return;
  }
  async function draw(message) {
    if (!document.body.contains(slot)) return;
    let stateHtml = '';
    let buttons = '';
    if (!pushSupported()) {
      stateHtml = pushUnavailableHtml();
    } else if (Notification.permission === 'denied') {
      stateHtml = '<p>Les notifications sont <strong>refusées</strong> pour Identiss ' +
        'sur cet appareil. Pour les autoriser : Réglages de l’iPhone → ' +
        'Notifications → Identiss → Autoriser les notifications, puis reviens ici.</p>';
    } else if (await phoneNotifActive()) {
      stateHtml = '<p>✅ <strong>Activées sur cet appareil.</strong> Les notifications ' +
        'de la boîte 🔔 arriveront aussi sur ton téléphone : demandes d’amis, ' +
        'changements de front et autres nouvelles Identiss.</p>';
      buttons = '<div class="actions">' +
        '<button class="btn btn-green" id="phone-notif-test">Envoyer une notification d’essai</button>' +
        '<button class="btn btn-ghost" id="phone-notif-off">Désactiver sur cet appareil</button></div>';
    } else {
      stateHtml = '<p>Active-les pour recevoir sur ton téléphone les notifications ' +
        'de la boîte 🔔 : demandes d’amis, changements de front et autres nouvelles Identiss.</p>';
      buttons = '<button class="btn btn-primary btn-big" id="phone-notif-on">' +
        '🔔 Activer les notifications téléphone</button>';
    }
    slot.innerHTML = '<section class="card"><h2>🔔 Notifications téléphone</h2>' +
      stateHtml + buttons +
      '<p class="info" id="phone-notif-msg" ' + (message ? '' : 'hidden') + '>' +
      esc(message || '') + '</p></section>';
    const on = $('#phone-notif-on', slot);
    if (on) on.onclick = enablePhoneNotif;
    const off = $('#phone-notif-off', slot);
    if (off) off.onclick = disablePhoneNotif;
    const test = $('#phone-notif-test', slot);
    if (test) test.onclick = testPhoneNotif;
  }
  async function enablePhoneNotif() {
    markFilePickerOpened();
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        await draw('La permission n’a pas été acceptée : aucune notification ne pourra arriver sur cet appareil.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyBytes()
      });
      const json = sub.toJSON();
      let prefs = { enabled: true, notifications: true, inscriptions: true };
      try {
        const rows = await apiFetch('/rest/v1/identiss_push_subscriptions?user_id=eq.' +
          encodeURIComponent(userId()) + '&endpoint=eq.' + encodeURIComponent(sub.endpoint) +
          '&select=prefs');
        if (Array.isArray(rows) && rows[0] && rows[0].prefs) {
          prefs = Object.assign({}, rows[0].prefs, prefs);
        }
      } catch (e) { /* nouvel abonnement */ }
      await apiFetch('/rest/v1/identiss_push_subscriptions?on_conflict=user_id,endpoint', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          user_id: userId(),
          endpoint: sub.endpoint,
          p256dh: (json.keys && json.keys.p256dh) || '',
          auth: (json.keys && json.keys.auth) || '',
          prefs
        }
      });
      await draw('C’est activé sur cet appareil. Tu peux envoyer une notification d’essai pour vérifier.');
      toast('Notifications téléphone activées.');
      setupAdminNotifCard();
    } catch (e) {
      await draw('L’activation n’a pas abouti sur cet appareil. Vérifie qu’Identiss est bien installée sur ton écran d’accueil et que tu as accepté la permission, puis réessaie.');
    } finally {
      markFilePickerReturned();
    }
  }
  async function disablePhoneNotif() {
    try {
      const sub = await currentPushSubscription();
      if (sub) {
        await apiFetch('/rest/v1/identiss_push_subscriptions?user_id=eq.' +
          encodeURIComponent(userId()) + '&endpoint=eq.' +
          encodeURIComponent(sub.endpoint), { method: 'DELETE' });
        await sub.unsubscribe();
      }
      await draw('Désactivées sur cet appareil. La boîte 🔔 dans Identiss continue de recevoir tes notifications.');
      setupAdminNotifCard();
    } catch (e) {
      await draw('La désactivation n’a pas abouti. Réessaie dans un moment.');
    }
  }
  async function testPhoneNotif() {
    try {
      const sess = await ensureSession();
      const res = await fetch(SUPABASE_URL + '/functions/v1/notify-signup', {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: 'Bearer ' + sess.access_token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ test: true })
      });
      const data = await parseRes(res);
      if (res.ok && data && Number(data.sent) >= 1) {
        await draw('Notification d’essai envoyée : elle doit apparaître sur cet appareil dans quelques secondes.');
      } else {
        await draw('L’essai n’a pas pu être envoyé. Vérifie la connexion, puis réessaie.');
      }
    } catch (e) {
      await draw('L’essai n’a pas pu être envoyé. Vérifie la connexion, puis réessaie.');
    }
  }
  await draw('');
}
async function setupAdminNotifCard() {
  const slot = $('#admin-notif-slot');
  if (!slot || demoMode || !session) return;
  let isAdmin = false;
  try {
    isAdmin = await apiFetch('/rest/v1/rpc/identiss_is_admin', {
      method: 'POST', body: {}
    }) === true;
  } catch (e) { return; }
  if (!isAdmin || !document.body.contains(slot)) return;
  const active = await phoneNotifActive();
  slot.innerHTML = '<section class="card"><h2>🎉 Nouvelles inscriptions</h2>' +
    (active
      ? '<p>✅ En tant que créatrice, tu recevras aussi sur cet appareil chaque ' +
        'nouvelle inscription, avec son adresse e-mail, la date et l’heure.</p>'
      : '<p>En tant que créatrice, active les <strong>Notifications téléphone</strong> ' +
        'juste au-dessus pour recevoir chaque nouvelle inscription sur cet appareil, ' +
        'avec son adresse e-mail, la date et l’heure.</p>') +
    '</section>';
}
function viewSecurity() {
  const d = device();
  $('#screen').innerHTML = plusBack('Sécurité', 'PIN de cet appareil, Face ID / empreinte et verrouillage.') +
    '<section class="card"><h2>Compte</h2><p>' +
    (demoMode ? '🧪 Mode démo local : aucun compte pour l’instant.' : '☁ ' + esc(userEmail())) + '</p>' +
    '<div class="actions"><button class="btn btn-ghost" id="sec-lock">Verrouiller maintenant</button>' +
    (!demoMode ? '<button class="btn btn-danger" id="sec-logout">Se déconnecter</button>' : '') + '</div></section>' +
    '<section class="card"><h2>Code PIN de 8 chiffres</h2>' +
    '<p class="muted">Le PIN reste sur cet appareil, sous forme d’empreinte salée. Il n’est jamais envoyé au serveur.</p>' +
    '<button class="btn btn-primary btn-big" id="sec-pin">Changer le code PIN</button>' +
    '<label class="field"><span>Verrouillage automatique</span><select id="sec-delay">' +
    [[0, 'À chaque ouverture'], [5, 'Après 5 minutes en arrière-plan'], [15, 'Après 15 minutes en arrière-plan']]
      .map(([v, l]) => '<option value="' + v + '"' + (Number(S.settings.lockDelay) === v ? ' selected' : '') + '>' + l + '</option>').join('') +
    '</select></label></section>' +
    '<section class="card"><h2>Face ID / empreinte</h2>' +
    '<p id="bio-status" class="muted">' + (d.webauthn
      ? 'Activé sur cet appareil. Le PIN reste disponible en secours.'
      : 'Pas encore activé sur cet appareil.') + '</p>' +
    '<p class="info" id="bio-msg" hidden></p><div class="actions">' +
    '<button class="btn btn-green" id="bio-register">' + (d.webauthn ? 'Réenregistrer' : 'Activer') + ' Face ID / empreinte</button>' +
    (d.webauthn ? '<button class="btn btn-ghost" id="bio-test">Tester</button>' +
      '<button class="btn btn-danger" id="bio-remove">Retirer</button>' : '') + '</div>' +
    '<p class="small muted">La biométrie dépend du navigateur et du contexte : elle se confirme dans la PWA installée depuis Safari, en https.</p></section>';
  bindPlusBack();
  $('#sec-lock').onclick = lockNow;
  $('#sec-pin').onclick = () => renderPinSetup(false);
  $('#sec-delay').onchange = (e) => {
    S.settings.lockDelay = Number(e.target.value);
    touch(); toast('Délai de verrouillage enregistré.');
  };
  const logout = $('#sec-logout');
  if (logout) logout.onclick = () => {
    confirmModal('Se déconnecter ?', 'Tu devras te reconnecter avec ton e-mail et ton mot de passe. Tes données synchronisées restent sur ton compte.',
      'Oui, me déconnecter', async () => {
        try { await authFetch('/auth/v1/logout', { useSession: true, body: {} }); } catch (e) { /* local quand même */ }
        setSession(null);
        unlocked = false;
        renderAuth('login');
      });
  };
  $('#bio-register').onclick = async () => {
    const msg = $('#bio-msg');
    try {
      if (!(await platformAvailable())) {
        msg.textContent = 'Ce navigateur ne propose pas de vérification biométrique pour Identiss ici. Essaie dans la PWA installée depuis Safari ; ton PIN continue de fonctionner.';
        msg.hidden = false;
        return;
      }
      await registerBiometric();
      render(); toast('Face ID / empreinte activé sur cet appareil.');
    } catch (e) {
      msg.textContent = bioError(e);
      msg.hidden = false;
    }
  };
  const test = $('#bio-test');
  if (test) test.onclick = async () => {
    const msg = $('#bio-msg');
    try {
      await verifyBiometric();
      msg.textContent = 'Biométrie confirmée sur cet appareil.';
    } catch (e) {
      msg.textContent = bioError(e);
    }
    msg.hidden = false;
  };
  const remove = $('#bio-remove');
  if (remove) remove.onclick = () => {
    const dev = device();
    delete dev.webauthn;
    saveJSON(LS.device, dev);
    render(); toast('Biométrie retirée de cet appareil.');
  };
}

/* ---------- Export / Import ---------- */
function viewTransfer() {
  $('#screen').innerHTML = plusBack('Export et import',
    'Sauvegarde Identiss, ou reprends tes données Simply Plural / PluralSpace.') +
    '<section class="card"><h2>Exporter</h2>' +
    '<p>Un fichier JSON avec alters, front, inner, journal, chat, sondages, bloc-notes, proches et galerie. ' +
    'Sans compte, sans PIN, sans secret.</p>' +
    '<button class="btn btn-primary btn-big" id="export-btn">Exporter identiss-export.json</button></section>' +
    '<section class="card"><h2>Importer</h2>' +
    '<p>Choisis un fichier : export Identiss (.json), export Simply Plural (.json), ' +
    'ou export PluralSpace (.zip tel quel, ancien ou actuel, ou .json seul). ' +
    'Aucun mot de passe ni jeton demandé. Tu verras un aperçu avant tout import.</p>' +
    '<label class="field"><span>Fichier à importer</span>' +
    '<input type="file" id="import-file" accept=".json,.zip,application/json,application/zip"></label>' +
    '<p class="error" id="import-error" role="alert" hidden></p>' +
    '<div id="import-preview"></div></section>';
  bindPlusBack();
  $('#export-btn').onclick = () => {
    const payload = {
      app: 'Identiss', format: 'identiss-export', version: 1,
      exportedAt: nowISO(), state: S
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'identiss-export.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Export téléchargé. Garde-le en lieu sûr.');
  };
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    const err = $('#import-error');
    err.hidden = true;
    $('#import-preview').innerHTML = '';
    if (!file) return;
    if (!window.IdentissImport || !IdentissImport.parseImportFile) {
      err.textContent = 'Le module d’import n’est pas chargé. Recharge la page.';
      err.hidden = false;
      return;
    }
    try {
      const parsed = await IdentissImport.parseImportFile(file);
      showImportPreview(parsed);
    } catch (ex) {
      err.textContent = ex.message || 'Ce fichier n’a pas pu être lu comme un export Identiss, Simply Plural ou PluralSpace.';
      err.hidden = false;
    }
  });
}
function countsHtml(counts) {
  const labels = {
    alters: 'Alters', photos: 'Photos', bannieres: 'Bannières', fronts: 'Fronts / historique',
    groupes: 'Groupes', liens: 'Liens', journal: 'Journal', notes: 'Notes', chat: 'Chat',
    sondages: 'Sondages', pensees: 'Pensées', lieux: 'Lieux de l’inner',
    infosImportantes: 'Infos importantes', proches: 'Proches', galerie: 'Dessins de la galerie'
  };
  return '<dl class="kv">' + Object.entries(labels)
    .filter(([k]) => counts && counts[k])
    .map(([k, l]) => '<dt>' + l + '</dt><dd>' + counts[k] + '</dd>').join('') + '</dl>';
}
function showImportPreview(parsed) {
  const box = $('#import-preview');
  let chosen = parsed;
  function draw() {
    const counts = chosen.counts || (IdentissImport.countsFor ? IdentissImport.countsFor(chosen.state) : {});
    box.innerHTML = '<div class="card soft"><h3>Aperçu avant import</h3>' +
      '<p>Format reconnu : <strong>' + esc(chosen.formatLabel || chosen.format || 'Export') + '</strong>' +
      (chosen.systemName ? '<br>Système : <strong>' + esc(chosen.systemName) + '</strong>' : '') + '</p>' +
      (parsed.systems && parsed.systems.length > 1
        ? '<label class="field"><span>Système à importer</span><select id="import-system">' +
          parsed.systems.map((s, i) => '<option value="' + i + '"' +
            (s === chosen ? ' selected' : '') + '>' + esc(s.systemName || s.name || ('Système ' + (i + 1))) + '</option>').join('') +
          '</select></label>' : '') +
      countsHtml(counts) +
      '<p>📷 <strong>' + (counts.photos || 0) + ' photo(s) d’alters</strong> et <strong>' +
      (counts.bannieres || 0) + ' bannière(s)</strong> seront importées' + '. En fusion, elles compléteront les fiches déjà présentes ' +
      'sans photo, sans doublon et sans écraser tes modifications. ' +
      'Les images sont compressées automatiquement avant enregistrement pour ' +
      'que la synchronisation reste légère, même avec beaucoup d’alters.</p>' +
      ((chosen.notImported || []).length
        ? '<h3>Ce qui ne sera pas repris</h3><ul>' +
          chosen.notImported.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '') +
      '<p class="muted">Rien n’est encore importé. Ton compte, ton PIN et ton logo ne seront jamais écrasés.</p>' +
      '<div class="actions"><button class="btn btn-primary" id="import-merge">Fusionner (sans doublons)</button>' +
      '<button class="btn btn-danger" id="import-replace">Remplacer mes données</button></div>' +
      '<button class="btn btn-ghost btn-big" id="import-cancel">Annuler</button></div>';
    const select = $('#import-system', box);
    if (select) select.onchange = () => { chosen = parsed.systems[Number(select.value)]; draw(); };
    $('#import-cancel', box).onclick = () => { box.innerHTML = ''; };
    $('#import-merge', box).onclick = () => applyImport(chosen, 'merge');
    $('#import-replace', box).onclick = () => {
      confirmModal('Remplacer toutes tes données ?',
        'Tes données actuelles d’Identiss seront remplacées par ce fichier, y compris tes lieux d’inner et ton bloc-notes. ' +
        'Ton compte, ton PIN et ton logo restent. Pense à exporter une sauvegarde avant.',
        'Oui, remplacer', () => applyImport(chosen, 'replace'));
    };
  }
  draw();
}
/* Images importées : compressées comme les photos ajoutées à la main,
   mais plus petites pour les avatars (environ 190 alters : à 900 px,
   l'état synchronisé exploserait et la synchro refuserait tout).
   On réduit davantage plutôt que de perdre une image en silence. */
async function shrinkImportedImage(dataUrl, attempts, targetChars) {
  let best = '';
  for (const [dim, quality] of attempts) {
    const small = await shrinkDataUrl(dataUrl, dim, quality);
    if (small && (!best || small.length < best.length)) best = small;
    if (best && best.length <= targetChars) break;
  }
  return best;
}
async function optimizeImportedImages(state) {
  const report = { compressed: 0, failures: [], before: 0, after: 0 };
  const jobs = [];
  (state.members || []).forEach((m) => {
    if (m.photo) jobs.push({ obj: m, key: 'photo', label: 'la photo de ' + m.name,
      attempts: [[512, 0.72], [384, 0.62], [256, 0.55]], target: 70000, threshold: 45000 });
    if (m.banner) jobs.push({ obj: m, key: 'banner', label: 'la bannière de ' + m.name,
      attempts: [[900, 0.72], [720, 0.62], [540, 0.55]], target: 160000, threshold: 120000 });
  });
  (state.places || []).forEach((pl) => {
    if (pl.image) jobs.push({ obj: pl, key: 'image', label: 'l’image du lieu ' + pl.name,
      attempts: [[900, 0.72], [720, 0.62]], target: 160000, threshold: 120000 });
  });
  (state.people || []).forEach((pe) => {
    if (pe.photo) jobs.push({ obj: pe, key: 'photo', label: 'la photo de ' + pe.name,
      attempts: [[512, 0.72], [384, 0.62]], target: 70000, threshold: 45000 });
  });
  for (const job of jobs) {
    const value = String(job.obj[job.key] || '');
    if (!/^data:image\//i.test(value)) continue; // URL externe : inchangée
    report.before += value.length;
    if (value.length <= job.threshold) { report.after += value.length; continue; }
    const small = await shrinkImportedImage(value, job.attempts, job.target);
    if (small && small.length < value.length) {
      job.obj[job.key] = small;
      report.compressed++;
      report.after += small.length;
    } else {
      report.after += value.length;
      if (value.length > 650000) {
        report.failures.push('Image très lourde gardée telle quelle (compression ' +
          'impossible sur cet appareil) : ' + job.label + '.');
      }
    }
  }
  return report;
}
/* Garde-fou synchro (limite base 8 Mio, refus app à 7,5 Mio) : si l'état
   fusionné approche la limite, réduire encore les plus grosses photos
   d'alters plutôt que de laisser la synchronisation échouer. */
async function guardStateSizeAfterImport() {
  const limit = 7.2 * 1024 * 1024;
  let reduced = 0;
  if (stateSize() <= limit) return reduced;
  const candidates = [];
  S.members.forEach((m) => {
    if (m.photo && /^data:image\//i.test(m.photo)) candidates.push({ obj: m, key: 'photo' });
    if (m.banner && /^data:image\//i.test(m.banner)) candidates.push({ obj: m, key: 'banner' });
  });
  candidates.sort((a, b) => String(b.obj[b.key]).length - String(a.obj[a.key]).length);
  for (const c of candidates) {
    if (stateSize() <= limit) break;
    const current = String(c.obj[c.key]);
    if (current.length <= 30000) continue;
    const small = await shrinkImportedImage(current, [[256, 0.55], [192, 0.5]], 30000);
    if (small && small.length < current.length) { c.obj[c.key] = small; reduced++; }
  }
  return reduced;
}
async function applyImport(parsed, mode) {
  try {
    toast('Import en cours : compression des images…');
    const incoming = normalizeState(parsed.state || {});
    const imageReport = await optimizeImportedImages(incoming);
    const mergeReport = {};
    S = normalizeState(IdentissImport.mergeImport(clone(S), incoming, mode, mergeReport));
    const reducedMore = await guardStateSizeAfterImport();
    touch();
    applyAppearance();
    go('accueil');
    const lines = [];
    if (mode === 'merge') {
      lines.push('Import fusionné sans doublons.');
      if (mergeReport.altersAjoutes) lines.push(mergeReport.altersAjoutes + ' alter(s) ajouté(s).');
      if (mergeReport.photosAjoutees) lines.push('📷 ' + mergeReport.photosAjoutees + ' photo(s) importée(s) avec les nouveaux alters.');
      if (mergeReport.photosCompletees) lines.push('📷 ' + mergeReport.photosCompletees + ' fiche(s) déjà présente(s) complétée(s) avec leur photo manquante.');
      if (mergeReport.bannieresAjoutees) lines.push('🖼️ ' + mergeReport.bannieresAjoutees + ' bannière(s) importée(s).');
      if (mergeReport.bannieresCompletees) lines.push('🖼️ ' + mergeReport.bannieresCompletees + ' bannière(s) manquante(s) complétée(s).');
      if (!mergeReport.photosAjoutees && !mergeReport.photosCompletees) {
        lines.push('Aucune nouvelle photo d’alter dans ce fichier (ou fiches déjà pourvues).');
      }
    } else {
      lines.push('Import terminé : données remplacées.');
      lines.push('📷 ' + (mergeReport.photosAjoutees || 0) + ' photo(s) et ' +
        (mergeReport.bannieresAjoutees || 0) + ' bannière(s) importées.');
    }
    if (imageReport.compressed) {
      lines.push(imageReport.compressed + ' image(s) compressée(s) pour garder ' +
        'la synchronisation légère.');
    }
    if (reducedMore) {
      lines.push(reducedMore + ' image(s) réduite(s) davantage : tes données ' +
        'approchaient la limite de synchronisation.');
    }
    if (stateSize() > 7.5 * 1024 * 1024) {
      lines.push('⚠️ Tes données restent très lourdes pour la synchronisation : ' +
        'exporte une sauvegarde dans Plus > Export et import.');
    }
    imageReport.failures.forEach((f) => lines.push('⚠️ ' + f));
    openModal('Import terminé 🌸',
      lines.map((l) => '<p>' + esc(l) + '</p>').join('') +
      '<button class="btn btn-primary btn-big" id="import-report-ok">Voir mes alters</button>',
      (root) => {
        $('#import-report-ok', root).onclick = () => { closeModal(); go('alters'); };
      });
  } catch (e) {
    toast(e.message || 'Import impossible pour l’instant.');
  }
}

/* ---------- Démarrage ---------- */
function renderPasswordReset() {
  unlocked = false;
  $('#topbar').hidden = true; $('#tabbar').hidden = true;
  $('#screen').innerHTML = heroHtml('Choisis un nouveau mot de passe pour ton compte Identiss.') +
    '<form id="reset-form" class="card" novalidate>' +
    '<label class="field"><span>Nouveau mot de passe (8 caractères minimum)</span>' +
    '<input type="password" id="reset-pw" autocomplete="new-password" required></label>' +
    '<label class="field"><span>Confirme le nouveau mot de passe</span>' +
    '<input type="password" id="reset-pw2" autocomplete="new-password" required></label>' +
    '<p class="error" id="reset-error" role="alert" hidden></p>' +
    '<button class="btn btn-primary btn-big" type="submit">Enregistrer le nouveau mot de passe</button></form>';
  $('#reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#reset-pw').value;
    const err = $('#reset-error');
    err.hidden = true;
    try {
      if (pw.length < 8) throw new Error('Choisis un mot de passe d’au moins 8 caractères.');
      if (pw !== $('#reset-pw2').value) throw new Error('Les deux mots de passe ne sont pas identiques.');
      await authFetch('/auth/v1/user', { method: 'PUT', useSession: true, body: { password: pw } });
      toast('Mot de passe mis à jour.');
      await afterLogin();
    } catch (ex) {
      err.textContent = ex.message || 'Impossible de changer le mot de passe pour l’instant.';
      err.hidden = false;
    }
  });
}
async function handleAuthHash() {
  const params = new URLSearchParams(
    location.hash && location.hash.length > 1 ? location.hash.slice(1) : '');
  const searchParams = new URLSearchParams(location.search || '');
  const accessToken = params.get('access_token');
  if (!accessToken) {
    /* Lien de confirmation déjà utilisé ou expiré : le serveur renvoie
       ici avec une erreur dans l'adresse. On accueille la personne sur
       l'écran de connexion avec une explication, jamais une page 404. */
    const authError = params.get('error_code') || params.get('error') ||
      searchParams.get('error_code') || searchParams.get('error');
    if (!authError) return false;
    history.replaceState(null, '', location.pathname);
    renderAuth('login');
    const info = $('#auth-info');
    if (info) {
      info.textContent = 'Ce lien de confirmation a déjà été utilisé ou a expiré. ' +
        'Si ton compte est déjà créé, connecte-toi simplement ci-dessous. ' +
        'Sinon, crée ton compte ou utilise « Mot de passe oublié ? » pour recevoir un nouveau lien.';
      info.hidden = false;
    }
    return true;
  }
  const type = params.get('type') || '';
  setSession({
    access_token: accessToken,
    refresh_token: params.get('refresh_token'),
    expires_at: Number(params.get('expires_at')) ||
      (Math.floor(Date.now() / 1000) + Number(params.get('expires_in') || 3600)),
    user: null
  });
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const user = await authFetch('/auth/v1/user', { method: 'GET', useSession: true });
    if (session) { session.user = user; setSession(session); }
  } catch (e) { /* la session sera vérifiée à la synchro */ }
  if (type === 'recovery') {
    renderPasswordReset();
    return true;
  }
  await afterLogin();
  return true;
}
async function init() {
  try {
    const amiCode = new URLSearchParams(location.search).get('ami');
    if (amiCode) {
      pendingFriendCode = amiCode.trim().toUpperCase();
      localStorage.setItem('identiss-ami-code', pendingFriendCode);
      history.replaceState(null, '', location.pathname + location.hash);
    }
  } catch (e) { /* lien sans code */ }
  loadCache();
  applyAppearance();
  setupInstall();
  registerSW();
  if (demoMode) {
    renderDemoEntry();
    return;
  }
  if (await handleAuthHash()) return;
  const sess = await ensureSession();
  if (!sess) {
    renderAuth('login');
    return;
  }
  try {
    await loadRemote();
  } catch (e) {
    renderAuth('login');
    return;
  }
  applyAppearance();
  if (!hasPin()) renderPinSetup(true);
  else renderLock();
}
document.addEventListener('DOMContentLoaded', init);
