import path from "node:path";
const base = "/pagefind-test/";
const root = path.resolve("html");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT || 4178),
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === base.slice(0, -1))
      return Response.redirect(new URL(base, url).href);
    if (!url.pathname.startsWith(base)) return new Response("Not found", { status: 404 });
    const file = path.resolve(
      root,
      url.pathname.slice(base.length) + (url.pathname.endsWith("/") ? "index.html" : ""),
    );
    if (!file.startsWith(root + path.sep)) return new Response("Not found", { status: 404 });
    return new Response(Bun.file(file), { headers: { "Cache-Control": "no-store" } });
  },
});
console.log(new URL(base + "explorer/", server.url).href);
