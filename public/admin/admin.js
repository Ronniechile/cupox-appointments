const ADMIN_THEME_STORAGE_KEY = "cupox-admin-theme";
const $ = (selector, root = document) => root.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const currency = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const sectorName = (id) => (state.snapshot?.categories || []).find((category) => category.id === id)?.name;
const localISODate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const state = { snapshot: null, email: "", editingBusinessId: null, serviceBusinessId: null, editingServiceId: null, pendingConfirm: null, businessSearch: "", businessPlanFilter: "premium", expandedBusinesses: new Set(), expandedServices: new Set(), activeTab: "usage", usage: null, usageRequestId: 0, selectedDate: localISODate(), customers: [], customerOffset: 0, customerSearch: "", customerPlanFilter: "all", customerBookingFilter: "all", customerView: "cards", customerHasMore: false, customerLoading: false, customerRequestId: 0, customerSearchTimer: null, expandedBusinessId: "", customerHistoryBusinessId: "", customerHistory: [], customerHistoryError: "" };

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "same-origin", cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || data.message || "No pudimos completar la solicitud.");
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return data;
}

function setFeedback(element, message = "", isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

const verificationNotice = new URLSearchParams(window.location.search).get("emailVerified");
if (verificationNotice === "1") {
  const notice = $("#verification-notice");
  notice.textContent = "Correo confirmado. Para entrar al panel, inicia sesión con tu correo y contraseña.";
  notice.hidden = false;
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete("emailVerified");
  window.history.replaceState(null, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
}

function setBusy(button, busy, text) {
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = text;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.textContent = button.dataset.originalText;
    delete button.dataset.originalText;
  }
}

function showLogin(message = "") {
  $("#dashboard-view").hidden = true;
  $("#login-view").hidden = false;
  $("#login-error").textContent = message;
  $("#login-form [name=password]").value = "";
}

function setTheme(theme, persist = true) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  const button = $("#theme-toggle");
  button.textContent = isDark ? "Modo claro" : "Modo oscuro";
  button.setAttribute("aria-label", isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
  button.setAttribute("aria-pressed", String(isDark));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark ? "#151f2b" : "#e9eff5");
  if (persist) {
    try {
      window.localStorage.setItem(ADMIN_THEME_STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // Keep the selected theme for this page even if browser storage is unavailable.
    }
  }
}

setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light", false);

$("#theme-toggle").addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});

