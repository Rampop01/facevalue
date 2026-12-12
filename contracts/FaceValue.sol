// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Face Value — everyone can see the number stuck on your forehead. Except you.
/// @notice 2-5 players. Each player secretly sticks a number (1-50) on the forehead of the player to their left,
///         encrypted in their browser. The chain lets EVERY player read that number except the one wearing it.
///         On your turn you play one of three question cards about your own number ("Is mine over 20?",
///         "Is mine bigger than Ada's?", "Is it even?"...) and the chain answers YES/NO for everyone to see,
///         computed on the encrypted number. Or you guess: right and you win, wrong and you lose a life (but learn
///         "higher" or "lower"). First to guess their own face value wins.
contract FaceValue is ZamaEthereumConfig {
    uint8 public constant MAX_SEATS = 5;
    uint8 public constant MAX_NUM = 50;
    uint8 public constant START_LIVES = 3;
    uint8 public constant NEAR = 5;
    uint64 public constant TURN_TIMEOUT = 2 minutes;
    uint64 public constant STICK_TIMEOUT = 90 seconds;
    uint16 public constant START_RATING = 1000;

    // question cards
    uint8 public constant OVER = 0; // is mine over <arg>?            arg 1..49
    uint8 public constant BEAT = 1; // is mine bigger than <seat>'s?   arg = another seat
    uint8 public constant CLOSE = 2; // is mine within 5 of <seat>'s?  arg = another seat
    uint8 public constant DECADE = 3; // is mine in <arg*10+1>..<arg*10+10>?  arg 0..4
    uint8 public constant EVEN = 4; // is mine even?
    uint8 public constant ENDS = 5; // does mine end in <arg>?        arg 0..9
    uint8 public constant TRIPLE = 6; // is mine a multiple of 3?
    uint8 public constant GUESS = 7; // (a guess, stored alongside the questions)

    enum Status {
        None,
        Lobby, // waiting for players
        Sticking, // everyone sticks a secret number on their left neighbour
        Playing, // ask or guess
        Checking, // a guess is being publicly decrypted
        Done
    }

    struct Table {
        address host;
        uint8 seats;
        Status status;
        uint8 turn;
        uint8 stuck; // bitmask of seats that already wear a number
        bool inviteOnly;
        uint64 lastAction;
        address winner;
        uint8[3] hand; // the three question cards the player on turn may play
        uint8 top; // places handed out from the top (right guesses)
        uint8 bottom; // places handed out from the bottom (out of lives)
        address[] players;
        uint8[] lives;
        uint8[] places; // 0 = still playing, 1 = first, ...
    }

    struct Question {
        uint8 seat; // who asked (about their own number)
        uint8 kind;
        uint8 arg;
        ebool answer; // publicly decryptable YES/NO (for a guess: "correct?")
        ebool higher; // a guess only: "is my number higher than the guess?"
    }

    struct Player {
        string name;
        uint16 rating;
        uint32 wins;
        uint32 losses;
        uint16 streak;
        uint16 bestStreak;
        bool joined;
    }

    uint256 public tableCount;
    mapping(uint256 => Table) private _tables;
    mapping(uint256 => mapping(address => bool)) public invited;
    mapping(uint256 => mapping(uint8 => euint8)) private _num; // [table][seat] the number on that seat's forehead
    mapping(uint256 => mapping(uint8 => address)) public stuckBy; // who chose it (address(0) = the chain)
    mapping(uint256 => Question[]) private _questions;

    mapping(address => Player) public players;
    address[] public roster;
    mapping(address => address) public sessionOf;
    mapping(address => address) public ownerOfSession;

    event Registered(address indexed player, string name, address session);
    event TableCreated(uint256 indexed id, address indexed host, uint8 seats, bool inviteOnly);
    event Invited(uint256 indexed id, address indexed who);
    event Joined(uint256 indexed id, address indexed player, uint8 seat);
    event StickingStarted(uint256 indexed id);
    event Stuck(uint256 indexed id, uint8 seat, address by);
    event Turn(uint256 indexed id, uint8 seat, uint8[3] hand);
    event Asked(uint256 indexed id, uint16 q, uint8 seat, uint8 kind, uint8 arg);
    event Guessed(uint256 indexed id, uint16 q, uint8 seat, uint8 guess);
    event Settled(uint256 indexed id, uint16 q, uint8 seat, uint8 guess, bool correct, bool higher);
    event Out(uint256 indexed id, uint8 seat);
    event TimedOut(uint256 indexed id, uint8 seat);
    event Reacted(uint256 indexed id, uint8 seat, uint8 emoji);
    event Finished(uint256 indexed id, uint8 seat, uint8 place);
    event GameOver(uint256 indexed id, address winner);

    error WrongStatus();
    error NotYourTurn();
    error NotAPlayer();
    error Full();
    error BadArg();
    error TooEarly();
    error BadName();
    error BadSession();
    error NotHost();
    error AlreadyStuck();

    // ───────────────────────── players ─────────────────────────

    /// @notice Pick a name and authorise an in-browser game key; ETH sent is forwarded to it for gas.
    function register(string calldata name, address session) external payable {
        uint256 len = bytes(name).length;
        if (len == 0 || len > 20) revert BadName();
        if (ownerOfSession[msg.sender] != address(0)) revert BadSession();
        _ensure(msg.sender);
        players[msg.sender].name = name;
        address old = sessionOf[msg.sender];
        if (old != session) {
            if (session != address(0)) {
                if (ownerOfSession[session] != address(0) || players[session].joined) revert BadSession();
                ownerOfSession[session] = msg.sender;
            }
            if (old != address(0)) delete ownerOfSession[old];
            sessionOf[msg.sender] = session;
        }
        if (msg.value > 0) {
            (bool ok, ) = payable(session == address(0) ? msg.sender : session).call{value: msg.value}("");
            require(ok);
        }
        emit Registered(msg.sender, name, session);
    }

    // ───────────────────────── lobby ─────────────────────────

    /// @param seats 2-5 players. @param guests if non-empty, only these addresses may sit down.
    function createTable(uint8 seats, address[] calldata guests) external returns (uint256 id) {
        if (seats < 2 || seats > MAX_SEATS || guests.length >= seats) revert Full();
        address me = _who();
        _ensure(me);
        id = ++tableCount;
        Table storage t = _tables[id];
        t.host = me;
        t.seats = seats;
        t.status = Status.Lobby;
        t.inviteOnly = guests.length > 0;
        t.lastAction = uint64(block.timestamp);
        emit TableCreated(id, me, seats, t.inviteOnly);
        for (uint256 i = 0; i < guests.length; i++) {
            invited[id][guests[i]] = true;
            emit Invited(id, guests[i]);
        }
        _sit(id, t, me);
    }

    function joinTable(uint256 id) external {
        Table storage t = _tables[id];
        if (t.status != Status.Lobby) revert WrongStatus();
        address me = _who();
        if (t.inviteOnly && !invited[id][me]) revert NotAPlayer();
        for (uint256 i = 0; i < t.players.length; i++) if (t.players[i] == me) revert NotAPlayer();
        if (t.players.length >= t.seats) revert Full();
        _ensure(me);
        _sit(id, t, me);
        if (t.players.length == t.seats) _startSticking(id, t);
    }

    /// @notice The host invites someone else (a friend or a house bot) while the table is open.
    function invite(uint256 id, address who) external {
        Table storage t = _tables[id];
        if (t.status != Status.Lobby) revert WrongStatus();
        if (_who() != t.host) revert NotHost();
        invited[id][who] = true;
        emit Invited(id, who);
    }

    /// @notice The host may start early with whoever has sat down (at least 2).
    function start(uint256 id) external {
        Table storage t = _tables[id];
        if (t.status != Status.Lobby) revert WrongStatus();
        if (_who() != t.host) revert NotHost();
        if (t.players.length < 2) revert Full();
        _startSticking(id, t);
    }

    function _sit(uint256 id, Table storage t, address p) private {
        t.players.push(p);
        t.lives.push(START_LIVES);
        t.places.push(0);
        emit Joined(id, p, uint8(t.players.length - 1));
    }

    function _startSticking(uint256 id, Table storage t) private {
        t.status = Status.Sticking;
        t.lastAction = uint64(block.timestamp);
        emit StickingStarted(id);
    }

    // ───────────────────────── sticking ─────────────────────────

    /// @notice Stick a secret number (1-50, encrypted in your browser) on the forehead of the player to your left.
    ///         Anything out of range is swapped for a random number, still encrypted.
    function stick(uint256 id, externalEuint8 value, bytes calldata proof) external {
        Table storage t = _tables[id];
        if (t.status != Status.Sticking) revert WrongStatus();
        uint8 seat = _seatOf(t, _who());
        uint8 target = (seat + 1) % uint8(t.players.length);
        if (t.stuck & (uint8(1) << target) != 0) revert AlreadyStuck();
        euint8 v = FHE.fromExternal(value, proof);
        ebool valid = FHE.and(FHE.ge(v, uint8(1)), FHE.le(v, MAX_NUM));
        _place(id, t, target, FHE.select(valid, v, _random()), t.players[seat]);
    }

    /// @notice Anyone may fill the foreheads still empty after STICK_TIMEOUT with random numbers.
    function autoStick(uint256 id) external {
        Table storage t = _tables[id];
        if (t.status != Status.Sticking) revert WrongStatus();
        if (block.timestamp < t.lastAction + STICK_TIMEOUT) revert TooEarly();
        for (uint8 s = 0; s < t.players.length; s++) {
            if (t.stuck & (uint8(1) << s) == 0) _place(id, t, s, _random(), address(0));
        }
    }

    function _random() private returns (euint8) {
        return FHE.add(FHE.rem(FHE.randEuint8(), MAX_NUM), uint8(1));
    }

    /// @dev Every player may read the number except the one wearing it (and that player's game key).
    function _place(uint256 id, Table storage t, uint8 target, euint8 v, address by) private {
        FHE.allowThis(v);
        for (uint8 s = 0; s < t.players.length; s++) {
            if (s == target) continue;
            address p = t.players[s];
            FHE.allow(v, p);
            address k = sessionOf[p];
            if (k != address(0)) FHE.allow(v, k);
        }
        _num[id][target] = v;
        stuckBy[id][target] = by;
        t.stuck |= uint8(1) << target;
        emit Stuck(id, target, by);
        if (t.stuck == (uint8(1) << uint8(t.players.length)) - 1) {
            t.status = Status.Playing;
            t.turn = 0;
            _newTurn(id, t);
        }
    }

    // ───────────────────────── playing ─────────────────────────

    /// @notice Play question card `slot` (0-2) of your hand about your own number. The answer is computed on the
    ///         encrypted numbers and made publicly decryptable: everyone sees YES/NO, nobody sees the number.
    function ask(uint256 id, uint8 slot, uint8 arg) external {
        Table storage t = _tables[id];
        if (t.status != Status.Playing) revert WrongStatus();
        uint8 seat = _seatOnTurn(t);
        if (slot > 2) revert BadArg();
        uint8 kind = t.hand[slot];
        euint8 n = _num[id][seat];
        ebool a;
        if (kind == OVER) {
            if (arg < 1 || arg >= MAX_NUM) revert BadArg();
            a = FHE.gt(n, arg);
        } else if (kind == BEAT || kind == CLOSE) {
            if (arg >= t.players.length || arg == seat) revert BadArg();
            euint8 o = _num[id][arg];
            a = kind == BEAT ? FHE.gt(n, o) : FHE.and(FHE.ge(FHE.add(n, NEAR), o), FHE.ge(FHE.add(o, NEAR), n));
        } else if (kind == DECADE) {
            if (arg > 4) revert BadArg();
            a = FHE.and(FHE.ge(n, arg * 10 + 1), FHE.le(n, arg * 10 + 10));
        } else if (kind == EVEN) {
            arg = 0;
            a = FHE.eq(FHE.rem(n, 2), uint8(0));
        } else if (kind == ENDS) {
            if (arg > 9) revert BadArg();
            a = FHE.eq(FHE.rem(n, 10), arg);
        } else {
            arg = 0;
            a = FHE.eq(FHE.rem(n, 3), uint8(0));
        }
        FHE.allowThis(a);
        FHE.makePubliclyDecryptable(a);
        _questions[id].push(Question(seat, kind, arg, a, ebool.wrap(0)));
        emit Asked(id, uint16(_questions[id].length - 1), seat, kind, arg);
        t.turn = _nextAlive(t, seat);
        _newTurn(id, t);
    }

    /// @notice Guess your own number. The chain checks it on the encrypted number; `settle` posts the result.
    function guess(uint256 id, uint8 g) external {
        Table storage t = _tables[id];
        if (t.status != Status.Playing) revert WrongStatus();
        uint8 seat = _seatOnTurn(t);
        if (g < 1 || g > MAX_NUM) revert BadArg();
        euint8 n = _num[id][seat];
        ebool right = FHE.eq(n, g);
        ebool higher = FHE.gt(n, g);
        FHE.allowThis(right);
        FHE.allowThis(higher);
        FHE.makePubliclyDecryptable(right);
        FHE.makePubliclyDecryptable(higher);
        _questions[id].push(Question(seat, GUESS, g, right, higher));
        t.status = Status.Checking;
        t.lastAction = uint64(block.timestamp);
        emit Guessed(id, uint16(_questions[id].length - 1), seat, g);
    }

    /// @notice Post the decrypted guess result with the KMS proof. Anyone may call (the app and the house do).
    function settle(uint256 id, bytes calldata cleartexts, bytes calldata proof) external {
        Table storage t = _tables[id];
        if (t.status != Status.Checking) revert WrongStatus();
        uint16 qi = uint16(_questions[id].length - 1);
        Question storage q = _questions[id][qi];
        bytes32[] memory h = new bytes32[](2);
        h[0] = FHE.toBytes32(q.answer);
        h[1] = FHE.toBytes32(q.higher);
        FHE.checkSignatures(h, cleartexts, proof);
        (bool right, bool higher) = abi.decode(cleartexts, (bool, bool));
        emit Settled(id, qi, q.seat, q.arg, right, higher);
        t.status = Status.Playing;
        if (right) {
            // you read your own forehead: take the next place from the top and leave the stage; the rest play on
            _rank(id, t, q.seat, ++t.top);
            _afterExit(id, t, q.seat);
            return;
        }
        _loseLife(id, t, q.seat);
    }

    /// @notice A player who stalls past TURN_TIMEOUT loses a life and the turn moves on.
    function timeout(uint256 id) external {
        Table storage t = _tables[id];
        if (t.status != Status.Playing) revert WrongStatus();
        if (block.timestamp < t.lastAction + TURN_TIMEOUT) revert TooEarly();
        emit TimedOut(id, t.turn);
        _loseLife(id, t, t.turn);
    }

    /// @notice Pull a face at the table (an emoji everyone sees).
    function react(uint256 id, uint8 emoji) external {
        Table storage t = _tables[id];
        if (t.status == Status.None) revert WrongStatus();
        emit Reacted(id, _seatOf(t, _who()), emoji);
    }

    function _loseLife(uint256 id, Table storage t, uint8 seat) private {
        t.lives[seat] -= 1;
        if (t.lives[seat] == 0) {
            // out: last free place from the bottom, and the whole table laughs at your number
            emit Out(id, seat);
            _rank(id, t, seat, uint8(t.players.length) - t.bottom++);
        }
        _afterExit(id, t, seat);
    }

    /// @dev Give `seat` its final place and show everyone its number.
    function _rank(uint256 id, Table storage t, uint8 seat, uint8 place) private {
        t.places[seat] = place;
        if (place == 1) t.winner = t.players[seat];
        FHE.makePubliclyDecryptable(_num[id][seat]);
        emit Finished(id, seat, place);
    }

    /// @dev After a move: next turn, or (one player left) give them the last place and end the game.
    function _afterExit(uint256 id, Table storage t, uint8 seat) private {
        uint8 active = 0;
        uint8 last = 0;
        for (uint8 s = 0; s < t.players.length; s++) {
            if (_active(t, s)) {
                active++;
                last = s;
            }
        }
        if (active <= 1) {
            if (active == 1) _rank(id, t, last, ++t.top);
            t.status = Status.Done;
            t.lastAction = uint64(block.timestamp);
            _rate(t);
            emit GameOver(id, t.winner);
            return;
        }
        t.turn = _nextAlive(t, seat);
        _newTurn(id, t);
    }

    function _active(Table storage t, uint8 s) private view returns (bool) {
        return t.lives[s] > 0 && t.places[s] == 0;
    }

    /// @dev Deal three different question cards for the player on turn (public randomness: cards are not secret).
    function _newTurn(uint256 id, Table storage t) private {
        t.lastAction = uint64(block.timestamp);
        uint256 r = uint256(keccak256(abi.encode(block.prevrandao, block.number, id, _questions[id].length, t.turn)));
        uint8[3] memory h;
        uint8 c = 0;
        for (uint8 tries = 0; tries < 24 && c < 3; tries++) {
            uint8 k = _card(uint8(r % 100));
            r >>= 8;
            bool dup = false;
            for (uint8 j = 0; j < c; j++) if (h[j] == k) dup = true;
            if (!dup) h[c++] = k;
        }
        if (c < 3) h = [OVER, EVEN, DECADE];
        t.hand = h;
        emit Turn(id, t.turn, h);
    }

    function _card(uint8 x) private pure returns (uint8) {
        if (x < 24) return OVER;
        if (x < 40) return BEAT;
        if (x < 52) return CLOSE;
        if (x < 66) return DECADE;
        if (x < 78) return EVEN;
        if (x < 89) return ENDS;
        return TRIPLE;
    }

    /// @dev Every pair of players settles up by finishing place: the better place takes points from the worse,
    ///      more when the worse player was rated higher. Split by table size, so a 2-player game moves the same
    ///      points as before and a 5-player game isn't 4x bigger.
    function _rate(Table storage t) private {
        uint256 n = t.players.length;
        int256[] memory r = new int256[](n);
        int256[] memory d = new int256[](n);
        for (uint256 i = 0; i < n; i++) r[i] = int256(uint256(players[t.players[i]].rating));
        for (uint256 i = 0; i < n; i++) {
            for (uint256 j = i + 1; j < n; j++) {
                (uint256 b, uint256 w) = t.places[i] < t.places[j] ? (i, j) : (j, i);
                int256 g = 12 + (r[w] - r[b]) / 30;
                if (g < 4) g = 4;
                if (g > 24) g = 24;
                g = (g * 2) / int256(n);
                d[b] += g;
                d[w] -= g;
            }
        }
        for (uint256 i = 0; i < n; i++) {
            Player storage p = players[t.players[i]];
            int256 nr = r[i] + d[i];
            p.rating = uint16(uint256(nr < 100 ? int256(100) : nr));
            if (t.places[i] == 1) {
                p.wins += 1;
                p.streak += 1;
                if (p.streak > p.bestStreak) p.bestStreak = p.streak;
            } else {
                p.losses += 1;
                p.streak = 0;
            }
        }
    }

    // ───────────────────────── views ─────────────────────────

    function getTable(uint256 id) external view returns (Table memory) {
        return _tables[id];
    }

    /// @notice The encrypted number on `seat`'s forehead (everyone but its wearer may decrypt it).
    function numberHandle(uint256 id, uint8 seat) external view returns (euint8) {
        return _num[id][seat];
    }

    function questionCount(uint256 id) external view returns (uint256) {
        return _questions[id].length;
    }

    function questions(uint256 id, uint256 from) external view returns (Question[] memory out) {
        Question[] storage all = _questions[id];
        uint256 n = all.length > from ? all.length - from : 0;
        out = new Question[](n);
        for (uint256 i = 0; i < n; i++) out[i] = all[from + i];
    }

    function rosterSize() external view returns (uint256) {
        return roster.length;
    }

    function leaderboard(uint256 from, uint256 count) external view returns (address[] memory addrs, Player[] memory stats) {
        uint256 end = from + count > roster.length ? roster.length : from + count;
        uint256 n = end > from ? end - from : 0;
        addrs = new address[](n);
        stats = new Player[](n);
        for (uint256 i = 0; i < n; i++) {
            addrs[i] = roster[from + i];
            stats[i] = players[addrs[i]];
        }
    }

    // ───────────────────────── internals ─────────────────────────

    function _seatOf(Table storage t, address p) private view returns (uint8) {
        for (uint8 s = 0; s < t.players.length; s++) if (t.players[s] == p) return s;
        revert NotAPlayer();
    }

    function _seatOnTurn(Table storage t) private view returns (uint8) {
        if (t.players[t.turn] != _who()) revert NotYourTurn();
        return t.turn;
    }

    function _nextAlive(Table storage t, uint8 from) private view returns (uint8) {
        uint8 n = uint8(t.players.length);
        for (uint8 i = 1; i <= n; i++) {
            uint8 s = (from + i) % n;
            if (_active(t, s)) return s;
        }
        return from;
    }

    function _who() private view returns (address) {
        address o = ownerOfSession[msg.sender];
        return o == address(0) ? msg.sender : o;
    }

    function _ensure(address p) private {
        Player storage pl = players[p];
        if (!pl.joined) {
            pl.joined = true;
            pl.rating = START_RATING;
            roster.push(p);
        }
    }
}
