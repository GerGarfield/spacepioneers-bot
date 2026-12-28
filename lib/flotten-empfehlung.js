'use strict';

const summe = o => Object.values(o || {}).reduce((s, n) => s + Math.max(0, Number(n) || 0), 0);

module.exports = async function empfehlung(g, { verteidiger, tech, krieger, planet, dist, durchlaeufe,
  maxSekunden = Infinity, minSekunden = 0, regeln = {} }) {
  const schwelle = (regeln.kiSieg ?? 90) / 100;
  const erlaubt = r => r.quote >= schwelle && r.netto > 0 && r.netto >= (regeln.kiNetto ?? 0) &&
    r.verlust <= (regeln.kiVerlust ?? Infinity);
  function vergleiche(a, b) {
    const sicher = a.quote >= schwelle && b.quote >= schwelle;
    return Number(erlaubt(b)) - Number(erlaubt(a)) || (!sicher && b.quote - a.quote) ||
      b.netto - a.netto || b.quote - a.quote || a.verlust - b.verlust || a.wert - b.wert || a.anzahl - b.anzahl;
  }
  const katalog = g.schiffDaten();
  const typen = g.angriffsTypen().filter(k => planet?.schiffe?.[k] > 0);
  if (!typen.length) return { ok: false, grund: 'Keine Angriffsschiffe auf diesem Planeten verfügbar. Schiffe im Flug zählen erst nach ihrer Rückkehr.' };
  const beute = Object.values(verteidiger.ressourcen || {}).reduce((s, n) => s + Math.floor((Number(n) || 0) * g.beuteRate()), 0);
  let struktur = 0, feuer = 0, gegner = 0;
  for (const [bestand, daten] of [[verteidiger.schiffe, katalog], [verteidiger.verteidigung, g.verteidigungDaten()]]) {
    for (const [k, n] of Object.entries(bestand || {})) {
      if (!Object.hasOwn(daten, k) || !(n > 0)) continue;
      struktur += n * (daten[k].struktur || 0);
      feuer += n * (daten[k].angriff || 0) * (daten[k].anzahlWaffen || 1);
      gegner += Number(n);
    }
  }
  if (gegner > 100000) return { ok: false, grund: 'Zu viele Verteidiger für die automatische Suche.' };
  // Größen nur für die Vorauswahl schätzen. Bewertet wird jeder Mix mit der Spielformel.
  const limit = {}, basis = {}, fracht = {};
  for (const k of typen) {
    const d = katalog[k];
    limit[k] = Math.floor(planet.schiffe[k]);
    fracht[k] = g.ladekapazitaet({ [k]: 1 });
    basis[k] = Math.min(limit[k], Math.max(1, Math.ceil(Math.max(
      struktur / (3 * Math.max(1, d.angriff * (d.anzahlWaffen || 1))),
      feuer / Math.max(1, d.struktur)
    ))));
  }
  const kandidaten = [], gesehen = new Set();
  let zuTeuer = false;
  const laeufe = Math.max(1, Math.min(100, Math.floor(Number(durchlaeufe) || 50)));
  async function pruefe(mix, final = false) {
    const schiffe = {};
    for (const k of typen) {
      const n = Math.min(limit[k], Math.ceil(mix[k] || 0));
      if (n > 0) schiffe[k] = n;
    }
    const anzahl = summe(schiffe);
    if (!anzahl || anzahl > (regeln.kiAnzahl ?? 100000)) return;
    const id = JSON.stringify(schiffe);
    if (!final && gesehen.has(id)) return;
    gesehen.add(id);
    const flug = dist == null ? null : g.flugzeit(schiffe, dist, 100, true);
    if (flug && !(flug.flugzeit >= minSekunden && flug.flugzeit <= maxSekunden)) return;
    if (flug && flug.tritium > Math.min(regeln.kiTritium ?? Infinity, (planet.ressourcen?.tritium || 0) - (regeln.kiReserve || 0))) {
      zuTeuer = true;
      return;
    }
    // Zwischen Varianten Platz für WebSocket-Nachrichten und Bot-Timer lassen.
    if (final || gesehen.size % 8 === 0 || anzahl + gegner > 2000) await new Promise(resolve => setImmediate(resolve));
    const n = final ? laeufe : gegner === 0 ? 1 : Math.min(5, Math.max(1, Math.floor(4000 / (anzahl + gegner))));
    const r = g.simulieren({ angreifer: { schiffe, tech, krieger }, verteidiger }, n);
    if (!r.ok) return;
    const wert = Object.entries(schiffe).reduce((s, [k, menge]) => s + summe(katalog[k].kosten) * menge, 0);
    const eintrag = { schiffe, anzahl, wert, flug, quote: r.quoten.angreifer,
      netto: r.bilanz - (flug?.tritium || 0), verlust: summe(r.wertVerlustAngreifer) };
    if (final) return { ...eintrag, ergebnis: r };
    kandidaten.push(eintrag);
  }
  // Reine Flotten, kleine Staffeln und (falls gewählt) der tatsächliche Bestand.
  for (const k of typen) await pruefe({ [k]: 1 });
  await pruefe(planet.schiffe);
  for (const k of typen) {
    for (const faktor of [0.5, 1, 2, 4]) await pruefe({ [k]: basis[k] * faktor });
    await pruefe({ [k]: limit[k] });
    // Auch zwischen Schätzung und Bestand suchen, z.B. bei knappem Treibstoff.
    for (let n = Math.floor(limit[k] / 2); n > 1; n = Math.floor(n / 2)) await pruefe({ [k]: n });
    if (fracht[k] && beute) await pruefe({ [k]: beute / fracht[k] });
  }
  if (!kandidaten.length) return { ok: false, grund: zuTeuer ? 'Zu wenig Tritium für den Flug.' : 'Keine simulierbare Flotte.' };
  // Unterschiedliche Kampfschiffe kombinieren, anschließend fehlenden Frachtraum ergänzen.
  for (let i = 0; i < typen.length; i++) {
    const a = typen[i];
    for (const b of typen.slice(i + 1)) {
      await pruefe({ [a]: basis[a], [b]: basis[b] });
      if (regeln.plus?.brecher && summe(verteidiger.verteidigung)>0)
        for (const anteil of [0.2,0.5,0.8]) await pruefe({[a]:basis[a]*anteil*2,[b]:basis[b]*(1-anteil)*2});
    }
  }
  const beste = n => kandidaten.sort(vergleiche).slice(0, n);
  // Bei kleinen Beständen jede mögliche Kombination überprüfen.
  if (typen.reduce((n, k) => n * (limit[k] + 1), 1) <= 256 && gegner < 2000) {
    async function kombiniere(i, mix) {
      if (i === typen.length) return pruefe(mix);
      const k = typen[i];
      for (let n = 0; n <= limit[k]; n++) await kombiniere(i + 1, { ...mix, [k]: n });
    }
    await kombiniere(0, {});
  }
  for (const { schiffe } of beste(6)) {
    const fehlt = beute - g.ladekapazitaet(schiffe);
    for (const k of typen) {
      if (fehlt > 0 && fracht[k]) await pruefe({ ...schiffe, [k]: (schiffe[k] || 0) + fehlt / fracht[k] });
      await pruefe({ ...schiffe, [k]: (schiffe[k] || 0) + basis[k] });
    }
  }
  // Mengen der besten Mischungen verfeinern und überflüssige Typen entfernen.
  for (const schritt of [0.5, 0.25, 0.1, 0]) {
    for (const { schiffe } of beste(4)) {
      for (const [k, n] of Object.entries(schiffe)) {
        const delta = Math.max(1, Math.round(n * schritt));
        for (const menge of [0, n - delta, n + delta]) await pruefe({ ...schiffe, [k]: menge });
      }
    }
  }
  // Zufallstreffer aus der Vorauswahl mit vollständigen Durchläufen nachprüfen.
  const finale = [];
  for (const kandidat of beste(8)) {
    const r = await pruefe(kandidat.schiffe, true);
    if (r) finale.push(r);
  }
  const best = finale.sort(vergleiche)[0];
  if (!best) return { ok: false, grund: 'Keine gültige Simulation.' };
  const sicher = erlaubt(best);
  return { ok: true, ...best, sicher, varianten: kandidaten.length, typen: typen.length,
    hinweis: best.quote < schwelle ? `Unter ${regeln.kiSieg ?? 90} % Siegchance – Angriff riskant.` :
      !sicher ? 'Gewinn- oder Verlustgrenze nicht erfüllt.' : `Mindestens ${regeln.kiSieg ?? 90} % simulierte Siege und positive Nettobilanz.` };
};