function normalizeSearch(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function formatDate(date, time) {
  const parts = String(date).split("-");
  const displayDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : date;
  return `${displayDate} · ${time || "—"}`;
}

function appointmentStatusLabel(status) {
  return status === "expired" ? "Caducada" : status === "cancelled" ? "Cancelada" : "Confirmada";
}

function appointmentStatusClass(status) {
  return status === "expired" ? "expired" : status === "cancelled" ? "cancelled" : "confirmed";
}

function renderDailyReservations() {
  const dateInput = $("#reservation-date");
  const list = $("#daily-reservations-list");
  dateInput.value = state.selectedDate;
  const appointments = (state.snapshot?.appointments || [])
    .filter((appointment) => appointment.date === state.selectedDate)
    .sort((left, right) => String(left.time).localeCompare(String(right.time)));
  const dateLabel = new Intl.DateTimeFormat("es-CL", { dateStyle: "full" }).format(new Date(`${state.selectedDate}T12:00:00`));
  $("#daily-reservations-heading").textContent = dateLabel;
  $("#daily-reservations-count").textContent = `${appointments.length} ${appointments.length === 1 ? "reserva" : "reservas"}`;
  list.innerHTML = appointments.length ? appointments.map((appointment) => `<article class="daily-reservation-row is-${appointmentStatusClass(appointment.status)}">
    <div class="daily-reservation-time">${escapeHTML(appointment.time || "—")}</div>
    <div class="daily-reservation-main"><strong>${escapeHTML(appointment.customerName)}</strong><span>${escapeHTML(appointment.customerEmail)}${appointment.customerPhone ? ` · ${escapeHTML(appointment.customerPhone)}` : ""}</span></div>
    <div class="daily-reservation-business"><strong>${escapeHTML(appointment.businessName || "Negocio")}</strong><span>${escapeHTML(appointment.serviceName || "Servicio")}</span></div>
    <span class="status-label ${appointmentStatusClass(appointment.status)}">${appointmentStatusLabel(appointment.status)}</span>
    <span class="reservation-code">Código ${escapeHTML(appointment.code)}</span>
    ${appointment.status === "confirmed" ? `<button class="button button-light button-small" type="button" data-cancel-appointment="${Number(appointment.id)}">Cancelar</button>` : ""}
  </article>`).join("") : '<p class="empty-state">No hay reservas para este día.</p>';
}

function renderUsage(data) {
  const content = $("#usage-content");
  const days = Number(data.days) || 30;
  const bookings = data.bookings || {};
  const businesses = data.businesses || {};
  const totalBookings = Number(bookings.total) || 0;
  const cancelledBookings = Number(bookings.cancelled) || 0;
  const cancellationRate = totalBookings ? `${((cancelledBookings / totalBookings) * 100).toFixed(1).replace(".", ",")}%` : "—";
  const uniqueCustomers = Number(bookings.uniqueCustomers) || 0;
  const recurringCustomers = Number(bookings.recurringCustomers) || 0;
  const recurrenceRate = uniqueCustomers ? `${((recurringCustomers / uniqueCustomers) * 100).toFixed(1).replace(".", ",")}%` : "—";
  const dayRows = Array.isArray(data.byDay) ? data.byDay : [];
  const topBusinesses = Array.isArray(data.topBusinesses) ? data.topBusinesses : [];
  const peak = Math.max(1, ...dayRows.map((row) => Number(row.count) || 0));
  const labelStep = Math.max(1, Math.ceil(dayRows.length / 8));
  const chart = dayRows.length ? `<div class="usage-chart" role="img" aria-label="Reservas creadas por día durante los últimos ${days} días">${dayRows.map((row, index) => {
    const count = Number(row.count) || 0;
    const height = Math.max(2, Math.round((count / peak) * 100));
    const parts = String(row.day).split("-");
    const label = parts.length === 3 ? `${parts[2]}/${parts[1]}` : row.day;
    return `<div class="usage-chart-column" title="${escapeHTML(label)}: ${count} ${count === 1 ? "reserva" : "reservas"}"><span class="usage-chart-count">${count || ""}</span><div class="usage-chart-track"><div class="usage-chart-bar" style="height:${height}%"></div></div><span class="usage-chart-label">${index % labelStep === 0 || index === dayRows.length - 1 ? escapeHTML(label) : ""}</span></div>`;
  }).join("")}</div>` : '<p class="empty-state">Todavía no hay reservas creadas en este período.</p>';
  const topList = topBusinesses.length ? `<ol class="usage-top-list">${topBusinesses.map((business) => `<li><span>${escapeHTML(business.name)}</span><strong>${Number(business.count) || 0}</strong></li>`).join("")}</ol>` : '<p class="empty-state">Sin actividad de reservas para mostrar.</p>';
  content.innerHTML = `<div class="usage-kpis">
    <article class="usage-kpi"><span class="usage-kpi-label">Reservas creadas</span><strong class="usage-kpi-value">${totalBookings}</strong><span class="usage-kpi-note">En los últimos ${days} días; considera también las canceladas.</span></article>
    <article class="usage-kpi"><span class="usage-kpi-label">Tasa de cancelación</span><strong class="usage-kpi-value">${cancellationRate}</strong><span class="usage-kpi-note">${cancelledBookings} de ${totalBookings} reservas creadas en los últimos ${days} días.</span></article>
    <article class="usage-kpi"><span class="usage-kpi-label">Negocios activos con reservas</span><strong class="usage-kpi-value">${Number(bookings.activeBusinesses) || 0}</strong><span class="usage-kpi-note">De ${Number(businesses.active) || 0} negocios activos en total.</span></article>
    <article class="usage-kpi"><span class="usage-kpi-label">Clientes únicos</span><strong class="usage-kpi-value">${Number(bookings.uniqueCustomers) || 0}</strong><span class="usage-kpi-note">Correos distintos que reservaron durante el período.</span></article>
    <article class="usage-kpi"><span class="usage-kpi-label">Tasa de recurrencia</span><strong class="usage-kpi-value">${recurrenceRate}</strong><span class="usage-kpi-note">${recurringCustomers} de ${uniqueCustomers} clientes únicos tuvieron más de una reserva creada en los últimos ${days} días; incluye cancelaciones.</span></article>
    <article class="usage-kpi"><span class="usage-kpi-label">Nuevos negocios</span><strong class="usage-kpi-value">${Number(businesses.newInPeriod) || 0}</strong><span class="usage-kpi-note">De ${Number(businesses.total) || 0} negocios registrados en total.</span></article>
  </div>
  <div class="usage-details">
    <section class="usage-block"><h3>Reservas a lo largo del tiempo</h3><p>Conteo por fecha de creación, en hora de Santiago.</p>${chart}</section>
    <section class="usage-block"><h3>Negocios con más reservas</h3><p>Ordenados por reservas creadas en este período.</p>${topList}
      <div class="usage-breakdown"><h3>Estado de las reservas</h3><ul class="usage-status-list"><li><span>Confirmadas</span><strong>${Number(bookings.confirmed) || 0}</strong></li><li><span>Canceladas</span><strong>${Number(bookings.cancelled) || 0}</strong></li></ul></div>
    </section>
  </div>`;
  content.setAttribute("aria-busy", "false");
}

async function loadUsage() {
  const requestId = ++state.usageRequestId;
  const days = $("#usage-period").value || "30";
  $("#usage-content").setAttribute("aria-busy", "true");
  setFeedback($("#usage-feedback"), "Consultando datos reales…");
  try {
    const data = await api(`/api/admin/usage?days=${encodeURIComponent(days)}`);
    if (requestId !== state.usageRequestId) return;
    state.usage = data;
    renderUsage(data);
    const updated = formatTimestamp(data.generatedAt);
    setFeedback($("#usage-feedback"), `Actualizado ${updated}. Métricas basadas en registros de reservas y cuentas.`);
  } catch (error) {
    if (requestId !== state.usageRequestId) return;
    if (error.status === 401 || error.status === 403) {
      showLogin(error.message || "Tu sesión ya no tiene acceso al panel.");
      return;
    }
    setFeedback($("#usage-feedback"), error.message, true);
    $("#usage-content").setAttribute("aria-busy", "false");
  }
}

function setActiveTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll("[data-admin-tab]").forEach((button) => {
    const selected = button.dataset.adminTab === tab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  $("#usage-panel").hidden = tab !== "usage";
  $("#businesses-panel").hidden = tab !== "businesses";
  $("#daily-reservations-panel").hidden = tab !== "reservations";
  $("#customers-panel").hidden = tab !== "customers";
  $("#categories-panel").hidden = tab !== "categories";
  if (tab === "usage") loadUsage();
  if (tab === "customers") loadCustomers();
}

function formatTimestamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" }).format(date);
}

function renderCustomerHistory() {
  if (state.customerHistoryError) return `<p class="empty-state" role="alert">${escapeHTML(state.customerHistoryError)}</p>`;
  if (state.customerHistoryBusinessId !== state.expandedBusinessId) return '<p class="empty-state">Cargando reservas…</p>';
  if (!state.customerHistory.length) return '<p class="empty-state">Este negocio aún no tiene reservas.</p>';
  return state.customerHistory.map((appointment) => `<article class="customer-history-row is-${appointmentStatusClass(appointment.status)}">
    <div><strong>${escapeHTML(formatDate(appointment.date, appointment.time))}</strong><span class="status-label ${appointmentStatusClass(appointment.status)}">${appointmentStatusLabel(appointment.status)}</span></div>
    <div><strong>${escapeHTML(appointment.businessName || "Negocio")} · ${escapeHTML(appointment.serviceName || "Servicio")}</strong><span>${Number(appointment.durationMinutes)} min · Código ${escapeHTML(appointment.code)} · Creada ${escapeHTML(formatTimestamp(appointment.createdAt))}</span></div>
    <div><strong>Comentario</strong><p>${escapeHTML(appointment.notes || "Sin comentario")}</p></div>
  </article>`).join("");
}

function renderCustomers() {
  const list = $("#customer-list");
  const customers = state.customers || [];
  const start = customers.length ? state.customerOffset + 1 : 0;
  const end = state.customerOffset + customers.length;
  $("#customer-result-count").textContent = customers.length
    ? `Negocios ${start}–${end}${state.customerHasMore ? " · hay más resultados" : ""}`
    : state.customerSearch ? "Sin resultados" : "0 negocios";
  $("#customers-page-label").textContent = customers.length ? `${start}–${end}` : "0";
  $("#customers-previous").disabled = state.customerOffset === 0 || state.customerLoading;
  $("#customers-next").disabled = !state.customerHasMore || state.customerLoading;
  list.setAttribute("aria-busy", String(state.customerLoading));

  if (!customers.length) {
    list.innerHTML = `<p class="empty-state">${state.customerSearch ? "No encontramos negocios con esa búsqueda." : "No hay negocios que coincidan con los filtros."}</p>`;
    $("#customer-table-body").innerHTML = `<tr><td class="customer-table-empty" colspan="8">No hay negocios para mostrar.</td></tr>`;
    return;
  }

  list.innerHTML = customers.map((customer, index) => {
    const businessId = String(customer.businessId || "");
    const expanded = state.expandedBusinessId === businessId;
    const bookingCount = Number(customer.totalBookings);
    const plan = customer.businessPlan === "premium" ? "Premium" : customer.businessPlan === "free" ? "Free" : "Sin plan";
    const owner = customer.ownerName || "Sin usuario asociado";
    const lastBooking = customer.lastBookingDate
      ? `<div class="customer-last-booking"><div><strong>Última reserva · ${escapeHTML(formatDate(customer.lastBookingDate, customer.lastBookingTime))}</strong><span>${escapeHTML(customer.serviceName || "Servicio")}</span></div><span class="status-label ${appointmentStatusClass(customer.lastBookingStatus)}">${appointmentStatusLabel(customer.lastBookingStatus)}</span>${customer.lastBookingNotes ? `<p>Comentario: ${escapeHTML(customer.lastBookingNotes)}</p>` : ""}</div>`
      : `<div class="customer-last-booking"><strong>Sin reservas todavía</strong></div>`;
    return `<article class="customer-card">
      <div class="customer-card-head">
        <div class="customer-primary">
          <strong>${escapeHTML(customer.businessName || "Negocio sin nombre")}</strong>
          <span class="customer-contact">${escapeHTML(owner)} · ${escapeHTML(customer.ownerEmail || "Sin correo asociado")}</span>
          <span class="customer-created">Cuenta creada ${escapeHTML(formatTimestamp(customer.businessCreatedAt))} · ${customer.businessStatus === "active" ? "Activa" : "Inactiva"}</span>
        </div>
        <div class="customer-actions">
          <span class="plan-badge">${plan}</span>
          <span class="customer-booking-count">${bookingCount} ${bookingCount === 1 ? "reserva" : "reservas"}</span>
          ${bookingCount ? `<button class="button button-light button-small" type="button" data-customer-history="${escapeHTML(businessId)}" aria-expanded="${expanded}" aria-controls="customer-history-${index}">${expanded ? "Ocultar reservas" : "Ver reservas"}</button>` : ""}
        </div>
      </div>
      ${lastBooking}
      ${bookingCount ? `<div id="customer-history-${index}" class="customer-history" ${expanded ? "" : "hidden"}>${expanded ? renderCustomerHistory() : ""}</div>` : ""}
    </article>`;
  }).join("");

  const tableBody = $("#customer-table-body");
  tableBody.innerHTML = customers.map((customer) => {
    const plan = customer.businessPlan === "premium" ? "Premium" : customer.businessPlan === "free" ? "Free" : "Sin plan";
    return `<tr>
      <td>${escapeHTML(customer.businessName || "Negocio sin nombre")}</td>
      <td>${escapeHTML(customer.ownerName || "Sin usuario asociado")}</td>
      <td>${escapeHTML(customer.ownerEmail || "—")}</td>
      <td><span class="plan-badge">${plan}</span></td>
      <td>${customer.businessStatus === "active" ? "Activo" : "Inactivo"}</td>
      <td>${Number(customer.totalBookings)}</td>
      <td>${escapeHTML(customer.lastBookingDate ? formatDate(customer.lastBookingDate, customer.lastBookingTime) : "—")}</td>
      <td>${escapeHTML(formatTimestamp(customer.businessCreatedAt))}</td>
    </tr>`;
  }).join("");
}

async function loadCustomers({ reset = false } = {}) {
  if (reset) {
    state.customerOffset = 0;
    state.expandedBusinessId = "";
    state.customerHistoryBusinessId = "";
    state.customerHistory = [];
    state.customerHistoryError = "";
  }
  const requestId = ++state.customerRequestId;
  state.customerLoading = true;
  renderCustomers();
  setFeedback($("#customers-feedback"), "Cargando clientes…");
  try {
    const params = new URLSearchParams({ offset: String(state.customerOffset), search: state.customerSearch, plan: state.customerPlanFilter, bookings: state.customerBookingFilter });
    const result = await api(`/api/admin/customers?${params}`);
    if (requestId !== state.customerRequestId) return;
    state.customers = Array.isArray(result.customers) ? result.customers : [];
    state.customerHasMore = Boolean(result.hasMore);
    setFeedback($("#customers-feedback"), "Datos actualizados.");
  } catch (error) {
    if (requestId !== state.customerRequestId) return;
    if (error.status === 401 || error.status === 403) {
      showLogin(error.message || "Esta cuenta no tiene acceso al panel administrativo.");
      return;
    }
    state.customers = [];
    state.customerHasMore = false;
    setFeedback($("#customers-feedback"), error.message, true);
  } finally {
    if (requestId === state.customerRequestId) {
      state.customerLoading = false;
      renderCustomers();
    }
  }
}

function setCustomerView(view) {
  state.customerView = view;
  const cardsSelected = view === "cards";
  $("#customer-cards-tab").setAttribute("aria-selected", String(cardsSelected));
  $("#customer-cards-tab").tabIndex = cardsSelected ? 0 : -1;
  $("#customer-table-tab").setAttribute("aria-selected", String(!cardsSelected));
  $("#customer-table-tab").tabIndex = cardsSelected ? -1 : 0;
  $("#customer-cards-view").hidden = !cardsSelected;
  $("#customer-table-view").hidden = cardsSelected;
}

const customerExportColumns = [
  ["Negocio", (customer) => customer.businessName || ""],
  ["Dueño", (customer) => customer.ownerName || "Sin usuario asociado"],
  ["Correo del dueño", (customer) => customer.ownerEmail || ""],
  ["Plan", (customer) => customer.businessPlan === "premium" ? "Premium" : customer.businessPlan === "free" ? "Free" : "Sin plan"],
  ["Estado", (customer) => customer.businessStatus === "active" ? "Activo" : "Inactivo"],
  ["Reservas", (customer) => Number(customer.totalBookings)],
  ["Fecha última reserva", (customer) => customer.lastBookingDate || ""],
  ["Hora última reserva", (customer) => customer.lastBookingTime || ""],
  ["Servicio última reserva", (customer) => customer.serviceName || ""],
  ["Cuenta creada", (customer) => formatTimestamp(customer.businessCreatedAt)],
];

function safeSpreadsheetText(value) {
  const text = String(value ?? "");
  return /^[\s]*[=+@\-]/.test(text) ? `'${text}` : text;
}

function csvCell(value) {
  return `"${safeSpreadsheetText(value).replaceAll('"', '""')}"`;
}

function xmlCell(value) {
  const text = safeSpreadsheetText(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
  return `<Cell><Data ss:Type="String">${text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character])}</Data></Cell>`;
}

function downloadCustomerFile(customers, format) {
  const rows = [customerExportColumns.map(([heading]) => heading), ...customers.map((customer) => customerExportColumns.map(([, value]) => value(customer)))];
  const content = format === "csv"
    ? `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`
    : `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Clientes"><Table>${rows.map((row) => `<Row>${row.map(xmlCell).join("")}</Row>`).join("")}</Table></Worksheet></Workbook>`;
  const mime = format === "csv" ? "text/csv;charset=utf-8" : "application/vnd.ms-excel;charset=utf-8";
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `negocios-${state.customerPlanFilter}-${state.customerBookingFilter}.${format}`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportCustomers(format, button) {
  setBusy(button, true, "Preparando…");
  setFeedback($("#customers-feedback"), "Preparando la descarga de todos los clientes filtrados…");
  try {
    const exported = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
      const params = new URLSearchParams({ offset: String(offset), search: state.customerSearch, plan: state.customerPlanFilter, bookings: state.customerBookingFilter, export: "1" });
      const result = await api(`/api/admin/customers?${params}`);
      exported.push(...(Array.isArray(result.customers) ? result.customers : []));
      hasMore = Boolean(result.hasMore);
      offset += 500;
      if (hasMore && offset > 100_000) throw new Error("La exportación supera el límite de registros por descarga.");
    }
    downloadCustomerFile(exported, format);
    setFeedback($("#customers-feedback"), `${exported.length} clientes descargados en ${format.toUpperCase()}.`);
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      showLogin(error.message || "Esta cuenta no tiene acceso al panel administrativo.");
      return;
    }
    setFeedback($("#customers-feedback"), error.message || "No pudimos preparar la descarga.", true);
  } finally {
    setBusy(button, false);
  }
}

async function toggleCustomerHistory(businessId) {
  if (state.expandedBusinessId === businessId) {
    state.expandedBusinessId = "";
    state.customerHistoryBusinessId = "";
    state.customerHistory = [];
    state.customerHistoryError = "";
    renderCustomers();
    return;
  }

  state.expandedBusinessId = businessId;
  state.customerHistoryBusinessId = "";
  state.customerHistory = [];
  state.customerHistoryError = "";
  renderCustomers();
  try {
    const params = new URLSearchParams({ businessId });
    const result = await api(`/api/admin/customers/history?${params}`);
    if (state.expandedBusinessId !== businessId) return;
    state.customerHistoryBusinessId = businessId;
    state.customerHistory = Array.isArray(result.appointments) ? result.appointments : [];
  } catch (error) {
    if (state.expandedBusinessId !== businessId) return;
    if (error.status === 401 || error.status === 403) {
      showLogin(error.message || "Esta cuenta no tiene acceso al panel administrativo.");
      return;
    }
    state.customerHistoryError = error.message || "No pudimos cargar las reservas.";
  }
  renderCustomers();
}

function renderCategories() {
  const categories = state.snapshot?.categories || [];
  $("#category-list").innerHTML = categories.length
    ? categories.map((category) => `<div class="category-row" data-category-id="${escapeHTML(category.id)}">
      <label class="field category-name"><span class="sr-only">Nombre del tipo</span><input value="${escapeHTML(category.name)}" maxlength="40" minlength="2" data-category-name aria-label="Nombre del tipo ${escapeHTML(category.name)}" /></label>
      <span class="category-meta">${category.businessCount} ${category.businessCount === 1 ? "negocio" : "negocios"}</span>
      <span class="status-badge ${category.active ? "is-active" : "is-inactive"}">${category.active ? "Activo" : "Inactivo"}</span>
      <button class="button button-light button-small" type="button" data-category-save>Guardar nombre</button>
      <button class="button button-light button-small" type="button" data-category-toggle>${category.active ? "Desactivar" : "Activar"}</button>
      <button class="button button-light button-small" type="button" data-category-delete ${category.businessCount > 0 ? "disabled title=\"Tiene negocios asociados\"" : ""}>Eliminar</button>
    </div>`).join("")
    : '<p class="empty-state">Aún no hay tipos de negocio.</p>';
  fillSectorSelect($("#business-form [name=sector]").value);
  renderCategorySuggestions();
}

function fillSectorSelect(selected = "") {
  const select = $("#business-form [name=sector]");
  const categories = state.snapshot?.categories || [];
  const options = categories.map((category) => `<option value="${escapeHTML(category.id)}" class="${category.active ? "option-active" : "option-inactive"}">${escapeHTML(category.name)} — ${category.active ? "Activo" : "Inactivo"}</option>`);
  if (selected && !categories.some((category) => category.id === selected)) {
    options.unshift(`<option value="${escapeHTML(selected)}" class="option-inactive">${escapeHTML(selected)} — Inactivo</option>`);
  }
  select.innerHTML = options.join("");
  if (selected) select.value = selected;
}

function renderCategorySuggestions() {
  const box = $("#category-suggestions");
  const term = normalizeText($("#category-name-input").value);
  const matches = term.length < 1 ? [] : (state.snapshot?.categories || []).filter((category) => normalizeText(category.name).includes(term));
  box.hidden = term.length < 1;
  if (term.length < 1) return;
  box.innerHTML = matches.length
    ? `<p class="suggestions-title">Tipos existentes parecidos</p>${matches.map((category) => `<div class="suggestion-row"><span>${escapeHTML(category.name)}</span><span class="status-badge ${category.active ? "is-active" : "is-inactive"}">${category.active ? "Activo" : "Inactivo"}</span></div>`).join("")}`
    : '<p class="suggestions-title">No existe un tipo parecido: puedes agregarlo.</p>';
}

function normalizeText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

$("#category-name-input").addEventListener("input", renderCategorySuggestions);

function renderBusinesses(businesses = state.snapshot?.businesses || []) {
  const list = $("#business-list");
  const resultCount = $("#business-result-count");
  const query = normalizeSearch(state.businessSearch);
  const filteredBusinesses = businesses.filter((business) => {
    if (state.businessPlanFilter !== "all" && business.plan !== state.businessPlanFilter) return false;
    const haystack = normalizeSearch([
      business.name,
      business.ownerEmail,
      business.address,
      business.tagline,
      business.sectorLabel,
      sectorName(business.sector),
      business.plan,
      business.status,
    ].join(" "));
    return haystack.includes(query);
  });

  list.setAttribute("aria-busy", "false");
  resultCount.textContent = `${filteredBusinesses.length} de ${businesses.length} ${businesses.length === 1 ? "negocio" : "negocios"}`;
  if (!filteredBusinesses.length) {
    list.innerHTML = businesses.length
      ? '<div class="empty-state">No encontramos negocios con esa búsqueda.</div>'
      : '<div class="empty-state">Aún no hay negocios registrados.</div>';
    return;
  }

  const appointments = state.snapshot?.appointments || [];
  list.innerHTML = filteredBusinesses.map((business, businessIndex) => {
    const businessId = String(business.id);
    const businessOpen = state.expandedBusinesses.has(businessId);
    const services = business.services || [];
    const activeServices = services.filter((service) => service.active);
    const allServicesActive = services.length > 0 && activeServices.length === services.length;
    const serviceLimitReached = business.plan === "free" && services.length >= 1;
    return `<article class="business-card ${business.plan === "premium" ? "is-premium" : ""}" data-business-card="${escapeHTML(businessId)}">
      <div class="business-card-head">
        <button class="business-toggle" type="button" data-toggle-business-details="${escapeHTML(businessId)}" aria-expanded="${businessOpen}" aria-controls="business-content-${businessIndex}">
          <span class="business-toggle-copy"><strong class="business-name">${escapeHTML(business.name)}</strong><span class="business-subtitle">${escapeHTML(sectorName(business.sector) || business.sectorLabel || business.sector)} · ${escapeHTML(business.address || "Sin dirección")}</span><span class="business-owner">${escapeHTML(business.ownerEmail || "Sin cuenta propietaria vinculada")}</span></span>
          <span class="disclosure-label">${businessOpen ? "Ocultar detalles" : "Ver detalles"}</span>
        </button>
        <div class="business-actions">
          ${business.plan === "premium" ? '<span class="plan-badge">Premium</span>' : ""}
          <span class="badge ${business.status === "active" ? "is-active" : "is-inactive"}">${business.status === "active" ? "Activo" : "Inactivo"}</span>
          <button class="button button-light button-small" type="button" data-edit-business="${escapeHTML(businessId)}">Editar</button>
          <button class="button button-light button-small" type="button" data-toggle-business="${escapeHTML(businessId)}" data-next-status="${business.status === "active" ? "inactive" : "active"}">${business.status === "active" ? "Desactivar" : "Activar"}</button>
        </div>
      </div>
      <div class="business-content" id="business-content-${businessIndex}" ${businessOpen ? "" : "hidden"}>
        <div class="business-summary"><span>Plan ${escapeHTML(business.plan)}</span><span>Zona horaria ${escapeHTML(business.timezone)}</span></div>
        <div class="service-section-head"><h4>Servicios <span>(${activeServices.length} activos · ${services.length} total)</span></h4><div class="service-section-actions">${services.length ? `<button class="button button-light button-small" type="button" data-toggle-services-all="${escapeHTML(businessId)}" aria-label="${allServicesActive ? "Desactivar" : "Activar"} todos los servicios de ${escapeHTML(business.name)}">${allServicesActive ? "Desactivar todos" : "Activar todos"}</button>` : ""}<button class="button button-light button-small" type="button" data-add-service="${escapeHTML(businessId)}" ${business.status !== "active" || serviceLimitReached ? "disabled" : ""}>${serviceLimitReached ? "Límite Gratis alcanzado" : "Agregar servicio"}</button></div></div>
        <div class="service-list">${services.length ? services.map((service, serviceIndex) => {
          const serviceId = String(service.id);
          const serviceKey = `${businessId}:${serviceId}`;
          const serviceOpen = state.expandedServices.has(serviceKey);
          const serviceAppointments = appointments.filter((appointment) => String(appointment.businessId) === businessId && String(appointment.serviceId) === serviceId);
          const reservationsId = `service-reservations-${businessIndex}-${serviceIndex}`;
          return `<article class="service-card" data-service-row="${escapeHTML(serviceId)}">
            <div class="service-row-head">
              <button class="service-toggle" type="button" data-toggle-service-reservations="${escapeHTML(serviceId)}" data-business-id="${escapeHTML(businessId)}" aria-expanded="${serviceOpen}" aria-controls="${reservationsId}">
                <span class="service-toggle-copy"><strong>${escapeHTML(service.name)}${service.active ? "" : " · Pausado"}</strong><span class="service-details">${Number(service.durationMinutes)} min · ${currency.format(Number(service.priceCLP))} · ${serviceAppointments.length} ${serviceAppointments.length === 1 ? "reserva" : "reservas"}</span></span>
                <span class="disclosure-label">${serviceOpen ? "Ocultar reservas" : "Ver reservas"}</span>
              </button>
              <div class="card-actions"><button class="button button-light button-small" type="button" data-edit-service="${escapeHTML(serviceId)}">Editar</button><button class="button button-light button-small" type="button" data-toggle-service="${escapeHTML(serviceId)}" data-next-active="${String(!service.active)}">${service.active ? "Pausar" : "Reactivar"}</button></div>
            </div>
            <div class="reservations-panel" id="${reservationsId}" ${serviceOpen ? "" : "hidden"}>
              <div class="reservations-heading"><strong>Reservas</strong><span>${serviceAppointments.length}</span></div>
              ${serviceAppointments.length ? serviceAppointments.map((appointment) => `<article class="reservation-row is-${appointmentStatusClass(appointment.status)}">
                <div class="reservation-date"><strong>${escapeHTML(formatDate(appointment.date, appointment.time))}</strong><span class="status-label ${appointmentStatusClass(appointment.status)}">${appointmentStatusLabel(appointment.status)}</span></div>
                <div class="reservation-customer"><strong>${escapeHTML(appointment.customerName)}</strong><span>${escapeHTML(appointment.customerEmail)}</span></div>
                <div class="reservation-code">Código ${escapeHTML(appointment.code)}${appointment.customerPhone ? ` · ${escapeHTML(appointment.customerPhone)}` : ""}</div>
                ${appointment.status === "confirmed" ? `<button class="button button-light button-small" type="button" data-cancel-appointment="${Number(appointment.id)}">Cancelar reserva</button>` : ""}
              </article>`).join("") : '<p class="empty-state reservation-empty">No hay reservas para este servicio.</p>'}
            </div>
          </article>`;
        }).join("") : '<p class="empty-state">Sin servicios configurados.</p>'}</div>
      </div>
    </article>`;
  }).join("");
}

async function loadDashboard() {
  const list = $("#business-list");
  list.setAttribute("aria-busy", "true");
  setFeedback($("#global-feedback"), "Cargando datos…");
  try {
    const snapshot = await api("/api/admin");
    state.snapshot = snapshot;
    $("#login-view").hidden = true;
    $("#dashboard-view").hidden = false;
    $("#admin-email").textContent = state.email;
    renderBusinesses(snapshot.businesses || []);
    renderCategories();
    renderDailyReservations();
    if (state.activeTab === "usage") await loadUsage();
    if (state.activeTab === "customers") await loadCustomers();
    setFeedback($("#global-feedback"), "Datos actualizados.");
    return true;
  } catch (error) {
    if (error.status === 401) {
      showLogin("Tu sesión venció. Inicia sesión nuevamente.");
      return false;
    }
    if (error.status === 403) {
      showLogin(error.message || "Esta cuenta no tiene acceso al panel administrativo.");
      return false;
    }
    setFeedback($("#global-feedback"), error.message, true);
    list.setAttribute("aria-busy", "false");
    return false;
  }
}

function openBusinessDialog(business = null) {
  state.editingBusinessId = business?.id ?? null;
  const dialog = $("#business-dialog");
  const form = $("#business-form");
  form.reset();
  fillSectorSelect(business?.sector ?? "");
  $("#business-dialog-title").textContent = business ? "Editar negocio" : "Agregar negocio";
  $("#business-submit").textContent = business ? "Guardar cambios" : "Crear negocio";
  $("#business-form-error").textContent = "";
  if (business) {
    for (const key of ["name", "sector", "tagline", "address", "timezone", "plan", "status"]) form.elements[key].value = business[key] ?? "";
    form.elements.ownerEmail.value = business.ownerEmail ?? "";
  } else {
    form.elements.timezone.value = "America/Santiago";
    form.elements.plan.value = "free";
    form.elements.status.value = "active";
  }
  dialog.showModal();
}

function openServiceDialog(business, service = null) {
  state.serviceBusinessId = business.id;
  state.editingServiceId = service?.id ?? null;
  const dialog = $("#service-dialog");
  const form = $("#service-form");
  form.reset();
  $("#service-dialog-title").textContent = service ? "Editar servicio" : "Agregar servicio";
  $("#service-business-name").textContent = `${business.name} · Plan ${business.plan}`;
  $("#service-form-error").textContent = "";
  form.elements.durationMinutes.value = service?.durationMinutes ?? 30;
  form.elements.durationMinutes.readOnly = business.plan === "free";
  if (service) {
    form.elements.name.value = service.name;
    form.elements.description.value = service.description || "";
    form.elements.priceCLP.value = String(service.priceCLP);
  }
  dialog.showModal();
}

function openConfirm({ title, message, action, buttonText = "Confirmar" }) {
  state.pendingConfirm = action;
  $("#confirm-title").textContent = title;
  $("#confirm-message").textContent = message;
  $("#confirm-accept").textContent = buttonText;
  setFeedback($("#confirm-error"), "", true);
  $("#confirm-dialog").hidden = false;
  $("#confirm-cancel").focus();
}

function closeConfirm() {
  $("#confirm-dialog").hidden = true;
  state.pendingConfirm = null;
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const email = String(values.email || "").trim().toLowerCase();
  const password = String(values.password || "");
  const errorEl = $("#login-error");
  errorEl.textContent = "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || password.length < 8) {
    errorEl.textContent = "Ingresa un correo válido y una contraseña de al menos 8 caracteres.";
    return;
  }
  const submit = $("#login-submit");
  setBusy(submit, true, "Verificando…");
  try {
    await api("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email, password, callbackURL: "/admin/?emailVerified=1" }),
    });
    state.email = email;
    await loadDashboard();
  } catch (error) {
    if (error.code === "EMAIL_NOT_VERIFIED") {
      errorEl.textContent = "Tu correo aún no está confirmado. Te enviamos un enlace nuevo; abre el más reciente antes de 1 hora. Al confirmarlo volverás aquí e iniciarás sesión de nuevo.";
    } else if (error.status === 403) {
      errorEl.textContent = "Esta cuenta no está autorizada para administrar Cupox.";
    } else {
      errorEl.textContent = "No pudimos iniciar sesión. Revisa tus datos e inténtalo otra vez.";
    }
  } finally {
    setBusy(submit, false);
  }
});

