/* ============================================================
   STATE (persisted)
   ============================================================ */
function accountStorageSuffix(){
  try {
    const account = JSON.parse(sessionStorage.getItem('gj_active_account') || 'null');
    return account?.email ? account.email.toLowerCase().replace(/[^a-z0-9]/g, '_') : 'guest';
  } catch { return 'guest'; }
}
function accountStorageKey(name){ return `${name}_${accountStorageSuffix()}`; }
function readAccountList(name){
  try { return JSON.parse(localStorage.getItem(accountStorageKey(name)) || '[]'); }
  catch { return []; }
}
let cart = readAccountList('gj_cart');
let wishlist = readAccountList('gj_wishlist');
let currentFilter = 'all';
let currentSort = 'featured';

function saveState(){
  localStorage.setItem(accountStorageKey('gj_cart'), JSON.stringify(cart));
  localStorage.setItem(accountStorageKey('gj_wishlist'), JSON.stringify(wishlist));
}
function loadAccountStore(){
  cart = readAccountList('gj_cart');
  wishlist = readAccountList('gj_wishlist');
  renderCart();
  renderProducts();
}

/* ============================================================
   LOCAL ACCOUNT
   Browser-only account storage for this static storefront.
   ============================================================ */
const ACCOUNT_USERS_KEY = 'gj_accounts';
const ACCOUNT_SESSION_KEY = 'gj_active_account';
const PRODUCT_OVERRIDES_KEY = 'gj_product_overrides';
const SHOP_SETTINGS_KEY = 'gj_shop_settings';
const ORDERS_KEY = 'gj_orders';
const ADMIN_EMAIL = 'gjperfume@gmail.com';
const ADMIN_PASSWORD = 'Gutierrez123';
const DEFAULT_GCASH_NUMBER = '09926474800';
const cloudStore = window.GJ_SUPABASE || null;
let cloudSubscriptionStarted = false;

function applyCloudStore(content){
  const products = content?.products && typeof content.products === 'object' ? content.products : {};
  const settings = content?.settings && typeof content.settings === 'object' ? content.settings : {};
  PRODUCTS.forEach(product => { if(products[product.id]) Object.assign(product, products[product.id]); });
  localStorage.setItem(PRODUCT_OVERRIDES_KEY, JSON.stringify(products));
  localStorage.setItem(SHOP_SETTINGS_KEY, JSON.stringify(settings));
  applyShopSettings();
  renderProducts();
  renderCategories();
  renderCart();
  updateGcashDetails();
  if(isAdminAccount(getActiveAccount())) renderAdminDashboard();
}
async function loadCloudStore(){
  if(!cloudStore) return;
  const { data, error } = await cloudStore.from('store_content').select('products, settings').eq('id', 1).maybeSingle();
  if(error){ console.warn('Supabase storefront load failed:', error.message); return; }
  if(data) applyCloudStore(data);
  if(cloudSubscriptionStarted) return;
  cloudSubscriptionStarted = true;
  cloudStore.channel('store-content-updates')
    .on('postgres_changes', { event:'UPDATE', schema:'public', table:'store_content', filter:'id=eq.1' }, payload => applyCloudStore(payload.new))
    .subscribe();
}
async function saveCloudStore(){
  if(!cloudStore) return true;
  const { data: { session } } = await cloudStore.auth.getSession();
  if(session?.user?.email?.toLowerCase() !== ADMIN_EMAIL){
    showToast('Please sign in with the Supabase admin account before saving');
    return false;
  }
  const products = JSON.parse(localStorage.getItem(PRODUCT_OVERRIDES_KEY) || '{}');
  const settings = JSON.parse(localStorage.getItem(SHOP_SETTINGS_KEY) || '{}');
  const { error } = await cloudStore.from('store_content').update({ products, settings, updated_at:new Date().toISOString() }).eq('id', 1);
  if(error){ showToast(`Could not publish changes: ${error.message}`); return false; }
  return true;
}
async function uploadProductImages(files, productId){
  if(!cloudStore) return Promise.all(files.map(readImageFile));
  const { data: { session } } = await cloudStore.auth.getSession();
  if(session?.user?.email?.toLowerCase() !== ADMIN_EMAIL) throw new Error('Sign in as the Supabase admin first.');
  return Promise.all(files.map(async (file, index) => {
    const extension = (file.name.split('.').pop() || 'jpg').replace(/[^a-z0-9]/gi, '');
    const path = `${productId}/${Date.now()}-${index}.${extension}`;
    const { error } = await cloudStore.storage.from('product-images').upload(path, file, { contentType:file.type, upsert:false });
    if(error) throw error;
    return cloudStore.storage.from('product-images').getPublicUrl(path).data.publicUrl;
  }));
}

