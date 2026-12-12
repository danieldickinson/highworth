"""One-time extraction of reviewed page sections and shared navigation for psql."""
import csv
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
LABELS = {'h1':'Page heading','h2':'Section heading','h3':'Heading','h4':'Subheading',
          'a':'Link text','button':'Button','li':'List item','strong':'Emphasis','em':'Emphasis',
          'p':'Paragraph','label':'Label','option':'Choice','legend':'Legend','summary':'Summary',
          'figcaption':'Photo credit','time':'Review date','nav':'Navigation'}
CLASSES = {'lede':'Introduction','eyebrow':'Eyebrow','f-value':'Fact','f-sub':'Fact detail',
           'f-label':'Fact label','pill':'Tag','kicker':'Lead text','small':'Note','fine':'Footer text'}
VOID = set('area base br col embed hr img input link meta param source track wbr'.split())


class Section(HTMLParser):
    """Keep layout under server control. Only typed fields go to the editor."""
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.source = source
        self.lines = [0]+[m.end() for m in re.finditer('\n',source)]
        self.stack = []
        self.fields = []
        self.replacements = []
        self.feed(source)
        self.close()

    def source_offset(self):
        row,col = self.getpos()
        return self.lines[row-1]+col

    def add(self,start,end,kind,label):
        raw = self.source[start:end]
        value = html.unescape(raw)
        if kind == 'text' and value in ('›','·','.','|','—'):
            return
        field = {'type':kind,'label':label,'value':value}
        self.replacements.append((start,end,'@@DH'+str(len(self.fields))+'@@'))
        self.fields.append(field)

    def handle_starttag(self,tag,attrs):
        attrs = dict(attrs)
        raw = self.get_starttag_text()
        if tag in ('a','img'):
            for m in re.finditer(r'\s(href|alt|src)="([^"]*)"',raw):
                key = m[1]
                label = {'href':'Link destination','alt':'Image description','src':'Image URL'}[key]
                self.add(self.source_offset()+m.start(2),self.source_offset()+m.end(2),key,label)
        if tag=='time' and 'datetime' in attrs:
            start = self.source_offset()
            end = self.source.index('</time>',start)+7
            self.replacements.append((start,end,'@@DH'+str(len(self.fields))+'@@'))
            self.fields.append({'type':'date','label':'Review date','value':attrs['datetime']})
        if tag not in VOID:
            css = attrs.get('class','').split()
            label = next((CLASSES[c] for c in css if c in CLASSES),LABELS.get(tag,'Text'))
            self.stack.append((tag,label))

    def handle_endtag(self,tag):
        for i in reversed(range(len(self.stack))):
            if self.stack[i][0]==tag:
                del self.stack[i:]
                break

    def handle_data(self,data):
        if not data.strip() or not self.stack or self.stack[-1][0] in ('time','svg','script','style'):
            return
        start = self.source_offset()
        end = self.source.find('<',start)
        if end<0:
            end=len(self.source)
        raw = self.source[start:end]
        assert html.unescape(raw)==data, raw[:100]
        self.add(start+len(raw)-len(raw.lstrip()),start+len(raw.rstrip()),'text',self.stack[-1][1])

    def result(self,kind,title):
        pattern = self.source
        assert '@@DH' not in pattern
        for start,end,marker in reversed(self.replacements):
            pattern=pattern[:start]+marker+pattern[end:]
        return dict(kind=kind,title=title,pattern=pattern,fields=self.fields)


def extract(path):
    source = (ROOT/path).read_text()
    start = source.index('<a class="skip"')
    end = source.index('</footer>')+9
    body = source[start:end]
    # Directory content is already canonical in PostgreSQL. Keep only insertion points.
    body = re.sub(r'(<!--dh-(listing|credits)\b.*?-->).*?(<!--/dh-\2-->)',r'\1\3',body,flags=re.S)
    header,rest = body.split('</header>')
    inner,footer = rest.split('<footer class="endcap">')
    hero,main = inner.split('<main id="main" class="wrap">')
    main,tail = main.split('</main>')
    assert not tail.strip()
    common = [header+'</header>', '<footer class="endcap">'+footer]
    if path.startswith('visit/'):
        tools = re.search(r'<div class="visit-tools">.*?(?=<!-- ===)',main,re.S)
        common.append(tools[0].strip())
        main=main[:tools.start()]+main[tools.end():]
    for i,fragment in enumerate(common):
        if i<2:
            fragment=fragment.replace('href="../','href="').replace(' class="active" aria-current="page"','')
        if i in shared:
            assert shared[i]==fragment,path
        shared[i]=fragment
    blocks=[Section(hero).result('hero','Page introduction')]
    content,credits=main.split('<details class="sources">')
    for part in re.split(r'(<section\b.*?</section>)',content,flags=re.S):
        if not re.sub(r'<!--.*?-->','',part,flags=re.S).strip():
            continue
        section=Section(part)
        heading=next((f['value'] for f in section.fields if f['label']=='Section heading'),None)
        title=heading or ('Quick facts' if 'class="facts"' in part else 'Page notes and links')
        blocks.append(section.result('section' if part.startswith('<section') else 'intro',title))
    blocks.append(Section('<details class="sources">'+credits).result('credits','Sources and credits'))
    return blocks


if __name__=='__main__':
    shared={}
    documents=[]
    for item in ET.parse(ROOT/'sitemap.xml').findall('{*}url/{*}loc'):
        path=urlsplit(item.text).path.lstrip('/')
        if not path or path.endswith('/'):
            path+='index.html'
        sections=extract(path)
        name='Home' if path=='index.html' else 'Council information' if path=='council/index.html' else Path(path).stem.replace('-',' ').capitalize()
        documents.append(dict(path=path,name=name,sections=sections))
    titles=['Header and navigation','Footer','Visit filters and dog access key']
    documents.append(dict(path='@shared',name='Shared site content',
        sections=[Section(fragment).result(kind,titles[i]) for i,(kind,fragment) in
                  enumerate(zip(['header','footer','filters'],shared.values()))]))
    print((ROOT/'database/pages.sql').read_text())
    print('COPY page_import FROM STDIN WITH (FORMAT csv);')
    writer=csv.writer(sys.stdout,lineterminator='\n')
    for doc in documents:
        writer.writerow([json.dumps(doc,ensure_ascii=False)])
    print(r'\.')
    print("""INSERT INTO content_page(path,name)
        SELECT payload->>'path',payload->>'name' FROM page_import;
    INSERT INTO content_section(page,position,kind,title,pattern,fields)
        SELECT payload->>'path',ordinality,block->>'kind',block->>'title',block->>'pattern',block->'fields'
        FROM page_import CROSS JOIN LATERAL jsonb_array_elements(payload->'sections') WITH ORDINALITY AS s(block,ordinality);
    COMMIT;""")
