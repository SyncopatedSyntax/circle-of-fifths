// Circle of Fifths Trainer — single-file React app. Pure theory + songwriting.
// All music data comes from ./theory.js (Node-verified). Shared chrome from
// @fretworks/design. Design choices locked in CLAUDE.md (mockup v6).
import { useEffect, useRef, useState } from "react";
import { AppHeader, TabBar, SupportBanner, TextSizeSetting, AboutCard } from "@fretworks/design";
// Build stamp (vite.config.js define), shown in Settings → About.
const BUILD_ID = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev";
import {
  MAJ, MIN, MIN_ROOT, MAJ_PC, MIN_PC, SIGNATURE, diatonic, diatonicMajor, accidentalPositions, keyName, signatureText, chordFreqs,
} from "./theory.js";

// ── Palette (locked v6) ──────────────────────────────────────────────────────
const AMBER = "#f0a05a";       // accent
const AMBER_DARK = "#46381f";  // in-key (non-home) fill
const AMBER_TEXT = "#f3c79c";  // text on dark-amber
const TEAL = "#5fa194";        // muted-teal accidental marker
const GREY = "#1c1c1c";        // out-of-key (true neutral)
const INK = "#19160a";         // text on solid amber
const SPOKE = "#0f0e17";       // bg-coloured spokes between slices
const MUTED = "#9a96b0";

// ── Wheel geometry (viewBox 0 0 360 360, centre 180,180) ─────────────────────
const C = 180;
const RINGS = {
  outer: { rIn: 113, rOut: 179, name: 146, nameOut: 154, num: 121, div: 131 },
  inner: { rIn: 47, rOut: 109, name: 78, nameOut: 87, num: 57, div: 66 },
};
const GAP = 1.1; // half-gap (deg) → thin bg spokes between slices
const rad = (d) => (d * Math.PI) / 180;
const polar = (r, d) => [+(C + r * Math.cos(rad(d))).toFixed(2), +(C + r * Math.sin(rad(d))).toFixed(2)];
function sector(rIn, rOut, a0, a1) {
  const [xo0, yo0] = polar(rOut, a0), [xo1, yo1] = polar(rOut, a1);
  const [xi1, yi1] = polar(rIn, a1), [xi0, yi0] = polar(rIn, a0);
  return `M${xo0} ${yo0}A${rOut} ${rOut} 0 0 1 ${xo1} ${yo1}L${xi1} ${yi1}A${rIn} ${rIn} 0 0 0 ${xi0} ${yi0}Z`;
}
function arc(r, a0, a1) {
  const [x0, y0] = polar(r, a0), [x1, y1] = polar(r, a1);
  return `M${x0} ${y0}A${r} ${r} 0 0 1 ${x1} ${y1}`;
}
const GEOM = ["outer", "inner"].flatMap((ring) => {
  const R = RINGS[ring];
  return Array.from({ length: 12 }, (_, i) => {
    const ctr = -90 + i * 30, a0 = ctr - 15 + GAP, a1 = ctr + 15 - GAP;
    return {
      ring, i, id: ring + i,
      path: sector(R.rIn, R.rOut, a0, a1),
      name: polar(R.name, ctr), nameOut: polar(R.nameOut, ctr), num: polar(R.num, ctr),
      divider: arc(R.div, ctr - 13, ctr + 13),
    };
  });
});

// ── Chromatic name helper (for beyond-diatonic convenience labels) ───────────
const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const spellPc = (pc, prefer) => (prefer === "flat" ? FLAT_NAMES : SHARP_NAMES)[((pc % 12) + 12) % 12];

// ── tiny utils ───────────────────────────────────────────────────────────────
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const ri = (n) => Math.floor(Math.random() * n);
const shuffle = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = ri(i + 1);[x[i], x[j]] = [x[j], x[i]]; } return x; };

