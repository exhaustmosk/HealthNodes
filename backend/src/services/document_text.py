"""
HealthNode — Document text extraction
=====================================

Turn an uploaded file (PDF or image) into plain text for the smart-ingestion
pipeline.

Strategy:
  * PDF  → PyMuPDF (``fitz``) pulls embedded/selectable text. If a page has
           little or no text (a scanned PDF), that page is rasterized and run
           through Tesseract OCR.
  * Image → Pillow + Tesseract OCR.

PyMuPDF is a single ``pip install pymupdf`` (no system Poppler needed). OCR
requires the Tesseract binary to be installed on the host machine; when it is
missing we degrade gracefully and return whatever digital text we found.
"""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass

logger = logging.getLogger(__name__)

# Below this many characters on a PDF page, assume it is scanned and OCR it.
_MIN_CHARS_PER_PAGE = 24
# Render scanned pages at ~2x for better OCR accuracy.
_OCR_ZOOM = 2.0

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".gif"}
PDF_EXTS = {".pdf"}


@dataclass
class ExtractedText:
    text: str
    used_ocr: bool
    page_count: int
    char_count: int


class UnsupportedFileError(ValueError):
    """Raised when the uploaded file is neither a supported image nor a PDF."""


def _ocr_available() -> bool:
    try:
        import pytesseract  # noqa: F401
        from PIL import Image  # noqa: F401
    except ImportError:
        return False
    return True


def _ocr_image_bytes(data: bytes) -> str:
    import pytesseract
    from PIL import Image

    with Image.open(io.BytesIO(data)) as img:
        return pytesseract.image_to_string(img)


def _extract_pdf(data: bytes) -> ExtractedText:
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError(
            "PyMuPDF is required to read PDFs. Install with: pip install pymupdf"
        ) from exc

    ocr_ready = _ocr_available()
    parts: list[str] = []
    used_ocr = False

    with fitz.open(stream=data, filetype="pdf") as doc:
        page_count = doc.page_count
        for page in doc:
            page_text = (page.get_text() or "").strip()
            if len(page_text) >= _MIN_CHARS_PER_PAGE or not ocr_ready:
                parts.append(page_text)
                continue

            # Scanned / image-only page → rasterize and OCR.
            try:
                import pytesseract
                from PIL import Image

                matrix = fitz.Matrix(_OCR_ZOOM, _OCR_ZOOM)
                pix = page.get_pixmap(matrix=matrix)
                with Image.open(io.BytesIO(pix.tobytes("png"))) as img:
                    ocr_text = pytesseract.image_to_string(img).strip()
                if ocr_text:
                    used_ocr = True
                    parts.append(ocr_text)
                else:
                    parts.append(page_text)
            except Exception as exc:  # pragma: no cover - OCR runtime issues
                logger.warning("OCR failed on a PDF page: %s", exc)
                parts.append(page_text)

    text = "\n\n".join(p for p in parts if p).strip()
    return ExtractedText(
        text=text,
        used_ocr=used_ocr,
        page_count=page_count,
        char_count=len(text),
    )


def _extract_image(data: bytes) -> ExtractedText:
    if not _ocr_available():
        raise RuntimeError(
            "OCR is required to read photos but Tesseract/pytesseract is not "
            "installed. Install Tesseract-OCR and run: pip install pytesseract pillow"
        )
    try:
        text = _ocr_image_bytes(data).strip()
    except Exception as exc:
        raise RuntimeError(
            "Could not OCR the image. Ensure the Tesseract binary is installed "
            "and on your PATH."
        ) from exc
    return ExtractedText(text=text, used_ocr=True, page_count=1, char_count=len(text))


def extract_text_from_upload(
    data: bytes,
    filename: str | None = None,
    content_type: str | None = None,
) -> ExtractedText:
    """
    Extract plain text from raw file bytes.

    Detects PDF vs image from the filename extension, then the content-type, then
    a PDF magic-byte sniff as a last resort.
    """
    name = (filename or "").lower()
    ctype = (content_type or "").lower()

    is_pdf = (
        any(name.endswith(ext) for ext in PDF_EXTS)
        or "pdf" in ctype
        or data[:5] == b"%PDF-"
    )
    is_image = any(name.endswith(ext) for ext in IMAGE_EXTS) or ctype.startswith(
        "image/"
    )

    if is_pdf:
        return _extract_pdf(data)
    if is_image:
        return _extract_image(data)

    raise UnsupportedFileError(
        f"Unsupported file type (name={filename!r}, content_type={content_type!r}). "
        "Upload a PDF or an image."
    )
