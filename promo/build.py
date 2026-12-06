#!/usr/bin/env python3
"""Cuts the promo film from the recorded frames, the text plates and the game's own sound files.
Reads promo/edit.json. Usage: python3 promo/build.py [out.mp4]"""
import json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
W = 'promo/work'
E = json.load(open('promo/edit.json'))
FPS, SR = 60, 48000
out = sys.argv[1] if len(sys.argv) > 1 else 'promo/shipit_promo.mp4'

def dec(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()

# ---- timeline: shots one after another ----
t = 0.0
for s in E['shots']:
    s['at'] = t
    s['dur'] = s['frames'] / FPS
    t += s['dur']
total = t
n = int(total * SR) + SR
mix = np.zeros((n, 2), np.float32)
duck = np.ones(n, np.float32)  # music level: dips under every spoken line

def add(buf, at, vol=1.0):
    i = int(at * SR)
    if i >= n or i < 0: return
    m = min(len(buf), n - i)
    mix[i:i + m] += buf[:m] * vol

# ---- voices ----
for s in E['shots']:
    for v in s.get('vo', []):
        buf = dec(f"public/audio/vo/{v['file']}.mp3")
        at = s['at'] + v.get('at', 0.15)
        add(buf, at, E.get('voice_vol', 1.0))
        a, b = int((at - 0.15) * SR), int((at + len(buf) / SR + 0.2) * SR)
        duck[max(0, a):min(n, b)] = E.get('duck', 0.4)
        v['t0'], v['t1'] = at, at + len(buf) / SR
# smooth the dips so the music does not jump
k = int(0.12 * SR)
duck = np.convolve(duck, np.ones(k, np.float32) / k, mode='same')

# ---- the game's own effects, at the moments the recording logged them ----
logs = {}
sfx_cache = {}
SKIP = set(E.get('sfx_skip', []))
for s in E['shots']:
    take = s['take']
    if take not in logs: logs[take] = json.load(open(f'{W}/log_{take}.json'))['events']
    for f, kind, name in logs[take]:
        if kind != 'sfx' or name in SKIP or not (s['from'] <= f < s['from'] + s['frames']): continue
        p = f'public/audio/sfx/{name}_0.mp3'
        if not os.path.exists(p): continue
        if name not in sfx_cache: sfx_cache[name] = dec(p)
        vol = E.get('sfx_vol', {}).get(name, E.get('sfx_vol', {}).get('*', 0.4))
        buf = sfx_cache[name]
        cut = int(min(len(buf), (s['dur'] - (f - s['from']) / FPS + 0.35) * SR))  # effects stop soon after their shot is cut
        tail = buf[:cut].copy()
        fade = min(len(tail), int(0.12 * SR))
        if fade: tail[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None]
        add(tail, s['at'] + (f - s['from']) / FPS, vol)

# ---- music under everything ----
m = dec(f"public/audio/music/{E['music']['file']}.mp3")
off = int(E['music'].get('from', 0) * SR)
m = np.tile(m, (2, 1))[off:off + n]
env = duck * E['music'].get('vol', 0.5)
fo = int(1.2 * SR); end = int(total * SR)
env[max(0, end - fo):end] *= np.linspace(1, 0, min(fo, end), dtype=np.float32)[-(end - max(0, end - fo)):]
env[end:] = 0
mix += m * env[:, None]
mix = mix[:int(total * SR)]
peak = float(np.abs(mix).max())
if peak > 0.97: mix *= 0.97 / peak
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', f'{W}/mix.wav'], input=mix.tobytes(), check=True)

# ---- picture ----
cmd = ['ffmpeg', '-v', 'error', '-y']
for s in E['shots']:
    cmd += ['-framerate', str(FPS), '-start_number', str(s['from']), '-i', f"{W}/frames_{s['take']}/%06d.jpg"]
ns = len(E['shots'])
plates = []
for s in E['shots']:
    for c in s.get('titles', []):
        plates.append((c['id'], s['at'] + c.get('at', 0.1), s['at'] + (c['until'] if 'until' in c else s['dur'])))
for pid, a, b in plates:
    cmd += ['-loop', '1', '-framerate', str(FPS), '-t', f'{total:.3f}', '-i', f'{W}/titles/{pid}.png']
cmd += ['-i', f'{W}/mix.wav']
fc = []
for i, s in enumerate(E['shots']):
    z = s.get('zoom')  # [scale, centre x 0..1, centre y 0..1]: a closer look at part of the table
    chain = f"[{i}:v]trim=end_frame={s['frames']},setpts=PTS-STARTPTS"
    if z:
        cw, ch = int(1080 / z[0]) // 2 * 2, int(1920 / z[0]) // 2 * 2
        x = max(0, min(1080 - cw, int(z[1] * 1080 - cw / 2))); y = max(0, min(1920 - ch, int(z[2] * 1920 - ch / 2)))
        chain += f",crop={cw}:{ch}:{x}:{y},scale=1080:1920:flags=lanczos"
    fc.append(chain + f",setsar=1,format=yuv420p[v{i}]")
fc.append(''.join(f'[v{i}]' for i in range(ns)) + f'concat=n={ns}:v=1:a=0[base0]')
cur = 'base0'
for j, (pid, a, b) in enumerate(plates):
    fin = f"fade=t=in:st={a:.3f}:d=0.10:alpha=1," if a > 0.05 else ""  # a plate on the very first frame is simply there
    fc.append(f"[{ns + j}:v]format=rgba,{fin}fade=t=out:st={b - 0.08:.3f}:d=0.08:alpha=1[p{j}]")
    fc.append(f"[{cur}][p{j}]overlay=0:0:enable='between(t,{a:.3f},{b:.3f})'[b{j}]")
    cur = f'b{j}'
fc.append(f"[{ns + len(plates)}:a]loudnorm=I=-14:TP=-1.5:LRA=11[a]")
cmd += ['-filter_complex', ';'.join(fc), '-map', f'[{cur}]', '-map', '[a]', '-r', str(FPS), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', f'{total:.3f}', out]
subprocess.run(cmd, check=True)
print(f'\n{out}  {total:.1f} s')
for s in E['shots']:
    print(f"  {s['at']:5.1f}  {s['dur']:4.1f} s  {s.get('note', '')}")
