import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BANDS, Engine } from './engine';
import { LOGO_H, LOGO_TILE_D, LOGO_W } from './logoPath';
import { COLS, EMPTY, HOUSE, ROWS, SCENES, decodeSelection, encodeSelection, scene, type Selection } from './pack';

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
        a.push(43 + 13 * smooth[band]);
        b.push(43 + 13 * smooth[BANDS - 1 - band]);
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
      <circle className="viz-a1" r="44" cx="-1.5" cy="0.8" />
      <circle className="viz-a2" r="44" cx="1.5" cy="-0.8" />
      <path ref={pink} className="viz-a1" />
      <path ref={cyan} className="viz-a2" />
      <circle className="viz-disc" r="41" />
      <circle className="viz-ring" r="35" />
      <circle className="viz-dot" r="4.5" />
    </svg>
  );
}

export function App() {
  const engine = useMemo(() => new Engine(HOUSE), []);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState<Selection>(EMPTY);
  const [queue, setQueue] = useState<Queue>(ROWS.map(() => undefined));
  const [panel, setPanel] = useState<Panel>('xy');
  const [volumes, setVolumes] = useState<number[]>(ROWS.map(() => 0));
  const [mutes, setMutes] = useState<boolean[]>(ROWS.map(() => false));
  const [xy, setXY] = useState({ x: 1, y: 0 });
  const [copied, setCopied] = useState(false);
  const timers = useRef<number[]>([]);
  const phase = useRef<number[]>(ROWS.map(() => 0));

  /** Queue changes for the next bar line: rows maps row index to its new clip (or null to stop). */
  const launch = useCallback(
    (rows: Map<number, number | null>, immediate = false) => {
      if (!engine.ready) return;
      const at = immediate ? engine.now() : engine.nextBar();
      rows.forEach((col, row) => engine.setRow(row, col, at));
      setQueue((q) => q.map((v, r) => (rows.has(r) ? rows.get(r) : v)));
      const id = window.setTimeout(() => {
        const pos = engine.loopPosition();
        rows.forEach((_, row) => (phase.current[row] = pos));
        setActive((a) => a.map((v, r) => (rows.has(r) ? (rows.get(r) ?? null) : v)));
        setQueue((q) => q.map((v, r) => (rows.has(r) && v === rows.get(r) ? undefined : v)));
      }, engine.until(at) * 1000);
      timers.current.push(id);
    },
    [engine],
  );

  const pick = (row: number, col: number) => {
    const pending = queue[row];
    const current = pending !== undefined ? pending : active[row];
    launch(new Map([[row, current === col ? null : col]]));
  };

  const fireScene = useCallback((col: number) => launch(new Map(scene(col).map((c, r) => [r, c]))), [launch]);
  const stopAll = useCallback(() => launch(new Map(ROWS.map((_, r) => [r, null])), true), [launch]);

  const begin = async () => {
    setLoading(true);
    await engine.start();
    setLoading(false);
    setStarted(true);
    const shared = decodeSelection(window.location.hash) ?? scene(0);
    launch(new Map(shared.map((c, r) => [r, c])));
  };

  // Keep the URL in step with what is playing so the address bar is always a share link.
  useEffect(() => {
    if (!started) return;
    window.history.replaceState(null, '', `#s=${encodeSelection(active)}`);
  }, [active, started]);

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

  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: the address bar already holds the link */
    }
  };

  const moveXY = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointermove' && e.buttons === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, 1 - (e.clientY - box.top) / box.height));
    setXY({ x, y });
    engine.setXY(x, y);
  };

  const onCount = active.filter((c) => c !== null).length;
  const noAudio = started && engine.loaded === 0;

  return (
    <div className="app">
      <header className="head">
        <Logo size={116} />
        <div className="head-text">
          <h1>Circo</h1>
          <div className="chips">
            <span className="chip solid">{HOUSE.name}</span>
            <span className="chip">{HOUSE.bpm} BPM</span>
            <span className="chip">{HOUSE.key}</span>
            <span className="chip">{noAudio ? 'No audio yet' : onCount > 0 ? `${onCount} on` : 'Stopped'}</span>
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
                <div className="row-label">{label}</div>
                <div className="pads">
                  {Array.from({ length: COLS }, (_, c) => {
                    const on = active[r] === c;
                    const pending = queue[r] !== undefined;
                    const queued = queue[r] === c;
                    const leaving = on && pending && queue[r] !== c;
                    const cls = ['pad', on && 'on', queued && !on && 'queued', leaving && 'leaving'].filter(Boolean).join(' ');
                    return (
                      <button
                        key={c}
                        type="button"
                        className={cls}
                        aria-pressed={on}
                        aria-label={`${label}, ${SCENES[c]} clip${queued && !on ? ', queued' : ''}`}
                        onClick={() => pick(r, c)}
                      >
                        {on && <PadViz engine={engine} row={r} />}
                        {on && (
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
                <button key={name} type="button" className="scene" onClick={() => fireScene(c)}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="side" data-panel={panel}>
          <div className="panel xy-panel">
            <div
              className="xy"
              role="group"
              aria-label="Filter and echo pad. Drag left to right for filter, bottom to top for echo."
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                moveXY(e);
              }}
              onPointerMove={moveXY}
            >
              <span className="xy-tag top">Echo ↑</span>
              <span className="xy-tag bottom">Filter →</span>
              <span className="puck" aria-hidden="true" style={{ left: `${6 + xy.x * 88}%`, top: `${12 + (1 - xy.y) * 76}%` }} />
            </div>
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
            <button type="button" aria-pressed={panel === 'mix'} onClick={() => setPanel('mix')}>
              Mix
            </button>
            <button type="button" aria-pressed={panel === 'xy'} onClick={() => setPanel('xy')}>
              XY
            </button>
            <button type="button" onClick={share}>
              {copied ? 'Copied' : 'Share'}
            </button>
          </nav>
        </section>
      </main>

      {!started && (
        <div className="gate">
          <Logo size={220} />
          <button type="button" className="gate-btn" onClick={begin} disabled={loading}>
            {loading ? 'Loading' : 'Tap to start'}
          </button>
          <p>Sound on. Tap the rings to stack loops.</p>
        </div>
      )}
    </div>
  );
}
