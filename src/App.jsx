import React from 'react'
import { useState, useEffect } from "react";
import LoginButton from "./LoginButton";
import Dashboard from "./Dashboard";
import { getToken } from "./api"; // keep existing API helper
import FocusOSPrototype from "./FocusOS_Prototype";

export default function App() {
  const [token, setTok] = useState(getToken());

  // parse token from URL once on mount (after OAuth redirect)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("token");
    if (urlToken) {
      // persist token where your app expects it
      localStorage.setItem("jwt", urlToken); // match your getToken() key
      setTok(urlToken);

      // remove token from URL for cleanliness/security
      params.delete("token");
      const newSearch = params.toString();
      const newUrl = window.location.pathname + (newSearch ? `?${newSearch}` : "");
      window.history.replaceState({}, document.title, newUrl);
    }

    // keep storage event listener (for multi-tab sync)
    const onStorage = () => setTok(getToken());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []); // run only once

  // Not authenticated -> show only sign-in UI
  if (!token) {
    return (
      <div style={{ padding: 24 }}>
        <h2>Please sign in</h2>
        <LoginButton />
      </div>
    );
  }

  // Authenticated -> full app
  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", padding: 12 }}>
        <div style={{ marginLeft: "auto" }}>
          <button
            onClick={() => {
              localStorage.removeItem("jwt");
              setTok(null);
              // optionally reload to clear any transient state
              // window.location.reload();
            }}
            style={{ padding: "6px 10px" }}
          >
            Logout
          </button>
        </div>
      </div>

      <div style={{ padding: 12 }}>
        <FocusOSPrototype />
        <div style={{ marginTop: 18 }}>
          <Dashboard />
        </div>
      </div>
    </div>
  );
}
