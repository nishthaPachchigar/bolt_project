export type GeminiContent = string | { role: 'user' | 'model'; parts: { text: string }[] }[];

export interface GeminiRetryConfig {
  apiKey: string;
  maxRetries: number;
  baseBackoffMs: number;
  fetcher?: typeof fetch;
}

/** Calls configured Gemini models in order, retrying transient responses per model. */
export async function generateContentWithFallback(
  modelCycle: string[],
  contents: GeminiContent,
  systemInstruction: string | undefined,
  config: GeminiRetryConfig
): Promise<any> {
  const fetcher = config.fetcher || fetch;
  const uniqueModels = [...new Set(modelCycle.filter(Boolean))];
  const failures: string[] = [];

  for (const model of uniqueModels) {
    console.info(`Trying Gemini model: ${model}`);
    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const body: any = {
        contents: typeof contents === 'string'
          ? [{ role: 'user', parts: [{ text: contents }] }]
          : contents,
      };
      if (systemInstruction) body.systemInstruction = { parts: [{ text: systemInstruction }] };

      let response: Response;
      try {
        response = await fetcher(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey },
          body: JSON.stringify(body),
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Network error';
        failures.push(`${model} attempt ${attempt + 1}: ${detail}`);
        if (attempt < config.maxRetries) {
          const delay = config.baseBackoffMs * 2 ** attempt;
          console.warn(`${model}: network error. Retrying in ${delay}ms`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
        console.warn(`${model}: retries exhausted. Moving to the next configured model.`);
        break;
      }

      if (response.ok) {
        const data = await response.json();
        console.info(`Gemini success: model=${model}, status=${response.status}, attempt=${attempt + 1}`);
        return data;
      }

      const responseText = await response.text();
      let providerMessage = response.statusText || 'Unknown provider error';
      try {
        const parsed = JSON.parse(responseText);
        providerMessage = parsed.error?.message || providerMessage;
      } catch {}
      const detail = `${model} attempt ${attempt + 1}: HTTP ${response.status} - ${providerMessage}`;
      failures.push(detail);

      if ([400, 401, 403].includes(response.status) || !(response.status === 429 || response.status >= 500)) {
        throw new Error(`Gemini request failed: ${detail}`);
      }
      if (attempt < config.maxRetries) {
        const delay = config.baseBackoffMs * 2 ** attempt;
        console.warn(`${model}: HTTP ${response.status}. Retry ${attempt + 1}/${config.maxRetries} in ${delay}ms`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      console.warn(`${model}: retries exhausted after ${attempt + 1} attempts. Moving to the next configured model.`);
      break;
    }
  }

  throw new Error(`All configured Gemini models failed. Attempts: ${failures.join(' | ') || 'no models configured'}`);
}
