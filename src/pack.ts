export const ROWS = ['Drums', 'Tops', 'Bass', 'Chords', 'Lead', 'Texture'] as const;
export const SCENES = ['Intro', 'Build', 'Drop', 'Peak'] as const;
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

/** public/audio/house/drums_1.m4a, tops_3.m4a, ... (row name lowercased, clip 1 to 4) */
export function clipUrl(pack: Pack, row: number, col: number): string {
  return `${import.meta.env.BASE_URL}audio/${pack.id}/${ROWS[row].toLowerCase()}_${col + 1}.${pack.ext}`;
}

export type Selection = (number | null)[];

export const EMPTY: Selection = ROWS.map(() => null);
export const scene = (col: number): Selection => ROWS.map(() => col);

/** Share links: #s=0.-.0.1.-.- (one slot per row, "-" for silent) */
export function encodeSelection(sel: Selection): string {
  return sel.map((c) => (c === null ? '-' : String(c))).join('.');
}

export function decodeSelection(hash: string): Selection | null {
  const m = /[#&]s=([0-9.\-]+)/.exec(hash);
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== ROWS.length) return null;
  const sel = parts.map((p) => (p === '-' ? null : Number(p)));
  return sel.every((c) => c === null || (Number.isInteger(c) && c >= 0 && c < COLS)) ? sel : null;
}
