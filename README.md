# Кабинет покупателя — заявка №853933

Прототип страницы заявки для B2B-покупателя: статус обработки, товарные позиции с привязкой «запрос клиента → товар поставщика», итог и скачивание счёта. Все данные учебные и вымышленные; счёт не предназначен для оплаты.

- Демо: `https://<ваш-логин>.github.io/<репозиторий>/` *(подставьте ссылку после публикации)*
- Репозиторий: `https://github.com/<ваш-логин>/<репозиторий>`
- Демо-состояния также открываются по ссылке: `?state=A`, `?state=B`, `?state=C`, `?state=D`

## Структура

```
index.html            разметка-каркас
styles.css            стили (адаптив, печать)
app.js                данные -> модель статусов -> рендер
data/order.json       исходные учебные данные (без изменений)
assets/invoice-demo.pdf   учебный счёт
run.py                локальный сервер + проверка целостности данных
README.md
```

## Локальный запуск

Нужен Python 3.12, внешних зависимостей нет.

```bash
python run.py            # проверка данных и сервер на http://127.0.0.1:8000
python run.py --port 9000
python run.py --open     # + открыть браузер
python run.py --check    # только проверка (код возврата 0/1, подходит для CI)
```

Открывать `index.html` двойным кликом (`file://`) нельзя: браузер блокирует `fetch` для `data/order.json`. Приложение покажет подсказку об этом.

Что проверяет `run.py`: `quantity × unitPriceKopecks = lineTotalKopecks` для каждой позиции; сумма позиций равна `totalKopecks` (13 178 600 коп. = 131 786,00 ₽); `processedCount` совпадает с числом `matched`; у `pending`-позиции все цены, SKU и срок равны `null`; PDF существует и имеет сигнатуру `%PDF-`.

## Публикация на GitHub Pages

1. Создайте репозиторий на GitHub (например, `buyer-portal`), публичный — или приватный, если у вашего тарифа Pages работает для приватных.
2. В папке проекта:
   ```bash
   git init
   git add .
   git commit -m "Кабинет покупателя: прототип"
   git branch -M main
   git remote add origin https://github.com/<логин>/buyer-portal.git
   git push -u origin main
   ```
3. На GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, папка `/ (root)` → Save**.
4. Через 1–2 минуты сайт откроется по `https://<логин>.github.io/buyer-portal/` (HTTPS, без входа в аккаунт).
5. Доступ проверяющему: **Settings → Collaborators → Add people** (для приватного репозитория) или оставьте репозиторий публичным.

Все пути в приложении относительные (`data/order.json`, `assets/...`), поэтому оно работает и в подпапке Pages. Альтернатива — Vercel/Netlify: импортировать репозиторий, Framework Preset — *Other*, build command пустой, output directory — корень.

> Поле `invoice.url` в `order.json` содержит абсолютный путь `/materials/invoice-demo.pdf`; на Pages с подпапкой он бы не открылся, поэтому приложение собирает ссылку из `invoice.filename` → `assets/invoice-demo.pdf`.

## Модель статусов

Две независимые оси — так покупатель не путает «нас обрабатывают» и «мы заплатили».

**Обработка заявки (5 этапов)**

| № | Название для покупателя | Что значит | Переход дальше |
|---|---|---|---|
| 1 | Заявка получена | Заявка принята, назначен менеджер | менеджер начал подбор |
| 2 | Подбор позиций | Менеджер подбирает товары поставщиков | все позиции подобраны |
| 3 | Согласование и счёт | Предложение готово, выставлен окончательный счёт | счёт оплачен |
| 4 | Передано в отгрузку | Склад комплектует и отгружает, возможно партиями | все партии доставлены |
| 5 | Завершено | Товар получен, заявка закрыта | — |

**Оплата:** `Не оплачено` → `Ожидает оплаты` (окончательный счёт выставлен) → `Оплачено`.

**Статус позиции:** `Подобрано`, `Ожидает подбора поставщика` (`pending`), `Нужно уточнение` (подбор остановлен до ответа покупателя).

