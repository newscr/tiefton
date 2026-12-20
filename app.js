/* Tiefton-Aufnahme, Version 1.4.0 (20.12.2026)

   Nimmt mit dem Mikrofon des Telefons unkomprimiert auf (WAV), mit abgeschalteter Echo-, Rausch- und
   Pegelautomatik des Browsers, und hält dazu Ort (Koordinaten), Ausrichtung (Kompass) und Zeit fest.
   Danach zeichnet die Seite ein Spektrogramm mit dem Schwerpunkt auf tiefen Frequenzen und ein mittleres
   Spektrum. Alles bleibt auf dem Gerät: Die Seite schickt nichts ins Netz und lädt nichts hoch.
   Gesichert wird über das Teilen-Menü des Telefons („In Dateien sichern“) oder als Download.

   1.4.0: Während der Aufnahme fragt die Seite „Hörst du gerade Wummern?“: Ja/Nein gilt bis zur anderen Antwort,
   „anderes Geräusch“ ist ein Zeitpunkt. Mit AirPods: Taste 1× = Wummern da/weg, 2× = anderes Geräusch, 3× = Mithören
   an/aus, mit Bestätigungston. Mithören: das iPhone-Mikrofon, 20–200 Hz, verstärkt und begrenzt, auf die AirPods; nur
   nach bestandener Prüfung, dass der Ton nicht aus dem Lautsprecher kommt, und aus, sobald die Geräte wechseln. Die
   WAV-Datei bleibt davon unberührt.

   1.3.0: Merker während der Aufnahme („Höre es jetzt“, „Ereignis“), auch über die Taste am Kopfhörer
   (Versuch); Warnung, wenn der Ton über ein Kopfhörer-Mikrofon käme; Start zur vollen Minute für zwei
   Telefone gleichzeitig; Dauer bis 10 min; kurze Stummschaltung durch das System bricht nicht mehr ab.

   Bewährtes aus SymChange net habitat: Kompass und Neigung (orientationOf, Sensor), Mitte der
   Standortmessungen (Median), Speicher im Browser (IndexedDB), Offline-Kopie (sw.js). */
'use strict';
{
const APP_VERSION = '1.4.0';
const $ = id => document.getElementById(id);
const UA = navigator.userAgent || '';
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const SECURE = window.isSecureContext === true;
const WEB = location.protocol === 'https:' || location.protocol === 'http:';
const LOC = 'de-AT';
const RAD = Math.PI / 180;
const isNum = x => typeof x === 'number' && isFinite(x);
const num = x => (isNum(x) ? x : null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const yieldUI = () => new Promise(r => setTimeout(r, 0));

/* ------------------------------------------------------------------ Hilfen */
function fmt(x, d) { return isNum(x) ? x.toLocaleString(LOC, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) : '–'; }
function fmtSig(x, s) { return isNum(x) ? (x === 0 ? '0' : x.toLocaleString(LOC, { maximumSignificantDigits: s || 2 })) : '–'; }
function fmtSigned(x, d) { return isNum(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + fmt(Math.abs(x), d) : '–'; }
function pad(n, w) { return String(n).padStart(w || 2, '0'); }
function median(xs) {
  const a = xs.filter(isNum).sort((p, q) => p - q);
  if (!a.length) return null;
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
}
function norm360(x) { return ((x % 360) + 360) % 360; }
function angDiff(a, b) { return ((a - b + 540) % 360) - 180; }
function round(x, d) { if (!isNum(x)) return null; const m = Math.pow(10, d || 0); return Math.round(x * m) / m; }
function distanceM(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * RAD, p2 = lat2 * RAD, dp = p2 - p1, dl = (lon2 - lon1) * RAD;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
}
function dbOf(x) { return x > 0 ? 20 * Math.log10(x) : null; }
function durText(s) { return s < 60 ? s + ' s' : fmt(s / 60, s % 60 ? 1 : 0) + ' min'; }
function mb(bytes) { return fmt(bytes / 1048576, bytes < 10485760 ? 1 : 0) + ' MB'; }

/* Zeit: Anzeige deutsch, in den Dateien nach ISO 8601 */
function offIso(d) { const o = -d.getTimezoneOffset(), a = Math.abs(o); return (o >= 0 ? '+' : '-') + pad(Math.floor(a / 60)) + ':' + pad(a % 60); }
function offText(d) { const o = -d.getTimezoneOffset(), a = Math.abs(o); return 'UTC' + (o >= 0 ? '+' : '−') + Math.floor(a / 60) + (a % 60 ? ':' + pad(a % 60) : ''); }
function isoLocal(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' +
    pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3) + offIso(d);
}
function dateText(d) { return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ', ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
function baseName(d) { return 'Tiefton_' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()); }
function timeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }
function coordText(lat, lon) { return fmt(Math.abs(lat), 6) + '° ' + (lat >= 0 ? 'N' : 'S') + ', ' + fmt(Math.abs(lon), 6) + '° ' + (lon >= 0 ? 'O' : 'W'); }

/* ------------------------------------------------------------------ Einstellungen */
const SKEY = 'tiefton.settings.v1';
const S = { dur: 60, delay: 5, fmt: 'f32', ua: false, dev: '', range: 200, dyn: 60, note: '', vib: true, kh: 'ohne', mit: false, mitDb: 40, anc: '' };
try {
  const j = JSON.parse(localStorage.getItem(SKEY) || '{}');
  Object.keys(S).forEach(k => { if (k in j && typeof j[k] === typeof S[k]) S[k] = j[k]; });
  if (j.hp === true && !('kh' in j)) S.kh = 'airpods';      /* aus 1.3.0: Kopfhörer-Taste war eingeschaltet */
} catch (e) { /* ohne Speicher: Voreinstellungen */ }
function saveS() { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) { /* nur für diesen Start */ } }

/* ------------------------------------------------------------------ Anzeige */
function setStatus(text, cls) { const s = $('status'); s.textContent = text; s.className = 'status ' + (cls || ''); }
let toastT = null;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600); }
function showMsg(id, text, cls) { const el = $(id); el.hidden = !text; el.textContent = text || ''; el.className = 'msgline ' + (cls || ''); }
function ask(title, text, yes, no) {
  const d = $('dlg');
  if (!d || typeof d.showModal !== 'function') return Promise.resolve(window.confirm(title + '\n\n' + text));
  $('dlg-title').textContent = title; $('dlg-text').textContent = text; $('dlg-yes').textContent = yes || 'Ja'; $('dlg-no').textContent = no || 'Abbrechen';
  return new Promise(res => {
    const done = v => { $('dlg-yes').onclick = $('dlg-no').onclick = d.oncancel = null; try { d.close(); } catch (e) { /* zu */ } res(v); };
    $('dlg-yes').onclick = () => done(true);
    $('dlg-no').onclick = () => done(false);
    d.oncancel = e => { e.preventDefault(); done(false); };
    d.showModal();
  });
}
function showView(v) {
  ['rec', 'saved', 'info'].forEach(x => { $('view-' + x).hidden = x !== v; $('tab-' + x).setAttribute('aria-selected', String(x === v)); });
  if (v === 'saved') renderSaved();
  if (v === 'rec' && V.rec) requestAnimationFrame(drawScreen);
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------ Kompass und Neigung (aus SymChange net habitat)
   Die Lage des Geräts aus seinen Bewegungssensoren (DeviceOrientationEvent). Gerätesystem: x nach rechts, y zur
   Oberkante, z aus dem Bildschirm; Erdsystem: Ost, Nord, oben; gedreht um alpha um z, dann beta um x, dann gamma um y.
     heading      wohin die Rückseite (Kamera) zeigt: Grad ab Nord im Uhrzeigersinn
     tilt         wie weit die Rückseite über (+) oder unter (−) den Horizont zeigt; −90 = flach, Bildschirm oben
     roll         Drehung um die Achse der Rückseite
     top_heading  wohin die Oberkante zeigt (wichtig, wenn das Telefon flach liegt)
   Nord ist magnetisch Nord, wie der Kompass des Geräts ihn liefert; die Missweisung wird nicht angebracht.
   iPhone und iPad liefern den Kompass als webkitCompassHeading, Android als „absolute“ Lage. */
/* die Achsen des Geräts im Erdsystem (Ost, Nord, oben): die Spalten von Rz(alpha) Rx(beta) Ry(gamma) */
function deviceFrame(alpha, beta, gamma) {
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  return {
    right: [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg],
    top: [-sa * cb, ca * cb, sb],
    out: [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg]                /* aus dem Bildschirm */
  };
}
function orientationOf(alpha, beta, gamma, absolute) {
  const north = !!absolute && isNum(alpha);
  const F = deviceFrame(north ? alpha : 0, beta, gamma), right = F.right, top = F.top, out = F.out;
  const lens = [-out[0], -out[1], -out[2]];
  const deg = x => x / RAD, clamp = x => Math.max(-1, Math.min(1, x));
  const o = {
    heading: null, top_heading: null,
    tilt: deg(Math.asin(clamp(lens[2]))),
    roll: Math.hypot(right[2], top[2]) > 0.17 ? deg(Math.atan2(-right[2], top[2])) : null
  };
  if (north) {
    if (Math.hypot(lens[0], lens[1]) > 0.17) o.heading = norm360(deg(Math.atan2(lens[0], lens[1])));
    if (Math.hypot(top[0], top[1]) > 0.17) o.top_heading = norm360(deg(Math.atan2(top[0], top[1])));
  }
  return o;
}
const Sensor = {
  on: false, state: 'idle', last: null, absAt: 0, since: 0,
  /* direkt aus einem Tippen aufrufen: iPhone und iPad fragen hier, und nur nach einem Tippen */
  async start() {
    if (this.on) return true;
    if (typeof window.DeviceOrientationEvent === 'undefined') { this.state = 'none'; return false; }
    try {
      if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
        const r = await window.DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') { this.state = 'denied'; return false; }
      }
    } catch (e) { this.state = 'denied'; return false; }
    if (this.on) return true;
    window.addEventListener('deviceorientationabsolute', sensorEvent, true);
    window.addEventListener('deviceorientation', sensorEvent, true);
    this.on = true; this.state = 'on'; this.since = Date.now();
    return true;
  },
  read(maxAge) { const l = this.last; return (l && Date.now() - l.ms <= (maxAge || 1500)) ? l : null; }
};
function sensorEvent(e) {
  if (!isNum(e.beta) || !isNum(e.gamma)) return;
  const webkit = isNum(e.webkitCompassHeading) && e.webkitCompassHeading >= 0;
  const abs = e.type === 'deviceorientationabsolute' || e.absolute === true;
  if (!webkit && !abs && Sensor.absAt && Date.now() - Sensor.absAt < 3000) return;
  if (webkit || abs) Sensor.absAt = Date.now();
  const o = orientationOf(webkit ? norm360(360 - e.webkitCompassHeading) : e.alpha, e.beta, e.gamma, webkit || abs);
  o.ms = Date.now();
  o.alpha0 = webkit ? norm360(360 - e.webkitCompassHeading) : e.alpha;
  o.absolute = webkit || abs;
  o.raw = { alpha: round(e.alpha, 1), beta: round(e.beta, 1), gamma: round(e.gamma, 1), source: webkit ? 'webkitCompassHeading' : abs ? 'absolute' : 'relative' };
  if (webkit) {
    o.raw.compass_heading = round(e.webkitCompassHeading, 1);
    if (isNum(e.webkitCompassAccuracy) && e.webkitCompassAccuracy >= 0) o.raw.compass_accuracy = round(e.webkitCompassAccuracy, 1);
  }
  Sensor.last = o;
}
function sensorHelp() {
  if (Sensor.state === 'none') return 'Dieser Browser gibt der Seite keinen Kompass. Die Aufnahme geht trotzdem, nur ohne Ausrichtung.';
  if (Sensor.state === 'denied') return IS_IOS ? 'Bewegung und Ausrichtung sind für diese Seite nicht erlaubt. Seite schließen (wegwischen), neu öffnen und „Erlauben“ wählen. Ohne das fehlt die Ausrichtung.'
    : 'Bewegungssensoren sind für diese Seite nicht erlaubt. In den Einstellungen des Browsers erlauben, sonst fehlt die Ausrichtung.';
  return 'Dieses Gerät meldet keinen Kompass. Die Aufnahme geht trotzdem, nur ohne Ausrichtung.';
}
/* ------------------------------------------------------------------ Bodenschwingung (Beschleunigungssensor)
   devicemotion liefert die Beschleunigung samt Schwerkraft in m/s², auf dem iPhone etwa 60 Werte je Sekunde:
   Schwingungen bis etwa 30 Hz. Gespeichert werden die Werte so, wie der Browser sie liefert, mit ihrer Zeit ab Beginn
   der Tonaufnahme. Für Bild und Kennzahlen wird daraus die senkrechte Schwingung gerechnet: der Anteil in Richtung
   der mittleren Schwerkraft, ohne deren Mittelwert. Erlaubnis wie beim Kompass (iPhone: Bewegung und Ausrichtung). */
const Motion = {
  on: false, state: 'idle', since: 0, rec: null, live: [], last: 0, ival: null,
  async start() {
    if (this.on) return true;
    if (typeof window.DeviceMotionEvent === 'undefined') { this.state = 'none'; return false; }
    try {
      if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
        const r = await window.DeviceMotionEvent.requestPermission();
        if (r !== 'granted') { this.state = 'denied'; return false; }
      }
    } catch (e) { this.state = 'denied'; return false; }
    if (this.on) return true;
    window.addEventListener('devicemotion', motionEvent, true);
    this.on = true; this.state = 'on'; this.since = Date.now();
    return true;
  }
};
function motionEvent(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || !isNum(a.x) || !isNum(a.y) || !isNum(a.z)) return;
  let t = e.timeStamp;
  if (!isNum(t) || t <= 0) t = performance.now();
  else if (t > 1e12) t -= performance.timeOrigin;              /* ältere Browser: Millisekunden seit 1970 */
  Motion.last = Date.now();
  if (isNum(e.interval) && e.interval > 0) Motion.ival = e.interval;
  const L = Motion.live;
  L.push(t, a.x, a.y, a.z);
  if (L.length > 960) L.splice(0, L.length - 960);
  const r = Motion.rec;
  if (r) {
    if ((r.n + 1) * 4 > r.buf.length) { const nb = new Float64Array(r.buf.length * 2); nb.set(r.buf); r.buf = nb; }
    const k = r.n * 4;
    r.buf[k] = t; r.buf[k + 1] = a.x; r.buf[k + 2] = a.y; r.buf[k + 3] = a.z;
    r.n++;
  }
}
/* Live: Werte je Sekunde und Unruhe (Streuung des Betrags der Beschleunigung) der letzten zwei Sekunden */
function motionLive() {
  const L = Motion.live, n = L.length / 4;
  if (n < 10 || Date.now() - Motion.last > 1500) return null;
  const tEnd = L[(n - 1) * 4];
  let i0 = 0;
  for (let i = n - 1; i >= 0; i--) { if (tEnd - L[i * 4] > 2000) { i0 = i + 1; break; } }
  const m = [];
  for (let i = i0; i < n; i++) m.push(Math.hypot(L[i * 4 + 1], L[i * 4 + 2], L[i * 4 + 3]));
  if (m.length < 5) return null;
  const span = (tEnd - L[i0 * 4]) / 1000, mean = m.reduce((p, q) => p + q, 0) / m.length;
  const rms = Math.sqrt(m.reduce((p, q) => p + (q - mean) ** 2, 0) / m.length);
  return { rate: span > 0 ? (m.length - 1) / span : null, rms: rms * (mean > 0.5 && mean < 2 ? 9.80665 : 1) };
}
function motionHelp() {
  if (Motion.state === 'none') return 'Dieser Browser gibt der Seite keinen Beschleunigungssensor.';
  if (Motion.state === 'denied') return IS_IOS ? 'Bewegung ist für diese Seite nicht erlaubt. Seite schließen (wegwischen), neu öffnen und „Erlauben“ wählen.' : 'Bewegungssensoren sind für diese Seite nicht erlaubt.';
  return 'Keine Werte vom Beschleunigungssensor.';
}
/* Bodenschwingung in drei Richtungen.
   Die Lage des Telefons während der Aufnahme (Mittel der Kompass- und Neigungswerte) dreht die Werte des
   Beschleunigungssensors ins Erdsystem: senkrecht, Nord–Süd, Ost–West (magnetisch Nord). Ohne Kompass bleiben die
   waagrechten Richtungen am Telefon: längs (Oberkante) und quer; die Lage kommt dann aus der Schwerkraft selbst.
   Passt die Lage nicht zur gemessenen Schwerkraft, gilt ebenfalls das Telefon. Die Schwerkraft wird abgezogen
   (Mittelwert jeder Richtung). Mittel und Spitze kommen aus den Rohwerten; für Verlauf, Spektrogramm und Spektrum
   kommt jeder Wert auf den nächsten Platz eines gleichmäßigen Rasters (keine Glättung), nur Lücken werden linear überbrückt. */
const VIB_COL = ['#D55E00', '#0072B2', '#009E73'];
function oriMedian(list) {
  const a = list.filter(o => o && isNum(o.alpha0) && o.raw && isNum(o.raw.beta) && isNum(o.raw.gamma));
  if (!a.length) return null;
  const abs = a.filter(o => o.absolute), use = abs.length >= a.length / 2 ? abs : a;
  const cm = circMean(use.map(o => o.alpha0));
  return { alpha: cm ? cm.m : 0, beta: median(use.map(o => o.raw.beta)), gamma: median(use.map(o => o.raw.gamma)), absolute: abs.length >= a.length / 2 && abs.length > 0 };
}
function vibDecompose(x, y, z, ori) {
  const n = x.length;
  let mx = 0, my = 0, mz = 0;
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; mz += z[i]; }
  mx /= n; my /= n; mz /= n;
  const g = Math.hypot(mx, my, mz);
  if (!(g > 0)) return null;
  const scale = g > 0.5 && g < 2 ? 9.80665 : 1;               /* manche Geräte liefern g statt m/s² */
  let F = null, sign = 1, frame = 'device', why = '';
  if (ori && isNum(ori.beta) && isNum(ori.gamma)) {
    const fr = deviceFrame(ori.absolute ? ori.alpha : 0, ori.beta, ori.gamma);
    const up = mx * fr.right[2] + my * fr.top[2] + mz * fr.out[2];
    if (Math.abs(Math.abs(up) - g) < 0.15 * g) { F = fr; sign = up >= 0 ? 1 : -1; frame = ori.absolute ? 'magnetic' : 'device'; }
    else why = 'Lage aus Kompass und Neigung passt nicht zum Beschleunigungssensor';
  }
  if (!F) F = deviceFrame(0, Math.asin(Math.max(-1, Math.min(1, my / g))) / RAD, Math.atan2(-mx / g, mz / g) / RAD);
  const flat = Math.abs(F.out[2]) > 0.5;
  const names = frame === 'magnetic' ? ['senkrecht', 'Nord–Süd', 'Ost–West'] : ['senkrecht', flat ? 'längs' : 'vorn–hinten', 'quer'];
  const up = new Float64Array(n), h1 = new Float64Array(n), h2 = new Float64Array(n), k = sign * scale;
  for (let i = 0; i < n; i++) {
    h2[i] = k * (x[i] * F.right[0] + y[i] * F.top[0] + z[i] * F.out[0]);      /* Ost, ohne Kompass quer */
    h1[i] = k * (x[i] * F.right[1] + y[i] * F.top[1] + z[i] * F.out[1]);      /* Nord, ohne Kompass längs */
    up[i] = k * (x[i] * F.right[2] + y[i] * F.top[2] + z[i] * F.out[2]);
  }
  [up, h1, h2].forEach(a => { let m = 0; for (let i = 0; i < n; i++) m += a[i]; m /= n; for (let i = 0; i < n; i++) a[i] -= m; });
  return { comps: [up, h1, h2], names: names, frame: frame, why: why, scale: scale, units: scale === 1 ? 'm/s2' : 'g', g: g * scale };
}
/* mittleres Spektrum nach Welch (Hann, 50 %) ohne Pausen, für die kurzen Reihen der Bodenschwingung */
function psdSync(v, fs, N) {
  while (N > v.length && N > 16) N >>= 1;
  const hop = N / 2, nseg = v.length >= N ? Math.floor((v.length - N) / hop) + 1 : 1, w = hann(N);
  let U = 0;
  for (let i = 0; i < N; i++) U += w[i] * w[i];
  const acc = new Float64Array(N / 2 + 1), re = new Float64Array(N), im = new Float64Array(N), pp = [0, 0];
  for (let s = 0; s < nseg; s += 2) {
    loadFrame(v, s * hop, N, w, re);
    if (s + 1 < nseg) loadFrame(v, (s + 1) * hop, N, w, im); else im.fill(0);
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) { pairPower(re, im, N, k, pp); acc[k] += pp[0] + (s + 1 < nseg ? pp[1] : 0); }
  }
  const p = new Float64Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) p[k] = acc[k] / nseg * ((k === 0 || k === N / 2) ? 1 : 2) / (fs * U);
  return { N: N, df: fs / N, nseg: nseg, p: p };
}
function fillGaps(v, have) {
  let prev = -1;
  for (let k = 0; k < v.length; k++) {
    if (!have[k]) continue;
    if (prev < 0) { for (let j = 0; j < k; j++) v[j] = v[k]; }
    else if (k - prev > 1) { for (let j = prev + 1; j < k; j++) v[j] = v[prev] + (v[k] - v[prev]) * (j - prev) / (k - prev); }
    prev = k;
  }
  if (prev >= 0) for (let j = prev + 1; j < v.length; j++) v[j] = v[prev];
}
/* t in s ab Beginn der Tonaufnahme, x, y, z wie geliefert; ori: Lage während der Aufnahme (oder null);
   pre: schon zerlegte Richtungen (aus einer gespeicherten Tabelle) */
