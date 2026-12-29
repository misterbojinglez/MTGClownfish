#!/usr/bin/env python3
"""Convert the scanned English edition of *The Mustache* (Carrère,
tr. Lanie Goodman, Collier Books, 1988) into a reflowable EPUB.

The source PDF is an Internet Archive scan with a badly fragmented
OCR layer (words split across jittered baselines, drop caps as
separate spans, chapter numbers sometimes present only in the page
image).  This script therefore:

* re-clusters OCR words into visual lines by vertical overlap,
* detects chapter openings by their oversized drop-cap span,
* drops printed folio numbers, de-hyphenates line breaks and
  rebuilds paragraphs from indentation / vertical gaps,
* extracts the cover scan as the EPUB cover, and
* hand-cleans the short front/back matter (verified against the
  page images).

Usage:
    pip3 install pymupdf ebooklib pillow
    python3 convert-mustache-to-epub.py [input.pdf] [output.epub]
"""
import html
import re
import sys
from pathlib import Path

import fitz  # PyMuPDF
from ebooklib import epub

DEFAULT_PDF = "/Users/nis/.magnitude/sessions/h4wbxciclpye/blobs/ufm6xckklswo"
DEFAULT_EPUB = "The-Mustache.epub"

# PDF page (1-based) -> printed chapter number.  Chapters run 1-9
# in physical order; drop caps on these pages mark the openings.
CHAPTER_STARTS = {11: 1, 35: 2, 55: 3, 81: 4, 109: 5, 113: 6,
                  143: 7, 147: 8, 149: 9}
BODY_FIRST, BODY_LAST = 11, 156  # last body page ends the novel


def page_lines(page):
    """Rebuild visual lines from jittered OCR word boxes."""
    words = sorted(page.get_text("words"), key=lambda w: (w[1], w[0]))
    rows = []
    for w in words:
        cy = (w[1] + w[3]) / 2
        for row in rows:
            if abs(cy - row["cy"]) <= 5:
                row["words"].append(w)
                row["cy"] = sum((x[1] + x[3]) / 2 for x in row["words"]) / len(row["words"])
                break
        else:
            rows.append({"cy": cy, "words": [w]})
    rows.sort(key=lambda r: r["cy"])
    return [(round(min(w[0] for w in r["words"])),
             round(r["cy"]),
             " ".join(w[4] for w in sorted(r["words"], key=lambda w: w[0])))
            for r in rows]


def drop_cap(page):
    """First word of a chapter, set in oversized type in the body area."""
    for block in page.get_text("dict")["blocks"]:
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            for span in line["spans"]:
                if span["size"] >= 24 and span["bbox"][1] > 200:
                    return span["text"].strip(), span["bbox"]
    return None, None


