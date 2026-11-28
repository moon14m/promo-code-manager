// Sign-in page: POST /api/auth/login, then go to the home page of the user's role.
const loginForm = document.querySelector('#login-form');
const loginMessage = document.querySelector('#login-message');
const apiStatus = document.querySelector('#api-status');

if (new URLSearchParams(window.location.search).has('expired')) {
  showMessage(loginMessage, 'Your session has ended. Please sign in again.', 'error');
}

const existing = getSession();
if (existing) window.location.href = HOME_PAGE[existing.role];

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = loginForm.username.value.trim();
  const password = loginForm.password.value;
  if (!username || !password) {
    showMessage(loginMessage, 'Enter your username and password.', 'error');
    return;
  }
  try {
    showMessage(loginMessage, 'Signing in...');
    const session = await apiRequest('/api/auth/login', { method: 'POST', body: { username, password } });
    saveSession(session);
    window.location.href = HOME_PAGE[session.role];
  } catch (error) {
    showMessage(loginMessage, error.message, 'error');
  }
});

async function checkApi() {
  try {
    const health = await apiRequest('/api/health');
    apiStatus.textContent = `API online: ${health.runtime} (${health.environment})`;
    apiStatus.className = 'api-status online';
  } catch (error) {
    console.error(error);
    apiStatus.textContent = 'API not reachable: check js/config.js';
    apiStatus.className = 'api-status offline';
  }
}

checkApi();
