// src/api.js
export const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:8000";

export function setToken(t) {
  if (t) localStorage.setItem("jwt", t);
  else localStorage.removeItem("jwt");
}

export function getToken() {
  return localStorage.getItem("jwt");
}

function authHeaders(isJson = true) {
  const h = {};
  const t = getToken();
  if (t) h["Authorization"] = `Bearer ${t}`;
  if (isJson) h["Content-Type"] = "application/json";
  return h;
}

export async function postSession(record) {
  const res = await fetch(`${API_BASE}/api/sessions`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify(record),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || "Failed to save session");
  }
  return res.json();
}

export async function fetchSessions(limit = 200) {
  const res = await fetch(`${API_BASE}/api/sessions?limit=${limit}`, {
    headers: authHeaders(false),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || "Failed to fetch sessions");
  }
  return res.json();
}
