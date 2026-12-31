/** 零资源的 WebAudio 合成音效：命中 / 击杀 / 拾取 / 升级 / 受伤 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let lastHit = 0;

function ensure(): AudioContext | null {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => ensure(), { once: true }));

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0) {
  const c = ensure();
  if (!c || !master || c.state !== 'running') return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, hp = 800) {
  const c = ensure();
  if (!c || !master || c.state !== 'running') return;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource();
  s.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = c.createGain();
  g.gain.value = vol;
  s.connect(f).connect(g).connect(master);
  s.start();
}

export const sfx = {
  shoot() {
    tone(520, 0.07, 'square', 0.05, 0.5);
  },
  hit(combo: number, crit: boolean) {
    const now = performance.now();
    if (now - lastHit < 35) return;
    lastHit = now;
    const f = 260 * Math.pow(1.0595, Math.min(12, combo % 13));
    tone(crit ? f * 1.6 : f, 0.09, crit ? 'triangle' : 'sine', crit ? 0.22 : 0.15, 0.6);
    noise(0.05, 0.12, 1500);
  },
  /** 击杀确认音：参考 FPS 游戏的「击杀确认」设计——低频冲击给重量，
   *  延迟一拍的上扬高音「叮」给结束感，二者音色分离，不是命中音的简单重复。
   *  combo 越高叮音越亮；精英/Boss 额外叠一层八度泛音和碎裂噪声，分量感拉满。 */
  kill(combo: number, big = false, boss = false) {
    const n = Math.min(combo, 20);
    tone(boss ? 68 : big ? 82 : 96, boss ? 0.5 : big ? 0.3 : 0.12, 'sine', boss ? 0.55 : big ? 0.42 : 0.28, 0.5);
    const ping = 980 + n * 24;
    tone(ping, 0.11, 'sine', boss ? 0.32 : big ? 0.27 : 0.2, 1.35, 0.016);
    if (big || boss) tone(ping * 1.5, 0.16, 'triangle', boss ? 0.24 : 0.17, 1.2, 0.045);
    noise(boss ? 0.24 : big ? 0.16 : 0.08, boss ? 0.3 : big ? 0.22 : 0.15, 2200);
    if (boss) noise(0.45, 0.22, 140);
  },
  gem(combo: number) {
    tone(780 + (combo % 8) * 70, 0.08, 'sine', 0.09);
  },
  heal() {
    tone(520, 0.12, 'sine', 0.16);
    tone(780, 0.16, 'sine', 0.16, 1, 0.08);
  },
  levelup() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, 1, i * 0.08));
  },
  hurt() {
    tone(150, 0.25, 'sawtooth', 0.25, 0.4);
    noise(0.18, 0.2, 300);
  },
  ultReady() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, 1, i * 0.07));
  },
  ult() {
    tone(60, 0.9, 'sawtooth', 0.4, 4);
    tone(120, 0.8, 'square', 0.18, 6);
    noise(0.7, 0.35, 120);
    [392, 523, 659, 784].forEach((f, i) => tone(f, 0.5, 'triangle', 0.2, 1, 0.1 + i * 0.07));
  },
  streak(n: number) {
    const base = 520 + Math.min(n, 8) * 70;
    tone(base, 0.12, 'triangle', 0.18, 1);
    tone(base * 1.5, 0.16, 'triangle', 0.14, 1, 0.07);
  },
  spawn() {
    [660, 880, 1100].forEach((f, i) => tone(f, 0.28, 'sine', 0.16, 1, i * 0.11));
    tone(1320, 0.45, 'triangle', 0.1, 1, 0.34);
  },
  totem() {
    [392, 523, 659].forEach((f, i) => tone(f, 0.25, 'triangle', 0.18, 1, i * 0.06));
    noise(0.15, 0.1, 2000);
  },
  thunder() {
    noise(0.35, 0.3, 200);
    tone(70, 0.4, 'sawtooth', 0.28, 0.5);
  },
  tick() {
    tone(600 + Math.random() * 700, 0.035, 'square', 0.035);
  },
  lock() {
    tone(880, 0.09, 'triangle', 0.12);
    tone(1320, 0.07, 'sine', 0.06, 1, 0.03);
  },
  dash() {
    noise(0.2, 0.22, 700);
    tone(300, 0.18, 'sine', 0.14, 2.2);
  },
  ready() {
    tone(900, 0.07, 'sine', 0.08);
  },
  nova() {
    tone(110, 0.4, 'sine', 0.35, 3);
    noise(0.3, 0.15, 400);
  },
  boss() {
    tone(90, 0.7, 'sawtooth', 0.25, 0.7);
    tone(135, 0.7, 'sawtooth', 0.18, 0.7, 0.05);
  },
  /** 换季/拿到季节徽章：温润的下行钟声，和升级的明亮上行音阶区分开 */
  season() {
    [784, 659, 523].forEach((f, i) => tone(f, 0.5, 'sine', 0.22, 1, i * 0.12));
    tone(392, 0.9, 'triangle', 0.16, 1, 0.3);
    noise(0.4, 0.06, 2600);
  },
  die() {
    tone(330, 0.6, 'triangle', 0.3, 0.25);
  },
  /** 破纪录专属音：和 win/die 音叠在一起响（留 0.12s 错开避免糊成一团），
   *  上扬琶音 + 尾音高频闪光噪声，刻意跟 levelup() 区分开，让「这把真破了」单独有记忆点 */
  record() {
    [659, 880, 1109, 1480].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, 1.3, 0.12 + i * 0.055));
    tone(1760, 0.3, 'sine', 0.14, 1, 0.34);
    noise(0.12, 0.09, 3000);
  },
};