function getAccounts(){
  try { return JSON.parse(localStorage.getItem(ACCOUNT_USERS_KEY) || '[]'); }
  catch { return []; }
}
function accountHash(value){
  // This is a simple static-site demo marker, not server-grade security.
  let hash = 5381;
  for(let i = 0; i < value.length; i++) hash = ((hash << 5) + hash) ^ value.charCodeAt(i);
  return String(hash >>> 0);
}
function ensureAdminAccount(){
  const accounts = getAccounts();
  const existing = accounts.find(account => account.email === ADMIN_EMAIL);
  const admin = { name:'G&J Admin', email:ADMIN_EMAIL, passwordHash:accountHash(ADMIN_PASSWORD), isAdmin:true };
  if(existing) Object.assign(existing, admin);
  else accounts.push(admin);
  // Clean up roles created by earlier versions of this browser-only demo.
  accounts.forEach(account => {
    if(account.email?.toLowerCase() !== ADMIN_EMAIL) delete account.isAdmin;
  });
  localStorage.setItem(ACCOUNT_USERS_KEY, JSON.stringify(accounts));
}
function applySavedProducts(){
  try {
    const overrides = JSON.parse(localStorage.getItem(PRODUCT_OVERRIDES_KEY) || '{}');
    PRODUCTS.forEach(product => { if(overrides[product.id]) Object.assign(product, overrides[product.id]); });
  } catch { /* Ignore invalid browser storage. */ }
}
function getShopSettings(){
  try { return { gcashNumber: DEFAULT_GCASH_NUMBER, ...JSON.parse(localStorage.getItem(SHOP_SETTINGS_KEY) || '{}') }; }
  catch { return { gcashNumber: DEFAULT_GCASH_NUMBER }; }
}
function getActiveSale(){
  const settings = getShopSettings();
  const discount = Number(settings.saleDiscount);
  const endsAt = new Date(settings.saleEndsAt).getTime();
  return Number.isFinite(discount) && discount > 0 && discount <= 100 && Number.isFinite(endsAt) && endsAt > Date.now()
    ? { discount, endsAt }
    : null;
}
function getProductPrice(product){
  const sale = getActiveSale();
  return sale ? Number((product.price * (1 - sale.discount / 100)).toFixed(2)) : product.price;
}
function getProductImages(product){
  const images = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
  return images.length ? images : [product.img];
}
const PRODUCT_SIZES = ['10ml', '55ml', '100ml'];
function getSizeStock(product, size){
  const stock = product.stockBySize?.[size];
  return Number.isFinite(stock) ? stock : (Number.isFinite(product.stock) ? product.stock : 10);
}
function isInStock(product, size){
  return size ? getSizeStock(product, size) > 0 : PRODUCT_SIZES.some(itemSize => getSizeStock(product, itemSize) > 0);
}
function getDefaultAvailableSize(product){ return PRODUCT_SIZES.find(size => isInStock(product, size)) || '55ml'; }
function productPriceHTML(product){
  const sale = getActiveSale();
  const price = getProductPrice(product);
  const originalPrice = sale ? product.price : product.oldPrice;
  return `<span class="price">₱${price.toFixed(2)}</span>${originalPrice ? `<span class="price-old">₱${Number(originalPrice).toFixed(2)}</span>` : ''}`;
}
function toLocalDateTimeInput(value){
  const date = new Date(value);
  if(Number.isNaN(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function getOrders(){
  try { return JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]'); }
  catch { return []; }
}
function saveOrders(orders){ localStorage.setItem(ORDERS_KEY, JSON.stringify(orders)); }
function formatOrderDate(date){ return new Date(date).toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'}); }
function buyerProfileKey(email){ return `gj_buyer_profile_${email.toLowerCase().replace(/[^a-z0-9]/g, '_')}`; }
function getBuyerProfile(email){
  try { return JSON.parse(localStorage.getItem(buyerProfileKey(email)) || '{}'); }
  catch { return {}; }
}
function saveBuyerProfile(email, profile){ localStorage.setItem(buyerProfileKey(email), JSON.stringify(profile)); }
function applyShopSettings(){
  const settings = getShopSettings();
  if(settings.name) document.querySelector('.site-title').textContent = settings.name;
  if(settings.heroTitle) document.getElementById('heroTitle').textContent = settings.heroTitle;
  updateSaleBanner();
}
function updateSaleBanner(){
  const sale = getActiveSale();
  const banner = document.getElementById('offerBanner');
  if(!banner) return;
  banner.hidden = !sale;
  if(!sale) return;
  document.getElementById('saleTitle').textContent = `Up to ${sale.discount}% off the house`;
  document.getElementById('saleDescription').textContent = 'Every fragrance is discounted while the clock is running.';
}
function escapeHtml(value){
  return String(value).replace(/[&<>'"]/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[character]));
}
function renderAdminDashboard(){
  const settings = getShopSettings();
  document.getElementById('adminShopName').value = settings.name || document.querySelector('.site-title').textContent.trim();
  document.getElementById('adminHeroText').value = settings.heroTitle || document.getElementById('heroTitle').textContent.trim();
  document.getElementById('adminSaleDiscount').value = settings.saleDiscount || '';
  document.getElementById('adminSaleEnd').value = settings.saleEndsAt ? toLocalDateTimeInput(settings.saleEndsAt) : '';
  document.getElementById('adminGcashNumber').value = settings.gcashNumber || '';
  document.getElementById('adminPaymentEmail').value = settings.paymentEmail || ADMIN_EMAIL;
  document.getElementById('adminProducts').innerHTML = PRODUCTS.map(product => `
    <form class="admin-product" data-product-id="${product.id}">
      <h4>${escapeHtml(product.name)}</h4>
      <div class="admin-product-grid">
        <label>Name<input name="name" value="${escapeHtml(product.name)}" required></label>
        <label>Price (₱)<input name="price" type="number" min="0" step="0.01" value="${product.price}" required></label>
        <label>Old price (₱)<input name="oldPrice" type="number" min="0" step="0.01" value="${product.oldPrice ?? ''}"></label>
        <label>10ml stock<input name="stock10ml" type="number" min="0" step="1" value="${getSizeStock(product, '10ml')}" required></label>
        <label>55ml stock<input name="stock55ml" type="number" min="0" step="1" value="${getSizeStock(product, '55ml')}" required></label>
        <label>100ml stock<input name="stock100ml" type="number" min="0" step="1" value="${getSizeStock(product, '100ml')}" required></label>
        <label class="admin-category-field">Category<select name="cat"><option value="women" ${product.cat==='women'?'selected':''}>Women</option><option value="men" ${product.cat==='men'?'selected':''}>Men</option><option value="unisex" ${product.cat==='unisex'?'selected':''}>Unisex</option></select></label>
        <label class="admin-wide admin-image-upload">Product gallery<input name="imageFiles" type="file" accept="image/*" multiple title="Upload up to 4 images. A new selection replaces the current gallery."><small>Upload up to 4 images. A new selection replaces the current gallery; leave empty to keep it.</small></label>
        <img class="admin-product-preview" src="${escapeHtml(product.img)}" alt="Current image for ${escapeHtml(product.name)}">
        <label class="admin-wide">Description<textarea name="desc" required>${escapeHtml(product.desc)}</textarea></label>
      </div>
      <button class="btn btn-gold admin-save" type="submit">Save ${escapeHtml(product.name)}</button>
    </form>`).join('');
  const orderRank = { Pending:0, Processing:1 };
  const orders = getOrders().filter(order => order.status !== 'Cancelled').sort((a, b) => {
    const rankDifference = (orderRank[a.status] ?? 3) - (orderRank[b.status] ?? 3);
    return rankDifference || new Date(a.updatedAt || a.createdAt) - new Date(b.updatedAt || b.createdAt);
  });
  document.getElementById('adminOrders').innerHTML = orders.length ? orders.map(order => `
    <article class="admin-order">
      <div class="admin-order-info"><strong>Order #${escapeHtml(order.id.slice(-6))} · ${escapeHtml(order.customerName)}</strong>${escapeHtml(order.customerEmail)} · ${escapeHtml(order.customerPhone || 'No phone')}<br>${escapeHtml(order.deliveryAddress || 'No delivery address')}<br>${order.items.map(item => `${escapeHtml(item.name)} × ${item.qty}`).join(', ')} · ₱${Number(order.total).toFixed(2)} · ${formatOrderDate(order.createdAt)} · ${escapeHtml(order.paymentMethod === 'gcash' ? 'GCash payment' : 'Cash on Delivery')}</div>
      <div class="admin-order-actions">
        <button class="admin-order-action" type="button" data-approve-order="${escapeHtml(order.id)}" ${order.status !== 'Pending' ? 'disabled' : ''}>${order.status === 'Processing' ? 'Processing' : order.status === 'Cancelled' ? 'Cancelled' : 'Approve & Process'}</button>
        <button class="admin-order-cancel" type="button" data-cancel-admin-order="${escapeHtml(order.id)}" ${order.status === 'Cancelled' ? 'disabled' : ''}>Cancel Order</button>
      </div>
    </article>`).join('') : '<p class="account-note">There are no ongoing customer orders.</p>';
}
function renderAccountOrders(account){
  const container = document.getElementById('accountOrders');
  if(!container) return;
  const orders = getOrders().filter(order => order.customerEmail === account.email).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  container.innerHTML = orders.length ? `<h4>Your orders</h4>${orders.map(order => `<div class="account-order"><div class="account-order-main"><span>Order #${escapeHtml(order.id.slice(-6))}<br>${formatOrderDate(order.createdAt)} · ₱${Number(order.total).toFixed(2)}</span><span class="order-status ${order.status.toLowerCase()}">${escapeHtml(order.status)}</span></div>${order.status === 'Pending' ? `<button class="cancel-order" type="button" data-cancel-order="${escapeHtml(order.id)}">Cancel order</button>` : ''}</div>`).join('')}` : '';
}
function readImageFile(file){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.readAsDataURL(file);
  });
}
async function saveProductEdits(form){
  const product = PRODUCTS.find(item => item.id === Number(form.dataset.productId));
  if(!product) return;
  const values = new FormData(form);
  const price = Number(values.get('price'));
  const oldPriceInput = values.get('oldPrice').trim();
  const oldPrice = oldPriceInput === '' ? null : Number(oldPriceInput);
  const stockBySize = Object.fromEntries(PRODUCT_SIZES.map(size => [size, Number(values.get(`stock${size}`))]));
  if(!Number.isFinite(price) || price < 0 || !Number.isFinite(oldPrice ?? 0) || oldPrice < 0 || Object.values(stockBySize).some(stock => !Number.isInteger(stock) || stock < 0)){
    showToast('Please enter valid prices and whole-number stock for each size');
    return;
  }
  const imageFiles = values.getAll('imageFiles').filter(file => file?.size);
  let images = getProductImages(product);
  if(imageFiles.length){
    if(imageFiles.length > 4){ showToast('Please select no more than 4 images'); return; }
    if(imageFiles.some(file => file.size > 1024 * 1024)){ showToast('Each image must be smaller than 1 MB'); return; }
    try { images = await uploadProductImages(imageFiles, product.id); }
    catch { showToast('One or more images could not be uploaded'); return; }
  }
  const img = images[0];
  const updated = { name:values.get('name').trim(), price, oldPrice, stockBySize, cat:values.get('cat'), img, images, desc:values.get('desc').trim() };
  if(!updated.name || !updated.img || !updated.desc){ showToast('Please complete every product field'); return; }
  Object.assign(product, updated);
  const overrides = JSON.parse(localStorage.getItem(PRODUCT_OVERRIDES_KEY) || '{}');
  overrides[product.id] = updated;
  localStorage.setItem(PRODUCT_OVERRIDES_KEY, JSON.stringify(overrides));
  if(!await saveCloudStore()) return;
  renderProducts();
  renderCategories();
  renderAdminDashboard();
  showToast(`${product.name} has been updated`);
}
ensureAdminAccount();
applySavedProducts();
applyShopSettings();
loadCloudStore();
function isGmail(email){ return /^[^\s@]+@gmail\.com$/i.test(email); }
function isAdminAccount(account){
  return Boolean(account?.email) && account.email.trim().toLowerCase() === ADMIN_EMAIL;
}
function getActiveAccount(){
  try {
    const account = JSON.parse(sessionStorage.getItem(ACCOUNT_SESSION_KEY) || 'null');
    if(!account) return null;
    // Never trust a stored role flag: only the exact store email is an admin.
    const sanitized = {...account, isAdmin:isAdminAccount(account)};
    sessionStorage.setItem(ACCOUNT_SESSION_KEY, JSON.stringify(sanitized));
    return sanitized;
  }
  catch { return null; }
}
function updateAdminNavbarButton(){
  const button = document.getElementById('navbarAdminDashboardBtn');
  const wishlistButton = document.getElementById('wishlistToggle');
  const cartButton = document.getElementById('cartToggle');
  const account = getActiveAccount();
  const isAdmin = isAdminAccount(account);
  if(button) button.hidden = !isAdmin;
  if(wishlistButton) wishlistButton.hidden = isAdmin;
  if(cartButton) cartButton.hidden = isAdmin;
}
function updateAccountButton(){
  const button = document.getElementById('accountToggle');
  const account = getActiveAccount();
  if(!button) return;
  button.textContent = account ? `Hi, ${account.name.split(' ')[0]}` : 'Sign In';
  updateAdminNavbarButton();
}
function setAccountDetailsEditMode(isEditing){
  const phoneInput = document.getElementById('accountPhone');
  const addressInput = document.getElementById('accountAddress');
  const phoneDisplay = document.getElementById('accountPhoneDisplay');
  const addressDisplay = document.getElementById('accountAddressDisplay');
  const saveBtn = document.getElementById('saveAccountDetailsBtn');
  const editBtn = document.getElementById('accountEditBtn');
  // Use explicit style toggles to avoid conflicts with CSS rules overriding the `hidden` attribute.
  if(isEditing){
    if(phoneInput){ phoneInput.removeAttribute('hidden'); phoneInput.style.display = 'block'; phoneInput.disabled = false; }
    if(addressInput){ addressInput.removeAttribute('hidden'); addressInput.style.display = 'block'; addressInput.disabled = false; }
    if(saveBtn){ saveBtn.removeAttribute('hidden'); saveBtn.style.display = 'flex'; }
    if(phoneDisplay && phoneDisplay.parentElement) phoneDisplay.parentElement.style.display = 'none';
    if(addressDisplay && addressDisplay.parentElement) addressDisplay.parentElement.style.display = 'none';
    if(editBtn) editBtn.textContent = 'Cancel';
  } else {
    if(phoneInput){ phoneInput.setAttribute('hidden',''); phoneInput.style.display = 'none'; phoneInput.disabled = true; }
    if(addressInput){ addressInput.setAttribute('hidden',''); addressInput.style.display = 'none'; addressInput.disabled = true; }
    if(saveBtn){ saveBtn.setAttribute('hidden',''); saveBtn.style.display = 'none'; }
    if(phoneDisplay && phoneDisplay.parentElement) phoneDisplay.parentElement.style.display = 'block';
    if(addressDisplay && addressDisplay.parentElement) addressDisplay.parentElement.style.display = 'block';
    if(editBtn) editBtn.textContent = 'Edit';
  }
}
function populateAccountDetails(account){
  const profile = getBuyerProfile(account.email);
  document.getElementById('accountPhone').value = profile.phone || '';
  document.getElementById('accountAddress').value = profile.address || '';
  document.getElementById('accountPhoneDisplay').textContent = profile.phone || 'No phone set';
  document.getElementById('accountAddressDisplay').textContent = profile.address || 'No address set';
  setAccountDetailsEditMode(false);
}
function showAccountMessage(id, message, isError = false){
  const el = document.getElementById(id);
  el.textContent = message;
  el.classList.toggle('error', isError);
}
function setAdminSection(section){
  document.querySelectorAll('[data-admin-section]').forEach(button => {
    const isSelected = button.dataset.adminSection === section;
    button.classList.toggle('active', isSelected);
    button.setAttribute('aria-selected', String(isSelected));
  });
  document.querySelectorAll('[data-admin-panel]').forEach(panel => {
    panel.hidden = panel.dataset.adminPanel !== section;
  });
}
function setAccountView(view){
  if(view === 'admin' && !getActiveAccount()?.isAdmin) view = 'account';
  const signedIn = view === 'account';
  const adminOpen = view === 'admin';
  const account = getActiveAccount();
  document.getElementById('signInForm').hidden = view !== 'signin';
  document.getElementById('signUpForm').hidden = view !== 'signup';
  document.getElementById('signedInView').hidden = !signedIn;
  document.getElementById('adminDashboard').hidden = !adminOpen;
  document.querySelector('.account-modal').classList.toggle('is-admin', adminOpen);
  document.getElementById('accountTitle').textContent = adminOpen ? 'Admin dashboard' : signedIn ? 'Your account' : view === 'signup' ? 'Create your account' : 'Welcome back';
  document.getElementById('accountIntro').textContent = view === 'signup' ? 'Use a Gmail address to save your account on this device.' : 'Sign in to your account to continue.';
  document.getElementById('accountIntro').hidden = signedIn || adminOpen;
  if(signedIn){
    document.getElementById('accountName').textContent = account.name;
    document.getElementById('accountEmail').textContent = account.email;
    document.getElementById('accountDetailEmail').textContent = account.email;
    document.getElementById('accountAvatar').textContent = account.name.trim().charAt(0).toUpperCase();
    const isAdmin = isAdminAccount(account);
    document.getElementById('adminAction').innerHTML = '';
    const accountDetailsSection = document.getElementById('accountDetailsSection');
    const editBtn = document.getElementById('accountEditBtn');
    if(accountDetailsSection){
      accountDetailsSection.hidden = isAdmin;
      accountDetailsSection.style.display = isAdmin ? 'none' : '';
    }
    if(editBtn){
      editBtn.hidden = isAdmin;
      editBtn.style.display = isAdmin ? 'none' : '';
    }
    if(isAdmin){
      setAccountDetailsEditMode(false);
    } else {
      populateAccountDetails(account);
    }
  }
  if(adminOpen) renderAdminDashboard();
}
function openAccount(){
  const overlay = document.getElementById('accountOverlay');
  overlay.classList.add('active');
  overlay.setAttribute('aria-hidden', 'false');
  const account = getActiveAccount();
  setAccountView(account ? 'account' : 'signin');
  setTimeout(() => document.querySelector('#accountOverlay input:not([hidden])')?.focus(), 150);
}
function closeAccount(){
  const overlay = document.getElementById('accountOverlay');
  overlay.classList.remove('active');
  overlay.setAttribute('aria-hidden', 'true');
}

updateAccountButton();
document.getElementById('accountToggle').addEventListener('click', openAccount);
document.getElementById('accountClose').addEventListener('click', closeAccount);
document.getElementById('navbarAdminDashboardBtn').addEventListener('click', () => {
  if(!isAdminAccount(getActiveAccount())) return;
  openAccount();
  setAccountView('admin');
});
document.getElementById('accountOverlay').addEventListener('click', event => {
  if(event.target.id === 'accountOverlay') closeAccount();
});
document.querySelectorAll('[data-account-view]').forEach(button => {
  button.addEventListener('click', () => {
    showAccountMessage('signInMessage', '');
    showAccountMessage('signUpMessage', '');
    setAccountView(button.dataset.accountView);
  });
});
function resetPasswordVisibility(){
  document.querySelectorAll('[data-password-toggle]').forEach(button => {
    const input = document.getElementById(button.dataset.passwordToggle);
    if(!input) return;
    input.type = 'password';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', 'Show password');
    button.title = 'Show password';
  });
}
document.querySelectorAll('[data-password-toggle]').forEach(button => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.passwordToggle);
    if(!input) return;
    const isVisible = input.type === 'text';
    input.type = isVisible ? 'password' : 'text';
    button.setAttribute('aria-pressed', String(!isVisible));
    button.setAttribute('aria-label', isVisible ? 'Show password' : 'Hide password');
    button.title = isVisible ? 'Show password' : 'Hide password';
  });
});
document.getElementById('signUpForm').addEventListener('submit', event => {
  event.preventDefault();
  const name = document.getElementById('signUpName').value.trim();
  const email = document.getElementById('signUpEmail').value.trim().toLowerCase();
  const password = document.getElementById('signUpPassword').value;
  const confirmation = document.getElementById('signUpConfirmPassword').value;
  const accounts = getAccounts();

  if(!name || !email || !password || !confirmation) return showAccountMessage('signUpMessage', 'Please complete every field.', true);
  if(!isGmail(email)) return showAccountMessage('signUpMessage', 'Please use a valid @gmail.com address.', true);
  if(password.length < 6) return showAccountMessage('signUpMessage', 'Your password must be at least 6 characters.', true);
  if(password !== confirmation) return showAccountMessage('signUpMessage', 'The passwords do not match.', true);
  if(accounts.some(account => account.email === email)) return showAccountMessage('signUpMessage', 'That Gmail address already has an account. Please sign in.', true);

  const account = { name, email, passwordHash: accountHash(password) };
  accounts.push(account);
  localStorage.setItem(ACCOUNT_USERS_KEY, JSON.stringify(accounts));
  sessionStorage.removeItem(ACCOUNT_SESSION_KEY);
  loadAccountStore();
  event.target.reset();
  updateAccountButton();
  document.getElementById('signInEmail').value = email;
  setAccountView('signin');
  showAccountMessage('signInMessage', 'Account created. Please sign in to continue.');
  showToast('Your G&J account has been created');
});
document.getElementById('signInForm').addEventListener('submit', async event => {
  event.preventDefault();
  const email = document.getElementById('signInEmail').value.trim().toLowerCase();
  const password = document.getElementById('signInPassword').value;
  if(!isGmail(email)) return showAccountMessage('signInMessage', 'Please enter the Gmail address used for your account.', true);
  let account = getAccounts().find(item => item.email === email);
  if(email === ADMIN_EMAIL && cloudStore){
    const { error } = await cloudStore.auth.signInWithPassword({ email, password });
    if(!error){
      account = { name:'G&J Admin', email:ADMIN_EMAIL, isAdmin:true };
    } else if(!account || account.passwordHash !== accountHash(password)) {
      return showAccountMessage('signInMessage', 'Admin email or password is incorrect.', true);
    } else {
      showToast('Admin signed in locally. Complete Supabase setup to publish changes to all devices.');
    }
  } else if(!account || account.passwordHash !== accountHash(password)) {
    return showAccountMessage('signInMessage', 'Email or password is incorrect.', true);
  }

  sessionStorage.setItem(ACCOUNT_SESSION_KEY, JSON.stringify({ name: account.name, email: account.email, isAdmin:!!account.isAdmin }));
  event.target.reset();
  loadAccountStore();
  updateAccountButton();
  setAccountView('account');
  showToast(`Welcome back, ${account.name.split(' ')[0]}`);
  // Close the account modal and navigate to the home section so the user sees the homepage after signing in.
  try { closeAccount(); } catch(e){}
  try { document.getElementById('home')?.scrollIntoView({ behavior: 'smooth' }); } catch(e){}
  try { location.hash = '#home'; } catch(e){}
});
document.getElementById('signOutBtn').addEventListener('click', async () => {
  const currentScrollY = window.scrollY || window.pageYOffset || 0;
  sessionStorage.removeItem(ACCOUNT_SESSION_KEY);
  if(cloudStore) await cloudStore.auth.signOut();
  loadAccountStore();
  updateAccountButton();
  resetPasswordVisibility();
  setAccountView('signin');
  showToast('You have signed out');
  requestAnimationFrame(() => {
    window.scrollTo({ top: currentScrollY, left: 0, behavior: 'auto' });
  });
});
document.getElementById('adminAction').addEventListener('click', event => {
  if(event.target.id === 'adminDashboardBtn') setAccountView('admin');
});
document.getElementById('adminBackBtn').addEventListener('click', () => setAccountView('account'));
document.querySelector('.admin-section-tabs').addEventListener('click', event => {
  const button = event.target.closest('[data-admin-section]');
  if(button && isAdminAccount(getActiveAccount())) setAdminSection(button.dataset.adminSection);
});
document.getElementById('adminSettingsForm').addEventListener('submit', async event => {
  event.preventDefault();
  const name = document.getElementById('adminShopName').value.trim();
  const heroTitle = document.getElementById('adminHeroText').value.trim();
  if(!name || !heroTitle) return showToast('Please complete the shop text fields');
  localStorage.setItem(SHOP_SETTINGS_KEY, JSON.stringify({...getShopSettings(), name, heroTitle}));
  if(!await saveCloudStore()) return;
  applyShopSettings();
  showToast('Shop text has been updated');
});
document.getElementById('adminSaleForm').addEventListener('submit', async event => {
  event.preventDefault();
  if(!isAdminAccount(getActiveAccount())) return;
  const discount = Number(document.getElementById('adminSaleDiscount').value);
  const endDate = new Date(document.getElementById('adminSaleEnd').value);
  if(!Number.isFinite(discount) || discount <= 0 || discount > 100) return showToast('Enter a discount between 1% and 100%');
  if(Number.isNaN(endDate.getTime()) || endDate.getTime() <= Date.now()) return showToast('Choose a future sale end date and time');
  localStorage.setItem(SHOP_SETTINGS_KEY, JSON.stringify({...getShopSettings(), saleDiscount:discount, saleEndsAt:endDate.toISOString()}));
  if(!await saveCloudStore()) return;
  applyShopSettings();
  renderProducts();
  renderCart();
  updateCountdown();
  showToast(`${discount}% discount is now active on every item`);
});
document.getElementById('adminClearSaleBtn').addEventListener('click', async () => {
  if(!isAdminAccount(getActiveAccount())) return;
  const settings = getShopSettings();
  delete settings.saleDiscount;
  delete settings.saleEndsAt;
  localStorage.setItem(SHOP_SETTINGS_KEY, JSON.stringify(settings));
  if(!await saveCloudStore()) return;
  document.getElementById('adminSaleForm').reset();
  wasSaleActive = false;
  applyShopSettings();
  renderProducts();
  renderCart();
  showToast('Storewide sale has ended and regular prices are restored');
});
document.getElementById('adminPaymentForm').addEventListener('submit', async event => {
  event.preventDefault();
  if(!isAdminAccount(getActiveAccount())) return;
  const gcashNumber = document.getElementById('adminGcashNumber').value.trim();
  const paymentEmail = document.getElementById('adminPaymentEmail').value.trim();
  const qrFile = document.getElementById('adminGcashQr').files[0];
  if(!gcashNumber || !isGmail(paymentEmail)) return showToast('Enter a GCash number and valid Gmail address');
  if(qrFile?.size > 2 * 1024 * 1024) return showToast('Please choose a QR image smaller than 2 MB');
  let gcashQr = getShopSettings().gcashQr;
  if(qrFile?.size){
    try { gcashQr = await readImageFile(qrFile); }
    catch { showToast('The QR image could not be uploaded'); return; }
  }
  localStorage.setItem(SHOP_SETTINGS_KEY, JSON.stringify({...getShopSettings(), gcashNumber, paymentEmail, ...(gcashQr ? {gcashQr} : {})}));
  if(!await saveCloudStore()) return;
  updateGcashDetails();
  showToast('Payment details have been saved');
});
document.getElementById('adminProducts').addEventListener('submit', event => {
  if(event.target.matches('.admin-product')){
    event.preventDefault();
    saveProductEdits(event.target);
  }
});
document.getElementById('adminOrders').addEventListener('click', event => {
  if(!isAdminAccount(getActiveAccount())) return;
  const button = event.target.closest('[data-approve-order], [data-cancel-admin-order]');
  if(!button) return;
  const orders = getOrders();
  const isCancelling = Boolean(button.dataset.cancelAdminOrder);
  const order = orders.find(item => item.id === (button.dataset.approveOrder || button.dataset.cancelAdminOrder));
  if(!order || (isCancelling ? order.status === 'Cancelled' : order.status !== 'Pending')) return;
  const updatedAt = new Date().toISOString();
  if(isCancelling){
    order.status = 'Cancelled';
    order.updatedAt = updatedAt;
  } else {
    order.status = 'Processing';
    order.updatedAt = updatedAt;
  }
  saveOrders(orders);
  renderAdminDashboard();
  showToast(isCancelling ? `Order #${order.id.slice(-6)} has been cancelled` : `Order #${order.id.slice(-6)} is now processing and moved to the bottom`);
});
const accountOrdersEl = document.getElementById('accountOrders');
if(accountOrdersEl){
  accountOrdersEl.addEventListener('click', event => {
    const button = event.target.closest('[data-cancel-order]');
    if(!button) return;
    const account = getActiveAccount();
    const orders = getOrders();
    const order = orders.find(item => item.id === button.dataset.cancelOrder && item.customerEmail === account?.email);
    if(!order || order.status !== 'Pending') return;
    order.status = 'Cancelled';
    order.updatedAt = new Date().toISOString();
    saveOrders(orders);
    renderAccountOrders(account);
    showToast(`Order #${order.id.slice(-6)} has been cancelled`);
  });
}
document.getElementById('saveAccountDetailsBtn').addEventListener('click', () => {
  const account = getActiveAccount();
  if(!account) return;
  const phone = document.getElementById('accountPhone').value.trim();
  const address = document.getElementById('accountAddress').value.trim();
  saveBuyerProfile(account.email, { phone, address, name: account.name });
  populateAccountDetails(account);
  showToast('Account delivery details saved');
});
// Note: edit button handler is bound inside setAccountView to ensure it attaches to the active DOM element.
document.getElementById('checkoutClose').addEventListener('click', closeCheckout);
document.getElementById('checkoutOverlay').addEventListener('click', event => {
  if(event.target.id === 'checkoutOverlay') closeCheckout();
});
function updateGcashDetails(){
  const details = document.getElementById('gcashDetails');
  const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value;
  if(paymentMethod !== 'gcash'){
    details.hidden = true;
    return;
  }
  const settings = getShopSettings();
  details.hidden = false;
  details.innerHTML = settings.gcashNumber
    ? `Send the exact total to GCash number <strong>${escapeHtml(settings.gcashNumber)}</strong>. After paying, email your transaction slip to <strong>${escapeHtml(settings.paymentEmail || ADMIN_EMAIL)}</strong>. Your order will be processed after payment is verified.${settings.gcashQr ? `<img class="gcash-qr" src="${settings.gcashQr}" alt="GCash payment QR code">` : ''}`
    : 'GCash is not configured yet. Please choose Cash on Delivery or contact the store.';
}
document.querySelectorAll('input[name="paymentMethod"]').forEach(input => input.addEventListener('change', updateGcashDetails));
document.getElementById('checkoutForm').addEventListener('submit', event => {
  event.preventDefault();
  const account = getActiveAccount();
  if(!account || cart.length === 0){ closeCheckout(); return; }
  const profile = {
    name:document.getElementById('checkoutName').value.trim(),
    phone:document.getElementById('checkoutPhone').value.trim(),
    address:document.getElementById('checkoutAddress').value.trim()
  };
  if(!profile.name || !profile.phone || !profile.address) return;
  const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value || 'cod';
  const paymentSettings = getShopSettings();
  if(paymentMethod === 'gcash' && !paymentSettings.gcashNumber){
    showToast('GCash is not configured yet. Please choose Cash on Delivery.');
    return;
  }
  saveBuyerProfile(account.email, profile);
  const unavailableItem = cart.find(item => {
    const product = PRODUCTS.find(product => product.id === item.id);
    return !product || getSizeStock(product, item.size) < item.qty;
  });
  if(unavailableItem){
    showToast(`${unavailableItem.name} no longer has enough stock`);
    renderCart();
    return;
  }
  const totals = cartTotals();
  const order = {
    id: `GJ${Date.now()}`,
    customerName: profile.name,
    customerEmail: account.email,
    customerPhone: profile.phone,
    deliveryAddress: profile.address,
    items: cart.map(item => ({name:item.name, qty:item.qty, size:item.size, price:getCartItemPrice(item)})),
    total: totals.total,
    paymentMethod,
    status: 'Pending',
    createdAt: new Date().toISOString()
  };
  const orders = getOrders();
  orders.push(order);
  saveOrders(orders);
  const overrides = JSON.parse(localStorage.getItem(PRODUCT_OVERRIDES_KEY) || '{}');
  cart.forEach(item => {
    const product = PRODUCTS.find(product => product.id === item.id);
    if(product){
      product.stockBySize = {...product.stockBySize, [item.size]:getSizeStock(product, item.size) - item.qty};
      overrides[product.id] = {...product};
    }
  });
  localStorage.setItem(PRODUCT_OVERRIDES_KEY, JSON.stringify(overrides));
  cart = [];
  saveState();
  renderCart();
  renderProducts();
  closeCheckout();
  closeCart();
  if(paymentMethod === 'gcash'){
    const subject = encodeURIComponent(`GCash payment slip — Order #${order.id.slice(-6)}`);
    const body = encodeURIComponent(`Order #${order.id}\nCustomer: ${profile.name}\nAmount paid: ₱${totals.total.toFixed(2)}\n\nPlease attach your GCash transaction slip to this email.`);
    window.location.href = `mailto:${paymentSettings.paymentEmail || ADMIN_EMAIL}?subject=${subject}&body=${body}`;
    showToast('Order placed. Attach your GCash transaction slip to the email that opened.');
  } else {
    showToast('Order placed. You will be notified when it is processing.');
  }
});
document.addEventListener('keydown', event => {
  if(event.key !== 'Escape') return;
  if(document.getElementById('accountOverlay').classList.contains('active')) closeAccount();
  if(document.getElementById('checkoutOverlay').classList.contains('active')) closeCheckout();
});

