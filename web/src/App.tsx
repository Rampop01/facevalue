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
          <a href="#/" onClick={() => setTimeout(() => jumpTo("how"), 60)}>📖 How to play</a>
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

const jumpTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });

const TICKER = [
  "🐑 Miemie: “Is mine bigger than Bobo's?” — NO",
  "🧢 Bobo guesses 3 — WRONG, it's HIGHER ⬆",
  "🌸 Sisi: “Is mine in the 3-times table?” — YES",
  "🙂 You: “Is my number over 20?” — YES",
  "🧢 Bobo loses a ❤️ — the whole stage laughs",
  "🌸 Sisi guesses 27 — CORRECT 🥇",
  "🐑 Miemie: “Does mine end in 7?” — NO",
];

function Landing() {
  return (
    <main className="home">
      <section className="tv">
        <div className="tv-screen">
          <HeroScene />
          <span className="onair">
            <i /> LIVE
          </span>
          <span className="tv-channel">FHE · Sepolia</span>
        </div>
        <div className="lower-third">
          <div className="lt-text">
            <span className="lt-tag">Tonight's game</span>
            <h1>
              Everyone can see your number. <em>Except you.</em>
            </h1>
            <p>Your friends stick a secret number on your forehead. Ask questions. Guess it first.</p>
          </div>
          <div className="lt-actions">
            <a className="btn big" href="#/play">
              ▶ Take a seat
            </a>
            <button className="btn big ghost" onClick={() => jumpTo("how")}>
              How to play ↓
            </button>
          </div>
        </div>
        <div className="ticker" aria-hidden>
          <div className="ticker-track">
            {[...TICKER, ...TICKER].map((t, i) => (
              <span key={i}>{t}</span>
            ))}
          </div>
        </div>
      </section>

      <WhoSeesWhat />
      <Rules />
      <Deck />
      <Contestants />

      <section className="ticket-wrap">
        <div className="ticket">
          <div className="ticket-main">
            <span className="ticket-kicker">Admit one</span>
            <h2>Who's sticking a number on you?</h2>
            <p>You vs Sisi 🌸 · about 5 minutes · the house players are always on stage</p>
          </div>
          <div className="ticket-stub">
            <a className="btn big" href="#/play">
              ▶ Play now
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}

const SEATS = [
  { name: "You", face: "🙂", n: 42 },
  { name: "Sisi", face: "🌸", n: 27 },
  { name: "Miemie", face: "🐑", n: 8 },
  { name: "Bobo", face: "🧢", n: 50 },
];

/** Sit in any seat: you see every forehead but your own. That's the contract's ACL. */
function WhoSeesWhat() {
  const [seat, setSeat] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setSeat((s) => (s + 1) % SEATS.length), 2600);
    return () => clearInterval(t);
  }, [auto]);
  const me = SEATS[seat];
  const others = SEATS.filter((_, i) => i !== seat);
  return (
    <section className="wsw">
      <div className="wsw-head">
        <h2 className="sec-title">Who sees what?</h2>
        <p className="dim">Sit in any seat. Watch which numbers you can read.</p>
      </div>
      <div className="wsw-seats" role="tablist">
        {SEATS.map((s, i) => (
          <button
            key={s.name}
            role="tab"
            aria-selected={i === seat}
            className={`wsw-seat ${i === seat ? "on" : ""}`}
            onClick={() => {
              setAuto(false);
              setSeat(i);
            }}
          >
            <span key={`${seat}-${i}`} className={`sticky ${i === seat ? "pink locked" : ""}`}>
              {i === seat ? "?" : s.n}
            </span>
            <span className="face">{s.face}</span>
            <b>{s.name}</b>
            {i === seat && <span className="wsw-you">👀 sitting here</span>}
          </button>
        ))}
      </div>
      <div className="wsw-explain">
        <p className="wsw-line">
          Sitting as <b>{me.name}</b>, you can read {others.map((o, i) => (
            <span key={o.name}>
              {i ? (i === others.length - 1 ? " and " : ", ") : ""}
              {o.name === "You" ? "your friend's" : `${o.name}'s`} <b className="num">{o.n}</b>
            </span>
          ))}
          . The note on {me.name === "You" ? "your" : `${me.name}'s`} own head? <b className="lock">🔒 locked</b>.
        </p>
        <pre className="acl">
          <span className="c">// the note on {me.name}'s forehead</span>
          {"\n"}
          {SEATS.map((s, i) =>
            i === seat ? (
              <span key={s.name} className="deny">
                {`FHE.allow(note, ${s.name.toLowerCase()});`.padEnd(30)} ✗ never{"\n"}
              </span>
            ) : (
              <span key={s.name} className="ok">
                {`FHE.allow(note, ${s.name.toLowerCase()});`.padEnd(30)} ✓{"\n"}
              </span>
            ),
          )}
        </pre>
        <p className="dim small">
          Numbers are encrypted in the browser of whoever writes them. The Zama contract grants read access to everyone at the
          table except the wearer, so no server, no dealer and no website ever holds them. Every number is revealed at the end,
          so anyone can check every answer was honest.
        </p>
      </div>
    </section>
  );
}

