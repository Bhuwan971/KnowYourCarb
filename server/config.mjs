export function analysisConfig(env = process.env) {
  const provider = env.AI_PROVIDER || (env.OPENROUTER_API_KEY ? 'openrouter' : 'gemini');
  if (!['openrouter', 'gemini'].includes(provider))
    throw new Error('AI_PROVIDER must be openrouter or gemini.');
  const reasoningEffort = env.AI_REASONING_EFFORT?.trim().toLowerCase() || 'low';
  if (!['minimal', 'low', 'medium', 'high'].includes(reasoningEffort))
    throw new Error('AI_REASONING_EFFORT must be minimal, low, medium or high.');
  const textEngine = env.TEXT_ENGINE?.trim().toLowerCase() || 'ai';
  if (!['ai', 'local'].includes(textEngine)) throw new Error('TEXT_ENGINE must be ai or local.');
  return {
    provider,
    apiKey: (provider === 'openrouter' ? env.OPENROUTER_API_KEY : env.GEMINI_API_KEY)?.trim(),
    model:
      provider === 'openrouter'
        ? env.OPENROUTER_MODEL || 'google/gemini-2.5-flash'
        : env.GEMINI_MODEL || 'gemini-3.8-flash',
    // Text-only USDA matching can use a cheaper model; defaults to the vision model.
    matchModel:
      (provider === 'openrouter' ? env.OPENROUTER_MATCH_MODEL : env.GEMINI_MATCH_MODEL) ||
      undefined,
    // Optional: enables USDA Branded Foods barcode/label lookups. https://fdc.nal.usda.gov/api-key-signup
    usdaKey: env.USDA_API_KEY?.trim() || undefined,
    // AI_REASONING_EFFORT: how hard the model thinks before answering — minimal, low (default),
    // medium or high. Sent as OpenRouter `reasoning.effort` and Gemini `thinking_level`. Higher
    // can improve portion reasoning on hard photos but is slower and costs more; scans share one
    // 90 s budget, so raise it one step at a time.
    reasoningEffort,
    // TEXT_ENGINE: who answers typed meal descriptions. "ai" (default) uses the model when a key
    // is configured and falls back to the local USDA engine if it fails; "local" always uses the
    // local engine (no AI cost). Without a key, descriptions are always answered locally.
    textEngine,
  };
}
