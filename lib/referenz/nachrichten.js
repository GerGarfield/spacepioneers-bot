/* =========================================================
   nachrichten.js — Postfach eines Spielers (Logik, ohne Browser)
   - aus render-planet-nachrichten.js und
     render-spielersuche.js herausgelöst, damit diese Aktionen
     als Befehle auch auf einem Server laufen.

   Alle Funktionen arbeiten im Kontext des aktuellen Spielers
   (state.nachrichten) und liefern { ok, grund? }.
   - loescheNachricht(id)
   - loescheNachrichten(ids)
   - markiereNachrichtGelesen(id)
   - sendePrivatNachricht(anId, betreff, text)
       KI: Nachricht landet nur als "Gesendet" beim Absender
       Mensch: zusätzlich als eingehende Nachricht beim Empfänger
   
   - sendeRundschreiben(betreff, text)    Admin → alle menschlichen Spieler
   - sendeSupportNachricht(betreff, text) Spieler → Postfach aller Admins
   - newsHinzufuegen(titel, text), newsLoeschen(id)  Neuigkeiten der Startseite (state.news)
   - Begrüßungsnachricht für neue Spieler
   - BEGRUESSUNG_BETREFF / BEGRUESSUNG_TEXT
   - sendeBegruessung(spielerId)  legt die Begrüßung ins Postfach (aus spielerAnlegen),
       Absender ist der erste Admin (Gazkul), damit man direkt antworten kann
   ========================================================= */

const PRIVAT_BETREFF_MAX = 80;
const PRIVAT_TEXT_MAX = 2000;
const NACHRICHTEN_MAX = 200;

function loescheNachricht(id) {
  const idx = (state.nachrichten || []).findIndex(n => n.id === id);
  if (idx === -1) return { ok: false, grund: 'Nachricht nicht gefunden.' };
  state.nachrichten.splice(idx, 1);
  spielGeaendert({ anzeigen: false });
  return { ok: true, anzahl: 1 };
}

function loescheNachrichten(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return { ok: true, anzahl: 0 };
  const set = new Set(ids);
  const vorher = state.nachrichten.length;
  state.nachrichten = (state.nachrichten || []).filter(n => !set.has(n.id));
  const anzahl = vorher - state.nachrichten.length;
  spielGeaendert({ anzeigen: false });
  return { ok: true, anzahl };
}

function markiereNachrichtGelesen(id) {
  const msg = (state.nachrichten || []).find(n => n.id === id);
  if (!msg) return { ok: false, grund: 'Nachricht nicht gefunden.' };
  if (!msg.gelesen) {
    msg.gelesen = true;
    spielGeaendert({ anzeigen: false });
  }
  return { ok: true };
}

function _privatNachrichtAblegen(eintrag) {
  if (!state.nachrichten) state.nachrichten = [];
  state.nachrichten.unshift(eintrag);
  if (state.nachrichten.length > NACHRICHTEN_MAX) state.nachrichten.length = NACHRICHTEN_MAX;
}

function sendePrivatNachricht(anId, betreff, text) {
  const t = String(text || '').trim().slice(0, PRIVAT_TEXT_MAX);
  if (!t) return { ok: false, grund: 'Die Nachricht ist leer.' };
  const ich = state.aktuellerSpieler;
  if (anId === ich || anId === state.spielerName) return { ok: false, grund: 'Du kannst dir nicht selbst schreiben.' };
  const istKi = !!(state.ki && state.ki[anId]);
  const istMensch = istMenschBesitzer(anId);
  if (!istKi && !istMensch) return { ok: false, grund: 'Spieler nicht gefunden.' };
  const b = String(betreff || '').trim().slice(0, PRIVAT_BETREFF_MAX);
  const anName = istMensch ? spielerDaten(anId).spielerName : (state.ki[anId].name || anId);
  const titel = b || '(kein Betreff)';
  const jetzt = Date.now();
  _privatNachrichtAblegen({
    id: 'msg_' + jetzt + '_' + Math.random().toString(36).slice(2, 7),
    typ: 'privat', richtung: 'aus', zeit: jetzt, gelesen: true,
    titel, anId, anName, text: t
  });
  log(`✉️ Nachricht an ${anName} gesendet.`);
  /* Menschliche Empfänger bekommen die Nachricht in ihr Postfach */
  if (istMensch) {
    const vonName = state.spielerName;
    mitSpieler(anId, () => {
      _privatNachrichtAblegen({
        id: 'msg_' + jetzt + '_' + Math.random().toString(36).slice(2, 7),
        typ: 'privat', richtung: 'ein', zeit: jetzt, gelesen: false,
        titel, vonId: ich, vonName, text: t
      });
      log(`✉️ Neue Nachricht von ${vonName}.`);
    });
  }
  spielGeaendert({ anzeigen: false });
  return { ok: true };
}