// ── Audio ────────────────────────────────────────────────────────────────────
// iOS silent-switch bypass (toolbox standard, see root CLAUDE.md → Audio).
// Layer 1 (iOS 16.4+): declare real media playback — Web Audio then ignores
// the hardware ringer switch, same as the Music app. Feature-detected.
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* no-op */ }
// Layer 2 (older iOS): the "playback" promotion from a real <audio> element
// only holds while it is PLAYING, so keep a silent element looping for the
// life of the page (a fire-once silent MP3 does not stick — don't regress).
const SILENT_MP3 = "data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4LjI5LjEwMAAAAAAAAAAAAAAA/+M4wAAAAAAAAAAAAFhpbmcAAAAPAAAAAwAAA7AAqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq1tbW1tbW1tbW1tbW1tbW1tbW1tbW1tbW1tb////////////////////////////////////////////////////////////////AAAA8ExBTUUzLjk5LjVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";
let _silentLoop = null;
function startSilentLoop() {
  if (navigator.audioSession || !/iphone|ipad|ipod/i.test(navigator.userAgent)) return;
  try {
    if (!_silentLoop) { _silentLoop = new Audio(SILENT_MP3); _silentLoop.loop = true; }
    if (_silentLoop.paused) { // must run inside a user gesture — callers are tap handlers
      const p = _silentLoop.play(); if (p && p.catch) p.catch(() => { _silentLoop = null; });
    }
  } catch (e) { _silentLoop = null; }
}
function useAudio() {
  const ref = useRef(null);
  const busRef = useRef(null);
  const ctx = () => {
    startSilentLoop(); // re-checked every play: iOS pauses media on backgrounding
    if (!ref.current) ref.current = new (window.AudioContext || window.webkitAudioContext)();
    if (ref.current.state === "suspended") ref.current.resume();
    return ref.current;
  };
  // Shared output bus: every voice runs through one gain → gentle limiter →
  // destination. Keeps the level even whether you tap a single chord or jam a
  // fast run of overlapping ones (their tails no longer stack up and swell).
  const bus = (c) => {
    if (!busRef.current || busRef.current.context !== c) {
      const g = c.createGain(); g.gain.value = 1;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -10; comp.knee.value = 20; comp.ratio.value = 4;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      g.connect(comp); comp.connect(c.destination);
      busRef.current = g;
    }
    return busRef.current;
  };
  const voice = (c, freqs, t0, dur) => {
    const master = c.createGain();
    master.connect(bus(c));
    master.gain.setValueAtTime(0.0001, t0);
    master.gain.exponentialRampToValueAtTime(0.2, t0 + 0.02);
    master.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    freqs.forEach((f) => {
      const o = c.createOscillator(); o.type = "triangle"; o.frequency.value = f;
      const g = c.createGain(); g.gain.value = 1 / freqs.length;
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur);
    });
  };
  const loopRef = useRef(null);
  const idleRef = useRef({ timer: null, end: 0 });
  const stopLoop = () => { if (loopRef.current) { loopRef.current.stop = true; loopRef.current = null; } };
  // Release the audio session once nothing is sounding, so iOS stops showing
  // "now playing" after the sound ends. Suspending deactivates the playback
  // session; the ctx() getter resumes it on the next tap (the silent-switch
  // bypass still applies while actually playing). Re-armed on every play —
  // including each loop pass — so an active loop never suspends mid-play.
  const bumpIdle = (c, end) => {
    const r = idleRef.current;
    r.end = Math.max(r.end, end);
    if (r.timer) clearTimeout(r.timer);
    r.timer = setTimeout(() => {
      r.timer = null;
      if (loopRef.current) return;               // a loop is still running
      if (c.currentTime < r.end - 0.05) return;  // more sound is still scheduled
      if (c.state === "running") c.suspend().catch(() => {});
    }, Math.max(0, (r.end - c.currentTime) * 1000) + 400);
  };
  const schedulePass = (c, items, t0, beat) => {
    let t = t0;
    items.forEach((it) => {
      const f = chordFreqs(it.rootPc, it.quality);
      voice(c, f, t, beat * 1.9);
      voice(c, f, t + beat, beat * 1.9);
      t += beat * 2;
    });
    bumpIdle(c, t);
    return t;
  };
  return {
    chord: (pc, q) => {
      // One envelope for the whole triad (like the loop) so a tapped chord is
      // the same loudness as a looped one — previously each note was its own
      // full-level voice, making taps ~3x louder. Light arpeggio via staggered
      // note starts.
      const c = ctx(), freqs = chordFreqs(pc, q), t0 = c.currentTime + 0.02, dur = 1.3;
      const master = c.createGain(); master.connect(bus(c));
      master.gain.setValueAtTime(0.0001, t0);
      master.gain.exponentialRampToValueAtTime(0.2, t0 + 0.03);
      master.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      freqs.forEach((f, i) => {
        const o = c.createOscillator(); o.type = "triangle"; o.frequency.value = f;
        const g = c.createGain(); g.gain.value = 1 / freqs.length;
        o.connect(g); g.connect(master); o.start(t0 + i * 0.05); o.stop(t0 + dur);
      });
      bumpIdle(c, t0 + dur);
    },
    sequence: (items, bpm) => { stopLoop(); const c = ctx(); schedulePass(c, items, c.currentTime + 0.05, 60 / bpm); },
    loop: (items, bpm, onStop) => {
      stopLoop();
      const c = ctx(); const beat = 60 / bpm;
      const handle = { stop: false }; loopRef.current = handle;
      let next = c.currentTime + 0.05;
      const tick = () => {
        if (handle.stop) { onStop(); return; }
        next = schedulePass(c, items, next, beat);
        const wait = (next - c.currentTime - 0.1) * 1000;
        setTimeout(() => tick(), Math.max(wait, 50));
      };
      tick();
    },
    stopLoop,
  };
}

// ── The wheel ────────────────────────────────────────────────────────────────
function Wheel({ home, tg, locked, flash }) {
  const chords = diatonic(home.ring, home.index);
  const cmap = {}; chords.forEach((ch) => { cmap[ch.ring + ch.index] = ch; });
  const homeId = (home.ring === "minor" ? "inner" : "outer") + home.index;
  // A tapped wedge briefly flashes: bright (light amber) if it's in the current
  // key, dim/muted if it's outside it.
  const flashInKey = flash && (flash.id === homeId || !!cmap[flash.id]);
  const accSet = new Set(tg.sharps ? accidentalPositions(home.index).map((a) => "outer" + a.index) : []);
  return (
    <svg viewBox="0 0 360 360" role="img" aria-label={`Circle of fifths, home key ${keyName(home.ring, home.index)}`}>
      {GEOM.map((g) => {
        const isHome = g.id === homeId;
        const ch = cmap[g.id];
        const active = isHome || (tg.chords && ch);
        const fill = isHome ? AMBER : active ? AMBER_DARK : GREY;
        const label = g.ring === "outer" ? MAJ[g.i] : MIN[g.i];
        const color = isHome ? INK : active ? AMBER_TEXT : MUTED;
        const np = tg.numbers ? g.nameOut : g.name;
        const showNum = tg.numbers && active && ch;
        return (
          <g key={g.id} className="cof-slice" data-ring={g.ring} data-i={g.i}>
            <path d={g.path} fill={fill} stroke={SPOKE} strokeWidth="0.5" />
            {flash && flash.id === g.id && (
              <path key={flash.n} d={g.path} className={"cof-flashpath " + (flashInKey ? "in" : "out")}
                style={{ fill: flashInKey ? "#ffe8cf" : "#7c7994" }} />
            )}
            {g.ring === "outer" && accSet.has(g.id) && (
              <path d={g.path} fill="none" stroke={TEAL} strokeWidth="1.5" strokeDasharray="3 3" strokeLinejoin="round" />
            )}
            {showNum && (
              <path d={g.divider} fill="none" stroke={color} strokeWidth="1" opacity="0.55" />
            )}
            <text x={np[0]} y={np[1]} textAnchor="middle" dominantBaseline="central"
              fill={color} style={{ font: `700 ${g.ring === "outer" ? 15 : 12.5}px var(--font-heading)` }}>{label}</text>
            {showNum && (
              <text x={g.num[0]} y={g.num[1]} textAnchor="middle" dominantBaseline="central"
                fill={isHome ? INK : "#caa784"} style={{ font: `600 ${g.ring === "outer" ? 10 : 9}px var(--font-heading)`, letterSpacing: "-0.02em" }}>{ch.roman}</text>
            )}
          </g>
        );
      })}
      {/* Centre: tap to lock/unlock the wheel (only wired up in the Circle tab,
          where `locked` is defined). Locked = amber ring + inward glow + a small
          LOCKED badge; the key letter + MAJOR/MINOR stay put (no reflow). */}
      <g className={locked === undefined ? undefined : "cof-center"}
        role={locked === undefined ? undefined : "button"} tabIndex={locked === undefined ? undefined : 0}
        aria-label={locked === undefined ? undefined : (locked ? "Unlock the wheel" : "Lock the wheel to jam over this key")}>
        <circle cx="180" cy="180" r="46" fill="#141320" stroke={locked ? AMBER : "#2a2840"} strokeWidth={locked ? 2 : 1} />
        {locked && (
          <>
            <defs>
              <radialGradient id="cofLockGlow" cx="0.5" cy="0.5" r="0.5">
                <stop offset="76%" stopColor={AMBER} stopOpacity="0" />
                <stop offset="100%" stopColor={AMBER} stopOpacity="0.26" />
              </radialGradient>
            </defs>
            <circle cx="180" cy="180" r="45" fill="url(#cofLockGlow)" />
          </>
        )}
        <text x="180" y="173" textAnchor="middle" dominantBaseline="central" fill="var(--text-strong)"
          style={{ font: "800 30px var(--font-display)" }}>{home.ring === "minor" ? MIN_ROOT[home.index] : MAJ[home.index]}</text>
        <text x="180" y="197" textAnchor="middle" dominantBaseline="central" fill={MUTED}
          style={{ font: "600 10px var(--font-mono)", letterSpacing: "1.5px" }}>{home.ring === "minor" ? "MINOR" : "MAJOR"}</text>
        {locked && (
          <text x="180" y="212" textAnchor="middle" dominantBaseline="central" fill={AMBER}
            style={{ font: "700 6.5px var(--font-heading)", letterSpacing: "1.2px" }}>🔒 LOCKED</text>
        )}
      </g>
    </svg>
  );
}

