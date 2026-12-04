import * as THREE from 'three';
import { Planet, PLANET_R } from '../planet/terrain';
import { Player, DASH_COOLDOWN } from '../player/player';
import { rotateAlong, tangentToward, orient, dist, randomTangent } from './sphere';
import { InstPool, Particles, blobShadow, crystalGeometry, heartGeometry } from './fx';
import { Drape } from './drape';
import { load, save } from '../storage';
import { Enemy, Kind, KINDS, buildEnemy, setGlow } from './enemy';
import { sfx } from './sfx';
import { Totem, TotemKind, TOTEM_DEF, TOTEM_DURATION, TOTEM_RADIUS, buildTotem, makeBeacon } from './totem';
import type { Weather } from '../weather';

const R = PLANET_R;
const BULLET_SPEED = 46;

interface Bullet {
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  life: number;
  dmg: number;
  crit: boolean;
  pierce: number;
  hit: Set<Enemy>;
  dead: boolean;
  /** 0 普通弹丸 1 抛物线炸弹 */
  kind: number;
  life0: number;
}

interface Gem {
  age: number;
  col: number;
  dir: THREE.Vector3;
  h: number;
  heart: boolean;
  val: number;
  phase: number;
  fly: boolean;
}

export interface Stats {
  dmg: number;
  interval: number;
  bullets: number;
  pierce: number;
  splash: number;
  orbs: number;
  speed: number;
  maxHp: number;
  pick: number;
  crit: number;
  regen: number;
  homing: number;
  nova: number;
  vamp: number;
  range: number;
}

interface Upgrade {
  id: string;
  icon: string;
  name: string;
  desc: string;
  color: string;
  max: number;
  apply: (g: Game) => void;
}

const UPGRADES: Upgrade[] = [
  { id: 'dmg', icon: '伤', name: '爆汁强化', desc: '子弹伤害 +30%', color: '#e8452c', max: 8, apply: (g) => (g.s.dmg *= 1.3) },
  { id: 'rate', icon: '速', name: '疾风连射', desc: '射击速度 +22%', color: '#f0a43a', max: 8, apply: (g) => (g.s.interval *= 0.82) },
  { id: 'multi', icon: '多', name: '多重射击', desc: '每次多发射 1 颗子弹', color: '#d9558f', max: 4, apply: (g) => (g.s.bullets += 1) },
  { id: 'pierce', icon: '穿', name: '穿透果核', desc: '子弹多穿透 1 个敌人', color: '#8a5fc9', max: 4, apply: (g) => (g.s.pierce += 1) },
  { id: 'splash', icon: '溅', name: '溅射果汁', desc: '命中时爆开，波及周围敌人', color: '#ff7a59', max: 4, apply: (g) => (g.s.splash += 1) },
  { id: 'homing', icon: '追', name: '追踪果核', desc: '子弹会拐弯追向敌人', color: '#4a7be0', max: 3, apply: (g) => (g.s.homing += 1) },
  { id: 'range', icon: '远', name: '远望镜', desc: '射程 +20%', color: '#2f84d8', max: 4, apply: (g) => (g.s.range += 0.2) },
  { id: 'nova', icon: '震', name: '大地震击', desc: '每 6 秒震出一圈冲击波，击退并重创周围敌人', color: '#b0703a', max: 4, apply: (g) => (g.s.nova += 1) },
  { id: 'orbit', icon: '环', name: '环绕西瓜', desc: '多 1 颗围着你转的西瓜', color: '#5fb85a', max: 6, apply: (g) => (g.s.orbs += 1) },
  { id: 'speed', icon: '步', name: '轻盈步伐', desc: '移动速度 +12%', color: '#3f9fd8', max: 5, apply: (g) => (g.s.speed *= 1.12) },
  {
    id: 'hp', icon: '命', name: '壮壮体魄', desc: '最大生命 +25，并回复 30%', color: '#e0486a', max: 6,
    apply: (g) => { g.s.maxHp += 25; g.hp = Math.min(g.s.maxHp, g.hp + g.s.maxHp * 0.3); },
  },
  { id: 'magnet', icon: '磁', name: '磁力手套', desc: '拾取范围 +50%', color: '#4fc3b4', max: 4, apply: (g) => (g.s.pick *= 1.5) },
  { id: 'crit', icon: '暴', name: '会心一击', desc: '暴击率 +12%，暴击双倍伤害', color: '#e8b82c', max: 5, apply: (g) => (g.s.crit += 0.12) },
  { id: 'regen', icon: '愈', name: '光合作用', desc: '每秒回复 0.8 点生命', color: '#7ccf5a', max: 5, apply: (g) => (g.s.regen += 0.8) },
  { id: 'vamp', icon: '吸', name: '嗜血果实', desc: '击杀敌人有 12% 几率回复 4 点生命', color: '#c0306a', max: 4, apply: (g) => (g.s.vamp += 1) },
];

interface Spit {
  dir: THREE.Vector3;
  tan: THREE.Vector3;
  life: number;
  dmg: number;
  /** 落地后留下毒圈 */
  pool: boolean;
}

interface Chest {
  dir: THREE.Vector3;
  group: THREE.Group;
  lid: THREE.Object3D;
  t: number;
  life: number;
  arrow: HTMLElement;
  badge: THREE.Sprite;
  sparkT: number;
}

interface MetaDef {
  id: string;
  icon: string;
  name: string;
  desc: string;
  max: number;
  base: number;
  color: string;
}

const META: MetaDef[] = [
  { id: 'hp', icon: '命', name: '强健体魄', desc: '初始生命 +10', max: 10, base: 30, color: '#e0486a' },
  { id: 'dmg', icon: '伤', name: '锋利果核', desc: '初始伤害 +8%', max: 10, base: 40, color: '#e8452c' },
  { id: 'speed', icon: '步', name: '轻快脚步', desc: '移动速度 +4%', max: 8, base: 35, color: '#3f9fd8' },
  { id: 'pick', icon: '磁', name: '大手抓取', desc: '拾取范围 +10%', max: 6, base: 30, color: '#4fc3b4' },
  { id: 'xp', icon: '悟', name: '聪明脑瓜', desc: '经验获取 +8%', max: 8, base: 45, color: '#8a5fc9' },
  { id: 'dash', icon: '冲', name: '疾风靴', desc: '冲刺冷却 -6%', max: 6, base: 40, color: '#f0a43a' },
];

type WeaponId = 'pistol' | 'shotgun' | 'bomb';

const WEAPONS: Record<WeaponId, { name: string; icon: string; desc: string; cost: number; color: string }> = {
  pistol: { name: '果实枪', icon: '枪', desc: '均衡单发，射速快，可穿透', cost: 0, color: '#e8452c' },
  shotgun: { name: '霰弹枪', icon: '散', desc: '一次喷出 5 颗弹丸，近距离爆发，射程较短', cost: 60, color: '#f0a43a' },
  bomb: { name: '西瓜炸弹', icon: '炸', desc: '抛物线投掷，落地爆炸，大范围伤害', cost: 100, color: '#5fb85a' },
};

const BOMB_SPEED = 30;
const ZONE_NEED = 15;

const metaCost = (m: MetaDef, lv: number) => Math.round(m.base * (1 + lv * 0.7));

interface MetaSave {
  dust: number;
  lv: Record<string, number>;
}

function loadMeta(): MetaSave {
  try {
    const s = JSON.parse(load('homeEarthMeta') ?? '');
    if (s && typeof s.dust === 'number' && s.lv) return s;
  } catch { /* 无存档 */ }
  return { dust: 0, lv: {} };
}

type State = 'menu' | 'play' | 'dead';

const $ = (id: string) => document.getElementById(id)!;
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _t = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _sp = new THREE.Vector3();
const _col = new THREE.Vector3();
const _spitT = new THREE.Vector3();
const _rr = new THREE.Vector3();
const _rt = new THREE.Vector3();

export class Game {
  state: State = 'menu';
  time = 0;
  kills = 0;
  level = 1;
  xp = 0;
  hp = 120;
  /** 屏幕震动强度，main 每帧读取给相机 */
  shake = 0;
  /** 镜头冲击（视野瞬间收缩再弹回），main 每帧读取给相机 */
  kick = 0;
  private streak = 0;
  private streakT = 0;
  private elKillBanner = $('kill');
  private elKFlash = $('kflash');
  s: Stats = {
    dmg: 18, interval: 0.4, bullets: 1, pierce: 1, splash: 0, orbs: 0, speed: 1, maxHp: 130,
    pick: 1.3, crit: 0.1, regen: 0.8, homing: 0, nova: 0, vamp: 0, range: 1,
  };

  private buffs: Record<TotemKind, number> = { heal: 0, power: 0, range: 0, thunder: 0, frost: 0, zone: 0 };
  private totems: Totem[] = [];
  private totemCd = 12;
  private thunderCd = 0;
  private auraT = 0;
  private lastBuffHtml = '';
  private elBuffs = $('buffs');
  private elToast = $('toast');

  /** 怒气 0..100，满了可以放大招 */
  fury = 0;
  private ultT = 0;
  private ultStrikeT = 0;
  private ultMult = 1;
  private ultCount = 0;
  private meteors: { dir: THREE.Vector3; t: number; dur: number; hit: THREE.Vector3; lean: THREE.Vector3 }[] = [];
  private mpool: InstPool;
  private elUlt = $('ultBtn');
  private elFlash = $('flash');
  private elCNum = $('cNum');
  private elCTier = $('cTier');
  private elCBar = $('cBar');
  private lastTier = -1;

  /** 带图腾加成的当前伤害 */
  get dmg(): number {
    // 连击越高伤害越高：每 5 连击 +3%，最多 +30%
    const cb = 1 + Math.min(0.3, Math.floor(this.combo / 5) * 0.03);
    return this.s.dmg * (this.buffs.power > 0 ? 1.5 : 1) * cb;
  }

  /** 带图腾加成的射程倍率（基础自动瞄准射程 24） */
  get rangeMul(): number {
    return this.s.range * (this.buffs.range > 0 ? 1.5 : 1) * (this.high ? 1.25 : 1);
  }

  private slowOf(e: Enemy): number {
    return this.buffs.frost > 0 && dist(e.dir, this.p.dir) < 18 ? 0.4 : 1;
  }

  private enemies: Enemy[] = [];
  private bullets: Bullet[] = [];
  private gems: Gem[] = [];
  private fx = new Particles();
  private bpool: InstPool;
  private gpool: InstPool;
  private opool: InstPool;
  private fireCd = 0.2;
  private spawnAcc = 0;
  private invuln = 0;
  /** 待选的升级队列（标题）；队首正在展示 */
  private queue: string[] = [];
  private picking = false;
  private pickReady = false;
  private shuffleT = 0;
  private nextT = 0;
  private orbAngle = 0;
  private aimT = new THREE.Vector3();
  private counts: Record<string, number> = {};
  private choices: Upgrade[] = [];
  private hitStop = 0;
  private combo = 0;
  private comboT = 0;
  private maxCombo = 0;
  private novaCd = 6;
  private nextElite = 55;
  private dmgNums = 0;
  private dashReady = true;
  private spits: Spit[] = [];
  private spool: InstPool;
  private nextBoss = 180;
  private bossN = 0;
  private bossKills = 0;
  private boss: Enemy | null = null;
  private dying: { e: Enemy; t: number; bs: number; v: number }[] = [];
  private chests: Chest[] = [];
  private chestCd = 26;
  private xpMul = 1;
  private meta = loadMeta();
  private weapon: WeaponId = 'pistol';
  private eventCd = 55;
  private swarmLeft = 0;
  private swarmAcc = 0;
  private pools: { dir: THREE.Vector3; life: number; r: number; mesh: THREE.Mesh }[] = [];
  private glowPool: InstPool;
  private heartPool: InstPool;
  private xpHitT = 0;
  private high = false;
  private wetT = 0;
  private poisonT = 0;
  /** 当前地形提示，显示在左上角 */
  terrainTag = '';
  private elBoss = $('bossBar');
  private elBossFill = $('bossFill');
  private elDash = $('dashBtn');
  private elDashFill = $('dashFill');