$("#refresh-button").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  setBusy(button, true, "Actualizando…");
  await loadDashboard();
  setBusy(button, false);
});

$("#signout-button").addEventListener("click", async () => {
  try {
    await api("/api/auth/sign-out", { method: "POST" });
  } finally {
    state.snapshot = null;
    state.usage = null;
    state.usageRequestId += 1;
    state.email = "";
    state.customerRequestId += 1;
    state.customerLoading = false;
    state.customers = [];
    state.expandedBusinessId = "";
    state.customerHistory = [];
    state.customerHistoryBusinessId = "";
    showLogin("Sesión cerrada.");
  }
});

$("#business-search").addEventListener("input", (event) => {
  state.businessSearch = event.currentTarget.value;
  renderBusinesses();
});

$("#business-plan-filter").addEventListener("change", (event) => {
  state.businessPlanFilter = event.currentTarget.value;
  renderBusinesses();
});

$("#usage-period").addEventListener("change", loadUsage);

document.querySelectorAll("[data-admin-tab]").forEach((button) => {
  button.addEventListener("click", () => setActiveTab(button.dataset.adminTab));
  button.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll("[data-admin-tab]")];
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextTab = tabs[(tabs.indexOf(button) + direction + tabs.length) % tabs.length];
    nextTab.focus();
    setActiveTab(nextTab.dataset.adminTab);
  });
});

