export interface TourStep {
  id: string;
  targetId: string;
  title: string;
  narration: string;
  audioSrc?: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: "intro",
    targetId: "ambush-tour-header",
    title: "The question",
    narration: "Ambush Radar answers one question: who is out-shouting the sponsor? It monitors competitor activity, measures stolen mindshare, and keeps every named signal behind human review.",
    audioSrc: "/audio/tour/intro.mp3",
  },
  {
    id: "categories",
    targetId: "ambush-tour-categories",
    title: "Three case studies",
    narration: "Use the category selector to move between three researched case studies: payments, apparel, and beer. Each shows the official rights holder against the brands competing for attention around the property.",
    audioSrc: "/audio/tour/categories.mp3",
  },
  {
    id: "risk-factor",
    targetId: "ambush-tour-risk-factor",
    title: "Risk Factor",
    narration: "This is Dave's anticipated saturation metric. It weights competitors by market stratum, so beer scores eighty-eight, high risk, while a lightly contested technology category stays low. That helps a seller frame budget, price protection, and the go or no-go decision before a pitch.",
    audioSrc: "/audio/tour/risk-factor.mp3",
  },
  {
    id: "mindshare",
    targetId: "ambush-tour-scorecard",
    title: "Mindshare Scorecard",
    narration: "The scorecard shows the share of voice a non-sponsor stole from the brand that paid for exclusivity. In payments, SoFi captured twelve point nine percent from one World Cup stadium controversy.",
    audioSrc: "/audio/tour/mindshare.mp3",
  },
  {
    id: "landscape",
    targetId: "ambush-tour-landscape",
    title: "Competitor Landscape",
    narration: "This is the sourcing-agent feed. Signals show who is encroaching, where, and how, with weak, strong, and strongest grades that separate ordinary visibility from coordinated ambush activity.",
    audioSrc: "/audio/tour/landscape.mp3",
  },
  {
    id: "signal-detail",
    targetId: "ambush-tour-landscape",
    title: "Signal detail and human gate",
    narration: "Open any signal to inspect provenance, confidence, corroboration, and captured creative. Nothing becomes a named accusation until a person reviews the evidence and signs off.",
    audioSrc: "/audio/tour/signal-detail.mp3",
  },
  {
    id: "activation",
    targetId: "ambush-tour-activation",
    title: "Activation Quality",
    narration: "Activation Quality turns the lens inward and asks whether the official sponsor is landing. The closing guard combines verified provenance, pattern corroboration, and human review so brand-led ambush is not confused with organic content or an isolated viral post.",
    audioSrc: "/audio/tour/activation.mp3",
  },
];
