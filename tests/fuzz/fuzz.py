#!/usr/bin/env python3
"""Throws hostile requests at a real Phos server and fails when it stops answering.

    blood build -o build/phos
    python3 tests/fuzz/fuzz.py [--seconds 45] [--seed 1] [--threads 3] [--bin build/phos]

A runtime trap in Blood ends the whole process, so "the process is still there" is the main check. The others:
nobody gets in without a session, markup in the owner's words stays words, and the mail password never leaves.
Works on folders of its own below the system's temporary directory. When the server dies, the requests that were
under way are replayed one by one on a fresh server, and the one that kills it is saved next to the log.
Needs nothing but Python 3.9 or newer."""
import argparse, copy, json, os, random, re, shutil, socket, struct, subprocess, sys, tempfile, threading, time, zlib
from html.parser import HTMLParser
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PASSWORD, SECRET = 'fuzz-password', 'smtp-secret-7f3a'
MARK = '"\'><img src=fuzz onerror=alert(1)></script></style></title><!--<script>'
ODD_TEXT = ['', ' ', '\0', '\r\n', 'é' * 150, '😀' * 75, 'a' * 299 + 'é', 'a' * 4999 + '😀', '\u202e\u2028\ufeff', '-', '--', '..', '../../x', 'a/b', '%', '%ff', '{{assets}}',
            '\ud800', 'javascript:alert(1)', 'java\tscript:alert(1)', 'https://[', ':', '://', '"', "'", '\\', '$x${y}', '<!--', '&#0;', MARK, 'x' * 70000]
ODD_NUMBER = [0, -0.0, 1, -1, 0.5, 5e-324, 1e308, -1e308, 1e400, 2**31, 2**32, 2**53, 2**63 - 1, 2**63, 2**64 - 1, 2**64, -2**63, -2**63 - 1, 10**400]
ODD_PIECE = ['', '.', '..', '%2e%2e', '%2f', '%5c', '%00', '%ff', '%c3', '%e2%82', '%', '%z', '%2', 'a' * 255, 'a' * 3000, '%F0%9F%98%80', 'é', '.trash', '_meta.yaml', 'site.json',
             'cars', 'p1.png', '480.jpg', '99999.jpg', '20261223-180512-123', '99991231-235959-999', '20260230-256199-999', 'a%0d%0aX:%201', '*', '{x}', ';', '+', '%2B', '\\']
HEADS = ['Accept', 'Accept-Encoding', 'Cookie', 'If-None-Match', 'If-Match', 'Range', 'Origin', 'Referer', 'X-Forwarded-For', 'Sec-Fetch-Site', 'Content-Type', 'Transfer-Encoding',
         'Expect', 'Connection', 'Upgrade', 'Content-Encoding', 'If-Modified-Since', 'X-Phos']
HEAD_VALUE = [b'', b',', b',,,;;;', b'"', b'W/"', b'W/', b'*', b'gzip;q=', b'gzip;q=0', b'bytes=5-1', b'bytes=-0', b'null', b'://', b'x://', b'phos_session', b'phos_session=', b'phos_session="',
              b'phos_session=' + b'\xc3\xa9' * 32, b'phos_session=' + b'a' * 64, b'\xff\xfe', b'chunked', b'100-continue', b'close', b'h2c', b'1', b'same-origin', b'a' * 7000]