function vibrationOf(t, x, y, z, dur, ori, pre) {
  const n = t.length;
  if (n < 30) return null;
  const dts = [];
  for (let i = 1; i < n; i++) dts.push(t[i] - t[i - 1]);
  const dt = median(dts.filter(d => d > 0));
  if (!dt) return null;
  const meanDt = dts.reduce((p, q) => p + q, 0) / dts.length;
  const sdDt = Math.sqrt(dts.reduce((p, q) => p + (q - meanDt) ** 2, 0) / dts.length);
  const dec = pre || vibDecompose(x, y, z, ori);
  if (!dec) return null;
  const fs = 1 / dt, m = Math.max(2, Math.floor(Math.min(dur, t[n - 1]) * fs) + 1);
  const slot = new Int32Array(n).fill(-1), have = new Uint8Array(m);
  let lost = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.round(t[i] * fs);
    if (k < 0 || k >= m) continue;
    if (have[k]) { lost++; continue; }
    have[k] = 1; slot[i] = k;
  }
  let filled = 0;
  for (let k = 0; k < m; k++) if (!have[k]) filled++;
  const comp = dec.comps.map((a, j) => {
    let sq = 0, pk = 0;
    for (let i = 0; i < n; i++) { sq += a[i] * a[i]; if (Math.abs(a[i]) > pk) pk = Math.abs(a[i]); }
    const v = new Float32Array(m);
    for (let i = 0; i < n; i++) if (slot[i] >= 0) v[slot[i]] = a[i];
    fillGaps(v, have);
    const psd = psdSync(v, fs, pow2(fs * 4.3));
    let kb = -1, pb = -1;
    for (let k = Math.max(1, Math.ceil(0.5 / psd.df)); k < psd.p.length; k++) if (psd.p[k] > pb) { pb = psd.p[k]; kb = k; }
    return { name: dec.names[j], color: VIB_COL[j], raw: a, v: v, rms: Math.sqrt(sq / n), peak: pk, psd: psd, fmax: kb > 0 ? kb * psd.df : null };
  });
  let strongest = 0;
  comp.forEach((c, j) => { if (c.rms > comp[strongest].rms) strongest = j; });
  return { fs: fs, rate: 1 / dt, n: n, gaps: dts.filter(d => d > 3 * dt).length, sdDtMs: sdDt * 1000, lost: lost, filled: filled,
    frame: dec.frame, why: dec.why || '', names: dec.names, scale: dec.scale, units: dec.units, g: dec.g, comp: comp, strongest: strongest };
}
function vibCsvText(t, x, y, z, vib) {
  const s = vib.scale, c = vib.comp, rows = ['t_s;ax_ms2;ay_ms2;az_ms2;up_ms2;h1_ms2;h2_ms2'];
  for (let i = 0; i < t.length; i++) {
    rows.push(t[i].toFixed(6) + ';' + String(x[i] * s) + ';' + String(y[i] * s) + ';' + String(z[i] * s) + ';' +
      c[0].raw[i].toPrecision(6) + ';' + c[1].raw[i].toPrecision(6) + ';' + c[2].raw[i].toPrecision(6));
  }
  return rows.join('\n') + '\n';
}
function parseVibCsv(text) {
  const r = { t: [], x: [], y: [], z: [], up: [], h1: [], h2: [] };
  let seven = true;
  String(text || '').split(/\r?\n/).slice(1).forEach(line => {
    const p = line.split(';');
    if (p.length < 4) return;
    const a = p.map(Number);
    if (!a.slice(0, 4).every(isNum)) return;
    r.t.push(a[0]); r.x.push(a[1]); r.y.push(a[2]); r.z.push(a[3]);
    if (p.length >= 7 && a.slice(4, 7).every(isNum)) { r.up.push(a[4]); r.h1.push(a[5]); r.h2.push(a[6]); } else seven = false;
  });
  r.has3 = seven && r.up.length === r.t.length && r.t.length > 0;
  return r;
}

/* Lage in Worten: flach liegend zählt die Oberkante, aufrecht die Rückseite */
function poseText(tilt, top, back) {
  if (!isNum(tilt)) return 'keine Werte';
  if (tilt <= -60 || tilt >= 60) return 'liegt flach, Bildschirm ' + (tilt < 0 ? 'oben' : 'unten') + (isNum(top) ? ', Oberkante → ' + fmt(top) + '°' : ', ohne Kompass');
  return 'aufrecht' + (isNum(back) ? ', Rückseite → ' + fmt(back) + '°' : ', ohne Kompass') + ', ' + fmt(Math.abs(tilt)) + '° ' + (tilt >= 0 ? 'nach oben' : 'nach unten');
}

/* ------------------------------------------------------------------ Standort
   Läuft ab der Freigabe. Für eine Aufnahme zählt die Mitte (Median) aller Messungen während der Aufnahme. */
const Geo = {
  id: null, fixes: [], state: 'idle', err: null,
  start() {
    if (this.id !== null) return;
    if (!navigator.geolocation) { this.state = 'none'; return; }
    this.state = 'wait';
    try {
      this.id = navigator.geolocation.watchPosition(p => this.add(p), e => this.fail(e), { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
    } catch (e) { this.state = 'none'; }
  },
  add(p) {
    const c = p.coords, now = Date.now();
    if (!isNum(c.latitude) || !isNum(c.longitude)) return;
    let t = p.timestamp;
    if (!isNum(t) || t < 1e12 || Math.abs(t - now) > 120000) t = now;
    this.fixes.push({ t: t, lat: c.latitude, lon: c.longitude, acc: num(c.accuracy), alt: num(c.altitude), altAcc: num(c.altitudeAccuracy) });
    while (this.fixes.length && this.fixes[0].t < now - 20 * 60000) this.fixes.shift();
    this.state = 'on'; this.err = null;
  },
  fail(e) { this.err = e; if (e && e.code === 1) this.state = 'denied'; else if (this.state !== 'on') this.state = 'wait'; },
  last() { return this.fixes.length ? this.fixes[this.fixes.length - 1] : null; }
};
function posSummary(t0, t1) {
  let fx = Geo.fixes.filter(f => f.t >= t0 - 5000 && f.t <= t1 + 2000), age = null;
  if (!fx.length) {
    const before = Geo.fixes.filter(f => f.t < t0);
    if (before.length) { const f = before[before.length - 1]; age = (t0 - f.t) / 1000; if (age <= 600) fx = [f]; }
  }
  if (!fx.length) return null;
  const lat = median(fx.map(f => f.lat)), lon = median(fx.map(f => f.lon));
  return {
    lat: lat, lon: lon, acc: median(fx.map(f => f.acc)), n: fx.length,
    spread: fx.length > 1 ? median(fx.map(f => distanceM(lat, lon, f.lat, f.lon))) : null,
    alt: median(fx.map(f => f.alt)), altAcc: median(fx.map(f => f.altAcc)), age: age
  };
}
function circMean(list) {
  const a = list.filter(isNum);
  if (!a.length) return null;
  let s = 0, c = 0;
  a.forEach(d => { s += Math.sin(d * RAD); c += Math.cos(d * RAD); });
  const m = norm360(Math.atan2(s, c) / RAD);
  let dev = 0;
  a.forEach(d => { dev = Math.max(dev, Math.abs(angDiff(d, m))); });
  return { m: m, dev: dev, n: a.length };
}
function oriSummary(list) {
  if (!list.length) return null;
  const tilt = median(list.map(o => o.tilt));
  const top = circMean(list.map(o => o.top_heading)), back = circMean(list.map(o => o.heading));
  const flat = isNum(tilt) && Math.abs(tilt) >= 60;
  const main = flat ? top : back;
  return {
    tilt: tilt, roll: median(list.map(o => o.roll)), top: top, back: back,
    spread: main ? main.dev : null, acc: median(list.map(o => o.raw && o.raw.compass_accuracy)),
    n: list.length, source: list[list.length - 1].raw.source,
    beta: median(list.map(o => o.raw.beta)), gamma: median(list.map(o => o.raw.gamma)),
    compass: circMean(list.map(o => o.raw.compass_heading))
  };
}

/* ------------------------------------------------------------------ Mikrofon
   Echo-, Rausch- und Pegelautomatik aus. Der Ton läuft in einem eigenen Audio-Thread (rec-worklet.js),
   der die Werte unverändert weitergibt; ohne ihn nimmt ein ScriptProcessor die Werte ab. Der AudioContext läuft
   mit der Abtastrate, die das Mikrofon meldet, damit der Browser nichts umrechnet. */
const A = { ctx: null, stream: null, track: null, src: null, node: null, sink: null, path: '', rate: 0, trackRate: null,
  nc: 0, label: '', st: {}, lv: null, zeroSince: 0, ready: false, opening: false, muted: false, workletCtx: null };
function ACtor() { return window.AudioContext || window.webkitAudioContext; }
/* im Tippen aufrufen, ohne etwas davor abzuwarten: iOS lässt den Ton nur nach einem Tippen laufen */
function unlockAudio() {
  try {
    const C = ACtor();
    if (!A.ctx && C) A.ctx = new C();
    if (A.ctx && A.ctx.state !== 'running' && A.ctx.state !== 'closed') A.ctx.resume().catch(() => {});
  } catch (e) { /* ohne Ton: openInput meldet es */ }
}
function closeInput() {
  if (KH.on) mitSet(false, 'eingang');
  monDrop();
  try { if (A.node) { if (A.node.port) A.node.port.onmessage = null; A.node.onaudioprocess = null; A.node.disconnect(); } } catch (e) { /* schon getrennt */ }
  try { if (A.src) A.src.disconnect(); } catch (e) { /* schon getrennt */ }
  try { if (A.sink) A.sink.disconnect(); } catch (e) { /* schon getrennt */ }
  if (A.stream) A.stream.getTracks().forEach(t => { try { t.onended = t.onmute = t.onunmute = null; t.stop(); } catch (e) { /* schon beendet */ } });
  A.node = A.src = A.sink = A.stream = A.track = null; A.ready = false; A.path = ''; A.lv = null; A.zeroSince = 0;
}
async function openInput(devId) {
  closeInput();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error(SECURE ? 'Dieser Browser gibt Webseiten kein Mikrofon.' : 'Das Mikrofon geht nur über die https-Adresse der Seite.');
  }
  const c = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false };
  if (devId) c.deviceId = { exact: devId };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: c, video: false }); }
  catch (e) {
    if (!devId || !e || (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError')) throw e;
    S.dev = ''; saveS(); delete c.deviceId;
    stream = await navigator.mediaDevices.getUserMedia({ audio: c, video: false });
  }
  const track = stream.getAudioTracks()[0];
  if (!track) { stream.getTracks().forEach(t => t.stop()); throw new Error('Kein Mikrofon gefunden.'); }
  A.stream = stream; A.track = track; A.label = track.label || ''; A.muted = !!track.muted;
  A.st = {};
  try { A.st = track.getSettings ? track.getSettings() : {}; } catch (e) { /* nichts gemeldet */ }
  A.trackRate = isNum(A.st.sampleRate) && A.st.sampleRate > 0 ? A.st.sampleRate : null;

  const C = ACtor();
  if (!C) throw new Error('Dieser Browser kann keinen Ton verarbeiten.');
  if (A.ctx && (A.ctx.state === 'closed' || (A.trackRate && Math.round(A.ctx.sampleRate) !== Math.round(A.trackRate)))) {
    try { await A.ctx.close(); } catch (e) { /* schon zu */ }
    A.ctx = null;
  }
  if (!A.ctx) { try { A.ctx = A.trackRate ? new C({ sampleRate: A.trackRate }) : new C(); } catch (e) { A.ctx = new C(); } }
  const ctx = A.ctx;
  ctx.onstatechange = () => {
    if (ctx !== A.ctx) return;
    if (R.phase === 'rec' && ctx.state !== 'running') interrupt('Ton vom System unterbrochen (' + ctx.state + ')');
    updateLive(); updateButtons();
  };
  if (ctx.state !== 'running') { try { await Promise.race([ctx.resume(), sleep(1200)]); } catch (e) { /* läuft nach dem nächsten Tippen */ } }
  A.rate = ctx.sampleRate;
  A.src = ctx.createMediaStreamSource(stream);
  A.sink = ctx.createGain(); A.sink.gain.value = 0; A.sink.connect(ctx.destination);

  let ok = false;
  if (ctx.audioWorklet && typeof window.AudioWorkletNode === 'function') {
    try {
      if (A.workletCtx !== ctx) { await ctx.audioWorklet.addModule('rec-worklet.js'); A.workletCtx = ctx; }
      const node = new AudioWorkletNode(ctx, 'tiefton-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCountMode: 'max', channelInterpretation: 'discrete' });
      node.port.onmessage = onWorklet;
      A.src.connect(node); node.connect(A.sink);
      A.node = node; A.path = 'worklet'; ok = true;
    } catch (e) { A.workletErr = String((e && e.message) || e); }
  }
  if (!ok) {
    const sp = ctx.createScriptProcessor(4096, 2, 1);
    sp.onaudioprocess = onScript;
    A.src.connect(sp); sp.connect(A.sink);
    A.node = sp; A.path = 'script';
  }
  track.onended = () => {
    if (R.phase === 'rec') interrupt('Mikrofon wurde getrennt');
    A.ready = false; updateLive(); updateButtons();
    showMsg('enable-msg', 'Das Mikrofon wurde getrennt. Tippe auf „Mikrofon neu verbinden“.', 'wait');
    $('b-reconnect').hidden = false;
  };
  track.onmute = onTrackMute;
  track.onunmute = onTrackUnmute;
  A.ready = true;
  listDevices();
}
/* Kopfhörer-Mikrofone (AirPods, Bluetooth) taugen nicht zum Messen: wenige Werte je Sekunde, starke Verarbeitung,
   und sie sitzen im Ohr. Mit verbundenen AirPods nimmt Safari manchmal deren Mikrofon. */
const HEADSET_RE = /airpods|beats|bluetooth|headset|hands[- ]?free|freisprech|kopfh[öo]rer|headphone|earpods/i;
const BUILTIN_RE = /iphone|ipad|ipod|integriert|eingebaut|built-?in|internal/i;
function micProblem() {
  if (!A.ready) return '';
  if (HEADSET_RE.test(A.label || '')) return 'Der Ton käme über „' + A.label + '“, ein Kopfhörer-Mikrofon. Zum Messen unter „Mikrofon“ das iPhone-Mikrofon wählen.';
  const r = A.trackRate || A.rate;
  if (isNum(r) && r > 0 && r < 44100) return 'Das Mikrofon liefert nur ' + fmt(r) + ' Werte je Sekunde, wie ein Kopfhörer. Zum Messen das eingebaute Mikrofon wählen.';
  return '';
}
/* nach dem Verbinden: Kam ein Kopfhörer-Mikrofon und gibt es ein eingebautes, nimmt die Seite das eingebaute.
   Die Wahl wird nicht gespeichert, damit beim nächsten Mal wieder geprüft wird. */
async function preferBuiltin() {
  if (!micProblem() || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return false;
  let ds = [];
  try { ds = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId); } catch (e) { return false; }
  const b = ds.find(d => BUILTIN_RE.test(d.label || '') && !HEADSET_RE.test(d.label || ''));
  if (!b) return false;
  try { await openInput(b.deviceId); } catch (e) { return false; }
  return !micProblem();
}
/* Stummschaltung durch das System (etwa ein Druck auf den Kopfhörer, ein Anruf): bis MUTE_WAIT_MS abwarten,
   dann abbrechen. In der Zeit kommen Nullen an; die Zeitspannen stehen in der Tabelle (stumm_s). */
const MUTE_WAIT_MS = 4000;
function onTrackMute() {
  A.muted = true;
  const now = performance.now();
  if (inRun() && R.hp && HP.on && now - HP.since > 1500) keyAct('toggle', now);   /* Druck auf den Stiel, der stumm schaltet: wie 1× */
  if (R.phase === 'rec') {
    R.mutes.push([now, null]);
    clearTimeout(R.muteTimer);
    R.muteTimer = setTimeout(() => { if (R.phase === 'rec' && A.muted) interrupt('Mikrofon vom System stummgeschaltet'); }, MUTE_WAIT_MS);
    runTick();
  }
  updateLive();
}
function onTrackUnmute() {
  A.muted = false;
  if (R.phase === 'rec' && R.mutes && R.mutes.length && R.mutes[R.mutes.length - 1][1] === null) R.mutes[R.mutes.length - 1][1] = performance.now();
  if (R.muteTimer) { clearTimeout(R.muteTimer); R.muteTimer = null; }
  if (R.phase === 'rec') runTick();
  updateLive();
}
function micError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Das Mikrofon ist für diese Seite nicht erlaubt. ' + (IS_IOS ? 'In Safari über die Website-Einstellungen das Mikrofon erlauben (oder „Fragen“), dann die Seite neu laden.' : 'In den Einstellungen des Browsers erlauben, dann die Seite neu laden.');
  if (n === 'NotFoundError') return 'Kein Mikrofon gefunden.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'Das Mikrofon ist belegt, etwa durch ein Telefonat oder eine andere App. Diese beenden und erneut tippen.';
  if (n === 'OverconstrainedError') return 'Das Mikrofon kennt eine der Einstellungen nicht.';
  return 'Kein Mikrofon: ' + ((e && e.message) || e);
}
async function listDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  let ds = [];
  try { ds = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId); } catch (e) { /* keine Liste */ }
  const sel = $('s-dev');
  sel.textContent = '';
  if (!KH.devKey) devKey().then(k => { if (!KH.devKey) KH.devKey = k; });
  if (ds.length < 2) { $('row-dev').hidden = true; return; }
  ds.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || ('Mikrofon ' + (i + 1)); sel.append(o); });
  let cur = '';
  try { cur = (A.track && A.track.getSettings && A.track.getSettings().deviceId) || ''; } catch (e) { /* unbekannt */ }
  sel.value = ds.some(d => d.deviceId === cur) ? cur : (ds.some(d => d.deviceId === S.dev) ? S.dev : ds[0].deviceId);
  $('row-dev').hidden = false;
}

/* Pegel: kommt etwa zehnmal je Sekunde aus dem Audio-Thread */
function onLevel(rms, peak, clip, nc) {
  A.lv = { rms: rms, peak: peak, clip: clip, at: Date.now() }; A.nc = nc;
  if (peak === 0) { if (!A.zeroSince) A.zeroSince = Date.now(); } else A.zeroSince = 0;
  if (R.phase === 'rec' && clip) R.clipSeen += clip;
  drawMeter();
}
function drawMeter() {
  const l = A.lv, t = $('m-txt');
  if (!l) return;
  const r = dbOf(l.rms), p = dbOf(l.peak);
  const pos = d => (d === null ? 0 : Math.max(0, Math.min(100, (d + 90) / 90 * 100)));
  $('m-rms').style.width = pos(r) + '%';
  $('m-peak').style.left = 'calc(' + pos(p) + '% - 3px)';
  $('m-bar').classList.toggle('clip', l.clip > 0);
  if (A.zeroSince && Date.now() - A.zeroSince > 2000) {
    t.textContent = 'Kein Signal: Das Mikrofon liefert nur Nullen. „Mikrofon neu verbinden“ tippen.'; t.className = 'm-txt bad';
    $('b-reconnect').hidden = false;
  } else if (l.clip > 0) { t.textContent = 'Übersteuert! Spitze ' + fmt(p, 1) + ' dB'; t.className = 'm-txt bad'; }
  else { t.textContent = 'Pegel: Mittel ' + fmt(r, 1) + ' dB, Spitze ' + fmt(p, 1) + ' dB (relativ zum Vollausschlag)'; t.className = 'm-txt'; }
}
function onWorklet(e) {
  const m = e.data || {};
  if (m.type === 'lvl') onLevel(m.rms, m.peak, m.clip, m.channels);
  else if (m.type === 'start') {
    if (R.phase === 'rec' && !R.startMs) {
      const lag = Math.max(0, A.ctx.currentTime - m.time) * 1000;
      R.startMs = Date.now() - lag; R.startPerf = performance.now() - lag; R.nc = m.channels;
    }
  } else if (m.type === 'data') {
    if (R.phase === 'rec') { R.chunks.push(m.ch); R.got += m.n; R.lastData = Date.now(); }
  } else if (m.type === 'end') {
    if (R.phase === 'rec') finish();
  }
}
function onScript(e) {
  const ib = e.inputBuffer, nc = ib.numberOfChannels, n = ib.length, chans = [];
  for (let c = 0; c < nc; c++) chans.push(ib.getChannelData(c));
  let sq = 0, pk = 0, cl = 0;
  chans.forEach(a => { for (let i = 0; i < n; i++) { const x = a[i], ax = x < 0 ? -x : x; sq += x * x; if (ax > pk) pk = ax; if (ax >= 0.9999) cl++; } });
  onLevel(Math.sqrt(sq / (n * nc)), pk, cl, nc);
  if (R.phase === 'rec' && R.spOn && R.got < R.want) {
    if (!R.startMs) { R.startMs = Date.now() - n / A.rate * 1000; R.startPerf = performance.now() - n / A.rate * 1000; R.nc = nc; }
    const take = Math.min(n, R.want - R.got);
    R.chunks.push(chans.slice(0, R.nc).map(a => a.slice(0, take)));
    R.got += take; R.lastData = Date.now();
    if (R.got >= R.want) finish();
  }
}

/* ------------------------------------------------------------------ Bildschirm an lassen */
const Wake = { lock: null, want: false };
async function keepAwake(on) {
  Wake.want = on;
  try {
    if (on && !Wake.lock && navigator.wakeLock && document.visibilityState === 'visible') {
      const l = await navigator.wakeLock.request('screen');
      Wake.lock = l;
      l.addEventListener('release', () => { if (Wake.lock === l) Wake.lock = null; });
    } else if (!on && Wake.lock) { const l = Wake.lock; Wake.lock = null; await l.release(); }
  } catch (e) { Wake.lock = null; }
}

/* ------------------------------------------------------------------ Taste der AirPods
   Ein Druck auf den Stiel kommt bei einer Webseite nur an, wenn sie gerade etwas abspielt. Darum spielt die Seite ab dem
   Start Stille und nimmt die Tasten über die Media Session entgegen: 1× = Wummern da/weg (wechselt zwischen ja und nein),
   2× = anderes Geräusch, 3× = Mithören an/aus. Manche Safari-Versionen schalten mit dem Druck stattdessen das Mikrofon
   stumm; das fängt onTrackMute ab und zählt es wie 1×. */
