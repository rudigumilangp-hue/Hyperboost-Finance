import crypto from 'crypto';
import net from 'net';
import tls from 'tls';

export type MikrotikMonitoringMode = 'pppoe' | 'ip_static';

export interface MikrotikStaticIpTarget {
  ip: string;
  label: string;
}

export interface MikrotikConnectionConfig {
  host: string;
  port: number;
  useTls: boolean;
  username: string;
  password: string;
  timeoutMs?: number;
  monitoringMode?: MikrotikMonitoringMode;
  staticIps?: MikrotikStaticIpTarget[];
}

export interface MikrotikTestResult {
  success: boolean;
  identity: string;
  version: string;
  boardName: string;
  uptime: string;
  activePppoeCount: number;
  message: string;
}

export interface MikrotikRawPppoeSession {
  sessionId: string;
  pppoeUser: string;
  customerLabel?: string;
  service: string;
  callerId: string;
  address: string;
  uptime: string;
  uptimeSeconds: number;
  encoding: string;
  interfaceName: string;
  rxBytes: number;
  txBytes: number;
  rxBps: number;
  txBps: number;
}

export interface MikrotikPppoeSecretEntry {
  pppoeUser: string;
  callerId: string;
  comment: string;
}

export interface MikrotikRouterSnapshot {
  identity: string;
  version: string;
  sessions: MikrotikRawPppoeSession[];
  secrets: MikrotikPppoeSecretEntry[];
  connectedSinceMs?: number;
}

export interface PersistentMikrotikStatus {
  isConnected: boolean;
  connectedSinceMs: number | null;
}

interface RouterOsSentence {
  reply: string;
  attrs: Record<string, string>;
  rawWords: string[];
}

function getCredCipherKey(): Buffer {
  const material =
    (process.env.MIKROTIK_CRED_SECRET || '').trim() ||
    (process.env.SESSION_SECRET || '').trim() ||
    `${(process.env.DB_HOST || '').trim()}:${(process.env.DB_USER || '').trim()}:${process.env.DB_PASSWORD || ''}` ||
    'hyperboost-mikrotik-local';
  return crypto.scryptSync(material, 'hyperboost-mikrotik-aes256-salt', 32);
}

export function encryptMikrotikPassword(plain: string): string {
  const key = getCredCipherKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plain || ''), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptMikrotikPassword(cipherText: string): string {
  const raw = String(cipherText || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    return '';
  }
  const [, ivHex, tagHex, dataHex] = parts;
  try {
    const key = getCredCipherKey();
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const data = Buffer.from(dataHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function normalizeMikrotikHost(rawHost: string): string {
  let cleaned = String(rawHost || '').trim();
  cleaned = cleaned.replace(/^(?:https?|ssh|telnet|api|winbox):(?:\/\/)?/i, '');
  cleaned = cleaned.replace(/^\/+/, '');
  cleaned = cleaned.split(/[/?#\s]/)[0].trim();
  if (!cleaned || cleaned.length > 190) return '';
  if (!/^[a-zA-Z0-9.\-:[\]]+$/.test(cleaned)) return '';
  return cleaned;
}

export function normalizeMikrotikPort(rawPort: unknown, fallback = 8728): number {
  const parsed = Number(rawPort);
  if (!Number.isFinite(parsed)) return fallback;
  const intPort = Math.floor(parsed);
  if (intPort < 1 || intPort > 65535) return fallback;
  return intPort;
}

export function normalizeStaticIpv4(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\/32$/, '');
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(cleaned)) return '';
  const parts = cleaned.split('.').map((p) => Number(p));
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return '';
  return parts.join('.');
}

export function parseStaticIpTargets(raw: unknown): MikrotikStaticIpTarget[] {
  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) items = parsed;
      } catch {
        items = trimmed.split(/[\n,;]+/);
      }
    } else {
      items = trimmed.split(/[\n,;]+/);
    }
  }

  const out: MikrotikStaticIpTarget[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    let ipRaw = '';
    let label = '';
    if (typeof item === 'string') {
      const m = item.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3}(?:\/32)?)(?:\s*(?:[-|:]|\s)\s*(.+))?$/);
      if (m) {
        ipRaw = m[1];
        label = (m[2] || '').trim();
      } else {
        ipRaw = item.trim();
      }
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      ipRaw = String(obj.ip ?? obj.address ?? obj.ipAddress ?? '').trim();
      label = String(obj.label ?? obj.customerName ?? obj.name ?? '').trim();
    }

    const ip = normalizeStaticIpv4(ipRaw);
    if (!ip || seen.has(ip)) continue;
    seen.add(ip);
    out.push({
      ip,
      label: label.slice(0, 120)
    });
  }

  return out;
}

