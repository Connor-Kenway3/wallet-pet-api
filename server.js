// Local run: PET_STORE=local node server.js  (Vercel uses api/ instead)
import http from "node:http";
import { handler } from "./lib/app.js";

const routes = {
  "/pet": handler("pet"),
  "/leaderboard": handler("leaderboard"),
  "/openapi.json": handler("openapi"),
  "/.well-known/x402": handler("wellknown"),
  "/": handler("root"),
};
const view = handler("view");
const port = process.env.PORT || 4243;
http
  .createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    const route =
      routes[path] ||
      (/^\/pet\/0x[0-9a-fA-F]{40}$/.test(path)
        ? view
        : (q, s) => {
            s.writeHead(404, { "Content-Type": "application/json" });
            s.end('{"error":"not found"}');
          });
    route(req, res);
  })
  .listen(port, () => console.log(`Wallet Pet API on http://localhost:${port}`));