/* ---------- 1.13 — Rundschreiben, Support, Neuigkeiten ---------- */
const NEWS_MAX = 50;
const SUPPORT_PRO_STUNDE = 5;
const _supportZeiten = {}; // spielerId → [zeitstempel] (nur im Speicher, gegen Überflutung)

function _nachrichtId(jetzt) { return 'msg_' + jetzt + '_' + Math.random().toString(36).slice(2, 7); }

/* Admin schreibt an alle menschlichen Spieler (Kontext: der Admin) */
function sendeRundschreiben(betreff, text) {
  const t = String(text || '').trim().slice(0, PRIVAT_TEXT_MAX);
  if (!t) return { ok: false, grund: 'Die Nachricht ist leer.' };
  const titel = '📢 ' + (String(betreff || '').trim().slice(0, PRIVAT_BETREFF_MAX) || 'Information');
  const ich = state.aktuellerSpieler, vonName = state.spielerName + ' (Administration)', jetzt = Date.now();
  const empfaenger = alleSpielerIds().filter(id => id !== ich);
  for (const id of empfaenger) {
    mitSpieler(id, () => {
      _privatNachrichtAblegen({ id: _nachrichtId(jetzt), typ: 'privat', richtung: 'ein', zeit: jetzt, gelesen: false,
        titel, vonId: ich, vonName, text: t, rundschreiben: true });
      log('📢 Neue Nachricht der Administration.');
    });
  }
  _privatNachrichtAblegen({ id: _nachrichtId(jetzt), typ: 'privat', richtung: 'aus', zeit: jetzt, gelesen: true,
    titel, anId: ich, anName: 'Alle Spieler (' + empfaenger.length + ')', text: t, rundschreiben: true });
  spielGeaendert({ anzeigen: false });
  return { ok: true, anzahl: empfaenger.length };
}

/* Spieler schreibt an den Support (= Postfach aller Admins) */
function sendeSupportNachricht(betreff, text) {
  const t = String(text || '').trim().slice(0, PRIVAT_TEXT_MAX);
  if (!t) return { ok: false, grund: 'Die Nachricht ist leer.' };
  const ich = state.aktuellerSpieler;
  const admins = alleSpielerIds().filter(id => istAdmin(id));
  if (admins.length === 0) return { ok: false, grund: 'Der Support ist nur im Online-Spiel erreichbar (oder per E-Mail: games-studio@gmx.de).' };
  if (admins.length === 1 && admins[0] === ich) return { ok: false, grund: 'Du bist selbst der Support.' };
  const jetzt = Date.now();
  const zeiten = (_supportZeiten[ich] || []).filter(z => jetzt - z < 3600 * 1000);
  if (zeiten.length >= SUPPORT_PRO_STUNDE) return { ok: false, grund: 'Du hast in der letzten Stunde schon ' + SUPPORT_PRO_STUNDE + ' Support-Nachrichten geschickt. Bitte etwas später.' };
  zeiten.push(jetzt); _supportZeiten[ich] = zeiten;
  const b = String(betreff || '').trim().slice(0, PRIVAT_BETREFF_MAX) || '(kein Betreff)';
  const vonName = state.spielerName;
  for (const id of admins) {
    if (id === ich) continue;
    mitSpieler(id, () => {
      _privatNachrichtAblegen({ id: _nachrichtId(jetzt), typ: 'privat', richtung: 'ein', zeit: jetzt, gelesen: false,
        titel: '🛟 Support: ' + b, vonId: ich, vonName, text: t, support: true });
      log('🛟 Neue Support-Anfrage von ' + vonName + '.');
    });
  }
  _privatNachrichtAblegen({ id: _nachrichtId(jetzt), typ: 'privat', richtung: 'aus', zeit: jetzt, gelesen: true,
    titel: '🛟 Support: ' + b, anId: admins[0], anName: 'Support', text: t, support: true });
  log('🛟 Nachricht an den Support gesendet.');
  spielGeaendert({ anzeigen: false });
  return { ok: true };
}

