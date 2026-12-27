"""只在本机运行。网页可读缓存、触发同步、写入本地工作记录。"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import datetime as dt
import json
import re
import secrets
import threading
import time
import sys
import os
import account
import weread
from weread import ROOT, read, save, cover_path

STATE = LIB = None
STATE_LOCK = threading.Lock()
DEFAULT = dict(favorites=[], starred=[], reviews={}, drafts=[])
TZ = dt.timezone(dt.timedelta(hours=8))

def local_change(action):
    with STATE_LOCK:
        state=read(STATE, json.loads(json.dumps(DEFAULT)))
        op=action.get('op')
        uid=action.get('id')
        if not isinstance(uid,str) or len(uid)>320 or not uid:
            raise ValueError()
        if op in ('favorites','starred'):
            chosen=state[op]
            if action['value'] and uid not in chosen:
                chosen.append(uid)
            elif not action['value'] and uid in chosen:
                chosen.remove(uid)
        elif op=='review':
            item=state['reviews'].get(uid,{})
            today=dt.datetime.now(TZ).date()
            if item.get('last')!=str(today):
                level=min(item.get('level',0)+1,6) if action['remembered'] else 0
                due=today+dt.timedelta(days=[1,3,7,14,30,60,120][level])
                state['reviews'][uid]=dict(level=level,due=str(due),last=str(today))
        elif op=='save':
            old=next((d for d in state['drafts'] if d['id']==uid),{})
            if old.get('revision')!=action.get('revision'):
                raise RuntimeError('草稿已在其他窗口更新，请先复制内容再刷新页面。')
            if not all(isinstance(action.get(k,''),str) for k in ['title','text','book','source']):
                raise ValueError()
            draft=dict(id=uid,title=action['title'][:160].strip() or '未命名草稿',
                       text=action['text'],book=action.get('book',''),source=action.get('source',''),
                       at=int(time.time()),revision=secrets.token_hex(8))
            # Preserve source text and attribution even if WeRead later removes the note.
            for key,fields in [('origin',('title',)),('excerpt',('text','chapter'))]:
                source=action.get(key)
                if isinstance(source,dict):
                    draft[key]={field:source[field] for field in fields if isinstance(source.get(field),str)}
            state['drafts']=[draft]+[d for d in state['drafts'] if d['id']!=uid]
        elif op=='delete':
            state['drafts']=[d for d in state['drafts'] if d['id']!=uid]
        else:
            raise ValueError()
        save(STATE,state)
        return state

class Desk:
    """One process, one identity. A change of identity creates a new URL and process."""
    def __init__(self):
        self.guard = threading.RLock()
        self.profile = self.source = self.message = ''
        self.busy = False
        self.warnings = []
        self.preview = None
        self.mac = (sys.platform == 'darwin' and
                    not (account.HOME / 'keychain-service').exists() and
                    os.environ.get('WEREAD_NO_KEYCHAIN') != '1')

    def status(self, control=False):
        with self.guard:
            cached = bool(LIB and LIB.is_file())
            stage = ('connect' if not self.profile else 'syncing' if self.busy else
                     'error' if self.message else 'ready' if cached else 'empty')
            info = dict(stage=stage, cached=cached, preview=self.preview is not None,
                        message=self.message, mac=self.mac, warnings=self.warnings,
                        version=str(LIB.stat().st_mtime_ns) if cached else '')
            if control:
                info.update(profile=self.profile, source=self.source)
            return info

    def connect(self, key, manual=False, remember=False):
        global STATE, LIB
        if not account.valid(key):
            raise RuntimeError('请从微信读书官方页面复制完整的 API Key。')
        with self.guard:
            if self.profile:
                raise RuntimeError('工作台已连接，请刷新页面。')
            first = None
            if manual:
                first = weread.call('/shelf/sync', credential=key)
                if not isinstance(first.get('books'), list):
                    raise RuntimeError('未能读取书架，请检查连接和授权。')
            weread.bind(key)
            self.profile = account.profile(key)
            self.source = 'manual' if manual else 'configured'
            STATE, LIB = weread.DATA / 'desk.json', weread.DATA / 'library.json'
            self.warnings = read(weread.DATA / 'warnings.json', [])
            self.refresh(initial=first)
        saved = False
        if manual and remember and self.mac:
            try:
                account.keychain(account.SERVICE, account.ACCOUNT, key)
                saved = True
            except OSError:
                pass
        return dict(saved=saved)

    def refresh(self, force=False, initial=None):
        with self.guard:
            if not self.profile or self.busy:
                return
            if not force and LIB.is_file() and time.time() - LIB.stat().st_mtime < 900:
                return
            self.busy, self.message = True, ''
            threading.Thread(target=self._sync, args=(initial,), daemon=True).start()

    def _sync(self, initial):
        def preview(books):
            if not LIB.exists():
                self.preview = dict(at=int(time.time()), books=books, notes=[],
                                    stats={}, errors=[], preview=True)
        try:
            summary = weread.sync(preview, initial)
            self.warnings = list(summary['warnings'])
            if summary['missingCovers']:
                self.warnings.append('部分封面')
            save(weread.DATA / 'warnings.json', self.warnings)
        except RuntimeError as err:
            self.message = str(err)
        except Exception:
            self.message = '同步未完成，请检查网络或本机剩余空间后重试。'
        finally:
            with self.guard:
                if LIB.exists():
                    self.preview = None
                self.busy = False


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def route(self):
        host = '127.0.0.1:' + str(self.server.server_port)
        if self.headers.get('Host') != host:
            return None
        path = urlsplit(self.path).path
        if not path.startswith(self.server.prefix):
            return None
        return path[len(self.server.prefix):]

    def reply(self, content, mime='application/json; charset=utf-8', code=200):
        if not isinstance(content, bytes):
            content = json.dumps(content, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        path = self.route()
        if path is None:
            return self.reply({}, code=404)
        desk = self.server.desk
        if path == 'api/status':
            return self.reply(desk.status())
        if path in ('', 'index.html', 'app.js', 'style.css', 'zuobiaojiang.png', 'zerolab-logo.png', 'icons.js'):
            file = ROOT / (path or 'index.html')
            mime = {'html':'text/html', 'js':'text/javascript', 'css':'text/css', 'png':'image/png'}
            return self.reply(file.read_bytes(), mime[file.suffix[1:]])
        if not desk.profile:
            return self.reply({}, code=403)
        if path == 'api/library':
            if LIB.exists():
                return self.reply(LIB.read_bytes())
            return self.reply(desk.preview or dict(books=[], notes=[], stats={}, at=0, errors=[]))
        if path == 'api/state':
            return self.reply(read(STATE, DEFAULT))
        cover = re.fullmatch(r'cover/([a-zA-Z0-9_-]{1,140})', path)
        if cover:
            file = cover_path(cover[1])
            if file.exists():
                data = file.read_bytes()
                mime = {b'\x89PNG':'png', b'RIFF':'webp', b'GIF8':'gif'}.get(data[:4], 'jpeg')
                return self.reply(data, 'image/' + mime)
            return self.reply(b'', 'image/jpeg', code=204)
        return self.reply({}, code=404)

    def do_POST(self):
        path = self.route()
        if (path is None or self.headers.get('Origin') != 'http://' + self.headers['Host']
                or self.headers.get('Content-Type') != 'application/json'):
            self.close_connection = True
            return self.reply({}, code=403)
        desk = self.server.desk
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 1024 * 1024:
                self.close_connection = True
                return self.reply(dict(error='内容过长，请分成多篇保存。'), code=413)
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError()
            if path == 'control' and secrets.compare_digest(self.server.control, body.get('control','')):
                op = body.get('op')
                if op == 'stop':
                    threading.Thread(target=self.server.shutdown, daemon=True).start()
                if op == 'activate':
                    desk.connect(body['key'])
                if op == 'open':
                    desk.refresh(force=bool(body.get('refresh')))
                return self.reply(dict(proof=self.server.proof, **desk.status(True)))
            if path == 'api/connect':
                return self.reply(desk.connect(body.get('key'), True, body.get('remember') is True))
            if not desk.profile:
                return self.reply({}, code=403)
            if path == 'api/sync':
                desk.refresh(force=True)
                return self.reply(desk.status())
            if path == 'api/state':
                return self.reply(local_change(body))
            return self.reply({}, code=404)
        except RuntimeError as e:
            return self.reply(dict(error=str(e)), code=409)
        except (KeyError, TypeError, ValueError):
            return self.reply(dict(error='数据不完整，请刷新重试。'), code=400)
        except OSError:
            return self.reply(dict(error='读写失败，请检查本地空间或网络连接。'), code=500)


def serve(nonce):
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        server.desk = Desk()
        server.prefix = '/' + secrets.token_urlsafe(24) + '/'
        server.control, server.proof = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        session = account.private_home() / 'session.json'
        save(session, dict(nonce=nonce, port=server.server_port, prefix=server.prefix,
                           control=server.control, proof=server.proof))
        try:
            server.serve_forever(poll_interval=0.15)
        finally:
            if read(session, {}).get('nonce') == nonce:
                session.unlink(missing_ok=True)
