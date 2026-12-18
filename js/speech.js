// Optional speech-to-text through the browser (Web Speech API) and simple text measures.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const speechSupported = () => !!SR;

export class Speech {
  constructor(onText, onError, onInterim){ this.onText = onText; this.onError = onError; this.onInterim = onInterim; this.on = false; this.interim = ''; }
  start(lang = 'ru-RU'){
    if(!SR) return false;
    this.on = true; this.lang = lang; this.go(); return true;
  }
  go(){
    const r = this.r = new SR();
    r.lang = this.lang; r.continuous = true; r.interimResults = true;
    r.onresult = e => {
      if(!this.on) return;
      let tmp = '';
      for(let i = e.resultIndex; i < e.results.length; i++){
        const txt = e.results[i][0].transcript;
        if(e.results[i].isFinal) this.onText(txt, performance.now() / 1000); else tmp += txt;
      }
      // text appears while the person is still talking, not only after a pause
      const it = tmp.trim(); if(it !== this.interim){ this.interim = it; this.interimT = performance.now() / 1000; this.onInterim?.(it); }
    };
    r.onerror = e => {
      if(e.error === 'not-allowed' || e.error === 'service-not-allowed'){ this.on = false; this.onError?.('Распознавание речи запрещено в этом браузере.'); }
      else if(e.error === 'network'){ this.onError?.('Распознавание речи требует интернета.'); }
    };
    r.onend = () => { if(this.on) setTimeout(() => { if(this.on) try{ this.go(); }catch(e){} }, 120); };
    try{ r.start(); }catch(e){}
  }
  // keep words that were heard but not yet confirmed, then stop at once without waiting for the server
  stop(){
    if(this.on && this.interim) this.onText(this.interim, this.interimT || performance.now() / 1000);
    this.on = false; this.interim = '';
    try{ this.r?.abort(); }catch(e){ try{ this.r?.stop(); }catch(e2){} }
  }
}

const FILLERS = ['э', 'ээ', 'эээ', 'эм', 'эмм', 'мм', 'ммм', 'ну', 'типа', 'короче', 'значит', 'вот', 'как бы', 'это самое', 'так сказать', 'в общем', 'um', 'uh', 'like'];
const HEDGES = ['честно', 'если честно', 'честно говоря', 'клянусь', 'поверь', 'поверьте', 'на самом деле', 'вроде', 'наверное', 'может быть', 'насколько я помню', 'не помню', 'не знаю', 'по-моему', 'как будто', 'honestly', 'to be honest', 'i swear', 'i think', 'maybe'];
const CORR = ['то есть', 'вернее', 'точнее', 'в смысле', 'я имею в виду', 'ой', 'нет подожди', 'стоп', 'i mean', 'sorry'];

function count(text, list){
  const found = [];
  for(const p of list){
    const re = new RegExp('(^|[^а-яёa-z])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^а-яёa-z])', 'giu');
    let m; while((m = re.exec(text))) found.push(p);
  }
  return found;
}

// items: [{t, text}] for one answer; t0 is the answer start in seconds
export function textFeatures(items, t0, dur){
  const transcript = items.map(i => i.text).join(' ').trim();
  const words = transcript.toLowerCase().split(/[^а-яёa-z0-9-]+/iu).filter(Boolean);
  const found = [];
  for(const it of items){
    const low = ' ' + it.text.toLowerCase() + ' ';
    for(const p of count(low, FILLERS)) found.push({t: it.t - t0, kind: 'Слово-паразит', phrase: p});
    for(const p of count(low, HEDGES)) found.push({t: it.t - t0, kind: 'Оговорка или уверение', phrase: p});
    for(const p of count(low, CORR)) found.push({t: it.t - t0, kind: 'Самоисправление', phrase: p});
    const w = low.split(/[^а-яёa-z0-9-]+/iu).filter(Boolean);
    for(let i = 1; i < w.length; i++) if(w[i] === w[i - 1]) found.push({t: it.t - t0, kind: 'Повтор слова', phrase: w[i] + ' ' + w[i]});
  }
  if(words.length < 3) return {vals: null, found, transcript};
  const n = k => found.filter(f => f.kind === k).length;
  return {
    transcript, found,
    vals: {wpm: words.length / Math.max(dur, 1) * 60, fillers: 100 * n('Слово-паразит') / words.length,
      reps: n('Повтор слова'), corr: n('Самоисправление'), hedges: n('Оговорка или уверение')}
  };
}
