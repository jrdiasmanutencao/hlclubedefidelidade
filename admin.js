const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
// Cliente auxiliar sem sessão: cria contas novas sem deslogar o administrador
const tmp = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sb-tmp' }
});
const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let myId;

function blocked(text) {
  app.innerHTML = `<div class="brand"><span>HL</span>Multimarcas</div>
    <div class="card"><p>${text}</p><button onclick="location.href='index.html'">Ir para o login</button></div>`;
}
const say = (id, text, ok) => { const e = $(id); e.className = ok ? 'mute' : 'err'; e.textContent = text; };

async function init() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return blocked('Entre com a sua conta de administrador para acessar esta página.');
  myId = session.user.id;
  const { data: a } = await sb.from('admins').select('user_id').eq('user_id', myId).maybeSingle();
  if (!a) return blocked('Esta página é restrita a administradores.');
  view();
  loadAdmins();
}

function view() {
  app.innerHTML = `
  <div class="top"><div class="brand"><span>HL</span>Multimarcas</div>
    <button class="ghost" onclick="location.href='index.html'">Voltar</button></div>
  <h1 style="margin-top:14px">Gestão de acessos</h1>

  <div class="card"><h2>Criar usuário</h2>
    <input id="n" placeholder="Nome completo">
    <input id="e" type="email" placeholder="E-mail">
    <input id="p" type="text" placeholder="Senha provisória (mín. 6 caracteres)" autocomplete="off">
    <select id="r">
      <option value="cliente">Cliente da loja (só vê os próprios dados)</option>
      <option value="admin">Administrador (acesso total)</option>
    </select>
    <p id="m1" class="err"></p>
    <button id="mk">Criar usuário</button>
    <p class="mute">Passe a senha provisória ao usuário pessoalmente. O e-mail já fica confirmado e ele pode entrar na hora.</p>
  </div>

  <div class="card"><h2>Alterar acesso de quem já tem conta</h2>
    <input id="pe" type="email" placeholder="E-mail da conta">
    <div class="row"><button id="up">Tornar administrador</button><button class="ghost" id="down">Remover admin</button></div>
    <p id="m2" class="err"></p>
  </div>

  <div class="card"><h2>Administradores</h2><div id="list"><p class="mute">Carregando...</p></div></div>`;
  $('mk').onclick = createUser;
  $('up').onclick = () => setRole(true);
  $('down').onclick = () => setRole(false);
}

async function loadAdmins() {
  const { data, error } = await sb.rpc('admin_list');
  if (error) return $('list').innerHTML = `<p class="err">${esc(error.message)}</p>`;
  $('list').innerHTML = data.map(a => `<div class="li"><span>${esc(a.out_name || '(sem nome)')}<br><span class="mute">${esc(a.out_email)}</span></span>
    ${a.out_id === myId ? '<span class="tag">Você</span>' : `<button style="width:auto;padding:6px 12px" data-e="${esc(a.out_email)}">Remover</button>`}</div>`).join('');
  document.querySelectorAll('[data-e]').forEach(b => b.onclick = async () => {
    if (!confirm('Remover o acesso de administrador de ' + b.dataset.e + '?')) return;
    const { error } = await sb.rpc('admin_set', { p_email: b.dataset.e, p_make: false });
    if (error) alert(error.message); loadAdmins();
  });
}

async function createUser() {
  const name = $('n').value.trim(), email = $('e').value.trim().toLowerCase(), password = $('p').value;
  if (!name || !email || password.length < 6) return say('m1', 'Preencha nome, e-mail e uma senha de pelo menos 6 caracteres.');
  $('mk').disabled = true; say('m1', 'Criando...', true);
  try {
    const { data, error } = await tmp.auth.signUp({ email, password, options: { data: { name } } });
    if (error) return say('m1', error.message);
    if (!data.user?.identities?.length) return say('m1', 'Este e-mail já tem conta. Use "Alterar acesso" abaixo.');
    const c = await sb.rpc('admin_confirm_email', { p_email: email });
    if (c.error) return say('m1', 'Conta criada, mas não foi possível confirmar o e-mail: ' + c.error.message);
    if ($('r').value === 'admin') {
      const r = await sb.rpc('admin_set', { p_email: email, p_make: true });
      if (r.error) return say('m1', 'Conta criada, mas falhou ao tornar admin: ' + r.error.message);
    }
    say('m1', `Usuário criado: ${email}`, true);
    ['n', 'e', 'p'].forEach(i => $(i).value = '');
    loadAdmins();
  } finally { $('mk').disabled = false; }
}

async function setRole(make) {
  const email = $('pe').value.trim().toLowerCase();
  if (!email) return say('m2', 'Informe o e-mail.');
  const { error } = await sb.rpc('admin_set', { p_email: email, p_make: make });
  if (error) return say('m2', error.message);
  say('m2', make ? 'Agora é administrador.' : 'Acesso de administrador removido.', true);
  $('pe').value = ''; loadAdmins();
}

init();
