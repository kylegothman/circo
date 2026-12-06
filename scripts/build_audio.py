"""Rebuild every audio file Circo ships from the source samples in a Splice folder.

Usage: python3 scripts/build_audio.py <splice packs folder> <repo root>

- Loop rows (drums, tops, bass) are converted as they are, padded to a whole number of bars.
- Chord loops are sequenced here from single A minor chord hits, so they never fight the bass.
- One-shots (stabs, fx) are converted as they are.
docs/audio-sources.json lists the candidate loops auditioned in packs A, B and C; GRID below picks
which of those candidate columns make up the final six scenes, in order.
"""
import array, json, os, shutil, subprocess, sys

src, repo = sys.argv[1], sys.argv[2]
SR = 44100
BAR = 60 / 124 * 4
STEP = BAR / 16

# Final grid: scene number -> (candidate pack, candidate column). Reorder this list to reorder the scenes.
GRID = [('a', 2), ('b', 2), ('c', 2), ('a', 3), ('c', 3), ('c', 4)]

# Single slots swapped after listening: (scene number, row) -> source file
OVERRIDES = {(4, 'bass'): 'gh_bass_124_get_Am.wav'}

STABS = ['PL_synth_prophet_stab_house_chord_Amin.wav', 'PL_synth_prophet_stab_house_chord_inversion_01_Amin.wav',
         'PL_synth_prophet_stab_house_chord_inversion_02_Amin.wav', 'dhc_cln_palatial_Amin9.wav',
         'dhc_grit_organ_Amin7.wav', 'FF_OHT_piano_unit_Amin.wav']
FX = ['PL_fx_bubbles_transition_riser_sweep.wav', '91V_MDUP_fx_riser_canopy_noise_sweep.wav',
      'ff_rh_fx_one_shot_hectic.wav', 'ZEN_MFY_impact_fx_one_shot_crash.wav',
      'DS_HT_vocal_phrase_female_rave_okey_dry_Amin.wav', 'DS_HT_vocal_phrase_female_body_techno_love_dry_Amin.wav']

# Chord loops per candidate pack and column: (source hit, 16th-note steps over 2 bars, gate in steps).
R, I1, I2 = STABS[0], STABS[1], STABS[2]
CHORDS = {
    'a': [
        ('PHRASE', 4, [(0, R, 4), (6, R, 3), (11, I1, 4), (16, I2, 8), (27, I1, 4),
                       (32, R, 4), (38, R, 3), (43, I2, 4), (48, I1, 7), (56, R, 2), (59, I1, 2), (62, I2, 2)]),
        ('dhc_cln_classic_Amin9.wav', [0, 6, 16, 22, 27], 4),
        ('FO4_AE_piano_chord_house_Amin.wav', [0, 3, 6, 10, 12, 16, 19, 22, 26, 28], 3),
        ('T_TSSA_piano_oneshot_stomp_Am.wav', [0, 2, 3, 6, 8, 10, 11, 14, 16, 18, 19, 22, 24, 27, 30], 2),
    ],
    'b': [
        ('dhc_cln_classic_Amin9.wav', [0, 6, 16, 22, 27], 4),
        ('dhc_cln_clickyorgan_Amin7.wav', [2, 6, 10, 14, 18, 22, 26, 30], 2),
        ('dhc_cln_gritter_Amin9.wav', [0, 3, 6, 10, 13, 16, 19, 22, 26, 29], 2.5),
        ('dhc_grit_shinola_Amin9.wav', [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30], 2),
    ],
    'c': [
        ('FF_OHT_piano_sons_Amin.wav', [0, 7, 16, 23, 28], 5),
        ('SOUNDDOCTRINE_TJUE_keys_one_shot_organ_stabs_chord_gospel_Amin.wav', [2, 5, 10, 13, 18, 21, 26, 29, 30], 2),
        ('FF_OHT_piano_unit_Amin.wav', [0, 4, 7, 10, 14, 16, 20, 23, 26, 30], 3),
        ('T_TSSA_piano_oneshot_hardcore_Am.wav', [0, 3, 6, 9, 12, 14, 16, 19, 22, 25, 28, 30], 3),
    ],
}
# Chords were mixed about 9 dB too hot against the other rows. Per-column exceptions go here.
CHORD_GAIN_DB = -9
CHORD_GAIN_EXCEPTIONS = {('a', 3): -3}

