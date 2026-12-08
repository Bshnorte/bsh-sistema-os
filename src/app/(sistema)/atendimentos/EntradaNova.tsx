"use client";

import FormAtendimento from "./FormAtendimento";
import Fotos from "./Fotos";
import EscolhaMaquina, { type MaquinaDoCliente } from "./EscolhaMaquina";
import FormCliente from "../clientes/FormCliente";
import type { DadosCliente } from "../clientes/acoes";
import type { MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";
import type { OsAnterior, ServicoBling } from "./OsAnteriores";
import { OS_EM_BRANCO } from "./os-em-branco";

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
  contatos: { id: string; nome: string }[];
}) {
  return (
    <FormAtendimento
      novo
      dados={OS_EM_BRANCO}
      contatos={contatos}
      fotos={<Fotos ordemId={null} fotos={[]} aberta={false} />}
      historico={null}
      servicos={servicos}
      osAnteriores={osAnteriores}
      clienteNoBling={clienteNoBling}
      avisosBling={avisosBling}
      antes={(estado, acessorios) => {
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
            {!cliente && gravado && (
              <p className="mensagem ok pequeno">Cliente {gravado.nome} já foi cadastrado. Confira a máquina e salve de novo.</p>
            )}
            <EscolhaMaquina maquinas={maquinas} clienteId={gravado?.id ?? ""} clienteNome={gravado?.nome ?? "o cliente novo"}
              catalogo={catalogo} avisoCatalogo={avisoCatalogo} estado={estado.maquina}>
              {acessorios}
            </EscolhaMaquina>
          </>
        );
      }}
    />
  );
}
