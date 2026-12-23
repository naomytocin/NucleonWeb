import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyTheme, getSavedTheme } from './lib/theme';
import { applyCrt, getSavedCrt } from './lib/crt';
import './index.css';

// Apply the saved theme and CRT intensity before the first paint to avoid a flash.
applyTheme(getSavedTheme());
applyCrt(getSavedCrt());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
