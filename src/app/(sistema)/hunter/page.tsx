import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { SITUACOES_NA_LOJA } from "@/lib/padronizacao";
import { basesPorValor, chaveUsada, doadorasDaPeca, planoMaquina, reais, type MaquinaNaLoja } from "@/lib/hunter";
import { carregarHunter, pecasDoModelo } from "./dados";
import BotaoUsei from "./BotaoUsei";

type Params = { modo?: string; modelo?: string; peca?: string; tensao?: string; base?: string; qt?: string };

const TENSOES = [
  { valor: "", rotulo: "Todas" },
  { valor: "127V", rotulo: "127V" },
  { valor: "220V", rotulo: "220V" },
  { valor: "bateria", rotulo: "Bateria" },
  { valor: "bivolt", rotulo: "Bivolt" },
];
const SELO_SIT: Record<number, string> = { 1: "s-final", 2: "s-orcada", 3: "s-aprov", 4: "s-lib", 5: "s-aberto", 6: "s-recus" };
const rotuloSit = (p: number) => SITUACOES_NA_LOJA.find((s) => s.prioridade === p)?.rotulo ?? "";

function url(p: Params, muda: Partial<Params>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...p, ...muda })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `/hunter?${s}` : "/hunter";
}

function Situacao({ m }: { m: MaquinaNaLoja }) {
  return <span className={`sit ${SELO_SIT[m.prioridade] ?? ""}`} title={m.situacao}>{m.prioridade}. {rotuloSit(m.prioridade)}</span>;
}
function Tensao({ m }: { m: MaquinaNaLoja }) {
  return m.tensao ? <span className="selo">{m.tensao}</span> : <span className="selo selo-laranja" title="Tensão não informada: confira">tensão?</span>;
}
const dias = (m: MaquinaNaLoja) => (m.dias == null ? "—" : `${m.dias} dias`);

export default async function PaginaHunter({ searchParams }: { searchParams: Promise<Params> }) {
  await exigirGestor();
  const p = await searchParams;
  const modo = p.modo === "maquina" ? "maquina" : "peca";
  const modelo = (p.modelo ?? "").trim();
  const { modelos, maquinas, usadas, destino } = await carregarHunter(modelo);
  const doModelo = modelos.find((m) => m.modelo.replace(/[^A-Z0-9]/gi, "").toUpperCase() === modelo.replace(/[^A-Z0-9]/gi, "").toUpperCase());

  return (
    <div className="tela-hunter">
      <div className="cartao-titulo-linha">
        <h1>Hunter</h1>
        <Link href="/hunter/padronizar" className="pequeno">Nome padrão das máquinas na loja →</Link>
      </div>
      <p className="suave">
        Acha peças e máquinas paradas na loja para reaproveitar e comprar menos. É só uma <strong>sugestão</strong>:
        não dá baixa em estoque e nada muda no Bling. Peça boa provável = peça que <strong>não</strong> foi orçada para troca naquela OS.
      </p>

      <section className="cartao" data-teste="hunter-modelo">
        <h2><span className="n">1</span> Modelo da máquina</h2>
        <form action="/hunter" className="linha-busca">
          <input type="hidden" name="modo" value={modo} />
          <input name="modelo" list="hunter-modelos" defaultValue={modelo} placeholder="Digite o modelo (ex.: GBH 2-24 D)" aria-label="Modelo" autoComplete="off" />
          <datalist id="hunter-modelos">
            {modelos.map((m) => <option key={m.modelo} value={m.modelo}>{`${m.funcao} ${m.modelo} ${m.marca} (${m.qtd} na loja)`}</option>)}
          </datalist>
          <button type="submit">Procurar</button>
        </form>
        <div className="chips-link">
          {modelos.slice(0, 14).map((m) => (
            <Link key={m.modelo} href={url({ modo }, { modelo: m.modelo })} className={doModelo?.modelo === m.modelo ? "ativo" : ""}>
              {m.funcao} {m.modelo} <span className="suave">({m.qtd})</span>
            </Link>
          ))}
        </div>
        {modelos.length === 0 && <p className="mensagem aviso pequeno">Nenhuma máquina na loja tem nome padrão ainda. Aplique em <Link href="/hunter/padronizar">Nome padrão</Link>.</p>}
      </section>

      {modelo && (
        <>
          <nav className="abas-hunter" aria-label="Modo">
            <Link href={url({ modelo }, { modo: "peca" })} className={modo === "peca" ? "ativo" : ""} data-teste="modo-peca">Preciso de uma PEÇA</Link>
            <Link href={url({ modelo }, { modo: "maquina" })} className={modo === "maquina" ? "ativo" : ""} data-teste="modo-maquina">Quero montar uma MÁQUINA</Link>
            <span className="suave pequeno">{maquinas.length} máquina(s) {doModelo ? `${doModelo.funcao} ${doModelo.modelo}` : modelo} parada(s) na loja</span>
          </nav>
          {maquinas.length === 0 ? (
            <p className="cartao suave">Nenhuma máquina deste modelo está parada na loja (com nome padrão aplicado).</p>
          ) : modo === "peca" ? (
            <ModoPeca p={{ ...p, modo, modelo }} maquinas={maquinas} usadas={usadas} />
          ) : (
            <ModoMaquina p={{ ...p, modo, modelo }} maquinas={maquinas} usadas={usadas} destino={destino} />
          )}
        </>
      )}
    </div>
  );
}

