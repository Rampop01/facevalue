/** The rules in plain TS, shared by the app (your clue notebook) and the house bots (their brains). */
import { MAX_NUM, NEAR } from "./config";

export const CARD = { OVER: 0, BEAT: 1, CLOSE: 2, DECADE: 3, EVEN: 4, ENDS: 5, TRIPLE: 6, GUESS: 7 } as const;

export type Q = {
  i: number;
  seat: number;
  kind: number;
  arg: number;
  answer: string; // handle
  higher: string; // handle (guesses)
  yes?: boolean; // decrypted answer (guess: correct?)
  up?: boolean; // guess: number is higher than the guess
};

export const CARD_INFO: Record<number, { title: string; icon: string; color: string; pick: "number" | "seat" | "decade" | "digit" | null }> = {
  0: { title: "Over…?", icon: "📈", color: "#ff6b6b", pick: "number" },
  1: { title: "Beat a friend?", icon: "🥊", color: "#ffa94d", pick: "seat" },
  2: { title: "Close to a friend?", icon: "🧲", color: "#cc5de8", pick: "seat" },
  3: { title: "Which ten?", icon: "🔟", color: "#4dabf7", pick: "decade" },
  4: { title: "Even?", icon: "⚖️", color: "#51cf66", pick: null },
  5: { title: "Last digit?", icon: "🔚", color: "#ffd43b", pick: "digit" },
  6: { title: "3-times table?", icon: "✖️", color: "#20c997", pick: null },
};

export const decadeLabel = (a: number) => `${a * 10 + 1}–${a * 10 + 10}`;

/** The question as a sentence. `name(seat)` gives a player's display name. */
export function questionText(kind: number, arg: number, name: (s: number) => string) {
  const whose = (s: number) => (name(s).toLowerCase() === "you" ? "yours" : `${name(s)}'s`);
  switch (kind) {
    case CARD.OVER:
      return `Is my number over ${arg}?`;
    case CARD.BEAT:
      return `Is mine bigger than ${whose(arg)}?`;
    case CARD.CLOSE:
      return `Is mine within ${NEAR} of ${whose(arg)}?`;
    case CARD.DECADE:
      return `Is mine between ${decadeLabel(arg)}?`;
    case CARD.EVEN:
      return "Is my number even?";
    case CARD.ENDS:
      return `Does mine end in ${arg}?`;
    case CARD.TRIPLE:
      return "Is mine in the 3-times table?";
    default:
      return `Is it ${arg}?`;
  }
}

/** The rule each card asks about number n (others: numbers on the other foreheads). */
export function holds(kind: number, arg: number, n: number, others: Record<number, number>): boolean | undefined {
  switch (kind) {
    case CARD.OVER:
      return n > arg;
    case CARD.BEAT:
      return others[arg] === undefined ? undefined : n > others[arg];
    case CARD.CLOSE:
      return others[arg] === undefined ? undefined : Math.abs(n - others[arg]) <= NEAR;
    case CARD.DECADE:
      return n >= arg * 10 + 1 && n <= arg * 10 + 10;
    case CARD.EVEN:
      return n % 2 === 0;
    case CARD.ENDS:
      return n % 10 === arg;
    case CARD.TRIPLE:
      return n % 3 === 0;
  }
  return undefined;
}

export const ALL = Array.from({ length: MAX_NUM }, (_, i) => i + 1);

/**
 * Which numbers could be on `seat`'s forehead, from everything said at the table: its own questions and guesses,
 * and other players' "bigger than / close to <seat>" questions (you can see their numbers, so those answers
 * are clues about yours too).
 */
export function candidates(seat: number, qs: Q[], nums: Record<number, number>): number[] {
  let c = ALL;
  for (const q of qs) {
    if (q.yes === undefined) continue;
    if (q.seat === seat) {
      if (q.kind === CARD.GUESS) {
        if (q.yes) return [q.arg];
        c = c.filter((n) => n !== q.arg && (q.up === undefined || (q.up ? n > q.arg : n < q.arg)));
      } else {
        c = c.filter((n) => {
          const h = holds(q.kind, q.arg, n, nums);
          return h === undefined || h === q.yes;
        });
      }
    } else if ((q.kind === CARD.BEAT || q.kind === CARD.CLOSE) && q.arg === seat && nums[q.seat] !== undefined) {
      const x = nums[q.seat];
      c = c.filter((n) => (q.kind === CARD.BEAT ? x > n : Math.abs(x - n) <= NEAR) === q.yes);
    }
  }
  return c;
}

/** Was this question also a clue about `seat`? (someone compared their number to it) */
export const isClueFor = (q: Q, seat: number) => q.seat === seat || ((q.kind === CARD.BEAT || q.kind === CARD.CLOSE) && q.arg === seat && q.seat !== seat);

/** Every legal argument for a card, for the player in `seat` of `n` players. */
export function argsFor(kind: number, seat: number, n: number): number[] {
  const pick = CARD_INFO[kind]?.pick;
  if (pick === "number") return Array.from({ length: MAX_NUM - 1 }, (_, i) => i + 1);
  if (pick === "seat") return Array.from({ length: n }, (_, i) => i).filter((s) => s !== seat);
  if (pick === "decade") return [0, 1, 2, 3, 4];
  if (pick === "digit") return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return [0];
}

/** How well a question splits the remaining candidates: 1 = a perfect half/half, 0 = tells you nothing. */
export function splitScore(kind: number, arg: number, cands: number[], nums: Record<number, number>) {
  if (!cands.length) return 0;
  let yes = 0;
  for (const n of cands) if (holds(kind, arg, n, nums)) yes++;
  const p = yes / cands.length;
  return p === 0 || p === 1 ? 0 : 1 - Math.abs(0.5 - p) * 2;
}

/** The best (card slot, argument) for a hand, and its score. */
export function bestQuestion(hand: number[], seat: number, n: number, cands: number[], nums: Record<number, number>) {
  let best = { slot: 0, arg: argsFor(hand[0], seat, n)[0], score: -1 };
  hand.forEach((kind, slot) => {
    for (const arg of argsFor(kind, seat, n)) {
      const s = splitScore(kind, arg, cands, nums);
      if (s > best.score) best = { slot, arg, score: s };
    }
  });
  return best;
}
