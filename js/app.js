import {FaceLandmarker, HandLandmarker, FilesetResolver} from '../vision_bundle.mjs';
import {Voice} from './voice.js?v=6';
import {faceFrame, linkFrames, quality} from './face.js?v=6';
import * as AN from './analysis.js?v=6';
import {Speech, speechSupported, textFeatures} from './speech.js?v=6';
import {drawChart} from './chart.js?v=6';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const {CH, CH_ORDER, LANES, num, fmtT} = AN;
const KEEP = 180; // seconds of signal kept in memory
const NEUTRAL = ['Как тебя зовут?', 'Где ты сейчас находишься?', 'Какой сегодня день недели?', 'Что ты ел на завтрак?', 'Какого цвета твой телефон?', 'Как зовут твоего лучшего друга?'];
const QTYPE = {neutral: 'Нейтральный', control: 'Контрольный', relevant: 'Значимый'};

/* ---------- saved state ---------- */
const DEF = {profile: null, history: [], settings: {mic: true, hands: true, stt: false, tts: false, auto: true, res: '640', camId: '', micId: ''}};
let S;
try{ S = JSON.parse(localStorage.getItem('poly2') || 'null') || structuredClone(DEF); }catch(e){ S = structuredClone(DEF); }
S.settings = {...DEF.settings, ...S.settings};
const save = () => { try{ localStorage.setItem('poly2', JSON.stringify(S)); }catch(e){} };

/* ---------- runtime ---------- */
const cap = {stream: null, voice: null, ac: null, timer: 0, frames: [], audio: [], text: [], rec: null, prev: null,
  cams: [], mics: [], camLabel: '', mirror: false, q: null, n: 0, fps: 0, fpsT: 0, fpsN: 0, touch: null, roll: null, rollT: 0,
  starting: false, err: '', note: ''};
let fsr = null, face = null, hands = null, calib = [], speech = null, lastReport = null, busy = false;
const vid = $('vid'), ov = $('ov'), oc = ov.getContext('2d');

/* ---------- models ---------- */
async function loadModels(){
  try{
    const res = await fetch('./face_landmarker.b64.txt');
    if(!res.ok) throw new Error('модель лица не найдена');
    const total = 5011464, reader = res.body.getReader(), chunks = []; let got = 0;
    for(;;){ const {done, value} = await reader.read(); if(done) break; chunks.push(value); got += value.length; setStatus(`Загружаю модель лица: ${Math.min(100, Math.round(100 * got / total))}%`); }
    const raw = new Uint8Array(got); let o = 0; for(const c of chunks){ raw.set(c, o); o += c.length; }
    const bin = atob(new TextDecoder().decode(raw).trim()), buf = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    setStatus('Загружаю движок распознавания…');
    const fs = fsr = await FilesetResolver.forVisionTasks(new URL('./wasm', location.href).href);
    const fo = d => ({baseOptions: {modelAssetBuffer: buf, delegate: d}, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true});
    try{ face = await FaceLandmarker.createFromOptions(fs, fo('GPU')); }catch(e){ face = await FaceLandmarker.createFromOptions(fs, fo('CPU')); }
    setStatus('');
    render();
    if(S.settings.hands) loadHands();
  }catch(e){ setStatus('Не удалось загрузить модели: ' + (e.message || e), true); }
}
async function loadHands(){
  if(hands || !fsr) return;
  const ho = d => ({baseOptions: {modelAssetPath: './pismo/hand_landmarker.task', delegate: d}, runningMode: 'VIDEO', numHands: 2});
  try{ hands = await HandLandmarker.createFromOptions(fsr, ho('GPU')); }catch(e){ try{ hands = await HandLandmarker.createFromOptions(fsr, ho('CPU')); }catch(e2){ hands = null; } }
}
function setStatus(t, bad){ const m = $('status'); m.textContent = t; m.className = bad ? 'warn' : 'note'; m.hidden = !t; }

