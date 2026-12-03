'use strict';

const byId = (id) => document.getElementById(id);
const form = byId('editor');
const itemList = byId('items');
const draftKey = 'proforma-desk-draft-v1';
const today = new Date();
const dateInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const blankItem = { description: '', quantity: '1', price: '' };
const defaults = {
  number: 'PI-001', currency: 'USD', issued: dateInput(today), valid: '',
  seller: '', buyer: '', sellerInfo: '', buyerInfo: '',
  discount: '0', tax: '0', terms: '', notes: ''
};
const currencyField = form.elements.namedItem('currency');
const currencyNames = new Intl.DisplayNames(['en'], { type: 'currency' });
for (const currency of Intl.supportedValuesOf('currency')) {
  currencyField.add(new Option(currency + ' · ' + currencyNames.of(currency), currency));
}

function addItem(values = blankItem) {
  const row = byId('item-template').content.firstElementChild.cloneNode(true);
  for (const input of row.querySelectorAll('input')) {
    input.value = values[input.dataset.key] ?? '';
  }
  itemList.append(row);
  return row;
}

function load(values, items) {
  for (const key of Object.keys(defaults)) {
    const field = form.elements.namedItem(key);
    field.setCustomValidity('');
    field.value = values[key] ?? defaults[key];
  }
  itemList.replaceChildren();
  for (const item of items) addItem(item);
  render();
}

function read() {
  const values = Object.fromEntries(new FormData(form));
  const items = [...itemList.children].map((row) => Object.fromEntries(
    [...row.querySelectorAll('input')].map((input) => [input.dataset.key, input.value])
  ));
  return { values, items };
}

// Perform rounding in integer currency units, including fractional quantities.
function scaled(value, scale) {
  return BigInt(Math.round(Number(value || 0) * scale));
}

function roundRatio(numerator, denominator) {
  return (numerator + denominator / 2n) / denominator;
}

function calculate(items, discountRate, taxRate, scale) {
  const amounts = items.map(({ quantity, price }) =>
    roundRatio(scaled(quantity, 1000) * scaled(price, scale), 1000n)
  );
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0n);
  const discount = roundRatio(subtotal * scaled(discountRate, 100), 10000n);
  const tax = roundRatio((subtotal - discount) * scaled(taxRate, 100), 10000n);
  return { amounts, subtotal, discount, tax, total: subtotal - discount + tax };
}

function formatDate(value) {
  const date = new Date(value + 'T00:00:00Z');
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

function render() {
  const { values, items } = read();
  const currency = values.currency || 'USD';
  const formatter = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' });
  const scale = 10 ** formatter.resolvedOptions().maximumFractionDigits;
  const money = (amount) => formatter.format(Number(amount) / scale);
  const totals = calculate(items, values.discount, values.tax, scale);
  const set = (key, value) => { byId('p-' + key).textContent = value; };
  for (const input of itemList.querySelectorAll('[data-key=price]')) input.step = String(1 / scale);
  for (const button of itemList.querySelectorAll('.remove')) button.disabled = items.length <= 1;
  const valid = form.elements.namedItem('valid');
  valid.min = values.issued;
  set('number', values.number || 'Invoice number');
  set('issued', values.issued ? 'Issued ' + formatDate(values.issued) : '');
  set('valid', values.valid ? 'Valid until ' + formatDate(values.valid) : '');
  set('seller', values.seller || 'Seller name');
  set('buyer', values.buyer || 'Buyer name');
  for (const key of ['sellerInfo', 'buyerInfo', 'terms', 'notes']) set(key, values[key]);
  byId('p-items').replaceChildren(...items.map((item, index) => {
    const row = document.createElement('tr');
    for (const value of [item.description || 'Item description', item.quantity || '–', money(scaled(item.price, scale)), money(totals.amounts[index])]) {
      row.insertCell().textContent = value;
    }
    return row;
  }));
  for (const key of ['subtotal', 'discount', 'tax', 'total']) set(key, money(key === 'discount' ? -totals[key] : totals[key]));
  for (const key of ['discount', 'tax']) {
    byId(key + '-label').textContent = (key === 'tax' ? 'Tax' : 'Discount') + ' (' + Number(values[key]) + '%)';
    byId(key + '-row').style.display = Number(values[key]) ? '' : 'none';
  }
  for (const key of ['terms', 'notes']) byId(key + '-row').hidden = !values[key].trim();
  try {
    localStorage.setItem(draftKey, JSON.stringify({ values, items }));
    byId('status').textContent = 'Draft saved in this browser.';
  } catch {
    byId('status').textContent = 'Browser storage is unavailable. Export your invoice before closing.';
  }
}

form.addEventListener('input', (event) => {
  event.target.setCustomValidity('');
  render();
});
byId('add').addEventListener('click', () => {
  const row = addItem();
  render();
  row.querySelector('input').focus();
});
itemList.addEventListener('click', (event) => {
  const button = event.target.closest('.remove');
  if (!button || itemList.children.length <= 1) return;
  const row = button.closest('.item');
  const next = row.nextElementSibling || row.previousElementSibling;
  row.remove();
  render();
  next.querySelector('input').focus();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  for (const input of form.querySelectorAll('input[required]:not([type=number]):not([type=date])')) {
    input.setCustomValidity(input.value.trim() ? '' : 'Enter a value for this field.');
  }
  if (!form.reportValidity()) return;
  const title = document.title;
  document.title = 'Proforma Invoice ' + form.elements.namedItem('number').value.trim();
  window.print();
  document.title = title;
});

function replaceDraft(values, items) {
  const current = read();
  const hasEdits = Object.keys(defaults).some((key) => current.values[key] !== defaults[key])
    || JSON.stringify(current.items) !== JSON.stringify([blankItem]);
  if (hasEdits && !window.confirm('Replace the current invoice draft?')) return;
  load(values, items);
}

byId('reset').addEventListener('click', () => replaceDraft(defaults, [blankItem]));
byId('example').addEventListener('click', () => {
  const expiry = new Date(today);
  expiry.setDate(expiry.getDate() + 14);
  replaceDraft({
    ...defaults, number: 'PI-EXAMPLE', valid: dateInput(expiry),
    seller: 'Northline Studio', sellerInfo: '18 Harbour Lane\nhello@example.com',
    buyer: 'Cedar & Co.', buyerInfo: '42 Market Street\naccounts@example.com',
    discount: '5', tax: '8', terms: '50% deposit to confirm the order. Balance due before delivery.'
  }, [
    { description: 'Packaging design', quantity: '2', price: '350' },
    { description: 'Print-ready artwork', quantity: '1', price: '180' }
  ]);
});

let draft;
try {
  draft = JSON.parse(localStorage.getItem(draftKey));
} catch {
  // The editor can still be used without browser storage.
}
load(draft?.values ?? defaults, draft?.items?.length ? draft.items : [blankItem]);
