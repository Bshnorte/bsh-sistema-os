/* eslint-disable @typescript-eslint/no-require-imports */
// Teste de telas do pedaço 2 (Playwright): busca, cadastro mínimo,
// possível duplicado, máquina, máquina conhecida, troca de dono, notas.
// Pré-requisito: conta gestor marcus.teste@exemplo.com / Gestor-12345.
// Uso: node testes/telas-clientes.cjs /pasta/para/prints
const { chromium } = require('playwright');
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2] || '/tmp';
const suf = String(Date.now()).slice(-7);
const cel = `9298${suf}`;
const serie = `TST-${suf}`;

(async () => {
  const browser = await chromium.launch();
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) process.exitCode = 1; };
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');

  // Busca sem resultado leva ao cadastro com o celular preenchido
  await p.click('nav >> text=Clientes'); await p.waitForURL(/clientes/);
  await p.fill('input[name=termo]', cel); await p.waitForURL(/termo=/);
  await p.waitForSelector('text=Nenhum cliente encontrado');
  ok(true, 'busca sem resultado avisa');
  await p.click('text=Cadastrar cliente novo'); await p.waitForURL(/clientes\/novo/);
  ok((await p.inputValue('#celular')).replace(/\D/g, '') === cel, 'celular buscado já vem preenchido no cadastro');
  await p.fill('#nome', 'João Teste da Silva');
  // Endereço em partes; o CEP preenche rua, bairro, cidade e UF (ViaCEP simulado aqui)
  await p.route('https://viacep.com.br/**', (r) => r.fulfill({ contentType: 'application/json',
    body: JSON.stringify({ cep: '69000-000', logradouro: 'Rua Teste Fictícia', complemento: 'lado ímpar', bairro: 'Bairro Teste', localidade: 'Manaus', uf: 'AM' }) }));
  await p.click('summary:has-text("Mais dados")');
  await p.fill('#cep', '69000000');
  await p.waitForFunction(() => document.querySelector('#bairro')?.value === 'Bairro Teste');
  ok((await p.inputValue('#endereco')) === 'Rua Teste Fictícia' && (await p.inputValue('#cidade')) === 'Manaus' && (await p.inputValue('#uf')) === 'AM'
    && (await p.inputValue('#complemento')) === '', 'CEP preenche rua, bairro, cidade e UF (complemento fica para o atendente)');
  await p.fill('#endereco_numero', '123'); await p.fill('#complemento', 'Apto 4');
  // Trocou o CEP: rua, bairro, cidade e UF mudam; número e complemento ficam
  await p.unroute('https://viacep.com.br/**');
  await p.route('https://viacep.com.br/**', (r) => r.fulfill({ contentType: 'application/json',
    body: JSON.stringify({ cep: '69010-000', logradouro: 'Avenida Outra Teste', bairro: 'Centro Teste', localidade: 'Manaus', uf: 'AM' }) }));
  await p.fill('#cep', '69010000');
  await p.waitForFunction(() => document.querySelector('#bairro')?.value === 'Centro Teste');
  ok((await p.inputValue('#endereco')) === 'Avenida Outra Teste' && (await p.inputValue('#endereco_numero')) === '123' && (await p.inputValue('#complemento')) === 'Apto 4',
    'trocar o CEP atualiza rua e bairro de novo; número e complemento continuam');
  await p.unroute('https://viacep.com.br/**');
  await p.route('https://viacep.com.br/**', (r) => r.fulfill({ contentType: 'application/json',
    body: JSON.stringify({ cep: '69000-000', logradouro: 'Rua Teste Fictícia', complemento: 'lado ímpar', bairro: 'Bairro Teste', localidade: 'Manaus', uf: 'AM' }) }));
  await p.fill('#cep', '69000000');
  await p.waitForFunction(() => document.querySelector('#bairro')?.value === 'Bairro Teste');
  await p.screenshot({ path: shots + '/c1-cadastro.png' });
  await p.click('button:has-text("Cadastrar cliente")');
  await p.waitForURL(/clientes\/[0-9a-f-]{36}/);
  ok(await p.isVisible('text=Cliente cadastrado.'), 'cliente cadastrado só com nome e celular (CA-05 base nova)');
  ok(await p.isVisible('text=Rua Teste Fictícia, 123 · Apto 4 · Bairro Teste · Manaus/AM · CEP 69000-000'), 'ficha mostra o endereço completo em partes');
  const urlJoao = p.url().split('?')[0];

  // CA-02: busca pelo celular acha
  await p.goto(B + '/clientes?termo=' + cel.slice(-8));
  ok(await p.isVisible('a:has-text("João Teste da Silva")'), 'busca pelo celular mostra o cliente (CA-02)');

  // CA-03: possível duplicado
  await p.goto(B + '/clientes/novo');
  await p.fill('#nome', 'Joao Teste Silva'); await p.fill('#celular', cel);
  await p.click('button:has-text("Cadastrar cliente")');
  await p.waitForSelector('text=Encontramos cadastro parecido');
  ok(await p.isVisible('.alerta-escolha >> text=João Teste da Silva'), 'mesmo celular mostra o cadastro parecido antes de salvar (CA-03)');
  await p.screenshot({ path: shots + '/c2-duplicado.png', fullPage: true });
  await p.click('button:has-text("É outro cliente")');
  await p.waitForSelector('text=Escreva o motivo para dizer');
  ok(true, 'sem motivo não cadastra outro cliente');
  await p.fill('#motivo_outro_cliente', 'é o filho, mesmo celular');
  await p.click('button:has-text("É outro cliente")');
  await p.waitForURL(/clientes\/[0-9a-f-]{36}/);
  ok(await p.isVisible('text=Havia cadastro parecido'), 'motivo aparece na linha do tempo do cliente novo');
  const urlFilho = p.url().split('?')[0];

  // Máquina com série no João
  await p.goto(urlJoao + '/maquinas/nova');
  await p.check('input[name=marca][value=Bosch]');
  await p.fill('#modelo', 'GSB 13 RE'); await p.fill('#numero_serie', serie);
  await p.check('input[name=tensao][value="127V"]');
  await p.screenshot({ path: shots + '/c3-maquina.png', fullPage: true });
  ok(await p.locator('button:has-text("Só cadastrar")').count() === 0, 'máquina sempre entra para atendimento: um botão só');
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForURL(/[?&]cliente=[0-9a-f-]{36}/);
  ok(await p.isVisible('text=Máquina cadastrada.') && await p.isVisible('[data-teste=passo-maquina] >> text=GSB 13 RE'),
    'máquina cadastrada com série; volta ao atendimento com ela como atalho (sem criar OS)');

  // CA-06: mesma série no mesmo cliente abre a máquina existente
  await p.goto(urlJoao + '/maquinas/nova');
  await p.check('input[name=marca][value=Bosch]');
  await p.fill('#modelo', 'GSB 13 RE'); await p.fill('#numero_serie', serie.toLowerCase());
  await p.check('input[name=tensao][value="127V"]');
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForURL(/[?&]cliente=[0-9a-f-]{36}/);
  await p.click('[data-teste=maquinas-anteriores]');
  ok(await p.isVisible('text=já está registrada') && await p.locator('[data-teste=lista-anteriores] li').count() === 1,
    'mesma série usa a máquina existente, sem criar outra (CA-06)');

  // CA-07: mesma série em outro cliente pede troca de dono com motivo
  await p.goto(urlFilho + '/maquinas/nova');
  await p.check('input[name=marca][value=Bosch]');
  await p.fill('#modelo', 'GSB 13 RE'); await p.fill('#numero_serie', serie);
  await p.check('input[name=tensao][value="127V"]');
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForSelector('text=Máquina registrada para outro cliente');
  ok(true, 'série de outro cliente mostra o alerta de troca de dono');
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForSelector('text=Escreva o motivo da troca');
  ok(true, 'troca sem motivo é recusada');
  await p.screenshot({ path: shots + '/c4-troca.png', fullPage: true });
  await p.fill('#motivo_troca', 'comprou do pai');
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForURL(/[?&]cliente=[0-9a-f-]{36}/);
  ok(await p.isVisible('text=Troca de dono registrada.'), 'troca de dono confirmada e o atendimento do novo dono abre');
  await p.goto(urlFilho);
  ok((await p.textContent('body')).includes('Motivo: comprou do pai'), 'troca de dono gravada com motivo no histórico (CA-07)');
  await p.screenshot({ path: shots + '/c5-historico-maquina.png', fullPage: true });

  // Busca pela série
  await p.goto(B + '/clientes?termo=' + serie);
  ok(await p.isVisible('text=Máquinas com essa série'), 'busca pela série acha a máquina');

  // Sem série: pergunta se é a mesma
  for (let i = 0; i < 2; i++) {
    await p.goto(urlJoao + '/maquinas/nova', { waitUntil: 'networkidle' });
    await p.check('input[name=marca][value=Makita]');
    await p.fill('#modelo', 'GA4530'); 
    await p.check('input[name=tensao][value="220V"]');
    await p.click('[data-teste=cadastrar-e-abrir]');
    if (i === 0) await p.waitForSelector('text=Máquina cadastrada.');
  }
  await p.waitForSelector('text=Este cliente já tem máquina igual sem série');
  ok(true, 'máquina igual sem série pergunta se é a mesma (DAD-004)');

  // Nota, contato e edição
  await p.goto(urlJoao);
  await p.check('[data-teste=anotar-perfil] input[name=tipo_nota][value=atencao]');
  await p.fill('[data-teste=anotar-perfil] textarea[name=texto_nota]', 'Cliente exigente com prazo');
  await p.click('[data-teste=anotar-perfil] button:has-text("Salvar no perfil")');
  await p.waitForSelector('[data-teste=perfil-cliente] >> text=Cliente exigente com prazo');
  ok(await p.isVisible('[data-teste=alerta-perfil]') && await p.isVisible('[data-teste=selos-cliente] >> text=Atenção'), 'anotação no perfil aparece na ficha, com destaque e selo de atenção');
  await p.click('summary:has-text("Adicionar pessoa de contato")');
  await p.fill('#contato-nome', 'Pedro Entregador'); await p.fill('#contato-tel', '92988887777');
  await p.check('input[name=entrega_maquina]');
  await p.click('button:has-text("Adicionar contato")');
  await p.waitForSelector('text=Pessoa de contato adicionada.');
  ok(await p.isVisible('li:has-text("Pedro Entregador")'), 'pessoa de contato adicionada');
  await p.goto(urlJoao + '?editar=1');
  await p.fill('#email', 'joao.teste@exemplo.com');
  await p.click('form:has(#email) button[type=submit]');
  await p.waitForSelector('text=Dados do cliente salvos.');
  ok(await p.isVisible('text=e-mail: vazio → joao.teste@exemplo.com'), 'alteração do cliente fica no histórico com antes e depois');
  await p.screenshot({ path: shots + '/c6-ficha-cliente.png', fullPage: true });

  // Celular
  const cel2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await ctx.storageState() });
  const pc = await cel2.newPage();
  await pc.goto(urlJoao);
  await pc.screenshot({ path: shots + '/c7-ficha-celular.png', fullPage: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
