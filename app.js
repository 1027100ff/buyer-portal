"use strict";

/*1. Утилиты*/

const NBSP = "\u00a0";

/*Без float-арифметики. */
function money(kopecks) {
  const neg = kopecks < 0;
  const k = Math.abs(kopecks);
  const rub = String(Math.trunc(k / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const kop = String(k % 100).padStart(2, "0");
  return `${neg ? "−" : ""}${rub},${kop}${NBSP}₽`;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/*«2–3 рабочих дня после оплаты» */
function prettyEta(eta) {
  return eta ? eta.replace(/(\d)-(\d)/g, "$1–$2") : null;
}

/* Первое число из строки срока - для сортировки партий. */
function etaDays(eta) {
  const m = /(\d+)/.exec(eta || "");
  return m ? Number(m[1]) : 999;
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

const sumKopecks = (items) => items.reduce((s, i) => s + (i.lineTotalKopecks || 0), 0);

/*2. Модель статусов и сценарии*/

/*Статус обработки заявки*/
const STEPS = [
  { name: "Заявка получена",     desc: "Заявка принята и передана менеджеру." },
  { name: "Подбор позиций",      desc: "Менеджер подбирает товары поставщиков." },
  { name: "Согласование и счёт", desc: "Предложение готово, выставлен счёт." },
  { name: "Передано в отгрузку", desc: "Склад комплектует и отгружает товар." },
  { name: "Завершено",           desc: "Товар получен, заявка закрыта." },
];

/*Статус оплаты*/
const PAYMENT = {
  unpaid:   { label: "Не оплачено",    cls: "badge--neutral" },
  awaiting: { label: "Ожидает оплаты", cls: "badge--amber" },
  paid:     { label: "Оплачено",       cls: "badge--ok" },
};

/*Демо-допущение для сценариев B и C: позиция 10 подобрана. В исходном order.json этих данных нет — цена и срок вымышлены.*/
const ITEM10_PROPOSAL = {
  supplierName: "Тройник ПВХ для наружной канализации DN160/110, 45°",
  supplierSku: "DEMO-010",
  unitPriceKopecks: 124000,
  lineTotalKopecks: 496000,
  shippingEta: "5-7 рабочих дней после оплаты",
};

const CLARIFY_QUESTION =
  "Для позиции «Тройник DN160/110 45°» уточните, пожалуйста: нужен ли тип соединения " +
  "«раструб–раструб» или «раструб–гладкий конец», и какая кольцевая жёсткость требуется — SN4 или SN8?";

/*Сценарии. Каждый задаёт: активный шаг, судьбу позиции 10, оплату, вид счёта и тексты «сейчас / дальше / действие покупателя».*/
const SCENARIOS = {
  A: {
    title: "A · Идёт подбор",
    hint: "Состояние из order.json: подобрано 9 из 10, позиция 10 ожидает, счёт предварительный, не оплачен.",
    step: 1, item10: "pending", payment: "unpaid", invoice: "preliminary",
    activeLabel: "Сейчас",
    now: () => ({
      title: "Подбираем товары поставщиков",
      text: "Подобрано 9 из 10 позиций. Для позиции 10 «Тройник DN160/110 45°» ищем поставщика.",
    }),
    next: () => "Когда подбор завершится, пришлём итоговое предложение и окончательный счёт.",
    action: () => ({
      required: false,
      title: "Действий от вас не требуется",
      text: "Можно скачать предварительный счёт на 9 подобранных позиций. Итоговая сумма может измениться.",
    }),
  },
  B: {
    title: "B · Счёт готов",
    hint: "Все 10 позиций подобраны, счёт окончательный. Требуется оплата.",
    step: 2, item10: "matched", payment: "awaiting", invoice: "final", attention: true,
    activeLabel: "Ждём оплату",
    now: () => ({
      title: "Предложение и счёт готовы",
      text: "Все 10 позиций подобраны, итоговая сумма определена. Счёт выставлен и ожидает оплаты.",
    }),
    next: () => "После оплаты передадим заказ в отгрузку — партиями, по срокам поставки.",
    action: (v) => ({
      required: true,
      title: "Оплатите счёт " + v.order.invoice.number,
      text: `Проверьте позиции и оплатите ${money(v.subtotal)} — после этого мы начнём отгрузку.`,
      cta: { href: "#invoice", label: "Перейти к счёту" },
    }),
  },
  C: {
    title: "C · Оплачено, отгрузка",
    hint: "Счёт оплачен, заказ передан в отгрузку двумя партиями: 2–3 и 5–7 рабочих дней.",
    step: 3, item10: "matched", payment: "paid", invoice: "final",
    activeLabel: "Сейчас",
    now: (v) => ({
      title: "Заказ передан в отгрузку",
      text: "Оплата получена. " + v.groups.map((g, i) =>
        `Партия ${i + 1}: ${g.items.length} ${plural(g.items.length, "позиция", "позиции", "позиций")} — ${g.etaShort}.`
      ).join(" "),
    }),
    next: () => "Когда все партии будут доставлены, заявка получит статус «Завершено».",
    action: () => ({
      required: false,
      title: "Действий от вас не требуется",
      text: "Следите за партиями отгрузки: сроки указаны в таблице позиций.",
    }),
  },
  D: {
    title: "D · Нужно уточнение",
    hint: "Менеджеру нужен ответ покупателя по позиции 10 — подбор приостановлен до ответа.",
    step: 1, item10: "clarify", payment: "unpaid", invoice: "preliminary", attention: true,
    activeLabel: "Нужен ваш ответ",
    now: (v) => v.clarifySent
      ? { title: "Уточнение получено", text: "Менеджер продолжает подбор позиции 10. Остальные 9 позиций уже подобраны." }
      : { title: "Подбор позиции 10 приостановлен", text: "9 из 10 позиций подобрано. Чтобы подобрать позицию 10, менеджеру нужно ваше уточнение." },
    next: (v) => v.clarifySent
      ? "После подбора пришлём итоговое предложение и окончательный счёт."
      : "Получив ваш ответ, продолжим подбор и подготовим итоговый счёт.",
    action: (v) => v.clarifySent
      ? { required: false, title: "Спасибо, ответ отправлен", text: "Дополнительных действий не требуется.", quote: v.clarifyText }
      : { required: true, title: "Требуется ваше уточнение по позиции 10", text: CLARIFY_QUESTION, form: true },
  },
};

/*3. Представление*/

function buildView(order, key, local) {
  const sc = SCENARIOS[key];
  const clarifySent = key === "D" && Boolean(local.clarifyText);

  const items = order.items.map((it) => {
    if (it.status !== "pending") return { ...it };
    if (sc.item10 === "matched") return { ...it, ...ITEM10_PROPOSAL, status: "matched" };
    if (sc.item10 === "clarify") return { ...it, status: clarifySent ? "pending" : "clarify" };
    return { ...it };
  });

  const matched = items.filter((i) => i.status === "matched");
  const subtotal = sumKopecks(matched);
  const isFinal = matched.length === items.length;

  // Партии отгрузки: группируем подобранные позиции по сроку.
  const byEta = new Map();
  matched.forEach((it) => {
    if (!it.shippingEta) return;
    if (!byEta.has(it.shippingEta)) byEta.set(it.shippingEta, []);
    byEta.get(it.shippingEta).push(it);
  });
  const groups = [...byEta.entries()]
    .sort((a, b) => etaDays(a[0]) - etaDays(b[0]))
    .map(([eta, list]) => ({
      eta: prettyEta(eta),
      etaShort: prettyEta(eta).replace(/\s*(после|с даты)\s+оплаты$/, ""),
      items: list,
    }));

  const view = {
    order, key, sc, items, matched, subtotal, isFinal, groups,
    payment: sc.payment, clarifySent, clarifyText: local.clarifyText || "",
    attention: Boolean(sc.attention) && !clarifySent,
  };
  view.text = { now: sc.now(view), next: sc.next(view), action: sc.action(view) };
  return view;
}

/*ETA для отображения: в оплаченном заказе «после оплаты» меняем на «с даты оплаты». */
function etaText(v, eta) {
  const p = prettyEta(eta);
  return v.payment === "paid" ? p.replace("после оплаты", "с даты оплаты") : p;
}

/*4. Рендер*/

const ICON_DOWNLOAD =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/></svg>';

function renderDemoBar(activeKey) {
  const sc = SCENARIOS[activeKey];
  const buttons = Object.entries(SCENARIOS).map(([k, s]) =>
    `<button type="button" data-scenario="${k}" aria-pressed="${k === activeKey}">${esc(s.title)}</button>`
  ).join("");
  document.getElementById("demoBar").innerHTML = `
    <span class="demo-bar__label"><strong></strong>Cостояние заявки</span>
    <div class="seg" role="group" aria-label="Выбор состояния заявки">${buttons}</div>
    <p class="demo-bar__hint">${esc(sc.hint)}</p>`;
}

function renderHeader(v) {
  const o = v.order, p = o.payer;
  const step = STEPS[v.sc.step];
  const pay = PAYMENT[v.payment];
  return `
  <section class="head" aria-label="Заявка и плательщик">
    <div class="card head__order">
      <p class="head__kicker">Заявка покупателя</p>
      <h1 class="head__title">Заявка №${esc(o.number)}</h1>
      <div class="head__badges">
        <span class="badge badge--brand" title="Статус обработки">Обработка: ${esc(step.name)}</span>
        <span class="badge ${pay.cls}" title="Статус оплаты">Оплата: ${esc(pay.label.toLowerCase())}</span>
        ${v.attention ? '<span class="badge badge--amber">Нужно ваше действие</span>' : ""}
      </div>
      <dl class="facts">
        <div><dt>Счёт</dt><dd>${esc(o.invoice.number)}</dd></div>
        <div><dt>Подобрано позиций</dt><dd>${v.matched.length} из ${v.items.length}</dd></div>
        <div><dt>${v.isFinal ? "Итого" : "Итого по подобранным"}</dt><dd>${money(v.subtotal)}</dd></div>
        <div><dt>Вид счёта</dt><dd>${v.isFinal ? "Окончательный" : "Предварительный"}</dd></div>
      </dl>
    </div>

    <div class="card payer">
      <p class="payer__name">${esc(p.name)}</p>
      <dl>
        <dt>ИНН</dt><dd>${esc(p.inn)}</dd>
        <dt>КПП</dt><dd>${esc(p.kpp)}</dd>
        <dt>Адрес</dt><dd>${esc(p.address)}</dd>
        <dt>Эл. почта</dt><dd>${esc(p.email)}</dd>
      </dl>
      <p class="payer__note">${esc(p.note)}</p>
    </div>
  </section>`;
}

function renderStatus(v) {
  const active = v.sc.step;
  const steps = STEPS.map((s, i) => {
    const state = i < active ? "done" : i === active ? "active" : "upcoming";
    const stateText = state === "done" ? "Выполнено"
      : state === "active" ? (v.attention ? v.sc.activeLabel : "Сейчас")
      : "Впереди";
    const cls = `is-${state}${state === "active" && v.attention ? " is-attention" : ""}`;
    return `
      <li class="${cls}"${state === "active" ? ' aria-current="step"' : ""}>
        <span class="node" aria-hidden="true">${state === "done" ? "✓" : i + 1}</span>
        <div>
          <p class="step__name">${esc(s.name)}</p>
          <p class="step__state">${esc(stateText)}</p>
        </div>
      </li>`;
  }).join("");

  const doneNames = STEPS.slice(0, active).map((s) => s.name);
  const t = v.text;
  const a = t.action;

  let actionExtra = "";
  if (a.quote) actionExtra += `<p class="quote">Ваш ответ: ${esc(a.quote)}</p>`;
  if (a.form) {
    actionExtra += `
      <form class="clarify" id="clarifyForm" novalidate>
        <label for="clarifyText">Ваш ответ менеджеру</label>
        <textarea id="clarifyText" name="answer" placeholder="Например: раструб–раструб, SN4" required></textarea>
        <p class="clarify__err" id="clarifyErr" role="alert"></p>
        <button class="btn btn--primary" type="submit">Отправить уточнение</button>
      </form>`;
  }
  if (a.cta) actionExtra += `<a class="btn btn--primary" href="${esc(a.cta.href)}">${esc(a.cta.label)}</a>`;

  return `
  <section class="card status section" aria-labelledby="statusTitle">
    <div class="status__top">
      <div>
        <h2 id="statusTitle">Статус обработки заявки</h2>
        <p>Этапы работы с заявкой. Оплата показывается отдельно.</p>
      </div>
      <span class="badge ${PAYMENT[v.payment].cls}">Оплата: ${esc(PAYMENT[v.payment].label.toLowerCase())}</span>
    </div>

    <ol class="tracker" aria-label="Этапы обработки заявки">${steps}</ol>

    <div class="now">
      <div class="now__current">
        <h3>Что происходит сейчас</h3>
        <p><strong>${esc(t.now.title)}.</strong> ${esc(t.now.text)}</p>
      </div>
      <div>
        <h3>Что уже сделано</h3>
        <p>${doneNames.length ? esc(doneNames.join(" → ")) : "—"}</p>
      </div>
      <div>
        <h3>Что дальше</h3>
        <p>${esc(t.next)}</p>
      </div>
    </div>

    <div class="action ${a.required ? "action--required" : ""}" id="action" tabindex="-1">
      <span class="action__icon" aria-hidden="true">${a.required ? "!" : "✓"}</span>
      <div class="action__body">
        <h3>${a.required ? "Требуется ваше действие: " : ""}${esc(a.title)}</h3>
        <p>${esc(a.text)}</p>
        ${actionExtra}
      </div>
    </div>
  </section>`;
}

function renderShipments(v) {
  if (v.groups.length < 2 || !v.isFinal) return "";
  const cards = v.groups.map((g, i) => `
    <div class="card ship">
      <h3>Партия ${i + 1}</h3>
      <p class="ship__eta">${esc(etaText(v, g.eta))}</p>
      <p>${g.items.length} ${plural(g.items.length, "позиция", "позиции", "позиций")}: №${g.items.map((x) => x.id).join(", ")}</p>
    </div>`).join("");
  return `<div class="shipments" aria-label="Партии отгрузки">${cards}</div>`;
}

function itemStatusBadge(it) {
  if (it.status === "matched") return '<span class="badge badge--ok">Подобрано</span>';
  if (it.status === "clarify") return '<span class="badge badge--amber">Нужно уточнение</span>';
  return '<span class="badge badge--amber">Ожидает подбора поставщика</span>';
}

function offerBlock(it) {
  if (it.status === "matched") {
    return `<div class="offer"><span class="lbl">Предложено поставщиком</span>
      <strong>${esc(it.supplierName)}</strong><br><span class="sku">Артикул ${esc(it.supplierSku)}</span></div>`;
  }
  const msg = it.status === "clarify"
    ? 'Подбор приостановлен: нужен ваш ответ. <a href="#action" data-focus-action>Ответить</a>'
    : "Предложение поставщика пока не подобрано. Позиция не включена в сумму.";
  return `<div class="offer offer--pending"><span class="lbl">Предложено поставщиком</span><span class="ph">${msg}</span></div>`;
}

function itemRow(v, it) {
  const ok = it.status === "matched";
  const dash = '<span class="dash" aria-label="не определено">—</span>';
  return `
    <tr class="${ok ? "" : "is-pending"}">
      <td class="c-n">${it.id}</td>
      <td class="c-item">
        <div class="req"><span class="lbl">Вы запросили</span>${esc(it.clientName)}</div>
        ${offerBlock(it)}
      </td>
      <td class="num">${it.quantity}${NBSP}${esc(it.unit)}</td>
      <td class="num">${ok ? money(it.unitPriceKopecks) : dash}</td>
      <td class="num">${ok ? `<strong>${money(it.lineTotalKopecks)}</strong>` : dash}</td>
      <td class="c-eta eta">${ok && it.shippingEta ? esc(etaText(v, it.shippingEta)) : dash}${ok ? "" : `<span class="tag">${itemStatusBadge(it)}</span>`}</td>
    </tr>`;
}

function itemCard(v, it) {
  const ok = it.status === "matched";
  const dash = '<span class="dash" aria-label="не определено">—</span>';
  return `
    <article class="card icard ${ok ? "" : "icard--pending"}">
      <div class="icard__head"><span class="icard__n">Позиция ${it.id}</span>${itemStatusBadge(it)}</div>
      <div class="req"><span class="lbl">Вы запросили</span>${esc(it.clientName)}</div>
      ${offerBlock(it)}
      <dl class="stats">
        <div><dt>Кол-во</dt><dd>${it.quantity}${NBSP}${esc(it.unit)}</dd></div>
        <div><dt>Цена</dt><dd>${ok ? money(it.unitPriceKopecks) : dash}</dd></div>
        <div><dt>Сумма</dt><dd>${ok ? money(it.lineTotalKopecks) : dash}</dd></div>
      </dl>
      <p class="icard__eta"><span class="muted">Отгрузка: </span>${ok && it.shippingEta ? esc(etaText(v, it.shippingEta)) : dash}</p>
    </article>`;
}

function renderItems(v) {
  const pendingCount = v.items.length - v.matched.length;
  return `
  <section class="section" aria-labelledby="itemsTitle">
    <div class="items-head">
      <h2 class="section__title" id="itemsTitle">Товарные позиции</h2>
      <p>Подобрано ${v.matched.length} из ${v.items.length}${pendingCount ? ` · ${pendingCount} ${plural(pendingCount, "позиция ожидает", "позиции ожидают", "позиций ожидают")} подбора` : ""}</p>
    </div>
    ${renderShipments(v)}
    <div class="card table-wrap">
      <table class="items">
        <caption class="sr-only" style="position:absolute;left:-9999px">Товарные позиции заявки</caption>
        <thead><tr>
          <th scope="col">№</th>
          <th scope="col">Ваша позиция → товар поставщика</th>
          <th scope="col" class="num">Кол-во</th>
          <th scope="col" class="num">Цена за ед.</th>
          <th scope="col" class="num">Сумма</th>
          <th scope="col">Срок отгрузки</th>
        </tr></thead>
        <tbody>${v.items.map((it) => itemRow(v, it)).join("")}</tbody>
        <tfoot><tr>
          <td colspan="4">${v.isFinal ? "Итого по заявке" : `Итого по подобранным позициям (${v.matched.length} из ${v.items.length})`}</td>
          <td class="num">${money(v.subtotal)}</td><td></td>
        </tr></tfoot>
      </table>
    </div>
    <div class="cards">${v.items.map((it) => itemCard(v, it)).join("")}</div>
  </section>`;
}

function renderSummary(v) {
  const o = v.order;
  const kindLabel = v.isFinal ? "Окончательный счёт" : "Предварительный счёт";
  const pay = PAYMENT[v.payment];
  const pending = v.items.length - v.matched.length;

  const callout = v.isFinal
    ? `<div class="callout callout--ok"><strong>Сумма окончательная.</strong> Все ${v.items.length} позиций подобраны и включены в счёт. Отдельное начисление НДС не предусмотрено.</div>`
    : `<div class="callout"><strong>Итог предварительный.</strong> В сумму включены ${v.matched.length} из ${v.items.length} позиций: ${pending === 1 ? "позиция" : "позиции"} без цены ${pending === 1 ? "не входит" : "не входят"} в расчёт, а не бесплатн${pending === 1 ? "а" : "ы"}. Когда поставщик будет подобран, цена добавится, и итоговая сумма увеличится.</div>`;

  const downloadNote = v.key === "A" || v.key === "D"
    ? "Счёт содержит 9 подобранных позиций и не включает позицию 10."
    : "В демо по кнопке скачивается учебный PDF с 9 позициями. В реальной системе счёт формируется на актуальную сумму; актуальный состав смотрите в предпросмотре.";

  return `
  <section class="summary section" aria-label="Итог и счёт">
    <div class="card sum">
      <h2 class="section__title">Стоимость</h2>
      <div class="sum__row"><span>Подобрано позиций</span><span>${v.matched.length} из ${v.items.length}</span></div>
      <div class="sum__row"><span>НДС</span><span>отдельно не начисляется</span></div>
      <div class="sum__row" style="align-items:flex-end">
        <div>
          <div class="sum__label">${v.isFinal ? "Итого к оплате" : "Итого по подобранным позициям"}</div>
          <div class="sum__sub">${v.isFinal ? "Окончательная сумма" : "Предварительная сумма"}</div>
        </div>
        <div class="sum__total">${money(v.subtotal)}</div>
      </div>
      ${callout}
    </div>

    <div class="card invoice" id="invoice">
      <h2>Счёт ${esc(o.invoice.number)}</h2>
      <div class="invoice__meta">
        <span class="badge ${v.isFinal ? "badge--ok" : "badge--amber"}">${kindLabel}</span>
        <span class="badge ${pay.cls}">${esc(pay.label)}</span>
        <span class="badge badge--amber badge--plain">Учебный</span>
      </div>
      <div class="invoice__btns">
        <a class="btn btn--primary" id="downloadBtn" href="assets/${esc(o.invoice.filename)}" download="${esc(o.invoice.filename)}">${ICON_DOWNLOAD}Скачать счёт (PDF)</a>
        <button class="btn btn--ghost" type="button" data-open-invoice>Предпросмотр</button>
      </div>
      <p class="invoice__note">${esc(downloadNote)} ${esc(o.invoice.note)}</p>
    </div>
  </section>`;
}

function renderApp(v) {
  document.getElementById("app").innerHTML =
    renderHeader(v) + renderStatus(v) + renderItems(v) + renderSummary(v);
  document.getElementById("footerNote").textContent = "Состояние: " + v.sc.title;
}

/** Диалог с печатной версией счёта, сформированной из текущих данных. */
function renderInvoiceDialog(v) {
  const o = v.order, p = o.payer;
  const rows = v.matched.map((it, idx) => `
    <tr><td>${idx + 1}</td><td>${esc(it.supplierName)}</td>
    <td class="r">${it.quantity}${NBSP}${esc(it.unit)}</td>
    <td class="r">${money(it.unitPriceKopecks)}</td><td class="r">${money(it.lineTotalKopecks)}</td></tr>`).join("");
  const pendingNote = v.isFinal ? "" : v.items.filter((i) => i.status !== "matched").map((i) =>
    `<p class="small">Позиция ${i.id}: ${esc(i.clientName)}, ${i.quantity}${NBSP}${esc(i.unit)} — ожидает подбора, в счёт и итог не включена.</p>`).join("");

  document.getElementById("invoiceDialog").innerHTML = `
    <div class="dlg__bar">
      <strong id="invoiceDialogTitle">Предпросмотр счёта</strong>
      <div class="dlg__bar-btns">
        <button class="btn btn--ghost" type="button" data-print>Печать</button>
        <button class="btn btn--primary" type="button" data-close-dialog>Закрыть</button>
      </div>
    </div>
    <div class="doc">
      <h2>${v.isFinal ? "УЧЕБНЫЙ СЧЁТ" : "УЧЕБНЫЙ СЧЁТ (предварительный)"}</h2>
      <p>${esc(o.invoice.number)} / Заявка №${esc(o.number)}</p>
      <p class="doc__stamp">ПЛАТЕЖИ
      <p><strong>Поставщик:</strong> ООО Учебный поставщик (вымышленная организация).</p>
      <p><strong>Плательщик:</strong> ${esc(p.name)}, ИНН ${esc(p.inn)} / КПП ${esc(p.kpp)}, ${esc(p.address)}, ${esc(p.email)}</p>
      <div class="tbl-scroll"><table>
        <thead><tr><th>№</th><th>Товар поставщика</th><th class="r">Кол-во</th><th class="r">Цена</th><th class="r">Сумма</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p class="total">${v.isFinal ? "Итого к оплате" : "Итого по подобранным позициям"}: ${money(v.subtotal)}</p>
      <p class="small">Отдельное начисление НДС не предусмотрено. Статус оплаты: ${esc(PAYMENT[v.payment].label.toLowerCase())}.</p>
      ${pendingNote}
    </div>`;
}

/*5. События и инициализация*/

const state = { order: null, key: "A", local: { clarifyText: "" }, view: null };

function currentViewKey() {
  const q = new URLSearchParams(location.search).get("state");
  return q && SCENARIOS[q.toUpperCase()] ? q.toUpperCase() : "A";
}

function update({ keepScroll = true } = {}) {
  const y = window.scrollY;
  state.view = buildView(state.order, state.key, state.local);
  renderDemoBar(state.key);
  renderApp(state.view);
  renderInvoiceDialog(state.view);
  if (keepScroll) window.scrollTo(0, y);
}

function setScenario(key) {
  if (!SCENARIOS[key] || key === state.key) return;
  state.key = key;
  state.local = { clarifyText: "" };
  const url = new URL(location.href);
  url.searchParams.set("state", key);
  history.replaceState(null, "", url);
  update();
  const btn = document.querySelector(`[data-scenario="${key}"]`);
  if (btn) btn.focus({ preventScroll: true });
}

function focusAction() {
  const el = document.getElementById("action");
  if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true }); }
}

function bindEvents() {
  const dialog = document.getElementById("invoiceDialog");

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-scenario],[data-open-invoice],[data-close-dialog],[data-print],[data-focus-action]");
    if (!t) return;
    if (t.matches("[data-scenario]")) setScenario(t.dataset.scenario);
    else if (t.matches("[data-open-invoice]")) dialog.showModal();
    else if (t.matches("[data-close-dialog]")) dialog.close();
    else if (t.matches("[data-focus-action]")) { e.preventDefault(); focusAction(); }
    else if (t.matches("[data-print]")) {
      document.body.classList.add("printing-invoice");
      window.print();
    }
  });

  window.addEventListener("afterprint", () => document.body.classList.remove("printing-invoice"));

  // закрытие по клику на подложку
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  document.addEventListener("submit", (e) => {
    if (e.target.id !== "clarifyForm") return;
    e.preventDefault();
    const value = e.target.elements.answer.value.trim();
    if (value.length < 3) {
      document.getElementById("clarifyErr").textContent = "Напишите ответ — хотя бы пару слов.";
      e.target.elements.answer.focus();
      return;
    }
    state.local.clarifyText = value; // демо: ответ хранится только в памяти страницы
    update();
    focusAction();
  });
}

async function loadOrder() {
  const res = await fetch("data/order.json", { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function init() {
  try {
    state.order = await loadOrder();
  } catch (err) {
    document.getElementById("app").innerHTML =
      `<p class="notice">Не удалось загрузить данные заявки (${esc(err.message)}). ` +
      `Откройте страницу через веб-сервер: <code>python run.py</code> — файл через file:// браузер блокирует.</p>`;
    return;
  }

  // Контроль целостности суммы в консоли: данные из order.json.
  const calc = sumKopecks(state.order.items);
  if (calc !== state.order.totalKopecks) {
    console.warn("Сумма позиций не совпадает с totalKopecks:", calc, state.order.totalKopecks);
  }

  state.key = currentViewKey();
  bindEvents();
  update({ keepScroll: false });
}

init();
