
const $ = id => document.getElementById(id);

let token = localStorage.getItem("streetcareToken");
let currentUser = JSON.parse(
  localStorage.getItem("streetcareUser") || "null"
);

let allReports = [];
let workers = [];
let latitude = null;
let longitude = null;

async function api(url, options = {}) {
  const headers = {
    ...(options.headers || {})
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(url, {
    ...options,
    headers
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed.");
  }

  return data;
}

function showMessage(element, message, success = false) {
  element.textContent = message;
  element.className = success ? "message success" : "message";
}

function setAuthMode(register) {
  $("loginForm").classList.toggle("hidden", register);
  $("registerForm").classList.toggle("hidden", !register);

  $("authTitle").textContent = register
    ? "Create account"
    : "Sign in";

  $("authSubtitle").textContent = register
    ? "Join your community on StreetCare."
    : "Access your community dashboard.";

  $("switchText").innerHTML = register
    ? 'Already registered? <button type="button" id="switchAuth">Sign in</button>'
    : 'New to StreetCare? <button type="button" id="switchAuth">Create an account</button>';

  $("switchAuth").addEventListener("click", () => {
    setAuthMode(!register);
  });

  showMessage($("authMessage"), "");
}

$("switchAuth").addEventListener("click", () => setAuthMode(true));

// REGISTRATION
$("registerForm").addEventListener("submit", async e => {
  e.preventDefault();

  try {
    const result = await api("/api/register", {
      method: "POST",
      body: JSON.stringify({
        name: $("regName").value,
        email: $("regEmail").value,
        password: $("regPassword").value
      })
    });

    showMessage($("authMessage"), result.message, true);
    $("registerForm").reset();
    setAuthMode(false);
    showMessage($("authMessage"), result.message, true);

  } catch (error) {
    showMessage($("authMessage"), error.message);
  }
});

// LOGIN
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();

  try {
    const result = await api("/api/login", {
      method: "POST",
      body: JSON.stringify({
        email: $("loginEmail").value,
        password: $("loginPassword").value
      })
    });

    token = result.token;
    currentUser = result.user;

    localStorage.setItem("streetcareToken", token);
    localStorage.setItem(
      "streetcareUser",
      JSON.stringify(currentUser)
    );

    $("loginForm").reset();
    await openDashboard();

  } catch (error) {
    showMessage($("authMessage"), error.message);
  }
});

// OPEN DASHBOARD
async function openDashboard() {
  $("authSection").classList.add("hidden");
  $("dashboard").classList.remove("hidden");

  $("welcomeTitle").textContent =
    `Welcome, ${currentUser.name}!`;

  const citizen = currentUser.role === "citizen";
  const admin = currentUser.role === "admin";
  const worker = currentUser.role === "worker";

  $("welcomeSubtitle").textContent = admin
    ? "Municipal administration overview."
    : worker
      ? "Manage your assigned repair jobs."
      : "Your community reporting dashboard.";

  $("citizenView").classList.toggle("hidden", !citizen);
  $("adminView").classList.toggle("hidden", !admin);
  $("workerView").classList.toggle("hidden", !worker);

  await refreshData();
}

// REFRESH DATA
async function refreshData() {
  try {
    allReports = await api("/api/reports");

    if (currentUser.role === "admin") {
      workers = await api("/api/workers");
    }

    updateStats();
    renderReports();

  } catch (error) {
    alert(error.message);

    if (
      error.message.includes("login") ||
      error.message.includes("expired")
    ) {
      logout();
    }
  }
}

