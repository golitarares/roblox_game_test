# Discord Leaderboard Bot

Bot de Discord care face un **top lunar al celor mai activi membri**: voce, live, mesaje, poze, videouri și zile la rând. Topul stă într-un singur mesaj fixat în canalul `🏆-leaderboard`, iar poza din el se actualizează singură. Botul nu trimite mesaje noi de fiecare dată.

**Tehnologii:** Node.js 22.13+ (pe telefon: Node 24 din Termux), [discord.js](https://discord.js.org) 14, `@napi-rs/canvas` pentru poză și SQLite-ul inclus în Node (`node:sqlite`) pentru date, fără alte programe de instalat.

## Ce face

- **Puncte:** 1h pe voce = 1p, cu cel puțin încă un om pe canal, fără deafen și nu în AFK. Mute e permis. 1h de live = +1p. 20 de mesaje = 1p, numărând maxim 1 mesaj pe minut. 5 poze = 1p (maxim 2p pe zi). 2 videouri = 1p (maxim 2p pe zi). Zi activă = 1p (un mesaj sau 10 minute pe voce). 7 zile la rând = +5p. O zi lipsă pe săptămână e iertată.
- **Topul** se verifică în fiecare minut, iar poza se schimbă doar când s-a schimbat ceva în ea. Dacă cineva șterge mesajul, botul îl pune la loc. Notificarea „a fixat un mesaj” e ștearsă automat.
- **Butoanele** de sub poză: **View Full Leaderboard** (toată lista, câte 10, luna asta sau all-time), **Check My Rank**, **Rewards Info** și **History** (top 10 pe fiecare lună încheiată). Răspunsul îl vede doar cine a apăsat.
- **Comenzi:** `/top`, `/profil [user]`, `/puncte user amount` (doar pentru admini, pentru corecturi).
- **La final de lună**, la 00:00 ora României: salvează top 10 în istoric, dă rolul **🏆 Top 3** primilor 3 pentru toată luna următoare (îl ia de la cei de luna trecută), anunță câștigătorii și pornește topul nou de la zero.

## 1. Creează botul în Discord (o singură dată, de pe PC sau telefon)

1. Intră pe **https://discord.com/developers/applications** → **New Application** → pune un nume (de exemplu *Leaderboard*) → **Create**.
2. În stânga: **Bot**.
   - La **Privileged Gateway Intents** pornește **Message Content Intent** → **Save Changes**. Fără el, botul nu vede pozele și videourile.
   - Apasă **Reset Token** → **Copy**. **Tokenul e parola botului: nu-l trimite nimănui și nu-l pune în chat.** Îl lipești doar în Termux, la pasul 2.
3. (Opțional) **Installation** → la *Install Link* alege **None**, apoi la **Bot** oprește **Public Bot**, ca să-l poți invita doar tu.

## 2. Pornește botul pe telefon (Termux)

Copiază comenzile pe rând (ține degetul pe ecran → **Paste**) și apasă Enter după fiecare:

```sh
pkg update && pkg install -y nodejs-lts git procps
cd ~ && git clone --depth 1 -b claude/youthful-edison-lyxp3u https://github.com/golitarares/roblox_game_test
cd ~/roblox_game_test/discord-leaderboard && npm install
npm run setup
```

`npm run setup` îți cere **tokenul** (îl lipești) și ID-ul serverului (apeși doar Enter). La final afișează un **link de invitație**: deschide-l în browser, alege serverul și apasă **Authorize**.

Apoi pornește botul:

```sh
sh start.sh
```

Când scrie `Conectat ca ...` și `Server: ...`, botul merge. Pe server apare canalul **🏆-leaderboard**, cu topul fixat. Botul se repornește singur dacă se blochează. Ca să-l oprești: **CTRL** (din rândul de taste al Termux) + **C**.

> **Rolul 🏆 Top 3:** după prima pornire, în *Server Settings → Roles* trage rolul botului (*Leaderboard*) **deasupra** rolului 🏆 Top 3. Altfel botul nu-l poate da.

## 3. Să meargă non-stop

1. **Setări de baterie pe Huawei:** *Setări → Baterie → Lansare aplicații* → **Termux** → oprește *Gestionare automată* și activează toate cele 3 opțiuni. Apoi, în aplicațiile recente, trage în jos pe Termux ca să apară un **lacăt**.
2. **Pornire automată după o repornire a telefonului:** instalează **Termux:Boot** din **același loc ca Termux** (F-Droid) și deschide-l o dată. Pe Huawei, fă pentru **Termux:Boot** aceeași setare de la *Lansare aplicații* ca pentru Termux. Apoi rulează:
   ```sh
   cd ~/roblox_game_test/discord-leaderboard && sh install-boot.sh
   ```
   După asta, ce scrie botul vezi cu `tail -f ~/roblox_game_test/discord-leaderboard/bot.log`. Pentru a ieși din afișare: **CTRL + C**, iar botul nu se oprește.
3. Botul nu poate rula de două ori deodată: dacă îl pornești manual și merge deja, scrie „Botul rulează deja”.
4. **Ca să oprești botul pornit automat** (de exemplu pentru o actualizare):
   ```sh
   pkill -f start.sh; pkill -f index.js
   ```
   Îl pornești din nou cu `cd ~/roblox_game_test/discord-leaderboard && sh start.sh`, sau repornind telefonul.

## Actualizare

```sh
cd ~/roblox_game_test && git pull && cd discord-leaderboard && npm install
```

Înainte, oprește botul (Ctrl+C sau comanda `pkill` de mai sus), iar după actualizare pornește-l din nou cu `sh start.sh`. Punctele (`data/`) și tokenul (`config.json`) rămân.

## Setări (`config.json`)

| Cheie | Ce face | Implicit |
|---|---|---|
| `token` | tokenul botului (pus de `npm run setup`) | — |
| `guildId` | ID-ul serverului; gol = primul server pe care e botul | gol |
| `channelName` | numele canalului cu topul | `🏆-leaderboard` |
| `roleName` | numele rolului pentru top 3 | `🏆 Top 3` |
| `announceChannelId` | unde se anunță câștigătorii; gol = canalul de sistem al serverului | gol |
| `announceTop3Entry` | anunță când cineva intră în top 3 în timpul lunii | `false` |
| `ignoredChannelIds` | canale (și thread-urile lor) în care mesajele nu se numără, de exemplu `["123..."]` | `[]` |

ID-urile se copiază din Discord cu *Setări → Avansate → Mod dezvoltator*, apoi click dreapta (sau apăsare lungă) pe server sau canal → **Copiază ID**. După o schimbare, repornește botul.

## Probleme frecvente

| Mesaj | Ce faci |
|---|---|
| `pornește "Message Content Intent"` | Developer Portal → Bot → Privileged Gateway Intents → Message Content Intent → Save |
| `Tokenul nu e bun` | Developer Portal → Bot → Reset Token, apoi `npm run setup` |
| `Botul nu e pe niciun server` | `npm run invite` afișează din nou linkul de invitație |
| `Nu pot da rolul...` | rolul botului trebuie să fie deasupra rolului 🏆 Top 3 |
| `Nu pot fixa mesajul` | botului îi lipsește permisiunea **Pin Messages**: invită-l din nou cu linkul din `npm run invite` |
| `lipsesc permisiunile` | invită botul din nou cu linkul din `npm run invite` |

## Pentru dezvoltare (PC)

```sh
npm install
npm test          # 40 de teste: puncte, zile la rând, schimbarea lunii, butoane, roluri, discord.js real
npm run preview   # preview.png cu useri inventați (--gol: nume lungi, cifre mari, loc liber)
```

Fișiere: `index.js` (pornire), `src/activity.js` (baza de date și punctele), `src/rules.js` (toate cifrele regulilor), `src/bot.js` (partea de Discord), `src/views.js` (butoane și răspunsuri), `render.js` (poza), `templates/` (șabloanele pozei).
