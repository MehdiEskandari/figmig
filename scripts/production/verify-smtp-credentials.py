#!/usr/bin/env python3

import smtplib
import socket
import ssl
import sys
from pathlib import Path


def read_environment(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        if not raw or raw.startswith("#") or "=" not in raw:
            continue
        key, value = raw.split("=", 1)
        values[key] = value
    return values


def verify(runtime_environment: Path) -> None:
    values = read_environment(runtime_environment)
    if values.get("EMAIL_PROVIDER") != "smtp":
        raise RuntimeError("staging email provider is not SMTP")

    host = values.get("SMTP_HOST", "")
    connect_host = values.get("SMTP_CONNECT_HOST", "") or host
    user = values.get("SMTP_USER", "")
    password = values.get("SMTP_PASSWORD", "")
    security = values.get("SMTP_SECURITY", "auto").strip().lower()
    if not all((host, connect_host, user, password)):
        raise RuntimeError("staging SMTP configuration is incomplete")

    implicit_values = {"tls", "smtps", "implicit", "implicit-tls"}
    default_port = "465" if security in implicit_values else "587"
    port = int(values.get("SMTP_PORT", default_port))
    timeout_ms = int(values.get("SMTP_TIMEOUT_MS", "10000"))
    timeout = max(3.0, min(15.0, timeout_ms / 1000))
    implicit = security in implicit_values or (security == "auto" and port == 465)
    if security not in implicit_values | {"auto", "starttls", "start-tls"}:
        raise RuntimeError("invalid SMTP security mode")

    context = ssl.create_default_context()
    client = None
    try:
        if implicit:
            route_host = connect_host
            tls_host = host

            class RoutedSmtpSsl(smtplib.SMTP_SSL):
                def _get_socket(self, _host, target_port, target_timeout):
                    plain = socket.create_connection(
                        (route_host, target_port), target_timeout
                    )
                    return self.context.wrap_socket(plain, server_hostname=tls_host)

            client = RoutedSmtpSsl(
                host=host,
                port=port,
                timeout=timeout,
                context=context,
            )
        else:
            client = smtplib.SMTP(host=connect_host, port=port, timeout=timeout)
            # Match figma-email: connect through SMTP_CONNECT_HOST while TLS
            # validates the certificate against the public SMTP_HOST.
            client._host = host
            client.ehlo()
            client.starttls(context=context)
            client.ehlo()

        client.login(user, password)
        code, _ = client.noop()
        if not 200 <= code < 300:
            raise RuntimeError("SMTP NOOP was rejected")
        client.quit()
        client = None
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: verify-smtp-credentials.py RUNTIME_ENV", file=sys.stderr)
        return 2
    try:
        verify(Path(sys.argv[1]))
    except Exception:
        print("SMTP credential probe failed; no email was sent.", file=sys.stderr)
        return 1
    print("SMTP credential probe passed; no email was sent.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
