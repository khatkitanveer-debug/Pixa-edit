# SSH key setup + GitHub push — NAYA ACCOUNT (10 minute)

Naya account: **khatkitanveer-debug** · repo: **Pixa-edit** (khaali bana hua hai)
Purana utelinor-hub account band hai — uski key/folder ab kaam nahi karte.

SSH key pair download folder me: `pixa-edit-ssh-key/`

- `pixa-edit_ed25519`      <- **PRIVATE** — kabhi kisi ko na dena, GitHub pe
                              kabhi upload nahi karna. Sirf apne PC me rahe.
- `pixa-edit_ed25519.pub`  <- PUBLIC — yahi GitHub pe jayegi.

## Windows setup

1. `pixa-edit-ssh-key` folder se PRIVATE key (`pixa-edit_ed25519` — bina
   `.pub` wali) copy karo: `C:\Users\<tumhara-windows-naam>\.ssh\pixa-edit_ed25519`
   (`.ssh` folder nahi hai to khud bana lena)
2. Usi `.ssh` folder me `config` naam ki file (bina extension) banao:
   ```
   Host github.com
     HostName github.com
     User git
     IdentityFile ~/.ssh/pixa-edit_ed25519
     IdentitiesOnly yes
   ```
3. GitHub (naye account se) → Settings → SSH and GPG keys → **New SSH key**
   → `pixa-edit_ed25519.pub` ko Notepad me kholkar pura content paste → Add.
4. Test (PowerShell): `ssh -T git@github.com`
   → "Hi khatkitanveer-debug!" dikhe to done.
   (Pehli baar "continue connecting?" aaye to `yes` likhna.)

## Pixa repo push

5. `pixa-rust-v1.0.0.zip` extract karo — "pixa" folder milega (2 clean
   commits, author khatkitanveer-debug, ready-made). Us folder me:
   ```
   git remote add origin git@github.com:khatkitanveer-debug/Pixa-edit.git
   git push -u origin main
   ```
6. `https://github.com/khatkitanveer-debug/Pixa-edit` kholo — code dikh jayega.

## Har aage ka kaam

```
git add .
git commit -m "kya badla"
git push
```

Repo me local git config pehle se `khatkitanveer-debug` /
`khatkitanveer-debug@users.noreply.github.com` set hai — naye commits isi
naam se jayenge, alag setting ki zaroorat nahi.

## Site hosting (GitHub Pages NAHI)

Is app ki web copy GitHub Pages par nahi kholegi — wo **Cloudflare Pages**
par jayegi. Ready bundle: `cloudflare/site/` — steps:
`cloudflare/README-CLOUDFLARE.md`.

## Agar private key kabhi gum ho jaye

GitHub pe us SSH key ko revoke karo, nayi banao (STEP 1-2 dohrana).
Baaki setup me kuch nahi badalna.
