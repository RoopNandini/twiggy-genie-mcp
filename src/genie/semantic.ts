import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Tokenizer } from "@huggingface/tokenizers";
import { suspicious } from "./dialogue";

// The model only compares sentences. No price, dish, tool call or consent can
// originate here. The last category gives unrelated messages a way to abstain.
const examples = {
  rating: ["Which one is your top pick?", "You make the decision for me", "I trust your judgement",
    "Which one would you go with?", "I can't decide between these", "What's your personal favourite?",
    "Just give me a single recommendation", "Which one has the best reviews?", "Take your pick", "Your call", "I will leave the choice up to you", "It is entirely up to you", "Which wins?", "Give me your verdict"],
  price: ["Which costs the least?", "I need the most affordable option", "I'm trying to save money",
    "Pick whatever is easiest on my wallet", "I don't want to spend much", "Which is cheapest?"],
  time: ["Which will get here first?", "I am in a hurry", "I am short on time", "I am pressed for time", "I want the shortest wait",
    "I don't have much time", "Which arrives soonest?", "I need food as soon as possible"],
  compare: ["How do they stack up?", "Walk me through the differences", "What are the pros and cons of each?"],
  alternatives: ["None of these appeal to me", "Can you give me different suggestions?", "I want more variety", "These are not what I had in mind"],
  explain: ["Why did you choose that one?", "What makes it special?", "Tell me more about that dish"],
  unrelated: ["Tell me a joke", "What's the weather?", "Hello", "Thanks", "I don't know", "Something nice",
    "What food do you have?", "Show me the menu", "Where is my food?", "Cancel my order", "I have a food allergy"],
} as const;
type Intent = keyof typeof examples;

async function load() {
  const dir = join(process.cwd(), ".genie-model");
  const json = async (file:string) => JSON.parse(await readFile(join(dir, file), "utf8"));
  const tokenizer = new Tokenizer(await json("tokenizer.json"), await json("tokenizer_config.json"));
  const { InferenceSession, Tensor } = await import("onnxruntime-node");
  const model = await InferenceSession.create(join(dir, "model_quantized.onnx"), {
    intraOpNumThreads: 1, interOpNumThreads: 1, logSeverityLevel: 3,
  });

  async function embed(text: string) {
    const ids = tokenizer.encode(text).ids;
    const input = (values:number[]) => new Tensor("int64", BigInt64Array.from(values, BigInt), [1,ids.length]);
    const { last_hidden_state: output } = await model.run({
      input_ids: input(ids), attention_mask: input(ids.map(()=>1)), token_type_ids: input(ids.map(()=>0)),
    });
    // Average token embeddings, then normalize for cosine similarity.
    const vector = new Float32Array(output.dims[2]);
    const data = output.data as Float32Array;
    for (let i=0; i<data.length; i++) vector[i % vector.length] += data[i];
    const norm = Math.hypot(...vector);
    return vector.map(x=>x/norm);
  }

  const references: { intent: Intent; vector: Float32Array }[] = [];
  for (const intent of Object.keys(examples) as Intent[]) {
    for (const phrase of examples[intent]) references.push({intent, vector: await embed(phrase)});
  }
  return async (text: string) => {
    const query = await embed(text);
    const matches = references.map(({intent, vector})=>({
      intent, score: vector.reduce((s,x,i)=>s+x*query[i],0),
    })).sort((a,b)=>b.score-a.score);
    const best = matches[0];
    const other = matches.find(m=>m.intent !== best.intent)!;
    if (best.intent === "unrelated" || best.score < 0.52 || best.score - other.score < 0.045) return;
    return best.intent;
  };
}

let matcher: Promise<Awaited<ReturnType<typeof load>> | undefined> | undefined;
export async function semanticIntent(text: string) {
  if (text.length > 180 || suspicious(text) || process.env.GENIE_LOCAL_MODEL === "off") return;
  matcher ??= load().catch(() => undefined);
  const classify = await matcher;
  return classify?.(text).catch(() => undefined);
}
