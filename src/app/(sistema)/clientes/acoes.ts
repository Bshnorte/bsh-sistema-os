"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { precisaVerificarKommo, vincularClienteKommo, type ClienteParaKommo } from "@/lib/kommo-api";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { celularValido, documentoValido, emailValido, soDigitos, TIPOS_NOTA } from "@/lib/formatos";

export type Semelhante = {
  id: string;
  codigo: string;
  nome: string;
  celular: string;
  documento: string | null;
  motivo: string;
};

export type DadosCliente = {
  nome: string;
  celular: string;
  tipo_pessoa: string;
  documento: string;
  email: string;
  cep: string;
  endereco: string;
  endereco_numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
};

export type EstadoCliente = {
  erro?: string;
  valores?: DadosCliente;
  semelhantes?: Semelhante[];
  existente?: { id: string; nome: string };
};

function lerCliente(form: FormData): DadosCliente {
  return {
    nome: String(form.get("nome") ?? "").trim().replace(/\s+/g, " "),
    celular: soDigitos(form.get("celular")),
    tipo_pessoa: form.get("tipo_pessoa") === "juridica" ? "juridica" : "fisica",
    documento: soDigitos(form.get("documento")),
    email: String(form.get("email") ?? "").trim().toLowerCase(),
    cep: soDigitos(form.get("cep")),
    endereco: String(form.get("endereco") ?? "").trim(),
    endereco_numero: String(form.get("endereco_numero") ?? "").trim(),
    complemento: String(form.get("complemento") ?? "").trim(),
    bairro: String(form.get("bairro") ?? "").trim(),
    cidade: String(form.get("cidade") ?? "").trim(),
    uf: String(form.get("uf") ?? "").trim().toUpperCase(),
  };
}

function validarCliente(v: DadosCliente): string | null {
  if (v.nome.length < 2) return "Informe o nome do cliente.";
  if (v.nome.length > 150) return "Nome muito longo.";
  if (!celularValido(v.celular)) return "Celular precisa ter DDD + número (10 ou 11 dígitos).";
  if (v.documento && !(v.documento.length === 11 || v.documento.length === 14)) return "CPF tem 11 dígitos e CNPJ tem 14.";
  if (v.documento && !documentoValido(v.documento)) return "CPF ou CNPJ inválido (confira os dígitos).";
  if (v.email && !emailValido(v.email)) return "E-mail inválido.";
  if (v.cep && v.cep.length !== 8) return "CEP precisa ter 8 dígitos.";
  if (v.endereco.length > 300) return "Endereço muito longo.";
  if (v.endereco_numero.length > 20) return "Número do endereço muito longo.";
  if (v.complemento.length > 100 || v.bairro.length > 100 || v.cidade.length > 100) return "Complemento, bairro ou cidade muito longo.";
  if (v.uf && !/^[A-Z]{2}$/.test(v.uf)) return "UF tem 2 letras (ex.: AM).";
  return null;
}

/**
 * Grava um cliente novo e devolve o id (ou o estado com o erro/semelhantes).
 * Usado pelo cadastro avulso e pela tela de atendimento (tudo num envio só).
 */
