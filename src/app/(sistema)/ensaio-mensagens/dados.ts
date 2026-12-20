import "server-only";
import { blingGet } from "@/lib/bling";
import { buscarOsBlingPorNumero } from "@/lib/bling-leitura";
import { clienteAdmin } from "@/lib/supabase/admin";
import { CONTATO_BLING_ENSAIO } from "@/lib/kommo-envio";
import { pareceGarantia, temEmojiQueOKommoApaga, textoBoasVindas, textoCombinado } from "@/lib/mensagens-cliente";

type ItemApi = { valorTotal?: number; valorUnitario?: number; horas?: number; quantidade?: number };
type OsApi = {
  id: number; numero?: string | number; data?: string;
  situacao?: { nome?: string };
  contato?: { id?: number; nome?: string };
  equipamento?: string; descricaoProblema?: string; observacoes?: string; observacoesInternas?: string; observacoesServico?: string;
  servicos?: ItemApi[]; totalServicos?: number;
};

export type OsEnsaio = {
  blingId: number;
  numero: string;
  situacao: string;
  cliente: string;
  valorServico: number;
  mensagem: string;
  combinado: string;
  /** Motivos que impedem o ensaio (vazio = pode rodar). */
  bloqueios: string[];
};

const so = (t: string) => t.replace(/\D/g, "").replace(/^0+/, "");

/** Lê a OS direto do Bling (nunca da tela) e monta os textos. Lança erro se não achar. */
export async function lerOsDoEnsaio(numero: string): Promise<OsEnsaio> {
  const alvo = so(numero);
  if (!alvo || alvo.length > 9) throw new Error("Digite o número da OS (só números).");
  const { data: local } = await clienteAdmin().from("os_bling").select("bling_id").eq("numero", alvo).limit(2);
  let ids = (local ?? []).map((o) => Number(o.bling_id));
  if (ids.length === 0) ids = (await buscarOsBlingPorNumero(alvo)).map((o) => o.bling_id);
  if (ids.length === 0) throw new Error(`Não achei a OS ${alvo} no Bling.`);
  if (ids.length > 1) throw new Error(`Há mais de uma OS com o número ${alvo} no Bling. Use outra OS de teste.`);

  const os = (await blingGet<{ data?: OsApi }>(`/ordens/servico/${ids[0]}`)).data;
  if (!os) throw new Error("O Bling não devolveu a OS.");
  const contatoId = Number(os.contato?.id ?? 0);
  let cliente = String(os.contato?.nome ?? "").trim();
  if (!cliente && contatoId) cliente = String((await blingGet<{ data?: { nome?: string } }>(`/contatos/${contatoId}`)).data?.nome ?? "").trim();
  const valorServico = Number(os.totalServicos ?? 0) || (os.servicos ?? []).reduce((s, i) => s + Number(i.valorTotal ?? i.valorUnitario ?? 0), 0);

  const mensagem = textoBoasVindas({ numero: String(os.numero ?? alvo), cliente, equipamento: os.equipamento ?? "", problema: os.descricaoProblema ?? "" });
  const combinado = textoCombinado(valorServico);
  const bloqueios: string[] = [];
  if (contatoId !== CONTATO_BLING_ENSAIO) bloqueios.push(`Esta OS é de outro cliente (contato ${contatoId || "?"}). O ensaio só roda com OS do cliente TESTE BSH.`);
  if (!(valorServico > 0)) bloqueios.push("A OS está sem valor de serviço: o Combinado sairia com taxa R$ 0,00 (o Make também não envia).");
  if (pareceGarantia(os.equipamento, os.descricaoProblema, os.observacoes, os.observacoesServico, os.observacoesInternas)) bloqueios.push("A OS fala em garantia: o ensaio é só do formato normal (garantia usa outro texto e não leva Combinado).");
  if (!String(os.descricaoProblema ?? "").trim()) bloqueios.push("A OS está sem problema relatado.");
  if (temEmojiQueOKommoApaga(mensagem + combinado)) bloqueios.push("O texto tem emoji que o Kommo apaga.");
  return { blingId: os.id, numero: String(os.numero ?? alvo), situacao: os.situacao?.nome ?? "", cliente, valorServico, mensagem, combinado, bloqueios };
}