def clean_body_lines(pdf, pg):
    """Return cleaned (x, y, text) body lines for a text page."""
    lines = page_lines(pdf[pg - 1])
    # Drop printed folios (bottom of page) and chapter numbers
    # printed alone near the top of a chapter opening.
    lines = [ln for ln in lines
             if not (ln[1] > 535 and re.fullmatch(r"\d+", ln[2]))
             and not (pg in CHAPTER_STARTS and ln[1] < 250 and re.fullmatch(r"\d+", ln[2]))]

    if pg == 11:
        # Decorative "W" drop cap: OCR emitted \ / Y V fragments and
        # read the W as "nat". Drop the three mangled lines and
        # restore the opening sentence by hand.
        body = lines[3:]
        if body:
            # lines[3] is the "replied, ..." line; supply only the
            # preceding half of the opening paragraph.
            body[0] = (body[0][0], body[0][1],
                       "\u201cWhat would you say if I shaved off my mustache?\u201d "
                       "Agnes, who was on the living room couch flipping through "
                       "a magazine, laughed and " + body[0][2])
        return body

    cap, _bbox = drop_cap(pdf[pg - 1])
    if cap and pg in CHAPTER_STARTS and lines:
        # The drop-cap word may sit in any of the first few clustered
        # lines (OCR sometimes splits it onto its own row, e.g. "He"
        # with the stray article "a" from the next line). Strip a
        # leading copy from each of the first three lines, merging a
        # lone leftover word back into the previous line before its
        # final word, then re-attach the cap to the first line.
        for i in range(min(3, len(lines))):
            x, y, text = lines[i]
            if text == cap:
                lines[i] = (x, y, "")
            elif text.startswith(cap + " "):
                rest = text[len(cap) + 1:]
                if len(rest.split()) == 1 and i > 0:
                    px, py, ptext = lines[i - 1]
                    words = ptext.split()
                    lines[i - 1] = (px, py, " ".join(words[:-1] + [rest, words[-1]]))
                    lines[i] = (x, y, "")
                else:
                    lines[i] = (x, y, rest)
        lines = [ln for ln in lines if ln[2]]
        if lines:
            x, y, text = lines[0]
            lines[0] = (x, y, f"{cap} {text}" if text else cap)
    # Drop OCR junk rows with no real word (e.g. the Chinese
    # calligraphy on p. 146, read as "t £ -** •").
    junk = {"\\", "/", "£", "•", "*", "-", "--", "—"}
    return [ln for ln in lines
            if any(re.search(r"[A-Za-z]{2,}", t) for t in ln[2].split() if t not in junk)]


