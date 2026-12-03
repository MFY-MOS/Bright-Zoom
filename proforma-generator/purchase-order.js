'use strict';

const byId = (id) => document.getElementById(id);
const form = byId('upload');
const details = byId('details');
const result = byId('result');
const status = byId('status');
const review = byId('review');
const generate = byId('generate');
const draft = byId('draft');
const budget = byId('confirm-budget');
const amount = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let dependencies;
let current;

async function modules() {
  dependencies ||= Promise.all([
    import('https://cdn.jsdelivr.net/npm/mupdf@1.28.6/dist/mupdf.js'),
    import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs'),
    import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm'),
    import('./browser-engine.mjs'),
  ]).then(([mupdf, xlsx, pdfLib, engine]) => ({ mupdf, xlsx, pdfLib, ...engine }))
    .catch((error) => {
      dependencies = undefined;
      throw new Error('Could not load the document tools. Check your internet connection and retry.', { cause: error });
    });
  return dependencies;
}

async function readFiles() {
  const names = ['order', 'catalog', 'template', 'summary'];
  const files = names.map((name) => form.elements[name].files[0]);
  if (files.reduce((size, file) => size + (file?.size || 0), 0) > 24 * 1024 * 1024) {
    throw new Error('The combined document limit is 24 MB.');
  }
  return Promise.all(files.map(async (file) => file && new Uint8Array(await file.arrayBuffer())));
}

for (const input of form.querySelectorAll('[type=file]')) {
  input.addEventListener('change', () => {
    current = undefined;
    result.hidden = true;
    details.disabled = true;
    status.textContent = '';
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  for (const input of form.querySelectorAll('[type=file]')) {
    if (!input.reportValidity()) return;
  }
  review.disabled = true;
  result.hidden = true;
  details.disabled = true;
  const inputs = [...form.querySelectorAll('[type=file]')];
  inputs.forEach((input) => { input.disabled = true; });
  status.textContent = 'Matching the purchase order to the price catalog…';
  try {
    const [engine, [po, catalog, template, summary]] = await Promise.all([modules(), readFiles()]);
    const order = engine.inspectOrder(engine, po, catalog, summary);
    current = { engine, order, template };
    byId('buyer').textContent = order.buyer;
    byId('reference').textContent = order.po_id;
    const rows = order.lines.map((item) => {
      const row = document.createElement('tr');
      for (const [index, value] of [item.name, item.unit || '—', item.quantity,
        item.error || amount.format(item.price), item.error ? '—' : amount.format(item.amount)].entries()) {
        const cell = row.insertCell();
        if (index > 1) cell.className = 'numeric';
        cell.textContent = value;
      }
      return row;
    });
    byId('lines').replaceChildren(...rows);
    const mismatch = order.total !== null && order.budget !== null && order.budget !== order.total;
    budget.style.display = mismatch ? 'flex' : 'none';
    budget.hidden = !mismatch;
    budget.querySelector('input').checked = false;
    byId('total').textContent = order.total === null ? 'Resolve the price matches before export.' :
      'Total USD ' + amount.format(order.total) + (order.budget === null ? '' :
        ' · Batch estimate USD ' + amount.format(order.budget));
    form.elements.issued.value = order.issued;
    result.hidden = false;
    details.disabled = order.total === null;
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    inputs.forEach((input) => { input.disabled = false; });
    review.disabled = false;
  }
});

async function downloadPDF(isDraft) {
  if (!current || (!isDraft && !form.reportValidity())) return;
  generate.disabled = true;
  draft.disabled = true;
  status.textContent = 'Filling the PDF template…';
  try {
    const link = document.createElement('a');
    const { engine, order, template } = current;
    const fields = Object.fromEntries(new FormData(form));
    const bytes = await engine.fillTemplate(engine, template, order, fields, isDraft);
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const number = form.elements.number.value.trim();
    link.download = isDraft ? (number || byId('reference').textContent) + ' - DRAFT.pdf' : number + '.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    status.textContent = isDraft ? 'Draft PDF generated.' : 'Invoice PDF generated.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    generate.disabled = false;
    draft.disabled = false;
  }
}

draft.addEventListener('click', () => downloadPDF(true));
generate.addEventListener('click', () => downloadPDF(false));
