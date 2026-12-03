# Proforma Desk

Create proforma invoices by manually entering details or importing a single PO from PO Generator.

## Run locally

From the repository root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r proforma-generator/requirements.txt
.venv/bin/python proforma-generator/serve.py
```

On Windows, use `.venv\Scripts\python.exe` in place of `.venv/bin/python`. Open http://127.0.0.1:8765. The server binds only to loopback and processes the uploaded documents in memory.

## Generate from a purchase order

Open **Import purchase order**. Select the PO Generator PDF, the XLSX price catalog, and the original proforma sample PDF. An optional XLSX batch summary supplies the proforma date and estimated budget for the matching PO ID.

Select **Review prices**. The tool matches product names to the catalog and multiplies each ordered quantity by the listed USD price. Unmatched or duplicate products block export. If the batch estimate differs from the computed total, confirm the difference before export.

Select **Download draft PDF** to use the details available and leave missing fields blank. For a complete invoice, enter the invoice number, dates, address, and commercial terms and select **Download invoice PDF**. Export uses the original sample PDF as its base and supports up to 15 items in the sample's existing table. New field text uses Helvetica. Keep invoice and purchasing files outside the repository.
