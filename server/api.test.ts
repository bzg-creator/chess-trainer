// Интеграционные проверки API: настоящий Express + Socket.IO на свободном порту, база во временном файле.
// Три аккаунта: Аня и Борис дружат и переписываются, Вера (третья) не должна ни читать, ни получать их сообщения.
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { migrate, openDb, ROOT } from './db.ts';
import { attachRealtime } from './realtime.ts';
import { seedLessons, seedOpenings } from './seed.ts';
import type { Message } from '../src/shared/types.ts';

const dir = mkdtempSync(join(tmpdir(), 'chess-api-'));
let server: Server;
let base = '';
let realtime: ReturnType<typeof attachRealtime>;
const dbs: { close(): void }[] = [];
// Аккаунтов в тестах больше, чем разрешено регистраций с одного IP за час.
process.env.REGISTER_LIMIT_IP = '100';

/** Клиент с «банкой» cookie и CSRF-токеном: как браузер, только в коде. */
class Client {
  cookie = '';
  csrf = '';
  publicId = '';
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(this.csrf && method !== 'GET' ? { 'X-CSRF-Token': this.csrf } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
  }
  async register(email: string, nickname: string, password = 'password-123') {
    const r = await this.call('POST', '/api/auth/register', { email, nickname, password });
    expect(r.status).toBe(201);
    this.csrf = r.json.csrfToken;
    this.publicId = r.json.user.publicId;
    return r;
  }
  socket(extra: Record<string, string> = {}): Socket {
    return connect(base, { path: '/socket.io', transports: ['websocket'], extraHeaders: { cookie: this.cookie, ...extra }, reconnection: false });
  }
}

const once = <T>(s: Socket, ev: string) => new Promise<T>((r) => s.once(ev, r as (v: T) => void));
const connected = (s: Socket) =>
  new Promise<void>((res, rej) => {
    s.once('connect', () => res());
    s.once('connect_error', rej);
  });
const join_ = (s: Socket, publicId: string) =>
  new Promise<{ ok: boolean; error?: string }>((r) => s.emit('dm:join', { publicId }, r));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  const db = openDb(join(dir, 'test.db'));
  dbs.push(db);
  migrate(db);
  seedOpenings(db);
  seedLessons(db);
  const bus = new EventEmitter();
  const app = createApp(db, { bus, docs: true, auth: { onLogout: (h) => realtime.dropSession(h) } });
  server = createServer(app);
  realtime = attachRealtime(server, db, bus);
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await realtime.close();
  await new Promise((r) => server.close(r));
  for (const d of dbs) d.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('миграция старого общего прогресса', () => {
  it('сохраняет данные в legacy_* и не отдает их новому аккаунту', () => {
    const path = join(dir, 'legacy.db');
    const db = openDb(path);
    // база как до аккаунтов: только 001 и 002
    db.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    for (const f of ['001_catalog.sql', '002_progress.sql']) {
      db.exec(readFileSync(join(ROOT, 'server', 'migrations', f), 'utf8'));
      db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(f, 'x');
    }
    db.prepare("INSERT INTO line_progress VALUES ('italian', 'giuoco-piano-d4', 3, 2, '2026-12-07')").run();
    db.prepare("INSERT INTO app_state VALUES ('last_lesson', '{\"lessonSlug\":\"italian\",\"tab\":\"training\"}', '2026-12-07')").run();
    expect(migrate(db)).toEqual(['003_accounts.sql', '004_social.sql']);
    expect(db.prepare('SELECT attempts, successes FROM legacy_line_progress').all()).toEqual([{ attempts: 3, successes: 2 }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM legacy_last_lesson').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM line_progress').get()).toEqual({ n: 0 });
    db.close();
  });
});

