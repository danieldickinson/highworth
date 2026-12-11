#!/usr/bin/env python3
"""Package only sitemap pages and public assets; never publish the checkout."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]

def build(output):
    output.mkdir(parents=True, exist_ok=True)
    files = {'favicon.ico', 'robots.txt', 'sitemap.xml'}
    for loc in ET.parse(ROOT / 'sitemap.xml').findall('{*}url/{*}loc'):
        url = urlsplit(loc.text)
        if url.netloc != 'discoverhighworth.com':
            raise ValueError(f'Unexpected sitemap domain: {url.netloc}')
        name = url.path.lstrip('/')
        if not name or name.endswith('/'):
            name += 'index.html'
        if '..' in Path(name).parts:
            raise ValueError('Invalid sitemap path')
        files.add(name)
    files.update(p.relative_to(ROOT).as_posix() for p in (ROOT / 'assets').rglob('*')
                 if p.is_file() and not any(part.startswith('.') for part in p.relative_to(ROOT).parts))
    manifest = {}
    for name in sorted(files):
        source = ROOT / name
        if not source.is_file() or source.is_symlink() or ROOT not in source.resolve().parents:
            raise ValueError(f'Invalid public file: {name}')
        manifest[name] = hashlib.sha256(source.read_bytes()).hexdigest()
    site = output / 'site'
    site.mkdir(exist_ok=False)
    for name in sorted(files):
        destination = site / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes((ROOT / name).read_bytes())
    archive = output / 'public.tar.gz'
    with tarfile.open(archive, 'w:gz') as tar:
        for name in sorted(files):
            tar.add(ROOT / name, arcname=name, recursive=False)
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Packaged {len(files)} public files: {archive}')
    return manifest

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='Output directory outside the checkout')
    args = parser.parse_args()
    output = args.output.resolve()
    if output == ROOT or ROOT in output.parents:
        parser.error('Use an output directory outside the checkout')
    build(output)