export function parseMikrotikUptimeToSeconds(uptimeRaw: string): number {
  const s = String(uptimeRaw || '').trim().toLowerCase();
  if (!s) return 0;

  let total = 0;
  // Format 1: 1w2d3h4m5s or 1w2d03:04:05
  const weekMatch = s.match(/(\d+)w/);
  if (weekMatch) total += Number(weekMatch[1]) * 7 * 86400;

  const dayMatch = s.match(/(\d+)d/);
  if (dayMatch) total += Number(dayMatch[1]) * 86400;

  const hourMatch = s.match(/(\d+)h/);
  if (hourMatch) total += Number(hourMatch[1]) * 3600;

  const minMatch = s.match(/(\d+)m(?!s)/);
  if (minMatch) total += Number(minMatch[1]) * 60;

  const secMatch = s.match(/(\d+)s/);
  if (secMatch) total += Number(secMatch[1]);

  const hmsMatch = s.match(/(\d{1,2}):(\d{2}):(\d{2})/);
  if (hmsMatch && !hourMatch) {
    total += Number(hmsMatch[1]) * 3600 + Number(hmsMatch[2]) * 60 + Number(hmsMatch[3]);
  }

  return Number.isFinite(total) ? total : 0;
}

export function formatSecondsToMikrotikUptime(totalSecRaw: number): string {
  const totalSec = Math.max(0, Math.floor(Number(totalSecRaw) || 0));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (mins > 0 || hours > 0 || days > 0) parts.push(`${mins}m`);
  parts.push(`${secs}s`);
  return parts.join('');
}

function encodeLength(len: number): Buffer {
  if (len < 0x80) {
    return Buffer.from([len]);
  }
  if (len < 0x4000) {
    const val = len | 0x8000;
    return Buffer.from([(val >> 8) & 0xff, val & 0xff]);
  }
  if (len < 0x200000) {
    const val = len | 0xc00000;
    return Buffer.from([(val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff]);
  }
  if (len < 0x10000000) {
    const val = (len | 0xe0000000) >>> 0;
    return Buffer.from([(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff]);
  }
  const buf = Buffer.allocUnsafe(5);
  buf[0] = 0xf0;
  buf.writeUInt32BE(len >>> 0, 1);
  return buf;
}

function encodeWord(word: string): Buffer {
  const payload = Buffer.from(word, 'utf8');
  return Buffer.concat([encodeLength(payload.length), payload]);
}

function encodeSentence(words: string[]): Buffer {
  const parts = words.map((w) => encodeWord(w));
  parts.push(Buffer.from([0x00]));
  return Buffer.concat(parts);
}

function tryDecodeLength(buf: Buffer, offset: number): { length: number; bytesRead: number } | null {
  if (offset >= buf.length) return null;
  const b0 = buf[offset];

  if ((b0 & 0x80) === 0x00) {
    return { length: b0, bytesRead: 1 };
  }
  if ((b0 & 0xc0) === 0x80) {
    if (offset + 1 >= buf.length) return null;
    const len = ((b0 & 0x3f) << 8) + buf[offset + 1];
    return { length: len, bytesRead: 2 };
  }
  if ((b0 & 0xe0) === 0xc0) {
    if (offset + 2 >= buf.length) return null;
    const len = ((b0 & 0x1f) << 16) + (buf[offset + 1] << 8) + buf[offset + 2];
    return { length: len, bytesRead: 3 };
  }
  if ((b0 & 0xf0) === 0xe0) {
    if (offset + 3 >= buf.length) return null;
    const len =
      (((b0 & 0x0f) << 24) >>> 0) +
      (buf[offset + 1] << 16) +
      (buf[offset + 2] << 8) +
      buf[offset + 3];
    return { length: len, bytesRead: 4 };
  }
  if (b0 === 0xf0) {
    if (offset + 4 >= buf.length) return null;
    const len = buf.readUInt32BE(offset + 1);
    return { length: len, bytesRead: 5 };
  }
  return null;
}

function parseSentenceWords(words: string[]): RouterOsSentence {
  const reply = words[0] || '';
  const attrs: Record<string, string> = {};
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('=')) {
      const eqIdx = w.indexOf('=', 1);
      if (eqIdx > 1) {
        const key = w.slice(1, eqIdx);
        const val = w.slice(eqIdx + 1);
        attrs[key] = val;
      } else {
        attrs[w.slice(1)] = '';
      }
    } else if (w.startsWith('.tag=')) {
      attrs['.tag'] = w.slice(5);
    }
  }
  return { reply, attrs, rawWords: words };
}

class RouterOsClient {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private rxBuffer = Buffer.alloc(0);
  private currentSentenceWords: string[] = [];
  private pendingSentences: RouterOsSentence[] = [];
  private waitResolve: ((s: RouterOsSentence) => void) | null = null;
  private waitReject: ((err: Error) => void) | null = null;
  private fatalError: Error | null = null;
  private connectedSinceMs: number | null = null;
  private closed = false;
  public onDisconnect?: (err: Error) => void;

  public isAlive(): boolean {
    return !this.closed && !this.fatalError && this.socket !== null && !this.socket.destroyed && this.connectedSinceMs !== null;
  }

  public getConnectedSinceMs(): number | null {
    return this.connectedSinceMs;
  }

