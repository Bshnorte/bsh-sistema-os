import { clienteDaSessao } from "@/lib/supabase/servidor";
import { CATEGORIAS_NOTA, dataHora } from "@/lib/formatos";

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
  cliente_alterado: "Dados do cliente alterados",
  contato_cadastrado: "Pessoa de contato adicionada",
  contato_alterado: "Pessoa de contato alterada",
  maquina_cadastrada: "Máquina cadastrada",
  maquina_alterada: "Dados da máquina alterados",
  troca_de_dono: "Troca de dono (máquina entrou)",
  maquina_saiu_do_cliente: "Troca de dono (máquina saiu)",
  nota_cliente: "Nota",
};

const NOMES_CAMPOS: Record<string, string> = {
  nome: "nome",
  celular: "celular",
  documento: "CPF/CNPJ",
  tipo_pessoa: "tipo de pessoa",
  email: "e-mail",
  cep: "CEP",
  endereco: "endereço",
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
};

function valorTexto(v: unknown): string {
  if (v === null || v === undefined || v === "") return "vazio";
  if (v === true) return "sim";
  if (v === false) return "não";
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
  if (evento.tipo === "troca_de_dono" || evento.tipo === "maquina_saiu_do_cliente") {
    return <span>Motivo: {String(d.motivo ?? "")}</span>;
  }
  if (evento.tipo === "cliente_cadastrado" && d.motivo_outro_cliente) {
    return <span>Havia cadastro parecido. Motivo para ser outro cliente: {String(d.motivo_outro_cliente)}</span>;
  }
  if (evento.tipo === "maquina_cadastrada") {
    return <span>{[d.marca, d.modelo, d.serie ? `série ${d.serie}` : "sem série"].filter(Boolean).join(" · ")}</span>;
  }
  const campos = d.campos as Record<string, { antes: unknown; depois: unknown }> | undefined;
  if (campos) {
    return (
      <span>
        {Object.entries(campos)
          .map(([k, v]) => `${NOMES_CAMPOS[k] ?? k}: ${valorTexto(v.antes)} → ${valorTexto(v.depois)}`)
          .join("; ")}
      </span>
    );
  }
  return null;
}

export default async function LinhaDoTempo({ clienteId, maquinaId }: { clienteId?: string; maquinaId?: string }) {
  const supabase = await clienteDaSessao();
  let consulta = supabase
    .from("eventos")
    .select("id, tipo, usuario_id, dados, criado_em, maquina_id")
    .order("criado_em", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (clienteId) consulta = consulta.eq("cliente_id", clienteId);
  if (maquinaId) consulta = consulta.eq("maquina_id", maquinaId);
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