HOPS = [b'', b',', b':', b'::', b'[', b']', b'[]', b'[::1]:80', b'::1', b'1:2:3:4:5:6:7:8:9:a', b':::::::::::::', b'::ffff:1.2.3.4', b'1.2.3.4:99', b'fe80::1%eth0', b'\xff', b'\xc3\xa9', b'a' * 65, b' , 9.9.9.9', b'unknown']
PAGES = ['/', '/about/', '/contact/', '/contact/?sent=1', '/galleries/', '/galleries/fuzz/', '/photos/all/', '/photos/all/?cat=cars', '/nowhere/', '/sitemap.xml', '/robots.txt', '/logo.svg']
CHANGES = [('POST', '/api/logout'), ('PUT', '/api/draft'), ('DELETE', '/api/draft'), ('POST', '/api/publish'), ('POST', '/api/versions/20261223-180512-123/restore'), ('POST', '/api/library/rescan'),
           ('POST', '/api/categories'), ('PUT', '/api/categories/order'), ('PATCH', '/api/categories/cars'), ('DELETE', '/api/categories/cars'), ('PUT', '/api/photos/cars/x.png'),
           ('PATCH', '/api/photos/cars/p1.png'), ('DELETE', '/api/photos/cars/p1.png'), ('POST', '/api/photos/cars/p1.png/move'), ('POST', '/api/scene/preview'), ('PUT', '/api/settings'),
           ('POST', '/api/settings/test-mail'), ('POST', '/api/uses'), ('POST', '/api/delete'), ('PATCH', '/api/messages/x'), ('DELETE', '/api/messages/x'), ('PUT', '/api/brand/logo'), ('DELETE', '/api/brand/logo')]
READS = ['/api/state', '/api/versions', '/api/library', '/api/settings', '/api/messages']


def png(w=64, h=48, claim=None, seed=0):
    part = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    rows = b''.join(b'\0' + bytes((x * 3 + y * 5 + c * 40 + seed) & 255 for x in range(w) for c in range(3)) for y in range(h))
    cw, ch = claim or (w, h)
    return b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', cw, ch, 8, 2, 0, 0, 0)) + part(b'IDAT', zlib.compress(rows)) + part(b'IEND', b'')


class Server:
    def __init__(self, binary, home):
        self.binary, self.home, self.process = binary, home, None
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            self.port = s.getsockname()[1]
        os.makedirs(home + '/photos/cars')
        os.makedirs(home + '/photos/other')
        for i in (1, 2, 3):
            with open(f'{home}/photos/cars/p{i}.png', 'wb') as f: f.write(png(seed=i * 9))

    def start(self):
        env = {**os.environ, 'HOST': '127.0.0.1', 'LISTEN_PORT': str(self.port), 'PHOTOS_PATH': self.home + '/photos', 'CONFIG_DIR': self.home + '/config', 'CACHE_DIR': self.home + '/cache',
               'WEB_DIR': ROOT + '/web', 'ADMIN_PASSWORD': PASSWORD, 'WORKERS': '1', 'TRUST_PROXY': '1', 'PUBLIC_SITE_URL': 'https://fuzz.example'}
        self.log = open(self.home + '/server.log', 'a')
        self.process = subprocess.Popen([self.binary], env=env, stdout=self.log, stderr=self.log)
        for _ in range(500):
            if self.process.poll() is not None: sys.exit(f'The server did not start, see {self.home}/server.log')
            try:
                if self.send(simple('GET', '/healthz')).startswith(b'HTTP/1.1 200'): break
            except OSError: time.sleep(.02)
        answer = self.send(simple('POST', '/api/login', json.dumps({'password': PASSWORD})))
        found = re.search(rb'phos_session=([0-9a-f]{64})', answer)
        if not found: sys.exit(f'Could not sign in: {answer[:200]!r}')
        self.cookie = found.group(1).decode()
        return self

    def alive(self): return self.process.poll() is None

    def stop(self):
        self.process.terminate()
        try: self.process.wait(10)
        except subprocess.TimeoutExpired: self.process.kill()

    def send(self, data, wait=4):
        """The whole answer, or what came of it. Raises OSError when nobody listens."""
        with socket.create_connection(('127.0.0.1', self.port), timeout=wait) as s:
            # Closes without TIME_WAIT. Thousands of those would use up the ports of this machine.
            s.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('ii', 1, 0))
            out = b''
            try:
                s.sendall(data)
                while len(out) < 1 << 24:
                    got = s.recv(65536)
                    if not got: break
                    out += got
                    head, end, body = out.partition(b'\r\n\r\n')
                    size = re.search(rb'(?i)\r\ncontent-length: *(\d+)', head)
                    bare = data.startswith(b'HEAD') or not size or re.match(rb'HTTP/1\.1 (1|204|304)', head)
                    if end and (bare or len(body) >= int(size.group(1))): break
            except (TimeoutError, ConnectionError, BrokenPipeError): pass
            return out


