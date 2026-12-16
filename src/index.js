const ALLOWED_ORIGIN = "https://levianai.qzz.io";

function withCors(response, request) {
  const origin = request.headers.get("Origin");
  const allowOrigin = origin === ALLOWED_ORIGIN ? origin : ALLOWED_ORIGIN;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", allowOrigin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }), request);
    }

    const url = new URL(request.url);
    const model = url.searchParams.get("model");

    if (url.pathname === "/levian" && model === "config") {
      const clientId =
        env.GOOGLE_CLIENT_ID ||
        env.gOAuthKey ||
        "1047772836016-h983turs9pkmsgk4o4dibrh2sm4rgfev.apps.googleusercontent.com";
      return withCors(Response.json({ gOAuthKey: clientId }), request);
    }

    return withCors(new Response("Not Found", { status: 404 }), request);
  },
};
