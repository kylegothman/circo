# Hand-off: replacing Groove Box with Circo in Goth OS

For whoever maintains `kylegothman/goth-os`. Nothing in this repo changes Goth OS.

## What Circo is

A standalone music app at https://kylegothman.github.io/circo/. It works by itself on phones and desktops and replaces the old Groove Box.

## How to add it

1. Rename the desktop icon and window from "Groove box" to "Circo".
2. Point the window's content at `https://kylegothman.github.io/circo/` in an `<iframe>`:

   ```html
   <iframe src="https://kylegothman.github.io/circo/" title="Circo" allow="autoplay; clipboard-write" style="border:0;width:100%;height:100%"></iframe>
   ```

3. Size the window at least 420 x 760. At 900 px wide or more Circo switches to its two-column desktop layout.
4. On small screens, open the URL in a new tab from the icon. A phone-sized iframe inside a desktop window is too cramped.
5. Remove the old Groove Box component and any reference to `kylegothman.github.io/groove-box`. That repo will be deleted once this swap is live.

## Things to know

- Audio starts only after the visitor taps "Tap to start" inside Circo. That is a browser rule, not a bug.
- Circo keeps its state in its own URL hash. It does not read or write anything in the parent page.
- Background is `#0B0B0B`. A dark window frame looks best around it.
