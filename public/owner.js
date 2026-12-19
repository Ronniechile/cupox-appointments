const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

export function createOwnerPortal({ api, mountTurnstile, resetTurnstile }) {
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
    $("#owner-auth-captcha-wrap").hidden = !isSignup;
    $("#owner-auth-form [name=password]").autocomplete = isSignup ? "new-password" : "current-password";
    $("#owner-auth-submit").textContent = isSignup ? "Crear cuenta" : "Iniciar sesión";
    $("#owner-auth-title").textContent = isSignup ? "Crea tu cuenta de negocio" : "Administra tu negocio";
    $("#owner-auth-error").textContent = "";
    document.querySelectorAll("[data-owner-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.ownerMode === mode));
    });
    if (isSignup) mountTurnstile("owner-auth-captcha", "#owner-auth-form", "signup");
    else resetTurnstile("owner-auth-captcha", "#owner-auth-form");
  };

  const setBusinessForm = (form, business) => {
    form.elements.name.value = business.name ?? "";
    form.elements.sector.value = business.sector ?? "belleza";
    form.elements.tagline.value = business.tagline ?? "";
    form.elements.address.value = business.address ?? "";
  };

  const renderServices = (services = []) => {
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
            <label class="field"><span>Duración (minutos)</span><input name="durationMinutes" type="number" value="${Number(service.durationMinutes)}" min="5" max="480" step="5" required /></label>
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

  async function load() {
    if (loading) return false;
    loading = true;
    status("");
    try {
      const { business } = await api("/api/businesses/me");
      ownerBusiness = business;
      $("#owner-auth-panel").hidden = true;
      $("#owner-dashboard").hidden = false;
      $("#owner-onboarding").hidden = Boolean(business);
      $("#owner-management").hidden = !business;
      if (business) {
        setBusinessForm($("#owner-profile-form"), business);
        renderServices(business.services);
      } else {
        mountTurnstile("business-captcha", "#owner-business-form", "business_create");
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
    if (signup && !String(values.turnstileToken ?? "")) {
      error.textContent = "Completa la verificación de seguridad.";
      return;
    }

    const submit = $("#owner-auth-submit");
    submit.disabled = true;
    submit.textContent = signup ? "Creando cuenta…" : "Ingresando…";
    try {
      const body = signup
        ? { name: String(values.name).trim(), email, password, turnstileToken: values.turnstileToken, website: values.website }
        : { email, password };
      await api(signup ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (signup) resetTurnstile("owner-auth-captcha", "#owner-auth-form");
      form.reset();
      const authenticated = await load();
      if (authenticated) status(signup ? "Cuenta creada. Ahora registra los datos de tu negocio." : "Sesión iniciada.");
      else if (signup) status("La cuenta se creó. Inicia sesión para continuar.");
    } catch {
      error.textContent = signup
        ? "No pudimos crear la cuenta. Revisa los datos e inténtalo otra vez."
        : "No pudimos iniciar sesión. Revisa tu correo y contraseña.";
      if (signup) resetTurnstile("owner-auth-captcha", "#owner-auth-form");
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
    if (!String(values.turnstileToken ?? "")) {
      error.textContent = "Completa la verificación de seguridad.";
      return;
    }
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
          turnstileToken: values.turnstileToken,
          website: values.website,
        }),
      });
      form.reset();
      resetTurnstile("business-captcha", "#owner-business-form");
      await load();
      status("Negocio registrado. Ya puedes agregar tus servicios.");
    } catch (requestError) {
      error.textContent = requestError.message || "No pudimos registrar el negocio.";
      resetTurnstile("business-captcha", "#owner-business-form");
    } finally {
      submit.disabled = false;
      submit.textContent = "Registrar negocio";
    }
  });

  $("#owner-profile-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const error = $("#owner-profile-error");
    error.textContent = "";
    try {
      await api("/api/businesses/me", {
        method: "PUT",
        body: JSON.stringify({ name: values.name, sector: values.sector, tagline: values.tagline, address: values.address }),
      });
      await load();
      status("Perfil actualizado.");
    } catch (requestError) {
      error.textContent = requestError.message || "No pudimos guardar el perfil.";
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
