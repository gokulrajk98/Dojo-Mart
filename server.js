const express = require('express'), cors = require('cors'), jwt = require('jsonwebtoken'), path = require('path');
const app = express();
app.use(cors());
app.use(express.json());
const SECRET = process.env.JWT_SECRET || 'dev-secret';
const R = n => Math.round(n * 100) / 100;

const seed = () => ({
  users: [
    { id: 1, name: 'Test User', email: 'user@test.com', password: 'Test@123', role: 'customer' },
    { id: 2, name: 'Admin', email: 'admin@test.com', password: 'Admin@123', role: 'admin' },
    { id: 3, name: 'Locked User', email: 'locked@test.com', password: 'Test@123', role: 'customer', locked: true }
  ],
  products: [
    ['Trail Backpack','Bags',59.99,'🎒',1],['Insulated Bottle','Kitchen',24.5,'🍶',1],['Wireless Earbuds','Electronics',79,'🎧',1],
    ['Desk Lamp','Home',34.25,'💡',0],['Running Shoes','Clothing',92,'👟',1],['Cast Iron Pan','Kitchen',41,'🍳',1],
    ['Mechanical Keyboard','Electronics',119.99,'⌨️',1],['Wool Beanie','Clothing',18,'🧢',1],['Yoga Mat','Clothing',29,'🧘',1],
    ['Coffee Grinder','Kitchen',46,'☕',1],['Phone Stand','Electronics',12.99,'📱',1],['Throw Blanket','Home',38,'🛋️',1]
  ].map((p, i) => ({ id: i + 1, name: p[0], category: p[1], price: p[2], emoji: p[3], inStock: !!p[4] })),
  carts: {}, orders: [], nextOrder: 1001, nextProduct: 13
});
let db = seed();
let chaos = { delayMs: 0, failRate: 0, sessionTtl: 3600 };

// ---- helpers
const auth = role => (req, res, next) => {
  try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET); }
  catch { return res.status(401).json({ error: 'Unauthorized' }); }
  if (role && req.user.role !== role) return res.status(403).json({ error: 'Forbidden' });
  next();
};
const cartOf = uid => (db.carts[uid] ||= { items: {}, coupon: null });
function totals(cart, shipping = 'standard') {
  let sub = 0;
  const items = Object.entries(cart.items).map(([id, qty]) => ({ product: db.products.find(p => p.id == id), qty }))
    .filter(i => i.product).map(i => { sub += i.product.price * i.qty; return i; });
  const disc = cart.coupon === 'SAVE10' ? sub * 0.1 : 0;
  const ship = !sub ? 0 : (sub - disc >= 100 ? 0 : 7.5) + (shipping === 'express' ? 12 : 0);
  const tax = (sub - disc) * 0.08;
  return { items, coupon: cart.coupon, subtotal: R(sub), discount: R(disc), shipping: R(ship), tax: R(tax), total: R(sub - disc + ship + tax) };
}

// ---- test/ops endpoints (no auth, for automation setup/teardown)
app.get('/api/health', (_q, res) => res.json({ status: 'ok' }));
app.post('/api/test/reset', (_q, res) => { db = seed(); chaos = { delayMs: 0, failRate: 0, sessionTtl: 3600 }; res.json({ reset: true }); });
app.get('/api/test/chaos', (_q, res) => res.json(chaos));
app.post('/api/test/chaos', (req, res) => {
  const { delayMs, failRate, sessionTtl } = req.body || {};
  if (delayMs !== undefined) chaos.delayMs = Math.max(0, +delayMs || 0);
  if (failRate !== undefined) chaos.failRate = Math.min(1, Math.max(0, +failRate || 0));
  if (sessionTtl !== undefined) chaos.sessionTtl = Math.max(1, +sessionTtl || 3600);
  res.json(chaos);
});

// ---- fault injection on data routes
app.use(['/api/products', '/api/cart', '/api/orders'], async (_q, res, next) => {
  if (chaos.delayMs) await new Promise(r => setTimeout(r, chaos.delayMs));
  if (Math.random() < chaos.failRate) return res.status(500).json({ error: 'Internal server error (injected)' });
  next();
});

// ---- auth
app.post('/api/auth/register', (req, res) => {
  const { name = '', email = '', password = '' } = req.body || {}, details = {};
  if (name.trim().length < 2) details.name = 'Name must be at least 2 characters';
  if (!/^\S+@\S+\.\S+$/.test(email)) details.email = 'Enter a valid email';
  if (password.length < 8) details.password = 'Password must be at least 8 characters';
  if (Object.keys(details).length) return res.status(422).json({ error: 'Validation failed', details });
  if (db.users.some(u => u.email === email.toLowerCase())) return res.status(409).json({ error: 'Email already registered' });
  const u = { id: db.users.length + 1, name: name.trim(), email: email.toLowerCase(), password, role: 'customer' };
  db.users.push(u);
  res.status(201).json({ id: u.id, email: u.email });
});
app.post('/api/auth/login', (req, res) => {
  const { email = '', password = '' } = req.body || {};
  const u = db.users.find(x => x.email === email.toLowerCase() && x.password === password);
  if (!u) return res.status(401).json({ error: 'Invalid email or password' });
  if (u.locked) return res.status(423).json({ error: 'This account is locked. Contact support.' });
  const token = jwt.sign({ id: u.id, role: u.role, email: u.email, name: u.name }, SECRET, { expiresIn: chaos.sessionTtl });
  res.json({ token, user: { id: u.id, email: u.email, name: u.name, role: u.role } });
});

