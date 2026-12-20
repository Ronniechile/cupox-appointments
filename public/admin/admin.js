const $ = (selector, root = document) => root.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const currency = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const sectorNames = { belleza: "Belleza", automotriz: "Automotriz", salud: "Salud" };
const state = { snapshot: null, email: "", editingBusinessId: null, serviceBusinessId: null, editingServiceId: null, pendingConfirm: null };

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "same-origin", cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "No pudimos completar la solicitud.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function setFeedback(element, message = "", isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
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

function renderMetrics(snapshot) {
  $("#count-businesses").textContent = String(snapshot.counts?.businesses ?? snapshot.businesses.length);
  $("#count-premium").textContent = String(snapshot.counts?.premium ?? snapshot.businesses.filter((business) => business.plan === "premium").length);
  $("#count-appointments").textContent = String(snapshot.counts?.appointments ?? snapshot.appointments.length);
  $("#business-tab-count").textContent = String(snapshot.businesses.length);
  $("#appointment-tab-count").textContent = String(snapshot.appointments.length);
}

function renderBusinesses(businesses) {
  const list = $("#business-list");
  list.setAttribute("aria-busy", "false");
  if (!businesses.length) {
    list.innerHTML = '<div class="empty-state">Aún no hay negocios registrados.</div>';
    return;
  }
  list.innerHTML = businesses.map((business) => {
    const services = business.services || [];
    const activeServices = services.filter((service) => service.active);
    const serviceLimitReached = business.plan === "free" && services.length >= 1;
    return `<article class="business-card" data-business-card="${escapeHTML(business.id)}">
      <div class="business-card-head">
        <div>
          <h3>${escapeHTML(business.name)}</h3>
          <div class="business-meta">
            <span>${escapeHTML(sectorNames[business.sector] || business.sectorLabel || business.sector)}</span>
            <span>${escapeHTML(business.ownerEmail || "Sin cuenta propietaria vinculada")}</span>
            <span>${escapeHTML(business.address || "Sin dirección")}</span>
          </div>
          <p class="business-meta">Plan ${escapeHTML(business.plan)} · Zona ${escapeHTML(business.timezone)}</p>
        </div>
        <div class="card-actions">
          <span class="badge ${business.status === "inactive" ? "is-inactive" : ""}">${business.status === "active" ? "Activo" : "Inactivo"}</span>
          <button class="button button-light button-small" type="button" data-edit-business="${escapeHTML(business.id)}">Editar</button>
          <button class="button button-light button-small" type="button" data-toggle-business="${escapeHTML(business.id)}" data-next-status="${business.status === "active" ? "inactive" : "active"}">${business.status === "active" ? "Desactivar" : "Activar"}</button>
        </div>
      </div>
      <div class="service-section">
        <div class="service-section-head"><h4>Servicios <span class="business-meta">(${activeServices.length} activos)</span></h4><button class="button button-light button-small" type="button" data-add-service="${escapeHTML(business.id)}" ${business.status !== "active" || serviceLimitReached ? "disabled" : ""}>${serviceLimitReached ? "Límite Gratis alcanzado" : "Agregar servicio"}</button></div>
        <div class="service-list">${services.length ? services.map((service) => `<div class="service-row" data-service-row="${escapeHTML(service.id)}">
          <div><strong>${escapeHTML(service.name)}${service.active ? "" : " · Pausado"}</strong><p>${escapeHTML(service.description || "Sin descripción")}</p></div>
          <span class="service-details">${Number(service.durationMinutes)} min · ${currency.format(Number(service.priceCLP))}</span>
          <div class="card-actions"><button class="button button-light button-small" type="button" data-edit-service="${escapeHTML(service.id)}">Editar</button><button class="button button-light button-small" type="button" data-toggle-service="${escapeHTML(service.id)}" data-next-active="${String(!service.active)}">${service.active ? "Pausar" : "Reactivar"}</button></div>
        </div>`).join("") : '<p class="empty-state">Sin servicios configurados.</p>'}</div>
      </div>
    </article>`;
  }).join("");
}

function formatDate(date, time) {
  const parts = String(date).split("-");
  const displayDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : date;
  return `${displayDate} · ${time || "—"}`;
}

