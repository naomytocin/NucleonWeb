import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyTheme, getSavedTheme } from './lib/theme';
import './index.css';

// Apply the saved theme before the first paint to avoid a flash of the wrong palette.
applyTheme(getSavedTheme());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
