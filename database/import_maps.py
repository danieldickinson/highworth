"""One-time import of the published map snapshots. Run through psql with ON_ERROR_STOP."""
import csv
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
JS = ROOT / 'assets/js'


def snapshot(name):
    text = (JS / name).read_text()
    return json.loads(re.search(r'const locations = (\[.*?\]);', text, re.S)[1])


def records():
    for item in snapshot('defibrillator-map.js'):
        yield ('aed', item['id'], item['name'], '', item['access'], item['x'], item['y'],
               None, None, None, None,
               'https://highworthtowncouncil.gov.uk/wp-content/uploads/2026/07/Defib-Map-23.07.2026.png',
               '2026-11-01')
    for i, (lat, lon) in enumerate(snapshot('dog-bins.js'), 1):
        yield ('bin', i, f'Recorded dog-bin location {i}',
               'Council map location; current condition and availability are unverified.',
               'bin', None, None, lat, lon, None, None,
               'https://www.google.com/maps/d/viewer?mid=1s4-3oSEXaFsDKk-9qUpR31_Jp3nApofT',
               '2026-10-31')
    text = (JS / 'ghost-story-locations.js').read_text()
    data = json.loads(text.split('})(', 1)[1].strip()[:-2])
    for item in data['locations']:
        lat, lon = item['coordinates'] or (None, None)
        urls = [f'https://www.openstreetmap.org/way/{way}' for way in item['osm_way_ids']]
        if not urls:
            urls.append('http://highworthhistoricalsociety.org.uk/2020/01/30/home-farm-phantom/')
        yield ('story', item['number'], item['name'], item['note'], item['kind'], None, None,
               lat, lon, item['id'], json.dumps(item['lines']) if item.get('lines') else None,
               '\n'.join(urls), data['checked_on'])


if __name__ == '__main__':
    items = list(records())
    assert [sum(row[0] == layer for row in items) for layer in ('aed','bin','story')] == [19,38,5]
    print((ROOT / 'database/maps.sql').read_text())
    print('COPY map_location(layer,number,name,note,kind,x,y,latitude,longitude,anchor,lines,source,checked_on) '
          "FROM STDIN WITH (FORMAT csv, NULL 'NULL');")
    csv.writer(sys.stdout, lineterminator='\n').writerows(
        ['NULL' if value is None else value for value in row] for row in items)
    print(r'\.')
    print('COMMIT;')