/* ============================================================
   RENDER HELPERS
   ============================================================ */
function starString(rating){
  let s = '';
  for(let i=1;i<=5;i++) s += i<=rating ? '★' : '<span class="empty">★</span>';
  return s;
}

function productCardHTML(p){
  const isFav = wishlist.includes(p.id);
  const sale = getActiveSale();
  const inStock = isInStock(p);
  return `
  <div class="product-card" data-id="${p.id}" data-cat="${p.cat}">
    <div class="product-media" onclick="openQuickView(${p.id})">
      ${!inStock ? '<span class="badge out-of-stock">Out of stock</span>' : sale ? `<span class="badge sale">${sale.discount}% Off</span>` : p.badge ? `<span class="badge ${p.badge==='Sale'?'sale':''}">${p.badge}</span>` : ''}
      <button class="fav-btn ${isFav?'active':''}" onclick="event.stopPropagation();toggleWishlist(${p.id})" aria-label="Wishlist">
        <svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.7-10-9.3C.4 8 2 4 6 4c2.2 0 3.6 1.2 4.5 2.6C11.4 5.2 12.8 4 15 4c4 0 5.6 4 4 7.7-2.5 4.6-10 9.3-10 9.3z"/></svg>
      </button>
      <img src="${p.img}" alt="${p.name}" loading="lazy" onerror="this.onerror=null;this.src='https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=600&amp;q=80';">
      <div class="quick-add">Quick View</div>
    </div>
    <div class="product-info">
      <div class="p-cat">${p.cat}</div>
      <h3>${p.name}</h3>
      <p class="p-desc">${p.desc}</p>
      <div class="stars">${starString(p.rating)}</div>
      <div class="price-row">
        <div class="price-group">
          ${productPriceHTML(p)}
        </div>
        <button class="add-cart-icon" onclick="event.stopPropagation();addToCart(${p.id}, '${getDefaultAvailableSize(p)}')" aria-label="${inStock ? 'Add to cart' : 'Out of stock'}" ${inStock ? '' : 'disabled'}>
          <svg viewBox="0 0 24 24"><path d="M6 6h15l-1.5 9h-12z"/><path d="M6 6L4 3H2"/><circle cx="9" cy="20" r="1"/><circle cx="17" cy="20" r="1"/></svg>
        </button>
      </div>
    </div>
  </div>`;
}