const Toggle = ({ on, onClick, children }) => (
  <button className={`cof-toggle${on ? " on" : ""}`} aria-pressed={on} onClick={onClick}>{children}</button>
);

// ── Circle tab ───────────────────────────────────────────────────────────────
function CircleTab({ home, setHome, tg, setTg, audio, locked, setLocked }) {
  const chords = diatonic(home.ring, home.index);
  const [flash, setFlash] = useState(null); // { id, n } — brief tap feedback on a wedge
  const flashSeq = useRef(0);
  const pick = (ring, i) => {
    // Always play the tapped chord — even out-of-key wedges. Only move the home
    // key (and thus the highlights + numerals) when the wheel is unlocked.
    audio.chord(ring === "outer" ? MAJ_PC[i] : MIN_PC[i], ring === "outer" ? "maj" : "min");
    if (!locked) setHome({ ring: ring === "outer" ? "major" : "minor", index: i });
  };
  return (
    <div className="cof-pad">
      <div className="cof-toggles">
        <Toggle on={tg.chords} onClick={() => setTg((t) => ({ ...t, chords: !t.chords }))}>Chords</Toggle>
        <Toggle on={tg.numbers} onClick={() => setTg((t) => ({ ...t, numbers: !t.numbers }))}>Numbers</Toggle>
        <Toggle on={tg.sharps} onClick={() => setTg((t) => ({ ...t, sharps: !t.sharps }))}>♯ / ♭</Toggle>
      </div>
      <div className="cof-wheelwrap" onClick={(e) => {
        if (e.target.closest(".cof-center")) { setLocked((l) => !l); return; }
        const g = e.target.closest(".cof-slice"); if (!g) return;
        setFlash({ id: g.dataset.ring + g.dataset.i, n: ++flashSeq.current });
        pick(g.dataset.ring, +g.dataset.i);
      }}>
        <Wheel home={home} tg={tg} locked={locked} flash={flash} />
      </div>
      <div className="cof-readout">
        <div className="cof-readhead">
          <strong>{keyName(home.ring, home.index)}</strong>
          <span>{signatureText(home.index)}</span>
        </div>
        {tg.chords && (
          <div className="cof-chordline">
            {chords.map((ch) => (
              <button key={ch.roman} className="cof-chip" onClick={() => audio.chord(ch.rootPc, ch.quality)}>
                <b>{ch.roman}</b>{ch.name}
              </button>
            ))}
          </div>
        )}
        {tg.sharps && <div className="cof-legend"><span className="cof-dash" /> note that gets ♯/♭ in this key</div>}
        <div className="cof-hint">{locked
          ? "🔒 Key locked — tap wedges to hear chords without changing the key. Tap the centre to unlock."
          : "Tap a wedge to set its key and hear it. Tap the centre to lock the key and jam over its chords."}</div>
      </div>
    </div>
  );
}

