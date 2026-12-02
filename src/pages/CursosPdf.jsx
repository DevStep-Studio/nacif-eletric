import { FileDown, FileText, BookOpen, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/PageHeader";
import { MODULOS } from "@/lib/treinamentosConteudo";
import { baixarApostila } from "@/lib/cursosPdf";

export default function CursosPdf() {
  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-6 pb-16">
      <PageHeader icon={FileText} title="Cursos em PDF" subtitle="Apostilas dos treinamentos com aulas, questões e gabarito." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {MODULOS.map((m) => (
          <div key={m.id} className="flex flex-col gap-4 rounded-2xl border border-[#E5EBF1] bg-white p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DDFCF0] text-[#006F51]">
                <BookOpen className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#101828]">{m.titulo}</h3>
                <p className="mt-1 text-sm text-[#64748B]">{m.resumo}</p>
              </div>
            </div>
            <div className="flex gap-4 text-xs font-semibold text-[#64748B]">
              <span className="inline-flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" />{m.aulas.length} aulas</span>
              <span className="inline-flex items-center gap-1"><ListChecks className="h-3.5 w-3.5" />{m.questoes.length} questões</span>
            </div>
            <Button className="mt-auto w-full bg-[#006F51] text-white hover:bg-[#005A42]" onClick={() => baixarApostila(m)}>
              <FileDown className="mr-2 h-4 w-4" /> Baixar apostila (PDF)
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
