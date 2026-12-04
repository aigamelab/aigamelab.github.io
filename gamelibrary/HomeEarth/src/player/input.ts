import { MoveInput } from './player';

export class Input {
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private jumpQueued = false;
  private jumpHeld = false;
  private dashQueued = false;
  /** 累积的镜头水平旋转（弧度），由 main 取走 */
  yawDelta = 0;
  wheelDelta = 0;
  toggleZoom = false;
  fast = false;
  /** 游戏暂停时为 true：忽略镜头旋转输入 */
  paused = false;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { this.jumpQueued = true; this.jumpHeld = true; e.preventDefault(); }
      if (e.code === 'KeyZ') this.toggleZoom = true;
      if (e.code === 'KeyF') this.dashQueued = true;
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.jumpHeld = false;
    });
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('wheel', (e) => {
      this.wheelDelta += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });

    let dragId = -1;
    let lastX = 0;
    canvas.addEventListener('pointerdown', (e) => {
      dragId = e.pointerId;
      lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dragId) return;
      // 暂停（升级选卡/菜单）时不转镜头，但仍记录位置，恢复后不会突然跳一下
      if (!this.paused) this.yawDelta -= (e.clientX - lastX) * 0.0055;
      lastX = e.clientX;
    });
    const end = (e: PointerEvent) => { if (e.pointerId === dragId) dragId = -1; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    this.bindStick();
    this.bindJump();
    document.getElementById('dashBtn')!.addEventListener('pointerdown', (e) => {
      this.dashQueued = true;
      e.preventDefault();
    });
  }

  private bindStick() {
    const base = document.getElementById('stick')!;
    const knob = document.getElementById('knob')!;
    let id = -1;
    const R = 42;
    const set = (e: PointerEvent) => {
      const r = base.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const l = Math.hypot(dx, dy);
      if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      this.stick.x = dx / R;
      this.stick.y = -dy / R;
    };
    base.addEventListener('pointerdown', (e) => { id = e.pointerId; base.setPointerCapture(id); set(e); });
    base.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.stick.x = this.stick.y = 0;
      knob.style.transform = '';
    };
    base.addEventListener('pointerup', up);
    base.addEventListener('pointercancel', up);
  }

  private bindJump() {
    const b = document.getElementById('jumpBtn')!;
    b.addEventListener('pointerdown', (e) => { this.jumpQueued = true; this.jumpHeld = true; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointerup', () => { this.jumpHeld = false; });
  }

  /** 每帧调用：取键盘+摇杆合并后的输入 */
  read(dt: number): MoveInput {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    x += this.stick.x;
    y += this.stick.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }

    if (!this.paused) this.yawDelta += ((k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0)) * 1.9 * dt;
    this.fast = k.has('KeyT');

    const jump = this.jumpQueued || this.jumpHeld;
    this.jumpQueued = false;
    const dash = this.dashQueued;
    this.dashQueued = false;
    return { x, y, jump, dash, sprint: k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.92 };
  }
}
