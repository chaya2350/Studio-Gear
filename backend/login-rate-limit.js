// Limits failed sign-in attempts, so passwords can't be guessed by trying many in a row.
// Failures are counted per address and per email. After too many failures in the window,
// sign-in is blocked until the window passes. A successful sign-in clears the email's count.

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_PER_EMAIL = 8;
const DEFAULT_MAX_PER_IP = 30;

function createLoginRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  maxPerEmail = DEFAULT_MAX_PER_EMAIL,
  maxPerIp = DEFAULT_MAX_PER_IP,
  now = () => Date.now()
} = {}) {
  const failures = new Map();

  function recent(key) {
    const cutoff = now() - windowMs;
    const list = (failures.get(key) || []).filter((time) => time > cutoff);
    if (list.length) failures.set(key, list);
    else failures.delete(key);
    return list;
  }

  function keys(ip, email) {
    return {
      ipKey: `ip:${ip || 'unknown'}`,
      emailKey: email ? `email:${String(email).trim().toLowerCase()}` : null
    };
  }

  // Returns 0 when sign-in may be tried, otherwise the seconds to wait.
  function retryAfterSeconds(ip, email) {
    const { ipKey, emailKey } = keys(ip, email);
    const blocked = [];
    const ipList = recent(ipKey);
    if (ipList.length >= maxPerIp) blocked.push(ipList[ipList.length - maxPerIp]);
    if (emailKey) {
      const emailList = recent(emailKey);
      if (emailList.length >= maxPerEmail) blocked.push(emailList[emailList.length - maxPerEmail]);
    }
    if (!blocked.length) return 0;
    const freeAt = Math.max(...blocked) + windowMs;
    return Math.max(1, Math.ceil((freeAt - now()) / 1000));
  }

  function recordFailure(ip, email) {
    const { ipKey, emailKey } = keys(ip, email);
    for (const key of [ipKey, emailKey]) {
      if (!key) continue;
      const list = recent(key);
      list.push(now());
      failures.set(key, list);
    }
  }

  function recordSuccess(_ip, email) {
    const { emailKey } = keys(_ip, email);
    if (emailKey) failures.delete(emailKey);
  }

  // Drops old entries, so memory does not grow on a long-running server.
  function prune() {
    for (const key of [...failures.keys()]) recent(key);
  }

  return { retryAfterSeconds, recordFailure, recordSuccess, prune };
}

module.exports = { createLoginRateLimiter };
