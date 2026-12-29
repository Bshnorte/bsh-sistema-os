import Link from "next/link";
import { exigirHunter } from "@/lib/hunter-acesso";
import { SITUACOES_NA_LOJA } from "@/lib/padronizacao";
import { planoMaquina, reais, type MaquinaNaLoja } from "@/lib/hunter";
import { buscarOs, buscarPeca, carregarParadas, comPecas, type Parada } from "./dados";
import BotaoUsei from "./BotaoUsei";
import Busca, { type Modo } from "./Busca";
import { Local } from "./partes";

// Hunter (gestor, 21 e 22/12): a busca tem 4 jeitos (nº da OS que precisa de peças, modelo, função ou código da peça).
// "Montar esta máquina" abre o plano com as doadoras embaixo, na mesma tela.
type Params = { modo?: string; os?: string; tipo?: string; modelo?: string; peca?: string; tensao?: string; sit?: string; base?: string; qt?: string };

const TENSOES_MAQUINA = ["127V", "220V", "bateria", "bivolt"];
const SELO_SIT: Record<number, string> = { 1: "s-final", 2: "s-orcada", 3: "s-aprov", 4: "s-lib", 5: "s-aberto", 6: "s-recus" };
const rotuloSit = (p: number) => SITUACOES_NA_LOJA.find((s) => s.prioridade === p)?.rotulo ?? "";

function url(p: Params, muda: Partial<Params>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...p, ...muda })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `/hunter?${s}` : "/hunter";
}

function Situacao({ m }: { m: Pick<MaquinaNaLoja, "prioridade" | "situacao"> }) {
  return <span className={`sit ${SELO_SIT[m.prioridade] ?? ""}`} title={m.situacao}>{m.prioridade}. {rotuloSit(m.prioridade)}</span>;
}
function Tensao({ m }: { m: MaquinaNaLoja }) {
  return m.tensao ? <span className="selo">{m.tensao}</span> : <span className="selo selo-laranja" title="Tensão não informada: confira">tensão?</span>;
}
const dias = (m: Pick<MaquinaNaLoja, "dias">) => (m.dias == null ? "—" : `${m.dias} dias`);

export default async function PaginaHunter({ searchParams }: { searchParams: Promise<Params> }) {
  const gestor = (await exigirHunter()).perfil === "gestor";
  const p = await searchParams;
  // Endereços antigos: modo=maquina (tipo + tensão) abre a busca por função.
  const modo: Modo = p.modo === "peca" ? "peca" : p.modo === "funcao" || p.modo === "maquina" ? "funcao" : p.modo === "modelo" || p.modelo ? "modelo" : "os";
  const [{ paradas }, pecaInicial, osInicial] = await Promise.all([
    carregarParadas(), modo === "peca" && p.peca ? buscarPeca(p.peca) : null, modo === "os" && p.os ? buscarOs(p.os) : null,
  ]);
  const base = p.base ? paradas.find((m) => String(m.os) === p.base) : undefined;
  const inicio = { modo, os: p.os ?? "", modelo: p.modelo ?? "", tipo: p.tipo ?? "", peca: p.peca ?? "", tensao: TENSOES_MAQUINA.includes(p.tensao ?? "") ? p.tensao! : "", sits: (p.sit ?? "").split(",").filter(Boolean) };

  return (
    <div className="tela-hunter">
      <div className="cartao-titulo-linha">
        <h1>Hunter</h1>
        {gestor && <Link href="/hunter/padronizar" className="pequeno">Nome padrão das máquinas na loja →</Link>}
      </div>
      <p className="suave">
        Acha máquinas paradas na loja para reaproveitar e comprar menos. É só uma <strong>sugestão</strong>:
        não dá baixa em estoque e nada muda no Bling. Peça boa provável = peça que <strong>não</strong> foi orçada para troca naquela OS.
      </p>
      {paradas.length === 0
        ? <p className="mensagem aviso pequeno">Nenhuma máquina parada na loja.</p>
        : <Busca paradas={paradas} inicio={inicio} pecaInicial={pecaInicial} osInicial={osInicial} gestor={gestor} />}
      {base && <PlanoMaquina p={p} paradas={paradas} escolhida={base} />}
    </div>
  );
}

