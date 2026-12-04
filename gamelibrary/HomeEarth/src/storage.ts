/**
 * 存档读写：用 file:// 直接打开时，部分浏览器会禁用 localStorage 或抛异常，
 * 这里统一兜底到内存，保证游戏照常能玩（只是关掉页面后存档不保留）。
 */
const mem = new Map<string, string>();
let usable = true;

function probe(): boolean {
  try {
    const k = '__he_probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}
usable = probe();

export function load(key: string): string | null {
  if (usable) {
    try {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    } catch {
      usable = false;
    }
  }
  return mem.get(key) ?? null;
}

export function save(key: string, value: string): void {
  mem.set(key, value);
  if (!usable) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    usable = false;
  }
}
