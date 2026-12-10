# Источники и лицензии

| Материал | Где используется | Источник | Лицензия |
| --- | --- | --- | --- |
| Названия дебютов и ECO (`a.tsv`…`e.tsv`, 3865 строк) | таблица `openings`, название позиции над доской, проверка начала урока | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), копия в `data/chess-openings/` из `references/chess-openings` | CC0 1.0 (`data/chess-openings/COPYING.txt`) |
| Организация тренировки | идеи: урок как список веток с ходами и комментариями, слияние общих начал, проверка каждой линии через chess.js, режимы изучения и тренировки | [daxaur/tabia](https://github.com/daxaur/tabia), `references/tabia` | MIT. Код tabia не копировался, данные уроков написаны заново по-русски |
| Фигуры доски (`public/pieces/*.svg`, набор cburnett) | 2D-доска и иконка сайта | Colin M.L. Burnett, через lichess и `references/tabia/src/pieces/cburnett` | CC BY-SA 3.0 (а также GPLv2+ по выбору автора) |
| chess.js | легальность ходов, SAN, FEN | [jhlywa/chess.js](https://github.com/jhlywa/chess.js), npm | BSD-2-Clause |
| Stockfish 19 lite single (`public/engine/`) | «Доиграть с ботом» | [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js), npm `stockfish` | GPL-3.0. Исходники: github.com/official-stockfish/Stockfish и nmrugg/stockfish.js |
| three.js, RoomEnvironment | 3D-сцена главной | npm `three` | MIT |
| Inter, Cormorant Garamond | шрифты интерфейса и заголовков | npm `@fontsource-variable/*` | SIL OFL 1.1 |

| Задача дня (`GET https://lichess.org/api/puzzle/daily`) | страница «Задача дня»; сервер запрашивает ее в `server/puzzles.ts`, тестовая копия ответа в `server/fixtures/lichess-daily.json` | [Lichess API](https://lichess.org/api#tag/Puzzles/operation/apiPuzzleDaily), без ключа | задачи Lichess: CC0. Сервер ходит к Lichess не чаще раза в 30 минут, после 429 ждет минуту |
| Socket.IO, swagger-ui-express | мгновенная доставка сообщений, Swagger UI на `/api/docs` | npm `socket.io`, `socket.io-client`, `swagger-ui-express` | MIT; Swagger UI: Apache-2.0 |

## Следующие упражнения с внешними API

Подключить по той же схеме, что и задачу дня: React → наш маршрут Express → внешний API (таймаут, кэш, разбор 429, проверка формата) → понятный JSON.

1. **Lichess Opening Explorer: статистика реальных ходов в теории дебютов.** `GET https://explorer.lichess.ovh/lichess?play=e2e4,e7e5&speeds=blitz,rapid&ratings=1600,1800,2000` (ходы в UCI через запятую). Ответ: для каждого следующего хода сколько партий, процент побед белых, ничьих и побед черных. Идея: на вкладке «Теория» под доской показывать, как часто люди играют учебный ход в этой позиции. Маршрут: `GET /api/explorer?moves=e4,e5` с кэшем по позиции на сутки: позиции теории повторяются. Перед подключением проверьте в документации Lichess, нужен ли для explorer токен и какие у него лимиты.
2. **Chess.com PubAPI: публичная статистика по нику.** `GET https://api.chess.com/pub/player/{username}/stats`: рейтинги в блице, рапиде и пуле, лучшие результаты. Ник в адресе в нижнем регистре; несуществующий ник дает 404, частые запросы 429. Идея: поле «Ник на Chess.com» в профиле и карточка с рейтингами. Маршрут: `GET /api/chesscom/:username/stats` с кэшем на час и понятным текстом для 404. PubAPI только для чтения публичных данных, ключ не нужен, но Chess.com просит указывать контакт в `User-Agent`: используйте адрес проекта, а не личную почту.

Онлайн-партии, достижения и групповые чаты оставлены на следующий этап.

Модель Staunton не скачивалась: в проекте ее не было. Король и конь построены в коде (`src/scene/HeroScene.ts`) из профилей точения и силуэта головы, текстура дерева рисуется на canvas. Статичные кадры `public/hero/*.jpg` сняты с этой же сцены скриптом `scripts/capture-hero.mjs`.

Ходы и пояснения уроков (`data/lessons/*.json`) написаны для проекта; главные линии сверены с общеизвестной теорией и проверены через chess.js.

При публикации: Stockfish распространяется по GPL-3.0, поэтому рядом с сайтом нужно указать лицензию и ссылку на исходники движка; для фигур cburnett нужна атрибуция CC BY-SA.
