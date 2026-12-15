"""Reproduce the two source revisions without generated artifacts or cache keys."""
import json
from pathlib import Path
import re
import subprocess
import sys

revision, folder = sys.argv[1:]
dest = Path(folder)
game = Path('dist/game.js').exists()
roots = ['dist', 'tests'] if game else ['apps', 'packages', 'scripts', 'web']
def git(*args):
    return subprocess.check_output(['git', *args])

for item in git('ls-tree', '-r', '-z', revision, '--', *roots).split(b'\0'):
    if not item.startswith(b'100'):
        continue
    meta, name = item.decode().split('\t', 1)
    source = Path(name)
    if source.suffix not in {'.js', '.mjs', '.cjs', '.ts', '.swift', '.sql'}:
        continue
    if {'node_modules', 'build', 'coverage'} & set(source.parts) or name.endswith(('.min.js', '/leaflet.js', '/barcode-vendor.js', '/invoice-tesseract-worker.js')):
        continue
    target = dest / ('game/' + name[5:] if game and name.startswith('dist/') else name)
    target.parent.mkdir(parents=True, exist_ok=True)
    data = git('cat-file', 'blob', meta.split()[-1])
    target.write_bytes(re.sub(rb"""(\.m?js)\?v=[\w.-]+(?=['"`])""", rb"\1", data))

package = {'name':'game-analysis','private':True,'type':'module'} if game else json.loads(git('show', revision+':package.json'))
# Resolve dependencies from both projects in this single analysis workspace.
if not game:
    tenant = json.loads(git('show', revision+':apps/work-diary/package.json'))
    for section in ('dependencies','devDependencies'):
        package.setdefault(section, {}).update(tenant.get(section, {}))
    package['devDependencies']['playwright'] = '1.56.0'
(dest/'package.json').write_text(json.dumps(package))
if not game:
    (dest/'apps/work-diary/package.json').write_bytes(git('show',revision+':apps/work-diary/package.json'))
