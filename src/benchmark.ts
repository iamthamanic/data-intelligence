import { classify } from "./research.ts";
const samples = [
  [
    "Unsere Spedition übernimmt private und gewerbliche Umzüge inklusive Verpackung und Möbelmontage.",
    /umzug|umzüge|spedition|logistik/i,
  ],
  [
    "Wir erneuern Abwasserleitungen im kommunalen Tiefbau und bauen Straßen in Brandenburg.",
    /tiefbau|bau|infrastruktur/i,
  ],
  [
    "Unser Steuerbüro in Hamburg erstellt Steuererklärungen, Jahresabschlüsse und Lohnabrechnungen.",
    /steuer|buchhalt/i,
  ],
  [
    "Als Bäckerei produzieren wir täglich frische Brote und Brötchen in Berlin.",
    /bäck|backwaren|lebensmittel/i,
  ],
] as const;
if (!process.env.BENCH_MODELS || !process.env.AI_KEY || !process.env.AI_URL)
  throw Error("Configure BENCH_MODELS, AI_KEY, AI_URL");
for (const model of process.env.BENCH_MODELS.split(",")) {
  process.env.AI_MODEL = model.trim();
  let valid = 0,
    hits = 0,
    tokens = 0;
  const start = Date.now();
  for (const [text, pattern] of samples) {
    try {
      const x = await classify(text);
      valid++;
      tokens += x.tokens;
      if (pattern.test(x.industry)) hits++;
    } catch {
      console.error("No validated result", model);
    }
  }
  console.log(
    JSON.stringify({
      model,
      cases: samples.length,
      valid,
      hits,
      tokens,
      ms: Date.now() - start,
    }),
  );
}
