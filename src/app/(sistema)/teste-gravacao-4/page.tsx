import { exigirGestor } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import { Teste } from "../teste-gravacao/Teste";

const A: [string, string][] = [
  ["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS A, TESTE BSH"],
  ["gravar", "Gravar o orçamento por cima e comparar todos os campos"], ["tela-antiga", "Ver o que aconteceu com a OS (só leitura)"], ["sucata", "Encerrar em Sucata"],
];
const B: [string, string][] = [
  ["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS B, TESTE BSH"], ["so-servico", "Gravar só mão de obra, sem peças"],
  ["centavos", "Gravar centavos quebrados, com 5% de desconto na OS"], ["sem-cadastro", "Tentar incluir uma peça sem cadastro"], ["voltar", "Voltar ao orçamento anterior"],
  ["orcada", "Passar para Orçada e conferir o saldo"], ["sucata", "Encerrar em Sucata e conferir o saldo"],
];
const C: [string, string][] = [
  ["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS C cortando a ligação no meio"], ["nao-chega", "Envio que não chega ao Bling, com reenvio"],
  ["outra-marca", "Peça de outra marca, sem cadastro, com preço"], ["zerados", "Itens cobertos a zero"], ["localizacao", "Escrever a localização e depois trocar"], ["sucata", "Encerrar em Sucata"],
];

export const dynamic = "force-dynamic";
export const metadata = { title: "Teste 4 de gravação" };

export default async function Pagina() {
  await exigirGestor();
  const pronto = blingConfigurado(), rota = "/api/teste-gravacao-4?os=";
  return (
    <>
      <Teste titulo="Teste 4, OS B: valores e peças" rota={`${rota}B`} passos={B} pronto={pronto} />
      <Teste titulo="Teste 4, OS C: falhas, zerados e localização" rota={`${rota}C`} passos={C} pronto={pronto} />
      {(["D", "E"] as const).map((o, i) => <Teste key={o} titulo={`Homologação, OS ${i + 1}`} rota={`${rota}${o}`} passos={[["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS TESTE BSH"], ["sucata", "Encerrar em Sucata"]]} pronto={pronto} />)}
      <Teste titulo="Teste 4, OS A: preservação dos dados" rota={`${rota}A`} passos={A} pronto={pronto} parar={{
        gravar: "No Bling, abra esta OS e preencha Localização, Tipo da garantia, Compra de peças, Taxa de orçamento, técnico e forma de pagamento. Ponha um anexo e salve. Depois abra a mesma OS de novo no Bling e deixe essa aba aberta, sem salvar.",
        "tela-antiga": "Em outra aba, abra a OS no Bling e veja se os campos e o anexo continuam lá. Depois volte à aba que ficou aberta e salve.",
      }} />
    </>
  );
}
