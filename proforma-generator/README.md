# Proforma Desk

Create proforma invoices with a live preview in your browser.

## Run locally

From the repository root on the `proforma-generator` branch, run:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory proforma-generator
```

Open http://127.0.0.1:8765 in your browser. The app has no install step or network dependencies. Drafts are stored in your browser.

Enter invoice details manually or use **Load sample** to try it. Select **Print / Save PDF** when the invoice is ready.

The current version uses a built-in invoice layout and manual entry. The custom invoice template and purchase order and price list imports are pending.