def simple(method, path, body=b'', heads=None):
    if isinstance(body, str): body = body.encode('utf-8', 'surrogatepass')
    all_heads = {'Host': 'fuzz.example', 'X-Phos': '1', 'Content-Length': str(len(body)), **(heads or {})}
    lines = [f'{method} {path} HTTP/1.1'.encode('utf-8', 'replace')]
    lines += [k.encode() + b': ' + (v if isinstance(v, bytes) else v.encode()) for k, v in all_heads.items() if v is not None]
    return b'\r\n'.join(lines) + b'\r\n\r\n' + body


def status(answer):
    found = re.match(rb'HTTP/1\.1 (\d{3})', answer)
    return int(found.group(1)) if found else 0


class Fuzzer:
    """Makes requests. Everything it does follows from its seed."""
    def __init__(self, seed, cookie, site):
        self.r, self.cookie, self.site = random.Random(seed), cookie, site
        self.kinds = [self.address, self.address, self.heads, self.raw, self.letter, self.multipart, self.login, self.draft, self.draft, self.scene, self.words, self.photo, self.owner, self.page]

    def inside(self, method, path, body=b'', heads=None):
        when = {'X-Phos-Moved': self.r.choice(['0', '0', '0', '-1', ' 12 ', '', 'x', '9' * 18, '9' * 40])} if self.r.random() < .2 else {}
        return simple(method, path, body, {'Cookie': 'phos_session=' + self.cookie, **when, **(heads or {})})

    def next(self): return self.r.choice(self.kinds)()

    def noise(self, n): return bytes(self.r.randrange(256) for _ in range(self.r.randrange(n)))

    def bend(self, data, most=8):
        out = bytearray(data)
        for _ in range(self.r.randrange(1, most)):
            at = self.r.randrange(len(out) + 1)
            what = self.r.randrange(4)
            if what == 0: out[at:at] = self.noise(6)
            elif what == 1: del out[at:at + self.r.randrange(1, 9)]
            elif at < len(out): out[at] = self.r.randrange(256)
        return bytes(out)

    def address(self):
        r = self.r
        start = r.choice(['/', '/assets/', '/assets/x/', '/p/', '/api/', '/galleries/', '/photos/all/', '/admin/', '/contact/', '/api/photos/', '/api/versions/', '//', ''])
        path = start + '/'.join(r.choice(ODD_PIECE) for _ in range(r.randrange(4))) + r.choice(['', '/', '//'])
        if r.random() < .5: path += '?' + '&'.join(r.choice(['cat', 'sent', 'preview', '', 'x', '%63at']) + r.choice(['=', '', '==']) + r.choice(ODD_PIECE + ['draft', '1']) for _ in range(r.randrange(1, 4)))
        make = self.inside if r.random() < .4 else simple
        return make(r.choice(['GET', 'GET', 'GET', 'HEAD', 'DELETE', 'OPTIONS']), path.replace(' ', '%20') or '/')

    def hops(self, data):
        """`data` with one or more X-Forwarded-For lines, first, last or in between."""
        lines = b''.join(self.r.choice([b'X-Forwarded-For', b'x-forwarded-for', b'X-FORWARDED-FOR']) + self.r.choice([b': ', b':', b':  \t']) + self.r.choice(HOPS + [b'10.%d.%d.1' % (self.r.randrange(250), self.r.randrange(250))]) + b'\r\n' for _ in range(self.r.randrange(4)))
        at = data.find(b'\r\n') + 2 if self.r.random() < .5 else data.find(b'\r\n\r\n') + 2
        return data[:at] + lines + data[at:]

    def heads(self):
        heads = {self.r.choice(HEADS): self.r.choice(HEAD_VALUE) for _ in range(self.r.randrange(1, 5))}
        return simple(self.r.choice(['GET', 'GET', 'HEAD', 'POST']), self.r.choice(PAGES + READS + ['/api/session', '/contact', '/p/abc/480.jpg']), b'', heads)

    def raw(self):
        whole = self.r.choice([simple('GET', self.r.choice(PAGES)), simple('POST', '/contact', 'name=a&email=a@b.co&message=x'), self.inside('GET', '/api/state'),
                               b'POST /contact HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nname=\r\n0\r\n\r\n'])
        return self.bend(whole)

    def letter(self):
        r = self.r
        if r.random() < .3: return simple('POST', '/contact', self.noise(4000), {'Content-Type': 'application/x-www-form-urlencoded'})
        part = lambda: quote(r.choice(ODD_TEXT)[:9000], errors='surrogatepass') if r.random() < .7 else r.choice(['%', '%f', '%ff%fe', '+', '=', 'a@b.co', '%00', '@.', 'a@.b.'])
        body = '&'.join(k + '=' + part() for k in r.sample(['name', 'email', 'message', 'website', 'name', ''], r.randrange(1, 6)))
        return self.hops(simple('POST', '/contact', body, {'Accept': r.choice(['application/json', 'text/html']), 'Content-Type': 'application/x-www-form-urlencoded'}))

    def multipart(self):
        body = b'--b\r\nContent-Disposition: form-data; name="name"; filename="../../x"\r\n\r\nx\r\n--b--\r\n'
        return simple('POST', self.r.choice(['/contact', '/api/login']), self.bend(body), {'Content-Type': self.r.choice(['multipart/form-data; boundary=b', 'multipart/form-data', 'multipart/form-data; boundary='])})

    def login(self):
        r = self.r
        n = r.choice([1, 50, 1300, 1300, 100000])
        body = r.choice(['[' * n, '{"a":' * n, '{"x":' + '[' * n + ']' * n + '}', '{"password":"\\ud800"}', '{"password":"\\u00"}', '{"password":1e999999}', '{"password":"a","password":"b"}', '{"password":' + '9' * n + '}',
                         '"' + '\\' * n, '{"password":null}', '{"\\u0000":' + '-' * n, '{"password":"' + 'é' * n + '"}'])
        return self.hops(simple('POST', '/api/login', self.bend(body.encode()) if r.random() < .3 else body))

    def odd(self, value):
        r = self.r
        if isinstance(value, bool): return r.random() < .5
        if isinstance(value, str): return r.choice(ODD_TEXT)
        if isinstance(value, (int, float)): return r.choice(ODD_NUMBER)
        return value

    def twist(self, value, chance):
        """`value` with some leaves replaced, and lists repeated or emptied, but still the right shape."""
        r = self.r
        if isinstance(value, dict): return {k: self.twist(v, chance) for k, v in value.items() if r.random() > chance / 9}
        if isinstance(value, list):
            out = [self.twist(v, chance) for v in value]
            return out * r.choice([0, 1, 2, 30]) if r.random() < chance else out
        return self.odd(value) if r.random() < chance else value

    def text(self, value):
        """JSON with numbers that Python itself would not write."""
        return json.dumps(value, ensure_ascii=self.r.random() < .5).replace('Infinity', '1e999').replace('NaN', '0')

    def draft(self):
        body = self.text(self.twist(self.site, self.r.choice([.01, .1, .5])))
        return self.inside('PUT', '/api/draft', self.bend(body.encode('utf-8', 'surrogatepass')) if self.r.random() < .15 else body, {'If-Match': '*'})

    def scene(self):
        r = self.r
        spots = ['x', 'y', 'w', 'h', 'z', 'radius', 'crop_x', 'crop_y', 'crop_zoom']
        layer = lambda: {'photo': f'cars/p{r.randrange(1, 5)}.png', **{k: r.choice(ODD_NUMBER[:8]) if r.random() < .5 else r.uniform(-60, 100) for k in spots}}
        one = {'id': r.choice(ODD_TEXT[:20]), 'text': r.choice(ODD_TEXT[:20]), 'length': r.choice(['short', 'standard', 'long', '?']), 'intensity': r.choice(['dramatic', 'subtle', '?']),
               'atmosphere': r.choice(['stars', 'vignette', 'none']), 'mobile': [layer() for _ in range(r.randrange(5))], 'desktop': [layer() for _ in range(r.randrange(30))]}
        return self.inside('POST', '/api/scene/preview', self.text(one))

    def words(self):
        r = self.r
        if r.random() < .5:
            return self.inside('PATCH', f'/api/photos/cars/p{r.randrange(1, 4)}.png', self.text({'title': r.choice(ODD_TEXT), 'description': r.choice(ODD_TEXT), 'priority': r.choice(ODD_NUMBER), 'focus_x': r.choice(ODD_NUMBER), 'focus_y': r.choice(ODD_NUMBER)}))
        return self.inside('PATCH', '/api/categories/cars', self.text({'name': r.choice(ODD_TEXT), 'description': r.choice(ODD_TEXT), 'cover': r.choice(ODD_TEXT + ['cars/p1.png']), 'offer_service': r.random() < .5}))

    def photo(self):
        r = self.r
        good = png(16, 16, seed=r.randrange(200))
        body = r.choice([good, self.bend(good), good[:r.randrange(len(good))], png(4, 4, (60000, 60000)), b'\xff\xd8\xff' + self.noise(400), b'RIFF\0\0\0\0WEBPVP8 ' + self.noise(400), self.noise(50)])
        name = r.choice(['f%d.png' % r.randrange(12)] * 3 + [quote(x[:200], errors='surrogatepass') + '.png' for x in ODD_TEXT[4:]] + ODD_PIECE)
        if r.random() < .4: return self.inside('DELETE', f'/api/photos/{r.choice(["other", "other", r.choice(ODD_PIECE)])}/{name}')
        return self.inside('PUT', f'/api/photos/other/{name}' + r.choice(['', '', '?replace=1']), body)

    def picked(self, real):
        """Some photos or a category. Only the `real` ones are those that other requests need."""
        r = self.r
        some = [r.choice(['other/f%d.png' % r.randrange(12), r.choice(ODD_TEXT[:20]), 'cars/' + r.choice(ODD_TEXT[:20])] + ['cars/p%d.png' % r.randrange(1, 5)] * real) for _ in range(r.choice([0, 1, 1, 3, 40]))]
        return self.text({'photos': some, 'category': r.choice(['', '', '', 'nothing', r.choice(ODD_TEXT)] + ['cars'] * real), 'mark': r.choice(['', '', '0011223344556677', r.choice(ODD_TEXT[:20])])})

    def owner(self):
        r = self.r
        piece = lambda: r.choice(ODD_PIECE)
        return r.choice([lambda: self.inside('POST', '/api/uses', self.picked(2)), lambda: self.inside('POST', '/api/delete', self.picked(0)),
                         lambda: self.inside('GET', f'/api/messages?before={piece()}&at={r.choice(ODD_NUMBER)}'),
                         lambda: self.inside('POST', '/api/publish', heads={'If-Match': '*'}), lambda: self.inside('DELETE', '/api/draft', heads={'If-Match': '*'}), lambda: self.inside('GET', r.choice(READS)), lambda: self.inside('POST', '/api/library/rescan'),
                         lambda: self.inside('POST', f'/api/versions/{piece()}/restore', heads={'If-Match': '*'}), lambda: self.inside('PUT', '/api/categories/order', self.text({'slugs': [r.choice(['cars', 'other', '..', '']) for _ in range(r.randrange(9))]})),
                         lambda: self.inside('PUT', f'/api/brand/{r.choice(["logo", "favicon", piece()])}', r.choice([b'<svg onload="alert(1)">', b'\x89PNG' + self.noise(30), self.noise(30), b'\xef\xbb\xbf<svg', b'<'])),
                         lambda: self.inside('PATCH', f'/api/messages/{piece()}', '{"read":true}'), lambda: self.inside('POST', f'/api/photos/{r.choice(["cars/" + piece(), "other/f%d.png" % r.randrange(12), "cars/f%d.png" % r.randrange(12)])}/move', self.text({'to': r.choice(ODD_TEXT + ['cars', 'other', 'other'])})),
                         lambda: self.inside('PUT', '/api/settings', self.text({'smtp': {'host': r.choice(ODD_TEXT[1:]) or '-', 'port': r.choice(ODD_NUMBER), 'from': r.choice(ODD_TEXT), 'to': r.choice(ODD_TEXT), 'pass': r.choice(ODD_TEXT)}}))])()

    def page(self):
        path = self.r.choice(PAGES)
        if self.r.random() < .3: return simple('GET', path)
        return self.inside('GET', path + ('&' if '?' in path else '?') + 'preview=draft')


