import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { recusaGelo, riscoDoGelo, geloVale, podeCongelar, textoAte } from "@/lib/congelamento";
import { filaDaSituacao, minutoManaus, type Os } from "@/lib/oficina";
import { avisarEquipe, carregarOficina, registrar, type Admin, type Oficina } from "@/lib/oficina-servidor";
import { exigirSemPedido } from "@/lib/baixa-nativa-servidor";
import { fecharSeAcabou } from "@/lib/compras-servidor";

// Congelar e descongelar OS: a única porta, para a tela do PCP e para a Chavinha. Quem chama já conferiu o perfil
// (gestor ou PCP). Nada vai ao Bling: a situação, a sacola, o que já foi comprado e a data combinada ficam como estão.

export class AvisoGelo extends Error {}
type Quem = { id: string; nome: string };
const primeiro = (nome: string) => nome.trim().split(" ")[0];
const semSql = (e: { code?: string; message?: string }) => e.code === "PGRST202" || e.code === "PGRST205" || e.code === "42P01" || e.code === "42883" || /schema cache|does not exist/i.test(e.message ?? "");
const falhou = (e: { code?: string; message: string }): Error => (semSql(e) ? new AvisoGelo("Falta rodar o SQL do congelamento no Supabase.") : new Error(e.message));
const comQuem = (of: Oficina, id: number) => { const c = of.entrada.emCurso.find((x) => x.id === id); return c && (of.entrada.equipe.find((p) => p.id === c.pessoa)?.nome ?? "alguém"); };
const emCurso = (o: Os, nome: string) => new AvisoGelo(`${nome} está trabalhando na OS ${o.n} agora. Peça para terminar ou parar na tela da oficina e congele depois.`);

/** Confere o pedido sem gravar nada. Devolve o risco para a data combinada, para a pessoa decidir sabendo. */
export async function conferirGelo(admin: Admin, of: Oficina, o: Os, ate: string | null, motivo: string): Promise<{ risco: string; volta: string }> {
  const nao = recusaGelo(ate, motivo, of.entrada.agora), nome = comQuem(of, o.id);
  if (nao) throw new AvisoGelo(nao);
  if (o.st !== "congelada" && !podeCongelar(o.st)) throw new AvisoGelo(`A OS ${o.n} está em "${o.bling}" e não dá para congelar.`);
  if (nome) throw emCurso(o, nome);
  await exigirSemPedido(admin, o.id);
  return { risco: riscoDoGelo(o, { st: o.gelo?.st ?? o.st, ate }, of.entrada), volta: textoAte(ate, of.entrada.agora) };
}

/** Congela, ou muda o dia e o motivo de quem já está congelada. */
export async function congelar(admin: Admin, of: Oficina, o: Os, ate: string | null, motivo: string, eu: Quem): Promise<string> {
  const { risco, volta } = await conferirGelo(admin, of, o, ate, motivo), t = motivo.trim().slice(0, 300);
  const { data, error } = await admin.rpc("oficina_congelar", { p_os: o.id, p_ate: ate, p_motivo: t, p_por: eu.id });
  if (error) throw falhou(error);
  if (data === "em_curso") throw emCurso(o, "Um técnico");
  // Ainda não comprado sai do lote e volta a faltar: ao descongelar, entra na compra de novo. O já comprado segue e vai para a sacola.
  const { data: tirados, error: e } = await admin.from("compras_itens").update({ situacao: "tirada" }).eq("bling_id", o.id).in("situacao", ["cotando", "marcus"]).select("lote_id, nome");
  if (e) throw new Error(e.message);
  for (const l of new Set((tirados ?? []).map((x) => Number(x.lote_id)))) await fecharSeAcabou(admin, l);
  const fora = [...new Set((tirados ?? []).map((x) => String(x.nome)))].join(", ");
  await registrar(admin, primeiro(eu.nome), `${data === "mudou" ? "Congelamento mudado" : "Congelada"}, ${volta}. ${t}${fora ? ` Saiu da compra: ${fora}.` : ""}${risco ? ` Risco: ${risco}` : ""}`, { id: o.id });
  if (risco) await avisarRisco(admin, o, ate, risco, `${primeiro(eu.nome)} congelou: ${t}.`);
  return `OS ${o.n} congelada, ${volta}.${fora ? ` Saiu da compra: ${fora}.` : ""}${risco ? " O consultor e o PCP foram avisados do risco." : ""}`;
}

