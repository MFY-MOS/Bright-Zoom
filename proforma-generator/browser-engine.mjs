const normalize = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const money = (cents) => (cents / 100).toFixed(2);
const displayMoney = (value) => Number(value).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function readCents(value) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) return null;
  const [whole, fraction = ''] = String(value).split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

function workbookRows(xlsx, bytes) {
  const book = xlsx.read(bytes, { type: 'array' });
  return {
    rows: xlsx.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]),
    date1904: Boolean(book.Workbook?.WBProps?.date1904),
  };
}

export function spreadsheetDate(xlsx, date, date1904) {
  const decoded = typeof date === 'number' ? xlsx.SSF.parse_date_code(date, { date1904 }) : null;
  const value = decoded
    ? [decoded.y, decoded.m, decoded.d].map((part) => String(part).padStart(2, '0')).join('-')
    : String(date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? value : '';
}

export function readCatalog(xlsx, bytes) {
  const prices = new Map();
  for (const row of workbookRows(xlsx, bytes).rows) {
    if (!row.Product) continue;
    const key = normalize(row.Product);
    if (!prices.has(key)) prices.set(key, []);
    prices.get(key).push(row);
  }
  return prices;
}

export function priceLines(prices, items) {
  let totalCents = 0;
  const lines = items.map(({ name, quantity }) => {
    const matches = prices.get(normalize(name)) || [];
    if (matches.length !== 1) {
      return { name, quantity, error: matches.length ? 'Multiple catalog matches' : 'No exact catalog match' };
    }
    const price = readCents(matches[0]['Sale price (USD)']);
    const amount = price * quantity;
    if (price === null || !Number.isSafeInteger(amount) || !Number.isSafeInteger(totalCents + amount)) {
      return { name, quantity, error: 'Invalid USD price or line amount' };
    }
    totalCents += amount;
    return { name, quantity, unit: matches[0]['Selling unit'] || '', price: money(price), amount: money(amount) };
  });
  return { lines, total: lines.some((line) => line.error) ? null : money(totalCents) };
}

export function readPurchaseOrder(mupdf, po) {
  const doc = mupdf.Document.openDocument(po, 'application/pdf');
  const rows = [];
  try {
    for (let i = 0; i < doc.countPages(); i++) {
      const page = doc.loadPage(i);
      const text = page.toStructuredText();
      const blocks = JSON.parse(text.asJSON()).blocks;
      rows.push(...blocks.flatMap((block) => block.lines || []).sort((a, b) => a.y - b.y || a.x - b.x));
      text.destroy();
      page.destroy();
    }
  } finally {
    doc.destroy();
  }

  const reference = rows.find((row) => row.text.startsWith('PO ID:'));
  const company = rows.find((row) => row.text.startsWith('Buyer company:'));
  const header = rows.findIndex((row) => row.text.trim() === 'Total units');
  if (!reference || !company || header < 1 || rows[header - 1].text.trim() !== 'Product') {
    throw new Error('Upload a text-based PDF exported by PO Generator.');
  }
  const po_id = reference.text.slice('PO ID:'.length).trim();
  const buyer = company.text.slice('Buyer company:'.length).trim();
  const items = rows.slice(header + 1).filter(({ text }) => text.trim() && !['Product', 'Total units'].includes(text.trim()));
  const lines = [];
  let description = [];
  let totalCents = 0;
  for (const { text } of items) {
    const value = text.trim();
    if (!/^\d[\d,]*$/.test(value)) {
      description.push(value);
      continue;
    }
    const name = description.join(' ');
    const quantity = Number(value.replaceAll(',', ''));
    if (!name || !Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new Error('A purchase order line could not be read.');
    }
    description = [];
    lines.push({ name, quantity });
  }
  if (!lines.length || description.length) throw new Error('The purchase order table could not be read.');
  if (!po_id || !buyer) throw new Error('The PDF must contain a PO ID and buyer company.');
  return { po_id, buyer, lines };
}

export function inspectOrder({ mupdf, xlsx }, po, catalog, summary) {
  const { po_id, buyer, lines } = readPurchaseOrder(mupdf, po);
  const priced = priceLines(readCatalog(xlsx, catalog), lines);
  let budget = null;
  let issued = '';
  if (summary) {
    const { rows: summaryRows, date1904 } = workbookRows(xlsx, summary);
    const matches = summaryRows.filter((row) => String(row['PO ID']).trim() === po_id);
    if (matches.length !== 1 || normalize(matches[0]['Buyer Company']) !== normalize(buyer)) {
      throw new Error('The batch summary must contain one matching PO ID and buyer.');
    }
    if (matches[0].Currency !== 'USD') throw new Error('This template requires a USD batch summary entry.');
    const date = matches[0]['Proforma Invoice Date'];
    issued = spreadsheetDate(xlsx, date, date1904);
    const estimate = readCents(matches[0]['Estimated Purchase Budget']);
    if (estimate !== null) budget = money(estimate);
  }
  return { po_id, buyer, issued, budget, ...priced };
}

const small = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function wholeWords(n) {
  if (n < 20) return small[n];
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? '-' + small[n % 10] : '');
  const scales = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1000, 'thousand'], [100, 'hundred']];
  const [scale, word] = scales.find(([value]) => n >= value);
  const rest = n % scale;
  return wholeWords(Math.floor(n / scale)) + ' ' + word + (rest ? ' ' + wholeWords(rest) : '');
}