function renderProducts(){
  let list = currentFilter==='all' ? [...PRODUCTS] : PRODUCTS.filter(p=>p.cat===currentFilter);
  if(currentSort==='low') list.sort((a,b)=>getProductPrice(a)-getProductPrice(b));
  else if(currentSort==='high') list.sort((a,b)=>getProductPrice(b)-getProductPrice(a));
  else if(currentSort==='rating') list.sort((a,b)=>b.rating-a.rating);
  else if(currentSort==='newest') list.sort((a,b)=>b.id-a.id);
  document.getElementById('productGrid').innerHTML = list.map(productCardHTML).join('');
}

function renderCategories(){
  document.getElementById('catGrid').innerHTML = PRODUCTS.map(product=>`
    <div class="cat-card" onclick="openQuickView(${product.id})">
      <img src="${product.img}" alt="${product.name}" loading="lazy" onerror="this.onerror=null;this.src='https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=600&amp;q=80';">
      <div class="cat-overlay">
        <span class="eyebrow">${product.cat} fragrance</span>
        <h3>${product.name}</h3>
      </div>
      <div class="arrow">→</div>
    </div>`).join('');
}

function moveCategoryCarousel(direction){
  const track = document.getElementById('catGrid');
  const card = track?.querySelector('.cat-card');
  if(!track || !card) return;
  const step = card.getBoundingClientRect().width + 24;
  const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
  if(direction > 0 && atEnd) track.scrollTo({left:0, behavior:'smooth'});
  else track.scrollBy({left:direction * step, behavior:'smooth'});
}

