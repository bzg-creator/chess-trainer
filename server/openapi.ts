// Спецификация OpenAPI 3.1 для Swagger UI (/api/docs). Описаны маршруты аккаунтов, поиска, друзей,
// сообщений и задачи дня. События Socket.IO OpenAPI не описывает: они в README, раздел «Socket.IO».

const err = (example: string) => ({
  description: example,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, example: { error: example } } },
});
const json = (schema: object, example?: unknown) => ({
  content: { 'application/json': { schema, ...(example === undefined ? {} : { example }) } },
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

// Маршрут, где нужна сессия; для POST/PUT/DELETE еще и заголовок X-CSRF-Token.
const session = [{ cookieAuth: [] }];
const sessionCsrf = [{ cookieAuth: [], csrfToken: [] }];
const r401 = { 401: err('Нужно войти в аккаунт') };
const r403csrf = { 403: err('Нет или неверный заголовок X-CSRF-Token') };

const me = { publicId: 'CT-7K2M9QXD', nickname: 'Аня', email: 'anya@example.test', createdAt: '2026-12-09T08:00:00.000Z' };
const friend = { publicId: 'CT-4HB8W1ZR', nickname: 'Борис' };
const message = { id: 12, from: 'CT-7K2M9QXD', to: 'CT-4HB8W1ZR', body: 'Сыграем итальянскую?', createdAt: '2026-12-09T08:05:00.000Z' };
const publicIdParam = {
  name: 'publicId',
  in: 'path',
  required: true,
  description: 'Публичный ID собеседника (регистр не важен)',
  schema: { type: 'string', example: 'CT-4HB8W1ZR' },
};

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Chess Trainer API',
    version: '0.2.0',
    description: [
      'API шахматного тренера: аккаунты, друзья, личные сообщения, задача дня.',
      '',
      '**Как проверить защищенный маршрут:**',
      '1. `POST /api/auth/register` (или `/api/auth/login`) → **Try it out** → **Execute**. Сервер ставит HttpOnly-cookie `ct_sid`, браузер сам будет присылать ее дальше.',
      '2. Скопируйте `csrfToken` из ответа. Нажмите **Authorize** вверху, вставьте токен в поле `csrfToken`.',
      '3. Теперь работают `GET /api/me` и все POST/DELETE: cookie говорит, *кто* вы, а X-CSRF-Token доказывает, что запрос пришел с нашего сайта.',
      '',
      'Swagger UI открыт на том же адресе, что и API, поэтому cookie общие. Выйти: `POST /api/auth/logout`.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'Этот сервер' }],
  tags: [
    { name: 'Аккаунт', description: 'Регистрация, вход, выход, профиль' },
    { name: 'Поиск', description: 'Поиск игроков по нику и публичному ID' },
    { name: 'Друзья', description: 'Заявки в друзья' },
    { name: 'Сообщения', description: 'Диалоги один на один между друзьями' },
    { name: 'Задача дня', description: 'Прокси к Lichess с кэшем и таймаутом' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'ct_sid',
        description: 'Сессия. Ставится сервером при входе; HttpOnly, поэтому вручную вводить не нужно.',
      },
      csrfToken: {
        type: 'apiKey',
        in: 'header',
        name: 'X-CSRF-Token',
        description: 'csrfToken из ответа входа, регистрации или GET /api/me. Нужен для POST, PUT, DELETE.',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string' },
          field: { type: 'string', description: 'Поле формы с ошибкой' },
          retryAfter: { type: 'integer', description: 'Секунд до следующей попытки (429, 503)' },
          reason: { type: 'string' },
        },
      },
      Me: {
        type: 'object',
        properties: {
          publicId: { type: 'string', example: me.publicId },
          nickname: { type: 'string', example: me.nickname },
          email: { type: 'string', description: 'Только в своем профиле', example: me.email },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Session: {
        type: 'object',
        properties: { user: ref('Me'), csrfToken: { type: 'string', example: 'q9V1n2...' } },
      },
      PublicUser: {
        type: 'object',
        properties: { publicId: { type: 'string' }, nickname: { type: 'string' } },
      },
      UserCard: {
        allOf: [
          ref('PublicUser'),
          {
            type: 'object',
            properties: {
              relation: { type: 'string', enum: ['self', 'friends', 'outgoing', 'incoming', 'none'] },
            },
          },
        ],
      },
      FriendRequest: {
        type: 'object',
        properties: { id: { type: 'integer' }, user: ref('PublicUser'), createdAt: { type: 'string', format: 'date-time' } },
      },
      FriendsState: {
        type: 'object',
        properties: {
          friends: { type: 'array', items: { allOf: [ref('PublicUser'), { type: 'object', properties: { since: { type: 'string' } } }] } },
          incoming: { type: 'array', items: ref('FriendRequest') },
          outgoing: { type: 'array', items: ref('FriendRequest') },
        },
      },
      Message: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          from: { type: 'string', description: 'publicId отправителя' },
          to: { type: 'string', description: 'publicId получателя' },
          body: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Conversation: {
        type: 'object',
        properties: { user: ref('PublicUser'), lastMessage: { oneOf: [ref('Message'), { type: 'null' }] } },
      },
      DailyPuzzle: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          rating: { type: 'integer' },
          plays: { type: 'integer' },
          themes: { type: 'array', items: { type: 'string' } },
          fen: { type: 'string' },
          sideToMove: { type: 'string', enum: ['w', 'b'] },
          lastMove: { type: ['object', 'null'], properties: { from: { type: 'string' }, to: { type: 'string' } } },
          solution: { type: 'array', items: { type: 'string' }, description: 'Решение в SAN' },
          url: { type: 'string', description: 'Задача на lichess.org' },
          source: { type: 'string', const: 'lichess' },
          fetchedAt: { type: 'string', format: 'date-time' },
          stale: { type: 'boolean', description: 'true: Lichess недоступен, это сохраненная задача' },
        },
      },
    },
  },
  paths: {
    '/api/auth/register': {
      post: {
        tags: ['Аккаунт'],
        summary: 'Регистрация',
        description: 'Создает аккаунт и сразу входит: в ответе Set-Cookie ct_sid (HttpOnly) и csrfToken. Не больше 10 регистраций с IP в час.',
        requestBody: {
          required: true,
          ...json(
            {
              type: 'object',
              required: ['email', 'password', 'nickname'],
              properties: {
                email: { type: 'string', format: 'email' },
                password: { type: 'string', minLength: 8, maxLength: 128 },
                nickname: { type: 'string', minLength: 2, maxLength: 24 },
              },
            },
            { email: 'anya@example.test', password: 'correct-horse-42', nickname: 'Аня' },
          ),
        },
        responses: {
          201: { description: 'Аккаунт создан, сессия открыта', ...json(ref('Session'), { user: me, csrfToken: 'q9V1n2...' }) },
          400: err('Пароль: от 8 до 128 символов'),
          409: err('Этот email уже зарегистрирован'),
          429: err('Слишком много регистраций. Попробуйте через 1800 с.'),
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Аккаунт'],
        summary: 'Вход',
        description: 'Пароль сверяется с хэшем scrypt. После 5 неудачных попыток на email (или 10 с IP) за 15 минут: 429 и заголовок Retry-After.',
        requestBody: {
          required: true,
          ...json(
            { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } },
            { email: 'anya@example.test', password: 'correct-horse-42' },
          ),
        },
        responses: {
          200: { description: 'Вход выполнен, Set-Cookie ct_sid', ...json(ref('Session'), { user: me, csrfToken: 'q9V1n2...' }) },
          401: err('Неверный email или пароль'),
          429: err('Слишком много попыток входа. Попробуйте через 840 с.'),
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Аккаунт'],
        summary: 'Выход',
        description: 'Удаляет сессию на сервере и cookie; сокеты этой сессии отключаются.',
        security: sessionCsrf,
        responses: { 204: { description: 'Сессия закрыта' }, ...r403csrf },
      },
    },
    '/api/me': {
      get: {
        tags: ['Аккаунт'],
        summary: 'Мой профиль',
        description: 'Ник, публичный ID и email (email виден только владельцу). Заодно отдает csrfToken текущей сессии.',
        security: session,
        responses: { 200: { description: 'Профиль', ...json(ref('Session'), { user: me, csrfToken: 'q9V1n2...' }) }, ...r401 },
      },
    },
    '/api/users/search': {
      get: {
        tags: ['Поиск'],
        summary: 'Поиск по нику',
        description: 'Подстрока без учета регистра. Ники не уникальны, поэтому ответ: массив (до 20). Email не отдается.',
        security: session,
        parameters: [{ name: 'nick', in: 'query', required: true, schema: { type: 'string', minLength: 2 }, example: 'бор' }],
        responses: {
          200: { description: 'Найденные игроки', ...json({ type: 'array', items: ref('UserCard') }, [{ ...friend, relation: 'none' }]) },
          400: err('Введите от 2 до 24 символов ника'),
          ...r401,
        },
      },
    },
    '/api/users/{publicId}': {
      get: {
        tags: ['Поиск'],
        summary: 'Игрок по публичному ID',
        description: 'Только точное совпадение. Нет такого ID: 404.',
        security: session,
        parameters: [publicIdParam],
        responses: {
          200: { description: 'Игрок', ...json(ref('UserCard'), { ...friend, relation: 'none' }) },
          404: err('Игрок с таким ID не найден'),
          ...r401,
        },
      },
    },
    '/api/friends': {
      get: {
        tags: ['Друзья'],
        summary: 'Друзья и заявки',
        security: session,
        responses: {
          200: {
            description: 'Друзья, входящие и исходящие заявки',
            ...json(ref('FriendsState'), {
              friends: [{ ...friend, since: '2026-12-09T08:02:00.000Z' }],
              incoming: [],
              outgoing: [{ id: 3, user: { publicId: 'CT-9QX2M7KD', nickname: 'Вера' }, createdAt: '2026-12-09T08:03:00.000Z' }],
            }),
          },
          ...r401,
        },
      },
    },
    '/api/friends/requests': {
      post: {
        tags: ['Друзья'],
        summary: 'Отправить заявку',
        security: sessionCsrf,
        requestBody: { required: true, ...json({ type: 'object', required: ['publicId'], properties: { publicId: { type: 'string' } } }, { publicId: friend.publicId }) },
        responses: {
          201: { description: 'Заявка создана', ...json(ref('FriendRequest'), { id: 2, user: friend, createdAt: '2026-12-09T08:01:00.000Z' }) },
          400: err('Нельзя добавить в друзья себя'),
          404: err('Игрок с таким ID не найден'),
          409: err('Заявка уже отправлена'),
          ...r401,
          ...r403csrf,
        },
      },
    },
    '/api/friends/requests/{id}/accept': {
      post: {
        tags: ['Друзья'],
        summary: 'Принять заявку',
        description: 'Может только получатель.',
        security: sessionCsrf,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Обновленный список', ...json(ref('FriendsState')) }, 404: err('Заявка не найдена'), ...r401, ...r403csrf },
      },
    },
    '/api/friends/requests/{id}/decline': {
      post: {
        tags: ['Друзья'],
        summary: 'Отклонить заявку',
        security: sessionCsrf,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Обновленный список', ...json(ref('FriendsState')) }, 404: err('Заявка не найдена'), ...r401, ...r403csrf },
      },
    },
    '/api/friends/requests/{id}': {
      delete: {
        tags: ['Друзья'],
        summary: 'Отозвать свою заявку',
        security: sessionCsrf,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 204: { description: 'Заявка отозвана' }, 404: err('Заявка не найдена'), ...r401, ...r403csrf },
      },
    },
    '/api/conversations': {
      get: {
        tags: ['Сообщения'],
        summary: 'Мои диалоги',
        description: 'Все друзья с последним сообщением, свежие сверху.',
        security: session,
        responses: { 200: { description: 'Диалоги', ...json({ type: 'array', items: ref('Conversation') }, [{ user: friend, lastMessage: message }]) }, ...r401 },
      },
    },
    '/api/conversations/{publicId}/messages': {
      get: {
        tags: ['Сообщения'],
        summary: 'История диалога',
        description: 'Без after: последние 50. С after: все сообщения новее этого id (так клиент догружает пропущенное после обрыва связи).',
        security: session,
        parameters: [publicIdParam, { name: 'after', in: 'query', required: false, schema: { type: 'integer', minimum: 0 }, example: 11 }],
        responses: {
          200: { description: 'Сообщения по возрастанию id', ...json({ type: 'object', properties: { messages: { type: 'array', items: ref('Message') } } }, { messages: [message] }) },
          403: err('Переписка доступна только друзьям'),
          404: err('Игрок с таким ID не найден'),
          ...r401,
        },
      },
      post: {
        tags: ['Сообщения'],
        summary: 'Отправить сообщение',
        description:
          'Сначала запись в SQLite, потом событие Socket.IO `dm:message` в комнату диалога. Не больше 30 сообщений в минуту.',
        security: sessionCsrf,
        parameters: [publicIdParam],
        requestBody: { required: true, ...json({ type: 'object', required: ['body'], properties: { body: { type: 'string', maxLength: 2000 } } }, { body: 'Сыграем итальянскую?' }) },
        responses: {
          201: { description: 'Сообщение сохранено', ...json(ref('Message'), message) },
          400: err('Сообщение: от 1 до 2000 символов'),
          403: err('Переписка доступна только друзьям'),
          404: err('Игрок с таким ID не найден'),
          429: err('Слишком часто. Подождите 20 с.'),
          ...r401,
        },
      },
    },
    '/api/puzzles/daily': {
      get: {
        tags: ['Задача дня'],
        summary: 'Задача дня с Lichess',
        description:
          'Сервер спрашивает https://lichess.org/api/puzzle/daily (таймаут 5 с), проверяет ответ, считает позицию и кэширует на 30 минут. ' +
          'Заголовок X-Cache: HIT, MISS или STALE. При сбое Lichess отдает сохраненную задачу (stale: true), а без нее: 503. Сессия не нужна.',
        responses: {
          200: {
            description: 'Задача',
            ...json(ref('DailyPuzzle'), {
              id: 'DNaRN',
              rating: 2041,
              plays: 25887,
              themes: ['endgame', 'mateIn3'],
              fen: '5k2/R2B4/1R1p4/3Pp3/4bp2/3r4/P4Pr1/5K2 b - - 0 43',
              sideToMove: 'b',
              lastMove: { from: 'b2', to: 'b6' },
              solution: ['Rg1+', 'Kxg1', 'Rd1+', 'Kh2', 'Rh1#'],
              url: 'https://lichess.org/training/DNaRN',
              source: 'lichess',
              fetchedAt: '2026-12-09T07:36:13.757Z',
              stale: false,
            }),
          },
          503: {
            description: 'Lichess недоступен или просит подождать (у него был 429)',
            ...json(ref('Error'), {
              error: 'Lichess просит подождать: слишком много запросов. Попробуйте через минуту.',
              reason: 'rate_limited',
              retryAfter: 60,
            }),
          },
        },
      },
    },
  },
};
