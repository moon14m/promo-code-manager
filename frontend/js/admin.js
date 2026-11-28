const adminSession = requirePage(['admin']);

const campaignForm = document.querySelector('#campaign-form');
const campaignMessage = document.querySelector('#campaign-message');
const campaignRows = document.querySelector('#campaign-rows');
const campaignFilter = document.querySelector('#campaign-filter');
const codeForm = document.querySelector('#code-form');
const codeMessage = document.querySelector('#code-message');
const codeListMessage = document.querySelector('#code-list-message');
const codeRows = document.querySelector('#code-rows');
const codeFilter = document.querySelector('#code-filter');
const codeCampaignSelect = document.querySelector('#code-campaign');
const codeCampaignFilter = document.querySelector('#code-campaign-filter');
const userForm = document.querySelector('#user-form');
const userMessage = document.querySelector('#user-message');

let campaigns = [];


function campaignName(campaignId) {
  const found = campaigns.find((c) => c.campaignId === campaignId);
  return found ? found.name : campaignId;
}

function fillCampaignSelects() {
  const selectedForm = codeCampaignSelect.value;
  const selectedFilter = codeCampaignFilter.value;
  codeCampaignSelect.replaceChildren();
  codeCampaignFilter.replaceChildren(new Option('All campaigns', ''));
  for (const c of campaigns) {
    if (c.status !== 'archived') codeCampaignSelect.append(new Option(`${c.name} (${c.startDate} to ${c.endDate})`, c.campaignId));
    codeCampaignFilter.append(new Option(c.name, c.campaignId));
  }
  if (selectedForm) codeCampaignSelect.value = selectedForm;
  codeCampaignFilter.value = selectedFilter;
}

async function changeStatus(campaign, status) {
  if (status === 'archived' && !window.confirm(`Archive "${campaign.name}"? All its codes will be disabled and it cannot be undone.`)) return;
  try {
    const result = await apiRequest(`/api/campaigns/${campaign.campaignId}/status`, { method: 'PATCH', body: { status } });
    const extra = status === 'archived' ? ` ${result.disabledCodes} code(s) disabled.` : '';
    showMessage(campaignMessage, `Campaign "${campaign.name}" is now ${status}.${extra}`, 'success');
    await loadCampaigns();
    await loadCodes();
  } catch (error) {
    showMessage(campaignMessage, error.message, 'error');
  }
}

function startEdit(campaign) {
  document.querySelector('#campaign-id').value = campaign.campaignId;
  document.querySelector('#campaign-name').value = campaign.name;
  document.querySelector('#campaign-description').value = campaign.description || '';
  document.querySelector('#campaign-start').value = campaign.startDate;
  document.querySelector('#campaign-end').value = campaign.endDate;
  document.querySelector('#campaign-budget').value = campaign.budget;
  document.querySelector('#campaign-form-title').textContent = `Edit campaign: ${campaign.name}`;
  document.querySelector('#campaign-submit').textContent = 'Save changes';
  document.querySelector('#campaign-cancel').classList.remove('hidden');
  campaignForm.scrollIntoView({ behavior: 'smooth' });
}

function resetCampaignForm() {
  campaignForm.reset();
  document.querySelector('#campaign-id').value = '';
  document.querySelector('#campaign-form-title').textContent = 'New campaign';
  document.querySelector('#campaign-submit').textContent = 'Create campaign';
  document.querySelector('#campaign-cancel').classList.add('hidden');
}

function renderCampaigns(list) {
  fillTable(campaignRows, list, (c) => {
    const actions = [];
    if (c.status !== 'archived') actions.push(button('Edit', () => startEdit(c)));
    if (c.status === 'active') actions.push(button('Pause', () => changeStatus(c, 'paused'), 'small secondary'));
    if (c.status === 'paused') actions.push(button('Resume', () => changeStatus(c, 'active'), 'small secondary'));
    if (c.status !== 'archived') actions.push(button('Archive', () => changeStatus(c, 'archived'), 'small danger'));
    actions.push(button('Codes', () => {
      codeCampaignFilter.value = c.campaignId;
      loadCodes();
      codeRows.closest('section').scrollIntoView({ behavior: 'smooth' });
    }, 'small secondary'));
    return [
      cell(c.name), cell(`${c.startDate} to ${c.endDate}`), cell(money(c.budget)),
      cellWith(badge(c.status)), cellWith(...actions)
    ];
  }, 'No campaigns found.');
}

