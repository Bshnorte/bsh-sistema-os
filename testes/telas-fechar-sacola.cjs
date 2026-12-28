/* eslint-disable @typescript-eslint/no-require-imports */
// A divergência de estoque só vai para a Patricia quando o PCP fecha a sacola (gestor, 28/12/2026). Dados FICTÍCIOS
// (OS 7943xx), só banco local e Bling simulado. Rode depois de testes/telas-entradas.cjs (usa a conta da Patricia).
// Uso: node --env-file=.env.local testes/telas-fechar-sacola.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', SIM = 'http://127.0.0.1:3999', prints = process.argv[2], T = 794300;
const t = (x) => `[data-teste="${x}"]`, dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let falhas = 0;
const ok = (c, m, visto) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || visto === undefined ? '' : `\n      vi: ${JSON.stringify(visto)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
const saldo = (saldos) => fetch(SIM + '/__teste/estoque', { method: 'POST', body: JSON.stringify({ saldos }) });
(async () => {
  const pat = certo(await admin.from('usuarios').select('id').eq('email', 'patricia.teste@exemplo.com').single()).id;
  const nums = [1, 2, 3].map((n) => String(79430 + n));
  const limpar = async () => {
    const m = certo(await admin.from('chavinha_mensagens').select('id').like('texto', 'Divergência de estoque: ZT%')).map((x) => x.id);
    if (m.length) { certo(await admin.from('chavinha_lidas').delete().in('mensagem_id', m)); certo(await admin.from('chavinha_mensagens').delete().in('id', m)); }
    certo(await admin.from('oficina_sugestoes').delete().like('chave', 'fechar:7943%')); certo(await admin.from('oficina_sugestoes').delete().like('chave', 'saldo:ZT%'));
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 9));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 9));
  };
  const avisos = async () => certo(await admin.from('chavinha_mensagens').select('texto').eq('para_usuario_id', pat).like('texto', 'Divergência de estoque: ZT%').order('criado_em')).map((x) => x.texto);
  const anotadas = async () => certo(await admin.from('oficina_sugestoes').select('chave').like('chave', 'fechar:7943%')).length;
  await limpar(); await saldo({ 6002: 4, 6003: 5 });
  certo(await admin.from('os_bling').insert(nums.map((numero, i) => ({ bling_id: T + i + 1, numero, situacao_nome: 'Aprovada', situacao_id: 9002, data: dia(-3), data_prevista: dia(2 + i), total: 500, equipamento: 'SERRA MARMORE 4100 220V TESTE', problema: 'Não liga', bruto: {}, origem: 'importacao' }))));
  const peca = (n, ordem, codigo, nome, quantidade = 1) => ({ os_bling_id: T + n, tipo: 'peca', ordem, codigo, nome, quantidade, valor_unitario: 80 });
  certo(await admin.from('os_bling_itens').insert([peca(1, 1, 'ZT-0001-1', 'ROTOR TESTE'), peca(1, 2, 'ZT00022', 'ESCOVA TESTE', 2), peca(2, 1, 'ZT-0001-1', 'ROTOR TESTE'), peca(3, 1, 'ZT00022', 'ESCOVA TESTE')]));
  const nav = await chromium.launch(), erros = [];
  try {
    const p = await (await nav.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })).newPage();
    p.setDefaultTimeout(15000); p.on('pageerror', (e) => erros.push(e.message));
    const foto = async (n) => { if (prints) await p.locator(t('of-janela')).screenshot({ path: `${prints}/fechar-${n}.png` }); };
    await p.goto(`${B}/login`); await p.fill('#email', 'henrique.pcp@exemplo.com'); await p.fill('#senha', 'Pcp-12345'); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    const aviso = async () => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
    const abrir = async (n) => { await p.goto(`${B}/pcp`); await p.locator(t(`os-${n}`)).getByRole('button', { name: /^(Separar|Continuar a separar)$/ }).click(); await p.waitForSelector(t(`separar-${n}`)); };
    const linha = (i) => p.locator('.of-sep-p').filter({ hasText: i }), sumiu = () => p.waitForSelector(t('of-janela'), { state: 'detached' });
    const naoTem = async (i) => { await linha(i).locator(t('nao-tem')).click(); return aviso(); };

    await abrir(79431);
    ok(await p.locator(t('fechar-sacola')).isDisabled(), 'com peça sem marcar, não fecha');
    const m = await naoTem('ROTOR'); ok(!/Bling|diverg/i.test(m) && !(await avisos()).length && await anotadas() === 1, 'clicou "Não tem": ninguém é avisado', m);
    await linha('ROTOR').locator('button:has-text("Desfazer")').click(); await aviso();
    ok(await anotadas() === 0, 'clique errado: "Desfazer" apaga a anotação');
    await naoTem('ROTOR'); await linha('ESCOVA').locator('input').fill('1'); await linha('ESCOVA').locator(t('separar-qtd')).click(); await aviso(); await foto('marcada');
    await p.click(t('fechar-sacola')); await p.waitForSelector(t('confirmar-fechar')); const c = (await p.locator(t('confirmar-fechar')).innerText()).replace(/\s+/g, ' ');
    ok(/ROTOR TESTE ZT-0001-1, OS 79431, S\d+ Bling 4, você achou 0/.test(c) && /ESCOVA TESTE .*Bling 5, você achou 1/.test(c) && !(await avisos()).length, 'fechar mostra as duas antes de avisar', c); await foto('confirma');
    await p.click(t('voltar-corrigir')); await p.waitForSelector(t('separar-79431')); ok(!(await avisos()).length, '"Voltar e corrigir" não avisa');
    await p.click(t('fechar-sacola')); await p.click(t('confirmar-divergencia')); const f = await aviso(); await sumiu();
    let a = await avisos(); ok(a.length === 1 && /ROTOR TESTE[\s\S]*Bling mostra 4[\s\S]*achou 0[\s\S]*ESCOVA TESTE[\s\S]*Bling mostra 5[\s\S]*achou 1/.test(a[0]) && a[0].length <= 1000, 'confirmou: a Patricia recebe UMA mensagem com as duas', a);
    ok(/Sacola S\d+ fechada\. Patricia recebeu a divergência de 2 peças/.test(f) && await anotadas() === 0, 'a tela diz o que foi', f);
    await p.goto(`${B}/pcp`); await p.locator(`${t('os-79431')} .of-hh button`).first().click(); await p.click(t('os-picking')); await p.waitForSelector(t('separar-79431')); await p.keyboard.press('Escape'); await sumiu(); ok((await avisos()).length === 1, 'abrir e sair de novo não repete');

    // Sair pelo X com falta marcada passa pela conferência; sair sem fechar não avisa e não esquece.
    await saldo({ 6002: 3 }); await abrir(79432); await naoTem('ROTOR'); await p.keyboard.press('Escape'); await p.waitForSelector(t('confirmar-fechar')); ok(true, 'sair com falta marcada: pergunta antes');
    await p.click(t('sair-sem-fechar')); await sumiu(); ok((await avisos()).length === 1 && await anotadas() === 1, 'saiu sem fechar: ninguém avisado, fica anotado');
    await p.fill(t('mandar-numero'), '79432'); await p.click(t('mandar')); await p.click(t('liberar')); await aviso(); a = await avisos();
    ok(a.length === 2 && /OS 79432/.test(a[1]) && await anotadas() === 0, 'mandou para a oficina: aí a divergência vai', a);

    // Sem divergência: fecha direto.
    await saldo({ 6003: 0 }); await abrir(79433); await naoTem('ESCOVA'); await p.click(t('fechar-sacola')); ok(/^Sacola S\d+ fechada\.$/.test(await aviso()), 'Bling também sem saldo: fecha direto, sem aviso'); await sumiu();
    ok((await avisos()).length === 2 && await anotadas() === 0, 'e ninguém é avisado');
    ok(!erros.length, `sem erro de página ${erros.join(' | ').slice(0, 200)}`);
  } catch (e) { falhas++; console.log('FALHA', e.message.slice(0, 700)); if (prints) await nav.contexts()[0]?.pages()[0]?.screenshot({ path: `${prints}/fechar-erro.png` }).catch(() => {}); }
  await nav.close(); await limpar(); await saldo({ 6002: 1, 6003: 5 });
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
