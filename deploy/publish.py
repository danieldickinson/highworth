#!/usr/bin/env python3
"""Validate and publish this checkout to the existing Ubuntu Mac mini host."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
from build_public import ROOT, build

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--key', type=Path, required=True, help='Existing SSH private key path')
parser.add_argument('--host', default='dmd@10.27.1.218')
args = parser.parse_args()
if args.host.startswith('-') or any(c.isspace() for c in args.host):
    parser.error('Invalid SSH destination')
key = args.key.expanduser().resolve()
if not key.is_file():
    parser.error('SSH key does not exist')
subprocess.run([sys.executable, str(ROOT / '_seo_check.py')], cwd=ROOT, check=True)
subprocess.run(['node', str(ROOT / '_visit_filters_check.js')], cwd=ROOT, check=True)
subprocess.run(['git', '-c', 'core.whitespace=cr-at-eol', 'diff', '--check'], cwd=ROOT, check=True)
# Do not label uncommitted website bytes as a committed release. Unrelated untracked
# Apple work is deliberately outside this public-file check.
with tempfile.TemporaryDirectory(prefix='highworth-publish-') as scratch:
    output = Path(scratch)
    manifest = build(output)
    changed = subprocess.check_output(['git', 'status', '--porcelain', '--', *manifest, 'deploy', 'database'], cwd=ROOT, text=True)
    if changed.strip():
        raise SystemExit('Commit public website changes before publishing:\n' + changed)
    commit = subprocess.check_output(['git', 'rev-parse', '--short=12', 'HEAD'], cwd=ROOT, text=True).strip()
    release_id = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ-') + commit
    remote = '/tmp/highworth-' + release_id
    options = ['-i', str(key), '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes',
               '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10']
    ssh = ['ssh', *options, args.host]
    subprocess.run([*ssh, 'mkdir -m 700 ' + shlex.quote(remote)], check=True)
    subprocess.run(['scp', *options, str(output / 'public.tar.gz'), str(output / 'manifest.json'),
                    str(ROOT / 'database/visit-hours.php'), str(ROOT / 'database/listings.php'),
                    str(ROOT / 'database/pages.php'), str(ROOT / 'database/maps.php'),
                    str(ROOT / 'database/media.php'), str(ROOT / 'database/photo.php'),
                    str(ROOT / 'deploy/nginx.conf'), str(ROOT / 'deploy/install_release.py'),
                    args.host + ':' + remote + '/'], check=True)
    command = 'sudo -n python3 ' + shlex.quote(remote + '/install_release.py') + ' ' + shlex.quote(remote) + ' ' + shlex.quote(release_id)
    subprocess.run([*ssh, command], check=True)
print('Origin verified. Check public HTTPS and the X-Discover-Highworth-Release header next.')
