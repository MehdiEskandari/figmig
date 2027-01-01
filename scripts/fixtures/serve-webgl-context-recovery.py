"""Loopback-only manual browser fixture; never mounts an authenticated document."""
import argparse
import base64
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--port', type=int, default=8767)
parser.add_argument('--evidence-dir', type=Path, default=ROOT / 'docs/operations/figma-desktop-research-2026-09-19')
args = parser.parse_args()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT / 'apps/viewer_app'), **kw)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if self.path.split('?')[0] == '/fixture.html':
            body = (ROOT / 'scripts/fixtures/webgl-context-recovery.html').read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(body)
        else:
            if 'If-Modified-Since' in self.headers:
                del self.headers['If-Modified-Since']
            super().do_GET()

    def do_POST(self):
        if self.path != '/evidence' or self.headers.get('Origin') != f'http://127.0.0.1:{args.port}':
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 262144:
                raise ValueError('invalid length')
            data = json.loads(self.rfile.read(length))
            runtime = data.get('requestedRuntime')
            if runtime not in ('mock', 'wasm'):
                raise ValueError('invalid runtime')
            png = data.pop('canvasPng')
            if not png.startswith('data:image/png;base64,'):
                raise ValueError('invalid image')
            image = base64.b64decode(png.split(',', 1)[1], validate=True)
            if not image.startswith(b'\x89PNG\r\n\x1a\n'):
                raise ValueError('invalid image')
            scenario = 'gpu-recovery' if any(row.get('phase') == 'lost' for row in data.get('logs', [])) else 'paint-edit'
            args.evidence_dir.mkdir(parents=True, exist_ok=True)
            (args.evidence_dir / f'{scenario}-{runtime}.json').write_text(json.dumps(data, indent=2) + '\n')
            (args.evidence_dir / f'{scenario}-{runtime}.png').write_bytes(image)
        except (ValueError, KeyError, TypeError):
            self.send_error(400)
            return
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


print(f'http://127.0.0.1:{args.port}/fixture.html (or ?runtime=wasm)', flush=True)
ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()
