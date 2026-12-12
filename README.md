# Face Value 🟨🤔

**A party game where your friends stick a secret number on your forehead. Everyone can see it — except you.**

Each player writes a number from 1 to 50 and sticks it on the forehead of the player to their left. On your turn you
play one of three question cards about your own number — *"Is mine over 20?"*, *"Is mine bigger than Ada's?"*,
*"Is it even?"* — and the chain answers YES or NO for the whole table. When you think you know it, guess. Right: you
take the next place (🥇, then 🥈, 🥉…) and leave the stage while the rest play on. Wrong: you lose a ❤️ and learn
"higher" or "lower"; lose all three and you take the last free place. Ratings move by finishing order.

Built for the Zama Developer Program, Season 5 — Confidential Gaming. Runs on Sepolia with the Zama Protocol (FHEVM).

- Play it: **https://facevalue-nmok.onrender.com**
- Contract (Sepolia): [`0x068812BCd5B690b29e25e2807f0b4D90f5C579C1`](https://sepolia.etherscan.io/address/0x068812BCd5B690b29e25e2807f0b4D90f5C579C1) · [verified source on Sourcify](https://repo.sourcify.dev/11155111/0x068812BCd5B690b29e25e2807f0b4D90f5C579C1)

## Why it needs FHE

The forehead game only works if a number can be **visible to everyone except one person**. Online, someone always
holds the number in the clear — a server, a host, the person who wrote it into a database — and the player wearing
it has to trust them. FHE turns that rule into an access-control list:

| Step | What happens | Who learns what |
| --- | --- | --- |
| Stick | Your friend encrypts the number **in their browser** (`add8` → `externalEuint8` + input proof). `stick()` checks the range on the ciphertext and swaps anything outside 1–50 for `FHE.randEuint8()`-based randomness | Nobody but the writer |
| Read | `FHE.allow` to every player at the table **and their game keys — except the wearer** | Everyone but you |
| Ask | `ask()` computes the card on the encrypted number: `gt`, `ge`/`le`, `eq`, `rem`, `add`, and comparisons **between two encrypted numbers** ("bigger than Ada's?", "within 5 of Ada's?") | Only the YES/NO, opened with `makePubliclyDecryptable` |
| Guess | `guess()` computes `eq` and `gt` on the ciphertext; `settle()` posts the KMS-signed result (`FHE.checkSignatures`) | RIGHT/WRONG + higher/lower |
| Out / game over | The wearer's number is made publicly decryptable | Everyone, so anyone can check every answer |

The house bots are ordinary players: they decrypt the numbers on *other* foreheads with their own keys and work out
their own from the public answers, using the same clue logic as the app. The ACL won't let them read their own.

## The cards

Each turn you get 3 different cards, drawn on-chain, so you can't just binary-search:

| Card | Question |
| --- | --- |
| 📈 Over…? | Is mine over *N*? |
| 🥊 Beat a friend? | Is mine bigger than *player*'s? |
| 🧲 Close to a friend? | Is mine within 5 of *player*'s? |
| 🔟 Which ten? | Is mine between 21–30? |
| ⚖️ Even? | Is mine even? |
| 🔚 Last digit? | Does mine end in *d*? |
| ✖️ 3-times table? | Is mine a multiple of 3? |

"Bigger than / close to *you*" questions from other players are clues about **your** number too — you can see theirs.
The app's notebook keeps track of every clue and crosses out the numbers yours can't be.

## Smooth play: game keys

Signing every move in a wallet kills a party game. On first visit you pick a name and authorise a **game key** — a
small wallet kept in your browser — with one transaction (`register(name, key)`, which forwards a little Sepolia ETH
for gas). Every move after that is signed silently by the key. The contract maps the key to you; it is allowed to read
the numbers you may read, and never your own.

## Repo

```
contracts/FaceValue.sol   the game (FHEVM, @fhevm/solidity 0.11)
test/FaceValue.ts         Hardhat tests on the FHEVM mock: ACL (everyone but the wearer), every card vs a plain-TS rule, guesses, timeouts, game keys
web/                      React + Vite + three.js (react-three-fiber) app, @zama-fhe/relayer-sdk (encrypt, user + public decryption)
web/src/logic.ts          the rules in plain TS: card texts, clue solver, best question (shared by the app and the bots)
bot/house.mts             the house players: stick numbers, ask, guess, laugh, settle guesses
bot/server.mts            serves web/dist and runs the house players in one process
scripts/e2e-sepolia.mts   a full game on Sepolia against the house
```

## Run it

```bash
npm install && npx hardhat test              # contract tests
cd web && npm install && npm run dev         # the app (set web/.env, see below)
cd bot && npm install && npm start           # serves web/dist + runs the house players (needs MNEMONIC in .deployer.env)
```

`web/.env`:

```
VITE_CONTRACT=0x068812BCd5B690b29e25e2807f0b4D90f5C579C1
VITE_DEPLOY_BLOCK=12321557
VITE_BOTS=<Sisi>,<Miemie>,<Bobo>
```

Deploy your own: put `MNEMONIC=...` (or `PRIVATE_KEY=...`) in `.deployer.env`, then `npx hardhat deploy --network sepolia`.

## Credits

All 3D is procedural three.js (no model files). All sound is synthesised in the browser; voices use the browser's
speech engine.
