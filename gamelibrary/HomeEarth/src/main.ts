import * as THREE from 'three';
import { Planet } from './planet/terrain';
import { DayNight } from './planet/daynight';
import { Player } from './player/player';
import { FollowCamera } from './player/camera';
import { Input } from './player/input';
import { Weather } from './weather';
import { Sky } from './sky';
import { PLANET_R } from './planet/terrain';
import { Game } from './game/game';
import { timeU } from './planet/anim';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const infoEl = document.getElementById('info')!;
const fpsEl = document.getElementById('fps')!;
const zoomBtn = document.getElementById('zoomBtn')!;
const weatherBtn = document.getElementById('weatherBtn')!;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2500);

const planet = new Planet(7);
scene.add(planet.group);

const weather = new Weather(PLANET_R);
const sky = new Sky();
scene.add(weather.group, sky.group);

const player = new Player(planet);
player.spawn();
scene.add(player.group);

const game = new Game(scene, planet, player, camera, weather);
const dayNight = new DayNight(scene);
const follow = new FollowCamera(camera, planet);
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
  zoomBtn.textContent = on ? '回到地面' : '星球视角';
}
zoomBtn.addEventListener('click', () => setZoom(follow.zoomTarget < 0.5));
weatherBtn.addEventListener('click', () => weather.cycle());
window.addEventListener('keydown', (e) => { if (e.code === 'KeyR' && !e.repeat) weather.cycle(); });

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
    zoomBtn.textContent = follow.zoomTarget > 0.5 ? '回到地面' : '星球视角';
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
    weather.update(dt, player.dir, player.heading, follow.zoomOut, renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360)));
    dayNight.lantern.position.copy(player.worldPos).addScaledVector(player.dir, 4);
    dayNight.update(dt, input.fast ? 25 : 1, player.dir, follow.zoomOut, weather.overcast);
    timeU.value += dt;
    sky.update(dayNight.sunDir, dayNight.localDay, weather.overcast, follow.zoomOut);
  }

  renderer.render(scene, camera);

  const hh = Math.floor(dayNight.hour);
  const mm = Math.floor((dayNight.hour - hh) * 60);
  const phase = dayNight.localDay > 0.7 ? '白天' : dayNight.localDay > 0.25 ? '黄昏' : '夜晚';
  infoEl.innerHTML = `<b>${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</b> ${phase} · ${weather.label}<br>海拔 ${player.height.toFixed(1)}${game.terrainTag ? ' · ' + game.terrainTag : ''}`;

  fpsAcc += dt; fpsN++; fpsTimer += dt;
  if (fpsTimer > 0.5) {
    fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps`;
    fpsAcc = 0; fpsN = 0; fpsTimer = 0;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
