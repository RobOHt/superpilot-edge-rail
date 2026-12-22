#!/usr/bin/env python3
"""
Zero-dependency Python 3 parity engine mirroring `packages/engine/src/`
bit-for-bit across all 9 operations and canonical SHA-256 hashing.
"""

from __future__ import annotations

import copy
import hashlib
import json
import math
import re
import sys
from typing import Any


# ---------------------------------------------------------------------------
# Canonical JSON + SHA-256 (mirrors packages/engine/src/canonical.ts)
# ---------------------------------------------------------------------------


def canonicalize(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        if value == 0.0:
            return 0
        if value.is_integer():
            return int(value)
        return value
    if isinstance(value, (list, tuple)):
        return [canonicalize(item) for item in value]
    if isinstance(value, dict):
        return {k: canonicalize(value[k]) for k in sorted(value.keys())}
    return str(value)


def canonical_json(value: Any) -> str:
    return json.dumps(canonicalize(value), separators=(",", ":"), ensure_ascii=False)


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hash_canonical(value: Any) -> str:
    return sha256_hex(canonical_json(value))


def round1(n: float) -> int | float:
    val = math.floor(n * 10 + 0.5) / 10
    if val == 0.0:
        return 0
    return int(val) if val.is_integer() else val


def js_parse_int(value: str) -> int | None:
    m = re.match(r"^\s*([+-]?\d+)", value)
    return int(m.group(1)) if m else None


def fmt_js_number(n: int | float) -> str:
    if isinstance(n, float) and n.is_integer():
        return str(int(n))
    return str(n)


# ---------------------------------------------------------------------------
# Minimal WHATWG URL implementation for special schemes (http/https/ws/wss/ftp)
# Matches Node.js / Browser `new URL(input, base)` behavior bit-for-bit.
# ---------------------------------------------------------------------------

_SPECIAL_DEFAULT_PORTS: dict[str, int] = {
    "http": 80,
    "https": 443,
    "ws": 80,
    "wss": 443,
    "ftp": 21,
}

_SCHEME_RE = re.compile(r"^([A-Za-z][A-Za-z0-9+.-]*):")


def _is_single_dot(seg: str) -> bool:
    return seg.lower() in (".", "%2e")


def _is_double_dot(seg: str) -> bool:
    return seg.lower() in ("..", ".%2e", "%2e.", "%2e%2e")


def _resolve_special_path(path_str: str, base_segments: list[str] | None = None) -> str:
    normalized = path_str.replace("\\", "/")
    if normalized.startswith("/"):
        stack: list[str] = []
        raw_parts = normalized[1:].split("/")
    else:
        stack = list(base_segments[:-1]) if base_segments else []
        raw_parts = normalized.split("/") if normalized else [""]

    last_idx = len(raw_parts) - 1
    for i, part in enumerate(raw_parts):
        is_last = i == last_idx
        if _is_double_dot(part):
            if stack:
                stack.pop()
            if is_last:
                stack.append("")
        elif _is_single_dot(part):
            if is_last:
                stack.append("")
        else:
            stack.append(part)

    return "/" + "/".join(stack)


def _split_authority_and_rest(s: str) -> tuple[str, str]:
    for i, ch in enumerate(s):
        if ch in ("/", "\\", "?", "#"):
            return s[:i], s[i:]
    return s, ""


def _split_path_query_hash(s: str) -> tuple[str, str, str]:
    hash_idx = s.find("#")
    if hash_idx != -1:
        hash_part = s[hash_idx:]
        s = s[:hash_idx]
    else:
        hash_part = ""

    q_idx = s.find("?")
    if q_idx != -1:
        query_part = s[q_idx:]
        path_part = s[:q_idx]
    else:
        query_part = ""
        path_part = s

    return path_part, query_part, hash_part


def _parse_authority(authority: str, scheme: str) -> tuple[str, str, str, str]:
    username = ""
    password = ""
    hostport = authority

    if "@" in authority:
        userinfo, hostport = authority.rsplit("@", 1)
        if ":" in userinfo:
            username, password = userinfo.split(":", 1)
        else:
            username = userinfo

    if not hostport:
        raise ValueError("Invalid URL")

    hostname = ""
    port = ""
    if hostport.startswith("["):
        end_bracket = hostport.find("]")
        if end_bracket == -1:
            raise ValueError("Invalid URL")
        hostname = hostport[: end_bracket + 1].lower()
        rest = hostport[end_bracket + 1 :]
        if rest:
            if not rest.startswith(":"):
                raise ValueError("Invalid URL")
            port = rest[1:]
    elif ":" in hostport:
        hostname, port = hostport.rsplit(":", 1)
        hostname = hostname.lower()
    else:
        hostname = hostport.lower()

    if not hostname or any(ch in hostname for ch in " \t\r\n/\\?#"):
        raise ValueError("Invalid URL")

    if port:
        if not port.isdigit():
            raise ValueError("Invalid URL")
        port_num = int(port)
        if port_num > 65535:
            raise ValueError("Invalid URL")
        if _SPECIAL_DEFAULT_PORTS.get(scheme) == port_num:
            port = ""
        else:
            port = str(port_num)

    return username, password, hostname, port


class WhatwgURL:
    def __init__(self, raw_url: str, base: str | None = None) -> None:
        if not isinstance(raw_url, str):
            raise ValueError("Invalid URL")

        cleaned = raw_url.strip("\x00\x01\x02\x03\x04\x05\x06\x07\x08\x09\x0a\x0b\x0c\x0d\x0e\x0f"
                                "\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1a\x1b\x1c\x1d\x1e\x1f ")
        cleaned = cleaned.replace("\t", "").replace("\r", "").replace("\n", "")

        base_url: WhatwgURL | None = None
        if base is not None:
            base_url = WhatwgURL(base)

        scheme_match = _SCHEME_RE.match(cleaned)
        if scheme_match:
            scheme = scheme_match.group(1).lower()
            after_scheme = cleaned[scheme_match.end() :]
            if scheme not in _SPECIAL_DEFAULT_PORTS:
                raise ValueError("Invalid URL")

            # Special scheme: strip leading slashes/backslashes to enter authority state
            stripped = after_scheme.lstrip("/\\")
            authority, rest = _split_authority_and_rest(stripped)
            username, password, hostname, port = _parse_authority(authority, scheme)
            path_part, query_part, hash_part = _split_path_query_hash(rest)

            self.protocol = f"{scheme}:"
            self.username = username
            self.password = password
            self.hostname = hostname
            self.port = port
            self.pathname = _resolve_special_path(path_part) if path_part else "/"
            self.search = "" if query_part in ("", "?") else query_part
            self.hash = "" if hash_part in ("", "#") else hash_part
            self._has_empty_query = query_part == "?"
            self._has_empty_hash = hash_part == "#"
            return

        if base_url is None:
            raise ValueError("Invalid URL")

        scheme = base_url.protocol[:-1]
        if not cleaned:
            self.protocol = base_url.protocol
            self.username = base_url.username
            self.password = base_url.password
            self.hostname = base_url.hostname
            self.port = base_url.port
            self.pathname = base_url.pathname
            self.search = base_url.search
            self.hash = ""
            self._has_empty_query = base_url._has_empty_query
            self._has_empty_hash = False
            return

        # Scheme-relative authority (starts with //, \\, /\, \/)
        if len(cleaned) >= 2 and cleaned[0] in ("/", "\\") and cleaned[1] in ("/", "\\"):
            stripped = cleaned.lstrip("/\\")
            authority, rest = _split_authority_and_rest(stripped)
            username, password, hostname, port = _parse_authority(authority, scheme)
            path_part, query_part, hash_part = _split_path_query_hash(rest)

            self.protocol = base_url.protocol
            self.username = username
            self.password = password
            self.hostname = hostname
            self.port = port
            self.pathname = _resolve_special_path(path_part) if path_part else "/"
            self.search = "" if query_part in ("", "?") else query_part
            self.hash = "" if hash_part in ("", "#") else hash_part
            self._has_empty_query = query_part == "?"
            self._has_empty_hash = hash_part == "#"
            return

        # Inherit authority from base
        self.protocol = base_url.protocol
        self.username = base_url.username
        self.password = base_url.password
        self.hostname = base_url.hostname
        self.port = base_url.port

        if cleaned.startswith("#"):
            self.pathname = base_url.pathname
            self.search = base_url.search
            self._has_empty_query = base_url._has_empty_query
            self.hash = "" if cleaned == "#" else cleaned
            self._has_empty_hash = cleaned == "#"
            return

        if cleaned.startswith("?"):
            _, query_part, hash_part = _split_path_query_hash(cleaned)
            self.pathname = base_url.pathname
            self.search = "" if query_part in ("", "?") else query_part
            self.hash = "" if hash_part in ("", "#") else hash_part
            self._has_empty_query = query_part == "?"
            self._has_empty_hash = hash_part == "#"
            return

        path_part, query_part, hash_part = _split_path_query_hash(cleaned)
        if path_part.startswith("/") or path_part.startswith("\\"):
            self.pathname = _resolve_special_path(path_part)
        else:
            base_segs = base_url.pathname[1:].split("/") if base_url.pathname.startswith("/") else [""]
            self.pathname = _resolve_special_path(path_part, base_segs)

        self.search = "" if query_part in ("", "?") else query_part
        self.hash = "" if hash_part in ("", "#") else hash_part
        self._has_empty_query = query_part == "?"
        self._has_empty_hash = hash_part == "#"

    @property
    def host(self) -> str:
        return f"{self.hostname}:{self.port}" if self.port else self.hostname

    @property
    def origin(self) -> str:
        return f"{self.protocol}//{self.host}"

    def set_pathname(self, path_str: str) -> None:
        if not path_str.startswith("/"):
            path_str = "/" + path_str
        self.pathname = _resolve_special_path(path_str)

    def set_search(self, search_str: str) -> None:
        if not search_str or search_str == "?":
            self.search = ""
            self._has_empty_query = False
        else:
            self.search = search_str if search_str.startswith("?") else f"?{search_str}"
            self._has_empty_query = False

    @property
    def href(self) -> str:
        auth = ""
        if self.username or self.password:
            auth = f"{self.username}:{self.password}@" if self.password else f"{self.username}@"
        query = "?" if self._has_empty_query else self.search
        frag = "#" if self._has_empty_hash else self.hash
        return f"{self.protocol}//{auth}{self.host}{self.pathname}{query}{frag}"


# ---------------------------------------------------------------------------
# Proxy Security & Runtime Parity (mirrors packages/engine/src/proxySecurity.ts)
# ---------------------------------------------------------------------------

HEAD_BLOCKED_RESPONSE_HEADERS: list[str] = [
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "content-encoding",
    "content-length",
    "set-cookie",
    "clear-site-data",
    "strict-transport-security",
    "alt-svc",
    "referrer-policy",
    "access-control-allow-origin",
    "access-control-allow-methods",
    "access-control-allow-headers",
    "access-control-allow-credentials",
    "access-control-expose-headers",
    "access-control-max-age",
    "nel",
    "report-to",
    "reporting-endpoints",
    "server",
    "server-timing",
    "via",
    "age",
    "x-cache",
    "x-amz-cf-id",
    "x-amz-cf-pop",
    "x-amzn-trace-id",
    "x-powered-by",
]

PATCHED_BLOCKED_RESPONSE_HEADERS: list[str] = [
    *HEAD_BLOCKED_RESPONSE_HEADERS,
    "content-location",
]

SFCC_EXTRA_BLOCKED_HEADERS: list[str] = [
    "cache-control",
    "expires",
    "pragma",
    "date",
]


def assert_https_origin_head(origin: str) -> str:
    if not origin.startswith("https://"):
        raise ValueError("SUPERPILOT_ORIGIN must be an https:// URL")
    return origin


def assert_https_origin_patched(origin: str) -> str:
    try:
        parsed = WhatwgURL(origin)
    except Exception:
        raise ValueError("SUPERPILOT_ORIGIN must be a valid https:// URL")
    if parsed.protocol != "https:" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("SUPERPILOT_ORIGIN must be an https:// URL without credentials")
    return parsed.origin


def build_proxy_url_head(remote_path: str, origin: str) -> str:
    parsed = WhatwgURL(remote_path, "http://n")
    return WhatwgURL(parsed.pathname + parsed.search, origin).href


def build_proxy_url_patched(remote_path: str, origin: str) -> str:
    trusted = WhatwgURL(assert_https_origin_patched(origin))
    sanitized = remote_path.replace("\\", "/")
    parsed = WhatwgURL(sanitized, "http://n")
    safe_path = re.sub(r"^/+", "/", parsed.pathname)
    target = WhatwgURL(trusted.origin)
    target.set_pathname(safe_path)
    target.set_search(parsed.search)
    if target.origin != trusted.origin:
        raise ValueError(f"Resolved proxy URL escaped trusted origin: {trusted.origin}")
    return target.href


def audit_proxy_url(remote_path: str, origin: str, has_custom_secret: bool = True) -> dict[str, Any]:
    try:
        assert_https_origin_head(origin)
        origin_valid_head = True
    except Exception:
        origin_valid_head = False

    expected_origin: str | None = None
    try:
        expected_origin = assert_https_origin_patched(origin)
        origin_valid_patched = True
    except Exception:
        origin_valid_patched = False

    head_url: str | None = None
    head_error: str | None = None
    head_escaped_origin = False
    if origin_valid_head:
        try:
            head_url = build_proxy_url_head(remote_path, origin)
            if expected_origin:
                head_escaped_origin = WhatwgURL(head_url).origin != expected_origin
        except Exception as err:
            head_error = str(err)
    else:
        head_error = "SUPERPILOT_ORIGIN must be an https:// URL"

    patched_url: str | None = None
    patched_error: str | None = None
    patched_escaped_origin = False
    try:
        patched_url = build_proxy_url_patched(remote_path, origin)
        if expected_origin:
            patched_escaped_origin = WhatwgURL(patched_url).origin != expected_origin
    except Exception as err:
        patched_error = str(err)

    secret_exfiltrated_head = bool(has_custom_secret) and head_escaped_origin
    secret_exfiltrated_patched = bool(has_custom_secret) and patched_escaped_origin

    severity = "ok"
    if head_escaped_origin:
        severity = "critical"
    elif origin_valid_head and not origin_valid_patched:
        severity = "high"

    return {
        "inputPath": remote_path,
        "origin": origin,
        "originValidHead": origin_valid_head,
        "originValidPatched": origin_valid_patched,
        "headUrl": head_url,
        "headEscapedOrigin": head_escaped_origin,
        "headError": head_error,
        "patchedUrl": patched_url,
        "patchedEscapedOrigin": patched_escaped_origin,
        "patchedError": patched_error,
        "secretExfiltratedHead": secret_exfiltrated_head,
        "secretExfiltratedPatched": secret_exfiltrated_patched,
        "severity": severity,
    }


def audit_response_headers(inp: dict[str, Any]) -> dict[str, Any]:
    runtime = inp["runtime"]
    if runtime == "sfcc":
        head_list = [*HEAD_BLOCKED_RESPONSE_HEADERS, "content-location", *SFCC_EXTRA_BLOCKED_HEADERS]
        patched_list = [*PATCHED_BLOCKED_RESPONSE_HEADERS, *SFCC_EXTRA_BLOCKED_HEADERS]
    else:
        head_list = [*HEAD_BLOCKED_RESPONSE_HEADERS]
        patched_list = [*PATCHED_BLOCKED_RESPONSE_HEADERS]

    keys = sorted(k.lower() for k in inp["headers"].keys())
    head_blocked = [k for k in keys if k in head_list]
    head_forwarded = [k for k in keys if k not in head_list]
    patched_blocked = [k for k in keys if k in patched_list]
    patched_forwarded = [k for k in keys if k not in patched_list]
    leaked_in_head = [k for k in head_forwarded if k not in patched_forwarded]

    return {
        "runtime": runtime,
        "headForwarded": head_forwarded,
        "headBlocked": head_blocked,
        "patchedForwarded": patched_forwarded,
        "patchedBlocked": patched_blocked,
        "leakedInHead": leaked_in_head,
    }


def normalize_prefix(prefix: str = "/landing/") -> str:
    stripped = re.sub(r"/+$", "", re.sub(r"^/+", "", prefix))
    return f"/{stripped}/"


def simulate_hydrogen_clone(inp: dict[str, Any]) -> dict[str, Any]:
    raw_prefix = inp.get("prefix")
    prefix = normalize_prefix(raw_prefix if raw_prefix is not None else "/landing/")
    raw_sitemap = inp.get("sitemapPath")
    sitemap_path = raw_sitemap if raw_sitemap is not None else "/sitemap-pages.xml"
    pathname = inp["pathname"]
    has_body = bool(inp["hasBody"])

    matched_target: str | None = None
    if pathname == sitemap_path:
        matched_target = "/sitemap.xml"
    elif pathname.startswith(prefix):
        matched_target = pathname

    head_cloned = has_body
    patched_cloned = matched_target is not None and has_body
    return {
        "matchedTarget": matched_target,
        "headClonedRequestBody": head_cloned,
        "patchedClonedRequestBody": patched_cloned,
        "wastedCloneInHead": head_cloned and not patched_cloned,
    }


def simulate_runtime_parity(inp: dict[str, Any]) -> dict[str, Any]:
    parsed = WhatwgURL(inp["incomingUrl"], "https://shop.example.com")
    raw_rel = parsed.pathname + parsed.search
    target_path = inp.get("targetPath")

    express_head_path = target_path if target_path else raw_rel
    if target_path:
        if parsed.search and "?" not in target_path:
            express_patched_path = target_path + parsed.search
        else:
            express_patched_path = target_path
    else:
        express_patched_path = raw_rel

    fetch_path = (target_path if target_path is not None else parsed.pathname) + parsed.search

    status = inp["upstreamStatus"]
    is_3xx = 300 <= status < 400
    is_2xx = 200 <= status < 300

    express_head_redirect = "follow-silently-as-200" if is_3xx else ("pass-through-2xx" if is_2xx else "error")
    express_patched_redirect = "pass-through-3xx" if is_3xx else ("pass-through-2xx" if is_2xx else "error")
    fetch_redirect = "pass-through-3xx" if is_3xx else ("pass-through-2xx" if is_2xx else "error")

    cli_timeout_env = inp.get("cliTimeoutEnv")
    parsed_timeout = js_parse_int(cli_timeout_env) if cli_timeout_env else None
    valid_timeout = parsed_timeout if (parsed_timeout is not None and parsed_timeout > 0) else 5000
    cli_timeout_head_ms = 5000
    cli_timeout_patched_ms = valid_timeout

    return {
        "expressHeadPath": express_head_path,
        "expressPatchedPath": express_patched_path,
        "fetchPath": fetch_path,
        "queryStringDriftInHead": express_head_path != fetch_path,
        "queryStringDriftInPatched": express_patched_path != fetch_path,
        "expressHeadRedirectAction": express_head_redirect,
        "expressPatchedRedirectAction": express_patched_redirect,
        "fetchRedirectAction": fetch_redirect,
        "redirectDriftInHead": express_head_redirect != fetch_redirect,
        "redirectDriftInPatched": express_patched_redirect != fetch_redirect,
        "cliTimeoutHeadMs": cli_timeout_head_ms,
        "cliTimeoutPatchedMs": cli_timeout_patched_ms,
        "cliTimeoutIgnoredInHead": bool(cli_timeout_env) and valid_timeout != 5000,
    }


# ---------------------------------------------------------------------------
# SFCC Cartridge Simulator (mirrors packages/engine/src/sfccCartridge.ts)
# ---------------------------------------------------------------------------

SFCC_SETTABLE_HEADERS: dict[str, str] = {
    "allow": "Allow",
    "content-disposition": "Content-Disposition",
    "content-language": "Content-Language",
    "content-md5": "Content-MD5",
    "content-security-policy": "Content-Security-Policy",
    "content-security-policy-report-only": "Content-Security-Policy-Report-Only",
    "cross-origin-embedder-policy": "Cross-Origin-Embedder-Policy",
    "cross-origin-embedder-policy-report-only": "Cross-Origin-Embedder-Policy-Report-Only",
    "cross-origin-opener-policy": "Cross-Origin-Opener-Policy",
    "cross-origin-opener-policy-report-only": "Cross-Origin-Opener-Policy-Report-Only",
    "cross-origin-resource-policy": "Cross-Origin-Resource-Policy",
    "link": "Link",
    "location": "Location",
    "permissions-policy": "Permissions-Policy",
    "refresh": "Refresh",
    "retry-after": "Retry-After",
    "service-worker-allowed": "Service-Worker-Allowed",
    "vary": "Vary",
    "x-content-type-options": "X-Content-Type-Options",
    "x-frame-options": "X-Frame-Options",
    "x-robots-tag": "X-Robots-Tag",
    "x-xss-protection": "X-XSS-Protection",
}

SFCC_BLOCKED_HEADERS: set[str] = {
    *PATCHED_BLOCKED_RESPONSE_HEADERS,
    *SFCC_EXTRA_BLOCKED_HEADERS,
}


def _strip_query(path: str) -> str:
    q = path.find("?")
    h = path.find("#")
    if q == -1:
        cut = h
    elif h == -1:
        cut = q
    else:
        cut = min(q, h)
    return path if cut == -1 else path[:cut]


def _has_dot_traversal(pathname: str) -> bool:
    return bool(re.search(r"(^|/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(/|$)", pathname, re.IGNORECASE)) or ("\\" in pathname)


def _with_charset(content_type: str) -> str:
    if re.match(r"^text/", content_type, re.IGNORECASE) and not re.search(r"charset=", content_type, re.IGNORECASE):
        return f"{content_type};charset=utf-8"
    return content_type


def _apply_sfcc_headers(upstream_headers: dict[str, str] | None) -> tuple[dict[str, str], str | None]:
    forwarded: dict[str, str] = {}
    content_type_applied: str | None = None
    if not upstream_headers:
        return forwarded, content_type_applied

    for raw_key in sorted(upstream_headers.keys()):
        name = raw_key.lower()
        value = upstream_headers[raw_key]
        if name in SFCC_BLOCKED_HEADERS:
            continue
        if name == "content-type":
            content_type_applied = _with_charset(value)
            continue
        if re.match(r"^x-sf-cc-[a-z0-9_-]+$", name):
            forwarded["X-SF-CC-" + name[len("x-sf-cc-") :]] = value
            continue
        settable = SFCC_SETTABLE_HEADERS.get(name)
        if settable:
            forwarded[settable] = value
    return forwarded, content_type_applied


def _matches_prefix_head(prefix_raw: str, path: str) -> bool:
    if prefix_raw.startswith("regex:"):
        try:
            return bool(re.search(prefix_raw[6:], path))
        except re.error:
            return False
    return path.startswith(prefix_raw)


def _matches_prefix_patched(prefix_raw: str, path: str) -> bool:
    pathname = _strip_query(path)
    if not pathname or _has_dot_traversal(pathname):
        return False
    if prefix_raw.startswith("regex:"):
        try:
            return bool(re.search(prefix_raw[6:], pathname))
        except re.error:
            return False
    normalized = re.sub(r"/+$", "", prefix_raw) or "/"
    if normalized == "/":
        return pathname.startswith("/")
    return pathname == normalized or pathname.startswith(normalized + "/")


def simulate_sfcc_cartridge(inp: dict[str, Any]) -> dict[str, Any]:
    first = inp["firstLoadedSite"]
    active = inp["activeSite"]
    request_path = inp["requestPath"]
    cred_base = (
        active["serviceCredentialUrl"]
        if active.get("serviceCredentialUrl") is not None
        else "https://brand-prd.pages.superpilot.net"
    )

    # HEAD
    head_enabled = first.get("superpilotEnabled") is not False
    head_prefix = first.get("superpilotPathPrefix") or "/landing"
    head_suffix = first.get("superpilotSitemapSuffix") or "pages"
    head_sitemap_route = f"/sitemap-{head_suffix}.xml"
    head_matched_sitemap = head_enabled and request_path.startswith(head_sitemap_route)
    head_matched_page = head_enabled and (not head_matched_sitemap) and _matches_prefix_head(head_prefix, request_path)
    if head_matched_sitemap:
        head_upstream_url: str | None = f"{cred_base}/sitemap.xml"
    elif head_matched_page:
        head_upstream_url = f"{cred_base}{request_path}"
    else:
        head_upstream_url = None
    head_double_slash = bool(re.match(r"^https?://[^/]+//", head_upstream_url)) if head_upstream_url else False

    # PATCHED
    patched_enabled = active.get("superpilotEnabled") is not False
    patched_prefix = active.get("superpilotPathPrefix") or "/landing"
    patched_suffix = (
        active.get("superpilotSiteMapSuffix")
        or active.get("superpilotSitemapSuffix")
        or "pages"
    )
    patched_sitemap_route = f"/sitemap-{patched_suffix}.xml"
    clean_pathname = _strip_query(request_path)
    patched_matched_sitemap = patched_enabled and clean_pathname == patched_sitemap_route
    patched_matched_page = (
        patched_enabled and (not patched_matched_sitemap) and _matches_prefix_patched(patched_prefix, request_path)
    )
    normalized_cred_base = re.sub(r"/+$", "", cred_base)
    normalized_safe_path = "/" + re.sub(r"^/+", "", request_path)
    if patched_matched_sitemap:
        patched_upstream_url: str | None = f"{normalized_cred_base}/sitemap.xml"
    elif patched_matched_page:
        patched_upstream_url = f"{normalized_cred_base}{normalized_safe_path}"
    else:
        patched_upstream_url = None
    patched_double_slash = (
        bool(re.match(r"^https?://[^/]+//", patched_upstream_url)) if patched_upstream_url else False
    )

    forwarded_headers, content_type_applied = _apply_sfcc_headers(inp.get("upstreamHeaders"))

    bugs: list[str] = []
    if (
        active.get("superpilotSiteMapSuffix")
        and not first.get("superpilotSitemapSuffix")
        and head_suffix != patched_suffix
    ):
        bugs.append("SITEMAP_SUFFIX_CASE_MISMATCH")
    if first["siteId"] != active["siteId"]:
        if head_enabled != patched_enabled or head_prefix != patched_prefix or head_suffix != patched_suffix:
            bugs.append("MULTISITE_STALE_MODULE_CONFIG")
    if head_matched_page and not patched_matched_page:
        if _has_dot_traversal(clean_pathname):
            bugs.append("DOT_TRAVERSAL_FORWARDED")
        else:
            bugs.append("PREFIX_BOUNDARY_OVERMATCH")
    if head_matched_sitemap and not patched_matched_sitemap:
        bugs.append("SITEMAP_PREFIX_OVERMATCH")
    if head_double_slash and not patched_double_slash:
        bugs.append("DOUBLE_SLASH_ORIGIN_URL")

    return {
        "siteId": active["siteId"],
        "requestPath": request_path,
        "head": {
            "enabled": head_enabled,
            "pathPrefix": head_prefix,
            "sitemapSuffix": head_suffix,
            "sitemapRoutePath": head_sitemap_route,
            "matchedPageRoute": head_matched_page,
            "matchedSitemapRoute": head_matched_sitemap,
            "upstreamUrl": head_upstream_url,
            "hasDoubleSlashBug": head_double_slash,
            "forwardedHeaders": forwarded_headers,
            "contentTypeApplied": content_type_applied,
        },
        "patched": {
            "enabled": patched_enabled,
            "pathPrefix": patched_prefix,
            "sitemapSuffix": patched_suffix,
            "sitemapRoutePath": patched_sitemap_route,
            "matchedPageRoute": patched_matched_page,
            "matchedSitemapRoute": patched_matched_sitemap,
            "upstreamUrl": patched_upstream_url,
            "hasDoubleSlashBug": patched_double_slash,
            "forwardedHeaders": forwarded_headers,
            "contentTypeApplied": content_type_applied,
        },
        "bugsTriggeredInHead": sorted(bugs),
    }


# ---------------------------------------------------------------------------
# Storefront Audit, Proof Reader, Terms Stats, AEO Readiness
# (mirrors packages/engine/src/storefrontAudit.ts)
# ---------------------------------------------------------------------------


def _extract_years(text: str) -> list[int]:
    return sorted({int(m) for m in re.findall(r"\b(202[0-9])\b", text)})


def _currency_symbol_for(code: str) -> str:
    if code == "GBP":
        return "£"
    if code == "EUR":
        return "€"
    if code == "CAD":
        return "CA$"
    return "$"


def _patch_currencies(node: Any, expected_currency: str, mismatched: list[str]) -> None:
    if node is None:
        return
    if isinstance(node, list):
        for item in node:
            _patch_currencies(item, expected_currency, mismatched)
        return
    if isinstance(node, dict):
        pc = node.get("priceCurrency")
        if isinstance(pc, str) and pc != expected_currency:
            mismatched.append(pc)
            node["priceCurrency"] = expected_currency
        for key in list(node.keys()):
            _patch_currencies(node[key], expected_currency, mismatched)


def audit_storefront_snapshot(inp: dict[str, Any]) -> dict[str, Any]:
    findings: list[dict[str, Any]] = []
    passed_checks: list[str] = []

    # 1. Markdown companion delivery parity
    if inp.get("hasAlternateMarkdownLink"):
        md_ct = inp["mdCompanionContentType"]
        is_md_ct = bool(re.match(r"^text/markdown", md_ct, re.IGNORECASE))
        x_robots = inp.get("mdCompanionXRobotsTag")
        has_noindex = bool(x_robots and re.search(r"noindex", x_robots, re.IGNORECASE))
        if inp["mdCompanionStatus"] != 200:
            findings.append({
                "code": "MD_COMPANION_UNREACHABLE",
                "severity": "high",
                "category": "delivery",
                "message": f'HTML advertises rel="alternate" type="text/markdown" but .md route returned HTTP {inp["mdCompanionStatus"]}.',
                "fix": "Verify proxy prefix rules allow .md companion requests through to Superpilot origin.",
            })
        else:
            if not is_md_ct:
                findings.append({
                    "code": "MD_WRONG_CONTENT_TYPE",
                    "severity": "high",
                    "category": "delivery",
                    "message": f'Markdown companion served as "{md_ct}" instead of text/markdown; charset=utf-8.',
                    "fix": "Upgrade plugin_superpilot to >= 0.0.3 (or apply header forwarding) so Content-Type passes through.",
                })
            else:
                passed_checks.append("MD_CONTENT_TYPE_OK")

            if not has_noindex:
                findings.append({
                    "code": "MD_MISSING_NOINDEX",
                    "severity": "high",
                    "category": "delivery",
                    "message": "Markdown companion is missing X-Robots-Tag: noindex, risking duplicate-content indexation.",
                    "fix": "Forward Superpilot X-Robots-Tag header through SFCC/edge proxy (X-Robots-Tag: noindex).",
                })
            else:
                passed_checks.append("MD_NOINDEX_OK")
    else:
        findings.append({
            "code": "MD_ALTERNATE_LINK_MISSING",
            "severity": "low",
            "category": "delivery",
            "message": 'No <link rel="alternate" type="text/markdown"> tag advertised for LLM/crawler retrieval.',
            "fix": "Emit a relative .md alternate link alongside X-Robots-Tag: noindex on the companion response.",
        })

    # 2. Cacheability check
    cache_control = inp.get("cacheControl")
    if cache_control and re.search(r"no-store", cache_control, re.IGNORECASE):
        findings.append({
            "code": "PAGE_CACHE_DISABLED",
            "severity": "medium",
            "category": "delivery",
            "message": f'Landing page returned "{cache_control}" (caching disabled, forcing origin fetches per crawl).',
            "fix": "Configure superpilotCacheTime (SFCC) or stale-while-revalidate edge caching (e.g., max-age=60).",
        })
    elif cache_control:
        passed_checks.append("EDGE_CACHE_ENABLED")

    # 3. Sitemap check
    if inp["sitemapUrlCount"] == 0:
        findings.append({
            "code": "EMPTY_SUPERPILOT_SITEMAP",
            "severity": "high",
            "category": "sitemap",
            "message": f'Advertised Superpilot sitemap ({inp["sitemapUrl"]}) contains 0 <loc> entries.',
            "fix": "Publish at least one landing page into the mapped environment or verify the sitemap proxy target.",
        })
    else:
        passed_checks.append("SITEMAP_POPULATED")

    # 4. CSP Dual-Host check
    doc_hosts = inp["documentedCspHosts"]
    obs_hosts = inp["assetHostsObserved"]
    missing_csp_hosts = sorted(h for h in obs_hosts if h not in doc_hosts)
    if missing_csp_hosts:
        findings.append({
            "code": "CSP_MISSING_SUPERPILOT_ASSET_HOST",
            "severity": "medium",
            "category": "csp",
            "message": (
                f"Live page loads assets from {', '.join(missing_csp_hosts)}, "
                f"missing from documented CSP allowlist ({', '.join(doc_hosts)})."
            ),
            "fix": f"Add {' and '.join(missing_csp_hosts)} to img-src, script-src, style-src, and font-src.",
        })
    elif obs_hosts:
        passed_checks.append("CSP_HOSTS_COMPLETE")

    # 5. JSON-LD checks
    json_ld_blocks = inp["jsonLdBlocks"]
    patched_blocks = copy.deepcopy(json_ld_blocks)
    if len(json_ld_blocks) == 0:
        findings.append({
            "code": "JSONLD_MISSING",
            "severity": "high",
            "category": "jsonld",
            "message": "Page emits 0 application/ld+json blocks, weakening entity and offer grounding for AI engines.",
            "fix": "Emit validated Organization, Product/ItemList, and FAQPage JSON-LD synced to catalog metadata.",
        })
    else:
        passed_checks.append("JSONLD_PRESENT")
        types = [str(b.get("@type") if b.get("@type") is not None else "Unknown") for b in json_ld_blocks]
        has_product_or_itemlist = ("Product" in types) or ("ItemList" in types)
        if (not has_product_or_itemlist) and ("FAQPage" in types):
            findings.append({
                "code": "JSONLD_MISSING_PRODUCT_OFFER",
                "severity": "medium",
                "category": "jsonld",
                "message": "Commerce landing page emits FAQPage/Organization JSON-LD without Product or ItemList Offer schema.",
                "fix": "Add ItemList/Product JSON-LD with canonical SKU, URL, availability, and locale-matched priceCurrency.",
            })
        elif has_product_or_itemlist:
            passed_checks.append("JSONLD_PRODUCT_SCHEMA_PRESENT")

        # 5a. Locale-currency consistency
        mismatched_currencies: list[str] = []
        for block in patched_blocks:
            _patch_currencies(block, inp["expectedCurrency"], mismatched_currencies)
        if mismatched_currencies:
            unique_wrong = sorted(set(mismatched_currencies))
            sym = _currency_symbol_for(inp["expectedCurrency"])
            findings.append({
                "code": "JSONLD_CURRENCY_LOCALE_MISMATCH",
                "severity": "high",
                "category": "jsonld",
                "message": (
                    f"JSON-LD Offer emits priceCurrency {', '.join(unique_wrong)} "
                    f"({len(mismatched_currencies)} offer(s)) on a {inp['expectedCurrency']} ({sym}) storefront page."
                ),
                "fix": f"Bind Offer.priceCurrency to the storefront locale currency ({inp['expectedCurrency']}) rather than default catalog currency.",
            })
        else:
            passed_checks.append("JSONLD_CURRENCY_MATCHES_LOCALE")

        # 5b. Temporal consistency
        headline_years = _extract_years(f"{inp['pageUrl']} {inp['pageTitle']}")
        if headline_years:
            target_year = max(headline_years)
            prior_year = target_year - 1
            json_text = json.dumps(json_ld_blocks, separators=(",", ":"), ensure_ascii=False)
            prior_regex = re.compile(
                rf"(?:NYFW|Fashion Week|Black Friday|Collection|Spring|Fall|Winter|Summer)\s+{prior_year}\b",
                re.IGNORECASE,
            )
            if prior_regex.search(json_text) and str(target_year) not in json_text:
                findings.append({
                    "code": "JSONLD_TEMPORAL_CONTRADICTION",
                    "severity": "high",
                    "category": "proofreader",
                    "message": f"URL/title targets {target_year}, but JSON-LD answer references {prior_year} with zero mentions of {target_year}.",
                    "fix": f"Add a deterministic Proof Reader temporal check ensuring event years in FAQ/body match canonical URL and title ({target_year}).",
                })
                replace_re = re.compile(
                    rf"(NYFW|Fashion Week|Black Friday|Collection)\s+{prior_year}\b",
                    re.IGNORECASE,
                )
                for block in patched_blocks:
                    serialized = json.dumps(block, separators=(",", ":"), ensure_ascii=False)
                    replaced = replace_re.sub(rf"\1 {target_year}", serialized)
                    block.update(json.loads(replaced))
            else:
                passed_checks.append("JSONLD_TEMPORAL_CONSISTENT")

    # 6. Concatenated heading text check
    heading_samples = inp.get("headingTextSamples") or []
    concat_headings = [h for h in heading_samples if re.search(r"[a-z][A-Z]|,[A-Za-z]", h)]
    if concat_headings:
        findings.append({
            "code": "DOM_HEADING_CONCATENATION",
            "severity": "low",
            "category": "a11y",
            "message": f"Split <span> headings extract without whitespace for crawlers and screen readers: {' | '.join(concat_headings)}.",
            "fix": "Insert literal spaces between inline heading spans so HTML-to-text extractors keep words separated.",
        })

    all_hosts = sorted(set([*doc_hosts, *obs_hosts]))
    host_tokens = " ".join(all_hosts) if all_hosts else "assets.pages.superpilot.net assets.pages.superpilot.ai"
    recommended_csp = {
        "img-src": f"'self' data: {host_tokens}",
        "script-src": f"'self' {host_tokens}",
        "style-src": f"'self' 'unsafe-inline' {host_tokens}",
        "font-src": f"'self' {host_tokens}",
    }

    score = 100
    for f in findings:
        sev = f["severity"]
        if sev == "critical":
            score -= 30
        elif sev == "high":
            score -= 18
        elif sev == "medium":
            score -= 10
        else:
            score -= 4
    score = max(0, min(100, score))

    return {
        "id": inp["id"],
        "brand": inp["brand"],
        "pageUrl": inp["pageUrl"],
        "findings": findings,
        "passedChecks": sorted(passed_checks),
        "readinessScore": score,
        "recommendedCsp": recommended_csp,
        "patchedJsonLdBlocks": patched_blocks,
    }


def run_proof_reader_preflight(inp: dict[str, Any]) -> dict[str, Any]:
    issues: list[dict[str, Any]] = []
    title_years = _extract_years(f"{inp['slug']} {inp['title']}")
    expected_year = max(title_years) if title_years else None
    expected_sym = _currency_symbol_for(inp["localeCurrency"])

    nodes = inp["nodes"]
    rules = inp["rules"]
    catalog = inp["catalog"]

    for node in nodes:
        text = node["text"]
        lower = text.lower()

        for rule in rules:
            kind = rule["kind"]
            val = rule["value"]
            if kind == "ban_phrase" and val.lower() in lower:
                issues.append({
                    "spKey": node["spKey"],
                    "rule": f"copy/{rule['name']}",
                    "severity": "error",
                    "message": f'Contains prohibited phrase "{val}".',
                })
            elif kind == "max_words":
                limit = js_parse_int(val)
                words = len([w for w in re.split(r"\s+", text.strip()) if w])
                if limit is not None and words > limit:
                    issues.append({
                        "spKey": node["spKey"],
                        "rule": f"copy/{rule['name']}",
                        "severity": "warning",
                        "message": f"Section has {words} words, exceeding max_words={limit}.",
                    })
            elif kind == "prohibit_unverified_claim":
                if val == "free_shipping" and re.search(r"\bfree\s+(?:express\s+)?shipping\b", text, re.IGNORECASE):
                    all_verified = len(catalog) > 0 and all(c.get("verifiedFreeShipping") is True for c in catalog)
                    if not all_verified:
                        issues.append({
                            "spKey": node["spKey"],
                            "rule": f"fact/{rule['name']}",
                            "severity": "error",
                            "message": "Claims free shipping without verified free-shipping catalog metadata.",
                        })
                if val == "lifetime_warranty" and re.search(r"\blifetime\s+warranty\b", text, re.IGNORECASE):
                    issues.append({
                        "spKey": node["spKey"],
                        "rule": f"fact/{rule['name']}",
                        "severity": "error",
                        "message": "Claims lifetime warranty which is not backed by catalog warranty metadata.",
                    })

        if inp["localeCurrency"] == "GBP" and re.search(r"€\s*\d", text):
            issues.append({
                "spKey": node["spKey"],
                "rule": "fact/locale-currency",
                "severity": "error",
                "message": f"Uses € price in a GBP ({expected_sym}) locale draft.",
            })
        if inp["localeCurrency"] == "USD" and re.search(r"(?:£|€)\s*\d", text):
            issues.append({
                "spKey": node["spKey"],
                "rule": "fact/locale-currency",
                "severity": "error",
                "message": f"Uses non-USD currency symbol in a USD ({expected_sym}) locale draft.",
            })

        for item in catalog:
            if item["name"].lower() in lower:
                for m in re.finditer(r"(?:£|\$|€)\s*(\d+(?:\.\d{1,2})?)", text):
                    found = float(m.group(1))
                    if abs(found - float(item["price"])) > 0.01:
                        issues.append({
                            "spKey": node["spKey"],
                            "rule": "fact/catalog-price",
                            "severity": "error",
                            "message": (
                                f"Mentions {item['name']} with price {m.group(0)}, "
                                f"but catalog truth for SKU {item['sku']} is "
                                f"{_currency_symbol_for(item['currency'])}{fmt_js_number(item['price'])}."
                            ),
                        })

        if expected_year is not None:
            prior_year = expected_year - 1
            if re.search(rf"(?:NYFW|Fashion Week|Black Friday|Collection)\s+{prior_year}\b", text, re.IGNORECASE):
                issues.append({
                    "spKey": node["spKey"],
                    "rule": "fact/temporal-consistency",
                    "severity": "error",
                    "message": f"Node cites {prior_year} event while page slug/title targets {expected_year}.",
                })

    full_text = "\n".join(n["text"] for n in nodes).lower()
    for rule in rules:
        if rule["kind"] == "require_term" and rule["value"].lower() not in full_text:
            issues.append({
                "spKey": "metaData",
                "rule": f"copy/{rule['name']}",
                "severity": "warning",
                "message": f'Required brand term "{rule["value"]}" does not appear anywhere in the draft.',
            })

    error_count = sum(1 for i in issues if i["severity"] == "error")
    warning_count = sum(1 for i in issues if i["severity"] == "warning")

    escaped_title = inp["title"].replace('"', '\\"')
    md_lines = [
        "---",
        f'title: "{escaped_title}"',
        f'slug: "{inp["slug"]}"',
        'x_robots_tag: "noindex"',
        "---",
        "",
    ]
    for n in nodes:
        md_lines.extend([f'[{n["componentType"]}](sp-key://{n["spKey"]})', "", n["text"], ""])

    return {
        "canPublish": error_count == 0,
        "issueCount": len(issues),
        "errorCount": error_count,
        "warningCount": warning_count,
        "issues": issues,
        "markdownPreview": "\n".join(md_lines).strip(),
    }


def compute_terms_check_stats(inp: dict[str, Any]) -> dict[str, Any]:
    checks = inp["checks"]
    current_week = inp["currentWeekStart"]
    completed = [c for c in checks if c["weekStart"] < current_week]
    excluded = len(checks) - len(completed)

    engines = ["ChatGPT", "Claude", "Perplexity", "Gemini"]
    by_engine: list[dict[str, Any]] = []
    for engine in engines:
        rows = [c for c in completed if c["engine"] == engine]
        total = len(rows)
        if total == 0:
            by_engine.append({
                "engine": engine,
                "totalChecks": 0,
                "mentionRatePct": 0,
                "citationRatePct": 0,
                "retrievalRatePct": 0,
            })
        else:
            by_engine.append({
                "engine": engine,
                "totalChecks": total,
                "mentionRatePct": round1((sum(1 for r in rows if r["mentioned"]) / total) * 100),
                "citationRatePct": round1((sum(1 for r in rows if r["cited"]) / total) * 100),
                "retrievalRatePct": round1((sum(1 for r in rows if r["retrieved"]) / total) * 100),
            })

    weeks = sorted({c["weekStart"] for c in completed})
    weekly_series: list[dict[str, Any]] = []
    for week_start in weeks:
        rows = [c for c in completed if c["weekStart"] == week_start]
        total = len(rows)
        weekly_series.append({
            "weekStart": week_start,
            "totalChecks": total,
            "citationRatePct": round1((sum(1 for r in rows if r["cited"]) / total) * 100),
            "mentionRatePct": round1((sum(1 for r in rows if r["mentioned"]) / total) * 100),
        })

    return {
        "excludedInProgressChecks": excluded,
        "completedChecks": len(completed),
        "byEngine": by_engine,
        "weeklySeries": weekly_series,
    }


def score_aeo_readiness(signals: dict[str, Any]) -> dict[str, Any]:
    weights: list[tuple[str, str, dict[str, int]]] = [
        (
            "hasMarkdownCompanionNoindex",
            "Markdown companion (.md) with text/markdown + X-Robots-Tag: noindex",
            {"ChatGPT": 22, "Claude": 25, "Perplexity": 24, "Gemini": 16},
        ),
        (
            "hasLocaleMatchedProductJsonLd",
            "Locale-matched Product / ItemList Offer JSON-LD",
            {"ChatGPT": 24, "Claude": 18, "Perplexity": 20, "Gemini": 28},
        ),
        (
            "hasFaqJsonLdWithoutContradictions",
            "Fact-verified FAQPage JSON-LD with zero temporal contradictions",
            {"ChatGPT": 20, "Claude": 22, "Perplexity": 22, "Gemini": 20},
        ),
        (
            "hasPopulatedSitemapInRobots",
            "Populated Superpilot sitemap linked in robots.txt / sitemap_index.xml",
            {"ChatGPT": 16, "Claude": 15, "Perplexity": 16, "Gemini": 18},
        ),
        (
            "hasFastEdgeCaching",
            "Edge caching enabled (non-no-store Cache-Control / superpilotCacheTime)",
            {"ChatGPT": 10, "Claude": 12, "Perplexity": 10, "Gemini": 10},
        ),
        (
            "hasDualHostCspAllowlist",
            "CSP allowlists both assets.pages.superpilot.net and assets.pages.superpilot.ai",
            {"ChatGPT": 8, "Claude": 8, "Perplexity": 8, "Gemini": 8},
        ),
    ]

    engine_scores = {"ChatGPT": 0, "Claude": 0, "Perplexity": 0, "Gemini": 0}
    missing_signals: list[str] = []

    for key, label, w in weights:
        if signals.get(key):
            for eng in engine_scores:
                engine_scores[eng] += w[eng]
        else:
            missing_signals.append(label)

    overall_score = round1(
        (engine_scores["ChatGPT"] + engine_scores["Claude"] + engine_scores["Perplexity"] + engine_scores["Gemini"]) / 4
    )

    return {
        "overallScore": overall_score,
        "engineScores": engine_scores,
        "missingSignals": missing_signals,
    }


# ---------------------------------------------------------------------------
# Eval Case Runner (mirrors packages/engine/src/evalFixtures.ts)
# ---------------------------------------------------------------------------


def _get_field(obj: Any, path: str) -> Any:
    cur: Any = obj
    for part in path.split("."):
        if cur is None:
            return None
        if isinstance(cur, list):
            idx = int(part)
            cur = cur[idx] if 0 <= idx < len(cur) else None
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
    return cur


def run_eval_case(case: dict[str, Any]) -> dict[str, Any]:
    op = case["operation"]
    inp = case["input"]
    if op == "proxy_url":
        output = audit_proxy_url(inp["remotePath"], inp["origin"], bool(inp.get("hasCustomSecret")))
    elif op == "response_headers":
        output = audit_response_headers(inp)
    elif op == "hydrogen_clone":
        output = simulate_hydrogen_clone(inp)
    elif op == "runtime_parity":
        output = simulate_runtime_parity(inp)
    elif op == "sfcc_cartridge":
        output = simulate_sfcc_cartridge(inp)
    elif op == "storefront_audit":
        output = audit_storefront_snapshot(inp)
    elif op == "proof_reader":
        output = run_proof_reader_preflight(inp)
    elif op == "terms_stats":
        output = compute_terms_check_stats(inp)
    elif op == "aeo_readiness":
        output = score_aeo_readiness(inp)
    else:
        raise ValueError(f"Unsupported operation: {op}")

    actual = _get_field(output, case["expectCheck"]["field"])
    passed = canonical_json(actual) == canonical_json(case["expectCheck"]["equals"])
    canon = canonical_json(output)
    return {
        "id": case["id"],
        "suite": case["suite"],
        "title": case["title"],
        "operation": op,
        "passed": passed,
        "canonicalJson": canon,
        "output": canonicalize(output),
        "sha256": sha256_hex(canon),
    }


def main(argv: list[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")

    if len(argv) < 2:
        print("Usage: python parity_eval.py <cases.json>", file=sys.stderr)
        return 2

    with open(argv[1], "r", encoding="utf-8") as fh:
        raw = json.load(fh)

    cases = raw["cases"] if isinstance(raw, dict) and "cases" in raw else raw
    results = [run_eval_case(c) for c in cases]
    passed = sum(1 for r in results if r["passed"])
    bundle_sha256 = hash_canonical([{"id": r["id"], "sha256": r["sha256"]} for r in results])

    payload = {
        "total": len(results),
        "passed": passed,
        "bundleSha256": bundle_sha256,
        "results": results,
    }
    print(json.dumps(payload, separators=(",", ":"), ensure_ascii=False))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
