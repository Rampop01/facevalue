import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import { BOTS, CONTRACT, EXPLORER, GAS, Status } from "./config";
import {
  type Profile,
  type TableView,
  connectWallet,
  friendlyError,
  getProfile,
  getTable,
  leaderboard,
  myTables,
  openTables,
  readGame,
  writeGame,
} from "./chain";
import { fhe } from "./fhe";
import { FUND, LOW, keyBalance, keyGame, keyReady, localKey } from "./key";
import { Avatar, Name, SoundToggles, type Toast, useFirstGesture } from "./ui";
import Stage, { type Mood, type StageCard, type StagePlayer } from "./Stage";
import { CARD_INFO } from "./logic";
import { sfx } from "./sfx";
import TableScreen from "./Table";

function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const m = hash.match(/^#\/t\/(\d+)/);
  if (m) return { page: "table" as const, id: Number(m[1]) };
  if (hash.startsWith("#/board")) return { page: "board" as const, id: 0 };
  if (hash.startsWith("#/play")) return { page: "play" as const, id: 0 };
  return { page: "home" as const, id: 0 };
}

export type Session = {
  me: string; // the player's wallet address
  signer: ethers.Signer; // their wallet: sign-in and top-ups only
  profile: Profile | null;
  game: ethers.Contract; // every move, signed silently by the game key
  key: ethers.Wallet;
  balance: number;
  refreshProfile: () => void;
};

export function createdId(rc: ethers.TransactionReceipt): number {
  for (const l of rc.logs) {
    try {
      const e = readGame.interface.parseLog(l);
      if (e?.name === "TableCreated") return Number(e.args.id);
    } catch {
      /* not ours */
    }
  }
  throw new Error("Table not found in receipt");
}

