// app.js
// Replace with your Supabase project details
const SUPABASE_URL = 'https://YOUR_SUPABASE_URL.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

const supabase = supabaseJs.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---- Helper UI elements ----
const authSection = document.getElementById('auth-section');
const shopSection = document.getElementById('shop-section');
const userGreet = document.getElementById('user-greet');
const btnLogout = document.getElementById('btn-logout');

const loginEmail = document.getElementById('login-email');
const loginPassword = document.getElementById('login-password');
const btnLogin = document.getElementById('btn-login');

const signupName = document.getElementById('signup-name');
const signupEmail = document.getElementById('signup-email');
const signupPassword = document.getElementById('signup-password');
const btnSignup = document.getElementById('btn-signup');

const productsList = document.getElementById('products-list');
const cartItemsEl = document.getElementById('cart-items');
const cartTotalEl = document.getElementById('cart-total');
const btnCheckout = document.getElementById('btn-checkout');
const checkoutCard = document.getElementById('checkout-card');
const checkoutAddress = document.getElementById('checkout-address');
const btnPlaceOrder = document.getElementById('btn-place-order');
const btnCancelCheckout = document.getElementById('btn-cancel-checkout');
const checkoutMsg = document.getElementById('checkout-msg');
const adminCard = document.getElementById('admin-card');
const ordersListEl = document.getElementById('orders-list');
const orderTracking = document.getElementById('order-tracking');

let currentUser = null;
let profile = null;
let cart = {}; // {product_id: {product, qty}}
let realtimeChannel = null;
let ordersSubscription = null;

// ---- Auth ----
btnLogin.addEventListener('click', async () => {
  const email = loginEmail.value.trim();
  const password = loginPassword.value;
  if (!email || !password) return alert('Enter email and password.');
  btnLogin.disabled = true;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  btnLogin.disabled = false;
  if (error) return alert('Login error: ' + error.message);
  // signed in; onAuthStateChange will handle UI
});

btnSignup.addEventListener('click', async () => {
  const name = signupName.value.trim();
  const email = signupEmail.value.trim();
  const password = signupPassword.value;
  if (!name || !email || !password) return alert('Please fill name, email and password.');
  btnSignup.disabled = true;
  const { data, error } = await supabase.auth.signUp({ email, password });
  btnSignup.disabled = false;
  if (error) return alert('Sign up error: ' + error.message);
  // Create profile row
  // Wait a second for user to be available
  setTimeout(async () => {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;
    await supabase.from('profiles').upsert({ id: user.id, full_name: name, is_admin: false });
    alert('Account created. Please check your email to confirm (if email confirmations enabled). Then login.');
  }, 800);
});

btnLogout.addEventListener('click', async () => {
  await supabase.auth.signOut();
});

// Listen for auth changes
supabase.auth.onAuthStateChange(async (event, session) => {
  currentUser = session?.user ?? null;
  if (currentUser) {
    // fetch profile
    const { data: p } = await supabase.from('profiles').select('*').eq('id', currentUser.id).single();
    profile = p ?? null;
    showShopView();
    userGreet.textContent = `Hi, ${profile?.full_name ?? currentUser.email}`;
    btnLogout.classList.remove('hidden');
    authSection.classList.add('hidden');
    shopSection.classList.remove('hidden');
    // load products and open realtime orders
    await loadProducts();
    setupRealtimeOrders();
  } else {
    profile = null;
    currentUser = null;
    userGreet.textContent = 'Not logged in';
    btnLogout.classList.add('hidden');
    authSection.classList.remove('hidden');
    shopSection.classList.add('hidden');
    cleanupRealtime();
  }
});

