#!/usr/bin/env python3
"""Start, reuse and stop the user's loopback-only reading desk."""
import argparse
import http.client
import json
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

sys.dont_write_bytecode = True
import account
import weread

SESSION = account.HOME / 'session.json'
PAGES = ('shelf', 'notes', 'review', 'write', 'stats')


class Client:
    def __init__(self, session):
        self.session = session
        self.origin = 'http://127.0.0.1:' + str(session['port'])
        self.url = self.origin + session['prefix']
        self.conn = http.client.HTTPConnection('127.0.0.1', session['port'], timeout=2)
        self.conn.auto_open = False
        self.conn.connect()
        self.info = self.request('status')

    def request(self, op, **data):
        body = json.dumps(dict(op=op, control=self.session['control'], **data))
        self.conn.request('POST', self.session['prefix'] + 'control', body=body,
                          headers={'Content-Type':'application/json', 'Origin':self.origin})
        resp = self.conn.getresponse()
        result = json.loads(resp.read(16384))
        if not secrets.compare_digest(result.get('proof', ''), self.session['proof']):
            raise ValueError('Invalid session')
        return result

    def stop(self):
        self.request('stop')
        self.conn.close()
        for _ in range(50):
            if weread.read(SESSION, {}).get('nonce') != self.session['nonce']:
                break
            time.sleep(.05)
        else:
            raise RuntimeError('关闭工作台超时，请稍后重试。')
        remove_job(self.session['nonce'])


def running(nonce=None):
    try:
        session = weread.read(SESSION)
        if session and (not nonce or session.get('nonce') == nonce):
            return Client(session)
    except (OSError, ValueError, KeyError, http.client.HTTPException):
        pass
    return None


def remove_job(nonce):
    if sys.platform == 'darwin':
        subprocess.run(['/bin/launchctl','remove','local.weread-flywheel.skill.' + nonce],
                       capture_output=True, timeout=5)


def start():
    nonce = secrets.token_hex(10)
    args = [sys.executable, '-B', str(Path(__file__).resolve()), '_serve', nonce, str(account.HOME)]
    if os.environ.get('WEREAD_NO_KEYCHAIN') == '1':
        args.append('no-keychain')
    if sys.platform == 'darwin':
        # Login-session only. No startup file. No secrets in launchctl arguments or logs.
        job = 'local.weread-flywheel.skill.' + nonce
        result = subprocess.run(['/bin/launchctl','submit','-l',job,'--', *args],
                                capture_output=True, timeout=8)
        if result.returncode:
            raise RuntimeError('本机无法启动后台服务，请使用前台模式 foreground。')
    else:
        env = os.environ.copy()
        env.pop('WEREAD_API_KEY', None)
        opts = (dict(creationflags=0x00000008 | 0x00000200) if os.name == 'nt'
                else dict(start_new_session=True))
        subprocess.Popen(args, cwd=account.HOME, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, env=env, **opts)
    for _ in range(100):
        time.sleep(.06)
        client = running(nonce)
        if client:
            return client
    remove_job(nonce)
    raise RuntimeError('服务未就绪。可在持续运行的终端中执行 launch.py foreground。')


def matching_notes(client, query, limit):
    # Read only from the already verified service, never look for other profiles.
    client.conn.request('GET', client.session['prefix'] + 'api/library')
    data = json.load(client.conn.getresponse())
    titles = {b['id']: b['title'] for b in data['books']}
    matches = []
    for n in data['notes']:
        title = titles.get(n['book'], '')
        if query.casefold() not in ' '.join((title, n.get('chapter') or '', n['text'], n.get('quote') or '')).casefold():
            continue
        matches.append(dict(book=title, chapter=n.get('chapter'), kind=n['kind'], at=n['at'],
                            text=n['text'][:600], quote=(n.get('quote') or '')[:250],
                            truncated=len(n['text']) > 600 or len(n.get('quote') or '') > 250))
        if len(matches) == limit:
            break
    return dict(asOf=data['at'], matches=matches)


def dispatch(opts):
    client = running()
    if opts.action == 'stop':
        if client:
            client.stop()
        return dict(stage='stopped')
    if opts.action == 'status':
        if not client:
            return dict(stage='stopped')
        info = client.info
    else:
        key = '' if opts.action == 'connect' else account.configured()
        if not account.valid(key):
            key = ''
        if client:
            info = client.info
            # Never reuse a cached configured account when its credential was removed or replaced.
            changed = (key and info['profile'] and info['profile'] != account.profile(key))
            missing = not key and info['source'] == 'configured'
            if changed or missing or opts.action == 'connect':
                client.stop()
                client = None
        client = client or start()
        if key and not client.info['profile']:
            info = client.request('activate', key=key)
            if opts.refresh and info['stage'] == 'ready':
                info = client.request('open', refresh=True)
        else:
            info = client.request('open', refresh=opts.refresh)
    result = {k:info[k] for k in ('stage','cached','preview','message','warnings')}
    if opts.action == 'find' and info['cached']:
        result.update(matching_notes(client, opts.query or '', opts.limit))
    elif opts.action != 'status':
        fragment = opts.page
        if opts.query:
            fragment = 'notes?q=' + quote(opts.query, safe='')
        result['url'] = client.url + '#' + fragment
    client.conn.close()
    return result


def main():
    if len(sys.argv) >= 4 and sys.argv[1] == '_serve':
        account.HOME = Path(sys.argv[3])
        if 'no-keychain' in sys.argv[4:]:
            os.environ['WEREAD_NO_KEYCHAIN'] = '1'
        import server
        return server.serve(sys.argv[2])
    cli = argparse.ArgumentParser(description='坐标飞轮 · 微信读书')
    cli.add_argument('action', choices=('open','status','connect','stop','foreground','find'), nargs='?', default='open')
    cli.add_argument('page', nargs='?', choices=PAGES, default='shelf')
    cli.add_argument('--refresh', action='store_true', help='立即在后台同步')
    cli.add_argument('--query', help='在笔记库中筛选关键词')
    cli.add_argument('--limit', type=int, choices=range(1, 21), default=5, metavar='1..20')
    opts = cli.parse_args()
    home = account.private_home()
    if opts.action == 'foreground':
        import server
        if running():
            raise RuntimeError('工作台已启动，请直接使用 open。')
        return server.serve(secrets.token_hex(10))
    with account.locked(home / 'launch.lock'):
        print(json.dumps(dispatch(opts), ensure_ascii=False), flush=True)


if __name__ == '__main__':
    if os.name == 'posix':
        os.umask(0o077)
    try:
        main()
    except RuntimeError as err:
        sys.exit(str(err))
    except (OSError, ValueError, KeyError, http.client.HTTPException, subprocess.TimeoutExpired):
        sys.exit('未能连接本地工作台，请重试或使用 foreground 模式。')
