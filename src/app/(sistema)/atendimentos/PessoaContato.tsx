"use client";

import { useState } from "react";
import { formatarCelular } from "@/lib/formatos";
import type { ContatoDaOs } from "./FormAtendimento";

/**
 * Quem está entregando a máquina, na própria tela do Atendimento (Marcus, 21/12):
 * só nome e telefone, sem ir à ficha do cliente. A pessoa digitada fica salva
 * como contato do cliente (aparece como opção nas próximas OS) e, marcada a
 * caixa, recebe as mensagens (WhatsApp) desta OS. A escolha é da OS: nada vem
 * pré-marcado pelo cadastro (Marcus, 20/12).
 */
export default function PessoaContato({
  contatos,
  entreguePor,
  mensagensPara,
  novo,
}: {
  contatos: ContatoDaOs[];
  /** Pessoa gravada na OS como "quem entregou" ("" = o próprio cliente). */
  entreguePor: string;
  /** Pessoa gravada na OS como destino das mensagens ("" = celular do cadastro). */
  mensagensPara: string;
  novo?: boolean;
}) {
  const inicial = entreguePor || mensagensPara;
  const [escolha, setEscolha] = useState(inicial && contatos.some((c) => c.id === inicial) ? inicial : "");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const pessoa = contatos.find((c) => c.id === escolha);
  const semTelefone = Boolean(pessoa && !pessoa.telefone);
  // Rascunho já gravado com a pessoa só como "entregou": a caixa respeita o que estava.
  const mensagensInicial = novo || !inicial || mensagensPara === inicial;

  function digitar(campo: "nome" | "telefone", v: string) {
    if (campo === "nome") setNome(v); else setTelefone(v);
    if (v.trim()) setEscolha("novo");
  }

  return (
    <div className="cartao pessoa-contato" data-teste="pessoa-contato">
      <h2>Quem está entregando <span className="suave pequeno">(só se não for o próprio cliente)</span></h2>
      <div className="opcoes">
        <label><input type="radio" name="contato_os" value="" checked={escolha === ""} onChange={() => setEscolha("")} /> O próprio cliente</label>
        {contatos.map((c) => (
          <label key={c.id}>
            <input type="radio" name="contato_os" value={c.id} checked={escolha === c.id} onChange={() => setEscolha(c.id)} />{" "}
            {c.nome}{c.telefone ? ` · ${formatarCelular(c.telefone)}` : ""}
          </label>
        ))}
        <label><input type="radio" name="contato_os" value="novo" checked={escolha === "novo"} onChange={() => setEscolha("novo")} /> Outra pessoa:</label>
      </div>
      <div className="campos-2">
        <label>Nome
          <input name="contato_novo_nome" value={nome} maxLength={150} autoComplete="off"
            onChange={(e) => digitar("nome", e.target.value)} placeholder="Quem trouxe a máquina" />
        </label>
        <label>Telefone (WhatsApp)
          <input name="contato_novo_telefone" value={telefone} inputMode="tel" autoComplete="off"
            onChange={(e) => digitar("telefone", e.target.value)} placeholder="(92) 99999-9999" />
        </label>
      </div>
      {escolha !== "" && (
        <label className="caixa-mensagens pequeno" data-teste="mensagens-para">
          <input type="checkbox" name="mensagens_para_contato" defaultChecked={mensagensInicial && !semTelefone} disabled={semTelefone} />{" "}
          Mensagens (WhatsApp) desta OS vão para esta pessoa
          {semTelefone && <span className="suave"> (sem telefone: vão para o celular do cadastro)</span>}
        </label>
      )}
      {escolha === "" && <p className="suave pequeno">Mensagens desta OS vão para o celular do cadastro do cliente.</p>}
    </div>
  );
}
