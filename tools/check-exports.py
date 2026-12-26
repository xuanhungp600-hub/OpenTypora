"""Inspect generated artifacts from a trusted isolated field run, without a GUI.

Requires Python >=3.10, pymupdf, pypdf, lxml and python-docx. Optional Pandoc
adds independent readers for the text exchange formats. Run from repository root.
"""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
from zipfile import ZipFile

import pymupdf as fitz
from pypdf import PdfReader
from lxml import etree, html
from docx import Document

parser = argparse.ArgumentParser()
parser.add_argument('run', type=Path)
parser.add_argument('--only', default='')
args = parser.parse_args()
run = args.run.resolve()
if not run.is_relative_to(Path('output/playwright').resolve()):
    raise ValueError('Expected an isolated field run directory')
results = {}
selected = set(filter(None, args.only.split(',')))
def output(batch='exports'):
    path = Path(json.loads((run / (batch + '.json')).read_text(encoding='utf8'))['dir']).resolve()
    if not path.is_relative_to(run):
        raise ValueError('Output directory outside this run')
    return path

def ensure(condition, message):
    if not condition:
        raise ValueError(message)

def verify(name, fn):
    if selected and name not in selected:
        return
    try:
        info = fn()
        results[name] = {'ok': True, 'info': info}
    except Exception as e:
        results[name] = {'ok': False, 'error': str(e)[:500]}
    print(name, results[name])

def pdf(batch, mm):
    dest = output(batch) / 'study.pdf'
    pdf = fitz.open(dest)
    ensure(len(pdf) > 1, 'Missing pages')
    sheets, chinese, figures, footer = [], '', 0, 0
    for page in pdf:
        rect = page.rect
        size = (round(rect.width*25.4/72, 1), round(rect.height*25.4/72, 1))
        sheets.append(size)
        ensure(all(abs(a-b)<1.2 for a,b in zip(size,mm)), 'Wrong page size '+str(size))
        text = re.sub(r'\s+', '', page.get_text())
        chinese += text
        ensure(len(text)>12, f'Empty page {page.number+1}')
        if f'InkFoldstudy{page.number+1}/{len(pdf)}' in text:
            footer+=1
        figures+=len(page.get_images())
        thumbnail = page.get_pixmap(matrix=fitz.Matrix(.72,.72),colorspace=fitz.csGRAY)
        ensure(min(thumbnail.samples)<170, 'Blank page')
    independent=PdfReader(dest)
    ensure(len(independent.pages)==len(pdf),'Inconsistent PDF page count')
    ensure(all(word in chinese for word in ('求和','本地校核结束42','return','结果','记录正文')), 'Missing PDF text '+chinese[-240:])
    ensure(figures>=2 or len(pdf[1].get_drawings())>20, 'Missing graphics')
    if batch=='exports':
        ensure(footer==len(pdf), 'Footer missing '+str(footer)+' of '+str(len(pdf)))
    return {'sheets_mm':sheets, 'footer_pages':footer,'images':figures,'text_length':len(chinese)}

def inspect_zip(z):
    ensure(z.testzip() is None, 'Corrupt ZIP member')
    for f in z.namelist():
        if f.endswith(('.xml','.rels','.xhtml','.opf')):
            etree.fromstring(z.read(f), parser=etree.XMLParser(resolve_entities=False,no_network=True))

def bitmap(data,width=None):
    pix=fitz.Pixmap(data)
    if width:
        ensure(pix.width==width and pix.height>500,'Incorrect raster size '+str((pix.width,pix.height)))
    ensure(pix.width>0 and pix.height>0,'Raster dimensions invalid')
    samples=pix.samples
    if pix.width*pix.height>500:
        ensure(max(samples)-min(samples)>60,'Flat bitmap')
        if pix.alpha:
            ensure(max(samples[pix.n-1::pix.n])>50,'Transparent bitmap')
        elif width:
            ensure(sum(v<190 for v in samples[::37])>150,'Nearly blank export')
    return [pix.width,pix.height]

