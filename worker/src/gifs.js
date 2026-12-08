// The key is the URL path: apps/<slug>/<slug>.gif, or _goal.gif at the root.
// A rebuilt GIF is written back to the same key, so the edge hold is one
// minute. A burst of installs is then one bucket read per colo, and the
// next publish is what an install hash check sees. The browser fetch is
// no-store, so this hold is the edge, not the browser.
const HOLD_SECONDS = 60;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // www is a different origin, so a desktop opened there is a different
    // computer. This host only forwards to the apex.
    if (url.hostname === "www.gifos.app") {
      url.hostname = "gifos.app";
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    // The GifOS Meet apps' signed web bundles: /native/<channel>/<release>/bundle.bin and bundle.sig.json, published
    // at the cut into the model bucket under the same key. The apps check the signature themselves; this only serves.
    if (url.pathname.startsWith("/native/")) return serveNative(request, env, ctx, url);
    const key = gifKey(url.pathname);
    // A request that is not an app file is the rest of the site.
    if (!key) return fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD" },
      });
    }

    const cacheKey = new Request(url.origin + "/" + key, { method: "GET" });
    if (request.method === "GET") {
      const hit = await caches.default.match(cacheKey);
      if (hit) return hit;
    }

    const obj = await env.GIFS.get(key);
    if (!obj) return new Response("not found", { status: 404 });

    const headers = new Headers();
    headers.set("content-type", "image/gif");
    headers.set("cache-control", "public, max-age=" + HOLD_SECONDS);
    if (obj.httpEtag) headers.set("etag", obj.httpEtag);
    if (obj.size != null) headers.set("content-length", String(obj.size));
    const resp = new Response(request.method === "HEAD" ? null : obj.body, {
      status: 200,
      headers,
    });
    if (request.method === "GET") {
      ctx.waitUntil(caches.default.put(cacheKey, resp.clone()));
    }
    return resp;
  },
};

// A published release never changes in place (the cut refuses to overwrite a different bundle), so an hour at the edge
// only delays a re-cut made before the deploy; an app that reads a stale half refuses it on the hash and tries later.
const NATIVE_HOLD_SECONDS = 3600;
const NATIVE_KEY = /^native\/[a-z0-9-]+\/\d+(\.\d+){1,3}\/bundle\.(bin|sig\.json)$/;

async function serveNative(request, env, ctx, url) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const key = url.pathname.slice(1);
  if (!NATIVE_KEY.test(key) || !env.NATIVE) return new Response("not found", { status: 404 });
  const cacheKey = new Request(url.origin + "/" + key, { method: "GET" });
  if (request.method === "GET") {
    const hit = await caches.default.match(cacheKey);
    if (hit) return hit;
  }
  const obj = await env.NATIVE.get(key);
  if (!obj) return new Response("not found", { status: 404, headers: { "cache-control": "no-store" } });
  const headers = new Headers();
  headers.set("content-type", key.endsWith(".json") ? "application/json" : "application/octet-stream");
  headers.set("cache-control", "public, max-age=" + NATIVE_HOLD_SECONDS);
  if (obj.httpEtag) headers.set("etag", obj.httpEtag);
  if (obj.size != null) headers.set("content-length", String(obj.size));
  const resp = new Response(request.method === "HEAD" ? null : obj.body, { status: 200, headers });
  if (request.method === "GET") ctx.waitUntil(caches.default.put(cacheKey, resp.clone()));
  return resp;
}

function gifKey(pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (path.startsWith("/")) path = path.slice(1);
  if (!path.endsWith(".gif")) return null;
  if (path.includes("\\") || path.includes("\0")) return null;
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  return path;
}
