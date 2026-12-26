import config from "../../shared/firebase.json";

const key = "vip-popup.jpg";
const enabledKey = "vip-popup-enabled";
const origins = new Set([
  "https://ladministrateur.choloto.com",
  "https://choloto-dashboard.pages.dev",
  "https://louvenslouis.github.io",
]);

async function isAdmin(token) {
  const lookup = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${config.apiKey}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (lookup.status >= 500 || lookup.status === 429) throw new Error();
  if (!lookup.ok) return false;
  const user = (await lookup.json()).users?.[0];
  if (!user?.localId || user.disabled) return false;
  return (
    (user.emailVerified === true &&
      user.email?.toLowerCase() === config.adminEmail) ||
    JSON.parse(user.customAttributes || "{}").admin === true
  );
}

export async function onRequest({ request, env }) {
  const settings = new URL(request.url).searchParams.has("settings");
  const headers = {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  };
  const reply = (status) => new Response(null, { status, headers });
  try {
    if (request.method === "GET" || request.method === "HEAD") {
      if (settings) {
        headers["access-control-allow-origin"] = "*";
        const value = await env.CHOLOTO_LANDING.get(enabledKey);
        // Existing installations have no switch yet and show the promotion.
        const enabled = value == null || value === "true";
        return request.method === "HEAD"
          ? reply(200)
          : Response.json({ enabled }, { headers });
      }
      const image = await env.CHOLOTO_LANDING.get(key, "arrayBuffer");
      if (!image) {
        headers.location = "https://choloto.com/vipjuin.jpeg";
        return reply(302);
      }
      headers["content-type"] = "image/jpeg";
      return new Response(request.method === "HEAD" ? null : image, {
        headers,
      });
    }
    const origin = request.headers.get("origin");
    if (!origins.has(origin)) return reply(403);
    headers["access-control-allow-origin"] = origin;
    headers.vary = "Origin";
    if (request.method === "OPTIONS") {
      headers["access-control-allow-methods"] = "PUT";
      headers["access-control-allow-headers"] = "Authorization, Content-Type";
      return reply(204);
    }
    if (request.method !== "PUT") return reply(405);
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return reply(401);
    const size = Number(request.headers.get("content-length"));
    if (
      !Number.isInteger(size) ||
      size < 4 ||
      size > (settings ? 128 : 2_000_000)
    )
      return reply(413);
    const type = request.headers.get("content-type")?.split(";")[0];
    if (type !== (settings ? "application/json" : "image/jpeg"))
      return reply(415);
    if (!(await isAdmin(token))) return reply(403);
    if (settings) {
      const payload = await request.json().catch(() => null);
      if (
        typeof payload?.enabled !== "boolean" ||
        Object.keys(payload).length !== 1
      )
        return reply(400);
      await env.CHOLOTO_LANDING.put(enabledKey, String(payload.enabled));
      return reply(204);
    }
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (
      bytes.length !== size ||
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes[2] !== 255 ||
      bytes.at(-2) !== 255 ||
      bytes.at(-1) !== 217
    )
      return reply(415);
    await env.CHOLOTO_LANDING.put(key, bytes);
    return reply(204);
  } catch {
    return reply(503);
  }
}
