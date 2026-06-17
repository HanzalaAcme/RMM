export const API_BASE = import.meta.env.VITE_API_BASE || (
  typeof window !== "undefined" && ["5173", "4173"].includes(window.location.port)
    ? "http://127.0.0.1:4141"
    : ""
);
let csrfToken = null;

function errorMessage(body) {
  const error = body?.error;
  const message = typeof error === "object" ? error.message : error;
  const issues = error?.issues || body?.issues;
  const issueText = Array.isArray(issues)
    ? issues.map((issue) => `${issue.path?.join(".") || "field"}: ${issue.message}`).join("; ")
    : "";
  return issueText ? `${message || "Request failed"} - ${issueText}` : message || "Request failed";
}

function normalizeApiBody(body) {
  if (body?.success === true && Object.prototype.hasOwnProperty.call(body, "data")) {
    if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) {
      return {
        ...body.data,
        correlation_id: body.correlation_id,
        idempotent_replay: body.idempotent_replay
      };
    }
    return body.data;
  }
  return body;
}

export async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    csrfToken = csrfToken || (await fetchCsrfToken());
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
    cache: "no-store"
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(errorMessage(body));
  }
  return normalizeApiBody(await response.json());
}

export async function apiForm(path, formData, options = {}) {
  csrfToken = csrfToken || (await fetchCsrfToken());
  const headers = { ...(options.headers || {}) };
  if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    method: "POST",
    headers,
    body: formData,
    cache: "no-store"
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(errorMessage(body));
  }
  return normalizeApiBody(await response.json());
}

async function fetchCsrfToken() {
  const response = await fetch(`${API_BASE}/api/auth/csrf`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    cache: "no-store"
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => ({}));
  return body.csrfToken || null;
}