const placeholders = [
  [450, 187, 525, 201], [498, 203, 525, 233], [70, 286, 215, 329],
  [380, 286, 481, 323], [67, 369, 530, 398], [58, 624, 139, 638], [489, 613, 525, 630],
];

export async function fillTemplate({ mupdf, pdfLib }, template, order, values, draft) {
  if (order.total === null) throw new Error('Resolve the price matches before exporting.');
  if (order.budget !== null && order.budget !== order.total && values.budget_ack !== 'yes') {
    throw new Error('Confirm the difference from the estimated budget before exporting.');
  }
  const fields = Object.fromEntries(['number', 'issued', 'valid', 'address', 'payment', 'delivery', 'lead']
    .map((key) => [key, String(values[key] || '').trim()]));
  fields.issued ||= order.issued;
  if (!draft && !Object.values(fields).every(Boolean)) throw new Error('Complete the invoice details before exporting.');
  if (fields.issued && fields.valid && fields.valid < fields.issued) throw new Error('Valid-until date must be on or after the invoice date.');
  const address = fields.address.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (address.length > 2) throw new Error('Use up to two address lines.');
  if (order.lines.length > 15) throw new Error('The template has room for 15 items.');

  const source = mupdf.Document.openDocument(template, 'application/pdf');
  let cleaned;
  try {
    if (source.countPages() !== 1) throw new Error('Upload the original one-page sample PDF.');
    const page = source.loadPage(0);
    try {
      const content = page.toStructuredText();
      const text = content.asText();
      content.destroy();
      const [x0, y0, x1, y1] = page.getBounds();
      if (x0 !== 0 || y0 !== 0 || Math.abs(x1 - 595.28) > 1 || Math.abs(y1 - 841.89) > 1 ||
          !['PROFORMA INVOICE', '[CUSTOMER COMPANY NAME]', '[Total]'].every((label) => text.includes(label))) {
        throw new Error('This PDF does not match the supported proforma sample.');
      }
      for (const rect of placeholders) {
        const annotation = page.createAnnotation('Redact');
        annotation.setRect(rect);
        annotation.update();
        annotation.destroy();
      }
      page.applyRedactions(false, 0, 0, 0);
      const buffer = source.saveToBuffer('garbage=4,compress');
      cleaned = new Uint8Array(buffer.asUint8Array());
      buffer.destroy();
    } finally {
      page.destroy();
    }
  } finally {
    source.destroy();
  }

  const pdf = await pdfLib.PDFDocument.load(cleaned, { updateMetadata: false });
  if (draft) pdf.setTitle('Draft proforma invoice for ' + order.po_id);
  const [page] = pdf.getPages();
  const font = await pdf.embedFont(pdfLib.StandardFonts.Helvetica);
  const dark = pdfLib.rgb(.192, .192, .192);
  function text(value, x, baseline, width, size = 9, align = 0, rows = 1, color = dark) {
    if (!value.trim()) return;
    const lines = [];
    let current = '';
    const length = (line) => font.widthOfTextAtSize(line, size);
    for (const word of value.trim().split(/\s+/)) {
      const candidate = (current + ' ' + word).trim();
      if (current && rows > 1 && length(candidate) > width) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    lines.push(current);
    if (lines.length > rows || lines.some((line) => length(line) > width)) {
      throw new Error('Text exceeds the template space: ' + value.slice(0, 65));
    }
    lines.forEach((line, index) => page.drawText(line, {
      x: x + (width - length(line)) * align,
      y: page.getHeight() - baseline - index * (size + .4), size, font, color,
    }));
  }
  text(fields.number, 410, 197, 114, 9, 1);
  text(fields.issued, 410, 213, 114, 9, 1);
  text(fields.valid, 410, 229, 114, 9, 1);
  text(order.buyer, 71.5, 297, 220, 10);
  address.forEach((line, index) => text(line, 71.5, 312 + index * 13, 220));
  ['payment', 'delivery', 'lead'].forEach((key, index) => text(fields[key], 380.9, 295 + index * 12.2, 145, 8.3));
  order.lines.forEach((item, index) => {
    const y = 378 + index * 15.4;
    text(String(index + 1), 67, y, 15, 8, .5);
    text(item.name, 97.5, y - 2, 232, 6.6, 0, 2);
    text(item.quantity.toLocaleString('en-US'), 330, y, 30, 8, .5);
    text(displayMoney(item.price), 375, y, 69, 8, 1);
    text(displayMoney(item.amount), 465, y, 63, 8, 1);
  });
  const [dollars, cents] = order.total.split('.');
  const words = wholeWords(Number(dollars));
  text(words[0].toUpperCase() + words.slice(1) + ' US dollars and ' + cents + '/100', 59.5, 634, 225, 8, 0, 2);
  text(displayMoney(order.total), 422, 625, 102, 11, 1, 1, pdfLib.rgb(1, 1, 1));
  return pdf.save();
}
