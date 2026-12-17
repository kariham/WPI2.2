# QHSE Inspectietool

Offline-first web-app (PWA) voor QHSE-werkplekinspecties met 4 checklists:

| Checklist | Gebaseerd op |
|---|---|
| **Engineer** | Laad-/losoperaties, pompset & slangen (met certificaatnummers en keuring) |
| **Warehouse** | Seveso-richtlijn & Vlarem-wetgeving — hallen, sprinkler, aerosolen, steekproef producten |
| **WPI Algemeen** | Codex over het welzijn op het werk — de 7 welzijnsdomeinen |
| **WPI ADR** | ADR-regelgeving vervoer gevaarlijke goederen |

## Wijzigingen in versie 2.1

- **Opslag gevaargoed herwerkt**: er zit géén productinfo meer in de app. Je importeert zelf je PDF (🡒 "📥 Productlijst importeren"), controleert de voorbeeldlijst en tikt **Opslaan**: de inventaris blijft offline bewaard (IndexedDB, sleutel `seveso2`). Manueel stoffen toevoegen blijft kunnen. PDF-lezer (pdf.js) wordt bij de eerste import van internet geladen.
- **Rondgang**: vink per stof "aangetroffen" aan en pas de kg aan. Berekenen met *Volledige inventaris* (met je correcties) of *Enkel aangetroffen*.
- **Dashboard in ton** (zoals het werkdashboard): per Seveso-categorie en per VLAREM-rubriek de hoeveelheid in kg/ton, met markers voor lage drempel, hoge drempel en de **vergunde hoeveelheid** (zelf invullen, wordt bewaard) + marge of overschrijding.
- **Berekening als waarden, niet als %**: Som q/QL en Som q/QH per rubriek H, P, E met de volledig uitgeschreven formule (bv. `236,455 t / 100 (E1) + 68,470 t / 200 (E2) = 2,365 + 0,342 = 2,707`), waarde < 1 = onder de drempel. Plus totaal per VLAREM-rubriek (17.x).
- **Export**: PDF (A4 liggend: tabel + dashboardpagina + formules) en Excel (live formules, basis omschakelbaar in `Overzicht!B3`).
- **WPI Warehouse**: sectie 2 en 1 omgewisseld (nu **1. Opslag & etikettering**, dan 2. Algemene infrastructuur); de steekproeftabellen staan direct onder sectie 1. Steekproef opslaglijst: nieuwe velden *Verpakking (IBC/drum)*, *Aantal* (dropdown 1–50), *Totaal kg aangetroffen*, *Kg volgens opslaglijst* en automatisch *Verschil*.
- Versie: `APP_VERSION = '2.1'`.

## Wijzigingen in versie 2.0

- **Nieuwe categorie "Opslag gevaargoed"** (startscherm, onder de checklists): inventaris van gevaarlijke stoffen in alfabetische volgorde, met de 59 producten uit `seveso-lage-drempel.xlsx` (kg, VLAREM-rubrieken, H-zinnen, GHS, UN/ADR/VG, liters, SDS-referentie, opmerking).
- **Per stof invulbaar**: kg (direct in de lijst), H-/P-/E-/O-categorieën (H1–H3, P1a–P8, E1–E2, O1–O3), H-zinnen, GHS-pictogrammen, UN, ADR, verpakkingsgroep, SDS, opmerking, en optioneel eigen drempels voor benoemde stoffen.
- **Seveso-berekening** volgens de sommatieregel (FOD WASO): Som q/QL en Som q/QH apart voor rubriek H, P en E, laagste drempel per rubriek per stof, daarnaast elke categorie apart getoetst. Kleur: groen < 90%, oranje 90–<100%, rood ≥ 100%.
- **PDF (A4 liggend)**: alle stoffen op één pagina (lettertype wordt automatisch aangepast), pagina 2 met sommatieregel en categorietotalen.
- **Excel-export** met formules (ton, bijdragen, sommen, categorietotalen, status); ExcelJS wordt pas bij de eerste export geladen (internet nodig, daarna gecachet).
- `db.js`: nieuw object store `settings` (database-versie 2); bestaande inspecties en foto's blijven behouden.
- Versie: `APP_VERSION = '2.0'` in `js/data.js`.

## Wijzigingen in versie 1.9