def join_lines(lines, chapter_opening=False):
    """Join visual lines into paragraphs (indent / gap = new para)."""
    if not lines:
        return []
    xs = sorted(x for x, _, _ in lines)
    margin = xs[max(0, len(xs) // 10)]  # ~left text margin
    first_y = lines[0][1]
    paras, cur, prev_y = [], "", None
    for x, y, text in lines:
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        # Lines beside a drop cap are indented to clear it; that is
        # not a paragraph break.
        near_cap = chapter_opening and y - first_y < 50
        new_para = bool(cur) and ((x >= margin + 10 and not near_cap)
                                  or (prev_y is not None and y - prev_y >= 20))
        if new_para:
            paras.append(cur)
            cur = ""
        if cur:
            if cur.endswith("-") and not cur.endswith("--"):
                cur = cur[:-1] + text          # de-hyphenate line break
            else:
                cur += " " + text
        else:
            cur = text
        prev_y = y
    if cur:
        paras.append(cur)
    return paras


FIXES = [
    ("ckwffeur", "chauffeur"),
    ("LAmie du Jaguar", "L'ami du Jaguar"),
    ("jacket,-", "jacket,"),
    ("vinbo verde", "vinho verde"),
]


def clean_paras(paras):
    out = []
    for p in paras:
        for bad, good in FIXES:
            p = p.replace(bad, good)
        p = re.sub(r"\s+([,.;:!?])", r"\1", p)   # OCR space before punctuation
        p = re.sub(r"([,;:])(?=\w)", r"\1 ", p)  # OCR missing space after punctuation
        out.append(p)
    return out


def extract_cover(pdf):
    """Cover scan: first embedded image on page 1 (JPEG/JPX)."""
    xref = pdf[0].get_images(full=True)[0][0]
    pix = fitz.Pixmap(pdf, xref)
    if pix.n > 3:  # CMYK etc.
        pix = fitz.Pixmap(fitz.csRGB, pix)
    return pix.tobytes("jpeg")


# --- Front / back matter, hand-cleaned from the page scans. ---
TITLE_PAGE = """<h1>The Mustache</h1>
<p class="byline">EMMANUEL CARRÈRE</p>
<p>translated by Lanie Goodman</p>
<p>Collier Books<br/>Macmillan Publishing Company<br/>New York</p>"""

COPYRIGHT_PAGE = """<h1>Copyright</h1>
<p>© POL Éditeur, 1986<br/>
English-language translation copyright © 1988 by Macmillan Publishing Company, a division of Macmillan, Inc.</p>
<p>Cover illustration © 1987 by Robert Goldstrom<br/>
Cover design by Lee Wade</p>
<p>All rights reserved. No part of this book may be reproduced or transmitted in any form or by any means, electronic or mechanical, including photocopying, recording, or by any information storage and retrieval system, without permission in writing from the Publisher.</p>
<p>Collier Books<br/>Macmillan Publishing Company<br/>866 Third Avenue, New York, NY 10022<br/>Collier Macmillan Canada, Inc.</p>
<p>Library of Congress Cataloging-in-Publication Data<br/>
Carrère, Emmanuel, 1957–<br/>
The mustache<br/>
Translation of: <i>La moustache</i><br/>
I. Title<br/>
PQ2663 .A7678M6813 1988b 843′.914 87-34218<br/>
ISBN 0-02-018870-6</p>
<p>This is a work of fiction. Names, characters, places, and incidents either are the product of the author's imagination or are used fictitiously. Any resemblance to actual events or persons, living or dead, is entirely coincidental.</p>
<p>First Collier Books Edition 1988<br/>Printed in the United States of America</p>"""

DEDICATION = "<h1>Dedication</h1><p>For Caroline Kruse</p>"

EPIGRAPH = """<h1>Epigraph</h1>
<blockquote><p>“A ghostless but uncanny tale . . . gratifyingly unnerving.”</p>
<p class="attrib">— Harry Mathews</p></blockquote>"""

ABOUT = """<h1>About the Author</h1>
<p>Emmanuel Carrère is the author of two previous novels, <i>L'ami du Jaguar</i> (1983) and <i>Bravoure</i> (1984), for which he won two literary prizes, the Prix Passion (1984) and Prix de la Vocation (1985). He wrote <i>The Mustache</i> (1986) at the age of twenty-eight, and has been hailed as one of the most talented writers of his generation. He lives with his wife and daughter in Paris.</p>
<h1>About the Translator</h1>
<p>Lanie Goodman is Assistant Professor of French at Baruch College, City University of New York. She has published numerous articles on twentieth-century French authors, and is currently compiling an anthology of contemporary French writing.</p>"""

BACK_COVER = """<h1>Praise for <i>The Mustache</i></h1>
<blockquote><p>“In its wit and its strangeness, Emmanuel Carrère's new novel recalls certain works of the Russians . . . especially of Gogol. In fact, it would not be much to say that <i>The Mustache</i> belongs with <i>The Nose</i>.”</p>
<p class="attrib">— Madison Smartt Bell, author of <i>Waiting for the End of the World</i></p></blockquote>
<p>In <i>The Mustache</i> the young French writer Emmanuel Carrère reveals a brilliant work of trompe l'oeil in the tradition of Nabokov, Cocteau, and Aragon. It all begins playfully enough: “What would you say if I shaved off my mustache?” But for the hero of <i>The Mustache</i>, that simple question catapults him into a metaphysical nightmare as his wife, friends, and colleagues not only fail to notice his clean-shaven appearance but deny the existence altogether of his former mustache. Is he the victim of some bad joke? Or have they all suddenly gone mad? A harrowing novel that probes the question of identity with the cinematic suspense of a Hitchcock thriller, <i>The Mustache</i> places Emmanuel Carrère in the vanguard of contemporary French writing.</p>
<blockquote><p>“<i>The Mustache</i> is a highly sophisticated entertainment both serious and nerve-wracking, with a devastating and utterly cogent climax. Carrère's sly feat of legerdemain makes you wonder if the book is really a whodunit; and, if so, for whom the crime was done . . . If this be nouveau roman, we should be grateful.”</p>
<p class="attrib">— Paul West, author of <i>Rat Man of Paris</i></p></blockquote>
<blockquote><p>“<i>The Mustache</i> is a frightening book, and one that, like our laughter, brings us face to face with a despair beyond . . .”</p>
<p class="attrib">— Robert Kelly, author of <i>Not This Island Music</i></p></blockquote>"""

CSS = """body { font-family: Georgia, 'Times New Roman', serif; line-height: 1.5; margin: 5%; }
h1 { text-align: center; font-variant: small-caps; letter-spacing: .05em; margin: 1.2em 0 1em; }
p { text-align: justify; margin: 0 0 .9em; text-indent: 1.2em; }
p:first-of-type, h1 + p { text-indent: 0; }
.byline { text-align: center; font-size: 1.15em; letter-spacing: .12em; }
blockquote p { text-indent: 0; }
.attrib { text-align: right; }
.chapter-title { text-align: center; font-size: 1.6em; margin: 2em 0 1.5em; }
"""


def make_book(pdf_path, epub_path):
    pdf = fitz.open(pdf_path)
    book = epub.EpubBook()
    book.set_identifier("urn:isbn:9780020188705")
    book.set_title("The Mustache")
    book.set_language("en")
    book.add_author("Emmanuel Carrère")
    book.add_metadata("DC", "contributor", "Lanie Goodman")
    book.add_metadata("DC", "publisher", "Collier Books")
    book.add_metadata("DC", "date", "1988")
    book.add_metadata("DC", "type", "Text")
    book.add_metadata(None, "ISBN", "0-02-018870-6")
    book.add_metadata(None, "description",
                      "Emmanuel Carrère's novella (translated by Lanie Goodman, "
                      "Collier Books, 1988): a man shaves off his mustache and "
                      "discovers that nobody — not his wife, friends or colleagues — "
                      "will admit he ever had one. Reflowable EPUB converted from "
                      "the scanned edition; the source PDF contains only the English "
                      "translation. Some OCR errors from the scan may remain.")
    book.set_cover("cover.jpg", extract_cover(pdf))
    book.add_item(epub.EpubItem(uid="style", file_name="style/nav.css", media_type="text/css", content=CSS))

    sections = []  # (title, xhtml, file_name)
    sections.append(("Title page", TITLE_PAGE, "title.xhtml"))
    sections.append(("Copyright", COPYRIGHT_PAGE, "copyright.xhtml"))
    sections.append(("Dedication", DEDICATION, "dedication.xhtml"))
    sections.append(("Epigraph", EPIGRAPH, "epigraph.xhtml"))

    # Body, split at chapter openings.
    bounds = sorted(CHAPTER_STARTS)
    for idx, start in enumerate(bounds):
        end = bounds[idx + 1] - 1 if idx + 1 < len(bounds) else BODY_LAST
        paras = []
        for pg in range(start, end + 1):
            paras.extend(join_lines(clean_body_lines(pdf, pg),
                                    chapter_opening=(pg == start)))
        paras = clean_paras(paras)
        body = "".join(f"<p>{html.escape(p)}</p>" for p in paras)
        sections.append((f"Chapter {CHAPTER_STARTS[start]}",
                         f'<h1 class="chapter-title">{CHAPTER_STARTS[start]}</h1>{body}',
                         f"chapter-{CHAPTER_STARTS[start]}.xhtml"))
    sections.append(("About the Author and Translator", ABOUT, "about.xhtml"))
    sections.append(("Praise", BACK_COVER, "praise.xhtml"))

    toc, spine = [], []
    for title, body, fname in sections:
        chap = epub.EpubHtml(title=title, file_name=fname, lang="en")
        chap.content = f"<html><head><title>{html.escape(title)}</title></head><body>{body}</body></html>"
        chap.add_link(href="style/nav.css", rel="stylesheet", type="text/css")
        book.add_item(chap)
        toc.append(chap)
        spine.append(chap)
    book.toc = tuple(toc)
    book.spine = ["nav"] + spine
    book.add_item(epub.EpubNcx())
    book.add_item(epub.EpubNav())
    epub.write_epub(epub_path, book)
    print(f"Wrote {epub_path} ({Path(epub_path).stat().st_size/1e6:.2f} MB)")


if __name__ == "__main__":
    make_book(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_PDF,
              sys.argv[2] if len(sys.argv) > 2 else DEFAULT_EPUB)
