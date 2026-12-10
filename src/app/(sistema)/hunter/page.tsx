import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { SITUACOES_NA_LOJA } from "@/lib/padronizacao";
import { basesDoTipo, chaveModelo, chaveUsada, doadorasDaPeca, planoMaquina, reais, type MaquinaNaLoja } from "@/lib/hunter";
import { carregarParadas, comPecas, pecasDoModelo, type Parada } from "./dados";
import BotaoUsei from "./BotaoUsei";

// Hunter (gestor, 10/12): a tela começa por "Montar máquina" ou "Peças".
// Montar máquina = tipo genérico + tensão (sem modelo). Peças = modelo + tensão + código da peça.
type Params = { modo?: string; tipo?: string; modelo?: string; peca?: string; tensao?: string; base?: string; qt?: string };

const TENSOES_MAQUINA = ["127V", "220V", "bateria", "bivolt"];
const ROTULO_TENSAO: Record<string, string> = { "127V": "127V", "220V": "220V", bateria: "Bateria", bivolt: "Bivolt" };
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
  await exigirGestor();
  const p = await searchParams;
  const modo = p.modo === "maquina" ? "maquina" : p.modo === "peca" ? "peca" : "";
  const dados = await carregarParadas();

  return (
    <div className="tela-hunter">
      <div className="cartao-titulo-linha">
        <h1>Hunter</h1>
        <Link href="/hunter/padronizar" className="pequeno">Nome padrão das máquinas na loja →</Link>
      </div>
      <p className="suave">
        Acha máquinas e peças paradas na loja para reaproveitar e comprar menos. É só uma <strong>sugestão</strong>:
        não dá baixa em estoque e nada muda no Bling. Peça boa provável = peça que <strong>não</strong> foi orçada para troca naquela OS.
      </p>

      <nav className="escolha-hunter" aria-label="O que você quer?">
        <Link href="/hunter?modo=maquina" className={modo === "maquina" ? "ativo" : ""} data-teste="modo-maquina">
          <strong>Montar máquina</strong>
          <span>Escolha o tipo e a tensão</span>
        </Link>
        <Link href="/hunter?modo=peca" className={modo === "peca" ? "ativo" : ""} data-teste="modo-peca">
          <strong>Peças</strong>
          <span>Modelo, tensão e código da peça</span>
        </Link>
      </nav>

      {dados.paradas.length === 0 && (
        <p className="mensagem aviso pequeno">Nenhuma máquina na loja tem nome padrão ainda. Aplique em <Link href="/hunter/padronizar">Nome padrão</Link>.</p>
      )}
      {modo === "maquina" && <ModoMaquina p={p} dados={dados} />}
      {modo === "peca" && <ModoPeca p={p} dados={dados} />}
    </div>
  );
}

type Dados = Awaited<ReturnType<typeof carregarParadas>>;

async function ModoMaquina({ p, dados }: { p: Params; dados: Dados }) {
  const pm: Params = { modo: "maquina", tipo: p.tipo, tensao: p.tensao, base: p.base, qt: p.qt };
  const tipo = dados.tipos.find((t) => t.chave === p.tipo);
  const doTipo = tipo ? dados.paradas.filter((m) => m.tipo.chave === tipo.chave) : [];
  const tensao = TENSOES_MAQUINA.includes(p.tensao ?? "") ? (p.tensao as string) : "";
  const bases = tipo && tensao ? basesDoTipo(dados.paradas, tipo.chave, tensao) : [];

  return (
    <>
      <section className="cartao" data-teste="hunter-tipo">
        <h2><span className="n">1</span> Tipo de máquina</h2>
        <div className="chips-link">
          {dados.tipos.map((t) => (
            <Link key={t.chave} href={url(pm, { tipo: t.chave, base: "" })} className={tipo?.chave === t.chave ? "ativo" : ""} data-tipo={t.chave}>
              {t.nome} <span className="suave">({t.qtd})</span>
            </Link>
          ))}
        </div>
        {tipo && (
          <div className="chips-link tensao" data-teste="hunter-tensao">
            <span className="suave pequeno">Tensão:</span>
            {TENSOES_MAQUINA.map((t) => {
              const qtd = doTipo.filter((m) => m.tensao === t).length;
              return qtd > 0 || tensao === t ? (
                <Link key={t} href={url(pm, { tensao: t, base: "" })} className={tensao === t ? "ativo" : ""}>
                  {ROTULO_TENSAO[t]} <span className="suave">({qtd})</span>
                </Link>
              ) : null;
            })}
            {doTipo.some((m) => !m.tensao) && (
              <span className="suave pequeno">{doTipo.filter((m) => !m.tensao).length} sem tensão informada (só entram como doadoras)</span>
            )}
          </div>
        )}
        {tipo && !tensao && <p className="suave pequeno">Toque na tensão.</p>}
      </section>

      {tipo && tensao && (bases.length === 0
        ? <p className="cartao suave">Nenhuma {tipo.nome.toLowerCase()} {ROTULO_TENSAO[tensao]} parada na loja.</p>
        : <PlanoMaquina p={pm} paradas={dados.paradas} bases={bases} />)}
    </>
  );
}

