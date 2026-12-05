import * as React from "react"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium normal-case tracking-normal transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-[#E5EBF1] bg-white text-[#006F51]",
        secondary:
          "border-[#E5EBF1] bg-[#F6F9FC] text-slate-600",
        destructive:
          "border-red-200 bg-white text-red-700",
        ai:
          "border-[#E5EBF1] bg-white text-slate-600",
        outline: "border-[#E5EBF1] text-slate-600 bg-white",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant,
  ...props
}) {
  return (<div className={cn(badgeVariants({ variant }), className)} {...props} />);
}

export { Badge, badgeVariants }
