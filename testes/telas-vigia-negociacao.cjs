/* eslint-disable @typescript-eslint/no-require-imports */
// Vigia das OS em negociação (gestor, 15/12/2026), contra o Bling simulado:
// Orçada/Liberado relidas toda rodada, Aguardando aprovação a cada 10 min, fechadas dos
// últimos 30 dias 1x/dia, e o botão "Reler do Bling" no Resumo da OS.
// Pré-requisitos: os de telas-atualizacao-situacoes.cjs. Este teste MUDA as OS do simulador.
// Uso: node --env-file=.env.local testes/telas-vigia-negociacao.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const SIM = 'http://127.0.0.1:3999';
const shots = process.argv[2];
const sim = (caminho, corpo) => fetch(SIM + caminho, { method: 'POST', body: JSON.stringify(corpo) });
const cfg = async () => (await admin.from('atualizacao_os_bling').select('*').eq('id', 1).single()).data;
const hoje = new Date().toISOString().slice(0, 10);
const atras = (min) => new Date(Date.now() - min * 60_000).toISOString();
const peca = (id, codigo, nome, valor) => ({ produto: { id, codigo, nome }, quantidade: 1, valorUnitario: valor });
const itens = async (id) => (await admin.from('os_bling_itens').select('codigo').eq('os_bling_id', id).eq('tipo', 'peca').order('ordem')).data.map((x) => x.codigo).join(',');
const lidoEm = async (ids, min) => { for (const id of ids) await admin.from('os_bling').update({ lido_em: atras(min) }).eq('bling_id', id); };
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  const rodada = async () => {
    const antes = (await cfg()).rodadas;
    await p.goto(B + '/diagnostico?ver=' + Date.now() + '#atualizacao');
    await p.click('[data-teste=atualizar-agora]');
    for (let i = 0; i < 100 && (await cfg()).rodadas === antes; i++) await new Promise((r) => setTimeout(r, 200));
    return (await cfg()).ultimo_resultado;
  };

  await admin.from('os_bling').delete().neq('bling_id', 0);
  await admin.rpc('desligar_atualizacao_os_bling');
  await admin.from('atualizacao_os_bling').update({ em_execucao_desde: null }).eq('id', 1);
  const base = { data: hoje, dataConclusao: '0000-00-00', contato: { id: 9001 }, servicos: [], total: 100 };
  await sim('/__teste/os', { ...base, id: 5101, numero: '2101', situacao: { id: 635, nome: 'Orçada' }, equipamento: 'Martelo HM0871C', pecas: [peca(8101, 'ROTOR-127', 'Rotor 127V', 147.43)] });
  await sim('/__teste/os', { ...base, id: 5102, numero: '2102', situacao: { id: 42609, nome: 'Aguardando aprovação' }, equipamento: 'Furadeira', pecas: [] });
  await sim('/__teste/os', { ...base, id: 5103, numero: '2103', dataConclusao: hoje, situacao: { id: 641, nome: 'Finalizada' }, equipamento: 'Serra', pecas: [] });
  let r = await rodada();
  ok(r.novas >= 3 && !r.erro, 'as OS de teste entram na cópia (' + JSON.stringify(r) + ')');

  // Rotor trocado no Bling, sem mudar a situação. Leituras de 6 min atrás.
  await sim('/__teste/os-campos', { id: 5101, pecas: [peca(8102, 'ROTOR-220', 'Rotor 220V', 246.6)] });
  await sim('/__teste/os-campos', { id: 5103, observacoesInternas: 'corrigido depois de fechar' });
  const todas = (await admin.from('os_bling').select('bling_id')).data.map((x) => Number(x.bling_id));
  await lidoEm(todas, 6);
  await lidoEm([5103], 120);
  r = await rodada();
  ok(r.vigiadas === 1, 'lida há 6 min: só a Orçada é vigiada nesta rodada; Aguardando aprovação espera 10 min (' + r.vigiadas + ')');
  ok(await itens(5101) === 'ROTOR-220', 'troca de peça na OS Orçada chega na rodada seguinte');
  ok(r.fechadas === 0, 'fechada lida há 2 h não é relida de novo');

  await lidoEm(todas, 11);
  await lidoEm([5103], 60 * 25);
  r = await rodada();
  ok(r.vigiadas === 2, 'lidas há 11 min: Orçada e Aguardando aprovação são vigiadas (' + r.vigiadas + ')');
  ok(r.fechadas === 1, 'fechada nos últimos 30 dias e lida há mais de 1 dia é relida (' + r.fechadas + ')');
  ok((await admin.from('os_bling').select('observacoes_internas').eq('bling_id', 5103).single()).data.observacoes_internas === 'corrigido depois de fechar',
    'correção feita depois de fechar chega à cópia');
  await p.goto(B + '/diagnostico?ver=x#atualizacao');
  ok(/em negociação relidas/.test(await p.locator('[data-teste=resultado-atualizacao]').innerText()), 'Diagnóstico mostra quantas em negociação e fechadas foram relidas');

  // Ao abrir o Resumo, relê sozinho se a cópia tem mais de 1 minuto (gestor, 15/12/2026).
  const abrirResumo = async (numero) => {
    await p.goto(B + '/painel?sits=todas&c_os=' + numero + '&v=' + Date.now());
    await p.locator('[data-teste=linha-os]').first().locator('[data-teste=numero-resumo]').click();
    await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  };
  const textoResumo = async () => (await p.locator('[data-teste=resumo-os]').innerText());
  await lidoEm([5101], 90);
  await sim('/__teste/os-campos', { id: 5101, pecas: [peca(8102, 'ROTOR-220', 'Rotor 220V', 246.6), peca(8103, 'ESCOVA-1', 'Escova', 45.9)] });
  await abrirResumo('2101');
  await p.waitForFunction(() => /\(agora\)/.test(document.querySelector('[data-teste=lido-em]')?.textContent ?? ''), null, { timeout: 15000 });
  ok((await textoResumo()).includes('ESCOVA-1') && await itens(5101) === 'ROTOR-220,ESCOVA-1', 'abrir o Resumo relê sozinho do Bling (sem clicar) e traz a peça nova');
  if (shots) await p.locator('[data-teste=resumo-os]').screenshot({ path: shots + '/resumo-releu-ao-abrir.png' });
  await p.keyboard.press('Escape');

  // Aberto de novo em menos de 1 minuto: não gasta pedido; o botão continua trazendo na hora.
  await sim('/__teste/os-campos', { id: 5101, pecas: [peca(8102, 'ROTOR-220', 'Rotor 220V', 246.6), peca(8103, 'ESCOVA-1', 'Escova', 45.9), peca(8104, 'ANEL-9', 'Anel', 3)] });
  await abrirResumo('2101');
  await p.waitForTimeout(1500);
  ok(!(await textoResumo()).includes('ANEL-9') && await p.locator('[data-teste=atualizando]').count() === 0, 'lida há menos de 1 minuto: abrir não relê de novo');
  await p.click('[data-teste=reler-bling]');
  await p.waitForFunction(() => document.querySelector('[data-teste=resumo-os]')?.textContent?.includes('ANEL-9'), null, { timeout: 15000 });
  ok(await itens(5101) === 'ROTOR-220,ESCOVA-1,ANEL-9', '"Reler do Bling" continua trazendo na hora');
  await p.keyboard.press('Escape');

  // Orçamento (📄) e Orçamento em PDF também releem ao abrir.
  await lidoEm([5101], 5);
  await sim('/__teste/os-campos', { id: 5101, pecas: [peca(8105, 'MOLA-2', 'Mola', 8)] });
  await p.goto(B + '/painel?sits=todas&c_os=2101&v=' + Date.now());
  await p.locator('[data-teste=linha-os]').first().locator('[data-teste=doc-orcamento]').click();
  await p.waitForSelector('[data-teste=janela-documento] h2');
  ok((await p.locator('[data-teste=janela-documento]').innerText()).includes('MOLA-2'), 'abrir o Orçamento (📄) relê do Bling e mostra a peça nova');
  await p.keyboard.press('Escape');
  await lidoEm([5101], 5);
  await sim('/__teste/os-campos', { id: 5101, pecas: [peca(8106, 'GATILHO-3', 'Gatilho', 30)] });
  await p.locator('[data-teste=linha-os]').first().locator('[data-teste=doc-orcamento-pdf]').click();
  await p.waitForSelector('[data-teste=quadro-orcamento-pdf] h2');
  ok(await itens(5101) === 'GATILHO-3', 'abrir o Orçamento em PDF relê do Bling a OS clicada');
  await p.keyboard.press('Escape');

  // Bling falhou (OS que o Bling não tem): mostra a cópia com aviso discreto.
  await admin.from('os_bling').insert({ bling_id: 5999, numero: '2999', data: hoje, situacao_id: 635, situacao_nome: 'Orçada', contato_bling_id: 9001, equipamento: 'Lixadeira', total: 10, lido_em: atras(30) });
  await abrirResumo('2999');
  await p.waitForSelector('[data-teste=erro-reler]', { timeout: 15000 });
  ok(/Não consegui atualizar do Bling agora/.test(await p.locator('[data-teste=erro-reler]').innerText()) && (await textoResumo()).includes('Lixadeira'),
    'se o Bling falhar, o Resumo mostra a cópia com um aviso discreto');
  if (shots) await p.locator('[data-teste=resumo-os]').screenshot({ path: shots + '/resumo-aviso-falha.png' });
  await admin.from('os_bling').delete().eq('bling_id', 5999);

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
