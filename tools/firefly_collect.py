#!/usr/bin/env python3
"""Move freshly downloaded Firefly voice clips from the browser's download
folder into the project, in order, as public-ready mp3s in audio/firefly/vo/.
usage: firefly_collect.py <speaker> <first_index> <count>"""
import shutil,json,os,sys,subprocess,time,glob
sp,first,count=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
order=[o for o in json.load(open(f'{root}/audio/firefly/order.json')) if o['sp']==sp][first:first+count]
dl=os.path.expanduser('~/Downloads')
now=time.time()
files=[f for f in glob.glob(dl+'/*.wav') if now-os.path.getmtime(f)<3600 and not os.path.basename(f).startswith('Firefly_audio')]
def key(t): return ''.join(c for c in t.lower() if c.isalnum())[:6]
used=set(); ok=0
os.makedirs(f'{root}/audio/firefly/vo',exist_ok=True); os.makedirs(f'{root}/audio/firefly/raw',exist_ok=True)
files.sort(key=os.path.getmtime)
for o in order:
    k=key(o['t'])
    cand=[f for f in files if f not in used and (os.path.basename(f).startswith('untitled-project') or key(os.path.basename(f)[:-4]).startswith(k[:min(len(k),len(key(os.path.basename(f)[:-4])))]))]
    if not cand: print('MISSING',o['cue'],o['i'],o['t'][:40]); continue
    f=cand[0]; used.add(f)
    raw=f"{root}/audio/firefly/raw/{o['cue']}_{o['i']}.wav"; shutil.move(f,raw)
    out=f"{root}/audio/firefly/vo/{o['cue']}_{o['i']}.mp3"
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',raw,'-af','silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5','-ac','1','-b:a','96k',out],check=True)
    d=float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',out],capture_output=True,text=True).stdout)
    words=len([w for w in o['t'].split() if not w.startswith('[') and not w.endswith(']')])
    flag='' if 0.15*words<d<0.9*words+2 else '  <-- CHECK LENGTH'
    print(f"ok {o['cue']}_{o['i']} {d:.1f}s{flag}"); ok+=1
print(f'{ok}/{len(order)} collected; leftovers: {[os.path.basename(f) for f in files if f not in used]}')
