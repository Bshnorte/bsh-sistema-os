import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { blingGet } from "@/lib/bling";
import { clienteAdmin } from "@/lib/supabase/admin";
import { hojeManaus } from "@/lib/atendimento";
import { remessaDoTexto, serieLimpa, type DadosOrcamento, type ItemOrc, type Loja } from "@/lib/orcamento";

// Dados do orçamento em PDF, lidos do Bling NA HORA (não da cópia de 5 min):
// o PDF tem de mostrar exatamente o que está na OS do Bling. Só GET.

/** Dados da loja no cabeçalho do PDF. Valores provisórios: Marcus confirma CNPJ, endereço e telefone. */
export const LOJA_PADRAO: Loja = {
  // Dados da ficha cadastral da loja (Marcus, 13/12/2026). Validade 15 dias confirmada.
  nome: "P P OLYMPIO (BSH Norte)",
  documento: "CNPJ 20.783.554/0001-10",
  endereco: "Rua Barão do Rio Branco, 1021, Loja 05, Flores, Manaus/AM, CEP 69058-581",
  contato: "(92) 3342-9945 · WhatsApp (92) 98273-3819 · comercial@bshnorte.com",
  validadeDias: 15,
  condicoes: [
    "Prazo: 4 dias úteis após a aprovação.",
    "Garantia do serviço: 90 dias a partir da conclusão.",
    "Máquina pronta e não retirada: estadia de R$ 2,00 por dia após 7 dias.",
  ],
};

export type ItemApi = { produto?: { nome?: string; codigo?: string }; quantidade?: number; horas?: number; valorUnitario?: number; valorTotal?: number; desconto?: number };
type OsApi = {
  id: number; numero?: string | number; data?: string; situacao?: { id?: number; nome?: string };
  equipamento?: string; numeroSerieEquipamento?: string; descricaoProblema?: string;
  observacoes?: string; observacoesInternas?: string; observacoesServico?: string;
  desconto?: { valor?: number; unidade?: string } | number; total?: number; totalPecas?: number; totalServicos?: number;
  contato?: { id?: number; nome?: string; numeroDocumento?: string };
  servicos?: ItemApi[]; pecas?: ItemApi[];
};
type ContatoApi = { id: number; nome?: string; fantasia?: string; tipo?: string; numeroDocumento?: string; celular?: string; telefone?: string; email?: string; emailNotaFiscal?: string };

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const cent = (v: number) => Math.round(v * 100) / 100;

export function itemDaApi(i: ItemApi, servico: boolean): ItemOrc {
  const qtd = n(servico ? (i.horas ?? i.quantidade ?? 1) : (i.quantidade ?? 1)) || 1;
  const unit = n(i.valorUnitario);
  const desc = n(i.desconto); // percentual no Bling
  const bruto = i.valorTotal != null ? n(i.valorTotal) : qtd * unit * (1 - desc / 100);
  return { codigo: (i.produto?.codigo ?? "").trim(), nome: (i.produto?.nome ?? "").trim(), quantidade: qtd, unitario: unit, total: cent(bruto) };
}

/** Contatos da lista de exceção (só e-mail, sem WhatsApp): IDs do Bling guardados em parametros_loja. */
export async function listaExcecao(): Promise<Set<number>> {
  const { data } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", "lista_excecao").maybeSingle();
  const ids = Array.isArray(data?.valor) ? (data!.valor as unknown[]) : [];
  return new Set(ids.map((x) => Number(x)).filter(Number.isSafeInteger));
}

/** Como listaExcecao, mas lança erro se não conseguir ler: quem ENVIA não pode supor lista vazia. */
export async function naListaDeExcecao(contatoBlingId: number): Promise<boolean> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", "lista_excecao").maybeSingle();
  if (error || !Array.isArray(data?.valor)) throw new Error("Não consegui ler a lista de exceção (empresas que não recebem WhatsApp).");
  return (data.valor as unknown[]).some((x) => Number(x) === contatoBlingId);
}

export async function lerDadosOrcamento(blingId: number, excecao?: Set<number>): Promise<DadosOrcamento> {
  const os = (await blingGet<{ data?: OsApi }>(`/ordens/servico/${blingId}`)).data;
  if (!os) throw new Error("OS não encontrada no Bling.");
  const contatoId = n(os.contato?.id);
  let contato: ContatoApi | undefined;
  if (contatoId) contato = (await blingGet<{ data?: ContatoApi }>(`/contatos/${contatoId}`).catch(() => ({ data: undefined }))).data;
  const lista = excecao ?? (await listaExcecao());
  const { data: nossa } = await clienteAdmin().from("ordens_servico").select("nota_fiscal").eq("bling_os_id", blingId).maybeSingle();
  const pecas = (os.pecas ?? []).map((i) => itemDaApi(i, false));
  const servicos = (os.servicos ?? []).map((i) => itemDaApi(i, true));
  const soma = cent(pecas.reduce((a, p) => a + p.total, 0) + servicos.reduce((a, s) => a + s.total, 0));
  const total = os.total != null ? cent(n(os.total)) : soma;
  return {
    blingId,
    numero: String(os.numero ?? blingId),
    situacao: os.situacao?.nome ?? "",
    emitidoEm: hojeManaus(),
    cliente: {
      nome: (contato?.nome || os.contato?.nome || "").trim(),
      documento: formatarDocumento(contato?.numeroDocumento || os.contato?.numeroDocumento || ""),
      tipo: contato?.tipo ?? "",
      celular: contato?.celular || contato?.telefone || "",
      email: contato?.email || "",
    },
    equipamento: (os.equipamento ?? "").split(/\r?\n/)[0].trim(),
    serie: serieLimpa(os.numeroSerieEquipamento, os.equipamento),
    defeito: (os.descricaoProblema ?? "").trim(),
    // 1º o campo "Nº da NF / remessa" do sistema novo; senão, "REMESSA 123" escrito na OS do Bling.
    remessa: (nossa?.nota_fiscal ?? "").trim() || remessaDoTexto(os.equipamento, os.numeroSerieEquipamento, os.observacoes, os.observacoesInternas, os.observacoesServico, os.descricaoProblema),
    pecas,
    servicos,
    desconto: soma - total > 0.009 ? cent(soma - total) : 0,
    total,
    excecao: lista.has(contatoId),
  };
}

function formatarDocumento(d: string): string {
  const s = d.replace(/\D/g, "");
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return d;
}

let logoCache: Uint8Array | null | undefined;
export async function logoDaLoja(): Promise<Uint8Array | null> {
  if (logoCache !== undefined) return logoCache;
  try {
    logoCache = new Uint8Array(await readFile(path.join(process.cwd(), "public", "logo-bshnorte.png")));
  } catch {
    logoCache = null;
  }
  return logoCache;
}
