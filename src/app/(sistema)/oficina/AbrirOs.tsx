"use client";

import { useState } from "react";
import type { OsVista } from "@/lib/oficina-visao";
import { JanelaOs } from "../pcp/Partes";
import { useAcao } from "../pcp/ui";

export function AbrirOs({ os }: { os: OsVista }) {
  const [aberta, setAberta] = useState(false), acao = useAcao();
  return <><button type="button" className="of-b" onClick={() => setAberta(true)}>Abrir OS</button>{aberta && <JanelaOs os={os} acao={acao} mudar={false} fechar={() => setAberta(false)} />}{acao.balao}</>;
}
