/**
 * The house players of Face Value: Sisi, Miemie and Bobo.
 *
 *  - Each is an ordinary player with its own wallet. It can read the numbers on the OTHER foreheads (the chain
 *    allows that for everyone at the table) but never its own: it works its number out from public YES/NO
 *    answers, exactly like a human, using the same clue logic as the app's notebook.
 *  - It sticks numbers on its neighbour (encrypted with the relayer SDK before sending), plays its turns,
 *    laughs at wrong guesses, and settles guesses / fills empty foreheads at any table it sits at.
 *
 * Run:  npx tsx bot/house.mts      (reads .deployer.env MNEMONIC and web/.env)
 */
import { ethers } from "ethers";
import { createInstance, SepoliaConfig, type FhevmInstance } from "@zama-fhe/relayer-sdk/node";

const HERE = import.meta.dirname;
for (const f of [`${HERE}/../.deployer.env`, `${HERE}/../web/.env`]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* optional */
  }
}
const { BOTS, EMOJI, GAS, Status, STICK_TIMEOUT, TURN_TIMEOUT } = await import("../web/src/config.ts");
const { CARD, ALL, argsFor, bestQuestion, candidates } = await import("../web/src/logic.ts");
type Q = import("../web/src/logic.ts").Q;
const abi = (await import("../web/src/abi.json", { with: { type: "json" } })).default;

const RPC = process.env.VITE_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const CONTRACT = process.env.VITE_CONTRACT!;
const FROM = Number(process.env.VITE_DEPLOY_BLOCK ?? 0);
if (!CONTRACT || !process.env.MNEMONIC) throw new Error("Need VITE_CONTRACT and MNEMONIC");

const provider = new ethers.JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
const reader = new ethers.Contract(CONTRACT, abi, provider);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

type Me = { name: string; wallet: ethers.HDNodeWallet; game: ethers.Contract; smart: number; nerve: number; session?: { pk: string; pub: string; sig: string; start: number } };
const house: Me[] = BOTS.map((b, i) => {
  const wallet = ethers.HDNodeWallet.fromPhrase(process.env.MNEMONIC!, undefined, `m/44'/60'/0'/0/${i}`).connect(provider);
  if (wallet.address.toLowerCase() !== b.address.toLowerCase()) throw new Error(`bot ${i} address mismatch`);
  return { name: b.name, wallet, game: new ethers.Contract(CONTRACT, abi, wallet), smart: b.smart, nerve: b.nerve };
});
const botBy = (a: string) => house.find((h) => h.wallet.address.toLowerCase() === a.toLowerCase());

let fhe: FhevmInstance;

/** Numbers on the other foreheads, decrypted with this bot's own key. Cached per table. */
const seen = new Map<string, Record<number, number>>();
async function othersNumbers(me: Me, id: number, seat: number, n: number, stuck: number) {
  const k = `${id}:${me.name}`;
  const have = seen.get(k) ?? {};
  const want = Array.from({ length: n }, (_, s) => s).filter((s) => s !== seat && stuck & (1 << s) && have[s] === undefined);
  if (!want.length) return have;
  const hs: string[] = await Promise.all(want.map((s) => reader.numberHandle(id, s).then(String)));
  const now = Math.floor(Date.now() / 1000);
  if (!me.session || me.session.start + 86400 < now + 300) {
    const kp = fhe.generateKeypair();
    const eip = fhe.createEIP712(kp.publicKey, [CONTRACT], now, 1);
    const sig = await me.wallet.signTypedData(eip.domain as ethers.TypedDataDomain, { UserDecryptRequestVerification: [...eip.types.UserDecryptRequestVerification] }, eip.message as Record<string, unknown>);
    me.session = { pk: kp.privateKey, pub: kp.publicKey, sig, start: now };
  }
  const s = me.session;
  const res = await fhe.userDecrypt(hs.map((handle) => ({ handle, contractAddress: CONTRACT })), s.pk, s.pub, s.sig.replace(/^0x/, ""), [CONTRACT], me.wallet.address, s.start, 1);
  const out: Record<string, number> = {};
  for (const [h, v] of Object.entries(res)) out[h.toLowerCase()] = Number(v);
  want.forEach((st, i) => (have[st] = out[hs[i].toLowerCase()]));
  seen.set(k, have);
  return have;
}

