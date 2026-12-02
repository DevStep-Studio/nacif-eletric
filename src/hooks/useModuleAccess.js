import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { canAccessModule, resolveEffectiveSubscription } from "@/lib/subscriptionPlans";

export const ModulePreviewContext = createContext(null);

export const PREVIEW_MODULES_CONFIG = {
  plant: {
    key: "plant",
    title: "Planta Elétrica",
    unlockHeading: "Desbloqueie a Planta Elétrica",
    subtitle:
      "Desenhe plantas baixas técnicas, posicione pontos NBR 5410, gere rotas de eletrodutos com IA e sincronize circuitos automaticamente.",
    recommendedPlanCode: "eletrico",
    benefits: [
      "Posicionamento ilimitado de pontos TUG, TUE, iluminação, interruptores e quadros com cotas automáticas em escala.",
      "Traçado inteligente de eletrodutos, fiação fase/neutro/terra/retorno e leitura assistida de plantas com IA.",
      "Sincronização direta com o Quadro Elétrico DIN, Lista de Materiais (BOM) e exportação de pranchas técnicas em PDF A0–A4.",
    ],
  },
  panel: {
    key: "panel",
    title: "Quadro Elétrico",
    unlockHeading: "Desbloqueie o Quadro Elétrico",
    subtitle:
      "Monte quadros de distribuição DIN realistas com disjuntores, IDR, DPS, barramentos e roteamento ortogonal automático de cabos.",
    recommendedPlanCode: "eletrico",
    benefits: [
      "Montagem visual em trilhos DIN com disjuntores gerais/parciais, DR 30mA, DPS Classe II e barramentos pente/cobre.",
      "Otimizador automático de fiação ortogonal, balanceamento de fases (R/S/T) e dimensionamento conforme NBR 5410.",
      "Gestão de múltiplos quadros (QGBT / QDCs) por projeto com salvamento em nuvem e exportação em alta resolução.",
    ],
  },
  solar: {
    key: "solar",
    title: "Projeto Solar",
    unlockHeading: "Desbloqueie o Projeto Solar",
    subtitle:
      "Projete usinas fotovoltaicas sobre imagem de satélite real com cálculo de geração, strings MPPT e documentação executiva completa.",
    recommendedPlanCode: "solar",
    benefits: [
      "Demarcação livre de múltiplas águas no mapa de satélite, Auto FV inteligente, ajuste de azimute/inclinação e desvio de obstáculos.",
      "Dimensionamento elétrico completo de inversores, strings MPPT, proteções CC/CA e estimativa anual de geração e payback.",
      "Emissão instantânea dos 7 documentos executivos em PDF (Planta de Implantação, Unifilar & Strings, Memorial, BOM e Proposta).",
    ],
  },
  unifilar: {
    key: "unifilar",
    title: "Diagrama Unifilar",
    unlockHeading: "Desbloqueie o Diagrama Unifilar",
    subtitle:
      "Gere diagramas unifilares e multifilares vetoriais padronizados pela NBR 5410 com carimbo técnico profissional pronto para aprovação.",
    recommendedPlanCode: "eletrico",
    benefits: [
      "Geração automática do diagrama unifilar e visão QGBT a partir dos circuitos e proteções reais do projeto.",
      "Editor vetorial interativo com ajuste fino de layout, bitolas de condutores, curvas de disjuntores, IDR, DPS e aterramento TN-S.",
      "Exportação sem restrições em pranchas técnicas PDF (A0 a A4) e SVG vetorial com logotipo personalizado da sua empresa.",
    ],
  },
  budget: {
    key: "budget",
    title: "Orçamento",
    unlockHeading: "Desbloqueie o Orçamento e Propostas",
    subtitle:
      "Transforme seus projetos elétricos e solares em orçamentos precisos e propostas comerciais executivas prontas para fechar contratos.",
    recommendedPlanCode: "completo",
    benefits: [
      "Quantitativo automático de materiais (BOM) sincronizado diretamente com a Planta, Quadro DIN e Projeto Solar.",
      "Cálculo profissional de mão de obra, serviços de engenharia, margem/BDI, descontos, prazos e condições de pagamento.",
      "Exportação de propostas comerciais em PDF com sua marca e cor institucional, além de planilhas detalhadas em Excel/CSV.",
    ],
  },
};

export function getPreviewModuleConfig(moduleKey = "") {
  return (
    PREVIEW_MODULES_CONFIG[moduleKey] || {
      key: moduleKey || "completo",
      title: "Módulo Profissional",
      unlockHeading: "Desbloqueie este Módulo Profissional",
      subtitle:
        "Ative um plano compatível para criar projetos, editar parâmetros técnicos, salvar na nuvem e exportar documentos.",
      recommendedPlanCode: "completo",
      benefits: [
        "Criação e edição completa de projetos técnicos em conformidade com as normas ABNT.",
        "Salvamento seguro no workspace com histórico de revisões e sincronização entre módulos.",
        "Exportação profissional de memoriais, pranchas em PDF e propostas comerciais.",
      ],
    }
  );
}

/**
 * Hook centralizado para controle de acesso completo vs. Modo Visualização (Preview Somente Leitura).
 * Quando utilizado dentro de <PreviewModeWrapper>, compartilha automaticamente o mesmo estado do Modal de Upgrade.
 */
export function useModuleAccess(moduleKey = "") {
  const previewCtx = useContext(ModulePreviewContext);
  const { user } = useAuth();

  const effectiveKey = moduleKey || previewCtx?.moduleKey || "";

  const access = useMemo(() => {
    if (!effectiveKey) {
      return { allowed: true, reason: "ok", message: "" };
    }
    return canAccessModule(user, effectiveKey);
  }, [user, effectiveKey]);

  const subscription = useMemo(() => resolveEffectiveSubscription(user), [user]);
  const moduleConfig = useMemo(() => getPreviewModuleConfig(effectiveKey), [effectiveKey]);

  const [localModalOpen, setLocalModalOpen] = useState(false);
  const [localAttemptedAction, setLocalAttemptedAction] = useState("");

  const sharesContext = Boolean(previewCtx && (!moduleKey || previewCtx.moduleKey === moduleKey));

  const canEdit = sharesContext ? previewCtx.canEdit : Boolean(access.allowed);
  const isPreviewMode = !canEdit;

  const triggerUpgrade = useCallback(
    (actionLabel = "") => {
      const normalizedLabel = typeof actionLabel === "string" ? actionLabel.trim() : "";
      if (sharesContext && previewCtx?.triggerUpgrade) {
        previewCtx.triggerUpgrade(normalizedLabel);
        return;
      }
      setLocalAttemptedAction(normalizedLabel);
      setLocalModalOpen(true);
    },
    [sharesContext, previewCtx]
  );

  const requireEditAccess = useCallback(
    (actionLabel = "") => {
      if (canEdit) return true;
      triggerUpgrade(actionLabel);
      return false;
    },
    [canEdit, triggerUpgrade]
  );

  return {
    moduleKey: effectiveKey,
    moduleConfig,
    canEdit,
    isPreviewMode,
    access,
    subscription,
    trialEligible: Boolean(subscription?.trialEligible && !subscription?.hasAccess),
    upgradeModalOpen: sharesContext ? previewCtx.upgradeModalOpen : localModalOpen,
    setUpgradeModalOpen: sharesContext ? previewCtx.setUpgradeModalOpen : setLocalModalOpen,
    attemptedAction: sharesContext ? previewCtx.attemptedAction : localAttemptedAction,
    triggerUpgrade,
    requireEditAccess,
  };
}

export default useModuleAccess;