async function loadCampaigns() {
  const status = document.querySelector('#campaign-status-filter').value;
  const q = document.querySelector('#campaign-search').value.trim();
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q) params.set('q', q);
  try {
    campaigns = await apiRequest('/api/campaigns');
    fillCampaignSelects();
    renderCampaigns(params.toString() ? await apiRequest(`/api/campaigns?${params}`) : campaigns);
  } catch (error) {
    showMessage(campaignMessage, `Could not load campaigns: ${error.message}`, 'error');
  }
}

campaignForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = document.querySelector('#campaign-id').value;
  const payload = {
    name: document.querySelector('#campaign-name').value.trim(),
    description: document.querySelector('#campaign-description').value.trim(),
    startDate: document.querySelector('#campaign-start').value,
    endDate: document.querySelector('#campaign-end').value,
    budget: numberOrUndefined(document.querySelector('#campaign-budget'))
  };
  try {
    if (id) {
      await apiRequest(`/api/campaigns/${id}`, { method: 'PUT', body: payload });
      showMessage(campaignMessage, `Campaign "${payload.name}" saved.`, 'success');
    } else {
      await apiRequest('/api/campaigns', { method: 'POST', body: payload });
      showMessage(campaignMessage, `Campaign "${payload.name}" created.`, 'success');
    }
    resetCampaignForm();
    await loadCampaigns();
  } catch (error) {
    showMessage(campaignMessage, error.message, 'error');
  }
});

document.querySelector('#campaign-cancel').addEventListener('click', resetCampaignForm);
campaignFilter.addEventListener('submit', (event) => {
  event.preventDefault();
  loadCampaigns();
});


function codeMode() {
  return codeForm.querySelector('input[name="code-mode"]:checked').value;
}

function updateCodeFormFields() {
  const bulk = codeMode() === 'bulk';
  document.querySelector('#single-field').classList.toggle('hidden', bulk);
  document.querySelectorAll('.bulk-field').forEach((el) => el.classList.toggle('hidden', !bulk));
  const percentage = document.querySelector('#code-type').value === 'percentage';
  document.querySelector('#max-discount-field').classList.toggle('hidden', !percentage);
}

codeForm.querySelectorAll('input[name="code-mode"]').forEach((r) => r.addEventListener('change', updateCodeFormFields));
document.querySelector('#code-type').addEventListener('change', updateCodeFormFields);

codeCampaignSelect.addEventListener('change', () => {
  const c = campaigns.find((x) => x.campaignId === codeCampaignSelect.value);
  if (c) {
    document.querySelector('#code-from').value = c.startDate;
    document.querySelector('#code-to').value = c.endDate;
  }
});

codeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const discountType = document.querySelector('#code-type').value;
  const payload = {
    campaignId: codeCampaignSelect.value,
    discountType,
    discountValue: numberOrUndefined(document.querySelector('#code-discount')),
    minOrder: numberOrUndefined(document.querySelector('#code-min-order')),
    maxUses: numberOrUndefined(document.querySelector('#code-max-uses')),
    validFrom: document.querySelector('#code-from').value,
    validTo: document.querySelector('#code-to').value
  };
  const maxDiscount = numberOrUndefined(document.querySelector('#code-max-discount'));
  if (discountType === 'percentage' && maxDiscount !== undefined) payload.maxDiscount = maxDiscount;

  try {
    if (codeMode() === 'bulk') {
      payload.prefix = document.querySelector('#code-prefix').value.trim();
      payload.count = numberOrUndefined(document.querySelector('#code-count'));
      const result = await apiRequest('/api/codes/bulk', { method: 'POST', body: payload });
      showMessage(codeMessage, `${result.created} codes created, for example ${result.codes.slice(0, 3).map((c) => c.code).join(', ')}.`, 'success');
    } else {
      payload.code = document.querySelector('#code-value').value.trim();
      const created = await apiRequest('/api/codes', { method: 'POST', body: payload });
      showMessage(codeMessage, `Code ${created.code} created.`, 'success');
      document.querySelector('#code-value').value = '';
    }
    codeCampaignFilter.value = payload.campaignId;
    await loadCodes();
  } catch (error) {
    showMessage(codeMessage, error.message, 'error');
  }
});

