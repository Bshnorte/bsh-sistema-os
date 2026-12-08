"use server";

import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";

// CA-04: cliente que só existe no Bling vem para a base nova com o mesmo
// ID do Bling. Nada é criado nem alterado no Bling.

const ERROS: Record<string, string> = {
  SEM_CELULAR: "Esse contato do Bling não tem celular válido. Cadastre o cliente aqui com o celular.",
  DOCUMENTO_REPETIDO: "Já existe cliente aqui com esse CPF/CNPJ. Abra a ficha dele e use \"Ligar ao Bling\".",
  CONTATO_NAO_LIDO: "Busque de novo: o contato do Bling não foi lido nesta busca.",
  CONTATO_JA_LIGADO: "Esse contato do Bling já está ligado a outro cliente.",
  CLIENTE_JA_LIGADO: "Este cliente já está ligado a um contato do Bling.",
};

function erro(msg?: string) {
  const codigo = Object.keys(ERROS).find((k) => msg?.includes(k));
  return codigo ? ERROS[codigo] : "Não deu certo. Tente de novo.";
}

export async function trazerDoBling(form: FormData) {
  await usuarioAtual();
  const blingId = Number(form.get("bling_id"));
  const termo = String(form.get("termo") ?? "");
  const naTelaDeAtendimento = form.get("voltar") === "atendimento";
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("importar_cliente_bling", { p_bling_id: blingId });
  if (error || !data) {
    redirect(`${naTelaDeAtendimento ? "/" : "/clientes"}?termo=${encodeURIComponent(termo)}&erro=${encodeURIComponent(erro(error?.message))}`);
  }
  const id = (data as { id: string }).id;
  if (naTelaDeAtendimento) redirect(`/?cliente=${id}&ok=${encodeURIComponent("Cliente trazido do Bling.")}`);
  redirect(`/clientes/${id}?ok=${encodeURIComponent("Cliente trazido do Bling.")}`);
}

export async function ligarAoBling(form: FormData) {
  await usuarioAtual();
  const clienteId = String(form.get("cliente_id"));
  const blingId = Number(form.get("bling_id"));
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("ligar_cliente_bling", { p_cliente: clienteId, p_bling_id: blingId });
  const q = error ? `erro=${encodeURIComponent(erro(error.message))}` : `ok=${encodeURIComponent("Cliente ligado ao contato do Bling.")}`;
  if (form.get("voltar") === "atendimento") redirect(`/?cliente=${clienteId}&${q}`);
  redirect(`/clientes/${clienteId}?${q}`);
}
