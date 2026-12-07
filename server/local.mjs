import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { recognize } from "./recognize.mjs";

const port = Number(process.env.ACNH_PORT || 8841);
const host = "127.0.0.1";
const hosts = new Set([`${host}:${port}`, `localhost:${port}`]);
const htmlPath = new URL("../docs/index.html", import.meta.url);
const marker = '<meta name="recognition-api" content="">';

const server = createServer(async (incoming, outgoing) => {
  try {
    if (!hosts.has(incoming.headers.host)) {
      outgoing.writeHead(403).end();
      return;
    }
    const origin = `http://${incoming.headers.host}`;
    const url = new URL(incoming.url, origin);
    if (url.pathname === "/api/recognize") {
      if (incoming.headers.origin && incoming.headers.origin !== origin) {
        outgoing.writeHead(403).end();
        return;
      }
      const controller = new AbortController();
      outgoing.on("close", () => controller.abort());
      const method = incoming.method;
      const request = new Request(`${origin}/api/recognize`, {
        method, headers: incoming.headers, signal: controller.signal,
        ...(method === "POST" && { body: Readable.toWeb(incoming), duplex: "half" }),
      });
      const response = await recognize(request, process.env);
      if (!outgoing.destroyed) {
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        outgoing.end(await response.text());
      }
      return;
    }
    if ((url.pathname === "/" || url.pathname === "/index.html") && ["GET", "HEAD"].includes(incoming.method)) {
      const template = await readFile(htmlPath, "utf8");
      const html = url.searchParams.has("offline") ? template :
        template.replace(marker, '<meta name="recognition-api" content="/api/recognize">');
      outgoing.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      outgoing.end(incoming.method === "HEAD" ? undefined : html);
      return;
    }
    outgoing.writeHead(404).end();
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
});

server.listen(port, host, () => console.log(`动森物品图鉴 http://${host}:${port}/`));
