import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import AuthHandler from './AuthHandler'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthHandler>
      <App />
    </AuthHandler>
  </React.StrictMode>
)
