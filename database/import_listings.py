"""One-time extraction from the reviewed HTML and editorial audits. Requires beautifulsoup4.

Run before applying listings.sql. --mark also adds template boundaries to the HTML.
The JSON output is private migration input, never a public endpoint.
"""
import argparse
from collections import defaultdict
from datetime import datetime
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from bs4 import BeautifulSoup, Comment, NavigableString

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('output', type=Path)
parser.add_argument('--root', type=Path, default=ROOT)
parser.add_argument('--mark', action='store_true')
args = parser.parse_args()
root = args.root
pages = ['visit/pub-guide', 'visit/attractions', 'visit/market', 'town/charities',
         'do/sport-and-recreation', 'do/things-to-do', 'visit/eat-and-drink',
         'visit/shopping', 'visit/parking-and-toilets', 'residents/local-services',
         'do/walks', 'do/dog-walks', 'town/history', 'town/railway', 'council/index']
# Physical facilities, operators and separately scheduled activities can share an address.
aliases = {
    "The Saracen's Head": 'The Saracens Head Hotel', 'Rose & Crown': 'The Rose & Crown',
    'The Saturday market': 'Highworth Saturday Market', 'The market goes on': 'Highworth Saturday Market',
    'Highworth & District Lions Club': 'Highworth and District Lions Club',
    'Young Swindon & Wiltshire (formerly SMASH)': 'Young Swindon and Wiltshire',
    'Guided town walks with Visit Highworth': 'Guided town tours',
    'Highworth to Hannington countryside walk': 'Highworth to Hannington',
    'Visit Highworth Visitor Information Centre shop': 'Visit Highworth: Information Centre, Museum and Craft Centre',
    'HHS Museum and displays': 'Visit Highworth: Information Centre, Museum and Craft Centre',
}
schema_aliases = {'The Jolly Tar': 'The Jolly Tar, Hannington', 'The Red Lion': 'The Red Lion, Castle Eaton',
    'The Freke Arms': 'The Freke Arms, Swanborough', 'Swindon u3a': 'u3a groups',
    'Market Place and the High Street': 'The conservation area and its Georgian buildings',
    'Coleshill Estate (National Trust)': 'Coleshill — National Trust estate',
    'STEAM - Museum of the Great Western Railway': 'STEAM — Museum of the Great Western Railway'}
extra_names = {'Eastcott Cricklade Road': 'Eastcott Vets, Swindon', 'Wine Bar telephone': 'The Wine Bar',
               'Matt Fiddes Martial Arts': 'Matt Fiddes Martial Arts — Highworth'}
audit = json.loads((root / '_content-review.json').read_text())
directory = json.loads((root / '_directory-review.json').read_text())
venues, placements, evidence, documents = {}, [], [], {}
by_name = {}
appearances = defaultdict(list)

def slug(name):
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')

def selected(page, el):
    name = el.h3.get_text(strip=True)
    if page.startswith('visit/') or page == 'do/sport-and-recreation':
        return name != 'Become a stallholder'
    if page == 'town/railway':
        return name == 'Stanton Country Park'
    if page == 'council/index':
        return name in {'Highworth Town Council Offices', 'Highworth Town Council', 'Swindon Borough Council',
                        'The Saturday market', 'Allotments', 'Highworth Cemetery'}
    if page == 'do/walks' and name in {'Thames Path National Trail', "d'Arcy Dalton Way"}:
        return True
    return 'venue' in el.get('class', [])

def rich(node):
    if isinstance(node, Comment):
        return ''
    if isinstance(node, NavigableString):
        return str(node)
    attrs = {k: ' '.join(v) if isinstance(v, list) else v for k, v in node.attrs.items()}
    return {'tag': node.name, 'attrs': attrs, 'children': [rich(child) for child in node.children]}

def inner(node):
    return [rich(n) for n in node.children] if node else []

def add_check(venue, page, kind, scope, urls, date=None, status=None, note=None):
    check = dict(venue_id=venue, origin_page=page, kind=kind, scope=scope, source_urls=list(dict.fromkeys(urls)),
                 checked_on=date, status=status, source_date_note=note)
    if check not in evidence:
        evidence.append(check)

def bounds(text, starts, el):
    start = starts[el.sourceline-1] + el.sourcepos
    depth = 0
    for match in re.finditer(r'</?' + el.name + r'\b[^>]*>', text[start:], re.I):
        depth += -1 if match[0].startswith('</') else 1
        if depth == 0:
            return start, start + match.end()
    raise ValueError(f'Unclosed {el.name}')

