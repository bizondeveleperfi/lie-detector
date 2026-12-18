// Acoustic measurements taken from the microphone every 20 ms.
// Pitch: normalised autocorrelation with parabolic refinement.
// Spectrum: centroid, low/high balance (tilt) and flatness.
export class Voice {
  constructor(ac, stream){
    this.ac = ac; this.sr = ac.sampleRate;
    this.src = ac.createMediaStreamSource(stream);
    this.an = ac.createAnalyser(); this.an.fftSize = 2048; this.an.smoothingTimeConstant = 0;
    this.sink = ac.createGain(); this.sink.gain.value = 0;
    this.src.connect(this.an); this.an.connect(this.sink); this.sink.connect(ac.destination);
    this.buf = new Float32Array(2048); this.spec = new Float32Array(1024); this.n = 0;
    this.minL = Math.floor(this.sr / 450); this.maxL = Math.min(Math.floor(this.sr / 70), 1000);
    this.r = new Float32Array(this.maxL + 2);
    // the analyser holds the latest 2048 samples: their centre is about 21 ms in the past
    this.lag = 1024 / this.sr;
  }
  close(){ try{ this.src.disconnect(); this.an.disconnect(); this.sink.disconnect(); }catch(e){} }
  tick(now){
    const b = this.buf; this.an.getFloatTimeDomainData(b);
    let e = 0, clip = 0;
    for(let i = 0; i < b.length; i++){ const x = b[i]; e += x * x; if(x > .98 || x < -.98) clip++; }
    const rms = Math.sqrt(e / b.length);
    const s = {t: now - this.lag, rms, db: 20 * Math.log10(rms + 1e-7), clip: clip / b.length, f0: 0, r: 0, full: false};
    if((this.n++ & 1) === 0){
      s.full = true;
      if(rms > .002) Object.assign(s, this.pitch());
      this.an.getFloatFrequencyData(this.spec);
      Object.assign(s, spectral(this.spec, this.sr));
    }
    return s;
  }
  pitch(){
    // decimate to ~16 kHz first: same pitch range, about 9x less work on a phone
    const D = this.D || (this.D = Math.max(1, Math.round(this.sr / 16000)));
    const sr = this.sr / D, src = this.buf, n = Math.floor(src.length / D);
    const b = this.dbuf || (this.dbuf = new Float32Array(n));
    for(let i = 0; i < n; i++){ let x = 0; for(let j = 0; j < D; j++) x += src[i * D + j]; b[i] = x / D; }
    const minL = Math.floor(sr / 450), maxL = Math.min(Math.floor(sr / 70), n >> 1), N = n - maxL;
    const r = this.r;
    let e0 = 0; for(let i = 0; i < N; i++) e0 += b[i] * b[i];
    let eL = 0; for(let i = minL; i < minL + N; i++) eL += b[i] * b[i];
    let best = 0;
    r.fill(0);
    for(let l = minL; l <= maxL; l++){
      let c = 0; for(let i = 0; i < N; i++) c += b[i] * b[i + l];
      const v = c / Math.sqrt(e0 * eL + 1e-12); r[l] = v; if(v > best) best = v;
      eL += -b[l] * b[l] + (l + N < n ? b[l + N] * b[l + N] : 0);
    }
    if(best < .45) return {f0: 0, r: best};
    // the first strong peak avoids picking a multiple of the true period
    let L = 0;
    for(let l = minL + 1; l < maxL; l++) if(r[l] >= r[l - 1] && r[l] >= r[l + 1] && r[l] >= best * .86){ L = l; break; }
    if(!L) return {f0: 0, r: best};
    const a = r[L - 1], m = r[L], c = r[L + 1], den = a - 2 * m + c;
    const d = den ? .5 * (a - c) / den : 0;
    return {f0: sr / (L + Math.max(-1, Math.min(1, d))), r: m};
  }
}
function spectral(db, sr){
  const hz = sr / 2048;
  let p = 0, pf = 0, lo = 0, hi = 0, lnSum = 0, lin = 0, n = 0;
  for(let i = Math.ceil(80 / hz); i < Math.min(db.length, 5000 / hz); i++){
    const f = i * hz, w = Math.pow(10, db[i] / 10);
    p += w; pf += w * f;
    if(f < 1000) lo += w; else if(f < 4000) hi += w;
    if(f >= 300 && f < 4000){ lnSum += Math.log(w + 1e-20); lin += w; n++; }
  }
  return {
    cent: p > 0 ? pf / p : 0,
    tilt: 10 * Math.log10((lo + 1e-20) / (hi + 1e-20)),
    flat: n && lin > 0 ? Math.exp(lnSum / n) / (lin / n) : 0
  };
}
