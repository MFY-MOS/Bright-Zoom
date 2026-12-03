import { priceLines, readCatalog, readPurchaseOrder, spreadsheetDate } from './browser-engine.mjs';

const invoiceHeaders = [
  'Proforma Number', 'PO ID', 'Invoice Date', 'Valid Until', 'Address Line 1',
  'Address Line 2', 'Payment Terms', 'Delivery Terms', 'Lead Time',
];
const fieldNames = ['number', 'poId', 'issued', 'valid', 'address1', 'address2', 'payment', 'delivery', 'lead'];
const valueText = (value) => String(value ?? '').trim();

export function makeBatchWorkbook(xlsx) {
  const instructions = [
    ['Bulk proforma invoice template'],
    ['Fill in Invoices and keep the worksheet name and column headers.'],
    ['Invoices', 'One row per invoice. Every field is required except Address Line 2.'],
    ['Proforma Number', 'Unique per invoice. Enter as text to keep any leading zeroes.'],
    ['PO ID', 'Copy the PO ID from inside the matching purchase order PDF. Use each PO ID once.'],
    ['Invoice Date and Valid Until', 'Use Excel dates or YYYY-MM-DD. Valid Until must be on or after Invoice Date.'],
    ['Purchase orders', 'Upload the PO PDFs separately. Buyer, products, and quantities come from the PDFs.'],
    ['Price', 'Upload the price catalog separately. USD prices are applied per catalog selling unit.'],
    ['PDF layout', 'Upload the original proforma PDF separately. It has space for up to 15 lines per invoice.'],
  ];
  const book = xlsx.utils.book_new();
  for (const [name, content, widths] of [
    ['Instructions', instructions, [30, 105]],
    ['Invoices', [invoiceHeaders], [24, 32, 18, 18, 40, 40, 32, 32, 28]],
  ]) {
    const sheet = xlsx.utils.aoa_to_sheet(content);
    sheet['!cols'] = widths.map((wch) => ({ wch }));
    xlsx.utils.book_append_sheet(book, sheet, name);
  }
  return book;
}

function worksheet(xlsx, book, name, columns) {
  const sheet = book.Sheets[name];
  if (!sheet) throw new Error('Missing worksheet: ' + name);
  const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: true });
  const headers = (rows.shift() || []).map(valueText);
  for (const column of columns) {
    if (headers.filter((value) => value === column).length !== 1) {
      throw new Error(name + ' must contain one column named ' + column + '.');
    }
  }
  return rows.map((row, index) => ({
    row: index + 2,
    values: columns.map((column) => row[headers.indexOf(column)]),
  })).filter(({ values }) => values.some(valueText));
}

export function inspectBatch({ xlsx, mupdf }, batch, catalog, purchaseOrders) {
  const book = xlsx.read(batch, { type: 'array' });
  const invoiceRows = worksheet(xlsx, book, 'Invoices', invoiceHeaders);
  if (!invoiceRows.length) throw new Error('Add at least one invoice to the Invoices worksheet.');
  const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
  const numbers = new Set();
  const referenced = new Set();
  const uploaded = new Map();
  const errors = [];
  for (const { name, bytes } of purchaseOrders) {
    try {
      const order = readPurchaseOrder(mupdf, bytes);
      const id = order.po_id.toUpperCase();
      if (uploaded.has(id)) {
        errors.push(name + ': duplicate uploaded PO ID ' + order.po_id + '.');
      } else {
        uploaded.set(id, { name, order });
      }
    } catch (error) {
      errors.push(name + ': ' + error.message);
    }
  }
  const prices = readCatalog(xlsx, catalog);
  const orders = [];
  for (const { row, values } of invoiceRows) {
    const fields = Object.fromEntries(fieldNames.map((key, index) => [key, valueText(values[index])]));
    fields.issued = spreadsheetDate(xlsx, values[2], date1904);
    fields.valid = spreadsheetDate(xlsx, values[3], date1904);
    const prefix = 'Invoices row ' + row + ': ';
    const missing = fieldNames.flatMap((key, index) =>
      key !== 'address2' && !fields[key] ? [invoiceHeaders[index]] : []);
    if (missing.length) errors.push(prefix + 'missing or invalid ' + missing.join(', ') + '.');
    if (fields.issued && fields.valid && fields.valid < fields.issued) {
      errors.push(prefix + 'Valid Until is earlier than Invoice Date.');
    }
    if ([fields.address1, fields.address2].some((value) => /[\r\n]/.test(value))) {
      errors.push(prefix + 'enter each address line in its own cell.');
    }
    const number = fields.number.toLowerCase();
    if (number && numbers.has(number)) {
      errors.push(prefix + 'duplicate Proforma Number ' + fields.number + '.');
    }
    numbers.add(number);
    if (!fields.poId) continue;
    const poId = fields.poId.toUpperCase();
    if (referenced.has(poId)) {
      errors.push(prefix + 'duplicate PO ID ' + fields.poId + '.');
      continue;
    }
    referenced.add(poId);
    const match = uploaded.get(poId);
    if (!match) {
      errors.push(prefix + 'no uploaded purchase order has PO ID ' + fields.poId + '.');
      continue;
    }
    fields.address = [fields.address1, fields.address2].filter(Boolean).join('\n');
    const { order } = match;
    const priced = priceLines(prices, order.lines);
    if (order.lines.length > 15) errors.push(prefix + 'the template supports up to 15 line items per PO.');
    for (const line of priced.lines) {
      if (line.error) errors.push(prefix + order.po_id + ': ' + line.error + ' for ' + line.name + '.');
    }
    orders.push({ fields, order: {
      po_id: order.po_id, buyer: order.buyer, issued: fields.issued, budget: null, ...priced,
    } });
  }
  for (const [id, { name, order }] of uploaded) {
    if (!referenced.has(id)) errors.push(name + ': PO ID ' + order.po_id + ' is missing from the workbook.');
  }
  return { orders, errors };
}
