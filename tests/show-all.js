// The app shows one topic per page and keeps explanations behind a tap. Most tests check all of it, so they open everything.
module.exports = (ctx) =>
  ctx.addInitScript(() =>
    document.addEventListener('readystatechange', () => document.documentElement.classList.add('all')),
  );
