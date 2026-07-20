import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ELEVENLABS_VOICE_ID = "pNInz6obpgDQGcFmaJgB";
const ELEVENLABS_URL = `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}`;

const TOUR_STEPS = [
  {
    id: "intro",
    narration:
      "Ambush Radar answers one question: who is out-shouting the sponsor? It monitors competitor activity, measures stolen mindshare, and keeps every named signal behind human review.",
  },
  {
    id: "categories",
    narration:
      "Use the category selector to move between three researched case studies: payments, apparel, and beer. Each shows the official rights holder against the brands competing for attention around the property.",
  },
  {
    id: "risk-factor",
    narration:
      "This is Dave's anticipated saturation metric. It weights competitors by market stratum, so beer scores eighty-eight, high risk, while a lightly contested technology category stays low. That helps a seller frame budget, price protection, and the go or no-go decision before a pitch.",
  },
  {
    id: "mindshare",
    narration:
      "The scorecard shows the share of voice a non-sponsor stole from the brand that paid for exclusivity. In payments, SoFi captured twelve point nine percent from one World Cup stadium controversy.",
  },
  {
    id: "landscape",
    narration:
      "This is the sourcing-agent feed. Signals show who is encroaching, where, and how, with weak, strong, and strongest grades that separate ordinary visibility from coordinated ambush activity.",
  },
  {
    id: "signal-detail",
    narration:
      "Open any signal to inspect provenance, confidence, corroboration, and captured creative. Nothing becomes a named accusation until a person reviews the evidence and signs off.",
  },
  {
    id: "activation",
    narration:
      "Activation Quality turns the lens inward and asks whether the official sponsor is landing. The closing guard combines verified provenance, pattern corroboration, and human review so brand-led ambush is not confused with organic content or an isolated viral post.",
  },
];

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) {
  throw new Error("ELEVENLABS_API_KEY is required");
}

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const outputDirectory = path.resolve(scriptDirectory, "../public/audio/tour");
await mkdir(outputDirectory, { recursive: true });

for (const step of TOUR_STEPS) {
  const response = await fetch(ELEVENLABS_URL, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: step.narration,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.5,
        similarity_boost: 0.75,
      },
    }),
  });

  if (response.status !== 200) {
    throw new Error(`ElevenLabs request for ${step.id} failed with HTTP ${response.status}`);
  }

  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length === 0) {
    throw new Error(`ElevenLabs returned an empty audio file for ${step.id}`);
  }

  await writeFile(path.join(outputDirectory, `${step.id}.mp3`), audio);
  console.log(`Generated ${step.id}.mp3`);
}