async function PlanoMaquina({ p, paradas, escolhida }: { p: Params; paradas: Parada[]; escolhida: Parada }) {
  const qualquerTensao = p.qt === "1";
  // Doadoras: mesmo modelo da base (o código da peça muda de um modelo para outro).
  const mesmoModelo = paradas.filter((m) => m.os === escolhida.os || (m.familia && m.familia === escolhida.familia));
  const { maquinas, usadas, destino } = await comPecas(mesmoModelo);
  const base = maquinas.find((m) => m.os === escolhida.os)!;
  const paraEstaBase = new Set([...destino.entries()].filter(([, d]) => d === base.os).map(([k]) => k.slice(k.indexOf("|") + 1)));
  const plano = planoMaquina(base, maquinas, usadas, paraEstaBase, qualquerTensao ? "" : base.tensao);
  const origemTirada = (codigo: string) => {
    const k = [...destino.entries()].find(([kk, d]) => d === base.os && kk.endsWith(`|${codigo}`))?.[0];
    return k ? maquinas.find((m) => String(m.os) === k.slice(0, k.indexOf("|"))) : undefined;
  };
  const local = (os: number) => mesmoModelo.find((m) => m.os === os)?.local ?? "";
  const nome = (m: Parada) => `${m.funcao} ${m.modelo}${m.marca ? ` ${m.marca}` : ""}`;

  return (
      <section className="cartao" data-teste="hunter-plano" id="plano">
        <div className="cartao-titulo-linha">
          <h2>Como montar a OS {base.numero} · {nome(escolhida)} {base.tensao}</h2>
          <Link href={url(p, { base: "", qt: "" })} className="pequeno">Fechar</Link>
        </div>
        <div className="resumo-plano">
          <div><span className="rotulo">Peças orçadas</span><strong>{plano.precisa.length}</strong></div>
          <div><span className="rotulo">Doadoras</span><strong data-teste="qtd-doadoras">{plano.doacoes.length}</strong></div>
          <div><span className="rotulo">Comprar</span><strong data-teste="qtd-comprar">{plano.comprar.length}</strong></div>
          <div><span className="rotulo">Economia estimada</span><strong data-teste="economia">{reais(plano.economia)}</strong></div>
        </div>
        <div className="chips-link tensao">
          <span className="suave pequeno">Doadoras do mesmo modelo:</span>
          <Link href={url(p, { qt: "" })} className={!qualquerTensao ? "ativo" : ""}>{base.tensao ? `Mesma tensão (${base.tensao}) e sem tensão` : "Todas as tensões"}</Link>
          {base.tensao && <Link href={url(p, { qt: "1" })} className={qualquerTensao ? "ativo" : ""}>Qualquer tensão</Link>}
        </div>
        {plano.precisa.length === 0 && <p className="suave">Esta OS não tem peça orçada: não precisa de doadora.</p>}

        {plano.doacoes.map((d, i) => (
          <div key={d.doadora.os} className="doacao" data-os={d.doadora.numero}>
            <div className="doacao-cab">
              <strong>Doadora {i + 1}: OS {d.doadora.numero}</strong> <Local local={local(d.doadora.os)} /> <Situacao m={d.doadora} /> <Tensao m={d.doadora} />
              <span className="suave pequeno">{dias(d.doadora)} parada · dá {d.pecas.length} peça(s)</span>
            </div>
            <ul>
              {d.pecas.map((x) => (
                <li key={x.codigo} data-codigo={x.codigo}>
                  <span><strong className="hcod">{x.codigo}</strong> {x.nome} <span className="suave pequeno">{x.quantidade > 1 ? ` · ${x.quantidade} un.` : ""}{x.valor ? ` · ${reais(x.valor * x.quantidade)}` : ""}</span></span>
                  <BotaoUsei os={d.doadora.os} codigo={x.codigo} usada={false} destino={base.os} />
                </li>
              ))}
            </ul>
          </div>
        ))}

        {plano.jaTiradas.length > 0 && (
          <div className="doacao ja-usadas">
            <div className="doacao-cab"><strong>Já tiradas para esta máquina</strong></div>
            <ul>
              {plano.jaTiradas.map((x) => {
                const de = origemTirada(x.codigo);
                return (
                  <li key={x.codigo} data-codigo={x.codigo}>
                    <span>✓ <strong className="hcod">{x.codigo}</strong> {x.nome} <span className="suave pequeno">· da OS {de?.numero ?? "?"}</span></span>
                    {de && <BotaoUsei os={de.os} codigo={x.codigo} usada />}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {plano.comprar.length > 0 && (
          <div className="doacao comprar" data-teste="comprar">
            <div className="doacao-cab"><strong>COMPRAR</strong> <span className="suave pequeno">nenhuma máquina parada do mesmo modelo tem estas peças boas prováveis</span></div>
            <ul>
              {plano.comprar.map((x) => (
                <li key={x.codigo} data-codigo={x.codigo}>
                  <span><strong className="hcod">{x.codigo}</strong> {x.nome} <span className="suave pequeno">{x.valor ? ` · ${reais(x.valor * x.quantidade)}` : ""}</span></span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
  );
}
