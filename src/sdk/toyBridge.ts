/**
 * Bilibili Toy SDK Bridge (with graceful offline/localStorage fallback).
 * Strictly follows Toy Content Checklist §7:
 *  - Cloud storage is treated as save-game storage, never written inside loops/intervals.
 *  - Batched multi-key reads/writes.
 *  - Cached leaderboard reads, manual refresh only.
 *  - Exponential backoff on HTTP 307044 rate-limit errors.
 */

export interface ToyUserProfile {
  nickname: string;
  avatar: string;
  isBilibili: boolean;
}

export interface RankRow {
  rank: number;
  score: number;
  nickname: string;
  avatar: string;
}

export interface MyRankInfo {
  ranked: boolean;
  rank: number;
  score: number;
}

export interface ToySafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ToyContainerState {
  deviceType: 'phone' | 'tablet' | 'desktop' | 'unknown';
  viewport: { width: number; height: number };
  orientation: 'portrait' | 'landscape';
  immersive: boolean;
  safeArea: ToySafeArea;
  changedFields?: string[];
}

interface RawToySDK {
  isSupport?: (ability: string) => Promise<boolean>;
  getContainerState?: () => Promise<ToyContainerState>;
  onContainerChange?: (listener: (state: ToyContainerState) => void) => (() => void) | void;
  getUserProfile?: () => Promise<any>;
  getCloudStorage?: (keys: string[]) => Promise<Record<string, string>>;
  setCloudStorage?: (kv: Record<string, string>) => Promise<any>;
  submitScore?: (opts: { board: number; score: number }) => Promise<{ score: number }>;
  getRankList?: (opts: { board: number; period?: string; limit?: number }) => Promise<RankRow[]>;
  getMyRank?: (opts: { board: number; period?: string }) => Promise<MyRankInfo>;
}

const LOCAL_PREFIX = 'pkmn_champions_toy_v1_';
let rateLimitUntil = 0;
let backoffMs = 2000;

function getSDK(): RawToySDK | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { toy?: RawToySDK };
  return w.toy || null;
}

export function isToyHost(): boolean {
  if (typeof window === 'undefined') return false;
  return /(^|\.)(bilibili|bilibilitoy)\.com$/i.test(window.location.hostname) && Boolean(getSDK());
}

function clampInsetPx(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

export function applyToySafeArea(safeArea?: Partial<ToySafeArea> | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--toy-safe-top', `${clampInsetPx(safeArea?.top)}px`);
  root.style.setProperty('--toy-safe-right', `${clampInsetPx(safeArea?.right)}px`);
  root.style.setProperty('--toy-safe-bottom', `${clampInsetPx(safeArea?.bottom)}px`);
  root.style.setProperty('--toy-safe-left', `${clampInsetPx(safeArea?.left)}px`);
}

function applyContainerState(state?: ToyContainerState | null): void {
  if (!state) return;
  applyToySafeArea(state.safeArea);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.toyImmersive = state.immersive ? 'true' : 'false';
    document.documentElement.dataset.toyOrientation = state.orientation || 'portrait';
  }
}

/**
 * Integrates Bilibili Toy SDK Safe Area (App >= 9.17.0 detail page upgrade).
 * Queries initial container state and subscribes to dynamic container/safe-area changes.
 * Gracefully no-ops on web / non-BiliApp hosts where container APIs are unsupported.
 */
export function subscribeToySafeArea(onChange?: (state: ToyContainerState) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  let disposed = false;
  let unsubscribe: (() => void) | null = null;
  let started = false;

  const setup = async () => {
    if (disposed || started) return;
    const sdk = getSDK();
    if (!sdk) return;
    started = true;

    const handleState = (state: ToyContainerState) => {
      if (disposed) return;
      applyContainerState(state);
      onChange?.(state);
    };

    try {
      const canGet = sdk.getContainerState
        ? (sdk.isSupport ? await sdk.isSupport('getContainerState').catch(() => false) : true)
        : false;
      if (canGet && !disposed) {
        const initial = await sdk.getContainerState!();
        handleState(initial);
      }
    } catch {
      // Unsupported on web / older BiliApp versions — fallback to CSS env(safe-area-inset-*)
    }

    try {
      const canWatch = sdk.onContainerChange
        ? (sdk.isSupport ? await sdk.isSupport('onContainerChange').catch(() => false) : true)
        : false;
      if (canWatch && !disposed) {
        const unsub = sdk.onContainerChange!(handleState);
        if (typeof unsub === 'function') {
          if (disposed) unsub();
          else unsubscribe = unsub;
        }
      }
    } catch {
      // onContainerChange throws synchronously on non-App web hosts; ignore gracefully
    }
  };

  if (getSDK()) {
    void setup();
  } else {
    const onLoad = () => {
      void setup();
    };
    window.addEventListener('load', onLoad, { once: true });
    return () => {
      disposed = true;
      window.removeEventListener('load', onLoad);
      unsubscribe?.();
      unsubscribe = null;
    };
  }

  return () => {
    disposed = true;
    unsubscribe?.();
    unsubscribe = null;
  };
}

