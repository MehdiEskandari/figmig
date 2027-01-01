#!/usr/bin/env python3
"""Loopback-only DNS-over-HTTPS bridge for tunnel bootstrap.

Some VPN DNS proxies resolve normal hostnames but drop SRV queries. Cloudflare
Tunnel needs an SRV lookup before it can connect. This helper accepts standard
DNS packets over UDP and forwards the unmodified packet to a DoH endpoint.
"""

from __future__ import annotations

import argparse
import http.client
import socketserver
import ssl
import sys


MAX_DNS_MESSAGE_BYTES = 65_535


class ThreadingUDPServer(socketserver.ThreadingMixIn, socketserver.UDPServer):
    daemon_threads = True
    allow_reuse_address = True


class DnsOverHttpsHandler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        request_bytes, response_socket = self.request
        if not request_bytes or len(request_bytes) > MAX_DNS_MESSAGE_BYTES:
            return

        server = self.server
        try:
            connection = http.client.HTTPSConnection(
                server.upstream_host,
                server.upstream_port,
                timeout=server.timeout_seconds,
                context=ssl.create_default_context(),
            )
            connection.request(
                "POST",
                server.upstream_path,
                body=request_bytes,
                headers={
                    "Accept": "application/dns-message",
                    "Content-Type": "application/dns-message",
                    "User-Agent": "figmig-local-staging-dns/1",
                },
            )
            response = connection.getresponse()
            response_bytes = response.read(MAX_DNS_MESSAGE_BYTES + 1)
            connection.close()
            if response.status != 200 or len(response_bytes) > MAX_DNS_MESSAGE_BYTES:
                return
            response_socket.sendto(response_bytes, self.client_address)
        except (OSError, ssl.SSLError, http.client.HTTPException):
            return


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--listen", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5053)
    parser.add_argument("--upstream-host", default="1.1.1.1")
    parser.add_argument("--upstream-port", type=int, default=443)
    parser.add_argument("--upstream-path", default="/dns-query")
    parser.add_argument("--timeout", type=float, default=10.0)
    return parser.parse_args()


def main() -> int:
    arguments = parse_arguments()
    if arguments.listen not in {"127.0.0.1", "::1"}:
        print("Refusing to expose the DNS bridge beyond loopback.", file=sys.stderr)
        return 2
    if not 1 <= arguments.port <= 65_535:
        print("Port must be between 1 and 65535.", file=sys.stderr)
        return 2

    with ThreadingUDPServer(
        (arguments.listen, arguments.port), DnsOverHttpsHandler
    ) as server:
        server.upstream_host = arguments.upstream_host
        server.upstream_port = arguments.upstream_port
        server.upstream_path = arguments.upstream_path
        server.timeout_seconds = arguments.timeout
        print(
            f"DNS bridge listening on {arguments.listen}:{arguments.port}",
            flush=True,
        )
        server.serve_forever(poll_interval=0.25)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
