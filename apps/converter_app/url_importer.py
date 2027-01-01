from __future__ import annotations

import base64
import json
import mimetypes
import math
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

import requests
import websocket


ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from figma9 import build_font_face_css, build_font_stacks, detect_installed_font_families


CHROME_CANDIDATES = [
    shutil.which("google-chrome"),
    shutil.which("chrome"),
    shutil.which("chromium"),
    shutil.which("chromium-browser"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]

CAPTURE_SCRIPT = r"""
(() => {
  const MAX_BOXES = 1800;
  const MAX_TEXTS = 1800;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1440;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 900;
  const acceptedTags = new Set(['HTML','BODY','DIV','SECTION','ARTICLE','MAIN','HEADER','FOOTER','NAV','ASIDE','SPAN','A','BUTTON','IMG','PICTURE','SVG','UL','OL','LI','FORM','LABEL','INPUT','TEXTAREA','SELECT','H1','H2','H3','H4','H5','H6','P','STRONG','EM','SMALL','CODE','PRE','FIGURE','FIGCAPTION','IFRAME','CANVAS','I']);

  function parsePx(value) {
    const number = Number.parseFloat(value);
    return Number.isFinite(number) ? number : 0;
  }

  function round(value) {
    return Math.round((Number(value) || 0) * 1000) / 1000;
  }

  function colorValue(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function classNameValue(el) {
    if (!el) {
      return '';
    }
    if (typeof el.className === 'string') {
      return el.className;
    }
    if (el.className && typeof el.className.baseVal === 'string') {
      return el.className.baseVal;
    }
    return '';
  }

  function normalizedTextValue(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function normalizedPseudoContent(value) {
    const trimmed = String(value || '').trim();
    if (!trimmed || trimmed === 'none' || trimmed === 'normal') {
      return '';
    }
    return trimmed.replace(/^['"]|['"]$/g, '');
  }

  function shadowEntries(value) {
    if (!value || value === 'none') {
      return [];
    }
    return value.split(/,(?![^(]*\))/).map((entry) => entry.trim()).filter(Boolean).slice(0, 4);
  }

  function hiddenState(style) {
    const opacity = Number.parseFloat(style.opacity || '1');
    return {
      display: style.display || '',
      visibility: style.visibility || '',
      opacity: Number.isFinite(opacity) ? opacity : 1,
      hidden: style.display === 'none' || style.visibility === 'hidden' || (Number.isFinite(opacity) && opacity <= 0),
    };
  }

  function visibleRect(el, style) {
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    const visibility = hiddenState(style);
    if (visibility.hidden) {
      return null;
    }
    return {
      x: round(rect.left + window.scrollX),
      y: round(rect.top + window.scrollY),
      width: round(rect.width),
      height: round(rect.height),
    };
  }

  function hiddenRect(el, style) {
    const rect = el.getBoundingClientRect();
    let left = Number.isFinite(rect?.left) ? rect.left : 0;
    let top = Number.isFinite(rect?.top) ? rect.top : 0;
    let width = Number.isFinite(rect?.width) ? rect.width : 0;
    let height = Number.isFinite(rect?.height) ? rect.height : 0;
    if (width <= 0) {
      width = parsePx(style.width) || el.clientWidth || el.scrollWidth || parsePx(el.getAttribute('width')) || 1;
    }
    if (height <= 0) {
      height = parsePx(style.height) || el.clientHeight || el.scrollHeight || parsePx(el.getAttribute('height')) || 1;
    }
    if ((!Number.isFinite(left) || !Number.isFinite(top) || (left === 0 && top === 0)) && el.parentElement) {
      let current = el.parentElement;
      while (current) {
        const currentStyle = getComputedStyle(current);
        const currentRect = visibleRect(current, currentStyle);
        if (currentRect) {
          left = currentRect.x - window.scrollX;
          top = currentRect.y - window.scrollY;
          break;
        }
        current = current.parentElement;
      }
    }
    return {
      x: round(left + window.scrollX),
      y: round(top + window.scrollY),
      width: round(Math.max(width, 1)),
      height: round(Math.max(height, 1)),
    };
  }

  function backgroundImageUrl(styleValue) {
    if (!styleValue || styleValue === 'none') {
      return '';
    }
    const match = styleValue.match(/url\((['"]?)(.*?)\1\)/i);
    if (!match || !match[2]) {
      return '';
    }
    try {
      return new URL(match[2], window.location.href).toString();
    } catch (error) {
      return match[2];
    }
  }

  function isTransparentColor(value) {
    const color = colorValue(value);
    return !color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)' || color === 'rgba(0,0,0,0)';
  }

  function elementName(el, tagName) {
    return String(
      el.getAttribute('aria-label')
      || el.getAttribute('alt')
      || el.getAttribute('title')
      || el.id
      || normalizedTextValue(el.textContent).slice(0, 160)
      || tagName
    ).trim().slice(0, 160) || tagName;
  }

  function domPath(el) {
    const segments = [];
    let current = el;
    while (current && current.nodeType === Node.ELEMENT_NODE && segments.length < 12) {
      const tag = (current.tagName || '').toLowerCase();
      if (!tag) {
        break;
      }
      const parent = current.parentElement;
      let index = 1;
      if (parent) {
        let sibling = current;
        while ((sibling = sibling.previousElementSibling)) {
          if ((sibling.tagName || '').toLowerCase() === tag) {
            index += 1;
          }
        }
      }
      segments.push(`${tag}:${index}`);
      current = parent;
    }
    return segments.reverse().join('>');
  }

  function parentDomPath(el) {
    const parent = el?.parentElement;
    return parent ? domPath(parent) : '';
  }

  function pseudoSnapshot(el, pseudo) {
    const style = getComputedStyle(el, pseudo);
    return {
      content: normalizedPseudoContent(style.content),
      display: style.display || '',
      visibility: style.visibility || '',
      opacity: Number.parseFloat(style.opacity || '1') || 1,
      position: style.position || 'static',
      left: style.left || '',
      right: style.right || '',
      top: style.top || '',
      bottom: style.bottom || '',
      width: round(parsePx(style.width)),
      height: round(parsePx(style.height)),
      fontFamily: style.fontFamily || '',
      fontSize: round(parsePx(style.fontSize)),
      color: colorValue(style.color),
      backgroundColor: colorValue(style.backgroundColor),
      backgroundImage: style.backgroundImage || 'none',
      maskImage: style.maskImage || 'none',
    };
  }

  function pseudoHasPaint(pseudo) {
    if (!pseudo) {
      return false;
    }
    if (pseudo.display === 'none' || pseudo.visibility === 'hidden' || pseudo.opacity <= 0) {
      return false;
    }
    if (pseudo.content) {
      return true;
    }
    if (pseudo.backgroundImage && pseudo.backgroundImage !== 'none') {
      return true;
    }
    if (pseudo.maskImage && pseudo.maskImage !== 'none') {
      return true;
    }
    return !isTransparentColor(pseudo.backgroundColor);
  }

  function keepBox(tagName, style, bgImage, imgSrc, pseudoPaint, iconLike) {
    const background = colorValue(style.backgroundColor);
    const hasFill = background && background !== 'transparent' && background !== 'rgba(0, 0, 0, 0)' && background !== 'rgba(0,0,0,0)';
    const hasBorder = ['Top', 'Right', 'Bottom', 'Left'].some((side) => parsePx(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none');
    const hasShadow = shadowEntries(style.boxShadow).length > 0;
    const hasClip = ['hidden', 'clip'].includes((style.overflowX || style.overflow || '').toLowerCase()) || ['hidden', 'clip'].includes((style.overflowY || style.overflow || '').toLowerCase());
    const isInteractive = ['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT'].includes(tagName);
    const isEmbedded = ['IFRAME', 'CANVAS'].includes(tagName);
    return Boolean(hasFill || hasBorder || hasShadow || hasClip || bgImage || imgSrc || isInteractive || isEmbedded || pseudoPaint || iconLike || tagName === 'SVG');
  }

  function isLikelyIconNode(el, tagName, style, textContent, rect, before, after) {
    const className = classNameValue(el);
    const fontFamily = String(style.fontFamily || '');
    const iconFamily = /fontawesome|material icons|bootstrap-icons|icomoon|remixicon|heroicons|phosphor/i.test(fontFamily);
    const iconClass = /(^|\s)(fa[a-z-]*|icon[a-z0-9_-]*|ri-[a-z0-9-]+)(\s|$)/i.test(className);
    if (tagName === 'I' || tagName === 'SVG') {
      return true;
    }
    const pseudoPaint = pseudoHasPaint(before) || pseudoHasPaint(after);
    if (!(iconFamily || iconClass || pseudoPaint)) {
      return false;
    }
    return rect.width <= 96 && rect.height <= 96 && normalizedTextValue(textContent).length <= 24;
  }

  const body = document.body || document.documentElement;
  const bodyRect = body.getBoundingClientRect();
  const documentWidth = Math.max(
    document.documentElement.scrollWidth || 0,
    document.documentElement.clientWidth || 0,
    body.scrollWidth || 0,
    bodyRect.width || 0,
    viewportWidth,
  );
  const documentHeight = Math.max(
    document.documentElement.scrollHeight || 0,
    document.documentElement.clientHeight || 0,
    body.scrollHeight || 0,
    bodyRect.height || 0,
    viewportHeight,
  );

  const boxes = [];
  const imageCandidates = [];
  const seenBoxPaths = new Set();
  const boxCandidates = [document.documentElement, document.body, ...Array.from(document.querySelectorAll('*'))];
  for (const el of boxCandidates) {
    if (boxes.length >= MAX_BOXES) {
      break;
    }
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
      continue;
    }
    const tagName = el.tagName || '';
    if (!acceptedTags.has(tagName)) {
      continue;
    }
    const style = getComputedStyle(el);
    const visibility = hiddenState(style);
    const rect = visibility.hidden ? hiddenRect(el, style) : visibleRect(el, style);
    if (!rect) {
      continue;
    }
    const boxPath = domPath(el);
    if (seenBoxPaths.has(boxPath)) {
      continue;
    }
    const bgImage = backgroundImageUrl(style.backgroundImage);
    const imgSrc = tagName === 'IMG'
      ? (() => {
          const raw = el.currentSrc || el.getAttribute('src') || '';
          if (!raw) return '';
          try {
            return new URL(raw, window.location.href).toString();
          } catch (error) {
            return raw;
          }
        })()
      : '';
    const before = pseudoSnapshot(el, '::before');
    const after = pseudoSnapshot(el, '::after');
    const pseudoPaint = pseudoHasPaint(before) || pseudoHasPaint(after);
    const textContent = normalizedTextValue(el.textContent);
    const iconLike = isLikelyIconNode(el, tagName, style, textContent, rect, before, after);
    if (!keepBox(tagName, style, bgImage, imgSrc, pseudoPaint, iconLike) && !(visibility.hidden && textContent)) {
      continue;
    }
    seenBoxPaths.add(boxPath);
    boxes.push({
      tagName,
      name: elementName(el, tagName),
      domPath: boxPath,
      parentDomPath: parentDomPath(el),
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      opacity: visibility.opacity,
      display: visibility.display,
      visibility: visibility.visibility,
      isVisible: !visibility.hidden,
      backgroundColor: colorValue(style.backgroundColor),
      borderTopWidth: round(parsePx(style.borderTopWidth)),
      borderRightWidth: round(parsePx(style.borderRightWidth)),
      borderBottomWidth: round(parsePx(style.borderBottomWidth)),
      borderLeftWidth: round(parsePx(style.borderLeftWidth)),
      borderColor: colorValue(style.borderTopColor || style.borderColor),
      borderRadius: round(parsePx(style.borderRadius)),
      overflowX: style.overflowX || style.overflow || 'visible',
      overflowY: style.overflowY || style.overflow || 'visible',
      boxShadow: shadowEntries(style.boxShadow),
      backgroundImage: bgImage,
      imageUrl: imgSrc,
      imageScaleMode: style.backgroundSize === 'contain' ? 'FIT' : style.backgroundSize === '100% 100%' ? 'STRETCH' : 'FILL',
      textContent,
      isInteractive: ['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT'].includes(tagName),
      hasPseudoPaint: pseudoPaint,
      needsRasterCapture: !visibility.hidden && (['IFRAME', 'CANVAS', 'SVG'].includes(tagName) || iconLike),
    });
    if (bgImage && !bgImage.startsWith('data:')) {
      imageCandidates.push(bgImage);
    }
    if (imgSrc && !imgSrc.startsWith('data:')) {
      imageCandidates.push(imgSrc);
    }
  }

  const texts = [];
  const seenTextKeys = new Set();
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const value = normalizedTextValue(node?.nodeValue || '');
      return value ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  while (walker.nextNode() && texts.length < MAX_TEXTS) {
    const textNode = walker.currentNode;
    const parent = textNode.parentElement;
    if (!parent) {
      continue;
    }
    const parentStyle = getComputedStyle(parent);
    const parentVisibility = hiddenState(parentStyle);
    if (parentVisibility.hidden) {
      continue;
    }
    if (parent.tagName === 'I' || /fontawesome|material icons|bootstrap-icons|icomoon|remixicon|heroicons|phosphor/i.test(String(parentStyle.fontFamily || ''))) {
      continue;
    }
    const text = normalizedTextValue(textNode.nodeValue || '');
    if (!text) {
      continue;
    }
    const parentRect = parent.getBoundingClientRect();
    const parentOverflowHidden = ['hidden', 'clip'].includes((parentStyle.overflowX || parentStyle.overflow || '').toLowerCase()) || ['hidden', 'clip'].includes((parentStyle.overflowY || parentStyle.overflow || '').toLowerCase());
    if (parentOverflowHidden && (parentRect.width <= 1 || parentRect.height <= 1)) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
    if (!rects.length) {
      continue;
    }
    const minLeft = Math.min(...rects.map((rect) => rect.left));
    const minTop = Math.min(...rects.map((rect) => rect.top));
    const maxRight = Math.max(...rects.map((rect) => rect.right));
    const maxBottom = Math.max(...rects.map((rect) => rect.bottom));
    const textWidth = maxRight - minLeft;
    const textHeight = maxBottom - minTop;
    if (parentOverflowHidden) {
      if (parentRect.width > 0 && textWidth > parentRect.width * 1.75) {
        continue;
      }
      if (parentRect.height > 0 && textHeight > parentRect.height * 1.75) {
        continue;
      }
    }
    const key = [text, round(minLeft), round(minTop), round(textWidth), round(textHeight)].join('|');
    if (seenTextKeys.has(key)) {
      continue;
    }
    seenTextKeys.add(key);
    texts.push({
      text,
      domPath: domPath(parent),
      parentDomPath: parentDomPath(parent),
      x: round(minLeft + window.scrollX),
      y: round(minTop + window.scrollY),
      width: round(textWidth),
      height: round(textHeight),
      fontFamily: parentStyle.fontFamily || 'Inter',
      fontSize: round(parsePx(parentStyle.fontSize) || 16),
      fontWeight: parentStyle.fontWeight || '400',
      fontStyle: parentStyle.fontStyle || 'normal',
      lineHeight: parentStyle.lineHeight === 'normal' ? round(parsePx(parentStyle.fontSize) * 1.2 || 19.2) : round(parsePx(parentStyle.lineHeight)),
      letterSpacing: parentStyle.letterSpacing === 'normal' ? 0 : round(parsePx(parentStyle.letterSpacing)),
      color: colorValue(parentStyle.color) || 'rgba(0, 0, 0, 1)',
      textAlign: parentStyle.textAlign || 'left',
      direction: parentStyle.direction || '',
    });
  }

  return {
    url: window.location.href,
    title: document.title || window.location.hostname || 'Imported page',
    viewport: {
      width: round(viewportWidth),
      height: round(viewportHeight),
    },
    documentSize: {
      width: round(documentWidth),
      height: round(documentHeight),
    },
    boxes,
    texts,
    imageCandidates: Array.from(new Set(imageCandidates)),
  };
})()
"""


@dataclass
class UrlImportResult:
    job_dir: Path
    manifest_path: Path
    summary_path: Path
    manifest: dict[str, Any]


class CdpClient:
    def __init__(self, websocket_url: str) -> None:
        self._ws = websocket.create_connection(websocket_url, timeout=30)
        self._next_id = 0

    def close(self) -> None:
        try:
            self._ws.close()
        except Exception:
            pass

    def send(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self._next_id += 1
        self._ws.send(json.dumps({
            "id": self._next_id,
            "method": method,
            "params": params or {},
        }))
        while True:
            message = json.loads(self._ws.recv())
            if message.get("id") != self._next_id:
                continue
            if "error" in message:
                raise RuntimeError(f"CDP {method} failed: {message['error']}")
            return message.get("result", {})


def _public_url(base_url: str, relative_path: str) -> str:
    cleaned_base = base_url.rstrip("/")
    parts = [quote(part) for part in relative_path.split("/") if part]
    if not parts:
        return cleaned_base
    return f"{cleaned_base}/{'/'.join(parts)}"


def _chrome_binary() -> str:
    for candidate in CHROME_CANDIDATES:
        if candidate and Path(candidate).exists():
            return str(candidate)
    raise RuntimeError("Google Chrome or Chromium is required for URL import.")


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _wait_for_ready(port: int, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    endpoint = f"http://127.0.0.1:{port}/json/version"
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(endpoint, timeout=2):
                return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("Could not connect to headless Chrome.")


def _page_debugger_url(port: int) -> str:
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=5) as response:
        targets = json.loads(response.read().decode("utf-8"))
    for target in targets:
        if target.get("type") == "page" and target.get("webSocketDebuggerUrl"):
            return str(target["webSocketDebuggerUrl"])
    raise RuntimeError("Could not find a Chrome page target.")


def _launch_headless_chrome() -> tuple[subprocess.Popen[bytes], str]:
    chrome = _chrome_binary()
    port = _free_port()
    profile_dir = tempfile.mkdtemp(prefix="figma-url-import-")
    process = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--disable-extensions",
            "--disable-background-networking",
            "--disable-dev-shm-usage",
            "--no-first-run",
            "--no-default-browser-check",
            "--remote-allow-origins=*",
            f"--remote-debugging-port={port}",
            f"--user-data-dir={profile_dir}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        _wait_for_ready(port)
        return process, _page_debugger_url(port)
    except Exception:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=5)
        shutil.rmtree(profile_dir, ignore_errors=True)
        raise


def _shutdown_headless_chrome(process: subprocess.Popen[bytes]) -> None:
    profile_dir = None
    if isinstance(process.args, list):
        for arg in process.args:
            if isinstance(arg, str) and arg.startswith("--user-data-dir="):
                profile_dir = arg.split("=", 1)[1]
                break
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)
    if profile_dir:
        shutil.rmtree(profile_dir, ignore_errors=True)


