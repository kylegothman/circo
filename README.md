# Circo

A pocket clip launcher for the browser. Four rows of loops and two rows of one-shots, six pads each. Tap a loop ring and it joins on the next bar, tap a Stabs or FX ring to play it once on the beat, tap a scene to change the whole groove.

Live: https://kylegothman.github.io/circo/

## Run it

```
npm install
npm run dev
```

## How it works

- `src/engine.ts` plays the loops with Tone.js. Every clip is 4 bars at the pack tempo, and each one starts on a bar line at the right offset into its loop, so any combination stays in time.
- `src/pack.ts` describes the pack and the share-link format. The address bar always holds a link to the current groove (`#p=house&s=0.-.0.1.-.-`).
- `src/App.tsx` and `src/styles.css` are the whole interface.

Loop files live in `public/audio/house/` and are named by row and column: `drums_1.m4a` to `chords_6.m4a`. One-shots live in `public/audio/shots/` (`stabs_1.m4a` to `fx_6.m4a`). The chord loops are short stab patterns sequenced for this project from single chord hits. `scripts/build_audio.py` rebuilds every file from the source samples, and `docs/audio-sources.json` records which source sits in each slot.

## License

The source code is MIT licensed (see `LICENSE`).

Two things in this repository are **not** covered by that license and may not be reused:

- **Audio** in `public/audio/` is third-party sample content licensed to the author. See `public/audio/NOTICE.md`.
- **The Circo logo and wordmark** (`src/logoPath.ts`, `public/og.png`) are the author's own artwork, all rights reserved.
