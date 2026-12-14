# Шахматный тренер

**Сайт:** https://chess-trainer-1rns.onrender.com  
Бесплатный сервер Render засыпает без посетителей: первое открытие может занять около минуты.

Сайт для изучения дебютов: выбрать дебют, разобрать теорию по веткам, потренировать разные ответы бота и доиграть позицию со Stockfish.

- **Главная** (`/`): 3D-сцена с конем и королем (three.js), ссылки «Дебюты», «Гамбиты», «Защиты» и кнопка Train Now. На телефоне, при `prefers-reduced-motion` и без WebGL показывается статичный кадр.
- **Урок** (`/learn/:slug?tab=theory|training`): слева каталог с поиском, в центре доска и вкладки «Теория» и «Тренировка», справа чей ход, история партии и подсказка.
- **Раздел каталога** (`/learn?group=openings|gambits|defenses`).
- **Аккаунт** (`/register`, `/login`, `/profile`): ник, публичный ID с кнопкой «Скопировать», email (виден только владельцу), личный прогресс и его сброс.
- **Друзья** (`/friends`): поиск по нику или публичному ID, входящие и исходящие заявки.
- **Сообщения** (`/messages/:publicId`): диалоги один на один между друзьями, мгновенная доставка через Socket.IO.
- **Задача дня** (`/puzzle`): позиция, рейтинг и ссылка на задачу Lichess.

Гостю аккаунт не нужен: теория и тренировка с ботом открыты всем, прогресс гостя хранится в этом браузере (`localStorage`).

Стек: React 19, TypeScript, Vite, chess.js, three.js, Express 5, SQLite (`node:sqlite`, встроен в Node), Socket.IO 4, Swagger UI, Stockfish 19 lite single-thread (WASM в Web Worker).

## Запуск

Нужен Node.js 22.13 или новее (проверено на 24). Нативных модулей нет.

```powershell
npm install
npm run dev
```

- Сайт: http://localhost:5190 (Vite), API: http://localhost:5191 (`API_PORT`). Vite проксирует `/api` и `/socket.io`.
- **Swagger UI: http://localhost:5190/api/docs** (спецификация: http://localhost:5190/api/openapi.json).
- База создается сама в `var/chess.db`: при старте сервер применяет миграции, импортирует названия дебютов (один раз) и пересобирает каталог уроков из `data/lessons/*.json`. Прогресс не трогается.

Сборка и запуск собранной версии одним процессом:

```powershell
npm run build
npm start
```

`npm start` отдает сайт и API на http://localhost:5191.

## Команды

| Команда | Что делает |
| --- | --- |
| `npm run dev` | API и Vite вместе |
| `npm run build` | проверка типов и сборка в `dist/` |
| `npm start` | собранный сайт и API на одном порту |
| `npm run typecheck` | только проверка типов |
| `npm test` | unit-тесты логики урока и API: аккаунты, CSRF, друзья, сообщения с тремя аккаунтами, сокеты, задача дня (Vitest) |
| `npm run test:e2e` | браузерные сценарии (Playwright): собирает сайт и поднимает сервер на 5193 с базой `var/e2e.db` |
| `npm run validate` | проверка всех веток через chess.js и сверка с базой chess-openings |
| `npm run db:migrate` | применить миграции |
| `npm run db:seed` | переимпорт дебютов и уроков |
| `npm run db:reset` | удалить базу (вместе с прогрессом) и создать заново |
| `npm run db:claim-legacy -- CT-XXXXXXXX` | явно передать старый общий прогресс (до аккаунтов) одному аккаунту |
| `npm run capture:hero` | переснять статичные кадры главной (нужен `npm run dev`) |

Тестам e2e нужен браузер Playwright: `npx playwright install chromium`, если его нет.

## API: аккаунты, друзья, сообщения, задача дня

Полный список маршрутов с примерами тел запросов и ответов открыт в Swagger UI: **http://localhost:5190/api/docs** (при запущенном `npm run dev`). В собранной версии Swagger выключен; включить можно переменной `API_DOCS=1`.