async function PlanoMaquina({ p, paradas, bases }: { p: Params; paradas: Parada[]; bases: Parada[] }) {
  const escolhida = bases.find((m) => String(m.os) === p.base) ?? bases[0];
  const qualquerTensao = p.qt === "1";
  // Doadoras: mesmo modelo da base (o código da peça muda de um modelo para outro).
  const mesmoModelo = paradas.filter((m) => chaveModelo(m.modelo) === chaveModelo(escolhida.modelo));
  const { maquinas, usadas, destino } = await comPecas(mesmoModelo);
  const base = maquinas.find((m) => m.os === escolhida.os)!;
  const paraEstaBase = new Set([...destino.entries()].filter(([, d]) => d === base.os).map(([k]) => k.slice(k.indexOf("|") + 1)));
  const plano = planoMaquina(base, maquinas, usadas, paraEstaBase, qualquerTensao ? "" : base.tensao);
  const origemTirada = (codigo: string) => {
    const k = [...destino.entries()].find(([kk, d]) => d === base.os && kk.endsWith(`|${codigo}`))?.[0];
    return k ? maquinas.find((m) => String(m.os) === k.slice(0, k.indexOf("|"))) : undefined;
  };
  const nome = (m: Parada) => `${m.funcao} ${m.modelo}${m.marca ? ` ${m.marca}` : ""}`;

  return (
    <>
      <section className="cartao" data-teste="hunter-base">
        <h2><span className="n">2</span> Máquina base (a mais barata de consertar primeiro)</h2>
        <div className="bases">
          {bases.slice(0, 6).map((m, i) => (
            <Link key={m.os} href={url(p, { base: String(m.os) })} className={`base ${m.os === base.os ? "ativo" : ""}`} data-os={m.numero}>
              <span className="valor">{m.total ? reais(m.total) : "sem valor"}</span>
              <span className="modelo-base">{nome(m)}</span>
              <span>OS <strong>{m.numero}</strong>{i === 0 && <span className="selo selo-verde">mais barata</span>}</span>
              <span><Situacao m={m} /></span>
              <span className="suave pequeno">{dias(m)} parada</span>
            </Link>
          ))}
        </div>
        {bases.length > 6 && <p className="suave pequeno">Mais {bases.length - 6} máquina(s) mais caras de consertar.</p>}
      </section>

      <section className="cartao" data-teste="hunter-plano">
        <h2><span className="n">3</span> Como montar a OS {base.numero} · {nome(escolhida)} {base.tensao}</h2>
        <div className="resumo-plano">
          <div><span className="rotulo">Peças orçadas</span><strong>{plano.precisa.length}</strong></div>
          <div><span className="rotulo">Doadoras</span><strong data-teste="qtd-doadoras">{plano.doacoes.length}</strong></div>
          <div><span className="rotulo">Comprar</span><strong data-teste="qtd-comprar">{plano.comprar.length}</strong></div>
          <div><span className="rotulo">Economia estimada</span><strong data-teste="economia">{reais(plano.economia)}</strong></div>
        </div>
        <div className="chips-link tensao">
          <span className="suave pequeno">Doadoras do mesmo modelo:</span>
          <Link href={url(p, { qt: "" })} className={!qualquerTensao ? "ativo" : ""}>Mesma tensão ({base.tensao}) e sem tensão</Link>
          <Link href={url(p, { qt: "1" })} className={qualquerTensao ? "ativo" : ""}>Qualquer tensão</Link>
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
            <div className="doacao-cab"><strong>COMPRAR</strong> <span className="suave pequeno">nenhuma máquina parada do mesmo modelo tem estas peças boas prováveis</span></div>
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

async function ModoPeca({ p, dados }: { p: Params; dados: Dados }) {
  const modelo = (p.modelo ?? "").trim();
  const tensao = p.tensao === "127V" || p.tensao === "220V" ? p.tensao : "";
  const codigo = (p.peca ?? "").trim();
  const pp: Params = { modo: "peca", modelo, tensao, peca: codigo };
  const doModelo = modelo ? dados.paradas.filter((m) => chaveModelo(m.modelo) === chaveModelo(modelo)) : [];
  const pecas = modelo ? await pecasDoModelo(modelo) : [];
  const escolhida = pecas.find((x) => x.codigo.toUpperCase() === codigo.toUpperCase()) ?? (codigo ? { codigo, nome: "", vezes: 0, valor: null } : null);
  const { maquinas, usadas } = escolhida && doModelo.length ? await comPecas(doModelo) : { maquinas: [], usadas: new Set<string>() };
  const doadoras = escolhida ? doadorasDaPeca(escolhida.codigo, maquinas, usadas, tensao) : [];
  const jaUsadas = escolhida ? maquinas.filter((m) => usadas.has(chaveUsada(m.os, escolhida.codigo))) : [];

  return (
    <>
      <section className="cartao" data-teste="hunter-peca">
        <h2><span className="n">1</span> Qual peça?</h2>
        <form action="/hunter" className="form-peca">
          <input type="hidden" name="modo" value="peca" />
          <label>Modelo
            <input name="modelo" list="hunter-modelos" defaultValue={modelo} placeholder="ex.: GBH 2-24 D" autoComplete="off" />
          </label>
          <datalist id="hunter-modelos">
            {dados.modelos.map((m) => <option key={m.modelo} value={m.modelo}>{`${m.funcao} ${m.modelo} ${m.marca} (${m.qtd} na loja)`}</option>)}
          </datalist>
          <fieldset className="opcoes" aria-label="Tensão">
            <legend>Tensão</legend>
            {[["127V", "127V"], ["220V", "220V"], ["", "Ambos"]].map(([v, r]) => (
              <label key={r}><input type="radio" name="tensao" value={v} defaultChecked={tensao === v} /> {r}</label>
            ))}
          </fieldset>
          <label>Código da peça
            <input name="peca" list="hunter-pecas" defaultValue={codigo} placeholder="código no Bling" autoComplete="off" />
          </label>
          <datalist id="hunter-pecas">
            {pecas.map((x) => <option key={x.codigo} value={x.codigo}>{x.nome}</option>)}
          </datalist>
          <button type="submit">Procurar</button>
        </form>
        {modelo && (
          <p className="suave pequeno">
            {doModelo.length} máquina(s) {doModelo[0] ? `${doModelo[0].funcao} ${doModelo[0].modelo}` : modelo} parada(s) na loja.
          </p>
        )}
        {modelo && pecas.length > 0 && (
          <>
            <p className="suave pequeno">Não sabe o código? Peças que mais aparecem nos orçamentos deste modelo:</p>
            <div className="chips-link">
              {pecas.slice(0, 24).map((x) => (
                <Link key={x.codigo} href={url(pp, { peca: x.codigo })} className={escolhida?.codigo === x.codigo ? "ativo" : ""} title={`${x.codigo} · ${x.vezes} OS`}>
                  {x.nome || x.codigo} <span className="suave">({x.vezes})</span>
                </Link>
              ))}
            </div>
          </>
        )}
      </section>

      {escolhida && modelo && (
        <section className="cartao" data-teste="hunter-doadoras">
          <h2><span className="n">2</span> Onde tem esta peça ({doadoras.length})</h2>
          <p className="pequeno">
            <strong>{escolhida.nome || escolhida.codigo}</strong> <span className="suave">· código {escolhida.codigo}{escolhida.valor ? ` · último preço ${reais(escolhida.valor)}` : ""} · {tensao || "127V e 220V"}</span>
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

