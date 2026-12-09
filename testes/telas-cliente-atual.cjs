/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Gestor, 09/12: atendendo um cliente e indo para "Clientes", abre a ficha desse cliente.
// Uso: node --env-file=.env.local testes/telas-cliente-atual.cjs
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const { data: c, error } = await admin.from('clientes').insert({ nome: 'Cliente Atual Teste', celular: '92991234567' }).select('id').single();
  if (error) throw error;
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.click('nav >> text=Clientes'); await p.waitForURL(/\/clientes$/);
  ok(true, 'sem cliente em atendimento, "Clientes" abre a lista normal');
  await p.goto(B + '/?cliente=' + c.id);
  await p.click('nav >> text=Clientes'); await p.waitForURL(new RegExp('/clientes/' + c.id));
  ok(await p.isVisible('text=Cliente Atual Teste'), 'atendendo um cliente, "Clientes" abre a ficha dele');
  await browser.close();
  await admin.from('clientes').delete().eq('id', c.id);
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
