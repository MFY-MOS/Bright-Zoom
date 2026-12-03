"""Read a single PO, reconcile it to a price catalog, and fill the original PDF."""
from datetime import date
from decimal import Decimal, InvalidOperation
from io import BytesIO
import re

import pymupdf as pdf
from num2words import num2words
from openpyxl import load_workbook


CENT = Decimal("0.01")
FIELDS = ("number", "issued", "valid", "address", "payment", "delivery", "lead")
ITEM = re.compile(r"^(.+?)\s{2,}([\d,]+)$")


def normalize(value):
    return " ".join(str(value).split()).casefold()


def sheet_rows(content):
    book = load_workbook(BytesIO(content), read_only=True, data_only=True)
    try:
        rows = book.active.values
        headers = next(rows, ())
        return [dict(zip(headers, row)) for row in rows]
    finally:
        book.close()


def inspect_order(po, catalog, summary=None):
    with pdf.open(stream=po, filetype="pdf") as document:
        text = "\n".join(page.get_text(sort=True) for page in document)
    reference = re.search(r"^PO ID:\s*(.+)$", text, re.M)
    buyer = re.search(r"^Buyer company:\s*(.+)$", text, re.M)
    table = re.search(r"^\s*Product\s+Total units\s*$", text, re.M)
    if not (reference and buyer and table):
        raise ValueError("Upload a text-based PDF exported by PO Generator.")
    prices = {}
    for row in sheet_rows(catalog):
        if row.get("Product"):
            prices.setdefault(normalize(row["Product"]), []).append(row)
    lines = []
    for line in text[table.end():].splitlines():
        if not line.strip():
            continue
        match = ITEM.fullmatch(line.strip())
        if not match:
            raise ValueError("A PO line could not be parsed. Check the uploaded PDF.")
        name, quantity = match.groups()
        quantity = int(quantity.replace(",", ""))
        candidates = prices.get(normalize(name), [])
        item = {"name": name, "quantity": quantity}
        if len(candidates) == 1 and quantity > 0:
            row = candidates[0]
            try:
                price = Decimal(str(row.get("Sale price (USD)")))
                if not price.is_finite() or price < 0 or price != price.quantize(CENT):
                    raise InvalidOperation
                item.update(unit=str(row.get("Selling unit") or ""), price=format(price, ".2f"),
                            amount=format(price * quantity, ".2f"))
            except InvalidOperation:
                item["error"] = "Invalid USD price"
        else:
            item["error"] = "Multiple catalog matches" if candidates else "No exact catalog match"
            if quantity <= 0:
                item["error"] = "Quantity must be positive"
        lines.append(item)
    if not lines:
        raise ValueError("No line items were found in the PO.")
    po_id = reference[1].strip()
    buyer_name = buyer[1].strip()
    issued = ""
    budget = None
    if summary:
        records = [row for row in sheet_rows(summary) if str(row.get("PO ID", "")).strip() == po_id]
        if len(records) != 1 or normalize(records[0].get("Buyer Company")) != normalize(buyer_name):
            raise ValueError("The batch summary must contain one matching PO ID and buyer.")
        record = records[0]
        if record.get("Currency") != "USD":
            raise ValueError("This invoice template requires a USD batch summary entry.")
        value = record.get("Proforma Invoice Date")
        if isinstance(value, date):
            issued = value.strftime("%Y-%m-%d")
        if record.get("Estimated Purchase Budget") is not None:
            budget = format(Decimal(str(record["Estimated Purchase Budget"])), ".2f")
    total = None if any("error" in line for line in lines) else format(
        sum(Decimal(item["amount"]) for item in lines), ".2f")
    return dict(po_id=po_id, buyer=buyer_name, issued=issued, lines=lines, total=total, budget=budget)


