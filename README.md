# bsh-sistema-os

Código do **Sistema de OS da BSH Norte**, primeira entrega da fundação E0: a recepção de balcão da ordem de serviço.

**Situação (06/12/2026):** pedaço 1 da fundação (esqueleto e login) autorizado pelo gestor e em revisão. Recepção, Bling, PrintNode e fotos ainda **não** foram construídos: cada pedaço seguinte precisa de novo OK do gestor.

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

Sem login, qualquer endereço volta para `/login` (`src/proxy.ts`). Cada tela e ação confere de novo, no servidor, se a pessoa está ativa e qual o perfil (`src/lib/usuario.ts`).

## Banco de dados

- Migrações versionadas em `supabase/migrations/`. A primeira (`20261206210000_usuarios_e_perfis.sql`) cria `public.usuarios` com **RLS ligado**:
  - sem login: nenhuma linha;
  - vendedor: só o próprio cadastro;
  - gestor ativo: todos;
  - ninguém altera pela chave pública; criar/alterar só pelo servidor, com a chave secreta, depois de conferir que quem pediu é gestor.
- Toda conta criada no login (Supabase Auth) ganha cadastro automático. **A primeira conta da base vira Gestor**; as demais nascem Vendedor, a menos que o servidor marque `app_metadata.perfil = "gestor"`.
- Desativar um usuário também bloqueia o login dele no Supabase.

### Aplicar a migração no `bsh-os-dev` (por enquanto, manual)

Supabase → projeto `bsh-os-dev` → **SQL Editor** → New query → colar o conteúdo do arquivo da migração → **Run**. Rode uma vez só. **Situação:** migração 0001 aplicada no `bsh-os-dev` em 06/12/2026 (RLS conferido; primeira conta = Gestor). (Mais adiante a aplicação pode ser automatizada pela Supabase CLI ou GitHub Actions; nesse caso, registrar esta migração como já aplicada com `supabase migration repair`.)

## Variáveis de ambiente (Vercel e `.env.local`)

| Nome | Segredo? | Para quê |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | não | Endereço do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | não (pública, protegida pelo RLS) | Login e leitura com RLS. Aceita também `NEXT_PUBLIC_SUPABASE_ANON_KEY`. |
| `SUPABASE_SECRET_KEY` | **sim, só servidor** | Criar e alterar acessos. Aceita também `SUPABASE_SERVICE_ROLE_KEY`. |
| `BLING_CLIENT_ID`, `BLING_CLIENT_SECRET`, `PRINTNODE_API_KEY` | sim | Ainda não usados (pedaços 4 e 8); o diagnóstico só mostra se existem. |

## Rodar localmente

```bash
npm install
npx supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit
# copie API_URL, PUBLISHABLE_KEY e SECRET_KEY de `npx supabase status` para .env.local
npm run dev
```

## Testes

- `npm run verificar`: tipos, lint e build.
- `npm run teste:seguranca`: confere o RLS e o login pela chave pública (13 verificações). Só roda contra o banco local; cria e apaga contas temporárias.
- `node testes/telas.cjs <pasta-prints>`: percorre as telas com Playwright (login, gestor, vendedor, desativação).
