/* eslint-disable @typescript-eslint/no-require-imports */
// Reserva da peça do Hunter na Lista de compra (gestor, 28/12/2026). Dados FICTÍCIOS (OS 7941xx), só banco local e
// Bling simulado. Rode depois de testes/telas-bling.cjs (usa a conexão). Cria as contas se faltarem.
// Servidor: RELOGIO=2026-12-28T08:30:00-04:00 NODE_OPTIONS="--require ./testes/relogio.cjs" npx next start (mais as variáveis do Bling simulado)
// Uso: RELOGIO=2026-12-28T08:30:00-04:00 node --env-file=.env.local testes/telas-hunter-reserva.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', prints = process.argv[2], T = 794100;
const t = (x) => `[data-teste="${x}"]`;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
// O servidor do teste roda numa segunda de manhã (testes/relogio.cjs), para o resultado não depender do dia.
const AGORA = process.env.RELOGIO ? Date.parse(process.env.RELOGIO) : Date.now();
// n dias úteis à frente (0 = hoje).
const dia = (n) => { const d = new Date(AGORA - 4 * 3600e3); for (let i = 0; i < n;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) i++; } return d.toISOString().slice(0, 10); };
const os = (n, saida) => ({ bling_id: T + n, numero: String(79410 + n), situacao_nome: 'Aprovada', situacao_id: 9002, data: dia(0), data_prevista: saida, total: 500, equipamento: 'ESMERILHADEIRA 9557HN 220V MAKITA', problema: 'Não liga', bruto: {}, origem: 'importacao' });
const peca = (n, ordem, codigo, nome, quantidade = 1, valor_unitario = 80, tipo = 'peca') => ({ os_bling_id: T + n, tipo, ordem, codigo, nome, quantidade, valor_unitario });
const ROTOR = ['ZT-0033-3', 'ZT00333', 'INDUZIDO RESERVA TESTE'];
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
    for (const tab of ['hunter_pecas_usadas', 'os_bling_padrao']) certo(await admin.from(tab).delete().gte('os_bling_id', T).lte('os_bling_id', T + 99));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 99));
  };
  await limpar();
  const g = certo(await admin.from('usuarios').select('id').eq('email', 'marcus.teste@exemplo.com').single());
  // 1 e 2 precisam do mesmo induzido; 11 e 12 são máquinas paradas do mesmo modelo que ainda têm o delas.
  certo(await admin.from('os_bling').insert([os(1, dia(2)), os(2, dia(6)), { ...os(11, null), situacao_nome: 'Montar equipamento' }, { ...os(12, null), situacao_nome: 'Não aprovada' }].map((o) => ({ ...o, equipamento: 'ESMERILHADEIRA ZTR777 220V MAKITA' }))));
  certo(await admin.from('os_bling_itens').insert([1, 2].map((n) => peca(n, 1, ROTOR[0], ROTOR[2]))));
  certo(await admin.from('os_bling_padrao').insert([1, 2, 11, 12].map((n) => ({ os_bling_id: T + n, funcao: 'Esmerilhadeira', modelo: 'ZTR777', marca: 'Makita', tensao: '220V', aplicado_por: g.id }))));
  certo(await admin.from('oficina_pecas').insert([1, 2].map((n) => ({ bling_id: T + n, chave: ROTOR[1], situacao: 'falta' }))));
  const lote = certo(await admin.from('compras_lotes').insert({}).select('id').single()).id;
  certo(await admin.from('compras_itens').insert([1, 2].map((n) => ({ lote_id: lote, bling_id: T + n, chave: ROTOR[1], codigo: ROTOR[0], nome: ROTOR[2], marca: 'Makita', qtd: 1 }))));
  certo(await admin.from('compras_cotacoes').insert({ lote_id: lote, grupo: ROTOR[1], fornecedor: 'Gama', marcado: true }));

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
    const [h, h2, m] = await Promise.all([entrar(contas.pcp), entrar(contas.pcp), entrar(contas.gestor)]);
    const usar = (n) => t(`hunter-ZT-0033-3-${n}`), semHunter = (n) => t(`sem-hunter-ZT-0033-3-${n}`), linha = (p, n) => p.locator(t(`peca-ZT-0033-3-${n}`));
    await Promise.all([h, h2].map(async (p) => { await p.goto(`${B}/pcp/compra?lote=${lote}`); await p.locator(usar(79411)).waitFor({ timeout: 15000 }); }));
    ok(/pedir 2/.test(await linha(h, 79411).innerText()) && /79421/.test(await h.locator(usar(79411)).innerText()), 'as duas OS pedem 2 e a primeira doadora é a 79421', await linha(h, 79411).innerText());
    await h.click(usar(79411)); ok(/Reservada para a OS 79411/.test(await aviso(h)), 'reserva só para a OS escolhida');
    let i = [(await item(1))[0].hunter_os, (await item(2))[0].hunter_os]; ok(i[0] === T + 11 && i[1] === null, 'a outra OS continua na compra', i);
    ok(/tirar da OS 79421[\s\S]*falta conferir/.test(await linha(h, 79411).innerText()), 'a linha diz de qual máquina sai');
    ok(/79422/.test(await h.locator(usar(79412)).innerText()), 'a outra OS recebe outra máquina', await linha(h, 79412).innerText());
    await h.click(t('enviar-peca-ZT-0033-3')); ok(/ZT-0033-3, 1 un\./.test(await h.locator('.of-pre').first().innerText()), 'ao fornecedor pede só 1', await h.locator('.of-pre').first().innerText()); await h.keyboard.press('Escape');
    // Tela velha, aberta antes da reserva: tenta a mesma máquina.
    if (/79421/.test(await h2.locator(usar(79412)).innerText())) { await h2.click(usar(79412)); ok(/já está reservada para a OS 79411/.test(await aviso(h2)) && (await item(2))[0].hunter_os === null, 'a mesma peça não vai para duas OS'); }
    else ok(true, 'a outra tela já se atualizou sozinha');
    await foto(h, 'reservada');
    // Sem outra máquina: diz para quem está reservada.
    certo(await admin.from('os_bling').update({ situacao_nome: 'Finalizada' }).eq('bling_id', T + 12)); await h.reload(); await h.locator(t('presa-ZT-0033-3-79412')).waitFor({ timeout: 15000 });
    ok(/OS 79421\s*já reservada para a OS 79411/.test(await h.locator(t('presa-ZT-0033-3-79412')).innerText()), 'sem outra máquina, mostra quem reservou'); await foto(h, 'sem-outra');
    await m.goto(`${B}/hunter?modo=peca&peca=ZT-0033-3`); await m.locator(t('reservadas')).waitFor({ timeout: 15000 });
    ok(/a da OS 79421 vai para a OS 79411/.test(await m.locator(t('reservadas')).innerText()) && !await m.locator('.hlinha[data-os="79421"]').count() && !await m.locator('.linha-usada').count(), 'a busca do Hunter não oferece a reservada nem a mostra como tirada'); await foto(m, 'busca');
    // Desistiu: solta na hora.
    await h.click(semHunter(79411)); await aviso(h); await h.locator(usar(79412)).waitFor({ timeout: 15000 }); ok(true, 'desistiu: a peça volta a ser oferecida para as duas');
    await h.click(usar(79412)); await aviso(h); ok((await item(2))[0].hunter_os === T + 11, 'agora reservada para a 79412');
    await h.click(t('serve-ZT-0033-3-79412')); await aviso(h); await linha(h, 79412).locator('text=conferida, vai para a sacola').waitFor(); ok(Boolean((await item(2))[0].hunter_conferida_em), 'conferida: serve'); await foto(h, 'conferida');
    // Vai até a sacola: só a do Hunter segue, a outra OS espera preço no próximo lote.
    await h.click(t('liberar-lote')); await aviso(h); await m.goto(`${B}/gerencia/compras?lote=${lote}`); await m.locator(t('aprovar')).click(); await m.waitForSelector(t(`acompanhar-${lote}`));
    await h.goto(`${B}/pcp/compra?lote=${lote}`); await foto(h, 'pegar'); await h.click(t('chegou-Hunter')); await aviso(h);
    const usada = certo(await admin.from('hunter_pecas_usadas').select('destino_os_bling_id').eq('os_bling_id', T + 11));
    ok(usada.length === 1 && usada[0].destino_os_bling_id === T + 2 && (await item(2)).at(-1).situacao === 'chegou', 'tirada: fica registrada para a 79412', usada);
    ok((await item(1)).at(-1).situacao === 'cotando' && (await item(1)).at(-1).hunter_os === null, 'a 79411 segue na próxima compra');
    // Não serve: volta para a compra e a máquina não é mais oferecida.
    certo(await admin.from('hunter_pecas_usadas').delete().eq('os_bling_id', T + 11)); const l2 = (await item(1)).at(-1).lote_id; await h.goto(`${B}/pcp/compra?lote=${l2}`); await h.click(usar(79411)); await aviso(h);
    await h.click(t('nao-serve-ZT-0033-3-79411')); ok(/não será mais oferecida/.test(await aviso(h)), 'não serve: volta para a compra'); await linha(h, 79411).locator('text=nenhuma').waitFor(); ok((await item(1)).at(-1).hunter_os === null, 'a máquina não é mais oferecida para esta peça');
    await m.goto(`${B}/hunter?modo=peca&peca=ZT-0033-3`); ok(/conferida, não serve/.test(await m.locator('.linha-usada[data-os="79421"]').innerText()), 'a busca do Hunter diz que não serve, com desfazer');
    ok(!erros.length, 'sem erro na página', erros);
  } catch (e) { for (const [k, c] of nav.contexts().entries()) await foto(c.pages()[0], `erro-${k}`); console.error(e); falhas++; } finally { await nav.close(); await limpar(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