/** Every question at a table, with public answers filled in where the KMS has opened them. */
const answers = new Map<string, number>();
async function table(id: number): Promise<Q[]> {
  const raw = (await reader.questions(id, 0)) as { seat: bigint; kind: bigint; arg: bigint; answer: string; higher: string }[];
  const qs: Q[] = raw.map((q, i) => ({ i, seat: Number(q.seat), kind: Number(q.kind), arg: Number(q.arg), answer: String(q.answer), higher: String(q.higher) }));
  const want = qs.flatMap((q) => (q.kind === CARD.GUESS ? [q.answer, q.higher] : [q.answer])).filter((h) => !answers.has(h.toLowerCase()));
  if (want.length) {
    try {
      const r = await fhe.publicDecrypt(want);
      for (const [h, v] of Object.entries(r.clearValues)) answers.set(h.toLowerCase(), Number(v));
    } catch {
      /* the newest answers may still be opening */
    }
  }
  return qs.map((q) => {
    const a = answers.get(q.answer.toLowerCase());
    const u = q.kind === CARD.GUESS ? answers.get(q.higher.toLowerCase()) : undefined;
    return { ...q, yes: a === undefined ? undefined : !!a, up: u === undefined ? undefined : !!u };
  });
}

/**
 * Encrypting a number builds a zero-knowledge proof, which is slow on a small server (minutes on a
 * free CPU). The proof is tied to the contract and the bot's wallet, not to a table, so each bot keeps
 * one encrypted number ready in the background and sticking is just a transaction.
 */
type Ready = { v: number; handle: Uint8Array; proof: Uint8Array };
const ready = new Map<string, Promise<Ready>>();
let encQueue: Promise<unknown> = Promise.resolve(); // one proof at a time: they share the CPU
function prepare(me: Me): Promise<Ready> {
  const p = encQueue.then(async () => {
    const v = chooseNumber(me);
    const t0 = Date.now();
    const enc = await fhe.createEncryptedInput(CONTRACT, me.wallet.address).add8(v).encrypt();
    log(`${me.name} has a number ready (${((Date.now() - t0) / 1000).toFixed(0)}s to encrypt)`);
    return { v, handle: enc.handles[0], proof: enc.inputProof };
  });
  encQueue = p.catch(() => {});
  ready.set(me.name, p);
  p.catch(() => ready.delete(me.name));
  return p;
}
function takeReady(me: Me): Promise<Ready> {
  const p = ready.get(me.name) ?? prepare(me);
  ready.delete(me.name);
  return p;
}

/** What number would this character stick on someone? */
function chooseNumber(me: Me) {
  if (me.name === "Sisi") return pick([23, 29, 31, 37, 41, 43, 47, 17, 19, 13]); // primes: no "even" or "3-times" help
  if (me.name === "Bobo") return pick([1, 2, 49, 50, 13, 7, 48]); // the extremes, no cap
  return 1 + Math.floor(Math.random() * 50);
}

// ─────────────── the table loop ───────────────
const tables = new Set<number>();
const did = new Map<string, string>(); // `${id}:${who}` -> last action key (lagging nodes can serve stale state)
const laughed = new Set<string>();
const acted = new Map<string, number>(); // `${id}:${bot}` -> lastAction of the turn it last played
let scanned = FROM - 1;

