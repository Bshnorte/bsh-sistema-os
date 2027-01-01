import { exigirGestor } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import { Teste } from "../teste-gravacao/Teste";

const PASSOS: [string, string][] = [
  ["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS TESTE BSH"],
  ["atrasado-sem", "Sem proteção: a pessoa 2 salva com a OS que abriu antes da pessoa 1 salvar"],
  ["juntos-sem", "Sem proteção: as duas salvam no mesmo instante"],
  ["atrasado-com", "Com proteção: a pessoa 2 é barrada, reabre e salva"],
  ["juntos-com", "Com proteção: as duas salvam no mesmo instante"],
  ["situacao", "A pessoa 1 muda a situação enquanto a pessoa 2 edita"],
  ["sucata", "Encerrar em Sucata e conferir o estoque"],
];

export const dynamic = "force-dynamic";

export default async function Pagina() {
  await exigirGestor();
  return <Teste titulo="Teste 3 de gravação no Bling" rota="/api/teste-gravacao-3" passos={PASSOS} pronto={blingConfigurado()} />;
}
