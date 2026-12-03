# Proforma Desk

Create proforma invoices by manually entering details or importing a single PO from PO Generator.

## Open Proforma Desk

Use the [live GitHub Pages tool](https://mfy-mos.github.io/PO-Generator/proforma-generator/). There is also a manual invoice editor on the same page.

To run it locally, start a static file server from the repository root:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory proforma-generator
```

Open http://127.0.0.1:8765. The import page downloads its document-processing libraries from jsDelivr and reads the selected documents in your browser.

## Generate from a purchase order

Open **Import purchase order**. Select the PO Generator PDF, the XLSX price catalog, and the original proforma sample PDF. An optional XLSX batch summary supplies the proforma date and estimated budget for the matching PO ID.

Select **Review prices**. The tool matches product names to the catalog and multiplies each ordered quantity by the listed USD price. Unmatched or duplicate products block export. If the batch estimate differs from the computed total, confirm the difference before export.

Select **Download draft PDF** to use the details available and leave missing fields blank. For a complete invoice, enter the invoice number, dates, address, and commercial terms and select **Download invoice PDF**. Export uses the original sample PDF as its base and supports up to 15 items in the sample's existing table. New field text uses Helvetica. Keep invoice and purchasing files outside the repository.


## Generate a batch

Open **Bulk upload** and download the Excel template. Enter one row per invoice on **Invoices** and one row per product on **Line Items**, linked by **Proforma Number**. All fields are required except **Address Line 2**. Enter dates as Excel dates or `YYYY-MM-DD`. Copy each product name from the catalog and enter quantities in its selling unit.

Upload the completed workbook, one shared price catalog, and the original proforma PDF. Select **Review batch** to check totals and resolve worksheet errors. Select **Download invoice ZIP** to export one PDF per proforma number. The PDF layout supports up to 15 line items per invoice. The browser processes all files locally.
