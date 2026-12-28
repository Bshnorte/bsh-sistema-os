/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Chavinha (gestor, 16/12/2026): roda o componente de verdade com banco FALSO (stub.cjs).
// Caso real do gestor: "Janderson, por que o porta-escovas da 98767 foi solicitado? Ele está danificado?"
// Ver montar.mjs para como rodar. Uso: node testes/chavinha-tela/teste.cjs [pasta-prints]
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8766';
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  const foto = async (n) => { if (PRINTS) await p.screenshot({ path: `${PRINTS}/${n}.png` }); };
  const como = async (u) => { await p.goto(`${B}/index.html?eu=${u}`); await p.waitForSelector('[data-teste=chavinha-botao], [data-teste=chavinha-trava]'); await p.waitForTimeout(400); };

  await p.goto(`${B}/index.html`); await p.evaluate(() => localStorage.clear());
  await como('G');
  ok(await p.isVisible('[data-teste=chavinha-botao]'), 'mascote no canto da tela');
  ok(!(await p.isVisible('[data-teste=chavinha-contador]')), 'sem mensagens: sem contador');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForSelector('[data-teste=chavinha-painel]');
  await p.waitForSelector('[data-teste=chavinha-escrever] .chv-chips button');
  await p.fill('[data-teste=chavinha-texto]', 'Janderson, por que o porta-escovas da 98767 foi solicitado? Ele está danificado?');
  await p.waitForTimeout(200);
  ok((await p.locator('[data-teste=chavinha-escrever] button.pessoa.ativo').innerText()) === 'Janderson', '"Janderson," no começo escolhe a pessoa sozinho');
  ok((await p.innerText('[data-teste=chavinha-os]')).includes('98767'), 'OS 98767 reconhecida no texto');
  ok((await p.locator('[data-teste=chavinha-escrever] .chv-chips button', { hasText: 'Oficina' }).count()) === 0, 'sem setores: só nomes no Para (gestor, 17/12)');
  ok((await p.locator('button.nivel').count()) === 1, 'nível: só o botão Crítico (sem marcar vai normal)');
  ok((await p.locator('[data-teste=chavinha-escrever] button.pessoa', { hasText: /rob/i }).count()) === 0, 'o robô da revisão não aparece no Para');
  await foto('1-gestor-escrevendo');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(400);
  ok((await p.innerText('[data-teste=chavinha-conversa]')).includes('Para Janderson'), 'recado enviado aparece na Conversa');
  ok(await p.locator('[data-teste=chavinha-para-ela].ativo').count() === 1, 'depois do recado, o campo volta para a Chavinha');
  await p.click('[data-teste=chavinha-aba-abertas]'); await p.waitForTimeout(300);
  ok((await p.locator('[data-teste=chavinha-cartao]').count()) === 1, 'enviada aparece em Em aberto');
  ok(await p.locator('[data-teste=chavinha-grupo-esperando] [data-teste=chavinha-cartao]').count() === 1, 'fica em "Esperando os outros"');
  ok((await p.innerText('[data-teste=chavinha-cartao]')).includes('Sem resposta'), 'fica "Sem resposta" até o técnico responder');

  // Crítico para o Janderson (pelo nome)
  await p.locator('[data-teste=chavinha-escrever] button.pessoa', { hasText: 'Janderson' }).click();
  await p.click('[data-teste=chavinha-critico]');
  await p.fill('[data-teste=chavinha-texto]', 'Cliente chegando para retirar a OS 95016 agora, ela está pronta?');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(400);

  // Técnico: tela TRAVADA pelo crítico
  await como('J');
  ok(await p.isVisible('[data-teste=chavinha-trava]'), 'técnico: crítico TRAVA a tela');
  let clicou = true; try { await p.click('#botao-da-tela', { timeout: 800 }); } catch { clicou = false; }
  ok(!clicou, 'com a trava, não dá para usar a tela de baixo');
  await foto('2-tecnico-tela-travada');
  await p.locator('[data-teste=chavinha-trava-resposta]').first().click(); await p.waitForTimeout(500);
  ok(!(await p.isVisible('[data-teste=chavinha-trava]')), 'respondeu com um toque: a tela destrava');
  ok(await p.isVisible('[data-teste=chavinha-lembretes]'), 'pergunta normal/urgente sem resposta aparece como lembrete');
  ok((await p.innerText('[data-teste=chavinha-contador]')) === '1', 'contador vermelho: 1 sem resposta');
  await foto('3-tecnico-lembrete');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  ok((await p.innerText('[data-teste=chavinha-saudacao]')).includes('1 assunto esperando'), 'a Conversa diz quantos assuntos esperam a pessoa');
  await foto('4-tecnico-painel');
  await p.locator('[data-teste=chavinha-fala-equipe]', { hasText: 'porta-escovas' }).locator('button', { hasText: 'Responder' }).click();
  ok((await p.innerText('[data-teste=chavinha-respondendo]')).includes('Respondendo a Marcus'), 'Responder na Conversa: o campo de baixo diz para quem é');
  await p.fill('[data-teste=chavinha-texto]', 'Não'); await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(400);
  ok(!(await p.isVisible('[data-teste=chavinha-respondendo]')), 'depois de responder, o campo volta ao normal');
  await p.click('[data-teste=chavinha-fechar]'); await p.waitForTimeout(300);
  ok(!(await p.isVisible('[data-teste=chavinha-lembretes]')) && !(await p.isVisible('.chv-botao.pendente')), 'técnico respondeu: some o lembrete e o mascote para de piscar');

  // Gestor: resposta chegou
  await como('G');
  ok((await p.innerText('[data-teste=chavinha-contador]')) === '2', 'gestor: contador mostra as 2 respostas novas');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  ok(await p.isVisible('[data-teste=chavinha-conversa]'), 'abre sempre na Conversa');
  ok((await p.innerText('[data-teste=chavinha-conversa]')).includes('Janderson respondeu: Não'), 'a resposta do colega chega na Conversa');
  await foto('5a-gestor-conversa');
  await p.click('[data-teste=chavinha-aba-abertas]'); await p.waitForTimeout(300);
  ok((await p.locator('.chv-painel textarea, .chv-lista input:not([type=search])').count()) === 1, 'um campo de digitar só, embaixo');
  const txt = await p.innerText('[data-teste=chavinha-lista]');
  ok(txt.includes('Não') && txt.includes('Respondida por Janderson'), 'gestor vê a resposta e quem respondeu');
  await foto('5-gestor-resposta');
  await p.locator('[data-teste=chavinha-abrir-os]').first().click(); await p.waitForTimeout(200);
  ok(await p.isVisible('[data-teste=resumo-falso]'), '"OS" na mensagem abre o resumo da OS por cima');
  ok((await p.innerText('[data-teste=resumo-falso]')).includes('Voltar à Chavinha') && !(await p.isVisible('[data-teste=chavinha-painel]')), 'a OS abre sem a Chavinha na frente e tem o caminho de volta');
  await p.click('[data-teste=resumo-falso] button');
  ok(await p.isVisible('[data-teste=chavinha-painel]'), 'fechar a OS volta à Chavinha');
  await p.fill('[data-teste=chavinha-busca]', '98767'); await p.waitForTimeout(700);
  ok((await p.locator('[data-teste=chavinha-cartao]').count()) >= 1, 'busca pelo número da OS');

  // Print colado com Ctrl+V (gestor, 16/12): vai para a Patricia, sem texto
  const colar = async (seletor) => p.evaluate(async (sel) => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d');
    g.fillStyle = '#0b5cad'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fff'; g.font = '28px sans-serif'; g.fillText('PRINT DE TESTE', 40, 110);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'print.png', { type: 'image/png' }));
    const alvo = document.querySelector(sel); alvo.focus();
    alvo.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, seletor);
  await p.fill('[data-teste=chavinha-busca]', '');
  await p.locator('[data-teste=chavinha-escrever] button.pessoa', { hasText: 'Patricia' }).click();
  await colar('[data-teste=chavinha-texto]');
  await p.waitForSelector('[data-teste=chavinha-previas] img');
  ok(await p.isVisible('[data-teste=chavinha-previas] img'), 'Ctrl+V cola o print na mensagem (miniatura)');
  ok((await p.inputValue('[data-teste=chavinha-texto]')) === '', 'colar imagem não suja o texto');
  await foto('6-gestor-colou-print');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(600);
  ok(await p.isVisible('[data-teste=chavinha-fala-minha] [data-teste=chavinha-imagens] img'), 'print aparece na conversa enviada');
  await como('P');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(600);
  await p.click('[data-teste=chavinha-aba-abertas]'); await p.waitForTimeout(300);
  const cp = p.locator('[data-teste=chavinha-cartao]', { hasText: 'Imagem' });
  ok((await cp.innerText()).includes('Marcus'), 'Patricia vê o nome de quem mandou');
  ok(await cp.locator('[data-teste=chavinha-imagens] img').isVisible(), 'Patricia vê o print');
  await cp.locator('.chv-mini').click(); await p.waitForTimeout(200);
  ok(await p.isVisible('[data-teste=chavinha-ampliada] img'), 'toque no print amplia');
  await foto('7-patricia-print-ampliado');
  await p.click('[data-teste=chavinha-ampliada]');
  await cp.locator('[data-teste=chavinha-responder]').click();
  await colar('[data-teste=chavinha-texto]');
  await p.waitForSelector('[data-teste=chavinha-escrever] [data-teste=chavinha-previas] img');
  await p.fill('[data-teste=chavinha-texto]', 'segue o meu');
  await foto('8a-patricia-respondendo');
  await p.press('[data-teste=chavinha-texto]', 'Enter'); await p.waitForTimeout(600);
  ok((await p.locator('.chv-resp [data-teste=chavinha-imagens] img').count()) === 1, 'resposta com print colado');
  await foto('8-patricia-respondeu-com-print');
  await como('G');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);

  // Conversa: ela responde sobre a OS (correção de 24/12/2026, caso real do gestor: "comom esta a 95078")
  const dela = () => p.locator('[data-teste=chavinha-fala-dela]').last().innerText();
  const pergunta = async (t) => { await p.fill('[data-teste=chavinha-texto]', t); await p.press('[data-teste=chavinha-texto]', 'Enter'); await p.waitForTimeout(500); };
  await p.fill('[data-teste=chavinha-texto]', 'comom esta a 95078'); await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(80);
  ok(await p.isVisible('[data-teste=chavinha-pensando]'), 'mostra "Procurando…" enquanto lê a OS');
  await p.waitForTimeout(500);
  ok(!(await p.isVisible('.chv-erro')) && (await dela()).includes('Aguardando componentes') && (await dela()).includes('412,00'), 'pergunta sem escolher ninguém: a Chavinha responde com a situação e quanto falta');
  await foto('8b-gestor-pergunta');
  await p.locator('[data-teste=chavinha-fala-abrir-os]').last().click(); await p.waitForTimeout(150);
  ok(await p.isVisible('[data-teste=resumo-falso]'), 'a resposta tem o link da OS'); await p.click('[data-teste=resumo-falso] button');
  await pergunta('como esta a 11111'); ok((await dela()).includes('Não achei a OS 11111'), 'OS que não existe: diz que não achou');
  await pergunta('avisar quando a os 95078 ficar pronta'); ok((await dela()).includes('Ainda não sei guardar avisos'), 'aviso: diz que ainda não sabe, não finge');
  await pergunta('bom dia'); ok((await dela()).includes('pelo número'), 'sem número: explica o que ela responde');
  // Pelo nome do cliente (gestor, 25/12/2026, frase real)
  await pergunta('consegue me dizer as maquinas o jonathan?');
  ok((await dela()).includes('Achei 2 clientes'), 'nome de mais de um cliente: pergunta qual, não mistura');
  await foto('8c-gestor-qual-cliente');
  await p.locator('[data-teste=chavinha-escolher-cliente] button', { hasText: 'Souza' }).last().click(); await p.waitForTimeout(500);
  ok((await dela()).includes('Jonathan Teste Souza tem 2 OS não finalizadas') && (await p.locator('[data-teste=chavinha-lista-cliente]').last().locator('[data-teste=chavinha-lista-os]').count()) === 2, 'um toque no nome mostra as OS dele');
  await foto('8d-gestor-os-do-cliente');
  await p.locator('[data-teste=chavinha-lista-os]').last().click(); await p.waitForTimeout(150);
  ok((await p.innerText('[data-teste=resumo-falso]')).includes('Voltar à Chavinha'), 'tocar na OS da lista abre a OS, com volta'); await p.click('[data-teste=resumo-falso] button');
  await pergunta('o que a bertolini tem aqui');
  await p.click('[data-teste=chavinha-lista-mais]');
  ok((await p.locator('[data-teste=chavinha-lista-cliente]').last().locator('[data-teste=chavinha-lista-os]').count()) === 13, 'lista grande: mostra 10 e o botão traz o resto');
  await pergunta('procura o jonatham');
  ok((await dela()).includes('Seria este?') && (await p.locator('[data-teste=chavinha-escolher-cliente]').last().locator('button').count()) === 1, 'nome com letra trocada: sugere o parecido e espera a pessoa confirmar');
  await pergunta('maquinas do fulano'); ok((await dela()).includes('Não achei nenhuma OS não finalizada'), 'cliente sem OS aberta: diz que não achou');
  // Perguntas naturais e IA (gestor, 25/12/2026, frase real)
  await p.evaluate(() => { window.iaChamadas = []; });
  await pergunta('quais as os em aprovada?');
  ok((await dela()).includes('São 12 OS em Aprovada') && (await dela()).includes('Cliente Exemplo') && (await dela()).includes('sai amanhã'), 'caso real: lista as aprovadas, com cliente e saída');
  ok(await p.evaluate(() => { const l = document.querySelector('[data-teste=chavinha-lista]').getBoundingClientRect(); const f = [...document.querySelectorAll('[data-teste=chavinha-fala-dela]')].at(-1).getBoundingClientRect(); return f.top >= l.top - 5; }), 'lista maior que a janela: abre no começo, com a contagem à vista');
  await foto('8e-gestor-aprovadas');
  await pergunta('quais impedidas?'); ok((await dela()).includes('Nenhuma OS em Impedida'), 'nenhuma: diz com clareza');
  ok(await p.evaluate(() => window.iaChamadas.length === 0), 'frase que as regras entendem não gasta IA');
  await pergunta('as máquinas do setor tal'); await pergunta('bom dia'); await p.locator('[data-teste=chavinha-opcoes]').last().locator('button', { hasText: 'Falta lavar' }).click(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.ultimaConsulta.situacoes.join() === 'lavar' && window.iaChamadas.length === 2), 'IA fora do ar: mostra exemplos, e o toque já responde');
  await p.evaluate(() => { window.iaFalsa = { tipo: 'lista', consulta: { situacoes: ['aprovada'], qualquer: false, saida: null, quem: null, maquina: 'makita' } }; });
  await pergunta('e dessas, quais são makita?');
  ok(await p.evaluate(() => window.ultimaConsulta.maquina === 'makita' && window.iaChamadas.at(-1).h.some((x) => x.texto.includes('Falta lavar'))), 'frase que depende da anterior: vai para a IA com a conversa');
  await pergunta('a peça da 95078 já chegou?'); ok((await dela()).startsWith('Ainda está esperando o rotor') && (await dela()).includes('Aguardando componentes'), 'pergunta sobre a OS: responde e mostra o cartão');
  await foto('8f-gestor-pergunta-ia');
  await pergunta('aprovadas do Gabriel'); await p.locator('[data-teste=chavinha-opcoes]').last().locator('button').first().click(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.ultimaConsulta.quem.papel === 'oficina' && window.ultimaConsulta.situacoes[0] === 'aprovada'), 'nome da oficina e de cliente: pergunta qual e mantém o filtro');
  await p.evaluate(() => { window.iaFalsa = null; });
  await pergunta('quais impedidas?'); // termina numa resposta curta: a Conversa reabre no fim
  await p.click('[data-teste=chavinha-critico]'); await pergunta('urgente aqui');
  ok((await p.innerText('.chv-erro')).includes('toque no nome') && (await p.inputValue('[data-teste=chavinha-texto]')) === 'urgente aqui', 'Crítico sem pessoa: avisa e não perde o texto');
  await p.click('[data-teste=chavinha-critico]'); await p.fill('[data-teste=chavinha-texto]', '');
  await p.reload(); await p.waitForTimeout(500); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(500);
  ok((await p.innerText('[data-teste=chavinha-conversa]')).includes('comom esta a 95078'), 'recarregar a página não perde a conversa');
  ok(await p.evaluate(() => { const l = document.querySelector('[data-teste=chavinha-lista]'); return l.scrollHeight - l.scrollTop - l.clientHeight < 40; }), 'a Conversa abre no fim, no que é mais novo');
  await p.click('[data-teste=chavinha-aba-abertas]'); await p.waitForTimeout(300);

  // Em aberto e Histórico (pedaço 1, gestor 24/12/2026)
  const n = async () => p.locator('[data-teste=chavinha-cartao]').count();
  const esc = p.locator('[data-teste=chavinha-cartao]', { hasText: 'porta-escovas' });
  ok(await p.locator('[data-teste=chavinha-grupo-comvoce] [data-teste=chavinha-cartao]', { hasText: 'porta-escovas' }).count() === 1, 'respondido não sai da frente: fica com quem perguntou');
  const antes = await n();
  ok((await p.innerText('[data-teste=chavinha-aba-abertas]')) === `Em aberto (${antes})`, 'a aba mostra o total em aberto');
  await foto('9-gestor-em-aberto');
  await esc.locator('[data-teste=chavinha-resolvido]').click(); await p.waitForTimeout(500);
  ok((await n()) === antes - 1 && (await esc.count()) === 0, 'Resolvido tira o assunto da frente');
  await p.click('[data-teste=chavinha-aba-historico]'); await p.waitForTimeout(500);
  ok((await n()) === 1 && (await p.innerText('[data-teste=chavinha-cartao]')).includes('Resolvido por Marcus'), 'Histórico mostra só o resolvido e quem resolveu');
  await foto('10-gestor-historico');
  await p.fill('[data-teste=chavinha-busca]', 'escovas'); await p.waitForTimeout(50);
  ok(await p.isVisible('[data-teste=chavinha-buscando]'), 'Histórico: enquanto a busca não volta, mostra "Buscando…"');
  await p.waitForTimeout(700);
  ok(!(await p.isVisible('[data-teste=chavinha-buscando]')), 'Histórico: "Buscando…" some quando a lista chega');
  ok((await n()) === 1, 'Histórico: busca por palavra');
  await p.fill('[data-teste=chavinha-busca]', 'nada disso'); await p.waitForTimeout(700);
  ok(await p.isVisible('[data-teste=chavinha-vazio]'), 'Histórico: busca sem resultado avisa');
  await p.fill('[data-teste=chavinha-busca]', ''); await p.waitForTimeout(500);
  await p.locator('[data-teste=chavinha-pessoas] button', { hasText: 'Patricia' }).click(); await p.waitForTimeout(400);
  ok((await n()) === 0, 'Histórico: filtro por pessoa');
  await p.locator('[data-teste=chavinha-pessoas] button', { hasText: 'Janderson' }).click(); await p.waitForTimeout(400);
  ok((await n()) === 1, 'Histórico: troca de pessoa');
  await p.click('[data-teste=chavinha-reabrir]'); await p.waitForTimeout(600);
  ok((await n()) === antes && (await esc.innerText()).includes('Reabriu o assunto'), 'Reabrir devolve para Em aberto e deixa escrito');
  // Teclado: escrever e enviar sem usar o mouse, também a partir do Histórico
  await p.click('[data-teste=chavinha-aba-historico]'); await p.waitForTimeout(300);
  await p.click('[data-teste=chavinha-texto]'); await p.keyboard.type('Neto, chegou o rolamento?'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  ok((await p.innerText('[data-teste=chavinha-conversa]')).includes('chegou o rolamento'), 'digitar e Enter envia; a tela volta para a Conversa');
  await p.click('[data-teste=chavinha-aba-abertas]'); await p.waitForTimeout(300);
  ok((await n()) === antes + 1, 'e o recado entra em Em aberto');

  // Assunto respondido há dias e nunca encerrado: grupo recolhido
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('chv_falso')); const v = new Date(Date.now() - 6 * 86400000).toISOString();
    s.msgs.push({ id: 'velha', fio_id: null, autor_id: 'G', para_usuario_id: 'N', para_setor_id: null, nivel: 'normal', texto: 'Assunto antigo já respondido', anexos: [], criado_em: v, recebido_em: v, recebido_por: 'N', resolvido_em: null });
    s.msgs.push({ id: 'velha2', fio_id: 'velha', autor_id: 'N', nivel: 'normal', texto: 'Já fiz', anexos: [], criado_em: v }); s.lidas.push('velha2|G');
    const x = new Date(Date.now() - 2 * 3600000).toISOString();
    s.msgs.push({ id: 'alheia', fio_id: null, autor_id: 'P', para_usuario_id: 'N', para_setor_id: null, nivel: 'normal', texto: 'Neto, ligou para o cliente?', anexos: [], criado_em: x, recebido_em: null, resolvido_em: null });
    localStorage.setItem('chv_falso', JSON.stringify(s)); });
  await como('G'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(500);
  await p.click('[data-teste=chavinha-aba-abertas]'); await p.waitForTimeout(300);
  ok((await p.innerText('[data-teste=chavinha-falta-encerrar] summary')).includes('(1)') && !(await p.getByText('Assunto antigo já respondido').isVisible()), 'antigos respondidos ficam recolhidos em "falta encerrar"');
  ok((await p.innerText('[data-teste=chavinha-grupo-foradoprazo]')).includes('ligou para o cliente'), 'gestor vê o que passou do prazo entre outras pessoas');
  await p.click('[data-teste=chavinha-falta-encerrar] summary'); await foto('11-falta-encerrar');
  await p.locator('[data-teste=chavinha-falta-encerrar] [data-teste=chavinha-resolvido]').click(); await p.waitForTimeout(500);
  ok((await p.locator('[data-teste=chavinha-falta-encerrar]').count()) === 0, 'um toque encerra o antigo');
  await p.click('[data-teste=chavinha-aba-historico]'); await p.waitForTimeout(300);
  await p.click('[data-teste=chavinha-ver-equipe]'); await p.waitForTimeout(400);
  ok((await p.innerText('[data-teste=chavinha-lista]')).includes('ligou para o cliente'), 'gestor: conversas da equipe por um link dentro do Histórico');
  await como('N'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(300);
  await p.click('[data-teste=chavinha-aba-historico]'); await p.waitForTimeout(300);
  ok((await p.locator('[data-teste=chavinha-ver-equipe]').count()) === 0, 'vendedor não tem as conversas da equipe');

  // Financeiro: quem pode vê, não guarda no navegador e a IA não recebe valor
  await como('P'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  const dizer = async (t) => { await p.fill('[data-teste=chavinha-texto]', t); await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(500); };
  await dizer('contas a pagar dessa semana');
  ok((await p.locator('[data-teste=chavinha-financeiro] b').count()) === 10 && (await p.innerText('[data-teste=chavinha-financeiro]')).includes('atrasada'), 'pessoa liberada vê as contas, 10 por vez');
  await foto('13-financeiro');
  ok(!(await p.evaluate(() => JSON.stringify(sessionStorage))).includes('1.234,56'), 'valor do financeiro não fica guardado no navegador');
  await p.evaluate(() => { window.iaChamadas = []; });
  await dizer('e as da semana que vem?');
  const vistoIA = await p.evaluate(() => JSON.stringify(window.iaChamadas));
  ok(vistoIA.includes('Mostrei contas a pagar') && !/R\$|FORNECEDOR/.test(vistoIA), 'a IA recebe a conversa sem valor nem nome');
  await como('N'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  await dizer('contas a pagar dessa semana');
  ok((await p.locator('[data-teste=chavinha-financeiro]').count()) === 0 && (await p.locator('[data-teste=chavinha-fala-dela]').last().innerText()).includes('só aparece para o gestor'), 'pessoa não liberada só lê que não pode ver');

  // Celular
  await p.setViewportSize({ width: 360, height: 740 }); await como('G'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(500);
  const med = await p.evaluate(() => { const l = document.querySelector('[data-teste=chavinha-lista]'); const e = document.querySelector('[data-teste=chavinha-texto]').getBoundingClientRect(); return { lado: document.querySelector('.chv-painel').scrollWidth <= document.querySelector('.chv-painel').clientWidth, lista: l.scrollWidth <= l.clientWidth, alt: l.clientHeight, campo: e.bottom <= innerHeight }; });
  ok(med.lado && med.lista && med.campo && med.alt > 200, 'celular 360: sem corte, campo à vista, lista com espaço ' + JSON.stringify(med));
  await foto('12-celular');
  // Horário comercial (26/12/2026): loja fechada não lembra; quando abre, lembra.
  const loja = (aberto) => p.evaluate((x) => { const d = JSON.parse(localStorage.getItem('chv_falso')); d.par.aberto = x;
    if (!d.msgs.some((m) => m.id === 'hc')) d.msgs.push({ id: 'hc', fio_id: null, autor_id: 'G', para_usuario_id: 'P', para_setor_id: null, nivel: 'normal', texto: 'Aviso fora de hora', anexos: [], criado_em: new Date().toISOString(), recebido_em: null, resolvido_em: null });
    localStorage.setItem('chv_falso', JSON.stringify(d)); sessionStorage.clear(); }, aberto);
  await p.setViewportSize({ width: 1366, height: 800 });
  await loja(false); await como('P');
  ok(!(await p.isVisible('[data-teste=chavinha-lembretes]')), 'loja fechada: sem lembrete');
  ok(await p.isVisible('[data-teste=chavinha-contador]'), 'loja fechada: a mensagem continua no contador');
  await loja(true); await como('P');
  ok(await p.isVisible('[data-teste=chavinha-lembretes]'), 'loja aberta: o lembrete aparece');
  // Texto comprido (28/12/2026: a lista do Neto cobriu a tela e escondeu os botões).
  const comprida = (nivel) => p.evaluate((n) => { const d = JSON.parse(localStorage.getItem('chv_falso'));
    d.msgs = d.msgs.filter((m) => !/^lg/.test(m.id)); for (let i = 0; i < 3; i++) d.msgs.push({ id: 'lg' + i, fio_id: null, autor_id: 'R', para_usuario_id: 'G', para_setor_id: null, nivel: n, texto: 'Bom dia, Neto. Por onde começar:\n' + 'EMPRESA DE TESTE LTDA, 3 OS, R$ 1.000\n'.repeat(25), anexos: [], criado_em: new Date().toISOString(), recebido_em: null, resolvido_em: null });
    localStorage.setItem('chv_falso', JSON.stringify(d)); sessionStorage.clear(); }, nivel);
  const naTela = (sel) => p.locator(sel).evaluateAll((l) => l.length > 0 && l.every((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; }));
  for (const [w, h] of [[1366, 600], [360, 740]]) {
    await p.setViewportSize({ width: w, height: h });
    await comprida('normal'); await como('G');
    ok(await naTela('[data-teste=chavinha-lembretes] button'), `lembrete comprido ${w}x${h}: Responder e ✕ à vista`);
    if (w > 400) await foto('13-lembrete-comprido');
    const antes = await p.locator('.chv-lembrete').count(); await p.locator('.chv-lembrete button', { hasText: '✕' }).first().click();
    ok((await p.locator('.chv-lembrete').count()) === antes - 1, 'lembrete comprido: o ✕ esconde');
    await comprida('critico'); await como('G');
    ok(await naTela('[data-teste=chavinha-trava] button'), `crítica comprida ${w}x${h}: respostas à vista`);
  }
  ok(erros.length === 0, 'sem erro na página' + (erros.length ? ': ' + erros.join(' | ') : ''));
  await b.close();
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK');
  process.exit(falhas ? 1 : 0);
})();
