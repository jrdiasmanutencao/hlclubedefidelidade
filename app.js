const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const app = $('app');
const brl = n => Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const esc = s => String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let S, me, admin = false, tab = 'home', session;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// ---------- Biometria (trava local do aparelho via WebAuthn) ----------
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
async function enableBio() {
  try {
    const c = await navigator.credentials.create({publicKey:{
      challenge:rnd(32), rp:{name:'Clube de Fidelidade'},
      user:{id:rnd(16), name:session.user.email, displayName:me?.name||session.user.email},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required'}}});
    localStorage.setItem('bio:'+session.user.id, b64(c.rawId));
    alert('Biometria ativada neste aparelho.'); render();
  } catch(e) { alert('Não foi possível ativar a biometria neste aparelho.'); }
}
async function unlock(uid) {
  const id = localStorage.getItem('bio:'+uid);
  if (!id) return true;
  try {
    await navigator.credentials.get({publicKey:{challenge:rnd(32),userVerification:'required',
      allowCredentials:[{type:'public-key',id:unb64(id)}]}});
    return true;
  } catch(e) { return false; }
}

// ---------- Autenticação ----------
function authView(msg='') {
  app.innerHTML = `<div class="brand"><span>HL</span>Multimarcas</div><h1 style="margin-top:14px">Clube de Fidelidade</h1><p class="mute">Entre para ver suas estrelas e vales.</p>
  <div class="card">
    <input id="nm" placeholder="Nome (só no cadastro)">
    <input id="em" type="email" placeholder="E-mail" autocomplete="email">
    <input id="pw" type="password" placeholder="Senha (mín. 6 caracteres)" autocomplete="current-password">
    <p class="err" id="msg">${esc(msg)}</p>
    <button id="in">Entrar</button>
    <div style="height:6px"></div>
    <button class="ghost" id="up">Criar conta</button>
    <div style="height:6px"></div>
    <button class="ghost" id="gg">Entrar com Google</button>
  </div>`;
  const say = t => { $('msg').textContent = t; };
  const friendly = m => ({
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'User already registered': 'Este e-mail já tem conta. Toque em Entrar.',
    'Email not confirmed': 'Confirme seu e-mail pelo link que enviamos e tente de novo.',
    'Anonymous sign-ins are disabled': 'Informe e-mail e senha.',
    'Email signups are disabled': 'O cadastro por e-mail está desativado no Supabase.'
  }[m] || m);
  const creds = () => ({ email: $('em').value.trim(), password: $('pw').value });
  $('in').onclick = async () => {
    const c = creds(); if (!c.email || !c.password) return say('Informe e-mail e senha.');
    const { error } = await sb.auth.signInWithPassword(c); if (error) say(friendly(error.message));
  };
  $('up').onclick = async () => {
    const c = creds();
    if (!c.email || !c.email.includes('@')) return say('Informe um e-mail válido.');
    if (c.password.length < 6) return say('A senha precisa ter pelo menos 6 caracteres.');
    const { data, error } = await sb.auth.signUp({ ...c, options: { data: { name: $('nm').value.trim() } } });
    if (error) return say(friendly(error.message));
    if (data.user && !data.user.identities?.length) return say('Este e-mail já tem conta. Toque em Entrar.');
    if (!data.session) say('Conta criada! Confirme o e-mail pelo link enviado e depois entre.');
  };
  $('gg').onclick = () => sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});
}

// ---------- Dados ----------
async function load() {
  S = (await sb.from('settings').select('*').eq('id',1).single()).data;
  me = (await sb.from('customers').select('*').eq('user_id',session.user.id).maybeSingle()).data;
  admin = !!(await sb.from('admins').select('user_id').eq('user_id',session.user.id).maybeSingle()).data;
  render();
}
const totalStars = () => Math.round(S.goal_value / (S.part_value * S.parts_per_star) * 100) / 100;

function starsHTML(balance) {
  const n = Math.max(1, Math.ceil(totalStars()));
  const starValue = S.part_value * S.parts_per_star; // R$ que enche 1 estrela inteira
  let h = '';
  for (let i = 0; i < n; i++) {
    // preenchimento contínuo: R$ 75 com estrela de R$ 200 = 37,5%
    const f = Math.min(1, Math.max(0, (balance - i*starValue) / starValue));
    h += `<span class="star">★<i style="width:${(f*100).toFixed(1)}%">★</i></span>`;
  }
  return `<div class="stars">${h}</div>`;
}

function shell(inner) {
  app.innerHTML = `<div class="top"><h1>Olá, ${esc((me?.name||'').split(' ')[0])}</h1><button class="ghost" id="out">Sair</button></div>
  ${admin ? `<div class="tabs">${[['home','Meu painel'],['buy','Lançar compra'],['cust','Clientes'],['vou','Vales'],['cfg','Configurar'],['acc','Acessos']].map(([k,l])=>`<button class="${tab===k?'on':''}" data-t="${k}">${l}</button>`).join('')}</div>` : ''}
  ${inner}`;
  $('out').onclick = () => sb.auth.signOut();
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
}

async function render() {
  if (!S) return;
  if (tab === 'acc') { tab = 'home'; location.href = 'admin.html'; return; }
  if (tab === 'home' || !admin) return home();
  ({buy:buyView, cust:custView, vou:vouView, cfg:cfgView})[tab]();
}

// ---------- Cliente ----------
async function home() {
  const [{data:vs},{data:rk},{data:ps}] = await Promise.all([
    sb.from('vouchers').select('*').eq('customer_id',me?.id).order('created_at',{ascending:false}),
    sb.rpc('get_ranking'),
    sb.from('purchases').select('*').eq('customer_id',me?.id).order('created_at',{ascending:false}).limit(8)]);
  const bal = me?.cycle_balance||0, left = Math.max(0, S.goal_value - bal);
  const avail = (vs||[]).filter(v=>!v.used);
  const hasBio = localStorage.getItem('bio:'+session.user.id);
  shell(`<div class="card">
      ${starsHTML(bal)}
      <div class="big"><b>${brl(bal)}</b> de ${brl(S.goal_value)}<br>Faltam ${brl(left)} para um vale de ${brl(S.voucher_value)}</div>
    </div>
    <div class="card"><h2>Meus vales</h2>
      ${(vs||[]).length ? vs.map(v=>`<div class="li"><span>${brl(v.value)}</span>${v.used?'<span class="mute">Usado</span>':'<span class="tag">Disponível</span>'}</div>`).join('') : '<p class="mute">Você ainda não tem vales. Cada compra enche suas estrelas.</p>'}
      ${avail.length?'<p class="mute">Mostre esta tela no caixa para usar seu vale.</p>':''}
    </div>
    <div class="card"><h2>Ranking</h2>
      ${(rk||[]).map(r=>`<div class="li ${r.name===me?.name?'me':''}"><span>${r.pos}º ${esc(r.name)}</span><span>${brl(r.total_spent)}</span></div>`).join('')||'<p class="mute">O ranking começa na primeira compra.</p>'}
    </div>
    <div class="card"><h2>Últimas compras</h2>
      ${(ps||[]).map(p=>`<div class="li"><span class="mute">${new Date(p.created_at).toLocaleDateString('pt-BR')}</span><span>${brl(p.amount)}</span></div>`).join('')||'<p class="mute">Nenhuma compra ainda.</p>'}
    </div>
    <button class="ghost" id="bio">${hasBio?'Desativar biometria':'Ativar biometria neste aparelho'}</button>`);
  $('bio').onclick = () => { if (hasBio) { localStorage.removeItem('bio:'+session.user.id); render(); } else enableBio(); };
}

// ---------- Admin: lançar compra ----------
async function buyView() {
  shell(`<div class="card"><h2>Lançar compra</h2>
    <input id="q" placeholder="Buscar cliente pelo nome">
    <select id="sel" size="5"></select>
    <input id="amt" type="number" step="0.01" min="0.01" placeholder="Valor da compra (R$)">
    <input id="note" placeholder="Observação (opcional)">
    <p id="msg" class="err"></p>
    <button id="go">Lançar compra</button></div>
    <div class="card"><h2>Novo cliente</h2>
    <input id="nn" placeholder="Nome"><input id="ne" type="email" placeholder="E-mail (para ele acessar depois)"><input id="np" placeholder="Telefone (opcional)">
    <button class="ghost" id="addc">Cadastrar cliente</button></div>`);
  const fill = async () => {
    const {data} = await sb.from('customers').select('id,name,cycle_balance').ilike('name','%'+$('q').value+'%').order('name').limit(30);
    $('sel').innerHTML = (data||[]).map(c=>`<option value="${c.id}">${esc(c.name)} — ${brl(c.cycle_balance)}</option>`).join('');
    if (data?.length) $('sel').selectedIndex = 0;
  };
  $('q').oninput = fill; fill();
  $('go').onclick = async () => {
    const id = $('sel').value, amount = parseFloat($('amt').value);
    if (!id || !(amount > 0)) return $('msg').textContent = 'Escolha o cliente e informe o valor.';
    const {error} = await sb.from('purchases').insert({customer_id:id,amount,note:$('note').value||null});
    if (error) return $('msg').textContent = error.message;
    $('msg').className = 'mute'; $('msg').textContent = 'Compra lançada.'; $('amt').value = ''; $('note').value = ''; fill();
  };
  $('addc').onclick = async () => {
    const name = $('nn').value.trim(); if (!name) return;
    const {error} = await sb.from('customers').insert({name,email:$('ne').value.trim()||null,phone:$('np').value.trim()||null});
    if (error) return alert(error.message);
    $('nn').value = $('ne').value = $('np').value = ''; fill();
  };
}

// ---------- Admin: clientes ----------
async function custView() {
  const {data} = await sb.from('customers').select('*').order('total_spent',{ascending:false});
  shell(`<div class="card"><h2>Clientes (${data?.length||0})</h2>${(data||[]).map(c=>`<div class="li"><span>${esc(c.name)}<br><span class="mute">${esc(c.email||'sem e-mail')}${c.user_id?'':' · sem login'}</span></span><span style="text-align:right">${brl(c.total_spent)}<br><span class="mute">ciclo ${brl(c.cycle_balance)}</span></span></div>`).join('')}</div>`);
}

// ---------- Admin: vales ----------
async function vouView() {
  const {data} = await sb.from('vouchers').select('*,customers(name)').eq('used',false).order('created_at');
  shell(`<div class="card"><h2>Vales disponíveis</h2>${(data||[]).map(v=>`<div class="li"><span>${esc(v.customers?.name)} · ${brl(v.value)}</span><button style="width:auto;padding:6px 12px" data-u="${v.id}">Dar baixa</button></div>`).join('')||'<p class="mute">Nenhum vale pendente.</p>'}</div>`);
  document.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
    if (!confirm('Marcar este vale como usado?')) return;
    await sb.from('vouchers').update({used:true,used_at:new Date().toISOString()}).eq('id',b.dataset.u); vouView();
  });
}