$("#customer-search").addEventListener("input", (event) => {
  state.customerSearch = event.currentTarget.value.trim();
  window.clearTimeout(state.customerSearchTimer);
  state.customerSearchTimer = window.setTimeout(() => loadCustomers({ reset: true }), 250);
});

$("#customer-plan-filter").addEventListener("change", (event) => {
  state.customerPlanFilter = event.currentTarget.value;
  loadCustomers({ reset: true });
});

$("#customer-booking-filter").addEventListener("change", (event) => {
  state.customerBookingFilter = event.currentTarget.value;
  loadCustomers({ reset: true });
});

$("#customer-cards-tab").addEventListener("click", () => setCustomerView("cards"));
$("#customer-table-tab").addEventListener("click", () => setCustomerView("table"));
$("#customers-export-csv").addEventListener("click", (event) => exportCustomers("csv", event.currentTarget));
$("#customers-export-xls").addEventListener("click", (event) => exportCustomers("xls", event.currentTarget));

document.querySelectorAll("[role=tablist] .customer-view-tab").forEach((button) => {
  button.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = button.id === "customer-cards-tab" ? $("#customer-table-tab") : $("#customer-cards-tab");
    next.focus();
    setCustomerView(next.id === "customer-cards-tab" ? "cards" : "table");
  });
});

