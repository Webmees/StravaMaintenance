# Fietsonderhoud op Cloudflare

Zelfde app als `v2/`, maar met een eigen Strava-login en opslag in Cloudflare D1.

## Instellen
1. Cloudflare > Workers & Pages: koppel deze repo. Root directory: `cloudflare`, deploy command: `npx wrangler deploy`.
   De naam van de Worker moet gelijk zijn aan `name` in `wrangler.jsonc` (`stravamaintenance`).
2. Settings > Variables and Secrets: `STRAVA_CLIENT_ID` en `STRAVA_CLIENT_SECRET` (type Secret).
3. strava.com/settings/api > Authorization Callback Domain: het adres van de Worker, zonder `https://`.
4. Open de app en kies "Verbind met Strava". De eerste die inlogt is de eigenaar.

Gegevens uit de Claude-app overzetten: `/import.html` (na inloggen).

## Verschillen met de Claude-versie
- Prijscontrole (elke maandag, of met de knop) leest alleen de prijs op de opgeslagen productpagina; niet elke winkel werkt. Zoekpagina's worden overgeslagen.
- Google Agenda werkt via een abonnement: knop "Kopieer agenda-link", daarna in Google Agenda (computer) bij Andere agenda's > Via URL. Google ververst dit met uren vertraging.
- Ritten worden 30 minuten bewaard en na uiterlijk 7 dagen verwijderd.
- Nattekilometerteller: neerslag per rit via Open-Meteo (gratis, niet-commercieel gebruik). Verstuurd worden een afgeronde plek
  (ca. 10 km) en datums. Ketting en remblokken tellen natte km 1,5 keer; per onderdeel aan te passen.

## Ontwikkelen
Na wijzigingen in `v2/src`: `python3 build.py` en `public/` mee committen.

## Dashboard in dezelfde Worker

Het Strava-dashboard (Op weg naar Alpe d'HuZes) staat op `/dashboard/` van dezelfde Worker. Eén Worker, één
Strava-API-app (één callback-domein), dezelfde `STRAVA_CLIENT_ID` en `STRAVA_CLIENT_SECRET`, dezelfde login.

- Open `/dashboard/`; sta je niet ingelogd, kies dan "Verbind met Strava". Daarna kom je terug op het dashboard.
- Bron: `dashboard/source.html` (een exacte kopie van de pagina uit Claude; de aanpassingen voor Cloudflare staan in `build.py`) plus `dashboard/shim.js` (vervangt de Claude-omgeving) en
  `dashboard/datasets/*.json`. Bouwen: `python3 dashboard/build.py`, de uitkomst staat in `public/dashboard/`.
- VO2max en notities staan in de eigen D1-database (tabel `dash_docs`), alleen zichtbaar na inloggen.
- Vermogensrecords (beste 1, 5, 20 en 60 minuten per jaar, per fiets: Filante en Rave) rekent de Worker zelf uit de vermogensdata
  per rit (tabel `dash_power`). Per rit is dat één Strava-verzoek. De eerste keer kan dat langer duren of stoppen bij
  de Strava-limiet (ca. 100 verzoeken per 15 minuten); de volgende keer gaat het verder waar het bleef.
- Het regenwolkje bij de laatste 15 ritten komt van Open-Meteo (neerslag op de startplek tijdens de rit); Strava geeft het weer niet via de gewone API.
- Plaatsnaam bij ritten met een fiets: via OpenStreetMap (Nominatim). Verstuurd wordt een afgeronde startplek (ca. 1 km); elke plek wordt één keer opgezocht, hooguit 10 per keer.
- Bon scannen: de foto wordt gelezen door Workers AI (Llama 4 Scout) binnen je eigen Cloudflare-account en niet bewaard. Gratis tot 10.000 neurons per dag.
- Verschil met de Claude-versie: de inspanning (relative effort) komt uit `suffer_score` van Strava en kan ontbreken.
  Ritten worden 30 minuten bewaard om de Strava-limiet te sparen.
- Het Client Secret komt alleen in Cloudflare (Variables and Secrets), nooit in GitHub.