/* ---------- devices ---------- */
async function listDevices(){
  try{
    const ds = await navigator.mediaDevices.enumerateDevices();
    cap.cams = ds.filter(d => d.kind === 'videoinput'); cap.mics = ds.filter(d => d.kind === 'audioinput');
  }catch(e){}
  const cur = cap.stream?.getVideoTracks()[0]?.getSettings().deviceId, curM = cap.stream?.getAudioTracks()[0]?.getSettings().deviceId;
  $('camsel').innerHTML = cap.cams.map((c, i) => `<option value="${esc(c.deviceId)}"${c.deviceId === cur ? ' selected' : ''}>${esc(c.label || 'Камера ' + (i + 1))}</option>`).join('') || '<option value="">Камера по умолчанию</option>';
  $('micsel').innerHTML = cap.mics.map((c, i) => `<option value="${esc(c.deviceId)}"${c.deviceId === curM ? ' selected' : ''}>${esc(c.label || 'Микрофон ' + (i + 1))}</option>`).join('') || '<option value="">Микрофон по умолчанию</option>';
  $('nextcam').disabled = cap.cams.length < 2;
}
async function startCam(){
  if(cap.starting) return;
  if(!navigator.mediaDevices?.getUserMedia){ cap.err = 'Этот браузер не даёт доступ к камере. Откройте страницу в Safari или Chrome.'; render(); return; }
  cap.starting = true; cap.err = ''; cap.note = ''; render();
  const st = S.settings;
  if(st.mic){ try{ if(!cap.ac){ const AC = window.AudioContext || window.webkitAudioContext; if(AC) cap.ac = new AC(); } cap.ac?.resume(); }catch(e){} }
  const [w, h] = st.res === '1280' ? [1280, 720] : [640, 480];
  const video = st.camId ? {deviceId: {exact: st.camId}, width: {ideal: w}, height: {ideal: h}} : {facingMode: 'user', width: {ideal: w}, height: {ideal: h}};
  const audio = st.mic ? {deviceId: st.micId ? {exact: st.micId} : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false} : false;
  let stream = null;
  try{
    try{ stream = await navigator.mediaDevices.getUserMedia({video, audio}); }
    catch(e){
      if(e.name === 'OverconstrainedError' || e.name === 'NotFoundError'){ st.camId = ''; st.micId = ''; stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user', width: {ideal: w}, height: {ideal: h}}, audio: st.mic ? {echoCancellation: false, noiseSuppression: false, autoGainControl: false} : false}); }
      else if(audio){ stream = await navigator.mediaDevices.getUserMedia({video, audio: false}); cap.note = 'Микрофон недоступен или запрещён: голос не анализируется.'; }
      else throw e;
    }
    cap.stream = stream;
    vid.srcObject = stream; vid.muted = true; vid.playsInline = true; await vid.play();
    const tr = stream.getVideoTracks()[0], ss = tr.getSettings();
    cap.camLabel = tr.label || '';
    cap.mirror = ss.facingMode === 'user' || (!ss.facingMode && /front|передн|facetime|user|integrated|webcam/i.test(cap.camLabel) && !/back|задн|rear/i.test(cap.camLabel));
    $('vbox').classList.toggle('mirror', cap.mirror);
    ov.width = vid.videoWidth; ov.height = vid.videoHeight;
    if(stream.getAudioTracks().length && cap.ac){
      try{ cap.voice = new Voice(cap.ac, stream); cap.timer = setInterval(audioTick, 20); }catch(e){ cap.note = 'Не удалось подключить микрофон: голос не анализируется.'; }
    }
    cap.prev = null; cap.n = 0;
    videoLoop(stream);
    await listDevices();
  }catch(e){
    stopCam(true);
    cap.err = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      ? 'Доступ к камере запрещён. Разрешите камеру и микрофон для этого сайта в настройках браузера и обновите страницу.'
      : 'Не удалось включить камеру: ' + (e?.message || e);
  }
  cap.starting = false; render();
}
function stopCam(quiet){
  if(cap.rec) stopRec(true);
  cap.stream?.getTracks().forEach(t => t.stop()); cap.stream = null; vid.srcObject = null;
  clearInterval(cap.timer); cap.voice?.close(); cap.voice = null;
  oc.clearRect(0, 0, ov.width, ov.height);
  if(!quiet) render();
}
async function switchCam(id){ S.settings.camId = id; save(); stopCam(true); await startCam(); }

/* ---------- signal capture ---------- */
let lastTs = 0, lastHandTs = 0;
function videoLoop(stream){
  const step = (now, meta) => {
    if(cap.stream !== stream) return;
    if(vid.readyState >= 2 && face) onFrame(now, meta);
    sched();
  };
  const sched = () => vid.requestVideoFrameCallback ? vid.requestVideoFrameCallback(step) : requestAnimationFrame(t => step(t));
  sched();
}
function onFrame(now, meta){
  const pn = performance.now();
  const ct = meta?.captureTime;
  const t = (num(ct) && Math.abs(ct - pn) < 1000 ? ct : pn) / 1000;
  const ts = lastTs = Math.max(lastTs + 1, pn);
  // if the phone cannot keep up, analyse every 2nd or 3rd frame so the microphone is not starved
  cap.skipN = (cap.skipN || 0) + 1;
  if(cap.skipN < (cap.skip || 1)) return;
  cap.skipN = 0;
  const td = performance.now();
  let r = null; try{ r = face.detectForVideo(vid, ts); }catch(e){}
  const dt = performance.now() - td;
  cap.detMs = cap.detMs == null ? dt : cap.detMs * .9 + dt * .1;
  cap.skip = cap.detMs > 45 ? 3 : cap.detMs > 25 ? 2 : 1;
  const f = faceFrame(r, t);
  linkFrames(f, cap.prev);
  cap.n++;
  if(hands && S.settings.hands && f.face && cap.n % 4 === 0){
    let hr = null; try{ hr = hands.detectForVideo(vid, lastHandTs = Math.max(lastHandTs + 1, pn)); }catch(e){}
    const [x0, y0, x1, y1] = f.box, mx = (x1 - x0) * .15, my = (y1 - y0) * .15;
    cap.touch = !!hr?.landmarks?.some(h => h.some(p => p.x > x0 - mx && p.x < x1 + mx && p.y > y0 - my && p.y < y1 + my));
    cap.hand = hr?.landmarks || null;
  }
  if(f.face && hands && S.settings.hands) f.touch = cap.touch;
  if(cap.n % 15 === 0){ const q = quality(vid, f.face ? f.box : null); if(q){ f.q = q; cap.q = q; } }
  const pts = f.pts; delete f.pts;
  cap.frames.push(f); cap.prev = f;
  while(cap.frames.length && t - cap.frames[0].t > KEEP) cap.frames.shift();
  cap.fpsN++; if(pn - cap.fpsT > 1000){ cap.fps = cap.fpsN * 1000 / (pn - cap.fpsT); cap.fpsN = 0; cap.fpsT = pn; }
  drawOverlay(f, pts);
}
// stop the answer by itself: voice was heard, then 2.5 s of silence; or 45 s in total
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// microphone health: iOS can suspend audio (calls, Siri, speech recognition); try to resume and report it
function micState(now){
  if(!cap.voice) return 'off';
  if(cap.ac && cap.ac.state !== 'running' && now - (cap.resumeT || 0) > 1){ cap.resumeT = now; cap.ac.resume().catch(() => {}); }
  const tr = cap.stream?.getAudioTracks?.()[0];
  if(tr && (tr.readyState === 'ended' || tr.muted)) return 'dead';
  const A = cap.audio.filter(a => now - a.t < 3);
  if(A.length < 5 || A.every(a => a.db < -100)) return 'dead';
  return 'ok';
}
// stop the answer by itself: speech (by sound or by recognised words) was heard, then 2.5 s of quiet
function autoStop(now){
  const R = cap.rec, el = $('autonote'), el2 = $('micwarn');
  const tRec = now - R.t0;
  const say = m => { if(el) el.textContent = m; };
  if(tRec > 30){ stopRec(false, now); return; }
  const mic = micState(now);
  if(el2){
    el2.hidden = mic !== 'dead';
    el2.textContent = S.settings.stt && IOS ? 'Микрофон молчит: на iPhone распознавание слов забирает микрофон. Выключите «Распознавать слова» в настройках внизу.' : 'Микрофон не даёт звук. Проверьте разрешение на микрофон или выберите другой в списке.';
  }
  let lastAct = null, voicedS = 0;
  if(mic === 'ok'){
    const A = cap.audio.filter(a => a.t >= R.t0);
    let run = 0;
    for(let i = 0; i < A.length; i++){
      const a = A[i];
      if(a.v){ run++; if(i) voicedS += Math.min(.1, a.t - A[i - 1].t); if(run >= 3) lastAct = a.t; } else run = 0;
    }
  }
  // recognised words also count as speech (helps when the microphone level is unreliable)
  const tt = cap.text.filter(x => x.t >= R.t0).map(x => x.t);
  if(speech?.interim && speech.interimT >= R.t0) tt.push(speech.interimT);
  const audioHeard = mic === 'ok' && voicedS >= .35;
  const heard = audioHeard || tt.length > 0;
  // words count only when the sound level cannot be trusted: the recogniser may resend old results
  if(!audioHeard && tt.length) lastAct = Math.max(...tt);
  if(!heard || lastAct == null){
    if(tRec > 12){ cap.note = 'Голос не был слышен 12 секунд, запись остановлена. Проверьте микрофон: в полосе «Громкость» на графике должны быть скачки, когда человек говорит.'; stopRec(false, now); return; }
    say(`Жду ответа… ${mic === 'dead' ? 'голос не слышен' : 'остановлю сам, когда человек договорит'}`); return;
  }
  const quiet = now - lastAct;
  say(quiet > .8 ? `Тишина — закончу через ${Math.max(0, 2.5 - quiet).toFixed(1).replace('.', ',')} с` : 'Говорит…');
  if(quiet >= 2.5 && tRec > 3) stopRec(false, Math.min(now, lastAct + .6));
}
function audioTick(){
  if(!cap.voice) return;
  const a = cap.voice.tick(performance.now() / 1000);
  const thr = S.profile ? S.profile.voiceThr : (cap.noise ?? -60) + 9;
  a.v = a.db > thr;
  cap.audio.push(a);
  while(cap.audio.length && a.t - cap.audio[0].t > KEEP) cap.audio.shift();
}

/* ---------- overlay ---------- */
function drawOverlay(f, pts){
  const W = ov.width, H = ov.height;
  oc.clearRect(0, 0, W, H);
  if(!f.face || !pts) return;
  oc.fillStyle = 'rgba(255,255,255,.55)';
  const r = Math.max(1, W / 420);
  for(let i = 0; i < 468; i += 3){ const p = pts[i]; oc.fillRect(p.x * W - r / 2, p.y * H - r / 2, r, r); }
  if(f.iris){
    oc.strokeStyle = '#ff5a5f'; oc.lineWidth = Math.max(2, W / 320);
    const [a, b] = f.iris, cx = (a.x + b.x) / 2 * W, cy = (a.y + b.y) / 2 * H, k = (f.box[2] - f.box[0]) * W * .6;
    for(const p of f.iris){ oc.beginPath(); oc.arc(p.x * W, p.y * H, Math.max(3, W / 160), 0, 7); oc.stroke(); }
    const dx = (cap.mirror ? -1 : 1) * -f.gh * k, dy = -f.gv * k;
    oc.beginPath(); oc.moveTo(cx, cy); oc.lineTo(cx + dx, cy + dy); oc.stroke();
  }
  if(cap.hand && f.touch){ oc.fillStyle = '#ffd166'; for(const h of cap.hand) for(const p of h) oc.fillRect(p.x * W - 3, p.y * H - 3, 6, 6); }
}

/* ---------- live chart + readouts ---------- */
function liveLoop(){
  const now = performance.now() / 1000;
  if(cap.stream){
    if(now - cap.rollT > 1){
      cap.rollT = now;
      const A = cap.audio.filter(a => now - a.t < 15).map(a => a.db);
      if(A.length > 50){ cap.noise = AN.pct(A, .1); cap.loud = AN.pct(A, .95); }
      if(!S.profile){
        const F = cap.frames.filter(f => now - f.t < 20), Au = cap.audio.filter(a => now - a.t < 20);
        cap.roll = LANES.map(L => { const xs = (L.a ? Au : F).map(x => L.get(x, null)).filter(num); return xs.length > 10 ? {med: AN.med(xs), scale: Math.max(1.4826 * AN.med(xs.map(x => Math.abs(x - AN.med(xs)))), L.floor || .01)} : null; });
      }
    }
    const span = 20, t0 = now - span, P = S.profile;
    const F = cap.frames.filter(f => f.t > t0), A = cap.audio.filter(a => a.t > t0);
    const lanes = LANES.map((L, i) => {
      const src = L.a ? A : F, step = Math.max(1, Math.floor(src.length / 500));
      const pts = []; for(let j = 0; j < src.length; j += step){ const x = src[j]; pts.push([x.t, AN.laneY(L, i, L.get(x, P), P, cap.roll)]); }
      return {name: L.name, pts, value: liveValue(i, F, A)};
    });
    const regions = [];
    if(cap.rec) regions.push({t0: cap.rec.t0, t1: now, kind: cap.rec.kind === 'cal' ? 'cal' : 'ans'});
    drawChart($('live'), {lanes, t0, t1: now, regions});
    if(cap.rec && S.settings.auto) autoStop(now);
    if(cap.rec){ const el = $('recbadge'); el.hidden = false; el.textContent = `● ${cap.rec.kind === 'cal' ? 'Калибровка' : 'Ответ'} ${fmtT(now - cap.rec.t0)}`; const rb = $('rectime'); if(rb) rb.textContent = fmtT(now - cap.rec.t0); }
    else $('recbadge').hidden = true;
    renderChips(F, A, now);
  }
  setTimeout(() => requestAnimationFrame(liveLoop), 80);
}
function liveValue(i, F, A){
  const last = F.slice(-8).filter(f => f.face), la = A.slice(-25);
  switch(i){
    case 3: { const t = F.length ? F[F.length - 1].t : 0; const b = cap.frames.filter(f => f.face && t - f.t < 60); let n = 0, c = false; for(const f of b){ if(!c && f.blink > .5){ n++; c = true; } else if(c && f.blink < .35) c = false; } return b.length > 30 ? `${Math.round(n * 60 / Math.max(1, Math.min(60, t - b[0].t)))} в мин` : ''; }
    case 4: return last.length ? `${Math.round(AN.mean(last.map(f => f.yaw)))}° / ${Math.round(AN.mean(last.map(f => f.pitch)))}°` : '';
    case 5: { const v = la.filter(a => a.full && a.f0 > 0 && a.v); return v.length ? Math.round(AN.med(v.map(a => a.f0))) + ' Гц' : 'тишина'; }
    case 6: return la.length ? Math.round(AN.mean(la.map(a => a.db))) + ' дБ' : '';
    case 7: { const v = la.filter(a => a.full && a.f0 > 0 && a.v); return v.length ? AN.med(v.map(a => AN.hnrOf(a.r))).toFixed(0) + ' дБ' : ''; }
    default: return '';
  }
}
function chip(label, val, lvl){ return `<span class="chip ${lvl}"><b>${label}</b> ${esc(val)}</span>`; }
function renderChips(F, A, now){
  const recent = F.filter(f => now - f.t < 2), ff = recent.length ? recent.filter(f => f.face).length / recent.length : 0;
  const fw = AN.mean(recent.filter(f => f.face).map(f => f.faceW));
  const q = cap.q, out = [];
  out.push(chip('Камера', cap.stream ? `${vid.videoWidth}×${vid.videoHeight}, ${Math.round(cap.fps)} к/с` : 'выкл', cap.stream ? (cap.fps < 12 ? 'mid' : 'ok') : 'bad'));
  out.push(chip('Лицо', ff > .9 ? (fw < .2 ? 'далеко' : 'найдено') : ff > .3 ? 'теряется' : 'не найдено', ff > .9 && fw >= .2 ? 'ok' : ff > .3 ? 'mid' : 'bad'));
  if(q) out.push(chip('Свет', q.lum < 60 ? 'темно' : q.lum > 210 ? 'пересвет' : q.contrast < 18 ? 'плоский' : 'норма', q.lum < 45 || q.lum > 225 ? 'bad' : q.lum < 60 || q.lum > 210 || q.contrast < 18 ? 'mid' : 'ok'));
  if(cap.voice){
    const clip = A.slice(-50).some(a => a.clip > .001);
    const ms = micState(now);
    out.push(ms === 'dead' ? chip('Микрофон', 'нет звука', 'bad') : chip('Микрофон', clip ? 'перегруз' : 'работает', clip ? 'mid' : 'ok'));
    if(num(cap.noise)) out.push(chip('Шум', Math.round(cap.noise) + ' дБ', cap.noise > -38 ? 'bad' : cap.noise > -48 ? 'mid' : 'ok'));
  } else out.push(chip('Микрофон', 'выкл', 'bad'));
  if(hands && S.settings.hands) out.push(chip('Руки', cap.touch ? 'у лица' : 'следим', cap.touch ? 'mid' : 'ok'));
  $('chips').innerHTML = out.join('');
}

/* ---------- recording ---------- */
function startRec(kind){
  if(!cap.stream || cap.rec) return;
  const go = () => {
    cap.rec = {kind, t0: performance.now() / 1000, q: kind === 'cal' ? ($('calq')?.value || '') : ($('qtext')?.value || '').trim(), qtype: $('qtype')?.value || 'relevant'};
    cap.text = [];
    if(S.settings.stt && speechSupported()){
      speech = new Speech((text, t) => { cap.text.push({text, t}); showLiveText(); }, m => { cap.note = m; showLiveText(); }, () => showLiveText());
      speech.start('ru-RU');
    }
    render();
  };
  if(S.settings.tts && 'speechSynthesis' in window){
    const q = kind === 'cal' ? ($('calq')?.value || '') : ($('qtext')?.value || '');
    if(q){
      const u = new SpeechSynthesisUtterance(q); u.lang = 'ru-RU'; u.rate = 1;
      let fired = false; const once = () => { if(!fired){ fired = true; go(); } };
      u.onend = once; u.onerror = once; setTimeout(once, 8000);
      speechSynthesis.cancel(); speechSynthesis.speak(u);
      $('panel').querySelector('.recbtn')?.setAttribute('disabled', '');
      return;
    }
  }
  go();
}
function showLiveText(){
  const el = $('livetext'); if(!el) return;
  const fin = cap.text.map(x => x.text).join(' '), tmp = speech?.interim || '';
  el.innerHTML = fin || tmp ? `${esc(fin)} <i>${esc(tmp)}</i>` : (cap.note && /речи|Распознавание/.test(cap.note) ? esc(cap.note) : 'Слушаю… слова появятся здесь, пока человек говорит.');
}
function stopRec(cancel, tEnd){
  const R = cap.rec; if(!R) return;
  cap.rec = null; speech?.stop();
  if(cancel){ render(); return; }
  const t1 = tEnd || performance.now() / 1000;
  if(t1 - R.t0 < 3){ cap.note = 'Запись слишком короткая: нужно хотя бы 3 секунды, лучше 8–15.'; render(); return; }
  busy = true; render();
  const job = () => { if(done) return; done = true; try{ analyse(); }catch(e){ busy = false; cap.note = 'Ошибка анализа: ' + (e.message || e); console.error(e); render(); } };
  let done = false;
  requestAnimationFrame(() => setTimeout(job, 30));
  setTimeout(job, 400); // in case the page was hidden and animation frames stopped
  function analyse(){
    const seg = {t0: R.t0, t1, frames: cap.frames.filter(f => f.t >= R.t0 && f.t <= t1).map(f => ({...f})), audio: cap.audio.filter(a => a.t >= R.t0 && a.t <= t1).map(a => ({...a})), text: cap.text.slice()};
    busy = false;
    try{
      // a failure in word analysis must never block the report
      try{ seg.textF = seg.text.length ? textFeatures(seg.text, R.t0, t1 - R.t0) : null; }catch(e){ seg.textF = null; console.error(e); }
      if(R.kind === 'cal'){
        const ff = seg.frames.length ? seg.frames.filter(f => f.face).length / seg.frames.length : 0;
        if(ff < .5){ cap.note = 'Лицо было видно меньше чем в половине кадров. Повторите эту калибровочную запись.'; render(); return; }
        calib.push(seg); cap.note = '';
        if(calib.length >= 3 && !$('calmore')?.checked) finishCalibration();
        else render();
      } else {
        const rep = AN.analyzeAnswer(seg, S.profile, {otherCam: S.profile.cam && cap.camLabel && S.profile.cam !== cap.camLabel});
        rep.id = Date.now(); rep.q = R.q || 'Без текста вопроса'; rep.qtype = R.qtype;
        rep.at = new Date().toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
        S.history.unshift(rep); if(S.history.length > 60) S.history.length = 60; save();
        lastReport = rep; render(); showReport(rep);
      }
    }catch(e){ cap.note = 'Ошибка анализа: ' + (e.message || e); console.error(e); render(); }
  }
}
function finishCalibration(){
  S.profile = AN.buildProfile(calib, {cam: cap.camLabel});
  calib = []; save(); render();
}

/* ---------- panel ---------- */
function render(){
  const p = $('panel');
  $('camon').hidden = !!cap.stream; $('camoff').hidden = !cap.stream;
  $('camon').disabled = cap.starting || !face; $('camon').textContent = cap.starting ? 'Включаю…' : face ? 'Включить камеру и микрофон' : 'Загрузка моделей…';
  $('nextcam').hidden = $('camsel').hidden = $('micsel').hidden = !cap.stream;
  const msgs = (cap.err ? `<p class="warn">${esc(cap.err)}</p>` : '') + (cap.note ? `<p class="warn">${esc(cap.note)}</p>` : '');
  if(busy){ p.innerHTML = '<h2>Анализирую запись…</h2><p class="note">Считаю признаки и сравниваю с профилем.</p>'; return; }
  if(!cap.stream){
    p.innerHTML = `${msgs}<h2>Подготовка</h2><p>Включите камеру и микрофон. Лицо человека должно быть целиком в кадре, свет спереди, телефон неподвижен.</p>
      ${S.profile ? `<p class="note">Сохранён профиль: ${S.profile.nSegs} записи, ${new Date(S.profile.created).toLocaleDateString('ru-RU')}.</p>` : ''}`;
    renderProfile(); return;
  }
  const recBtn = (label, kind) => cap.rec
    ? `<button class="red recbtn" id="stop">■ Ответ закончен · <span id="rectime">0,0 с</span></button>
       <p class="warn" id="micwarn" hidden></p>
       ${S.settings.auto ? '<p class="note" id="autonote">Запись остановится сама, когда человек замолчит на 2,5 с.</p>' : ''}
       ${S.settings.stt && speechSupported() ? '<p class="livetext" id="livetext"></p>' : ''}`
    : `<button class="red recbtn" id="rec" data-k="${kind}">${label}</button>`;
  if(!S.profile){
    const n = calib.length;
    p.innerHTML = `${msgs}<h2>Калибровка: личная норма</h2>
      <div class="dots">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}${n > 3 ? `<span>+${n - 3}</span>` : ''}</div>
      <p>Задайте <b>простой нейтральный</b> вопрос, сразу нажмите запись, и пусть человек честно и спокойно ответит 8–15 секунд. Нужно минимум 3 таких ответа: так система узнает его обычную мимику, голос, темп и моргание.</p>
      <label class="f" for="calq">Нейтральный вопрос</label>
      <select id="calq">${NEUTRAL.map(q => `<option>${esc(q)}</option>`).join('')}</select>
      <div class="row">${recBtn('● Вопрос задан — записываю ответ', 'cal')}</div>
      <label class="tog"><input type="checkbox" id="calmore"> Записать больше трёх калибровок (точнее)</label>
      ${n >= 3 ? '<div class="row"><button id="calfin">Готово: построить профиль</button></div>' : ''}
      ${n ? '<div class="row"><button class="alt" id="caldel">Удалить последнюю калибровку</button></div>' : ''}`;
  } else {
    p.innerHTML = `${msgs}<h2>Вопросы</h2>
      <label class="f" for="qtext">Вопрос</label>
      <input type="text" id="qtext" placeholder="Например: ты брал мою зарядку?" value="${esc(cap.lastQ || '')}">
      <label class="f" for="qtype" style="margin-top:8px">Тип вопроса</label>
      <select id="qtype">${Object.entries(QTYPE).map(([k, v]) => `<option value="${k}"${(cap.lastT || 'relevant') === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <p class="note">Нейтральный — ответ точно известен («Ты сидишь?»). Контрольный — неприятный, но не главный. Значимый — тот, что проверяете. Сравнение значимых с нейтральными надёжнее одного ответа.</p>
      <div class="row">${recBtn('● Вопрос задан — записываю ответ', 'ans')}</div>
      <p class="note">${S.settings.tts ? 'Вопрос прочитает телефон, запись начнётся сама после него.' : 'Нажимайте запись сразу после вопроса: так измеряется пауза перед ответом. Пока человек отвечает, молчите.'}</p>`;
    const qt = $('qtext'); qt.oninput = () => cap.lastQ = qt.value; $('qtype').onchange = e => cap.lastT = e.target.value;
  }
  const rb = $('rec'); if(rb) rb.onclick = () => startRec(rb.dataset.k);
  const sb = $('stop'); if(sb) sb.onclick = () => stopRec();
  showLiveText();
  const cf = $('calfin'); if(cf) cf.onclick = finishCalibration;
  const cd = $('caldel'); if(cd) cd.onclick = () => { calib.pop(); render(); };
  renderProfile();
}
function renderProfile(){
  const P = S.profile, el = $('profile');
  if(!P){ el.innerHTML = ''; return; }
  const s = (k, d) => { const b = P.seg[k]; return b ? d.fmt(b.mean) : '—'; };
  const w = k => { const b = P.win[k], d = AN.WF.find(x => x.k === k); return b ? d.fmt(b.med) : '—'; };
  const SFk = k => AN.SF.find(x => x.k === k);
  const items = [
    ['Моргание', s('blinkRate', SFk('blinkRate'))], ['Длительность моргания', s('blinkDur', SFk('blinkDur'))],
    ['Высота голоса', w('f0')], ['Чистота голоса', w('hnr')], ['Темп речи', s('rate', SFk('rate'))],
    ['Пауза перед ответом', s('latency', SFk('latency'))], ['Скачки взгляда', s('sacc', SFk('sacc'))], ['Микровыражения', s('micro', SFk('micro'))]
  ];
  el.innerHTML = `<div class="card"><div class="rowh"><h3>Личная норма</h3><span class="note">${P.nSegs} записи · ${Math.round(P.dur)} с${P.voiced ? '' : ' · без голоса'}</span></div>
    ${P.ver !== AN.PROFILE_VER ? '<p class="warn">Голос в этой версии измеряется точнее, чем когда делалась норма. Нажмите «Перекалибровать», иначе голосовые отклонения будут неточными.</p>' : ''}
    <div class="kv">${items.map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('')}</div>
    <div class="row"><button class="alt" id="recal">Перекалибровать</button><button class="alt" id="reset">${cap.confirmReset ? 'Точно стереть всё?' : 'Новый человек: стереть профиль и историю'}</button></div></div>`;
  $('recal').onclick = () => { S.profile = null; calib = []; save(); render(); };
  $('reset').onclick = () => {
    if(!cap.confirmReset){ cap.confirmReset = true; renderProfile(); setTimeout(() => { cap.confirmReset = false; renderProfile(); }, 4000); return; }
    cap.confirmReset = false; S.profile = null; S.history = []; calib = []; lastReport = null; save(); $('report').innerHTML = ''; render(); renderHistory();
  };
}

/* ---------- report ---------- */
function zbar(z){ const v = Math.min(Math.abs(z), 5) / 5 * 50; return `<span class="zb"><i style="${z >= 0 ? 'left:50%' : 'right:50%'};width:${v}%"></i></span>`; }
function showReport(r, quiet){
  const el = $('report');
  const lv = r.index < 25 ? 'В пределах нормы' : r.index < 45 ? 'Небольшие отклонения' : r.index < 65 ? 'Заметные отклонения' : 'Сильные отклонения';
  const ch = CH_ORDER.map(c => `<div class="chs"><span>${CH[c]}</span>${r.chScore[c] == null ? '<em>нет данных</em>' : `<span class="bar"><i style="width:${Math.round(r.chScore[c] * 100)}%"></i></span><b>${Math.round(r.chScore[c] * 100)}</b>`}</div>`).join('');
  const evs = r.events.length ? r.events.map(e => `<tr${e.cluster ? ' class="cl"' : ''}><td>${fmtT(e.t)}</td><td>${esc(e.name)}${e.cluster ? ` <span class="tag">совпадение ${e.cluster}</span>` : ''}<small>${CH[e.ch]} · длит. ${fmtT(e.dur)}${e.confirm?.length ? ' · рядом: ' + e.confirm.map(c => CH[c].toLowerCase()).join(', ') : ''}</small><small class="alt">Другие объяснения: ${esc(e.alt)}</small></td><td>${esc(e.base)}</td><td>${esc(e.val)}</td><td>${num(e.z) ? (e.z > 0 ? '+' : '') + e.z.toFixed(1) : '—'}</td></tr>`).join('')
    : '<tr><td colspan="5">Отдельных событий не обнаружено.</td></tr>';
  const devs = r.devs.slice(0, 30).map(d => `<tr><td>${esc(d.name)}<small>${CH[d.ch]}</small></td><td>${esc(d.base)}</td><td>${esc(d.val)}</td><td>${zbar(d.z)} ${(d.z > 0 ? '+' : '') + d.z.toFixed(1)}</td></tr>`).join('');
  el.innerHTML = `<div class="card report">
    <p class="note">${QTYPE[r.qtype] || ''} вопрос · ${esc(r.at)} · ответ ${fmtT(r.dur)}</p>
    <h2>«${esc(r.q)}»</h2>
    <div class="gauge"><b>${r.index}</b><div><span>${lv}</span><small>индекс отклонения от личной нормы, 0–100</small></div></div>
    <div class="meter"><i style="left:${r.index}%"></i></div>
    <p class="conf ${r.conf.label === 'высокая' ? 'ok' : r.conf.label === 'средняя' ? 'mid' : 'bad'}">Надёжность измерения: <b>${r.conf.label}</b>${r.conf.reasons.length ? ' — ' + esc(r.conf.reasons.join('; ')) : ''}</p>
    <h3>Каналы</h3><div class="chgrid">${ch}</div>
    <h3>Синхронная шкала ответа</h3><canvas id="anschart" class="chart small"></canvas>
    <p class="note">Линии — отклонение от личной нормы (середина полосы = норма). Внизу — события по каналам; красные — совпали с другими каналами.</p>
    <h3>Возможные интерпретации</h3><ul>${r.interp.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
    <h3>Наблюдаемые события</h3>
    <div class="scroll"><table class="ev"><thead><tr><th>Время</th><th>Что изменилось</th><th>Норма</th><th>Сейчас</th><th>Сила, σ</th></tr></thead><tbody>${evs}</tbody></table></div>
    <details><summary>Статистические отклонения по всем признакам (${r.devs.length})</summary>
    <div class="scroll"><table class="dv"><thead><tr><th>Признак</th><th>Норма</th><th>Ответ</th><th>Отклонение, σ</th></tr></thead><tbody>${devs}</tbody></table></div>
    <p class="note">σ — во сколько раз отличие больше обычного разброса этого человека при калибровке.</p></details>
    ${r.transcript ? `<details><summary>Распознанный текст ответа</summary><p>${esc(r.transcript)}</p></details>` : ''}
    <h3>Неопределённость</h3>
    <p class="note">Индекс показывает, насколько поведение отличается от спокойной нормы этого человека. Он не измеряет правдивость: волнение, усталость, неприятная тема или сложный вопрос дают такие же изменения. Пороги признаков подобраны вручную и не проверялись на исследовательских данных.</p>
  </div>`;
  const c = $('anschart');
  const draw = () => drawChart(c, {lanes: LANES.map((L, i) => ({name: L.name, pts: r.chart[i] || []})), t0: 0, t1: r.dur, events: r.events, axis: 'abs'});
  draw(); new ResizeObserver(draw).observe(c);
  renderHistory();
  if(!quiet) el.scrollIntoView({behavior: 'smooth', block: 'start'});
}
function renderHistory(){
  const el = $('history'), H = S.history;
  if(!H.length){ el.innerHTML = ''; return; }
  const by = t => H.filter(h => h.qtype === t).map(h => h.index);
  const cmp = Object.keys(QTYPE).map(t => { const a = by(t); return a.length ? `<div><span>${QTYPE[t]}</span><span class="bar"><i style="width:${Math.round(AN.mean(a))}%"></i></span><b>${Math.round(AN.mean(a))}</b><small>${a.length} отв.</small></div>` : ''; }).join('');
  const rel = by('relevant'), neu = by('neutral').concat(by('control'));
  const diff = rel.length && neu.length ? `<p class="note">Значимые вопросы в среднем на ${Math.round(AN.mean(rel) - AN.mean(neu))} пунктов ${AN.mean(rel) >= AN.mean(neu) ? 'выше' : 'ниже'}, чем нейтральные и контрольные. Разница меньше 10–15 пунктов обычно в пределах случайности.</p>` : '';
  el.innerHTML = `<div class="card"><h3>История вопросов</h3><div class="cmp">${cmp}</div>${diff}
    <div class="hist">${H.map(h => `<button data-id="${h.id}"><span>${esc(h.q)}<small>${QTYPE[h.qtype] || ''} · ${esc(h.at)} · надёжность ${h.conf.label}</small></span><b>${h.index}</b></button>`).join('')}</div>
    <div class="row"><button class="alt" id="export">Скопировать отчёты (JSON)</button></div></div>`;
  el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { const r = H.find(x => x.id === +b.dataset.id); if(r) showReport(r); });
  $('export').onclick = async () => {
    const data = JSON.stringify({profile: S.profile, history: H.map(({chart, ...x}) => x)}, null, 1);
    try{ await navigator.clipboard.writeText(data); $('export').textContent = 'Скопировано'; }catch(e){ $('export').textContent = 'Не удалось скопировать'; }
    setTimeout(() => $('export').textContent = 'Скопировать отчёты (JSON)', 1800);
  };
}

/* ---------- settings ---------- */
function bindSettings(){
  const st = S.settings;
  for(const k of ['mic', 'hands', 'stt', 'tts', 'auto']){ const el = $('set-' + k); el.checked = !!st[k]; el.onchange = () => { st[k] = el.checked; save(); if(k === 'hands' && el.checked) loadHands(); render(); }; }
  if(!speechSupported()){ $('set-stt').disabled = true; $('stt-note').textContent = 'Этот браузер не умеет распознавать речь.'; }
  if(!('speechSynthesis' in window)) $('set-tts').disabled = true;
  $('set-res').value = st.res; $('set-res').onchange = e => { st.res = e.target.value; save(); if(cap.stream){ stopCam(true); startCam(); } };
  $('camsel').onchange = e => switchCam(e.target.value);
  $('micsel').onchange = e => { st.micId = e.target.value; save(); stopCam(true); startCam(); };
  $('nextcam').onclick = () => {
    if(cap.cams.length < 2) return;
    const cur = cap.stream?.getVideoTracks()[0]?.getSettings().deviceId;
    const i = cap.cams.findIndex(c => c.deviceId === cur);
    switchCam(cap.cams[(i + 1) % cap.cams.length].deviceId);
  };
  $('camon').onclick = startCam; $('camoff').onclick = () => stopCam();
}

bindSettings(); render(); renderHistory(); liveLoop(); loadModels();
if(S.history[0]) showReport(S.history[0], true);
window.__poly = {S, cap, calib: () => calib};