$("#customers-previous").addEventListener("click", () => {
  state.customerOffset = Math.max(0, state.customerOffset - 25);
  loadCustomers();
});

$("#customers-next").addEventListener("click", () => {
  if (!state.customerHasMore) return;
  state.customerOffset += 25;
  loadCustomers();
});

$("#customer-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-customer-history]");
  if (button) toggleCustomerHistory(button.dataset.customerHistory);
});

$("#reservation-date").addEventListener("change", (event) => {
  if (!event.currentTarget.value) return;
  state.selectedDate = event.currentTarget.value;
  renderDailyReservations();
});

function shiftSelectedDate(days) {
  const date = new Date(`${state.selectedDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  state.selectedDate = localISODate(date);
  renderDailyReservations();
}

$("#previous-day").addEventListener("click", () => shiftSelectedDate(-1));
$("#next-day").addEventListener("click", () => shiftSelectedDate(1));
$("#today-button").addEventListener("click", () => {
  state.selectedDate = localISODate();
  renderDailyReservations();
});

$("#add-business-button").addEventListener("click", () => openBusinessDialog());

$("#category-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $("#category-submit");
  setBusy(button, true, "Agregando…");
  try {
    await api("/api/admin/categories", { method: "POST", body: JSON.stringify({ name: String(form.elements.name.value).trim() }) });
    form.reset();
    await loadDashboard();
    renderCategorySuggestions();
    setFeedback($("#category-feedback"), "Tipo de negocio agregado.");
  } catch (error) {
    setFeedback($("#category-feedback"), error.message, true);
  } finally {
    setBusy(button, false);
  }
});

$("#category-list").addEventListener("click", async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const row = target?.closest("[data-category-id]");
  if (!target || !row) return;
  const id = row.dataset.categoryId;
  const category = state.snapshot?.categories.find((item) => item.id === id);
  if (!category) return;
  const url = `/api/admin/categories/${encodeURIComponent(id)}`;
  const feedback = $("#category-feedback");
  try {
    if (target.closest("[data-category-save]")) {
      await api(url, { method: "PATCH", body: JSON.stringify({ name: String(row.querySelector("[data-category-name]").value).trim() }) });
      await loadDashboard();
      setFeedback(feedback, "Nombre actualizado.");
    } else if (target.closest("[data-category-toggle]")) {
      await api(url, { method: "PATCH", body: JSON.stringify({ active: !category.active }) });
      await loadDashboard();
      setFeedback(feedback, category.active ? "Tipo desactivado." : "Tipo activado.");
    } else if (target.closest("[data-category-delete]")) {
      openConfirm({
        title: "Eliminar tipo de negocio",
        message: `¿Eliminar "${category.name}"? Esta acción no se puede deshacer.`,
        buttonText: "Eliminar",
        action: async () => {
          await api(url, { method: "DELETE" });
          await loadDashboard();
          setFeedback(feedback, "Tipo eliminado.");
        },
      });
    }
  } catch (error) {
    setFeedback(feedback, error.message, true);
  }
});

$("#business-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const payload = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value).trim()]));
  const button = $("#business-submit");
  setBusy(button, true, "Guardando…");
  setFeedback($("#business-form-error"), "");
  try {
    const path = state.editingBusinessId ? `/api/admin/businesses/${encodeURIComponent(state.editingBusinessId)}` : "/api/admin/businesses";
    await api(path, { method: state.editingBusinessId ? "PATCH" : "POST", body: JSON.stringify(payload) });
    $("#business-dialog").close();
    await loadDashboard();
    setFeedback($("#global-feedback"), state.editingBusinessId ? "Negocio actualizado." : "Negocio creado.");
  } catch (error) {
    setFeedback($("#business-form-error"), error.message, true);
  } finally {
    setBusy(button, false);
  }
});

document.addEventListener("click", async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest("#business-list")) return;

  const businessDisclosure = target.closest("[data-toggle-business-details]");
  if (businessDisclosure) {
    const businessId = businessDisclosure.dataset.toggleBusinessDetails;
    if (state.expandedBusinesses.has(businessId)) state.expandedBusinesses.delete(businessId);
    else state.expandedBusinesses.add(businessId);
    renderBusinesses();
    return;
  }
  const serviceDisclosure = target.closest("[data-toggle-service-reservations]");
  if (serviceDisclosure) {
    const serviceKey = `${serviceDisclosure.dataset.businessId}:${serviceDisclosure.dataset.toggleServiceReservations}`;
    if (state.expandedServices.has(serviceKey)) state.expandedServices.delete(serviceKey);
    else state.expandedServices.add(serviceKey);
    renderBusinesses();
    return;
  }
  const edit = target.closest("[data-edit-business]");
  if (edit) {
    const business = state.snapshot?.businesses.find((item) => item.id === edit.dataset.editBusiness);
    if (business) openBusinessDialog(business);
    return;
  }
  const addService = target.closest("[data-add-service]");
  if (addService) {
    const business = state.snapshot?.businesses.find((item) => item.id === addService.dataset.addService);
    if (business) openServiceDialog(business);
    return;
  }
  const editService = target.closest("[data-edit-service]");
  if (editService) {
    const business = state.snapshot?.businesses.find((item) => item.services.some((service) => service.id === editService.dataset.editService));
    const service = business?.services.find((item) => item.id === editService.dataset.editService);
    if (business && service) openServiceDialog(business, service);
    return;
  }
  const toggleBusiness = target.closest("[data-toggle-business]");
  if (toggleBusiness) {
    const business = state.snapshot?.businesses.find((item) => String(item.id) === toggleBusiness.dataset.toggleBusiness);
    if (!business) {
      setFeedback($("#global-feedback"), "No encontramos este negocio. Actualiza el panel e inténtalo de nuevo.", true);
      return;
    }
    const nextStatus = toggleBusiness.dataset.nextStatus;
    const saveStatus = async () => {
      toggleBusiness.disabled = true;
      try {
        await api(`/api/admin/businesses/${encodeURIComponent(business.id)}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
        await loadDashboard();
        setFeedback($("#global-feedback"), nextStatus === "active" ? "Negocio activado." : "Negocio desactivado.");
      } catch (error) {
        setFeedback($("#global-feedback"), error.message, true);
        toggleBusiness.disabled = false;
        throw error;
      }
    };
    if (nextStatus === "inactive") {
      openConfirm({
        title: "¿Desactivar este negocio?",
        message: `Se pausará la disponibilidad de ${business.name} y no podrá recibir nuevas reservas. ¿Estás de acuerdo?`,
        buttonText: "Sí, desactivar",
        action: saveStatus,
      });
    } else {
      await saveStatus();
    }
    return;
  }
  const toggleServicesAll = target.closest("[data-toggle-services-all]");
  if (toggleServicesAll) {
    const business = state.snapshot?.businesses.find((item) => String(item.id) === toggleServicesAll.dataset.toggleServicesAll);
    if (!business || !business.services.length) {
      setFeedback($("#global-feedback"), "No encontramos servicios para este negocio. Actualiza el panel e inténtalo de nuevo.", true);
      return;
    }
    const nextActive = !business.services.every((service) => service.active);
    const saveStatus = async () => {
      toggleServicesAll.disabled = true;
      try {
        await api(`/api/admin/businesses/${encodeURIComponent(business.id)}/services`, {
          method: "PATCH",
          body: JSON.stringify({ active: nextActive }),
        });
        await loadDashboard();
        setFeedback($("#global-feedback"), nextActive ? `Se activaron ${business.services.length} servicios de ${business.name}.` : `Se pausaron ${business.services.length} servicios de ${business.name}.`);
      } catch (error) {
        setFeedback($("#global-feedback"), error.message, true);
        toggleServicesAll.disabled = false;
        throw error;
      }
    };
    if (nextActive) {
      await saveStatus();
    } else {
      openConfirm({
        title: "¿Pausar todos los servicios?",
        message: `Los clientes ya no podrán reservar los ${business.services.length} servicios de ${business.name}. ¿Quieres continuar?`,
        buttonText: "Sí, pausar todos",
        action: saveStatus,
      });
    }
    return;
  }
  const toggleService = target.closest("[data-toggle-service]");
  if (toggleService) {
    const nextActive = toggleService.dataset.nextActive === "true";
    const serviceId = toggleService.dataset.toggleService;
    const service = state.snapshot?.businesses
      .flatMap((business) => business.services)
      .find((item) => item.id === serviceId);
    if (!service) {
      setFeedback($("#global-feedback"), "No encontramos este servicio. Actualiza el panel e inténtalo de nuevo.", true);
      return;
    }
    const saveStatus = async () => {
      toggleService.disabled = true;
      try {
        await api(`/api/admin/services/${encodeURIComponent(serviceId)}`, {
          method: "PATCH",
          body: JSON.stringify({ active: nextActive }),
        });
        await loadDashboard();
        setFeedback($("#global-feedback"), nextActive ? "Servicio reactivado." : "Servicio pausado; ya no aparecerá en la página principal.");
      } catch (error) {
        setFeedback($("#global-feedback"), error.message, true);
        toggleService.disabled = false;
        throw error;
      }
    };
    if (nextActive) {
      await saveStatus();
    } else {
      openConfirm({
        title: "¿Pausar este servicio?",
        message: `Los clientes ya no podrán reservar ${service.name}. ¿Quieres continuar?`,
        buttonText: "Sí, pausar servicio",
        action: saveStatus,
      });
    }
  }
});

