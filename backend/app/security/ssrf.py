from __future__ import annotations

import ipaddress
import re
import socket
from html import unescape
from urllib.parse import urljoin, urlsplit

import httpx

_BLOCKED_HOSTS = frozenset({"localhost", "localhost.localdomain", "metadata.google.internal", "metadata"})
_TAG_RE = re.compile(r"<[^>]+>")
_SCRIPT_STYLE_RE = re.compile(r"<(script|style|noscript)[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)


def _is_forbidden_ip(ip_str: str) -> bool:
    addr = ipaddress.ip_address(ip_str)
    # Allow only globally routable addresses. This also rejects special ranges
    # and IPv4-mapped IPv6 addresses that don't fit the individual flags above.
    return not addr.is_global


def validate_public_url(url: str) -> str:
    """Validate URL scheme and verify resolved IPs are public (SSRF protection)."""
    parts = urlsplit(url.strip())
    if parts.scheme.lower() not in ("http", "https"):
        raise ValueError("Only http and https URLs are permitted.")
    host = (parts.hostname or "").strip().lower()
    if not host:
        raise ValueError("URL must include a hostname.")
    if parts.username is not None or parts.password is not None:
        raise ValueError("URLs containing credentials are not permitted.")
    if host in _BLOCKED_HOSTS or host.endswith((".local", ".internal")):
        raise ValueError("Private or local network hostnames are blocked.")

    # Direct IP literal check
    try:
        if _is_forbidden_ip(host):
            raise ValueError("Private or loopback IP addresses are blocked.")
    except ValueError as exc:
        if "blocked" in str(exc):
            raise

    try:
        infos = socket.getaddrinfo(host, parts.port or (443 if parts.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve hostname: {host}") from exc

    if not infos:
        raise ValueError(f"Hostname resolved to no addresses: {host}")

    for info in infos:
        sockaddr = info[4]
        ip_raw = str(sockaddr[0]).split("%", 1)[0]
        if _is_forbidden_ip(ip_raw):
            raise ValueError("Target URL resolves to a blocked private or internal network address.")
    return url


def html_to_text(html: str) -> str:
    cleaned = _SCRIPT_STYLE_RE.sub(" ", html)
    cleaned = _TAG_RE.sub(" ", cleaned)
    cleaned = unescape(cleaned)
    return " ".join(cleaned.split())


async def safe_fetch_text(url: str, *, timeout: float = 8.0, max_bytes: int = 160_000) -> str:
    """Fetch a public web page while validating every redirect hop against SSRF rules."""
    current_url = validate_public_url(url)
    headers = {"User-Agent": "VerifyLens-ResearchBot/1.0"}
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
        for _ in range(4):
            response = await client.get(current_url, headers=headers)
            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("location")
                if not location:
                    raise ValueError("Redirect missing Location header.")
                current_url = validate_public_url(urljoin(current_url, location))
                continue
            response.raise_for_status()
            ctype = response.headers.get("content-type", "").lower()
            if "text/html" not in ctype and "text/plain" not in ctype and "application/json" not in ctype:
                raise ValueError(f"Unsupported web content type: {ctype}")
            raw = response.content[:max_bytes].decode("utf-8", errors="replace")
            return html_to_text(raw) if "html" in ctype else " ".join(raw.split())
    raise ValueError("Too many redirects while fetching URL.")
