/* Home page orbit drawing: the Pause / Play button.
   The satellites only move for visitors whose device allows motion
   (see "15 Motion" in astra.css); the button is shown only then. */
for (const orrery of document.querySelectorAll('[data-orrery]')) {
  const button = orrery.querySelector('.motion-toggle');
  if (!button) continue;
  button.addEventListener('click', () => {
    const paused = orrery.classList.toggle('is-paused');
    button.textContent = paused ? 'Play Orbits' : 'Pause Orbits';
  });
}
