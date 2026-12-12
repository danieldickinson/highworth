#!/usr/bin/env python3
"""Run as root on the server with a prepared upload directory and release ID."""
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import tarfile
import urllib.request

upload = Path(sys.argv[1])
release_id = sys.argv[2]
if not re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}', release_id):
    raise SystemExit('Invalid release ID')
base = Path('/srv/discover-highworth')
release = base / 'releases' / release_id
config = Path('/etc/nginx/conf.d/discover-highworth.conf')
current = base / 'current'
previous = current.resolve() if current.is_symlink() else None
if current.exists() and previous is None:
    raise SystemExit('Current release must be a symlink')
old_config = config.read_bytes() if config.exists() else None
records = base / 'deployment-records'
if previous and old_config is not None:
    previous_record = records / previous.name
    previous_record.mkdir(parents=True, exist_ok=True)
    (previous_record / 'nginx.conf').write_bytes(old_config)
    if (base / 'release-manifest.json').exists():
        shutil.copyfile(base / 'release-manifest.json', previous_record / 'manifest.json')
manifest = json.loads((upload / 'manifest.json').read_text())
with tarfile.open(upload / 'public.tar.gz') as tar:
    if sorted(tar.getnames()) != sorted(manifest):
        raise SystemExit('Archive and manifest differ')
    for item in tar:
        path = Path(item.name)
        if not item.isfile() or path.is_absolute() or '..' in path.parts:
            raise SystemExit('Unsafe archive member')
        if hashlib.sha256(tar.extractfile(item).read()).hexdigest() != manifest[item.name]:
            raise SystemExit('Archive checksum mismatch')
    release.mkdir(parents=True, exist_ok=False)
    tar.extractall(release, filter='data')
for path in release.rglob('*'):
    os.chmod(path, 0o755 if path.is_dir() else 0o644)

def switch(target):
    temporary = base / ('next-' + release_id)
    temporary.symlink_to(target)
    os.replace(temporary, current)

record = records / release_id
record.mkdir(parents=True)
for script in ('visit-hours.php', 'listings.php', 'pages.php', 'maps.php', 'media.php', 'photo.php'):
    shutil.copyfile(upload / script, record / script)
    subprocess.run(['php', '-l', str(record / script)], check=True)
try:
    config.write_text((upload / 'nginx.conf').read_text().replace('RELEASE_ID', release_id))
    subprocess.run(['nginx', '-t'], check=True)
    switch(release)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    request = urllib.request.Request('http://127.0.0.1/api/visit-hours',
                                     headers={'Host': 'discoverhighworth.com'})
    # nginx reload returns before the new workers begin serving requests.
    for attempt in range(20):
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                if response.headers.get('X-Discover-Highworth-Release') == release_id:
                    data = json.load(response)
                    if data.get('schema_version') != 1 or not isinstance(data.get('records'), dict):
                        raise RuntimeError('Database schedule endpoint failed verification')
                    break
        except urllib.error.HTTPError as error:
            if error.code != 404 or error.headers.get('X-Discover-Highworth-Release') == release_id:
                raise
        time.sleep(0.25)
    else:
        raise RuntimeError('New nginx release did not become ready')
    counts = subprocess.check_output([
        'runuser', '-u', 'highworth_web', '--', 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-d', 'discover_highworth',
        '-c', 'SELECT page,venue_id FROM venue_placement JOIN venue ON venue_id=id WHERE published'
    ], text=True)
    visible = collections.defaultdict(list)
    for line in counts.splitlines():
        page, venue_id = line.split('|')
        visible[page].append(venue_id.encode())
    for name, expected in manifest.items():
        request = urllib.request.Request('http://127.0.0.1/' + name,
                                         headers={'Host': 'discoverhighworth.com'})
        with urllib.request.urlopen(request, timeout=10) as response:
            body = response.read()
            template = (release / name).read_bytes()
            if name.endswith('.html'):
                correct = (response.headers.get('X-Discover-Highworth-Content') == 'postgresql'
                           and (b'<!--dh-listing ' not in template or response.headers.get('X-Discover-Highworth-Listings') == 'postgresql')
                           and (name not in ('residents/defibrillators.html','do/dog-walks.html','town/ghost-stories.html')
                                or (response.headers.get('X-Discover-Highworth-Maps') == 'postgresql' and b'id="map-locations"' in body))
                           and b'<h1' in body and b'</footer>' in body
                           and sorted(re.findall(rb' data-venue-id="([^"]+)"', body)) == sorted(visible[name])
                           and b'<!--dh-listing ' not in body)
            else:
                correct = hashlib.sha256(body).hexdigest() == expected
            if response.status != 200 or not correct:
                raise RuntimeError('Origin verification failed: ' + name)
except Exception:
    if previous:
        switch(previous)
    elif current.is_symlink():
        current.unlink()
    if old_config is None:
        config.unlink(missing_ok=True)
    else:
        config.write_bytes(old_config)
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    raise
shutil.copyfile(config, record / 'nginx.conf')
shutil.copyfile(upload / 'manifest.json', record / 'manifest.json')
shutil.copyfile(upload / 'manifest.json', base / 'release-manifest.json')
print(f'Published {release_id}; verified {len(manifest)} files; previous release: {previous}')