export async function descongelar(admin: Admin, o: Os, eu: Quem): Promise<string> {
  const { data, error } = await admin.from("oficina_congelamentos").update({ liberada_em: new Date().toISOString(), liberada_por: eu.id, liberada_como: "manual" }).eq("bling_id", o.id).is("liberada_em", null).select("id");
  if (error) throw falhou(error);
  if (!data?.length) return `A OS ${o.n} já não está congelada.`;
  await registrar(admin, primeiro(eu.nome), "Descongelada, de volta à programação", { id: o.id });
  return `OS ${o.n} descongelada. Já voltou para a programação.`;
}

/** Um aviso por OS, data combinada e prazo do gelo. Quem recebe: o consultor da OS e o PCP. */
async function avisarRisco(admin: Admin, o: Os, ate: string | null, risco: string, antes = ""): Promise<boolean> {
  const chave = `gelo:${o.id}:${o.saida}:${ate ?? "manual"}`;
  const { data } = await admin.from("oficina_sugestoes").upsert({ chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
  if (!data?.length) return false;
  const texto = `OS ${o.n}, ${o.maq}, ${o.cli}, congelada no PCP. ${antes ? `${antes} ` : ""}${risco} Descongele ou combine nova data com o cliente.`;
  const quem = [...await avisarEquipe("consultor", texto, { os: o.n, id: o.id }), ...await avisarEquipe("pcp", texto, { os: o.n, id: o.id })];
  // Ninguém recebeu: solta a chave para tentar na próxima leitura.
  if (!quem.length) await admin.from("oficina_sugestoes").delete().eq("chave", chave);
  return quem.length > 0;
}

/**
 * Depois de cada leitura do Bling: encerra o gelo que chegou no dia (a programação já conta a OS desde a meia-noite) e o
 * da OS que saiu da oficina, e avisa quando uma congelada passa a ameaçar a data combinada.
 */
export async function rodadaDoGelo(): Promise<void> {
  try {
    const admin = clienteAdmin(), { data, error } = await admin.from("oficina_congelamentos").select("id, bling_id, ate, os_bling(numero, situacao_nome)").is("liberada_em", null);
    if (error || !data?.length) return;
    const agora = minutoManaus(new Date()), voltaram: string[] = [];
    for (const g of data) {
      const os = g.os_bling as unknown as { numero: string; situacao_nome: string | null } | null, saiu = !filaDaSituacao(os?.situacao_nome);
      if (!saiu && geloVale(g.ate as string | null, agora)) continue;
      const { data: meu } = await admin.from("oficina_congelamentos").update({ liberada_em: new Date().toISOString(), liberada_como: saiu ? "saiu" : "data" }).eq("id", g.id).is("liberada_em", null).select("id");
      if (!meu?.length) continue;
      await registrar(admin, "BSH Flow", saiu ? `Congelamento encerrado: no Bling a OS foi para "${os?.situacao_nome ?? "outra situação"}"` : "Descongelada pela data, de volta à programação", { id: Number(g.bling_id) });
      if (!saiu && os) voltaram.push(os.numero);
    }
    if (voltaram.length) await avisarEquipe("pcp", `${voltaram.length === 1 ? `A OS ${voltaram[0]} descongelou` : `As OS ${voltaram.join(", ")} descongelaram`} hoje, pela data marcada, e já ${voltaram.length === 1 ? "está" : "estão"} na programação.`, { os: voltaram.length === 1 ? voltaram[0] : null, tela: "/pcp/programacao" });
    const of = await carregarOficina();
    if (of.semSql || of.erro) return;
    for (const o of of.entrada.os) {
      const risco = o.st === "congelada" && o.gelo ? riscoDoGelo(o, o.gelo, of.entrada) : "";
      if (risco && await avisarRisco(admin, o, o.gelo!.ate, risco, `Motivo: ${o.gelo!.motivo}.`)) await registrar(admin, "BSH Flow", `Congelada com a data em risco, consultor e PCP avisados. ${risco}`, { id: o.id });
    }
  } catch (e) {
    console.error("oficina gelo", e instanceof Error ? e.message : e);
  }
}
