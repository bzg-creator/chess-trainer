// Аккаунты: хэши паролей, серверные сессии в HttpOnly-cookie, защита от CSRF и ограничение попыток входа.
//
// Путь запроса: браузер присылает cookie ct_sid → loadUser находит сессию в таблице sessions
// и кладет пользователя в req.user → маршрут берет user.id только оттуда, никогда из тела запроса.
import { createHash, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Me } from '../src/shared/types.ts';

// ---------- Пароли ----------
// scrypt из node:crypto (реализация OpenSSL): стойкая к перебору функция с большим расходом памяти.
// Параметры по рекомендации OWASP: N = 2^17, r = 8, p = 1 (≈128 МБ и ≈0,3 с на проверку).
// Параметры и соль хранятся в самой строке хэша, поэтому их можно поднять позже без миграции.
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, keylen: 32 };

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password.normalize('NFKC'), salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}
const mem = (N: number, r: number) => 128 * N * r * 2;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p, keylen } = SCRYPT;
  const key = await scrypt(password, salt, keylen, { N, r, p, maxmem: mem(N, r) });
  return ['scrypt', N, r, p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash || ![n, r, p].every((v) => /^\d{1,7}$/.test(v))) return false;
  const expected = Buffer.from(hash, 'base64url');
  const N = Number(n);
  const R = Number(r);
  const key = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length, { N, r: R, p: Number(p), maxmem: mem(N, R) });
  return timingSafeEqual(key, expected);
}

// Хэш-заглушка: если email не найден, все равно считаем scrypt, чтобы по времени ответа
// нельзя было узнать, зарегистрирован ли адрес.
let dummyHash: Promise<string> | null = null;
const dummy = () => (dummyHash ??= hashPassword('not-a-real-password'));
/** Считаем заглушку при старте, чтобы и первый вход после запуска не отличался по времени. */
export const warmUpAuth = () => void dummy();

// ---------- Публичный ID ----------
// Без похожих знаков (нет I, L, O, U): ID удобно продиктовать и переписать.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PUBLIC_ID = /^CT-[0-9A-HJKMNP-TV-Z]{8}$/;
export function newPublicId(): string {
  let s = 'CT-';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}
export const normalizePublicId = (v: string) => v.trim().toUpperCase();

// ---------- Cookie и сессии ----------
export const SESSION_COOKIE = 'ct_sid';
const SESSION_DAYS = 30;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* битая cookie: пропускаем */
    }
  }
  return out;
}

export interface SessionUser {
  id: number;
  publicId: string;
  nickname: string;
  email: string;
  createdAt: string;
  csrfToken: string;
  tokenHash: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser;
  }
}

interface UserRow {
  id: number;
  public_id: string;
  nickname: string;
  email: string;
  password_hash: string;
  created_at: string;
}

export const toMe = (u: Pick<SessionUser, 'publicId' | 'nickname' | 'email' | 'createdAt'>): Me => ({
  publicId: u.publicId,
  nickname: u.nickname,
  email: u.email,
  createdAt: u.createdAt,
});