class Tags(HTMLParser):
    """Finds markup that came out of a text field."""
    def __init__(self):
        super().__init__()
        self.found = []
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            bare = re.sub(r'[\x00-\x20]', '', value or '').lower()
            if key.startswith('on') or (tag, value) == ('img', 'fuzz') or (key in ('href', 'src', 'action') and re.match(r'(javascript|vbscript|data:text)[^/]*:', bare)): self.found.append(f'<{tag} {key}={value!r}>')


def check_access(server):
    """What must fail without a session, without our header, or from another site."""
    wrong = []
    def expect(name, answer, wanted):
        if status(answer) not in wanted: wrong.append(f'{name}: {status(answer)} instead of {wanted}')
    cookie = {'Cookie': 'phos_session=' + server.cookie}
    for method, path in CHANGES:
        body = '' if method == 'DELETE' else '{}'
        expect(f'{method} {path} without a session', server.send(simple(method, path, body)), (401,))
        expect(f'{method} {path} with a made-up session', server.send(simple(method, path, body, {'Cookie': 'phos_session=' + 'a' * 64})), (401,))
        expect(f'{method} {path} without X-Phos', server.send(simple(method, path, body, {**cookie, 'X-Phos': None})), (403,))
        for other in ({'Origin': 'https://evil.example'}, {'Origin': 'null'}, {'Sec-Fetch-Site': 'cross-site'}, {'Sec-Fetch-Site': 'same-site'}):
            expect(f'{method} {path} with {other}', server.send(simple(method, path, body, {**cookie, **other})), (403,))
    for path in READS:
        for method in ('GET', 'HEAD'): expect(f'{method} {path} without a session', server.send(simple(method, path)), (401,))
    login = server.send(simple('POST', '/api/login', json.dumps({'password': PASSWORD})))
    line = (re.search(rb'(?i)set-cookie: ([^\r]*)', login) or [b'', b''])[1].decode()
    for flag in ('HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/'):
        if flag not in line: wrong.append(f'the session cookie lacks {flag}: {line}')
    second = {'Cookie': line.split(';')[0]}
    expect('GET /api/state right after signing in', server.send(simple('GET', '/api/state', b'', second)), (200,))
    server.send(simple('POST', '/api/logout', '', second))
    expect('GET /api/state after signing out', server.send(simple('GET', '/api/state', b'', second)), (401,))
    # Nothing private is reachable by its name, however it is spelled.
    for name in ('site.json', 'settings.json', 'messages.json', 'library.json', 'site.db', 'draft.json'):
        for way in ('/', '/config/', '/../config/', '/assets/x/../../config/', '/assets/x/%2e%2e/%2e%2e/config/', '/assets/x/..%2f..%2fconfig/', '/p/../config/', '/admin/../config/', '/photos/../config/'):
            answer = server.send(simple('GET', way + name))
            if status(answer) == 200: wrong.append(f'GET {way + name} is answered with 200')
    return wrong