function renderWhyUs(){
  document.getElementById('whyGrid').innerHTML = WHY_US.map(w=>`
    <div class="why-item">
      <svg class="why-icon" viewBox="0 0 24 24">${w.icon}</svg>
      <h4>${w.title}</h4>
      <p>${w.text}</p>
    </div>`).join('');
}

function filterFromCategory(cat){
  currentFilter = cat==='all' ? 'all' : cat;
  document.querySelectorAll('.chip').forEach(c=>c.classList.toggle('active', c.dataset.filter===currentFilter));
  renderProducts();
  document.getElementById('shop').scrollIntoView({behavior:'smooth'});
}

/* ============================================================
   CART LOGIC
   ============================================================ */
function addToCart(id, size="55ml", qty=1){
  const p = PRODUCTS.find(x=>x.id===id);
  if(!p) return;
  if(!isInStock(p, size)){ showToast(`${p.name} in ${size} is currently out of stock`); return; }
  const key = id + '_' + size;
  const existing = cart.find(c=>c.key===key);
  const availableStock = getSizeStock(p, size);
  if((existing?.qty || 0) + qty > availableStock){
    showToast(`Only ${availableStock} ${p.name} (${size}) item${availableStock === 1 ? '' : 's'} left in stock`);
    return;
  }
  if(existing) existing.qty += qty;
  else cart.push({ key, id, name:p.name, price:getProductPrice(p), img:p.img, size, qty });
  saveState();
  renderCart();
  showToast(`${p.name} added to bag`);
}

