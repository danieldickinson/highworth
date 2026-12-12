"""Serve the editor on a random loopback port. Only authenticated SSH reaches PostgreSQL."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import secrets
import subprocess
import webbrowser

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--trial', action='store_true')
parser.add_argument('--no-browser', action='store_true')
options = parser.parse_args()
token = secrets.token_urlsafe(32)
script = '/srv/discover-highworth/editor/editor.php'
if options.trial:
    script = '/srv/discover-highworth/editor-trial/editor.php --trial'
command = ['ssh', '-T', '-i', str(Path.home() / '.ssh/ember_release_ed25519'),
           '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
           '-o', 'ConnectTimeout=5', 'dmd@10.27.1.218', 'sudo -n -u highworth_editor php ' + script]

class Editor(BaseHTTPRequestHandler):
    def respond(self, status, content, mime='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org https://tile.openstreetmap.org https://highworthtowncouncil.gov.uk; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        files = {'/': ('index.html', 'text/html'), '/media.js': ('media.js', 'text/javascript'), '/maps.js': ('maps.js', 'text/javascript'), '/editor.js': ('editor.js', 'text/javascript'),
                 '/editor.css': ('editor.css', 'text/css')}
        if self.headers.get('Host') != host or self.path not in files:
            return self.respond(404, b'{}')
        filename, mime = files[self.path]
        self.respond(200, (ROOT / filename).read_bytes(), mime)

    def do_POST(self):
        if (self.path != '/api' or self.headers.get('Host') != host or self.headers.get('Origin') != origin
                or not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token)):
            return self.respond(403, b'{"error":"Reopen the editor from its launcher."}')
        size = self.headers.get('Content-Length', '')
        if not size.isdecimal() or not 0 < int(size) <= 29000000:
            return self.respond(400, b'{"error":"Invalid request size."}')
        try:
            result = subprocess.run(command, input=self.rfile.read(int(size)), stdout=subprocess.PIPE,
                                    timeout=35, check=True)
            json.loads(result.stdout)
            self.respond(200, result.stdout)
        except (OSError, ValueError, subprocess.SubprocessError):
            self.respond(503, b'{"error":"Could not confirm the response from the Mac mini. Check your connection and reload before retrying a save."}')

with ThreadingHTTPServer(('127.0.0.1', 0), Editor) as server:
    host = '127.0.0.1:' + str(server.server_port)
    origin = 'http://' + host
    url = origin + '/#' + token
    if options.no_browser:
        print(url, flush=True)
    else:
        print('Discover Highworth editor is running. Close this window to end the session.', flush=True)
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
