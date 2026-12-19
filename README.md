# Tiefton-Aufnahme

Webseite für das Telefon: nimmt unkomprimiert auf (WAV), hält Ort, Ausrichtung und Zeit fest und zeigt ein Spektrogramm mit Schwerpunkt auf tiefen Frequenzen. Alles bleibt auf dem Gerät; die Seite schickt nichts ins Netz und lädt nichts hoch.

> **Stand: erste Version (1.0.0, 19.12.2026).** Getestet im Desktop-Browser mit simuliertem Mikrofon und Standort. Auf einem iPhone und im Feld noch nicht erprobt.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | die Seite |
| `app.js` | das Programm |
| `rec-worklet.js` | nimmt die Werte des Mikrofons im Audio-Thread unverändert ab |
| `sw.js` | Kopie der Seite für die Arbeit ohne Verbindung |
| `manifest.webmanifest`, `icon-*.png` | Name und Symbol für den Home-Bildschirm |

## Einrichten

Alle Dateien unverändert in einen Ordner eines Webservers mit **https** legen. Auf dem iPhone die Adresse in Safari öffnen, dann Teilen › Zum Home-Bildschirm. Ohne https gibt das Telefon Mikrofon, Standort und Kompass nicht frei.

## Ausgabe je Aufnahme

- `Tiefton_JJJJ-MM-TT_hhmmss.wav`: 32 bit Gleitkomma (oder 24 bit), Abtastrate des Mikrofons, mit Abschnitt LIST/INFO (Zeit, Ort, Ausrichtung, Notiz)
- `…_0-200Hz.png`: Spektrogramm und mittleres Spektrum mit Kopfzeilen
- `….csv`: eine Zeile, Semikolon, Dezimalpunkt

Wichtige Spalten der Tabelle:

| Spalte | Bedeutung |
|---|---|
| `start_local`, `start_utc` | Beginn der Aufnahme (Uhr des Telefons, etwa 0,1 s genau) |
| `latitude`, `longitude`, `gps_accuracy_m`, `gps_fixes`, `gps_spread_m` | Median der Standortmessungen während der Aufnahme, Genauigkeit, Anzahl, Streuung |
| `altitude_m` | Höhe laut Gerät (iPhone: über dem Meeresspiegel) |
| `top_heading_deg`, `back_heading_deg` | wohin Oberkante und Rückseite zeigen, Grad ab magnetisch Nord |
| `tilt_deg` | Rückseite über (+) oder unter (−) dem Horizont; −90 = flach, Bildschirm oben |
| `heading_spread_deg` | größte Abweichung der Richtung während der Aufnahme |
| `echo_cancellation`, `noise_suppression`, `auto_gain_control` | was der Browser als abgeschaltet meldet (leer: nicht gemeldet) |
| `peak_dbfs`, `rms_dbfs`, `clipped_samples` | Spitze und Mittel relativ zum Vollausschlag, übersteuerte Werte |
| `interrupted` | Grund, falls die Aufnahme vorzeitig endete |
