import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BANDS, Engine } from './engine';
import { LOGO_H, LOGO_TILE_D, LOGO_W } from './logoPath';
import { COLS, EMPTY, PACKS, ROWS, SCENES, decodePack, decodeSelection, encodeSelection, isShot, scene, type Selection } from './pack';

type Panel = 'mix' | 'xy';
/** undefined = nothing pending for that row; null = pending stop; number = pending clip */
type Queue = (number | null | undefined)[];

function Logo({ size }: { size: number }) {
  const k = LOGO_W * 0.015;
  return (
    <svg
      className="logo"
      viewBox={`-20 -20 ${LOGO_W + 40} ${LOGO_H + 40}`}
      width={size}
      role="img"
      aria-label="Circo logo: a hand-drawn smiley whose smile is the word CIRCO"
    >
      <defs>
        <path id="circo-tile" fillRule="evenodd" d={LOGO_TILE_D} />
      </defs>
      <use href="#circo-tile" className="logo-a1" transform={`translate(${-k} ${k / 2})`} />
      <use href="#circo-tile" className="logo-a2" transform={`translate(${k} ${-k / 2})`} />
      <use href="#circo-tile" className="logo-ink" />
    </svg>
  );
}

const POINTS = BANDS * 2;

/** Closed smooth blob through POINTS radii spaced evenly around the centre. */
function blobPath(radii: number[], turn: number): string {
  const pts = radii.map((r, i) => {
    const a = (i / radii.length) * Math.PI * 2 + turn;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const mid = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const n = pts.length;
  const start = mid(pts[n - 1], pts[0]);
  let d = `M${start[0].toFixed(1)} ${start[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    d += `Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  return d + 'Z';
}

/**
 * The print-offset rings behind a playing pad, bent by that row's audio spectrum.
 * Pink follows the spectrum clockwise from the top, cyan runs the other way, so the
 * two inks pull apart on loud moments like a badly registered print.
 */
function PadViz({ engine, row }: { engine: Engine; row: number }) {
  const pink = useRef<SVGPathElement>(null);
  const cyan = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const smooth = new Float32Array(BANDS);
    const tick = () => {
      const levels = engine.levels(row);
      for (let i = 0; i < BANDS; i++) smooth[i] += (levels[i] - smooth[i]) * (levels[i] > smooth[i] ? 0.6 : 0.18);
      const a: number[] = [];
      const b: number[] = [];
      for (let i = 0; i < POINTS; i++) {
        // Mirror the bands so the shape closes without a seam.
        const band = i < BANDS ? i : POINTS - 1 - i;
        a.push(42 + 7 * smooth[band]);
        b.push(42 + 7 * smooth[BANDS - 1 - band]);
      }
      pink.current?.setAttribute('d', blobPath(a, -Math.PI / 2));
      cyan.current?.setAttribute('d', blobPath(b, Math.PI / 3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine, row]);

  return (
    <svg className="viz" viewBox="-50 -50 100 100" aria-hidden="true">
      <circle className="viz-a1" r="42.5" cx="-1.2" cy="0.6" />
      <circle className="viz-a2" r="42.5" cx="1.2" cy="-0.6" />
      <path ref={pink} className="viz-a1" />
      <path ref={cyan} className="viz-a2" />
      <circle className="viz-disc" r="41" />
      <circle className="viz-ring" r="35" />
      <circle className="viz-dot" r="4.5" />
    </svg>
  );
}

/**
 * The filter and echo pad. Its grid is drawn on a canvas so it can react to the two effects:
 * closing the filter (moving left) twists the grid into a swirl around your finger, and adding echo
 * (moving up) stops the canvas from clearing fully, so the lines smear into long-exposure trails
 * and the pink and cyan inks bleed apart.
 */
function XYPad({ engine, xy, onMove }: { engine: Engine; xy: { x: number; y: number }; onMove: (x: number, y: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pos = useRef(xy);
  pos.current = xy;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let w = 0;
    let h = 0;
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.max(1, Math.round(w * dpr));
      el.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0b0b0b';
      ctx.fillRect(0, 0, w, h);
    };
    size();
    const watcher = new ResizeObserver(size);
    watcher.observe(el);

    const CELL = 22;
    const draw = (now: number) => {
      const t = still ? 0 : now / 1000;
      const { x, y } = pos.current;
      const warp = 1 - x; // filter closed = full warp
      const echo = y;
      // Same spot the puck sits at (see the puck's left/top below).
      const cx = (0.06 + x * 0.88) * w;
      const cy = (0.12 + (1 - y) * 0.76) * h;
      const reach = Math.max(w, h) * 0.55;
      // A kick-shaped pulse on every beat makes the swirl breathe in time.
      const beat = 60 / engine.pack.bpm;
      const pulse = still ? 0 : Math.exp(-4 * ((engine.loopPosition() % beat) / beat));

      const bend = (px: number, py: number): [number, number] => {
        const dx = px - cx;
        const dy = py - cy;
        const r = Math.hypot(dx, dy);
        const fall = Math.exp(-((r / reach) ** 2) * 2.2);
        const twist = warp * fall * (2.6 + 0.5 * Math.sin(t * 0.9 - r * 0.02) + 0.35 * pulse);
        const ripple = warp * fall * 9 * Math.sin(r * 0.07 - t * 2.4);
        const c = Math.cos(twist);
        const s = Math.sin(twist);
        const k = r > 0 ? (r + ripple) / r : 1;
        return [cx + (dx * c - dy * s) * k, cy + (dx * s + dy * c) * k];
      };

      // The grid is drawn well past the edges so the twist never drags empty space into view.
      const over = Math.max(w, h) * 0.6;
      const grid = (ox: number, oy: number) => {
        ctx.beginPath();
        for (let gx = CELL / 2 - Math.ceil(over / CELL) * CELL; gx < w + over; gx += CELL) {
          for (let py = -over; py <= h + over; py += 6) {
            const [bx, by] = bend(gx, py);
            if (py === -over) ctx.moveTo(bx + ox, by + oy);
            else ctx.lineTo(bx + ox, by + oy);
          }
        }
        for (let gy = CELL / 2 - Math.ceil(over / CELL) * CELL; gy < h + over; gy += CELL) {
          for (let px = -over; px <= w + over; px += 6) {
            const [bx, by] = bend(px, gy);
            if (px === -over) ctx.moveTo(bx + ox, by + oy);
            else ctx.lineTo(bx + ox, by + oy);
          }
        }
        ctx.stroke();
      };

      // Long exposure: the more echo, the less of the previous frame gets wiped.
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgba(11, 11, 11, ${still ? 1 : 1 - 0.955 * Math.min(1, echo * 1.15)})`;
      ctx.fillRect(0, 0, w, h);

      ctx.lineWidth = 1;
      const bleed = echo * 5;
      if (bleed > 0.3) {
        ctx.globalCompositeOperation = 'screen';
        ctx.strokeStyle = `rgba(255, 61, 139, ${0.2 + 0.5 * echo})`;
        grid(-bleed, bleed * 0.45);
        ctx.strokeStyle = `rgba(25, 227, 255, ${0.2 + 0.5 * echo})`;
        grid(bleed, -bleed * 0.45);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(232, 255, 26, ${0.3 + 0.35 * Math.max(warp, echo)})`;
      grid(0, 0);
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
    };
    // With reduced motion the grid is redrawn once per move instead of every frame.
  }, [engine, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? xy : null]);

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointermove' && e.buttons === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    onMove(
      Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
      Math.min(1, Math.max(0, 1 - (e.clientY - box.top) / box.height)),
    );
  };

  return (
    <div
      className="xy"
      role="group"
      aria-label="Filter and echo pad. Drag left to close the filter, up to add echo."
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move}
    >
      <canvas ref={canvas} className="xy-canvas" aria-hidden="true" />
      <span className="xy-tag top">Echo ↑</span>
      <span className="xy-tag bottom">Filter →</span>
      <span className="puck" aria-hidden="true" style={{ left: `${6 + xy.x * 88}%`, top: `${12 + (1 - xy.y) * 76}%` }} />
    </div>
  );
}