export async function gravarClienteNovo(form: FormData): Promise<{ id: string } | EstadoCliente> {
  await usuarioAtual();
  const valores = lerCliente(form);
  const erro = validarCliente(valores);
  if (erro) return { erro, valores };

  const motivo = String(form.get("motivo_outro_cliente") ?? "").trim();
  const confirmouOutro = form.get("confirmou_outro") === "sim";
  if (confirmouOutro && motivo.length < 3) {
    const supabase = await clienteDaSessao();
    const { data } = await supabase.rpc("clientes_semelhantes", {
      p_nome: valores.nome,
      p_celular: valores.celular,
      p_documento: valores.documento || null,
    });
    const lista = (data ?? []) as Semelhante[];
    if (lista.length > 0) {
      return { erro: "Escreva o motivo para dizer que é outro cliente.", valores, semelhantes: lista };
    }
  }

  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("criar_cliente", {
    p: valores,
    p_motivo_outro_cliente: confirmouOutro ? motivo : null,
  });

  if (error) {
    if (error.message.includes("DOCUMENTO_REPETIDO")) {
      const { data: existente } = await supabase
        .from("clientes")
        .select("id, nome")
        .eq("documento", valores.documento)
        .maybeSingle();
      return {
        erro: "Já existe cliente com esse CPF/CNPJ. Não é possível cadastrar outro.",
        valores,
        existente: existente ?? undefined,
      };
    }
    if (error.message.includes("SEMELHANTES")) {
      const { data: lista } = await supabase.rpc("clientes_semelhantes", {
        p_nome: valores.nome,
        p_celular: valores.celular,
        p_documento: valores.documento || null,
      });
      return { valores, semelhantes: (lista ?? []) as Semelhante[] };
    }
    return { erro: "Não foi possível cadastrar. Confira os dados e tente de novo.", valores };
  }
  revalidatePath("/clientes");
  const novoId = (data as { id: string }).id;
  // Liga ao contato do Kommo pelo celular (procura; se não achar, cria só o
  // contato). Roda depois da resposta, para não atrasar o atendente.
  // Nenhuma mensagem é enviada ao cliente.
  after(() => vincularClienteKommo(supabase, { id: novoId, nome: valores.nome, celular: valores.celular }, { podeCriar: true }));
  return { id: novoId };
}

export async function criarCliente(_a: EstadoCliente, form: FormData): Promise<EstadoCliente> {
  const r = await gravarClienteNovo(form);
  if (!("id" in r)) return r;
  // Na tela de atendimento, segue para a máquina do cliente recém-cadastrado.
  if (form.get("voltar") === "atendimento") redirect(`/?cliente=${r.id}`);
  redirect(`/clientes/${r.id}?ok=${encodeURIComponent("Cliente cadastrado.")}`);
}

export async function editarCliente(_a: EstadoCliente, form: FormData): Promise<EstadoCliente> {
  const eu = await usuarioAtual();
  const id = String(form.get("id") ?? "");
  const valores = lerCliente(form);
  const erro = validarCliente(valores);
  if (erro) return { erro, valores };

  const supabase = await clienteDaSessao();
  const { error } = await supabase
    .from("clientes")
    .update({
      nome: valores.nome,
      celular: valores.celular,
      tipo_pessoa: valores.tipo_pessoa,
      documento: valores.documento || null,
      email: valores.email || null,
      cep: valores.cep || null,
      endereco: valores.endereco || null,
      endereco_numero: valores.endereco_numero || null,
      complemento: valores.complemento || null,
      bairro: valores.bairro || null,
      cidade: valores.cidade || null,
      uf: valores.uf || null,
      atualizado_por: eu.id,
    })
    .eq("id", id);
  if (error) {
    if (error.code === "23505") return { erro: "Já existe outro cliente com esse CPF/CNPJ.", valores };
    return { erro: "Não foi possível salvar. Confira os dados.", valores };
  }
  // Celular mudou (ou nunca foi ligado): liga de novo ao Kommo, depois da resposta.
  after(async () => {
    const { data: c } = await supabase
      .from("clientes")
      .select("id, nome, celular, kommo_contato_id, kommo_situacao, kommo_celular, kommo_verificado_em")
      .eq("id", id)
      .maybeSingle();
    if (c && precisaVerificarKommo(c as ClienteParaKommo)) await vincularClienteKommo(supabase, c as ClienteParaKommo, { podeCriar: true });
  });
  revalidatePath(`/clientes/${id}`);
  redirect(`/clientes/${id}?ok=${encodeURIComponent("Dados do cliente salvos.")}`);
}

function voltar(id: string, tipo: "ok" | "erro", texto: string): never {
  revalidatePath(`/clientes/${id}`);
  redirect(`/clientes/${id}?${tipo}=${encodeURIComponent(texto)}`);
}

