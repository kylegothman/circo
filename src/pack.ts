export const ROWS = ['Drums', 'Tops', 'Bass', 'Chords', 'Stabs', 'FX'] as const;
/**
 * Loop rows hold one clip that repeats in time with the others.
 * Shot rows are one-shots: a tap plays the sound once, snapped to the nearest 16th note.
 */
export const KINDS = ['loop', 'loop', 'loop', 'loop', 'shot', 'shot'] as const;
export const isShot = (row: number): boolean => KINDS[row] === 'shot';
/** Scenes are numbered for now. Names can come back once the columns are in their final order. */
export const SCENES = ['1', '2', '3', '4', '5', '6'] as const;
export const COLS = SCENES.length;

export interface Pack {
  id: string;
  name: string;
  bpm: number;
  key: string;
  bars: number;
  /** File extension of the loop files in public/audio/<id>/ */
  ext: string;
}

export const HOUSE: Pack = { id: 'house', name: 'House', bpm: 124, key: 'A min', bars: 4, ext: 'm4a' };

/** Every pack the header chip can switch between. With one pack the chip is just a label. */
export const PACKS: Pack[] = [HOUSE];

/**
 * Loops: public/audio/house/drums_1.m4a, tops_3.m4a, ... (row name lowercased, clip 1 to 6).
 * One-shots are shared by every pack: public/audio/shots/stabs_1.m4a, fx_6.m4a, ...
 */
export function clipUrl(pack: Pack, row: number, col: number): string {
  const dir = isShot(row) ? 'shots' : pack.id;
  return `${import.meta.env.BASE_URL}audio/${dir}/${ROWS[row].toLowerCase()}_${col + 1}.${pack.ext}`;
}

export type Selection = (number | null)[];

export const EMPTY: Selection = ROWS.map(() => null);
/** A scene launches one column of every loop row. One-shot rows are left alone. */
export const scene = (col: number): Selection => ROWS.map((_, r) => (isShot(r) ? null : col));

/** Share links: #p=house&s=0.-.0.1.-.- (pack, then one slot per row, "-" for silent) */
export function decodePack(hash: string): number {
  const m = /[#&]p=([a-z0-9-]+)/.exec(hash);
  const i = m ? PACKS.findIndex((pk) => pk.id === m[1]) : -1;
  return i < 0 ? 0 : i;
}

export function encodeSelection(sel: Selection): string {
  return sel.map((c) => (c === null ? '-' : String(c))).join('.');
}

export function decodeSelection(hash: string): Selection | null {
  const m = /[#&]s=([0-9.\-]+)/.exec(hash);
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== ROWS.length) return null;
  const sel = parts.map((p) => (p === '-' ? null : Number(p)));
  if (!sel.every((c) => c === null || (Number.isInteger(c) && c >= 0 && c < COLS))) return null;
  return sel.map((c, r) => (isShot(r) ? null : c));
}
