#!/usr/bin/env python3
"""隐私检查：commit / push 之前，拦下和本机真实简历逐字相同的内容、以及私人关键词。

这个脚本会提交进仓库，但里面不含任何个人信息。个人的东西都在主仓库的 private/ 文件夹里（.gitignore 忽略）：
  private/privacy.json   {"resume_dirs": [...], "keywords": [...], "allow": [...]}
    resume_dirs  真实简历所在的文件夹（PDF / Word），每次检查前从这里现生成指纹
    keywords     出现就拦的词（姓名、邮箱、学校、地址、平台昵称……），不区分大小写
    allow        确认没问题的片段（例如很常见的课程名组合），命中的片段落在这些字里就放行
  private/.fingerprints.json  指纹缓存（简历没改就不重新读）

判定（先把文字做 NFKC、转小写、去掉所有空白）：
  - 中文：任意连续 20 个字和简历一样（这 20 个字里至少 8 个汉字）
  - 英文等：任意连续 40 个字符和简历一样（大约 6–7 个单词）
  - 出现任何一个 keyword
  - 出现简历里的邮箱或电话

用法：
  privacy-check.py staged            检查暂存区里要提交的文件（pre-commit 用）
  privacy-check.py message FILE      检查提交信息（commit-msg 用）
  privacy-check.py push REMOTE       从标准输入读 pre-push 的参数，检查要推上去的全部提交（内容、提交信息、作者邮箱）
  privacy-check.py rev REV...        检查这些提交能走到的全部历史（审计用，例如 rev --all）
  privacy-check.py files PATH...     检查工作区里的这些文件
  privacy-check.py selftest          用简历里的一句话做一个假文件，确认会被拦下

产品负责人的电脑上（git config privacy.required 为 true，或者有 private/.fingerprints.json）：
找不到 private/privacy.json 或者读不了简历时，一律拦下（宁可多拦）。
别人克隆的仓库没有这些私人配置，跳过隐私检查，只提示一句；类型检查和测试照跑。
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import zipfile
from pathlib import Path

ZH_WIN, ZH_MIN_HAN, EN_WIN = 20, 8, 40
TEXT_EXT_SKIP = {'.woff', '.woff2', '.ico', '.zip', '.gz'}
IMG_EXT = {'.png', '.jpg', '.jpeg', '.webp', '.gif'}
HAN = re.compile(r'[㐀-鿿]')


def git(*args, input=None, check=True):
    r = subprocess.run(['git', *args], capture_output=True, input=input)
    if check and r.returncode != 0:
        raise SystemExit(f'[隐私检查] git {" ".join(args)} 失败：{r.stderr.decode(errors="ignore")}')
    return r.stdout


def private_dir() -> Path:
    # worktree 也用主仓库的 private/
    common = Path(git('rev-parse', '--path-format=absolute', '--git-common-dir').decode().strip())
    return common.parent / 'private'


def norm(s: str) -> str:
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', s)).lower()


# ---------- 读各种文件里的文字 ----------

def pdf_text(data: bytes) -> str:
    if not shutil.which('pdftotext'):
        raise SystemExit('[隐私检查] 没有 pdftotext（brew install poppler），没法检查 PDF，先拦下。')
    with tempfile.NamedTemporaryFile(suffix='.pdf') as f:
        f.write(data)
        f.flush()
        return subprocess.run(['pdftotext', f.name, '-'], capture_output=True, text=True).stdout


def docx_text(data: bytes) -> str:
    out = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            if name.startswith('word/') and name.endswith('.xml'):
                xml = z.read(name).decode('utf-8', 'ignore')
                xml = re.sub(r'</w:p>|<w:br/>|<w:tab/>', '\n', xml)
                out.append(re.sub(r'<[^>]+>', '', xml))
    import html
    return html.unescape('\n'.join(out))


def ocr_bin() -> Path | None:
    """macOS 自带的文字识别。第一次用时编译到 private/bin/ocr。"""
    target = private_dir() / 'bin' / 'ocr'
    src = Path(__file__).with_name('privacy-ocr.swift')
    if target.exists() and target.stat().st_mtime >= src.stat().st_mtime:
        return target
    if not shutil.which('swiftc'):
        return None
    target.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(['swiftc', '-O', str(src), '-o', str(target)], capture_output=True)
    return target if r.returncode == 0 else None


def image_text(data: bytes, ext: str) -> str | None:
    tool = ocr_bin()
    if tool is None:
        return None
    with tempfile.NamedTemporaryFile(suffix=ext) as f:
        f.write(data)
        f.flush()
        return subprocess.run([str(tool), f.name], capture_output=True, text=True).stdout


def extract(path: str, data: bytes) -> str | None:
    ext = os.path.splitext(path)[1].lower()
    if ext in TEXT_EXT_SKIP:
        return ''
    if ext == '.pdf':
        return pdf_text(data)
    if ext in ('.docx', '.dotx'):
        return docx_text(data)
    if ext in IMG_EXT:
        return image_text(data, ext)
    return data.decode('utf-8', 'ignore')


# ---------- 指纹 ----------

def load_config():
    cfg_path = private_dir() / 'privacy.json'
    if not cfg_path.exists():
        raise SystemExit(f'[隐私检查] 找不到 {cfg_path}，先拦下。见 scripts/privacy-check.py 开头的说明。')
    cfg = json.loads(cfg_path.read_text())
    files = []
    for d in cfg.get('resume_dirs', []):
        for p in sorted(Path(os.path.expanduser(d)).rglob('*')):
            if p.suffix.lower() in ('.pdf', '.docx') and not p.name.startswith('~$'):
                files.append(p)
    if not files:
        raise SystemExit('[隐私检查] resume_dirs 里一份简历都没找到，先拦下。')
    stamp = hashlib.sha256(json.dumps([[str(p), p.stat().st_mtime, p.stat().st_size] for p in files]).encode()).hexdigest()
    cache = private_dir() / '.fingerprints.json'
    if cache.exists():
        c = json.loads(cache.read_text())
        if c.get('stamp') == stamp:
            return cfg, set(c['zh']), set(c['en']), c['emails'], c['phones'], len(files)
    text = '\n'.join(extract(str(p), p.read_bytes()) or '' for p in files)
    zh, en = set(), set()
    for line in text.splitlines():
        n = norm(line)
        for i in range(len(n) - ZH_WIN + 1):
            w = n[i:i + ZH_WIN]
            if len(HAN.findall(w)) >= ZH_MIN_HAN:
                zh.add(w)
        for i in range(len(n) - EN_WIN + 1):
            en.add(n[i:i + EN_WIN])
    emails = sorted({e.lower() for e in re.findall(r'[\w.+-]+@[\w-]+\.[\w.]+', text)})
    phones = sorted({re.sub(r'\D', '', p) for p in re.findall(r'\+?\d[\d\s()-]{8,}\d', text) if len(re.sub(r'\D', '', p)) >= 10})
    cache.write_text(json.dumps({'stamp': stamp, 'zh': sorted(zh), 'en': sorted(en), 'emails': emails, 'phones': phones}))
    return cfg, zh, en, emails, phones, len(files)


class Checker:
    def __init__(self):
        self.cfg, self.zh, self.en, self.emails, self.phones, self.n_resumes = load_config()
        self.keywords = [k.lower() for k in self.cfg.get('keywords', []) if k.strip()]
        self.allow = [norm(a) for a in self.cfg.get('allow', []) if a.strip()]
        self.problems: list[str] = []
        self.skipped_images: list[str] = []

    def allowed(self, piece: str) -> bool:
        return any(piece in a for a in self.allow)

    def check_text(self, where: str, text: str):
        n = norm(text)
        low = unicodedata.normalize('NFKC', text).lower()
        hits = []
        for k in self.keywords:
            if k in low or norm(k) in n:
                hits.append(f'关键词「{k}」')
        for e in self.emails:
            if e in low:
                hits.append('简历里的邮箱')
        for p in self.phones:
            if any(re.sub(r'\D', '', t) == p for t in re.findall(r'\+?\d[\d\s()-]{8,}\d', text)):
                hits.append('简历里的电话')
        same = []
        i = 0
        while i <= len(n) - ZH_WIN:
            w = n[i:i + ZH_WIN]
            if w in self.zh and not self.allowed(w):
                j = i + ZH_WIN
                while j < len(n) and n[i:j + 1][-ZH_WIN:] in self.zh:
                    j += 1
                same.append(n[i:j])
                i = j
            else:
                i += 1
        i = 0
        while i <= len(n) - EN_WIN:
            w = n[i:i + EN_WIN]
            if w in self.en and not self.allowed(w):
                j = i + EN_WIN
                while j < len(n) and n[j + 1 - EN_WIN:j + 1] in self.en:
                    j += 1
                same.append(n[i:j])
                i = j
            else:
                i += 1
        for s in same:
            hits.append(f'和简历连续相同 {len(s)} 字：「{s[:30]}…」')
        if hits:
            self.problems.append(f'  {where}\n' + '\n'.join(f'      - {h}' for h in dict.fromkeys(hits)))

    def check_blob(self, where: str, data: bytes):
        text = extract(where, data)
        if text is None:
            self.skipped_images.append(where)
            return
        self.check_text(where, text)

    def finish(self, what: str) -> int:
        if self.skipped_images:
            self.problems.append('  这些图片没法识别文字（没有 swiftc），先拦下：\n' + '\n'.join(f'      - {p}' for p in self.skipped_images))
        if self.problems:
            print(f'[隐私检查] ✗ {what}：发现可能的个人信息，已拦下。\n' + '\n'.join(self.problems), file=sys.stderr)
            print('  确认是误报的片段，可以加进 private/privacy.json 的 allow。', file=sys.stderr)
            return 1
        print(f'[隐私检查] ✓ {what}（对照 {self.n_resumes} 份简历、{len(self.keywords)} 个关键词）', file=sys.stderr)
        return 0


# ---------- 各种入口 ----------

def blocked_path(path: str) -> bool:
    return path.startswith('private/') or path.endswith('.local.md') or re.search(r'(^|/)\.env($|\.)', path) and not path.endswith('.env.example')


def cmd_staged() -> int:
    c = Checker()
    names = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').decode().split('\0')
    for path in filter(None, names):
        if blocked_path(path):
            c.problems.append(f'  {path}\n      - 这个位置的文件不能提交')
            continue
        c.check_blob(path, git('show', f':{path}'))
    email = git('config', 'user.email', check=False).decode().strip().lower()
    if email and (email in c.emails or any(k in email for k in c.keywords)):
        c.problems.append(f'  作者邮箱 {email}\n      - 是个人邮箱，换成 GitHub 的 noreply 地址')
    return c.finish(f'暂存区 {len([n for n in names if n])} 个文件')


def cmd_message(file: str) -> int:
    c = Checker()
    text = Path(file).read_text(errors='ignore')
    text = '\n'.join(l for l in text.splitlines() if not l.startswith('#'))
    c.check_text('提交信息', text)
    return c.finish('提交信息')


def scan_revs(c: Checker, rev_args: list[str]) -> int:
    commits = git('rev-list', *rev_args).decode().split()
    for sha in commits:
        meta = git('show', '-s', '--format=%an <%ae>%n%cn <%ce>%n%B', sha).decode(errors='ignore')
        c.check_text(f'提交 {sha[:8]} 的信息 / 作者', meta)
    seen = set()
    for line in git('rev-list', '--objects', *rev_args).decode(errors='ignore').splitlines():
        sha, _, path = line.partition(' ')
        if not path or sha in seen:
            continue
        seen.add(sha)
        if git('cat-file', '-t', sha).decode().strip() != 'blob':
            continue
        if blocked_path(path):
            c.problems.append(f'  {path}\n      - 这个位置的文件不能推送')
            continue
        c.check_blob(f'{path}（{sha[:8]}）', git('cat-file', '-p', sha))
    return len(commits)


def cmd_push(remote: str) -> int:
    """只把「这次要推去的那个远程」已有的提交当成推过了。
    不能用 --remotes：别的远程（比如从本机克隆来的 origin）里有的旧提交，这个远程不一定有。"""
    c = Checker()
    total = 0
    zero = '0' * 40
    known = git('for-each-ref', '--format=%(objectname)', f'refs/remotes/{remote}/').decode().split() if remote and '/' not in remote and ':' not in remote else []
    for line in sys.stdin.read().splitlines():
        parts = line.split()
        if len(parts) != 4:
            continue
        local_ref, local_sha, remote_ref, remote_sha = parts
        if local_sha == zero:
            continue  # 删除远程分支
        if local_ref.startswith('refs/tags/'):
            meta = git('cat-file', '-p', local_sha).decode(errors='ignore')
            c.check_text(f'标签 {local_ref}', meta)
        # 改写过历史再强制推送时，远程原来那个提交本机已经没有了：不排除它，把要推的全部提交都查一遍
        have = lambda sha: subprocess.run(['git', 'cat-file', '-e', f'{sha}^{{commit}}'], capture_output=True).returncode == 0
        rng = [local_sha] + ([f'^{remote_sha}'] if remote_sha != zero and have(remote_sha) else []) + [f'^{k}' for k in known if have(k)]
        total += scan_revs(c, rng)
    return c.finish(f'要推送的 {total} 个提交')


def cmd_rev(revs: list[str]) -> int:
    c = Checker()
    n = scan_revs(c, revs)
    return c.finish(f'{" ".join(revs)} 的 {n} 个提交')


def cmd_files(paths: list[str]) -> int:
    c = Checker()
    for p in paths:
        c.check_blob(p, Path(p).read_bytes())
    return c.finish(f'{len(paths)} 个文件')


def cmd_selftest() -> int:
    """从简历指纹里取一段，混进一段正常文字，确认会被拦下；再确认正常文字不会被拦。"""
    c = Checker()
    sample = sorted(c.zh)[len(c.zh) // 2] if c.zh else sorted(c.en)[0]
    c.check_text('自检：混进一段简历原文', f'这是一份虚构的测试简历。\n- {sample}\n其余内容都是编的。')
    caught = bool(c.problems)
    c.problems.clear()
    c.check_text('自检：纯虚构文字', '林晓，东湖大学软件工程硕士。负责气象站读数的定时同步和校验。')
    clean = not c.problems
    ok = caught and clean
    print(f'[隐私检查] 自检：简历原文{"被拦下 ✓" if caught else "没被拦下 ✗"}；虚构文字{"放行 ✓" if clean else "被误拦 ✗"}', file=sys.stderr)
    return 0 if ok else 1


def configured() -> bool:
    """这台机器要不要做隐私检查。不能只看 private/ 在不在：跑一次测试就会建出来。"""
    d = private_dir()
    required = git('config', '--type=bool', 'privacy.required', check=False).decode().strip() == 'true'
    return required or (d / 'privacy.json').exists() or (d / '.fingerprints.json').exists()


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd in ('staged', 'message', 'push') and not configured():
        if cmd != 'message':
            print('[隐私检查] 这台机器没有配置私人关键词，跳过。', file=sys.stderr)
        return 0
    if cmd == 'staged':
        return cmd_staged()
    if cmd == 'message':
        return cmd_message(args[0])
    if cmd == 'push':
        return cmd_push(args[0] if args else '')
    if cmd == 'rev':
        return cmd_rev(args or ['HEAD'])
    if cmd == 'files':
        return cmd_files(args)
    if cmd == 'selftest':
        return cmd_selftest()
    print(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main())