// ---------- Admin: configuração ----------
function cfgView() {
  shell(`<div class="card"><h2>Regras do programa</h2>
    <label class="mute">Valor de cada parte da estrela (R$)</label><input id="pv" type="number" step="0.01" value="${S.part_value}">
    <label class="mute">Partes por estrela (2 = meia estrela, 4 = quartos)</label><input id="pp" type="number" min="1" max="10" value="${S.parts_per_star}">
    <label class="mute">Total acumulado para ganhar o vale (R$)</label><input id="gv" type="number" step="0.01" value="${S.goal_value}">
    <label class="mute">Valor do vale-compras (R$)</label><input id="vv" type="number" step="0.01" value="${S.voucher_value}">
    <p class="mute" id="prev"></p><p class="err" id="msg"></p>
    <button id="save">Salvar regras</button></div>`);
  const prev = () => $('prev').textContent = `Estrela = ${brl($('pv').value*$('pp').value)} · ${($('gv').value/($('pv').value*$('pp').value)).toFixed(1)} estrelas até o vale.`;
  ['pv','pp','gv'].forEach(i => $(i).oninput = prev); prev();
  $('save').onclick = async () => {
    const v = {part_value:+$('pv').value, parts_per_star:parseInt($('pp').value), goal_value:+$('gv').value, voucher_value:+$('vv').value};
    const {error} = await sb.from('settings').update(v).eq('id',1);
    if (error) return $('msg').textContent = error.message;
    S = {...S,...v}; $('msg').className = 'mute'; $('msg').textContent = 'Regras salvas.';
  };
}

// ---------- Início ----------
sb.auth.onAuthStateChange(async (ev, s) => {
  session = s;
  if (!s) { S = me = null; return authView(); }
  if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') {
    if (!(await unlock(s.user.id))) {
      app.innerHTML = `<div class="brand"><span>HL</span>Multimarcas</div><h1 style="margin-top:14px">Clube de Fidelidade</h1><div class="card"><p>Confirme sua identidade para continuar.</p><button id="ub">Desbloquear</button><button class="ghost" id="so">Sair</button></div>`;
      $('ub').onclick = () => location.reload(); $('so').onclick = () => sb.auth.signOut(); return;
    }
    load();
  }
});