// ── Learn tab ────────────────────────────────────────────────────────────────
function LearnTab({ home, setHome, audio }) {
  const rows = MAJ.map((_, c) => {
    const s = SIGNATURE[c];
    return {
      key: MAJ[c],
      sig: s.count === 0 ? "—" : `${s.count}${s.type === "sharp" ? "♯" : "♭"}`,
      notes: accidentalPositions(c).map((a) => a.name).join(" ") || "—",
      rel: MIN[c],
    };
  });
  return (
    <div className="cof-pad">
      <div className="cof-card">
        <h3>What the circle is</h3>
        <p>Step <b>clockwise</b> and every key is a <b>fifth</b> higher — and gains <b>one sharp</b>.
          Step <b>counter-clockwise</b> and you drop a fifth and gain <b>one flat</b>. Twelve steps bring you home.</p>
        <p>The <b>inner ring</b> is each key’s <b>relative minor</b> — same notes, same sharps/flats, darker mood
          (C major and A minor share everything).</p>
        <p>Neighbours sound related because they share almost all their notes — which is exactly why the circle is
          a map for <b>chords, key signatures and key changes</b> all at once.</p>
      </div>

      <div className="cof-card">
        <h3>See it live</h3>
        <p className="cof-dim">Tap any wedge — the centre shows the key, the amber cluster is its chords.</p>
        <div className="cof-wheelwrap cof-wheel-sm" onClick={(e) => {
          const g = e.target.closest(".cof-slice");
          if (g) { const ring = g.dataset.ring, i = +g.dataset.i; setHome({ ring: ring === "outer" ? "major" : "minor", index: i }); audio.chord(ring === "outer" ? MAJ_PC[i] : MIN_PC[i], ring === "outer" ? "maj" : "min"); }
        }}>
          <Wheel home={home} tg={{ chords: true, numbers: true, sharps: false }} />
        </div>
      </div>

      <div className="cof-card">
        <h3>Reading sharps &amp; flats from the circle</h3>
        <p>The circle itself tells you which notes are sharp or flat in any key — no memorising needed.</p>

        <div className="cof-trick">
          <div className="cof-trick-label">♯ Sharps — start at <b>F</b>, walk clockwise</div>
          <div className="cof-trick-row">
            {["F", "C", "G", "D", "A", "E"].map((n, k) => (
              <span key={n} className="cof-trick-step">
                <span className="cof-ordpip">{n}</span>
                <span className="cof-trick-num">{k + 1}♯</span>
              </span>
            ))}
          </div>
          <p className="cof-trick-ex">
            <b>D major</b> has 2 sharps → first 2 from F: <span className="cof-ordpip" style={{ fontSize: "11px", padding: "2px 5px" }}>F♯</span>{" "}
            <span className="cof-ordpip" style={{ fontSize: "11px", padding: "2px 5px" }}>C♯</span>
          </p>
        </div>

        <div className="cof-trick">
          <div className="cof-trick-label">♭ Flats — start at <b>B</b>, walk counter-clockwise</div>
          <div className="cof-trick-row">
            {["B", "E", "A", "D", "G", "C"].map((n, k) => (
              <span key={n} className="cof-trick-step">
                <span className="cof-ordpip flat">{n}</span>
                <span className="cof-trick-num">{k + 1}♭</span>
              </span>
            ))}
          </div>
          <p className="cof-trick-ex">
            <b>D♭ major</b> has 5 flats → first 5 from B: <span className="cof-ordpip flat" style={{ fontSize: "11px", padding: "2px 5px" }}>B♭</span>{" "}
            <span className="cof-ordpip flat" style={{ fontSize: "11px", padding: "2px 5px" }}>E♭</span>{" "}
            <span className="cof-ordpip flat" style={{ fontSize: "11px", padding: "2px 5px" }}>A♭</span>{" "}
            <span className="cof-ordpip flat" style={{ fontSize: "11px", padding: "2px 5px" }}>D♭</span>{" "}
            <span className="cof-ordpip flat" style={{ fontSize: "11px", padding: "2px 5px" }}>G♭</span>
          </p>
        </div>

        <p className="cof-dim">F and B sit on opposite sides of C — sharps go one way, flats go the other. The circle does the work for you.</p>
      </div>

      <div className="cof-card">
        <h3>Reference table</h3>
        <table className="cof-table">
          <thead><tr><th>Key</th><th>Signature</th><th>Sharps / flats</th><th>Rel. minor</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}><td><b>{r.key}</b></td><td>{r.sig}</td><td className="cof-mono">{r.notes}</td><td>{r.rel}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

// ── Write tab ────────────────────────────────────────────────────────────────
const MAJ_TEMPLATES = [
  { name: "Pop I–V–vi–IV", romans: ["I", "V", "vi", "IV"] },
  { name: "Jazz ii–V–I", romans: ["ii", "V", "I"] },
  { name: "’50s I–vi–IV–V", romans: ["I", "vi", "IV", "V"] },
  { name: "Anthem vi–IV–I–V", romans: ["vi", "IV", "I", "V"] },
];
const MIN_TEMPLATES = [
  { name: "Minor pop i–♭VI–♭III–♭VII", romans: ["i", "VI", "III", "VII"] },
  { name: "Lament i–iv–v–i", romans: ["i", "iv", "v", "i"] },
  { name: "Drive i–♭VII–♭VI–♭VII", romans: ["i", "VII", "VI", "VII"] },
];

function modulations(home) {
  const c = home.index, out = [];
  out.push({ to: `${MAJ[(c + 1) % 12]} major`, why: "Dominant — up a fifth, shares 6 of 7 notes. The smoothest lift.", pivot: "Pivot: your V is the new key’s I." });
  out.push({ to: `${MAJ[(c + 11) % 12]} major`, why: "Subdominant — down a fifth, shares 6 of 7 notes. Relaxed.", pivot: "Pivot: your IV is the new key’s I." });
  if (home.ring !== "minor") {
    out.push({ to: `${MIN_ROOT[c]} minor`, why: "Relative minor — identical notes, darker mood.", pivot: "Pivot: any chord (the sets are the same)." });
    const pj = MIN_ROOT.indexOf(MAJ[c]);
    if (pj >= 0) out.push({ to: `${MIN_ROOT[pj]} minor`, why: "Parallel minor — same tonic, sudden mood flip.", pivot: "Pivot: the shared V chord." });
  } else {
    out.push({ to: `${MAJ[c]} major`, why: "Relative major — identical notes, brighter mood.", pivot: "Pivot: any chord (the sets are the same)." });
    const pj = MAJ.indexOf(MIN_ROOT[c]);
    if (pj >= 0) out.push({ to: `${MAJ[pj]} major`, why: "Parallel major — same tonic, brighten the room.", pivot: "Pivot: the shared V chord." });
  }
  return out;
}

function beyondDiatonic(home) {
  const c = home.index;
  if (home.ring !== "minor") {
    const T = MAJ_PC[c], pref = SIGNATURE[c].type === "sharp" ? "sharp" : "flat";
    return [
      { deg: "iv", name: spellPc((T + 5) % 12, pref) + "m", note: "Borrowed minor iv — a wistful shadow over the IV." },
      { deg: "♭VI", name: spellPc((T + 8) % 12, pref), note: "Borrowed ♭VI — bold, cinematic lift." },
      { deg: "♭VII", name: spellPc((T + 10) % 12, pref), note: "♭VII — Mixolydian / rock cadence back home." },
      { deg: "V/V", name: spellPc((T + 2) % 12, "sharp") + "7", note: "Secondary dominant — pulls hard into the V." },
      { deg: "V/vi", name: spellPc((T + 4) % 12, "sharp") + "7", note: "Secondary dominant — tonicises the vi." },
    ];
  }
  const T = MIN_PC[c], pref = SIGNATURE[c].type === "sharp" ? "sharp" : "flat";
  return [
    { deg: "V (major)", name: spellPc((T + 7) % 12, "sharp") + "7", note: "Raise the 7th for a strong major V7 → i." },
    { deg: "♭II", name: spellPc((T + 1) % 12, pref), note: "Neapolitan — dramatic pre-dominant." },
    { deg: "IV (major)", name: spellPc((T + 5) % 12, pref), note: "Borrowed major IV — a Dorian brightening." },
    { deg: "vii°7", name: spellPc((T + 11) % 12, "sharp") + "°7", note: "Leading-tone diminished — tense pull to i." },
  ];
}

function WriteTab({ home, setHome, audio }) {
  const chords = diatonic(home.ring, home.index);
  const byRoman = {}; chords.forEach((ch) => { byRoman[ch.roman] = ch; });
  const [seq, setSeq] = useState([]);
  const [looping, setLooping] = useState(false);
  const [bpm, setBpm] = useState(72);
  const templates = home.ring === "minor" ? MIN_TEMPLATES : MAJ_TEMPLATES;
  const loadTemplate = (romans) => setSeq(romans.map((r) => byRoman[r]).filter(Boolean));
  useEffect(() => { return () => audio.stopLoop(); }, []);
  return (
    <div className="cof-pad">
      <div className="cof-card">
        <h3>Progression builder <span className="cof-dim">· {keyName(home.ring, home.index)}</span></h3>
        <p className="cof-dim">Tap chords to add them, then play the loop. Change the home key on the Circle tab.</p>
        <div className="cof-palette">
          {chords.map((ch) => (
            <button key={ch.roman} className="cof-pchord" onClick={() => { setSeq((s) => [...s, ch]); audio.chord(ch.rootPc, ch.quality); }}>
              <span className="cof-prom">{ch.roman}</span><span>{ch.name}</span>
            </button>
          ))}
        </div>
        <div className="cof-seq">
          {seq.length === 0 ? <span className="cof-dim">Your progression appears here…</span> :
            seq.map((ch, k) => (
              <button key={k} className="cof-seqchip" title="Remove" onClick={() => setSeq((s) => s.filter((_, j) => j !== k))}>
                <b>{ch.roman}</b> {ch.name} <span className="cof-x">×</span>
              </button>
            ))}
        </div>
        <div className="cof-btnrow">
          <button className="fw-btn fw-btn-primary" disabled={!seq.length} onClick={() => { setLooping(false); audio.sequence(seq, +bpm || 72); }}>▶ Play</button>
          <button className="fw-btn fw-btn-primary" disabled={!seq.length} style={looping ? { background: '#ef4444' } : {}} onClick={() => {
            if (looping) { audio.stopLoop(); setLooping(false); } else { setLooping(true); audio.loop(seq, +bpm || 72, () => setLooping(false)); }
          }}>{looping ? "■ Stop" : "🔁 Loop"}</button>
          <button className="fw-btn fw-btn-ghost" disabled={!seq.length} onClick={() => { audio.stopLoop(); setLooping(false); setSeq([]); }}>Clear</button>
          <label className="cof-bpm"><input type="number" min={40} max={200} value={bpm} onChange={(e) => setBpm(e.target.value)} onBlur={() => { const n = Math.max(40, Math.min(200, +bpm || 72)); setBpm(n); }} /> BPM</label>
        </div>
        <div className="cof-templates">
          {templates.map((t) => <button key={t.name} className="cof-tmpl" onClick={() => loadTemplate(t.romans)}>{t.name}</button>)}
        </div>
      </div>

      <div className="cof-card">
        <h3>Modulation — closest keys</h3>
        <p className="cof-dim">The easiest places to change key from {keyName(home.ring, home.index)}.</p>
        {modulations(home).map((m) => (
          <div key={m.to} className="cof-modrow">
            <div className="cof-modto">{m.to}</div>
            <div className="cof-modwhy">{m.why}<br /><span className="cof-pivot">{m.pivot}</span></div>
          </div>
        ))}
      </div>

      <div className="cof-card">
        <h3>Beyond the key</h3>
        <p className="cof-dim">Chromatic colours that still resolve home. The numeral is the idea; the name is for this key.</p>
        {beyondDiatonic(home).map((b) => (
          <div key={b.deg} className="cof-modrow">
            <div className="cof-modto cof-bd">{b.deg}<span className="cof-bdname">{b.name}</span></div>
            <div className="cof-modwhy">{b.note}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Quiz tab ─────────────────────────────────────────────────────────────────
const QUIZ_MODES = [
  { id: "mixed", label: "Mixed" },
  { id: "chords", label: "Chords in a key" },
  { id: "accidentals", label: "Sharps / flats" },
  { id: "relmin", label: "Relative minor" },
  { id: "namekey", label: "Name the key" },
];
const QUIZ_LENGTH = 10;

function genQuestion(mode) {
  if (mode === "mixed") mode = ["chords", "accidentals", "relmin", "namekey"][ri(4)];
  if (mode === "chords") {
    const c = ri(12);
    const set = diatonicMajor(c);
    const pickRoman = ["ii", "iii", "IV", "V", "vi", "vii°"][ri(6)];
    const correct = set.find((x) => x.roman === pickRoman).name;
    const pool = new Set(set.map((x) => x.name));
    diatonicMajor((c + 1) % 12).forEach((x) => pool.add(x.name));
    diatonicMajor((c + 11) % 12).forEach((x) => pool.add(x.name));
    pool.delete(correct);
    const opts = shuffle([correct, ...shuffle([...pool]).slice(0, 3)]);
    return { q: `In ${MAJ[c]} major, what is the ${pickRoman} chord?`, opts, correct, why: `${MAJ[c]} major: ${set.map((x) => x.roman + " " + x.name).join(" · ")}.` };
  }
  if (mode === "accidentals") {
    const c = 1 + ri(11); // skip C (no accidentals) for a better question
    const s = SIGNATURE[c];
    const correct = `${s.count} ${s.count === 1 ? s.type : s.type + "s"}`;
    const pool = new Set();
    while (pool.size < 6) { const n = ri(7), t = Math.random() < 0.5 ? "sharp" : "flat"; if (n > 0) pool.add(`${n} ${n === 1 ? t : t + "s"}`); }
    pool.delete(correct);
    const opts = shuffle([correct, ...[...pool].slice(0, 3)]);
    return { q: `How many accidentals does ${MAJ[c]} major have?`, opts, correct, why: `${MAJ[c]} major — ${signatureText(c)}.` };
  }
  if (mode === "relmin") {
    const c = ri(12);
    const correct = `${MIN_ROOT[c]} minor`;
    const pool = shuffle(MIN_ROOT.filter((_, j) => j !== c)).slice(0, 3).map((r) => `${r} minor`);
    return { q: `What is the relative minor of ${MAJ[c]} major?`, opts: shuffle([correct, ...pool]), correct, why: `${MAJ[c]} major and ${correct} share the same key signature (${signatureText(c)}).` };
  }
  // namekey
  const c = 1 + ri(11);
  const s = SIGNATURE[c];
  const correct = `${MAJ[c]} major`;
  const pool = shuffle(MAJ.filter((_, j) => j !== c)).slice(0, 3).map((m) => `${m} major`);
  return { q: `Which major key has ${s.count} ${s.count === 1 ? s.type : s.type + "s"}?`, opts: shuffle([correct, ...pool]), correct, why: `${correct} — ${signatureText(c)}.` };
}

// Settings, the toolbox's standard layout (Nov 2026): the Ko-fi banner, then
// text size, then About. The circle's own choices (home key, toggles, lock)
// are remembered as you use them, so there is nothing else to set here.
function SettingsTab() {
  return (
    <div style={{ padding: "14px 2px" }}>
      <SupportBanner />
      <TextSizeSetting accent={AMBER} ink={INK} />
      <AboutCard buildId={BUILD_ID} accent={AMBER} ink={INK} />
    </div>
  );
}

function QuizTab() {
  const [mode, setMode] = useState("mixed");
  const [q, setQ] = useState(() => genQuestion("mixed"));
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState(0);
  const [qNum, setQNum] = useState(1);
  const [done, setDone] = useState(false);

  const choose = (opt) => {
    if (picked) return;
    setPicked(opt);
    if (opt === q.correct) setScore((s) => s + 1);
  };
  const advance = () => {
    if (qNum >= QUIZ_LENGTH) { setDone(true); return; }
    setQNum((n) => n + 1); setPicked(null); setQ(genQuestion(mode));
  };
  const reset = (m) => { setMode(m); setScore(0); setQNum(1); setPicked(null); setDone(false); setQ(genQuestion(m)); };

  const modeRow = (
    <div className="cof-quizmodes">
      {QUIZ_MODES.map((m) => (
        <button key={m.id} className={`cof-toggle${mode === m.id ? " on" : ""}`} onClick={() => reset(m.id)}>{m.label}</button>
      ))}
    </div>
  );

  if (done) {
    const pct = Math.round((score / QUIZ_LENGTH) * 100);
    const msg = pct === 100 ? "Perfect round! 🏆" : pct >= 80 ? "Strong work! 🎉" : pct >= 50 ? "Getting there 👍" : "Keep practising 🎯";
    return (
      <div className="cof-pad">
        {modeRow}
        <div className="cof-card cof-endscreen">
          <div className="cof-endtitle">Round complete</div>
          <div className="cof-endscore">{score}<span>/{QUIZ_LENGTH}</span></div>
          <div className="cof-endpct">{pct}%</div>
          <div className="cof-endmsg">{msg}</div>
          <button className="fw-btn fw-btn-primary" onClick={() => reset(mode)}>Play again</button>
          <div className="cof-enddim">…or pick another mode above.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="cof-pad">
      {modeRow}
      <div className="cof-card">
        <div className="cof-quizmeta"><span>Question {qNum} of {QUIZ_LENGTH}</span><span>Score {score}</span></div>
        <div className="cof-progress"><div style={{ width: `${((qNum - (picked ? 0 : 1)) / QUIZ_LENGTH) * 100}%` }} /></div>
        <div className="cof-quizq">{q.q}</div>
        <div className="cof-quizopts">
          {q.opts.map((o) => {
            let cls = "cof-opt";
            if (picked) { if (o === q.correct) cls += " right"; else if (o === picked) cls += " wrong"; }
            return <button key={o} className={cls} disabled={!!picked} onClick={() => choose(o)}>{o}</button>;
          })}
        </div>
        {picked && (
          <div className="cof-quizfb">
            <div className={picked === q.correct ? "cof-ok" : "cof-no"}>{picked === q.correct ? "✓ Correct" : `✗ Answer: ${q.correct}`}</div>
            <p className="cof-dim">{q.why}</p>
            <button className="fw-btn fw-btn-primary" onClick={advance}>{qNum >= QUIZ_LENGTH ? "See results →" : "Next →"}</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── App ──────────────────────────────────────────────────────────────────────
const TABS = [
  { id: "learn", icon: "📖", label: "Learn" },
  { id: "circle", icon: "🧭", label: "Circle" },
  { id: "write", icon: "✍️", label: "Write" },
  { id: "quiz", icon: "❓", label: "Quiz" },
  { id: "settings", icon: "⚙️", label: "Settings" },
];

export default function App() {
  const [tab, setTab] = useState("circle");
  const [home, setHome] = useState(() => store.get("cof_home", { ring: "major", index: 0 }));
  const [tg, setTg] = useState(() => store.get("cof_tg", { chords: true, numbers: false, sharps: false }));
  const [locked, setLocked] = useState(() => store.get("cof_lock", false));
  const audio = useAudio();
  useEffect(() => store.set("cof_home", home), [home]);
  useEffect(() => store.set("cof_tg", tg), [tg]);
  useEffect(() => store.set("cof_lock", locked), [locked]);
  useEffect(() => { window.scrollTo(0, 0); }, []);

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontFamily: "var(--font-body)", WebkitFontSmoothing: "antialiased", "--accent": AMBER, "--accent-ink": INK }}>
      <style>{STYLES}</style>
      <AppHeader toolKey="circle" />
      <TabBar toolKey="circle" accent={AMBER} tabs={TABS} active={tab} onChange={setTab} />
      <main className="fw-app-shell">
        {tab === "learn" && <LearnTab home={home} setHome={setHome} audio={audio} />}
        {tab === "circle" && <CircleTab home={home} setHome={setHome} tg={tg} setTg={setTg} audio={audio} locked={locked} setLocked={setLocked} />}
        {tab === "write" && <WriteTab home={home} setHome={setHome} audio={audio} />}
        {tab === "quiz" && <QuizTab />}
        {tab === "settings" && <SettingsTab />}
      </main>
    </div>
  );
}

// ── Styles (scoped cof-*; pseudo-classes need a stylesheet) ───────────────────
const STYLES = `
.cof-pad { padding: 14px 14px calc(30px + env(safe-area-inset-bottom, 0px)); }
.cof-toggles, .cof-quizmodes { display:flex; flex-wrap:wrap; gap:8px; justify-content:center; }
.cof-toggles { margin: 2px 0 24px; }
.cof-quizmodes { margin-bottom: 14px; }
.cof-toggle { font:700 13px var(--font-heading); padding:8px 14px; border:1px solid var(--border); border-radius:var(--r-pill); background:transparent; color:var(--muted); cursor:pointer; transition:.16s; }
.cof-toggle:hover { color:var(--text); border-color:var(--border-2); }
.cof-toggle.on { background:var(--accent); color:var(--accent-ink); border-color:var(--accent); }
.cof-wheelwrap { display:flex; justify-content:center; }
.cof-wheelwrap svg { width:min(94vw, 440px); height:auto; }
.cof-wheel-sm svg { width:min(72vw, 300px); }
.cof-slice { cursor:pointer; }
.cof-slice text { pointer-events:none; user-select:none; }
.cof-slice:hover path { filter:brightness(1.18); }
.cof-center { cursor:pointer; }
.cof-center text { pointer-events:none; user-select:none; }
.cof-center:hover circle { filter:brightness(1.4); }
.cof-flashpath { pointer-events:none; opacity:0; }
.cof-flashpath.in { animation: cofFlashIn 340ms ease-out forwards; }
.cof-flashpath.out { animation: cofFlashOut 380ms ease-out forwards; }
@keyframes cofFlashIn { from { opacity:0.62; } to { opacity:0; } }
@keyframes cofFlashOut { from { opacity:0.4; } to { opacity:0; } }
@media (prefers-reduced-motion: reduce) { .cof-flashpath.in, .cof-flashpath.out { animation:none; } }
.cof-readout { margin-top:20px; min-height:128px; text-align:center; }
.cof-readhead { display:flex; flex-wrap:wrap; gap:6px 10px; align-items:baseline; justify-content:center; }
.cof-readhead strong { font:600 var(--fs-xl)/1 var(--font-display); color:var(--text-strong); }
.cof-readhead span { font:500 var(--fs-sm) var(--font-mono); color:var(--muted); }
.cof-chordline { display:flex; flex-wrap:wrap; gap:4px; justify-content:center; margin-top:12px; }
.cof-chip { font:600 10.5px var(--font-mono); padding:4px 6px; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--surface-2); color:var(--text); cursor:pointer; transition:.16s; white-space:nowrap; }
.cof-chip:hover { border-color:var(--accent); }
.cof-chip b { color:var(--accent); margin-right:3px; }
.cof-legend { display:flex; align-items:center; gap:8px; justify-content:center; margin-top:12px; color:var(--muted); font:500 12px var(--font-mono); }
.cof-dash { width:24px; border-top:2px dashed ${TEAL}; display:inline-block; }
.cof-hint { text-align:center; color:var(--faint); font-size:var(--fs-xs); margin-top:14px; line-height:1.5; }
.cof-card { background:var(--surface); border:1px solid var(--border); border-radius:var(--r-lg); padding:16px 18px; margin-bottom:14px; }
.cof-card h3 { font:600 var(--fs-lg) var(--font-heading); color:var(--text-strong); margin:0 0 10px; }
.cof-card p { font-size:var(--fs-sm); line-height:1.6; color:var(--text); margin:0 0 10px; }
.cof-card p:last-child { margin-bottom:0; }
.cof-card b { color:var(--text-strong); }
.cof-dim { color:var(--muted) !important; }
.cof-orderrow { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:6px 0; }
.cof-ordlbl { font:700 var(--fs-xs) var(--font-heading); color:var(--muted); width:46px; }
.cof-ordpip { font:700 13px var(--font-mono); color:var(--accent); background:var(--surface-2); border:1px solid var(--border); border-radius:var(--r-sm); padding:3px 7px; }
.cof-ordpip.flat { color:${TEAL}; }
.cof-trick { background:var(--surface-2); border:1px solid var(--border); border-radius:var(--r-md); padding:12px 14px; margin:10px 0; }
.cof-trick-label { font:700 var(--fs-sm) var(--font-heading); color:var(--text); margin-bottom:8px; }
.cof-trick-row { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px; }
.cof-trick-step { display:flex; flex-direction:column; align-items:center; gap:3px; }
.cof-trick-num { font:600 var(--fs-xs) var(--font-mono); color:var(--muted); }
.cof-trick-ex { font-size:var(--fs-sm); color:var(--text); margin:0; display:flex; flex-wrap:wrap; align-items:center; gap:4px; }
.cof-table { width:100%; border-collapse:collapse; margin-top:12px; font-size:var(--fs-sm); }
.cof-table th { text-align:left; font:700 var(--fs-xs) var(--font-heading); color:var(--muted); padding:6px 8px; border-bottom:1px solid var(--border); }
.cof-table td { padding:6px 8px; border-bottom:1px solid var(--surface-3); color:var(--text); }
.cof-table td b { color:var(--accent); }
.cof-mono { font-family:var(--font-mono); color:var(--muted); }
.cof-palette { display:grid; grid-template-columns:repeat(auto-fit, minmax(58px,1fr)); gap:7px; margin:4px 0 12px; }
.cof-pchord { display:flex; flex-direction:column; align-items:center; gap:2px; padding:8px 4px; border:1px solid var(--border); border-radius:var(--r-md); background:var(--surface-2); color:var(--text); cursor:pointer; transition:.16s; }
.cof-pchord:hover { border-color:var(--accent); transform:translateY(-1px); }
.cof-prom { font:700 var(--fs-xs) var(--font-mono); color:var(--accent); }
.cof-pchord span:last-child { font:600 var(--fs-sm) var(--font-heading); }
.cof-seq { display:flex; flex-wrap:wrap; gap:7px; min-height:38px; align-items:center; padding:8px; background:var(--surface-2); border:1px dashed var(--border); border-radius:var(--r-md); }
.cof-seqchip { font:600 12px var(--font-mono); padding:6px 9px; border:1px solid var(--border-2); border-radius:var(--r-md); background:var(--surface); color:var(--text); cursor:pointer; }
.cof-seqchip b { color:var(--accent); }
.cof-seqchip .cof-x { color:var(--faint); margin-left:3px; }
.cof-seqchip:hover .cof-x { color:#ff6b6b; }
.cof-btnrow { display:flex; gap:8px; margin:12px 0; align-items:center; flex-wrap:wrap; }
.cof-btnrow .fw-btn:disabled { opacity:.4; cursor:not-allowed; }
.cof-bpm { display:flex; align-items:center; gap:4px; font:600 var(--fs-xs) var(--font-heading); color:var(--muted); margin-left:auto; }
.cof-bpm input { width:48px; padding:5px 4px; border:1px solid var(--border); border-radius:6px; background:var(--surface-3); color:var(--text-strong); font:700 var(--fs-sm) var(--font-mono); text-align:center; -moz-appearance:textfield; }
.cof-bpm input::-webkit-inner-spin-button, .cof-bpm input::-webkit-outer-spin-button { -webkit-appearance:none; margin:0; }
.cof-templates { display:flex; flex-wrap:wrap; gap:7px; }
.cof-tmpl { font:600 var(--fs-xs) var(--font-body); padding:6px 10px; border:1px solid var(--border); border-radius:var(--r-pill); background:transparent; color:var(--muted); cursor:pointer; transition:.16s; }
.cof-tmpl:hover { color:var(--accent); border-color:var(--accent); }
.cof-modrow { display:flex; gap:12px; padding:10px 0; border-top:1px solid var(--surface-3); }
.cof-modrow:first-of-type { border-top:none; }
.cof-modto { flex:0 0 96px; font:700 var(--fs-sm) var(--font-heading); color:var(--text-strong); }
.cof-modwhy { flex:1; font-size:var(--fs-sm); color:var(--text); line-height:1.5; }
.cof-pivot { color:var(--muted); font-family:var(--font-body); font-size:var(--fs-xs); }
.cof-bd { display:flex; flex-direction:column; gap:2px; color:var(--accent); }
.cof-bdname { color:var(--muted); font:600 var(--fs-xs) var(--font-mono); }
.cof-quizmeta { display:flex; justify-content:space-between; font:600 var(--fs-xs) var(--font-body); color:var(--muted); margin-bottom:8px; }
.cof-progress { height:4px; background:var(--surface-3); border-radius:var(--r-pill); overflow:hidden; margin-bottom:16px; }
.cof-progress > div { height:100%; background:var(--accent); border-radius:var(--r-pill); transition:width .3s ease; }
.cof-quizq { font:600 var(--fs-lg) var(--font-heading); color:var(--text-strong); margin:6px 0 16px; line-height:1.4; }
.cof-endscreen { text-align:center; padding:26px 18px; }
.cof-endtitle { font:600 var(--fs-lg) var(--font-heading); color:var(--muted); }
.cof-endscore { font:800 56px var(--font-display) ; color:var(--accent); line-height:1.05; margin-top:6px; }
.cof-endscore span { font-size:24px; color:var(--muted); }
.cof-endpct { font:700 var(--fs-xl) var(--font-heading); color:var(--text-strong); margin-top:2px; }
.cof-endmsg { font-size:var(--fs-base); color:var(--text); margin:8px 0 18px; }
.cof-enddim { font-size:var(--fs-xs); color:var(--faint); margin-top:12px; }
.cof-quizopts { display:grid; gap:8px; }
.cof-opt { font:600 var(--fs-base) var(--font-heading); text-align:left; padding:12px 14px; border:1px solid var(--border); border-radius:var(--r-md); background:var(--surface-2); color:var(--text); cursor:pointer; transition:.14s; }
.cof-opt:hover:not(:disabled) { border-color:var(--accent); }
.cof-opt:disabled { cursor:default; }
.cof-opt.right { border-color:#39d98a; background:color-mix(in srgb,#39d98a 16%,transparent); color:#d6ffe9; }
.cof-opt.wrong { border-color:#ff6b6b; background:color-mix(in srgb,#ff6b6b 14%,transparent); color:#ffd9d9; }
.cof-quizfb { margin-top:14px; }
.cof-ok { font:700 var(--fs-base) var(--font-heading); color:#39d98a; margin-bottom:4px; }
.cof-no { font:700 var(--fs-base) var(--font-heading); color:#ff8a8a; margin-bottom:4px; }
.cof-quizfb p { font-size:var(--fs-sm); line-height:1.5; margin:0 0 12px; }
@media (prefers-reduced-motion: reduce) { .cof-pchord, .cof-opt, .cof-toggle, .cof-tmpl, .cof-chip { transition:none; } }
`;