| Маршрут | Сессия | Что делает |
| --- | --- | --- |
| `POST /api/auth/register` | нет | регистрация и сразу вход (201) |
| `POST /api/auth/login` | нет | вход (200), неверный пароль: 401, много попыток: 429 |
| `POST /api/auth/logout` | да + CSRF | выход (204) |
| `GET /api/me` | да | свой профиль с email и `csrfToken` |
| `GET /api/users/search?nick=…` | да | поиск по нику, может вернуть несколько игроков |
| `GET /api/users/:publicId` | да | игрок по ID, только точное совпадение, иначе 404 |
| `GET /api/friends` | да | друзья, входящие и исходящие заявки |
| `POST /api/friends/requests` | да + CSRF | отправить заявку (201) |
| `POST /api/friends/requests/:id/accept` и `/decline` | да + CSRF | принять или отклонить (только получатель) |
| `DELETE /api/friends/requests/:id` | да + CSRF | отозвать свою заявку (204) |
| `GET /api/conversations` | да | диалоги с последним сообщением |
| `GET /api/conversations/:publicId/messages?after=…` | да | история или только новее `after` |
| `POST /api/conversations/:publicId/messages` | да + CSRF | отправить сообщение (201) |
| `GET /api/progress`, `PUT /api/progress/last`, `POST /api/progress/attempt`, `DELETE /api/progress` | да (+ CSRF для изменений) | личный прогресс |
| `GET /api/puzzles/daily` | нет | задача дня с Lichess |

### Как устроена защита

- **Пароль** хранится как хэш scrypt (`node:crypto`, параметры OWASP: N = 2^17, r = 8, p = 1, своя соль у каждого пароля). Сам пароль нигде не записывается.
- **Сессия** живет на сервере в таблице `sessions`. Браузер получает cookie `ct_sid` с флагами `HttpOnly` (JavaScript страницы ее не видит) и `SameSite=Lax`. В базе лежит только SHA-256 токена.
- **Кто вы, сервер узнает только по cookie** (`loadUser` в `server/auth.ts`). Ни один маршрут не берет id пользователя из тела или адреса запроса.
- **CSRF.** Запросы POST, PUT и DELETE с чужого сайта отклоняются по заголовкам `Origin` и `Sec-Fetch-Site`. Вошедший пользователь должен еще прислать заголовок `X-CSRF-Token`, равный токену своей сессии. Токен приходит в ответе входа и `GET /api/me`, и прочитать его может только наш сайт.
- **Лимиты.** За 15 минут: 5 неудачных входов на пару «email + IP», 20 на email со всех адресов, 10 с одного IP. Попытка считается до проверки пароля, поэтому пачка параллельных запросов лимит не обходит. Еще: 10 регистраций с IP в час, 20 заявок в друзья в час, 60 поисков и 30 сообщений в минуту. Сверх лимита ответ 429 и заголовок `Retry-After`. На хостинге за прокси задайте `TRUST_PROXY=1`, иначе все посетители будут для лимитов одним IP.
- **Переписка.** Читать и писать можно только другу: это проверяют и HTTP-маршруты (403), и Socket.IO при входе в диалог.

### Как войти и проверить защищенный маршрут в Swagger

1. Откройте http://localhost:5190/api/docs.
2. `POST /api/auth/register` → **Try it out** → поправьте пример (свой email и ник) → **Execute**. Ответ 201, в нем `user` и `csrfToken`. Cookie `ct_sid` браузер сохранил сам: Swagger открыт на том же адресе, что и API.
3. `GET /api/me` → **Try it out** → **Execute**: 200 и ваш профиль. Откройте сайт в другом браузере без входа и сделайте то же: будет 401.
4. Для POST и DELETE скопируйте `csrfToken` из шага 2, нажмите **Authorize** вверху справа, вставьте токен в поле `csrfToken (apiKey)` → **Authorize** → **Close**. Без этого шага защищенный POST ответит 403.
5. Проверьте `POST /api/friends/requests` с публичным ID друга: ответ 201.

### Socket.IO: события

