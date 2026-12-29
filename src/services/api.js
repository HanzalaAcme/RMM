export const API_BASE = import.meta.env.VITE_API_BASE || (
  typeof window !== "undefined" && ["5173", "4173"].includes(window.location.port)
    ? `${window.location.protocol}//${window.location.hostname}:4141`
    : ""
);
let csrfToken = null;

const workflowMutationPattern = /^\/api\/(?:applications(?:\/|$)|requisitions\/[^/]+\/applications(?:\/|$)|candidates(?:\/|$)|ai-insights\/(?:screening-tests|interview-calls)(?:\/|$)|interviews(?:\/|$)|offers(?:\/|$)|preboarding(?:\/|$)|service-(?:client-submissions|requirements|assignments|placements)(?:\/|$)|recruitment-services(?:\/|$))/;

function announceWorkflowMutation(path, method) {
  if (typeof window === "undefined" || !workflowMutationPattern.test(path)) return;
  window.dispatchEvent(new CustomEvent("rmm:workflow-mutated", { detail: { path, method } }));
}

async function parseErrorBody(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json().catch(() => ({}));
  }
  if (import.meta.env.PROD) return {};
  const text = await response.text().catch(() => "");
  return text ? { error: text.slice(0, 300) } : {};
}

function detailMessage(details) {
  if (!details) return "";
  if (typeof details === "string") return details;
  if (Array.isArray(details)) return details.filter(Boolean).join("; ");
  if (typeof details === "object") {
    return Object.entries(details)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`)
      .join("; ");
  }
  return "";
}

function errorMessage(body, response, path) {
  const error = body?.error;
  if (import.meta.env.PROD) {
    if (response?.status >= 500) return "Something went wrong. Please try again shortly.";
    if (response?.status === 429) return "Too many requests. Please wait a moment and try again.";
    const publicMessage = typeof error === "object" ? error?.message : body?.message;
    if (typeof publicMessage === "string" && publicMessage.length <= 240 && !/[\r\n<>]/.test(publicMessage)) {
      return publicMessage;
    }
    if (response?.status === 401) return "Please sign in again.";
    if (response?.status === 403) return "You do not have access to this action.";
    if (response?.status === 404) return "The requested item could not be found.";
    return "The request could not be completed. Please check your details and try again.";
  }
  const message = typeof error === "object" ? error.message : error || body?.message || response?.statusText;
  const code = typeof error === "object" ? error.code : body?.code;
  const details = typeof error === "object" ? error.details : body?.details;
  const issues = error?.issues || body?.issues;
  const issueText = Array.isArray(issues)
    ? issues.map((issue) => `${issue.path?.join(".") || "field"}: ${issue.message}`).join("; ")
    : "";
  const parts = [message || "Request failed"];
  if (code) parts.push(`(${code})`);
  if (issueText) parts.push(`- ${issueText}`);
  const detailText = detailMessage(details);
  if (detailText) parts.push(`- ${detailText}`);
  if (response?.status) parts.push(`[${response.status} ${path}]`);
  return parts.join(" ");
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
  let response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
    cache: "no-store"
  });
  if (response.status === 403 && ["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const body = await parseErrorBody(response);
    const code = typeof body?.error === "object" ? body.error.code : body?.code;
    if (code === "CSRF_TOKEN_INVALID") {
      csrfToken = await fetchCsrfToken(true);
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: "include",
        cache: "no-store"
      });
    } else {
      throw Object.assign(new Error(errorMessage(body, response, path)), { status: response.status });
    }
  }
  if (!response.ok) {
    const body = await parseErrorBody(response);
    throw Object.assign(new Error(errorMessage(body, response, path)), { status: response.status });
  }
  const result = normalizeApiBody(await response.json());
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) announceWorkflowMutation(path, method);
  return result;
}

export async function apiForm(path, formData, options = {}) {
  csrfToken = csrfToken || (await fetchCsrfToken());
  const headers = { ...(options.headers || {}) };
  if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  let response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    method: "POST",
    headers,
    body: formData,
    cache: "no-store"
  });
  if (response.status === 403) {
    const body = await parseErrorBody(response);
    const code = typeof body?.error === "object" ? body.error.code : body?.code;
    if (code === "CSRF_TOKEN_INVALID") {
      csrfToken = await fetchCsrfToken(true);
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      response = await fetch(`${API_BASE}${path}`, {
        ...options,
        credentials: "include",
        method: "POST",
        headers,
        body: formData,
        cache: "no-store"
      });
    } else {
      throw new Error(errorMessage(body, response, path));
    }
  }
  if (!response.ok) {
    const body = await parseErrorBody(response);
    throw Object.assign(new Error(errorMessage(body, response, path)), { status: response.status });
  }
  const result = normalizeApiBody(await response.json());
  announceWorkflowMutation(path, "POST");
  return result;
}

async function fetchCsrfToken(force = false) {
  if (force) csrfToken = null;
  const response = await fetch(`${API_BASE}/api/auth/csrf`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    cache: "no-store"
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => ({}));
  return body.csrfToken || null;
}
