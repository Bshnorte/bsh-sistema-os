// Renderiza a página Gerência de verdade com dados FICTÍCIOS (dados-falsos.ts).
import { renderToStaticMarkup } from "react-dom/server";
import Pagina from "../../src/app/(sistema)/gerencia/page";
export async function html(params: Record<string, string>) {
  const el = await Pagina({ searchParams: Promise.resolve(params) });
  return renderToStaticMarkup(el);
}
