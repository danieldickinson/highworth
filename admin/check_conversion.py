"""Exercise the private converter with local format fixtures. No database writes."""
import base64
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys

from PIL import Image
from pillow_heif import register_heif_opener

register_heif_opener()
converter = Path(__file__).with_name('convert_photo.py')
for fmt in ['HEIF','JPEG','WEBP','PNG']:
    photo = Image.new('RGB',(3000,2000),'navy')
    exif = Image.Exif()
    exif[315] = 'Remove this author metadata'
    if fmt=='JPEG':
        exif[274]=6
    buf = BytesIO()
    photo.save(buf,format=fmt,exif=exif)
    data = json.loads(subprocess.check_output([sys.executable,'-I',converter],input=buf.getvalue()))
    for name,size in [('large',2048),('small',800),('thumb',300)]:
        raw = base64.b64decode(data[name])
        image = Image.open(BytesIO(raw))
        assert image.format=='WEBP' and max(image.size)==size
        assert not image.getexif() and b'Remove this author' not in raw
        if fmt=='JPEG':
            assert image.width<image.height
    print('PASS',fmt,'resize, orientation and metadata removal')
