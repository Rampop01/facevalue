/** A full Face Value game on Sepolia: a scripted "human" (HD wallet #3) vs the house bots in web/.env. */
import { ethers } from "ethers";
import { createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/node";
const HERE = import.meta.dirname;
for (const f of [`${HERE}/../.deployer.env`, `${HERE}/../web/.env`]) try { process.loadEnvFile(f); } catch {}
const { BOTS, GAS, Status } = await import("../web/src/config.ts");
const { CARD, bestQuestion, candidates, ALL } = await import("../web/src/logic.ts");
const abi = (await import("../web/src/abi.json", { with: { type: "json" } })).default;
const RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const provider = new ethers.JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
const me = ethers.HDNodeWallet.fromPhrase(process.env.MNEMONIC!, undefined, "m/44'/60'/0'/0/3").connect(provider);
const C = process.env.VITE_CONTRACT!;
const game = new ethers.Contract(C, abi, me);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fhe = await createInstance({ ...SepoliaConfig, network: RPC });
const opp = (process.argv[2] ?? "1").split(",").map((i) => BOTS[Number(i) - 1].address);

if ((await provider.getBalance(me.address)) < ethers.parseEther("0.02")) {
  const funder = new ethers.Wallet(process.env.PRIVATE_KEY!, provider);
  await (await funder.sendTransaction({ to: me.address, value: ethers.parseEther("0.05") })).wait();
}
if ((await game.players(me.address)).name !== "Tester") await (await game.register("Tester", ethers.ZeroAddress)).wait();
const rc = await (await game.createTable(opp.length + 1, opp, { gasLimit: GAS.create })).wait();
const id = Number(rc!.logs.map((l: ethers.Log) => { try { return game.interface.parseLog(l); } catch { return null; } }).find((e: ethers.LogDescription | null) => e?.name === "TableCreated")!.args.id);
log("table", id);
const t0 = Date.now();
let mySeat = 0;
const answers = new Map<string, number>();
let nums: Record<number, number> = {};
const did = new Set<string>();
for (;;) {
  const t = await game.getTable(id);
  const st = Number(t.status);
  const n = t.players.length;
  if (st === Status.Done) { log("WINNER", t.winner === me.address ? "Tester" : BOTS.find((b) => b.address === t.winner)?.name, `${((Date.now() - t0) / 1000).toFixed(0)}s`); break; }
  if (st === Status.Sticking && !(Number(t.stuck) & (1 << ((mySeat + 1) % n))) && !did.has("stick")) {
    const enc = await fhe.createEncryptedInput(C, me.address).add8(33).encrypt();
    await (await game.stick(id, enc.handles[0], enc.inputProof, { gasLimit: GAS.stick })).wait();
    did.add("stick"); log("stuck 33 on the bot");
  }
  if (st >= Status.Playing) {
    const raw = await game.questions(id, 0);
    const qs = raw.map((q: any, i: number) => ({ i, seat: Number(q.seat), kind: Number(q.kind), arg: Number(q.arg), answer: String(q.answer), higher: String(q.higher) }));
    const want = qs.flatMap((q: any) => (q.kind === CARD.GUESS ? [q.answer, q.higher] : [q.answer])).filter((h: string) => !answers.has(h.toLowerCase()));
    if (want.length) try { const r = await fhe.publicDecrypt(want); for (const [h, v] of Object.entries(r.clearValues)) answers.set(h.toLowerCase(), Number(v)); } catch {}
    const full = qs.map((q: any) => ({ ...q, yes: answers.has(q.answer.toLowerCase()) ? !!answers.get(q.answer.toLowerCase()) : undefined, up: q.kind === CARD.GUESS && answers.has(q.higher.toLowerCase()) ? !!answers.get(q.higher.toLowerCase()) : undefined }));
    for (const q of full) if (!did.has(`q${q.i}`) && q.yes !== undefined) { did.add(`q${q.i}`); log(`  seat ${q.seat} card ${q.kind} arg ${q.arg} -> ${q.kind === CARD.GUESS ? (q.yes ? "RIGHT" : q.up ? "wrong, higher" : "wrong, lower") : q.yes ? "YES" : "NO"}`); }
    if (Object.keys(nums).length < n - 1) {
      const hs = await Promise.all(Array.from({ length: n }, (_, s) => s).filter((s) => s !== mySeat).map((s) => game.numberHandle(id, s).then(String)));
      const kp = fhe.generateKeypair(); const now = Math.floor(Date.now() / 1000);
      const eip = fhe.createEIP712(kp.publicKey, [C], now, 1);
      const sig = await me.signTypedData(eip.domain as any, { UserDecryptRequestVerification: [...eip.types.UserDecryptRequestVerification] }, eip.message as any);
      const r = await fhe.userDecrypt(hs.map((handle) => ({ handle, contractAddress: C })), kp.privateKey, kp.publicKey, sig.replace(/^0x/, ""), [C], me.address, now, 1);
      nums = {}; Array.from({ length: n }, (_, s) => s).filter((s) => s !== mySeat).forEach((s, i) => (nums[s] = Number(r[hs[i]])));
      log("I can see", nums);
      try { await game.numberHandle(id, mySeat).then((h: string) => fhe.userDecrypt([{ handle: h, contractAddress: C }], kp.privateKey, kp.publicKey, sig.replace(/^0x/, ""), [C], me.address, now, 1)); log("!!! could read my own number"); } catch { log("  (my own number: access denied, as it should be)"); }
    }
    const last = full[full.length - 1];
    if (st === Status.Checking && last?.seat === mySeat && !did.has(`s${last.i}`)) { did.add(`s${last.i}`);
      const r = await fhe.publicDecrypt([last.answer, last.higher]);
      await (await game.settle(id, r.abiEncodedClearValues, r.decryptionProof, { gasLimit: GAS.settle })).wait().catch(() => log("  (someone settled first)"));
      did.add(`s${last.i}`);
    }
    const myLast = full.filter((q: any) => q.seat === mySeat).pop();
    if (st === Status.Playing && Number(t.turn) === mySeat && !did.has(`t${t.lastAction}`) && (!myLast || myLast.yes !== undefined)) {
      const cands = candidates(mySeat, full, nums);
      const hand = t.hand.map(Number);
      const best = bestQuestion(hand, mySeat, n, cands.length ? cands : ALL, nums);
      if (cands.length <= 2 || best.score < 0.15) { await (await game.guess(id, cands[0], { gasLimit: GAS.guess })).wait(); log(`I guess ${cands[0]} (${cands.length} left)`); }
      else { await (await game.ask(id, best.slot, best.arg, { gasLimit: GAS.ask })).wait(); log(`I ask card ${hand[best.slot]} arg ${best.arg} (${cands.length} left)`); }
      did.add(`t${t.lastAction}`);
    }
  }
  await sleep(2000);
}
process.exit(0);
