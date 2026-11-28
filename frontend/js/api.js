
const SESSION_KEY = 'promoSession';
const HOME_PAGE = { admin: 'admin.html', cashier: 'checkout.html', analyst: 'reports.html' };
const PAGES = [
  { href: 'admin.html', label: 'Campaigns & Codes', roles: ['admin'] },
  { href: 'checkout.html', label: 'Checkout', roles: ['cashier', 'admin'] },
  { href: 'reports.html', label: 'Reports', roles: ['analyst', 'admin'] }
];

function getSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

function saveSession(session) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

async function apiRequest(path, { method = 'GET', body } = {}) {
  const session = getSession();
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.token}`;

  const response = await fetch(`${API_ROOT}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  let data = null;
  if ((response.headers.get('content-type') || '').includes('application/json')) {
    data = await response.json();
  }
  if (response.status === 401 && session) {
    clearSession();
    window.location.href = 'index.html?expired=1';
  }
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Request failed (${response.status})`);
    error.code = data?.error?.code;
    error.status = response.status;
    throw error;
  }
  return data;
}

async function downloadFile(path, fallbackName) {
  const session = getSession();
  const response = await fetch(`${API_ROOT}${path}`, { headers: { Authorization: `Bearer ${session.token}` } });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = match ? match[1] : fallbackName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function requirePage(allowedRoles) {
  const session = getSession();
  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!allowedRoles.includes(session.role)) {
    window.location.href = HOME_PAGE[session.role] || 'index.html';
    return null;
  }

  const nav = document.querySelector('#main-nav');
  for (const page of PAGES.filter((p) => p.roles.includes(session.role))) {
    const link = document.createElement('a');
    link.href = page.href;
    link.textContent = page.label;
    if (window.location.pathname.endsWith(page.href)) link.className = 'active';
    nav.append(link);
  }
  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = `${session.username} (${session.role})`;
  const logout = document.createElement('button');
  logout.type = 'button';
  logout.className = 'secondary small';
  logout.textContent = 'Sign out';
  logout.addEventListener('click', async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      console.error(error);
    }
    clearSession();
    window.location.href = 'index.html';
  });
  nav.append(who, logout);
  return session;
}


function showMessage(element, text, type = 'info') {
  element.textContent = text;
  element.className = `message ${type}`;
}

function money(value) {
  return Number(value).toFixed(2);
}

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text === null || text === undefined ? '-' : String(text);
  if (className) td.className = className;
  return td;
}

function button(text, onClick, className = 'small') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

function badge(text) {
  const span = document.createElement('span');
  span.className = `badge ${String(text).toLowerCase()}`;
  span.textContent = text;
  return span;
}

function cellWith(...children) {
  const td = document.createElement('td');
  td.append(...children);
  return td;
}

function fillTable(tbody, items, toCells, emptyText) {
  tbody.replaceChildren();
  if (items.length === 0) {
    const tr = document.createElement('tr');
    const td = cell(emptyText, 'empty');
    td.colSpan = tbody.closest('table').querySelectorAll('thead th').length;
    tr.append(td);
    tbody.append(tr);
    return;
  }
  for (const item of items) {
    const tr = document.createElement('tr');
    tr.append(...toCells(item));
    tbody.append(tr);
  }
}

function todayText() {
  return new Date().toISOString().slice(0, 10);
}

function daysFromToday(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function numberOrUndefined(input) {
  return input.value === '' ? undefined : Number(input.value);
}