function removeFromCart(key){
  cart = cart.filter(c=>c.key!==key);
  saveState();
  renderCart();
}

function changeQty(key, delta){
  const item = cart.find(c=>c.key===key);
  if(!item) return;
  item.qty += delta;
  if(item.qty<=0) return removeFromCart(key);
  saveState();
  renderCart();
}

function getCartItemPrice(item){
  const product = PRODUCTS.find(product => product.id === item.id);
  return product ? getProductPrice(product) : item.price;
}
function cartTotals(){
  const subtotal = cart.reduce((sum,c)=>sum+getCartItemPrice(c)*c.qty,0);
  const shipping = subtotal>0 && subtotal<150 ? 12 : 0;
  return { subtotal, shipping, total: subtotal+shipping };
}

function renderCart(){
  renderCartView('bag');
}

function renderOrdersTab(){
  const wrap = document.getElementById('cartItems');
  const account = getActiveAccount();
  if(!account){
    wrap.innerHTML = `<div class="cart-empty">Sign in to see your orders.</div>`;
    return;
  }
  const orders = getOrders().filter(order => order.customerEmail === account.email).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
  if(!orders.length){
    wrap.innerHTML = `<div class="cart-empty">You haven't placed any orders yet.</div>`;
    return;
  }
  wrap.innerHTML = `<div class="cart-orders-list">${orders.map(order => `
      <div class="cart-order">
        <div class="cart-order-header">
          <strong>Order #${escapeHtml(order.id.slice(-6))}</strong>
          <span class="order-status ${order.status.toLowerCase()}">${escapeHtml(order.status)}</span>
        </div>
        <div class="cart-order-details">
          ${escapeHtml(formatOrderDate(order.createdAt))} · ₱${Number(order.total).toFixed(2)}<br>
          ${escapeHtml(order.deliveryAddress || 'No delivery address')}<br>
          ${escapeHtml(order.customerPhone || 'No phone')}<br>
          ${order.items.map(item => `${escapeHtml(item.name)} × ${item.qty}`).join(', ')}
        </div>
      </div>`).join('')}</div>`;
}

function renderCartView(tab){
  document.querySelectorAll('.cart-tab').forEach(button => button.classList.toggle('active', button.dataset.tab===tab));
  document.getElementById('cartFoot').style.display = tab === 'bag' ? 'block' : 'none';
  if(tab === 'bag'){
    const wrap = document.getElementById('cartItems');
    const countEl = document.getElementById('cartCount');
    const totalItems = cart.reduce((s,c)=>s+c.qty,0);
    countEl.textContent = totalItems;

    if(cart.length===0){
      wrap.innerHTML = `<div class="cart-empty">Your bag is empty.<br>Find a scent for tonight.</div>`;
    } else {
      wrap.innerHTML = cart.map(c=>`
        <div class="cart-item">
          <img src="${c.img}" alt="${c.name}">
          <div class="cart-item-info">
            <h4>${c.name}</h4>
            <div class="ci-meta">${c.size}</div>
            <div class="qty-control">
              <button onclick="changeQty('${c.key}',-1)">−</button>
              <span>${c.qty}</span>
              <button onclick="changeQty('${c.key}',1)">+</button>
              <span class="ci-remove" onclick="removeFromCart('${c.key}')">Remove</span>
            </div>
          </div>
          <div class="ci-price">₱${(getCartItemPrice(c)*c.qty).toFixed(2)}</div>
        </div>`).join('');
    }

    const t = cartTotals();
    document.getElementById('cartSubtotal').textContent = `₱${t.subtotal.toFixed(2)}`;
    document.getElementById('cartShipping').textContent = t.shipping===0 ? 'Free' : `₱${t.shipping.toFixed(2)}`;
    document.getElementById('cartTotal').textContent = `₱${t.total.toFixed(2)}`;
  } else {
    renderOrdersTab();
  }
}

document.getElementById('cartToggle').onclick = () => openCart();
document.getElementById('cartClose').onclick = () => closeCart();
document.getElementById('cartOverlay').onclick = () => closeCart();
document.querySelectorAll('.cart-tab').forEach(button => {
  button.addEventListener('click', () => renderCartView(button.dataset.tab));
});
function openCart(){ document.getElementById('cartSidebar').classList.add('active'); document.getElementById('cartOverlay').classList.add('active'); }
function closeCart(){ document.getElementById('cartSidebar').classList.remove('active'); document.getElementById('cartOverlay').classList.remove('active'); }

