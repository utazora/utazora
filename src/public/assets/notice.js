// The page in front of a room that nobody can enter. The room is asked until it answers: then the sun lights up and it opens.
import './i18n.js';

const again = () => setTimeout(async () => {
  const up = await fetch('/health', { cache: 'no-store' }).then((res) => res.ok, () => false);
  if (!up) return again();
  document.querySelector('.auth-page').classList.add('is-in');
  setTimeout(() => location.replace('/'), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900);
}, 2500);

if (document.documentElement.dataset.notice === 'off') again();
