"""Decode a single upload in a constrained process. Only newly encoded pixels leave it."""
from base64 import b64encode
from io import BytesIO
import json
import resource
import sys
import warnings

resource.setrlimit(resource.RLIMIT_CPU, (14, 15))
resource.setrlimit(resource.RLIMIT_AS, (2 * 1024**3, 2 * 1024**3))
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener(thumbnails=False, depth_images=False, decode_threads=2)
Image.MAX_IMAGE_PIXELS = 52000000
warnings.simplefilter('error', Image.DecompressionBombWarning)


def convert():
    source = sys.stdin.buffer.read(20 * 1024**2 + 1)
    if len(source) > 20 * 1024**2:
        raise ValueError()
    with Image.open(BytesIO(source), formats=['JPEG', 'PNG', 'WEBP', 'HEIF']) as image:
        if max(image.size) > 16000 or getattr(image, 'is_animated', False):
            raise ValueError()
        image.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
        pixels = ImageOps.exif_transpose(image).convert('RGBA' if image.has_transparency_data else 'RGB')
    pixels.info.clear()
    result = dict(width=pixels.width, height=pixels.height)
    for key, size, quality in [('large',2048,85), ('small',800,82), ('thumb',300,76)]:
        pixels.thumbnail((size, size), Image.Resampling.LANCZOS)
        stream = BytesIO()
        pixels.save(stream, format='WEBP', quality=quality, method=4)
        result[key] = b64encode(stream.getvalue()).decode()
    print(json.dumps(result))


if __name__ == '__main__':
    try:
        convert()
    except Exception:
        sys.exit(1)
