const STORAGE_KEY = 'employeesform_theme';

function getPreferredTheme() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'dark' || saved === 'light') {
    return saved;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const toggleBtn = document.getElementById('theme-toggle');
  if (toggleBtn) {
    const isDark = theme === 'dark';
    toggleBtn.setAttribute('aria-pressed', String(isDark));
    toggleBtn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light mode' : 'Switch to dark mode'
    );
    const label = toggleBtn.querySelector('[data-theme-label]');
    const icon = toggleBtn.querySelector('[data-theme-icon]');
    if (label) label.textContent = isDark ? 'Light' : 'Dark';
    if (icon) icon.textContent = isDark ? '☀️' : '🌙';
  }
}

applyTheme(getPreferredTheme());

window.addEventListener('DOMContentLoaded', () => {
  applyTheme(getPreferredTheme());
  const toggleBtn = document.getElementById('theme-toggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      localStorage.setItem(STORAGE_KEY, next);
      applyTheme(next);
    });
  }
});
