import React from 'react'

export default function LoginButton() {
  return (
    <a href="http://localhost:8000/auth/login">
      <button style={{ padding: "8px 12px", borderRadius: 8, background: "#4285F4", color: "#fff", border: "none" }}>
        Sign in with Google
      </button>
    </a>
  );
}
