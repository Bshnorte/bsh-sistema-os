/* eslint-disable @typescript-eslint/no-require-imports */
// "É a mesma máquina?" na entrada (Marcus, 16/12/2026): "Sim, é esta: usar" marca a
// máquina já cadastrada SEM sair do Atendimento; a ficha da máquina tem
// "Abrir atendimento desta máquina", que volta com ela marcada.
// Pré-requisito: servidor rodando, Bling simulado conectado (telas-bling.cjs), gestor marcus.teste@exemplo.com.
// Uso: node --env-file=.env.local testes/telas-mesma-maquina.cjs
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
let falhas = 0;
const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
(async () => {
  const letras = () => Array.from({ length: 8 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
  const { data: cli, error } = await admin.from('clientes').insert({ nome: 'Mesma ' + letras(), celular: '9298' + String(Date.now()).slice(-7) }).select('id').single();
  if (error) throw error;
  const { data: maq, error: e2 } = await admin.from('maquinas').insert({ cliente_id: cli.id, marca: 'Bosch', modelo: 'GSB 13 RE', tipo: 'Furadeira', tensao: '127V', sem_serie: true, servico_bling_id: 7004 }).select('id').single();
  if (e2) throw e2;
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(B + '/login'); await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');

  // Digitou a mesma máquina de novo (sem série): pergunta "É a mesma?" e usa sem sair da tela.
  await p.goto(B + '/?cliente=' + cli.id);
  await p.waitForSelector('[data-teste=passo-maquina]');
  await p.fill('#modelo', 'gsb 13'); await p.locator('[data-teste=achados-catalogo] button').first().click();
  await p.check('input[name=tensao][value="127V"]');
  await p.check('input[name=defeitos_rapidos][value="Não liga"]');
  await p.click('[data-teste=condicao-tudo-bom]'); await p.click('[data-teste=condicao-rapida] [data-nota="9"]');
  await p.check('input[name=acessorios_nenhum]');
  await p.click('button[value=abrir]');
  await p.waitForSelector('[data-teste=usar-maquina-existente]', { timeout: 30000 });
  ok(true, 'máquina igual sem série: pergunta "É a mesma?"');
  await p.click('[data-teste=usar-maquina-existente]');
  ok(new URL(p.url()).pathname === '/' && await p.locator(`input[name=maquina_id][value="${maq.id}"]`).isChecked(), '"Sim, é esta: usar" marca a máquina cadastrada e continua no Atendimento');
  await p.click('button[value=abrir]');
  await p.waitForSelector('[data-teste=os-salva]', { timeout: 30000 });
  const { data: maqs } = await admin.from('maquinas').select('id').eq('cliente_id', cli.id);
  const { data: oss } = await admin.from('ordens_servico').select('maquina_id, situacao').eq('cliente_id', cli.id);
  ok(maqs.length === 1 && oss.length === 1 && oss[0].maquina_id === maq.id && oss[0].situacao === 'aguardando_bling', 'OS aberta na máquina que já existia, sem máquina repetida');

  // Ficha da máquina → "Abrir atendimento desta máquina" volta com ela marcada.
  await p.goto(B + '/maquinas/' + maq.id);
  await p.click('[data-teste=atendimento-desta-maquina]');
  await p.waitForSelector('[data-teste=passo-maquina]');
  await p.waitForTimeout(500);
  ok(await p.locator(`input[name=maquina_id][value="${maq.id}"]`).isChecked(), 'ficha da máquina → Atendimento com a máquina já marcada');
  await b.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 500)); process.exit(1); });
