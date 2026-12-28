/* eslint-disable @typescript-eslint/no-require-imports */
// Tela aberta durante uma publicação: com a mesma chave, o clique continua valendo; com outra, a tela avisa.
// PrintNode SIMULADO, dados FICTÍCIOS (OS 771101), só banco local. Compila o sistema três vezes e o religa (porta 3000 livre).
// Uso: node --env-file=.env.local testes/telas-versao-nova.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', B = 'http://127.0.0.1:3000', PN = 'http://127.0.0.1:4011';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL) || !/127\.0\.0\.1|localhost/.test(DB)) throw new Error('Só no banco local.');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const NEXT = 'node_modules/next/dist/bin/next', ACOES = 'src/app/(sistema)/etiqueta/acoes.ts', original = fs.readFileSync(ACOES, 'utf8'), shots = process.argv[2];
const limpar = () => execFileSync('psql', [DB, '-qc', 'delete from public.etiquetas_impressas where bling_id = 771101; delete from public.os_bling where bling_id = 771101;']);
const env = { ...process.env, PRINTNODE_API_KEY: 'chave-de-teste', PRINTNODE_URL: PN };
const filhos = new Set();
const ligar = (args, e = env) => { const f = spawn('node', args, { env: e, stdio: 'ignore' }); filhos.add(f); return f; };
const desligar = (f) => new Promise((r) => { filhos.delete(f); f.once('exit', r); f.kill(); });
// Sem o cache do Next, como numa máquina nova da Vercel.
const compilar = (extra = {}) => { fs.rmSync('.next', { recursive: true, force: true }); execFileSync('node', [NEXT, 'build'], { env: { ...env, ...extra }, stdio: 'ignore' }); };
const subir = async () => { const f = ligar([NEXT, 'start', '-p', '3000']); for (let i = 0; i < 80; i++) { if (await fetch(B + '/login').then((r) => r.ok, () => false)) return f; await new Promise((r) => setTimeout(r, 500)); } throw new Error('O sistema não subiu.'); };
(async () => {
  let falhas = 0; const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
  if (await fetch(B + '/login').then(() => true, () => false)) throw new Error('A porta 3000 está em uso.');
  const email = 'vendedora.versao@exemplo.com', senha = 'Vendedor-12345';
  if (!(await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) {
    const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome: 'Vendedora Versão' }, app_metadata: { perfil: 'vendedor' } }); if (error) throw error;
    await new Promise((r) => setTimeout(r, 500)); await admin.from('usuarios').update({ perfil: 'vendedor', nome: 'Vendedora Versão' }).eq('id', data.user.id);
  }
  limpar();
  const ins = await admin.from('os_bling').insert({ bling_id: 771101, numero: '97111', situacao_nome: 'Aprovada', situacao_id: 9002, data: '2026-12-11', total: 300, origem: 'importacao', equipamento: 'MARTELETE TESTE', bruto: { contato: { nome: 'Versão Teste' } } }); if (ins.error) throw ins.error;
  ligar(['testes/printnode-simulado.mjs', '4011']);
  compilar(); let s = await subir();
  const nav = await chromium.launch(), p = await (await nav.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.setDefaultTimeout(25000);
  await p.goto(B + '/login'); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.goto(B + '/painel?vend=todos&c_os=97111'); const botao = p.locator('[data-teste=linha-os]').filter({ hasText: '97111' }).locator('[data-teste=reimprimir-etiqueta]'); await botao.waitFor();
  const resultado = async () => { await botao.click(); await p.waitForFunction(() => ['impressa', 'falhou', 'sem_conexao'].includes(document.querySelector('[data-teste=estado-etiqueta]')?.dataset.estado)); return p.locator('[data-teste=estado-etiqueta]').getAttribute('data-estado'); };

  await desligar(s); fs.writeFileSync(ACOES, original.replace('"OS inválida."', '"OS inválida (versão 2)."') + '\nexport async function acaoNovaDoTeste() { await usuarioAtual(); }\n');
  compilar(); s = await subir();
  const e1 = await resultado();
  ok(e1 === 'impressa', 'publicou outra versão: a tela aberta continua imprimindo, sem F5', e1);
  ok(await p.locator('[data-teste=versao-nova]').count() === 0, 'e não mostra aviso à toa');

  await desligar(s); compilar({ NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }); s = await subir();
  const e2 = await resultado();
  ok(e2 === 'falhou', 'versão que não reconhece o clique: não imprime', e2);
  await p.waitForSelector('[data-teste=versao-nova]'); if (shots) await p.screenshot({ path: `${shots}/versao-nova.png` });
  await p.setViewportSize({ width: 390, height: 844 }); if (shots) await p.screenshot({ path: `${shots}/versao-nova-celular.png` });
  ok(await p.locator('[data-teste=versao-nova]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'aviso cabe no celular');
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.click('[data-teste=atualizar-versao]'); await p.waitForSelector('[data-teste=versao-nova]', { state: 'detached' }); await botao.waitFor();
  await p.waitForTimeout(21000); // janela contra clique duplo
  const e3 = await resultado(); ok(e3 === 'impressa', 'depois de atualizar, imprime', e3);
  await nav.close(); console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.'); process.exitCode = falhas ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { fs.writeFileSync(ACOES, original); for (const f of filhos) f.kill(); limpar(); });