const HP = { audio: null, url: '', on: false, since: 0, lastKey: -1e9, lastAct: 0, watch: false, err: '' };
const HP_ACTS = ['play', 'pause', 'stop', 'nexttrack', 'previoustrack', 'togglemicrophone'];
const KEY_GAP_MS = 1200;                   /* derselbe Druck kommt manchmal doppelt an (Taste und Stummschaltung) */
const KEY_LABEL = { toggle: '1× (Wummern da/weg)', ereignis: '2× (anderes Geräusch)', mit: '3× (Mithören)' };
function hpSupported() { return 'mediaSession' in navigator && typeof window.MediaMetadata === 'function'; }
function silentWav() {
  const sr = 8000, n = sr, b = new ArrayBuffer(44 + 2 * n), v = new DataView(b);
  const tag = (s, o) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  tag('RIFF', 0); v.setUint32(4, 36 + 2 * n, true); tag('WAVE', 8); tag('fmt ', 12); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, 2 * sr, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag('data', 36); v.setUint32(40, 2 * n, true);
  return new Blob([b], { type: 'audio/wav' });
}
/* im Tippen aufrufen, ohne etwas davor abzuwarten: Abspielen geht nur nach einem Tippen */
function hpStart() {
  if (!hpSupported()) return false;
  try {
    if (!HP.audio) {
      HP.audio = document.createElement('audio');
      HP.audio.loop = true; HP.audio.setAttribute('playsinline', '');
      HP.url = URL.createObjectURL(silentWav()); HP.audio.src = HP.url;
    }
    if (!HP.watch) { HP.audio.addEventListener('pause', hpPaused); HP.watch = true; }
    HP.on = true; HP.since = performance.now(); HP.lastAct = performance.now(); HP.err = '';
    const p = HP.audio.play();
    if (p && p.catch) p.catch(e => { HP.err = (e && e.name) || String(e); });
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Tiefton: Hörst du Wummern?', artist: '1× da/weg · 2× anderes Geräusch · 3× Mithören', album: 'Tiefton' });
    HP_ACTS.forEach(a => { try { navigator.mediaSession.setActionHandler(a, () => hpAction(a)); } catch (e) { /* diese Taste kennt der Browser nicht */ } });
    try { navigator.mediaSession.playbackState = 'playing'; } catch (e) { /* älterer Browser */ }
    return true;
  } catch (e) { HP.err = (e && e.message) || String(e); return false; }
}
function hpStop() {
  KH.keyTest = false; clearTimeout(KH.keyTimer);
  if (!HP.on) return;
  HP.on = false;
  HP_ACTS.forEach(a => { try { navigator.mediaSession.setActionHandler(a, null); } catch (e) { /* nicht gesetzt */ } });
  try { navigator.mediaSession.playbackState = 'none'; navigator.mediaSession.metadata = null; } catch (e) { /* älterer Browser */ }
  try { HP.audio.pause(); } catch (e) { /* schon still */ }
}
/* Wiedergabe angehalten, ohne dass kurz davor oder danach eine Taste kam: So hält iOS an, wenn die Kopfhörer getrennt werden */
function hpPaused() {
  if (!HP.on) return;
  const t = performance.now();
  setTimeout(() => {
    if (!HP.on || Math.abs(HP.lastAct - t) < 900) return;
    routeLost('Wiedergabe vom System angehalten (AirPods getrennt?)');
    try { const p = HP.audio.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* bleibt still */ }
  }, 400);
}
function keyKind(a) { return a === 'nexttrack' ? 'ereignis' : a === 'previoustrack' ? 'mit' : 'toggle'; }
function hpAction(a) {
  HP.lastAct = performance.now();
  if (a === 'togglemicrophone') { try { if (navigator.mediaSession.setMicrophoneActive) navigator.mediaSession.setMicrophoneActive(true); } catch (e) { /* nicht vorhanden */ } }
  if (a === 'pause' || a === 'play' || a === 'stop') {      /* weiter Stille spielen, sonst kommt der nächste Druck nicht an */
    try { const p = HP.audio && HP.audio.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* weiter still */ }
    try { navigator.mediaSession.playbackState = 'playing'; } catch (e) { /* älterer Browser */ }
  }
  const kind = keyKind(a), p = performance.now();
  if (KH.keyTest) { if (p - HP.lastKey >= KEY_GAP_MS) { HP.lastKey = p; khKeyHit(kind); } }
  else if (inRun()) keyAct(kind, p);
}
function keyAct(kind, p) {
  if (p - HP.lastKey < KEY_GAP_MS) return false;
  HP.lastKey = p;
  const done = kind === 'toggle' ? answer('toggle', 'kopfhoerer', p) : kind === 'ereignis' ? otherNoise('kopfhoerer', p) : mitToggle('kopfhoerer');
  if (done && inRun()) { R.keyN++; askUI(); }
  return done;
}

/* ------------------------------------------------------------------ AirPods: Prüfung, Mithören, Bestätigungston
   Mithören: das Signal des iPhone-Mikrofons, 20–200 Hz, verstärkt und begrenzt, auf die Kopfhörer. Die Aufnahme greift
   den Eingang davor ab: Die WAV-Datei bleibt unberührt. Erlaubt ist das nur, wenn der Ton aus den Kopfhörern kommt und
   nicht aus dem Lautsprecher, sonst käme er zurück ins Mikrofon: Die Prüfung spielt 1,2 s einen Piepton (1000 Hz) und
   misst, ob das Mikrofon ihn hört. Wechseln die Audiogeräte, schaltet die Seite das Mithören sofort ab und prüft neu. */
const KH = { ok: null, rise: null, at: 0, checking: null, keyTest: false, keyHits: [], keyTimer: null, mon: null, on: false, probeTimer: null, devKey: '', why: '' };
const ROUTE_LIMIT_DB = 12;                 /* so viel lauter darf der Piepton im Mikrofon werden; mehr: er kommt aus dem Lautsprecher */
const ANC_TEXT = { '': 'unbekannt', an: 'Geräuschunterdrückung an', transparenz: 'Transparenz', adaptiv: 'Adaptiv', aus: 'Geräuschunterdrückung aus' };
function inRun() { return R.phase === 'countdown' || R.phase === 'rec'; }
function routeVerdict(base, tone) {
  const b = isNum(base) ? base : -200, t = isNum(tone) ? tone : -200, rise = t - b;
  return { ok: rise < ROUTE_LIMIT_DB, rise: rise };
}
/* Piepton spielen und im Mikrofon messen: true = kommt aus den Kopfhörern, false = aus dem Lautsprecher, null = ging nicht */
async function khRoute() {
  if (KH.checking) return KH.checking;
  const job = (async () => {
    if (!A.ready || !A.ctx || !A.src) return null;
    const ctx = A.ctx, src = A.src;
    if (ctx.state !== 'running') { try { await Promise.race([ctx.resume(), sleep(800)]); } catch (e) { /* ruht */ } }
    if (ctx.state !== 'running') return null;
    const an = ctx.createAnalyser(), zero = ctx.createGain(), F0 = 1000;
    an.fftSize = 4096; an.smoothingTimeConstant = 0; zero.gain.value = 0;
    const buf = new Float32Array(an.frequencyBinCount), k0 = Math.round(F0 / (ctx.sampleRate / an.fftSize));
    src.connect(an); an.connect(zero); zero.connect(ctx.destination);
    const level = () => { an.getFloatFrequencyData(buf); let m = -Infinity; for (let k = k0 - 2; k <= k0 + 2; k++) if (buf[k] > m) m = buf[k]; return m; };
    const take = async (ms, out) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { await sleep(50); out.push(level()); } };
    const base = [], tone = [];
    try {
      await take(600, base);
      const osc = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + 0.02;
      osc.frequency.value = F0;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.1, t + 0.01); g.gain.setValueAtTime(0.1, t + 1.19); g.gain.linearRampToValueAtTime(0, t + 1.2);
      osc.connect(g); g.connect(ctx.destination); osc.start(t); osc.stop(t + 1.25);
      await sleep(300); await take(800, tone); await sleep(250);
      try { osc.disconnect(); g.disconnect(); } catch (e) { /* schon getrennt */ }
    } finally {
      try { src.disconnect(an); } catch (e) { /* schon getrennt */ }
      try { an.disconnect(); zero.disconnect(); } catch (e) { /* schon getrennt */ }
    }
    const v = routeVerdict(median(base), median(tone));
    KH.ok = v.ok; KH.rise = v.rise; KH.at = Date.now(); KH.why = v.ok ? '' : 'Piepton im Mikrofon (Lautsprecher)';
    return v.ok;
  })();
  KH.checking = job;
  khUI();
  try { return await job; } catch (e) { return null; } finally { KH.checking = null; khUI(); }
}
/* „AirPods prüfen“: Piepton aus den AirPods? gehört? kommen die Tasten an? */
async function khTestTap() {
  if (R.phase !== 'idle' || KH.keyTest || KH.checking) return;
  unlockAudio();
  if (!A.ready) { showMsg('kh-msg', 'Erst oben „Mikrofon, Standort und Kompass freigeben“ tippen, dann prüfen.', 'wait'); return; }
  const keys = hpStart();                  /* im Tippen: Stille abspielen, damit die Taste ankommt */
  if (KH.on) mitSet(false, 'pruefung');
  showMsg('kh-msg', 'Prüfe: Gleich kommt 1 s lang ein Piepton …', 'wait');
  const ok = await khRoute();
  const stop = (text, cls) => { hpStop(); showMsg('kh-msg', text, cls); khUI(); };
  if (ok === null) { stop('Prüfung nicht möglich: Der Ton ruht. Noch einmal tippen.', 'bad'); return; }
  if (!ok) { stop('Der Piepton kam im iPhone-Mikrofon an (' + fmtSigned(round(KH.rise, 0), 0) + ' dB): Der Ton geht über den Lautsprecher, nicht über die AirPods. Mithören und Bestätigungston bleiben aus. AirPods verbinden, dann neu prüfen.', 'bad'); return; }
  const heard = await ask('Piepton gehört?', 'Hast du eben in den AirPods einen kurzen Piepton gehört?', 'Ja, gehört', 'Nein');
  if (!heard) { KH.ok = false; KH.why = 'Piepton nicht in den AirPods gehört'; stop('Piepton nicht in den AirPods gehört: Lautstärke hochstellen oder AirPods neu verbinden, dann neu prüfen. Mithören bleibt aus.', 'bad'); return; }
  if (!keys) { stop('Der Ton kommt aus den AirPods: Mithören geht. Die Taste nimmt dieser Browser nicht an: Antworten auf dem Bildschirm tippen.', 'ok'); return; }
  KH.keyTest = true; KH.keyHits = [];
  showMsg('kh-msg', 'Der Ton kommt aus den AirPods: Mithören geht. Jetzt am Stiel drücken: 1×, dann 2×, dann 3× (20 s Zeit) …', 'wait');
  clearTimeout(KH.keyTimer);
  KH.keyTimer = setTimeout(khKeyEnd, 20000);
  khUI();
}
function khKeyHit(kind) {
  if (KH.keyHits.indexOf(kind) < 0) KH.keyHits.push(kind);
  beep(kind === 'toggle' ? 'ja' : kind === 'ereignis' ? 'ereignis' : 'mit_an');
  showMsg('kh-msg', 'Angekommen: ' + KH.keyHits.map(k => KEY_LABEL[k]).join(', ') + (KH.keyHits.length < 3 ? '. Weiter drücken …' : '.'), 'ok');
  if (KH.keyHits.length === 3) { clearTimeout(KH.keyTimer); KH.keyTimer = setTimeout(khKeyEnd, 1500); }
}
function khKeyEnd() {
  const hits = KH.keyHits.slice();
  KH.keyTest = false;
  if (R.phase === 'idle') hpStop();
  const got = ['toggle', 'ereignis', 'mit'].map(k => KEY_LABEL[k] + (hits.indexOf(k) >= 0 ? ' kommt an' : ' kam nicht an')).join(' · ');
  showMsg('kh-msg', hits.length ? 'AirPods geprüft: Der Ton kommt aus den AirPods. Taste ' + got + '. Ob Safari die Taste auch während der Aufnahme weitergibt, zeigt eine Probeaufnahme.' :
    'Der Ton kommt aus den AirPods, aber kein Tastendruck kam an: Antworten auf dem Bildschirm tippen.', hits.length ? 'ok' : 'wait');
  khUI();
}
/* Begrenzer am Ende der Kette: weich, höchstens c (0,25 = −12 dB unter Vollausschlag) */
function softClip(c) { const n = 1025, k = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; k[i] = c * Math.tanh(x / c); } return k; }
function monBuild() {
  const ctx = A.ctx;
  if (KH.mon && KH.mon.ctx === ctx && KH.mon.src === A.src) return KH.mon;
  monDrop();
  if (!ctx || !A.src) return null;
  const hp = ctx.createBiquadFilter(), lp1 = ctx.createBiquadFilter(), lp2 = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 20; hp.Q.value = Math.SQRT1_2;
  [lp1, lp2].forEach(f => { f.type = 'lowpass'; f.frequency.value = 200; f.Q.value = Math.SQRT1_2; });
  const gain = ctx.createGain(); gain.gain.value = Math.pow(10, S.mitDb / 20);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -30; comp.knee.value = 6; comp.ratio.value = 20; comp.attack.value = 0.002; comp.release.value = 0.25;
  const clip = ctx.createWaveShaper(); clip.curve = softClip(0.25);
  const out = ctx.createGain(); out.gain.value = 0;
  A.src.connect(hp); hp.connect(lp1); lp1.connect(lp2); lp2.connect(gain); gain.connect(comp); comp.connect(clip); clip.connect(out); out.connect(ctx.destination);
  KH.mon = { ctx: ctx, src: A.src, first: hp, nodes: [hp, lp1, lp2, gain, comp, clip, out], gain: gain, out: out };
  return KH.mon;
}
function monDrop() {
  const m = KH.mon;
  KH.mon = null;
  if (!m) return;
  try { m.out.gain.cancelScheduledValues(0); m.out.gain.value = 0; } catch (e) { /* zu */ }
  try { m.src.disconnect(m.first); } catch (e) { /* schon getrennt */ }
  m.nodes.forEach(n => { try { n.disconnect(); } catch (e) { /* schon getrennt */ } });
}
function mitAllowed() { return S.kh === 'airpods' && KH.ok === true && A.ready && !!A.ctx && A.ctx.state === 'running'; }
function mitSet(on, src) {
  if (on && !mitAllowed()) return false;
  if (on) {
    const m = monBuild();
    if (!m) return false;
    const t = m.ctx.currentTime;
    m.gain.gain.setTargetAtTime(Math.pow(10, S.mitDb / 20), t, 0.02);
    m.out.gain.cancelScheduledValues(t); m.out.gain.setTargetAtTime(1, t, 0.05);
  } else if (KH.mon) {
    const m = KH.mon, t = m.ctx.currentTime;
    m.out.gain.cancelScheduledValues(t); m.out.gain.setTargetAtTime(0, t, 0.02);
  }
  if (on !== KH.on) {
    KH.on = on;
    if (inRun()) {
      const p = performance.now();
      if (on) { R.mit.push([p, null]); R.mitDbUsed = S.mitDb; }
      else if (R.mit.length && R.mit[R.mit.length - 1][1] === null) R.mit[R.mit.length - 1][1] = p;
    }
  }
  if (!on) { clearTimeout(KH.probeTimer); KH.probeTimer = null; }
  khUI(); askUI();
  return true;
}
function mitToggle(src) {
  if (S.kh !== 'airpods' || (inRun() && !R.kh)) return false;
  const say = t => { if (inRun()) { R.last = t + (src === 'kopfhoerer' ? ' (AirPods)' : ''); askUI(); } };
  if (KH.on) { mitSet(false, src); beep('mit_aus'); say('„Mithören aus“'); return true; }
  if (KH.ok === true) {
    const ok = mitSet(true, src);
    if (ok) { beep('mit_an'); say('„Mithören an“'); } else toast('Mithören geht gerade nicht');
    return ok;
  }
  /* noch nicht oder nach einem Gerätewechsel nicht mehr geprüft: erst prüfen (Piepton), dann an */
  toast('Prüfe die AirPods (Piepton) …');
  const run = R;
  khRoute().then(ok => {
    if (ok && (R === run || !inRun())) { if (mitSet(true, src)) { beep('mit_an'); say('„Mithören an“'); } }
    else if (ok === false) toast('Mithören gesperrt: Der Piepton kam im Mikrofon an (Lautsprecher)');
    else if (ok === null) toast('Prüfung nicht möglich');
  });
  return true;
}
function setMitDb(v) {
  v = Math.max(0, Math.min(80, Math.round(Number(v) / 5) * 5));
  if (!isNum(v)) return;
  S.mitDb = v; saveS();
  if (KH.mon) KH.mon.gain.gain.setTargetAtTime(Math.pow(10, v / 20), KH.mon.ctx.currentTime, 0.05);
  if (inRun() && KH.on) R.mitDbUsed = v;
  khUI();
}
/* Probe in den Einstellungen: Mithören ohne Aufnahme, endet nach 2 min von selbst */
function mitProbeTap() {
  if (R.phase !== 'idle') return;
  unlockAudio();
  if (KH.on) { mitSet(false, 'probe'); return; }
  if (!mitSet(true, 'probe')) { showMsg('kh-msg', 'Erst „AirPods prüfen“.', 'wait'); return; }
  clearTimeout(KH.probeTimer);
  KH.probeTimer = setTimeout(() => { if (R.phase === 'idle' && KH.on) mitSet(false, 'probe'); }, 120000);
}
/* Bestätigungston, nur über die AirPods (geprüft): zwei hohe = ja, ein tiefer = nein, ein kurzer = anderes Geräusch,
   steigend = Mithören an, fallend = aus */
const BEEPS = { ja: [[1000, 0, 0.07], [1000, 0.13, 0.07]], nein: [[600, 0, 0.16]], ereignis: [[800, 0, 0.05]],
  mit_an: [[500, 0, 0.09], [900, 0.11, 0.09]], mit_aus: [[900, 0, 0.09], [500, 0.11, 0.09]] };
function beep(kind) {
  if (S.kh !== 'airpods' || KH.ok !== true || !A.ctx || A.ctx.state !== 'running') return;
  const ctx = A.ctx, t0 = ctx.currentTime + 0.02;
  (BEEPS[kind] || []).forEach(b => {
    const o = ctx.createOscillator(), g = ctx.createGain(), a = t0 + b[1], e = a + b[2];
    o.frequency.value = b[0];
    g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.06, a + 0.008); g.gain.setValueAtTime(0.06, e - 0.008); g.gain.linearRampToValueAtTime(0, e);
    o.connect(g); g.connect(ctx.destination); o.start(a); o.stop(e + 0.01);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (x) { /* schon getrennt */ } };
  });
}
/* Audiogeräte haben gewechselt (AirPods getrennt oder verbunden): Mithören sofort aus, vor dem nächsten Mal neu prüfen */
function routeLost(why) {
  const was = KH.on;
  if (was) mitSet(false, 'geraet');
  KH.ok = null; KH.why = why;
  if (inRun()) R.dev.push(performance.now());
  if (was) toast('Mithören aus: ' + why);
  khUI();
}
async function devKey() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return '';
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' || d.kind === 'audiooutput')
      .map(d => d.kind + ':' + d.deviceId + ':' + d.label).sort().join('|');
  } catch (e) { return ''; }
}
async function onDevChange() {
  const k = await devKey();
  if (k === KH.devKey) return;
  const first = !KH.devKey;
  KH.devKey = k;
  listDevices();
  if (!first) routeLost('Audiogeräte haben gewechselt');
}
function khUI() {
  const air = S.kh === 'airpods', idle = R.phase === 'idle', run = inRun();
  $('kh-box').hidden = !air;
  $('o-mitdb').textContent = '+' + S.mitDb + ' dB';
  if ($('s-mitdb').value !== String(S.mitDb)) $('s-mitdb').value = String(S.mitDb);
  if ($('r-mitdb').value !== String(S.mitDb)) $('r-mitdb').value = String(S.mitDb);
  $('b-khtest').disabled = !idle || KH.keyTest || !!KH.checking;
  const pb = $('b-mitprobe');
  pb.disabled = !idle || KH.ok !== true;
  pb.textContent = idle && KH.on ? 'Mithören beenden' : 'Mithören ausprobieren';
  $('kh-state').textContent = KH.checking ? 'Prüfe …' :
    KH.ok === true ? 'Geprüft: Der Ton kommt aus den AirPods (Piepton im Mikrofon ' + fmtSigned(round(KH.rise, 0), 0) + ' dB).' :
    KH.ok === false ? 'Gesperrt: ' + (KH.why || 'Piepton im Mikrofon') + '. Neu prüfen.' :
    KH.why ? KH.why + ': vor dem Mithören neu prüfen.' : 'Noch nicht geprüft. Sonst prüft die Seite beim Start kurz selbst (Piepton).';
  const k = run && !!R.kh;
  $('b-mit').hidden = !k; $('mit-row').hidden = !k; $('ask-keys').hidden = !(run && R.hp);
  $('b-mit').textContent = 'Mithören: ' + (KH.on ? 'an' : 'aus'); $('b-mit').setAttribute('aria-pressed', String(KH.on));
}

