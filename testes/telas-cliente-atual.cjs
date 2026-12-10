/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Gestor, 09/12 e 10/12: o cliente em atendimento fica lembrado entre Atendimento e
// Clientes, aparece no topo e tem botão para limpar e buscar outro.
// Uso: node --env-file=.env.local testes/telas-cliente-atual.cjs
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const { data: c, error } = await admin.from('clientes').insert({ nome: 'Cliente Atual Teste', celular: '92991234567' }).select('id').single();
  if (error) throw error;
  const { data: c2, error: e2 } = await admin.from('clientes').insert({ nome: 'Outro Cliente Teste', celular: '92991234568' }).select('id').single();
  if (e2) throw e2;
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const ficha = new RegExp('/clientes/' + c.id + '$');
  const atend = new RegExp('/\\?cliente=' + c.id + '$');
  try {
    await p.goto(B + '/login');
    await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
    await p.click('button[type=submit]'); await p.waitForURL(B + '/');
    ok(!(await p.isVisible('[data-teste=cliente-atual]')), 'sem cliente, o topo não mostra cliente atual');
    await p.click('nav >> text=Clientes'); await p.waitForURL(/\/clientes$/);
    ok(true, 'sem cliente em atendimento, "Clientes" abre a lista normal');

    await p.goto(B + '/?cliente=' + c.id);
    await p.waitForSelector('[data-teste=cliente-atual] >> text=Cliente Atual Teste');
    ok(true, 'atendendo, o topo mostra o cliente atual');
    await p.click('nav >> text=Clientes'); await p.waitForURL(ficha);
    ok(await p.isVisible('h1 >> text=Cliente Atual Teste'), 'atendendo um cliente, "Clientes" abre a ficha dele');
    await p.click('nav >> text=Atendimento'); await p.waitForURL(atend);
    ok(true, 'da ficha, "Atendimento" volta com o mesmo cliente');
    await p.click('nav >> text=Minha conta'); await p.waitForURL(/\/conta$/);
    await p.click('nav >> text=Clientes'); await p.waitForURL(ficha);
    ok(true, 'passando por outra tela, o cliente continua lembrado');
    await p.goto(B + '/clientes'); await p.waitForURL(ficha);
    ok(true, 'Clientes sem busca vai direto para a ficha do cliente lembrado');
    await p.goto(B + '/'); await p.waitForURL(atend);
    ok(true, 'Atendimento vazio volta para o cliente lembrado');

    await p.click('[data-teste=limpar-cliente]'); await p.waitForURL(B + '/');
    await p.waitForTimeout(800);
    ok(p.url() === B + '/' && !(await p.isVisible('[data-teste=cliente-atual]')), '"Limpar" no topo esquece o cliente e deixa a tela pronta para buscar outro');
    await p.click('nav >> text=Clientes'); await p.waitForURL(/\/clientes$/);
    ok(true, 'depois de limpar, "Clientes" abre a busca');

    await p.goto(B + '/clientes/' + c2.id);
    await p.waitForSelector('[data-teste=cliente-atual] >> text=Outro Cliente Teste');
    ok(true, 'abrir a ficha de outro cliente troca o cliente atual');
    await p.click('[data-teste=buscar-outro-cliente]'); await p.waitForURL(/\/clientes$/);
    await p.waitForTimeout(800);
    ok(/\/clientes$/.test(p.url()) && !(await p.isVisible('[data-teste=cliente-atual]')), '"Buscar outro cliente" na ficha limpa o cliente');

    await p.goto(B + '/?cliente=' + c.id);
    await p.waitForSelector('[data-teste=cliente-atual]');
    await p.click('[data-teste=trocar-cliente]'); await p.waitForURL(B + '/');
    await p.waitForTimeout(800);
    ok(p.url() === B + '/' && !(await p.isVisible('[data-teste=cliente-atual]')), '"Trocar cliente" no Atendimento limpa o cliente');
  } finally {
    await browser.close();
    await admin.from('clientes').delete().in('id', [c.id, c2.id]);
  }
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