$("#service-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('[type="submit"]');
  setBusy(submit, true, "Guardando…");
  setFeedback($("#service-form-error"), "");
  try {
    const business = state.snapshot?.businesses.find((item) => item.id === state.serviceBusinessId);
    const service = business?.services.find((item) => item.id === state.editingServiceId);
    const payload = { name: String(values.name).trim(), description: String(values.description).trim(), durationMinutes: Number(values.durationMinutes), priceCLP: Number(values.priceCLP) };
    if (service) payload.active = service.active;
    const path = state.editingServiceId
      ? `/api/admin/services/${encodeURIComponent(state.editingServiceId)}`
      : `/api/admin/businesses/${encodeURIComponent(state.serviceBusinessId)}/services`;
    await api(path, { method: state.editingServiceId ? "PATCH" : "POST", body: JSON.stringify(payload) });
    $("#service-dialog").close();
    await loadDashboard();
    setFeedback($("#global-feedback"), state.editingServiceId ? "Servicio actualizado." : "Servicio agregado.");
  } catch (error) {
    setFeedback($("#service-form-error"), error.message, true);
  } finally {
    setBusy(submit, false);
  }
});

$("#business-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-cancel-appointment]");
  if (!button) return;
  const appointment = state.snapshot?.appointments.find((item) => Number(item.id) === Number(button.dataset.cancelAppointment));
  if (!appointment) return;
  openConfirm({
    title: "Cancelar esta reserva",
    message: `Se cancelará la cita ${appointment.code} de ${appointment.customerName}. Esta acción libera el horario.`,
    buttonText: "Cancelar reserva",
    action: async () => {
      button.disabled = true;
      try {
        await api(`/api/admin/appointments/${Number(appointment.id)}`, { method: "DELETE" });
        await loadDashboard();
        setFeedback($("#global-feedback"), "Reserva cancelada y horario liberado.");
      } catch (error) {
        setFeedback($("#global-feedback"), error.message, true);
        button.disabled = false;
        throw error;
      }
    },
  });
});