/* ------------------------------------------------------------------ Freigabe und Live-Anzeige */
async function enableTap() {
  if (A.opening) return;
  if (A.ready) { unlockAudio(); keepAwake(true); setTimeout(() => { updateLive(); updateButtons(); }, 400); return; }
  /* alles im Tippen und ohne etwas davor abzuwarten: zuerst Bewegung und Ausrichtung (iPhone fragt nur jetzt), dann der Ton */
  const sens = Sensor.start(), mot = S.vib ? Motion.start() : Promise.resolve(false);
  unlockAudio();
  keepAwake(true);
  A.opening = true; updateButtons(); showMsg('enable-msg', '');
  let sensOk = false, motOk = false;
  try { sensOk = await sens; } catch (e) { sensOk = false; }
  try { motOk = await mot; } catch (e) { motOk = false; }
  if (S.vib && !motOk && sensOk) { Motion.state = 'idle'; try { motOk = await Motion.start(); } catch (e) { motOk = false; } }  /* dieselbe Erlaubnis, jetzt erteilt */
  try { await openInput(S.dev); }
  catch (e) {
    A.opening = false; Geo.start();
    showMsg('enable-msg', micError(e), 'bad'); setStatus('Kein Mikrofon', 'bad');
    updateLive(); updateButtons(); return;
  }
  if (micProblem() && await preferBuiltin()) toast('Eingebautes Mikrofon gewählt, nicht das des Kopfhörers');
  Geo.start();                                     /* danach fragt das Telefon nach dem Standort */
  A.opening = false;
  $('b-reconnect').hidden = true;
  if (!sensOk) toast('Ohne Kompass: siehe „Ausrichtung“');
  setStatus('Bereit. Telefon ablegen, dann „Aufnahme starten“.', 'ok');
  updateLive(); updateButtons();
}
async function reconnectTap() {
  if (R.phase !== 'idle') return;
  unlockAudio();
  A.opening = true; updateButtons();
  try {
    await openInput(S.dev);
    if (micProblem() && await preferBuiltin()) toast('Eingebautes Mikrofon gewählt, nicht das des Kopfhörers');
    showMsg('enable-msg', ''); $('b-reconnect').hidden = true; setStatus('Mikrofon neu verbunden', 'ok');
  }
  catch (e) { showMsg('enable-msg', micError(e), 'bad'); }
  A.opening = false; updateLive(); updateButtons();
}
function filterText(st) {
  const one = (v, name) => name + (v === false ? ' aus' : v === true ? ' an' : ': nicht gemeldet');
  return [one(st.echoCancellation, 'Echo'), one(st.noiseSuppression, 'Rauschunterdrückung'), one(st.autoGainControl, 'Pegelautomatik')].join(' · ');
}
function setLive(id, text, small, cls) {
  const dd = $(id);
  dd.textContent = text;
  if (small) { const s = document.createElement('small'); s.textContent = small; dd.append(s); }
  dd.className = cls || '';
}
function updateLive() {
  if (!A.ready && !A.opening && !Sensor.on && Geo.state === 'idle') return;
  /* Ort */
  const f = Geo.last();
  if (Geo.state === 'none') setLive('v-pos', 'Dieser Browser gibt keinen Standort.', '', 'warn');
  else if (Geo.state === 'denied') setLive('v-pos', 'Standort nicht erlaubt.', IS_IOS ? 'Einstellungen › Datenschutz › Ortungsdienste: für den Browser erlauben, genaue Position an.' : 'In den Einstellungen des Browsers erlauben.', 'warn');
  else if (!f) setLive('v-pos', 'warte auf Standort …', 'unter freiem Himmel geht es schneller', '');
  else {
    const age = Math.round((Date.now() - f.t) / 1000);
    setLive('v-pos', coordText(f.lat, f.lon), '± ' + fmt(f.acc) + ' m' + (isNum(f.alt) ? ' · Höhe ' + fmt(f.alt) + ' m' : '') + (age > 20 ? ' · vor ' + age + ' s' : ''), isNum(f.acc) && f.acc > 50 ? 'warn' : '');
  }
  /* Ausrichtung */
  const o = Sensor.read(1500);
  if (Sensor.state === 'none' || Sensor.state === 'denied') setLive('v-ori', Sensor.state === 'none' ? 'kein Kompass' : 'nicht erlaubt', sensorHelp(), 'warn');
  else if (!Sensor.on) setLive('v-ori', 'noch nicht freigegeben', '', '');
  else if (!o) setLive('v-ori', Date.now() - Sensor.since > 5000 ? 'keine Werte vom Gerät' : 'warte auf Kompass …', Date.now() - Sensor.since > 5000 ? sensorHelp() : '', Date.now() - Sensor.since > 5000 ? 'warn' : '');
  else {
    const acc = o.raw && o.raw.compass_accuracy;
    const noCompass = o.top_heading === null && o.heading === null && o.raw.source === 'relative';
    setLive('v-ori', poseText(o.tilt, o.top_heading, o.heading), noCompass ? 'nur Neigung, kein Kompass' : 'Grad ab magnetisch Nord' + (isNum(acc) ? ', Kompass ± ' + fmt(acc) + '°' : ''), isNum(acc) && acc > 20 ? 'warn' : '');
  }
  /* Bodenschwingung */
  const ml = motionLive();
  if (!S.vib) setLive('v-vib', 'abgeschaltet', 'in den Einstellungen einschalten', '');
  else if (Motion.state === 'none' || Motion.state === 'denied') setLive('v-vib', Motion.state === 'none' ? 'kein Sensor' : 'nicht erlaubt', motionHelp(), 'warn');
  else if (!Motion.on) setLive('v-vib', 'noch nicht freigegeben', '', '');
  else if (!ml) setLive('v-vib', Date.now() - Motion.since > 5000 ? 'keine Werte vom Gerät' : 'warte auf den Sensor …', Date.now() - Motion.since > 5000 ? motionHelp() : '', Date.now() - Motion.since > 5000 ? 'warn' : '');
  else setLive('v-vib', 'Unruhe ' + fmtSig(ml.rms, 2) + ' m/s²', fmt(ml.rate) + ' Werte je Sekunde, Schwingungen bis etwa ' + fmt(ml.rate / 2) + ' Hz', '');
  /* Mikrofon */
  if (A.opening) setLive('v-mic', 'wird verbunden …', '', '');
  else if (!A.ready) setLive('v-mic', A.stream ? 'getrennt' : 'noch nicht freigegeben', '', A.stream ? 'warn' : '');
  else {
    const nc = A.nc || (A.st.channelCount || 1);
    let small = fmt(A.rate) + ' Hz · ' + nc + (nc === 1 ? ' Kanal' : ' Kanäle');
    if (A.trackRate && Math.round(A.trackRate) !== Math.round(A.rate)) small += ' · Browser rechnet von ' + fmt(A.trackRate) + ' Hz um';
    if (A.ctx && A.ctx.state !== 'running') small += ' · Ton ruht: einmal tippen';
    if (A.muted) small += ' · vom System stumm';
    const mp = micProblem();
    setLive('v-mic', A.label || 'Mikrofon', small, mp ? 'bad' : (A.muted || (A.ctx && A.ctx.state !== 'running')) ? 'warn' : '');
  }
  const mp = micProblem();
  if ($('mic-msg').textContent !== mp) showMsg('mic-msg', mp, 'bad');
  /* Filter */
  if (A.ready) {
    const on = [A.st.echoCancellation, A.st.noiseSuppression, A.st.autoGainControl].some(v => v === true);
    setLive('v-filt', filterText(A.st), on ? 'Der Browser hat nicht alles abgeschaltet.' : '', on ? 'warn' : '');
  }
  if (A.ready && (!A.lv || Date.now() - A.lv.at > 1500)) { $('m-txt').textContent = A.ctx && A.ctx.state !== 'running' ? 'Pegel erscheint nach dem nächsten Tippen.' : 'Pegel: –'; $('m-txt').className = 'm-txt'; }
}
function updateButtons() {
  const run = R.phase === 'countdown' || R.phase === 'rec';
  const busy = R.phase !== 'idle';
  const bs = $('b-start'), bc = $('b-cancel');
  bs.textContent = 'Aufnahme starten · ' + durText(S.dur) + (S.delay < 0 ? ' · volle Minute' : '');
  bs.disabled = !A.ready || busy || A.opening || !!micProblem();
  bs.hidden = run;
  bc.hidden = !run; bc.style.flex = run ? '1 1 auto' : '';
  const eb = $('b-enable');
  if (!A.ready) { eb.hidden = false; eb.disabled = A.opening; eb.textContent = A.opening ? 'Wird freigegeben …' : 'Mikrofon, Standort und Kompass freigeben'; }
  else if (A.ctx && A.ctx.state !== 'running') { eb.hidden = false; eb.disabled = false; eb.textContent = 'Ton starten (für den Pegel)'; }
  else eb.hidden = true;
  ['s-dur', 's-delay', 's-fmt', 's-dev', 's-note', 's-ua', 's-vib', 's-kh', 's-anc', 's-mit'].forEach(id => { $(id).disabled = busy; });
  $('b-reconnect').disabled = busy;
  $('ask').hidden = !run;
  khUI();
  $('b-share').disabled = !V.files || busy;
}

/* ------------------------------------------------------------------ Aufnahme */
let R = { phase: 'idle' };                 /* idle | countdown | rec | processing */
function startTap() {
  if (!A.ready || R.phase !== 'idle') return;
  const mp = micProblem();
  if (mp) { showMsg('mic-msg', mp, 'bad'); toast('Erst das iPhone-Mikrofon wählen'); return; }
  unlockAudio();                           /* im Tippen: iOS lässt den Ton sonst ruhen */
  keepAwake(true);
  S.note = ($('s-note').value || '').trim(); saveS();
  /* volle Minute: zwei Telefone mit „volle Minute“ beginnen gleichzeitig (Uhr des Telefons), mindestens 4 s Vorlauf */
  const now = Date.now(), minute = S.delay < 0, kh = S.kh === 'airpods', check = kh && KH.ok !== true;
  let until = minute ? Math.ceil((now + 4000) / 60000) * 60000 : now + S.delay * 1000;
  if (check) until = Math.max(until, now + 2600);          /* Zeit für die Prüfung der AirPods (Piepton 1,2 s) */
  R = { phase: 'countdown', dur: S.dur, delay: round((until - now) / 1000, 1), minute: minute, fmt: S.fmt, ua: S.ua, note: S.note, until: until,
    chunks: [], got: 0, want: 0, nc: 0, startMs: 0, startPerf: 0, ori: [], clipSeen: 0, interrupted: '', spOn: false,
    vib: S.vib ? (Motion.on ? 'on' : Motion.state) : 'off', motion: null, marks: [], mutes: [], muteTimer: null, hp: false,
    kh: kh, anc: kh ? S.anc : '', ans: [], state: null, stateP: 0, mit: [], mitDbUsed: null, dev: [], keyN: 0,
    check: '', checking: check, micLabel: A.label || '', last: '' };
  if (kh) R.hp = hpStart();                /* im Tippen: Stille abspielen, damit die Taste der AirPods ankommt */
  if (KH.on) { R.mit.push([performance.now(), null]); R.mitDbUsed = S.mitDb; }   /* Mithören lief schon (Probe): läuft weiter */
  $('mark-note').textContent = '';
  if (kh) {
    const run = R;
    const go = () => {
      run.checking = false;
      const rise = fmtSigned(round(KH.rise, 0), 0) + ' dB';
      run.check = KH.ok === true ? 'bestanden (Piepton im Mikrofon ' + rise + ')' : KH.ok === false ? 'nicht bestanden (Piepton im Mikrofon ' + rise + '), Mithören gesperrt' : 'nicht möglich';
      if (R !== run || !inRun()) return;
      if (S.mit && KH.ok === true && !KH.on && mitSet(true, 'start')) beep('mit_an');
      if (KH.ok !== true) toast(KH.ok === false ? 'AirPods-Prüfung: Der Ton kommt aus dem Lautsprecher. Mithören bleibt aus.' : 'AirPods-Prüfung nicht möglich');
      khUI(); askUI();
    };
    if (check) khRoute().then(go); else go();
  }
  $('sec-run').hidden = false;
  $('sec-run').scrollIntoView({ block: 'center', behavior: 'smooth' });
  R.timer = setInterval(runTick, 200);
  R.beginTimer = setTimeout(() => { if (R.phase === 'countdown') begin(); }, Math.max(0, until - Date.now()));
  updateButtons(); runTick(); askUI();
}
function clockText(ms) { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
function runTick() {
  if (R.phase === 'countdown') {
    const left = Math.ceil((R.until - Date.now()) / 1000);
    if (left <= 0) { begin(); return; }
    $('run-what').textContent = R.minute ? 'Aufnahme beginnt um ' + clockText(R.until) + ', in' : 'Aufnahme beginnt in';
    $('run-big').textContent = left + ' s';
    $('run-prog').style.width = '0%';
    $('run-hint').textContent = R.checking ? 'Prüfe die AirPods: kurzer Piepton …' : R.minute ? 'Telefon ablegen. Alle Telefone mit „volle Minute“ beginnen gleichzeitig.' : 'Telefon ablegen und nicht mehr berühren.';
    setStatus(R.minute ? 'Warte auf die volle Minute' : 'Startverzögerung läuft', 'busy');
    askUI();
  } else if (R.phase === 'rec') {
    const left = Math.max(0, (R.want - R.got) / A.rate);
    $('run-what').textContent = 'Aufnahme läuft';
    $('run-big').textContent = Math.ceil(left) + ' s';
    $('run-prog').style.width = (100 * R.got / R.want).toFixed(1) + '%';
    const h = $('run-hint');
    h.textContent = A.muted ? 'Mikrofon stumm! Taste am AirPod gleich noch einmal drücken, sonst endet die Aufnahme.' :
      R.clipSeen ? 'Übersteuert! Der Pegel ist zu hoch.' : 'Telefon nicht berühren, Seite offen lassen.';
    h.classList.toggle('bad', A.muted || R.clipSeen > 0);
    if (A.track && (A.track.label || '') !== R.micLabel) {        /* das Mikrofon hat gewechselt */
      R.micLabel = A.track.label || ''; R.dev.push(performance.now());
      if (KH.on) mitSet(false, 'geraet');
      toast('Mikrofon hat gewechselt: ' + (R.micLabel || 'unbekannt'));
    }
    askUI();
    if (Date.now() - R.lastData > 3000) interrupt('Das Mikrofon lieferte keine Werte mehr');
  }
}
function begin() {
  if (R.phase !== 'countdown') return;
  if (A.muted) { interrupt('Mikrofon vom System stummgeschaltet'); return; }
  clearTimeout(R.beginTimer);
  R.phase = 'rec';
  R.want = Math.round(R.dur * A.rate);
  R.lastData = Date.now();
  R.oriTimer = setInterval(() => { const o = Sensor.read(1000); if (o) R.ori.push(o); }, 200);
  if (R.vib === 'on') Motion.rec = { buf: new Float64Array(4 * (Math.ceil(R.dur * 70) + 200)), n: 0 };
  if (A.path === 'worklet') A.node.port.postMessage({ cmd: 'start', frames: R.want });
  else R.spOn = true;
  setStatus('Aufnahme läuft', 'busy');
  updateButtons();
  runTick();
}
/* Antworten auf „Hörst du gerade Wummern?“: Ja oder Nein gilt ab dem Tippen bis zur anderen Antwort; schon in der
   Startverzögerung möglich (die letzte gilt dann ab Beginn). „Anderes Geräusch“ ist ein Zeitpunkt. Zeiten nach der Uhr
   der Seite (performance.now), beim Speichern in Sekunden ab Beginn der Tonaufnahme. */
function flashBtn(id) { const b = $(id); b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
function answer(v, src, when) {
  if (!inRun()) return false;
  const p = isNum(when) ? when : performance.now();
  if (v === 'toggle') v = R.state === 'ja' ? 'nein' : 'ja';
  if (v !== R.state) { R.ans.push({ v: v, src: src, p: p }); R.state = v; R.stateP = p; }
  R.last = (v === 'ja' ? '„Ja“' : '„Nein“') + (src === 'kopfhoerer' ? ' (AirPods)' : '');
  beep(v); flashBtn(v === 'ja' ? 'b-ja' : 'b-nein'); askUI();
  return true;
}
function otherNoise(src, when) {
  if (!inRun()) return false;
  const p = isNum(when) ? when : performance.now();
  R.marks.push({ kind: 'ereignis', src: src, p: p });
  R.last = '„anderes Geräusch“' + (src === 'kopfhoerer' ? ' (AirPods)' : '');
  beep('ereignis'); flashBtn('b-event'); askUI();
  return true;
}
function askUI() {
  if (!inRun() || !R.ans) return;
  const s = R.state, since = R.stateP ? Math.max(0, (performance.now() - R.stateP) / 1000) : 0;
  $('b-ja').setAttribute('aria-pressed', String(s === 'ja'));
  $('b-nein').setAttribute('aria-pressed', String(s === 'nein'));
  $('ask-state').textContent = s === 'ja' ? 'Jetzt: Wummern, seit ' + fmt(since) + ' s' : s === 'nein' ? 'Jetzt: kein Wummern, seit ' + fmt(since) + ' s' : 'Noch keine Antwort';
  const ne = R.marks.filter(m => m.kind === 'ereignis').length, parts = [];
  if (R.ans.length) parts.push('Antworten: ' + R.ans.length);
  if (ne) parts.push('anderes Geräusch: ' + ne);
  if (R.keyN) parts.push('über die AirPods: ' + R.keyN);
  if (R.last) parts.push('zuletzt ' + R.last);
  $('mark-note').textContent = parts.join(' · ');
  $('b-mit').textContent = 'Mithören: ' + (KH.on ? 'an' : 'aus'); $('b-mit').setAttribute('aria-pressed', String(KH.on));
}
/* Antworten, Merker, Mithören, Stummschaltungen und Gerätewechsel in Sekunden ab Beginn der Tonaufnahme */
function marksRel(run, durS) {
  const sp = run.startPerf || (performance.now() - (Date.now() - run.endMs) - durS * 1000);
  const rel = p => (p - sp) / 1000, inside = t => t >= -0.5 && t <= durS + 0.5, clamp = t => Math.max(0, Math.min(durS, t));
  const ivs = list => (list || []).map(iv => [rel(iv[0]), iv[1] === null ? durS : rel(iv[1])])
    .filter(iv => iv[1] > 0 && iv[0] < durS).map(iv => [clamp(iv[0]), clamp(iv[1])]).filter(iv => iv[1] > iv[0]);
  const ereignis = (run.marks || []).filter(m => m.kind === 'ereignis').map(m => rel(m.p)).filter(inside).map(clamp).sort((a, b) => a - b);
  /* Ja/Nein: die letzte Antwort vor Beginn gilt ab 0, jede spätere bis zur nächsten oder bis zum Ende */
  const ans = (run.ans || []).map(a => ({ v: a.v, t: rel(a.p) })).filter(a => a.t <= durS).sort((a, b) => a.t - b.t);
  const ja = [], nein = [];
  let cur = null, from = 0;
  ans.forEach(a => {
    const t = Math.max(0, a.t);
    if (a.v === cur) return;
    if (cur && t > from) (cur === 'ja' ? ja : nein).push([from, t]);
    cur = a.v; from = t;
  });
  if (cur && durS > from) (cur === 'ja' ? ja : nein).push([from, durS]);
  const sum = list => list.reduce((x, iv) => x + iv[1] - iv[0], 0);
  return { ja: ja, nein: nein, ereignis: ereignis, stumm: ivs(run.mutes), mit: ivs(run.mit),
    dev: (run.dev || []).map(rel).filter(inside).map(clamp).sort((a, b) => a - b),
    hp: run.keyN || 0, n: ans.length, jaPct: durS > 0 ? 100 * sum(ja) / durS : 0, neinPct: durS > 0 ? 100 * sum(nein) / durS : 0 };
}
function stopRun(run) {
  clearInterval(run.timer); clearInterval(run.oriTimer); clearTimeout(run.beginTimer); clearTimeout(run.muteTimer);
  if (KH.on) mitSet(false, 'ende');
  if (run.hp) hpStop();
  run.spOn = false;
  if (Motion.rec) { run.motion = Motion.rec; Motion.rec = null; }
  if (A.path === 'worklet' && A.node && A.node.port) { try { A.node.port.postMessage({ cmd: 'stop' }); } catch (e) { /* getrennt */ } }
}
function cancelTap() {
  if (R.phase !== 'countdown' && R.phase !== 'rec') return;
  stopRun(R); R = { phase: 'idle' };
  $('sec-run').hidden = true;
  setStatus('Aufnahme abgebrochen, nichts gespeichert', 'wait');
  keepAwake(false);
  updateButtons();
}
function interrupt(reason) {
  if (R.phase === 'countdown') { stopRun(R); R = { phase: 'idle' }; $('sec-run').hidden = true; setStatus('Abgebrochen: ' + reason, 'wait'); updateButtons(); return; }
  if (R.phase !== 'rec') return;
  R.interrupted = reason;
  finish();
}
function sameChannels(a, b) { for (let i = 0; i < a.length; i++) { if (Math.abs(a[i] - b[i]) > 1e-7) return false; } return true; }
function allZero(a) { for (let i = 0; i < a.length; i++) { if (a[i] !== 0) return false; } return true; }
async function finish() {
  if (R.phase !== 'rec') return;
  const run = R;
  run.phase = 'processing'; run.endMs = Date.now();
  stopRun(run);
  $('sec-run').hidden = true;
  updateButtons();
  if (!run.got || !run.chunks.length) {
    R = { phase: 'idle' };
    setStatus('Keine Werte aufgenommen' + (run.interrupted ? ': ' + run.interrupted : ''), 'bad');
    updateButtons(); return;
  }
  setStatus('Rechne …', 'busy');
  try {
    const nc = run.nc || run.chunks[0].length, n = run.got, ch = [];
    for (let c = 0; c < nc; c++) ch.push(new Float32Array(n));
    let off = 0;
    for (const piece of run.chunks) {
      const m = Math.min(piece[0].length, n - off);
      for (let c = 0; c < nc; c++) ch[c].set((piece[c] || piece[piece.length - 1]).subarray(0, m), off);
      off += m;
      if (off >= n) break;
    }
    run.chunks = null;
    /* gleiche Kanäle zusammenlegen; ein Kanal aus lauter Nullen ist kein Mikrofonsignal */
    let chNote = '';
    if (ch.length > 1) {
      const keep = ch.filter(a => !allZero(a));
      if (keep.length && keep.length < ch.length) { chNote = (ch.length - keep.length) + ' leere Kanäle weggelassen'; ch.splice(0, ch.length, ...keep); }
      if (ch.length > 1 && ch.slice(1).every(a => sameChannels(ch[0], a))) { chNote = (chNote ? chNote + '; ' : '') + ch.length + ' gleiche Kanäle als einer gespeichert'; ch.length = 1; }
    }
    const start = new Date(run.startMs || (run.endMs - n / A.rate * 1000));
    const end = new Date(start.getTime() + n / A.rate * 1000);
    /* Bodenschwingung: Werte ab Beginn der Tonaufnahme bis zu ihrem Ende */
    let vib = null, vibCsv = '';
    if (run.motion && run.motion.n) {
      const b = run.motion.buf, durS = n / A.rate;
      const sp = run.startPerf || (performance.now() - (Date.now() - run.endMs) - durS * 1000);
      const t = [], x = [], y = [], z = [];
      for (let i = 0; i < run.motion.n; i++) {
        const tt = (b[i * 4] - sp) / 1000;
        if (tt < -0.05 || tt > durS + 0.05) continue;
        t.push(tt); x.push(b[i * 4 + 1]); y.push(b[i * 4 + 2]); z.push(b[i * 4 + 3]);
      }
      vib = vibrationOf(t, x, y, z, durS, oriMedian(run.ori));
      if (vib) vibCsv = vibCsvText(t, x, y, z, vib);
    }
    run.motion = null;
    run.markT = marksRel(run, n / A.rate);
    const meta = await buildMeta(run, ch, start, end, chNote, vib);
    const wav = encodeWav(ch, A.rate, run.fmt, meta);
    meta.wav_bytes = wav.size;
    await openResult({ meta: meta, wav: wav, ch: ch, rate: A.rate, vib: vib, vibCsv: vibCsv }, true);
  } catch (e) {
    setStatus('Fehler beim Auswerten: ' + ((e && e.message) || e), 'bad');
  }
  R = { phase: 'idle' };
  keepAwake(false);
  updateButtons();
}

/* ------------------------------------------------------------------ Metadaten und Tabelle */
function vibNum(vib, j, what) {
  if (!vib || !vib.comp[j]) return null;
  const v = vib.comp[j][what];
  if (!isNum(v)) return null;
  return what === 'fmax' ? round(v, 2) : Number(v.toPrecision(4));
}
function vibNoteOf(run, vib) {
  if (vib) return '';
  if (run.vib === 'off') return 'abgeschaltet';
  if (run.vib === 'none') return 'kein Sensor';
  if (run.vib === 'denied') return 'nicht erlaubt';
  return 'keine Werte';
}
async function buildMeta(run, ch, start, end, chNote, vib) {
  const mk = run.markT || { ja: [], nein: [], ereignis: [], stumm: [], mit: [], dev: [], hp: 0, n: 0, jaPct: 0, neinPct: 0 };
  const ivText = a => a.map(iv => iv[0].toFixed(1) + '-' + iv[1].toFixed(1)).join(' ');
  const pos = posSummary(start.getTime(), end.getTime());
  const ori = oriSummary(run.ori);
  const st = sampleStats(ch);
  const n = ch[0].length;
  let id = baseName(start);
  if (Store.ok) { try { if (await Store.has(id)) id += '_' + pad(start.getMilliseconds(), 3); } catch (e) { /* ohne Prüfung */ } }
  return {
    id: id, file_wav: id + '.wav',
    start_local: isoLocal(start), start_utc: start.toISOString(), utc_offset: offIso(start), time_zone: timeZone(),
    duration_s: round(n / A.rate, 3), duration_set_s: run.dur, delay_s: run.delay,
    sample_rate_hz: A.rate, mic_sample_rate_hz: A.trackRate, channels: ch.length, channels_note: chNote,
    sample_format: run.fmt === 'i24' ? 'int24' : 'float32',
    input_label: A.label, capture_path: A.path,
    echo_cancellation: typeof A.st.echoCancellation === 'boolean' ? A.st.echoCancellation : null,
    noise_suppression: typeof A.st.noiseSuppression === 'boolean' ? A.st.noiseSuppression : null,
    auto_gain_control: typeof A.st.autoGainControl === 'boolean' ? A.st.autoGainControl : null,
    latitude: pos ? round(pos.lat, 7) : null, longitude: pos ? round(pos.lon, 7) : null,
    gps_accuracy_m: pos ? round(pos.acc, 1) : null, gps_fixes: pos ? pos.n : 0, gps_spread_m: pos ? round(pos.spread, 1) : null,
    gps_age_s: pos ? round(pos.age, 0) : null, altitude_m: pos ? round(pos.alt, 1) : null, altitude_accuracy_m: pos ? round(pos.altAcc, 1) : null,
    top_heading_deg: ori && ori.top ? round(ori.top.m, 1) : null, back_heading_deg: ori && ori.back ? round(ori.back.m, 1) : null,
    tilt_deg: ori ? round(ori.tilt, 1) : null, roll_deg: ori ? round(ori.roll, 1) : null,
    heading_spread_deg: ori ? round(ori.spread, 1) : null, compass_accuracy_deg: ori ? round(ori.acc, 1) : null,
    compass_north: ori && (ori.top || ori.back) ? 'magnetic' : '', orientation_readings: ori ? ori.n : 0, orientation_source: ori ? ori.source : '',
    device_beta_deg: ori ? round(ori.beta, 1) : null, device_gamma_deg: ori ? round(ori.gamma, 1) : null,
    compass_heading_deg: ori && ori.compass ? round(ori.compass.m, 1) : null,
    peak_dbfs: round(dbOf(st.peak), 2), rms_dbfs: round(dbOf(st.rms), 2), dc_offset: isNum(st.dc) ? Number(st.dc.toExponential(3)) : null, clipped_samples: st.clipped,
    vib_file: vib ? id + '_Schwingung.csv' : '', vib_samples: vib ? vib.n : 0, vib_rate_hz: vib ? round(vib.rate, 2) : null,
    vib_interval_ms: vib && isNum(Motion.ival) ? round(Motion.ival, 2) : null, vib_timing_sd_ms: vib ? round(vib.sdDtMs, 2) : null, vib_gaps: vib ? vib.gaps : null,
    vib_frame: vib ? vib.frame : '', vib_frame_note: vib ? vib.why : '',
    vib_up_rms_ms2: vibNum(vib, 0, 'rms'), vib_up_peak_ms2: vibNum(vib, 0, 'peak'), vib_up_fmax_hz: vibNum(vib, 0, 'fmax'),
    vib_h1_name: vib ? vib.names[1] : '', vib_h1_rms_ms2: vibNum(vib, 1, 'rms'), vib_h1_peak_ms2: vibNum(vib, 1, 'peak'), vib_h1_fmax_hz: vibNum(vib, 1, 'fmax'),
    vib_h2_name: vib ? vib.names[2] : '', vib_h2_rms_ms2: vibNum(vib, 2, 'rms'), vib_h2_peak_ms2: vibNum(vib, 2, 'peak'), vib_h2_fmax_hz: vibNum(vib, 2, 'fmax'),
    vib_strongest: vib ? vib.names[vib.strongest] : '',
    vib_gravity_ms2: vib ? round(vib.g, 3) : null, vib_units_raw: vib ? vib.units : '',
    vib_note: vibNoteOf(run, vib),
    wummern_ja_s: ivText(mk.ja), wummern_nein_s: ivText(mk.nein),
    wummern_ja_pct: mk.n ? round(mk.jaPct, 1) : null, wummern_nein_pct: mk.n ? round(mk.neinPct, 1) : null, wummern_antworten_n: mk.n,
    ereignis_n: mk.ereignis.length, ereignis_s: mk.ereignis.map(t => t.toFixed(1)).join(' '),
    merker_kopfhoerer_n: mk.hp,
    kopfhoerer: run.kh ? 'AirPods' : 'ohne', geraeuschunterdrueckung: run.kh ? ANC_TEXT[run.anc] || 'unbekannt' : '',
    mithoeren_s: ivText(mk.mit), mithoeren_db: mk.mit.length && isNum(run.mitDbUsed) ? run.mitDbUsed : null,
    airpods_pruefung: run.kh ? (run.check || 'nicht abgeschlossen') : '',
    stumm_s: ivText(mk.stumm), geraetewechsel_s: mk.dev.map(t => t.toFixed(1)).join(' '),
    start_mode: run.minute ? 'volle Minute' : '',
    interrupted: run.interrupted || '',
    note: run.note || '',
    device: run.ua ? UA : '',
    app_version: APP_VERSION
  };
}
function sampleStats(ch) {
  let pk = 0, sq = 0, sum = 0, cl = 0, n = 0;
  ch.forEach(a => { for (let i = 0; i < a.length; i++) { const x = a[i], ax = x < 0 ? -x : x; if (ax > pk) pk = ax; sq += x * x; sum += x; if (ax >= 0.9999) cl++; } n += a.length; });
  return { peak: pk, rms: Math.sqrt(sq / n), dc: sum / n, clipped: cl };
}
const COLS = ['file_wav', 'start_local', 'start_utc', 'utc_offset', 'duration_s', 'sample_rate_hz', 'channels', 'sample_format', 'input_label',
  'echo_cancellation', 'noise_suppression', 'auto_gain_control', 'latitude', 'longitude', 'gps_accuracy_m', 'gps_fixes', 'gps_spread_m', 'gps_age_s',
  'altitude_m', 'altitude_accuracy_m', 'top_heading_deg', 'back_heading_deg', 'tilt_deg', 'roll_deg', 'heading_spread_deg', 'compass_accuracy_deg',
  'compass_north', 'orientation_readings', 'orientation_source', 'device_beta_deg', 'device_gamma_deg', 'compass_heading_deg',
  'peak_dbfs', 'rms_dbfs', 'dc_offset', 'clipped_samples',
  'vib_file', 'vib_samples', 'vib_rate_hz', 'vib_interval_ms', 'vib_timing_sd_ms', 'vib_gaps', 'vib_frame', 'vib_frame_note',
  'vib_up_rms_ms2', 'vib_up_peak_ms2', 'vib_up_fmax_hz', 'vib_h1_name', 'vib_h1_rms_ms2', 'vib_h1_peak_ms2', 'vib_h1_fmax_hz',
  'vib_h2_name', 'vib_h2_rms_ms2', 'vib_h2_peak_ms2', 'vib_h2_fmax_hz', 'vib_strongest',
  'vib_gravity_ms2', 'vib_units_raw', 'vib_note', 'interrupted', 'note',
  'wummern_ja_s', 'wummern_nein_s', 'wummern_ja_pct', 'wummern_nein_pct', 'wummern_antworten_n', 'ereignis_n', 'ereignis_s',
  'merker_kopfhoerer_n', 'kopfhoerer', 'geraeuschunterdrueckung', 'mithoeren_s', 'mithoeren_db', 'airpods_pruefung', 'stumm_s',
  'geraetewechsel_s', 'hoere_es_n', 'hoere_es_s',
  'channels_note', 'mic_sample_rate_hz', 'capture_path', 'duration_set_s', 'delay_s', 'start_mode', 'time_zone', 'device', 'app_version'];
function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? (isFinite(v) ? String(v) : '') : String(v);
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csvTable(metas) { return COLS.join(';') + '\n' + metas.map(m => COLS.map(k => csvCell(m[k])).join(';')).join('\n') + '\n'; }

/* ------------------------------------------------------------------ WAV schreiben und lesen
   RIFF/WAVE: 32 bit Gleitkomma (Format 3, mit „fact“) oder 24 bit ganzzahlig (Format 1). Die Werte sind genau die
   des Mikrofons. Hinter den Werten ein Abschnitt LIST/INFO mit Zeit, Ort, Ausrichtung und Notiz. */
function infoChunk(pairs) {
  const enc = new TextEncoder(), parts = [];
  let size = 4;
  pairs.forEach(p => {
    if (!p[1]) return;
    const b = enc.encode(String(p[1]).replace(/[\r\n]+/g, ' '));
    const len = b.length + 1;                      /* mit abschließender Null */
    parts.push({ id: p[0], b: b, len: len });
    size += 8 + len + (len & 1);
  });
  const out = new Uint8Array(8 + size), v = new DataView(out.buffer);
  const tag = (s, o) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  tag('LIST', 0); v.setUint32(4, size, true); tag('INFO', 8);
  let o = 12;
  parts.forEach(p => { tag(p.id, o); v.setUint32(o + 4, p.len, true); out.set(p.b, o + 8); o += 8 + p.len + (p.len & 1); });
  return out;
}
function wavComment(m) {
  const kv = [['start_local', m.start_local], ['start_utc', m.start_utc], ['latitude', m.latitude], ['longitude', m.longitude], ['gps_accuracy_m', m.gps_accuracy_m],
    ['altitude_m', m.altitude_m], ['top_heading_deg', m.top_heading_deg], ['back_heading_deg', m.back_heading_deg], ['tilt_deg', m.tilt_deg],
    ['compass_north', m.compass_north], ['echo_cancellation', m.echo_cancellation], ['noise_suppression', m.noise_suppression],
    ['auto_gain_control', m.auto_gain_control], ['input', m.input_label], ['interrupted', m.interrupted], ['note', m.note],
    ['wummern_ja_s', m.wummern_ja_s], ['wummern_nein_s', m.wummern_nein_s], ['ereignis_s', m.ereignis_s],
    ['kopfhoerer', m.kopfhoerer === 'AirPods' ? 'AirPods' : ''], ['geraeuschunterdrueckung', m.geraeuschunterdrueckung],
    ['mithoeren_s', m.mithoeren_s], ['mithoeren_db', m.mithoeren_db], ['stumm_s', m.stumm_s], ['geraetewechsel_s', m.geraetewechsel_s],
    ['start_mode', m.start_mode]];
  return kv.filter(p => p[1] !== null && p[1] !== undefined && p[1] !== '').map(p => p[0] + '=' + p[1]).join('; ');
}
function encodeWav(ch, rate, format, meta) {
  const nc = ch.length, n = ch[0].length, isFloat = format !== 'i24', bps = isFloat ? 4 : 3;
  const sr = Math.round(rate), blockAlign = nc * bps, dataBytes = n * blockAlign;
  const fmtSize = isFloat ? 18 : 16, factBytes = isFloat ? 12 : 0;
  const list = infoChunk([['INAM', meta.id], ['ICRD', meta.start_local], ['ICMT', wavComment(meta)], ['ISFT', 'Tiefton ' + APP_VERSION]]);
  const total = 12 + 8 + fmtSize + factBytes + 8 + dataBytes + (dataBytes & 1) + list.length;
  if (total > 4294967295) throw new Error('Die Aufnahme ist für eine WAV-Datei zu groß.');
  const buf = new ArrayBuffer(total), v = new DataView(buf), u8 = new Uint8Array(buf);
  let p = 0;
  const tag = s => { for (let i = 0; i < 4; i++) u8[p++] = s.charCodeAt(i); };
  const u32 = x => { v.setUint32(p, x, true); p += 4; };
  const u16 = x => { v.setUint16(p, x, true); p += 2; };
  tag('RIFF'); u32(total - 8); tag('WAVE');
  tag('fmt '); u32(fmtSize); u16(isFloat ? 3 : 1); u16(nc); u32(sr); u32(sr * blockAlign); u16(blockAlign); u16(bps * 8); if (isFloat) u16(0);
  if (isFloat) { tag('fact'); u32(4); u32(n); }
  tag('data'); u32(dataBytes);
  if (isFloat) {
    for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) { v.setFloat32(p, ch[c][i], true); p += 4; }
  } else {
    for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) {
      let x = ch[c][i];
      x = x > 1 ? 1 : x < -1 ? -1 : (x || 0);
      let q = Math.round(x < 0 ? x * 8388608 : x * 8388607);
      if (q > 8388607) q = 8388607; else if (q < -8388608) q = -8388608;
      u8[p++] = q & 255; u8[p++] = (q >> 8) & 255; u8[p++] = (q >> 16) & 255;
    }
  }
  if (dataBytes & 1) u8[p++] = 0;
  u8.set(list, p);
  return new Blob([buf], { type: 'audio/wav' });
}
function decodeWav(buf) {
  const v = new DataView(buf), L = buf.byteLength;
  const tag = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (L < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('keine WAV-Datei');
  let p = 12, f = null, data = null;
  while (p + 8 <= L) {
    const id = tag(p), size = v.getUint32(p + 4, true), b = p + 8;
    if (id === 'fmt ') {
      f = { tag: v.getUint16(b, true), nc: v.getUint16(b + 2, true), rate: v.getUint32(b + 4, true), bits: v.getUint16(b + 14, true) };
      if (f.tag === 0xFFFE && size >= 26) f.tag = v.getUint16(b + 24, true);
    } else if (id === 'data') data = { off: b, size: Math.min(size, L - b) };
    p = b + size + (size & 1);
  }
  if (!f || !data) throw new Error('WAV-Datei ohne Werte');
  const bps = f.bits / 8, n = Math.floor(data.size / (bps * f.nc)), ch = [];
  for (let c = 0; c < f.nc; c++) ch.push(new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < f.nc; c++) {
    const o = data.off + (i * f.nc + c) * bps;
    let x;
    if (f.tag === 3 && f.bits === 32) x = v.getFloat32(o, true);
    else if (f.bits === 24) x = ((v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16)) << 8 >> 8) / 8388608;
    else if (f.bits === 16) x = v.getInt16(o, true) / 32768;
    else throw new Error('Format der WAV-Datei wird nicht gelesen');
    ch[c][i] = x;
  }
  return { rate: f.rate, ch: ch };
}