  public async connect(config: MikrotikConnectionConfig): Promise<void> {
    const timeoutMs = Math.max(1500, Math.min(12000, config.timeoutMs || 5000));
    this.closed = false;
    this.fatalError = null;
    this.rxBuffer = Buffer.alloc(0);
    this.currentSentenceWords = [];
    this.pendingSentences = [];

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          this.close();
          reject(err);
        } else {
          resolve();
        }
      };

      const timer = setTimeout(() => {
        done(
          new Error(
            `Timeout menghubungi MikroTik ${config.host}:${config.port}. Pastikan port API (${config.useTls ? '8729' : '8728'}) aktif dan dapat dijangkau server Debian.`
          )
        );
      }, timeoutMs);

      const handleData = (chunk: Buffer) => {
        this.onData(chunk);
      };
      const handleError = (err: Error) => {
        const wrapped = new Error(`Koneksi MikroTik gagal (${config.host}:${config.port}): ${err.message}`);
        this.failAll(wrapped);
        done(wrapped);
      };
      const handleClose = () => {
        this.failAll(new Error('Koneksi ke MikroTik ditutup oleh router.'));
      };

      if (config.useTls) {
        const sock = tls.connect(
          {
            host: config.host,
            port: config.port,
            rejectUnauthorized: false,
            timeout: timeoutMs
          },
          () => {
            try {
              sock.setKeepAlive(true, 15000);
              sock.setTimeout(0);
            } catch {
              // ignore
            }
            done();
          }
        );
        this.socket = sock;
        sock.on('data', handleData);
        sock.on('error', handleError);
        sock.on('close', handleClose);
      } else {
        const sock = net.createConnection(
          {
            host: config.host,
            port: config.port,
            timeout: timeoutMs
          },
          () => {
            try {
              sock.setKeepAlive(true, 15000);
              sock.setTimeout(0);
            } catch {
              // ignore
            }
            done();
          }
        );
        this.socket = sock;
        sock.on('data', handleData);
        sock.on('error', handleError);
        sock.on('close', handleClose);
      }
    });

    await this.login(config.username, config.password, timeoutMs);
    this.connectedSinceMs = Date.now();
  }

  private onData(chunk: Buffer) {
    this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);

    while (this.rxBuffer.length > 0) {
      const lenInfo = tryDecodeLength(this.rxBuffer, 0);
      if (!lenInfo) break;

      if (lenInfo.length === 0) {
        this.rxBuffer = this.rxBuffer.subarray(lenInfo.bytesRead);
        if (this.currentSentenceWords.length > 0) {
          const sentence = parseSentenceWords(this.currentSentenceWords);
          this.currentSentenceWords = [];
          this.pushSentence(sentence);
        }
        continue;
      }

      const totalNeed = lenInfo.bytesRead + lenInfo.length;
      if (this.rxBuffer.length < totalNeed) break;

      const word = this.rxBuffer.subarray(lenInfo.bytesRead, totalNeed).toString('utf8');
      this.rxBuffer = this.rxBuffer.subarray(totalNeed);
      this.currentSentenceWords.push(word);
    }
  }

  private pushSentence(sentence: RouterOsSentence) {
    if (this.waitResolve) {
      const r = this.waitResolve;
      this.waitResolve = null;
      this.waitReject = null;
      r(sentence);
    } else {
      this.pendingSentences.push(sentence);
    }
  }

  private failAll(err: Error) {
    if (!this.fatalError) this.fatalError = err;
    this.connectedSinceMs = null;
    if (this.waitReject) {
      const rj = this.waitReject;
      this.waitResolve = null;
      this.waitReject = null;
      rj(err);
    }
    if (!this.closed && this.onDisconnect) {
      const cb = this.onDisconnect;
      this.onDisconnect = undefined;
      cb(err);
    }
  }

  private readNextSentence(timeoutMs: number): Promise<RouterOsSentence> {
    if (this.pendingSentences.length > 0) {
      return Promise.resolve(this.pendingSentences.shift()!);
    }
    if (this.fatalError) {
      return Promise.reject(this.fatalError);
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waitReject === onReject) {
          this.waitResolve = null;
          this.waitReject = null;
        }
        reject(new Error('RouterOS API tidak merespons tepat waktu.'));
      }, timeoutMs);

      const onResolve = (s: RouterOsSentence) => {
        clearTimeout(timer);
        resolve(s);
      };
      const onReject = (e: Error) => {
        clearTimeout(timer);
        reject(e);
      };

      this.waitResolve = onResolve;
      this.waitReject = onReject;
    });
  }

  public async exec(words: string[], timeoutMs = 5000): Promise<RouterOsSentence[]> {
    if (!this.socket || this.socket.destroyed) {
      throw new Error('Socket RouterOS API belum terhubung.');
    }

    const packet = encodeSentence(words);
    this.socket.write(packet);

    const results: RouterOsSentence[] = [];
    let trapMessage = '';

    while (true) {
      const sentence = await this.readNextSentence(timeoutMs);
      if (sentence.reply === '!re') {
        results.push(sentence);
      } else if (sentence.reply === '!done') {
        if (sentence.attrs && Object.keys(sentence.attrs).length > 0) {
          results.push(sentence);
        }
        break;
      } else if (sentence.reply === '!trap') {
        trapMessage = sentence.attrs.message || 'Perintah ditolak oleh MikroTik (!trap).';
      } else if (sentence.reply === '!fatal') {
        throw new Error(sentence.attrs.message || 'RouterOS memutus koneksi (!fatal).');
      }
    }

    if (trapMessage && results.length === 0) {
      throw new Error(trapMessage);
    }

    return results;
  }

  private async login(username: string, password: string, timeoutMs: number): Promise<void> {
    const first = await this.exec(['/login', `=name=${username}`, `=password=${password}`], timeoutMs);
    const retChallenge = first.find((s) => s.attrs.ret)?.attrs.ret;
    if (retChallenge) {
      const challengeBuf = Buffer.from(retChallenge, 'hex');
      const md5 = crypto.createHash('md5');
      md5.update(Buffer.from([0x00]));
      md5.update(Buffer.from(password, 'utf8'));
      md5.update(challengeBuf);
      const responseHex = '00' + md5.digest('hex');
      await this.exec(['/login', `=name=${username}`, `=response=${responseHex}`], timeoutMs);
    }
  }

  public close() {
    this.closed = true;
    this.connectedSinceMs = null;
    this.onDisconnect = undefined;
    try {
      this.socket?.destroy();
    } catch {
      // ignore
    }
    this.socket = null;
  }
}

