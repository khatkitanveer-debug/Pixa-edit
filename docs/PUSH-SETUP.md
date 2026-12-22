# SSH key setup + GitHub push — apne PC se (10 minute)

SSH key pair download folder me mila tha: `pixa-ssh-key/`

- `id_ed25519_pixa`      <- **PRIVATE** — kabhi kisi ko na dena, GitHub pe
                           kabhi upload nahi karna. Sirf apne PC me rahe.
- `id_ed25519_pixa.pub`  <- PUBLIC — yahi GitHub pe jayegi.

## Windows setup

1. `pixa-ssh-key` folder se PRIVATE key (`id_ed25519_pixa` — bina `.pub`
   wali) copy karo: `C:\Users\<tumhara-windows-naam>\.ssh\id_ed25519_pixa`
   (`.ssh` folder nahi hai to khud bana lena)
2. Usi `.ssh` folder me `config` naam ki file (bina extension) banao:
   ```
   Host github.com
     HostName github.com
     User git
     IdentityFile ~/.ssh/id_ed25519_pixa
     IdentitiesOnly yes
   ```
3. GitHub → Settings → SSH and GPG keys → **New SSH key** ->
   `id_ed25519_pixa.pub` ko Notepad me kholkar pura content paste → Add.
4. Test (PowerShell): `ssh -T git@github.com`
   → "Hi <username>!" dikhe to done.

## Pixa repo push

5. GitHub pe **naya khaali repo** banao — name `pixa`. "Add a README",
   license, .gitignore — **koi checkbox tick mat karna** (khaali repo chahiye).
6. `pixa-rust-v1.0.0.zip` unpack karo, us folder me:
   ```
   git remote add origin git@github.com:<username>/pixa.git
   git push -u origin main
   ```

## Har aage ka kaam

```
git add .
git commit -m "kya badla"
git push
```

Normal speed, apne PC se — bas. (Pura reason: `docs/GITHUB-HYGIENE.md`)

## Doosre account ka note

Is repo ke commits ka author utelinor-hub hai. Agar push kisi doosre account
se kar rahe ho, to pehle isi folder me:
```
git config user.name "<us-account-ka-naam>"
git config user.email "<us-account-ki-email>"
```
(fir se apne pehle khud ke commit me wo naam dikhega.)

## Agar private key kabhi gum ho jaye

GitHub pe us SSH key ko revoke karo, apne PC pe nayi banao
(`ssh-keygen -t ed25519 -f %USERPROFILE%\.ssh\id_ed25519_pixa`) aur nayi
.pub wapas GitHub pe add kar do. Baaki setup me kuch nahi badalna.
