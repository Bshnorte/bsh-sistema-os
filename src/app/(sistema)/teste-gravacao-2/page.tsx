import { exigirGestor } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import { Teste } from "../teste-gravacao/Teste";

const PASSOS: [string, string][] = [
  ["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS TESTE BSH"], ["criar-de-novo", "Pedir para criar de novo: não pode nascer outra"],
  ["orcamento", "Gravar o orçamento com o desconto no preço da peça"], ["repetir", "Mandar o mesmo orçamento mais duas vezes"],
  ["corte-curto", "Cortar a ligação logo no começo do envio e retomar"], ["corte-longo", "Cortar a ligação mais adiante e retomar"],
  ["so-situacao", "Conteúdo gravado, situação parada: mandar só a situação"], ["sucata", "Encerrar em Sucata e conferir o estoque"],
];

export const dynamic = "force-dynamic";

export default async function Pagina() {
  await exigirGestor();
  return <Teste titulo="Teste 2 de gravação no Bling" rota="/api/teste-gravacao-2" passos={PASSOS} pronto={blingConfigurado()} />;
}
