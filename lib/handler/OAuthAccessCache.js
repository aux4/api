const crypto = require("node:crypto");

// The sealed cookie carries the refresh credential. Each runtime keeps a bounded
// cache of large access tokens; after eviction or a cold start SSO renews them.
const tokens = new Map();
const maxEntries = 256;
const maxTokenBytes = 64 * 1024;

function compact(oauth, sessionExpiry) {
  if (!oauth?.refreshToken || typeof oauth.accessToken !== "string" || oauth.accessToken.length < 3000) return oauth;
  const { accessToken, ...compactOauth } = oauth;
  const accessTokenRef = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  for (const [id, entry] of tokens) if (entry.exp <= now) tokens.delete(id);
  if (Buffer.byteLength(accessToken) <= maxTokenBytes) {
    if (tokens.size >= maxEntries) tokens.delete(tokens.keys().next().value);
    tokens.set(accessTokenRef, { accessToken, exp: Math.min(oauth.expiresAt || now + 300, sessionExpiry || now + 300) });
  }
  return { ...compactOauth, accessTokenRef };
}

function restore(oauth) {
  if (!oauth?.accessTokenRef) return oauth;
  const { accessTokenRef, ...compactOauth } = oauth;
  const entry = tokens.get(accessTokenRef);
  if (entry && entry.exp > Date.now() / 1000) return { ...compactOauth, accessToken: entry.accessToken };
  return { ...compactOauth, expiresAt: 0 };
}

module.exports = { compact, restore };
