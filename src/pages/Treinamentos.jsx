import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { GraduationCap, BookOpen, CheckCircle2, XCircle, ChevronLeft, ChevronRight, RotateCcw, Award, NotebookPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import PageHeader from "@/components/PageHeader";
import { MODULOS, notaModulo } from "@/lib/treinamentosConteudo";

const PREFIXO = "nacif.treinamentos.";

function ler(chave, padrao) {
  try {
    const v = localStorage.getItem(PREFIXO + chave);
    return v === null ? padrao : JSON.parse(v);
  } catch {
    return padrao;
  }
}
function gravar(chave, valor) {
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify(valor));
  } catch {
    /* armazenamento indisponível */
  }
}

const card = "rounded-2xl border border-[#E5EBF1] bg-white p-5";

function Quiz({ modulo, onConcluir }) {
  const [indice, setIndice] = useState(0);
  const [escolha, setEscolha] = useState(null);
  const [acertos, setAcertos] = useState(0);
  const [fim, setFim] = useState(false);
  const q = modulo.questoes[indice];
  const total = modulo.questoes.length;

  const responder = (i) => {
    if (escolha !== null) return;
    setEscolha(i);
    if (i === q.correta) setAcertos((a) => a + 1);
  };
  const proxima = () => {
    if (indice + 1 >= total) {
      setFim(true);
      onConcluir(acertos);
    } else {
      setIndice(indice + 1);
      setEscolha(null);
    }
  };
  const reiniciar = () => {
    setIndice(0);
    setEscolha(null);
    setAcertos(0);
    setFim(false);
  };

  if (fim) {
    const nota = notaModulo(acertos, total);
    return (
      <div className={`${card} flex flex-col items-center gap-3 text-center`}>
        <Award className="h-10 w-10 text-[#006F51]" />
        <p className="text-sm font-semibold text-[#64748B]">Resultado</p>
        <p className="text-4xl font-extrabold text-[#101828]">{nota.toFixed(1)}</p>
        <p className="text-sm text-[#344054]">{acertos} de {total} acertos</p>
        <Button variant="outline" onClick={reiniciar}><RotateCcw className="mr-2 h-4 w-4" />Refazer questionário</Button>
      </div>
    );
  }

  return (
    <div className={`${card} space-y-4`}>
      <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
        <span>Questão {indice + 1} de {total}</span>
        <span>{acertos} acertos</span>
      </div>
      <p className="font-bold text-[#101828]">{q.pergunta}</p>
      <div className="space-y-2">
        {q.opcoes.map((op, i) => {
          let estilo = "border-[#E5EBF1] bg-white hover:bg-[#F6F9FC]";
          if (escolha !== null) {
            if (i === q.correta) estilo = "border-[#006F51] bg-[#DDFCF0]";
            else if (i === escolha) estilo = "border-[#D92D20] bg-[#FEE4E2]";
          }
          return (
            <button key={i} type="button" onClick={() => responder(i)} disabled={escolha !== null}
              className={`flex w-full items-center gap-2 rounded-xl border px-4 py-3 text-left text-sm text-[#101828] ${estilo}`}>
              {escolha !== null && i === q.correta && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#006F51]" />}
              {escolha !== null && i === escolha && i !== q.correta && <XCircle className="h-4 w-4 shrink-0 text-[#D92D20]" />}
              <span>{op}</span>
            </button>
          );
        })}
      </div>
      {escolha !== null && (
        <div className="space-y-3">
          <p className={`text-sm font-semibold ${escolha === q.correta ? "text-[#006F51]" : "text-[#D92D20]"}`}>
            {escolha === q.correta ? "Correto." : "Incorreto."} <span className="font-normal text-[#344054]">{q.explicacao}</span>
          </p>
          <Button className="bg-[#006F51] text-white hover:bg-[#005A42]" onClick={proxima}>
            {indice + 1 >= total ? "Ver nota" : "Próxima"}<ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Treinamentos() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [ativoId, setAtivoId] = useState(() => {
    const paramId = searchParams.get("modulo");
    return MODULOS.some((m) => m.id === paramId) ? paramId : null;
  });
  const [progresso, setProgresso] = useState(() => ler("progresso", {}));
  const [notas, setNotas] = useState(() => ler("notas", {}));
  const ativo = MODULOS.find((m) => m.id === ativoId);

  useEffect(() => {
    const paramId = searchParams.get("modulo");
    if (paramId && MODULOS.some((m) => m.id === paramId)) {
      setAtivoId(paramId);
    }
  }, [searchParams]);

  const concluir = (acertos) => {
    const nota = notaModulo(acertos, ativo.questoes.length);
    const atual = progresso[ativo.id] || {};
    const novo = { ...progresso, [ativo.id]: { concluido: true, melhorNota: Math.max(atual.melhorNota ?? 0, nota), tentativas: (atual.tentativas ?? 0) + 1 } };
    setProgresso(novo);
    gravar("progresso", novo);
  };
  const salvarNota = (texto) => {
    const novo = { ...notas, [ativo.id]: texto };
    setNotas(novo);
    gravar("notas", novo);
  };
  const concluidos = MODULOS.filter((m) => progresso[m.id]?.concluido).length;

  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-6 pb-16">
      <PageHeader icon={GraduationCap} title="Treinamentos" subtitle="Aulas, questões com correção imediata e anotações pessoais." badge={`${concluidos}/${MODULOS.length} concluídos`} />

      {!ativo && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {MODULOS.map((m) => {
            const p = progresso[m.id];
            return (
              <button key={m.id} type="button" onClick={() => setAtivoId(m.id)} className={`${card} flex flex-col gap-3 text-left hover:border-[#006F51]`}>
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DDFCF0] text-[#006F51]"><BookOpen className="h-5 w-5" /></div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#101828]">{m.titulo}</h3>
                    <p className="mt-1 text-sm text-[#64748B]">{m.resumo}</p>
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between text-xs font-semibold">
                  <span className="text-[#64748B]">{m.aulas.length} aulas · {m.questoes.length} questões</span>
                  {p?.concluido
                    ? <span className="rounded-full bg-[#DDFCF0] px-2.5 py-0.5 text-[#006F51]">Melhor nota {p.melhorNota.toFixed(1)}</span>
                    : <span className="rounded-full bg-[#F2F4F7] px-2.5 py-0.5 text-[#475467]">Não iniciado</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {ativo && (
        <div className="space-y-6">
          <Button
            variant="outline"
            onClick={() => {
              setAtivoId(null);
              if (searchParams.has("modulo")) setSearchParams({});
            }}
          >
            <ChevronLeft className="mr-1 h-4 w-4" />Voltar aos módulos
          </Button>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-8">
              <div className={`${card} space-y-5`}>
                <h2 className="text-xl font-extrabold text-[#101828]">{ativo.titulo}</h2>
                {ativo.aulas.map((a, i) => (
                  <section key={a.titulo} className="space-y-1.5">
                    <h3 className="font-bold text-[#006F51]">{i + 1}. {a.titulo}</h3>
                    <p className="text-sm leading-relaxed text-[#344054]">{a.texto}</p>
                  </section>
                ))}
              </div>
              <Quiz key={ativo.id} modulo={ativo} onConcluir={concluir} />
            </div>
            <div className="space-y-4 lg:col-span-4">
              <div className={`${card} space-y-3`}>
                <div className="flex items-center gap-2"><NotebookPen className="h-4 w-4 text-[#006F51]" /><h3 className="font-bold text-[#101828]">Minhas anotações</h3></div>
                <Textarea rows={8} value={notas[ativo.id] || ""} onChange={(e) => salvarNota(e.target.value)} placeholder="Escreva suas anotações deste módulo. Elas ficam salvas neste navegador." />
              </div>
              <div className={`${card} space-y-1 text-sm`}>
                <p className="font-bold text-[#101828]">Seu progresso</p>
                <p className="text-[#344054]">Melhor nota: {progresso[ativo.id]?.melhorNota?.toFixed(1) ?? "-"}</p>
                <p className="text-[#344054]">Tentativas: {progresso[ativo.id]?.tentativas ?? 0}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
