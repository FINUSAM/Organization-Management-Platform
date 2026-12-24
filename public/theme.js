// Light, dark, or whatever the device uses. This runs before the page is drawn, so it never flashes the other one.
window.theme = () => { try { return localStorage.getItem('theme') || 'system'; } catch { return 'system'; } };
window.setTheme = (choice) => {
  const forced = choice === 'light' || choice === 'dark' ? choice : '';
  try { if (forced) localStorage.setItem('theme', forced); else localStorage.removeItem('theme'); } catch { /* it still applies until the page is closed */ }
  document.documentElement.dataset.theme = forced;
  document.querySelector('meta[name=color-scheme]').content = forced || 'light dark';
  // The colour of the browser's own bars: one tag for a light device, one for a dark one.
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => { m.content = (forced || (i ? 'dark' : 'light')) === 'dark' ? '#121413' : '#ffffff'; });
};
window.setTheme(window.theme());

// Asks for a newer version of the app once it has opened. It is asked from here, the first script to run,
// so that it still happens if a later script fails.
if ('serviceWorker' in navigator) setTimeout(() => navigator.serviceWorker.ready.then((r) => r.active?.postMessage('check')), 2000);
