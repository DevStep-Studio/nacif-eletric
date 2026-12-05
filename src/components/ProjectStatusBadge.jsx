import React from "react";

const normalizeText = (value) =>
  String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

export function formatProjectStatusLabel(status) {
  if (!status) return "Planejamento";
  const norm = normalizeText(status).replace(/-/g, "_");

  if (norm.includes("concluid")) return "Concluído";
  if (norm.includes("aprovad")) return "Aprovado";
  if (norm.includes("andamento")) return "Em andamento";
  if (norm.includes("planejamento")) return "Planejamento";
  if (norm.includes("espera") || norm.includes("pendent")) return "Pendente revisão";
  if (norm.includes("analise")) return "Em análise";
  if (norm.includes("arquivad")) return "Arquivado";
  if (norm.includes("cancelad")) return "Cancelado";
  if (norm.includes("rascunho") || norm.includes("draft")) return "Rascunho";

  const cleaned = String(status).replace(/_/g, " ").trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function getProjectStatusConfig(status) {
  const norm = normalizeText(status).replace(/-/g, "_");

  if (norm.includes("concluid") || norm.includes("aprovad")) {
    return {
      label: norm.includes("aprovad") ? "Aprovado" : "Concluído",
      badgeStyle: "bg-[#DDFCF0] text-[#006F51] border-[#B2F5DA]",
      dotStyle: "bg-[#00D98A]",
      ping: false,
    };
  }

  if (norm.includes("andamento")) {
    return {
      label: "Em andamento",
      badgeStyle: "bg-[#DDFCF0] text-[#006F51] border-[#A7F3D0]",
      dotStyle: "bg-[#00D98A]",
      ping: true,
    };
  }

  if (norm.includes("planejamento")) {
    return {
      label: "Planejamento",
      badgeStyle: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
      dotStyle: "bg-[#3B82F6]",
      ping: false,
    };
  }

  if (norm.includes("espera") || norm.includes("pendent") || norm.includes("analise")) {
    return {
      label: norm.includes("analise") ? "Em análise" : "Pendente revisão",
      badgeStyle: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
      dotStyle: "bg-[#F59E0B]",
      ping: false,
    };
  }

  if (norm.includes("arquivad") || norm.includes("cancelad")) {
    return {
      label: norm.includes("cancelad") ? "Cancelado" : "Arquivado",
      badgeStyle: "bg-slate-100 text-slate-500 border-slate-200",
      dotStyle: "bg-slate-400",
      ping: false,
    };
  }

  return {
    label: formatProjectStatusLabel(status),
    badgeStyle: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
    dotStyle: "bg-[#3B82F6]",
    ping: false,
  };
}

const TEXT_TONE = {
  warn: "text-[#B45309]",
  muted: "text-slate-500",
  default: "text-slate-600",
};

export default function ProjectStatusBadge({
  status,
  size = "md",
  className = "",
}) {
  const config = getProjectStatusConfig(status);
  const norm = normalizeText(status);
  const tone = /espera|pendent|analise/.test(norm)
    ? TEXT_TONE.warn
    : /arquivad|cancelad/.test(norm)
      ? TEXT_TONE.muted
      : TEXT_TONE.default;
  const sizeStyles = size === "sm" ? "text-[11px]" : "text-xs";

  // Status como texto simples: sem pílula, sem fundo, cor apenas quando há atenção.
  return (
    <span className={`inline-flex items-center font-medium whitespace-nowrap ${tone} ${sizeStyles} ${className}`}>
      {config.label}
    </span>
  );
}
