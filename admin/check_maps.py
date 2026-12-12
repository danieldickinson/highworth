"""Run from /srv/discover-highworth against the isolated trial database only."""
import json,re,subprocess
from pathlib import Path

TRIAL = Path("/srv/discover-highworth/editor-trial/editor.php")
def api(action,**data):
    if not TRIAL.is_file() or not Path('/srv/discover-highworth/editor-trial').exists():
        raise SystemExit('Install the trial backend first.')
    result=subprocess.check_output(['sudo','-n','-u','highworth_editor','php',str(TRIAL),'--trial'],
                                   input=json.dumps(dict(action=action,**data)).encode())
    return json.loads(result)
def preview(path):
    page=api('page',path=path)
    data=api('previewPage',page=page)
    assert 'html' in data,data.get('error')
    html=data['html']
    return html,json.loads(re.search(r'id="map-locations">(.*?)</script>',html)[1])
def save(row,fail=False):
    result=api('saveLocation',location=row)
    if fail:
        assert 'error' in result
        return
    assert 'items' in result, result.get('error')
    return next(p for p in result['items'] if p['id']==result['id'])
aed='residents/defibrillators.html'
dog='do/dog-walks.html'
ghost='town/ghost-stories.html'
rows=api('maps')
assert len(rows)==62 and all(r['version']==1 for r in rows), 'Requires a fresh, unedited trial import.'
for path,count in [(aed,19),(dog,38),(ghost,5)]:
    html,data=preview(path)
    assert len(data)==count
    if path==aed:assert html.count('data-aed-id=')==19
    if path==ghost:assert len([r for r in data if r['coordinates']])==4 and len([r for r in data if r['lines']])==2
    assert all(not r['words'] for r in data)
for row in rows:
    result=save(row)
    assert {k:v for k,v in row.items() if k not in ['version','updated_at']}=={k:v for k,v in result.items() if k not in ['version','updated_at']},row['id']
print('PASS 62 map round trips and three page previews')
rows=api('maps')
p=rows[0]
save(dict(p,x=668),True)
save(dict(p,words='only.two'),True)
word='trial.test.private'
r=save(dict(p,words='///'+word,words_source='confidential draft',name='Trial <tag>'))
save(p,True)
html,data=preview(aed)
assert 'confidential draft' not in html and word not in html and '<tag>' not in html and 'Trial &lt;tag&gt;' in html
save(dict(r,verified=True),True)
save(dict(r,verified=True,words_checked='2026-12-11'),True)
r=save(dict(r,verified=True,words_checked='2026-12-11',authority='council'))
html,data=preview(aed)
assert 'https://what3words.com/'+word in html and data[0]['words']==word and 'confidential draft' not in html
save(dict(r,x=50),True)
r=save(dict(r,published=False))
html,data=preview(aed)
assert word not in html and len(data)==18 and 'data-aed-id="1"' not in html
save(dict(p,version=r['version']))
h=next(x for x in rows if x['kind']=='unlocated')
save(dict(h,words=word),True)
d=next(x for x in rows if x['layer']=='bin')
save(dict(d,latitude=''),True)
b=save(dict(d,id=None,version=None,name='Trial bin',note='</script><tag>'))
html,data=preview(dog)
assert b['number']==39 and len(data)==39 and '</script><tag>' not in html
save(dict(b,published=False))
print('PASS private drafts, evidence, confirmed address, archive, stale writes, new pins, escaping and coordinate limits')
