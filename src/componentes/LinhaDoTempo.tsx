import { clienteDaSessao } from "@/lib/supabase/servidor";
import { CATEGORIAS_NOTA, SITUACOES_OPORTUNIDADE, dataHora } from "@/lib/formatos";
import { CATEGORIAS_FOTO, reais } from "@/lib/atendimento";

type Evento = {
  id: number;
  tipo: string;
  usuario_id: string | null;
  dados: Record<string, unknown>;
  criado_em: string;
  maquina_id: string | null;
};

const ROTULOS: Record<string, string> = {
  cliente_cadastrado: "Cliente cadastrado",
  cliente_trazido_do_bling: "Cliente trazido do Bling",
  cliente_ligado_ao_kommo: "Cliente ligado ao contato do Kommo",
  cliente_alterado: "Dados do cliente alterados",
  contato_cadastrado: "Pessoa de contato adicionada",
  contato_alterado: "Pessoa de contato alterada",
  maquina_cadastrada: "Máquina cadastrada",
  maquina_alterada: "Dados da máquina alterados",
  troca_de_dono: "Troca de dono (máquina entrou)",
  maquina_saiu_do_cliente: "Troca de dono (máquina saiu)",
  nota_cliente: "Nota",
  oportunidade_situacao: "Oportunidade de venda",
  atendimento_iniciado: "Atendimento iniciado",
  atendimento_alterado: "Atendimento alterado",
  ciencia_taxa: "Cliente informado e de acordo com a taxa",
  taxa_dispensada: "Taxa de análise dispensada",
  desistiu_na_entrada: "Desistiu na entrada",
  os_aberta: "OS aberta (aguardando Bling)",
  foto_anexada: "Foto anexada",
  foto_adicionada_depois: "Foto adicionada depois",
};

const NOMES_CAMPOS: Record<string, string> = {
  nome: "nome",
  celular: "celular",
  documento: "CPF/CNPJ",
  tipo_pessoa: "tipo de pessoa",
  email: "e-mail",
  cep: "CEP",
  endereco: "endereço",
  endereco_numero: "número",
  complemento: "complemento",
  bairro: "bairro",
  cidade: "cidade",
  uf: "UF",
  nota_fiscal: "NF / remessa",
  telefone: "telefone",
  ativo: "ativo",
  entrega_maquina: "entrega a máquina",
  decide_orcamento: "decide o orçamento",
  recebe_mensagens: "recebe mensagens",
  marca: "marca",
  modelo: "modelo",
  modelo_a_conferir: "modelo a conferir",
  tipo: "tipo",
  sem_serie: "sem série",
  numero_serie: "série",
  tensao: "tensão",
  tipo_atendimento: "tipo de atendimento",
  entregue_por_contato_id: "quem entregou",
  os_anterior_numero: "OS anterior",
  os_anterior_bling_id: "OS anterior (ID no Bling)",
  os_anterior_conclusao: "conclusão da OS anterior",
  retorno_prazo_fonte: "prazo conferido por",
  servico_bling_id: "serviço (ID no Bling)",
  bling_contato_id: "contato no Bling (ID)",
  retorno_dentro_prazo: "dentro de 90 dias",
  mau_uso: "mau uso",
  garantia_fabricante: "fabricante",
  garantia_linha: "linha Bosch",
  garantia_data_compra: "data da nota",
  garantia_extensao: "extensão Bosch",
  defeitos_rapidos: "defeitos",
  defeito_relatado: "defeito relatado",
  condicao: "condição",
  condicao_obs: "obs. da condição",
  acessorios: "acessórios",
  acessorios_nenhum: "nenhum acessório",
  acessorios_obs: "obs. dos acessórios",
  pedidos_cliente: "observações do cliente",
  prazo_cliente: "prazo do cliente",
  servico_descricao: "serviço",
  valor_servico: "mão de obra",
  taxa_analise: "taxa",
  ciencia_em: "ciência",
  ciencia_por: "ciência (quem)",
  ciencia_valor: "ciência (valor)",
};

function valorTexto(v: unknown): string {
  if (v === null || v === undefined || v === "") return "vazio";
  if (Array.isArray(v)) {
    if (v.length === 0) return "vazio";
    return v.map((x) => (typeof x === "object" && x ? [x.item, x.qtd ? `x${x.qtd}` : "", x.texto ?? ""].filter(Boolean).join(" ") : String(x))).join(", ");
  }
  if (v === true) return "sim";
  if (v === false) return "não";
  if (v === "bling_conclusao") return "data de conclusão no Bling";
  if (v === "atendente") return "atendente";
  return String(v);
}

