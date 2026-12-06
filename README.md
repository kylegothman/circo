# Circo

A pocket clip launcher for the browser. Six rows of loops, four clips each. Tap a ring and it joins on the next bar; tap a scene to change the whole groove.

Live: https://kylegothman.github.io/circo/

## Run it

```
npm install
npm run dev
```

## How it works

- `src/engine.ts` plays the loops with Tone.js. Every clip is 4 bars at the pack tempo, and each one starts on a bar line at the right offset into its loop, so any combination stays in time.
- `src/pack.ts` describes the pack and the share-link format. The address bar always holds a link to the current groove (`#s=0.-.0.1.-.-`).
- `src/App.tsx` and `src/styles.css` are the whole interface.

Loop files live in `public/audio/house/` and are named by row and clip: `drums_1.m4a` to `texture_4.m4a`.

## License

The source code is MIT licensed (see `LICENSE`).

Two things in this repository are **not** covered by that license and may not be reused:

- **Audio** in `public/audio/` is third-party sample content licensed to the author. See `public/audio/NOTICE.md`.
- **The Circo logo and wordmark** (`src/logoPath.ts`, `public/og.png`) are the author's own artwork, all rights reserved.
