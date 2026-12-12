import { useEffect, useMemo, useRef, useState } from "react";
import { BOTS, EMOJI, GAS, MAX_NUM, START_LIVES, STICK_TIMEOUT, Status, TURN_TIMEOUT, botOf, colorOf } from "./config";
import { type Reaction, type TableView, friendlyError, getProfile, getTable, questions, reactions, readGame, readProvider, same, short } from "./chain";
import { encrypt8, isSet, publicDecrypt, userDecrypt } from "./fhe";
import { ALL, CARD, CARD_INFO, type Q, argsFor, candidates, decadeLabel, isClueFor, questionText } from "./logic";
import { type Session, createdId } from "./App";
import Stage, { type Mood, type StageCard, type StagePlayer } from "./Stage";
import { Avatar, Confetti, Dots, Name, type Toast } from "./ui";
import { botSay, lines, say, sfx } from "./sfx";

export const MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉", 4: "🏅", 5: "🫠" };
export const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

type Props = { id: number; session: Session | null; connect: () => void; setToast: (t: Toast) => void };

export default function TableScreen({ id, session, connect, setToast }: Props) {
  const me = session?.me ?? "";
  const [t, setT] = useState<TableView | null>(null);
  const [qs, setQs] = useState<Q[]>([]);
  const [ans, setAns] = useState<Record<string, number>>({}); // handle -> decrypted public value
  const [nums, setNums] = useState<Record<number, number>>({}); // seat -> number I can see
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [now, setNow] = useState(Date.now() / 1000);
  const [reacts, setReacts] = useState<Record<number, { emoji: string; key: string }>>({});
  const [moods, setMoods] = useState<Record<number, { mood: Mood; key: number }>>({});
  const [slaps, setSlaps] = useState<Record<number, number>>({});
  const [bubbles, setBubbles] = useState<Record<number, string>>({});
  const reactFrom = useRef(0);
  const seenReact = useRef(new Set<string>());
  const prev = useRef<{ t: TableView | null; qs: number; answered: Set<number>; boot: boolean }>({ t: null, qs: 0, answered: new Set(), boot: true });
  const helping = useRef("");
  const pre = useRef<{ v: number; p: Promise<{ handle: string; proof: string }> } | null>(null);
  const localStick = useRef(-1); // seat I just slapped a note on (before the chain confirms)
  const [myNote, setMyNote] = useState<{ seat: number; v: number } | null>(null);
  const [splash, setSplash] = useState(0); // "YOUR TURN!" slams onto the stage
  const [sent, setSent] = useState<{ kind: number; arg: number; qn: number } | null>(null); // my question, before the block confirms it

  const seat = t ? t.players.findIndex((p) => same(p, me)) : -1;
  const playing = seat >= 0;
  const nameOf = (s: number) => (s === seat ? "you" : names[s] || (t ? short(t.players[s]) : "?"));

  // ───────── polling ─────────
  useEffect(() => {
    let alive = true;
    let qn = 0;
    let inFlight = false;
    const tick = async () => {
      if (inFlight) return; // a slow read must not overlap the next one, or questions get added twice
      inFlight = true;
      try {
        const tv = await getTable(id);
        const fresh = tv.status >= Status.Playing ? await questions(id, qn) : [];
        if (!alive) return;
        // one render for both, so the first load doesn't replay history
        setT(tv);
        if (fresh.length) {
          qn += fresh.length;
          setQs((q) => {
            const have = new Set(q.map((x) => x.i));
            return [...q, ...fresh.filter((x) => !have.has(x.i))];
          });
        }
        if (tv.status >= Status.Sticking) {
          const r = await reactions(id, reactFrom.current || (await readProvider.getBlockNumber()) - 30);
          reactFrom.current = r.next;
          const neu = r.list.filter((x) => !seenReact.current.has(x.key));
          neu.forEach((x) => seenReact.current.add(x.key));
          if (neu.length && alive) showReactions(neu);
        }
      } catch (e) {
        console.warn(e);
      } finally {
        inFlight = false;
      }
    };
    tick();
    const h = setInterval(tick, 1000);
    const c = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => {
      alive = false;
      clearInterval(h);
      clearInterval(c);
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const showReactions = (list: Reaction[]) => {
    for (const r of list) {
      setReacts((x) => ({ ...x, [r.seat]: { emoji: EMOJI[r.emoji] ?? "👀", key: r.key } }));
      if (EMOJI[r.emoji] === "😂") setMood(r.seat, "laugh");
    }
  };

  // names
  const playersKey = t?.players.join(",") ?? "";
  useEffect(() => {
    if (!t) return;
    Promise.all(t.players.map((p) => (botOf(p) ? Promise.resolve(botOf(p)!.name) : getProfile(p).then((x) => x.name || short(p)).catch(() => short(p))))).then(setNames);
  }, [playersKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // the numbers on everyone else's forehead (decrypted with my game key: the chain allows it for everyone but the wearer)
  const stuckKey = `${t?.stuck}:${t?.status}`;
  useEffect(() => {
    if (!t || !session || seat < 0 || t.status < Status.Sticking) return;
    let stop = false;
    (async () => {
      const seats = t.players.map((_, s) => s).filter((s) => s !== seat && t.stuck & (1 << s) && nums[s] === undefined);
      if (!seats.length) return;
      const hs = await Promise.all(seats.map((s) => readGame.numberHandle(id, s).then(String)));
      for (let k = 0; k < 4 && !stop; k++) {
        try {
          const r = await userDecrypt(session.key, hs);
          const out: Record<number, number> = {};
          seats.forEach((s, i) => r[hs[i].toLowerCase()] !== undefined && (out[s] = r[hs[i].toLowerCase()]));
          setNums((n) => ({ ...n, ...out }));
          return;
        } catch (e) {
          console.warn("decrypt numbers", e);
          await new Promise((r) => setTimeout(r, 2500));
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [stuckKey, seat, session?.key.address]); // eslint-disable-line react-hooks/exhaustive-deps

  // public answers (YES/NO, guesses) and the final reveal
  const pendingKey = qs.filter((q) => ans[q.answer.toLowerCase()] === undefined).map((q) => q.i).join(",");
  useEffect(() => {
    const want = qs.filter((q) => ans[q.answer.toLowerCase()] === undefined);
    if (!want.length) return;
    let stop = false;
    const go = async () => {
      // keep trying until the relayer opens it: giving up would leave the table stuck on "checking"
      for (let k = 0; !stop; k++) {
        try {
          const hs = want.flatMap((q) => (q.kind === CARD.GUESS ? [q.answer, q.higher] : [q.answer]));
          const r = await publicDecrypt(hs);
          if (!stop) setAns((a) => ({ ...a, ...r.values }));
          return;
        } catch {
          await new Promise((r) => setTimeout(r, Math.min(1200 + k * 300, 3000)));
        }
      }
    };
    go();
    return () => {
      stop = true;
    };
  }, [pendingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // when someone is out or the game is over, their number becomes public: show it (including mine)
  const revealKey = `${t?.status}:${t?.lives.join(",")}:${t?.places.join(",")}`;
  const [revealed, setRevealed] = useState<Record<number, number>>({});
  useEffect(() => {
    if (!t) return;
    const seats = t.players.map((_, s) => s).filter((s) => (t.status === Status.Done || t.lives[s] === 0 || t.places[s] > 0) && revealed[s] === undefined);
    if (!seats.length) return;
    let stop = false;
    (async () => {
      const hs = await Promise.all(seats.map((s) => readGame.numberHandle(id, s).then(String)));
      for (let k = 0; !stop; k++) {
        try {
          const r = await publicDecrypt(hs);
          const out: Record<number, number> = {};
          seats.forEach((s, i) => (out[s] = r.values[hs[i].toLowerCase()]));
          if (!stop) setRevealed((x) => ({ ...x, ...out }));
          return;
        } catch {
          await new Promise((r) => setTimeout(r, Math.min(2000 + k * 500, 6000)));
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [revealKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const full: Q[] = useMemo(
    () =>
      qs.map((q) => {
        const a = ans[q.answer.toLowerCase()];
        const u = isSet(q.higher) ? ans[q.higher.toLowerCase()] : undefined;
        return { ...q, yes: a === undefined ? undefined : !!a, up: u === undefined ? undefined : !!u };
      }),
    [qs, ans],
  );
  const known = useMemo(() => ({ ...nums, ...revealed }), [nums, revealed]);
  const myCands = useMemo(() => (seat >= 0 ? candidates(seat, full, known) : ALL), [seat, full, known]);

  // the browser tab says so too, in case they're looking elsewhere
  const myTurnNow = !!t && seat >= 0 && t.status === Status.Playing && t.turn === seat;
  useEffect(() => {
    if (!myTurnNow) return;
    const base = document.title;
    let k = 0;
    const h = setInterval(() => (document.title = document.hidden && k++ % 2 === 0 ? "🟡 YOUR TURN — Face Value" : base), 1000);
    document.title = "🟡 YOUR TURN — Face Value";
    return () => {
      clearInterval(h);
      document.title = base;
    };
  }, [myTurnNow]);

  // on my turn, someone else's answered question leaves the stage after a moment, so the stage is mine
  const [cleared, setCleared] = useState(-1);
  const lastQ = full[full.length - 1];
  const toClear =
    t && seat >= 0 && t.status === Status.Playing && t.turn === seat && lastQ && lastQ.seat !== seat && lastQ.kind !== CARD.GUESS && lastQ.yes !== undefined ? lastQ.i : -1;
  useEffect(() => {
    if (toClear < 0) return;
    const h = setTimeout(() => setCleared(toClear), 3500);
    return () => clearTimeout(h);
  }, [toClear]);

  const setMood = (s: number, mood: Mood) => setMoods((m) => ({ ...m, [s]: { mood, key: Date.now() + Math.random() } }));
  const bubble = (s: number, text: string, ms = 3500) => {
    setBubbles((b) => ({ ...b, [s]: text }));
    setTimeout(() => setBubbles((b) => (b[s] === text ? { ...b, [s]: "" } : b)), ms);
  };
  const speakFor = (s: number, kind: string) => {
    const b = t && botOf(t.players[s]);
    if (!b) return "";
    const line = botSay(b.name, kind);
    if (line) say(line, b.name);
    return line;
  };

  // ───────── what just happened? sounds, voices, faces ─────────
  useEffect(() => {
    if (!t) return;
    const p = prev.current;
    const was = p.t;
    if (p.boot) {
      // first load: don't replay history
      p.boot = false;
      p.t = t;
      p.qs = qs.length;
      full.forEach((q) => p.answered.add(q.i));
      return;
    }
    if (was) {
      if (was.status === Status.Lobby && t.status === Status.Sticking) {
        sfx.start();
        say(lines.stick());
      }
      // new notes on foreheads
      for (let s = 0; s < t.players.length; s++) {
        if (t.stuck & (1 << s) && !(was.stuck & (1 << s))) {
          if (s === localStick.current) continue; // already slapped on locally
          setSlaps((x) => ({ ...x, [s]: Date.now() }));
          setTimeout(() => sfx.slap(), 250);
          setMood(s, s === seat ? "shock" : "laugh");
          const by = (s - 1 + t.players.length) % t.players.length;
          if (by !== seat) speakFor(by, "stick");
        }
      }
      if (was.status === Status.Sticking && t.status === Status.Playing) setTimeout(() => say(lines.start()), 900);
      if (t.status === Status.Playing && (was.turn !== t.turn || was.status !== Status.Playing) && t.turn === seat) {
        setSplash(Date.now());
        setTimeout(() => {
          sfx.select();
          say(lines.you());
        }, 300);
      }
      // a player lost a life
      t.lives.forEach((l, s) => {
        if (l < (was.lives[s] ?? l)) {
          sfx.heart();
          if (l === 0) {
            setMood(s, "sad");
            say(lines.out(s === seat ? "You are" : nameOf(s)));
          }
        }
      });
      if (was.status !== Status.Done && t.status === Status.Done) {
        const w = t.players.findIndex((x) => same(x, t.winner));
        setMood(w, "win");
        t.players.forEach((_, s) => s !== w && setMood(s, "sad"));
      }
    }
    // new questions
    for (const q of full.slice(p.qs)) {
      sfx.card();
      const text = q.kind === CARD.GUESS ? `Is it ${q.arg}?!` : questionText(q.kind, q.arg, (s) => (s === q.seat ? "my" : nameOf(s)));
      bubble(q.seat, text, 5000);
      setMood(q.seat, "talk");
      if (q.kind === CARD.GUESS) {
        sfx.drumroll(2.2);
        if (!speakFor(q.seat, "guess")) say(`${q.seat === seat ? "You guess" : nameOf(q.seat) + " guesses"} ${q.arg}!`);
        t.players.forEach((_, s) => s !== q.seat && setMood(s, "think"));
      } else if (!speakFor(q.seat, "ask")) say(questionText(q.kind, q.arg, (s) => (s === q.seat ? "my" : nameOf(s))).replace("my number", q.seat === seat ? "your number" : nameOf(q.seat) + "'s number"));
    }
    p.qs = full.length;
    // answers that just arrived
    for (const q of full) {
      if (q.yes === undefined || p.answered.has(q.i)) continue;
      if (q.kind === CARD.GUESS && q.up === undefined && !q.yes) continue;
      p.answered.add(q.i);
      const others = t.players.map((_, s) => s).filter((s) => s !== q.seat);
      setTimeout(
        () => {
          if (q.kind === CARD.GUESS) {
            if (q.yes) {
              sfx.victory();
              setMood(q.seat, "win");
              others.forEach((s) => setMood(s, "shock"));
              // places from the top go to right guesses, in order
              const place = full.filter((x) => x.kind === CARD.GUESS && x.yes && x.i <= q.i).length;
              const active = t.players.filter((_, s) => t.lives[s] > 0 && !t.places[s] && s !== q.seat).length;
              const more = active >= 2;
              if (t.players.length > 2) say(lines.place(q.seat === seat ? "You" : nameOf(q.seat), place, more));
              else say(lines.right(q.seat === seat ? "You" : nameOf(q.seat)));
            } else {
              sfx.buzz();
              setMood(q.seat, "shock");
              others.forEach((s) => setMood(s, "laugh"));
              setTimeout(() => sfx.laugh(), 300);
              say(lines.wrong(q.seat === seat ? "you" : nameOf(q.seat), !!q.up));
              const laugher = others.find((s) => botOf(t.players[s]));
              if (laugher !== undefined) setTimeout(() => speakFor(laugher, "laugh"), 1800);
              speakFor(q.seat, "wrong");
            }
          } else {
            (q.yes ? sfx.ding : sfx.buzz)();
            say(q.yes ? lines.yes() : lines.no());
            others.forEach((s) => setMood(s, q.yes ? "yes" : "no"));
            setMood(q.seat, q.yes ? "laugh" : "think");
            // eavesdropping: was that a clue about me too?
            if (seat >= 0 && q.seat !== seat && isClueFor(q, seat)) setTimeout(() => bubble(seat, "👂 That's a clue about mine too!", 3500), 900);
          }
        },
        q.kind === CARD.GUESS ? 2200 : 300,
      );
    }
    p.t = t;
  }, [t, full]); // eslint-disable-line react-hooks/exhaustive-deps

  // ───────── keep the table moving: anyone seated may settle guesses and fill empty foreheads ─────────
  useEffect(() => {
    if (!t || !session || seat < 0 || busy) return;
    const stalled = now - t.lastAction;
    const last = full[full.length - 1];
    if (t.status === Status.Checking && last && last.kind === CARD.GUESS && (last.seat === seat || stalled > 8)) {
      const k = `settle:${last.i}`;
      if (helping.current === k) return;
      helping.current = k;
      (async () => {
        try {
          const r = await publicDecrypt([last.answer, last.higher]);
          if ((await getTable(id)).status !== Status.Checking) return;
          await (await session.game.settle(id, r.abi, r.proof, { gasLimit: GAS.settle })).wait();
        } catch (e) {
          console.warn("settle", e);
        } finally {
          setTimeout(() => helping.current === k && (helping.current = ""), 6000);
        }
      })();
    }
    if (t.status === Status.Sticking && stalled > STICK_TIMEOUT + 4) {
      const k = `auto:${t.lastAction}`;
      if (helping.current === k) return;
      helping.current = k;
      session.game
        .autoStick(id, { gasLimit: GAS.autoStick })
        .then((tx: { wait: () => Promise<unknown> }) => tx.wait())
        .catch((e: unknown) => console.warn("autoStick", e));
    }
  }, [t, now]); // eslint-disable-line react-hooks/exhaustive-deps

  // ───────── actions ─────────
  const run = async (label: string, f: () => Promise<void>) => {
    if (!session) return connect();
    setBusy(label);
    try {
      await f();
    } catch (e) {
      setToast({ kind: "error", text: friendlyError(e) });
    } finally {
      setBusy("");
    }
  };
  const join = () => run("Taking a seat…", async () => void (await (await session!.game.joinTable(id, { gasLimit: GAS.join })).wait()));
  const start = () => run("Handing out sticky notes…", async () => void (await (await session!.game.start(id, { gasLimit: GAS.start })).wait()));
  const invite = (a: string) => run("Calling a house player…", async () => void (await (await session!.game.invite(id, a, { gasLimit: GAS.invite })).wait()));
  // encrypt as soon as a number is tapped, so it's usually ready by the time "slap" is pressed
  const preEncrypt = (v: number) => {
    if (!session || pre.current?.v === v) return;
    const p = encrypt8(session.key.address, v);
    p.catch(() => (pre.current = null));
    pre.current = { v, p };
  };
  const stick = (v: number) => {
    if (!t || seat < 0) return;
    const target = (seat + 1) % t.players.length;
    // slap it on right away; the chain catches up in the background
    localStick.current = target;
    setMyNote({ seat: target, v });
    setSlaps((x) => ({ ...x, [target]: Date.now() }));
    setTimeout(() => sfx.slap(), 250);
    setMood(target, "shock");
    return run("🔐 Locking your number (encrypting in your browser)…", async () => {
      try {
        const enc = await (pre.current?.v === v ? pre.current.p : encrypt8(session!.key.address, v));
        setBusy("📮 Sending the locked number to the chain…");
        await (await session!.game.stick(id, enc.handle, enc.proof, { gasLimit: GAS.stick })).wait();
      } catch (e) {
        localStick.current = -1;
        setMyNote(null);
        throw e;
      }
    });
  };
  const ask = (slot: number, arg: number) =>
    run("🎤 Asking the chain…", async () => {
      sfx.card();
      // a lagging node can show an old hand for a moment: make sure the card is really the one on screen
      const fresh = await getTable(id);
      if (fresh.turn !== seat || fresh.hand[slot] !== t!.hand[slot]) throw new Error("Your cards just changed — pick again.");
      const tx = await session!.game.ask(id, slot, arg, { gasLimit: GAS.ask });
      setSent({ kind: t!.hand[slot], arg, qn: qs.length }); // up on the stage now, not a block later
      setBusy("📮 Sent — the chain is answering…");
      try {
        await tx.wait();
      } catch (e) {
        setSent(null);
        throw e;
      }
    });
  const guess = (g: number) =>
    run("🎯 Locking in your guess…", async () => {
      await (await session!.game.guess(id, g, { gasLimit: GAS.guess })).wait();
    });
  const react = (k: number) => {
    if (!session || seat < 0) return;
    sfx.click();
    setReacts((x) => ({ ...x, [seat]: { emoji: EMOJI[k], key: `local-${Date.now()}` } }));
    session.game.react(id, k, { gasLimit: GAS.react }).catch(() => {});
  };
  const timeout = () => run("Waking them up…", async () => void (await (await session!.game.timeout(id, { gasLimit: GAS.timeout })).wait()));

  if (!t) return <p className="panel center busy">Opening table #{id}…</p>;
  if (t.status === Status.None) return <p className="panel">Table #{id} doesn't exist.</p>;

  if (t.status === Status.Lobby) return <Lobby t={t} me={me} session={session} busy={busy} connect={connect} join={join} start={start} invite={invite} setToast={setToast} />;

  // ───────── the stage ─────────
  const n = t.players.length;
  const last = full[full.length - 1];
  const sending = sent && full.length === sent.qn ? sent : null;
  const card: StageCard = sending
    ? { key: `sent-${sending.qn}`, text: `You: ${questionText(sending.kind, sending.arg, (s) => (s === seat ? "my" : nameOf(s)))}`, color: CARD_INFO[sending.kind].color, icon: CARD_INFO[sending.kind].icon }
    : last
    ? {
        key: last.i,
        text: last.kind === CARD.GUESS ? `${nameOf(last.seat) === "you" ? "You guess" : nameOf(last.seat) + " guesses"}: is it ${last.arg}?` : `${last.seat === seat ? "You" : nameOf(last.seat)}: ${questionText(last.kind, last.arg, (s) => (s === last.seat ? "my" : nameOf(s)))}`,
        color: last.kind === CARD.GUESS ? "#e64980" : CARD_INFO[last.kind].color,
        icon: last.kind === CARD.GUESS ? "🎯" : CARD_INFO[last.kind].icon,
        result:
          last.yes === undefined
            ? undefined
            : last.kind === CARD.GUESS
              ? last.yes
                ? "right"
                : last.up === undefined
                  ? undefined
                  : "wrong"
              : last.yes
                ? "yes"
                : "no",
        resultText: last.kind === CARD.GUESS && last.yes === false && last.up !== undefined ? (last.up ? "HIGHER ⬆" : "LOWER ⬇") : undefined,
      }
    : null;

  const stagePlayers: StagePlayer[] = t.players.map((p, s) => {
    const b = botOf(p);
    const mine = s === seat;
    const local = t.status === Status.Sticking && myNote?.seat === s;
    const stuck = !!(t.stuck & (1 << s)) || local;
    const shown = revealed[s] ?? (s === seat ? undefined : (nums[s] ?? (local ? myNote!.v : undefined)));
    return {
      key: p,
      name: names[s] || short(p),
      color: colorOf(p),
      hat: b?.hat ?? "none",
      skin: b?.skin,
      note: !stuck ? "" : shown !== undefined ? String(shown) : mine || seat < 0 ? "?" : "…",
      me: mine && shown === undefined,
      lives: t.lives[s],
      place: n > 2 ? t.places[s] || undefined : undefined,
      crown: t.status === Status.Done && same(p, t.winner),
      maxLives: START_LIVES,
      mood: moods[s]?.mood ?? "idle",
      moodKey: moods[s]?.key,
      onTurn: (t.status === Status.Playing || t.status === Status.Checking) && t.turn === s,
      out: t.lives[s] === 0,
      bubble: bubbles[s] || undefined,
      emoji: reacts[s]?.emoji,
      emojiKey: reacts[s]?.key,
      noteSlap: slaps[s],
    };
  });

  const myTurn = playing && t.status === Status.Playing && t.turn === seat;
  const timeLeft = Math.max(0, Math.ceil(t.lastAction + (t.status === Status.Sticking ? STICK_TIMEOUT : TURN_TIMEOUT) - now));
  const target = playing ? (seat + 1) % n : -1;
  const iStuck = playing && (!!(t.stuck & (1 << target)) || myNote?.seat === target);
  const focus = t.status === Status.Sticking ? (playing && !iStuck ? target : null) : t.status === Status.Done ? t.players.findIndex((x) => same(x, t.winner)) : t.turn;

  let banner = "";
  if (t.status === Status.Sticking) banner = !playing ? "Everyone is sticking secret numbers on each other…" : iStuck ? "Waiting for the others to stick their numbers…" : `Stick a secret number on ${nameOf(target)}'s forehead 😈`;
  else if (t.status === Status.Playing) {
    const pending = last && last.kind !== CARD.GUESS && last.yes === undefined;
    banner = myTurn
      ? pending
        ? `Your turn! (${nameOf(last.seat)}'s answer is still unlocking…)`
        : "Your turn! Play a card — or guess your number"
      : pending
        ? `🔐 The chain is checking ${last.seat === seat ? "your" : nameOf(last.seat) + "'s"} locked number…`
        : `${nameOf(t.turn)} is thinking…`;
  }
  else if (t.status === Status.Checking) banner = "🥁 Checking the guess on the encrypted number…";
  const bannerTag =
    t.status === Status.Sticking
      ? "Stick it"
      : t.status === Status.Checking
        ? "The guess"
        : myTurn
          ? "Your turn"
          : banner.startsWith("🔐")
            ? "FHE check"
            : "On air";

  return (
    <main className={`game ${myTurn ? "mine " : ""}${(t.status === Status.Sticking && playing && !iStuck) || myTurn ? "has-panel" : "watching"}`}>
      <div className={`stage-wrap ${myTurn ? "my-turn" : ""}`}>
        <Stage players={stagePlayers} focus={focus ?? null} card={t.status === Status.Sticking || (toClear >= 0 && cleared === toClear) ? null : card} />
        <span className="onair">
          <i /> LIVE
        </span>
        <span className="tv-channel">Table #{t.id}</span>
        {banner && (
          <div className={`banner ${myTurn ? "mine" : ""}`}>
            <span className="banner-tag">{bannerTag}</span>
            <span className="banner-text">{banner}</span>
            {(t.status === Status.Playing || t.status === Status.Sticking) && <span className={`clock ${timeLeft < 20 ? "low" : ""}`}>⏱ {timeLeft}s</span>}
          </div>
        )}
        {myTurn && splash > 0 && <TurnSplash key={splash} />}
        {busy && (
          <div className="busy-pill">
            <span className="spinner" />
            {busy}
          </div>
        )}
        {playing && t.status !== Status.Done && (
          <div className="react-bar">
            {EMOJI.map((e, k) => (
              <button key={k} onClick={() => react(k)} title="React">
                {e}
              </button>
            ))}
          </div>
        )}
        {t.status === Status.Done && <EndOverlay t={t} me={me} session={session} revealed={revealed} seat={seat} names={names} setToast={setToast} />}
      </div>

      <div className="hud">
        {t.status === Status.Sticking && playing && !iStuck && <StickPanel target={nameOf(target)} busy={busy} onStick={stick} onPick={preEncrypt} />}
        {myTurn && <TurnPanel t={t} seat={seat} nums={known} cands={myCands} nameOf={nameOf} busy={busy} onAsk={ask} onGuess={guess} />}
        {playing && t.places[seat] > 0 && t.lives[seat] > 0 && t.status !== Status.Done && (
          <div className="panel finished-panel">
            <h3>
              {MEDAL[t.places[seat]]} You read your forehead — {ordinal(t.places[seat])} place!
            </h3>
            <p className="dim">The others are still playing for the next places. Watch them squirm, and throw some reactions 👉</p>
          </div>
        )}
        {playing && t.lives[seat] === 0 && t.status !== Status.Done && (
          <div className="panel finished-panel">
            <h3>💀 You're out — {ordinal(t.places[seat])} place.</h3>
            <p className="dim">Your forehead said {revealed[seat] ?? "…"}. Stick around and laugh at the others.</p>
          </div>
        )}
        {!playing && t.status !== Status.Done && (
          <div className="panel">
            <p>You're watching. Everyone's numbers are hidden from you — you're not at this table.</p>
            {!session && (
              <button className="btn" onClick={connect}>
                Connect
              </button>
            )}
          </div>
        )}
        {playing && t.status === Status.Playing && !myTurn && timeLeft === 0 && (
          <button className="btn ghost" onClick={timeout} disabled={!!busy}>
            ⏰ {nameOf(t.turn)} is asleep — skip them (they lose a ❤️)
          </button>
        )}
        {playing && t.status >= Status.Playing && <Notebook seat={seat} t={t} qs={full} cands={myCands} nums={known} nameOf={nameOf} revealedMine={revealed[seat]} />}
        {!playing && t.status >= Status.Playing && <Feed qs={full} nameOf={nameOf} />}
      </div>
    </main>
  );
}

// ───────────────────────── lobby ─────────────────────────

function Lobby(props: { t: TableView; me: string; session: Session | null; busy: string; connect: () => void; join: () => void; start: () => void; invite: (a: string) => void; setToast: (t: Toast) => void }) {
  const { t, me, session, busy, connect, join, start, invite, setToast } = props;
  const share = `${location.origin}${location.pathname}#/t/${t.id}`;
  const isHost = same(t.host, me);
  const playing = t.players.some((p) => same(p, me));
  const canJoin = !playing && t.players.length < t.seats;
  const freeBots = BOTS.filter((b) => !t.players.some((p) => same(p, b.address)));
  return (
    <main className="panel lobby">
      <h2>Table #{t.id}</h2>
      <div className="lobby-seats">
        {Array.from({ length: t.seats }, (_, i) => (
          <div key={i} className={`lobby-seat ${t.players[i] ? "taken" : ""}`}>
            {t.players[i] ? (
              <>
                <Avatar addr={t.players[i]} size={52} />
                <b>
                  <Name addr={t.players[i]} me={me} />
                </b>
              </>
            ) : (
              <>
                <span className="avatar empty">?</span>
                <span className="dim">
                  waiting <Dots />
                </span>
              </>
            )}
          </div>
        ))}
      </div>
      {isHost && !t.inviteOnly && (
        <>
          <p>Send this link to your friends:</p>
          <div className="share">
            <input readOnly value={share} onFocus={(e) => e.target.select()} />
            <button className="btn ghost" onClick={() => (navigator.clipboard.writeText(share), setToast({ kind: "info", text: "Link copied. Go get your friends." }))}>
              Copy
            </button>
          </div>
        </>
      )}
      {isHost && freeBots.length > 0 && t.players.length < t.seats && (
        <div className="actions">
          {freeBots.map((b) => (
            <button key={b.address} className="btn ghost small" disabled={!!busy} onClick={() => invite(b.address)} title={b.style}>
              + {b.emoji} {b.name}
            </button>
          ))}
        </div>
      )}
      {t.inviteOnly && isHost && (
        <p className="dim">
          The house players are walking on stage <Dots />
        </p>
      )}
      <div className="actions">
        {canJoin && (
          <button className="btn big" onClick={session ? join : connect} disabled={!!busy}>
            {session ? "🪑 Take a seat" : "Connect to join"}
          </button>
        )}
        {isHost && t.players.length >= 2 && t.players.length < t.seats && (
          <button className="btn" onClick={start} disabled={!!busy}>
            Start with {t.players.length} players
          </button>
        )}
      </div>
      <p className="dim">The game starts when every seat is taken{isHost ? " — or when you hit start" : ""}.</p>
      {busy && <p className="busy">{busy}</p>}
    </main>
  );
}

// ───────────────────────── sticking a number on your neighbour ─────────────────────────

function StickPanel({ target, busy, onStick, onPick }: { target: string; busy: string; onStick: (v: number) => void; onPick: (v: number) => void }) {
  const [v, set] = useState<number | null>(null);
  const setV = (k: number) => {
    set(k);
    onPick(k);
  };
  const funny = [1, 7, 13, 21, 42, 50];
  return (
    <div className="panel desk stick-panel">
      <span className="desk-tag">Your move</span>
      <h3>
        ✍️ Write a number for <b>{target}</b>
      </h3>
      <p className="dim">
        1 to {MAX_NUM}. It's encrypted in your browser before it leaves — {target} will never see it, everyone else will. Make it hard. Make it funny.
      </p>
      <div className="num-grid">
        {ALL.map((k) => (
          <button key={k} className={`num ${v === k ? "on" : ""} ${funny.includes(k) ? "spicy" : ""}`} onClick={() => (sfx.tile(k % 8), setV(k))}>
            {k}
          </button>
        ))}
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={() => setV(1 + Math.floor(Math.random() * MAX_NUM))} disabled={!!busy}>
          🎲 Random
        </button>
        <button className="btn big" disabled={!v || !!busy} onClick={() => v && onStick(v)}>
          {busy ? busy : v ? `👋 Slap ${v} on their forehead` : "Pick a number"}
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── your turn: three cards, or a guess ─────────────────────────

function TurnPanel(props: {
  t: TableView;
  seat: number;
  nums: Record<number, number>;
  cands: number[];
  nameOf: (s: number) => string;
  busy: string;
  onAsk: (slot: number, arg: number) => void;
  onGuess: (g: number) => void;
}) {
  const { t, seat, nums, cands, nameOf, busy, onAsk, onGuess } = props;
  const [slot, setSlot] = useState<number | null>(null);
  const [arg, setArg] = useState<number | null>(null);
  const [mode, setMode] = useState<"ask" | "guess">("ask");
  const [g, setG] = useState<number | null>(null);
  const n = t.players.length;
  useEffect(() => {
    setSlot(null);
    setArg(null);
    setG(null);
    setMode("ask");
  }, [t.lastAction]);
  const kind = slot === null ? -1 : t.hand[slot];
  const info = CARD_INFO[kind];
  const choose = (s: number) => {
    sfx.card();
    setSlot(s);
    const k = t.hand[s];
    const pick = CARD_INFO[k].pick;
    if (!pick) setArg(0);
    else if (pick === "number") setArg(cands.length ? cands[Math.floor(cands.length / 2)] - 1 || 1 : 25);
    else setArg(null);
  };
  const preview = slot !== null && arg !== null ? questionText(kind, arg, (s) => nameOf(s)) : "";
  return (
    <div className="panel desk turn-panel">
      <span className="desk-tag">Your turn</span>
      <div className="mode-tabs">
        <button className={mode === "ask" ? "on" : ""} onClick={() => setMode("ask")}>
          🃏 Ask a question
        </button>
        <button className={mode === "guess" ? "on" : ""} onClick={() => setMode("guess")}>
          🎯 Guess my number
        </button>
      </div>
      {mode === "ask" ? (
        <>
          <div className="hand">
            {t.hand.map((k, s) => (
              <button key={`${t.lastAction}-${s}`} className={`qcard ${slot === s ? "on" : ""}`} style={{ "--c": CARD_INFO[k].color, animationDelay: `${s * 110}ms` } as React.CSSProperties} onClick={() => choose(s)}>
                <span className="qicon">{CARD_INFO[k].icon}</span>
                <b>{CARD_INFO[k].title}</b>
                <small>{questionText(k, CARD_INFO[k].pick === "number" ? 25 : CARD_INFO[k].pick === "decade" ? 2 : CARD_INFO[k].pick === "digit" ? 7 : (seat + 1) % n, (x) => (CARD_INFO[k].pick === "seat" ? "a friend" : nameOf(x))).replace("25", "__").replace("21–30", "__").replace("in 7", "in __")}</small>
              </button>
            ))}
          </div>
          {info && info.pick && (
            <div className="arg-pick">
              {info.pick === "number" && (
                <div className="slider">
                  <input type="range" min={1} max={MAX_NUM - 1} value={arg ?? 25} onChange={(e) => (sfx.tick(), setArg(Number(e.target.value)))} />
                  <span className="big-num">{arg ?? 25}</span>
                </div>
              )}
              {info.pick === "seat" &&
                argsFor(kind, seat, n).map((s) => (
                  <button key={s} className={`chip ${arg === s ? "on" : ""}`} onClick={() => (sfx.click(), setArg(s))}>
                    {nameOf(s)} <b className="seen">{nums[s] ?? "?"}</b>
                  </button>
                ))}
              {info.pick === "decade" &&
                argsFor(kind, seat, n).map((d) => (
                  <button key={d} className={`chip ${arg === d ? "on" : ""}`} onClick={() => (sfx.click(), setArg(d))}>
                    {decadeLabel(d)}
                  </button>
                ))}
              {info.pick === "digit" &&
                argsFor(kind, seat, n).map((d) => (
                  <button key={d} className={`chip ${arg === d ? "on" : ""}`} onClick={() => (sfx.click(), setArg(d))}>
                    …{d}
                  </button>
                ))}
            </div>
          )}
          <button className="btn big" disabled={slot === null || arg === null || !!busy} onClick={() => slot !== null && arg !== null && onAsk(slot, arg)}>
            {busy ? busy : preview ? `🎤 "${preview}"` : "Pick a card"}
          </button>
        </>
      ) : (
        <>
          <p className="dim">
            Right = you win. Wrong = lose a ❤️ (but you learn higher or lower). Your notebook says it could be{" "}
            <b>{cands.length === 1 ? cands[0] : `${cands.length} numbers`}</b>.
          </p>
          <div className="num-grid">
            {ALL.map((k) => (
              <button key={k} className={`num ${g === k ? "on" : ""} ${cands.includes(k) ? "" : "crossed"}`} onClick={() => (sfx.tile(k % 8), setG(k))}>
                {k}
              </button>
            ))}
          </div>
          <button className="btn big danger" disabled={!g || !!busy} onClick={() => g && onGuess(g)}>
            {busy ? busy : g ? `🎯 My number is ${g}!` : "Pick your guess"}
          </button>
        </>
      )}
    </div>
  );
}

// ───────────────────────── clue notebook ─────────────────────────

/** Big "YOUR TURN!" in sticky-note letters, for a moment. */
function TurnSplash() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const h = setTimeout(() => setOn(false), 1900);
    return () => clearTimeout(h);
  }, []);
  if (!on) return null;
  return (
    <div className="turn-splash" aria-live="assertive">
      {["YOUR", "TURN!"].map((w, wi) => (
        <span key={w} className="tc-word">
          {[...w].map((ch, ci) => (
            <span key={ci} className={`tc-letter ${wi ? "pink" : ""}`} style={{ "--i": wi * 4 + ci, "--rot": `${[-4, 3, -2, 5, -3, 2, -5, 4, -1][wi * 4 + ci]}deg` } as React.CSSProperties}>
              {ch}
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

function Notebook({ seat, qs, cands, nums, nameOf, revealedMine }: { seat: number; t: TableView; qs: Q[]; cands: number[]; nums: Record<number, number>; nameOf: (s: number) => string; revealedMine?: number }) {
  const mine = qs.filter((q) => isClueFor(q, seat)).reverse();
  const others = qs.filter((q) => !isClueFor(q, seat)).reverse().slice(0, 6);
  const text = (q: Q) => {
    if (q.kind === CARD.GUESS) return q.seat === seat ? `I guessed ${q.arg}` : `${nameOf(q.seat)} guessed ${q.arg}`;
    if (q.seat === seat) return questionText(q.kind, q.arg, (s) => `${nameOf(s)} (${nums[s] ?? "?"})`);
    // someone compared their number with mine
    const x = nums[q.seat];
    return q.kind === CARD.BEAT ? `${nameOf(q.seat)} (${x ?? "?"}) asked: bigger than mine?` : `${nameOf(q.seat)} (${x ?? "?"}) asked: within 5 of mine?`;
  };
  const verdict = (q: Q) =>
    q.yes === undefined ? (
      <span className="ans wait">…</span>
    ) : q.kind === CARD.GUESS ? (
      <span className={`ans ${q.yes ? "yes" : "no"}`}>{q.yes ? "RIGHT" : q.up === undefined ? "WRONG" : q.up ? "HIGHER" : "LOWER"}</span>
    ) : (
      <span className={`ans ${q.yes ? "yes" : "no"}`}>{q.yes ? "YES" : "NO"}</span>
    );
  return (
    <div className="panel notebook paper">
      <h3>📓 My number could be… {revealedMine !== undefined && <span className="was">it was {revealedMine}!</span>}</h3>
      <div className="mini-grid">
        {ALL.map((k) => (
          <span key={k} className={cands.includes(k) ? (cands.length <= 3 ? "hot" : "") : "x"}>
            {k}
          </span>
        ))}
      </div>
      <p className="dim small">{cands.length === 1 ? `It must be ${cands[0]}! Guess it!` : `${cands.length} numbers left. Every answer crosses some out.`}</p>
      {mine.length > 0 && (
        <ul className="clues">
          {mine.map((q) => (
            <li key={q.i}>
              {verdict(q)} {text(q)}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <>
          <h4>At the table</h4>
          <ul className="clues dim">
            {others.map((q) => (
              <li key={q.i}>
                {verdict(q)} {nameOf(q.seat)}: {q.kind === CARD.GUESS ? `is it ${q.arg}?` : questionText(q.kind, q.arg, (s) => (s === q.seat ? "my" : nameOf(s)))}{" "}
                {nums[q.seat] !== undefined && <i>(theirs is {nums[q.seat]})</i>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Feed({ qs, nameOf }: { qs: Q[]; nameOf: (s: number) => string }) {
  return (
    <div className="panel notebook paper">
      <h3>📜 What's been asked</h3>
      <ul className="clues">
        {[...qs].reverse().map((q) => (
          <li key={q.i}>
            <span className={`ans ${q.yes === undefined ? "wait" : q.yes ? "yes" : "no"}`}>{q.yes === undefined ? "…" : q.kind === CARD.GUESS ? (q.yes ? "RIGHT" : "WRONG") : q.yes ? "YES" : "NO"}</span> {nameOf(q.seat)}:{" "}
            {q.kind === CARD.GUESS ? `is it ${q.arg}?` : questionText(q.kind, q.arg, (s) => (s === q.seat ? "my" : nameOf(s)))}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────── the end ─────────────────────────

function EndOverlay({ t, me, session, revealed, seat, names, setToast }: { t: TableView; me: string; session: Session | null; revealed: Record<number, number>; seat: number; names: string[]; setToast: (x: Toast) => void }) {
  const won = same(t.winner, me);
  const w = t.players.findIndex((x) => same(x, t.winner));
  const wName = names[w] || short(t.winner);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const x = setTimeout(() => {
      setShow(true);
      if (won) sfx.victory();
      else sfx.defeat();
      const b = botOf(t.winner);
      if (b) say(botSay(b.name, "win"), b.name);
      else say(lines.win(won ? "You" : wName));
      session?.refreshProfile();
    }, 2600);
    return () => clearTimeout(x);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const again = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const others = t.players.filter((p) => !same(p, me));
      const bots = others.filter((p) => botOf(p));
      const rc = await (await session.game.createTable(t.players.length, bots.length === others.length ? bots : [], { gasLimit: GAS.create })).wait();
      location.hash = `#/t/${createdId(rc)}`;
    } catch (e) {
      setToast({ kind: "error", text: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  };
  if (!show) return null;
  const mineWas = revealed[seat];
  const ranked = t.players.length > 2; // a 1v1 just has a winner
  const tweet = won
    ? `I just won Face Value 🤔🟨 — everyone can see the number on your forehead except you. Encrypted on-chain with @zama_fhe, so nobody can cheat. Come stick a number on me:`
    : `My friends stuck ${mineWas ?? "a number"} on my forehead and I never figured it out 😭 Face Value, a party game encrypted with @zama_fhe:`;
  return (
    <div className="end-overlay">
      <Confetti on={won} />
      <div className="panel end">
        <span className="lt-tag">Final scores</span>
        <h1 className={won ? "victory" : ""}>{won ? "YOU WIN!" : ranked && seat >= 0 && t.places[seat] ? `You came ${ordinal(t.places[seat])}` : `${wName} wins!`}</h1>
        {mineWas !== undefined && (
          <p className="reveal-line">
            Your forehead said <span className="note-chip">{mineWas}</span>
          </p>
        )}
        <div className="reveal-row">
          {t.players
            .map((p, s) => ({ p, s }))
            .sort((a, b) => (t.places[a.s] || 99) - (t.places[b.s] || 99))
            .map(({ p, s }) => (
            <div key={p} className={`reveal-p ${t.places[s] === 1 ? "gold" : ""}`}>
              <span className="medal">{ranked ? (MEDAL[t.places[s]] ?? "") : t.places[s] === 1 ? "👑" : ""}</span>
              <Avatar addr={p} size={40} />
              <span>{s === seat ? "You" : names[s] || short(p)}</span>
              <span className="note-chip small">{revealed[s] ?? "…"}</span>
            </div>
          ))}
        </div>
        <div className="actions">
          {session && seat >= 0 && (
            <button className="btn big" onClick={again} disabled={busy}>
              🔁 Rematch
            </button>
          )}
          <a className="btn ghost" target="_blank" href={`https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(location.origin)}`}>
            Share on X
          </a>
          <a className="btn ghost" href="#/play">
            New game
          </a>
        </div>
      </div>
    </div>
  );
}