def _capture_page(url: str) -> tuple[dict[str, Any], bytes | None]:
    process, websocket_url = _launch_headless_chrome()
    client: CdpClient | None = None
    try:
        client = CdpClient(websocket_url)
        client.send("Page.enable")
        client.send("Runtime.enable")
        client.send("Network.enable")
        client.send("Emulation.setDeviceMetricsOverride", {
            "width": 1440,
            "height": 960,
            "deviceScaleFactor": 1,
            "mobile": False,
        })
        client.send("Page.navigate", {"url": url})
        deadline = time.time() + 25
        while time.time() < deadline:
            ready = client.send("Runtime.evaluate", {
                "expression": "document.readyState",
                "returnByValue": True,
            })
            if ready.get("result", {}).get("value") == "complete":
                break
            time.sleep(0.2)
        time.sleep(1.2)
        capture = client.send("Runtime.evaluate", {
            "expression": CAPTURE_SCRIPT,
            "returnByValue": True,
            "awaitPromise": True,
        }).get("result", {}).get("value")
        if not isinstance(capture, dict):
            raise RuntimeError("Could not capture the page.")
        layout_metrics = client.send("Page.getLayoutMetrics")
        content_size = ((layout_metrics.get("cssContentSize") or {}) if isinstance(layout_metrics, dict) else {}) or {}
        clip_width = max(float(content_size.get("width") or capture.get("documentSize", {}).get("width") or capture.get("viewport", {}).get("width") or 1440), 1)
        clip_height = max(float(content_size.get("height") or capture.get("documentSize", {}).get("height") or capture.get("viewport", {}).get("height") or 960), 1)
        screenshot = client.send("Page.captureScreenshot", {
            "format": "png",
            "fromSurface": True,
            "captureBeyondViewport": True,
            "clip": {
                "x": 0,
                "y": 0,
                "width": clip_width,
                "height": clip_height,
                "scale": 1,
            },
        }).get("data")
        return capture, (base64.b64decode(screenshot) if screenshot else None)
    finally:
        if client is not None:
            client.close()
        _shutdown_headless_chrome(process)


