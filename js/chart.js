// Multi-lane strip chart on a canvas, drawn like pens on chart paper.
const CHROWS = ['face', 'eyes', 'head', 'voice', 'text'];
const CHNAME = {face: 'Лицо', eyes: 'Глаза', head: 'Голова', voice: 'Голос', text: 'Речь'};
let C = null;
function colors(){
  const s = getComputedStyle(document.documentElement);
  const g = n => s.getPropertyValue(n).trim();
  C = {ink: g('--ink') || '#111', mute: g('--mute') || '#666', red: g('--red') || '#c1121f', blue: g('--blue') || '#0b4f8a', grid: g('--grid') || '#ddd', bg: g('--paper') || '#fff'};
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { C = null; });

// lanes: [{name, value, pts: [[t, y|null], ...]}] with y in -1..1
// regions: [{t0, t1, kind: 'cal'|'ans'}]; events: [{ch, t, dur, cluster}]
export function drawChart(cv, {lanes, t0, t1, regions = [], events = null, axis = 'rel'}){
  if(!C) colors();
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if(!W || !H) return;
  if(cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)){ cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const gx = Math.min(118, W * .3), axisH = 18, evH = events ? CHROWS.length * 13 + 8 : 0;
  const lh = (H - axisH - evH) / lanes.length, span = Math.max(t1 - t0, .1);
  const X = t => gx + (W - gx - 6) * (t - t0) / span;

  for(const r of regions){
    const a = Math.max(gx, X(r.t0)), b = Math.min(W - 6, X(r.t1 ?? t1)); if(b <= a) continue;
    g.fillStyle = r.kind === 'cal' ? 'rgba(11,79,138,.10)' : 'rgba(193,18,31,.10)'; g.fillRect(a, 0, b - a, H - axisH);
  }
  g.font = '600 12px "Golos Text", system-ui, sans-serif'; g.textBaseline = 'middle';
  lanes.forEach((L, i) => {
    const y0 = i * lh, mid = y0 + lh / 2;
    g.strokeStyle = C.grid; g.lineWidth = 1; g.setLineDash([3, 4]);
    g.beginPath(); g.moveTo(gx, mid); g.lineTo(W - 6, mid); g.stroke(); g.setLineDash([]);
    g.fillStyle = C.ink; g.fillText(L.name, 6, mid - (L.value ? 7 : 0));
    if(L.value){ g.fillStyle = C.mute; g.font = '12px "Golos Text", system-ui, sans-serif'; g.fillText(L.value, 6, mid + 8); g.font = '600 12px "Golos Text", system-ui, sans-serif'; }
    g.strokeStyle = i % 2 ? C.blue : C.red; g.lineWidth = 1.6; g.lineJoin = 'round';
    g.beginPath(); let pen = false;
    for(const [t, y] of L.pts){
      if(t < t0 || t > t1 || y == null){ pen = false; continue; }
      const px = X(t), py = mid - y * lh * .44;
      if(pen) g.lineTo(px, py); else { g.moveTo(px, py); pen = true; }
    }
    g.stroke();
  });
  if(events){
    const top = H - axisH - evH + 4;
    CHROWS.forEach((c, r) => {
      const y = top + r * 13;
      g.fillStyle = C.mute; g.font = '11px "Golos Text", system-ui, sans-serif'; g.fillText(CHNAME[c], 6, y + 5);
      for(const e of events.filter(e => e.ch === c)){
        const a = X(t0 + e.t), b = Math.max(a + 3, X(t0 + e.t + e.dur));
        g.fillStyle = e.cluster ? C.red : C.blue; g.fillRect(a, y, b - a, 9);
      }
    });
  }
  g.fillStyle = C.mute; g.font = '11px "Golos Text", system-ui, sans-serif'; g.textBaseline = 'alphabetic';
  const step = span > 40 ? 10 : span > 12 ? 5 : span > 5 ? 2 : 1;
  for(let t = Math.ceil(t0 / step) * step; t <= t1; t += step){
    const px = X(t); g.fillRect(px, H - axisH, 1, 4);
    const lab = axis === 'rel' ? (t - t1 === 0 ? 'сейчас' : (t - t1).toFixed(0) + ' с') : t.toFixed(0) + ' с';
    g.fillText(lab, Math.min(W - 40, px + 2), H - 4);
  }
}