function Detalhe({ evento }: { evento: Evento }) {
  const d = evento.dados ?? {};
  if (evento.tipo === "nota_cliente") {
    return (
      <span>
        <span className="etiqueta">{CATEGORIAS_NOTA[String(d.categoria)] ?? "Nota"}</span> {String(d.texto ?? "")}
      </span>
    );
  }
  if (evento.tipo === "oportunidade_situacao") {
    return <span>Situação: {SITUACOES_OPORTUNIDADE[String(d.situacao)] ?? String(d.situacao ?? "")}</span>;
  }
  if (evento.tipo === "troca_de_dono" || evento.tipo === "maquina_saiu_do_cliente") {
    return <span>Motivo: {String(d.motivo ?? "")}</span>;
  }
  if (evento.tipo === "cliente_cadastrado" && d.motivo_outro_cliente) {
    return <span>Havia cadastro parecido. Motivo para ser outro cliente: {String(d.motivo_outro_cliente)}</span>;
  }
  if (evento.tipo === "ciencia_taxa") return <span>Valor: {reais(Number(d.valor))}</span>;
  if (evento.tipo === "taxa_dispensada") return <span>{reais(Number(d.valor))}. Motivo: {String(d.motivo ?? "")}</span>;
  if (evento.tipo === "desistiu_na_entrada") {
    return <span>{d.valor_taxa !== undefined ? `Taxa: ${reais(Number(d.valor_taxa))}` : ""}{d.motivo ? `. ${String(d.motivo)}` : ""}</span>;
  }
  if (evento.tipo === "os_aberta") return <span>Taxa: {reais(Number(d.taxa))}</span>;
  if (evento.tipo === "foto_anexada" || evento.tipo === "foto_adicionada_depois") {
    return <span>{CATEGORIAS_FOTO[String(d.categoria)] ?? ""} ({d.origem === "camera" ? "câmera" : "arquivo"})</span>;
  }
  if (evento.tipo === "maquina_cadastrada") {
    return <span>{[d.marca, d.modelo, d.serie ? `série ${d.serie}` : "sem série"].filter(Boolean).join(" · ")}</span>;
  }
  const campos = d.campos as Record<string, { antes: unknown; depois: unknown }> | undefined;
  if (campos) {
    return (
      <span>
        {Object.entries(campos)
          .filter(([k]) => !k.endsWith("_normalizada"))
          .map(([k, v]) => `${NOMES_CAMPOS[k] ?? k}: ${valorTexto(v.antes)} → ${valorTexto(v.depois)}`)
          .join("; ")}
      </span>
    );
  }
  return null;
}

export default async function LinhaDoTempo({ clienteId, maquinaId, ordemId }: { clienteId?: string; maquinaId?: string; ordemId?: string }) {
  const supabase = await clienteDaSessao();
  let consulta = supabase
    .from("eventos")
    .select("id, tipo, usuario_id, dados, criado_em, maquina_id")
    .order("criado_em", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (clienteId) consulta = consulta.eq("cliente_id", clienteId);
  if (maquinaId) consulta = consulta.eq("maquina_id", maquinaId);
  if (ordemId) consulta = consulta.eq("ordem_id", ordemId);
  const [{ data: eventos }, { data: nomes }] = await Promise.all([consulta, supabase.rpc("nomes_usuarios")]);
  const nomePor = new Map(((nomes ?? []) as { id: string; nome: string }[]).map((n) => [n.id, n.nome]));
  const lista = (eventos ?? []) as Evento[];

  if (lista.length === 0) return <p className="suave pequeno">Nada registrado ainda.</p>;

  return (
    <ul className="linha-tempo">
      {lista.map((e) => (
        <li key={e.id}>
          <div className="pequeno suave">
            {dataHora(e.criado_em)} · {e.usuario_id ? nomePor.get(e.usuario_id) ?? "usuário" : "sistema"}
          </div>
          <div>
            <strong>{ROTULOS[e.tipo] ?? e.tipo}</strong>
            {" "}
            <Detalhe evento={e} />
          </div>
        </li>
      ))}
    </ul>
  );
}
