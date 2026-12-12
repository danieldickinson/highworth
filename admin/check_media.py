"""Integration test. Run from /srv/discover-highworth on a fresh media trial."""
import base64
import json
import subprocess
from pathlib import Path

command = ['sudo','-n','-u','highworth_editor','php','editor-trial/editor.php','--trial']


def api(action, expect_error=False, **payload):
    result = json.loads(subprocess.check_output(command, input=json.dumps(dict(action=action,**payload)).encode()))
    assert ('error' in result)==expect_error, result.get('error') if isinstance(result,dict) else action
    return result


def sql(statement):
    return subprocess.check_output(['sudo','-n','-u','highworth_web','psql','-XAt','-v','ON_ERROR_STOP=1',
                                    '-d','dh_editor_trial','-c',statement],text=True).strip()


assets=api('media')
assert len(assets)==28 and sum(len(a['uses']) for a in assets)==43
assert sql('SELECT count(*) FROM public_photo_image')=='0'
for p in api('pages'):
    page=api('page',path=p['path'])
    html=api('previewPage',page=page)['html']
    assert '<h1' in html and '@@DH' not in html
    assert api('publishPage',page=page)['sections']==page['sections'],p['path']
print('PASS all page previews, saving and existing photographic placements')
asset=assets[0]
api('saveMedia',True,photo=dict(asset,archived=True))
test=dict(title='Integration test',alt='Image description',caption='Caption <test>',credit='Photo credit',
          source='',permission=True)
api('saveMedia',True,photo=dict(test,file=base64.b64encode(b'not a photo').decode()))
data=base64.b64encode(Path('current/assets/img/htc-crest.png').read_bytes()).decode()
api('saveMedia',True,photo=dict(test,file=data,permission=False))
result=api('saveMedia',photo=dict(test,file=data))
api('saveMedia',True,photo=dict(test,file=data))
pid=result['id']
asset=next(a for a in result['items'] if a['id']==pid)
assert sql('SELECT count(*) FROM public_photo_image')=='0'
thumb=api('mediaPreview',ids=[pid])[0]
assert base64.b64decode(thumb['image'])[8:12]==b'WEBP'
page=api('page',path='index.html')
page['sections'][2]['photos']=[dict(asset_id=pid,slot=0,alt='',caption='')]
assert 'Caption &lt;test&gt;' in api('previewPage',page=page)['html']
assert sql('SELECT count(*) FROM public_photo_image')=='0'
published=api('publishPage',page=page)
assert sql('SELECT count(*) FROM public_photo_image')=='1'
api('saveMedia',True,photo=dict(asset,archived=True))
record=api('get',id=api('list')['items'][0]['id'])
record['venue']['photo_id']=pid
record=api('save',record=record)
assert record['venue']['photo_id']==pid
published['sections'][2]['photos']=[]
api('publishPage',page=published)
assert sql('SELECT count(*) FROM public_photo_image')=='1'
record['venue']['photo_id']=None
api('save',record=record)
assert sql('SELECT count(*) FROM public_photo_image')=='0'
api('saveMedia',photo=dict(asset,archived=True))
api('saveMedia',True,photo=asset)
api('publishPage',True,page=page)
print('PASS uploads, duplicate detection, privacy, placement, shared listing, archive and conflicts')