interface PersistentMikrotikEntry {
  routerId: number;
  signature: string;
  client: RouterOsClient;
  chain: Promise<unknown>;
  identity: string;
  version: string;
  metaFetchedAtMs: number;
}

const persistentPool = new Map<number, PersistentMikrotikEntry>();

function buildConfigSignature(config: MikrotikConnectionConfig): string {
  const pwHash = crypto.createHash('sha256').update(String(config.password || '')).digest('hex').slice(0, 16);
  return `${config.host}|${config.port}|${config.useTls ? '1' : '0'}|${config.username}|${pwHash}`;
}

export function getPersistentMikrotikStatus(routerId: number): PersistentMikrotikStatus {
  const entry = persistentPool.get(routerId);
  if (!entry || !entry.client.isAlive()) {
    return { isConnected: false, connectedSinceMs: null };
  }
  return {
    isConnected: true,
    connectedSinceMs: entry.client.getConnectedSinceMs()
  };
}

export function closePersistentMikrotikClient(routerId: number): void {
  const entry = persistentPool.get(routerId);
  if (entry) {
    persistentPool.delete(routerId);
    entry.client.close();
  }
}

export function closeAllPersistentMikrotikClients(): void {
  for (const [, entry] of persistentPool.entries()) {
    entry.client.close();
  }
  persistentPool.clear();
}

async function runWithPersistentClient<T>(
  routerId: number,
  config: MikrotikConnectionConfig,
  fn: (client: RouterOsClient, entry: PersistentMikrotikEntry) => Promise<T>
): Promise<T> {
  const sig = buildConfigSignature(config);
  let entry = persistentPool.get(routerId);

  if (entry && entry.signature !== sig) {
    closePersistentMikrotikClient(routerId);
    entry = undefined;
  }

  if (!entry) {
    const client = new RouterOsClient();
    const newEntry: PersistentMikrotikEntry = {
      routerId,
      signature: sig,
      client,
      chain: Promise.resolve(),
      identity: config.host,
      version: '',
      metaFetchedAtMs: 0
    };
    persistentPool.set(routerId, newEntry);
    entry = newEntry;
  }

  const activeEntry = entry;
  const runTask = async (): Promise<T> => {
    const executeOnce = async (): Promise<T> => {
      if (!activeEntry.client.isAlive()) {
        const freshClient = new RouterOsClient();
        freshClient.onDisconnect = () => {
          // Only drop from pool if this client is still the active one
          const cur = persistentPool.get(routerId);
          if (cur && cur.client === freshClient) {
            persistentPool.delete(routerId);
          }
        };
        activeEntry.client = freshClient;
        activeEntry.metaFetchedAtMs = 0;
        await freshClient.connect(config);
      }
      return await fn(activeEntry.client, activeEntry);
    };

    try {
      return await executeOnce();
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      const isSocketOrTimeout =
        msg.includes('socket') ||
        msg.includes('ditutup') ||
        msg.includes('tidak merespons') ||
        msg.includes('broken pipe') ||
        msg.includes('econnreset') ||
        msg.includes('fatal');
      // Always close broken socket so next call reconnects cleanly
      activeEntry.client.close();
      if (persistentPool.get(routerId) === activeEntry) {
        persistentPool.delete(routerId);
      }
      if (isSocketOrTimeout) {
        // Retry once cleanly with a fresh socket if previous persistent session went stale
        const retryClient = new RouterOsClient();
        const retryEntry: PersistentMikrotikEntry = {
          routerId,
          signature: sig,
          client: retryClient,
          chain: Promise.resolve(),
          identity: activeEntry.identity,
          version: activeEntry.version,
          metaFetchedAtMs: 0
        };
        retryClient.onDisconnect = () => {
          const cur = persistentPool.get(routerId);
          if (cur && cur.client === retryClient) {
            persistentPool.delete(routerId);
          }
        };
        await retryClient.connect(config);
        persistentPool.set(routerId, retryEntry);
        return await fn(retryClient, retryEntry);
      }
      throw err;
    }
  };

  const resultPromise = activeEntry.chain.then(runTask, runTask);
  activeEntry.chain = resultPromise.catch(() => undefined);
  return resultPromise;
}

