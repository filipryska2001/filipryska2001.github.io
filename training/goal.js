// One line under the week: how long until the next time trial or race in the plan.
function goal() {
  const t = today(),
    P = [...S.plan.values()].filter((p) => p.status === 'planned' && p.date >= t),
    g = P.filter((p) => /time trial|\brace\b/i.test(p.title)).sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    n = g ? gap(t, g.date) : 0,
    k = g ? P.filter((p) => p.date < g.date).length : 0;
  $('goal').hidden = n < 2 || !k;
  if (n >= 2)
    $('goal').textContent =
      `${g.title} on ${fd(g.date, { weekday: 'long', day: 'numeric', month: 'long' })}, in ${n < 14 ? n + ' days' : Math.round(n / 7) + ' weeks'}. ${k} ${k === 1 ? 'training' : 'trainings'} to go before it.`;
}
