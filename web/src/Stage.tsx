/**
 * The game-show stage in 3D: cartoon players behind podiums, each with a sticky note on their forehead.
 * Everything is procedural (three.js primitives + canvas textures): no model files to load.
 */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Sparkles, RoundedBox } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

export type Mood = "idle" | "yes" | "no" | "laugh" | "think" | "shock" | "win" | "sad" | "talk";

export type StagePlayer = {
  key: string;
  name: string;
  color: string;
  hat?: "wool" | "gele" | "cap" | "none";
  skin?: string;
  note: string; // what the sticky note shows ("?" on your own head, "" before anything is stuck)
  me?: boolean;
  lives: number;
  place?: number; // finished: 1st, 2nd… (tables of 3+)
  crown?: boolean; // the winner, at the end
  maxLives?: number;
  mood: Mood;
  moodKey?: number | string; // change to replay a mood
  onTurn?: boolean;
  out?: boolean;
  bubble?: string;
  emoji?: string; // a reaction floating up
  emojiKey?: string | number;
  noteSlap?: number | string; // change to replay the note slapping on
};

export type StageCard = { text: string; color: string; icon: string; result?: "yes" | "no" | "right" | "wrong"; resultText?: string; key: string | number } | null;

// ───────────────────────── canvas textures ─────────────────────────

const fontsReady = typeof document !== "undefined" && document.fonts ? document.fonts.ready : Promise.resolve();

function useCanvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, deps: unknown[]) {
  const [ver, setVer] = useState(0);
  useEffect(() => {
    fontsReady.then(() => setVer((v) => v + 1));
    // marker fonts may arrive after the first frame
    const t = setTimeout(() => setVer((v) => v + 1), 1200);
    return () => clearTimeout(t);
  }, []);
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [w, h]);
  useEffect(() => {
    const c = tex.image as HTMLCanvasElement;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    draw(g);
    tex.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex, ver, ...deps]);
  return tex;
}

function NoteTexture(text: string, me: boolean) {
  return useCanvasTexture(
    256,
    232,
    (g) => {
      g.fillStyle = me ? "#ffb3d9" : "#ffe866";
      g.fillRect(0, 0, 256, 232);
      // paper shading
      const grd = g.createLinearGradient(0, 0, 0, 232);
      grd.addColorStop(0, "rgba(255,255,255,0.35)");
      grd.addColorStop(1, "rgba(0,0,0,0.12)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 232);
      g.fillStyle = "rgba(0,0,0,0.08)";
      g.fillRect(0, 0, 256, 26);
      g.fillStyle = me ? "#8a1a52" : "#1b2a6b";
      g.textAlign = "center";
      g.textBaseline = "middle";
      const size = text.length > 2 ? 110 : 150;
      g.font = `${size}px "Permanent Marker", "Comic Sans MS", cursive`;
      g.fillText(text || "", 128, 134);
    },
    [text, me],
  );
}

function CardTexture(card: NonNullable<StageCard>) {
  return useCanvasTexture(
    640,
    400,
    (g) => {
      const r = 36;
      g.beginPath();
      g.roundRect(8, 8, 624, 384, r);
      g.fillStyle = "#fffaf0";
      g.fill();
      g.lineWidth = 14;
      g.strokeStyle = card.color;
      g.stroke();
      g.fillStyle = card.color;
      g.beginPath();
      g.roundRect(8, 8, 624, 74, [r, r, 0, 0]);
      g.fill();
      g.fillStyle = "#fff";
      g.font = `40px "Bungee", "Arial Black", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(`${card.icon}  QUESTION`, 320, 48);
      g.fillStyle = "#222";
      g.font = `bold 50px "Nunito", "Arial Rounded MT Bold", sans-serif`;
      // wrap
      const words = card.text.split(" ");
      const lines: string[] = [];
      let line = "";
      for (const w of words) {
        const t = line ? `${line} ${w}` : w;
        if (g.measureText(t).width > 560) {
          lines.push(line);
          line = w;
        } else line = t;
      }
      lines.push(line);
      lines.forEach((l, i) => g.fillText(l, 320, 230 + (i - (lines.length - 1) / 2) * 62));
    },
    [card.text, card.color, card.icon],
  );
}

function StampTexture(text: string, good: boolean) {
  return useCanvasTexture(
    512,
    220,
    (g) => {
      g.save();
      g.translate(256, 110);
      g.rotate(-0.12);
      g.strokeStyle = good ? "#14a44d" : "#e03131";
      g.fillStyle = good ? "#14a44d" : "#e03131";
      g.lineWidth = 14;
      g.beginPath();
      g.roundRect(-230, -85, 460, 170, 26);
      g.stroke();
      g.font = `${text.length > 6 ? 60 : 96}px "Bungee", "Arial Black", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 0, 6);
      g.restore();
    },
    [text, good],
  );
}

