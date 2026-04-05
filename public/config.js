// Runtime frontend config.
// Set PRODUCTION_API_BASE to your Render backend URL before publishing.
// Example: https://e-votting-kuppet.onrender.com
(function setRuntimeConfig() {
  const isLocalHost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';

  const localApiBase =
    window.location.port === '3000'
      ? ''
      : `http://${window.location.hostname}:3000`;

  const PRODUCTION_API_BASE = 'https://REPLACE-WITH-YOUR-RENDER-URL.onrender.com';

  window.__APP_CONFIG__ = window.__APP_CONFIG__ || {};
  window.__APP_CONFIG__.API_BASE = isLocalHost ? localApiBase : PRODUCTION_API_BASE;
})();
