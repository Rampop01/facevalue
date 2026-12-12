import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FaceValue, FaceValue__factory } from "../types";

const Status = { None: 0, Lobby: 1, Sticking: 2, Playing: 3, Checking: 4, Done: 5 };
const K = { OVER: 0, BEAT: 1, CLOSE: 2, DECADE: 3, EVEN: 4, ENDS: 5, TRIPLE: 6, GUESS: 7 };

/** The rule each card asks, in plain TS. */
function truth(kind: number, arg: number, n: number, nums: number[]) {
  switch (kind) {
    case K.OVER:
      return n > arg;
    case K.BEAT:
      return n > nums[arg];
    case K.CLOSE:
      return Math.abs(n - nums[arg]) <= 5;
    case K.DECADE:
      return n >= arg * 10 + 1 && n <= arg * 10 + 10;
    case K.EVEN:
      return n % 2 === 0;
    case K.ENDS:
      return n % 10 === arg;
    default:
      return n % 3 === 0;
  }
}

describe("Face Value", function () {
  let s: HardhatEthersSigner[];
  let game: FaceValue;
  let addr: string;

  before(async function () {
    s = (await ethers.getSigners()).slice(1, 7);
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("FaceValue")) as FaceValue__factory;
    game = (await factory.deploy()) as FaceValue;
    addr = await game.getAddress();
  });

  async function table(n: number) {
    await (await game.connect(s[0]).createTable(n, [])).wait();
    for (let i = 1; i < n; i++) await (await game.connect(s[i]).joinTable(1)).wait();
    expect((await game.getTable(1)).status).to.eq(Status.Sticking);
  }

  /** seat i sticks values[i] on seat i+1 */
  async function stickAll(values: number[], by = s) {
    for (let i = 0; i < values.length; i++) {
      const enc = await fhevm.createEncryptedInput(addr, by[i].address).add8(values[i]).encrypt();
      await (await game.connect(by[i]).stick(1, enc.handles[0], enc.inputProof)).wait();
    }
  }

  const read = (seat: number, who: HardhatEthersSigner) =>
    game.numberHandle(1, seat).then(async (h) => Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, addr, who)));

  async function onTurn() {
    const t = await game.getTable(1);
    return { seat: Number(t.turn), who: s.find((x) => x.address === t.players[Number(t.turn)])!, hand: t.hand.map(Number) };
  }

  async function settle() {
    const qs = await game.questions(1, 0);
    const q = qs[qs.length - 1];
    const r = await fhevm.publicDecrypt([q.answer, q.higher]);
    await (await game.settle(1, r.abiEncodedClearValues, r.decryptionProof)).wait();
    return { right: Boolean(r.clearValues[q.answer]), higher: Boolean(r.clearValues[q.higher]) };
  }

  it("everyone can read your number except you", async function () {
    await table(3);
    await stickAll([7, 42, 19]); // seat0 -> seat1 = 7, seat1 -> seat2 = 42, seat2 -> seat0 = 19
    const t = await game.getTable(1);
    expect(t.status).to.eq(Status.Playing);
    expect(await read(1, s[0])).to.eq(7);
    expect(await read(1, s[2])).to.eq(7);
    expect(await read(2, s[0])).to.eq(42);
    expect(await read(0, s[1])).to.eq(19);
    for (let i = 0; i < 3; i++) await expect(read(i, s[i])).to.be.rejected;
    await expect(read(0, s[5])).to.be.rejected; // outsiders neither
    expect(await game.stuckBy(1, 1)).to.eq(s[0].address);
    t.hand.forEach((k) => expect(Number(k)).to.be.lessThan(7));
    expect(new Set(t.hand.map(Number)).size).to.eq(3);
  });

  it("swaps an out-of-range number for a random 1-50, and rejects a second sticker", async function () {
    await table(2);
    const enc = await fhevm.createEncryptedInput(addr, s[0].address).add8(200).encrypt();
    await (await game.connect(s[0]).stick(1, enc.handles[0], enc.inputProof)).wait();
    const v = await read(1, s[0]);
    expect(v).to.be.within(1, 50);
    const again = await fhevm.createEncryptedInput(addr, s[0].address).add8(5).encrypt();
    await expect(game.connect(s[0]).stick(1, again.handles[0], again.inputProof)).to.be.revertedWithCustomError(game, "AlreadyStuck");
  });

  it("answers every card truthfully on the encrypted numbers", async function () {
    await table(3);
    const nums = [33, 8, 41]; // seat -> number
    await stickAll([nums[1], nums[2], nums[0]]);
    for (let round = 0; round < 24; round++) {
      const { seat, who, hand } = await onTurn();
      const slot = round % 3;
      const kind = hand[slot];
      const other = (seat + 1 + (round % 2)) % 3;
      const arg =
        kind === K.OVER ? 1 + ((round * 7) % 49) : kind === K.BEAT || kind === K.CLOSE ? other : kind === K.DECADE ? round % 5 : kind === K.ENDS ? nums[seat] % 10 === 0 ? 3 : round % 2 ? nums[seat] % 10 : (round * 3) % 10 : 0;
      await (await game.connect(who).ask(1, slot, arg)).wait();
      const qs = await game.questions(1, 0);
      const q = qs[qs.length - 1];
      expect(Number(q.seat)).to.eq(seat);
      const r = await fhevm.publicDecrypt([q.answer]);
      expect(Boolean(r.clearValues[q.answer]), `card ${kind} arg ${arg} on ${nums[seat]}`).to.eq(truth(kind, Number(q.arg), nums[seat], nums));
    }
    await expect(game.connect((await onTurn()).who).ask(1, 3, 0)).to.be.revertedWithCustomError(game, "BadArg");
  });

  it("a wrong guess costs a life and says higher/lower; a right guess wins", async function () {
    await table(2);
    await stickAll([30, 12]); // seat1 wears 30, seat0 wears 12
    await (await game.connect(s[0]).guess(1, 20)).wait();
    expect((await game.getTable(1)).status).to.eq(Status.Checking);
    await expect(game.connect(s[1]).guess(1, 5)).to.be.revertedWithCustomError(game, "WrongStatus");
    expect(await settle()).to.deep.eq({ right: false, higher: false });
    let t = await game.getTable(1);
    expect(t.lives.map(Number)).to.deep.eq([2, 3]);
    expect(Number(t.turn)).to.eq(1);
    await (await game.connect(s[1]).guess(1, 30)).wait();
    expect((await settle()).right).to.eq(true);
    t = await game.getTable(1);
    expect(t.status).to.eq(Status.Done);
    expect(t.winner).to.eq(s[1].address);
    const p1 = await game.players(s[1].address);
    const p0 = await game.players(s[0].address);
    expect(Number(p1.rating)).to.eq(1012);
    expect(Number(p0.rating)).to.eq(988);
    // showdown: all numbers are public now
    const h0 = await game.numberHandle(1, 0);
    const r = await fhevm.publicDecrypt([h0]);
    expect(Number(r.clearValues[h0])).to.eq(12);
  });

  it("three wrong guesses and you're out; last one standing wins", async function () {
    await table(2);
    await stickAll([10, 20]); // seat0 wears 20
    for (let i = 0; i < 3; i++) {
      await (await game.connect(s[0]).guess(1, 1)).wait();
      const r = await settle();
      expect(r.higher).to.eq(true);
      const t = await game.getTable(1);
      if (i < 2) {
        // seat1 asks something harmless
        await (await game.connect(s[1]).ask(1, 0, t.hand[0] === BigInt(K.BEAT) || t.hand[0] === BigInt(K.CLOSE) ? 0 : 1)).wait();
      }
    }
    const t = await game.getTable(1);
    expect(t.status).to.eq(Status.Done);
    expect(t.winner).to.eq(s[1].address);
  });

  it("the first right guess takes 1st place; the others play on for 2nd and 3rd", async function () {
    await table(3);
    await stickAll([11, 22, 33]); // seat1 wears 11, seat2 wears 22, seat0 wears 33
    await (await game.connect(s[0]).guess(1, 33)).wait();
    expect((await settle()).right).to.eq(true);
    let t = await game.getTable(1);
    expect(t.status).to.eq(Status.Playing); // the game goes on
    expect(t.places.map(Number)).to.deep.eq([1, 0, 0]);
    expect(t.winner).to.eq(s[0].address);
    expect(Number(t.turn)).to.eq(1);
    // seat1 guesses wrong, then seat2; the finished seat0 is skipped
    await (await game.connect(s[1]).guess(1, 50)).wait();
    expect(await settle()).to.deep.eq({ right: false, higher: false });
    t = await game.getTable(1);
    expect(Number(t.turn)).to.eq(2);
    await (await game.connect(s[2]).guess(1, 22)).wait();
    await settle();
    t = await game.getTable(1);
    expect(t.status).to.eq(Status.Done);
    expect(t.places.map(Number)).to.deep.eq([1, 3, 2]); // seat2 read theirs next; seat1 was left
    const r = await Promise.all([0, 1, 2].map((i) => game.players(s[i].address).then((p) => Number(p.rating))));
    expect(r[0]).to.be.greaterThan(r[1]);
    expect(r[2]).to.be.greaterThan(r[1]);
    expect(r[0] + r[1] + r[2]).to.eq(3000);
    expect(Number((await game.players(s[0].address)).wins)).to.eq(1);
    // everyone's number is public at the end
    const h = await game.numberHandle(1, 1);
    expect(Number((await fhevm.publicDecrypt([h])).clearValues[h])).to.eq(11);
  });

  it("random numbers after the sticking timeout; stalling costs a life", async function () {
    await table(3);
    await expect(game.autoStick(1)).to.be.revertedWithCustomError(game, "TooEarly");
    await stickAll([25]);
    await time.increase(91);
    await (await game.connect(s[5]).autoStick(1)).wait();
    let t = await game.getTable(1);
    expect(t.status).to.eq(Status.Playing);
    expect(await game.stuckBy(1, 2)).to.eq(ethers.ZeroAddress);
    expect(await read(2, s[0])).to.be.within(1, 50);
    expect(await read(1, s[2])).to.eq(25);
    await expect(game.timeout(1)).to.be.revertedWithCustomError(game, "TooEarly");
    await time.increase(121);
    await (await game.timeout(1)).wait();
    t = await game.getTable(1);
    expect(t.lives.map(Number)).to.deep.eq([2, 3, 3]);
    expect(Number(t.turn)).to.eq(1);
  });

  it("plays through a game key; the key cannot read its owner's number", async function () {
    const key = ethers.Wallet.createRandom().connect(ethers.provider);
    await (await game.connect(s[0]).register("Ada", key.address, { value: ethers.parseEther("1") })).wait();
    expect((await game.players(s[0].address)).name).to.eq("Ada");
    await (await game.connect(key).createTable(2, [s[1].address])).wait();
    await expect(game.connect(s[2]).joinTable(1)).to.be.revertedWithCustomError(game, "NotAPlayer");
    await (await game.connect(s[1]).joinTable(1)).wait();
    const t = await game.getTable(1);
    expect(t.players[0]).to.eq(s[0].address);
    const enc = await fhevm.createEncryptedInput(addr, key.address).add8(9).encrypt();
    await (await game.connect(key).stick(1, enc.handles[0], enc.inputProof)).wait();
    const enc2 = await fhevm.createEncryptedInput(addr, s[1].address).add8(44).encrypt();
    await (await game.connect(s[1]).stick(1, enc2.handles[0], enc2.inputProof)).wait();
    expect(await read(1, key as unknown as HardhatEthersSigner)).to.eq(9);
    await expect(read(0, key as unknown as HardhatEthersSigner)).to.be.rejected;
    await (await game.connect(key).guess(1, 44)).wait();
    expect((await settle()).right).to.eq(true);
    expect((await game.getTable(1)).winner).to.eq(s[0].address);
    await expect(game.connect(key).react(1, 2)).to.emit(game, "Reacted").withArgs(1, 0, 2);
  });
});
