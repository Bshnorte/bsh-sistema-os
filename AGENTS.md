# AGENTS.md — Instruções permanentes para IAs e desenvolvedores

> Cópia adaptada do [AGENTS.md do repositório central-bsh](https://github.com/Bshnorte/central-bsh/blob/main/AGENTS.md), que é a fonte oficial da documentação do projeto. Os links abaixo apontam para lá. Se as duas cópias divergirem, vale a do central-bsh.

Este arquivo vale para **qualquer IA** (Claude, ChatGPT/Codex ou outra) e para **qualquer desenvolvedor** que trabalhe neste repositório. Ele aplica as diretrizes MET-004 (continuidade entre IAs e desenvolvedores) e MET-014 (instruções permanentes) do Plano Diretor de Tecnologia v0.1, seção 7.

Gestor responsável: **Marcus (BSH Norte)**. Fuso de referência: Manaus (UTC−4). Idioma de trabalho: português.

## 1. Antes de qualquer proposta ou alteração

1. Leia o [STATUS.md](https://github.com/Bshnorte/central-bsh/blob/main/STATUS.md) para saber onde o trabalho parou e o que foi autorizado.
2. Consulte o **Documento Mestre de Concepção e Premissas v0.12** (referência principal) e o [Plano Diretor de Tecnologia v0.1](https://github.com/Bshnorte/central-bsh/blob/main/docs/sessao-07/BSH_Plano_Diretor_Tecnologia_v0.1.md).
   - O Documento Mestre v0.12 **ainda não está neste repositório** (ver pendência no STATUS.md). Enquanto não estiver, peça-o ao gestor antes de propor algo que dependa dele, e não presuma o conteúdo.
3. Confira o [Registro de Decisões v0.11](https://github.com/Bshnorte/central-bsh/blob/main/docs/sessao-07/BSH_Registro_Decisoes_v0.11.md), o [Mapa de Pendências v0.6](https://github.com/Bshnorte/central-bsh/blob/main/docs/sessao-07/BSH_Mapa_Pendencias_v0.6.md) e a [Matriz de Rastreabilidade v0.3](https://github.com/Bshnorte/central-bsh/blob/main/docs/sessao-07/BSH_Matriz_Rastreabilidade_v0.3.md) para o requisito em questão. A conferência individual do requisito é obrigatória antes de desenvolver (RAS-002).

## 2. Regras obrigatórias

1. **Trabalhe só no escopo autorizado.** Faça apenas o que o gestor pediu expressamente na sessão. Não amplie escopo por conta própria.
2. **Não programe sem aprovação funcional** (MET-002, SEQ-010). Aprovação conceitual não autoriza código. O ciclo é: Mestre → rastreabilidade → especificação funcional → protótipo → aprovação do gestor → especificação técnica → programação → testes → homologação → implantação → evolução.
3. **Preserve a concepção original.** Não altere premissas do Documento Mestre sem autorização expressa do gestor. Os 12 módulos são preservados; não crie um 13º módulo nem um terceiro software (ARQ-001).
4. **Preserve a BSH Business Intelligence** como camada transversal e independente, nunca como intermediário obrigatório entre módulos (ARQ-001, IMP-013).
5. **Preserve a modularidade** e reutilize os serviços compartilhados (clientes, catálogo, biblioteca, agenda, margem, memória, camada de integração) em vez de duplicar funcionalidades ou informações.
6. **Proteja segredos.** Nunca coloque no repositório chaves secretas, `service_role`, tokens de API, senhas ou dados reais de clientes. Segredos ficam no servidor ou em variáveis de ambiente. Em testes, use dados fictícios ou anonimizados e credenciais de teste.
7. **Não execute operações reais em testes.** Nada de cobranças, mensagens a clientes, pedidos ou notas reais (MET-007). Bling, Kommo, Asaas e WhatsApp só com autorização específica.
8. **Teste o que fizer** (MET-008, MET-009): funcional, visual, integração, regressão, segurança e contingência, com IA ligada e desligada quando aplicável. Registre evidências reais; não declare algo testado sem evidência.
9. **Documente os impactos.** Toda mudança informa o que foi alterado, quais requisitos (IDs da matriz) afeta, riscos e como desfazer.
10. **Avise sobre conflitos.** Se um pedido conflitar com o Documento Mestre, o Plano Diretor, uma decisão registrada ou outra IA/desenvolvedor, pare e informe o gestor antes de seguir.
11. **Não publique sem autorização expressa do gestor** (MET-010, IMP-009). Isso inclui merge na branch principal, deploy, produção, envio a clientes e alterações em sistemas oficiais.
12. **Preserve o código existente compatível.** Não apague nem reescreva arquivos existentes sem pedido expresso.
13. **Diferencie estados**: aprovado, sugestão, futuro e pendente. Propostas de fórmulas, prazos, nomes e tecnologia não são decisões até o gestor aprovar.

## 3. Forma de trabalhar no Git

- Trabalhe em uma branch própria e abra um pull request. Não faça commit direto na `main`.
- Mensagens de commit e descrições de PR em português, dizendo o que mudou e por quê.
- Versões de software no formato `principal.funcional.correção`. Documentos têm versão própria, vinculada às releases (MET-012).
- Documentos da sessão ficam em `docs/sessao-NN/`. Nunca sobrescreva uma versão aprovada: crie a nova versão com outro número.

## 4. Ao encerrar uma sessão de trabalho

Atualize o [STATUS.md](https://github.com/Bshnorte/central-bsh/blob/main/STATUS.md) com: decisões tomadas, requisitos tocados, documentos alterados, código alterado, testes e evidências, pendências e o ponto de retomada (MET-013). Assim a próxima IA ou pessoa continua de onde parou.

## 5. Regras específicas deste repositório (Sistema de OS)

- Este repositório guarda o **código** do Sistema de OS (primeira entrega: recepção de balcão, fundação E0). A documentação, as decisões e o STATUS.md ficam no repositório `central-bsh`.
- Referências desta entrega: Especificação Funcional da Recepção de Balcão da OS v0.12 (aprovada em 06/12/2026, `docs/sessao-08/` do central-bsh) e o Plano da Fundação Técnica v0.1 (aprovado em 06/12/2026).
- Stack aprovada: Next.js, TypeScript, Vercel, Supabase (projeto **novo**, nunca o projeto da Central BSH atual).
- Ambientes isolados: DEV (`bsh-os-dev`), HML e PRD. Chaves de um ambiente nunca são usadas em outro.
- **Nenhum segredo no repositório**: chaves do Bling, PrintNode, Supabase (secret/service_role) e o endereço do webhook do Make ficam só em variáveis de ambiente (Vercel). Arquivos `.env*` estão no `.gitignore`.
- RLS ligado em todas as tabelas desde a primeira migração; cadastro aberto desligado.
- Testes no Bling real: no máximo 3 OS de teste por rodada, com OK do gestor; cliente "TESTE BSH"; OS de teste são **encerradas na situação Sucata (o Bling da loja não tem "Cancelada"), nunca apagadas**.
- Programação autorizada **pedaço a pedaço** pelo gestor. Pedaços 1 (esqueleto e login), 2 (cliente e máquina), 3 (atendimento, taxa e fotos) e 4 (Bling **somente leitura**) autorizados em 06/12/2026. Escrever no Bling ou criar OS de teste exige OK expresso do gestor (OS de teste: máx. 3, contato "TESTE BSH", sempre CANCELADAS, nunca apagadas). Pedaço 5 (gravar OS no Bling) autorizado em 16/12/2026; teste com 3 OS concluído e, no mesmo dia, o gestor liberou para OS reais (`MODO_TESTE = false` em `src/lib/bling-gravacao.ts`): todos os usuários, sempre com prévia e Confirmar; vendedor escolhido no Atendimento ou rodízio Marcus/Neto; cria cliente novo no Bling (procura duplicado pelo celular e nome antes); categoria Venda de Serviços / Garantia. Boas-vindas, Combinado e etiqueta continuam só no botão do Make (nada automático). Nunca apagar OS no Bling; permissões de exclusão do app ficam como estão. Os demais pedaços (envio ao Bling de OS reais, recibo, boas-vindas, PrintNode etc.) só com novo OK expresso.
- Revisão da IA das OS orçadas e fila do consultor (gestor, 17/12/2026, 1ª fase): toda OS que entra em **Orçada** (635) passa pela revisão (cálculo fixo + parecer da IA pela porta de IA) e vai para **Aguardando consultor** (968721) mesmo com erro técnico; PDF no armazenamento privado `revisoes-ia` (nunca nos anexos do Bling: tem custo/margem); linha `REVISÃO IA <cor> dd/mm hh:mm · relatório: <link>` nas observações internas (PUT da OS relida, conferida depois). Consultor: Liberar → Liberado para negociação (449531, o Make manda o orçamento); Devolver → Em aberto com o motivo nas observações. IA falhou = OS fica em Orçada e aviso na Chavinha. Nunca apagar OS; nenhuma mensagem a cliente sai do sistema. Liga/desliga na tela Consultor (`parametros_loja.revisao_ia`). Documento mestre (gestor, 20/12/2026): o gestor cola na tela IA o texto de regras da loja; cada Salvar cria versão nova em `revisao_ia_documentos` (nada sobrescrito); só entra nas revisões com `parametros_loja.revisao_ia.documento_mestre = true` (começa desligado); a revisão anota `revisoes_ia.documento_versao`. O documento vale mais que `INSTRUCOES_REVISAO`, menos o formato JSON e os dados pessoais; as regras fixas de `ajustarParecer()` continuam valendo. Radar de riscos (BSH Flow v1.0, gestor 20/12/2026): `src/lib/riscos-revisao.ts` calcula sem IA os riscos financeiro, prazo, fechamento e técnico (baixo/moderado/alto/crítico/indeterminado) no topo do relatório e no PDF; limites em `parametros_loja.revisao_ia_riscos`, editáveis na tela IA (proposta em `LIMITES_PADRAO`, a aprovar pelo gestor). BSH Flow (mesmo dia): abas Resumo/Financeiro/Prazo/Cliente/Técnica/Hunter; cenários atual x preço certo x alternativa condicionada (`src/lib/cenarios-revisao.ts`; a IA pode devolver `alternativa` com códigos a remover, o sistema calcula; o orçamento no Bling nunca muda); plano de ação em `revisao_ia_acoes` (linha nova a cada mudança, só por clique); Modo Cliente = rascunho para copiar, sem custo/margem/doadoras, nada enviado; Ensinar à IA em `revisao_ia_ensinamentos` (só validados pelo gestor, escopo modelo/regra geral, entram nas revisões; o documento mestre não muda).
- Memória da operação (fase 0 da IA gerencial, autorizada pelo gestor em 17/12/2026): o banco grava sozinho o livro de mudanças das OS (`os_bling_mudancas`, gatilho em `os_bling`: só o campo que mudou, origem sistema/Bling pelo diário `escritas_bling` que `blingEscrever` alimenta), a foto de hora em hora por situação (`os_fotos_hora`) e a foto diária das OS abertas às 21h Manaus (`os_fotos_dia`), por pg_cron. Só leitura do servidor; nada muda no Bling. Teste: `testes/memoria-operacao-banco.sh`.
- Travas da gravação no Bling (gestor, 20/12/2026, após auditoria): escrita no Bling com tempo limite de 25 s; queda, demora, resposta cortada e HTTP 5xx/408 = INCERTO (nunca "não gravou"). Tentativa "enviando"/"incerta" NUNCA é liberada pelo relógio: só depois de procurar no Bling pelo número tentado e pelo código ATD nas observações internas (automático ao abrir a prévia, a partir de 1 min da incerta / 5 min da sem resposta, ou pelo gestor no quadro "Gravações para conferir"). Número de OS único entre gravações vivas (índice `gravacoes_bling_numero_vivo`). Depois de gravar, a OS é relida inteira e comparada (`conferirOsGravada`): `gravacoes_bling.conferencia` = confirmada / divergente / nao_conferida / aceita. Teste do banco: `testes/gravar-bling-travas-banco.sh`.
- Migrações do banco ficam em `supabase/migrations/`, uma por mudança, nunca editando uma já aplicada.