// DASHBOARD STATISTICS
function updateStats() {
  $("totalCount").textContent = allReports.length;

  $("reportedCount").textContent =
    allReports.filter(r => r.status === "Reported").length;

  $("progressCount").textContent =
    allReports.filter(r =>
      r.status === "In Progress" ||
      r.status === "Dispatched"
    ).length;

  $("resolvedCount").textContent =
    allReports.filter(r => r.status === "Resolved").length;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function statusClass(status) {
  if (status === "Resolved") return "resolved";
  if (status === "In Progress") return "progress";
  if (status === "Dispatched") return "dispatched";
  return "";
}

function emptyMessage(message) {
  return `<div class="empty-state">${escapeHTML(message)}</div>`;
}

// RENDER ALL REPORTS
function renderReports() {
  if (currentUser.role === "citizen") {
    $("myReports").innerHTML = allReports.length
      ? allReports.map(r => reportCard(r, "citizen")).join("")
      : emptyMessage("You haven't submitted any reports yet.");

  } else if (currentUser.role === "admin") {
    const search = $("searchBox").value.toLowerCase();
    const status = $("statusFilter").value;

    const filtered = allReports.filter(r => {
      const matchesSearch =
        r.complaintId.toLowerCase().includes(search) ||
        r.address.toLowerCase().includes(search);

      const matchesStatus =
        status === "All" || r.status === status;

      return matchesSearch && matchesStatus;
    });

    $("adminReports").innerHTML = filtered.length
      ? filtered.map(r => reportCard(r, "admin")).join("")
      : emptyMessage("No matching complaints found.");

  } else {
    $("workerReports").innerHTML = allReports.length
      ? allReports.map(r => reportCard(r, "worker")).join("")
      : emptyMessage("No repair tasks assigned yet.");
  }
}

// REPORT CARD
function reportCard(r, mode) {
  const worker = workers.find(
    w => w.id === r.assignedWorker
  );

  const workerOptions = workers.map(w => `
    <option value="${escapeHTML(w.id)}"
      ${r.assignedWorker === w.id ? "selected" : ""}>
      ${escapeHTML(w.name)}
    </option>
  `).join("");

  let actions = "";

  if (mode === "admin") {
    actions = `
      <div class="report-actions">
        <label>Assign repair worker</label>
        <select id="worker-${r.id}">
          <option value="">Select worker</option>
          ${workerOptions}
        </select>

        <label>Update status</label>
        <select id="status-${r.id}">
          ${["Reported", "Dispatched", "In Progress", "Resolved"]
            .map(s => `<option ${r.status === s ? "selected" : ""}>${s}</option>`)
            .join("")}
        </select>

        <button class="primary-btn"
          onclick="updateReport('${r.id}')">
          Save changes
        </button>
      </div>
    `;
  }

  if (mode === "worker") {
    actions = `
      <div class="report-actions">
        <label>Update repair progress</label>
        <select id="status-${r.id}">
          <option ${r.status === "In Progress" ? "selected" : ""}>In Progress</option>
          <option ${r.status === "Resolved" ? "selected" : ""}>Resolved</option>
        </select>
        <button class="primary-btn"
          onclick="updateWorkerStatus('${r.id}')">
          Update task
        </button>
      </div>
    `;
  }

  const assignedText = worker
  ? `<p><strong>Assigned to:</strong> ${escapeHTML(worker.name)}</p>`
  : "";

const landmarkText = r.landmark
  ? `<p><strong>Nearby landmark:</strong> ${escapeHTML(r.landmark)}</p>`
  : "";

const phoneNumber = String(r.phone || "").trim();
const safePhone = phoneNumber.replace(/[^\d+]/g, "");

const contactText = (mode === "admin" || mode === "worker") && safePhone
  ? `
    <p><strong>Citizen contact:</strong> ${escapeHTML(phoneNumber)}</p>
    <a class="outline-btn" href="tel:${escapeHTML(safePhone)}">☎ Call Citizen</a>
  `
  : "";

  return `
    <article class="report-card">
      <img src="${escapeHTML(r.photo)}" alt="Streetlight fault photograph">

      <div class="report-content">
        <div class="report-top">
          <strong>${escapeHTML(r.complaintId)}</strong>
          <span class="status ${statusClass(r.status)}">
            ${escapeHTML(r.status)}
          </span>
        </div>

        <h3>${escapeHTML(r.faultType)}</h3>

        <p>${escapeHTML(r.description)}</p>

        <p><strong>Address:</strong> ${escapeHTML(r.address)}</p>
        ${landmarkText}
${contactText}

        <p><strong>Citizen:</strong> ${escapeHTML(r.citizenName)}</p>

        <p><strong>GPS:</strong>
          ${r.latitude.toFixed(5)}, ${r.longitude.toFixed(5)}
        </p>

        <p><strong>Date:</strong>
          ${new Date(r.createdAt).toLocaleString()}
        </p>

        ${assignedText}

        <p>
          <a href="https://www.google.com/maps?q=${r.latitude},${r.longitude}"
             target="_blank" rel="noopener noreferrer">
             View location on Google Maps ↗
          </a>
        </p>

        ${actions}
      </div>
    </article>
  `;
}

// CITIZEN GPS
$("gpsBtn").addEventListener("click", () => {
  if (!navigator.geolocation) {
    return showMessage(
      $("reportMessage"),
      "GPS is not supported by your browser."
    );
  }

  $("gpsText").textContent = "Capturing your location...";

  navigator.geolocation.getCurrentPosition(
    position => {
      latitude = position.coords.latitude;
      longitude = position.coords.longitude;

      $("latitude").value = latitude;
      $("longitude").value = longitude;

      $("gpsText").textContent =
        `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

      showMessage(
        $("reportMessage"),
        "GPS location captured successfully.",
        true
      );
    },
    error => {
      $("gpsText").textContent = "Location not captured.";

      showMessage(
        $("reportMessage"),
        error.code === 1
          ? "Location permission denied. Allow location access in your browser."
          : "Unable to get location. Try again."
      );
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    }
  );
});

// SUBMIT CITIZEN REPORT
$("reportForm").addEventListener("submit", async e => {
  e.preventDefault();

  if (latitude === null || longitude === null) {
    return showMessage(
      $("reportMessage"),
      "Please capture your GPS location first."
    );
  }

  const photo = $("photo").files[0];

  if (!photo) {
    return showMessage(
      $("reportMessage"),
      "Please upload a photograph."
    );
  }

  if (photo.size > 5 * 1024 * 1024) {
    return showMessage(
      $("reportMessage"),
      "Photo must be smaller than 5 MB."
    );
  }

  const formData = new FormData();

  formData.append("faultType", $("faultType").value);
  formData.append("description", $("description").value);
  formData.append("address", $("address").value);
  formData.append("landmark", $("landmark").value);
formData.append("phone", $("phone").value);
  formData.append("latitude", latitude);
  formData.append("longitude", longitude);
  formData.append("photo", photo);

  try {
    const result = await api("/api/reports", {
      method: "POST",
      body: formData
    });

    showMessage(
      $("reportMessage"),
      `Submitted! Your complaint ID is ${result.report.complaintId}`,
      true
    );

    $("reportForm").reset();
    latitude = null;
    longitude = null;
    $("gpsText").textContent = "Location not captured yet.";

    await refreshData();

  } catch (error) {
    showMessage($("reportMessage"), error.message);
  }
});

// ADMIN UPDATE
async function updateReport(id) {
  const assignedWorker = $(`worker-${id}`).value;
  const status = $(`status-${id}`).value;

  const current = allReports.find(r => r.id === id);

  if (assignedWorker && current.assignedWorker !== assignedWorker) {
    if (status === "Reported") {
      $(`status-${id}`).value = "Dispatched";
    }
  }

  try {
    await api(`/api/reports/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        assignedWorker: assignedWorker || null,
        status: $(`status-${id}`).value
      })
    });

    alert("Complaint successfully updated.");
    await refreshData();

  } catch (error) {
    alert(error.message);
  }
}

// WORKER UPDATE
async function updateWorkerStatus(id) {
  try {
    await api(`/api/reports/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: $(`status-${id}`).value
      })
    });

    alert("Repair task updated.");
    await refreshData();

  } catch (error) {
    alert(error.message);
  }
}

// FILTERS AND REFRESH
$("searchBox").addEventListener("input", renderReports);
$("statusFilter").addEventListener("change", renderReports);

$("refreshBtn").addEventListener("click", refreshData);
$("adminRefresh").addEventListener("click", refreshData);

// LOGOUT
function logout() {
  token = null;
  currentUser = null;

  localStorage.removeItem("streetcareToken");
  localStorage.removeItem("streetcareUser");

  $("dashboard").classList.add("hidden");
  $("authSection").classList.remove("hidden");

  setAuthMode(false);
}

$("logoutBtn").addEventListener("click", logout);

// RESTORE SESSION
async function startApp() {
  if (token && currentUser) {
    try {
      await openDashboard();
      return;
    } catch (error) {
      console.error(error);
      logout();
    }
  }

  $("authSection").classList.remove("hidden");
  $("dashboard").classList.add("hidden");
}

startApp();
