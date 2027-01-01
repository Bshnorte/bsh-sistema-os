import { exigirGestor } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import { PASSOS } from "@/lib/teste-gravacao";
import { Teste } from "./Teste";

export const dynamic = "force-dynamic";

export default async function Pagina() {
  await exigirGestor();
  const passos: [string, string][] = [["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS TESTE BSH"], ...PASSOS.map((p, i) => [String(i), p.nome] as [string, string]), ["orcada", "Mudar para Orçada"], ["sucata", "Encerrar em Sucata e conferir o estoque"]];
  return <Teste titulo="Teste 1 de gravação no Bling" rota="/api/teste-gravacao" passos={passos} pronto={blingConfigurado()} />;
}