// ---- Load products ----
async function loadProducts() {
  const { data, error } = await supabase.from('products').select('*').order('created_at', { ascending: false });
  if (error) return console.error('Products load error', error);
  productsList.innerHTML = '';
  data.forEach(p => {
    const card = document.createElement('div');
    card.className = 'product-card';
    card.innerHTML = `
      <img src="${p.image_url ?? 'https://images.unsplash.com/photo-1601004890684-d8cbf643f5f2?q=80&w=800&auto=format&fit=crop'}" alt="${escapeHtml(p.name)}" />
      <div class="product-info">
        <h4>${escapeHtml(p.name)}</h4>
        <div class="muted">Price: ${p.price} PKR</div>
        <p class="muted small">${escapeHtml(p.description ?? '')}</p>
      </div>
      <div>
        <div class="qty-control">
          <button data-action="decr" class="btn">-</button>
          <span class="qty-display">1</span>
          <button data-action="incr" class="btn">+</button>
          <button data-action="add" class="btn primary">Add</button>
        </div>
      </div>
    `;
    // attach behavior
    const btns = card.querySelectorAll('button');
    const qtyDisplay = card.querySelector('.qty-display');
    let qty = 1;
    btns.forEach(b => {
      const action = b.getAttribute('data-action');
      b.addEventListener('click', () => {
        if (action === 'decr') { qty = Math.max(1, qty - 1); qtyDisplay.textContent = qty; }
        if (action === 'incr') { qty++; qtyDisplay.textContent = qty; }
        if (action === 'add') {
          addToCart(p, qty);
        }
      });
    });
    productsList.appendChild(card);
  });
}

// ---- Cart functions ----
function addToCart(product, qty) {
  if (cart[product.id]) cart[product.id].qty += qty;
  else cart[product.id] = { product, qty };
  renderCart();
}

function renderCart() {
  cartItemsEl.innerHTML = '';
  let total = 0;
  const keys = Object.keys(cart);
  if (keys.length === 0) cartItemsEl.innerHTML = '<div class="muted">Cart is empty.</div>';
  keys.forEach(id => {
    const row = document.createElement('div');
    const item = cart[id];
    const subtotal = item.product.price * item.qty;
    total += subtotal;
    row.className = 'cart-row';
    row.innerHTML = `
      <div style="flex:1">
        <div style="font-weight:600">${escapeHtml(item.product.name)}</div>
        <div class="muted small">${item.qty} x ${item.product.price} = ${subtotal} PKR</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
        <div>
          <button data-action="minus" class="btn">-</button>
          <button data-action="plus" class="btn">+</button>
        </div>
        <button data-action="remove" class="btn">Remove</button>
      </div>
    `;
    // events
    row.querySelectorAll('button').forEach(btn => {
      const action = btn.getAttribute('data-action');
      btn.addEventListener('click', () => {
        if (action === 'minus') {
          item.qty = Math.max(1, item.qty - 1);
          if (item.qty === 0) delete cart[id];
        } else if (action === 'plus') {
          item.qty++;
        } else if (action === 'remove') {
          delete cart[id];
        }
        renderCart();
      });
    });
    cartItemsEl.appendChild(row);
  });
  cartTotalEl.textContent = total;
  btnCheckout.disabled = keys.length === 0;
}

// Checkout flow
btnCheckout.addEventListener('click', () => {
  checkoutCard.classList.remove('hidden');
  btnCheckout.disabled = true;
});

btnCancelCheckout.addEventListener('click', () => {
  checkoutCard.classList.add('hidden');
  btnCheckout.disabled = false;
});

btnPlaceOrder.addEventListener('click', async () => {
  if (!currentUser) return alert('Please login first.');
  const address = checkoutAddress.value.trim();
  if (!address) return alert('Address is required.');
  btnPlaceOrder.disabled = true;
  checkoutMsg.textContent = 'Placing order...';
  try {
    // Build order payload
    const items = Object.values(cart).map(ci => ({
      product_id: ci.product.id,
      unit_price: ci.product.price,
      quantity: ci.qty,
      subtotal: ci.product.price * ci.qty
    }));
    const total = items.reduce((s,i)=>s+i.subtotal,0);
    const orderPayload = {
      user_id: currentUser.id,
      total,
      address,
      status: 'Received'
    };
    // Insert order row
    let { data: orderData, error: orderError } = await supabase.from('orders').insert(orderPayload).select().single();
    if (orderError) throw orderError;
    const orderId = orderData.id;
    // Insert order_items
    const itemsToInsert = items.map(it => ({ ...it, order_id: orderId }));
    const { error: oiError } = await supabase.from('order_items').insert(itemsToInsert);
    if (oiError) throw oiError;
    // Optionally save address in addresses table
    await supabase.from('addresses').insert({ user_id: currentUser.id, address }).select();
    // success
    checkoutMsg.textContent = 'Order placed! Order ID: ' + orderId;
    cart = {};
    renderCart();
    checkoutCard.classList.add('hidden');
    btnCheckout.disabled = false;
    // show tracking
    displayOrderTracking(orderData);
  } catch (err) {
    console.error(err);
    alert('Order failed: ' + (err.message || JSON.stringify(err)));
  } finally {
    btnPlaceOrder.disabled = false;
  }
});

