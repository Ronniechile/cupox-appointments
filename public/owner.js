const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

let premiumDurationToastTimeout;

function showPremiumDurationToast() {
  const toast = $("#toast");
  toast.textContent = "Cambiar la duración de las reservas es exclusivo del plan Premium.";
  toast.classList.add("show");
  clearTimeout(premiumDurationToastTimeout);
  premiumDurationToastTimeout = setTimeout(() => toast.classList.remove("show"), 3000);
}

export function createOwnerPortal({ api }) {
  let authMode = "signin";
  let ownerBusiness = null;
  let loading = false;

  const status = (message = "", isError = false) => {
    const element = $("#owner-status");
    element.textContent = message;
    element.classList.toggle("is-error", isError);
    element.classList.toggle("is-success", Boolean(message) && !isError);
  };

  const setAuthMode = (mode) => {
    authMode = mode;
    const isSignup = mode === "signup";
    $("#owner-name-field").hidden = !isSignup;
    $("#owner-auth-form [name=password]").autocomplete = isSignup ? "new-password" : "current-password";
    $("#owner-auth-submit").textContent = isSignup ? "Crear cuenta" : "Iniciar sesión";
    $("#owner-auth-title").textContent = isSignup ? "Crea tu cuenta de negocio" : "Administra tu negocio";
    $("#owner-auth-error").textContent = "";
    document.querySelectorAll("[data-owner-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.ownerMode === mode));
    });
  };

  const renderServices = (services = [], plan = "free") => {
    const isFree = plan === "free";
    const container = $("#owner-service-list");
    if (!services.length) {
      container.innerHTML = '<div class="owner-empty">Todavía no hay servicios. Agrega el primero para aparecer en el catálogo.</div>';
      return;
    }

    const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
    container.innerHTML = services
      .map((service) => `
        <form class="owner-service-form ${service.active ? "" : "is-inactive"}" data-service-id="${esc(service.id)}">
          <div class="owner-service-fields">
            <label class="field"><span>Nombre del servicio</span><input name="name" value="${esc(service.name)}" maxlength="80" required /></label>
            <div class="field">
              <label for="owner-service-duration-${esc(service.id)}">Duración (minutos)</label>
              <div class="duration-control">
                <input id="owner-service-duration-${esc(service.id)}" name="durationMinutes" type="number" value="${isFree ? 30 : Number(service.durationMinutes)}" min="5" max="480" step="5" required ${isFree ? 'readonly data-premium-duration="true"' : ""} />
                ${isFree ? '<button type="button" class="btn btn-ghost btn-small" data-premium-duration="true">Solo Premium</button>' : ""}
              </div>
            </div>
            <label class="field field-wide"><span>Descripción</span><textarea name="description" rows="2" maxlength="500">${esc(service.description)}</textarea></label>
            <label class="field"><span>Precio en CLP</span><input name="priceCLP" type="number" value="${Number(service.priceCLP)}" min="0" max="100000000" step="1" required /></label>
            <p class="owner-service-state">${service.active ? "Visible en el catálogo" : "Pausado"} · ${Number(service.priceCLP) === 0 ? "Sin costo" : clp.format(Number(service.priceCLP))}</p>
          </div>
          <div class="owner-service-actions">
            <button type="submit" class="btn btn-ink btn-small">Guardar cambios</button>
            <button type="button" class="btn btn-ghost btn-small" data-toggle-service="${esc(service.id)}">${service.active ? "Pausar" : "Reactivar"}</button>
          </div>
        </form>`)
      .join("");
  };

  const createBookingLink = (businessId) => {
    const url = new URL("/", window.location.origin);
    url.searchParams.set("negocio", businessId);
    url.hash = "reservar";
    return url.toString();
  };

  const renderBookings = (bookings = []) => {
    const container = $("#owner-bookings-list");
    if (!bookings.length) {
      container.innerHTML = '<p class="owner-empty">Aún no tienes reservas próximas.</p>';
      return;
    }

    container.innerHTML = bookings.map((booking) => {
      const [year, month, day] = String(booking.date).split("-");
      const displayDate = year && month && day ? `${day}/${month}/${year}` : booking.date;
      return `
        <article class="owner-booking">
          <div class="owner-booking-time"><time datetime="${esc(booking.date)}T${esc(booking.time)}">${esc(displayDate)} · ${esc(booking.time)}</time></div>
          <div class="owner-booking-details"><strong>${esc(booking.customerName)}</strong><span>${esc(booking.serviceName)}</span></div>
        </article>`;
    }).join("");
  };

  async function loadBookings() {
    const container = $("#owner-bookings-list");
    container.setAttribute("aria-busy", "true");
    $("#owner-bookings-feedback").textContent = "";
    try {
      const { appointments = [] } = await api("/api/businesses/me/appointments");
      renderBookings(appointments);
      return true;
    } catch (requestError) {
      container.innerHTML = '<p class="owner-empty">No pudimos cargar las reservas.</p>';
      $("#owner-bookings-feedback").textContent = requestError.message || "Inténtalo de nuevo.";
      return false;
    } finally {
      container.removeAttribute("aria-busy");
    }
  }

  async function load() {
    if (loading) return false;
    loading = true;
    status("");
    try {
      const { business } = await api("/api/businesses/me");
      ownerBusiness = business;
      const isFreePlan = business?.plan === "free";
      const createDuration = $("#owner-service-create [name=durationMinutes]");
      createDuration.readOnly = isFreePlan;
      createDuration.value = "30";
      $("#owner-service-create [data-premium-duration]").hidden = !isFreePlan;
      $("#owner-auth-panel").hidden = true;
      $("#owner-dashboard").hidden = false;
      $("#owner-onboarding").hidden = Boolean(business);
      $("#owner-management").hidden = !business;
      if (business) {
        renderServices(business.services, business.plan);
        const hasReachedFreeServiceLimit = business.plan === "free" && business.services.length >= 1;
        $("#owner-service-create").hidden = hasReachedFreeServiceLimit;
        $("#owner-service-limit").hidden = !hasReachedFreeServiceLimit;
        $("#owner-booking-link").value = createBookingLink(business.id);
        await loadBookings();
      }
      return true;
    } catch (error) {
      ownerBusiness = null;
      $("#owner-dashboard").hidden = true;
      $("#owner-auth-panel").hidden = false;
      if (error.status === 401) {
        status("");
      } else {
        status(error.message || "No pudimos cargar el panel.", true);
      }
      return false;
    } finally {
      loading = false;
    }
  }

  $("#owner-auth-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const error = $("#owner-auth-error");
    error.textContent = "";
    const signup = authMode === "signup";
    const email = String(values.email ?? "").trim();
    const password = String(values.password ?? "");
    if (signup && String(values.name ?? "").trim().length < 2) {
      error.textContent = "Ingresa tu nombre para crear la cuenta.";
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      error.textContent = "Ingresa un correo válido.";
      return;
    }
    if (password.length < 8) {
      error.textContent = "La contraseña debe tener al menos 8 caracteres.";
      return;
    }
    const submit = $("#owner-auth-submit");
    submit.disabled = true;
    submit.textContent = signup ? "Creando cuenta…" : "Ingresando…";
    try {
      const body = signup
        ? { name: String(values.name).trim(), email, password, website: values.website }
        : { email, password };
      await api(signup ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", {
        method: "POST",
        body: JSON.stringify(body),
      });
      form.reset();
      const authenticated = await load();
      if (authenticated) status(signup ? "Cuenta creada. Ahora registra los datos de tu negocio." : "Sesión iniciada.");
      else if (signup) status("Cuenta creada. Confirma tu correo desde el enlace que te enviamos y luego inicia sesión.");
    } catch {
      error.textContent = signup
        ? "No pudimos crear la cuenta. Revisa los datos e inténtalo otra vez."
        : "No pudimos iniciar sesión. Revisa tus datos; si no confirmaste el correo, busca el enlace en tu bandeja de entrada.";
    } finally {
      submit.disabled = false;
      submit.textContent = signup ? "Crear cuenta" : "Iniciar sesión";
    }
  });

  $("#owner-business-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const error = $("#owner-business-error");
    error.textContent = "";
    const submit = $("#owner-business-submit");
    submit.disabled = true;
    submit.textContent = "Registrando…";
    try {
      await api("/api/businesses", {
        method: "POST",
        body: JSON.stringify({
          name: values.name,
          sector: values.sector,
          tagline: values.tagline,
          address: values.address,
          website: values.website,
        }),
      });
      form.reset();
      await load();
      status("Negocio registrado. Ya puedes agregar tus servicios.");
    } catch (requestError) {
      error.textContent = requestError.message || "No pudimos registrar el negocio.";
    } finally {
      submit.disabled = false;
      submit.textContent = "Registrar negocio";
    }
  });

  $("#owner-service-create").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const error = $("#owner-service-error");
    error.textContent = "";
    try {
      await api("/api/businesses/me/services", {
        method: "POST",
        body: JSON.stringify({
          name: values.name,
          description: values.description,
          durationMinutes: Number(values.durationMinutes),
          priceCLP: Number(values.priceCLP),
        }),
      });
      form.reset();
      form.elements.durationMinutes.value = "30";
      form.elements.priceCLP.value = "0";
      await load();
      status("Servicio agregado al catálogo.");
    } catch (requestError) {
      error.textContent = requestError.message || "No pudimos agregar el servicio.";
    }
  });

  $("#owner-copy-link").addEventListener("click", async () => {
    const link = $("#owner-booking-link");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link.value);
      } else {
        link.focus();
        link.select();
        if (!document.execCommand("copy")) throw new Error("No se pudo copiar el enlace.");
      }
      status("Enlace copiado. Ya puedes compartirlo con tus clientes.");
    } catch {
      link.focus();
      link.select();
      status("No se pudo copiar automáticamente. Selecciona el enlace y cópialo.", true);
    }
  });

  $("#owner-bookings-refresh").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const loaded = await loadBookings();
    if (loaded) $("#owner-bookings-feedback").textContent = "Reservas actualizadas.";
    button.disabled = false;
  });

  $("#owner-service-list").addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-service-id]");
    if (!form) return;
    event.preventDefault();
    const service = ownerBusiness?.services.find((entry) => entry.id === form.dataset.serviceId);
    if (!service) return;
    const values = Object.fromEntries(new FormData(form));
    try {
      await api(`/api/businesses/me/services/${encodeURIComponent(service.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: values.name,
          description: values.description,
          durationMinutes: Number(values.durationMinutes),
          priceCLP: Number(values.priceCLP),
          active: service.active,
        }),
      });
      await load();
      status("Servicio actualizado.");
    } catch (requestError) {
      status(requestError.message || "No pudimos actualizar el servicio.", true);
    }
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest?.("[data-premium-duration]")) showPremiumDurationToast();
  });
  document.addEventListener("focusin", (event) => {
    if (event.target.matches?.("[data-premium-duration]")) showPremiumDurationToast();
  });

  $("#owner-service-list").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-toggle-service]");
    if (!button) return;
    const service = ownerBusiness?.services.find((entry) => entry.id === button.dataset.toggleService);
    if (!service) return;
    button.disabled = true;
    try {
      await api(`/api/businesses/me/services/${encodeURIComponent(service.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !service.active }),
      });
      await load();
      status(service.active ? "Servicio pausado; sus reservas existentes se mantienen." : "Servicio reactivado.");
    } catch (requestError) {
      status(requestError.message || "No pudimos actualizar el servicio.", true);
      button.disabled = false;
    }
  });

  document.querySelectorAll("[data-owner-mode]").forEach((button) => {
    button.addEventListener("click", () => setAuthMode(button.dataset.ownerMode));
  });
  $("[data-owner-signout]").addEventListener("click", async () => {
    try {
      await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" });
    } finally {
      ownerBusiness = null;
      $("#owner-dashboard").hidden = true;
      $("#owner-auth-panel").hidden = false;
      setAuthMode("signin");
      status("Sesión cerrada.");
    }
  });

  setAuthMode("signin");
  return { load };
}