  private elHp = $('hpFill');
  private elHpText = $('hpText');
  private elXp = $('xpFill');
  private elLv = $('lvText');
  private elScore = $('score');
  private elOverlay = $('overlay');
  private elPicker = $('picker');
  private elPanel = $('panel');
  private elHurt = $('hurt');
  private elCombo = $('combo');
  private elFloat = $('floats');
  private elRadar = $('radar') as HTMLCanvasElement;

  constructor(
    private scene: THREE.Scene,
    private planet: Planet,
    private p: Player,
    private camera: THREE.PerspectiveCamera,
    private weather: Weather
  ) {
    this.bpool = new InstPool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 600);
    this.gpool = new InstPool(crystalGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }), 320);
    this.heartPool = new InstPool(heartGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }), 40);
    // 柔光：中心亮、边缘渐隐（视线方向越正对越亮），不会出现硬边的「气泡」
    this.glowPool = new InstPool(
      new THREE.IcosahedronGeometry(1, 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader:
          '#ifdef USE_INSTANCING_COLOR\n' +
          'attribute vec3 instanceColor;\n' +
          '#endif\n' +
          'varying vec3 vN; varying vec3 vC; varying vec3 vV;\n' +
          'void main(){\n' +
          'vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);\n' +
          'vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);\n' +
          '#ifdef USE_INSTANCING_COLOR\n' +
          'vC = instanceColor;\n' +
          '#else\n' +
          'vC = vec3(1.0);\n' +
          '#endif\n' +
          'vV = normalize(-mv.xyz);\n' +
          'gl_Position = projectionMatrix * mv; }',
        fragmentShader:
          'varying vec3 vN; varying vec3 vC; varying vec3 vV;' +
          'void main(){ float f = pow(max(dot(normalize(vN), normalize(vV)), 0.0), 2.4); gl_FragColor = vec4(vC * 1.1, f * 0.55); }',
      }),
      900
    );
    this.opool = new InstPool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 10);
    scene.add(this.bpool.mesh, this.gpool.mesh, this.heartPool.mesh, this.glowPool.mesh, this.opool.mesh, this.fx.pool.mesh);
    this.mpool = new InstPool(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      700
    );
    scene.add(this.mpool.mesh);
    this.elUlt.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tryUlt(); });
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyX' && !e.repeat) this.tryUlt(); });
    this.spool = new InstPool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 140);
    scene.add(this.spool.mesh);
    const sw = load('homeEarthWeapon') as WeaponId | null;
    if (sw && WEAPONS[sw] && (sw === 'pistol' || (this.meta.lv['w_' + sw] ?? 0) > 0)) this.weapon = sw;

    this.applyMeta();
    if (sessionStorage.getItem('homeEarthAuto')) {
      sessionStorage.removeItem('homeEarthAuto');
      this.state = 'play';
    } else {
      this.renderMenu(false);
    }

    window.addEventListener('keydown', (e) => {
      if (this.state !== 'play' || !this.pickReady) return;
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (i >= 0 && i < this.choices.length) this.choose(i);
    });

    // 冲刺：起步喷尘 + 音效 + 短暂无敌（可穿过敌人）
    p.onDash = () => {
      this.invuln = Math.max(this.invuln, 0.35);
      this.shake = Math.max(this.shake, 0.25);
      this.world(p.dir, 0.5, _sp);
      this.fx.burst(_sp, 0xe8dcc0, 10, 6, 0.4, 0.45);
      this.fx.ring(_sp, 0xffffff, 12, 9, 0.22, 0.3);
      sfx.dash();
    };
  }

  get paused(): boolean {
    return this.state !== 'play';
  }

  // ───────────────────────── 局外成长（星尘商店） ─────────────────────────
  private applyMeta() {
    const l = this.meta.lv;
    const s = this.s;
    s.maxHp += (l.hp ?? 0) * 10;
    this.hp = s.maxHp;
    s.dmg *= 1 + (l.dmg ?? 0) * 0.08;
    s.speed *= 1 + (l.speed ?? 0) * 0.04;
    s.pick *= 1 + (l.pick ?? 0) * 0.1;
    this.xpMul = 1 + (l.xp ?? 0) * 0.08;
    this.p.dashCdMul = 1 - (l.dash ?? 0) * 0.06;
  }

  private renderMenu(dead: boolean) {
    const lv = this.meta.lv;
    const best = Number(load('homeEarthBest') ?? 0);
    let head: string;
    if (dead) {
      head =
        `<h2>倒下了…</h2><div class="sub">存活 ${fmt(this.time)} · 击杀 ${this.kills} · 等级 ${this.level} · 最高连击 ${this.maxCombo}` +
        (this.bossKills ? ` · 击败 Boss ×${this.bossKills}` : '') +
        `</div><div class="sub">本局获得星尘 <b class="dustGain">+${this.lastDust}</b> · 最佳 ${fmt(best)}</div>`;
    } else {
      head = `<h2>小小家园</h2><div class="sub">一颗小星球，一把果实枪。活得越久，越强。</div>`;
    }
    const cards = META.map((m) => {
      const c = lv[m.id] ?? 0;
      const maxed = c >= m.max;
      const cost = metaCost(m, c);
      const poor = !maxed && this.meta.dust < cost;
      return `<button class="card meta${maxed ? ' maxed' : poor ? ' poor' : ''}" data-id="${m.id}">` +
        `<i style="background:${m.color}">${m.icon}</i><b>${m.name}</b><span>${m.desc}</span>` +
        `<em>Lv ${c}/${m.max}</em><u>${maxed ? '已满级' : '✦ ' + cost}</u></button>`;
    }).join('');
    const wcards = (Object.keys(WEAPONS) as WeaponId[])
      .map((id) => {
        const w = WEAPONS[id];
        const owned = id === 'pistol' || (lv['w_' + id] ?? 0) > 0;
        const sel = this.weapon === id;
        const poor = !owned && this.meta.dust < w.cost;
        return `<button class="card wpn${sel ? ' sel' : ''}${poor ? ' poor' : ''}" data-w="${id}"><i style="background:${w.color}">${w.icon}</i><b>${w.name}</b><span>${w.desc}</span><u>${sel ? '已装备' : owned ? '点击装备' : '✦ ' + w.cost + ' 解锁'}</u></button>`;
      })
      .join('');
    this.elPanel.innerHTML =
      head +
      `<div class="dust">✦ 星尘 ${this.meta.dust}</div>` +
      `<div class="sub" style="margin:4px 0 8px">选择武器</div><div class="cards">${wcards}</div>` +
      `<div class="sub" style="margin:12px 0 8px">永久强化</div><div class="cards">${cards}</div>` +
      `<button class="card again" id="go"><b>${dead ? '再来一局' : '开始冒险'}</b></button>`;
    this.elPanel.querySelectorAll<HTMLButtonElement>('.card.meta').forEach((b) =>
      b.addEventListener('click', () => this.buyMeta(b.dataset.id!, dead))
    );
    this.elPanel.querySelectorAll<HTMLButtonElement>('.card.wpn').forEach((b) =>
      b.addEventListener('click', () => this.pickWeapon(b.dataset.w as WeaponId, dead))
    );
    $('go').addEventListener('click', () => {
      if (dead) {
        sessionStorage.setItem('homeEarthAuto', '1');
        location.reload();
      } else {
        this.state = 'play';
        this.elOverlay.classList.remove('show');
      }
    });
    this.elOverlay.classList.add('show');
  }

  private buyMeta(id: string, dead: boolean) {
    const m = META.find((x) => x.id === id)!;
    const c = this.meta.lv[id] ?? 0;
    const cost = metaCost(m, c);
    if (c >= m.max || this.meta.dust < cost) return;
    this.meta.dust -= cost;
    this.meta.lv[id] = c + 1;
    save('homeEarthMeta', JSON.stringify(this.meta));
    sfx.heal();
    if (!dead) {
      // 开局前买的加成立即生效（重置到基础值再套用，避免叠加错误）
      this.s.maxHp = 130; this.s.dmg = 18; this.s.speed = 1; this.s.pick = 1.3;
      this.applyMeta();
    }
    this.renderMenu(dead);
  }

  private pickWeapon(id: WeaponId, dead: boolean) {
    const w = WEAPONS[id];
    const owned = id === 'pistol' || (this.meta.lv['w_' + id] ?? 0) > 0;
    if (!owned) {
      if (this.meta.dust < w.cost) return;
      this.meta.dust -= w.cost;
      this.meta.lv['w_' + id] = 1;
      save('homeEarthMeta', JSON.stringify(this.meta));
    }
    this.weapon = id;
    save('homeEarthWeapon', id);
    sfx.heal();
    this.renderMenu(dead);
  }

  private lastDust = 0;

  private get need(): number {
    return 3 + (this.level - 1) * 2.6;
  }

  update(dt: number) {
    this.shake *= Math.exp(-9 * dt);
    this.kick *= Math.exp(-11 * dt);
    this.streakT -= dt;
    if (this.streakT <= 0) this.streak = 0;
    if (this.state === 'play') {
      // 顿帧：命中/击杀瞬间把时间压到极慢，打击感的核心
      let sdt = dt;
      if (this.hitStop > 0) {
        this.hitStop -= dt;
        sdt = dt * 0.02;
      }
      this.step(sdt);
    }
    this.fx.update(this.state === 'play' ? dt : 0);
    this.hud();
  }

  /** 玩家这一帧是否应该以正常速度动（顿帧时角色也慢下来） */
  get timeScale(): number {
    return this.hitStop > 0 ? 0.02 : 1;
  }

  // ───────────────────────── 主逻辑 ─────────────────────────
  private step(dt: number) {
    const p = this.p;
    this.time += dt;
    this.hp = Math.min(this.s.maxHp, this.hp + this.s.regen * dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;
    p.speedMul = this.s.speed;
    // 地形影响：河流/浅水减速，高地射程 +25%
    const gh = this.planet.heightAt(p.dir);
    const wet = this.planet.lastFall > 0.3 || gh < 0.15;
    p.terrainMul = wet ? 0.62 : 1;
    this.high = gh > 4.2;
    this.terrainTag = wet ? '涉水：移动减速' : this.high ? '高地：射程 +25%' : '';
    if (wet && p.speed > 1) {
      this.wetT -= dt;
      if (this.wetT <= 0) {
        this.wetT = 0.11;
        this.fx.burst(this.world(p.dir, 0.3, _sp), 0xbfe6ff, 3, 4, 0.22, 0.35);
      }
    }
    this.poolStep(dt);

    if (p.dashing) {
      // 冲刺拖尾：沿途留下尘雾和白光
      this.world(p.dir, 0.6, _sp);
      this.fx.burst(_sp, 0xf2ead2, 2, 3, 0.45, 0.4);
      this.fx.burst(_sp, 0xffffff, 1, 2, 0.3, 0.2);
      this.invuln = Math.max(this.invuln, 0.05);
    }
    const ready = p.dashCd <= 0;
    if (ready && !this.dashReady) sfx.ready();
    this.dashReady = ready;
    this.totemStep(dt);
    this.buffStep(dt);
    this.chestStep(dt);
    this.spawnStep(dt);
    this.enemyStep(dt);
    this.spitStep(dt);
    this.dyingStep(dt);
    this.fireStep(dt);
    this.bulletStep(dt);
    this.orbStep(dt);
    this.novaStep(dt);
    this.ultStep(dt);
    this.reap();
    this.gemStep(dt);
    this.contactStep();
  }

  private world(dir: THREE.Vector3, lift: number, out = _w): THREE.Vector3 {
    return out.copy(dir).multiplyScalar(R + Math.max(this.planet.heightAt(dir), -0.1) + lift);
  }

  // ── 图腾：场景里的增益点位，雨雪天会刷出天气限定图腾
  private totemStep(dt: number) {
    const p = this.p;
    const bad = this.weather.kind !== 'clear' && this.weather.intensity > 0.3;
    this.totemCd -= dt * (bad ? 1.8 : 1);
    if (this.totemCd <= 0 && this.totems.filter((x) => x.kind !== 'zone').length < 2) {
      this.totemCd = 18;
      this.spawnTotem(bad);
    }
    for (const k of Object.keys(this.buffs) as TotemKind[]) this.buffs[k] = 0;
    for (let i = this.totems.length - 1; i >= 0; i--) {
      const t = this.totems[i];
      t.t += dt;
      const pop = Math.min(1, t.t * 2.5);
      t.group.scale.setScalar(1 + (1 - pop) * -0.9 + Math.sin(pop * Math.PI) * 0.12);
      t.crystal.rotation.y += dt * (t.inside ? 4.5 : 2.2);
      t.crystal.position.y = 5.3 + Math.sin(t.t * 2.6) * 0.28;
      t.badge.position.y = 32.5 + Math.sin(t.t * 3) * 0.8;
      // 持续向上冒光点（未被占领时更密，像在招手；站进去后收敛）
      t.sparkT -= dt;
      if (t.sparkT <= 0) {
        t.sparkT = t.active ? 0.28 : 0.1;
        this.world(t.dir, 1 + Math.random() * 3, _sp);
        _sp.x += (Math.random() - 0.5) * 2;
        this.fx.burst(_sp, TOTEM_DEF[t.kind].color, 1, 3, 0.3, 0.9);
      }

      t.inside = dist(t.dir, p.dir) < TOTEM_RADIUS;
      if (t.kind === 'zone') {
        // 守点：站在圈里进度走，离开则缓慢回退；走完得宝箱，超时失败
        t.life -= dt;
        if (t.inside) t.remain -= dt;
        else t.remain = Math.min(ZONE_NEED, t.remain + dt * 0.5);
        t.prog.uniforms.uProg.value = Math.max(0, t.remain / ZONE_NEED);
        t.prog.uniforms.uAlpha.value = t.inside ? 0.9 : 0.5;
        (t.disc.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.3 : 0.14;
        (t.ring.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.95 : 0.5 + Math.sin(t.t * 4) * 0.2;
        if (t.inside) this.buffs.zone = Math.max(this.buffs.zone, t.remain);
        if (t.remain <= 0) {
          this.world(t.dir, 2.5, _sp);
          this.fx.burst(_sp, 0xffc83a, 40, 13, 0.4, 0.9);
          this.fx.ring(_sp, 0xffe9a0, 28, 16, 0.3, 0.6);
          this.spawnChest(t.dir);
          this.toast('守点成功！ 宝箱掉落', '#d8a91a');
          sfx.levelup();
          this.removeTotem(i);
        } else if (t.life <= 0) {
          this.toast('守点失败…', '#7a7f9a');
          this.removeTotem(i);
        }
        continue;
      }
      if (!t.active) {
        // 等待被占领：存留 40 秒，进度环满格呼吸，最后 7 秒闪烁
        t.life -= dt;
        t.prog.uniforms.uProg.value = 1;
        t.prog.uniforms.uAlpha.value = 0.3 + Math.sin(t.t * 4) * 0.12;
        t.group.visible = t.life > 7 || Math.floor(t.t * 6) % 2 === 0;
        if (t.inside) this.activateTotem(t);
        else if (t.life <= 0) { this.removeTotem(i); continue; }
      } else {
        t.remain -= dt;
        t.prog.uniforms.uProg.value = Math.max(0, t.remain / TOTEM_DURATION);
        // 站在里面：进度环和地面变亮；离开范围则增益立刻消失，但倒计时照走
        t.prog.uniforms.uAlpha.value = t.inside ? 0.85 : 0.35;
        (t.disc.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.3 : 0.08;
        // 已被占领：站在里面时光柱收窄变淡，不挡视线；离开后仍可远远看到
        const bm = t.beam.material as THREE.MeshBasicMaterial;
        bm.opacity = t.inside ? 0.1 : 0.22;
        (t.beam.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = t.inside ? 0.25 : 0.55;
        t.badge.visible = !t.inside;
        t.group.visible = t.remain > 5 || Math.floor(t.t * 6) % 2 === 0;
        if (t.inside) this.buffs[t.kind] = Math.max(this.buffs[t.kind], t.remain);
        if (t.remain <= 0) {
          this.world(t.dir, 2, _sp);
          this.fx.burst(_sp, TOTEM_DEF[t.kind].color, 24, 9, 0.35, 0.7);
          this.fx.ring(_sp, TOTEM_DEF[t.kind].color, 20, 12, 0.25, 0.5);
          this.removeTotem(i);
          continue;
        }
      }
      (t.ring.material as THREE.MeshBasicMaterial).opacity = t.inside ? 0.95 : 0.5 + Math.sin(t.t * 4) * 0.2;
    }
  }

  private spawnTotem(bad: boolean, force?: TotemKind) {
    const p = this.p;
    const r = Math.random();
    let kind: TotemKind;
    if (force) kind = force;
    else if (bad && r < 0.6) kind = this.weather.kind === 'rain' ? 'thunder' : 'frost';
    else if (this.hp < this.s.maxHp * 0.5 && r < 0.5) kind = 'heal';
    else kind = (['heal', 'power', 'range'] as TotemKind[])[Math.floor(Math.random() * 3)];

    const dir = new THREE.Vector3();
    const tan = new THREE.Vector3();
    let ok = false;
    for (let i = 0; i < 10 && !ok; i++) {
      randomTangent(p.dir, tan);
      dir.copy(p.dir);
      rotateAlong(dir, tan, (force === 'zone' ? 10 + Math.random() * 6 : 13 + Math.random() * 10) / R);
      ok = this.planet.heightAt(dir) > 0.3;
    }
    if (!ok) return;

    const def = TOTEM_DEF[kind];
    const baseH = this.planet.heightAt(dir) - 0.05;
    const b = buildTotem(kind, new Drape(this.planet, dir, tan, baseH));
    b.group.position.copy(dir).multiplyScalar(R + baseH);
    orient(b.group, dir, tan);
    this.scene.add(b.group);

    const arrow = document.createElement('div');
    arrow.className = 'tarrow';
    arrow.style.background = def.css;
    arrow.innerHTML = `<i>${def.icon}</i><b></b>`;
    this.elFloat.appendChild(arrow);
    const zone = force === 'zone';
    this.totems.push({ kind, dir, tan, ...b, life: zone ? 60 : 40, t: 0, active: zone, remain: zone ? ZONE_NEED : TOTEM_DURATION, inside: false, arrow, sparkT: 0 });
    // 刷出时：全屏提示 + 音效 + 地面扩散冲击环，不会错过
    if (!zone) {
      sfx.spawn();
      this.toast(`${def.name}出现了！ 站进圈内生效 · 看${def.icon}字光柱`, def.css);
    }
    this.world(dir, 1, _sp);
    this.fx.ring(_sp, def.color, 26, 14, 0.28, 0.6);
    if (zone) this.toast(`守点出现！ 站进圈内坚持 ${ZONE_NEED} 秒（敌人会变多）`, '#c8901a');
  }

  private removeTotem(i: number) {
    const t = this.totems[i];
    this.scene.remove(t.group);
    t.arrow.remove();
    t.prog.dispose();
    this.totems.splice(i, 1);
  }

  /** 玩家第一次踏入：开始 30 秒倒计时（增益只在范围内生效） */
  private activateTotem(t: Totem) {
    const def = TOTEM_DEF[t.kind];
    t.active = true;
    t.remain = TOTEM_DURATION;
    t.group.visible = true;
    t.arrow.remove();
    this.world(t.dir, 2.5, _sp);
    this.fx.burst(_sp, def.color, 28, 12, 0.4, 0.8);
    this.fx.ring(_sp, def.color, 26, 15, 0.3, 0.6);
    this.shake = Math.max(this.shake, 0.3);
    sfx.totem();
    this.toast(`${def.name}  ${def.desc}（${TOTEM_DURATION} 秒）`, def.css);
  }

  private toast(msg: string, color: string) {
    const el = this.elToast;
    el.textContent = msg;
    el.style.background = color;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }

  private buffStep(dt: number) {
    const b = this.buffs;
    const p = this.p;

    if (b.heal > 0) this.hp = Math.min(this.s.maxHp, this.hp + 7 * dt);

    if (b.thunder > 0) {
      this.thunderCd -= dt;
      if (this.thunderCd <= 0) {
        this.thunderCd = 0.65;
        this.strike();
      }
    }

    // 增益光环：脚下冒出对应颜色的光点
    this.auraT -= dt;
    if (this.auraT <= 0) {
      this.auraT = 0.16;
      for (const k of Object.keys(b) as TotemKind[]) {
        if (b[k] <= 0) continue;
        this.world(p.dir, 0.3, _sp);
        this.fx.burst(_sp, TOTEM_DEF[k].color, 1, 3.5, 0.3, 0.7);
      }
      if (b.frost > 0) this.fx.ring(this.world(p.dir, 0.3, _sp), 0xbfefff, 10, 18 * 0.9, 0.18, 0.5);
    }
  }

  /** 雷霆图腾：随机劈一只范围内的敌人 */
  private strike() {
    let pick: Enemy | null = null;
    let n = 0;
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, this.p.dir) > 30) continue;
      n++;
      if (Math.random() < 1 / n) pick = e;
    }
    if (!pick) return;
    this.damage(pick, this.dmg * 2, true);
    const h = Math.max(this.planet.heightAt(pick.dir), -0.1);
    for (let k = 0; k < 9; k++) {
      _col.copy(pick.dir).multiplyScalar(R + h + k * 2.4);
      this.fx.burst(_col, k % 2 ? 0xffffff : 0xfff0a0, 2, 2, 0.5, 0.22);
    }
    this.world(pick.dir, 0.3, _sp);
    this.fx.ring(_sp, 0xffe14a, 14, 12, 0.3, 0.35);
    this.shake = Math.max(this.shake, 0.35);
    sfx.thunder();
  }

  /**
   * 雷达：以玩家为中心、镜头朝向为「上」。
   * 图腾/宝箱/Boss 用醒目图标，超出范围的贴边显示；普通敌人是小红点。
   */
  private radar() {
    const cv = this.elRadar;
    const g = cv.getContext('2d')!;
    const S = cv.width, C = S / 2, RR = C - 6, RANGE = 42;
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(C, C, RR + 3, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 2;
    for (const f of [0.33, 0.66, 1]) {
      g.beginPath();
      g.arc(C, C, RR * f, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(C, 6); g.lineTo(C, S - 6); g.moveTo(6, C); g.lineTo(S - 6, C);
    g.stroke();

    const p = this.p;
    const right = _rr.crossVectors(p.heading, p.dir).normalize();
    const place = (d: THREE.Vector3, edge: boolean) => {
      if (!tangentToward(p.dir, d, _rt)) return null;
      const dd = dist(p.dir, d);
      const x = _rt.dot(right), y = _rt.dot(p.heading);
      let rr = (Math.min(dd, RANGE) / RANGE) * RR;
      if (edge && dd > RANGE) rr = RR;
      return { x: C + x * rr, y: C - y * rr, far: dd > RANGE, dd };
    };

    // 敌人：小红点
    g.fillStyle = 'rgba(255,90,90,0.85)';
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const q = place(e.dir, false);
      if (!q || q.far) continue;
      const big = e.kind === 'boss' || e.elite;
      g.beginPath();
      g.arc(q.x, q.y, big ? 7 : 3.4, 0, Math.PI * 2);
      g.fillStyle = e.kind === 'boss' ? '#ff3a8a' : big ? '#ffb84a' : 'rgba(255,90,90,0.85)';
      g.fill();
    }

    const pulse = 1 + Math.sin(this.time * 6) * 0.18;
    const mark = (q: { x: number; y: number; far: boolean }, css: string, label: string) => {
      const r = 15 * (q.far ? 1 : pulse);
      g.beginPath();
      g.arc(q.x, q.y, r, 0, Math.PI * 2);
      g.fillStyle = css;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = '800 17px "PingFang SC","Microsoft YaHei",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, q.x, q.y + 1);
    };
    for (const t of this.totems) {
      const q = place(t.dir, true);
      if (q) mark(q, TOTEM_DEF[t.kind].css, TOTEM_DEF[t.kind].icon);
    }
    for (const c of this.chests) {
      const q = place(c.dir, true);
      if (q) mark(q, '#d8a91a', '宝');
    }
    g.restore();

    // 玩家：中心的小三角（朝上 = 镜头朝向）
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(C, C - 11);
    g.lineTo(C - 8, C + 8);
    g.lineTo(C + 8, C + 8);
    g.closePath();
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#0b1020';
    g.stroke();
  }

  private totemArrows() {
    const w = window.innerWidth, h = window.innerHeight;
    const targets: { pos: THREE.Vector3; dir: THREE.Vector3; arrow: HTMLElement }[] = [
      ...this.totems.filter((t) => !t.active || t.kind === 'zone').map((t) => ({ pos: t.group.position, dir: t.dir, arrow: t.arrow })),
      ...this.chests.map((c) => ({ pos: c.group.position, dir: c.dir, arrow: c.arrow })),
    ];
    for (const t of targets) {
      _w2.copy(t.pos).project(this.camera);
      let x = _w2.x, y = _w2.y;
      const behind = _w2.z > 1;
      const off = behind || Math.abs(x) > 0.9 || Math.abs(y) > 0.86;
      t.arrow.style.display = off ? 'flex' : 'none';
      if (!off) continue;
      if (behind) { x = -x; y = -y; if (Math.hypot(x, y) < 0.02) y = -1; }
      const m = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.84, 1e-3);
      x /= m; y /= m;
      t.arrow.style.left = (x * 0.5 + 0.5) * w + 'px';
      t.arrow.style.top = (-y * 0.5 + 0.5) * h + 'px';
      t.arrow.lastElementChild!.textContent = Math.round(dist(t.dir, this.p.dir)) + 'm';
    }
  }

  // ── 刷怪（比上一版温和：前 40 秒是热身，之后缓慢爬坡）
  private spawnStep(dt: number) {
    const t = this.time;
    const zoneOn = this.totems.some((x) => x.kind === 'zone');
    const warm = Math.min(1, t / 40);
    const rate = (0.5 + t / 95) * (0.5 + 0.5 * warm) * (zoneOn ? 1.7 : 1);
    const cap = Math.min(38, 12 + t / 7) + (zoneOn ? 12 : 0);
    this.eventCd -= dt;
    if (this.eventCd <= 0 && !this.boss) {
      this.eventCd = 70;
      this.runEvent();
    }
    if (this.swarmLeft > 0) {
      this.swarmAcc += dt * 6;
      while (this.swarmAcc >= 1 && this.swarmLeft > 0) {
        this.swarmAcc -= 1;
        this.swarmLeft--;
        const r = Math.random();
        const kind: Kind = r < 0.5 ? 'bug' : r < 0.8 ? 'moth' : r < 0.92 && this.time > 40 ? 'spitter' : this.time > 90 ? 'boar' : 'bug';
        this.spawn(false, false, kind, Math.random() * 6.283, 0.5 + Math.random() * 0.12);
      }
    }
    this.spawnAcc += Math.min(5, rate) * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length < cap) this.spawn(false);
    }
    if (t >= this.nextElite) {
      this.nextElite += 50;
      this.spawn(true);
      sfx.boss();
    }
    if (t >= this.nextBoss) {
      this.nextBoss += 180;
      this.spawn(false, true);
      this.bossN++;
      sfx.boss();
      this.toast('Boss 来袭！ 小心它的冲锋', '#a02a6a');
    }
  }

  /** 定时事件：怪潮 / 包围 / 守点，把节奏拉出高低起伏 */
  private runEvent() {
    const pick = Math.random();
    sfx.boss();
    this.shake = Math.max(this.shake, 0.5);
    if (pick < 0.34 || this.totems.some((x) => x.kind === 'zone')) {
      this.swarmLeft = 28;
      this.toast('怪潮来袭！ 四面八方都是怪', '#c0306a');
    } else if (pick < 0.67) {
      const gap = Math.floor(Math.random() * 10);
      for (let k = 0; k < 10; k++) {
        if (k !== gap) this.spawn(false, false, 'bug', (k / 10) * 6.283, 0.5);
      }
      this.toast('包围！ 找缺口突围（或冲刺穿过去）', '#c0306a');
    } else {
      this.spawnTotem(false, 'zone');
    }
  }

  private spawn(elite: boolean, boss = false, force?: Kind, ang?: number, rad?: number) {
    const t = this.time;
    const r = Math.random();
    let kind: Kind = 'bug';
    if (force) kind = force;
    else if (boss) kind = 'boss';
    else if (elite) kind = Math.random() < 0.5 ? 'beetle' : 'bug';
    else if (t > 60 && r < Math.min(0.22, 0.05 + t / 900)) kind = 'beetle';
    else if (t > 25 && r < 0.35) kind = 'moth';
    if (!boss && !elite && !force && t > 90 && Math.random() < 0.09) kind = 'boar';
    if (!boss && !elite && !force && kind === 'bug' && t > 40 && Math.random() < 0.12) kind = 'spitter';

    const def = KINDS[kind];
    const b = buildEnemy(kind);
    const hpMul = boss ? 1 + this.bossN * 0.7 : (1 + t / 240) * (elite ? 5 : 1);
    const hp = def.hp * hpMul;
    const e: Enemy = {
      kind, dir: new THREE.Vector3(), tan: new THREE.Vector3(), hp, maxHp: hp,
      speed: def.speed * (0.9 + Math.random() * 0.2) * (1 + Math.min(0.35, t / 500)) * (elite ? 0.85 : 1),
      radius: def.radius * (elite ? 1.5 : 1), dmg: def.dmg * (1 + t / 520) * (elite ? 1.4 : 1), xp: def.xp * (elite ? 8 : 1),
      ...b, flash: 0, knock: 0, phase: Math.random() * 6, orbCd: 0, elite, squash: 0,
      cd: boss ? 3 : 1.5 + Math.random() * 2, state: 0, st: 0, gh: 1, wet: false,
    };
    if (elite) {
      b.group.scale.multiplyScalar(1.5);
      e.mat.color.lerp(new THREE.Color(0xffd54a), 0.45);
      setGlow(e, 'elite');
    }
    if (!this.place(e, ang, rad)) {
      e.mats.forEach((m) => m.dispose());
      return;
    }
    this.syncEnemy(e, 0);
    this.scene.add(e.group);
    this.enemies.push(e);
    if (boss) this.boss = e;
  }

  /** 把敌人放到玩家前方地平线附近的陆地上 */
  private place(e: Enemy, ang?: number, rad?: number): boolean {
    for (let i = 0; i < 6; i++) {
      if (ang === undefined) randomTangent(this.p.dir, e.tan);
      else e.tan.copy(this.p.heading).applyQuaternion(_q.setFromAxisAngle(this.p.dir, ang));
      e.dir.copy(this.p.dir);
      rotateAlong(e.dir, e.tan, rad ?? 0.62 + Math.random() * 0.18);
      if (this.planet.heightAt(e.dir) > -0.3) return true;
      ang = undefined;
      rad = undefined;
    }
    return false;
  }

  /** 特殊敌人的行为，返回前进速度系数（负数 = 后退） */
  private ai(e: Enemy, dt: number): number {
    const p = this.p;
    const lock = e.state === 2 || (e.kind === 'boar' && e.state >= 1 && !(e.state === 1 && e.st > 0.35));
    if (!lock) tangentToward(e.dir, p.dir, e.tan);
    if (e.dir.dot(p.dir) < Math.cos(1.25)) this.place(e);
    e.cd -= dt;
    const d = dist(e.dir, p.dir);

    if (e.kind === 'spitter') {
      if (e.state === 1) {
        e.st -= dt;
        e.flash = Math.max(e.flash, 0.35);
        e.squash = 0.5;
        if (e.st <= 0) {
          this.spit(e, e.tan, 8 * (1 + this.time / 520), true);
          e.state = 0;
          e.cd = 2.2 + Math.random();
        }
        return 0;
      }
      if (e.cd <= 0 && d < 22) { e.state = 1; e.st = 0.45; return 0; }
      return d > 14 ? 1 : d < 9 ? -0.9 : 0.15; // 保持在 9~14 米处远程输出
    }

    if (e.kind === 'boss') {
      if (e.state === 1) {
        e.st -= dt;
        e.flash = Math.max(e.flash, 0.4 + 0.3 * Math.sin(this.time * 30));
        if (e.st <= 0) { e.state = 2; e.st = 0.7; }
        return 0;
      }
      if (e.state === 2) {
        e.st -= dt;
        if (e.st <= 0) {
          e.state = 0;
          e.cd = 3.2;
          // 冲锋结束：放射一圈毒液
          for (let k = 0; k < 8; k++) {
            this.spit(e, _spitT.copy(e.tan).applyQuaternion(_q.setFromAxisAngle(e.dir, (k * Math.PI) / 4)), 14);
          }
          this.shake = Math.max(this.shake, 0.5);
        }
        return 4.4;
      }
      if (e.cd <= 0) { e.state = 1; e.st = 0.8; return 0; }
      return 1;
    }
    if (e.kind === 'boar') {
      // 野猪：锁定 → 地面红条预警 → 直线冲锋 → 撞空后眩晕（受到的伤害 ×1.5）
      if (e.state === 1) {
        e.st -= dt;
        if (e.tele) {
          this.updateTele(e);
          e.tele.visible = true;
          (e.tele.material as THREE.MeshBasicMaterial).opacity = 0.28 + 0.22 * Math.sin(this.time * 26);
        }
        e.flash = Math.max(e.flash, 0.3);
        if (e.st <= 0) { e.state = 2; e.st = 1.0; }
        return 0;
      }
      if (e.state === 2) {
        e.st -= dt;
        if (e.tele) e.tele.visible = false;
        if (e.st <= 0) {
          e.state = 3;
          e.st = 1.3;
          this.fx.burst(this.world(e.dir, 1.2, _sp), 0xe8dcc0, 12, 6, 0.4, 0.5);
        }
        return 5.2;
      }
      if (e.state === 3) {
        e.st -= dt;
        e.squash = Math.max(e.squash, 0.3);
        if (e.st <= 0) { e.state = 0; e.cd = 2.8 + Math.random() * 1.5; }
        return 0;
      }
      if (e.cd <= 0 && d < 20 && d > 6) { e.state = 1; e.st = 0.95; return 0; }
      return 1;
    }
    return 1;
  }

  private addPool(dir: THREE.Vector3) {
    if (this.pools.length >= 30) this.removePool(0);
    // 毒圈逐顶点贴合地形，不会被坡地顶进去或悬空
    const tan = randomTangent(dir, new THREE.Vector3());
    const baseH = this.planet.heightAt(dir);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xb44cff, transparent: true, opacity: 0.6, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const mesh = new THREE.Mesh(new Drape(this.planet, dir, tan, baseH).disc(2.6, 0.2, 28, 5), mat);
    mesh.position.copy(dir).multiplyScalar(R + baseH);
    orient(mesh, dir, tan);
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.pools.push({ dir: dir.clone(), life: 3.6, r: 2.6, mesh });
    this.fx.burst(this.world(dir, 0.5, _sp), 0xc77dff, 6, 4, 0.3, 0.4);
  }

  private removePool(i: number) {
    const q = this.pools[i];
    this.scene.remove(q.mesh);
    q.mesh.geometry.dispose();
    (q.mesh.material as THREE.Material).dispose();
    this.pools.splice(i, 1);
  }

  /** 野猪冲锋预警：每帧按当前朝向把红条贴到地形上 */
  private updateTele(e: Enemy) {
    if (!e.tele) return;
    e.tele.geometry.dispose();
    e.tele.geometry = new Drape(this.planet, e.dir, e.tan, Math.max(e.gh, -0.15), e.group.scale.x).strip(3.2, 18, 3.1, 0.22);
  }

  /** 毒圈：持续掉血，提醒玩家别站在原地 */
  private poolStep(dt: number) {
    const p = this.p;
    let inPool = false;
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const q = this.pools[i];
      q.life -= dt;
      if (q.life <= 0) {
        this.removePool(i);
        continue;
      }
      const k = Math.min(1, q.life / 0.8, (3.6 - q.life) / 0.25);
      q.mesh.scale.set(0.8 + 0.2 * k, 1, 0.8 + 0.2 * k);
      (q.mesh.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.42 * k;
      if (dist(q.dir, p.dir) < q.r) inPool = true;
    }
    if (inPool && this.invuln <= 0) {
      this.hp -= 7 * dt;
      this.poisonT -= dt;
      if (this.poisonT <= 0) {
        this.poisonT = 0.25;
        this.fx.burst(this.world(p.dir, 2, _sp), 0xc77dff, 3, 3, 0.25, 0.4);
      }
      if (this.hp <= 0 && this.state === 'play') this.die();
    }
  }

  private spit(e: Enemy, tan: THREE.Vector3, dmg: number, pool = false) {
    if (this.spits.length > 120) return;
    const s: Spit = { dir: e.dir.clone(), tan: tan.clone(), life: 2.8, dmg, pool };
    rotateAlong(s.dir, s.tan, (e.radius + 0.6) / R);
    this.spits.push(s);
    sfx.shoot();
  }

  private spitStep(dt: number) {
    const p = this.p;
    this.spool.begin();
    for (let i = this.spits.length - 1; i >= 0; i--) {
      const s = this.spits[i];
      rotateAlong(s.dir, s.tan, (15 * dt) / R);
      s.life -= dt;
      let gone = s.life <= 0;
      if (!gone && this.invuln <= 0 && dist(s.dir, p.dir) < 1.5 && !(!p.grounded && p.height - this.planet.heightAt(p.dir) > 1.3)) {
        this.fx.burst(this.world(s.dir, 1.6, _sp), 0xc77dff, 8, 6, 0.3, 0.4);
        this.hurt(s.dmg);
        gone = true;
      }
      if (gone) {
        if (s.pool) this.addPool(s.dir);
        this.spits[i] = this.spits[this.spits.length - 1];
        this.spits.pop();
        continue;
      }
      this.spool.push(this.world(s.dir, 1.6), 0.62 + Math.sin(this.time * 18 + i) * 0.08, 0xc77dff);
    }
    this.spool.end();
  }

  // ── 敌人移动
  private enemyStep(dt: number) {
    const list = this.enemies;
    for (const e of list) {
      const mv = this.ai(e, dt);
      rotateAlong(e.dir, e.tan, (mv * (e.flash > 0.5 && e.state === 0 ? e.speed * 0.5 : e.speed) * this.slowOf(e) * (e.wet && e.state !== 2 ? 0.6 : 1) * dt) / R);
      if (e.knock > 0.05) {
        rotateAlong(e.dir, e.tan, (-e.knock * dt) / R);
        e.knock *= Math.exp(-8 * dt);
      }
      e.orbCd -= dt;
    }
    // 互相挤开，避免叠成一坨
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const minD = (a.radius + b.radius) * 0.7;
        const d = dist(a.dir, b.dir);
        if (d >= minD || d < 1e-4) continue;
        _t.subVectors(a.dir, b.dir).normalize();
        const push = (minD - d) / 2 / R;
        a.dir.addScaledVector(_t, push);
        b.dir.addScaledVector(_t, -push);
      }
    }
    for (const e of list) this.syncEnemy(e, dt);
  }

  private syncEnemy(e: Enemy, dt: number) {
    e.dir.normalize();
    e.tan.addScaledVector(e.dir, -e.tan.dot(e.dir)).normalize();
    const gh = this.planet.heightAt(e.dir);
    e.gh = gh;
    e.wet = this.planet.lastFall > 0.3 || gh < 0.15;
    e.group.position.copy(e.dir).multiplyScalar(R + Math.max(gh, -0.15));
    orient(e.group, e.dir, e.tan);

    e.phase += dt * (e.kind === 'moth' ? 14 : 9);
    e.squash = Math.max(0, e.squash - dt * 7);
    // 受击挤压：瞬间压扁再弹回
    const sq = e.squash * 0.35;
    e.inner.scale.set(1 + sq, 1 + Math.sin(e.phase) * 0.07 - sq, 1 + sq);
    // 迈步：对角腿交替摆动，原地不动（击退/前摇）时回正
    if (e.legs.length) {
      const moving = e.state === 0 || e.state === 2 ? 1 : 0;
      const sw = Math.sin(e.phase * 1.9) * 0.75 * moving;
      for (let i = 0; i < e.legs.length; i++) e.legs[i].rotation.x = (i % 2 ? -1 : 1) * sw;
    }
    if (e.kind === 'moth') {
      e.inner.position.y = 0.8 + Math.sin(e.phase * 0.5) * 0.3;
      e.wings[0].rotation.z = -Math.sin(e.phase * 2) * 0.75;
      e.wings[1].rotation.z = Math.sin(e.phase * 2) * 0.75;
    } else {
      e.inner.position.y = Math.abs(Math.sin(e.phase * 0.5)) * 0.35;
    }
    e.flash = Math.max(0, e.flash - dt * 6);
    setGlow(e, e.flash * 0.9);
    if (e.elite && e.flash <= 0) setGlow(e, 'elite');
  }

  // ── 自动瞄准 + 开火
  private fireStep(dt: number) {
    const p = this.p;
    this.fireCd -= dt;
    let target: Enemy | null = null;
    let best = (this.weapon === 'shotgun' ? 15 : this.weapon === 'bomb' ? 26 : 24) * this.rangeMul;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = dist(e.dir, p.dir);
      if (d < best) { best = d; target = e; }
    }
    if (!target || !tangentToward(p.dir, target.dir, this.aimT)) {
      p.aim = null;
      return;
    }
    p.aim = this.aimT;
    if (this.fireCd > 0) return;
    // 角色还没转向目标时先不开火，避免子弹和枪口方向对不上
    if (p.face.dot(this.aimT) < 0.75) return;
    const wp = this.weapon;
    this.fireCd = this.s.interval * (wp === 'shotgun' ? 1.7 : wp === 'bomb' ? 2.1 : 1) * (this.ultT > 0 ? 0.5 : 1);

    // 三种武器：单发穿透 / 五连喷射 / 抛物线炸弹
    const n = wp === 'shotgun' ? 5 + (this.s.bullets - 1) * 2 : this.s.bullets;
    for (let i = 0; i < n && this.bullets.length < 220; i++) {
      const mid = (i - (n - 1) / 2);
      const b: Bullet = {
        dir: p.dir.clone(), tan: this.aimT.clone(), life: 0.52 * this.rangeMul, dmg: this.dmg,
        crit: Math.random() < this.s.crit, pierce: this.s.pierce, hit: new Set(), dead: false, kind: 0, life0: 0.5,
      };
      let off = mid * 0.15;
      if (wp === 'shotgun') {
        b.life = 0.3 * this.rangeMul;
        b.dmg = this.dmg * 0.55;
        b.pierce = 0;
        off = mid * 0.075 + (Math.random() - 0.5) * 0.03;
      } else if (wp === 'bomb') {
        b.kind = 1;
        b.life = b.life0 = Math.max(0.1, Math.min(1.3, (best - 1.4 + mid * 1.8) / BOMB_SPEED));
        b.dmg = this.dmg * 2.4;
        off = mid * 0.12;
      }
      if (off) b.tan.applyQuaternion(_q.setFromAxisAngle(b.dir, off));
      rotateAlong(b.dir, b.tan, 1.4 / R);
      this.bullets.push(b);
    }
    // 枪口火光 + 后坐
    p.kick();
    this.shake = Math.max(this.shake, 0.04);
    p.muzzleWorld(_sp);
    this.fx.burst(_sp, 0xffd27a, 4, 7, 0.26, 0.14);
    sfx.shoot();
  }

  private bulletStep(dt: number) {
    this.bpool.begin();
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];

      if (this.s.homing > 0 && b.kind === 0) {
        let near: Enemy | null = null;
        let nd = 13;
        for (const e of this.enemies) {
          if (e.hp <= 0 || b.hit.has(e)) continue;
          const d = dist(b.dir, e.dir);
          if (d < nd) { nd = d; near = e; }
        }
        if (near && tangentToward(b.dir, near.dir, _t) && b.tan.dot(_t) > 0.15) {
          b.tan.lerp(_t, Math.min(1, dt * (3 + this.s.homing * 3)));
          b.tan.addScaledVector(b.dir, -b.tan.dot(b.dir)).normalize();
        }
      }

      rotateAlong(b.dir, b.tan, ((b.kind === 1 ? BOMB_SPEED : BULLET_SPEED) * dt) / R);
      b.life -= dt;
      if (b.kind === 1) {
        if (b.life <= 0) { this.blast(b); b.dead = true; }
      } else if (b.life > 0) {
        for (const e of this.enemies) {
          if (e.hp <= 0 || b.hit.has(e) || dist(b.dir, e.dir) > e.radius + 1.25) continue;
          this.damage(e, b.dmg, b.crit);
          b.hit.add(e);
          this.explode(b);
          if (b.pierce-- <= 0) { b.dead = true; break; }
        }
      }
      if (b.dead || b.life <= 0) {
        this.bullets[i] = this.bullets[this.bullets.length - 1];
        this.bullets.pop();
        continue;
      }
      if (b.kind === 1) {
        const prog = 1 - b.life / b.life0;
        this.bpool.push(this.world(b.dir, 1.9 + Math.sin(prog * Math.PI) * 4.2, _sp), 0.95, 0x5fc95a);
        this.bpool.push(_sp, 0.5, 0xe8452c);
        continue;
      }
      const sz = b.crit ? 0.62 : 0.46;
      const col = b.crit ? 0xffd54a : 0xff5a3c;
      this.bpool.push(this.world(b.dir, 1.9), sz, col);
      // 拖尾：沿来路倒退两个渐小的点
      for (let k = 1; k <= 2; k++) {
        _t.copy(b.dir);
        _w2.copy(b.tan);
        rotateAlong(_t, _w2, (-k * 0.9) / R);
        this.bpool.push(this.world(_t, 1.9, _sp), sz * (1 - k * 0.28), b.crit ? 0xffe9a0 : 0xff9a7a);
      }
    }
    this.bpool.end();
  }

  /** 炸弹落地：范围爆炸 */
  private blast(b: Bullet) {
    const rad = 4.4 + this.s.splash * 0.9;
    this.world(b.dir, 0.8, _sp);
    this.fx.burst(_sp, 0xff9a4a, 24, 12, 0.45, 0.6);
    this.fx.burst(_sp, 0x5fc95a, 12, 8, 0.35, 0.5);
    this.fx.ring(_sp, 0xffb870, 24, rad * 2.6, 0.28, 0.4);
    this.shake = Math.max(this.shake, 0.3);
    sfx.nova();
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(b.dir, e.dir) > rad + e.radius) continue;
      this.damage(e, b.dmg, b.crit);
      e.knock = Math.max(e.knock, e.kind === 'boss' ? 1 : 9);
    }
  }

  private explode(b: Bullet) {
    // 基础自带小范围溅射（打成团的怪很爽）；「溅射果汁」升级让范围和伤害继续变大
    const sp = this.s.splash;
    const rad = (sp > 0 ? 2.4 : 1.8) + sp * 0.8;
    this.world(b.dir, 1.5, _sp);
    this.fx.burst(_sp, 0xff9a4a, sp > 0 ? 12 : 5, 10, 0.3, 0.4);
    if (sp > 0) this.fx.ring(_sp, 0xffb870, 14, rad * 3.2, 0.24, 0.3);
    for (const e of this.enemies) {
      if (e.hp <= 0 || b.hit.has(e)) continue;
      if (dist(b.dir, e.dir) < rad + e.radius) this.damage(e, b.dmg * (sp > 0 ? 0.5 : 0.4), false);
    }
  }

  private damage(e: Enemy, base: number, crit: boolean) {
    let dmg = crit ? base * 2 : base;
    if (e.kind === 'boar' && e.state === 3) dmg *= 1.5;
    e.hp -= dmg;
    e.flash = 1;
    e.squash = 1;
    e.knock = e.kind === 'boss' ? 0.4 : e.elite ? 2 : e.kind === 'beetle' ? 3.5 : 8;
    this.combo++;
    this.comboT = 2.2;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.addFury(0.12);
    this.world(e.dir, 1.4 * (e.group.scale.y), _sp);
    this.fx.burst(_sp, crit ? 0xffd54a : 0xffffff, crit ? 12 : 6, crit ? 11 : 8, crit ? 0.34 : 0.28, 0.4);
    this.fx.burst(_sp, 0xffffff, 1, 0, crit ? 2.2 : 1.3, 0.09);
    this.floatNum(_sp, dmg, crit);
    sfx.hit(this.combo, crit);
    // 每一下命中都有一点冻结和镜头抖动；暴击更重
    this.shake = Math.max(this.shake, crit ? 0.3 : 0.07);
    this.hitStop = Math.max(this.hitStop, crit ? 0.06 : 0.016);
    this.kick = Math.max(this.kick, crit ? 0.55 : 0.14);
  }

  /** 屏幕上的飘字伤害 */
  private floatNum(pos: THREE.Vector3, v: number, crit: boolean) {
    if (this.dmgNums > 26) return;
    _w2.copy(pos).project(this.camera);
    if (_w2.z > 1 || Math.abs(_w2.x) > 1.1 || Math.abs(_w2.y) > 1.1) return;
    const el = document.createElement('div');
    el.className = 'dmg' + (crit ? ' crit' : '');
    el.textContent = String(Math.max(1, Math.round(v)));
    el.style.left = ((_w2.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 24) + 'px';
    el.style.top = ((-_w2.y * 0.5 + 0.5) * window.innerHeight - 10) + 'px';
    this.elFloat.appendChild(el);
    this.dmgNums++;
    setTimeout(() => { el.remove(); this.dmgNums--; }, 650);
  }

  // ── 环绕西瓜
  private orbStep(dt: number) {
    this.opool.begin();
    const n = this.s.orbs;
    if (n > 0) {
      const p = this.p;
      this.orbAngle += dt * 2.8;
      const e2 = new THREE.Vector3().crossVectors(p.dir, p.heading);
      for (let i = 0; i < n; i++) {
        const a = this.orbAngle + (i * Math.PI * 2) / n;
        const od = p.dir.clone()
          .addScaledVector(p.heading, (Math.cos(a) * 3.3) / R)
          .addScaledVector(e2, (Math.sin(a) * 3.3) / R)
          .normalize();
        this.opool.push(_w.copy(od).multiplyScalar(R + p.height + 1.7), 0.7, 0x5fc95a);
        for (const e of this.enemies) {
          if (e.hp > 0 && e.orbCd <= 0 && dist(od, e.dir) < 1.3 + e.radius) {
            this.damage(e, this.dmg * 1.2, false);
            e.orbCd = 0.4;
          }
        }
      }
    }
    this.opool.end();
  }

  // ───────────────────────── 大招：星陨风暴 ─────────────────────────
  /** 怒气充能：连击越高充得越快（≥10 ×1.5，≥25 ×2，≥50 ×2.5） */
  private addFury(v: number) {
    if (this.ultT > 0 || this.fury >= 100) return;
    const m = this.combo >= 50 ? 2.5 : this.combo >= 25 ? 2 : this.combo >= 10 ? 1.5 : 1;
    const before = this.fury;
    this.fury = Math.min(100, this.fury + v * m * 0.7);
    if (before < 100 && this.fury >= 100) {
      sfx.ultReady();
      this.toast('大招就绪！ 按 X 释放星陨风暴', '#c8861a');
    }
  }

  private tryUlt() {
    if (this.state !== 'play' || this.fury < 100 || this.ultT > 0) return;
    const p = this.p;
    this.fury = 0;
    this.ultT = 4.5;
    this.ultStrikeT = 0.2;
    this.ultCount++;
    // 连击越高，陨石越痛：最多 ×2.5
    this.ultMult = 1 + Math.min(1.5, this.combo / 40);
    this.invuln = Math.max(this.invuln, 4.5);
    this.hitStop = Math.max(this.hitStop, 0.22);
    this.shake = 1;
    sfx.ult();
    this.elFlash.classList.remove('on');
    void this.elFlash.offsetWidth;
    this.elFlash.classList.add('on');
    this.toast(`星陨风暴！ 陨石伤害 ×${this.ultMult.toFixed(1)}`, '#d8761a');
    // 开场冲击波：把周围敌人整个掀飞
    this.world(p.dir, 0.4, _sp);
    this.fx.ring(_sp, 0xfff0a0, 40, 34, 0.5, 0.8);
    this.fx.ring(_sp, 0xffa030, 30, 22, 0.4, 0.7);
    this.fx.ring(_sp, 0xffffff, 24, 14, 0.3, 0.5);
    this.fx.burst(this.world(p.dir, 2.2, _w2), 0xffd54a, 60, 16, 0.5, 1);
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > 16 + e.radius) continue;
      this.damage(e, this.dmg * 3 * this.ultMult, true);
      e.knock = e.kind === 'boss' ? 2 : 34;
    }
  }

  private ultStep(dt: number) {
    const p = this.p;
    // 陨石飞行与落地
    this.mpool.begin();
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      if (k >= 1) {
        this.meteorHit(m.hit);
        this.meteors[i] = this.meteors[this.meteors.length - 1];
        this.meteors.pop();
        continue;
      }
      // 从高空斜着砸下来：火球头 + 沿来路向上拖出的渐小渐暗的火焰尾迹
      const gh = Math.max(this.planet.heightAt(m.hit), -0.1);
      const at = (kk: number, out: THREE.Vector3) => {
        const hh = (1 - kk) * (1 - kk) * 46;
        return out.copy(m.hit).multiplyScalar(R + gh + 0.6 + hh).addScaledVector(m.lean, (1 - kk) * 18);
      };
      at(k, _w);
      this.mpool.push(_w, 1.0, 0xffa030);
      this.mpool.push(_w, 0.62, 0xfff6c8);
      const tail = [0xff8a24, 0xff7020, 0xf0581c, 0xd8441a, 0xb83818, 0x8a2c16];
      for (let j = 0; j < tail.length; j++) {
        const kk = k - (j + 1) * 0.045;
        if (kk < 0) break;
        this.mpool.push(at(kk, _sp), 0.92 - j * 0.12, tail[j]);
      }
      if (Math.random() < 0.8) this.fx.burst(_w, Math.random() < 0.5 ? 0xff7a1a : 0xffd070, 1, 2, 0.4, 0.35);
    }
    this.mpool.end();

    if (this.ultT <= 0) return;
    this.ultT -= dt;
    this.invuln = Math.max(this.invuln, 0.1);
    // 主角身上的金色光环
    if (Math.random() < 0.6) this.fx.burst(this.world(p.dir, 0.4, _sp), Math.random() < 0.5 ? 0xffd54a : 0xff9a3a, 1, 5, 0.3, 0.6);

    this.ultStrikeT -= dt;
    while (this.ultStrikeT <= 0 && this.ultT > 0.3) {
      this.ultStrikeT += 0.085;
      this.callMeteor();
    }
    if (this.ultT <= 0) {
      this.toast('大招结束', '#7a7f9a');
      this.world(p.dir, 0.4, _sp);
      this.fx.ring(_sp, 0xffd54a, 20, 12, 0.25, 0.5);
    }
  }

  /** 随机挑一个敌人（没有就挑玩家附近的随机点）砸一颗陨石 */
  private callMeteor() {
    if (this.meteors.length > 70) return;
    const p = this.p;
    let target: Enemy | null = null;
    let n = 0;
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > 32) continue;
      n++;
      if (Math.random() < 1 / n) target = e;
    }
    const hit = new THREE.Vector3();
    if (target) {
      hit.copy(target.dir);
      rotateAlong(hit, randomTangent(hit, _t), (Math.random() * 1.6) / R);
    } else {
      randomTangent(p.dir, _t);
      hit.copy(p.dir);
      rotateAlong(hit, _t, (4 + Math.random() * 10) / R);
    }
    const lean = randomTangent(hit, new THREE.Vector3());
    this.meteors.push({ dir: hit.clone(), t: 0, dur: 0.42, hit, lean });
  }

  private meteorHit(d: THREE.Vector3) {
    const rad = 3.6;
    this.world(d, 0.5, _sp);
    this.fx.burst(_sp, 0xff9a2a, 16, 12, 0.5, 0.6);
    this.fx.burst(_sp, 0xffe9a0, 8, 7, 0.35, 0.4);
    this.fx.ring(_sp, 0xffb040, 16, rad * 3, 0.26, 0.4);
    this.shake = Math.max(this.shake, 0.25);
    if (this.meteorSfx++ % 3 === 0) sfx.nova();
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(d, e.dir) > rad + e.radius) continue;
      this.damage(e, this.dmg * 2.2 * this.ultMult, Math.random() < 0.4);
      e.knock = Math.max(e.knock, e.kind === 'boss' ? 1 : 12);
    }
  }
  private meteorSfx = 0;

  private comboHud() {
    const c = this.combo;
    const el = this.elCombo;
    if (c < 5) {
      el.classList.remove('on');
      return;
    }
    el.classList.add('on');
    // 称号随连击升级：连击 → 狂热 → 疯狂 → 无双
    const tier = c >= 50 ? 3 : c >= 25 ? 2 : c >= 10 ? 1 : 0;
    if (tier !== this.lastTier) {
      this.lastTier = tier;
      el.dataset.tier = String(tier);
      this.elCTier.textContent = ['连击', '狂热', '疯狂', '无双'][tier];
      if (tier > 0) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    }
    this.elCNum.textContent = String(c);
    this.elCBar.style.width = Math.max(0, Math.min(1, this.comboT / 2.2)) * 100 + '%';
  }

  private ultHud() {
    const el = this.elUlt;
    const ready = this.fury >= 100 && this.ultT <= 0;
    el.style.setProperty('--p', String(this.ultT > 0 ? (this.ultT / 4.5) * 100 : this.fury));
    el.classList.toggle('ready', ready);
    el.classList.toggle('active', this.ultT > 0);
  }

  // ── 大地震击（升级项）
  private novaStep(dt: number) {
    if (this.s.nova <= 0) return;
    this.novaCd -= dt;
    if (this.novaCd > 0) return;
    this.novaCd = 6;
    this.shockwave(7 + this.s.nova * 1.6, this.dmg * (1.5 + this.s.nova * 0.5), 20);
  }

  private shockwave(rad: number, dmg: number, knock: number) {
    const p = this.p;
    this.world(p.dir, 0.4, _sp);
    this.fx.ring(_sp, 0xffe08a, 28, rad * 2.2, 0.4, 0.45);
    this.fx.ring(_sp, 0xffffff, 20, rad * 1.5, 0.3, 0.35);
    this.fx.burst(_sp, 0xcaa066, 16, 9, 0.4, 0.6);
    this.shake = Math.max(this.shake, 0.7);
    sfx.nova();
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > rad + e.radius) continue;
      this.damage(e, dmg, false);
      e.knock = e.kind === 'boss' ? knock * 0.1 : e.elite ? knock * 0.4 : knock;
    }
  }

  // ── 击杀结算
  private reap() {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hp > 0) continue;
      const big = e.elite || e.kind === 'boss';
      const isBoss = e.kind === 'boss';
      this.kills++;
      this.addFury(isBoss ? 45 : e.elite ? 12 : e.kind === 'beetle' || e.kind === 'boar' ? 3.2 : 2);
      this.world(e.dir, 1.2, _sp);
      const col = KINDS[e.kind].color;
      // 击杀：彩色碎块四散 + 白色闪光团 + 冲击环，比命中重得多
      this.fx.burst(_sp, col, isBoss ? 90 : e.elite ? 50 : 24, big ? 16 : 12, big ? 0.7 : 0.55, 0.85);
      this.fx.burst(_sp, 0xffffff, 10, 9, 0.32, 0.4);
      this.fx.burst(_sp, 0xffffff, 1, 0, big ? 5 : 3, 0.16);
      this.fx.burst(_sp, 0xffe08a, 1, 0, big ? 3.4 : 2, 0.24);
      this.fx.ring(_sp, col, isBoss ? 40 : e.elite ? 28 : 16, isBoss ? 24 : e.elite ? 18 : 12, 0.28, 0.4);
      this.shake = Math.max(this.shake, isBoss ? 1.2 : e.elite ? 0.9 : 0.24);
      this.hitStop = Math.max(this.hitStop, isBoss ? 0.34 : e.elite ? 0.17 : 0.055);
      this.kick = Math.max(this.kick, isBoss ? 2 : e.elite ? 1.4 : 0.7);
      sfx.kill(this.combo);
      this.killFeedback(big);
      const n = isBoss ? 12 : e.elite ? 5 : 1;
      for (let k = 0; k < n; k++) this.dropGem(e.dir, big ? e.xp / n : e.xp, false);
      if (big || Math.random() < 0.06) this.dropGem(e.dir, 0, true);
      if (isBoss) {
        this.bossKills++;
        this.boss = null;
        this.spits.length = 0;
        this.spawnChest(e.dir);
        this.toast('Boss 被击败了！ 宝箱掉落', '#d8a91a');
        sfx.levelup();
      }
      if (this.s.vamp > 0 && Math.random() < 0.12) {
        this.hp = Math.min(this.s.maxHp, this.hp + 4 * this.s.vamp);
        this.fx.burst(this.world(this.p.dir, 2.6, _w2), 0xff5d73, 4, 5, 0.22, 0.4);
      }
      // 不立刻消失：缩小旋转、全身泛白，约 0.35 秒后溶解
      setGlow(e, 1);
      this.dying.push({ e, t: 0, bs: e.group.scale.x, v: isBoss ? 5 : e.elite ? 11 : 20 });
      this.enemies[i] = this.enemies[this.enemies.length - 1];
      this.enemies.pop();
    }
  }

  /** 连杀横幅 + 精英/Boss 击杀时的全屏白闪 */
  private killFeedback(big: boolean) {
    this.streak++;
    this.streakT = 1.15;
    const n = this.streak;
    if (big) {
      this.elKFlash.classList.remove('on');
      void this.elKFlash.offsetWidth;
      this.elKFlash.classList.add('on');
    }
    if (n >= 2) {
      const names = ['', '', '双杀', '三杀', '四杀', '五杀', '六杀'];
      const el = this.elKillBanner;
      el.textContent = n < names.length ? names[n] : `${n} 连杀`;
      el.dataset.t = String(Math.min(4, n - 2));
      el.classList.remove('on');
      void el.offsetWidth;
      el.classList.add('on');
      sfx.streak(n);
    }
  }

  private dyingStep(dt: number) {
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      d.t += dt;
      const DUR = 0.55;
      // 被打飞：沿远离玩家的方向滑出、抛起、向后翻滚；最后 40% 才缩小消失
      const slide = d.v * Math.exp(-3.4 * d.t);
      rotateAlong(d.e.dir, d.e.tan, (-slide * dt) / R);
      d.e.dir.normalize();
      const gh = Math.max(this.planet.heightAt(d.e.dir), -0.15);
      d.e.group.position.copy(d.e.dir).multiplyScalar(R + gh);
      orient(d.e.group, d.e.dir, d.e.tan);
      d.e.inner.position.y = Math.max(0, 6.5 * d.t - 17 * d.t * d.t) * (d.bs > 2 ? 0.4 : 1);
      d.e.inner.rotation.x -= dt * (d.bs > 2 ? 4 : 15);
      d.e.inner.rotation.z += dt * 5;
      const k = Math.max(0, Math.min(1, (DUR - d.t) / (DUR * 0.4)));
      d.e.group.scale.setScalar(d.bs * k);
      setGlow(d.e, 0.35 + k * 0.65);
      if (d.t >= DUR) {
        this.scene.remove(d.e.group);
        d.e.mats.forEach((m) => m.dispose());
        d.e.tele?.geometry.dispose();
        this.dying[i] = this.dying[this.dying.length - 1];
        this.dying.pop();
      }
    }
  }

  // ── 补给宝箱：鼓励离开安全区探索
  private chestStep(dt: number) {
    const p = this.p;
    this.chestCd -= dt;
    if (this.chestCd <= 0 && this.chests.length < 1) {
      this.chestCd = 40;
      this.spawnChest();
    }
    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i];
      c.t += dt;
      c.life -= dt;
      const pop = Math.min(1, c.t * 3);
      c.group.scale.setScalar(0.2 + 0.8 * pop + Math.sin(pop * Math.PI) * 0.15);
      c.lid.rotation.x = -Math.abs(Math.sin(c.t * 2)) * 0.12;
      c.badge.position.y = 28.5 + Math.sin(c.t * 3) * 0.8;
      // 不停地向上冒金色光点，像在招手
      c.sparkT -= dt;
      if (c.sparkT <= 0) {
        c.sparkT = 0.12;
        this.world(c.dir, 1.5 + Math.random() * 1.5, _sp);
        this.fx.burst(_sp, Math.random() < 0.5 ? 0xffd54a : 0xfff2b0, 1, 3.5, 0.3, 0.9);
      }
      c.group.visible = c.life > 8 || Math.floor(c.t * 6) % 2 === 0;
      if (dist(c.dir, p.dir) < 3) {
        this.openChest(c);
        this.removeChest(i);
      } else if (c.life <= 0) {
        this.removeChest(i);
      }
    }
  }

  private spawnChest(at?: THREE.Vector3) {
    const dir = new THREE.Vector3();
    const tan = new THREE.Vector3();
    let ok = false;
    if (at) {
      dir.copy(at);
      randomTangent(dir, tan);
      rotateAlong(dir, tan, 3.5 / R);
      ok = this.planet.heightAt(dir) > -0.1;
      if (!ok) dir.copy(at);
      ok = true;
    } else {
      for (let i = 0; i < 12 && !ok; i++) {
        randomTangent(this.p.dir, tan);
        dir.copy(this.p.dir);
        rotateAlong(dir, tan, (17 + Math.random() * 10) / R);
        ok = this.planet.heightAt(dir) > 0.3;
      }
    }
    if (!ok) return;

    const group = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0xb5793a, flatShading: true });
    const gold = new THREE.MeshLambertMaterial({ color: 0xffd54a, flatShading: true, emissive: 0x553a00 });
    const ink = new THREE.MeshBasicMaterial({ color: 0x1b1b2a, side: THREE.BackSide });
    const mk = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.y = y;
      const o = new THREE.Mesh(geo, ink);
      o.scale.setScalar(1.06);
      mesh.add(o);
      parent.add(mesh);
      return mesh;
    };
    mk(new THREE.BoxGeometry(2.4, 1.3, 1.6), wood, 0.65, group);
    mk(new THREE.BoxGeometry(2.5, 0.2, 1.7), gold, 0.35, group);
    const lid = new THREE.Group();
    lid.position.set(0, 1.3, 0.8);
    const top = mk(new THREE.CylinderGeometry(0.8, 0.8, 2.4, 8, 1, false, 0, Math.PI), wood, 0, lid);
    top.rotation.z = Math.PI / 2;
    top.position.z = -0.8;
    group.add(lid);
    mk(new THREE.BoxGeometry(0.4, 0.5, 0.2), gold, 1.1, group).position.z = -0.85;
    // 宝箱本体放大 1.5 倍，远看也是醒目的一团；加上金色信标
    const inner = new THREE.Group();
    while (group.children.length) inner.add(group.children[0]);
    inner.scale.setScalar(1.5);
    group.add(inner);
    const bc = makeBeacon(0xffd54a, '#d8a91a', '宝', 26);
    group.add(bc.group);
    group.add(blobShadow(2.6));

    group.position.copy(dir).multiplyScalar(R + this.planet.heightAt(dir) - 0.05);
    orient(group, dir, tan);
    this.scene.add(group);
    this.world(dir, 2, _sp);
    this.fx.ring(_sp, 0xffd54a, 22, 12, 0.26, 0.5);
    if (!at) {
      sfx.spawn();
      this.toast('补给宝箱出现了！ 看金色光柱', '#b8861a');
    }

    const arrow = document.createElement('div');
    arrow.className = 'tarrow';
    arrow.style.background = '#d8a91a';
    arrow.innerHTML = '<i>宝</i><b></b>';
    this.elFloat.appendChild(arrow);
    this.chests.push({ dir, group, lid, t: 0, life: 45, arrow, badge: bc.badge, sparkT: 0 });
  }

  private removeChest(i: number) {
    const c = this.chests[i];
    this.scene.remove(c.group);
    c.arrow.remove();
    this.chests.splice(i, 1);
  }

  private openChest(c: Chest) {
    this.world(c.dir, 2, _sp);
    this.fx.burst(_sp, 0xffd54a, 36, 13, 0.4, 0.9);
    this.fx.ring(_sp, 0xffe9a0, 24, 14, 0.3, 0.6);
    this.shake = Math.max(this.shake, 0.4);
    sfx.totem();
    const r = Math.random();
    if (r < 0.4) {
      this.toast('宝箱：免费强化！', '#d8a91a');
      this.queue.push('宝箱奖励');
      this.showNext();
    } else if (r < 0.7) {
      this.toast('宝箱：经验大礼包', '#2f9d86');
      for (let k = 0; k < 6; k++) this.dropGem(c.dir, this.need * 0.18, false);
    } else {
      this.toast('宝箱：生命回复 50%', '#d8456a');
      this.hp = Math.min(this.s.maxHp, this.hp + this.s.maxHp * 0.5);
      sfx.heal();
    }
  }

  private dropGem(dir: THREE.Vector3, val: number, heart: boolean) {
    if (this.gems.length >= 300) {
      if (!heart) this.addXp(val);
      return;
    }
    const d = dir.clone();
    rotateAlong(d, randomTangent(d, _t), (0.3 + Math.random() * 1.2) / R);
    // 按价值分档：小青绿 / 中蓝 / 大紫 / 巨金；爱心固定粉红
    const col = heart ? 0xff5d73 : val < 2 ? 0x4fe3c1 : val < 4 ? 0x4aa8ff : val < 8 ? 0xb06bff : 0xffcf4a;
    this.gems.push({ dir: d, h: Math.max(this.planet.heightAt(d), -0.1), heart, val, phase: Math.random() * 6, fly: false, age: 0, col });
  }

  private gemStep(dt: number) {
    const p = this.p;
    const pick = 5 * this.s.pick;
    this.gpool.begin();
    this.heartPool.begin();
    this.glowPool.begin();
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      const d = dist(g.dir, p.dir);
      if (!g.fly && d < pick) g.fly = true;
      if (g.fly) {
        if (d < 1.6) {
          if (g.heart) {
            this.hp = Math.min(this.s.maxHp, this.hp + 18);
            this.fx.burst(this.world(p.dir, 2.5, _w2), 0xff5d73, 12, 6, 0.3, 0.6);
            sfx.heal();
          } else {
            sfx.gem(this.kills);
            this.addXp(g.val);
            this.xpHitT = this.time;
            this.fx.burst(this.world(p.dir, 2.4, _w2), g.col, 5, 5, 0.18, 0.35);
            this.fx.burst(_w2, 0xffffff, 2, 3, 0.14, 0.25);
          }
          this.gems[i] = this.gems[this.gems.length - 1];
          this.gems.pop();
          continue;
        }
        tangentToward(g.dir, p.dir, _t);
        rotateAlong(g.dir, _t, ((28 + this.s.pick * 5) * dt) / R);
        g.h = Math.max(this.planet.heightAt(g.dir), -0.1);
      }
      g.age += dt;
      // 掉落时先弹起再落下，之后在空中轻轻悬浮、自转
      const pop = Math.min(1, g.age / 0.45);
      const lift = 1.05 + Math.sin(this.time * 3 + g.phase) * 0.18 + Math.sin(pop * Math.PI) * 1.7;
      const grow = Math.min(1, g.age * 5);
      const size = (g.heart ? 0.8 : 0.5 + Math.min(0.42, g.val * 0.06)) * (0.4 + 0.6 * grow);
      _w.copy(g.dir).multiplyScalar(R + g.h + lift);
      if (g.heart) this.heartPool.push(_w, size, g.col, this.time * 1.8 + g.phase);
      else this.gpool.push(_w, size, g.col, this.time * 2.2 + g.phase);
      // 外发光光晕（加色混合，夜里更显眼）+ 随机闪烁
      const tw = 2.0 + Math.sin(this.time * 5 + g.phase * 3) * 0.35;
      this.glowPool.push(_w, size * tw, g.col);
      if (g.fly) {
        // 飞向玩家时拖出一串渐小的光点
        tangentToward(g.dir, p.dir, _t);
        for (let k = 1; k <= 3; k++) {
          _w2.copy(g.dir);
          _col.copy(_t);
          rotateAlong(_w2, _col, (-k * 0.7) / R);
          this.glowPool.push(this.world(_w2, lift, _sp), size * (1.5 - k * 0.38), g.col);
        }
      }
    }
    this.gpool.end();
    this.heartPool.end();
    this.glowPool.end();
  }

  private contactStep() {
    if (this.invuln > 0) return;
    const p = this.p;
    for (const e of this.enemies) {
      if (e.hp <= 0 || dist(e.dir, p.dir) > 0.8 + e.radius * 0.8) continue;
      if (!p.grounded && p.height - this.planet.heightAt(p.dir) > 1.3) return; // 跳起躲避
      this.hurt(e.dmg);
      // 被撞后把贴脸的敌人弹开一点，不会连环吃伤害
      e.knock = 16;
      return;
    }
  }

  private hurt(d: number) {
    this.hp -= d;
    this.invuln = 0.9;
    this.shake = Math.max(this.shake, 0.9);
    this.hitStop = Math.max(this.hitStop, 0.07);
    this.fx.burst(this.world(this.p.dir, 2.5, _w2), 0xff4d4d, 12, 7, 0.3, 0.5);
    sfx.hurt();
    this.elHurt.classList.remove('on');
    void this.elHurt.offsetWidth;
    this.elHurt.classList.add('on');
    if (this.hp <= 0) this.die();
  }

  // ───────────────────────── 成长 ─────────────────────────
  private addXp(v: number) {
    this.xp += v * this.xpMul;
    let up = false;
    while (this.xp >= this.need) {
      this.xp -= this.need;
      this.level++;
      this.queue.push(`升级 Lv ${this.level}`);
      up = true;
    }
    if (up && this.state === 'play') {
      this.world(this.p.dir, 2.5, _sp);
      this.fx.burst(_sp, 0xffe08a, 28, 11, 0.4, 0.9);
      this.fx.ring(_sp, 0xffe08a, 24, 14, 0.3, 0.6);
      sfx.levelup();
      // 游戏不再暂停：升级时放一圈小震击把贴脸的怪推开，再给半秒喘息
      this.invuln = Math.max(this.invuln, 0.5);
      this.shockwave(8, this.dmg * 1.5, 18);
      this.showNext();
    }
  }

  // ── 升级卡队列：不暂停游戏，一次展示一组 3 选 1，选完自动翻出下一组
  private showNext() {
    if (this.picking || this.state !== 'play') return;
    while (this.queue.length) {
      const pool = UPGRADES.filter((u) => (this.counts[u.id] ?? 0) < u.max);
      if (!pool.length) {
        // 所有强化都满级了：折算成回血
        this.queue.shift();
        this.hp = Math.min(this.s.maxHp, this.hp + this.s.maxHp * 0.2);
        continue;
      }
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      this.choices = pool.slice(0, 3);
      this.picking = true;
      this.pickReady = false;
      this.renderPicker();
      return;
    }
    this.elPicker.classList.remove('show');
  }

  private faceHtml(u: Upgrade, real: boolean): string {
    const c = this.counts[u.id] ?? 0;
    const tag = !real ? '· · ·' : c === 0 ? '新获得' : `Lv ${c} → ${c + 1}`;
    return `<i style="background:${u.color}">${u.icon}</i><b>${u.name}</b><small>${real ? u.desc : '　'}</small><em>${tag}</em>`;
  }

  /** 三张卡先快速翻动（像老虎机滚动），再依次定格成真正的三个选项 */
  private renderPicker() {
    window.clearInterval(this.shuffleT);
    const extra = this.queue.length - 1;
    this.elPicker.innerHTML =
      `<div class="pk-head"><b>${this.queue[0]}</b>${extra > 0 ? `<em>还有 ${extra} 次待选</em>` : ''}<span>点击卡片或按 1 / 2 / 3 · 游戏不暂停</span></div><div class="pk-cards">` +
      this.choices.map((_, i) => `<button class="pk shuf fa" data-i="${i}"><span class="pk-key">${i + 1}</span><div class="pk-face"></div></button>`).join('') +
      '</div>';
    const btns = Array.from(this.elPicker.querySelectorAll<HTMLButtonElement>('.pk'));
    btns.forEach((b) => b.addEventListener('click', () => this.choose(Number(b.dataset.i))));
    this.elPicker.classList.add('show');

    const t0 = performance.now();
    const lockAt = [480, 680, 880];
    const locked = [false, false, false];
    let flip = false;
    const tick = () => {
      const now = performance.now() - t0;
      flip = !flip;
      let all = true;
      btns.forEach((b, i) => {
        const face = b.querySelector('.pk-face') as HTMLElement;
        if (locked[i]) return;
        if (now >= lockAt[i]) {
          locked[i] = true;
          face.innerHTML = this.faceHtml(this.choices[i], true);
          b.className = 'pk lock';
          sfx.lock();
        } else {
          all = false;
          face.innerHTML = this.faceHtml(UPGRADES[Math.floor(Math.random() * UPGRADES.length)], false);
          b.className = 'pk shuf ' + (flip ? 'fa' : 'fb');
        }
      });
      if (now < lockAt[2] - 200) sfx.tick();
      if (all) {
        window.clearInterval(this.shuffleT);
        this.pickReady = true;
      }
    };
    tick();
    this.shuffleT = window.setInterval(tick, 70);
  }

  private choose(i: number) {
    if (!this.pickReady || this.state !== 'play') return;
    const u = this.choices[i];
    if (!u) return;
    this.pickReady = false;
    u.apply(this);
    this.counts[u.id] = (this.counts[u.id] ?? 0) + 1;
    this.queue.shift();
    this.world(this.p.dir, 2.4, _sp);
    this.fx.burst(_sp, 0xffffff, 14, 8, 0.3, 0.5);
    sfx.heal();
    // 选中的卡放大飞走，其余淡出；稍后翻出下一组（或收起）
    this.elPicker.querySelectorAll<HTMLButtonElement>('.pk').forEach((b, k) => {
      b.className = 'pk ' + (k === i ? 'chosen' : 'gone');
    });
    window.clearTimeout(this.nextT);
    this.nextT = window.setTimeout(() => {
      this.picking = false;
      this.showNext();
    }, 320);
  }

  private die() {
    this.state = 'dead';
    window.clearInterval(this.shuffleT);
    window.clearTimeout(this.nextT);
    this.pickReady = false;
    this.elPicker.classList.remove('show');
    this.p.aim = null;
    sfx.die();
    const best = Number(load('homeEarthBest') ?? 0);
    const isBest = this.time > best;
    if (isBest) save('homeEarthBest', String(Math.floor(this.time)));
    // 星尘结算：存活越久、击杀越多、击败 Boss 越多，获得越多
    this.lastDust = Math.floor(this.kills / 4 + this.time / 12 + this.bossKills * 25);
    this.meta.dust += this.lastDust;
    save('homeEarthMeta', JSON.stringify(this.meta));
    this.elBoss.classList.remove('on');
    this.renderMenu(true);
  }

  private hud() {
    this.elHp.style.width = Math.max(0, (this.hp / this.s.maxHp) * 100) + '%';
    this.elHpText.textContent = `${Math.ceil(Math.max(0, this.hp))} / ${this.s.maxHp}`;
    this.elXp.style.width = (this.xp / this.need) * 100 + '%';
    this.elXp.classList.toggle('hit', this.time - this.xpHitT < 0.12);
    this.elLv.textContent = 'Lv ' + this.level;
    this.elScore.textContent = `${fmt(this.time)}  ·  击杀 ${this.kills}`;
    this.totemArrows();
    this.radar();
    let html = '';
    for (const k of Object.keys(this.buffs) as TotemKind[]) {
      const v = this.buffs[k];
      if (v <= 0) continue;
      const d = TOTEM_DEF[k];
      html += `<div class="buff" style="--c:${d.css}"><i>${d.icon}</i><b>${d.name}</b><em>${Math.ceil(v)}s</em><u style="width:${Math.round((v / d.dur) * 50) * 2}%"></u></div>`;
    }
    if (html !== this.lastBuffHtml) {
      this.elBuffs.innerHTML = html;
      this.lastBuffHtml = html;
    }
    const cd = this.p.dashCd / (DASH_COOLDOWN * this.p.dashCdMul);
    this.elDashFill.style.height = cd * 100 + '%';
    this.elDash.classList.toggle('ready', cd <= 0);
    const bs = this.boss && this.boss.hp > 0 ? this.boss : null;
    this.elBoss.classList.toggle('on', !!bs);
    if (bs) this.elBossFill.style.width = Math.max(0, (bs.hp / bs.maxHp) * 100) + '%';
    this.comboHud();
    this.ultHud();
  }
}

function fmt(t: number): string {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
