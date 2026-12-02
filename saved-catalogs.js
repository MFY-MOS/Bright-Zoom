import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { collection, doc, getDoc, getDocs, getFirestore, setDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-lite.js';

const app = initializeApp({
  apiKey: 'AIzaSyDFvgjVA06_CKb_fZETEpEe-506c47GLvE',
  authDomain: 'bright-zoom.firebaseapp.com',
  projectId: 'bright-zoom',
  appId: '1:644363536830:web:b38af41474e28371a311ef'
});
const auth = getAuth(app);
const db = getFirestore(app);
const catalogs = collection(db, 'brightZoomCatalogs');
const signInButton = byId('cloud-sign-in');
const signOutButton = byId('cloud-sign-out');
const picker = byId('cloud-catalog');
const nameInput = byId('cloud-name');
const saveButton = byId('cloud-save');
const cloudStatus = byId('cloud-status');
let membership, busy = false;
let entries = new Map();

function updateControls() {
  picker.disabled = busy || entries.size === 0;
  const admin = membership === 'admin';
  nameInput.parentElement.hidden = saveButton.hidden = !admin;
  saveButton.disabled = busy;
  signOutButton.disabled = busy;
}

async function refreshCatalogs() {
  const records = await getDocs(catalogs);
  entries = new Map(records.docs.map(snapshot => [snapshot.id, snapshot.data()]));
  const options = [...entries].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  picker.replaceChildren(new Option('Select a saved catalog', ''), ...options.map(([id, entry]) => new Option(entry.name, id)));
}

function showError(error) {
  cloudStatus.textContent = error.code === 'permission-denied'
    ? 'Firestore denied access. Ask the project administrator to check your catalog role and the published rules.'
    : error.message || 'The catalog request failed. Try again.';
}

onAuthStateChanged(auth, async user => {
  membership = undefined;
  entries = new Map();
  picker.replaceChildren(new Option('Select a saved catalog', ''));
  signInButton.hidden = Boolean(user);
  signOutButton.hidden = !user;
  updateControls();
  if (!user) {
    if (activeCatalogSource === 'cloud') {
      ++selection;
      showCatalog(null);
      restoreLocalAfterSignOut();
    }
    batchRows.replaceChildren();
    batchResults.hidden = batchDownload.hidden = true;
    batchDownload.onclick = null;
    batchStatus.textContent = '';
    cloudStatus.textContent = 'Sign in to access shared catalogs.';
    return;
  }
  cloudStatus.textContent = 'Checking catalog access…';
  try {
    const member = await getDoc(doc(db, 'brightZoomCatalogMembers', user.uid));
    if (auth.currentUser !== user) return;
    membership = member.data()?.role;
    if (!['admin', 'reader'].includes(membership)) {
      cloudStatus.textContent = 'Access pending. Ask the project administrator to add this Firebase user ID: ' + user.uid;
      return;
    }
    await refreshCatalogs();
    cloudStatus.textContent = entries.size ? '' : 'No catalogs saved yet.';
  } catch (error) {
    if (auth.currentUser === user) showError(error);
  } finally {
    updateControls();
  }
});

signInButton.onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(showError);
signOutButton.onclick = () => {
  if (batchRunning) {
    cloudStatus.textContent = 'Wait for the batch to finish before signing out.';
    return;
  }
  signOut(auth).catch(showError);
};

async function catalogOperation(operation) {
  busy = true;
  updateControls();
  try { await operation(); } catch (error) { showError(error); }
  finally { busy = false; updateControls(); }
}

saveButton.onclick = () => catalogOperation(async () => {
  const name = nameInput.value.trim();
  const products = catalog;
  if (!name || !products?.length || loading) {
    cloudStatus.textContent = 'Load a catalog and enter a name before saving.';
    return;
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name.normalize('NFC').toLowerCase()));
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const reference = doc(catalogs, id);
  if ((await getDoc(reference)).exists()) {
    cloudStatus.textContent = 'A catalog with that name already exists. Enter a new name.';
    return;
  }
  const version = crypto.randomUUID();
  const chunks = [];
  const encoder = new TextEncoder();
  let rows = [], size = 0;
  for (const product of products) {
    const bytes = encoder.encode(JSON.stringify(product)).length;
    if (bytes > 250000) throw new Error('A product row is too large to save.');
    if (rows.length && size + bytes > 250000) {
      chunks.push(rows);
      rows = [];
      size = 0;
    }
    rows.push(product);
    size += bytes;
  }
  chunks.push(rows);
  for (let offset = 0; offset < chunks.length; offset += 16) {
    cloudStatus.textContent = 'Saving catalog…';
    const batch = writeBatch(db);
    for (const [index, part] of chunks.slice(offset, offset + 16).entries()) {
      batch.set(doc(reference, 'versions', version, 'chunks', String(offset + index)), {index: offset + index, products: part});
    }
    await batch.commit();
  }
  await setDoc(reference, {name, version, count: products.length, chunks: chunks.length});
  await refreshCatalogs();
  picker.value = id;
  cloudStatus.textContent = 'Saved ' + name + '.';
});

picker.onchange = () => {
  const selected = entries.get(picker.value);
  if (!selected) return;
  const current = ++selection;
  const user = auth.currentUser;
  loading = true;
  clearResult();
  return catalogOperation(async () => {
    cloudStatus.textContent = 'Loading ' + selected.name + '…';
    try {
      const chunks = await getDocs(collection(catalogs, picker.value, 'versions', selected.version, 'chunks'));
      const parts = chunks.docs.map(chunk => chunk.data()).sort((a, b) => a.index - b.index);
      const products = parts.flatMap(part => part.products);
      if (parts.length !== selected.chunks || products.length !== selected.count ||
          parts.some((part, index) => part.index !== index)) {
        throw new Error('The saved catalog is incomplete.');
      }
      if (current !== selection || auth.currentUser !== user) return;
      loading = false;
      showCatalog({name: selected.name, products}, false, 'cloud');
      cloudStatus.textContent = 'Loaded ' + selected.name + '.';
    } finally {
      if (current === selection && loading) {
        loading = false;
        clearResult();
      }
    }
  });
};
