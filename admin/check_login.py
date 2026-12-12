"""Test only with disposable authentication state and a synthetic authenticator."""
from base64 import urlsafe_b64encode
from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import cbor2
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec

import hosted


def b64(data):
    return urlsafe_b64encode(data).rstrip(b'=').decode()


def run():
    output = StringIO()
    with redirect_stdout(output):
        hosted.setup()
    code = output.getvalue().strip()
    client = hosted.app.test_client()
    headers = {'Origin': hosted.ORIGIN, 'X-Forwarded-Proto': 'https'}

    def post(path, **data):
        return client.post(path, base_url=hosted.ORIGIN, headers=headers, json=data)

    assert post('/api', action='list').status_code == 401
    assert post('/api', action='publishPage').status_code == 401
    assert client.get('/media.js',base_url=hosted.ORIGIN,headers=headers).status_code == 404
    for action in ('media','saveMedia','mediaPreview'):
        assert post('/api', action=action).status_code == 401
    assert post('/api', action='maps').status_code == 401
    assert post('/api', action='saveLocation').status_code == 401
    assert post('/options', code='bad').status_code == 403
    options = post('/options', code=code).json
    key = ec.generate_private_key(ec.SECP256R1())
    numbers = key.public_key().public_numbers()
    public = cbor2.dumps({1:2, 3:-7, -1:1, -2:numbers.x.to_bytes(32), -3:numbers.y.to_bytes(32)})
    user = b'test-credential'
    rp = sha256(hosted.HOST.encode()).digest()
    data = rp + bytes([69]) + bytes(20) + len(user).to_bytes(2) + user + public
    attestation = cbor2.dumps({'fmt':'none','attStmt':{},'authData':data})

    def client_data(op):
        return json.dumps({'type':'webauthn.'+op, 'origin':hosted.ORIGIN,
                           'challenge':options['options']['challenge']}).encode()

    cred = {'type':'public-key','id':b64(user),'rawId':b64(user),
            'response':{'clientDataJSON':b64(client_data('create')), 'attestationObject':b64(attestation)}}
    assert post('/verify', ticket=options['ticket'], credential=cred, code=code).status_code == 200
    assert post('/options', code=code).status_code == 403
    assert post('/logout').status_code == 200
    assert post('/api', action='list').status_code == 401
    options = post('/options').json
    auth_data = rp + bytes([5]) + (1).to_bytes(4)
    data = client_data('get')
    signature = key.sign(auth_data + sha256(data).digest(), ec.ECDSA(hashes.SHA256()))
    cred['response'] = {'clientDataJSON':b64(data),'authenticatorData':b64(auth_data),'signature':b64(signature)}
    assert post('/verify', ticket=options['ticket'], credential=cred).status_code == 200
    assert post('/verify', ticket=options['ticket'], credential=cred).status_code == 403
    assert client.get('/',base_url=hosted.ORIGIN,headers=headers).data == (hosted.ROOT/'index.html').read_bytes()
    assert client.get('/media.js',base_url=hosted.ORIGIN,headers=headers).data == (hosted.ROOT/'media.js').read_bytes()
    with patch('hosted.subprocess.run') as backend:
        backend.return_value.stdout = b'{"items":[]}'
        assert post('/api', action='list').json == {'items':[]}
        for action in ('pages','page','previewPage','publishPage','maps','saveLocation','media','saveMedia','mediaPreview'):
            assert post('/api', action=action).status_code == 200
        headers['Origin'] = 'https://example.org'
        assert post('/api',action='save').status_code == 403
        assert post('/api',action='publishPage').status_code == 403
        assert post('/api', action='saveLocation').status_code == 403
        assert post('/api', action='saveMedia').status_code == 403
        assert backend.call_count == 10
    print('PASS registration, single owner, logout, sign-in, replay rejection, editor and cross-origin checks')


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        hosted.STATE = Path(folder)/'trial.sqlite'
        run()
