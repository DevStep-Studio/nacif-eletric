import { Link } from "react-router-dom";
import { Briefcase, ArrowRight, Zap, Sun, ClipboardCheck } from "lucide-react";

const TOPICS = [
  { icon: Zap, label: "Projetos elétricos" },
  { icon: Sun, label: "Sistemas solares" },
  { icon: ClipboardCheck, label: "Revisão técnica" },
];

export default function ConsultoriaSection() {
  return (
    <section
      aria-labelledby="consultoria-nacif-title"
      className="rounded-2xl border border-[#E5EBF1] bg-white p-5 shadow-2xs sm:p-6"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#DDFCF0] text-[#006F51]">
            <Briefcase className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id="consultoria-nacif-title" className="text-base font-black text-[#101828]">
              Consultoria Nacif
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-[#006F51]">
              Consultor responsável: Joffre
            </p>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#475467]">
              Consultoria técnica para projetos elétricos e solares: apoio no dimensionamento,
              na análise do projeto e na definição das melhores soluções para cada obra.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {TOPICS.map(({ icon: Icon, label }) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5EBF1] bg-[#F6F9FC] px-2.5 py-1 text-[11px] font-semibold text-[#101828]"
                >
                  <Icon className="h-3.5 w-3.5 text-[#006F51]" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <Link
          to="/contato?assunto=consultoria"
          className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#00D98A] px-4 text-xs font-bold text-[#031923] transition hover:bg-[#00C47C] sm:w-auto"
        >
          Agendar consultoria
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