/** The rules fit on three sticky notes. */
function Rules() {
  return (
    <section id="how" className="rules">
      <h2 className="sec-title">The rules fit on three sticky notes</h2>
      <div className="corkboard">
        <article className="rule-note yellow">
          <span className="pin" />
          <span className="rule-n">1</span>
          <h3>They stick it</h3>
          <p>Everyone secretly writes a number from 1 to 50 and slaps it on the next player's forehead.</p>
        </article>
        <article className="rule-note pink">
          <span className="pin" />
          <span className="rule-n">2</span>
          <h3>You ask</h3>
          <p>
            Each turn you get 3 random question cards. The chain answers <b>YES</b> or <b>NO</b> on the locked number. Listen to
            everyone's answers. They're clues about yours too.
          </p>
        </article>
        <article className="rule-note blue">
          <span className="pin" />
          <span className="rule-n">3</span>
          <h3>You guess</h3>
          <p>
            Right? You win. Wrong? Lose a ❤️ and hear <b>higher</b> or <b>lower</b>. Three misses and you're out. With friends, the
            rest play on for 2nd and 3rd.
          </p>
        </article>
      </div>
    </section>
  );
}

const DECK: { kind: number | "guess"; q: string }[] = [
  { kind: 0, q: "Is mine over 25?" },
  { kind: 1, q: "Is mine bigger than Sisi's?" },
  { kind: 2, q: "Is mine within 5 of Bobo's?" },
  { kind: 3, q: "Is mine 21–30?" },
  { kind: 4, q: "Is mine even?" },
  { kind: 5, q: "Does mine end in 7?" },
  { kind: 6, q: "Is it in the 3-times table?" },
  { kind: "guess", q: "Is it 42?! Miss = lose a ❤️" },
];

function Deck() {
  return (
    <section className="deck-sec">
      <h2 className="sec-title">The deck</h2>
      <p className="dim center">Seven questions and a guess. You only hold three at a time, so plan with what you've got.</p>
      <div className="deck">
        {DECK.map((d, i) => {
          const info = d.kind === "guess" ? { title: "Guess!", icon: "🎯", color: "#e64980" } : CARD_INFO[d.kind];
          const mid = (DECK.length - 1) / 2;
          return (
            <div key={i} className="deck-card" style={{ "--c": info.color, "--r": `${(i - mid) * 5}deg`, "--y": `${Math.abs(i - mid) ** 2 * 3}px` } as React.CSSProperties}>
              <span className="qicon">{info.icon}</span>
              <b>{info.title}</b>
              <small>{d.q}</small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const CONTESTANTS = [
  { name: "Sisi", emoji: "🌸", color: "#ff7eb6", line: "Cool, calm, too clever. Asks the perfect question and guesses only when she's sure.", brains: 0.95, patience: 0.85, quote: "I already know. I'm just being polite." },
  { name: "Miemie", emoji: "🐑", color: "#9b8cff", line: "Fluffy and excited. Listens to everyone, then guesses way too early.", brains: 0.7, patience: 0.35, quote: "Is it 12? Is it 13?? Baaa!" },
  { name: "Bobo", emoji: "🧢", color: "#ffb347", line: "Sticks wild numbers on people. Asks whatever. Swears he knew all along.", brains: 0.45, patience: 0.55, quote: "No cap, I knew it was 3." },
];

function Contestants() {
  return (
    <section className="contestants">
      <h2 className="sec-title">Tonight's contestants</h2>
      <p className="dim center">The house players are always on stage. Bring friends, or take them on.</p>
      <div className="c-grid">
        {CONTESTANTS.map((c) => (
          <article key={c.name} className="c-card" style={{ "--c": c.color } as React.CSSProperties}>
            <div className="c-face">{c.emoji}</div>
            <h3>{c.name}</h3>
            <p className="c-line">{c.line}</p>
            <div className="c-stat">
              <span>Brains</span>
              <i style={{ width: `${c.brains * 100}%` }} />
            </div>
            <div className="c-stat">
              <span>Patience</span>
              <i style={{ width: `${c.patience * 100}%` }} />
            </div>
            <q>{c.quote}</q>
          </article>
        ))}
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
