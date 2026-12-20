# NEBULA-KOMMANDO — SpacePioneers Bot

Eigenständiger Bot mit eigener Web-Oberfläche. Verbindet sich direkt per WebSocket
mit spacepioneers.net (keine Browser-Automation) und nutzt die **echten Spiel-Formeln**
(data/formeln/kampf.js vom Server, täglich frisch geladen) für Kosten, Bauzeiten,
Flugzeiten und die Kampf-Simulation.

## Start

```
cd "E:\AI Projekte\spacepioneers-bot"
npm start
```

Dann im Browser öffnen: **http://127.0.0.1:8787** (nur localhost erreichbar)

1. Im Anmelde-Terminal Spielername + Passwort eingeben.
   → Passwort wird **nie** gespeichert, nur das Sitzungs-Cookie (`session.json`).
2. ▶ **Start** drücken — der Bot arbeitet alle 60 s (Intervall einstellbar).

## Funktionen

| Bereich | Was er tut |
|---|---|
| **Zentrale** | Planeten (Reserven, Energie, Schiffe, Bauaufträge), Flotten, Labor-Status; Bot-Steuerung; **Schnellaktionen** (Sammel-Saveflug, Spionage → NPC-4, Kolonisation, Minen-Check) |
| **Berichte** | Kampf- & Spionageberichte werden automatisch abgerufen + gespeichert (`berichte.json`) |
| **Simulator** | Echte Spiel-Kampf-Simulation (durchschnitt aus bis zu 100 Durchläufen); Verteidiger direkt aus Spionagebericht; **⚡ Auto-Flottenstärke** (rechnet kleinste Menge mit ≥90 % Sieg + positiver Bilanz) |
| **Warteschlange** | Explizite Queue für **Forschung / Gebäude / Schiffe / Verteidigung** — wird abgearbeitet, wenn Labor/Bauplatz/Werft frei; Unbezahlbares wird **gewartet**, nie übersprungen |
| **Raids** | Gespeicherte Automation: **Recycler fliegen zuerst**, Angriffsflotte wird zeitversetztcalculiert und trifft **kurz vor den Recyclern** ein (Lead einstellbar, Default 60 s) |
| **Log** | Alle Aktionen live im Terminal |
| **Einstellungen** | Alle Automatik-Schalter inkl. Verteidigungs-Regel, Sonden-Zielbestand, Verkaufschwellen |

## Automatik-Regeln (wie vereinbart)

- Angriff nur auf **NPC-Position-4** („Unbekannt"), immer **genau 10 Mittlere Frachtschiffe**, nie auf Spieler
- **1 Freier Flottenplatz bleibt immer** als Saveflug-Reserve
- Bei incoming attack: Saveflug aller Schiffe auf den weitesten unbedrohten Planeten, Rückflug 15 min nach Impact
- Forschung nur **Waffensystem / Schildsysteme / Materialforschung**, nur wenn Labor frei, nie Abbrechen
- Bau: max. 1 Bezahlbares pro Kolonie pro Lauf; Alpha nur Werft/Produktionsanlage (Ziel Lv. 6)
- Meldung nur bei Beute/Aktion/Bedrohung/neuem Blocker — sonst Stille
- Harte Befehls-Whitelist im Client: nur `planetWechseln, angriff, transport, saveflug, recyclen, bauen, forschen, spionage, kolonisieren, verteidigungBauen, minenLeistung, sammelsaveflug, anPostenVerkaufen, schiffeBauen`

## Automatik-Module (pro Lauf)

| Modul | Default | Regel |
|---|---|---|
| 🛰 Auto-Spionage | an | 3 Sonden → nächster unausgespähter NPC-4 (24-h-Cooldown, max. 1 Start/Lauf) |
| ⛓ Warteschlangen | — | Forschung → Gebäude → Schiffe → Verteidigung, je 1 Auftrag pro Platz/Lauf |
| ⚡ Minen-Optimierung | an | Energie-Defizit → Minenleistung in 10er-Schritten senken (zurück auf 100 %, wenn genug da) |
| 🛡 Auto-Verteidigung | an | Unter Minimum (Default 10× Flak) → Ladung (5×) bauen, max. 1/Lauf |
| 🏭 Auto-Kraftwerke | an | Defizit bleibt → Kraftwerk bauen (nur bei freiem Bauplatz) |
| 🛰 Auto-Sonden | an | Bestand unter Ziel (30) →charge nachbauen (nur bei freier Werft) |
| 💹 Auto-Verkauf | aus | Überschuss über Schwelle → an Handelsposten (1 Transaktion/Lauf, min. 1000) |
| 🛸 Auto-Kolonisation | aus | Nächste freie Universums-Position (Koloniesschiff + Flugzeit-Check) |

## Wichtige Hinweise

- Der Bot ist eine **zweite Sitzung** — die Browser-Anmeldung kann dadurch abgemeldet werden (einfach neu anmelden).
- Läuft gleichzeitig die alte OpenCode-15-Minuten-Automation, verhindert die Ziel-Exklusionsliste doppelte Angriffe.
- Raid-Ziele: Bot-Start erfordert manuelles Starten jedes Raids (keine Auto-Schleichschleifen auf Spieler).

## Dateien

- `config.json` — Einstellungen · `bot-state.json` — Gedachtnis (Exclusions, Saveflüge)
- `berichte.json` — Kampf-/Spionageberichte · `raids.json` — Raid-Automationen
- `session.json` — nur Sitzungs-Cookie · `bot.log` — Protokoll (rotiert ab 512 KB)
- `lib/referenz/` — offline Fallback der Spieldaten