/* ------------------------------------------------------------------ Rechnen: Fourier-Transformation
   Radix 2, in place; zwei reelle Fenster zugleich (eines als Realteil, eines als Imaginärteil). */
const fftTables = new Map();
function fftTab(n) {
  let t = fftTables.get(n);
  if (t) return t;
  const bits = Math.round(Math.log2(n)), rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n; i++) { let x = i, r = 0; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  t = { rev: rev, cos: cos, sin: sin };
  fftTables.set(n, t);
  return t;
}
function fft(re, im) {
  const n = re.length, t = fftTab(n), rev = t.rev, cos = t.cos, sin = t.sin;
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = i, k = 0; j < i + half; j++, k += step) {
        const l = j + half, c = cos[k], s = sin[k];
        const tr = re[l] * c + im[l] * s, ti = im[l] * c - re[l] * s;
        re[l] = re[j] - tr; im[l] = im[j] - ti;
        re[j] += tr; im[j] += ti;
      }
    }
  }
}
function hann(N) { const w = new Float64Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); return w; }
function pow2(x) { return Math.pow(2, Math.round(Math.log2(Math.max(2, x)))); }
/* ein Fenster laden: Mittelwert abziehen (nur für die Rechnung), Hann-Fenster anlegen */
function loadFrame(x, s, N, w, dst) {
  const e = Math.min(s + N, x.length);
  let m = 0;
  for (let i = s; i < e; i++) m += x[i];
  m = e > s ? m / (e - s) : 0;
  for (let i = 0; i < N; i++) { const k = s + i; dst[i] = k < e ? (x[k] - m) * w[i] : 0; }
}
/* aus einer Transformation zweier Fenster die Leistung beider für Bin k */
function pairPower(re, im, N, k, out2) {
  const j = k === 0 ? 0 : N - k, a = re[k], b = im[k], c = re[j], d = im[j];
  out2[0] = ((a + c) * (a + c) + (b - d) * (b - d)) * 0.25;
  out2[1] = ((b + d) * (b + d) + (c - a) * (c - a)) * 0.25;
}
const WIN_S = { 100: 0.68, 200: 0.68, 500: 0.34, 2000: 0.085, 0: 0.0213 };
/* Spektrogramm bis fmax (0 = alle Frequenzen): Leistungsdichte in dB, einseitig, relativ zum Vollausschlag² je Hz */
async function spectrogram(x, fs, fmax, progress, forceN) {
  const total = x.length;
  let N = forceN || Math.max(256, Math.min(65536, pow2(fs * (WIN_S[fmax] || WIN_S[0]))));
  while (N > total && N > 16) N >>= 1;
  const nyq = fs / 2, top = fmax > 0 ? Math.min(fmax, nyq) : nyq, df = fs / N;
  const nb = Math.min(N / 2, Math.ceil(top / df)) + 1;
  let hop = N / 4, nT = total >= N ? Math.floor((total - N) / hop) + 1 : 1;
  const MAXF = 1200;
  if (nT > MAXF) { hop = Math.ceil((total - N) / (MAXF - 1)); nT = Math.floor((total - N) / hop) + 1; }
  const w = hann(N);
  let U = 0;
  for (let i = 0; i < N; i++) U += w[i] * w[i];
  const sc = 2 / (fs * U), sc0 = 1 / (fs * U);
  const out = new Float32Array(nT * nb), re = new Float64Array(N), im = new Float64Array(N), pp = [0, 0];
  let tick = Date.now();
  for (let t = 0; t < nT; t += 2) {
    loadFrame(x, t * hop, N, w, re);
    if (t + 1 < nT) loadFrame(x, (t + 1) * hop, N, w, im); else im.fill(0);
    fft(re, im);
    for (let k = 0; k < nb; k++) {
      pairPower(re, im, N, k, pp);
      const s = (k === 0 || k === N / 2) ? sc0 : sc;
      out[t * nb + k] = 10 * Math.log10(pp[0] * s + 1e-30);
      if (t + 1 < nT) out[(t + 1) * nb + k] = 10 * Math.log10(pp[1] * s + 1e-30);
    }
    if (Date.now() - tick > 40) { if (progress) progress(t / nT); await yieldUI(); tick = Date.now(); }
  }
  return { nT: nT, nb: nb, data: out, N: N, hop: hop, df: df, fs: fs, t0: N / 2 / fs, dt: hop / fs, top: top, dur: total / fs, fmax: fmax };
}
/* mittleres Spektrum nach Welch: Hann, 50 % Überlappung, Auflösung etwa 1,5 Hz */
async function welch(x, fs, progress) {
  const total = x.length;
  let N = pow2(fs / 1.5);
  N = Math.max(256, Math.min(65536, N));
  while (N > total && N > 256) N >>= 1;
  const hop = N / 2, nseg = total >= N ? Math.floor((total - N) / hop) + 1 : 1;
  const w = hann(N);
  let U = 0;
  for (let i = 0; i < N; i++) U += w[i] * w[i];
  const acc = new Float64Array(N / 2 + 1), re = new Float64Array(N), im = new Float64Array(N), pp = [0, 0];
  let tick = Date.now();
  for (let s = 0; s < nseg; s += 2) {
    loadFrame(x, s * hop, N, w, re);
    if (s + 1 < nseg) loadFrame(x, (s + 1) * hop, N, w, im); else im.fill(0);
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) { pairPower(re, im, N, k, pp); acc[k] += pp[0] + (s + 1 < nseg ? pp[1] : 0); }
    if (Date.now() - tick > 40) { if (progress) progress(s / nseg); await yieldUI(); tick = Date.now(); }
  }
  const db = new Float32Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) {
    const sc = (k === 0 || k === N / 2) ? 1 / (fs * U) : 2 / (fs * U);
    db[k] = 10 * Math.log10(acc[k] / nseg * sc + 1e-30);
  }
  return { N: N, df: fs / N, nseg: nseg, db: db, fs: fs };
}

/* ------------------------------------------------------------------ Bild: Spektrogramm und Spektrum */
const VIRIDIS = (() => {
  const c = [[0.2777273272234177, 0.005407344544966578, 0.3340998053353061], [0.1050930431085774, 1.404613529898575, 1.384590162594685],
    [-0.3308618287255563, 0.214847559468213, 0.09509516302823659], [-4.634230498983486, -5.799100973351585, -19.33244095627987],
    [6.228269936347081, 14.17993336680509, 56.69055260068105], [4.776384997670288, -13.74514537774601, -65.35303263337234],
    [-5.435455855934631, 4.645852612178535, 26.3124352495832]];
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    for (let k = 0; k < 3; k++) { let v = c[6][k]; for (let j = 5; j >= 0; j--) v = c[j][k] + t * v; lut[i * 3 + k] = Math.max(0, Math.min(255, Math.round(v * 255))); }
  }
  return lut;
})();
const FIG = { ink: '#14171B', text: '#2B3138', muted: '#55606B', grid: '#E3E7EC', accent: '#8E1F5E', band: 'rgba(142,31,94,0.16)',
  shade: 'rgba(142,31,94,0.06)', warn: '#A3231C', font: 'system-ui, -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif' };
