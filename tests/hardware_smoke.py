"""Real-device regression checks. Requires pyserial; never changes EEPROM.
Run: python tests/hardware_smoke.py --port COM7 --seconds 60 --output report.json
"""
import argparse,json,math,pathlib,statistics,time
import serial
ap=argparse.ArgumentParser();ap.add_argument('--port',default='COM7');ap.add_argument('--seconds',type=int,default=60);ap.add_argument('--output',default='hardware-smoke.json');args=ap.parse_args()
rows=[];notes=[];malformed=[];rx=bytearray();checks={};s=serial.Serial(args.port,115200,timeout=.5)
def collect(seconds):
 end=time.monotonic()+seconds;batch=[]
 while time.monotonic()<end:
  rx.extend(s.readline())
  while b'\n' in rx:
   line,_,tail=rx.partition(b'\n');rx[:]=tail
   line=line.decode(errors='replace').strip()
   if line.startswith('{'):
    try:row=json.loads(line)
    except json.JSONDecodeError:malformed.append(line);continue
    rows.append(row);batch.append(row)
   elif line:notes.append(line)
 return batch
def command(text,seconds=1.5):
 s.write(text.encode());return collect(seconds)
try:
 baseline=collect(3);assert baseline,'No telemetry received'
 for cls in [1,3,4,2]:
  b=command(f'C{cls}\n');checks[f'class_{cls}']=bool(b) and b[-1]['cls']==cls
 before=rows[-1]['cmd_errors'];b=command('C9\nC1garbage\nC4'+'x'*80+'\nUNKNOWN\n\r\n',2)
 checks['malformed_commands_rejected']=b[-1]['cls']==2 and b[-1]['cmd_errors']>=before+4
 command('I\n',1)
 command('V\n',2)
 selftest=[n for n in notes if n.startswith('#V ')]
 checks['on_device_dsp_crc_encoding']=any('crc=1 fft=1 encoding=1' in n for n in selftest)
 command('M\n',4)
 raw=[int(v) for n in notes if n.startswith('#R ') for v in n[3:].split(',')]
 checks['raw_microphone_complete']=len(raw)==4096
 checks['raw_microphone_dynamic']=bool(raw) and max(raw)>min(raw)
 command('T\n',2)
 checks['sensor_identity_pec_verified']=any('#T reg=0x3C ok=1' in n and 'pec_ok=1' in n for n in notes)
 soak=collect(args.seconds)
 checks['json_frames_intact']=not malformed
 checks['all_core_sensors']=all(r['sens']&15==15 for r in soak)
 checks['thermal_rate']=len(soak)>=args.seconds*8
 checks['thermal_valid_95pct']=sum(r['ir'] is not None for r in soak)>=len(soak)*.95
 checks['no_impossible_temperatures']=all(r['ir'] is None or -70<=r['ir']<=380 for r in rows)
 checks['failed_reads_not_stale']=all(r['ir'] is None and r['ira'] is None for r in rows if r['ir_ok']==0)
 checks['spectrum_complete']=all(len(r['spec'])==64 for r in rows)
 checks['no_new_imu_overruns']=soak[-1]['ovr']==soak[0]['ovr']
 checks['analysis_windows_separate']=1<len(set(r['analysis_seq'] for r in soak))<len(soak)/5
 checks['sequence_continuous']=all((b['seq']-a['seq'])%65536==1 for a,b in zip(rows,rows[1:]))
 interval=[b['ir_ms']-a['ir_ms'] for a,b in zip(soak,soak[1:])]
 checks['median_thermal_100ms']=95<=statistics.median(interval)<=110
 checks['finite_json']=all(v is None or not isinstance(v,float) or math.isfinite(v) for r in rows for v in r.values())
 uptime=rows[-1]['up'];s.close();rx.clear();s=serial.Serial(args.port,115200,timeout=.5);after=collect(2)
 checks['usb_reconnect_no_reboot']=bool(after) and after[-1]['up']>=uptime
 result={'checks':checks,'passed':all(checks.values()),'readings':len(rows),'soak_readings':len(soak),'thermal_valid':sum(r['ir'] is not None for r in soak),'median_interval_ms':statistics.median(interval),'max_interval_ms':max(interval),'selftest':selftest,'last':{k:v for k,v in rows[-1].items() if k!='spec'},'malformed':malformed,'notes':[n for n in notes if not n.startswith('#R')]}
 pathlib.Path(args.output).write_text(json.dumps(result,indent=2),encoding='utf-8')
 pathlib.Path(args.output).with_suffix('.telemetry.json').write_text(json.dumps(rows),encoding='utf-8')
 print(json.dumps({k:v for k,v in result.items() if k!='notes'},indent=2),flush=True)
 if not result['passed']:raise SystemExit(1)
finally:s.close()
