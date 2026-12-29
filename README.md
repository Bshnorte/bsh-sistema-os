# bsh-sistema-os

Código do **Sistema de OS da BSH Norte**, primeira entrega da fundação E0: a recepção de balcão da ordem de serviço.

**Situação (06/12/2026):** pedaço 1 (esqueleto e login) aprovado; pedaço 2 (cliente e máquina) autorizado e em revisão. Recepção da OS, Bling, PrintNode e fotos ainda **não** foram construídos: cada pedaço seguinte precisa de novo OK do gestor.

- Instruções para IAs e desenvolvedores: [AGENTS.md](AGENTS.md)
- Documentação, decisões e passagem de bastão: repositório [Bshnorte/central-bsh](https://github.com/Bshnorte/central-bsh) (STATUS.md e `docs/`)
- Stack: Next.js 16 (App Router), TypeScript, Vercel e Supabase (projeto novo `bsh-os-dev`)

Nunca coloque chaves, senhas ou dados reais de clientes neste repositório.

## O que o pedaço 1 entrega

| Tela | Quem vê | O que faz |
| --- | --- | --- |
| `/login` | todos | Entrar com e-mail e senha. Não há cadastro aberto. |
| `/` Início | logados | Saudação, perfil e atalhos. Recepção e Lista do dia aparecem como "em construção". |
| `/usuarios` | só Gestor | Lista a equipe, cria acesso (nome, e-mail, perfil, senha provisória), muda perfil, desativa/reativa, define senha nova. O gestor não altera o próprio perfil nem se desativa. |
| `/diagnostico` | só Gestor | Mostra SIM/NÃO para cada chave e ligação (nunca o valor). |
| `/conta` | logados | Trocar o próprio nome e a própria senha. |

### Pedaço 2: clientes e máquinas

| Tela | O que faz |
| --- | --- |
| `/clientes` | Busca por celular, nome, CPF/CNPJ, código ou número de série. Sem resultado, leva ao cadastro já com o que foi digitado. |
| `/clientes/novo` | Cadastro rápido: só nome e celular obrigatórios. Mesmo celular (últimos 8 dígitos) ou nome parecido mostra os cadastros parecidos antes de salvar; "é outro cliente" exige motivo. CPF/CNPJ é validado e não pode repetir. |
| `/clientes/[id]` | Ficha em **tela única** (duas colunas): dados (editáveis), pessoas de contato, notas, máquinas (detalhes, atendimentos e "Nova OS" abrem ali mesmo) e linha do tempo. A máquina nova é cadastrada na própria ficha: marca, modelo (com "a conferir"), tipo, série ou "sem série", tensão. Mesma marca + série abre a máquina existente; em outro cliente, pede troca de dono com motivo. Sem série igual no mesmo cliente pergunta se é a mesma. |
| `/maquinas/[id]` | Ficha da máquina com dono atual e histórico. |

### Pedaço 3: atendimento, taxa e fotos

| Tela | O que faz |
| --- | --- |
| `/atendimentos/[id]` | Nova OS em **tela única**: tipo de atendimento (normal, retorno, garantia de fabricante com prazo calculado), defeito relatado, pedidos, prazo do cliente, condição, acessórios em um toque, fotos (câmera ou arquivo), serviço e taxa de análise, ciência, dispensa com motivo, desistência e histórico. |

- Taxa = 70% da mão de obra, para cima em múltiplos de R$ 5 (REC-01). Retorno no prazo e sem mau uso não paga (REC-05).
- "Abrir OS" só libera com a ciência do cliente (ou taxa dispensada). Aberta, a OS fica **aguardando Bling**: o envio ao Bling é o pedaço 5 (tela **Gravar no Bling**: prévia, escolha do vendedor e do cliente do Bling, Confirmar; teste: `testes/telas-gravar-bling.cjs`). O código `ATD-nnnnnn` é interno; o número oficial é o do Bling.
- Fotos ficam no armazenamento privado `fotos-os` do Supabase. Ninguém apaga nem troca (nem pela chave secreta, no registro); foto depois da abertura aparece como "adicionada depois".
- Desde o pedaço 4, o serviço e o valor vêm da tabela do Bling e o retorno é conferido pela OS anterior do Bling (ver abaixo).

### Pedaço 4 (parte 1): conexão com o Bling, somente leitura

| Tela | O que faz |
| --- | --- |
| `/diagnostico` (bloco Bling) | Gestor clica **Conectar ao Bling**, entra no Bling e autoriza o app próprio "BSH Painel OS". **Testar leitura do Bling** mostra a estrutura das respostas (situações de OS, OS, contato, busca, serviços), sem dados de clientes. |
| `/api/bling/conectar`, `/api/bling/retorno` | Ida e volta da autorização (só gestor; estado anti-falsificação em cookie). O endereço de retorno cadastrado no app do Bling é `https://<domínio de produção>/api/bling/retorno`. |

- Os tokens ficam na tabela `credenciais_integracao`, **cifrados** (AES-256-GCM, chave derivada do `BLING_CLIENT_SECRET`). Nenhum login lê a tabela; só o servidor. Se o Client Secret mudar, é só reconectar.
- O acesso (~6 h) se renova sozinho; a renovação (~30 dias) também se renova a cada uso. Se cair, o Diagnóstico mostra o erro e pede reconexão.
- Só GET na API (`src/lib/bling.ts`). Em 429 (limite de 3 pedidos/s dividido com o Make) espera e tenta de novo.

### Pedaço 4 (parte 2): o que o sistema lê do Bling

| Tela | O que faz |
| --- | --- |
| `/clientes` | A busca também procura no Bling (nome pelo parâmetro `pesquisa`; celular/telefone pelo parâmetro `telefone`). Cliente que só existe no Bling aparece em "Só no Bling" com **Trazer do Bling**: vem para a base nova com o mesmo ID do contato (CA-04). Nada é criado no Bling. |
| `/clientes/[id]` | "Contato no Bling": ligado (ID) ou **Procurar no Bling**, que lista contatos parecidos (celular e nome) para ligar. |
| `/atendimentos/[id]` | **Serviço** escolhido da tabela do Bling (valor e descrição vêm do Bling; "Outro" deixa digitar). No **retorno**, lista as 10 OS mais recentes do cliente no Bling, com dias desde a conclusão, serviços e peças trocadas (lado a lado com o atendimento). "É retorno desta OS" liga; o banco conta os 90 dias pela data de conclusão do Bling (CA-12). Sem data de conclusão, o atendente decide. |
| `/diagnostico` | **Atualizar serviços do Bling** (a tabela também se atualiza sozinha a cada 12 h quando alguém abre um atendimento). |

- Cópias do Bling: `servicos_bling` (todos leem), `os_bling` (todos leem), `contatos_bling` (ninguém lê direto). Só o servidor grava.
- O Bling devolve `0000-00-00` para data vazia; o sistema trata como "sem data".
- As OS de um cliente são relidas no máximo a cada 10 minutos (cada OS, a cada 1 hora), para respeitar o limite de pedidos dividido com o Make.

Tudo que se cadastra ou altera vira **evento** (quem, quando, antes e depois) na tabela `eventos`, que ninguém altera nem apaga.

Sem login, qualquer endereço volta para `/login` (`src/proxy.ts`). Cada tela e ação confere de novo, no servidor, se a pessoa está ativa e qual o perfil (`src/lib/usuario.ts`).

### Aba Makita / Bling (14/12/2026)

| Tela | O que faz |
| --- | --- |
| `/makita` | Busca única (código, modelo, descrição, part number) nas tabelas da Makita, com filtros Tudo/Máquinas/Acessórios/Peças, Só com estoque e Só divergências. Cada item mostra o **preço à vista antecipado** (com impostos; 4% em máquinas e acessórios, 2,5% em peças, que é o que a tabela de peças traz), o saldo do **Bling agora** e o saldo da **planilha Makita**, com localização. Saldo diferente = laranja; sem saldo na Makita = vermelho leve. Peça mostra "Serve em" (coluna APLICAÇÃO) com o modelo buscado em destaque; máquina mostra uma linha por configuração. "Várias peças de uma vez": cola código + quantidade (ou envia planilha) e mostra Tem / Falta / Saldo diferente / Não encontrado, com total, copiar e baixar planilha. |
| Quadros de planilha | Saldo de estoque e Máquinas/acessórios (toda segunda; aviso com mais de 7 dias) e Peças (a cada ~6 meses). **Só o gestor envia**; o navegador lê o arquivo (.xlsx, inclusive o zip fora do padrão da Makita, ou .xlsb) e, depois de confirmar, troca a tabela **inteira**. |

- O Bling é só lido: lista pede o saldo de até 50 códigos por pedido (`/produtos?codigos[]`, código com e sem traço); localização e saldo por depósito só no item escolhido. Respostas ficam 60 s guardadas.
- Tabelas `makita_lotes`, `makita_itens`, `makita_estoque` (migração `20261214010000_makita_bling.sql`).

## Banco de dados

- Migração 0005 (`20261207020000_bling_leitura.sql`): cópias `servicos_bling`, `contatos_bling`, `os_bling`; colunas `servico_bling_id`, `os_anterior_bling_id`, `os_anterior_conclusao`, `retorno_prazo_fonte` em `ordens_servico`; funções `importar_cliente_bling`, `ligar_cliente_bling`, `vincular_os_anterior`, `desvincular_os_anterior`; `preparar_os` passa a pôr o valor do serviço do Bling e a contar os 90 dias.
- Migração 0004 (`20261207010000_credenciais_bling.sql`): `credenciais_integracao` com RLS e sem nenhuma política nem privilégio para logins.
- Migração 0003 (`20261207000000_atendimento_taxa_fotos.sql`): `ordens_servico`, `fotos`, coluna `ordem_id` em `eventos`, armazenamento `fotos-os` e funções de ciência, dispensa, desistência, abertura e foto. RLS em tudo; armazenamento sem regra de troca ou exclusão.
- Migração 0002 (`20261206230000_clientes_maquinas_eventos.sql`): `clientes`, `contatos_cliente`, `maquinas` e `eventos`, com RLS; só usuário ativo lê e grava; nada se apaga.
- Migrações versionadas em `supabase/migrations/`. A primeira (`20261206210000_usuarios_e_perfis.sql`) cria `public.usuarios` com **RLS ligado**:
  - sem login: nenhuma linha;
  - vendedor: só o próprio cadastro;
  - gestor ativo: todos;
  - ninguém altera pela chave pública; criar/alterar só pelo servidor, com a chave secreta, depois de conferir que quem pediu é gestor.
- Toda conta criada no login (Supabase Auth) ganha cadastro automático. **A primeira conta da base vira Gestor**; as demais nascem Vendedor, a menos que o servidor marque `app_metadata.perfil = "gestor"`.
- Desativar um usuário também bloqueia o login dele no Supabase.

#### Aplicar as migrações no `bsh-os-dev` (por enquanto, manual)

Supabase → projeto `bsh-os-dev` → **SQL Editor** → New query → colar o conteúdo do arquivo da migração → **Run**. Rode uma vez só. **Situação:** migração 0001 aplicada no `bsh-os-dev` em 06/12/2026 (RLS conferido; primeira conta = Gestor). (Mais adiante a aplicação pode ser automatizada pela Supabase CLI ou GitHub Actions; nesse caso, registrar esta migração como já aplicada com `supabase migration repair`.)

## Variáveis de ambiente (Vercel e `.env.local`)

| Nome | Segredo? | Para quê |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | não | Endereço do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | não (pública, protegida pelo RLS) | Login e leitura com RLS. Aceita também `NEXT_PUBLIC_SUPABASE_ANON_KEY`. |
| `SUPABASE_SECRET_KEY` | **sim, só servidor** | Criar e alterar acessos. Aceita também `SUPABASE_SERVICE_ROLE_KEY`. |
| `BLING_CLIENT_ID`, `BLING_CLIENT_SECRET` | sim | App próprio "BSH Painel OS" no Bling (pedaço 4). O Secret também cifra os tokens guardados. |
| `PRINTNODE_API_KEY` | sim | Ainda não usado (pedaço 8). |

## Rodar localmente

```bash
npm install
npx supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit
# copie API_URL, PUBLISHABLE_KEY e SECRET_KEY de `npx supabase status` para .env.local
npm run dev
```

## Testes

- `node --env-file=.env.local --experimental-strip-types testes/telas-makita.mts [pasta-prints]`: aba Makita / Bling com planilhas fictícias e Bling simulado (envio só gestor, troca inteira, preço, divergência, "Serve em", lista de várias peças, vendedor bloqueado). Com `MAKITA_REAIS=estoque,maquinas,pecas` envia também as planilhas reais (não versionadas).

- `npm run verificar`: tipos, lint e build.
- `npm run teste:seguranca`: confere o RLS, o login e as regras de cliente e máquina pela chave pública (13 + 27 + 32 verificações). Só roda contra o banco local; cria e apaga contas temporárias. Antes, rode `testes/limpar-clientes-local.sh`.
- `node testes/telas.cjs <pasta-prints>`: percorre as telas com Playwright (login, gestor, vendedor, desativação).
- `node testes/telas-clientes.cjs <pasta-prints>`: busca, cadastro, possível duplicado, máquina conhecida, troca de dono, notas e contatos (18 verificações; rodar depois de `testes/limpar-clientes-local.sh`).
- `node --experimental-strip-types testes/rascunho-entrada.mts`: quando a entrada nova conta como preenchida e quando outro cliente zera a tela (17 verificações).
- `testes/novo-atendimento/` (sem banco): "Novo atendimento" começa zerado, inclusive fotos, e pergunta "Sair e perder tudo?" quando há algo preenchido sem OS (13 verificações). Como rodar no topo de `teste.cjs`.
- `node testes/telas-atendimento.cjs <pasta-prints>`: nova OS, taxa na tela, ciência, foto por arquivo que continua depois de fechar o navegador, dispensa e desistência (17 verificações).
- `node --env-file=.env.local testes/seguranca-bling.mjs`: nenhum login lê ou grava as credenciais do Bling (14 verificações).
- `node testes/telas-bling.cjs <pasta-prints>`: conexão, estado errado, código recusado, teste de leitura e renovação automática contra o **Bling simulado** (`node testes/bling-simulado.mjs`, dados fictícios). Rode o `next start` com `BLING_API_SIMULADO_LOCAL=http://127.0.0.1:3999 BLING_CLIENT_ID=id-teste BLING_CLIENT_SECRET=segredo-teste` (11 verificações).
- `node --env-file=.env.local testes/seguranca-bling-leitura.mjs`: cópias do Bling, trazer/ligar cliente, serviço do Bling e retorno de 60/120 dias (24 verificações).
- `npm run teste:condicao-fisica`: notas de 0 a 10, N/A, Não avaliado, média, preenchimento rápido, avaliações antigas sem conversão e texto do Bling (sem banco).
- `testes/condicao-fisica-banco.sh`: abre uma OS com notas e outra com a avaliação antiga num Postgres 16 vazio (6 verificações).
- `node testes/novo-atendimento/condicao.cjs [pasta-prints]`: a seção Condição física na tela de entrada, sem banco (montar e servir como no topo de `testes/novo-atendimento/teste.cjs`).
- `node --experimental-strip-types testes/padronizacao.mts`: sugestão do nome padrão (serviço do Bling, código, texto, tensão) e situações na loja (10 verificações).
- `node --experimental-strip-types testes/hunter.mts`: regras do Hunter (quais máquinas usam a peça, tensão 110 = 127, grafias do mesmo modelo, função, máquina base mais barata, menor nº de doadoras, tensão da peça).
- `node --experimental-strip-types testes/modelo-da-os.mts`: modelo gravado x modelo escrito na OS (o que é certo, o que é só provável, o que o gestor já conferiu).
- `node --env-file=.env.local testes/telas-hunter.cjs [pasta-prints]`: tela do Hunter: busca pelo nº da OS que precisa de peças (doadoras, melhor combinação, código antigo e novo), modelo + tensão, função + tensão ou código da peça, situação da OS (todas, uma ou várias), máquina ainda sem nome padrão, plano "Montar esta máquina" na mesma tela, "Usei esta peça" e bloqueio do vendedor.
- `node --env-file=.env.local testes/telas-padronizar.cjs <pasta-prints>`: Hunter, nome padrão das máquinas na loja: lista, ordem, correção na linha, aplicar de uma vez, modelo diferente do escrito na OS, só gestor.
- `node --env-file=.env.local testes/telas-bling-leitura.cjs <pasta-prints>`: busca no Bling, Trazer do Bling, serviço, OS anterior e ligar cliente, contra o Bling simulado (18 verificações; rodar depois de `telas-bling.cjs`).
- `node --experimental-strip-types testes/os-para-bling.mts`: OS que vai ao Bling (equipamento, 1ª linha = defeito, sem número, sem data prevista, "garantia" só em garantia, marca de teste) (19 verificações).
- `node --env-file=.env.local testes/telas-gravar-bling.cjs [pasta-prints]`: gravar OS no Bling simulado: prévia, Confirmar, número lido de volta, sem duplicar, só TESTE BSH, sem escopo (403), Encerrar (situação Sucata, sem apagar), limite de 3 e funções só do servidor (24 verificações; rodar depois de `telas-bling.cjs`).
- `npm run teste:inventario`: regras do inventário físico: leitura dos endereços do Bling (GAV vira LOC, `*` e `#` ignorados, "1" é a LOJA, não a LOC 1), mapa das posições, quantidades, folha de papel, relatório e CSV (48 verificações).
- `bash testes/inventario-banco.sh`: funções do banco do inventário numa cópia vazia do Supabase local: acesso, zero automático, devolução de peça, toque repetido, dois operadores, 30 operações ao mesmo tempo, encerramento, saldo da hora da contagem, folha de papel, sacolas já conferidas e RLS (83 verificações).
- `node --env-file=.env.local --experimental-strip-types testes/telas-inventario.mts [pasta-prints]`: telas do inventário no computador e no celular, com dois operadores, internet caindo, sacola, venda e entrada no meio da contagem, folha de papel e recontagem, sacolas já conferidas, exportação e permissões; traz o próprio Bling simulado (porta 3999, deixe o outro desligado), que recusa e anota qualquer escrita.
- Os testes de tela rodam contra `next build && next start` (no modo `next dev` deste ambiente o recarregamento ao vivo falha e atrapalha os cliques).
