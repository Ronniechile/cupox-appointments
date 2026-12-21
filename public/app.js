// Cupox — interfaz de reservas
import { createOwnerPortal } from "./owner.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const price = (n) => (n === 0 ? "Sin costo" : clp.format(n));
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);
const asDate = (iso) => new Date(`${iso}T12:00:00`);
const longDate = (iso) => {
  const s = asDate(iso).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekdayOf = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

const ICONS = {
  belleza:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg>',
  automotriz:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><path d="M3 12h18"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/><path d="M9.5 17h5"/></svg>',
  salud:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v5a5 5 0 0 0 10 0V3"/><path d="M11 13v2a5 5 0 0 0 10 0v-2"/><circle cx="21" cy="11" r="2"/></svg>',
};
const GENERIC_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 4.5 4h15L21 9.5"/><path d="M4 9.5V20h16V9.5"/><path d="M9 20v-6h6v6"/></svg>';
const sectorOptions = () => [
  { id: "todos", label: "Todos" },
  ...(state.catalog?.categories || []).map((category) => ({ id: category.id, label: category.name })),
];

const state = {
  catalog: null,
  sector: "todos",
  business: null,
  service: null,
  date: null,
  time: null,
  step: 1,
  availabilityReq: 0,
  turnstileSiteKey: "",
};

let ownerPortal = null;

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) },
  });
  let data = null;
  try { data = await res.json(); } catch { /* vacío */ }
  if (!res.ok) {
    const err = new Error(data?.error || "Algo salió mal. Intenta nuevamente.");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function mountTurnstile(containerId, formSelector, action, attempt = 0) {
  const container = $(`#${containerId}`);
  if (!container || container.dataset.widgetId) return;
  if (!state.turnstileSiteKey) {
    container.textContent = "La verificación no está disponible en este momento.";
    return;
  }
  if (!window.turnstile?.render) {
    if (attempt < 12) window.setTimeout(() => mountTurnstile(containerId, formSelector, action, attempt + 1), 400);
    else container.textContent = "No pudimos cargar la verificación. Recarga la página e inténtalo otra vez.";
    return;
  }

  const form = $(formSelector);
  const tokenField = form?.elements.namedItem("turnstileToken");
  const widgetId = window.turnstile.render(container, {
    sitekey: state.turnstileSiteKey,
    action,
    callback: (token) => { if (tokenField) tokenField.value = token; },
    "expired-callback": () => { if (tokenField) tokenField.value = ""; },
    "error-callback": () => { if (tokenField) tokenField.value = ""; },
  });
  container.dataset.widgetId = String(widgetId);
}

function resetTurnstile(containerId, formSelector) {
  const container = $(`#${containerId}`);
  const form = $(formSelector);
  const tokenField = form?.elements.namedItem("turnstileToken");
  if (tokenField) tokenField.value = "";
  if (container?.dataset.widgetId && window.turnstile?.reset) {
    window.turnstile.reset(container.dataset.widgetId);
  }
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ---------------- Vistas ---------------- */
function showView() {
  const view = location.hash === "#mi-reserva" ? "mi-reserva" : location.hash === "#mi-negocio" ? "mi-negocio" : "reservar";
  $("#view-reservar").hidden = view !== "reservar";
  $("#view-mi-reserva").hidden = view !== "mi-reserva";
  $("#view-mi-negocio").hidden = view !== "mi-negocio";
  $$(".nav-link").forEach((a) => (a.dataset.nav === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  renderSaved();
  if (view === "mi-negocio") ownerPortal?.load();
}
window.addEventListener("hashchange", () => {
  showView();
  if (location.hash !== "#paso-negocio") window.scrollTo({ top: 0 });
});

/* ---------------- Pasos ---------------- */
function goStep(step, { scroll = true } = {}) {
  state.step = step;
  $$(".step").forEach((el) => (el.hidden = el.dataset.step !== String(step)));
  $$(".steps li").forEach((li) => {
    const n = Number(li.dataset.stepInd);
    const cur = step === "done" ? 5 : step;
    li.classList.toggle("is-current", n === cur);
    li.classList.toggle("is-done", n < cur);
  });
  if (scroll) $("#paso-negocio").scrollIntoView({ behavior: "smooth", block: "start" });
  if (step === 4) mountTurnstile("booking-captcha", "#book-form", "booking");
}

function renderSummary(code) {
  const set = (id, value) => {
    const el = $(id);
    const next = value || "—";
    if (el.textContent !== next) {
      el.textContent = next;
      el.classList.remove("filled");
      void el.offsetWidth;
      if (value) el.classList.add("filled");
    }
  };
  set("#sum-business", state.business?.name);
  set("#sum-service", state.service ? `${state.service.name} · ${dur(state.service.durationMinutes)}` : "");
  set("#sum-date", state.date ? longDate(state.date) : "");
  set("#sum-time", state.time || "");
  set("#sum-price", state.service ? price(state.service.priceCLP) : "");
  $("#sum-code").textContent = code || "CPX-······";
}

/* Paso 1: negocios */
function renderSectorFilter() {
  $("#sector-filter").innerHTML = sectorOptions().map(
    (s) => `<button type="button" class="chip" data-sector="${s.id}" aria-pressed="${s.id === state.sector}">${s.label}</button>`,
  ).join("");
}

function renderOwnerCategories() {
  const select = $("#owner-business-form [name=sector]");
  if (!select) return;
  select.innerHTML = [`<option value="">Elige un tipo de negocio</option>`]
    .concat(state.catalog.categories.map((category) => `<option value="${esc(category.id)}">${esc(category.name)}</option>`))
    .join("");
}

function renderBusinesses() {
  const list = state.catalog.businesses.filter((b) => state.sector === "todos" || b.sector === state.sector);
  $("#business-list").innerHTML = list.length
    ? list
        .map(
          (b) => `
      <button type="button" class="biz" data-business="${b.id}" data-sector="${b.sector}">
        <span class="biz-icon">${ICONS[b.sector] || GENERIC_ICON}</span>
        <span>
          <span class="tag">${esc(b.sectorLabel)}</span>
          <h3>${esc(b.name)}</h3>
          <p>${esc(b.tagline)} · ${esc(b.address)}</p>
        </span>
        <span class="arrow" aria-hidden="true">→</span>
      </button>`,
        )
        .join("")
    : `<div class="empty"><div class="empty-stub"></div><p>Aún no hay lugares en este rubro.</p></div>`;
}

/* Paso 2: servicios */
function renderServices() {
  const b = state.business;
  $("#svc-business-name").textContent = b.name;
  $("#service-list").innerHTML = b.services
    .map(
      (s) => `
    <button type="button" class="svc" data-service="${s.id}">
      <h3>${esc(s.name)}</h3>
      <p>${esc(s.description)}</p>
      <span class="svc-meta">
        <span class="dur">${dur(s.durationMinutes)}</span>
        <span class="price ${s.priceCLP === 0 ? "free" : ""}">${price(s.priceCLP)}</span>
      </span>
    </button>`,
    )
    .join("");
}

/* Paso 3: fecha y hora */
function renderDates() {
  const { today, bookingWindowDays } = state.catalog;
  const days = [];
  for (let i = 0; i <= bookingWindowDays; i++) days.push(addDays(today, i));
  if (!state.date || !days.includes(state.date) || !state.business.hours[weekdayOf(state.date)]) {
    state.date = days.find((d) => state.business.hours[weekdayOf(d)]) || days[0];
  }
  $("#date-strip").innerHTML = days
    .map((d, i) => {
      const closed = !state.business.hours[weekdayOf(d)];
      const dt = asDate(d);
      const wd = i === 0 ? "Hoy" : i === 1 ? "Mañana" : dt.toLocaleDateString("es-CL", { weekday: "short" }).replace(".", "");
      const mon = dt.toLocaleDateString("es-CL", { month: "short" }).replace(".", "");
      return `<button type="button" class="day" role="option" data-date="${d}" aria-selected="${d === state.date}" ${closed ? 'disabled aria-label="Cerrado"' : ""}>
        <small>${wd}</small><b>${dt.getDate()}</b><small>${closed ? "cerrado" : mon}</small></button>`;
    })
    .join("");
  requestAnimationFrame(() => $(".day[aria-selected='true']")?.scrollIntoView({ inline: "nearest", block: "nearest" }));
}

async function loadSlots() {
  const req = ++state.availabilityReq;
  const box = $("#slots");
  box.innerHTML = `<div class="slot-grid">${'<div class="skeleton sk-slot"></div>'.repeat(12)}</div>`;
  try {
    const q = new URLSearchParams({ business: state.business.id, service: state.service.id, date: state.date });
    const data = await api(`/api/availability?${q}`);
    if (req !== state.availabilityReq) return;
    renderSlots(data);
  } catch (e) {
    if (req !== state.availabilityReq) return;
    box.innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button type="button" class="btn btn-ghost" data-retry-slots>Reintentar</button></div>`;
  }
}

function renderSlots(data) {
  const box = $("#slots");
  const free = data.slots.filter((s) => s.available);
  if (!data.open || data.slots.length === 0 || free.length === 0) {
    const msg = !data.open
      ? "Este día el lugar no atiende."
      : data.slots.length === 0
        ? "Ya no quedan horarios para hoy."
        : "Todos los cupos de este día están tomados.";
    box.innerHTML = `<div class="empty"><div class="empty-stub"></div><p>${msg} Prueba con otro día.</p></div>`;
    return;
  }
  const groups = [
    { label: "Mañana", test: (m) => m < 12 * 60 },
    { label: "Tarde", test: (m) => m >= 12 * 60 && m < 18 * 60 },
    { label: "Noche", test: (m) => m >= 18 * 60 },
  ];
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  box.innerHTML =
    groups
      .map((g) => {
        const items = data.slots.filter((s) => g.test(mins(s.time)));
        if (!items.length) return "";
        return `<div class="slot-group"><h4>${g.label}</h4><div class="slot-grid">${items
          .map(
            (s) =>
              `<button type="button" class="slot" data-time="${s.time}" ${s.available ? "" : 'disabled aria-label="' + s.time + ' ocupado"'} aria-pressed="${s.time === state.time}">${s.time}</button>`,
          )
          .join("")}</div></div>`;
      })
      .join("") +
    `<div class="slots-note"><p>${free.length} ${free.length === 1 ? "cupo libre" : "cupos libres"} · ${longDate(data.date)}</p>
     <button type="button" class="btn btn-accent" data-continue ${state.time && free.some((s) => s.time === state.time) ? "" : "disabled"}>Continuar →</button></div>`;
  if (state.time && !free.some((s) => s.time === state.time)) {
    state.time = null;
    renderSummary();
  }
}

/* Paso 4: reservar */
function clearErrors(form) {
  $$(".field", form).forEach((f) => f.classList.remove("has-error"));
  $$(".field-error", form).forEach((e) => (e.textContent = ""));
}

async function submitBooking(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  clearErrors(form);
  $("#form-error").textContent = "";
  const fd = Object.fromEntries(new FormData(form));

  const local = {};
  if ((fd.name || "").trim().length < 2) local.name = "Ingresa tu nombre.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((fd.email || "").trim())) local.email = "Ingresa un correo válido.";
  if (Object.keys(local).length) return showFieldErrors(form, local);

  const btn = $("#book-submit");
  btn.disabled = true;
  btn.textContent = "Reservando…";
  try {
    const appt = await api("/api/appointments", {
      method: "POST",
      body: JSON.stringify({
        businessId: state.business.id,
        serviceId: state.service.id,
        date: state.date,
        time: state.time,
        ...fd,
      }),
    });
    remember(appt.code, appt.customerEmail);
    renderSummary(appt.code);
    renderDone(appt);
    form.reset();
    goStep("done");
  } catch (e) {
    if (e.status === 422 && e.data?.fieldErrors) showFieldErrors(form, e.data.fieldErrors);
    else if (e.status === 409) {
      toast(e.message);
      state.time = null;
      renderSummary();
      goStep(3);
      loadSlots();
    } else $("#form-error").textContent = e.message;
  } finally {
    resetTurnstile("booking-captcha", "#book-form");
    btn.disabled = false;
    btn.textContent = "Confirmar reserva";
  }
}

function showFieldErrors(form, errors) {
  for (const [name, msg] of Object.entries(errors)) {
    const el = $(`[data-error="${name}"]`, form);
    if (el) {
      el.textContent = msg;
      el.closest(".field").classList.add("has-error");
    }
  }
  const first = Object.keys(errors)[0];
  form.elements[first]?.focus();
}

function renderDone(a) {
  $("#done").innerHTML = `
    <div class="done-head">
      <span class="done-check" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>
      <h2>¡Listo, ${esc(a.customerName.split(" ")[0])}! Tu cupo está reservado.</h2>
    </div>
    <div class="code-big">
      <div><small>Código de reserva</small><b>${esc(a.code)}</b></div>
      <button type="button" class="btn btn-ghost" data-copy="${esc(a.code)}">Copiar código</button>
    </div>
    <p><b>${esc(a.service.name)}</b> en <b>${esc(a.business.name)}</b> · ${longDate(a.date)}, de ${a.time} a ${a.endTime} h. Dirección: ${esc(a.business.address)}.</p>
    <p>Guarda el código: con él y tu correo (<b>${esc(a.customerEmail)}</b>) puedes revisar o cancelar la cita en “Mi reserva”.</p>
    <div class="done-actions">
      <button type="button" class="btn btn-ink" data-ics="${esc(a.code)}">Agregar a mi calendario</button>
      <a class="btn btn-ghost" href="#mi-reserva" data-open-saved="${esc(a.code)}">Ver mi reserva</a>
      <button type="button" class="btn btn-ghost" data-restart>Hacer otra reserva</button>
    </div>`;
  lastBooked = a;
}
let lastBooked = null;

function downloadIcs(a) {
  const dt = (date, time) => date.replaceAll("-", "") + "T" + time.replace(":", "") + "00";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const txt = (s) => String(s).replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cupox//Reservas//ES", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:${a.code}@cupox`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=America/Santiago:${dt(a.date, a.time)}`, `DTEND;TZID=America/Santiago:${dt(a.date, a.endTime)}`,
    `SUMMARY:${txt(`${a.service.name} · ${a.business.name}`)}`,
    `LOCATION:${txt(a.business.address)}`,
    `DESCRIPTION:${txt(`Reserva Cupox ${a.code}`)}`,
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `cupox-${a.code}.ics` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function restart() {
  Object.assign(state, { business: null, service: null, date: null, time: null });
  renderSummary();
  goStep(1);
}

/* ---------------- Mi reserva ---------------- */
const SAVED_KEY = "cupox:reservas";
const saved = () => {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY)) || []; } catch { return []; }
};
function remember(code, email) {
  const list = saved().filter((s) => s.code !== code);
  list.unshift({ code, email });
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 8))); } catch { /* sin almacenamiento */ }
}
function renderSaved() {
  const list = saved();
  const markup = list.length
    ? `<h3>Reservas hechas en este dispositivo</h3><ul>${list
        .map((s) => `<li><button type="button" data-saved="${esc(s.code)}">${esc(s.code)}</button></li>`)
        .join("")}</ul>`
    : "";
  $("#saved").innerHTML = markup;
  $("#quick-saved").innerHTML = markup;
}

async function lookup(code, email) {
  const out = $("#lookup-result");
  const err = $("#lookup-error");
  err.textContent = "";
  out.innerHTML = `<div class="skeleton" style="height:340px;border-radius:18px"></div>`;
  try {
    const a = await api(`/api/appointments/${encodeURIComponent(code)}?email=${encodeURIComponent(email)}`);
    remember(a.code, a.customerEmail);
    renderSaved();
    renderResult(a);
  } catch (e) {
    err.textContent = e.message;
    out.innerHTML = `<div class="empty"><div class="empty-stub"></div><p>Revisa que el código y el correo sean los mismos que usaste al reservar.</p></div>`;
  }
}

function renderResult(a) {
  const cancelled = a.status === "cancelled";
  const pill = cancelled
    ? `<span class="status-pill off">Cancelada</span>`
    : a.cancellable
      ? `<span class="status-pill ok">Confirmada</span>`
      : `<span class="status-pill past">Finalizada</span>`;
  $("#lookup-result").innerHTML = `
    <div class="result-card">
      ${pill}
      <div class="ticket ${cancelled ? "is-cancelled" : ""}">
        <div class="ticket-top"><span class="ticket-label">${esc(a.business.sectorLabel || "Reserva")}</span><span class="ticket-code mono">${esc(a.code)}</span></div>
        <dl class="ticket-rows">
          <div><dt>Lugar</dt><dd>${esc(a.business.name)}</dd></div>
          <div><dt>Servicio</dt><dd>${esc(a.service.name)}</dd></div>
          <div><dt>Día</dt><dd>${longDate(a.date)}</dd></div>
          <div><dt>Hora</dt><dd class="mono">${a.time}–${a.endTime}</dd></div>
          <div><dt>A nombre de</dt><dd>${esc(a.customerName)}</dd></div>
          ${a.business.address ? `<div><dt>Dirección</dt><dd>${esc(a.business.address)}</dd></div>` : ""}
        </dl>
        <div class="ticket-perf"></div>
        <div class="ticket-foot"><span>Total</span><strong>${a.service.priceCLP != null ? price(a.service.priceCLP) : "—"}</strong></div>
      </div>
      <div class="result-actions" id="result-actions">
        ${a.cancellable ? `<button type="button" class="btn btn-ink" data-ics-result>Agregar al calendario</button><button type="button" class="btn btn-danger" data-ask-cancel>Cancelar reserva</button>` : ""}
      </div>
    </div>`;
  currentResult = a;
  if (window.matchMedia("(max-width: 960px)").matches) {
    $("#lookup-result").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
let currentResult = null;

async function cancelCurrent(btn) {
  btn.disabled = true;
  btn.textContent = "Cancelando…";
  try {
    const a = await api(`/api/appointments/${encodeURIComponent(currentResult.code)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ email: currentResult.customerEmail }),
    });
    renderResult(a);
    toast("Tu reserva fue cancelada y el cupo quedó libre.");
  } catch (e) {
    toast(e.message);
    btn.disabled = false;
    btn.textContent = "Sí, cancelar";
  }
}

/* ---------------- Eventos ---------------- */
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("button, a");
  if (!t) return;

  if (t.matches("[data-sector]") && t.classList.contains("chip")) {
    state.sector = t.dataset.sector;
    renderSectorFilter();
    renderBusinesses();
  } else if (t.matches("[data-business]")) {
    state.business = state.catalog.businesses.find((b) => b.id === t.dataset.business);
    state.service = null; state.time = null;
    renderSummary();
    renderServices();
    goStep(2);
  } else if (t.matches("[data-service]")) {
    state.service = state.business.services.find((s) => s.id === t.dataset.service);
    state.time = null;
    renderSummary();
    renderDates();
    renderSummary();
    goStep(3);
    loadSlots();
  } else if (t.matches(".day[data-date]")) {
    state.date = t.dataset.date;
    state.time = null;
    $$(".day").forEach((d) => d.setAttribute("aria-selected", d === t));
    renderSummary();
    loadSlots();
  } else if (t.matches(".slot[data-time]")) {
    state.time = t.dataset.time;
    $$(".slot").forEach((s) => s.setAttribute("aria-pressed", s === t));
    $("[data-continue]")?.removeAttribute("disabled");
    renderSummary();
  } else if (t.matches("[data-continue]")) {
    goStep(4);
    setTimeout(() => $("#book-form [name=name]").focus({ preventScroll: true }), 350);
  } else if (t.matches("[data-retry-slots]")) {
    loadSlots();
  } else if (t.matches("[data-strip]")) {
    $("#date-strip").scrollBy({ left: Number(t.dataset.strip) * 320, behavior: "smooth" });
  } else if (t.matches("[data-back]")) {
    goStep(Number(t.dataset.back));
    if (t.dataset.back === "3") loadSlots();
  } else if (t.matches("[data-copy]")) {
    navigator.clipboard?.writeText(t.dataset.copy).then(() => toast("Código copiado"), () => toast(t.dataset.copy));
  } else if (t.matches("[data-ics]") && lastBooked) {
    downloadIcs(lastBooked);
  } else if (t.matches("[data-ics-result]") && currentResult) {
    downloadIcs(currentResult);
  } else if (t.matches("[data-restart]")) {
    restart();
  } else if (t.matches("[data-open-saved]")) {
    const s = saved().find((x) => x.code === t.dataset.openSaved);
    if (s) setTimeout(() => fillAndLookup(s), 0);
  } else if (t.matches("[data-saved]")) {
    const s = saved().find((x) => x.code === t.dataset.saved);
    if (s) {
      if (t.closest("#quick-saved")) location.hash = "#mi-reserva";
      fillAndLookup(s);
    }
  } else if (t.matches("[data-ask-cancel]")) {
    $("#result-actions").innerHTML = `<div class="confirm-box"><p>¿Seguro que quieres cancelar? El cupo quedará libre para otra persona.</p>
      <div class="result-actions"><button type="button" class="btn btn-danger" data-do-cancel>Sí, cancelar</button><button type="button" class="btn btn-ghost" data-keep>No, mantener</button></div></div>`;
  } else if (t.matches("[data-do-cancel]")) {
    cancelCurrent(t);
  } else if (t.matches("[data-keep]")) {
    renderResult(currentResult);
  }
});

