/**
 * shiodome-sync クライアント（依存なし・ブラウザ／Node 20 以上）
 *
 * 各アプリにこの 1 ファイルを置いて使う。データはこの中で暗号化してから送るので、
 * 同期サーバーは中身を読めない。同期キーはサーバーに送らない（URL の # 以降で受け渡す）。
 *
 * 同期キー（256 bit）から HKDF-SHA256 で、アプリごとに次の 3 つを導出する:
 *   - 同期 ID（128 bit）           … サーバー上の置き場所の名前
 *   - 書き込み用の合言葉（256 bit） … サーバーは SHA-256 だけを保存する
 *   - 暗号鍵（AES-GCM 256 bit）     … サーバーには送らない
 *
 * 暗号文の形式: [1 byte 形式=1][1 byte フラグ bit0=gzip][12 byte IV][AES-GCM の暗号文＋タグ]
 * 追加認証データ（AAD）にアプリ名と同期 ID を入れ、別の置き場所へのすり替えを検出する。
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const FORMAT = 1;
const FLAG_GZIP = 1;
const SALT = enc.encode("shiodome-sync/v1");

/** Web Crypto や Blob に渡すための ArrayBuffer（TypeScript の版による型の違いを吸収） */
function buf(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

// ---------- base64url ----------

export function toB64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

function toB64(bytes: Uint8Array): string {
  return toB64url(bytes).replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (Math.ceil(bytes.length * 4 / 3) % 4)) % 4);
}

// ---------- 同期キー ----------

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

/** 新しい同期キー（256 bit のランダム値）を作る */
export function generateSyncKey(): string {
  return toB64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function isValidSyncKey(key: string): boolean {
  return KEY_RE.test(key) && fromB64url(key).length === 32;
}

/** 別の端末を追加するための URL。同期キーは # 以降に置くので、サーバーには送られない */
export function pairingUrl(appUrl: string, syncKey: string): string {
  const u = new URL(appUrl);
  u.hash = `sync=${syncKey}`;
  return u.toString();
}

/** location.hash から同期キーを読む（なければ null） */
export function readSyncKeyFromHash(hash: string): string | null {
  const v = new URLSearchParams(hash.replace(/^#/, "")).get("sync");
  return v && isValidSyncKey(v) ? v : null;
}

export interface DerivedKeys {
  spaceId: string;
  authToken: string;
  encKey: CryptoKey;
}

export async function deriveKeys(syncKey: string, app: string): Promise<DerivedKeys> {
  if (!isValidSyncKey(syncKey)) throw new Error("同期キーの形式が正しくありません");
  const ikm = await crypto.subtle.importKey("raw", buf(fromB64url(syncKey)), "HKDF", false, ["deriveBits", "deriveKey"]);
  const bits = async (info: string, len: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: buf(SALT), info: buf(enc.encode(`${app}/${info}`)) }, ikm, len * 8));
  const encKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: buf(SALT), info: buf(enc.encode(`${app}/enc`)) },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { spaceId: toB64url(await bits("id", 16)), authToken: toB64url(await bits("auth", 32)), encKey };
}

// ---------- 暗号化 ----------

async function pipe(bytes: Uint8Array, stream: GenericTransformStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([buf(bytes)]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    // 展開したら、とても大きくなるもの（小さな暗号文に、くり返しを詰めたもの）は、読むのをやめる
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw new SyncError("データが大きすぎます（展開すると上限を超えます）", 0, "too_large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** 展開したあとの大きさの上限（1 件は暗号文で 1MB まで。ふつうの JSON は gzip で 10 分の 1 ほどになる） */
const MAX_PLAIN_BYTES = 64 * 1024 * 1024;

function aad(app: string, spaceId: string): Uint8Array {
  return enc.encode(`shiodome-sync/v1|${app}|${spaceId}`);
}

export async function encryptJson(value: unknown, keys: DerivedKeys, app: string): Promise<Uint8Array> {
  let plain: Uint8Array = enc.encode(JSON.stringify(value));
  let flags = 0;
  if (typeof CompressionStream !== "undefined") {
    plain = await pipe(plain, new CompressionStream("gzip"));
    flags |= FLAG_GZIP;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: buf(aad(app, keys.spaceId)) }, keys.encKey, buf(plain)));
  const out = new Uint8Array(2 + 12 + ct.length);
  out[0] = FORMAT;
  out[1] = flags;
  out.set(iv, 2);
  out.set(ct, 14);
  return out;
}

export async function decryptJson(bytes: Uint8Array, keys: DerivedKeys, app: string): Promise<unknown> {
  if (bytes.length < 14 + 16 || bytes[0] !== FORMAT) throw new SyncError("未対応の形式のデータです", 0, "bad_format");
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: buf(bytes.subarray(2, 14)), additionalData: buf(aad(app, keys.spaceId)) },
      keys.encKey,
      buf(bytes.subarray(14)),
    ));
  } catch {
    throw new SyncError("データを復号できません（同期キーが違うか、データが壊れています）", 0, "decrypt_failed");
  }
  if (bytes[1] & FLAG_GZIP) plain = await pipe(plain, new DecompressionStream("gzip"), MAX_PLAIN_BYTES);
  return JSON.parse(dec.decode(plain));
}

