import { priceLines, readCatalog, spreadsheetDate } from './browser-engine.mjs';

const invoiceHeaders = [
  'Proforma Number', 'Buyer Company', 'Invoice Date', 'Valid Until', 'Address Line 1',
  'Address Line 2', 'Payment Terms', 'Delivery Terms', 'Lead Time',
];
const itemHeaders = ['Proforma Number', 'Product', 'Quantity'];
const fieldNames = ['number', 'buyer', 'issued', 'valid', 'address1', 'address2', 'payment', 'delivery', 'lead'];
const valueText = (value) => String(value ?? '').trim();

export function makeBatchWorkbook(xlsx) {
  const instructions = [
    ['Bulk proforma invoice template'],
    ['Fill in Invoices and Line Items. Keep the worksheet names and column headers.'],
    ['Invoices', 'One row per invoice. Every field is required except Address Line 2.'],
    ['Proforma Number', 'Unique per invoice. Enter as text to keep any leading zeroes.'],
    ['Invoice Date and Valid Until', 'Use Excel dates or YYYY-MM-DD. Valid Until must be on or after Invoice Date.'],
    ['Line Items', 'One row per product. All three fields are required.'],
    ['Proforma Number', 'Copy the matching number from Invoices. Repeat it for each product on that invoice.'],
    ['Product and Quantity', 'Copy the catalog product name. Enter a positive whole number in the catalog selling unit.'],
    ['Price', 'Upload the price catalog separately. USD prices are applied per catalog selling unit.'],
    ['PDF layout', 'Upload the original proforma PDF separately. It has space for up to 15 lines per invoice.'],
  ];
  const book = xlsx.utils.book_new();
  for (const [name, content, widths] of [
    ['Instructions', instructions, [30, 105]],
    ['Invoices', [invoiceHeaders], [24, 32, 18, 18, 40, 40, 32, 32, 28]],
    ['Line Items', [itemHeaders], [24, 68, 14]],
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

export function inspectBatch(xlsx, batch, catalog) {
  const book = xlsx.read(batch, { type: 'array' });
  const invoiceRows = worksheet(xlsx, book, 'Invoices', invoiceHeaders);
  const itemRows = worksheet(xlsx, book, 'Line Items', itemHeaders);
  if (!invoiceRows.length) throw new Error('Add at least one invoice to the Invoices worksheet.');
  const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
  const invoices = new Map();
  const errors = [];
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
    if (!fields.number) continue;
    const id = fields.number.toLowerCase();
    if (invoices.has(id)) {
      errors.push(prefix + 'duplicate Proforma Number ' + fields.number + '.');
      continue;
    }
    fields.address = [fields.address1, fields.address2].filter(Boolean).join('\n');
    invoices.set(id, { fields, row, items: [] });
  }
  for (const { row, values } of itemRows) {
    const [id, name, rawQuantity] = values.map(valueText);
    const invoice = invoices.get(id.toLowerCase());
    const quantity = Number(rawQuantity);
    const prefix = 'Line Items row ' + row + ': ';
    if (!invoice) errors.push(prefix + 'enter a Proforma Number that exists on the Invoices sheet.');
    if (!name) errors.push(prefix + 'enter a Product.');
    const validQuantity = /^\d+$/.test(rawQuantity) && Number.isSafeInteger(quantity) && quantity > 0;
    if (!validQuantity) errors.push(prefix + 'Quantity must be a positive whole number.');
    if (invoice && name && validQuantity) invoice.items.push({ name, quantity, row });
  }
  const prices = readCatalog(xlsx, catalog);
  const orders = [...invoices.values()].map(({ fields, items, row }) => {
    const priced = priceLines(prices, items);
    if (!items.length || items.length > 15) errors.push('Invoices row ' + row + ': enter 1–15 line items.');
    priced.lines.forEach((line, index) => {
      if (line.error) errors.push('Line Items row ' + items[index].row + ': ' + line.error + ' for ' + line.name + '.');
    });
    return {
      fields,
      order: { po_id: fields.number, buyer: fields.buyer, issued: fields.issued, budget: null, ...priced },
    };
  });
  return { orders, errors };
}