/** Пользователь по значению cookie: для HTTP (loadUser) и для Socket.IO (рукопожатие). */
export function userFromCookieHeader(db: DatabaseSync, header: string | undefined): SessionUser | null {
  const token = parseCookies(header)[SESSION_COOKIE];
  if (!token || token.length > 128) return null;
  const tokenHash = sha256(token);
  const row = db.prepare(
    `SELECT u.id, u.public_id, u.nickname, u.email, u.created_at, s.csrf_token
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).get(tokenHash, new Date().toISOString()) as (Omit<UserRow, 'password_hash'> & { csrf_token: string }) | undefined;
  if (!row) return null;
  return {
    id: row.id,
    publicId: row.public_id,
    nickname: row.nickname,
    email: row.email,
    createdAt: row.created_at,
    csrfToken: row.csrf_token,
    tokenHash,
  };
}

// ---------- Ограничение частоты ----------
/** Счетчик в памяти процесса: не больше limit событий за windowMs на ключ (IP, email, пользователь). */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private limit: number;
  private windowMs: number;
  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
    // Раз в окно выбрасываем устаревшие ключи: иначе каждый новый email или IP оставался бы в памяти навсегда.
    setInterval(() => this.sweep(), windowMs).unref();
  }
  private fresh(key: string): number[] {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }
  private sweep() {
    for (const key of [...this.hits.keys()]) this.fresh(key);
  }
  /** Сколько секунд ждать, если лимит уже исчерпан; 0 — можно. */
  retryAfter(key: string): number {
    const list = this.fresh(key);
    if (list.length < this.limit) return 0;
    return Math.max(1, Math.ceil((list[0] + this.windowMs - Date.now()) / 1000));
  }
  hit(key: string) {
    const list = this.fresh(key);
    list.push(Date.now());
    this.hits.set(key, list);
  }
  /** Снять последнюю отметку: попытка оказалась удачной и не должна считаться. */
  undo(key: string) {
    const list = this.fresh(key);
    list.pop();
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
  }
  reset(key: string) {
    this.hits.delete(key);
  }
}

function tooMany(res: Response, seconds: number, what: string) {
  res.setHeader('Retry-After', String(seconds));
  res.status(429).json({ error: `${what}. Попробуйте через ${seconds} с.`, retryAfter: seconds });
}

// ---------- Middleware ----------
export function loadUser(db: DatabaseSync) {
  return (req: Request, _res: Response, next: NextFunction) => {
    req.user = userFromCookieHeader(db, req.headers.cookie) ?? undefined;
    next();
  };
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: 'Нужно войти в аккаунт' });
  next();
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Совпадает ли Origin браузера с нашим сайтом (или с адресом из ALLOWED_ORIGINS). */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true; // не браузер (PowerShell, curl) или запрос с того же сайта без Origin
  const extra = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Защита запросов, меняющих данные (POST, PUT, PATCH, DELETE):
 * 1. Чужой сайт не может их отправить: проверяем Origin и Sec-Fetch-Site.
 * 2. Если есть сессия, нужен заголовок X-CSRF-Token, равный токену этой сессии. Чужой сайт его не знает:
 *    токен приходит только в теле ответа /api/me и /api/auth/login, а читать их может лишь наш сайт.
 * Cookie к тому же SameSite=Lax, а тела принимаем только JSON (обычная HTML-форма такое не отправит).
 */
export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  if (req.headers['sec-fetch-site'] === 'cross-site' || !originAllowed(req.headers.origin, req.headers.host)) {
    return void res.status(403).json({ error: 'Запрос с чужого сайта отклонен' });
  }
  if (req.user) {
    const sent = String(req.headers['x-csrf-token'] ?? '');
    const a = Buffer.from(sent);
    const b = Buffer.from(req.user.csrfToken);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return void res.status(403).json({ error: 'Нет или неверный заголовок X-CSRF-Token' });
    }
  }
  next();
}

// ---------- Маршруты ----------
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const NICK = /^[\p{L}\p{N}_ .-]{2,24}$/u;

export interface AuthHooks {
  /** Сессия закрыта: разорвать ее сокеты. */
  onLogout?: (tokenHash: string) => void;
}

export function authRouter(db: DatabaseSync, hooks: AuthHooks = {}) {
  const r = express.Router();
  // За 15 минут: 10 неудачных входов с одного IP, 5 на пару «email + IP» и 20 на один email со всех адресов.
  // Пара не дает чужому человеку запереть ваш аккаунт пятью ошибками; общий потолок ловит перебор с многих IP.
  // 10 регистраций с IP в час.
  const loginByIp = new RateLimiter(Number(process.env.LOGIN_LIMIT_IP ?? 10), 15 * 60_000);
  const loginByEmail = new RateLimiter(Number(process.env.LOGIN_LIMIT_EMAIL ?? 5), 15 * 60_000);
  const loginByEmailAll = new RateLimiter(Number(process.env.LOGIN_LIMIT_EMAIL_ALL ?? 20), 15 * 60_000);
  const registerByIp = new RateLimiter(Number(process.env.REGISTER_LIMIT_IP ?? 10), 60 * 60_000);

  function startSession(req: Request, res: Response, userId: number) {
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(24).toString('base64url');
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    db.prepare('INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
      sha256(token),
      userId,
      csrfToken,
      now.toISOString(),
      expires.toISOString(),
    );
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, // JavaScript страницы не видит cookie: XSS не украдет сессию
      sameSite: 'lax',
      secure: req.secure || process.env.COOKIE_SECURE === '1',
      path: '/',
      maxAge: SESSION_DAYS * 86_400_000,
    });
    return csrfToken;
  }

  const userRow = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;
  const rowToMe = (u: UserRow): Me => ({ publicId: u.public_id, nickname: u.nickname, email: u.email, createdAt: u.created_at });

  r.post('/auth/register', async (req, res) => {
    const ip = req.ip ?? '?';
    const wait = registerByIp.retryAfter(ip);
    if (wait) return tooMany(res, wait, 'Слишком много регистраций');
    const { email, password, nickname } = req.body ?? {};
    const mail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const nick = typeof nickname === 'string' ? nickname.trim().replace(/\s+/g, ' ') : '';
    if (!EMAIL.test(mail)) return void res.status(400).json({ error: 'Проверьте email', field: 'email' });
    if (!NICK.test(nick)) {
      return void res.status(400).json({ error: 'Ник: от 2 до 24 символов, буквы, цифры, пробел, точка, _ и -', field: 'nickname' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return void res.status(400).json({ error: 'Пароль: от 8 до 128 символов', field: 'password' });
    }
    registerByIp.hit(ip);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(mail)) {
      return void res.status(409).json({ error: 'Этот email уже зарегистрирован', field: 'email' });
    }
    const hash = await hashPassword(password);
    let id = 0;
    for (let i = 0; i < 5 && !id; i++) {
      try {
        const out = db.prepare('INSERT INTO users (public_id, nickname, nickname_lc, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          newPublicId(),
          nick,
          nick.toLocaleLowerCase('ru'),
          mail,
          hash,
          new Date().toISOString(),
        );
        id = Number(out.lastInsertRowid);
      } catch (e) {
        // Совпал публичный ID (редкость) — пробуем другой; email мог занять параллельный запрос.
        if (!String(e).includes('UNIQUE')) throw e;
        if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(mail)) {
          return void res.status(409).json({ error: 'Этот email уже зарегистрирован', field: 'email' });
        }
      }
    }
    if (!id) return void res.status(500).json({ error: 'Не удалось создать аккаунт' });
    const csrfToken = startSession(req, res, id);
    res.status(201).json({ user: rowToMe(userRow(id)), csrfToken });
  });

  r.post('/auth/login', async (req, res) => {
    const ip = req.ip ?? '?';
    const { email, password } = req.body ?? {};
    const mail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!mail || mail.length > 254 || typeof password !== 'string' || password.length > 128) {
      return void res.status(400).json({ error: 'Укажите email и пароль' });
    }
    const pair = `${mail}|${ip}`;
    const wait = Math.max(loginByIp.retryAfter(ip), loginByEmail.retryAfter(pair), loginByEmailAll.retryAfter(mail));
    if (wait) return tooMany(res, wait, 'Слишком много попыток входа');
    // Попытку считаем ДО проверки пароля: scrypt идет ~0,3 с, и пачка параллельных запросов
    // иначе успела бы пройти мимо лимита. Удачный вход отметку снимает.
    loginByIp.hit(ip);
    loginByEmail.hit(pair);
    loginByEmailAll.hit(mail);
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(mail) as UserRow | undefined;
    const ok = await verifyPassword(password, row?.password_hash ?? (await dummy()));
    if (!row || !ok) {
      // Одинаковый ответ для «нет такого email» и «неверный пароль».
      return void res.status(401).json({ error: 'Неверный email или пароль' });
    }
    loginByIp.undo(ip);
    loginByEmail.reset(pair);
    loginByEmailAll.undo(mail);
    const csrfToken = startSession(req, res, row.id);
    res.json({ user: rowToMe(row), csrfToken });
  });

  r.post('/auth/logout', (req, res) => {
    if (req.user) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.user.tokenHash);
      hooks.onLogout?.(req.user.tokenHash);
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.status(204).end();
  });

  r.get('/me', requireUser, (req, res) => {
    res.json({ user: toMe(req.user!), csrfToken: req.user!.csrfToken });
  });

  return r;
}
