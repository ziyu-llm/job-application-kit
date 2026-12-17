"""重新裁简历 PDF 用的字体。平时不用跑：裁好的放在 assets/typst/fonts/，跟着仓库走。

  pip install fonttools
  python3 scripts/typst/subset-fonts.py <放 NotoSerifSC-Regular.otf、-Bold.otf 的文件夹> <放 NewCM10-*.otf 的文件夹>

中文：Noto Serif SC 2.003（github.com/notofonts/noto-cjk 的 14_NotoSerifSC.zip），只留 GBK 里的字（约 2.1 万，生僻人名地名大多在里面）。
英文：New Computer Modern 8.1.1（CTAN newcomputermodern），原样复制，不裁。
改简历页的纸面也用这几份，但 Chrome 读不了 NewCM10 的 Regular 和 Italic（字体检查报 Failed validating CharStrings INDEX），
所以另存两份放在 assets/typst/paper-fonts/，只给网页显示用，PDF 不用它：把同样的轮廓重写一遍、压成 WOFF2，字和轮廓一个都不动。
不要为了省地方裁掉里面的字，也不要改字形：Regular 的许可证规定，改了字形或增减了字，整个插件就得改用 GPL。
只留 kern,liga,ccmp,mark 这几种排版功能：全留会带进大量异体字形，字形数超过 32767 后，编号靠后的字在 PDF 里读出来是空的，画面上看不出。
裁完跑 npx vitest run tests/acceptance/resume-pdf.test.ts，它会把每个字排进 PDF 再读回来。
"""
import json, os, shutil, subprocess, sys, tempfile
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'assets', 'typst', 'fonts')
noto, newcm = sys.argv[1], sys.argv[2]

chars = set(map(chr, range(0x20, 0x180))) | set(map(chr, range(0x2000, 0x2070))) | set(map(chr, range(0x3000, 0x3040))) | set(map(chr, range(0xFF00, 0xFFF0))) | set('•→×≥≤≈±℃√')
for a in range(0x81, 0xFF):
    for b in range(0x40, 0xFF):
        try: chars.add(bytes([a, b]).decode('gbk'))
        except UnicodeDecodeError: pass

covered = set()
with tempfile.NamedTemporaryFile('w', suffix='.txt', encoding='utf8') as text:
    text.write(''.join(sorted(chars))); text.flush()
    for weight in ('Regular', 'Bold'):
        out = os.path.join(OUT, f'NotoSerifSC-{weight}.otf')
        subprocess.run(['pyftsubset', os.path.join(noto, f'NotoSerifSC-{weight}.otf'), f'--text-file={text.name}', '--layout-features=kern,liga,ccmp,mark', '--name-IDs=*', '--no-hinting', '--notdef-outline', f'--output-file={out}'], check=True)
for weight in ('Regular', 'Bold', 'Italic'):
    shutil.copy(os.path.join(newcm, f'NewCM10-{weight}.otf'), OUT)

PAPER = os.path.join(ROOT, 'assets', 'typst', 'paper-fonts'); os.makedirs(PAPER, exist_ok=True)
for style in ('Regular', 'Italic'):
    font = TTFont(os.path.join(OUT, f'NewCM10-{style}.otf'), recalcTimestamp=False); glyphs = font.getGlyphOrder()
    top = font['CFF '].cff.topDictIndex[0]; shapes = font.getGlyphSet()
    for glyph in glyphs:
        old, _ = top.CharStrings.getItemAndSelector(glyph); pen = T2CharStringPen(None, None, roundTolerance=0); shapes[glyph].draw(pen)
        new = pen.getCharString(old.private, old.globalSubrs, optimize=False); width = round(shapes[glyph].width)
        if width != old.private.defaultWidthX: new.program.insert(0, width - old.private.nominalWidthX)
        index = top.CharStrings.charStrings[glyph]; top.CharStrings.charStringsIndex[index] = new
    for table in ('FFTM', 'PfEd'): del font[table]  # 字体编辑软件自己的记录，显示用不到
    font.flavor = 'woff2'; out = os.path.join(PAPER, f'NewCM10-{style}.woff2'); font.save(out)
    before, after = TTFont(os.path.join(OUT, f'NewCM10-{style}.otf')).getGlyphSet(), TTFont(out).getGlyphSet(); assert list(before) == list(after)
    for glyph in glyphs:
        a, b = RecordingPen(), RecordingPen(); before[glyph].draw(a); after[glyph].draw(b); assert a.value == b.value and before[glyph].width == after[glyph].width, glyph
for name in sorted(os.listdir(OUT)):
    size = os.path.getsize(os.path.join(OUT, name)); cmap = TTFont(os.path.join(OUT, name)).getBestCmap()
    print(f'{name}  {size / 1e6:.2f} MB  {len(cmap)} 字')
    if name.endswith('Regular.otf'): covered |= set(cmap)

# 印得出来的字，存成一段一段的 [开始, 连续几个, 开始, 连续几个, …]，插件用它找出印不出的字
ranges = []
for code in sorted(covered):
    if ranges and code == ranges[-2] + ranges[-1]: ranges[-1] += 1
    else: ranges += [code, 1]
with open(os.path.join(ROOT, 'src', 'resume-pdf', 'glyphs.json'), 'w') as f: json.dump(ranges, f, separators=(',', ':')); f.write('\n')
print('共印得出', len(covered), '个字')
