// Keep each cookie below browser limits. The pieces form one authenticated
// envelope, so a missing or mixed piece cannot yield a valid session.
const pieceSize = 3200;
const maxPieces = 3;

function read(cookies, name) {
  const first = cookies?.[name];
  if (!first?.startsWith("parts.")) return first;
  const match = /^parts\.([23])\.(.+)$/.exec(first);
  if (!match) return null;
  let token = match[2];
  for (let i = 1; i < Number(match[1]); i++) {
    const piece = cookies[name + "." + i];
    if (!piece || piece.length > pieceSize) return null;
    token += piece;
  }
  return token;
}

function write(reply, cookies, name, token, options) {
  const count = Math.ceil(token.length / pieceSize);
  if (count > maxPieces) return false;
  const prefix = count > 1 ? `parts.${count}.` : "";
  reply.setCookie(name, prefix + token.slice(0, pieceSize), options);
  for (let i = 1; i < maxPieces; i++) {
    const key = name + "." + i;
    if (i < count) reply.setCookie(key, token.slice(i * pieceSize, (i + 1) * pieceSize), options);
    else if (cookies?.[key]) reply.clearCookie(key, { path: "/" });
  }
  return true;
}

function clear(reply, cookies, name) {
  reply.clearCookie(name, { path: "/" });
  for (let i = 1; i < maxPieces; i++) {
    const key = name + "." + i;
    if (cookies?.[key]) reply.clearCookie(key, { path: "/" });
  }
}

module.exports = { read, write, clear };
