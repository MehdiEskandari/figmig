# Browser transport fixtures

## SVG raster image transport

`scene-document-raster-image-transport.html` compares one valid PNG directly
against the same PNG nested in an SVG loaded as an `Image`. Both outer SVGs
use object URLs; the nested image uses either a blob URL or an embedded data
URL. The original 122 × 133 Gas Station coin PNG bytes are embedded in the
fixture, so it does not require an account, conversion job, or network asset.

Serve this folder locally with `python3 -m http.server 8124 --bind 127.0.0.1 --directory scripts/fixtures` from the repository root, then open
`http://127.0.0.1:8124/scene-document-raster-image-transport.html` in the browser
being checked. Wait until `body[data-audit-complete="true"]` is present and
read the visible JSON in `#audit-result`. The data case must match at least
99% of the original PNG's opaque pixels within three RGBA levels. A failed
blob case may report an image error, a five-second load timeout, or a pixel
mismatch; a successful outer SVG load alone is not proof of intact content.

This fixture isolates browser transport. It does not load the full editor or
establish whole-document visual parity.