function rgbOf(i) { const k = Math.max(0, Math.min(255, i)) * 3; return 'rgb(' + VIRIDIS[k] + ',' + VIRIDIS[k + 1] + ',' + VIRIDIS[k + 2] + ')'; }
function niceStep(range, n) {
  const raw = range / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
function ticks(lo, hi, n) {
  const s = niceStep(hi - lo, n), out = [];
  for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-9; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v);
  return { v: out, step: s };
}
function decOf(step) { return step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step) - 1e-9)); }
/* oberes Ende der Farbskala: 99,5 % der Werte liegen darunter, damit ein einzelner Stoß die Skala nicht verdirbt */
function spectroHi(an) {
  if (isNum(an.hi995)) return an.hi995;
  const nT = an.nT, nb = an.nb, data = an.data, sample = [], every = Math.max(1, Math.floor(nT * Math.max(1, nb - 1) / 40000));
  let cnt = 0;
  for (let i = 0; i < nT; i++) for (let k = 1; k < nb; k++) { if (cnt++ % every === 0) sample.push(data[i * nb + k]); }
  sample.sort((p, q) => p - q);
  an.hi995 = sample.length ? sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.995))] : 0;
  return an.hi995;
}
function spectroImage(an, dyn, hiFixed) {
  const hi = isNum(hiFixed) ? hiFixed : spectroHi(an), lo = hi - dyn, key = 'img' + dyn + '_' + hi.toFixed(3);
  if (an[key]) return an[key];
  const nT = an.nT, nb = an.nb, data = an.data;
  const cv = document.createElement('canvas');
  cv.width = nT; cv.height = nb;
  const g = cv.getContext('2d'), im = g.createImageData(nT, nb), d = im.data;
  for (let i = 0; i < nT; i++) for (let k = 0; k < nb; k++) {
    let u = (data[i * nb + k] - lo) / dyn;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ci = Math.round(u * 255) * 3, p = ((nb - 1 - k) * nT + i) * 4;
    d[p] = VIRIDIS[ci]; d[p + 1] = VIRIDIS[ci + 1]; d[p + 2] = VIRIDIS[ci + 2]; d[p + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  an[key] = { canvas: cv, lo: lo, hi: hi };
  return an[key];
}
/* Aufteilung: Spektrogramm des Tons; darunter, falls aufgenommen, die Bodenschwingung in drei Richtungen (Verläufe,
   Spektrogramme, alle mit derselben Zeitachse, und ihr mittleres Spektrum); zuletzt das mittlere Spektrum des Tons */
function figLayout(W, f, nHead, hasVib, legRows) {
  const L = { f: f, pad: Math.round(f * 1.1), W: W };
  L.headH = nHead ? Math.round(f * 0.6 + nHead * f * 1.45 + f * 0.4) : 0;
  L.x0 = Math.round(f * 5.4);
  L.w = W - L.x0 - Math.round(f * 6.4);
  const ex = !!nHead, H = (fr, minF) => Math.round(Math.max(L.w * fr, f * minF));
  let y = L.headH + Math.round(f * 2.1);
  L.p1 = { y: y, h: H(ex ? 0.42 : 0.62, 15) };
  y += L.p1.h + Math.round(f * 5.1);
  if (legRows) { L.legY = L.p1.y + L.p1.h + Math.round(f * 3.3); y += Math.round(f * (0.3 + legRows * 1.3)); }
  if (hasVib) {
    L.pt = []; L.pg = [];
    for (let i = 0; i < 3; i++) { L.pt.push({ y: y, h: H(ex ? 0.065 : 0.13, 4.2) }); y += L.pt[i].h + Math.round(f * (i < 2 ? 0.6 : 2.6)); }
    for (let i = 0; i < 3; i++) { L.pg.push({ y: y, h: H(ex ? 0.1 : 0.2, 6.5) }); y += L.pg[i].h + Math.round(f * (i < 2 ? 0.6 : 5.1)); }
    L.pf = { y: y, h: H(ex ? 0.21 : 0.38, 10) };
    y += L.pf.h + Math.round(f * 5.1);
  }
  L.p2 = { y: y, h: H(ex ? 0.23 : 0.4, 10) };
  L.H = y + L.p2.h + Math.round(f * 3.4);
  return L;
}
function fitText(g, s, maxW) {
  if (g.measureText(s).width <= maxW) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (g.measureText(s.slice(0, mid) + ' …').width <= maxW) lo = mid; else hi = mid - 1; }
  return s.slice(0, lo) + ' …';
}
function drawFigure(g, L, an, wl, meta, dyn, head, vib, vsp) {
  const f = L.f;
  g.save();
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, L.W, L.H);
  g.textBaseline = 'alphabetic';
  if (head) {
    let y = Math.round(f * 1.75);
    head.forEach((ln, i) => {
      g.font = (i === 0 ? '700 ' + Math.round(f * 1.2) : '400 ' + f) + 'px ' + FIG.font;
      g.fillStyle = ln.warn ? FIG.warn : (i === 0 ? FIG.ink : FIG.text);
      g.textAlign = 'left';
      g.fillText(fitText(g, ln.text, L.W - 2 * L.pad), L.pad, y);
      y += Math.round(f * 1.45);
    });
  }
  const mk = marksOf(meta);
  drawSpectro(g, L, an, dyn, L.p1, { title: 'Ton: Spektrogramm 0–' + fmt(an.top) + ' Hz', cb: 'dB (relativ)', dur: an.dur, details: true, marks: mk });
  if (L.legY) drawLegend(g, f, L.x0, L.legY, L.w, legendItems(mk));
  if (L.pt && vib && vsp) drawVib(g, L, vib, vsp, an.dur, dyn);
  drawSpectrum(g, L, wl, an);
  g.restore();
}
function vText(g, s, x, y, room, short) {
  g.save(); g.translate(x, y); g.rotate(-Math.PI / 2); g.textAlign = 'center';
  g.fillText(short && g.measureText(s).width > room ? short : s, 0, 0); g.restore();
}
/* Titel links über einem Feld, Angaben rechts daneben, soweit Platz ist (sonst kürzer oder gar nicht) */
function panelTitle(g, f, x0, w, y, title, details) {
  g.font = '600 ' + f + 'px ' + FIG.font; g.fillStyle = FIG.ink; g.textAlign = 'left';
  g.fillText(title, x0, y);
  const room = w - g.measureText(title).width - f * 1.2;
  g.font = Math.round(f * 0.9) + 'px ' + FIG.font; g.fillStyle = FIG.muted; g.textAlign = 'right';
  const fit = details.find(s => g.measureText(s).width <= room);
  if (fit) g.fillText(fit, x0 + w, y);
}
/* Beschriftung oben links im Feld, auf hellem Grund */
function inLabel(g, f, x, y, text, color) {
  g.save();
  g.font = '600 ' + Math.round(f * 0.88) + 'px ' + FIG.font; g.textAlign = 'left'; g.textBaseline = 'top';
  const tw = g.measureText(text).width;
  g.fillStyle = 'rgba(255,255,255,0.88)'; g.fillRect(x + f * 0.3, y + f * 0.25, tw + f * 0.6, f * 1.25);
  g.fillStyle = color || FIG.ink; g.fillText(text, x + f * 0.6, y + f * 0.42);
  g.restore();
}
function drawColorbar(g, L, yTop, yBot, lo, hi, label) {
  const f = L.f, h = yBot - yTop, cbx = L.x0 + L.w + Math.round(f * 0.8), cbw = Math.round(f * 1.0), dyn = hi - lo;
  const gr = g.createLinearGradient(0, yBot, 0, yTop);
  for (let i = 0; i <= 16; i++) gr.addColorStop(i / 16, rgbOf(Math.round(i / 16 * 255)));
  g.fillStyle = gr; g.fillRect(cbx, yTop, cbw, h);
  g.strokeStyle = FIG.ink; g.lineWidth = Math.max(1, f / 12); g.strokeRect(cbx, yTop, cbw, h);
  g.fillStyle = FIG.text; g.font = Math.round(f * 0.92) + 'px ' + FIG.font; g.textAlign = 'left';
  const tc = ticks(lo, hi, Math.max(3, Math.floor(h / (f * 2.6))));
  tc.v.forEach(v => { const y = yTop + h * (1 - (v - lo) / dyn); g.beginPath(); g.moveTo(cbx + cbw, y); g.lineTo(cbx + cbw + f * 0.35, y); g.stroke(); g.fillText(fmt(v), cbx + cbw + f * 0.5, y + f * 0.33); });
  vText(g, label, cbx + cbw + f * 4.4, yTop + h / 2, h, 'dB');
}
/* Spektrogramm in einem Feld. opt: title (mit details), label (im Feld), hi (feste Farbskala), timeLabels, colorbar, cb */
function drawSpectro(g, L, an, dyn, box, opt) {
  const f = L.f, x0 = L.x0, y0 = box.y, w = L.w, h = box.h, dur = opt.dur || an.dur, top = an.top, lw = Math.max(1, f / 12);
  if (opt.title) {
    const win = fmt(an.N / an.fs, an.N / an.fs < 0.1 ? 3 : 2) + ' s', res = fmt(an.df, an.df < 10 ? 2 : 0) + ' Hz';
    panelTitle(g, f, x0, w, y0 - Math.round(f * 0.6), opt.title,
      ['Fenster ' + win + ' · Auflösung ' + res + ' · Überlappung ' + fmt(100 * (1 - an.hop / an.N)) + ' %', 'Fenster ' + win + ' · Auflösung ' + res, win + ' · ' + res]);
  }
  const img = spectroImage(an, dyn, opt.hi);
  const tr = opt.marks ? trackHeight(opt.marks, f) : 0, yS = y0 + tr, hS = h - tr;   /* oben: Bänder Wummern und Mithören */
  const X = t => x0 + w * t / dur, Y = fr => yS + hS * (1 - fr / top);
  g.fillStyle = '#C9CED6'; g.fillRect(x0, yS, w, hS);          /* grau: Rand ohne ganzes Fenster */
  g.save(); g.beginPath(); g.rect(x0, yS, w, hS); g.clip();
  g.imageSmoothingEnabled = true;
  try { g.imageSmoothingQuality = 'high'; } catch (e) { /* älterer Browser */ }
  const xa = X(an.t0 - an.dt / 2), xb = X(an.t0 + (an.nT - 0.5) * an.dt), ya = Y((an.nb - 0.5) * an.df), yb = Y(-an.df / 2);
  g.drawImage(img.canvas, 0, 0, an.nT, an.nb, xa, ya, xb - xa, yb - ya);
  g.restore();
  g.strokeStyle = FIG.ink; g.lineWidth = lw; g.strokeRect(x0, y0, w, h);
  g.fillStyle = FIG.text; g.font = Math.round(f * 0.92) + 'px ' + FIG.font;
  const tx = ticks(0, dur, Math.max(3, Math.floor(w / (f * 5.5)))), labels = opt.timeLabels !== false;
  g.textAlign = 'center';
  tx.v.forEach(v => { const x = X(v); g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x, y0 + h + f * 0.4); g.stroke(); if (labels) g.fillText(fmt(v, decOf(tx.step)), x, y0 + h + f * 1.45); });
  if (labels) g.fillText('Zeit (s)', x0 + w / 2, y0 + h + f * 2.75);
  const ty = ticks(0, top, Math.max(2, Math.floor(hS / (f * 2.6))));
  g.textAlign = 'right';
  ty.v.forEach(v => { const y = Y(v); g.beginPath(); g.moveTo(x0 - f * 0.4, y); g.lineTo(x0, y); g.stroke(); if (!tr || y - yS > f * 0.6) g.fillText(fmt(v, decOf(ty.step)), x0 - f * 0.6, y + f * 0.33); });
  vText(g, 'Frequenz (Hz)', x0 - f * 4.2, yS + hS / 2, hS, 'Hz');
  if (opt.label) inLabel(g, f, x0, yS, opt.label);
  if (opt.marks) drawMarks(g, L, box, dur, opt.marks, tr);
  if (opt.colorbar !== false) drawColorbar(g, L, yS, y0 + h, img.lo, img.hi, opt.cb || 'dB');
}
/* Antworten und Merker aus der Tabellenzeile lesen (ältere Aufnahmen haben keine; 1.3.0 hatte „höre es“) */
function marksOf(m) {
  m = m || {};
  const list = s => (String(s || '').trim() ? String(s).trim().split(/\s+/).map(Number).filter(isNum) : []);
  const ivs = s => (String(s || '').trim() ? String(s).trim().split(/\s+/).map(p => p.split('-').map(Number)).filter(p => p.length === 2 && p.every(isNum)) : []);
  return { ja: ivs(m.wummern_ja_s), nein: ivs(m.wummern_nein_s), hoere: list(m.hoere_es_s), ereignis: list(m.ereignis_s),
    stumm: ivs(m.stumm_s), mit: ivs(m.mithoeren_s), dev: list(m.geraetewechsel_s) };
}
/* Farben der Bänder (Okabe-Ito, auch bei Rot-Grün-Schwäche zu unterscheiden) */
const TRK = { ja: '#D55E00', nein: '#7F8A96', mit: '#0072B2', bg: '#EEF1F4', stumm: 'rgba(201,206,214,0.9)' };
function trackRows(mk) { const r = []; if (mk.ja.length || mk.nein.length) r.push('w'); if (mk.mit.length) r.push('m'); return r; }
function trackHeight(mk, f) { const n = trackRows(mk).length; return n ? Math.round(f * (0.25 + n * 0.95)) : 0; }
/* Messen ohne sichtbare Fläche (für Aufteilung und Umbruch) */
let MEAS = null;
function scratchCtx() { if (!MEAS) MEAS = document.createElement('canvas').getContext('2d'); return MEAS; }
/* Legende unter dem Spektrogramm: Farbfelder und Zeichen, links bündig, bei Bedarf in mehreren Zeilen */
function legendItems(mk) {
  const it = [];
  if (mk.ja.length || mk.nein.length) it.push({ t: 'Wummern:' }, { c: TRK.ja, t: 'ja' }, { c: TRK.nein, t: 'nein' });
  if (mk.mit.length) it.push({ c: TRK.mit, t: 'Mithören an' });
  if (mk.ereignis.length) it.push({ s: '▽', t: 'anderes Geräusch ' + mk.ereignis.length + '×' });
  if (mk.hoere.length) it.push({ s: '▼', t: 'höre es ' + mk.hoere.length + '×' });
  if (mk.stumm.length) it.push({ c: TRK.stumm, t: 'stumm' });
  if (mk.dev.length) it.push({ c: FIG.warn, t: 'Gerätewechsel' });
  return it;
}
function legendLines(g, f, maxW, items) {
  const sw = Math.round(f * 0.7), gap = f * 0.9, label = it => (it.s ? it.s + ' ' : '') + it.t;
  const wOf = it => (it.c ? sw + f * 0.35 : 0) + g.measureText(label(it)).width;
  const lines = [[]];
  let cur = 0;
  items.forEach((it, i) => {
    const w = wOf(it), line = lines[lines.length - 1], glue = i > 0 && !items[i - 1].c && !items[i - 1].s;   /* „Wummern:“ bleibt bei „ja“ */
    if (line.length && !glue && cur + gap + w > maxW) { lines.push([it]); cur = w; }
    else { cur += (line.length ? (glue ? f * 0.4 : gap) : 0) + w; line.push(it); }
  });
  return lines.filter(l => l.length);
}
function legRowsFor(meta, W, f) {
  const items = legendItems(marksOf(meta));
  if (!items.length) return 0;
  const g = scratchCtx();
  g.font = '600 ' + Math.round(f * 0.86) + 'px ' + FIG.font;
  return legendLines(g, f, figLayout(W, f, 0, false, 0).w, items).length;
}
function drawLegend(g, f, x0, yTop, maxW, items) {
  if (!items.length) return;
  g.save();
  const sw = Math.round(f * 0.7), gap = f * 0.9, lh = f * 1.3, label = it => (it.s ? it.s + ' ' : '') + it.t;
  g.font = '600 ' + Math.round(f * 0.86) + 'px ' + FIG.font; g.textBaseline = 'middle'; g.textAlign = 'left';
  legendLines(g, f, maxW, items).forEach((l, j) => {
    let x = x0;
    const y = yTop + lh * (j + 0.5);
    l.forEach((it, i) => {
      if (i) x += (!l[i - 1].c && !l[i - 1].s) ? f * 0.4 : gap;
      if (it.c) {
        g.fillStyle = it.c; g.fillRect(x, y - sw / 2, sw, sw);
        g.strokeStyle = 'rgba(20,23,27,0.45)'; g.lineWidth = Math.max(1, f / 14); g.strokeRect(x, y - sw / 2, sw, sw);
        x += sw + f * 0.35;
      }
      g.fillStyle = it.c || it.s ? FIG.ink : FIG.muted; g.fillText(label(it), x, y); x += g.measureText(label(it)).width;
    });
  });
  g.restore();
}
/* lange Kopfzeilen der Bilddatei an den Trennpunkten umbrechen statt abschneiden */
function wrapHead(head, W, f) {
  const g = scratchCtx(), maxW = W - 2 * Math.round(f * 1.1), out = [];
  head.forEach((ln, i) => {
    g.font = (i === 0 ? '700 ' + Math.round(f * 1.2) : '400 ' + f) + 'px ' + FIG.font;
    if (i === 0 || g.measureText(ln.text).width <= maxW) { out.push(ln); return; }
    let cur = '';
    ln.text.split(' · ').forEach(part => {
      const t = cur ? cur + ' · ' + part : part;
      if (cur && g.measureText(t).width > maxW) { out.push({ text: cur, warn: ln.warn }); cur = '    ' + part; }
      else cur = t;
    });
    if (cur) out.push({ text: cur, warn: ln.warn });
  });
  return out;
}
/* Oben im Feld die Bänder „Wummern“ (rot ja, grau nein, hell keine Antwort) und „Mithören“ (blau); im Spektrogramm
   ▽ anderes Geräusch (gestrichelt), ▼ „höre es“ aus 1.3.0 (volle Linie), rot: Gerätewechsel, grau: Mikrofon stumm.
   Die Legende steht unter dem Spektrogramm (drawLegend), damit sie keine Linien verdeckt. */
