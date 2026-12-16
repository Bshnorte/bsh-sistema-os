"use client";

// Chavinha na tela Usuários (só gestor): setores, quem está em cada um e os minutos
// dos avisos. Grava pelas funções do banco (chavinha_*), que conferem se é gestor.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clienteNavegador } from "@/lib/supabase/navegador";
import type { Parametros } from "@/lib/chavinha";

type Setor = { id: number; nome: string; ativo: boolean };
type Pessoa = { id: string; nome: string; ativo: boolean; setores: number[] };

export function ChavinhaAjustes({ setores, pessoas, parametros }: { setores: Setor[]; pessoas: Pessoa[]; parametros: Parametros }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [novo, setNovo] = useState("");
  const [par, setPar] = useState(parametros);
  const supabase = clienteNavegador();

  const rodar = async (fazer: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    const { error } = await fazer();
    setMsg(error ? { ok: false, texto: error.message } : { ok: true, texto: ok });
    if (!error) router.refresh();
  };

  const alternar = (p: Pessoa, setor: number) => {
    const lista = p.setores.includes(setor) ? p.setores.filter((s) => s !== setor) : [...p.setores, setor];
    void rodar(() => supabase.rpc("chavinha_definir_setores", { p_usuario: p.id, p_setores: lista }), `Setores de ${p.nome.split(" ")[0]} salvos.`);
  };

  return (
    <div className="cartao chv-ajustes" data-teste="chavinha-ajustes">
      <h2>Chavinha: setores e avisos</h2>
      <p className="suave pequeno">
        Toque no setor para pôr ou tirar a pessoa. Mensagem para um setor chega a todos dele; a primeira resposta vale para o setor.
      </p>
      {msg && <p className={`mensagem ${msg.ok ? "ok" : "erro"}`} role="status">{msg.texto}</p>}
      <div className="tabela-rolagem">
        <table>
          <thead><tr><th>Pessoa</th><th>Setores</th></tr></thead>
          <tbody>
            {pessoas.filter((p) => p.ativo).map((p) => (
              <tr key={p.id}>
                <td>{p.nome}</td>
                <td>
                  <div className="chv-chips">
                    {setores.filter((s) => s.ativo).map((s) => (
                      <button key={s.id} type="button" className={p.setores.includes(s.id) ? "ativo" : ""} onClick={() => alternar(p, s.id)}>{s.nome}</button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: "1rem" }}>Setores</h3>
      <div className="chv-chips">
        {setores.map((s) => (
          <span key={s.id} className="chv-ctx" style={s.ativo ? undefined : { opacity: 0.5 }}>
            {s.nome}
            <button type="button" title={s.ativo ? "Desligar setor" : "Ligar setor"}
              onClick={() => void rodar(() => supabase.rpc("chavinha_salvar_setor", { p_id: s.id, p_nome: s.nome, p_ativo: !s.ativo }), s.ativo ? `${s.nome} desligado.` : `${s.nome} ligado.`)}>
              {s.ativo ? "✕" : "+"}
            </button>
          </span>
        ))}
        <input type="text" value={novo} maxLength={40} placeholder="Novo setor" onChange={(e) => setNovo(e.target.value)} style={{ maxWidth: 160 }} />
        <button type="button" className="secundario pequeno" disabled={novo.trim().length < 2}
          onClick={() => void rodar(() => supabase.rpc("chavinha_salvar_setor", { p_id: null, p_nome: novo, p_ativo: true }), `Setor ${novo.trim()} criado.`).then(() => setNovo(""))}>
          Criar setor
        </button>
      </div>

      <h3 style={{ marginTop: "1rem" }}>Avisos</h3>
      <form className="linha-acao" style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "end" }}
        onSubmit={(e) => { e.preventDefault(); void rodar(() => supabase.rpc("chavinha_ajustar", { p: par }), "Avisos salvos."); }}>
        <label>Lembrar mensagem sem resposta a cada (min)
          <input type="number" min={1} max={240} value={par.lembrete_minutos} onChange={(e) => setPar({ ...par, lembrete_minutos: Number(e.target.value) })} />
        </label>
        <label>Crítico sem resposta vai ao gestor em (min)
          <input type="number" min={1} max={240} value={par.critico_minutos} onChange={(e) => setPar({ ...par, critico_minutos: Number(e.target.value) })} />
        </label>
        <label>Normal/urgente sem resposta vai ao gestor em (min)
          <input type="number" min={5} max={1440} value={par.pendente_gestor_minutos} onChange={(e) => setPar({ ...par, pendente_gestor_minutos: Number(e.target.value) })} />
        </label>
        <button type="submit" className="secundario pequeno">Salvar avisos</button>
      </form>
      <p className="suave pequeno">Urgente lembra na metade do tempo. Crítico trava a tela de quem recebe até responder.</p>
    </div>
  );
}