document.getElementById('couponApply').onclick = () => {
  const code = document.getElementById('couponInput').value.trim().toUpperCase();
  if(code==='NOCT10') showToast('Coupon applied — 10% off at checkout');
  else if(code) showToast('That code isn\'t valid');
};

function openCheckout(){
  if(cart.length===0){ showToast('Your bag is empty'); return; }
  const account = getActiveAccount();
  if(!account){
    showToast('Please sign in before placing your order');
    openAccount();
    return;
  }
  const profile = getBuyerProfile(account.email);
  document.getElementById('checkoutName').value = profile.name || account.name || '';
  document.getElementById('checkoutPhone').value = profile.phone || '';
  document.getElementById('checkoutAddress').value = profile.address || '';
  document.getElementById('checkoutOrderTotal').textContent = `₱${cartTotals().total.toFixed(2)}`;
  updateGcashDetails();
  document.getElementById('checkoutOverlay').classList.add('active');
  document.getElementById('checkoutOverlay').setAttribute('aria-hidden', 'false');
  setTimeout(() => document.getElementById('checkoutName').focus(), 150);
}
function closeCheckout(){
  const overlay = document.getElementById('checkoutOverlay');
  overlay.classList.remove('active');
  overlay.setAttribute('aria-hidden', 'true');
}
document.getElementById('checkoutBtn').onclick = openCheckout;

/* ============================================================
   WISHLIST
   ============================================================ */
function toggleWishlist(id){
  const p = PRODUCTS.find(x=>x.id===id);
  if(wishlist.includes(id)){
    wishlist = wishlist.filter(w=>w!==id);
    showToast(`${p.name} removed from wishlist`);
  } else {
    wishlist.push(id);
    showToast(`${p.name} added to wishlist`);
  }
  saveState();
  renderProducts();
}

/* ============================================================
   QUICK VIEW MODAL
   ============================================================ */
function openQuickView(id){
  const p = PRODUCTS.find(x=>x.id===id);
  const images = getProductImages(p);
  const box = document.getElementById('modalBox');
  box.innerHTML = `
    <button class="modal-close" onclick="closeModal()">✕</button>
    <div class="modal-media" aria-label="Product image gallery">
      <img class="gallery-main-image" src="${escapeHtml(images[0])}" alt="${escapeHtml(p.name)} — image 1 of ${images.length}">
      ${images.length > 1 ? `
        <button class="gallery-nav gallery-prev" type="button" aria-label="Previous product image">&lsaquo;</button>
        <button class="gallery-nav gallery-next" type="button" aria-label="Next product image">&rsaquo;</button>
        <div class="gallery-thumbnails" aria-label="Choose product image">
          ${images.map((image, index) => `<button class="gallery-thumb ${index === 0 ? 'active' : ''}" type="button" data-image-index="${index}" aria-label="Show image ${index + 1}" aria-current="${index === 0 ? 'true' : 'false'}"><img src="${escapeHtml(image)}" alt=""></button>`).join('')}
        </div>` : ''}
    </div>
    <div class="modal-info">
      <div class="p-cat">${p.cat}</div>
      <h2>${p.name}</h2>
      <div class="stars">${starString(p.rating)}</div>
      <div class="m-price">
        ${productPriceHTML(p)}
      </div>
      <p class="modal-desc">${p.desc}</p>
      <div class="pyramid">
        <div class="pyramid-row"><span class="pyramid-tier">Top</span><span class="pyramid-notes">${p.notes.top}</span></div>
        <div class="pyramid-row"><span class="pyramid-tier">Heart</span><span class="pyramid-notes">${p.notes.heart}</span></div>
        <div class="pyramid-row"><span class="pyramid-tier">Base</span><span class="pyramid-notes">${p.notes.base}</span></div>
      </div>
      <div class="size-options">
        ${PRODUCT_SIZES.map(size => `<button class="size-opt ${size === '55ml' ? 'active' : ''} ${isInStock(p, size) ? '' : 'unavailable'}" data-size="${size}">${size}${isInStock(p, size) ? '' : ' · Out of stock'}</button>`).join('')}
      </div>
      <div class="modal-actions">
        <div class="qty-control modal-qty">
          <button onclick="modalQtyChange(-1)">−</button>
          <span id="modalQty">1</span>
          <button onclick="modalQtyChange(1)">+</button>
        </div>
        <button class="btn btn-outline" data-modal-purchase="cart" onclick="modalAddToCart(${p.id})">Add to Cart</button>
        <button class="btn btn-gold" data-modal-purchase="buy" onclick="modalBuyNow(${p.id})">Buy Now</button>
      </div>
    </div>`;
  box.querySelectorAll('.size-opt').forEach(btn=>{
    btn.onclick = () => {
      box.querySelectorAll('.size-opt').forEach(button=>button.classList.remove('active'));
      btn.classList.add('active');
      updateQuickViewStock(p, box);
    };
  });
  if(images.length > 1){
    let imageIndex = 0;
    const mainImage = box.querySelector('.gallery-main-image');
    const showImage = index => {
      imageIndex = (index + images.length) % images.length;
      mainImage.src = images[imageIndex];
      mainImage.alt = `${p.name} — image ${imageIndex + 1} of ${images.length}`;
      box.querySelectorAll('.gallery-thumb').forEach((thumb, thumbIndex) => {
        const active = thumbIndex === imageIndex;
        thumb.classList.toggle('active', active);
        thumb.setAttribute('aria-current', String(active));
      });
    };
    box.querySelector('.gallery-prev').onclick = () => showImage(imageIndex - 1);
    box.querySelector('.gallery-next').onclick = () => showImage(imageIndex + 1);
    box.querySelectorAll('.gallery-thumb').forEach(thumb => {
      thumb.onclick = () => showImage(Number(thumb.dataset.imageIndex));
    });
  }
  updateQuickViewStock(p, box);
  document.getElementById('modalOverlay').classList.add('active');
}
function updateQuickViewStock(product, box){
  const size = box.querySelector('.size-opt.active').dataset.size;
  const available = isInStock(product, size);
  box.querySelectorAll('[data-modal-purchase], .modal-qty button').forEach(button => { button.disabled = !available; });
  const cartButton = box.querySelector('[data-modal-purchase="cart"]');
  if(cartButton) cartButton.textContent = available ? 'Add to Cart' : `${size} Out of Stock`;
}
let modalQty = 1;
function modalQtyChange(delta){
  modalQty = Math.max(1, modalQty+delta);
  document.getElementById('modalQty').textContent = modalQty;
}
function modalAddToCart(id){
  const size = document.querySelector('.size-opt.active').dataset.size;
  const product = PRODUCTS.find(product => product.id === id);
  if(!product || !isInStock(product, size)) return;
  addToCart(id, size, modalQty);
  closeModal();
}
function modalBuyNow(id){
  modalAddToCart(id);
  openCart();
}
function closeModal(){
  document.getElementById('modalOverlay').classList.remove('active');
  modalQty = 1;
}
document.getElementById('modalOverlay').addEventListener('click', e=>{
  if(e.target.id==='modalOverlay') closeModal();
});

/* ============================================================
   FILTERS + SORT
   ============================================================ */
document.getElementById('filterGroup').addEventListener('click', e=>{
  if(!e.target.classList.contains('chip')) return;
  document.querySelectorAll('.chip').forEach(c=>c.classList.remove('active'));
  e.target.classList.add('active');
  currentFilter = e.target.dataset.filter;
  renderProducts();
});
document.getElementById('sortSelect').addEventListener('change', e=>{
  currentSort = e.target.value;
  renderProducts();
});

/* ============================================================
   SEARCH
   ============================================================ */
