"""Exercise project skill discovery locally without invoking an AI model."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import os
from summary import compact

root = Path.cwd()
base = root / '.agents/skills'
expected = {'ponytail'} | ({'denik-company','denik-permissions','denik-mobile','denik-database','denik-cloudflare'}
    if (root/'apps/work-diary').exists() else
    {'breznice-traffic','breznice-gameplay','breznice-physics','breznice-fps','breznice-memory'})

def check(ok, msg):
    if not ok:
        raise RuntimeError(msg)

for filename, sha in [('SKILL.md','d64edd32265ba21cbf5270158f04e97d96925f27'),
                      ('LICENSE','715d483338cea4365f0d91a27799cf61226d6bcf')]:
    raw = (base/'ponytail'/filename).read_bytes()
    check(hashlib.sha1(b'blob %d\0' % len(raw)+raw).hexdigest()==sha,filename)
for skill in expected-{'ponytail'}:
    body = (base/skill/'SKILL.md').read_text().lower()
    check('graphify' in body and 'ponytail' in body,skill)
    check('$'+skill in (root/'AGENTS.md').read_text(),skill)
with tempfile.TemporaryDirectory(dir=Path.home()) as home:
    p = subprocess.Popen(['codex','app-server'], env={**os.environ,'CODEX_HOME':home},
                         stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    def request(method,params,id):
        print(json.dumps(dict(method=method,params=params,id=id)),file=p.stdin,flush=True)
        for line in p.stdout:
            r=json.loads(line)
            if r.get('id')==id:
                return r['result']
        raise RuntimeError(method)
    try:
        request('initialize',dict(clientInfo=dict(name='repo-test',version='1')),1)
        result=request('skills/list',dict(cwds=[str(root)],forceReload=True),2)['data'][0]
        check(not result['errors'],result['errors'])
        found={s['name'] for s in result['skills'] if s['enabled'] and s['scope']=='repo'}
        check(expected<=found,expected-found)
        print('Codex:',', '.join(sorted(expected)))
    finally:
        p.terminate()
        p.wait(timeout=10)

stats=''.join('ℹ '+item+'\n' for item in ('tests 1','suites 0','pass 1','fail 0','cancelled 0','skipped 0','todo 0','duration_ms 5.2')).encode()
sample='✔ ok\nwarning\n'.encode()+stats
check(compact(sample)==b'warning\n'+stats,'warning lost')
for data in [sample[:-30], sample*2, sample.replace(b'fail 0',b'fail 1'), sample.replace(b'skipped 0',b'skipped 1')]:
    check(compact(data)==data,'incomplete report')