Соединение одно на вкладку (`src/lib/auth.tsx`), путь `/socket.io`. Подключиться можно только с действующей cookie `ct_sid` и только со своего сайта. Иначе ошибка `unauthorized` или `forbidden`.

| Событие | Кто отправляет | Данные | Что происходит |
| --- | --- | --- | --- |
| `dm:join` | клиент | `{ publicId }` и функция-ответ | сервер проверяет дружбу и добавляет сокет в комнату диалога. Ответ `{ ok: true }` или `{ ok: false, error: 'forbidden' }` |
| `dm:leave` | клиент | `{ publicId }` | выйти из комнаты диалога |
| `dm:message` | сервер | сообщение `{ id, from, to, body, createdAt }` | новое сообщение в диалоге. Отправляется только после записи в SQLite |
| `friends:update` | сервер | нет | заявку отправили, приняли или отклонили: страница «Друзья» перечитывает список |
| `conversations:update` | сервер | нет | в одном из ваших диалогов новое сообщение: список диалогов обновляется. Текст сюда не входит, он идет только в комнату диалога |

Сообщение отправляется обычным HTTP-запросом `POST /api/conversations/:publicId/messages`, а не через сокет. Так у отправки есть код ответа, лимит и CSRF-проверка, а сокет только доставляет уже сохраненное. После обрыва связи клиент снова отправляет `dm:join` и запрашивает `GET .../messages?after=<последний id>`, то есть все, что пришло без него.

**Как увидеть доставку в браузере.** Откройте диалог, затем DevTools (F12) → **Network** → фильтр **WS** → строка `socket.io/?EIO=4&transport=websocket` → вкладка **Messages**. Отправьте сообщение из второго браузера. Появится входящий кадр `42["dm:message",{"id":…,"body":"…"}]`. Чуть выше видно ваш `42…["dm:join",{"publicId":"CT-…"}]` и ответ сервера `43…[{"ok":true}]`. Цифры в начале кадра относятся к протоколу Socket.IO: 4 означает сообщение, 2 событие, 3 ответ на событие.

## Упражнение: два аккаунта, заявка и переписка

Нужен запущенный `npm run dev`. Аккаунты учебные: используйте адреса вида `…@example.test` и пароль, который больше нигде не используется.

1. **Два браузерных контекста.** Откройте http://localhost:5190 в обычном окне и в окне инкогнито (или в другом браузере). Cookie у них разные, поэтому это два разных пользователя.
2. **Регистрация.** В первом окне «Войти» → «Зарегистрироваться»: ник «Аня». Во втором окне ник «Борис».
3. **Свой профиль.** У Ани откройте профиль: там ник, публичный ID и email. Нажмите «Скопировать» рядом с ID.
4. **Поиск по ID.** У Бориса «Друзья» → вставьте ID Ани → «Найти» → «Добавить в друзья». Заявка появится у Бориса в «Исходящих», у Ани во «Входящих» без перезагрузки.
5. **Принять.** У Ани «Принять». Борис сразу увидит Аню в друзьях.
6. **Переписка.** У обоих «Сообщения» → диалог друг с другом. Напишите с одной стороны: сообщение мгновенно появится у другой. Перезагрузите страницу: история на месте, она в SQLite.
7. **Посмотрите на сеть** (раздел «Socket.IO» выше): кадр `dm:message` во вкладке WS и запрос `POST …/messages` с ответом 201 во вкладке Fetch/XHR.

### Тот же путь из PowerShell

