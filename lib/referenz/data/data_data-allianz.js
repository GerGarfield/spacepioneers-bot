// data-allianz.js
// SpacePioneers Mini - Allianz-Konstanten und Rechte-Matrix
// Stand: 1.08-Allianz-A, Teil von Aenderung C
// Zweck: Zentrale Konstanten fuer das Allianzsystem. Keine Logik,
// keine UI, keine Speicherung - nur Definitionen.

'use strict';

// ---------------------------------------------------------------------------
// Raenge
// ---------------------------------------------------------------------------
// 1 = Allianzleitung (Gruender / Nachfolger)
// 2 = Offizier
// 3 = Mitglied
// 4 = Novize
const ALLIANZ_RANG = {
  LEITUNG:  1,
  OFFIZIER: 2,
  MITGLIED: 3,
  NOVIZE:   4
};

const ALLIANZ_RANG_NAMEN = {
  1: 'Allianzleitung',
  2: 'Offizier',
  3: 'Mitglied',
  4: 'Novize'
};

const ALLIANZ_RANG_BESCHREIBUNG = {
  1: 'Volle Rechte: Name/Beschreibung ändern, Ränge verteilen, Kasse verwalten, Allianzsteuer festlegen, Diplomatie, Mitglieder kicken, Allianz auflösen.',
  2: 'Offizier: Diplomatie bearbeiten (Krieg, Pakte, Bündnisse), Ressourcen aus der Kasse auszahlen – an alle oder an ein Mitglied (max. 20 % pro Auszahlung, 1× pro Tag), Mitglieder kicken.',
  3: 'Mitglied: Darf alles einsehen (auch die Diplomatie), Chat nutzen, Mails senden, in die Kasse einzahlen. Keine Verwaltungsrechte.',
  4: 'Novize: Darf ausschließlich die Mitgliederliste einsehen.'
};

// ---------------------------------------------------------------------------
// Rechte-Matrix
// ---------------------------------------------------------------------------
const ALLIANZ_RECHTE = {
  NAME_AENDERN:            rang => rang === ALLIANZ_RANG.LEITUNG,
  BESCHREIBUNG_AENDERN:    rang => rang === ALLIANZ_RANG.LEITUNG,

  MITGLIEDERLISTE_SEHEN:   rang => rang >= 1 && rang <= 4,
  RAENGE_VERTEILEN:        rang => rang === ALLIANZ_RANG.LEITUNG,
  MITGLIED_KICKEN:         rang => rang === ALLIANZ_RANG.LEITUNG || rang === ALLIANZ_RANG.OFFIZIER,
  EINLADUNG_SENDEN:        rang => rang === ALLIANZ_RANG.LEITUNG || rang === ALLIANZ_RANG.OFFIZIER,
  BEWERBUNG_ANNEHMEN:      rang => rang === ALLIANZ_RANG.LEITUNG || rang === ALLIANZ_RANG.OFFIZIER,
  BEWERBUNG_ABLEHNEN:      rang => rang === ALLIANZ_RANG.LEITUNG || rang === ALLIANZ_RANG.OFFIZIER,
  NACHFOLGER_ERNENNEN:     rang => rang === ALLIANZ_RANG.LEITUNG,
  ALLIANZ_AUFLOESEN:       rang => rang === ALLIANZ_RANG.LEITUNG,

  DIPLO_SEHEN:             rang => rang >= 1 && rang <= 3,   /* Diplomatie-Reiter für alle außer Novizen */
  DIPLO_BEARBEITEN:        rang => rang === ALLIANZ_RANG.LEITUNG || rang === ALLIANZ_RANG.OFFIZIER,

  KASSE_SEHEN:             rang => rang >= 1 && rang <= 4,
  KASSE_EINZAHLEN:         rang => rang >= 1 && rang <= 4,
  KASSE_AUSZAHLEN:         rang => rang === ALLIANZ_RANG.LEITUNG || rang === ALLIANZ_RANG.OFFIZIER,

  CHAT_SEHEN:              rang => rang >= 1 && rang <= 3,
  CHAT_SCHREIBEN:          rang => rang >= 1 && rang <= 3,
  MAIL_SENDEN:             rang => rang >= 1 && rang <= 4,
  STEUER_SETZEN:           rang => rang === ALLIANZ_RANG.LEITUNG   /* allianzsteuer.js */
};

function allianzHatRecht(rang, rechtKey) {
  const pruefung = ALLIANZ_RECHTE[rechtKey];
  if (typeof pruefung !== 'function') return false;
  if (typeof rang !== 'number' || rang < 1 || rang > 4) return false;
  return pruefung(rang) === true;
}

