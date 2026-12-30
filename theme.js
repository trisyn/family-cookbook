// Apply before the page paints. Preferences are independent of the login session.
(() => {
  const key = 'laramee-family-theme';
  const system = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  let choice = null;
  try {
    const stored = localStorage.getItem(key);
    if (stored === 'dark' || stored === 'light') choice = stored;
  } catch { /* Theme switching still works if browser storage is unavailable. */ }
  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#18281f' : '#385747';
    const toggle = document.getElementById('themeToggle');
    if (toggle) {
      toggle.textContent = theme === 'dark' ? '☀️ Light mode' : '🌙 Dark mode';
      toggle.setAttribute('aria-pressed', String(theme === 'dark'));
      toggle.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`);
    }
  }
  const preferred = () => choice || (system?.matches ? 'dark' : 'light');
  apply(preferred());
  function ready() {
    apply(preferred());
    document.getElementById('themeToggle')?.addEventListener('click', () => {
      choice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, choice); } catch { /* Keep choice for this page. */ }
      apply(choice);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
  system?.addEventListener?.('change', () => { if (!choice) apply(preferred()); });
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    choice = event.newValue === 'dark' || event.newValue === 'light' ? event.newValue : null;
    apply(preferred());
  });
})();
