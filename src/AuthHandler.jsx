// src/AuthHandler.jsx
import { useEffect } from "react";
import { setToken } from "./api";

export default function AuthHandler({ children }) {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (token) {
      setToken(token);
      // remove token param from URL
      const url = new URL(window.location.href);
      url.searchParams.delete("token");
      window.history.replaceState({}, document.title, url.toString());
    }
  }, []);
  return children;
}
