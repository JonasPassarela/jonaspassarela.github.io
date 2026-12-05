// Só melhora a página (tema, menu, entrada suave): tudo funciona sem JavaScript.
// Também é usado por magic-deck-master/index.html: manter #themeToggle, #themeIcon e a chave 'theme'.
(() => {
  const root = document.documentElement;
  root.classList.add('js');

  const header = document.getElementById('mainHeader');
  if (header) {
    const updateHeader = () => header.classList.toggle('scrolled', window.scrollY > 20);
    window.addEventListener('scroll', updateHeader, { passive: true });
    updateHeader();
  }

  const menuToggle = document.getElementById('menuToggle');
  const navLinks = document.getElementById('navLinks');
  if (menuToggle && navLinks) {
    const setMenu = (open) => {
      navLinks.classList.toggle('active', open);
      menuToggle.setAttribute('aria-expanded', String(open));
      menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
    };
    menuToggle.addEventListener('click', (event) => {
      const open = !navLinks.classList.contains('active');
      setMenu(open);
      // Aberto pelo teclado (detail 0): leva o foco ao primeiro item, que vem antes do botão no HTML.
      if (open && event.detail === 0) navLinks.querySelector('a')?.focus();
    });
    // Saiu da barra com o Tab: fecha, para o foco não ficar atrás do menu.
    menuToggle.closest('nav')?.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(false);
    });
    navLinks.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenu(false)));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && navLinks.classList.contains('active')) {
        setMenu(false);
        menuToggle.focus();
      }
    });
  }

  const themeToggle = document.getElementById('themeToggle');
  const themeIconPath = document.querySelector('#themeIcon path');
  if (themeToggle && themeIconPath) {
    const sunPath = 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z';
    const moonPath = 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z';
    const readTheme = () => {
      try {
        return localStorage.getItem('theme');
      } catch {
        return null;
      }
    };
    const applyTheme = (theme) => {
      root.setAttribute('data-theme', theme);
      themeIconPath.setAttribute('d', theme === 'dark' ? sunPath : moonPath);
    };
    applyTheme(readTheme() === 'light' ? 'light' : 'dark');
    themeToggle.addEventListener('click', () => {
      const theme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(theme);
      try {
        localStorage.setItem('theme', theme);
      } catch {
        // Sem armazenamento disponível: o tema vale só para esta visita.
      }
    });
  }

  const reveals = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    reveals.forEach((element) => element.classList.add('is-visible'));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  reveals.forEach((element) => observer.observe(element));
})();
