export function GET() {
  return Response.json({
    service: "twiggy-genie", phase: 8,
    model_configured: Boolean(process.env.GENIE_MODEL_URL && process.env.GENIE_MODEL),
  });
}
