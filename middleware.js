// Password gate for the SPRING RUN edition. The browser shows its sign-in box; any username works and the
// password is the SPRINGRUN_PASSWORD environment variable in Vercel. With no password set, nobody gets in.
// It runs on every request and gates anything whose path mentions springrun, however the path is spelled.
const gated = url => {
  let p = new URL(url).pathname;
  try {
    for (let i = 0; i < 5 && p.includes("%"); i++) p = decodeURIComponent(p);  // undo layered encoding
  } catch (e) { return true; }  // unreadable path: treat as gated
  if (p.includes("%")) return true;  // still encoded after five passes: treat as gated
  return p.toLowerCase().replace(/[^a-z]/g, "").includes("springrun");
};
const pass = extra => new Response(null, { headers: { "x-middleware-next": "1", ...extra } });

const digest = async s => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

export default async function middleware(request) {
  if (!gated(request.url)) return pass();
  const want = process.env.SPRINGRUN_PASSWORD;
  const header = request.headers.get("authorization") || "";
  if (want && header.startsWith("Basic ")) {
    let given = "";
    try { const pair = atob(header.slice(6)); given = pair.slice(pair.indexOf(":") + 1); } catch (e) {}
    const [a, b] = await Promise.all([digest(given), digest(want)]);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];  // compare hashes so timing doesn't leak the password
    if (diff === 0) return pass({ "cache-control": "private, no-store", vary: "authorization" });
  }
  return new Response("Password required.", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="SPRING RUN 2027", charset="UTF-8"', "cache-control": "no-store" },
  });
}
