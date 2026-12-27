#!/usr/bin/env python3
"""微信读书本地命令行。只读访问 WeRead Agent Gateway。"""
import sys
sys.dont_write_bytecode = True
import json, os, urllib.request, urllib.error
from pathlib import Path
import account
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse
import argparse, re, time, threading
import ssl

if sys.platform == 'darwin' and not ssl.get_default_verify_paths().cafile:
    os.environ.setdefault('SSL_CERT_FILE','/etc/ssl/cert.pem')
upgrade = threading.Event()


VERSION = '1.0.7'
GATEWAY = 'https://i.weread.qq.com/api/agent/gateway'
ROOT = Path(__file__).resolve().parents[1] / 'assets'
DATA = None
_key = None


def bind(key):
    global DATA, _key
    if not account.valid(key):
        raise RuntimeError('请在本机填写微信读书的 API Key。')
    if _key and key != _key:
        raise RuntimeError('切换账号请重新启动工作台。')
    DATA = account.private_home() / account.profile(key)
    DATA.mkdir(mode=0o700, exist_ok=True)
    _key = key


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def call(name, *, credential=None, **params):
    key = credential or _key
    if not key:
        raise RuntimeError('尚未连接微信读书。')
    payload = json.dumps(dict(api_name=name, skill_version=VERSION, **params)).encode()
    request = urllib.request.Request(GATEWAY, data=payload, headers={
        'Content-Type':'application/json', 'Authorization':'Bearer ' + key})
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=22) as response:
            body = json.load(response)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'微信读书返回 HTTP {e.code}，请检查授权和连接。') from None
    except (OSError, ValueError):
        raise RuntimeError('微信读书暂时无法访问，请检查网络。') from None
    if not isinstance(body, dict) or body.get('errcode') not in (None, 0):
        raise RuntimeError('微信读书请求失败，请检查授权或稍后重试。')
    if body.get('upgrade_info') and not upgrade.is_set():
        upgrade.set()
        print('微信读书提示有新版 weread-skills 可用。',file=sys.stderr)
    return body

def save(path, obj):
    path.parent.mkdir(exist_ok=True, mode=0o700, parents=True)
    tmp = path.with_suffix(f'.{os.getpid()}.{threading.get_ident()}.tmp')
    with tmp.open('w',encoding='utf-8') as file:
        os.chmod(tmp, 0o600)
        json.dump(obj, file, ensure_ascii=False, separators=(',',':'))
    tmp.replace(path)


def read(path, default=None):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding='utf-8'))

def paged(name, key, cursor, count=100, **params):
    seen = set()
    result = []
    while True:
        resp = call(name, count=count, **params)
        if not result:
            total = resp.get("totalCount" if key=="reviews" else "totalBookCount")
        items = resp.get(key)
        if not isinstance(items, list):
            raise RuntimeError(f'{name} 未返回有效数据。')
        result.extend(items)
        if not resp.get('hasMore'):
            if total is not None and len(result) != total:
                raise RuntimeError('接口记录数不完整，保留原有缓存。')
            return result
        next_value = (items[-1].get('sort') if items else None) if cursor=='lastSort' else resp.get('synckey')
        if next_value is None or next_value in seen:
            raise RuntimeError('分页中断，已保留之前的数据。')
        seen.add(next_value)
        params[cursor] = next_value

def safeid(identifier):
    identifier = str(identifier)
    if not re.fullmatch(r'[a-zA-Z0-9_-]{1,140}',identifier):
        raise RuntimeError('无效书籍编号')
    return identifier

def fetch_notes(item):
    bid = safeid(item['bookId'])
    notes = {}
    if item.get('noteCount'):
        marks = call('/book/bookmarklist', bookId=bid)
        titles = {x.get('chapterUid'): x.get('title','') for x in marks.get('chapters',[])}
        for m in marks['updated']:
            if m.get('type')==0 or not m.get('markText'):
                continue
            uid = 'h:'+str(m['bookmarkId'])
            notes[uid] = dict(id=uid, book=bid, kind='highlight',text=m['markText'],
                              chapter=titles.get(m.get('chapterUid'),''), at=m.get('createTime',0))
    if item.get('reviewCount'):
        # WeRead may return hasMore=0 even if count truncates the list.
        size=max(200,item.get('reviewCount',0))
        for row in paged('/review/list/mine','reviews','synckey',count=size,bookid=bid,synckey=0):
            r = row.get('review',{})
            uid = 'r:'+str(r['reviewId'])
            notes[uid] = dict(id=uid, book=bid, kind='thought',text=r.get('content') or '',handwritten=bool(r.get('pencilNote')),
                              quote=r.get('abstract') or '', chapter=r.get('chapterName') or r.get('chapterTitle') or '',
                              at=r.get('createTime',0))
    return sorted(notes.values(),key=lambda n:-n['at'])