const searchOverlay = document.getElementById('searchOverlay');
document.getElementById('searchToggle').onclick = () => {
  searchOverlay.classList.add('active');
  document.getElementById('searchInput').focus();
};
document.getElementById('searchClose').onclick = () => searchOverlay.classList.remove('active');
document.getElementById('searchInput').addEventListener('input', e=>{
  const q = e.target.value.trim().toLowerCase();
  const results = document.getElementById('searchResults');
  if(!q){ results.innerHTML=''; return; }
  const matches = PRODUCTS.filter(p=>p.name.toLowerCase().includes(q) || p.cat.includes(q) || p.desc.toLowerCase().includes(q));
  results.innerHTML = matches.length ? matches.map(p=>`
    <div class="search-result-item" onclick="closeSearchAndOpen(${p.id})">
      <img src="${p.img}" alt="${p.name}" loading="lazy" onerror="this.onerror=null;this.src='https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?w=600&amp;q=80';">
      <span class="sr-name">${p.name}</span>
      <span class="sr-price">₱${getProductPrice(p).toFixed(2)}</span>
    </div>`).join('') : `<p style="color:var(--cream-dim);text-align:center;">No fragrances found.</p>`;
});
function closeSearchAndOpen(id){
  searchOverlay.classList.remove('active');
  openQuickView(id);
}

/* ============================================================
   COUNTDOWN TIMER
   ============================================================ */
let wasSaleActive = Boolean(getActiveSale());
function updateCountdown(){
  const sale = getActiveSale();
  if(!sale){
    if(wasSaleActive){
      wasSaleActive = false;
      renderProducts();
      renderCart();
    }
    updateSaleBanner();
    return;
  }
  wasSaleActive = true;
  const now = new Date().getTime();
  let diff = sale.endsAt - now;
  if(diff<0) diff=0;
  const d = Math.floor(diff/(1000*60*60*24));
  const h = Math.floor((diff/(1000*60*60))%24);
  const m = Math.floor((diff/(1000*60))%60);
  const s = Math.floor((diff/1000)%60);
  document.getElementById('cdDays').textContent = String(d).padStart(2,'0');
  document.getElementById('cdHours').textContent = String(h).padStart(2,'0');
  document.getElementById('cdMins').textContent = String(m).padStart(2,'0');
  document.getElementById('cdSecs').textContent = String(s).padStart(2,'0');
}
updateCountdown();
setInterval(updateCountdown, 1000);

/* ============================================================
   NEWSLETTER
   ============================================================ */
const newsletterForm = document.getElementById('newsletterForm');
const newsletterEmail = document.getElementById('newsletterEmail');
const newsletterMsg = document.getElementById('newsletterMsg');

if(newsletterForm && newsletterEmail && newsletterMsg){
  newsletterForm.addEventListener('submit', e=>{
    e.preventDefault();
    const email = newsletterEmail.value;
    newsletterMsg.textContent = `You're in. A confirmation is on its way to ${email}.`;
    newsletterForm.reset();
  });
}

/* ============================================================
   TOASTS
   ============================================================ */
function showToast(msg){
  const wrap = document.getElementById('toastWrap');
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg><span>${msg}</span>`;
  wrap.appendChild(t);
  requestAnimationFrame(()=>t.classList.add('show'));
  setTimeout(()=>{ t.classList.remove('show'); setTimeout(()=>t.remove(), 400); }, 3000);
}

/* ============================================================
   NAV SCROLL + MOBILE TOGGLE
   ============================================================ */
let ignoreFooterBottomUntil = 0;
let lastScrollY = window.scrollY || 0;

window.addEventListener('scroll', ()=>{
  const nav = document.getElementById('navbar');
  const backTop = document.getElementById('backTop');
  const footerBottom = document.querySelector('.footer-bottom');
  const currentScroll = window.scrollY;

  nav.classList.toggle('scrolled', currentScroll>40);
  backTop.classList.toggle('show', currentScroll>600);

  if(footerBottom){
    if(Date.now() < ignoreFooterBottomUntil){
      lastScrollY = currentScroll;
      return;
    }
    const scrollingDown = currentScroll > lastScrollY;
    footerBottom.classList.toggle('visible', currentScroll>40 && scrollingDown);
  }

  lastScrollY = currentScroll;
});
const navToggle = document.getElementById('navToggle');
const navLinks = document.getElementById('navLinks');
navToggle.setAttribute('aria-expanded', 'false');
navToggle.onclick = () => {
  const isOpen = navLinks.classList.toggle('active');
  navToggle.setAttribute('aria-expanded', String(isOpen));
};
document.querySelectorAll('.nav-links a').forEach(a=>{
  a.addEventListener('click', e=>{
    navLinks.classList.remove('active');
    navToggle.setAttribute('aria-expanded', 'false');
    if(a.getAttribute('href') === '#contact'){
      e.preventDefault();
      document.body.classList.add('contact-view');
      const contactSection = document.getElementById('contact');
      const bannerSection = document.querySelector('.offer-banner');
      if(contactSection && bannerSection){
        // The sale banner is part of the contact destination: place it at the
        // top of the view so the contact details remain directly below it.
        const navHeight = document.getElementById('navbar').offsetHeight;
        const targetTop = Math.max(0, bannerSection.offsetTop - navHeight);
        window.scrollTo({ top: targetTop, behavior: 'smooth' });
        history.pushState(null, '', '#contact');
      }
      const footerBottom = document.querySelector('.footer-bottom');
      if(footerBottom){
        footerBottom.classList.remove('visible');
      }
      ignoreFooterBottomUntil = Date.now() + 400;
      lastScrollY = window.scrollY;
    } else {
      document.body.classList.remove('contact-view');
    }
  });
});
window.addEventListener('resize', () => {
  if(window.innerWidth > 760){
    navLinks.classList.remove('active');
    navToggle.setAttribute('aria-expanded', 'false');
  }
});
if(window.location.hash === '#contact') document.body.classList.add('contact-view');
document.getElementById('backTop').onclick = () => window.scrollTo({top:0, behavior:'smooth'});

/* ============================================================
   BUTTON RIPPLE
   ============================================================ */
document.querySelectorAll('.btn').forEach(btn=>{
  btn.addEventListener('click', function(e){
    const rect = this.getBoundingClientRect();
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.left = (e.clientX-rect.left)+'px';
    ripple.style.top = (e.clientY-rect.top)+'px';
    this.appendChild(ripple);
    setTimeout(()=>ripple.remove(), 650);
  });
});

/* ============================================================
   SCROLL REVEAL
   ============================================================ */
const revealObserver = new IntersectionObserver(entries=>{
  entries.forEach(entry=>{
    if(entry.isIntersecting) entry.target.classList.add('is-visible');
  });
}, {threshold:0.12});
document.querySelectorAll('.reveal').forEach(el=>revealObserver.observe(el));

/* ============================================================
   SCROLL POSITION MEMORY
   ============================================================ */
function saveScrollPosition(){
  sessionStorage.setItem('gj_scroll_y', String(window.scrollY));
}

function restoreScrollPosition(){
  const savedY = Number(sessionStorage.getItem('gj_scroll_y'));
  if(!Number.isNaN(savedY) && savedY > 0){
    setTimeout(()=>{
      window.scrollTo({ top: savedY, behavior: 'auto' });
      document.documentElement.scrollTop = savedY;
      document.body.scrollTop = savedY;
    }, 60);
  } else {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

window.addEventListener('scroll', saveScrollPosition, { passive: true });
window.addEventListener('beforeunload', saveScrollPosition);

/* ============================================================
   INIT
   ============================================================ */
renderCategories();
renderProducts();
renderWhyUs();
updateAccountButton();
if(new URLSearchParams(window.location.search).get('account') === 'signin'){
  window.history.replaceState({}, '', window.location.pathname);
  openAccount();
}

document.getElementById('categoryPrev')?.addEventListener('click', () => moveCategoryCarousel(-1));
document.getElementById('categoryNext')?.addEventListener('click', () => moveCategoryCarousel(1));
setInterval(() => moveCategoryCarousel(1), 5000);
renderCart();

const loader = document.getElementById('loader');
const hideLoader = ()=>{
  if(loader){
    loader.classList.add('hidden');
  }
  requestAnimationFrame(restoreScrollPosition);
};
if(document.readyState === 'complete'){
  setTimeout(hideLoader, 100);
} else {
  window.addEventListener('load', ()=>{
    setTimeout(hideLoader, 100);
  });
}
setTimeout(()=>{
  if(loader && !loader.classList.contains('hidden')){
    loader.classList.add('hidden');
  }
}, 2000);
