#!/usr/bin/env python3
"""Re-pair a speaker's raw clips with lines purely by download time, then re-encode.
usage: firefly_reorder.py <speaker> <first> <count> [extra raw files...]"""
import json,os,sys,subprocess,shutil
sp,first,count=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); extra=sys.argv[4:]
o=[x for x in json.load(open('audio/firefly/order.json')) if x['sp']==sp][first:first+count]
files=[f"audio/firefly/raw/{x['cue']}_{x['i']}.wav" for x in o]; files=[f for f in files if os.path.exists(f)]+extra
assert len(files)==len(o),(len(files),len(o))
files.sort(key=os.path.getmtime)
os.makedirs('.tmp/reorder',exist_ok=True)
tmp=[]
for k,f in enumerate(files):
    t=f'.tmp/reorder/{k}.wav'; shutil.move(f,t); tmp.append(t)
for x,t in zip(o,tmp):
    raw=f"audio/firefly/raw/{x['cue']}_{x['i']}.wav"; shutil.move(t,raw)
    out=f"audio/firefly/vo/{x['cue']}_{x['i']}.mp3"
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',raw,'-af','silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,loudnorm=I=-16:TP=-1.5','-ac','1','-b:a','96k',out],check=True)
print('re-paired',len(o))