function renderAppointments(appointments) {
  const body = $("#appointment-list");
  if (!appointments.length) {
    body.innerHTML = '<tr><td colspan="6"><div class="empty-state">No hay reservas para mostrar.</div></td></tr>';
    return;
  }
  body.innerHTML = appointments.map((appointment) => `<tr>
    <td><strong>${escapeHTML(formatDate(appointment.date, appointment.time))}</strong><small>Código ${escapeHTML(appointment.code)}</small></td>
    <td>${escapeHTML(appointment.businessName || "Negocio eliminado")}</td>
    <td>${escapeHTML(appointment.serviceName || "Servicio")}</td>
    <td><strong>${escapeHTML(appointment.customerName)}</strong><small>${escapeHTML(appointment.customerEmail)}</small></td>
    <td><span class="status-label ${appointment.status === "confirmed" ? "confirmed" : ""}">${appointment.status === "confirmed" ? "Confirmada" : "Cancelada"}</span></td>
    <td>${appointment.status === "confirmed" ? `<button class="button button-light button-small" type="button" data-cancel-appointment="${Number(appointment.id)}">Cancelar</button>` : ""}</td>
  </tr>`).join("");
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
    renderMetrics(snapshot);
    renderBusinesses(snapshot.businesses || []);
    renderAppointments(snapshot.appointments || []);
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
    await api("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) });
    state.email = email;
    await loadDashboard();
  } catch (error) {
    errorEl.textContent = error.status === 403 ? "La cuenta inició sesión, pero no está autorizada para administrar Cupox." : "No pudimos iniciar sesión. Revisa tus datos e inténtalo otra vez.";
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
    state.email = "";
    showLogin("Sesión cerrada.");
  }
});

$(".tab-row").addEventListener("click", (event) => {
  const button = event.target.closest("[data-tab]");
  if (!button) return;
  const appointments = button.dataset.tab === "appointments";
  $("#businesses-panel").hidden = appointments;
  $("#appointments-panel").hidden = !appointments;
  $("#tab-businesses").classList.toggle("is-active", !appointments);
  $("#tab-appointments").classList.toggle("is-active", appointments);
  $("#tab-businesses").setAttribute("aria-selected", String(!appointments));
  $("#tab-appointments").setAttribute("aria-selected", String(appointments));
  $("#add-business-button").hidden = appointments;
});

$("#add-business-button").addEventListener("click", () => openBusinessDialog());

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

$("#business-list").addEventListener("click", async (event) => {
  const edit = event.target.closest("[data-edit-business]");
  if (edit) {
    const business = state.snapshot?.businesses.find((item) => item.id === edit.dataset.editBusiness);
    if (business) openBusinessDialog(business);
    return;
  }
  const addService = event.target.closest("[data-add-service]");
  if (addService) {
    const business = state.snapshot?.businesses.find((item) => item.id === addService.dataset.addService);
    if (business) openServiceDialog(business);
    return;
  }
  const editService = event.target.closest("[data-edit-service]");
  if (editService) {
    const business = state.snapshot?.businesses.find((item) => item.services.some((service) => service.id === editService.dataset.editService));
    const service = business?.services.find((item) => item.id === editService.dataset.editService);
    if (business && service) openServiceDialog(business, service);
    return;
  }
  const toggleBusiness = event.target.closest("[data-toggle-business]");
  if (toggleBusiness) {
    const business = state.snapshot?.businesses.find((item) => item.id === toggleBusiness.dataset.toggleBusiness);
    if (!business) return;
    const nextStatus = toggleBusiness.dataset.nextStatus;
    toggleBusiness.disabled = true;
    try {
      await api(`/api/admin/businesses/${encodeURIComponent(business.id)}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
      await loadDashboard();
      setFeedback($("#global-feedback"), nextStatus === "active" ? "Negocio activado." : "Negocio desactivado.");
    } catch (error) {
      setFeedback($("#global-feedback"), error.message, true);
      toggleBusiness.disabled = false;
    }
    return;
  }
  const toggleService = event.target.closest("[data-toggle-service]");
  if (toggleService) {
    const nextActive = toggleService.dataset.nextActive === "true";
    toggleService.disabled = true;
    try {
      await api(`/api/admin/services/${encodeURIComponent(toggleService.dataset.toggleService)}`, { method: "PATCH", body: JSON.stringify({ active: nextActive }) });
      await loadDashboard();
      setFeedback($("#global-feedback"), nextActive ? "Servicio reactivado." : "Servicio pausado.");
    } catch (error) {
      setFeedback($("#global-feedback"), error.message, true);
      toggleService.disabled = false;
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

$("#appointment-list").addEventListener("click", (event) => {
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
  try {
    await state.pendingConfirm();
    closeConfirm();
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
  renderMetrics(snapshot);
  renderBusinesses(snapshot.businesses || []);
  renderAppointments(snapshot.appointments || []);
}).catch((error) => {
  if (error.status === 403) $("#login-error").textContent = error.message;
  else if (error.status !== 401) $("#login-error").textContent = "No pudimos conectar con el panel. Intenta nuevamente.";
  $("#business-list").setAttribute("aria-busy", "false");
});