def word():
    file=output()/'study.docx'
    doc=Document(file)
    text='\n'.join(p.text for p in doc.paragraphs)
    ensure('本地校核结束' in text and '    return sum(items)' in text and doc.tables,'Word text/structure')
    with ZipFile(file) as z:
        inspect_zip(z)
        media=[bitmap(z.read(n)) for n in z.namelist() if n.startswith('word/media/') and n.endswith('.png')]
        ensure(len(media)>=7,'Word images '+str(media))
        root=etree.fromstring(z.read('word/document.xml'))
        labels=root.xpath('//*[local-name()="docPr"]/@name')
        ensure(sum(x.startswith('InkFoldDiagram:') for x in labels)==3,'Diagram descriptions '+str(labels))
        ensure(labels.count('独立公式')==2 and '行内公式' in labels,'Word math images')
        ensure(len(root.xpath('//*[local-name()="checkbox"]'))==2,'Word tasks')
        fn=etree.fromstring(z.read('word/footnotes.xml'))
        ensure(root.xpath('//*[local-name()="footnoteReference"]/@*[local-name()="id"]')==['1'],'Word footnote reference')
        notes=fn.xpath('//*[local-name()="footnote" and @*[local-name()="id"]="1"]')
        ensure(len(notes)==1 and '本例仅供排版和写作验证。' in ''.join(notes[0].itertext()),'Word native footnote missing')
        ensure({'InkTOC','InkAlertTIP'}.issubset({p.style.style_id for p in doc.paragraphs}),'Word semantic styles')
        codes=[p.style.style_id for p in doc.paragraphs if p.style.style_id.startswith('InkCode_')]
        ensure(len(set(codes))==7,'Language styles '+str(codes))
        return {'images':media,'paragraphs':len(doc.paragraphs),'styles':len(codes),'tables':len(doc.tables)}

def book(ext):
    epub=ext=='epub'
    with ZipFile(output()/('study.'+ext)) as z:
        inspect_zip(z)
        mime=b'application/epub+zip' if epub else b'application/vnd.oasis.opendocument.text'
        ensure(z.infolist()[0].filename=='mimetype' and z.infolist()[0].compress_type==0 and z.read('mimetype')==mime,'Bad mimetype entry')
        content=z.read('EPUB/content.xhtml' if epub else 'content.xml').decode()
        ensure(all(s in content for s in ['本地校核结束','return sum(items)','☑','☐','Reader-&gt;Writer','\\dv{f}{x}']), 'Document or metadata missing')
        images=[bitmap(z.read(n)) for n in z.namelist() if n.lower().endswith('.png')]
        ensure(len(images)==4 and sum(w>100 for w,h in images)>=3,'Embedded media '+str(images))
        source=output()/'study.html'
        if source.exists():
            from urllib.parse import unquote
            charts=html.fromstring(source.read_bytes()).xpath('//figure/img/@src')
            ensure(len(charts)==3,'Missing chart source')
            for uri, (w,h) in zip(charts,images):
                svg=etree.fromstring(unquote(uri.split(',',1)[1]).encode(),parser=etree.XMLParser(resolve_entities=False,no_network=True))
                dx,dy=map(float,svg.get('viewBox').split()[-2:])
                ensure(abs((w/h)/(dx/dy)-1)<.025,f'Distorted chart {w}x{h}, original {dx}x{dy}')
        if epub:
            ensure('data-align="right"' in content,'EPUB alignment')
            opf=etree.fromstring(z.read('EPUB/content.opf'))
            for name in opf.xpath('//*[local-name()="item"]/@href'):
                ensure('EPUB/'+name in z.namelist(), 'Missing EPUB entry '+name)
            ensure(content.count('application/x-tex')>=3,'EPUB math')
            toc=etree.fromstring(z.read('EPUB/nav.xhtml'))
            ensure(len(toc.xpath('//*[local-name()="a"]'))>=5,'EPUB outline')
        else:
            ensure('<text:note-body>' in content and '本例仅供排版和写作验证。' in content,'ODT footnote missing')
            ensure(all(('text:style-name="'+label+'"') in content for label in ['InkTOC','InkAlertTIP','InkCell_right']),'ODT semantic styles')
            ensure(content.count('InkFoldDiagram:')==3 and content.count('InkCode_')>=14,'ODT picture descriptions/code styles')
        return {'media':images,'entries':len(z.namelist())}

