/* SHIVAM PIXA — Cloud Sync (Google Drive)
   ------------------------------------------------------------------
   v3.31.0 — the Cloud Sync dialog is minimal now: the signed-in account,
   one status line and a single button (Sign in when signed out, Sign Out
   when signed in). The toolbar chip turns green when everything is synced
   and then hides itself — it comes back only for "Sign in" or an error.
   v3.7.0 — optional, 100% background Google Drive sync.
   v3.8.0 — adopts photos that other apps upload straight into the
   "SHIVAM PIXA" Drive folder (e.g. an auto-upload app on the phone),
   so camera photos can reach every PC without touching PIXA.
   v3.9.0 — sign-in failures are now impossible to miss: the exact reason
   stays visible inside the Cloud dialog (the old toast vanished after a
   few seconds), cryptic Google error codes are translated into plain
   sentences with the fix, and a diagnostics block shows the site origin,
   the origin check and the client ID in use.
   v3.9.1 — the dialog now updates LIVE the moment the status changes
   (it kept showing a stale line while a failed popup sat behind the
   dialog), and a failed sign-in re-opens the dialog so the plain-language
   reason is on screen even on phones, where no hover tooltip exists.
   v3.10.1 — Google's "Access blocked (Error 403: access_denied)" page is
   now explained inside the app instead of a generic "window closed": the
   message tells the owner exactly where to add the account as a test user
   or to publish the app to Production (OAuth consent screen → Audience).
   v3.14.1 — the "login completes but the chip goes red" case is diagnosed
   in-app now: a broken Cloud project (Drive API switched off, blocked
   origin) is caught the moment you sign in, the Cloud dialog shows the
   exact reason in plain English, and a one-click "Enable Drive API" button
   opens the right Google Cloud Console page. Every failed Drive response
   is translated (rate limit, permission, session expired, Google outage).
   v3.27.0 — TRUE TWO-PC LIVE SYNC. Fixes for "doosre PC me sync nahi aata":
   • One unreadable / unuploadable photo used to KILL the whole upload
     cycle (the manifest was only written at the very end) — so nothing
     (new photos, edits, deletions) ever reached the other PC. Every photo
     is tried independently now; failures retry at the next cycle while
     everything else still syncs.
   • The manifest is re-pulled and MERGED right before it is written, so a
     slow upload on this PC can no longer roll back what the other PC just
     pushed (new photos + deletions survive).
   • Poll 25 s → 12 s + pull on window focus, and arrivals now SHOW:
     "Cloud sync — 2 new, 1 updated from your other PC".
   • Renames / folder changes made inside PIXA follow the manifest
     (photos that live on the other PC's disk keep their local name).
   v3.29.0 — WHY THE OTHER PC STILL SHOWED THE OLD PHOTO, fixed:
   • THE display bug: a photo imported from a folder on BOTH PCs kept
     showing its own DISK bytes on the second PC even after the first PC
     edited and uploaded it — the grid re-read the stale disk file every
     time, so sync "worked" but nothing ever LOOKED synced. Such photos
     now carry a remoteEdit flag and read from the cloud copy until this
     PC saves its own edit (getFile honours it via PixsaCloud.prefersCloud).
   • Sessions died overnight: the Google token lasts ~1 h and the renew
     timer only ran while the window was visible. Now the poll itself
     silently renews an expired session, the renew timer runs even
     backgrounded, and a PC reopened the next morning reconnects without
     any click (boot-time silent renew for PCs that signed in before).
   • An open editor used to PAUSE all uploads indefinitely — with the
     editor (the normal way to work) open on both PCs nothing was ever
     backed up. Uploads now yield a moment and continue in background.
   • Timestamps now come from GOOGLE's server clock (createdTime /
     modifiedTime) instead of each PC's own clock — two PCs with slightly
     different clock settings can no longer miss each other's edits.
   • The Cloud dialog now shows a Two-PC sync block: this PC's version,
     last sync time, photos in cloud, waiting-to-upload count and a
     Check-for-Updates button — because the #1 real-world cause remains
     one PC still running an older version.
   v3.30.1 — PIXA SHARE (the phone app): photos sent from the
     phone arrive here automatically at ORIGINAL quality. The phone
     uploads into the same "SHIVAM PIXA" Drive folder tagging files with
     appProperties pixa:'share' (+ a small `${name}.thumb.jpg` preview);
     adoption now accepts those tags, files them under the "PIXA SHARE"
     group, matches the preview to its full photo (fast grid) and the
     arrival toast says "received from PIXA SHARE". A phone heartbeat
     file (pixa-share-mobile.json) lets the Cloud dialog warn the minute
     the phone is signed in with a DIFFERENT Google account than this PC.
   v3.30.2 — PIXA SHARE moved OUT of this repo into its own project
     (utelinor-hub/Pixa-share → https://utelinor-hub.github.io/Pixa-share/).
     Zero code is shared with this app — the two only agree on the Drive
     protocol above. The Open button and the guide now point to the new
     address; ./share/ here is just a redirect stub for old phones.

   How it works (design goals):
   • Sign in with Google → each user gets their own private folder
     "SHIVAM PIXA" inside their own Google Drive (15 GB free).
   • Everything runs in the background: editing never waits for the
     network. The sync queue yields between every step and pauses
     while the editor is open.
   • Editing a photo OVERWRITES the same Drive file (one photo stays
     one photo — no duplicate copies, last save wins).
   • Deleting a photo in PIXA also trashes it in Google Drive and on
     every other PC at the next pull.
   • Photos added on one PC appear on the other PCs at the next poll
     (every 12 s, on tab focus, and right after a push).
   • First sync downloads small thumbnails first — the grid appears
     fast. Full-size photos are fetched only when actually needed
     (edit / export / tray) and cached in IndexedDB after that.
   • Status chip (top right): red = sync off/error, spinning circle =
     syncing now, green = everything synced.

   UI language: English only (project rule). */

