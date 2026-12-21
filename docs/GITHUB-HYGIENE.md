# GitHub Hygiene — account dobara suspend na ho iske liye

## Audit (2026-12-21) — purane repo me kya mila

Purana shivam-pixa repo poori tarah scan kiya gaya:

1. **Koi secret/token NAHI mila** — `ghp_` / `github_pat_` / AWS key / SSH
   private key — kuch bhi nahi. Code me problem kabhi nahi thi.
2. **Koi GitHub Action workflow nahi tha** — automation repo ke andar se
   nahi chal rahi thi.
3. **Google ka client_id** code me hai — wo public identifier hai, secret
   nahi; har web app me hota hai. Theek hai.
4. **Repo bloat**: root me 11 purane version zips (~14 MB). Violation nahi,
   par bloat — naye repo me rakha hi nahi gaya.

## To suspend ki asli wajah kya thi?

Code nahi — **workflow** tha: push + release ka kaam ek cloud machine
(data-center IP) se GitHub **token** ke through automate hota tha, aur ek
hi din me 15 commits/versions nikal aate the. GitHub ka abuse-detection
system ko aisa pattern bot/compromised-account jaisa lagta hai → protective
suspend. Activity apne aap me harmless thi (apne hi apps ki release),
isliye appeal strong hai — par pattern hi trigger tha.

## Naye Pixa repo me ye problem solve kaise hui

1. **Push sirf apne PC se, apni SSH key se** — koi token automation nahi.
   SSH key = tumhare PC ke normal internet se, insaani speed se git.
2. **Koi GitHub Action / CI nahi** — build apne PC pe (`npm run build`).
3. **Repo me koi secret nahi** — aur kabhi `.env`, token, key file commit
   mat karna.
4. **Commit rhythm normal** — jab kaam ho tab push; ek din me 15 version
   bumps nahi.
5. **Repo halka** — sirf source + icons (~2 MB), koi purane zip nahi.

## Ye kabhi mat karna

- Kisi cloud tool/sandbox ko apna GitHub **token** dena (push automation)
- Ek din me 10+ pushes
- Code ya commit message me token/secret paste karna
- Suspended account ka purana repo/history kisi doosre account par dobara
  push karna — appeal chal rahe ho to ye ban-evasion flag hota hai. Naya
  project hamesha fresh history ke saath (Pixa aisa hi hai).
