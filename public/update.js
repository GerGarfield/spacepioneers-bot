/* update.js — Selbst-Update-Panel (GitHub Releases): zeigt lokalen vs. neuesten Build,
   prüft manuell, spielt Updates ein und schaltet den Auto-Check (alle 30 Min) um. */
(() => {
  const $ = (s) => document.querySelector(s);
  const fmt = (iso) => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  let poll = null;

  async function lade() {
    try {
      const s = await api('/api/bot-update/status');
      const box = $('#update-status');
      $('#update-auto').checked = !!s.auto;
      $('#btn-update-pruefen').disabled = !!s.laeuft;
      $('#btn-update-ausfuehren').disabled = !!s.laeuft;
      if (s.laeuft) {
        box.innerHTML = '⏳ <b>' + (s.phaseLabel || s.phase || '…') + '</b>' + (s.meldung ? '<br><span class="klein-text">' + s.meldung + '</span>' : '');
        $('#btn-update-ausfuehren').style.display = 'none';
        return;
      }
      if (!s.ok) {
        box.innerHTML = '⚠ ' + (s.fehler || 'Unbekannter Fehler');
        $('#btn-update-ausfuehren').style.display = 'none';
        return;
      }
      const lokal = s.lokalSha ? '<b>' + s.lokalSha + '</b>' : '<span class="rot">unbekannt — dieses Build ist älter als das Update-System</span>';
      const remote = '<b>' + (s.remoteSha || '?') + '</b>' + (s.releaseName ? ' · ' + s.releaseName : '') + ' (' + fmt(s.releaseDatum) + ')';
      box.innerHTML = 'Dieses Programm: ' + lokal + '<br>Neueste Version: ' + remote +
        (s.assetGroesse ? ' · ' + Math.round(s.assetGroesse / 1048576) + ' MB' : '') + '<br>' +
        (s.aktuell ? '✅ <b>Aktuell</b>' : '🆕 <b>Update verfügbar</b>') +
        (s.letztesErgebnis ? '<br><span class="klein-text">Letztes Ergebnis: ' + (s.letztesErgebnis.ok ? '✅ ' : '⚠ ') + s.letztesErgebnis.meldung + '</span>' : '');
      $('#btn-update-ausfuehren').style.display = s.aktuell ? 'none' : '';
    } catch (e) {
      $('#update-status').innerHTML = '⚠ ' + e.message;
    }
  }

  $('#btn-update-pruefen').addEventListener('click', async () => {
    melde('🔍 Prüfe GitHub…');
    try { await api('/api/bot-update/pruefen', { method: 'POST' }); lade(); }
    catch (e) { melde('⚠️ ' + e.message); }
  });

  $('#btn-update-ausfuehren').addEventListener('click', async () => {
    if (!confirm('Update einspielen? Das Programm startet danach automatisch neu.')) return;
    try {
      const r = await api('/api/bot-update/ausfuehren', { method: 'POST' });
      melde(r.gestartet === false ? ('ℹ ' + (r.meldung || 'Bereits aktuell')) : '⬇ ' + (r.meldung || 'Update läuft…'));
      /* Solange das Update läuft, Status alle 5 s nachfragen */
      clearInterval(poll);
      poll = setInterval(() => { lade(); }, 5000);
      setTimeout(() => { clearInterval(poll); poll = null; }, 5 * 60000);
      lade();
    } catch (e) { melde('⚠️ ' + e.message); lade(); }
  });

  $('#update-auto').addEventListener('change', async () => {
    try {
      await api('/api/bot-update/auto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: $('#update-auto').checked }) });
      melde($('#update-auto').checked ? '🔄 Auto-Update EIN — prüft alle 30 Min auf GitHub' : 'Auto-Update AUS');
    } catch (e) { melde('⚠️ ' + e.message); lade(); }
  });

  lade();
})();