async function scan() {
  const latest = await provider.getBlockNumber();
  for (let f = scanned + 1; f <= latest; f += 45_000) {
    const to = f + 44_999 >= latest ? "latest" : f + 44_999;
    for (const e of (await reader.queryFilter(reader.filters.TableCreated(), f, to)) as ethers.EventLog[]) tables.add(Number(e.args.id));
  }
  scanned = latest - 5;
}

// each bot wallet sends one transaction at a time (so its nonces never clash), but different bots and
// different tables all run at once: nobody waits behind another table's moves
const queue = new Map<string, Promise<unknown>>();
async function send(me: Me, what: string, f: () => Promise<ethers.ContractTransactionResponse>) {
  const prev = queue.get(me.name) ?? Promise.resolve();
  const mine = prev.catch(() => {}).then(async () => {
    log(what);
    await (await f()).wait(1, 180_000); // never let one lost transaction freeze this bot's queue
  });
  queue.set(me.name, mine);
  return mine;
}

async function act(id: number) {
  const t = await reader.getTable(id);
  const status = Number(t.status);
  const players: string[] = [...t.players];
  const n = players.length;
  if (status === Status.Done) {
    tables.delete(id);
    return;
  }
  const seats = players.map((p) => botBy(p));
  const anyBot = seats.some(Boolean);
  const now = Date.now() / 1000;
  const last = Number(t.lastAction);

  if (status === Status.Lobby) {
    for (const me of house) {
      if (n >= Number(t.seats)) break;
      if (players.some((p) => p.toLowerCase() === me.wallet.address.toLowerCase())) continue;
      if (!(await reader.invited(id, me.wallet.address))) continue;
      await send(me, `#${id} ${me.name} walks on stage`, () => me.game.joinTable(id, { gasLimit: GAS.join }));
      return;
    }
    return;
  }
  if (!anyBot) return;
  const helper = seats.find(Boolean)!;
  const stuck = Number(t.stuck);

  if (status === Status.Sticking) {
    // every bot at the table encrypts and sticks at the same time
    const jobs: Promise<void>[] = [];
    for (let s = 0; s < n; s++) {
      const me = seats[s];
      const target = (s + 1) % n;
      if (!me || stuck & (1 << target)) continue;
      const k = `stick:${target}`;
      if (did.get(`${id}:${me.name}`) === k) continue;
      jobs.push(
        (async () => {
          const r = await takeReady(me);
          try {
            await send(me, `#${id} ${me.name} sticks a number on seat ${target}`, () => me.game.stick(id, r.handle, r.proof, { gasLimit: GAS.stick }));
            did.set(`${id}:${me.name}`, k);
          } finally {
            prepare(me); // the next one starts cooking right away
          }
        })(),
      );
    }
    if (jobs.length) {
      await Promise.all(jobs);
      return;
    }
    if (now > last + STICK_TIMEOUT + 6) await send(helper, `#${id} random numbers for the empty foreheads`, () => helper.game.autoStick(id, { gasLimit: GAS.autoStick }));
    return;
  }

  const qs = await table(id);

  // laugh at wrong guesses (sometimes)
  for (const q of qs.slice(-2)) {
    const key = `${id}:${q.i}`;
    if (q.kind !== CARD.GUESS || q.yes !== false || laughed.has(key)) continue;
    laughed.add(key);
    const fan = seats.find((b, s) => b && s !== q.seat);
    if (fan && Math.random() < 0.7) fan.game.react(id, EMOJI.indexOf("😂"), { gasLimit: GAS.react }).catch(() => {});
  }

  if (status === Status.Checking) {
    const q = qs[qs.length - 1];
    if (!q || q.kind !== CARD.GUESS) return; // a lagging node may not show the guess yet
    if (!seats[q.seat] && now < last + 12) return; // a human settles their own guess first
    const k = `settle:${q.i}`;
    if (did.get(`${id}:help`) === k) return;
    const r = await fhe.publicDecrypt([q.answer, q.higher]);
    if (Number((await reader.getTable(id)).status) !== Status.Checking) return;
    await send(helper, `#${id} guess ${q.arg}: ${r.clearValues[q.answer as `0x${string}`] ? "RIGHT" : "wrong"}`, () => helper.game.settle(id, r.abiEncodedClearValues, r.decryptionProof, { gasLimit: GAS.settle }));
    did.set(`${id}:help`, k);
    return;
  }
  if (status !== Status.Playing) return;

  const turn = Number(t.turn);
  const me = seats[turn];
  if (!me) {
    if (now > last + TURN_TIMEOUT + 5) await send(helper, `#${id} timeout for seat ${turn}`, () => helper.game.timeout(id, { gasLimit: GAS.timeout }));
    return;
  }
  // a lagging node can serve an older table: only act on a turn newer than the last one acted on
  if (last <= (acted.get(`${id}:${me.name}`) ?? 0)) return;
  // wait for my own last answer to open, so I don't waste a turn
  const mine = qs.filter((q) => q.seat === turn);
  if (mine.length && mine[mine.length - 1].yes === undefined && now < last + 25) return;

  const nums = await othersNumbers(me, id, turn, n, stuck);
  const cands = candidates(turn, qs, nums);
  const hand = (t.hand as bigint[]).map(Number);
  const best = bestQuestion(hand, turn, n, cands.length ? cands : ALL, nums);
  await sleep(500 + Math.random() * 700); // a short think, so it feels like a person

  const again = await reader.getTable(id);
  if (Number(again.status) !== Status.Playing || Number(again.turn) !== turn || Number(again.lastAction) !== last) return;

  const sure = cands.length > 0 && 1 / cands.length >= me.nerve;
  const stuckOnCards = best.score < 0.15;
  if (cands.length && (sure || (stuckOnCards && cands.length <= 6) || cands.length === 1)) {
    const g = pick(cands);
    await send(me, `#${id} ${me.name} guesses ${g} (${cands.length} left)`, () => me.game.guess(id, g, { gasLimit: GAS.guess }));
  } else {
    let { slot, arg } = best;
    if (Math.random() > me.smart) {
      // a silly question now and then: it's a party
      slot = Math.floor(Math.random() * 3);
      arg = pick(argsFor(hand[slot], turn, n));
    }
    await send(me, `#${id} ${me.name} asks card ${hand[slot]} arg ${arg} (${cands.length} left)`, () => me.game.ask(id, slot, arg, { gasLimit: GAS.ask }));
  }
  acted.set(`${id}:${me.name}`, last);
}

