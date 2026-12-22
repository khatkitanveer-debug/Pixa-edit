# Cloud Sync — Phase 2 ka plan (Google Drive)

Pixa v1.0 me sab editing offline chalta hai. Purane app ka cloud.js (100 KB,
v3.39.0 tak polished — pinned folder, manifest, dedupe, honest Drive access)
usi ke saath `ui/js/` me hai; sirf **sign-in ka hissa** Tauri me badalna hoga.

## Kya badlega

Google ka JS popup (GIS `google.accounts.oauth2`) Tauri webview me nahi
chalta. Isliye sign-in redirect flow me hoga:

1. Rust me chhota local HTTP server (`127.0.0.1:<port>`) —
   `tauri-plugin-oauth` ya ~30 line ka hand-rolled server
2. Consent screen **system browser** me khulega (app ki window me Google
   nahi khulega — ye policy pehle se hai)
3. Code/token wahi local server pe lautega → Rust IPC event se UI ko
4. cloud.js ka baaki Drive logic (pinned folder, upload, manifest, dedupe)
   as-is — sirf `getToken()`/`signIn()` ke andar ka hissa Rust call se
   replace

## Google Cloud Console (ek baar, ye tumhe karna hai)

- OAuth client me redirect URI `http://127.0.0.1:<port>` add karna, YA
  Desktop-type client banana (wahan loopback port flexible chalta hai)
- Client id wahi ya naya — tumhari choice

## Behaviour jo same rakhna hai (v3.39 ke rules)

- Pinned folder hi sab kuch hai — koi name-search fallback nahi
- Pin na dikhe to red chip + exact reason (silent wrong-folder sync kabhi nahi)
- `probePin()` network failure ≠ "folder not visible"
- CLEAN_VER hygiene pass jaisa tha waisa hi

Test harness purane repo me hai: `scripts/test-cloud-sync.mjs`,
`scripts/pixa-pc-harness.js` — wahi extend hoga.
