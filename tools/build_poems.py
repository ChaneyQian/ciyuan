"""生成 js/poem-data.js：「意境」用的诗句库与字音表。

诗句库  tools/poems.txt 里的名句选，加上三卷原文（洛神赋 / 琵琶行 / 春江花月夜）。
        《声律启蒙》的句子已在 js/shenglv-data.js，运行时一并检索，这里不重复。
字音表  库里出现的每个汉字的普通话读音（带声调），供内置拼音键入与韵律匹配用。
        读音取 pypinyin 在句中的注音，多音字取全库里最常见的那个读法。

用法:  python tools/build_poems.py
依赖:  pypinyin
"""
import io, json, os, re, collections
from pypinyin import lazy_pinyin, Style

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def read(p): return io.open(os.path.join(ROOT, p), encoding='utf-8').read()
def js_array(path, name):
    m = re.search(name + r'\s*=\s*(\[.*?\]);', read(path), re.S)
    return json.loads(m.group(1))

poems = []
for line in read('tools/poems.txt').splitlines():
    line = line.strip()
    if not line or line.startswith('#'): continue
    text, src = line.split('|')
    poems.append([text, src])
n_sel = len(poems)
for path, name, src in [('js/luoshen-data.js', r'MS\.LUOSHEN_TEXT', '魏·曹植《洛神赋》'),
                        ('js/pipa-data.js', r'MS\.PIPA_TEXT', '唐·白居易《琵琶行》'),
                        ('js/chunjiang-data.js', r'MS\.CHUNJIANG_TEXT', '唐·张若虚《春江花月夜》')]:
    for t in js_array(path, name): poems.append([t, src])

shenglv = json.loads(re.search(r'MS\.SHENGLV\s*=\s*(\[.*\]);?\s*$', read('js/shenglv-data.js'), re.S).group(1))
lines = [p[0] for p in poems] + [s for sec in shenglv for st in sec['stanzas'] for s in st]

han = re.compile(r'[㐀-鿿]')
votes = collections.defaultdict(collections.Counter)
for t in lines:
    for ch, py in zip(t, lazy_pinyin(t, style=Style.TONE3, neutral_tone_with_five=True, errors=lambda x: list(x))):
        if han.match(ch) and re.match(r'^[a-z]+[1-5]$', py): votes[ch][py] += 1
# 能活的字也都要有音
lex = read('js/lexicon.js')
for ch in set(re.findall(r"'([㐀-鿿])':\s*\{ kind", lex)) | set(''.join(re.findall(r"alias: '([^']*)'", lex))):
    if ch not in votes: votes[ch][lazy_pinyin(ch, style=Style.TONE3, neutral_tone_with_five=True)[0]] += 1
yin = ''.join(ch + c.most_common(1)[0][0] for ch, c in sorted(votes.items()))

out = ("/* 「意境」的诗句库与字音表，由 tools/build_poems.py 生成。诗句均为公有领域的古诗文。\n"
       " * MS.POEMS  [[诗句, 出处], ...]：前 %d 句是名句选（tools/poems.txt），其后是三卷原文\n"
       " * MS.YIN    「字+拼音+声调」连成一串，如 山shan1月yue4（5 为轻声）\n */\n"
       "window.MS = window.MS || {};\nMS.POEMS = %s;\nMS.YIN = %s;\n") % (
    n_sel, json.dumps(poems, ensure_ascii=False, separators=(',', ':')), json.dumps(yin, ensure_ascii=False))
io.open(os.path.join(ROOT, 'js/poem-data.js'), 'w', encoding='utf-8', newline='\n').write(out)
print('poems', len(poems), '(selected', n_sel, ') chars', len(votes), 'bytes', len(out.encode('utf-8')))