def main():
    ask = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ask.add_argument('--seconds', type=float, default=45)
    ask.add_argument('--seed', type=int, default=1)
    ask.add_argument('--threads', type=int, default=3)
    ask.add_argument('--bin', default=ROOT + '/build/phos')
    ask.add_argument('--keep', action='store_true', help='leave the server\'s folders in place')
    args = ask.parse_args()
    home = tempfile.mkdtemp(prefix='phos-fuzz-')
    server = Server(os.path.abspath(args.bin), home + '/a').start()
    cookie = {'Cookie': 'phos_session=' + server.cookie}
    mail = {'smtp': {'host': 'mail.invalid', 'port': 587, 'user': 'u', 'pass': SECRET, 'from': 'a@b.co', 'to': 'a@b.co'}}
    server.send(simple('PUT', '/api/settings', json.dumps(mail), cookie))
    problems = check_access(server)
    print(f'access: {"ok" if not problems else "PROBLEMS"}', flush=True)

    state = json.loads(server.send(simple('GET', '/api/state', b'', cookie)).split(b'\r\n\r\n', 1)[1])
    site = state['site']
    ids = [f'cars/p{i}.png' for i in (1, 2, 3)]
    for one in site['home']['sections']: one['enabled'] = True
    site['home']['hero']['photos'] = site['home']['work']['photos'] = ids
    site['home']['words']['items'] = [{'quote': 'q', 'author': 'a', 'role': 'r'}] * 2
    site['home']['collections']['items'] = [{'kind': 'category', 'slug': 'cars', 'title': 't', 'text': 'x'}]
    site['home']['scenes'] = [{'id': 'scene-1', 'name': 'n', 'caption': 'c', 'text': 't', 'mobile': [{'photo': i} for i in ids], 'desktop': [{'photo': i, 'x': 1.5} for i in ids]}]
    site['galleries'] = [{'slug': 'fuzz', 'name': 'Fuzz', 'description': 'd', 'cover': ids[0], 'photos': ids}]
    site['social'] = [{'platform': 'p', 'url': 'https://a.example/'}]
    site['about'].update(name='n', bio='# a\n\n[b](https://c.example)', gear=['g'], email='a@b.co', photo=ids[1])

    end, lock, recent, counts, seen = time.time() + args.seconds, threading.Lock(), [], {}, 0
    def work(number):
        nonlocal seen
        maker = Fuzzer(args.seed * 1000 + number, server.cookie, copy.deepcopy(site))
        while time.time() < end and server.alive():
            data = maker.next()
            with lock:
                recent.append(data)
                del recent[:-40]
            try: answer = server.send(data)
            except OSError: continue
            with lock:
                seen += 1
                counts[status(answer)] = counts.get(status(answer), 0) + 1
                if SECRET.encode() in answer: problems.append(f'the mail password is in the answer to {data[:80]!r}')
                if status(answer) >= 500 and status(answer) not in (501, 503, 505): problems.append(f'{status(answer)} for {data[:120]!r}: {answer[-120:]!r}')
                if b'text/html' in answer[:900] and answer.startswith(b'HTTP/1.1 200') and b'\r\nContent-Encoding' not in answer[:900]:
                    tags = Tags()
                    tags.feed(answer.split(b'\r\n\r\n', 1)[1].decode('utf-8', 'replace'))
                    if tags.found: problems.append(f'markup from a text field in {data[:60]!r}: {tags.found[:2]}')
    def guarded(number):
        # A thread that ends early would leave the server unasked, and that looks like a server without faults.
        try: work(number)
        except Exception as error: problems.append(f'a thread of the fuzzer itself failed: {error!r}')
    crew = [threading.Thread(target=guarded, args=(n,)) for n in range(args.threads)]
    for one in crew: one.start()
    for one in crew: one.join()
    time.sleep(.3)

    if not server.alive():
        problems.insert(0, f'THE SERVER DIED with status {server.process.returncode}')
        for i, data in enumerate(reversed(recent)):
            again = Server(os.path.abspath(args.bin), f'{home}/r{i}').start()
            again.send(re.sub(rb'phos_session=[0-9a-f]{64}', b'phos_session=' + again.cookie.encode(), data))
            time.sleep(.2)
            dead = not again.alive()
            again.stop()
            if dead:
                with open(home + '/killer.http', 'wb') as f: f.write(data)
                problems.insert(1, f'this request alone kills it, saved as {home}/killer.http: {data[:200]!r}')
                break
    else:
        # The documents must still load after all that.
        server.stop()
        for name in ('site.json', 'draft.json', 'settings.json', 'messages.json', 'library.json', 'moves.json'):
            path = f'{home}/a/config/{name}'
            if os.path.exists(path):
                with open(path, encoding='utf-8') as f: json.load(f)
        server.start()
        server.stop()
    print(f'{seen} requests, answers {dict(sorted(counts.items()))}')
    for one in list(dict.fromkeys(problems))[:25]: print('PROBLEM', one)
    if problems or args.keep: print('Folders and server.log are in', home)
    else: shutil.rmtree(home)
    print('failed' if problems else 'ok')
    return 1 if problems else 0


if __name__ == '__main__': sys.exit(main())
