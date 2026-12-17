import "server-only";
// BSH BI · rodada dos avisos críticos (chamada pela rotina do banco, de 5 em 5 min).
// Lê só o necessário (mudanças de total das últimas horas), aplica as mesmas regras do Mapa vivo,
// e manda pela Chavinha o que é crítico e ainda não foi avisado. Nada vai ao Bling.
import { randomBytes } from "node:crypto";
import { clienteAdmin } from "@/lib/supabase/admin";
import { estacaoDe, type ChaveEstacao } from "@/lib/gerencia";
import { valorDaOs } from "@/lib/painel";
import { LINHAS, type Fila, type SituacaoFila } from "./horizonte";
import { detectar, type MudancaCampo, type OsAtual } from "./acontecimentos";
import { chaveDoAviso, planejarAvisos } from "./avisos";

type Admin = ReturnType<typeof clienteAdmin>;
const ROBO_EMAIL = "robo-mapa-vivo@sistema-os.invalid";
/** Janela lida a cada rodada (folga para a releitura de valores, que leva até ~45 min). */
const HORAS_JANELA = 6;

async function roboId(admin: Admin): Promise<string | null> {
  const { data } = await admin.from("usuarios").select("id").eq("email", ROBO_EMAIL).maybeSingle();
  if (data?.id) return String(data.id);
  const criado = await admin.auth.admin.createUser({ email: ROBO_EMAIL, password: randomBytes(32).toString("base64url"), email_confirm: true });
  const id = criado.data.user?.id;
  if (!id) return null;
  const { error } = await admin.from("usuarios").insert({ id, nome: "Mapa vivo", email: ROBO_EMAIL, perfil: "vendedor", ativo: false });
  return error ? null : id;
}

export async function rodadaAvisos(): Promise<string> {
  const admin = clienteAdmin();
  const agora = new Date().toISOString();
  const desde = new Date(Date.parse(agora) - HORAS_JANELA * 3600000).toISOString();

  const { data: mudancas, error } = await admin.from("os_bling_mudancas").select("bling_id, campo, antes, depois, visto_em")
    .eq("campo", "total").gte("visto_em", desde).order("id").limit(2000);
  if (error) throw new Error(error.message);
  const mud: MudancaCampo[] = (mudancas ?? []).map((m) => ({ ...m, bling_id: Number(m.bling_id) }));
  if (!mud.length) return "sem mudanças de valor";

  const ids = [...new Set(mud.map((m) => m.bling_id))];
  const { data: os, error: e2 } = await admin.from("os_bling").select("bling_id, numero, situacao_nome, total").in("bling_id", ids);
  if (e2) throw new Error(e2.message);
  const abertas: OsAtual[] = (os ?? []).map((o) => ({
    bling_id: Number(o.bling_id), numero: String(o.numero), cliente: "", cliente_id: null, situacao: String(o.situacao_nome ?? ""),
    estacao: estacaoDe(o.situacao_nome)?.chave ?? null, valor: valorDaOs(o.total), dias: null,
  }));
  const vazio = Object.fromEntries(LINHAS.map((k) => [k, { qtd: 0, valor: 0 }])) as Record<ChaveEstacao, Fila>;
  const lista = detectar({
    agora, desde, diasJanela: 1, registros: [], mudancas: mud, abertas,
    valores: new Map(abertas.map((o) => [o.bling_id, { numero: o.numero, cliente: "", valor: o.valor }])),
    filas: vazio, situacaoFila: {} as Record<ChaveEstacao, SituacaoFila>, capacidade: {} as Record<ChaveEstacao, number | null>, entradasPorDia: [],
  });

  const { count } = await admin.from("bi_avisos").select("chave", { count: "exact", head: true });
  const chaves = lista.map(chaveDoAviso);
  const { data: ja } = chaves.length ? await admin.from("bi_avisos").select("chave").in("chave", chaves) : { data: [] };
  const plano = planejarAvisos(lista, new Set((ja ?? []).map((j) => String(j.chave))), (count ?? 0) === 0);

  const registrar = async (l: typeof lista, enviado: boolean) => {
    if (!l.length) return;
    await admin.from("bi_avisos").upsert(l.map((a) => ({ chave: chaveDoAviso(a), regra: a.regra, bling_ids: a.os.map((o) => o.bling_id), titulo: a.titulo, enviado })),
      { onConflict: "chave", ignoreDuplicates: true });
  };
  await registrar(plano.linhaDeBase, false);
  if (!plano.mensagens.length) return plano.linhaDeBase.length ? `linha de base: ${plano.linhaDeBase.length}` : "nada novo";

  const robo = await roboId(admin);
  if (!robo) return "sem robô";
  const { data: gestores } = await admin.from("usuarios").select("id").eq("perfil", "gestor").eq("ativo", true);
  // Registra antes de mandar: se cair no meio, não repete aviso (melhor perder um que mandar em dobro).
  await registrar(plano.avisados, true);
  for (const m of plano.mensagens) {
    for (const g of gestores ?? []) {
      await admin.rpc("chavinha_aviso_sistema", { p_robo: robo, p_para: g.id, p_texto: m.texto, p_nivel: "critico", p_os: m.os, p_tela: "/mapa-vivo" });
    }
  }
  return `avisados: ${plano.avisados.length}`;
}
