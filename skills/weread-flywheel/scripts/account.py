"""Local credential sources and private, per-key storage. No user data in the skill."""
import ctypes
import hashlib
import os
import re
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path

DEFAULT_HOME = Path.home() / '.local' / 'share' / 'weread-flywheel'
HOME = Path(os.environ.get('WEREAD_FLYWHEEL_HOME') or DEFAULT_HOME).expanduser().resolve()
SERVICE = b'weread-flywheel'
ACCOUNT = b'WEREAD_API_KEY'


def private_home():
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name == 'posix':
        HOME.chmod(0o700)
    return HOME


def profile(key):
    return hashlib.sha256(('weread-flywheel/v1/' + key).encode()).hexdigest()[:32]


def valid(key):
    return isinstance(key, str) and re.fullmatch(r'wrk-[!-~]{6,1024}', key) is not None


def configured():
    key = os.environ.get('WEREAD_API_KEY', '').strip()
    if key or sys.platform != 'darwin' or os.environ.get('WEREAD_NO_KEYCHAIN') == '1':
        return key
    # Only consult our own entry, or a service explicitly selected on this computer.
    ref = HOME / 'keychain-service'
    try:
        if ref.is_file():
            service = ref.read_text(encoding='utf-8').strip()
            proc = subprocess.run(['/usr/bin/security', 'find-generic-password', '-s', service, '-w'],
                                  capture_output=True, text=True, timeout=12)
            return '' if proc.returncode else proc.stdout.strip()
        return keychain(SERVICE, ACCOUNT)
    except (OSError, UnicodeError, subprocess.TimeoutExpired):
        return ''


def keychain(service, account, value=None):
    """Use the macOS Security API. Never place passwords in subprocess arguments."""
    lib = ctypes.CDLL('/System/Library/Frameworks/Security.framework/Security')
    core = ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
    size = ctypes.c_uint32()
    buf, item = ctypes.c_void_p(), ctypes.c_void_p()
    attrs = (len(service), service, len(account or b''), account)
    code = lib.SecKeychainFindGenericPassword(None, *attrs, ctypes.byref(size),
                                               ctypes.byref(buf), ctypes.byref(item))
    try:
        if value is None:
            return '' if code else ctypes.string_at(buf, size.value).decode().strip()
        raw = value.encode()
        if code == -25300:  # errSecItemNotFound
            code = lib.SecKeychainAddGenericPassword(None, *attrs, len(raw), raw, None)
        elif not code:
            code = lib.SecKeychainItemModifyAttributesAndData(item, None, len(raw), raw)
        if code:
            raise OSError('无法保存到钥匙串')
    finally:
        if buf.value:
            lib.SecKeychainItemFreeContent(None, buf)
        if item.value:
            core.CFRelease(item)


@contextmanager
def locked(path):
    with path.open('a+b') as stream:
        try:
            if os.name == 'nt':
                import msvcrt
                stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise RuntimeError('操作正在进行中，请稍后再试。') from None
        yield