function fillAndLookup({ code, email }) {
  const f = $("#lookup-form");
  f.elements.code.value = code;
  f.elements.email.value = email;
  lookup(code, email);
}

$("#book-form").addEventListener("submit", submitBooking);
$("#lookup-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget;
  const code = f.elements.code.value.trim().toUpperCase();
  const email = f.elements.email.value.trim();
  if (!code || !email) {
    $("#lookup-error").textContent = "Ingresa el código y el correo de tu reserva.";
    return;
  }
  lookup(code, email);
});

$("#quick-lookup-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget;
  const code = f.elements.code.value.trim().toUpperCase();
  const email = f.elements.email.value.trim();
  if (!code || !email) {
    $("#quick-lookup-error").textContent = "Ingresa el código y el correo de tu reserva.";
    return;
  }
  $("#quick-lookup-error").textContent = "";
  location.hash = "#mi-reserva";
  lookup(code, email);
});

/* ---------------- Inicio ---------------- */
async function init() {
  try {
    const config = await api("/api/config");
    state.turnstileSiteKey = config.turnstileSiteKey || "";
  } catch {
    state.turnstileSiteKey = "";
  }
  ownerPortal = createOwnerPortal({ api, mountTurnstile, resetTurnstile });
  showView();
  renderSectorFilter();
  goStep(1, { scroll: false });
  try {
    state.catalog = await api("/api/catalog");
    state.catalog.categories ||= [];
    renderSectorFilter();
    renderOwnerCategories();
    renderBusinesses();
    const linkedBusinessId = new URLSearchParams(window.location.search).get("negocio");
    const linkedBusiness = state.catalog.businesses.find((business) => business.id === linkedBusinessId);
    if (linkedBusiness) {
      state.business = linkedBusiness;
      state.service = null;
      state.date = null;
      state.time = null;
      renderSummary();
      renderServices();
      goStep(2, { scroll: false });
    }
  } catch (e) {
    $("#business-list").innerHTML = `<div class="empty"><p>No pudimos cargar los lugares. ${esc(e.message)}</p><button type="button" class="btn btn-ghost" onclick="location.reload()">Reintentar</button></div>`;
  }
}
init();
