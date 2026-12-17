import { NOME_RESULTADO, type Cor } from "@/lib/revisao-ia";

const SELO: Record<Cor, string> = { verde: "selo-verde", amarelo: "selo-laranja", vermelho: "selo-vermelho" };

export function SeloCor({ cor, erroTecnico }: { cor: Cor | null; erroTecnico?: boolean | null }) {
  if (!cor) return <span className="selo">sem revisão</span>;
  return <span className={`selo ${SELO[cor]}`} data-teste="cor">{NOME_RESULTADO[cor]}{erroTecnico ? " · ERRO TÉCNICO" : ""}</span>;
}