def _sanitize_filename(value: str, fallback: str) -> str:
    cleaned = "".join(char if char.isalnum() or char in {"-", "_", "."} else "-" for char in (value or ""))
    cleaned = cleaned.strip("-.") or fallback
    return cleaned[:120]


def _guess_extension(content_type: str, url: str) -> str:
    guessed = mimetypes.guess_extension(content_type.split(";", 1)[0].strip()) if content_type else None
    if guessed:
        return guessed
    suffix = Path(urlparse(url).path).suffix
    return suffix or ".bin"


def _png_dimensions(png_bytes: bytes) -> tuple[int, int] | None:
    if len(png_bytes) < 24 or png_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    width = int.from_bytes(png_bytes[16:20], "big")
    height = int.from_bytes(png_bytes[20:24], "big")
    if width <= 0 or height <= 0:
        return None
    return width, height


def _crop_png_region(png_bytes: bytes, x: int, y: int, width: int, height: int, output_path: Path) -> bool:
    temp_input = output_path.with_suffix(".source.png")
    try:
        temp_input.write_bytes(png_bytes)
        result = subprocess.run(
            [
                "sips",
                "--cropToHeightWidth",
                str(max(height, 1)),
                str(max(width, 1)),
                "--cropOffset",
                str(max(y, 0)),
                str(max(x, 0)),
                str(temp_input),
                "--out",
                str(output_path),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        return result.returncode == 0 and output_path.exists() and output_path.stat().st_size > 0
    except Exception:
        return False
    finally:
        temp_input.unlink(missing_ok=True)


def _download_image_assets(images_dir: Path, capture: dict[str, Any]) -> tuple[dict[str, str], dict[str, str]]:
    image_map: dict[str, str] = {}
    url_to_ref: dict[str, str] = {}
    session = requests.Session()
    session.headers.update({
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    })
    for index, raw_url in enumerate(capture.get("imageCandidates") or [], start=1):
        if not isinstance(raw_url, str) or not raw_url or raw_url.startswith("data:"):
            continue
        try:
            response = session.get(raw_url, timeout=20)
            response.raise_for_status()
        except Exception:
            continue
        extension = _guess_extension(response.headers.get("content-type", ""), raw_url)
        parsed = urlparse(raw_url)
        stem = _sanitize_filename(Path(parsed.path).stem or f"image-{index}", f"image-{index}")
        filename = f"{stem}-{index}{extension}"
        (images_dir / filename).write_bytes(response.content)
        ref = f"url-image:{index}"
        image_map[ref] = f"assets/images/{filename}"
        url_to_ref[raw_url] = ref
    return image_map, url_to_ref


def _extract_raster_box_assets(
    images_dir: Path,
    capture: dict[str, Any],
    screenshot_bytes: bytes | None,
    next_index_start: int,
) -> tuple[dict[str, str], dict[str, str]]:
    image_map: dict[str, str] = {}
    box_name_to_ref: dict[str, str] = {}
    if not screenshot_bytes:
        return image_map, box_name_to_ref
    dims = _png_dimensions(screenshot_bytes)
    if not dims:
        return image_map, box_name_to_ref
    screenshot_width, screenshot_height = dims
    viewport = capture.get("viewport") or {}
    viewport_width = max(int(round(float(viewport.get("width") or screenshot_width))), 1)
    viewport_height = max(int(round(float(viewport.get("height") or screenshot_height))), 1)
    scale_x = screenshot_width / max(viewport_width, 1)
    scale_y = screenshot_height / max(viewport_height, 1)
    next_index = next_index_start
    for box in capture.get("boxes") or []:
        if not box.get("needsRasterCapture"):
            continue
        width = int(math.ceil(float(box.get("width") or 0) * scale_x))
        height = int(math.ceil(float(box.get("height") or 0) * scale_y))
        if width < 8 or height < 8:
            continue
        x = int(math.floor(float(box.get("x") or 0) * scale_x))
        y = int(math.floor(float(box.get("y") or 0) * scale_y))
        x = max(0, min(x, max(screenshot_width - 1, 0)))
        y = max(0, min(y, max(screenshot_height - 1, 0)))
        width = min(width, screenshot_width - x)
        height = min(height, screenshot_height - y)
        if width <= 0 or height <= 0:
            continue
        filename = f"raster-box-{next_index}.png"
        output_path = images_dir / filename
        if not _crop_png_region(screenshot_bytes, x, y, width, height, output_path):
            continue
        ref = f"url-image:{next_index}"
        image_map[ref] = f"assets/images/{filename}"
        dom_key = str(box.get("domPath") or box.get("name") or ref)
        box_name_to_ref[dom_key] = ref
        next_index += 1
    return image_map, box_name_to_ref


def _normalize_font_style(weight_value: str, font_style: str) -> str:
    weight = str(weight_value or "").strip().lower()
    if weight.isdigit():
        numeric = int(weight)
        if numeric >= 800:
            label = "Extra Bold"
        elif numeric >= 700:
            label = "Bold"
        elif numeric >= 600:
            label = "Semi Bold"
        elif numeric >= 500:
            label = "Medium"
        elif numeric >= 300:
            label = "Regular"
        else:
            label = "Light"
    else:
        label = weight.title() if weight else "Regular"
    if "italic" in str(font_style or "").lower():
        return f"{label} Italic"
    return label


def _box_shadow_effects(raw_shadows: list[str]) -> list[dict[str, Any]]:
    import re

    effects: list[dict[str, Any]] = []
    for raw in (raw_shadows or [])[:2]:
        if not raw or "inset" in raw.lower():
            continue
        color = "rgba(0, 0, 0, 0.15)"
        match = None
        for pattern in (r"(rgba?\([^)]+\))", r"(hsla?\([^)]+\))", r"(#[0-9a-fA-F]{3,8})"):
            match = re.search(pattern, raw)
            if match:
                break
        remaining = raw
        if match:
            color = match.group(1)
            remaining = raw.replace(match.group(1), " ")
        values: list[float] = []
        for token in remaining.replace("px", " ").split():
            try:
                values.append(float(token))
            except ValueError:
                continue
        if len(values) < 2:
            continue
        effects.append({
            "type": "DROP_SHADOW",
            "color": color,
            "offset": {"x": values[0], "y": values[1]},
            "radius": values[2] if len(values) >= 3 else 0,
            "spread": values[3] if len(values) >= 4 else 0,
            "showShadowBehindNode": True,
            "blendMode": "NORMAL",
        })
    return effects


def _is_transparent_color(value: Any) -> bool:
    color = str(value or "").strip().lower()
    return color in {"", "transparent", "rgba(0, 0, 0, 0)", "rgba(0,0,0,0)"}


def _box_has_visual_paint(item: dict[str, Any], image_ref: str | None = None) -> bool:
    if not _is_transparent_color(item.get("backgroundColor")):
      return True
    if image_ref:
      return True
    if any(float(item.get(key) or 0) > 0 for key in ("borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth")):
      return True
    if _box_shadow_effects(item.get("boxShadow") or []):
      return True
    return False


def _box_is_clip_only(item: dict[str, Any], image_ref: str | None = None) -> bool:
    overflow_x = str(item.get("overflowX") or "").lower()
    overflow_y = str(item.get("overflowY") or "").lower()
    clips = overflow_x in {"hidden", "clip"} or overflow_y in {"hidden", "clip"}
    return clips and not _box_has_visual_paint(item, image_ref=image_ref) and not bool(item.get("isInteractive"))


def _contains_rect(parent: dict[str, Any], child: dict[str, Any], tolerance: float = 0.5) -> bool:
    return (
        float(child.get("x") or 0) >= float(parent.get("x") or 0) - tolerance
        and float(child.get("y") or 0) >= float(parent.get("y") or 0) - tolerance
        and (float(child.get("x") or 0) + float(child.get("width") or 0)) <= (float(parent.get("x") or 0) + float(parent.get("width") or 0)) + tolerance
        and (float(child.get("y") or 0) + float(child.get("height") or 0)) <= (float(parent.get("y") or 0) + float(parent.get("height") or 0)) + tolerance
    )


def _round_metric(value: Any) -> float:
    return round(float(value or 0), 3)


def _nearest_box_parent_record(path: str, box_by_path: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    if not path:
        return None
    current = path
    while current:
        current = current.rsplit(">", 1)[0] if ">" in current else ""
        if not current:
            return None
        record = box_by_path.get(current)
        if record:
            return record
    return None


def _preferred_dom_parent_record(
    dom_path: str,
    parent_dom_path: str,
    box_by_path: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    direct_parent = box_by_path.get(parent_dom_path or "")
    if direct_parent:
        return direct_parent
    nearest_from_parent = _nearest_box_parent_record(parent_dom_path or "", box_by_path)
    if nearest_from_parent:
        return nearest_from_parent
    return _nearest_box_parent_record(dom_path or "", box_by_path)


def _dom_order_key(path: str, kind_priority: int, fallback_index: int) -> tuple[Any, ...]:
    parts: list[int] = []
    for segment in str(path or "").split(">"):
        if ":" not in segment:
            continue
        try:
            parts.append(int(segment.rsplit(":", 1)[1]))
        except ValueError:
            parts.append(0)
    return (*parts, kind_priority, fallback_index)


def _build_manifest(
    source_url: str,
    capture: dict[str, Any],
    image_map: dict[str, str],
    url_to_ref: dict[str, str],
    raster_box_refs: dict[str, str],
    public_base_url: str,
    thumbnail_url: str | None,
) -> dict[str, Any]:
    page_id = "url-page:1"
    document_id = "url-document:0"
    doc_width = max(float(capture.get("documentSize", {}).get("width") or capture.get("viewport", {}).get("width") or 1440), 1)
    doc_height = max(float(capture.get("documentSize", {}).get("height") or capture.get("viewport", {}).get("height") or 960), 1)
    nodes: list[dict[str, Any]] = [
        {
            "index": 0,
            "id": document_id,
            "parentId": None,
            "parentPosition": None,
            "pageId": None,
            "type": "DOCUMENT",
            "kind": "DOCUMENT",
            "name": capture.get("title") or "Imported page",
            "visible": True,
            "locked": False,
            "opacity": 1,
            "x": 0,
            "y": 0,
            "width": None,
            "height": None,
            "rotation": 0,
            "childCount": 1,
            "mask": False,
            "fills": [],
            "strokes": [],
            "effects": [],
            "strokeWeight": 0,
            "strokeAlign": "CENTER",
            "strokeJoin": "BEVEL",
            "vectorPaths": [],
            "strokeVectorPaths": [],
            "cornerRadii": {"topLeft": None, "topRight": None, "bottomRight": None, "bottomLeft": None},
            "variantProps": [],
            "componentPropDefs": [],
            "componentPropAssignments": [],
            "componentPropRefs": [],
        },
        {
            "index": 1,
            "id": page_id,
            "parentId": document_id,
            "parentPosition": "!",
            "pageId": None,
            "type": "CANVAS",
            "kind": "PAGE",
            "name": capture.get("title") or "Imported page",
            "visible": True,
            "locked": False,
            "opacity": 1,
            "x": 0,
            "y": 0,
            "width": None,
            "height": None,
            "rotation": 0,
            "childCount": 0,
            "mask": False,
            "fills": [],
            "strokes": [],
            "effects": [],
            "strokeWeight": 0,
            "strokeAlign": "CENTER",
            "strokeJoin": "BEVEL",
            "vectorPaths": [],
            "strokeVectorPaths": [],
            "cornerRadii": {"topLeft": None, "topRight": None, "bottomRight": None, "bottomLeft": None},
            "variantProps": [],
            "componentPropDefs": [],
            "componentPropAssignments": [],
            "componentPropRefs": [],
        },
    ]
    top_level_ids: list[str] = []
    next_index = 2
    node_records: list[dict[str, Any]] = []

    for order, item in enumerate(capture.get("boxes") or []):
        node_id = f"url-box:{next_index}"
        tag_name = str(item.get("tagName") or "").upper()
        fills: list[dict[str, Any]] = []
        background = str(item.get("backgroundColor") or "").strip()
        if not _is_transparent_color(background):
            fills.append({
                "type": "SOLID",
                "opacity": 1,
                "color": background,
                "blendMode": "NORMAL",
            })
        raster_ref = raster_box_refs.get(str(item.get("domPath") or item.get("name") or ""))
        image_source = item.get("imageUrl") or item.get("backgroundImage")
        image_ref = raster_ref
        if not image_ref:
            image_ref = url_to_ref.get(image_source) if isinstance(image_source, str) and image_source else None
        if image_ref:
            fills.append({
                "type": "IMAGE",
                "opacity": 1,
                "imageHash": image_ref,
                "imageRef": image_ref,
                "imageName": Path(image_map.get(image_ref, image_ref)).stem,
                "imageScaleMode": item.get("imageScaleMode") or "FILL",
                "blendMode": "NORMAL",
            })
        clip_only = _box_is_clip_only(item, image_ref=image_ref)
        top = float(item.get("borderTopWidth") or 0)
        right = float(item.get("borderRightWidth") or 0)
        bottom = float(item.get("borderBottomWidth") or 0)
        left = float(item.get("borderLeftWidth") or 0)
        stroke_weight = max(top, right, bottom, left, 0)
        strokes = [{
            "type": "SOLID",
            "opacity": 1,
            "color": str(item.get("borderColor") or "rgba(0, 0, 0, 1)"),
            "blendMode": "NORMAL",
        }] if stroke_weight > 0 else []
        radius = max(float(item.get("borderRadius") or 0), 0)
        is_frame = tag_name in {"DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "NAV", "ASIDE", "UL", "OL", "LI", "FORM", "PICTURE", "SVG"}
        node = {
            "index": next_index,
            "id": node_id,
            "parentId": page_id,
            "parentPosition": f"idx:{order:08d}",
            "pageId": page_id,
            "type": "FRAME" if (is_frame or clip_only) else "ROUNDED_RECTANGLE",
            "kind": "FRAME" if (is_frame or clip_only) else "SHAPE",
            "shapeType": None if (is_frame or clip_only) else "RECTANGLE",
            "name": str(item.get("name") or tag_name or "Box")[:160],
            "visible": bool(item.get("isVisible", True)),
            "locked": False,
            "opacity": float(item.get("opacity") or 1),
            "x": float(item.get("x") or 0),
            "y": float(item.get("y") or 0),
            "width": max(float(item.get("width") or 0), 1),
            "height": max(float(item.get("height") or 0), 1),
            "rotation": 0,
            "childCount": 0,
            "mask": False,
            "frameMaskDisabled": False,
            "clipsContent": str(item.get("overflowX") or "").lower() in {"hidden", "clip"} or str(item.get("overflowY") or "").lower() in {"hidden", "clip"},
            "fills": fills,
            "strokes": strokes,
            "effects": _box_shadow_effects(item.get("boxShadow") or []),
            "strokeWeight": stroke_weight,
            "strokeTopWeight": top if stroke_weight > 0 else None,
            "strokeRightWeight": right if stroke_weight > 0 else None,
            "strokeBottomWeight": bottom if stroke_weight > 0 else None,
            "strokeLeftWeight": left if stroke_weight > 0 else None,
            "strokeAlign": "INSIDE",
            "strokeJoin": "MITER",
            "cornerRadius": radius if radius > 0 else None,
            "cornerRadii": {
                "topLeft": radius if radius > 0 else None,
                "topRight": radius if radius > 0 else None,
                "bottomRight": radius if radius > 0 else None,
                "bottomLeft": radius if radius > 0 else None,
            },
            "vectorPaths": [],
            "strokeVectorPaths": [],
            "variantProps": [],
            "componentPropDefs": [],
            "componentPropAssignments": [],
            "componentPropRefs": [],
        }
        node_records.append({
            "kind": "box",
            "source": item,
            "node": node,
            "domPath": str(item.get("domPath") or ""),
            "parentDomPath": str(item.get("parentDomPath") or ""),
            "clipOnly": clip_only,
            "textContent": str(item.get("textContent") or ""),
            "sourceOrder": order,
        })
        next_index += 1

    for text_order, item in enumerate(capture.get("texts") or []):
        text = str(item.get("text") or "").strip()
        if not text:
            continue
        node_id = f"url-text:{next_index}"
        text_align = str(item.get("textAlign") or "left").strip().lower()
        direction = str(item.get("direction") or "").strip().lower()
        node = {
            "index": next_index,
            "id": node_id,
            "parentId": page_id,
            "parentPosition": "",
            "pageId": page_id,
            "type": "TEXT",
            "kind": "TEXT",
            "name": text[:64],
            "visible": True,
            "locked": False,
            "opacity": 1,
            "x": float(item.get("x") or 0),
            "y": float(item.get("y") or 0),
            "width": max(float(item.get("width") or 0), 1),
            "height": max(float(item.get("height") or 0), 1),
            "rotation": 0,
            "childCount": 0,
            "mask": False,
            "text": text,
            "fontFamily": str(item.get("fontFamily") or "Inter").split(",")[0].strip().strip("\"'") or "Inter",
            "fontStyle": _normalize_font_style(str(item.get("fontWeight") or "400"), str(item.get("fontStyle") or "normal")),
            "fontSize": max(float(item.get("fontSize") or 16), 1),
            "lineHeight": max(float(item.get("lineHeight") or item.get("height") or 19.2), 1),
            "lineHeightUnit": "PIXELS",
            "letterSpacing": float(item.get("letterSpacing") or 0),
            "letterSpacingUnit": "PIXELS",
            "textAlignHorizontal": {"center": "CENTER", "right": "RIGHT", "justify": "JUSTIFIED"}.get(text_align, "LEFT"),
            "textAlignVertical": "TOP",
            "paragraphDirection": "RTL" if direction == "rtl" else "LTR" if direction == "ltr" else None,
            "fills": [{
                "type": "SOLID",
                "opacity": 1,
                "color": str(item.get("color") or "rgba(0, 0, 0, 1)"),
                "blendMode": "NORMAL",
            }],
            "strokes": [],
            "effects": [],
            "strokeWeight": 0,
            "strokeAlign": "INSIDE",
            "strokeJoin": "MITER",
            "textAutoResize": "WIDTH_AND_HEIGHT",
            "vectorPaths": [],
            "strokeVectorPaths": [],
            "cornerRadii": {"topLeft": None, "topRight": None, "bottomRight": None, "bottomLeft": None},
            "variantProps": [],
            "componentPropDefs": [],
            "componentPropAssignments": [],
            "componentPropRefs": [],
        }
        node_records.append({
            "kind": "text",
            "source": item,
            "node": node,
            "domPath": str(item.get("domPath") or ""),
            "parentDomPath": str(item.get("parentDomPath") or ""),
            "sourceOrder": text_order,
        })
        next_index += 1

    box_records = [record for record in node_records if record["kind"] == "box"]
    box_by_path = {record["domPath"]: record for record in box_records if record["domPath"]}
    children_by_id: dict[str, list[str]] = {}

    for record in box_records:
        parent_record = _preferred_dom_parent_record(record["domPath"], record["parentDomPath"], box_by_path)
        if parent_record:
            record["node"]["parentId"] = parent_record["node"]["id"]
        else:
            record["node"]["parentId"] = page_id

    for record in node_records:
        if record["kind"] != "text":
            continue
        parent_record = (
            box_by_path.get(record["domPath"])
            or _preferred_dom_parent_record(record["domPath"], record["parentDomPath"], box_by_path)
        )
        if parent_record:
            record["node"]["parentId"] = parent_record["node"]["id"]
        else:
            record["node"]["parentId"] = page_id

    order_records = sorted(
        node_records,
        key=lambda record: _dom_order_key(
            record["domPath"] or record["parentDomPath"],
            0 if record["kind"] == "box" else 1,
            int(record.get("sourceOrder") or 0),
        ),
    )
    parent_offsets: dict[str, int] = {}
    for record in order_records:
        parent_id = record["node"]["parentId"] or page_id
        parent_offsets[parent_id] = parent_offsets.get(parent_id, 0) + 1
        record["node"]["parentPosition"] = f"idx:{parent_offsets[parent_id] - 1:08d}"
        children_by_id.setdefault(parent_id, []).append(record["node"]["id"])

    record_by_id = {record["node"]["id"]: record for record in node_records}
    for record in list(node_records):
        if record["kind"] != "box":
            continue
        node = record["node"]
        child_ids = children_by_id.get(node["id"], [])
        if len(child_ids) != 1:
            continue
        child_record = record_by_id.get(child_ids[0])
        if not child_record or child_record["kind"] != "text":
            continue
        if node.get("fills") or node.get("strokes") or node.get("effects"):
            continue
        parent_id = node.get("parentId") or page_id
        child_record["node"]["parentId"] = parent_id
        child_record["node"]["parentPosition"] = node.get("parentPosition") or child_record["node"].get("parentPosition") or ""
        siblings = children_by_id.get(parent_id, [])
        children_by_id[parent_id] = [child_record["node"]["id"] if value == node["id"] else value for value in siblings]
        children_by_id.pop(node["id"], None)
        node_records.remove(record)
        record_by_id.pop(node["id"], None)

    for record in node_records:
        node = record["node"]
        parent_id = node.get("parentId")
        if not isinstance(parent_id, str) or not parent_id.startswith("url-box:"):
            continue
        parent_record = record_by_id.get(parent_id)
        if not parent_record:
            continue
        node["x"] = _round_metric((node.get("x") or 0) - (parent_record["source"].get("x") or 0))
        node["y"] = _round_metric((node.get("y") or 0) - (parent_record["source"].get("y") or 0))

    for record in node_records:
        record["node"]["childCount"] = len(children_by_id.get(record["node"]["id"], []))
        nodes.append(record["node"])

    top_level_ids = children_by_id.get(page_id, [])
    nodes[1]["childCount"] = len(top_level_ids)
    pages = [{
        "id": page_id,
        "name": capture.get("title") or "Imported page",
        "nodeCount": len(top_level_ids),
        "bounds": {"x": 0, "y": 0, "w": doc_width, "h": doc_height},
        "topLevelIds": top_level_ids,
    }]
    return {
        "sourceFile": source_url,
        "sourceUrl": source_url,
        "sourceKind": "url-import",
        "pages": pages,
        "nodes": nodes,
        "imageMap": {image_ref: _public_url(public_base_url, relative_path) for image_ref, relative_path in image_map.items()},
        "stats": {
            "nodeCount": len(top_level_ids),
            "totalNodeCount": len(nodes),
            "pageCount": len(pages),
            "imageCount": len(image_map),
        },
        "meta": {
            "urlImport": {
                "title": capture.get("title"),
                "viewport": capture.get("viewport"),
            "documentSize": capture.get("documentSize"),
            "boxCount": len(capture.get("boxes") or []),
            "textCount": len(capture.get("texts") or []),
            "coordinateSpace": "local",
        },
        },
        "preview": {
            "pageId": page_id,
            "bounds": {"x": 0, "y": 0, "width": doc_width, "height": doc_height},
            "thumbnailDataUrl": thumbnail_url,
            "thumbnailUrl": thumbnail_url,
        },
        "thumbnailUrl": thumbnail_url,
        "embeddedFontFamilies": [],
        "fontStacks": build_font_stacks({}),
        "fontFaceCss": build_font_face_css([]),
        "installedFontFamilies": detect_installed_font_families(),
        "manifestVersion": 1,
        "assetsBaseUrl": _public_url(public_base_url, "assets"),
        "variables": [],
        "variableCollections": [],
    }


def import_url_to_manifest(source_url: str, job_dir: Path, public_base_url: str) -> UrlImportResult:
    assets_dir = job_dir / "assets"
    images_dir = assets_dir / "images"
    input_dir = job_dir / "input"
    summary_path = job_dir / "summary.json"
    manifest_path = job_dir / "manifest.json"
    screenshot_path = assets_dir / "thumbnail.png"

    job_dir.mkdir(parents=True, exist_ok=True)
    assets_dir.mkdir(parents=True, exist_ok=True)
    images_dir.mkdir(parents=True, exist_ok=True)
    input_dir.mkdir(parents=True, exist_ok=True)

    capture, screenshot = _capture_page(source_url)
    (input_dir / "source-url.txt").write_text(source_url, encoding="utf-8")
    thumbnail_url = None
    if screenshot:
        screenshot_path.write_bytes(screenshot)
        thumbnail_url = _public_url(public_base_url, "assets/thumbnail.png")
    image_map, url_to_ref = _download_image_assets(images_dir, capture)
    raster_image_map, raster_box_refs = _extract_raster_box_assets(
        images_dir,
        capture,
        screenshot,
        len(image_map) + 1,
    )
    image_map.update(raster_image_map)
    manifest = _build_manifest(source_url, capture, image_map, url_to_ref, raster_box_refs, public_base_url, thumbnail_url)
    summary_path.write_text(json.dumps(capture, ensure_ascii=True), encoding="utf-8")
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=True), encoding="utf-8")
    return UrlImportResult(
        job_dir=job_dir,
        manifest_path=manifest_path,
        summary_path=summary_path,
        manifest=manifest,
    )
