import { ethers } from "ethers";
import abi from "./abi.json";
import { CHAIN_HEX, CHAIN_ID, CONTRACT, DEPLOY_BLOCK, RPC_URL } from "./config";
import type { Q } from "./logic";

declare global {
  interface Window {
    ethereum?: ethers.Eip1193Provider & { on?: (e: string, f: (...a: unknown[]) => void) => void };
  }
}

export const readProvider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true });
export const readGame = new ethers.Contract(CONTRACT, abi, readProvider);
export const writeGame = (signer: ethers.Signer) => new ethers.Contract(CONTRACT, abi, signer);

export async function connectWallet(): Promise<ethers.Signer> {
  if (!window.ethereum) throw new Error("No wallet found. Install MetaMask (or any browser wallet) to play.");
  await window.ethereum.request({ method: "eth_requestAccounts" });
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch (e) {
    if ((e as { code?: number }).code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: CHAIN_HEX,
            chainName: "Sepolia",
            nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
            rpcUrls: [RPC_URL],
            blockExplorerUrls: ["https://sepolia.etherscan.io"],
          },
        ],
      });
    } else throw e;
  }
  return new ethers.BrowserProvider(window.ethereum).getSigner();
}

export type TableView = {
  id: number;
  host: string;
  seats: number;
  status: number;
  turn: number;
  stuck: number; // bitmask
  inviteOnly: boolean;
  lastAction: number;
  winner: string;
  hand: number[];
  players: string[];
  lives: number[];
  places: number[]; // 0 = still playing
};

export async function getTable(id: number): Promise<TableView> {
  const t = await readGame.getTable(id);
  return {
    id,
    host: t.host,
    seats: Number(t.seats),
    status: Number(t.status),
    turn: Number(t.turn),
    stuck: Number(t.stuck),
    inviteOnly: t.inviteOnly,
    lastAction: Number(t.lastAction),
    winner: t.winner,
    hand: t.hand.map(Number),
    players: [...t.players],
    lives: t.lives.map(Number),
    places: t.places.map(Number),
  };
}

/** Public queries are chunked: free RPCs cap the block range of eth_getLogs. */
export async function logs(filter: ethers.DeferredTopicFilter, from = DEPLOY_BLOCK) {
  const latest = await readProvider.getBlockNumber();
  const out: ethers.EventLog[] = [];
  const step = 45_000;
  for (let f = Math.max(from, 0); f <= latest; f += step) {
    // the last chunk asks for "latest": a node a block behind would reject an explicit head it has not seen
    const to = f + step - 1 >= latest ? "latest" : f + step - 1;
    out.push(...((await readGame.queryFilter(filter, f, to)) as ethers.EventLog[]));
  }
  return out;
}

/** All questions and guesses asked at a table (answers still encrypted handles). */
export async function questions(id: number, from = 0): Promise<Q[]> {
  const qs = await readGame.questions(id, from);
  return (qs as { seat: bigint; kind: bigint; arg: bigint; answer: string; higher: string }[]).map((q, k) => ({
    i: from + k,
    seat: Number(q.seat),
    kind: Number(q.kind),
    arg: Number(q.arg),
    answer: String(q.answer),
    higher: String(q.higher),
  }));
}

export type Reaction = { seat: number; emoji: number; key: string };
export async function reactions(id: number, from: number): Promise<{ list: Reaction[]; next: number }> {
  const latest = await readProvider.getBlockNumber();
  const evs = (await readGame.queryFilter(readGame.filters.Reacted(id), Math.max(from, latest - 2000), "latest")) as ethers.EventLog[];
  return {
    list: evs.map((e) => ({ seat: Number(e.args.seat), emoji: Number(e.args.emoji), key: `${e.transactionHash}:${e.index}` })),
    next: latest - 3,
  };
}

/** Who stuck the number on each seat (address(0) = the chain picked it at random). */
export async function stickers(id: number, n: number): Promise<string[]> {
  return Promise.all(Array.from({ length: n }, (_, s) => readGame.stuckBy(id, s).then(String)));
}

/**
 * The newest table IDs, newest first. IDs run 1..tableCount, so they're read from the contract
 * itself: public RPCs prune old logs, and eth_getLogs from the deploy block stops working.
 */
async function recentIds(n: number): Promise<number[]> {
  const count = Number(await readGame.tableCount());
  return Array.from({ length: Math.min(n, count) }, (_, i) => count - i);
}

export async function myTables(me: string): Promise<number[]> {
  const ts = await Promise.all((await recentIds(60)).map(getTable));
  return ts.filter((t) => t.players.some((p) => p.toLowerCase() === me.toLowerCase())).map((t) => t.id);
}

export async function openTables(): Promise<TableView[]> {
  const ts = await Promise.all((await recentIds(40)).map(getTable));
  return ts.filter((t) => !t.inviteOnly && t.status === 1 && t.players.length < t.seats).slice(0, 15);
}

export type Profile = { address: string; name: string; rating: number; wins: number; losses: number; streak: number; bestStreak: number; joined: boolean };

const toProfile = (address: string, p: { name: string; rating: bigint; wins: bigint; losses: bigint; streak: bigint; bestStreak: bigint; joined: boolean }): Profile => ({
  address,
  name: p.name,
  rating: Number(p.rating) || 1000,
  wins: Number(p.wins),
  losses: Number(p.losses),
  streak: Number(p.streak),
  bestStreak: Number(p.bestStreak),
  joined: p.joined,
});

const profileCache = new Map<string, { at: number; p: Promise<Profile> }>();
export function getProfile(address: string, fresh = false): Promise<Profile> {
  const k = address.toLowerCase();
  const hit = profileCache.get(k);
  if (hit && !fresh && Date.now() - hit.at < 30_000) return hit.p;
  const p = readGame.players(address).then((r: Parameters<typeof toProfile>[1]) => toProfile(address, r));
  profileCache.set(k, { at: Date.now(), p });
  p.catch(() => profileCache.delete(k));
  return p;
}

export async function leaderboard(): Promise<Profile[]> {
  const n = Number(await readGame.rosterSize());
  const out: Profile[] = [];
  for (let from = 0; from < n; from += 200) {
    const [addrs, stats] = await readGame.leaderboard(from, 200);
    (addrs as string[]).forEach((a, i) => out.push(toProfile(a, stats[i])));
  }
  return out.sort((a, b) => b.rating - a.rating || b.wins - a.wins);
}

export const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function friendlyError(e: unknown): string {
  const err = e as { shortMessage?: string; reason?: string; message?: string; info?: { error?: { message?: string } } };
  const msg = err.reason ?? err.info?.error?.message ?? err.shortMessage ?? err.message ?? String(e);
  if (/user (rejected|denied)/i.test(msg)) return "You cancelled in your wallet.";
  if (/insufficient funds/i.test(msg)) return "Not enough Sepolia ETH for gas. Top up your game key.";
  if (/NotYourTurn/.test(msg)) return "Not your turn.";
  if (/BadArg/.test(msg)) return "That question isn't allowed.";
  if (/AlreadyStuck/.test(msg)) return "You already stuck a number on them.";
  if (/WrongStatus/.test(msg)) return "The table moved on — try again.";
  return msg.length > 220 ? msg.slice(0, 220) + "…" : msg;
}
