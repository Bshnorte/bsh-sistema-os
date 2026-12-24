"use client";

import { useEffect } from "react";
import { novaGeracao, outroClienteNaEntrada } from "@/lib/rascunho-entrada";
import FormAtendimento, { type ContatoDaOs } from "./FormAtendimento";
import Fotos, { limparFotosPendentes } from "./Fotos";
import EscolhaMaquina, { type MaquinaDoCliente } from "./EscolhaMaquina";
import FormCliente from "../clientes/FormCliente";
import type { DadosCliente } from "../clientes/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import type { OsAnterior, ServicoBling } from "./OsAnteriores";
import type { EntradaDaMaquina, OsConcluida } from "@/lib/maquinas-ja-trouxe";
import { OS_EM_BRANCO } from "./os-em-branco";
import { useGeracaoEntrada } from "./SairDoAtendimento";

/**
 * Entrada nova numa tela só: cliente (se for novo), máquina e atendimento
 * preenchidos juntos e gravados de uma vez no botão final.
 */
export default function EntradaNova({
  cliente,
  inicialCliente,
  maquinas,
  catalogo,
  avisoCatalogo,
  servicos,
  osAnteriores,
  clienteNoBling,
  avisosBling,
  contatos,
  agenda,
  maquinaInicial,
  entradas,
  concluidas,
}: {
  cliente: { id: string; nome: string } | null;
  inicialCliente: Partial<DadosCliente>;
  maquinas: MaquinaDoCliente[];
  catalogo: MaquinaDoCatalogo[];
  avisoCatalogo?: string;
  servicos: ServicoBling[];
  osAnteriores: OsAnterior[];
  clienteNoBling: boolean;
  avisosBling: string[];
  contatos: ContatoDaOs[];
  /** Prazo do orçamento pela fila (gestor, 16/12). */
  agenda?: React.ReactNode;
  /** Máquina marcada ao chegar pela ficha da máquina ("Abrir atendimento desta máquina"). */
  maquinaInicial?: string;
  /** Para a lista "Máquinas que já trouxe": OS do sistema e concluídas no Bling há até 90 dias. */
  entradas?: EntradaDaMaquina[];
  concluidas?: OsConcluida[];
}) {
  // Gestor, 15/12: cada atendimento novo (outro cliente ou "Novo atendimento")
  // monta a tela do zero; nada do atendimento anterior fica nos campos nem nas fotos.
  // Escolher o cliente depois de começar como "cliente novo" mantém o que já foi preenchido.
  const geracao = useGeracaoEntrada();
  const chave = String(geracao);
  const clienteId = cliente?.id ?? null;
  useEffect(() => {
    if (outroClienteNaEntrada(clienteId)) {
      limparFotosPendentes();
      novaGeracao(clienteId);
    }
  }, [clienteId]);
  return (
    <FormAtendimento
      key={chave}
      novo
      dados={OS_EM_BRANCO}
      contatos={contatos}
      fotos={<Fotos ordemId={null} fotos={[]} aberta={false} entrada={chave} />}
      historico={null}
      servicos={servicos}
      osAnteriores={osAnteriores}
      clienteNoBling={clienteNoBling}
      avisosBling={avisosBling}
      agenda={agenda}
      antes={(estado, acessorios, contato) => {
        const gravado = cliente ?? estado.clienteGravado ?? null;
        return (
          <>
            {gravado ? (
              <input type="hidden" name="cliente_id" value={gravado.id} />
            ) : (
              <section className="cartao passo" data-teste="cliente-novo">
                <h2>Cliente novo <span className="suave pequeno">(só nome e celular são obrigatórios)</span></h2>
                <FormCliente key={JSON.stringify(inicialCliente)} modo="novo" inicial={inicialCliente} voltar="atendimento" soCampos estadoExterno={estado.cliente} />
              </section>
            )}
            {/* Quem está entregando, logo abaixo do cliente (Marcus, 21/12). */}
            {contato}
            {!cliente && gravado && (
              <p className="mensagem ok pequeno">Cliente {gravado.nome} já foi cadastrado. Confira a máquina e salve de novo.</p>
            )}
            <EscolhaMaquina maquinas={maquinas} clienteId={gravado?.id ?? ""} clienteNome={gravado?.nome ?? "o cliente novo"}
              catalogo={catalogo} avisoCatalogo={avisoCatalogo} estado={estado.maquina} inicial={maquinaInicial} entradas={entradas} concluidas={concluidas}>
              {acessorios}
            </EscolhaMaquina>
          </>
        );
      }}
    />
  );
}
