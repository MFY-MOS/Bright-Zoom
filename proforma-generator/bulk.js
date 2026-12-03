import { modules } from './document-tools.mjs';
import { inspectBatch } from './bulk-engine.mjs';

const form = document.querySelector('#batch');
const review = document.querySelector('#review');
const results = document.querySelector('#results');
const download = document.querySelector('#download');
const status = document.querySelector('#status');
const inputs = [...form.querySelectorAll('input')];
const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let current;

function busy(value) {
  review.disabled = value;
  download.disabled = value || !current;
  inputs.forEach((input) => { input.disabled = value; });
}

for (const input of inputs) {
  input.addEventListener('change', () => {
    current = undefined;
    results.hidden = true;
    status.textContent = '';
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  current = undefined;
  results.hidden = true;
  const [batchFile, catalogFile, templateFile] = ['batch', 'catalog', 'template']
    .map((name) => form.elements[name].files[0]);
  const poFiles = [...form.elements.orders.files];
  const selected = [batchFile, catalogFile, templateFile, ...poFiles];
  if (selected.reduce((total, file) => total + file.size, 0) > 24 * 1024 * 1024) {
    status.textContent = 'The combined file limit is 24 MB.';
    return;
  }
  busy(true);
  status.textContent = 'Checking invoices and matching products…';
  try {
    const [engine, [batch, catalog, template, ...poDocuments]] = await Promise.all([
      modules(), Promise.all(selected.map(async (file) => new Uint8Array(await file.arrayBuffer()))),
    ]);
    const purchaseOrders = poFiles.map(({ name }, index) => ({ name, bytes: poDocuments[index] }));
    const { orders, errors } = inspectBatch(engine, batch, catalog, purchaseOrders);
    const rows = orders.map(({ fields, order }) => {
      const row = document.createElement('tr');
      for (const value of [fields.number, order.po_id, order.buyer, order.lines.length,
        order.lines.length && order.total !== null ? money.format(order.total) : '—']) {
        row.insertCell().textContent = value;
      }
      row.lastElementChild.className = 'numeric';
      return row;
    });
    document.querySelector('#invoices').replaceChildren(...rows);
    document.querySelector('#errors').replaceChildren(...errors.map((message) => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    }));
    if (!errors.length) current = { orders, engine, template };
    results.hidden = false;
    status.textContent = errors.length ? 'Correct the listed workbook or PO errors, then review the batch again.'
      : orders.length + ' invoice(s) ready for PDF generation.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    busy(false);
  }
});

download.addEventListener('click', async () => {
  if (!current) return;
  busy(true);
  status.textContent = 'Generating invoice PDFs…';
  try {
    const { zipSync } = await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');
    const files = {};
    const { orders, engine, template } = current;
    for (const [index, { fields, order }] of orders.entries()) {
      status.textContent = 'Generating invoice ' + (index + 1) + ' of ' + orders.length + '…';
      const safe = fields.number.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
      const name = String(index + 1).padStart(3, '0') + '-' + safe + '.pdf';
      try {
        files[name] = await engine.fillTemplate(engine, template, order, fields, false);
      } catch (error) {
        throw new Error(fields.number + ': ' + error.message, { cause: error });
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }));
    link.download = 'Proforma Invoices.zip';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    status.textContent = 'Downloaded ' + orders.length + ' invoice(s).';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    busy(false);
  }
});