$("#daily-reservations-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-cancel-appointment]");
  if (!button) return;
  const appointment = state.snapshot?.appointments.find((item) => Number(item.id) === Number(button.dataset.cancelAppointment));
  if (!appointment) return;
  openConfirm({
    title: "Cancelar esta reserva",
    message: `Se cancelará la cita ${appointment.code} de ${appointment.customerName}. Esta acción libera el horario.`,
    buttonText: "Cancelar reserva",
    action: async () => {
      button.disabled = true;
      try {
        await api(`/api/admin/appointments/${Number(appointment.id)}`, { method: "DELETE" });
        await loadDashboard();
        setFeedback($("#global-feedback"), "Reserva cancelada y horario liberado.");
      } catch (error) {
        setFeedback($("#global-feedback"), error.message, true);
        button.disabled = false;
        throw error;
      }
    },
  });
});

$("#confirm-cancel").addEventListener("click", closeConfirm);
$("#confirm-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) closeConfirm();
});
$("#confirm-accept").addEventListener("click", async (event) => {
  if (!state.pendingConfirm) return;
  const button = event.currentTarget;
  setBusy(button, true, "Procesando…");
  setFeedback($("#confirm-error"), "", true);
  try {
    await state.pendingConfirm();
    closeConfirm();
  } catch (error) {
    setFeedback($("#confirm-error"), error.message || "No pudimos completar la acción.", true);
  } finally {
    setBusy(button, false);
  }
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});
document.querySelectorAll("dialog").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
});

api("/api/admin").then((snapshot) => {
  state.snapshot = snapshot;
  state.email = "sesión activa";
  $("#login-view").hidden = true;
  $("#dashboard-view").hidden = false;
  renderBusinesses(snapshot.businesses || []);
  renderDailyReservations();
}).catch((error) => {
  if (error.status === 403) $("#login-error").textContent = error.message;
  else if (error.status !== 401) $("#login-error").textContent = "No pudimos conectar con el panel. Intenta nuevamente.";
  $("#business-list").setAttribute("aria-busy", "false");
});