index = {}
for root, _, files in os.walk(src):
    for f in files:
        if f.lower().endswith('.wav'):
            index.setdefault(f.lower(), os.path.join(root, f))

meta_path = os.path.join(repo, 'docs/audio-sources.json')
meta = json.load(open(meta_path))
cand = meta.get('candidates') or {k: meta[k] for k in 'abc'}

def chord_sources(clip):
    return sorted({e[1] for e in clip[2]}) if clip[0] == 'PHRASE' else [clip[0]]

needed = STABS + FX
for pack, col in GRID:
    needed += [cand[pack][row][col - 1] for row in ('drums', 'tops', 'bass')] + chord_sources(CHORDS[pack][col - 1])
needed += list(OVERRIDES.values())
missing = sorted({f for f in needed if f.lower() not in index})
if missing:
    sys.exit('not in the Splice folder: ' + ', '.join(missing))

def enc(args, out):
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', *args, '-vn', '-ac', '2', '-ar', str(SR), '-c:a', 'aac', '-b:a', '128k', out], check=True)

def duration(path):
    return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout)

def decode(path):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-vn', '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    a = array.array('f'); a.frombytes(raw); return a

cache = {}
def hit_of(f):
    if f not in cache: cache[f] = decode(index[f.lower()])
    return cache[f]

def sequence(clip, gain_db, out_path):
    if clip[0] == 'PHRASE':
        bars, events = clip[1], clip[2]
    else:
        bars, events = 2, [(st, clip[0], clip[2]) for st in clip[1]]
    total = int(round(bars * BAR * SR))
    out = array.array('f', bytes(4 * 2 * total))
    fade = int(0.012 * SR)
    for k, (st, f, gate) in enumerate(events):
        hit = hit_of(f)
        glen = min(len(hit) // 2, int(gate * STEP * SR))
        start = int(round(st * STEP * SR)); vel = 0.8 if k % 2 else 1.0
        for i in range(glen):
            if start + i >= total: break
            g = vel * min(1.0, (glen - i) / fade)
            j = 2 * (start + i)
            out[j] += hit[2 * i] * g; out[j + 1] += hit[2 * i + 1] * g
    peak = max(1e-9, max(abs(x) for x in out))
    scale = min(1.0, 0.89 / peak) * 10 ** (gain_db / 20)
    for i in range(len(out)): out[i] *= scale
    tmp = '/tmp/circo_chords.f32'; open(tmp, 'wb').write(out.tobytes())
    enc(['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', tmp], out_path)

audio = os.path.join(repo, 'public/audio')
house = os.path.join(audio, 'house'); shots = os.path.join(audio, 'shots')
for d in (house, shots):
    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
for old in ('house-a', 'house-b', 'house-c'):
    shutil.rmtree(os.path.join(audio, old), ignore_errors=True)

final = {'drums': [], 'tops': [], 'bass': [], 'chords': []}
for n, (pack, col) in enumerate(GRID, start=1):
    for row in ('drums', 'tops', 'bass'):
        f = OVERRIDES.get((n, row), cand[pack][row][col - 1]); p = index[f.lower()]
        # Pad to a whole number of bars so a loop trimmed slightly short cannot drift out of time.
        whole = max(1, round(duration(p) / BAR)) * BAR
        enc(['-i', p, '-af', f'apad=whole_dur={whole:.6f}'], f'{house}/{row}_{n}.m4a')
        final[row].append(f)
    clip = CHORDS[pack][col - 1]
    sequence(clip, CHORD_GAIN_EXCEPTIONS.get((pack, col), CHORD_GAIN_DB), f'{house}/chords_{n}.m4a')
    final['chords'].append('sequenced from ' + ', '.join(chord_sources(clip)))

for name, files in (('stabs', STABS), ('fx', FX)):
    for i, f in enumerate(files, start=1):
        enc(['-i', index[f.lower()]], f'{shots}/{name}_{i}.m4a')

json.dump({'house': {**final, 'scenes_from': [f'{p.upper()} column {c}' for p, c in GRID]},
           'shots': {'stabs': STABS, 'fx': FX}, 'candidates': cand}, open(meta_path, 'w'), indent=1)
print('ok: 6 scenes,', len(STABS), 'stabs,', len(FX), 'fx')
