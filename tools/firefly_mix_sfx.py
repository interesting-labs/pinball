#!/usr/bin/env python3
"""Build the six game effects from single-sound Firefly parts (audio/firefly/sfx_parts).
Light touch on purpose: trim, a short fade, layer, peak-normalise. No loudness flattening."""
import subprocess,re,os
P='audio/firefly/sfx_parts'; T='.tmp/sfxmix'; os.makedirs(T,exist_ok=True)
def ff(args): subprocess.run(['ffmpeg','-y','-loglevel','error',*args],check=True)
def cut(src,dur,gain=0):   # trim with a 120 ms fade out
    return f"[{src}]atrim=0:{dur},afade=t=out:st={max(0,dur-0.12)}:d=0.12,volume={gain}dB"
def build(name,k,inputs,graph):
    tmp=f'{T}/{name}_{k}.wav'
    ff([x for i in inputs for x in ('-i',f'{P}/{i}.wav')]+['-filter_complex',graph,'-map','[o]','-ar','44100','-ac','2',tmp])
    out=subprocess.run(['ffmpeg','-hide_banner','-i',tmp,'-af','volumedetect','-f','null','-'],capture_output=True,text=True).stderr
    peak=float(re.search(r'max_volume: ([-0-9.]+)',out)[1])
    ff(['-i',tmp,'-af',f'volume={-1.5-peak}dB','-b:a','192k',f'public/audio/sfx/{name}_{k}.mp3'])
    d=subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f'public/audio/sfx/{name}_{k}.mp3'],capture_output=True,text=True).stdout.strip()
    print(name,k,d,'s')
for k,(a,door) in enumerate([('1','door_1'),('2','door_3')]):
    build('user',k,[door,f'fanfare_{a}'],cut('0:a',1.5)+"[a];"+cut('1:a',2.2,-4)+",adelay=1100:all=1[b];[a][b]amix=inputs=2:normalize=0[o]")
    build('accept',k,[f'chime_{a}'],cut('0:a',1.0)+"[o]")
    build('hammock',k,[f'boing_{a}',f'snore_{a}'],cut('0:a',1.1)+"[a];"+cut('1:a',1.4,12)+",adelay=350:all=1[b];[a][b]amix=inputs=2:normalize=0[o]")
    build('night',k,[f'musicbox_{a}'],cut('0:a',2.6)+"[o]")
    build('morning',k,[f'rooster_{a}',f'ping_{a}'],cut('0:a',1.9)+"[a];"+cut('1:a',1.4,-2)+",adelay=1700:all=1[b];[a][b]amix=inputs=2:normalize=0[o]")
    build('post',k,[f'thunk_{a}'],cut('0:a',1.1)+"[o]")