function findMatchingPppoeInterface(
  pppoeUser: string,
  ifaceMap: Map<string, { name: string; rxBytes: number; txBytes: number }>
): { name: string; rxBytes: number; txBytes: number } | null {
  const lowerUser = pppoeUser.toLowerCase();
  const candidates = [
    `<pppoe-${lowerUser}>`,
    `pppoe-${lowerUser}`,
    `<pppoe-${lowerUser}@`,
    `pppoe-${lowerUser}@`
  ];

  for (const key of [candidates[0], candidates[1]]) {
    const hit = ifaceMap.get(key);
    if (hit) return hit;
  }

  for (const [key, val] of ifaceMap.entries()) {
    if (key.startsWith(candidates[2]) || key.startsWith(candidates[3]) || key.includes(`<pppoe-${lowerUser}>`)) {
      return val;
    }
  }
  return null;
}

function parseSlashPair(raw: string): [number, number] {
  const parts = String(raw || '').split('/');
  const first = Math.max(0, Number(parts[0]) || 0);
  const second = Math.max(0, Number(parts[1]) || 0);
  return [first, second];
}

function extractQueueTargetSingleIpv4(targetAttr: string): string[] {
  const rawParts = String(targetAttr || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const ips: string[] = [];
  for (const part of rawParts) {
    if (part.includes('/') && !part.endsWith('/32')) continue;
    const ip = normalizeStaticIpv4(part);
    if (ip) ips.push(ip);
  }
  return ips;
}

interface DhcpLeaseEntry {
  mac: string;
  activeMac: string;
  hostName: string;
  comment: string;
  status: string;
  blocked: boolean;
  lastSeen: string;
}

async function collectIpStaticMaps(client: RouterOsClient): Promise<{
  arpByIp: Map<string, { mac: string; interfaceName: string; complete: boolean; status: string; comment: string }>;
  queueByIp: Map<string, { name: string; rxBytes: number; txBytes: number; rxBps: number; txBps: number; comment: string }>;
  leaseByIp: Map<string, DhcpLeaseEntry>;
}> {
  const arpByIp = new Map<
    string,
    { mac: string; interfaceName: string; complete: boolean; status: string; comment: string }
  >();
  const queueByIp = new Map<
    string,
    { name: string; rxBytes: number; txBytes: number; rxBps: number; txBps: number; comment: string }
  >();
  const leaseByIp = new Map<string, DhcpLeaseEntry>();

  try {
    const arpRows = await client.exec(
      ['/ip/arp/print', '=.proplist=.id,address,mac-address,interface,complete,status,disabled,comment'],
      4500
    );
    for (const r of arpRows) {
      if (r.reply !== '!re') continue;
      if (String(r.attrs.disabled || '').toLowerCase() === 'true') continue;
      const ip = normalizeStaticIpv4(r.attrs.address || '');
      if (!ip) continue;
      arpByIp.set(ip, {
        mac: String(r.attrs['mac-address'] || '').trim() || '-',
        interfaceName: String(r.attrs.interface || '').trim() || 'static',
        complete: String(r.attrs.complete || '').toLowerCase() === 'true',
        status: String(r.attrs.status || '').trim().toLowerCase(),
        comment: String(r.attrs.comment || '').trim()
      });
    }
  } catch {
    // non-fatal
  }

  try {
    const queueRows = await client.exec(
      ['/queue/simple/print', '=.proplist=.id,name,target,bytes,rate,disabled,comment'],
      4500
    );
    for (const q of queueRows) {
      if (q.reply !== '!re') continue;
      if (String(q.attrs.disabled || '').toLowerCase() === 'true') continue;
      const matchedIps = extractQueueTargetSingleIpv4(q.attrs.target || '');
      if (matchedIps.length !== 1) continue;
      const ip = matchedIps[0];
      const [uploadBytes, downloadBytes] = parseSlashPair(q.attrs.bytes || '0/0');
      const [uploadBps, downloadBps] = parseSlashPair(q.attrs.rate || '0/0');
      queueByIp.set(ip, {
        name: String(q.attrs.name || '').trim(),
        rxBytes: uploadBytes,
        txBytes: downloadBytes,
        rxBps: uploadBps,
        txBps: downloadBps,
        comment: String(q.attrs.comment || '').trim()
      });
    }
  } catch {
    // non-fatal
  }

  try {
    const leaseRows = await client.exec(
      [
        '/ip/dhcp-server/lease/print',
        '=.proplist=address,active-address,mac-address,active-mac-address,host-name,comment,status,blocked,last-seen,disabled'
      ],
      4500
    );
    for (const l of leaseRows) {
      if (l.reply !== '!re') continue;
      if (String(l.attrs.disabled || '').toLowerCase() === 'true') continue;
      const status = String(l.attrs.status || '').trim().toLowerCase();
      const blocked = String(l.attrs.blocked || '').toLowerCase() === 'true';
      const entry: DhcpLeaseEntry = {
        mac: String(l.attrs['mac-address'] || '').trim(),
        activeMac: String(l.attrs['active-mac-address'] || '').trim(),
        hostName: String(l.attrs['host-name'] || '').trim(),
        comment: String(l.attrs.comment || '').trim(),
        status,
        blocked,
        lastSeen: String(l.attrs['last-seen'] || '').trim()
      };
      const primaryIp = normalizeStaticIpv4(l.attrs.address || '');
      const activeIp = normalizeStaticIpv4(l.attrs['active-address'] || '');
      if (primaryIp) {
        const prev = leaseByIp.get(primaryIp);
        if (!prev || status === 'bound') leaseByIp.set(primaryIp, entry);
      }
      if (activeIp && activeIp !== primaryIp) {
        const prev = leaseByIp.get(activeIp);
        if (!prev || status === 'bound') leaseByIp.set(activeIp, entry);
      }
    }
  } catch {
    // non-fatal
  }

  return { arpByIp, queueByIp, leaseByIp };
}

function isStaticTargetOnlineFast(
  arp: { mac: string; interfaceName: string; complete: boolean; status: string; comment: string } | undefined,
  queue: { name: string; rxBytes: number; txBytes: number; rxBps: number; txBps: number; comment: string } | undefined,
  lease: DhcpLeaseEntry | undefined
): boolean {
  // Priority 1: DHCP Server Lease bound & not blocked (matches Winbox DHCP Server -> Leases)
  if (lease && lease.status === 'bound' && !lease.blocked) return true;
  // Priority 2: Active Simple Queue traffic
  if (queue && (queue.rxBps > 0 || queue.txBps > 0)) return true;
  // Priority 3: Active ARP entry reachable/delay/probe
  if (arp && (arp.status === 'reachable' || arp.status === 'delay' || arp.status === 'probe')) return true;
  return false;
}

async function pingStaticIpViaRouter(client: RouterOsClient, ip: string): Promise<boolean> {
  try {
    const rows = await client.exec(['/ping', `=address=${ip}`, '=count=1'], 2200);
    return rows.some((r) => {
      if (r.reply !== '!re') return false;
      const received = Number(r.attrs.received || 0);
      const timeAttr = String(r.attrs.time || '').trim();
      const statusAttr = String(r.attrs.status || '').trim().toLowerCase();
      if (received > 0) return true;
      if (timeAttr && !statusAttr.includes('timeout')) return true;
      return false;
    });
  } catch {
    return false;
  }
}

export async function testMikrotikConnection(config: MikrotikConnectionConfig): Promise<MikrotikTestResult> {
  const client = new RouterOsClient();
  try {
    await client.connect(config);

    let identity = config.host;
    let version = '';
    let boardName = '';
    let uptime = '';
    let activePppoeCount = 0;

    try {
      const idRes = await client.exec(['/system/identity/print'], 4000);
      const idRow = idRes.find((s) => s.reply === '!re');
      if (idRow?.attrs.name) identity = idRow.attrs.name;
    } catch {
      // non-fatal
    }

    try {
      const resInfo = await client.exec(['/system/resource/print'], 4000);
      const resRow = resInfo.find((s) => s.reply === '!re');
      if (resRow) {
        version = resRow.attrs.version || '';
        boardName = resRow.attrs['board-name'] || '';
        uptime = resRow.attrs.uptime || '';
      }
    } catch {
      // non-fatal
    }

    if (config.monitoringMode === 'ip_static') {
      const targets = parseStaticIpTargets(config.staticIps || []);
      const { arpByIp, queueByIp, leaseByIp } = await collectIpStaticMaps(client);
      let onlineStatic = 0;
      const pingDeadline = Date.now() + 2800;

      for (const t of targets) {
        const arp = arpByIp.get(t.ip);
        const queue = queueByIp.get(t.ip);
        const lease = leaseByIp.get(t.ip);
        if (isStaticTargetOnlineFast(arp, queue, lease)) {
          onlineStatic++;
          continue;
        }
        if (Date.now() < pingDeadline) {
          const ok = await pingStaticIpViaRouter(client, t.ip);
          if (ok) onlineStatic++;
        } else if (arp && arp.complete && arp.status !== 'failed') {
          onlineStatic++;
        }
      }
      activePppoeCount = onlineStatic;

      return {
        success: true,
        identity,
        version,
        boardName,
        uptime,
        activePppoeCount,
        message:
          targets.length > 0
            ? `Terhubung ke MikroTik "${identity}" (${version || 'RouterOS'}) · Mode IP Static (${onlineStatic}/${targets.length} IP aktif).`
            : `Terhubung ke MikroTik "${identity}" (${version || 'RouterOS'}) · Mode IP Static siap digunakan.`
      };
    }

    try {
      const activeRes = await client.exec(['/ppp/active/print', '=.proplist=.id,name,service'], 4000);
      activePppoeCount = activeRes.filter(
        (s) => s.reply === '!re' && (!s.attrs.service || s.attrs.service.toLowerCase() === 'pppoe')
      ).length;
    } catch {
      // non-fatal
    }

    return {
      success: true,
      identity,
      version,
      boardName,
      uptime,
      activePppoeCount,
      message: `Terhubung ke MikroTik "${identity}" (${version || 'RouterOS'}) · ${activePppoeCount} user PPPoE aktif.`
    };
  } finally {
    client.close();
  }
}

async function fetchSnapshotWithClient(
  client: RouterOsClient,
  config: MikrotikConnectionConfig,
  cachedMeta?: { identity: string; version: string; metaFetchedAtMs: number }
): Promise<MikrotikRouterSnapshot> {
  const now = Date.now();
  let identity = cachedMeta?.identity || config.host;
  let version = cachedMeta?.version || '';

  const shouldFetchMeta = !cachedMeta || cachedMeta.metaFetchedAtMs === 0 || now - cachedMeta.metaFetchedAtMs > 5 * 60_000;
  if (shouldFetchMeta) {
    try {
      const idRes = await client.exec(['/system/identity/print'], 3500);
      const idRow = idRes.find((s) => s.reply === '!re');
      if (idRow?.attrs.name) identity = idRow.attrs.name;
    } catch {
      // ignore
    }

    try {
      const resInfo = await client.exec(['/system/resource/print'], 3500);
      const resRow = resInfo.find((s) => s.reply === '!re');
      if (resRow?.attrs.version) version = resRow.attrs.version;
    } catch {
      // ignore
    }

    if (cachedMeta) {
      cachedMeta.identity = identity;
      cachedMeta.version = version;
      cachedMeta.metaFetchedAtMs = now;
    }
  }

  if (config.monitoringMode === 'ip_static') {
    const targets = parseStaticIpTargets(config.staticIps || []);
    const { arpByIp, queueByIp, leaseByIp } = await collectIpStaticMaps(client);
    const sessions: MikrotikRawPppoeSession[] = [];
    const secrets: MikrotikPppoeSecretEntry[] = [];
    const pingBudgetDeadline = Date.now() + 3400;

    for (const target of targets) {
      const arp = arpByIp.get(target.ip);
      const queue = queueByIp.get(target.ip);
      const lease = leaseByIp.get(target.ip);

      const mac =
        lease?.activeMac ||
        lease?.mac ||
        (arp?.mac && arp.mac !== '-' ? arp.mac : '') ||
        '-';
      const resolvedLabel =
        target.label ||
        lease?.comment ||
        lease?.hostName ||
        queue?.name ||
        arp?.comment ||
        '';

      secrets.push({
        pppoeUser: target.ip,
        callerId: mac === '-' ? '' : mac,
        comment: resolvedLabel
      });

      let isOnline = isStaticTargetOnlineFast(arp, queue, lease);
      if (!isOnline) {
        if (Date.now() < pingBudgetDeadline) {
          isOnline = await pingStaticIpViaRouter(client, target.ip);
        } else if (arp && arp.complete && arp.status !== 'failed') {
          isOnline = true;
        }
      }

      if (!isOnline) continue;

      const statusSource =
        lease && lease.status === 'bound' && !lease.blocked
          ? 'DHCP Bound'
          : queue && (queue.rxBps > 0 || queue.txBps > 0)
          ? 'Queue Aktif'
          : arp?.status === 'reachable'
          ? 'ARP Reachable'
          : 'Ping OK';

      sessions.push({
        sessionId: `static:${target.ip}`,
        pppoeUser: target.ip,
        customerLabel: resolvedLabel || target.ip,
        service: 'ip-static',
        callerId: mac,
        address: target.ip,
        uptime: '0s',
        uptimeSeconds: 0,
        encoding: resolvedLabel ? `IP Static · ${resolvedLabel} (${statusSource})` : `IP Static (${statusSource})`,
        interfaceName: arp?.interfaceName || queue?.name || (lease ? 'dhcp-lease' : 'static'),
        rxBytes: queue?.rxBytes || 0,
        txBytes: queue?.txBytes || 0,
        rxBps: queue?.rxBps || 0,
        txBps: queue?.txBps || 0
      });
    }

    return {
      identity,
      version,
      sessions,
      secrets,
      connectedSinceMs: client.getConnectedSinceMs() || undefined
    };
  }

    const activeRows = await client.exec(
      ['/ppp/active/print', '=.proplist=.id,name,service,caller-id,address,uptime,encoding,session-id'],
      5000
    );

    const pppoeActives = activeRows.filter(
      (s) => s.reply === '!re' && (!s.attrs.service || s.attrs.service.toLowerCase() === 'pppoe')
    );

    const ifaceMap = new Map<string, { name: string; rxBytes: number; txBytes: number }>();
    try {
      const ifaceRows = await client.exec(
        ['/interface/print', '=.proplist=.id,name,type,rx-byte,tx-byte'],
        5000
      );
      for (const s of ifaceRows) {
        if (s.reply !== '!re') continue;
        const name = String(s.attrs.name || '').trim();
        const type = String(s.attrs.type || '').toLowerCase();
        if (!name) continue;
        if (type === 'pppoe-in' || name.toLowerCase().includes('pppoe-')) {
          ifaceMap.set(name.toLowerCase(), {
            name,
            rxBytes: Math.max(0, Number(s.attrs['rx-byte']) || 0),
            txBytes: Math.max(0, Number(s.attrs['tx-byte']) || 0)
          });
        }
      }
    } catch {
      // fallback without interface stats
    }

    const matchedIfaceNames: string[] = [];
    const baseSessions = pppoeActives.map((s) => {
      const pppoeUser = String(s.attrs.name || '').trim();
      const matched = findMatchingPppoeInterface(pppoeUser, ifaceMap);
      const interfaceName = matched ? matched.name : `<pppoe-${pppoeUser}>`;
      if (matched) matchedIfaceNames.push(matched.name);
      return {
        sessionId: String(s.attrs['session-id'] || s.attrs['.id'] || pppoeUser),
        pppoeUser,
        service: String(s.attrs.service || 'pppoe'),
        callerId: String(s.attrs['caller-id'] || '-'),
        address: String(s.attrs.address || '-'),
        uptime: String(s.attrs.uptime || '0s'),
        uptimeSeconds: parseMikrotikUptimeToSeconds(s.attrs.uptime || ''),
        encoding: String(s.attrs.encoding || ''),
        interfaceName,
        rxBytes: matched?.rxBytes || 0,
        txBytes: matched?.txBytes || 0
      };
    });

    // Query realtime bps via /interface/monitor-traffic =once= in safe chunks
    const trafficByIface = new Map<string, { rxBps: number; txBps: number }>();
    const uniqueIfaces = Array.from(new Set(matchedIfaceNames));
    const chunkSize = 35;

    for (let i = 0; i < uniqueIfaces.length; i += chunkSize) {
      const batch = uniqueIfaces.slice(i, i + chunkSize);
      if (batch.length === 0) continue;
      try {
        const monRows = await client.exec(
          ['/interface/monitor-traffic', `=interface=${batch.join(',')}`, '=once='],
          4500
        );
        for (const r of monRows) {
          if (r.reply !== '!re') continue;
          const ifaceName = String(r.attrs.name || '').trim().toLowerCase();
          if (!ifaceName) continue;
          trafficByIface.set(ifaceName, {
            rxBps: Math.max(0, Number(r.attrs['rx-bits-per-second']) || 0),
            txBps: Math.max(0, Number(r.attrs['tx-bits-per-second']) || 0)
          });
        }
      } catch {
        // Fallback: delta bytes calculation in server poller will supply bps if monitor-traffic rejects batch
      }
    }

    const sessions: MikrotikRawPppoeSession[] = baseSessions.map((item) => {
      const liveTraffic = trafficByIface.get(item.interfaceName.toLowerCase());
      return {
        ...item,
        rxBps: liveTraffic ? liveTraffic.rxBps : 0,
        txBps: liveTraffic ? liveTraffic.txBps : 0
      };
    });

    const secrets: MikrotikPppoeSecretEntry[] = [];
    try {
      const secretRows = await client.exec(
        ['/ppp/secret/print', '=.proplist=name,service,caller-id,comment,disabled'],
        4500
      );
      for (const sr of secretRows) {
        if (sr.reply !== '!re') continue;
        const service = String(sr.attrs.service || '').toLowerCase();
        if (service && service !== 'pppoe' && service !== 'any') continue;
        const name = String(sr.attrs.name || '').trim();
        if (!name) continue;
        secrets.push({
          pppoeUser: name,
          callerId: String(sr.attrs['caller-id'] || ''),
          comment: String(sr.attrs.comment || '')
        });
      }
    } catch {
      // non-fatal if router user does not have ppp secret read policy
    }

    return {
      identity,
      version,
      sessions,
      secrets,
      connectedSinceMs: client.getConnectedSinceMs() || undefined
    };
}

export async function fetchMikrotikPppoeSnapshot(
  config: MikrotikConnectionConfig,
  routerId?: number
): Promise<MikrotikRouterSnapshot> {
  if (routerId && Number.isFinite(routerId) && routerId > 0) {
    return runWithPersistentClient(routerId, config, async (client, entry) => {
      return await fetchSnapshotWithClient(client, config, entry);
    });
  }

  const client = new RouterOsClient();
  try {
    await client.connect(config);
    return await fetchSnapshotWithClient(client, config);
  } finally {
    client.close();
  }
}
