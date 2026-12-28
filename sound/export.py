"""Puts a render in the game: python3 sound/export.py sound/render_N

Writes the takes as MP3s to client/public/sfx/set/, and client/src/sfxSet.ts, the list the game loads them from.
"""
import json, os, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
render = sys.argv[1]
out = os.path.join(ROOT, 'client/public/sfx/set')
shutil.rmtree(out, ignore_errors=True)
os.makedirs(out)
takes = {}
for s in json.load(open(os.path.join(render, 'resolved.json')))['sounds']:
    takes[s['id']] = len(s['variants'])
    for v in s['variants']:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(render, v['file']), '-q:a', '4', '-map_metadata', '-1',
                        os.path.join(out, f"{s['id']}_{v['n']}.mp3")], check=True)
with open(os.path.join(ROOT, 'client/src/sfxSet.ts'), 'w') as f:
    f.write('/** Written by sound/export.py: the designed sounds in public/sfx/set, and how many takes each has. */\n')
    f.write('export const SET = {\n' + ''.join(f'  {k}: {n},\n' for k, n in takes.items()) + '} as const;\n')
    f.write('export type SetSound = keyof typeof SET;\n')
print(sum(takes.values()), 'files')