const busy = new Set<number>();

async function main() {
  fhe = await createInstance({ ...SepoliaConfig, network: RPC });
  log(`house is open on ${CONTRACT}: ${house.map((h) => `${h.name} ${h.wallet.address}`).join(", ")}`);
  for (const me of house) {
    try {
      const p = await reader.players(me.wallet.address);
      if (p.name !== me.name) await send(me, `registering ${me.name}`, () => me.game.register(me.name, ethers.ZeroAddress));
    } catch (e) {
      log(`register ${me.name} failed:`, (e as Error).message?.slice(0, 160));
    }
  }
  for (const me of house) prepare(me);
  for (;;) {
    try {
      await scan();
      // every table at once; a table already mid-move is left to finish
      for (const id of [...tables]) {
        if (busy.has(id)) continue;
        busy.add(id);
        act(id)
          .catch((e) => log(`#${id} error:`, (e as Error).message?.slice(0, 200)))
          .finally(() => busy.delete(id));
      }
    } catch (e) {
      log("loop error:", (e as Error).message?.slice(0, 200));
    }
    await sleep(1000);
  }
}

// never let one bad reply from the relayer or an RPC node take the house down
process.on("unhandledRejection", (e) => log("unhandled:", (e as Error)?.message?.slice(0, 200)));
process.on("uncaughtException", (e) => log("uncaught:", e?.message?.slice(0, 200)));

main();