Для каждого состояния интерфейс отвечает на четыре вопроса: что происходит сейчас, что сделано, что дальше, нужно ли действие покупателя.

**Демо-состояния** (переключатель сверху страницы):

| | Обработка | Позиции | Оплата | Счёт | Действие покупателя |
|---|---|---|---|---|---|
| A (по `order.json`) | 2. Подбор | 9 из 10, №10 ожидает | не оплачено | предварительный | не требуется |
| B | 3. Согласование и счёт | 10 из 10 | ожидает оплаты | окончательный | **оплатить счёт** |
| C | 4. Передано в отгрузку | 10 из 10 | оплачено | окончательный | не требуется; 2 партии (2–3 и 5–7 раб. дней) |
| D | 2. Подбор (пауза) | 9 из 10, №10 требует уточнения | не оплачено | предварительный | **ответить менеджеру** (рабочая форма) |

Решения по UX: позиция без цены показывается янтарным бейджем и прочерками, а не «0 ₽»; сумма помечена как предварительная с объяснением, почему она вырастет; ответ покупателя в состоянии D меняет статус на «уточнение получено» (демо, только в памяти страницы); партии отгрузки выводятся автоматически группировкой позиций по сроку.

## Обоснование стека

Чистые HTML/CSS/JS без сборки: прототип из одной страницы не оправдывает фреймворк, а деплой сводится к статической раздаче. Деньги хранятся и считаются в целых копейках (как в `order.json`), форматирование — без float. Рендер из единой функции `buildView` → шаблоны, поэтому сценарии A–D — это данные, а не отдельные страницы. `run.py` на стандартной библиотеке даёт воспроизводимый запуск и проверку данных без `pip install`. Шрифт IBM Plex Sans подгружается с Google Fonts, при недоступности работает системный шрифт.

Доступность: семантическая таблица на десктопе и карточки на телефоне (≤760 px), видимый фокус, `aria-current="step"` в трекере, уважение `prefers-reduced-motion`, печатная версия счёта.

## Ограничения прототипа

- Нет бэкенда, авторизации и реальной оплаты; данные статические.
- Сценарии B–D — моделирование. Данные позиции №10 в B и C (артикул `DEMO-010`, цена 1 240,00 ₽, срок 5–7 раб. дней) **придуманы** для демонстрации и отсутствуют в `order.json`; итог в B/C — 136 746,00 ₽.
- Кнопка «Скачать счёт» всегда отдаёт один и тот же учебный PDF (9 позиций, 131 786,00 ₽). Для B/C на странице есть пометка, а «Предпросмотр» строит счёт из текущих данных (с возможностью печати); настоящая генерация PDF — задача бэкенда.
- Ответ в форме уточнения не сохраняется после перезагрузки.
- Сроки в данных даны как «N рабочих дней после оплаты», календарных дат нет.
- Автоматических UI-тестов нет; проверена логика рендера всех четырёх состояний в jsdom и целостность данных через `run.py --check`.

## Использование AI

Прототип разработан с помощью AI-ассистента (Claude): он предложил структуру, модель статусов, код и текст README. Я проверил арифметику данных скриптом `run.py`, прогнал рендер всех состояний и могу объяснить каждое решение; допущения по позиции №10 помечены выше.

## Предлагаемая серверная часть (не реализована)

**Стек:** Python 3.12, FastAPI (async), SQLAlchemy 2 + Alembic, PostgreSQL 16, Redis (очереди/кэш), Celery или arq для фоновых задач, S3-совместимое хранилище для PDF.

### Схема PostgreSQL