export async function adicionarContato(form: FormData) {
  await usuarioAtual();
  const clienteId = String(form.get("cliente_id") ?? "");
  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ");
  const telefone = soDigitos(form.get("telefone"));
  const entrega = form.get("entrega_maquina") === "on";
  const decide = form.get("decide_orcamento") === "on";
  const mensagens = form.get("recebe_mensagens") === "on";

  if (nome.length < 2) voltar(clienteId, "erro", "Informe o nome da pessoa de contato.");
  if (telefone && !celularValido(telefone)) voltar(clienteId, "erro", "Telefone do contato: DDD + número.");
  if (!entrega && !decide && !mensagens) voltar(clienteId, "erro", "Marque o papel da pessoa (entrega, decide ou recebe mensagens).");
  if (mensagens && !telefone) voltar(clienteId, "erro", "Quem recebe mensagens precisa de telefone.");

  const supabase = await clienteDaSessao();
  const { error } = await supabase.from("contatos_cliente").insert({
    cliente_id: clienteId,
    nome,
    telefone: telefone || null,
    entrega_maquina: entrega,
    decide_orcamento: decide,
    recebe_mensagens: mensagens,
  });
  if (error) voltar(clienteId, "erro", "Não foi possível salvar o contato.");
  voltar(clienteId, "ok", "Pessoa de contato adicionada.");
}

export async function desativarContato(form: FormData) {
  const eu = await usuarioAtual();
  const clienteId = String(form.get("cliente_id") ?? "");
  const id = String(form.get("id") ?? "");
  const supabase = await clienteDaSessao();
  const { error } = await supabase
    .from("contatos_cliente")
    .update({ ativo: false, atualizado_por: eu.id })
    .eq("id", id);
  if (error) voltar(clienteId, "erro", "Não foi possível desativar o contato.");
  voltar(clienteId, "ok", "Contato desativado (continua no histórico).");
}

export async function adicionarNota(form: FormData) {
  await usuarioAtual();
  const clienteId = String(form.get("cliente_id") ?? "");
  const categoria = String(form.get("categoria") ?? "");
  const texto = String(form.get("texto") ?? "").trim();
  if (!(TIPOS_NOTA as readonly string[]).includes(categoria)) voltar(clienteId, "erro", "Escolha o tipo da nota.");
  if (texto.length < 2) voltar(clienteId, "erro", "Escreva a nota.");
  if (texto.length > 1000) voltar(clienteId, "erro", "Nota muito longa (máximo 1.000 letras).");

  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("anotar_cliente", {
    p_cliente: clienteId,
    p_tipo: categoria,
    p_texto: texto,
    p_produto: null,
  });
  if (error) voltar(clienteId, "erro", "Não foi possível salvar a nota.");
  voltar(clienteId, "ok", "Nota registrada.");
}

/** Cliente com mais de um contato no Kommo com o mesmo celular: o atendente escolhe qual é. */
export async function escolherContatoKommo(form: FormData) {
  await usuarioAtual();
  const id = String(form.get("cliente_id") ?? "");
  const kommoId = Number(form.get("kommo_id"));
  const supabase = await clienteDaSessao();
  const { data: c } = await supabase.from("clientes").select("celular, kommo_opcoes").eq("id", id).maybeSingle();
  const opcoes = (c?.kommo_opcoes ?? []) as { id: number }[];
  if (!c || !opcoes.some((o) => o.id === kommoId)) voltar(id, "erro", "Esse contato do Kommo não está entre as opções.");
  const { error } = await supabase.rpc("gravar_vinculo_kommo", {
    p_cliente: id,
    p_kommo_id: kommoId,
    p_situacao: "ligado",
    p_opcoes: null,
    p_celular: soDigitos(c!.celular),
  });
  if (error) voltar(id, "erro", "Não foi possível ligar ao Kommo. Tente de novo.");
  voltar(id, "ok", "Cliente ligado ao contato do Kommo.");
}