// ---------- 取り替えた同期キーの印 ----------

/**
 * 同期キーを取り替えたあと、古いキーの置き場所に残す印（中身は、これだけ）。
 * 古いキーのままの端末は、これを受け取ると同期を止め、新しいキーで追加し直すよう知らせる。
 * 新しいキーは書かない（古いキーを知っている人に、新しいキーが渡らないように）
 */
export const RETIRED_MARK = { "shiodome-sync": "retired", v: 1 } as const;

/** 取り替えた同期キーの印か */
export function isRetired(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as Record<string, unknown>)["shiodome-sync"] === "retired";
}

export const RETIRED_MESSAGE = "この同期キーは、ほかの端末で取り替えられました。同期している端末の「端末を追加」で出した新しい URL・同期キーで、この端末を追加し直してください（この端末のデータは、そのまま残っています）";

// ---------- 通信 ----------

export class SyncError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class ConflictError extends SyncError {
  readonly remoteRevision: number | null;
  readonly remoteUpdatedAt?: number;
  constructor(remoteRevision: number | null, remoteUpdatedAt?: number) {
    super("ほかの端末で先に更新されています", 409, "conflict");
    this.remoteRevision = remoteRevision;
    this.remoteUpdatedAt = remoteUpdatedAt;
  }
}

export interface Meta {
  revision: number;
  updatedAt: number;
  size: number;
}

/** サーバーに残っている前の版の控え（中身は入らない） */
export interface VersionInfo {
  revision: number;
  /** この版が書き込まれた時刻 */
  updatedAt: number;
  /** 控えにした時刻（上書きされた時刻） */
  savedAt: number;
  size: number;
  /** auto（一定の間隔で）・shrink（大きく減る直前）・restore（戻す直前） */
  kind: "auto" | "shrink" | "restore";
}

export interface SyncClientOptions {
  endpoint: string; // 例: https://sync.shiodome47.com
  app: string; // サーバーに登録したアプリ名（例: shuwa）
  syncKey: string;
  fetch?: typeof fetch;
}

const MESSAGES: Record<string, string> = {
  unauthorized: "同期キーが一致しません",
  too_large: "データが大きすぎて同期できません",
  rate_limited: "短時間にアクセスが集中しています。しばらくしてからお試しください",
  app_storage_full: "同期サーバーの容量が上限に達しています",
  origin_not_allowed: "このアプリからは同期できません（サーバーの設定を確認してください）",
};

export class SyncClient {
  private keys: Promise<DerivedKeys>;
  private f: typeof fetch;
  private opts: SyncClientOptions;
  constructor(opts: SyncClientOptions) {
    this.opts = opts;
    this.keys = deriveKeys(opts.syncKey, opts.app);
    this.f = opts.fetch ?? fetch.bind(globalThis);
  }

