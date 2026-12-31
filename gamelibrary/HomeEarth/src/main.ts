import * as THREE from 'three';
import { Planet, type TerrainEntryId } from './planet/terrain';
import { DayNight } from './planet/daynight';
import { Player } from './player/player';
import { FollowCamera } from './player/camera';
import { Input } from './player/input';
import { Weather } from './weather';
import { Sky } from './sky';
import { PLANET_R } from './planet/terrain';
import { Game, SEASON_NAMES } from './game/game';
import { timeU, zoomU } from './planet/anim';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const infoEl = document.getElementById('info')!;
const fpsEl = document.getElementById('fps')!;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2500);

// 「前往下一星球」留下的一次性交接：新种子 + 新色相 + 难度等级，读完即清，
// 避免普通「再来一局」误继承上一颗星球的进度
const nextSeed = sessionStorage.getItem('homeEarthNextSeed');
const nextTint = sessionStorage.getItem('homeEarthNextTint');
const nextLv = sessionStorage.getItem('homeEarthPlanetLv');
const nextEntry = sessionStorage.getItem('homeEarthNextEntry');
sessionStorage.removeItem('homeEarthNextSeed');
sessionStorage.removeItem('homeEarthNextTint');
sessionStorage.removeItem('homeEarthPlanetLv');
sessionStorage.removeItem('homeEarthNextEntry');
const planetSeed = nextSeed ? Number(nextSeed) : 7;
const planetTint = nextTint ? Number(nextTint) : 0;
const planetLv = nextLv ? Number(nextLv) : 0;
// 地形词条（支柱 E）：首局固定 null（默认大陆教学局），从第 1 次「前往下一星球」起才随机抽
const planetEntry = (nextEntry as TerrainEntryId | null) ?? null;

const planet = new Planet(planetSeed, planetTint, planetEntry);
scene.add(planet.group);

const weather = new Weather(PLANET_R);
(window as any).__weather = weather; // TEMP-DEBUG: 近远景天色衔接验证用，验证后移除
const sky = new Sky();
scene.add(weather.group, sky.group);

const player = new Player(planet);
player.spawn();
scene.add(player.group);

const game = new Game(scene, planet, player, camera, weather, planetLv, planetEntry);
(window as any).__game = game; // TEMP-DEBUG: 敌人骨骼动画回归验证用，验证后移除
const dayNight = new DayNight(scene);
(window as any).__dayNight = dayNight; // TEMP-DEBUG: 怪物染色评估用，验证后移除
const follow = new FollowCamera(camera, planet);
(window as any).__follow = follow; // TEMP-DEBUG: 近远景天色衔接验证用，验证后移除
const input = new Input(canvas);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function setZoom(on: boolean) {
  follow.zoomTarget = on ? 1 : 0;
}

let last = performance.now();
let fpsAcc = 0, fpsN = 0, fpsTimer = 0;
let frames = 0;

function frame(now: number) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;

  input.paused = game.paused;
  if (game.paused) input.yawDelta = 0;
  const mv = input.read(dt);
  if (input.toggleZoom) { input.toggleZoom = false; setZoom(follow.zoomTarget < 0.5); }
  if (input.wheelDelta !== 0) {
    follow.zoomTarget = Math.min(1, Math.max(0, follow.zoomTarget + input.wheelDelta * 0.25));
    input.wheelDelta = 0;
  }
  if (input.yawDelta !== 0) { player.yaw(input.yawDelta); input.yawDelta = 0; }

  if (game.paused) { mv.x = 0; mv.y = 0; mv.jump = false; mv.dash = false; }
  frames++;
  // 暂停（升级选卡 / 菜单 / 死亡）时整个 3D 世界冻结，只重绘画面。
  // 开头几帧照常更新，保证镜头先摆到角色身后。
  const frozen = game.paused && frames > 8;
  if (!frozen) player.update(game.paused ? 0 : dt * game.timeScale, mv);
  game.sun.copy(dayNight.sunDir);
  game.update(dt);
  if (!frozen) {
    follow.shake = game.shake;
    follow.kick = game.kick;
    follow.update(dt, player);
    weather.update(dt, player.dir, player.heading, follow.zoomOut, renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360)), game.season);
    dayNight.lantern.position.copy(player.worldPos).addScaledVector(player.dir, 4);
    dayNight.update(dt, input.fast ? 25 : 1, player.dir, follow.zoomOut, weather.overcast, game.season);
    timeU.value += dt;
    // 镜头拉远时压低水波位移幅度：flatShading 的屏幕空间导数在远景会抖动，
    // 幅度越小抖动越不明显（详见 anim.ts 里 rippleify 的说明）
    zoomU.value = follow.zoomOut;
    sky.update(dayNight.sunDir, dayNight.localDay, weather.overcast, follow.zoomOut);
  }

  renderer.render(scene, camera);

  const hh = Math.floor(dayNight.hour);
  const mm = Math.floor((dayNight.hour - hh) * 60);
  const phase = dayNight.localDay > 0.7 ? '白天' : dayNight.localDay > 0.25 ? '黄昏' : '夜晚';
  infoEl.innerHTML = `<b>${SEASON_NAMES[game.season]}</b> · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${phase} · ${weather.label}<br>海拔 ${player.height.toFixed(1)}${game.terrainTag ? ' · ' + game.terrainTag : ''}`;

  fpsAcc += dt; fpsN++; fpsTimer += dt;
  if (fpsTimer > 0.5) {
    fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps`;
    fpsAcc = 0; fpsN = 0; fpsTimer = 0;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
