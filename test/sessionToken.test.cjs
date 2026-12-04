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

test("access-only OAuth login survives a runtime restart and clears every cookie on logout", async () => {
  const OAuthHandler = require("../lib/handler/OAuthHandler");
  const AuthHandler = require("../lib/handler/AuthHandler");
  const crypto = require("node:crypto");
  const cookies = {};
  const config = { production: true, security: { auth: { type: "oauth", session: { secret: "secret" },
    providers: { demo: { clientId: "app", clientSecretIn: "basic" } } } } };
  const handler = new OAuthHandler(config);
  const expiry = Math.floor(Date.now() / 1000) + 900;
  const payload = Buffer.from(JSON.stringify({ exp: expiry })).toString("base64url");
  const access = "header." + payload + "." + crypto.randomBytes(4627).toString("base64url");
  handler.runOAuth = async (args) => {
    assert.equal(args[args.indexOf("--clientSecretIn") + 1], "basic");
    return { principal: { sub: "u" }, accessToken: access };
  };
  const reply = {
    redirect: location => location,
    setCookie(name, value, options) {
      assert.ok(value.length < 4000);
      assert.ok(options.httpOnly && options.secure);
      cookies[name] = value;
    },
    clearCookie(name) { delete cookies[name]; }
  };
  const state = SessionToken.sign({ state: "123", provider: "demo" }, "secret", 60);
  assert.equal(await handler.handleCallback({ query: { state: "123", code: "code" },
    cookies: { auth_oauth_state: state } }, reply), "/");
  assert.ok(Object.keys(cookies).length >= 2);
  assert.ok(new URLSearchParams(cookies).toString().length < 8192);
  const cold = require("node:child_process").spawnSync(process.execPath, ["-e", `
    const Cookie = require("./lib/handler/SessionCookie");
    const Token = require("./lib/handler/SessionToken");
    const cookies = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const claims = Token.unseal(Cookie.read(cookies, "auth_token"), "secret");
    process.stdout.write(claims.__oauth.accessToken);
  `], { input: JSON.stringify(cookies), encoding: "utf8", cwd: require("node:path").join(__dirname, "..") });
  assert.equal(cold.status, 0);
  assert.equal(cold.stdout, access);
  const auth = new AuthHandler(config);
  const result = await auth.authenticate({ cookies }, reply);
  assert.equal(result.executionEnv.AUX4_ACCESS_TOKEN, access);
  const bad = { ...cookies };
  delete bad["auth_token.1"];
  assert.ok((await auth.authenticate({ cookies: bad }, reply)).error);
  bad["auth_token.1"] = (cookies["auth_token.1"][0] === "X" ? "Y" : "X") + cookies["auth_token.1"].slice(1);
  assert.ok((await auth.authenticate({ cookies: bad }, reply)).error);
  handler.handleLogout({ cookies }, reply);
  assert.deepEqual(cookies, {});
});
