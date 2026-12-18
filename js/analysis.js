// Baseline profile, per-answer measurements, deviation events and cross-channel matches.
import {MICRO_GROUPS} from './face.js?v=6';

export const CH = {face: 'Лицо', eyes: 'Глаза', head: 'Голова', voice: 'Голос', text: 'Речь'};
export const CH_ORDER = ['face', 'eyes', 'head', 'voice', 'text'];

export const num = v => typeof v === 'number' && isFinite(v);
export const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
export const med = a => { if(!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const pct = (a, p) => { if(!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const sd = a => { if(a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const mad = a => { const m = med(a); return med(a.map(x => Math.abs(x - m))); };
export const semi = f => 12 * Math.log2(f / 100);
export const hz = s => 100 * 2 ** (s / 12);
export const hnrOf = r => { const q = Math.min(Math.max(r, .01), .995); return 10 * Math.log10(q / (1 - q)); };
const ma = (x, w) => x.map((_, i) => { let s = 0, n = 0; for(let j = Math.max(0, i - (w >> 1)); j <= Math.min(x.length - 1, i + (w >> 1)); j++){ s += x[j]; n++; } return s / n; });

const F0 = v => v.toFixed(0), F1 = v => v.toFixed(1), PC = v => Math.round(v * 100) + '%', X = v => Math.round(v * 100) + ' из 100';
export const fmtT = t => t.toFixed(1).replace('.', ',') + ' с';

// Measurements taken over 1-second windows (hop 0.5 s)
export const WF = [
  {k: 'browUp', ch: 'face', name: 'Подъём бровей', floor: .03, fmt: X, f: F => mean(F.map(f => f.browUp))},
  {k: 'browDown', ch: 'face', name: 'Нахмуривание бровей', floor: .03, fmt: X, f: F => mean(F.map(f => f.browDown))},
  {k: 'lips', ch: 'face', name: 'Сжатие и втягивание губ', floor: .03, fmt: X, f: F => mean(F.map(f => (f.lipPress + f.lipRoll) / 2))},
  {k: 'jaw', ch: 'face', name: 'Напряжение челюсти (выдвижение, сдвиги)', floor: .02, fmt: X, f: F => mean(F.map(f => f.jawFwd + f.jawSide))},
  {k: 'smile', ch: 'face', name: 'Улыбка', floor: .04, fmt: X, f: F => mean(F.map(f => f.smile))},
  {k: 'frown', ch: 'face', name: 'Опущенные уголки рта', floor: .02, fmt: X, f: F => mean(F.map(f => f.frown))},
  {k: 'sneer', ch: 'face', name: 'Морщинки у носа', floor: .02, fmt: X, f: F => mean(F.map(f => f.sneer))},
  {k: 'squint', ch: 'face', name: 'Прищур', floor: .03, fmt: X, f: F => mean(F.map(f => f.squint))},
  {k: 'asym', ch: 'face', name: 'Асимметрия мимики', floor: .012, fmt: X, f: F => mean(F.map(f => f.asym))},
  {k: 'act', ch: 'face', name: 'Активность мимики', floor: .3, fmt: v => F1(v) + '/с', f: F => mean(F.map(f => f.act).filter(num))},
  {k: 'gazeH', ch: 'eyes', name: 'Взгляд влево-вправо', floor: .05, fmt: v => (v >= 0 ? 'вправо ' : 'влево ') + Math.round(Math.abs(v) * 100), f: F => mean(F.filter(f => f.blink < .4).map(f => f.gh))},
  {k: 'gazeV', ch: 'eyes', name: 'Взгляд вверх-вниз', floor: .05, fmt: v => (v >= 0 ? 'вверх ' : 'вниз ') + Math.round(Math.abs(v) * 100), f: F => mean(F.filter(f => f.blink < .4).map(f => f.gv))},
  {k: 'gazeSd', ch: 'eyes', name: 'Подвижность взгляда', floor: .02, fmt: X, f: F => { const o = F.filter(f => f.blink < .4); return o.length > 4 ? Math.hypot(sd(o.map(f => f.gh)), sd(o.map(f => f.gv))) : null; }},
  {k: 'eyeOpen', ch: 'eyes', name: 'Раскрытие глаз', floor: .03, fmt: X, f: F => { const o = F.filter(f => f.blink < .5); return o.length ? 1 - mean(o.map(f => f.blink)) : null; }},
  {k: 'yaw', ch: 'head', name: 'Поворот головы', floor: 2, fmt: v => F0(v) + '°', f: F => mean(F.map(f => f.yaw))},
  {k: 'pitch', ch: 'head', name: 'Наклон головы вперёд-назад', floor: 2, fmt: v => F0(v) + '°', f: F => mean(F.map(f => f.pitch))},
  {k: 'roll', ch: 'head', name: 'Наклон головы вбок', floor: 2, fmt: v => F0(v) + '°', f: F => mean(F.map(f => f.roll))},
  {k: 'hs', ch: 'head', name: 'Скорость движений головы', floor: 3, fmt: v => F0(v) + '°/с', f: F => mean(F.map(f => f.hs).filter(num))},
  {k: 'f0', ch: 'voice', name: 'Высота голоса', floor: .7, fmt: v => F0(hz(v)) + ' Гц', f: (F, A, V) => med(V.map(a => semi(a.f0)))},
  {k: 'f0sd', ch: 'voice', name: 'Разброс тона (интонация)', floor: .4, fmt: v => F1(v) + ' полутона', f: (F, A, V) => V.length >= 8 ? sd(V.map(a => semi(a.f0))) : null},
  {k: 'jit', ch: 'voice', name: 'Микроколебания тона (аналог jitter)', floor: .3, fmt: v => F1(v) + '%', f: (F, A, V) => micro(V, a => a.f0)},
  {k: 'shim', ch: 'voice', name: 'Микроколебания громкости (аналог shimmer)', floor: 1.5, fmt: v => F1(v) + '%', f: (F, A, V) => micro(V, a => a.rms)},
  {k: 'hnr', ch: 'voice', name: 'Чистота голоса (HNR)', floor: 1.5, fmt: v => F1(v) + ' дБ', f: (F, A, V) => med(V.map(a => hnrOf(a.r)))},
  {k: 'loud', ch: 'voice', name: 'Громкость', floor: 2, fmt: v => F0(v) + ' дБ', f: (F, A) => mean(A.filter(a => a.v).map(a => a.db))},
  {k: 'cent', ch: 'voice', name: 'Тембр: яркость', floor: 120, fmt: v => F0(v) + ' Гц', f: (F, A, V) => med(V.map(a => a.cent))},
  {k: 'tilt', ch: 'voice', name: 'Тембр: баланс низких и высоких', floor: 2, fmt: v => F1(v) + ' дБ', f: (F, A, V) => med(V.map(a => a.tilt))}
];
function micro(V, g){
  const d = [];
  for(let i = 1; i < V.length - 1; i++){
    if(V[i + 1].t - V[i - 1].t > .1) continue;
    const x = g(V[i]), m = (g(V[i - 1]) + g(V[i + 1])) / 2;
    if(x > 0) d.push(100 * Math.abs(x - m) / x);
  }
  return d.length >= 4 ? med(d) : null;
}

// Measurements of a whole answer
export const SF = [
  {k: 'blinkRate', ch: 'eyes', name: 'Частота моргания', floor: 4, fmt: v => F0(v) + ' в мин'},
  {k: 'blinkDur', ch: 'eyes', name: 'Длительность моргания', floor: 40, fmt: v => F0(v) + ' мс'},
  {k: 'longBlink', ch: 'eyes', name: 'Долгие моргания (дольше 0,4 с)', floor: 1.5, fmt: v => F1(v) + ' в мин'},
  {k: 'sacc', ch: 'eyes', name: 'Скачки взгляда', floor: 8, fmt: v => F0(v) + ' в мин'},
  {k: 'avert', ch: 'eyes', name: 'Взгляд в стороне от обычного', floor: .1, fmt: PC},
  {k: 'micro', ch: 'face', name: 'Микровыражения (40–500 мс)', floor: 5, fmt: v => F0(v) + ' в мин'},
  {k: 'touch', ch: 'head', name: 'Касания лица рукой', floor: .05, fmt: v => PC(v) + ' времени'},
  {k: 'latency', ch: 'voice', name: 'Пауза перед ответом', floor: .35, fmt: v => fmtT(v)},
  {k: 'pauseFrac', ch: 'voice', name: 'Доля пауз в ответе', floor: .08, fmt: PC},
  {k: 'longPause', ch: 'voice', name: 'Необычно долгие паузы', floor: 2, fmt: v => F1(v) + ' в мин'},
  {k: 'rate', ch: 'voice', name: 'Темп речи', floor: .5, fmt: v => F1(v) + ' слога/с'},
  {k: 'tremor', ch: 'voice', name: 'Дрожание голоса (4–12 Гц)', floor: .06, fmt: v => v.toFixed(2) + ' полутона'},
  {k: 'breaks', ch: 'voice', name: 'Срывы и скачки голоса', floor: 2, fmt: v => F1(v) + ' в мин'},
  {k: 'breaths', ch: 'voice', name: 'Слышимые вдохи (приблизительно)', floor: 3, fmt: v => F1(v) + ' в мин'},
  {k: 'f0range', ch: 'voice', name: 'Диапазон интонации', floor: 1, fmt: v => F1(v) + ' полутона'},
  {k: 'wpm', ch: 'text', name: 'Слов в минуту', floor: 20, fmt: F0},
  {k: 'fillers', ch: 'text', name: 'Слова-паразиты', floor: 2, fmt: v => F1(v) + ' на 100 слов'},
  {k: 'reps', ch: 'text', name: 'Повторы слов', floor: 1, fmt: F0},
  {k: 'corr', ch: 'text', name: 'Самоисправления', floor: 1, fmt: F0},
  {k: 'hedges', ch: 'text', name: 'Оговорки и уверения («честно», «вроде»)', floor: 1, fmt: F0}
];

// Lanes of the live chart and of each answer's timeline
export const LANES = [
  {name: 'Брови', floor: .03, get: f => f.face ? f.browUp - f.browDown : null},
  {name: 'Губы, челюсть', floor: .03, get: f => f.face ? (f.lipPress + f.lipRoll) / 2 + f.jawFwd + f.jawSide : null},
  {name: 'Взгляд', floor: .04, get: (f, P) => f.face && f.blink < .4 ? Math.hypot(f.gh - (P?.gazeC?.h || 0), f.gv - (P?.gazeC?.v || 0)) : null},
  {name: 'Моргание', raw: true, get: f => f.face ? f.blink : null},
  {name: 'Голова', floor: 3, get: f => f.face && num(f.hs) ? f.hs : null},
  {name: 'Тон голоса', a: true, floor: .7, get: a => a.full && a.f0 > 0 && a.v ? semi(a.f0) : null},
  {name: 'Громкость', a: true, floor: 2, get: a => a.db},
  {name: 'Чистота голоса', a: true, floor: 1.5, get: a => a.full && a.f0 > 0 && a.v ? hnrOf(a.r) : null}
];

const ALT = {
  blink: 'сухость глаз, яркий свет, усталость, линзы', eyes: 'вспоминание или обдумывание, взгляд на собеседника, а не в камеру, отвлечение',
  brow: 'смысловое ударение в речи, удивление вопросом, вспоминание', lips: 'сосредоточенность, привычка, пауза в речи',
  jaw: 'артикуляция, привычка, жевание', smile: 'вежливость, неловкость, смешной вопрос', frown: 'неприязнь к теме, яркий свет',
  head: 'жесты при речи, смена позы, телефон сдвинулся', touch: 'зуд, поправить волосы или очки, привычка',
  pitch: 'эмоциональная тема, вопросительная интонация, говорит громче', quality: 'сухость в горле, простуда, шум, сменилось расстояние до микрофона',
  loud: 'сменилось расстояние до телефона, шум вокруг', pause: 'сложный вопрос, нужно вспомнить, плохо расслышал',
  breath: 'длинная фраза, физическая нагрузка, волнение', micro: 'начало слова или моргания, сбой отслеживания при повороте головы',
  text: 'обычная манера речи, подбор слов, ошибка распознавания'
};
function altFor(k, ch){
  if(/blink/i.test(k)) return ALT.blink;
  if(ch === 'eyes') return ALT.eyes;
  if(/brow/.test(k)) return ALT.brow;
  if(k === 'lips') return ALT.lips;
  if(k === 'jaw') return ALT.jaw;
  if(k === 'smile' || k === 'asym') return ALT.smile;
  if(k === 'frown' || k === 'sneer' || k === 'squint') return ALT.frown;
  if(k === 'touch') return ALT.touch;
  if(ch === 'head') return ALT.head;
  if(k === 'f0' || k === 'f0sd' || k === 'f0range') return ALT.pitch;
  if(['jit', 'shim', 'hnr', 'tremor', 'breaks', 'cent', 'tilt'].includes(k)) return ALT.quality;
  if(k === 'loud') return ALT.loud;
  if(/pause|latency|rate/i.test(k)) return ALT.pause;
  if(k === 'breaths') return ALT.breath;
  if(k === 'micro' || k === 'act') return ALT.micro;
  if(ch === 'text') return ALT.text;
  return 'обычная изменчивость поведения';
}

export function markVoiced(A, thr){
  for(let i = 0; i < A.length; i++){
    const a = A[i], p = A[i - 1] || a, n = A[i + 1] || a;
    a.v = (p.db + a.db + n.db) / 3 > thr;
  }
}

export function windows(seg){
  const out = [], F = seg.frames.filter(f => f.face), A = seg.audio;
  for(let t = seg.t0; t + 1 <= seg.t1 + 1e-6; t += .5){
    const Fw = F.filter(f => f.t >= t && f.t < t + 1), Aw = A.filter(a => a.t >= t && a.t < t + 1);
    const Vw = Aw.filter(a => a.v && a.full && a.f0 > 0);
    const w = {t0: t, t1: t + 1, vals: {}};
    for(const d of WF){
      let v = null;
      if(d.ch === 'voice' ? Vw.length >= 4 : Fw.length >= 5) v = d.f(Fw, Aw, Vw);
      w.vals[d.k] = num(v) ? v : null;
    }
    out.push(w);
  }
  return out;
}

export function segFeatures(seg, P){
  const T0 = seg.t0, dur = Math.max(seg.t1 - seg.t0, .5), min = dur / 60;
  const F = seg.frames.filter(f => f.face), A = seg.audio;
  const det = {blinks: [], micro: [], pauses: [], longPauses: [], breaks: [], breaths: [], touches: [], onset: null};
  const vals = {};
  const enough = F.length > 10;

  let on = null;
  for(const f of F){ if(on == null && f.blink > .5) on = f.t; else if(on != null && f.blink < .35){ det.blinks.push({t: on, dur: f.t - on}); on = null; } }
  vals.blinkRate = enough ? det.blinks.length / min : null;
  vals.blinkDur = det.blinks.length ? 1000 * med(det.blinks.map(b => b.dur)) : null;
  vals.longBlink = enough ? det.blinks.filter(b => b.dur > .4).length / min : null;

  let n = 0, last = -9;
  for(let i = 1; i < F.length; i++){
    const p = F[i - 1], f = F[i], dt = f.t - p.t;
    if(dt <= 0 || dt > .2 || f.blink > .4 || p.blink > .4) continue;
    if(Math.hypot(f.gh - p.gh, f.gv - p.gv) / dt > 2.5 && f.t - last > .15){ n++; last = f.t; }
  }
  vals.sacc = enough ? n / min : null;
  const gc = P?.gazeC || {h: med(F.map(f => f.gh)) ?? 0, v: med(F.map(f => f.gv)) ?? 0};
  const open = F.filter(f => f.blink < .4);
  vals.avert = open.length > 10 ? open.filter(f => Math.hypot(f.gh - gc.h, f.gv - gc.v) > .3).length / open.length : null;

  if(P?.micro && enough){
    for(const g of Object.keys(MICRO_GROUPS)){
      const th = P.micro[g]; if(!th) continue;
      let s = -1, pk = 0;
      const close = e => {
        const d = F[e].t - F[s].t + 1 / 30;
        if(e > s && d >= .04 && d <= .5 && pk > th.thr + .03) det.micro.push({g, t: F[s].t, dur: d, peak: pk, thr: th.thr, str: (pk - th.base) / th.scale});
        s = -1;
      };
      for(let i = 0; i < F.length; i++){
        const f = F[i], v = f.au[g];
        if(s >= 0 && f.t - F[i - 1].t > .2) close(i - 1);
        if(v > th.thr){ if(s < 0){ s = i; pk = 0; } pk = Math.max(pk, v); }
        else if(s >= 0) close(i - 1);
      }
      if(s >= 0) close(F.length - 1);
    }
    vals.micro = det.micro.length / min;
  } else vals.micro = null;

  const tf = seg.frames.filter(f => f.touch != null);
  if(tf.length > 10){
    let s = null;
    for(const f of tf){ if(f.touch && s == null) s = f.t; else if(!f.touch && s != null){ if(f.t - s >= .25) det.touches.push({t: s, dur: f.t - s}); s = null; } }
    if(s != null && tf[tf.length - 1].t - s >= .25) det.touches.push({t: s, dur: tf[tf.length - 1].t - s});
    vals.touch = tf.filter(f => f.touch).length / tf.length;
  } else vals.touch = null;

  let i0 = -1;
  for(let i = 0; i + 7 < A.length; i++){ let ok = true; for(let j = 0; j < 8; j++) if(!A[i + j].v){ ok = false; break; } if(ok){ i0 = i; break; } }
  for(const k of ['latency', 'pauseFrac', 'longPause', 'rate', 'tremor', 'breaks', 'breaths', 'f0range']) vals[k] = null;
  if(i0 >= 0){
    let i1 = A.length - 1; while(i1 > i0 && !A[i1].v) i1--;
    det.onset = A[i0].t; vals.latency = A[i0].t - T0;
    let ps = -1;
    for(let i = i0; i <= i1; i++){
      if(!A[i].v){ if(ps < 0) ps = i; }
      else if(ps >= 0){ const d = A[i].t - A[ps].t; if(d >= .25) det.pauses.push({t: A[ps].t, dur: d}); ps = -1; }
    }
    const span = Math.max(A[i1].t - A[i0].t, .5);
    vals.pauseFrac = det.pauses.reduce((s, p) => s + p.dur, 0) / span;
    const lp = Math.max((P?.pauseP90 ?? .6) * 1.5, .8);
    det.longPauses = det.pauses.filter(p => p.dur >= lp);
    vals.longPause = det.longPauses.length / min;
    const sm = ma(A.map(a => a.db), 5), thr = (P?.voiceThr ?? -50) + 4;
    let peaks = 0, lastP = -9, vc = 0;
    for(let i = i0; i <= i1; i++){
      if(A[i].v) vc++;
      if(i > i0 && i < i1 && A[i].v && sm[i] > sm[i - 1] && sm[i] >= sm[i + 1] && sm[i] > thr && A[i].t - lastP > .12){ peaks++; lastP = A[i].t; }
    }
    const voicedSec = vc * (span / Math.max(i1 - i0, 1));
    vals.rate = voicedSec > 1 ? peaks / voicedSec : null;
    const V = A.slice(i0, i1 + 1).filter(a => a.v && a.full && a.f0 > 0);
    if(V.length >= 10){
      const s = V.map(a => semi(a.f0));
      vals.f0range = pct(s, .9) - pct(s, .1);
      for(let i = 1; i < V.length; i++) if(V[i].t - V[i - 1].t < .09){
        const d = Math.abs(s[i] - s[i - 1]); if(d > 4.5 && d < 10.5) det.breaks.push({t: V[i].t, d});
      }
      vals.breaks = det.breaks.length / min;
      // tremor: 4–12 Hz wobble of the pitch contour inside steady voiced runs
      let tw = 0, tn = 0, run = [s[0]];
      const flush = () => {
        if(run.length >= 20){ const res = run.map((x, i) => x - ma(run, 9)[i]); const bp = ma(res, 2); const r = Math.sqrt(mean(bp.map(x => x * x))); tw += r * run.length; tn += run.length; }
      };
      for(let i = 1; i < V.length; i++){ if(V[i].t - V[i - 1].t < .09 && Math.abs(s[i] - s[i - 1]) < 4.5) run.push(s[i]); else { flush(); run = [s[i]]; } }
      flush();
      vals.tremor = tn ? tw / tn : null;
    }
    const nf = P?.noise ?? pct(A.map(a => a.db), .1);
    let bs = null, flat = 0;
    for(let i = 0; i <= i1; i++){
      const a = A[i]; if(a.full) flat = a.flat;
      const br = !a.v && a.db > nf + 5 && flat > .3;
      if(br && bs == null) bs = a.t;
      else if(!br && bs != null){ const d = a.t - bs; if(d >= .15 && d <= 1.2) det.breaths.push({t: bs, dur: d}); bs = null; }
    }
    vals.breaths = det.breaths.length / min;
  }

  if(seg.textF?.vals) Object.assign(vals, seg.textF.vals);
  const W = windows(seg);
  for(const d of WF){ const xs = W.map(w => w.vals[d.k]).filter(num); vals['m_' + d.k] = xs.length ? mean(xs) : null; }
  return {vals, det, W, faceFrac: seg.frames.length ? F.length / seg.frames.length : 0};
}

export const PROFILE_VER = 2;
export function buildProfile(segs, meta = {}){
  const allA = segs.flatMap(s => s.audio);
  const noise = allA.length ? pct(allA.map(a => a.db), .1) : -70;
  const voiceThr = Math.max(noise + 9, -58);
  for(const s of segs) markVoiced(s.audio, voiceThr);
  const F = segs.flatMap(s => s.frames.filter(f => f.face));
  const gazeC = {h: med(F.filter(f => f.blink < .4).map(f => f.gh)) ?? 0, v: med(F.filter(f => f.blink < .4).map(f => f.gv)) ?? 0};
  const microT = {};
  for(const g of Object.keys(MICRO_GROUPS)){
    const xs = F.map(f => f.au[g]); if(xs.length < 30) continue;
    const m = med(xs), s = Math.max(1.4826 * mad(xs), .01);
    microT[g] = {base: m, scale: s, thr: pct(xs, .95) + Math.max(.05, 1.5 * s)};
  }
  const P = {noise, voiceThr, gazeC, micro: microT, pauseP90: .6};
  const first = segs.map(s => segFeatures(s, P));
  const pauses = first.flatMap(r => r.det.pauses.map(p => p.dur));
  if(pauses.length >= 3) P.pauseP90 = pct(pauses, .9);
  const res = segs.map(s => segFeatures(s, P));
  const win = {};
  const W = res.flatMap(r => r.W);
  for(const d of WF){ const xs = W.map(w => w.vals[d.k]).filter(num); if(xs.length >= 3) win[d.k] = {med: med(xs), scale: Math.max(1.4826 * mad(xs), d.floor), n: xs.length}; }
  const seg = {};
  for(const d of SF){ const xs = res.map(r => r.vals[d.k]).filter(num); if(xs.length) seg[d.k] = {mean: mean(xs), scale: Math.max(sd(xs), d.floor), n: xs.length}; }
  const lanes = LANES.map(L => {
    const xs = (L.a ? allA : F).map(x => L.get(x, P)).filter(num);
    return xs.length >= 10 ? {med: med(xs), scale: Math.max(1.4826 * mad(xs), L.floor || .01)} : null;
  });
  const dur = segs.reduce((s, x) => s + x.t1 - x.t0, 0);
  return {...P, win, seg, lanes, nSegs: segs.length, dur, created: Date.now(), ver: PROFILE_VER, ...meta,
    faceFrac: mean(res.map(r => r.faceFrac)), voiced: !!win.f0};
}

export function laneY(L, i, v, P, roll){
  if(!num(v)) return null;
  if(L.raw) return v * 2 - 1;
  const b = P?.lanes?.[i] || roll?.[i];
  if(!b) return 0;
  return Math.max(-1, Math.min(1, (v - b.med) / b.scale / 4));
}

export function analyzeAnswer(seg, P, info = {}){
  const dur = Math.max(seg.t1 - seg.t0, .5), T0 = seg.t0;
  const ansNoise = seg.audio.length ? pct(seg.audio.map(a => a.db), .1) : null;
  const noisy = num(ansNoise) && ansNoise > P.noise + 6;
  const thr = noisy ? ansNoise + 9 : P.voiceThr;
  markVoiced(seg.audio, thr);
  const R = segFeatures(seg, {...P, voiceThr: thr});
  const events = [];
  const ev = e => { e.alt = altFor(e.k, e.ch); events.push(e); };

  for(const d of WF){
    const b = P.win[d.k]; if(!b) continue;
    let run = null;
    const flush = () => {
      if(run && (run.n >= 2 || Math.abs(run.peak) >= 3.5))
        ev({ch: d.ch, k: d.k, name: d.name + (run.sign > 0 ? ': выше нормы' : ': ниже нормы'), t: run.t0 - T0, dur: run.t1 - run.t0,
          base: d.fmt(b.med), val: d.fmt(mean(run.vals)), z: run.peak});
      run = null;
    };
    for(const w of R.W){
      const v = w.vals[d.k], z = num(v) ? (v - b.med) / b.scale : 0;
      if(Math.abs(z) >= 2.5){
        const sg = Math.sign(z);
        if(run && run.sign === sg && w.t0 <= run.t1){ run.n++; run.t1 = w.t1; run.vals.push(v); if(Math.abs(z) > Math.abs(run.peak)) run.peak = z; }
        else { flush(); run = {sign: sg, n: 1, t0: w.t0, t1: w.t1, vals: [v], peak: z}; }
      } else flush();
    }
    flush();
  }
  for(const m of R.det.micro) ev({ch: 'face', k: 'micro', name: 'Микровыражение: ' + MICRO_GROUPS[m.g], t: m.t - T0, dur: m.dur,
    base: 'порог ' + Math.round(m.thr * 100), val: 'пик ' + Math.round(m.peak * 100), z: m.str});
  const bd = P.seg.blinkDur?.mean;
  for(const b of R.det.blinks) if(b.dur > .4) ev({ch: 'eyes', k: 'blinkDur', name: 'Долгое моргание', t: b.t - T0, dur: b.dur,
    base: bd ? Math.round(bd) + ' мс' : '—', val: Math.round(b.dur * 1000) + ' мс', z: bd ? (b.dur * 1000 - bd) / P.seg.blinkDur.scale : 3});
  for(const p of R.det.longPauses) ev({ch: 'voice', k: 'longPause', name: 'Необычно долгая пауза', t: p.t - T0, dur: p.dur,
    base: 'обычно до ' + fmtT(P.pauseP90), val: fmtT(p.dur), z: (p.dur - P.pauseP90) / .3});
  for(const b of R.det.breaks) ev({ch: 'voice', k: 'breaks', name: 'Срыв или скачок голоса', t: b.t - T0, dur: .1, base: 'плавный тон', val: 'скачок ' + b.d.toFixed(1) + ' полутона', z: b.d / 2});
  for(const b of R.det.breaths) ev({ch: 'voice', k: 'breaths', name: 'Слышимый вдох', t: b.t - T0, dur: b.dur, base: '—', val: fmtT(b.dur), z: 1.5});
  for(const t of R.det.touches) ev({ch: 'head', k: 'touch', name: 'Касание лица рукой', t: t.t - T0, dur: t.dur, base: '—', val: fmtT(t.dur), z: 2.5});
  for(const f of seg.textF?.found || []) ev({ch: 'text', k: 'text', name: f.kind + ': «' + f.phrase + '»', t: Math.max(0, f.t), dur: .3, base: '—', val: f.phrase, z: 1.5});
  const lat = P.seg.latency, lv = R.vals.latency;
  if(lat && num(lv) && (lv - lat.mean) / lat.scale >= 2)
    ev({ch: 'voice', k: 'latency', name: 'Долгая пауза перед ответом', t: 0, dur: lv, base: fmtT(lat.mean), val: fmtT(lv), z: (lv - lat.mean) / lat.scale});
  events.sort((a, b) => a.t - b.t);

  const devs = [];
  for(const d of SF){ const b = P.seg[d.k], v = R.vals[d.k]; if(b && num(v)) devs.push({ch: d.ch, k: d.k, name: d.name, base: d.fmt(b.mean), val: d.fmt(v), z: (v - b.mean) / b.scale}); }
  for(const d of WF){ const b = P.win[d.k], v = R.vals['m_' + d.k]; if(b && num(v)) devs.push({ch: d.ch, k: d.k, name: d.name, base: d.fmt(b.med), val: d.fmt(v), z: (v - b.med) / b.scale}); }
  devs.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));

  const iv = events.map((e, i) => ({ch: e.ch, a: e.t, b: e.t + Math.max(e.dur, .3), i}));
  const clusters = []; let cur = null;
  for(let t = 0; t <= dur; t += .25){
    const act = iv.filter(x => x.a <= t + .75 && x.b >= t - .75), chs = [...new Set(act.map(x => x.ch))];
    if(chs.length >= 2){
      if(cur && t - cur.last <= .5){ cur.last = t; act.forEach(x => cur.ev.add(x.i)); chs.forEach(c => cur.ch.add(c)); }
      else { cur = {last: t, ev: new Set(act.map(x => x.i)), ch: new Set(chs)}; clusters.push(cur); }
    }
  }
  const CL = clusters.map(c => {
    const ids = [...c.ev];
    return {t0: Math.min(...ids.map(i => iv[i].a)), t1: Math.max(...ids.map(i => iv[i].b)), ch: CH_ORDER.filter(x => c.ch.has(x)), ev: ids};
  });
  CL.forEach((c, n) => c.ev.forEach(i => { events[i].cluster = n + 1; }));
  for(const e of events){
    const o = [...new Set(events.filter(x => x !== e && x.ch !== e.ch && x.t <= e.t + Math.max(e.dur, .3) + 1 && x.t + Math.max(x.dur, .3) >= e.t - 1).map(x => x.ch))];
    e.confirm = o;
  }

  const chScore = {};
  for(const c of CH_ORDER){
    const rows = devs.filter(r => r.ch === c && num(r.z));
    if(!rows.length){ chScore[c] = null; continue; }
    const top = rows.map(r => Math.max(0, Math.min(Math.abs(r.z), 4) - 1.5)).sort((a, b) => b - a).slice(0, 2);
    const s1 = mean(top) / 2.5;
    const E = events.filter(e => e.ch === c);
    const s2 = Math.min(1, E.reduce((s, e) => s + Math.max(e.dur, .3), 0) / (dur * .5));
    chScore[c] = Math.min(1, .6 * s1 + .4 * s2);
  }
  const WT = {face: 1, eyes: 1, head: .7, voice: 1.2, text: .8};
  const avail = CH_ORDER.filter(c => chScore[c] != null);
  const base = avail.length ? avail.reduce((s, c) => s + WT[c] * chScore[c], 0) / avail.reduce((s, c) => s + WT[c], 0) : 0;
  // одно сильно отклонившееся направление не должно растворяться в среднем по каналам
  const peak = avail.length ? Math.max(...avail.map(c => chScore[c])) : 0;
  const index = Math.round(100 * Math.min(1, .75 * base + .25 * peak + Math.min(.15, .05 * CL.length)));

  const reasons = []; let conf = 1;
  if(R.faceFrac < .8){ conf *= .75; reasons.push(`лицо терялось в ${Math.round((1 - R.faceFrac) * 100)}% кадров`); }
  const qs = seg.frames.filter(f => f.q).map(f => f.q);
  const lum = mean(qs.map(q => q.lum)), con = mean(qs.map(q => q.contrast));
  if(num(lum) && (lum < 60 || lum > 210)){ conf *= .85; reasons.push(lum < 60 ? 'темно' : 'пересвет'); }
  if(num(con) && con < 18){ conf *= .9; reasons.push('низкий контраст лица'); }
  const speech = seg.audio.filter(a => a.v).map(a => a.db);
  const snr = speech.length && num(ansNoise) ? pct(speech, .5) - ansNoise : null;
  if(noisy){ conf *= .8; reasons.push('шумнее, чем при калибровке'); }
  if(num(snr) && snr < 15){ conf *= .85; reasons.push('голос плохо отделяется от шума'); }
  if(!speech.length || chScore.voice == null) reasons.push('голос не проанализирован');
  if(P.nSegs < 3){ conf *= .8; reasons.push('мало калибровочных записей'); }
  if(dur < 5){ conf *= .8; reasons.push('ответ короче 5 секунд'); }
  const yaw = mean(seg.frames.filter(f => f.face).map(f => Math.abs(f.yaw - (P.win.yaw?.med || 0))));
  if(num(yaw) && yaw > 20){ conf *= .85; reasons.push('голова сильно повёрнута относительно калибровки'); }
  if(info.otherCam){ conf *= .85; reasons.push('другая камера, чем при калибровке'); }
  conf *= .6 + .08 * avail.length;
  const confLabel = conf >= .7 ? 'высокая' : conf >= .45 ? 'средняя' : 'низкая';

  const interp = [];
  if(index < 25) interp.push('Показатели в пределах индивидуальной нормы: устойчивых отклонений нет.');
  else {
    const top = avail.filter(c => chScore[c] >= .2).sort((a, b) => chScore[b] - chScore[a]).map(c => CH[c].toLowerCase());
    interp.push(top.length ? `Сильнее всего отличаются от нормы: ${top.join(', ')}.` : 'Отклонения небольшие и разбросаны по каналам.');
  }
  if(CL.length){
    const c = CL[0];
    interp.push(`Совпадений изменений в нескольких каналах: ${CL.length}. Первое — ${fmtT(c.t0)}–${fmtT(c.t1)}: ${c.ch.map(x => CH[x].toLowerCase()).join(' + ')}. Совпадение говорит об изменении состояния (волнение, умственное усилие, эмоция), а не о лжи как таковой.`);
  } else if(events.length) interp.push('Изменения в разных каналах не совпадали по времени, поэтому их вес ниже.');
  interp.push('Ни один из этих признаков не доказывает обман: такие же изменения бывают у честных людей, которым неприятен или сложен вопрос.');

  const lanesData = LANES.map((L, i) => {
    const src = L.a ? seg.audio : seg.frames, step = Math.max(1, Math.ceil(src.length / 400));
    const pts = [];
    for(let j = 0; j < src.length; j += step){ const x = src[j]; const y = laneY(L, i, L.get(x, P), P); pts.push([+(x.t - T0).toFixed(2), y == null ? null : +y.toFixed(3)]); }
    return pts;
  });

  return {
    index, conf: {score: conf, label: confLabel, reasons}, chScore, events, clusters: CL, devs, interp, dur,
    chart: lanesData, transcript: seg.textF?.transcript || '', faceFrac: R.faceFrac, snr, noisy
  };
}