def shelf_items(shelf):
    items = [dict(b,kind='book') for b in shelf['books']]
    for a in shelf.get('albums',[]):
        i,x = a['albumInfo'],a.get('albumInfoExtra',{})
        items.append(dict(bookId=str(i['albumId']),title=i['name'],author=i.get('authorName'),
                        cover=i.get('cover',''),category='有声书',kind='audio',intro=i.get('intro',''),
                        tracks=i.get('trackCount'),readUpdateTime=x.get('lectureReadUpdateTime',0)))
    if shelf.get('mp'):
        mp = shelf['mp'].get('book',{})
        items.append(dict(mp,bookId='mpbook',kind='mp',category='文章收藏',title='文章收藏'))
    return items

def clean_book(b, nb, pg):
    bid=safeid(b['bookId'])
    category=b.get('category') or next((c['title'] for c in b.get('categories',[]) if c.get('title')),'其他')
    done=bool(b.get('finishReading')==1 or (pg.get('progress')==100 and pg.get('finishTime')))
    progress=pg.get('progress',nb.get('readingProgress'))
    if done and progress is None:
        progress=100
    return dict(id=bid, title=b.get('title') or '无题',author=b.get('author') or '',cover=b.get('cover') or '',
                kind=b.get('kind','archive'),category=category,readAt=b.get('readUpdateTime') or nb.get('sort') or 0,
                reader=b.get('readerLink') or nb.get('book',{}).get('readerLink',''),detail=b.get('deepLink',''),
                highlights=nb.get('noteCount',0),thoughts=nb.get('reviewCount',0),bookmarks=nb.get('bookmarkCount',0),
                progress=progress,done=done,tracks=b.get('tracks'),intro=b.get('intro',''))

def cover_path(bid):
    return DATA/'covers'/(safeid(bid)+'.img')

def cover_url(url):
    host = urlparse(url).hostname or ''
    return url.startswith('https://') and host.endswith(
        ('.weread.qq.com', '.myqcloud.com', '.qqmail.com', '.qpic.cn', '.gfp.tencent-cloud.com'))


class ImageRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if cover_url(newurl):
            return super().redirect_request(req, fp, code, msg, headers, newurl)
        return None


def cover(b):
    url=b['cover']
    if not url:
        return False
    path=cover_path(b['id'])
    if path.exists():
        return True
    if not cover_url(url):
        return False
    for attempt in range(2):
        try:
            with urllib.request.build_opener(ImageRedirect).open(url,timeout=12) as response:
                data=response.read(8*1024*1024)
            if len(data)<128 or not data.startswith((b'\xff\xd8\xff',b'\x89PNG',b'RIFF',b'GIF8')):
                return False
            path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
            temp=path.with_suffix('.part')
            temp.write_bytes(data)
            temp.replace(path)
            return True
        except (OSError, ValueError):
            time.sleep(.5)
    return False

def stat(mode):
    raw=call('/readdata/detail',mode=mode)
    result={k:raw[k] for k in ('totalReadTime','readDays','readTimes','dailyReadTimes','dayAverageReadTime','baseTime') if k in raw}
    result['counts']={v['stat']:v['counts'] for v in raw.get('readStat',[])}
    return result

def sync(on_shelf=None, initial=None):
    with account.locked(DATA/'sync.lock'):
        return collect(on_shelf, initial)


