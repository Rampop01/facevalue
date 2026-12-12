// import.meta.env exists under Vite; the bots (Node) read process.env instead
const env: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string> }).env ?? (globalThis as { process?: { env: Record<string, string> } }).process?.env ?? {};

export const CHAIN_ID = 11155111;
export const CHAIN_HEX = "0xaa36a7";
export const RPC_URL = env.VITE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
export const CONTRACT = (env.VITE_CONTRACT ?? "") as string;
export const DEPLOY_BLOCK = Number(env.VITE_DEPLOY_BLOCK ?? 0);
export const EXPLORER = "https://sepolia.etherscan.io";

export const MAX_NUM = 50;
export const START_LIVES = 3;
export const NEAR = 5;
export const TURN_TIMEOUT = 120;
export const STICK_TIMEOUT = 90;

// Gas: estimates from a node a block behind can come in short, so FHE calls get fixed limits.
export const GAS = {
  create: 2_000_000n,
  join: 1_000_000n,
  stick: 3_000_000n,
  autoStick: 6_000_000n,
  ask: 2_500_000n,
  guess: 2_000_000n,
  settle: 3_000_000n,
  start: 600_000n,
  invite: 300_000n,
  timeout: 3_000_000n,
  react: 200_000n,
};

export type Bot = { address: string; name: string; emoji: string; style: string; color: string; smart: number; nerve: number; hat: "wool" | "gele" | "cap"; skin: string };
const BOT_ADDRS = (env.VITE_BOTS ?? "").split(",").filter(Boolean);
export const BOTS: Bot[] = [
  { name: "Sisi", emoji: "🌸", style: "Cool, calm, too clever. Asks the perfect question, guesses only when sure.", color: "#ff7eb6", smart: 0.95, nerve: 0.85, hat: "gele" as const, skin: "#8d5524" },
  { name: "Miemie", emoji: "🐑", style: "Fluffy and excited. Listens to everyone, guesses way too early.", color: "#9b8cff", smart: 0.7, nerve: 0.35, hat: "wool" as const, skin: "#ffdbac" },
  { name: "Bobo", emoji: "🧢", style: "Sticks wild numbers on people. Asks whatever. Swears he knew.", color: "#ffb347", smart: 0.45, nerve: 0.55, hat: "cap" as const, skin: "#c68642" },
]
  .slice(0, BOT_ADDRS.length)
  .map((b, i) => ({ ...b, address: BOT_ADDRS[i] }));
export const botOf = (a?: string) => BOTS.find((b) => a && b.address.toLowerCase() === a.toLowerCase());

const COLORS = ["#7aa7ff", "#c792ea", "#4dd0e1", "#f78c6c", "#a5d6a7", "#ffd54f", "#ef9a9a", "#90caf9"];
export const colorOf = (a: string) => botOf(a)?.color ?? COLORS[parseInt(a.slice(2, 6), 16) % COLORS.length];
export const AVATARS = ["🦊", "🐼", "🐯", "🐸", "🦁", "🐙", "🦄", "🐵", "🐰", "🐨"];
export const avatarOf = (a: string) => botOf(a)?.emoji ?? AVATARS[parseInt(a.slice(2, 6), 16) % AVATARS.length];

export enum Status {
  None = 0,
  Lobby = 1,
  Sticking = 2,
  Playing = 3,
  Checking = 4,
  Done = 5,
}

export const EMOJI = ["😂", "😱", "🤔", "👀", "🔥", "🫣"];