- **Versie**: app en PDF-koptekst staan nu op 1.9 (één constante `APP_VERSION` bovenaan `js/data.js`; volgende keer enkel die aanpassen).
- **Foto's op pc**: verwerking herwerkt (enkel `change`-event, foutmelding per foto, juiste rotatie, PNG/WebP ondersteund). Foto's komen zo ook op pc in het overzicht en in de PDF.
- **Foto's bij elk antwoord**: de knop "Foto toevoegen" staat nu bij alle vragen, ook bij OK, NVT of nog niet beantwoord (alle WPI's).
- **Handtekening**: bug opgelost waarbij de handtekening na afronden verdween (ook uit de PDF). Oorzaak: na elke hertekening van het formulier kwam er een extra `mouseup`-listener bij, en de oudste bewaarde een leeg, verouderd canvas. Nu is er maar één listener en wordt de handtekening ook vlak voor opslaan/afronden nog eens veiliggesteld.
- **WPI Engineer 3a**: "ABEK-filter" is nu "ABEK-P3".
- **WPI Warehouse**: 1g = "Is de vloer proper en vrij van lekken, schade of obstakels?"; nieuw punt 4e: "Zijn noodvoorzieningen en absorptiemateriaal duidelijk gemarkeerd met een bord?".

## Belangrijkste functies