export function App() {
  const [packIdx, setPackIdx] = useState(() => decodePack(window.location.hash));
  const pack = PACKS[packIdx];
  const engine = useMemo(() => new Engine(pack), [pack]);
  /** What to launch once the current engine has loaded (first start, or after a pack switch). */
  const pending = useRef<Selection | null>(null);
  const previous = useRef<Engine | null>(null);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState<Selection>(EMPTY);
  const [queue, setQueue] = useState<Queue>(ROWS.map(() => undefined));
  const [panel, setPanel] = useState<Panel>('xy');
  const [volumes, setVolumes] = useState<number[]>(ROWS.map(() => 0));
  const [mutes, setMutes] = useState<boolean[]>(ROWS.map(() => false));
  const [xy, setXY] = useState({ x: 1, y: 0 });
  const [copied, setCopied] = useState(false);
  const rowTimers = useRef<(number | undefined)[]>([]);
  const phase = useRef<number[]>(ROWS.map(() => 0));
  /** One-shot pads that are sounding right now, as "row-col" keys. */
  const [hot, setHot] = useState<Set<string>>(new Set());
  const hotTimers = useRef<Map<string, number>>(new Map());

  /** Queue changes for the next bar line: rows maps row index to its new clip (or null to stop). */
  const launch = useCallback(
    (requested: Map<number, number | null>, immediate = false) => {
      if (!engine.ready) return;
      // One-shot rows have no clip to hold, so scenes, Stop and share links never queue anything on them.
      const rows = new Map([...requested].filter(([row]) => !isShot(row)));
      const at = immediate ? engine.now() : engine.nextBar();
      const wait = engine.until(at) * 1000;
      rows.forEach((col, row) => {
        engine.setRow(row, col, at);
        // One pending change per row: a newer tap replaces the older one outright.
        window.clearTimeout(rowTimers.current[row]);
        rowTimers.current[row] = window.setTimeout(() => {
          phase.current[row] = engine.loopPosition();
          setActive((s) => s.map((v, r) => (r === row ? col : v)));
          setQueue((q) => q.map((v, r) => (r === row ? undefined : v)));
        }, wait);
      });
      setQueue((q) => q.map((v, r) => (rows.has(r) ? rows.get(r) : v)));
    },
    [engine],
  );

  const fire = (row: number, col: number) => {
    const seconds = engine.ready ? engine.fire(row, col) : 0;
    const key = `${row}-${col}`;
    window.clearTimeout(hotTimers.current.get(key));
    setHot((h) => new Set(h).add(key));
    // Keep the pad lit while the sound rings, but never longer than a bar.
    const lit = Math.min(Math.max(seconds, 0.25), engine.barDur) * 1000;
    hotTimers.current.set(
      key,
      window.setTimeout(() => setHot((h) => {
        const next = new Set(h);
        next.delete(key);
        return next;
      }), lit),
    );
  };

  const pick = (row: number, col: number) => {
    if (isShot(row)) return fire(row, col);
    const pending = queue[row];
    const current = pending !== undefined ? pending : active[row];
    launch(new Map([[row, current === col ? null : col]]));
  };

  const fireScene = useCallback((col: number) => launch(new Map(scene(col).map((c, r) => [r, c]))), [launch]);
  const stopAll = useCallback(() => {
    engine.stopShots();
    launch(new Map(ROWS.map((_, r) => [r, null])), true);
  }, [engine, launch]);

  const begin = () => {
    pending.current = decodeSelection(window.location.hash) ?? scene(0);
    setStarted(true);
  };

  /** Swap to the next pack and carry the current groove over to it. */
  const nextPack = () => {
    if (loading) return;
    pending.current = active.map((c, r) => (queue[r] !== undefined ? (queue[r] ?? null) : c));
    rowTimers.current.forEach((id) => window.clearTimeout(id));
    rowTimers.current = [];
    setActive(EMPTY);
    setQueue(ROWS.map(() => undefined));
    setPackIdx((i) => (i + 1) % PACKS.length);
  };

  // Load the engine after the first tap and again whenever the pack changes.
  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    if (previous.current && previous.current !== engine) previous.current.dispose();
    previous.current = engine;
    setLoading(true);
    engine.start().then(() => {
      if (cancelled) return;
      volumes.forEach((db, r) => engine.setVolume(r, db));
      mutes.forEach((m, r) => engine.setMute(r, m));
      engine.setXY(xy.x, xy.y);
      setLoading(false);
      const sel = pending.current ?? EMPTY;
      pending.current = null;
      launch(new Map(sel.map((c, r) => [r, c])));
    });
    return () => {
      cancelled = true;
    };
    // Mixer and XY values are re-applied on load only; their own handlers keep the engine current after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, started]);

  // Keep the URL in step with what is playing so the address bar is always a share link.
  useEffect(() => {
    if (!started) return;
    window.history.replaceState(null, '', `#p=${pack.id}&s=${encodeSelection(active)}`);
  }, [active, started, pack]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!started || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'BUTTON') return;
      const n = Number(e.key);
      if (n >= 1 && n <= COLS) fireScene(n - 1);
      if (e.key === 'Escape') stopAll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [started, fireScene, stopAll]);

  useEffect(() => () => rowTimers.current.forEach((id) => window.clearTimeout(id)), []);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: the address bar already holds the link */
    }
  };

  const onCount = active.filter((c) => c !== null).length;
  const noAudio = started && !loading && engine.loaded === 0;

  return (
    <div className="app">
      <header className="head">
        <Logo size={116} />
        <div className="head-text">
          <h1>Circo</h1>
          <div className="chips">
            {PACKS.length > 1 ? (
              <button type="button" className="chip solid" onClick={nextPack} aria-label={`Sound pack: ${pack.name}. Tap for the next pack.`}>
                {pack.name} ›
              </button>
            ) : (
              <span className="chip solid">{pack.name}</span>
            )}
            <span className="chip">{pack.bpm} BPM</span>
            <span className="chip">{pack.key}</span>
            <span className="chip">{loading ? 'Loading' : noAudio ? 'No audio yet' : onCount > 0 ? `${onCount} on` : 'Stopped'}</span>
          </div>
        </div>
      </header>

      <div className="strip" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className={i % 2 ? 'flip' : undefined}>
            CIRCO
          </span>
        ))}
      </div>

      <main className="body">
        <section className="deck" aria-label="Clip grid">
          <div className="grid">
            {ROWS.map((label, r) => (
              <div className="row" key={label}>
                <div className="row-label">
                  <span>{label}</span>
                </div>
                <div className="pads">
                  {Array.from({ length: COLS }, (_, c) => {
                    const shot = isShot(r);
                    const on = shot ? hot.has(`${r}-${c}`) : active[r] === c;
                    const pending = queue[r] !== undefined;
                    const queued = !shot && queue[r] === c;
                    const leaving = on && pending && queue[r] !== c;
                    const cls = ['pad', shot && 'shot', on && 'on', queued && !on && 'queued', leaving && 'leaving'].filter(Boolean).join(' ');
                    return (
                      <button
                        key={c}
                        type="button"
                        className={cls}
                        aria-pressed={shot ? undefined : on}
                        aria-label={shot ? `${label} hit ${c + 1}` : `${label}, scene ${SCENES[c]} clip${queued && !on ? ', queued' : ''}`}
                        onClick={() => pick(r, c)}
                      >
                        {on && <PadViz engine={engine} row={r} />}
                        {on && !shot && (
                          <span
                            className="hand"
                            aria-hidden="true"
                            style={{ animationDuration: `${engine.loopDur}s`, animationDelay: `-${phase.current[r]}s` }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="row scenes">
            <button type="button" className="stop" onClick={stopAll}>
              Stop
            </button>
            <div className="pads">
              {SCENES.map((name, c) => (
                <button key={name} type="button" className="scene" aria-label={`Launch scene ${name}`} onClick={() => fireScene(c)}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="side" data-panel={panel}>
          <div className="panel xy-panel">
            <XYPad
              engine={engine}
              xy={xy}
              onMove={(x, y) => {
                setXY({ x, y });
                engine.setXY(x, y);
              }}
            />
          </div>

          <div className="panel mix-panel">
            {ROWS.map((label, r) => (
              <div className="mix-row" key={label}>
                <label htmlFor={`vol-${r}`}>{label}</label>
                <input
                  id={`vol-${r}`}
                  type="range"
                  min={-30}
                  max={6}
                  step={1}
                  value={volumes[r]}
                  onChange={(e) => {
                    const db = Number(e.target.value);
                    setVolumes((v) => v.map((x, i) => (i === r ? db : x)));
                    engine.setVolume(r, db);
                  }}
                />
                <button
                  type="button"
                  className={mutes[r] ? 'mute on' : 'mute'}
                  aria-pressed={mutes[r]}
                  aria-label={`Mute ${label}`}
                  onClick={() => {
                    const next = !mutes[r];
                    setMutes((m) => m.map((x, i) => (i === r ? next : x)));
                    engine.setMute(r, next);
                  }}
                >
                  M
                </button>
              </div>
            ))}
          </div>

          <nav className="tabs" aria-label="Panels">
            <button type="button" className="tab-stop" onClick={stopAll}>
              Stop
            </button>
            <button type="button" aria-pressed={panel === 'mix'} onClick={() => setPanel('mix')}>
              Mix
            </button>
            <button type="button" aria-pressed={panel === 'xy'} onClick={() => setPanel('xy')}>
              XY
            </button>
            <button type="button" className="tab-share" onClick={share}>
              {copied ? 'Copied' : 'Share'}
            </button>
          </nav>
        </section>
      </main>

      {!started && (
        <div className="gate">
          <Logo size={220} />
          <button type="button" className="gate-btn" onClick={begin}>
            Tap to start
          </button>
          <p>Sound on. Tap the rings to stack loops. Stabs and FX play once per tap.</p>
        </div>
      )}
    </div>
  );
}
