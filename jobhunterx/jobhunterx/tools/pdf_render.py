"""
JobHunterX — PDF primitives (xhtml2pdf) and resume layout shrink profiles.

Document templates and rendering live in jobhunterx/generation/render.py.
"""

from __future__ import annotations

import io
import re

from jobhunterx.config.logging import get_logger

log = get_logger("pdf_render")


# ---------------------------------------------------------------------------
# Type and spacing steps, roomiest first. A short resume gets the first one; a full page steps down to the last, which
# is still readable on paper. Below that, content is dropped instead (generation/render.py): nobody reads 7pt text.
# ---------------------------------------------------------------------------

def _step(body: float, mx: float, my: float, section: float, line: float) -> dict:
    return {
        "font_size_body": f"{body:g}pt", "font_size_bullet": f"{body:g}pt", "font_size_skill": f"{body:g}pt",
        "font_size_name": f"{body * 2:g}pt", "font_size_section": f"{body + 1:g}pt", "font_size_small": f"{body - 0.6:g}pt",
        "margin_x": f"{mx:g}mm", "margin_y": f"{my:g}mm", "margin_section": f"{section:g}px",
        "margin_exp": "5px", "margin_bullet": "1px", "line_height": f"{line:g}",
    }


SHRINK_PROFILES = [_step(10.5, 16, 14, 10, 1.32), _step(10, 15, 12, 8, 1.28), _step(9.5, 14, 11, 7, 1.24),
                   _step(9, 13, 10, 6, 1.2), _step(8.8, 12, 9, 5, 1.16)]


def sanitize_html_for_pdf(html: str) -> str:
    """Replace non-ASCII unicode hyphens, quotes, and space characters 
    to prevent square boxes (tofu) in standard PDF Helvetica fonts.
    """
    # Hyphens and dashes
    html = html.replace("\u2011", "-")  # Non-breaking hyphen
    html = html.replace("\u2010", "-")  # Hyphen
    html = html.replace("\u2012", "-")  # Figure dash
    html = html.replace("\u2013", "-")  # En dash
    html = html.replace("\u2014", "-")  # Em dash
    html = html.replace("\u2015", "-")  # Horizontal bar
    html = html.replace("\u2212", "-")  # Minus sign

    # Smart quotes
    html = html.replace("\u201c", '"').replace("\u201d", '"')
    html = html.replace("\u2018", "'").replace("\u2019", "'")

    # Non-breaking spaces
    html = html.replace("\xa0", " ")

    # Special bullets
    html = html.replace("\u2022", "&bull;")
    html = html.replace("\u2192", "->").replace("\u2190", "<-")

    # Anything else the built-in PDF fonts cannot draw (icons, emoji, arrows like \u2197, private-use icon-font glyphs)
    # prints as a black box: keep its plain-letter form when it has one ("\ufb01" -> "fi"), else drop it.
    return "".join(ch if _pdf_drawable(ch) else _plain(ch) for ch in html)


def _pdf_drawable(ch: str) -> bool:
    if ch < "\x80":
        return True
    try:
        ch.encode("cp1252")
        return True
    except UnicodeEncodeError:
        return False


def _plain(ch: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFKD", ch) if _pdf_drawable(c) and not unicodedata.combining(c))


def _html_to_pdf(html: str) -> tuple[bytes, int]:
    """Convert HTML to PDF bytes using xhtml2pdf.

    Returns (pdf_bytes, page_count).
    """
    from xhtml2pdf import pisa

    # Clean unicode symbols that crash default Helvetica
    html = sanitize_html_for_pdf(html)

    buffer = io.BytesIO()
    pisa_status = pisa.CreatePDF(html, dest=buffer)

    if pisa_status.err:
        log.error("xhtml2pdf_error", error_count=pisa_status.err)

    pdf_bytes = buffer.getvalue()
    page_count = len(re.findall(rb"/Type\s*/Page(?!s)", pdf_bytes))
    return pdf_bytes, max(page_count, 1)