for short in pages:
    page = short + '.html'
    path = root / page
    text = path.read_bytes().decode()
    text = re.sub(r'<!--(?:/?dh-listing(?: [a-z0-9-]+)?|/?dh-credits)-->','',text)
    soup = BeautifulSoup(text, 'html.parser')
    starts = [0] + [m.end() for m in re.finditer('\n',text)]
    marks = []
    documents[page] = (path,text,marks)
    graph = json.loads(soup.select_one('script[type="application/ld+json"]').string)['@graph'][-1]
    schema = {}
    for li in graph.get('itemListElement', []):
        item = li['item']
        schema[schema_aliases.get(item['name'], item['name'])] = item
    if graph['@type'] == 'GovernmentOffice':
        schema['Highworth Town Council Offices'] = graph
    for el in soup.select('main .venue, main .card'):
        if not el.h3 or not selected(short,el):
            continue
        body = el.select_one('.card-body') or el
        name = body.h3.get_text(' ',strip=True)
        title = aliases.get(name,name)
        slot = el.get('data-listing-id') or slug(name)
        vid = by_name.get(title) or (slot if name==title else slug(title))
        by_name[title] = vid
        by_name[name] = vid
        meta = body.select_one('.venue-meta')
        link = body.select_one('.card-link')
        head = body.select_one('.venue-head') or body.select_one('.listing-heading') or body.h3
        desc = [n for n in body.find_all(recursive=False) if n not in (head,meta,link)
                and not (n.name=='p' and n.select_one('.pill'))]
        pills = [rich(tag) for tag in body.select('.pill')]
        item = schema.pop(name,{})
        v = venues.setdefault(vid,dict(id=vid,name=title,address=None,telephone=None,email=None,website=None,
                                       contact=[],description=[],dog=None))
        dog = body.select_one('.dog-access')
        if dog:
            badge = dog.select_one('summary') or dog
            detail = dog.select_one('.dog-access-detail')
            policy = dict(label=badge.get_text(strip=True),detail=detail.get_text(strip=True) if detail else None,
                          colour=next(c.split('--')[1] for c in dog['class'] if '--' in c),
                          friendly=el['data-dog-friendly']=='true')
            if v['dog'] and policy != v['dog']:
                raise ValueError(f'Conflicting dog policies for {vid}')
            v['dog']=policy
        place=dict(page=page,slot=slot,venue_id=vid,layout='card' if body!=el else 'venue',
                   filtered=el.has_attr('data-listing-id'),anchor=el.get('id'),pills=pills,
                   description=[rich(n) for n in desc],link=rich(link) if link else None,
                   schema_name=item.get('name'), schema_description='description' in item)
        placements.append(place)
        appearances[vid].append((place,meta,link,item,name))
        a,b=bounds(text,starts,body)
        # For cards preserve the decorative media outside the replaceable card body.
        marks.extend([(a,'<!--dh-listing '+slot+'-->'),(b,'<!--/dh-listing-->')])
    if schema:
        raise ValueError(f'Unmatched structured listings on {page}: {schema.keys()}')
    # Replace only credits for migrated listings. Keep all other editorial citations in place.
    inserted=False
    for ul in soup.select('ul.listing-source-notes'):
        for li in ul.find_all('li',recursive=False):
            label=li.strong.get_text(strip=True).rstrip(':') if li.strong else ''
            name=label.removesuffix(' — dog access')
            match=next((p for p in placements if p['page']==page and by_name.get(name)==p['venue_id']),None)
            if not match:
                continue
            a,b=bounds(text,starts,li)
            marks.extend([(a,'<!--dh-credits-->'),(b,'<!--/dh-credits-->')])
            inserted=True
            when=re.search(r'\bchecked\s+(\d{1,2} [A-Za-z]+ 20\d{2})\b',li.get_text(' ',strip=True),re.I)
            date=datetime.strptime(when[1],'%d %B %Y').date().isoformat() if when else None
            urls=[a['href'] for a in li.select('a[href]')]
            add_check(match['venue_id'],page,'published credit',li.get_text(' ',strip=True),urls,date)
    if not inserted:
        raise ValueError(f'Missing listing credits on {page}')

# Choose one set of contact details per venue. Keep contextual descriptions and card labels on placements.
# The church office is explicitly labelled in its source. Public park access details come from the walks guide.
preferred_meta={'st-michael-and-all-angels-church':'town/charities.html','pentylands-country-park':'do/walks.html',
                'highworth-town-council':'council/index.html','swindon-borough-council':'council/index.html'}
