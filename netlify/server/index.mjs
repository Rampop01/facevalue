// Netlify Server entry: answers /health and runs the house players (bot/house.mts) while the
// instance is up. The game page pings /health every 4 minutes, so an open game keeps it running.
import { spawn } from "node:child_process";
import { join } from "node:path";

const BOT_DIR = join(import.meta.dirname, "..", "..", "bot");
const PUBLIC = {
  VITE_CONTRACT: "0x068812BCd5B690b29e25e2807f0b4D90f5C579C1",
  VITE_DEPLOY_BLOCK: "12321557",
  VITE_BOTS: "0xd4354092CbF6E2cFb77834b842dBAdF672dF0c34,0x0304eA20B34b16c26b06d9ac9928dd7AeC38FAE0,0xF51f4a4434733C4Cfc381D397625B1CCA83b4685",
};
const started = Date.now();

function house() {
  const child = spawn(process.execPath, ["--max-old-space-size=360", "--import", "tsx", "house.mts"], {
    cwd: BOT_DIR,
    stdio: "inherit",
    env: { ...PUBLIC, ...process.env },
  });
  child.on("exit", (code, sig) => {
    console.log(`house exited (${code ?? sig}); restarting in 5s`);
    setTimeout(house, 5000);
  });
}
house();

export default async () =>
  Response.json({ ok: true, up: Math.round((Date.now() - started) / 1000) }, { headers: { "access-control-allow-origin": "*" } });
