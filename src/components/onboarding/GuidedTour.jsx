import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";

/**
 * Tour guiado (coach marks). Cada passo aponta para um elemento com
 * `data-tour="<id>"`. Passos cujo alvo não está visível (ex.: sidebar
 * recolhida no celular) são pulados automaticamente; passos sem alvo
 * (`target: null`) aparecem centralizados.
 */
export const TOUR_STEPS = [
  {
    target: null,
    title: "Bem-vindo ao Nacif",
    body: "Vamos mostrar rapidamente onde fica cada botão principal. Use as setas do teclado ou os botões abaixo.",
  },
  {
    target: "sidebar-workspace",
    title: "Projeto ativo",
    body: "Escolha aqui em qual projeto você está trabalhando. As ferramentas abrem com os dados desse projeto.",
  },
  {
    target: "sidebar-geral",
    title: "Geral",
    body: "Dashboard mostra o resumo do seu trabalho. Projetos lista todas as obras e clientes cadastrados.",
  },
  {
    target: "sidebar-eletrico",
    title: "Elétrico",
    body: "Planta Elétrica para desenhar pontos e eletrodutos, Quadro para montar o trilho DIN e Diagrama Unifilar para os circuitos.",
  },
  {
    target: "sidebar-solar",
    title: "Solar",
    body: "Projeto Solar: marque o telhado no satélite, posicione os módulos e calcule a geração e o inversor.",
  },
  {
    target: "sidebar-capacitacao",
    title: "Capacitação",
    body: "Treinamentos e apostilas em PDF sobre NBR 5410 e NBR 16690, com simulados para fixar o conteúdo.",
  },
  {
    target: "sidebar-ferramentas",
    title: "Ferramentas",
    body: "Calculadora de dimensionamento, Biblioteca de normas e Orçamento com sua logo e lista de materiais.",
  },
  {
    target: "new-project",
    title: "Novo projeto",
    body: "Comece por aqui: cadastre cliente e obra, e o sistema guia as próximas etapas.",
  },
  {
    target: "topbar-search",
    title: "Busca rápida",
    body: "Encontre projetos, normas e ferramentas. Atalho: Ctrl+K (⌘K no Mac).",
  },
  {
    target: "topbar-notifications",
    title: "Notificações",
    body: "Avisos do sistema e atualizações dos seus projetos. O ponto verde indica algo novo.",
  },
  {
    target: "topbar-help",
    title: "Ver tutorial",
    body: "Quer rever este tour? Clique na bússola a qualquer momento.",
  },
  {
    target: "topbar-account",
    title: "Sua conta",
    body: "Dados do perfil, assinatura e saída do sistema ficam neste menu.",
  },
];

const PAD = 6;
const GAP = 12;
const CARD_W = 320;
const MARGIN = 12;

const findVisibleTarget = (id) => {
  if (!id || typeof document === "undefined") return null;
  const nodes = document.querySelectorAll(`[data-tour="${id}"]`);
  for (const node of nodes) {
    const r = node.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const style = window.getComputedStyle(node);
    if (style.visibility === "hidden" || style.display === "none") continue;
    return node;
  }
  return null;
};

const isStepAvailable = (step) => step.target === null || Boolean(findVisibleTarget(step.target));