function drawMarks(g, L, box, dur, mk, tr) {
  const rows = trackRows(mk);
  if (!rows.length && !mk.hoere.length && !mk.ereignis.length && !mk.stumm.length && !mk.dev.length) return;
  const f = L.f, x0 = L.x0, w = L.w, y0 = box.y, h = box.h, lw = Math.max(1, f / 10), yS = y0 + (tr || 0), hS = h - (tr || 0);
  const X = t => x0 + w * Math.max(0, Math.min(dur, t)) / dur;
  g.save();
  rows.forEach((r, i) => {
    const ya = y0 + Math.round(f * (0.15 + i * 0.95)), hh = Math.round(f * 0.8);
    const seg = (iv, c, txt) => {
      const a = X(iv[0]), b = X(iv[1]);
      g.fillStyle = c; g.fillRect(a, ya, Math.max(lw, b - a), hh);
      g.font = '700 ' + Math.round(f * 0.66) + 'px ' + FIG.font;
      if (b - a > g.measureText(txt).width + f * 0.6) { g.fillStyle = '#FFFFFF'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, (a + b) / 2, ya + hh / 2 + f * 0.03); }
    };
    g.fillStyle = TRK.bg; g.fillRect(x0, ya, w, hh);
    if (r === 'w') { mk.nein.forEach(iv => seg(iv, TRK.nein, 'nein')); mk.ja.forEach(iv => seg(iv, TRK.ja, 'ja')); }
    else mk.mit.forEach(iv => seg(iv, TRK.mit, 'an'));
    g.font = '600 ' + Math.round(f * 0.78) + 'px ' + FIG.font; g.fillStyle = FIG.text; g.textAlign = 'right'; g.textBaseline = 'middle';
    g.fillText(r === 'w' ? 'Wummern' : 'Mithören', x0 - f * 0.5, ya + hh / 2);
  });
  g.textBaseline = 'alphabetic';
  if (rows.length) { g.strokeStyle = FIG.ink; g.lineWidth = lw; g.beginPath(); g.moveTo(x0, yS); g.lineTo(x0 + w, yS); g.stroke(); }
  g.beginPath(); g.rect(x0, yS, w, hS); g.clip();
  mk.stumm.forEach(iv => { const a = X(iv[0]), b = X(iv[1]); g.fillStyle = TRK.stumm; g.fillRect(a, yS, Math.max(lw * 2, b - a), hS); });
  mk.dev.forEach(t => { const x = Math.round(X(t)) + 0.5; g.setLineDash([]); g.strokeStyle = FIG.warn; g.lineWidth = lw * 1.6; g.beginPath(); g.moveTo(x, yS); g.lineTo(x, yS + hS); g.stroke(); });
  const line = (t, dash) => {
    const x = Math.round(X(t)) + 0.5;
    g.setLineDash(dash);
    g.strokeStyle = 'rgba(20,23,27,0.75)'; g.lineWidth = lw * 3; g.beginPath(); g.moveTo(x, yS + f * 0.9); g.lineTo(x, yS + hS); g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = lw * 1.4; g.beginPath(); g.moveTo(x, yS + f * 0.9); g.lineTo(x, yS + hS); g.stroke();
  };
  const tri = (t, filled) => {                    /* wie in der Legende: ▼ gefüllt (höre es), ▽ hohl (anderes Geräusch) */
    const x = X(t), s = f * 0.62;
    g.setLineDash([]);
    g.beginPath(); g.moveTo(x - s, yS + lw * 2); g.lineTo(x + s, yS + lw * 2); g.lineTo(x, yS + lw * 2 + s * 1.5); g.closePath();
    if (filled) { g.fillStyle = FIG.ink; g.fill(); }
    g.strokeStyle = 'rgba(20,23,27,0.75)'; g.lineWidth = lw * 3; g.stroke();
    g.strokeStyle = '#FFFFFF'; g.lineWidth = lw * 1.3; g.stroke();
  };
  mk.ereignis.forEach(t => line(t, [f * 0.45, f * 0.35]));
  mk.hoere.forEach(t => line(t, []));
  mk.ereignis.forEach(t => tri(t, false));
  mk.hoere.forEach(t => tri(t, true));
  g.restore();
}
/* Verlauf einer Richtung in m/s²: je Bildspalte kleinster und größter Wert, damit nichts verschluckt wird */
function drawTrace(g, L, c, box, dur, A0, fs) {
  const f = L.f, x0 = L.x0, y0 = box.y, w = L.w, h = box.h, lw = Math.max(1, f / 12);
  const step = niceStep(2 * A0, 2), A = Math.ceil(A0 / step - 1e-9) * step;
  const X = t => x0 + w * t / dur, Y = v => y0 + h * (0.5 - v / (2 * A));
  g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  g.strokeStyle = FIG.grid; g.lineWidth = lw;
  g.beginPath(); g.moveTo(x0, Y(0)); g.lineTo(x0 + w, Y(0)); g.stroke();
  g.strokeStyle = c.color; g.lineWidth = Math.max(1, f / 10); g.lineJoin = 'round';
  g.beginPath();
  const v = c.v, n = v.length;
  if (n / w > 1.5) {
    let col = null, mn = 0, mx = 0, last = null;
    const put = () => { if (col !== null) { g.moveTo(col + 0.5, Y(mx)); g.lineTo(col + 0.5, Y(mn) + 0.5); } };
    for (let i = 0; i < n; i++) {
      const cc = Math.floor(X(i / fs)), a = v[i];
      if (cc !== col) { put(); col = cc; mn = mx = last === null ? a : last; }
      if (a < mn) mn = a; if (a > mx) mx = a; last = a;
    }
    put();
  } else {
    for (let i = 0; i < n; i++) { const x = X(i / fs), y = Y(v[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  }
  g.stroke();
  g.restore();
  g.strokeStyle = FIG.ink; g.lineWidth = lw; g.strokeRect(x0, y0, w, h);
  const tx = ticks(0, dur, Math.max(3, Math.floor(w / (f * 5.5))));
  tx.v.forEach(t => { const x = X(t); g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x, y0 + h + f * 0.3); g.stroke(); });
  g.fillStyle = FIG.text; g.font = Math.round(f * 0.8) + 'px ' + FIG.font; g.textAlign = 'right';
  [[A, y0 + f * 0.7], [0, Y(0) + f * 0.3], [-A, y0 + h - f * 0.1]].forEach(p => { g.fillText(p[0] === 0 ? '0' : fmt(p[0], decOf(step)), x0 - f * 0.6, p[1]); });
  inLabel(g, f, x0, y0, c.name + ' · Mittel ' + fmtSig(c.rms, 2) + ' m/s² · Spitze ' + fmtSig(c.peak, 2) + ' m/s²', c.color);
}
/* Bodenschwingung: drei Verläufe mit gleichem Maßstab, drei Spektrogramme mit gleicher Farbskala, ein mittleres Spektrum */
function drawVib(g, L, vib, vsp, dur, dyn) {
  const f = L.f, A0 = Math.max(1e-5, Math.max.apply(null, vib.comp.map(c => c.peak))) * 1.05;
  panelTitle(g, f, L.x0, L.w, L.pt[0].y - Math.round(f * 0.6), 'Bodenschwingung: Verlauf',
    ['gleicher Maßstab für alle drei Richtungen · ' + fmt(round(vib.rate, 2)) + ' Werte je Sekunde', 'gleicher Maßstab', '']);
  vib.comp.forEach((c, i) => drawTrace(g, L, c, L.pt[i], dur, A0, vib.fs));
  g.fillStyle = FIG.text; g.font = Math.round(f * 0.92) + 'px ' + FIG.font;
  vText(g, 'm/s²', L.x0 - f * 4.2, (L.pt[0].y + L.pt[2].y + L.pt[2].h) / 2, 9999);
  const hi = Math.max.apply(null, vsp.map(spectroHi)), a0 = vsp[0];
  panelTitle(g, f, L.x0, L.w, L.pg[0].y - Math.round(f * 0.6), 'Bodenschwingung: Spektrogramme',
    ['gleiche Farbskala · Fenster ' + fmt(a0.N / a0.fs, 2) + ' s · Auflösung ' + fmt(a0.df, 2) + ' Hz', 'gleiche Farbskala', '']);
  vsp.forEach((an, i) => drawSpectro(g, L, an, dyn, L.pg[i], { dur: dur, hi: hi, label: vib.comp[i].name, timeLabels: i === 2, colorbar: false }));
  drawColorbar(g, L, L.pg[0].y, L.pg[2].y + L.pg[2].h, hi - dyn, hi, 'dB re (m/s²)²/Hz');
  drawVibSpectrum(g, L, vib, L.pf);
}
/* mittleres Spektrum der drei Richtungen, mit Markierung, wo jede am stärksten ist */
function drawVibSpectrum(g, L, vib, box) {
  const f = L.f, x0 = L.x0, y0 = box.y, w = L.w, h = box.h, lw = Math.max(1, f / 12);
  const nyq = vib.fs / 2, P = vib.comp.map(c => c.psd), df = P[0].df, k0 = Math.max(1, Math.ceil(0.5 / df));
  const X = fr => x0 + w * fr / nyq;
  let vmax = -Infinity, vmin = Infinity;
  const dbs = P.map(p => {
    const d = new Float64Array(p.p.length);
    for (let k = 0; k < d.length; k++) { d[k] = 10 * Math.log10(p.p[k] + 1e-30); if (k >= k0) { if (d[k] > vmax) vmax = d[k]; if (d[k] < vmin) vmin = d[k]; } }
    return d;
  });
  let hi = Math.ceil((vmax + 3) / 10) * 10, lo = Math.floor((vmin - 3) / 10) * 10;
  if (hi - lo > 80) lo = hi - 80;
  if (hi - lo < 30) lo = hi - 30;
  const Y = v => y0 + h * (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo);
  panelTitle(g, f, x0, w, y0 - Math.round(f * 0.6), 'Bodenschwingung: mittleres Spektrum',
    ['Mittel aus ' + fmt(P[0].nseg) + ' Fenstern zu ' + fmt(P[0].N / vib.fs, 2) + ' s · Auflösung ' + fmt(df, 2) + ' Hz', 'Auflösung ' + fmt(df, 2) + ' Hz', '']);
  const tx = ticks(0, nyq, Math.max(3, Math.floor(w / (f * 4)))), ty = ticks(lo, hi, Math.max(3, Math.floor(h / (f * 2.4))));
  g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  g.strokeStyle = FIG.grid; g.lineWidth = lw;
  tx.v.forEach(v => { const x = X(v); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + h); g.stroke(); });
  ty.v.forEach(v => { const y = Y(v); g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + w, y); g.stroke(); });
  vib.comp.forEach((c, j) => {
    g.strokeStyle = c.color; g.lineWidth = Math.max(1.2, f / 8); g.lineJoin = 'round';
    g.beginPath();
    for (let k = k0; k < dbs[j].length; k++) { const x = X(k * df), y = Y(dbs[j][k]); if (k === k0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
  });
  const marks = [];
  vib.comp.forEach((c, j) => {                       /* wo jede Richtung am stärksten ist */
    if (!isNum(c.fmax)) return;
    const k = Math.round(c.fmax / df), x = X(c.fmax), y = Y(dbs[j][k]);
    marks.push([x, y]);
    g.beginPath(); g.arc(x, y, f * 0.42, 0, 2 * Math.PI); g.fillStyle = c.color; g.fill();
    g.lineWidth = Math.max(1.5, f / 7); g.strokeStyle = '#FFFFFF'; g.stroke();
  });
  g.restore();
  g.strokeStyle = FIG.ink; g.lineWidth = lw; g.strokeRect(x0, y0, w, h);
  g.fillStyle = FIG.text; g.font = Math.round(f * 0.92) + 'px ' + FIG.font; g.textAlign = 'center';
  tx.v.forEach(v => { const x = X(v); g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x, y0 + h + f * 0.4); g.stroke(); g.fillText(fmt(v, decOf(tx.step)), x, y0 + h + f * 1.45); });
  g.fillText('Frequenz (Hz)', x0 + w / 2, y0 + h + f * 2.75);
  g.textAlign = 'right';
  ty.v.forEach(v => { const y = Y(v); g.beginPath(); g.moveTo(x0 - f * 0.4, y); g.lineTo(x0, y); g.stroke(); g.fillText(fmt(v), x0 - f * 0.6, y + f * 0.33); });
  vText(g, 'dB re (m/s²)²/Hz', x0 - f * 4.2, y0 + h / 2, h, 'dB');
  /* Legende oben rechts: Mittel und Frequenz der größten Stärke, die stärkste Richtung fett */
  g.save();
  const fq = c => (isNum(c.fmax) ? fmt(c.fmax, 1) + ' Hz' : '–'), fs1 = Math.round(f * 0.85);
  const long = vib.comp.map((c, j) => ({ c: c, text: c.name + ': Mittel ' + fmtSig(c.rms, 2) + ' m/s², am stärksten bei ' + fq(c), bold: j === vib.strongest }));
  const short = vib.comp.map((c, j) => ({ c: c, text: c.name + ' ' + fmtSig(c.rms, 2) + ' m/s² · ' + fq(c), bold: j === vib.strongest }));
  const widthOf = ls => { let m = 0; ls.forEach(l => { g.font = (l.bold ? '700 ' : '400 ') + fs1 + 'px ' + FIG.font; m = Math.max(m, g.measureText(l.text).width); }); return m; };
  let lines = long, tw = widthOf(long);
  if (tw + f * 2.6 >= w * 0.98) { lines = short; tw = widthOf(short); }   /* schmaler Bildschirm: kurze Legende */
  const bw = tw + f * 2.6, bh = lines.length * f * 1.25 + f * 0.5, m4 = f * 0.4;
  /* die erste Ecke, in der die Legende keinen Punkt verdeckt */
  const corners = [[x0 + w - bw - m4, y0 + m4], [x0 + m4, y0 + m4], [x0 + w - bw - m4, y0 + h - bh - m4], [x0 + m4, y0 + h - bh - m4]];
  const free = corners.find(cn => !marks.some(mk => mk[0] > cn[0] - f && mk[0] < cn[0] + bw + f && mk[1] > cn[1] - f && mk[1] < cn[1] + bh + f)) || corners[0];
  const bx = free[0], by = free[1];
  if (bw < w * 0.98) {
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(bx, by, bw, bh);
    g.strokeStyle = FIG.grid; g.lineWidth = lw; g.strokeRect(bx, by, bw, bh);
    lines.forEach((l, i) => {
      const yy = by + f * 0.25 + (i + 0.5) * f * 1.25;
      g.strokeStyle = l.c.color; g.lineWidth = Math.max(1.5, f / 7); g.beginPath(); g.moveTo(bx + f * 0.4, yy); g.lineTo(bx + f * 1.6, yy); g.stroke();
      g.font = (l.bold ? '700 ' : '400 ') + fs1 + 'px ' + FIG.font; g.fillStyle = FIG.ink; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(l.text, bx + f * 2.0, yy);
    });
  }
  g.restore();
}
function drawSpectrum(g, L, wl, an) {
  const f = L.f, x0 = L.x0, y0 = L.p2.y, w = L.w, h = L.p2.h, lw = Math.max(1, f / 12);
  const df = wl.df, nyq = wl.fs / 2, fLo = 1, lg0 = Math.log10(fLo), lg1 = Math.log10(nyq);
  const X = fr => x0 + w * (Math.log10(fr) - lg0) / (lg1 - lg0);
  /* je Bildspalte: Mittel (Leistung), kleinster und größter Wert */
  const cols = [];
  let cur = null;
  for (let k = 1; k < wl.db.length; k++) {
    const fr = k * df;
    if (fr < fLo) continue;
    const x = X(fr), c = Math.floor(x), v = wl.db[k];
    if (!cur || cur.c !== c) { if (cur) cols.push(cur); cur = { c: c, xs: 0, n: 0, p: 0, mn: Infinity, mx: -Infinity }; }
    cur.xs += x; cur.n++; cur.p += Math.pow(10, v / 10); if (v < cur.mn) cur.mn = v; if (v > cur.mx) cur.mx = v;
  }
  if (cur) cols.push(cur);
  cols.forEach(o => { o.x = o.xs / o.n; o.mean = 10 * Math.log10(o.p / o.n); });
  let vmax = -Infinity, vmin = Infinity;
  cols.forEach(o => { if (o.mx > vmax) vmax = o.mx; if (o.mn < vmin) vmin = o.mn; });
  let hi = Math.ceil((vmax + 3) / 10) * 10, lo = Math.floor((vmin - 3) / 10) * 10;
  if (hi - lo > 120) lo = hi - 120;
  if (hi - lo < 30) lo = hi - 30;
  const Y = v => y0 + h * (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo);
  const win = fmt(wl.N / wl.fs, 2) + ' s', res = fmt(df, 2) + ' Hz';
  panelTitle(g, f, x0, w, y0 - Math.round(f * 0.6), 'Ton: mittleres Spektrum',
    ['Mittel aus ' + fmt(wl.nseg) + ' Fenstern zu ' + win + ' · Auflösung ' + res, fmt(wl.nseg) + ' Fenster zu ' + win + ' · ' + res, win + ' · ' + res]);
  g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  if (an && an.fmax > 0 && an.top > fLo) { g.fillStyle = FIG.shade; g.fillRect(x0, y0, X(an.top) - x0, h); }
  g.strokeStyle = FIG.grid; g.lineWidth = lw;
  for (let d = 1; d <= nyq; d *= 10) for (let m = 1; m < 10; m++) { const fr = d * m; if (fr < fLo || fr > nyq) continue; const x = X(fr); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + h); g.stroke(); }
  const ty = ticks(lo, hi, Math.max(3, Math.floor(h / (f * 2.4))));
  ty.v.forEach(v => { const y = Y(v); g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + w, y); g.stroke(); });
  if (cols.length) {
    g.beginPath(); g.moveTo(cols[0].x, Y(cols[0].mx));
    cols.forEach(o => g.lineTo(o.x, Y(o.mx)));
    for (let i = cols.length - 1; i >= 0; i--) g.lineTo(cols[i].x, Y(cols[i].mn));
    g.closePath(); g.fillStyle = FIG.band; g.fill();
    g.beginPath(); g.moveTo(cols[0].x, Y(cols[0].mean));
    cols.forEach(o => g.lineTo(o.x, Y(o.mean)));
    g.strokeStyle = FIG.accent; g.lineWidth = Math.max(1.2, f / 8); g.lineJoin = 'round'; g.stroke();
  }
  g.setLineDash([f * 0.45, f * 0.35]); g.strokeStyle = FIG.muted; g.lineWidth = lw;
  g.font = Math.round(f * 0.85) + 'px ' + FIG.font; g.fillStyle = FIG.muted; g.textAlign = 'left';
  [20, 100].forEach(fr => { if (fr > nyq) return; const x = X(fr); g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + h); g.stroke(); });
  g.setLineDash([]);
  g.lineWidth = Math.max(2, f / 4); g.strokeStyle = '#FFFFFF'; g.lineJoin = 'round';
  [20, 100].forEach(fr => { if (fr > nyq) return; const x = X(fr) + f * 0.35, y = y0 + f * 1.1; g.strokeText(fr + ' Hz', x, y); g.fillText(fr + ' Hz', x, y); });
  g.restore();
  g.strokeStyle = FIG.ink; g.lineWidth = lw; g.strokeRect(x0, y0, w, h);
  g.fillStyle = FIG.text; g.font = Math.round(f * 0.92) + 'px ' + FIG.font; g.textAlign = 'center';
  for (let d = 1; d <= nyq; d *= 10) {
    const x = X(d);
    g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x, y0 + h + f * 0.45); g.stroke();
    g.fillText(fmt(d), x, y0 + h + f * 1.5);
    for (let m = 2; m < 10; m++) { const fr = d * m; if (fr > nyq) break; const xm = X(fr); g.beginPath(); g.moveTo(xm, y0 + h); g.lineTo(xm, y0 + h + f * 0.25); g.stroke(); }
  }
  g.fillText('Frequenz (Hz, logarithmisch)', x0 + w / 2, y0 + h + f * 2.8);
  g.textAlign = 'right';
  ty.v.forEach(v => { const y = Y(v); g.beginPath(); g.moveTo(x0 - f * 0.4, y); g.lineTo(x0, y); g.stroke(); g.fillText(fmt(v), x0 - f * 0.6, y + f * 0.33); });
  g.font = Math.round(f * 0.92) + 'px ' + FIG.font;
  vText(g, 'Leistungsdichte (dB, relativ)', x0 - f * 4.2, y0 + h / 2, h, 'dB (relativ)');
}

/* ------------------------------------------------------------------ Texte zu einer Aufnahme */
function posLine(m) {
  if (!isNum(m.latitude)) return 'kein Standort';
  let s = coordText(m.latitude, m.longitude) + ' · ± ' + fmt(m.gps_accuracy_m) + ' m';
  if (m.gps_fixes > 1) s += ' (' + m.gps_fixes + ' Messungen, Streuung ' + fmt(m.gps_spread_m, 1) + ' m)';
  else if (m.gps_fixes === 1) s += ' (1 Messung' + (isNum(m.gps_age_s) ? ', ' + fmt(m.gps_age_s) + ' s vor Beginn' : '') + ')';
  if (isNum(m.altitude_m)) s += ' · Höhe ' + fmt(m.altitude_m) + ' m';
  return s;
}
function oriLine(m) {
  if (!m.orientation_readings) return 'keine Werte';
  let s = poseText(m.tilt_deg, m.top_heading_deg, m.back_heading_deg);
  if (m.compass_north) s += ' (Grad ab magnetisch Nord' + (isNum(m.compass_accuracy_deg) ? ', Kompass ± ' + fmt(m.compass_accuracy_deg) + '°' : '') + ')';
  return s;
}
function inLine(m) {
  return (m.input_label || 'Mikrofon') + ' · ' + fmt(m.sample_rate_hz) + ' Hz · ' + m.channels + (m.channels === 1 ? ' Kanal' : ' Kanäle') + ' · ' +
    (m.sample_format === 'int24' ? '24 bit ganzzahlig' : '32 bit Gleitkomma');
}
function filtLine(m) { return filterText({ echoCancellation: m.echo_cancellation, noiseSuppression: m.noise_suppression, autoGainControl: m.auto_gain_control }); }
function warningsOf(m) {
  const w = [];
  if (m.interrupted) w.push('Unterbrochen: ' + m.interrupted + '. Gespeichert ist der Teil davor (' + fmt(m.duration_s, 1) + ' s).');
  const mk0 = marksOf(m), nst = mk0.stumm.length;
  if (mk0.dev.length) w.push('Während der Aufnahme haben die Audiogeräte gewechselt (bei ' + mk0.dev.map(t => fmt(t, 1)).join(' · ') + ' s); ein laufendes Mithören wurde abgeschaltet.');
  if (nst) w.push('Das System hat das Mikrofon ' + (nst === 1 ? 'einmal' : nst + '-mal') + ' kurz stumm geschaltet; dort stehen Nullen in der Datei (grau im Bild).');
  if (m.clipped_samples > 0) w.push('Übersteuert: ' + fmt(m.clipped_samples) + ' Werte am Vollausschlag.');
  if ([m.echo_cancellation, m.noise_suppression, m.auto_gain_control].some(v => v === true)) w.push('Der Browser meldet, dass nicht alle Automatiken aus waren.');
  if (!isNum(m.latitude)) w.push('Kein Standort während der Aufnahme.');
  else if (isNum(m.gps_accuracy_m) && m.gps_accuracy_m > 50) w.push('Standort ungenau (± ' + fmt(m.gps_accuracy_m) + ' m).');
  if (!m.orientation_readings) w.push('Keine Ausrichtung (kein Kompass).');
  else if (isNum(m.heading_spread_deg) && m.heading_spread_deg > 10) w.push('Das Telefon hat sich während der Aufnahme gedreht (bis ' + fmt(m.heading_spread_deg) + '°).');
  if (m.vib_note && m.vib_note !== 'abgeschaltet') w.push('Keine Bodenschwingung: ' + m.vib_note + '.');
  if (m.vib_frame_note) w.push('Richtungen der Bodenschwingung am Telefon statt Nord und Ost: ' + m.vib_frame_note + '.');
  if (m.vib_gaps > 0) w.push('Bodenschwingung mit ' + fmt(m.vib_gaps) + (m.vib_gaps === 1 ? ' Lücke' : ' Lücken') + ' (überbrückt).');
  return w;
}
function vibParts(m) {
  return [['senkrecht', m.vib_up_rms_ms2, m.vib_up_peak_ms2, m.vib_up_fmax_hz], [m.vib_h1_name, m.vib_h1_rms_ms2, m.vib_h1_peak_ms2, m.vib_h1_fmax_hz],
    [m.vib_h2_name, m.vib_h2_rms_ms2, m.vib_h2_peak_ms2, m.vib_h2_fmax_hz]];
}
function vibLine(m) {
  if (!m.vib_samples) return m.vib_note ? 'nicht aufgenommen (' + m.vib_note + ')' : 'nicht aufgenommen';
  if (!isNum(m.vib_up_rms_ms2)) return fmt(m.vib_rate_hz) + ' Werte je Sekunde';
  return 'am stärksten ' + m.vib_strongest + ' · ' + vibParts(m).map(c => c[0] + ' ' + fmtSig(c[1], 2) + ' m/s² (Spitze ' + fmtSig(c[2], 2) +
    ', am stärksten bei ' + fmt(c[3], 1) + ' Hz)').join(' · ') + ' · ' + (m.vib_frame === 'magnetic' ? 'Richtungen ab magnetisch Nord' : 'Richtungen am Telefon') +
    ' · ' + fmt(m.vib_rate_hz) + ' Werte je Sekunde';
}
function vibHead(m) {
  if (!m.vib_samples || !isNum(m.vib_up_rms_ms2)) return 'Bodenschwingung: ' + vibLine(m);
  const c = vibParts(m).find(p => p[0] === m.vib_strongest) || vibParts(m)[0];
  return 'Bodenschwingung: am stärksten ' + c[0] + ' (Mittel ' + fmtSig(c[1], 2) + ' m/s², Spitze ' + fmtSig(c[2], 2) + ' m/s², am stärksten bei ' + fmt(c[3], 1) +
    ' Hz) · ' + (m.vib_frame === 'magnetic' ? 'Richtungen ab magnetisch Nord' : 'Richtungen am Telefon (ohne Kompass)');
}
function ivList(a) { return a.map(iv => fmt(iv[0], 1) + '–' + fmt(iv[1], 1)).join(' · '); }
/* Antworten als Text: „Wummern ja 12,0–39,0 s (45 %), nein 0,0–12,0 · 39,0–60,0 s (55 %) · anderes Geräusch 1× bei 20,0 s“;
   ältere Aufnahmen (1.3.0): „höre es 3× bei …“ */
function markLine(m) {
  const mk = marksOf(m), parts = [], ts = a => a.map(t => fmt(t, 1)).join(' · '), yn = [];
  if (mk.ja.length) yn.push('ja ' + ivList(mk.ja) + ' s' + (isNum(m.wummern_ja_pct) ? ' (' + fmt(m.wummern_ja_pct, 0) + ' %)' : ''));
  if (mk.nein.length) yn.push('nein ' + ivList(mk.nein) + ' s' + (isNum(m.wummern_nein_pct) ? ' (' + fmt(m.wummern_nein_pct, 0) + ' %)' : ''));
  if (yn.length) parts.push('Wummern ' + yn.join(', '));
  if (mk.hoere.length) parts.push('höre es ' + mk.hoere.length + '× bei ' + ts(mk.hoere) + ' s');
  if (mk.ereignis.length) parts.push('anderes Geräusch ' + mk.ereignis.length + '× bei ' + ts(mk.ereignis) + ' s');
  if (mk.stumm.length) parts.push('stumm ' + ivList(mk.stumm) + ' s');
  if (parts.length && m.merker_kopfhoerer_n > 0) parts.push(m.merker_kopfhoerer_n + '× über die AirPods-Taste');
  return parts.join(' · ');
}
/* Hören: ohne Kopfhörer, oder AirPods mit Geräuschunterdrückung, Mithören (Zeiten, Verstärkung) und Prüfung */
function hearLine(m) {
  if (m.kopfhoerer === 'ohne') return 'ohne Kopfhörer';
  if (m.kopfhoerer !== 'AirPods') return '';
  const mk = marksOf(m), anc = m.geraeuschunterdrueckung && m.geraeuschunterdrueckung !== 'unbekannt' ? ' (' + m.geraeuschunterdrueckung + ')' : '';
  return 'AirPods' + anc + ' · Mithören ' + (mk.mit.length ? ivList(mk.mit) + ' s' + (isNum(m.mithoeren_db) ? ', +' + fmt(m.mithoeren_db) + ' dB' : '') : 'aus') +
    (m.airpods_pruefung ? ' · Prüfung ' + m.airpods_pruefung : '');
}
function headLines(m) {
  const d = new Date(m.start_utc);
  const lines = [
    { text: 'Tiefton-Aufnahme · ' + dateText(d) + ' (' + offText(d) + ') · ' + fmt(m.duration_s, 1) + ' s' + (m.start_mode ? ' · Start zur vollen Minute' : '') },
    { text: 'Ort: ' + posLine(m) },
    { text: 'Ausrichtung: ' + oriLine(m) },
    { text: 'Eingang: ' + inLine(m) },
    { text: 'Filter laut Browser: ' + filtLine(m) + ' · Datei: ' + m.file_wav },
    { text: vibHead(m) }
  ];
  const hl = hearLine(m);
  if (hl) lines.push({ text: 'Hören: ' + hl });
  const ml = markLine(m);
  if (ml) lines.push({ text: 'Antworten: ' + ml });
  if (m.note) lines.push({ text: 'Notiz: ' + m.note });
  warningsOf(m).forEach(t => lines.push({ text: t, warn: true }));
  return lines;
}

