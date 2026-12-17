import type { AiLength, AiTone } from "../../types/ai";

export const toneLabels: Record<AiTone, string> = {
  casual: "Afslappet",
  professional: "Professionel",
  friendly: "Venlig",
};
export const lengthLabels: Record<AiLength, string> = {
  short: "Kort",
  normal: "Normal",
  detailed: "Uddybende",
};
