import { createRoot } from "react-dom/client";
import { Chavinha } from "@/componentes/Chavinha";

// Quem está "logado" vem do endereço: ?eu=G (gestor), N, P (vendas) ou J (oficina).
const eu = new URLSearchParams(location.search).get("eu") || "G";
const nomes: Record<string, string> = { G: "Marcus Teste", N: "Neto Teste", P: "Patricia Teste", J: "Janderson Teste" };
createRoot(document.getElementById("r")!).render(<Chavinha eu={{ id: eu, nome: nomes[eu] }} gestor={eu === "G"} />);
