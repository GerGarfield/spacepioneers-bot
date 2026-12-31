# NEBULA-KOMMANDO — SpacePioneers Bot

Eigenständiger Bot mit eigener Web-Oberfläche. Verbindet sich direkt per WebSocket
mit spacepioneers.net (keine Browser-Automation) und nutzt die **echten Spiel-Formeln**
(data/formeln/kampf.js vom Server, täglich frisch geladen) für Kosten, Bauzeiten,
Flugzeiten und die Kampf-Simulation.

[Windows-Download](https://github.com/GerGarfield/spacepioneers-bot/releases/latest) · [Screenshots](#screenshots) · [Strategie & Bilanz](#strategie--bilanz) · [Telegram](#telegram-einrichten) · [Automatik-Regeln](#automatik-regeln)

[![Kommando → Übersicht im Dunkelmodus mit Ressourcen, Flottenplätzen, aktiven Modulen und fünf Planeten](docs/screenshots/uebersicht.png)](docs/screenshots/uebersicht.png)

*Kommando → Übersicht · Beispieldaten aus der lokalen Vorschau.*

## ⬇ Download & Start (Windows)

1. Neuesten [Release](https://github.com/GerGarfield/spacepioneers-bot/releases/latest) öffnen
   und **NEBULA-KOMMANDO.exe** herunterladen.
2. Exe doppelklicken — **keine Installation, kein Node.js nötig**.
3. Browser öffnet sich automatisch: **http://127.0.0.1:8787** (im LAN zusätzlich unter der eigenen IP, Port 8787).
4. Im Anmelde-Terminal Spielername + Passwort eingeben → ▶ **Start**.

Der Bot hält sich selbst aktuell: **Verwaltung → Updates** prüft alle 30 Minuten
auf GitHub und spielt neue Builds automatisch ein (oder manuell per Knopf).
Vor dem Neustart sichert er die alte .exe als `.alt` und prüft die neue Version per
HTTP — startet sie nicht, wird automatisch zurückgerollt. Laufende Bots werden nach
dem Update selbstständig fortgesetzt.

Der Windows-Build führt die Tests aus und vergleicht den veröffentlichten Download mit der gebauten EXE. Erst danach löscht der Workflow ältere automatische `build-…`-Releases. Tags und Commit-Historie bleiben erhalten.

## Screenshots

Die Bilder zeigen die helle und dunkle Ansicht mit Beispieldaten. Ein Klick öffnet das jeweilige Bild in voller Größe.

| Aufbau → Forschung | Flotten → Aktuelle Flüge |
|---|---|
| [![Forschungsplan mit ausgewählten Technologien, Zielstufen, Kosten und Dauer](docs/screenshots/forschung.png)](docs/screenshots/forschung.png) | [![Eigene Angriffs- und Transportflüge sowie ein beobachteter KI-Rückflug mit Restzeiten](docs/screenshots/fluege.png)](docs/screenshots/fluege.png) |
| Technologien auswählen und Zielstufen direkt neben den Kosten der nächsten Stufe festlegen. | Freie Flottenplätze prüfen und die Ankunftszeiten eigener und vom Spiel gemeldeter fremder Flotten vergleichen. |

| Zeitplanung → Flugzeiten & Nachtruhe | Farming → Auto-Fight & Spionage |
|---|---|
| [![Angriffsfenster je Wochentag und Sammel-Saveflug von 21:00 bis 04:30 Uhr](docs/screenshots/zeitplaner.png)](docs/screenshots/zeitplaner.png) | [![Auto-Fight mit Moduswahl, Spionageintervallen, Mindestgewinn und Schiffslimits](docs/screenshots/auto-fight.png)](docs/screenshots/auto-fight.png) |
| Für jeden Wochentag festlegen, wann Angriffe starten dürfen und wann alle Flotten zurück sein sollen. | Zielmodus wählen und festlegen, wie aktuell ein Spionagebericht sein muss und welche Verluste zulässig sind. |

## Entwicklung / Build aus dem Code

```
cd spacepioneers-bot
npm install
npm start     # Entwicklung (Node.js ≥ 18 nötig)
node --test test/*.test.js  # Regressionstests mit lokalen Spieldaten
node scripts/vorschau.js    # Nur Beispieldaten, http://127.0.0.1:8799
npm run exe   # NEBULA-KOMMANDO.exe bauen (pkg)
```

Jeder Push auf `main` baut automatisch eine neue .exe und veröffentlicht sie als
GitHub-Release (`.github/workflows/build.yml`). Der Versionvergleich läuft über den
Commit-SHA (`lib/build-info.js`, wird bei jedem Build geschrieben).

## Strategie & Bilanz

Alle Bereiche sind in der linken Seitenleiste erreichbar. Eine Gruppe aufklappen und den gewünschten Unterpunkt wählen. Auf kleinen Bildschirmen öffnet **☰** das Menü. Die [Bilanz direkt aufrufen](http://127.0.0.1:8787/#strategie).
Oben das Konto wählen und Änderungen im jeweiligen Untermenü speichern.
Die Strategie gilt für das gewählte Konto. Standardmäßig ist das Profil **Standard** aktiv; neue Flug-, Bau- und Benachrichtigungsoptionen sind ausgeschaltet.

| Seitenleiste | Einstellungen und Auswertung |
|---|---|
| **Kommando** | Übersicht, Imperium, Bilanz & Vergleich, Galaxie, Live-Kommandocenter, Autopilot & Taktik, Live-Statistik und Zeitachse. |
| **Aufbau** | Gebäude & Bauplan, Forschung, Raumschiffwerft, Warteschlange, Minen & Energie, Kolonisation, Missionsplaner, Kolonie-Manager und Imperiumsplaner. |
| **Wirtschaft** | Ausbau & Kolonieziele, Rohstofftransport inklusive Liefermodus, Handelsposten mit Kursen, Wirtschaftsminister. |
| **Flotten** | Aktuelle Flüge, Flugbuch, Schiffe & Sonden, Wunschflotte & Plätze, Verteilung & Ausgleich. |
| **Farming** | Angriffsplan, Auto-Fight & Spionage, [Recycler & Trümmerfelder](#trümmerfelder-automatisch-sammeln), Zielauswertung, Raids, Kampfsimulator, Farmrouten & Grenzen, Recycler-Manager und [Discord · TF Top 20](#discord-rangliste). |
| **Defender** | Bedrohungen, Saveflüge mit Notfallstrategie, [KI-Locksystem](#ki-locksystem), KI-Abfangsystem mit Zweitflug, Verteidigung, Verstärkung & Wertschutz. |
| **Zeitplanung** | Flugzeiten & Nachtruhe sowie Profile & Wochenplan. |
| **Auswertung** | Berichte, KI & Abfanghistorie und Live-Protokoll. |
| **Verwaltung** | Konten, Zugangsdaten, Bot-Einstellungen, Wartung & Telegram, Updates, Benachrichtigungen, Discord-Kommando, System & Wiederherstellung, Ansicht & App. |

### Missionsplaner

1. **Aufbau → Missionsplaner** öffnen. Ziele in gewünschter Reihenfolge hinzufügen, beispielsweise 100 Zerstörer und 50 Recycler auf einem Planeten, anschließend Metallmine 25 auf allen Planeten. Schiffe sind Zielbestände, keine zusätzlichen Stückzahlen. Eigene Flüge zählen mit.
2. **Berechnen** zeigt Voraussetzungen, Zwischenstufen, Restkosten, fehlende Rohstoffe je Planet, Transportquellen und Fortschritt. Die Zeitschätzung verwendet die aktuelle Produktion und die derzeitigen Bauzeitboni. Laufende Aufträge, künftige Boni und Lieferzeiten können die tatsächliche Dauer verändern.
3. Erforderliche Kraftwerke bei Bedarf ausdrücklich freigeben. Ohne diese Freigabe blockiert ein vorhersehbares Energiedefizit die Aktivierung. Zum Ausführen die Automatik markieren und **Speichern**. Bau und Forschung müssen zusätzlich eingeschaltet sein. Die Mission selbst gibt die angegebenen Schiffstypen und Mengen frei.
4. Der Bot berechnet den ersten offenen Schritt vor dem Start erneut. Er wartet auf freie Bauplätze, Werft, Labor, individuelle Forschungsgrenzen und Ressourcen. **Mission anhalten** beendet die Planung weiterer Starts. Bestehende Spielaufträge laufen weiter. Endliche Missionen schalten sich bei Zielerreichung ab.

**Kolonie-Manager:** Die Top 25 Kandidaten berücksichtigen Entfernung und gemeldete bzw. geschätzte Baufelder. Energie und Tritium hängen von der Position ab. Die Liste startet keine Kolonisation. Im Missionsplaner lassen sich Industrie, Militär, Rohstoffe, Flottenwerft und Versorgung als Ausbauvorlagen wählen. „Künftige Kolonien“ gilt für Planeten, die nach dem Speichern der Vorlage dazukommen.

**Wirtschaftsminister:** Minenorte und Obergrenzen auswählen. Die Automatik priorisiert die kürzeste Amortisation innerhalb dieser Grenzen. Persönliche Baupläne gehen vor. Die separate Vorschau zeigt zehn hypothetische Minenstufen und die benötigten Kraftwerke bei Volllast. Tagesziele vergleichen die aus laufenden Produktionsraten geschätzten Mengen seit Mitternacht; Offline-Zeiten werden nicht hochgerechnet. Die Lagergrenze lässt den angegebenen Bestand pro Ressource bei regulären Überschusslieferungen zurück. Missionsversorgung nutzt nur freigegebene Quellen der aktiven Transportautomatik, deren Reserven und Fluggrenzen.

### Live-Kommandocenter und Autopilot

Das Kommandocenter aktualisiert alle fünf Sekunden Planeten, gemeldete Flugbewegungen, Bedrohungen, Entscheidungen und den Tagesvergleich. Der Imperiumswert ist ein geschätzter Rohstoffwert aus Lager, Flotte, Verteidigung, Gebäuden und Forschung zu aktuellen Kosten. Die Rangprognose schreibt die letzte beobachtete Entwicklung linear fort. Die Flugkarte zeigt schematische Routen.

**Autopilot & Taktik** ist pro Konto optional. Im Standardprofil berücksichtigt der Bot bisherige Zielerträge und Siegquoten. Bei zu kleiner Flotte, Tritiumknappheit oder Missionsbedarf beschränkt er sich auf Wirtschaft, bei Bedrohungen pausieren Routineflüge. Andere Profile des Wochenplans bleiben vorrangig. Der Autopilot erteilt keine neuen Ziel- oder Baufreigaben.

- Die Freundesliste sperrt Namen, IDs und `@Allianz` für die automatische Zielsuche. Bei nicht bestätigten Allianzdaten wird bei einer Allianz-Sperre kein Spielerziel angeflogen.
- Verbandsflüge betreffen reguläre KI-Ziele. Ein zweiter freigegebener Startplanet benötigt einen bestätigten Erstflug, einen weiterhin frischen, passenden Bericht, eine eigene erfolgreiche Simulation und einen freien Platz zusätzlich zur Reserve. Zielzeit: eine Sekunde nach dem Erstflug. Der Verteidigungsbrecher prüft zusätzliche Flottenmischungen gegen stationäre Abwehr.
- Der Flottenjäger wertet die vom Spiel gemeldeten Bewegungen während der aktuellen Sitzung aus. Die Angreiferliste basiert auf der Chronik. Eine neue fremde Flotte auf dem Weg zum eigenen Angriffsziel kann eine Rückzugswarnung auslösen. Über einen Abbruch entscheidet der Spieler.

### Discord-Kommando

Für allgemeine Meldungen `NEBULA_DISCORD_KONTO_1` setzen und **Benachrichtigungen → Discord** einschalten. **Discord-Kommando** bietet farbige Berichte um 08:00 und 22:00 Uhr (Serverzeit) und Schwellwerte für Großbeute und neu erkannte große Trümmerfelder. Bestehende Felder beim Start bilden die Vergleichsbasis. Der separate Top-20-Webhook bleibt ausschließlich der Rangliste vorbehalten.

Für Slash-Befehle eine eigene Discord-Anwendung mit Bot je Konto anlegen und mit `bot` und `applications.commands` einladen. Die Anwendung benötigt keine privilegierten Gateway-Intents. Folgende Umgebungsvariablen am Bot-Server setzen und die EXE neu starten; für weitere Konten den Suffix anpassen:

| Variable | Wert |
|---|---|
| `NEBULA_BOT_KONTO_1` | Bot-Token, nur auf dem Server |
| `NEBULA_APP_KONTO_1` | Anwendungs-ID |
| `NEBULA_GUILD_KONTO_1` | Discord-Server-ID |
| `NEBULA_CHANNEL_KONTO_1` | Freigegebene Kanal-ID |
| `NEBULA_USER_KONTO_1` | Freigegebene Benutzer-ID |

Statusbefehle `/status`, `/flotten`, `/rohstoffe` und `/angriffe` einschalten. Antworten sind nur für den Aufrufer sichtbar. `/pause` und `/save` benötigen zusätzlich die Fernsteuerungsfreigabe. `/save` nutzt die unter Defender konfigurierte Panikdauer.

### Wartung und Wiederanlauf

**System & Wiederherstellung** zeigt die CPU- und RAM-Nutzung, Diagnosen und vorhandene Tagessicherungen. Unter **Wartung & Telegram** zuerst die Sicherungen aktivieren. Bei einer Wiederherstellung wird nur die ausgewählte Einstellungsgruppe samt ihren Schaltern übernommen. Zugangsdaten und laufende Aufträge sind nicht Teil dieser Funktion.

Für einen Windows-Neustart unter **Autopilot & Taktik** den Wiederanlauf einschalten. Der zuvor laufende Bot benötigt eine gültige Sitzung. Pausierte und gestoppte Konten starten damit nicht automatisch. Die EXE muss von Windows gestartet werden. Dazu [windows-start.ps1](scripts/windows-start.ps1) einmal auf dem Server ausführen:

```powershell
.\scripts\windows-start.ps1 -Exe "C:\Nebula\NEBULA-KOMMANDO.exe"
```

Standard: Start bei Benutzeranmeldung. Optional `-BeimSystemstart` in einer administrativen PowerShell für den Start über die Aufgabenplanung ohne interaktive Anmeldung. Lokalen EXE-Pfad verwenden.

**Serverausfall:** Ein ausgefallener Server kann selbst keine Meldungen senden. Auf einem zweiten, dauerhaft laufenden Windows-Gerät `NEBULA_AUSFALL_DISCORD` für einen separaten Webhook setzen und [ausfallwaechter.ps1](scripts/ausfallwaechter.ps1) mit `-Server "http://<Server-IP>:8787/"` starten. Das Skript meldet drei aufeinanderfolgende Fehlprüfungen im Minutenabstand und die Wiedererreichbarkeit.

### Bedienung, Planung und Statistik

- **Strg+K** sucht nach Modulen, Einstellungen, eigenen Planeten und Spielern des letzten Galaxiescans. Der Stern neben dem Seitentitel legt einen Favoriten an. Unter **Ansicht & App** lassen sich Akzentfarbe und Reihenfolge der Übersicht pro Konto und Browser ändern.
- **Galaxie → Karte** zeigt nach einem neuen Scan eigene Systeme, Spieler, KI, NPC und Trümmerfelder. Über die Ebenenauswahl lassen sich Nettoerträge pro System vergleichen. Die Fluglinien basieren auf den gemeldeten Bewegungen. Ein Klick zeigt Systemdetails.
- **Live-Statistik** vergleicht Konten, Gewinne, Verluste, Punkte, Produktion und gemeldete Recycler-Rückfracht. Die Angreiferhistorie zeigt Häufigkeiten nach Uhrzeit. Die **Zeitachse** ordnet Flüge, Gebäude und Forschung nach Abschluss. Die Kopfzeile zeigt die nächste Ankunft, beim Überfahren alle Countdowns.
- **Imperiumsplaner** berechnet Kosten, Bauzeiten und die Energiebilanz je Zielstufe. Die Hochrechnung nutzt die aktuelle Produktion, löst keine Aufträge aus und rechnet notwendige Kraftwerke nicht automatisch mit ein.

### Farm-Manager und Scanner

1. **Kommando → Galaxie → Inaktive Spieler** liest den aktuellen Spielstand, auch ohne gespeicherten Scan. Nach Spieler, ID, Planet oder Koordinate suchen und nach Sondenflugzeit, beobachteter Inaktivität oder Nettoertrag sortieren. Der angezeigte Zeitpunkt ist die erste eigene Beobachtung, nicht die letzte Anmeldung des Spielers.
2. **Einmal spionieren** merkt eine Sonde vom gewählten Startplaneten für höchstens 15 Minuten vor. Dafür muss Auto-Fight im KI- oder Spielermodus laufen. Der Bot prüft Startfreigabe, Radius, Flugzeit, Zeitfenster, Sondenbestand, Flottenplätze, Sperrlisten und Scanpause. Der Einzelauftrag erteilt keine Angriffsfreigabe und startet keine Angriffskette.
3. **Zur Farmliste** gibt nach Bestätigung genau diesen Planeten für den aktuellen Besitzer frei. Diese Freigabe gilt auch im normalen Auto-Fight. Mit **Freigabe entziehen** beenden. Unter **Farming → Auto-Fight & Spionage** die Mindestmenge, Gewinn- und Verlustgrenzen, Simulationen sowie bei Bedarf den Testmodus einstellen.
4. **Farming → Farm-Manager** optional je Konto aktivieren. Der Manager bevorzugt freigegebene Inaktive, schätzt die Nachproduktion aus aufeinanderfolgenden Beobachtungen und kann unsichere oder unprofitable Ziele zeitweise sperren. Die Produktionsprognose verzögert die erneute Aufklärung um höchstens 24 Stunden; längere Scanpausen bleiben gültig. Nach dem Scan simuliert er die Flotten der verfügbaren, freigegebenen Startplaneten und vergleicht den erwarteten Nettogewinn je Flugzeit. Fehlt ein geeignetes inaktives Ziel, läuft die reguläre Zielsuche weiter.
5. Unter **Farming → Recycler & Trümmerfelder → Kampf-Recycling** bei Bedarf die zeitlich abgestimmte Bergung einschalten. Das **Farm-Ranking** zählt für Netto pro Stunde nur Kämpfe mit zugeordneten Flugkosten und bekannter Hinflugzeit (Rückweg gleich lang geschätzt).

**Inaktive manuell an Discord senden:** Unter **Kommando → Galaxie → Inaktive Spieler → Discord · Inaktive Spieler** einen eigenen Discord-Webhook eintragen und **Link speichern** wählen. Nur **An Discord senden** verschickt die vollständige Liste aktuell bestätigter Inaktiver mit Spielernamen und Planetenkoordinaten, unabhängig vom Suchfilter. Eigene Konten werden ausgelassen, Positionen in eigenen Systemen bleiben verborgen. Kein Zeitplan, kein Versand beim Speichern oder Neustart. Der Link bleibt pro Konto lokal in `daten/<Konto>/discord-inaktiv.json` und lässt sich ersetzen oder löschen.

**Galaxie → Veränderungen** zeigt bis zu 200 beobachtete Änderungen bei anderen Spielern: neue oder weggefallene Planeten, Besitzerwechsel, Inaktivität und Rückkehr. Die erste vollständige Beobachtung bildet den Ausgangspunkt. Meldungen zu Aktivitätswechseln sind im Farm-Manager optional. **Spieler & Trümmer → Aktuelles Spielerprofil** zeigt den letzten gespeicherten Spionagebericht und die Kampfhistorie je Planet. Die Karte bietet die Ebenen **Inaktive Spieler** und **Netto nach System**.

### Inaktive Spieler und Farmrouten

Unter **Farming → Auto-Fight & Spionage → Inaktive Spieler (i)** einzelne Planeten freigeben. Die zusätzliche Liste gilt im KI- und Spielermodus sowie im automatischen Modus ab dem KI-Wechsel. Sie ist anfangs leer. Die Mindestmenge beträgt zunächst **100.000 Rohstoffe** (Metall + Kristall + Tritium vor Ort). Sie ist getrennt vom Mindestgewinn nach Verlusten und Treibstoff einstellbar. Der Bot verlangt eine aktuelle Inaktivitätsmarkierung, unveränderten Besitz, einen passenden vollständigen Spionagebericht und eine erfolgreiche Simulation. Minenstufen allein gelten nicht als Nachweis.

**Farmrouten & Grenzen** kann die erlaubten Ziele weiter einschränken. Beispiel: `Alpha > sys_1_1, sys_2_1:4`. Pro Zeile einen eigenen Startplaneten angeben. Bei eingetragenen Routen sind für Routineangriffe nur passende Kombinationen erlaubt. Negative Listen haben Vorrang. Namen, IDs, Systeme, einzelne Planeten und `@Allianz-ID` sind möglich, soweit das Spiel die Angaben liefert.

Die optionale Lernfunktion gewichtet neuere Nettoergebnisse und die Siegquote. Die Verlustbremse zählt eigene Angriffsverluste seit Mitternacht (Serverzeit). Für KI- und Spielerziele lassen sich die Anteile pro Schiffstyp begrenzen und Folgewellen vormerken. Jede Welle wartet auf freie Plätze und Abstände und braucht eine neue Aufklärung und Simulation. Die Geschwindigkeitswahl spart innerhalb des erlaubten Zeitaufschlags Tritium; zeitkritische Abfangflüge bleiben davon ausgenommen.

### Flottenverteilung und Schutz

**Verteilung & Ausgleich** benötigt mindestens zwei markierte eigene Planeten. Die Verteilung verschiebt überschüssige Schiffe per dauerhafter Stationierung zu offenen Wunschbeständen. Der Ressourcenausgleich nutzt Frachter für Überschüsse, berücksichtigt Mindestladung und Reserven und lässt die fest konfigurierte Lieferkette unberührt.

**Verstärkung & Wertschutz** kann bei einem einzelnen beobachteten Angriff rechtzeitig Schiffe von freigegebenen Einsatzorten stationieren, wenn die zusätzliche Flotte mit aktuellen Daten in 100 Simulationen verlustfrei verteidigt. Der Wertschutz versucht bei zu wenig Tritium für die gesamte Flotte zuerst die teuersten Schiffe zu retten. **Save** im Kopfbereich fordert nach Bestätigung einen Sammel-Saveflug an.

### Benachrichtigungen und App

Unter **Verwaltung → Benachrichtigungen** Ereignisse für Telegram, Discord und Push auswählen. Für allgemeine Discord-Meldungen den Webhook als Umgebungsvariable `NEBULA_DISCORD_KONTO_1` je Konto setzen. Für die TF-Rangliste gibt es einen getrennten Kanal, siehe unten.

### Android und iPhone im Heimnetz

1. Beim ersten Start erzeugt der Bot automatisch ein individuelles Zertifikat und speichert die öffentliche Datei `daten/nebula-heimnetz.crt` neben der EXE im Datenordner. Auf dem Server im Anmeldefenster **Zertifikat speichern · HTTPS & QR-Codes** wählen oder **Verwaltung → Ansicht & App** öffnen. Dafür ist kein Spielkonto nötig. Das Zertifikat kann als Datei gespeichert oder mit **QR-Code 1** im selben WLAN direkt auf dem Handy geöffnet werden. Vor dem Vertrauen den SHA-256-Fingerabdruck mit dem Startprotokoll am Server vergleichen.
2. **Android:** In den Einstellungen nach „Zertifikat installieren“ suchen und die Datei als CA-Zertifikat installieren. **iPhone/iPad:** In Safari den Download erlauben, unter Einstellungen → Allgemein → VPN und Geräteverwaltung das Profil installieren. Unter Allgemein → Info → Zertifikatsvertrauenseinstellungen das volle Vertrauen für „Nebula Heimnetz“ aktivieren.
3. **QR-Code 2** scannen oder `https://<Server-IP>:8788/#ansicht` ohne Zertifikatswarnung öffnen. In Chrome unter ⋮ → Zum Startbildschirm hinzufügen → Installieren wählen. In Safari über Teilen → Zum Home-Bildschirm → Hinzufügen gehen.
4. Vom Startbildschirm öffnen. Unter **Benachrichtigungen** das Gerät anmelden, Mitteilungen erlauben, Push einschalten und speichern (Apple ab iOS/iPadOS 16.4). Die App benötigt eine Verbindung zum Server.

**Adresse wählen:** Der Bot erkennt private IPv4-Adressen und den Computernamen. Die Auswahl ändert beide QR-Codes. Wenn der Router oder mDNS den Namen auflöst, funktionieren auch `http://<Computername>:8787/` bzw. `https://<Computername>.local:8788/`. Die QR-Codes entstehen lokal, ohne externe Dienste. Bei einem IP-Wechsel kann ein bereits im Zertifikat enthaltener Computername weiterverwendet werden.

**HTTPS ein- und ausschalten:** Der Schalter gilt für den gesamten Server und wirkt ohne Neustart. Die Einstellung bleibt in `daten/https.json` erhalten. HTTP auf Port 8787 und der Zertifikatsdownload bleiben auch bei ausgeschaltetem HTTPS verfügbar. QR-Code 2 führt dann zur Webansicht; die installierte HTTPS-App und Push benötigen wieder HTTPS. Die Ports nur im Heimnetz freigeben.

**Bestehende Installation:** Ein Update oder eine neue IP ersetzt kein gültiges Zertifikat. Bei „nur HTTP“ für eine gewünschte Adresse einmal **Zertifikat erneuern → Neues Zertifikat erzeugen** wählen. Dann auf den Geräten das alte Zertifikat entfernen und das neue installieren. Nach Ablauf der zweijährigen Gültigkeit erzeugt der nächste Start ein neues Zertifikat. Der private CA-Schlüssel wird nach der Ausstellung verworfen. Nur die `.crt`-Datei weitergeben, niemals `daten/heimnetz.json` mit dem privaten Serverschlüssel.

### Beispiel: Forschung mit Lieferungen finanzieren

1. Unter **Wirtschaft → Rohstofftransport** das Forschungsziel als Zielplanet wählen, Lieferplaneten markieren, Reserven und Intervall festlegen und den Transport aktivieren.
2. Unter **Aufbau → Forschung** die gewünschte Technologie und Zielstufe wählen oder einen Forschungsauftrag vormerken.
3. Unter **Wirtschaft → Rohstofftransport** den Liefermodus **Nur Forschung** wählen und speichern.

Fehlen z. B. 150.000 Metall und 50.000 Kristall und sind bereits 40.000 Metall im Anflug, werden höchstens 110.000 Metall und 50.000 Kristall nachgefordert. Der Bot vergleicht den Treibstoff je gelieferter Einheit. Für die letzte Restmenge darf er die Mindestladung unterschreiten. Vor der Forschung wechselt er auf den Zielplaneten und prüft Labor und Rohstoffe. **Bau vor Forschung** bedient zuerst einen offenen Gebäudeauftrag. **Normaler Transport** liefert wieder Überschüsse.

### Ausbau und Wunschflotte

- **Ausbauplaner:** Vergleicht die Kosten der nächsten Stufe mit der zusätzlichen Stundenproduktion inklusive Energieeffekt. Der kürzeste Rückzahlungszeitraum gewinnt. Gebäude ohne direkten Mehrertrag folgen in Planreihenfolge. Die explizite Bauwarteschlange hat Vorrang.
- **Kolonien:** Auto-Bau und Kolonieentwicklung einschalten. Zielstufen je Planet eintragen. **Künftige Kolonien** gilt nur für Planeten, die nach Aktivierung hinzukommen und keinen eigenen Plan haben.
- **Wunschflotte:** Planet, Schiffstyp und Zielbestand hinzufügen. Eigene Schiffe im Flug zählen zum Heimat- bzw. Stationierungsplaneten. Die Werft muss frei sein. Bauvoraussetzungen, Rohstoffe und laufende Aufträge werden geprüft. Bei aktivem Sondennachschub verwaltet dieser die Sonden.

### Flotten und Verteidigung

- **Platzreservierung:** Bei acht Plätzen, einer Notfallreserve und zwei reservierten Transportplätzen können Routineangriffe höchstens fünf Plätze belegen. Laufende Transporte zählen gegen die Reservierung. Spionage hat ein eigenes Kontingent. Explizite Raids und manuelle Flüge bleiben eigenständig.
- **Farming:** Bevorzugt profitable erlaubte Ziele. Der Bot schätzt die Nachproduktion anhand zeitlich getrennter Aufklärungen und berücksichtigt Beute und Scanpausen. Ein Besitzerwechsel verwirft den bisherigen Zielwert. Reichweite, Zeitplan, Berichtspflicht und Simulation bleiben maßgeblich.
- **KI-Abfangen:** Rückkehrer derselben KI am selben Planeten innerhalb von 30 Sekunden können gemeinsam berücksichtigt werden. Mit aktiviertem Zweitflug plant der Bot von einem weiteren freigegebenen Startplaneten eine Ankunft etwa eine Sekunde nach der ersten Welle. Dafür müssen die erste Flotte eindeutig sichtbar, der Bericht aktuell und die zweite Simulation erfolgreich sein. Beide Starts unterliegen den Flottenlimits.
- **Kampf-Recycling:** Nur für bestätigte automatische Angriffe. Der Bot prüft freie Recycler, Reichweite, Treibstoff, Zeitfenster und den eingestellten Nachlauf. Ist kein rechtzeitiger Start möglich, entfällt der Flug. Ein tatsächliches Trümmerfeld ist vor dem Kampf nicht garantiert.
- **Notfallstrategie:** Standard ist der Saveflug. Im Simulationsmodus darf die Flotte nur bei einer einzelnen Welle, frischen passenden Spionagedaten und 100 verlustfreien Verteidigungssiegen bleiben. Sonst versucht der Bot die Rettung. Bei **Stationieren** bleiben die Schiffe auf dem ausgewählten unbedrohten eigenen Planeten; wenn das nicht möglich ist, versucht der Bot einen Saveflug.

### Profile und Wochenplan

Profile können laufende Automatikmodule einschränken, aber keine ausgeschalteten Module einschalten. Es gilt die lokale Serverzeit. Identische Start- und Endzeiten bedeuten einen ganzen Tag. Außerhalb des Fensters gilt das Grundprofil. Bestehende Zeit- und Schutzregeln gelten zusätzlich.

| Profil | Erlaubte Routineaktionen |
|---|---|
| Standard | Alle aktivierten Module |
| Wirtschaft | Aufbau, Forschung, Handel, Lieferungen, Kolonisation, Flottenbau, Recycling |
| Krieg | Kampf, Flottenbau, Recycling, Lieferungen |
| Farming | Kampf, Lieferungen, Recycling |
| Nacht | Aufbau, Forschung, Warteschlangen, Flottenbau |
| Urlaub | Standardmäßig keine Routineaktionen. Optional Bau/Forschung und Handel unter Defender freigeben. Kein Urlaubsmodus im Spiel. |

Notfallschutz, Nacht-Saveflug und separat geplante Raids laufen unabhängig vom Profil. Bereits gestartete Aufträge werden nicht abgebrochen.

### Daten und Wartung

Die Bilanz zeigt die letzten 60 Minuten, 24 Stunden und sieben Tage. Beute und Bonus stammen aus Kampfberichten, Verluste werden zu Grundkosten bewertet. Angriffstreibstoff zählt zum Startzeitpunkt. Unbeobachtete Starts können fehlen; die Anzeige nennt Berichte ohne zugeordneten Flugkostenbeleg. Der Rang bezieht sich auf die zuletzt gemeinsam gemeldeten Spieler. Fehlende Daten erscheinen als Strich. Die Tagesproduktion ist eine Hochrechnung.

Die Chronik speichert bis zu 6.000 Ereignisse für maximal 31 Tage. Rohberichte und verdichtete Statistiken sind getrennt. Der Wächter erneuert bei ausbleibenden Spieldaten die Verbindung und startet ausgefallene Timer erneut. Ein gestoppter oder pausierter Bot wird nicht gestartet.

**Tägliche Sicherung:** Unter `daten/<Konto>/sicherungen/` bleiben die letzten 14 Tagesstände mit Konfiguration, Plänen, Flugbuch und Statistiken erhalten. Zugangsdaten, Telegram-Token und Sitzungs-Cookies werden nicht in die Sicherung übernommen.

### Telegram einrichten

1. Über **@BotFather** einen Bot erstellen und den Chat mit dem Bot starten.
2. Auf dem Server das Token als Umgebungsvariable pro Konto hinterlegen, z. B. `NEBULA_TELEGRAM_KONTO_1`. Die benötigte Variable steht unter **Verwaltung → Wartung & Telegram**. Danach die EXE mit dieser Umgebung neu starten.
3. Die numerische Chat-ID eintragen, Telegram aktivieren und speichern. Der Bot sendet eine Bestätigung. Das Token wird weder ins Webformular eingegeben noch über die API ausgegeben.

Meldungen umfassen eingehende Angriffe, Kampfresultate, Verluste und Verbindungsabbrüche.

## Funktionen

Links stehen alle Module mit ihren Untermenüs. Der Spiel-Link öffnet SpacePioneers in einem eigenen Fenster. Mit ◐ zwischen heller und dunkler Ansicht wechseln. Die getrennte Testansicht mit Beispieldaten startet lokal über `node scripts/vorschau.js` auf `http://127.0.0.1:8799`.

| Bereich | Was er tut |
|---|---|
| **Übersicht** | Planeten, Ressourcen, Flotten, Labor und Modulstatus. Planet per Klick für Schnellaktionen auswählen. |
| **Imperium** | Bestände, Stundenproduktion, Gebäude, Schiffe, Verteidigung und Forschung vergleichen. Planetennamen öffnen die Bauplanung. |
| **Flüge & Aktivität** | Aktuelle Flüge mit Countdown; pro Konto bis zu 2.000 beobachtete eigene Flugabschnitte im Flugbuch und eine siebentägige Stundenansicht. |
| **Defender** | Eingehende Bedrohungen, geplante Rückrufe, Notfallschutz und Nachtfenster. |
| **Zielauswertung** | Neuester Bericht je Ziel aus den letzten 200 Spionageberichten, mit Suche, Sortierung und Übergabe an den Simulator. |
| **Berichte** | Kampf- und Spionageberichte einzeln aufklappen und löschen oder den gewählten Reiter leeren. Nur im Bot, pro Konto. Gelöschte IDs verhindern erneuten Import. Für aktive Raids benötigte Berichte bleiben erhalten. |
| **Auto-Forschung** | Unter Aufbau → Forschung Technologien anhaken, „Bis Stufe“ setzen (leer = Spielmaximum) und speichern. Erreichte Ziele werden übersprungen. Explizite Einzelaufträge in der Warteschlange sind unabhängig davon. |
| **Simulator** | Startplanet wählen, Spionagebericht laden oder Verteidigung eingeben und **⚡ Flottenmix optimieren**. Nur verfügbare, zum Angriff zugelassene Schiffe dieses Planeten zählen. Die Suche vergleicht reine und gemischte Flotten mit der Spielformel. Ab 90 % simulierten Siegen zählt die höchste Bilanz aus Beute + Bonus − Verlusten − Flugkosten (bei bekannter Strecke, 100 % Tempo). Trümmer zählen separat. Die besten Varianten werden mit bis zu 100 Durchläufen verglichen; bei großen Beständen ist die Suche eine Näherung. |
| **Warteschlange** | Explizite Queue für **Forschung / Gebäude / Schiffe / Verteidigung** — wird abgearbeitet, wenn Labor/Bauplatz/Werft frei; Unbezahlbares wird **gewartet**, nie übersprungen |
| **Raids** | **Spionage-First** (Standard): Sonden → Bericht → echte Sieg-Simulation → Angriff nur bei Sieg ≥ Schwelle · alternativ klassischer Zeitplan-Modus (Recycler zuerst, Angriffsflotte trifft kurz vor den Recyclern ein) |
| **Angriffsplan** | Startplaneten für KI- oder NPC-Ziele im eigenen Umkreis freigeben, nur im Angriffsfenster, mit Cooldown und Saveflug-Reserve |
| **Scanner** | Ganzes Universum: alle Planeten + Debris-Felder, echte Spielernamen, KI/Echt-Erkennung, Suche |
| **Log** | Alle Aktionen live im Terminal |
| **Verwaltung** | Konten, Zugangsdaten, Bot-Einstellungen, Wartung, Telegram und Updates |

## Trümmerfelder automatisch sammeln

Unter **Farming → Recycler & Trümmerfelder** lässt sich die [TF-Suche](http://127.0.0.1:8787/#@recycling) für jedes Konto getrennt einrichten. Sie ist standardmäßig ausgeschaltet.

1. Alle eigenen Planeten zulassen oder einzelne Startplaneten auswählen. Neben jedem Namen steht der verfügbare Bestand an Recyclern und Megarecyclern.
2. Mindestgröße, Mindestgewinn, Tritiumreserve und Fluggrenzen festlegen. **Vorschau berechnen** prüft auch ungespeicherte Eingaben, ohne Schiffe zu starten.
3. Die besten zwölf Routen vergleichen. Unter **Trümmerfelder automatisch sammeln** auf **Ja** stellen und **Speichern** drücken. Der laufende Bot prüft die Felder bei jedem Durchlauf.

| Zielauswahl | Wann sie sinnvoll ist |
|---|---|
| Netto pro Stunde | Für häufige kurze Flüge. Die Rechnung berücksichtigt auch die Rückflugzeit. |
| Größter Nettogewinn | Für möglichst viele Rohstoffe pro belegtem Flottenplatz und Flug. |
| Kürzester Hinflug | Wenn die Recycler möglichst schnell am Feld sein sollen. |

Der Bot berücksichtigt den Ökologie-Bonus und vergleicht normale Recycler, Megarecycler und gemischte Flotten. **Netto** ist die voraussichtliche Ladung aus Metall und Kristall abzüglich des Tritiums für beide Flugrichtungen. Andere Spieler können ein Feld vor der Ankunft leeren.

Standardmäßig startet höchstens ein Sammelflug pro Durchlauf. Der Bot hält mindestens einen Flottenplatz frei, berücksichtigt Zeitfenster und Reserven und wartet bei Bedrohungen. Er prüft das Ziel nach dem Planetenwechsel erneut. Bereits angeflogene Felder, aktive Raid-Ziele und vorgemerkte Kampfbergungen werden übersprungen. Die Zielpause gilt auch nach einem Neustart.

Im **Recycler-Manager** sind mehrere Starts pro Lauf und die gemeinsame Bergung großer Felder optional. Ein zweiter Start wartet auf die sichtbare Bestätigung des ersten und zieht dessen Laderaum von der verfügbaren Menge ab. Manuelle Flüge sperren das Ziel. Der Manager kann Recycler bis zu den gewählten Obergrenzen nachbauen und zwischen freigegebenen Einsatzorten verteilen.

### KI · Frachter und Trümmerfeld-Angriffe

Unter **Farming → Auto-Fight & Spionage** pro Konto aktivieren. Angriff und Recycler haben jeweils höchstens 360 Minuten Hinflug; Zeitplan, Rückkehrpuffer und kürzere eingestellte Grenzen gehen vor. Bestehende Konten behalten ihre Werte. Bis zu 200 Simulationen pro Finalflotte laufen in Blöcken zu höchstens 100.

- **Frachter:** Die Beuterate aus dem Spiel, der Laderaum der Kampfschiffe, verfügbare Frachter, Schiffslimits und die Logistikreserve bestimmen die Flotte. Standard: mindestens ein Frachter, 100 % Beuteabdeckung plus 10 % Puffer vor dem Kampf. Die Simulation bewertet die gemeinsame Flotte und prüft die durchschnittliche Restkapazität. Maximaler mittlerer Verlust: 10 % ihres Ressourcenwerts. Optional wird nach Gewinn pro Flugminute sortiert.
- **Nachschub:** Bei fehlendem Laderaum kann der Planer für 30 Minuten mittlere Frachter anfordern. Nur mit gesondert aktivierter Verlegung bzw. Nachbau und freigegebenen Standorten. Rückkehrer und vorhandene Werftaufträge werden berücksichtigt. Ein späterer Angriff benötigt wieder einen gültigen Scan.
- **Bergung:** Benötigt die Recycler-Automatik. Der Planer vergleicht Recycler, Megarecycler, Mischungen, zugelassene Herkunftsplaneten und Geschwindigkeiten. Er rechnet höchstens die ladbare Menge an, abzüglich Sicherheitsabschlag (Vorgabe 25 %) und Tritium. Vorgaben mit TF: 90 % bergbar, 98 % Siege, 100.000 RS netto, 5 Sekunden Nachlauf. Nur ein tatsächlich bestätigter Vorflug im Zeitfenster des frischen Berichts erlaubt die Anrechnung. Bei Abfang- und Verbandsflügen oder ohne passenden Vorflug muss sich der Kampf allein rechnen. Ein gestarteter Recycler kann leer zurückkehren, wenn der Angriff ausfällt.
- **Kontrolle:** Eine zusätzliche Sonde versucht 20–60 Sekunden vor Einschlag anzukommen. Bei passendem Bericht simuliert der Bot die gestartete Flotte erneut. Bei zu hohem Risiko oder negativer Bilanz erfolgt höchstens ein Rückrufversuch, ausschließlich mit vom Spiel bestätigter Bot-Flug-ID und passendem Liveflug. Kein Rückruf manueller Flüge.
- **Auswertung:** Die letzte Kalkulation und Abschlussbilanz stehen im Kampfmenü. Die letzten 20 eindeutig zugeordneten Bergungen können nach mindestens drei Messungen den Abschlag erhöhen. Die Abschlussmeldung nutzt die allgemeinen Gewinnmeldungen, nicht den separaten TF-Ranglisten-Webhook.

### KI-Locksystem

Im **Tarnmodus** darf der KI-Planer zwischen Lockflügen von einem freigegebenen Lockplaneten aus spionieren und nach passendem Bericht und erfolgreicher Simulation angreifen. Bei eingehender Spionage, Angriffen, laufenden Lockflügen oder einem manuellen Raid am Startplanet wartet er. Lokal blockierte Sonden lösen keine Scanpause aus. Im Modus **Falle** bleibt die Flotte reserviert.

Bei einsatzbereiter Lockflotte halten automatische Routineflüge zusätzlich zur Notfallreserve einen Platz für den Leertransport frei. Fehlt im Startfenster ein Platz, zeigt das Lockbuch die freien und reservierten Plätze. Bereits gestartete Flüge werden dafür nicht zurückgerufen.

Jetstream gilt bei eigenen Transporten und Stationierungen gemäß den geladenen Spielformeln. KI-Angriffe erhalten keinen Jetstream-Bonus. Der Bot prüft vor dem Angriff Flugzeit und Tritium erneut und plant Recycler mit ihrer eigenen Startphase.

**Defender → KI-Locksystem** (`/#honig`) ist pro Konto zunächst aus. Die Auswahl beschränkt sich auf eigene Planeten. „Fest“ nutzt den ersten markierten Planeten, „Größte Flotte“ den stärksten freigegebenen Standort, „Hybrid“ verlangt zusätzlich den Mindestanteil am gesamten Flottenwert inklusive fliegender Schiffe. Der Mindestanteil gilt auch bei fester Wahl.

1. **Beobachten & simulieren:** Keine Spielbefehle durch das Locksystem. Erfasst KI-Sonden und Angriffe auf allen ausgewählten Planeten und ergänzt eindeutig zugeordnete Überwachungsmeldungen aus den letzten 24 Stunden. Lernt pro KI und Planet den typischen Sondenabstand und die Zeit zwischen letztem Scan und Einschlag. Bei Spionage und ausreichend Zeit erscheint ein rechnerischer Leertransport im Protokoll. Die sonstigen Bot-Funktionen laufen weiter.
2. **Täuschung:** Kurz vor einem KI-Scan starten alle flugfähigen Schiffe ohne Fracht zu einem zweiten eigenen Planeten. Optional bleiben einige günstige Schiffe stehen. Ein normaler Saveflug würde automatisch Rohstoffe einladen. Der Bot wartet über zusammenhängende Sonden hinweg, bevor er den eindeutig zugeordneten Leertransport zurückruft. Bei eingehendem Angriff hat der Notfallschutz Vorrang.
3. **Honigtopf:** Während eines KI-Angriffs wird die Rückkehr nach den erkannten Kontrollsonden und vor dem Einschlag geplant. Ab drei Angriffen mit Kontrollsonden berücksichtigt „Adaptiv“ deren späte Scanzeitpunkte, den Sondenrhythmus, gemessene Antwortzeiten und die Mindestreserve. Ohne passende Daten beginnt die Planung mit 15 Sekunden Vorlauf. Solange der Hinflug läuft, wird das Rückruffenster neu berechnet. Bereits eingeleitete Rückflüge lassen sich nicht mehr verschieben. Nicht sichtbare oder sehr späte Sonden können die Flotte entdecken.

**Schutz:** Echte Starts benötigen laufenden Bot, aktive Saveflüge, freien Platz über der Reserve, ausreichenden Treibstoff, ein zulässiges Zeitfenster und ausgeschalteten KI-Testmodus. Die Flotte bleibt für Routineflüge reserviert. Manuelle Befehle und Raids bleiben möglich. Der Honigtopf lässt einen Angriff nur bei eindeutigem Gegner, frischen Forschungsdaten, 100 simulierten Verteidigungssiegen und eingehaltenen Verlust- und Vernichtungsgrenzen durch. Fremdanflüge und mehrere Wellen haben keine solche Freigabe. Bei Unsicherheit gilt die normale Notfallstrategie. Ein abgelehnter oder unbestätigter Rückruf wird nicht blind wiederholt. Beim Ausschalten während eines Leertransports bleibt der natürliche Rückflug bestehen. Nacht-Sammelflüge gehen vor.

**Optionen im Honigtopf:** Defensive Aufklärung nutzt aktive Starts aus dem Angriffsplan, Sondenlimits und Scanpausen. Verstärkung erfordert zusätzlich die freigegebenen Einsatzorte und Verstärkung unter „Wertschutz“. Für Köderlieferungen müssen Transporte mit Quellen und Reserven eingerichtet sein. Zielmengen begrenzen den Nachschub; der Köderschutz stellt konkurrierende automatische Ausgaben zurück. Die TF-Bergung kann Recycler eines anderen Planeten für die Zeit nach dem Einschlag starten und bestätigte Restfelder nach einem Sieg erneut prüfen. Es gelten Recycler-Grenzen, Flottenplätze und Wartezeiten. Geborgene Rohstoffe landen zunächst am Startort der Recycler. Ein separater Discord-Webhook ist optional.

**Auswertung:** Je Konto bleiben die letzten 1.500 Anflüge und 500 Protokolleinträge gespeichert. Die Bilanz zeigt beobachtete Verteidigungen, Verluste vor Wiederaufbau, zugeordnete Recycler-Rückflüge und Flugkosten. Eine abwesende Flotte beweist nicht, was die KI gesehen hat. Der Ködervergleich zählt den letzten passenden Scan vor dem Start eines Angriffs derselben KI innerhalb von 30 Minuten. Eine hohe Quote ist keine Garantie für weitere Angriffe oder vollständige Bergung.

### Discord-Rangliste

1. In Discord im gewünschten Kanal unter **Integrationen → Webhooks** einen eigenen Webhook erstellen und dessen URL kopieren.
2. Unter **Farming → Discord · TF Top 20** beim gewünschten Konto die URL eintragen, automatisches Posten einschalten und speichern.
3. **Um 00:00, 04:00, 08:00, 12:00, 16:00 und 20:00 Uhr (Serverzeit)** erscheint eine Nachricht mit höchstens 20 aktuellen Trümmerfeldern, absteigend nach Metall + Kristall, unabhängig von den Fluggrenzen. Positionen in bekannten eigenen Systemen bleiben verborgen. Der Versand beginnt zum nächsten festen Termin. Verpasste Termine oder Termine ohne aktuelle Daten entfallen.

15 Sekunden vor dem Termin ruft der Bot über eine kurzzeitige, nur lesende Spielverbindung frische Trümmerfelder ab. Bei einem Fehler oder Neustart versucht er es direkt zum Termin erneut. Er nutzt den neuesten Stand aus Abruf und laufender Verbindung, nur wenn er weniger als fünf Minuten alt ist. Im Versandstatus steht der Datenstand des letzten zugestellten Reports.

Der Versandtermin übersteht Neustarts. Die Adresse bleibt lokal in `daten/<Konto>/discord-tf.json` und wird beim erneuten Öffnen nicht zurückgegeben. Ein leeres Adressfeld behält den bisherigen Webhook. **Webhook löschen** entfernt ihn. Für allgemeine Benachrichtigungen einen anderen Webhook verwenden.

**Kampf-Recycling** bleibt separat schaltbar. Es plant eine Ankunft nach einem bestätigten Bot-Angriff. Die maximale Schiffszahl und die maximale Hinflugzeit gelten für beide Funktionen.

## Automatik-Regeln

- **Transportprüfung**: Fällige Lieferungen haben Vorrang vor neuen Routineangriffen und Recycling. Sonden nutzen separate Plätze. Eine Flottenreserve bleibt frei. Die Transportseite nennt je Quelle den Wartegrund. Nach eindeutiger Ablehnung wird frühestens nach zwei Minuten erneut geprüft, bei unklarer Bestätigung erst nach dem eingestellten Intervall.

- **Defender → KI-Abfangsystem**: Im aktiven KI-Modus berechnet der Bot für beobachtete reguläre KI-Angriffe die Rückkehr zum Ursprungsplaneten aus Einschlag plus Hinflugdauer. Zielankunft standardmäßig 10 Sekunden später (3–120 s). Ein eigener Start kann vor dem Einschlag liegen. Dann zählt die gesamte anfliegende Flotte zusätzlich zur gescannten Verteidigung; nach dem Einschlag braucht der Bot einen eindeutigen Kampfbericht mit Überlebenden. Ohne frischen Spionagebericht, bei verpasstem Startfenster oder verletzten Kampfgrenzen kein Abfangstart. Der Notfall-Saveflug hat Vorrang. Netzwerk- und Serverlaufzeit können den tatsächlichen Einschlag verschieben.

- **Wirtschaft → Rohstofftransport**: Ausbauziel und Lieferplaneten auswählen, Reserven je Rohstoff, Mindestladung, Frachterlimit und Intervall je Quelle einstellen und aktivieren. Standardmäßig aus. Pro Lauf maximal eine Lieferung mit leerem Rückflug. Bei aktivem Zeitplan muss der Rundflug ins Angriffsfenster passen. Bei Gefahr, laufendem Transport der Quelle oder fehlendem Reserveplatz wartet der Bot.
- **Flotten → Aktuelle Flüge → Fremde Flotten**: Zeigt ausschließlich vom Server gemeldete laufende Flüge mit Ziel und Ankunft. Der Filter „KI-Rückflüge“ zeigt tatsächliche Rückwege, keine Vorhersagen.

- **Schiffe & Sonden**: Standardmäßig gilt der Zielbestand für das gesamte Konto. Optional gilt er pro freigegebenem Startplaneten. Unterwegs befindliche und bestellte Sonden zählen mit. Der Bot baut höchstens die fehlende und vor Ort bezahlbare Menge. Den letzten Werftcheck siehst du direkt unter den Einstellungen.
- **Farming → Auto-Fight & Spionage → Nur ausgewählte Spieler**: Namen oder Koordinate suchen, einzelne Planeten markieren und speichern. Nur im Spielermodus werden diese Ziele automatisch gescannt. Ohne Auswahl keine Starts. Besitzerwechsel sperren das Ziel. Es gelten die gleichen Berichts-, Simulations-, Testmodus-, Zeit- und Flottengrenzen wie für KI-Ziele.

- **Farming → Auto-Fight & Spionage**: Nur NPC (Standard), nur KI, nur ausgewählte Spieler oder Automatisch (NPC → KI bei einstellbarer Punktzahl, spätestens 35.000). Nur markierte Startplaneten, sobald Planeinträge existieren. Ohne Einträge gilt der konfigurierte Startplanet. Im Angriffsplan sind Radius, Pause, Priorität und NPC-Frachter pro Planet einstellbar.
- **KI**: Sonden nur zu KI-Zielen. Nur ein eindeutig zugehöriger Bericht mit Flotte, Verteidigung, Forschung und Ressourcen zählt. Standard: 24 h Scanpause, Bericht bis 5 Minuten, mindestens 90 % Siege in 50 finalen Simulationen und positive Bilanz. Diese Werte sowie Verlustlimit, Tritium, Flottengröße, Hinflugzeit (bis 360 Minuten bzw. 21.600 Sekunden), Platzreserve und Puffer sind anpassbar. Pro Schiffstyp: leer = verfügbarer Bestand, 0 = ausschließen, sonst Höchstzahl. **Testmodus** startet echte Sonden, simuliert und protokolliert, aber sendet keine KI-Angriffsflotte.
- **1 Freier Flottenplatz bleibt immer** als Saveflug-Reserve
- **Nachtruhe:** Zeitplaner und Saveflüge aktivieren, Start und Rückkehr einstellen. Ein Sammel-Saveflug pro Konto und Nacht sichert alle verfügbaren Schiffe auf Planeten mit genug Tritium. Das Spiel übernimmt die Rückkehr (21:00–04:30 = 450 Minuten). Bei verspätetem Start wird die Restzeit auf 10 Minuten abgerundet, unter 60 Minuten entfällt der Start. Laufende Sammelflüge zählen bereits für die Nacht. Übersprungene Planeten stehen im Zeitplaner und im Log.
- **Defender → Saveflüge:** Notfallstart standardmäßig spätestens 30 Sekunden vor dem Einschlag (3 Sekunden Vorlauf für Wechsel und Netz), Rückruf 3 Minuten **nach dem Einschlag**. Der Rückflug dauert nochmals so lange wie der bisherige Hinflug. Bei nahen Wellen verschiebt sich der Rückruf. Voraussetzung: laufender, verbundener Bot, freier Platz und bezahlbare Route. Spät erkannte Angriffe lösen sofort einen Versuch aus.
- **Warnungen:** Oben auf jeder Seite stehen Zielplanet, Angreifer, Ankunft, Restzeit und Schutzstatus. Zusätzlich sind betroffene Planetenkarten markiert. Spionage löst keinen Saveflug aus. Unter Defender → Saveflüge gibt es eine lokale Vorschau.
- Forschung: niedrigste freigegebene Stufe zuerst, individuelle Ziele und explizite Warteschlange beachten. Nur bei freiem Labor und ausreichenden Rohstoffen am aktiven Planeten.
- Bau: explizite Pläne und Zielstufen haben Vorrang. Ohne Plan gelten am konfigurierten Hauptplaneten die Alpha-Ziele.
- Meldung nur bei Beute/Aktion/Bedrohung/neuem Blocker — sonst Stille
- Befehls-Whitelist im Client. `flugAbbrechen` ist ausschließlich intern für eindeutig zugeordnete Notfall-Hinflüge freigegeben, nicht über die allgemeine Flotten-API.

## Automatik-Module (pro Lauf)

| Modul | Default | Regel |
|---|---|---|
| 🛰 Auto-Spionage | an | 3 Sonden → nächster unausgespähter NPC-4 (24-h-Cooldown, max. 1 Start/Lauf) |
| ⛓ Warteschlangen | — | Forschung → Gebäude → Schiffe → Verteidigung, je 1 Auftrag pro Platz/Lauf |
| ⚡ Minen-Optimierung | an | Die Leistungsregelung drosselt bei Bedarf. Unabhängig davon prüft der Bot vor jeder Minenstufe den Energiebedarf aller Minen bei 100 % Leistung. |
| 🛡 Auto-Verteidigung | an | Unter Minimum (Default 10× Flak) → Ladung (5×) bauen, max. 1/Lauf |
| 🏭 Auto-Kraftwerke | an | Bei prognostiziertem Defizit zuerst ein bezahlbares Kraftwerk bauen. Ohne Freigabe wartet die Mine. Einträge in der Warteschlange bleiben erhalten. |
| 🛰 Auto-Sonden | an | Unter Zielbestand die bezahlbare Fehlmenge in einer freien Werft nachbauen |
| 💹 Auto-Verkauf | aus | Überschuss über Schwelle → an Handelsposten (1 Transaktion/Lauf, min. 1000) |
| 🛸 Auto-Kolonisation | aus | Nächste freie Universums-Position (Koloniesschiff + Flugzeit-Check) |

## Wichtige Hinweise

- Der Bot ist eine **zweite Sitzung** — die Browser-Anmeldung kann dadurch abgemeldet werden (einfach neu anmelden).
- Raids sind einmalige Aufträge. Manuell oder zum eingetragenen Termin starten. Nach dem letzten bestätigten Start verschwindet der Auftrag aus der Liste und der Startplanet ist wieder für das Locksystem frei. Bereits fliegende Schiffe bleiben im Flugbuch sichtbar. Keine automatische Wiederholung, auch nicht nach einem Neustart. Bei fehlender Bestätigung zuerst das Flugbuch prüfen.
- Die Spielverbindung gilt erst mit aktuellem vollständigem Spielstand als bereit. Nach 45 Sekunden ohne Spieldaten wird sie neu aufgebaut. Alte Verbindungen dürfen keine Daten mehr überschreiben. Bei ungültiger Sitzung ist eine erneute Anmeldung erforderlich.

## Dateien

- `daten/<Konto>/config.json` — Einstellungen · `bot-state.json` — Laufzustand und Schutzflüge
- `daten/<Konto>/chronik.json` — Bilanz, KI-Beobachtungen und Punkte · `flugbuch.json` — beobachtete eigene Flüge
- `berichte.json` — Kampf-/Spionageberichte · `raids.json` — Raid-Automationen
- `session.json` — nur Sitzungs-Cookie · `bot.log` — Protokoll (rotiert ab 512 KB)
- `lib/referenz/` — offline Fallback der Spieldaten
