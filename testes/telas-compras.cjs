/* eslint-disable @typescript-eslint/no-require-imports */
// Lista de compra das peças (gestor, 26/12/2026, protótipo aprovado). Dados FICTÍCIOS (OS 7940xx), só banco local e
// Bling simulado. Rode depois de testes/telas-bling.cjs (usa a conexão). Cria as contas se faltarem.
// Servidor: RELOGIO=2026-12-28T08:30:00-04:00 NODE_OPTIONS="--require ./testes/relogio.cjs" npx next start (mais as variáveis do Bling simulado)
// Uso: RELOGIO=2026-12-28T08:30:00-04:00 node --env-file=.env.local testes/telas-compras.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', prints = process.argv[2], T = 794000;
const t = (x) => `[data-teste="${x}"]`;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
// O servidor do teste roda numa segunda de manhã (testes/relogio.cjs), para o resultado não depender do dia.
const AGORA = process.env.RELOGIO ? Date.parse(process.env.RELOGIO) : Date.now();
// n dias úteis à frente (0 = hoje).
const dia = (n) => { const d = new Date(AGORA - 4 * 3600e3); for (let i = 0; i < n;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) i++; } return d.toISOString().slice(0, 10); };
const os = (n, saida) => ({ bling_id: T + n, numero: String(79400 + n), situacao_nome: 'Aprovada', situacao_id: 9002, data: dia(0), data_prevista: saida, total: 500, equipamento: 'ESMERILHADEIRA 9557HN 220V MAKITA', problema: 'Não liga', bruto: {}, origem: 'importacao' });
const peca = (n, ordem, codigo, nome, quantidade = 1, valor_unitario = 80, tipo = 'peca') => ({ os_bling_id: T + n, tipo, ordem, codigo, nome, quantidade, valor_unitario });
const ROTOR = ['ZT-0009-9', 'ZT00099', 'INDUZIDO TESTE'], ESCOVA = ['ZT-0002-2', 'ZT00022', 'ESCOVA TESTE'];
(async () => {
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if (certo(await admin.from('usuarios').select('id').eq('email', email).maybeSingle())) continue;
    const u = certo(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }));
    await new Promise((r) => setTimeout(r, 500));
    certo(await admin.from('usuarios').update({ perfil, nome }).eq('id', u.user.id));
  }
  const limpar = async () => {
    const l = [...new Set(certo(await admin.from('compras_itens').select('lote_id').gte('bling_id', T).lte('bling_id', T + 99)).map((x) => x.lote_id))];
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 99));
    if (l.length) certo(await admin.from('compras_lotes').delete().in('id', l));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 99));
  };
  await limpar();
  certo(await admin.from('os_bling').insert([os(1, dia(2)), os(2, dia(6))]));
  // OS 1: 5 rotores, 2 já na sacola. Peças 5 x 80; mão de obra 100: o total de 500 não tem desconto.
  certo(await admin.from('os_bling_itens').insert([peca(1, 1, ROTOR[0], ROTOR[2], 5), peca(1, 1, null, 'MAO DE OBRA TESTE', 1, 100, 'servico'), peca(2, 1, ESCOVA[0], ESCOVA[2], 2)]));
  certo(await admin.from('oficina_os').insert([{ bling_id: T + 1, sacola: 4, prazo_decidido_em: new Date(Math.max(AGORA, Date.now()) + 864e5).toISOString() }]));
  certo(await admin.from('oficina_pecas').insert([{ bling_id: T + 1, chave: ROTOR[1], situacao: 'ok', origem: 'Estoque', guardada: 2 }, { bling_id: T + 2, chave: ESCOVA[1], situacao: 'falta' }]));

  const nav = await chromium.launch(), erros = [];
  const entrar = async ([email, senha], width = 1126) => {
    const p = await (await nav.newContext({ viewport: { width, height: 900 } })).newPage();
    p.setDefaultTimeout(12000); p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(`${B}/login`); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const foto = async (p, n) => { if (prints) await p.screenshot({ path: `${prints}/compras-${n}.png`, fullPage: true }); };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
  const item = async (n) => certo(await admin.from('compras_itens').select('*').eq('bling_id', T + n).neq('situacao', 'tirada').order('id'));
  try {
    const [h, m] = await Promise.all([entrar(contas.pcp), entrar(contas.gestor)]);

    // ── parte 1: correções ──
    await m.goto(`${B}/pcp`);   await m.locator(`${t('ia-sugere')} .of-fl`, { hasText: '79401' }).locator('button', { hasText: 'Comprar' }).click(); await m.waitForURL(/compra\?lote=/);
    const lote = Number(new URL(m.url()).searchParams.get('lote')), [i] = await item(1);
    ok(Number(i.qtd) === 3 && i.lote_id === lote, 'lote urgente pede só as 3 que faltam, não as 5', i.qtd);
    await h.goto(`${B}/pcp/compra?lote=${lote}`);
    const responder = async (f, texto) => { await h.click(t(`retorno-${f}`)); await h.fill(t('colar'), texto); await h.click(t('ler-resposta')); await aviso(h); await h.click(t('salvar-retorno')); return aviso(h); };
    await responder('Makita', 'ZT-0009-9 R$ 60,00 24 horas'); await responder('Makita', 'ZT-0009-9 R$ 50,00 2 horas');
    ok(/antes R\$\s60,00/.test(await h.locator(t('lista-completa')).innerText()), 'mostra o preço que o fornecedor tinha dado antes');
    ok(certo(await admin.from('compras_respostas').select('id').eq('lote_id', lote)).length === 2, 'as duas respostas ficam guardadas');
    await foto(h, 'cotando');
    await h.click(t('liberar-lote')); await aviso(h);
    await m.goto(`${B}/pcp/compra?lote=${lote}`); await m.waitForSelector(t('aprovacao'));
    const margem = await m.locator(t('aprovacao')).first().innerText(); ok(/margem das peças 50%, fica 43%/.test(margem), 'margem só das peças para o gestor: 2 a R$ 40 e 3 a R$ 50, venda R$ 80', margem.match(/margem.*/)?.[0] ?? 'sem margem');
    await foto(m, 'aprovar');
    ok(!/margem/i.test(await h.locator('main').innerText()), 'o PCP não vê margem');
    ok(!erros.length, 'sem erro de tela', erros);
  } catch (e) { ok(false, `parou: ${e.message}`); }
  await nav.close(); await limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