/* ------------------------------------------------------------------ Ergebnis zeigen */
const V = { rec: null, an: {}, wl: null, vsp: null, files: null, url: '', busy: false };
function setBusy(text) { const b = $('res-busy'); b.hidden = !text; b.textContent = text || ''; }
function pngName(m, fmax) { return m.id + '_0-' + (fmax > 0 ? fmax : Math.round(m.sample_rate_hz / 2)) + 'Hz.png'; }
async function analyse() {
  const rec = V.rec, key = String(S.range);
  if (!V.wl) { setBusy('Rechne das mittlere Spektrum …'); V.wl = await welch(rec.ch[0], rec.rate, p => setBusy('Rechne das mittlere Spektrum … ' + Math.round(p * 100) + ' %')); }
  if (V.rec !== rec) return false;
  if (!V.an[key]) { setBusy('Rechne das Spektrogramm …'); V.an[key] = await spectrogram(rec.ch[0], rec.rate, S.range, p => setBusy('Rechne das Spektrogramm … ' + Math.round(p * 100) + ' %')); }
  if (rec.vib && !V.vsp && V.rec === rec) {
    const out = [];
    for (const c of rec.vib.comp) out.push(await spectrogram(c.v, rec.vib.fs, 0, null, pow2(rec.vib.fs * 2.1)));
    if (V.rec === rec) V.vsp = out;
  }
  setBusy('');
  return V.rec === rec;
}
function drawScreen() {
  const cv = $('fig'), an = V.an[String(S.range)];
  if (!V.rec || !an || !V.wl || $('sec-res').hidden || $('view-rec').hidden) return;
  const W = Math.max(280, Math.round(cv.clientWidth || cv.parentNode.clientWidth || 360));
  V.drawnW = W;
  const dpr = Math.min(3, window.devicePixelRatio || 1), f = W < 520 ? 11 : 12;
  const vib = V.rec.vib && V.vsp ? V.rec.vib : null;
  const L = figLayout(W, f, 0, !!vib, legRowsFor(V.rec.meta, W, f));
  cv.width = Math.round(W * dpr); cv.height = Math.round(L.H * dpr); cv.style.height = L.H + 'px';
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawFigure(g, L, an, V.wl, V.rec.meta, S.dyn, null, vib, V.vsp);
}
function figurePng(rec, an, wl, dyn, vsp) {
  const vib = rec.vib && vsp ? rec.vib : null;
  const W = 1600, f = 22, head = wrapHead(headLines(rec.meta), W, f), L = figLayout(W, f, head.length, !!vib, legRowsFor(rec.meta, W, f));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = L.H;
  drawFigure(cv.getContext('2d'), L, an, wl, rec.meta, dyn, head, vib, vsp);
  return new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('Bild nicht erstellt'))), 'image/png'));
}
/* die Dateien zum Sichern: vorab bereitlegen, denn vor navigator.share darf nichts abgewartet werden */
async function prepareFiles() {
  const rec = V.rec, an = V.an[String(S.range)];
  V.files = null; updateButtons();
  const png = await figurePng(rec, an, V.wl, S.dyn, V.vsp);
  if (V.rec !== rec) return null;
  V.files = [
    new File([rec.wav], rec.meta.file_wav, { type: 'audio/wav' }),
    new File([png], pngName(rec.meta, S.range), { type: 'image/png' }),
    new File([csvTable([rec.meta])], rec.meta.id + '.csv', { type: 'text/csv' })
  ];
  if (rec.vibCsv && rec.meta.vib_file) V.files.push(new File([rec.vibCsv], rec.meta.vib_file, { type: 'text/csv' }));
  updateButtons();
  return png;
}
function fillFacts(m) {
  const ul = $('res-facts'), d = new Date(m.start_utc);
  ul.textContent = '';
  const rows = [
    ['Zeit', dateText(d) + ' (' + offText(d) + '), ' + fmt(m.duration_s, 1) + ' s'],
    ['Ort', posLine(m)],
    ['Ausrichtung', oriLine(m)],
    ['Eingang', inLine(m)],
    ['Filter laut Browser', filtLine(m)],
    ['Pegel', 'Spitze ' + fmt(m.peak_dbfs, 1) + ' dB, Mittel ' + fmt(m.rms_dbfs, 1) + ' dB (relativ zum Vollausschlag)'],
    ['Bodenschwingung', vibLine(m)],
    ['Datei', m.file_wav + (m.wav_bytes ? ' · ' + mb(m.wav_bytes) : '') + (m.vib_file ? ' · ' + m.vib_file : '')]
  ];
  const hl = hearLine(m);
  if (hl) rows.push(['Hören', hl]);
  const ml = markLine(m);
  if (ml) rows.push(['Antworten', ml]);
  else if (m.kopfhoerer === 'AirPods' || m.kopfhoerer_taste) rows.push(['Antworten', 'keine']);
  if (m.note) rows.push(['Notiz', m.note]);
  if (m.channels_note) rows.push(['Kanäle', m.channels_note]);
  rows.forEach(r => { const li = document.createElement('li'), b = document.createElement('b'); b.textContent = r[0] + ': '; li.append(b, document.createTextNode(r[1])); ul.append(li); });
  const w = warningsOf(m);
  showMsg('res-warn', w.join(' '), 'wait');
}
function markSeg(id, val) { Array.from($(id).children).forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === val))); }
async function openResult(rec, fresh) {
  V.rec = rec; V.an = {}; V.wl = null; V.vsp = null; V.files = null;
  if (V.url) { URL.revokeObjectURL(V.url); V.url = ''; }
  $('sec-res').hidden = false;
  $('res-title').textContent = (fresh ? 'Ergebnis: ' : 'Gespeichert: ') + dateText(new Date(rec.meta.start_utc));
  fillFacts(rec.meta);
  markSeg('g-range', S.range); markSeg('g-dyn', S.dyn);
  V.url = URL.createObjectURL(rec.wav); $('player').src = V.url;
  const cv = $('fig'); cv.width = 1; cv.height = 1; cv.style.height = '0px';
  updateButtons();
  if (!(await analyse())) return;
  drawScreen();
  const png = await prepareFiles();
  if (fresh && png) {
    try {
      await Store.put(rec.meta, rec.wav, png, pngName(rec.meta, S.range), rec.vibCsv || '');
      setStatus('Auf diesem Telefon gespeichert. Mit „In Dateien sichern“ in die Dateien-App legen.', 'ok');
      requestPersist();
    } catch (e) { setStatus('Nicht auf dem Telefon gespeichert (' + ((e && e.message) || e) + '). Jetzt „In Dateien sichern“!', 'bad'); }
    renderSaved();
  } else if (!fresh) setStatus('Gespeicherte Aufnahme geöffnet', 'ok');
  $('sec-res').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
async function changeView(kind, val) {
  if (!V.rec || V.busy) return;
  if (kind === 'range') { S.range = val; markSeg('g-range', val); } else { S.dyn = val; markSeg('g-dyn', val); }
  saveS();
  V.busy = true;
  try { if (await analyse()) { drawScreen(); await prepareFiles(); } } finally { V.busy = false; }
}

/* ------------------------------------------------------------------ Sichern */
function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/* Auf dem Telefon über das Teilen-Menü (In Dateien sichern, AirDrop, Mail), sonst als Download.
   Nichts abwarten vor navigator.share, sonst gilt es nicht mehr als Tippen. */
async function deliver(files, title) {
  if (navigator.share && navigator.canShare) {
    let ok = false;
    try { ok = navigator.canShare({ files: files }); } catch (e) { ok = false; }
    if (ok) {
      try { await navigator.share({ files: files, title: title }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    }
  }
  for (const f of files) { download(f, f.name); await sleep(350); }
  return 'downloaded';
}
function shareTap() {
  const files = V.files;                   /* festhalten: ein Wechsel der Ansicht baut V.files neu */
  if (!files || !V.rec) { toast('Noch nicht bereit'); return; }
  deliver(files, V.rec.meta.id).then(how => { if (how === 'downloaded') toast(files.length + ' Dateien heruntergeladen'); });
}

/* ------------------------------------------------------------------ Speicher im Browser (IndexedDB)
   „meta“ hält die Metadaten (klein, bei jedem Start gelesen), „files“ die Dateien als ArrayBuffer. */
const DBN = 'tiefton-v1';
const Store = {
  db: null, ok: false,
  open() {
    return new Promise((res, rej) => {
      let rq;
      try { rq = indexedDB.open(DBN, 1); } catch (e) { rej(e); return; }
      rq.onupgradeneeded = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
      };
      rq.onsuccess = () => { const d = rq.result; d.onversionchange = () => { try { d.close(); } catch (e) { /* zu */ } if (Store.db === d) Store.db = null; }; res(d); };
      rq.onerror = () => rej(rq.error || new Error('Speicher verweigert'));
      rq.onblocked = () => rej(new Error('Speicher durch ein anderes Fenster dieser Seite blockiert'));
    });
  },
  async run(stores, mode, fn) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (!this.db) this.db = await this.open();
        const t = this.db.transaction(stores, mode);
        const out = fn(t);
        await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error || new Error('Speicherfehler')); t.onabort = () => rej(t.error || new Error('Speicher voll oder abgebrochen')); });
        return (out && typeof IDBRequest !== 'undefined' && out instanceof IDBRequest) ? out.result : out;
      } catch (e) {
        if (attempt > 0 || !e || ['InvalidStateError', 'UnknownError', 'TransactionInactiveError'].indexOf(e.name) < 0) throw e;
        try { if (this.db) this.db.close(); } catch (e2) { /* zu */ }
        this.db = null;
      }
    }
  },
  async init() { try { if (!window.indexedDB) throw new Error('kein IndexedDB'); await this.run(['meta'], 'readonly', t => t.objectStore('meta').count()); this.ok = true; } catch (e) { this.ok = false; } },
  async has(id) { return !!(await this.run(['meta'], 'readonly', t => t.objectStore('meta').get(id))); },
  async put(meta, wav, png, pngFile, vibText) {
    const wb = await wav.arrayBuffer(), pb = await png.arrayBuffer();
    const m = Object.assign({}, meta, { png_file: pngFile, png_bytes: pb.byteLength, wav_bytes: wb.byteLength, vib_bytes: vibText ? vibText.length : 0, saved_at: new Date().toISOString() });
    await this.run(['meta', 'files'], 'readwrite', t => {
      t.objectStore('files').put(wb, meta.id + '/wav');
      t.objectStore('files').put(pb, meta.id + '/png');
      if (vibText) t.objectStore('files').put(vibText, meta.id + '/vib');
      t.objectStore('meta').put(m);
    });
  },
  async list() { const a = await this.run(['meta'], 'readonly', t => t.objectStore('meta').getAll()); return (a || []).sort((p, q) => (p.start_utc < q.start_utc ? 1 : -1)); },
  async file(id, kind) { return this.run(['files'], 'readonly', t => t.objectStore('files').get(id + '/' + kind)); },
  async del(id) { await this.run(['meta', 'files'], 'readwrite', t => { t.objectStore('meta').delete(id); t.objectStore('files').delete(id + '/wav'); t.objectStore('files').delete(id + '/png'); t.objectStore('files').delete(id + '/vib'); }); }
};
let persistAsked = false;
function requestPersist() { if (persistAsked || !navigator.storage || !navigator.storage.persist) return; persistAsked = true; navigator.storage.persist().catch(() => {}); }

/* ------------------------------------------------------------------ Liste der gespeicherten Aufnahmen */
const Loaded = new Map();                 /* id -> Dateien, bereit zum Sichern */
async function renderSaved() {
  let list = [];
  if (Store.ok) { try { list = await Store.list(); } catch (e) { list = []; } }
  $('n-saved').textContent = list.length ? String(list.length) : '';
  const ul = $('recs');
  ul.textContent = '';
  $('recs-empty').hidden = list.length > 0;
  $('recs-empty').textContent = Store.ok ? 'Noch keine Aufnahme.' : 'Dieser Browser erlaubt der Seite keinen Speicher. Aufnahmen gleich nach dem Aufnehmen sichern.';
  $('b-table').disabled = !list.length;
  list.forEach(m => {
    const li = document.createElement('li'); li.className = 'rec';
    const t = document.createElement('div'); t.className = 't'; t.textContent = dateText(new Date(m.start_utc));
    const sz = document.createElement('div'); sz.className = 'sz'; sz.textContent = fmt(m.duration_s, 0) + ' s · ' + mb((m.wav_bytes || 0) + (m.png_bytes || 0) + (m.vib_bytes || 0));
    const me = document.createElement('div'); me.className = 'meta';
    me.textContent = posLine(m) + (m.vib_samples && m.vib_strongest ? ' · Schwingung am stärksten ' + m.vib_strongest + ' (' + fmtSig(Math.max(m.vib_up_rms_ms2 || 0, m.vib_h1_rms_ms2 || 0, m.vib_h2_rms_ms2 || 0), 2) + ' m/s²)' : '') +
      (isNum(m.wummern_ja_pct) ? ' · Wummern ' + fmt(m.wummern_ja_pct, 0) + ' %' : '') + (m.hoere_es_n > 0 ? ' · höre es ' + m.hoere_es_n + '×' : '') +
      (m.ereignis_n > 0 ? ' · anderes Geräusch ' + m.ereignis_n + '×' : '') + (m.mithoeren_s ? ' · Mithören' : '') +
      (m.note ? ' · ' + m.note : '') + (m.interrupted ? ' · unterbrochen' : '');
    const acts = document.createElement('div'); acts.className = 'acts';
    const bOpen = document.createElement('button'); bOpen.type = 'button'; bOpen.className = 'btn small'; bOpen.textContent = 'Ansehen';
    const bSave = document.createElement('button'); bSave.type = 'button'; bSave.className = 'btn small primary'; bSave.textContent = Loaded.has(m.id) ? 'Jetzt sichern' : 'Sichern';
    const bDel = document.createElement('button'); bDel.type = 'button'; bDel.className = 'btn small danger'; bDel.textContent = 'Löschen';
    bOpen.addEventListener('click', () => openSaved(m, bOpen));
    bSave.addEventListener('click', () => saveSaved(m, bSave));
    bDel.addEventListener('click', () => delSaved(m));
    acts.append(bOpen, bSave, bDel);
    li.append(t, sz, me, acts);
    ul.append(li);
  });
  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then(e => {
      if (isNum(e.usage) && isNum(e.quota) && e.quota > 0) $('store-note').textContent = 'Belegt: ' + mb(e.usage) + ' von ' + mb(e.quota) + '. Jede Aufnahme bleibt hier, bis du sie löschst. Sichere sie zusätzlich in der Dateien-App: Löscht man die Website-Daten des Browsers, ist auch diese Liste weg.';
    }).catch(() => {});
  }
}
async function loadSaved(m) {
  const wb = await Store.file(m.id, 'wav'), pb = await Store.file(m.id, 'png'), vt = m.vib_file ? await Store.file(m.id, 'vib') : null;
  if (!wb) throw new Error('Datei fehlt');
  return { wav: new Blob([wb], { type: 'audio/wav' }), png: pb ? new Blob([pb], { type: 'image/png' }) : null, vib: typeof vt === 'string' ? vt : '' };
}
async function openSaved(m, btn) {
  if (R.phase !== 'idle') { toast('Erst die Aufnahme beenden'); return; }
  btn.disabled = true;
  try {
    const f = await loadSaved(m), buf = await f.wav.arrayBuffer(), d = decodeWav(buf);
    let vib = null;
    if (f.vib) {
      const r = parseVibCsv(f.vib);
      const pre = r.has3 ? { comps: [Float64Array.from(r.up), Float64Array.from(r.h1), Float64Array.from(r.h2)],
        names: ['senkrecht', m.vib_h1_name || 'waagrecht 1', m.vib_h2_name || 'waagrecht 2'], frame: m.vib_frame || 'device',
        why: m.vib_frame_note || '', scale: 1, units: m.vib_units_raw || 'm/s2', g: m.vib_gravity_ms2 } : null;
      vib = vibrationOf(r.t, r.x, r.y, r.z, d.ch[0].length / d.rate, null, pre);
    }
    showView('rec');
    await openResult({ meta: m, wav: f.wav, ch: d.ch.slice(0, 1), rate: d.rate, vib: vib, vibCsv: f.vib }, false);
  } catch (e) { toast('Konnte nicht öffnen: ' + ((e && e.message) || e)); }
  btn.disabled = false;
}
/* erstes Tippen lädt die Dateien, zweites sichert (das Teilen-Menü braucht ein frisches Tippen) */
async function saveSaved(m, btn) {
  const files = Loaded.get(m.id);
  if (files) { deliver(files, m.id).then(how => { if (how === 'downloaded') toast(files.length + ' Dateien heruntergeladen'); }); return; }
  btn.disabled = true; btn.textContent = 'Lade …';
  try {
    const f = await loadSaved(m), list = [new File([f.wav], m.file_wav, { type: 'audio/wav' })];
    if (f.png) list.push(new File([f.png], m.png_file || (m.id + '.png'), { type: 'image/png' }));
    list.push(new File([csvTable([m])], m.id + '.csv', { type: 'text/csv' }));
    if (f.vib && m.vib_file) list.push(new File([f.vib], m.vib_file, { type: 'text/csv' }));
    Loaded.set(m.id, list);
    btn.textContent = 'Jetzt sichern';
  } catch (e) { btn.textContent = 'Sichern'; toast('Konnte nicht laden: ' + ((e && e.message) || e)); }
  btn.disabled = false;
}
async function delSaved(m) {
  const yes = await ask('Aufnahme löschen?', dateText(new Date(m.start_utc)) + ': WAV-Datei und Bild werden von diesem Telefon gelöscht. Was du schon in der Dateien-App gesichert hast, bleibt.', 'Löschen');
  if (!yes) return;
  try { await Store.del(m.id); Loaded.delete(m.id); } catch (e) { toast('Nicht gelöscht: ' + ((e && e.message) || e)); return; }
  if (V.rec && V.rec.meta.id === m.id) { V.rec = null; V.files = null; $('sec-res').hidden = true; updateButtons(); }
  renderSaved();
  toast('Gelöscht');
}
let tableFile = null;
async function tableTap() {
  if (tableFile) { const f = tableFile; tableFile = null; $('b-table').textContent = 'Tabelle aller Aufnahmen sichern'; deliver([f], f.name); return; }
  const list = await Store.list();
  if (!list.length) return;
  const d = new Date();
  tableFile = new File([csvTable(list.slice().reverse())], 'Tiefton_Tabelle_' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.csv', { type: 'text/csv' });
  $('b-table').textContent = 'Jetzt sichern (' + list.length + (list.length === 1 ? ' Zeile)' : ' Zeilen)');
}

/* ------------------------------------------------------------------ Start */
function bindSelect(id, key, isNumber) {
  const el = $(id);
  el.value = String(S[key]);
  if (el.value !== String(S[key]) && el.options.length) el.selectedIndex = 0;
  el.addEventListener('change', () => { S[key] = isNumber ? parseInt(el.value, 10) : el.value; saveS(); updateButtons(); });
}
function boot() {
  const ns = $('notstarted'); if (ns) ns.remove();
  $('ver').textContent = 'Version ' + APP_VERSION;
  if ([100, 200, 500, 2000, 0].indexOf(S.range) < 0) S.range = 200;
  if ([40, 60, 80].indexOf(S.dyn) < 0) S.dyn = 60;
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
  if ([30, 60, 120, 300, 600].indexOf(S.dur) < 0) S.dur = 60;
  if ([0, 5, 10, 30, -1].indexOf(S.delay) < 0) S.delay = 5;
  bindSelect('s-dur', 'dur', true); bindSelect('s-delay', 'delay', true); bindSelect('s-fmt', 'fmt', false);
  S.dur = parseInt($('s-dur').value, 10); S.delay = parseInt($('s-delay').value, 10); S.fmt = $('s-fmt').value;
  $('s-note').value = S.note;
  $('s-note').addEventListener('change', () => { S.note = $('s-note').value.trim(); saveS(); });
  $('s-ua').checked = !!S.ua;
  $('s-ua').addEventListener('change', () => { S.ua = $('s-ua').checked; saveS(); });
  if (['ohne', 'airpods'].indexOf(S.kh) < 0) S.kh = 'ohne';
  if (!isNum(S.mitDb) || S.mitDb < 0 || S.mitDb > 80 || S.mitDb % 5) S.mitDb = 40;
  if (!(S.anc in ANC_TEXT)) S.anc = '';
  bindSelect('s-kh', 'kh', false); bindSelect('s-anc', 'anc', false);
  $('s-kh').addEventListener('change', () => {
    if (S.kh !== 'airpods') { if (KH.on) mitSet(false, 'aus'); if (R.phase === 'idle') hpStop(); showMsg('kh-msg', ''); }
    khUI();
  });
  $('s-mit').checked = !!S.mit;
  $('s-mit').addEventListener('change', () => { S.mit = $('s-mit').checked; saveS(); });
  $('s-mitdb').value = String(S.mitDb); $('r-mitdb').value = String(S.mitDb);
  $('s-mitdb').addEventListener('input', () => setMitDb($('s-mitdb').value));
  $('r-mitdb').addEventListener('input', () => setMitDb($('r-mitdb').value));
  $('b-khtest').addEventListener('click', khTestTap);
  $('b-mitprobe').addEventListener('click', mitProbeTap);
  if (!hpSupported()) $('kh-note').textContent = 'Dieser Browser nimmt keine Tasten der AirPods an: Antworten auf dem Bildschirm tippen. Mithören geht trotzdem.';
  $('b-ja').addEventListener('click', () => answer('ja', 'tippen'));
  $('b-nein').addEventListener('click', () => answer('nein', 'tippen'));
  $('b-event').addEventListener('click', () => otherNoise('tippen'));
  $('b-mit').addEventListener('click', () => { unlockAudio(); mitToggle('tippen'); });
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', onDevChange);
  $('s-vib').checked = !!S.vib;
  $('s-vib').addEventListener('change', () => {
    S.vib = $('s-vib').checked; saveS();
    if (S.vib && !Motion.on && (A.ready || Sensor.on)) { Motion.state = 'idle'; Motion.start().then(updateLive); }   /* im Tippen: iPhone fragt nur jetzt */
    updateLive();
  });
  $('s-dev').addEventListener('change', async () => {
    if (R.phase !== 'idle') return;
    S.dev = $('s-dev').value; saveS();
    A.opening = true; updateButtons();
    try { await openInput(S.dev); } catch (e) { showMsg('enable-msg', micError(e), 'bad'); }
    A.opening = false; updateLive(); updateButtons();
  });
  $('b-enable').addEventListener('click', enableTap);
  $('b-reconnect').addEventListener('click', reconnectTap);
  $('b-start').addEventListener('click', startTap);
  $('b-cancel').addEventListener('click', cancelTap);
  $('b-share').addEventListener('click', shareTap);
  $('b-table').addEventListener('click', tableTap);
  $('g-range').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) changeView('range', Number(b.dataset.v)); });
  $('g-dyn').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) changeView('dyn', Number(b.dataset.v)); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (R.phase === 'rec') interrupt('Seite verlassen oder Bildschirm gesperrt');
      else if (R.phase === 'countdown') interrupt('Seite verlassen');
    } else if (Wake.want && !Wake.lock) keepAwake(true);
  });
  let rt = null;
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (Math.round($('fig').clientWidth) !== V.drawnW) drawScreen(); }, 150); });
    ro.observe($('view-rec'));
  }
  setInterval(updateLive, 500);
  updateButtons();
  if (!SECURE) setStatus('Mikrofon, Standort und Kompass gehen nur über die https-Adresse dieser Seite.', 'bad');
  else setStatus('Tippe auf „freigeben“, um zu beginnen.', 'wait');
  $('info-tech').textContent = 'Programm Tiefton ' + APP_VERSION + '. Die Seite schickt nichts ins Netz; sie braucht die Verbindung nur beim ersten Öffnen und für neue Versionen.';
  Store.init().then(renderSaved);
  if ('serviceWorker' in navigator && SECURE && WEB) navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
}