```sql
CREATE TABLE customers (
  id uuid PRIMARY KEY, name text NOT NULL, inn varchar(12) NOT NULL,
  kpp varchar(9), address text, email text NOT NULL, erp_id text UNIQUE
);
CREATE TABLE users (
  id uuid PRIMARY KEY, customer_id uuid REFERENCES customers(id),
  email citext UNIQUE NOT NULL, password_hash text, role text NOT NULL  -- buyer | manager | admin
);
CREATE TYPE processing_status AS ENUM ('received','sourcing','quote_ready','dispatching','completed','cancelled');
CREATE TYPE payment_status    AS ENUM ('unpaid','awaiting_payment','paid','refunded');
CREATE TYPE item_status       AS ENUM ('pending','matched','needs_clarification','rejected');

CREATE TABLE orders (
  id uuid PRIMARY KEY, number text UNIQUE NOT NULL,
  customer_id uuid NOT NULL REFERENCES customers(id),
  processing_status processing_status NOT NULL DEFAULT 'received',
  payment_status payment_status NOT NULL DEFAULT 'unpaid',
  currency char(3) NOT NULL DEFAULT 'RUB',
  total_kopecks bigint,               -- пересчитывается по matched-позициям
  erp_version bigint NOT NULL DEFAULT 0,  -- защита от устаревших событий ERP
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_items (
  id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  position int NOT NULL, client_name text NOT NULL,
  supplier_name text, supplier_sku text,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0), unit text NOT NULL,
  unit_price_kopecks bigint, line_total_kopecks bigint, shipping_eta text,
  status item_status NOT NULL DEFAULT 'pending',
  clarification_question text, clarification_answer text,
  CHECK (status <> 'matched' OR (unit_price_kopecks IS NOT NULL AND line_total_kopecks IS NOT NULL)),
  UNIQUE (order_id, position)
);
CREATE TABLE invoices (
  id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id),
  number text UNIQUE NOT NULL, kind text NOT NULL,            -- preliminary | final
  total_kopecks bigint NOT NULL, file_key text NOT NULL,      -- ключ объекта в S3
  items_snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_events (   -- аудит и история статусов для покупателя
  id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id),
  kind text NOT NULL, payload jsonb, actor text, created_at timestamptz NOT NULL DEFAULT now()
);
```

### API (REST, OpenAPI из FastAPI)

- `GET /api/orders` — заявки текущей организации; `GET /api/orders/{number}` — заявка с позициями и текущим счётом;
- `POST /api/orders/{number}/items/{id}/clarification` — ответ покупателя;
- `GET /api/orders/{number}/invoice` — 302 на подписанный URL (TTL 5 минут) или поток PDF;
- `GET /api/orders/{number}/events` — история статусов.

Ответ `GET /orders/{number}` содержит готовые для UI поля (`processing_status`, `payment_status`, `action_required`, `next_step`), чтобы фронтенд не дублировал бизнес-логику переходов.

### Права доступа

Аутентификация — OIDC/JWT с коротким access-токеном и refresh. Роли: `buyer` (только заявки своего `customer_id`, проверка на уровне запроса и дополнительно PostgreSQL Row-Level Security), `manager` (подбор, статусы, загрузка счёта), `admin`. Идентификаторы заявок в URL — не последовательные; на скачивание счёта — проверка владельца и аудит.

### Синхронизация с ERP/1С

Источник истины по заявке — учётная система. 1С отправляет вебхуки `order.updated` / `invoice.issued` / `payment.received` с HMAC-подписью и `event_id`; сервис проверяет подпись, дедуплицирует по `event_id` (идемпотентность), кладёт событие в очередь и отвечает 202. Воркер применяет событие транзакционно, сравнивает `erp_version` (старые события отбрасываются), пересчитывает статусы и пишет `order_events`. Резервный канал — периодический pull изменённых заявок. Ответ покупателя уходит в 1С исходящим вызовом с ретраями и dead-letter очередью.

### Генерация PDF-счетов

По событию `invoice.issued` воркер собирает `items_snapshot` из подобранных позиций, рендерит HTML-шаблон в PDF (WeasyPrint или ReportLab), сохраняет в S3 с серверным шифрованием, записывает в `invoices` и уведомляет покупателя. Счёт неизменяем: новая сумма — новая запись (`preliminary` → `final`), так что снимок всегда соответствует тому, что видел покупатель. Суммы везде — целые копейки.

### Эксплуатация

Docker + CI (линтер, тесты, `alembic upgrade`), структурные логи, метрики и алерты по лагу очереди вебхуков, ограничение частоты запросов, резервные копии PostgreSQL.
