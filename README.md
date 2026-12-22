# Pixa

Pura photo editor + collage studio — ab **Rust (Tauri v2)** desktop app.
UI bilkul pehle jaisa hai (same interface), engine ab Rust hai. No browser,
no refresh — apni window, apna icon.

## Windows pe build (apne PC pe — bina kisi cloud/CI ke)

1. **Rust** install karo: <https://rustup.rs> → `rustup-init.exe (64-bit)` chalao.
   MSVC toolchain default hi chalta hai; agar Visual Studio C++ Build Tools
   mangega to usi installer se install kar lena.
2. **Node.js** install karo: <https://nodejs.org> → LTS.
3. Is folder me PowerShell/CMD kholo:
   ```
   npm install
   npm run build
   ```
4. Installer yahan ban jayega:
   `src-tauri\target\release\bundle\nsis\Pixa_1.0.0_x64-setup.exe`

Live dev/test ke liye: `npm run dev`

## Naya version kaise release karna

1. `src-tauri/tauri.conf.json` aur `src-tauri/Cargo.toml` dono me `version`
   badhao (1.0.0 → 1.0.1 …)
2. `npm run build` → naya setup.exe
3. Purane install ke upar naya setup chalao — settings aur data safe rehte
   hain (sab `app.pixa.desktop` ke data folder me rehta hai).

## Cloud Sync (Google Drive)

v1.0 me editing ke saare features offline chalte hain. Drive sync (phone ↔ PC
photo sync) agle phase me — pura plan: `docs/CLOUD-SYNC-PORT.md`.

## Site / backend — Cloudflare Pages

App ki web copy (PWA), share page aur update-check file **Cloudflare Pages**
par host hongi — GitHub sirf code ke liye. Pura bundle ready hai:
`cloudflare/site/` (drag-drop upload). Steps: `cloudflare/README-CLOUDFLARE.md`.

## Docs

- `docs/PUSH-SETUP.md` — SSH key setup + GitHub pe push (step by step)
- `docs/GITHUB-HYGIENE.md` — account dobara suspend na ho iske liye rules + purane repo ka audit
- `docs/CLOUD-SYNC-PORT.md` — Drive sync ka phase-2 plan

## Project structure

```
ui/                 <- app ka UI (pehle wala — index.html + js/)
src-tauri/          <- Rust engine (Tauri v2 shell)
  src/main.rs       <- entry point
  src/lib.rs        <- app builder
  tauri.conf.json   <- window, bundling, version config
  icons/            <- app icons (32/128/256/ico)
cloudflare/         <- site bundle + guide (Cloudflare Pages deploy)
```