function isRateLimitError(err: any): boolean {
  return err?.type === 'http_error' && Number(err?.code) === 307044;
}

function noteRateLimit(): void {
  rateLimitUntil = Date.now() + backoffMs;
  backoffMs = Math.min(60000, backoffMs * 2);
}

function resetBackoff(): void {
  backoffMs = 2000;
}

export function isRateLimited(): boolean {
  return Date.now() < rateLimitUntil;
}

export async function fetchUserProfile(): Promise<ToyUserProfile> {
  const sdk = getSDK();
  if (sdk?.getUserProfile && isToyHost()) {
    try {
      const raw = await sdk.getUserProfile();
      const nickname = raw?.nickname || raw?.data?.uname || '训练家';
      const avatar = raw?.avatar || raw?.data?.face || '';
      return { nickname, avatar, isBilibili: true };
    } catch {
      // Guest or preview environment
    }
  }
  return { nickname: '训练家', avatar: '', isBilibili: false };
}

export function readLocalJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocalJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadCloudKeys(keys: string[]): Promise<{ data: Record<string, string>; fromCloud: boolean; error?: string }> {
  const sdk = getSDK();
  if (!sdk?.getCloudStorage || !isToyHost()) {
    return { data: {}, fromCloud: false };
  }
  if (isRateLimited()) {
    return { data: {}, fromCloud: false, error: '请求过于频繁，请稍后再试' };
  }
  try {
    const data = await sdk.getCloudStorage(keys);
    resetBackoff();
    return { data: data || {}, fromCloud: true };
  } catch (err: any) {
    if (isRateLimitError(err)) {
      noteRateLimit();
      return { data: {}, fromCloud: false, error: '云存档触发限流(307044)，已退避等待' };
    }
    return { data: {}, fromCloud: false };
  }
}

export async function saveCloudKeys(kv: Record<string, string>): Promise<{ ok: boolean; error?: string }> {
  const sdk = getSDK();
  if (!sdk?.setCloudStorage || !isToyHost()) {
    return { ok: false, error: '当前处于本地/预览环境，已保存至本地浏览器存储' };
  }
  if (isRateLimited()) {
    return { ok: false, error: '云存档冷却中，请稍后再试' };
  }
  try {
    await sdk.setCloudStorage(kv);
    resetBackoff();
    return { ok: true };
  } catch (err: any) {
    if (isRateLimitError(err)) {
      noteRateLimit();
      return { ok: false, error: '请求过于频繁(307044)，请稍后再试' };
    }
    return { ok: false, error: err?.message || '云端同步失败（已在本地保存）' };
  }
}

export async function submitWinStreak(score: number, board = 1): Promise<{ ok: boolean; retained?: number; error?: string }> {
  if (score <= 0) return { ok: false };
  const sdk = getSDK();
  if (!sdk?.submitScore || !isToyHost()) {
    return { ok: false };
  }
  if (isRateLimited()) {
    return { ok: false, error: '排行榜请求冷却中，请稍后再试' };
  }
  try {
    const res = await sdk.submitScore({ board, score: Math.floor(score) });
    resetBackoff();
    return { ok: true, retained: res?.score };
  } catch (err: any) {
    if (isRateLimitError(err)) {
      noteRateLimit();
      return { ok: false, error: '排行榜触发限流(307044)，已退避等待' };
    }
    return { ok: false, error: err?.message || '上传榜单失败' };
  }
}

export async function fetchLeaderboard(
  board = 1
): Promise<{ rows: RankRow[]; myRank: MyRankInfo | null; fromCloud: boolean; error?: string }> {
  const sdk = getSDK();
  if (!sdk?.getRankList || !isToyHost()) {
    return { rows: [], myRank: null, fromCloud: false };
  }
  if (isRateLimited()) {
    return { rows: [], myRank: null, fromCloud: false, error: '请求过于频繁，请稍后再试' };
  }
  try {
    const rows = await sdk.getRankList({ board, period: 'all', limit: 20 });
    let myRank: MyRankInfo | null = null;
    if (sdk.getMyRank) {
      try {
        myRank = await sdk.getMyRank({ board, period: 'all' });
      } catch {
        myRank = null;
      }
    }
    resetBackoff();
    return { rows: Array.isArray(rows) ? rows : [], myRank, fromCloud: true };
  } catch (err: any) {
    if (isRateLimitError(err)) {
      noteRateLimit();
      return { rows: [], myRank: null, fromCloud: false, error: '请求过于频繁(307044)，请稍后再试' };
    }
    return { rows: [], myRank: null, fromCloud: false, error: '当前预览/游客环境暂不可读取公开榜单' };
  }
}
