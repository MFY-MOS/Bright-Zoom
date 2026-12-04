# PO Generator

Generate single or batch purchase order drafts from an Excel or CSV price list. Upload a price list or enable Remember price list in this browser to reuse it after refresh. The app processes and stores the price list locally in the browser.

Download drafts as CSV, Excel, or PDF, or choose which formats to include in the batch ZIP.

Enter the buyer company to generate a PO ID. Each new company starts at a random five-digit number and increments by one in the current browser profile. Each company gets a short code and a stable PO ID pattern. Filenames combine the buyer company name and PO ID. The batch ZIP includes an internal Excel summary with the filenames.

Supplier price estimates are used for matching. PO drafts exported for suppliers contain items and quantities without monetary values.

The importer detects common price-list headers. Use Price list column mapping to choose the worksheet, header row, price columns, currency, or pricing unit manually.

The PO Numbering Register can be downloaded as an Excel record of the company patterns and sequence numbers saved in the current browser.

Batch input columns can be reordered. A Purchase Order Creation Date header supplies the date in each export and in date-based IDs. A date is required for each draft. The generator flags missing or invalid dates.

PDF drafts list only products and total units. The batch ZIP contains a copy of the uploaded workbook with PO ID and PO Filename appended to the matching worksheet. XLSX inputs retain their original workbook formatting. Legacy XLS inputs are converted to XLSX.

Small POs require 7–12 products at 5–15% per line. Medium POs start at USD 10,000 or HKD 80,000 and require 12–20 products at 3–15% per line. Large POs start at USD 50,000 or HKD 400,000 and require 20–30 products at 2–10% per line. PDF drafts can span up to two pages.
