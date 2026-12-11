"""Write the single-transaction psql import to stdout. Input is import_listings.py's JSON."""
import csv
import json
from pathlib import Path
import sys

directory = Path(__file__).resolve().parent
payload = json.loads(Path(sys.argv[1]).read_text())
print((directory / 'listings.sql').read_text())
print('COPY listing_import FROM STDIN WITH (FORMAT csv);')
csv.writer(sys.stdout, lineterminator='\n').writerow([json.dumps(payload, ensure_ascii=False)])
print(r'\.')
print((directory / 'finish_listings.sql').read_text())
