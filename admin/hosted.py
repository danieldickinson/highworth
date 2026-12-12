"""Private directory web gateway, behind the local Cloudflare connector."""
import hashlib
import json
from pathlib import Path
import secrets
import sqlite3
import subprocess
import sys
import time
from contextlib import closing, contextmanager

from flask import Flask, abort, jsonify, request, send_from_directory
from webauthn import (generate_authentication_options, generate_registration_options,
                      options_to_json, verify_authentication_response, verify_registration_response)
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (AuthenticatorSelectionCriteria, ResidentKeyRequirement,
                                    UserVerificationRequirement)

HOST = 'admin.discoverhighworth.com'
ORIGIN = 'https://' + HOST
COOKIE = '__Host-highworth'
ROOT = Path(__file__).resolve().parent
STATE = Path('/var/lib/highworth-admin/auth.sqlite')
app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=29000000, TRUSTED_HOSTS=[HOST])


@contextmanager
def database():
    with closing(sqlite3.connect(STATE)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute('BEGIN IMMEDIATE')
        yield db


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def setup():
    with database() as db:
        db.execute('CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), credential BLOB, public_key BLOB, counter INTEGER)')
        db.execute('CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, kind TEXT, expires INTEGER, challenge BLOB)')
        db.execute('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires INTEGER, last_used INTEGER)')
        if db.execute('SELECT 1 FROM owner').fetchone():
            raise SystemExit('An owner passkey already exists.')
        code = secrets.token_urlsafe(32)
        db.execute("DELETE FROM tickets WHERE kind IN ('setup','register')")
        db.execute("INSERT INTO tickets VALUES (?, 'setup', ?, NULL)", (digest(code), time.time()+3600))
    print(code)


@app.before_request
def guard():
    if request.host != HOST or request.headers.get('X-Forwarded-Proto') != 'https':
        abort(403)
    if request.method == 'POST' and (request.headers.get('Origin') != ORIGIN or not request.is_json):
        abort(403)


@app.after_request
def protect(response):
    response.headers.update({
        'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
        'Strict-Transport-Security': 'max-age=31536000',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org https://tile.openstreetmap.org https://highworthtowncouncil.gov.uk; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'",
        'Permissions-Policy': 'publickey-credentials-get=(self), publickey-credentials-create=(self)'
    })
    return response


def authenticated():
    sid = digest(request.cookies.get(COOKIE, ''))
    now = time.time()
    with database() as db:
        return db.execute('UPDATE sessions SET last_used=? WHERE id=? AND expires>? AND last_used>?',
                          (now, sid, now, now-1800)).rowcount == 1


@app.get('/')
def home():
    return send_from_directory(ROOT, 'index.html' if authenticated() else 'login.html')


@app.get('/<filename>')
def asset(filename):
    if filename in ('login.js','editor.css') or (filename in ('editor.js','maps.js','media.js') and authenticated()):
        return send_from_directory(ROOT, filename)
    abort(404)


@app.post('/options')
def options():
    code = request.json.get('code')
    now = time.time()
    with database() as db:
        db.execute('DELETE FROM tickets WHERE expires<=?', (now,))
        if code:
            if not isinstance(code,str) or not db.execute(
                    "SELECT 1 FROM tickets WHERE id=? AND kind='setup'",(digest(code),)).fetchone():
                abort(403)
            kind = 'register'
            opts = generate_registration_options(
                rp_id=HOST, rp_name='Discover Highworth', user_name='Directory editor',
                authenticator_selection=AuthenticatorSelectionCriteria(
                    resident_key=ResidentKeyRequirement.REQUIRED,
                    user_verification=UserVerificationRequirement.REQUIRED))
        else:
            kind = 'login'
            opts = generate_authentication_options(rp_id=HOST,user_verification=UserVerificationRequirement.REQUIRED)
        ticket = secrets.token_urlsafe(32)
        db.execute('INSERT INTO tickets VALUES (?,?,?,?)', (digest(ticket),kind,now+180,opts.challenge))
    return jsonify(ticket=ticket,options=json.loads(options_to_json(opts)))


@app.post('/verify')
def verify():
    body = request.json
    now = time.time()
    with database() as db:
        ticket = db.execute("DELETE FROM tickets WHERE id=? AND expires>? AND kind!='setup' RETURNING *",
                            (digest(body['ticket']),now)).fetchone()
    if not ticket:
        abort(403)
    args = dict(expected_challenge=ticket['challenge'], expected_origin=ORIGIN, expected_rp_id=HOST,
                require_user_verification=True, credential=body['credential'])
    with database() as db:
        owner = db.execute('SELECT * FROM owner').fetchone()
        try:
            if ticket['kind']=='register':
                if owner or not db.execute("DELETE FROM tickets WHERE kind='setup' AND expires>? AND id=?",
                                           (now,digest(body['code']))).rowcount:
                    abort(403)
                result = verify_registration_response(**args)
                db.execute('INSERT INTO owner VALUES(1,?,?,?)',
                           (result.credential_id,result.credential_public_key,result.sign_count))
                db.execute("DELETE FROM tickets WHERE kind='register'")
            else:
                if not owner:
                    abort(403)
                result = verify_authentication_response(**args,credential_public_key=owner['public_key'],
                                                        credential_current_sign_count=owner['counter'])
                if not secrets.compare_digest(owner['credential'],result.credential_id):
                    abort(403)
                db.execute('UPDATE owner SET counter=?',(result.new_sign_count,))
        except (WebAuthnException,ValueError,KeyError,TypeError):
            abort(403)
        sid = secrets.token_urlsafe(32)
        db.execute('DELETE FROM sessions WHERE expires<=? OR last_used<=? OR id=?',
                   (now,now-1800,digest(request.cookies.get(COOKIE,''))))
        db.execute('INSERT INTO sessions VALUES (?,?,?)',(digest(sid),now+28800,now))
    response = jsonify(ok=True)
    response.set_cookie(COOKIE,sid,secure=True,httponly=True,samesite='Strict',path='/',max_age=28800)
    return response


@app.post('/logout')
def logout():
    with database() as db:
        db.execute('DELETE FROM sessions WHERE id=?',(digest(request.cookies.get(COOKIE,'')),))
    response = jsonify(ok=True)
    response.delete_cookie(COOKIE,secure=True,httponly=True,samesite='Strict',path='/')
    return response


@app.post('/api')
def api():
    if not authenticated():
        return jsonify(error='Session expired. Sign in again in another tab, then retry.'),401
    if request.json.get('action') not in ('list','get','save','pages','page','previewPage','publishPage','maps','saveLocation','media','saveMedia','mediaPreview'):
        abort(400)
    if request.json['action']!='saveMedia' and len(request.data)>1000000:
        return jsonify(error='Request is too large.'),413
    result = subprocess.run(['/usr/bin/php','/srv/discover-highworth/editor/editor.php'],
                            input=request.data,stdout=subprocess.PIPE,check=True,timeout=20)
    return jsonify(json.loads(result.stdout))


if __name__=='__main__' and sys.argv[1:]==['setup']:
    setup()
