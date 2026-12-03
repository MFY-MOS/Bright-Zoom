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

async function send(path) {
  const response = await fetch(path, { method: 'POST', body: new FormData(form) });
  if (!response.ok) throw new Error((await response.json()).error);
  return response;
}

for (const input of form.querySelectorAll('[type=file]')) {
  input.addEventListener('change', () => {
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
  status.textContent = 'Matching the purchase order to the price catalog…';
  try {
    const order = await (await send('/review')).json();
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
    review.disabled = false;
  }
});

async function downloadPDF(isDraft) {
  if (!isDraft && !form.reportValidity()) return;
  generate.disabled = true;
  draft.disabled = true;
  status.textContent = 'Filling the PDF template…';
  try {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await (await send(isDraft ? '/draft' : '/generate')).blob());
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
