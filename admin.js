const config = window.ALWAYSFIT_CONFIG;

const supabase = window.supabase.createClient(
  config.SUPABASE_URL,
  config.SUPABASE_KEY
);

const $ = (id) => document.getElementById(id);

const loginSection = $("loginSection");
const dashboard = $("dashboard");
const loginForm = $("loginForm");
const eventForm = $("eventForm");
const eventsList = $("eventsList");

let editingImageUrl = null;

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function notify(message) {
  alert(message);
}

async function checkAdmin(user) {
  if (!user || user.email !== config.ADMIN_EMAIL) {
    await supabase.auth.signOut();
    loginSection.hidden = false;
    dashboard.hidden = true;
    notify("Este usuario no tiene permisos de administrador.");
    return false;
  }

  $("adminUser").textContent = user.email;
  loginSection.hidden = true;
  dashboard.hidden = false;
  await loadEvents();
  return true;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    notify("No se pudo iniciar sesión: " + error.message);
    return;
  }

  await checkAdmin(data.user);
});

$("logoutButton").addEventListener("click", async () => {
  await supabase.auth.signOut();
  loginSection.hidden = false;
  dashboard.hidden = true;
});

async function loadEvents() {
  eventsList.innerHTML = "<p>Cargando eventos...</p>";

  const { data, error } = await supabase
    .from("events")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    eventsList.innerHTML = "<p>No se pudieron cargar los eventos.</p>";
    notify(error.message);
    return;
  }

  if (!data || data.length === 0) {
    eventsList.innerHTML = "<p>Aún no tienes eventos registrados.</p>";
    return;
  }

  eventsList.innerHTML = data.map((item) => `
    <article class="event-card">
      ${item.image_url ? `<img src="${escapeHTML(item.image_url)}" alt="Imagen del evento">` : ""}
      <div class="event-card-content">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.location || "")}</p>
        <p>${escapeHTML(item.event_date || "")} ${escapeHTML(item.event_time || "")}</p>
        <p>Estado: <strong>${item.status === "published" ? "Publicado" : "Borrador"}</strong></p>
        <div class="event-actions">
          <button type="button" data-edit="${item.id}">Editar</button>
          <button type="button" data-toggle="${item.id}">
            ${item.status === "published" ? "Despublicar" : "Publicar"}
          </button>
          <button type="button" data-delete="${item.id}">Eliminar</button>
        </div>
      </div>
    </article>
  `).join("");

  eventsList.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => editEvent(button.dataset.edit, data));
  });

  eventsList.querySelectorAll("[data-toggle]").forEach((button) => {
    button.addEventListener("click", () => toggleEvent(button.dataset.toggle, data));
  });

  eventsList.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", () => deleteEvent(button.dataset.delete));
  });
}

async function uploadImage(file) {
  if (!file) return editingImageUrl;

  if (!file.type.startsWith("image/")) {
    throw new Error("Selecciona un archivo de imagen válido.");
  }

  const extension = file.name.split(".").pop().toLowerCase();
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;
  const filePath = fileName;

  const { error } = await supabase.storage
    .from("event-images")
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false
    });

  if (error) throw error;

  const { data } = supabase.storage
    .from("event-images")
    .getPublicUrl(filePath);

  return data.publicUrl;
}

eventForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const saveButton = eventForm.querySelector('button[type="submit"]');
  if (saveButton) saveButton.disabled = true;

  try {
    const id = $("eventId").value;

    const imageFile = $("eventImage").files[0];
    const imageUrl = await uploadImage(imageFile);

    const publishValue = $("publishAt").value;

    const eventData = {
      title: $("eventName").value.trim(),
      description: $("eventDescription").value.trim(),
      event_date: $("eventDate").value,
      event_time: $("eventTime").value || null,
      location: $("eventLocation").value.trim(),
      image_url: imageUrl,
      registration_url: $("eventRegistration").value.trim() || null,
      status: $("eventStatus").value,
      publish_at: publishValue
        ? new Date(publishValue).toISOString()
        : null
    };

    if (!eventData.title || !eventData.event_date) {
      notify("Completa al menos el nombre y la fecha del evento.");
      return;
    }

    let result;

    if (id) {
      result = await supabase
        .from("events")
        .update(eventData)
        .eq("id", id);
    } else {
      result = await supabase
        .from("events")
        .insert([eventData]);
    }

    if (result.error) throw result.error;

    notify(id ? "Evento actualizado correctamente." : "Evento creado correctamente.");
    resetForm();
    await loadEvents();

  } catch (error) {
    notify("Error al guardar: " + error.message);
  } finally {
    if (saveButton) saveButton.disabled = false;
  }
});

function editEvent(id, events) {
  const item = events.find((event) => event.id === id);
  if (!item) return;

  $("eventId").value = item.id;
  $("eventName").value = item.title || "";
  $("eventDescription").value = item.description || "";
  $("eventDate").value = item.event_date || "";
  $("eventTime").value = item.event_time || "";
  $("eventLocation").value = item.location || "";
  $("eventRegistration").value = item.registration_url || "";
  $("eventStatus").value = item.status || "draft";

  $("publishAt").value = item.publish_at
    ? new Date(item.publish_at).toISOString().slice(0, 16)
    : "";

  editingImageUrl = item.image_url || null;
  $("eventImage").value = "";

  notify("Evento cargado para editar. Si no eliges otra imagen, se conservará la actual.");
  eventForm.scrollIntoView({ behavior: "smooth" });
}

async function toggleEvent(id, events) {
  const item = events.find((event) => event.id === id);
  if (!item) return;

  const newStatus = item.status === "published" ? "draft" : "published";

  const { error } = await supabase
    .from("events")
    .update({ status: newStatus })
    .eq("id", id);

  if (error) {
    notify("No se pudo cambiar el estado: " + error.message);
    return;
  }

  await loadEvents();
}

async function deleteEvent(id) {
  if (!confirm("¿Seguro que deseas eliminar este evento?")) return;

  const { error } = await supabase
    .from("events")
    .delete()
    .eq("id", id);

  if (error) {
    notify("No se pudo eliminar: " + error.message);
    return;
  }

  notify("Evento eliminado.");
  await loadEvents();
}

function resetForm() {
  eventForm.reset();
  $("eventId").value = "";
  editingImageUrl = null;
}

$("cancelEdit").addEventListener("click", resetForm);

async function initializeAdmin() {
  const { data, error } = await supabase.auth.getSession();

  if (error || !data.session) {
    loginSection.hidden = false;
    dashboard.hidden = true;
    return;
  }

  await checkAdmin(data.session.user);
}

supabase.auth.onAuthStateChange((_event, session) => {
  if (!session) {
    loginSection.hidden = false;
    dashboard.hidden = true;
  }
});

initializeAdmin();