Запрос к своему API: вход и профиль. `WebRequestSession` хранит cookie, как браузер.

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$r = Invoke-RestMethod -Method Post -Uri http://localhost:5190/api/auth/login -WebSession $s -ContentType 'application/json' -Body (@{ email = 'anya@example.test'; password = 'ваш-учебный-пароль' } | ConvertTo-Json)
Invoke-RestMethod http://localhost:5190/api/me -WebSession $s
```

Без сессии тот же адрес отвечает 401:

```powershell
try { Invoke-RestMethod http://localhost:5190/api/me } catch { $_.Exception.Response.StatusCode.value__ }
```

Защищенный POST: заявка в друзья по ID. Нужен заголовок с CSRF-токеном из ответа входа:

```powershell
Invoke-WebRequest -Method Post -Uri http://localhost:5190/api/friends/requests -WebSession $s -Headers @{ 'X-CSRF-Token' = $r.csrfToken } -ContentType 'application/json' -Body (@{ publicId = 'CT-XXXXXXXX' } | ConvertTo-Json) -UseBasicParsing
```

Запрос к внешнему API, напрямую к Lichess:

```powershell
(Invoke-RestMethod https://lichess.org/api/puzzle/daily).puzzle | Select-Object id, rating, plays
```

### Что здесь видно

- **GET** только читает: `GET /api/me`, `GET https://lichess.org/api/puzzle/daily`. Его можно повторять сколько угодно, данные не меняются.
- **POST** создает или меняет: вход создает сессию, заявка создает строку в `friend_requests`. Данные идут в **теле запроса**.
- **Query-параметры** стоят в адресе после `?`: `/api/users/search?nick=аня`, `/messages?after=12`. Это фильтры для GET. Русские буквы кодируются: в PowerShell `[uri]::EscapeDataString('аня')`, в React `encodeURIComponent`.
- **JSON**: формат тела и ответа. `ConvertTo-Json` превращает хэш-таблицу PowerShell в текст `{"email":"…"}`, а `Content-Type: application/json` говорит серверу, как его читать. Ответ `Invoke-RestMethod` сам превращает обратно в объект.
- **Cookie.** После входа сервер ответил заголовком `Set-Cookie: ct_sid=…; HttpOnly`. `-WebSession $s`, как и браузер, присылает ее в следующих запросах. По ней сервер понимает, кто вы.
- **Коды ответа:**
  - **200 OK**: все хорошо, вот данные (`GET /api/me`);
  - **201 Created**: создано новое (`POST /api/auth/register`, заявка, сообщение);
  - **401 Unauthorized**: сервер не знает, кто вы, нет сессии (`GET /api/me` без cookie);
  - **404 Not Found**: такого нет (`GET /api/users/CT-00000000`);
  - **429 Too Many Requests**: слишком часто, подождите `Retry-After` секунд. Наш сервер так отвечает на шестой неверный пароль подряд. Lichess так же отвечает нашему серверу, если спрашивать его слишком часто: тогда сервер минуту не ходит к Lichess и показывает понятный текст.

### Через какие файлы проходит запрос

Пример: Борис нажимает «Добавить в друзья».

1. `src/pages/Friends.tsx`: кнопка вызывает `api.sendRequest(publicId)`.
2. `src/lib/api.ts`: `req()` отправляет `fetch('POST /api/friends/requests')` с JSON и `X-CSRF-Token`. Cookie браузер прикладывает сам.
3. `vite.config.ts`: в разработке Vite передает `/api` на Express (порт 5191).
4. `server/index.ts` → `server/app.ts`: `loadUser` (из `server/auth.ts`) находит сессию по cookie, `csrfGuard` проверяет Origin и токен.
5. `server/social.ts`: маршрут `POST /friends/requests` проверяет ID и отношения, затем делает `INSERT INTO friend_requests` в SQLite (`var/chess.db`, таблица из `server/migrations/004_social.sql`). Ответ 201 уходит обратно в `Friends.tsx`.
6. После записи `social.ts` отправляет событие в шину. `server/realtime.ts` шлет `friends:update` обоим, `src/lib/auth.tsx` получает его по сокету, и `Friends.tsx` у Ани перечитывает список.

Задача дня идет похоже, но с внешним API: `src/pages/Puzzle.tsx` → `api.dailyPuzzle()` → `GET /api/puzzles/daily` → `server/puzzles.ts` → `fetch('https://lichess.org/api/puzzle/daily')` с таймаутом 5 с → проверка формата → позиция через chess.js → кэш на 30 минут → JSON для React.

## Как добавить урок

1. Создайте `data/lessons/<slug>.json` по образцу `queens-gambit.json`:

   ```json
   {
     "slug": "french",
     "title": "Французская защита",
     "category": "defenses",
     "side": "b",
     "eco": "C00",
     "openingPgn": "1. e4 e6",
     "summary": "Коротко, о чем дебют.",
     "sort": 4,
     "lines": [
       {
         "slug": "advance",
         "name": "Вариант продвижения, 3.e5",
         "idea": "Идея ветки, видна в теории и в первой подсказке.",
         "moves": [
           { "san": "e4" },
           { "san": "e6", "note": "Пояснение после хода.", "hint": "Подсказка без самого хода." },
           { "san": "d4" },
           { "san": "d5" },
           { "san": "e5" },
           { "san": "c5", "note": "Сразу бьем по цепи.", "hint": "Подорвите основание пешечной цепи." }
         ]
       }
     ]
   }
   ```

   - `category`: `openings` (Дебюты), `gambits` (Гамбиты) или `defenses` (Защиты).
   - `side`: за кого играет ученик. Бот ходит за другую сторону и выбирает ответы из веток.
   - Каждая ветка идет с первого хода. Ветки с общим началом сливаются в дерево, поэтому общий ствол можно писать без пояснений: они берутся из любой ветки, где есть.
   - `openingPgn` должен быть в базе chess-openings, а `eco` совпадать с ней.
   - Тексты по-русски, без длинного тире: проверка это ловит.
2. Запустите `npm run validate`. Скрипт проигрывает каждую ветку через chess.js, требует каноническую SAN, ловит повторы веток и ветки, которые являются началом другой.
3. Перезапустите сервер (или `npm run db:seed`): урок появится в каталоге.

## Устройство

```
data/lessons/*.json        уроки: ветки, пояснения, подсказки
data/chess-openings/*.tsv  названия дебютов lichess (CC0), копия references/chess-openings
server/migrations/*.sql    миграции SQLite (schema_migrations)
server/db.ts               открытие базы и миграции
server/lessons.ts          чтение и проверка уроков, разбор TSV
server/seed.ts             загрузка каталога и названий в базу
server/app.ts              сборка API: каталог, /api/progress, подключение остальных роутеров
server/auth.ts             аккаунты: scrypt, сессии в HttpOnly-cookie, CSRF, лимиты попыток
server/social.ts           поиск игроков, заявки в друзья, история и отправка сообщений
server/realtime.ts         Socket.IO: проверка сессии и дружбы, рассылка dm:message
server/puzzles.ts          задача дня: Lichess, таймаут, кэш, 429
server/openapi.ts          спецификация OpenAPI для Swagger UI (/api/docs)
server/api.test.ts         интеграционные тесты API и сокетов
src/lib/api.ts             клиент API: fetch, X-CSRF-Token, ошибки
src/lib/auth.tsx           сессия в React и одно соединение Socket.IO на вкладку
src/pages/*.tsx            страницы: главная, урок, вход, профиль, друзья, сообщения, задача дня
src/shared/tree.ts         дерево урока, выбор ответа бота, конец ветки
src/components/Board.tsx   доска: перетаскивание, ход двумя нажатиями, клавиатура
src/components/Trainer.tsx теория, тренировка, подсказки, партия со Stockfish
src/lib/engine.ts          UCI-обертка Stockfish в Web Worker
src/scene/HeroScene.ts     3D-сцена главной
public/engine/             Stockfish, копируется из node_modules при npm install
public/hero/               статичные кадры главной
```

Ответ бота в режиме «Разные ответы» случайный, но с весом в пользу веток, которые реже проходили. В режиме «Одна ветка» бот всегда идет по выбранной ветке. Прогресс хранится по пользователю, slug урока и ветки, поэтому пересборка каталога его не сбрасывает.

Прогресс, накопленный до аккаунтов (общий на всех), миграция `003_accounts.sql` перенесла в таблицы `legacy_line_progress` и `legacy_last_lesson` и никому не присвоила. Отдать его своему аккаунту можно явно: `npm run db:claim-legacy -- CT-XXXXXXXX`.

Источники и лицензии: [SOURCES.md](SOURCES.md). План: [PROGRESS.md](PROGRESS.md).
