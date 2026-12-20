# Tiefton-Aufnahme

Webseite für das Telefon: nimmt unkomprimiert auf (WAV), schreibt die Bodenschwingung mit dem Beschleunigungssensor mit, hält Ort, Ausrichtung und Zeit fest und zeigt Spektrogramme mit Schwerpunkt auf tiefen Frequenzen. Alles bleibt auf dem Gerät; die Seite schickt nichts ins Netz und lädt nichts hoch.

> **Stand: Version 1.4.0 (20.12.2026): Frage „Hörst du gerade Wummern?“ (Ja/Nein, gilt bis zur anderen Antwort; „anderes Geräusch“), mit AirPods: Taste 1× Wummern da/weg, 2× anderes Geräusch, 3× Mithören, Bestätigungston; Mithören 20–200 Hz über die AirPods nach einer Prüfung mit Piepton.** Getestet im Desktop-Browser mit simuliertem Mikrofon, Standort und nachgestellter Kopfhörer-Taste. Auf dem iPhone noch offen: ob Safari während der Aufnahme Ton auf die AirPods gibt und dabei das iPhone-Mikrofon behält, und ob die Taste während der Aufnahme ankommt.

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
- `…_Schwingung.csv`: alle Werte des Beschleunigungssensors: Zeit ab Beginn der Tonaufnahme (s), Beschleunigung samt Schwerkraft in x, y, z des Telefons (m/s², wie geliefert) und die drei Richtungen ohne Schwerkraft: `up` senkrecht, `h1` Nord–Süd und `h2` Ost–West (ohne Kompass: längs und quer zum Telefon); auf dem iPhone etwa 60 Werte je Sekunde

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
| `vib_up_rms_ms2`, `vib_up_peak_ms2`, `vib_up_fmax_hz` | Bodenschwingung senkrecht: Mittel, Spitze, Frequenz der größten Stärke |
| `vib_h1_…`, `vib_h2_…` | dasselbe für die zwei waagrechten Richtungen; ihre Namen in `vib_h1_name`, `vib_h2_name` |
| `vib_frame`, `vib_strongest` | `magnetic` (Nord–Süd, Ost–West) oder `device` (längs, quer); die stärkste Richtung |
| `vib_rate_hz`, `vib_gaps` | Werte je Sekunde, Lücken in der Folge |
| `wummern_ja_s`, `wummern_nein_s` | Zeiträume mit der Antwort Ja bzw. Nein auf „Hörst du gerade Wummern?“, in Sekunden ab Beginn (`12.0-39.5 50.0-60.0`) |
| `wummern_ja_pct`, `wummern_nein_pct`, `wummern_antworten_n` | Anteil der Aufnahme mit Ja bzw. Nein in Prozent (Rest: keine Antwort); Zahl der Antworten |
| `ereignis_n`, `ereignis_s` | „anderes Geräusch“: Anzahl und Zeiten in Sekunden ab Beginn (in 1.3.0: „Ereignis“) |
| `merker_kopfhoerer_n` | wie viele Antworten über die Taste der AirPods kamen |
| `kopfhoerer`, `geraeuschunterdrueckung` | `ohne` oder `AirPods`; vermerkte Geräuschunterdrückung (`Geräuschunterdrückung an`, `Transparenz`, `Adaptiv`, `Geräuschunterdrückung aus`, `unbekannt`) |
| `mithoeren_s`, `mithoeren_db` | Zeiträume mit Mithören; Verstärkung in dB |
| `airpods_pruefung` | Ergebnis der Prüfung mit Piepton (bestanden, nicht bestanden, nicht möglich) |
| `geraetewechsel_s` | Zeiten, zu denen die Audiogeräte wechselten (Mithören dann aus) |
| `hoere_es_n`, `hoere_es_s` | nur Aufnahmen mit 1.3.0: Merker „höre es“ |
| `stumm_s` | Zeitspannen, in denen das System das Mikrofon stumm schaltete (`12.3-13.1`); dort stehen Nullen in der Datei |
| `start_mode` | `volle Minute`, wenn die Aufnahme zur vollen Minute begann |
| `interrupted` | Grund, falls die Aufnahme vorzeitig endete |
