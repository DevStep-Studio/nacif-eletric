import { Lock } from "lucide-react";
import { requestTrialUnlock } from "@/lib/trialGate";

/**
 * Exibe um valor monetário mascarado durante o trial. Clicar abre o modal de conversão.
 * Uso: {isTrialLimited ? <MaskedValue /> : formatCurrency(v)}
 */
export default function MaskedValue({ className = "", context = {}, label = "R$ ••••" }) {
  const unlock = (e) => {
    e.preventDefault();
    e.stopPropagation();
    requestTrialUnlock({ reason: "values", ...context });
  };
  // span com role=button: o valor pode aparecer dentro de outros botões (cards de orçamento),
  // e <button> aninhado é HTML inválido.
  return (
    <span
      role="button"
      tabIndex={0}
      data-preview-allow="true"
      title="Assine para ver os valores"
      onClick={unlock}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") unlock(e);
      }}
      className={`inline-flex cursor-pointer items-center gap-1 rounded px-0.5 align-baseline text-inherit hover:bg-[#DDFCF0] ${className}`}
    >
      <span className="select-none blur-[3px]" aria-hidden="true">{label}</span>
      <Lock className="h-3 w-3 shrink-0 text-[#006F51]" aria-label="Valor bloqueado no teste" />
    </span>
  );
}