export default function GuidedTour({ open, onClose, steps = TOUR_STEPS }) {
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [cardH, setCardH] = useState(180);
  const cardRef = useRef(null);
  const primaryRef = useRef(null);

  // Passos disponíveis calculados quando o tour abre (alvos visíveis agora).
  const [available, setAvailable] = useState([]);
  useEffect(() => {
    if (!open) return;
    setAvailable(steps.filter(isStepAvailable));
    setIndex(0);
  }, [open, steps]);

  const step = available[index];
  const total = available.length;
  const isLast = index === total - 1;

  const measure = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    if (!step?.target) {
      setRect(null);
      return;
    }
    const el = findVisibleTarget(step.target);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step]);

  // Rola o alvo para a vista e mede.
  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = step.target ? findVisibleTarget(step.target) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 60 || r.bottom > window.innerHeight - 20) {
        el.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
      }
    }
    measure();
  }, [open, step, measure, reduceMotion]);

  useEffect(() => {
    if (!open) return undefined;
    let frame = 0;
    const onChange = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener("resize", onChange);
    window.addEventListener("scroll", onChange, true);
    const t = window.setTimeout(measure, 350); // após scroll suave
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(t);
      window.removeEventListener("resize", onChange);
      window.removeEventListener("scroll", onChange, true);
    };
  }, [open, measure]);

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [step, viewport.w]);

  const finish = useCallback((reason) => onClose?.(reason), [onClose]);
  const next = useCallback(() => {
    if (isLast) finish("completed");
    else setIndex((i) => Math.min(i + 1, total - 1));
  }, [isLast, finish, total]);
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish("skipped");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, next, prev, finish]);

  useEffect(() => {
    if (open && step) primaryRef.current?.focus({ preventScroll: true });
  }, [open, step]);

  const cardPos = useMemo(() => {
    const vw = viewport.w || (typeof window !== "undefined" ? window.innerWidth : 1024);
    const vh = viewport.h || (typeof window !== "undefined" ? window.innerHeight : 768);
    const width = Math.min(CARD_W, vw - MARGIN * 2);
    if (!rect) {
      return { width, left: (vw - width) / 2, top: Math.max(MARGIN, (vh - cardH) / 2), placement: "center" };
    }
    const clampX = (x) => Math.min(Math.max(x, MARGIN), vw - width - MARGIN);
    const clampY = (y) => Math.min(Math.max(y, MARGIN), vh - cardH - MARGIN);
    // Direita (sidebar), abaixo (topbar/botões), acima, esquerda.
    if (rect.left + rect.width + GAP + width + MARGIN <= vw && rect.left < vw * 0.4) {
      return { width, left: rect.left + rect.width + GAP, top: clampY(rect.top), placement: "right" };
    }
    if (rect.top + rect.height + GAP + cardH + MARGIN <= vh) {
      return { width, left: clampX(rect.left + rect.width / 2 - width / 2), top: rect.top + rect.height + GAP, placement: "bottom" };
    }
    if (rect.top - GAP - cardH >= MARGIN) {
      return { width, left: clampX(rect.left + rect.width / 2 - width / 2), top: rect.top - GAP - cardH, placement: "top" };
    }
    return { width, left: clampX(rect.left - GAP - width), top: clampY(rect.top), placement: "left" };
  }, [rect, viewport, cardH]);

  if (!open || !step || typeof document === "undefined") return null;

  const spring = reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 34, mass: 0.8 };
  const fade = reduceMotion ? { duration: 0 } : { duration: 0.18, ease: [0.16, 1, 0.3, 1] };
  const offset = { right: { x: -6 }, left: { x: 6 }, bottom: { y: -6 }, top: { y: 6 }, center: { y: 6 } }[cardPos.placement];

  return createPortal(
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-labelledby="guided-tour-title">
      {/* Bloqueia cliques na página durante o tour */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />

      {/* Spotlight: recorte com box-shadow gigante (sem gradiente) */}
      {rect ? (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-xl"
          style={{ boxShadow: "0 0 0 9999px rgba(3, 25, 35, 0.62)", outline: "2px solid #00D98A", outlineOffset: 0 }}
          initial={false}
          animate={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
          transition={spring}
        />
      ) : (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#031923]/62"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={fade}
        />
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={`${index}-${step.target}`}
          ref={cardRef}
          initial={{ opacity: 0, ...offset }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={{ opacity: 0 }}
          transition={fade}
          className="absolute rounded-2xl border border-[#E5EBF1] bg-white p-4 text-[#101828] shadow-[0_8px_24px_rgba(3,25,35,0.14)]"
          style={{ top: cardPos.top, left: cardPos.left, width: cardPos.width }}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#006F51]">
              Passo {index + 1} de {total}
            </p>
            <button
              type="button"
              onClick={() => finish("skipped")}
              aria-label="Fechar tutorial"
              className="-mr-1 -mt-1 flex h-7 w-7 items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#F6F9FC] hover:text-[#101828] focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#00D98A]/55"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <h2 id="guided-tour-title" className="mt-1.5 text-[15px] font-extrabold leading-snug">
            {step.title}
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[#475467]">{step.body}</p>

          <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
            {available.map((s, i) => (
              <span
                key={`${s.target}-${i}`}
                className={`h-1.5 rounded-full transition-all duration-200 motion-reduce:transition-none ${
                  i === index ? "w-4 bg-[#00D98A]" : i < index ? "w-1.5 bg-[#006F51]/45" : "w-1.5 bg-[#E5EBF1]"
                }`}
              />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#E5EBF1] pt-3">
            <button
              type="button"
              onClick={() => finish("skipped")}
              className="rounded-lg px-1.5 py-1.5 text-xs font-semibold text-[#64748B] transition-colors hover:text-[#101828] focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#00D98A]/55"
            >
              Pular tutorial
            </button>
            <div className="flex items-center gap-1.5">
              {index > 0 && (
                <button
                  type="button"
                  onClick={prev}
                  aria-label="Voltar"
                  className="flex h-9 items-center gap-1 rounded-xl border border-[#E5EBF1] bg-white px-3 text-xs font-bold text-[#344054] transition-colors hover:bg-[#F6F9FC] active:scale-[0.98] focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#00D98A]/55"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Voltar
                </button>
              )}
              <button
                ref={primaryRef}
                type="button"
                onClick={next}
                className="flex h-9 items-center gap-1 rounded-xl bg-[#00D98A] px-3.5 text-xs font-bold text-[#031923] transition-colors hover:bg-[#00C47C] active:scale-[0.98] focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-[#006F51] focus-visible:ring-offset-1"
              >
                {isLast ? (
                  <>
                    <Check className="h-3.5 w-3.5 stroke-[3]" /> Concluir
                  </>
                ) : (
                  <>
                    Próximo <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>,
    document.body,
  );
}