phone_pattern=re.compile(r'(?<!\d)(?:0\d{4}\s?\d{6}|0\d{3}\s\d{3}\s\d{4})(?!\d)')
for vid, rows in appearances.items():
    v=venues[vid]
    ordered=sorted(rows,key=lambda row:row[0]['page']!=preferred_meta.get(vid))
    meta=next((m for _,m,_,_,_ in ordered if m),None)
    v['contact']=inner(meta)
    contact_text=meta.get_text(' ',strip=True) if meta else ''
    numbers=phone_pattern.findall(contact_text)
    v['telephone']=numbers[0] if numbers else None
    anchors=meta.select('a[href]') if meta else []
    mail=next((a['href'][7:] for a in anchors if a['href'].startswith('mailto:')),None)
    v['email']=mail
    url=next((a['href'] for a in anchors if a['href'].startswith(('https://','http://')) and
              a.get_text(strip=True).lower()!='map'),None)
    v['website']=url or next((l['href'] for _,_,l,_,_ in rows if l and l['href'].startswith(('https://','http://'))),None)
    # Keep an address only when explicitly identified in existing structured data or a published postal address.
    first=re.split(r'\s*·\s*',contact_text)[0].strip()
    if first and (re.search(r'\bSN\d',first) or
                  any(i.get('address') for _,_,_,i,_ in rows) and re.search(r'\b(Highworth|Swindon|Sevenhampton)\b',first)):
        v['address']=first
    defaults=rows[0][0]['description']
    v['description']=defaults
    for p,m,l,item,name in rows:
        if p['description']==defaults:
            p['description']=None
    for p,m,l,item,name in rows:
        if not v['website'] and item.get('url','').startswith(('https://','http://')):
            v['website']=item['url']
        if not v['telephone'] and item.get('telephone'):
            v['telephone']=item['telephone']
        if (not v['address'] or vid=='stanton-country-park') and item.get('address'):
            addr=item['address']
            v['address']=addr if isinstance(addr,str) else ', '.join(str(addr[k]) for k in
                ('streetAddress','addressLocality','addressRegion','postalCode') if addr.get(k))
    # References inside rich text resolve from the same editable columns as the metadata and JSON-LD.
    replacements={v['name']:'{{name}}'}
    for key in ('address','telephone','email','website'):
        val=v[key]
        if val: replacements[val]='{{'+key+'}}'
    if v['telephone']:
        digits=re.sub(r'\D','',v['telephone'])
        national='0'+digits[2:] if digits.startswith('44') else digits
        for dial in {digits,national,'+44'+national[1:]}:
            replacements['tel:'+dial]='{{telephone_href}}'
    if v['email']: replacements['mailto:'+v['email']]='{{email_href}}'
    if v['website']:
        host=urlsplit(v['website']).hostname or ''
        if host:
            replacements[host.removeprefix('www.')]='{{website_host}}'
    pattern=re.compile('|'.join(re.escape(k) for k in sorted(replacements,key=len,reverse=True))) if replacements else None
    def refs(value):
        if isinstance(value,str) and pattern:
            return pattern.sub(lambda m:replacements[m[0]],value)
        if isinstance(value,list): return [refs(x) for x in value]
        if isinstance(value,dict):
            result={k:refs(x) for k,x in value.items() if k!='attrs'}
            if 'attrs' in value:
                result['attrs']=dict(value['attrs'])
                href=result['attrs'].get('href')
                if href:
                    if v['website'] and href.rstrip('/')==v['website'].rstrip('/'):
                        result['attrs']['href']='{{website}}'
                    else:
                        result['attrs']['href']=replacements.get(href,href)
            return result
        return value
    v['contact']=refs(v['contact'])
    v['description']=refs(v['description'])
    for p,_,_,_,_ in rows:
        p['description']=refs(p['description'])
        p['link']=refs(p['link'])
    # Preserve previously documented links and their provenance even when multiple contact strips merge.
    for p,m,link,item,name in rows:
        urls=[a['href'] for a in (m.select('a[href]') if m else []) if a['href'].startswith(('http://','https://')) and a.get_text(strip=True)!='Map']
        if link and link['href'].startswith(('http://','https://')):urls.append(link['href'])
        if urls: add_check(vid,p['page'],'listing link','Published contact or visitor information',urls)

def attach(x,kind):
    name=extra_names.get(x['listing'],x['listing'])
    vid=by_name.get(name)
    if vid and any(p['page']==x['page'] for p,_,_,_,_ in appearances[vid]):
        add_check(vid,x['page'],kind,x.get('scope') or x.get('verification') or x.get('category') or x.get('status'),
                  x.get('source_urls',[]),x.get('checked_on'),x.get('status') or x.get('basis'),x.get('source_date_note'))

for key in ('listing_checks','priority_listing_checks'):
    for x in audit[key]: attach(x,'editorial review')
for x in audit['dog_access_checks']['listings']: attach(x,'dog access')
for x in directory['additions']: attach(dict(x,listing=x['name']),'directory review')
for vid in venues:
    if not any(e['venue_id']==vid for e in evidence):
        add_check(vid,appearances[vid][0][0]['page'],'review pending','No individual source check recorded',[])
if args.mark:
    for path,text,marks in documents.values():
        for index,marker in sorted(marks,reverse=True):
            text=text[:index]+marker+text[index:]
        path.write_bytes(text.encode())
data=dict(venues=list(venues.values()),placements=placements,evidence=evidence)
args.output.write_text(json.dumps(data,ensure_ascii=False))
print(f'{len(venues)} shared records, {len(placements)} placements, {len(evidence)} evidence records, {len(pages)} pages.')
