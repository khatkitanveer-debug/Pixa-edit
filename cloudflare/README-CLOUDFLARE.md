# Cloudflare Pages — deploy guide (10 minute)

`cloudflare/site/` = ready-to-upload bundle. Isme hai:

- Pixa app ki poori web copy (index.html + js/ + icons/ + manifest + sw.js)
- share page (purane Pixa Share link ko aage bhejne wala stub)
- `desktop-update.json` (update-check file)

App ka sara editing **PC pe hi** hota hai — ye hosting sirf ye files duniya ko
dikhane ke liye hai (pehle ye GitHub Pages par the, ab Cloudflare par honge).

## Tarika 1 — Dashboard (sabse aasan)

1. <https://dash.cloudflare.com> pe account banao/logeo (free hai)
2. Left menu → **Workers & Pages** → **Create** → **Pages** tab →
   **Upload assets**
3. Project name: `pixa` → **Create project**
4. `cloudflare/site` ke andar ki SAB files/folders drag-drop karo
   (index.html, js, icons, share, sw.js, manifest.json, desktop-update.json —
   sab kuch) → **Deploy site**
5. Done — URL milega jaise `https://pixa-xxx.pages.dev`
   (ye hi tumhara site hai — browser me khol ke check karo)

## Tarika 2 — Command line (agar Node laga hai)

```
npx wrangler pages deploy cloudflare/site --project-name=pixa
```

## Deploy ke baad (ek baar)

1. `cloudflare/site/desktop-update.json` kholo → `downloadUrl` me
   `REPLACE-AFTER-DEPLOY` ki jagah apna pages.dev address daalo
   (aur jab Pixa ka setup.exe ban jaye to us file ko bhi isi site par upload
   kar dena — Pages par single file 25 MB tak chalegti hai)
2. Badli hui file dobara upload karke redeploy kar do

## Custom domain (optional, baad me)

Pages project → **Custom domains** → apna domain jodo (Cloudflare pe khareeda
hua ho to one-click hai). Nahi hai to pages.dev wala URL kaafi hai.

## Note (Cloud Sync phase-2 ke liye)

Jab Google Drive sync Rust app me aayega, tab sign-in ke liye isi
`pages.dev` origin ko Google Cloud Console ke OAuth client me add karna hoga
(`docs/CLOUD-SYNC-PORT.md` me likha hai). Abhi kuch nahi karna.
