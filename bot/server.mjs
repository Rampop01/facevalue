/**
 * One always-on service: serves the built web app (web/dist) and runs the house players (house.mts) in a child process.
 * Hosting both together means any visitor wakes it, and an open game keeps it awake (it pings /health).
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = join(import.meta.dirname, "..", "web", "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const started = Date.now();

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    return res.end(JSON.stringify({ ok: true, up: Math.round((Date.now() - started) / 1000) }));
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = join(ROOT, path);
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  } catch {
    file = join(ROOT, "index.html"); // single-page app
    path = "/index.html";
  }
  try {
    const body = await readFile(file);
    const ext = extname(file);
    res.writeHead(200, {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "cache-control": ext === ".html" ? "no-cache" : "public, max-age=86400",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(Number(process.env.PORT ?? 8080), () => console.log(`serving ${ROOT} on :${process.env.PORT ?? 8080}`));

// The house players run in their own process: if they crash (or run out of memory) they come back on their own
// and the website stays up.
import { spawn } from "node:child_process";
function house() {
  const child = spawn(process.execPath, ["--max-old-space-size=360", "--import", "tsx", "house.mts"], {
    cwd: import.meta.dirname,
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", (code, sig) => {
    console.log(`house exited (${code ?? sig}); restarting in 5s`);
    setTimeout(house, 5000);
  });
}
house();
