// The server Vercel actually runs (Node preset), and the local server:
//   PET_STORE=local node server.js
//
// Every path lands here, so this file owns all routing. It answers the
// public paths and the /api/* names too, so no rewrite layer in front of
// it can strand a route.
import http from "node:http";
import { handler } from "./lib/app.js";

const routes = {
  "/pet": handler("pet"),
  "/api/pet": handler("pet"),
  "/leaderboard": handler("leaderboard"),
  "/api/leaderboard": handler("leaderboard"),
  "/openapi.json": handler("openapi"),
  "/api/openapi": handler("openapi"),
  "/.well-known/x402": handler("wellknown"),
  "/api/wellknown": handler("wellknown"),
  "/api/view": handler("view"),
  "/": handler("root"),
  "/api/root": handler("root"),
};
const view = handler("view");
const port = process.env.PORT || 4243;
http
  .createServer((req, res) => {
    let path = new URL(req.url, "http://x").pathname;
    if (path.length > 1) path = path.replace(/\/+$/, "");
    const route =
      routes[path] ||
      (/^\/pet\/0x[0-9a-fA-F]{40}$/.test(path)
        ? view
        : (q, s) => {
            s.writeHead(404, { "Content-Type": "application/json" });
            s.end(JSON.stringify({ error: "not found", path }));
          });
    route(req, res);
  })
  .listen(port, () => console.log(`Wallet Pet API on http://localhost:${port}`));