// ---- products
app.get('/api/products', (req, res) => {
  const { q = '', category = 'All', sort = '', inStock } = req.query;
  const page = Math.max(1, +req.query.page || 1), limit = Math.min(50, Math.max(1, +req.query.limit || 6));
  let l = db.products.filter(p => (category === 'All' || p.category === category) && p.name.toLowerCase().includes(q.toLowerCase()) && (inStock !== 'true' || p.inStock));
  if (sort === 'price_asc') l.sort((a, b) => a.price - b.price);
  if (sort === 'price_desc') l.sort((a, b) => b.price - a.price);
  res.json({ total: l.length, page, limit, pages: Math.max(1, Math.ceil(l.length / limit)), items: l.slice((page - 1) * limit, page * limit) });
});
app.get('/api/products/:id', (req, res) => {
  const p = db.products.find(x => x.id == req.params.id);
  p ? res.json(p) : res.status(404).json({ error: 'Product not found' });
});
app.post('/api/admin/products', auth('admin'), (req, res) => {
  const { name = '', category = '', price, emoji = '📦' } = req.body || {}, details = {};
  if (name.trim().length < 2) details.name = 'Name is required';
  if (!category) details.category = 'Category is required';
  if (!(+price > 0)) details.price = 'Price must be greater than 0';
  if (Object.keys(details).length) return res.status(422).json({ error: 'Validation failed', details });
  const p = { id: db.nextProduct++, name: name.trim(), category, price: R(+price), emoji, inStock: req.body.inStock !== false };
  db.products.push(p);
  res.status(201).json(p);
});
app.delete('/api/admin/products/:id', auth('admin'), (req, res) => {
  const i = db.products.findIndex(p => p.id == req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Product not found' });
  db.products.splice(i, 1);
  res.status(204).end();
});

// ---- cart
app.get('/api/cart', auth(), (req, res) => res.json(totals(cartOf(req.user.id))));
app.post('/api/cart', auth(), (req, res) => {
  const { productId, qty = 1 } = req.body || {}, p = db.products.find(x => x.id == productId);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  if (!p.inStock) return res.status(409).json({ error: 'Product is out of stock' });
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) return res.status(422).json({ error: 'Quantity must be 1 to 10' });
  const c = cartOf(req.user.id);
  c.items[p.id] = Math.min(10, (c.items[p.id] || 0) + qty);
  res.status(201).json(totals(c));
});
app.put('/api/cart/:productId', auth(), (req, res) => {
  const qty = req.body && req.body.qty, c = cartOf(req.user.id);
  if (!c.items[req.params.productId]) return res.status(404).json({ error: 'Item not in cart' });
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) return res.status(422).json({ error: 'Quantity must be 1 to 10' });
  c.items[req.params.productId] = qty;
  res.json(totals(c));
});
app.delete('/api/cart/:productId', auth(), (req, res) => {
  const c = cartOf(req.user.id);
  delete c.items[req.params.productId];
  res.json(totals(c));
});
app.post('/api/cart/coupon', auth(), (req, res) => {
  const code = String((req.body || {}).code || '').toUpperCase(), c = cartOf(req.user.id);
  if (code !== 'SAVE10') return res.status(400).json({ error: 'Invalid coupon code' });
  c.coupon = code;
  res.json(totals(c));
});

// ---- orders
app.post('/api/orders', auth(), (req, res) => {
  const { name = '', address = '', zip = '', payment = '', shipping = 'standard' } = req.body || {}, details = {};
  if (name.trim().length < 2) details.name = 'Enter your full name';
  if (address.trim().length < 5) details.address = 'Enter a valid address';
  if (!/^\d{5,6}$/.test(zip)) details.zip = 'ZIP must be 5 or 6 digits';
  if (!['card', 'cod'].includes(payment)) details.payment = 'Choose a payment method';
  if (Object.keys(details).length) return res.status(422).json({ error: 'Validation failed', details });
  const c = cartOf(req.user.id), t = totals(c, shipping);
  if (!t.items.length) return res.status(400).json({ error: 'Cart is empty' });
  if (t.items.some(i => !i.product.inStock)) return res.status(409).json({ error: 'An item in your cart is out of stock' });
  const o = { id: 'ORD-' + db.nextOrder++, userId: req.user.id, email: req.user.email, status: 'Placed', createdAt: new Date().toISOString(),
    shipTo: { name, address, zip }, payment, shipping, ...t };
  db.orders.push(o);
  db.carts[req.user.id] = { items: {}, coupon: null };
  res.status(201).json(o);
});
app.get('/api/orders', auth(), (req, res) =>
  res.json(db.orders.filter(o => req.user.role === 'admin' || o.userId === req.user.id).reverse()));
app.post('/api/orders/:id/cancel', auth(), (req, res) => {
  const o = db.orders.find(x => x.id === req.params.id);
  if (!o || (o.userId !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Order not found' });
  if (o.status !== 'Placed') return res.status(409).json({ error: 'Only placed orders can be cancelled' });
  o.status = 'Cancelled';
  res.json(o);
});
app.patch('/api/admin/orders/:id', auth('admin'), (req, res) => {
  const o = db.orders.find(x => x.id === req.params.id), s = (req.body || {}).status;
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!['Placed', 'Shipped', 'Delivered', 'Cancelled'].includes(s)) return res.status(422).json({ error: 'Invalid status' });
  o.status = s;
  res.json(o);
});

// ---- serve the frontend too (convenient for local runs)
app.get('/', (_q, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/index.html', (_q, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/config.js', (_q, res) => res.sendFile(path.join(__dirname, 'config.js')));
app.use('/api', (_q, res) => res.status(404).json({ error: 'Not found' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Dojo Mart running on http://localhost:' + PORT));
