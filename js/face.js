// Turns one MediaPipe Face Landmarker result into named measurements.
export const MICRO_GROUPS = {
  browRaise: 'подъём бровей', browLower: 'нахмуривание', lipPress: 'сжатие губ', cornerUp: 'улыбка уголками',
  cornerDown: 'опускание уголков рта', noseWrinkle: 'морщит нос', eyeTight: 'прищур', asymSmile: 'односторонняя улыбка'
};
const PAIRS = [['browDownLeft','browDownRight'],['browOuterUpLeft','browOuterUpRight'],['mouthSmileLeft','mouthSmileRight'],
  ['mouthFrownLeft','mouthFrownRight'],['mouthPressLeft','mouthPressRight'],['eyeSquintLeft','eyeSquintRight'],
  ['cheekSquintLeft','cheekSquintRight'],['mouthDimpleLeft','mouthDimpleRight'],['mouthStretchLeft','mouthStretchRight'],['noseSneerLeft','noseSneerRight']];
const ACT = ['browDownLeft','browDownRight','browInnerUp','browOuterUpLeft','browOuterUpRight','cheekSquintLeft','cheekSquintRight',
  'eyeSquintLeft','eyeSquintRight','eyeWideLeft','eyeWideRight','mouthFrownLeft','mouthFrownRight','mouthSmileLeft','mouthSmileRight',
  'mouthPressLeft','mouthPressRight','mouthRollLower','mouthRollUpper','noseSneerLeft','noseSneerRight','mouthDimpleLeft','mouthDimpleRight',
  'mouthStretchLeft','mouthStretchRight','jawForward','jawLeft','jawRight','mouthPucker'];

export function faceFrame(r, t){
  const cats = r?.faceBlendshapes?.[0]?.categories, L = r?.faceLandmarks?.[0];
  if(!cats || !L) return {t, face: false};
  const b = {}; for(const c of cats) b[c.categoryName] = c.score;
  const av = (x, y) => (b[x] + b[y]) / 2;
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for(const p of L){ if(p.x < x0) x0 = p.x; if(p.x > x1) x1 = p.x; if(p.y < y0) y0 = p.y; if(p.y > y1) y1 = p.y; }
  const f = {
    t, face: true, box: [x0, y0, x1, y1], faceW: x1 - x0,
    blink: av('eyeBlinkLeft', 'eyeBlinkRight'),
    gh: ((b.eyeLookOutLeft - b.eyeLookInLeft) + (b.eyeLookInRight - b.eyeLookOutRight)) / 2,
    gv: ((b.eyeLookUpLeft + b.eyeLookUpRight) - (b.eyeLookDownLeft + b.eyeLookDownRight)) / 2,
    browUp: (b.browInnerUp + av('browOuterUpLeft', 'browOuterUpRight')) / 2,
    browDown: av('browDownLeft', 'browDownRight'),
    lipPress: av('mouthPressLeft', 'mouthPressRight'), lipRoll: (b.mouthRollLower + b.mouthRollUpper) / 2,
    jawOpen: b.jawOpen, jawFwd: b.jawForward, jawSide: Math.abs(b.jawLeft - b.jawRight),
    smile: av('mouthSmileLeft', 'mouthSmileRight'), frown: av('mouthFrownLeft', 'mouthFrownRight'),
    sneer: av('noseSneerLeft', 'noseSneerRight'), squint: av('eyeSquintLeft', 'eyeSquintRight'),
    asym: PAIRS.reduce((s, [l, q]) => s + Math.abs(b[l] - b[q]), 0) / PAIRS.length,
    vec: ACT.map(k => b[k] || 0),
    iris: L.length > 473 ? [L[468], L[473]] : null,
    pts: L
  };
  f.au = {
    browRaise: f.browUp, browLower: f.browDown, lipPress: (f.lipPress + f.lipRoll) / 2, cornerUp: f.smile,
    cornerDown: f.frown, noseWrinkle: f.sneer, eyeTight: f.squint, asymSmile: Math.abs(b.mouthSmileLeft - b.mouthSmileRight)
  };
  const m = r.facialTransformationMatrixes?.[0]?.data;
  if(m){
    f.pitch = Math.atan2(m[6], m[10]) * 180 / Math.PI;
    f.yaw = Math.asin(Math.max(-1, Math.min(1, -m[2]))) * 180 / Math.PI;
    f.roll = Math.atan2(m[1], m[0]) * 180 / Math.PI;
  } else { f.pitch = f.yaw = f.roll = 0; }
  return f;
}

// Fills in the measurements that need the previous frame.
export function linkFrames(f, p){
  f.act = f.hs = null;
  if(!f.face || !p || !p.face) return;
  const dt = f.t - p.t; if(dt <= 0 || dt > .25) return;
  let e = 0; for(let i = 0; i < f.vec.length; i++) e += Math.abs(f.vec[i] - p.vec[i]);
  f.act = e / dt;
  f.hs = (Math.abs(f.yaw - p.yaw) + Math.abs(f.pitch - p.pitch) + Math.abs(f.roll - p.roll)) / dt;
}

// Brightness, contrast and sharpness of the face area.
const qc = document.createElement('canvas'), qx = qc.getContext('2d', {willReadFrequently: true});
export function quality(video, box){
  const W = 160, H = Math.round(160 * video.videoHeight / video.videoWidth);
  qc.width = W; qc.height = H; qx.drawImage(video, 0, 0, W, H);
  let [x0, y0, x1, y1] = box ? [box[0] * W, box[1] * H, box[2] * W, box[3] * H] : [0, 0, W, H];
  x0 = Math.max(1, x0 | 0); y0 = Math.max(1, y0 | 0); x1 = Math.min(W - 2, x1 | 0); y1 = Math.min(H - 2, y1 | 0);
  if(x1 - x0 < 8 || y1 - y0 < 8) return null;
  const d = qx.getImageData(0, 0, W, H).data;
  const L = (x, y) => { const i = (y * W + x) * 4; return .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]; };
  let s = 0, s2 = 0, n = 0, l1 = 0, l2 = 0;
  for(let y = y0; y < y1; y++) for(let x = x0; x < x1; x++){
    const l = L(x, y); s += l; s2 += l * l; n++;
    const lp = 4 * l - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1); l1 += lp; l2 += lp * lp;
  }
  const m = s / n;
  return {lum: m, contrast: Math.sqrt(Math.max(0, s2 / n - m * m)), sharp: l2 / n - (l1 / n) ** 2};
}