/* ---------- Begrüßung neuer Spieler ---------- */
const BEGRUESSUNG_BETREFF = '👋 Willkommen bei SpacePioneers';
const BEGRUESSUNG_TEXT = [
  'Hallo und schön, dass du dich hierher verirrt hast!',
  '',
  'Wenn du Fragen hast, kannst du mich gerne alles zum Spiel fragen – antworte einfach auf diese Nachricht.',
  '',
  'Wenn du dich in deinem Sonnensystem umsiehst, findest du auf Position 4 einen NPC. Den kannst du ganz einfach mit Frachtern angreifen und seine Rohstoffe mitnehmen. Die NPCs ersetzen die früheren inaktiven Spieler, die es momentan noch nicht gibt.',
  '',
  'Sobald du 10 Punkte erreicht hast, kannst du dich von mir ein wenig pushen lassen (etwa auf 35 Punkte). So überspringst du die Tage 2 und 3, in denen man außer Minen auszubauen und auf Rohstoffe zu warten noch nicht viel tun kann.',
  '',
  'Viel Spaß mit dem Spiel!',
  '',
  'Grüße',
  'Gazkul'
].join('\n');

/* Absender der Begrüßung: erster Admin (online Gazkul), sonst nur der Name */
function _begruessungAbsender() {
  const admins = [...ADMIN_SPIELER_IDS];
  const id = admins.find(a => istMenschBesitzer(a)) || null;
  return { vonId: id, vonName: id ? spielerDaten(id).spielerName : 'Gazkul' };
}

function sendeBegruessung(spielerId) {
  if (!istMenschBesitzer(spielerId)) return { ok: false, grund: 'Spieler nicht gefunden.' };
  const { vonId, vonName } = _begruessungAbsender();
  if (vonId === spielerId) return { ok: false, grund: 'Kein Gruß an sich selbst.' };
  const jetzt = Date.now();
  mitSpieler(spielerId, () => {
    _privatNachrichtAblegen({ id: _nachrichtId(jetzt), typ: 'privat', richtung: 'ein', zeit: jetzt, gelesen: false,
      titel: BEGRUESSUNG_BETREFF, vonId, vonName, text: BEGRUESSUNG_TEXT, begruessung: true });
  });
  return { ok: true };
}

/* Neuigkeiten für die Startseite (nur Admins, siehe befehle.js) */
function newsHinzufuegen(titel, text) {
  const ti = String(titel || '').trim().slice(0, PRIVAT_BETREFF_MAX);
  const te = String(text || '').trim().slice(0, PRIVAT_TEXT_MAX);
  if (!ti || !te) return { ok: false, grund: 'Bitte Titel und Text eingeben.' };
  if (!Array.isArray(state.news)) state.news = [];
  const jetzt = Date.now();
  state.news.unshift({ id: 'news_' + jetzt + '_' + Math.random().toString(36).slice(2, 6), zeit: jetzt, titel: ti, text: te, von: state.spielerName });
  if (state.news.length > NEWS_MAX) state.news.length = NEWS_MAX;
  spielGeaendert({ anzeigen: false });
  return { ok: true };
}

function newsLoeschen(id) {
  const vorher = (state.news || []).length;
  state.news = (state.news || []).filter(n => n.id !== id);
  if (state.news.length === vorher) return { ok: false, grund: 'Eintrag nicht gefunden.' };
  spielGeaendert({ anzeigen: false });
  return { ok: true };
}