// ---------------------------------------------------------------------------
// Limits und Struktur-Konstanten
// ---------------------------------------------------------------------------
const ALLIANZ_MAX_MITGLIEDER = 25;
const ALLIANZ_MAX_MITGLIEDER_KI_TESTPHASE = true;
const ALLIANZ_MEHRFACH_MITGLIEDSCHAFT = false;

const ALLIANZ_AUSZAHLUNG_MAX_PROZENT_OFFIZIER = 20;
const ALLIANZ_AUSZAHLUNG_MAX_PRO_TAG = true;
const ALLIANZ_AUSZAHLUNG_LEITUNG_UNLIMITIERT = true;

const ALLIANZ_KASSE_RESSOURCEN = ['metall', 'kristall', 'tritium'];
const ALLIANZ_KRIEG_BONUS_PROZENT = 10;   /* Krieg: Bonus auf Beute/Recycling für die Allianzkasse (allianzdiplomatie.js) */

const ALLIANZ_ONLINE_MARKER_OFFEN = '( )';
const ALLIANZ_ONLINE_MARKER_ONLINE = '(o)';

function allianzStandardStruktur(gruenderId, name, beschreibung) {
  return {
    id: 'allianz_' + Date.now() + '_' + Math.floor(Math.random() * 100000),
    name: String(name || '').trim(),
    beschreibung: String(beschreibung || '').trim(),
    gruenderId: gruenderId,
    erstellt: Date.now(),
    mitglieder: [
      { spielerId: gruenderId, rang: ALLIANZ_RANG.LEITUNG, beitritt: Date.now(), online: true }
    ],
    kasse: { metall: 0, kristall: 0, tritium: 0 },
    steuer: 0,             /* Allianzsteuer in % (allianzsteuer.js) */
    steuerEinnahmen: {},
    diplo: {},
    chat: [],
    mails: [],
    einladungen: [],
    bewerbungen: []
  };
}

if (typeof window !== 'undefined') {
  window.ALLIANZ_RANG = ALLIANZ_RANG;
  window.ALLIANZ_RANG_NAMEN = ALLIANZ_RANG_NAMEN;
  window.ALLIANZ_RANG_BESCHREIBUNG = ALLIANZ_RANG_BESCHREIBUNG;
  window.ALLIANZ_RECHTE = ALLIANZ_RECHTE;
  window.allianzHatRecht = allianzHatRecht;
  window.ALLIANZ_MAX_MITGLIEDER = ALLIANZ_MAX_MITGLIEDER;
  window.ALLIANZ_MAX_MITGLIEDER_KI_TESTPHASE = ALLIANZ_MAX_MITGLIEDER_KI_TESTPHASE;
  window.ALLIANZ_MEHRFACH_MITGLIEDSCHAFT = ALLIANZ_MEHRFACH_MITGLIEDSCHAFT;
  window.ALLIANZ_AUSZAHLUNG_MAX_PROZENT_OFFIZIER = ALLIANZ_AUSZAHLUNG_MAX_PROZENT_OFFIZIER;
  window.ALLIANZ_AUSZAHLUNG_MAX_PRO_TAG = ALLIANZ_AUSZAHLUNG_MAX_PRO_TAG;
  window.ALLIANZ_AUSZAHLUNG_LEITUNG_UNLIMITIERT = ALLIANZ_AUSZAHLUNG_LEITUNG_UNLIMITIERT;
  window.ALLIANZ_KASSE_RESSOURCEN = ALLIANZ_KASSE_RESSOURCEN;
  window.ALLIANZ_KRIEG_BONUS_PROZENT = ALLIANZ_KRIEG_BONUS_PROZENT;
  window.ALLIANZ_ONLINE_MARKER_OFFEN = ALLIANZ_ONLINE_MARKER_OFFEN;
  window.ALLIANZ_ONLINE_MARKER_ONLINE = ALLIANZ_ONLINE_MARKER_ONLINE;
  window.allianzStandardStruktur = allianzStandardStruktur;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ALLIANZ_RANG, ALLIANZ_RANG_NAMEN, ALLIANZ_RANG_BESCHREIBUNG,
    ALLIANZ_RECHTE, allianzHatRecht,
    ALLIANZ_MAX_MITGLIEDER, ALLIANZ_MAX_MITGLIEDER_KI_TESTPHASE,
    ALLIANZ_MEHRFACH_MITGLIEDSCHAFT,
    ALLIANZ_AUSZAHLUNG_MAX_PROZENT_OFFIZIER,
    ALLIANZ_AUSZAHLUNG_MAX_PRO_TAG,
    ALLIANZ_AUSZAHLUNG_LEITUNG_UNLIMITIERT,
    ALLIANZ_KASSE_RESSOURCEN,
    ALLIANZ_ONLINE_MARKER_OFFEN, ALLIANZ_ONLINE_MARKER_ONLINE,
    allianzStandardStruktur
  };
}