(() => {
  'use strict';
  const P = window.Pixsa;
  if (!P) return;
  const { state, toast, idbGet, idbSet, idbDel, idbGetAll, getFile, invalidateThumb,
          applyFilter, buildTree, setStatus, clamp } = P;

  const DRIVE = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  /* v3.37.0: FULL Drive scope with an automatic fallback — pairs with
     Pixa Share v1.6.0. The old per-file scope (drive.file) only shows an
     app the files IT created: the user's own pinned folder was invisible
     to BOTH apps, so the pin 404'd and photos went to a different
     auto-created folder. Sign-in now asks for full Drive first; if
     Google refuses (unverified app), the tier drops to drive.file and
     everything behaves exactly like before — never worse. */
  const SCOPE_FULL = 'https://www.googleapis.com/auth/drive';
  const SCOPE_BASIC = 'https://www.googleapis.com/auth/drive.file';
  let scopeTier = 0;
  try { scopeTier = Number(localStorage.getItem('pixsa.scopeT') || 0) || 0; } catch (e) {}
  const SCOPE = () => (scopeTier === 0 ? SCOPE_FULL : SCOPE_BASIC);
  /* v3.38.0: undo the v3.37.0 silent downgrade ONCE — the silent renew
     (prompt 'none') always fails for a scope the user never granted, and
     v3.37.0 treated that failure as "Google refused" and downgraded the
     tier by itself. The user's own folder then stayed invisible and photos
     kept landing in an auto-created folder. The reset re-asks the full
     scope at the next sign-in; a real refusal is now VISIBLE in the dialog
     ("Grant full Drive access" button) instead of a silent downgrade. */
  const scopeResetOnce = () => {
    if (scopeTier !== 1) return false;
    let first = false;
    try { first = !localStorage.getItem('pixsa.scopeUp1'); localStorage.setItem('pixsa.scopeUp1', '1'); } catch (e) { return false; }
    if (!first) return false;
    scopeTier = 0;
    try { localStorage.removeItem('pixsa.scopeT'); } catch (e) {}
    return true;
  };
  const FOLDER_NAME = 'SHIVAM PIXA';
  /* v3.36.0: the Drive folder is PINNED by id — the exact folder the user
     chose on Drive. Phone uploads and PC pickup read ONE place; a name
     search can never drift onto a second "SHIVAM PIXA" again. */
  const PINNED_FOLDER = '1Y7GLNDWE3UHe0oxqLyd9n7hgpDiB-keV';
  const MANIFEST_NAME = 'pixa-manifest.json';
  const HEARTBEAT_NAME = 'pixa-share-mobile.json';   /* v3.35.0: named constant (was an inline literal) */
  /* v3.27.0: 25 s → 12 s — the other PC's new photos / edits / collages
     land within seconds of the next focus, not half a minute later.
     v3.30.4: plus a LIGHT arrival probe every 3 s — a tiny id-only Drive
     query that notices phone uploads (PIXA SHARE) the moment they land
     and triggers a full pull right away, so photos appear on screen as
     soon as they arrive instead of at the next 12 s tick. */
  const POLL_MS = 12000;
  const PROBE_MS = 3000;
  const GIS_SRC = 'https://accounts.google.com/gsi/client';

  /* Built-in OAuth Client ID (created by Shivam in Google Cloud Console for
     https://utelinor-hub.github.io). A browser-app Client ID is public by
     design — data safety comes from the authorized-origin list in the Google
     Cloud Console plus the user's own Google consent screen. */
  const DEFAULT_CLIENT_ID = '941573311970-4as3d63hd7kph89olmam7k725jinu22h.apps.googleusercontent.com';

  /* Origins authorized for the BUILT-IN Client ID in the Google Cloud Console.
     If the app runs anywhere else (localhost, a fork, a copied file), Google
     would bounce the whole page to an error screen the moment sign-in is
     attempted — so we simply refuse to start Google auth from there. */
  const DEFAULT_ALLOWED_ORIGINS = ['https://utelinor-hub.github.io'];

  function originAllowed() {
    if (!C.cfg || !C.cfg.clientId) return true;
    if (C.cfg.clientId !== DEFAULT_CLIENT_ID) return true; /* custom ID — owner manages their own origins */
    return DEFAULT_ALLOWED_ORIGINS.includes(location.origin);
  }

  /* ---------- tiny helpers ---------- */
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
    'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const editorOpen = () => !!(window.PixsaEditor && window.PixsaEditor.isOpen && window.PixsaEditor.isOpen());
  const nowIso = () => new Date().toISOString();

  /* ---------- module state ---------- */
  const C = {
    cfg: null,            // {clientId, email}
    token: null,
    tokenExp: 0,
    tc: null,             // GIS token client
    folderId: null,
    manifestId: null,
    scopeFull: undefined, // v3.38.0: true/false once the token's granted scopes are known — false means the user's own folder is INVISIBLE to this token
    usingPin: false,      // v3.38.0: the folder in use IS the user's pinned folder
    remote: null,         // last known remote manifest
    status: 'off',        // off | setup | out | connecting | syncing | ok | err
    statusNote: '',
    timer: null,
    renewTimer: null,
    pushTimer: null,
    pushing: false,
    pulling: false,
    probeTimer: null,     // v3.30.4: fast arrival probe
    knownIds: new Set(),  // v3.30.4: file ids already seen in the Drive folder
    gisLoaded: false,
    enabled: false,
    everSignedIn: false,  // true only after a successful sign-in on this PC
    pendingAdopt: 0,
    lastPullAt: 0,        // v3.27.0: throttle for focus pulls
    lastSyncAt: 0,        // v3.29.0: shown in the Cloud dialog
    fixUrl: null          // console page that fixes the current error (button in the dialog)
  };

  const el = {
    chip: null, label: null,
    modal: null, clientId: null, email: null, line: null, diag: null, steps: null,
    btnSaveId: null, btnSign: null, btnNow: null, btnOut: null, btnFree: null,
    btnEnable: null,
    csStat: null, csVer: null, csLast: null, csCount: null, csWait: null, btnUpd: null,
    csShare: null, csShareCount: null, csSharePhone: null, btnShare: null
  };

  /* ================= IndexedDB 'cloudblobs' store (full-size cache) ================= */
  async function blobGet(pid) { return idbGet('cloudblobs', pid); }
  async function blobSet(pid, blob) { try { await idbSet('cloudblobs', pid, blob); } catch (e) {} }
  async function blobDel(pid) { try { await idbDel('cloudblobs', pid); } catch (e) {} }

  /* ================= status chip ================= */
  /* v3.31.0: the chip is now a self-hiding banner. A full green sync shows
     "Synced" for ~4 s, then the chip disappears — background pulls and
     pushes never bring it back while the account stays healthy. It returns
     only when the user must act: not signed in ("Sign in") or an error. */
  let chipHideTimer = null;
  function setStatus_(st, note) {
    C.status = st;
    C.statusNote = note || '';
    if (st === 'ok') C.fixUrl = null;   // error solved — hide the console-fix button
    if (!el.chip) return;
    el.chip.classList.remove('st-err', 'st-ok', 'st-run');
    let label = 'Cloud';
    if (st === 'setup') { label = 'Cloud setup'; el.chip.classList.add('st-err'); }
    else if (st === 'out') { label = 'Sign in'; el.chip.classList.add('st-err'); }
    else if (st === 'connecting') { label = 'Connecting'; el.chip.classList.add('st-run'); }
    else if (st === 'syncing') { label = 'Syncing'; el.chip.classList.add('st-run'); }
    else if (st === 'ok') { label = 'Synced'; el.chip.classList.add('st-ok'); }
    else if (st === 'err') { label = 'Sync off'; el.chip.classList.add('st-err'); }
    el.label.textContent = label;
    el.chip.title = 'Cloud sync (Google Drive) — ' + label + (C.statusNote ? ` — ${C.statusNote}` : '');
    /* v3.31.0 banner visibility rules: green "Synced" hides itself after
       ~4 s; errors and the Sign-in state always show it; background syncing
       never resurrects a hidden chip (no flashing on every poll) */
    if (chipHideTimer) { clearTimeout(chipHideTimer); chipHideTimer = null; }
    const chipHidden = el.chip.classList.contains('st-hide');
    if (st === 'ok') {
      if (!chipHidden) {
        chipHideTimer = setTimeout(() => {
          chipHideTimer = null;
          if (el.chip) el.chip.classList.add('st-hide');
        }, 4000);
      }
    } else if (st === 'out' || st === 'err' || st === 'setup' || st === 'connecting') {
      el.chip.classList.remove('st-hide');
    }
    /* v3.9.1: if the Cloud dialog is open, refresh its status line at the
       same moment the status changes */
    if (el.modal && !el.modal.hidden && el.line) updModal();
  }

  /* ================= kv helpers for queues/links ================= */
  const cfgGet = async () => (await idbGet('kv', 'cloud.cfg')) || null;
  const cfgSet = (v) => idbSet('kv', 'cloud.cfg', v).catch(() => {});
  const linksGet = async () => (await idbGet('kv', 'cloud.links')) || {};
  const linksSet = (v) => idbSet('kv', 'cloud.links', v).catch(() => {});
  const delQGet = async () => (await idbGet('kv', 'cloud.delQ')) || [];
  const delQSet = (v) => idbSet('kv', 'cloud.delQ', v).catch(() => {});
  const dirtyGet = async () => (await idbGet('kv', 'cloud.dirty')) || [];
  const dirtySet = (v) => idbSet('kv', 'cloud.dirty', v).catch(() => {});
  const remoteSet = (m) => idbSet('kv', 'cloud.remote', m).catch(() => {});
  const sessGet = async () => (await idbGet('kv', 'cloud.session')) || null;
  const sessSet = (v) => idbSet('kv', 'cloud.session', v).catch(() => {});

  /* ================= Google Identity Services (lazy) ================= */
  function loadGis() {
    if (C.gisLoaded) return Promise.resolve();
    if (window.google && window.google.accounts) { C.gisLoaded = true; return Promise.resolve(); }
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = GIS_SRC;
      s.async = true;
      s.onload = () => { C.gisLoaded = true; res(); };
      s.onerror = () => rej(new Error('Could not load Google sign-in (are you offline?)'));
      document.head.appendChild(s);
    });
  }

  /* v3.25.9: token storage extracted — BOTH the token-client callback AND
     askToken's per-call wrapper must store the token. Before this fix the
     wrapper only RESOLVED the promise: GIS delivers the response to the
     CURRENT callback (the wrapper), so the original callback that saved
     C.token never ran — sign-in 'succeeded' with C.token = null and every
     sync cycle then bailed silently at !hasToken(), leaving the chip on
     'Syncing…' forever with nothing actually syncing (the user's bug:
     'login page bhi aata hai bas sync hi hota rehta hai'). */
  function storeToken(resp) {
    if (resp && resp.access_token) {
      C.token = resp.access_token;
      C.tokenExp = Date.now() + Math.max(60, (Number(resp.expires_in) || 3600) - 90) * 1000;
      /* v3.38.0: remember what Google ACTUALLY granted — a token without
         the full drive scope can never see the user's own folder, and the
         dialog must say so instead of showing a green 'synced' that only
         covers the auto-created fallback folder */
      const sc = String(resp.scope || '');
      C.scopeFull = sc.split(/\s+/).indexOf('https://www.googleapis.com/auth/drive') >= 0;
      /* keep the session, so a reload never needs the Google window again.
         v3.29.0: ever=true survives the token expiring — the next boot and
         every poll tick may silently reconnect instead of demanding a
         fresh sign-in. */
      sessSet({ token: C.token, exp: C.tokenExp, email: (C.cfg && C.cfg.email) || '', ever: true, scopeFull: C.scopeFull === true });
    }
  }

  async function ensureTokenClient() {
    if (!C.cfg || !C.cfg.clientId) throw new Error('Google Client ID is missing — open Cloud Sync setup');
    await loadGis();
    /* v3.37.0: re-init whenever the scope tier changes — GIS token
       clients cannot change scope per call */
    if (!C.tc || C.tcScope !== SCOPE()) {
      C.tc = window.google.accounts.oauth2.initTokenClient({
        client_id: C.cfg.clientId,
        scope: SCOPE(),
        callback: storeToken,
        error_callback: () => { /* replaced per-call inside askToken */ }
      });
      C.tcScope = SCOPE();
    }
    return C.tc;
  }

  async function askToken(promptMode) {
    const tc = await ensureTokenClient();
    return new Promise((resolve, reject) => {
      const origC = tc.callback, origE = tc.error_callback;
      const restore = () => { tc.callback = origC; try { tc.error_callback = origE; } catch (e) {} clearTimeout(timer); };
      const timer = setTimeout(() => { restore(); reject(new Error('Google sign-in timed out — press “Sign in with Google” again and complete the window')); }, 120000);
      tc.callback = (resp) => {
        restore();
        if (resp && resp.access_token) { storeToken(resp); resolve(resp.access_token); }   /* v3.25.9: ALSO store it */
        else if (resp && resp.error) {
          /* v3.37.0: Google refused the full Drive scope — drop to the
             basic per-file scope; the NEXT sign-in press then uses it.
             (A second popup right here would be popup-blocked, so the
             user presses the button once more.)
             v3.38.0 FIX: only on an INTERACTIVE request. The silent renew
             (prompt 'none') always fails for a scope the user never
             granted — downgrading there hid Google's permission screen
             forever. A silent refusal now just fails; the dialog shows
             the 'Grant full Drive access' button instead. */
          if (resp.error === 'access_denied' && scopeTier === 0 && promptMode !== 'none') {
            scopeTier = 1;
            try { localStorage.setItem('pixsa.scopeT', '1'); } catch (e) {}
            C.tc = null;
            reject(new Error('Google blocked full Drive access — press "Sign in with Google" once more to continue'));
          } else reject(new Error(oauthErrText(resp.error)));
        }
        else reject(new Error('Sign-in was cancelled'));
      };
      tc.error_callback = (err) => {
        restore();
        reject(new Error(gisErrText(err)));
      };
      try { tc.requestAccessToken({ prompt: promptMode || '' }); }
      catch (e) { restore(); reject(e); }
    });
  }

  /* v3.9.0: translate cryptic GIS error types into plain sentences with the
     actual fix — previously the user only saw codes like “popup_closed” */
  function gisErrText(err) {
    const type = (err && err.type) || '';
    const map = {
      popup_failed_to_open: 'The Google window could not open — allow pop-ups for this site, then press “Sign in with Google” again',
      popup_closed: 'The Google window closed before sign-in finished — allow pop-ups and try again. If the window showed “Access blocked” (Error 403), the app is in Testing mode: open console.cloud.google.com → APIs & Services → OAuth consent screen → Audience and add this Google account under “Test users” (or publish the app to Production)',
      popup_closed_by_user: 'Sign-in was cancelled — the Google window was closed before it finished',
      popup_closed_by_click_away: 'The Google window closed when you clicked elsewhere — press “Sign in with Google” and complete the window',
      access_denied: 'Google blocked this account (“Access blocked — Error 403: access_denied”). The app is in Testing mode, so only pre-approved accounts may sign in. Fix: open console.cloud.google.com → APIs & Services → OAuth consent screen (Google Auth Platform) → Audience, then either add this Google account under “Test users”, or set Publishing status to “In production” — then sign in again.',
      startup_failed: 'Google sign-in could not start (browser or network issue) — reload the page and try again'
    };
    if (type === 'access_denied') C.fixUrl = CONSOLE_AUDIENCE();
    if (type && map[type]) return map[type];
    return (err && (err.message || err.type)) || 'The Google window was closed or blocked';
  }

  /* v3.10.1: OAuth-level error codes that arrive through the token callback
     (the popup redirected back with ?error=…). “access_denied” here means
     the Google 403 testing-mode block page was shown; map the common codes
     to their actual fixes instead of surfacing the raw code. */
  function oauthErrText(code) {
    const map = {
      access_denied: gisErrText({ type: 'access_denied' }),
      admin_policy_enforced: 'Your Google Workspace administrator does not allow signing in to this app — use a personal @gmail.com account',
      invalid_client: 'The Client ID saved in Cloud Sync is wrong — paste it again and press Save',
      unauthorized_client: 'This Client ID is not allowed for this site — in Google Cloud Console → Credentials, add “https://utelinor-hub.github.io/shivam-pixa” under Authorized JavaScript origins',
      redirect_uri_mismatch: 'This site is not in the Client ID\u2019s Authorized JavaScript origins — fix it in Google Cloud Console → Credentials',
      org_internal: 'This Client ID only allows accounts inside its organization — create a new OAuth Client ID with User type “External”'
    };
    return map[code] || ('Google sign-in failed (' + code + ') — try again, and if it repeats open the Cloud dialog diagnostics');
  }

  const hasToken = () => !!(C.token && Date.now() < C.tokenExp);

  /* v3.14.1: failed Drive responses become plain sentences with the exact
     fix. Console-fixable problems (Drive API switched off, Testing-mode 403)
     also set C.fixUrl — the Cloud dialog then shows a one-click button that
     opens the right Google Cloud Console page. */
  const PROJECT_ID = DEFAULT_CLIENT_ID.split('-')[0] || '';
  const CONSOLE_ENABLE = (p) => `https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=${p || PROJECT_ID}`;
  const CONSOLE_AUDIENCE = (p) => `https://console.cloud.google.com/auth/audience?project=${p || PROJECT_ID}`;

  async function driveErrText(r) {
    C.fixUrl = null;
    let body = '', reason = '', msg = '';
    try {
      body = await r.text();
      const j = JSON.parse(body);
      const e = j.error || {};
      const er = (e.errors && e.errors[0]) || {};
      reason = er.reason || (e.details && e.details[0] && e.details[0].reason) || '';
      msg = e.message || er.message || '';
    } catch (err) { /* non-JSON body */ }
    const all = (reason + ' ' + msg + ' ' + body).toLowerCase();
    if (r.status === 403 &&
        (all.includes('accessnotconfigured') || all.includes('has not been used') ||
         all.includes('api_target_not_enabled') || all.includes('servicedisabled') ||
         all.includes('has not been enabled') || all.includes('is disabled'))) {
      const m = body.match(/project=(\d+)/);
      C.fixUrl = CONSOLE_ENABLE(m && m[1]);
      return 'Google Drive API is switched OFF in your Cloud project — press "Enable Drive API" below, then wait about 1 minute (sync restarts on its own)';
    }
    if (r.status === 403 && (all.includes('storagequota') || all.includes('storage quota') ||
        all.includes('cannotaddmoreusers') || all.includes('teamdrivefilelimit'))) {
      /* v3.35.0: MUST be checked before the rate-limit rule — 'quotaexceeded'
         is a substring of 'storageQuotaExceeded', so a FULL Drive used to be
         mislabelled as a temporary rate limit and sync retried forever. */
      return 'Google Drive STORAGE is FULL — delete unneeded files (or buy space) at drive.google.com; uploads resume by themselves once there is room';
    }
    if (all.includes('ratelimit') || all.includes('userratelimit') || all.includes('quotaexceeded') ||
        all.includes('resource_exhausted') || all.includes('dailylimit') || r.status === 429) {
      return 'Google is rate-limiting for a moment — sync will retry automatically';
    }
    if (r.status === 401) return 'Google session expired — press "Sign in with Google" to reconnect';
    if (r.status === 403) {
      C.fixUrl = CONSOLE_AUDIENCE();
      return 'Google refused this request (permission) — sign out, sign in again and tick all the checkboxes; if it repeats, open the Cloud Console with the button below';
    }
    if (r.status >= 500) return 'Google Drive had a temporary problem — sync will retry automatically';
    const short = (msg || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    return `Google Drive error (${r.status})${short ? ': ' + short : ''}`;
  }

  /* Silent token renewal — ONLY for PCs that signed in successfully before.
     A successful sign-in proves this origin is authorized in the Google Cloud
     Console, so the silent (prompt 'none') flow can never bounce the app out
     to a Google error page. First-time sign-in always needs a user click. */
  async function silentRenew() {
    if (!C.cfg || !C.everSignedIn || !originAllowed()) return null;
    try { return await askToken('none'); } catch (e) { return null; }
  }

  async function authFetch(url, opts = {}, retry = true) {
    if (!hasToken()) {
      const t = await silentRenew();
      if (!t) throw new Error('Google session expired — open the cloud chip and press “Sign in with Google”');
    }
    opts.headers = Object.assign({}, opts.headers, { Authorization: 'Bearer ' + C.token });
    let r;
    try { r = await fetch(url, opts); }
    catch (e) { throw new Error('Network error — check the internet connection'); }
    if (r.status === 401 && retry) {
      C.token = null;
      try { await askToken('none'); return authFetch(url, opts, false); } catch (e) { /* fall through */ }
    }
    return r;
  }

  /* ================= Drive primitives ================= */
  /* v3.34.0: duplicate-folder guard. The phone app and the PC can race on
     first run and each create their own "SHIVAM PIXA" folder — the two
     then never see each other's files (photos "never arrive", settings
     look reset). When more than one folder exists, pick the one that
     actually holds data: prefer the folder with the manifest inside,
     otherwise the one with the most files. Never create a new folder
     while any candidate still exists. */
  /* v3.38.0: probe the PINNED folder once — returns the EFFECTIVE folder id
     when the pin is usable for this token, null when it is not visible.
     - fields include mimeType + shortcutDetails: if the user's link is a
       Drive SHORTCUT (an alias), the real folder is the target — files
       can never list a shortcut as parent, uploads would 404 forever.
     - a trashed pin is UNTRASHED (a cleanup that only trashed it is
       healed into the very same folder). */
  /* v3.39.0: network failures now THROW so a temporary outage is never
     misreported as "your pinned folder is not visible" — only a real
     404/403 from Google (the pin is genuinely hidden from this token)
     returns null. */
  async function probePin() {
    const pr = await authFetch(`${DRIVE}/files/${PINNED_FOLDER}?fields=id,trashed,mimeType,shortcutDetails(targetId)`);
    if (!pr.ok) return null;
    const pj = await pr.json().catch(() => null);
    if (!pj || !pj.id) return null;
    let fid = PINNED_FOLDER;
    if (pj.mimeType === 'application/vnd.google-apps.shortcut') {
      const tgt = pj.shortcutDetails && pj.shortcutDetails.targetId;
      if (!tgt) return null;
      const tr = await authFetch(`${DRIVE}/files/${tgt}?fields=id,trashed`);
      if (!tr.ok) return null;
      const tj = await tr.json().catch(() => null);
      if (!tj || !tj.id) return null;
      fid = tgt;
      if (tj.trashed) { try { await authFetch(`${DRIVE}/files/${tgt}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: false }) }); } catch (e) {} }
    } else if (pj.trashed) {
      try { await authFetch(`${DRIVE}/files/${PINNED_FOLDER}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: false }) }); } catch (e) {}
    }
    return fid;
  }

  /* v3.39.0: THE PIN IS THE ONLY FOLDER. The old name-search fallback was
     the last silent wrong-folder trap left: with the per-file (basic) scope
     Google shows an app ONLY the files it created itself, so the name
     search returned just the OLD auto-created folder — or nothing, and a
     SECOND auto folder was born — while the chip stayed green and the
     phone's photos in the pinned folder were never read (the user's
     "PC kisi aur folder me dhundh raha hai"). From now on the library
     reads the pinned folder or says loudly why it cannot, and never
     searches for / creates any other folder. */
  function pinErrorMsg() {
    if (C.scopeFull === false) {
      return 'Google Drive permission is BASIC — your pinned SHIVAM PIXA folder is hidden by it. Open the cloud chip and press "Grant full Drive access" (on Google\u2019s warning choose Advanced → Allow).';
    }
    return 'Your pinned SHIVAM PIXA folder was not found on Drive with this PC\u2019s Google account (' + ((C.cfg && C.cfg.email) || 'unknown account') + '). Sign in with the SAME Google account as the phone, and check the folder still exists: https://drive.google.com/drive/folders/' + PINNED_FOLDER;
  }

  async function findFolder() {
    /* v3.39.0: the pinned folder or NOTHING — no name search, no
       auto-created fallback. A folder the phone does not write to is the
       bug, not a fallback; the exact reason is raised so the chip and the
       Cloud dialog can show it. probePin() heals a TRASHED pin and
       resolves SHORTCUTS by itself; network errors propagate unchanged.
       No throttle here: without the pin the app has NO folder at all, so
       one light files.get per cycle is the price of healing within
       seconds of the user granting the permission / restoring the
       folder (the 2-minute throttle below only guards the adoption of a
       cached non-pin folder, which no longer exists in practice). */
    lastPinProbe = Date.now();
    const fid = await probePin();
    if (fid) { C.usingPin = true; return fid; }
    C.usingPin = false;
    throw new Error(pinErrorMsg());
  }

  async function findManifest() {
    const q = encodeURIComponent(`name = '${MANIFEST_NAME}' and trashed = false and '${C.folderId}' in parents`);
    const r = await authFetch(`${DRIVE}/files?q=${q}&fields=files(id)&pageSize=5`);
    if (!r.ok) return null;
    const j = await r.json();
    return (j.files && j.files.length) ? j.files[0].id : null;
  }

  /* ================= v3.35.0 — folder health + Drive hygiene =================
     The user's Drive grew three diseases at once:
       1. DUPLICATES — the same name uploaded again and again (lost upload
          responses, manifest losses, both PCs pushing the same photo),
          e.g. 714.jpg sitting 7 times in the folder.
       2. STRAYS — image + .thumb.jpg pairs stranded at the Drive ROOT
          where NO app ever looks (every query is '<folderId> in parents').
       3. DEAD CACHED FOLDER IDS — a folder deleted/recreated on Drive left
          both the PC and the phone uploading into a 404 forever: new
          photos never appeared anywhere in Drive.
     The helpers below fix all three at the root. */
  const CLEAN_FLAG = 'pixsa.dclean';
  const CLEAN_VER = 'v3.39';
  /* v3.36.0: light probe throttle — while the pinned folder is not visible
     the adoption probe below runs at most every 2 minutes, not on every
     12-second poll */
  let lastPinProbe = 0;

  /* Verify the cached folder id still points at a LIVE folder before any
     upload/list relies on it. A dead id (folder deleted, user cleanup,
     Drive-side hiccup) used to 404 every upload forever — now it heals
     itself by re-running the search. */
  async function ensureFolder() {
    /* v3.36.0: adopt the PINNED folder the moment it becomes visible —
       a folder id saved by an older version (or the name-search
       fallback) must not keep receiving photos after the pin exists.
       While the pinned folder is not visible the probe is throttled to
       once per 2 minutes.
       v3.38.0: the probe goes through probePin() (shortcut-aware).
       v3.39.0: when the probe proves the pin is hidden from this token,
       a cached non-pin folder is FORGOTTEN — it must not keep serving
       silently; findFolder() then raises the loud error instead. */
    if (C.folderId && C.folderId !== PINNED_FOLDER && Date.now() - lastPinProbe > 120000) {
      lastPinProbe = Date.now();
      let fid = null, probeNet = false;
      try { fid = await probePin(); } catch (e) { probeNet = true; }
      if (fid) { C.folderId = fid; C.manifestId = null; C.usingPin = true; return C.folderId; }
      C.usingPin = false;
      if (probeNet) return C.folderId;      /* network trouble: keep serving */
      /* v3.39.0: the pin is definitively hidden from this token — a folder
         that is not the pin must not keep serving. Forget it and let
         findFolder() raise the loud error above. */
      C.folderId = null; C.manifestId = null;
    }
    if (C.folderId) {
      try {
        const r = await authFetch(`${DRIVE}/files/${C.folderId}?fields=id,trashed`);
        if (r.ok) {
          const j = await r.json();
          if (j && j.id && !j.trashed) return C.folderId;      /* healthy */
        } else if (r.status !== 404) {
          return C.folderId;                                   /* 403 etc: keep, don't churn */
        }
      } catch (e) { return C.folderId; }                       /* network trouble: keep */
      C.folderId = null; C.manifestId = null;                  /* dead — forget everything under it */
    }
    C.folderId = await findFolder();
    return C.folderId;
  }

  /* Newest LIVE file with this exact name inside the app folder — the
     dedupe probe. Returns null when the name is free. */
  async function findExistingFile(name) {
    if (!C.folderId) return null;
    const nm = driveEsc(name);
    const q = encodeURIComponent(`name = '${nm}' and '${C.folderId}' in parents and trashed = false`);
    const r = await authFetch(`${DRIVE}/files?q=${q}&fields=${encodeURIComponent('files(id,name,createdTime)')}&orderBy=createdTime desc&pageSize=1`);
    if (!r.ok) return null;
    const j = await r.json();
    return (j.files && j.files[0]) || null;
  }

  function driveEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }

  /* files.list with pagination — everything the hygiene pass walks. */
  async function driveList(q, fields, pages = 5) {
    const out = [];
    let tok = null;
    for (let i = 0; i < pages; i++) {
      const url = `${DRIVE}/files?q=${q}&fields=${encodeURIComponent('nextPageToken,' + fields)}&pageSize=1000` + (tok ? `&pageToken=${tok}` : '');
      const r = await authFetch(url);
      if (!r.ok) return out;
      const j = await r.json();
      out.push(...(j.files || []));
      tok = j.nextPageToken;
      if (!tok) break;
    }
    return out;
  }

  /* Runs ONCE per app version, right after a healthy sync. Puts the Drive
     side in order — all with TRASH (undoable for 30 days), never a hard
     delete:
       1. several "SHIVAM PIXA" folders -> children merge into the best one
          (manifest-holder, else the oldest), the emptied extras get trashed
       2. same-name files inside the folder -> keep the copy the manifest
          references (else the newest), trash the rest, repoint manifest
          entries that lost their file
       3. image + .thumb.jpg pairs (or pixa-tagged files) stranded at the
          Drive ROOT -> moved INTO the folder so adoption finds them */
  async function cleanDriveOnce() {
    try {
      if (!C.folderId || !hasToken()) return;
      try { if (localStorage.getItem(CLEAN_FLAG) === CLEAN_VER) return; } catch (e) {}
      let dups = 0, moved = 0, foldersGone = 0;

      /* 1 — merge duplicate "SHIVAM PIXA" folders */
      const fq = encodeURIComponent(`name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and 'root' in parents`);
      const folders = await driveList(fq, 'files(id,name,createdTime)');
      folders.sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
      if (folders.length > 1) {
        /* v3.36.0: the PINNED folder always wins the merge — extras get
           emptied into it and trashed, no matter which is older */
        let keep = folders.find((f) => f.id === PINNED_FOLDER) || folders[0];
        if (keep.id !== PINNED_FOLDER) {
          for (const f of folders) {
            const mq = encodeURIComponent(`name = '${MANIFEST_NAME}' and trashed = false and '${f.id}' in parents`);
            const mf = await driveList(mq, 'files(id)', 1);
            if (mf.length) { keep = f; break; }
          }
        }
        for (const f of folders) {
          if (f.id === keep.id) continue;
          const cq = encodeURIComponent(`'${f.id}' in parents and trashed = false`);
          const kids2 = await driveList(cq, 'files(id,name)');
          for (const k of kids2) {
            try { await authFetch(`${DRIVE}/files/${k.id}?addParents=${keep.id}&removeParents=${f.id}&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' }); moved++; } catch (e) {}
          }
          try { await authFetch(`${DRIVE}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); foldersGone++; } catch (e) {}
        }
        C.folderId = keep.id; C.manifestId = null;
      }

      /* 2 — same-name duplicates inside the folder: manifest-referenced wins, else newest */
      const m = await pullManifest().catch(() => null);
      const ref = new Set();
      if (m && Array.isArray(m.photos)) m.photos.forEach((e) => { if (e && !e.deleted) { if (e.fileId) ref.add(e.fileId); if (e.thumbId) ref.add(e.thumbId); } });
      const kq = encodeURIComponent(`'${C.folderId}' in parents and trashed = false`);
      const kids = await driveList(kq, 'files(id,name,createdTime,appProperties)');
      const byName = new Map();
      for (const f of kids) {
        const nm = f.name || '';
        if (!byName.has(nm)) byName.set(nm, []);
        byName.get(nm).push(f);
      }
      const trashedIds = new Set();
      for (const [nm, list] of byName) {
        if (list.length < 2) continue;
        if (nm === MANIFEST_NAME || nm === HEARTBEAT_NAME) {
          /* infra files: keep the NEWEST copy, never let the manifest/heartbeat
             itself be orphaned by the photo rule */
          list.sort((a, b) => String(b.createdTime || '').localeCompare(String(a.createdTime || '')));
          for (const f of list.slice(1)) {
            try { await authFetch(`${DRIVE}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); if (f.id === C.manifestId) C.manifestId = list[0].id; trashedIds.add(f.id); dups++; } catch (e) {}
          }
          continue;
        }
        list.sort((a, b) => {
          const ra = ref.has(a.id) ? 1 : 0, rb = ref.has(b.id) ? 1 : 0;
          if (ra !== rb) return rb - ra;
          return String(b.createdTime || '').localeCompare(String(a.createdTime || ''));
        });
        for (const f of list.slice(1)) {
          try { await authFetch(`${DRIVE}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); trashedIds.add(f.id); dups++; } catch (e) {}
        }
      }
      /* manifest entries that lost their file -> repoint at the survivor */
      if (dups && m && Array.isArray(m.photos)) {
        const aliveByName = new Map();
        for (const f of kids) { if (!trashedIds.has(f.id) && !aliveByName.has(f.name)) aliveByName.set(f.name, f); }
        let changed = false;
        for (const e of m.photos) {
          if (!e || e.deleted) continue;
          if (e.fileId && trashedIds.has(e.fileId)) { const nf = aliveByName.get(e.name); if (nf) { e.fileId = nf.id; changed = true; } }
          if (e.thumbId && trashedIds.has(e.thumbId)) {
            const tf = aliveByName.get(`${e.name}.thumb.jpg`);
            if (tf) { e.thumbId = tf.id; changed = true; }
          }
        }
        if (changed) { try { await pushManifest(m); } catch (e) {} }
      }

      /* 3 — app fingerprints at the Drive ROOT: move image + .thumb.jpg
         pairs (and pixa-tagged / manifest-known files) into the folder.
         Files with none of those fingerprints are NOT ours — untouched. */
      const rq = encodeURIComponent(`'root' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
      const rootFiles = await driveList(rq, 'files(id,name,mimeType,appProperties)');
      const rootByName = new Map(rootFiles.map((f) => [f.name || '', f]));
      const isImg = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
      const move = async (id, from) => {
        try { await authFetch(`${DRIVE}/files/${id}?addParents=${C.folderId}&removeParents=${from}&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' }); return true; } catch (e) { return false; }
      };
      for (const f of rootFiles) {
        const nm = f.name || '';
        if (!isImg.test(nm) || /\.thumb\.jpe?g$/i.test(nm)) continue;
        const pairThumb = rootByName.get(`${nm}.thumb.jpg`);
        const tagged = !!(f.appProperties && (f.appProperties.pixa === 'photo' || f.appProperties.pixa === 'share' || f.appProperties.pixa === 'thumb'));
        if (!pairThumb && !tagged && !ref.has(f.id)) continue;
        if (await move(f.id, 'root')) {
          moved++;
          if (pairThumb && (await move(pairThumb.id, 'root'))) moved++;
        }
      }

      try { localStorage.setItem(CLEAN_FLAG, CLEAN_VER); } catch (e) {}
      if (dups || moved || foldersGone) {
        toast(`Drive cleaned — ${dups} duplicate${dups === 1 ? '' : 's'} removed, ${moved} stray file${moved === 1 ? '' : 's'} brought into “${FOLDER_NAME}”${foldersGone ? `, ${foldersGone} extra folder${foldersGone === 1 ? '' : 's'} cleared` : ''}`, 'ok', 9000);
      }
    } catch (e) { /* hygiene is best-effort — never break sync over it */ }
  }

  function multipartBody(meta, blob) {
    /* v3.25.9: FIXED boundary. The old random boundary mismatched the
       'Content-Type: multipart/related; boundary=pixabnd' header that
       uploadNew sends explicitly — fetch lets the header win over the
       Blob's type, so Google parsed the body with the wrong boundary and
       answered 400 'Malformed multipart body' to EVERY photo upload
       (the manifest push worked because it passes no explicit header). */
    const boundary = 'pixabnd';
    const pre = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`;
    return new Blob([pre, blob, `\r\n--${boundary}--`], { type: `multipart/related; boundary=${boundary}` });
  }

  /* v3.29.0: returns {id, ct} — ct is GOOGLE'S server timestamp for the
     new file. Manifest entries are stamped with it instead of the local
     clock, so two PCs whose clocks disagree by a few minutes still agree
     on which edit is newer. */
  async function uploadNew(blob, name, appProps) {
    const body = multipartBody({ name, parents: [C.folderId], appProperties: appProps || {} }, blob);
    const r = await authFetch(`${UPLOAD}/files?uploadType=multipart&fields=id,createdTime`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=pixabnd' }, body });
    if (!r.ok) throw new Error(await driveErrText(r));
    const j = await r.json();
    return { id: j.id, ct: j.createdTime || nowIso() };
  }

  /* v3.29.0: returns Google's server modifiedTime for the updated file. */
  async function updateMedia(fileId, blob) {
    const r = await authFetch(`${UPLOAD}/files/${fileId}?uploadType=media&fields=modifiedTime`, { method: 'PATCH', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
    if (!r.ok) throw new Error(await driveErrText(r));
    try { return (await r.json()).modifiedTime || nowIso(); } catch (e) { return nowIso(); }
  }

  async function trashFiles(ids) {
    for (const id of ids) {
      if (!id) continue;
      try { await authFetch(`${DRIVE}/files/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } catch (e) {}
    }
  }

  /* ================= manifest (pull / push / merge) ================= */
  const emptyManifest = () => ({ rev: 0, updated: nowIso(), settings: {}, photos: [], collages: [] });

  async function pullManifest() {
    if (!C.manifestId) return null;
    const r = await authFetch(`${DRIVE}/files/${C.manifestId}?alt=media`);
    if (r.status === 404) {
      /* v3.34.0: the manifest file was deleted on Drive (cleanup, reset,
         new folder). Forget the dead id so the next push CREATES a fresh
         manifest instead of PATCHing a 404 forever — that silent dead-end
         made every later backup fail with nothing on screen. */
      C.manifestId = null;
      return null;
    }
    if (!r.ok) throw new Error(await driveErrText(r));
    const txt = await r.text();
    try { return JSON.parse(txt); } catch (e) { return null; }
  }

  async function pushManifest(m) {
    m.updated = nowIso();
    const body = multipartBody({ name: MANIFEST_NAME, parents: [C.folderId] }, new Blob([JSON.stringify(m)], { type: 'application/json' }));
    if (C.manifestId) {
      const r = await authFetch(`${UPLOAD}/files/${C.manifestId}?uploadType=multipart&fields=id`, { method: 'PATCH', body });
      if (r.status === 404) C.manifestId = null;   /* v3.34.0: file vanished — create a fresh one below */
      else if (!r.ok) throw new Error(await driveErrText(r));
      else {
        C.remote = m;
        await remoteSet(m);
        return;
      }
    }
    const r = await authFetch(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', body });
    if (!r.ok) throw new Error(await driveErrText(r));
    C.manifestId = (await r.json()).id;
    C.remote = m;
    await remoteSet(m);
  }

  /* thumbnails for the grid are made from the small Drive thumb file,
     so the first sync stays fast even with hundreds of photos */
  async function makeThumbBlob(blob) {
    let src;
    try { src = await createImageBitmap(blob); } catch (e) { return null; }
    const MAX = 640;
    const sc = Math.min(1, MAX / Math.max(src.width, src.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * sc));
    c.height = Math.max(1, Math.round(src.height * sc));
    const cx = c.getContext('2d');
    cx.drawImage(src, 0, 0, c.width, c.height);
    if (src.close) src.close();
    cx.globalCompositeOperation = 'destination-over';
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, c.width, c.height);
    cx.globalCompositeOperation = 'source-over';
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.75));
  }

  /* ================= collages sync (v3.41.0) =================
     A saved collage record is self-contained: layout snapshot + the result
     blob + the source photo blobs (+ optional bgBlob). One JSON file per
     collage on Drive (blobs inlined as data URLs), so the other PC reopens
     the collage even if it never had the source photos. m.collages[] mirrors
     the photos[] schema: { cid, name, fileId, size, updated, deleted? } —
     deletions follow the same last-writer-wins rule as photo edits. */
  const B64T = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  async function blobToB64(b) {
    const u8 = new Uint8Array(await new Response(b).arrayBuffer());
    let s = '';
    for (let i = 0; i < u8.length; i += 3) {
      const b0 = u8[i], b1 = u8[i + 1], b2 = u8[i + 2];
      s += B64T[b0 >> 2] + B64T[((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4)]
         + (b1 === undefined ? '=' : B64T[((b1 & 15) << 2) | ((b2 === undefined ? 0 : b2) >> 6)])
         + (b2 === undefined ? '=' : B64T[b2 & 63]);
    }
    return 'data:' + (b.type || 'application/octet-stream') + ';base64,' + s;
  }
  function b64ToBlob(u) {
    const i = u.indexOf(','), meta = u.slice(5, i), body = u.slice(i + 1).replace(/[^A-Za-z0-9+/=]/g, '');
    const clean = body.replace(/=+$/, '');
    const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
    let o = 0, acc = 0, bits = 0;
    for (let k = 0; k < clean.length; k++) {
      acc = (acc << 6) | B64T.indexOf(clean[k]); bits += 6;
      if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 0xff; }
    }
    return new Blob([out.subarray(0, o)], { type: meta.split(';')[0] || 'application/octet-stream' });
  }
  async function serializeCollage(rec) {
    const conv = async (v) => {
      if (v instanceof Blob) return await blobToB64(v);
      if (Array.isArray(v)) return await Promise.all(v.map(conv));
      if (v && typeof v === 'object') {
        const o = {};
        for (const k of Object.keys(v)) o[k] = await conv(v[k]);
        return o;
      }
      return v;
    };
    const out = {};
    for (const k of Object.keys(rec)) out[k] = await conv(rec[k]);
    return JSON.stringify(out);
  }
  async function deserializeCollage(txt) {
    const o = JSON.parse(txt);
    const conv = async (v) => {
      if (typeof v === 'string' && v.slice(0, 5) === 'data:') return b64ToBlob(v);
      if (Array.isArray(v)) return await Promise.all(v.map(conv));
      if (v && typeof v === 'object') {
        const o2 = {};
        for (const k of Object.keys(v)) o2[k] = await conv(v[k]);
        return o2;
      }
      return v;
    };
    const rec = {};
    for (const k of Object.keys(o)) rec[k] = await conv(o[k]);
    return rec;
  }
  /* push side: upload collage records that are new or edited here.
     v3.41.0: one failing collage never stops the photo backup — the record
     simply retries on the next cycle. */
  async function syncCollages(m) {
    let recs;
    try { recs = (await idbGetAll('collages')) || []; } catch (e) { return; }
    if (!m.collages) m.collages = [];
    const byCid = new Map(m.collages.map((c) => [c.cid, c]));
    for (const rec of recs) {
      if (!rec || !rec.id || !rec.blob) continue;
      const e = byCid.get(rec.id);
      if (e && (new Date(rec.ts || 0).toISOString()) <= (e.updated || '')) continue;
      try {
        const payload = new Blob([await serializeCollage(rec)], { type: 'application/json' });
        const name = rec.name || 'Collage.jpg';
        if (e && e.fileId) {
          const ct = await updateMedia(e.fileId, payload);
          e.updated = ct; e.size = payload.size; e.name = name; e.deleted = false;
        } else {
          const up = await uploadNew(payload, `pixa-collage-${rec.id}.json`, { pixa: 'collage' });
          m.collages.push({ cid: rec.id, name, fileId: up.id, size: payload.size, updated: up.ct });
        }
      } catch (err) { /* keep going — next cycle retries this collage */ }
    }
  }
  /* pull side: fetch collage records the other PC created or updated */
  async function restoreCollages(m) {
    const list = m.collages || [];
    if (!list.length) return 0;
    let recs = [];
    try { recs = (await idbGetAll('collages')) || []; } catch (e) {}
    const have = new Map(recs.filter((r) => r && r.id).map((r) => [r.id, r]));
    let restored = 0;
    for (const e of list) {
      try {
        if (!e || !e.cid) continue;
        if (e.deleted) {
          if (have.has(e.cid)) { await idbDel('collages', e.cid); if (P.removeCollageItem) P.removeCollageItem(e.cid); }
          continue;
        }
        const local = have.get(e.cid);
        if (local) {
          const lts = new Date(local.ts || 0).toISOString();
          const cts = local.__cloud ? local.__cloud.updated : '';
          if ((lts > (cts || '') ? lts : (cts || '')) >= (e.updated || '')) continue;
        }
        const r = await authFetch(`${DRIVE}/files/${e.fileId}?alt=media`);
        if (!r.ok) continue;
        const rec = await deserializeCollage(await r.text());
        if (!rec || !rec.blob) continue;
        rec.id = e.cid; rec.__cloud = { fileId: e.fileId, updated: e.updated };
        await idbSet('collages', e.cid, rec);
        if (P.addCollageItem) P.addCollageItem(rec);
        have.set(e.cid, rec);
        restored++;
      } catch (err) { /* one bad collage must not block the rest */ }
    }
    return restored;
  }

  /* ================= photo blobs (used by grid / editor / export) ================= */
  async function getBlob(pid, thumbOk) {
    let b = await blobGet(pid);
    if (b) return b;
    const e = C.remote && C.remote.photos.find((x) => x.pid === pid);
    if (!e) throw new Error('Photo not found in sync data');
    if (thumbOk && e.thumbId) {
      try {
        const r = await authFetch(`${DRIVE}/files/${e.thumbId}?alt=media`);
        if (r.ok) {
          const tb = await r.blob();
          await blobSet(pid, tb);
          return tb;
        }
      } catch (err) { /* fall through to full file */ }
    }
    const r2 = await authFetch(`${DRIVE}/files/${e.fileId}?alt=media`);
    if (!r2.ok) throw new Error('Could not download the photo (' + r2.status + ')');
    const fb = await r2.blob();
    await blobSet(pid, fb);
    return fb;
  }

  /* ================= merge remote → local grid ================= */
  const linkKey = (p) => `${p.folder || ''}//${p.name}`;

  function removeLocalCloudPhoto(p) {
    const i = state.photos.indexOf(p);
    if (i >= 0) state.photos.splice(i, 1);
    invalidateThumb(p);
    blobDel(p.cloud && p.cloud.pid);
  }

  /* v3.27.0: returns a counts object {added, edited, removed} instead of a
     boolean so the pull cycle can TELL the user what arrived (silent auto
     pulls used to change the grid without a word). */
  async function applyRemote(m, { silent } = {}) {
    if (!m) return null;
    C.remote = m;
    await remoteSet(m);
    const byPid = new Map();
    const byLink = new Map();
    state.photos.forEach((p) => {
      if (p.cloud) byPid.set(p.cloud.pid, p);
      else byLink.set(linkKey(p), p);
    });
    const n = { added: 0, edited: 0, removed: 0, renamed: 0 };
    const keep = [];
    const seen = new Set();
    for (const e of m.photos) {
      if (e.deleted) {
        const lp = byPid.get(e.pid);
        if (lp) { removeLocalCloudPhoto(lp); byPid.delete(e.pid); n.removed++; }
        continue;
      }
      seen.add(e.pid);
      const lp = byPid.get(e.pid);
      if (lp) {
        if ((e.updated || '') > (lp.cloud.updated || '')) {
          /* a newer edit exists on another PC — refresh this PC's copy */
          lp.size = e.size; lp.lastModified = e.lastModified;
          lp.cloud.fileId = e.fileId; lp.cloud.thumbId = e.thumbId; lp.cloud.updated = e.updated;
          lp.cloud.dirty = false;
          /* v3.29.0 THE DISPLAY FIX: a photo that also lives on THIS PC's
             disk would keep showing the old disk bytes forever (the disk
             file cannot be rewritten — the folder was imported read-only).
             The remoteEdit flag makes getFile serve the cloud copy instead,
             so the other PC's edit is finally VISIBLE here, until this PC
             saves its own edit (which becomes the newest truth). */
          lp.remoteEdit = true;
          invalidateThumb(lp);
          await blobDel(e.pid);
          n.edited++;
        }
        /* v3.27.0: a photo renamed / moved between folders inside PIXA on
           another PC follows the manifest — but a photo that lives on THIS
           PC's disk keeps its local name (the disk file is its truth) */
        if (!lp.handle) {
          if (e.name && e.name !== lp.name) { invalidateThumb(lp); lp.name = e.name; n.renamed++; }
          if ((e.folder || '') && (e.folder || '') !== (lp.folder || '')) { lp.folder = e.folder; n.renamed++; }
        }
        keep.push(lp);
        byPid.delete(e.pid);
        continue;
      }
      const lk = byLink.get(`${e.folder || ''}//${e.name}`);
      if (lk) {
        /* the same local photo already exists here — link it instead of
           duplicating (v3.27.0: linking is NOT an "arrival" — a fresh
           sign-in must not claim "12 new from your other PC" for photos
           that were already on this PC) */
        lk.cloud = { pid: e.pid, fileId: e.fileId, thumbId: e.thumbId, updated: e.updated };
        const links = await linksGet(); links[linkKey(lk)] = e.pid; await linksSet(links);
        keep.push(lk); byLink.delete(`${e.folder || ''}//${e.name}`);
        continue;
      }
      keep.push({
        name: e.name, size: e.size, lastModified: e.lastModified,
        handle: null, file: null, folder: e.folder || 'Google Drive',
        cloud: { pid: e.pid, fileId: e.fileId, thumbId: e.thumbId, updated: e.updated }
      });
      n.added++;
    }
    /* entries that vanished from the remote manifest were deleted on another PC */
    for (const [, lp] of byPid) { removeLocalCloudPhoto(lp); n.removed++; }
    if (n.added || n.edited || n.removed || n.renamed) {
      /* local photos first, then cloud-only photos (grid sorts them anyway) */
      const locals = state.photos.filter((p) => !p.cloud);
      state.photos = locals.concat(keep.filter((p) => p.cloud));
      buildTree(); applyFilter();
    }
    /* settings (sort / zoom) follow the newest save */
    if (m.settings && m.settings.updated) applyRemoteSettings(m.settings);
    /* v3.41.0: saved collage records from the other PC arrive here too */
    try { n.collages = (await restoreCollages(m)) || 0; } catch (e) { /* non-fatal */ }
    return n;
  }

  /* v3.33.0: the full user style (collage defaults + text font) lives in
     localStorage 'pixsa.defaults' and travels with the Google account */
  function collectUserDefaults() {
    try { return JSON.parse(localStorage.getItem('pixsa.defaults') || '{}') || {}; }
    catch (e) { return {}; }
  }

  function applyRemoteSettings(s) {
    try {
      if (s.sort && s.sort !== state.sort) {
        state.sort = s.sort;
        localStorage.setItem('pixsa.sort', s.sort);
        const sel = document.getElementById('sort');
        if (sel) sel.value = s.sort;
        applyFilter();
      }
      if (s.zoom) {
        const z = document.getElementById('zoom');
        if (z && String(s.zoom) !== z.value) { z.value = s.zoom; z.dispatchEvent(new Event('input', { bubbles: true })); }
      }
      /* v3.33.0: collage + text defaults follow the account — sign in on any
         PC and the same collage style and font appear. Signing out changes
         nothing: the local settings stay until the user changes them. */
      if (s.collage || s.text) {
        const d = collectUserDefaults();
        if (s.collage) {
          d.collage = Object.assign({}, d.collage, s.collage);
          if (s.collage.fmt) localStorage.setItem('pixsa.collageFormat', s.collage.fmt);
          localStorage.setItem('pixsa.collageOrientation', s.collage.landscape === false ? 'portrait' : 'landscape');
        }
        if (s.text) d.text = Object.assign({}, d.text, s.text);
        localStorage.setItem('pixsa.defaults', JSON.stringify(d));
        if (window.PixsaCollage && window.PixsaCollage.isOpen && window.PixsaCollage.isOpen() && window.PixsaCollage.applyUserDefaults) {
          window.PixsaCollage.applyUserDefaults();   /* refresh an open collage live */
        }
      }
    } catch (e) {}
  }

  function settingsChanged() {
    if (!C.enabled || !C.remote) return;
    const d = collectUserDefaults();
    C.remote.settings = {
      sort: state.sort,
      zoom: Number((document.getElementById('zoom') || {}).value) || undefined,
      /* v3.33.0: the whole user style travels with the account */
      collage: d.collage || undefined,
      text: d.text || undefined,
      updated: nowIso()
    };
    schedulePush(2500);
  }

  /* ================= adopt photos uploaded straight into the Drive folder =================
     v3.8.0 — the phone story: any app that auto-uploads camera photos into
     the "SHIVAM PIXA" Drive folder (Autosync, FolderSync, PhotoSync, …)
     is picked up here. The manifest only knows photos pushed by PIXA
     itself, so at every pull the folder is listed and image files PIXA
     did not file yet are adopted into the library (and into the manifest,
     so every other PC sees them at the next poll).
     v3.30.1 — files tagged pixa:'share' come from the PIXA SHARE phone
     app (original bytes + a matched .thumb.jpg preview): they land in
     the "PIXA SHARE" group with their preview linked, and the toast
     names the sender. Untagged files keep landing in
     "Phone & other uploads" like before. */
  const ADOPT_IMG = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
  async function adoptExternal(manifest) {
    if (!C.folderId || C.pushing || !manifest || !manifest.photos) return { count: 0, share: 0 };
    /* v3.34.0: list ALL children, not only mimeType image/* — phone
       browsers and camera apps sometimes upload with an empty or
       application/octet-stream type; those files used to be INVISIBLE to
       adoption forever even though they sat in the folder (the user's
       "PIXA SHARE photos never arrive on the PC" bug). The image check
       now happens on the file NAME below. */
    const q = encodeURIComponent(`'${C.folderId}' in parents and trashed = false`);
    const r = await authFetch(`${DRIVE}/files?q=${q}&fields=files(id,name,mimeType,size,createdTime,appProperties)&pageSize=1000`);
    if (!r.ok) return { count: 0, share: 0 };
    const j = await r.json();
    /* v3.30.4: feed the arrival probe — these ids are now known */
    (j.files || []).forEach((f) => { if (f.id) C.knownIds.add(f.id); });
    if (!j.files || !j.files.length) return { count: 0, share: 0 };
    const known = new Set();
    manifest.photos.forEach((e) => { known.add(e.fileId); if (e.thumbId) known.add(e.thumbId); });
    /* v3.30.1: previews uploaded by PIXA SHARE are matched to their
       full-size photo instead of being adopted as photos themselves */
    const thumbs = new Map();
    j.files.forEach((f) => {
      if (/\.thumb\.jpe?g$/i.test(f.name || '')) thumbs.set((f.name || '').replace(/\.thumb\.jpe?g$/i, ''), f.id);
    });
    /* v3.35.0: ONE NAME = ONE PHOTO. Duplicate Drive copies of a name the
       manifest already files (714.jpg x N after retries / manifest losses)
       must not become separate gallery photos — the survivor is whatever
       cleanDriveOnce kept; the rest are invisible here forever. */
    const fresh = j.files.filter((f) =>
      f.id && !known.has(f.id) &&
      ADOPT_IMG.test(f.name || '') &&
      !/\.thumb\.jpe?g$/i.test(f.name || '') &&
      !(f.appProperties && (f.appProperties.pixa === 'photo' || f.appProperties.pixa === 'thumb'))
    ).filter((f) => {
      const isShare2 = !!(f.appProperties && f.appProperties.pixa === 'share');
      const wantFolder = isShare2 ? 'PIXA SHARE' : 'Phone & other uploads';
      return !manifest.photos.some((e) => e && !e.deleted && e.name === f.name && (e.folder || '') === wantFolder);
    });
    /* v3.34.0: an image-looking file whose Drive mimeType is missing or
       generic is still a photo — remember its real type from the name */
    for (const f of fresh) {
      if (!f.mimeType || !/^image\//i.test(f.mimeType)) {
        const ext = (f.name || '').match(/\.(jpe?g|png|gif|webp|bmp|avif)$/i);
        if (ext) f.mimeType = 'image/' + ext[1].toLowerCase().replace('jpg', 'jpeg');
      }
    }
    if (!fresh.length) return { count: 0, share: 0 };
    /* v3.34.0: build the candidate entries first, then RE-PULL the manifest —
       the other PC may have adopted the very same phone files a second
       earlier. Without this, both PCs adopted the same uploads and the
       grid showed every PIXA SHARE photo twice (two entries, same name). */
    const cands = fresh.map((f) => {
      const isShare = !!(f.appProperties && f.appProperties.pixa === 'share');
      return {
        isShare,
        entry: {
          pid: uuid(),
          name: f.name,
          folder: isShare ? 'PIXA SHARE' : 'Phone & other uploads',
          type: f.mimeType || 'image/jpeg',
          size: Number(f.size) || 0,
          lastModified: Date.parse(f.createdTime) || Date.now(),
          fileId: f.id,
          thumbId: thumbs.get(f.name) || null,
          updated: f.createdTime || nowIso(),
          deleted: false,
          adopted: true
        }
      };
    });
    let m = manifest;
    try {
      /* v3.34.0: make sure a recreated manifest is discovered first — a PC
         whose manifest id just went 404 would otherwise re-pull nothing and
         adopt files the other PC already filed (duplicate grid entries). */
      if (!C.manifestId) C.manifestId = await findManifest();
      const m2 = await pullManifest();
      if (m2 && Array.isArray(m2.photos)) {
        const haveFile = new Set();
        const haveName = new Set();
        m2.photos.forEach((e) => {
          if (e && !e.deleted) { haveFile.add(e.fileId); haveName.add(`${e.folder || ''}//${e.name}`); }
        });
        const kept = cands.filter((c) => !haveFile.has(c.entry.fileId) && !haveName.has(`${c.entry.folder || ''}//${c.entry.name}`));
        if (!kept.length) {
          /* already adopted elsewhere — just show the other PC's entries */
          await applyRemote(m2, { silent: true });
          return { count: 0, share: 0 };
        }
        cands.length = 0;
        cands.push(...kept);
        m = m2;
      }
    } catch (e) { /* merge with what we pulled at cycle start */ }
    let shareCount = 0;
    for (const c of cands) {
      m.photos.push(c.entry);
      if (c.isShare) shareCount++;
    }
    m.rev = Date.now();
    await pushManifest(m);
    await applyRemote(m, { silent: true });
    return { count: cands.length, share: shareCount };
  }

  /* ================= upload queue (background, zero-lag) ================= */
  function schedulePush(ms) {
    if (!C.enabled) return;
    clearTimeout(C.pushTimer);
    C.pushTimer = setTimeout(() => { pushCycle().catch((e) => setStatus_('err', e.message)); }, ms || 3000);
  }

  /* v3.29.0: the editor no longer freezes the whole upload queue. Before
     this, keeping the editor open (the normal way to work in PIXA!) meant
     NOTHING was ever backed up — the queue waited up to 5 minutes and then
     rescheduled every 8 s for as long as the editor stayed open. Now it
     yields a few seconds and then uploads in the background anyway. */
  async function waitForIdleEditor() {
    let guard = 0;
    while (editorOpen() && guard < 3) { await sleep(1500); guard++; }
  }

  async function pushCycle() {
    if (!C.enabled || C.pushing || !hasToken()) return;
    C.pushing = true;
    try {
      await waitForIdleEditor();
      setStatus_('syncing');
      await ensureFolder();
      C.manifestId = C.manifestId || await findManifest();
      const m = (await pullManifest()) || emptyManifest();
      if (m.rev && C.remote && m.rev > C.remote.rev) await applyRemote(m, { silent: true });
      C.remote = m;
      const entries = new Map(m.photos.map((e) => [e.pid, e]));
      const links = await linksGet();

      /* 1 — deletions made in PIXA (offline-safe queue) */
      const delQ = await delQGet();
      const deletedHere = new Map();                 /* v3.27.0: pid → deletion time */
      if (delQ.length) {
        for (const pid of delQ) {
          const e = entries.get(pid);
          if (e && !e.deleted) { e.deleted = true; e.updated = nowIso(); trashFiles([e.fileId, e.thumbId]); }
          deletedHere.set(pid, nowIso());
          entries.delete(pid);
        }
        await delQSet([]);
      }

      /* 2 — re-uploads of photos edited on this PC.
         v3.27.0: one failed edit upload no longer kills the cycle — the
         pid stays queued and retries at the next cycle, while every OTHER
         edit still reaches the other PCs. */
      let dirty = await dirtyGet();
      if (dirty.length) {
        const stillDirty = [];
        for (const pid of dirty) {
          const e = entries.get(pid);
          const b = await blobGet(pid);
          if (!e && b) {
            /* v3.34.0 SELF-HEAL: the manifest lost this photo (Drive folder
               cleaned up / recreated, manifest reset…) but THIS PC still
               holds its latest bytes. Re-upload as a fresh Drive file under
               the SAME pid — before this fix the edit was silently dropped
               forever and the photo never reached the other PC again. */
            const lp = state.photos.find((x) => x.cloud && x.cloud.pid === pid);
            if (lp) {
              try {
                setStatus_('syncing', `Restoring “${lp.name}”…`);
                const up = await uploadNew(b, lp.name, { pixa: 'photo' });
                const tb = await makeThumbBlob(b);
                const thumbId = tb ? (await uploadNew(tb, `${lp.name}.thumb.jpg`, { pixa: 'thumb' })).id : null;
                entries.set(pid, {
                  pid, name: lp.name, folder: lp.folder || '', type: b.type || 'image/jpeg',
                  size: b.size, lastModified: lp.lastModified || Date.now(),
                  fileId: up.id, thumbId, updated: up.ct || nowIso(), deleted: false
                });
                lp.cloud = { pid, fileId: up.id, thumbId, updated: up.ct || nowIso() };
                lp.remoteEdit = false;
                links[linkKey(lp)] = pid;
                await linksSet(links);
              } catch (er) { stillDirty.push(pid); }
            }
          }
          if (e && b) {
            try {
              const mt = await updateMedia(e.fileId, b);   /* v3.29.0: Google's server clock */
              const tb = await makeThumbBlob(b);
              if (tb) {
                if (e.thumbId) { try { await updateMedia(e.thumbId, tb); } catch (er) { e.thumbId = (await uploadNew(tb, `${e.name}.thumb.jpg`, { pixa: 'thumb' })).id; } }
                else e.thumbId = (await uploadNew(tb, `${e.name}.thumb.jpg`, { pixa: 'thumb' })).id;
              }
              const lp = state.photos.find((x) => x.cloud && x.cloud.pid === pid);
              if (lp) { e.size = lp.size; e.lastModified = lp.lastModified; } else { e.size = b.size; }
              e.updated = mt || nowIso();
              /* v3.29.0: this PC just saved its own newer edit — the cloud
                 copy is no longer the newest truth for display */
              if (lp) { if (lp.cloud) { lp.cloud.updated = e.updated; lp.cloud.dirty = false; } lp.remoteEdit = false; }
            } catch (er) { stillDirty.push(pid); }
          }
          await sleep(30);
        }
        await dirtySet(stillDirty);
      }

      /* 3 — new local photos → upload (one by one, editor pauses the queue).
         v3.27.0 THE BIG FIX: a photo that cannot be read (folder permission
         dropped) or fails to upload is SKIPPED, not fatal. Before this fix
         ONE bad photo aborted the whole cycle — the manifest was only
         written at the very end, so NOTHING (new photos, edits, collages,
         deletions) ever reached the other PC. Failed photos are retried at
         the next cycle; everything else syncs right now. */
      let upCount = 0, skipCount = 0;
      for (const p of state.photos.slice()) {
        if (p.cloud) continue;
        /* v3.29.0: the editor-open break is GONE — uploads run while the
           user edits; only a lost Google session stops the loop */
        if (!hasToken()) break;
        const key = linkKey(p);
        /* v3.34.0: only skip when the link STILL points at a live manifest
           entry. A stale link (manifest wiped / folder recreated on Drive)
           used to make this PC believe the photo was already backed up —
           it then NEVER re-uploaded and the other PC never saw it (the
           user's "photos don't reach the other PC despite Drive" bug). */
        const lpid = links[key];
        if (lpid && entries.has(lpid)) continue;
        const twin = [...entries.values()].find((e) => !e.deleted && (e.folder || '') === (p.folder || '') && e.name === p.name);
        let pid;
        if (twin) { pid = twin.pid; }
        else {
          try {
            pid = uuid();
            setStatus_('syncing', `Backing up “${p.name}”…`);   /* v3.29.0: live progress */
            const f = await getFile(p);
            /* v3.35.0 DEDUPE — Drive me ek naam = ek hi file. Lost upload
               responses, manifest losses and both PCs pushing the same
               import used to pile up copies (the user's 714.jpg x N).
               If a live file with this name already sits in the folder,
               adopt it instead of creating another copy; the retry after
               a lost response also lands here instead of doubling. */
            let up, thumbId = null;
            const ex = await findExistingFile(p.name).catch(() => null);
            if (ex) {
              up = { id: ex.id, ct: ex.createdTime || nowIso() };
              const tex = await findExistingFile(`${p.name}.thumb.jpg`).catch(() => null);
              if (tex) thumbId = tex.id;
            } else {
              up = await uploadNew(f, p.name, { pixa: 'photo' });
              const tb = await makeThumbBlob(f);
              if (tb) thumbId = (await uploadNew(tb, `${p.name}.thumb.jpg`, { pixa: 'thumb' })).id;
            }
            entries.set(pid, {
              pid, name: p.name, folder: p.folder || '', type: f.type || 'image/jpeg',
              size: f.size, lastModified: p.lastModified || Date.now(),
              fileId: up.id, thumbId, updated: up.ct || nowIso(), deleted: false
            });
          } catch (er) { skipCount++; continue; }   /* retried at the next cycle */
          upCount++;
          if (upCount % 20 === 0) toast(`Uploading — ${upCount} done`, 'ok', 2500);
          await sleep(30);
        }
        p.cloud = { pid, fileId: (entries.get(pid) || {}).fileId, thumbId: (entries.get(pid) || {}).thumbId, updated: (entries.get(pid) || {}).updated };
        links[key] = pid;
        await linksSet(links);
      }

      /* 3b — v3.27.0: names / folder changes made inside PIXA follow the
         manifest too, so a photo renamed on this PC shows its new name on
         every other PC (photos on the other PC's DISK keep their local
         name — only app-owned photos follow). */
      for (const p of state.photos) {
        if (!p.cloud || p.handle) continue;
        const e = entries.get(p.cloud.pid);
        if (e && !e.deleted && (e.name !== p.name || (e.folder || '') !== (p.folder || ''))) {
          e.name = p.name;
          e.folder = p.folder || '';
        }
      }

      /* 4 — v3.27.0: re-pull and MERGE, then write. A slow upload cycle on
         this PC must never roll back what the other PC pushed while we
         were uploading (their new photos arrive, their deletions become
         tombstones instead of being resurrected). */
      let result = [...entries.values()];
      try {
        const baseList = m.photos.slice();          /* manifest as seen at cycle start */
        const m2 = await pullManifest();
        if (m2 && m2.rev && m2.rev > (C.remote ? C.remote.rev : 0)) {
          const out = new Map(result.map((e) => [e.pid, e]));
          const theirs = new Map(m2.photos.map((e) => [e.pid, e]));
          for (const [pid2, e2] of theirs) {
            /* photos deleted on THIS PC during the cycle stay deleted —
               the other PC's stale copy must not resurrect them (unless
               that PC edited the photo AFTER our deletion) */
            if (deletedHere.has(pid2)) {
              if ((e2.updated || '') > (deletedHere.get(pid2) || '')) out.set(pid2, e2);
              continue;
            }
            const cur = out.get(pid2);
            if (!cur || (e2.updated || '') > (cur.updated || '')) out.set(pid2, e2);
          }
          for (const e1 of baseList) {
            if (!theirs.has(e1.pid)) {
              const cur = out.get(e1.pid);
              if (cur && !cur.deleted) { cur.deleted = true; cur.updated = nowIso(); }
            }
          }
          result = [...out.values()];
        }
      } catch (er) { /* merge is best-effort — push what we have */ }
      /* v3.34.0: collapse accidental duplicates (two PCs adopting the same
         phone upload in the same second, or a photo re-linked on both).
         Keep the NEWEST entry per folder+name; the losers become tombstones
         so every PC (including the one that still shows the twin) removes
         its copy at the next pull. */
      const byName = new Map();
      for (const e of result) {
        if (!e || e.deleted) continue;
        const k = `${e.folder || ''}//${e.name}`;
        const cur = byName.get(k);
        if (!cur || (e.updated || '') > (cur.updated || '')) byName.set(k, e);
      }
      if (byName.size) {
        result = result.map((e) => {
          if (!e || e.deleted) return e;
          const k = `${e.folder || ''}//${e.name}`;
          return byName.get(k) === e ? e : Object.assign({}, e, { deleted: true, updated: nowIso() });
        });
      }
      m.rev = Date.now();
      m.photos = result;
      if (!m.settings) m.settings = {};
      if (state.sort) m.settings.sort = state.sort;
      /* v3.33.0: push the full user style with every backup */
      const udefs = collectUserDefaults();
      if (udefs.collage) m.settings.collage = udefs.collage;
      if (udefs.text) m.settings.text = udefs.text;
      /* v3.41.0: saved collage records ride the same backup cycle */
      try { await syncCollages(m); } catch (e) { /* non-fatal — next cycle retries */ }
      await pushManifest(m);
      C.lastSyncAt = Date.now();
      /* merged-in entries (pushed by the other PC during this cycle) show
         in the grid immediately instead of waiting for the next poll */
      await applyRemote(m, { silent: true });
      setStatus_('ok', skipCount ? `${skipCount} photo${skipCount > 1 ? 's' : ''} waiting to upload — will retry` : '');
      if (upCount) toast(`${upCount} photo${upCount > 1 ? 's' : ''} backed up to Google Drive`, 'ok', 4000);
      /* v3.34.0: uploads that keep failing were invisible (the green chip
         hides itself after 4 s) — the user only saw "photos don't sync".
         Say it out loud instead. */
      if (skipCount) toast(`${skipCount} photo${skipCount > 1 ? 's' : ''} could not be uploaded — press Refresh (F5) once, keep PIXA open and stay online`, 'err', 8000);
    } catch (e) {
      setStatus_('err', e.message);
      schedulePush(60000); /* try again quietly */
    } finally {
      C.pushing = false;
    }
  }

  /* ================= pull cycle (see new photos from other PCs) ================= */
  /* v3.30.1: the arrival toast names the sender — PIXA SHARE photos (the
     phone app) get their own wording so the user knows where they came from */
  function announceAdopted(a) {
    const n = a.count || 0;
    if (!n) return;
    if (a.share) toast(`${a.share} photo${a.share > 1 ? 's' : ''} received from PIXA SHARE (mobile) — original quality`, 'ok', 5000);
    else toast(`${n} photo${n > 1 ? 's' : ''} arrived from the phone`, 'ok', 4500);
  }

  /* v3.30.1: PIXA SHARE on the phone drops a tiny heartbeat file
     (pixa-share-mobile.json) into the Drive folder with its account email.
     If that account is NOT this PC's account, the photos will never arrive
     here — warn the user the minute it happens instead of silence. */
  let heartbeatWarned = false;
  async function checkPhoneHeartbeat() {
    try {
      const q = encodeURIComponent(`name = 'pixa-share-mobile.json' and trashed = false and '${C.folderId}' in parents`);
      const r = await authFetch(`${DRIVE}/files?q=${q}&fields=files(id)&pageSize=1`);
      if (!r.ok) return;
      const j = await r.json();
      if (!j.files || !j.files.length) return;
      const fr = await authFetch(`${DRIVE}/files/${j.files[0].id}?alt=media`);
      if (!fr.ok) return;
      const hb = JSON.parse(await fr.text());
      C.phone = { email: hb.email || '', at: hb.at || '' };
      const pcEmail = (C.cfg && C.cfg.email) || '';
      if (hb.email && pcEmail && hb.email !== pcEmail && !heartbeatWarned) {
        heartbeatWarned = true;
        toast(`PIXASHARE: your phone is signed in as ${hb.email} but this PC uses ${pcEmail} — photos will NOT arrive. Sign the phone out and in with the right account.`, 'err', 10000);
      }
      updModal();
    } catch (e) { /* heartbeat is best-effort */ }
  }

  async function pullCycle({ manual } = {}) {
    if (!C.enabled || C.pulling || !hasToken()) return;
    C.pulling = true;
    C.lastPullAt = Date.now();
    try {
      setStatus_('syncing');
      await ensureFolder();
      C.manifestId = C.manifestId || await findManifest();
      let m = await pullManifest();
      if (!m && !C.manifestId) {
        /* v3.34.0: the manifest was DELETED or REPLACED on Drive (cleanup,
           folder recreated, another PC started a fresh manifest). This PC
           just forgot the dead id — look for the new one before assuming
           there is none. Without this, the PC kept working on an empty
           manifest and re-adopted photos the other PC had already filed. */
        C.manifestId = await findManifest();
        if (C.manifestId) m = await pullManifest();
      }
      if (!m) {
        /* no manifest yet — still pick up photos other apps dropped in the folder */
        await cleanDriveOnce();                     /* v3.35.0: hygiene BEFORE adoption —
                                                       duplicates must be trashed before
                                                       they can be adopted as photos */
        let adopted0 = { count: 0, share: 0 };
        try { adopted0 = await adoptExternal(emptyManifest()); } catch (e) { /* non-fatal */ }
        if (adopted0 && adopted0.count) announceAdopted(adopted0);
        await checkPhoneHeartbeat();
        if (manual) { await pushCycle(); } else setStatus_('ok');
        return;
      }
      const n = await applyRemote(m, { silent: true });
      C.lastSyncAt = Date.now();
      /* v3.8.0: adopt photos that other apps uploaded straight into the
         Drive folder (e.g. an auto-upload app on the phone, or PIXA SHARE) */
      let adopted = { count: 0, share: 0 };
      await cleanDriveOnce();                      /* v3.35.0: hygiene BEFORE adoption —
                                                      duplicates must be trashed before
                                                      they can be adopted as photos */
      try { adopted = await adoptExternal(m); } catch (e) { /* non-fatal */ }
      if (adopted && adopted.count) announceAdopted(adopted);
      await checkPhoneHeartbeat();
      const mine = await linksGet();
      const haveLocalNew = state.photos.some((p) => !p.cloud && !mine[linkKey(p)]);
      if (haveLocalNew) schedulePush(1500);
      else setStatus_('ok');
      /* v3.27.0: arrivals are no longer silent — the user SEES that the
         other PC's photos / edits / collages just landed */
      if (n && (n.added || n.edited || n.removed || n.renamed || n.collages)) {
        const bits = [];
        if (n.added) bits.push(`${n.added} new`);
        if (n.edited) bits.push(`${n.edited} updated`);
        if (n.renamed) bits.push(`${n.renamed} renamed`);
        if (n.removed) bits.push(`${n.removed} removed`);
        if (n.collages) bits.push(`${n.collages} collage${n.collages > 1 ? 's' : ''}`);
        toast(`Cloud sync — ${bits.join(', ')} from your other PC`, 'ok', 3500);
      } else if (manual) toast('Everything is already in sync', 'ok', 2500);
    } catch (e) {
      setStatus_('err', e.message);
      if (manual) toast('Sync failed: ' + e.message, 'err', 6000);
    } finally {
      C.pulling = false;
    }
  }

  /* v3.29.0: the poll tick is a named function so it can be unit-tested.
     An expired session no longer kills sync until someone notices: the
     tick silently renews the Google token first (safe — this PC signed in
     successfully before, so its origin is authorized) and only falls back
     to the honest "Sign in" chip when even that fails. */
  async function pollTick() {
    if (document.hidden || !C.enabled) return;
    if (!hasToken()) {
      const t = await silentRenew();
      if (t) { setStatus_('syncing', 'Reconnected to Google Drive'); pullCycle().catch(() => {}); schedulePush(3000); }
      else setStatus_('out', 'Sign in to start syncing');
      return;
    }
    pullCycle().catch(() => {});
  }

  /* v3.30.4: the arrival probe — every 3 s a tiny id-only listing of the
     Drive folder. A new id means the phone (PIXA SHARE) or another device
     just uploaded something: trigger a full pull immediately so the new
     photos appear on screen right away, not at the next 12 s poll. The
     full pullCycle re-lists the folder with all fields and does the real
     adoption; the probe only says "go now". */
  async function arrivalProbe() {
    if (document.hidden || !C.enabled || !hasToken() || C.pulling) return;
    if (!C.folderId) return;                    /* the first full pull finds the folder */
    /* v3.34.0: probe ALL children (not just mimeType image/*) so uploads
       with a missing/octet-stream mimeType still trigger an instant pull */
    const q = encodeURIComponent(`'${C.folderId}' in parents and trashed = false`);
    const r = await authFetch(`${DRIVE}/files?q=${q}&fields=files(id)&pageSize=1000`);
    if (!r.ok) return;
    const j = await r.json();
    const ids = (j.files || []).map((f) => f.id).filter(Boolean);
    if (!ids.length) return;
    const fresh = ids.filter((id) => !C.knownIds.has(id));
    ids.forEach((id) => C.knownIds.add(id));
    if (fresh.length) {
      setStatus_('syncing', `${fresh.length} new photo${fresh.length > 1 ? 's' : ''} arriving…`);
      pullCycle().catch(() => {});
    }
  }

  function startPolling() {
    clearInterval(C.timer);
    C.timer = setInterval(() => { pollTick().catch(() => {}); }, POLL_MS);
    /* v3.30.4: the fast probe rides along with the normal poll */
    clearInterval(C.probeTimer);
    C.probeTimer = setInterval(() => { arrivalProbe().catch(() => {}); }, PROBE_MS);
  }

  /* refresh the Google token before it expires so background sync never stops */
  function startRenewTimer() {
    clearInterval(C.renewTimer);
    /* v3.29.0: no document.hidden gate any more — the old gate meant a PC
       left in the background missed its renewal window and the whole
       session died overnight with it */
    C.renewTimer = setInterval(async () => {
      if (!C.enabled || !C.token) return;
      if (Date.now() < C.tokenExp - 15 * 60000) return;
      const t = await silentRenew();
      if (t) setStatus_('ok');
    }, 10 * 60000);
  }

  /* ================= public API (used by index.html / editor.js) ================= */
  const API = {
    get enabled() { return C.enabled; },
    get status() { return C.status; },
    has: (p) => !!(p && p.cloud && p.cloud.pid),

    /* v3.29.0: true when the OTHER PC saved a newer edit of this photo —
       getFile uses it to serve the cloud copy instead of the stale disk
       bytes (the disk file cannot be rewritten: folders are read-only). */
    prefersCloud: (p) => !!(p && p.cloud && p.remoteEdit && C.enabled),

    async getBlob(pid, thumbOk) { return getBlob(pid, thumbOk); },

    /* local photos were imported → back them up in the background */
    onLibraryChanged() {
      if (!C.enabled || !hasToken()) return;
      schedulePush(2500);
    },

    /* an edited photo was saved locally → overwrite the SAME Drive file */
    async onPhotoSaved(p, blob) {
      if (!p || !p.cloud || !C.enabled) return false;
      p.cloud.dirty = true;
      await blobSet(p.cloud.pid, blob);
      const d = await dirtyGet();
      if (!d.includes(p.cloud.pid)) d.push(p.cloud.pid);
      await dirtySet(d);
      schedulePush(2500);
      return true;
    },

    /* photo deleted in PIXA → also delete in Drive + on other PCs */
    async removePhotos(photos) {
      const pids = [];
      for (const p of photos) {
        if (p && p.cloud && p.cloud.pid) {
          pids.push(p.cloud.pid);
          await blobDel(p.cloud.pid);
        }
      }
      if (!pids.length) return false;
      const q = await delQGet();
      q.push(...pids);
      await delQSet(q);
      schedulePush(2500);
      return true;
    },

    settingsChanged,

    /* open the setup / status dialog (used by the File menu) */
    openSetup: openModal
  };
  window.PixsaCloud = API;

  /* ================= sign in / out ================= */
  /* fresh sign-in = fresh cloud state: drop the links/queues left by the
     previous Google account, so a family member signing in on the same PC
     always starts clean and never touches the other account's Drive files */
  async function resetCloudLinkState() {
    C.folderId = null; C.manifestId = null; C.remote = null;
    await linksSet({}); await dirtySet([]); await delQSet([]);
    let changed = false;
    for (const p of state.photos.slice()) {
      if (p.cloud && (p.handle || p.file)) { delete p.cloud; changed = true; }
    }
    if (changed) { buildTree(); applyFilter(); }
  }

  async function signIn(mode) {
    try {
      if (!C.cfg || !C.cfg.clientId) { openModal(); toast('Client ID missing — reload the app page and try again', 'err', 6000); return; }
      if (!originAllowed()) {
        /* guard: starting Google auth from a non-authorized origin can navigate
           this page away to a Google error screen (popup-blocked fallback) */
        setStatus_('out', 'Sign-in works on the official app site');
        toast('Sign-in works only on the official app site: https://utelinor-hub.github.io/shivam-pixa/', 'err', 8000);
        updModal();
        return;
      }
      setStatus_('connecting');
      C.fixUrl = null;
      await askToken(mode);
      /* v3.14.1: verify the Drive project the moment we hold a token — a
         broken Cloud project (Drive API off, blocked origin) fails HERE with
         the exact fix on screen, instead of “login done” followed by a
         silent red chip seconds later */
      const aboutResp = await authFetch(`${DRIVE}/about?fields=user`).catch(() => null);
      if (aboutResp && !aboutResp.ok && aboutResp.status < 500 && aboutResp.status !== 429) {
        throw new Error(await driveErrText(aboutResp));
      }
      const info = (aboutResp && aboutResp.ok) ? await aboutResp.json().catch(() => null) : null;
      if (info && info.user && info.user.emailAddress) { C.cfg.email = info.user.emailAddress; await cfgSet(C.cfg); }
      C.everSignedIn = true;
      C.enabled = true;
      sessSet({ token: C.token, exp: C.tokenExp, email: (C.cfg && C.cfg.email) || '', ever: true, scopeFull: C.scopeFull === true });
      await resetCloudLinkState();
      /* v3.38.0: warm the folder state right away so the dialog (and the
         sync) know immediately whether the user's pinned folder is usable.
         v3.39.0: when the pinned folder is NOT usable, the dialog STAYS
         OPEN with the exact reason (basic permission / other account) —
         sign-in alone no longer means the library can see the user's
         folder, so silence here was the wrong-folder trap. */
      let folderErr = '';
      try { C.folderId = await ensureFolder(); } catch (e) { folderErr = e.message; }
      startPolling(); startRenewTimer();
      if (folderErr) {
        setStatus_('err', folderErr);
        toast('Signed in, but the pinned folder is not reachable: ' + folderErr, 'err', 12000);
        updModal();
        return;
      }
      setStatus_('syncing');
      await pullCycle({ manual: false });
      schedulePush(2000);
      toast(`Signed in as ${C.cfg.email || 'Google account'}`, 'ok', 3500);
      updModal();
      /* v3.31.0: the dialog closes itself after a successful sign-in — the
         green "Synced" chip takes over, then the chip hides itself too */
      setTimeout(() => { if (el.modal && !el.modal.hidden) closeModal(); }, 2200);
    } catch (e) {
      setStatus_('out', e.message);
      /* v3.9.1: surface the failure right where the user pressed the button —
         open the Cloud dialog so the plain-language reason (pop-up blocked,
         wrong account, offline…) is on screen, not just a 7-second toast */
      openModal();
      toast('Sign-in failed: ' + e.message, 'err', 7000);
    }
  }

  function signOut() {
    try { if (C.token && window.google && window.google.accounts) window.google.accounts.oauth2.revoke(C.token, () => {}); } catch (e) {}
    C.token = null; C.enabled = false; C.everSignedIn = false;
    clearInterval(C.timer); clearInterval(C.renewTimer); clearTimeout(C.pushTimer);
    sessSet(null);
    C.folderId = null; C.manifestId = null; C.remote = null;
    /* remove cloud-only photos from the grid (local disk photos stay) */
    const gone = state.photos.filter((p) => p.cloud && !p.handle && !p.file);
    state.photos = state.photos.filter((p) => !(p.cloud && !p.handle && !p.file));
    gone.forEach(invalidateThumb);
    buildTree(); applyFilter();
    if (C.cfg && C.cfg.email) { C.cfg.email = ''; }
    cfgSet(C.cfg);
    setStatus_('out', 'Signed out');
    toast('Signed out', 'ok', 2500);
    updModal();
  }

  /* ================= modal UI ================= */
  function openModal() {
    if (!el.modal) return;
    updModal();
    el.modal.hidden = false;
  }
  function closeModal() { if (el.modal) el.modal.hidden = true; }

  function updModal() {
    if (!el.modal) return;
    /* v3.31.0: the simple dialog — account name, one status line and the
       single relevant button. "Sign in with Google" shows when signed out;
       "Sign Out" shows together with the signed-in account. Nothing else. */
    const signed = !!hasToken();
    el.email.textContent = signed ? `Signed in as ${(C.cfg && C.cfg.email) || 'Google account'}` : 'Not signed in';
    const stTxt = { off: 'Cloud sync is off', out: 'Signed out',
      connecting: 'Connecting…', syncing: 'Syncing…', ok: 'Everything is synced', err: 'Will retry automatically' };
    /* keep the exact error visible inside the dialog, in plain language */
    el.line.textContent = (stTxt[C.status] || '') + (C.statusNote ? ` — ${C.statusNote}` : '');
    el.btnSign.hidden = signed;
    el.btnOut.hidden = !signed;
    if (el.btnFolder) el.btnFolder.hidden = !signed;
    /* v3.38.0: the honest Drive-access line. With the per-file scope the
       user's own folder is INVISIBLE to this token — the library would
       sync with an auto-created fallback folder instead while everything
       looks green. The one-tap 'Grant full Drive access' button repairs
       it (Google's real permission screen comes up; on the unverified-app
       warning: Advanced → Allow). */
    if (el.csAccess) {
      if (!signed) {
        el.csAccess.textContent = 'Drive access: —';
        el.csAccess.style.color = '#6b7280';
      } else if (C.scopeFull === false) {
        el.csAccess.textContent = 'Drive access: BASIC ONLY — your own folder is hidden by Google, photos go to a fallback folder';
        el.csAccess.style.color = '#b45309';
      } else if (C.scopeFull === true) {
        el.csAccess.textContent = C.usingPin
          ? 'Drive access: FULL ✓ — photos sync with YOUR SHIVAM PIXA folder'
          : 'Drive access: FULL ✓ — your pinned folder was not reachable, a SHIVAM PIXA folder on Drive is used';
        el.csAccess.style.color = '#1a7f37';
      } else {
        el.csAccess.textContent = 'Drive access: checking…';
        el.csAccess.style.color = '#6b7280';
      }
    }
    if (el.btnFix) el.btnFix.hidden = !(signed && C.scopeFull === false);
  }

  function wireUI() {
    el.chip = document.getElementById('cloudChip');
    el.label = document.getElementById('cloudLabel');
    el.modal = document.getElementById('cloud');
    if (!el.chip || !el.modal) return;
    /* v3.31.0: simplified dialog — only the account line + Sign in / Sign out */
    el.email = document.getElementById('cloudEmail');
    el.line = document.getElementById('cloudLine');
    el.btnSign = document.getElementById('cloudSignIn');
    el.btnOut = document.getElementById('cloudSignOut');
    el.btnFolder = document.getElementById('cloudFolder');
    /* v3.38.0: the honest Drive-access line + one-tap repair button */
    el.csAccess = document.getElementById('cloudAccess');
    el.btnFix = document.getElementById('cloudFix');
    if (el.btnFix) el.btnFix.addEventListener('click', async () => {
      scopeTier = 0;
      try { localStorage.removeItem('pixsa.scopeT'); } catch (e) {}
      C.tc = null;
      lastPinProbe = 0;
      await signIn('consent select_account');
    });

    el.chip.addEventListener('click', openModal);
    document.getElementById('cloudClose').addEventListener('click', closeModal);
    el.modal.addEventListener('click', (e) => { if (e.target === el.modal) closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.modal.hidden) closeModal(); });

    el.btnSign.addEventListener('click', () => signIn('consent select_account'));
    el.btnOut.addEventListener('click', signOut);
    /* v3.37.0: show the user the EXACT folder the library syncs with —
       the pinned folder when reachable, the fallback folder otherwise */
    el.btnFolder.addEventListener('click', () => {
      const id = C.folderId || PINNED_FOLDER;
      try { window.open(`https://drive.google.com/drive/folders/${id}`, '_blank'); } catch (e) {}
    });
  }

  /* ================= boot ================= */
  async function init() {
    wireUI();
    C.cfg = await cfgGet();
    if (!C.cfg) C.cfg = {};
    /* the Client ID ships with the app — no manual paste needed anymore */
    if (!C.cfg.clientId) { C.cfg.clientId = DEFAULT_CLIENT_ID; await cfgSet(C.cfg); }
    C.enabled = true;
    /* fast path: a still-valid session saved by the last sign-in on this PC.
       NO Google window, NO network auth at boot — safe on every origin. */
    const s = await sessGet();
    /* v3.37.0: the saved token was granted for the OLD per-file scope — the
       pinned folder can never be adopted with it. Skip the fast path ONCE
       (flag below) so the silent renew re-runs; Google then asks for the
       new permission at the next sign-in and the pin starts working. */
    let scopeUp = false;
    try {
      scopeUp = scopeTier === 0 && !localStorage.getItem('pixsa.scopeUp');
      if (scopeUp) localStorage.setItem('pixsa.scopeUp', '1');
    } catch (e) {}
    /* v3.38.0: undo the v3.37.0 silent downgrade once and skip the fast
       path so the silent renew re-asks the FULL scope (a PC that already
       granted it heals with zero taps; one that did not gets the visible
       'Grant full Drive access' button in the dialog). */
    if (scopeResetOnce()) scopeUp = true;
    if (s && s.scopeFull === false && scopeTier === 0) {
      /* the session itself was granted with the per-file scope — it can
         never adopt the pin; force one silent re-ask of the full scope */
      scopeUp = true;
    }
    if (s) C.scopeFull = (s.scopeFull === true) ? true : (s.scopeFull === false ? false : undefined);
    if (s && s.token && s.exp && Date.now() < s.exp - 60000 && !scopeUp) {
      C.token = s.token; C.tokenExp = s.exp;
      if (s.email) C.cfg.email = s.email;
      C.everSignedIn = true;
      setStatus_('syncing', 'Restoring your library…');
      startPolling(); startRenewTimer();
      pullCycle({ manual: false }).catch(() => {});
      schedulePush(4000);
      return;
    }
    if (!navigator.onLine) { setStatus_('err', 'No internet — will retry'); return; }
    /* v3.29.0: the session normally dies overnight (the token lasts ~1 h).
       A PC that signed in successfully before silently reconnects at boot —
       the user opens PIXA in the morning and sync just works, no clicking.
       If the silent renew is refused, fall back to the Sign in chip. */
    if (s && (s.ever || s.email)) {
      C.everSignedIn = true;
      if (s.email && !C.cfg.email) C.cfg.email = s.email;
      setStatus_('connecting', 'Reconnecting to Google Drive…');
      const t = await silentRenew();
      if (t) {
        setStatus_('syncing', 'Restoring your library…');
        startPolling(); startRenewTimer();
        pullCycle({ manual: false }).catch(() => {});
        schedulePush(4000);
        return;
      }
    }
    /* never fire Google auth without a user gesture: on an unauthorized
       origin that would bounce the whole app to a Google error page.
       The chip shows “Sign in” instead — one click and it connects.
       v3.39.0: a saved session that holds only the BASIC permission gets
       told what the next sign-in must do (Google hides the user's own
       folder from a basic token — pressing Sign in and allowing the
       full permission is what reconnects the pinned folder). */
    setStatus_('out', C.scopeFull === false
      ? 'Google permission update needed — press Sign in with Google and on Google\u2019s warning choose Advanced → Allow'
      : 'Sign in to start syncing');
  }

  /* faster visibility: when the user comes back to the tab, pull at once */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && C.enabled && hasToken()) pullCycle().catch(() => {});
  });
  /* v3.27.0: some windows never fire visibilitychange (popout windows,
     some desktop setups) — pull on focus too, so the other PC's photos,
     edits and collages appear the moment the user looks at PIXA.
     Throttled to one pull per 5 s. */
  window.addEventListener('focus', () => {
    if (C.enabled && hasToken() && !C.pulling && Date.now() - C.lastPullAt > 5000) {
      pullCycle().catch(() => {});
    }
  });
  window.addEventListener('online', () => {
    if (!C.enabled) return;
    /* v3.7.0 fix: never leave the chip stuck on “Syncing” when nobody is
       signed in — go back to the red “Sign in” state instead */
    if (!hasToken()) { setStatus_('out', 'Sign in to start syncing'); return; }
    setStatus_('syncing');
    pullCycle().catch(() => {});
    schedulePush(2000);
  });
  window.addEventListener('offline', () => setStatus_('err', 'No internet'));

  /* v3.31.0: tiny hook for automated UI checks — drive the cloud states
     from a test script without touching the internals.
     v3.34.0: pullCycle/pushCycle exposed too, so automated tests (and power
     users via the console) can force a full sync round-trip on demand. */
  window.PixaCloud = { setStatus: setStatus_, openModal, closeModal, pullCycle, pushCycle };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
