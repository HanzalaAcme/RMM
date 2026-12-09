export const portalPaths = {
  landing: "/client-portal",
  about: "/client-portal/about",
  raas: "/client-portal/recruitment-services",
  signup: "/client-portal/register",
  login: "/client-portal/sign-in",
  "forgot-password": "/client-portal/forgot-password",
  "reset-password": "/client-portal/reset-password",
  "verify-email": "/client-portal/verify-email",
  workspace: "/client-portal/dashboard",
  pending: "/client-portal/approval-status",
  "employee-login": "/staff/sign-in"
};

const legacyEntryPath = "/client-register";
const viewsByPath = new Map(Object.entries(portalPaths).map(([view, path]) => [path, view]));

export function isPortalPath(path) {
  return path === legacyEntryPath || path === portalPaths["employee-login"]
    || path === portalPaths.landing || path.startsWith(`${portalPaths.landing}/`);
}

export function portalViewFromLocation({ pathname, search }) {
  const path = pathname.replace(/\/+$/, "");
  if (path === legacyEntryPath || path === portalPaths.landing) {
    const legacyView = new URLSearchParams(search).get("view");
    if (Object.hasOwn(portalPaths, legacyView)) return legacyView;
  }
  return viewsByPath.get(path) || "landing";
}

export function canonicalPortalUrl(view, { search, hash }) {
  const params = new URLSearchParams(search);
  params.delete("view");
  const query = params.toString();
  return `${portalPaths[view]}${query ? `?${query}` : ""}${hash}`;
}