- **100% offline bruikbaar** — alle data (inspecties + foto's) wordt lokaal opgeslagen in IndexedDB op het toestel. Geen server, geen internetverbinding nodig na de eerste keer laden.
- **Installeerbaar als app** (PWA) — "Toevoegen aan startscherm" op iOS/Android, of installeren via de browser op desktop.
- Elke vraag: **OK / NOK / NVT**, met verplichte foto-mogelijkheid bij NOK (meerdere foto's per vraag).
- **Handtekening** van de inspecteur op het einde van elke inspectie (canvas, vinger of muis).
- **PDF-rapport genereren** met alle antwoorden, opmerkingen, foto's en handtekening, en **direct delen** met teamleden (native deel-menu op mobiel, of download op desktop).
- **Dashboard** met alle openstaande actiepunten (alle NOK's over alle inspecties heen), en een overzicht van alle uitgevoerde inspecties.
- **Warehouse-checklist** bevat een aparte **steekproef-tabel** (min. 5 producten: naam, UN-nr, aanwezige hoeveelheid vs. limiet, conformiteit opslaglijst, labeling conform SDS).
- **Engineer-checklist** ondersteunt tot 3 slangen, elk met een eigen certificaatnummer en keuringsstatus.
- Vragenlijsten zijn **eenvoudig uit te breiden** — zie hieronder.

## Snel starten (lokaal testen)

Omdat de app een service worker gebruikt, moet ze via **http(s)** geladen worden (niet rechtstreeks als `file://`). Lokaal testen kan bv. met:

```bash
npx serve .
# of
python3 -m http.server 8080
```

Open daarna `http://localhost:8080` (of de poort die getoond wordt) in de browser.

## Publiceren via GitHub Pages

1. Maak een nieuwe repository aan en push deze volledige map.
2. Ga naar **Settings → Pages**.
3. Kies als bron: **Deploy from a branch**, branch `main`, map `/ (root)`.
4. Na enkele minuten is de app bereikbaar op `https://<gebruikersnaam>.github.io/<repo-naam>/`.
5. Open de link op een smartphone → browsermenu → **"Toevoegen aan startscherm"** om de app als icoon te installeren.

> Let op: GitHub Pages serveert automatisch via HTTPS, wat vereist is voor de service worker (offline-werking) en voor cameratoegang (foto's maken).

## Vragenlijsten aanpassen of uitbreiden

Alle vragen staan gestructureerd in **`js/data.js`**. Je hoeft nergens anders iets aan te passen:

```js
{ id: 'e28', text: 'Nieuwe vraag hier...' }
```

- Voeg een nieuwe vraag toe aan de juiste `sections`-array van de gewenste checklist.
- Gebruik een **uniek `id`** per vraag (bv. `e28`, `w25`, `g25`, `a21`) — dit id wordt gebruikt om antwoorden te bewaren, dus hergebruik geen bestaande id's.
- Wijzig gerust ook categorienamen (`sections[].name`), metadata-velden (`meta`) of de steekproef-velden (`sampleFields`) van de Warehouse-checklist.
- Reeds ingevulde/opgeslagen inspecties blijven ongewijzigd bewaard; enkel **nieuwe** inspecties tonen de aangepaste vragenlijst.

## Technische opbouw

```
index.html          → app-shell, laadt alle scripts
manifest.json        → PWA-configuratie (naam, icoon, kleur)
sw.js                 → service worker: cachet de app voor offline gebruik
css/style.css         → volledige styling
js/data.js            → alle checklists & vragen (hier pas je content aan)
js/db.js              → IndexedDB-opslag (inspecties + foto's), 100% lokaal
js/pdf.js             → PDF-rapportgeneratie (jsPDF + autotable)
js/app.js             → app-logica: navigatie, formulieren, dashboard, foto's, handtekening
icons/                → app-iconen (PWA)
```

Geen build-stap, geen framework, geen backend nodig — puur HTML/CSS/JavaScript, dus makkelijk te onderhouden en te hosten (GitHub Pages, Netlify, eigen server, …).

### Externe libraries (via CDN)

- [jsPDF](https://github.com/parallax/jsPDF) + [jspdf-autotable](https://github.com/simonbengtsson/jsPDF-AutoTable) — voor het genereren van de PDF-rapporten. Deze worden bij het eerste bezoek gecached door de service worker, zodat PDF-export ook nadien offline blijft werken.

## Wijzigingen in deze versie (v7)

- **Kritieke bugfix — steekproef opslaglijst**: naam en UN-nr die je invulde bij "Steekproef opslaglijst-controle" gingen verloren bij het opslaan/afronden. Oorzaak: bij het toevoegen van de foto-mogelijkheid per product was de data-koppeling per ongeluk op het verkeerde HTML-element blijven staan. Grondig getest met een geautomatiseerd scenario dat het exacte gemelde probleem naspeelt (invullen → opslaan → heropenen) — bevestigd opgelost.
- **Duidelijkere velden in de steekproef opslaglijst**: elk veld (Label conform SDS / FileMaker / Opslaglijst Seveso, ...) heeft nu een zichtbaar label boven het keuzevak, in plaats van een naamloze rij vakjes naast elkaar. Pas in de PDF was voorheen duidelijk welke kolom wat betekende — dat is nu ook in de app zelf helder.
- **"Steekproef onverenigbare producten" sterk vereenvoudigd**: de automatische verenigbaarheids-berekening (PGS 15-advies, groen/rood-oordeel, aanbevolen maatregelen) is volledig verwijderd, op uitdrukkelijke vraag — de berekende adviezen kwamen niet altijd overeen bij handmatige/AI-controle. De sectie registreert nu enkel: **naam product, UN-nummer en gevarensymbolen (CLP)**, plus een vrij opmerkingveld. De beoordeling of producten al dan niet onverenigbaar zijn gebeurt voortaan volledig handmatig, achteraf op kantoor — zoals gevraagd.

## Wijzigingen in deze versie (v6)

- **PDF — Gegevens in 2 kolommen**: compacter, minder scrollen/bladeren nodig.
- **Engineer**: Datum inspectie staat nu bovenaan; Opdracht nr. onder naam engineer; Merk/Kenteken voertuig en UN-nr in Gegevens. "Laatste controle pompset" is verplaatst naar onderdeel Materiaal (2b) als volwaardige vraag met een **datumveld** (of NOK indien geen controle gebeurd is), inclusief opmerking/foto zoals de andere vragen. De 4 losse "is slang X gekeurd"-vragen (2b-2e) zijn geschrapt (die info staat al bij de slangen zelf). Nieuwe vraag 3d: laatste keuringsdatum gasmeter (datumveld). Nieuwe vragen 5f/5g: geen lekken vastgesteld? / defecte onderdelen gemarkeerd met rode tyraps? Vraag 6g herschreven: "Is er een vrijstelling onder 1.1.3.6 van toepassing? (bv. LQ — vrijgestelde hoeveelheden)".
- **Actie door is nu meervoudig**: je kan meerdere verantwoordelijken tegelijk aanduiden per NOK-vraag (keuzevakjes i.p.v. een enkele keuzelijst), zowel in de app als in het PDF-rapport.
- **Warehouse**: steekproef opslaglijst-controle nu **min. 3** i.p.v. 5 producten. Geen controle meer op hoeveelheid/limiet, wel op **label conform SDS, FileMaker en Opslaglijst Seveso** (elk apart OK/NOK), met **foto-mogelijkheid per product**, zowel in de app als in het PDF-rapport.
- **Verenigbaarheidscontrole in 2 duidelijke kolommen**: Product A en Product B staan nu overal (app én PDF) visueel gescheiden in eigen kolommen met een kleurcode (blauw/oranje), zodat meteen duidelijk is welke gevarenklasse bij welk product hoort.
- **WPI Algemeen**: nieuwe vraag bij Milieu (7c): "Wordt het afval regelmatig weggevoerd?"
- **WPI ADR**: UN-nr en technische benaming toegevoegd aan Gegevens.

## Wijzigingen in deze versie (v5)

- **Kritieke bugfix**: elke app (QHSE-tool, Meldingen-app) heeft nu een unieke IndexedDB-databasenaam. Omdat GitHub Pages alles onder hetzelfde domein host, deelden apps voorheen dezelfde browseropslag, waardoor data van de ene app de andere kon laten crashen.
- **Stabiliteit**: overal defensieve normalisatie toegevoegd zodat verouderde/onverwachte data (bv. van een oudere versie) de app nooit meer doet crashen — geverifieerd met een geautomatiseerde test die de app effectief in een browser-simulatie laadt.
- **Actie door + Deadline** bij elke NOK-vraag: keuzelijst met 12 verantwoordelijke rollen/afdelingen, deadline automatisch op +14 dagen (manueel aanpasbaar). Verschijnt zowel in de app als in een aparte, oranje "Samenvatting opmerkingen NOK"-tabel in het PDF-rapport (met de opmerkingen in 14pt, extra opvallend).
- **Foto's**: nu ook toe te voegen bij een OK-antwoord (niet enkel NOK), en te kiezen uit de fotogalerij/opslag (niet enkel rechtstreeks de camera).
- **PDF-opmaak**: leesbaarder lettertype (Arial/Helvetica-equivalent, 12pt), foto's 2 per rij i.p.v. 3 (groter, zelfde hoogteverhouding), en een fix voor Unicode-symbolen (↔, ≥) die in de ingebouwde PDF-lettertypes verminkt werden weergegeven.
- **Engineer-checklist bijgewerkt**: Opdracht nr. (onder naam engineer), Merk voertuig, Kenteken voertuig en UN-nr toegevoegd; "Cert. nr. pompset" vervangen door "Laatste controle pompset/pomp door Technical Engineer?"; vraag over geldigheid keuring pompset verwijderd; "Heeft het voertuig schade?" en "Is er een vrijstelling van toepassing?" toegevoegd bij Transport.
- **Opmerkingenveld bij de handtekening**: vrije tekst, apart van de vraag-specifieke opmerkingen, zichtbaar in app en PDF.

## Wijzigingen in deze versie (v4)

- **Nieuw: automatische verenigbaarheidscontrole (Warehouse — "Steekproef onverenigbare producten")**. Per vergelijking geef je van 2 producten het UN-nr en de CLP-gevarenklasse(n) op; de app berekent automatisch een advies, gebaseerd op **PGS 15** (maatregel M35/M36 + de voorbeelden uit Bijlage E):
  - 🔴 **Onverenigbaar — maatregelen nodig**: enkel voor de goed gedocumenteerde risicocombinaties (brandbaar↔oxiderend, zuur↔base, oxiderend↔zuur, ontplofbaar↔alles), telkens met de reden én de aanbevolen scheidingsmaatregel (afstand, brandwerende scheiding, eigen lekbak, ...).
  - 🟠 **Geen gekende risicocombinatie — toch controleren**: bewust GEEN groen "OK"-label. PGS 15 Bijlage E is uitgebreider dan de regels die hier zijn ingebouwd, en vereist ook een SDS-beoordeling (rubriek 10) — dit systeem geeft dus geen vrijgave, enkel gerichte waarschuwingen voor de bekende risico's.
  - ⚪ **Onvolledig**: zolang niet bij beide producten een gevarenklasse gekozen is.
  - Het volledige advies (inclusief reden en maatregelen) komt ook mee in het PDF-rapport.
  - De regels staan gebundeld in `js/data.js` (`CLP_SEGREGATION_RULES` / `assessClpSegregation`) — makkelijk uit te breiden mocht je (in overleg met een preventieadviseur) bijkomende combinaties willen toevoegen.
  - ⚠️ Dit is **beslissingsondersteuning, geen vervangend expertoordeel**. Laat een NOK-resultaat, en bij twijfel ook een "geen gekende risicocombinatie"-resultaat, steeds mee beoordelen door een bevoegd persoon.

## Wijzigingen in deze versie (v3)

- **Nummering herzien**: elk onderdeel (sectie) krijgt nu een volgnummer in de titel (bv. "3. PBM's"), en de vragen daaronder herstarten telkens bij "a" met dat sectienummer (3a, 3b, 3c, ...). Dit is consequent doorgevoerd op **alle 4 checklists** (Engineer, Warehouse, WPI Algemeen, WPI ADR) — niet enkel Engineer zoals voorheen.
- **PDF — Gegevens-blok**: staat nu in een kader over de volle breedte van het document, met een groter lettertype; de ingevulde waarden staan in het blauw voor betere leesbaarheid.
- **PDF — foto's vergroot**: elke foto is nu 60mm hoog, met maximaal 3 foto's naast elkaar over de breedte van het document (zowel bij vragen als bij niet-conforme slangen).
- **PDF — documentgegevens**: naam = Hamdaoui Abdelkerim, revisiedatum = 1-08-2026, versie = 1.3, beheerder = QHSE advisor (voor alle 4 checklists).
- **PDF — NOK-samenvatting**: helemaal onderaan het rapport, na de handtekening, staat nu een overzichtstabel met alle NOK-vaststellingen (vraagnummer + opmerking).

## Wijzigingen in v2

- **Engineer**: zie boven voor de definitieve nummering (v3).
- Tot **4 slangen** mogelijk; per slang nu knoppen "Gekeurd OK" / "Niet conform" (geen dropdown meer), en bij "Niet conform" verschijnt automatisch een opmerkingveld + foto-knop specifiek voor die slang.
- PBM-vraag bij Engineer heeft nu **aanvinkbare keuzevakjes** (helm, veiligheidsbril, handschoenen chemie, veiligheidsschoenen, overall chemie, volgelaatsmasker ABEK).
- Warehouse: aerosolen-vraag herschreven (blusmiddel i.p.v. opslag), nieuwe steekproef "onverenigbare producten" (min. 3), hoofdsteekproef herwerkt naar één OK/NOK-veld per product i.p.v. 3 losse ja/nee-velden.
- WPI Algemeen: 3 vragen toegevoegd bij Arbeidsveiligheid, 1 vraag verwijderd bij Milieu.
- **Logo** (Scandinavian Oil Services) toegevoegd in de app-header en in het PDF-rapport.
- **PDF-rapport volledig herwerkt**: professionele koptekst met documentbeheer-kadertje (naam, revisiedatum, versie, beheerder, documentcode/titel) + logo op pagina 1, en een slanke doorlopende koptekst op volgende pagina's. Opmerking + foto staan nu altijd direct onder de bijhorende vraag (geen aparte fotolijst meer onderaan).
  ⚠️ Ik ken enkel de echte documentcode van WPI Algemeen (**BE-CL009**, "Checklist WPI Maandronden"). Voor Engineer, Warehouse en WPI ADR staat een voorlopige code (BE-CL010/011/012) — pas dit aan in `js/data.js` (`docControl`) naar jullie eigen documentnummers.
- **Bug opgelost**: foto's die bij herhaald bewerken van een inspectie soms dubbel werden opgeslagen. Dit kwam doordat de foto-listener bij elke render opnieuw werd toegevoegd i.p.v. vervangen — nu definitief verholpen.

## Bekende aandachtspunten / mogelijke uitbreidingen

- Data staat **per toestel** lokaal opgeslagen (IndexedDB). Er is geen synchronisatie tussen toestellen — wil je dat later (bv. gedeelde cloud-opslag/backend of automatische back-up), dan is dat een aparte uitbreiding.
- Foto's worden gecomprimeerd (max. 1000px, JPEG 70%) om de opslag beperkt te houden, maar op termijn kan het toestel-opslag vol raken bij zeer veel foto's — een "exporteer & wis oude inspecties"-functie is een mogelijke volgende stap.
- Delen gebeurt via de **Web Share API** (werkt op de meeste mobiele browsers); op desktop-browsers zonder ondersteuning wordt de PDF automatisch gedownload in plaats van gedeeld.
