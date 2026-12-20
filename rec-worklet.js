/* Tiefton: nimmt die Werte des Mikrofons unverändert auf.
   Läuft im Audio-Thread des Browsers. Schickt etwa zehnmal je Sekunde den Pegel und während einer Aufnahme
   die Werte selbst, in Stücken zu 8192 Werten je Kanal. Es wird nichts gefiltert, umgerechnet oder geglättet. */
'use strict';

class TieftonRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.want = 0;            /* Werte je Kanal, die noch aufzunehmen sind */
    this.nc = 0;              /* Kanäle dieser Aufnahme, beim ersten Block festgelegt */
    this.piece = null;        /* das Stück, das gerade gefüllt wird: ein Float32Array je Kanal */
    this.fill = 0;
    this.SIZE = 8192;
    this.lvEvery = Math.max(128, Math.round(sampleRate / 10));
    this.lvN = 0; this.lvSq = 0; this.lvPk = 0; this.lvClip = 0; this.lvNc = 0;
    this.port.onmessage = e => {
      const m = e.data || {};
      if (m.cmd === 'start') { this.want = Math.max(0, m.frames | 0); this.nc = 0; this.piece = null; this.fill = 0; }
      else if (m.cmd === 'stop') { this.want = 0; this.piece = null; this.fill = 0; this.nc = 0; }
    };
  }

  send(last) {
    if (this.piece && this.fill > 0) {
      const out = this.fill === this.SIZE ? this.piece : this.piece.map(a => a.slice(0, this.fill));
      this.port.postMessage({ type: 'data', ch: out, n: this.fill }, out.map(a => a.buffer));
    }
    this.piece = null; this.fill = 0;
    if (last) this.port.postMessage({ type: 'end' });
  }

  process(inputs) {
    let inp = inputs[0];
    if (!inp || !inp.length || !inp[0]) {
      /* kein Kanal: vor der Aufnahme nichts zu tun; während der Aufnahme (Mikrofon vom System stumm) Stille
         aufnehmen, damit die Zeit in der Datei weiter stimmt (1.3.0) */
      if (!(this.want > 0 && this.nc > 0)) return true;
      if (!this.silence || this.silence.length !== this.nc) { this.silence = []; for (let c = 0; c < this.nc; c++) this.silence.push(new Float32Array(128)); }
      inp = this.silence;
    }
    const n = inp[0].length, nc = inp.length;

    /* Pegel über alle Kanäle: Mittel der Quadrate, Spitze, übersteuerte Werte */
    for (let c = 0; c < nc; c++) {
      const a = inp[c];
      for (let i = 0; i < n; i++) {
        const x = a[i], ax = x < 0 ? -x : x;
        this.lvSq += x * x;
        if (ax > this.lvPk) this.lvPk = ax;
        if (ax >= 0.9999) this.lvClip++;
      }
    }
    this.lvN += n; this.lvNc = nc;
    if (this.lvN >= this.lvEvery) {
      this.port.postMessage({ type: 'lvl', rms: Math.sqrt(this.lvSq / (this.lvN * nc)), peak: this.lvPk, clip: this.lvClip, channels: nc });
      this.lvN = 0; this.lvSq = 0; this.lvPk = 0; this.lvClip = 0;
    }

    /* Aufnahme: genau want Werte je Kanal, ab dem Anfang dieses Blocks */
    if (this.want > 0) {
      if (!this.nc) {
        this.nc = nc;
        this.port.postMessage({ type: 'start', time: currentTime, frame: currentFrame, channels: nc, rate: sampleRate });
      }
      let i = 0;
      while (i < n && this.want > 0) {
        if (!this.piece) { this.piece = []; for (let c = 0; c < this.nc; c++) this.piece.push(new Float32Array(this.SIZE)); this.fill = 0; }
        const take = Math.min(n - i, this.SIZE - this.fill, this.want);
        for (let c = 0; c < this.nc; c++) {
          const src = inp[c < nc ? c : nc - 1];                 /* fällt ein Kanal weg, bleibt der letzte vorhandene */
          this.piece[c].set(src.subarray(i, i + take), this.fill);
        }
        this.fill += take; i += take; this.want -= take;
        if (this.fill === this.SIZE) this.send(false);
      }
      if (this.want === 0) { this.send(true); this.nc = 0; }
    }
    return true;
  }
}

registerProcessor('tiefton-recorder', TieftonRecorder);
