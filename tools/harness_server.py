#!/usr/bin/env python3
"""Serve the AeroHare project and accept harness result POSTs.

GET  -> static files from the project root
POST /results -> writes the JSON body to harness_results.json
"""
import http.server
import socketserver
import os

PORT = 8000  # authoritative AeroHare dev server port (all browser harnesses use :8000)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_POST(self):
        if self.path == "/results":
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            out_path = os.path.join(ROOT, "harness_results.json")
            with open(out_path, "w") as f:
                f.write(body.decode())
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b"ok")
        elif self.path == "/cockpit_stats":
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            out_path = os.path.join(ROOT, "cockpit_stats.json")
            with open(out_path, "w") as f:
                f.write(body.decode())
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b"ok")
        else:
            self.send_error(404)


socketserver.ThreadingTCPServer.allow_reuse_address = True
server = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler)
print(f"Serving {ROOT} on port {PORT}")
server.serve_forever()