def add_text(page, value, x, baseline, width, size=9, align=0, rows=1, color=(.192, .192, .192)):
    if not value.strip():
        return
    font = pdf.Font("helv")
    words = value.split()
    lines = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if current and font.text_length(candidate, fontsize=size) > width and rows > 1:
            lines.append(current)
            current = word
        else:
            current = candidate
    lines.append(current)
    if len(lines) > rows or any(font.text_length(line, fontsize=size) > width for line in lines):
        raise ValueError(f"Text exceeds the available space in the template: {value[:65]}")
    for offset, line in enumerate(lines):
        shift = (width - font.text_length(line, fontsize=size)) * align
        page.insert_text((x + shift, baseline + offset * (size + .4)), line,
                         fontsize=size, fontname="helv", color=color)


def fill_template(template, order, fields, *, draft=False):
    if order["total"] is None:
        raise ValueError("Resolve all price matches before generating the invoice.")
    if order["budget"] is not None and order["budget"] != order["total"] and fields.get("budget_ack") != "yes":
        raise ValueError("Confirm the difference from the estimated budget before generating.")
    fields = {name: fields.get(name, "").strip() for name in FIELDS}
    fields["issued"] = fields["issued"] or order["issued"]
    if not draft and not all(fields.values()):
        raise ValueError("Complete invoice number, both dates, buyer address, and all three terms.")
    issued = date.fromisoformat(fields["issued"]) if fields["issued"] else None
    valid = date.fromisoformat(fields["valid"]) if fields["valid"] else None
    if issued and valid and valid < issued:
        raise ValueError("Valid-until date must be on or after the invoice date.")
    address = [line.strip() for line in fields["address"].splitlines() if line.strip()]
    if len(address) > 2:
        raise ValueError("The template has room for two address lines.")
    if len(order["lines"]) > 15:
        raise ValueError("This template has room for 15 items.")
    regions = (
        (450, 187, 525, 201), (498, 203, 525, 233), (70, 286, 215, 329),
        (380, 286, 481, 323), (67, 369, 530, 398),
        (58, 624, 139, 638), (489, 613, 525, 630),
    )
    with pdf.open(stream=template, filetype="pdf") as document:
        if len(document) != 1:
            raise ValueError("Upload the original one-page proforma sample PDF.")
        page = document[0]
        if not all(page.search_for(label) for label in
                   ("PROFORMA INVOICE", "[CUSTOMER COMPANY NAME]", "[Amount in words]", "[Total]")):
            raise ValueError("This layout does not match the supported proforma sample PDF.")
        for region in regions:
            page.add_redact_annot(pdf.Rect(region), fill=False, cross_out=False)
        page.apply_redactions(images=0, graphics=0)
        add_text(page, fields["number"], 410, 197, 114, align=1)
        add_text(page, fields["issued"], 410, 213, 114, align=1)
        add_text(page, fields["valid"], 410, 229, 114, align=1)
        add_text(page, order["buyer"], 71.5, 297, 220, size=10)
        for index, line in enumerate(address):
            add_text(page, line, 71.5, 312 + index * 13, 220)
        for index, key in enumerate(("payment", "delivery", "lead")):
            add_text(page, fields[key], 380.9, 295 + index * 12.2, 145, size=8.3)
        for index, item in enumerate(order["lines"]):
            y = 378 + index * 15.4
            add_text(page, str(index + 1), 67, y, 15, size=8, align=.5)
            add_text(page, item["name"], 97.5, y - 2, 232, size=6.6, rows=2)
            add_text(page, f'{item["quantity"]:,}', 330, y, 30, size=8, align=.5)
            add_text(page, f'{Decimal(item["price"]):,.2f}', 375, y, 69, size=8, align=1)
            add_text(page, f'{Decimal(item["amount"]):,.2f}', 465, y, 63, size=8, align=1)
        total = Decimal(order["total"])
        dollars = int(total)
        cents = int((total - dollars) * 100)
        words = f"{num2words(dollars).capitalize()} US dollars and {cents:02d}/100"
        add_text(page, words, 59.5, 634, 225, size=8, rows=2)
        add_text(page, f"{total:,.2f}", 422, 625, 102, size=11, align=1, color=(1, 1, 1))
        if draft:
            document.set_metadata({**document.metadata, "title": f"Draft proforma invoice for {order['po_id']}"})
        return document.tobytes(garbage=4, deflate=True)
