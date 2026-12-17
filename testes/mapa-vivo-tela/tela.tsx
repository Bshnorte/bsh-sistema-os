// Renderiza a página Mapa vivo de verdade com dados FICTÍCIOS (dados-falsos.ts).
import { renderToStaticMarkup } from "react-dom/server";
import Pagina from "../../src/app/(sistema)/mapa-vivo/page";
export async function html(params: Record<string, string>) {
  const el = await Pagina({ searchParams: Promise.resolve(params) });
  return renderToStaticMarkup(el);
}