// ───────────────────────── one character ─────────────────────────

const toon = (c: string) => new THREE.MeshToonMaterial({ color: c });
/** puffs of wool for Miemie's hair: [x, y, z, radius] */
const WOOL: [number, number, number, number][] = [
  [0, 0.12, 0, 0.3], [0.28, 0.02, 0.1, 0.24], [-0.28, 0.02, 0.1, 0.24], [0.16, 0.1, 0.3, 0.2], [-0.16, 0.1, 0.3, 0.2],
  [0.4, -0.12, -0.12, 0.22], [-0.4, -0.12, -0.12, 0.22], [0, 0.05, -0.3, 0.27], [0.25, 0.15, -0.2, 0.22], [-0.25, 0.15, -0.2, 0.22],
];
const SKINS = ["#f1c27d", "#c68642", "#8d5524", "#e0ac69", "#ffdbac", "#a0522d"];

function Character({ p, x, z, look }: { p: StagePlayer; x: number; z: number; look: THREE.Vector3 }) {
  const root = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  const pupils = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const note = useRef<THREE.Mesh>(null);
  const mouth = useRef<THREE.Mesh>(null);
  const moodAt = useRef(0);
  const slapAt = useRef(-10);
  const blinkAt = useRef(2 + Math.random() * 3);
  const seed = useMemo(() => Math.random() * 10, []);
  const skin = p.skin ?? (p.hat === "wool" ? "#ffdbac" : SKINS[(p.key.charCodeAt(3) || 0) % SKINS.length]);
  const mats = useMemo(
    () => ({ skin: toon(skin), shirt: toon(p.color), white: toon("#ffffff"), black: toon("#1a1a1a"), dark: toon("#3a1d1d"), shell: toon("#7a5230"), shell2: toon("#a0703c"), gele: toon("#ff4fa3"), gele2: toon("#ffd43b"), cap: toon("#ff8c1a"), grey: toon("#9aa0a6") }),
    [skin, p.color],
  );
  const tex = NoteTexture(p.note, !!p.me);
  const clock = useThree((s) => s.clock);

  useEffect(() => {
    moodAt.current = clock.elapsedTime;
  }, [p.mood, p.moodKey, clock]);
  useEffect(() => {
    if (p.noteSlap !== undefined) slapAt.current = clock.elapsedTime;
  }, [p.noteSlap, clock]);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame((st, dt) => {
    const t = st.clock.elapsedTime;
    const m = t - moodAt.current;
    const g = root.current!;
    const h = head.current!;
    let y = Math.sin(t * 1.6 + seed) * 0.03;
    let hx = Math.sin(t * 0.7 + seed) * 0.04;
    let hz = Math.sin(t * 0.9 + seed) * 0.04;
    let hy = 0;
    let armUp = 0;
    let scale = 1;
    let mouthOpen = 0.3;
    let smile = 1;
    switch (p.out ? "sad" : p.mood) {
      case "yes":
        if (m < 1.6) hx = Math.sin(m * 14) * 0.28;
        smile = 1;
        break;
      case "no":
        if (m < 1.6) hy = Math.sin(m * 14) * 0.45;
        smile = -0.6;
        break;
      case "laugh":
        y += Math.abs(Math.sin(t * 16)) * 0.12;
        hz = Math.sin(t * 8) * 0.12;
        hx = -0.25;
        armUp = 0.6 + Math.sin(t * 16) * 0.2;
        mouthOpen = 1;
        break;
      case "think":
        hz = 0.22;
        hy = Math.sin(t * 0.8) * 0.25;
        smile = 0;
        if (armR.current) armR.current.rotation.x = -1.9;
        break;
      case "shock":
        if (m < 0.4) scale = 1 + Math.sin((m / 0.4) * Math.PI) * 0.15;
        y += m < 0.6 ? Math.sin((m / 0.6) * Math.PI) * 0.3 : 0;
        armUp = 1.2;
        mouthOpen = 1;
        smile = 0;
        break;
      case "win":
        y += Math.abs(Math.sin(t * 6)) * 0.45;
        hy = Math.sin(t * 3) * 0.3;
        armUp = 2.6;
        mouthOpen = 1;
        break;
      case "sad":
        hx = 0.35;
        y -= 0.08;
        smile = -1;
        mouthOpen = 0.2;
        break;
      case "talk":
        mouthOpen = 0.4 + Math.abs(Math.sin(t * 18)) * 0.6;
        y += Math.abs(Math.sin(t * 9)) * 0.04;
        armUp = 0.4 + Math.sin(t * 6) * 0.3;
        break;
    }
    if (p.onTurn && p.mood === "idle") y += Math.abs(Math.sin(t * 3)) * 0.06;
    g.position.y = THREE.MathUtils.damp(g.position.y, y, 12, dt);
    g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, scale, 10, dt));
    h.rotation.x = THREE.MathUtils.damp(h.rotation.x, hx, 10, dt);
    h.rotation.y = THREE.MathUtils.damp(h.rotation.y, hy, 10, dt);
    h.rotation.z = THREE.MathUtils.damp(h.rotation.z, hz, 10, dt);
    for (const [a, s] of [
      [armL.current, 1],
      [armR.current, -1],
    ] as const) {
      if (!a) continue;
      if (p.mood === "think" && s === -1) continue;
      a.rotation.z = THREE.MathUtils.damp(a.rotation.z, s * (0.25 + armUp), 8, dt);
      a.rotation.x = THREE.MathUtils.damp(a.rotation.x, 0, 8, dt);
    }
    // blink
    if (eyes.current) {
      const b = t > blinkAt.current && t < blinkAt.current + 0.12;
      eyes.current.scale.y = THREE.MathUtils.damp(eyes.current.scale.y, b || p.out ? 0.1 : 1, 30, dt);
      if (t > blinkAt.current + 0.12) blinkAt.current = t + 2 + Math.random() * 4;
    }
    // pupils look at the action
    if (pupils.current) {
      tmp.copy(look).sub(new THREE.Vector3(x, 1.9, z)).normalize();
      pupils.current.position.x = THREE.MathUtils.damp(pupils.current.position.x, tmp.x * 0.05, 8, dt);
      pupils.current.position.y = THREE.MathUtils.damp(pupils.current.position.y, tmp.y * 0.04, 8, dt);
    }
    if (mouth.current) {
      mouth.current.scale.y = THREE.MathUtils.damp(mouth.current.scale.y, mouthOpen * (smile >= 0 ? 1 : 1), 14, dt);
      mouth.current.rotation.z = smile < 0 ? Math.PI : 0;
      mouth.current.position.y = smile < 0 ? -0.26 : -0.2;
    }
    // the note slaps on: flies in from the camera, squashes, wobbles
    if (note.current) {
      const s = t - slapAt.current;
      const n = note.current;
      if (s < 0.35) {
        const k = s / 0.35;
        n.position.z = 0.6 + (1 - k) * 3;
        n.rotation.z = (1 - k) * 2;
        n.scale.setScalar(1 + (1 - k) * 1.5);
      } else {
        const w = Math.max(0, 1.2 - (s - 0.35)) * Math.sin((s - 0.35) * 30) * 0.15;
        n.position.z = 0.6;
        n.rotation.z = -0.06 + w + (p.me ? Math.sin(t * 2) * 0.04 : 0);
        n.scale.setScalar(1 + (s < 0.5 ? (0.5 - s) * 0.6 : 0));
      }
    }
  });

  return (
    <group position={[x, 0, z]} rotation={[0, -x * 0.08, 0]}>
      <group ref={root}>
        {/* body */}
        <mesh position={[0, 0.95, 0]} material={mats.shirt} castShadow>
          <capsuleGeometry args={[0.5, 0.6, 8, 20]} />
        </mesh>
        {/* arms */}
        <group ref={armL} position={[0.5, 1.35, 0]}>
          <mesh position={[0.08, -0.35, 0]} material={mats.shirt} castShadow>
            <capsuleGeometry args={[0.13, 0.45, 6, 10]} />
          </mesh>
          <mesh position={[0.1, -0.7, 0]} material={mats.skin}>
            <sphereGeometry args={[0.14, 12, 10]} />
          </mesh>
        </group>
        <group ref={armR} position={[-0.5, 1.35, 0]}>
          <mesh position={[-0.08, -0.35, 0]} material={mats.shirt} castShadow>
            <capsuleGeometry args={[0.13, 0.45, 6, 10]} />
          </mesh>
          <mesh position={[-0.1, -0.7, 0]} material={mats.skin}>
            <sphereGeometry args={[0.14, 12, 10]} />
          </mesh>
        </group>
        {/* head */}
        <group ref={head} position={[0, 1.95, 0]}>
          <mesh material={p.out ? mats.grey : mats.skin} castShadow>
            <sphereGeometry args={[0.62, 28, 22]} />
          </mesh>
          {/* ears */}
          {p.hat !== "wool" && (
            <>
              <mesh position={[0.6, -0.02, 0]} material={mats.skin}>
                <sphereGeometry args={[0.12, 10, 8]} />
              </mesh>
              <mesh position={[-0.6, -0.02, 0]} material={mats.skin}>
                <sphereGeometry args={[0.12, 10, 8]} />
              </mesh>
            </>
          )}
          {/* eyes */}
          <group position={[0, -0.02, 0.5]}>
            <group ref={eyes}>
              <mesh position={[0.2, 0, 0]} material={mats.white}>
                <sphereGeometry args={[0.13, 14, 12]} />
              </mesh>
              <mesh position={[-0.2, 0, 0]} material={mats.white}>
                <sphereGeometry args={[0.13, 14, 12]} />
              </mesh>
              <group ref={pupils}>
                <mesh position={[0.2, 0, 0.1]} material={mats.black}>
                  <sphereGeometry args={[0.065, 10, 8]} />
                </mesh>
                <mesh position={[-0.2, 0, 0.1]} material={mats.black}>
                  <sphereGeometry args={[0.065, 10, 8]} />
                </mesh>
              </group>
            </group>
            {/* mouth */}
            <mesh ref={mouth} position={[0, -0.2, 0.04]} material={mats.dark}>
              <torusGeometry args={[0.12, 0.035, 8, 16, Math.PI]} />
            </mesh>
          </group>
          {/* hats */}
          {p.hat === "gele" && (
            <group position={[0, 0.42, -0.05]}>
              <mesh material={mats.gele} scale={[1.15, 0.6, 1]} castShadow>
                <sphereGeometry args={[0.6, 18, 14]} />
              </mesh>
              <mesh position={[0.35, 0.25, 0.1]} rotation={[0.3, 0, -0.6]} material={mats.gele2} castShadow>
                <torusGeometry args={[0.22, 0.09, 8, 16]} />
              </mesh>
              <mesh position={[-0.3, 0.28, 0]} rotation={[0.2, 0.5, 0.7]} material={mats.gele} castShadow>
                <torusGeometry args={[0.2, 0.09, 8, 16]} />
              </mesh>
            </group>
          )}
          {p.hat === "wool" && (
            <group position={[0, 0.38, -0.05]}>
              {WOOL.map(([x, y, z, r], i) => (
                <mesh key={i} position={[x, y, z]} material={mats.white} castShadow>
                  <sphereGeometry args={[r, 12, 10]} />
                </mesh>
              ))}
              {/* sheep ears */}
              <mesh position={[0.62, -0.32, 0]} rotation={[0, 0, -0.9]} scale={[1, 0.5, 0.6]} material={mats.skin}>
                <sphereGeometry args={[0.2, 10, 8]} />
              </mesh>
              <mesh position={[-0.62, -0.32, 0]} rotation={[0, 0, 0.9]} scale={[1, 0.5, 0.6]} material={mats.skin}>
                <sphereGeometry args={[0.2, 10, 8]} />
              </mesh>
            </group>
          )}
          {p.hat === "cap" && (
            <group position={[0, 0.38, 0]} rotation={[-0.2, Math.PI, 0]}>
              <mesh material={mats.cap} castShadow>
                <sphereGeometry args={[0.6, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
              </mesh>
              <mesh position={[0, 0.02, 0.55]} rotation={[0.1, 0, 0]} scale={[1, 0.12, 1]} material={mats.cap} castShadow>
                <cylinderGeometry args={[0.35, 0.35, 0.3, 16, 1, false, -Math.PI / 2, Math.PI]} />
              </mesh>
            </group>
          )}
          {/* the sticky note */}
          <mesh ref={note} position={[0, 0.3, 0.6]} rotation={[-0.25, 0, -0.06]} visible={!!p.note}>
            <planeGeometry args={[0.6, 0.54]} />
            <meshBasicMaterial map={tex} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </group>
      </group>

      {/* podium */}
      <group position={[0, 0, 0.95]}>
        <RoundedBox args={[1.5, 0.95, 0.7]} radius={0.12} position={[0, 0.48, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={p.onTurn ? "#ffd43b" : p.place && !p.out ? "#c9a227" : "#2b2f6b"} metalness={p.place && !p.out ? 0.7 : 0.3} roughness={0.35} emissive={p.onTurn ? "#a87b00" : "#000"} emissiveIntensity={0.4} />
        </RoundedBox>
        <mesh position={[0, 0.96, 0]}>
          <boxGeometry args={[1.56, 0.05, 0.76]} />
          <meshStandardMaterial color={p.color} emissive={p.color} emissiveIntensity={0.8} />
        </mesh>
      </group>

    </group>
  );
}

// ───────────────────────── the question card and its stamp ─────────────────────────

function QuestionCard({ card }: { card: NonNullable<StageCard> }) {
  const g = useRef<THREE.Group>(null);
  const stamp = useRef<THREE.Mesh>(null);
  const at = useRef(0);
  const stampAt = useRef(0);
  const clock = useThree((s) => s.clock);
  useEffect(() => {
    at.current = clock.elapsedTime;
  }, [card.key, clock]);
  useEffect(() => {
    stampAt.current = clock.elapsedTime;
  }, [card.result, clock]);
  const tex = CardTexture(card);
  const good = card.result === "yes" || card.result === "right";
  const stex = StampTexture(card.resultText ?? (card.result === "yes" ? "YES!" : card.result === "no" ? "NO!" : card.result === "right" ? "CORRECT!" : "WRONG!"), good);
  useFrame((st) => {
    const t = st.clock.elapsedTime;
    const k = Math.min(1, (t - at.current) / 0.6);
    const e = 1 - Math.pow(1 - k, 3);
    if (g.current) {
      g.current.rotation.y = (1 - e) * Math.PI * 1.5 + Math.sin(t * 0.8) * 0.06;
      g.current.position.y = 3.85 + (1 - e) * 2 + Math.sin(t * 1.3) * 0.05;
      g.current.scale.setScalar(0.3 + e * 0.75);
    }
    if (stamp.current) {
      const s = Math.min(1, (t - stampAt.current) / 0.25);
      stamp.current.scale.setScalar(card.result ? 2.6 - s * 1.6 : 0.001);
      (stamp.current.material as THREE.MeshBasicMaterial).opacity = card.result ? s : 0;
    }
  });
  return (
    <group ref={g} position={[0, 3.85, 0.9]}>
      <mesh castShadow>
        <boxGeometry args={[2.4, 1.5, 0.04]} />
        <meshStandardMaterial attach="material-0" color="#fff" />
        <meshStandardMaterial attach="material-1" color="#fff" />
        <meshStandardMaterial attach="material-2" color="#fff" />
        <meshStandardMaterial attach="material-3" color="#fff" />
        <meshBasicMaterial attach="material-4" map={tex} toneMapped={false} />
        <meshStandardMaterial attach="material-5" color={card.color} />
      </mesh>
      <mesh ref={stamp} position={[0.75, -0.62, 0.08]}>
        <planeGeometry args={[1.4, 0.6]} />
        <meshBasicMaterial map={stex} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

// ───────────────────────── set dressing ─────────────────────────

function Sign() {
  const tex = useCanvasTexture(
    1024,
    256,
    (g) => {
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `150px "Bungee", "Arial Black", sans-serif`;
      g.shadowColor = "#ff4fd8";
      g.shadowBlur = 40;
      g.fillStyle = "#ffe3fb";
      g.fillText("FACE VALUE", 512, 140);
      g.shadowBlur = 12;
      g.fillText("FACE VALUE", 512, 140);
    },
    [],
  );
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((st) => {
    if (ref.current) ref.current.opacity = 0.85 + Math.sin(st.clock.elapsedTime * 7) * 0.05 + (Math.random() < 0.01 ? -0.4 : 0);
  });
  return (
    <mesh position={[0, 5.75, -3.4]}>
      <planeGeometry args={[7, 1.75]} />
      <meshBasicMaterial ref={ref} map={tex} transparent toneMapped={false} />
    </mesh>
  );
}

function Bulbs() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const n = 46;
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
  const col = useMemo(() => new THREE.Color(), []);
  useEffect(() => {
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1)) * Math.PI;
      m.makeTranslation(Math.cos(a) * -6.4, 1 + Math.sin(a) * 5.6, -3.5);
      ref.current!.setMatrixAt(i, m);
    }
    ref.current!.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame((st) => {
    const t = Math.floor(st.clock.elapsedTime * 6);
    for (let i = 0; i < n; i++) {
      col.set((i + t) % 3 === 0 ? "#fff3b0" : "#7a5c1d");
      ref.current!.setColorAt(i, col);
    }
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, mat, n]}>
      <sphereGeometry args={[0.09, 8, 6]} />
    </instancedMesh>
  );
}

/** A follow-spot over one podium; brighter and warmer on whoever has the floor. */
function Spot({ x, on, color }: { x: number; on: boolean; color: string }) {
  const ref = useRef<THREE.SpotLight>(null);
  useEffect(() => {
    const l = ref.current!;
    l.target.position.set(x, 1.6, 0);
    l.target.updateMatrixWorld();
  }, [x]);
  useFrame((_, dt) => {
    const l = ref.current!;
    l.intensity = THREE.MathUtils.damp(l.intensity, on ? 70 : 16, 4, dt);
    l.color.lerp(new THREE.Color(on ? "#fff2c4" : color), 0.08);
  });
  return <spotLight ref={ref} position={[x, 6.5, 2.5]} angle={0.42} penumbra={0.7} distance={16} decay={1.6} castShadow={on} />;
}

function Rig({ focusX }: { focusX: number }) {
  const { camera, pointer } = useThree();
  const target = useMemo(() => new THREE.Vector3(0, 2.3, 0), []);
  useFrame((_, dt) => {
    camera.position.x = THREE.MathUtils.damp(camera.position.x, pointer.x * 0.8 + focusX * 0.25, 3, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, 3 + pointer.y * 0.3, 3, dt);
    target.x = THREE.MathUtils.damp(target.x, focusX * 0.35, 3, dt);
    camera.lookAt(target);
  });
  return null;
}

/** Pins DOM labels (name tags, speech bubbles, reactions) to points in the 3D scene, every frame. */
function Projector({ anchors, els }: { anchors: [number, number, number][]; els: React.RefObject<(HTMLElement | null)[]> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    anchors.forEach((a, i) => {
      const el = els.current?.[i];
      if (!el) return;
      v.set(a[0], a[1], a[2]).project(camera);
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -50%)`;
    });
  });
  return null;
}

// ───────────────────────── the stage ─────────────────────────

export function layout(n: number) {
  const spread = n <= 2 ? 2.6 : n === 3 ? 2.6 : n === 4 ? 2.4 : 2.2;
  return Array.from({ length: n }, (_, i) => {
    const x = n === 1 ? 0 : (i - (n - 1) / 2) * spread;
    return { x, z: -Math.abs(x) * 0.18 };
  });
}

export default function Stage({ players, focus, card, className }: { players: StagePlayer[]; focus: number | null; card: StageCard; className?: string }) {
  const pos = layout(players.length);
  const look = useMemo(() => new THREE.Vector3(), []);
  const els = useRef<(HTMLElement | null)[]>([]);
  // three labels per player: name tag on the podium, speech bubble, reaction
  const anchors: [number, number, number][] = pos.flatMap((p) => [
    [p.x, 0.5, p.z + 1.32] as [number, number, number],
    [p.x, 3.15, p.z] as [number, number, number],
    [p.x + 0.55, 2.7, p.z + 0.4] as [number, number, number],
  ]);
  const fx = focus !== null && pos[focus] ? pos[focus].x : 0;
  if (card) look.set(0, 3.6, 1.5);
  else look.set(fx, 2, 0);
  return (
    <div className={`stage3d ${className ?? ""}`}>
      <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 3, 8.6], fov: 42 }} gl={{ antialias: true }}>
        <color attach="background" args={["#1a0f3d"]} />
        <fog attach="fog" args={["#1a0f3d", 11, 22]} />
        <hemisphereLight args={["#c7b8ff", "#2a1a4a", 0.9]} />
        <ambientLight intensity={0.35} />
        <directionalLight position={[3, 8, 6]} intensity={1.4} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-4} />
        {pos.map((p, i) => (
          <Spot key={i} x={p.x} on={focus === i} color={players[i]?.color ?? "#fff"} />
        ))}
        <Rig focusX={fx} />
        <Sign />
        <Bulbs />
        {/* stage floor */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[9, 64]} />
          <meshStandardMaterial color="#2a1d5c" metalness={0.4} roughness={0.35} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <ringGeometry args={[5.8, 6, 64]} />
          <meshBasicMaterial color="#ff4fd8" toneMapped={false} />
        </mesh>
        <mesh position={[0, 3, -3.6]}>
          <planeGeometry args={[30, 12]} />
          <meshStandardMaterial color="#2b145e" />
        </mesh>
        <Sparkles count={60} scale={[14, 6, 4]} position={[0, 3.5, -1]} size={3} speed={0.3} color="#ffd6ff" />
        {players.map((p, i) => (
          <Character key={p.key} p={p} x={pos[i].x} z={pos[i].z} look={look} />
        ))}
        {card && <QuestionCard key={card.key} card={card} />}
        <ContactShadows position={[0, 0.02, 0]} opacity={0.5} scale={16} blur={2.4} far={4} />
        <Projector anchors={anchors} els={els} />
      </Canvas>
      <div className="labels">
        {players.map((p, i) => (
          <div key={p.key}>
            <div ref={(e) => void (els.current[i * 3] = e)} className={`podium-tag ${p.onTurn ? "on" : ""} ${p.out ? "out" : ""}`}>
              <b>{p.me ? "YOU" : p.name}</b>
              <span>
                {p.out
                  ? `OUT${p.place ? ` · ${p.place}${["", "st", "nd", "rd"][p.place] ?? "th"}` : ""}`
                  : p.crown && !p.place
                    ? "👑 WINNER"
                    : p.place
                    ? `${["", "🥇", "🥈", "🥉", "🏅", "🏅"][p.place]} ${p.place}${["", "st", "nd", "rd"][p.place] ?? "th"}`
                    : "❤️".repeat(p.lives) + "🖤".repeat(Math.max(0, (p.maxLives ?? 3) - p.lives))}
              </span>
            </div>
            <div ref={(e) => void (els.current[i * 3 + 1] = e)} className="pin">
              {p.bubble && (
                <div key={p.bubble} className={`bubble3d ${p.me ? "me" : ""}`}>
                  {p.bubble}
                </div>
              )}
            </div>
            <div ref={(e) => void (els.current[i * 3 + 2] = e)} className="pin">
              {p.emoji && (
                <div key={p.emojiKey} className="emoji-pop">
                  {p.emoji}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