async function patchCode(code, body, done) {
  try {
    await apiRequest(`/api/codes/${encodeURIComponent(code.code)}`, { method: 'PATCH', body });
    showMessage(codeListMessage, done, 'success');
    await loadCodes();
  } catch (error) {
    showMessage(codeListMessage, error.message, 'error');
  }
}

function changeLimit(code) {
  const answer = window.prompt(`New usage limit for ${code.code} (used ${code.usedCount} times so far):`, code.maxUses);
  if (answer === null) return;
  patchCode(code, { maxUses: Number(answer) }, `Usage limit of ${code.code} is now ${answer}.`);
}

async function deleteCode(code) {
  if (!window.confirm(`Delete ${code.code}? This cannot be undone.`)) return;
  try {
    await apiRequest(`/api/codes/${encodeURIComponent(code.code)}`, { method: 'DELETE' });
    showMessage(codeListMessage, `Code ${code.code} deleted.`, 'success');
    await loadCodes();
  } catch (error) {
    showMessage(codeListMessage, error.message, 'error');
  }
}

function discountText(code) {
  if (code.discountType === 'fixed') return `${money(code.discountValue)} off`;
  return code.maxDiscount ? `${code.discountValue}% (max ${money(code.maxDiscount)})` : `${code.discountValue}%`;
}

async function loadCodes() {
  const params = new URLSearchParams();
  if (codeCampaignFilter.value) params.set('campaignId', codeCampaignFilter.value);
  const status = document.querySelector('#code-status-filter').value;
  if (status) params.set('status', status);
  const q = document.querySelector('#code-search').value.trim();
  if (q) params.set('q', q);
  try {
    const codes = await apiRequest(`/api/codes?${params}`);
    fillTable(codeRows, codes, (c) => {
      const actions = [
        c.status === 'active'
          ? button('Disable', () => patchCode(c, { status: 'disabled' }, `${c.code} disabled.`), 'small secondary')
          : button('Enable', () => patchCode(c, { status: 'active' }, `${c.code} enabled.`), 'small secondary'),
        button('Limit', () => changeLimit(c), 'small secondary')
      ];
      if (c.usedCount === 0) actions.push(button('Delete', () => deleteCode(c), 'small danger'));
      return [
        cell(c.code, 'mono'), cell(campaignName(c.campaignId)), cell(discountText(c)), cell(money(c.minOrder)),
        cell(`${c.usedCount} / ${c.maxUses}`), cell(`${c.validFrom} to ${c.validTo}`),
        cellWith(badge(c.status)), cellWith(...actions)
      ];
    }, 'No promo codes found.');
  } catch (error) {
    showMessage(codeListMessage, `Could not load codes: ${error.message}`, 'error');
  }
}

codeFilter.addEventListener('submit', (event) => {
  event.preventDefault();
  loadCodes();
});


async function loadUsers() {
  try {
    const users = await apiRequest('/api/auth/users');
    fillTable(document.querySelector('#user-rows'), users, (u) => [
      cell(u.username), cellWith(badge(u.role)), cell(u.createdAt.slice(0, 10)), cell(u.createdBy)
    ], 'No accounts.');
  } catch (error) {
    showMessage(userMessage, `Could not load accounts: ${error.message}`, 'error');
  }
}

userForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = {
    username: document.querySelector('#user-name').value.trim(),
    password: document.querySelector('#user-password').value,
    role: document.querySelector('#user-role').value
  };
  try {
    await apiRequest('/api/auth/users', { method: 'POST', body: payload });
    showMessage(userMessage, `Account ${payload.username} (${payload.role}) created.`, 'success');
    userForm.reset();
    await loadUsers();
  } catch (error) {
    showMessage(userMessage, error.message, 'error');
  }
});

if (adminSession) {
  document.querySelector('#campaign-start').value = todayText();
  document.querySelector('#campaign-end').value = daysFromToday(30);
  updateCodeFormFields();
  loadCampaigns().then(() => {
    codeCampaignSelect.dispatchEvent(new Event('change'));
    loadCodes();
  });
  loadUsers();
}
