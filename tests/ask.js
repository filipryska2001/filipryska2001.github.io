// The stand-ins for GitHub answer that the app asked for a Garmin reading five minutes ago, so it does not ask again.
module.exports = async (q) => {
  const now = await q
    .frame()
    .evaluate(() => Date.now())
    .catch(() => Date.now());
  return { sha: 'ask', content: Buffer.from(new Date(now - 3e5).toISOString()).toString('base64') };
};
