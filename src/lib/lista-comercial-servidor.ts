import "server-only";
import { carregarContatos } from "@/app/(sistema)/painel/contatos";
import { carregarPainel } from "@/app/(sistema)/painel/dados";
import { carregarResultado } from "@/app/(sistema)/painel/resultado";
import { hojeManaus } from "@/lib/atendimento";
import { lerEtapa, momentoDe, textoFechamento, textoLembrete, textoManha, textoResumo, type Dia, type Etapa, type Momento } from "@/lib/lista-comercial";
import { minutoManaus } from "@/lib/oficina";
import { avisarEquipe } from "@/lib/oficina-servidor";
import { lojaAberta } from "@/lib/painel";
import { contatosPorOs } from "@/lib/painel-contatos";
import { metaDoPeriodo, proximoAberto, realizado } from "@/lib/painel-filtros";
import { clienteAdmin } from "@/lib/supabase/admin";

// Lista das 7h30, lembrete das 14h e fechamento das 17h (sábado, 12h), pela Chavinha (gestor, 27/12/2026).
// Só lê e avisa a equipe: nada vai ao Bling nem ao cliente. Regras em lista-comercial.ts.
const CHAVE = "listas_diarias";

/** Falha de leitura vira erro: na dúvida, não manda nada. */
export async function etapaDaLista(): Promise<Etapa> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", CHAVE).maybeSingle();
  if (error) throw new Error("Não consegui ler como a lista diária é enviada.");
  return lerEtapa(data?.valor);
}
/** Só chamar depois de exigirGestor(). */
export async function gravarEtapa(etapa: Etapa, gestorId: string): Promise<void> {
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: CHAVE, valor: { etapa }, descricao: "Lista diária do Neto: 0 desligada, 1 o gestor encaminha, 2 direto com cópia, 3 direto.",
    atualizado_por: gestorId, atualizado_em: new Date().toISOString(),
  });
  if (error) throw new Error("Não consegui gravar como a lista diária é enviada.");
}

async function lerDia(hoje: string, feriados: ReadonlySet<string>): Promise<Dia> {
  const admin = clienteAdmin();
  const [painel, r, { data: pessoas, error }] = await Promise.all([carregarPainel(true), carregarResultado(hoje), admin.from("usuarios").select("id, nome").eq("ativo", true)]);
  if (error) throw new Error(`usuarios: ${error.message}`);
  const contatos = await carregarContatos(new Set(painel.lista.map((o) => o.bling_id)), hoje);
  if (!contatos) throw new Error("contatos não lidos");
  const ultimo = contatosPorOs(contatos, hoje), m = r.metas;
  const feito = (per: "hoje" | "mes") => { const a = realizado(r.aprovacoes, per, hoje, []); return { entradas: realizado(r.entradas, per, hoje, []).qtd, aprovacoes: a.qtd, valor: a.valor }; };
  const meta = (v: number) => metaDoPeriodo(v, "hoje", hoje, feriados).meta;
  return {
    datas: { hoje, proximo: proximoAberto(hoje, feriados) }, lista: painel.lista.map((o) => ({ ...o, contato: ultimo.get(o.bling_id) ?? null })), contatos,
    neto: new Set((pessoas ?? []).filter((u) => /\bneto\b/i.test(String(u.nome))).map((u) => String(u.id))),
    meta: { entradas: meta(m.entrada), aprovacoes: meta(m.aprovacoes), valor: meta(m.valor) }, metaMes: { entradas: m.entrada, aprovacoes: m.aprovacoes, valor: m.valor },
    hoje: feito("hoje"), mes: feito("mes"),
  };
}

type Recado = { para: "neto" | "gestores"; texto: string };
/** Quem recebe o quê em cada etapa. */
function recados(momento: Momento, etapa: Etapa, x: Dia): Recado[] {
  const texto = momento === "manha" ? textoManha(x) : momento === "lembrete" ? textoLembrete(x) : textoFechamento(x);
  const l: Recado[] = [];
  if (etapa === 1) { if (momento === "manha") l.push({ para: "gestores", texto: `Lista do Neto. Confira e encaminhe:\n\n${texto}` }); }
  else if (texto) {
    l.push({ para: "neto", texto });
    if (etapa === 2 && momento === "manha") l.push({ para: "gestores", texto: `Cópia da lista do Neto:\n\n${texto}` });
  }
  if (momento === "fechamento") l.push({ para: "gestores", texto: textoResumo(x) });
  return l;
}

/** Depois de cada leitura do Bling: manda o recado da hora, uma vez só. Nunca lança erro. */
export async function rodadaDoComercial(): Promise<string | null> {
  const hoje = hojeManaus(), momento = momentoDe(minutoManaus(new Date()) % 1440, new Date(`${hoje}T12:00:00Z`).getUTCDay() === 6);
  if (!momento) return null;
  const admin = clienteAdmin(), chave = `comercial:${momento}:${hoje}`;
  try {
    const { data: ja } = await admin.from("oficina_sugestoes").select("chave").eq("chave", chave).maybeSingle();
    if (ja) return null;
    const etapa = await etapaDaLista();
    if (!etapa || (etapa === 1 && momento === "lembrete")) return null;
    const { data: f, error } = await admin.from("parametros_loja").select("valor").eq("chave", "feriados").maybeSingle();
    if (error) throw new Error(error.message);
    const feriados = new Set(Array.isArray(f?.valor) ? (f.valor as unknown[]).map(String) : []);
    if (!lojaAberta(hoje, feriados)) return null;
    const l = recados(momento, etapa, await lerDia(hoje, feriados));
    // Só quem grava a chave manda (duas rotinas podem passar aqui no mesmo minuto).
    const { data } = await admin.from("oficina_sugestoes").upsert({ chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
    if (!data?.length) return null;
    let foram = 0;
    for (const r of l) foram += (await avisarEquipe(r.para, r.texto, { tela: "/painel" })).length;
    if (l.length && !foram) { await admin.from("oficina_sugestoes").delete().eq("chave", chave); return null; }
    return `${momento} ${hoje}`;
  } catch (e) {
    console.error("lista do comercial", e instanceof Error ? e.message : e);
    return null;
  }
}
