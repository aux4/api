const test = require("node:test");
const assert = require("node:assert/strict");
const SessionToken = require("../lib/handler/SessionToken");

test("sealed OAuth sessions are versioned, opaque, and authenticated", () => {
  const token = SessionToken.seal({
    sub: "user-1",
    __oauth: { accessToken: "access-secret", refreshToken: "refresh-secret" }
  }, "a sufficiently long session secret", 60);

  assert.match(token, /^v1\./);
  assert.equal(token.includes("access-secret"), false);
  assert.equal(token.includes("refresh-secret"), false);
  assert.equal(
    SessionToken.unseal(token, "a sufficiently long session secret").sub,
    "user-1"
  );

  const replacement = token.endsWith("A") ? "B" : "A";
  const tampered = token.slice(0, -1) + replacement;
  assert.equal(SessionToken.unseal(tampered, "a sufficiently long session secret"), null);
  assert.equal(SessionToken.unseal(token, "the wrong secret"), null);
});

test("legacy identity-only session JWTs remain readable during migration", () => {
  const token = SessionToken.sign({ sub: "legacy-user" }, "legacy-secret", 60);
  assert.equal(SessionToken.unseal(token, "legacy-secret"), null);
  assert.equal(SessionToken.verify(token, "legacy-secret").sub, "legacy-user");
});

test("large OAuth credentials fit a browser cookie and can renew after a cold start", () => {
  const accessToken = "a".repeat(6550);
  const cookie = SessionToken.seal({ sub: "u", __oauth: { accessToken, refreshToken: "refresh",
    expiresAt: Math.floor(Date.now() / 1000) + 900 } }, "secret", 1800);
  assert.ok(cookie.length < 4000);
  assert.equal(SessionToken.unseal(cookie, "secret").__oauth.accessToken, accessToken);
  delete require.cache[require.resolve("../lib/handler/OAuthAccessCache")];
  delete require.cache[require.resolve("../lib/handler/SessionToken")];
  const cold = require("../lib/handler/SessionToken").unseal(cookie, "secret");
  assert.equal(cold.__oauth.accessToken, undefined);
  assert.equal(cold.__oauth.refreshToken, "refresh");
  assert.equal(cold.__oauth.expiresAt, 0);
});