def webpage(plain):
    dom=html.fromstring((output()/('study.plain.html' if plain else 'study.html')).read_bytes())
    ensure(not dom.xpath('//script|//iframe|//object|//embed|//*[@onload or @onclick or @onerror]'),'Unsafe embedded element')
    ensure(dom.xpath('//meta[@http-equiv="Content-Security-Policy"]'),'Missing content policy')
    ensure(all(i.startswith('data:image/') for i in dom.xpath('//img/@src')),'Non-local image')
    ensure(len(dom.xpath('//figure/img'))==3 and len(dom.xpath('//math'))>=3,'Images and math')
    ensure(len(dom.xpath('//pre/code'))==7 and 'function total(items)' in dom.text_content(),'Code blocks')
    ensure('本地校核结束' in dom.text_content() and len(dom.xpath('//table'))==1,'HTML text/table')
    if plain:
        ensure(not dom.xpath('//style|//*[@style]'),'Inline styles in plain HTML')
        ensure(dom.xpath('//th/@align')==['left','right'],'Plain HTML alignment')
    else:
        ensure(len(dom.xpath('//figure[@data-source]'))==3 and len(dom.xpath('//pre/code//span'))>20,'Source metadata or code tokens')
        ensure('data:font/' in dom.text_content() or 'woff2;base64,' in dom.text_content(),'Embedded font missing')
    return {'images':len(dom.xpath('//img')), 'math':len(dom.xpath('//math')), 'tokens':len(dom.xpath('//pre/code//span'))}

def markup(ext,reader):
    path=output()/('study.'+ext)
    data=path.read_text(encoding='utf8')
    if ext=='tex':
        ensure('\\usepackage{physics}' in data and '\\begin{tabular}{lr}' in data,'TeX missing math package/alignment')
    if ext=='opml':
        node=etree.fromstring(path.read_bytes())
        ensure(len(node.xpath('//outline'))>=5 and '```python' in data, 'OPML structure')
    if ext=='rtf':
        ensure(data.startswith('{\\rtf1') and data.count('\\pict')>=4,'RTF media missing')
    else:
        ensure('本地校核结束' in data and 'return sum(items)' in data,'Text export truncated')
    binary=shutil.which('pandoc')
    if binary:
        parsed=subprocess.run([binary,'--sandbox','-f',reader,'-t','plain','--wrap=none'],input=path.read_bytes(),capture_output=True,timeout=12,check=True)
        txt=parsed.stdout.decode('utf8')
        ensure('求和' in txt and '本地校核结束' in txt and 'return sum(items)' in txt, 'Readback '+txt[-180:])
        return {'reader':'pandoc '+reader,'characters':len(txt),'warnings':parsed.stderr.decode(errors='replace')[:160]}
    return {'reader':'structural only','characters':len(data)}

def publication():
    doc=fitz.open(output('publication')/'发行样稿.pdf')
    p=doc[0]
    text=''.join(p.get_text().split())
    ensure(abs(p.rect.width-612)<2 and abs(p.rect.height-792)<2,'Wrong Letter preset')
    ensure('InkFold小墨' in text and 'page1/'+str(len(doc)) in text, 'YAML header / footer '+text[:180])
    ensure('title:' not in text and '春日录音' in text,'Metadata printed unexpectedly')
    return {'title':doc.metadata.get('title'),'pages':len(doc),'points':[p.rect.width,p.rect.height],'text':text[:160]}

if (run/'publication.json').exists():
    verify('publication',publication)
verify('a4',lambda:pdf('exports',(210,297)))
verify('landscape',lambda:pdf('landscape',(210,148)))
verify('word',word)
for kind in ['epub','odt']:
    verify(kind,lambda:book(kind))
verify('html',lambda:webpage(False))
verify('plain',lambda:webpage(True))
verify('png',lambda:bitmap((output()/'study.png').read_bytes(),1024))
verify('jpeg',lambda:bitmap((output('jpeg')/'study.jpg').read_bytes(),800))
for ext,reader in dict(tex='latex',rst='rst',wiki='mediawiki',textile='textile',rtf='rtf',opml='opml').items():
    verify(ext,lambda:markup(ext,reader))
ensure(results and (not selected or selected==results.keys()),'Invalid test selection')
report='artifacts'+('-'+'-'.join(sorted(selected)) if selected else '')+'.json'
(run/report).write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf8')
raise SystemExit(0 if all(r['ok'] for r in results.values()) else 1)
