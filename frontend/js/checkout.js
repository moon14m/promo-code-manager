const checkoutSession = requirePage(['cashier', 'admin']);

const checkoutForm = document.querySelector('#checkout-form');
const checkoutMessage = document.querySelector('#checkout-message');
const orderIdInput = document.querySelector('#order-id');
const orderTotalInput = document.querySelector('#order-total');
const promoCodeInput = document.querySelector('#promo-code');
const quote = document.querySelector('#quote');
const redeemButton = document.querySelector('#redeem-button');
const redemptionMessage = document.querySelector('#redemption-message');

let checked = null;

function newOrderId() {
  const random = Math.random().toString(36).slice(2, 7).toUpperCase();
  orderIdInput.value = `ORD-${todayText().replaceAll('-', '')}-${random}`;
}

function hideQuote() {
  checked = null;
  quote.classList.add('hidden');
}

[orderIdInput, orderTotalInput, promoCodeInput].forEach((input) => input.addEventListener('input', hideQuote));

document.querySelector('#new-order').addEventListener('click', () => {
  newOrderId();
  orderTotalInput.value = '';
  promoCodeInput.value = '';
  hideQuote();
  checkoutMessage.textContent = '';
});

checkoutForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideQuote();
  const payload = {
    code: promoCodeInput.value.trim(),
    orderTotal: numberOrUndefined(orderTotalInput)
  };
  try {
    showMessage(checkoutMessage, 'Checking code...');
    const result = await apiRequest('/api/validate', { method: 'POST', body: payload });
    checked = { code: result.code, orderTotal: result.orderTotal, orderId: orderIdInput.value.trim() };
    document.querySelector('#quote-code').textContent = result.code;
    document.querySelector('#quote-total').textContent = money(result.orderTotal);
    document.querySelector('#quote-discount').textContent = `- ${money(result.discountAmount)}`;
    document.querySelector('#quote-final').textContent = money(result.finalTotal);
    document.querySelector('#quote-remaining').textContent = result.remainingUses;
    const cashier = checkoutSession.role === 'cashier';
    redeemButton.classList.toggle('hidden', !cashier);
    document.querySelector('#redeem-note').textContent = cashier ? '' : 'Only cashiers can redeem codes.';
    quote.classList.remove('hidden');
    showMessage(checkoutMessage, 'Code is valid.', 'success');
  } catch (error) {
    showMessage(checkoutMessage, error.message, 'error');
  }
});

redeemButton.addEventListener('click', async () => {
  if (!checked) return;
  redeemButton.disabled = true;
  try {
    const r = await apiRequest('/api/redemptions', { method: 'POST', body: checked });
    showMessage(checkoutMessage, `Order ${r.orderId} confirmed: ${money(r.discountAmount)} discount, customer pays ${money(r.finalTotal)}.`, 'success');
    hideQuote();
    newOrderId();
    orderTotalInput.value = '';
    promoCodeInput.value = '';
    await loadRedemptions();
  } catch (error) {
    showMessage(checkoutMessage, error.message, 'error');
  } finally {
    redeemButton.disabled = false;
  }
});

async function cancelRedemption(r) {
  if (!window.confirm(`Cancel the redemption of order ${r.orderId}? The use goes back to ${r.code}.`)) return;
  try {
    await apiRequest(`/api/redemptions/${encodeURIComponent(r.orderId)}`, { method: 'DELETE' });
    showMessage(redemptionMessage, `Redemption of order ${r.orderId} cancelled.`, 'success');
    await loadRedemptions();
  } catch (error) {
    showMessage(redemptionMessage, error.message, 'error');
  }
}

async function loadRedemptions() {
  const day = todayText();
  try {
    const items = await apiRequest(`/api/redemptions?from=${day}&to=${day}`);
    fillTable(document.querySelector('#redemption-rows'), items, (r) => [
      cell(r.orderId, 'mono'), cell(r.code, 'mono'), cell(money(r.orderTotal)), cell(money(r.discountAmount)),
      cell(money(r.finalTotal)), cellWith(badge(r.status)),
      r.status === 'redeemed' ? cellWith(button('Cancel', () => cancelRedemption(r), 'small danger')) : cell('')
    ], 'No redemptions today.');
  } catch (error) {
    showMessage(redemptionMessage, `Could not load redemptions: ${error.message}`, 'error');
  }
}

document.querySelector('#reload-redemptions').addEventListener('click', loadRedemptions);

if (checkoutSession) {
  if (checkoutSession.role === 'admin') document.querySelector('#redemptions-title').textContent = 'All redemptions today';
  newOrderId();
  loadRedemptions();
}