describe('аккаунты', () => {
  it('регистрация, профиль, выход, вход; email только у владельца', async () => {
    const a = new Client();
    const reg = await a.register('Anya@Example.test', 'Аня');
    expect(reg.json.user).toMatchObject({ nickname: 'Аня', email: 'anya@example.test' });
    expect(reg.json.user.publicId).toMatch(/^CT-[0-9A-Z]{8}$/);
    expect(reg.headers.get('set-cookie')).toMatch(/ct_sid=.+HttpOnly/i);
    expect((await a.call('GET', '/api/me')).json.user.email).toBe('anya@example.test');

    expect((await a.call('POST', '/api/auth/logout')).status).toBe(204);
    expect((await a.call('GET', '/api/me')).status).toBe(401);
    a.csrf = '';
    const login = await a.call('POST', '/api/auth/login', { email: 'anya@example.test', password: 'password-123' });
    expect(login.status).toBe(200);
    expect(login.json.user.publicId).toBe(reg.json.user.publicId);

    expect((await new Client().call('POST', '/api/auth/register', { email: 'anya@example.test', nickname: 'Аня2', password: 'password-123' })).status).toBe(409);
    expect((await new Client().call('POST', '/api/auth/register', { email: 'x@example.test', nickname: 'X', password: 'short' })).status).toBe(400);
  });

  it('пароль хранится как scrypt-хэш, а не текстом', () => {
    const db = openDb(join(dir, 'test.db'));
    const row = db.prepare("SELECT password_hash FROM users WHERE email = 'anya@example.test'").get() as { password_hash: string };
    expect(row.password_hash).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(row.password_hash).not.toContain('password-123');
    db.close();
  });

  it('после 5 неверных паролей на email: 429 и Retry-After', async () => {
    const c = new Client();
    await c.register('limit@example.test', 'Лимит');
    const guest = new Client();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await guest.call('POST', '/api/auth/login', { email: 'limit@example.test', password: 'wrong-' + i })).status);
    expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
    const r = await guest.call('POST', '/api/auth/login', { email: 'limit@example.test', password: 'password-123' });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('CSRF: без заголовка и с чужого сайта запросы, меняющие данные, отклоняются', async () => {
    const c = new Client();
    await c.register('csrf@example.test', 'Ксения');
    const token = c.csrf;
    c.csrf = '';
    expect((await c.call('DELETE', '/api/progress')).status).toBe(403);
    expect((await c.call('DELETE', '/api/progress', undefined, { 'X-CSRF-Token': 'wrong' })).status).toBe(403);
    c.csrf = token;
    expect((await c.call('DELETE', '/api/progress', undefined, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await c.call('DELETE', '/api/progress')).status).toBe(200);
  });
});

describe('личный прогресс', () => {
  it('у каждого свой, сброс трогает только свой, гость получает 401', async () => {
    const p = new Client();
    const q = new Client();
    await p.register('p@example.test', 'Петр');
    await q.register('q@example.test', 'Ольга');
    await p.call('POST', '/api/progress/attempt', { lessonSlug: 'italian', lineSlug: 'giuoco-piano-d4', success: true });
    await p.call('PUT', '/api/progress/last', { lessonSlug: 'italian', tab: 'training', lineSlug: null });
    expect((await p.call('GET', '/api/progress')).json.lines).toHaveLength(1);
    expect((await q.call('GET', '/api/progress')).json).toEqual({ last: null, lines: [] });
    await q.call('DELETE', '/api/progress');
    expect((await p.call('GET', '/api/progress')).json.lines).toHaveLength(1);
    expect((await new Client().call('GET', '/api/progress')).status).toBe(401);
    // уроки открыты и гостю
    expect((await new Client().call('GET', '/api/lessons/italian')).status).toBe(200);
  });
});

describe('поиск, друзья, сообщения: два участника и третий аккаунт', () => {
  const anya = new Client();
  const boris = new Client();
  const vera = new Client();
  const boris2 = new Client();

  beforeAll(async () => {
    await anya.register('anya2@example.test', 'Аня Б');
    await boris.register('boris@example.test', 'Борис');
    await vera.register('vera@example.test', 'Вера');
    await boris2.register('boris2@example.test', 'борис');
  });

  it('по нику несколько совпадений без email, по ID точное, неизвестный ID: 404', async () => {
    const r = await anya.call('GET', '/api/users/search?nick=' + encodeURIComponent('БОР'));
    expect(r.status).toBe(200);
    expect(r.json.map((u: { nickname: string }) => u.nickname).sort()).toEqual(['Борис', 'борис']);
    expect(JSON.stringify(r.json)).not.toContain('@');
    const byId = await anya.call('GET', '/api/users/' + boris.publicId.toLowerCase());
    expect(byId.json).toEqual({ publicId: boris.publicId, nickname: 'Борис', relation: 'none' });
    expect((await anya.call('GET', '/api/users/CT-00000000')).status).toBe(404);
    expect((await anya.call('GET', '/api/users/' + boris.publicId.slice(0, 7))).status).toBe(404);
    expect((await new Client().call('GET', '/api/users/search?nick=bor')).status).toBe(401);
  });

  it('заявка: входящая и исходящая, принять может только получатель', async () => {
    const sent = await anya.call('POST', '/api/friends/requests', { publicId: boris.publicId });
    expect(sent.status).toBe(201);
    expect((await anya.call('POST', '/api/friends/requests', { publicId: boris.publicId })).status).toBe(409);
    expect((await anya.call('POST', '/api/friends/requests', { publicId: anya.publicId })).status).toBe(400);
    expect((await anya.call('GET', '/api/friends')).json.outgoing[0].user.publicId).toBe(boris.publicId);
    expect((await boris.call('GET', '/api/friends')).json.incoming[0].id).toBe(sent.json.id);
    // ни отправитель, ни третий принять не могут
    expect((await anya.call('POST', `/api/friends/requests/${sent.json.id}/accept`)).status).toBe(404);
    expect((await vera.call('POST', `/api/friends/requests/${sent.json.id}/accept`)).status).toBe(404);
    const ok = await boris.call('POST', `/api/friends/requests/${sent.json.id}/accept`);
    expect(ok.json.friends.map((f: { publicId: string }) => f.publicId)).toEqual([anya.publicId]);
    // Вера отправляет Борису, Борис отклоняет
    const v = await vera.call('POST', '/api/friends/requests', { publicId: boris.publicId });
    expect((await boris.call('POST', `/api/friends/requests/${v.json.id}/decline`)).json.incoming).toEqual([]);
  });

  it('сообщение: сначала в базе, потом событие; третий не читает и не получает', async () => {
    const sb = boris.socket();
    const sv = vera.socket();
    await Promise.all([connected(sb), connected(sv)]);
    expect(await join_(sb, anya.publicId)).toEqual({ ok: true });
    // Вера пытается подписаться на диалог Ани и Бориса: сервер не пускает в комнату
    expect(await join_(sv, anya.publicId)).toEqual({ ok: false, error: 'forbidden' });
    expect(await join_(sv, boris.publicId)).toEqual({ ok: false, error: 'forbidden' });
    const leaked: Message[] = [];
    sv.on('dm:message', (m: Message) => leaked.push(m));

    const got = once<Message>(sb, 'dm:message');
    const sent = await anya.call('POST', `/api/conversations/${boris.publicId}/messages`, { body: 'Привет! Сыграем?' });
    expect(sent.status).toBe(201);
    expect(await got).toEqual(sent.json);

    // HTTP: Вера не читает и не пишет в чужой диалог
    expect((await vera.call('GET', `/api/conversations/${anya.publicId}/messages`)).status).toBe(403);
    expect((await vera.call('POST', `/api/conversations/${anya.publicId}/messages`, { body: 'я тут' })).status).toBe(403);
    expect((await new Client().call('GET', `/api/conversations/${anya.publicId}/messages`)).status).toBe(401);
    await sleep(150);
    expect(leaked).toEqual([]);

    // история из базы (как после перезагрузки страницы)
    const hist = await boris.call('GET', `/api/conversations/${anya.publicId}/messages`);
    expect(hist.json.messages.map((m: Message) => m.body)).toEqual(['Привет! Сыграем?']);
    expect((await anya.call('GET', '/api/conversations')).json[0].lastMessage.body).toBe('Привет! Сыграем?');
    sb.close();
    sv.close();
  });

  it('после обрыва связи клиент догружает пропущенное через ?after=', async () => {
    const hist = await boris.call('GET', `/api/conversations/${anya.publicId}/messages`);
    const lastId = hist.json.messages.at(-1).id;
    // Борис офлайн: сокета нет. Аня пишет два сообщения.
    await anya.call('POST', `/api/conversations/${boris.publicId}/messages`, { body: 'Ты тут?' });
    await anya.call('POST', `/api/conversations/${boris.publicId}/messages`, { body: 'Жду ответ' });
    const missed = await boris.call('GET', `/api/conversations/${anya.publicId}/messages?after=${lastId}`);
    expect(missed.json.messages.map((m: Message) => m.body)).toEqual(['Ты тут?', 'Жду ответ']);
    expect((await boris.call('GET', `/api/conversations/${anya.publicId}/messages?after=abc`)).status).toBe(400);
  });

  it('сокет без сессии или с чужого сайта не подключается; выход рвет сокет', async () => {
    await expect(connected(new Client().socket())).rejects.toThrow('unauthorized');
    await expect(connected(anya.socket({ origin: 'https://evil.example' }))).rejects.toThrow('forbidden');
    const tmp = new Client();
    await tmp.register('tmp@example.test', 'Временный');
    const s = tmp.socket();
    await connected(s);
    const gone = once<string>(s, 'disconnect');
    await tmp.call('POST', '/api/auth/logout');
    expect(await gone).toBe('io server disconnect');
  });
});

describe('задача дня', () => {
  let stub: Server;
  let mode: 'ok' | '429' | 'slow' | 'junk' = 'ok';
  let hits = 0;
  const fixture = readFileSync(join(ROOT, 'server', 'fixtures', 'lichess-daily.json'), 'utf8');

  beforeAll(async () => {
    stub = createServer((_req, res) => {
      hits++;
      if (mode === '429') return void res.writeHead(429, { 'Retry-After': '60' }).end();
      if (mode === 'slow') return void setTimeout(() => res.end(fixture), 2000);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(mode === 'junk' ? '{"game":{}}' : fixture);
    });
    await new Promise<void>((r) => stub.listen(0, r));
    process.env.LICHESS_URL = `http://localhost:${(stub.address() as AddressInfo).port}`;
    process.env.LICHESS_TIMEOUT_MS = '300';
  });
  afterAll(() => {
    stub.close();
    delete process.env.LICHESS_URL;
    delete process.env.LICHESS_TIMEOUT_MS;
  });

  // У каждого приложения свой кэш, поэтому для каждого случая отдельный сервер.
  async function freshApp() {
    const db = openDb(join(dir, 'test.db'));
    dbs.push(db);
    const s = createServer(createApp(db));
    await new Promise<void>((r) => s.listen(0, r));
    const url = `http://localhost:${(s.address() as AddressInfo).port}/api/puzzles/daily`;
    return { get: () => fetch(url), close: () => s.close() };
  }

  it('успех: позиция, рейтинг, ссылка; второй запрос из кэша', async () => {
    mode = 'ok';
    hits = 0;
    const app = await freshApp();
    const r = await app.get();
    expect(r.status).toBe(200);
    expect(r.headers.get('x-cache')).toBe('MISS');
    const p = await r.json();
    expect(p).toMatchObject({ id: 'DNaRN', rating: 2041, sideToMove: 'b', url: 'https://lichess.org/training/DNaRN', stale: false });
    expect(p.solution[0]).toBe('Rg1+');
    expect((await app.get()).headers.get('x-cache')).toBe('HIT');
    expect(hits).toBe(1);
    app.close();
  });

  it('429 от Lichess: 503 с Retry-After, минуту Lichess не трогаем', async () => {
    mode = '429';
    hits = 0;
    const app = await freshApp();
    const r = await app.get();
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('60');
    expect((await r.json()).reason).toBe('rate_limited');
    await app.get();
    expect(hits).toBe(1);
    app.close();
  });

  it('таймаут и неверный формат: 503 с понятным текстом', async () => {
    mode = 'slow';
    const a = await freshApp();
    const t0 = Date.now();
    const r = await a.get();
    expect(r.status).toBe(503);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect((await r.json()).reason).toBe('unavailable');
    a.close();
    mode = 'junk';
    const b = await freshApp();
    expect((await (await b.get()).json()).reason).toBe('invalid');
    b.close();
  });
});