  private async req(method: string, query = "", body?: unknown): Promise<{ status: number; data: any }> {
    const { spaceId, authToken } = await this.keys;
    const res = await this.f(`${this.opts.endpoint.replace(/\/$/, "")}/v1/${this.opts.app}/spaces/${spaceId}${query}`, {
      method,
      headers: { Authorization: `Bearer ${authToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data: any = null;
    try { data = await res.json(); } catch { /* 本文なし */ }
    if (res.status === 409) throw new ConflictError(data?.revision ?? null, data?.updatedAt);
    if (!res.ok && res.status !== 404) {
      const code = data?.error ?? "error";
      throw new SyncError(MESSAGES[code] ?? `同期に失敗しました（HTTP ${res.status}）`, res.status, code);
    }
    return { status: res.status, data };
  }

  /** サーバー上の版番号など（まだ何もなければ null） */
  async meta(): Promise<Meta | null> {
    const r = await this.req("GET", "?meta=1");
    return r.status === 404 ? null : (r.data as Meta);
  }

  /**
   * 同期先に、もうデータがあるか（端末追加の URL・同期キーで参加する前に確かめる）。
   * 無ければ参加しない: AutoSync は、同期先に何も無いと手元のデータを送るので、
   * 間違ったキー・人から送られたキーで参加すると、この端末のデータがそこへ送られてしまう
   */
  async exists(): Promise<boolean> {
    return (await this.meta()) !== null;
  }

  /** 最新のデータを取得して復号する（まだ何もなければ null） */
  async pull(): Promise<{ revision: number; updatedAt: number; value: unknown } | null> {
    const r = await this.req("GET");
    if (r.status === 404) return null;
    const keys = await this.keys;
    const value = await decryptJson(fromB64url(String(r.data.data).replace(/=+$/, "")), keys, this.opts.app);
    return { revision: r.data.revision, updatedAt: r.data.updatedAt, value };
  }

  /**
   * 暗号化して保存する。baseRevision は手元が最後に同期した版番号（初回は null）。
   * サーバーの版番号と違えば ConflictError。
   */
  async push(value: unknown, baseRevision: number | null): Promise<{ revision: number; updatedAt: number }> {
    const keys = await this.keys;
    const bytes = await encryptJson(value, keys, this.opts.app);
    const r = await this.req("PUT", "", { data: toB64(bytes), baseRevision });
    // 保存できたときの返事（版番号つき）でなければ、保存できていない（404 や、途中の機器が返した別のページ など）。
    // 送れたことにすると、未送信の印が消えて、その変更は、どこにも届かないままになる
    if (r.status === 404 || typeof r.data?.revision !== "number") {
      throw new SyncError(`同期に失敗しました（保存できませんでした。HTTP ${r.status}）`, r.status, r.data?.error ?? "error");
    }
    return { revision: r.data.revision, updatedAt: r.data.updatedAt };
  }

  /** サーバー上のデータを消す（前の版の控えも。手元のデータは消えない） */
  async destroy(): Promise<void> {
    await this.req("DELETE");
  }

  /**
   * この同期キーを使えなくする（同期キーを取り替えたあと、古いキーに対して呼ぶ）。
   * 預けてあるデータと前の版の控えを消し、取り替えた印（RETIRED_MARK）だけを置く。
   * 古いキーを知っている人は、もう中身を読めない。古いキーのままの端末は、印を見て同期を止める（AutoSync）
   */
  async retire(): Promise<void> {
    await this.destroy();
    await this.push(RETIRED_MARK, null);
  }

  /** この同期キーが、取り替えられて使えなくなっているか（端末追加の URL・同期キーで参加する前に確かめる） */
  async isRetired(): Promise<boolean> {
    const remote = await this.pull();
    return !!remote && isRetired(remote.value);
  }

  /**
   * サーバーに残っている前の版の控え（新しい順）。まちがって上書きしたときに、ここから戻す。
   * 控えは、上書きのたびに一定の間隔で 1 つと、大きく減る直前・戻す直前に必ず残る（まだ何もなければ空）
   */
  async versions(): Promise<VersionInfo[]> {
    const r = await this.req("GET", "/versions");
    return r.status === 404 ? [] : (r.data.versions as VersionInfo[]);
  }

  /** 前の版の控えを取得して復号する（中身を見てから戻すかを決めるとき。無ければ null） */
  async pullVersion(revision: number): Promise<{ revision: number; updatedAt: number; value: unknown } | null> {
    const r = await this.req("GET", `/versions/${revision}`);
    if (r.status === 404) return null;
    const keys = await this.keys;
    const value = await decryptJson(fromB64url(String(r.data.data).replace(/=+$/, "")), keys, this.opts.app);
    return { revision: r.data.revision, updatedAt: r.data.updatedAt, value };
  }

  /**
   * 前の版の控えを、新しい版として最新にする（サーバーの中で写すので、手元のデータは送らない）。
   * baseRevision はサーバーの今の版番号（違えば ConflictError）。今の版も控えに残るので、戻したこと自体も取り消せる。
   * 戻したあとは AutoSync.syncNow() を呼ぶと、この端末にも取り込まれる（ほかの端末は次の同期で）
   */
  async restoreVersion(revision: number, baseRevision: number): Promise<{ revision: number; updatedAt: number }> {
    const r = await this.req("POST", `/versions/${revision}/restore`, { baseRevision });
    if (r.status === 404) throw new SyncError("その版の控えは、もうありません", 404, "not_found");
    return { revision: r.data.revision, updatedAt: r.data.updatedAt };
  }
}

// ---------- 自動同期 ----------

export type SyncStatus =
  | { state: "idle"; lastSyncedAt: number | null }
  | { state: "syncing" }
  | { state: "error"; message: string }
  | { state: "conflict" };

export interface StateStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface AutoSyncOptions {
  client: SyncClient;
  /** 手元のデータを書き出す（JSON にできる値） */
  exportData(): Promise<unknown>;
  /** 同期で受け取ったデータを取り込む（手元を置き換える） */
  importData(value: unknown): Promise<void>;
  /** 両方で変更があったとき、どちらを使うかを利用者に聞く */
  onConflict(info: { remoteUpdatedAt?: number }): Promise<"local" | "remote">;
  onStatus?(status: SyncStatus): void;
  /** 変更から送信までの待ち時間（ミリ秒） */
  debounceMs?: number;
  /** 同期の状態を覚えておく場所（既定は localStorage）。prefix はアプリごとに変える */
  store?: StateStore;
  storePrefix?: string;
  /**
   * この同期キーが、ほかの端末で取り替えられていたとき（同期は止まる。状態は error で RETIRED_MESSAGE）。
   * 画面で、新しいキーで追加し直すよう知らせる。reset() するまで、同期はしない
   */
  onRetired?(): void;
}

/**
 * 「全体を 1 つ」として同期する。
 * - 手元に未送信の変更がなく、サーバーが新しければ取り込む
 * - 手元だけ変更があれば送る
 * - 両方で変更があれば onConflict で選んでもらう
 */
export class AutoSync {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deadline = Infinity;
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  /** 手元の変更の数（取りに行っている間に変わったかを見るため） */
  private changes = 0;
  /** markDirty が呼ばれた数（quiet のものも数える。送っている間に変わったかを見るため） */
  private marks = 0;
  private store: StateStore;
  private prefix: string;
  // 画面に戻ったら最新を確認し、画面を離れるときは未送信の変更をすぐ送る
  private onVisible = () => {
    if (document.visibilityState === "visible" || this.dirty) void this.syncNow();
  };

  private o: AutoSyncOptions;
  constructor(o: AutoSyncOptions) {
    this.o = o;
    this.prefix = o.storePrefix ?? "shiodome-sync";
    this.store = o.store ?? {
      get: (k) => localStorage.getItem(k),
      set: (k, v) => localStorage.setItem(k, v),
      remove: (k) => localStorage.removeItem(k),
    };
  }

  get lastRevision(): number | null {
    const v = this.store.get(`${this.prefix}:revision`);
    return v === null ? null : Number(v);
  }
  private set lastRevision(v: number | null) {
    if (v === null) this.store.remove(`${this.prefix}:revision`);
    else this.store.set(`${this.prefix}:revision`, String(v));
  }
  /** 最後に同期した版の日時（サーバーの updatedAt）。版番号が同じでも、置き場所が作り直されていれば違う */
  private get lastUpdatedAt(): number | null {
    const v = this.store.get(`${this.prefix}:updatedAt`);
    return v === null ? null : Number(v);
  }
  private set lastUpdatedAt(v: number | null) {
    if (v === null || v === undefined || !Number.isFinite(v)) this.store.remove(`${this.prefix}:updatedAt`);
    else this.store.set(`${this.prefix}:updatedAt`, String(v));
  }
  /** この同期キーが、ほかの端末で取り替えられていた（reset() するまで同期しない） */
  get retired(): boolean {
    return this.store.get(`${this.prefix}:retired`) === "1";
  }
  get dirty(): boolean {
    return this.store.get(`${this.prefix}:dirty`) === "1";
  }
  private set dirty(v: boolean) {
    this.store.set(`${this.prefix}:dirty`, v ? "1" : "0");
  }

  /** 起動時の同期と、画面に戻ったときの同期を始める */
  start(): Promise<void> {
    this.stopped = false;
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisible);
    return this.syncNow();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = Infinity;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisible);
  }

  /**
   * 手元のデータを変更したら呼ぶ。少し待ってから送信する。
   * delayMs で待ち時間を変えられる（再生位置のように頻繁に変わるものは長めに）。
   * すでにもっと早い送信が予定されていれば、そちらを優先する。
   * quiet: 取りに行っている間に変わっても、どちらを使うか聞くほどではない変更（再生位置・視聴時間のように、
   * 見ている間ずっと変わるもの）。数えると、同期のたびに選んでもらうことになるので数えない（送りはする）
   */
  markDirty(delayMs?: number, options?: { quiet?: boolean }): void {
    if (!options?.quiet) this.changes++;
    this.marks++;
    this.dirty = true;
    const due = Date.now() + (delayMs ?? this.o.debounceMs ?? 3000);
    if (this.timer && due >= this.deadline) return;
    if (this.timer) clearTimeout(this.timer);
    this.deadline = due;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deadline = Infinity;
      void this.syncNow();
    }, Math.max(0, due - Date.now()));
  }

  /** 同期の状態を忘れる（同期をやめるとき・別の同期キーに切り替えるとき） */
  reset(): void {
    this.lastRevision = null;
    this.lastUpdatedAt = null;
    this.dirty = false;
    this.store.remove(`${this.prefix}:retired`);
  }

  /** 今すぐ同期する（実行中なら、終わった後にもう一度だけ実行する） */
  async syncNow(): Promise<void> {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again && !this.stopped) {
        this.again = false;
        void this.syncNow();
      }
    });
    return this.running;
  }

  private async run(): Promise<void> {
    const status = this.o.onStatus ?? (() => {});
    if (this.retired) {
      status({ state: "error", message: RETIRED_MESSAGE });
      return;
    }
    status({ state: "syncing" });
    try {
      const meta = await this.o.client.meta();
      const last = this.lastRevision;
      // 版番号が同じでも、日時が違えば、置き場所が作り直されている（同期キーを取り替えた など）。変わったものとして扱う
      const stamp = this.lastUpdatedAt;
      const same = !!meta && meta.revision === last && (stamp === null || meta.updatedAt === stamp);
      if (!meta) {
        // サーバーにまだない: 手元を送る
        await this.push(null);
      } else if (same) {
        if (this.dirty) await this.push(last);
      } else if (!this.dirty) {
        await this.pullAndImport();
      } else {
        await this.resolve(meta.updatedAt);
      }
      if (this.retired) {
        status({ state: "error", message: RETIRED_MESSAGE });
        return;
      }
      status({ state: "idle", lastSyncedAt: Date.now() });
    } catch (e) {
      if (e instanceof ConflictError) {
        try {
          await this.resolve(e.remoteUpdatedAt);
          status(this.retired ? { state: "error", message: RETIRED_MESSAGE } : { state: "idle", lastSyncedAt: Date.now() });
          return;
        } catch (e2) {
          status({ state: "error", message: e2 instanceof Error ? e2.message : String(e2) });
          return;
        }
      }
      status({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  private async push(base: number | null): Promise<void> {
    // 未送信の印は、送り終えてから消す。送る前に消すと、送っている途中で画面を閉じたとき（スマホで、ほかのアプリへ
    // 移ったとき など）、送れていないのに印が無くなり、次に開いたとき、ほかの端末の内容で黙って置き換わってしまう。
    // 送っている間に新しい変更があれば（quiet のものも）、印は残す（次の同期で送る）
    const before = this.marks;
    const { revision, updatedAt } = await this.o.client.push(await this.o.exportData(), base);
    this.lastRevision = revision;
    this.lastUpdatedAt = updatedAt;
    if (this.marks === before) this.dirty = false;
  }

  private async pullAndImport(): Promise<void> {
    const before = this.changes;
    const remote = await this.o.client.pull();
    if (!remote) return;
    if (isRetired(remote.value)) return this.markRetired();
    // 取りに行っている間に手元が変わった: そのまま置き換えると、その変更が消えるので、どちらを使うか選んでもらう
    if (this.changes !== before) {
      // 取り替えた印でないことは、上で確かめてある
      await this.resolve(remote.updatedAt, true);
      return;
    }
    await this.o.importData(remote.value);
    this.lastRevision = remote.revision;
    this.lastUpdatedAt = remote.updatedAt;
    // 取り込んでいる間に変わったときは、未送信の印を残す（次の同期で、どちらを使うか選んでもらう）
    if (this.changes === before) this.dirty = false;
  }

  /** 取り替えられた同期キーだった: 同期を止め、知らせる（手元のデータは、そのまま） */
  private markRetired(): void {
    this.store.set(`${this.prefix}:retired`, "1");
    this.stop();
    this.o.onRetired?.();
  }

  private async resolve(remoteUpdatedAt?: number, checked = false): Promise<void> {
    // 取り替えられた同期キーなら、選んでもらわない（「この端末の内容」を選ぶと、印を上書きして、古いキーに中身を送ってしまう）
    if (!checked) {
      const remote = await this.o.client.pull();
      if (remote && isRetired(remote.value)) return this.markRetired();
    }
    this.o.onStatus?.({ state: "conflict" });
    const choice = await this.o.onConflict({ remoteUpdatedAt });
    if (choice === "remote") {
      await this.pullAndImport();
    } else {
      const meta = await this.o.client.meta();
      await this.push(meta ? meta.revision : null);
    }
  }
}