export default function App() {
  const [signer, setSigner] = useState<ethers.Signer | null>(null);
  const [me, setMe] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [balance, setBalance] = useState(0);
  const [toast, setToast] = useState<Toast>(null);
  const route = useRoute();
  useFirstGesture();

  useEffect(() => {
    // the house players live on the same server as this page: keep it awake while anyone is playing
    const beat = () => fetch("/health").catch(() => {});
    beat();
    const h = setInterval(beat, 4 * 60_000);
    return () => clearInterval(h);
  }, []);

  useEffect(() => {
    fhe().catch((e) => console.warn("FHE init", e)); // warm up the WASM while the player reads
    window.ethereum?.on?.("accountsChanged", () => {
      setSigner(null);
      setMe("");
      setReady(null);
    });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "error" ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshProfile = useCallback(() => {
    if (!me) return;
    getProfile(me, true).then(setProfile).catch(() => {});
    keyReady(me).then(setReady).catch(() => {});
    keyBalance(me).then(setBalance).catch(() => {});
  }, [me]);
  useEffect(refreshProfile, [refreshProfile]);
  useEffect(() => {
    if (!me) return;
    const t = setInterval(() => keyBalance(me).then(setBalance).catch(() => {}), 20000);
    return () => clearInterval(t);
  }, [me]);

  const connect = async () => {
    try {
      sfx.click();
      const s = await connectWallet();
      setSigner(s);
      setMe(await s.getAddress());
    } catch (e) {
      setToast({ kind: "error", text: friendlyError(e) });
    }
  };

  const topUp = async () => {
    if (!signer) return;
    try {
      const tx = await signer.sendTransaction({ to: localKey(me).address, value: ethers.parseEther(FUND) });
      setToast({ kind: "info", text: "Topping up your game key…" });
      await tx.wait();
      refreshProfile();
      setToast({ kind: "info", text: `Game key topped up with ${FUND} ETH.` });
    } catch (e) {
      setToast({ kind: "error", text: friendlyError(e) });
    }
  };

  if (!CONTRACT) return <div className="shell"><p className="panel">Set VITE_CONTRACT to the deployed contract.</p></div>;

  const session: Session | null =
    signer && me && ready ? { me, signer, profile, game: keyGame(me), key: localKey(me), balance, refreshProfile } : null;

  return (
    <div className="shell">
      <header className="top">
        <a href="#/" className="brand">
          <span className="logo">?</span>
          Face Value
        </a>
        <nav>
          <a href="#/play">🎲 Play</a>
          <a href="#/board">🏆 Leaderboard</a>
          <a href="#/" onClick={() => setTimeout(() => document.getElementById("how")?.scrollIntoView({ behavior: "smooth" }), 60)}>📖 How to play</a>
          <SoundToggles />
          {!me ? (
            <button className="btn small" onClick={connect}>
              Connect
            </button>
          ) : (
            <span className="who" title={me}>
              <Avatar addr={me} size={26} />
              {profile?.name || `${me.slice(0, 6)}…`}
              {profile?.joined && <b className="rating">{profile.rating}</b>}
              {ready && (
                <span className={`gas ${balance < LOW ? "low" : ""}`} title="Gas in your game key">
                  ⛽ {balance.toFixed(4)}
                  {balance < LOW && (
                    <button className="link" onClick={topUp}>
                      top up
                    </button>
                  )}
                </span>
              )}
            </span>
          )}
        </nav>
      </header>

      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}

      {me && signer && ready === false && <SignIn me={me} signer={signer} profile={profile} done={refreshProfile} setToast={setToast} />}

      {route.page === "table" ? (
        <TableScreen key={route.id} id={route.id} session={session} connect={connect} setToast={setToast} />
      ) : route.page === "board" ? (
        <Board me={me} />
      ) : route.page === "play" ? (
        <PlayPage session={session} me={me} connect={connect} setToast={setToast} />
      ) : (
        <Landing />
      )}

      <footer className="foot">
        Every number is encrypted with Zama FHE on Sepolia — everyone can read yours except you. Not even the game can peek.{" "}
        <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank">
          Contract
        </a>
      </footer>
    </div>
  );
}

// ───────────────────────── sign in: name + game key, one wallet popup ─────────────────────────

function SignIn(props: { me: string; signer: ethers.Signer; profile: Profile | null; done: () => void; setToast: (t: Toast) => void }) {
  const { me, signer, profile, done, setToast } = props;
  const [name, setName] = useState(profile?.name ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (profile?.name) setName(profile.name);
  }, [profile?.name]);

  const go = async () => {
    setBusy(true);
    try {
      sfx.claim();
      const tx = await writeGame(signer).register(name.trim(), localKey(me).address, { value: ethers.parseEther(FUND) });
      await tx.wait();
      sfx.truth();
      done();
    } catch (e) {
      setToast({ kind: "error", text: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal">
      <div className="panel signin">
        <span className="sticky pink">hi!</span>
        <h2>Get your name tag</h2>
        <p>What should everyone call you?</p>
        <input
          autoFocus
          maxLength={20}
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && go()}
        />
        <p className="dim">
          One wallet confirmation saves your name and gives this browser a <b>game key</b> with {FUND} Sepolia ETH for gas.
          After that every move is instant — no popups. The key can only play Face Value, for you.
        </p>
        <button className="btn big" onClick={go} disabled={busy || !name.trim()}>
          {busy ? "Confirm in your wallet…" : "Let me in"}
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── home ─────────────────────────

function Landing() {
  return (
    <main className="home">
      <section className="hero">
        <p className="kicker">a party game · encrypted with Zama FHE</p>
        <h1 className="title3d">
          <span className="note-title">FACE</span> <span className="note-title pink">VALUE</span>
        </h1>
        <p className="tag">
          Your friends stick a secret number on your forehead. <b>Everyone can see it — except you.</b> Ask questions. Guess it first.
        </p>
        <HeroScene />
        <div className="actions">
          <a className="btn big" href="#/play">
            ▶ Play now
          </a>
          <button className="btn big ghost" onClick={() => document.getElementById("how")?.scrollIntoView({ behavior: "smooth" })}>
            How it works ↓
          </button>
        </div>
      </section>

      <HowItWorks />

      <section className="final-cta">
        <h2>Who's sticking a number on you?</h2>
        <p className="dim">A game takes about 5 minutes. The house players are always on stage.</p>
        <a className="btn big" href="#/play">
          ▶ Play now
        </a>
      </section>
    </main>
  );
}

function Note({ n, pink, small }: { n: string | number; pink?: boolean; small?: boolean }) {
  return <span className={`sticky ${pink ? "pink" : ""} ${small ? "small" : ""}`}>{n}</span>;
}

/** The rules, like you're five. */
function HowItWorks() {
  return (
    <section id="how" className="how-it-works">
      <h2 className="section-title">How it works</h2>
      <p className="section-sub">Five steps. You're playing Sisi 🌸 and Miemie 🐑.</p>

      <div className="step">
        <div className="step-visual">
          <div className="heads">
            <div className="head-demo">
              <Note n={27} />
              <span className="face">🌸</span>
              <small>Sisi</small>
            </div>
            <div className="head-demo">
              <Note n={8} />
              <span className="face">🐑</span>
              <small>Miemie</small>
            </div>
            <div className="head-demo me">
              <Note n="?" pink />
              <span className="face">🙂</span>
              <small>You</small>
            </div>
          </div>
        </div>
        <div className="step-text">
          <span className="step-n">1</span>
          <h3>Everyone gets a number on their forehead</h3>
          <p>
            Each player secretly writes a number from <b>1 to 50</b> and sticks it on the next player's forehead. You can see
            Sisi's <b>27</b> and Miemie's <b>8</b>. Your own? No idea. Everyone else can see it.
          </p>
        </div>
      </div>

      <div className="step">
        <div className="step-visual">
          <div className="hand demo">
            {[0, 1, 4].map((k, i) => (
              <span key={k} className="qcard" style={{ "--c": CARD_INFO[k].color, animationDelay: `${i * 120}ms` } as React.CSSProperties}>
                <span className="qicon">{CARD_INFO[k].icon}</span>
                <b>{CARD_INFO[k].title}</b>
              </span>
            ))}
          </div>
        </div>
        <div className="step-text">
          <span className="step-n">2</span>
          <h3>On your turn, play a question card</h3>
          <p>
            You get <b>3 random cards</b>. Pick one: <i>"Is mine over 20?"</i>, <i>"Is mine bigger than Sisi's?"</i>,{" "}
            <i>"Is mine even?"</i>… The cards change every turn, so you can't just ask the same thing.
          </p>
        </div>
      </div>

      <div className="step">
        <div className="step-visual">
          <div className="answer-demo">
            <span className="q">"Is mine bigger than Sisi's (27)?"</span>
            <span className="stamp-yes">YES!</span>
            <span className="dim">so it's 28–50</span>
          </div>
        </div>
        <div className="step-text">
          <span className="step-n">3</span>
          <h3>The chain answers YES or NO — without looking</h3>
          <p>
            Your number stays <b>encrypted</b> the whole game. The contract does the maths on the locked number and only says
            YES or NO. Everyone nods or shakes their head. Your <b>notebook</b> crosses out the numbers it can't be.
          </p>
        </div>
      </div>

      <div className="step">
        <div className="step-visual">
          <div className="answer-demo">
            <span className="q">🐑 "Is mine within 5 of yours?"</span>
            <span className="stamp-no">NO!</span>
            <span className="dim">👂 Miemie is 8 → yours isn't 3–13</span>
          </div>
        </div>
        <div className="step-text">
          <span className="step-n">4</span>
          <h3>Listen to other people's questions</h3>
          <p>
            When Miemie asks <i>"Is mine within 5 of yours?"</i>, the answer is a clue about <b>your</b> number too — you can see
            hers. Sneaky. The notebook catches these for you.
          </p>
        </div>
      </div>

      <div className="step">
        <div className="step-visual">
          <div className="lives-demo">
            <Note n="42" pink /> <span className="stamp-yes">CORRECT!</span>
          </div>
          <div className="lives-demo">
            <span className="hearts">❤️❤️❤️</span> <span className="arrow">→</span> <span className="hearts">❤️❤️🖤</span> <span className="dim">"higher!"</span>
          </div>
        </div>
        <div className="step-text">
          <span className="step-n">5</span>
          <h3>Guess when you're sure</h3>
          <p>
            Guess right and you take <b>🥇 1st place</b> — the others play on for 🥈 and 🥉. Guess wrong and you lose a ❤️, but
            you learn <b>higher</b> or <b>lower</b>. Lose all 3 and you're out (and everyone laughs at your number).
          </p>
        </div>
      </div>

      <div className="why">
        <h3>🔒 Why nobody can cheat</h3>
        <p>
          Your friend's number is encrypted in their browser before it goes on-chain. The Zama contract gives every player at
          the table permission to read it — <b>except you</b>. Questions are answered on the encrypted number, so the game
          never sees it either: no server, no dealer, no peeking. When the game ends, every number is revealed so anyone can
          check.
        </p>
      </div>
    </section>
  );
}


function PlayPage(props: { session: Session | null; me: string; connect: () => void; setToast: (t: Toast) => void }) {
  const { session, me, connect, setToast } = props;
  const [busy, setBusy] = useState("");
  const [picked, setPicked] = useState<string[]>(BOTS.length ? [BOTS[0].address] : []);
  const toggleBot = (a: string, i: number) => {
    sfx.tile(i);
    setPicked((p) => (p.includes(a) ? (p.length > 1 ? p.filter((x) => x !== a) : p) : [...p, a]));
  };
  const pickedNames = BOTS.filter((b) => picked.includes(b.address)).map((b) => b.name);
  const [seats, setSeats] = useState(3);
  const [mine, setMine] = useState<TableView[]>([]);
  const [tables, setTables] = useState<TableView[]>([]);

  useEffect(() => {
    openTables().then(setTables).catch(() => {});
    if (!me) return;
    myTables(me)
      .then((ids) => Promise.all(ids.slice(0, 8).map(getTable)))
      .then(setMine)
      .catch(() => {});
  }, [me]);

  const create = async (n: number, guests: string[]) => {
    if (!session) return connect();
    try {
      sfx.claim();
      setBusy(guests.length ? "Calling the house players…" : "Setting up your table…");
      const rc = await (await session.game.createTable(n, guests, { gasLimit: GAS.create })).wait();
      location.hash = `#/t/${createdId(rc)}`;
    } catch (e) {
      setToast({ kind: "error", text: friendlyError(e) });
    } finally {
      setBusy("");
    }
  };

  return (
    <main className="play-page">
      <div className="page-head">
        <h1>Pick your table</h1>
        <p className="dim">Play the house players right now, or send a link to your friends.</p>
      </div>
      <div className="cta">
          <div className="panel play-card">
            <h2>🎲 Play now</h2>
            <p className="dim">One on one against a house player — the fastest game. Add more for chaos.</p>
            <div className="bot-pick">
              {BOTS.map((b, i) => (
                <button key={b.address} className={`bot-chip ${picked.includes(b.address) ? "on" : ""}`} onClick={() => toggleBot(b.address, i)} title={b.style}>
                  <span className="avatar">{b.emoji}</span>
                  {b.name}
                </button>
              ))}
            </div>
            <button className="btn big" disabled={!!busy || !picked.length} onClick={() => (me ? create(picked.length + 1, picked) : connect())}>
              ⚡ {picked.length === 1 ? `1v1 vs ${pickedNames[0]}` : `Play vs ${pickedNames.join(" + ")}`}
            </button>
          </div>
          <div className="panel play-card">
            <h2>🍿 Play with friends</h2>
            <p className="dim">Get a link, send it to the group chat, stick numbers on your friends.</p>
            <div className="seats">
              Seats:
              {[2, 3, 4, 5].map((n) => (
                <button key={n} className={`seat ${n === seats ? "on" : ""}`} onClick={() => (sfx.tile(n), setSeats(n))}>
                  {n}
                </button>
              ))}
            </div>
            <button className="btn big ghost" disabled={!!busy} onClick={() => (me ? create(seats, []) : connect())}>
              🔗 Create a table
            </button>
          </div>
        </div>
        {busy && <p className="busy">{busy}</p>}

      <section>
        <div className="panel">
          <h2>🃏 Your tables</h2>
          {!me ? (
            <button className="btn" onClick={connect}>
              Connect to play
            </button>
          ) : mine.length ? (
            <ul className="duels">
              {mine.map((t) => (
                <li key={t.id}>
                  <a href={`#/t/${t.id}`}>
                    #{t.id} · {t.players.length} players{" "}
                    <span className={`tag-s ${t.status === Status.Done ? (t.winner.toLowerCase() === me.toLowerCase() ? "win" : "loss") : "live"}`}>
                      {t.status === Status.Done ? (t.winner.toLowerCase() === me.toLowerCase() ? "won" : "lost") : t.status === Status.Lobby ? "waiting" : "live"}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dim">No games yet.</p>
          )}
          {tables.length > 0 && (
            <>
              <h3>Open tables</h3>
              <ul className="duels">
                {tables.map((t) => (
                  <li key={t.id}>
                    <a href={`#/t/${t.id}`}>
                      #{t.id} · <Name addr={t.host} me={me} />'s table · {t.players.length}/{t.seats}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

// ───────────────────────── a looping 3D mini-game, so the page explains itself ─────────────────────────

type Beat = { who: number; say?: string; card?: { text: string; kind: number }; result?: "yes" | "no" | "right" | "wrong"; resultText?: string; moods?: Mood[]; reveal?: boolean };
const CAST = [
  { name: "You", color: "#7aa7ff", hat: "none" as const, note: "?", skin: "#e0ac69" },
  { name: "Sisi", color: "#ff7eb6", hat: "gele" as const, note: "27", skin: "#8d5524" },
  { name: "Miemie", color: "#9b8cff", hat: "wool" as const, note: "8", skin: "#ffdbac" },
  { name: "Bobo", color: "#ffb347", hat: "cap" as const, note: "50", skin: "#c68642" },
];
const HERO: Beat[] = [
  { who: 0, say: "Is my number over 20?", card: { text: "You: Is my number over 20?", kind: 0 }, moods: ["talk", "think", "think", "think"] },
  { who: 0, card: { text: "You: Is my number over 20?", kind: 0 }, result: "yes", moods: ["laugh", "yes", "yes", "yes"] },
  { who: 2, say: "Is mine bigger than Bobo's?", card: { text: "Miemie: Is mine bigger than Bobo's?", kind: 1 }, moods: ["think", "idle", "talk", "idle"] },
  { who: 2, card: { text: "Miemie: Is mine bigger than Bobo's?", kind: 1 }, result: "no", moods: ["no", "no", "think", "laugh"] },
  { who: 3, say: "Is it 3?! No cap!", card: { text: "Bobo guesses: is it 3?", kind: 7 }, moods: ["think", "think", "think", "talk"] },
  { who: 3, card: { text: "Bobo guesses: is it 3?", kind: 7 }, result: "wrong", resultText: "HIGHER ⬆", moods: ["laugh", "laugh", "laugh", "shock"] },
  { who: 0, say: "Is mine even?", card: { text: "You: Is my number even?", kind: 4 }, moods: ["talk", "idle", "idle", "idle"] },
  { who: 0, card: { text: "You: Is my number even?", kind: 4 }, result: "yes", moods: ["think", "yes", "yes", "yes"] },
  { who: 0, say: "Is it 42?!", card: { text: "You guess: is it 42?", kind: 7 }, moods: ["talk", "think", "think", "think"] },
  { who: 0, card: { text: "You guess: is it 42?", kind: 7 }, result: "right", moods: ["win", "shock", "shock", "shock"], reveal: true },
];

function HeroScene() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % HERO.length), 2300);
    return () => clearInterval(t);
  }, []);
  const b = HERO[i];
  const players: StagePlayer[] = CAST.map((c, s) => ({
    key: `hero-${s}`,
    name: c.name,
    color: c.color,
    hat: c.hat,
    skin: c.skin,
    note: s === 0 && b.reveal ? "42" : c.note,
    me: s === 0 && !b.reveal,
    lives: s === 3 && i >= 5 ? 2 : 3,
    mood: b.moods?.[s] ?? "idle",
    moodKey: i,
    onTurn: s === b.who,
    bubble: s === b.who ? b.say : undefined,
  }));
  const kind = b.card?.kind ?? 0;
  const card: StageCard = b.card
    ? { key: b.card.text, text: b.card.text, color: kind === 7 ? "#e64980" : CARD_INFO[kind].color, icon: kind === 7 ? "🎯" : CARD_INFO[kind].icon, result: b.result, resultText: b.resultText }
    : null;
  return <Stage players={players} focus={b.who} card={card} className="hero-stage" />;
}


// ───────────────────────── leaderboard ─────────────────────────

function Board({ me }: { me: string }) {
  const [rows, setRows] = useState<Profile[] | null>(null);
  useEffect(() => {
    leaderboard().then(setRows).catch(() => setRows([]));
  }, []);
  return (
    <main className="panel board">
      <h2>🏆 Best Mind Readers</h2>
      <p className="dim">Rating starts at 1000. Win a game and take points from everyone you beat — more from stronger players.</p>
      {!rows ? (
        <p className="busy">Checking the records…</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>Rating</th>
              <th>Wins</th>
              <th>Losses</th>
              <th>Best streak</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.address} className={p.address.toLowerCase() === me.toLowerCase() ? "me" : ""}>
                <td>{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</td>
                <td className="pcell">
                  <Avatar addr={p.address} size={28} />
                  <Name addr={p.address} />
                  {p.streak >= 3 && <span title="On a streak"> 🔥{p.streak}</span>}
                </td>
                <td>
                  <b>{p.rating}</b>
                </td>
                <td>{p.wins}</td>
                <td>{p.losses}</td>
                <td>{p.bestStreak}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
