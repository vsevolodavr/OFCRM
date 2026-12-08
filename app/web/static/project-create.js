const form = document.querySelector('#create-project');
const result = document.querySelector('#result');
const ticket = new URLSearchParams(location.hash.slice(1)).get('ticket');
history.replaceState(null, '', location.pathname);
const submit = form.querySelector('button');

if (!ticket) {
  submit.disabled = true;
  result.textContent = 'Откройте ссылку из основного бота.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submit.disabled = true;
  const data = new FormData(form);
  try {
    const response = await fetch(location.pathname, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ticket, owner: data.get('owner'), token: data.get('token')}),
    });
    const payload = await response.json();
    result.textContent = payload.message;
    if (response.ok) form.reset();
    else submit.disabled = false;
  } catch {
    result.textContent = 'Не удалось отправить заявку.';
    submit.disabled = false;
  }
});