async function ModoPeca({ p, maquinas, usadas }: { p: Params; maquinas: MaquinaNaLoja[]; usadas: Set<string> }) {
  const pecas = await pecasDoModelo(p.modelo ?? "");
  const codigo = (p.peca ?? "").trim();
  const escolhida = pecas.find((x) => x.codigo === codigo) ?? (codigo ? { codigo, nome: "", vezes: 0, valor: null } : null);
  const tensao = p.tensao ?? "";
  const doadoras = escolhida ? doadorasDaPeca(escolhida.codigo, maquinas, usadas, tensao) : [];
  const jaUsadas = escolhida ? maquinas.filter((m) => usadas.has(chaveUsada(m.os, escolhida.codigo))) : [];

  return (
    <>
      <section className="cartao" data-teste="hunter-peca">
        <h2><span className="n">2</span> Qual peça?</h2>
        <form action="/hunter" className="linha-busca">
          <input type="hidden" name="modo" value="peca" />
          <input type="hidden" name="modelo" value={p.modelo} />
          {tensao && <input type="hidden" name="tensao" value={tensao} />}
          <input name="peca" list="hunter-pecas" defaultValue={codigo} placeholder="Código da peça no Bling" aria-label="Peça" autoComplete="off" />
          <datalist id="hunter-pecas">
            {pecas.map((x) => <option key={x.codigo} value={x.codigo}>{x.nome}</option>)}
          </datalist>
          <button type="submit">Procurar</button>
        </form>
        {pecas.length > 0 ? (
          <>
            <p className="suave pequeno">Peças que mais aparecem nos orçamentos deste modelo (toque para escolher):</p>
            <div className="chips-link">
              {pecas.slice(0, 24).map((x) => (
                <Link key={x.codigo} href={url(p, { peca: x.codigo })} className={escolhida?.codigo === x.codigo ? "ativo" : ""} title={`${x.codigo} · ${x.vezes} OS`}>
                  {x.nome || x.codigo} <span className="suave">({x.vezes})</span>
                </Link>
              ))}
            </div>
          </>
        ) : (
          <p className="suave pequeno">Nenhuma peça com código encontrada nas OS deste modelo. Digite o código.</p>
        )}
        <div className="chips-link tensao" aria-label="Tensão">
          <span className="suave pequeno">Tensão:</span>
          {TENSOES.map((t) => (
            <Link key={t.valor} href={url(p, { tensao: t.valor })} className={tensao === t.valor ? "ativo" : ""}>{t.rotulo}</Link>
          ))}
        </div>
      </section>

      {escolhida && (
        <section className="cartao" data-teste="hunter-doadoras">
          <h2><span className="n">3</span> Onde tem esta peça ({doadoras.length})</h2>
          <p className="pequeno">
            <strong>{escolhida.nome || escolhida.codigo}</strong> <span className="suave">· código {escolhida.codigo}{escolhida.valor ? ` · último preço ${reais(escolhida.valor)}` : ""}</span>
          </p>
          {doadoras.length === 0 ? (
            <p className="mensagem aviso pequeno">Nenhuma máquina parada deste modelo tem esta peça boa provável{tensao ? ` em ${tensao}` : ""}. Comprar.</p>
          ) : (
            <ListaDoadoras maquinas={doadoras} codigo={escolhida.codigo} />
          )}
          {jaUsadas.length > 0 && (
            <div className="ja-usadas">
              <p className="suave pequeno">Já tirada (não sugere mais):</p>
              {jaUsadas.map((m) => (
                <div key={m.os} className="linha-usada" data-os={m.numero}>
                  OS <strong>{m.numero}</strong> <Situacao m={m} /> <BotaoUsei os={m.os} codigo={escolhida.codigo} usada />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

function ListaDoadoras({ maquinas, codigo }: { maquinas: MaquinaNaLoja[]; codigo: string }) {
  return (
    <table className="tabela-hunter">
      <thead><tr><th>OS</th><th>Situação</th><th>Parada</th><th>Tensão</th><th>Orçamento</th><th>Peças orçadas (ruins prováveis)</th><th></th></tr></thead>
      <tbody>
        {maquinas.map((m) => (
          <tr key={m.os} data-os={m.numero}>
            <td><strong>{m.numero}</strong></td>
            <td><Situacao m={m} /></td>
            <td>{dias(m)}</td>
            <td><Tensao m={m} /></td>
            <td>{m.total ? reais(m.total) : "—"}</td>
            <td className="pecas-orcadas pequeno">{m.pecas.length ? m.pecas.map((x) => x.nome || x.codigo).join(" · ") : <span className="suave">nenhuma peça orçada</span>}</td>
            <td><BotaoUsei os={m.os} codigo={codigo} usada={false} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ModoMaquina({ p, maquinas, usadas, destino }: { p: Params; maquinas: MaquinaNaLoja[]; usadas: Set<string>; destino: Map<string, number | null> }) {
  const bases = basesPorValor(maquinas);
  const base = bases.find((m) => String(m.os) === p.base) ?? bases[0];
  const qualquerTensao = p.qt === "1";
  const tensao = qualquerTensao ? "" : base.tensao;
  // Peças já tiradas PARA esta base: não faltam mais nela.
  const paraEstaBase = new Set(
    [...destino.entries()].filter(([, d]) => d === base.os).map(([k]) => k.slice(k.indexOf("|") + 1)),
  );
  const plano = planoMaquina(base, maquinas, usadas, paraEstaBase, tensao);
  const origemTirada = (codigo: string) => {
    const k = [...destino.entries()].find(([kk, d]) => d === base.os && kk.endsWith(`|${codigo}`))?.[0];
    return k ? maquinas.find((m) => String(m.os) === k.slice(0, k.indexOf("|"))) : undefined;
  };

  return (
    <>
      <section className="cartao" data-teste="hunter-base">
        <h2><span className="n">2</span> Máquina base (a mais barata de consertar primeiro)</h2>
        <div className="bases">
          {bases.slice(0, 6).map((m, i) => (
            <Link key={m.os} href={url(p, { base: String(m.os) })} className={`base ${m.os === base.os ? "ativo" : ""}`} data-os={m.numero}>
              <span className="valor">{m.total ? reais(m.total) : "sem valor"}</span>
              <span>OS <strong>{m.numero}</strong>{i === 0 && <span className="selo selo-verde">mais barata</span>}</span>
              <span><Situacao m={m} /> <Tensao m={m} /></span>
              <span className="suave pequeno">{dias(m)} · {m.pecas.length} peça(s) orçada(s)</span>
            </Link>
          ))}
        </div>
        <div className="chips-link tensao">
          <span className="suave pequeno">Doadoras:</span>
          <Link href={url(p, { qt: "" })} className={!qualquerTensao ? "ativo" : ""}>Mesma tensão da base{base.tensao ? ` (${base.tensao})` : ""}</Link>
          <Link href={url(p, { qt: "1" })} className={qualquerTensao ? "ativo" : ""}>Qualquer tensão</Link>
        </div>
      </section>

      <section className="cartao" data-teste="hunter-plano">
        <h2><span className="n">3</span> Como montar a OS {base.numero}</h2>
        <div className="resumo-plano">
          <div><span className="rotulo">Peças orçadas</span><strong>{plano.precisa.length}</strong></div>
          <div><span className="rotulo">Doadoras</span><strong data-teste="qtd-doadoras">{plano.doacoes.length}</strong></div>
          <div><span className="rotulo">Comprar</span><strong data-teste="qtd-comprar">{plano.comprar.length}</strong></div>
          <div><span className="rotulo">Economia estimada</span><strong data-teste="economia">{reais(plano.economia)}</strong></div>
        </div>
        {plano.precisa.length === 0 && <p className="suave">Esta OS não tem peça orçada: não precisa de doadora.</p>}

        {plano.doacoes.map((d, i) => (
          <div key={d.doadora.os} className="doacao" data-os={d.doadora.numero}>
            <div className="doacao-cab">
              <strong>Doadora {i + 1}: OS {d.doadora.numero}</strong> <Situacao m={d.doadora} /> <Tensao m={d.doadora} />
              <span className="suave pequeno">{dias(d.doadora)} parada · dá {d.pecas.length} peça(s)</span>
            </div>
            <ul>
              {d.pecas.map((x) => (
                <li key={x.codigo} data-codigo={x.codigo}>
                  <span>{x.nome || x.codigo} <span className="suave pequeno">· {x.codigo}{x.quantidade > 1 ? ` · ${x.quantidade} un.` : ""}{x.valor ? ` · ${reais(x.valor * x.quantidade)}` : ""}</span></span>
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
                    <span>✓ {x.nome || x.codigo} <span className="suave pequeno">· da OS {de?.numero ?? "?"}</span></span>
                    {de && <BotaoUsei os={de.os} codigo={x.codigo} usada />}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {plano.comprar.length > 0 && (
          <div className="doacao comprar" data-teste="comprar">
            <div className="doacao-cab"><strong>COMPRAR</strong> <span className="suave pequeno">nenhuma máquina parada tem estas peças boas prováveis</span></div>
            <ul>
              {plano.comprar.map((x) => (
                <li key={x.codigo} data-codigo={x.codigo}>
                  <span>{x.nome || x.codigo} <span className="suave pequeno">· {x.codigo}{x.valor ? ` · ${reais(x.valor * x.quantidade)}` : ""}</span></span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}