// ---- Admin / Orders ----
function showShopView() {
  authSection.classList.add('hidden');
  shopSection.classList.remove('hidden');
  // If admin, show admin card
  if (profile?.is_admin) {
    adminCard.classList.remove('hidden');
    loadOrdersForAdmin();
  } else {
    adminCard.classList.add('hidden');
  }
}

async function loadOrdersForAdmin() {
  const { data, error } = await supabase.from('orders').select('*, order_items(*)').order('created_at', { ascending: false });
  if (error) return console.error(error);
  renderOrders(data);
}

function renderOrders(orders) {
  ordersListEl.innerHTML = '';
  orders.forEach(o => {
    const div = document.createElement('div');
    div.className = 'order-card';
    div.innerHTML = `
      <div class="order-row">
        <div>
          <div style="font-weight:700">Order #${o.id} — ${o.total} PKR</div>
          <div class="muted small">${new Date(o.created_at).toLocaleString()}</div>
          <div class="muted">Address: ${escapeHtml(o.address)}</div>
          <div class="muted">Customer: ${escapeHtml(o.user_id)}</div>
          <div style="margin-top:6px">Items: ${o.order_items?.map(i=>`${escapeHtml(i.quantity + 'x ' + i.product_id)}`).join(', ')}</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-end">
          <div class="status-badge">${escapeHtml(o.status)}</div>
          <div class="top-actions">
            <button class="btn" data-action="set" data-status="Preparing" data-id="${o.id}">Preparing</button>
            <button class="btn" data-action="set" data-status="Out for Delivery" data-id="${o.id}">Out</button>
            <button class="btn" data-action="set" data-status="Delivered" data-id="${o.id}">Delivered</button>
          </div>
        </div>
      </div>
    `;
    // attach events
    div.querySelectorAll('button[data-action="set"]').forEach(b => {
      b.addEventListener('click', async () => {
        const orderId = b.getAttribute('data-id');
        const status = b.getAttribute('data-status');
        b.disabled = true;
        const { error } = await supabase.from('orders').update({ status }).eq('id', orderId);
        if (error) alert('Update failed: ' + error.message);
        b.disabled = false;
      });
    });
    ordersListEl.appendChild(div);
  });
}

// When an order is placed by a customer, display basic tracking
function displayOrderTracking(order) {
  orderTracking.innerHTML = `
    <div style="font-weight:700">Order #${order.id}</div>
    <div class="muted">Status: <span id="tracking-status">${escapeHtml(order.status)}</span></div>
  `;
}

// ---- Realtime subscriptions ----
function setupRealtimeOrders() {
  if (ordersSubscription) return;
  // Subscribe to orders changes
  ordersSubscription = supabase.channel('public:orders')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, payload => {
      // If admin, reload orders; if current user, update tracking
      if (profile?.is_admin) {
        loadOrdersForAdmin();
      } else if (currentUser && payload.record && payload.record.user_id === currentUser.id) {
        // update tracking UI
        const statusEl = document.getElementById('tracking-status');
        if (statusEl) statusEl.textContent = payload.record.status;
        orderTracking.innerHTML = `<div style="font-weight:700">Order #${payload.record.id}</div>
          <div class="muted">Status: ${escapeHtml(payload.record.status)}</div>`;
      }
    })
    .subscribe();
}

function cleanupRealtime() {
  if (ordersSubscription) {
    supabase.removeChannel(ordersSubscription).then(()=>{ ordersSubscription = null; });
  }
}

// small helper
function escapeHtml(s){ if (!s && s!==0) return ''; return String(s).replace(/[&<>"']/g, c=> ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