def collect(on_shelf=None, initial=None):
    shelf = initial or call('/shelf/sync')
    if not isinstance(shelf.get('books'),list):
        raise RuntimeError('未取得书架。')
    items = sorted(shelf_items(shelf),key=lambda b:-(b.get('readUpdateTime') or 0))
    if on_shelf:
        on_shelf([clean_book(b, {}, {}) for b in items])
    notebooks = paged('/user/notebooks','books','lastSort')
    entries = {str(n['bookId']):n for n in notebooks}
    ids = {str(b['bookId']) for b in items}
    items.extend(n['book'] for bid,n in entries.items() if bid not in ids)
    errors=[]
    cache=read(DATA/'progress.json',{})
    def add_progress(b):
        bid=str(b['bookId'])
        if b.get('kind')!='book' or b.get('finishReading') or bid in entries:
            return
        if cache.get(bid,{}).get('time')==b.get('readUpdateTime',0):
            return
        try:
            pg=call('/book/getprogress',bookId=bid).get('book',{})
            cache[bid]=dict(progress=pg.get('progress',0), finishTime=pg.get('finishTime'),time=b.get('readUpdateTime',0))
        except RuntimeError:
            errors.append('进度')
    def notes_for(entry):
        bid=safeid(entry['bookId'])
        dest=DATA/'notes'/(bid+'.json')
        sig=[entry.get(k,0) for k in ('sort','noteCount','reviewCount')]
        current=read(dest,{})
        if current.get('sig')==sig and len(current.get('notes',[]))==sig[1]+sig[2]:
            return current['notes']
        try:
            notes=fetch_notes(entry)
            if len(notes)!=sig[1]+sig[2]:
                raise RuntimeError('笔记计数不一致')
            save(dest,dict(sig=sig,notes=notes))
            return notes
        except (RuntimeError,KeyError,TypeError,ValueError):
            errors.append('笔记')
            return current.get('notes',[])
    previous=read(DATA/'library.json',{})
    stats=previous.get('stats',{})
    with ThreadPoolExecutor(max_workers=6) as images, ThreadPoolExecutor(max_workers=3) as requests:
        covers=[images.submit(cover,dict(id=str(b['bookId']),cover=b.get('cover',''))) for b in items]
        modes=['overall','annually','monthly','weekly']
        jobs={m:requests.submit(stat,m) for m in modes}
        progresses=[requests.submit(add_progress,b) for b in items]
        note_tasks=[requests.submit(notes_for,n) for n in entries.values()]
        for mode,job in jobs.items():
            try:
                stats[mode]=job.result()
            except RuntimeError:
                errors.append('统计')
        for job in progresses:
            job.result()
        save(DATA/'progress.json',cache)
        books=[clean_book(b,entries.get(str(b['bookId']),{}),cache.get(str(b['bookId']),{})) for b in items]
        notes=sorted([n for task in note_tasks for n in task.result()],key=lambda n:-n['at'])
        missing=sum(not c.result() for c in covers)
    return_data=dict(at=int(time.time()),books=books,stats=stats,notes=notes,
                     errors=sorted(set(errors)),missing=missing,upgrade=upgrade.is_set())
    save(DATA/'library.json',return_data)
    return dict(shelf=len(ids),notebooks=len(entries),records=len(notes),missingCovers=missing,warnings=return_data['errors'])

def main():
    parser=argparse.ArgumentParser(description='坐标飞轮 · 微信读书只读命令行')
    commands=parser.add_subparsers(dest='cmd',required=True)
    commands.add_parser('sync',help='同步书架、封面、进度、统计及笔记到本机')
    commands.add_parser('shelf',help='查询在线书架')
    commands.add_parser('notebooks',help='查询笔记本')
    commands.add_parser('stats',help='阅读统计').add_argument('mode',choices=['weekly','monthly','annually','overall'],default='overall',nargs='?')
    commands.add_parser('notes',help='查询划线和个人想法').add_argument('bookId')
    commands.add_parser('progress',help='查询阅读进度').add_argument('bookId')
    args=parser.parse_args()
    bind(account.configured())
    if args.cmd=='sync':
        data=sync()
    elif args.cmd=='shelf':
        data=shelf_items(call('/shelf/sync'))
    elif args.cmd=='notebooks':
        data=paged('/user/notebooks','books','lastSort')
    elif args.cmd=='notes':
        entry=next((n for n in paged('/user/notebooks','books','lastSort') if str(n['bookId'])==safeid(args.bookId)),None)
        data=fetch_notes(entry) if entry else []
    elif args.cmd=='stats':
        data=stat(args.mode)
    else:
        raw=call('/book/getprogress',bookId=safeid(args.bookId)).get('book',{})
        data={k:raw[k] for k in ('progress','updateTime','finishTime','recordReadingTime','chapterUid') if k in raw}
    print(json.dumps(data,ensure_ascii=False,indent=2))

if __name__=='__main__':
    try:
        main()
    except RuntimeError as error:
        sys.exit(str(error))
    except (KeyError, ValueError, TypeError, OSError):
        sys.exit('本地缓存读写失败，或微信读书暂未返回可用数据。')
